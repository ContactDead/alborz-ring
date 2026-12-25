import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-gpu-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
const errs=[]; page.on('pageerror', e=>errs.push(String(e))); page.on('console', m=>{ if(m.type()==='error') errs.push(m.text()); });
await page.addInitScript(() => { localStorage.setItem('alborz.settings.v1', JSON.stringify({quality:'medium'})); });
await page.goto('http://127.0.0.1:5185/', { waitUntil:'domcontentloaded' });
await page.waitForSelector('#menu:not(.hidden)', { timeout: 90000 });
const res = await page.evaluate(async () => {
  const a = window.__alborz; const g = a.game; a.freeze(true);
  await a.start('free'); g['countdownElapsed']=3.95; g.lastTime=0; g.debugNoRender=true; g.tick(1/60,g.elapsed);
  const run = (input, seconds) => { g.autoInput = {throttle:0, brake:0, steer:0, handbrake:false, nitro:false, shiftUp:false, shiftDown:false, ...input}; for(let i=0;i<Math.round(seconds*60);i++){ g.elapsed+=1/60; g.lastTime=0; g.tick(1/60,g.elapsed); } };
  const out = {};
  // launch control
  run({throttle:1, handbrake:true}, 1.4);
  out.launchHeld = { active: g.lastTelemetry.launchActive, rpm: Math.round(g.lastTelemetry.rpm), speed: +g.lastTelemetry.speedKmh.toFixed(1) };
  run({throttle:1}, 1.4);
  out.launchReleased = { active: g.lastTelemetry.launchActive, rpm: Math.round(g.lastTelemetry.rpm), speed: +g.lastTelemetry.speedKmh.toFixed(1) };
  // nitro
  g.physics.placeOnGrid(7.2, 0); g.physics.repair(); g.physics.nitro = 1; g.lapTime = 0;
  run({throttle:1}, 2.2); const baseSpeed = +g.lastTelemetry.speedKmh.toFixed(1);
  run({throttle:1, nitro:true}, 1.4);
  out.nitro = { baseSpeed, boostedSpeed: +g.lastTelemetry.speedKmh.toFixed(1), active: g.lastTelemetry.nitroActive, nitroLeft: +g.lastTelemetry.nitro.toFixed(2), barWidth: document.getElementById('bar-nitro').style.width };
  // drift score
  g.physics.placeOnGrid(7.2, 0); g.physics.repair(); g.lapTime = 0;
  run({throttle:1}, 2.4); run({throttle:0.85, steer:0.8, handbrake:true}, 0.55); run({throttle:0.85, steer:0.25}, 0.25);
  out.drift = { slip: +g.lastTelemetry.slip.toFixed(2), score: +g.driftScore.toFixed(0), meterOn: document.getElementById('drift-meter').classList.contains('is-on'), text: document.getElementById('drift-score').textContent, mult: document.getElementById('drift-mult').textContent };
  return out;
});
console.log(JSON.stringify({res, errs:errs.slice(0,6)}, null, 1));
await browser.close();
