const db = require('../config/db');
exports.requireAuth = async (req, res, next) => {
  if (!req.session.user) {
    req.flash('error', 'Please sign in to continue.');
    return res.redirect('/login');
  }
  try {
    const [rows] = await db.execute("SELECT u.account_status,u.role,EXISTS(SELECT 1 FROM professional_profiles pp WHERE pp.user_id=u.id AND pp.verification_status='verified') AS professional_verified FROM users u WHERE u.id=? LIMIT 1",[req.session.user.id]);
    if (!rows.length || rows[0].account_status === 'suspended') {
      req.session.destroy(()=>{});
      res.clearCookie('medihome.sid');
      req.flash('error','Your account is not active. Please contact MediHome support.');
      return res.redirect('/login');
    }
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
  const activeRole = actualRole === 'professional' ? (user.activeRole || 'patient') : actualRole;

  // A dual-role professional always retains access to their own patient
  // features. Workspace switching controls professional tools, not personal care.
  const personalPatientAccess = actualRole === 'professional' && roles.includes('patient');
  const professionalWorkspaceAccess = actualRole === 'professional'
    && roles.includes('professional')
    && activeRole === 'professional';
  const standardRoleAccess = actualRole !== 'professional' && roles.includes(actualRole);

  if (!personalPatientAccess && !professionalWorkspaceAccess && !standardRoleAccess) {
    return res.status(403).render('error', { title: 'Access denied', message: 'You do not have permission to access this area.' });
  }
  next();
};
