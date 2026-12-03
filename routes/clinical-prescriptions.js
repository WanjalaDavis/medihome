const router=require('express').Router();
const {body,validationResult}=require('express-validator');
const {requireAuth,requireRole}=require('../middleware/auth');
const db=require('../config/db');
const {notifyUser}=require('../services/notification-mail');

async function verifiedProvider(id,conn=db){
 const [r]=await conn.execute("SELECT p.user_id FROM professional_profiles p JOIN users u ON u.id=p.user_id WHERE p.user_id=? AND p.verification_status='verified' AND u.account_status='active' AND u.role='professional'",[id]);return !!r.length;
}
async function activeGrant(patient,provider,conn=db){
 const [r]=await conn.execute("SELECT id,granted_at,expires_at FROM medical_record_access WHERE patient_id=? AND provider_user_id=? AND revoked_at IS NULL AND expires_at>NOW() ORDER BY id DESC LIMIT 1"+(conn!==db?' FOR UPDATE':''),[patient,provider]);return r[0]||null;
}
router.use(requireAuth);

// Patient prescription inbox and approved pharmacy directory.
router.get('/mine',requireRole('patient'),async(req,res,next)=>{try{
 const [prescriptions]=await db.execute("SELECT p.*,u.full_name AS prescriber_name,pp.profession FROM clinical_prescriptions p JOIN users u ON u.id=p.provider_user_id LEFT JOIN professional_profiles pp ON pp.user_id=u.id WHERE p.patient_id=? ORDER BY p.created_at DESC LIMIT 100",[req.session.user.id]);
 if(prescriptions.length){const ids=prescriptions.map(x=>x.id),marks=ids.map(()=>'?').join(',');const [items]=await db.execute('SELECT * FROM clinical_prescription_items WHERE prescription_id IN ('+marks+') ORDER BY id',[...ids]);const map=new Map();for(const i of items){if(!map.has(i.prescription_id))map.set(i.prescription_id,[]);map.get(i.prescription_id).push(i);}for(const p of prescriptions)p.items=map.get(p.id)||[];}
 const [pharmacies]=await db.execute("SELECT id,name,address FROM pharmacies WHERE approval_status='approved' ORDER BY name");
 const [referrals]=await db.execute("SELECT r.id,r.prescription_id,r.status,r.pharmacy_note,r.created_at,r.reviewed_at,r.dispensed_at,ph.name AS pharmacy_name FROM prescription_pharmacy_referrals r JOIN pharmacies ph ON ph.id=r.pharmacy_id JOIN clinical_prescriptions p ON p.id=r.prescription_id WHERE p.patient_id=? ORDER BY r.created_at DESC LIMIT 100",[req.session.user.id]);
 res.render('prescriptions/patient',{title:'My prescriptions',prescriptions,pharmacies,referrals});
 }catch(e){next(e);}});
router.post('/:id/send',requireRole('patient'),body('pharmacy_id').isInt({min:1}),async(req,res)=>{const id=req.params.id;try{
 if(!/^\d+$/.test(id)||!validationResult(req).isEmpty())throw new Error('Choose a valid pharmacy.');
 const conn=await db.getConnection();try{await conn.beginTransaction();
 const [[p]]=await conn.execute("SELECT id,status,expires_at FROM clinical_prescriptions WHERE id=? AND patient_id=? FOR UPDATE",[id,req.session.user.id]);
 if(!p||p.status!=='active'||(p.expires_at&&new Date(p.expires_at)<new Date()))throw new Error('This prescription is unavailable or has expired.');
 const [[ph]]=await conn.execute("SELECT id FROM pharmacies WHERE id=? AND approval_status='approved' FOR UPDATE",[req.body.pharmacy_id]);if(!ph)throw new Error('The selected pharmacy is not approved.');
 const [[existing]]=await conn.execute("SELECT id FROM prescription_pharmacy_referrals WHERE prescription_id=? AND status IN ('sent','reviewed','dispensed') LIMIT 1 FOR UPDATE",[id]);if(existing)throw new Error('This prescription has already been sent to a pharmacy.');
 const [x]=await conn.execute("INSERT INTO prescription_pharmacy_referrals(prescription_id,patient_id,pharmacy_id,status) VALUES(?,?,?,'sent')",[id,req.session.user.id,ph.id]);
 await conn.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'prescription_sent_to_pharmacy','prescription_pharmacy_referral',x.insertId,req.ip]);
 await conn.commit();}catch(e){await conn.rollback();throw e;}finally{conn.release();}
 req.flash('success','Prescription securely sent to the selected approved pharmacy.');res.redirect('/prescriptions/mine');
 }catch(e){req.flash('error',e.message||'Could not send prescription.');res.redirect('/prescriptions/mine');}});
router.get('/provider/:patientId',requireRole('professional'),async(req,res)=>{try{
 if(!/^\d+$/.test(req.params.patientId)||!await verifiedProvider(req.session.user.id)||!await activeGrant(req.params.patientId,req.session.user.id))return res.sendStatus(403);
 const [rows]=await db.execute("SELECT p.*,u.full_name AS provider_name FROM clinical_prescriptions p JOIN users u ON u.id=p.provider_user_id WHERE p.patient_id=? ORDER BY p.created_at DESC LIMIT 50",[req.params.patientId]);
 for(const p of rows){const [items]=await db.execute('SELECT * FROM clinical_prescription_items WHERE prescription_id=? ORDER BY id',[p.id]);p.items=items;}
 res.json({prescriptions:rows});
 }catch(e){res.sendStatus(500);}});
router.post('/provider/:patientId',requireRole('professional'),
 body('medicine_name').trim().isLength({min:2,max:180}),body('strength').optional({checkFalsy:true}).trim().isLength({max:80}),
 body('dosage').trim().isLength({min:1,max:120}),body('frequency').trim().isLength({min:1,max:120}),
 body('duration').trim().isLength({min:1,max:120}),body('quantity').isInt({min:1,max:10000}),
 body('instructions').optional({checkFalsy:true}).trim().isLength({max:1000}),body('diagnosis').optional({checkFalsy:true}).trim().isLength({max:1000}),
 body('refills').optional({checkFalsy:true}).isInt({min:0,max:5}),
 async(req,res)=>{const patient=req.params.patientId;try{
 if(!/^\d+$/.test(patient)||!await verifiedProvider(req.session.user.id)||!await activeGrant(patient,req.session.user.id))throw new Error('Verified professional status and active patient consent are required.');
 if(!validationResult(req).isEmpty())throw new Error('Complete the medicine, dosage, frequency, duration and quantity correctly.');
 const conn=await db.getConnection();try{await conn.beginTransaction();
 const grant=await activeGrant(patient,req.session.user.id,conn);if(!grant)throw new Error('Patient consent has expired or been revoked.');
 const [[p]]=await conn.execute("SELECT id FROM users WHERE id=? AND role='patient' AND account_status='active' FOR UPDATE",[patient]);if(!p)throw new Error('Patient account not found.');
 const expiry=req.body.expires_at?new Date(req.body.expires_at):null;if(expiry&&Number.isNaN(expiry.getTime()))throw new Error('Enter a valid prescription expiry date.');
 const [created]=await conn.execute("INSERT INTO clinical_prescriptions(patient_id,provider_user_id,diagnosis,instructions,expires_at,status,consent_recorded_at) VALUES(?,?,?,?,?,'active',?)",[patient,req.session.user.id,String(req.body.diagnosis||'').trim()||null,String(req.body.prescription_instructions||'').trim()||null,expiry,grant.granted_at]);
 await conn.execute('INSERT INTO clinical_prescription_items(prescription_id,medicine_name,strength,dosage,frequency,duration,quantity,refills,instructions) VALUES(?,?,?,?,?,?,?,?,?)',[created.insertId,req.body.medicine_name.trim(),String(req.body.strength||'').trim()||null,req.body.dosage.trim(),req.body.frequency.trim(),req.body.duration.trim(),Number(req.body.quantity),Number(req.body.refills||0),String(req.body.instructions||'').trim()||null]);
 await conn.execute("INSERT INTO medical_records(patient_id,author_user_id,record_type,title,diagnosis,clinical_notes,treatment_plan,consent_recorded_at) VALUES(?,?,'prescription',?,?,?, ?,?)",[patient,req.session.user.id,'Prescription issued',String(req.body.diagnosis||'').trim()||null,'A structured prescription was issued. See the prescriptions section for medicine and dosing details.',String(req.body.prescription_instructions||'').trim()||null,grant.granted_at]);
 await conn.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'clinical_prescription_created','clinical_prescription',created.insertId,req.ip]);
 await conn.commit();}catch(e){await conn.rollback();throw e;}finally{conn.release();}
 await notifyUser(patient,{subject:'A new prescription is available',title:'Your clinician issued a prescription',message:'A new prescription has been added to your MediHome medical record. Sign in to review the medicine instructions and validity details.',actionUrl:'/prescriptions/mine'});
 req.flash('success','Prescription issued and added to the patient medical record.');res.redirect('/records/provider/'+patient);
 }catch(e){req.flash('error',e.message||'Could not issue prescription.');res.redirect('/records/provider/'+patient);}});
router.get('/pharmacy/inbox',requireRole('pharmacy'),async(req,res,next)=>{try{
 const [[ph]]=await db.execute("SELECT id,name FROM pharmacies WHERE owner_user_id=? AND approval_status='approved' LIMIT 1",[req.session.user.id]);if(!ph)return res.status(403).render('error',{title:'Pharmacy approval required',message:'An approved pharmacy account is required.'});
 const [referrals]=await db.execute("SELECT r.*,p.diagnosis,p.instructions AS prescription_instructions,p.expires_at,u.full_name AS patient_name,u.phone AS patient_phone,pr.full_name AS prescriber_name,pp.profession FROM prescription_pharmacy_referrals r JOIN clinical_prescriptions p ON p.id=r.prescription_id JOIN users u ON u.id=r.patient_id JOIN users pr ON pr.id=p.provider_user_id LEFT JOIN professional_profiles pp ON pp.user_id=pr.id WHERE r.pharmacy_id=? ORDER BY r.created_at DESC LIMIT 100",[ph.id]);
 for(const r of referrals){const [items]=await db.execute('SELECT * FROM clinical_prescription_items WHERE prescription_id=? ORDER BY id',[r.prescription_id]);r.items=items;}
 res.render('prescriptions/pharmacy',{title:'Prescription inbox',pharmacy:ph,referrals});
 }catch(e){next(e);}});
router.post('/pharmacy/:id/status',requireRole('pharmacy'),body('status').isIn(['reviewed','dispensed','rejected']),body('pharmacy_note').optional({checkFalsy:true}).trim().isLength({max:1000}),async(req,res)=>{const id=req.params.id;let conn;try{
 if(!/^\d+$/.test(id)||!validationResult(req).isEmpty())throw new Error('Invalid prescription update.');
 conn=await db.getConnection();await conn.beginTransaction();
 const [[ph]]=await conn.execute("SELECT id FROM pharmacies WHERE owner_user_id=? AND approval_status='approved' LIMIT 1",[req.session.user.id]);if(!ph)throw new Error('Approved pharmacy not found.');
 const [[r]]=await conn.execute("SELECT r.*,p.status AS prescription_status,p.expires_at FROM prescription_pharmacy_referrals r JOIN clinical_prescriptions p ON p.id=r.prescription_id WHERE r.id=? AND r.pharmacy_id=? FOR UPDATE",[id,ph.id]);if(!r)throw new Error('Prescription referral not found.');
 const transitions={sent:['reviewed','rejected'],reviewed:['dispensed','rejected'],dispensed:[],rejected:[]};if(!transitions[r.status].includes(req.body.status))throw new Error('This prescription status transition is not allowed.');
 if(req.body.status==='dispensed'&&r.prescription_status!=='active')throw new Error('Only an active prescription can be dispensed.');
 await conn.execute("UPDATE prescription_pharmacy_referrals SET status=?,pharmacy_note=?,reviewed_at=IF(?='reviewed',NOW(),reviewed_at),dispensed_at=IF(?='dispensed',NOW(),dispensed_at) WHERE id=?",[req.body.status,String(req.body.pharmacy_note||'').trim()||null,req.body.status,req.body.status,id]);
 await conn.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'pharmacy_prescription_'+req.body.status,'prescription_pharmacy_referral',id,req.ip]);
 await conn.commit();req.flash('success','Prescription status updated.');
 }catch(e){if(conn)await conn.rollback();req.flash('error',e.message||'Could not update prescription.');}finally{if(conn)conn.release();}
 res.redirect('/prescriptions/pharmacy/inbox');});
module.exports=router;
