import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

export async function verifyDeployment(origin, {requireGps = false, requirePayments = false,
  requireEmail = false, requireLive = false, allowLocal = false} = {}) {
  const url = new URL(origin);
  const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
      (url.protocol !== 'https:' && !(allowLocal && isLocal && url.protocol === 'http:'))) {
    throw Error('Use the public HTTPS website origin (HTTP loopback is permitted only for local QA)');
  }
  const get = async path => {
    const res = await fetch(new URL(path, url), {
      redirect: 'error', signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw Error(path + ' returned HTTP ' + res.status);
    return res;
  };
  const home = await get('/');
  const page = await home.text();
  if (!/VINK Track/i.test(page) || !/frame-ancestors 'self'/.test(home.headers.get('content-security-policy') || '') ||
      home.headers.get('x-frame-options') !== 'SAMEORIGIN') throw Error('Website identity or security headers missing');
  const asset = page.match(/src="(\.\/assets\/[^"]+\.js)"/)?.[1];
  if (!asset) throw Error('Production JavaScript bundle missing');
  const bundle = await (await get(asset)).text();
  if (bundle.includes('vink-preview-mode') || bundle.includes('DEMO-ONLY')) throw Error('Preview bundle detected');
  const healthRes = await get('/api/health');
  if (healthRes.headers.get('cache-control') !== 'no-store') throw Error('API no-store header missing');
  const health = await healthRes.json();
  if (health.status !== 'ok' || !['test','live'].includes(health.mode)) throw Error('Database/API health failed');
  const plans = await (await get('/api/plans')).json();
  if (plans.currency !== 'ZAR' || plans.mode !== health.mode || !plans.plans || !Object.keys(plans.plans).length)
    throw Error('Subscription plan configuration mismatch');
  for (const k of ['gpsConfigured','paymentsConfigured','liveStream','emailConfigured']) {
    if (typeof health[k] !== 'boolean') throw Error('Missing integration readiness field: ' + k);
  }
  if (requireGps && (!health.gpsConfigured || !health.liveStream))
    throw Error('GPS integration or Traccar live stream not connected');
  if (requirePayments && !health.paymentsConfigured) throw Error('Payment key not configured');
  if (requireEmail && !health.emailConfigured) throw Error('Email not configured');
  if (requireLive && (health.mode !== 'live' || !health.paymentsConfigured)) throw Error('Live payments not configured');
  const unauthorized = await fetch(new URL('/api/vehicles', url), {
    redirect: 'error', signal: AbortSignal.timeout(15000),
  });
  if (unauthorized.status !== 401) throw Error('Unauthenticated vehicle access was not rejected');
  return {
    website: 'ok', database: 'ok', subscriptionPlans: 'ok', authorization: 'ok',
    mode: health.mode, gpsConfigured: health.gpsConfigured, traccarStreamConnected: health.liveStream,
    paymentsConfigured: health.paymentsConfigured, emailConfigured: health.emailConfigured,
    note: 'Configuration and stream checks do not verify physical devices, payment settlement, or actual email delivery.',
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [origin, ...flags] = process.argv.slice(2);
  const valid = ['--require-gps', '--require-payments', '--require-email', '--require-live'];
  if (!origin || flags.some(flag => !valid.includes(flag))) {
    console.error('Usage: npm run verify:deployment -- https://YOUR-DOMAIN [--require-gps] [--require-payments] [--require-email] [--require-live]');
    process.exitCode = 1;
  } else {
    try {
      console.log(JSON.stringify(await verifyDeployment(origin, {
        requireGps: flags.includes('--require-gps'),
        requirePayments: flags.includes('--require-payments'),
        requireEmail: flags.includes('--require-email'),
        requireLive: flags.includes('--require-live'),
      }), null, 2));
    } catch (e) {
      console.error('Deployment check failed: ' + e.message);
      process.exitCode = 1;
    }
  }
}
