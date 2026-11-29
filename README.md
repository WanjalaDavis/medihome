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
7. Create the first administrator using the secure PowerShell instructions in `ADMIN_SETUP.md`.
8. Start the app: `npm run dev`, then visit http://localhost:3000.

## Provider verification
All public signups create patient accounts. A signed-in patient can submit a professional, pharmacy or institution application at `/apply`. Applications require a current PDF/JPG/PNG licence document (max 5 MB), stored in `storage/applications` outside the public web root. Administrators review the application and can securely open its document from the admin verification queue. Approval activates the account; rejection prevents provider access.

Regulatory verification is currently a manual administrative process. Regulator names are captured for review; no live regulator API integration is claimed.

## Medicine marketplace
- Approved pharmacies can manage medicine catalogue entries and stock from `/pharmacy/products`.
- Patients can search products from approved pharmacies at `/marketplace` and review requests at `/marketplace/orders`.
- Non-prescription order requests reserve stock and remain pending until the pharmacy confirms or declines them. Declining returns reserved stock.
- Prescription-required products are labelled and cannot be ordered through ordinary checkout. A secure prescription submission and pharmacist review workflow is still required before enabling prescription ordering.
- No payment gateway, delivery dispatch integration or automatic medicine dispensing is enabled at this stage.

## Appointment booking
- Patients can search MediHome-verified professionals at `/appointments` and request future appointments.
- Patients can track requests at `/appointments/mine`.
- Verified professionals manage requests at `/provider/appointments`, with pending → confirmed / declined and confirmed → completed transitions.
- Only active professional accounts with a verified professional profile appear in the patient directory.
- Appointment notifications are currently in-app only; SMS, email reminders, calendar sync and availability-slot management are not yet integrated.

## Security notes
- Session forms use session-bound CSRF tokens; password login and registration are rate-limited.
- Never commit `.env`, private uploads, database dumps or real licence documents.
- Configure HTTPS and a strong session secret in production.
- Set up backups, malware scanning and retention controls for uploaded licence documents before production use.
- This project is a software platform prototype, not a substitute for clinical governance, pharmacy regulation, privacy impact assessment or healthcare legal review.

## Checks
- `npm run check:applications` — compiles and renders templates and checks application, pharmacy, marketplace and appointment SQL.
- `npm run test:csrf` — verifies CSRF protection.
- `npm run test:marketplace` — exercises stock reservation and cancellation in a rolled-back test transaction.
- `npm run test:appointments` — exercises verified-provider booking and appointment state transitions in a rolled-back test transaction.
- `npm audit` — checks dependency advisories.
