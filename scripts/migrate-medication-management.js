require('dotenv').config();
const db=require('../config/db');
(async()=>{const sql=[
`CREATE TABLE IF NOT EXISTS medication_schedules(
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 patient_id BIGINT UNSIGNED NOT NULL,
 prescription_item_id BIGINT UNSIGNED NOT NULL,
 reminder_time TIME NOT NULL,
 start_date DATE NOT NULL,
 end_date DATE NULL,
 active BOOLEAN NOT NULL DEFAULT TRUE,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_med_schedule_patient(patient_id,active,reminder_time),
 UNIQUE KEY uq_med_schedule_patient_item_time(patient_id,prescription_item_id,reminder_time),
 FOREIGN KEY(patient_id) REFERENCES users(id) ON DELETE CASCADE,
 FOREIGN KEY(prescription_item_id) REFERENCES clinical_prescription_items(id) ON DELETE CASCADE
) ENGINE=InnoDB`,
`CREATE TABLE IF NOT EXISTS medication_adherence(
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 schedule_id BIGINT UNSIGNED NOT NULL,
 patient_id BIGINT UNSIGNED NOT NULL,
 due_date DATE NOT NULL,
 status ENUM('taken','skipped') NOT NULL,
 note VARCHAR(500) NULL,
 recorded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 UNIQUE KEY uq_med_adherence_schedule_date(schedule_id,due_date),
 INDEX idx_med_adherence_patient(patient_id,due_date),
 FOREIGN KEY(schedule_id) REFERENCES medication_schedules(id) ON DELETE CASCADE,
 FOREIGN KEY(patient_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB`,
`CREATE TABLE IF NOT EXISTS medication_refill_requests(
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 patient_id BIGINT UNSIGNED NOT NULL,
 prescription_item_id BIGINT UNSIGNED NOT NULL,
 pharmacy_id BIGINT UNSIGNED NOT NULL,
 quantity INT UNSIGNED NOT NULL,
 status ENUM('pending','approved','rejected','cancelled') NOT NULL DEFAULT 'pending',
 patient_note VARCHAR(500) NULL,
 pharmacy_note VARCHAR(500) NULL,
 reviewed_by BIGINT UNSIGNED NULL,
 reviewed_at DATETIME NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_med_refill_pharmacy(pharmacy_id,status,created_at),
 INDEX idx_med_refill_patient(patient_id,created_at),
 FOREIGN KEY(patient_id) REFERENCES users(id) ON DELETE CASCADE,
 FOREIGN KEY(prescription_item_id) REFERENCES clinical_prescription_items(id) ON DELETE CASCADE,
 FOREIGN KEY(pharmacy_id) REFERENCES pharmacies(id) ON DELETE RESTRICT,
 FOREIGN KEY(reviewed_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB`
];for(const q of sql)await db.query(q);console.log('Medication schedules, adherence and refill request tables are ready.');await db.end();})().catch(async e=>{console.error(e);try{await db.end();}catch{}process.exit(1);});