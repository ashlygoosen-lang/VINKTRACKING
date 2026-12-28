import {db,transaction} from './db.mjs';
import {auth,admin} from './auth.mjs';
import {mode,gps,invalidateSnapshot} from './integrations.mjs';
const err=(code,message)=>Object.assign(new Error(message),{code});
const isUuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(x);
export function mountOperations(app){
 app.get('/api/service-requests',auth,async(req,res)=>{
  const {rows}=await db.query('SELECT id,kind,subject,details,state,appointment_at,assignment,created_at FROM service_requests WHERE account_id=$1 ORDER BY created_at DESC LIMIT 100',[req.user.id]);res.json(rows);
 });
 app.post('/api/service-requests',auth,async(req,res)=>{
  const kind=req.body?.kind,subject=typeof req.body?.subject==='string'?req.body.subject.trim().slice(0,100):'',details=typeof req.body?.details==='string'?req.body.details.trim().slice(0,2000):'';
  if(!['installation','support'].includes(kind)||!subject||!details)throw err(400,'Enter service type, subject and details');
  const {rows:[r]}=await db.query('INSERT INTO service_requests(account_id,kind,subject,details) VALUES($1,$2,$3,$4) RETURNING id,state',[req.user.id,kind,subject,details]);res.status(201).json(r);
 });
 app.get('/api/admin/service-requests',auth,admin,async(_req,res)=>{
  const {rows}=await db.query('SELECT s.*,a.email FROM service_requests s JOIN accounts a ON a.id=s.account_id ORDER BY s.created_at DESC LIMIT 200');res.json(rows);
 });
 app.post('/api/admin/service-requests/:id/update',auth,admin,async(req,res)=>{
  const {state,appointment,assignment}=req.body||{};
  if(!isUuid(req.params.id)||!['requested','scheduled','in-progress','resolved','cancelled'].includes(state))throw err(400,'Invalid service request');
  let time=null;if(appointment){if(!Number.isFinite(Date.parse(appointment)))throw err(400,'Invalid appointment date');time=new Date(appointment)}
  if(state==='scheduled'&&!time)throw err(400,'Scheduled service requires an appointment date');
  const r=await db.query('UPDATE service_requests SET state=$1,appointment_at=$2,assignment=$3 WHERE id=$4',[state,time,typeof assignment==='string'?assignment.trim().slice(0,120):null,req.params.id]);
  if(!r.rowCount)throw err(404,'Service request not found');await db.query('INSERT INTO audit_log(actor_id,action,target) VALUES($1,$2,$3)',[req.user.id,'service.update.'+state,req.params.id]);res.json({ok:true});
 });

 app.get('/api/admin/metrics',auth,admin,async(_req,res)=>{
  const {rows:[counts]}=await db.query(`SELECT (SELECT count(*)::int FROM accounts WHERE role='customer') AS customers,
  (SELECT count(*)::int FROM vehicles WHERE lifecycle='active') AS active_vehicles,
  (SELECT count(*)::int FROM vehicles WHERE lifecycle='revoked') AS revoked_vehicles,
  (SELECT count(*)::int FROM vehicles WHERE lifecycle='active' AND subscription_mode=$1 AND subscription_until>now()) AS subscribed_vehicles,
  (SELECT coalesce(sum(amount),0)::bigint FROM payments WHERE mode=$1 AND status='paid' AND paid_at>now()-interval '30 days') AS gross_30_day_cents,
  (SELECT count(*)::int FROM payment_reviews WHERE state IN ('open','review','processing')) AS open_reviews`,[mode]);res.json(counts);
 });
 app.get('/api/admin/vehicles',auth,admin,async(_req,res)=>{
  const {rows}=await db.query('SELECT v.id,v.name,v.registration,v.model,v.imei,v.lifecycle,v.activated_at,v.authorization_note,a.email FROM vehicles v JOIN accounts a ON a.id=v.owner_id ORDER BY v.created_at DESC LIMIT 500');res.json(rows);
 });
 app.post('/api/admin/vehicles/:id/revoke',auth,admin,async(req,res)=>{
  const id=req.params.id;if(!isUuid(id)||req.body?.confirm!=='REVOKE')throw err(400,'Explicit revocation confirmation required');
  const v=await transaction(async c=>{
   const {rows:[v]}=await c.query("SELECT * FROM vehicles WHERE id=$1 AND lifecycle='active' FOR UPDATE",[id]);
   if(!v)throw err(404,'Active vehicle not found');
   await c.query("UPDATE vehicles SET lifecycle='revoked',renewal_revision=renewal_revision+1 WHERE id=$1",[id]);
   await c.query('UPDATE auto_renewals SET enabled=false,updated_at=now() WHERE vehicle_id=$1',[id]);
   await c.query('INSERT INTO audit_log(actor_id,action,target) VALUES($1,$2,$3)',[req.user.id,'vehicle.revoke',id]);return v;
  });
  // The local service is revoked even if the upstream tracker cannot be disabled.
  let upstreamDisabled=false;
  try{const d=await gps('/devices/'+v.traccar_id);await gps('/devices/'+v.traccar_id,'PUT',{...d,disabled:true});upstreamDisabled=true}catch{console.warn('Upstream device disable requires administrator attention:',v.id)}
  invalidateSnapshot();res.json({ok:true,upstreamDisabled});
 });
 app.get('/api/admin/privacy',auth,admin,async(_req,res)=>{
  const {rows}=await db.query('SELECT p.*,a.email FROM privacy_requests p JOIN accounts a ON a.id=p.account_id ORDER BY p.created_at DESC LIMIT 100');res.json(rows);
 });
 app.post('/api/admin/privacy/:id/resolve',auth,admin,async(req,res)=>{
  if(!isUuid(req.params.id)||!['resolved','rejected'].includes(req.body?.state)||req.body?.confirm!=='REVIEWED')throw err(400,'Confirm manual privacy review');
  const r=await db.query("UPDATE privacy_requests SET state=$1 WHERE id=$2 AND state='open'",[req.body.state,req.params.id]);if(!r.rowCount)throw err(409,'Request unavailable');
  await db.query('INSERT INTO audit_log(actor_id,action,target) VALUES($1,$2,$3)',[req.user.id,'privacy.review.'+req.body.state,req.params.id]);res.json({ok:true});
 });
 app.get('/api/admin/finance-export',auth,admin,async(_req,res)=>{
  const {rows}=await db.query('SELECT p.reference,v.registration,p.plan,p.amount,p.currency,p.mode,p.kind,p.status,p.created_at,p.paid_at FROM payments p JOIN vehicles v ON v.id=p.vehicle_id ORDER BY p.created_at DESC LIMIT 10000');
  const cell=x=>{let s=String(x??'');if(/^[=+@\-\t\r\n]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'};
  const keys=['reference','registration','plan','amount','currency','mode','kind','status','created_at','paid_at'];
  res.json({csv:[keys.join(','),...rows.map(r=>keys.map(k=>cell(r[k] instanceof Date?r[k].toISOString():r[k])).join(','))].join('\r\n'),limited:rows.length>=10000});
 });
}
