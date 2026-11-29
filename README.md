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
9. Apply the medicine order tracking migration: npm run migrate:tracking.
10. Apply courier and live-delivery schema: npm run migrate:delivery.
11. Apply private messaging schema: npm run migrate:chat.
12. Apply account verification and recovery schema: npm run migrate:account-security.
13. Configure APP_BASE_URL and SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_SECURE and MAIL_FROM in .env for real email delivery. Development prints test links in the terminal when SMTP is not configured.
14. Apply administrator control-centre schema: npm run migrate:admin-control.
15. Create the first super administrator using the secure PowerShell instructions in ADMIN_SETUP.md.
16. Apply home visit dispatch schema: npm run migrate:home-visits.
17. Apply the patient-consent medical records migration: npm run migrate:medical-records.
18. Apply private medical documents and lab workflow migration: npm run migrate:medical-documents.
19. Apply medication schedule and adherence schema: npm run migrate:medications.
20. Apply medication notification schema: npm run migrate:medication-notifications.
21. Start the app: npm run dev, then visit http://localhost:3000.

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
- The patient My Orders page now includes a chronological event timeline for order request, prescription review, pharmacy confirmation, M-Pesa result, preparation, dispatch, completion and cancellation. Existing orders receive a baseline event when the tracking migration is applied.

## M-Pesa and order fulfilment
- Safaricom Daraja STK Push is implemented through a dedicated service with OAuth access-token caching, Kenyan phone normalization and Nairobi-time STK password generation.
- M-Pesa checkout is disabled by default. Enable it only after setting valid Daraja sandbox credentials, a cryptographically random callback token (at least 32 characters) and a public HTTPS callback URL in the private .env file.
- Callback URL format: https://YOUR_PUBLIC_HOST/payments/mpesa/callback/YOUR_CALLBACK_TOKEN. The callback token must exactly match MPESA_CALLBACK_TOKEN and contain at least 32 random characters. Generate one locally with Node.js crypto.randomBytes(32).toString("hex").
- Sandbox API base is https://sandbox.safaricom.co.ke. Production uses https://api.safaricom.co.ke and must only be enabled after Safaricom production approval and a live business shortcode/passkey are configured.
- Patients can pay only after the pharmacy confirms the order and any required prescription has been approved. STK Push requests use the server-stored order total; amounts must be whole Kenyan shillings and cannot exceed KES 150,000 per prompt.
- A payment is marked paid only after a callback matches the stored CheckoutRequestID, expected amount, expected phone number and a unique M-Pesa receipt. Duplicate callbacks are idempotent. Mismatched or late callbacks are flagged for manual review.
- Pharmacies confirm paid orders and start preparation. A courier confirms collection to move the order to dispatched; the patient handover PIN is required to mark it completed. Preparation is blocked until payment is confirmed.
- Every pharmacy fulfilment transition is recorded in the order event history and shown to the patient. Payment failures and manual-review states are also recorded.
- Unpaid pending/confirmed orders may be cancelled with reserved stock restored. Paid orders cannot be cancelled in the pharmacy workflow because automated refunds are not implemented.
- Pharmacies assign active courier accounts to paid orders that have entered preparation. Courier accounts are created by an administrator using npm run create-courier.
- Couriers confirm pharmacy collection, optionally start GPS sharing from their phone, update delivery progress and verify a six-digit patient handover PIN before an order can be marked completed.
- Patients see the courier's name, phone, handover PIN and a live OpenStreetMap view while a courier shares GPS. The map refreshes every five seconds; the courier browser submits GPS updates about every eight seconds.
- GPS is opt-in per courier, requires HTTPS and browser location permission, and stops when the courier stops sharing or closes the page. Old GPS points are pruned after two hours and cleared when delivery is completed. This is not guaranteed continuous tracking if the courier's phone loses connectivity, GPS permission or battery.
- The six-digit handover PIN is encrypted for patient display and stored as a bcrypt hash for courier verification. Keep SESSION_SECRET stable; rotating it makes existing patient PINs unreadable.
- Live GPS and delivery confirmation are prototype features; production should add courier identity checks, SMS delivery PINs, consent/privacy notices, retention controls, background tracking policy, delivery exception handling and monitoring. Automatic dispensing and external delivery-provider integration are not implemented.
- This local-only app cannot receive Safaricom callbacks from the internet. Use a secure HTTPS tunnel or deploy the app with a stable public HTTPS URL before enabling sandbox STK Push.
- Do not commit consumer keys, consumer secrets, passkeys, callback tokens or live credentials. Never ask a patient for their M-Pesa PIN.

## Medical document uploads and laboratory workflow
- Patients can upload their own medical documents (PDF, JPG or PNG, maximum 10 MB) with a category and title. Files are stored under private `storage/medical-documents`, never in the public static directory.
- Downloads require authentication. Patients can download their own documents; only active verified professionals with current patient consent can download that patient's files. Downloads are audited and served as attachments with `nosniff` and private no-store caching.
- Uploads are checked against allowed extension/MIME combinations and PDF/JPEG/PNG file signatures. The original filename is never used as the storage filename.
- A verified professional with patient consent can create a laboratory test request and track requested → sample collected → processing → completed, or cancel before completion. Completing a test requires a result summary, and the result is visible to the patient.
- This is a basic workflow for recording requests and reviewed result summaries. It is not connected to a laboratory information system, analyser, specimen barcode workflow, external lab or regulated lab staff identity; do not represent it as a real laboratory integration.
- Run `npm run migrate:medical-documents` on an existing database and `npm run test:medical-documents` to test document ownership, consent and laboratory state transitions.

## Patient medical records and consent
- Patients can grant access to an active, verified MediHome professional by their registered email address. Access expires after 90 days and can be revoked by the patient at any time.
- Only the patient and professionals with active consent can view clinical records. Providers must be verified and active; access checks are enforced on every request.
- Verified professionals with consent can create consultation, diagnosis, laboratory, progress, discharge and other clinical entries, including diagnosis/assessment, clinical notes, treatment plan and optional follow-up date.
- Clinical entries are append-only in this workflow. Corrections should be recorded as a new entry rather than silently overwriting clinical history. Patients can view all their records.
- Consent grants, revocations, professional record views and record creation are written to the audit log. Structured medication orders, external lab integrations, patient export and automated retention/legal holds are not yet implemented.
- Run `npm run migrate:medical-records` and `npm run migrate:medical-documents` on an existing database. Use `npm run test:medical-records` and `npm run test:medical-documents` to verify access and workflow rules.

## Home healthcare dispatch
- Patients submit home visit requests with the required profession, care description, preferred time and visit address.
- Verified professionals see pending requests that match their verified profession (or requests marked for another healthcare professional).
- A conditional database update ensures only one professional can accept a pending request.
- The assigned professional can move a visit from accepted to in progress to completed. Patient cancellation is available only while pending or accepted.
- Assignment and status changes are recorded in the audit log. Provider and patient workspaces show the assigned provider and contact details.
- Dispatch currently uses profession matching and provider acceptance; automatic geospatial matching, distance/availability scoring, live visit tracking and SMS/email notifications remain future work.
- Run npm run migrate:home-visits after updating an existing database and npm run test:home-visits to test acceptance races and visit state transitions.

## Appointment booking
- Patients can search MediHome-verified professionals at /appointments and request future appointments.
- Patients can track requests at /appointments/mine.
- Verified professionals manage requests at /provider/appointments, with pending → confirmed / declined and confirmed → completed transitions.
- Only active professional accounts with a verified professional profile appear in the patient directory.
- Appointment notifications are currently in-app only; SMS, email reminders, calendar sync and availability-slot management are not yet integrated.

## Patient-professional messaging and calls
- The /messages workspace uses a WhatsApp-inspired two-pane layout with searchable contacts and recent conversations.
- Patient accounts can search active, verified medical professionals by name, email, profession or speciality. Verified professionals can search active patient accounts by name or email.
- Server-side authorization restricts every conversation, history request, attachment download, real-time message and call signal to a patient ↔ verified-professional pair. Pharmacy, institution, admin, unverified professional and patient-to-patient conversations are blocked.
- Text messages are delivered in real time with Socket.IO. Opening a conversation records read timestamps and sends read receipts.
- Images, PDF, Word and Excel documents can be shared. Voice notes are recorded in the browser with MediaRecorder. Attachments are limited to 20 MB, checked against file signatures where supported, and stored under storage/chat outside the public static directory. Downloads require an authenticated participant session.
- Audio and video calls use browser WebRTC with authenticated Socket.IO signaling and Google STUN servers. Both users must be online in the chat, grant microphone/camera permission and use HTTPS (localhost is allowed for local development).
- STUN-only calling may fail on restrictive networks or some mobile carriers. A TURN relay service, call notifications/ringing outside the chat page, call history, recording consent workflow and real-device network testing are still required before production.
- Chat attachments are private to the two participants but are not end-to-end encrypted. Production should add encrypted object storage, malware scanning, retention/deletion controls, abuse reporting, privacy notices and healthcare-specific communication policies.
- Run npm run migrate:chat after updating an existing database. Run npm run test:chat to verify patient/professional eligibility rules.

## Account verification and recovery
- New patient registrations create a one-time email verification link. Login is blocked until the address is verified.
- Verification tokens are stored as SHA-256 hashes, expire after 24 hours and are single-use. Resend is rate-limited and uses a generic response.
- Password recovery uses one-time SHA-256 token hashes that expire after one hour. The request response does not disclose whether an email is registered.
- Password reset updates the bcrypt password hash and invalidates outstanding reset links. Password changes renew the current session.
- Existing accounts present when the account-security migration is first applied are grandfathered as verified to avoid locking out existing users. New registrations must verify their email.
- Configure SMTP and APP_BASE_URL before production. Development mode prints generated verification/reset links to the server terminal only.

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
- npm run migrate:tracking — creates the patient order event history and adds a baseline for existing orders.
- npm run migrate:delivery — adds courier accounts, delivery assignments, patient handover PINs and GPS storage.
- npm run create-courier — creates a courier account from the local administrator terminal; the password is entered without echoing.
- npm run test:delivery — checks courier assignment, PIN encryption/hash verification, GPS coordinate persistence and ownership in a rolled-back test transaction.
- npm run migrate:chat — adds message attachment metadata and chat message types.
- npm run test:chat — verifies patient-to-verified-professional access and blocks patient-to-patient, pharmacy and unverified-professional chats.
- npm run migrate:account-security — creates one-time verification/reset token storage and grandfathers existing accounts as verified.
- npm run test:account-security — verifies token expiry, purpose binding, one-time use and session invalidation.
- npm run migrate:home-visits — adds provider assignment and visit lifecycle timestamps.
- npm run test:home-visits — verifies profession matching, single-provider acceptance, start/completion and patient cancellation rules.
- npm run test:tracking — checks order timeline persistence and patient-owned order lookup in a rolled-back test transaction.
- npm audit — checks dependency advisories.


## Clinician-issued prescriptions
- Verified professionals can issue structured prescriptions only while the patient has active, explicit medical-record consent.
- Each prescription stores medicine name, strength, dosage, frequency, duration, quantity, refill count and instructions. An issue event is also added to the patient's append-only medical record and audited.
- Patients can view their prescriptions at /prescriptions/mine and send an active prescription to an approved pharmacy.
- The approved pharmacy receives the referral in /prescriptions/pharmacy/inbox and can move it through sent → reviewed → dispensed, or reject it. Dispensing is recorded only when the pharmacy explicitly confirms it.
- This is a prescription/referral and dispensing-record workflow; it does not automatically create a paid marketplace order, reserve inventory, validate clinical appropriateness, or integrate with a regulator or pharmacy dispensing system. Clinical review and actual supply remain the responsibility of the licensed professional/pharmacy.
- npm run migrate:clinical-prescriptions — creates structured prescription, item and pharmacy referral tables.
- npm run test:clinical-prescriptions — checks clinician prescription, patient consent, pharmacy referral and dispensing persistence in a rolled-back transaction.


## Clinician prescription marketplace checkout
- The patient marketplace now matches active clinician-issued prescription items to approved pharmacy products by medicine name and strength.
- A patient can select the prescribed item, see the prescribed dosage/frequency/duration, choose a quantity within the remaining prescribed amount, review current pharmacy stock and submit a checkout request without retyping medicine details.
- The patient explicitly authorises sharing the selected prescription with the pharmacy at checkout. The order stores links to both the clinical prescription and its medicine item; inventory is reserved transactionally and audited.
- Pharmacy orders show the linked prescriber and prescribed directions. Pharmacy confirmation, payment, preparation, courier fulfilment and actual dispensing remain separate steps.
- A medicine must be marked prescription-only and match the medicine name plus strength exactly. The patient cannot exceed the remaining prescribed quantity across non-cancelled orders.
- npm run migrate:prescription-checkout — adds the prescription-to-order foreign-key links.
- npm run test:prescription-checkout — checks exact medicine/strength matching, prescription linkage, prescribed quantity limits, prescription-only enforcement and stock reservation in a rolled-back transaction.


## Medication management

Patients can open **/medications** to build personal reminder schedules from active clinician-issued prescription items, record each day's dose as taken or skipped, and submit refill requests to approved pharmacies. Reminder times are personal prompts only; the prescribed medicine, dosage, frequency and duration remain clinician-authored and cannot be changed from this module. A reminder for an expiring prescription must include an end date no later than the prescription expiry.

Refill requests are separate from medicine orders and payments. The patient can request no more than the originally prescribed quantity; requests are limited by the clinician-authorised refill count, and an outstanding request prevents duplicate requests against the same refill allowance. An approved pharmacy reviews each request. Approval does not dispense medicine or automatically charge the patient; the patient must arrange a new marketplace order through the normal pharmacy/payment workflow.

Run `npm run migrate:medications` to create medication schedule, adherence and refill-request tables. Run `npm run test:medications` for the transaction-backed workflow test.

Medication reminders now support automated email and opt-in browser push notifications. SMS reminders are not included.


## Automated medication notifications
- The Node.js app starts a reminder worker that checks every 30 seconds for active prescribed medication schedules that have become due. It queues one reminder per schedule per local database date, avoids sending a reminder when the patient has already recorded a dose that day, and tracks email/push delivery independently.
- Email reminders use the existing SMTP transporter and the patient's registered email address. Message content is intentionally generic and does not disclose medicine names or dosage in email subject lines or previews.
- Browser push uses the Web Push protocol with VAPID keys and a root-scope service worker. Patients explicitly opt in from **/medications** on each browser/device; push requires HTTPS (localhost is supported for development) and browser notification permission.
- Run `npm run migrate:medication-notifications` once after updating an existing database. Run `npm run setup:push` to generate VAPID keys in the private local `.env`. Never commit or share `VAPID_PRIVATE_KEY`; configure all three VAPID values as environment variables on the hosted server as well. Keep `SESSION_SECRET` stable because stored browser subscriptions are encrypted with a key derived from it. Rotating this secret requires users to subscribe their browsers again.
- Configure SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS and MAIL_FROM for email delivery. APP_BASE_URL must be the public HTTPS application URL in the hosted environment.
- Delivery attempts are recorded in medication_reminder_notifications. Transient failures are retried after five minutes, up to five attempts; expired browser subscriptions are removed automatically.
- The reminder worker requires a continuously running Node.js process. A serverless deployment that suspends processes needs a separately scheduled worker/cron job. Push is best-effort and depends on device/browser permission, connectivity and OS notification settings; it is not an emergency alert system.


## Administrator control centre

The `/admin` workspace is reserved for administrator accounts. The super administrator can use `/admin/users` for account search and suspension, `/admin/administrators` for role-managed admin accounts, `/admin/verification` for provider/pharmacy/institution application decisions, `/admin/finance` for M-Pesa collections and medicine-order summaries, `/admin/audit` for recorded platform actions, and `/admin/settings` for maintenance and registration controls. The initial schema is applied with `npm run migrate:admin-control`; the secure `npm run create-admin` command then creates a super administrator and permission profile atomically. Run `npm run test:admin-control` to validate the core reporting queries. Account actions require a reason and are audited. Medical record contents and private messages are not exposed to administrators.