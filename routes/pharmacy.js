const router=require('express').Router();
const path=require('path');
const fs=require('fs');
const {body,validationResult}=require('express-validator');
const {requireAuth,requireRole}=require('../middleware/auth');
const db=require('../config/db');
router.use(requireAuth,requireRole('pharmacy'));
const prescriptionRoot=path.join(__dirname,'..','storage','prescriptions');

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
   `SELECT o.id,o.total_amount,o.status,o.payment_status,o.delivery_address,o.customer_note,o.created_at,o.prescription_status,
    o.prescription_original_name,o.prescription_mime_type,o.prescription_review_note,
    u.full_name AS patient_name,u.phone AS patient_phone,
    GROUP_CONCAT(CONCAT(i.product_name,' × ',i.quantity) SEPARATOR ', ') AS items,
    MAX(i.requires_prescription) AS has_prescription_item
    FROM medicine_orders o JOIN users u ON u.id=o.patient_id
    JOIN medicine_order_items i ON i.order_id=o.id
    WHERE o.pharmacy_id=? GROUP BY o.id ORDER BY o.created_at DESC LIMIT 100`,[req.pharmacy.id]);
  res.render('pharmacy/orders',{title:'Customer orders',orders,pharmacy:req.pharmacy});
 }catch(err){next(err);}
});
router.get('/orders/:id/prescription',async(req,res,next)=>{
 if(!/^\d+$/.test(req.params.id))return res.sendStatus(404);
 try{
  const [rows]=await db.execute('SELECT prescription_file_path,prescription_mime_type FROM medicine_orders WHERE id=? AND pharmacy_id=? AND prescription_status IN (\'pending\',\'approved\',\'rejected\')',[req.params.id,req.pharmacy.id]);
  if(!rows.length||!rows[0].prescription_file_path)return res.sendStatus(404);
  const filename=path.basename(rows[0].prescription_file_path);
  const filePath=path.join(prescriptionRoot,filename);
  if(!fs.existsSync(filePath))return res.status(404).render('error',{title:'Prescription unavailable',message:'The private prescription file could not be found.'});
  const ext=path.extname(filename).toLowerCase();
  const safeTypes={'.pdf':'application/pdf','.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png'};
  const mime=safeTypes[ext];
  if(!mime||mime!==rows[0].prescription_mime_type)return res.sendStatus(404);
  await db.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)',[req.session.user.id,'prescription_viewed','medicine_order',req.params.id,req.ip]);
  res.setHeader('Content-Type',mime);
  res.setHeader('Content-Disposition',`attachment; filename="prescription-${req.params.id}${ext}"`);
  res.setHeader('Cache-Control','private, no-store, max-age=0');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.sendFile(filePath,err=>{if(err)next(err);});
 }catch(err){next(err);}
});
router.post('/orders/:id/prescription-review',[
 body('decision').isIn(['approve','reject']),
 body('review_note').optional({checkFalsy:true}).trim().isLength({max:500})
],async(req,res,next)=>{
 const id=req.params.id;
 if(!/^\d+$/.test(id)){req.flash('error','Invalid order.');return res.redirect('/pharmacy/orders');}
 const errors=validationResult(req);
 if(!errors.isEmpty()){req.flash('error','Choose a valid review decision.');return res.redirect('/pharmacy/orders');}
 let conn;
 try{
  conn=await db.getConnection();await conn.beginTransaction();
  const [rows]=await conn.execute('SELECT id,status,prescription_status FROM medicine_orders WHERE id=? AND pharmacy_id=? FOR UPDATE',[id,req.pharmacy.id]);
  if(!rows.length||rows[0].prescription_status!=='pending'||rows[0].status!=='pending')throw new Error('This prescription is unavailable or has already been reviewed.');
  const decision=req.body.decision;
  const note=String(req.body.review_note||'').trim().slice(0,500)||null;
  if(decision==='reject'){
   const [items]=await conn.execute('SELECT product_id,quantity FROM medicine_order_items WHERE order_id=?',[id]);
   for(const item of items)await conn.execute('UPDATE medicine_products SET stock_quantity=stock_quantity+? WHERE id=? AND pharmacy_id=?',[item.quantity,item.product_id,req.pharmacy.id]);
   await conn.execute("UPDATE medicine_orders SET prescription_status='rejected',status='cancelled',prescription_reviewed_by=?,prescription_reviewed_at=NOW(),prescription_review_note=? WHERE id=?",[req.session.user.id,note||'Prescription was not approved by the pharmacy.',id]);
  }else{
   await conn.execute("UPDATE medicine_orders SET prescription_status='approved',prescription_reviewed_by=?,prescription_reviewed_at=NOW(),prescription_review_note=? WHERE id=?",[req.session.user.id,note,id]);
  }
  await conn.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)',
   [req.session.user.id,decision==='approve'?'prescription_approved':'prescription_rejected','medicine_order',id,req.ip]);
  await conn.commit();
  req.flash('success',decision==='approve'?'Prescription approved. The order is now eligible for pharmacy confirmation.':'Prescription rejected. The order was cancelled and reserved stock returned.');
 }catch(err){if(conn)await conn.rollback();req.flash('error',err.message||'Unable to review this prescription.');}
 finally{if(conn)conn.release();}
 res.redirect('/pharmacy/orders');
});
router.post('/orders/:id/status',async(req,res,next)=>{
 const id=req.params.id,decision=req.body.decision;
 const allowed=['confirm','cancel','processing','dispatched','completed'];
 if(!/^\d+$/.test(id)||!allowed.includes(decision)){req.flash('error','Invalid order action.');return res.redirect('/pharmacy/orders');}
 let conn;
 try{
  conn=await db.getConnection();await conn.beginTransaction();
  const [rows]=await conn.execute(
   'SELECT o.id,o.status,o.payment_status,o.prescription_status,EXISTS(SELECT 1 FROM medicine_order_items i WHERE i.order_id=o.id AND i.requires_prescription=1) AS has_prescription_item FROM medicine_orders o WHERE o.id=? AND o.pharmacy_id=? FOR UPDATE',
   [id,req.pharmacy.id]);
  if(!rows.length)throw new Error('Order not found.');
  const order=rows[0];let nextStatus=null,action=null;
  if(decision==='confirm'){
   if(order.status!=='pending')throw new Error('Only pending orders can be confirmed.');
   if(Number(order.has_prescription_item)===1&&order.prescription_status!=='approved')throw new Error('This order cannot be confirmed until its prescription has been approved.');
   nextStatus='confirmed';action='medicine_order_confirmed';
  }else if(decision==='cancel'){
   if(!['pending','confirmed'].includes(order.status))throw new Error('Only unfulfilled orders can be cancelled.');
   if(['paid','pending','review'].includes(order.payment_status))throw new Error('This order cannot be cancelled while payment is pending, under review or paid. Contact the platform administrator for payment reconciliation.');
   const [items]=await conn.execute('SELECT product_id,quantity FROM medicine_order_items WHERE order_id=?',[id]);
   for(const item of items)await conn.execute('UPDATE medicine_products SET stock_quantity=stock_quantity+? WHERE id=? AND pharmacy_id=?',[item.quantity,item.product_id,req.pharmacy.id]);
   nextStatus='cancelled';action='medicine_order_cancelled';
  }else if(decision==='processing'){
   if(order.status!=='confirmed'||order.payment_status!=='paid')throw new Error('Only confirmed and fully paid orders can enter preparation.');
   nextStatus='processing';action='medicine_order_processing';
  }else if(decision==='dispatched'){
   if(order.status!=='processing'||order.payment_status!=='paid')throw new Error('Only paid orders being prepared can be dispatched.');
   nextStatus='dispatched';action='medicine_order_dispatched';
  }else if(decision==='completed'){
   if(order.status!=='dispatched'||order.payment_status!=='paid')throw new Error('Only paid, dispatched orders can be completed.');
   nextStatus='completed';action='medicine_order_completed';
  }
  await conn.execute('UPDATE medicine_orders SET status=? WHERE id=?',[nextStatus,id]);
  await conn.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)',[req.session.user.id,action,'medicine_order',id,req.ip]);
  await conn.commit();
  req.flash('success',({confirmed:'Order confirmed. The patient can now pay by M-Pesa.',cancelled:'Order cancelled and reserved stock returned to inventory.',processing:'Order preparation started.',dispatched:'Order marked as dispatched.',completed:'Order marked as completed.'})[nextStatus]);
 }catch(err){if(conn)await conn.rollback();req.flash('error',err.message||'Unable to update this order.');}
 finally{if(conn)conn.release();}
 res.redirect('/pharmacy/orders');
});
module.exports=router;
