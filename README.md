# MediHome

Integrated digital healthcare marketplace and home healthcare platform.

## Stack
- Node.js 20+, Express, EJS, Bootstrap 5
- MySQL / MariaDB (XAMPP supported)
- MySQL-backed sessions

## Local setup
1. Start Apache and MySQL in XAMPP.
2. Create/import the database using database/schema.sql (database: medihome_db).
3. Copy .env.example to .env and set local database credentials and a long random SESSION_SECRET.
4. Install packages: npm install.
5. Apply the provider application migration: npm run migrate-applications.
6. Apply the medicine marketplace migration: npm run migrate-marketplace.
7. Apply the prescription workflow migration: npm run migrate-prescriptions.
8. Apply the M-Pesa payment migration: npm run migrate:payments.
9. Create the first administrator using the secure PowerShell instructions in ADMIN_SETUP.md.
10. Start the app: npm run dev, then visit http://localhost:3000.

## Provider verification
All public signups create patient accounts. A signed-in patient can submit a professional, pharmacy or institution application at /apply. Applications require a current PDF/JPG/PNG licence document (max 5 MB), stored in storage/applications outside the public web root. Administrators review the application and can securely open its document from the admin verification queue. Approval activates the account; rejection prevents provider access.

Regulatory verification is currently a manual administrative process. Regulator names are captured for review; no live regulator API integration is claimed.

## Medicine marketplace
- Approved pharmacies manage medicine catalogue entries and stock from /pharmacy/products.
- Patients browse approved pharmacy products at /marketplace and track requests at /marketplace/orders.
- Non-prescription requests reserve stock and remain pending until the pharmacy confirms or declines them. Declining returns reserved stock.
- Prescription-only products require a PDF/JPG/PNG upload (max 5 MB) when a patient requests an order. Files are stored privately under storage/prescriptions, never in the public static directory. Patients must explicitly consent to share the prescription with the selected pharmacy; the consent timestamp is stored with the order.
- Only the approved pharmacy that owns the order can view its prescription through an authenticated, no-store route.
- Prescription requests remain pending until the pharmacy reviews them. Approval is recorded with reviewer and timestamp; only then can the pharmacy confirm the order.
- Rejection cancels the order, records the decision and returns reserved stock. The patient sees the review state and any pharmacy note.
- File extension and declared MIME type are checked, followed by PDF/JPEG/PNG file-signature validation. Production deployment should add malware scanning, encrypted storage, retention/deletion controls and access monitoring.

## M-Pesa and order fulfilment
- Safaricom Daraja STK Push is implemented through a dedicated service with OAuth access-token caching, Kenyan phone normalization and Nairobi-time STK password generation.
- M-Pesa checkout is disabled by default. Enable it only after setting valid Daraja sandbox credentials, a cryptographically random callback token (at least 32 characters) and a public HTTPS callback URL in the private .env file.
- Callback URL format: https://YOUR_PUBLIC_HOST/payments/mpesa/callback/YOUR_CALLBACK_TOKEN. The callback token must exactly match MPESA_CALLBACK_TOKEN and contain at least 32 random characters. Generate one locally with Node.js crypto.randomBytes(32).toString("hex").
- Sandbox API base is https://sandbox.safaricom.co.ke. Production uses https://api.safaricom.co.ke and must only be enabled after Safaricom production approval and a live business shortcode/passkey are configured.
- Patients can pay only after the pharmacy confirms the order and any required prescription has been approved. STK Push requests use the server-stored order total; amounts must be whole Kenyan shillings and cannot exceed KES 150,000 per prompt.
- A payment is marked paid only after a callback matches the stored CheckoutRequestID, expected amount, expected phone number and a unique M-Pesa receipt. Duplicate callbacks are idempotent. Mismatched or late callbacks are flagged for manual review.
- Pharmacies can move paid orders through confirmed → processing → dispatched → completed. Preparation and dispatch are blocked until payment is confirmed.
- Unpaid pending/confirmed orders may be cancelled with reserved stock restored. Paid orders cannot be cancelled in the pharmacy workflow because automated refunds are not implemented.
- This local-only app cannot receive Safaricom callbacks from the internet. Use a secure HTTPS tunnel or deploy the app with a stable public HTTPS URL before enabling sandbox STK Push.
- Do not commit consumer keys, consumer secrets, passkeys, callback tokens or live credentials. Never ask a patient for their M-Pesa PIN.
- No GPS courier tracking, automatic dispensing, refunds or payment reconciliation dashboard is implemented yet.

## Appointment booking
- Patients can search MediHome-verified professionals at /appointments and request future appointments.
- Patients can track requests at /appointments/mine.
- Verified professionals manage requests at /provider/appointments, with pending → confirmed / declined and confirmed → completed transitions.
- Only active professional accounts with a verified professional profile appear in the patient directory.
- Appointment notifications are currently in-app only; SMS, email reminders, calendar sync and availability-slot management are not yet integrated.

## Security notes
- Session forms use session-bound CSRF tokens; multipart prescription uploads validate the token after Multer has parsed the form.
- Prescription files and provider application documents are stored outside the public web root and are not committed to Git.
- Never commit .env, private uploads, database dumps or real licence/prescription documents.
- Configure HTTPS and a strong session secret in production.
- Configure malware scanning, encryption at rest, backup, retention and deletion controls before production use.
- Daraja callbacks do not provide a cryptographic signature in the standard STK Push flow. MediHome uses a high-entropy secret callback path and correlates callback identifiers with stored payment attempts; keep the callback token private and use HTTPS.
- This project is a software platform prototype, not a substitute for clinical governance, pharmacy regulation, privacy impact assessment or healthcare legal review.

## Checks
- npm run check:applications — compiles and renders templates and checks application, pharmacy, marketplace, prescription and appointment SQL.
- npm run test:csrf — verifies CSRF protection.
- npm run test:marketplace — exercises stock reservation and cancellation in a rolled-back test transaction.
- npm run test:prescriptions — exercises prescription review, confirmation gating, rejection and stock restoration in a rolled-back transaction.
- npm run test:appointments — exercises verified-provider booking and appointment state transitions in a rolled-back test transaction.
- npm run test:mpesa — checks Kenyan phone normalization, STK password generation, callback metadata parsing and callback-token comparison.
- npm run test:payments — checks payment-attempt persistence, paid-state reconciliation and unique checkout IDs in a rolled-back test transaction.
- npm run migrate:payments — creates M-Pesa payment records and the order payment state.
- npm audit — checks dependency advisories.
