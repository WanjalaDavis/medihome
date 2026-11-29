require('dotenv').config();
const db=require('../config/db');
(async()=>{try{
 await db.execute("CREATE TABLE IF NOT EXISTS account_tokens(id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,user_id BIGINT UNSIGNED NOT NULL,purpose ENUM('verify','reset') NOT NULL,token_hash CHAR(64) NOT NULL UNIQUE,expires_at DATETIME NOT NULL,used_at DATETIME NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,INDEX idx_account_tokens_user(user_id,purpose,used_at),INDEX idx_account_tokens_expiry(expires_at),CONSTRAINT fk_account_tokens_user FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE) ENGINE=InnoDB");
 const [result]=await db.execute('UPDATE users SET email_verified_at=COALESCE(email_verified_at,created_at) WHERE email_verified_at IS NULL');
 console.log('Account token table ready. Existing accounts grandfathered as verified:',result.affectedRows);
 }catch(e){console.error(e);process.exitCode=1;}finally{await db.end();}})();