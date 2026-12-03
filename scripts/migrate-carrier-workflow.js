require('dotenv').config();
const db=require('../config/db');
(async()=>{
  await db.query("ALTER TABLE users MODIFY role ENUM('patient','professional','pharmacy','institution','courier','admin') NOT NULL DEFAULT 'patient'");
  await db.query("ALTER TABLE provider_applications MODIFY kind ENUM('professional','pharmacy','institution','courier') NOT NULL");
  await db.query(`CREATE TABLE IF NOT EXISTS carrier_profiles(
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT UNSIGNED NOT NULL UNIQUE,
    vehicle_type VARCHAR(40) NOT NULL,
    vehicle_registration VARCHAR(40) NULL,
    driving_licence_number VARCHAR(80) NULL,
    document_path VARCHAR(255) NULL,
    verification_status ENUM('pending','under_review','verified','rejected') NOT NULL DEFAULT 'pending',
    verified_at DATETIME NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_carrier_profile_user FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_carrier_verification(verification_status)
  ) ENGINE=InnoDB`);
  await db.query("INSERT IGNORE INTO carrier_profiles(user_id,vehicle_type,verification_status,verified_at) SELECT id,'not_specified','verified',NOW() FROM users WHERE role='courier'");
  console.log('Carrier application and verification schema is ready. Existing courier accounts have been retained as verified carriers.');
  await db.end();
})().catch(async e=>{console.error(e);try{await db.end()}catch{}process.exit(1)});