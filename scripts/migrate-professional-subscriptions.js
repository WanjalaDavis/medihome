require('dotenv').config();
const db=require('../config/db');

const plans=[
 {code:'basic',name:'Basic',price:0,description:'The essential professional workspace to get started on MediHome.',features:{directory:true,appointments:true,home_visits:true,patient_messaging:true,availability:true,service_listings:3,monthly_analytics:false,priority_matching:false,featured_profile:false,team_accounts:0,teleconsultations:true}},
 {code:'advanced',name:'Advanced',price:null,description:'More visibility and tools for professionals growing their practice.',features:{directory:true,appointments:true,home_visits:true,patient_messaging:true,availability:true,service_listings:15,monthly_analytics:true,priority_matching:true,featured_profile:false,team_accounts:0,teleconsultations:true}},
 {code:'premium',name:'Premium',price:null,description:'A complete growth toolkit for established professionals and practices.',features:{directory:true,appointments:true,home_visits:true,patient_messaging:true,availability:true,service_listings:50,monthly_analytics:true,priority_matching:true,featured_profile:true,team_accounts:3,teleconsultations:true}}
];

(async()=>{
 try{
  await db.execute(`CREATE TABLE IF NOT EXISTS professional_plans(
   id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
   code VARCHAR(30) NOT NULL UNIQUE,
   name VARCHAR(80) NOT NULL,
   description VARCHAR(500) NOT NULL,
   monthly_price DECIMAL(10,2) NULL,
   currency CHAR(3) NOT NULL DEFAULT 'KES',
   features JSON NOT NULL,
   is_active TINYINT(1) NOT NULL DEFAULT 1,
   created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
   updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB`);
  await db.execute(`CREATE TABLE IF NOT EXISTS professional_subscriptions(
   id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
   user_id BIGINT UNSIGNED NOT NULL UNIQUE,
   plan_id BIGINT UNSIGNED NOT NULL,
   status ENUM('active','pending','cancelled','expired') NOT NULL DEFAULT 'active',
   started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
   ends_at DATETIME NULL,
   auto_renew TINYINT(1) NOT NULL DEFAULT 0,
   created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
   updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
   CONSTRAINT fk_prof_subscription_user FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
   CONSTRAINT fk_prof_subscription_plan FOREIGN KEY(plan_id) REFERENCES professional_plans(id)
  ) ENGINE=InnoDB`);
  await db.execute(`CREATE TABLE IF NOT EXISTS professional_upgrade_requests(
   id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
   user_id BIGINT UNSIGNED NOT NULL,
   current_plan_id BIGINT UNSIGNED NOT NULL,
   requested_plan_id BIGINT UNSIGNED NOT NULL,
   status ENUM('pending','contacted','approved','rejected','cancelled') NOT NULL DEFAULT 'pending',
   notes VARCHAR(500) NULL,
   created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
   updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
   INDEX idx_prof_upgrade_status(status,created_at),
   CONSTRAINT fk_upgrade_user FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
   CONSTRAINT fk_upgrade_current FOREIGN KEY(current_plan_id) REFERENCES professional_plans(id),
   CONSTRAINT fk_upgrade_requested FOREIGN KEY(requested_plan_id) REFERENCES professional_plans(id)
  ) ENGINE=InnoDB`);
  for(const p of plans){
   await db.execute(`INSERT INTO professional_plans(code,name,description,monthly_price,features)
    VALUES(?,?,?,?,?) ON DUPLICATE KEY UPDATE name=VALUES(name),description=VALUES(description),features=VALUES(features)`,
    [p.code,p.name,p.description,p.price,JSON.stringify(p.features)]);
  }
  await db.execute(`INSERT IGNORE INTO professional_subscriptions(user_id,plan_id,status)
   SELECT pp.user_id,pl.id,'active' FROM professional_profiles pp
   JOIN professional_plans pl ON pl.code='basic'
   WHERE pp.verification_status='verified'`);
  console.log('Professional plans and subscription centre migration complete. Basic subscriptions assigned to verified professionals.');
 }catch(e){console.error(e);process.exitCode=1;}
 finally{await db.end();}
})();
