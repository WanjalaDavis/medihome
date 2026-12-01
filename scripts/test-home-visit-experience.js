require('dotenv').config();
const crypto=require('crypto');
const db=require('../config/db');
const haversine=(a,b,c,d)=>{const r=x=>x*Math.PI/180,dl=r(c-a),dn=r(d-b),x=Math.sin(dl/2)**2+Math.cos(r(a))*Math.cos(r(c))*Math.sin(dn/2)**2;return 6371*2*Math.atan2(Math.sqrt(x),Math.sqrt(1-x));};
(async()=>{
 const c=await db.getConnection();let patient,provider,visit;
 const checks=[];
 const check=(name,ok)=>checks.push([name,!!ok]);
 try{
  await c.beginTransaction();
  const create=async(role)=>{const email='hv-advanced-'+crypto.randomUUID()+'@example.test';const [r]=await c.execute("INSERT INTO users(full_name,email,phone,password_hash,role,account_status,email_verified_at) VALUES(?,?,?,'test-hash',?,'active',NOW())",['Home Visit QA',email,'0700000000',role]);return r.insertId;};
  patient=await create('patient');provider=await create('professional');
  await c.execute("INSERT INTO professional_profiles(user_id,profession,registration_number,regulator,verification_status) VALUES(?,'Nurse',?,'Test regulator','verified')",[provider,'HVQA-'+provider]);
  await c.execute("INSERT INTO professional_preferences(user_id,county,town,service_radius_km,accepts_home_visits,available_days,start_time,end_time,home_visit_fee,travel_fee_per_km,base_latitude,base_longitude) VALUES(?,'Kisii','Kisii Town',20,1,JSON_ARRAY('Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'),'00:00','23:59',1200,20,-0.6810,34.7660)",[provider]);
  const patientLat=-0.6770,patientLng=34.7700;
  const distance=haversine(patientLat,patientLng,-0.6810,34.7660);
  check('GPS distance calculation returns a nearby distance',distance>0&&distance<2);
  const [v]=await c.execute("INSERT INTO home_visit_requests(patient_id,provider_user_id,profession_needed,service_description,address,latitude,longitude,status,quoted_distance_km,estimated_travel_minutes,quoted_base_fee,quoted_travel_fee,quoted_total) VALUES(?,?,'Nurse','Advanced home visit QA request','Kisii Town, Kisii County',?,?,'matched',1.0,12,1200,25,1225)",[patient,provider,patientLat,patientLng]);
  visit=v.insertId;
  await c.execute("UPDATE home_visit_requests SET status='accepted',provider_confirmed_at=NOW(),accepted_at=NOW() WHERE id=? AND provider_user_id=? AND status='matched'",[visit,provider]);
  let [[row]]=await c.execute('SELECT status,provider_confirmed_at FROM home_visit_requests WHERE id=?',[visit]);
  check('Professional acceptance recorded',row.status==='accepted'&&!!row.provider_confirmed_at);
  await c.execute("UPDATE home_visit_requests SET status='confirmed',patient_confirmed_at=NOW() WHERE id=? AND patient_id=? AND status='accepted' AND provider_confirmed_at IS NOT NULL",[visit,patient]);
  [[row]]=await c.execute('SELECT status,patient_confirmed_at FROM home_visit_requests WHERE id=?',[visit]);
  check('Patient confirmation completes two-party confirmation',row.status==='confirmed'&&!!row.patient_confirmed_at);
  await c.execute("UPDATE home_visit_requests SET status='in_progress',checked_in_at=NOW(),started_at=NOW(),checkin_latitude=?,checkin_longitude=?,checkin_accuracy_m=15 WHERE id=? AND provider_user_id=? AND status='confirmed'",[patientLat,patientLng,visit,provider]);
  [[row]]=await c.execute('SELECT status,checked_in_at FROM home_visit_requests WHERE id=?',[visit]);
  check('Professional check-in starts visit',row.status==='in_progress'&&!!row.checked_in_at);
  await c.execute('UPDATE home_visit_requests SET patient_tracking_consent_at=NOW(),provider_tracking_consent_at=NOW() WHERE id=?',[visit]);
  await c.execute('INSERT INTO home_visit_location_updates(visit_id,provider_user_id,latitude,longitude,accuracy_m,expires_at) VALUES(?,?,?,?,?,DATE_ADD(NOW(),INTERVAL 5 MINUTE))',[visit,provider,patientLat,patientLng,15]);
  const [[point]]=await c.execute('SELECT latitude,longitude FROM home_visit_location_updates WHERE visit_id=? AND expires_at>NOW() ORDER BY recorded_at DESC LIMIT 1',[visit]);
  check('Consent-based live location update stored',!!point&&Number(point.latitude)===patientLat);
  await c.execute("INSERT INTO home_visit_reports(visit_id,provider_user_id,clinical_summary,care_provided,recommendations) VALUES(?,?,'Clinical assessment completed for QA visit.','Patient assessed and appropriate care provided.','Follow clinical advice.')",[visit,provider]);
  await c.execute("UPDATE home_visit_requests SET status='completed',completed_at=NOW(),checked_out_at=NOW(),patient_tracking_consent_at=NULL,provider_tracking_consent_at=NULL WHERE id=? AND status='in_progress'",[visit]);
  [[row]]=await c.execute('SELECT status,checked_out_at FROM home_visit_requests WHERE id=?',[visit]);
  check('Clinical report and professional check-out recorded',row.status==='completed'&&!!row.checked_out_at);
  await c.execute('INSERT INTO home_visit_feedback(visit_id,patient_id,rating,comment) VALUES(?,?,5,?)',[visit,patient,'Excellent QA visit']);
  const [[feedback]]=await c.execute('SELECT rating FROM home_visit_feedback WHERE visit_id=?',[visit]);
  check('Patient feedback recorded',Number(feedback.rating)===5);
  const [cancel]=await c.execute("UPDATE home_visit_requests SET status='cancelled' WHERE id=? AND patient_id=? AND status IN ('pending','matched','accepted','confirmed')",[visit,patient]);
  check('Completed visit cannot be cancelled',cancel.affectedRows===0);
  console.log(checks.map(([n,ok])=>(ok?'PASS ':'FAIL ')+n).join('\n'));
  if(checks.some(x=>!x[1]))process.exitCode=1;
  await c.rollback();
 }catch(e){await c.rollback();console.error(e);process.exitCode=1;}
 finally{c.release();await db.end();}
})();
