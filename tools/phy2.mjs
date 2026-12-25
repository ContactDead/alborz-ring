import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-gpu-sandbox','--disable-dev-shm-usage'] });
const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
const errs=[]; page.on('pageerror', e=>errs.push(String(e)));
await page.addInitScript(() => { localStorage.setItem('alborz.settings.v1', JSON.stringify({quality:'medium', transmission:'auto', tc:true, abs:true, esp:true})); });
await page.goto('http://127.0.0.1:5185/', { waitUntil:'domcontentloaded' });
await page.waitForSelector('#menu:not(.hidden)', { timeout: 90000 });
const result = await page.evaluate(async () => {
  const a = window.__alborz; const g = a.game; a.freeze(true);
  await a.start('free');
  g['countdownElapsed']=3.95; g.lastTime=0; g.debugNoRender=true; g.tick(1/60,g.elapsed);
  const run = (input, seconds, phase, every=0) => {
    g.autoInput = { throttle:0, brake:0, steer:0, handbrake:false, shiftUp:false, shiftDown:false, ...input };
    const n=Math.round(seconds*60); const out=[];
    for(let i=0;i<n;i++){ g.elapsed+=1/60; g.lastTime=0; g.tick(1/60,g.elapsed); if(every && i%every===0) out.push({t:+(i/60).toFixed(2), v:+(g.lastTelemetry.speedKmh).toFixed(0), x:+g.physics.pos.x.toFixed(1), z:+g.physics.pos.z.toFixed(1), lat:+g.physics.projection.lateral.toFixed(1), yr:+g.physics.yawRate.toFixed(2), slip:+g.lastTelemetry.slip.toFixed(2), gear:g.lastTelemetry.gear, rpm:Math.round(g.lastTelemetry.rpm), dmg:+g.physics.damage.toFixed(2)}); }
    return out;
  };
  const reset = (manual=false) => { g.settings.transmission = manual?'manual':'auto'; g.physics.placeOnGrid(7.2,0); g.physics.damage=0; g.car.resetDamage(); g.effects.reset(); g.autoInput=null; g.lapTime=0; g.hud.warning(null); };
  // 0-100 and 100-0 straight line
  reset();
  let t100=null; const samples=[];
  for(let i=0;i<360;i++){ run({throttle:1}, 1/60); const v=g.lastTelemetry.speedKmh; if(i%15===0) samples.push(+v.toFixed(0)); if(t100===null && v>=100) t100=(i+1)/60; }
  const at5s={v:+g.lastTelemetry.speedKmh.toFixed(0), x:+g.physics.pos.x.toFixed(1), z:+g.physics.pos.z.toFixed(1), lat:+g.physics.projection.lateral.toFixed(1), gear:g.lastTelemetry.gear, dmg:+g.physics.damage.toFixed(2)};
  const brakeRun = run({brake:1}, 3.2, 'brake', 30);
  // steering direction test (input +1 = user's right = negative X while heading +Z)
  reset();
  run({throttle:0.5}, 1.2);
  const pre={x:+g.physics.pos.x.toFixed(2), z:+g.physics.pos.z.toFixed(2), yaw:+g.physics.yaw.toFixed(2)};
  const turn=run({throttle:0.35, steer:1}, 0.85, 't', 15);
  const post={x:+g.physics.pos.x.toFixed(2), z:+g.physics.pos.z.toFixed(2), yaw:+g.physics.yaw.toFixed(2), steerAngle:+g.physics.steerAngle.toFixed(3), yr:+g.physics.yawRate.toFixed(2), steerTelemetry:+g.lastTelemetry.steer.toFixed(2)};
  // handbrake drift
  reset();
  run({throttle:1}, 2.6);
  const d0={v:+g.lastTelemetry.speedKmh.toFixed(0), z:+g.physics.pos.z.toFixed(1)};
  const drift1=run({throttle:0.85, steer:0.85, handbrake:true}, 0.7, 'd1', 12);
  const drift2=run({throttle:0.85, steer:0.35}, 1.0, 'd2', 15);
  const dEnd={v:+g.lastTelemetry.speedKmh.toFixed(0), yr:+g.physics.yawRate.toFixed(2), slip:+g.lastTelemetry.slip.toFixed(2), lat:+g.physics.projection.lateral.toFixed(1), dmg:+g.physics.damage.toFixed(2), yaw:+g.physics.yaw.toFixed(2)};
  // limiter in manual first gear
  reset(true);
  const lim=run({throttle:1}, 5.0, 'lim', 30);
  return {t100, samples, at5s, brakeRun, pre, post, turn, d0, drift1, drift2, dEnd, lim, gradeStart: g.physics.projection.sample.grade};
});
console.log(JSON.stringify(result,null,1)); console.log('ERRS', errs.slice(0,5));
await browser.close();
