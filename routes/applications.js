const router = require('express').Router();
const path = require('path');
const { open } = require('fs/promises');
const fs = require('fs');
const multer = require('multer');
const crypto = require('crypto');
const { body, validationResult } = require('express-validator');
const { requireAuth } = require('../middleware/auth');
const { verifyCsrfToken } = require('../middleware/csrf');
const db = require('../config/db');

const storageRoot = path.join(__dirname, '..', 'storage', 'applications');
fs.mkdirSync(storageRoot, { recursive: true });
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, storageRoot),
  filename: (_req, file, cb) => cb(null, crypto.randomUUID() + path.extname(file.originalname).toLowerCase())
});
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const allowed = { 'application/pdf': ['.pdf'], 'image/jpeg': ['.jpg','.jpeg'], 'image/png': ['.png'] };
    const ext = path.extname(file.originalname).toLowerCase();
    if (!allowed[file.mimetype] || !allowed[file.mimetype].includes(ext)) return cb(new Error('Upload a PDF, JPG or PNG document only.'));
    cb(null, true);
  }
});

router.get('/', requireAuth, async (req, res, next) => {
  try {
    if (req.session.user.role === 'admin') return res.redirect('/admin');
    const userId = req.session.user.id;
    const [rows] = await db.execute('SELECT * FROM provider_applications WHERE user_id=? ORDER BY created_at DESC LIMIT 1', [userId]);
    let application = rows[0] || null;

    // Older/demo provider accounts may have a provider profile but no
    // provider_applications row. Show their real verification state instead
    // of presenting an upload form that can never be submitted by that role.
    if (!application && req.session.user.role === 'pharmacy') {
      const [profiles] = await db.execute(
        'SELECT id,licence_number AS registration_number,address,approval_status AS status,created_at FROM pharmacies WHERE owner_user_id=? ORDER BY created_at DESC LIMIT 1',
        [userId]
      );
      if (profiles[0]) application = { ...profiles[0], kind: 'pharmacy', review_notes: null };
    } else if (!application && req.session.user.role === 'institution') {
      const [profiles] = await db.execute(
        'SELECT id,registration_number,address,approval_status AS status,created_at FROM institutions WHERE owner_user_id=? ORDER BY created_at DESC LIMIT 1',
        [userId]
      );
      if (profiles[0]) application = { ...profiles[0], kind: 'institution', review_notes: null };
    } else if (!application && req.session.user.role === 'courier') {
      const [profiles] = await db.execute('SELECT id,vehicle_type,vehicle_registration,verification_status AS status,created_at FROM carrier_profiles WHERE user_id=? LIMIT 1',[userId]);
      if (profiles[0]) application = { ...profiles[0], kind: 'courier', review_notes: null };
    } else if (!application && req.session.user.role === 'professional') {
      const [profiles] = await db.execute(
        'SELECT id,registration_number,verification_status AS status,created_at FROM professional_profiles WHERE user_id=? LIMIT 1',
        [userId]
      );
      if (profiles[0]) application = { ...profiles[0], kind: 'professional', address: null, review_notes: null };
    }
    if (!application && ['pharmacy','institution','professional','courier'].includes(req.session.user.role)) {
      application = { kind: req.session.user.role, status: 'record_missing', created_at: new Date(), review_notes: null };
    }
    res.render('applications/index', { title: 'Join the MediHome network', application });
  } catch (err) { next(err); }
});

router.post('/', requireAuth, upload.single('licence_document'), verifyCsrfToken, [
  body('kind').isIn(['professional','pharmacy','institution','courier']),
  body('registration_number').trim().isLength({min:3,max:100}),
  body('address').trim().isLength({min:5,max:255}),
  body('verification_consent').equals('yes')
], async (req, res, next) => {
  let savedFile = req.file?.path;
  try {
    if (req.session.user.role !== 'patient') {
      if (savedFile) fs.unlink(savedFile, () => {});
      const [existing] = await db.execute(
        'SELECT status FROM provider_applications WHERE user_id=? ORDER BY created_at DESC LIMIT 1',
        [req.session.user.id]
      );
      const profileTable = req.session.user.role === 'pharmacy' ? 'pharmacies'
        : req.session.user.role === 'institution' ? 'institutions'
        : req.session.user.role === 'professional' ? 'professional_profiles'
        : req.session.user.role === 'courier' ? 'carrier_profiles' : null;
      let profileStatus = null;
      if (profileTable) {
        const statusColumn = ['professional_profiles','carrier_profiles'].includes(profileTable) ? 'verification_status' : 'approval_status';
        const ownerColumn = ['professional_profiles','carrier_profiles'].includes(profileTable) ? 'user_id' : 'owner_user_id';
        const [profiles] = await db.execute(
          `SELECT ${statusColumn} AS status FROM ${profileTable} WHERE ${ownerColumn}=? ORDER BY created_at DESC LIMIT 1`,
          [req.session.user.id]
        );
        profileStatus = profiles[0]?.status || null;
      }
      const currentStatus = existing[0]?.status || profileStatus;
      req.flash('info', currentStatus
        ? `Your ${req.session.user.role} registration is already on file. Verification status: ${currentStatus.replace('_',' ')}. You do not need to upload the documents again.`
        : 'This account is already registered as a provider. Please contact MediHome support so the existing registration can be linked to its verification record.');
      return res.redirect('/apply');
    }
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      if (savedFile) fs.unlink(savedFile, () => {});
      req.flash('error', 'Please complete all required fields correctly.');
      return res.redirect('/apply');
    }
    if (!req.file) {
      req.flash('error', 'Please attach your current licence or registration document.');
      return res.redirect('/apply');
    }
    const handle = await open(savedFile, 'r');
    const signature = Buffer.alloc(8);
    const bytesRead = await handle.read(signature, 0, 8, 0);
    await handle.close();
    const header = signature.subarray(0, bytesRead.bytesRead);
    const isPdf = header.subarray(0,5).toString() === '%PDF-';
    const isJpeg = header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
    const isPng = header.length === 8 && header.equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]));
    if (!isPdf && !isJpeg && !isPng) { fs.unlink(savedFile, () => {}); req.flash('error','The uploaded file does not match a valid PDF, JPG or PNG document.'); return res.redirect('/apply'); }
    const { kind, registration_number, address } = req.body;
    const name = String(req.body.organisation_name || '').trim();
    const profession = String(req.body.profession || '').trim();
    const regulator = String(req.body.regulator || '').trim();
    const licenceNumber = String(req.body.licence_number || registration_number).trim();
    const institutionType = String(req.body.institution_type || 'other');
    if ((kind === 'professional' && (!profession || !regulator)) || (['pharmacy','institution'].includes(kind) && name.length < 2) || (kind === 'courier' && !String(req.body.vehicle_type || '').trim())) {
      fs.unlink(savedFile, () => {});
      req.flash('error', 'Please provide the professional or organisation details requested.');
      return res.redirect('/apply');
    }
    const [duplicate] = await db.execute("SELECT id FROM provider_applications WHERE kind=? AND registration_number=? AND status <> 'rejected' LIMIT 1", [kind, registration_number]);
    if (duplicate.length) { fs.unlink(savedFile, () => {}); req.flash('error','An application with this registration number is already on file.'); return res.redirect('/apply'); }
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const role = kind;
      if(kind==='professional')await conn.execute("UPDATE users SET role='professional',account_status='active' WHERE id=? AND role IN ('patient','professional')",[req.session.user.id]);
      else if(kind==='courier') await conn.execute("UPDATE users SET role='courier',account_status='active' WHERE id=? AND role='patient'",[req.session.user.id]);
      else await conn.execute("UPDATE users SET role=?,account_status='pending' WHERE id=? AND role='patient'",[role,req.session.user.id]);
      const [result] = await conn.execute(
        'INSERT INTO provider_applications (user_id,kind,organisation_name,profession,regulator,registration_number,licence_number,specialization,institution_type,address,document_path,document_original_name,status,consent_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,NOW())',
        [req.session.user.id,kind,name || null,profession || null,regulator || null,registration_number,licenceNumber,req.body.specialization || null,kind === 'institution' ? institutionType : null,address,path.basename(savedFile),path.basename(req.file.originalname),'pending']
      );
      if (kind === 'professional') {
        await conn.execute("INSERT INTO professional_profiles (user_id,profession,registration_number,regulator,specialization,licence_document,verification_status) VALUES (?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE profession=VALUES(profession),registration_number=VALUES(registration_number),regulator=VALUES(regulator),specialization=VALUES(specialization),licence_document=VALUES(licence_document),verification_status='pending',verified_at=NULL",
          [req.session.user.id,profession,registration_number,regulator,req.body.specialization || null,path.basename(savedFile),'pending']);
        await conn.execute("INSERT IGNORE INTO professional_preferences(user_id,available_days,service_catalog) VALUES(?,JSON_ARRAY('Monday','Tuesday','Wednesday','Thursday','Friday'),JSON_ARRAY())",[req.session.user.id]);
      } else if (kind === 'courier') {
        await conn.execute('INSERT INTO carrier_profiles (user_id,vehicle_type,vehicle_registration,driving_licence_number,document_path,verification_status) VALUES (?,?,?,?,?,?) ON DUPLICATE KEY UPDATE vehicle_type=VALUES(vehicle_type),vehicle_registration=VALUES(vehicle_registration),driving_licence_number=VALUES(driving_licence_number),document_path=VALUES(document_path),verification_status=\'pending\',verified_at=NULL', [req.session.user.id,req.body.vehicle_type,String(req.body.vehicle_registration||'').trim()||null,String(req.body.driving_licence_number||'').trim()||null,path.basename(savedFile),'pending']);
      } else if (kind === 'pharmacy') {
        await conn.execute('INSERT INTO pharmacies (owner_user_id,name,licence_number,address,approval_status,licence_document) VALUES (?,?,?,?,?,?)',
          [req.session.user.id,name,licenceNumber,address,'pending',path.basename(savedFile)]);
      } else {
        await conn.execute('INSERT INTO institutions (owner_user_id,name,institution_type,registration_number,address,approval_status,licence_document) VALUES (?,?,?,?,?,?,?)',
          [req.session.user.id,name,institutionType,registration_number,address,'pending',path.basename(savedFile)]);
      }
      await conn.execute('INSERT INTO audit_logs (actor_user_id,action,entity_type,entity_id,ip_address) VALUES (?,?,?,?,?)',
        [req.session.user.id,'application_submitted',kind,result.insertId,req.ip]);
      await conn.commit();
      req.session.user.role = role;
      if(kind==='professional')req.session.user.activeRole='patient';
      req.flash('success',kind==='professional'?'Your professional application has been submitted. Your patient account remains active while MediHome verifies your credentials. Once approved, you can switch between Patient and Professional workspaces.':kind==='courier'?'Your Carrier application has been submitted. Your account will remain unavailable for deliveries until the MediHome team verifies your documents.':'Your organisational application has been submitted. The organisation workspace will be available after approval.');
      res.redirect(kind==='professional'?'/dashboard':'/apply');
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally { conn.release(); }
  } catch (err) {
    if (savedFile) fs.unlink(savedFile, () => {});
    if (err.code === 'ER_DUP_ENTRY') {
      req.flash('error', 'An application using these details may already exist.');
      return res.redirect('/apply');
    }
    next(err);
  }
});

module.exports = router;





