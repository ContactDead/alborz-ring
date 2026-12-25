import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-gpu-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
const errs=[]; page.on('pageerror', e=>errs.push(String(e))); page.on('console', m=>{ if(m.type()==='error') errs.push(m.text()); });
await page.addInitScript(() => { localStorage.setItem('alborz.settings.v1', JSON.stringify({quality:'medium'})); });
await page.goto('http://127.0.0.1:5185/', { waitUntil:'domcontentloaded' });
await page.waitForSelector('#menu:not(.hidden)', { timeout: 90000 });
const res = await page.evaluate(async () => {
  const a = window.__alborz; const g = a.game; a.freeze(true);
  const out = {};
  // language + settings actions
  document.getElementById('btn-lang').click(); out.rtl = document.documentElement.dir; document.getElementById('btn-lang').click(); out.ltr = document.documentElement.dir;
  document.getElementById('btn-settings').click();
  document.querySelector('#weather-row [data-weather=wet]').click(); out.wet = g.world.lighting.wetness; out.roadRough = +g.world.road.roadMaterial.roughness.toFixed(2);
  document.querySelector('#weather-row [data-weather=dry]').click();
  document.querySelector('#paint-row [data-paint=blu]').click(); out.paint = '#' + g.car.paintMat.color.getHexString();
  document.querySelector('#paint-row [data-paint=rosso]').click();
  document.getElementById('btn-close-settings')?.click();
  document.querySelector('#settings [data-close=settings]').click();
  await a.start('timeattack');
  g['countdownElapsed']=3.95; g.lastTime=0; g.debugNoRender=true; g.tick(1/60,g.elapsed);
  out.stateAfterCountdown = g.state;
  out.audio = g.audio.ctx ? g.audio.ctx.state : 'none';
  out.hudTime = document.getElementById('hud-time').textContent;
  // complete 3 synthetic laps
  g.lapTime = 82.5; g.completeLap(); out.lap1 = {lap:g.lap, best:g.bestLap, last:g.lastLap};
  g.lapTime = 79.25; g.completeLap(); out.lap2 = {lap:g.lap, best:g.bestLap, last:g.lastLap};
  g.lapTime = 80.75; g.completeLap(); out.lap3 = {lap:g.lap, state:g.state, best:g.bestLap};
  // advance the finished countdown to results
  g.autoInput = {throttle:0,brake:0.2,steer:0,handbrake:false,shiftUp:false,shiftDown:false};
  for(let i=0;i<180;i++){ g.elapsed+=1/60; g.lastTime=0; g.tick(1/60,g.elapsed); }
  g.autoInput = null;
  out.results = { paused:g.paused, pauseHidden: document.getElementById('pause').classList.contains('hidden'), title: document.querySelector('#pause h2').textContent, resumeLabel: document.getElementById('btn-resume').textContent };
  // click restart from results
  await a.start('free');
  g['countdownElapsed']=3.95; g.lastTime=0; g.tick(1/60,g.elapsed);
  out.freeState = g.state; out.freeTotal = g.totalLaps; out.freeLapLabel = document.getElementById('hud-lap').textContent;
  for(let i=0;i<120;i++){ g.elapsed+=1/60; g.lastTime=0; g.tick(1/60,g.elapsed); }
  g.togglePause(); out.paused1 = g.paused; out.pauseVisible = !document.getElementById('pause').classList.contains('hidden');
  g.resumeRace(); out.paused2 = g.paused;
  g.exitToMenu(); out.menuState = g.state; out.menuVisible = !document.getElementById('menu').classList.contains('hidden');
  out.savedBest = localStorage.getItem('alborz.best.timeattack');
  return out;
});
console.log(JSON.stringify({res, errs:errs.slice(0,8)}, null, 1));
await browser.close();
