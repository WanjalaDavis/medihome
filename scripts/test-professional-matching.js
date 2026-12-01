require('dotenv').config();
const db=require('../config/db');
const crypto=require('crypto');
(async()=>{
 let provider,patient,visit;
 try{
  const create=async(role)=>{const [r]=await db.execute("INSERT INTO users(full_name,email,phone,password_hash,role,account_status) VALUES(?,?,?,?,?,'active')",['Matching Test','match-'+crypto.randomUUID()+'@example.test','0700000000','test-hash',role]);return r.insertId;};
  provider=await create('professional');patient=await create('patient');
  await db.execute("INSERT INTO professional_profiles(user_id,profession,registration_number,regulator,verification_status) VALUES(?,?,?,?, 'verified')",[provider,'Nurse','MATCH-'+provider,'Test regulator']);
  await db.execute("INSERT INTO professional_preferences(user_id,county,town,service_radius_km,accepts_home_visits,available_days,start_time,end_time,service_catalog) VALUES(?,?,?,?,1,JSON_ARRAY('Monday'),'08:00','17:00',JSON_ARRAY('Wound dressing'))",[provider,'Kisii','Kisii Town',15]);
  const nextMonday=new Date();nextMonday.setDate(nextMonday.getDate()+((8-nextMonday.getDay())%7||7));nextMonday.setHours(10,0,0,0);
  const [v]=await db.execute("INSERT INTO home_visit_requests(patient_id,profession_needed,service_description,address,preferred_at,status) VALUES(?,'Nurse','Wound dressing needed at home','Kisii Town, Kisii County',?,'pending')",[patient,nextMonday]);
  visit=v.insertId;
  const query=`SELECT h.id FROM home_visit_requests h JOIN users p ON p.id=h.patient_id LEFT JOIN users assigned ON assigned.id=h.provider_user_id
   WHERE h.provider_user_id=? OR (h.status='pending' AND h.provider_user_id IS NULL
   AND (LOWER(h.profession_needed)=LOWER(?) OR LOWER(?) LIKE CONCAT('%',LOWER(h.profession_needed),'%') OR h.profession_needed='Other healthcare professional')
   AND COALESCE(?,1)=1
   AND ((? IS NULL AND ? IS NULL) OR (? IS NOT NULL AND LOWER(h.address) LIKE CONCAT('%',LOWER(?),'%')) OR (? IS NOT NULL AND LOWER(h.address) LIKE CONCAT('%',LOWER(?),'%')))
   AND (? IS NULL OR h.preferred_at IS NULL OR (JSON_CONTAINS(?,JSON_QUOTE(DAYNAME(h.preferred_at))) AND TIME(h.preferred_at)>=COALESCE(?, '00:00:00') AND TIME(h.preferred_at)<=COALESCE(?, '23:59:59'))))
   ORDER BY h.id DESC LIMIT 100`;
  const [[prefs]]=await db.execute('SELECT county,town,accepts_home_visits,available_days,start_time,end_time FROM professional_preferences WHERE user_id=?',[provider]);
  const args=[provider,'Nurse','Nurse',prefs.accepts_home_visits,prefs.county,prefs.town,prefs.county,prefs.county,prefs.town,prefs.town,prefs.available_days,prefs.available_days,prefs.start_time,prefs.end_time];
  const [matched]=await db.execute(query,args);
  console.log((matched.some(x=>Number(x.id)===Number(visit))?'PASS':'FAIL')+' profession + service area + working-hours match');
  await db.execute("UPDATE home_visit_requests SET address='Nairobi County' WHERE id=?",[visit]);
  const [outside]=await db.execute(query,args);
  console.log((!outside.some(x=>Number(x.id)===Number(visit))?'PASS':'FAIL')+' outside service area excluded');
  await db.execute("UPDATE home_visit_requests SET address='Kisii Town, Kisii County',preferred_at=DATE_ADD(preferred_at,INTERVAL 10 HOUR) WHERE id=?",[visit]);
  const [outsideHours]=await db.execute(query,args);
  console.log((!outsideHours.some(x=>Number(x.id)===Number(visit))?'PASS':'FAIL')+' outside working hours excluded');
 }catch(e){console.error(e);process.exitCode=1;}
 finally{if(visit)await db.execute('DELETE FROM home_visit_requests WHERE id=?',[visit]);if(provider){await db.execute('DELETE FROM professional_preferences WHERE user_id=?',[provider]);await db.execute('DELETE FROM professional_profiles WHERE user_id=?',[provider]);}const ids=[provider,patient].filter(Boolean);if(ids.length)await db.execute('DELETE FROM users WHERE id IN ('+ids.map(()=>'?').join(',')+')',ids);await db.end();}
})();