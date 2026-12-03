CREATE DATABASE IF NOT EXISTS medihome_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE medihome_db;

CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  phone VARCHAR(25) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('patient','professional','pharmacy','institution','courier','admin') NOT NULL DEFAULT 'patient',
  account_status ENUM('active','pending','suspended','rejected') NOT NULL DEFAULT 'active',
  email_verified_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_users_role_status (role, account_status)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS carrier_profiles (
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
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS professional_profiles (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL UNIQUE,
  profession VARCHAR(80) NOT NULL,
  registration_number VARCHAR(100) NOT NULL,
  regulator VARCHAR(120) NOT NULL,
  specialization VARCHAR(120) NULL,
  licence_document VARCHAR(255) NULL,
  verification_status ENUM('pending','under_review','verified','rejected') NOT NULL DEFAULT 'pending',
  verified_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_prof_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS professional_preferences (
  user_id BIGINT UNSIGNED PRIMARY KEY,
  county VARCHAR(100) NULL,
  town VARCHAR(120) NULL,
  service_radius_km SMALLINT UNSIGNED NOT NULL DEFAULT 15,
  accepts_home_visits TINYINT(1) NOT NULL DEFAULT 1,
  accepts_online TINYINT(1) NOT NULL DEFAULT 0,
  available_days JSON NULL,
  start_time TIME NULL,
  end_time TIME NULL,
  service_catalog JSON NULL,
  home_visit_fee DECIMAL(10,2) NULL,
  consultation_fee DECIMAL(10,2) NULL,
  languages VARCHAR(255) NULL,
  professional_bio TEXT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_prof_preferences_user FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS professional_plans (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(30) NOT NULL UNIQUE,
  name VARCHAR(80) NOT NULL,
  description VARCHAR(500) NOT NULL,
  monthly_price DECIMAL(10,2) NULL,
  currency CHAR(3) NOT NULL DEFAULT 'KES',
  features JSON NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS professional_subscriptions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL UNIQUE,
  plan_id BIGINT UNSIGNED NOT NULL,
  status ENUM('active','pending','cancelled','expired') NOT NULL DEFAULT 'active',
  started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ends_at DATETIME NULL,
  auto_renew TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (plan_id) REFERENCES professional_plans(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS professional_upgrade_requests (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  current_plan_id BIGINT UNSIGNED NOT NULL,
  requested_plan_id BIGINT UNSIGNED NOT NULL,
  status ENUM('pending','contacted','approved','rejected','cancelled') NOT NULL DEFAULT 'pending',
  notes VARCHAR(500) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_prof_upgrade_status(status,created_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (current_plan_id) REFERENCES professional_plans(id),
  FOREIGN KEY (requested_plan_id) REFERENCES professional_plans(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS mpesa_subscription_payments (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  plan_id BIGINT UNSIGNED NOT NULL,
  amount BIGINT UNSIGNED NOT NULL,
  phone_number VARCHAR(20) NOT NULL,
  payer_phone VARCHAR(20) NULL,
  account_reference VARCHAR(20) NOT NULL UNIQUE,
  merchant_request_id VARCHAR(100) NULL,
  checkout_request_id VARCHAR(100) NULL UNIQUE,
  mpesa_receipt_number VARCHAR(30) NULL UNIQUE,
  status ENUM('initiating','pending','paid','failed','review') NOT NULL DEFAULT 'initiating',
  result_code INT NULL,
  result_description VARCHAR(500) NULL,
  transaction_date VARCHAR(20) NULL,
  callback_received_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_subscription_payment_user(user_id,status,created_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
  FOREIGN KEY (plan_id) REFERENCES professional_plans(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS institutions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_user_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(180) NOT NULL,
  institution_type ENUM('hospital','clinic','medical_centre','other') NOT NULL,
  registration_number VARCHAR(100) NOT NULL,
  address VARCHAR(255) NOT NULL,
  latitude DECIMAL(10,7) NULL,
  longitude DECIMAL(10,7) NULL,
  approval_status ENUM('pending','under_review','approved','rejected') NOT NULL DEFAULT 'pending',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (owner_user_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS pharmacies (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_user_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(180) NOT NULL,
  licence_number VARCHAR(100) NOT NULL,
  address VARCHAR(255) NOT NULL,
  latitude DECIMAL(10,7) NULL,
  longitude DECIMAL(10,7) NULL,
  approval_status ENUM('pending','under_review','approved','rejected') NOT NULL DEFAULT 'pending',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (owner_user_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS appointments (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  patient_id BIGINT UNSIGNED NOT NULL,
  provider_user_id BIGINT UNSIGNED NULL,
  institution_id BIGINT UNSIGNED NULL,
  appointment_at DATETIME NOT NULL,
  reason TEXT NULL,
  status ENUM('pending','confirmed','completed','cancelled') NOT NULL DEFAULT 'pending',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (patient_id) REFERENCES users(id),
  FOREIGN KEY (provider_user_id) REFERENCES users(id),
  FOREIGN KEY (institution_id) REFERENCES institutions(id),
  INDEX idx_appointment_patient (patient_id, appointment_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS home_visit_requests (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  patient_id BIGINT UNSIGNED NOT NULL,
  profession_needed VARCHAR(80) NOT NULL,
  service_description TEXT NOT NULL,
  address VARCHAR(255) NOT NULL,
  latitude DECIMAL(10,7) NULL,
  longitude DECIMAL(10,7) NULL,
  preferred_at DATETIME NULL,
  status ENUM('pending','matched','accepted','in_progress','completed','cancelled') NOT NULL DEFAULT 'pending',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (patient_id) REFERENCES users(id),
  INDEX idx_visit_status (status)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS medicine_products (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  pharmacy_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(180) NOT NULL,
  description TEXT NULL,
  price DECIMAL(10,2) NOT NULL,
  stock_quantity INT UNSIGNED NOT NULL DEFAULT 0,
  requires_prescription BOOLEAN NOT NULL DEFAULT FALSE,
  status ENUM('active','inactive') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (pharmacy_id) REFERENCES pharmacies(id),
  INDEX idx_medicine_name (name)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS medicine_orders (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  patient_id BIGINT UNSIGNED NOT NULL,
  pharmacy_id BIGINT UNSIGNED NOT NULL,
  total_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  status ENUM('pending','confirmed','processing','dispatched','completed','cancelled') NOT NULL DEFAULT 'pending',
  cancellation_reason VARCHAR(500) NULL,
  cancelled_by BIGINT UNSIGNED NULL,
  cancelled_at DATETIME NULL,
  clinical_prescription_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (patient_id) REFERENCES users(id),
  FOREIGN KEY (pharmacy_id) REFERENCES pharmacies(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS medical_records (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  patient_id BIGINT UNSIGNED NOT NULL,
  author_user_id BIGINT UNSIGNED NOT NULL,
  record_type VARCHAR(80) NOT NULL,
  title VARCHAR(180) NOT NULL,
  diagnosis TEXT NULL,
  clinical_notes TEXT NOT NULL,
  treatment_plan TEXT NULL,
  follow_up_at DATETIME NULL,
  consent_recorded_at DATETIME NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NULL,
  FOREIGN KEY (patient_id) REFERENCES users(id),
  FOREIGN KEY (author_user_id) REFERENCES users(id),
  INDEX idx_medical_records_patient_created(patient_id,created_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS medical_record_access (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  patient_id BIGINT UNSIGNED NOT NULL,
  provider_user_id BIGINT UNSIGNED NOT NULL,
  granted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at DATETIME NOT NULL,
  revoked_at DATETIME NULL,
  INDEX idx_record_access_patient(patient_id,revoked_at,expires_at),
  INDEX idx_record_access_provider(provider_user_id,revoked_at,expires_at),
  FOREIGN KEY (patient_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (provider_user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS medical_record_documents (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  patient_id BIGINT UNSIGNED NOT NULL,
  uploaded_by BIGINT UNSIGNED NOT NULL,
  category ENUM('lab_report','prescription','discharge_summary','referral','imaging','other') NOT NULL DEFAULT 'other',
  title VARCHAR(180) NOT NULL,
  storage_name VARCHAR(255) NOT NULL,
  original_name VARCHAR(180) NOT NULL,
  mime_type VARCHAR(100) NOT NULL,
  file_size INT UNSIGNED NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_med_docs_patient(patient_id,created_at),
  FOREIGN KEY (patient_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS lab_requests (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  patient_id BIGINT UNSIGNED NOT NULL,
  requested_by BIGINT UNSIGNED NOT NULL,
  test_name VARCHAR(180) NOT NULL,
  clinical_indication TEXT NULL,
  status ENUM('requested','sample_collected','processing','completed','cancelled') NOT NULL DEFAULT 'requested',
  result_summary TEXT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  reviewed_at DATETIME NULL,
  INDEX idx_lab_patient(patient_id,created_at),
  INDEX idx_lab_provider(requested_by,status),
  FOREIGN KEY (patient_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS messages (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  sender_id BIGINT UNSIGNED NOT NULL,
  recipient_id BIGINT UNSIGNED NOT NULL,
  sender_context ENUM('patient','professional','pharmacy','institution') NOT NULL DEFAULT 'patient',
  subject VARCHAR(160) NOT NULL,
  body TEXT NOT NULL,
  message_type ENUM('text','image','document','audio') NOT NULL DEFAULT 'text',
  attachment_path VARCHAR(255) NULL,
  attachment_name VARCHAR(180) NULL,
  attachment_mime VARCHAR(120) NULL,
  attachment_size BIGINT UNSIGNED NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  read_at DATETIME NULL,
  INDEX idx_messages_recipient (recipient_id, created_at),
  INDEX idx_messages_sender (sender_id, created_at),
  CONSTRAINT fk_messages_sender FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_messages_recipient FOREIGN KEY (recipient_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  actor_user_id BIGINT UNSIGNED NULL,
  action VARCHAR(120) NOT NULL,
  entity_type VARCHAR(80) NULL,
  entity_id BIGINT UNSIGNED NULL,
  ip_address VARCHAR(45) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- Structured clinician prescriptions and patient-authorised pharmacy referrals.
CREATE TABLE IF NOT EXISTS clinical_prescriptions (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, patient_id BIGINT UNSIGNED NOT NULL, provider_user_id BIGINT UNSIGNED NOT NULL, diagnosis TEXT NULL, instructions TEXT NULL, status ENUM('active','cancelled','expired') NOT NULL DEFAULT 'active', expires_at DATETIME NULL, consent_recorded_at DATETIME NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, INDEX idx_clinical_rx_patient(patient_id,created_at), INDEX idx_clinical_rx_provider(provider_user_id,created_at), FOREIGN KEY(patient_id) REFERENCES users(id) ON DELETE CASCADE, FOREIGN KEY(provider_user_id) REFERENCES users(id) ON DELETE RESTRICT) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS clinical_prescription_items (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, prescription_id BIGINT UNSIGNED NOT NULL, medicine_name VARCHAR(180) NOT NULL, strength VARCHAR(80) NULL, dosage VARCHAR(120) NOT NULL, frequency VARCHAR(120) NOT NULL, duration VARCHAR(120) NOT NULL, quantity INT UNSIGNED NOT NULL, refills TINYINT UNSIGNED NOT NULL DEFAULT 0, instructions VARCHAR(1000) NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, INDEX idx_rx_items_prescription(prescription_id), FOREIGN KEY(prescription_id) REFERENCES clinical_prescriptions(id) ON DELETE CASCADE) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS prescription_pharmacy_referrals (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, prescription_id BIGINT UNSIGNED NOT NULL, patient_id BIGINT UNSIGNED NOT NULL, pharmacy_id BIGINT UNSIGNED NOT NULL, status ENUM('sent','reviewed','dispensed','rejected') NOT NULL DEFAULT 'sent', pharmacy_note VARCHAR(1000) NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, reviewed_at DATETIME NULL, dispensed_at DATETIME NULL, INDEX idx_rx_referral_pharmacy(pharmacy_id,status,created_at), INDEX idx_rx_referral_patient(patient_id,created_at), FOREIGN KEY(prescription_id) REFERENCES clinical_prescriptions(id) ON DELETE CASCADE, FOREIGN KEY(patient_id) REFERENCES users(id) ON DELETE CASCADE, FOREIGN KEY(pharmacy_id) REFERENCES pharmacies(id) ON DELETE RESTRICT) ENGINE=InnoDB;


-- Patient medication reminders, adherence history and clinician-authorised refill requests.
CREATE TABLE IF NOT EXISTS medication_schedules (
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
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS medication_adherence (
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
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS medication_refill_requests (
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
) ENGINE=InnoDB;
