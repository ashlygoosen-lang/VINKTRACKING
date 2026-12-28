// Railway can generate a public domain after the service is created. Resolve it
// at runtime, not at frontend build time, so callbacks and mobile CORS agree.
export function resolvePublicUrl(env = process.env) {
  const railway = Boolean(env.RAILWAY_PROJECT_ID);
  const explicit = env.PUBLIC_URL?.trim();
  const domain = env.RAILWAY_PUBLIC_DOMAIN?.trim();
  const value = explicit || (railway && domain ? 'https://' + domain : null);
  if (railway && !value) throw Error('Generate a Railway public domain or set PUBLIC_URL to the HTTPS website origin');
  let url;
  try { url = new URL(value || 'http://localhost:8080'); }
  catch { throw Error('Invalid PUBLIC_URL'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash)
    throw Error('PUBLIC_URL must be a website origin, without a path, query, fragment or credentials');
  if ((railway || env.PAYSTACK_MODE === 'live') && url.protocol !== 'https:')
    throw Error('HTTPS PUBLIC_URL is required for Railway or live payments');
  if (railway && /^(localhost|127\.|\[::1\]$)/i.test(url.hostname))
    throw Error('Railway PUBLIC_URL cannot point to localhost');
  return url;
}
