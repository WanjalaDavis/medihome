require('dotenv').config();
const db=require('../config/db');
(async()=>{try{
 await db.execute(`CREATE TABLE IF NOT EXISTS medical_record_documents(
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,patient_id BIGINT UNSIGNED NOT NULL,uploaded_by BIGINT UNSIGNED NOT NULL,
 category ENUM('lab_report','prescription','discharge_summary','referral','imaging','other') NOT NULL DEFAULT 'other',
 title VARCHAR(180) NOT NULL,storage_name VARCHAR(255) NOT NULL,original_name VARCHAR(180) NOT NULL,mime_type VARCHAR(100) NOT NULL,file_size INT UNSIGNED NOT NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,INDEX idx_med_docs_patient(patient_id,created_at),
 FOREIGN KEY(patient_id) REFERENCES users(id) ON DELETE CASCADE,FOREIGN KEY(uploaded_by) REFERENCES users(id) ON DELETE CASCADE
 ) ENGINE=InnoDB`);
 await db.execute(`CREATE TABLE IF NOT EXISTS lab_requests(
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,patient_id BIGINT UNSIGNED NOT NULL,requested_by BIGINT UNSIGNED NOT NULL,
 test_name VARCHAR(180) NOT NULL,clinical_indication TEXT NULL,
 status ENUM('requested','sample_collected','processing','completed','cancelled') NOT NULL DEFAULT 'requested',
 result_summary TEXT NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,reviewed_at DATETIME NULL,
 INDEX idx_lab_patient(patient_id,created_at),INDEX idx_lab_provider(requested_by,status),
 FOREIGN KEY(patient_id) REFERENCES users(id) ON DELETE CASCADE,FOREIGN KEY(requested_by) REFERENCES users(id) ON DELETE CASCADE
 ) ENGINE=InnoDB`);
 console.log('Medical document and laboratory tables ready.');
 }catch(e){console.error(e);process.exitCode=1;}finally{await db.end();}})();