const router=require('express').Router();
const {body,validationResult}=require('express-validator');
const {requireAuth,requireRole}=require('../middleware/auth');
const db=require('../config/db');

router.use(requireAuth);
router.get('/',async(req,res,next)=>{
 try{
  const q=String(req.query.q||'').trim().slice(0,100);
  const params=[];
  let where="p.status='active' AND ph.approval_status='approved'";
  if(q){where+=" AND (p.name LIKE ? OR p.description LIKE ? OR ph.name LIKE ?)";params.push('%'+q+'%','%'+q+'%','%'+q+'%');}
  const [products]=await db.execute(
   `SELECT p.id,p.name,p.description,p.price,p.stock_quantity,p.requires_prescription,ph.name AS pharmacy_name,ph.address AS pharmacy_address
    FROM medicine_products p JOIN pharmacies ph ON ph.id=p.pharmacy_id
    WHERE ${where} ORDER BY p.created_at DESC LIMIT 60`,params);
  res.render('marketplace/index',{title:'Medicine marketplace',products,search:q});
 }catch(err){next(err);}
});
router.get('/orders',requireRole('patient'),async(req,res,next)=>{
 try{
  const [orders]=await db.execute(
   `SELECT o.id,o.total_amount,o.status,o.delivery_address,o.created_at,ph.name AS pharmacy_name,
    GROUP_CONCAT(CONCAT(i.product_name,' × ',i.quantity) SEPARATOR ', ') AS items
    FROM medicine_orders o JOIN pharmacies ph ON ph.id=o.pharmacy_id
    JOIN medicine_order_items i ON i.order_id=o.id
    WHERE o.patient_id=? GROUP BY o.id ORDER BY o.created_at DESC LIMIT 50`,[req.session.user.id]);
  res.render('marketplace/orders',{title:'My medicine orders',orders});
 }catch(err){next(err);}
});
router.post('/orders',requireRole('patient'),[
 body('product_id').isInt({min:1}),
 body('quantity').isInt({min:1,max:10}),
 body('delivery_address').trim().isLength({min:5,max:255})
],async(req,res,next)=>{
 const errors=validationResult(req);
 if(!errors.isEmpty()){req.flash('error','Check the medicine, quantity and delivery address.');return res.redirect('/marketplace');}
 let conn;
 try{
  conn=await db.getConnection();await conn.beginTransaction();
  const [rows]=await conn.execute(
   `SELECT p.id,p.name,p.price,p.stock_quantity,p.requires_prescription,p.pharmacy_id,ph.approval_status
    FROM medicine_products p JOIN pharmacies ph ON ph.id=p.pharmacy_id
    WHERE p.id=? AND p.status='active' FOR UPDATE`,[req.body.product_id]);
  if(!rows.length||rows[0].approval_status!=='approved')throw new Error('This product is no longer available.');
  const product=rows[0],quantity=Number(req.body.quantity);
  if(product.requires_prescription)throw new Error('This medicine requires a valid prescription. Prescription-enabled ordering will be added after the secure prescription review workflow is ready.');
  if(product.stock_quantity<quantity)throw new Error('There is not enough stock for the quantity requested.');
  const total=Number(product.price)*quantity;
  const [order]=await conn.execute(
   "INSERT INTO medicine_orders(patient_id,pharmacy_id,total_amount,status,delivery_address,customer_note) VALUES(?,?,?,'pending',?,?)",
   [req.session.user.id,product.pharmacy_id,total,req.body.delivery_address.trim(),String(req.body.customer_note||'').trim().slice(0,500)||null]);
  await conn.execute(
   'INSERT INTO medicine_order_items(order_id,product_id,product_name,quantity,unit_price,subtotal,requires_prescription) VALUES(?,?,?,?,?,?,?)',
   [order.insertId,product.id,product.name,quantity,product.price,total,0]);
  await conn.execute('UPDATE medicine_products SET stock_quantity=stock_quantity-? WHERE id=?',[quantity,product.id]);
  await conn.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)',
   [req.session.user.id,'medicine_order_placed','medicine_order',order.insertId,req.ip]);
  await conn.commit();
  req.flash('success','Your order request has been sent to the pharmacy. It is pending confirmation; no payment has been taken.');
  res.redirect('/marketplace/orders');
 }catch(err){if(conn)await conn.rollback();req.flash('error',err.message||'Could not place the order.');res.redirect('/marketplace');}
 finally{if(conn)conn.release();}
});
module.exports=router;
