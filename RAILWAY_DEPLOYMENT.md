# VINK Track — Railway deployment and acceptance

**Prepared, not deployed.** GitHub is the release source, but the Railway account,
merchant credentials and actual tracker have not yet been connected. This runbook
is for a new project. Review the cost and resource plan before applying it.

## 1. Provision the website and database

Two equivalent approaches:

- Use the reviewed `.railway/railway.ts` Railway IaC definition for a new, linked
  project. Follow the current [Railway IaC workflow](https://docs.railway.com/infrastructure-as-code)
  and inspect the plan before applying. The definition manages the web/API service
  and managed PostgreSQL; do not apply it over an unrelated live project. It leaves
  dashboard-owned secrets alone. The actual Railway CLI plan has not been run.
- Or open [Railway](https://railway.com/dashboard), create a project, add a
  PostgreSQL service named Postgres and deploy the
  [VINKTRACKING repository](https://github.com/ashlygoosen-lang/VINKTRACKING)
  main branch as a service named VINK Track. Use the root Dockerfile, initial one
  replica, pre-deploy command `npm run migrate`, start command
  `node server/index.mjs`, healthcheck `/api/health` (180 s). Railway runs the
  migration with private networking before each release. The database migration
  is transactional and serializes concurrent release jobs using an advisory lock.

Generate a Railway HTTPS domain in the VINK Track service's public networking
settings (target port 8080 unless explicitly using a different injected PORT).
Railway supplies RAILWAY_PUBLIC_DOMAIN; the application uses it automatically if
PUBLIC_URL is absent. Set PUBLIC_URL explicitly to the HTTPS origin if using a
custom domain. Never use an HTTP public URL, a localhost URL or a path. The
website, admin dashboard and API are served from the same origin.

In the database service, ensure persistent storage and backups are configured;
remove public TCP access if it was automatically created. Keep database
credentials private. Test a restore to an isolated environment before launch.

## 2. Web/API environment variables

Configure these in the service Variables tab, not the public GitHub repository.
Do **not** copy the local development .env into production.

| Variable | Initial deployment |
| --- | --- |
| NODE_ENV | production |
| HOST | 0.0.0.0 |
| PORT | Railway-provided or 8080; same as public networking target |
| DATABASE_URL | `${{Postgres.DATABASE_URL}}` (private service reference) |
| PUBLIC_URL | HTTPS origin, or leave unset for generated Railway domain |
| ADMIN_EMAIL | Real, dedicated authorized administrator email |
| ADMIN_PASSWORD | Unique 16–128-character initial password; use a sealed variable |
| DATA_ENCRYPTION_KEY | Securely generate 32 bytes as 64 hex characters; keep stable and backed up |
| PAYSTACK_MODE | test |
| RENEWAL_WORKER_ENABLED | false |
| PAYSTACK_ENABLE_REFUNDS | false |
| PUSH_ENABLED | false |
| WEB_ORIGINS | Leave unset unless there is a separate approved website origin |
| TRUST_PROXY | Enable 1 only after verifying Railway ingress sanitizes the forwarded IP chain and only the trusted proxy can reach the service |
| EMAIL_TRANSPORT | resend or smtp (see below) |
| EMAIL_FROM | Authorized and verified sender address |

Generate the encryption key locally with a trusted cryptographic generator:
`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
Store it securely. Do not rotate it without a migration for saved MFA and
encrypted payment authorizations. The initial password creates the admin only
when that email does not exist; changing the environment variable is not a
password reset. Sign in, configure MFA and set up secure recovery procedures.

Railway currently restricts outbound SMTP to Pro and above. For lower plans,
the optional Resend HTTPS sending adapter uses `EMAIL_TRANSPORT=resend`,
`RESEND_API_KEY` (sending-only key), and `EMAIL_FROM` (verified sender).
Alternatively, on a plan with permitted SMTP, set `EMAIL_TRANSPORT=smtp`
and the approved `SMTP_URL`. Do not mix the providers. Verify delivery to
real test inboxes before accepting registration. No real provider is configured
by this repository. See [Railway outbound networking](https://docs.railway.com/networking/outbound-networking)
and [Resend sending API](https://resend.com/docs/api-reference/emails/send-email).

## 3. Live tracker receiver

Deploy Traccar separately after account access, cost approval and confirmation
of the exact device protocol. Use a dedicated service from the existing pinned
`traccar/traccar:6.18.1` image and a separate managed PostgreSQL database (e.g.
TraccarDB) rather than embedded H2. Confirm this image tag remains supported
and review release/security notes before provisioning. Do not use the app's
database or credentials for Traccar.

Suggested service variables for Traccar (verify against selected version):
```
CONFIG_USE_ENVIRONMENT_VARIABLES=true
DATABASE_DRIVER=org.postgresql.Driver
DATABASE_URL=jdbc:postgresql://${{TraccarDB.PGHOST}}:${{TraccarDB.PGPORT}}/${{TraccarDB.PGDATABASE}}
DATABASE_USER=${{TraccarDB.PGUSER}}
DATABASE_PASSWORD=${{TraccarDB.POSTGRES_PASSWORD}}
```

Keep management port 8082 private. Configure durable database storage, backup,
media/data and log retention. Bootstrap the first admin from a controlled
private management session, disable public self-registration, create a
dedicated integration account with only necessary device/geofence permissions,
and generate an access token. Verify the actual installed version's
configuration and authentication controls before exposing any tracker port.
For setup references see [Traccar Docker](https://www.traccar.org/docker/),
[PostgreSQL](https://www.traccar.org/postgresql/) and
[configuration](https://www.traccar.org/configuration-file/).

Set the VINK Track service `TRACCAR_URL=http://<Traccar private domain>:8082`
and `TRACCAR_TOKEN` (sealed). Use Railway private network DNS, not the public
management URL. Configure a TCP proxy on the Traccar service's tracker
protocol port. Teltonika TCP commonly uses internal port 5027; validate with
the actual model and firmware. Railway creates an external hostname and port
which may differ from 5027. Configure the actual tracker with that generated
hostname and external port, its carrier APN and correct protocol. HTTP
website domains are not raw TCP receivers. See [Railway TCP proxy](https://docs.railway.com/networking/tcp-proxy).

Only configure devices with documented owner authorization. Test first GPS
fix, disconnect/reconnect, history, geofences, fresh/stale/offline state and
tenant isolation. A connected Traccar WebSocket is not proof of hardware
reporting. No live hardware has been verified.

## 4. Paystack

Start with an approved South African Paystack test-mode merchant account.
Provide the test-mode key in PAYSTACK_SECRET_KEY and configure the provider
webhook URL as the actual HTTPS origin plus `/api/paystack/webhook`.
Configure signing secrets matching the provider's contract; follow the
existing README on legacy and rotating webhook validation. Do not enter secret
keys in chat, the browser console, mobile builds, or public GitHub files.

Test actual sandbox checkout, callback, signed webhook, exact ZAR amount,
duplicate delivery, failed charge, renewal consent, cancellation, and refund
reconciliation. Only after merchant activation, approval and successful
sandbox tests, change PAYSTACK_MODE to live and install the live key and
matching webhook signing configuration. Keep auto-renewal and actual refunds
off until their specific acceptance checks pass. Test payments must never
unlock live entitlements.

## 5. Verify and release

From a checked-out repository, replace the origin with the generated HTTPS URL:

```sh
npm run verify:deployment -- https://YOUR-RAILWAY-DOMAIN
npm run verify:deployment -- https://YOUR-RAILWAY-DOMAIN --require-gps --require-payments --require-email
```

The checker is intentionally read-only. It verifies the frontend bundle,
security headers, working database/API, ZAR plans, authorization and integration
readiness flags. It does not charge a card, register a tracker or send an
email. The optional `--require-live` flag checks that live mode is configured,
not that a real settlement occurred.

Complete on-host acceptance for actual device, payment sandbox, email delivery,
customer and administrator workflows, mobile API origin, backup restore,
security and privacy review. Set the generated HTTPS origin as VITE_API_BASE
when building store releases, then sync and sign Android and iOS using the
platform signing process. Existing pilot apps can use the configured origin
as described in the mobile README; no new signed production builds exist.

## Local evidence

The source checks and build, 14 unit tests and 21 system scenarios include
concurrent/duplicate migration, the read-only deployment smoke checker, mocked
Traccar and Paystack, SMTP, and desktop/mobile Chromium. They do not validate
Railway billing, private networking, the actual IaC plan, physical GPS
reporting, a merchant settlement, iOS signing or live email delivery.
