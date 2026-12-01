require('dotenv').config();
const db=require('../config/db');
(async()=>{
 try{
  await db.execute(`CREATE TABLE IF NOT EXISTS mpesa_subscription_payments(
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
   CONSTRAINT fk_mpesa_sub_payment_user FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE RESTRICT,
   CONSTRAINT fk_mpesa_sub_payment_plan FOREIGN KEY(plan_id) REFERENCES professional_plans(id)
  ) ENGINE=InnoDB`);
  console.log('M-Pesa professional subscription payment table is ready.');
 }catch(e){console.error(e);process.exitCode=1;}
 finally{await db.end();}
})();
