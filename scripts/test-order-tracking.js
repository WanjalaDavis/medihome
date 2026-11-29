require('dotenv').config();
const crypto=require('crypto');
const db=require('../config/db');
(async()=>{
 const conn=await db.getConnection();
 try{
  await conn.beginTransaction();
  const suffix=crypto.randomUUID();
  const [patient]=await conn.execute("INSERT INTO users(full_name,email,phone,password_hash,role) VALUES(?,?,?,?, 'patient')",['Tracking Test Patient','tracking-patient-'+suffix+'@example.test','0700000301','test-hash']);
  const [owner]=await conn.execute("INSERT INTO users(full_name,email,phone,password_hash,role) VALUES(?,?,?,?, 'pharmacy')",['Tracking Test Pharmacy','tracking-pharmacy-'+suffix+'@example.test','0700000302','test-hash']);
  const [pharmacy]=await conn.execute("INSERT INTO pharmacies(owner_user_id,name,licence_number,address,approval_status) VALUES(?,?,?,?, 'approved')",[owner.insertId,'Tracking Test Pharmacy','TRK-'+suffix,'Test Town']);
  const [order]=await conn.execute("INSERT INTO medicine_orders(patient_id,pharmacy_id,total_amount,status,delivery_address,prescription_status,payment_status) VALUES(?,?,?,'pending',?,'not_required','unpaid')",[patient.insertId,pharmacy.insertId,100,'Test delivery address']);
  const steps=[['pending','Order request received'],['confirmed','Order confirmed'],['payment_paid','M-Pesa payment confirmed'],['processing','Preparation started'],['dispatched','Order dispatched'],['completed','Order completed']];
  for(const [status,title] of steps)await conn.execute('INSERT INTO medicine_order_events(order_id,status,title,description,actor_user_id) VALUES(?,?,?,?,?)',[order.insertId,status,title,'Tracking workflow test',null]);
  const [events]=await conn.execute('SELECT status,title FROM medicine_order_events WHERE order_id=? ORDER BY id',[order.insertId]);
  if(events.length!==steps.length||events.some((e,i)=>e.status!==steps[i][0]||e.title!==steps[i][1]))throw new Error('Order event history was not persisted in sequence.');
  const [patientView]=await conn.execute('SELECT e.status,e.title FROM medicine_order_events e JOIN medicine_orders o ON o.id=e.order_id WHERE o.id=? AND o.patient_id=? ORDER BY e.id',[order.insertId,patient.insertId]);
  if(patientView.length!==steps.length)throw new Error('Patient order timeline query failed.');
  await conn.rollback();
  console.log('Order tracking test passed: timeline event creation, ordered history and patient-owned order lookup. Test rows rolled back.');
 }catch(err){await conn.rollback();throw err;}
 finally{conn.release();await db.end();}
})().catch(err=>{console.error(err);process.exit(1);});
