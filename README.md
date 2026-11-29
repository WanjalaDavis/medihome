# MediHome

Integrated digital healthcare marketplace and home healthcare platform.

## Stack
- Node.js 20+, Express, EJS, Bootstrap 5
- MySQL / MariaDB (XAMPP supported)
- MySQL-backed sessions

## Local setup
1. Start Apache and MySQL in XAMPP.
2. Create/import the database using `database/schema.sql` (database: `medihome_db`).
3. Copy `.env.example` to `.env` and set local database credentials and a long random `SESSION_SECRET`.
4. Install packages: `npm install`.
5. Apply the provider application migration: `npm run migrate-applications`.
6. Apply the medicine marketplace migration: `npm run migrate-marketplace`.
7. Apply the prescription workflow migration: `npm run migrate-prescriptions`.
8. Create the first administrator using the secure PowerShell instructions in `ADMIN_SETUP.md`.
9. Start the app: `npm run dev`, then visit http://localhost:3000.

## Provider verification
All public signups create patient accounts. A signed-in patient can submit a professional, pharmacy or institution application at `/apply`. Applications require a current PDF/JPG/PNG licence document (max 5 MB), stored in `storage/applications` outside the public web root. Administrators review the application and can securely open its document from the admin verification queue. Approval activates the account; rejection prevents provider access.

Regulatory verification is currently a manual administrative process. Regulator names are captured for review; no live regulator API integration is claimed.

## Medicine marketplace
- Approved pharmacies manage medicine catalogue entries and stock from `/pharmacy/products`.
- Patients browse approved pharmacy products at `/marketplace` and track requests at `/marketplace/orders`.
- Non-prescription requests reserve stock and remain pending until the pharmacy confirms or declines them. Declining returns reserved stock.
- Prescription-only products require a PDF/JPG/PNG upload (max 5 MB) when a patient requests an order. Files are stored privately under `storage/prescriptions`, never in the public static directory. Patients must explicitly consent to share the prescription with the selected pharmacy; the consent timestamp is stored with the order.
- Only the approved pharmacy that owns the order can view its prescription through an authenticated, no-store route.
- Prescription requests remain pending until the pharmacy reviews them. Approval is recorded with reviewer and timestamp; only then can the pharmacy confirm the order.
- Rejection cancels the order, records the decision and returns reserved stock. The patient sees the review state and any pharmacy note.
- File extension and declared MIME type are checked, followed by PDF/JPEG/PNG file-signature validation. Production deployment should add malware scanning, encrypted storage, retention/deletion controls and access monitoring.
- No payment gateway, delivery dispatch integration or automatic medicine dispensing is enabled.

## Appointment booking
- Patients can search MediHome-verified professionals at `/appointments` and request future appointments.
- Patients can track requests at `/appointments/mine`.
- Verified professionals manage requests at `/provider/appointments`, with pending → confirmed / declined and confirmed → completed transitions.
- Only active professional accounts with a verified professional profile appear in the patient directory.
- Appointment notifications are currently in-app only; SMS, email reminders, calendar sync and availability-slot management are not yet integrated.

## Security notes
- Session forms use session-bound CSRF tokens; multipart prescription uploads validate the token after Multer has parsed the form.
- Prescription files and provider application documents are stored outside the public web root and are not committed to Git.
- Never commit `.env`, private uploads, database dumps or real licence/prescription documents.
- Configure HTTPS and a strong session secret in production.
- Set up backups, malware scanning, encryption at rest and retention controls before production use.
- This project is a software platform prototype, not a substitute for clinical governance, pharmacy regulation, privacy impact assessment or healthcare legal review.

## Checks
- `npm run check:applications` — compiles and renders templates and checks application, pharmacy, marketplace, prescription and appointment SQL.
- `npm run test:csrf` — verifies CSRF protection.
- `npm run test:marketplace` — exercises stock reservation and cancellation in a rolled-back test transaction.
- `npm run test:prescriptions` — exercises prescription review, confirmation gating, rejection and stock restoration in a rolled-back transaction.
- `npm run test:appointments` — exercises verified-provider booking and appointment state transitions in a rolled-back test transaction.
- `npm audit` — checks dependency advisories.
