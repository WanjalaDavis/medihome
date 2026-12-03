const router=require('express').Router();
const {requireAuth,requireRole}=require('../middleware/auth');
const db=require('../config/db');
const {notifyUser}=require('../services/notification-mail');
const rateLimit=require('express-rate-limit');
const subscriptionPaymentLimiter=rateLimit({windowMs:15*60*1000,limit:4,standardHeaders:'draft-7',legacyHeaders:false,message:'Too many subscription payment attempts. Please wait before trying again.'});
router.use(requireAuth,requireRole('professional'));
router.get('/settings',async(req,res,next)=>{
 try{
  const [[profile]]=await db.execute("SELECT verification_status FROM professional_profiles WHERE user_id=?",[req.session.user.id]);
  if(!profile||profile.verification_status!=='verified'){req.flash('error','Professional settings become available after your credentials are verified.');return res.redirect('/dashboard');}
  const [[preferences]]=await db.execute('SELECT * FROM professional_preferences WHERE user_id=?',[req.session.user.id]);
  const selectedDays=preferences?.available_days?JSON.parse(preferences.available_days):['Monday','Tuesday','Wednesday','Thursday','Friday'];
  const services=preferences?.service_catalog?JSON.parse(preferences.service_catalog):[];
  res.render('provider/settings',{title:'Availability and services',preferences:preferences||{service_radius_km:15,accepts_home_visits:1,accepts_online:0},selectedDays,serviceText:Array.isArray(services)?services.join(', '):''});
 }catch(err){next(err);}
});
router.post('/settings',async(req,res,next)=>{
 try{
  const [[profile]]=await db.execute("SELECT verification_status FROM professional_profiles WHERE user_id=?",[req.session.user.id]);
  if(!profile||profile.verification_status!=='verified'){req.flash('error','Only verified professionals can update matching settings.');return res.redirect('/dashboard');}
  const county=String(req.body.county||'').trim().slice(0,100)||null;
  const town=String(req.body.town||'').trim().slice(0,120)||null;
  const radius=Number(req.body.service_radius_km||15);
  const daysRaw=req.body.available_days;
  const allowedDays=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
  const days=(Array.isArray(daysRaw)?daysRaw:[daysRaw]).filter(day=>allowedDays.includes(day));
  const start=String(req.body.start_time||'08:00');
  const end=String(req.body.end_time||'17:00');
  const requestedServices=String(req.body.service_catalog||'').split(',').map(x=>x.trim()).filter(Boolean);
  const [[entitlement]]=await db.execute("SELECT CAST(JSON_UNQUOTE(JSON_EXTRACT(pl.features,'$.service_listings')) AS UNSIGNED) AS service_limit FROM professional_subscriptions s JOIN professional_plans pl ON pl.id=s.plan_id WHERE s.user_id=? AND s.status='active' AND (s.ends_at IS NULL OR s.ends_at>NOW())",[req.session.user.id]);
  const serviceLimit=Number(entitlement?.service_limit||3);
  if(requestedServices.length>serviceLimit){req.flash('error','Your current plan allows up to '+serviceLimit+' service listings. Remove extra services or request an upgrade.');return res.redirect('/provider/settings');}
  const serviceLines=requestedServices.slice(0,50);
  const homeFee=req.body.home_visit_fee===''||req.body.home_visit_fee==null?null:Number(req.body.home_visit_fee);
  const consultFee=req.body.consultation_fee===''||req.body.consultation_fee==null?null:Number(req.body.consultation_fee);
  if(!Number.isInteger(radius)||radius<1||radius>200||!days.length||!/^([0-9]{2}):([0-9]{2})$/.test(start)||!/^([0-9]{2}):([0-9]{2})$/.test(end)||start>=end||[homeFee,consultFee].some(v=>v!==null&&(!Number.isFinite(v)||v<0||v>100000))){
   req.flash('error','Check your travel distance, working days, working hours and fees.');return res.redirect('/provider/settings');
  }
  const languages=String(req.body.languages||'').trim().slice(0,255)||null;
  const bio=String(req.body.professional_bio||'').trim().slice(0,1500)||null;
  await db.execute(`INSERT INTO professional_preferences
   (user_id,county,town,service_radius_km,accepts_home_visits,accepts_online,available_days,start_time,end_time,service_catalog,home_visit_fee,consultation_fee,languages,professional_bio)
   VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)
   ON DUPLICATE KEY UPDATE county=VALUES(county),town=VALUES(town),service_radius_km=VALUES(service_radius_km),accepts_home_visits=VALUES(accepts_home_visits),accepts_online=VALUES(accepts_online),available_days=VALUES(available_days),start_time=VALUES(start_time),end_time=VALUES(end_time),service_catalog=VALUES(service_catalog),home_visit_fee=VALUES(home_visit_fee),consultation_fee=VALUES(consultation_fee),languages=VALUES(languages),professional_bio=VALUES(professional_bio)`,
   [req.session.user.id,county,town,radius,req.body.accepts_home_visits==='1'?1:0,req.body.accepts_online==='1'?1:0,JSON.stringify(days),start,end,JSON.stringify(serviceLines),homeFee,consultFee,languages,bio]);
  await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'professional_matching_preferences_updated','professional_profile',req.session.user.id,req.ip]);
  req.flash('success','Your professional availability and service preferences have been saved.');
  res.redirect('/provider/settings');
 }catch(err){next(err);}
});
router.get('/appointments',async(req,res,next)=>{
 try{
  const [rows]=await db.execute(
   `SELECT a.id,a.appointment_at,a.reason,a.status,a.created_at,u.full_name AS patient_name,u.phone AS patient_phone
    FROM appointments a JOIN users u ON u.id=a.patient_id
    WHERE a.provider_user_id=? ORDER BY CASE WHEN a.status='pending' THEN 0 ELSE 1 END,a.appointment_at ASC LIMIT 100`,
   [req.session.user.id]);
  res.render('provider/appointments',{title:'Appointment requests',appointments:rows});
 }catch(err){next(err);}
});
router.post('/appointments/:id/status',async(req,res,next)=>{
 const id=req.params.id,decision=req.body.decision;
 const transitions={confirm:{from:'pending',to:'confirmed'},decline:{from:'pending',to:'cancelled'},complete:{from:'confirmed',to:'completed'}};
 if(!/^\d+$/.test(id)||!transitions[decision]){req.flash('error','Invalid appointment action.');return res.redirect('/provider/appointments');}
 const transition=transitions[decision];
 try{
  const [[appointment]]=await db.execute('SELECT patient_id,appointment_at FROM appointments WHERE id=? AND provider_user_id=?',[id,req.session.user.id]);
  const [result]=await db.execute(
   'UPDATE appointments SET status=? WHERE id=? AND provider_user_id=? AND status=?',
   [transition.to,id,req.session.user.id,transition.from]);
  if(!result.affectedRows){req.flash('error','This appointment has already changed or is not assigned to your account.');return res.redirect('/provider/appointments');}
  await db.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)',
   [req.session.user.id,'appointment_'+decision,'appointment',id,req.ip]);
  if(appointment?.patient_id)await notifyUser(appointment.patient_id,{subject:'Appointment '+transition.to,title:'Your appointment status changed',message:'Your appointment for '+new Date(appointment.appointment_at).toLocaleString('en-KE')+' is now '+transition.to+'.',actionUrl:'/appointments/mine'});
  req.flash('success',decision==='confirm'?'Appointment confirmed.':decision==='complete'?'Appointment marked completed.':'Appointment request declined.');
  res.redirect('/provider/appointments');
 }catch(err){next(err);}
});

router.get('/home-visits',async(req,res,next)=>{
 try{
  const [[profile]]=await db.execute("SELECT profession,specialization FROM professional_profiles WHERE user_id=? AND verification_status='verified'",[req.session.user.id]);
  if(!profile){req.flash('error','A verified professional profile is required.');return res.redirect('/dashboard');}
  const [[prefs]]=await db.execute('SELECT county,town,accepts_home_visits,available_days,start_time,end_time FROM professional_preferences WHERE user_id=?',[req.session.user.id]);
  const [requests]=await db.execute(
   `SELECT h.id,h.profession_needed,h.service_description,h.address,h.preferred_at,h.status,h.created_at,h.assigned_at,h.accepted_at,h.started_at,h.completed_at,p.full_name AS patient_name,p.phone AS patient_phone,assigned.full_name AS assigned_provider
    FROM home_visit_requests h JOIN users p ON p.id=h.patient_id LEFT JOIN users assigned ON assigned.id=h.provider_user_id
    WHERE h.provider_user_id=?
       OR (h.status='pending' AND h.provider_user_id IS NULL
        AND (LOWER(h.profession_needed)=LOWER(?) OR LOWER(?) LIKE CONCAT('%',LOWER(h.profession_needed),'%') OR h.profession_needed='Other healthcare professional')
        AND COALESCE(?,1)=1
        AND ((? IS NULL AND ? IS NULL) OR (? IS NOT NULL AND LOWER(h.address) LIKE CONCAT('%',LOWER(?),'%')) OR (? IS NOT NULL AND LOWER(h.address) LIKE CONCAT('%',LOWER(?),'%')))
        AND (? IS NULL OR h.preferred_at IS NULL OR (JSON_CONTAINS(?,JSON_QUOTE(DAYNAME(h.preferred_at))) AND TIME(h.preferred_at)>=COALESCE(?, '00:00:00') AND TIME(h.preferred_at)<=COALESCE(?, '23:59:59'))))
    ORDER BY CASE WHEN h.provider_user_id=? THEN 0 ELSE 1 END,h.preferred_at ASC,h.created_at DESC LIMIT 100`,
   [req.session.user.id,profile.profession,profile.profession,prefs?.accepts_home_visits??1,prefs?.county??null,prefs?.town??null,prefs?.county??null,prefs?.county??null,prefs?.town??null,prefs?.town??null,prefs?.available_days??null,prefs?.available_days??null,prefs?.start_time??null,prefs?.end_time??null,req.session.user.id]);
  res.render('provider/home-visits',{title:'Home visit requests',requests,profession:profile.profession,preferences:prefs||{}});
 }catch(e){next(e);}
});
router.post('/home-visits/:id/accept',async(req,res,next)=>{
 try{
  if(!/^\d+$/.test(req.params.id))return res.redirect('/provider/home-visits');
  const [[profile]]=await db.execute("SELECT profession FROM professional_profiles WHERE user_id=? AND verification_status='verified'",[req.session.user.id]);
  if(!profile){req.flash('error','A verified professional profile is required.');return res.redirect('/dashboard');}
  const [[prefs]]=await db.execute('SELECT county,town,accepts_home_visits,available_days,start_time,end_time FROM professional_preferences WHERE user_id=?',[req.session.user.id]);
  if(prefs&&Number(prefs.accepts_home_visits)===0){req.flash('error','You have turned off home-visit availability in your professional settings.');return res.redirect('/provider/home-visits');}
  const [[visit]]=await db.execute("SELECT address,preferred_at,patient_id FROM home_visit_requests WHERE id=? AND ((status='pending' AND provider_user_id IS NULL) OR (status='matched' AND provider_user_id=?))",[req.params.id,req.session.user.id]);
  if(visit&&prefs&&(prefs.county||prefs.town)&&![prefs.county,prefs.town].filter(Boolean).some(area=>String(visit.address||'').toLowerCase().includes(area.toLowerCase()))){req.flash('error','This visit is outside the service area saved in your professional settings.');return res.redirect('/provider/home-visits');}
  if(visit?.preferred_at&&prefs?.available_days){const date=new Date(visit.preferred_at),day=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][date.getDay()],time=date.toTimeString().slice(0,5);let days=prefs.available_days;if(typeof days==='string')days=JSON.parse(days);if(!days.includes(day)||time<String(prefs.start_time||'00:00:00').slice(0,5)||time>String(prefs.end_time||'23:59:59').slice(0,5)){req.flash('error','This visit falls outside your saved working hours.');return res.redirect('/provider/home-visits');}}
  const [result]=await db.execute("UPDATE home_visit_requests SET provider_user_id=?,status='accepted',assigned_at=COALESCE(assigned_at,NOW()),accepted_at=NOW() WHERE id=? AND ((status='pending' AND provider_user_id IS NULL) OR (status='matched' AND provider_user_id=?)) AND (LOWER(profession_needed)=LOWER(?) OR LOWER(?) LIKE CONCAT('%',LOWER(profession_needed),'%') OR profession_needed='Other healthcare professional')",[req.session.user.id,req.params.id,req.session.user.id,profile.profession,profile.profession]);
  if(!result.affectedRows){req.flash('error','This request is no longer available or does not match your profession.');return res.redirect('/provider/home-visits');}
  await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'home_visit_accepted','home_visit_request',req.params.id,req.ip]);
  if(visit?.patient_id)await notifyUser(visit.patient_id,{subject:'Professional accepted your home visit',title:'Your home visit request was accepted',message:'A verified professional has accepted your home visit request. Sign in to review the details and confirm the visit.',actionUrl:'/home-visits'});
  req.flash('success','You have accepted the home visit request. Contact the patient to coordinate the visit.');
  res.redirect('/provider/home-visits');
 }catch(e){next(e);}
});
router.post('/home-visits/:id/status',async(req,res,next)=>{
 const actions={start:{from:'accepted',to:'in_progress',column:'started_at'},complete:{from:'in_progress',to:'completed',column:'completed_at'}};
 const action=actions[req.body.action];
 if(!/^\d+$/.test(req.params.id)||!action){req.flash('error','Invalid home visit action.');return res.redirect('/provider/home-visits');}
 try{
  const [result]=await db.execute('UPDATE home_visit_requests SET status=?, '+action.column+'=NOW() WHERE id=? AND provider_user_id=? AND status=?',[action.to,req.params.id,req.session.user.id,action.from]);
  if(!result.affectedRows){req.flash('error','This request has already changed or is not assigned to you.');return res.redirect('/provider/home-visits');}
  await db.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)',[req.session.user.id,'home_visit_'+action.to,'home_visit_request',req.params.id,req.ip]);
  req.flash('success',action.to==='completed'?'Home visit marked completed.':'Home visit marked in progress.');
  res.redirect('/provider/home-visits');
 }catch(e){next(e);}
});


router.get('/subscription',async(req,res,next)=>{
 try{
  const [[profile]]=await db.execute("SELECT verification_status FROM professional_profiles WHERE user_id=?",[req.session.user.id]);
  if(!profile||profile.verification_status!=='verified'){req.flash('error','Professional subscriptions are available after your credentials are verified.');return res.redirect('/dashboard');}
  await db.execute("INSERT IGNORE INTO professional_subscriptions(user_id,plan_id,status) SELECT ?,id,'active' FROM professional_plans WHERE code='basic'",[req.session.user.id]);
  await db.execute("UPDATE professional_subscriptions s JOIN professional_plans p ON p.id=s.plan_id SET s.plan_id=(SELECT id FROM professional_plans WHERE code='basic'),s.status='active',s.started_at=NOW(),s.ends_at=NULL WHERE s.user_id=? AND s.ends_at IS NOT NULL AND s.ends_at<=NOW()",[req.session.user.id]);
  const [[subscription]]=await db.execute("SELECT s.*,p.code,p.name,p.description,p.monthly_price,p.currency,p.features FROM professional_subscriptions s JOIN professional_plans p ON p.id=s.plan_id WHERE s.user_id=?",[req.session.user.id]);
  const [plans]=await db.execute("SELECT id,code,name,description,monthly_price,currency,features FROM professional_plans WHERE is_active=1 ORDER BY FIELD(code,'basic','advanced','premium')");
  const [requests]=await db.execute("SELECT r.id,r.status,r.created_at,p.name AS plan_name FROM professional_upgrade_requests r JOIN professional_plans p ON p.id=r.requested_plan_id WHERE r.user_id=? ORDER BY r.created_at DESC LIMIT 10",[req.session.user.id]);
  const [paymentHistory]=await db.execute("SELECT pay.id,p.name AS plan_name,pay.amount,pay.status,pay.mpesa_receipt_number,pay.created_at FROM mpesa_subscription_payments pay JOIN professional_plans p ON p.id=pay.plan_id WHERE pay.user_id=? ORDER BY pay.created_at DESC LIMIT 10",[req.session.user.id]);
  const parseFeatures=value=>typeof value==='string'?JSON.parse(value):value;
  const currentPlan={...subscription,features:parseFeatures(subscription.features)};
  res.render('provider/subscription',{title:'Professional subscription',currentSubscription:subscription,currentPlan,plans:plans.map(p=>({...p,features:parseFeatures(p.features)})),requests,paymentHistory,mpesaEnabled:String(process.env.MPESA_ENABLED||'false').toLowerCase()==='true'});
 }catch(err){next(err);}
});
router.post('/subscription/request',async(req,res,next)=>{
 try{
  const [[profile]]=await db.execute("SELECT verification_status FROM professional_profiles WHERE user_id=?",[req.session.user.id]);
  if(!profile||profile.verification_status!=='verified'){req.flash('error','Only verified professionals can request a subscription upgrade.');return res.redirect('/dashboard');}
  const code=String(req.body.plan_code||'');
  if(!['advanced','premium'].includes(code)){req.flash('error','Choose a valid professional plan.');return res.redirect('/provider/subscription');}
  await db.execute("INSERT IGNORE INTO professional_subscriptions(user_id,plan_id,status) SELECT ?,id,'active' FROM professional_plans WHERE code='basic'",[req.session.user.id]);
  const [[current]]=await db.execute("SELECT s.plan_id,p.code FROM professional_subscriptions s JOIN professional_plans p ON p.id=s.plan_id WHERE s.user_id=?",[req.session.user.id]);
  const [[target]]=await db.execute("SELECT id,name,monthly_price FROM professional_plans WHERE code=? AND is_active=1",[code]);
  if(!target){req.flash('error','That plan is currently unavailable.');return res.redirect('/provider/subscription');}
  if(current.code===code){req.flash('info','You are already subscribed to this plan.');return res.redirect('/provider/subscription');}
  const [existing]=await db.execute("SELECT id FROM professional_upgrade_requests WHERE user_id=? AND requested_plan_id=? AND status IN ('pending','contacted') LIMIT 1",[req.session.user.id,target.id]);
  if(existing.length){req.flash('info','You already have an open request for this plan. MediHome will follow up.');return res.redirect('/provider/subscription');}
  await db.execute("INSERT INTO professional_upgrade_requests(user_id,current_plan_id,requested_plan_id,status) VALUES(?,?,?,'pending')",[req.session.user.id,current.plan_id,target.id]);
  await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'professional_subscription_upgrade_requested','professional_subscription',req.session.user.id,req.ip]);
  req.flash('success','Your '+target.name+' upgrade request has been recorded. Your current plan remains active. MediHome will contact you once plan pricing and payment activation are available.');
  res.redirect('/provider/subscription');
 }catch(err){next(err);}
});


router.post('/subscription/checkout',subscriptionPaymentLimiter,async(req,res,next)=>{
 let paymentId,reference;
 try{
  const [[profile]]=await db.execute("SELECT verification_status FROM professional_profiles WHERE user_id=?",[req.session.user.id]);
  if(!profile||profile.verification_status!=='verified'){req.flash('error','Only verified professionals can subscribe to a paid plan.');return res.redirect('/provider/subscription');}
  if(String(process.env.MPESA_ENABLED||'false').toLowerCase()!=='true')throw new Error('M-Pesa checkout is currently disabled. Enable it after configuring Daraja sandbox credentials and a public HTTPS callback.');
  const planCode=String(req.body.plan_code||'');
  if(!['advanced','premium'].includes(planCode))throw new Error('Choose a valid paid plan.');
  const phone=require('../services/mpesa').normalizeKenyanPhone(req.body.phone_number);
  const [[plan]]=await db.execute("SELECT id,name,monthly_price FROM professional_plans WHERE code=? AND is_active=1",[planCode]);
  if(!plan||plan.monthly_price===null)throw new Error('This plan does not have a configured price yet. Ask the administrator to set its monthly price.');
  const amount=Number(plan.monthly_price);
  if(!Number.isSafeInteger(amount)||amount<1||amount>150000)throw new Error('The plan price must be a whole KES amount between 1 and 150,000 for STK Push.');
  const [[current]]=await db.execute("SELECT s.plan_id,p.code FROM professional_subscriptions s JOIN professional_plans p ON p.id=s.plan_id WHERE s.user_id=?",[req.session.user.id]);
  if(current?.code===planCode){req.flash('info','You already have this plan active.');return res.redirect('/provider/subscription');}
  const [active]=await db.execute("SELECT id FROM mpesa_subscription_payments WHERE user_id=? AND status IN ('initiating','pending') ORDER BY id DESC LIMIT 1",[req.session.user.id]);
  if(active.length)throw new Error('You already have a subscription payment prompt in progress. Complete it or wait for it to expire before retrying.');
  reference='MHS'+req.session.user.id+'-'+require('crypto').randomBytes(4).toString('hex').toUpperCase();
  const [insert]=await db.execute("INSERT INTO mpesa_subscription_payments(user_id,plan_id,amount,phone_number,account_reference,status) VALUES(?,?,?,?,?,'initiating')",[req.session.user.id,plan.id,amount,phone,reference]);
  paymentId=insert.insertId;
  const mpesa=require('../services/mpesa'),config=mpesa.config();
  if(config.env==='production'&&process.env.NODE_ENV!=='production')throw new Error('Production M-Pesa payments can only run when MediHome is running in production mode.');
  const response=await mpesa.stkPush({phone,amount,accountReference:reference,description:'MediHome '+plan.name+' plan'});
  if(String(response.ResponseCode)!=='0'||!response.CheckoutRequestID)throw new Error(response.ResponseDescription||response.errorMessage||'Safaricom did not accept the subscription payment request.');
  await db.execute("UPDATE mpesa_subscription_payments SET status='pending',merchant_request_id=?,checkout_request_id=?,result_description=? WHERE id=? AND status='initiating'",[response.MerchantRequestID||null,response.CheckoutRequestID,String(response.CustomerMessage||response.ResponseDescription||'STK Push sent').slice(0,500),paymentId]);
  await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'mpesa_subscription_stk_push_initiated','professional_subscription_payment',paymentId,req.ip]);
  req.flash('success','M-Pesa prompt sent to '+phone+'. Enter your PIN. Your plan will activate only after Safaricom confirms payment.');
  return res.redirect('/provider/subscription');
 }catch(err){
  if(paymentId)await db.execute("UPDATE mpesa_subscription_payments SET status='failed',result_description=? WHERE id=? AND status='initiating'",[String(err.message||'STK Push failed').slice(0,500),paymentId]).catch(()=>{});
  req.flash('error',err.message||'Unable to start subscription payment.');
  return res.redirect('/provider/subscription');
 }
});

module.exports=router;
