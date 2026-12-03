require('dotenv').config();
const db=require('../config/db');
(async()=>{try{
 await db.execute('SELECT reply_to_id,edited_at,unsent_at FROM messages LIMIT 0');
 await db.execute('SELECT message_id,user_id,emoji FROM message_reactions LIMIT 0');
 await db.execute('SELECT message_id,user_id FROM message_bookmarks LIMIT 0');
 await db.execute('SELECT message_id,pinned_by FROM message_pins LIMIT 0');
 await db.execute('SELECT user_id,peer_id,archived,muted FROM message_preferences LIMIT 0');
 await db.execute('SELECT m.id,m.reply_to_id,(SELECT rb.body FROM messages rb WHERE rb.id=m.reply_to_id) AS reply_body,EXISTS(SELECT 1 FROM message_pins mp WHERE mp.message_id=m.id) AS is_pinned,EXISTS(SELECT 1 FROM message_bookmarks mb WHERE mb.message_id=m.id AND mb.user_id=?) AS is_bookmarked FROM messages m WHERE ((m.sender_id=? AND m.recipient_id=?) OR (m.sender_id=? AND m.recipient_id=?)) AND NOT EXISTS(SELECT 1 FROM message_hidden h WHERE h.message_id=m.id AND h.user_id=?) LIMIT 0',[0,0,0,0,0,0]);
 console.log('PASS premium chat tables and conversation query schema');
}catch(e){console.error(e);process.exitCode=1;}finally{await db.end();}})();
