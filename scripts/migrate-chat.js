require('dotenv').config();const db=require('../config/db');
(async()=>{try{
 const changes=[
 "ALTER TABLE messages ADD COLUMN message_type ENUM('text','image','document','audio') NOT NULL DEFAULT 'text'",
 "ALTER TABLE messages ADD COLUMN attachment_path VARCHAR(255) NULL",
 "ALTER TABLE messages ADD COLUMN attachment_name VARCHAR(180) NULL",
 "ALTER TABLE messages ADD COLUMN attachment_mime VARCHAR(120) NULL",
 "ALTER TABLE messages ADD COLUMN attachment_size BIGINT UNSIGNED NULL"
 ];
 for(const sql of changes){try{await db.execute(sql)}catch(e){if(e.code!=='ER_DUP_FIELDNAME')throw e;}}
 await db.execute("CREATE INDEX idx_messages_pair_time ON messages(sender_id,recipient_id,created_at)");
 console.log('Chat migration complete.');}catch(e){if(e.code==='ER_DUP_KEYNAME')console.log('Chat migration complete.');else{console.error(e);process.exitCode=1;}}finally{await db.end();}})();
