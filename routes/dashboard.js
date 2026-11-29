const router=require('express').Router();
const {requireAuth}=require('../middleware/auth');
const db=require('../config/db');
router.get('/',requireAuth,async(req,res,next)=>{
 try{
  const user=req.session.user;
  if(user.role==='admin')return res.redirect('/admin');
  if(['professional','pharmacy','institution'].includes(user.role))return res.redirect('/apply');
  const stats={appointments:0,orders:0,requests:0};
  const [[a]]=await db.execute('SELECT COUNT(*) AS total FROM appointments WHERE patient_id=?',[user.id]);
  const [[o]]=await db.execute('SELECT COUNT(*) AS total FROM medicine_orders WHERE patient_id=?',[user.id]);
  const [[h]]=await db.execute('SELECT COUNT(*) AS total FROM home_visit_requests WHERE patient_id=?',[user.id]);
  stats.appointments=a.total;stats.orders=o.total;stats.requests=h.total;
  res.render('dashboards/index',{title:'Overview',stats});
 }catch(err){next(err);}
});
module.exports=router;
