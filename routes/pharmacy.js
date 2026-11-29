const router=require('express').Router();
const {body,validationResult}=require('express-validator');
const {requireAuth,requireRole}=require('../middleware/auth');
const db=require('../config/db');
router.use(requireAuth,requireRole('pharmacy'));
async function getApprovedPharmacy(userId){
 const [rows]=await db.execute("SELECT id,name FROM pharmacies WHERE owner_user_id=? AND approval_status='approved' LIMIT 1",[userId]);
 return rows[0]||null;
}
router.use(async(req,res,next)=>{
 try{req.pharmacy=await getApprovedPharmacy(req.session.user.id);if(!req.pharmacy)return res.status(403).render('error',{title:'Pharmacy approval required',message:'Your pharmacy must be approved before you can manage medicines and orders.'});next();}
 catch(err){next(err);}
});
router.get('/',(req,res)=>res.redirect('/pharmacy/products'));
router.get('/products',async(req,res,next)=>{
 try{
  const [products]=await db.execute('SELECT * FROM medicine_products WHERE pharmacy_id=? ORDER BY created_at DESC',[req.pharmacy.id]);
  res.render('pharmacy/products',{title:'Medicine inventory',products,pharmacy:req.pharmacy});
 }catch(err){next(err);}
});
router.get('/products/new',(req,res)=>res.render('pharmacy/product-form',{title:'Add medicine',product:null}));
router.post('/products',[
 body('name').trim().isLength({min:2,max:180}),
 body('price').isFloat({min:0.01,max:1000000}),
 body('stock_quantity').isInt({min:0,max:100000}),
 body('description').optional({checkFalsy:true}).trim().isLength({max:2000})
],async(req,res,next)=>{
 const errors=validationResult(req);
 if(!errors.isEmpty()){req.flash('error','Please check the product name, price and stock quantity.');return res.redirect('/pharmacy/products/new');}
 try{
  await db.execute('INSERT INTO medicine_products(pharmacy_id,name,description,price,stock_quantity,requires_prescription,status) VALUES(?,?,?,?,?,?,?)',
   [req.pharmacy.id,req.body.name.trim(),String(req.body.description||'').trim()||null,Number(req.body.price),Number(req.body.stock_quantity),req.body.requires_prescription==='on','active']);
  req.flash('success','Medicine added to your catalogue.');res.redirect('/pharmacy/products');
 }catch(err){next(err);}
});
router.post('/products/:id/update',[
 body('name').trim().isLength({min:2,max:180}),
 body('price').isFloat({min:0.01,max:1000000}),
 body('stock_quantity').isInt({min:0,max:100000}),
 body('status').isIn(['active','inactive'])
],async(req,res,next)=>{
 if(!/^\d+$/.test(req.params.id))return res.sendStatus(404);
 const errors=validationResult(req);
 if(!errors.isEmpty()){req.flash('error','Invalid product update.');return res.redirect('/pharmacy/products');}
 try{
  const [[reserved]]=await db.execute("SELECT COALESCE(SUM(i.quantity),0) AS total FROM medicine_order_items i JOIN medicine_orders o ON o.id=i.order_id WHERE i.product_id=? AND o.status='pending'",[req.params.id]);
  if(Number(req.body.stock_quantity)<Number(reserved.total)){req.flash('error','Stock cannot be reduced below quantities reserved by pending orders.');return res.redirect('/pharmacy/products');}
  const [result]=await db.execute('UPDATE medicine_products SET name=?,description=?,price=?,stock_quantity=?,requires_prescription=?,status=? WHERE id=? AND pharmacy_id=?',
   [req.body.name.trim(),String(req.body.description||'').trim()||null,Number(req.body.price),Number(req.body.stock_quantity),req.body.requires_prescription==='on',req.body.status,req.params.id,req.pharmacy.id]);
  req.flash(result.affectedRows?'success':'error',result.affectedRows?'Medicine details updated.':'Product not found.');res.redirect('/pharmacy/products');
 }catch(err){next(err);}
});
router.get('/orders',async(req,res,next)=>{
 try{
  const [orders]=await db.execute(
   `SELECT o.id,o.total_amount,o.status,o.delivery_address,o.customer_note,o.created_at,u.full_name AS patient_name,u.phone AS patient_phone,
    GROUP_CONCAT(CONCAT(i.product_name,' × ',i.quantity) SEPARATOR ', ') AS items
    FROM medicine_orders o JOIN users u ON u.id=o.patient_id
    JOIN medicine_order_items i ON i.order_id=o.id
    WHERE o.pharmacy_id=? GROUP BY o.id ORDER BY o.created_at DESC LIMIT 100`,[req.pharmacy.id]);
  res.render('pharmacy/orders',{title:'Customer orders',orders,pharmacy:req.pharmacy});
 }catch(err){next(err);}
});
router.post('/orders/:id/status',async(req,res,next)=>{
 const id=req.params.id,decision=req.body.decision;
 if(!/^\d+$/.test(id)||!['confirm','cancel'].includes(decision)){req.flash('error','Invalid order action.');return res.redirect('/pharmacy/orders');}
 let conn;
 try{
  conn=await db.getConnection();await conn.beginTransaction();
  const [rows]=await conn.execute('SELECT id,status FROM medicine_orders WHERE id=? AND pharmacy_id=? FOR UPDATE',[id,req.pharmacy.id]);
  if(!rows.length||rows[0].status!=='pending')throw new Error('This order is unavailable or has already been reviewed.');
  if(decision==='cancel'){
   const [items]=await conn.execute('SELECT product_id,quantity FROM medicine_order_items WHERE order_id=?',[id]);
   for(const item of items)await conn.execute('UPDATE medicine_products SET stock_quantity=stock_quantity+? WHERE id=? AND pharmacy_id=?',[item.quantity,item.product_id,req.pharmacy.id]);
  }
  await conn.execute('UPDATE medicine_orders SET status=? WHERE id=?',[decision==='confirm'?'confirmed':'cancelled',id]);
  await conn.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)',
   [req.session.user.id,'medicine_order_'+(decision==='confirm'?'confirmed':'cancelled'),'medicine_order',id,req.ip]);
  await conn.commit();req.flash('success',decision==='confirm'?'Order confirmed. Coordinate fulfilment with the patient.':'Order cancelled and reserved stock returned to inventory.');
 }catch(err){if(conn)await conn.rollback();req.flash('error',err.message||'Unable to update this order.');}
 finally{if(conn)conn.release();}
 res.redirect('/pharmacy/orders');
});
module.exports=router;
