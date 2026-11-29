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
  console.log('EJS templates compiled:',templates.length);
  const viewRoot=path.join(__dirname,'..','views');
  const common={title:'Test',currentUser:{name:'Sample Applicant',role:'professional'},success:[],error:[]};
  await ejs.renderFile(path.join(viewRoot,'applications','index.ejs'),{...common,application:null});
  await ejs.renderFile(path.join(viewRoot,'dashboards','provider.ejs'),{...common,role:'professional',providerName:'Sample Practice',stats:{primary:0,secondary:0,tertiary:0},labels:{primary:'Appointments',secondary:'Messages',tertiary:'Consultations'}});
  console.log('Application and approved-provider pages rendered.');
  const checks=[
    'SELECT COUNT(*) AS total FROM provider_applications',
    "SELECT COUNT(*) AS total FROM provider_applications WHERE kind='professional' AND status IN ('pending','under_review')",
    "SELECT COUNT(*) AS total FROM provider_applications WHERE kind='pharmacy' AND status IN ('pending','under_review')",
    "SELECT COUNT(*) AS total FROM provider_applications WHERE kind='institution' AND status IN ('pending','under_review')",
    "SELECT a.id,u.full_name,u.email,a.profession,a.regulator,a.registration_number,a.status AS verification_status,a.created_at FROM provider_applications a JOIN users u ON u.id=a.user_id WHERE a.kind='professional' AND a.status IN ('pending','under_review') ORDER BY a.created_at ASC LIMIT 10",
    "SELECT a.id,a.organisation_name AS name,a.institution_type AS category,a.registration_number,a.status AS approval_status,a.created_at FROM provider_applications a WHERE a.kind='institution' AND a.status IN ('pending','under_review') ORDER BY a.created_at ASC LIMIT 10",
    "SELECT a.id,a.organisation_name AS name,a.licence_number AS registration_number,a.status AS approval_status,a.created_at FROM provider_applications a WHERE a.kind='pharmacy' AND a.status IN ('pending','under_review') ORDER BY a.created_at ASC LIMIT 10",
    'SELECT licence_document FROM professional_profiles LIMIT 0',
    'SELECT licence_document FROM pharmacies LIMIT 0',
    'SELECT licence_document FROM institutions LIMIT 0'
  ];
  for(const sql of checks)await db.query(sql);
  console.log('Application and admin queue SQL checks passed:',checks.length);
  await db.end();
})().catch(async err=>{console.error(err);try{await db.end();}catch{}process.exit(1);});
