require('dotenv').config();
const express=require('express');
const http=require('http');
const {Server}=require('socket.io');
const session=require('express-session');
const MySQLStore=require('express-mysql-session')(session);
const helmet=require('helmet');
const rateLimit=require('express-rate-limit');
const flash=require('./middleware/flash');
const path=require('path');
const db=require('./config/db');
const mobileApi=require('./routes/mobile-api');
const app=express();
const PORT=process.env.PORT||3000;
// MediHome is commonly run behind one local tunnel/reverse proxy. Trust only
// the configured number of proxy hops (default: one); set TRUST_PROXY_HOPS=0
// when exposing the app directly without a reverse proxy.
const proxyHopsRaw=process.env.TRUST_PROXY_HOPS;
const proxyHops=proxyHopsRaw===undefined?1:Number(proxyHopsRaw);
if(!Number.isInteger(proxyHops)||proxyHops<0)throw new Error('TRUST_PROXY_HOPS must be a non-negative integer.');
app.set('trust proxy',proxyHops===0?false:proxyHops);
if(process.env.NODE_ENV==='production'&&(!process.env.SESSION_SECRET||process.env.SESSION_SECRET.length<32||process.env.SESSION_SECRET==='development-only-change-this-secret')){
  throw new Error('Production startup blocked: configure a unique SESSION_SECRET of at least 32 characters.');
}
if(process.env.NODE_ENV==='production'&&(!process.env.SMTP_HOST||!process.env.SMTP_PORT||!process.env.SMTP_USER||!process.env.SMTP_PASS||!process.env.MAIL_FROM||!process.env.APP_BASE_URL))throw new Error('Production startup blocked: configure SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM and APP_BASE_URL.');
app.set('view engine','ejs');
app.set('views',path.join(__dirname,'views'));
app.use(helmet({contentSecurityPolicy:false}));
app.use(express.urlencoded({extended:false,limit:'1mb'}));
app.use(express.json({limit:'5mb'}));
app.use(express.static(path.join(__dirname,'public')));
app.use(rateLimit({windowMs:15*60*1000,limit:300,standardHeaders:'draft-7',legacyHeaders:false,skip:req=>req.path.startsWith('/api/v1/')}));
const sessionStore=new MySQLStore({host:process.env.DB_HOST||'127.0.0.1',port:Number(process.env.DB_PORT||3306),user:process.env.DB_USER||'root',password:process.env.DB_PASSWORD||'',database:process.env.DB_NAME||'medihome_db',createDatabaseTable:true});
const sessionMiddleware=session({name:'medihome.sid',secret:process.env.SESSION_SECRET||'development-only-change-this-secret',store:sessionStore,resave:false,saveUninitialized:false,cookie:{httpOnly:true,sameSite:'lax',secure:process.env.NODE_ENV==='production',maxAge:1000*60*60*8}});
app.use(sessionMiddleware);
app.use(flash());
app.use((req,res,next)=>{res.locals.currentUser=req.session.user||null;res.locals.success=req.flash('success');res.locals.error=req.flash('error');next();});
app.use(require('./middleware/csrf').issueAndProtectCsrf);
app.use(async (req,res,next)=>{
  if(req.path==='/health'||req.path.startsWith('/api/v1/')||req.path==='/login'||req.path==='/logout'||req.path.startsWith('/admin')||req.path.startsWith('/css/')||req.path.startsWith('/js/')||req.path.startsWith('/images/')) return next();
  try {
    const [rows]=await db.execute("SELECT setting_value FROM admin_settings WHERE setting_key='maintenance_mode' LIMIT 1");
    if(rows[0]?.setting_value==='on'&&req.session.user?.role!=='admin') return res.status(503).render('maintenance',{title:'Scheduled maintenance'});
    next();
  } catch(err) { next(err); }
});
app.use('/api/v1',require('./routes/mobile-api').router);
app.use('/',require('./routes/auth'));
app.use('/',require('./routes/account-security'));
app.use('/',require('./routes/account-mode'));
app.use('/apply',require('./routes/applications'));
app.use('/marketplace',require('./routes/marketplace'));
app.use('/marketplace',require('./routes/institution-orders'));
app.use('/pharmacy',require('./routes/pharmacy'));
app.use('/',require('./routes/delivery'));
app.use('/appointments',require('./routes/appointments'));
app.use('/',require('./routes/home-visits'));
app.use('/provider',require('./routes/provider'));
app.use('/',require('./routes/institution'));
app.use('/records',require('./routes/records'));
app.use('/records',require('./routes/medical-documents'));
app.use('/prescriptions',require('./routes/clinical-prescriptions'));
app.use('/assistant',require('./routes/assistant'));
app.use('/medications',require('./routes/medications'));
app.use('/payments',require('./routes/payments'));
const chat=require('./routes/chat');
app.use('/messages',chat.router);
app.use('/',require('./routes/account'));
app.use('/dashboard',require('./routes/dashboard'));
app.use('/admin',require('./routes/admin'));
app.use('/admin',require('./routes/admin-control'));
app.get('/',(req,res)=>res.render('home',{title:'Healthcare, connected.'}));
app.get('/health',async(req,res)=>{try{await db.query('SELECT 1');res.json({status:'ok',database:'connected'});}catch(err){res.status(503).json({status:'error',database:'unavailable'});}});
app.use((req,res)=>req.path.startsWith('/api/v1/')?res.status(404).json({error:'API endpoint not found.'}):res.status(404).render('error',{title:'Page not found',message:'The page you are looking for does not exist.'}));
app.use((err,req,res,next)=>{console.error(err);if(req.path.startsWith('/api/v1/'))return res.status(500).json({error:'The server could not complete your request.'});if(err instanceof require('multer').MulterError){req.flash('error',err.code==='LIMIT_FILE_SIZE'?(req.path==='/profile/photo'?'Profile photos must be 3 MB or smaller.':'The document must be 5 MB or smaller.'):'The upload could not be completed.');return res.redirect(req.path==='/profile/photo'?'/profile':'/apply');}
  if(req.path==='/profile/photo'&&err.message&&err.message.startsWith('Upload a JPG')){req.flash('error',err.message);return res.redirect('/profile');}if(err.message&&err.message.startsWith('Upload a PDF')){req.flash('error',err.message);return res.redirect('/apply');}res.status(500).render('error',{title:'Something went wrong',message:'Please try again. If the problem persists, contact support.'});});
const server=http.createServer(app);
const io=new Server(server,{maxHttpBufferSize:1e6,serveClient:true});
app.set('io',io);
const {pairAllowed,providerActive}=chat;
io.engine.use(sessionMiddleware);
io.use(async(socket,next)=>{try{const origin=socket.handshake.headers.origin,host=socket.request.headers.host;if(origin&&new URL(origin).host!==host)return next(new Error('Cross-origin socket connections are not allowed.'));let u=socket.request.session?.user;const bearer=socket.handshake.auth?.token;if(bearer){const payload=mobileApi.verify(bearer);if(!payload)return next(new Error('Mobile session expired. Sign in again.'));const [[mobileUser]]=await db.execute('SELECT id,full_name,role,account_status FROM users WHERE id=? LIMIT 1',[payload.sub]);if(!mobileUser||mobileUser.account_status!=='active')return next(new Error('Mobile account is not active.'));u=mobileUser;}if(!u||!['patient','professional','pharmacy','institution','courier'].includes(u.role))return next(new Error('Sign in with a patient or approved provider account.'));const chatRole=['professional','courier'].includes(u.role)?(u.activeRole||'patient'):u.role;if(chatRole!=='patient'&&!await providerActive(u.id,u.role))return next(new Error('Provider approval is required for chat.'));socket.user=u;next();}catch(e){next(e);}});
io.on('connection',socket=>{
 const me=Number(socket.user.id);socket.join('user:'+me);
 if(!global.__mhOnlineUsers)global.__mhOnlineUsers=new Set();
 global.__mhOnlineUsers.add(me);
 socket.on('chat:typing',async data=>{try{const peer=Number(data?.to);if(await pairAllowed(me,peer,['professional','courier'].includes(socket.user.role)?(socket.user.activeRole||'patient'):socket.user.role))io.to('user:'+peer).emit('chat:typing',{from:me,typing:Boolean(data.typing)});}catch{}});
 socket.on('chat:join',async data=>{try{if(await pairAllowed(me,Number(data?.peerId),['professional','courier'].includes(socket.user.role)?(socket.user.activeRole||'patient'):socket.user.role)){const peer=Number(data.peerId),room='pair:'+Math.min(me,peer)+':'+Math.max(me,peer);socket.join(room);const online=global.__mhOnlineUsers.has(peer);socket.emit('presence:update',{userId:peer,online});io.to('user:'+peer).emit('presence:update',{userId:me,online:true});}}catch{}});
 socket.on('call:invite',async data=>{try{const to=Number(data?.to);if(!await pairAllowed(me,to,['professional','courier'].includes(socket.user.role)?(socket.user.activeRole||'patient'):socket.user.role)||!['audio','video'].includes(data.kind)||!data.offer)return;const [[u]]=await db.execute('SELECT full_name,role FROM users WHERE id=?',[me]);io.to('user:'+to).emit('call:incoming',{from:me,name:u.full_name,role:u.role,kind:data.kind,offer:data.offer});}catch{}});
 socket.on('call:answer',async data=>{try{const to=Number(data?.to);if(await pairAllowed(me,to,['professional','courier'].includes(socket.user.role)?(socket.user.activeRole||'patient'):socket.user.role)&&data.answer)io.to('user:'+to).emit('call:answered',{from:me,answer:data.answer});}catch{}});
 socket.on('call:signal',async data=>{try{const to=Number(data?.to);if(await pairAllowed(me,to,['professional','courier'].includes(socket.user.role)?(socket.user.activeRole||'patient'):socket.user.role)&&data.candidate)io.to('user:'+to).emit('call:signal',{from:me,candidate:data.candidate});}catch{}});
 socket.on('call:end',async data=>{try{const to=Number(data?.to);if(await pairAllowed(me,to,['professional','courier'].includes(socket.user.role)?(socket.user.activeRole||'patient'):socket.user.role))io.to('user:'+to).emit('call:ended',{from:me});}catch{}});
 socket.on('disconnect',()=>{const stillConnected=[...io.sockets.sockets.values()].some(s=>Number(s.user?.id)===me);if(!stillConnected){global.__mhOnlineUsers?.delete(me);for(const room of socket.rooms){if(room.startsWith('pair:'))io.to(room).emit('presence:update',{userId:me,online:false});}}});
});
server.listen(PORT,()=>{
  console.log(`MediHome running at http://localhost:${PORT}`);
  const mail=require('./services/account-mail');
  if(!mail.configured)console.warn('[EMAIL WARNING] SMTP is not configured. Verification and password-reset links will only be printed in this terminal in development. Configure SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and MAIL_FROM in .env to send real emails.');
  require('./services/medication-notifier').start();
});





