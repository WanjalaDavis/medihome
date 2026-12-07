const router=require('express').Router();
const crypto=require('crypto');
const bcrypt=require('bcryptjs');
const rateLimit=require('express-rate-limit');
// Mobile chat polls for new messages and presence. Give mobile API traffic its
// own generous budget; login and registration retain dedicated strict limits.
router.use(rateLimit({windowMs:15*60*1000,limit:1200,standardHeaders:'draft-7',legacyHeaders:false,skip:req=>req.path==='/auth/login'||req.path==='/auth/register'}));
const {body,validationResult}=require('express-validator');
const db=require('../config/db');
const tokens=require('../services/account-tokens');
const {notifyUser}=require('../services/notification-mail');
const firebasePush=require('../services/firebase-push');
const fs=require('fs'),path=require('path'),multer=require('multer');
const chatDir=path.join(__dirname,'..','storage','chat');fs.mkdirSync(chatDir,{recursive:true});
const chatTypes={'image/jpeg':'image','image/png':'image','image/webp':'image','image/gif':'image','application/pdf':'document','application/msword':'document','application/vnd.openxmlformats-officedocument.wordprocessingml.document':'document','audio/webm':'audio','audio/ogg':'audio','audio/mp4':'audio','audio/mpeg':'audio'};
const chatUpload=multer({storage:multer.diskStorage({destination:(_r,_f,cb)=>cb(null,chatDir),filename:(_r,f,cb)=>cb(null,require('crypto').randomUUID()+path.extname(f.originalname).toLowerCase().slice(0,10))}),limits:{fileSize:20*1024*1024,files:1},fileFilter:(_r,f,cb)=>{const ext=path.extname(f.originalname).toLowerCase();const byExtension={'.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp','.gif':'image/gif','.pdf':'application/pdf','.doc':'application/msword','.docx':'application/vnd.openxmlformats-officedocument.wordprocessingml.document','.webm':'audio/webm','.ogg':'audio/ogg','.oga':'audio/ogg','.m4a':'audio/mp4','.mp4':'audio/mp4','.mp3':'audio/mpeg'};if(!chatTypes[f.mimetype]&&['application/octet-stream','application/zip',''].includes(f.mimetype)&&byExtension[ext])f.mimetype=byExtension[ext];cb(null,Boolean(chatTypes[f.mimetype]));}});
const profileDir=path.join(__dirname,'..','storage','profile-pictures');fs.mkdirSync(profileDir,{recursive:true});
const profileUpload=multer({storage:multer.diskStorage({destination:(_r,_f,cb)=>cb(null,profileDir),filename:(_r,f,cb)=>cb(null,crypto.randomUUID()+path.extname(f.originalname).toLowerCase())}),limits:{fileSize:3*1024*1024,files:1},fileFilter:(_r,f,cb)=>{const allowed={'image/jpeg':['.jpg','.jpeg'],'image/png':['.png'],'image/webp':['.webp']};const ext=path.extname(f.originalname).toLowerCase();cb(null,Boolean(allowed[f.mimetype]?.includes(ext)));}});
const applicationDir=path.join(__dirname,'..','storage','applications');fs.mkdirSync(applicationDir,{recursive:true});
const applicationUpload=multer({storage:multer.diskStorage({destination:(_r,_f,cb)=>cb(null,applicationDir),filename:(_r,f,cb)=>cb(null,crypto.randomUUID()+path.extname(f.originalname).toLowerCase())}),limits:{fileSize:5*1024*1024,files:1},fileFilter:(_r,f,cb)=>{const allowed={'application/pdf':['.pdf'],'image/jpeg':['.jpg','.jpeg'],'image/png':['.png']};const ext=path.extname(f.originalname).toLowerCase();cb(null,Boolean(allowed[f.mimetype]?.includes(ext)));}});
const institutionDocDir=path.join(__dirname,'..','storage','institution-documents');fs.mkdirSync(institutionDocDir,{recursive:true});
const institutionUpload=multer({storage:multer.diskStorage({destination:(_r,_f,cb)=>cb(null,institutionDocDir),filename:(_r,f,cb)=>cb(null,crypto.randomUUID()+path.extname(f.originalname).toLowerCase())}),limits:{fileSize:5*1024*1024,files:1},fileFilter:(_r,f,cb)=>{const allowed={'application/pdf':['.pdf'],'image/jpeg':['.jpg','.jpeg'],'image/png':['.png']};const ext=path.extname(f.originalname).toLowerCase();cb(null,Boolean(allowed[f.mimetype]?.includes(ext)));}});
const medicalDir=path.join(__dirname,'..','storage','medical-documents');fs.mkdirSync(medicalDir,{recursive:true});
const medicalUpload=multer({storage:multer.diskStorage({destination:(_r,_f,cb)=>cb(null,medicalDir),filename:(_r,f,cb)=>cb(null,crypto.randomUUID()+path.extname(f.originalname).toLowerCase())}),limits:{fileSize:10*1024*1024,files:1},fileFilter:(_r,f,cb)=>{const allowed={'application/pdf':['.pdf'],'image/jpeg':['.jpg','.jpeg'],'image/png':['.png']};const ext=path.extname(f.originalname).toLowerCase();cb(null,Boolean(allowed[f.mimetype]?.includes(ext)));}});
function validChatFile(file){const b=fs.readFileSync(file.path),m=file.mimetype;if(m==='image/jpeg')return b[0]===255&&b[1]===216&&b[2]===255;if(m==='image/png')return b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));if(m==='image/webp')return b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WEBP';if(m==='image/gif')return ['GIF87a','GIF89a'].includes(b.subarray(0,6).toString());if(m==='application/pdf')return b.subarray(0,5).toString()==='%PDF-';if(m.startsWith('audio/'))return (m==='audio/webm'&&b.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3])))||(m==='audio/ogg'&&b.subarray(0,4).toString()==='OggS')||(m==='audio/mp4'&&b.subarray(4,8).toString()==='ftyp')||(m==='audio/mpeg'&&((b[0]===0x49&&b.subarray(1,3).toString()==='D3')||(b[0]===0xff&&(b[1]&0xe0)===0xe0)));if(m.includes('wordprocessingml'))return b[0]===0x50&&b[1]===0x4b;if(m==='application/msword')return b.subarray(0,8).equals(Buffer.from([0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1]));return false;}

function sign(payload){
 const secret=process.env.MOBILE_API_SECRET||process.env.SESSION_SECRET;
 if(!secret||secret.length<32)throw new Error('Mobile API signing secret is not configured.');
 const data=Buffer.from(JSON.stringify(payload)).toString('base64url');
 const signature=crypto.createHmac('sha256',secret).update(data).digest('base64url');
 return data+'.'+signature;
}
function verify(token){
 try{
  if(typeof token!=='string'||token.length>2048)return null;
  const [data,sig]=token.split('.');
  const secret=process.env.MOBILE_API_SECRET||process.env.SESSION_SECRET;
  if(!secret||!data||!sig)return null;
  const expected=crypto.createHmac('sha256',secret).update(data).digest();
  const received=Buffer.from(sig,'base64url');
  if(expected.length!==received.length||!crypto.timingSafeEqual(expected,received))return null;
  const payload=JSON.parse(Buffer.from(data,'base64url').toString('utf8'));
  if(!payload.sub||!payload.exp||payload.exp<Date.now()/1000)return null;
  return payload;
 }catch{return null;}
}
function safeUser(row){
 return {id:row.id,name:row.full_name,email:row.email,role:row.role,
  activeRole:row.role==='professional'?'patient':row.role,
  accountStatus:row.account_status,profilePicture:row.profile_picture||null,
  emailVerified:Boolean(row.email_verified_at)};
}
const loginLimiter=rateLimit({windowMs:15*60*1000,limit:10,standardHeaders:'draft-7',legacyHeaders:false});
const registerLimiter=rateLimit({windowMs:60*60*1000,limit:8,standardHeaders:'draft-7',legacyHeaders:false});
async function auth(req,res,next){
 const raw=(req.headers.authorization||'').replace(/^Bearer\s+/i,'');
 const payload=verify(raw);
 if(!payload)return res.status(401).json({error:'Your session has expired. Please sign in again.'});
 try{
  const [[user]]=await db.execute('SELECT id,full_name,email,role,account_status,email_verified_at,profile_picture FROM users WHERE id=? LIMIT 1',[payload.sub]);
  if(!user||user.account_status==='suspended')return res.status(401).json({error:'This account is not active.'});
  if(!user.email_verified_at)return res.status(403).json({error:'Please verify your email before using MediHome.'});
  req.mobileUser=user;next();
 }catch(e){next(e);}
}
router.post('/auth/login',loginLimiter,[
 body('email').trim().isEmail(),body('password').isString().notEmpty()
],async(req,res,next)=>{
 try{
  const errors=validationResult(req);if(!errors.isEmpty())return res.status(422).json({error:'Enter a valid email and password.'});
  const email=req.body.email.toLowerCase().trim();
  const [[user]]=await db.execute('SELECT id,full_name,email,password_hash,role,account_status,email_verified_at,profile_picture FROM users WHERE email=? LIMIT 1',[email]);
  if(!user||!(await bcrypt.compare(req.body.password,user.password_hash)))return res.status(401).json({error:'Invalid email or password.'});
  if(user.account_status==='suspended')return res.status(403).json({error:'Your account is suspended. Contact MediHome support.'});
  if(!user.email_verified_at)return res.status(403).json({error:'Please verify your email address before signing in.'});
  const token=sign({sub:user.id,exp:Math.floor(Date.now()/1000)+60*60*24*30});
  return res.json({token,user:safeUser(user)});
 }catch(e){next(e);}
});
router.post('/auth/register',registerLimiter,[
 body('fullName').trim().isLength({min:2,max:120}),
 body('email').trim().isEmail(),
 body('phone').trim().isLength({min:7,max:20}),
 body('password').isLength({min:10})
],async(req,res,next)=>{
 try{
  const errors=validationResult(req);if(!errors.isEmpty())return res.status(422).json({error:'Check your name, email, phone number and password (at least 10 characters).'});
  const [setting]=await db.execute("SELECT setting_value FROM admin_settings WHERE setting_key='new_registrations' LIMIT 1");
  if(setting[0]?.setting_value==='off')return res.status(503).json({error:'New registrations are temporarily unavailable.'});
  const email=req.body.email.toLowerCase().trim();
  const [[existing]]=await db.execute('SELECT id FROM users WHERE email=? LIMIT 1',[email]);
  if(existing)return res.status(409).json({error:'An account with this email already exists.'});
  const hash=await bcrypt.hash(req.body.password,12);
  const fullName=req.body.fullName.trim();
  const [result]=await db.execute('INSERT INTO users (full_name,email,phone,password_hash,role) VALUES (?,?,?,?,?)',[fullName,email,req.body.phone.trim(),hash,'patient']);
  try{
   await tokens.issue({id:result.insertId,full_name:fullName,email},'verify');
  }catch(mailError){
   await db.execute('DELETE FROM users WHERE id=? AND email_verified_at IS NULL',[result.insertId]);
   throw mailError;
  }
  return res.status(201).json({message:'Account created. Verify your email using the link sent to your inbox before signing in.'});
 }catch(e){next(e);}
});
const accountRecoveryLimiter=rateLimit({windowMs:15*60*1000,limit:5,standardHeaders:'draft-7',legacyHeaders:false});
router.post('/auth/resend-verification',accountRecoveryLimiter,async(req,res,next)=>{
 try{
  const email=String(req.body.email||'').trim().toLowerCase();
  if(email.length<=190){
   const [[u]]=await db.execute("SELECT id,full_name,email,email_verified_at FROM users WHERE email=? AND account_status<>'suspended' LIMIT 1",[email]);
   if(u&&!u.email_verified_at)await tokens.issue(u,'verify');
  }
  res.json({message:'If email verification is still required, a new link will be sent.'});
 }catch(e){next(e);}
});
router.post('/auth/forgot-password',accountRecoveryLimiter,async(req,res,next)=>{
 try{
  const email=String(req.body.email||'').trim().toLowerCase();
  if(email.length<=190){
   const [[u]]=await db.execute("SELECT id,full_name,email FROM users WHERE email=? AND account_status<>'suspended' LIMIT 1",[email]);
   if(u)await tokens.issue(u,'reset');
  }
  res.json({message:'If an eligible account exists for that email, password reset instructions have been sent.'});
 }catch(e){next(e);}
});
router.get('/auth/me',auth,(req,res)=>res.json({user:safeUser(req.mobileUser)}));
router.get('/medicines',auth,async(req,res,next)=>{
 try{
  const q=String(req.query.q||'').trim().slice(0,80);
  const like='%'+q+'%';
  const [rows]=await db.execute(`SELECT * FROM (
   SELECT p.id,p.name,p.description,p.active_ingredient,p.strength,p.dosage_form,p.price,p.stock_quantity,p.requires_prescription,p.image_path,ph.name supplier_name,'pharmacy' source
   FROM medicine_products p JOIN pharmacies ph ON ph.id=p.pharmacy_id
   WHERE p.status='active' AND p.stock_quantity>0 AND ph.approval_status='approved'
   UNION ALL
   SELECT p.id,p.name,p.description,p.active_ingredient,p.strength,p.dosage_form,p.price,p.stock_quantity,p.requires_prescription,p.image_path,i.name supplier_name,'facility' source
   FROM institution_medicine_products p JOIN institutions i ON i.id=p.institution_id
   WHERE p.status='active' AND p.stock_quantity>0 AND i.approval_status='approved'
  ) catalogue WHERE (?='' OR name LIKE ? OR active_ingredient LIKE ?) ORDER BY name LIMIT 60`,[q,like,like]);
  res.json({medicines:rows.map(p=>({id:p.id,name:p.name,description:p.description,ingredient:p.active_ingredient,strength:p.strength,dosageForm:p.dosage_form,price:Number(p.price),stock:p.stock_quantity,requiresPrescription:Boolean(p.requires_prescription),supplier:p.supplier_name,source:p.source,image:p.image_path?'/marketplace/medicine-image/'+p.source+'/'+p.id:null}))});
 }catch(e){next(e);}
});
router.get('/dashboard',auth,async(req,res,next)=>{
 try{
  const user=req.mobileUser;
  const role=user.role;
  let stats={},activeRole=role==='professional'?'patient':role;
  if(role==='professional'&&req.query.workspace==='professional'){
   const [[profile]]=await db.execute("SELECT verification_status FROM professional_profiles WHERE user_id=? LIMIT 1",[user.id]);
   if(!profile||profile.verification_status!=='verified')return res.status(403).json({error:'Your professional credentials must be verified before accessing this workspace.'});
   activeRole='professional';
  }
  if(role==='patient'||(role==='professional'&&activeRole==='patient')){
   const [[a]]=await db.execute('SELECT COUNT(*) total FROM appointments WHERE patient_id=?',[user.id]);
   const [[o]]=await db.execute('SELECT COUNT(*) total FROM medicine_orders WHERE patient_id=?',[user.id]);
   const [[h]]=await db.execute('SELECT COUNT(*) total FROM home_visit_requests WHERE patient_id=?',[user.id]);
   stats={appointments:a.total,orders:o.total,homeVisits:h.total};
  }else if(role==='professional'){
   const [[a]]=await db.execute('SELECT COUNT(*) total FROM appointments WHERE provider_user_id=?',[user.id]);
   const [[h]]=await db.execute('SELECT COUNT(*) total FROM home_visit_requests WHERE provider_user_id=?',[user.id]);
   stats={appointments:a.total,homeVisits:h.total};
  }else if(role==='pharmacy'){
   const [[p]]=await db.execute('SELECT id FROM pharmacies WHERE owner_user_id=? LIMIT 1',[user.id]);
   if(p){const [[products]]=await db.execute('SELECT COUNT(*) total FROM medicine_products WHERE pharmacy_id=?',[p.id]);const [[orders]]=await db.execute('SELECT COUNT(*) total FROM medicine_orders WHERE pharmacy_id=?',[p.id]);stats={products:products.total,orders:orders.total};}
  }else if(role==='institution'){
   const [[i]]=await db.execute('SELECT id FROM institutions WHERE owner_user_id=? LIMIT 1',[user.id]);
   if(i){const [[a]]=await db.execute('SELECT COUNT(*) total FROM appointments WHERE institution_id=?',[i.id]);stats={appointments:a.total};}
  }else if(role==='admin'){
   const [[u]]=await db.execute('SELECT COUNT(*) total FROM users');stats={users:u.total};
  }
  res.json({user:{...safeUser(user),activeRole},stats});
 }catch(e){next(e);}
});

// Register FCM devices for authenticated mobile accounts.
router.post('/notifications/token',auth,async(req,res,next)=>{try{await firebasePush.registerToken(req.mobileUser.id,String(req.body.token||''),String(req.body.platform||'android'));res.json({ok:true});}catch(e){if(e.message==='Invalid notification token.')return res.status(422).json({error:e.message});next(e);}});
router.post('/notifications/token/remove',auth,async(req,res,next)=>{try{await firebasePush.removeToken(req.mobileUser.id,req.body.token?String(req.body.token):null);res.json({ok:true});}catch(e){next(e);}});

// Mobile patient workflows: provider directory, appointments, home visits and messaging.
const {pairAllowed}=require('./chat');
router.get('/providers',auth,async(req,res,next)=>{try{
 const q=String(req.query.q||'').trim().slice(0,80),like='%'+q+'%';
 const [rows]=await db.execute("SELECT u.id,u.full_name,pp.profession,pp.specialization,pref.county,pref.town,pref.accepts_online,pref.accepts_home_visits FROM users u JOIN professional_profiles pp ON pp.user_id=u.id LEFT JOIN professional_preferences pref ON pref.user_id=u.id WHERE u.role='professional' AND u.account_status='active' AND pp.verification_status='verified' AND (?='' OR u.full_name LIKE ? OR pp.profession LIKE ? OR pp.specialization LIKE ?) ORDER BY u.full_name LIMIT 60",[q,like,like,like]);
 res.json({providers:rows});
}catch(e){next(e);}});
router.get('/appointments',auth,async(req,res,next)=>{try{
 const [rows]=await db.execute("SELECT a.id,a.appointment_at,a.reason,a.status,a.created_at,p.full_name AS provider_name,pp.profession,pp.specialization,i.name AS institution_name,s.name AS service_name FROM appointments a LEFT JOIN users p ON p.id=a.provider_user_id LEFT JOIN professional_profiles pp ON pp.user_id=p.id LEFT JOIN institutions i ON i.id=a.institution_id LEFT JOIN institution_services s ON s.id=a.institution_service_id WHERE a.patient_id=? ORDER BY a.appointment_at DESC LIMIT 60",[req.mobileUser.id]);
 res.json({appointments:rows});
}catch(e){next(e);}});
router.post('/appointments',auth,async(req,res,next)=>{try{
 const u=req.mobileUser,providerId=Number(req.body.providerId),at=String(req.body.appointmentAt||''),reason=String(req.body.reason||'').trim();
 if(!['patient','professional'].includes(u.role))return res.status(403).json({error:'Patient workspace access required.'});
 if(!Number.isSafeInteger(providerId)||providerId<1||providerId===Number(u.id)||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(at)||reason.length<5||reason.length>2000)return res.status(422).json({error:'Choose a professional, future date and time, and explain the reason.'});
 const [[provider]]=await db.execute("SELECT u.id FROM users u JOIN professional_profiles pp ON pp.user_id=u.id WHERE u.id=? AND u.role='professional' AND u.account_status='active' AND pp.verification_status='verified' LIMIT 1",[providerId]);
 if(!provider)return res.status(404).json({error:'That professional is not available for booking.'});
 const [result]=await db.execute("INSERT INTO appointments(patient_id,provider_user_id,appointment_at,reason,status) SELECT ?,?,?,?,'pending' WHERE STR_TO_DATE(?, '%Y-%m-%dT%H:%i')>NOW()",[u.id,providerId,at.replace('T',' '),reason,at]);
 if(!result.affectedRows)return res.status(422).json({error:'Appointment time must be in the future.'});
 await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[u.id,'appointment_requested','appointment',result.insertId,req.ip]);
 await notifyUser(providerId,{subject:'New appointment request',title:'You have a new appointment request',message:'A patient has requested an appointment for '+at.replace('T',' ')+'. Sign in to review and respond.',actionUrl:'/provider/appointments'});
 res.status(201).json({message:'Appointment request sent.',id:result.insertId});
}catch(e){next(e);}});
router.get('/home-visits',auth,async(req,res,next)=>{try{
 const [rows]=await db.execute("SELECT h.id,h.profession_needed,h.service_description,h.address,h.preferred_at,h.status,h.created_at,h.quoted_total,p.full_name AS provider_name,pp.profession FROM home_visit_requests h LEFT JOIN users p ON p.id=h.provider_user_id LEFT JOIN professional_profiles pp ON pp.user_id=h.provider_user_id WHERE h.patient_id=? ORDER BY h.created_at DESC LIMIT 50",[req.mobileUser.id]);
 const [providers]=await db.execute("SELECT u.id,u.full_name,pp.profession,pp.specialization,pref.county,pref.town,pref.home_visit_fee FROM users u JOIN professional_profiles pp ON pp.user_id=u.id LEFT JOIN professional_preferences pref ON pref.user_id=u.id WHERE u.role='professional' AND u.account_status='active' AND pp.verification_status='verified' AND COALESCE(pref.accepts_home_visits,1)=1 AND pref.home_visit_fee IS NOT NULL ORDER BY u.full_name LIMIT 100");
 res.json({requests:rows,providers});
}catch(e){next(e);}});
router.post('/home-visits',auth,async(req,res,next)=>{try{
 const u=req.mobileUser;
 if(!['patient','professional'].includes(u.role))return res.status(403).json({error:'Patient workspace access required.'});
 const profession=String(req.body.profession||'').trim(),description=String(req.body.description||'').trim(),address=String(req.body.address||'').trim(),at=String(req.body.preferredAt||''),providerId=req.body.providerId?Number(req.body.providerId):null;
 if(profession.length<2||profession.length>80||description.length<10||description.length>3000||address.length<5||address.length>255||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(at)||(providerId!==null&&(!Number.isSafeInteger(providerId)||providerId<1)))return res.status(422).json({error:'Complete the care type, description, address and future visit time.'});
 const when=new Date(at);
 if(Number.isNaN(when.getTime())||when<=new Date())return res.status(422).json({error:'Choose a future visit date and time.'});
 let chosen=null;
 if(providerId){
  const [[p]]=await db.execute("SELECT u.id,u.full_name,pp.profession,pref.home_visit_fee FROM users u JOIN professional_profiles pp ON pp.user_id=u.id LEFT JOIN professional_preferences pref ON pref.user_id=u.id WHERE u.id=? AND u.role='professional' AND u.account_status='active' AND pp.verification_status='verified' AND (LOWER(pp.profession)=LOWER(?) OR LOWER(pp.profession) LIKE CONCAT('%',LOWER(?),'%') OR ?='other healthcare professional') AND COALESCE(pref.accepts_home_visits,1)=1 AND pref.home_visit_fee IS NOT NULL",[providerId,profession,profession,profession]);
  if(!p)return res.status(404).json({error:'Selected professional is not eligible for home visits.'});
  chosen=p;
 }
 const status=chosen?'matched':'pending';
 const [result]=await db.execute("INSERT INTO home_visit_requests(patient_id,provider_user_id,profession_needed,service_description,address,preferred_at,status,assigned_at,quoted_base_fee) VALUES(?,?,?,?,?,?,?,?,?)",[u.id,chosen?.id||null,profession,description,address,when,status,chosen?new Date():null,chosen?.home_visit_fee??null]);
 await db.execute("INSERT INTO home_visit_events(visit_id,actor_user_id,event_type,event_note) VALUES(?,?,?,?)",[result.insertId,u.id,'request_created',chosen?'Patient selected a verified professional.':'Awaiting a professional match.']);
 if(chosen)await notifyUser(chosen.id,{subject:'New home visit request',title:'A patient requested a home visit',message:'A patient requested '+profession+' care at '+address+' for '+at.replace('T',' ')+'. Sign in to review and accept.',actionUrl:'/provider/home-visits'});
 res.status(201).json({message:chosen?'Home visit request sent to your selected professional.':'Home visit request submitted.',id:result.insertId});
}catch(e){next(e);}});
router.get('/messages/contacts',auth,async(req,res,next)=>{try{
 const q=String(req.query.q||'').trim().slice(0,80);if(q.length<2)return res.json({contacts:[]});
 const role=req.mobileUser.role,like='%'+q+'%';let rows;
 if(role==='patient'){
  [rows]=await db.execute("SELECT u.id,u.full_name,u.email,u.role,u.profile_picture,pp.profession,pp.specialization,COALESCE(ph.name,ins.name) organisation_name FROM users u LEFT JOIN professional_profiles pp ON pp.user_id=u.id LEFT JOIN pharmacies ph ON ph.owner_user_id=u.id LEFT JOIN institutions ins ON ins.owner_user_id=u.id WHERE u.account_status='active' AND ((u.role='professional' AND pp.verification_status='verified') OR (u.role='pharmacy' AND ph.approval_status='approved') OR (u.role='institution' AND ins.approval_status='approved')) AND (u.full_name LIKE ? OR u.email LIKE ? OR pp.profession LIKE ? OR ph.name LIKE ? OR ins.name LIKE ?) ORDER BY u.full_name LIMIT 25",[like,like,like,like,like]);
 }else{
  [rows]=await db.execute("SELECT id,full_name,email,role,profile_picture,NULL profession,NULL specialization,NULL organisation_name FROM users WHERE role='patient' AND account_status='active' AND (full_name LIKE ? OR email LIKE ?) ORDER BY full_name LIMIT 25",[like,like]);
 }
 res.json({contacts:rows});
}catch(e){next(e);}});
router.get('/messages/threads',auth,async(req,res,next)=>{try{
 const me=Number(req.mobileUser.id);
 const [partners]=await db.execute("SELECT DISTINCT CASE WHEN sender_id=? THEN recipient_id ELSE sender_id END peer_id FROM messages WHERE sender_id=? OR recipient_id=? ORDER BY peer_id DESC LIMIT 150",[me,me,me]);
 const threads=[];
 for(const entry of partners){
  const peerId=Number(entry.peer_id);
  if(!await pairAllowed(me,peerId,req.mobileUser.role))continue;
  const [[peer]]=await db.execute("SELECT u.id,u.full_name,u.email,u.role,u.profile_picture,pp.profession,pp.specialization,COALESCE(ph.name,ins.name) organisation_name FROM users u LEFT JOIN professional_profiles pp ON pp.user_id=u.id LEFT JOIN pharmacies ph ON ph.owner_user_id=u.id LEFT JOIN institutions ins ON ins.owner_user_id=u.id WHERE u.id=? AND u.account_status='active' LIMIT 1",[peerId]);
  if(!peer)continue;
  const [[last]]=await db.execute("SELECT id,body,message_type,created_at,sender_id,read_at,attachment_name FROM messages WHERE ((sender_id=? AND recipient_id=?) OR (sender_id=? AND recipient_id=?)) AND unsent_at IS NULL ORDER BY id DESC LIMIT 1",[me,peerId,peerId,me]);
  const [[unread]]=await db.execute("SELECT COUNT(*) total FROM messages WHERE sender_id=? AND recipient_id=? AND read_at IS NULL AND unsent_at IS NULL",[peerId,me]);
  threads.push({...peer,last_message:last||null,unread_count:Number(unread?.total||0)});
 }
 threads.sort((a,b)=>new Date(b.last_message?.created_at||0)-new Date(a.last_message?.created_at||0));
 res.json({threads});
}catch(e){next(e);}});
router.post('/messages/attachment',auth,chatUpload.single('attachment'),async(req,res,next)=>{const file=req.file;try{
 const me=Number(req.mobileUser.id),peer=Number(req.body.recipientId),bodyText=String(req.body.body||'').trim().slice(0,5000);
 if(!file)return res.status(422).json({error:'Choose a file to send.'});
 if(!validChatFile(file)){fs.unlink(file.path,()=>{});return res.status(422).json({error:'The attachment content does not match its file type.'});}
 if(!await pairAllowed(me,peer,req.mobileUser.role)){fs.unlink(file.path,()=>{});return res.status(403).json({error:'This conversation is not available.'});}
 const [result]=await db.execute("INSERT INTO messages(sender_id,recipient_id,sender_context,subject,body,message_type,attachment_path,attachment_name,attachment_mime,attachment_size) VALUES(?,?,?,'Chat',?,?,?,?,?,?)",[me,peer,req.mobileUser.role,bodyText,chatTypes[file.mimetype],path.basename(file.path),path.basename(file.originalname).slice(0,180),file.mimetype,file.size]);
 const [[message]]=await db.execute('SELECT id,sender_id,recipient_id,body,message_type,attachment_name,attachment_mime,created_at FROM messages WHERE id=?',[result.insertId]);
 message.attachment_url='/api/v1/messages/files/'+message.id;
 req.app.get('io')?.to('user:'+peer).emit('chat:new-message',message);
 firebasePush.sendToUser(peer,{title:'New MediHome message',body:bodyText||'You received an attachment',data:{type:'chat',peerId:me,messageId:result.insertId}});
 res.status(201).json({message});
}catch(e){if(file)fs.unlink(file.path,()=>{});next(e);}});
router.get('/messages/files/:id',auth,async(req,res,next)=>{try{
 const [[m]]=await db.execute('SELECT sender_id,recipient_id,attachment_path,attachment_name,attachment_mime FROM messages WHERE id=? AND attachment_path IS NOT NULL',[req.params.id]);
 if(!m||![Number(m.sender_id),Number(m.recipient_id)].includes(Number(req.mobileUser.id)))return res.sendStatus(404);
 const peer=Number(m.sender_id)===Number(req.mobileUser.id)?Number(m.recipient_id):Number(m.sender_id);
 if(!await pairAllowed(req.mobileUser.id,peer,req.mobileUser.role))return res.sendStatus(404);
 const target=path.join(chatDir,path.basename(m.attachment_path));if(!fs.existsSync(target))return res.sendStatus(404);
 res.setHeader('X-Content-Type-Options','nosniff');res.type(m.attachment_mime);
 if(m.attachment_mime.startsWith('image/')||m.attachment_mime.startsWith('audio/'))res.setHeader('Content-Disposition','inline');else res.download(target,m.attachment_name);
 if(m.attachment_mime.startsWith('image/')||m.attachment_mime.startsWith('audio/'))fs.createReadStream(target).pipe(res);
}catch(e){next(e);}});
router.get('/messages/ice-config',auth,(req,res)=>{const urls=String(process.env.TURN_URLS||'').split(',').map(x=>x.trim()).filter(Boolean);const secret=process.env.TURN_SHARED_SECRET;if(urls.length&&secret){const username=Math.floor(Date.now()/1000)+3600+':mh-'+req.mobileUser.id;const credential=crypto.createHmac('sha1',secret).update(username).digest('base64');return res.json({iceServers:[{urls:['stun:stun.l.google.com:19302']},{urls,username,credential}]});}res.json({iceServers:[{urls:'stun:stun.l.google.com:19302'}],turnConfigured:false});});
router.get('/messages/:peerId',auth,async(req,res,next)=>{try{
 const peer=Number(req.params.peerId),me=Number(req.mobileUser.id);
 if(!await pairAllowed(me,peer,req.mobileUser.role))return res.status(403).json({error:'This conversation is not available.'});
 const [rows]=await db.execute("SELECT m.id,m.sender_id,m.recipient_id,m.body,CASE WHEN m.unsent_at IS NOT NULL THEN 'unsent' ELSE m.message_type END message_type,m.attachment_name,m.attachment_mime,m.created_at,m.read_at,m.edited_at,m.unsent_at FROM messages m WHERE ((m.sender_id=? AND m.recipient_id=?) OR (m.sender_id=? AND m.recipient_id=?)) AND NOT EXISTS(SELECT 1 FROM message_hidden h WHERE h.message_id=m.id AND h.user_id=?) ORDER BY m.id DESC LIMIT 100",[me,peer,peer,me,me]);
 await db.execute("UPDATE messages SET read_at=COALESCE(read_at,NOW()) WHERE sender_id=? AND recipient_id=?",[peer,me]);
 const ids=rows.map(m=>m.id);let reactionMap={};if(ids.length){const [rr]=await db.query('SELECT message_id,emoji,COUNT(*) count FROM message_reactions WHERE message_id IN ('+ids.map(()=>'?').join(',')+') GROUP BY message_id,emoji',ids);for(const x of rr)(reactionMap[x.message_id]??=[]).push(x.emoji+':'+x.count);}
 res.json({messages:rows.reverse().map(m=>({...m,reactions:(reactionMap[m.id]||[]).join('|'),body:m.unsent_at?null:m.body,attachment_url:m.attachment_name&&!m.unsent_at?'/api/v1/messages/files/'+m.id:null}))});
}catch(e){next(e);}});
router.post('/messages',auth,async(req,res,next)=>{try{
 const me=Number(req.mobileUser.id),peer=Number(req.body.recipientId),bodyText=String(req.body.body||'').trim();
 if(!bodyText||bodyText.length>5000||!await pairAllowed(me,peer,req.mobileUser.role))return res.status(422).json({error:'Enter a message and choose an available contact.'});
 const [result]=await db.execute("INSERT INTO messages(sender_id,recipient_id,sender_context,subject,body,message_type) VALUES(?,?,?,'Chat',?,'text')",[me,peer,req.mobileUser.role,bodyText]);
 const [[message]]=await db.execute("SELECT id,sender_id,recipient_id,body,message_type,created_at FROM messages WHERE id=?",[result.insertId]);
 const io=req.app.get('io');if(io)io.to('user:'+peer).emit('chat:new-message',message);
 firebasePush.sendToUser(peer,{title:'New MediHome message',body:bodyText||'You received an attachment',data:{type:'chat',peerId:me,messageId:result.insertId}});
 res.status(201).json({message});
}catch(e){next(e);}});
router.post('/messages/:id/edit',auth,async(req,res,next)=>{try{
 const id=Number(req.params.id),bodyText=String(req.body.body||'').trim();
 if(!Number.isSafeInteger(id)||!bodyText||bodyText.length>5000)return res.status(422).json({error:'Enter a message up to 5,000 characters.'});
 const [[m]]=await db.execute("SELECT id,sender_id,recipient_id,message_type,created_at,unsent_at FROM messages WHERE id=?",[id]);
 if(!m||Number(m.sender_id)!==Number(req.mobileUser.id)||m.message_type!=='text'||m.unsent_at)return res.status(404).json({error:'Message cannot be edited.'});
 if(Date.now()-new Date(m.created_at).getTime()>15*60*1000)return res.status(403).json({error:'Messages can only be edited within 15 minutes.'});
 await db.execute('UPDATE messages SET body=?,edited_at=NOW() WHERE id=? AND sender_id=?',[bodyText,id,req.mobileUser.id]);
 const [[message]]=await db.execute('SELECT id,sender_id,recipient_id,body,message_type,created_at,edited_at FROM messages WHERE id=?',[id]);
 req.app.get('io')?.to('user:'+m.recipient_id).emit('chat:message-updated',message);
 res.json({message});
}catch(e){next(e);}});
router.post('/messages/:id/unsend',auth,async(req,res,next)=>{try{
 const id=Number(req.params.id);
 const [[m]]=await db.execute('SELECT id,sender_id,recipient_id,attachment_path,created_at,unsent_at FROM messages WHERE id=?',[id]);
 if(!m||Number(m.sender_id)!==Number(req.mobileUser.id)||m.unsent_at)return res.status(404).json({error:'Message cannot be unsent.'});
 if(Date.now()-new Date(m.created_at).getTime()>15*60*1000)return res.status(403).json({error:'Messages can only be unsent within 15 minutes.'});
 await db.execute("UPDATE messages SET body='',message_type='text',unsent_at=NOW(),attachment_path=NULL,attachment_name=NULL,attachment_mime=NULL,attachment_size=NULL WHERE id=?",[id]);
 if(m.attachment_path){const fs=require('fs'),path=require('path'),target=path.join(__dirname,'..','storage','chat',path.basename(m.attachment_path));fs.unlink(target,()=>{});}
 const event={id,sender_id:Number(m.sender_id),recipient_id:Number(m.recipient_id),message_type:'unsent',unsent_at:new Date()};
 req.app.get('io')?.to('user:'+m.recipient_id).emit('chat:message-updated',event);
 res.json({message:event});
}catch(e){next(e);}});
router.post('/messages/:id/delete',auth,async(req,res,next)=>{try{
 const id=Number(req.params.id);
 const [[m]]=await db.execute('SELECT id,sender_id,recipient_id FROM messages WHERE id=?',[id]);
 if(!m||![Number(m.sender_id),Number(m.recipient_id)].includes(Number(req.mobileUser.id)))return res.status(404).json({error:'Message not found.'});
 await db.execute('INSERT IGNORE INTO message_hidden(message_id,user_id) VALUES(?,?)',[id,req.mobileUser.id]);
 res.json({deleted:true,id});
}catch(e){next(e);}});
router.post('/messages/:id/react',auth,async(req,res,next)=>{try{
 const id=Number(req.params.id),emoji=String(req.body.emoji||'');
 if(!['👍','❤️','😂','😮','😢','🙏','👏','🎉'].includes(emoji))return res.status(422).json({error:'Choose a supported reaction.'});
 const [[m]]=await db.execute('SELECT id,sender_id,recipient_id FROM messages WHERE id=? AND unsent_at IS NULL',[id]);
 if(!m||![Number(m.sender_id),Number(m.recipient_id)].includes(Number(req.mobileUser.id)))return res.status(404).json({error:'Message not found.'});
 const [[existing]]=await db.execute('SELECT emoji FROM message_reactions WHERE message_id=? AND user_id=?',[id,req.mobileUser.id]);
 if(existing?.emoji===emoji)await db.execute('DELETE FROM message_reactions WHERE message_id=? AND user_id=?',[id,req.mobileUser.id]);
 else await db.execute('INSERT INTO message_reactions(message_id,user_id,emoji) VALUES(?,?,?) ON DUPLICATE KEY UPDATE emoji=VALUES(emoji),created_at=CURRENT_TIMESTAMP',[id,req.mobileUser.id,emoji]);
 const [reactions]=await db.execute('SELECT emoji,COUNT(*) count FROM message_reactions WHERE message_id=? GROUP BY emoji',[id]);
 const payload={id,reactions};
 const io=req.app.get('io');if(io){io.to('user:'+m.sender_id).emit('chat:reactions-updated',payload);io.to('user:'+m.recipient_id).emit('chat:reactions-updated',payload);}
 res.json(payload);
}catch(e){next(e);}});

// Patient medicine ordering and order history. Payment is deliberately a separate step.
router.get('/orders',auth,async(req,res,next)=>{try{
 const [rows]=await db.execute("SELECT o.id,o.total_amount,o.status,o.payment_status,o.delivery_address,o.created_at,ph.name pharmacy_name,GROUP_CONCAT(CONCAT(i.product_name,' ×',i.quantity) ORDER BY i.id SEPARATOR ', ') items FROM medicine_orders o JOIN pharmacies ph ON ph.id=o.pharmacy_id JOIN medicine_order_items i ON i.order_id=o.id WHERE o.patient_id=? GROUP BY o.id ORDER BY o.created_at DESC LIMIT 60",[req.mobileUser.id]);
 res.json({orders:rows});
}catch(e){next(e);}});
router.post('/orders',auth,async(req,res,next)=>{let conn;try{
 const u=req.mobileUser;
 if(!['patient','professional'].includes(u.role))return res.status(403).json({error:'Patient workspace access required.'});
 const productId=Number(req.body.productId),quantity=Number(req.body.quantity),address=String(req.body.deliveryAddress||'').trim(),note=String(req.body.customerNote||'').trim().slice(0,500);
 if(!Number.isSafeInteger(productId)||productId<1||!Number.isInteger(quantity)||quantity<1||quantity>10||address.length<5||address.length>255)return res.status(422).json({error:'Check the medicine, quantity and delivery address.'});
 conn=await db.getConnection();await conn.beginTransaction();
 const [rows]=await conn.execute("SELECT p.id,p.name,p.price,p.stock_quantity,p.requires_prescription,p.pharmacy_id,ph.approval_status,ph.name pharmacy_name FROM medicine_products p JOIN pharmacies ph ON ph.id=p.pharmacy_id WHERE p.id=? AND p.status='active' FOR UPDATE",[productId]);
 if(!rows.length||rows[0].approval_status!=='approved')throw new Error('This medicine is no longer available.');
 const p=rows[0];
 if(String(p.pharmacy_name||'').toUpperCase().includes('TEST ONLY'))throw new Error('This demonstration pharmacy cannot accept real orders.');
 if(p.requires_prescription)throw new Error('This medicine requires a prescription. Please use the prescription workflow.');
 if(Number(p.stock_quantity)<quantity)throw new Error('There is not enough stock for that quantity.');
 const total=Number(p.price)*quantity;
 const [order]=await conn.execute("INSERT INTO medicine_orders(patient_id,pharmacy_id,total_amount,status,delivery_address,customer_note,prescription_status) VALUES(?,?,?,'pending',?,?,'not_required')",[u.id,p.pharmacy_id,total,address,note||null]);
 await conn.execute("INSERT INTO medicine_order_items(order_id,product_id,product_name,quantity,unit_price,subtotal,requires_prescription) VALUES(?,?,?,?,?,?,0)",[order.insertId,p.id,p.name,quantity,p.price,total]);
 await conn.execute("UPDATE medicine_products SET stock_quantity=stock_quantity-? WHERE id=?",[quantity,p.id]);
 await conn.execute("INSERT INTO medicine_order_events(order_id,status,title,description,actor_user_id) VALUES(?,?,?,?,?)",[order.insertId,'pending','Order request received','Your order has been sent to the pharmacy for review.',u.id]);
 await conn.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[u.id,'medicine_order_placed','medicine_order',order.insertId,req.ip]);
 await conn.commit();
 const [[owner]]=await db.execute('SELECT owner_user_id FROM pharmacies WHERE id=?',[p.pharmacy_id]);
 if(owner?.owner_user_id)await notifyUser(owner.owner_user_id,{subject:'New medicine order',title:'A patient placed a medicine order',message:'A new order #'+order.insertId+' is waiting for pharmacy review.',actionUrl:'/pharmacy/orders'});
 res.status(201).json({message:'Order request sent to the pharmacy. Payment has not been taken.',orderId:order.insertId,total});
}catch(e){if(conn)await conn.rollback();if(e.message&&e.message.startsWith('This '))return res.status(422).json({error:e.message});if(e.message&&e.message.startsWith('There '))return res.status(422).json({error:e.message});next(e);
}finally{if(conn)conn.release();}});

// Extended patient workspace APIs. All data is scoped to the authenticated patient.
router.get('/prescriptions',auth,async(req,res,next)=>{try{
 if(!['patient','professional'].includes(req.mobileUser.role))return res.status(403).json({error:'Patient access required.'});
 const [prescriptions]=await db.execute("SELECT p.id,p.status,p.diagnosis,p.instructions,p.created_at,p.expires_at,u.full_name AS prescriber_name,pp.profession FROM clinical_prescriptions p JOIN users u ON u.id=p.provider_user_id LEFT JOIN professional_profiles pp ON pp.user_id=u.id WHERE p.patient_id=? ORDER BY p.created_at DESC LIMIT 100",[req.mobileUser.id]);
 for(const p of prescriptions){const [items]=await db.execute('SELECT id,medicine_name,strength,dosage,frequency,duration,quantity,refills,instructions FROM clinical_prescription_items WHERE prescription_id=? ORDER BY id',[p.id]);p.items=items;}
 const [referrals]=await db.execute("SELECT r.id,r.prescription_id,r.status,r.pharmacy_note,r.created_at,r.reviewed_at,r.dispensed_at,ph.name pharmacy_name FROM prescription_pharmacy_referrals r JOIN pharmacies ph ON ph.id=r.pharmacy_id JOIN clinical_prescriptions p ON p.id=r.prescription_id WHERE p.patient_id=? ORDER BY r.created_at DESC LIMIT 100",[req.mobileUser.id]);
 res.json({prescriptions,referrals});
}catch(e){next(e);}});
router.get('/records',auth,async(req,res,next)=>{try{
 if(!['patient','professional'].includes(req.mobileUser.role))return res.status(403).json({error:'Patient access required.'});
 const [records]=await db.execute('SELECT r.id,r.record_type,r.title,r.diagnosis,r.clinical_notes,r.treatment_plan,r.follow_up_at,r.created_at,u.full_name author_name FROM medical_records r JOIN users u ON u.id=r.author_user_id WHERE r.patient_id=? ORDER BY r.created_at DESC LIMIT 100',[req.mobileUser.id]);
 const [access]=await db.execute("SELECT a.provider_user_id,u.full_name,u.email,p.profession,a.granted_at,a.expires_at FROM medical_record_access a JOIN users u ON u.id=a.provider_user_id LEFT JOIN professional_profiles p ON p.user_id=u.id WHERE a.patient_id=? AND a.revoked_at IS NULL AND a.expires_at>NOW() ORDER BY a.granted_at DESC",[req.mobileUser.id]);
 const [labs]=await db.execute('SELECT l.id,l.test_name,l.clinical_indication,l.status,l.result_summary,l.created_at,l.reviewed_at,u.full_name provider_name FROM lab_requests l JOIN users u ON u.id=l.requested_by WHERE l.patient_id=? ORDER BY l.created_at DESC LIMIT 100',[req.mobileUser.id]);
 const [documents]=await db.execute('SELECT id,category,title,original_name,mime_type,file_size,created_at FROM medical_record_documents WHERE patient_id=? ORDER BY created_at DESC LIMIT 100',[req.mobileUser.id]);
 const [institutionAccess]=await db.execute("SELECT a.id,a.purpose,a.status,a.requested_at,a.expires_at,i.name institution_name,u.full_name requester_name FROM institution_patient_access a JOIN institutions i ON i.id=a.institution_id JOIN users u ON u.id=a.requested_by WHERE a.patient_id=? ORDER BY a.requested_at DESC LIMIT 100",[req.mobileUser.id]);
 res.json({records,access,labs,documents,institutionAccess});
}catch(e){next(e);}});
router.post('/records/documents',auth,(req,res,next)=>medicalUpload.single('document')(req,res,err=>{if(err)return res.status(422).json({error:err.code==='LIMIT_FILE_SIZE'?'Medical documents must be 10 MB or smaller.':'Upload a PDF, JPG or PNG document.'});next();}),async(req,res,next)=>{let saved=req.file?.path;try{
 if(!['patient','professional'].includes(req.mobileUser.role))return res.status(403).json({error:'Patient access required.'});
 const title=String(req.body.title||'').trim(),category=String(req.body.category||'other');
 if(title.length<2||title.length>180||!['lab_report','prescription','discharge_summary','referral','imaging','other'].includes(category)||!req.file)return res.status(422).json({error:'Enter a document title, choose a category and attach a file.'});
 const bytes=await fs.promises.readFile(saved),mime=req.file.mimetype;
 const valid=(mime==='application/pdf'&&bytes.subarray(0,5).toString()==='%PDF-')||(mime==='image/jpeg'&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)||(mime==='image/png'&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])));
 if(!valid){await fs.promises.unlink(saved).catch(()=>{});return res.status(422).json({error:'The selected file is not a valid PDF, JPG or PNG.'});}
 const [result]=await db.execute('INSERT INTO medical_record_documents(patient_id,uploaded_by,category,title,storage_name,original_name,mime_type,file_size) VALUES(?,?,?,?,?,?,?,?)',[req.mobileUser.id,req.mobileUser.id,category,title,path.basename(saved),path.basename(req.file.originalname).slice(0,180),mime,req.file.size]);
 await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.mobileUser.id,'medical_document_uploaded','medical_record_document',result.insertId,req.ip]);
 res.status(201).json({message:'Medical document added to your records.',id:result.insertId});
}catch(e){if(saved)await fs.promises.unlink(saved).catch(()=>{});next(e);}});
router.get('/records/documents/:id',auth,async(req,res,next)=>{try{
 if(!Number.isSafeInteger(Number(req.params.id))||Number(req.params.id)<1)return res.sendStatus(404);
 const [[doc]]=await db.execute('SELECT * FROM medical_record_documents WHERE id=? AND patient_id=?',[req.params.id,req.mobileUser.id]);
 if(!doc)return res.sendStatus(404);const file=path.join(medicalDir,path.basename(doc.storage_name));if(!fs.existsSync(file))return res.sendStatus(404);
 await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.mobileUser.id,'medical_document_viewed','medical_record_document',doc.id,req.ip]);
 res.setHeader('Content-Type',doc.mime_type);res.setHeader('Content-Disposition','attachment; filename="'+path.basename(doc.original_name).replace(/[\"\\r\\n]/g,'_')+'"');res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');res.sendFile(file,e=>{if(e)next(e);});
}catch(e){next(e);}});
router.post('/records/access',auth,async(req,res,next)=>{try{
 if(!['patient','professional'].includes(req.mobileUser.role))return res.status(403).json({error:'Patient access required.'});
 const email=String(req.body.email||'').trim().toLowerCase();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return res.status(422).json({error:'Enter a valid professional email address.'});
 const [[provider]]=await db.execute("SELECT u.id,u.full_name FROM users u JOIN professional_profiles p ON p.user_id=u.id WHERE LOWER(u.email)=? AND u.role='professional' AND u.account_status='active' AND p.verification_status='verified' LIMIT 1",[email]);
 if(!provider)return res.status(404).json({error:'No verified professional found with that email.'});
 if(Number(provider.id)===Number(req.mobileUser.id))return res.status(422).json({error:'You cannot share records with yourself.'});
 const c=await db.getConnection();try{await c.beginTransaction();await c.execute("UPDATE medical_record_access SET revoked_at=NOW() WHERE patient_id=? AND provider_user_id=? AND revoked_at IS NULL",[req.mobileUser.id,provider.id]);await c.execute("INSERT INTO medical_record_access(patient_id,provider_user_id,granted_at,expires_at) VALUES(?,?,NOW(),DATE_ADD(NOW(),INTERVAL 90 DAY))",[req.mobileUser.id,provider.id]);await c.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.mobileUser.id,'medical_records_access_granted','professional',provider.id,req.ip]);await c.commit();}catch(e){await c.rollback();throw e;}finally{c.release();}
 res.status(201).json({message:'Medical records shared with '+provider.full_name+' for 90 days.'});
}catch(e){next(e);}});
router.post('/records/access/:providerId/revoke',auth,async(req,res,next)=>{try{
 const [r]=await db.execute("UPDATE medical_record_access SET revoked_at=NOW() WHERE patient_id=? AND provider_user_id=? AND revoked_at IS NULL",[req.mobileUser.id,req.params.providerId]);
 res.json({ok:true,revoked:r.affectedRows>0});
}catch(e){next(e);}});
router.get('/medications',auth,async(req,res,next)=>{try{
 if(!['patient','professional'].includes(req.mobileUser.role))return res.status(403).json({error:'Patient access required.'});
 const [items]=await db.execute("SELECT i.id,i.medicine_name,i.strength,i.dosage,i.frequency,i.duration,i.quantity,i.refills,p.id prescription_id,p.status prescription_status,p.expires_at,u.full_name prescriber_name FROM clinical_prescription_items i JOIN clinical_prescriptions p ON p.id=i.prescription_id JOIN users u ON u.id=p.provider_user_id WHERE p.patient_id=? AND p.status='active' AND (p.expires_at IS NULL OR p.expires_at>NOW()) ORDER BY p.created_at DESC,i.id DESC",[req.mobileUser.id]);
 const [schedules]=await db.execute("SELECT s.id,s.reminder_time,s.start_date,s.end_date,s.active,i.medicine_name,i.strength,i.dosage,i.frequency FROM medication_schedules s JOIN clinical_prescription_items i ON i.id=s.prescription_item_id WHERE s.patient_id=? ORDER BY s.active DESC,s.reminder_time",[req.mobileUser.id]);
 const [today]=await db.execute("SELECT s.id schedule_id,s.reminder_time,i.medicine_name,i.strength,i.dosage,a.status adherence_status,a.note FROM medication_schedules s JOIN clinical_prescription_items i ON i.id=s.prescription_item_id JOIN clinical_prescriptions p ON p.id=i.prescription_id LEFT JOIN medication_adherence a ON a.schedule_id=s.id AND a.due_date=CURDATE() WHERE s.patient_id=? AND p.status='active' AND (p.expires_at IS NULL OR p.expires_at>NOW()) AND s.active=1 AND s.start_date<=CURDATE() AND (s.end_date IS NULL OR s.end_date>=CURDATE()) ORDER BY s.reminder_time",[req.mobileUser.id]);
 const [history]=await db.execute("SELECT a.due_date,a.status,a.note,a.recorded_at,i.medicine_name,i.strength,s.reminder_time FROM medication_adherence a JOIN medication_schedules s ON s.id=a.schedule_id JOIN clinical_prescription_items i ON i.id=s.prescription_item_id WHERE a.patient_id=? ORDER BY a.due_date DESC,a.recorded_at DESC LIMIT 60",[req.mobileUser.id]);
 const [refills]=await db.execute("SELECT r.id,r.status,r.quantity,r.created_at,r.pharmacy_note,i.medicine_name,i.strength,ph.name pharmacy_name FROM medication_refill_requests r JOIN clinical_prescription_items i ON i.id=r.prescription_item_id JOIN pharmacies ph ON ph.id=r.pharmacy_id WHERE r.patient_id=? ORDER BY r.created_at DESC LIMIT 50",[req.mobileUser.id]);
 res.json({items,schedules,today,history,refills});
}catch(e){next(e);}});
router.get('/facilities',auth,async(req,res,next)=>{try{
 const [institutions]=await db.execute("SELECT i.id,i.name,i.institution_type,i.address,i.latitude,i.longitude,u.phone,u.email FROM institutions i LEFT JOIN users u ON u.id=i.owner_user_id WHERE i.approval_status='approved' ORDER BY i.name LIMIT 200");
 const [services]=await db.execute("SELECT s.id,s.name,s.category,s.description,s.price,s.institution_id,i.name institution_name,i.address FROM institution_services s JOIN institutions i ON i.id=s.institution_id WHERE s.status='active' AND i.approval_status='approved' ORDER BY i.name,s.category,s.name LIMIT 500");
 res.json({institutions,services});
}catch(e){next(e);}});
router.post('/facilities/:id/appointments',auth,async(req,res,next)=>{try{
 const facilityId=Number(req.params.id),serviceId=Number(req.body.serviceId),at=String(req.body.appointmentAt||''),reason=String(req.body.reason||'').trim();
 if(!Number.isSafeInteger(facilityId)||facilityId<1||!Number.isSafeInteger(serviceId)||serviceId<1||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(at)||reason.length<5||reason.length>2000)return res.status(422).json({error:'Choose a service, future date and time, and briefly describe what you need.'});
 const [[service]]=await db.execute("SELECT s.id,s.name,i.owner_user_id FROM institution_services s JOIN institutions i ON i.id=s.institution_id WHERE s.id=? AND s.institution_id=? AND s.status='active' AND i.approval_status='approved'",[serviceId,facilityId]);
 if(!service)return res.status(404).json({error:'That hospital service is no longer available.'});
 const [created]=await db.execute("INSERT INTO appointments(patient_id,institution_id,institution_service_id,appointment_at,reason,status) SELECT ?,?,?,?,?, 'pending' WHERE STR_TO_DATE(?, '%Y-%m-%dT%H:%i')>NOW()",[req.mobileUser.id,facilityId,serviceId,at.replace('T',' '),reason,at]);
 if(!created.affectedRows)return res.status(422).json({error:'Choose a date and time in the future.'});
 await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.mobileUser.id,'institution_appointment_requested','appointment',created.insertId,req.ip]);
 if(service.owner_user_id)await notifyUser(service.owner_user_id,{subject:'New hospital service request',title:'A patient requested a hospital service',message:'A patient has requested '+service.name+' for '+at.replace('T',' ')+'. Review it in your institution dashboard.',actionUrl:'/institution/appointments'});
 res.status(201).json({ok:true,appointmentId:created.insertId,message:'Your service request has been sent to the hospital. It will appear in your appointments while the hospital reviews it.'});
}catch(e){next(e);}});
router.get('/settings',auth,async(req,res,next)=>{try{
 await db.execute('INSERT IGNORE INTO email_notification_preferences(user_id) VALUES(?)',[req.mobileUser.id]);
 await db.execute('INSERT IGNORE INTO medication_notification_preferences(patient_id) VALUES(?)',[req.mobileUser.id]);
 const [[email]]=await db.execute('SELECT transactional_email_enabled FROM email_notification_preferences WHERE user_id=?',[req.mobileUser.id]);
 const [[medication]]=await db.execute('SELECT email_enabled,push_enabled FROM medication_notification_preferences WHERE patient_id=?',[req.mobileUser.id]);
 res.json({emailNotifications:Boolean(email?.transactional_email_enabled),medicationEmail:Boolean(medication?.email_enabled),medicationPush:Boolean(medication?.push_enabled)});
}catch(e){next(e);}});
router.post('/settings',auth,async(req,res,next)=>{try{
 const email=req.body.emailNotifications===true?1:0,medication=req.body.medicationEmail===true?1:0;
 await db.execute('INSERT INTO email_notification_preferences(user_id,transactional_email_enabled) VALUES(?,?) ON DUPLICATE KEY UPDATE transactional_email_enabled=VALUES(transactional_email_enabled)',[req.mobileUser.id,email]);
 await db.execute('INSERT INTO medication_notification_preferences(patient_id,email_enabled) VALUES(?,?) ON DUPLICATE KEY UPDATE email_enabled=VALUES(email_enabled)',[req.mobileUser.id,medication]);
 res.json({message:'Notification preferences saved.',emailNotifications:Boolean(email),medicationEmail:Boolean(medication)});
}catch(e){next(e);}});
router.get('/profile',auth,async(req,res,next)=>{try{
 const [[user]]=await db.execute('SELECT id,full_name,email,phone,role,account_status,created_at,profile_picture FROM users WHERE id=?',[req.mobileUser.id]);
 const [[professional]]=await db.execute("SELECT verification_status,profession,specialization FROM professional_profiles WHERE user_id=? LIMIT 1",[req.mobileUser.id]);
 const [[application]]=await db.execute("SELECT id,kind,status,profession,registration_number,regulator,review_notes,created_at FROM provider_applications WHERE user_id=? AND kind='professional' ORDER BY created_at DESC LIMIT 1",[req.mobileUser.id]);
 res.json({user,professional:professional||null,application:application||null});
}catch(e){next(e);}});
router.post('/profile',auth,[body('fullName').trim().isLength({min:2,max:120}),body('phone').trim().isLength({min:7,max:25})],async(req,res,next)=>{try{
 if(!validationResult(req).isEmpty())return res.status(422).json({error:'Enter a valid name and phone number.'});
 const fullName=String(req.body.fullName).trim(),phone=String(req.body.phone).trim();
 await db.execute('UPDATE users SET full_name=?,phone=? WHERE id=?',[fullName,phone,req.mobileUser.id]);
 res.json({message:'Profile updated.',user:{...safeUser(req.mobileUser),name:fullName,phone}});
}catch(e){next(e);}});
router.post('/profile/password',auth,async(req,res,next)=>{try{
 const current=String(req.body.currentPassword||''),nextPassword=String(req.body.newPassword||'');
 if(nextPassword.length<10||nextPassword.length>128)return res.status(422).json({error:'Your new password must contain at least 10 characters.'});
 const [[row]]=await db.execute('SELECT password_hash FROM users WHERE id=?',[req.mobileUser.id]);
 if(!row||!(await bcrypt.compare(current,row.password_hash)))return res.status(403).json({error:'Your current password is incorrect.'});
 await db.execute('UPDATE users SET password_hash=? WHERE id=?',[await bcrypt.hash(nextPassword,12),req.mobileUser.id]);
 res.json({message:'Password changed successfully.'});
}catch(e){next(e);}});
router.post('/profile/photo',auth,(req,res,next)=>profileUpload.single('profile_photo')(req,res,err=>{if(err)return res.status(422).json({error:err.code==='LIMIT_FILE_SIZE'?'Profile photo must be 3 MB or smaller.':'Choose a JPG, PNG or WebP profile photo.'});next();}),async(req,res,next)=>{let saved=req.file?.path;try{
 if(!req.file)return res.status(422).json({error:'Choose a profile photo to upload.'});
 const bytes=await fs.promises.readFile(saved),mime=req.file.mimetype;
 const valid=(mime==='image/jpeg'&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)||(mime==='image/png'&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))||(mime==='image/webp'&&bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP');
 if(!valid){await fs.promises.unlink(saved).catch(()=>{});return res.status(422).json({error:'The selected file is not a valid image.'});}
 const filename=path.basename(saved),[[old]]=await db.execute('SELECT profile_picture FROM users WHERE id=?',[req.mobileUser.id]);
 await db.execute('UPDATE users SET profile_picture=? WHERE id=?',[filename,req.mobileUser.id]);
 if(old?.profile_picture&&old.profile_picture!==filename)await fs.promises.unlink(path.join(profileDir,path.basename(old.profile_picture))).catch(()=>{});
 res.json({message:'Profile photo updated.',profilePicture:filename});
}catch(e){if(saved)await fs.promises.unlink(saved).catch(()=>{});next(e);}});
router.get('/profile/photo/:filename',async(req,res,next)=>{try{
 const filename=path.basename(req.params.filename),file=path.join(profileDir,filename);
 const ext=path.extname(filename).toLowerCase();
 if(!/^[a-f0-9-]{36}$/i.test(path.basename(filename,ext))||!['.jpg','.jpeg','.png','.webp'].includes(ext)||!fs.existsSync(file))return res.sendStatus(404);
 res.setHeader('Cache-Control','public, max-age=300');res.sendFile(file);
}catch(e){next(e);}});
router.post('/applications/professional',auth,(req,res,next)=>applicationUpload.single('licence_document')(req,res,err=>{if(err)return res.status(422).json({error:err.code==='LIMIT_FILE_SIZE'?'The document must be 5 MB or smaller.':'Upload a PDF, JPG or PNG licence document.'});next();}),async(req,res,next)=>{let saved=req.file?.path,conn;try{
 const u=req.mobileUser,profession=String(req.body.profession||'').trim(),regulator=String(req.body.regulator||'').trim(),registration=String(req.body.registrationNumber||'').trim(),licence=String(req.body.licenceNumber||registration).trim(),specialization=String(req.body.specialization||'').trim(),address=String(req.body.address||'').trim();
 if(!['patient','professional'].includes(u.role))return res.status(403).json({error:'Only patient accounts can apply to become a healthcare professional.'});
 if(profession.length<2||profession.length>80||regulator.length<2||regulator.length>120||registration.length<3||registration.length>100||licence.length<3||licence.length>100||address.length<5||address.length>255||req.body.consent!=='yes'||!req.file)return res.status(422).json({error:'Complete all professional details, consent and upload your licence document.'});
 const bytes=await fs.promises.readFile(saved),mime=req.file.mimetype;
 const valid=(mime==='application/pdf'&&bytes.subarray(0,5).toString()==='%PDF-')||(mime==='image/jpeg'&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)||(mime==='image/png'&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])));
 if(!valid){await fs.promises.unlink(saved).catch(()=>{});return res.status(422).json({error:'The uploaded file is not a valid PDF, JPG or PNG document.'});}
 const [[pending]]=await db.execute("SELECT id FROM provider_applications WHERE user_id=? AND kind='professional' AND status IN ('pending','under_review') LIMIT 1",[u.id]);
 if(pending){await fs.promises.unlink(saved).catch(()=>{});return res.status(409).json({error:'You already have a professional application awaiting review.'});}
 const [[duplicate]]=await db.execute("SELECT id FROM provider_applications WHERE kind='professional' AND registration_number=? AND status<>'rejected' LIMIT 1",[registration]);
 if(duplicate){await fs.promises.unlink(saved).catch(()=>{});return res.status(409).json({error:'An application with this registration number is already on file.'});}
 conn=await db.getConnection();await conn.beginTransaction();
 await conn.execute("UPDATE users SET role='professional',account_status='active' WHERE id=? AND role IN ('patient','professional')",[u.id]);
 const [app]=await conn.execute("INSERT INTO provider_applications(user_id,kind,profession,regulator,registration_number,licence_number,specialization,address,document_path,document_original_name,status,consent_at) VALUES(?,'professional',?,?,?,?,?,?,?,?, 'pending',NOW())",[u.id,profession,regulator,registration,licence,specialization||null,address,path.basename(saved),path.basename(req.file.originalname)]);
 await conn.execute("INSERT INTO professional_profiles(user_id,profession,registration_number,regulator,specialization,licence_document,verification_status) VALUES(?,?,?,?,?,?, 'pending') ON DUPLICATE KEY UPDATE profession=VALUES(profession),registration_number=VALUES(registration_number),regulator=VALUES(regulator),specialization=VALUES(specialization),licence_document=VALUES(licence_document),verification_status='pending',verified_at=NULL",[u.id,profession,registration,regulator,specialization||null,path.basename(saved)]);
 await conn.execute("INSERT IGNORE INTO professional_preferences(user_id,available_days,service_catalog) VALUES(?,JSON_ARRAY('Monday','Tuesday','Wednesday','Thursday','Friday'),JSON_ARRAY())",[u.id]);
 await conn.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[u.id,'application_submitted','professional',app.insertId,req.ip]);
 await conn.commit();
 res.status(201).json({message:'Your professional application has been submitted. You can continue using your Patient workspace while your documents are verified.',applicationId:app.insertId,status:'pending',role:'professional',activeRole:'patient'});
}catch(e){if(conn)await conn.rollback();if(saved)await fs.promises.unlink(saved).catch(()=>{});next(e);}finally{if(conn)conn.release();}});
router.post('/workspace/switch',auth,async(req,res,next)=>{try{
 const mode=String(req.body.mode||'');if(!['patient','professional'].includes(mode))return res.status(422).json({error:'Choose a valid workspace.'});
 if(mode==='professional'){
  if(req.mobileUser.role!=='professional')return res.status(403).json({error:'This account has no professional workspace.'});
  const [[p]]=await db.execute("SELECT verification_status FROM professional_profiles WHERE user_id=? LIMIT 1",[req.mobileUser.id]);
  if(!p||p.verification_status!=='verified')return res.status(403).json({error:'Your professional credentials must be verified before you can access the Professional workspace.'});
 }
 res.json({role:req.mobileUser.role,activeRole:mode,message:mode==='patient'?'Patient workspace selected.':'Professional workspace selected.'});
}catch(e){next(e);}});
// Verified professional mobile workspace APIs. All clinical data is scoped to the signed-in provider.
async function requireVerifiedProfessional(req,res){
 if(req.mobileUser.role!=='professional') { res.status(403).json({error:'Professional account required.'}); return false; }
 const [[p]]=await db.execute("SELECT profession,specialization,verification_status FROM professional_profiles WHERE user_id=? LIMIT 1",[req.mobileUser.id]);
 if(!p||p.verification_status!=='verified'){res.status(403).json({error:'Your professional credentials must be verified before using clinical tools.'});return false;}
 req.professionalProfile=p;return true;
}
router.get('/professional/overview',auth,async(req,res,next)=>{try{
 if(!await requireVerifiedProfessional(req,res))return;
 const id=req.mobileUser.id;
 const [[prefs]]=await db.execute('SELECT * FROM professional_preferences WHERE user_id=? LIMIT 1',[id]);
 const [[appointments]]=await db.execute("SELECT COUNT(*) total FROM appointments WHERE provider_user_id=?",[id]);
 const [[pendingAppointments]]=await db.execute("SELECT COUNT(*) total FROM appointments WHERE provider_user_id=? AND status='pending'",[id]);
 const [[visits]]=await db.execute("SELECT COUNT(*) total FROM home_visit_requests WHERE provider_user_id=?",[id]);
 const [[availableVisits]]=await db.execute("SELECT COUNT(*) total FROM home_visit_requests h WHERE h.status='pending' AND h.provider_user_id IS NULL AND (LOWER(h.profession_needed)=LOWER(?) OR LOWER(?) LIKE CONCAT('%',LOWER(h.profession_needed),'%') OR h.profession_needed='Other healthcare professional')",[req.professionalProfile.profession,req.professionalProfile.profession]);
 const [[activeVisits]]=await db.execute("SELECT COUNT(*) total FROM home_visit_requests WHERE provider_user_id=? AND status IN ('accepted','in_progress')",[id]);
 const [[patients]]=await db.execute("SELECT COUNT(DISTINCT patient_id) total FROM medical_record_access WHERE provider_user_id=? AND revoked_at IS NULL AND expires_at>NOW()",[id]);
 res.json({profile:req.professionalProfile,preferences:prefs||{},stats:{appointments:appointments.total,pendingAppointments:pendingAppointments.total,homeVisits:visits.total,availableVisits:availableVisits.total,activeVisits:activeVisits.total,authorisedPatients:patients.total}});
}catch(e){next(e);}});
router.get('/professional/appointments',auth,async(req,res,next)=>{try{
 if(!await requireVerifiedProfessional(req,res))return;
 const [appointments]=await db.execute("SELECT a.id,a.appointment_at,a.reason,a.status,a.created_at,u.id patient_id,u.full_name patient_name,u.phone patient_phone FROM appointments a JOIN users u ON u.id=a.patient_id WHERE a.provider_user_id=? ORDER BY CASE WHEN a.status='pending' THEN 0 ELSE 1 END,a.appointment_at ASC LIMIT 100",[req.mobileUser.id]);
 res.json({appointments});
}catch(e){next(e);}});
router.post('/professional/appointments/:id/status',auth,async(req,res,next)=>{try{
 if(!await requireVerifiedProfessional(req,res))return;
 const id=Number(req.params.id),decision=String(req.body.decision||'');
 const transitions={confirm:{from:'pending',to:'confirmed'},decline:{from:'pending',to:'cancelled'},complete:{from:'confirmed',to:'completed'}};
 const t=transitions[decision];if(!Number.isSafeInteger(id)||id<1||!t)return res.status(422).json({error:'Choose a valid appointment action.'});
 const [[a]]=await db.execute('SELECT patient_id,appointment_at FROM appointments WHERE id=? AND provider_user_id=?',[id,req.mobileUser.id]);
 if(!a)return res.sendStatus(404);
 const [r]=await db.execute('UPDATE appointments SET status=? WHERE id=? AND provider_user_id=? AND status=?',[t.to,id,req.mobileUser.id,t.from]);
 if(!r.affectedRows)return res.status(409).json({error:'This appointment has already changed.'});
 await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.mobileUser.id,'appointment_'+decision,'appointment',id,req.ip]);
 await notifyUser(a.patient_id,{subject:'Appointment '+t.to,title:'Your appointment status changed',message:'Your appointment for '+new Date(a.appointment_at).toLocaleString('en-KE')+' is now '+t.to+'.',actionUrl:'/appointments/mine'});
 res.json({ok:true,status:t.to});
}catch(e){next(e);}});
router.get('/professional/home-visits',auth,async(req,res,next)=>{try{
 if(!await requireVerifiedProfessional(req,res))return;
 const id=req.mobileUser.id,p=req.professionalProfile;
 const [[prefs]]=await db.execute('SELECT county,town,accepts_home_visits,available_days,start_time,end_time FROM professional_preferences WHERE user_id=?',[id]);
 const [requests]=await db.execute(
  `SELECT h.id,h.provider_user_id,h.profession_needed,h.service_description,h.address,h.preferred_at,h.status,h.created_at,h.assigned_at,h.accepted_at,h.started_at,h.completed_at,h.quoted_total,u.id patient_id,u.full_name patient_name,u.phone patient_phone
   FROM home_visit_requests h JOIN users u ON u.id=h.patient_id
   WHERE h.provider_user_id=?
      OR (h.status='pending' AND h.provider_user_id IS NULL
       AND (LOWER(h.profession_needed)=LOWER(?) OR LOWER(?) LIKE CONCAT('%',LOWER(h.profession_needed),'%') OR h.profession_needed='Other healthcare professional')
       AND COALESCE(?,1)=1
       AND ((? IS NULL AND ? IS NULL) OR (? IS NOT NULL AND LOWER(h.address) LIKE CONCAT('%',LOWER(?),'%')) OR (? IS NOT NULL AND LOWER(h.address) LIKE CONCAT('%',LOWER(?),'%')))
       AND (? IS NULL OR h.preferred_at IS NULL OR (JSON_CONTAINS(?,JSON_QUOTE(DAYNAME(h.preferred_at))) AND TIME(h.preferred_at)>=COALESCE(?, '00:00:00') AND TIME(h.preferred_at)<=COALESCE(?, '23:59:59'))))
   ORDER BY CASE WHEN h.provider_user_id=? THEN 0 ELSE 1 END,h.preferred_at ASC,h.created_at DESC LIMIT 100`,
  [id,p.profession,p.profession,prefs?.accepts_home_visits??1,prefs?.county??null,prefs?.town??null,prefs?.county??null,prefs?.county??null,prefs?.town??null,prefs?.town??null,prefs?.available_days??null,prefs?.available_days??null,prefs?.start_time??null,prefs?.end_time??null,id]);
 res.json({requests,preferences:prefs||{}});
}catch(e){next(e);}});
router.post('/professional/home-visits/:id/accept',auth,async(req,res,next)=>{try{
 if(!await requireVerifiedProfessional(req,res))return;
 const id=Number(req.params.id),provider=req.mobileUser.id,p=req.professionalProfile;
 if(!Number.isSafeInteger(id)||id<1)return res.status(422).json({error:'Invalid home visit request.'});
 const [[prefs]]=await db.execute('SELECT county,town,accepts_home_visits,available_days,start_time,end_time FROM professional_preferences WHERE user_id=?',[provider]);
 if(prefs&&Number(prefs.accepts_home_visits)===0)return res.status(403).json({error:'Home visits are turned off in your availability settings.'});
 const [[visit]]=await db.execute("SELECT patient_id,address,preferred_at,status,provider_user_id FROM home_visit_requests WHERE id=? AND ((status='pending' AND provider_user_id IS NULL) OR (status='matched' AND provider_user_id=?)) AND (LOWER(profession_needed)=LOWER(?) OR LOWER(?) LIKE CONCAT('%',LOWER(profession_needed),'%') OR profession_needed='Other healthcare professional')",[id,provider,p.profession,p.profession]);
 if(!visit)return res.status(409).json({error:'This request is no longer available or does not match your profession.'});
 if(prefs&&(prefs.county||prefs.town)&&![prefs.county,prefs.town].filter(Boolean).some(area=>String(visit.address||'').toLowerCase().includes(area.toLowerCase())))return res.status(422).json({error:'This visit is outside your saved service area.'});
 if(visit.preferred_at&&prefs?.available_days){
  let days=prefs.available_days;if(typeof days==='string')days=JSON.parse(days);
  const date=new Date(visit.preferred_at),day=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][date.getDay()],time=date.toTimeString().slice(0,5);
  if(!days.includes(day)||time<String(prefs.start_time||'00:00:00').slice(0,5)||time>String(prefs.end_time||'23:59:59').slice(0,5))return res.status(422).json({error:'This visit falls outside your saved working hours.'});
 }
 const [r]=await db.execute("UPDATE home_visit_requests SET provider_user_id=?,status='accepted',assigned_at=COALESCE(assigned_at,NOW()),accepted_at=NOW() WHERE id=? AND ((status='pending' AND provider_user_id IS NULL) OR (status='matched' AND provider_user_id=?))",[provider,id,provider]);
 if(!r.affectedRows)return res.status(409).json({error:'Another professional has already accepted this request.'});
 await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[provider,'home_visit_accepted','home_visit_request',id,req.ip]);
 await notifyUser(visit.patient_id,{subject:'Professional accepted your home visit',title:'Your home visit request was accepted',message:'A verified professional has accepted your home visit request. Sign in to review the details.',actionUrl:'/home-visits'});
 res.json({ok:true,status:'accepted'});
}catch(e){next(e);}});
router.post('/professional/home-visits/:id/status',auth,async(req,res,next)=>{try{
 if(!await requireVerifiedProfessional(req,res))return;
 const id=Number(req.params.id),action=String(req.body.action||'');
 const transitions={start:{from:'accepted',to:'in_progress',column:'started_at'},complete:{from:'in_progress',to:'completed',column:'completed_at'}};
 const t=transitions[action];if(!Number.isSafeInteger(id)||id<1||!t)return res.status(422).json({error:'Choose a valid visit action.'});
 const [r]=await db.execute('UPDATE home_visit_requests SET status=?, '+t.column+'=NOW() WHERE id=? AND provider_user_id=? AND status=?',[t.to,id,req.mobileUser.id,t.from]);
 if(!r.affectedRows)return res.status(409).json({error:'This visit is no longer in the expected state.'});
 await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.mobileUser.id,'home_visit_'+t.to,'home_visit_request',id,req.ip]);
 res.json({ok:true,status:t.to});
}catch(e){next(e);}});
router.get('/professional/patients',auth,async(req,res,next)=>{try{
 if(!await requireVerifiedProfessional(req,res))return;
 const [patients]=await db.execute("SELECT u.id,u.full_name,u.email,MAX(a.granted_at) granted_at,MAX(a.expires_at) expires_at,COUNT(DISTINCT r.id) record_count FROM medical_record_access a JOIN users u ON u.id=a.patient_id LEFT JOIN medical_records r ON r.patient_id=u.id WHERE a.provider_user_id=? AND a.revoked_at IS NULL AND a.expires_at>NOW() AND u.role IN ('patient','professional') AND u.account_status='active' GROUP BY u.id,u.full_name,u.email ORDER BY MAX(a.granted_at) DESC LIMIT 100",[req.mobileUser.id]);
 res.json({patients});
}catch(e){next(e);}});
router.get('/professional/patients/:patientId/records',auth,async(req,res,next)=>{try{
 if(!await requireVerifiedProfessional(req,res))return;
 const patient=Number(req.params.patientId);if(!Number.isSafeInteger(patient)||patient<1)return res.sendStatus(404);
 const [[grant]]=await db.execute("SELECT id FROM medical_record_access WHERE patient_id=? AND provider_user_id=? AND revoked_at IS NULL AND expires_at>NOW() LIMIT 1",[patient,req.mobileUser.id]);
 if(!grant)return res.status(403).json({error:'The patient has not granted access, or their permission has expired.'});
 const [[patientInfo]]=await db.execute("SELECT id,full_name,email,phone FROM users WHERE id=? AND role IN ('patient','professional') AND account_status='active'",[patient]);
 if(!patientInfo)return res.sendStatus(404);
 const [records]=await db.execute("SELECT id,record_type,title,diagnosis,clinical_notes,treatment_plan,follow_up_at,created_at FROM medical_records WHERE patient_id=? ORDER BY created_at DESC LIMIT 100",[patient]);
 const [documents]=await db.execute("SELECT id,category,title,original_name,mime_type,file_size,created_at FROM medical_record_documents WHERE patient_id=? ORDER BY created_at DESC LIMIT 100",[patient]);
 await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.mobileUser.id,'medical_records_viewed','patient',patient,req.ip]);
 res.json({patient:patientInfo,records,documents});
}catch(e){next(e);}});
router.post('/professional/patients/:patientId/records',auth,async(req,res,next)=>{try{
 if(!await requireVerifiedProfessional(req,res))return;
 const patient=Number(req.params.patientId),type=String(req.body.recordType||'consultation'),title=String(req.body.title||'').trim(),diagnosis=String(req.body.diagnosis||'').trim(),notes=String(req.body.notes||'').trim(),plan=String(req.body.treatmentPlan||'').trim();
 if(!Number.isSafeInteger(patient)||patient<1||!['consultation','diagnosis','lab_result','progress_note','discharge_summary','other'].includes(type)||title.length<3||title.length>180||notes.length<10||notes.length>10000||diagnosis.length>4000||plan.length>6000)return res.status(422).json({error:'Complete the clinical report fields correctly.'});
 const [[grant]]=await db.execute("SELECT granted_at FROM medical_record_access WHERE patient_id=? AND provider_user_id=? AND revoked_at IS NULL AND expires_at>NOW() ORDER BY id DESC LIMIT 1",[patient,req.mobileUser.id]);
 if(!grant)return res.status(403).json({error:'Active patient consent is required before creating a clinical report.'});
 const [r]=await db.execute("INSERT INTO medical_records(patient_id,author_user_id,record_type,title,diagnosis,clinical_notes,treatment_plan,consent_recorded_at) VALUES(?,?,?,?,?,?,?,?)",[patient,req.mobileUser.id,type,title,diagnosis||null,notes,plan||null,grant.granted_at]);
 await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.mobileUser.id,'medical_record_created','medical_record',r.insertId,req.ip]);
 await notifyUser(patient,{subject:'New medical report available',title:'Your clinician added a medical report',message:'A new clinical report titled "'+title+'" has been added to your medical record.',actionUrl:'/medical-records'});
 res.status(201).json({ok:true,id:r.insertId});
}catch(e){next(e);}});
router.get('/professional/patients/:patientId/documents/:documentId',auth,async(req,res,next)=>{try{
 if(!await requireVerifiedProfessional(req,res))return;
 const patient=Number(req.params.patientId),documentId=Number(req.params.documentId);
 if(!Number.isSafeInteger(patient)||!Number.isSafeInteger(documentId))return res.sendStatus(404);
 const [[grant]]=await db.execute("SELECT id FROM medical_record_access WHERE patient_id=? AND provider_user_id=? AND revoked_at IS NULL AND expires_at>NOW() LIMIT 1",[patient,req.mobileUser.id]);
 if(!grant)return res.status(403).json({error:'Active patient consent is required.'});
 const [[doc]]=await db.execute('SELECT * FROM medical_record_documents WHERE id=? AND patient_id=?',[documentId,patient]);
 if(!doc)return res.sendStatus(404);
 const file=path.join(medicalDir,path.basename(doc.storage_name));if(!fs.existsSync(file))return res.sendStatus(404);
 await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.mobileUser.id,'medical_document_viewed','medical_record_document',doc.id,req.ip]);
 res.setHeader('Content-Type',doc.mime_type);res.setHeader('Content-Disposition','attachment; filename="'+path.basename(doc.original_name).replace(/["\\r\\n]/g,'_')+'"');res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');res.sendFile(file,e=>{if(e)next(e);});
}catch(e){next(e);}});
router.get('/professional/institutions',auth,async(req,res,next)=>{try{
 if(!await requireVerifiedProfessional(req,res))return;
 const [institutions]=await db.execute(`SELECT i.id,i.name,i.institution_type,i.address,i.registration_number,m.status AS membership_status,m.id AS membership_id,m.review_note
 FROM institutions i LEFT JOIN institution_memberships m ON m.institution_id=i.id AND m.professional_user_id=?
 WHERE i.approval_status='approved' ORDER BY i.name LIMIT 200`,[req.mobileUser.id]);
 res.json({institutions});
}catch(e){next(e);}});
router.post('/professional/institutions/:id/respond',auth,async(req,res,next)=>{try{
 if(!await requireVerifiedProfessional(req,res))return;
 const id=Number(req.params.id),decision=String(req.body.decision||'');
 if(!Number.isSafeInteger(id)||!['accept','decline'].includes(decision))return res.status(422).json({error:'Invalid institution invitation.'});
 const [r]=await db.execute("UPDATE institution_memberships SET status=?,reviewed_by=?,reviewed_at=NOW(),review_note=? WHERE institution_id=? AND professional_user_id=? AND status='invited'",[decision==='accept'?'approved':'rejected',req.mobileUser.id,decision==='accept'?'Invitation accepted by professional.':'Invitation declined by professional.',id,req.mobileUser.id]);
 if(!r.affectedRows)return res.status(404).json({error:'No pending invitation was found.'});
 res.json({ok:true,status:decision==='accept'?'approved':'rejected'});
}catch(e){next(e);}});
router.post('/professional/institutions/:id/apply',auth,institutionUpload.single('credential_document'),async(req,res,next)=>{try{
 if(!await requireVerifiedProfessional(req,res)){if(req.file)fs.unlink(req.file.path,()=>{});return;}
 const id=Number(req.params.id),registration=String(req.body.registrationNumber||'').trim(),regulator=String(req.body.regulator||'').trim();
 if(!Number.isSafeInteger(id)||registration.length<3||registration.length>100||regulator.length<2||regulator.length>120||!req.file){if(req.file)fs.unlink(req.file.path,()=>{});return res.status(422).json({error:'Enter your registration number and regulator, and attach a PDF, JPG or PNG supporting document.'});}
 const [[facility]]=await db.execute("SELECT id FROM institutions WHERE id=? AND approval_status='approved'",[id]);
 if(!facility){fs.unlink(req.file.path,()=>{});return res.status(404).json({error:'Approved institution not found.'});}
 const profile=req.professionalProfile;
 await db.execute(`INSERT INTO institution_memberships(institution_id,professional_user_id,profession_snapshot,specialization_snapshot,regulator,registration_number,supporting_document,status)
 VALUES(?,?,?,?,?,?,?,'pending') ON DUPLICATE KEY UPDATE profession_snapshot=VALUES(profession_snapshot),specialization_snapshot=VALUES(specialization_snapshot),regulator=VALUES(regulator),registration_number=VALUES(registration_number),supporting_document=VALUES(supporting_document),status=IF(status IN ('rejected','suspended'),'pending',status),reviewed_by=NULL,reviewed_at=NULL,review_note=NULL`,
 [id,req.mobileUser.id,profile.profession,profile.specialization,regulator,registration,path.basename(req.file.path)]);
 res.status(201).json({ok:true,message:'Application submitted. The institution administrator reviews membership applications.'});
}catch(e){if(req.file)fs.unlink(req.file.path,()=>{});next(e);}});
router.get('/professional/subscription',auth,async(req,res,next)=>{try{
 if(!await requireVerifiedProfessional(req,res))return;
 await db.execute("INSERT IGNORE INTO professional_subscriptions(user_id,plan_id,status) SELECT ?,id,'active' FROM professional_plans WHERE code='basic'",[req.mobileUser.id]);
 await db.execute("UPDATE professional_subscriptions s JOIN professional_plans p ON p.id=s.plan_id SET s.plan_id=(SELECT id FROM professional_plans WHERE code='basic'),s.status='active',s.started_at=NOW(),s.ends_at=NULL WHERE s.user_id=? AND s.ends_at IS NOT NULL AND s.ends_at<=NOW()",[req.mobileUser.id]);
 const [[subscription]]=await db.execute("SELECT s.*,p.code,p.name,p.description,p.monthly_price,p.currency,p.features FROM professional_subscriptions s JOIN professional_plans p ON p.id=s.plan_id WHERE s.user_id=?",[req.mobileUser.id]);
 const [plans]=await db.execute("SELECT id,code,name,description,monthly_price,currency,features FROM professional_plans WHERE is_active=1 ORDER BY FIELD(code,'basic','advanced','premium')");
 const [requests]=await db.execute("SELECT r.id,r.status,r.created_at,p.name plan_name FROM professional_upgrade_requests r JOIN professional_plans p ON p.id=r.requested_plan_id WHERE r.user_id=? ORDER BY r.created_at DESC LIMIT 10",[req.mobileUser.id]);
 const [payments]=await db.execute("SELECT pay.id,p.name plan_name,pay.amount,pay.status,pay.mpesa_receipt_number,pay.created_at FROM mpesa_subscription_payments pay JOIN professional_plans p ON p.id=pay.plan_id WHERE pay.user_id=? AND pay.status='paid' ORDER BY pay.created_at DESC LIMIT 10",[req.mobileUser.id]);
 res.json({subscription,plans,requests,paymentHistory:payments,mpesaEnabled:String(process.env.MPESA_ENABLED||'false').toLowerCase()==='true'});
}catch(e){next(e);}});
router.post('/professional/subscription/checkout',auth,async(req,res,next)=>{let paymentId;try{
 if(!await requireVerifiedProfessional(req,res))return;
 if(String(process.env.MPESA_ENABLED||'false').toLowerCase()!=='true')return res.status(503).json({error:'M-Pesa checkout is not enabled yet. The administrator must configure Daraja credentials and the public HTTPS callback.'});
 const code=String(req.body.planCode||'');
 if(!['advanced','premium'].includes(code))return res.status(422).json({error:'Choose a valid paid plan.'});
 const mpesa=require('../services/mpesa'),phone=mpesa.normalizeKenyanPhone(req.body.phoneNumber);
 const [[plan]]=await db.execute("SELECT id,name,monthly_price FROM professional_plans WHERE code=? AND is_active=1",[code]);
 if(!plan||plan.monthly_price===null)return res.status(422).json({error:'This plan has no configured monthly price yet.'});
 const amount=Number(plan.monthly_price);
 if(!Number.isSafeInteger(amount)||amount<1||amount>150000)return res.status(422).json({error:'Plan price must be a whole KES amount between 1 and 150,000.'});
 await db.execute("INSERT IGNORE INTO professional_subscriptions(user_id,plan_id,status) SELECT ?,id,'active' FROM professional_plans WHERE code='basic'",[req.mobileUser.id]);
 const [[current]]=await db.execute("SELECT p.code FROM professional_subscriptions s JOIN professional_plans p ON p.id=s.plan_id WHERE s.user_id=?",[req.mobileUser.id]);
 if(current?.code===code)return res.status(409).json({error:'This plan is already active.'});
 const [[active]]=await db.execute("SELECT id FROM mpesa_subscription_payments WHERE user_id=? AND status IN ('initiating','pending') ORDER BY id DESC LIMIT 1",[req.mobileUser.id]);
 if(active)return res.status(409).json({error:'You already have a payment prompt in progress. Complete it or wait for it to expire.'});
 const reference='MHS'+req.mobileUser.id+'-'+crypto.randomBytes(4).toString('hex').toUpperCase();
 const [created]=await db.execute("INSERT INTO mpesa_subscription_payments(user_id,plan_id,amount,phone_number,account_reference,status) VALUES(?,?,?,?,?,'initiating')",[req.mobileUser.id,plan.id,amount,phone,reference]);paymentId=created.insertId;
 const config=mpesa.config();
 if(config.env==='production'&&process.env.NODE_ENV!=='production')throw new Error('Production M-Pesa payments require MediHome production mode.');
 const response=await mpesa.stkPush({phone,amount,accountReference:reference,description:'MediHome '+plan.name+' plan'});
 if(String(response.ResponseCode)!=='0'||!response.CheckoutRequestID)throw new Error(response.ResponseDescription||response.errorMessage||'Safaricom did not accept the payment request.');
 await db.execute("UPDATE mpesa_subscription_payments SET status='pending',merchant_request_id=?,checkout_request_id=?,result_description=? WHERE id=? AND status='initiating'",[response.MerchantRequestID||null,response.CheckoutRequestID,String(response.CustomerMessage||response.ResponseDescription||'STK Push sent').slice(0,500),paymentId]);
 await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.mobileUser.id,'mpesa_subscription_stk_push_initiated','professional_subscription_payment',paymentId,req.ip]);
 res.status(202).json({ok:true,paymentId,message:'M-Pesa prompt sent. Enter your PIN. Your plan activates automatically only after Safaricom confirms payment.'});
}catch(e){if(paymentId)await db.execute("UPDATE mpesa_subscription_payments SET status='failed',result_description=? WHERE id=? AND status='initiating'",[String(e.message||'STK Push failed').slice(0,500),paymentId]).catch(()=>{});res.status(400).json({error:e.message||'Unable to start subscription payment.'});}});
router.post('/professional/subscription/request',auth,async(req,res,next)=>{try{
 if(!await requireVerifiedProfessional(req,res))return;
 const code=String(req.body.planCode||'');
 if(!['advanced','premium'].includes(code))return res.status(422).json({error:'Choose a valid professional plan.'});
 await db.execute("INSERT IGNORE INTO professional_subscriptions(user_id,plan_id,status) SELECT ?,id,'active' FROM professional_plans WHERE code='basic'",[req.mobileUser.id]);
 const [[current]]=await db.execute("SELECT s.plan_id,p.code FROM professional_subscriptions s JOIN professional_plans p ON p.id=s.plan_id WHERE s.user_id=?",[req.mobileUser.id]);
 const [[target]]=await db.execute("SELECT id,name,monthly_price FROM professional_plans WHERE code=? AND is_active=1",[code]);
 if(!target)return res.status(404).json({error:'That plan is currently unavailable.'});
 if(current.code===code)return res.status(409).json({error:'You already have this plan active.'});
 const [[existing]]=await db.execute("SELECT id FROM professional_upgrade_requests WHERE user_id=? AND requested_plan_id=? AND status IN ('pending','contacted') LIMIT 1",[req.mobileUser.id,target.id]);
 if(existing)return res.status(409).json({error:'You already have an open request for this plan.'});
 const [created]=await db.execute("INSERT INTO professional_upgrade_requests(user_id,current_plan_id,requested_plan_id,status) VALUES(?,?,?,'pending')",[req.mobileUser.id,current.plan_id,target.id]);
 await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.mobileUser.id,'professional_subscription_upgrade_requested','professional_subscription',req.mobileUser.id,req.ip]);
 res.status(201).json({ok:true,id:created.insertId,message:'Your upgrade request has been recorded. Your current plan remains active.'});
}catch(e){next(e);}});
router.get('/professional/settings',auth,async(req,res,next)=>{try{
 if(!await requireVerifiedProfessional(req,res))return;
 const [[prefs]]=await db.execute('SELECT * FROM professional_preferences WHERE user_id=? LIMIT 1',[req.mobileUser.id]);
 res.json({profile:req.professionalProfile,preferences:prefs||{}});
}catch(e){next(e);}});
router.post('/professional/settings',auth,async(req,res,next)=>{try{
 if(!await requireVerifiedProfessional(req,res))return;
 const county=String(req.body.county||'').trim().slice(0,100)||null,town=String(req.body.town||'').trim().slice(0,120)||null;
 const radius=Number(req.body.serviceRadiusKm||15),start=String(req.body.startTime||'08:00'),end=String(req.body.endTime||'17:00');
 const allowed=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'],days=Array.isArray(req.body.availableDays)?req.body.availableDays.filter(x=>allowed.includes(x)):[];
 const services=Array.isArray(req.body.services)?req.body.services.map(x=>String(x).trim()).filter(Boolean).slice(0,3):[];
 const homeFee=req.body.homeVisitFee===''||req.body.homeVisitFee==null?null:Number(req.body.homeVisitFee),consultFee=req.body.consultationFee===''||req.body.consultationFee==null?null:Number(req.body.consultationFee);
 if(!Number.isInteger(radius)||radius<1||radius>200||!days.length||!/^([0-9]{2}):([0-9]{2})$/.test(start)||!/^([0-9]{2}):([0-9]{2})$/.test(end)||start>=end||[homeFee,consultFee].some(v=>v!==null&&(!Number.isFinite(v)||v<0||v>100000)))return res.status(422).json({error:'Check your service radius, working days, working hours and fees.'});
 const languages=String(req.body.languages||'').trim().slice(0,255)||null,bio=String(req.body.bio||'').trim().slice(0,1500)||null;
 await db.execute("INSERT INTO professional_preferences(user_id,county,town,service_radius_km,accepts_home_visits,accepts_online,available_days,start_time,end_time,service_catalog,home_visit_fee,consultation_fee,languages,professional_bio) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE county=VALUES(county),town=VALUES(town),service_radius_km=VALUES(service_radius_km),accepts_home_visits=VALUES(accepts_home_visits),accepts_online=VALUES(accepts_online),available_days=VALUES(available_days),start_time=VALUES(start_time),end_time=VALUES(end_time),service_catalog=VALUES(service_catalog),home_visit_fee=VALUES(home_visit_fee),consultation_fee=VALUES(consultation_fee),languages=VALUES(languages),professional_bio=VALUES(professional_bio)",[req.mobileUser.id,county,town,radius,req.body.acceptsHomeVisits?1:0,req.body.acceptsOnline?1:0,JSON.stringify(days),start,end,JSON.stringify(services),homeFee,consultFee,languages,bio]);
 res.json({ok:true,message:'Availability and professional services saved.'});
}catch(e){next(e);}});
router.post('/professional/patients/:patientId/prescriptions',auth,async(req,res,next)=>{try{
 if(!await requireVerifiedProfessional(req,res))return;
 const patient=Number(req.params.patientId),medicine=String(req.body.medicineName||'').trim(),strength=String(req.body.strength||'').trim(),dosage=String(req.body.dosage||'').trim(),frequency=String(req.body.frequency||'').trim(),duration=String(req.body.duration||'').trim(),quantity=Number(req.body.quantity),refills=Number(req.body.refills||0),diagnosis=String(req.body.diagnosis||'').trim(),instructions=String(req.body.instructions||'').trim();
 if(!Number.isSafeInteger(patient)||patient<1||medicine.length<2||medicine.length>180||!dosage||!frequency||!duration||!Number.isInteger(quantity)||quantity<1||quantity>10000||!Number.isInteger(refills)||refills<0||refills>5)return res.status(422).json({error:'Complete the medicine, dosage, frequency, duration and quantity.'});
 const conn=await db.getConnection();let prescriptionId;
 try{await conn.beginTransaction();
 const [[grant]]=await conn.execute("SELECT granted_at FROM medical_record_access WHERE patient_id=? AND provider_user_id=? AND revoked_at IS NULL AND expires_at>NOW() ORDER BY id DESC LIMIT 1 FOR UPDATE",[patient,req.mobileUser.id]);
 if(!grant)throw new Error('Active patient consent is required before issuing a prescription.');
 const [[p]]=await conn.execute("SELECT id FROM users WHERE id=? AND role IN ('patient','professional') AND account_status='active' FOR UPDATE",[patient]);if(!p)throw new Error('Patient account not found.');
 const [created]=await conn.execute("INSERT INTO clinical_prescriptions(patient_id,provider_user_id,diagnosis,instructions,status,consent_recorded_at) VALUES(?,?,?,?, 'active',?)",[patient,req.mobileUser.id,diagnosis||null,instructions||null,grant.granted_at]);prescriptionId=created.insertId;
 await conn.execute('INSERT INTO clinical_prescription_items(prescription_id,medicine_name,strength,dosage,frequency,duration,quantity,refills,instructions) VALUES(?,?,?,?,?,?,?,?,?)',[prescriptionId,medicine,strength||null,dosage,frequency,duration,quantity,refills,instructions||null]);
 await conn.execute("INSERT INTO medical_records(patient_id,author_user_id,record_type,title,diagnosis,clinical_notes,treatment_plan,consent_recorded_at) VALUES(?,?,'prescription','Prescription issued',?,?,?,?)",[patient,req.mobileUser.id,diagnosis||null,'A structured prescription was issued. See the prescriptions section for medicine and dosing details.',instructions||null,grant.granted_at]);
 await conn.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.mobileUser.id,'clinical_prescription_created','clinical_prescription',prescriptionId,req.ip]);
 await conn.commit();
 }catch(e){await conn.rollback();throw e;}finally{conn.release();}
 await notifyUser(patient,{subject:'A new prescription is available',title:'Your clinician issued a prescription',message:'A new prescription has been added to your MediHome medical record.',actionUrl:'/prescriptions/mine'});
 res.status(201).json({ok:true,id:prescriptionId});
}catch(e){next(e);}});
const assistantLimiter=rateLimit({windowMs:60*1000,limit:12,standardHeaders:'draft-7',legacyHeaders:false});
router.post('/assistant/chat',auth,assistantLimiter,async(req,res)=>{
 try{
  const message=String(req.body.message||'').trim();
  const image=req.body.image;
  if((!message&&!image)||message.length>2500)return res.status(400).json({error:'Write a message or attach an image (message limit 2,500 characters).'});
  if(!['patient','professional'].includes(req.mobileUser.role))return res.status(403).json({error:'The care assistant is available in the patient workspace.'});
  const apiKey=process.env.GEMINI_API_KEY;
  if(!apiKey)return res.status(503).json({error:'The AI assistant is not configured. Add GEMINI_API_KEY to .env and restart MediHome.'});
  const systemPrompt="You are MediHome Care Assistant, a cautious health-information assistant for users in Kenya. Give empathetic, concise, plain-language health information and help users prepare for a clinician. Never diagnose with certainty or prescribe medicines, doses, antibiotics, or controlled medicines. Never tell users to start or stop prescription treatment. Ask concise follow-up questions when needed. For difficulty breathing, chest pain, stroke signs, severe bleeding, seizures, unconsciousness, severe allergic reaction, poisoning, suicidal intent, or severe pregnancy complications, advise immediate emergency care and calling 999 or 112 in Kenya where available. Never advise inducing vomiting after poisoning. Distinguish general information from clinician decisions. Do not assume facts not supplied.";
  const contents=[];
  const history=Array.isArray(req.body.history)?req.body.history.slice(-10):[];
  for(const item of history){if(item&&['user','assistant'].includes(item.role)&&typeof item.content==='string'&&item.content.length<=2500)contents.push({role:item.role==='assistant'?'model':'user',parts:[{text:item.content}]});}
  if(req.body.includeHealthContext===true){
   const id=req.mobileUser.id;
   const [records]=await db.execute("SELECT title,diagnosis,clinical_notes,treatment_plan,created_at FROM medical_records WHERE patient_id=? ORDER BY created_at DESC LIMIT 5",[id]);
   const [prescriptions]=await db.execute("SELECT p.diagnosis,p.instructions,p.created_at,i.medicine_name,i.strength,i.dosage,i.frequency,i.duration FROM clinical_prescriptions p LEFT JOIN clinical_prescription_items i ON i.prescription_id=p.id WHERE p.patient_id=? AND p.status='active' AND (p.expires_at IS NULL OR p.expires_at>NOW()) ORDER BY p.created_at DESC LIMIT 12",[id]);
   contents.push({role:'user',parts:[{text:'The patient explicitly consented to include this limited health context. Treat it as private context, not verified current symptoms. Do not infer missing facts: '+JSON.stringify({recentRecords:records,activePrescriptions:prescriptions})}]});
   contents.push({role:'model',parts:[{text:'I will use this private context only when relevant and will not make assumptions.'}]});
  }
  const parts=[];
  if(message)parts.push({text:message});
  if(image){
   if(typeof image.data!=='string'||!/^data:image\/(jpeg|png|webp);base64,/.test(image.data))return res.status(400).json({error:'Attach a JPG, PNG or WebP image.'});
   const [header,base64]=image.data.split(',');
   if(!base64||base64.length>4700000)return res.status(413).json({error:'Use an image smaller than 3.5 MB.'});
   const mimeType=header.slice(5,header.indexOf(';'));
   const bytes=Buffer.from(base64,'base64');
   if(!bytes.length)return res.status(400).json({error:'The image could not be read.'});
   parts.push({inlineData:{mimeType,data:base64}});
  }
  contents.push({role:'user',parts});
  const model=process.env.GEMINI_MODEL||'gemini-3.5-flash-lite';
  const endpoint='https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(model)+':generateContent';
  const response=await fetch(endpoint,{method:'POST',headers:{'x-goog-api-key':apiKey,'Content-Type':'application/json'},body:JSON.stringify({systemInstruction:{parts:[{text:systemPrompt}]},contents,generationConfig:{temperature:0.3,maxOutputTokens:750}}),signal:AbortSignal.timeout(30000)});
  const payload=await response.json().catch(()=>({}));
  if(!response.ok){console.error('[Mobile AI] Gemini error:',response.status,payload.error?.status||'');return res.status(502).json({error:response.status===429?'The AI service is at its usage limit. Please wait and try again.':'The assistant is temporarily unavailable. Please try again shortly.'});}
  const reply=(payload.candidates?.[0]?.content?.parts||[]).map(p=>p.text||'').join('').trim();
  if(!reply)return res.status(502).json({error:'The assistant returned an empty response. Please try again.'});
  res.json({reply});
 }catch(e){console.error('[Mobile AI]',e.message);res.status(e.name==='TimeoutError'?504:500).json({error:e.name==='TimeoutError'?'The assistant took too long. Please try again.':'The assistant could not complete your request.'});}
});
module.exports={router,auth,verify};



