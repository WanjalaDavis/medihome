require('dotenv').config();
const db=require('../config/db');

(async()=>{
 await db.query(`
  CREATE TABLE IF NOT EXISTS medicine_order_events(
   id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
   order_id BIGINT UNSIGNED NOT NULL,
   status VARCHAR(30) NOT NULL,
   title VARCHAR(120) NOT NULL,
   description VARCHAR(500) NULL,
   actor_user_id BIGINT UNSIGNED NULL,
   created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
   CONSTRAINT fk_order_event_order FOREIGN KEY(order_id) REFERENCES medicine_orders(id) ON DELETE CASCADE,
   CONSTRAINT fk_order_event_actor FOREIGN KEY(actor_user_id) REFERENCES users(id) ON DELETE SET NULL,
   INDEX idx_order_events_order_time(order_id,created_at)
  ) ENGINE=InnoDB
 `);
 await db.query(`INSERT INTO medicine_order_events(order_id,status,title,description,created_at) SELECT o.id,o.status,'Tracking enabled for existing order','Earlier order events are not available; tracking starts from the current order status.',o.created_at FROM medicine_orders o WHERE NOT EXISTS(SELECT 1 FROM medicine_order_events e WHERE e.order_id=o.id)`);
 console.log('Medicine order tracking history table is ready.');
 await db.end();
})().catch(async err=>{console.error(err);try{await db.end();}catch{}process.exit(1);});
