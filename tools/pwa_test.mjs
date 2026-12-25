import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-gpu-sandbox','--disable-dev-shm-usage'] });
const ctx = await browser.newContext({ viewport: { width: 1024, height: 600 } });
const page = await ctx.newPage();
const errs=[]; page.on('pageerror', e=>errs.push(String(e)));
await page.addInitScript(() => { localStorage.setItem('alborz.settings.v1', JSON.stringify({quality:'medium'})); });
await page.goto('http://127.0.0.1:4173/', { waitUntil:'domcontentloaded', timeout: 60000 });
await page.waitForSelector('#menu:not(.hidden)', { timeout: 120000 });
await page.evaluate(() => window.__alborz.freeze(true));
const manifest = await page.evaluate(async () => { const l=document.querySelector('link[rel=manifest]'); const r=await fetch(l.href); return {href:l.href, status:r.status, json:await r.json()}; });
const sw = await page.evaluate(async () => { const reg = await navigator.serviceWorker.ready; await new Promise(r=>setTimeout(r,800)); return {scope:reg.scope, active:reg.active?.state, controller: navigator.serviceWorker.controller?.scriptURL || null}; });
// ensure controlled, then go offline for a full reload
if (!(await page.evaluate(() => !!navigator.serviceWorker.controller))) { await page.reload({waitUntil:'domcontentloaded'}); await page.waitForSelector('#menu:not(.hidden)', { timeout: 120000 }); }
await page.evaluate(() => window.__alborz.freeze(true));
await ctx.setOffline(true);
let offlineOk=false, title='';
try {
  await page.reload({ waitUntil:'domcontentloaded', timeout: 30000 });
  await page.waitForSelector('#menu:not(.hidden)', { timeout: 30000 });
  offlineOk = true; title = await page.title();
} catch(e) { errs.push('offline reload: '+e); }
console.log(JSON.stringify({manifest:{href:manifest.href,status:manifest.status,name:manifest.json.name,icons:manifest.json.icons.length,display:manifest.json.display}, sw, offlineOk, title, errs:errs.slice(0,5)}, null, 1));
await browser.close();
