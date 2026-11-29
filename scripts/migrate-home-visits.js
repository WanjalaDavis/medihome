require('dotenv').config();
const db=require('../config/db');
(async()=>{try{
 const additions=[
  ['provider_user_id','BIGINT UNSIGNED NULL'],
  ['assigned_at','DATETIME NULL'],
  ['accepted_at','DATETIME NULL'],
  ['started_at','DATETIME NULL'],
  ['completed_at','DATETIME NULL'],
  ['cancelled_at','DATETIME NULL']
 ];
 for(const [name,definition] of additions){const [rows]=await db.execute('SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?',['home_visit_requests',name]);if(!rows.length)await db.execute('ALTER TABLE home_visit_requests ADD COLUMN '+name+' '+definition);}
 const [idx]=await db.execute("SELECT INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='home_visit_requests' AND INDEX_NAME='idx_home_visit_provider_status'");
 if(!idx.length)await db.execute('CREATE INDEX idx_home_visit_provider_status ON home_visit_requests(provider_user_id,status,preferred_at)');
 const [fk]=await db.execute("SELECT CONSTRAINT_NAME FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='home_visit_requests' AND CONSTRAINT_NAME='fk_home_visit_provider'");
 if(!fk.length)await db.execute('ALTER TABLE home_visit_requests ADD CONSTRAINT fk_home_visit_provider FOREIGN KEY(provider_user_id) REFERENCES users(id) ON DELETE SET NULL');
 console.log('Home visit dispatch migration complete.');
 }catch(e){console.error(e);process.exitCode=1;}finally{await db.end();}})();