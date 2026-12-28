import 'dotenv/config';
import {createCipheriv,createDecipheriv,randomBytes,createHmac,timingSafeEqual} from 'node:crypto';
const raw=process.env.DATA_ENCRYPTION_KEY||'';
if(raw&&!/^[a-f0-9]{64}$/i.test(raw))throw Error('DATA_ENCRYPTION_KEY must be exactly 64 hexadecimal characters');
const key=raw?Buffer.from(raw,'hex'):null;
export const encryptionReady=!!key;
export function encrypt(value,context){
 if(!key)throw Error('Data encryption is not configured');
 const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);c.setAAD(Buffer.from(context));const cipher=Buffer.concat([c.update(JSON.stringify(value),'utf8'),c.final()]);
 return [iv,c.getAuthTag(),cipher].map(x=>x.toString('base64url')).join('.');
}
export function decrypt(value,context){
 if(!key)throw Error('Data encryption is not configured');const [iv,tag,body]=String(value).split('.').map(s=>Buffer.from(s,'base64url'));
 const d=createDecipheriv('aes-256-gcm',key,iv);d.setAAD(Buffer.from(context));d.setAuthTag(tag);return JSON.parse(Buffer.concat([d.update(body),d.final()]).toString('utf8'));
}
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32(bytes){let n=0,bits=0,out='';for(const b of bytes){n=(n<<8)|b;bits+=8;while(bits>=5){out+=alphabet[(n>>>(bits-5))&31];bits-=5}}if(bits)out+=alphabet[(n<<(5-bits))&31];return out}
export function unbase32(s){let n=0,bits=0,out=[];for(const c of s){const idx=alphabet.indexOf(c);if(idx<0)throw Error('Invalid secret');n=(n<<5)|idx;bits+=5;if(bits>=8){out.push((n>>>(bits-8))&255);bits-=8}}return Buffer.from(out)}
export function totpAt(secret,step){const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(step));const hash=createHmac('sha1',unbase32(secret)).update(counter).digest();const offset=hash.at(-1)&15;return ((hash.readUInt32BE(offset)&0x7fffffff)%1_000_000).toString().padStart(6,'0')}
export function validTotpStep(secret,code,now=Date.now()){
 if(typeof code!=='string'||!/^\d{6}$/.test(code))return null;
 const step=Math.floor(now/30000);for(const t of [step,step-1,step+1])if(t>=0&&timingSafeEqual(Buffer.from(totpAt(secret,t)),Buffer.from(code)))return t;return null;
}
export const newTotpSecret=()=>base32(randomBytes(20));
