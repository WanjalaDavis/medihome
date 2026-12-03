const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { body, validationResult } = require('express-validator');
const { requireAdmin } = require('../middleware/admin');
const db = require('../config/db');
const {notifyUser}=require('../services/notification-mail');

router.use(requireAdmin);

const rolePermissions = {
  super_admin: ['users.read','users.manage','admins.manage','finance.read','settings.manage','audit.read','verification.manage'],
  platform_admin: ['users.read','users.manage','verification.manage','audit.read'],
  finance: ['finance.read','audit.read'],
  verification: ['verification.manage','users.read','audit.read'],
  support: ['users.read']
};
const allowedRoles = Object.keys(rolePermissions);
const has = (req, permission) => req.adminAccess?.access_role === 'super_admin' ||
  (Array.isArray(req.adminAccess?.permissions) && req.adminAccess.permissions.includes(permission));

router.use(async (req,res,next) => {
  try {
    const [rows] = await db.execute('SELECT access_role,permissions FROM admin_access WHERE user_id=?',[req.session.user.id]);
    if (!rows.length) return res.status(403).render('error',{title:'Administrator access not configured',message:'Ask a super administrator to configure your access.'});
    let permissions = rows[0].permissions;
    if (typeof permissions === 'string') { try { permissions = JSON.parse(permissions); } catch { permissions=[]; } }
    req.adminAccess = { access_role: rows[0].access_role, permissions: Array.isArray(permissions) ? permissions : [] };
    next();
  } catch(err) { next(err); }
});
function guard(permission) {
  return (req,res,next) => has(req,permission) ? next() : res.status(403).render('error',{title:'Permission denied',message:'Your administrator account does not have permission to perform this action.'});
}
async function audit(req,action,type,id,reason=null) {
  await db.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)',
    [req.session.user.id,action,type,id,req.ip]);
  if (reason && id) await db.execute('INSERT INTO admin_account_actions(target_user_id,actor_user_id,action,reason) VALUES(?,?,?,?)',
    [id,req.session.user.id,action,reason]);
}
function page(res,title,section,data={}) {
  return res.render('admin/control',{title,section,adminAccess:data.adminAccess, ...data});
}

router.get('/users',guard('users.read'),async(req,res,next)=>{
  try {
    const q=String(req.query.q||'').trim().slice(0,100), role=String(req.query.role||''), status=String(req.query.status||'');
    const where=[],params=[];
    if(q){where.push('(u.full_name LIKE ? OR u.email LIKE ? OR u.phone LIKE ?)');params.push('%'+q+'%','%'+q+'%','%'+q+'%');}
    if(['patient','professional','pharmacy','institution','admin'].includes(role)){where.push('u.role=?');params.push(role);}
    if(['active','pending','suspended','rejected'].includes(status)){where.push('u.account_status=?');params.push(status);}
    const sql=`SELECT u.id,u.full_name,u.email,u.phone,u.role,u.account_status,u.created_at,
      CASE WHEN u.role='professional' THEN pp.verification_status WHEN u.role='pharmacy' THEN ph.approval_status WHEN u.role='institution' THEN ins.approval_status ELSE NULL END AS verification_status
      FROM users u LEFT JOIN professional_profiles pp ON pp.user_id=u.id
      LEFT JOIN pharmacies ph ON ph.owner_user_id=u.id LEFT JOIN institutions ins ON ins.owner_user_id=u.id
      ${where.length?'WHERE '+where.join(' AND '):''} ORDER BY u.created_at DESC LIMIT 200`;
    const [users]=await db.execute(sql,params);
    page(res,'User management','users',{users,filters:{q,role,status},adminAccess:req.adminAccess,canManage:has(req,'users.manage')});
  }catch(e){next(e);}
});
router.post('/users/:id/status',guard('users.manage'),[
  body('action').isIn(['suspend','reactivate']),
  body('reason').trim().isLength({min:5,max:500})
],async(req,res,next)=>{
  const id=req.params.id, errors=validationResult(req);
  if(!/^\d+$/.test(id)||!errors.isEmpty()){req.flash('error','Provide a valid account action and a reason of at least five characters.');return res.redirect('/admin/users');}
  const action=req.body.action==='suspend'?'suspended':'reactivated';
  const accountStatus=action==='suspended'?'suspended':'active';
  try{
    const conn=await db.getConnection();
    try{
      await conn.beginTransaction();
      const [rows]=await conn.execute('SELECT id,role,account_status FROM users WHERE id=? FOR UPDATE',[id]);
      if(!rows.length)throw new Error('Account not found.');
      if(rows[0].role==='admin')throw new Error('Administrator accounts cannot be suspended from user management. Use administrator access management.');
      if(rows[0].account_status==='rejected')throw new Error('Rejected applications cannot be reactivated here.');
      if(action==='suspended'&&rows[0].account_status!=='active')throw new Error('Only active accounts can be suspended.');
      if(action==='reactivated'&&rows[0].account_status!=='suspended')throw new Error('Only suspended accounts can be reactivated.');
      await conn.execute('UPDATE users SET account_status=? WHERE id=?',[accountStatus,id]);
      await conn.execute('INSERT INTO admin_account_actions(target_user_id,actor_user_id,action,reason) VALUES(?,?,?,?)',[id,req.session.user.id,action,req.body.reason.trim()]);
      await conn.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)',[req.session.user.id,'user_'+action,'user',id,req.ip]);
      await conn.commit();
    }catch(e){await conn.rollback();throw e;}finally{conn.release();}
    req.flash('success',action==='suspended'?'Account suspended.':'Account reactivated.');
    res.redirect('/admin/users');
  }catch(e){req.flash('error',e.message||'Unable to update account.');res.redirect('/admin/users');}
});
router.get('/administrators',guard('admins.manage'),async(req,res,next)=>{
 try{
  const [admins]=await db.execute(`SELECT u.id,u.full_name,u.email,u.account_status,u.created_at,a.access_role,a.permissions
    FROM users u LEFT JOIN admin_access a ON a.user_id=u.id WHERE u.role='admin' ORDER BY u.created_at`);
  for(const a of admins){if(typeof a.permissions==='string'){try{a.permissions=JSON.parse(a.permissions);}catch{a.permissions=[];}}}
  page(res,'Administrator management','administrators',{admins,roles:allowedRoles,rolePermissions,adminAccess:req.adminAccess});
 }catch(e){next(e);}
});
router.post('/administrators',guard('admins.manage'),[
 body('full_name').trim().isLength({min:2,max:120}),
 body('email').trim().isEmail().normalizeEmail(),
 body('password').isLength({min:12,max:128}),
 body('access_role').isIn(['platform_admin','finance','verification','support'])
],async(req,res)=>{
 const errors=validationResult(req);
 if(!errors.isEmpty()){req.flash('error',errors.array()[0].msg);return res.redirect('/admin/administrators');}
 try{
  const email=req.body.email.toLowerCase().trim();
  const [exists]=await db.execute('SELECT id FROM users WHERE email=?',[email]);
  if(exists.length)throw new Error('That email is already registered.');
  const hash=await bcrypt.hash(req.body.password,12);
  const conn=await db.getConnection();
  try{
   await conn.beginTransaction();
   const [created]=await conn.execute("INSERT INTO users(full_name,email,phone,password_hash,role,account_status,email_verified_at) VALUES(?,?, 'Not provided',?,'admin','active',NOW())",[req.body.full_name.trim(),email,hash]);
   const permissions=JSON.stringify(rolePermissions[req.body.access_role]);
   await conn.execute('INSERT INTO admin_access(user_id,access_role,permissions,created_by) VALUES(?,?,?,?)',[created.insertId,req.body.access_role,permissions,req.session.user.id]);
   await conn.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)',[req.session.user.id,'admin_created','user',created.insertId,req.ip]);
   await conn.commit();
  }catch(e){await conn.rollback();throw e;}finally{conn.release();}
  req.flash('success','Administrator account created. Share the temporary sign-in details securely; never send the password over email.');
 }catch(e){req.flash('error',e.message||'Unable to create administrator.');}
 res.redirect('/admin/administrators');
});
router.post('/administrators/:id/role',guard('admins.manage'),[
 body('access_role').isIn(['platform_admin','finance','verification','support'])
],async(req,res)=>{
 if(!/^\d+$/.test(req.params.id)||!validationResult(req).isEmpty()){req.flash('error','Invalid administrator role.');return res.redirect('/admin/administrators');}
 try{
  if(String(req.params.id)===String(req.session.user.id))throw new Error('You cannot change your own administrator role.');
  const [target]=await db.execute("SELECT id FROM users WHERE id=? AND role='admin'",[req.params.id]);
  if(!target.length)throw new Error('Administrator not found.');
  await db.execute('UPDATE admin_access SET access_role=?,permissions=? WHERE user_id=?',[req.body.access_role,JSON.stringify(rolePermissions[req.body.access_role]),req.params.id]);
  await db.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)',[req.session.user.id,'admin_role_changed','user',req.params.id,req.ip]);
  req.flash('success','Administrator permissions updated.');
 }catch(e){req.flash('error',e.message);}
 res.redirect('/admin/administrators');
});
router.post('/administrators/:id/status',guard('admins.manage'),[
 body('action').isIn(['suspend','reactivate']),
 body('reason').trim().isLength({min:5,max:500})
],async(req,res)=>{
 if(!/^\d+$/.test(req.params.id)||!validationResult(req).isEmpty()){req.flash('error','Provide a valid administrator action and reason.');return res.redirect('/admin/administrators');}
 try{
  if(String(req.params.id)===String(req.session.user.id))throw new Error('You cannot suspend your own administrator account.');
  const [target]=await db.execute("SELECT u.id,u.account_status,a.access_role FROM users u JOIN admin_access a ON a.user_id=u.id WHERE u.id=? AND u.role='admin'",[req.params.id]);
  if(!target.length)throw new Error('Administrator not found.');
  if(target[0].access_role==='super_admin')throw new Error('Super administrator accounts are protected from suspension here.');
  const status=req.body.action==='suspend'?'suspended':'active';
  if(req.body.action==='suspend'&&target[0].account_status!=='active')throw new Error('Only active administrator accounts can be suspended.');
  if(req.body.action==='reactivate'&&target[0].account_status!=='suspended')throw new Error('Only suspended administrator accounts can be reactivated.');
  const action=req.body.action==='suspend'?'suspended':'reactivated';
  await db.execute('UPDATE users SET account_status=? WHERE id=?',[status,req.params.id]);
  await db.execute('INSERT INTO admin_account_actions(target_user_id,actor_user_id,action,reason) VALUES(?,?,?,?)',[req.params.id,req.session.user.id,action,req.body.reason.trim()]);
  await db.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)',[req.session.user.id,'admin_'+action,'user',req.params.id,req.ip]);
  req.flash('success','Administrator account '+action+'.');
 }catch(e){req.flash('error',e.message||'Unable to update administrator.');}
 res.redirect('/admin/administrators');
});
router.get('/verification',guard('verification.manage'),async(req,res,next)=>{
 try{
  const [applications]=await db.execute(`SELECT a.id,a.kind,a.organisation_name,a.profession,a.regulator,a.registration_number,a.licence_number,a.institution_type,a.address,a.status,a.created_at,u.full_name,u.email
   FROM provider_applications a JOIN users u ON u.id=a.user_id
   WHERE a.status IN ('pending','under_review') ORDER BY a.created_at ASC LIMIT 200`);
  page(res,'Verification centre','verification',{applications,adminAccess:req.adminAccess});
 }catch(e){next(e);}
});
router.post('/verification/:kind/:id',guard('verification.manage'),[
 body('decision').isIn(['approve','reject']),
 body('reason').optional({checkFalsy:true}).trim().isLength({max:500})
],async(req,res)=>{
 const {kind,id}=req.params,decision=req.body.decision;
 if(!/^\d+$/.test(id)||!['professional','pharmacy','institution'].includes(kind)||!validationResult(req).isEmpty()){req.flash('error','Invalid application review request.');return res.redirect('/admin/verification');}
 const conn=await db.getConnection();
 try{
  await conn.beginTransaction();
  const [rows]=await conn.execute('SELECT user_id,kind,status FROM provider_applications WHERE id=? FOR UPDATE',[id]);
  if(!rows.length||rows[0].kind!==kind||!['pending','under_review'].includes(rows[0].status))throw new Error('This application is no longer awaiting review.');
  const userId=rows[0].user_id,newStatus=decision==='approve'?'approved':'rejected';
  await conn.execute('UPDATE provider_applications SET status=?,reviewed_by=?,reviewed_at=NOW(),review_notes=? WHERE id=?',[newStatus,req.session.user.id,req.body.reason||null,id]);
  if(kind==='professional')await conn.execute('UPDATE professional_profiles SET verification_status=?,verified_at=? WHERE user_id=?',[decision==='approve'?'verified':'rejected',decision==='approve'?new Date():null,userId]);
  if(kind==='pharmacy')await conn.execute('UPDATE pharmacies SET approval_status=? WHERE owner_user_id=?',[newStatus,userId]);
  if(kind==='institution')await conn.execute('UPDATE institutions SET approval_status=? WHERE owner_user_id=?',[newStatus,userId]);
  if(kind==='professional'&&decision==='reject')await conn.execute("UPDATE users SET role='patient',account_status='active' WHERE id=?",[userId]);
  else await conn.execute('UPDATE users SET account_status=? WHERE id=?',[decision==='approve'?'active':'rejected',userId]);
  await conn.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)',[req.session.user.id,kind+'_'+decision,kind,id,req.ip]);
  await conn.commit();await notifyUser(userId,{subject:'MediHome application '+newStatus,title:'Your '+kind+' application was '+newStatus,message:decision==='approve'?'Your application has been approved. You can now sign in and access the relevant MediHome workspace.':'Your application was not approved. Sign in to review any feedback provided by the administrator.',actionUrl:'/dashboard'});req.flash('success','Application '+newStatus+'.');
 }catch(e){await conn.rollback();req.flash('error',e.message||'Unable to review application.');}
 finally{conn.release();}
 res.redirect('/admin/verification');
});
router.get('/finance',guard('finance.read'),async(req,res,next)=>{
 try{
  const [summary]=await db.execute(`SELECT COUNT(*) AS attempts,
    COALESCE(SUM(status='paid'),0) AS paid_count,
    COALESCE(SUM(status IN ('pending','initiating')),0) AS pending_count,
    COALESCE(SUM(status='failed'),0) AS failed_count,
    COALESCE(SUM(status='review'),0) AS review_count,
    COALESCE(SUM(CASE WHEN status='paid' THEN COALESCE(paid_amount,amount) ELSE 0 END),0) AS paid_total
    FROM mpesa_payments`);
  const [monthly]=await db.execute(`SELECT DATE_FORMAT(created_at,'%Y-%m') AS month_key,
    SUM(CASE WHEN status='paid' THEN COALESCE(paid_amount,amount) ELSE 0 END) AS paid_total,
    COUNT(*) AS attempts FROM mpesa_payments WHERE created_at>=DATE_SUB(CURDATE(),INTERVAL 11 MONTH)
    GROUP BY month_key ORDER BY month_key`);
  const [recent]=await db.execute(`SELECT p.id,p.order_id,p.amount,p.paid_amount,p.phone_number,p.mpesa_receipt_number,p.status,p.created_at,
    u.full_name AS patient_name FROM mpesa_payments p JOIN users u ON u.id=p.patient_id ORDER BY p.created_at DESC LIMIT 100`);
  const [orders]=await db.execute(`SELECT COUNT(*) AS total_orders,COALESCE(SUM(total_amount),0) AS order_value,
    SUM(payment_status='paid') AS paid_orders FROM medicine_orders`);
  page(res,'Financial reports','finance',{summary:summary[0],monthly,recent,orders:orders[0],adminAccess:req.adminAccess});
 }catch(e){next(e);}
});
router.get('/audit',guard('audit.read'),async(req,res,next)=>{
 try{
  const q=String(req.query.q||'').trim().slice(0,100), action=String(req.query.action||'').trim().slice(0,120);
  const where=[],params=[];
  if(q){where.push('(u.full_name LIKE ? OR u.email LIKE ? OR l.entity_type LIKE ? OR CAST(l.entity_id AS CHAR) LIKE ?)');params.push(...Array(4).fill('%'+q+'%'));}
  if(action){where.push('l.action=?');params.push(action);}
  const [logs]=await db.execute(`SELECT l.id,l.action,l.entity_type,l.entity_id,l.ip_address,l.created_at,u.full_name AS actor,u.email
    FROM audit_logs l LEFT JOIN users u ON u.id=l.actor_user_id ${where.length?'WHERE '+where.join(' AND '):''}
    ORDER BY l.created_at DESC LIMIT 300`,params);
  const [actions]=await db.execute('SELECT DISTINCT action FROM audit_logs ORDER BY action LIMIT 100');
  page(res,'Audit history','audit',{logs,actions:actions.map(x=>x.action),filters:{q,action},adminAccess:req.adminAccess});
 }catch(e){next(e);}
});
router.get('/settings',guard('settings.manage'),async(req,res,next)=>{
 try{
  const [settings]=await db.execute('SELECT setting_key,setting_value,updated_at FROM admin_settings ORDER BY setting_key');
  page(res,'Platform settings','settings',{settings,adminAccess:req.adminAccess});
 }catch(e){next(e);}
});
router.post('/settings',guard('settings.manage'),[
 body('maintenance_mode').optional().isIn(['on','off']),
 body('new_registrations').optional().isIn(['on','off']),
 body('support_email').optional().isEmail().isLength({max:190})
],async(req,res)=>{
 const errors=validationResult(req);
 if(!errors.isEmpty()){req.flash('error','Check the settings values and try again.');return res.redirect('/admin/settings');}
 try{
  const values={maintenance_mode:req.body.maintenance_mode==='on'?'on':'off',new_registrations:req.body.new_registrations==='on'?'on':'off',support_email:String(req.body.support_email||'').trim().slice(0,190)};
  for(const [key,value] of Object.entries(values))await db.execute('INSERT INTO admin_settings(setting_key,setting_value,updated_by) VALUES(?,?,?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value),updated_by=VALUES(updated_by)',[key,value,req.session.user.id]);
  await db.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)',[req.session.user.id,'platform_settings_updated','platform_settings',null,req.ip]);
  req.flash('success','Platform settings saved. These are stored as platform controls; maintenance enforcement should be enabled only after its public-facing behaviour is configured.');
 }catch(e){req.flash('error','Unable to save platform settings.');}
 res.redirect('/admin/settings');
});

router.get('/subscriptions',guard('finance.read'),async(req,res,next)=>{
 try{
  const [plans]=await db.execute("SELECT id,code,name,description,monthly_price,currency,is_active FROM professional_plans ORDER BY FIELD(code,'basic','advanced','premium')");
  const [requests]=await db.execute("SELECT r.id,r.status,r.created_at,u.full_name,u.email,cp.name AS current_plan,rp.name AS requested_plan,rp.monthly_price FROM professional_upgrade_requests r JOIN users u ON u.id=r.user_id JOIN professional_plans cp ON cp.id=r.current_plan_id JOIN professional_plans rp ON rp.id=r.requested_plan_id ORDER BY FIELD(r.status,'pending','contacted','approved','rejected'),r.created_at DESC LIMIT 200");
  page(res,'Professional subscriptions','subscriptions',{plans,requests,canConfigure:has(req,'settings.manage'),adminAccess:req.adminAccess});
 }catch(e){next(e);}
});
router.post('/subscriptions/plans/:id/price',guard('settings.manage'),[
 body('monthly_price').isFloat({min:1,max:1000000})
],async(req,res)=>{
 if(!/^\d+$/.test(req.params.id)||!validationResult(req).isEmpty()){req.flash('error','Enter a valid monthly price in KES.');return res.redirect('/admin/subscriptions');}
 try{
  const [result]=await db.execute("UPDATE professional_plans SET monthly_price=? WHERE id=? AND code IN ('advanced','premium')",[Number(req.body.monthly_price),req.params.id]);
  if(!result.affectedRows)throw new Error('Plan not found or its price cannot be changed here.');
  await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'professional_plan_price_updated','professional_plan',req.params.id,req.ip]);
  req.flash('success','Monthly plan price saved. This does not activate any subscription.');
 }catch(e){req.flash('error',e.message||'Unable to update plan price.');}
 res.redirect('/admin/subscriptions');
});
router.post('/subscriptions/requests/:id/status',guard('finance.read'),[
 body('status').isIn(['contacted','rejected'])
],async(req,res)=>{
 if(!/^\d+$/.test(req.params.id)||!validationResult(req).isEmpty()){req.flash('error','Invalid subscription request action.');return res.redirect('/admin/subscriptions');}
 try{
  const [result]=await db.execute("UPDATE professional_upgrade_requests SET status=? WHERE id=? AND status IN ('pending','contacted')",[req.body.status,req.params.id]);
  if(!result.affectedRows)throw new Error('This request is no longer awaiting action.');
  await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'professional_upgrade_request_'+req.body.status,'professional_upgrade_request',req.params.id,req.ip]);
  req.flash('success',req.body.status==='contacted'?'Request marked for follow-up.':'Upgrade request rejected.');
 }catch(e){req.flash('error',e.message||'Unable to update upgrade request.');}
 res.redirect('/admin/subscriptions');
});

module.exports=router;
