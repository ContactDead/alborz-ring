import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-gpu-sandbox','--disable-dev-shm-usage'] });
const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
page.on('pageerror', e=>console.log('PAGEERROR', e));
await page.addInitScript(() => { localStorage.setItem('alborz.settings.v1', JSON.stringify({quality:'medium', transmission:'auto', tc:true, abs:true, esp:true})); });
await page.goto('http://127.0.0.1:5185/', { waitUntil:'domcontentloaded' });
await page.waitForSelector('#menu:not(.hidden)', { timeout: 90000 });
const result = await page.evaluate(async () => {
  const a = window.__alborz; const g = a.game; a.freeze(true);
  await a.start('timeattack');
  g['countdownElapsed']=3.95; g.lastTime=0; g.debugNoRender=true; g.tick(1/60,g.elapsed);
  const wrap = (x) => { while(x>Math.PI)x-=Math.PI*2; while(x<-Math.PI)x+=Math.PI*2; return x; };
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
  const events=[]; const samples=[]; let lastLap=1;
  for (let i=0;i<220*60;i++) {
    const p = g.physics.projection; const track = g.world.track; const v = g.physics.speed;
    const lookS = track.sampleAtDistance(p.dist + 12 + v*0.25);
    const yawErr = wrap(lookS.yaw - g.physics.yaw);
    let steer = clamp(-(yawErr*1.5 - p.lateral*0.07 - g.physics.yawRate*0.45), -1, 1);
    let vmax = 15.0;
    for (let d=0; d<=55; d+=5) {
      const s = track.sampleAtDistance(p.dist + d + v*0.3);
      const k = Math.abs(s.curv);
      const cornerV = Math.sqrt(4.4 / Math.max(0.001, k));
      vmax = Math.min(vmax, Math.sqrt(cornerV*cornerV + 2*5.5*Math.max(0, d-3)));
    }
    vmax = clamp(vmax, 8, 15.5);
    const throttle = v < vmax ? 0.65 : 0;
    const brake = v > vmax + 0.7 ? Math.min(0.8, (v - vmax) * 0.5) : 0;
    g.autoInput = {throttle, brake, steer, handbrake:false, shiftUp:false, shiftDown:false};
    g.elapsed += 1/60; g.lastTime=0; g.tick(1/60, g.elapsed);
    if (g.lap !== lastLap || g.state === 'finished') { events.push({t:+(i/60).toFixed(1), lap:g.lap, lastLap:g.lastLap, best:g.bestLap, state:g.state, dmg:+g.physics.damage.toFixed(2)}); lastLap = g.lap; }
    if (i%1200===0) samples.push({t:+(i/60).toFixed(0), v:+(g.lastTelemetry.speedKmh).toFixed(0), dist:+g.progress.toFixed(0), lat:+p.lateral.toFixed(1), steer:+steer.toFixed(2), dmg:+g.physics.damage.toFixed(2), state:g.state, lap:g.lap});
    if (g.state === 'finished') break;
  }
  return { events, samples, state: g.state, lap: g.lap, bestLap: g.bestLap, lastLap: g.lastLap, damage:g.physics.damage, length: g.world.track.length };
});
console.log(JSON.stringify(result,null,1));
await browser.close();
