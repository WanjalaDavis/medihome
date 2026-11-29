# MediHome administrator setup

Administrator accounts are intentionally not created through public registration. First apply the administrator schema with `npm run migrate:admin-control`, then create the first super administrator from the project terminal after the database is running.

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

## Super administrator control centre

The first administrator created with `npm run create-admin` is inserted with the super-administrator role and its full permission set in the same database transaction. Existing administrator accounts are provisioned when the administrator-control migration runs. The super administrator can open the additional management modules from the sidebar:

- `/admin/users` — search/filter accounts and suspend or reactivate non-admin accounts. A reason is required and stored with the action.
- `/admin/administrators` — create additional administrator accounts and assign platform, finance, verification or support roles. Public registration cannot create administrators.
- `/admin/finance` — view order totals and M-Pesa collections, pending/failed/review payments and recent transaction references.
- `/admin/audit` — search the latest audit events by actor/entity and filter by action.
- `/admin/settings` — control new registrations, maintenance mode and the platform support email. Maintenance mode blocks non-admin application routes while preserving login, health checks and the admin workspace.

For an existing database, run the administrator control-centre migration once before creating a new administrator. The secure `npm run create-admin` script now creates the administrator and its super-admin permissions profile in one database transaction.

Verify its database queries:

```powershell
npm run test:admin-control
```

Administrator roles are stored in `admin_access`. Existing administrator accounts are provisioned as super administrators by the migration. New administrator accounts receive only the permissions associated with their assigned role. Admin management, finance, verification, settings and audit access are checked on the server on every protected route.

The finance module reports confirmed M-Pesa payment records and order totals; it does not treat unpaid order value as revenue. The audit viewer intentionally excludes medical record contents and chat messages. Administrator actions are logged with actor, action, entity and request IP where available.
