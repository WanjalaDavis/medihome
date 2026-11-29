require('dotenv').config();
const bcrypt = require('bcryptjs');
const db = require('../config/db');

async function main() {
  const { ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  if (!ADMIN_NAME || !ADMIN_EMAIL || !ADMIN_PASSWORD || ADMIN_PASSWORD.length < 12) {
    console.error('Set ADMIN_NAME, ADMIN_EMAIL and ADMIN_PASSWORD (at least 12 characters) before running this script.');
    process.exitCode = 1;
    return;
  }
  const email = ADMIN_EMAIL.trim().toLowerCase();
  const [existing] = await db.execute('SELECT id FROM users WHERE email = ? LIMIT 1', [email]);
  if (existing.length) {
    console.error('That email already exists. No account was changed.');
    process.exitCode = 1;
    return;
  }
  const hash = await bcrypt.hash(ADMIN_PASSWORD, 12);
  await db.execute(
    "INSERT INTO users (full_name, email, phone, password_hash, role, account_status, email_verified_at) VALUES (?, ?, ?, ?, 'admin', 'active', NOW())",
    [ADMIN_NAME.trim(), email, 'Not provided', hash]
  );
  console.log('Administrator account created. Sign in at http://localhost:3000/login');
}
main().catch(err => { console.error(err.message); process.exitCode = 1; }).finally(() => db.end());
