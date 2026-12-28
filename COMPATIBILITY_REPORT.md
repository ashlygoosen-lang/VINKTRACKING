# VINK Track 0.2.3 – Preview compatibility fix
28 December 2026

## Confirmed findings
- Earlier standalone demo used document navigation to switch modes and a nested iframe to simulate a phone. A restricted file viewer can block these operations; the exact browser error on the user's device could not be reproduced directly.
- The previously registered ChatGPT Site had version 0 and neither a live URL nor a preview URL when checked. No new publication, GitHub push or Railway deployment was made.
- Commercial authentication and API endpoints must remain protected against cross-origin framing; the production frame-ancestors and X-Frame-Options protections have not been weakened.

## Fixes
- Separate, self-contained 0.2.3 offline preview; website, customer, admin and mobile screens switch in the same document, using the actual shared application UI. Desktop mobile mode uses a same-document phone layout. No nested frames, page changes, remote images, remote map tiles, live or external payment calls.
- Preview-only form events work inside an embedded browser that denies native form submissions, same origin, popups and top-level navigation. Production bundles exclude demo-switch functionality and mock credentials.
- The offline positional grid shows explicitly labeled sample GPS points and not a street map. The real production map still uses OpenStreetMap tiles with the existing graceful fallback.
- Real client connection failures now show a useful error message. Real card checkout validates the approved HTTPS Paystack hostname and offers a direct secure link on the web if a browser blocks the new tab.
- Android and iOS assets synchronized; Android pilot rebuilt and signed for local testing.

## Tests
- 10/10 unit tests passed, 20/20 full local integration scenarios passed (including actual embedded PostgreSQL, mock Paystack and Traccar, authorization, mobile CORS, frame security, and desktop/mobile Chromium).
- Offline demo desktop and 390px mobile Chrome environments, and a strict sandboxed iframe allowing scripts only: website, customer, administration and mobile screens, sample checkout preparation/verification, trips and service navigation passed with zero nested frames, URL changes, external requests and uncaught JavaScript errors.
- Android pilot APK version 0.2.3 (23) apksigner signature checks passed; built-in frontend server setup and HTTPS handshake, persisted configured origin and sign-in passed in Chromium simulation.
- iOS Xcode source regenerated; Xcode/CocoaPods and physical-device testing are not available. No signed IPA was produced.
- Actual merchant transactions, tracker hardware, device installation, merchant/provider external-service policies and production HTTPS hosting remain unverified.
