import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-gpu-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs=[]; page.on('pageerror', e=>errs.push(String(e))); page.on('console', m=>{ if(m.type()==='error') errs.push(m.text()); });
await page.addInitScript(() => { localStorage.setItem('alborz.settings.v1', JSON.stringify({quality:'medium'})); });
await page.goto('http://127.0.0.1:4186/', { waitUntil:'domcontentloaded' });
await page.waitForSelector('#menu:not(.hidden)', { timeout: 90000 });
await page.addStyleTag({ content: '*,*::before,*::after{animation:none !important;transition:none !important;}' });
const res = await page.evaluate(async () => {
  const a = window.__alborz; const g = a.game; a.freeze(true);
  document.getElementById('btn-garage').click();
  const out = { cars: [] };
  for (const id of ['r34', 'rx7', 'nsx', 'supra']) {
    document.querySelector(`#garage-tabs [data-car=${id}]`).click();
    const p = g.car.preset;
    out.cars.push({ id: p.id, ui: document.getElementById('garage-title').textContent, hp: p.hp, physicsCar: g.physics.car.id, wing: p.wing, tail: p.tail });
  }
  document.getElementById('btn-garage-close').click();
  // switch to R34 and run a quick launch test from the grid
  document.getElementById('btn-garage').click(); document.querySelector('#garage-tabs [data-car=r34]').click(); document.getElementById('btn-garage-close').click();
  await a.start('free'); g['countdownElapsed']=3.95; g.lastTime=0; g.debugNoRender=true; g.tick(1/60,g.elapsed);
  g.autoInput = {throttle:1,brake:0,steer:0,handbrake:false,nitro:false,shiftUp:false,shiftDown:false};
  let t100=null; for(let i=0;i<360;i++){ g.elapsed+=1/60; g.lastTime=0; g.tick(1/60,g.elapsed); if(t100===null && g.lastTelemetry.speedKmh>=100) t100=(i+1)/60; }
  out.r34 = { t100, speedAt6: +g.lastTelemetry.speedKmh.toFixed(0), gear: g.lastTelemetry.gear, maxGear: g.physics.car.maxGear, driveFront: g.physics.car.driveFront, dmg:+g.physics.damage.toFixed(2) };
  // check RX7 gear count after switching back into menu via exit
  g.exitToMenu(); document.getElementById('btn-garage').click(); document.querySelector('#garage-tabs [data-car=rx7]').click();
  await a.start('free'); g['countdownElapsed']=3.95; g.lastTime=0; g.tick(1/60,g.elapsed);
  const r = g.settings.transmission; g.settings.transmission='auto'; g.autoInput={throttle:1,brake:0,steer:0,handbrake:false,nitro:false,shiftUp:false,shiftDown:false};
  for(let i=0;i<60*12;i++){ g.elapsed+=1/60; g.lastTime=0; g.tick(1/60,g.elapsed); }
  out.rx7 = { speed:+g.lastTelemetry.speedKmh.toFixed(0), gear:g.lastTelemetry.gear, maxGear:g.physics.car.maxGear };
  g.settings.transmission=r;
  return out;
});
await page.waitForTimeout(300);
await page.screenshot({ path: '/home/dead/.capy/work/shots/car_test_rx7.png' });
console.log(JSON.stringify({res, errs:errs.slice(0,6)}, null, 1));
await browser.close();
