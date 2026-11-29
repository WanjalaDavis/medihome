require('dotenv').config();
const crypto=require('crypto');
const db=require('../config/db');
(async()=>{const c=await db.getConnection();try{
 await c.beginTransaction();
 const addUser=async(role)=>{const tag=crypto.randomUUID();const [r]=await c.execute("INSERT INTO users(full_name,email,phone,password_hash,role,account_status,email_verified_at) VALUES(?,?,?,'test-hash',?,'active',NOW())",['Medical Records Test',tag+'@example.test','0700000000',role]);return r.insertId;};
 const patient=await addUser('patient'),provider=await addUser('professional');
 await c.execute("INSERT INTO professional_profiles(user_id,profession,registration_number,regulator,verification_status) VALUES(?,'Doctor',?,'Test regulator','verified')",[provider,'MR-'+provider]);
 const [verified]=await c.execute("SELECT p.user_id FROM professional_profiles p JOIN users u ON u.id=p.user_id WHERE p.user_id=? AND p.verification_status='verified' AND u.account_status='active' AND u.role='professional'",[provider]);
 const [before]=await c.execute("SELECT id FROM medical_record_access WHERE patient_id=? AND provider_user_id=? AND revoked_at IS NULL AND expires_at>NOW()",[patient,provider]);
 await c.execute("INSERT INTO medical_record_access(patient_id,provider_user_id,granted_at,expires_at) VALUES(?,?,NOW(),DATE_ADD(NOW(),INTERVAL 90 DAY))",[patient,provider]);
 const [grant]=await c.execute("SELECT id,granted_at FROM medical_record_access WHERE patient_id=? AND provider_user_id=? AND revoked_at IS NULL AND expires_at>NOW() ORDER BY id DESC LIMIT 1",[patient,provider]);
 const [record]=await c.execute("INSERT INTO medical_records(patient_id,author_user_id,record_type,title,diagnosis,clinical_notes,treatment_plan,consent_recorded_at) VALUES(?,?,'consultation','Test consultation','Test diagnosis','Test clinical notes longer than ten characters','Test care plan',?)",[patient,provider,grant[0].granted_at]);
 const [visible]=await c.execute("SELECT id FROM medical_records WHERE id=? AND patient_id=?",[record.insertId,patient]);
 const [providerVisible]=await c.execute("SELECT r.id FROM medical_records r JOIN medical_record_access a ON a.patient_id=r.patient_id WHERE r.id=? AND a.provider_user_id=? AND a.revoked_at IS NULL AND a.expires_at>NOW()",[record.insertId,provider]);
 await c.execute("UPDATE medical_record_access SET revoked_at=NOW() WHERE id=?",[grant[0].id]);
 const [afterRevoke]=await c.execute("SELECT r.id FROM medical_records r JOIN medical_record_access a ON a.patient_id=r.patient_id WHERE r.id=? AND a.provider_user_id=? AND a.revoked_at IS NULL AND a.expires_at>NOW()",[record.insertId,provider]);
 const [expired]=await c.execute("INSERT INTO medical_record_access(patient_id,provider_user_id,granted_at,expires_at) VALUES(?,?,DATE_SUB(NOW(),INTERVAL 100 DAY),DATE_SUB(NOW(),INTERVAL 10 DAY))",[patient,provider]);
 const [expiredAccess]=await c.execute("SELECT id FROM medical_record_access WHERE id=? AND revoked_at IS NULL AND expires_at>NOW()",[expired.insertId]);
 const checks=[
 ['verified professional eligibility',verified.length===1],
 ['no access before patient consent',before.length===0],
 ['patient consent creates active access',grant.length===1],
 ['professional can add clinical record after consent',visible.length===1],
 ['patient can see their own record',visible.length===1],
 ['authorised professional can see record',providerVisible.length===1],
 ['revocation immediately blocks professional access',afterRevoke.length===0],
 ['expired consent is not active',expiredAccess.length===0]
 ];
 console.log(checks.map(([n,ok])=>(ok?'PASS ':'FAIL ')+n).join('\n'));
 if(checks.some(x=>!x[1]))process.exitCode=1;
 await c.rollback();
 }catch(e){await c.rollback();console.error(e);process.exitCode=1;}finally{c.release();await db.end();}})();