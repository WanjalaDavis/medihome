const crypto=require('crypto');
let cachedToken=null,tokenExpiresAt=0;
function config(){
 const env=process.env.MPESA_ENV||'sandbox';
 if(!['sandbox','production'].includes(env))throw new Error('MPESA_ENV must be sandbox or production.');
 const base=env==='production'?'https://api.safaricom.co.ke':'https://sandbox.safaricom.co.ke';
 const required=['MPESA_CONSUMER_KEY','MPESA_CONSUMER_SECRET','MPESA_SHORTCODE','MPESA_PASSKEY','MPESA_CALLBACK_URL','MPESA_CALLBACK_TOKEN'];
 for(const key of required)if(!process.env[key])throw new Error('M-Pesa configuration is incomplete. Missing '+key+'.');
 const callback=new URL(process.env.MPESA_CALLBACK_URL);
 if(callback.protocol!=='https:')throw new Error('M-Pesa callback URL must use public HTTPS.');
 if(['localhost','127.0.0.1','::1'].includes(callback.hostname)||callback.hostname.endsWith('.local'))throw new Error('M-Pesa callback URL must use a publicly reachable hostname.');
 if(process.env.MPESA_CALLBACK_TOKEN.length<32)throw new Error('MPESA_CALLBACK_TOKEN must contain at least 32 characters of random data.');
 if(!/^\d{5,6}$/.test(process.env.MPESA_SHORTCODE))throw new Error('MPESA_SHORTCODE must be a 5- or 6-digit shortcode.');
 if(!callback.pathname.endsWith('/payments/mpesa/callback/'+process.env.MPESA_CALLBACK_TOKEN))throw new Error('M-Pesa callback URL path must contain the configured callback token.');
 const transactionType=process.env.MPESA_TRANSACTION_TYPE||'CustomerPayBillOnline';
 if(!['CustomerPayBillOnline','CustomerBuyGoodsOnline'].includes(transactionType))throw new Error('MPESA_TRANSACTION_TYPE must be CustomerPayBillOnline or CustomerBuyGoodsOnline.');
 return {env,base,shortcode:process.env.MPESA_SHORTCODE,passkey:process.env.MPESA_PASSKEY,callbackUrl:callback.toString(),transactionType};
}
function normalizeKenyanPhone(value){
 let phone=String(value||'').replace(/[\s()+-]/g,'');
 if(phone.startsWith('0'))phone='254'+phone.slice(1);
 else if(phone.startsWith('7')||phone.startsWith('1'))phone='254'+phone;
 if(!/^254[17]\d{8}$/.test(phone))throw new Error('Enter a valid Kenyan mobile number, for example 0712345678.');
 return phone;
}
function timestamp(date=new Date()){
 const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(date);
 const v=Object.fromEntries(parts.map(x=>[x.type,x.value]));
 return v.year+v.month+v.day+v.hour+v.minute+v.second;
}
function stkPassword(shortcode,passkey,stamp){return Buffer.from(String(shortcode)+String(passkey)+String(stamp)).toString('base64');}
async function requestJson(url,options){
 const response=await fetch(url,{...options,signal:AbortSignal.timeout(15000)});
 const body=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(body.errorMessage||body.error_description||body.ResponseDescription||'M-Pesa service could not process the request.');
 return body;
}
async function accessToken(){
 const c=config();
 if(cachedToken&&tokenExpiresAt>Date.now()+60000)return cachedToken;
 const credentials=Buffer.from(process.env.MPESA_CONSUMER_KEY+':'+process.env.MPESA_CONSUMER_SECRET).toString('base64');
 const body=await requestJson(c.base+'/oauth/v1/generate?grant_type=client_credentials',{method:'GET',headers:{Authorization:'Basic '+credentials,Accept:'application/json'}});
 if(!body.access_token)throw new Error('M-Pesa did not return an access token.');
 cachedToken=body.access_token;tokenExpiresAt=Date.now()+(Math.max(60,Number(body.expires_in||3599)-60)*1000);
 return cachedToken;
}
async function stkPush({phone,amount,accountReference,description}){
 const c=config();
 if(!Number.isSafeInteger(Number(amount))||Number(amount)<1)throw new Error('M-Pesa checkout amount must be a whole number of Kenyan shillings.');
 const msisdn=normalizeKenyanPhone(phone),stamp=timestamp(),token=await accessToken();
 const payload={BusinessShortCode:c.shortcode,Password:stkPassword(c.shortcode,c.passkey,stamp),Timestamp:stamp,TransactionType:c.transactionType,Amount:Number(amount),PartyA:msisdn,PartyB:c.shortcode,PhoneNumber:msisdn,CallBackURL:c.callbackUrl,AccountReference:String(accountReference).slice(0,12),TransactionDesc:String(description||'MediHome order payment').slice(0,13)};
 return requestJson(c.base+'/mpesa/stkpush/v1/processrequest',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(payload)});
}
function callbackItems(callback){const items=callback?.CallbackMetadata?.Item||[];return Object.fromEntries(items.filter(x=>x&&x.Name).map(x=>[x.Name,x.Value]));}
function safeTokenEqual(provided,expected){
 if(typeof provided!=='string'||typeof expected!=='string')return false;
 const a=Buffer.from(provided),b=Buffer.from(expected);
 return a.length===b.length&&crypto.timingSafeEqual(a,b);
}
module.exports={config,normalizeKenyanPhone,timestamp,stkPassword,stkPush,callbackItems,safeTokenEqual};
