require('dotenv').config();
const db=require('../config/db');
(async()=>{try{
 const columns=[
  "ALTER TABLE messages ADD COLUMN edited_at DATETIME NULL",
  "ALTER TABLE messages ADD COLUMN unsent_at DATETIME NULL"
 ];
 for(const sql of columns){try{await db.execute(sql)}catch(e){if(e.code!=='ER_DUP_FIELDNAME')throw e;}}
 await db.execute(`CREATE TABLE IF NOT EXISTS message_hidden (
  message_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  hidden_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(message_id,user_id),
  INDEX idx_message_hidden_user(user_id,hidden_at),
  CONSTRAINT fk_message_hidden_message FOREIGN KEY(message_id) REFERENCES messages(id) ON DELETE CASCADE,
  CONSTRAINT fk_message_hidden_user FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
 ) ENGINE=InnoDB`);
 console.log('Chat edit, unsend and personal-delete migration complete.');
}catch(e){console.error(e);process.exitCode=1;}finally{await db.end();}})();
