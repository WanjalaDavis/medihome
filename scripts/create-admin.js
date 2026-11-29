require('dotenv').config();
const bcrypt = require('bcryptjs');
const db = require('../config/db');

async function main() {
  const { ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  if (!ADMIN_NAME || !ADMIN_EMAIL || !ADMIN_PASSWORD || ADMIN_PASSWORD.length < 12) {
    throw new Error('Set ADMIN_NAME, ADMIN_EMAIL and ADMIN_PASSWORD (at least 12 characters) before running this script.');
  }
  const email = ADMIN_EMAIL.trim().toLowerCase();
  const hash = await bcrypt.hash(ADMIN_PASSWORD, 12);
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [existing] = await conn.execute('SELECT id FROM users WHERE email = ? LIMIT 1 FOR UPDATE', [email]);
    if (existing.length) throw new Error('That email already exists. No account was changed.');
    const [created] = await conn.execute("INSERT INTO users (full_name,email,phone,password_hash,role,account_status,email_verified_at) VALUES (?,?, 'Not provided',?,'admin','active',NOW())", [ADMIN_NAME.trim(), email, hash]);
    await conn.execute("INSERT INTO admin_access(user_id,access_role,permissions) VALUES(?,'super_admin',JSON_ARRAY('users.read','users.manage','admins.manage','finance.read','settings.manage','audit.read','verification.manage'))", [created.insertId]);
    await conn.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id) VALUES(?,'super_admin_created','user',?)", [created.insertId, created.insertId]);
    await conn.commit();
    console.log('Super administrator account created. Sign in at http://localhost:3000/login');
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally { conn.release(); }
}
main().catch(err => { console.error(err.message); process.exitCode = 1; }).finally(() => db.end());
