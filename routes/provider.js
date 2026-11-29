const router=require('express').Router();
const {requireAuth,requireRole}=require('../middleware/auth');
const db=require('../config/db');
router.use(requireAuth,requireRole('professional'));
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
  const [result]=await db.execute(
   'UPDATE appointments SET status=? WHERE id=? AND provider_user_id=? AND status=?',
   [transition.to,id,req.session.user.id,transition.from]);
  if(!result.affectedRows){req.flash('error','This appointment has already changed or is not assigned to your account.');return res.redirect('/provider/appointments');}
  await db.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)',
   [req.session.user.id,'appointment_'+decision,'appointment',id,req.ip]);
  req.flash('success',decision==='confirm'?'Appointment confirmed.':decision==='complete'?'Appointment marked completed.':'Appointment request declined.');
  res.redirect('/provider/appointments');
 }catch(err){next(err);}
});

router.get('/home-visits',async(req,res,next)=>{
 try{
  const [[profile]]=await db.execute("SELECT profession,specialization FROM professional_profiles WHERE user_id=? AND verification_status='verified'",[req.session.user.id]);
  if(!profile){req.flash('error','A verified professional profile is required.');return res.redirect('/dashboard');}
  const [requests]=await db.execute(
   "SELECT h.id,h.profession_needed,h.service_description,h.address,h.preferred_at,h.status,h.created_at,h.assigned_at,h.accepted_at,h.started_at,h.completed_at,p.full_name AS patient_name,p.phone AS patient_phone,assigned.full_name AS assigned_provider FROM home_visit_requests h JOIN users p ON p.id=h.patient_id LEFT JOIN users assigned ON assigned.id=h.provider_user_id WHERE (h.status='pending' AND h.provider_user_id IS NULL AND (LOWER(h.profession_needed)=LOWER(?) OR LOWER(?) LIKE CONCAT('%',LOWER(h.profession_needed),'%') OR h.profession_needed='Other healthcare professional')) OR h.provider_user_id=? ORDER BY CASE WHEN h.provider_user_id=? THEN 0 ELSE 1 END,h.preferred_at ASC,h.created_at DESC LIMIT 100",
   [profile.profession,profile.profession,req.session.user.id,req.session.user.id]);
  res.render('provider/home-visits',{title:'Home visit requests',requests,profession:profile.profession});
 }catch(e){next(e);}
});
router.post('/home-visits/:id/accept',async(req,res,next)=>{
 try{
  if(!/^\d+$/.test(req.params.id))return res.redirect('/provider/home-visits');
  const [[profile]]=await db.execute("SELECT profession FROM professional_profiles WHERE user_id=? AND verification_status='verified'",[req.session.user.id]);
  if(!profile){req.flash('error','A verified professional profile is required.');return res.redirect('/dashboard');}
  const [result]=await db.execute("UPDATE home_visit_requests SET provider_user_id=?,status='accepted',assigned_at=COALESCE(assigned_at,NOW()),accepted_at=NOW() WHERE id=? AND ((status='pending' AND provider_user_id IS NULL) OR (status='matched' AND provider_user_id=?)) AND (LOWER(profession_needed)=LOWER(?) OR LOWER(?) LIKE CONCAT('%',LOWER(profession_needed),'%') OR profession_needed='Other healthcare professional')",[req.session.user.id,req.params.id,req.session.user.id,profile.profession,profile.profession]);
  if(!result.affectedRows){req.flash('error','This request is no longer available or does not match your profession.');return res.redirect('/provider/home-visits');}
  await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'home_visit_accepted','home_visit_request',req.params.id,req.ip]);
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

module.exports=router;
