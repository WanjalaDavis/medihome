const router=require('express').Router();
const {body,validationResult}=require('express-validator');
const path=require('path');
const fs=require('fs');
const crypto=require('crypto');
const multer=require('multer');
const {requireAuth,requireRole}=require('../middleware/auth');
const {verifyCsrfToken}=require('../middleware/csrf');
const db=require('../config/db');
const {notifyUser}=require('../services/notification-mail');
const {decrypt}=require('../services/delivery-code');

router.use(requireAuth);

const prescriptionRoot=path.join(__dirname,'..','storage','prescriptions');
fs.mkdirSync(prescriptionRoot,{recursive:true});
const prescriptionStorage=multer.diskStorage({
  destination:(_req,_file,cb)=>cb(null,prescriptionRoot),
  filename:(_req,file,cb)=>cb(null,crypto.randomUUID()+path.extname(file.originalname).toLowerCase())
});
const prescriptionUpload=multer({
  storage:prescriptionStorage,
  limits:{fileSize:5*1024*1024,files:1,fields:10,fieldSize:2048},
  fileFilter:(_req,file,cb)=>{
    const allowed={'application/pdf':['.pdf'],'image/jpeg':['.jpg','.jpeg'],'image/png':['.png']};
    const ext=path.extname(file.originalname).toLowerCase();
    if(!allowed[file.mimetype]||!allowed[file.mimetype].includes(ext))return cb(new Error('Upload a PDF, JPG or PNG prescription only.'));
    cb(null,true);
  }
});
function handlePrescriptionUpload(req,res,next){
  prescriptionUpload.single('prescription')(req,res,err=>{
    if(!err)return next();
    req.flash('error',err.code==='LIMIT_FILE_SIZE'?'The prescription must be 5 MB or smaller.':'Upload a valid PDF, JPG or PNG prescription.');
    return res.redirect('/marketplace');
  });
}
async function hasValidPrescriptionSignature(filePath){
  const handle=await fs.promises.open(filePath,'r');
  try{
    const signature=Buffer.alloc(8);
    const read=await handle.read(signature,0,8,0);
    const header=signature.subarray(0,read.bytesRead);
    return header.subarray(0,5).toString()==='%PDF-' ||
      (header[0]===0xff&&header[1]===0xd8&&header[2]===0xff) ||
      (header.length===8&&header.equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])));
  }finally{await handle.close();}
}

const medicineImageRoot=path.join(__dirname,'..','storage','medicine-images');
router.get('/medicine-image/:source/:id',async(req,res,next)=>{try{
 if(!/^\d+$/.test(req.params.id)||!['pharmacy','facility'].includes(req.params.source))return res.sendStatus(404);
 let row;
 if(req.params.source==='pharmacy'){[[row]]=await db.execute("SELECT p.image_path FROM medicine_products p JOIN pharmacies ph ON ph.id=p.pharmacy_id WHERE p.id=? AND p.status='active' AND ph.approval_status='approved'",[req.params.id]);}
 else{[[row]]=await db.execute("SELECT p.image_path FROM institution_medicine_products p JOIN institutions i ON i.id=p.institution_id WHERE p.id=? AND p.status='active' AND i.approval_status='approved'",[req.params.id]);}
 if(!row)return res.sendStatus(404);
 const file=row.image_path&&path.join(medicineImageRoot,path.basename(row.image_path));
 if(!file||!fs.existsSync(file))return res.sendStatus(404);
 res.set('Cache-Control','private, max-age=300');res.type(path.extname(file));res.sendFile(file);
 }catch(e){next(e);}});

router.get('/',async(req,res,next)=>{
 try{
  const q=String(req.query.q||'').trim().slice(0,100),like='%'+q+'%';
  const [products]=await db.execute(`SELECT * FROM (
   SELECT p.id,p.name,p.description,p.active_ingredient,p.strength,p.dosage_form,p.manufacturer,p.price,p.stock_quantity,p.requires_prescription,p.image_path,ph.name AS supplier_name,ph.address AS supplier_address,'pharmacy' AS source
   FROM medicine_products p JOIN pharmacies ph ON ph.id=p.pharmacy_id
   WHERE p.status='active' AND p.stock_quantity>0 AND ph.approval_status='approved'
   UNION ALL
   SELECT p.id,p.name,p.description,p.active_ingredient,p.strength,p.dosage_form,p.manufacturer,p.price,p.stock_quantity,p.requires_prescription,p.image_path,i.name AS supplier_name,i.address AS supplier_address,'facility' AS source
   FROM institution_medicine_products p JOIN institutions i ON i.id=p.institution_id
   WHERE p.status='active' AND p.stock_quantity>0 AND i.approval_status='approved'
  ) catalogue WHERE (?='' OR name LIKE ? OR description LIKE ? OR active_ingredient LIKE ? OR supplier_name LIKE ?)
  ORDER BY name LIMIT 100`,[q,like,like,like,like]);
  const [prescriptions]=await db.execute("SELECT p.id,p.diagnosis,p.created_at,p.expires_at,i.id AS item_id,i.medicine_name,i.strength,i.dosage,i.frequency,i.duration,i.quantity,i.refills,i.instructions FROM clinical_prescriptions p JOIN clinical_prescription_items i ON i.prescription_id=p.id WHERE p.patient_id=? AND p.status='active' AND (p.expires_at IS NULL OR p.expires_at>NOW()) ORDER BY p.created_at DESC,i.id",[req.session.user.id]);
  const norm=v=>String(v||'').toLowerCase().replace(/[^a-z0-9]/g,'');
  for(const product of products){
   product.clinicalPrescriptions=prescriptions.filter(rx=>(norm(rx.medicine_name)===norm(product.name)||norm(rx.medicine_name)===norm(product.active_ingredient))&&(!rx.strength||norm(rx.strength)===norm(product.strength)));
  }
  res.render('marketplace/index',{title:'Medicine marketplace',products,search:q});
 }catch(err){next(err);}
});

router.get('/facilities',requireRole('patient'),async(req,res,next)=>{try{
 const [institutions]=await db.execute("SELECT id,owner_user_id,name,institution_type,address FROM institutions WHERE approval_status='approved' ORDER BY name LIMIT 200");
 const [services]=await db.execute("SELECT s.*,i.name AS institution_name,i.address FROM institution_services s JOIN institutions i ON i.id=s.institution_id WHERE s.status='active' AND i.approval_status='approved' ORDER BY i.name,s.category,s.name LIMIT 500");
 const [medicines]=await db.execute("SELECT p.*,i.name AS institution_name,i.address FROM institution_medicine_products p JOIN institutions i ON i.id=p.institution_id WHERE p.status='active' AND p.stock_quantity>0 AND i.approval_status='approved' ORDER BY i.name,p.name LIMIT 500");
 res.render('marketplace/facilities',{title:'Hospitals and facility services',institutions,services,medicines});
 }catch(e){next(e);}});
router.get('/orders',requireRole('patient'),async(req,res,next)=>{
 try{
  const view=req.query.view==='cancelled'?'cancelled':'active';
  const page=Math.max(1,Math.min(100000,Number.parseInt(req.query.page,10)||1));
  const pageSize=20,offset=(page-1)*pageSize;
  const [[counts]]=await db.execute("SELECT SUM(status<>'cancelled') AS active_count,SUM(status='cancelled') AS cancelled_count FROM medicine_orders WHERE patient_id=?",[req.session.user.id]);
  const total=Number(view==='cancelled'?counts.cancelled_count:counts.active_count)||0;
  const pages=Math.max(1,Math.ceil(total/pageSize));
  const currentPage=Math.min(page,pages),currentOffset=(currentPage-1)*pageSize;
  const statusClause=view==='cancelled'?"o.status='cancelled'":"o.status<>'cancelled'";
  const [orders]=await db.execute(
   `SELECT o.id,o.total_amount,o.status,o.payment_status,o.delivery_address,o.created_at,o.prescription_status,o.prescription_review_note,o.cancellation_reason,o.cancelled_by,o.cancelled_at,canceller.full_name AS cancelled_by_name,
    ph.name AS pharmacy_name,GROUP_CONCAT(CONCAT(i.product_name,' × ',i.quantity) SEPARATOR ', ') AS items
    FROM medicine_orders o JOIN pharmacies ph ON ph.id=o.pharmacy_id
    LEFT JOIN users canceller ON canceller.id=o.cancelled_by
    JOIN medicine_order_items i ON i.order_id=o.id
    WHERE o.patient_id=? AND ${statusClause} GROUP BY o.id ORDER BY o.created_at DESC LIMIT ? OFFSET ?`,[req.session.user.id,pageSize,currentOffset]);
  if(orders.length){
   const ids=orders.map(o=>o.id), marks=ids.map(()=>'?').join(',');
   const [events]=await db.execute('SELECT order_id,status,title,description,created_at FROM medicine_order_events WHERE order_id IN ('+marks+') ORDER BY created_at ASC,id ASC',ids);
   const byOrder=new Map();for(const event of events){if(!byOrder.has(event.order_id))byOrder.set(event.order_id,[]);byOrder.get(event.order_id).push(event);}
   for(const order of orders)order.timeline=byOrder.get(order.id)||[];
   const [deliveries]=await db.execute("SELECT d.order_id,d.status,d.delivery_address,d.delivery_code_enc,u.full_name AS courier_name,u.phone AS courier_phone FROM medicine_deliveries d JOIN users u ON u.id=d.courier_user_id WHERE d.order_id IN ("+marks+")",ids);
   const byId=new Map(deliveries.map(d=>[Number(d.order_id),d]));
   for(const order of orders){order.delivery=byId.get(Number(order.id))||null;if(order.delivery){try{order.delivery.patientCode=decrypt(order.delivery.delivery_code_enc);}catch{order.delivery.patientCode=null;}}}
  }
  res.render('marketplace/orders',{title:view==='cancelled'?'Cancelled medicine orders':'My medicine orders',orders,view,counts:counts||{active_count:0,cancelled_count:0},page:currentPage,pages,total});
 }catch(err){next(err);}
});

router.post('/orders/:id/cancel',requireRole('patient'),[
 body('reason').optional({checkFalsy:true}).trim().isLength({min:3,max:500})
],async(req,res)=>{
 const id=req.params.id;
 if(!/^\d+$/.test(id)||!validationResult(req).isEmpty()){req.flash('error','Enter a valid cancellation reason.');return res.redirect('/marketplace/orders');}
 let conn;
 try{
  conn=await db.getConnection();await conn.beginTransaction();
  const [rows]=await conn.execute('SELECT id,patient_id,pharmacy_id,status,payment_status FROM medicine_orders WHERE id=? AND patient_id=? FOR UPDATE',[id,req.session.user.id]);
  if(!rows.length)throw new Error('Order not found.');
  const order=rows[0];
  if(!['pending','confirmed'].includes(order.status))throw new Error('This order can no longer be cancelled from the patient account.');
  if(['paid','pending','review'].includes(order.payment_status))throw new Error('Payment is paid, pending or under review. Cancellation is locked to protect your payment. Contact MediHome support for assistance.');
  const [activePayments]=await conn.execute("SELECT id FROM mpesa_payments WHERE order_id=? AND status IN ('initiating','pending','review','paid') FOR UPDATE",[id]);
  if(activePayments.length)throw new Error('A payment attempt is active or needs reconciliation. This order cannot be cancelled yet.');
  const [items]=await conn.execute('SELECT product_id,quantity FROM medicine_order_items WHERE order_id=?',[id]);
  for(const item of items)await conn.execute('UPDATE medicine_products SET stock_quantity=stock_quantity+? WHERE id=? AND pharmacy_id=?',[item.quantity,item.product_id,order.pharmacy_id]);
  const reason=String(req.body.reason||'Cancelled by patient before payment.').trim().slice(0,500);
  await conn.execute("UPDATE medicine_orders SET status='cancelled',cancellation_reason=?,cancelled_by=?,cancelled_at=NOW() WHERE id=?",[reason,req.session.user.id,id]);
  await conn.execute('INSERT INTO medicine_order_events(order_id,status,title,description,actor_user_id) VALUES(?,?,?,?,?)',[id,'cancelled','Order cancelled by patient',reason,req.session.user.id]);
  await conn.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)',[req.session.user.id,'medicine_order_cancelled_by_patient','medicine_order',id,req.ip]);
  await conn.commit();
  req.flash('success','Order cancelled. Reserved stock has been returned. The pharmacy can see the cancellation in its order history.');
 }catch(err){if(conn)await conn.rollback();req.flash('error',err.message||'Unable to cancel this order.');}
 finally{if(conn)conn.release();}
 res.redirect('/marketplace/orders');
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
   `SELECT p.id,p.name,p.price,p.stock_quantity,p.requires_prescription,p.pharmacy_id,ph.approval_status,ph.name AS pharmacy_name
    FROM medicine_products p JOIN pharmacies ph ON ph.id=p.pharmacy_id
    WHERE p.id=? AND p.status='active' FOR UPDATE`,[req.body.product_id]);
  if(!rows.length||rows[0].approval_status!=='approved')throw new Error('This product is no longer available.');
  if(String(rows[0].pharmacy_name||'').toUpperCase().includes('TEST ONLY'))throw new Error('This is a demonstration pharmacy listing and cannot accept real orders.');
  const product=rows[0],quantity=Number(req.body.quantity);
  if(product.requires_prescription)throw new Error('This medicine requires a prescription. Use the prescription upload option on its product card.');
  if(product.stock_quantity<quantity)throw new Error('There is not enough stock for the quantity requested.');
  const total=Number(product.price)*quantity;
  const [order]=await conn.execute(
   "INSERT INTO medicine_orders(patient_id,pharmacy_id,total_amount,status,delivery_address,customer_note,prescription_status) VALUES(?,?,?,'pending',?,?,'not_required')",
   [req.session.user.id,product.pharmacy_id,total,req.body.delivery_address.trim(),String(req.body.customer_note||'').trim().slice(0,500)||null]);
  await conn.execute(
   'INSERT INTO medicine_order_items(order_id,product_id,product_name,quantity,unit_price,subtotal,requires_prescription) VALUES(?,?,?,?,?,?,?)',
   [order.insertId,product.id,product.name,quantity,product.price,total,0]);
  await conn.execute('UPDATE medicine_products SET stock_quantity=stock_quantity-? WHERE id=?',[quantity,product.id]);
  await conn.execute('INSERT INTO medicine_order_events(order_id,status,title,description,actor_user_id) VALUES(?,?,?,?,?)',[order.insertId,'pending','Order request received','Your order has been sent to the pharmacy for review.',req.session.user.id]);
  await conn.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)',
   [req.session.user.id,'medicine_order_placed','medicine_order',order.insertId,req.ip]);
  await conn.commit();
  const [[pharmacyOwner]]=await db.execute('SELECT owner_user_id FROM pharmacies WHERE id=?',[product.pharmacy_id]);
  if(pharmacyOwner?.owner_user_id)await notifyUser(pharmacyOwner.owner_user_id,{subject:'New medicine order',title:'A patient placed a medicine order',message:'A new order #'+order.insertId+' is waiting for pharmacy review. Sign in to process the order.',actionUrl:'/pharmacy/orders'});
  req.flash('success','Your order request has been sent to the pharmacy. It is pending confirmation; no payment has been taken.');
  res.redirect('/marketplace/orders');
 }catch(err){if(conn)await conn.rollback();req.flash('error',err.message||'Could not place the order.');res.redirect('/marketplace');}
 finally{if(conn)conn.release();}
});

router.post('/orders/clinical-prescription',requireRole('patient'),[
 body('product_id').isInt({min:1}),body('prescription_item_id').isInt({min:1}),
 body('quantity').isInt({min:1,max:10}),body('delivery_address').trim().isLength({min:5,max:255}),
 body('prescription_consent').equals('yes')
],async(req,res)=>{
 let conn;try{
 if(!validationResult(req).isEmpty())throw new Error('Complete the medicine, quantity, delivery address and consent.');
 conn=await db.getConnection();await conn.beginTransaction();
 const [[rxItem]]=await conn.execute("SELECT i.*,p.id AS prescription_id,p.status AS prescription_status,p.expires_at,p.patient_id,p.provider_user_id,p.consent_recorded_at FROM clinical_prescription_items i JOIN clinical_prescriptions p ON p.id=i.prescription_id WHERE i.id=? AND p.patient_id=? FOR UPDATE",[req.body.prescription_item_id,req.session.user.id]);
 if(!rxItem||rxItem.prescription_status!=='active'||(rxItem.expires_at&&new Date(rxItem.expires_at)<new Date()))throw new Error('The selected clinical prescription is not active or has expired.');
 if(!rxItem.consent_recorded_at)throw new Error('The clinician-issued prescription has no recorded patient-consent event.');
 const [[product]]=await conn.execute("SELECT p.id,p.name,p.price,p.stock_quantity,p.requires_prescription,p.pharmacy_id,ph.approval_status,ph.name AS pharmacy_name FROM medicine_products p JOIN pharmacies ph ON ph.id=p.pharmacy_id WHERE p.id=? AND p.status='active' FOR UPDATE",[req.body.product_id]);
 if(!product||product.approval_status!=='approved')throw new Error('This product is no longer available from an approved pharmacy.');
 if(String(product.pharmacy_name||'').toUpperCase().includes('TEST ONLY'))throw new Error('This is a demonstration pharmacy listing and cannot accept real orders.');
 const normalize=v=>String(v||'').toLowerCase().replace(/[^a-z0-9]/g,'');
 if(!product.requires_prescription||normalize(product.name)!==normalize(rxItem.medicine_name+' '+(rxItem.strength||'')))throw new Error('This prescription item does not exactly match the selected prescription-only product and strength.');
 const quantity=Number(req.body.quantity);const [[used]]=await conn.execute("SELECT COALESCE(SUM(i.quantity),0) AS used_quantity FROM medicine_order_items i JOIN medicine_orders o ON o.id=i.order_id WHERE i.clinical_prescription_item_id=? AND o.status<>'cancelled'",[rxItem.id]);const remaining=Math.max(0,Number(rxItem.quantity)-Number(used.used_quantity));if(quantity>remaining)throw new Error('The requested quantity exceeds the remaining prescribed quantity.');if(quantity>product.stock_quantity)throw new Error('Insufficient pharmacy stock.');
 const total=Number(product.price)*quantity;
 const [order]=await conn.execute("INSERT INTO medicine_orders(patient_id,pharmacy_id,total_amount,status,delivery_address,customer_note,prescription_status,clinical_prescription_id,prescription_review_note) VALUES(?,?,?,'pending',?,?,'approved',?,?)",[req.session.user.id,product.pharmacy_id,total,req.body.delivery_address.trim(),String(req.body.customer_note||'').trim().slice(0,500)||null,rxItem.prescription_id,'Clinician-issued prescription linked; pharmacy order confirmation and dispensing remain required.']);
 await conn.execute('INSERT INTO medicine_order_items(order_id,product_id,product_name,quantity,unit_price,subtotal,requires_prescription,clinical_prescription_item_id) VALUES(?,?,?,?,?,?,1,?)',[order.insertId,product.id,product.name,quantity,product.price,total,rxItem.id]);
 await conn.execute('UPDATE medicine_products SET stock_quantity=stock_quantity-? WHERE id=?',[quantity,product.id]);
 await conn.execute('INSERT INTO medicine_order_events(order_id,status,title,description,actor_user_id) VALUES(?,?,?,?,?)',[order.insertId,'pending','Clinician prescription linked','A valid clinician-issued prescription was attached. The pharmacy must confirm the order before payment.',req.session.user.id]);
 await conn.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'clinical_prescription_marketplace_order','medicine_order',order.insertId,req.ip]);
 await conn.commit();const [[pharmacyOwner]]=await db.execute('SELECT owner_user_id FROM pharmacies WHERE id=?',[product.pharmacy_id]);if(pharmacyOwner?.owner_user_id)await notifyUser(pharmacyOwner.owner_user_id,{subject:'New prescription medicine order',title:'A prescription-linked order needs review',message:'A new order #'+order.insertId+' linked to a clinician-issued prescription is waiting for your pharmacy.',actionUrl:'/pharmacy/orders'});req.flash('success','Prescription matched to the pharmacy product. Your order is awaiting pharmacy confirmation.');res.redirect('/marketplace/orders');
 }catch(e){if(conn)await conn.rollback();req.flash('error',e.message||'Could not create the prescription order.');res.redirect('/marketplace');}finally{if(conn)conn.release();}
});
router.post('/orders/prescription',requireRole('patient'),handlePrescriptionUpload,verifyCsrfToken,[
 body('product_id').isInt({min:1}),
 body('quantity').isInt({min:1,max:10}),
 body('delivery_address').trim().isLength({min:5,max:255}),
 body('prescription_consent').equals('yes')
],async(req,res,next)=>{
 const savedFile=req.file?.path;
 let conn;
 try{
  const errors=validationResult(req);
  if(!errors.isEmpty())throw new Error('Check the medicine, quantity and delivery address.');
  if(!req.file)throw new Error('Attach a valid prescription before submitting this request.');
  if(!await hasValidPrescriptionSignature(savedFile))throw new Error('The uploaded file does not contain a valid PDF, JPG or PNG file signature.');
  conn=await db.getConnection();await conn.beginTransaction();
  const [rows]=await conn.execute(
   `SELECT p.id,p.name,p.price,p.stock_quantity,p.requires_prescription,p.pharmacy_id,ph.approval_status,ph.name AS pharmacy_name
    FROM medicine_products p JOIN pharmacies ph ON ph.id=p.pharmacy_id
    WHERE p.id=? AND p.status='active' FOR UPDATE`,[req.body.product_id]);
  if(!rows.length||rows[0].approval_status!=='approved')throw new Error('This product is no longer available from an approved pharmacy.');
  if(String(rows[0].pharmacy_name||'').toUpperCase().includes('TEST ONLY'))throw new Error('This is a demonstration pharmacy listing and cannot accept real orders.');
  const product=rows[0],quantity=Number(req.body.quantity);
  if(!product.requires_prescription)throw new Error('This product does not require a prescription. Use the ordinary order request instead.');
  if(product.stock_quantity<quantity)throw new Error('There is not enough stock for the quantity requested.');
  const total=Number(product.price)*quantity;
  const [order]=await conn.execute(
   "INSERT INTO medicine_orders(patient_id,pharmacy_id,total_amount,status,delivery_address,customer_note,prescription_status,prescription_file_path,prescription_original_name,prescription_mime_type,prescription_file_size,prescription_consent_at) VALUES(?,?,?,'pending',?,?,'pending',?,?,?,?,NOW())",
   [req.session.user.id,product.pharmacy_id,total,req.body.delivery_address.trim(),String(req.body.customer_note||'').trim().slice(0,500)||null,path.basename(savedFile),path.basename(req.file.originalname).slice(0,255),req.file.mimetype,req.file.size]);
  await conn.execute(
   'INSERT INTO medicine_order_items(order_id,product_id,product_name,quantity,unit_price,subtotal,requires_prescription) VALUES(?,?,?,?,?,?,?)',
   [order.insertId,product.id,product.name,quantity,product.price,total,1]);
  await conn.execute('UPDATE medicine_products SET stock_quantity=stock_quantity-? WHERE id=?',[quantity,product.id]);
  await conn.execute('INSERT INTO medicine_order_events(order_id,status,title,description,actor_user_id) VALUES(?,?,?,?,?)',[order.insertId,'pending','Prescription submitted','Your prescription and order request are awaiting pharmacy review.',req.session.user.id]);
  await conn.execute('INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)',
   [req.session.user.id,'prescription_order_submitted','medicine_order',order.insertId,req.ip]);
  await conn.commit();
  const [[pharmacyOwner]]=await db.execute('SELECT owner_user_id FROM pharmacies WHERE id=?',[product.pharmacy_id]);
  if(pharmacyOwner?.owner_user_id)await notifyUser(pharmacyOwner.owner_user_id,{subject:'Prescription submitted with medicine order',title:'A prescription needs pharmacy review',message:'A new order #'+order.insertId+' includes an uploaded prescription that needs review.',actionUrl:'/pharmacy/orders'});
  req.flash('success','Your prescription and order request were submitted securely. The pharmacy must review the prescription before it can confirm the order.');
  res.redirect('/marketplace/orders');
 }catch(err){
  if(conn)await conn.rollback();
  if(savedFile)fs.unlink(savedFile,()=>{});
  req.flash('error',err.message||'Could not submit the prescription request.');
  res.redirect('/marketplace');
 }finally{if(conn)conn.release();}
});

module.exports=router;
