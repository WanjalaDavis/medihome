const crypto=require('crypto');
const db=require('../config/db');
const {sendAccountLink}=require('./account-mail');
function baseUrl(){return (process.env.APP_BASE_URL||'http://localhost:3000').replace(/\/+$/,'');}
async function issue(user,purpose){
 const raw=crypto.randomBytes(32).toString('hex');
 const hash=crypto.createHash('sha256').update(raw).digest('hex');
 const hours=purpose==='verify'?24:1;
 await db.execute('UPDATE account_tokens SET used_at=NOW() WHERE user_id=? AND purpose=? AND used_at IS NULL',[user.id,purpose]);
 await db.execute('INSERT INTO account_tokens(user_id,purpose,token_hash,expires_at) VALUES(?,?,?,DATE_ADD(NOW(),INTERVAL ? HOUR))',[user.id,purpose,hash,hours]);
 const route=purpose==='verify'?'/verify-email?token=':'/reset-password/';
 const url=baseUrl()+route+raw;
 await sendAccountLink({to:user.email,name:user.full_name,url,purpose});
 return true;
}
async function inspect(raw,purpose){
 if(typeof raw!=='string'||!/^[a-f0-9]{64}$/i.test(raw))return null;
 const hash=crypto.createHash('sha256').update(raw).digest('hex');
 const [rows]=await db.execute("SELECT t.id,t.user_id,u.email,u.full_name FROM account_tokens t JOIN users u ON u.id=t.user_id WHERE t.token_hash=? AND t.purpose=? AND t.used_at IS NULL AND t.expires_at>NOW() LIMIT 1",[hash,purpose]);
 return rows[0]||null;
}
async function consume(raw,purpose){
 const token=await inspect(raw,purpose);if(!token)return null;
 const [result]=await db.execute('UPDATE account_tokens SET used_at=NOW() WHERE id=? AND used_at IS NULL AND expires_at>NOW()',[token.id]);
 return result.affectedRows===1?token:null;
}
module.exports={issue,inspect,consume};