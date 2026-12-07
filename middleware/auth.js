const db = require('../config/db');
exports.requireAuth = async (req, res, next) => {
  if (!req.session.user) {
    req.flash('error', 'Please sign in to continue.');
    return res.redirect('/login');
  }
  try {
    const [rows] = await db.execute("SELECT u.account_status,u.role,u.profile_picture,EXISTS(SELECT 1 FROM professional_profiles pp WHERE pp.user_id=u.id AND pp.verification_status='verified') AS professional_verified,EXISTS(SELECT 1 FROM institutions i WHERE i.owner_user_id=u.id AND i.approval_status='approved') AS approved_institution,EXISTS(SELECT 1 FROM carrier_profiles cp WHERE cp.user_id=u.id AND cp.verification_status='verified') AS carrier_verified FROM users u WHERE u.id=? LIMIT 1",[req.session.user.id]);
    if (!rows.length || rows[0].account_status === 'suspended') {
      req.session.destroy(()=>{});
      res.clearCookie('medihome.sid');
      req.flash('error','Your account is not active. Please contact MediHome support.');
      return res.redirect('/login');
    }
    // An approved institution registration is an organisation-only account.
    // Reconcile older accounts that were originally created with the patient role.
    if(rows[0].role==='patient' && Number(rows[0].approved_institution)===1){
      await db.execute("UPDATE users SET role='institution',account_status='active' WHERE id=? AND role='patient'",[req.session.user.id]);
      await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'patient_account_converted_to_institution','user',req.session.user.id,req.ip]);
      rows[0].role='institution';
    }
    req.session.user.role=rows[0].role;
    req.session.user.profilePicture=rows[0].profile_picture||null;
    if(rows[0].role==='institution')delete req.session.user.activeRole;
    if(req.session.user.role==='courier'){req.session.user.activeRole='patient';req.session.user.carrierVerified=Number(rows[0].carrier_verified)===1;}
    if(req.session.user.role==='professional'){
      req.session.user.activeRole=req.session.user.activeRole||'patient';
      req.session.user.professionalVerified=Number(rows[0].professional_verified)===1;
    }
    next();
  } catch (err) { next(err); }
};
exports.requireRole = (...roles) => (req, res, next) => {
  const user = req.session.user;
  if (!user) {
    return res.status(403).render('error', { title: 'Access denied', message: 'You do not have permission to access this area.' });
  }

  const actualRole = user.role;
  const activeRole = ['professional','courier'].includes(actualRole) ? (user.activeRole || 'patient') : actualRole;

  // A dual-role professional always retains access to their own patient
  // features. Workspace switching controls professional tools, not personal care.
  const personalPatientAccess = ['professional','courier'].includes(actualRole) && roles.includes('patient');
  const professionalWorkspaceAccess = actualRole === 'professional'
    && roles.includes('professional')
    && activeRole === 'professional';
  const courierWorkspaceAccess = actualRole === 'courier' && roles.includes('courier') && user.carrierVerified === true;
  const standardRoleAccess = !['professional','courier'].includes(actualRole) && roles.includes(actualRole);

  if (!personalPatientAccess && !professionalWorkspaceAccess && !courierWorkspaceAccess && !standardRoleAccess) {
    return res.status(403).render('error', { title: 'Access denied', message: 'You do not have permission to access this area.' });
  }
  next();
};
