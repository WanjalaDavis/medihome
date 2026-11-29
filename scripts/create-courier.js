require('dotenv').config();
const readline=require('readline');
const bcrypt=require('bcryptjs');
const db=require('../config/db');
const rl=readline.createInterface({input:process.stdin,output:process.stdout});
const ask=q=>new Promise(resolve=>rl.question(q,resolve));
(async()=>{
 try{
  const name=(process.argv[2]||await ask('Courier full name: ')).trim();
  const email=(process.argv[3]||await ask('Courier email: ')).trim().toLowerCase();
  const phone=(process.argv[4]||await ask('Courier phone: ')).trim();
  const password=await new Promise((resolve,reject)=>{
   process.stdout.write('Temporary password (minimum 12 characters): ');let value='';const input=process.stdin;const raw=input.isTTY&&input.setRawMode; if(raw)input.setRawMode(true);input.resume();const done=()=>{if(raw)input.setRawMode(false);input.pause();input.removeListener('data',onData);process.stdout.write('\n');};const onData=chunk=>{for(const ch of chunk.toString()){if(ch==='\u0003'){done();return reject(new Error('Cancelled.'));}if(ch==='\r'||ch==='\n'){done();return resolve(value);}if(ch==='\u007f'||ch==='\b')value=value.slice(0,-1);else if(ch>=' '&&ch<='~')value+=ch;}};input.on('data',onData);});
  if(name.length<2||!/^\S+@\S+\.\S+$/.test(email)||phone.length<7||password.length<12)throw new Error('Invalid details. Use a valid email, phone and password of at least 12 characters.');
  const [existing]=await db.execute('SELECT id FROM users WHERE email=? LIMIT 1',[email]);
  if(existing.length)throw new Error('That email already belongs to an account. Ask an administrator to review the existing account instead.');
  const hash=await bcrypt.hash(password,12);
  const [result]=await db.execute("INSERT INTO users(full_name,email,phone,password_hash,role,account_status,email_verified_at) VALUES(?,?,?,?, 'courier','active',NOW())",[name,email,phone,hash]);
  console.log('Courier account created. User ID:',result.insertId,'Email:',email);
 }catch(e){console.error(e.message);process.exitCode=1;}
 finally{rl.close();await db.end();}
})();
