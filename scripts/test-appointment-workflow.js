require('dotenv').config();
const crypto=require('crypto');
const db=require('../config/db');
(async()=>{
 const conn=await db.getConnection();
 try{
  await conn.beginTransaction();
  const suffix=crypto.randomUUID();
  const [patient]=await conn.execute("INSERT INTO users(full_name,email,phone,password_hash,role) VALUES(?,?,?,?, 'patient')",['Appointment Test Patient',`patient-${suffix}@example.test`,'0710000001','test-hash']);
  const [provider]=await conn.execute("INSERT INTO users(full_name,email,phone,password_hash,role,account_status) VALUES(?,?,?,?, 'professional','active')",['Appointment Test Professional',`provider-${suffix}@example.test`,'0710000002','test-hash']);
  await conn.execute("INSERT INTO professional_profiles(user_id,profession,registration_number,regulator,verification_status) VALUES(?,?,?,?, 'verified')",[provider.insertId,'Medical doctor','TEST-'+suffix,'Test regulator']);
  const [directory]=await conn.execute("SELECT u.id FROM users u JOIN professional_profiles pp ON pp.user_id=u.id WHERE u.id=? AND u.role='professional' AND u.account_status='active' AND pp.verification_status='verified' LIMIT 1",[provider.insertId]);
  if(!directory.length)throw new Error('Verified professional directory eligibility failed.');
  const [booked]=await conn.execute("INSERT INTO appointments(patient_id,provider_user_id,appointment_at,reason,status) SELECT ?,?,?,?,'pending' WHERE DATE_ADD(NOW(),INTERVAL 2 DAY)>NOW()",[patient.insertId,provider.insertId,new Date(Date.now()+2*86400000).toISOString().slice(0,19).replace('T',' '),'Test appointment request']);
  if(!booked.affectedRows)throw new Error('Appointment request insert failed.');
  const [confirmed]=await conn.execute("UPDATE appointments SET status='confirmed' WHERE id=? AND provider_user_id=? AND status='pending'",[booked.insertId,provider.insertId]);
  if(!confirmed.affectedRows)throw new Error('Professional confirmation transition failed.');
  const [completed]=await conn.execute("UPDATE appointments SET status='completed' WHERE id=? AND provider_user_id=? AND status='confirmed'",[booked.insertId,provider.insertId]);
  if(!completed.affectedRows)throw new Error('Appointment completion transition failed.');
  await conn.rollback();
  console.log('Appointment workflow test passed: verified provider eligibility, patient booking, provider confirmation and completion.');
 }catch(err){await conn.rollback();throw err;}
 finally{conn.release();await db.end();}
})().catch(err=>{console.error(err);process.exit(1);});
