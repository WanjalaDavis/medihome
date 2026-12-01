const router=require('express').Router();
const {requireAuth}=require('../middleware/auth');
const db=require('../config/db');

router.post('/account/switch',requireAuth,async(req,res,next)=>{
 try{
  const user=req.session.user;
  if(user.role!=='professional'){req.flash('error','Only an individual professional account can switch workspaces.');return res.redirect('/dashboard');}
  const mode=String(req.body.mode||'');
  if(mode==='patient'){
   user.activeRole='patient';
   req.flash('success','You are now viewing your Patient Workspace.');
   return res.redirect('/dashboard');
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
