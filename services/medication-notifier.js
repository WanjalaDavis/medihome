const db=require('../config/db');
const webpush=require('web-push');
const {sendMedicationReminder,mailConfigured}=require('./account-mail');
const {decryptPushSubscription}=require('./push-subscription-crypto');
let timer=null,busy=false;
const pushReady=Boolean(process.env.VAPID_PUBLIC_KEY&&process.env.VAPID_PRIVATE_KEY&&process.env.VAPID_SUBJECT);
if(pushReady)webpush.setVapidDetails(process.env.VAPID_SUBJECT,process.env.VAPID_PUBLIC_KEY,process.env.VAPID_PRIVATE_KEY);
async function enqueueDueReminders(){
 await db.execute(`INSERT IGNORE INTO medication_reminder_notifications(schedule_id,patient_id,due_date,email_status,push_status)
 SELECT s.id,s.patient_id,CURDATE(),
 CASE WHEN COALESCE(pref.email_enabled,1)=1 AND ?=1 THEN 'pending' ELSE 'skipped' END,
 CASE WHEN COALESCE(pref.push_enabled,0)=1 AND ?=1 THEN 'pending' ELSE 'skipped' END
 FROM medication_schedules s
 JOIN clinical_prescription_items i ON i.id=s.prescription_item_id
 JOIN clinical_prescriptions p ON p.id=i.prescription_id AND p.patient_id=s.patient_id
 LEFT JOIN medication_notification_preferences pref ON pref.patient_id=s.patient_id
 WHERE s.active=1 AND s.start_date<=CURDATE() AND (s.end_date IS NULL OR s.end_date>=CURDATE())
 AND p.status='active' AND (p.expires_at IS NULL OR p.expires_at>NOW())
 AND TIMESTAMPDIFF(SECOND,TIMESTAMP(CURDATE(),s.reminder_time),NOW()) BETWEEN 0 AND 180
 AND NOT EXISTS(SELECT 1 FROM medication_adherence a WHERE a.schedule_id=s.id AND a.due_date=CURDATE())`,
 [mailConfigured?1:0,pushReady?1:0]);
}
async function processEmail(row){
 if(Number(row.email_attempts)>=5)return;
 const [[u]]=await db.execute("SELECT email,full_name FROM users WHERE id=? AND role='patient'",[row.patient_id]);
 if(!u?.email){await db.execute("UPDATE medication_reminder_notifications SET email_status='skipped',email_error='No registered email address' WHERE id=?",[row.id]);return;}
 await db.execute("UPDATE medication_reminder_notifications SET email_status='sending',email_attempts=email_attempts+1 WHERE id=? AND email_status IN ('pending','failed')",[row.id]);
 try{
  await sendMedicationReminder({to:u.email,name:u.full_name});
  await db.execute("UPDATE medication_reminder_notifications SET email_status='sent',email_error=NULL,sent_at=COALESCE(sent_at,NOW()) WHERE id=?",[row.id]);
 }catch(e){
  const attempts=Number(row.email_attempts)+1,status=attempts>=5?'failed':'pending';
  await db.execute("UPDATE medication_reminder_notifications SET email_status=?,email_error=?,next_attempt_at=IF(?='pending',DATE_ADD(NOW(),INTERVAL 5 MINUTE),NULL) WHERE id=?",[status,String(e.message||'Email delivery failed').slice(0,490),status,row.id]);
 }
}
async function processPush(row){
 if(Number(row.push_attempts)>=5)return;
 if(!pushReady){await db.execute("UPDATE medication_reminder_notifications SET push_status='skipped',push_error='Browser push is not configured' WHERE id=?",[row.id]);return;}
 const [subs]=await db.execute("SELECT id,subscription_json FROM medication_push_subscriptions WHERE patient_id=?",[row.patient_id]);
 if(!subs.length){await db.execute("UPDATE medication_reminder_notifications SET push_status='skipped',push_error='No active browser subscription' WHERE id=?",[row.id]);return;}
 await db.execute("UPDATE medication_reminder_notifications SET push_status='sending',push_attempts=push_attempts+1 WHERE id=? AND push_status IN ('pending','failed')",[row.id]);
 let delivered=0;
 for(const sub of subs){
  try{await webpush.sendNotification(decryptPushSubscription(sub.subscription_json),JSON.stringify({title:'MediHome medication reminder',body:'You have a scheduled medication reminder. Sign in to view your schedule.',url:'/medications'}),{TTL:3600});delivered++;}
  catch(e){if(e.statusCode===404||e.statusCode===410)await db.execute('DELETE FROM medication_push_subscriptions WHERE id=?',[sub.id]);}
 }
 if(delivered){await db.execute("UPDATE medication_reminder_notifications SET push_status='sent',push_error=NULL,sent_at=COALESCE(sent_at,NOW()) WHERE id=?",[row.id]);return;}
 const attempts=Number(row.push_attempts)+1,status=attempts>=5?'failed':'pending';
 await db.execute("UPDATE medication_reminder_notifications SET push_status=?,push_error='Push delivery failed or subscriptions expired',next_attempt_at=IF(?='pending',DATE_ADD(NOW(),INTERVAL 5 MINUTE),NULL) WHERE id=?",[status,status,row.id]);
}
async function dispatch(){
 if(busy)return;busy=true;
 try{
  await enqueueDueReminders();
  await db.execute("UPDATE medication_reminder_notifications SET email_status=IF(email_status='sending' AND email_attempts<5,'pending',email_status),push_status=IF(push_status='sending' AND push_attempts<5,'pending',push_status) WHERE created_at<DATE_SUB(NOW(),INTERVAL 10 MINUTE)");
  const [rows]=await db.execute("SELECT * FROM medication_reminder_notifications WHERE ((email_status IN ('pending','failed') AND email_attempts<5) OR (push_status IN ('pending','failed') AND push_attempts<5)) AND (next_attempt_at IS NULL OR next_attempt_at<=NOW()) ORDER BY id ASC LIMIT 30");
  for(const row of rows){
   const [[recorded]]=await db.execute('SELECT id FROM medication_adherence WHERE schedule_id=? AND patient_id=? AND due_date=? LIMIT 1',[row.schedule_id,row.patient_id,row.due_date]);
   if(recorded){await db.execute("UPDATE medication_reminder_notifications SET email_status='skipped',push_status='skipped',email_error='Dose recorded before dispatch',push_error='Dose recorded before dispatch' WHERE id=?",[row.id]);continue;}
   if(row.email_status==='pending'||row.email_status==='failed')await processEmail(row);
   if(row.push_status==='pending'||row.push_status==='failed')await processPush(row);
  }
 }catch(e){console.error('[Medication notification worker]',e.message);}
 finally{busy=false;}
}
function start(){if(timer)return;dispatch();timer=setInterval(dispatch,30000);timer.unref?.();console.log('Medication reminder worker started (30-second polling).');}
function stop(){if(timer)clearInterval(timer);timer=null;}
module.exports={start,stop,dispatch,enqueueDueReminders};