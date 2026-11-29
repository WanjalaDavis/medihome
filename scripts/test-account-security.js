require('dotenv').config();
const crypto=require('crypto');
const db=require('../config/db');
const tokens=require('../services/account-tokens');
(async()=>{let userId=null;try{
 const email='account-security-test-'+crypto.randomUUID()+'@example.test';
 const [u]=await db.execute("INSERT INTO users(full_name,email,phone,password_hash,role,account_status,email_verified_at) VALUES(?,?,?,'test-hash','patient','active',NOW())",['Account Security Test',email,'0700000000']);userId=u.insertId;
 await tokens.issue({id:userId,full_name:'Account Security Test',email},'verify');
 const [issued]=await db.execute("SELECT id FROM account_tokens WHERE user_id=? AND purpose='verify' AND used_at IS NULL AND expires_at>NOW()",[userId]);
 const raw=crypto.randomBytes(32).toString('hex'),hash=crypto.createHash('sha256').update(raw).digest('hex');
 await db.execute("INSERT INTO account_tokens(user_id,purpose,token_hash,expires_at) VALUES(?,'verify',?,DATE_ADD(NOW(),INTERVAL 1 HOUR))",[userId,hash]);
 const inspect=await tokens.inspect(raw,'verify');
 const wrongPurpose=await tokens.inspect(raw,'reset');
 const consumed=await tokens.consume(raw,'verify');
 const reused=await tokens.consume(raw,'verify');
 const expiredRaw=crypto.randomBytes(32).toString('hex'),expiredHash=crypto.createHash('sha256').update(expiredRaw).digest('hex');
 await db.execute("INSERT INTO account_tokens(user_id,purpose,token_hash,expires_at) VALUES(?,'reset',?,DATE_SUB(NOW(),INTERVAL 1 MINUTE))",[userId,expiredHash]);
 const expired=await tokens.inspect(expiredRaw,'reset');
 const sessionId='account-security-test-'+crypto.randomUUID();
 await db.execute('INSERT INTO sessions(session_id,expires,data) VALUES(?,?,?)',[sessionId,Math.floor(Date.now()/1000)+3600,JSON.stringify({cookie:{},user:{id:userId}})]);
 await db.execute("DELETE FROM sessions WHERE JSON_VALID(data)=1 AND JSON_UNQUOTE(JSON_EXTRACT(data,'$.user.id'))=?",[String(userId)]);
 const [left]=await db.execute('SELECT session_id FROM sessions WHERE session_id=?',[sessionId]);
 const checks=[
 ['verification token issuance succeeds',issued.length===1],
 ['valid token can be inspected',!!inspect],
 ['purpose mismatch rejected',wrongPurpose===null],
 ['valid token consumed once',!!consumed],
 ['reused token rejected',reused===null],
 ['expired token rejected',expired===null],
 ['all sessions for a reset account can be invalidated',left.length===0]
 ];
 console.log(checks.map(([n,ok])=>(ok?'PASS ':'FAIL ')+n).join('\n'));
 if(checks.some(x=>!x[1]))process.exitCode=1;
 }catch(e){console.error(e);process.exitCode=1;}
 finally{if(userId)await db.execute('DELETE FROM users WHERE id=?',[userId]);await db.end();}
})();