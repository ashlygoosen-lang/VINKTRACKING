# VINK Track 0.2.1 — local release verification
**Verification date:** 28 December 2026 (SAST). This is a local development/pilot release, not a production acceptance certificate.

## Verified
- Installed and locked the actual npm dependencies; website production build completed. Node 24.24.0, Vite 6.4.6; package scripts require Node 22+.
- Unit test suite: 10/10 passed.
- Local full-stack integration: 18/18 scenarios passed, with a disposable real PostgreSQL 19.0 prerelease instance, HTTP/WS simulation of Traccar, SMTP capture, and a loopback simulated Paystack API. QA does not use live provider credentials or real customer data.
- Browser automation passed for desktop administrator and 390px customer dashboard using Chromium. Map tile network traffic was intentionally blocked in automated tests; tile service availability or real map rendering coverage is not certified.
- The Android **pilot** APK was built from the shared application and the separate android-pilot Java WebView wrapper with Android SDK 35, Build Tools 35.0.0, Java/Eclipse compiler, D8, AAPT2, zipalign and apksigner. APK signature verification passed; package com.vinkgroup.track.pilot, version 0.2.1, version code 21, min API 23, target API 35. The APK uses a non-production test signing key, which is not distributed.
- A desktop Chromium simulation loaded the actual web assets extracted from the APK: mobile server-setup page opened, HTTP URL rejected, mock HTTPS health handshake succeeded, chosen HTTPS origin persisted, sign-in screen opened, and no uncaught JS errors occurred.
- Source has separate full Capacitor Android/iOS native project trees with matching web assets. The Android Gradle build was attempted but full Maven dependency resolution was not completed in this environment, which also has a JRE but no standard javac. The pilot APK is a real independently compiled alternative; it is not the full Capacitor APK and has no Firebase push/native file sharing. Do not market it as production-ready.
- iOS Xcode project generated and synchronized with the browser plugin and Firebase native integration source. CocoaPods and Xcode were not available; no native compilation or code signing was performed. This is iOS source, not an IPA. Push plugin loading is disabled in the initial iOS pilot configuration until real Firebase credentials are bundled.
- Production dependency audit (npm audit --omit=dev): zero known advisories were returned at the time of the audit. This is not a penetration test or assurance of complete security.

## 18 integration scenarios
- PASS: PostgreSQL fresh migration and repeat migration
- PASS: Server health and live-stream mock connection
- PASS: Registration, SMTP verification, customer and admin login
- PASS: Unauthenticated and non-admin authorization
- PASS: Admin registers tracker to verified owner; duplicate rejected
- PASS: Tenant isolation and subscription authorization
- PASS: Checkout price verified; wrong amount rejected; valid payment idempotent
- PASS: Signed payment webhook and invalid signature rejection
- PASS: Live GPS through mock WebSocket and REST; history isolation
- PASS: Geofence create, list, delete and access control
- PASS: Renewal consent and cancellation
- PASS: Admin metrics, installation, finance and privacy
- PASS: Refund request and review rejection without issuing money
- PASS: Desktop admin and mobile-width customer UI via Chromium
- PASS: Provider-confirmed full refund in isolated mock; duplicate verify safe
- PASS: Password reset via SMTP; existing sessions invalidated
- PASS: TOTP setup and one-time-code replay protection
- PASS: Revocation blocks further customer access; logout invalidates session

## Critical commercial acceptance gates
- Confirm physical device manufacturer and exact model/firmware and test a real SIM/authorized tracker with Traccar hardware TCP ingestion, ignition/motion, location frequency, offline/reconnect and positioning accuracy. Mock REST/WebSocket tests do not prove device communication.
- Set up Railway/GitHub later as requested. Configure backend HTTPS origin, secure private database, Traccar TCP service, SMTP, approved Paystack merchant credentials and signed webhooks, Firebase/APNs, and appropriate map tile service; verify provider sandbox flows, recurring payment worker timing, duplicate/retry behavior, real card checkout and provider-specific refund/dispute reconciliation. Actual refund/card transactions were not executed.
- The first-run pilot accepts an operator-supplied HTTPS origin; before public release hardcode your verified VINK Track endpoint in VITE_API_BASE. The Android pilot can coexist with the future standard app (different Android application ID); it cannot be upgraded in-place to the full app. The signing key used for the pilot is ephemeral and not supplied; uninstall pilot before installing a differently signed replacement.
- Native hardware installation, Android WebView on actual phones, Firebase push/background behavior, native export/sharing, iOS real device testing, Google Play/Apple App Store signing/publishing, Apple developer credentials and Xcode/Pods are not verified or supplied.
- Privacy request processing (including export/deletion), service/installer scheduling, support decisions, partial refunds, disputed transactions, lawful financial records, and old vehicle ownership transfer need authorized operational handling. Direct tracker reassignment is deliberately blocked to protect former-owner data. Legal/POPIA compliance review, independent security testing, load/availability tests, production database version 17 regression, recovery/backups, event backfill and field acceptance remain open.
- Prices (R99/R149/R199 per 30 days) and plan benefits are provisional defaults, not a confirmed commercial price list. No actual deployment, real payment, device signal or provider approval is claimed.

## Repeat tests
See README.md and qa/README.md; after installing dependencies run npm run build, npm test, npm run test:system. To verify the embedded Android pilot web UI, run node qa/pilot-test.mjs /path/to/pilot.apk from the repository root with QA dependencies installed.


Final complete root npm dependency audit (production AND development): 0 known advisories after removing the obsolete asset parser, replacing it with original PNG generation, and overriding the Capacitor CLI tar dependency to 8.2.3. Native Android project template regeneration and plugin sync passed after the change. The separately installed QA support dependency tree is test-only and was not included in the root audit.
