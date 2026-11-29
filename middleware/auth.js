const db = require('../config/db');
exports.requireAuth = async (req, res, next) => {
  if (!req.session.user) {
    req.flash('error', 'Please sign in to continue.');
    return res.redirect('/login');
  }
  try {
    const [rows] = await db.execute('SELECT account_status FROM users WHERE id=? LIMIT 1',[req.session.user.id]);
    if (!rows.length || rows[0].account_status === 'suspended') {
      req.session.destroy(()=>{});
      res.clearCookie('medihome.sid');
      req.flash('error','Your account is not active. Please contact MediHome support.');
      return res.redirect('/login');
    }
    next();
  } catch (err) { next(err); }
};
exports.requireRole = (...roles) => (req, res, next) => {
  if (!req.session.user || !roles.includes(req.session.user.role)) {
    return res.status(403).render('error', { title: 'Access denied', message: 'You do not have permission to access this area.' });
  }
  next();
};
