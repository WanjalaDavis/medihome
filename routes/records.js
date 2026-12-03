const router=require('express').Router();
const {body,validationResult}=require('express-validator');
const {requireAuth,requireRole}=require('../middleware/auth');
const db=require('../config/db');
const {notifyUser}=require('../services/notification-mail');
const TYPES=['consultation','diagnosis','lab_result','progress_note','discharge_summary','other'];
async function verifiedProvider(id){const [rows]=await db.execute("SELECT p.user_id FROM professional_profiles p JOIN users u ON u.id=p.user_id WHERE p.user_id=? AND p.verification_status='verified' AND u.account_status='active' AND u.role='professional'",[id]);return rows.length>0;}
async function activeGrant(patientId,providerId,conn=db){const [rows]=await conn.execute("SELECT id,granted_at,expires_at FROM medical_record_access WHERE patient_id=? AND provider_user_id=? AND revoked_at IS NULL AND expires_at>NOW() ORDER BY id DESC LIMIT 1"+(conn!==db?' FOR UPDATE':''),[patientId,providerId]);return rows[0]||null;}
router.use(requireAuth);
router.post('/access/grant',requireRole('patient'),[body('provider_email').trim().isEmail().normalizeEmail().isLength({max:190})],async(req,res,next)=>{try{
 if(!validationResult(req).isEmpty()){req.flash('error','Enter a valid email address for a verified medical professional.');return res.redirect('/medical-records');}
 const [[provider]]=await db.execute("SELECT u.id,u.full_name FROM users u JOIN professional_profiles p ON p.user_id=u.id WHERE LOWER(u.email)=? AND u.role='professional' AND u.account_status='active' AND p.verification_status='verified' LIMIT 1",[String(req.body.provider_email).trim().toLowerCase()]);
 if(!provider){req.flash('error','No active verified medical professional was found with that email.');return res.redirect('/medical-records');}
 if(Number(provider.id)===Number(req.session.user.id)){req.flash('error','You cannot share your records with yourself.');return res.redirect('/medical-records');}
 const conn=await db.getConnection();try{await conn.beginTransaction();await conn.execute("UPDATE medical_record_access SET revoked_at=NOW() WHERE patient_id=? AND provider_user_id=? AND revoked_at IS NULL",[req.session.user.id,provider.id]);await conn.execute("INSERT INTO medical_record_access(patient_id,provider_user_id,granted_at,expires_at) VALUES(?,?,NOW(),DATE_ADD(NOW(),INTERVAL 90 DAY))",[req.session.user.id,provider.id]);await conn.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'medical_records_access_granted','professional',provider.id,req.ip]);await conn.commit();}catch(e){await conn.rollback();throw e;}finally{conn.release();}
 req.flash('success','You shared your medical records with '+provider.full_name+' for 90 days. You can revoke access at any time.');res.redirect('/medical-records');
 }catch(e){next(e);}});
router.post('/access/:providerId/revoke',requireRole('patient'),async(req,res,next)=>{try{
 if(!/^\d+$/.test(req.params.providerId))return res.redirect('/medical-records');
 const [result]=await db.execute("UPDATE medical_record_access SET revoked_at=NOW() WHERE patient_id=? AND provider_user_id=? AND revoked_at IS NULL",[req.session.user.id,req.params.providerId]);
 if(result.affectedRows)await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'medical_records_access_revoked','professional',req.params.providerId,req.ip]);
 req.flash('success',result.affectedRows?'Professional access has been revoked.':'There was no active access to revoke.');res.redirect('/medical-records');
 }catch(e){next(e);}});
router.get('/provider',requireRole('professional'),async(req,res,next)=>{try{
 if(!await verifiedProvider(req.session.user.id))return res.status(403).render('error',{title:'Verification required',message:'Only active, verified medical professionals can access patient records.'});
 const [patients]=await db.execute("SELECT u.id,u.full_name,u.email,MAX(a.granted_at) AS granted_at,MAX(a.expires_at) AS expires_at,COUNT(DISTINCT r.id) AS record_count FROM medical_record_access a JOIN users u ON u.id=a.patient_id LEFT JOIN medical_records r ON r.patient_id=u.id WHERE a.provider_user_id=? AND a.revoked_at IS NULL AND a.expires_at>NOW() AND u.role='patient' AND u.account_status='active' GROUP BY u.id,u.full_name,u.email ORDER BY MAX(a.granted_at) DESC LIMIT 100",[req.session.user.id]);
 res.render('provider/medical-records',{title:'Authorised patient records',patients});
 }catch(e){next(e);}});
router.get('/provider/:patientId',requireRole('professional'),async(req,res,next)=>{try{
 if(!/^\d+$/.test(req.params.patientId)||!await verifiedProvider(req.session.user.id))return res.sendStatus(404);
 const grant=await activeGrant(req.params.patientId,req.session.user.id);if(!grant)return res.status(403).render('error',{title:'Patient consent required',message:'This patient has not shared their medical records with you, or their permission has expired.'});
 const [[patient]]=await db.execute("SELECT id,full_name FROM users WHERE id=? AND role='patient' AND account_status='active'",[req.params.patientId]);if(!patient)return res.sendStatus(404);
 const [records]=await db.execute("SELECT r.id,r.record_type,r.title,r.diagnosis,r.clinical_notes,r.treatment_plan,r.follow_up_at,r.created_at,r.consent_recorded_at,u.full_name AS author_name FROM medical_records r JOIN users u ON u.id=r.author_user_id WHERE r.patient_id=? ORDER BY r.created_at DESC LIMIT 100",[req.params.patientId]);
 const [labs]=await db.execute("SELECT id,test_name,clinical_indication,status,result_summary,created_at,reviewed_at FROM lab_requests WHERE patient_id=? AND requested_by=? ORDER BY created_at DESC LIMIT 100",[req.params.patientId,req.session.user.id]);
 const [documents]=await db.execute("SELECT id,category,title,original_name,mime_type,file_size,created_at FROM medical_record_documents WHERE patient_id=? ORDER BY created_at DESC LIMIT 100",[req.params.patientId]);
 const [prescriptions]=await db.execute("SELECT id,status,diagnosis,created_at,expires_at FROM clinical_prescriptions WHERE patient_id=? AND provider_user_id=? ORDER BY created_at DESC LIMIT 30",[req.params.patientId,req.session.user.id]);
 await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'medical_records_viewed','patient',req.params.patientId,req.ip]);
 res.render('provider/patient-records',{title:'Patient medical records',patient,records,recordTypes:TYPES,grant,labs,documents,prescriptions});
 }catch(e){next(e);}});
router.post('/provider/:patientId',requireRole('professional'),body('record_type').isIn(TYPES),body('title').trim().isLength({min:3,max:180}),body('diagnosis').optional({checkFalsy:true}).trim().isLength({max:4000}),body('clinical_notes').trim().isLength({min:10,max:10000}),body('treatment_plan').optional({checkFalsy:true}).trim().isLength({max:6000}),body('follow_up_at').optional({checkFalsy:true}).matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),async(req,res,next)=>{
 if(!/^\d+$/.test(req.params.patientId)||!validationResult(req).isEmpty()){req.flash('error','Complete the clinical record fields correctly.');return res.redirect('/records/provider/'+encodeURIComponent(req.params.patientId));}
 const follow=req.body.follow_up_at?new Date(req.body.follow_up_at):null;if(follow&&Number.isNaN(follow.getTime())){req.flash('error','Enter a valid follow-up date.');return res.redirect('/records/provider/'+req.params.patientId);}
 const conn=await db.getConnection();try{
 if(!await verifiedProvider(req.session.user.id)){req.flash('error','Only verified professionals may create clinical records.');return res.redirect('/dashboard');}
 await conn.beginTransaction();const grant=await activeGrant(req.params.patientId,req.session.user.id,conn);if(!grant)throw new Error('Patient consent is no longer active. Ask the patient to share access again.');
 const [[patient]]=await conn.execute("SELECT id FROM users WHERE id=? AND role='patient' AND account_status='active' FOR UPDATE",[req.params.patientId]);if(!patient)throw new Error('Patient account not found.');
 const [result]=await conn.execute("INSERT INTO medical_records(patient_id,author_user_id,record_type,title,diagnosis,clinical_notes,treatment_plan,follow_up_at,consent_recorded_at) VALUES(?,?,?,?,?,?,?,?,?)",[req.params.patientId,req.session.user.id,req.body.record_type,req.body.title.trim(),req.body.diagnosis?.trim()||null,req.body.clinical_notes.trim(),req.body.treatment_plan?.trim()||null,follow,grant.granted_at]);
 await conn.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'medical_record_created','medical_record',result.insertId,req.ip]);await conn.commit();await notifyUser(req.params.patientId,{subject:'New medical report available',title:'Your clinician added a medical report',message:'A new clinical report titled "'+req.body.title.trim()+'" has been added to your medical record. Sign in to review it.',actionUrl:'/medical-records'});req.flash('success','Clinical record saved to the patient record.');res.redirect('/records/provider/'+req.params.patientId);
 }catch(e){await conn.rollback();req.flash('error',e.message||'Unable to save the clinical record.');res.redirect('/records/provider/'+req.params.patientId);}finally{conn.release();}
});
router.post('/institution-access/:id/decision',requireRole('patient'),async(req,res,next)=>{try{
 if(!/^\d+$/.test(req.params.id)||!['approve','deny'].includes(req.body.decision))return res.redirect('/medical-records');
 const status=req.body.decision==='approve'?'approved':'denied';
 const [r]=await db.execute("UPDATE institution_patient_access SET status=?,decided_at=NOW(),expires_at=IF(?='approved',DATE_ADD(NOW(),INTERVAL 30 DAY),NULL) WHERE id=? AND patient_id=? AND status='pending'",[status,status,req.params.id,req.session.user.id]);
 if(r.affectedRows)await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'institution_record_access_'+status,'institution_patient_access',req.params.id,req.ip]);
 req.flash('success',r.affectedRows?(status==='approved'?'Institution access approved for 30 days.':'Institution access request denied.'):'This request is no longer pending.');res.redirect('/medical-records');
 }catch(e){next(e);}});
router.post('/institution-access/:id/revoke',requireRole('patient'),async(req,res,next)=>{try{
 const [r]=await db.execute("UPDATE institution_patient_access SET status='revoked',revoked_at=NOW() WHERE id=? AND patient_id=? AND status='approved'",[req.params.id,req.session.user.id]);
 if(r.affectedRows)await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'institution_record_access_revoked','institution_patient_access',req.params.id,req.ip]);
 req.flash('success','Institution access has been revoked.');res.redirect('/medical-records');
 }catch(e){next(e);}});
module.exports=router;
