const db=require('../config/db');
const mail=require('./account-mail');

function escapeHtml(value){
 return String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}
async function notifyUser(userId,{subject,title,message,actionUrl='/dashboard',actionLabel='Open MediHome'}={}){
 try{
  if(!userId||!subject||!message)return false;
  const [[user]]=await db.execute('SELECT u.full_name,u.email,COALESCE(pref.transactional_email_enabled,1) AS email_enabled FROM users u LEFT JOIN email_notification_preferences pref ON pref.user_id=u.id WHERE u.id=? LIMIT 1',[userId]);
  if(!user?.email||Number(user.email_enabled)===0)return false;
  const name=user.full_name||'there',base=(process.env.APP_BASE_URL||'http://localhost:3000').replace(/\/$/,'');
  const url=base+actionUrl;
  const safeName=escapeHtml(name),safeTitle=escapeHtml(title||subject),safeMessage=escapeHtml(message).replace(/\n/g,'<br>');
  await mail.sendNotification({to:user.email,name,subject,text:'Hello '+name+',\n\n'+(title||subject)+'\n\n'+message+'\n\nOpen MediHome: '+url,html:'<div style="font-family:Arial,sans-serif;max-width:580px;margin:auto;color:#17313a;line-height:1.6"><h2 style="color:#087e76">MediHome</h2><p>Hello '+safeName+',</p><h3>'+safeTitle+'</h3><p>'+safeMessage+'</p><p><a href="'+escapeHtml(url)+'" style="display:inline-block;background:#087e76;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none">'+escapeHtml(actionLabel)+'</a></p><small>You are receiving this email because of an important activity on your MediHome account.</small></div>'});
  return true;
 }catch(err){console.error('[EMAIL NOTIFICATION] Could not send:',err.message);return false;}
}
module.exports={notifyUser};
