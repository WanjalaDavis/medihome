require('dotenv').config();
const crypto=require('crypto');
const db=require('../config/db');

(async()=>{
 const conn=await db.getConnection();
 try{
  await conn.beginTransaction();
  const tag=crypto.randomUUID();
  const [patient]=await conn.execute("INSERT INTO users(full_name,email,phone,password_hash,role) VALUES(?,?,?,?, 'patient')",['Cancellation Test Patient',`cancel-patient-${tag}@example.test`,'0700000001','test-hash']);
  const [owner]=await conn.execute("INSERT INTO users(full_name,email,phone,password_hash,role) VALUES(?,?,?,?, 'pharmacy')",['Cancellation Test Pharmacy',`cancel-pharmacy-${tag}@example.test`,'0700000002','test-hash']);
  const [pharmacy]=await conn.execute("INSERT INTO pharmacies(owner_user_id,name,licence_number,address,approval_status) VALUES(?,?,?,?, 'approved')",[owner.insertId,'Cancellation Test Pharmacy','CANCEL-'+tag,'Test Town']);
  const [product]=await conn.execute("INSERT INTO medicine_products(pharmacy_id,name,price,stock_quantity,status) VALUES(?,?,?,20,'active')",[pharmacy.insertId,'Cancellation Test Medicine',100]);
  const [order]=await conn.execute("INSERT INTO medicine_orders(patient_id,pharmacy_id,total_amount,status,delivery_address) VALUES(?,?,?,'pending','Test address')",[patient.insertId,pharmacy.insertId,200]);
  await conn.execute("INSERT INTO medicine_order_items(order_id,product_id,product_name,quantity,unit_price,subtotal) VALUES(?,?,?,?,?,?)",[order.insertId,product.insertId,'Cancellation Test Medicine',2,100,200]);
  await conn.execute('UPDATE medicine_products SET stock_quantity=stock_quantity-2 WHERE id=?',[product.insertId]);
  const [locked]=await conn.execute('SELECT id,status,payment_status FROM medicine_orders WHERE id=? AND patient_id=? FOR UPDATE',[order.insertId,patient.insertId]);
  if(!locked.length||locked[0].status!=='pending')throw new Error('Patient cancellation ownership/state check failed.');
  const [items]=await conn.execute('SELECT product_id,quantity FROM medicine_order_items WHERE order_id=?',[order.insertId]);
  for(const item of items)await conn.execute('UPDATE medicine_products SET stock_quantity=stock_quantity+? WHERE id=?',[item.quantity,item.product_id]);
  await conn.execute("UPDATE medicine_orders SET status='cancelled',cancellation_reason='Patient changed their mind',cancelled_by=?,cancelled_at=NOW() WHERE id=?",[patient.insertId,order.insertId]);
  const [[afterFirst]]=await conn.execute('SELECT stock_quantity FROM medicine_products WHERE id=?',[product.insertId]);
  if(Number(afterFirst.stock_quantity)!==20)throw new Error('Stock was not restored exactly once after patient cancellation.');
  const [secondAttempt]=await conn.execute("SELECT id FROM medicine_orders WHERE id=? AND status IN ('pending','confirmed') FOR UPDATE",[order.insertId]);
  if(secondAttempt.length)throw new Error('A cancelled order incorrectly remained cancellable.');
  const [[cancelled]]=await conn.execute('SELECT status,cancellation_reason,cancelled_by,cancelled_at FROM medicine_orders WHERE id=?',[order.insertId]);
  if(cancelled.status!=='cancelled'||cancelled.cancellation_reason!=='Patient changed their mind'||Number(cancelled.cancelled_by)!==Number(patient.insertId)||!cancelled.cancelled_at)throw new Error('Cancellation history metadata was not saved.');
  await conn.rollback();
  console.log('Order cancellation workflow test passed: patient ownership, pending-state cancellation, one-time stock restoration and retained cancellation history.');
 }catch(err){await conn.rollback();throw err;}
 finally{conn.release();await db.end();}
})().catch(err=>{console.error(err);process.exit(1);});
