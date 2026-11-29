require('dotenv').config();
const db=require('../config/db');
(async()=>{const sql=[
`CREATE TABLE IF NOT EXISTS medication_notification_preferences(
 patient_id BIGINT UNSIGNED PRIMARY KEY,email_enabled BOOLEAN NOT NULL DEFAULT TRUE,push_enabled BOOLEAN NOT NULL DEFAULT FALSE,
 updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 FOREIGN KEY(patient_id) REFERENCES users(id) ON DELETE CASCADE) ENGINE=InnoDB`,
`CREATE TABLE IF NOT EXISTS medication_push_subscriptions(
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,patient_id BIGINT UNSIGNED NOT NULL,endpoint_hash CHAR(64) NOT NULL,subscription_json LONGTEXT NOT NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 UNIQUE KEY uq_med_push_endpoint(endpoint_hash),INDEX idx_med_push_patient(patient_id),
 FOREIGN KEY(patient_id) REFERENCES users(id) ON DELETE CASCADE) ENGINE=InnoDB`,
`CREATE TABLE IF NOT EXISTS medication_reminder_notifications(
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,schedule_id BIGINT UNSIGNED NOT NULL,patient_id BIGINT UNSIGNED NOT NULL,due_date DATE NOT NULL,
 email_status ENUM('pending','sending','sent','failed','skipped') NOT NULL DEFAULT 'pending',
 push_status ENUM('pending','sending','sent','failed','skipped') NOT NULL DEFAULT 'pending',
 email_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,push_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
 email_error VARCHAR(500) NULL,push_error VARCHAR(500) NULL,next_attempt_at DATETIME NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,sent_at DATETIME NULL,
 UNIQUE KEY uq_med_reminder_schedule_date(schedule_id,due_date),INDEX idx_med_reminder_dispatch(email_status,push_status,next_attempt_at),
 FOREIGN KEY(schedule_id) REFERENCES medication_schedules(id) ON DELETE CASCADE,
 FOREIGN KEY(patient_id) REFERENCES users(id) ON DELETE CASCADE) ENGINE=InnoDB`];
for(const q of sql)await db.query(q);
console.log('Medication notification preferences, browser subscriptions and delivery queue are ready.');
await db.end();})().catch(async e=>{console.error(e);try{await db.end();}catch{}process.exit(1);});