const router=require('express').Router();
const path=require('path'),fs=require('fs'),crypto=require('crypto'),multer=require('multer');
const {requireAuth}=require('../middleware/auth');
const {verifyCsrfToken}=require('../middleware/csrf');
const db=require('../config/db');
const firebasePush=require('../services/firebase-push');
const dir=path.join(__dirname,'..','storage','chat');fs.mkdirSync(dir,{recursive:true});
const allowed={'image/jpeg':'image','image/png':'image','image/webp':'image','image/gif':'image','application/pdf':'document','application/msword':'document','application/vnd.openxmlformats-officedocument.wordprocessingml.document':'document','application/vnd.ms-excel':'document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'document','audio/webm':'audio','audio/ogg':'audio','audio/mp4':'audio','audio/mpeg':'audio'};
const upload=multer({storage:multer.diskStorage({destination:(_r,_f,cb)=>cb(null,dir),filename:(_r,f,cb)=>cb(null,crypto.randomUUID()+path.extname(f.originalname).toLowerCase().slice(0,10))}),limits:{fileSize:20*1024*1024,files:1},fileFilter:(_r,f,cb)=>allowed[f.mimetype]?cb(null,true):cb(new Error('Unsupported attachment. Use an image, PDF, Word/Excel document or voice note.'))});
const roles=['patient','professional','pharmacy','institution','courier'];
function actingRole(user){return ['professional','courier'].includes(user.role)?(user.activeRole||'patient'):user.role;}
async function providerActive(id,role){
 if(role==='professional'){const [r]=await db.execute("SELECT user_id FROM professional_profiles WHERE user_id=? AND verification_status='verified'",[id]);return r.length>0;}
 if(role==='pharmacy'){const [r]=await db.execute("SELECT owner_user_id FROM pharmacies WHERE owner_user_id=? AND approval_status='approved'",[id]);return r.length>0;}
 if(role==='institution'){const [r]=await db.execute("SELECT owner_user_id FROM institutions WHERE owner_user_id=? AND approval_status='approved'",[id]);return r.length>0;}
 return false;
}
async function pairAllowed(a,b,actingRole){
 if(!Number.isSafeInteger(Number(b))||Number(a)===Number(b))return false;
 const [[me]]=await db.execute("SELECT id,role,account_status FROM users WHERE id=? LIMIT 1",[a]);
 const [[peer]]=await db.execute("SELECT id,role,account_status FROM users WHERE id=? LIMIT 1",[b]);
 const meRole=actingRole||(me?.role);
 if(!me||!peer||me.account_status!=='active'||peer.account_status!=='active'||!roles.includes(me.role)||!roles.includes(meRole)||!roles.includes(peer.role))return false;
 if(meRole==='patient'&&me.role!=='patient'&&me.role!=='professional'&&me.role!=='courier')return false;
 if(meRole!=='patient'&&meRole!==me.role)return false;
 if(meRole!=='patient'&&!await providerActive(a,me.role))return false;
 if(peer.role!=='patient'&&!await providerActive(b,peer.role))return false;
 if(meRole!=='patient'&&peer.role!=='patient'){
  if(meRole!=='professional'||peer.role!=='professional')return false;
  const [[patientContext]]=await db.execute("SELECT id FROM messages WHERE ((sender_id=? AND recipient_id=?) OR (sender_id=? AND recipient_id=?)) AND sender_context='patient' LIMIT 1",[b,a,a,b]);
  return Boolean(patientContext);
 }
 return (meRole==='patient'&&peer.role!=='patient')||(meRole!=='patient'&&peer.role==='patient');
}
function jsonError(res,status,message){return res.status(status).json({error:message});}
function validSignature(file){
 const b=fs.readFileSync(file.path),m=file.mimetype;
 if(m==='image/jpeg')return b[0]===255&&b[1]===216&&b[2]===255;
 if(m==='image/png')return b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
 if(m==='image/webp')return b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WEBP';
 if(m==='image/gif')return ['GIF87a','GIF89a'].includes(b.subarray(0,6).toString());
 if(m==='application/pdf')return b.subarray(0,5).toString()==='%PDF-';
 if(m.startsWith('audio/'))return (m==='audio/webm'&&b.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3])))||(m==='audio/ogg'&&b.subarray(0,4).toString()==='OggS')||(m==='audio/mp4'&&b.subarray(4,8).toString()==='ftyp')||(m==='audio/mpeg'&&b[0]===0x49&&b.subarray(1,3).toString()==='D3');
 if(m.includes('wordprocessingml')||m.includes('spreadsheetml'))return b[0]===0x50&&b[1]===0x4b;
 if(m==='application/msword'||m==='application/vnd.ms-excel')return b.subarray(0,8).equals(Buffer.from([0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1]));
 return false;
}
router.get('/',requireAuth,async(req,res,next)=>{try{
 const role=actingRole(req.session.user);if(!roles.includes(role)||(role!=='patient'&&!await providerActive(req.session.user.id,req.session.user.role)))return res.status(403).render('error',{title:'Messaging unavailable',message:'Messaging is available to patients and approved healthcare providers.'});
 const [threads]=await db.execute(`SELECT u.id,u.full_name,COALESCE(ph.name,ins.name,u.full_name) AS chat_name,u.role,pp.profession,pp.specialization,m.body,m.message_type,m.created_at,m.sender_id,m.attachment_name
 FROM users u JOIN messages m ON m.id=(SELECT mm.id FROM messages mm WHERE (mm.sender_id=u.id AND mm.recipient_id=?) OR (mm.sender_id=? AND mm.recipient_id=u.id) ORDER BY mm.id DESC LIMIT 1)
 LEFT JOIN professional_profiles pp ON pp.user_id=u.id LEFT JOIN pharmacies ph ON ph.owner_user_id=u.id LEFT JOIN institutions ins ON ins.owner_user_id=u.id
 WHERE u.id<>? AND u.account_status='active' AND NOT EXISTS(SELECT 1 FROM message_preferences pref WHERE pref.user_id=? AND pref.peer_id=u.id AND pref.archived=1) AND ((?='patient' AND u.role IN ('professional','pharmacy','institution')) OR (?<>'patient' AND (u.role='patient' OR (u.role='professional' AND EXISTS(SELECT 1 FROM messages cm WHERE ((cm.sender_id=u.id AND cm.recipient_id=?) OR (cm.sender_id=? AND cm.recipient_id=u.id)) AND cm.sender_context='patient')))))
 ORDER BY m.created_at DESC LIMIT 100`,[req.session.user.id,req.session.user.id,req.session.user.id,req.session.user.id,role,role,req.session.user.id,req.session.user.id]);
 res.render('account/messages',{title:'Messages',threads});
 }catch(e){next(e);}});
router.get('/contacts',requireAuth,async(req,res,next)=>{try{
 const q=String(req.query.q||'').trim().slice(0,100);if(q.length<2)return res.json({contacts:[]});
 const role=actingRole(req.session.user);if(!roles.includes(role)||(role!=='patient'&&!await providerActive(req.session.user.id,req.session.user.role)))return jsonError(res,403,'Messaging is available to patients and approved healthcare providers.');
 let sql,params;
 if(role==='patient'){
 sql=`SELECT u.id,u.full_name,COALESCE(ph.name,ins.name,u.full_name) AS display_name,u.email,u.role,pp.profession,pp.specialization,COALESCE(ph.name,ins.name) AS organisation_name FROM users u
 LEFT JOIN professional_profiles pp ON pp.user_id=u.id LEFT JOIN pharmacies ph ON ph.owner_user_id=u.id LEFT JOIN institutions ins ON ins.owner_user_id=u.id
 WHERE u.account_status='active' AND ((u.role='professional' AND pp.verification_status='verified') OR (u.role='pharmacy' AND ph.approval_status='approved') OR (u.role='institution' AND ins.approval_status='approved'))
 AND (u.full_name LIKE ? OR u.email LIKE ? OR pp.profession LIKE ? OR pp.specialization LIKE ? OR ph.name LIKE ? OR ins.name LIKE ?)
 ORDER BY u.full_name LIMIT 25`;params=Array(6).fill('%'+q+'%');
 }else{
 sql=`SELECT id,full_name,email,role,NULL AS profession,NULL AS specialization,NULL AS organisation_name FROM users WHERE role='patient' AND account_status='active' AND (full_name LIKE ? OR email LIKE ?) ORDER BY full_name LIMIT 25`;params=Array(2).fill('%'+q+'%');
 }
 const [contacts]=await db.execute(sql,params);res.json({contacts});
 }catch(e){next(e);}});
router.get('/history/:userId',requireAuth,async(req,res,next)=>{try{
 const other=Number(req.params.userId);if(!await pairAllowed(req.session.user.id,other,actingRole(req.session.user)))return jsonError(res,403,'This chat is not available.');
 await db.execute('UPDATE messages SET read_at=COALESCE(read_at,NOW()) WHERE sender_id=? AND recipient_id=?',[other,req.session.user.id]);
 const io=req.app.get('io');if(io)io.to('user:'+other).emit('chat:read',{by:Number(req.session.user.id)});
 const [rows]=await db.execute(`SELECT m.id,m.sender_id,m.recipient_id,m.body,m.reply_to_id,(SELECT rb.body FROM messages rb WHERE rb.id=m.reply_to_id) AS reply_body,CASE WHEN m.unsent_at IS NOT NULL THEN 'unsent' ELSE m.message_type END AS message_type,m.attachment_name,m.attachment_mime,m.created_at,m.read_at,m.edited_at,m.unsent_at,EXISTS(SELECT 1 FROM message_pins mp WHERE mp.message_id=m.id) AS is_pinned,EXISTS(SELECT 1 FROM message_bookmarks mb WHERE mb.message_id=m.id AND mb.user_id=?) AS is_bookmarked FROM messages m WHERE ((m.sender_id=? AND m.recipient_id=?) OR (m.sender_id=? AND m.recipient_id=?)) AND NOT EXISTS(SELECT 1 FROM message_hidden h WHERE h.message_id=m.id AND h.user_id=?) ORDER BY m.id DESC LIMIT 100`,[req.session.user.id,req.session.user.id,other,other,req.session.user.id,req.session.user.id]);
 const ids=rows.map(m=>m.id);let reactionMap={};if(ids.length){const [rr]=await db.query('SELECT message_id,emoji,COUNT(*) AS count FROM message_reactions WHERE message_id IN ('+ids.map(()=>'?').join(',')+') GROUP BY message_id,emoji',ids);for(const x of rr)(reactionMap[x.message_id]??=[]).push({emoji:x.emoji,count:Number(x.count)});}
 res.json({messages:rows.reverse().map(m=>({...m,reactions:reactionMap[m.id]||[],body:m.unsent_at?null:m.body,message_type:m.unsent_at?'unsent':m.message_type,attachment_url:m.attachment_name&&!m.unsent_at?'/messages/files/'+m.id:null}))});
 }catch(e){next(e);}});
router.post('/send',requireAuth,upload.single('attachment'),verifyCsrfToken,async(req,res,next)=>{let file=req.file;try{
 const recipient=Number(req.body.recipient_id),body=String(req.body.body||'').trim().slice(0,5000);
 const senderContext=actingRole(req.session.user);
 if(!await pairAllowed(req.session.user.id,recipient,senderContext)){if(file)fs.unlink(file.path,()=>{});return jsonError(res,403,'You can only message patients and approved healthcare providers.');}
 if(!body&&!file)return jsonError(res,400,'Write a message or attach a file.');
 if(file&&!validSignature(file)){fs.unlink(file.path,()=>{});return jsonError(res,400,'The uploaded file content does not match its file type.');}
 const type=file?allowed[file.mimetype]:'text';
 let replyTo=Number(req.body.reply_to_id)||null;if(replyTo){const [[parent]]=await db.execute('SELECT id,sender_id,recipient_id FROM messages WHERE id=?',[replyTo]);if(!parent||![Number(parent.sender_id),Number(parent.recipient_id)].includes(Number(req.session.user.id))||![Number(parent.sender_id),Number(parent.recipient_id)].includes(recipient))replyTo=null;}
 const [result]=await db.execute('INSERT INTO messages(sender_id,recipient_id,sender_context,subject,body,message_type,attachment_path,attachment_name,attachment_mime,attachment_size,reply_to_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)',[req.session.user.id,recipient,senderContext,'Chat',body,type,file?path.basename(file.path):null,file?path.basename(file.originalname).slice(0,180):null,file?file.mimetype:null,file?file.size:null,replyTo]);
 const [[saved]]=await db.execute('SELECT id,sender_id,recipient_id,body,message_type,attachment_name,attachment_mime,created_at,read_at,reply_to_id,(SELECT body FROM messages rm WHERE rm.id=messages.reply_to_id) AS reply_body FROM messages WHERE id=?',[result.insertId]);
 const msg={...saved,attachment_url:file?'/messages/files/'+saved.id:null};
 const io=req.app.get('io');if(io)io.to('user:'+recipient).emit('chat:new-message',msg);
 firebasePush.sendToUser(recipient,{title:'New MediHome message',body:body||'You received an attachment',data:{type:'chat',peerId:req.session.user.id,messageId:result.insertId}});
 res.json({message:msg});
 }catch(e){if(file)fs.unlink(file.path,()=>{});next(e);}});
// Edit and removal actions are restricted to the authenticated conversation participant.
router.post('/:id/edit',requireAuth,verifyCsrfToken,async(req,res,next)=>{try{
 const id=Number(req.params.id),body=String(req.body.body||'').trim();
 if(!Number.isSafeInteger(id)||!body||body.length>5000)return jsonError(res,400,'Enter a message of up to 5,000 characters.');
 const [[m]]=await db.execute("SELECT id,sender_id,recipient_id,message_type,created_at,unsent_at FROM messages WHERE id=?",[id]);
 if(!m||Number(m.sender_id)!==Number(req.session.user.id)||m.message_type!=='text'||m.unsent_at)return jsonError(res,404,'Message cannot be edited.');
 if(Date.now()-new Date(m.created_at).getTime()>15*60*1000)return jsonError(res,403,'Messages can only be edited within 15 minutes.');
 await db.execute('UPDATE messages SET body=?,edited_at=NOW() WHERE id=? AND sender_id=?',[body,id,req.session.user.id]);
 const [[updated]]=await db.execute('SELECT id,sender_id,recipient_id,body,message_type,created_at,edited_at FROM messages WHERE id=?',[id]);
 const io=req.app.get('io');if(io)io.to('user:'+m.recipient_id).emit('chat:message-updated',updated);
 res.json({message:updated});
 }catch(e){next(e);}});
router.post('/:id/unsend',requireAuth,verifyCsrfToken,async(req,res,next)=>{try{
 const id=Number(req.params.id);
 const [[m]]=await db.execute('SELECT id,sender_id,recipient_id,attachment_path,created_at,unsent_at FROM messages WHERE id=?',[id]);
 if(!m||Number(m.sender_id)!==Number(req.session.user.id)||m.unsent_at)return jsonError(res,404,'Message cannot be unsent.');
 if(Date.now()-new Date(m.created_at).getTime()>15*60*1000)return jsonError(res,403,'Messages can only be unsent within 15 minutes.');
 await db.execute("UPDATE messages SET body='',message_type='text',unsent_at=NOW(),attachment_path=NULL,attachment_name=NULL,attachment_mime=NULL,attachment_size=NULL WHERE id=? AND sender_id=?",[id,req.session.user.id]);
 if(m.attachment_path){const target=path.join(dir,path.basename(m.attachment_path));fs.unlink(target,()=>{});}
 const event={id,sender_id:Number(m.sender_id),recipient_id:Number(m.recipient_id),message_type:'unsent',created_at:m.created_at,unsent_at:new Date()};
 const io=req.app.get('io');if(io)io.to('user:'+m.recipient_id).emit('chat:message-updated',event);
 res.json({message:event});
 }catch(e){next(e);}});
router.post('/:id/delete',requireAuth,verifyCsrfToken,async(req,res,next)=>{try{
 const id=Number(req.params.id);const [[m]]=await db.execute('SELECT id,sender_id,recipient_id FROM messages WHERE id=?',[id]);
 if(!m||![Number(m.sender_id),Number(m.recipient_id)].includes(Number(req.session.user.id)))return jsonError(res,404,'Message not found.');
 await db.execute('INSERT IGNORE INTO message_hidden(message_id,user_id) VALUES(?,?)',[id,req.session.user.id]);
 res.json({deleted:true,id});
 }catch(e){next(e);}});
// Premium WhatsApp-style conversation tools: search, reactions, bookmarks, pins and preferences.
router.get('/ice-config',requireAuth,(req,res)=>{const urls=String(process.env.TURN_URLS||'').split(',').map(x=>x.trim()).filter(Boolean);const secret=process.env.TURN_SHARED_SECRET;if(urls.length&&secret){const username=Math.floor(Date.now()/1000)+3600+':mh-'+req.session.user.id;const credential=crypto.createHmac('sha1',secret).update(username).digest('base64');return res.json({iceServers:[{urls:['stun:stun.l.google.com:19302','stun:stun1.l.google.com:19302']},{urls,username,credential}]});}res.json({iceServers:[{urls:'stun:stun.l.google.com:19302'},{urls:'stun:stun1.l.google.com:19302'}],turnConfigured:false});});
router.get('/search/:peerId',requireAuth,async(req,res,next)=>{try{
 const peer=Number(req.params.peerId),q=String(req.query.q||'').trim().slice(0,100);
 const role=actingRole(req.session.user);
 if(q.length<2||!await pairAllowed(req.session.user.id,peer,role))return res.json({messages:[]});
 const [messages]=await db.execute(`SELECT id,sender_id,recipient_id,body,message_type,attachment_name,created_at,edited_at FROM messages WHERE ((sender_id=? AND recipient_id=?) OR (sender_id=? AND recipient_id=?)) AND unsent_at IS NULL AND NOT EXISTS(SELECT 1 FROM message_hidden h WHERE h.message_id=messages.id AND h.user_id=?) AND body LIKE ? ORDER BY id DESC LIMIT 50`,[req.session.user.id,peer,peer,req.session.user.id,req.session.user.id,'%'+q+'%']);
 res.json({messages:messages.reverse()});
 }catch(e){next(e);}});
router.post('/:id/react',requireAuth,verifyCsrfToken,async(req,res,next)=>{try{
 const id=Number(req.params.id),emoji=String(req.body.emoji||'');
 const allowedEmoji=['👍','❤️','😂','😮','😢','🙏','👏','🎉'];
 if(!allowedEmoji.includes(emoji))return jsonError(res,400,'Choose a supported reaction.');
 const [[m]]=await db.execute('SELECT id,sender_id,recipient_id FROM messages WHERE id=? AND unsent_at IS NULL',[id]);
 if(!m||![Number(m.sender_id),Number(m.recipient_id)].includes(Number(req.session.user.id)))return jsonError(res,404,'Message not found.');
 const [[existing]]=await db.execute('SELECT emoji FROM message_reactions WHERE message_id=? AND user_id=?',[id,req.session.user.id]);
 if(existing?.emoji===emoji)await db.execute('DELETE FROM message_reactions WHERE message_id=? AND user_id=?',[id,req.session.user.id]);
 else await db.execute('INSERT INTO message_reactions(message_id,user_id,emoji) VALUES(?,?,?) ON DUPLICATE KEY UPDATE emoji=VALUES(emoji),created_at=CURRENT_TIMESTAMP',[id,req.session.user.id,emoji]);
 const [reactions]=await db.execute('SELECT emoji,COUNT(*) AS count,GROUP_CONCAT(user_id) AS user_ids FROM message_reactions WHERE message_id=? GROUP BY emoji',[id]);
 const payload={id,reactions};
 const io=req.app.get('io');if(io){io.to('user:'+m.sender_id).emit('chat:reactions-updated',payload);io.to('user:'+m.recipient_id).emit('chat:reactions-updated',payload);}
 res.json(payload);
 }catch(e){next(e);}});
router.post('/:id/bookmark',requireAuth,verifyCsrfToken,async(req,res,next)=>{try{
 const id=Number(req.params.id);const [[m]]=await db.execute('SELECT id,sender_id,recipient_id FROM messages WHERE id=?',[id]);
 if(!m||![Number(m.sender_id),Number(m.recipient_id)].includes(Number(req.session.user.id)))return jsonError(res,404,'Message not found.');
 const [[saved]]=await db.execute('SELECT message_id FROM message_bookmarks WHERE message_id=? AND user_id=?',[id,req.session.user.id]);
 if(saved)await db.execute('DELETE FROM message_bookmarks WHERE message_id=? AND user_id=?',[id,req.session.user.id]);
 else await db.execute('INSERT INTO message_bookmarks(message_id,user_id) VALUES(?,?)',[id,req.session.user.id]);
 res.json({bookmarked:!saved});
 }catch(e){next(e);}});
router.post('/:id/pin',requireAuth,verifyCsrfToken,async(req,res,next)=>{try{
 const id=Number(req.params.id);const [[m]]=await db.execute('SELECT id,sender_id,recipient_id FROM messages WHERE id=?',[id]);
 if(!m||![Number(m.sender_id),Number(m.recipient_id)].includes(Number(req.session.user.id)))return jsonError(res,404,'Message not found.');
 const [[saved]]=await db.execute('SELECT message_id FROM message_pins WHERE message_id=?',[id]);
 if(saved)await db.execute('DELETE FROM message_pins WHERE message_id=?',[id]);
 else await db.execute('INSERT INTO message_pins(message_id,pinned_by) VALUES(?,?)',[id,req.session.user.id]);
 const payload={id,pinned:!saved,sender_id:m.sender_id,recipient_id:m.recipient_id};
 const io=req.app.get('io');if(io){io.to('user:'+m.sender_id).emit('chat:pin-updated',payload);io.to('user:'+m.recipient_id).emit('chat:pin-updated',payload);}
 res.json(payload);
 }catch(e){next(e);}});
router.post('/preferences/:peerId',requireAuth,verifyCsrfToken,async(req,res,next)=>{try{
 const peer=Number(req.params.peerId),role=actingRole(req.session.user);
 if(!await pairAllowed(req.session.user.id,peer,role))return jsonError(res,403,'Conversation unavailable.');
 const field=String(req.body.field||''),value=req.body.value?1:0;
 if(!['archived','muted'].includes(field))return jsonError(res,400,'Invalid conversation setting.');
 await db.execute(`INSERT INTO message_preferences(user_id,peer_id,${field}) VALUES(?,?,?) ON DUPLICATE KEY UPDATE ${field}=VALUES(${field})`,[req.session.user.id,peer,value]);
 res.json({field,value:Boolean(value)});
 }catch(e){next(e);}});
router.get('/files/:id',requireAuth,async(req,res,next)=>{try{
 const [[m]]=await db.execute('SELECT sender_id,recipient_id,attachment_path,attachment_name,attachment_mime FROM messages WHERE id=? AND attachment_path IS NOT NULL',[req.params.id]);
 if(!m||![Number(m.sender_id),Number(m.recipient_id)].includes(Number(req.session.user.id)))return res.sendStatus(404);
 const other=Number(m.sender_id)===Number(req.session.user.id)?Number(m.recipient_id):Number(m.sender_id);if(!await pairAllowed(req.session.user.id,other,actingRole(req.session.user)))return res.sendStatus(404);
 const target=path.join(dir,path.basename(m.attachment_path));if(!fs.existsSync(target))return res.sendStatus(404);
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Content-Security-Policy',"default-src 'none'; sandbox");res.setHeader('Content-Disposition',(m.attachment_mime.startsWith('image/')||m.attachment_mime.startsWith('audio/'))?'inline; filename="'+encodeURIComponent(m.attachment_name)+'"':'attachment; filename="'+encodeURIComponent(m.attachment_name)+'"');res.type(m.attachment_mime);fs.createReadStream(target).pipe(res);
 }catch(e){next(e);}});
router.use((err,req,res,next)=>{if(err instanceof multer.MulterError)return jsonError(res,err.code==='LIMIT_FILE_SIZE'?413:400,err.code==='LIMIT_FILE_SIZE'?'Attachments must be 20 MB or smaller.':'The attachment could not be uploaded.');if(err)return jsonError(res,400,err.message||'The attachment could not be processed.');next();});
module.exports={router,pairAllowed,providerActive};
