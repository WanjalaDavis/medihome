require('dotenv').config();
const db=require('../config/db');
(async()=>{
 await db.query(`ALTER TABLE users MODIFY role ENUM('patient','professional','pharmacy','institution','courier','admin') NOT NULL DEFAULT 'patient'`);
 await db.query(`CREATE TABLE IF NOT EXISTS medicine_deliveries(
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id BIGINT UNSIGNED NOT NULL UNIQUE,
  courier_user_id BIGINT UNSIGNED NOT NULL,
  assigned_by BIGINT UNSIGNED NOT NULL,
  status ENUM('assigned','picked_up','on_the_way','delivered','cancelled') NOT NULL DEFAULT 'assigned',
  delivery_address VARCHAR(255) NOT NULL,
  delivery_note VARCHAR(500) NULL,
  delivery_code_hash VARCHAR(255) NOT NULL,
  delivery_code_enc VARCHAR(500) NOT NULL,
  picked_up_at DATETIME NULL,
  delivered_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_delivery_order FOREIGN KEY(order_id) REFERENCES medicine_orders(id) ON DELETE CASCADE,
  CONSTRAINT fk_delivery_courier FOREIGN KEY(courier_user_id) REFERENCES users(id),
  CONSTRAINT fk_delivery_assigner FOREIGN KEY(assigned_by) REFERENCES users(id),
  INDEX idx_delivery_courier_status(courier_user_id,status)
 ) ENGINE=InnoDB`);
 await db.query(`CREATE TABLE IF NOT EXISTS delivery_locations(
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  delivery_id BIGINT UNSIGNED NOT NULL,
  latitude DECIMAL(10,7) NOT NULL,
  longitude DECIMAL(10,7) NOT NULL,
  accuracy_m DECIMAL(8,2) NULL,
  recorded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_delivery_location FOREIGN KEY(delivery_id) REFERENCES medicine_deliveries(id) ON DELETE CASCADE,
  INDEX idx_delivery_location_latest(delivery_id,recorded_at)
 ) ENGINE=InnoDB`);
 console.log('Courier, delivery and GPS tracking schema is ready.');
 await db.end();
})().catch(async e=>{console.error(e);try{await db.end()}catch{}process.exit(1)});
