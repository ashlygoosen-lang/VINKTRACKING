import {randomBytes,scrypt,timingSafeEqual,createHash} from 'node:crypto';
import {promisify} from 'node:util';
import {db} from './db.mjs';
const derive=promisify(scrypt);
export const hashToken=token=>createHash('sha256').update(token).digest('hex');
export async function hashPassword(password){
 const salt=randomBytes(16).toString('hex');
 const out=await derive(password,salt,64);
 return salt+':'+out.toString('hex');
}
export async function checkPassword(password,stored){
 try{const [salt,hex]=stored.split(':');const actual=await derive(password,salt,64);const expected=Buffer.from(hex,'hex');return expected.length===actual.length&&timingSafeEqual(actual,expected)}catch{return false}
}
export async function createSession(id){
 const token=randomBytes(32).toString('base64url');
 await db.query("INSERT INTO sessions(token_hash,account_id,expires_at) VALUES($1,$2,now()+interval '12 hours')",[hashToken(token),id]);
 return token;
}
export async function auth(req,res,next){
 const match=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.get('authorization')||'');
 if(!match)return res.status(401).json({error:'Sign in required'});
 const {rows}=await db.query('SELECT a.id,a.email,a.name,a.role,(a.mfa_secret IS NOT NULL) AS mfa_enabled FROM sessions s JOIN accounts a ON a.id=s.account_id WHERE s.token_hash=$1 AND s.expires_at>now() AND a.email_verified_at IS NOT NULL',[hashToken(match[1])]);
 if(!rows[0])return res.status(401).json({error:'Session expired'});
 req.user=rows[0];req.tokenHash=hashToken(match[1]);next();
}
export function admin(req,res,next){if(req.user.role!=='admin')return res.status(403).json({error:'Administrator access required'});next()}
