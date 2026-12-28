import {chromium} from 'playwright-core';
import bundled from '@sparticuz/chromium';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const browser=await chromium.launch({executablePath:await bundled.executablePath(),args:bundled.args,headless:true});
const file=resolve(process.argv[2]||'../VINK_Track_Offline_Preview_v0.2.3.html');
const base=pathToFileURL(file).href;
const html=await readFile(file,'utf8');
for(const [label,viewport,embedded] of [['desktop',{width:1440,height:1000},false],['mobile',{width:390,height:844},false],['restricted-frame',{width:1000,height:900},true]]){
 const page=await browser.newPage({viewport});let errors=[],external=[];
 page.on('pageerror',e=>errors.push(String(e)));
 page.on('request',req=>{if(/^https?:/.test(req.url()))external.push(req.url())});
 await page.route('http://**/*',route=>route.abort());await page.route('https://**/*',route=>route.abort());
 if(embedded){
  // Deliberately deny embedded preview access to same-origin, popups, top navigation and forms.
  await page.setContent('<iframe id="sandbox" sandbox="allow-scripts" style="width:100%;height:820px;border:0"></iframe>');
  await page.locator('#sandbox').evaluate((el,markup)=>el.srcdoc=markup,html);
 }else await page.goto(base);
 const app=embedded?page.frameLocator('#sandbox'):page;
 const initial=embedded?page.url():base;
 const check=(name)=>app.locator('h1').getByText(name,{exact:false}).waitFor({timeout:10000});
 await app.locator('.demo-bar').waitFor();await app.locator('.hero-photo').waitFor();
 await app.locator('[data-mode=customer]').click();await check('Fleet overview');await app.getByText('Toyota Hilux',{exact:true}).first().waitFor();
 await app.getByText('Offline demo · sample GPS positions, not a street map').waitFor();
 await app.locator('[data-mode=admin]').click();await check('Administration');await app.locator('#register-device-form').waitFor();
 await app.locator('[data-mode=mobile]').click();await check('Fleet overview');await app.locator('.tabbar').waitFor();await app.locator('.tabbar [data-view=billing]').click();await check('Billing');
 await app.locator('#pay-form button[type=submit]').click();await app.getByRole('button',{name:'Open demo checkout'}).click();
 await app.getByText('Demo checkout: no payment or card details are collected.',{exact:false}).waitFor();await app.getByRole('button',{name:'Verify',exact:true}).first().click();
 await app.locator('.tabbar [data-view=history]').click();await check('Trips');
 await app.locator('.tabbar [data-action=mobile-menu]').click();await app.locator('#mobile-more [data-view=service]').click();await check('Service');
 await app.locator('[data-mode=website]').click();await app.locator('.hero-photo').waitFor();
 assert.equal(await app.locator('iframe').count(),0);assert.equal(page.url(),initial);assert.equal(external.length,0,external.join('\n'));assert.deepEqual(errors,[]);
 if(!embedded){assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));}
 console.log('PASS',label,'website → customer → administration → mobile billing/trips/service → website; no nested frames, no navigation, no network, no JS errors.');

 await page.close()
}
await browser.close()
