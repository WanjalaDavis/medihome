require('dotenv').config();
const crypto=require('crypto');
const db=require('../config/db');
(async()=>{
 const conn=await db.getConnection();
 try{
  await conn.beginTransaction();
  const suffix=crypto.randomUUID();
  const [patient]=await conn.execute("INSERT INTO users(full_name,email,phone,password_hash,role) VALUES(?,?,?,?, 'patient')",['Prescription Test Patient','rx-patient-'+suffix+'@example.test','0700000101','test-hash']);
  const [owner]=await conn.execute("INSERT INTO users(full_name,email,phone,password_hash,role) VALUES(?,?,?,?, 'pharmacy')",['Prescription Test Pharmacist','rx-pharmacy-'+suffix+'@example.test','0700000102','test-hash']);
  const [pharmacy]=await conn.execute("INSERT INTO pharmacies(owner_user_id,name,licence_number,address,approval_status) VALUES(?,?,?,?, 'approved')",[owner.insertId,'Prescription Test Pharmacy','RX-'+suffix,'Test Town']);
  const [product]=await conn.execute("INSERT INTO medicine_products(pharmacy_id,name,price,stock_quantity,requires_prescription,status) VALUES(?,?,?,5,1,'active')",[pharmacy.insertId,'Prescription-only test medicine',250]);

  const [first]=await conn.execute("INSERT INTO medicine_orders(patient_id,pharmacy_id,total_amount,status,delivery_address,prescription_status,prescription_file_path,prescription_original_name,prescription_mime_type,prescription_file_size,prescription_consent_at) VALUES(?,?,?,'pending',?,'pending',?,?,?,?,NOW())",[patient.insertId,pharmacy.insertId,250,'Test address','test-private-file.pdf','sample-prescription.pdf','application/pdf',128]);
  await conn.execute('INSERT INTO medicine_order_items(order_id,product_id,product_name,quantity,unit_price,subtotal,requires_prescription) VALUES(?,?,?,?,?,?,1)',[first.insertId,product.insertId,'Prescription-only test medicine',1,250,250]);
  await conn.execute('UPDATE medicine_products SET stock_quantity=stock_quantity-1 WHERE id=?',[product.insertId]);
  const [[pending]]=await conn.execute('SELECT status,prescription_status,prescription_consent_at FROM medicine_orders WHERE id=?',[first.insertId]);
  const [[gate]]=await conn.execute("SELECT EXISTS(SELECT 1 FROM medicine_order_items WHERE order_id=? AND requires_prescription=1) AS has_rx",[first.insertId]);
  const canConfirmPending=Number(gate.has_rx)!==1||pending.prescription_status==='approved';
  if(pending.prescription_status!=='pending'||pending.status!=='pending'||!pending.prescription_consent_at||Number(gate.has_rx)!==1||canConfirmPending)throw new Error('Prescription consent, pending state or confirmation gate failed.');

  await conn.execute("UPDATE medicine_orders SET prescription_status='approved',prescription_reviewed_by=?,prescription_reviewed_at=NOW(),prescription_review_note=? WHERE id=?",[owner.insertId,'Test approval',first.insertId]);
  const [[approved]]=await conn.execute('SELECT status,prescription_status,prescription_reviewed_by FROM medicine_orders WHERE id=?',[first.insertId]);
  const canConfirmApproved=Number(gate.has_rx)!==1||approved.prescription_status==='approved';
  if(approved.status!=='pending'||approved.prescription_status!=='approved'||Number(approved.prescription_reviewed_by)!==Number(owner.insertId)||!canConfirmApproved)throw new Error('Prescription approval audit fields or confirmation unlock failed.');

  const [second]=await conn.execute("INSERT INTO medicine_orders(patient_id,pharmacy_id,total_amount,status,delivery_address,prescription_status,prescription_file_path,prescription_original_name,prescription_mime_type,prescription_file_size,prescription_consent_at) VALUES(?,?,?,'pending',?,'pending',?,?,?,?,NOW())",[patient.insertId,pharmacy.insertId,500,'Test address','test-private-file-2.pdf','sample-prescription-2.pdf','application/pdf',128]);
  await conn.execute('INSERT INTO medicine_order_items(order_id,product_id,product_name,quantity,unit_price,subtotal,requires_prescription) VALUES(?,?,?,?,?,?,1)',[second.insertId,product.insertId,'Prescription-only test medicine',2,250,500]);
  await conn.execute('UPDATE medicine_products SET stock_quantity=stock_quantity-2 WHERE id=?',[product.insertId]);
  const [items]=await conn.execute('SELECT product_id,quantity FROM medicine_order_items WHERE order_id=?',[second.insertId]);
  for(const item of items)await conn.execute('UPDATE medicine_products SET stock_quantity=stock_quantity+? WHERE id=? AND pharmacy_id=?',[item.quantity,item.product_id,pharmacy.insertId]);
  await conn.execute("UPDATE medicine_orders SET prescription_status='rejected',status='cancelled',prescription_reviewed_by=?,prescription_reviewed_at=NOW(),prescription_review_note=? WHERE id=?",[owner.insertId,'Test rejection',second.insertId]);
  const [[rejected]]=await conn.execute('SELECT status,prescription_status FROM medicine_orders WHERE id=?',[second.insertId]);
  const [[stock]]=await conn.execute('SELECT stock_quantity FROM medicine_products WHERE id=?',[product.insertId]);
  if(rejected.status!=='cancelled'||rejected.prescription_status!=='rejected'||Number(stock.stock_quantity)!==4)throw new Error('Prescription rejection or stock restoration failed.');

  await conn.rollback();
  console.log('Prescription workflow test passed: consent capture, pending review, confirmation lock/unlock, reviewer audit, rejection, cancellation and stock restoration.');
 }catch(err){await conn.rollback();throw err;}
 finally{conn.release();await db.end();}
})().catch(err=>{console.error(err);process.exit(1);});
