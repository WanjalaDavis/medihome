const router=require('express').Router();
const {body,validationResult}=require('express-validator');
const rateLimit=require('express-rate-limit');
const crypto=require('crypto');
const {requireAuth,requireRole}=require('../middleware/auth');
const db=require('../config/db');
const mpesa=require('../services/mpesa');
const limiter=rateLimit({windowMs:15*60*1000,limit:5,standardHeaders:'draft-7',legacyHeaders:false});
router.use(requireAuth);
router.get('/facility-orders',requireRole('patient'),async(req,res,next)=>{try{
 const [orders]=await db.execute(`SELECT o.*,i.name AS institution_name FROM institution_orders o JOIN institutions i ON i.id=o.institution_id WHERE o.patient_id=? ORDER BY o.created_at DESC LIMIT 100`,[req.session.user.id]);
 res.render('marketplace/facility-orders',{title:'Facility medicine orders',orders});
}catch(e){next(e);}});
router.post('/facility-orders',requireRole('patient'),[
 body('product_id').isInt({min:1}),body('quantity').isInt({min:1,max:10}),
 body('delivery_address').trim().isLength({min:5,max:255})
],async(req,res)=>{let c;try{
 if(!validationResult(req).isEmpty())throw new Error('Enter a valid quantity and delivery address.');
 c=await db.getConnection();await c.beginTransaction();
 const [[p]]=await c.execute(`SELECT p.*,i.approval_status FROM institution_medicine_products p JOIN institutions i ON i.id=p.institution_id WHERE p.id=? AND p.status='active' FOR UPDATE`,[req.body.product_id]);
 if(!p||p.approval_status!=='approved')throw new Error('This facility medicine is not available.');
 const qty=Number(req.body.quantity);
 if(p.requires_prescription)throw new Error('This medicine requires a prescription. Facility prescription verification and dispensing must be completed before online checkout; contact the facility.');
 if(Number(p.stock_quantity)<qty)throw new Error('Insufficient facility stock.');
 const total=Math.round(Number(p.price)*qty);
 if(!Number.isSafeInteger(total)||total<1||total>150000)throw new Error('Order total must be a whole KES amount not exceeding KES 150,000.');
 const [r]=await c.execute(`INSERT INTO institution_orders(institution_id,patient_id,product_id,product_name,quantity,unit_price,total_amount,delivery_address,customer_note) VALUES(?,?,?,?,?,?,?,?,?)`,[p.institution_id,req.session.user.id,p.id,p.name,qty,p.price,total,req.body.delivery_address.trim(),String(req.body.customer_note||'').slice(0,500)||null]);
 await c.execute('UPDATE institution_medicine_products SET stock_quantity=stock_quantity-? WHERE id=?',[qty,p.id]);
 await c.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'institution_medicine_order_created','institution_order',r.insertId,req.ip]);
 await c.commit();req.flash('success','Facility order created and stock reserved. Continue to M-Pesa payment.');res.redirect('/marketplace/facility-orders');
}catch(e){if(c)await c.rollback();req.flash('error',e.message||'Could not create facility order.');res.redirect('/marketplace/facilities');}finally{if(c)c.release();}});
router.post('/facility-orders/:id/stk-push',requireRole('patient'),limiter,[body('phone_number').trim().notEmpty().isLength({max:25})],async(req,res)=>{let c,paymentId;try{
 if(!/^\d+$/.test(req.params.id)||!validationResult(req).isEmpty())throw new Error('Enter a valid M-Pesa phone number.');
 if(String(process.env.MPESA_ENABLED||'false').toLowerCase()!=='true')throw new Error('M-Pesa checkout is disabled. Configure Daraja sandbox credentials and the public HTTPS callback first.');
 const phone=mpesa.normalizeKenyanPhone(req.body.phone_number),config=mpesa.config();
 if(config.env==='production'&&process.env.NODE_ENV!=='production')throw new Error('Production M-Pesa payments require production mode.');
 c=await db.getConnection();await c.beginTransaction();
 const [[o]]=await c.execute("SELECT * FROM institution_orders WHERE id=? AND patient_id=? FOR UPDATE",[req.params.id,req.session.user.id]);
 if(!o)throw new Error('Facility order not found.');
 if(o.status!=='awaiting_payment')throw new Error('This order is not awaiting payment.');
 const [[active]]=await c.execute("SELECT id FROM institution_mpesa_payments WHERE order_id=? AND status IN ('initiating','pending','review') LIMIT 1 FOR UPDATE",[o.id]);
 if(active)throw new Error('A payment attempt is already active or under review.');
 const ref='MHI'+o.id+'-'+crypto.randomBytes(2).toString('hex').toUpperCase();
 const [r]=await c.execute("INSERT INTO institution_mpesa_payments(order_id,patient_id,amount,phone_number,account_reference) VALUES(?,?,?,?,?)",[o.id,o.patient_id,o.total_amount,phone,ref]);
 paymentId=r.insertId;await c.commit();c.release();c=null;
 const response=await mpesa.stkPush({phone,amount:Number(o.total_amount),accountReference:ref,description:'Facility order '+o.id});
 if(String(response.ResponseCode)!=='0'||!response.CheckoutRequestID)throw new Error(response.ResponseDescription||response.errorMessage||'Safaricom did not accept the STK Push.');
 await db.execute("UPDATE institution_mpesa_payments SET status='pending',merchant_request_id=?,checkout_request_id=?,result_description=? WHERE id=?",[response.MerchantRequestID||null,response.CheckoutRequestID,String(response.CustomerMessage||'STK Push sent').slice(0,500),paymentId]);
 await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'institution_mpesa_stk_initiated','institution_order',o.id,req.ip]);
 req.flash('success','M-Pesa prompt sent. Enter your PIN, then refresh this page for the callback-confirmed result.');
}catch(e){if(c){await c.rollback();c.release();}if(paymentId)await db.execute("UPDATE institution_mpesa_payments SET status='failed',result_description=? WHERE id=? AND status='initiating'",[String(e.message).slice(0,500),paymentId]).catch(()=>{});req.flash('error',e.message||'Unable to start payment.');}res.redirect('/marketplace/facility-orders');});
router.post('/facility-orders/:id/cancel',requireRole('patient'),async(req,res)=>{let c;try{
 c=await db.getConnection();await c.beginTransaction();
 const [[o]]=await c.execute('SELECT * FROM institution_orders WHERE id=? AND patient_id=? FOR UPDATE',[req.params.id,req.session.user.id]);
 if(!o||!['awaiting_payment','payment_failed'].includes(o.status))throw new Error('This order can no longer be cancelled.');
 const [[p]]=await c.execute("SELECT id FROM institution_mpesa_payments WHERE order_id=? AND status IN ('initiating','pending','paid','review') LIMIT 1 FOR UPDATE",[o.id]);
 if(p)throw new Error('A payment is active, paid or under review. Contact the facility/support; stock will not be released while payment is unresolved.');
 if(!o.stock_released){await c.execute('UPDATE institution_medicine_products SET stock_quantity=stock_quantity+? WHERE id=? AND institution_id=?',[o.quantity,o.product_id,o.institution_id]);await c.execute("UPDATE institution_orders SET status='cancelled',stock_released=1 WHERE id=?",[o.id]);}
 await c.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'institution_order_cancelled','institution_order',o.id,req.ip]);
 await c.commit();req.flash('success','Order cancelled and reserved stock released.');
}catch(e){if(c)await c.rollback();req.flash('error',e.message||'Unable to cancel order.');}finally{if(c)c.release();}res.redirect('/marketplace/facility-orders');});
module.exports=router;
