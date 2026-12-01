const router=require('express').Router();
const path=require('path'),fs=require('fs'),crypto=require('crypto'),multer=require('multer');
const {requireAuth}=require('../middleware/auth');
const {verifyCsrfToken}=require('../middleware/csrf');
const db=require('../config/db');
const dir=path.join(__dirname,'..','storage','chat');fs.mkdirSync(dir,{recursive:true});
const allowed={'image/jpeg':'image','image/png':'image','image/webp':'image','image/gif':'image','application/pdf':'document','application/msword':'document','application/vnd.openxmlformats-officedocument.wordprocessingml.document':'document','application/vnd.ms-excel':'document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'document','audio/webm':'audio','audio/ogg':'audio','audio/mp4':'audio','audio/mpeg':'audio'};
const upload=multer({storage:multer.diskStorage({destination:(_r,_f,cb)=>cb(null,dir),filename:(_r,f,cb)=>cb(null,crypto.randomUUID()+path.extname(f.originalname).toLowerCase().slice(0,10))}),limits:{fileSize:20*1024*1024,files:1},fileFilter:(_r,f,cb)=>allowed[f.mimetype]?cb(null,true):cb(new Error('Unsupported attachment. Use an image, PDF, Word/Excel document or voice note.'))});
const roles=['patient','professional','pharmacy','institution'];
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
 if(meRole==='patient'&&me.role!=='patient'&&me.role!=='professional')return false;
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
 const role=req.session.user.role==='professional'?(req.session.user.activeRole||'patient'):req.session.user.role;if(!roles.includes(role)||(role!=='patient'&&!await providerActive(req.session.user.id,req.session.user.role)))return res.status(403).render('error',{title:'Messaging unavailable',message:'Messaging is available to patients and approved healthcare providers.'});
 const [threads]=await db.execute(`SELECT u.id,u.full_name,COALESCE(ph.name,ins.name,u.full_name) AS chat_name,u.role,pp.profession,pp.specialization,m.body,m.message_type,m.created_at,m.sender_id,m.attachment_name
 FROM users u JOIN messages m ON m.id=(SELECT mm.id FROM messages mm WHERE (mm.sender_id=u.id AND mm.recipient_id=?) OR (mm.sender_id=? AND mm.recipient_id=u.id) ORDER BY mm.id DESC LIMIT 1)
 LEFT JOIN professional_profiles pp ON pp.user_id=u.id LEFT JOIN pharmacies ph ON ph.owner_user_id=u.id LEFT JOIN institutions ins ON ins.owner_user_id=u.id
 WHERE u.id<>? AND u.account_status='active' AND ((?='patient' AND u.role IN ('professional','pharmacy','institution')) OR (?<>'patient' AND (u.role='patient' OR (u.role='professional' AND EXISTS(SELECT 1 FROM messages cm WHERE ((cm.sender_id=u.id AND cm.recipient_id=?) OR (cm.sender_id=? AND cm.recipient_id=u.id)) AND cm.sender_context='patient')))))
 ORDER BY m.created_at DESC LIMIT 100`,[req.session.user.id,req.session.user.id,req.session.user.id,role,role,req.session.user.id,req.session.user.id]);
 res.render('account/messages',{title:'Messages',threads});
 }catch(e){next(e);}});
router.get('/contacts',requireAuth,async(req,res,next)=>{try{
 const q=String(req.query.q||'').trim().slice(0,100);if(q.length<2)return res.json({contacts:[]});
 const role=req.session.user.role==='professional'?(req.session.user.activeRole||'patient'):req.session.user.role;if(!roles.includes(role)||(role!=='patient'&&!await providerActive(req.session.user.id,req.session.user.role)))return jsonError(res,403,'Messaging is available to patients and approved healthcare providers.');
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
 const other=Number(req.params.userId);if(!await pairAllowed(req.session.user.id,other,req.session.user.role==='professional'?(req.session.user.activeRole||'patient'):req.session.user.role))return jsonError(res,403,'This chat is not available.');
 await db.execute('UPDATE messages SET read_at=COALESCE(read_at,NOW()) WHERE sender_id=? AND recipient_id=?',[other,req.session.user.id]);
 const io=req.app.get('io');if(io)io.to('user:'+other).emit('chat:read',{by:Number(req.session.user.id)});
 const [rows]=await db.execute('SELECT id,sender_id,recipient_id,body,message_type,attachment_name,attachment_mime,created_at,read_at FROM messages WHERE (sender_id=? AND recipient_id=?) OR (sender_id=? AND recipient_id=?) ORDER BY id DESC LIMIT 100',[req.session.user.id,other,other,req.session.user.id]);
 res.json({messages:rows.reverse().map(m=>({...m,attachment_url:m.attachment_name?'/messages/files/'+m.id:null}))});
 }catch(e){next(e);}});
router.post('/send',requireAuth,upload.single('attachment'),verifyCsrfToken,async(req,res,next)=>{let file=req.file;try{
 const recipient=Number(req.body.recipient_id),body=String(req.body.body||'').trim().slice(0,5000);
 const actingRole=req.session.user.role==='professional'?(req.session.user.activeRole||'patient'):req.session.user.role;
 if(!await pairAllowed(req.session.user.id,recipient,actingRole)){if(file)fs.unlink(file.path,()=>{});return jsonError(res,403,'You can only message patients and approved healthcare providers.');}
 if(!body&&!file)return jsonError(res,400,'Write a message or attach a file.');
 if(file&&!validSignature(file)){fs.unlink(file.path,()=>{});return jsonError(res,400,'The uploaded file content does not match its file type.');}
 const type=file?allowed[file.mimetype]:'text';
 const [result]=await db.execute('INSERT INTO messages(sender_id,recipient_id,sender_context,subject,body,message_type,attachment_path,attachment_name,attachment_mime,attachment_size) VALUES(?,?,?,?,?,?,?,?,?,?)',[req.session.user.id,recipient,actingRole,'Chat',body,type,file?path.basename(file.path):null,file?path.basename(file.originalname).slice(0,180):null,file?file.mimetype:null,file?file.size:null]);
 const [[saved]]=await db.execute('SELECT id,sender_id,recipient_id,body,message_type,attachment_name,attachment_mime,created_at,read_at FROM messages WHERE id=?',[result.insertId]);
 const msg={...saved,attachment_url:file?'/messages/files/'+saved.id:null};
 const io=req.app.get('io');if(io)io.to('user:'+recipient).emit('chat:new-message',msg);
 res.json({message:msg});
 }catch(e){if(file)fs.unlink(file.path,()=>{});next(e);}});
router.get('/files/:id',requireAuth,async(req,res,next)=>{try{
 const [[m]]=await db.execute('SELECT sender_id,recipient_id,attachment_path,attachment_name,attachment_mime FROM messages WHERE id=? AND attachment_path IS NOT NULL',[req.params.id]);
 if(!m||![Number(m.sender_id),Number(m.recipient_id)].includes(Number(req.session.user.id)))return res.sendStatus(404);
 const other=Number(m.sender_id)===Number(req.session.user.id)?Number(m.recipient_id):Number(m.sender_id);if(!await pairAllowed(req.session.user.id,other,req.session.user.role==='professional'?(req.session.user.activeRole||'patient'):req.session.user.role))return res.sendStatus(404);
 const target=path.join(dir,path.basename(m.attachment_path));if(!fs.existsSync(target))return res.sendStatus(404);
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Content-Security-Policy',"default-src 'none'; sandbox");res.setHeader('Content-Disposition',(m.attachment_mime.startsWith('image/')||m.attachment_mime.startsWith('audio/'))?'inline; filename="'+encodeURIComponent(m.attachment_name)+'"':'attachment; filename="'+encodeURIComponent(m.attachment_name)+'"');res.type(m.attachment_mime);fs.createReadStream(target).pipe(res);
 }catch(e){next(e);}});
router.use((err,req,res,next)=>{if(err instanceof multer.MulterError)return jsonError(res,err.code==='LIMIT_FILE_SIZE'?413:400,err.code==='LIMIT_FILE_SIZE'?'Attachments must be 20 MB or smaller.':'The attachment could not be uploaded.');if(err)return jsonError(res,400,err.message||'The attachment could not be processed.');next();});
module.exports={router,pairAllowed,providerActive};
