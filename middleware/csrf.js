const crypto=require('crypto');
function safeMatch(received,expected){
 if(typeof received!=='string'||typeof expected!=='string')return false;
 const a=Buffer.from(received,'utf8'),b=Buffer.from(expected,'utf8');
 return a.length===b.length&&crypto.timingSafeEqual(a,b);
}
exports.issueAndProtectCsrf=(req,res,next)=>{
 if(!req.session.csrfToken)req.session.csrfToken=crypto.randomBytes(32).toString('hex');
 res.locals.csrfToken=req.session.csrfToken;
 if(req.path.startsWith('/api/v1/'))return next();
 if(req.method!=='POST')return next();
 // Safaricom's server-to-server webhook cannot carry a browser session CSRF token; its dedicated high-entropy callback path is checked by the payment route.
 if(req.path.startsWith('/payments/mpesa/callback/'))return next();
 // Multer parses multipart fields inside the application route, before its CSRF check.
 if(req.is('multipart/form-data'))return next();
 if(!safeMatch(req.body&&req.body._csrf,req.session.csrfToken)){
  return res.status(403).render('error',{title:'Request expired',message:'This form could not be verified. Refresh the page and try again.'});
 }
 next();
};
exports.verifyCsrfToken=(req,res,next)=>{
 if(!safeMatch(req.body&&req.body._csrf,req.session.csrfToken)){
  return res.status(403).render('error',{title:'Request expired',message:'This form could not be verified. Refresh the page and try again.'});
 }
 next();
};

