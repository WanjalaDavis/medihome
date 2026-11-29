require('dotenv').config();
const db=require('../config/db');
(async()=>{
 const [columns]=await db.execute("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='medicine_orders'");
 const present=new Set(columns.map(x=>x.COLUMN_NAME));
 if(!present.has('payment_status')){
  await db.query("ALTER TABLE medicine_orders ADD COLUMN payment_status ENUM('unpaid','pending','paid','failed','review') NOT NULL DEFAULT 'unpaid' AFTER prescription_review_note");
  console.log('Added medicine_orders.payment_status');
 }
 const sql=[
 'CREATE TABLE IF NOT EXISTS mpesa_payments(',
 'id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,',
 'order_id BIGINT UNSIGNED NOT NULL, patient_id BIGINT UNSIGNED NOT NULL, amount BIGINT UNSIGNED NOT NULL, paid_amount DECIMAL(12,2) NULL,',
 'phone_number VARCHAR(20) NOT NULL, payer_phone VARCHAR(20) NULL, account_reference VARCHAR(20) NOT NULL,',
 'merchant_request_id VARCHAR(100) NULL, checkout_request_id VARCHAR(100) NULL, mpesa_receipt_number VARCHAR(30) NULL,',
 "status ENUM('initiating','pending','paid','failed','review') NOT NULL DEFAULT 'initiating',",
 'result_code INT NULL, result_description VARCHAR(500) NULL, transaction_date VARCHAR(20) NULL, response_description VARCHAR(500) NULL,',
 'callback_received_at DATETIME NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,',
 'CONSTRAINT fk_mpesa_order FOREIGN KEY(order_id) REFERENCES medicine_orders(id) ON DELETE RESTRICT,',
 'CONSTRAINT fk_mpesa_patient FOREIGN KEY(patient_id) REFERENCES users(id) ON DELETE RESTRICT,',
 'UNIQUE KEY uq_mpesa_checkout(checkout_request_id), UNIQUE KEY uq_mpesa_receipt(mpesa_receipt_number), UNIQUE KEY uq_mpesa_reference(account_reference),',
 'INDEX idx_mpesa_order_status(order_id,status)) ENGINE=InnoDB'
 ].join('\n');
 await db.query(sql);
 console.log('M-Pesa payment tables and order payment state are ready.');
 await db.end();
})().catch(async err=>{console.error(err);try{await db.end();}catch{}process.exit(1);});
