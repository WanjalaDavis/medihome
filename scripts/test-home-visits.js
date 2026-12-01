require('dotenv').config();
const crypto=require('crypto');
const db=require('../config/db');
(async()=>{const c=await db.getConnection();try{
 await c.beginTransaction();
 const createUser=async(role)=>{const email='homevisit-'+crypto.randomUUID()+'@example.test';const [r]=await c.execute("INSERT INTO users(full_name,email,phone,password_hash,role,account_status,email_verified_at) VALUES(?,?,?,'test-hash',?,'active',NOW())",['Home Visit Test',email,'0700000000',role]);return r.insertId;};
 const patient=await createUser('patient'),provider=await createUser('professional'),other=await createUser('professional');
 for(const id of [provider,other])await c.execute("INSERT INTO professional_profiles(user_id,profession,registration_number,regulator,verification_status) VALUES(?,'Nurse',?,'Test regulator','verified')",[id,'HV-'+id]);
 const [visit]=await c.execute("INSERT INTO home_visit_requests(patient_id,profession_needed,service_description,address,status) VALUES(?,'Nurse','Test home visit request description','Test address','pending')",[patient]);
 const [accepted]=await c.execute("UPDATE home_visit_requests SET provider_user_id=?,status='accepted',assigned_at=NOW(),accepted_at=NOW(),provider_confirmed_at=NOW() WHERE id=? AND status='pending' AND provider_user_id IS NULL AND LOWER(profession_needed)=LOWER('Nurse')",[provider,visit.insertId]);
 const [raceLost]=await c.execute("UPDATE home_visit_requests SET provider_user_id=?,status='accepted' WHERE id=? AND status='pending' AND provider_user_id IS NULL",[other,visit.insertId]);
 const [patientConfirmed]=await c.execute("UPDATE home_visit_requests SET status='confirmed',patient_confirmed_at=NOW() WHERE id=? AND patient_id=? AND status='accepted' AND provider_confirmed_at IS NOT NULL",[visit.insertId,patient]);
 const [started]=await c.execute("UPDATE home_visit_requests SET status='in_progress',started_at=NOW(),checked_in_at=NOW() WHERE id=? AND provider_user_id=? AND status='confirmed'",[visit.insertId,provider]);
 const [completed]=await c.execute("UPDATE home_visit_requests SET status='completed',completed_at=NOW(),checked_out_at=NOW() WHERE id=? AND provider_user_id=? AND status='in_progress'",[visit.insertId,provider]);
 const [cancelled]=await c.execute("UPDATE home_visit_requests SET status='cancelled',cancelled_at=NOW() WHERE id=? AND patient_id=? AND status IN ('pending','matched','accepted','confirmed')",[visit.insertId,patient]);
 const checks=[
 ['eligible professional accepts request',accepted.affectedRows===1],
 ['patient confirmation is required before check-in',patientConfirmed.affectedRows===1],
 ['second professional cannot claim accepted request',raceLost.affectedRows===0],
 ['assigned professional starts visit',started.affectedRows===1],
 ['assigned professional completes visit',completed.affectedRows===1],
 ['patient cannot cancel completed visit',cancelled.affectedRows===0]
 ];
 console.log(checks.map(([n,ok])=>(ok?'PASS ':'FAIL ')+n).join('\n'));
 if(checks.some(x=>!x[1]))process.exitCode=1;
 await c.rollback();
 }catch(e){await c.rollback();console.error(e);process.exitCode=1;}finally{c.release();await db.end();}})();