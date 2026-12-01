const multer=require('multer');
const path=require('path');
const fs=require('fs');
const crypto=require('crypto');
const root=path.join(__dirname,'..','storage','medicine-images');
fs.mkdirSync(root,{recursive:true});
const allowed={'image/jpeg':['.jpg','.jpeg'],'image/png':['.png'],'image/webp':['.webp']};
const upload=multer({storage:multer.diskStorage({destination:(_r,_f,cb)=>cb(null,root),filename:(_r,f,cb)=>cb(null,crypto.randomUUID()+path.extname(f.originalname).toLowerCase())}),limits:{fileSize:3*1024*1024,files:1},fileFilter:(_r,f,cb)=>{const ext=path.extname(f.originalname).toLowerCase();cb(allowed[f.mimetype]?.includes(ext)?null:new Error('Upload a JPG, PNG or WebP medicine image (maximum 3 MB).'),!!allowed[f.mimetype]?.includes(ext));}});
module.exports={upload,root};
