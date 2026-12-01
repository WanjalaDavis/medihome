require('dotenv').config();
const mail=require('../services/account-mail');
(async()=>{
  if(!mail.configured){
    console.error('SMTP NOT CONFIGURED: add SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and MAIL_FROM to .env.');
    process.exitCode=1;
    return;
  }
  try{
    await mail.verifySmtpConnection();
    console.log('SMTP CONNECTION OK: MediHome can authenticate with the configured mail server.');
  }catch(err){
    console.error('SMTP CONNECTION FAILED:',err.message);
    process.exitCode=1;
  }
})();
