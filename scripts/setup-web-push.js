const path=require('path'),fs=require('fs'),dotenv=require('dotenv'),webpush=require('web-push');
const root=path.join(__dirname,'..'),file=path.join(root,'.env');
dotenv.config({path:file});
let env=fs.existsSync(file)?fs.readFileSync(file,'utf8'):'';
if(process.env.VAPID_PUBLIC_KEY&&process.env.VAPID_PRIVATE_KEY&&process.env.VAPID_SUBJECT){console.log('VAPID keys already configured; no changes made.');process.exit(0);}
const keys=webpush.generateVAPIDKeys();
const subject=process.env.VAPID_SUBJECT||'mailto:notifications@medihome.local';
env=env.split(String.fromCharCode(92)+'n').join(String.fromCharCode(10));
env=env.split(String.fromCharCode(10)).filter(line=>!line.startsWith('VAPID_')).join(String.fromCharCode(10));
env+=['','# Browser push notification credentials (keep private; never commit)','VAPID_PUBLIC_KEY='+keys.publicKey,'VAPID_PRIVATE_KEY='+keys.privateKey,'VAPID_SUBJECT='+subject,''].join(String.fromCharCode(10));
fs.writeFileSync(file,env,{mode:0o600});
console.log('Generated VAPID credentials in the private .env file. Keep the private key secret.');