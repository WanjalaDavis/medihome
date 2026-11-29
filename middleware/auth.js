exports.requireAuth = (req, res, next) => {
  if (!req.session.user) {
    req.flash('error', 'Please sign in to continue.');
    return res.redirect('/login');
  }
  next();
};

exports.requireRole = (...roles) => (req, res, next) => {
  if (!req.session.user || !roles.includes(req.session.user.role)) {
    return res.status(403).render('error', { title: 'Access denied', message: 'You do not have permission to access this area.' });
  }
  next();
};
