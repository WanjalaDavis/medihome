const router=require('express').Router();
const {requireAuth}=require('../middleware/auth');
const db=require('../config/db');

router.post('/account/switch',requireAuth,async(req,res,next)=>{
 try{
  const user=req.session.user;
  if(!['professional','courier'].includes(user.role)){req.flash('error','This account does not have multiple workspaces.');return res.redirect('/dashboard');}
  const mode=String(req.body.mode||'');
  if(mode==='patient'){
   user.activeRole='patient';
   req.flash('success','You are now viewing your Patient Workspace.');
   return res.redirect('/dashboard');
  }
  if(mode==='carrier'&&user.role==='courier'){
   const [[profile]]=await db.execute('SELECT verification_status FROM carrier_profiles WHERE user_id=? LIMIT 1',[user.id]);
   if(!profile||profile.verification_status!=='verified'){user.activeRole='patient';req.flash('error','Your Carrier application must be approved before you can access deliveries.');return res.redirect('/dashboard');}
   user.activeRole='courier';req.flash('success','You are now viewing your Carrier Workspace.');return res.redirect('/courier');
  }
  if(mode==='professional'){
   const [[profile]]=await db.execute("SELECT verification_status FROM professional_profiles WHERE user_id=? LIMIT 1",[user.id]);
   if(!profile||profile.verification_status!=='verified'){user.activeRole='patient';req.flash('error','Your professional credentials must be verified before you can access the Professional Workspace.');return res.redirect('/dashboard');}
   user.activeRole='professional';
   req.flash('success','You are now viewing your Professional Workspace.');
   return res.redirect('/dashboard');
  }
  req.flash('error','Choose a valid workspace.');
  res.redirect('/dashboard');
 }catch(err){next(err);}
});
module.exports=router;
