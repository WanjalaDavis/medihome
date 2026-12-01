const db=require('../config/db');
(async()=>{
 try{
  const [[seed]]=await db.execute('SELECT patient_id FROM medicine_orders WHERE id=27');
  if(!seed)throw new Error('Demo order #27 was not found for this focused check.');
  const [active]=await db.execute("SELECT id,status FROM medicine_orders WHERE patient_id=? AND status<>'cancelled' ORDER BY created_at DESC LIMIT 20",[seed.patient_id]);
  const [cancelled]=await db.execute("SELECT id,status FROM medicine_orders WHERE patient_id=? AND status='cancelled' ORDER BY created_at DESC LIMIT 20",[seed.patient_id]);
  const [[counts]]=await db.execute("SELECT SUM(status<>'cancelled') AS active_count,SUM(status='cancelled') AS cancelled_count FROM medicine_orders WHERE patient_id=?",[seed.patient_id]);
  if(active.some(o=>Number(o.id)===27))throw new Error('Cancelled order #27 leaked into active orders.');
  if(!cancelled.some(o=>Number(o.id)===27))throw new Error('Cancelled order #27 is missing from cancellation history.');
  console.log('Passed: order #27 is excluded from current/completed orders and retained in cancelled history.',counts);
 }finally{await db.end();}
})().catch(err=>{console.error(err);process.exit(1);});
