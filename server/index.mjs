import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import {rateLimit} from 'express-rate-limit';
import {randomUUID,randomBytes} from 'node:crypto';
import {resolve} from 'node:path';
import {db,transaction} from './db.mjs';
import {hashPassword,checkPassword,createSession,auth,admin} from './auth.mjs';
import {PLANS,getPlan,validImei,validCoords,isOwner,canTrack,safePosition,trackingStatus,paymentMatches,extendSubscription,planFeatures,afterActivation} from './domain.mjs';
import {gps,latest,invalidateSnapshot,paystack,verifyWebhook,mode,paystackReady,traccarReady,IntegrationError} from './integrations.mjs';
import {mountAccount,issueAccountToken,verifyMfa} from './account.mjs';
import {mailReady} from './mail.mjs';
import {mountBilling,prepareCheckout,recordRenewalSettlement,markRenewalFailed,startRenewalWorker,recordPaymentEvent,renewalsReady} from './billing.mjs';
import {mountTelemetry,startTelemetry,stopTelemetry,telemetryConnected,pushConfigured} from './telemetry.mjs';
import {mountOperations} from './operations.mjs';

const app=express();
app.disable('x-powered-by');
if(process.env.TRUST_PROXY==='1')app.set('trust proxy',1);
const publicUrl=new URL(process.env.PUBLIC_URL||'http://localhost:8080');
if(!['http:','https:'].includes(publicUrl.protocol))throw Error('Invalid PUBLIC_URL');
if(mode==='live'&&publicUrl.protocol!=='https:')throw Error('HTTPS PUBLIC_URL is required for live payments');
const originSet=new Set([publicUrl.origin,'capacitor://localhost','https://localhost','http://localhost',...(process.env.WEB_ORIGINS||'').split(',').map(s=>s.trim()).filter(Boolean)]);
app.use(helmet({contentSecurityPolicy:{directives:{scriptSrc:["'self'"],styleSrc:["'self'","'unsafe-inline'"],imgSrc:["'self'","data:","https://*.tile.openstreetmap.org","https://tile.openstreetmap.org"],connectSrc:["'self'"],upgradeInsecureRequests:mode==='live'?[]:null}},crossOriginEmbedderPolicy:false}));
app.use('/api',cors({origin:(origin,cb)=>cb(null,!origin||originSet.has(origin)),methods:['GET','POST','DELETE'],allowedHeaders:['Authorization','Content-Type']}));
app.use('/api',(_req,res,next)=>{res.set('Cache-Control','no-store');next()});
const fail=(code,error)=>Object.assign(new Error(error),{code});
const text=(x,max=100)=>typeof x==='string'?x.trim().slice(0,max):'';
const cleanEmail=x=>text(x,254).toLowerCase();
const emailOk=x=>/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(x);
const uuidOk=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
async function audit(user,action,target){await db.query('INSERT INTO audit_log(actor_id,action,target) VALUES($1,$2,$3)',[user?.id||null,action,String(target||'')])}
async function owned(req,tracking=false){
 if(!uuidOk(req.params.id))throw fail(404,'Vehicle not found');
 const {rows}=await db.query('SELECT * FROM vehicles WHERE id=$1',[req.params.id]);const v=rows[0];
 if(!v||!isOwner(req.user,v))throw fail(404,'Vehicle not found');
 if(v.lifecycle==='revoked')throw fail(410,'Vehicle service has been revoked');
 if(tracking&&!canTrack(req.user,v,Date.now(),mode))throw fail(402,'An active subscription is required for tracking');
 return v;
}
const safeVehicle=v=>({id:v.id,name:v.name,registration:v.registration,model:v.model,subscriptionUntil:v.subscription_mode===mode?v.subscription_until:null,plan:v.subscription_mode===mode?v.plan:null,ownerEmail:v.owner_email,lifecycle:v.lifecycle});
async function settle(reference){
 if(typeof reference!=='string'||!/^VT-[0-9a-f-]{36}$/.test(reference))throw fail(400,'Invalid payment reference');
 const {rows}=await db.query('SELECT * FROM payments WHERE reference=$1',[reference]);
 if(!rows[0])throw fail(404,'Payment not found');
 if(rows[0].mode!==mode)throw fail(409,'Payment belongs to a different payment environment');
 if(rows[0].status==='paid')return {status:'paid'};
 if(['review','refunded'].includes(rows[0].status))return {status:'review'};
 const tx=await paystack('/transaction/verify/'+encodeURIComponent(reference));
 if(tx.status!=='success'){
  if(rows[0].kind==='renewal'&&['failed','abandoned','reversed'].includes(tx.status)){await markRenewalFailed(reference);return {status:'failed'}}
  return {status:'pending'};
 }

 return transaction(async c=>{
  const {rows:[p]}=await c.query('SELECT * FROM payments WHERE reference=$1 FOR UPDATE',[reference]);
  if(p.status==='paid')return {status:'paid'};
  if(['review','refunded'].includes(p.status))return {status:'review'};
  if(p.mode!==mode||!paymentMatches(p,tx,mode))throw fail(422,'Payment amount, currency or environment mismatch');
  const {rows:[v]}=await c.query('SELECT * FROM vehicles WHERE id=$1 FOR UPDATE',[p.vehicle_id]);
  if(!v||v.owner_id!==p.account_id||v.lifecycle!=='active'){
   await c.query("UPDATE payments SET status='review',paid_at=now(),paystack_id=$1 WHERE reference=$2",[String(tx.id),reference]);
   await c.query("INSERT INTO payment_reviews(reference,kind,reason,state) VALUES($1,'reconciliation','Payment received after vehicle revocation or ownership change','review') ON CONFLICT DO NOTHING",[reference]);
   await c.query('UPDATE auto_renewals SET enabled=false,pending_reference=NULL WHERE pending_reference=$1',[reference]);
   return {status:'review'};
  }
  const ends=extendSubscription(v.subscription_mode===mode?v.subscription_until:null);
  const starts=new Date(ends.getTime()-30*86400000);
  await c.query("UPDATE payments SET status='paid',paid_at=now(),paystack_id=$1,service_from=$3,service_until=$4 WHERE reference=$2",[String(tx.id),reference,starts,ends]);
  await c.query('UPDATE vehicles SET subscription_until=$1,subscription_mode=$2,plan=$3 WHERE id=$4',[ends,mode,p.plan,v.id]);
  await recordRenewalSettlement(c,p,v,tx,ends);
  await c.query('INSERT INTO audit_log(actor_id,action,target) VALUES($1,$2,$3)',[p.account_id,'payment.confirmed',reference]);
  return {status:'paid',subscriptionUntil:ends};
 });
}
// Verify the raw request body with the modern rotating signing secret, or legacy full key if not configured.
app.post('/api/paystack/webhook',express.raw({type:'application/json',limit:'128kb'}),async(req,res)=>{
 if(!verifyWebhook(req.body,req.get('x-paystack-signature'),req.get('paystack-signature')))return res.sendStatus(401);
 let event;try{event=JSON.parse(req.body.toString('utf8'))}catch{return res.sendStatus(400)}
 if(event.event==='charge.success'&&typeof event.data?.reference==='string'){
  const found=await db.query('SELECT 1 FROM payments WHERE reference=$1',[event.data.reference]);
  if(found.rowCount){const result=await settle(event.data.reference);if(!['paid','review'].includes(result.status))return res.sendStatus(503)}
 }
 else await recordPaymentEvent(event);
 res.sendStatus(200);
});
app.use(express.json({limit:'64kb'}));
app.use('/api',rateLimit({windowMs:60_000,limit:180,standardHeaders:'draft-7',legacyHeaders:false}));
const authLimit=rateLimit({windowMs:15*60_000,limit:12,standardHeaders:'draft-7',legacyHeaders:false});
app.get('/api/health',async(_req,res)=>{await db.query('SELECT 1');res.json({status:'ok',mode,gpsConfigured:traccarReady,paymentsConfigured:paystackReady,renewalsConfigured:renewalsReady,pushConfigured:pushConfigured(),liveStream:telemetryConnected(),emailConfigured:mailReady})});
app.get('/api/plans',(_req,res)=>res.json({plans:PLANS,currency:'ZAR',periodDays:30,mode}));
app.post('/api/register',authLimit,async(req,res)=>{
 const email=cleanEmail(req.body?.email),name=text(req.body?.name),password=req.body?.password;
 if(!mailReady)throw fail(503,'Registration temporarily unavailable: email verification not configured');
 if(!emailOk(email)||!name||typeof password!=='string'||password.length<12||password.length>128)throw fail(400,'Enter a valid name, email and password of 12–128 characters');
 const hash=await hashPassword(password);
 try{const {rows:[a]}=await db.query("INSERT INTO accounts(email,password_hash,name) VALUES($1,$2,$3) RETURNING id,email,name,role",[email,hash,name]);
 await issueAccountToken(a,'verify');res.status(201).json({verificationRequired:true,message:'Check your email to verify your account before signing in.'})}catch(e){if(e.code==='23505')throw fail(409,'Account unavailable. Try sign-in or contact support.');throw e}
});
let dummyHash;
app.post('/api/login',authLimit,async(req,res)=>{
 const email=cleanEmail(req.body?.email),password=req.body?.password;
 if(typeof password!=='string'||password.length>128||!emailOk(email))throw fail(401,'Invalid email or password');
 const {rows:[a]}=await db.query('SELECT * FROM accounts WHERE email=$1',[email]);
 const ok=await checkPassword(password,a?.password_hash||dummyHash);
 if(!a||!ok)throw fail(401,'Invalid email or password');
 if(!a.email_verified_at)throw fail(403,'Verify your email before signing in.');
 if(!await verifyMfa(a,req.body?.code))throw fail(401,'A valid unused authenticator code is required');
 res.json({user:{id:a.id,email:a.email,name:a.name,role:a.role,mfa_enabled:!!a.mfa_secret},token:await createSession(a.id)});
});
app.post('/api/logout',auth,async(req,res)=>{await db.query('DELETE FROM sessions WHERE token_hash=$1',[req.tokenHash]);res.json({ok:true})});
app.get('/api/me',auth,(req,res)=>res.json(req.user));
app.get('/api/vehicles',auth,async(req,res)=>{
 const {rows}=await db.query('SELECT v.*,a.email AS owner_email FROM vehicles v JOIN accounts a ON a.id=v.owner_id WHERE ($1::boolean OR v.owner_id=$2::uuid) ORDER BY v.created_at DESC LIMIT 500',[req.user.role==='admin',req.user.id]);
 let snap=null,gpsStatus=traccarReady?'unavailable':'notConfigured';
 if(rows.some(v=>canTrack(req.user,v,Date.now(),mode))&&traccarReady){try{snap=await latest();gpsStatus='connected'}catch{gpsStatus='unavailable'}}
 res.json({gpsStatus,vehicles:rows.map(v=>{
  const entitled=canTrack(req.user,v,Date.now(),mode),device=entitled&&snap?snap.devices.get(v.traccar_id):null,p=entitled&&snap?afterActivation(safePosition(snap.positions.get(v.traccar_id)),v):null;
  return {...safeVehicle(v),features:planFeatures(v.plan,req.user.role),entitled,position:p,status:v.lifecycle==='revoked'?'Revoked':!entitled?'Subscription required':!snap?'GPS unavailable':trackingStatus(device,p)};
 })});
});
app.get('/api/vehicles/:id/history',auth,async(req,res)=>{
 const v=await owned(req,true),n=Number(req.query.hours||24);
 const maxHours=planFeatures(v.plan,req.user.role).historyHours;
 const hours=Number.isFinite(n)?Math.max(1,Math.min(maxHours,Math.trunc(n))):24;
 const to=new Date(),from=new Date(Math.max(to.getTime()-hours*3600000,Date.parse(v.activated_at)));
 const qs=new URLSearchParams({deviceId:String(v.traccar_id),from:from.toISOString(),to:to.toISOString(),limit:'5000'});
 const raw=await gps('/positions?'+qs);if(!Array.isArray(raw))throw fail(502,'Invalid GPS response');
 res.json({positions:raw.filter(p=>Number(p.deviceId)===v.traccar_id) .map(safePosition).map(p=>afterActivation(p,v)).filter(Boolean).sort((a,b)=>Date.parse(a.fixTime)-Date.parse(b.fixTime)),limited:raw.length>=5000,from,to});
});
app.get('/api/vehicles/:id/events',auth,async(req,res)=>{
 const v=await owned(req,true);
 const to=new Date(),from=new Date(Math.max(to.getTime()-24*3600000,Date.parse(v.activated_at)));
 const qs=new URLSearchParams({deviceId:String(v.traccar_id),from:from.toISOString(),to:to.toISOString()});
 const raw=await gps('/reports/events?'+qs);if(!Array.isArray(raw))throw fail(502,'Invalid GPS response');
 res.json(raw.filter(e=>Number(e.deviceId)===v.traccar_id&&Number.isFinite(Date.parse(e.eventTime))&&Date.parse(e.eventTime)>=from.getTime()&&Date.parse(e.eventTime)<=to.getTime()).slice(-500).reverse().map(e=>({id:e.id,type:e.type,time:e.eventTime,geofenceId:e.geofenceId})));
});
app.get('/api/vehicles/:id/geofences',auth,async(req,res)=>{
 const v=await owned(req);const {rows}=await db.query('SELECT id,name,lat,lon,radius FROM geofences WHERE vehicle_id=$1 ORDER BY name',[v.id]);res.json(rows);
});
app.post('/api/vehicles/:id/geofences',auth,async(req,res)=>{
 const v=await owned(req,true),name=text(req.body?.name,80),{lat,lon,radius}=req.body||{};
 if(!planFeatures(v.plan,req.user.role).geofences)throw fail(402,'Geofences require a Premium or Fleet plan');
 if(!name||!validCoords(lat,lon)||!Number.isInteger(radius)||radius<50||radius>50000)throw fail(400,'Invalid geofence coordinates or radius');
 const g=await gps('/geofences','POST',{name,description:'VINK Track zone',area:'CIRCLE ('+lat+' '+lon+', '+radius+')',calendarId:0,attributes:{}});
 if(!Number.isInteger(g?.id))throw fail(502,'GPS geofence creation failed');
 try{
  await gps('/permissions','POST',{deviceId:v.traccar_id,geofenceId:g.id});
  const {rows:[row]}=await db.query('INSERT INTO geofences(vehicle_id,traccar_id,name,lat,lon,radius) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,name,lat,lon,radius',[v.id,g.id,name,lat,lon,radius]);
  await audit(req.user,'geofence.create',row.id);res.status(201).json(row);
 }catch(e){try{await gps('/geofences/'+g.id,'DELETE')}catch{console.error('Geofence rollback failed; review Traccar ID',g.id)}throw e}
});
app.delete('/api/vehicles/:id/geofences/:zone',auth,async(req,res)=>{
 const v=await owned(req,true);
 if(!uuidOk(req.params.zone))throw fail(404,'Zone not found');
 const {rows:[g]}=await db.query('SELECT * FROM geofences WHERE vehicle_id=$1 AND id=$2',[v.id,req.params.zone]);if(!g)throw fail(404,'Zone not found');
 await gps('/geofences/'+g.traccar_id,'DELETE');
 await db.query('DELETE FROM geofences WHERE id=$1',[g.id]);await audit(req.user,'geofence.delete',g.id);res.json({ok:true});
});
app.post('/api/vehicles/:id/checkout',auth,async(req,res)=>{
 const v=await owned(req);
 if(v.owner_id!==req.user.id)throw fail(403,'Only the customer can purchase their service');
 const plan=getPlan(req.body?.plan);if(!plan)throw fail(400,'Select a valid plan');
 if(!paystackReady)throw fail(503,'Payment processing is not configured');
 const reference=await prepareCheckout(req.user,v,req.body.plan,req.body?.autoRenew===true);
 const checkout=await paystack('/transaction/initialize','POST',{email:req.user.email,amount:plan.amount,currency:'ZAR',reference,callback_url:new URL('/',publicUrl).href,channels:['card']});
 const url=new URL(checkout.authorization_url);
 if(url.protocol!=='https:'||url.hostname!=='checkout.paystack.com')throw fail(502,'Unexpected payment checkout URL');
 res.json({url:url.href,reference,mode});
});
app.post('/api/payments/verify',auth,async(req,res)=>{
 const ref=text(req.body?.reference,64),{rows:[p]}=await db.query('SELECT account_id FROM payments WHERE reference=$1',[ref]);
 if(!p||p.account_id!==req.user.id)throw fail(404,'Payment not found');
 res.json(await settle(ref));
});
app.get('/api/payments',auth,async(req,res)=>{
 const {rows}=await db.query('SELECT p.reference,p.vehicle_id,p.plan,p.amount,p.currency,p.mode,p.status,p.created_at,p.paid_at,p.kind,p.service_from,p.service_until,v.name AS vehicle FROM payments p JOIN vehicles v ON v.id=p.vehicle_id WHERE ($1::boolean OR p.account_id=$2::uuid) ORDER BY p.created_at DESC LIMIT 100',[req.user.role==='admin',req.user.id]);res.json(rows);
});
app.get('/api/admin/customers',auth,admin,async(_req,res)=>{
 const {rows}=await db.query("SELECT a.id,a.name,a.email,a.created_at,count(v.id)::int AS vehicles FROM accounts a LEFT JOIN vehicles v ON v.owner_id=a.id WHERE a.role='customer' AND a.email_verified_at IS NOT NULL GROUP BY a.id ORDER BY a.created_at DESC LIMIT 500");res.json(rows);
});
app.get('/api/admin/audit',auth,admin,async(_req,res)=>{
 const {rows}=await db.query('SELECT l.action,l.target,l.created_at,a.email FROM audit_log l LEFT JOIN accounts a ON a.id=l.actor_id ORDER BY l.id DESC LIMIT 100');res.json(rows);
});
app.post('/api/admin/vehicles',auth,admin,async(req,res)=>{
 const {ownerId,imei}=req.body||{},name=text(req.body?.name),registration=text(req.body?.registration,30).toUpperCase(),model=text(req.body?.model,40);
 const authorizationNote=text(req.body?.authorizationNote,500);
 if(!uuidOk(ownerId)||!name||!registration||!model||!validImei(imei)||!authorizationNote)throw fail(400,'Enter verified authorization details, customer, vehicle and 15-digit Luhn-valid IMEI');
 const {rowCount}=await db.query("SELECT 1 FROM accounts WHERE id=$1 AND role='customer' AND email_verified_at IS NOT NULL",[ownerId]);if(!rowCount)throw fail(404,'Customer not found');
 if((await db.query('SELECT 1 FROM vehicles WHERE imei=$1',[imei])).rowCount)throw fail(409,'Device already assigned');
 const devices=await gps('/devices');if(!Array.isArray(devices))throw fail(502,'GPS inventory unavailable');
 let d=devices.find(d=>d.uniqueId===imei);if(!d)d=await gps('/devices','POST',{name,uniqueId:imei,model,attributes:{}});
 if(!Number.isInteger(d?.id))throw fail(502,'GPS registration failed');
 try{const {rows:[v]}=await db.query('INSERT INTO vehicles(owner_id,name,registration,imei,model,traccar_id,authorization_note) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *',[ownerId,name,registration,imei,model,d.id,authorizationNote]);
 invalidateSnapshot();await audit(req.user,'vehicle.register',v.id);res.status(201).json(safeVehicle(v));
 }catch(e){if(e.code==='23505')throw fail(409,'Device already assigned');throw e}
});
mountAccount(app,authLimit);
mountBilling(app,owned);
mountTelemetry(app);
mountOperations(app);
app.use('/api',(_req,res)=>res.status(404).json({error:'Unknown API endpoint'}));
app.use(express.static(resolve('dist'),{index:'index.html',maxAge:'1h'}));
app.use((err,_req,res,_next)=>{
 if(err instanceof IntegrationError)return res.status(503).json({error:err.service+' integration unavailable'});
 if(err.code&&Number.isInteger(err.code)&&err.code>=400&&err.code<500)return res.status(err.code).json({error:err.message});
 if(err.type==='entity.parse.failed')return res.status(400).json({error:'Invalid JSON'});
 console.error('Request failed:',err.code||err.name);res.status(500).json({error:'An unexpected server error occurred'});
});
async function start(){
 await db.query('SELECT 1 FROM accounts LIMIT 1');
 dummyHash=await hashPassword(randomBytes(24).toString('hex'));
 const email=cleanEmail(process.env.ADMIN_EMAIL),password=process.env.ADMIN_PASSWORD;
 if(!emailOk(email))throw Error('Set ADMIN_EMAIL to a valid administrator email');
 const {rows:[existing]}=await db.query('SELECT role FROM accounts WHERE email=$1',[email]);
 if(existing?.role==='customer')throw Error('Administrator email is already a customer; choose a dedicated email');
 if(!existing){if(typeof password!=='string'||password.length<16||password.length>128)throw Error('Set a strong ADMIN_PASSWORD (16–128 characters) for initial provisioning');
 await db.query("INSERT INTO accounts(email,password_hash,name,role,email_verified_at) VALUES($1,$2,'VINK Administrator','admin',now())",[email,await hashPassword(password)]);}
 await db.query('DELETE FROM sessions WHERE expires_at<=now()');
 setInterval(()=>db.query('DELETE FROM sessions WHERE expires_at<=now()').catch(()=>console.error('Session cleanup failed')),3600000).unref();
 const port=Number(process.env.PORT||8080);
 const host=process.env.HOST||'127.0.0.1';
 const srv=app.listen(port,host,()=>console.log('VINK Track API listening on '+host+':'+port+' ('+mode+' payment mode)'));
 startRenewalWorker(settle);startTelemetry();
 process.on('SIGTERM',()=>{stopTelemetry();srv.close(()=>db.end())});
}
start().catch(e=>{console.error('Startup failed:',e.message);process.exit(1)});
