require('dotenv').config();
const db=require('../config/db');
(async()=>{
 try{
  await db.execute("SELECT o.id,o.cancellation_reason,o.cancelled_at,canceller.full_name AS cancelled_by_name FROM medicine_orders o LEFT JOIN users canceller ON canceller.id=o.cancelled_by GROUP BY o.id LIMIT 1");
  await db.execute("SELECT o.id,canceller.full_name AS cancelled_by_name FROM medicine_orders o JOIN users u ON u.id=o.patient_id LEFT JOIN users canceller ON canceller.id=o.cancelled_by JOIN medicine_order_items i ON i.order_id=o.id WHERE o.status='cancelled' GROUP BY o.id LIMIT 1");
  console.log('Patient and pharmacy cancellation-history SQL queries passed.');
 }finally{await db.end();}
})().catch(err=>{console.error(err);process.exit(1);});
