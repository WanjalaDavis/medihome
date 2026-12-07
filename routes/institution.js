const router=require('express').Router();
const {body,validationResult}=require('express-validator');
const {requireAuth,requireRole}=require('../middleware/auth');
const db=require('../config/db');
const multer=require('multer');
const path=require('path'),fs=require('fs'),crypto=require('crypto');
const uploadDir=path.join(__dirname,'..','storage','institution-documents');fs.mkdirSync(uploadDir,{recursive:true});
const medicalDocRoot=path.join(__dirname,'..','storage','medical-documents');
const medicineImages=require('../services/medicine-images');
const upload=multer({storage:multer.diskStorage({destination:uploadDir,filename:(_r,f,cb)=>cb(null,crypto.randomUUID()+path.extname(f.originalname).toLowerCase())}),limits:{fileSize:5*1024*1024},fileFilter:(_r,f,cb)=>{const ok={'application/pdf':['.pdf'],'image/jpeg':['.jpg','.jpeg'],'image/png':['.png']};cb(ok[f.mimetype]?.includes(path.extname(f.originalname).toLowerCase())?null:new Error('Upload a PDF, JPG or PNG document only.'),!!ok[f.mimetype]?.includes(path.extname(f.originalname).toLowerCase()));}});
async function facilityFor(userId){const [[f]]=await db.execute("SELECT * FROM institutions WHERE owner_user_id=? AND approval_status='approved' ORDER BY id DESC LIMIT 1",[userId]);return f||null;}
async function loadInstitution(req,res,next){try{req.facility=await facilityFor(req.session.user.id);if(!req.facility)return res.status(403).render('error',{title:'Institution approval required',message:'Only an approved institution administrator can access this workspace.'});res.locals.facility=req.facility;next();}catch(e){next(e);}}
const admin=[requireAuth,requireRole('institution'),loadInstitution];
const safeId=v=>/^\d+$/.test(String(v||''));
const distanceKm=(a,b,c,d)=>{if([a,b,c,d].some(v=>v===null||v===undefined||!Number.isFinite(Number(v))))return null;const rad=x=>Number(x)*Math.PI/180,dl=rad(c-a),dn=rad(d-b),x=Math.sin(dl/2)**2+Math.cos(rad(a))*Math.cos(rad(c))*Math.sin(dn/2)**2;return 6371*2*Math.atan2(Math.sqrt(x),Math.sqrt(1-x));};
const isStaffAvailable=(when,daysValue,start,end)=>{if(!when||!daysValue)return true;let days=daysValue;try{if(typeof days==='string')days=JSON.parse(days);}catch{return false;}const date=new Date(when);if(Number.isNaN(date.getTime()))return false;const day=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][date.getDay()],time=date.toTimeString().slice(0,5);return (!Array.isArray(days)||days.includes(day))&&time>=String(start||'00:00:00').slice(0,5)&&time<=String(end||'23:59:59').slice(0,5);};
const back=(req,res,path='/institution')=>res.redirect(path);
router.use('/institution',...admin);
router.get('/institution',async(req,res,next)=>{try{
 const id=req.facility.id;
 const [[counts]]=await db.execute(`SELECT
 (SELECT COUNT(*) FROM institution_memberships WHERE institution_id=? AND status='approved') staff,
 (SELECT COUNT(*) FROM institution_memberships WHERE institution_id=? AND status='pending') pending_members,
 (SELECT COUNT(*) FROM appointments WHERE institution_id=?) appointments,
 (SELECT COUNT(*) FROM home_visit_requests WHERE institution_id=?) home_visits,
 (SELECT COUNT(*) FROM institution_services WHERE institution_id=? AND status='active') services,
 (SELECT COUNT(*) FROM institution_medicine_products WHERE institution_id=? AND status='active') medicines,
 (SELECT COUNT(*) FROM institution_patient_access WHERE institution_id=? AND status='pending') access_requests`,[id,id,id,id,id,id,id]);
 res.render('institution/dashboard',{title:'Institution command centre',facility:req.facility,counts});
 }catch(e){next(e);}});
router.get('/institution/staff',async(req,res,next)=>{try{
 const id=req.facility.id;
 const [members]=await db.execute(`SELECT m.id,m.profession_snapshot,m.specialization_snapshot,m.registration_number,m.status,m.created_at,u.id AS user_id,u.full_name,u.email,u.phone,pp.verification_status,
 (SELECT COUNT(*) FROM appointments a WHERE a.institution_id=m.institution_id AND a.provider_user_id=m.professional_user_id) AS assigned_appointments,
 (SELECT COUNT(*) FROM home_visit_requests h WHERE h.institution_id=m.institution_id AND h.provider_user_id=m.professional_user_id) AS assigned_home_visits
 FROM institution_memberships m JOIN users u ON u.id=m.professional_user_id LEFT JOIN professional_profiles pp ON pp.user_id=u.id
 WHERE m.institution_id=? ORDER BY FIELD(m.status,'pending','approved','rejected','suspended'),m.created_at DESC`,[id]);
 const [invites]=await db.execute('SELECT * FROM institution_staff_invites WHERE institution_id=? ORDER BY created_at DESC LIMIT 100',[id]);
 res.render('institution/staff',{title:'Clinical workforce',facility:req.facility,members,invites});
 }catch(e){next(e);}});
router.post('/institution/staff/invite',upload.single('credential_document'),[
 body('full_name').trim().isLength({min:2,max:120}),body('email').trim().isEmail().normalizeEmail(),
 body('phone').optional({checkFalsy:true}).trim().isLength({min:7,max:25}),
 body('profession').trim().isLength({min:2,max:100}),body('specialization').optional({checkFalsy:true}).trim().isLength({max:120}),body('registration_number').trim().isLength({min:3,max:100}),
 body('regulator').trim().isLength({min:2,max:120})
],async(req,res,next)=>{try{
 if(!validationResult(req).isEmpty()||!req.file){if(req.file)fs.unlink(req.file.path,()=>{});req.flash('error','Enter the professional details and upload their qualification or licence document.');return back(req,res,'/institution/staff');}
 const [[existing]]=await db.execute("SELECT u.id,u.role,pp.profession,pp.specialization,pp.verification_status FROM users u LEFT JOIN professional_profiles pp ON pp.user_id=u.id WHERE LOWER(u.email)=LOWER(?)",[req.body.email]);
 const documentName=path.basename(req.file.path);
 if(existing&&existing.role==='professional'&&existing.verification_status==='verified'){
  await db.execute(`INSERT INTO institution_memberships(institution_id,professional_user_id,profession_snapshot,specialization_snapshot,regulator,registration_number,supporting_document,status)
   VALUES(?,?,?,?,?,?,?,'invited') ON DUPLICATE KEY UPDATE
   status=IF(status IN ('rejected','suspended'),'invited',status),supporting_document=VALUES(supporting_document),registration_number=VALUES(registration_number),regulator=VALUES(regulator)`,
   [req.facility.id,existing.id,existing.profession||req.body.profession.trim(),existing.specialization||req.body.specialization||null,req.body.regulator.trim(),req.body.registration_number.trim(),documentName]);
  await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'institution_professional_invited','institution',req.facility.id,req.ip]);
  req.flash('success','Invitation created for the verified MediHome professional. They must accept it from Professional Workspace → Find an institution before becoming your staff member.');
 }else{
  await db.execute(`INSERT INTO institution_staff_invites(institution_id,full_name,email,phone,profession,specialization,registration_number,regulator,supporting_document,linked_user_id,created_by)
   VALUES(?,?,?,?,?,?,?,?,?,?,?)`,[req.facility.id,req.body.full_name.trim(),req.body.email,req.body.phone||null,req.body.profession.trim(),req.body.specialization||null,req.body.registration_number.trim(),req.body.regulator.trim(),documentName,existing?.id||null,req.session.user.id]);
  req.flash('success',existing?'Professional details saved. This account must complete MediHome professional verification before joining your facility.':'Professional details saved as a pending staff invitation. The person must create and verify their own MediHome account and professional credentials before being added to your active workforce.');
 }
 await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'institution_staff_invited','institution',req.facility.id,req.ip]);
 back(req,res,'/institution/staff');
 }catch(e){if(req.file)fs.unlink(req.file.path,()=>{});next(e);}});
router.post('/institution/memberships/:id/review',[
 body('decision').isIn(['approve','reject']),body('review_note').optional({checkFalsy:true}).trim().isLength({max:500})
],async(req,res,next)=>{const id=req.params.id;try{
 if(!safeId(id)||!validationResult(req).isEmpty())return back(req,res,'/institution/staff');
 const [[m]]=await db.execute(`SELECT m.*,p.verification_status,u.account_status FROM institution_memberships m JOIN professional_profiles p ON p.user_id=m.professional_user_id JOIN users u ON u.id=m.professional_user_id WHERE m.id=? AND m.institution_id=?`,[id,req.facility.id]);
 if(!m||m.status!=='pending'){req.flash('error','Membership request not found or already reviewed.');return back(req,res,'/institution/staff');}
 if(req.body.decision==='approve'&&(m.verification_status!=='verified'||m.account_status!=='active')){req.flash('error','This professional must first pass MediHome credential verification before your institution can approve membership.');return back(req,res,'/institution/staff');}
 await db.execute('UPDATE institution_memberships SET status=?,reviewed_by=?,reviewed_at=NOW(),review_note=? WHERE id=? AND institution_id=? AND status=\'pending\'',[req.body.decision==='approve'?'approved':'rejected',req.session.user.id,String(req.body.review_note||'').trim()||null,id,req.facility.id]);
 await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'institution_membership_'+req.body.decision,'institution_membership',id,req.ip]);
 req.flash('success',req.body.decision==='approve'?'Professional has joined your institution.':'Membership application rejected.');back(req,res,'/institution/staff');
 }catch(e){next(e);}});
router.get('/institution/memberships',async(req,res,next)=>{try{const [rows]=await db.execute(`SELECT m.*,u.full_name,u.email,u.phone,pp.verification_status FROM institution_memberships m JOIN users u ON u.id=m.professional_user_id JOIN professional_profiles pp ON pp.user_id=u.id WHERE m.institution_id=? ORDER BY m.created_at DESC`,[req.facility.id]);res.render('institution/memberships',{title:'Membership applications',facility:req.facility,members:rows});}catch(e){next(e);}});
router.get('/institution/services',async(req,res,next)=>{try{const [services]=await db.execute('SELECT * FROM institution_services WHERE institution_id=? ORDER BY status,category,name',[req.facility.id]);res.render('institution/services',{title:'Facility services',facility:req.facility,services});}catch(e){next(e);}});
router.post('/institution/services',[
 body('name').trim().isLength({min:2,max:180}),body('category').trim().isLength({min:2,max:100}),body('description').optional({checkFalsy:true}).trim().isLength({max:3000}),body('price').isFloat({min:0,max:10000000}),body('duration_minutes').optional({checkFalsy:true}).isInt({min:1,max:1440})
],async(req,res,next)=>{try{if(!validationResult(req).isEmpty()){req.flash('error','Check the service details and price.');return back(req,res,'/institution/services');}await db.execute("INSERT INTO institution_services(institution_id,name,category,description,price,duration_minutes,requires_appointment) VALUES(?,?,?,?,?,?,?)",[req.facility.id,req.body.name.trim(),req.body.category.trim(),req.body.description||null,req.body.price,req.body.duration_minutes||null,req.body.requires_appointment==='1'?1:0]);req.flash('success','Facility service published.');back(req,res,'/institution/services');}catch(e){next(e);}});
router.post('/institution/services/:id/update',[
 body('name').trim().isLength({min:2,max:180}),body('category').trim().isLength({min:2,max:100}),body('price').isFloat({min:0,max:10000000}),body('description').optional({checkFalsy:true}).trim().isLength({max:3000})
],async(req,res,next)=>{try{if(!safeId(req.params.id)||!validationResult(req).isEmpty()){req.flash('error','Check the service name, category and price.');return back(req,res,'/institution/services');}const [r]=await db.execute('UPDATE institution_services SET name=?,category=?,price=?,description=? WHERE id=? AND institution_id=?',[req.body.name.trim(),req.body.category.trim(),req.body.price,req.body.description||null,req.params.id,req.facility.id]);req.flash(r.affectedRows?'success':'error',r.affectedRows?'Service details updated.':'Service not found.');back(req,res,'/institution/services');}catch(e){next(e);}});
router.post('/institution/services/:id/status',async(req,res,next)=>{try{if(!safeId(req.params.id))return back(req,res,'/institution/services');await db.execute("UPDATE institution_services SET status=IF(status='active','inactive','active') WHERE id=? AND institution_id=?",[req.params.id,req.facility.id]);req.flash('success','Service listing updated.');back(req,res,'/institution/services');}catch(e){next(e);}});
router.get('/institution/inventory',async(req,res,next)=>{try{const [products]=await db.execute('SELECT * FROM institution_medicine_products WHERE institution_id=? ORDER BY status,name',[req.facility.id]);res.render('institution/inventory',{title:'Facility medicine inventory',facility:req.facility,products});}catch(e){next(e);}});
router.post('/institution/inventory',medicineImages.upload.single('medicine_image'),[
 body('name').trim().isLength({min:2,max:180}),body('price').isFloat({min:0.01,max:10000000}),body('stock_quantity').isInt({min:0,max:1000000}),body('strength').optional({checkFalsy:true}).trim().isLength({max:80}),body('active_ingredient').optional({checkFalsy:true}).trim().isLength({max:180}),body('dosage_form').optional({checkFalsy:true}).trim().isLength({max:80}),body('manufacturer').optional({checkFalsy:true}).trim().isLength({max:180}),body('description').optional({checkFalsy:true}).trim().isLength({max:3000})
],async(req,res,next)=>{try{if(!validationResult(req).isEmpty()||!req.file){if(req.file)fs.unlink(req.file.path,()=>{});req.flash('error','Provide valid medicine details and a product image (JPG, PNG or WebP, up to 3 MB).');return back(req,res,'/institution/inventory');}await db.execute('INSERT INTO institution_medicine_products(institution_id,name,description,active_ingredient,strength,dosage_form,manufacturer,price,stock_quantity,requires_prescription,image_path) VALUES(?,?,?,?,?,?,?,?,?,?,?)',[req.facility.id,req.body.name.trim(),req.body.description||null,req.body.active_ingredient||null,req.body.strength||null,req.body.dosage_form||null,req.body.manufacturer||null,req.body.price,req.body.stock_quantity,req.body.requires_prescription==='1'?1:0,path.basename(req.file.path)]);req.flash('success','Medicine and product image added to facility inventory.');back(req,res,'/institution/inventory');}catch(e){if(req.file)fs.unlink(req.file.path,()=>{});next(e);}});
router.post('/institution/inventory/:id/update',medicineImages.upload.single('medicine_image'),[
 body('name').trim().isLength({min:2,max:180}),body('price').isFloat({min:0.01,max:10000000}),body('stock_quantity').isInt({min:0,max:1000000}),body('strength').optional({checkFalsy:true}).trim().isLength({max:80}),body('active_ingredient').optional({checkFalsy:true}).trim().isLength({max:180}),body('dosage_form').optional({checkFalsy:true}).trim().isLength({max:80}),body('manufacturer').optional({checkFalsy:true}).trim().isLength({max:180}),body('description').optional({checkFalsy:true}).trim().isLength({max:3000})
],async(req,res,next)=>{try{if(!safeId(req.params.id)||!validationResult(req).isEmpty()){req.flash('error','Check the medicine details, price and stock.');return back(req,res,'/institution/inventory');}const [r]=await db.execute('UPDATE institution_medicine_products SET name=?,active_ingredient=?,strength=?,dosage_form=?,manufacturer=?,description=?,price=?,stock_quantity=?,requires_prescription=?,image_path=COALESCE(?,image_path) WHERE id=? AND institution_id=?',[req.body.name.trim(),req.body.active_ingredient||null,req.body.strength||null,req.body.dosage_form||null,req.body.manufacturer||null,req.body.description||null,req.body.price,req.body.stock_quantity,req.body.requires_prescription==='1'?1:0,req.file?path.basename(req.file.path):null,req.params.id,req.facility.id]);req.flash(r.affectedRows?'success':'error',r.affectedRows?'Medicine details and stock updated.':'Medicine not found.');back(req,res,'/institution/inventory');}catch(e){next(e);}});
router.post('/institution/inventory/:id/status',async(req,res,next)=>{try{if(!safeId(req.params.id))return back(req,res,'/institution/inventory');await db.execute("UPDATE institution_medicine_products SET status=IF(status='active','inactive','active') WHERE id=? AND institution_id=?",[req.params.id,req.facility.id]);req.flash('success','Medicine listing updated.');back(req,res,'/institution/inventory');}catch(e){next(e);}});
router.get('/institution/appointments',async(req,res,next)=>{try{const [rows]=await db.execute(`SELECT a.*,p.full_name AS patient_name,u.full_name AS professional_name,pp.profession,s.name AS service_name FROM appointments a JOIN users p ON p.id=a.patient_id LEFT JOIN users u ON u.id=a.provider_user_id LEFT JOIN professional_profiles pp ON pp.user_id=u.id LEFT JOIN institution_services s ON s.id=a.institution_service_id WHERE a.institution_id=? ORDER BY a.appointment_at DESC LIMIT 200`,[req.facility.id]);const [staff]=await db.execute(`SELECT m.professional_user_id AS id,u.full_name,pp.profession FROM institution_memberships m JOIN users u ON u.id=m.professional_user_id JOIN professional_profiles pp ON pp.user_id=u.id WHERE m.institution_id=? AND m.status='approved' AND pp.verification_status='verified' AND u.account_status='active' ORDER BY u.full_name`,[req.facility.id]);res.render('institution/appointments',{title:'Facility appointments',facility:req.facility,appointments:rows,staff});}catch(e){next(e);}});
router.post('/institution/appointments/:id/assign',async(req,res,next)=>{try{
 if(!safeId(req.params.id)||!safeId(req.body.professional_user_id))return back(req,res,'/institution/appointments');
 const [[appointment]]=await db.execute("SELECT id,appointment_at,status FROM appointments WHERE id=? AND institution_id=? AND status IN ('pending','confirmed')",[req.params.id,req.facility.id]);
 const [[staff]]=await db.execute("SELECT pref.available_days,pref.start_time,pref.end_time FROM institution_memberships m JOIN professional_profiles pp ON pp.user_id=m.professional_user_id JOIN users u ON u.id=m.professional_user_id LEFT JOIN professional_preferences pref ON pref.user_id=u.id WHERE m.institution_id=? AND m.professional_user_id=? AND m.status='approved' AND pp.verification_status='verified' AND u.account_status='active' LIMIT 1",[req.facility.id,req.body.professional_user_id]);
 if(!appointment||!staff||!isStaffAvailable(appointment.appointment_at,staff.available_days,staff.start_time,staff.end_time)){req.flash('error','The appointment or selected staff member is unavailable. Choose an approved, verified member whose working hours cover the appointment.');return back(req,res,'/institution/appointments');}
 const [r]=await db.execute("UPDATE appointments SET provider_user_id=?,assigned_by_institution_user_id=? WHERE id=? AND institution_id=? AND status IN ('pending','confirmed')",[req.body.professional_user_id,req.session.user.id,req.params.id,req.facility.id]);
 req.flash(r.affectedRows?'success':'error',r.affectedRows?'Appointment assigned to the selected verified facility professional.':'Could not assign: confirm the appointment is pending and the professional is an approved, verified facility member.');back(req,res,'/institution/appointments');
 }catch(e){next(e);}});
router.get('/institution/home-visits',async(req,res,next)=>{try{const [visits]=await db.execute(`SELECT h.*,p.full_name AS patient_name,u.full_name AS professional_name,pp.profession FROM home_visit_requests h JOIN users p ON p.id=h.patient_id LEFT JOIN users u ON u.id=h.provider_user_id LEFT JOIN professional_profiles pp ON pp.user_id=u.id WHERE h.institution_id=? ORDER BY h.created_at DESC LIMIT 200`,[req.facility.id]);const [staff]=await db.execute(`SELECT m.professional_user_id AS id,u.full_name,pp.profession,pref.base_latitude,pref.base_longitude,pref.service_radius_km,pref.county,pref.town,pref.accepts_home_visits,pref.available_days,pref.start_time,pref.end_time FROM institution_memberships m JOIN users u ON u.id=m.professional_user_id JOIN professional_profiles pp ON pp.user_id=u.id LEFT JOIN professional_preferences pref ON pref.user_id=u.id WHERE m.institution_id=? AND m.status='approved' AND pp.verification_status='verified' AND u.account_status='active' AND COALESCE(pref.accepts_home_visits,1)=1 ORDER BY u.full_name`,[req.facility.id]);
 const dispatchVisits=visits.map(v=>({...v,eligibleStaff:staff.filter(s=>{const need=String(v.profession_needed||'').toLowerCase(),actual=String(s.profession||'').toLowerCase();if(!(actual===need||actual.includes(need)||need.includes(actual)||need==='other healthcare professional'))return false;if(!isStaffAvailable(v.preferred_at,s.available_days,s.start_time,s.end_time))return false;const km=distanceKm(v.latitude,v.longitude,s.base_latitude,s.base_longitude);if(km!==null)return km<=Number(s.service_radius_km||15);const address=String(v.address||'').toLowerCase();return [s.town,s.county].filter(Boolean).some(a=>address.includes(String(a).toLowerCase()));})}));
 res.render('institution/home-visits',{title:'Home visit dispatch',facility:req.facility,visits:dispatchVisits,staff});}catch(e){next(e);}});
router.post('/institution/home-visits/:id/assign',async(req,res,next)=>{try{
 if(!safeId(req.params.id)||!safeId(req.body.professional_user_id))return back(req,res,'/institution/home-visits');
 const [[visit]]=await db.execute("SELECT id,profession_needed,address,latitude,longitude,preferred_at,status FROM home_visit_requests WHERE id=? AND institution_id=? AND status IN ('pending','matched')",[req.params.id,req.facility.id]);
 const [[staff]]=await db.execute("SELECT pp.profession,pref.base_latitude,pref.base_longitude,pref.service_radius_km,pref.county,pref.town,pref.accepts_home_visits,pref.available_days,pref.start_time,pref.end_time FROM institution_memberships m JOIN professional_profiles pp ON pp.user_id=m.professional_user_id JOIN users u ON u.id=m.professional_user_id LEFT JOIN professional_preferences pref ON pref.user_id=u.id WHERE m.institution_id=? AND m.professional_user_id=? AND m.status='approved' AND pp.verification_status='verified' AND u.account_status='active' LIMIT 1",[req.facility.id,req.body.professional_user_id]);
 if(!visit||!staff||Number(staff.accepts_home_visits??1)!==1)throw new Error('Visit or eligible staff member not found.');
 const need=String(visit.profession_needed||'').toLowerCase(),actual=String(staff.profession||'').toLowerCase();
 if(!(actual===need||actual.includes(need)||need.includes(actual)||need==='other healthcare professional'))throw new Error('The selected professional does not match the requested profession.');
 const km=distanceKm(visit.latitude,visit.longitude,staff.base_latitude,staff.base_longitude);
 if(km!==null&&km>Number(staff.service_radius_km||15))throw new Error('The selected professional is outside their registered home-visit service radius.');
 if(km===null&&!([staff.town,staff.county].filter(Boolean).some(a=>String(visit.address||'').toLowerCase().includes(String(a).toLowerCase()))))throw new Error('The visit location does not match the selected professional service area. Set the professional base location or update their service area.');
 if(visit.preferred_at&&staff.available_days){let days=staff.available_days;if(typeof days==='string')days=JSON.parse(days);const date=new Date(visit.preferred_at),day=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][date.getDay()],time=date.toTimeString().slice(0,5);if(Array.isArray(days)&&!days.includes(day))throw new Error('The visit is outside the professional working days.');if(time<String(staff.start_time||'00:00:00').slice(0,5)||time>String(staff.end_time||'23:59:59').slice(0,5))throw new Error('The visit is outside the professional working hours.');}
 const [r]=await db.execute("UPDATE home_visit_requests SET provider_user_id=?,assigned_by_institution_user_id=?,status='matched',assigned_at=NOW() WHERE id=? AND institution_id=? AND status IN ('pending','matched')",[req.body.professional_user_id,req.session.user.id,req.params.id,req.facility.id]);
 if(!r.affectedRows)throw new Error('This visit was updated by another user. Refresh and try again.');
 await db.execute('INSERT INTO home_visit_events(visit_id,actor_user_id,event_type,event_note) VALUES(?,?,?,?)',[req.params.id,req.session.user.id,'institution_assigned','Institution assigned the visit to a verified, available facility professional.']);
 await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'institution_home_visit_assigned','home_visit_request',req.params.id,req.ip]);
 req.flash('success','Home visit assigned to an available, verified facility professional. They must accept it before the patient visit is confirmed.');back(req,res,'/institution/home-visits');
 }catch(e){req.flash('error',e.message||'Could not assign this visit.');back(req,res,'/institution/home-visits');}});
router.get('/institution/patient-access',async(req,res,next)=>{try{const [rows]=await db.execute(`SELECT a.*,p.full_name AS patient_name,p.email AS patient_email,u.full_name AS requester_name FROM institution_patient_access a JOIN users p ON p.id=a.patient_id JOIN users u ON u.id=a.requested_by WHERE a.institution_id=? ORDER BY a.requested_at DESC LIMIT 200`,[req.facility.id]);res.render('institution/patient-access',{title:'Patient record permissions',facility:req.facility,requests:rows});}catch(e){next(e);}});
router.post('/institution/patient-access',[
 body('patient_email').trim().isEmail().normalizeEmail(),body('purpose').trim().isLength({min:10,max:500})
],async(req,res,next)=>{try{if(!validationResult(req).isEmpty()){req.flash('error','Enter a patient email and a clear clinical reason.');return back(req,res,'/institution/patient-access');}
 const [[patient]]=await db.execute("SELECT id FROM users WHERE LOWER(email)=? AND role IN ('patient','professional') AND account_status='active'",[req.body.patient_email]);
 if(!patient){req.flash('error','No active MediHome patient account was found with that email.');return back(req,res,'/institution/patient-access');}
 const [[existing]]=await db.execute("SELECT id FROM institution_patient_access WHERE institution_id=? AND patient_id=? AND status IN ('pending','approved') AND (expires_at IS NULL OR expires_at>NOW()) LIMIT 1",[req.facility.id,patient.id]);
 if(existing){req.flash('info','Your institution already has an open or active access request for this patient.');return back(req,res,'/institution/patient-access');}
 const [r]=await db.execute("INSERT INTO institution_patient_access(institution_id,patient_id,requested_by,purpose) VALUES(?,?,?,?)",[req.facility.id,patient.id,req.session.user.id,req.body.purpose.trim()]);
 await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'institution_patient_access_requested','institution_patient_access',r.insertId,req.ip]);
 req.flash('success','Access request sent. The patient must approve it before the institution can view any records.');back(req,res,'/institution/patient-access');
 }catch(e){next(e);}});
router.get('/institution/orders',async(req,res,next)=>{try{
 const [orders]=await db.execute(`SELECT o.*,u.full_name AS patient_name,u.phone AS patient_phone FROM institution_orders o JOIN users u ON u.id=o.patient_id WHERE o.institution_id=? ORDER BY o.created_at DESC LIMIT 200`,[req.facility.id]);
 res.render('institution/orders',{title:'Facility medicine orders',facility:req.facility,orders});
}catch(e){next(e);}});
router.post('/institution/orders/:id/status',async(req,res,next)=>{try{
 if(!safeId(req.params.id)||!['processing','ready','completed'].includes(req.body.status))return back(req,res,'/institution/orders');
 const allowed=req.body.status==='processing'?['paid']:req.body.status==='ready'?['paid','processing']:['ready'];
 const [r]=await db.execute('UPDATE institution_orders SET status=? WHERE id=? AND institution_id=? AND status IN ('+allowed.map(()=>'?').join(',')+')',[req.body.status,req.params.id,req.facility.id,...allowed]);
 if(!r.affectedRows){req.flash('error','Order cannot move to that status. Check its current payment and fulfilment state.');return back(req,res,'/institution/orders');}
 await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'institution_order_'+req.body.status,'institution_order',req.params.id,req.ip]);
 req.flash('success','Order fulfilment status updated.');back(req,res,'/institution/orders');
}catch(e){next(e);}});
router.get('/institution/performance',async(req,res,next)=>{try{
 const [staff]=await db.execute(`SELECT m.professional_user_id AS user_id,u.full_name,u.email,m.profession_snapshot,m.status,
  (SELECT COUNT(*) FROM appointments a WHERE a.institution_id=m.institution_id AND a.provider_user_id=m.professional_user_id) AS appointments_total,
  (SELECT COUNT(*) FROM appointments a WHERE a.institution_id=m.institution_id AND a.provider_user_id=m.professional_user_id AND a.status='completed') AS appointments_completed,
  (SELECT COUNT(*) FROM home_visit_requests h WHERE h.institution_id=m.institution_id AND h.provider_user_id=m.professional_user_id) AS visits_total,
  (SELECT COUNT(*) FROM home_visit_requests h WHERE h.institution_id=m.institution_id AND h.provider_user_id=m.professional_user_id AND h.status='completed') AS visits_completed,
  (SELECT ROUND(AVG(f.rating),1) FROM home_visit_feedback f JOIN home_visit_requests h ON h.id=f.visit_id WHERE h.institution_id=m.institution_id AND h.provider_user_id=m.professional_user_id) AS patient_rating
 FROM institution_memberships m JOIN users u ON u.id=m.professional_user_id WHERE m.institution_id=? ORDER BY m.status,u.full_name`,[req.facility.id]);
 const [[totals]]=await db.execute(`SELECT (SELECT COUNT(*) FROM appointments WHERE institution_id=? AND status='completed') appointments_completed,(SELECT COUNT(*) FROM home_visit_requests WHERE institution_id=? AND status='completed') visits_completed,(SELECT COUNT(*) FROM institution_memberships WHERE institution_id=? AND status='approved') active_staff,(SELECT COUNT(*) FROM institution_memberships WHERE institution_id=? AND status='suspended') suspended_staff`,[req.facility.id,req.facility.id,req.facility.id,req.facility.id]);
 res.render('institution/performance',{title:'Workforce performance',facility:req.facility,staff,totals});
}catch(e){next(e);}});
router.post('/institution/staff/:userId/status',async(req,res,next)=>{try{
 if(!safeId(req.params.userId)||!['suspend','reinstate'].includes(req.body.action))return back(req,res,'/institution/performance');
 const from=req.body.action==='suspend'?'approved':'suspended',to=req.body.action==='suspend'?'suspended':'approved';
 const [r]=await db.execute('UPDATE institution_memberships SET status=?,reviewed_by=?,reviewed_at=NOW(),review_note=? WHERE institution_id=? AND professional_user_id=? AND status=?',[to,req.session.user.id,req.body.action==='suspend'?'Membership suspended by institution administrator.':'Membership reinstated by institution administrator.',req.facility.id,req.params.userId,from]);
 if(!r.affectedRows){req.flash('error','Staff membership could not be changed. Refresh the page and check its current status.');return back(req,res,'/institution/performance');}
 await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'institution_staff_'+req.body.action,'institution',req.facility.id,req.ip]);
 req.flash('success',req.body.action==='suspend'?'Staff membership suspended. Existing clinical records remain intact.':'Staff membership reinstated.');back(req,res,'/institution/performance');
}catch(e){next(e);}});
router.get('/institution/profile',async(req,res,next)=>{try{const [[user]]=await db.execute('SELECT full_name,profile_picture FROM users WHERE id=?',[req.session.user.id]);res.render('institution/profile',{title:'Facility profile',facility:req.facility,user});}catch(e){next(e);}});
router.post('/institution/profile',[
 body('name').trim().isLength({min:2,max:180}),body('address').trim().isLength({min:5,max:255}),body('latitude').optional({checkFalsy:true}).isFloat({min:-90,max:90}),body('longitude').optional({checkFalsy:true}).isFloat({min:-180,max:180})
],async(req,res,next)=>{try{if(!validationResult(req).isEmpty()||((!!req.body.latitude)!=(!!req.body.longitude))){req.flash('error','Enter a valid facility name, address and both GPS coordinates together.');return back(req,res,'/institution/profile');}await db.execute('UPDATE institutions SET name=?,address=?,latitude=?,longitude=? WHERE id=?',[req.body.name.trim(),req.body.address.trim(),req.body.latitude||null,req.body.longitude||null,req.facility.id]);await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'institution_profile_updated','institution',req.facility.id,req.ip]);req.flash('success','Facility profile updated.');back(req,res,'/institution/profile');}catch(e){next(e);}});
router.get('/institution/settings',async(req,res)=>{const [[u]]=await db.execute('SELECT email,email_verified_at,phone FROM users WHERE id=?',[req.session.user.id]);res.render('institution/settings',{title:'Institution account settings',facility:req.facility,account:u});});
router.get('/institution/memberships/:id/document',async(req,res,next)=>{try{
 const [[m]]=await db.execute("SELECT supporting_document FROM institution_memberships WHERE id=? AND institution_id=?",[req.params.id,req.facility.id]);
 if(!m?.supporting_document)return res.sendStatus(404);
 const file=path.join(uploadDir,path.basename(m.supporting_document));if(!fs.existsSync(file))return res.sendStatus(404);
 res.type(path.extname(file).toLowerCase()==='.pdf'?'application/pdf':path.extname(file).toLowerCase()==='.png'?'image/png':'image/jpeg');
 res.set('Content-Disposition','inline');res.sendFile(file);
 }catch(e){next(e);}});
router.get('/institution/invites/:id/document',async(req,res,next)=>{try{
 const [[m]]=await db.execute("SELECT supporting_document FROM institution_staff_invites WHERE id=? AND institution_id=?",[req.params.id,req.facility.id]);
 if(!m?.supporting_document)return res.sendStatus(404);
 const file=path.join(uploadDir,path.basename(m.supporting_document));if(!fs.existsSync(file))return res.sendStatus(404);
 res.type(path.extname(file).toLowerCase()==='.pdf'?'application/pdf':path.extname(file).toLowerCase()==='.png'?'image/png':'image/jpeg');
 res.set('Content-Disposition','inline');res.sendFile(file);
 }catch(e){next(e);}});
router.post('/institution/settings/password',async(req,res,next)=>{try{
 const bcrypt=require('bcryptjs');const {current_password,new_password,confirm_password}=req.body;
 if(!current_password||!new_password||new_password.length<10||new_password!==confirm_password){req.flash('error','Use at least 10 characters and make sure both new passwords match.');return res.redirect('/institution/settings');}
 const [[u]]=await db.execute('SELECT password_hash FROM users WHERE id=?',[req.session.user.id]);
 if(!await bcrypt.compare(current_password,u.password_hash)){req.flash('error','Your current password is incorrect.');return res.redirect('/institution/settings');}
 const hash=await bcrypt.hash(new_password,12);await db.execute('UPDATE users SET password_hash=? WHERE id=?',[hash,req.session.user.id]);
 await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'institution_admin_password_changed','institution',req.facility.id,req.ip]);
 req.flash('success','Institution administrator password updated.');res.redirect('/institution/settings');
 }catch(e){next(e);}});
router.get('/institution/patient-records/:patientId',async(req,res,next)=>{try{
 if(!safeId(req.params.patientId))return res.sendStatus(404);
 const [[grant]]=await db.execute("SELECT a.id,a.expires_at,p.full_name FROM institution_patient_access a JOIN users p ON p.id=a.patient_id WHERE a.institution_id=? AND a.patient_id=? AND a.status='approved' AND a.revoked_at IS NULL AND a.expires_at>NOW() LIMIT 1",[req.facility.id,req.params.patientId]);
 if(!grant)return res.status(403).render('error',{title:'Patient consent required',message:'This patient has not approved access for your institution, or their permission has expired or been revoked.'});
 const [records]=await db.execute("SELECT r.id,r.record_type,r.title,r.diagnosis,r.clinical_notes,r.treatment_plan,r.follow_up_at,r.created_at,u.full_name AS author_name FROM medical_records r JOIN users u ON u.id=r.author_user_id WHERE r.patient_id=? ORDER BY r.created_at DESC LIMIT 100",[req.params.patientId]);
 const [documents]=await db.execute("SELECT id,category,title,original_name,mime_type,created_at FROM medical_record_documents WHERE patient_id=? ORDER BY created_at DESC LIMIT 100",[req.params.patientId]);
 const [prescriptions]=await db.execute("SELECT id,status,diagnosis,instructions,created_at,expires_at FROM clinical_prescriptions WHERE patient_id=? ORDER BY created_at DESC LIMIT 50",[req.params.patientId]);
 const [prescriptionItems]=await db.execute("SELECT i.*,p.id AS prescription_id FROM clinical_prescription_items i JOIN clinical_prescriptions p ON p.id=i.prescription_id WHERE p.patient_id=? ORDER BY p.created_at DESC,i.id",[req.params.patientId]);
 const [labs]=await db.execute("SELECT l.id,l.test_name,l.clinical_indication,l.status,l.result_summary,l.created_at,l.reviewed_at,u.full_name AS requested_by_name FROM lab_requests l JOIN users u ON u.id=l.requested_by WHERE l.patient_id=? ORDER BY l.created_at DESC LIMIT 100",[req.params.patientId]);
 await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'institution_viewed_patient_records','patient',req.params.patientId,req.ip]);
 res.render('institution/patient-records',{title:'Authorised patient records',facility:req.facility,patient:grant,records,documents,prescriptions,prescriptionItems,labs});
 }catch(e){next(e);}});
router.get('/institution/patient-records/:patientId/documents/:documentId',async(req,res,next)=>{try{
 if(!safeId(req.params.patientId)||!safeId(req.params.documentId))return res.sendStatus(404);
 const [[grant]]=await db.execute("SELECT id FROM institution_patient_access WHERE institution_id=? AND patient_id=? AND status='approved' AND revoked_at IS NULL AND expires_at>NOW() LIMIT 1",[req.facility.id,req.params.patientId]);
 if(!grant)return res.sendStatus(404);
 const [[doc]]=await db.execute("SELECT * FROM medical_record_documents WHERE id=? AND patient_id=?",[req.params.documentId,req.params.patientId]);
 if(!doc)return res.sendStatus(404);
 const file=path.join(medicalDocRoot,path.basename(doc.storage_name));if(!fs.existsSync(file))return res.sendStatus(404);
 await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'institution_medical_document_viewed','medical_record_document',doc.id,req.ip]);
 res.setHeader('Content-Type',doc.mime_type);res.setHeader('Content-Disposition','attachment; filename="'+path.basename(doc.original_name).replace(/["\\r\\n]/g,'_')+'"');res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');res.sendFile(file,e=>{if(e)next(e);});
 }catch(e){next(e);}});
router.get('/institution/:path',async(req,res)=>res.status(404).render('error',{title:'Institution page not found',message:'This institution workspace page does not exist.'}));
router.get('/provider/institutions',requireAuth,requireRole('professional'),async(req,res,next)=>{try{
 const [rows]=await db.execute(`SELECT i.id,i.name,i.institution_type,i.address,i.registration_number,m.status AS membership_status
 FROM institutions i LEFT JOIN institution_memberships m ON m.institution_id=i.id AND m.professional_user_id=?
 WHERE i.approval_status='approved' ORDER BY i.name LIMIT 200`,[req.session.user.id]);
 res.render('provider/institutions',{title:'Find an institution',institutions:rows});
 }catch(e){next(e);}});
router.post('/provider/institutions/:id/respond',requireAuth,requireRole('professional'),[
 body('decision').isIn(['accept','decline'])
],async(req,res,next)=>{try{
 if(!safeId(req.params.id)||!validationResult(req).isEmpty())return back(req,res,'/provider/institutions');
 const [[profile]]=await db.execute("SELECT verification_status FROM professional_profiles WHERE user_id=?",[req.session.user.id]);
 if(!profile||profile.verification_status!=='verified'){req.flash('error','Your MediHome professional credentials must remain verified to accept an institution invitation.');return back(req,res,'/provider/institutions');}
 const [r]=await db.execute("UPDATE institution_memberships SET status=?,reviewed_by=?,reviewed_at=NOW(),review_note=? WHERE institution_id=? AND professional_user_id=? AND status='invited'",[req.body.decision==='accept'?'approved':'rejected',req.session.user.id,req.body.decision==='accept'?'Invitation accepted by professional.':'Invitation declined by professional.',req.params.id,req.session.user.id]);
 req.flash(r.affectedRows?'success':'error',r.affectedRows?(req.body.decision==='accept'?'You are now a member of this institution.':'Institution invitation declined.'):'No pending invitation was found for this institution.');
 back(req,res,'/provider/institutions');
 }catch(e){next(e);}});
router.post('/provider/institutions/:id/apply',requireAuth,requireRole('professional'),upload.single('credential_document'),[
 body('registration_number').trim().isLength({min:3,max:100}),body('regulator').trim().isLength({min:2,max:120})
],async(req,res,next)=>{try{
 if(!safeId(req.params.id)||!validationResult(req).isEmpty()||!req.file){if(req.file)fs.unlink(req.file.path,()=>{});req.flash('error','Provide your professional registration details and upload supporting credentials.');return back(req,res,'/provider/institutions');}
 const [[p]]=await db.execute("SELECT profession,specialization,regulator,registration_number,verification_status FROM professional_profiles WHERE user_id=?",[req.session.user.id]);
 if(!p||p.verification_status!=='verified'){fs.unlink(req.file.path,()=>{});req.flash('error','Only independently verified professionals can apply to join an institution.');return back(req,res,'/provider/institutions');}
 const [[facility]]=await db.execute("SELECT id FROM institutions WHERE id=? AND approval_status='approved'",[req.params.id]);
 if(!facility){fs.unlink(req.file.path,()=>{});req.flash('error','Institution not found.');return back(req,res,'/provider/institutions');}
 await db.execute(`INSERT INTO institution_memberships(institution_id,professional_user_id,profession_snapshot,specialization_snapshot,regulator,registration_number,supporting_document,status)
 VALUES(?,?,?,?,?,?,?,'pending') ON DUPLICATE KEY UPDATE profession_snapshot=VALUES(profession_snapshot),specialization_snapshot=VALUES(specialization_snapshot),regulator=VALUES(regulator),registration_number=VALUES(registration_number),supporting_document=VALUES(supporting_document),status=IF(status IN ('rejected','suspended'),'pending',status),reviewed_by=NULL,reviewed_at=NULL,review_note=NULL`,
 [facility.id,req.session.user.id,p.profession,p.specialization,req.body.regulator,req.body.registration_number,path.basename(req.file.path)]);
 req.flash('success','Your membership application has been submitted to the institution. Your professional MediHome verification remains separate.');back(req,res,'/provider/institutions');
 }catch(e){if(req.file)fs.unlink(req.file.path,()=>{});next(e);}});
module.exports=router;
