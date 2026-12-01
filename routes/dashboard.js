const router=require('express').Router();
const {requireAuth}=require('../middleware/auth');
const db=require('../config/db');
router.get('/',requireAuth,async(req,res,next)=>{
 try{
  const user=req.session.user;
  const activeRole=user.role==='professional'?(user.activeRole||'professional'):user.role;
  if(user.role==='admin')return res.redirect('/admin');
  if(user.role==='courier')return res.redirect('/courier');
  if(activeRole==='patient'){
   const stats={appointments:0,orders:0,requests:0};
   const [[a]]=await db.execute('SELECT COUNT(*) AS total FROM appointments WHERE patient_id=?',[user.id]);
   const [[o]]=await db.execute('SELECT COUNT(*) AS total FROM medicine_orders WHERE patient_id=?',[user.id]);
   const [[h]]=await db.execute('SELECT COUNT(*) AS total FROM home_visit_requests WHERE patient_id=?',[user.id]);
   stats.appointments=a.total;stats.orders=o.total;stats.requests=h.total;
   return res.render('dashboards/index',{title:'Overview',stats});
  }
  const [applications]=await db.execute('SELECT * FROM provider_applications WHERE user_id=? ORDER BY created_at DESC LIMIT 1',[user.id]);
  let application=applications[0]||null;
  // Keep legacy provider profiles in sync with the application workflow.
  // This prevents an already-approved pharmacy from being trapped on /apply
  // when its profile predates provider_applications.
  if(!application&&user.role==='pharmacy'){
   const [profiles]=await db.execute("SELECT approval_status AS status FROM pharmacies WHERE owner_user_id=? ORDER BY created_at DESC LIMIT 1",[user.id]);
   if(profiles[0])application=profiles[0];
  }else if(!application&&user.role==='institution'){
   const [profiles]=await db.execute("SELECT approval_status AS status FROM institutions WHERE owner_user_id=? ORDER BY created_at DESC LIMIT 1",[user.id]);
   if(profiles[0])application=profiles[0];
  }else if(!application&&user.role==='professional'){
   const [profiles]=await db.execute("SELECT verification_status AS status FROM professional_profiles WHERE user_id=? LIMIT 1",[user.id]);
   if(profiles[0])application=profiles[0];
  }
  if(!application||!['approved','verified'].includes(application.status))return res.redirect('/apply');
  if(activeRole==='professional'&&user.role==='professional'){
   const [[profile]]=await db.execute("SELECT verification_status FROM professional_profiles WHERE user_id=? LIMIT 1",[user.id]);
   if(!profile||profile.verification_status!=='verified'){req.session.user.activeRole='patient';req.flash('info','Your professional workspace becomes available after credential verification. You are viewing your patient account.');return res.redirect('/dashboard');}
  }
  let pharmacyAccount=null;let providerName=user.name,stats={primary:0,secondary:0,tertiary:0},labels={primary:'Appointments',secondary:'Orders',tertiary:'Home visit requests'};
  if(activeRole==='professional'){
   const [[appointments]]=await db.execute('SELECT COUNT(*) AS total FROM appointments WHERE provider_user_id=?',[user.id]);
   const [[availableVisits]]=await db.execute(`SELECT COUNT(*) AS total FROM home_visit_requests h
    JOIN professional_profiles p ON p.user_id=? AND p.verification_status='verified'
    LEFT JOIN professional_preferences pref ON pref.user_id=p.user_id
    WHERE h.status='pending' AND h.provider_user_id IS NULL
     AND (LOWER(h.profession_needed)=LOWER(p.profession) OR LOWER(p.profession) LIKE CONCAT('%',LOWER(h.profession_needed),'%') OR h.profession_needed='Other healthcare professional')
     AND COALESCE(pref.accepts_home_visits,1)=1
     AND ((pref.county IS NULL AND pref.town IS NULL) OR (pref.county IS NOT NULL AND LOWER(h.address) LIKE CONCAT('%',LOWER(pref.county),'%')) OR (pref.town IS NOT NULL AND LOWER(h.address) LIKE CONCAT('%',LOWER(pref.town),'%')))
     AND (pref.available_days IS NULL OR h.preferred_at IS NULL OR (JSON_CONTAINS(pref.available_days,JSON_QUOTE(DAYNAME(h.preferred_at))) AND TIME(h.preferred_at)>=COALESCE(pref.start_time,'00:00:00') AND TIME(h.preferred_at)<=COALESCE(pref.end_time,'23:59:59')))`,[user.id]);
   const [[activeVisits]]=await db.execute("SELECT COUNT(*) AS total FROM home_visit_requests WHERE provider_user_id=? AND status IN ('accepted','in_progress')",[user.id]);
   stats.primary=appointments.total;stats.secondary=availableVisits.total;stats.tertiary=activeVisits.total;labels={primary:'Appointments',secondary:'Available home visits',tertiary:'Active home visits'};
  }else if(user.role==='pharmacy'){
   const [[pharmacy]]=await db.execute('SELECT id,name FROM pharmacies WHERE owner_user_id=? LIMIT 1',[user.id]);
   if(pharmacy){pharmacyAccount=pharmacy;providerName=pharmacy.name;const [[products]]=await db.execute('SELECT COUNT(*) AS total FROM medicine_products WHERE pharmacy_id=?',[pharmacy.id]);const [[orders]]=await db.execute('SELECT COUNT(*) AS total FROM medicine_orders WHERE pharmacy_id=?',[pharmacy.id]);stats.primary=products.total;stats.secondary=orders.total;}
   labels={primary:'Medicine listings',secondary:'Customer orders',tertiary:'Pending prescriptions'};
  }else if(user.role==='institution'){
   const [[facility]]=await db.execute('SELECT id,name FROM institutions WHERE owner_user_id=? LIMIT 1',[user.id]);
   if(facility){providerName=facility.name;const [[appointments]]=await db.execute('SELECT COUNT(*) AS total FROM appointments WHERE institution_id=?',[facility.id]);stats.primary=appointments.total;}
   labels={primary:'Appointments',secondary:'Clinical team members',tertiary:'Patient enquiries'};
  }
  res.render('dashboards/provider',{title:'Provider workspace',providerName,pharmacy:pharmacyAccount,role:user.role,stats,labels});
 }catch(err){next(err);}
});
module.exports=router;
