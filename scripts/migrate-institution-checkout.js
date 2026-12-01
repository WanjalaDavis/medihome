require('dotenv').config();
const db=require('../config/db');
(async()=>{
 await db.execute(`CREATE TABLE IF NOT EXISTS institution_orders(
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  institution_id BIGINT UNSIGNED NOT NULL,patient_id BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,product_name VARCHAR(180) NOT NULL,
  quantity INT UNSIGNED NOT NULL,unit_price DECIMAL(12,2) NOT NULL,total_amount BIGINT UNSIGNED NOT NULL,
  delivery_address VARCHAR(255) NOT NULL,customer_note VARCHAR(500) NULL,
  status ENUM('awaiting_payment','paid','processing','ready','completed','cancelled','payment_failed','review') NOT NULL DEFAULT 'awaiting_payment',
  stock_released TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_institution_orders_patient(patient_id,created_at),
  INDEX idx_institution_orders_facility(institution_id,status,created_at),
  FOREIGN KEY(institution_id) REFERENCES institutions(id) ON DELETE RESTRICT,
  FOREIGN KEY(patient_id) REFERENCES users(id) ON DELETE RESTRICT,
  FOREIGN KEY(product_id) REFERENCES institution_medicine_products(id) ON DELETE RESTRICT
 ) ENGINE=InnoDB`);
 await db.execute(`CREATE TABLE IF NOT EXISTS institution_mpesa_payments(
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,order_id BIGINT UNSIGNED NOT NULL,
  patient_id BIGINT UNSIGNED NOT NULL,amount BIGINT UNSIGNED NOT NULL,
  phone_number VARCHAR(20) NOT NULL,payer_phone VARCHAR(20) NULL,
  account_reference VARCHAR(20) NOT NULL,merchant_request_id VARCHAR(100) NULL,
  checkout_request_id VARCHAR(100) NULL,mpesa_receipt_number VARCHAR(30) NULL,
  status ENUM('initiating','pending','paid','failed','review') NOT NULL DEFAULT 'initiating',
  result_code INT NULL,result_description VARCHAR(500) NULL,
  callback_received_at DATETIME NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_inst_checkout(checkout_request_id),UNIQUE KEY uq_inst_receipt(mpesa_receipt_number),
  UNIQUE KEY uq_inst_reference(account_reference),INDEX idx_inst_order_status(order_id,status),
  FOREIGN KEY(order_id) REFERENCES institution_orders(id) ON DELETE RESTRICT,
  FOREIGN KEY(patient_id) REFERENCES users(id) ON DELETE RESTRICT
 ) ENGINE=InnoDB`);
 console.log('Institution checkout and M-Pesa tables are ready.');
 await db.end();
})().catch(async e=>{console.error(e);try{await db.end();}catch{}process.exit(1);});
