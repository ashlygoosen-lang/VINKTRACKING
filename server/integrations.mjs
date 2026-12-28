import 'dotenv/config';
import {createHmac,timingSafeEqual} from 'node:crypto';
export class IntegrationError extends Error {
 constructor(service,status){super(service+' request failed ('+status+')');this.service=service;this.status=status}
}
export const mode=process.env.PAYSTACK_MODE||'test';
if(!['test','live'].includes(mode))throw Error('PAYSTACK_MODE must be test or live');
const key=process.env.PAYSTACK_SECRET_KEY||'';
let paymentOrigin='https://api.paystack.co';
if(process.env.PAYSTACK_TEST_API_BASE){
 const testOrigin=new URL(process.env.PAYSTACK_TEST_API_BASE);
 if(process.env.NODE_ENV!=='test'||mode!=='test'||testOrigin.protocol!=='http:'||testOrigin.hostname!=='127.0.0.1'||testOrigin.username||testOrigin.password||testOrigin.pathname!=='/'||testOrigin.search||testOrigin.hash)throw Error('Payment mock requires NODE_ENV=test, test mode and a loopback HTTP origin');
 paymentOrigin=testOrigin.origin;
}
if(key&&!key.startsWith('sk_'+mode+'_'))throw Error('Paystack key does not match selected mode');
const webhookSecrets=(process.env.PAYSTACK_WEBHOOK_SECRETS||'').split(',').map(s=>s.trim()).filter(s=>s.startsWith('whsec_'));
export const paystackReady=!!key;
export const traccarReady=!!(process.env.TRACCAR_URL&&process.env.TRACCAR_TOKEN);
function endpoint(base,path){return base.replace(/\/$/,'')+path}
async function jsonRequest(service,url,options={}){
 let response;
 try{response=await fetch(url,{...options,signal:AbortSignal.timeout(12000),redirect:'error'})}catch{throw new IntegrationError(service,503)}
 if(!response.ok)throw new IntegrationError(service,response.status);
 if(response.status===204)return null;
 const body=await response.text();if(!body)return null;
 try{return JSON.parse(body)}catch{throw new IntegrationError(service,502)}
}
export async function gps(path,method='GET',body){
 if(!traccarReady)throw new IntegrationError('GPS',503);
 return jsonRequest('GPS',endpoint(process.env.TRACCAR_URL,'/api'+path),{method,headers:{Authorization:'Bearer '+process.env.TRACCAR_TOKEN,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
}
export async function paystack(path,method='GET',body){
 if(!paystackReady)throw new IntegrationError('Paystack',503);
 const response=await jsonRequest('Paystack',paymentOrigin+path,{method,headers:{Authorization:'Bearer '+key,Accept:'application/json','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
 if(!response?.status||!response.data)throw new IntegrationError('Paystack',502);
 return response.data;
}
export function verifyWebhook(raw,provided,modern){
 if(!Buffer.isBuffer(raw))return false;
 if(webhookSecrets.length){
  if(typeof modern!=='string')return false;
  const fields=modern.split(',').map(x=>x.trim());const times=fields.filter(x=>x.startsWith('t='));if(times.length!==1||!/^t=\d+$/.test(times[0]))return false;
  const ts=times[0].slice(2);if(Math.abs(Date.now()/1000-Number(ts))>300)return false;
  const candidates=fields.filter(x=>x.startsWith('v1=')).map(x=>x.slice(3).split(':')[1]).filter(x=>/^[0-9a-f]{128}$/.test(x||''));
  return webhookSecrets.some(secret=>{const mac=createHmac('sha512',secret).update(ts+'.').update(raw).digest();return candidates.some(x=>timingSafeEqual(mac,Buffer.from(x,'hex')))});
 }
 if(!key||typeof provided!=='string'||!/^([0-9a-fA-F]{128})$/.test(provided))return false;
 return timingSafeEqual(createHmac('sha512',key).update(raw).digest(),Buffer.from(provided,'hex'));
}
// Small pilot cache for current device status. No credentials or full upstream objects leave this service.
let snapshot=null,expires=0,inflight=null;
export function invalidateSnapshot(){expires=0}
export async function latest(){
 if(snapshot&&Date.now()<expires)return snapshot;
 if(inflight)return inflight;
 inflight=Promise.all([gps('/devices'),gps('/positions')]).then(([devices,positions])=>{
  if(!Array.isArray(devices)||!Array.isArray(positions))throw new IntegrationError('GPS',502);
  snapshot={devices:new Map(devices.map(d=>[Number(d.id),d])),positions:new Map(positions.map(p=>[Number(p.deviceId),p]))};
  expires=Date.now()+15000;return snapshot;
 }).finally(()=>{inflight=null});
 return inflight;
}
