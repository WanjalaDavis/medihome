require('dotenv').config();
const fs=require('fs');
const path=require('path');
const db=require('../config/db');
const imageRoot=path.join(__dirname,'..','storage','medicine-images');
fs.mkdirSync(imageRoot,{recursive:true});
const services=[
 ['General outpatient consultation','Consultation','Clinical assessment for common illnesses and appropriate referral where required.',500,20,1],
 ['Nursing assessment','Consultation','Nursing assessment, vital signs and care planning by an available qualified nurse.',300,20,1],
 ['Blood pressure screening','Other','Blood pressure measurement and counselling on the result.',100,10,0],
 ['Blood glucose screening','Laboratory','Point-of-care blood glucose screening.',200,10,0],
 ['Malaria rapid diagnostic test','Laboratory','Rapid malaria testing subject to availability of approved test kits.',300,20,0],
 ['Wound cleaning and dressing','Other','Basic wound cleaning and dressing by a qualified healthcare worker.',400,30,1],
 ['Injection administration','Other','Injection administration only with a valid prescription and clinical assessment.',200,15,1],
 ['Antenatal care consultation','Maternity','Antenatal assessment and counselling, subject to facility capability.',500,30,1],
 ['Family planning counselling','Maternity','Confidential family planning information and counselling.',300,20,1],
 ['Child wellness assessment','Maternity','Child growth and wellness assessment.',300,20,1],
 ['First aid assessment','Emergency','Initial assessment and first aid within the facility scope, with referral when needed.',500,30,0],
 ['Health education and counselling','Other','Patient education on prevention, hygiene and healthy living.',0,20,0]
];
const medicines=[
 {name:'Paracetamol',ingredient:'Paracetamol',strength:'500 mg',form:'Tablet',price:5,stock:200,rx:0,desc:'Generic paracetamol tablets. Confirm pack size, batch and expiry before dispensing.',color:'#2563eb'},
 {name:'Oral Rehydration Salts (ORS)',ingredient:'Glucose electrolyte solution',strength:'WHO low-osmolarity sachet',form:'Powder for oral solution',price:50,stock:100,rx:0,desc:'ORS sachets for preparation according to the pack instructions.',color:'#0891b2'},
 {name:'Zinc Sulphate',ingredient:'Zinc sulphate',strength:'20 mg',form:'Dispersible tablet',price:10,stock:100,rx:0,desc:'Zinc supplement product. Confirm age-appropriate use and pack instructions.',color:'#0d9488'},
 {name:'Cetirizine',ingredient:'Cetirizine hydrochloride',strength:'10 mg',form:'Tablet',price:10,stock:100,rx:0,desc:'Antihistamine tablets. Check suitability and product label before use.',color:'#7c3aed'},
 {name:'Amoxicillin',ingredient:'Amoxicillin',strength:'500 mg',form:'Capsule',price:25,stock:100,rx:1,desc:'Prescription-only antibiotic. Dispense only after valid prescription review.',color:'#dc2626'},
 {name:'Metronidazole',ingredient:'Metronidazole',strength:'400 mg',form:'Tablet',price:10,stock:100,rx:1,desc:'Prescription medicine. Dispense only after valid prescription review.',color:'#b45309'},
 {name:'Ibuprofen',ingredient:'Ibuprofen',strength:'200 mg',form:'Tablet',price:8,stock:100,rx:0,desc:'Anti-inflammatory medicine. Check contraindications and product labelling.',color:'#ea580c'},
 {name:'Omeprazole',ingredient:'Omeprazole',strength:'20 mg',form:'Capsule',price:15,stock:100,rx:0,desc:'Acid-reducing medicine. Confirm appropriate use with a healthcare professional.',color:'#4f46e5'},
 {name:'Salbutamol inhaler',ingredient:'Salbutamol',strength:'100 mcg per actuation',form:'Metered-dose inhaler',price:450,stock:20,rx:1,desc:'Prescription inhaler. Confirm device, technique and prescription before dispensing.',color:'#0284c7'},
 {name:'Ferrous Sulphate',ingredient:'Ferrous sulphate',strength:'200 mg',form:'Tablet',price:5,stock:150,rx:0,desc:'Iron supplement. Check product label and professional advice for use.',color:'#a16207'},
 {name:'Amlodipine',ingredient:'Amlodipine',strength:'5 mg',form:'Tablet',price:15,stock:100,rx:1,desc:'Prescription blood-pressure medicine. Dispense only against a valid prescription.',color:'#be123c'},
 {name:'Chlorhexidine solution',ingredient:'Chlorhexidine gluconate',strength:'0.05%',form:'Topical solution',price:180,stock:30,rx:0,desc:'Topical antiseptic solution. Use only as directed on the product label.',color:'#059669'}
];
function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));}
function svg(m){
 const label=m.name.length>21?m.name.slice(0,19)+'…':m.name;
 return '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480"><defs><linearGradient id="bg" x2="1" y2="1"><stop stop-color="#f8fafc"/><stop offset="1" stop-color="#e2e8f0"/></linearGradient><linearGradient id="pack" x2="1" y2="1"><stop stop-color="'+m.color+'"/><stop offset="1" stop-color="#0f172a"/></linearGradient><filter id="sh"><feDropShadow dx="0" dy="14" stdDeviation="12" flood-opacity=".16"/></filter></defs><rect width="640" height="480" rx="28" fill="url(#bg)"/><circle cx="520" cy="80" r="90" fill="'+m.color+'" opacity=".08"/><circle cx="100" cy="400" r="100" fill="'+m.color+'" opacity=".07"/><g filter="url(#sh)"><rect x="185" y="72" width="270" height="330" rx="22" fill="#fff"/><rect x="185" y="72" width="270" height="95" rx="22" fill="url(#pack)"/><rect x="185" y="145" width="270" height="22" fill="url(#pack)"/><text x="320" y="128" text-anchor="middle" font-family="Arial,sans-serif" font-size="25" font-weight="700" fill="#fff">MediHome</text><text x="320" y="220" text-anchor="middle" font-family="Arial,sans-serif" font-size="26" font-weight="700" fill="#0f172a">'+esc(label)+'</text><text x="320" y="258" text-anchor="middle" font-family="Arial,sans-serif" font-size="21" fill="#475569">'+esc(m.strength)+'</text><rect x="235" y="286" width="170" height="62" rx="12" fill="'+m.color+'" opacity=".12"/><path d="M300 317h40M320 297v40" stroke="'+m.color+'" stroke-width="10" stroke-linecap="round"/><text x="320" y="380" text-anchor="middle" font-family="Arial,sans-serif" font-size="14" fill="#64748b">ILLUSTRATIVE PACKAGING</text></g></svg>';
}
(async()=>{
 let conn;
 try{
  conn=await db.getConnection();await conn.beginTransaction();
  const [[facility]]=await conn.execute("SELECT id,owner_user_id,name,approval_status FROM institutions WHERE name='MACHWELE KIMWANGA DISPENSARY' ORDER BY id DESC LIMIT 1 FOR UPDATE");
  if(!facility)throw new Error('MACHWELE KIMWANGA DISPENSARY was not found.');
  if(facility.approval_status!=='approved')throw new Error('Facility is not approved; refusing to publish listings.');
  let serviceAdded=0,medicineAdded=0;
  for(const s of services){
   const [[exists]]=await conn.execute('SELECT id FROM institution_services WHERE institution_id=? AND LOWER(name)=LOWER(?) LIMIT 1',[facility.id,s[0]]);
   if(!exists){await conn.execute("INSERT INTO institution_services(institution_id,name,category,description,price,duration_minutes,requires_appointment,status) VALUES(?,?,?,?,?,?,?,'active')",[facility.id,...s]);serviceAdded++;}
  }
  for(let n=0;n<medicines.length;n++){
   const m=medicines[n],file='machwele-kimwanga-'+String(n+1).padStart(2,'0')+'.svg';
   fs.writeFileSync(path.join(imageRoot,file),svg(m),'utf8');
   const [[exists]]=await conn.execute('SELECT id FROM institution_medicine_products WHERE institution_id=? AND LOWER(name)=LOWER(?) LIMIT 1',[facility.id,m.name]);
   if(!exists){await conn.execute("INSERT INTO institution_medicine_products(institution_id,name,description,active_ingredient,strength,dosage_form,price,stock_quantity,requires_prescription,image_path,status) VALUES(?,?,?,?,?,?,?,?,?,?, 'active')",[facility.id,m.name,m.desc,m.ingredient,m.strength,m.form,m.price,m.stock,m.rx,file]);medicineAdded++;}
  }
  const [[pro]]=await conn.execute("SELECT u.id,pp.profession,pp.specialization,pp.regulator,pp.registration_number,pp.licence_document,pp.verification_status,u.account_status FROM users u JOIN professional_profiles pp ON pp.user_id=u.id WHERE u.id=1");
  let staffAdded=0;
  if(pro&&pro.verification_status==='verified'&&pro.account_status==='active'){
   const [[existing]]=await conn.execute('SELECT id,status FROM institution_memberships WHERE institution_id=? AND professional_user_id=?',[facility.id,pro.id]);
   if(!existing){await conn.execute("INSERT INTO institution_memberships(institution_id,professional_user_id,profession_snapshot,specialization_snapshot,regulator,registration_number,supporting_document,status,reviewed_by,reviewed_at,review_note) VALUES(?,?,?,?,?,?,?,'approved',?,NOW(),'Linked using existing MediHome verified professional credentials.')",[facility.id,pro.id,pro.profession,pro.specialization,pro.regulator,pro.registration_number,pro.licence_document,facility.owner_user_id]);staffAdded++;}
   else if(existing.status==='pending'){await conn.execute("UPDATE institution_memberships SET status='approved',reviewed_by=?,reviewed_at=NOW(),review_note='Approved after confirming existing MediHome professional verification.' WHERE id=?",[facility.owner_user_id,existing.id]);staffAdded++;}
  }
  await conn.commit();
  const [[counts]]=await db.execute("SELECT (SELECT COUNT(*) FROM institution_services WHERE institution_id=? AND status='active') services,(SELECT COUNT(*) FROM institution_medicine_products WHERE institution_id=? AND status='active') medicines,(SELECT COUNT(*) FROM institution_memberships WHERE institution_id=? AND status='approved') approved_staff",[facility.id,facility.id,facility.id]);
  console.log(JSON.stringify({facility:facility.name,id:facility.id,serviceAdded,medicineAdded,staffAdded,totals:counts,illustrativeImages:medicines.length},null,2));
 }catch(e){if(conn)await conn.rollback();console.error(e);process.exitCode=1;}
 finally{if(conn)conn.release();await db.end();}
})();