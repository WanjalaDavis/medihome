require('dotenv').config();
const db=require('../config/db');
(async()=>{
 const checks=[
  "SELECT u.id,u.full_name,u.email,u.phone,u.role,u.account_status,u.created_at,CASE WHEN u.role='professional' THEN pp.verification_status WHEN u.role='pharmacy' THEN ph.approval_status WHEN u.role='institution' THEN ins.approval_status ELSE NULL END AS verification_status FROM users u LEFT JOIN professional_profiles pp ON pp.user_id=u.id LEFT JOIN pharmacies ph ON ph.owner_user_id=u.id LEFT JOIN institutions ins ON ins.owner_user_id=u.id ORDER BY u.created_at DESC LIMIT 5",
  "SELECT u.id,u.full_name,u.email,u.account_status,u.created_at,a.access_role,a.permissions FROM users u LEFT JOIN admin_access a ON a.user_id=u.id WHERE u.role='admin' ORDER BY u.created_at",
  "SELECT COUNT(*) AS attempts,COALESCE(SUM(status='paid'),0) AS paid_count,COALESCE(SUM(status IN ('pending','initiating')),0) AS pending_count,COALESCE(SUM(status='failed'),0) AS failed_count,COALESCE(SUM(status='review'),0) AS review_count,COALESCE(SUM(CASE WHEN status='paid' THEN COALESCE(paid_amount,amount) ELSE 0 END),0) AS paid_total FROM mpesa_payments",
  "SELECT DATE_FORMAT(created_at,'%Y-%m') AS month_key,SUM(CASE WHEN status='paid' THEN COALESCE(paid_amount,amount) ELSE 0 END) AS paid_total,COUNT(*) AS attempts FROM mpesa_payments WHERE created_at>=DATE_SUB(CURDATE(),INTERVAL 11 MONTH) GROUP BY month_key ORDER BY month_key",
  "SELECT COUNT(*) AS total_orders,COALESCE(SUM(total_amount),0) AS order_value,SUM(payment_status='paid') AS paid_orders FROM medicine_orders",
  "SELECT l.id,l.action,l.entity_type,l.entity_id,l.ip_address,l.created_at,u.full_name AS actor,u.email FROM audit_logs l LEFT JOIN users u ON u.id=l.actor_user_id ORDER BY l.created_at DESC LIMIT 5",
  "SELECT setting_key,setting_value,updated_at FROM admin_settings ORDER BY setting_key"
 ];
 for(let i=0;i<checks.length;i++){await db.execute(checks[i]);console.log('Admin control query '+(i+1)+' passed');}
 const [admins]=await db.execute("SELECT access_role,permissions FROM admin_access WHERE user_id IN (SELECT id FROM users WHERE role='admin')");
 if(!admins.length) throw new Error('No administrator access profile exists; run npm run migrate:admin-control');
 console.log('Administrator access profile found:',admins[0].access_role);
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>db.end());
