const router = require('express').Router();
const { body, validationResult } = require('express-validator');
const { requireAuth, requireRole } = require('../middleware/auth');
const rateLimit = require('express-rate-limit');
const db = require('../config/db');
const {notifyUser}=require('../services/notification-mail');
const trackingLimiter = rateLimit({windowMs:60*1000,limit:10,standardHeaders:'draft-7',legacyHeaders:false,message:{error:'Location update limit reached. Try again shortly.'}});

const PROFESSIONS = ['doctor','nurse','clinical officer','physiotherapist','nutritionist','other healthcare professional'];
const validCoord = (v, min, max) => v !== undefined && v !== '' && Number.isFinite(Number(v)) && Number(v) >= min && Number(v) <= max;
const cleanCoord = (v) => validCoord(v, -90, 90) ? Number(v) : null;
const cleanLng = (v) => validCoord(v, -180, 180) ? Number(v) : null;
const parseJson = (value, fallback = []) => {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string' || !value) return fallback;
  try { const parsed = JSON.parse(value); return parsed ?? fallback; } catch { return fallback; }
};
const haversine = (aLat, aLng, bLat, bLng) => {
  if ([aLat,aLng,bLat,bLng].some(v => v === null || v === undefined || !Number.isFinite(Number(v)))) return null;
  const rad = v => Number(v) * Math.PI / 180;
  const dLat = rad(bLat-aLat), dLng = rad(bLng-aLng);
  const x = Math.sin(dLat/2)**2 + Math.cos(rad(aLat))*Math.cos(rad(bLat))*Math.sin(dLng/2)**2;
  return 6371 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1-x));
};
// Road distance and travel time are clearly labelled estimates until a routing provider is configured.
const travelEstimate = (straightKm) => {
  if (straightKm === null) return { roadKm: null, minutes: null };
  const roadKm = straightKm * 1.25;
  const averageKph = roadKm < 8 ? 24 : roadKm < 25 ? 32 : 45;
  return { roadKm: Number(roadKm.toFixed(1)), minutes: Math.max(5, Math.ceil((roadKm / averageKph) * 60 + 8)) };
};
const matchesProfession = (needed, actual) => {
  const n = String(needed || '').toLowerCase(), a = String(actual || '').toLowerCase();
  return n === 'other healthcare professional' || a === n || a.includes(n) || n.includes(a);
};
const areaMatches = (address, prefs) => {
  const a = String(address || '').toLowerCase();
  const areas = [prefs?.town,prefs?.county].filter(Boolean).map(x => String(x).toLowerCase());
  return areas.length > 0 && areas.some(x => a.includes(x));
};
const isAvailable = (preferredAt, prefs) => {
  if (!preferredAt || !prefs) return true;
  const date = preferredAt instanceof Date ? preferredAt : new Date(preferredAt);
  if (Number.isNaN(date.getTime())) return false;
  const day = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][date.getDay()];
  const days = parseJson(prefs.available_days, ['Monday','Tuesday','Wednesday','Thursday','Friday']);
  const time = date.toTimeString().slice(0,5);
  return days.includes(day) && time >= String(prefs.start_time || '00:00:00').slice(0,5) && time <= String(prefs.end_time || '23:59:59').slice(0,5);
};
const buildQuote = (straightKm, prefs) => {
  const travel = travelEstimate(straightKm);
  const base = prefs?.home_visit_fee === null || prefs?.home_visit_fee === undefined ? null : Number(prefs.home_visit_fee);
  const perKm = Number(prefs?.travel_fee_per_km || 0);
  const travelFee = travel.roadKm === null ? null : Math.round(travel.roadKm * perKm);
  return { ...travel, baseFee: base, travelFee, total: base === null || travelFee === null ? null : base + travelFee, perKm };
};
const event = async (conn, visitId, actorId, type, note = null) => {
  await conn.execute('INSERT INTO home_visit_events(visit_id,actor_user_id,event_type,event_note) VALUES(?,?,?,?)',[visitId,actorId || null,type,note]);
};
const validVisitId = id => /^\d+$/.test(String(id || ''));

async function getCandidates({ profession, address, preferredAt, latitude, longitude, institutionId = null }) {
  const [rows] = await db.execute(
    `SELECT u.id,u.full_name,u.phone,pp.profession,pp.specialization,
      pref.county,pref.town,pref.service_radius_km,pref.available_days,pref.start_time,pref.end_time,
      pref.base_latitude,pref.base_longitude,pref.home_visit_fee,pref.travel_fee_per_km
     FROM users u JOIN professional_profiles pp ON pp.user_id=u.id
     LEFT JOIN professional_preferences pref ON pref.user_id=u.id
     WHERE u.role='professional' AND u.account_status='active' AND pp.verification_status='verified'
       AND COALESCE(pref.accepts_home_visits,1)=1 AND pref.home_visit_fee IS NOT NULL
       AND (? IS NULL OR EXISTS(SELECT 1 FROM institution_memberships im WHERE im.institution_id=? AND im.professional_user_id=u.id AND im.status='approved'))`,[institutionId,institutionId]
  );
  return rows.map(p => {
    if (!matchesProfession(profession,p.profession) || !isAvailable(preferredAt,p)) return null;
    const hasGps = latitude !== null && longitude !== null && p.base_latitude !== null && p.base_longitude !== null;
    if (!hasGps && !areaMatches(address,p)) return null;
    const straightKm = hasGps ? haversine(latitude,longitude,p.base_latitude,p.base_longitude) : null;
    if (straightKm !== null && straightKm > Number(p.service_radius_km || 15)) return null;
    const quote = buildQuote(straightKm,p);
    return { ...p, straightKm, ...quote };
  }).filter(Boolean).sort((a,b) => {
    if (a.straightKm === null) return b.straightKm === null ? 0 : 1;
    if (b.straightKm === null) return -1;
    return a.straightKm - b.straightKm;
  });
}

router.get('/home-visits', requireAuth, requireRole('patient'), async (req,res,next) => {
  try {
    const [requests] = await db.execute(
      `SELECT h.*,u.full_name AS provider_name,u.phone AS provider_phone,pp.profession,pp.specialization,
        r.clinical_summary,r.care_provided,r.recommendations,r.follow_up_at,
        f.rating AS patient_rating,f.comment AS patient_feedback
       FROM home_visit_requests h
       LEFT JOIN users u ON u.id=h.provider_user_id
       LEFT JOIN professional_profiles pp ON pp.user_id=h.provider_user_id
       LEFT JOIN home_visit_reports r ON r.visit_id=h.id
       LEFT JOIN home_visit_feedback f ON f.visit_id=h.id
       WHERE h.patient_id=? ORDER BY h.created_at DESC LIMIT 50`,
      [req.session.user.id]
    );
    const [providers] = await db.execute(
      `SELECT u.id,u.full_name,pp.profession,pp.specialization,pref.county,pref.town,
        pref.base_latitude,pref.base_longitude,pref.service_radius_km,pref.home_visit_fee,pref.travel_fee_per_km,pref.available_days,pref.start_time,pref.end_time
       FROM users u JOIN professional_profiles pp ON pp.user_id=u.id
       LEFT JOIN professional_preferences pref ON pref.user_id=u.id
       WHERE u.role='professional' AND u.account_status='active' AND pp.verification_status='verified'
         AND COALESCE(pref.accepts_home_visits,1)=1 AND pref.home_visit_fee IS NOT NULL ORDER BY u.full_name LIMIT 150`
    );
    const [facilities]=await db.execute("SELECT id,name,institution_type,address FROM institutions WHERE approval_status='approved' ORDER BY name LIMIT 100");
    res.render('account/home-visits',{title:'Home visits',requests,providers,facilities});
  } catch(e) { next(e); }
});

router.post('/home-visits',
  requireAuth, requireRole('patient'),
  body('profession_needed').trim().isLength({min:2,max:80}),
  body('service_description').trim().isLength({min:10,max:3000}),
  body('address').trim().isLength({min:5,max:255}),
  body('provider_user_id').optional({checkFalsy:true}).isInt({min:1}),
  body('institution_id').optional({checkFalsy:true}).isInt({min:1}),
  async(req,res,next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) { req.flash('error','Complete the requested service, care description and visit address.'); return res.redirect('/home-visits'); }
    const preferredAt = req.body.preferred_at ? new Date(req.body.preferred_at) : null;
    if (!preferredAt || Number.isNaN(preferredAt.getTime()) || preferredAt <= new Date()) { req.flash('error','Choose a future visit date and time so MediHome can confirm professional availability.'); return res.redirect('/home-visits'); }
    const latitude = cleanCoord(req.body.latitude), longitude = cleanLng(req.body.longitude);
    if ((latitude === null) !== (longitude === null)) { req.flash('error','Share both GPS coordinates together, or continue without GPS.'); return res.redirect('/home-visits'); }
    try {
      let institutionId=null;
      if(req.body.institution_id){const [[facility]]=await db.execute("SELECT id FROM institutions WHERE id=? AND approval_status='approved'",[req.body.institution_id]);if(!facility){req.flash('error','Select an approved institution.');return res.redirect('/home-visits');}institutionId=facility.id;}
      const candidates = await getCandidates({profession:req.body.profession_needed,address:req.body.address,preferredAt,latitude,longitude,institutionId});
      let chosen = latitude !== null ? (candidates.find(p => p.straightKm !== null) || null) : null;
      if (req.body.provider_user_id) {
        chosen = candidates.find(p => Number(p.id) === Number(req.body.provider_user_id));
        if (!chosen) { req.flash('error','That professional is not verified, available, within their service area, or suitable for this request.'); return res.redirect('/home-visits'); }
      }
      const status = chosen ? 'matched' : 'pending';
      const [result] = await db.execute(
        `INSERT INTO home_visit_requests
         (patient_id,provider_user_id,institution_id,profession_needed,service_description,address,latitude,longitude,location_accuracy_m,preferred_at,status,assigned_at,quoted_distance_km,estimated_travel_minutes,quoted_base_fee,quoted_travel_fee,quoted_total)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [req.session.user.id,chosen?.id || null,institutionId,req.body.profession_needed.trim(),req.body.service_description.trim(),req.body.address.trim(),
          latitude,longitude,Number(req.body.accuracy_m)||null,preferredAt,status,chosen?new Date():null,
          chosen?.roadKm ?? null,chosen?.minutes ?? null,chosen?.baseFee ?? null,chosen?.travelFee ?? null,chosen?.total ?? null]
      );
      await event(db,result.insertId,req.session.user.id,'request_created',chosen ? 'Automatically matched to the nearest eligible professional.' : 'Awaiting an eligible professional match.');
      if (chosen) { await event(db,result.insertId,chosen.id,'professional_matched','A new home visit request is awaiting your acceptance.'); await notifyUser(chosen.id,{subject:'New home visit request',title:'A patient requested a home visit',message:'A patient has requested '+req.body.profession_needed+' care for '+preferredAt.toLocaleString('en-KE')+'. Sign in to review and accept the request.',actionUrl:'/provider/home-visits'}); }
      req.flash('success',chosen
        ? 'Your request has been matched to '+chosen.full_name+'. Review the estimated travel and fee, then confirm after the professional accepts.'
        : 'Your request has been received. We could not find a location-confirmed match yet, so it is available to verified professionals in your service area.');
      res.redirect('/home-visits');
    } catch(e) { next(e); }
  }
);

router.post('/home-visits/:id/confirm',requireAuth,requireRole('patient'),async(req,res,next)=>{
  if(!validVisitId(req.params.id)) return res.redirect('/home-visits');
  try {
    const [result] = await db.execute(
      `UPDATE home_visit_requests SET patient_confirmed_at=NOW(),status='confirmed'
       WHERE id=? AND patient_id=? AND status='accepted' AND provider_confirmed_at IS NOT NULL`,
      [req.params.id,req.session.user.id]
    );
    if(!result.affectedRows){req.flash('error','The professional must accept the request first. It may already have changed.');return res.redirect('/home-visits');}
    await event(db,req.params.id,req.session.user.id,'patient_confirmed','Patient confirmed the professional, time and quoted visit fee.');
    req.flash('success','Home visit confirmed by both parties. The professional can now check in when they arrive.');
    res.redirect('/home-visits');
  } catch(e){next(e);}
});

router.post('/home-visits/:id/cancel',requireAuth,requireRole('patient'),async(req,res,next)=>{
  if(!validVisitId(req.params.id)) return res.redirect('/home-visits');
  try {
    const [result] = await db.execute(
      `UPDATE home_visit_requests SET status='cancelled',cancelled_at=NOW(),patient_tracking_consent_at=NULL,provider_tracking_consent_at=NULL
       WHERE id=? AND patient_id=? AND status IN ('pending','matched','accepted','confirmed')`,
      [req.params.id,req.session.user.id]
    );
    if(!result.affectedRows){req.flash('error','A visit cannot be cancelled after check-in or completion. Contact support if you need help.');return res.redirect('/home-visits');}
    await event(db,req.params.id,req.session.user.id,'cancelled','Patient cancelled before check-in.');
    req.flash('success','Home visit cancelled.');
    res.redirect('/home-visits');
  }catch(e){next(e);}
});

router.post('/home-visits/:id/tracking-consent',requireAuth,requireRole('patient'),async(req,res,next)=>{
  if(!validVisitId(req.params.id)) return res.redirect('/home-visits');
  try{
    const enabled=req.body.enabled==='1';
    const [result]=await db.execute(
      'UPDATE home_visit_requests SET patient_tracking_consent_at=?,provider_tracking_consent_at=IF(?,provider_tracking_consent_at,NULL) WHERE id=? AND patient_id=? AND status IN (\'confirmed\',\'in_progress\')',
      [enabled?new Date():null,enabled?1:0,req.params.id,req.session.user.id]
    );
    if(!enabled) await db.execute('DELETE FROM home_visit_location_updates WHERE visit_id=?',[req.params.id]);
    if(!result.affectedRows){req.flash('error','Tracking consent is available only for your confirmed or active visit.');return res.redirect('/home-visits');}
    await event(db,req.params.id,req.session.user.id,enabled?'patient_tracking_enabled':'patient_tracking_disabled',enabled?'Patient consented to temporary live location sharing.':'Patient withdrew location-sharing consent.');
    req.flash('success',enabled?'Location sharing enabled. The professional must also consent before tracking starts.':'Location sharing has been disabled.');
    res.redirect('/home-visits');
  }catch(e){next(e);}
});

router.get('/home-visits/:id/tracking',requireAuth,async(req,res)=>{
  res.set('Cache-Control','no-store, private');
  if(!validVisitId(req.params.id)) return res.status(400).json({error:'Invalid visit.'});
  const [[visit]] = await db.execute('SELECT id,patient_id,provider_user_id,status,patient_tracking_consent_at,provider_tracking_consent_at FROM home_visit_requests WHERE id=?',[req.params.id]);
  if(!visit || ![Number(visit.patient_id),Number(visit.provider_user_id)].includes(Number(req.session.user.id))) return res.status(404).json({error:'Visit not found.'});
  const allowed=visit.patient_tracking_consent_at && visit.provider_tracking_consent_at && ['confirmed','in_progress'].includes(visit.status);
  if(!allowed) return res.json({sharing:false,location:null});
  await db.execute('DELETE FROM home_visit_location_updates WHERE visit_id=? AND expires_at<NOW()',[req.params.id]);
  const [[point]]=await db.execute('SELECT latitude,longitude,accuracy_m,recorded_at FROM home_visit_location_updates WHERE visit_id=? AND expires_at>NOW() ORDER BY recorded_at DESC LIMIT 1',[req.params.id]);
  res.json({sharing:true,location:point||null});
});

router.post('/home-visits/:id/feedback',requireAuth,requireRole('patient'),async(req,res,next)=>{
  if(!validVisitId(req.params.id)) return res.redirect('/home-visits');
  const rating=Number(req.body.rating),comment=String(req.body.comment||'').trim().slice(0,1200);
  if(!Number.isInteger(rating)||rating<1||rating>5){req.flash('error','Choose a rating from 1 to 5.');return res.redirect('/home-visits');}
  try{
    const [[visit]]=await db.execute("SELECT id,status,provider_user_id FROM home_visit_requests WHERE id=? AND patient_id=? AND status='completed'",[req.params.id,req.session.user.id]);
    if(!visit){req.flash('error','Feedback is available after a completed visit.');return res.redirect('/home-visits');}
    await db.execute('INSERT INTO home_visit_feedback(visit_id,patient_id,rating,comment) VALUES(?,?,?,?)',[visit.id,req.session.user.id,rating,comment||null]);
    await event(db,visit.id,req.session.user.id,'patient_feedback_submitted','Patient rated the completed visit '+rating+'/5.');
    req.flash('success','Thank you. Your feedback has been recorded.');
    res.redirect('/home-visits');
  }catch(e){if(e.code==='ER_DUP_ENTRY'){req.flash('error','You have already submitted feedback for this visit.');return res.redirect('/home-visits');}next(e);}
});

router.get('/provider/home-visits',requireAuth,requireRole('professional'),async(req,res,next)=>{
  try{
    const [[profile]]=await db.execute("SELECT profession,specialization FROM professional_profiles WHERE user_id=? AND verification_status='verified'",[req.session.user.id]);
    if(!profile){req.flash('error','A verified professional profile is required.');return res.redirect('/dashboard');}
    const [[prefs]]=await db.execute('SELECT * FROM professional_preferences WHERE user_id=?',[req.session.user.id]);
    const [rows]=await db.execute(
      `SELECT h.*,p.full_name AS patient_name,p.phone AS patient_phone,r.clinical_summary,r.care_provided,r.recommendations,r.follow_up_at,
        h.latitude AS patient_latitude,h.longitude AS patient_longitude
       FROM home_visit_requests h JOIN users p ON p.id=h.patient_id
       LEFT JOIN home_visit_reports r ON r.visit_id=h.id
       WHERE h.provider_user_id=? OR (h.status='pending' AND h.provider_user_id IS NULL)
       ORDER BY CASE WHEN h.provider_user_id=? THEN 0 ELSE 1 END,h.preferred_at ASC,h.created_at DESC LIMIT 150`,
      [req.session.user.id,req.session.user.id]
    );
    const requests=rows.filter(v=>{
      if(Number(v.provider_user_id)===Number(req.session.user.id)) return true;
      if(!matchesProfession(v.profession_needed,profile.profession) || !isAvailable(v.preferred_at,prefs)) return false;
      const distance=haversine(v.latitude,v.longitude,prefs?.base_latitude,prefs?.base_longitude);
      if(distance!==null) return distance<=Number(prefs?.service_radius_km||15);
      return areaMatches(v.address,prefs);
    }).map(v=>{
      const straightKm=haversine(v.latitude,v.longitude,prefs?.base_latitude,prefs?.base_longitude);
      const quote=buildQuote(straightKm,prefs);
      return {...v,straightKm,...quote,patientTrackingConsent:!!v.patient_tracking_consent_at,providerTrackingConsent:!!v.provider_tracking_consent_at};
    });
    res.render('provider/home-visits',{title:'Home visit requests',requests,profession:profile.profession,preferences:prefs||{}});
  }catch(e){next(e);}
});

router.get('/provider/home-visits/location',requireAuth,requireRole('professional'),(req,res)=>res.redirect('/provider/home-visits'));

router.post('/provider/home-visits/location',requireAuth,requireRole('professional'),async(req,res,next)=>{
  const lat=cleanCoord(req.body.base_latitude),lng=cleanLng(req.body.base_longitude);
  const radius=Number(req.body.service_radius_km||15),perKm=Number(req.body.travel_fee_per_km||0);
  if(lat===null||lng===null||!Number.isInteger(radius)||radius<1||radius>200||!Number.isFinite(perKm)||perKm<0||perKm>10000){req.flash('error','Set a valid base GPS location, service radius and travel fee.');return res.redirect('/provider/home-visits');}
  try{
    await db.execute(
      `INSERT INTO professional_preferences(user_id,base_latitude,base_longitude,service_radius_km,travel_fee_per_km)
       VALUES(?,?,?,?,?) ON DUPLICATE KEY UPDATE base_latitude=VALUES(base_latitude),base_longitude=VALUES(base_longitude),service_radius_km=VALUES(service_radius_km),travel_fee_per_km=VALUES(travel_fee_per_km)`,
      [req.session.user.id,lat,lng,radius,perKm]
    );
    await db.execute("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,ip_address) VALUES(?,?,?,?,?)",[req.session.user.id,'home_visit_base_location_updated','professional_profile',req.session.user.id,req.ip]);
    req.flash('success','Your dispatch base, service radius and travel rate have been saved.');
    res.redirect('/provider/home-visits');
  }catch(e){next(e);}
});

router.post('/provider/home-visits/:id/accept',requireAuth,requireRole('professional'),async(req,res,next)=>{
  if(!validVisitId(req.params.id)) return res.redirect('/provider/home-visits');
  const conn=await db.getConnection();
  try{
    await conn.beginTransaction();
    const [[profile]]=await conn.execute("SELECT profession FROM professional_profiles WHERE user_id=? AND verification_status='verified'",[req.session.user.id]);
    const [[prefs]]=await conn.execute('SELECT * FROM professional_preferences WHERE user_id=?',[req.session.user.id]);
    const [[visit]]=await conn.execute('SELECT * FROM home_visit_requests WHERE id=? FOR UPDATE',[req.params.id]);
    if(!profile||!visit||!prefs||Number(prefs.accepts_home_visits)===0) throw new Error('This request is no longer available or home visits are disabled.');
    if(prefs.home_visit_fee===null || prefs.home_visit_fee===undefined) throw new Error('Set your indicative home-visit fee in professional settings before accepting requests.');
    const available=(visit.status==='pending'&&!visit.provider_user_id)||(visit.status==='matched'&&Number(visit.provider_user_id)===Number(req.session.user.id));
    if(!available||!matchesProfession(visit.profession_needed,profile.profession)||!isAvailable(visit.preferred_at,prefs)) throw new Error('This request is no longer available, outside your working schedule, or does not match your verified profession.');
    const straightKm=haversine(visit.latitude,visit.longitude,prefs.base_latitude,prefs.base_longitude);
    if(straightKm!==null&&straightKm>Number(prefs.service_radius_km||15)) throw new Error('This visit is outside your saved service radius.');
    if(straightKm===null&&!areaMatches(visit.address,prefs)) throw new Error('Set your service county or town in professional settings, or ask the patient to share a GPS pin.');
    const quote=buildQuote(straightKm,prefs);
    if(quote.roadKm===null){
      const manualFee=Number(req.body.manual_travel_fee);
      if(req.body.manual_travel_fee==='' || !Number.isFinite(manualFee) || manualFee<0 || manualFee>100000) throw new Error('Enter the agreed travel charge in KES because a GPS route estimate is unavailable.');
      quote.travelFee=Math.round(manualFee);
      quote.total=quote.baseFee+quote.travelFee;
    }
    await conn.execute(
      `UPDATE home_visit_requests SET provider_user_id=?,status='accepted',assigned_at=COALESCE(assigned_at,NOW()),accepted_at=NOW(),provider_confirmed_at=NOW(),
       quoted_distance_km=?,estimated_travel_minutes=?,quoted_base_fee=?,quoted_travel_fee=?,quoted_total=?
       WHERE id=?`,
      [req.session.user.id,quote.roadKm,quote.minutes,quote.baseFee,quote.travelFee,quote.total,req.params.id]
    );
    await event(conn,req.params.id,req.session.user.id,'professional_accepted','Professional accepted the visit and confirmed the displayed fee estimate.');
    await conn.commit();
    req.flash('success','You accepted the request. The patient must now confirm the visit and quoted fee.');
    res.redirect('/provider/home-visits');
  }catch(e){await conn.rollback();req.flash('error',e.message||'Unable to accept this request.');res.redirect('/provider/home-visits');}
  finally{conn.release();}
});

router.post('/provider/home-visits/:id/decline',requireAuth,requireRole('professional'),async(req,res,next)=>{
  if(!validVisitId(req.params.id)) return res.redirect('/provider/home-visits');
  try{
    const [result]=await db.execute(
      `UPDATE home_visit_requests SET provider_user_id=NULL,status='pending',assigned_at=NULL,provider_confirmed_at=NULL,
       quoted_distance_km=NULL,estimated_travel_minutes=NULL,quoted_base_fee=NULL,quoted_travel_fee=NULL,quoted_total=NULL
       WHERE id=? AND provider_user_id=? AND status='matched'`,
      [req.params.id,req.session.user.id]
    );
    if(!result.affectedRows){req.flash('error','Only a matched request that has not yet been accepted can be declined.');return res.redirect('/provider/home-visits');}
    await event(db,req.params.id,req.session.user.id,'professional_declined','Professional declined the matched request; it returned to the dispatch queue.');
    req.flash('success','Request returned to the matching queue.');
    res.redirect('/provider/home-visits');
  }catch(e){next(e);}
});

router.post('/provider/home-visits/:id/confirm-tracking',requireAuth,requireRole('professional'),async(req,res,next)=>{
  if(!validVisitId(req.params.id)) return res.redirect('/provider/home-visits');
  try{
    const enabled=req.body.enabled==='1';
    const [result]=await db.execute(
      "UPDATE home_visit_requests SET provider_tracking_consent_at=?,patient_tracking_consent_at=IF(?,patient_tracking_consent_at,NULL) WHERE id=? AND provider_user_id=? AND status IN ('confirmed','in_progress') AND patient_tracking_consent_at IS NOT NULL",
      [enabled?new Date():null,enabled?1:0,req.params.id,req.session.user.id]
    );
    if(!enabled) await db.execute('DELETE FROM home_visit_location_updates WHERE visit_id=?',[req.params.id]);
    if(!result.affectedRows){req.flash('error','The patient must first consent and the visit must be confirmed.');return res.redirect('/provider/home-visits');}
    await event(db,req.params.id,req.session.user.id,enabled?'provider_tracking_enabled':'provider_tracking_disabled',enabled?'Professional consented to temporary live location sharing.':'Professional withdrew location-sharing consent.');
    req.flash('success',enabled?'You consented to share your live location for this visit.':'Live location sharing stopped.');
    res.redirect('/provider/home-visits');
  }catch(e){next(e);}
});

router.post('/provider/home-visits/:id/check-in',requireAuth,requireRole('professional'),async(req,res,next)=>{
  if(!validVisitId(req.params.id)) return res.redirect('/provider/home-visits');
  const lat=cleanCoord(req.body.latitude),lng=cleanLng(req.body.longitude),accuracy=Number(req.body.accuracy_m)||null;
  const conn=await db.getConnection();
  try{
    await conn.beginTransaction();
    const [[visit]]=await conn.execute("SELECT * FROM home_visit_requests WHERE id=? AND provider_user_id=? FOR UPDATE",[req.params.id,req.session.user.id]);
    if(!visit||visit.status!=='confirmed') throw new Error('Both parties must confirm the visit before check-in.');
    if(lat!==null&&lng!==null&&visit.latitude!==null&&visit.longitude!==null){
      const distance=haversine(lat,lng,visit.latitude,visit.longitude);
      if(distance!==null&&distance>Math.max(0.5,(accuracy||0)/1000+0.15)) throw new Error('Your GPS position appears too far from the patient address. Move closer or verify the address before checking in.');
    }
    await conn.execute(
      `UPDATE home_visit_requests SET status='in_progress',started_at=NOW(),checked_in_at=NOW(),checkin_latitude=?,checkin_longitude=?,checkin_accuracy_m=? WHERE id=?`,
      [lat,lng,accuracy,req.params.id]
    );
    await event(conn,req.params.id,req.session.user.id,'professional_checked_in',lat!==null?'Professional checked in with GPS coordinates.':'Professional checked in without GPS verification.');
    await conn.commit();
    req.flash('success','You are checked in. Complete the clinical visit report before checking out.');
    res.redirect('/provider/home-visits');
  }catch(e){await conn.rollback();req.flash('error',e.message||'Unable to check in.');res.redirect('/provider/home-visits');}
  finally{conn.release();}
});

router.post('/provider/home-visits/:id/complete',requireAuth,requireRole('professional'),
  body('clinical_summary').trim().isLength({min:10,max:10000}),
  body('care_provided').trim().isLength({min:5,max:10000}),
  body('recommendations').optional({checkFalsy:true}).trim().isLength({max:10000}),
  async(req,res,next)=>{
    if(!validVisitId(req.params.id)) return res.redirect('/provider/home-visits');
    if(!validationResult(req).isEmpty()){req.flash('error','Complete the clinical summary and care provided fields before checking out.');return res.redirect('/provider/home-visits');}
    const followUp=req.body.follow_up_at?new Date(req.body.follow_up_at):null;
    if(followUp&&Number.isNaN(followUp.getTime())){req.flash('error','Enter a valid follow-up date.');return res.redirect('/provider/home-visits');}
    const conn=await db.getConnection();
    try{
      await conn.beginTransaction();
      const [[visit]]=await conn.execute("SELECT id,status FROM home_visit_requests WHERE id=? AND provider_user_id=? FOR UPDATE",[req.params.id,req.session.user.id]);
      if(!visit||visit.status!=='in_progress') throw new Error('Only an active visit can be checked out.');
      await conn.execute(
        `INSERT INTO home_visit_reports(visit_id,provider_user_id,clinical_summary,care_provided,recommendations,follow_up_at)
         VALUES(?,?,?,?,?,?) ON DUPLICATE KEY UPDATE clinical_summary=VALUES(clinical_summary),care_provided=VALUES(care_provided),recommendations=VALUES(recommendations),follow_up_at=VALUES(follow_up_at)`,
        [visit.id,req.session.user.id,req.body.clinical_summary.trim(),req.body.care_provided.trim(),String(req.body.recommendations||'').trim()||null,followUp]
      );
      await conn.execute("UPDATE home_visit_requests SET status='completed',completed_at=NOW(),checked_out_at=NOW(),patient_tracking_consent_at=NULL,provider_tracking_consent_at=NULL WHERE id=?",[visit.id]);
      await conn.execute('DELETE FROM home_visit_location_updates WHERE visit_id=?',[visit.id]);
      await event(conn,visit.id,req.session.user.id,'professional_checked_out','Professional completed the visit report and checked out.');
      await conn.commit();
      const [[reportPatient]]=await db.execute('SELECT patient_id FROM home_visit_requests WHERE id=?',[visit.id]);
      if(reportPatient?.patient_id)await notifyUser(reportPatient.patient_id,{subject:'Home visit report available',title:'Your home visit report is ready',message:'Your professional has completed the visit and added a care report. Sign in to review the summary and recommendations.',actionUrl:'/home-visits'});
      req.flash('success','Visit completed. Your report is now available to the patient.');
      res.redirect('/provider/home-visits');
    }catch(e){await conn.rollback();req.flash('error',e.message||'Unable to complete the visit.');res.redirect('/provider/home-visits');}
    finally{conn.release();}
  }
);

router.post('/provider/home-visits/:id/tracking',requireAuth,requireRole('professional'),trackingLimiter,async(req,res)=>{
  if(!validVisitId(req.params.id)) return res.status(400).json({error:'Invalid visit.'});
  const lat=cleanCoord(req.body.latitude),lng=cleanLng(req.body.longitude),accuracy=Number(req.body.accuracy_m)||null;
  if(lat===null||lng===null) return res.status(400).json({error:'Valid GPS coordinates are required.'});
  const [[visit]]=await db.execute(
    "SELECT id,status,patient_tracking_consent_at,provider_tracking_consent_at FROM home_visit_requests WHERE id=? AND provider_user_id=?",
    [req.params.id,req.session.user.id]
  );
  if(!visit||visit.status!=='in_progress'||!visit.patient_tracking_consent_at||!visit.provider_tracking_consent_at) return res.status(403).json({error:'Both parties must consent to tracking during an active visit.'});
  await db.execute('DELETE FROM home_visit_location_updates WHERE expires_at<NOW()');
  await db.execute('INSERT INTO home_visit_location_updates(visit_id,provider_user_id,latitude,longitude,accuracy_m,expires_at) VALUES(?,?,?,?,?,DATE_ADD(NOW(),INTERVAL 5 MINUTE))',[visit.id,req.session.user.id,lat,lng,accuracy]);
  await db.execute('DELETE FROM home_visit_location_updates WHERE visit_id=? AND id NOT IN (SELECT id FROM (SELECT id FROM home_visit_location_updates WHERE visit_id=? ORDER BY recorded_at DESC LIMIT 10) keep_rows)',[visit.id,visit.id]);
  res.json({ok:true,recordedAt:new Date().toISOString()});
});

module.exports = router;
