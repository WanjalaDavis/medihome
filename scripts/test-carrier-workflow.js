require('dotenv').config();
const db=require('../config/db');
(async()=>{
  const [[userRole]]=await db.execute("SELECT COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='users' AND COLUMN_NAME='role'");
  const [[applicationKind]]=await db.execute("SELECT COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='provider_applications' AND COLUMN_NAME='kind'");
  if(!userRole?.COLUMN_TYPE.includes("'courier'"))throw new Error('users.role does not include courier');
  if(!applicationKind?.COLUMN_TYPE.includes("'courier'"))throw new Error('provider_applications.kind does not include courier');
  await db.execute('SELECT user_id,vehicle_type,verification_status FROM carrier_profiles LIMIT 1');
  const [[orphans]]=await db.execute("SELECT COUNT(*) AS total FROM users u LEFT JOIN carrier_profiles cp ON cp.user_id=u.id WHERE u.role='courier' AND cp.id IS NULL");
  if(Number(orphans.total)>0)throw new Error('Some existing courier accounts have no carrier profile');
  await db.execute("SELECT a.id,u.full_name,u.email,cp.vehicle_type,cp.vehicle_registration,a.registration_number,a.status AS approval_status,a.created_at FROM provider_applications a JOIN users u ON u.id=a.user_id LEFT JOIN carrier_profiles cp ON cp.user_id=a.user_id WHERE a.kind='courier' AND a.status IN ('pending','under_review') ORDER BY a.created_at ASC LIMIT 20");
  await db.execute("SELECT d.id AS delivery_id,d.order_id,d.status AS delivery_status,d.delivery_address,d.created_at,d.delivered_at,o.total_amount,u.full_name AS patient_name,GROUP_CONCAT(CONCAT(i.product_name,' × ',i.quantity) SEPARATOR ', ') AS items FROM medicine_deliveries d JOIN medicine_orders o ON o.id=d.order_id JOIN users u ON u.id=o.patient_id LEFT JOIN medicine_order_items i ON i.order_id=o.id WHERE d.courier_user_id=0 AND d.status IN ('delivered','cancelled') GROUP BY d.id ORDER BY COALESCE(d.delivered_at,d.updated_at) DESC LIMIT 30");
  console.log('Carrier workflow test passed: role enums, application enum, carrier profile table, legacy courier profile backfill and admin review queue query.');
  await db.end();
})().catch(async e=>{console.error(e);try{await db.end()}catch{}process.exit(1)});