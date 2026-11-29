require('dotenv').config({path:require('path').join(__dirname,'..','.env')});
const crypto=require('crypto'),db=require('../config/db'),notifier=require('../services/medication-notifier');
(async()=>{let ids={};const tag=crypto.randomUUID();try{
 const [patient]=await db.execute("INSERT INTO users(full_name,email,phone,password_hash,role) VALUES(?,?,?,?, 'patient')",['Notification Test','notify-'+tag+'@test.local','0700000411','test']);ids.patient=patient.insertId;
 const [provider]=await db.execute("INSERT INTO users(full_name,email,phone,password_hash,role) VALUES(?,?,?,?, 'professional')",['Notification Doctor','notify-doc-'+tag+'@test.local','0700000412','test']);ids.provider=provider.insertId;
 await db.execute("INSERT INTO professional_profiles(user_id,profession,registration_number,regulator,verification_status) VALUES(?,'Doctor',?,'Test','verified')",[ids.provider,'NOTIFY-'+tag]);
 await db.execute("INSERT INTO medical_record_access(patient_id,provider_user_id,expires_at) VALUES(?,?,DATE_ADD(NOW(),INTERVAL 90 DAY))",[ids.patient,ids.provider]);
 const [[grant]]=await db.execute("SELECT granted_at FROM medical_record_access WHERE patient_id=? AND provider_user_id=? AND revoked_at IS NULL AND expires_at>NOW()",[ids.patient,ids.provider]);
 const [rx]=await db.execute("INSERT INTO clinical_prescriptions(patient_id,provider_user_id,consent_recorded_at) VALUES(?,?,?)",[ids.patient,ids.provider,grant.granted_at]);ids.rx=rx.insertId;
 const [item]=await db.execute("INSERT INTO clinical_prescription_items(prescription_id,medicine_name,dosage,frequency,duration,quantity,refills) VALUES(?,'Reminder test','1 tablet','Once daily','3 days',3,0)",[ids.rx]);ids.item=item.insertId;
 const [schedule]=await db.execute("INSERT INTO medication_schedules(patient_id,prescription_item_id,reminder_time,start_date) VALUES(?,?,DATE_SUB(CURTIME(),INTERVAL 1 MINUTE),CURDATE())",[ids.patient,ids.item]);ids.schedule=schedule.insertId;
 await db.execute("INSERT INTO medication_notification_preferences(patient_id,email_enabled,push_enabled) VALUES(?,0,0)",[ids.patient]);
 await notifier.dispatch();
 const [[first]]=await db.execute("SELECT email_status,push_status FROM medication_reminder_notifications WHERE schedule_id=? AND due_date=CURDATE()",[ids.schedule]);
 if(!first||first.email_status!=='skipped'||first.push_status!=='skipped')throw Error('Disabled notification channels were not respected.');
 await notifier.dispatch();
 const [[count]]=await db.execute("SELECT COUNT(*) AS total FROM medication_reminder_notifications WHERE schedule_id=? AND due_date=CURDATE()",[ids.schedule]);
 if(Number(count.total)!==1)throw Error('Duplicate reminder queue rows were created.');
 console.log('Medication notification test passed: due reminder discovery, patient channel preferences and once-per-day duplicate protection.');
 }catch(e){console.error(e);process.exitCode=1;}
 finally{
  if(ids.schedule)await db.execute('DELETE FROM medication_reminder_notifications WHERE schedule_id=?',[ids.schedule]).catch(()=>{});
  if(ids.patient)await db.execute('DELETE FROM medication_notification_preferences WHERE patient_id=?',[ids.patient]).catch(()=>{});
  if(ids.schedule)await db.execute('DELETE FROM medication_schedules WHERE id=?',[ids.schedule]).catch(()=>{});
  if(ids.item)await db.execute('DELETE FROM clinical_prescription_items WHERE id=?',[ids.item]).catch(()=>{});
  if(ids.rx)await db.execute('DELETE FROM clinical_prescriptions WHERE id=?',[ids.rx]).catch(()=>{});
  if(ids.patient&&ids.provider)await db.execute('DELETE FROM medical_record_access WHERE patient_id=? AND provider_user_id=?',[ids.patient,ids.provider]).catch(()=>{});
  if(ids.provider)await db.execute('DELETE FROM professional_profiles WHERE user_id=?',[ids.provider]).catch(()=>{});
  const users=[ids.patient,ids.provider].filter(Boolean);if(users.length)await db.execute('DELETE FROM users WHERE id IN ('+users.map(()=>'?').join(',')+')',users).catch(()=>{});
  await db.end();
 }
})().catch(e=>{console.error(e);process.exit(1);});