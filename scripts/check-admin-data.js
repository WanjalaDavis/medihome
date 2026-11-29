require('dotenv').config();
const db = require('../config/db');
const checks = [
  'SELECT COUNT(*) AS total FROM users',
  "SELECT COUNT(*) AS total FROM users WHERE role='patient'",
  "SELECT COUNT(*) AS total FROM users WHERE role='professional' AND account_status='active'",
  "SELECT COUNT(*) AS total FROM pharmacies WHERE approval_status='approved'",
  "SELECT COUNT(*) AS total FROM institutions WHERE approval_status='approved'",
  "SELECT COUNT(*) AS total FROM users WHERE account_status='pending'",
  "SELECT COUNT(*) AS total FROM professional_profiles WHERE verification_status IN ('pending','under_review')",
  "SELECT COUNT(*) AS total FROM pharmacies WHERE approval_status IN ('pending','under_review')",
  "SELECT COUNT(*) AS total FROM institutions WHERE approval_status IN ('pending','under_review')",
  "SELECT DATE_FORMAT(created_at,'%Y-%m') AS month_key, COUNT(*) AS total FROM users WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 6 MONTH) GROUP BY month_key ORDER BY month_key",
  'SELECT role, COUNT(*) AS total FROM users GROUP BY role',
  'SELECT status, COUNT(*) AS total FROM appointments GROUP BY status',
  'SELECT id, full_name, email, role, account_status, created_at FROM users ORDER BY created_at DESC LIMIT 7',
  "SELECT p.id, u.full_name, u.email, p.profession, p.regulator, p.registration_number, p.verification_status, p.created_at FROM professional_profiles p JOIN users u ON u.id=p.user_id WHERE p.verification_status IN ('pending','under_review') ORDER BY p.created_at ASC LIMIT 6",
  "SELECT id, name, institution_type AS category, registration_number, approval_status, created_at FROM institutions WHERE approval_status IN ('pending','under_review') ORDER BY created_at ASC LIMIT 5",
  "SELECT id, name, licence_number AS registration_number, approval_status, created_at FROM pharmacies WHERE approval_status IN ('pending','under_review') ORDER BY created_at ASC LIMIT 5",
  'SELECT a.action, a.entity_type, a.entity_id, a.created_at, u.full_name AS actor FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_user_id ORDER BY a.created_at DESC LIMIT 7'
];
Promise.all(checks.map(sql => db.execute(sql)))
  .then(() => console.log('All ' + checks.length + ' administrator dashboard queries passed.'))
  .catch(error => { console.error('Administrator dashboard query failed:', error.message); process.exitCode = 1; })
  .finally(() => db.end());
