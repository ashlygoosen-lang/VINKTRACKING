// Railway infrastructure-as-code for a NEW VINK Track project/environment.
// Inspect the plan before applying. The Railway dashboard owns secrets and
// optional integrations. Do not apply blindly to an existing project.
import { defineRailway, github, postgres, project, service } from 'railway/iac';

export default defineRailway(() => {
  const db = postgres('Postgres');
  const web = service('VINK Track', {
    source: github('ashlygoosen-lang/VINKTRACKING', { branch: 'main' }),
    build: { builder: 'DOCKERFILE', dockerfilePath: 'Dockerfile' },
    preDeploy: 'npm run migrate',
    start: 'node server/index.mjs',
    healthcheck: '/api/health',
    healthcheckTimeout: 180,
    replicas: 1,
    env: {
      NODE_ENV: 'production',
      HOST: '0.0.0.0',
      DATABASE_URL: db.env.DATABASE_URL,
    },
  });

  // These variables are deliberately not managed by IaC. Set them in the
  // Railway dashboard; subsequent applies must not erase merchant credentials.
  return project('VINK Track', {
    variables: {
      ignore: [
        'RAILWAY_*', 'Postgres/*',
        ...[
          'PORT', 'ADMIN_EMAIL', 'ADMIN_PASSWORD', 'PUBLIC_URL', 'WEB_ORIGINS',
          'TRUST_PROXY', 'DATA_ENCRYPTION_KEY', 'TRACCAR_URL', 'TRACCAR_TOKEN',
          'SMTP_URL', 'EMAIL_FROM', 'EMAIL_TRANSPORT', 'RESEND_API_KEY', 'PAYSTACK_SECRET_KEY', 'PAYSTACK_MODE',
          'PAYSTACK_WEBHOOK_SECRETS', 'PAYSTACK_ENABLE_REFUNDS',
          'RENEWAL_WORKER_ENABLED', 'PUSH_ENABLED', 'GOOGLE_APPLICATION_CREDENTIALS',
        ].map(key => 'VINK Track/' + key),
      ],
    },
    resources: [db, web],
  });
});
