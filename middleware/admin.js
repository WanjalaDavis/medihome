const { requireAuth, requireRole } = require('./auth');
const db = require('../config/db');

async function activeAdministrator(req,res,next) {
  try {
    const [rows] = await db.execute("SELECT account_status FROM users WHERE id=? AND role='admin' LIMIT 1",[req.session.user.id]);
    if (!rows.length || rows[0].account_status !== 'active') {
      req.session.destroy(()=>{});
      res.clearCookie('medihome.sid');
      return res.status(403).render('error',{title:'Administrator access disabled',message:'This administrator account is not active. Contact the platform owner.'});
    }
    next();
  } catch (err) { next(err); }
}
exports.requireAdmin = [requireAuth, requireRole('admin'), activeAdministrator];
