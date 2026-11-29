const crypto=require('crypto');
const key=crypto.createHash('sha256').update(process.env.SESSION_SECRET||'development-only-change-this-secret').digest();
exports.encrypt=value=>{const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key,iv);const data=Buffer.concat([cipher.update(String(value),'utf8'),cipher.final()]);return [iv.toString('hex'),cipher.getAuthTag().toString('hex'),data.toString('hex')].join(':');};
exports.decrypt=value=>{const [iv,tag,data]=String(value).split(':');const decipher=crypto.createDecipheriv('aes-256-gcm',key,Buffer.from(iv,'hex'));decipher.setAuthTag(Buffer.from(tag,'hex'));return Buffer.concat([decipher.update(Buffer.from(data,'hex')),decipher.final()]).toString('utf8');};
