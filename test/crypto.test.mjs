import test from 'node:test';
import assert from 'node:assert/strict';
import {base32,unbase32,totpAt,validTotpStep,newTotpSecret} from '../server/crypto.mjs';
test('RFC 6238 SHA-1 TOTP vector (six-digit truncation)',()=>{
 const secret=base32(Buffer.from('12345678901234567890'));
 assert.equal(unbase32(secret).toString(),'12345678901234567890');
 assert.equal(totpAt(secret,1),'287082');
 assert.equal(validTotpStep(secret,'287082',59000),1);
 assert.equal(validTotpStep(secret,'BAD',59000),null);
 assert.equal(newTotpSecret().length,32);
});
