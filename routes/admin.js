const router = require('express').Router();
const path = require('path');
const fs = require('fs');
const { requireAdmin } = require('../middleware/admin');
const db = require('../config/db');
const {notifyUser}=require('../services/notification-mail');
router.use(requireAdmin);

async function requireVerification(req,res,next){
  try {
    const [rows]=await db.execute('SELECT access_role,permissions FROM admin_access WHERE user_id=?',[req.session.user.id]);
    let permissions=rows[0]?.permissions;
    if(typeof permissions==='string'){try{permissions=JSON.parse(permissions);}catch{permissions=[];}}
    if(rows[0]?.access_role==='super_admin'||(Array.isArray(permissions)&&permissions.includes('verification.manage'))) return next();
    return res.status(403).render('error',{title:'Permission denied',message:'You do not have permission to review licence applications.'});
  }catch(err){next(err);}
}

router.get('/', async (req, res, next) => {
  try {
    const [access]=await db.execute('SELECT access_role FROM admin_access WHERE user_id=?',[req.session.user.id]);
    if(access[0]?.access_role!=='super_admin'){
      const destinations={platform_admin:'/admin/users',finance:'/admin/finance',verification:'/admin/verification',support:'/admin/users'};
      return res.redirect(destinations[access[0]?.access_role]||'/login');
    }
    const queries = await Promise.all([
      db.execute('SELECT COUNT(*) AS total FROM users'),
      db.execute("SELECT COUNT(*) AS total FROM users WHERE role='patient'"),
      db.execute("SELECT COUNT(*) AS total FROM users WHERE role='professional' AND account_status='active'"),
      db.execute("SELECT COUNT(*) AS total FROM pharmacies WHERE approval_status='approved'"),
      db.execute("SELECT COUNT(*) AS total FROM institutions WHERE approval_status='approved'"),
      db.execute("SELECT COUNT(*) AS total FROM users WHERE account_status='pending'"),
      db.execute("SELECT COUNT(*) AS total FROM provider_applications WHERE kind='professional' AND status IN ('pending','under_review')"),
      db.execute("SELECT COUNT(*) AS total FROM provider_applications WHERE kind='pharmacy' AND status IN ('pending','under_review')"),
      db.execute("SELECT COUNT(*) AS total FROM provider_applications WHERE kind='institution' AND status IN ('pending','under_review')"),
      db.execute("SELECT COUNT(*) AS total FROM provider_applications WHERE kind='courier' AND status IN ('pending','under_review')"),
      db.execute("SELECT DATE_FORMAT(created_at,'%Y-%m') AS month_key, COUNT(*) AS total FROM users WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 6 MONTH) GROUP BY month_key ORDER BY month_key"),
      db.execute("SELECT role, COUNT(*) AS total FROM users GROUP BY role"),
      db.execute("SELECT status, COUNT(*) AS total FROM appointments GROUP BY status"),
      db.execute("SELECT id, full_name, email, role, account_status, created_at FROM users ORDER BY created_at DESC LIMIT 7"),
      db.execute("SELECT a.id,u.full_name,u.email,a.profession,a.regulator,a.registration_number,a.status AS verification_status,a.created_at FROM provider_applications a JOIN users u ON u.id=a.user_id WHERE a.kind='professional' AND a.status IN ('pending','under_review') ORDER BY a.created_at ASC LIMIT 10"),
      db.execute("SELECT a.id,a.organisation_name AS name,a.institution_type AS category,a.registration_number,a.status AS approval_status,a.created_at FROM provider_applications a WHERE a.kind='institution' AND a.status IN ('pending','under_review') ORDER BY a.created_at ASC LIMIT 10"),
      db.execute("SELECT a.id,a.organisation_name AS name,a.licence_number AS registration_number,a.status AS approval_status,a.created_at FROM provider_applications a WHERE a.kind='pharmacy' AND a.status IN ('pending','under_review') ORDER BY a.created_at ASC LIMIT 10"),
      db.execute("SELECT l.action,l.entity_type,l.entity_id,l.created_at,u.full_name AS actor FROM audit_logs l LEFT JOIN users u ON u.id=l.actor_user_id ORDER BY l.created_at DESC LIMIT 7"),
      db.execute("SELECT a.id,u.full_name,u.email,cp.vehicle_type,cp.vehicle_registration,a.registration_number,a.status AS approval_status,a.created_at FROM provider_applications a JOIN users u ON u.id=a.user_id LEFT JOIN carrier_profiles cp ON cp.user_id=a.user_id WHERE a.kind='courier' AND a.status IN ('pending','under_review') ORDER BY a.created_at ASC LIMIT 20")
    ]);
    const count = i => Number(queries[i][0][0]?.total || 0);
    const monthRows=queries[10][0],monthLabels=[],monthValues=[];
    for(let offset=5;offset>=0;offset--){const d=new Date();d.setDate(1);d.setMonth(d.getMonth()-offset);const key=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');monthLabels.push(d.toLocaleString('en',{month:'short'}));monthValues.push(Number(monthRows.find(row=>row.month_key===key)?.total||0));}
    const roleMap=Object.fromEntries(queries[11][0].map(row=>[row.role,Number(row.total)]));
    const appointmentMap=Object.fromEntries(queries[12][0].map(row=>[row.status,Number(row.total)]));
    const pending=count(6)+count(7)+count(8)+count(9);
    res.render('admin/index',{title:'Admin overview',
      metrics:{users:count(0),patients:count(1),professionals:count(2),pharmacies:count(3),institutions:count(4),pendingUsers:count(5),pendingProfessionals:count(6),pendingPharmacies:count(7),pendingInstitutions:count(8),pendingCarriers:count(9),pending},
      charts:{months:monthLabels,registrations:monthValues,roles:['patient','professional','pharmacy','institution','courier','admin'].map(role=>roleMap[role]||0),appointments:['pending','confirmed','completed','cancelled'].map(status=>appointmentMap[status]||0)},
      recentUsers:queries[13][0],professionalQueue:queries[14][0],institutionQueue:queries[15][0],pharmacyQueue:queries[16][0],auditLogs:queries[17][0],carrierQueue:queries[18][0]
    });
  } catch(err){next(err);}
});

router.get('/applications/:id/document', requireVerification, async (req,res,next) => {
  try {
    if(!/^\d+$/.test(req.params.id)) return res.sendStatus(404);
    const [rows]=await db.execute('SELECT document_path,document_original_name FROM provider_applications WHERE id=?',[req.params.id]);
    if(!rows.length) return res.sendStatus(404);
    const root=path.resolve(__dirname,'..','storage','applications');
    const fileName=path.basename(rows[0].document_path);
    if(fileName!==rows[0].document_path) return res.sendStatus(404);
    const filePath=path.join(root,fileName);
    if(!fs.existsSync(filePath)) return res.sendStatus(404);
    res.setHeader('X-Content-Type-Options','nosniff');
    res.download(filePath, path.basename(rows[0].document_original_name));
  } catch(err){next(err);}
});

router.post('/reviews/:kind/:id', requireVerification, async (req,res,next) => {
  const {kind,id}=req.params,decision=req.body.decision;
  if(!/^\d+$/.test(id)||!['approve','reject'].includes(decision)||!['professional','pharmacy','institution','courier'].includes(kind)){
    req.flash('error','That review action is not valid.');return res.redirect('/admin');
  }
  let conn;
  try{
    conn=await db.getConnection();await conn.beginTransaction();
    const [rows]=await conn.execute('SELECT user_id,kind,status FROM provider_applications WHERE id=? FOR UPDATE',[id]);
    if(!rows.length||rows[0].kind!==kind||!['pending','under_review'].includes(rows[0].status)) throw new Error('Application not found or already reviewed.');
    const userId=rows[0].user_id;
    const newStatus=decision==='approve'?'approved':'rejected';
    await conn.execute('UPDATE provider_applications SET status=?,reviewed_by=?,reviewed_at=NOW(),review_notes=? WHERE id=?',[newStatus,req.session.user.id,req.body.reason||null,id]);
    if(kind==='professional') await conn.execute('UPDATE professional_profiles SET verification_status=?,verified_at=? WHERE user_id=?',[decision==='approve'?'verified':'rejected',decision==='approve'?new Date():null,userId]);
    if(kind==='pharmacy') await conn.execute('UPDATE pharmacies SET approval_status=? WHERE owner_user_id=?',[newStatus,userId]);
    if(kind==='institution') await conn.execute('UPDATE institutions SET approval_status=? WHERE owner_user_id=?',[newStatus,userId]);
    if(kind==='courier') await conn.execute('UPDATE carrier_profiles SET verification_status=?,verified_at=? WHERE user_id=?',[decision==='approve'?'verified':'rejected',decision==='approve'?new Date():null,userId]);
    if(kind==='courier') await conn.execute("UPDATE users SET role=?,account_status='active' WHERE id=?",[decision==='approve'?'courier':'patient',userId]);
    else await conn.execute('UPDATE users SET account_status=? WHERE id=?',[decision==='approve'?'active':'rejected',userId]);
    await conn.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)',[req.session.user.id,kind+'_'+decision,kind,id,req.ip]);
    await conn.commit();
    await notifyUser(userId,{subject:'MediHome application '+newStatus,title:'Your '+kind+' application was '+newStatus,message:decision==='approve'?'Your application has been approved. You can now sign in and access the relevant MediHome workspace.':'Your application was not approved. Sign in to review any feedback provided by the administrator.',actionUrl:'/dashboard'});
    req.flash('success','Application '+(decision==='approve'?'approved':'rejected')+'. The applicant can now sign in '+(decision==='approve'?'to their approved provider account.':'and view the application outcome.'));
  }catch(err){if(conn)await conn.rollback();req.flash('error',err.message||'Unable to complete that review.');}
  finally{if(conn)conn.release();}
  res.redirect('/admin');
});
module.exports=router;


