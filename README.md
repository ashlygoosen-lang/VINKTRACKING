# VINK Track v0.2.3 — compatibility update and full-stack development source

VINK Track is an original vehicle tracking and fleet management development project for authorized private vehicles and business fleets. This package contains the customer website, fleet portal, administration dashboard, shared Android/iOS UI, Node API, PostgreSQL schema/migrations, dedicated Traccar integration, Paystack payment and renewal workflows, account verification, TOTP authentication, and mobile push integration code.

**Status:** tested local development release. The locked Node dependencies, production Vite build, actual PostgreSQL migrations, local API integration and desktop/mobile-width Chromium browser tests passed. Native Android Studio and iOS Xcode project files are included. See FRONTEND_UPDATE_REPORT.md for current frontend verification and TEST_REPORT.md for v0.2.1 build evidence and boundaries. Real tracker hardware, Paystack merchant transactions, Firebase/APNs delivery, signed app-store releases, hosting and commercial acceptance are not validated. No GitHub or Railway resources have been created.

## Offline, compatible frontend preview

For the offline demo, run `python3 preview/build-preview.py ../VINK_Track_Offline_Preview_v0.2.3.html`. This builds a separate mock-only bundle and writes a self-contained HTML file. Open it directly in a browser (not an attachment viewer that disables JavaScript). It has no nested iframe, no external map or payment calls, and no URL reloads when changing views. Production remains fully authenticated and retains its frame protections. See COMPATIBILITY_REPORT.md and the earlier FRONTEND_UPDATE_REPORT.md.

## 1. Local setup

Prerequisites: Node.js 22+, npm, Docker Desktop or Docker Engine with Compose.

1. Copy .env.example to .env. Set ADMIN_EMAIL to your administrator email, ADMIN_PASSWORD to a unique password of at least 16 characters, and DATA_ENCRYPTION_KEY to 64 hexadecimal characters produced by the command below. Keep .env private.
2. Start local dependencies: docker compose up -d
3. Install dependencies: npm ci
4. Apply migrations: npm run migrate
5. Run tests: npm test
6. Build the website: npm run build
7. Start the backend: npm start
8. Open http://localhost:8080. Local Mailpit is available at http://localhost:8025 for verification and password reset test emails. Traccar management UI is at http://localhost:8082.

Create an encrypted-data key using:
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

Never reuse the example PostgreSQL local password in production. For development with Vite, keep the API running and use npm run dev in another terminal. Initial administrator is marked verified; ordinary customers verify an email link before login. Account reset revokes old sessions and preserves MFA. Optional TOTP setup uses a manually entered authenticator key and a fresh unused code. Backup-code and lost-authenticator recovery require a verified support process before commercial launch.

## 2. GPS server and installation

Provision a dedicated Traccar account and access token. Set TRACCAR_TOKEN and TRACCAR_URL. Register a customer, verify their email, and sign in as administrator to assign their device, inspect a Luhn-valid IMEI, and record their ownership/consent evidence reference. Configure the physical Teltonika tracker in its manufacturer configurator using its SIM provider's APN, reachable GPS receiver hostname, TCP port 5027 (standard Teltonika protocol), and correct firmware/protocol. Validate the exact device model and IO decoding using actual hardware before using commercial tracking.

Traccar receives native TCP data separately from the HTTP backend. The backend uses Traccar REST queries for bounded history and status, and maintains a WebSocket session for update notifications and live event capture. A scoped authenticated server-sent-event stream requests a client refresh only for entitled owners or administrators. The client retains a status polling fallback. Missed WebSocket events can be viewed in Traccar event history; a durable replay/backfill queue and production-load tests remain necessary. Mapping shows actual valid positions, not demo positions. Position freshness depends on device reporting. The journey segmentation and distance algorithm estimates journeys from GPS records, and playback joins points without map matching. Standard OSM tiles are for local development; choose licensed production mapping and privacy settings. Configure an appropriate retention policy in Traccar and the application.

Device revocation disables VINK Track access and future auto-renewals, attempts upstream device disable, and flags failures. Direct device reassignment is intentionally blocked until a production-safe transfer workflow can verify ownership, remove old geofences, exclude previous-owner history, and reconcile paid service. Follow hardware/network security and private APN/TLS recommendations; IMEI is not cryptographic identity.

## 3. Payments

Working price proposal in ZAR per vehicle per 30 days: Personal R99 (24-hour history); Premium R149 (7-day history, geofences and mobile push); Fleet R199 (Premium benefits plus browser CSV export). Confirm pricing and benefits commercially.

Use Paystack test mode and approved sandbox credentials first. Provide PAYSTACK_SECRET_KEY and set the public HTTPS callback address and PAYSTACK_MODE. Configure PUBLIC_URL/api/paystack/webhook in Paystack. Set PAYSTACK_WEBHOOK_SECRETS with the separate whsec_ signing secrets (comma-separated during rotation), or use the legacy HMAC full secret key contract until modern signing is enabled. Only authenticated, verified provider transactions matching exact reference, amount, currency and test/live mode update the entitlement. No card PAN or CVV is collected. Test entitlements do not unlock live service.

Manual prepayment is the default. Set RENEWAL_WORKER_ENABLED=true only after the test environment proves all scenarios. Auto-renewal requires explicit consent to the selected 30-day service price, a verified reusable Paystack authorization from the initial real payment, and a server encryption key. The worker stores authorization metadata encrypted, schedules at the paid expiry, atomically claims a period once, and verifies the charge. Ambiguous charges stay pending for reconciliation rather than being resubmitted. A checkout with auto-renew unchecked disables prior automatic renewal; customers can also cancel separately. A cancellation cannot reverse an already submitted charge. Any price change disables the old recurring consent until a fresh checkout.

Customers can request a refund; administration can reject it or explicitly submit a full provider refund when PAYSTACK_ENABLE_REFUNDS=true. An uncertain request is not automatically retried. Signed refund and dispute events enter the administrative review queue and pause future recurring charges. Provider-confirmed full refunds can be verified in the administrator interface and marked refunded; only the exact current paid service period is adjusted automatically. Older-period adjustments, partial refunds, settlements, statutory receipts/tax treatment and chargeback resolution require merchant reconciliation and sandbox/production testing. Do not treat gross receipts as profit or bank settlement. Use a separate test database and enable live workers only after acceptance.

## 4. Android and iOS development

The shared mobile application uses Capacitor 7. Native Android Studio and Xcode project directories and branded icon/splash assets are included. Release builds should set VITE_API_BASE to your official HTTPS origin (no path) in .env.production.local; leave it unset for the pilot app's first-run server configuration. Only connect to the official server provided by VINK Track. With the backend still local, you cannot use a public mobile device until HTTPS hosting is configured. To regenerate native assets: 

npm run mobile:generate -- --android
npm run mobile:generate -- --ios

iOS compilation, signing and IPA generation require macOS plus compatible Xcode and an Apple developer account. Android requires JDK 21, Android SDK 35 and compatible Android Studio/Gradle. From the root, run npm ci, npm run build, npx cap sync android, then on Linux/macOS cd android && ./gradlew assembleDebug (on Windows gradlew.bat assembleDebug). Test builds are not store releases. The generator builds the UI, creates native projects, generates original VINK Track icon/splash assets using the dependency-free PNG generator, applies assets, and syncs plugins. Open with npm run mobile:android or npm run mobile:ios. Configure Firebase for com.vinkgroup.track: place google-services.json in android/app and GoogleService-Info.plist in ios/App/App and add it to the Xcode target; the included AppDelegate already forwards push callbacks. Enable Push Notifications and required signing capabilities, configure APNs with Firebase, and set secure backend Application Default Credentials. iOS push class is deliberately disabled in the included unsigned pilot config to prevent startup termination without a Firebase plist. Set VINK_IOS_FIREBASE_CONFIGURED=true only after adding the plist to the Xcode target, and run npx cap sync ios followed by node scripts/configure-ios.mjs in that same environment. Build from ios/App/App.xcworkspace after CocoaPods installation. Always repeat the configure script after each iOS sync. Test real foreground/background and permission-denied cases; set PUSH_ENABLED=true only after configuring the server. Push messages contain a generic alert notification, no vehicle identity/coordinates on the lock screen. iOS/Android release signing, store listings and privacy disclosures require the developer accounts.

## 5. Operational and deployment gates

Dockerfile is provided for later hosting. Configure HOST=0.0.0.0 only behind trusted private/HTTPS ingress. Provide a private database, separate Traccar TCP receiver, approved map tiles, secure SMTP, secret management, backups, audit retention; run migration as an explicit release step. Do not expose default local credentials or the Traccar management interface. GitHub Actions source-test CI definition is included for later repository setup; no CI run or deployment was performed. Commit the included package-lock.json and keep dependency/security scanning current.

Before launch, rerun database/API and browser E2E tests in the actual deployment, perform Traccar device acceptance, Paystack checkout/recurrence/refund/dispute sandbox tests including retry races, mobile build/signing, push tests, penetration testing and POPIA/legal review. Confirm consent evidence, privacy request handling (manual review in this version), data retention/deletion, incident response, audit access, multi-instance workers and event replay. Installation and support requests can be submitted and scheduled/assigned by administrators; confirm real appointments, pricing and installer arrangements operationally. Do not sell the application as a proven recovery/security guarantee before field-testing it.

References:
- https://wiki.teltonika-gps.com/view/FMC880_First_Start
- https://www.traccar.org/traccar-api/
- https://www.traccar.org/api-reference/
- https://paystack.com/docs/payments/recurring-charges/
- https://paystack.com/docs/v2/developer-tools/integration/webhooks
- https://paystack.com/docs/api/refund/
- https://capacitorjs.com/docs/getting-started
- https://capawesome.io/docs/sdks/capacitor/firebase/cloud-messaging/

## 6. Source package
The archive contains the source and configurations, generated native source/assets and compiled web assets in the native project trees, excluding credentials, dependencies, private keys and compiled mobile executables. Run `npm run source:zip` to regenerate a ZIP from this source tree; it refuses to overwrite an existing archive.


## 7. Repeat the full local QA suite

On an unprivileged Linux development machine, install Node.js 22+ and dependencies:
```sh
npm ci
npm ci --prefix qa
npm run build
npm test
npm run test:system
```
The test creates a disposable PostgreSQL instance, local SMTP, local mock Paystack REST and mock Traccar REST/WebSocket. It uses TCP ports 54349, 18125 and 18080; stop services using those ports first. No external service credentials or real financial actions are needed. Browser QA uses bundled Chromium on supported Linux or set CHROMIUM_PATH to a compatible Chromium executable. QA_VERBOSE=1 enables PostgreSQL logs. The optional QA database binary is a prerelease PostgreSQL 19 test-only dependency; the compose database is PostgreSQL 17 and must also be validated before deploying. The test payment override is accepted only with NODE_ENV=test, PAYSTACK_MODE=test and a loopback HTTP URL; never set it on deployment.

## 8. Later Railway/GitHub deployment
Use the root Dockerfile and locked packages for the web/API service. Add hosted PostgreSQL; run npm run migrate with the real DATABASE_URL as a release/predeploy step. Set the secret environment variables from .env.example, HTTPS PUBLIC_URL, HOST=0.0.0.0, PORT supplied by Railway, and TRUST_PROXY only after confirming trusted ingress. Deploy Traccar in an environment that supports the device's required raw TCP protocol, provision a dedicated scoped credential and configure the physical tracker using its exact manufacturer/model manual. Railway's ordinary HTTP ingress is not a raw tracker TCP listener; a separate TCP-capable service or explicitly supported TCP endpoint is required. Set production mobile VITE_API_BASE before store release. Do not activate production Paystack or push before supervised acceptance testing.

## 9. Supplied Android pilot APK
The separate signed Android pilot (package com.vinkgroup.track.pilot) uses the identical web/backend flows and a secure local Android WebView wrapper with first-run HTTPS server selection. It was compiled and its signature verified; the full Capacitor APK was not completed. Pilot native push and native export/sharing are not enabled; build and configure the included full native Capacitor project for those features. Pilot does not connect until the official HTTPS backend is available. No iOS IPA is supplied: the separate iOS source ZIP must be compiled and signed on a Mac. See android-pilot/README.md and TEST_REPORT.md.
