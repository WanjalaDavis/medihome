require('dotenv').config();
const crypto=require('crypto');
const db=require('../config/db');
(async()=>{
 const conn=await db.getConnection();
 try{
  await conn.beginTransaction();
  const suffix=crypto.randomUUID();
  const [patient]=await conn.execute("INSERT INTO users(full_name,email,phone,password_hash,role) VALUES(?,?,?,?, 'patient')",['Marketplace Test Patient',`patient-${suffix}@example.test`,'0700000001','test-hash']);
  const [owner]=await conn.execute("INSERT INTO users(full_name,email,phone,password_hash,role) VALUES(?,?,?,?, 'pharmacy')",['Marketplace Test Pharmacy',`pharmacy-${suffix}@example.test`,'0700000002','test-hash']);
  const [pharmacy]=await conn.execute("INSERT INTO pharmacies(owner_user_id,name,licence_number,address,approval_status) VALUES(?,?,?,?, 'approved')",[owner.insertId,'Marketplace Test Pharmacy','TEST-'+suffix,'Test Town']);
  const [product]=await conn.execute("INSERT INTO medicine_products(pharmacy_id,name,price,stock_quantity,requires_prescription,status) VALUES(?,?,?,10,0,'active')",[pharmacy.insertId,'Test non-prescription item',125]);
  const [locked]=await conn.execute("SELECT p.id,p.name,p.price,p.stock_quantity,p.requires_prescription,p.pharmacy_id,ph.approval_status FROM medicine_products p JOIN pharmacies ph ON ph.id=p.pharmacy_id WHERE p.id=? AND p.status='active' FOR UPDATE",[product.insertId]);
  if(!locked.length||locked[0].approval_status!=='approved'||locked[0].stock_quantity!==10)throw new Error('Approved product stock lock check failed.');
  const [order]=await conn.execute("INSERT INTO medicine_orders(patient_id,pharmacy_id,total_amount,status,delivery_address,customer_note) VALUES(?,?,?,'pending',?,?)",[patient.insertId,pharmacy.insertId,250,'Test address',null]);
  await conn.execute('INSERT INTO medicine_order_items(order_id,product_id,product_name,quantity,unit_price,subtotal,requires_prescription) VALUES(?,?,?,?,?,?,?)',[order.insertId,product.insertId,locked[0].name,2,locked[0].price,250,0]);
  await conn.execute('UPDATE medicine_products SET stock_quantity=stock_quantity-2 WHERE id=?',[product.insertId]);
  const [[reserved]]=await conn.execute('SELECT stock_quantity FROM medicine_products WHERE id=?',[product.insertId]);
  if(reserved.stock_quantity!==8)throw new Error('Order stock reservation did not decrement inventory.');
  const [items]=await conn.execute('SELECT product_id,quantity FROM medicine_order_items WHERE order_id=?',[order.insertId]);
  for(const item of items)await conn.execute('UPDATE medicine_products SET stock_quantity=stock_quantity+? WHERE id=? AND pharmacy_id=?',[item.quantity,item.product_id,pharmacy.insertId]);
  await conn.execute("UPDATE medicine_orders SET status='cancelled' WHERE id=?",[order.insertId]);
  const [[restored]]=await conn.execute('SELECT stock_quantity FROM medicine_products WHERE id=?',[product.insertId]);
  if(restored.stock_quantity!==10)throw new Error('Order cancellation did not restore reserved inventory.');
  await conn.rollback();
  console.log('Marketplace transaction test passed: approved pharmacy, order item snapshot, stock reservation and cancellation stock restoration.');
 }catch(err){await conn.rollback();throw err;}
 finally{conn.release();await db.end();}
})().catch(err=>{console.error(err);process.exit(1);});
