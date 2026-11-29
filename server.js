require('dotenv').config();
const express=require('express');
const session=require('express-session');
const MySQLStore=require('express-mysql-session')(session);
const helmet=require('helmet');
const rateLimit=require('express-rate-limit');
const flash=require('connect-flash');
const path=require('path');
const db=require('./config/db');
const app=express();
const PORT=process.env.PORT||3000;
app.set('view engine','ejs');
app.set('views',path.join(__dirname,'views'));
app.use(helmet({contentSecurityPolicy:false}));
app.use(express.urlencoded({extended:false,limit:'1mb'}));
app.use(express.json({limit:'1mb'}));
app.use(express.static(path.join(__dirname,'public')));
app.use(rateLimit({windowMs:15*60*1000,limit:300,standardHeaders:'draft-7',legacyHeaders:false}));
const sessionStore=new MySQLStore({host:process.env.DB_HOST||'127.0.0.1',port:Number(process.env.DB_PORT||3306),user:process.env.DB_USER||'root',password:process.env.DB_PASSWORD||'',database:process.env.DB_NAME||'medihome_db',createDatabaseTable:true});
app.use(session({name:'medihome.sid',secret:process.env.SESSION_SECRET||'development-only-change-this-secret',store:sessionStore,resave:false,saveUninitialized:false,cookie:{httpOnly:true,sameSite:'lax',secure:process.env.NODE_ENV==='production',maxAge:1000*60*60*8}}));
app.use(flash());
app.use((req,res,next)=>{res.locals.currentUser=req.session.user||null;res.locals.success=req.flash('success');res.locals.error=req.flash('error');next();});
app.use(require('./middleware/csrf').issueAndProtectCsrf);
app.use('/',require('./routes/auth'));
app.use('/apply',require('./routes/applications'));
app.use('/marketplace',require('./routes/marketplace'));
app.use('/pharmacy',require('./routes/pharmacy'));
app.use('/appointments',require('./routes/appointments'));
app.use('/provider',require('./routes/provider'));
app.use('/dashboard',require('./routes/dashboard'));
app.use('/admin',require('./routes/admin'));
app.get('/',(req,res)=>res.render('home',{title:'Healthcare, connected.'}));
app.get('/health',async(req,res)=>{try{await db.query('SELECT 1');res.json({status:'ok',database:'connected'});}catch(err){res.status(503).json({status:'error',database:'unavailable'});}});
app.use((req,res)=>res.status(404).render('error',{title:'Page not found',message:'The page you are looking for does not exist.'}));
app.use((err,req,res,next)=>{console.error(err);if(err instanceof require('multer').MulterError){req.flash('error',err.code==='LIMIT_FILE_SIZE'?'The document must be 5 MB or smaller.':'The document upload could not be completed.');return res.redirect('/apply');}if(err.message&&err.message.startsWith('Upload a PDF')){req.flash('error',err.message);return res.redirect('/apply');}res.status(500).render('error',{title:'Something went wrong',message:'Please try again. If the problem persists, contact support.'});});
app.listen(PORT,()=>console.log(`MediHome running at http://localhost:${PORT}`));



