const router=require('express').Router();
const {body,validationResult}=require('express-validator');
const {requireAuth,requireRole}=require('../middleware/auth');
const db=require('../config/db');
router.use(requireAuth,requireRole('patient'));
router.get('/',async(req,res,next)=>{
 try{
  const q=String(req.query.q||'').trim().slice(0,100);
  const params=[];
  let where="u.account_status='active' AND pp.verification_status='verified'";
  if(q){where+=" AND (u.full_name LIKE ? OR pp.profession LIKE ? OR pp.specialization LIKE ?)";params.push('%'+q+'%','%'+q+'%','%'+q+'%');}
  const [providers]=await db.execute(
   `SELECT u.id,u.full_name,pp.profession,pp.specialization,pp.regulator,pref.county,pref.town,pref.available_days,pref.start_time,pref.end_time,pref.accepts_online
    FROM users u JOIN professional_profiles pp ON pp.user_id=u.id LEFT JOIN professional_preferences pref ON pref.user_id=u.id
    WHERE ${where} ORDER BY u.full_name LIMIT 60`,params);
  res.render('appointments/directory',{title:'Book an appointment',providers,search:q});
 }catch(err){next(err);}
});
router.get('/mine',async(req,res,next)=>{
 try{
  const [appointments]=await db.execute(
   `SELECT a.id,a.appointment_at,a.reason,a.status,a.created_at,u.full_name AS provider_name,pp.profession,pp.specialization
    FROM appointments a LEFT JOIN users u ON u.id=a.provider_user_id
    LEFT JOIN professional_profiles pp ON pp.user_id=u.id
    WHERE a.patient_id=? ORDER BY a.appointment_at DESC LIMIT 60`,[req.session.user.id]);
  res.render('appointments/mine',{title:'My appointments',appointments});
 }catch(err){next(err);}
});
router.post('/',[
 body('provider_user_id').isInt({min:1}),
 body('appointment_at').matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
 body('reason').trim().isLength({min:5,max:2000})
],async(req,res,next)=>{
 const errors=validationResult(req);
 if(!errors.isEmpty()){req.flash('error','Choose a verified professional, a future appointment time and a brief reason.');return res.redirect('/appointments');}
 try{
  if(Number(req.body.provider_user_id)===Number(req.session.user.id)){req.flash('error','You cannot book an appointment with your own professional account.');return res.redirect('/appointments');}
  const [providers]=await db.execute(
   "SELECT u.id FROM users u JOIN professional_profiles pp ON pp.user_id=u.id WHERE u.id=? AND u.role='professional' AND u.account_status='active' AND pp.verification_status='verified' LIMIT 1",
   [req.body.provider_user_id]);
  if(!providers.length){req.flash('error','That professional is not currently available for booking.');return res.redirect('/appointments');}
  const [[preference]]=await db.execute('SELECT available_days,start_time,end_time FROM professional_preferences WHERE user_id=?',[req.body.provider_user_id]);
  if(preference?.available_days){
   const datePart=req.body.appointment_at.slice(0,10),timePart=req.body.appointment_at.slice(11,16);
   const dayIndex=new Date(datePart+'T12:00:00Z').getUTCDay();
   const dayName=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][dayIndex];
   let allowedDays=preference.available_days;
   if(typeof allowedDays==='string')allowedDays=JSON.parse(allowedDays);
   const start=String(preference.start_time||'00:00:00').slice(0,5),end=String(preference.end_time||'23:59:59').slice(0,5);
   if(!allowedDays.includes(dayName)||timePart<start||timePart>end){req.flash('error','That professional is not scheduled for the selected day or time. Choose another available time.');return res.redirect('/appointments');}
  }
  const [result]=await db.execute(
   "INSERT INTO appointments(patient_id,provider_user_id,appointment_at,reason,status) SELECT ?,?,?,?,'pending' WHERE STR_TO_DATE(?, '%Y-%m-%dT%H:%i') > NOW()",
   [req.session.user.id,req.body.provider_user_id,req.body.appointment_at.replace('T',' '),req.body.reason.trim(),req.body.appointment_at]);
  if(!result.affectedRows){req.flash('error','Appointment time must be in the future.');return res.redirect('/appointments');}
  await db.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)',
   [req.session.user.id,'appointment_requested','appointment',result.insertId,req.ip]);
  req.flash('success','Your appointment request has been sent. It will appear as pending until the professional responds.');
  res.redirect('/appointments/mine');
 }catch(err){next(err);}
});
module.exports=router;
