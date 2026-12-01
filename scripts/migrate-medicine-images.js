require('dotenv').config();
const db=require('../config/db');
(async()=>{for(const [table,column] of [['medicine_products','image_path'],['institution_medicine_products','image_path']]){
 const [[r]]=await db.execute('SELECT COUNT(*) n FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?',[table,column]);
 if(!Number(r.n))await db.execute('ALTER TABLE '+table+' ADD COLUMN image_path VARCHAR(255) NULL');
}
console.log('Medicine image fields are ready.');await db.end();})().catch(async e=>{console.error(e);try{await db.end();}catch{}process.exit(1);});
