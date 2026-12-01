require('dotenv').config();
const db=require('../config/db');
(async()=>{
 const columns=[
  ['cancellation_reason',"ALTER TABLE medicine_orders ADD COLUMN cancellation_reason VARCHAR(500) NULL"],
  ['cancelled_by',"ALTER TABLE medicine_orders ADD COLUMN cancelled_by BIGINT UNSIGNED NULL"],
  ['cancelled_at',"ALTER TABLE medicine_orders ADD COLUMN cancelled_at DATETIME NULL"]
 ];
 for(const [name,ddl] of columns){
  const [found]=await db.execute("SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='medicine_orders' AND COLUMN_NAME=?",[name]);
  if(!Number(found[0].n)){await db.query(ddl);console.log('Added medicine_orders.'+name);}
  else console.log('medicine_orders.'+name+' already exists.');
 }
 console.log('Order cancellation schema is ready. Existing order rows were preserved.');
 await db.end();
})().catch(async err=>{console.error(err);try{await db.end();}catch{}process.exit(1);});
