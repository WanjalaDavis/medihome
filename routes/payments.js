const router=require('express').Router();
const rateLimit=require('express-rate-limit');
const {body,validationResult}=require('express-validator');
const crypto=require('crypto');
const {requireAuth,requireRole}=require('../middleware/auth');
const db=require('../config/db');
const {notifyUser}=require('../services/notification-mail');
const mpesa=require('../services/mpesa');
const paymentLimiter=rateLimit({windowMs:15*60*1000,limit:5,standardHeaders:'draft-7',legacyHeaders:false,message:'Too many payment attempts. Please wait before trying again.'});
function callbackAck(res){return res.status(200).json({ResultCode:0,ResultDesc:'Accepted'});}
function toPhone(value){try{return mpesa.normalizeKenyanPhone(value);}catch{return null;}}
router.post('/mpesa/callback/:token',async(req,res)=>{
 if(!mpesa.safeTokenEqual(req.params.token,process.env.MPESA_CALLBACK_TOKEN||''))return res.sendStatus(404);
 const callback=req.body?.Body?.stkCallback,checkoutId=callback?.CheckoutRequestID;
 if(!checkoutId)return callbackAck(res);
 let conn;
 try{
  conn=await db.getConnection();await conn.beginTransaction();
  const [payments]=await conn.execute('SELECT * FROM mpesa_payments WHERE checkout_request_id=? FOR UPDATE',[String(checkoutId)]);
  if(!payments.length){
   const [facilityPayments]=await conn.execute('SELECT * FROM institution_mpesa_payments WHERE checkout_request_id=? FOR UPDATE',[String(checkoutId)]);
   if(facilityPayments.length){
    const payment=facilityPayments[0];
    if(['paid','failed','review'].includes(payment.status)){await conn.commit();return callbackAck(res);}
    const resultCode=Number(callback.ResultCode),description=String(callback.ResultDesc||'M-Pesa callback received').slice(0,500);
    const [[order]]=await conn.execute('SELECT * FROM institution_orders WHERE id=? FOR UPDATE',[payment.order_id]);
    if(!order){await conn.execute("UPDATE institution_mpesa_payments SET status='review',result_description='Order missing; manual reconciliation required.',callback_received_at=NOW() WHERE id=?",[payment.id]);await conn.commit();return callbackAck(res);}
    if(resultCode!==0){
     await conn.execute("UPDATE institution_mpesa_payments SET status='failed',result_code=?,result_description=?,callback_received_at=NOW() WHERE id=?",[resultCode,description,payment.id]);
     if(order.status==='awaiting_payment'){
      if(!order.stock_released)await conn.execute('UPDATE institution_medicine_products SET stock_quantity=stock_quantity+? WHERE id=? AND institution_id=?',[order.quantity,order.product_id,order.institution_id]);
      await conn.execute("UPDATE institution_orders SET status='payment_failed',stock_released=1 WHERE id=?",[order.id]);
     }
     await conn.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id) VALUES(?,?,?,?)",[payment.patient_id,'institution_mpesa_payment_failed','institution_order',order.id]);
     await conn.commit();return callbackAck(res);
    }
    const meta=mpesa.callbackItems(callback),amount=Number(meta.Amount),receipt=String(meta.MpesaReceiptNumber||'').trim().toUpperCase();
    const phone=toPhone(meta.PhoneNumber),expectedPhone=toPhone(payment.phone_number);
    if(!receipt||!Number.isFinite(amount)||amount!==Number(payment.amount)||!phone||phone!==expectedPhone||order.status!=='awaiting_payment'){
     await conn.execute("UPDATE institution_mpesa_payments SET status='review',result_code=0,result_description=?,callback_received_at=NOW() WHERE id=?",[('Facility payment requires manual reconciliation: '+description).slice(0,500),payment.id]);
     await conn.execute("UPDATE institution_orders SET status='review' WHERE id=?",[order.id]);
     await conn.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id) VALUES(?,?,?,?)",[payment.patient_id,'institution_mpesa_payment_requires_review','institution_order',order.id]);
     await conn.commit();return callbackAck(res);
    }
    const [dupes]=await conn.execute('SELECT id FROM mpesa_payments WHERE mpesa_receipt_number=? UNION ALL SELECT id FROM mpesa_subscription_payments WHERE mpesa_receipt_number=? UNION ALL SELECT id FROM institution_mpesa_payments WHERE mpesa_receipt_number=? AND id<>? LIMIT 1',[receipt,receipt,receipt,payment.id]);
    if(dupes.length){await conn.execute("UPDATE institution_mpesa_payments SET status='review',result_description='Duplicate M-Pesa receipt requires reconciliation.',callback_received_at=NOW() WHERE id=?",[payment.id]);await conn.execute("UPDATE institution_orders SET status='review' WHERE id=?",[order.id]);await conn.commit();return callbackAck(res);}
    await conn.execute("UPDATE institution_mpesa_payments SET status='paid',mpesa_receipt_number=?,payer_phone=?,result_code=0,result_description=?,callback_received_at=NOW() WHERE id=?",[receipt,phone,description,payment.id]);
    await conn.execute("UPDATE institution_orders SET status='paid' WHERE id=?",[order.id]);
    await conn.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id) VALUES(?,?,?,?)",[payment.patient_id,'institution_mpesa_payment_confirmed','institution_order',order.id]);
    await conn.commit();return callbackAck(res);
   }
   const [subPayments]=await conn.execute('SELECT * FROM mpesa_subscription_payments WHERE checkout_request_id=? FOR UPDATE',[String(checkoutId)]);
   if(!subPayments.length){await conn.rollback();return callbackAck(res);}
   const payment=subPayments[0];
   if(['paid','failed','review'].includes(payment.status)){await conn.commit();return callbackAck(res);}
   const resultCode=Number(callback.ResultCode),description=String(callback.ResultDesc||'M-Pesa callback received').slice(0,500);
   if(resultCode!==0){
    await conn.execute("UPDATE mpesa_subscription_payments SET status='failed',result_code=?,result_description=?,callback_received_at=NOW() WHERE id=?",[resultCode,description,payment.id]);
    await conn.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id) VALUES(?,?,?,?)',[payment.user_id,'mpesa_subscription_payment_failed','professional_subscription_payment',payment.id]);
    await conn.commit();return callbackAck(res);
   }
   const meta=mpesa.callbackItems(callback),amount=Number(meta.Amount),receipt=String(meta.MpesaReceiptNumber||'').trim().toUpperCase();
   const phone=toPhone(meta.PhoneNumber),expectedPhone=toPhone(payment.phone_number);
   if(!receipt||!Number.isFinite(amount)||amount!==Number(payment.amount)||!phone||phone!==expectedPhone){
    await conn.execute("UPDATE mpesa_subscription_payments SET status='review',result_code=0,result_description=?,callback_received_at=NOW() WHERE id=?",[('Payment callback details require manual reconciliation: '+description).slice(0,500),payment.id]);
    await conn.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id) VALUES(?,?,?,?)',[payment.user_id,'mpesa_subscription_payment_requires_review','professional_subscription_payment',payment.id]);
    await conn.commit();return callbackAck(res);
   }
   const [duplicateOrderReceipt]=await conn.execute('SELECT id FROM mpesa_payments WHERE mpesa_receipt_number=? LIMIT 1',[receipt]);
   const [duplicateSubReceipt]=await conn.execute('SELECT id FROM mpesa_subscription_payments WHERE mpesa_receipt_number=? AND id<>? LIMIT 1',[receipt,payment.id]);
   if(duplicateOrderReceipt.length||duplicateSubReceipt.length){
    await conn.execute("UPDATE mpesa_subscription_payments SET status='review',result_code=0,result_description='Duplicate M-Pesa receipt requires reconciliation.',callback_received_at=NOW() WHERE id=?",[payment.id]);
    await conn.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id) VALUES(?,?,?,?)',[payment.user_id,'mpesa_subscription_payment_duplicate_receipt','professional_subscription_payment',payment.id]);
    await conn.commit();return callbackAck(res);
   }
   const [[plan]]=await conn.execute("SELECT id,code FROM professional_plans WHERE id=? AND is_active=1 FOR UPDATE",[payment.plan_id]);
   const [[profile]]=await conn.execute("SELECT verification_status FROM professional_profiles WHERE user_id=? FOR UPDATE",[payment.user_id]);
   if(!plan||!profile||profile.verification_status!=='verified'){
    await conn.execute("UPDATE mpesa_subscription_payments SET status='review',mpesa_receipt_number=?,result_code=0,result_description='Payment received but the plan or professional verification is not eligible; manual reconciliation required.',callback_received_at=NOW() WHERE id=?",[receipt,payment.id]);
    await conn.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id) VALUES(?,?,?,?)',[payment.user_id,'mpesa_subscription_payment_requires_review','professional_subscription_payment',payment.id]);
    await conn.commit();return callbackAck(res);
   }
   await conn.execute("UPDATE mpesa_subscription_payments SET status='paid',mpesa_receipt_number=?,payer_phone=?,result_code=0,result_description=?,transaction_date=?,callback_received_at=NOW() WHERE id=?",[receipt,phone,description,meta.TransactionDate?String(meta.TransactionDate):null,payment.id]);
   await conn.execute("INSERT INTO professional_subscriptions(user_id,plan_id,status,started_at,ends_at,auto_renew) VALUES(?,?,'active',NOW(),DATE_ADD(NOW(),INTERVAL 1 MONTH),0) ON DUPLICATE KEY UPDATE plan_id=VALUES(plan_id),status='active',started_at=NOW(),ends_at=DATE_ADD(NOW(),INTERVAL 1 MONTH),auto_renew=0",[payment.user_id,payment.plan_id]);
   await conn.execute("UPDATE professional_upgrade_requests SET status='approved' WHERE user_id=? AND requested_plan_id=? AND status IN ('pending','contacted')",[payment.user_id,payment.plan_id]);
   await conn.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id) VALUES(?,?,?,?)',[payment.user_id,'mpesa_subscription_payment_confirmed','professional_subscription_payment',payment.id]);
   await conn.commit();return callbackAck(res);
  }
  const payment=payments[0];
  if(['paid','failed','review'].includes(payment.status)){await conn.commit();return callbackAck(res);}
  const resultCode=Number(callback.ResultCode),description=String(callback.ResultDesc||'M-Pesa callback received').slice(0,500);
  if(resultCode!==0){
   await conn.execute("UPDATE mpesa_payments SET status='failed',result_code=?,result_description=?,callback_received_at=NOW() WHERE id=?",[resultCode,description,payment.id]);
   await conn.execute("UPDATE medicine_orders SET payment_status='failed' WHERE id=? AND payment_status='pending'",[payment.order_id]);
   await conn.execute('INSERT INTO medicine_order_events(order_id,status,title,description,actor_user_id) VALUES(?,?,?,?,NULL)',[payment.order_id,'payment_failed','M-Pesa payment not completed','The payment was not completed. You can retry if the order remains eligible.']);
   await conn.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id) VALUES(NULL,?,?,?)',['mpesa_payment_failed','medicine_order',payment.order_id]);
   await conn.commit();return callbackAck(res);
  }
  const meta=mpesa.callbackItems(callback),amount=Number(meta.Amount),receipt=String(meta.MpesaReceiptNumber||'').trim().toUpperCase();
  const phone=toPhone(meta.PhoneNumber),expectedPhone=toPhone(payment.phone_number);
  if(!receipt||!Number.isFinite(amount)||amount!==Number(payment.amount)||!phone||phone!==expectedPhone){
   await conn.execute("UPDATE mpesa_payments SET status='review',result_code=0,result_description=?,callback_received_at=NOW() WHERE id=?",[('Payment callback details require manual reconciliation: '+description).slice(0,500),payment.id]);
   await conn.execute("UPDATE medicine_orders SET payment_status='review' WHERE id=?",[payment.order_id]);
   await conn.execute('INSERT INTO medicine_order_events(order_id,status,title,description,actor_user_id) VALUES(?,?,?,?,NULL)',[payment.order_id,'payment_review','Payment needs review','The payment details need manual reconciliation. Please do not pay again until support resolves it.']);
   await conn.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id) VALUES(NULL,?,?,?)',['mpesa_payment_requires_review','medicine_order',payment.order_id]);
   await conn.commit();return callbackAck(res);
  }
  const [duplicate]=await conn.execute('SELECT id FROM mpesa_payments WHERE mpesa_receipt_number=? AND id<>? LIMIT 1',[receipt,payment.id]);
  if(duplicate.length){
   await conn.execute("UPDATE mpesa_payments SET status='review',result_code=0,result_description='Duplicate M-Pesa receipt requires reconciliation.',callback_received_at=NOW() WHERE id=?",[payment.id]);
   await conn.execute("UPDATE medicine_orders SET payment_status='review' WHERE id=?",[payment.order_id]);
   await conn.execute('INSERT INTO medicine_order_events(order_id,status,title,description,actor_user_id) VALUES(?,?,?,?,NULL)',[payment.order_id,'payment_review','Payment needs review','A duplicate M-Pesa receipt was received and requires manual reconciliation.']);
   await conn.commit();return callbackAck(res);
  }
  const [orders]=await conn.execute('SELECT id,status FROM medicine_orders WHERE id=? FOR UPDATE',[payment.order_id]);
  if(!orders.length||orders[0].status!=='confirmed'){
   await conn.execute("UPDATE mpesa_payments SET status='review',mpesa_receipt_number=?,result_code=0,result_description='Paid callback received for an order that is no longer awaiting payment; manual reconciliation required.',callback_received_at=NOW() WHERE id=?",[receipt,payment.id]);
   await conn.execute("UPDATE medicine_orders SET payment_status='review' WHERE id=?",[payment.order_id]);
   await conn.commit();return callbackAck(res);
  }
  await conn.execute("UPDATE mpesa_payments SET status='paid',mpesa_receipt_number=?,paid_amount=?,payer_phone=?,result_code=0,result_description=?,transaction_date=?,callback_received_at=NOW() WHERE id=?",[receipt,amount,phone,description,meta.TransactionDate?String(meta.TransactionDate):null,payment.id]);
  await conn.execute("UPDATE medicine_orders SET payment_status='paid' WHERE id=?",[payment.order_id]);
  await conn.execute('INSERT INTO medicine_order_events(order_id,status,title,description,actor_user_id) VALUES(?,?,?,?,NULL)',[payment.order_id,'payment_paid','M-Pesa payment confirmed','Safaricom confirmed the payment. Your order is ready for pharmacy preparation.']);
  await conn.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id) VALUES(NULL,?,?,?)',['mpesa_payment_confirmed','medicine_order',payment.order_id]);
  await conn.commit();
  await notifyUser(payment.patient_id,{subject:'M-Pesa payment confirmed',title:'Your medicine order payment was received',message:'M-Pesa has confirmed payment for order #'+payment.order_id+'. Your order can now proceed to pharmacy preparation.',actionUrl:'/marketplace/orders'});
  return callbackAck(res);
 }catch(err){if(conn)await conn.rollback();console.error('M-Pesa callback processing failed:',err.message);return callbackAck(res);}
 finally{if(conn)conn.release();}
});
router.post('/orders/:id/stk-push',requireAuth,requireRole('patient'),paymentLimiter,[body('phone_number').trim().notEmpty().isLength({max:25})],async(req,res)=>{
 const id=req.params.id;
 if(!/^\d+$/.test(id)){req.flash('error','Invalid order.');return res.redirect('/marketplace/orders');}
 const errors=validationResult(req);
 if(!errors.isEmpty()){req.flash('error','Enter the M-Pesa phone number to receive the payment prompt.');return res.redirect('/marketplace/orders');}
 let phone,conn,paymentId;
 try{
  phone=mpesa.normalizeKenyanPhone(req.body.phone_number);
  if(String(process.env.MPESA_ENABLED||'false').toLowerCase()!=='true')throw new Error('M-Pesa checkout is not enabled yet. Configure Daraja sandbox credentials and a public HTTPS callback first.');
  const c=mpesa.config();
  if(c.env==='production'&&process.env.NODE_ENV!=='production')throw new Error('Production M-Pesa payments can only run in production mode.');
  conn=await db.getConnection();await conn.beginTransaction();
  const [rows]=await conn.execute('SELECT * FROM medicine_orders WHERE id=? AND patient_id=? FOR UPDATE',[id,req.session.user.id]);
  if(!rows.length)throw new Error('Order not found.');
  const order=rows[0];
  if(order.status!=='confirmed')throw new Error('The pharmacy must confirm your order before payment.');
  if(order.payment_status==='paid')throw new Error('This order has already been paid.');
  if(order.payment_status==='review')throw new Error('This payment is under manual review. Do not pay again until MediHome support resolves it.');
  if(order.prescription_status==='pending'||order.prescription_status==='rejected')throw new Error('Your prescription must be approved before payment.');
  const amount=Number(order.total_amount);
  if(!Number.isSafeInteger(amount)||amount<1)throw new Error('This order total must be a whole KES amount before M-Pesa checkout. Ask the pharmacy to correct the price.');
  if(amount>150000)throw new Error('M-Pesa STK Push supports a maximum of KES 150,000 per transaction. Ask the pharmacy to split this order.');
  const [active]=await conn.execute("SELECT id FROM mpesa_payments WHERE order_id=? AND status IN ('initiating','pending') LIMIT 1",[id]);
  if(active.length)throw new Error('A payment prompt is already pending. Check your phone or wait for its result before retrying.');
  const reference='MH'+id+'-'+crypto.randomBytes(3).toString('hex').toUpperCase();
  const [insert]=await conn.execute("INSERT INTO mpesa_payments(order_id,patient_id,amount,phone_number,account_reference,status) VALUES(?,?,?,?,?,'initiating')",[id,req.session.user.id,amount,phone,reference]);
  paymentId=insert.insertId;
  await conn.execute("UPDATE medicine_orders SET payment_status='pending' WHERE id=?",[id]);
  await conn.commit();conn.release();conn=null;
  const response=await mpesa.stkPush({phone,amount,accountReference:reference,description:'MediHome order '+id});
  if(String(response.ResponseCode)!=='0'||!response.CheckoutRequestID)throw new Error(response.ResponseDescription||response.errorMessage||'Safaricom did not accept the STK Push request.');
  await db.execute("UPDATE mpesa_payments SET status='pending',merchant_request_id=?,checkout_request_id=?,response_description=? WHERE id=?",[response.MerchantRequestID||null,response.CheckoutRequestID,String(response.CustomerMessage||response.ResponseDescription||'STK Push sent').slice(0,500),paymentId]);
  await db.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)',[req.session.user.id,'mpesa_stk_push_initiated','medicine_order',id,req.ip]);
  req.flash('success','M-Pesa prompt sent to '+phone+'. Enter your PIN on your phone, then refresh your orders to see the confirmed result.');
  return res.redirect('/marketplace/orders');
 }catch(err){
  if(conn){try{await conn.rollback();}catch{}conn.release();}
  if(paymentId){
   await db.execute("UPDATE mpesa_payments SET status='failed',result_description=? WHERE id=? AND status='initiating'",[String(err.message||'STK Push failed').slice(0,500),paymentId]).catch(()=>{});
   await db.execute("UPDATE medicine_orders SET payment_status='failed' WHERE id=? AND payment_status='pending'",[id]).catch(()=>{});
  }
  req.flash('error',err.message||'Unable to start M-Pesa payment.');
  return res.redirect('/marketplace/orders');
 }
});
router.get('/orders/:id/payment-status',requireAuth,requireRole('patient'),async(req,res,next)=>{
 if(!/^\d+$/.test(req.params.id))return res.sendStatus(404);
 try{const [rows]=await db.execute('SELECT payment_status,status FROM medicine_orders WHERE id=? AND patient_id=?',[req.params.id,req.session.user.id]);if(!rows.length)return res.sendStatus(404);res.json(rows[0]);}catch(err){next(err);}
});
module.exports=router;
