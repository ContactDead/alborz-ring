import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-gpu-sandbox','--disable-dev-shm-usage'] });
const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
page.on('pageerror', e=>console.log('PAGEERROR', e));
await page.addInitScript(() => { localStorage.setItem('alborz.settings.v1', JSON.stringify({quality:'medium'})); });
await page.goto('http://127.0.0.1:5173/', { waitUntil:'domcontentloaded' });
await page.waitForSelector('#menu:not(.hidden)', { timeout: 90000 });
const result = await page.evaluate(async () => {
  const a = window.__alborz; const g = a.game;
  a.freeze(true);
  await a.start('free');
  const step = (input, seconds, log) => {
    g.autoInput = { throttle:0, brake:0, steer:0, handbrake:false, shiftUp:false, shiftDown:false, ...input };
    const n = Math.round(seconds*60); const out=[];
    for (let i=0;i<n;i++){ g.elapsed+=1/60; g.lastTime=0; g.tick(1/60,g.elapsed); if (log && i%log===0) out.push({t:+(g.lapTime).toFixed(2), v:+(g.lastTelemetry.speedKmh).toFixed(1), rpm:Math.round(g.lastTelemetry.rpm), gear:g.lastTelemetry.gear, x:+g.physics.pos.x.toFixed(1), z:+g.physics.pos.z.toFixed(1), lat:+g.physics.projection.lateral.toFixed(2), dmg:+(g.physics.damage).toFixed(2)}); }
    return out;
  };
  g.debugNoRender = true;
  g['countdownElapsed']=3.95; g.lastTime=0; g.tick(1/60,g.elapsed);
  const state0 = g.state;
  const accel = step({throttle:1}, 6.0, 30);
  const beforeBrake = {v:g.lastTelemetry.speedKmh, z:g.physics.pos.z, x:g.physics.pos.x};
  const brake = step({brake:1}, 4.0, 15);
  const afterBrake = {v:g.lastTelemetry.speedKmh, z:g.physics.pos.z, x:g.physics.pos.x, gear:g.physics.gear};
  // handling: reset and accelerate then steer right
  g.physics.resetToTrack(); g.physics.placeOnGrid(7.2, 0); g.lapTime=0;
  step({throttle:1}, 2.2, 0);
  const preTurn = {v:g.lastTelemetry.speedKmh, x:g.physics.pos.x, z:g.physics.pos.z, yaw:g.physics.yaw};
  const turn = step({throttle:0.7, steer:0.8}, 1.5, 15);
  const postTurn = {v:g.lastTelemetry.speedKmh, x:g.physics.pos.x, z:g.physics.pos.z, lat:g.physics.projection.lateral, yawRate:g.physics.yawRate, aLat:g.lastTelemetry.lateralG, dmg:g.physics.damage, off:g.lastTelemetry.offTrack};
  // handbrake drift test
  g.physics.resetToTrack(); g.physics.placeOnGrid(7.2, 0); g.lapTime=0;
  step({throttle:1}, 2.0, 0);
  const drift = step({throttle:0.5, steer:0.9, handbrake:true}, 1.2, 12);
  const postDrift = {v:g.lastTelemetry.speedKmh, lat:g.physics.projection.lateral, yawRate:g.physics.yawRate, dmg:g.physics.damage};
  return {state0, accel, beforeBrake, brake, afterBrake, preTurn, turn, postTurn, drift, postDrift, lap:g.lap};
});
console.log(JSON.stringify(result,null,1));
await browser.close();
