require('dotenv').config();
const db = require('./config/db');
(async () => {
  const statements = [
    `CREATE TABLE IF NOT EXISTS admin_access (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      user_id BIGINT UNSIGNED NOT NULL UNIQUE,
      access_role ENUM('super_admin','platform_admin','finance','verification','support') NOT NULL DEFAULT 'support',
      permissions JSON NULL,
      created_by BIGINT UNSIGNED NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    ) ENGINE=InnoDB`,
    `CREATE TABLE IF NOT EXISTS admin_settings (
      setting_key VARCHAR(100) PRIMARY KEY,
      setting_value TEXT NULL,
      updated_by BIGINT UNSIGNED NULL,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
    ) ENGINE=InnoDB`,
    `CREATE TABLE IF NOT EXISTS admin_account_actions (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      target_user_id BIGINT UNSIGNED NOT NULL,
      actor_user_id BIGINT UNSIGNED NOT NULL,
      action ENUM('suspended','reactivated','admin_created','admin_role_changed') NOT NULL,
      reason VARCHAR(500) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_admin_action_target(target_user_id,created_at),
      FOREIGN KEY (target_user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE RESTRICT
    ) ENGINE=InnoDB`
  ];
  for (const sql of statements) await db.query(sql);
  await db.query(`INSERT INTO admin_access(user_id,access_role,permissions)
    SELECT id,'super_admin',JSON_ARRAY('users.read','users.manage','admins.manage','finance.read','settings.manage','audit.read','verification.manage')
    FROM users WHERE role='admin'
    ON DUPLICATE KEY UPDATE access_role=IF(access_role='super_admin','super_admin',access_role)`);
  console.log('MediHome administrator control-centre tables are ready.');
})().catch(err => { console.error(err); process.exitCode=1; }).finally(() => db.end());
