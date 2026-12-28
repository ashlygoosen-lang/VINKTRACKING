# System acceptance tests
Run from the root: npm ci, npm ci --prefix qa, npm run build, npm run test:system.
The suite runs a disposable local PostgreSQL cluster and mock GPS, SMTP and payment providers; browser evaluation uses Chromium. No external services are billed. Only local QA addresses and mock data are used.
