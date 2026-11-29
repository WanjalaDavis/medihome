require('dotenv').config();
const db=require('../config/db');

(async()=>{
  const columns=[
    ['prescription_status',"ALTER TABLE medicine_orders ADD COLUMN prescription_status ENUM('not_required','pending','approved','rejected') NOT NULL DEFAULT 'not_required' AFTER customer_note"],
    ['prescription_file_path',"ALTER TABLE medicine_orders ADD COLUMN prescription_file_path VARCHAR(255) NULL AFTER prescription_status"],
    ['prescription_original_name',"ALTER TABLE medicine_orders ADD COLUMN prescription_original_name VARCHAR(255) NULL AFTER prescription_file_path"],
    ['prescription_mime_type',"ALTER TABLE medicine_orders ADD COLUMN prescription_mime_type VARCHAR(100) NULL AFTER prescription_original_name"],
    ['prescription_file_size',"ALTER TABLE medicine_orders ADD COLUMN prescription_file_size INT UNSIGNED NULL AFTER prescription_mime_type"],
    ['prescription_consent_at',"ALTER TABLE medicine_orders ADD COLUMN prescription_consent_at DATETIME NULL AFTER prescription_file_size"],
    ['prescription_reviewed_by',"ALTER TABLE medicine_orders ADD COLUMN prescription_reviewed_by BIGINT UNSIGNED NULL AFTER prescription_consent_at"],
    ['prescription_reviewed_at',"ALTER TABLE medicine_orders ADD COLUMN prescription_reviewed_at DATETIME NULL AFTER prescription_reviewed_by"],
    ['prescription_review_note',"ALTER TABLE medicine_orders ADD COLUMN prescription_review_note VARCHAR(500) NULL AFTER prescription_reviewed_at"]
  ];
  for(const [column,sql] of columns){
    const [rows]=await db.execute('SELECT COUNT(*) AS total FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?',['medicine_orders',column]);
    if(!Number(rows[0].total)){await db.query(sql);console.log('Added medicine_orders.'+column);}
    else console.log('Already present: medicine_orders.'+column);
  }
  const [fk]=await db.execute("SELECT COUNT(*) AS total FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='medicine_orders' AND CONSTRAINT_NAME='fk_medicine_order_prescription_reviewer'");
  if(!Number(fk[0].total)){
    await db.query('ALTER TABLE medicine_orders ADD CONSTRAINT fk_medicine_order_prescription_reviewer FOREIGN KEY (prescription_reviewed_by) REFERENCES users(id) ON DELETE SET NULL');
    console.log('Added prescription reviewer foreign key.');
  }
  console.log('Prescription workflow schema is ready.');
  await db.end();
})().catch(async err=>{console.error(err);try{await db.end();}catch{}process.exit(1);});
