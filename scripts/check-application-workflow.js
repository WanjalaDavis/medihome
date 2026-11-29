require('dotenv').config();
const fs=require('fs');
const path=require('path');
const ejs=require('ejs');
const db=require('../config/db');
(async()=>{
 const root=path.join(__dirname,'..','views');
 const walk=dir=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(x=>x.isDirectory()?walk(path.join(dir,x.name)):[path.join(dir,x.name)]);
 const templates=walk(root).filter(x=>x.endsWith('.ejs'));
 for(const file of templates)ejs.compile(fs.readFileSync(file,'utf8'),{filename:file});
 for(const file of templates){
  const source=fs.readFileSync(file,'utf8');
  const opens=(source.match(/<form\b/gi)||[]).length,closes=(source.match(/<\/form>/gi)||[]).length;
  if(opens!==closes)throw new Error('Unbalanced forms in '+file);
  if(/action="[^"]*<input/i.test(source))throw new Error('Malformed form action in '+file);
  for(const match of source.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/gi)){
   const block=match[0],opening=block.slice(0,block.indexOf('>')+1);
   if(/method="POST"/i.test(opening)&&(block.match(/name="_csrf"/g)||[]).length!==1)throw new Error('POST form must contain exactly one CSRF token in '+file);
  }
 }
 console.log('EJS templates compiled; form actions, balance and CSRF tokens verified:',templates.length);
 const common={title:'Test',currentUser:{id:1,name:'Sample User',email:'sample@example.test',role:'patient'},success:[],error:[],csrfToken:'test-csrf-token'};
 const sampleOrder={id:1,total_amount:250,status:'pending',payment_status:'unpaid',delivery_address:'Test address',created_at:new Date(),prescription_status:'pending',prescription_review_note:null,pharmacy_name:'Sample Pharmacy',items:'Test medicine × 1',customer_note:null,patient_name:'Sample Patient',patient_phone:'0700000000',prescription_original_name:'sample.pdf',prescription_mime_type:'application/pdf',has_prescription_item:1};
 const views=[
  ['applications/index.ejs',{application:null}],
  ['applications/index.ejs',{application:{kind:'pharmacy',status:'pending',created_at:new Date(),review_notes:null}}],
  ['applications/index.ejs',{application:{kind:'pharmacy',status:'approved',created_at:new Date(),review_notes:null}}],
  ['applications/index.ejs',{application:{kind:'pharmacy',status:'record_missing',created_at:new Date(),review_notes:null}}],
  ['admin/index.ejs',{metrics:{users:0,patients:0,professionals:0,pending:0,pharmacies:0,institutions:0,pendingUsers:0,pendingProfessionals:0,pendingPharmacies:0,pendingInstitutions:0},charts:{roles:[0,0,0,0,0],months:[],registrations:[],appointments:[0,0,0,0]},recentUsers:[],professionalQueue:[{id:1,full_name:'Sample Professional',email:'professional@example.test',profession:'Nurse',regulator:'NCK',registration_number:'TEST-1',verification_status:'pending'}],pharmacyQueue:[{id:2,name:'Sample Pharmacy',registration_number:'PH-1'}],institutionQueue:[{id:3,name:'Sample Clinic',category:'clinic',registration_number:'CL-1'}]}],
  ['dashboards/provider.ejs',{role:'professional',providerName:'Sample Practice',stats:{primary:0,secondary:0,tertiary:0},labels:{primary:'Appointments',secondary:'Messages',tertiary:'Consultations'}}],
  ['marketplace/index.ejs',{products:[],search:''}],
  ['marketplace/index.ejs',{products:[{id:1,name:'Sample Rx medicine',description:'Test',price:100,stock_quantity:5,requires_prescription:1,clinicalPrescriptions:[],pharmacy_name:'Sample Pharmacy',pharmacy_address:'Test Town'},{id:2,name:'Sample OTC medicine',description:'Test',price:50,stock_quantity:3,requires_prescription:0,clinicalPrescriptions:[],pharmacy_name:'Sample Pharmacy',pharmacy_address:'Test Town'}],search:''}],
  ['marketplace/orders.ejs',{orders:[]}],
  ['marketplace/orders.ejs',{orders:[sampleOrder]}],
  ['pharmacy/products.ejs',{products:[],pharmacy:{id:1,name:'Sample Pharmacy'}}],
  ['pharmacy/products.ejs',{products:[{id:1,name:'Sample medicine',description:'Test product',price:100,stock_quantity:5,status:'active',requires_prescription:1}],pharmacy:{id:1,name:'Sample Pharmacy'}}],
  ['pharmacy/product-form.ejs',{}],
  ['pharmacy/orders.ejs',{orders:[]}],
  ['pharmacy/orders.ejs',{orders:[sampleOrder]}],
  ['appointments/directory.ejs',{providers:[],search:''}],
  ['appointments/directory.ejs',{providers:[{id:1,full_name:'Sample Professional',profession:'Nurse',specialization:'Community health',regulator:'NCK'}],search:''}],
  ['appointments/mine.ejs',{appointments:[]}],
  ['provider/appointments.ejs',{appointments:[]}],
  ['provider/appointments.ejs',{appointments:[{id:1,patient_name:'Sample Patient',patient_phone:'0700000000',reason:'Test appointment',appointment_at:new Date(),status:'pending'},{id:2,patient_name:'Another Patient',patient_phone:'0700000001',reason:'Follow-up',appointment_at:new Date(),status:'confirmed'}]}]
 ];
 for(const [file,data] of views)await ejs.renderFile(path.join(root,file),{...common,...data});
 console.log('Application, admin, marketplace prescription, pharmacy and appointment views rendered:',views.length);
 const checks=[
  'SELECT COUNT(*) AS total FROM provider_applications',
  "SELECT COUNT(*) AS total FROM provider_applications WHERE kind='professional' AND status IN ('pending','under_review')",
  "SELECT COUNT(*) AS total FROM provider_applications WHERE kind='pharmacy' AND status IN ('pending','under_review')",
  "SELECT COUNT(*) AS total FROM provider_applications WHERE kind='institution' AND status IN ('pending','under_review')",
  "SELECT a.id,u.full_name,u.email,a.profession,a.regulator,a.registration_number,a.status AS verification_status,a.created_at FROM provider_applications a JOIN users u ON u.id=a.user_id WHERE a.kind='professional' AND a.status IN ('pending','under_review') ORDER BY a.created_at ASC LIMIT 10",
  "SELECT a.id,a.organisation_name AS name,a.institution_type AS category,a.registration_number,a.status AS approval_status,a.created_at FROM provider_applications a WHERE a.kind='institution' AND a.status IN ('pending','under_review') ORDER BY a.created_at ASC LIMIT 10",
  "SELECT a.id,a.organisation_name AS name,a.licence_number AS registration_number,a.status AS approval_status,a.created_at FROM provider_applications a WHERE a.kind='pharmacy' AND a.status IN ('pending','under_review') ORDER BY a.created_at ASC LIMIT 10",
  "SELECT p.id,p.name,p.price,p.stock_quantity,p.requires_prescription,ph.name AS pharmacy_name,ph.address AS pharmacy_address FROM medicine_products p JOIN pharmacies ph ON ph.id=p.pharmacy_id WHERE p.status='active' AND ph.approval_status='approved' ORDER BY p.created_at DESC LIMIT 60",
  "SELECT o.id,o.total_amount,o.status,o.payment_status,o.delivery_address,o.created_at,o.prescription_status,o.prescription_review_note,ph.name AS pharmacy_name,GROUP_CONCAT(CONCAT(i.product_name,' × ',i.quantity) SEPARATOR ', ') AS items FROM medicine_orders o JOIN pharmacies ph ON ph.id=o.pharmacy_id JOIN medicine_order_items i ON i.order_id=o.id WHERE o.patient_id=0 GROUP BY o.id ORDER BY o.created_at DESC LIMIT 50",
  "SELECT o.id,o.total_amount,o.status,o.payment_status,o.delivery_address,o.customer_note,o.created_at,o.prescription_status,o.prescription_original_name,o.prescription_mime_type,o.prescription_review_note,u.full_name AS patient_name,u.phone AS patient_phone,GROUP_CONCAT(CONCAT(i.product_name,' × ',i.quantity) SEPARATOR ', ') AS items,MAX(i.requires_prescription) AS has_prescription_item FROM medicine_orders o JOIN users u ON u.id=o.patient_id JOIN medicine_order_items i ON i.order_id=o.id WHERE o.pharmacy_id=0 GROUP BY o.id ORDER BY o.created_at DESC LIMIT 100",
  "SELECT u.id,u.full_name,pp.profession,pp.specialization,pp.regulator FROM users u JOIN professional_profiles pp ON pp.user_id=u.id WHERE u.account_status='active' AND pp.verification_status='verified' ORDER BY u.full_name LIMIT 60",
  "SELECT a.id,a.appointment_at,a.reason,a.status,a.created_at,u.full_name AS provider_name,pp.profession,pp.specialization FROM appointments a LEFT JOIN users u ON u.id=a.provider_user_id LEFT JOIN professional_profiles pp ON pp.user_id=u.id WHERE a.patient_id=0 ORDER BY a.appointment_at DESC LIMIT 60",
  "SELECT a.id,a.appointment_at,a.reason,a.status,a.created_at,u.full_name AS patient_name,u.phone AS patient_phone FROM appointments a JOIN users u ON u.id=a.patient_id WHERE a.provider_user_id=0 ORDER BY a.appointment_at ASC LIMIT 100",
  "SELECT o.id,o.status,o.prescription_status,EXISTS(SELECT 1 FROM medicine_order_items i WHERE i.order_id=o.id AND i.requires_prescription=1) AS has_prescription_item FROM medicine_orders o WHERE o.id=0 FOR UPDATE",
  "SELECT p.id,p.order_id,p.amount,p.phone_number,p.checkout_request_id,p.mpesa_receipt_number,p.status FROM mpesa_payments p WHERE p.order_id=0 ORDER BY p.created_at DESC LIMIT 10",
  "SELECT payment_status FROM medicine_orders WHERE id=0",
 ];
 for(const sql of checks)await db.query(sql);
 console.log('Provider, marketplace, prescription and appointment SQL checks passed:',checks.length);
 await db.end();
})().catch(async err=>{console.error(err);try{await db.end();}catch{}process.exit(1);});
