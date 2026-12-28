import WebSocket from 'ws';
import {db,transaction} from './db.mjs';
import {auth} from './auth.mjs';
import {invalidateSnapshot,traccarReady,mode} from './integrations.mjs';
import {canTrack,planFeatures} from './domain.mjs';
import {initializeApp,applicationDefault,getApps} from 'firebase-admin/app';
import {getMessaging} from 'firebase-admin/messaging';

let connected=false;
let stopped=false;
let socket;
const clients=new Set();
let reconnect=null,pushWorking=false;
const eventTypes=new Set(['geofenceEnter','geofenceExit','deviceOverspeed','deviceOffline','deviceOnline','alarm','ignitionOn','ignitionOff','deviceMoving','deviceStopped']);
const pushTypes=new Set(['geofenceEnter','geofenceExit','deviceOverspeed','deviceOffline','alarm']);
const pushEnabled=process.env.PUSH_ENABLED==='true';
export const telemetryConnected=()=>connected;
export const pushConfigured=()=>pushEnabled;
const err=(code,message)=>Object.assign(new Error(message),{code});
export function mountTelemetry(app){
 app.get('/api/stream',auth,(req,res)=>{
  if(clients.size>=1000)return res.status(503).json({error:'Live update capacity reached'});
  res.set({'Content-Type':'text/event-stream','Cache-Control':'no-store','X-Accel-Buffering':'no','Connection':'keep-alive'});
  res.flushHeaders();res.write('event: ready\ndata: {}\n\n');
  const client={id:req.user.id,role:req.user.role,tokenHash:req.tokenHash,res,last:0};
  clients.add(client);
  const timer=setInterval(async()=>{try{
   const {rowCount}=await db.query('SELECT 1 FROM sessions WHERE token_hash=$1 AND account_id=$2 AND expires_at>now()',[client.tokenHash,client.id]);
   if(!rowCount){res.end();return}res.write(': keepalive\n\n');
  }catch{res.end()}},15000);
  const timeout=setTimeout(()=>res.end(),240000);
  req.on('close',()=>{clients.delete(client);clearInterval(timer);clearTimeout(timeout)});
 });
 app.get('/api/inbox',auth,async(req,res)=>{
  const {rows}=await db.query(`SELECT a.id,a.type,a.event_at,a.read_at,v.name AS vehicle FROM tracker_alerts a
   JOIN vehicles v ON v.id=a.vehicle_id WHERE a.account_id=$1 ORDER BY a.created_at DESC LIMIT 100`,[req.user.id]);res.json(rows);
 });
 app.post('/api/inbox/:id/read',auth,async(req,res)=>{
  if(!/^\d+$/.test(req.params.id))throw err(404,'Alert not found');
  const r=await db.query('UPDATE tracker_alerts SET read_at=coalesce(read_at,now()) WHERE id=$1 AND account_id=$2',[req.params.id,req.user.id]);if(!r.rowCount)throw err(404,'Alert not found');res.json({ok:true});
 });
 app.post('/api/push/register',auth,async(req,res)=>{
  if(!pushEnabled)throw err(503,'Mobile push has not been configured');
  const {token,platform}=req.body||{};
  if(typeof token!=='string'||token.length<20||token.length>4096||!['android','ios'].includes(platform))throw err(400,'Invalid mobile registration token');
  await db.query('INSERT INTO push_devices(token,account_id,platform) VALUES($1,$2,$3) ON CONFLICT(token) DO UPDATE SET account_id=excluded.account_id,platform=excluded.platform,updated_at=now()',[token,req.user.id,platform]);res.json({ok:true});
 });
 app.post('/api/push/unregister',auth,async(req,res)=>{
  const token=req.body?.token;if(typeof token!=='string'||token.length>4096)throw err(400,'Invalid token');await db.query('DELETE FROM push_devices WHERE token=$1 AND account_id=$2',[token,req.user.id]);res.json({ok:true});
 });
}
async function broadcast(ids){
 if(!ids.length||!clients.size)return;
 const {rows}=await db.query("SELECT owner_id,subscription_until,subscription_mode,lifecycle FROM vehicles WHERE traccar_id=ANY($1::int[]) AND lifecycle='active'",[ids]);
 const owners=new Set(rows.filter(v=>canTrack({id:v.owner_id,role:'customer'},v,Date.now(),mode)).map(v=>v.owner_id));
 const candidates=[...clients].filter(c=>(owners.has(c.id)||c.role==='admin')&&Date.now()-c.last>3000);
 if(!candidates.length)return;
 const {rows:sessions}=await db.query('SELECT token_hash FROM sessions WHERE token_hash=ANY($1::text[]) AND expires_at>now()',[candidates.map(c=>c.tokenHash)]);
 const valid=new Set(sessions.map(s=>s.token_hash));
 for(const c of candidates){if(!valid.has(c.tokenHash)){c.res.end();continue}c.last=Date.now();c.res.write('event: fleet\ndata: {}\n\n')}
}
async function storeEvents(events){
 for(const e of events.slice(0,200)){
  if(!Number.isSafeInteger(e.id)||e.id<=0||!Number.isInteger(e.deviceId)||!eventTypes.has(e.type)||!Number.isFinite(Date.parse(e.eventTime)))continue;
  const {rows:[v]}=await db.query("SELECT * FROM vehicles WHERE traccar_id=$1 AND lifecycle='active'",[e.deviceId]);
  if(!v||Date.parse(e.eventTime)<Date.parse(v.activated_at)||!canTrack({id:v.owner_id,role:'customer'},v,Date.now(),mode))continue;
  const state=pushTypes.has(e.type)&&planFeatures(v.plan,'customer').push?'pending':'skipped';
  await db.query('INSERT INTO tracker_alerts(provider_event_id,vehicle_id,account_id,type,event_at,push_state) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING',[e.id,v.id,v.owner_id,e.type,e.eventTime,state]);
 }
}
let eventQueue=Promise.resolve();
async function onMessage(raw){
 if(raw.length>2_000_000)return;
 let body;try{body=JSON.parse(raw.toString('utf8'))}catch{return}
 const devices=Array.isArray(body.devices)?body.devices:[],positions=Array.isArray(body.positions)?body.positions:[],events=Array.isArray(body.events)?body.events:[];
 const ids=[...new Set([...devices.map(d=>d.id),...positions.map(p=>p.deviceId),...events.map(e=>e.deviceId)].filter(x=>Number.isInteger(x)&&x>0))].slice(0,2000);
 if(ids.length){invalidateSnapshot();await broadcast(ids)}
 if(events.length)await storeEvents(events);
}
async function connect(){
 if(stopped||!traccarReady)return;
 try{
  const base=process.env.TRACCAR_URL.replace(/\/$/,'');
  const session=new URL(base+'/api/session');session.searchParams.set('token',process.env.TRACCAR_TOKEN);
  const response=await fetch(session,{redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw Error('GPS session unavailable');
  // Session token is not logged. Forward only the Traccar session cookie.
  const cookies=response.headers.getSetCookie().map(s=>s.split(';')[0]).join('; ');
  await response.body?.cancel();
  if(!cookies)throw Error('GPS session cookie unavailable');
  const u=new URL(base+'/api/socket');u.protocol=u.protocol==='https:'?'wss:':'ws:';
  socket=new WebSocket(u,{headers:{Cookie:cookies},handshakeTimeout:12000,maxPayload:2_000_000});
  socket.on('open',()=>{connected=true;invalidateSnapshot()});
  socket.on('message',raw=>{eventQueue=eventQueue.then(()=>onMessage(raw)).catch(()=>console.error('GPS event processing failed'))});
  socket.on('error',()=>{connected=false;socket?.terminate()});
  socket.on('close',()=>{connected=false;if(!stopped)reconnect=setTimeout(connect,10000)});
 }catch{connected=false;if(!stopped)reconnect=setTimeout(connect,15000)}
}
async function pushTick(){
 if(!pushEnabled||pushWorking)return;pushWorking=true;
 try{
  if(!getApps().length)initializeApp({credential:applicationDefault()});
  const pending=await transaction(async c=>{
   const {rows}=await c.query("SELECT id,account_id,vehicle_id FROM tracker_alerts WHERE push_state='pending' ORDER BY id LIMIT 30 FOR UPDATE SKIP LOCKED");
   for(const r of rows)await c.query("UPDATE tracker_alerts SET push_state='review' WHERE id=$1",[r.id]);return rows;
  });
  for(const a of pending){
   const {rows:[v]}=await db.query('SELECT * FROM vehicles WHERE id=$1',[a.vehicle_id]);
   if(!v||!canTrack({id:a.account_id,role:'customer'},v,Date.now(),mode)||!planFeatures(v.plan,'customer').push){await db.query("UPDATE tracker_alerts SET push_state='skipped' WHERE id=$1",[a.id]);continue}
   const {rows}=await db.query('SELECT token FROM push_devices WHERE account_id=$1 ORDER BY updated_at DESC LIMIT 50',[a.account_id]);
   if(!rows.length){await db.query("UPDATE tracker_alerts SET push_state='skipped' WHERE id=$1",[a.id]);continue}
   try{
    const reply=await getMessaging().sendEachForMulticast({tokens:rows.map(x=>x.token),notification:{title:'VINK Track',body:'A new vehicle security event is available. Sign in to view it.'},data:{kind:'vehicle_alert'}});
    for(let i=0;i<reply.responses.length;i++){const rc=reply.responses[i];if(!rc.success&&['messaging/registration-token-not-registered','messaging/invalid-registration-token'].includes(rc.error?.code))await db.query('DELETE FROM push_devices WHERE token=$1 AND account_id=$2',[rows[i].token,a.account_id])}
    await db.query('UPDATE tracker_alerts SET push_state=$1 WHERE id=$2',[reply.successCount?'sent':'review',a.id]);
   }catch{console.error('Push delivery outcome needs review')}
  }
 }catch{console.error('Push service unavailable')}finally{pushWorking=false}
}
export function startTelemetry(){connect();if(pushEnabled){setInterval(pushTick,20000).unref();pushTick()}}
export function stopTelemetry(){stopped=true;clearTimeout(reconnect);socket?.close();for(const c of clients)c.res.end();clients.clear()}
