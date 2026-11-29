require('dotenv').config();
const db=require('../config/db');
(async()=>{
 const statements=[
  `ALTER TABLE medicine_orders ADD COLUMN delivery_address VARCHAR(255) NULL`,
  `ALTER TABLE medicine_orders ADD COLUMN customer_note VARCHAR(500) NULL`,
  `CREATE TABLE IF NOT EXISTS medicine_order_items(
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    order_id BIGINT UNSIGNED NOT NULL,
    product_id BIGINT UNSIGNED NOT NULL,
    product_name VARCHAR(180) NOT NULL,
    quantity INT UNSIGNED NOT NULL,
    unit_price DECIMAL(10,2) NOT NULL,
    subtotal DECIMAL(12,2) NOT NULL,
    requires_prescription BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_order_item_order FOREIGN KEY(order_id) REFERENCES medicine_orders(id) ON DELETE CASCADE,
    CONSTRAINT fk_order_item_product FOREIGN KEY(product_id) REFERENCES medicine_products(id),
    INDEX idx_order_item_order(order_id)
  ) ENGINE=InnoDB`
 ];
 for(const sql of statements){try{await db.query(sql);}catch(err){if(!(err.code==='ER_DUP_FIELDNAME'||err.errno===1060))throw err;}}
 console.log('Medicine marketplace order schema is ready.');
 await db.end();
})().catch(async err=>{console.error(err);try{await db.end();}catch{}process.exit(1);});
