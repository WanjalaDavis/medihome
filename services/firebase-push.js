const path=require('path');
const fs=require('fs');
const db=require('../config/db');
let adminApp=null;
let initialized=false;

function getAdmin(){
  if(adminApp)return adminApp;
  const credentialPath=process.env.FIREBASE_SERVICE_ACCOUNT_PATH;
  if(!credentialPath)return null;
  const absolute=path.isAbsolute(credentialPath)?credentialPath:path.join(__dirname,'..',credentialPath);
  if(!fs.existsSync(absolute))return null;
  const {getApps,getApp,initializeApp,cert}=require('firebase-admin/app');
  const serviceAccount=JSON.parse(fs.readFileSync(absolute,'utf8'));
  adminApp=getApps().length?getApp():initializeApp({credential:cert(serviceAccount)});
  return adminApp;
}
async function ensureTable(){
  if(initialized)return;
  await db.execute(`CREATE TABLE IF NOT EXISTS mobile_push_tokens (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT UNSIGNED NOT NULL,
    token VARCHAR(512) NOT NULL,
    platform VARCHAR(20) NOT NULL DEFAULT 'android',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_mobile_push_token (token(191)),
    KEY idx_mobile_push_user (user_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  initialized=true;
}
async function registerToken(userId,token,platform='android'){
  if(typeof token!=='string'||token.length<20||token.length>512)throw new Error('Invalid notification token.');
  await ensureTable();
  await db.execute('INSERT INTO mobile_push_tokens(user_id,token,platform) VALUES(?,?,?) ON DUPLICATE KEY UPDATE user_id=VALUES(user_id),platform=VALUES(platform),updated_at=CURRENT_TIMESTAMP',[userId,token,platform]);
}
async function removeToken(userId,token){
  await ensureTable();
  if(token)await db.execute('DELETE FROM mobile_push_tokens WHERE user_id=? AND token=?',[userId,token]);
  else await db.execute('DELETE FROM mobile_push_tokens WHERE user_id=?',[userId]);
}
async function sendToUser(userId,{title,body,data={}}){
  try{
    const app=getAdmin();
    if(!app)return;
    await ensureTable();
    const [rows]=await db.execute('SELECT id,token FROM mobile_push_tokens WHERE user_id=?',[userId]);
    if(!rows.length)return;
    const {getMessaging}=require('firebase-admin/messaging');
    const response=await getMessaging(app).sendEachForMulticast({
      tokens:rows.map(r=>r.token),
      notification:{title:String(title||'MediHome').slice(0,100),body:String(body||'').slice(0,240)},
      data:Object.fromEntries(Object.entries(data).map(([k,v])=>[k,String(v)])),
      android:{priority:'high',notification:{channelId:'medihome_messages',sound:'default'}},
    });
    const invalid=[];
    response.responses.forEach((r,i)=>{if(!r.success&&['messaging/registration-token-not-registered','messaging/invalid-registration-token'].includes(r.error?.code))invalid.push(rows[i].id);});
    if(invalid.length)await db.execute('DELETE FROM mobile_push_tokens WHERE id IN ('+invalid.map(()=>'?').join(',')+')',invalid);
  }catch(error){console.error('[FCM] Push delivery failed:',error.message);}
}
module.exports={registerToken,removeToken,sendToUser};
