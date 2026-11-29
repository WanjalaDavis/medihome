const crypto=require('crypto');
function key(){return crypto.createHash('sha256').update(process.env.SESSION_SECRET||'development-only-change-this-secret').digest();}
function encryptPushSubscription(value){
 const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key(),iv);
 const data=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);
 return JSON.stringify({v:1,iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:data.toString('base64')});
}
function decryptPushSubscription(value){
 const box=JSON.parse(value);if(box.v!==1)throw new Error('Unsupported push subscription format.');
 const decipher=crypto.createDecipheriv('aes-256-gcm',key(),Buffer.from(box.iv,'base64'));
 decipher.setAuthTag(Buffer.from(box.tag,'base64'));
 return JSON.parse(Buffer.concat([decipher.update(Buffer.from(box.data,'base64')),decipher.final()]).toString('utf8'));
}
module.exports={encryptPushSubscription,decryptPushSubscription};