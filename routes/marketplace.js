const router=require('express').Router();
const {body,validationResult}=require('express-validator');
const path=require('path');
const fs=require('fs');
const crypto=require('crypto');
const multer=require('multer');
const {requireAuth,requireRole}=require('../middleware/auth');
const {verifyCsrfToken}=require('../middleware/csrf');
const db=require('../config/db');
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
  const [prescriptions]=await db.execute("SELECT p.id,p.diagnosis,p.created_at,p.expires_at,i.id AS item_id,i.medicine_name,i.strength,i.dosage,i.frequency,i.duration,i.quantity,i.refills,i.instructions FROM clinical_prescriptions p JOIN clinical_prescription_items i ON i.prescription_id=p.id WHERE p.patient_id=? AND p.status='active' AND (p.expires_at IS NULL OR p.expires_at>NOW()) ORDER BY p.created_at DESC,i.id",[req.session.user.id]);
  const rxByMedicine=new Map();for(const rx of prescriptions){const key=(rx.medicine_name+' '+(rx.strength||'')).toLowerCase().replace(/[^a-z0-9]/g,'');if(!rxByMedicine.has(key))rxByMedicine.set(key,[]);rxByMedicine.get(key).push(rx);}
  for(const product of products){const key=product.name.toLowerCase().replace(/[^a-z0-9]/g,'');product.clinicalPrescriptions=rxByMedicine.get(key)||[];}
  res.render('marketplace/index',{title:'Medicine marketplace',products,search:q});
 }catch(err){next(err);}
});

router.get('/orders',requireRole('patient'),async(req,res,next)=>{
 try{
  const [orders]=await db.execute(
   `SELECT o.id,o.total_amount,o.status,o.payment_status,o.delivery_address,o.created_at,o.prescription_status,o.prescription_review_note,
    ph.name AS pharmacy_name,GROUP_CONCAT(CONCAT(i.product_name,' × ',i.quantity) SEPARATOR ', ') AS items
    FROM medicine_orders o JOIN pharmacies ph ON ph.id=o.pharmacy_id
    JOIN medicine_order_items i ON i.order_id=o.id
    WHERE o.patient_id=? GROUP BY o.id ORDER BY o.created_at DESC LIMIT 50`,[req.session.user.id]);
  if(orders.length){
   const ids=orders.map(o=>o.id), marks=ids.map(()=>'?').join(',');
   const [events]=await db.execute('SELECT order_id,status,title,description,created_at FROM medicine_order_events WHERE order_id IN ('+marks+') ORDER BY created_at ASC,id ASC',ids);
   const byOrder=new Map();for(const event of events){if(!byOrder.has(event.order_id))byOrder.set(event.order_id,[]);byOrder.get(event.order_id).push(event);}
   for(const order of orders)order.timeline=byOrder.get(order.id)||[];
  }
  if(orders.length){
   const ids=orders.map(o=>o.id),marks=ids.map(()=>'?').join(',');
   const [deliveries]=await db.execute("SELECT d.order_id,d.status,d.delivery_address,d.delivery_code_enc,u.full_name AS courier_name,u.phone AS courier_phone FROM medicine_deliveries d JOIN users u ON u.id=d.courier_user_id WHERE d.order_id IN ("+marks+")",ids);
   const byId=new Map(deliveries.map(d=>[Number(d.order_id),d]));
   for(const order of orders){order.delivery=byId.get(Number(order.id))||null;if(order.delivery){try{order.delivery.patientCode=decrypt(order.delivery.delivery_code_enc);}catch{order.delivery.patientCode=null;}}}
  }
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
 const [[product]]=await conn.execute("SELECT p.id,p.name,p.price,p.stock_quantity,p.requires_prescription,p.pharmacy_id,ph.approval_status FROM medicine_products p JOIN pharmacies ph ON ph.id=p.pharmacy_id WHERE p.id=? AND p.status='active' FOR UPDATE",[req.body.product_id]);
 if(!product||product.approval_status!=='approved')throw new Error('This product is no longer available from an approved pharmacy.');
 const normalize=v=>String(v||'').toLowerCase().replace(/[^a-z0-9]/g,'');
 if(!product.requires_prescription||normalize(product.name)!==normalize(rxItem.medicine_name+' '+(rxItem.strength||'')))throw new Error('This prescription item does not exactly match the selected prescription-only product and strength.');
 const quantity=Number(req.body.quantity);const [[used]]=await conn.execute("SELECT COALESCE(SUM(i.quantity),0) AS used_quantity FROM medicine_order_items i JOIN medicine_orders o ON o.id=i.order_id WHERE i.clinical_prescription_item_id=? AND o.status<>'cancelled'",[rxItem.id]);const remaining=Math.max(0,Number(rxItem.quantity)-Number(used.used_quantity));if(quantity>remaining)throw new Error('The requested quantity exceeds the remaining prescribed quantity.');if(quantity>product.stock_quantity)throw new Error('Insufficient pharmacy stock.');
 const total=Number(product.price)*quantity;
 const [order]=await conn.execute("INSERT INTO medicine_orders(patient_id,pharmacy_id,total_amount,status,delivery_address,customer_note,prescription_status,clinical_prescription_id,prescription_review_note) VALUES(?,?,?,'pending',?,?,'approved',?,?)",[req.session.user.id,product.pharmacy_id,total,req.body.delivery_address.trim(),String(req.body.customer_note||'').trim().slice(0,500)||null,rxItem.prescription_id,'Clinician-issued prescription linked; pharmacy order confirmation and dispensing remain required.']);
 await conn.execute('INSERT INTO medicine_order_items(order_id,product_id,product_name,quantity,unit_price,subtotal,requires_prescription,clinical_prescription_item_id) VALUES(?,?,?,?,?,?,1,?)',[order.insertId,product.id,product.name,quantity,product.price,total,rxItem.id]);
 await conn.execute('UPDATE medicine_products SET stock_quantity=stock_quantity-? WHERE id=?',[quantity,product.id]);
 await conn.execute('INSERT INTO medicine_order_events(order_id,status,title,description,actor_user_id) VALUES(?,?,?,?,?)',[order.insertId,'pending','Clinician prescription linked','A valid clinician-issued prescription was attached. The pharmacy must confirm the order before payment.',req.session.user.id]);
 await conn.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'clinical_prescription_marketplace_order','medicine_order',order.insertId,req.ip]);
 await conn.commit();req.flash('success','Prescription matched to the pharmacy product. Your order is awaiting pharmacy confirmation.');res.redirect('/marketplace/orders');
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
   `SELECT p.id,p.name,p.price,p.stock_quantity,p.requires_prescription,p.pharmacy_id,ph.approval_status
    FROM medicine_products p JOIN pharmacies ph ON ph.id=p.pharmacy_id
    WHERE p.id=? AND p.status='active' FOR UPDATE`,[req.body.product_id]);
  if(!rows.length||rows[0].approval_status!=='approved')throw new Error('This product is no longer available from an approved pharmacy.');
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
