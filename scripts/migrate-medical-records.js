require('dotenv').config();
const db=require('../config/db');
(async()=>{try{
 const additions=[['diagnosis','TEXT NULL'],['treatment_plan','TEXT NULL'],['follow_up_at','DATETIME NULL'],['updated_at','DATETIME NULL']];
 for(const [name,definition] of additions){const [rows]=await db.execute('SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?',['medical_records',name]);if(!rows.length)await db.execute('ALTER TABLE medical_records ADD COLUMN '+name+' '+definition);}
 await db.execute(`CREATE TABLE IF NOT EXISTS medical_record_access(
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  patient_id BIGINT UNSIGNED NOT NULL,
  provider_user_id BIGINT UNSIGNED NOT NULL,
  granted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at DATETIME NOT NULL,
  revoked_at DATETIME NULL,
  INDEX idx_record_access_patient(patient_id,revoked_at,expires_at),
  INDEX idx_record_access_provider(provider_user_id,revoked_at,expires_at),
  CONSTRAINT fk_record_access_patient FOREIGN KEY(patient_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_record_access_provider FOREIGN KEY(provider_user_id) REFERENCES users(id) ON DELETE CASCADE
 ) ENGINE=InnoDB`);
 console.log('Medical records and patient-consent migration complete.');
 }catch(e){console.error(e);process.exitCode=1;}finally{await db.end();}})();