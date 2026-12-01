require('dotenv').config();
const db=require('../config/db');
async function hasColumn(table,column){const [r]=await db.execute('SELECT COUNT(*) n FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?',[table,column]);return Number(r[0].n)>0;}
async function addColumn(table,column,sql){if(!await hasColumn(table,column)){await db.execute(sql);console.log('Added',table+'.'+column);}}
(async()=>{
 await db.execute(`CREATE TABLE IF NOT EXISTS institution_memberships(
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  institution_id BIGINT UNSIGNED NOT NULL,
  professional_user_id BIGINT UNSIGNED NOT NULL,
  profession_snapshot VARCHAR(100) NOT NULL,
  specialization_snapshot VARCHAR(120) NULL,
  regulator VARCHAR(120) NULL,
  registration_number VARCHAR(100) NULL,
  supporting_document VARCHAR(255) NULL,
  status ENUM('pending','approved','rejected','suspended') NOT NULL DEFAULT 'pending',
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_at DATETIME NULL,
  review_note VARCHAR(500) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_institution_member(institution_id,professional_user_id),
  INDEX idx_institution_membership_status(institution_id,status,created_at),
  FOREIGN KEY(institution_id) REFERENCES institutions(id) ON DELETE CASCADE,
  FOREIGN KEY(professional_user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY(reviewed_by) REFERENCES users(id) ON DELETE SET NULL
 ) ENGINE=InnoDB`);
 await db.execute("ALTER TABLE institution_memberships MODIFY status ENUM('pending','approved','rejected','suspended','invited') NOT NULL DEFAULT 'pending'");
 await db.execute(`CREATE TABLE IF NOT EXISTS institution_staff_invites(
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,institution_id BIGINT UNSIGNED NOT NULL,
  full_name VARCHAR(120) NOT NULL,email VARCHAR(190) NOT NULL,phone VARCHAR(25) NULL,
  profession VARCHAR(100) NOT NULL,specialization VARCHAR(120) NULL,
  registration_number VARCHAR(100) NOT NULL,regulator VARCHAR(120) NOT NULL,
  supporting_document VARCHAR(255) NULL,
  status ENUM('pending_credentials','active','rejected') NOT NULL DEFAULT 'pending_credentials',
  linked_user_id BIGINT UNSIGNED NULL,created_by BIGINT UNSIGNED NOT NULL,
  reviewed_by BIGINT UNSIGNED NULL,reviewed_at DATETIME NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_institution_invites(institution_id,status),
  FOREIGN KEY(institution_id) REFERENCES institutions(id) ON DELETE CASCADE,
  FOREIGN KEY(linked_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY(created_by) REFERENCES users(id),FOREIGN KEY(reviewed_by) REFERENCES users(id) ON DELETE SET NULL
 ) ENGINE=InnoDB`);
 await db.execute(`CREATE TABLE IF NOT EXISTS institution_services(
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,institution_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(180) NOT NULL,category VARCHAR(100) NOT NULL,description TEXT NULL,
  price DECIMAL(10,2) NOT NULL DEFAULT 0,currency CHAR(3) NOT NULL DEFAULT 'KES',
  duration_minutes SMALLINT UNSIGNED NULL,requires_appointment TINYINT(1) NOT NULL DEFAULT 1,
  status ENUM('active','inactive') NOT NULL DEFAULT 'active',created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_institution_services(institution_id,status,category),
  FOREIGN KEY(institution_id) REFERENCES institutions(id) ON DELETE CASCADE
 ) ENGINE=InnoDB`);
 await db.execute(`CREATE TABLE IF NOT EXISTS institution_medicine_products(
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,institution_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(180) NOT NULL,description TEXT NULL,strength VARCHAR(80) NULL,
  price DECIMAL(10,2) NOT NULL,stock_quantity INT UNSIGNED NOT NULL DEFAULT 0,
  requires_prescription TINYINT(1) NOT NULL DEFAULT 0,
  status ENUM('active','inactive') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_institution_medicine(institution_id,status,name),
  FOREIGN KEY(institution_id) REFERENCES institutions(id) ON DELETE CASCADE
 ) ENGINE=InnoDB`);
 await db.execute(`CREATE TABLE IF NOT EXISTS institution_patient_access(
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,institution_id BIGINT UNSIGNED NOT NULL,
  patient_id BIGINT UNSIGNED NOT NULL,requested_by BIGINT UNSIGNED NOT NULL,
  purpose VARCHAR(500) NOT NULL,status ENUM('pending','approved','denied','revoked','expired') NOT NULL DEFAULT 'pending',
  requested_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,decided_at DATETIME NULL,
  expires_at DATETIME NULL,revoked_at DATETIME NULL,
  INDEX idx_institution_patient_access(patient_id,status,requested_at),
  INDEX idx_institution_access_facility(institution_id,status,requested_at),
  FOREIGN KEY(institution_id) REFERENCES institutions(id) ON DELETE CASCADE,
  FOREIGN KEY(patient_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY(requested_by) REFERENCES users(id) ON DELETE CASCADE
 ) ENGINE=InnoDB`);
 await addColumn('appointments','institution_service_id','ALTER TABLE appointments ADD COLUMN institution_service_id BIGINT UNSIGNED NULL');
 await addColumn('appointments','assigned_by_institution_user_id','ALTER TABLE appointments ADD COLUMN assigned_by_institution_user_id BIGINT UNSIGNED NULL');
 await addColumn('home_visit_requests','institution_id','ALTER TABLE home_visit_requests ADD COLUMN institution_id BIGINT UNSIGNED NULL');
 await addColumn('home_visit_requests','assigned_by_institution_user_id','ALTER TABLE home_visit_requests ADD COLUMN assigned_by_institution_user_id BIGINT UNSIGNED NULL');
 console.log('Institution management migration completed safely.');
 await db.end();
})().catch(async e=>{console.error(e);try{await db.end();}catch{}process.exit(1);});
