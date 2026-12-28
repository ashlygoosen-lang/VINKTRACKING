import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHmac,randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';
import {SMTPServer} from 'smtp-server';
import {chromium} from 'playwright-core';
import bundledChromium from '@sparticuz/chromium';
import {WebSocketServer} from 'ws';
import {totpAt} from '../server/crypto.mjs';
import {verifyDeployment} from '../scripts/verify-deployment.mjs';
const cwd=fileURLToPath(new URL('..',import.meta.url));
const dir=await mkdtemp(join(tmpdir(),'vink-qa-'));
const dbPassword=randomBytes(18).toString('hex');
const pg=new EmbeddedPostgres({databaseDir:join(dir,'db'),user:'postgres',password:dbPassword,port:54349,persistent:false,postgresFlags:['-c','unix_socket_directories='],autoRehydrateSymlinks:true,onLog:message=>{if(process.env.QA_VERBOSE)console.error('PG',message)},onError:console.error});
const mail=[],devices=[],positions=[],payments=new Map(),refunds=new Map();let zones=100,server,ws,admin,owner,other,browser,pgStarted=false;
const mockKey='sk_test_local_mock_only';
const logs=[];let count=0;
function check(name,fn){return Promise.resolve().then(fn).then(()=>{count++;console.log('PASS '+name)})}
const smtp=new SMTPServer({authOptional:true,disabledCommands:['STARTTLS','AUTH'],onData(stream,session,callback){let msg='';stream.on('data',c=>msg+=c);stream.on('end',()=>{mail.push({to:session.envelope.rcptTo[0].address,msg:msg.replace(/=\r?\n/g,'')});callback()})}});
const http=createServer(async(req,res)=>{
 const u=new URL(req.url,'http://localhost'),parts=[];for await(const c of req)parts.push(c);const body=parts.length?JSON.parse(Buffer.concat(parts)):null;
 const reply=(data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data))};
 if(u.pathname==='/api/session'){res.setHeader('Set-Cookie','JSESSIONID=localtest; Path=/');return reply({id:1})}
 if(u.pathname==='/api/devices'&&req.method==='GET')return reply(devices);
 if(u.pathname==='/api/devices'&&req.method==='POST'){const d={...body,id:devices.length+1,status:'online'};devices.push(d);return reply(d)}
 if(u.pathname.startsWith('/api/devices/')){const d=devices.find(d=>d.id===Number(u.pathname.split('/').at(-1)));if(req.method==='PUT')Object.assign(d,body);return reply(d)}
 if(u.pathname==='/api/positions')return reply(positions);
 if(u.pathname==='/api/reports/events')return reply([{id:10,deviceId:1,type:'geofenceEnter',eventTime:new Date().toISOString()}]);
 if(u.pathname==='/api/geofences'&&req.method==='POST')return reply({...body,id:++zones});
 if(u.pathname.startsWith('/api/geofences/')||u.pathname==='/api/permissions'){res.writeHead(204);return res.end()}
 if(u.pathname==='/transaction/initialize'){payments.set(body.reference,{...body,status:'success',domain:'test',id:payments.size+1,customer:{email:body.email},authorization:{reusable:true,authorization_code:'AUTH_MOCK',card_type:'visa',last4:'1234'}});return reply({status:true,data:{authorization_url:'https://checkout.paystack.com/local-mock'}})}
 if(u.pathname==='/refund'&&req.method==='POST'){const tx=payments.get(body.transaction);const refund={id:refunds.size+1,transaction:{id:tx.id},status:'processed',domain:'test',currency:'ZAR',amount:body.amount};refunds.set(String(refund.id),refund);return reply({status:true,data:refund})}
 if(u.pathname.startsWith('/refund/'))return reply({status:true,data:refunds.get(u.pathname.split('/').at(-1))});
 if(u.pathname.startsWith('/transaction/verify/'))return reply({status:true,data:payments.get(u.pathname.split('/').at(-1))});
 return reply({error:'Unknown mock route'},404);
});
let qaClient=1;
const apiRoot='http://127.0.0.1:18080';
async function api(path,token='',body,expected=200,method=body===undefined?'GET':'POST'){
 const r=await fetch(apiRoot+'/api'+path,{method,headers:{'X-Forwarded-For':'192.0.2.'+(qaClient||1),...(token?{Authorization:'Bearer '+token}:{}),...(body!==undefined?{'Content-Type':'application/json'}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
 const txt=await r.text();assert.equal(r.status,expected,path+' '+txt);return txt?JSON.parse(txt):null;
}
const passwd='LocalQA-only-Password-2027';
async function register(email){await api('/register','',{email,name:'QA '+email,password:passwd},201);const m=mail.findLast(m=>m.to===email);assert(m);const link=m.msg.match(/[?&]verify=([A-Za-z0-9_-]{43})/);assert(link,m.msg);await api('/account/verify','',{token:link[1]});return api('/login','',{email,password:passwd})}
async function eventually(fn){for(let i=0;i<50;i++){try{return await fn()}catch{await new Promise(r=>setTimeout(r,200))}}throw Error('Timed out waiting for condition')}
try{
 await pg.initialise();await pg.start();pgStarted=true;await pg.createDatabase('vinkqa');
 await new Promise((r,j)=>smtp.listen(18125,'127.0.0.1',e=>e?j(e):r()));
 http.listen(0,'127.0.0.1');await once(http,'listening');const origin='http://127.0.0.1:'+http.address().port;
 ws=new WebSocketServer({server:http,path:'/api/socket'});
 const env={...process.env,NODE_ENV:'test',DATABASE_URL:'postgresql://postgres:'+dbPassword+'@127.0.0.1:54349/vinkqa',ADMIN_EMAIL:'admin@qa.invalid',ADMIN_PASSWORD:passwd,PUBLIC_URL:apiRoot,HOST:'127.0.0.1',PORT:'18080',TRUST_PROXY:'1',EMAIL_TRANSPORT:'smtp',SMTP_URL:'smtp://127.0.0.1:18125',EMAIL_FROM:'qa@qa.invalid',TRACCAR_URL:origin,TRACCAR_TOKEN:'mock',PAYSTACK_MODE:'test',PAYSTACK_SECRET_KEY:mockKey,PAYSTACK_TEST_API_BASE:origin,DATA_ENCRYPTION_KEY:randomBytes(32).toString('hex'),RENEWAL_WORKER_ENABLED:'true',PUSH_ENABLED:'false',PAYSTACK_ENABLE_REFUNDS:'true',PAYSTACK_WEBHOOK_SECRETS:''};
 // Local password is created above; obtain from dedicated variable.
 env.DATABASE_URL='postgresql://postgres:'+dbPassword+'@127.0.0.1:54349/vinkqa';
 await check('PostgreSQL fresh, concurrent and repeat migrations',async()=>{
  const runMigration=()=>new Promise((ok,fail)=>{
   const child=spawn(process.execPath,['server/migrate.mjs'],{cwd,env});
   let stderr='';child.stderr.on('data',c=>stderr+=c);
   child.on('error',fail);child.on('exit',code=>code===0?ok():fail(Error('Migration failed: '+stderr)));
  });
  await Promise.all([runMigration(),runMigration()]);
  await runMigration();
 });
 server=spawn(process.execPath,['server/index.mjs'],{cwd,env});server.stdout.on('data',c=>logs.push(String(c)));server.stderr.on('data',c=>logs.push(String(c)));
 await check('Server health and live-stream mock connection',()=>eventually(async()=>{const h=await api('/health');assert.equal(h.status,'ok');assert(h.liveStream)}));
 await check('Deployment verifier checks website, database, plans, security and integration status',async()=>{
  const report=await verifyDeployment(apiRoot,{allowLocal:true,requireGps:true,requirePayments:true,requireEmail:true});
  assert.equal(report.mode,'test');assert.equal(report.authorization,'ok');
  await assert.rejects(()=>verifyDeployment(apiRoot,{allowLocal:true,requireLive:true}),/Live payments not configured/);
  await assert.rejects(()=>verifyDeployment(apiRoot),/HTTPS/);
 });
 await check('Production website protects authenticated screens against arbitrary framing',async()=>{
  const page=await fetch(apiRoot+'/');assert.equal(page.status,200);
  const csp=page.headers.get('content-security-policy');
  assert(csp.includes("frame-ancestors 'self'"));assert.equal(page.headers.get('x-frame-options'),'SAMEORIGIN');
  const markup=await page.text();assert(!markup.includes('preview-only'));
  const asset=markup.match(/src="(\.\/assets\/[^"]+\.js)"/)?.[1];assert(asset);
  const bundle=await(await fetch(new URL(asset,apiRoot+'/'))).text();
  assert(!bundle.includes('vink-preview-mode'));assert(!bundle.includes('DEMO-ONLY'));
 });
 await check('Mobile CORS allows configured native origins and rejects unrelated websites',async()=>{
  for(const origin of ['https://localhost','capacitor://localhost','https://other.invalid']){
   const response=await fetch(apiRoot+'/api/health',{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'GET','Access-Control-Request-Headers':'authorization'}});
   assert.equal(response.headers.get('access-control-allow-origin'),origin==='https://other.invalid'?null:origin);
  }
 });
 await check('Registration, SMTP verification, customer and admin login',async()=>{owner=await register('owner@qa.invalid');other=await register('other@qa.invalid');admin=await api('/login','',{email:env.ADMIN_EMAIL,password:passwd});assert.equal(owner.user.role,'customer');assert.equal(admin.user.role,'admin')});
 await check('Unauthenticated and non-admin authorization',async()=>{await api('/vehicles','',undefined,401);await api('/admin/customers',owner.token,undefined,403)});
 let v,checkout,until;
 await check('Admin registers tracker to verified owner; duplicate rejected',async()=>{const data={ownerId:owner.user.id,imei:'490154203237518',name:'QA Delivery Van',registration:'QA123',model:'FMC880',authorizationNote:'Mock owner permission'};v=await api('/admin/vehicles',admin.token,data,201);await api('/admin/vehicles',admin.token,data,409)});
 await check('Tenant isolation and subscription authorization',async()=>{assert.equal((await api('/vehicles',other.token)).vehicles.length,0);await api('/vehicles/'+v.id+'/history',other.token,undefined,404);await api('/vehicles/'+v.id+'/history',owner.token,undefined,402)});
 await check('Checkout price verified; wrong amount rejected; valid payment idempotent',async()=>{checkout=await api('/vehicles/'+v.id+'/checkout',owner.token,{plan:'premium',autoRenew:true});assert.equal(payments.get(checkout.reference).amount,14900);await api('/payments/verify',other.token,{reference:checkout.reference},404);const tx=payments.get(checkout.reference);tx.amount=1;await api('/payments/verify',owner.token,{reference:checkout.reference},422);tx.amount=14900;assert.equal((await api('/payments/verify',owner.token,{reference:checkout.reference})).status,'paid');until=(await api('/vehicles',owner.token)).vehicles[0].subscriptionUntil;await api('/payments/verify',owner.token,{reference:checkout.reference});assert.equal((await api('/vehicles',owner.token)).vehicles[0].subscriptionUntil,until)});
 await check('Signed payment webhook and invalid signature rejection',async()=>{const raw=JSON.stringify({event:'charge.success',data:{reference:checkout.reference}});const send=sig=>fetch(apiRoot+'/api/paystack/webhook',{method:'POST',headers:{'Content-Type':'application/json','x-paystack-signature':sig},body:raw});assert.equal((await send('0'.repeat(128))).status,401);assert.equal((await send(createHmac('sha512',mockKey).update(raw).digest('hex'))).status,200)});
 await check('Live GPS through mock WebSocket and REST; history isolation',async()=>{const p={id:1,deviceId:1,valid:true,latitude:-33.925,longitude:18.425,speed:20,fixTime:new Date().toISOString(),serverTime:new Date().toISOString(),attributes:{ignition:true}};positions.push(p,{...p,id:2,deviceId:99});for(const c of ws.clients)c.send(JSON.stringify({positions:[p],events:[{id:12,deviceId:1,type:'alarm',eventTime:p.fixTime}]}));await eventually(async()=>{assert.equal((await api('/vehicles',owner.token)).vehicles[0].position?.lat,p.latitude);const history=await api('/vehicles/'+v.id+'/history',owner.token);assert.equal(history.positions.length,1);assert.equal((await api('/inbox',owner.token)).length,1)});assert.equal((await api('/inbox',other.token)).length,0);await api('/vehicles/'+v.id+'/events',owner.token)});
 await check('Geofence create, list, delete and access control',async()=>{const path='/vehicles/'+v.id+'/geofences';const z=await api(path,owner.token,{name:'Depot',lat:-33.925,lon:18.425,radius:250},201);assert.equal((await api(path,owner.token)).length,1);await api(path+'/'+z.id,other.token,undefined,404,'DELETE');await api(path+'/'+z.id,owner.token,undefined,200,'DELETE');assert.equal((await api(path,owner.token)).length,0)});
 await check('Renewal consent and cancellation',async()=>{const path='/vehicles/'+v.id+'/renewal';const r=await api(path,owner.token);assert.equal(r.renewal.enabled,true);await api(path+'/cancel',owner.token,{});assert.equal((await api(path,owner.token)).renewal.enabled,false)});
 await check('Admin metrics, installation, finance and privacy',async()=>{const s=await api('/service-requests',owner.token,{kind:'installation',subject:'Install tracker',details:'Authorized test installation'},201);await api('/admin/service-requests/'+s.id+'/update',admin.token,{state:'scheduled',appointment:new Date(Date.now()+86400000).toISOString(),assignment:'QA installer'});assert.equal((await api('/service-requests',owner.token))[0].state,'scheduled');await api('/account/privacy',owner.token,{kind:'export',detail:'Test'} ,201);assert((await api('/admin/privacy',admin.token)).length);assert.equal((await api('/admin/metrics',admin.token)).subscribed_vehicles,1);assert((await api('/admin/finance-export',admin.token)).csv.includes(checkout.reference))});
 await check('Refund request and review rejection without issuing money',async()=>{const r=await api('/payments/'+checkout.reference+'/refund-request',owner.token,{reason:'QA review only'},201);const list=await api('/admin/payment-reviews',admin.token);const review=list.find(x=>x.reference===checkout.reference);assert(review);await api('/admin/payment-reviews/'+review.id+'/reject',admin.token,{});});
 await check('Desktop admin and mobile-width customer UI via Chromium',async()=>{browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||await bundledChromium.executablePath(),args:[...bundledChromium.args,'--no-sandbox']});const page=await browser.newPage({viewport:{width:1440,height:1000}});const errs=[];page.on('pageerror',e=>errs.push(e.message));await page.route('https://**.tile.openstreetmap.org/**',r=>r.abort());await page.goto(apiRoot);await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.locator('[name=email]').fill(env.ADMIN_EMAIL);await page.locator('[name=password]').fill(passwd);await page.locator('#auth-form button[type=submit]').click();await page.locator('[data-view=admin]').first().click();await page.locator('#register-device-form').waitFor();await page.getByText('QA Delivery Van',{exact:false}).first().waitFor();assert.deepEqual(errs,[]);await page.close();const m=await browser.newPage({viewport:{width:390,height:844},isMobile:true,deviceScaleFactor:2,hasTouch:true});m.on('pageerror',e=>errs.push(e.message));await m.route('https://**.tile.openstreetmap.org/**',r=>r.abort());await m.goto(apiRoot);await m.getByRole('button',{name:'Sign in',exact:true}).click();await m.locator('[name=email]').fill(owner.user.email);await m.locator('[name=password]').fill(passwd);await m.locator('#auth-form button[type=submit]').click();await m.getByText('QA Delivery Van',{exact:false}).first().waitFor();assert(await m.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+2));assert.deepEqual(errs,[]);await m.close()});
 await check('Provider-confirmed full refund in isolated mock; duplicate verify safe',async()=>{const pay=await api('/vehicles/'+v.id+'/checkout',owner.token,{plan:'premium'});await api('/payments/verify',owner.token,{reference:pay.reference});const r=await api('/payments/'+pay.reference+'/refund-request',owner.token,{reason:'Second mock payment'},201);await api('/admin/payment-reviews/'+r.id+'/refund',admin.token,{confirm:'REFUND'});assert.equal((await api('/admin/payment-reviews/'+r.id+'/verify-refund',admin.token,{})).status,'processed');await api('/admin/payment-reviews/'+r.id+'/verify-refund',admin.token,{});assert.equal((await api('/payments',owner.token)).find(x=>x.reference===pay.reference).status,'refunded')});
 await check('Password reset via SMTP; existing sessions invalidated',async()=>{qaClient=2;await api('/account/forgot','',{email:other.user.email});const msg=mail.findLast(m=>m.to===other.user.email);const link=msg.msg.match(/[?&]reset=([A-Za-z0-9_-]{43})/);assert(link);await api('/account/reset','',{token:link[1],password:passwd+'-new'});await api('/me',other.token,undefined,401);other=await api('/login','',{email:other.user.email,password:passwd+'-new'})});
 await check('TOTP setup and one-time-code replay protection',async()=>{qaClient=3;const setup=await api('/account/mfa/setup',other.token,{password:passwd+'-new'});const now=Math.floor(Date.now()/30000);const code=totpAt(setup.secret,now-1);await api('/account/mfa/enable',other.token,{code});await api('/login','',{email:other.user.email,password:passwd+'-new',code},401);const fresh=totpAt(setup.secret,now);const auth=await api('/login','',{email:other.user.email,password:passwd+'-new',code:fresh});assert(auth.user.mfa_enabled);await api('/login','',{email:other.user.email,password:passwd+'-new',code:fresh},401)});
 await check('Revocation blocks further customer access; logout invalidates session',async()=>{await api('/admin/vehicles/'+v.id+'/revoke',admin.token,{confirm:'REVOKE'});await api('/vehicles/'+v.id+'/history',owner.token,undefined,410);await api('/logout',owner.token,{});await api('/me',owner.token,undefined,401)});
 console.log('SYSTEM QA PASSED: '+count+' scenarios.');
}catch(e){console.error(e??'Embedded PostgreSQL or an upstream test process failed');console.error(logs.join(''));process.exitCode=1}
finally{await browser?.close();if(server){server.kill('SIGTERM');await Promise.race([once(server,'exit'),new Promise(r=>setTimeout(r,2000))]);if(server.exitCode===null)server.kill('SIGKILL')}for(const c of ws?.clients||[])c.terminate();ws?.close();http.closeAllConnections();http.close();smtp.close();if(pgStarted)await pg.stop();await rm(dir,{force:true,recursive:true})}
