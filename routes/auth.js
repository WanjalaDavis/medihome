const router = require('express').Router();
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { body, validationResult } = require('express-validator');
const db = require('../config/db');

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false, message: 'Too many sign-in attempts. Please wait 15 minutes and try again.' });
const registerLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 8, standardHeaders: 'draft-7', legacyHeaders: false, message: 'Too many accounts created from this connection. Please try again later.' });

router.get('/login', (req, res) => {
  if (req.session.user) return res.redirect(req.session.user.role === 'admin' ? '/admin' : '/dashboard');
  res.render('auth/login', { title: 'Welcome back' });
});

router.post('/login', loginLimiter, [
  body('email').trim().isEmail().withMessage('Enter a valid email address.'),
  body('password').notEmpty().withMessage('Password is required.')
], async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) { req.flash('error', errors.array()[0].msg); return res.redirect('/login'); }
    const email = req.body.email.toLowerCase().trim();
    const [rows] = await db.execute('SELECT id, full_name, email, password_hash, role, account_status, email_verified_at, profile_picture FROM users WHERE email = ? LIMIT 1', [email]);
    const user = rows[0];
    if (!user || !(await bcrypt.compare(req.body.password, user.password_hash))) {
      req.flash('error', 'Invalid email or password.'); return res.redirect('/login');
    }
    if (user.account_status === 'suspended') {
      req.flash('error', 'Your account is suspended. Please contact MediHome support.');
      return res.redirect('/login');
    }
    if (!user.email_verified_at) {
      req.flash('error', 'Please verify your email address before signing in. Use the verification link sent during registration.');
      return res.redirect('/login');
    }
    req.session.regenerate(err => {
      if (err) return next(err);
      req.session.user = { id: user.id, name: user.full_name, email: user.email, role: user.role, profilePicture: user.profile_picture || null, activeRole: user.role==='professional'?'patient':user.role };
      req.session.save(err2 => err2 ? next(err2) : res.redirect((user.account_status === 'pending' || user.account_status === 'rejected') ? '/apply' : (user.role === 'admin' ? '/admin' : '/dashboard')));
    });
  } catch (err) { next(err); }
});

router.get('/register', (req, res) => {
  if (req.session.user) return res.redirect(req.session.user.role === 'admin' ? '/admin' : '/dashboard');
  res.render('auth/register', { title: 'Create your account' });
});

router.post('/register', registerLimiter, [
  body('full_name').trim().isLength({ min: 2, max: 120 }).withMessage('Enter your full name.'),
  body('email').trim().isEmail().withMessage('Enter a valid email address.'),
  body('phone').trim().isLength({ min: 7, max: 20 }).withMessage('Enter a valid phone number.'),
  body('password').isLength({ min: 10 }).withMessage('Use at least 10 characters for your password.'),
  body('confirm_password').custom((value, { req }) => value === req.body.password).withMessage('Passwords do not match.')
], async (req, res, next) => {
  try {
    const [registrationSetting] = await db.execute("SELECT setting_value FROM admin_settings WHERE setting_key='new_registrations' LIMIT 1");
    if (registrationSetting[0]?.setting_value === 'off') { req.flash('error', 'New registrations are temporarily unavailable. Please try again later.'); return res.redirect('/register'); }
    const errors = validationResult(req);
    if (!errors.isEmpty()) { req.flash('error', errors.array()[0].msg); return res.redirect('/register'); }
    const email = req.body.email.toLowerCase().trim();
    const [existing] = await db.execute('SELECT id FROM users WHERE email = ? LIMIT 1', [email]);
    if (existing.length) { req.flash('error', 'An account with this email already exists.'); return res.redirect('/register'); }
    const hash = await bcrypt.hash(req.body.password, 12);
    const fullName = req.body.full_name.trim();
    const [result] = await db.execute('INSERT INTO users (full_name,email,phone,password_hash,role) VALUES (?,?,?,?,?)', [fullName,email,req.body.phone.trim(),hash,'patient']);
    const accountTokens = require('../services/account-tokens');
    await accountTokens.issue({id:result.insertId,full_name:fullName,email},'verify');
    const mail = require('../services/account-mail');
    req.flash('success', mail.configured
      ? 'Your account has been created. Check your inbox and spam folder for the verification link before signing in.'
      : 'Your account has been created, but SMTP is not configured. In development, the verification link is printed in the server terminal. Configure SMTP in .env, then use Resend verification on this page.');
    return res.redirect('/login');
  } catch (err) { next(err); }
});

router.post('/logout', (req, res, next) => {
  req.session.destroy(err => {
    if (err) return next(err);
    res.clearCookie('medihome.sid');
    res.redirect('/login');
  });
});
module.exports = router;


