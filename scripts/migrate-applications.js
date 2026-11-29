require('dotenv').config();
const db = require('../config/db');
(async () => {
  const statements = [
    `CREATE TABLE IF NOT EXISTS provider_applications (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      user_id BIGINT UNSIGNED NOT NULL,
      kind ENUM('professional','pharmacy','institution') NOT NULL,
      organisation_name VARCHAR(180) NULL,
      profession VARCHAR(80) NULL,
      regulator VARCHAR(120) NULL,
      registration_number VARCHAR(100) NOT NULL,
      licence_number VARCHAR(100) NULL,
      specialization VARCHAR(120) NULL,
      institution_type ENUM('hospital','clinic','medical_centre','other') NULL,
      address VARCHAR(255) NOT NULL,
      document_path VARCHAR(500) NOT NULL,
      document_original_name VARCHAR(255) NOT NULL,
      status ENUM('pending','under_review','approved','rejected') NOT NULL DEFAULT 'pending',
      reviewed_by BIGINT UNSIGNED NULL,
      reviewed_at DATETIME NULL,
      review_notes VARCHAR(500) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      CONSTRAINT fk_provider_application_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      CONSTRAINT fk_provider_application_reviewer FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL,
      INDEX idx_provider_app_status (kind,status),
      INDEX idx_provider_app_user (user_id)
    ) ENGINE=InnoDB`,
    'ALTER TABLE pharmacies ADD COLUMN licence_document VARCHAR(255) NULL',
    'ALTER TABLE institutions ADD COLUMN licence_document VARCHAR(255) NULL',
    'ALTER TABLE professional_profiles ADD COLUMN licence_document VARCHAR(255) NULL',
    'ALTER TABLE provider_applications ADD COLUMN consent_at DATETIME NULL'
  ];
  for (const sql of statements) {
    try { await db.query(sql); }
    catch (err) { if (!(err.code === 'ER_DUP_FIELDNAME' || err.errno === 1060)) throw err; }
  }
  console.log('MediHome application tables and document fields are ready.');
  await db.end();
})().catch(err => { console.error(err); process.exit(1); });

