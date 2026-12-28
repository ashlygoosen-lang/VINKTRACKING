/* Isolated VINK Track frontend preview. No real accounts, devices, or payments. */
(() => {
 const modes=['website','customer','admin','mobile'];
 const initialMode=new URLSearchParams(location.search).get('preview');
 let mode=modes.includes(initialMode)?initialMode:'website';
 const makeUser=(role)=>({id:'demo-user',name:role==='admin'?'VINK Track Administrator':'Demo Fleet Manager',email:role==='admin'?'admin@example.invalid':'fleet@example.invalid',role,mfa_enabled:false});
 let user=makeUser(mode==='admin'?'admin':'customer');
 const now=Date.now(), date=(minutes=0)=>new Date(now+minutes*60000).toISOString();
 const features={historyHours:168,geofences:true,export:true,push:true};
 const cars=[
 {id:'demo-1',name:'Toyota Hilux',registration:'DEMO 01',model:'FMC880',status:'Moving',plan:'Fleet',entitled:true,lifecycle:'active',subscriptionUntil:date(29*1440),features,position:{lat:-33.922,lon:18.423,speedKmh:48,voltage:13.8,fixTime:date(-1)}},
 {id:'demo-2',name:'Ford Ranger',registration:'DEMO 02',model:'FMC880',status:'Stationary',plan:'Premium',entitled:true,lifecycle:'active',subscriptionUntil:date(19*1440),features,position:{lat:-33.941,lon:18.454,speedKmh:0,voltage:12.5,fixTime:date(-3)}},
 {id:'demo-3',name:'Volkswagen Polo',registration:'DEMO 03',model:'FMB920',status:'Moving',plan:'Personal',entitled:true,lifecycle:'active',subscriptionUntil:date(24*1440),features:{historyHours:24,geofences:false,export:false,push:false},position:{lat:-33.908,lon:18.487,speedKmh:34,voltage:13.5,fixTime:date(-2)}},
 {id:'demo-4',name:'Isuzu D-Max',registration:'DEMO 04',model:'FMC880',status:'Awaiting GPS',plan:'Fleet',entitled:true,lifecycle:'active',subscriptionUntil:date(12*1440),features,position:null}
 ];
 const customers=[{id:'c1',name:'Demo Fleet Manager',email:'fleet@example.invalid',vehicles:4},{id:'c2',name:'Demo Logistics',email:'logistics@example.invalid',vehicles:2},{id:'c3',name:'Demo Transport',email:'transport@example.invalid',vehicles:1}];
 const inbox=[{id:'a1',type:'Geofence exit',vehicle:'Toyota Hilux',event_at:date(-12),read_at:null},{id:'a2',type:'Ignition on',vehicle:'Volkswagen Polo',event_at:date(-24),read_at:null},{id:'a3',type:'Vehicle stationary',vehicle:'Ford Ranger',event_at:date(-95),read_at:date(-90)}];
 const geofences=[{id:'g1',name:'Cape Town depot (sample)',lat:-33.922,lon:18.423,radius:500}];
 const payments=[{vehicle:'Toyota Hilux',amount:19900,reference:'DEMO-PAY-1007',mode:'test',kind:'manual',created_at:date(-1440),status:'paid'},{vehicle:'Ford Ranger',amount:14900,reference:'DEMO-PAY-1006',mode:'test',kind:'manual',created_at:date(-2880),status:'paid'}];
 const services=[{id:'s1',subject:'Install tracker on new vehicle',email:'fleet@example.invalid',kind:'installation',details:'Example installation at depot.',state:'scheduled',appointment_at:date(2880),assignment:'Demo installer'}];
 const privacy=[];
 const reviews=[{id:'r1',kind:'refund',amount:9900,reference:'DEMO-PAY-1005',state:'open',reason:'Sample refund request'}];
 let renewal={enabled:true,card_label:'Demo card',amount:19900,next_charge_at:date(29*1440)};
 const json=(body,status=200)=>Promise.resolve(new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}}));
 window.fetch=(input,init={})=>{
  const url=new URL(typeof input==='string'?input:input.url,'https://preview.invalid/'),p=url.pathname.replace(/^\/api/,''); if(!url.pathname.startsWith('/api/'))return json({error:'External network requests are disabled in the offline demo.'},403);
  const method=init.method||'GET';let b={};try{b=JSON.parse(init.body||'{}')}catch{}
  if(p==='/stream')return Promise.resolve(new Response(null,{status:204}));
  if(p==='/health')return json({status:'ok',mode:'test',pushConfigured:false});
  if(p==='/login')return json({token:'DEMO-ONLY',user});
  if(p==='/register')return json({verificationRequired:true,message:'Preview only. No account or email has been created.'});
  if(p==='/logout')return json({ok:true});
  if(p==='/me')return json(user);
  if(p==='/vehicles')return json({vehicles:cars,gpsStatus:'connected'});
  if(p==='/inbox')return json(inbox);
  if(p.match(/^\/inbox\/[^/]+\/read$/)){const a=inbox.find(a=>p.includes(a.id));if(a)a.read_at=date();return json({ok:true})}
  if(/\/history$/.test(p)){const car=cars.find(v=>p.includes(v.id)),lat=car?.position?.lat||-33.922,lon=car?.position?.lon||18.423;return json({positions:Array.from({length:18},(_,i)=>({lat:lat+(i-17)*.00045,lon:lon+(i-17)*.0009,fixTime:date(-75+i*4),speedKmh:i===0?0:35+i%6,voltage:13.6,ignition:i>0})),limited:false})}
  if(/\/events$/.test(p))return json([{type:'ignitionOn',time:date(-24)},{type:'geofenceExit',time:date(-12)},{type:'deviceOnline',time:date(-95)}]);
  if(/\/geofences$/.test(p)){if(method==='POST'){geofences.push({id:'g'+Date.now(),name:b.name,lat:Number(b.lat),lon:Number(b.lon),radius:Number(b.radius)});return json({ok:true})}return json(geofences)}
  if(/\/geofences\//.test(p)&&method==='DELETE'){const id=p.split('/').pop(),i=geofences.findIndex(g=>g.id===id);if(i>=0)geofences.splice(i,1);return json({ok:true})}
  if(p==='/payments')return json(payments);
  if(/\/renewal$/.test(p))return json({renewal,ready:true});
  if(/\/renewal\/cancel$/.test(p)){renewal.enabled=false;return json({message:'Demo renewal cancelled. No real billing changes.'})}
  if(/\/checkout$/.test(p)){const ref='DEMO-'+Date.now(),v=cars.find(v=>p.includes(v.id));payments.unshift({vehicle:v?.name||'Demo vehicle',amount:({personal:9900,premium:14900,fleet:19900})[b.plan]||9900,reference:ref,mode:'test',kind:'manual',created_at:date(),status:'pending'});return json({url:'https://preview.invalid/demo-checkout.html',reference:ref})}
  if(p==='/payments/verify'){const r=payments.find(r=>r.reference===b.reference);if(r)r.status='paid';return json({status:'paid'})}
  if(/\/refund-request$/.test(p)){reviews.push({id:'r'+Date.now(),kind:'refund',amount:payments.find(r=>p.includes(r.reference))?.amount||9900,reference:p.split('/')[2],state:'open',reason:b.reason});return json({ok:true})}
  if(p==='/service-requests'){if(method==='POST'){services.push({id:'s'+Date.now(),...b,email:user.email,state:'requested',appointment_at:null,assignment:null});return json({ok:true})}return json(services)}
  if(p==='/account/privacy'){if(method==='POST'){privacy.push({id:'p'+Date.now(),...b,email:user.email,state:'open'});return json({ok:true})}return json(privacy)}
  if(p.startsWith('/account/'))return json({error:'Preview only: credential and account security changes are not performed.'},400);
  if(p==='/admin/customers')return json(customers);
  if(p==='/admin/metrics')return json({customers:customers.length,active_vehicles:cars.filter(v=>v.lifecycle==='active').length,subscribed_vehicles:cars.filter(v=>v.entitled).length,revoked_vehicles:cars.filter(v=>v.lifecycle==='revoked').length,gross_30_day_cents:payments.filter(p=>p.status==='paid').reduce((s,p)=>s+p.amount,0),open_reviews:reviews.filter(r=>r.state==='open').length});
  if(p==='/admin/audit')return json([{action:'Device registered (demo)',email:'admin@example.invalid',target:'DEMO 01',created_at:date(-120)},{action:'Subscription verified (demo)',email:'fleet@example.invalid',target:'DEMO-PAY-1007',created_at:date(-1440)}]);
  if(p==='/admin/vehicles')return json(cars.map((v,i)=>({...v,imei:'DEMO TRACKER '+(i+1),email:'fleet@example.invalid',authorization_note:'DEMO-CONSENT-'+(i+1)})));
  if(p==='/admin/payment-reviews')return json(reviews);
  if(p==='/admin/privacy')return json(privacy);
  if(p==='/admin/service-requests')return json(services);
  if(p==='/admin/finance-export')return json({csv:'reference,amount,status\n'+payments.map(p=>[p.reference,p.amount,p.status].join(',')).join('\n'),limited:false});
  if(/\/revoke$/.test(p)){const v=cars.find(v=>p.includes(v.id));if(v){v.lifecycle='revoked';v.entitled=false;v.position=null;v.status='Revoked'}return json({upstreamDisabled:false})}
  if(/\/refund$|\/reject$|\/verify-refund$/.test(p)){const r=reviews.find(r=>p.includes(r.id));if(r)r.state=p.endsWith('/reject')?'rejected':'processed';return json({message:'Demo refund decision recorded; no actual money was transferred.',status:'processed'})}
  return json({error:'This operation is not connected in the frontend preview.'},400);
 };

 const start=()=>{
  const bar=document.createElement('div');bar.className='demo-bar';bar.innerHTML='<div class="demo-label"><b>VINK Track</b><span>OFFLINE FRONTEND PREVIEW · SAMPLE DATA</span></div><div class="demo-switches" aria-label="Preview views">'+[['website','Website'],['customer','Customer dashboard'],['admin','Administration'],['mobile','Mobile app']].map(([id,label])=>'<button type="button" data-mode="'+id+'">'+label+'</button>').join('')+'</div>';
  document.body.prepend(bar);
  const stage=document.getElementById('demo-shell');
  const select=(m)=>{
    if(!modes.includes(m))return;
    mode=m;user=makeUser(mode==='admin'?'admin':'customer');
    stage.classList.toggle('demo-phone',mode==='mobile');
    document.body.classList.toggle('demo-phone-active',mode==='mobile');
    bar.querySelectorAll('[data-mode]').forEach(b=>{b.classList.toggle('selected',b.dataset.mode===mode);b.setAttribute('aria-pressed',String(b.dataset.mode===mode))});
    window.scrollTo(0,0);window.dispatchEvent(new CustomEvent('vink-preview-mode',{detail:mode}));
  };
  bar.addEventListener('click',e=>{const m=e.target.closest('[data-mode]')?.dataset.mode;if(m)select(m)});
  const update=()=>document.documentElement.style.setProperty('--demo-bar-height',bar.offsetHeight+'px');new ResizeObserver(update).observe(bar);update();
  select(mode);
 };
 window.addEventListener('vink-preview-ready',start,{once:true});
})();
