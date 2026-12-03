const nodemailer=require('nodemailer');
const configured=Boolean(process.env.SMTP_HOST&&process.env.SMTP_PORT&&process.env.SMTP_USER&&process.env.SMTP_PASS&&process.env.MAIL_FROM);
const transporter=configured?nodemailer.createTransport({host:process.env.SMTP_HOST,port:Number(process.env.SMTP_PORT),secure:process.env.SMTP_SECURE==='true',auth:{user:process.env.SMTP_USER,pass:process.env.SMTP_PASS}}):null;
async function sendAccountLink({to,name,url,purpose}){
 const verify=purpose==='verify';
 const subject=verify?'Verify your MediHome email address':'Reset your MediHome password';
 const action=verify?'Verify email address':'Reset password';
 const text='Hello '+name+',\n\n'+(verify?'Verify your MediHome email address using this link:':'Use this link to reset your MediHome password:')+'\n'+url+'\n\nThis link expires '+(verify?'in 24 hours.':'in 1 hour.')+' If you did not request this, ignore this email.';
 if(!transporter){if(process.env.NODE_ENV==='production')throw new Error('Transactional email is not configured.');console.log('[DEV EMAIL: '+purpose+'] '+to+' -> '+url);return;}
 const safeName=String(name).replace(/[&<>"']/g,'');
 await transporter.sendMail({from:process.env.MAIL_FROM,to,subject,text,html:'<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#17313a"><h2>MediHome</h2><p>Hello '+safeName+'</p><p>'+(verify?'Please verify your email address to activate your account.':'A password reset was requested for your account.')+'</p><p><a href="'+url+'" style="display:inline-block;background:#087e76;color:white;padding:13px 22px;border-radius:8px;text-decoration:none">'+action+'</a></p><p>If the button does not work, copy this link:</p><p>'+url+'</p><small>This link expires '+(verify?'in 24 hours':'in 1 hour')+'. If you did not request this, ignore this email.</small></div>'});
}
async function sendNotification({to,subject,text,html}){if(!transporter){if(process.env.NODE_ENV!=='production')console.log('[DEV EMAIL: notification] '+to+' | '+subject+'\n'+text);return;}await transporter.sendMail({from:process.env.MAIL_FROM,to,subject,text,html});}
async function verifySmtpConnection(){
 if(!transporter)throw new Error('SMTP is not configured. Fill SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and MAIL_FROM in .env.');
 return transporter.verify();
}
async function sendMedicationReminder({to,name}){
 if(!transporter)throw new Error('SMTP is not configured for medication reminders.');
 const safeName=String(name||'there').replace(/[&<>"']/g,'');
 const subject='Your MediHome medication reminder';
 const text=['Hello '+(name||'there')+',','','You have a scheduled medication reminder. Sign in to MediHome to view your schedule and record your dose.','','Manage email reminders in your MediHome medication settings.'].join('\n');
 await transporter.sendMail({from:process.env.MAIL_FROM,to,subject,text,html:'<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#17313a"><h2>MediHome</h2><p>Hello '+safeName+'</p><p>You have a scheduled medication reminder. Sign in to MediHome to view your schedule and record your dose.</p><p><a href="'+(process.env.APP_BASE_URL||'http://localhost:3000')+'/medications" style="display:inline-block;background:#087e76;color:white;padding:13px 22px;border-radius:8px;text-decoration:none">Open medication schedule</a></p><small>Manage email reminders in your MediHome medication settings.</small></div>'});
}
module.exports={sendAccountLink,sendMedicationReminder,sendNotification,verifySmtpConnection,configured,mailConfigured:configured};