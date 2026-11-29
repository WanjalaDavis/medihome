require('dotenv').config();
const crypto=require('crypto'),bcrypt=require('bcryptjs');
const db=require('../config/db');const {encrypt,decrypt}=require('../services/delivery-code');
(async()=>{const c=await db.getConnection();try{
 await c.beginTransaction();const key=crypto.randomUUID();
 async function user(role,label){const [r]=await c.execute('INSERT INTO users(full_name,email,phone,password_hash,role) VALUES(?,?,?,?,?)',[label+' '+key,label.toLowerCase()+'-'+key+'@example.test','0700000400', 'test-hash',role]);return r.insertId;}
 const patient=await user('patient','GPS Test Patient'),owner=await user('pharmacy','GPS Test Pharmacy'),courier=await user('courier','GPS Test Courier');
 const [ph]=await c.execute("INSERT INTO pharmacies(owner_user_id,name,licence_number,address,approval_status) VALUES(?,?,?,?,'approved')",[owner,'GPS Test Pharmacy','GPS-'+key,'Nairobi']);
 const [o]=await c.execute("INSERT INTO medicine_orders(patient_id,pharmacy_id,total_amount,status,delivery_address,payment_status,prescription_status) VALUES(?,?,100,'processing',?,'paid','not_required')",[patient,ph.insertId,'Test delivery address']);
 const pin='482615',hash=await bcrypt.hash(pin,4),enc=encrypt(pin);
 const [d]=await c.execute("INSERT INTO medicine_deliveries(order_id,courier_user_id,assigned_by,status,delivery_address,delivery_code_hash,delivery_code_enc) VALUES(?,?,?,'assigned',?,?,?)",[o.insertId,courier,owner,'Test delivery address',hash,enc]);
 await c.execute("UPDATE medicine_deliveries SET status='on_the_way' WHERE id=?",[d.insertId]);
 await c.execute('INSERT INTO delivery_locations(delivery_id,latitude,longitude,accuracy_m) VALUES(?,?,?,?)',[d.insertId,-1.286389,36.817223,12]);
 const [[point]]=await c.execute('SELECT latitude,longitude FROM delivery_locations WHERE delivery_id=? ORDER BY id DESC LIMIT 1',[d.insertId]);
 if(Number(point.latitude)!==-1.286389||Number(point.longitude)!==36.817223)throw Error('GPS coordinate persistence failed');
 const [[delivery]]=await c.execute('SELECT d.status,u.id AS courier_id,o.patient_id FROM medicine_deliveries d JOIN users u ON u.id=d.courier_user_id JOIN medicine_orders o ON o.id=d.order_id WHERE d.id=?',[d.insertId]);
 if(delivery.status!=='on_the_way'||Number(delivery.courier_id)!==courier||Number(delivery.patient_id)!==patient)throw Error('Courier assignment or patient ownership check failed');
 if(decrypt(enc)!==pin||!(await bcrypt.compare(pin,hash)))throw Error('Delivery PIN encryption/hash check failed');
 await c.rollback();console.log('Live delivery test passed: courier assignment, encrypted patient PIN, hashed PIN verification, GPS coordinate persistence and patient/courier linkage. All test rows rolled back.');
}catch(e){await c.rollback();throw e;}finally{c.release();await db.end();}})().catch(e=>{console.error(e);process.exit(1)});
