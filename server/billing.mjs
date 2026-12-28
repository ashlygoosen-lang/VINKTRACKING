import {randomUUID} from 'node:crypto';
import {db,transaction} from './db.mjs';
import {getPlan} from './domain.mjs';
import {encrypt,decrypt,encryptionReady} from './crypto.mjs';
import {paystack,paystackReady,mode} from './integrations.mjs';
import {auth,admin} from './auth.mjs';
const err=(code,message)=>Object.assign(new Error(message),{code});
export const renewalsReady=encryptionReady&&paystackReady&&process.env.RENEWAL_WORKER_ENABLED==='true';
export async function prepareCheckout(user,v,planKey,optIn){
 const plan=getPlan(planKey);
 if(!plan)throw err(400,'Invalid plan');
 if(optIn&&!renewalsReady)throw err(503,'Automatic renewal is not enabled');
 return transaction(async c=>{
  const {rows:[cur]}=await c.query('SELECT * FROM vehicles WHERE id=$1 FOR UPDATE',[v.id]);
  if(!cur||cur.owner_id!==user.id||cur.lifecycle!=='active')throw err(404,'Vehicle not available');
  const {rows:[renewal]}=await c.query('SELECT pending_reference FROM auto_renewals WHERE vehicle_id=$1 FOR UPDATE',[v.id]);
  if(renewal?.pending_reference)throw err(409,'An automatic payment is awaiting reconciliation. Contact support before paying again.');
  // Explicitly changed checkout preference invalidates any older pending auto-renewal consent.
  const {rows:[updated]}=await c.query('UPDATE vehicles SET renewal_revision=renewal_revision+1 WHERE id=$1 RETURNING renewal_revision',[v.id]);
  await c.query('UPDATE auto_renewals SET enabled=false,updated_at=now() WHERE vehicle_id=$1',[v.id]);
  const ref='VT-'+randomUUID();
  await c.query('INSERT INTO payments(reference,account_id,vehicle_id,plan,amount,mode,payer_email,auto_opt_in,renewal_revision) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[ref,user.id,v.id,planKey,plan.amount,mode,user.email,optIn,updated.renewal_revision]);
  return ref;
 });
}
export async function recordRenewalSettlement(c,p,v,tx,ends){
 if(p.kind==='renewal'){
  // Allow the payment to complete even if a customer cancelled while it was in flight.
  await c.query('UPDATE auto_renewals SET pending_reference=NULL,next_charge_at=$1,updated_at=now() WHERE vehicle_id=$2 AND pending_reference=$3',[ends,v.id,p.reference]);
  return;
 }
 if(!p.auto_opt_in||!renewalsReady||p.renewal_revision!==v.renewal_revision||v.lifecycle!=='active')return;
 const a=tx.authorization;
 if(!a||a.reusable!==true||typeof a.authorization_code!=='string'||!/^AUTH_[A-Za-z0-9]+$/.test(a.authorization_code)||typeof tx.customer?.email!=='string'||tx.customer.email.toLowerCase()!==p.payer_email)return;
 const label=[String(a.card_type||'Card').slice(0,40),/^\d{4}$/.test(a.last4)?'ending '+a.last4:''].filter(Boolean).join(' ');
 const secret=encrypt(a,'renewal:'+v.id+':'+p.account_id);
 await c.query(`INSERT INTO auto_renewals(vehicle_id,account_id,mode,plan,amount,payer_email,encrypted_authorization,card_label,consent_at,enabled,next_charge_at)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,now(),true,$9)
 ON CONFLICT(vehicle_id) DO UPDATE SET account_id=excluded.account_id,mode=excluded.mode,plan=excluded.plan,amount=excluded.amount,payer_email=excluded.payer_email,encrypted_authorization=excluded.encrypted_authorization,card_label=excluded.card_label,consent_at=now(),enabled=true,next_charge_at=excluded.next_charge_at,pending_reference=NULL,updated_at=now()`,[v.id,p.account_id,mode,p.plan,p.amount,p.payer_email,secret,label,ends]);
}
export async function markRenewalFailed(reference){
 await transaction(async c=>{
  const {rows:[p]}=await c.query("UPDATE payments SET status='failed' WHERE reference=$1 AND kind='renewal' AND status='pending' RETURNING vehicle_id",[reference]);
  if(p)await c.query('UPDATE auto_renewals SET enabled=false,pending_reference=NULL,updated_at=now() WHERE pending_reference=$1',[reference]);
 });
}
async function claimRenewal(){
 return transaction(async c=>{
  const {rows:[r]}=await c.query(`SELECT r.*,v.subscription_until FROM auto_renewals r JOIN vehicles v ON v.id=r.vehicle_id
   WHERE r.enabled AND r.mode=$1 AND r.next_charge_at<=now() AND r.pending_reference IS NULL AND v.lifecycle='active'
   AND v.owner_id=r.account_id AND v.subscription_mode=$1 AND v.subscription_until<=now()
   ORDER BY r.next_charge_at LIMIT 1 FOR UPDATE OF r,v SKIP LOCKED`,[mode]);
  if(!r)return null;
  const current=getPlan(r.plan);
  // A price change requires fresh customer consent, not an unannounced larger debit.
  if(!current||current.amount!==r.amount){await c.query('UPDATE auto_renewals SET enabled=false WHERE vehicle_id=$1',[r.vehicle_id]);return null}
  const ref='VT-'+randomUUID();
  const result=await c.query(`INSERT INTO payments(reference,account_id,vehicle_id,plan,amount,mode,payer_email,kind,renewal_period_end)
  VALUES($1,$2,$3,$4,$5,$6,$7,'renewal',$8) ON CONFLICT DO NOTHING RETURNING reference`,[ref,r.account_id,r.vehicle_id,r.plan,r.amount,mode,r.payer_email,r.subscription_until]);
  if(!result.rowCount){await c.query('UPDATE auto_renewals SET enabled=false WHERE vehicle_id=$1',[r.vehicle_id]);return null}
  await c.query('UPDATE auto_renewals SET pending_reference=$1,updated_at=now() WHERE vehicle_id=$2',[ref,r.vehicle_id]);return {...r,reference:ref};
 });
}
export function startRenewalWorker(settle){
 if(!renewalsReady)return;
 let running=false;
 const tick=async()=>{
  if(running)return;running=true;
  try{
   const {rows:pending}=await db.query(`SELECT p.reference FROM payments p JOIN auto_renewals r ON r.pending_reference=p.reference
    WHERE p.mode=$1 AND p.status='pending' AND p.created_at<now()-interval '1 minute' ORDER BY p.created_at LIMIT 20`,[mode]);
   for(const p of pending)try{await settle(p.reference)}catch{/* Never retry an uncertain charge; reconcile using the same reference. */}
   for(let i=0;i<10;i++){
    const r=await claimRenewal();if(!r)break;
    try{
     const a=decrypt(r.encrypted_authorization,'renewal:'+r.vehicle_id+':'+r.account_id);
     await paystack('/transaction/charge_authorization','POST',{email:r.payer_email,amount:r.amount,authorization_code:a.authorization_code,reference:r.reference,currency:'ZAR',queue:true});
     await settle(r.reference);
    }catch{console.warn('Renewal pending provider reconciliation:',r.reference)}
   }
  }catch{console.error('Renewal processing unavailable')}finally{running=false}
 };
 setInterval(tick,60000).unref();tick();
}
export function mountBilling(app,owned){
 app.get('/api/vehicles/:id/renewal',auth,async(req,res)=>{
  const v=await owned(req);const {rows:[r]}=await db.query('SELECT enabled,plan,amount,mode,card_label,next_charge_at,pending_reference FROM auto_renewals WHERE vehicle_id=$1 AND account_id=$2 AND mode=$3',[v.id,v.owner_id,mode]);res.json({ready:renewalsReady,renewal:r||null});
 });
 app.post('/api/vehicles/:id/renewal/cancel',auth,async(req,res)=>{
  const v=await owned(req);if(req.user.id!==v.owner_id)throw err(403,'Only the customer may cancel renewal');
  await transaction(async c=>{
   await c.query('UPDATE vehicles SET renewal_revision=renewal_revision+1 WHERE id=$1',[v.id]);
   await c.query('UPDATE auto_renewals SET enabled=false,updated_at=now() WHERE vehicle_id=$1',[v.id]);
  });res.json({ok:true,message:'Future automatic charges are disabled. An already submitted charge may still complete.'});
 });
 app.post('/api/payments/:reference/refund-request',auth,async(req,res)=>{
  const reason=typeof req.body?.reason==='string'?req.body.reason.trim().slice(0,500):'';
  if(!reason)throw err(400,'A reason is required');
  const {rows:[p]}=await db.query("SELECT reference FROM payments WHERE reference=$1 AND account_id=$2 AND status='paid' AND mode=$3",[req.params.reference,req.user.id,mode]);
  if(!p)throw err(404,'Payment not eligible for a refund request');
  const {rows:[review]}=await db.query("INSERT INTO payment_reviews(reference,kind,reason) VALUES($1,'refund',$2) ON CONFLICT(reference,kind) DO NOTHING RETURNING id,state",[p.reference,reason]);
  if(!review)throw err(409,'A refund request already exists');res.status(201).json(review);
 });
 app.get('/api/admin/payment-reviews',auth,admin,async(_req,res)=>{
  const {rows}=await db.query('SELECT r.*,p.amount,p.currency,p.mode,p.status FROM payment_reviews r JOIN payments p ON p.reference=r.reference ORDER BY r.created_at DESC LIMIT 100');res.json(rows);
 });
 app.post('/api/admin/payment-reviews/:id/reject',auth,admin,async(req,res)=>{
  const r=await db.query("UPDATE payment_reviews SET state='rejected',resolved_at=now() WHERE id=$1 AND state='open' RETURNING id",[req.params.id]);if(!r.rowCount)throw err(409,'Review cannot be rejected');res.json({ok:true});
 });
 app.post('/api/admin/payment-reviews/:id/refund',auth,admin,async(req,res)=>{
  if(process.env.PAYSTACK_ENABLE_REFUNDS!=='true'||!paystackReady)throw err(503,'Provider refund initiation has not been enabled');
  if(req.body?.confirm!=='REFUND')throw err(400,'Explicit refund confirmation is required');
  const r=await transaction(async c=>{
   const {rows:[x]}=await c.query("SELECT r.*,p.amount,p.mode,p.status FROM payment_reviews r JOIN payments p ON p.reference=r.reference WHERE r.id=$1 FOR UPDATE OF r,p",[req.params.id]);
   if(!x||x.kind!=='refund'||x.state!=='open'||x.status!=='paid'||x.mode!==mode)throw err(409,'Refund is not eligible');
   const providerRef='VTR-'+randomUUID();await c.query("UPDATE payment_reviews SET state='processing',provider_ref=$1 WHERE id=$2",[providerRef,x.id]);return {...x,provider_ref:providerRef};
  });
  try{const provider=await paystack('/refund','POST',{transaction:r.reference,amount:r.amount,currency:'ZAR',reference:r.provider_ref,merchant_note:'VINK Track approved customer refund'});const providerId=String(provider?.id||'');if(!/^\d+$/.test(providerId))throw Error('Refund ID absent');await db.query('UPDATE payment_reviews SET provider_id=$1 WHERE id=$2',[providerId,r.id]);res.json({message:'Refund submitted for provider processing. Await confirmation and reconciliation.'})}
  catch{await db.query("UPDATE payment_reviews SET state='review' WHERE id=$1 AND state='processing'",[r.id]);throw err(503,'Refund outcome uncertain. Do not resubmit; reconcile the provider reference.')}
 });
 app.post('/api/admin/payment-reviews/:id/verify-refund',auth,admin,async(req,res)=>{
  const {rows:[r]}=await db.query("SELECT r.*,p.amount,p.mode,p.paystack_id,p.vehicle_id,p.service_from,p.service_until FROM payment_reviews r JOIN payments p ON p.reference=r.reference WHERE r.id=$1 AND r.kind='refund'",[req.params.id]);
  if(!r||!r.provider_id||r.mode!==mode)throw err(409,'No matching refund provider ID available; reconcile manually');
  const refund=await paystack('/refund/'+encodeURIComponent(r.provider_id));
  if(String(refund.id)!==r.provider_id||String(refund.transaction?.id||refund.transaction)!==r.paystack_id||refund.domain!==r.mode||refund.currency!=='ZAR'||refund.amount!==r.amount)throw err(422,'Refund details do not match original payment');
  if(refund.status!=='processed')return res.json({status:refund.status||'pending'});
  await transaction(async c=>{
   const {rows:[review]}=await c.query('SELECT state FROM payment_reviews WHERE id=$1 FOR UPDATE',[r.id]);if(review.state==='processed')return;
   await c.query("UPDATE payments SET status='refunded' WHERE reference=$1",[r.reference]);
   await c.query("UPDATE payment_reviews SET state='processed',resolved_at=now() WHERE id=$1",[r.id]);
   await c.query('UPDATE auto_renewals SET enabled=false WHERE vehicle_id=$1',[r.vehicle_id]);
   if(r.service_from&&r.service_until)await c.query("UPDATE vehicles SET subscription_until=least(subscription_until,greatest($1::timestamptz,now())) WHERE id=$2 AND subscription_mode=$3 AND subscription_until=$4",[r.service_from,r.vehicle_id,r.mode,r.service_until]);
   await c.query('INSERT INTO audit_log(actor_id,action,target) VALUES($1,$2,$3)',[req.user.id,'refund.verified',r.reference]);
  });res.json({status:'processed'});
 });
}
export async function recordPaymentEvent(event){
 const type=event.event;
 if(!['charge.dispute.create','charge.dispute.remind','charge.dispute.resolve','refund.pending','refund.processing','refund.processed','refund.failed'].includes(type))return;
 const d=event.data||{},reference=d.transaction?.reference||d.transaction_reference,txId=d.transaction?.id||d.transaction;
 const {rows:[p]}=await db.query('SELECT reference,mode,status,vehicle_id FROM payments WHERE (reference=$1 OR paystack_id=$2) AND mode=$3 LIMIT 1',[typeof reference==='string'?reference:'',typeof txId==='number'?String(txId):'',mode]);
 if(!p)return;
 await transaction(async c=>{
  const kind=type.startsWith('refund.')?'refund':'dispute';
  await c.query("INSERT INTO payment_reviews(reference,kind,reason,state) VALUES($1,$2,$3,'review') ON CONFLICT(reference,kind) DO UPDATE SET state=CASE WHEN payment_reviews.state IN ('processed','rejected') THEN payment_reviews.state ELSE 'review' END",[p.reference,kind,type]);
  // Freeze future automatic charges; refund/dispute entitlement adjustments require reconciliation.
  await c.query('UPDATE auto_renewals SET enabled=false WHERE vehicle_id=$1',[p.vehicle_id]);
 });
}
