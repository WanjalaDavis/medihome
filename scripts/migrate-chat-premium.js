require('dotenv').config();
const db=require('../config/db');
(async()=>{try{
 const add=async(sql)=>{try{await db.execute(sql)}catch(e){if(e.code!=='ER_DUP_FIELDNAME')throw e;}};
 await add("ALTER TABLE messages ADD COLUMN reply_to_id BIGINT UNSIGNED NULL");
 await db.execute(`CREATE TABLE IF NOT EXISTS message_reactions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  message_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  emoji VARCHAR(16) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_message_reaction_user (message_id,user_id),
  INDEX idx_message_reactions_message (message_id)
 ) ENGINE=InnoDB`);
 await db.execute(`CREATE TABLE IF NOT EXISTS message_bookmarks (
  message_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(message_id,user_id),
  INDEX idx_message_bookmarks_user(user_id,created_at)
 ) ENGINE=InnoDB`);
 await db.execute(`CREATE TABLE IF NOT EXISTS message_pins (
  message_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  pinned_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
 ) ENGINE=InnoDB`);
 await db.execute(`CREATE TABLE IF NOT EXISTS message_preferences (
  user_id BIGINT UNSIGNED NOT NULL,
  peer_id BIGINT UNSIGNED NOT NULL,
  archived TINYINT(1) NOT NULL DEFAULT 0,
  muted TINYINT(1) NOT NULL DEFAULT 0,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY(user_id,peer_id),
  INDEX idx_message_preferences_user(user_id,archived,muted)
 ) ENGINE=InnoDB`);
 console.log('Premium chat migration complete.');
}catch(e){console.error(e);process.exitCode=1;}finally{await db.end();}})();
