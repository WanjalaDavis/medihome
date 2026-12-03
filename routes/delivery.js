const router=require('express').Router();
const {requireAuth,requireRole}=require('../middleware/auth');
const db=require('../config/db');
const bcrypt=require('bcryptjs');
const {body,validationResult}=require('express-validator');
router.get('/courier',requireAuth,requireRole('courier'),async(req,res,next)=>{
 try{
  const [deliveries]=await db.execute(`SELECT d.id AS delivery_id,d.order_id,d.status AS delivery_status,d.delivery_address,d.created_at,
   o.total_amount,o.status AS order_status,u.full_name AS patient_name,u.phone AS patient_phone,
   GROUP_CONCAT(CONCAT(i.product_name,' × ',i.quantity) SEPARATOR ', ') AS items
   FROM medicine_deliveries d JOIN medicine_orders o ON o.id=d.order_id JOIN users u ON u.id=o.patient_id
   JOIN medicine_order_items i ON i.order_id=o.id WHERE d.courier_user_id=? AND d.status NOT IN ('delivered','cancelled')
   GROUP BY d.id ORDER BY d.created_at DESC`,[req.session.user.id]);
  const [history]=await db.execute(`SELECT d.id AS delivery_id,d.order_id,d.status AS delivery_status,d.delivery_address,d.created_at,d.delivered_at,o.total_amount,u.full_name AS patient_name,GROUP_CONCAT(CONCAT(i.product_name,' × ',i.quantity) SEPARATOR ', ') AS items FROM medicine_deliveries d JOIN medicine_orders o ON o.id=d.order_id JOIN users u ON u.id=o.patient_id LEFT JOIN medicine_order_items i ON i.order_id=o.id WHERE d.courier_user_id=? AND d.status IN ('delivered','cancelled') GROUP BY d.id ORDER BY COALESCE(d.delivered_at,d.updated_at) DESC LIMIT 30`,[req.session.user.id]);
  const [[totals]]=await db.execute("SELECT COUNT(*) AS total, SUM(status='delivered') AS completed, SUM(status IN ('assigned','picked_up','on_the_way')) AS active FROM medicine_deliveries WHERE courier_user_id=?",[req.session.user.id]);
  res.render('delivery/courier',{title:'Carrier workspace',deliveries,history,totals});
 }catch(e){next(e);}
});
router.post('/courier/:id/location',requireAuth,requireRole('courier'),[
 body('latitude').isFloat({min:-90,max:90}),body('longitude').isFloat({min:-180,max:180}),
 body('accuracy').optional().isFloat({min:0,max:10000})
],async(req,res)=>{
 const errors=validationResult(req);if(!errors.isEmpty())return res.status(400).json({error:'Invalid GPS coordinates.'});
 try{
  const [rows]=await db.execute("SELECT id,status FROM medicine_deliveries WHERE id=? AND courier_user_id=? AND status IN ('picked_up','on_the_way')",[req.params.id,req.session.user.id]);
  if(!rows.length)return res.status(404).json({error:'Active delivery not found.'});
  const [recent]=await db.execute('SELECT recorded_at FROM delivery_locations WHERE delivery_id=? ORDER BY id DESC LIMIT 1',[rows[0].id]);
  if(recent.length&&Date.now()-new Date(recent[0].recorded_at).getTime()<5000)return res.json({ok:true,throttled:true});
  await db.execute('INSERT INTO delivery_locations(delivery_id,latitude,longitude,accuracy_m) VALUES(?,?,?,?)',[rows[0].id,Number(req.body.latitude),Number(req.body.longitude),req.body.accuracy==null?null:Number(req.body.accuracy)]);
  await db.execute('DELETE FROM delivery_locations WHERE delivery_id=? AND recorded_at<NOW()-INTERVAL 2 HOUR',[rows[0].id]);
  res.set('Cache-Control','no-store');res.json({ok:true,recordedAt:new Date().toISOString()});
 }catch(e){console.error('GPS update failed:',e.message);res.status(500).json({error:'Unable to save GPS update.'});}
});
router.post('/courier/:id/status',requireAuth,requireRole('courier'),[
 body('decision').isIn(['pickup','on_the_way','delivered']),body('delivery_code').optional({checkFalsy:true}).isLength({min:6,max:6}).isNumeric()
],async(req,res)=>{
 const errors=validationResult(req);if(!errors.isEmpty()){req.flash('error','Invalid delivery action.');return res.redirect('/courier');}
 let conn;try{
  conn=await db.getConnection();await conn.beginTransaction();
  const [rows]=await conn.execute('SELECT d.*,o.status AS order_status,o.payment_status FROM medicine_deliveries d JOIN medicine_orders o ON o.id=d.order_id WHERE d.id=? AND d.courier_user_id=? FOR UPDATE',[req.params.id,req.session.user.id]);
  if(!rows.length)throw new Error('Delivery not found.');const d=rows[0];let next,title,desc;
  if(req.body.decision==='pickup'){
   if(d.status!=='assigned'||d.order_status!=='processing'||d.payment_status!=='paid')throw new Error('Only assigned, paid and prepared orders can be collected.');
   next='picked_up';title='Courier collected your order';desc='Your courier has collected the order from the pharmacy.';
   await conn.execute('UPDATE medicine_orders SET status=\'dispatched\' WHERE id=?',[d.order_id]);
   await conn.execute('UPDATE medicine_deliveries SET status=?,picked_up_at=NOW() WHERE id=?',[next,d.id]);
  }else if(req.body.decision==='on_the_way'){
   if(!['picked_up','on_the_way'].includes(d.status))throw new Error('Collect the order before starting delivery.');
   next='on_the_way';title='Courier is on the way';desc='Live location updates are available while the courier is sharing GPS.';
   await conn.execute('UPDATE medicine_deliveries SET status=? WHERE id=?',[next,d.id]);
  }else{
   if(!['picked_up','on_the_way'].includes(d.status))throw new Error('This delivery is not ready for handoff.');
   const [users]=await conn.execute('SELECT delivery_code_hash FROM medicine_deliveries WHERE id=?',[d.id]);
   if(!req.body.delivery_code||!(await bcrypt.compare(req.body.delivery_code,users[0].delivery_code_hash)))throw new Error('The patient delivery PIN is incorrect.');
   next='delivered';title='Delivery completed';desc='The patient delivery PIN was verified and the order was handed over.';
   await conn.execute('UPDATE medicine_deliveries SET status=?,delivered_at=NOW() WHERE id=?',[next,d.id]);
   await conn.execute('DELETE FROM delivery_locations WHERE delivery_id=?',[d.id]);
   await conn.execute("UPDATE medicine_orders SET status='completed' WHERE id=?",[d.order_id]);
  }
  await conn.execute('INSERT INTO medicine_order_events(order_id,status,title,description,actor_user_id) VALUES(?,?,?,?,?)',[d.order_id,next,title,desc,req.session.user.id]);
  await conn.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)',[req.session.user.id,'delivery_'+next,'medicine_order',d.order_id,req.ip]);
  await conn.commit();req.flash('success',next==='delivered'?'Delivery confirmed successfully.':'Delivery status updated.');
 }catch(e){if(conn)await conn.rollback();req.flash('error',e.message||'Unable to update delivery.');}
 finally{if(conn)conn.release();}
 res.redirect('/courier');
});
router.get('/marketplace/orders/:id/tracking',requireAuth,requireRole('patient'),async(req,res)=>{
 try{
  const [rows]=await db.execute(`SELECT d.id,d.status,d.delivery_address,d.updated_at,c.full_name AS courier_name,c.phone AS courier_phone
   FROM medicine_deliveries d JOIN medicine_orders o ON o.id=d.order_id JOIN users c ON c.id=d.courier_user_id
   WHERE o.id=? AND o.patient_id=? LIMIT 1`,[req.params.id,req.session.user.id]);
  if(!rows.length)return res.status(404).json({error:'Delivery tracking is not available for this order.'});
  const d=rows[0];let location=null;
  if(['picked_up','on_the_way'].includes(d.status)){
   const [points]=await db.execute('SELECT latitude,longitude,accuracy_m,recorded_at FROM delivery_locations WHERE delivery_id=? ORDER BY id DESC LIMIT 1',[d.id]);
   if(points.length)location=points[0];
  }
  res.set('Cache-Control','no-store');res.json({status:d.status,address:d.delivery_address,courier:{name:d.courier_name,phone:d.courier_phone},location});
 }catch(e){console.error('Patient tracking query failed:',e.message);res.status(500).json({error:'Unable to load delivery tracking.'});}
});
module.exports=router;
