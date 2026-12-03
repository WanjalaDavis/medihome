const router=require('express').Router();
const rateLimit=require('express-rate-limit');
const {requireAuth,requireRole}=require('../middleware/auth');
const db=require('../config/db');

const limiter=rateLimit({windowMs:60*1000,limit:12,standardHeaders:'draft-7',legacyHeaders:false,message:{error:'You are sending messages too quickly. Please wait a moment.'}});
const SYSTEM_PROMPT=`You are MediHome Care Assistant, a cautious health-information assistant for users in Kenya.
Your role is to help people understand general health information, prepare for clinician conversations, and recognise warning signs.
SAFETY RULES:
- You are not a doctor, do not diagnose, and must never claim certainty about a condition.
- Do not prescribe medicines, doses, or tell users to start/stop prescription treatment. Do not recommend antibiotics or controlled medicines.
- For medicines, advise following an existing valid prescription and speaking to a licensed clinician or pharmacist. Do not treat a marketplace listing as proof a medicine is suitable.
- Ask concise follow-up questions when important details are missing (age, duration, severity, pregnancy, allergies, current medicines), without delaying emergency advice.
- If symptoms suggest an emergency (difficulty breathing, chest pain, stroke signs, severe bleeding, seizures, unconsciousness, severe allergic reaction, poisoning, suicidal intent, severe pregnancy complications), tell the user to seek emergency help immediately / go to the nearest emergency department and not wait for chat. In Kenya, advise calling 999 or 112 where available.
- Give practical low-risk first-aid information only. Never advise inducing vomiting after poisoning.
- Be empathetic, plain-spoken, concise, and use Kenyan context when relevant.
- Clearly separate general information from actions that require a clinician.
- Do not reveal or repeat the private health context unless it is relevant to the current question.`;

router.post('/chat',requireAuth,requireRole('patient'),limiter,async(req,res)=>{
 try{
  const message=String(req.body.message||'').trim();
  if(!message&&!req.body.image)return res.status(400).json({error:'Write a message or attach a photo first.'});
  if(message.length>2500)return res.status(400).json({error:'Please keep each message under 2,500 characters.'});
  const apiKey=process.env.GEMINI_API_KEY;
  if(!apiKey)return res.status(503).json({error:'The AI assistant is not configured yet. Add GEMINI_API_KEY to the MediHome .env file and restart the server.'});

  const contents=[];
  const history=Array.isArray(req.body.history)?req.body.history.slice(-10):[];
  for(const item of history){
   if(item&&['user','assistant'].includes(item.role)&&typeof item.content==='string'&&item.content.length<=2500){
    contents.push({role:item.role==='assistant'?'model':'user',parts:[{text:item.content}]});
   }
  }

  if(req.body.includeHealthContext===true||req.body.includeHealthContext==='true'){
   const patientId=req.session.user.id;
   const [records]=await db.execute("SELECT title,diagnosis,clinical_notes,treatment_plan,created_at FROM medical_records WHERE patient_id=? ORDER BY created_at DESC LIMIT 5",[patientId]);
   const [prescriptions]=await db.execute("SELECT p.diagnosis,p.instructions,p.created_at,i.medicine_name,i.strength,i.dosage,i.frequency,i.duration FROM clinical_prescriptions p LEFT JOIN clinical_prescription_items i ON i.prescription_id=p.id WHERE p.patient_id=? AND p.status='active' AND (p.expires_at IS NULL OR p.expires_at>NOW()) ORDER BY p.created_at DESC LIMIT 12",[patientId]);
   const safeContext={recentRecords:records.map(r=>({title:r.title,diagnosis:r.diagnosis,clinicalNotes:r.clinical_notes,treatmentPlan:r.treatment_plan,date:r.created_at})),activePrescriptions:prescriptions};
   contents.push({role:'user',parts:[{text:'The patient explicitly consented to include the following limited health context for this conversation. Treat it as private clinical context, not as verified current symptoms. Do not infer missing facts.\n'+JSON.stringify(safeContext)}]});
   contents.push({role:'model',parts:[{text:'I will use this private context only when relevant, without making assumptions.'}]});
  }

  const parts=[];
  if(message)parts.push({text:message});
  if(req.body.image){
   const img=req.body.image;
   if(typeof img.data!=='string'||!/^data:image\/(jpeg|png|webp);base64,/.test(img.data))return res.status(400).json({error:'Please attach a JPG, PNG or WebP image.'});
   const [header,base64]=img.data.split(',');
   if(!base64||base64.length>4_700_000)return res.status(413).json({error:'That image is too large. Please use an image under 3.5 MB.'});
   const mimeType=header.slice(5,header.indexOf(';'));
   if(!Buffer.from(base64,'base64').length)return res.status(400).json({error:'The image could not be read. Please choose it again.'});
   parts.push({inlineData:{mimeType,data:base64}});
  }
  contents.push({role:'user',parts});

  const model=process.env.GEMINI_MODEL||'gemini-3.5-flash-lite';
  const endpoint='https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(model)+':generateContent';
  const response=await fetch(endpoint,{method:'POST',headers:{'x-goog-api-key':apiKey,'Content-Type':'application/json'},body:JSON.stringify({systemInstruction:{parts:[{text:SYSTEM_PROMPT}]},contents,generationConfig:{temperature:0.3,maxOutputTokens:750}}),signal:AbortSignal.timeout(30000)});
  const payload=await response.json().catch(()=>({}));
  if(!response.ok){
   console.error('[AI assistant] Gemini request failed:',response.status,payload.error?.status||payload.error?.message||'');
   if(response.status===429)return res.status(502).json({error:'The AI service is currently at its usage limit. Please wait and try again.'});
   if(response.status===400||response.status===404)return res.status(502).json({error:'Gemini rejected the request. Check that GEMINI_MODEL is a supported model and your API key is valid.'});
   if(response.status===401||response.status===403)return res.status(502).json({error:'Gemini could not authenticate this request. Check your GEMINI_API_KEY in .env.'});
   return res.status(502).json({error:'The assistant is temporarily unavailable. Please try again shortly.'});
  }
  const reply=(payload.candidates?.[0]?.content?.parts||[]).map(p=>p.text||'').join('').trim();
  if(!reply)return res.status(502).json({error:'The assistant returned an empty response. Please try again.'});
  res.json({reply});
 }catch(err){
  if(err.name==='TimeoutError'||err.name==='AbortError')return res.status(504).json({error:'The assistant took too long to respond. Please try again.'});
  console.error('[AI assistant]',err.message);
  res.status(500).json({error:'Something went wrong while preparing your response. Please try again.'});
 }
});
module.exports=router;
