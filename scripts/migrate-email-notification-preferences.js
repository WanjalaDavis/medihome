require('dotenv').config();
const db=require('../config/db');
(async()=>{try{
 await db.execute(`CREATE TABLE IF NOT EXISTS email_notification_preferences(
  user_id BIGINT UNSIGNED PRIMARY KEY,
  transactional_email_enabled TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_email_notification_user FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
 console.log('Email notification preferences table is ready.');
 }catch(e){console.error('Email notification preference migration failed:',e.message);process.exitCode=1;}finally{await db.end();}})();