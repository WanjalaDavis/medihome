# MediHome

Integrated digital healthcare marketplace and home healthcare platform.

## Stack
- Node.js 20+, Express, EJS, Bootstrap 5
- MySQL / MariaDB (XAMPP supported)
- MySQL-backed sessions

## Local setup
1. Start Apache and MySQL in XAMPP.
2. Create/import the database using `database/schema.sql` (database: `medihome_db`).
3. Copy `.env.example` to `.env` and set the local database credentials and a long random `SESSION_SECRET`.
4. Install packages: `npm install`.
5. Apply the provider application migration: `npm run migrate-applications`.
6. Create the first administrator using the secure PowerShell instructions in `ADMIN_SETUP.md`.
7. Start the app: `npm run dev`, then visit http://localhost:3000.

## Provider verification
All public signups create patient accounts. A signed-in patient can submit a professional, pharmacy or institution application at `/apply`. Applications require a current PDF/JPG/PNG licence document (max 5 MB), stored in `storage/applications` outside the public web root. Administrators review the application and can securely open its document from the admin verification queue. Approval activates the account; rejection prevents provider access.

Regulatory verification is currently a manual administrative process. Regulator names are captured for review; no live regulator API integration is claimed.

## Security notes
- Never commit `.env`, private uploads, database dumps or real licence documents.
- Configure HTTPS and a strong session secret in production.
- Set up backups, malware scanning and retention controls for uploaded licence documents before production use.
- This project is a software platform prototype, not a substitute for clinical governance, pharmacy regulation, privacy impact assessment or healthcare legal review.
