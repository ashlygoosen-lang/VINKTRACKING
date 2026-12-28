import {randomBytes} from 'node:crypto';
import {db,transaction} from './db.mjs';
import {auth,hashToken,hashPassword,checkPassword} from './auth.mjs';
import {sendAccountMail,mailReady} from './mail.mjs';
import {encrypt,decrypt,encryptionReady,newTotpSecret,validTotpStep} from './crypto.mjs';
const error=(code,message)=>Object.assign(new Error(message),{code});
const emailOf=x=>typeof x==='string'?x.trim().toLowerCase().slice(0,254):'';
const goodToken=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{43}$/.test(x);
const validPassword=x=>typeof x==='string'&&x.length>=12&&x.length<=128;
export async function issueAccountToken(account,purpose){
 if(!mailReady)throw error(503,'Email delivery is not configured');
 const token=randomBytes(32).toString('base64url');
 await transaction(async c=>{
  await c.query('SELECT id FROM accounts WHERE id=$1 FOR UPDATE',[account.id]);
  await c.query('DELETE FROM account_tokens WHERE account_id=$1 AND purpose=$2',[account.id,purpose]);
  await c.query("INSERT INTO account_tokens(token_hash,account_id,purpose,expires_at) VALUES($1,$2,$3,now()+$4::interval)",[hashToken(token),account.id,purpose,purpose==='verify'?'24 hours':'30 minutes']);
 });
 await sendAccountMail(account.email,purpose,token);
}
export async function verifyMfa(a,code){
 if(!a.mfa_secret)return true;
 if(!encryptionReady)throw error(503,'Account authentication unavailable');
 const step=validTotpStep(decrypt(a.mfa_secret,'mfa:'+a.id),code);
 if(step===null)return false;
 const r=await db.query('UPDATE accounts SET mfa_last_step=$1 WHERE id=$2 AND (mfa_last_step IS NULL OR mfa_last_step<$1)',[step,a.id]);return r.rowCount===1;
}
export function mountAccount(app,authLimit){
 app.post('/api/account/resend',authLimit,async(req,res)=>{
  if(!mailReady)throw error(503,'Email delivery is not configured');
  const {rows:[a]}=await db.query('SELECT id,email,email_verified_at FROM accounts WHERE email=$1',[emailOf(req.body?.email)]);
  if(a&&!a.email_verified_at)try{await issueAccountToken(a,'verify')}catch{console.error('Verification email dispatch failed')}
  res.json({message:'If an unverified account exists, a new verification email has been requested.'});
 });
 app.post('/api/account/verify',authLimit,async(req,res)=>{
  const token=req.body?.token;if(!goodToken(token))throw error(400,'Invalid or expired verification link');
  await transaction(async c=>{
   const {rows:[t]}=await c.query("DELETE FROM account_tokens WHERE token_hash=$1 AND purpose='verify' AND expires_at>now() RETURNING account_id",[hashToken(token)]);
   if(!t)throw error(400,'Invalid or expired verification link');
   await c.query('UPDATE accounts SET email_verified_at=now() WHERE id=$1',[t.account_id]);
  });res.json({message:'Email verified. Please sign in.'});
 });
 app.post('/api/account/forgot',authLimit,async(req,res)=>{
  if(!mailReady)throw error(503,'Email delivery is not configured');
  const {rows:[a]}=await db.query('SELECT id,email,email_verified_at FROM accounts WHERE email=$1',[emailOf(req.body?.email)]);
  if(a?.email_verified_at)try{await issueAccountToken(a,'reset')}catch{console.error('Password reset dispatch failed')}
  res.json({message:'If an eligible account exists, password recovery instructions have been requested.'});
 });
 app.post('/api/account/reset',authLimit,async(req,res)=>{
  const {token,password}=req.body||{};
  if(!goodToken(token)||!validPassword(password))throw error(400,'Invalid token or password (12–128 characters required)');
  const hash=await hashPassword(password);
  await transaction(async c=>{
   const {rows:[t]}=await c.query("DELETE FROM account_tokens WHERE token_hash=$1 AND purpose='reset' AND expires_at>now() RETURNING account_id",[hashToken(token)]);
   if(!t)throw error(400,'Invalid or expired reset link');
   const {rows:[a]}=await c.query('SELECT role FROM accounts WHERE id=$1 FOR UPDATE',[t.account_id]);if(a?.role==='admin'&&password.length<16)throw error(400,'Administrator password must contain at least 16 characters');
   await c.query('UPDATE accounts SET password_hash=$1 WHERE id=$2',[hash,t.account_id]);
   await c.query('DELETE FROM sessions WHERE account_id=$1',[t.account_id]);
   await c.query("DELETE FROM account_tokens WHERE account_id=$1 AND purpose='reset'",[t.account_id]);
  });res.json({message:'Password changed. Sign in again. Existing MFA remains enabled.'});
 });
 app.post('/api/account/mfa/setup',auth,authLimit,async(req,res)=>{
  if(!encryptionReady)throw error(503,'MFA encryption is not configured');
  const {rows:[a]}=await db.query('SELECT * FROM accounts WHERE id=$1',[req.user.id]);
  if(a.mfa_secret)throw error(409,'MFA is already enabled');
  if(!validPassword(req.body?.password)||!await checkPassword(req.body.password,a.password_hash))throw error(403,'Incorrect account password');
  const secret=newTotpSecret();await db.query('UPDATE accounts SET mfa_pending=$1,mfa_pending_at=now() WHERE id=$2',[encrypt(secret,'mfa:'+a.id),a.id]);
  res.json({secret,issuer:'VINK Track',account:a.email,expiresInMinutes:10});
 });
 app.post('/api/account/mfa/enable',auth,authLimit,async(req,res)=>{
  await transaction(async c=>{
   const {rows:[a]}=await c.query('SELECT * FROM accounts WHERE id=$1 FOR UPDATE',[req.user.id]);
   if(a.mfa_secret||!a.mfa_pending||Date.now()-Date.parse(a.mfa_pending_at)>600000)throw error(400,'Start MFA setup again');
   const step=validTotpStep(decrypt(a.mfa_pending,'mfa:'+a.id),req.body?.code);if(step===null)throw error(400,'Invalid authenticator code');
   await c.query('UPDATE accounts SET mfa_secret=mfa_pending,mfa_pending=NULL,mfa_pending_at=NULL,mfa_last_step=$1 WHERE id=$2',[step,a.id]);
   await c.query('DELETE FROM sessions WHERE account_id=$1 AND token_hash<>$2',[a.id,req.tokenHash]);
  });res.json({enabled:true});
 });
 app.post('/api/account/mfa/disable',auth,authLimit,async(req,res)=>{
  const {rows:[a]}=await db.query('SELECT * FROM accounts WHERE id=$1',[req.user.id]);
  if(!a.mfa_secret||!validPassword(req.body?.password)||!await checkPassword(req.body.password,a.password_hash)||!await verifyMfa(a,req.body?.code))throw error(403,'Password and a fresh authenticator code are required');
  await transaction(async c=>{await c.query('UPDATE accounts SET mfa_secret=NULL,mfa_pending=NULL,mfa_last_step=NULL WHERE id=$1',[a.id]);await c.query('DELETE FROM sessions WHERE account_id=$1 AND token_hash<>$2',[a.id,req.tokenHash])});res.json({enabled:false});
 });
 app.get('/api/account/privacy',auth,async(req,res)=>{const {rows}=await db.query('SELECT id,kind,detail,state,created_at FROM privacy_requests WHERE account_id=$1 ORDER BY created_at DESC LIMIT 50',[req.user.id]);res.json(rows)});
 app.post('/api/account/privacy',auth,async(req,res)=>{
  const kind=req.body?.kind,detail=typeof req.body?.detail==='string'?req.body.detail.trim().slice(0,500):'';
  if(!['export','erasure','correction'].includes(kind))throw error(400,'Invalid privacy request');
  const {rows:[r]}=await db.query('INSERT INTO privacy_requests(account_id,kind,detail) VALUES($1,$2,$3) RETURNING id,state',[req.user.id,kind,detail]);res.status(201).json(r);
 });
}
