import { chromium } from 'playwright-core';
import fs from 'node:fs';

const outDir = process.env.SHOT_DIR || '/home/dead/.capy/work/shots';
fs.mkdirSync(outDir, { recursive: true });
const url = process.env.URL || 'http://127.0.0.1:5173/';
const name = process.env.NAME || 'menu';
const scenario = process.env.SCENARIO || 'menu';
const w = Number(process.env.W || 1440);
const h = Number(process.env.H || 900);

const browser = await chromium.launch({
  executablePath: '/usr/bin/chromium',
  headless: true,
  args: [
    '--no-sandbox',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--disable-gpu-sandbox',
    '--disable-dev-shm-usage',
    '--autoplay-policy=no-user-gesture-required',
  ],
});
const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
const logs = [];
page.on('console', (m) => { if (m.type() !== 'debug') logs.push(`${m.type()}: ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`PAGEERROR: ${e}`));
await page.addInitScript((quality) => {
  try {
    const existing = JSON.parse(localStorage.getItem('alborz.settings.v1') || '{}');
    localStorage.setItem('alborz.settings.v1', JSON.stringify({ ...existing, quality }));
  } catch {}
}, process.env.QUALITY || 'medium');
const t0 = Date.now();
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForSelector('#menu:not(.hidden)', { timeout: Number(process.env.WAIT || 120000) });
await page.addStyleTag({ content: '*,*::before,*::after{animation:none !important;transition:none !important;}' });
await page.waitForTimeout(400);

await page.evaluate(() => {
  const a = window.__alborz;
  a.freeze(true);
  window.__wait = (ms) => new Promise((r) => setTimeout(r, ms));
});

if (scenario === 'menu') {
  await page.evaluate(() => window.__alborz.renderOnce());
} else if (scenario === 'settings') {
  await page.evaluate(() => { document.getElementById('btn-settings').click(); window.__alborz.renderOnce(); });
} else if (scenario === 'garage') {
  await page.evaluate(() => { document.getElementById('btn-garage').click(); window.__alborz.renderOnce(); });
} else if (scenario === 'fa') {
  await page.evaluate(() => { document.getElementById('btn-lang').click(); window.__alborz.renderOnce(); });
} else if (scenario === 'famenusettings') {
  await page.click('#btn-lang');
  await page.evaluate(() => { document.getElementById('btn-settings').click(); window.__alborz.renderOnce(); });
} else if (scenario === 'wetmenu') {
  await page.evaluate(() => {
    const a = window.__alborz;
    a.game.settings.weather = 'wet';
    a.game.applySettings();
    a.renderOnce();
  });
} else if (scenario === 'night') {
  await page.evaluate(() => {
    const a = window.__alborz;
    a.game.settings.timeMinutes = 1350;
    a.game.applySettings();
    a.renderOnce();
  });
} else if (['race','drift','chase','cockpit','hood','nightrace','wet','wetmenu'].includes(scenario)) {
  const res = await page.evaluate(async (scenario) => {
    const a = window.__alborz;
    const g = a.game;
    if (scenario === 'nightrace') {
      await a.start('night');
    } else {
      if (scenario === 'wet') { g.settings.weather = 'wet'; g.applySettings(); }
      await a.start('timeattack');
    }
    g['countdownElapsed'] = 3.86;
    g.lastTime = 0;
    g.tick(1 / 60, g.elapsed);
    g.debugNoRender = true;
    // 1.5 s of full throttle to get moving
    a.simulate(1.7, { throttle: 1 });
    if (scenario === 'chase') {
      a.simulate(0.6, { throttle: 1, steer: 0.08 }, true);
    } else if (scenario === 'drift') {
      a.simulate(1.1, { throttle: 0.9, steer: 0.75, handbrake: true }, true);
      a.simulate(0.35, { throttle: 0.8, steer: 0.35 }, true);
    } else if (scenario === 'cockpit') {
      const ev = new KeyboardEvent('keydown', { code: 'KeyC' });
      window.dispatchEvent(ev);
      g.cameraModeIdx = 3;
      g.camInit = false;
      a.simulate(0.4, { throttle: 1, steer: 0.05 }, true);
    } else if (scenario === 'hood') {
      g.cameraModeIdx = 2;
      g.camInit = false;
      a.simulate(0.4, { throttle: 1, steer: 0.05 }, true);
    } else {
      a.simulate(0.4, { throttle: 1, steer: 0.02 }, true);
    }
    g.debugFreeze = true;
    return { speed: g.lastTelemetry.speedKmh, state: g.state, lapTime: g.lapTime, progress: g.progress };
  }, scenario);
  console.log('RACE_RESULT', JSON.stringify(res));
}

await page.waitForTimeout(500);
const shot = await page.screenshot({ path: `${outDir}/${name}.png`, timeout: 60000 });
const state = await page.evaluate(() => {
  const a = window.__alborz;
  if (!a) return { error: 'no app' };
  const r = a.renderer.info.render;
  return {
    state: a.game.state,
    trackLength: Math.round(a.game.world.track.length),
    calls: r.calls,
    triangles: r.triangles,
    geometries: a.renderer.info.memory.geometries,
    textures: a.renderer.info.memory.textures,
    speed: Math.round(a.game.lastTelemetry.speedKmh),
    pos: [a.game.physics.pos.x, a.game.physics.pos.y, a.game.physics.pos.z].map((n) => Math.round(n * 10) / 10),
    errors: a.renderer.info.programs?.filter((p) => p.diagnostics?.runnable === false)?.length ?? 0,
  };
});
console.log(JSON.stringify({ name, scenario, ms: Date.now() - t0, state, logs: logs.slice(-12) }, null, 2));
await browser.close();
