import test from 'node:test';
import assert from 'node:assert/strict';
import {buildAccountMessage,sendResend} from '../server/mail.mjs';

test('Verification and password recovery link use Railway HTTPS origin without leaking credentials',()=>{
 const env={RAILWAY_PROJECT_ID:'id',RAILWAY_PUBLIC_DOMAIN:'track.example.org'};
 for(const purpose of ['verify','reset']){
  const message=buildAccountMessage('customer@example.org',purpose,'token','VINK Track <noreply@example.org>',env);
  assert(message.text.includes('https://track.example.org/?'+purpose+'=token'));
  assert(!message.text.includes('localhost'));
 }
});
test('Resend request is authenticated, fixed HTTPS endpoint, and rejects provider errors',async()=>{
 const message=buildAccountMessage('customer@example.org','verify','token','noreply@example.org',{PUBLIC_URL:'https://track.example.org'});
 const mock=async(url,options)=>{
  assert.equal(url,'https://api.resend.com/emails');
  assert.equal(options.headers.Authorization,'Bearer test-key');
  assert.equal(options.redirect,'error');
  assert.deepEqual(JSON.parse(options.body).to,['customer@example.org']);
  return {ok:true};
 };
 await sendResend(message,'test-key',mock);
 await assert.rejects(()=>sendResend(message,'test-key',async()=>({ok:false})),/delivery failed/);
 await assert.rejects(()=>sendResend(message,'test-key',async()=>{throw Error('private-key')}),/^Error: Account email delivery unavailable$/);
});
