const base=process.env.TEST_BASE_URL||'http://localhost:3000';
(async()=>{
 const page=await fetch(base+'/login');
 if(!page.ok)throw new Error('Login page did not load: '+page.status);
 const html=await page.text();
 const cookie=(page.headers.get('set-cookie')||'').split(';')[0];
 const match=html.match(/name="_csrf" value="([^"]+)"/);
 if(!cookie||!match)throw new Error('Session cookie or CSRF token missing from login page.');
 const token=match[1];
 const bad=await fetch(base+'/login',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded',cookie},body:new URLSearchParams({_csrf:'invalid',email:'test@example.test',password:'wrong-password'}),redirect:'manual'});
 if(bad.status!==403)throw new Error('Invalid CSRF token should be rejected with 403; got '+bad.status);
 const good=await fetch(base+'/login',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded',cookie},body:new URLSearchParams({_csrf:token,email:'test@example.test',password:'wrong-password'}),redirect:'manual'});
 if(good.status!==302)throw new Error('Valid CSRF token should reach login handler; expected 302, got '+good.status);
 const webhook=await fetch(base+'/payments/mpesa/callback/wrong-token',{method:'POST',headers:{'content-type':'application/json'},body:'{}',redirect:'manual'});
 if(webhook.status!==404)throw new Error('M-Pesa callback should bypass browser CSRF and reject an invalid callback token with 404; got '+webhook.status);
 console.log('CSRF integration test passed: invalid token rejected; valid browser token accepted; callback bypasses CSRF but rejects invalid token.');
})().catch(err=>{console.error(err);process.exit(1);});
