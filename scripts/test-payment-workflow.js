require('dotenv').config();
const crypto=require('crypto');
const db=require('../config/db');
(async()=>{
 const conn=await db.getConnection();
 try{
  await conn.beginTransaction();
  const suffix=crypto.randomUUID();
  const [patient]=await conn.execute("INSERT INTO users(full_name,email,phone,password_hash,role) VALUES(?,?,?,?, 'patient')",['M-Pesa Test Patient','pay-patient-'+suffix+'@example.test','0700000201','test-hash']);
  const [owner]=await conn.execute("INSERT INTO users(full_name,email,phone,password_hash,role) VALUES(?,?,?,?, 'pharmacy')",['M-Pesa Test Pharmacy Owner','pay-pharmacy-'+suffix+'@example.test','0700000202','test-hash']);
  const [pharmacy]=await conn.execute("INSERT INTO pharmacies(owner_user_id,name,licence_number,address,approval_status) VALUES(?,?,?,?, 'approved')",[owner.insertId,'Payment Test Pharmacy','PAY-'+suffix,'Test Town']);
  const [order]=await conn.execute("INSERT INTO medicine_orders(patient_id,pharmacy_id,total_amount,status,delivery_address,prescription_status,payment_status) VALUES(?,?,?,'confirmed',?,'not_required','unpaid')",[patient.insertId,pharmacy.insertId,150,'Test address']);
  const [attempt]=await conn.execute("INSERT INTO mpesa_payments(order_id,patient_id,amount,phone_number,account_reference,status) VALUES(?,?,?,?,?,'initiating')",[order.insertId,patient.insertId,150,'254712345678','MH'+order.insertId+'-TEST1']);
  await conn.execute("UPDATE medicine_orders SET payment_status='pending' WHERE id=?",[order.insertId]);
  await conn.execute("UPDATE mpesa_payments SET status='pending',merchant_request_id=?,checkout_request_id=? WHERE id=?",['MERCHANT-TEST','CHECKOUT-TEST-'+suffix,attempt.insertId]);
  const [[pending]]=await conn.execute('SELECT status,amount,checkout_request_id FROM mpesa_payments WHERE id=?',[attempt.insertId]);
  if(pending.status!=='pending'||Number(pending.amount)!==150||!pending.checkout_request_id)throw new Error('Pending payment persistence failed.');
  await conn.execute("UPDATE mpesa_payments SET status='paid',mpesa_receipt_number=?,paid_amount=?,payer_phone=?,result_code=0 WHERE id=?",['TEST'+suffix.slice(0,8).toUpperCase(),150,'254712345678',attempt.insertId]);
  await conn.execute("UPDATE medicine_orders SET payment_status='paid' WHERE id=?",[order.insertId]);
  const [[paid]]=await conn.execute('SELECT o.payment_status,p.status,p.mpesa_receipt_number FROM medicine_orders o JOIN mpesa_payments p ON p.order_id=o.id WHERE o.id=?',[order.insertId]);
  if(paid.payment_status!=='paid'||paid.status!=='paid'||!paid.mpesa_receipt_number)throw new Error('Verified payment state persistence failed.');
  let duplicateRejected=false;
  try{await conn.execute("INSERT INTO mpesa_payments(order_id,patient_id,amount,phone_number,account_reference,checkout_request_id,status) VALUES(?,?,?,?,?,?,'pending')",[order.insertId,patient.insertId,150,'254712345678','MH'+order.insertId+'-TEST2','CHECKOUT-TEST-'+suffix]);}
  catch(err){if(err.code==='ER_DUP_ENTRY')duplicateRejected=true;else throw err;}
  if(!duplicateRejected)throw new Error('Duplicate checkout IDs were not rejected by the database.');
  await conn.rollback();
  console.log('M-Pesa database test passed: pending attempts, paid reconciliation, receipt persistence and unique checkout IDs. All test rows rolled back.');
 }catch(err){await conn.rollback();throw err;}
 finally{conn.release();await db.end();}
})().catch(err=>{console.error(err);process.exit(1);});
