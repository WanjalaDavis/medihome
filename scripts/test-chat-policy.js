require('dotenv').config();
const db=require('../config/db');
const {pairAllowed}=require('../routes/chat');
const crypto=require('crypto');
(async()=>{
 const ids=[];
 try{
  const create=async(role)=>{
   const email='chat-policy-'+crypto.randomUUID()+'@example.test';
   const [r]=await db.execute("INSERT INTO users(full_name,email,phone,password_hash,role,account_status) VALUES(?,?,?,?,?,'active')",['Chat Policy Test',email,'0700000000','test-hash',role]);
   ids.push(r.insertId);return r.insertId;
  };
  const patient=await create('patient');
  const verified=await create('professional');
  const pending=await create('professional');
  const pharmacy=await create('pharmacy');
  for(const id of [verified,pending])await db.execute('INSERT INTO professional_profiles(user_id,profession,registration_number,regulator,verification_status) VALUES(?,?,?,?,?)',[id,'Nurse','TEST-'+id,'Test regulator',id===verified?'verified':'pending']);
  const checks=[
   ['patient to verified professional',await pairAllowed(patient,verified)===true],
   ['verified professional to patient',await pairAllowed(verified,patient)===true],
   ['unverified professional blocked',await pairAllowed(patient,pending)===false],
   ['pharmacy blocked',await pairAllowed(patient,pharmacy)===false],
   ['self-chat blocked',await pairAllowed(patient,patient)===false]
  ];
  console.log(checks.map(([name,ok])=>(ok?'PASS ':'FAIL ')+name).join('\n'));
  if(checks.some(x=>!x[1]))process.exitCode=1;
 }catch(e){console.error(e);process.exitCode=1;}
 finally{if(ids.length)await db.execute('DELETE FROM users WHERE id IN ('+ids.map(()=>'?').join(',')+')',ids);await db.end();}
})();