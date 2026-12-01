require('dotenv').config();
const db=require('../config/db');
(async()=>{try{
 const [[patient]]=await db.execute("SELECT id FROM users WHERE role='patient' ORDER BY id LIMIT 1");
 const patientId=patient?.id||0;
 const [catalogue]=await db.execute(`SELECT * FROM (
  SELECT p.id,p.name,p.description,p.active_ingredient,p.strength,p.dosage_form,p.manufacturer,p.price,p.stock_quantity,p.requires_prescription,p.image_path,ph.name supplier_name,ph.address supplier_address,'pharmacy' source
  FROM medicine_products p JOIN pharmacies ph ON ph.id=p.pharmacy_id WHERE p.status='active' AND p.stock_quantity>0 AND ph.approval_status='approved'
  UNION ALL
  SELECT p.id,p.name,p.description,p.active_ingredient,p.strength,p.dosage_form,p.manufacturer,p.price,p.stock_quantity,p.requires_prescription,p.image_path,i.name supplier_name,i.address supplier_address,'facility' source
  FROM institution_medicine_products p JOIN institutions i ON i.id=p.institution_id WHERE p.status='active' AND p.stock_quantity>0 AND i.approval_status='approved'
 ) catalogue ORDER BY name LIMIT 100`);
 const [rx]=await db.execute("SELECT i.medicine_name,i.strength FROM clinical_prescription_items i JOIN clinical_prescriptions p ON p.id=i.prescription_id WHERE p.patient_id=? AND p.status='active' AND (p.expires_at IS NULL OR p.expires_at>NOW()) ORDER BY p.created_at DESC LIMIT 30",[patientId]);
 const [history]=await db.execute("SELECT id,title,diagnosis,created_at FROM medical_records WHERE patient_id=? ORDER BY created_at DESC LIMIT 5",[patientId]);
 const [previous]=await db.execute("SELECT DISTINCT p.id,p.name,p.price,p.image_path,ph.name supplier_name,'pharmacy' source FROM medicine_order_items oi JOIN medicine_orders o ON o.id=oi.order_id JOIN medicine_products p ON p.id=oi.product_id JOIN pharmacies ph ON ph.id=p.pharmacy_id WHERE o.patient_id=? AND o.status<>'cancelled' AND p.status='active' AND p.stock_quantity>0 AND ph.approval_status='approved' UNION SELECT DISTINCT p.id,p.name,p.price,p.image_path,i.name supplier_name,'facility' source FROM institution_orders o JOIN institution_medicine_products p ON p.id=o.product_id JOIN institutions i ON i.id=p.institution_id WHERE o.patient_id=? AND o.status<>'cancelled' AND p.status='active' AND p.stock_quantity>0 AND i.approval_status='approved' ORDER BY name LIMIT 6",[patientId,patientId]);
 console.log('PASS unified pharmacy + facility catalogue:',catalogue.length);
 console.log('PASS active patient prescriptions:',rx.length,'; recent medical history:',history.length,'; buy-again:',previous.length);
 console.log('PASS medicine images and catalogue metadata are queryable.');
}catch(e){console.error(e);process.exitCode=1;}finally{await db.end();}})();