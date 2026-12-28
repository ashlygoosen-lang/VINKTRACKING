import test from 'node:test';
import assert from 'node:assert/strict';
import {resolvePublicUrl} from '../server/public-url.mjs';

test('Local and Railway origin resolution; custom origin takes precedence', () => {
  assert.equal(resolvePublicUrl({}).origin, 'http://localhost:8080');
  assert.equal(resolvePublicUrl({RAILWAY_PROJECT_ID:'id', RAILWAY_PUBLIC_DOMAIN:'vink.example.org'}).origin, 'https://vink.example.org');
  assert.equal(resolvePublicUrl({RAILWAY_PROJECT_ID:'id', RAILWAY_PUBLIC_DOMAIN:'vink.example.org', PUBLIC_URL:'https://track.example.org'}).origin, 'https://track.example.org');
});
test('Reject missing Railway domain, unsafe callbacks, and non-HTTPS live payments', () => {
  for (const env of [
    {RAILWAY_PROJECT_ID:'id'},
    {RAILWAY_PROJECT_ID:'id', PUBLIC_URL:'http://vink.example.org'},
    {RAILWAY_PROJECT_ID:'id', PUBLIC_URL:'https://localhost'},
    {PAYSTACK_MODE:'live', PUBLIC_URL:'http://localhost:8080'},
    {PUBLIC_URL:'https://user:pass@vink.example.org'},
    {PUBLIC_URL:'https://vink.example.org/path'},
    {PUBLIC_URL:'ftp://vink.example.org'},
  ]) assert.throws(() => resolvePublicUrl(env));
});
