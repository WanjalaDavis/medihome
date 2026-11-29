const router=require('express').Router();
const crypto=require('crypto');
const {encryptPushSubscription}=require('../services/push-subscription-crypto');
const {body,validationResult}=require('express-validator');
const {requireAuth,requireRole}=require('../middleware/auth');
const db=require('../config/db');
router.use(requireAuth);
router.get('/',requireRole('patient'),async(req,res,next)=>{try{
 const patient=req.session.user.id;
 const [items]=await db.execute("SELECT i.*,p.id AS prescription_id,p.status AS prescription_status,p.expires_at,u.full_name AS prescriber_name FROM clinical_prescription_items i JOIN clinical_prescriptions p ON p.id=i.prescription_id JOIN users u ON u.id=p.provider_user_id WHERE p.patient_id=? AND p.status='active' AND (p.expires_at IS NULL OR p.expires_at>NOW()) ORDER BY p.created_at DESC,i.id DESC",[patient]);
 const [schedules]=await db.execute("SELECT s.*,i.medicine_name,i.strength,i.dosage,i.frequency,i.duration FROM medication_schedules s JOIN clinical_prescription_items i ON i.id=s.prescription_item_id WHERE s.patient_id=? ORDER BY s.active DESC,s.reminder_time",[patient]);
 const [today]=await db.execute("SELECT s.id AS schedule_id,s.reminder_time,i.medicine_name,i.strength,i.dosage,i.frequency,a.status AS adherence_status,a.note FROM medication_schedules s JOIN clinical_prescription_items i ON i.id=s.prescription_item_id JOIN clinical_prescriptions cp ON cp.id=i.prescription_id LEFT JOIN medication_adherence a ON a.schedule_id=s.id AND a.due_date=CURDATE() WHERE s.patient_id=? AND cp.status='active' AND (cp.expires_at IS NULL OR cp.expires_at>NOW()) AND s.active=1 AND s.start_date<=CURDATE() AND (s.end_date IS NULL OR s.end_date>=CURDATE()) ORDER BY s.reminder_time",[patient]);
 const [history]=await db.execute("SELECT a.due_date,a.status,a.note,a.recorded_at,i.medicine_name,i.strength,s.reminder_time FROM medication_adherence a JOIN medication_schedules s ON s.id=a.schedule_id JOIN clinical_prescription_items i ON i.id=s.prescription_item_id WHERE a.patient_id=? ORDER BY a.due_date DESC,a.recorded_at DESC LIMIT 60",[patient]);
 const [refills]=await db.execute("SELECT r.*,i.medicine_name,i.strength,ph.name AS pharmacy_name FROM medication_refill_requests r JOIN clinical_prescription_items i ON i.id=r.prescription_item_id JOIN pharmacies ph ON ph.id=r.pharmacy_id WHERE r.patient_id=? ORDER BY r.created_at DESC LIMIT 50",[patient]);
 await db.execute('INSERT IGNORE INTO medication_notification_preferences(patient_id) VALUES(?)',[patient]);
 const [[preferences]]=await db.execute('SELECT email_enabled,push_enabled FROM medication_notification_preferences WHERE patient_id=?',[patient]);
 const [[pushCount]]=await db.execute('SELECT COUNT(*) AS total FROM medication_push_subscriptions WHERE patient_id=?',[patient]);
 const [pharmacies]=await db.execute("SELECT id,name,address FROM pharmacies WHERE approval_status='approved' ORDER BY name");
 res.render('medications/index',{title:'Medication management',items,schedules,today,history,refills,pharmacies,preferences,pushCount:Number(pushCount.total),pushConfigured:Boolean(process.env.VAPID_PUBLIC_KEY)});
 }catch(e){next(e);}});
router.post('/schedules',requireRole('patient'),body('prescription_item_id').isInt({min:1}),body('reminder_time').matches(/^([01]\d|2[0-3]):[0-5]\d$/),body('start_date').isISO8601(),body('end_date').optional({checkFalsy:true}).isISO8601(),async(req,res)=>{try{
 if(!validationResult(req).isEmpty())throw new Error('Enter a valid medicine, reminder time and start date.');
 const [[item]]=await db.execute("SELECT i.id,p.id AS prescription_id,p.expires_at,DATE_FORMAT(p.expires_at,'%Y-%m-%d') AS expiry_date FROM clinical_prescription_items i JOIN clinical_prescriptions p ON p.id=i.prescription_id WHERE i.id=? AND p.patient_id=? AND p.status='active' AND (p.expires_at IS NULL OR p.expires_at>NOW())",[req.body.prescription_item_id,req.session.user.id]);
 if(!item)throw new Error('Choose an active prescription issued to your account.');
 if(req.body.end_date&&req.body.end_date<req.body.start_date)throw new Error('End date cannot be before the start date.');
 if(item.expires_at&&!req.body.end_date)throw new Error('Set an end date no later than the prescription expiry date.'); if(req.body.end_date&&item.expires_at&&req.body.end_date>item.expiry_date)throw new Error('The reminder cannot extend beyond the prescription expiry date.');
 await db.execute("INSERT INTO medication_schedules(patient_id,prescription_item_id,reminder_time,start_date,end_date) VALUES(?,?,?,?,?)",[req.session.user.id,item.id,req.body.reminder_time,req.body.start_date,req.body.end_date||null]);
 req.flash('success','Medication reminder added. Your prescribed directions remain unchanged.');
 }catch(e){req.flash('error',e.code==='ER_DUP_ENTRY'?'A reminder already exists for that medicine at this time.':e.message||'Could not add reminder.');}
 res.redirect('/medications');});
router.post('/schedules/:id/toggle',requireRole('patient'),async(req,res)=>{try{if(!/^\d+$/.test(req.params.id))throw new Error('Invalid reminder.');const [r]=await db.execute('UPDATE medication_schedules SET active=NOT active WHERE id=? AND patient_id=?',[req.params.id,req.session.user.id]);if(!r.affectedRows)throw new Error('Reminder not found.');req.flash('success','Reminder status updated.');}catch(e){req.flash('error',e.message);}res.redirect('/medications');});
router.post('/adherence',requireRole('patient'),body('schedule_id').isInt({min:1}),body('due_date').isISO8601(),body('status').isIn(['taken','skipped']),body('note').optional({checkFalsy:true}).trim().isLength({max:500}),async(req,res)=>{try{
 if(!validationResult(req).isEmpty())throw new Error('Invalid dose record.');
 const [[s]]=await db.execute("SELECT s.id FROM medication_schedules s JOIN clinical_prescription_items i ON i.id=s.prescription_item_id JOIN clinical_prescriptions p ON p.id=i.prescription_id WHERE s.id=? AND s.patient_id=? AND p.status='active' AND (p.expires_at IS NULL OR p.expires_at>NOW()) AND s.active=1 AND s.start_date<=? AND (s.end_date IS NULL OR s.end_date>=?)",[req.body.schedule_id,req.session.user.id,req.body.due_date,req.body.due_date]);if(!s)throw new Error('That reminder is not active for the selected date.');
 const [existing]=await db.execute('SELECT id FROM medication_adherence WHERE schedule_id=? AND patient_id=? AND due_date=?',[s.id,req.session.user.id,req.body.due_date]);
 if(existing.length)await db.execute('UPDATE medication_adherence SET status=?,note=? WHERE id=?',[req.body.status,String(req.body.note||'').trim()||null,existing[0].id]);
 else await db.execute('INSERT INTO medication_adherence(schedule_id,patient_id,due_date,status,note) VALUES(?,?,?,?,?)',[s.id,req.session.user.id,req.body.due_date,req.body.status,String(req.body.note||'').trim()||null]);
 await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'medication_dose_'+req.body.status,'medication_schedule',s.id,req.ip]);
 req.flash('success','Your dose record has been saved.');
 }catch(e){req.flash('error',e.message||'Could not save dose record.');}res.redirect('/medications');});
router.post('/refills',requireRole('patient'),body('prescription_item_id').isInt({min:1}),body('pharmacy_id').isInt({min:1}),body('quantity').isInt({min:1,max:10000}),body('patient_note').optional({checkFalsy:true}).trim().isLength({max:500}),async(req,res)=>{let c;try{
 if(!validationResult(req).isEmpty())throw new Error('Choose a valid medicine, pharmacy and quantity.');
 c=await db.getConnection();await c.beginTransaction();
 const [[i]]=await c.execute("SELECT i.*,p.status AS prescription_status,p.expires_at,p.patient_id FROM clinical_prescription_items i JOIN clinical_prescriptions p ON p.id=i.prescription_id WHERE i.id=? AND p.patient_id=? FOR UPDATE",[req.body.prescription_item_id,req.session.user.id]);
 if(!i||i.prescription_status!=='active'||(i.expires_at&&new Date(i.expires_at)<new Date()))throw new Error('Only an active, unexpired prescription can be used for a refill request.');
 const [[usage]]=await c.execute("SELECT COUNT(*) AS used FROM medication_refill_requests WHERE prescription_item_id=? AND status IN ('pending','approved')",[i.id]);
 if(Number(usage.used)>=Number(i.refills))throw new Error('No clinician-authorised refills remain, or an earlier refill is still being reviewed.'); if(Number(req.body.quantity)>Number(i.quantity))throw new Error('A refill request cannot exceed the original prescribed quantity.');
 const [[ph]]=await c.execute("SELECT id FROM pharmacies WHERE id=? AND approval_status='approved' FOR UPDATE",[req.body.pharmacy_id]);if(!ph)throw new Error('Choose an approved pharmacy.');
 const [x]=await c.execute("INSERT INTO medication_refill_requests(patient_id,prescription_item_id,pharmacy_id,quantity,patient_note) VALUES(?,?,?,?,?)",[req.session.user.id,i.id,ph.id,Number(req.body.quantity),String(req.body.patient_note||'').trim()||null]);
 await c.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'medication_refill_requested','medication_refill_request',x.insertId,req.ip]);
 await c.commit();req.flash('success','Refill request sent to the selected pharmacy for review. It is not an order or a payment.');
 }catch(e){if(c)await c.rollback();req.flash('error',e.message||'Could not submit refill request.');}finally{if(c)c.release();}res.redirect('/medications');});
router.get('/pharmacy/refills',requireRole('pharmacy'),async(req,res,next)=>{try{
 const [[ph]]=await db.execute("SELECT id,name FROM pharmacies WHERE owner_user_id=? AND approval_status='approved' LIMIT 1",[req.session.user.id]);if(!ph)return res.status(403).render('error',{title:'Pharmacy approval required',message:'An approved pharmacy account is required.'});
 const [requests]=await db.execute("SELECT r.*,i.medicine_name,i.strength,i.dosage,i.frequency,i.duration,i.quantity AS prescribed_quantity,i.refills,u.full_name AS patient_name,u.phone AS patient_phone FROM medication_refill_requests r JOIN clinical_prescription_items i ON i.id=r.prescription_item_id JOIN users u ON u.id=r.patient_id WHERE r.pharmacy_id=? ORDER BY r.created_at DESC LIMIT 100",[ph.id]);
 res.render('medications/pharmacy-refills',{title:'Medication refill requests',pharmacy:ph,requests});
 }catch(e){next(e);}});
router.post('/pharmacy/refills/:id',requireRole('pharmacy'),body('decision').isIn(['approve','reject']),body('pharmacy_note').optional({checkFalsy:true}).trim().isLength({max:500}),async(req,res)=>{let c;try{
 if(!/^\d+$/.test(req.params.id)||!validationResult(req).isEmpty())throw new Error('Invalid refill decision.');
 c=await db.getConnection();await c.beginTransaction();
 const [[ph]]=await c.execute("SELECT id FROM pharmacies WHERE owner_user_id=? AND approval_status='approved' LIMIT 1 FOR UPDATE",[req.session.user.id]);if(!ph)throw new Error('Approved pharmacy not found.');
 const [[r]]=await c.execute("SELECT r.*,i.refills,p.status AS prescription_status,p.expires_at FROM medication_refill_requests r JOIN clinical_prescription_items i ON i.id=r.prescription_item_id JOIN clinical_prescriptions p ON p.id=i.prescription_id WHERE r.id=? AND r.pharmacy_id=? FOR UPDATE",[req.params.id,ph.id]);if(!r||r.status!=='pending')throw new Error('This refill request is not pending.'); await c.execute('SELECT id FROM clinical_prescription_items WHERE id=? FOR UPDATE',[r.prescription_item_id]);
 if(req.body.decision==='approve'){
  if(r.prescription_status!=='active'||(r.expires_at&&new Date(r.expires_at)<new Date()))throw new Error('The original prescription is no longer active.');
  const [[used]]=await c.execute("SELECT COUNT(*) AS used FROM medication_refill_requests WHERE prescription_item_id=? AND status='approved'",[r.prescription_item_id]);if(Number(used.used)>=Number(r.refills))throw new Error('No authorised refills remain.');
 }
 const status=req.body.decision==='approve'?'approved':'rejected';
 await c.execute('UPDATE medication_refill_requests SET status=?,pharmacy_note=?,reviewed_by=?,reviewed_at=NOW() WHERE id=?',[status,String(req.body.pharmacy_note||'').trim()||null,req.session.user.id,r.id]);
 await c.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'medication_refill_'+status,'medication_refill_request',r.id,req.ip]);
 await c.commit();req.flash('success',status==='approved'?'Refill request approved. The patient can now arrange a new medicine order.':'Refill request declined.');
 }catch(e){if(c)await c.rollback();req.flash('error',e.message||'Could not review refill request.');}finally{if(c)c.release();}res.redirect('/medications/pharmacy/refills');});

router.post('/notifications/preferences',requireRole('patient'),async(req,res)=>{try{
 const enabled=req.body.email_enabled==='1'?1:0;
 await db.execute('INSERT INTO medication_notification_preferences(patient_id,email_enabled) VALUES(?,?) ON DUPLICATE KEY UPDATE email_enabled=VALUES(email_enabled)',[req.session.user.id,enabled]);
 req.flash('success','Email reminder preferences saved.');
 }catch(e){req.flash('error','Could not save notification preferences.');}res.redirect('/medications');});
router.get('/push/public-key',requireRole('patient'),(req,res)=>{
 if(!process.env.VAPID_PUBLIC_KEY)return res.status(503).json({error:'Browser push notifications are not configured on this server.'});
 res.set('Cache-Control','no-store').json({publicKey:process.env.VAPID_PUBLIC_KEY});
});
router.post('/push/subscribe',requireRole('patient'),async(req,res)=>{
 try{
  const sub=req.body.subscription;
  if(!sub||typeof sub.endpoint!=='string'||!sub.endpoint.startsWith('https://')||sub.endpoint.length>2048||!sub.keys||typeof sub.keys.p256dh!=='string'||typeof sub.keys.auth!=='string'||sub.keys.p256dh.length>200||sub.keys.auth.length>100)throw new Error('Invalid browser push subscription.');
  const hash=crypto.createHash('sha256').update(sub.endpoint).digest('hex');
  const [[existing]]=await db.execute('SELECT patient_id FROM medication_push_subscriptions WHERE endpoint_hash=?',[hash]);
  if(existing&&Number(existing.patient_id)!==Number(req.session.user.id))throw new Error('This browser subscription is already linked to another account. Unsubscribe it there first.');
  await db.execute('INSERT INTO medication_push_subscriptions(patient_id,endpoint_hash,subscription_json) VALUES(?,?,?) ON DUPLICATE KEY UPDATE subscription_json=VALUES(subscription_json),updated_at=NOW()',[req.session.user.id,hash,encryptPushSubscription(JSON.stringify(sub))]);
  await db.execute('INSERT INTO medication_notification_preferences(patient_id,push_enabled) VALUES(?,1) ON DUPLICATE KEY UPDATE push_enabled=1',[req.session.user.id]);
  res.json({ok:true});
 }catch(e){res.status(400).json({error:e.message||'Could not save browser subscription.'});}
});
router.post('/push/unsubscribe',requireRole('patient'),async(req,res)=>{
 try{
  const endpoint=req.body.endpoint;
  if(typeof endpoint!=='string'||!endpoint.startsWith('https://'))throw new Error('Invalid browser subscription.');
  const hash=crypto.createHash('sha256').update(endpoint).digest('hex');
  await db.execute('DELETE FROM medication_push_subscriptions WHERE patient_id=? AND endpoint_hash=?',[req.session.user.id,hash]);
  const [[remaining]]=await db.execute('SELECT COUNT(*) AS total FROM medication_push_subscriptions WHERE patient_id=?',[req.session.user.id]);
  if(!Number(remaining.total))await db.execute('UPDATE medication_notification_preferences SET push_enabled=0 WHERE patient_id=?',[req.session.user.id]);
  res.json({ok:true});
 }catch(e){res.status(400).json({error:e.message||'Could not unsubscribe browser.'});}
});
module.exports=router;