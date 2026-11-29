# MediHome administrator setup

Administrator accounts are intentionally not created through public registration. Create the first super administrator from the project terminal after the database is running.

Open PowerShell in the MediHome folder and run:

```powershell
$env:ADMIN_NAME = Read-Host "Administrator full name"
$env:ADMIN_EMAIL = Read-Host "Administrator email"
$secure = Read-Host "Choose a strong administrator password" -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
  $env:ADMIN_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
  npm run create-admin
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
  Remove-Item Env:ADMIN_NAME, Env:ADMIN_EMAIL, Env:ADMIN_PASSWORD -ErrorAction SilentlyContinue
}
```

Use a unique password of at least 12 characters. The password is entered as a hidden secure prompt and is not written to the project files.

After the script confirms that the administrator was created, visit:

`http://localhost:3000/login`

Sign in with the administrator email and password. The application checks the account's database role and sends administrators to `/admin`; ordinary patients continue to `/dashboard`. Public registration always creates patient accounts and does not expose an administrator registration option.

## Dashboard data

The administrator dashboard reads its totals and chart datasets from the MySQL database. Registration activity, account distribution, appointment status, recent users, verification queues and audit events are not hard-coded sample metrics.
