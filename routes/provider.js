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
module.exports=router;
