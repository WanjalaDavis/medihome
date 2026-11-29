require('dotenv').config();
const db=require('../config/db');
(async()=>{const statements=[
`CREATE TABLE IF NOT EXISTS clinical_prescriptions(
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 patient_id BIGINT UNSIGNED NOT NULL,
 provider_user_id BIGINT UNSIGNED NOT NULL,
 diagnosis TEXT NULL,
 instructions TEXT NULL,
 status ENUM('active','cancelled','expired') NOT NULL DEFAULT 'active',
 expires_at DATETIME NULL,
 consent_recorded_at DATETIME NOT NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_clinical_rx_patient(patient_id,created_at),
 INDEX idx_clinical_rx_provider(provider_user_id,created_at),
 FOREIGN KEY(patient_id) REFERENCES users(id) ON DELETE CASCADE,
 FOREIGN KEY(provider_user_id) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB`,
`CREATE TABLE IF NOT EXISTS clinical_prescription_items(
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 prescription_id BIGINT UNSIGNED NOT NULL,
 medicine_name VARCHAR(180) NOT NULL,
 strength VARCHAR(80) NULL,
 dosage VARCHAR(120) NOT NULL,
 frequency VARCHAR(120) NOT NULL,
 duration VARCHAR(120) NOT NULL,
 quantity INT UNSIGNED NOT NULL,
 refills TINYINT UNSIGNED NOT NULL DEFAULT 0,
 instructions VARCHAR(1000) NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_rx_items_prescription(prescription_id),
 FOREIGN KEY(prescription_id) REFERENCES clinical_prescriptions(id) ON DELETE CASCADE
) ENGINE=InnoDB`,
`CREATE TABLE IF NOT EXISTS prescription_pharmacy_referrals(
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 prescription_id BIGINT UNSIGNED NOT NULL,
 patient_id BIGINT UNSIGNED NOT NULL,
 pharmacy_id BIGINT UNSIGNED NOT NULL,
 status ENUM('sent','reviewed','dispensed','rejected') NOT NULL DEFAULT 'sent',
 pharmacy_note VARCHAR(1000) NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 reviewed_at DATETIME NULL,
 dispensed_at DATETIME NULL,
 INDEX idx_rx_referral_pharmacy(pharmacy_id,status,created_at),
 INDEX idx_rx_referral_patient(patient_id,created_at),
 FOREIGN KEY(prescription_id) REFERENCES clinical_prescriptions(id) ON DELETE CASCADE,
 FOREIGN KEY(patient_id) REFERENCES users(id) ON DELETE CASCADE,
 FOREIGN KEY(pharmacy_id) REFERENCES pharmacies(id) ON DELETE RESTRICT
) ENGINE=InnoDB`
];for(const sql of statements)await db.query(sql);console.log('Clinical prescription and pharmacy referral tables are ready.');await db.end();})().catch(async e=>{console.error(e);try{await db.end();}catch{}process.exit(1);});
