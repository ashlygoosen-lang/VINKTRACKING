import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import bundledChromium from '@sparticuz/chromium';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
const apk=resolve(process.argv[2]||'../VINK_Track_Android_Pilot.apk');
const dir=await mkdtemp(join(tmpdir(),'vink-pilot-'));
const extracted=spawnSync('python3',['-c','import zipfile,sys; z=zipfile.ZipFile(sys.argv[1]); [z.extract(n,sys.argv[2]) for n in z.namelist() if n.startswith("assets/public/")]',apk,dir]);
assert.equal(extracted.status,0,extracted.stderr?.toString());
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||await bundledChromium.executablePath(),args:[...bundledChromium.args,'--no-sandbox']});
try{
 const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 let checks=0;
 await page.route('https://localhost/**',async route=>{
  const path=new URL(route.request().url()).pathname;
  const file=join(dir,'assets/public',path==='/'?'index.html':path.slice(1));
  const type=path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':'text/html';
  try{await route.fulfill({status:200,contentType:type,body:await readFile(file),headers:{'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://*.tile.openstreetmap.org; connect-src https:; object-src 'none'; base-uri 'none'; frame-src 'none'; form-action 'self'"}})}catch{await route.fulfill({status:404})}
 });
 await page.route('https://track.qa.invalid/api/health',route=>{checks++;return route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'https://localhost'},body:JSON.stringify({status:'ok',mode:'test'})})});
 await page.goto('https://localhost/index.html');
 await page.getByRole('heading',{name:'Connect to VINK Track'}).waitFor();
 await page.locator('[name=server]').fill('http://track.qa.invalid');await page.getByRole('button',{name:'Connect'}).click();
 await page.getByText('Enter an HTTPS origin without a path, credentials or query.').waitFor();
 assert.equal(checks,0);
 await page.locator('[name=server]').fill('https://track.qa.invalid');await page.getByRole('button',{name:'Connect'}).click();
 await page.getByRole('heading',{name:'Welcome back'}).waitFor();
 assert.equal(checks,1);
 await page.reload();await page.getByRole('heading',{name:'Welcome back'}).waitFor();
 assert.equal(await page.evaluate(()=>localStorage.getItem('vink-api-origin')),'https://track.qa.invalid');
 assert.deepEqual(errors,[]);
 console.log('PASS Android APK embedded UI: server setup, insecure URL rejected, HTTPS handshake, saved origin, sign-in view, no uncaught JS errors (Chromium simulation).');
}finally{await browser.close();await rm(dir,{force:true,recursive:true})}
