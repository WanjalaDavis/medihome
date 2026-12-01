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
  const patient=await create('patient'),verified=await create('professional'),dual=await create('professional'),pending=await create('professional'),pharmacy=await create('pharmacy'),institution=await create('institution');
  for(const id of [verified,dual,pending])await db.execute('INSERT INTO professional_profiles(user_id,profession,registration_number,regulator,verification_status) VALUES(?,?,?,?,?)',[id,'Nurse','TEST-'+id,'Test regulator',id===pending?'pending':'verified']);
  await db.execute("INSERT INTO pharmacies(owner_user_id,name,licence_number,address,approval_status) VALUES(?,?,?,?, 'approved')",[pharmacy,'Test Pharmacy','PHARM-TEST-'+pharmacy,'Test address']);
  await db.execute("INSERT INTO institutions(owner_user_id,name,institution_type,registration_number,address,approval_status) VALUES(?,?,'hospital',?,?,'approved')",[institution,'Test Hospital','HOSP-TEST-'+institution,'Test address']);
  const checks=[
   ['patient to verified professional',await pairAllowed(patient,verified)===true],
   ['verified professional to patient',await pairAllowed(verified,patient)===true],
   ['patient to approved pharmacy',await pairAllowed(patient,pharmacy)===true],
   ['approved pharmacy to patient',await pairAllowed(pharmacy,patient)===true],
   ['patient to approved hospital',await pairAllowed(patient,institution)===true],
   ['approved hospital to patient',await pairAllowed(institution,patient)===true],
   ['unverified professional blocked',await pairAllowed(patient,pending)===false],
   ['professional-to-pharmacy blocked',await pairAllowed(verified,pharmacy)===false],
   ['dual-role professional can act as patient',await pairAllowed(dual,verified,'patient')===true],
   ['provider-to-provider chat blocked without patient context',await pairAllowed(verified,dual,'professional')===false],
   ['self-chat blocked',await pairAllowed(patient,patient)===false]
  ];
  await db.execute("INSERT INTO messages(sender_id,recipient_id,sender_context,subject,body) VALUES(?,?,'patient','Chat','Patient workspace test')",[dual,verified]);
  checks.push(['provider can reply to dual-role user patient chat',await pairAllowed(verified,dual,'professional')===true]);
  console.log(checks.map(([name,ok])=>(ok?'PASS ':'FAIL ')+name).join('\n'));
  if(checks.some(x=>!x[1]))process.exitCode=1;
 }catch(e){console.error(e);process.exitCode=1;}
 finally{if(ids.length){const marks=ids.map(()=>'?').join(',');await db.execute('DELETE FROM pharmacies WHERE owner_user_id IN ('+marks+')',ids);await db.execute('DELETE FROM institutions WHERE owner_user_id IN ('+marks+')',ids);await db.execute('DELETE FROM professional_profiles WHERE user_id IN ('+marks+')',ids);await db.execute('DELETE FROM users WHERE id IN ('+marks+')',ids);}await db.end();}
})();
