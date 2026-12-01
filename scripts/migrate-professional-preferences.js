require('dotenv').config();
const db=require('../config/db');

(async()=>{
 try{
  await db.execute(`CREATE TABLE IF NOT EXISTS professional_preferences (
   user_id BIGINT UNSIGNED PRIMARY KEY,
   county VARCHAR(100) NULL,
   town VARCHAR(120) NULL,
   service_radius_km SMALLINT UNSIGNED NOT NULL DEFAULT 15,
   accepts_home_visits TINYINT(1) NOT NULL DEFAULT 1,
   accepts_online TINYINT(1) NOT NULL DEFAULT 0,
   available_days JSON NULL,
   start_time TIME NULL,
   end_time TIME NULL,
   service_catalog JSON NULL,
   home_visit_fee DECIMAL(10,2) NULL,
   consultation_fee DECIMAL(10,2) NULL,
   languages VARCHAR(255) NULL,
   professional_bio TEXT NULL,
   updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
   CONSTRAINT fk_prof_preferences_user FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB`);
  await db.execute(`INSERT IGNORE INTO professional_preferences(user_id,available_days,service_catalog)
   SELECT user_id,JSON_ARRAY('Monday','Tuesday','Wednesday','Thursday','Friday'),JSON_ARRAY()
   FROM professional_profiles`);
  const [contextColumn]=await db.execute("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='messages' AND COLUMN_NAME='sender_context'");
  if(!contextColumn.length)await db.execute("ALTER TABLE messages ADD COLUMN sender_context ENUM('patient','professional','pharmacy','institution') NOT NULL DEFAULT 'patient' AFTER recipient_id");
  await db.execute("UPDATE messages m JOIN users u ON u.id=m.sender_id SET m.sender_context=CASE WHEN u.role='professional' THEN 'professional' WHEN u.role='pharmacy' THEN 'pharmacy' WHEN u.role='institution' THEN 'institution' ELSE 'patient' END");
  console.log('Professional availability, matching preferences and patient-workspace messaging migration complete.');
 }catch(e){console.error(e);process.exitCode=1;}
 finally{await db.end();}
})();