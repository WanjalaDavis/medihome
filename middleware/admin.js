const { requireAuth, requireRole } = require('./auth');
exports.requireAdmin = [requireAuth, requireRole('admin')];
