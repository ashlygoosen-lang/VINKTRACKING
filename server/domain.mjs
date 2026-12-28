export const PLANS=Object.freeze({personal:{name:'Personal Tracking',amount:9900},premium:{name:'Premium Security',amount:14900},fleet:{name:'Business Fleet',amount:19900}});
export const getPlan = key => typeof key==='string'&&Object.hasOwn(PLANS,key) ? PLANS[key] : null;
export function validImei(value){
  if(typeof value!=='string'||!/^\d{15}$/.test(value))return false;
  return [...value].reduce((sum,c,i)=>{const n=Number(c)*(i%2===1?2:1);return sum+(n>9?n-9:n)},0)%10===0;
}
export const validCoords=(lat,lon)=>typeof lat==='number'&&typeof lon==='number'&&Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180;
export const isOwner=(user,vehicle)=>user.role==='admin'||String(user.id)===String(vehicle.owner_id);
export const active=(vehicle,now=Date.now(),mode='test')=>vehicle.subscription_mode===mode&&new Date(vehicle.subscription_until).getTime()>now;
export const canTrack=(user,vehicle,now=Date.now(),mode='test')=>vehicle.lifecycle!=='revoked'&&isOwner(user,vehicle)&&(user.role==='admin'||active(vehicle,now,mode));
export const planFeatures=(plan,role)=>role==='admin'||plan==='fleet'?{historyHours:168,geofences:true,push:true,export:true}:plan==='premium'?{historyHours:168,geofences:true,push:true,export:false}:{historyHours:24,geofences:false,push:false,export:false};
export function afterActivation(p,v){return p&&Date.parse(p.fixTime)>=Date.parse(v.activated_at||v.created_at||'1970-01-01')?p:null;}
export function safePosition(p){
 if(!p||p.valid!==true||!validCoords(p.latitude,p.longitude)||!Number.isFinite(Date.parse(p.fixTime)))return null;
 const a=p.attributes||{};
 return {id:p.id,lat:p.latitude,lon:p.longitude,speedKmh:Number.isFinite(p.speed)?Math.round(Math.max(0,p.speed)*1.852):null,heading:Number.isFinite(p.course)?p.course:null,fixTime:p.fixTime,serverTime:p.serverTime,ignition:typeof a.ignition==='boolean'?a.ignition:null,motion:typeof a.motion==='boolean'?a.motion:null,voltage:Number.isFinite(a.power)?a.power:null};
}
export function trackingStatus(device,p,now=Date.now()){
 if(!device||!p)return 'Awaiting GPS';
 const fix=Date.parse(p.fixTime);
 if(device.status!=='online')return 'Offline / last known';
 if(!Number.isFinite(fix)||fix<now-300000||fix>now+120000)return 'Stale location';
 if(p.speedKmh===null&&p.motion===null)return 'Online / motion unknown';
 return p.speedKmh>2||p.motion===true?'Moving':'Stationary';
}
export function paymentMatches(row,tx,mode){
 return !!row&&!!tx&&tx.status==='success'&&Number.isSafeInteger(tx.id)&&tx.id>0&&tx.reference===row.reference&&Number.isSafeInteger(tx.amount)&&tx.amount===row.amount&&tx.currency==='ZAR'&&tx.domain===mode;
}
export function extendSubscription(previous,now=new Date()){
 const t=Math.max(Number.isFinite(Date.parse(previous))?Date.parse(previous):0,now.getTime());
 return new Date(t+30*86400000);
}
