import './style.css';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import {Capacitor,registerPlugin} from '@capacitor/core';
import {Browser} from '@capacitor/browser';
const FirebaseMessaging=registerPlugin('FirebaseMessaging');
import {segmentTrips,csvForPositions} from './trips.js';

const root=document.getElementById('app');
const standalonePreview=import.meta.env.VITE_STANDALONE_PREVIEW==='true';
const androidPilot=import.meta.env.VITE_ANDROID_PILOT==='true';
const native=Capacitor.isNativePlatform()||androidPilot;
function serverOrigin(value){
 try{const u=new URL(value);if(u.protocol==='https:'&&!u.username&&!u.password&&!u.search&&!u.hash&&u.pathname==='/')return u.origin}catch{}
 return '';
}
const fixedBase=serverOrigin(import.meta.env.VITE_API_BASE||'');
let base=native?(fixedBase||serverOrigin(localStorage.getItem('vink-api-origin'))):(import.meta.env.VITE_API_BASE||'').replace(/\/$/,'');
const fmtDate=value=>value&&Number.isFinite(Date.parse(value))?new Date(value).toLocaleString('en-ZA',{dateStyle:'medium',timeStyle:'short'}):'—';
const money=cents=>new Intl.NumberFormat('en-ZA',{style:'currency',currency:'ZAR'}).format(cents/100);
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Small line icons used only for interface controls and labels.
const iconPaths={
 overview:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
 history:'<circle cx="6" cy="5" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.5 5h6a4 4 0 0 1 0 8h-5a3 3 0 0 0 0 6h6"/>',
 alerts:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
 geofences:'<path d="M12 22s7-6.2 7-13a7 7 0 1 0-14 0c0 6.8 7 13 7 13Z"/><circle cx="12" cy="9" r="2.5"/>',
 billing:'<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18M7 15h4"/>',
 service:'<path d="M3 13V11a9 9 0 0 1 18 0v2M3 13v4a2 2 0 0 0 2 2h3v-8H5a2 2 0 0 0-2 2ZM21 13v4a2 2 0 0 1-2 2h-3v-8h3a2 2 0 0 1 2 2ZM16 19c0 2-2 2-4 2"/>',
 account:'<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
 admin:'<path d="M4 21V5h16v16M8 9h2m4 0h2M8 13h2m4 0h2M10 21v-4h4v4M2 21h20"/>',
 car:'<path d="m5 10 2-5h10l2 5M4 10h16a1 1 0 0 1 1 1v6H3v-6a1 1 0 0 1 1-1ZM5 17v3m14-3v3M6 13h2m8 0h2"/>',
 moving:'<path d="m3 12 18-9-8 18-2.5-7.5L3 12Z"/>',
 stop:'<rect x="5" y="5" width="14" height="14" rx="3"/><path d="M10 9v6m4-6v6"/>',
 offline:'<path d="M3 6a15 15 0 0 1 18 0M6 10a10 10 0 0 1 12 0m-9 4a5 5 0 0 1 6 0M12 18h.01M3 3l18 18"/>',
 search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
 shield:'<path d="m12 3 8 3v6c0 4-4 7-8 9-4-2-8-5-8-9V6l8-3Z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
 speed:'<path d="M4 18a10 10 0 1 1 16 0M12 12l4-4M6 15h.01M18 15h.01M12 5h.01"/><circle cx="12" cy="12" r="1.5"/>',
 battery:'<rect x="3" y="7" width="17" height="10" rx="2"/><path d="M22 10v4M9 10v4m-2-2h4"/>',
 signout:'<path d="M10 4H4v16h6M14 8l4 4-4 4M8 12h10"/>',
 more:'<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
 refresh:'<path d="M20 7v5h-5M20 12a8 8 0 1 0-2.3 5.7"/>',
 check:'<path d="m5 12 4 4L19 6"/>',
 chevron:'<path d="m9 18 6-6-6-6"/>'
};
const icon=(name,cls='')=>'<svg class="ui-icon '+cls+'" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(iconPaths[name]||iconPaths.geofences)+'</svg>';
const iconLogo='<div class="logo"><span class="logo-mark">'+icon('geofences')+'</span><span>VINK<span class="brand-accent">TRACK</span></span></div>';
const plans={personal:{name:'Personal Tracking',amount:9900},premium:{name:'Premium Security',amount:14900},fleet:{name:'Business Fleet',amount:19900}};
let token='',user=null,view='landing',vehicles=[],chosen='',gpsStatus='notConfigured',mode='test',map=null,epoch=0,checkout=null,busy=false,period=24;
let banner='',streamController=null,lastStreamRefresh=0,pushToken='',mfaSecret='',recoveryToken='',historyData=[],tripGroups=[],tripIndex=0,playMarker=null,playTimer=null,playPoints=[],healthState={};
const navItems=[['overview','Overview'],['history','Trips'],['alerts','Alerts'],['geofences','Geofences'],['billing','Billing'],['service','Service'],['account','Account'],['admin','Admin']];
async function api(path,options={}){
 if(native&&!/^https:\/\//i.test(base))throw Error('Configure the official VINK Track HTTPS server first.');
 let response;try{response=await fetch(base+'/api'+path,{method:options.method||'GET',headers:{Accept:'application/json',...(options.body?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Bearer '+token}:{})},...(options.body?{body:JSON.stringify(options.body)}:{}),signal:AbortSignal.timeout(18000)});}catch(error){throw Error(native?'Cannot reach the official VINK Track HTTPS server. Check the server address and your internet connection.':'Cannot reach the VINK Track server. Check your internet connection and the service status.');}
 let result;try{result=await response.json()}catch{throw Error('Server returned an unexpected response')}
 if(response.status===401&&token){token='';user=null;view='login';renderPublic('Session expired. Please sign in again.');throw Error('Session expired')}
 if(!response.ok)throw Error(result.error||'Request failed');
 return result;
}
function clearMap(){clearInterval(playTimer);playTimer=null;playMarker=null;if(map){map.remove();map=null}}
function mapIn(id,positions,route=false){
 clearMap();const el=document.getElementById(id);if(!el)return;
 if(!positions.length){el.innerHTML='<div class="empty">A valid GPS location is not available yet.</div>';return}
 map=L.map(el,{scrollWheelZoom:false,attributionControl:!standalonePreview});
 const notice=document.createElement('div');notice.className='map-basemap-notice';notice.hidden=true;notice.textContent='Base map unavailable · GPS points still shown';el.append(notice);
 if(standalonePreview){notice.hidden=false;notice.textContent='Offline demo · sample GPS positions, not a street map';}else{const tiles=L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'});tiles.on('tileerror',()=>{notice.hidden=false});tiles.on('tileload',()=>{notice.hidden=true});tiles.addTo(map);}
 const points=positions.map(p=>[p.lat,p.lon]);
 if(route&&points.length>1)L.polyline(points,{color:'#0b997c',weight:5,opacity:.8}).addTo(map);
 else positions.forEach(p=>{
  const marker=L.marker([p.lat,p.lon],{icon:L.divIcon({className:'map-dot '+(p.status==='Moving'?'':'off'),iconSize:[20,20],iconAnchor:[10,10]}),title:p.name||'Position'}).addTo(map);
  const popup=document.createElement('div');const title=document.createElement('strong');title.textContent=p.name||'Vehicle';popup.append(title,document.createElement('br'),document.createTextNode(String(p.status||'Recorded position')+' · '+fmtDate(p.fixTime)));marker.bindPopup(popup);if(p.id)marker.on('click',()=>choose(p.id));
 });
 if(route){L.circleMarker(points[0],{radius:6,color:'#0c876d',fillOpacity:1}).addTo(map).bindTooltip('First record');L.circleMarker(points.at(-1),{radius:6,color:'#10213a',fillOpacity:1}).addTo(map).bindTooltip('Last record')}
 if(points.length===1)map.setView(points[0],15);else map.fitBounds(points,{padding:[25,25],maxZoom:15});
 setTimeout(()=>map?.invalidateSize(),20);
}
function renderPublic(error=''){
 epoch++;clearMap();
 if(view==='server'){
  root.innerHTML='<section class="auth-page"><div class="card auth-card">'+iconLogo+'<h1>Connect to VINK Track</h1><p class="muted">Enter the official HTTPS server address supplied by your VINK Track administrator. Only use an address you trust.</p>'+(error?'<div class="alert error" role="alert">'+esc(error)+'</div>':'')+'<form class="form" id="server-form"><label>Server address<input name="server" type="url" placeholder="https://track.example.com" value="'+esc(base)+'" required></label><button class="btn main full" type="submit">Connect</button></form></div></section>';return;
 }
 if(['forgot','resend','verify','reset','verification-sent'].includes(view)){renderRecovery(error);return}
 if(view==='landing'){
  const offers=[
   {key:'personal',description:'For everyday drivers and privately owned vehicles.',items:['Device-linked vehicle tracking','24-hour GPS history','Tracker event review']},
   {key:'premium',description:'More visibility for demanding vehicle owners.',items:['7-day GPS history','Geofence monitoring','Mobile push when configured']},
   {key:'fleet',description:'For teams managing multiple vehicles.',items:['Everything in Premium','GPS history and CSV export','Multi-vehicle management']}
  ];
  root.innerHTML=`<div class="landing">
   <header class="topbar"><div class="public-nav">${iconLogo}<nav aria-label="Website navigation"><button data-public="features">Features</button><button data-public="pricing">Pricing</button></nav><div class="actions"><button class="btn ghost" data-public="login">Sign in</button><button class="btn main" data-public="register">Get started ${icon('chevron')}</button></div></div></header>
   <section class="hero"><div class="hero-inner"><div class="hero-copy"><div class="hero-tag"><span></span> GPS VEHICLE &amp; FLEET TRACKING</div><h1>Your fleet.<br><span>In focus.</span></h1><p>Know the last reported location of your vehicles, review every recorded journey and stay informed about security events in one connected platform.</p><div class="actions"><button class="btn main hero-cta" data-public="register">Get started ${icon('chevron')}</button><button class="btn hero-secondary" data-public="pricing">Explore packages</button></div><div class="hero-proof">${icon('shield')} Designed for authorized vehicle tracking</div></div>
    <div class="hero-visual"><div class="hero-photo" role="img" aria-label="Illustrative vehicle travelling in Cape Town"></div><div class="hero-float"><div class="hero-float-icon">${icon('geofences')}</div><div><b>Connected vehicle tracking</b><span>Teltonika-compatible GPS devices</span></div></div></div></div>
   </section>
   <section class="landing-content" id="features"><div class="section-heading"><div><h2>Everything you need to stay connected.</h2><p class="muted">One workspace for monitoring your vehicles and managing your fleet.</p></div></div>
    <div class="feature-grid"><article class="feature-card"><div class="feature-symbol">${icon('geofences')}</div><h3>Vehicle locations</h3><p>See received GPS fixes and vehicle status, with an interactive map and a searchable fleet list.</p></article><article class="feature-card"><div class="feature-symbol">${icon('history')}</div><h3>Journey history</h3><p>Review recorded trips and playback GPS positions to understand movement over time.</p></article><article class="feature-card"><div class="feature-symbol">${icon('shield')}</div><h3>Security and geofences</h3><p>Configure supported zones and review tracker events and security alerts in one inbox.</p></article></div>
   </section>
   <section class="pricing-section" id="pricing"><div class="landing-content"><div class="section-heading"><div><h2>Choose the right plan for your fleet.</h2><p class="muted">Provisional prices per linked vehicle, billed every 30 days. Hardware and installation are separate.</p></div></div><div class="prices">${offers.map(o=>`<article class="card price ${o.key==='premium'?'featured-price':''}"><div class="price-icon">${icon(o.key==='personal'?'car':o.key==='premium'?'shield':'admin')}</div><h3>${esc(plans[o.key].name)}</h3><p class="muted">${esc(o.description)}</p><div class="price-amount"><strong>${money(plans[o.key].amount)}</strong><small>/ 30 days</small></div><ul>${o.items.map(t=>'<li>'+icon('check')+esc(t)+'</li>').join('')}</ul><button class="btn ${o.key==='premium'?'main':''} full" data-public="register">Get started</button></article>`).join('')}</div><p class="muted pricing-note">Live GPS and push notifications require connected services. All tracking is subject to authorized access.</p></div></section>
   <footer class="footer"><div class="footer-inner">${iconLogo}<div>VINK GROUP · Vehicle &amp; fleet tracking<br><small>Track only vehicles with the owner's permission.</small></div></div></footer>
  </div>`;return
 }
 const reg=view==='register';
 root.innerHTML='<section class="auth-page"><div class="card auth-card">'+iconLogo+'<h1>'+(reg?'Create account':'Welcome back')+'</h1><p class="muted">'+(reg?'Register to activate your own authorized vehicle tracking service.':'Sign in to your VINK Track dashboard.')+'</p>'+(error?'<div class="alert error" role="alert">'+esc(error)+'</div>':'')+'<form class="form" id="auth-form">'+(reg?'<label>Full name<input name="name" autocomplete="name" required maxlength="100"></label>':'')+'<label>Email address<input type="email" name="email" autocomplete="email" required></label><label>Password<input type="password" name="password" autocomplete="'+(reg?'new-password':'current-password')+'" required '+(reg?'minlength="12"':'')+' maxlength="128"></label>'+(!reg?'<label>Authenticator code (if enabled)<input name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code"></label>':'')+(reg?'<label class="muted"><span><input type="checkbox" required style="width:auto;min-height:0"> I will track only vehicles I am authorized to monitor.</span></label>':'')+'<button class="btn main full" type="submit">'+(reg?'Register':'Sign in')+'</button></form><div class="footer">'+(reg?'Already registered? ':'New to VINK Track? ')+'<button class="switch" data-public="'+(reg?'login':'register')+'">'+(reg?'Sign in':'Create account')+'</button><br><button class="switch" data-public="landing">Back to website</button><br><button class="switch" data-public="forgot">Forgot password?</button> · <button class="switch" data-public="resend">Resend verification</button>'+(native&&!fixedBase?'<br><button class="switch" data-public="server">Change server</button>':'')+'</div></div></section>';
}

function renderRecovery(error){
 const names={forgot:'Recover your account',resend:'Resend verification',verify:'Verify your email',reset:'Set a new password','verification-sent':'Check your email'};
 const field=view==='forgot'||view==='resend'?'<label>Email address<input type="email" name="email" required autocomplete="email"></label>':view==='reset'?'<label>New password<input type="password" name="password" required minlength="12" maxlength="128" autocomplete="new-password"></label>':'';
 root.innerHTML='<section class="auth-page"><div class="card auth-card">'+iconLogo+'<h1>'+names[view]+'</h1>'+(error?'<div class="alert" role="status">'+esc(error)+'</div>':'')+(view==='verification-sent'?'<p class="muted">Open your verification email, then sign in. If necessary, request another message.</p>':'<form class="form" id="recovery-form">'+field+'<button type="submit" class="btn main">'+(view==='verify'?'Verify email':view==='reset'?'Reset password':'Send email')+'</button></form>')+'<div class="footer"><button class="switch" data-public="login">Back to sign in</button></div></div></section>';
}
function saveLocal(name,content,type='text/csv'){
 const url=URL.createObjectURL(new Blob([content],{type})),a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function stopStream(){streamController?.abort();streamController=null}
function startStream(){
 stopStream();const controller=new AbortController();streamController=controller;const session=token;
 (async()=>{
  while(token===session&&!controller.signal.aborted){
   try{
    const response=await fetch(base+'/api/stream',{headers:{Authorization:'Bearer '+session},signal:controller.signal});
    if(response.status===401)break;
    if(!response.ok||!response.body)throw Error('stream unavailable');
    const reader=response.body.getReader(),decoder=new TextDecoder();let pending='';
    while(!controller.signal.aborted){const {value,done}=await reader.read();if(done)break;pending+=decoder.decode(value,{stream:true});let i;while((i=pending.indexOf('\n\n'))>=0){const chunk=pending.slice(0,i);pending=pending.slice(i+2);
     if(chunk.includes('event: fleet')&&Date.now()-lastStreamRefresh>8000&&!busy&&document.visibilityState==='visible'&&view==='overview'&&!document.getElementById('search')?.value&&document.activeElement?.id!=='search'){lastStreamRefresh=Date.now();refresh()}
    }if(pending.length>100000)pending=''}
   }catch{if(controller.signal.aborted)break}
   await new Promise(r=>setTimeout(r,3000));
  }
 })().catch(()=>{});
}
async function enablePush(){
 if(!native||androidPilot)throw Error('Push notifications require the Firebase-configured full native app. This pilot does not register for push.');
 if(!healthState.pushConfigured)throw Error('The server push integration is not yet configured.');
 const permission=await FirebaseMessaging.requestPermissions();if(permission.receive!=='granted')throw Error('Notification permission was not granted.');
 const r=await FirebaseMessaging.getToken();pushToken=r.token;await api('/push/register',{method:'POST',body:{token:pushToken,platform:Capacitor.getPlatform()}});localStorage.setItem('vink-push-opt-in','yes');
}
async function disablePush(){
 if(!native||androidPilot)return;
 try{if(pushToken)await api('/push/unregister',{method:'POST',body:{token:pushToken}})}finally{try{await FirebaseMessaging.deleteToken()}catch{}pushToken='';localStorage.removeItem('vink-push-opt-in')}
}
async function serviceView(ticket){
 const requests=await api('/service-requests');if(ticket!==epoch)return;
 screen('<div class="stack"><div class="card"><h2>Book an installation or ask for help</h2><p class="muted">Requests are confirmed by VINK Track operations. Submission does not confirm an installation date or quote.</p><form class="form" id="service-form"><label>Service type<select name="kind"><option value="installation">GPS installation</option><option value="support">Technical support</option></select></label><label>Subject<input name="subject" required maxlength="100"></label><label>Details<input name="details" required maxlength="2000" placeholder="Vehicle, area and preferred date (no passwords)"></label><button class="btn main" type="submit">Submit request</button></form></div><div class="card"><h2>Your requests</h2>'+requests.map(r=>'<div class="list-row"><div><strong>'+esc(r.subject)+'</strong><p>'+esc(r.kind)+' · '+esc(fmtDate(r.appointment_at))+' · '+esc(r.assignment||'Unassigned')+'</p></div><span class="badge">'+esc(r.state)+'</span></div>').join('')+(requests.length?'':'<p class="muted">No requests submitted.</p>')+'</div></div>');
}
async function accountView(ticket){
 const [me,privacy]=await Promise.all([api('/me'),api('/account/privacy')]);if(ticket!==epoch)return;
 user={...user,...me};
 screen('<div class="stack"><div class="card"><h2>'+esc(user.name)+'</h2><p class="muted">'+esc(user.email)+'</p><h3 style="margin-top:16px">Authenticator security</h3><span class="badge '+(user.mfa_enabled?'good':'warn')+'">'+(user.mfa_enabled?'Two-factor enabled':'Two-factor not enabled')+'</span>'+(user.mfa_enabled?'<form class="form" id="mfa-disable"><label>Password<input name="password" type="password" required autocomplete="current-password"></label><label>Current authenticator code<input name="code" required pattern="[0-9]{6}" inputmode="numeric"></label><button class="btn danger" type="submit">Disable two-factor authentication</button></form>':mfaSecret?'<p class="alert">In your authenticator app, manually add this setup key as a time-based account: <strong>'+esc(mfaSecret)+'</strong>. Keep the key private.</p><form class="form" id="mfa-enable"><label>Authenticator code<input name="code" required pattern="[0-9]{6}" inputmode="numeric"></label><button class="btn main" type="submit">Confirm and enable</button></form>':'<form class="form" id="mfa-setup"><label>Confirm password<input name="password" type="password" required autocomplete="current-password"></label><button class="btn main" type="submit">Set up authenticator</button></form>')+'</div><div class="card"><h2>Mobile security notifications</h2><p class="muted">Available on supported plans after connecting the native push service. Lock-screen messages contain no location details.</p><div class="actions"><button class="btn main" data-action="enable-push" '+(!native?'disabled':'')+'>Enable notifications</button><button class="btn" data-action="disable-push" '+(!native?'disabled':'')+'>Disable notifications</button></div></div><div class="card"><h2>Privacy and data requests</h2><form class="form" id="privacy-form"><label>Request<select name="kind"><option value="export">Personal data export</option><option value="correction">Correct my data</option><option value="erasure">Request account erasure</option></select></label><label>Additional information<input name="detail" maxlength="500"></label><button class="btn main" type="submit">Submit request</button></form>'+privacy.map(p=>'<div class="list-row"><b>'+esc(p.kind)+'</b><span class="badge">'+esc(p.state)+'</span></div>').join('')+'<p class="muted">An administrator reviews requests, including any required financial-record retention.</p></div></div>');
}

const allowedNav=()=>navItems.filter(([k])=>k!=='admin'||user?.role==='admin');
const pageMeta={overview:['Fleet overview','Monitor your vehicles and last received locations.'],history:['Trips','Explore journey history and recorded GPS positions.'],alerts:['Alerts','Review incoming security notifications and tracker events.'],geofences:['Geofences','Manage monitored zones for your vehicles.'],billing:['Billing','Manage subscriptions, checkout and payment history.'],service:['Service','Arrange installation and request technical support.'],account:['Account','Manage your profile, security and privacy requests.'],admin:['Administration','Manage customers, devices, billing and support.']};
function navButton(k,l){return '<button class="nav '+(k===view?'active':'')+'" data-view="'+k+'" '+(k===view?'aria-current="page"':'')+'>'+icon(k)+'<span>'+esc(l)+'</span></button>'}
function nav(){return allowedNav().map(([k,l])=>navButton(k,l)).join('')}
function shell(){
 clearMap();
 const [title,description]=pageMeta[view]||pageMeta.overview;
 const initials=String(user.name||'VT').trim().split(/\s+/).slice(0,2).map(n=>n[0]).join('').toUpperCase();
 const shortNav=allowedNav().filter(([k])=>['overview','history','alerts','billing'].includes(k));
 const moreNav=allowedNav().filter(([k])=>!['overview','history','alerts','billing'].includes(k));
 root.innerHTML=`<div class="layout"><aside class="sidebar">${iconLogo}<div class="workspace-label">WORKSPACE</div><nav aria-label="Main navigation">${nav()}</nav><div class="account"><div class="account-row"><span class="avatar">${esc(initials)}</span><div class="account-info"><strong>${esc(user.name)}</strong><small>${esc(user.role==='admin'?'Administrator':'Customer')}</small></div></div><div class="account-email">${esc(user.email)}</div><button class="sidebar-signout" data-action="logout">${icon('signout')} Sign out</button></div></aside><main class="main"><header class="row heading"><div><div class="breadcrumb">VINK Track <span> / </span> ${user.role==='admin'?'Operations':'My vehicles'}</div><h1>${esc(title)}</h1><p class="muted">${esc(description)}</p></div><div class="header-actions"><span class="badge mode-pill ${mode==='live'?'good':'warn'}"><span class="status-dot"></span>${mode==='live'?'Live payment mode':'Test payment mode'}</span><button class="btn header-logout" data-action="logout">${icon('signout')} Sign out</button></div></header><div id="notice" role="status">${banner?'<div class="alert">'+esc(banner)+'</div>':''}</div><div id="screen"><div class="card empty loading-state"><span class="spinner"></span> Loading…</div></div></main><div id="mobile-more" class="mobile-more" hidden><div class="mobile-more-heading">More options <button class="btn small-btn" data-action="mobile-menu" aria-label="Close menu">Close</button></div>${moreNav.map(([k,l])=>navButton(k,l)).join('')}</div><nav class="tabbar" aria-label="Mobile navigation">${shortNav.map(([k,l])=>navButton(k,l)).join('')}<button class="nav ${moreNav.some(([k])=>k===view)?'active':''}" data-action="mobile-menu" aria-expanded="false" aria-controls="mobile-more">${icon('more')}<span>More</span></button></nav></div>`;
}
function note(message,error=false){const el=document.getElementById('notice');if(el)el.innerHTML=message?'<div class="alert '+(error?'error':'success')+'">'+esc(message)+'</div>':''}
function screen(html){const el=document.getElementById('screen');if(el)el.innerHTML=html}
function selectVehicle(){return vehicles.find(v=>v.id===chosen)||null}
function selectHtml(){return '<label class="form">Vehicle<select id="vehicle-select" class="select"><option value="">Select a vehicle</option>'+vehicles.map(v=>'<option '+(chosen===v.id?'selected':'')+' value="'+esc(v.id)+'">'+esc(v.name+' · '+v.registration)+'</option>').join('')+'</select></label>'}
function badge(s){let cls=s==='Moving'||s==='Stationary'?'good':s==='Awaiting GPS'||s==='Stale location'?'warn':'bad';return '<span class="badge '+cls+'">'+esc(s)+'</span>'}
function metric(label,value,name,tone='neutral',hint=''){return `<div class="card stat kpi"><div class="kpi-top"><span>${esc(label)}</span><div class="kpi-icon ${tone}">${icon(name)}</div></div><strong>${esc(value)}</strong>${hint?'<small>'+esc(hint)+'</small>':''}</div>`}
function overview(){
 const v=selectVehicle(),pos=vehicles.filter(v=>v.position).map(v=>({...v.position,id:v.id,name:v.name,status:v.status}));
 const moving=vehicles.filter(v=>v.status==='Moving').length,stationary=vehicles.filter(v=>v.status==='Stationary').length,other=vehicles.length-moving-stationary;
 const statusText=standalonePreview?'Sample GPS data':gpsStatus==='connected'?'GPS server reachable':gpsStatus==='notConfigured'?'GPS not configured':'GPS unavailable';
 screen(`<div class="stats overview-stats">${metric('Registered vehicles',vehicles.length,'car','neutral','Total in your fleet')}${metric('Moving',moving,'moving','green','Recent reported movement')}${metric('Stationary',stationary,'stop','blue','Recently reported stopped')}${metric('Other status',other,'offline','amber','Offline, stale or awaiting GPS')}</div>
 <div class="grid-main overview-grid"><div class="card map-card"><div class="row panel-header"><div><h2>Vehicle locations</h2><p class="muted">Last reported GPS locations</p></div><span class="badge ${gpsStatus==='connected'?'good':'warn'}"><span class="status-dot"></span>${esc(statusText)}</span></div><div class="map" id="overview-map"></div><div class="map-footer"><div class="map-legend"><span><i class="legend-moving"></i> Moving</span><span><i class="legend-other"></i> Other status</span></div><button class="btn small-btn" data-action="refresh">${icon('refresh')} Refresh</button></div></div>
 <div class="card fleet-card"><div class="row panel-header"><div><h2>Your vehicles</h2><p class="muted">${vehicles.length} registered vehicles</p></div><span class="fleet-count">${vehicles.length}</span></div><div class="search-field">${icon('search')}<input id="search" class="select" placeholder="Search your fleet" aria-label="Search vehicles"></div><div id="vehicle-items" class="vehicle-items">${vehicleRows(vehicles)}</div></div></div>
 ${v?`<div class="card vehicle-summary"><div class="summary-head"><div class="summary-vehicle"><span class="vehicle-icon large">${icon('car')}</span><div><h2>${esc(v.name)} <span class="registration">${esc(v.registration)}</span></h2><p class="muted">${esc(v.model)} · ${esc(v.plan||'No active plan')}</p></div></div>${badge(v.status)}</div><div class="details summary-details"><div><span class="detail-icon">${icon('speed')}</span><div><small>Speed</small><strong>${esc(v.position?.speedKmh!=null?v.position.speedKmh+' km/h':'—')}</strong></div></div><div><span class="detail-icon">${icon('battery')}</span><div><small>Vehicle voltage</small><strong>${esc(v.position?.voltage!=null?v.position.voltage.toFixed(1)+' V':'—')}</strong></div></div><div><span class="detail-icon">${icon('clock')}</span><div><small>Last fix</small><strong>${esc(fmtDate(v.position?.fixTime))}</strong></div></div></div><div class="actions summary-actions"><button class="btn" data-view="history">${icon('history')} Trip history</button><button class="btn" data-view="geofences">${icon('geofences')} Geofences</button><button class="btn main" data-view="billing">${icon('billing')} Manage subscription</button></div></div>`:'<div class="card empty" style="margin-top:16px">No vehicle linked yet. An administrator must verify ownership and register your tracker.</div>'}`);
 mapIn('overview-map',pos);
}
function vehicleRows(list){
 return list.map(v=>`<button class="vehicle-item ${v.id===chosen?'active':''}" data-pick="${esc(v.id)}" aria-pressed="${v.id===chosen}"><span class="vehicle-icon">${icon('car')}</span><span class="vehicle-info"><strong>${esc(v.name)}</strong><small>${esc(v.registration)} · ${esc(v.model)}</small></span>${badge(v.status)}${icon('chevron','vehicle-chevron')}</button>`).join('')||'<div class="empty">No matching vehicles.</div>';
}
function choose(id){chosen=id;if(view==='overview'){overview()}else{refresh()}}
function guard(v){return !v?'<div class="empty">Select a registered vehicle.</div>':!v.entitled?'<div class="alert">An active subscription is required to access live tracking history.</div><button class="btn main" data-view="billing">Manage subscription</button>':''}

async function history(ticket){
 const v=selectVehicle(),max=v?.features?.historyHours||24;if(period>max)period=max;
 screen('<div class="card"><div class="fields toolbar">'+selectHtml()+'<label>History period<select id="history-period" class="select">'+[24,72,168].filter(n=>n<=max).map(n=>'<option value="'+n+'" '+(period===n?'selected':'')+'>'+({24:'Last 24 hours',72:'Last 3 days',168:'Last 7 days'})[n]+'</option>').join('')+'</select></label></div>'+guard(v)+'<div id="history-result"></div></div>');
 if(!v?.entitled)return;
 const d=await api('/vehicles/'+v.id+'/history?hours='+period);if(ticket!==epoch)return;
 historyData=d.positions;tripGroups=segmentTrips(historyData);tripIndex=0;
 document.getElementById('history-result').innerHTML='<div class="row"><h2>Journeys and recorded positions</h2><span class="badge">'+tripGroups.length+' estimated journeys</span></div><label class="form">Select a journey<select class="select" id="trip-select"><option value="-1">All recorded GPS points</option>'+tripGroups.map((t,i)=>'<option value="'+i+'">'+esc(fmtDate(t.start))+' · '+t.distanceKm+' km approx.</option>').join('')+'</select></label><div id="history-map" class="map"></div><div id="trip-playback"></div><p class="muted">Recorded journeys are estimated from GPS movement, gaps and idle duration; the plotted line is not a map-matched route.'+(d.limited?' Result limit reached; narrow the period.':'')+'</p>'+(v.features?.export&&!native?'<button class="btn" data-action="export-trips">Export GPS records (CSV)</button>':'');
 showTrip(-1);
}
function showTrip(index){
 tripIndex=index;playPoints=index<0?historyData:(tripGroups[index]?.points||[]);mapIn('history-map',playPoints,true);
 const el=document.getElementById('trip-playback');if(!el)return;
 if(!playPoints.length){el.innerHTML='';return}
 const item=tripGroups[index];
 el.innerHTML='<div class="details"><div><small>Distance</small><strong>'+esc(item?item.distanceKm+' km approx.':'Select a journey')+'</strong></div><div><small>Recorded points</small><strong>'+playPoints.length+'</strong></div><div><small>Playback location</small><strong id="play-time">—</strong></div></div><div class="actions"><button class="btn main" data-action="play-trip">Play / pause</button><input id="trip-progress" type="range" min="0" max="'+(playPoints.length-1)+'" value="0" aria-label="Trip playback position"></div>';
 updatePlayback(0);
}
function updatePlayback(i){
 const p=playPoints[i];if(!p||!map)return;
 if(!playMarker){playMarker=L.circleMarker([p.lat,p.lon],{radius:9,color:'#10213a',fillColor:'#55dabe',fillOpacity:1,weight:3}).addTo(map)}else playMarker.setLatLng([p.lat,p.lon]);
 const date=document.getElementById('play-time');if(date)date.textContent=fmtDate(p.fixTime);
 const slider=document.getElementById('trip-progress');if(slider)slider.value=String(i);
}
async function alerts(ticket){
 const v=selectVehicle();const inbox=await api('/inbox');if(ticket!==epoch)return;screen('<div class="stack"><div class="card"><h2>Alert inbox</h2>'+inbox.map(a=>'<div class="list-row"><div><strong>'+esc(a.type)+' · '+esc(a.vehicle)+'</strong><p>'+esc(fmtDate(a.event_at))+'</p></div>'+(a.read_at?'<span class="badge">Read</span>':'<button class="btn" data-read-alert="'+esc(a.id)+'">Mark read</button>')+'</div>').join('')+(inbox.length?'':'<div class="empty">No incoming alerts recorded yet.</div>')+'</div><div class="card">'+selectHtml()+'<h2 style="margin-top:20px">Tracker events · Last 24 hours</h2>'+guard(v)+'<div id="events"></div></div></div>');
 if(!v?.entitled)return;const events=await api('/vehicles/'+v.id+'/events');if(ticket!==epoch)return;
 const pretty={geofenceEnter:'Geofence entered',geofenceExit:'Geofence exited',deviceOverspeed:'Overspeed',deviceOffline:'Device offline',deviceOnline:'Device online',alarm:'Device alarm',ignitionOn:'Ignition on',ignitionOff:'Ignition off'};
 document.getElementById('events').innerHTML=events.map(e=>'<div class="list-row"><div><strong>'+esc(pretty[e.type]||e.type)+'</strong><p>'+esc(fmtDate(e.time))+'</p></div><span class="badge">Recorded event</span></div>').join('')||'<div class="empty">No events were returned for this period.</div>';
}
async function fences(ticket){
 const v=selectVehicle();screen('<div class="card">'+selectHtml()+guard(v)+'<div id="fence-result"></div></div>');if(!v?.entitled)return;
 if(!v.features?.geofences){document.getElementById('fence-result').innerHTML='<div class="alert">Geofences are available on Premium and Fleet subscriptions.</div>';return}
 const list=await api('/vehicles/'+v.id+'/geofences');if(ticket!==epoch)return;
 document.getElementById('fence-result').innerHTML='<h2 style="margin-top:18px">Geofence zones</h2>'+list.map(g=>'<div class="list-row"><div><strong>'+esc(g.name)+'</strong><p>'+esc(g.lat)+', '+esc(g.lon)+' · '+esc(g.radius)+' m</p></div><button class="btn danger" data-remove="'+esc(g.id)+'">Remove</button></div>').join('')+'<form class="form" id="fence-form" style="margin-top:20px"><h3>Create a circular geofence</h3><label>Name<input name="name" required maxlength="80" placeholder="Office"></label><div class="fields"><label>Latitude<input name="lat" type="number" step="any" min="-90" max="90" required value="'+esc(v.position?.lat??'')+'"></label><label>Longitude<input name="lon" type="number" step="any" min="-180" max="180" required value="'+esc(v.position?.lon??'')+'"></label></div><label>Radius (metres)<input name="radius" type="number" min="50" max="50000" step="1" value="500" required></label><button class="btn main" type="submit">Create geofence</button></form><p class="muted">Events are generated by the connected tracker server. Mobile push requires configured Firebase credentials and notification permission.</p>';
}

async function billing(ticket){
 const v=selectVehicle(),payments=await api('/payments');if(ticket!==epoch)return;
 let renewal=null,ready=false;
 if(v&&v.lifecycle!=='revoked'){const r=await api('/vehicles/'+v.id+'/renewal');renewal=r.renewal;ready=r.ready}
 if(ticket!==epoch)return;
 screen('<div class="stack"><div class="card"><h2>Vehicle subscription</h2>'+selectHtml()+(v?'<div class="list-row"><div><strong>'+esc(v.plan||'No active plan')+'</strong><p>Service until '+esc(fmtDate(v.subscriptionUntil))+'</p></div>'+badge(v.entitled?'Service available':'Payment required')+'</div>':'')+(renewal?'<div class="list-row"><div><strong>Auto-renewal '+(renewal.enabled?'enabled':'disabled')+'</strong><p>'+esc(renewal.card_label||'Card')+' · '+money(renewal.amount)+' · next '+esc(fmtDate(renewal.next_charge_at))+'</p>'+(renewal.pending_reference?'<p>Charge pending reconciliation: '+esc(renewal.pending_reference)+'</p>':'')+'</div>'+(renewal.enabled&&user.role==='customer'?'<button class="btn danger" data-action="cancel-renewal">Cancel renewal</button>':'')+'</div>':'')+(v&&v.lifecycle!=='revoked'&&user.role==='customer'?'<form class="form" id="pay-form"><label>Purchase 30 days<select name="plan">'+Object.entries(plans).map(([k,p])=>'<option value="'+k+'">'+esc(p.name+' — '+money(p.amount))+'</option>').join('')+'</select></label>'+(ready?'<label><span><input style="width:auto;min-height:0" type="checkbox" name="autoRenew"> I authorize the selected price to be charged every 30 days to this reusable card until I cancel. Leaving this unchecked disables any previous auto-renewal.</span></label>':'<p class="muted">Automatic renewal is not configured. Manual purchase is available.</p>')+'<button type="submit" class="btn main">Prepare secure card checkout</button></form>':'')+(checkout?'<div class="alert success">Checkout prepared. No payment has been confirmed.</div><button class="btn main" data-action="open-payment">'+(standalonePreview?'Open demo checkout':'Open Paystack checkout')+'</button>'+(!native&&!standalonePreview&&/^https:\/\/checkout\.paystack\.com\//.test(checkout.url)?'<p class="muted">If the new tab is blocked, <a href="'+esc(checkout.url)+'" target="_blank" rel="noopener noreferrer">open the secure checkout directly</a>.</p>':''):'')+'<p class="muted" style="margin-top:12px">Your subscription changes only after exact server-side payment verification.</p></div><div class="card"><h2>Payment history</h2>'+payments.map(p=>'<div class="list-row"><div><strong>'+esc(p.vehicle)+' · '+money(p.amount)+'</strong><p>'+esc(p.reference)+' · '+esc(p.mode)+' · '+esc(p.kind)+' · '+esc(fmtDate(p.created_at))+'</p></div><div class="actions"><span class="badge '+(p.status==='paid'?'good':'warn')+'">'+esc(p.status)+'</span>'+(p.status==='pending'&&user.role==='customer'?'<button class="btn" data-verify="'+esc(p.reference)+'">Verify</button>':'')+(p.status==='paid'&&user.role==='customer'?'<button class="btn" data-refund-request="'+esc(p.reference)+'">Request refund</button>':'')+'</div></div>').join('')+(payments.length?'':'<div class="empty">No payment records.</div>')+'</div></div>');
}

async function administration(ticket){
 if(user.role!=='admin'){screen('<div class="alert">Administrator access required.</div>');return}
 const [customers,audit,metrics,inventory,reviews,privacy,services]=await Promise.all([api('/admin/customers'),api('/admin/audit'),api('/admin/metrics'),api('/admin/vehicles'),api('/admin/payment-reviews'),api('/admin/privacy'),api('/admin/service-requests')]);if(ticket!==epoch)return;
 screen('<div class="stats admin-stats">'+metric('Customers',metrics.customers,'account','neutral')+metric('Active vehicles',metrics.active_vehicles,'car','green')+metric('Gross receipts · last 30 days',money(Number(metrics.gross_30_day_cents)),'billing','green')+metric('Subscribed vehicles',metrics.subscribed_vehicles,'shield','blue')+metric('Revoked vehicles',metrics.revoked_vehicles,'offline','amber')+metric('Open payment cases',metrics.open_reviews,'alerts','amber')+'</div><div class="admin-shortcuts"><button class="btn small-btn" data-scroll="admin-assign">'+icon('car')+' Assign device</button><button class="btn small-btn" data-scroll="admin-inventory">'+icon('overview')+' Device inventory</button><button class="btn small-btn" data-scroll="admin-payments">'+icon('billing')+' Payments</button><button class="btn small-btn" data-scroll="admin-support">'+icon('service')+' Service queue</button></div><div class="stack admin-stack"><div class="card" id="admin-assign"><h2>Assign an authorized GPS device</h2><p class="muted">Verify vehicle ownership and inspect the tracker IMEI before registration.</p><form id="register-device-form" class="form"><label>Customer<select name="ownerId" required><option value="">Select verified customer</option>'+customers.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name+' · '+c.email)+'</option>').join('')+'</select></label><div class="fields"><label>Vehicle name<input name="name" required placeholder="Toyota Hilux"></label><label>Registration<input name="registration" required></label><label>Tracker model<select name="model"><option>FMC880</option><option>FMT100</option><option>FMB920</option><option>Other Teltonika</option></select></label><label>IMEI<input name="imei" inputmode="numeric" pattern="[0-9]{15}" maxlength="15" required></label></div><label>Authorization evidence reference<input name="authorizationNote" required maxlength="500" placeholder="Installation order or consent record reference"></label><label><span><input type="checkbox" required style="width:auto;min-height:0"> Vehicle ownership and authorization verified.</span></label><button class="btn main" type="submit">Register and assign GPS device</button></form></div><div class="card" id="admin-inventory"><h2>Device inventory</h2>'+inventory.map(v=>'<div class="list-row"><div><strong>'+esc(v.name)+' · '+esc(v.registration)+'</strong><p>'+esc(v.model)+' · '+esc(v.imei)+' · '+esc(v.email)+'</p><p>Verified record: '+esc(v.authorization_note||'Not recorded before upgrade')+'</p></div><div class="actions"><span class="badge">'+esc(v.lifecycle)+'</span>'+(v.lifecycle==='active'?'<button class="btn danger" data-revoke="'+esc(v.id)+'">Revoke</button>':'')+'</div></div>').join('')+'</div><div class="card" id="admin-payments"><div class="row"><h2>Payments and disputes</h2>'+(!native?'<button class="btn" data-action="finance-export">Export finance CSV</button>':'')+'</div><p class="muted">Gross verified receipts are not net revenue; refunds, disputes, taxes and settlement fees require reconciliation.</p>'+reviews.map(r=>'<div class="list-row"><div><strong>'+esc(r.kind)+' · '+money(r.amount)+'</strong><p>'+esc(r.reference)+' · '+esc(r.state)+' · '+esc(r.reason)+'</p><p>'+esc(r.provider_ref||'')+'</p></div><div class="actions">'+(r.state==='open'&&r.kind==='refund'?'<button class="btn danger" data-approve-refund="'+esc(r.id)+'">Submit full refund</button><button class="btn" data-reject-refund="'+esc(r.id)+'">Reject</button>':'<span class="badge">'+esc(r.state)+'</span>'+(r.provider_id&&r.state!=='processed'?'<button class="btn" data-verify-refund="'+esc(r.id)+'">Verify provider refund</button>':''))+'</div></div>').join('')+(reviews.length?'':'<div class="empty">No payment cases.</div>')+'</div><div class="card" id="admin-support"><h2>Installation and support queue</h2>'+services.map(q=>'<div class="list-row"><div><strong>'+esc(q.subject)+' · '+esc(q.email)+'</strong><p>'+esc(q.kind)+' · '+esc(q.state)+' · '+esc(q.details)+'</p><p>'+esc(fmtDate(q.appointment_at))+' · '+esc(q.assignment||'Unassigned')+'</p></div><button class="btn" data-service-update="'+esc(q.id)+'">Update</button></div>').join('')+(services.length?'':'<div class="empty">No service requests.</div>')+'</div><div class="card"><h2>Privacy request queue</h2>'+privacy.map(q=>'<div class="list-row"><div><strong>'+esc(q.kind)+' · '+esc(q.email)+'</strong><p>'+esc(q.detail)+'</p></div>'+(q.state==='open'?'<button class="btn" data-privacy-resolve="'+esc(q.id)+'">Mark reviewed</button>':'<span class="badge">'+esc(q.state)+'</span>')+'</div>').join('')+(privacy.length?'':'<div class="empty">No requests.</div>')+'</div><div class="card"><h2>Customer directory</h2>'+customers.map(c=>'<div class="list-row"><div><strong>'+esc(c.name)+'</strong><p>'+esc(c.email)+'</p></div><span class="badge">'+esc(c.vehicles)+' vehicles</span></div>').join('')+(customers.length?'':'<div class="empty">No verified customers have registered.</div>')+'</div><div class="card"><h2>Recent administrator and payment audit events</h2>'+audit.map(a=>'<div class="list-row"><div><strong>'+esc(a.action)+'</strong><p>'+esc(a.email||'System')+' · '+esc(a.target)+'</p></div><small>'+esc(fmtDate(a.created_at))+'</small></div>').join('')+(audit.length?'':'<div class="empty">No audit events yet.</div>')+'</div></div>');
}
async function refresh(){
 if(!user)return;const ticket=++epoch;
 shell();
 try{
  const [health,result]=await Promise.all([api('/health'),api('/vehicles')]);if(ticket!==epoch)return;
  healthState=health;mode=health.mode;vehicles=result.vehicles;gpsStatus=result.gpsStatus;
  if(!vehicles.some(v=>v.id===chosen))chosen=vehicles[0]?.id||'';
  shell();
  if(view==='overview')overview();
  else if(view==='history')await history(ticket);
  else if(view==='alerts')await alerts(ticket);
  else if(view==='geofences')await fences(ticket);
  else if(view==='billing')await billing(ticket);
  else if(view==='service')await serviceView(ticket);
  else if(view==='account')await accountView(ticket);
  else if(view==='admin')await administration(ticket);
 }catch(e){if(ticket===epoch&&user){screen('<div class="card"><div class="alert error">'+esc(e.message)+'</div><button class="btn" data-action="refresh">Try again</button></div>')}}
}
function navigate(next){if(next==='admin'&&user?.role!=='admin')return;view=next;banner='';checkout=null;refresh()}
root.addEventListener('click',async e=>{
 const b=e.target.closest('button');if(!b||b.disabled)return;
 if(b.dataset.public){if(['pricing','features'].includes(b.dataset.public)){document.getElementById(b.dataset.public)?.scrollIntoView({behavior:'smooth'});return}view=b.dataset.public;renderPublic();return}
 if(b.dataset.scroll){document.getElementById(b.dataset.scroll)?.scrollIntoView({behavior:'smooth',block:'start'});return}
 if(b.dataset.action==='mobile-menu'){
  const menu=document.getElementById('mobile-more');if(menu){menu.hidden=!menu.hidden;document.querySelector('.tabbar [data-action="mobile-menu"]')?.setAttribute('aria-expanded',String(!menu.hidden))}return
 }
 if(b.dataset.view){navigate(b.dataset.view);return}
 if(b.dataset.pick){choose(b.dataset.pick);return}
 if(b.dataset.action==='refresh'){refresh();return}
 if(b.dataset.action==='logout'){
  stopStream();try{if(native)await disablePush()}catch{}try{await api('/logout',{method:'POST'})}catch{}token='';user=null;view='login';checkout=null;mfaSecret='';renderPublic();return
 }

 if(b.dataset.action==='play-trip'){
  if(playTimer){clearInterval(playTimer);playTimer=null;return}
  const slider=document.getElementById('trip-progress');if(!slider||!playPoints.length)return;
  let i=Number(slider.value);if(i>=playPoints.length-1)i=0;
  playTimer=setInterval(()=>{updatePlayback(i++);if(i>=playPoints.length){clearInterval(playTimer);playTimer=null}},400);return
 }
 if(b.dataset.action==='export-trips'){saveLocal('vink-track-history.csv',csvForPositions(historyData));return}
 if(b.dataset.action==='enable-push'){try{await enablePush();note('Mobile notification registration completed.')}catch(err){note(err.message,true)}return}
 if(b.dataset.action==='disable-push'){try{await disablePush();note('Mobile notifications disabled.')}catch(err){note(err.message,true)}return}
 if(b.dataset.action==='finance-export'){try{const r=await api('/admin/finance-export');saveLocal('vink-track-payments.csv',r.csv);if(r.limited)note('Export limited to the most recent 10,000 payment records.')}catch(err){note(err.message,true)}return}
 if(b.dataset.action==='cancel-renewal'&&confirm('Cancel future automatic charges? A charge already submitted may still complete.')){try{const r=await api('/vehicles/'+chosen+'/renewal/cancel',{method:'POST'});await refresh();note(r.message)}catch(err){note(err.message,true)}return}
 if(b.dataset.readAlert){try{await api('/inbox/'+b.dataset.readAlert+'/read',{method:'POST'});await refresh()}catch(err){note(err.message,true)}return}
 if(b.dataset.refundRequest){const reason=prompt('Briefly explain why a refund is requested.');if(reason?.trim())try{await api('/payments/'+encodeURIComponent(b.dataset.refundRequest)+'/refund-request',{method:'POST',body:{reason}});note('Refund request recorded for administrator review.')}catch(err){note(err.message,true)}return}
 if(b.dataset.approveRefund&&confirm('Submit this full refund to Paystack? This action may return real money when live mode is enabled.')){try{const r=await api('/admin/payment-reviews/'+b.dataset.approveRefund+'/refund',{method:'POST',body:{confirm:'REFUND'}});await refresh();note(r.message)}catch(err){note(err.message,true)}return}
 if(b.dataset.rejectRefund&&confirm('Reject this customer refund request?')){try{await api('/admin/payment-reviews/'+b.dataset.rejectRefund+'/reject',{method:'POST'});await refresh();note('Request rejected.')}catch(err){note(err.message,true)}return}
 if(b.dataset.revoke&&confirm('Revoke this vehicle, stop future renewals and disable customer tracking access?')){try{const r=await api('/admin/vehicles/'+b.dataset.revoke+'/revoke',{method:'POST',body:{confirm:'REVOKE'}});await refresh();note(r.upstreamDisabled?'Vehicle revoked and upstream disable request accepted.':'Vehicle revoked locally. Review the upstream tracker and stop its data transmission.')}catch(err){note(err.message,true)}return}
 if(b.dataset.verifyRefund){try{const r=await api('/admin/payment-reviews/'+b.dataset.verifyRefund+'/verify-refund',{method:'POST'});await refresh();note('Refund provider status: '+r.status)}catch(err){note(err.message,true)}return}
 if(b.dataset.serviceUpdate){const state=prompt('State: requested, scheduled, in-progress, resolved or cancelled');if(!state)return;const assignment=prompt('Installer or support agent name (optional)')||'';const appointment=state==='scheduled'?prompt('Appointment date and time in ISO format, e.g. 2027-03-01T09:00:00+02:00'):null;try{await api('/admin/service-requests/'+b.dataset.serviceUpdate+'/update',{method:'POST',body:{state,assignment,appointment}});await refresh();note('Service request updated.')}catch(err){note(err.message,true)}return}
 if(b.dataset.privacyResolve&&confirm('Confirm that you have reviewed and handled this request, including any required export, correction or deletion?')){try{await api('/admin/privacy/'+b.dataset.privacyResolve+'/resolve',{method:'POST',body:{state:'resolved',confirm:'REVIEWED'}});await refresh();note('Privacy request marked reviewed.')}catch(err){note(err.message,true)}return}
 if(b.dataset.action==='open-payment'&&checkout){
  if(standalonePreview){note('Demo checkout: no payment or card details are collected. Select Verify to simulate a successful payment.');return}
  try{const u=new URL(checkout.url);if(u.protocol!=='https:'||u.hostname!=='checkout.paystack.com'||u.username||u.password||u.port)throw Error('Unrecognized secure checkout address.');
   if(androidPilot)window.location.assign(u.href);else if(native)await Browser.open({url:u.href});else window.open(u.href,'_blank','noopener,noreferrer');
   note('After paying, return here and verify your payment. If the browser blocked the new tab, use the secure checkout link below.');
  }catch(err){note('Checkout could not open: '+err.message+' Use the official VINK Track website in your browser or try again.',true)}return
 }
 if(b.dataset.verify&&!busy){
  busy=true;b.disabled=true;
  try{const r=await api('/payments/verify',{method:'POST',body:{reference:b.dataset.verify}});await refresh();note(r.status==='paid'?'Payment verified. Your service period has been updated.':'Payment is not confirmed yet.')}catch(err){note(err.message,true)}finally{busy=false;b.disabled=false}return
 }
 if(b.dataset.remove&&!busy&&confirm('Remove this geofence from your vehicle?')){
  busy=true;b.disabled=true;
  try{await api('/vehicles/'+chosen+'/geofences/'+b.dataset.remove,{method:'DELETE'});await refresh();note('Geofence removed.')}catch(err){note(err.message,true)}finally{busy=false;b.disabled=false}
 }
});
root.addEventListener('input',e=>{
 if(e.target.id==='trip-progress')updatePlayback(Number(e.target.value));
 if(e.target.id==='search'){const q=e.target.value.toLowerCase();document.getElementById('vehicle-items').innerHTML=vehicleRows(vehicles.filter(v=>(v.name+' '+v.registration+' '+v.model).toLowerCase().includes(q)))}
});
root.addEventListener('change',e=>{
 if(e.target.id==='vehicle-select'){chosen=e.target.value;checkout=null;refresh()}
 if(e.target.id==='history-period'){period=Number(e.target.value);refresh()}
 if(e.target.id==='trip-select')showTrip(Number(e.target.value));
});
root.addEventListener('submit',async e=>{
 e.preventDefault();if(busy)return;busy=true;const form=e.target,b=form.querySelector('button[type=submit]');if(b)b.disabled=true;
 const data=Object.fromEntries(new FormData(form));
 try{
  if(form.id==='server-form'){
   const candidate=serverOrigin(data.server);if(!candidate)throw Error('Enter an HTTPS origin without a path, credentials or query.');
   base=candidate;try{const status=await api('/health');if(status?.status!=='ok'||!['test','live'].includes(status.mode))throw Error('Unexpected server response')}catch(err){base='';throw Error('Cannot reach the VINK Track server: '+err.message)}
   localStorage.setItem('vink-api-origin',base);view='login';renderPublic();
  }
  else if(form.id==='auth-form'){const r=await api(view==='register'?'/register':'/login',{method:'POST',body:data});if(r.verificationRequired){view='verification-sent';renderPublic(r.message)}else{token=r.token;user=r.user;view='overview';chosen='';await refresh();startStream();if(native&&localStorage.getItem('vink-push-opt-in')==='yes')enablePush().catch(()=>{})}}
  else if(form.id==='recovery-form'){const action=view;const r=await api('/account/'+action,{method:'POST',body:{...data,token:recoveryToken}});recoveryToken='';if(action==='verify'||action==='reset')view='login';renderPublic(r.message)}
  else if(form.id==='mfa-setup'){const r=await api('/account/mfa/setup',{method:'POST',body:data});mfaSecret=r.secret;await refresh();note('Enter the setup key in your authenticator, then confirm a code.')}
  else if(form.id==='mfa-enable'){await api('/account/mfa/enable',{method:'POST',body:data});mfaSecret='';await refresh();note('Two-factor authentication enabled.')}
  else if(form.id==='mfa-disable'){await api('/account/mfa/disable',{method:'POST',body:data});await refresh();note('Two-factor authentication disabled.')}
  else if(form.id==='service-form'){await api('/service-requests',{method:'POST',body:data});await refresh();note('Service request submitted for confirmation.')}
  else if(form.id==='privacy-form'){await api('/account/privacy',{method:'POST',body:data});await refresh();note('Request recorded for administrator review.')}
  else if(form.id==='register-device-form'){await api('/admin/vehicles',{method:'POST',body:data});await refresh();note('GPS device registered; awaiting its real signal.')}
  else if(form.id==='fence-form'){await api('/vehicles/'+chosen+'/geofences',{method:'POST',body:{name:data.name,lat:Number(data.lat),lon:Number(data.lon),radius:Number(data.radius)}});await refresh();note('Geofence created and assigned.')}
  else if(form.id==='pay-form'){checkout=await api('/vehicles/'+chosen+'/checkout',{method:'POST',body:{plan:data.plan,autoRenew:data.autoRenew==='on'}});await refresh();note('Open the secure Paystack checkout to complete payment.')}
 }catch(err){if(!user)renderPublic(err.message);else note(err.message,true)}finally{busy=false;if(b)b.disabled=false}
});
setInterval(()=>{if(user&&view==='overview'&&!busy&&document.visibilityState==='visible'&&!document.getElementById('search')?.value&&document.activeElement?.id!=='search')refresh()},30000);
if(native&&!androidPilot)Browser.addListener('browserFinished',()=>{if(user&&view==='billing')refresh()}).catch(()=>{});
if(native&&!androidPilot)FirebaseMessaging.addListener('tokenReceived',event=>{if(user&&localStorage.getItem('vink-push-opt-in')==='yes'){pushToken=event.token;api('/push/register',{method:'POST',body:{token:pushToken,platform:Capacitor.getPlatform()}}).catch(()=>{})}}).catch(()=>{});
view=native?(base?'login':'server'):'landing';
const linkParams=new URLSearchParams(location.search);
if(linkParams.has('verify')){view='verify';recoveryToken=linkParams.get('verify');window.history.replaceState(null,'',location.pathname)}
else if(linkParams.has('reset')){view='reset';recoveryToken=linkParams.get('reset');window.history.replaceState(null,'',location.pathname)}
renderPublic();

// Enabled ONLY in the separately built, isolated standalone preview bundle.
if(standalonePreview){
 // A restrictive attachment viewer can suppress native form submission even when
 // the handler would prevent navigation. Simulate only the demo's local submit.
 function submitDemo(form,submitter){
  if(!form.reportValidity())return;
  form.dispatchEvent(new SubmitEvent('submit',{bubbles:true,cancelable:true,submitter}));
 }
 root.addEventListener('click',event=>{
  const button=event.target.closest('button[type="submit"]');
  if(!button?.form||button.disabled)return;
  event.preventDefault();submitDemo(button.form,button);
 },true);
 root.addEventListener('keydown',event=>{
  if(event.key!=='Enter'||!event.target.matches('input:not([type="button"]):not([type="submit"])'))return;
  const form=event.target.form,button=form?.querySelector('button[type="submit"]:not([disabled])');
  if(!button)return;
  event.preventDefault();submitDemo(form,button);
 },true);
 let switchSequence=0;
 window.addEventListener('vink-preview-mode',async(event)=>{
  const target=event.detail;if(!['website','customer','admin','mobile'].includes(target))return;
  const sequence=++switchSequence;
  stopStream();token='';user=null;view='landing';vehicles=[];chosen='';checkout=null;banner='';mfaSecret='';busy=false;renderPublic();
  if(target==='website')return;
  try{
   const result=await api('/login',{method:'POST',body:{email:'demo@example.invalid',password:'demo-only'}});
   if(sequence!==switchSequence)return;
   token=result.token;user=result.user;view=target==='admin'?'admin':'overview';await refresh();
  }catch(e){if(sequence===switchSequence)renderPublic(e.message)}
 });
 window.dispatchEvent(new Event('vink-preview-ready'));
}
