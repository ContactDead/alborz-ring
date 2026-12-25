import * as THREE from 'three';

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(w: number, h = w): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function tex(c: HTMLCanvasElement, srgb = true, repeat = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
  }
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

function valueNoise(rand: () => number, size: number, cells: number): Float32Array {
  const grid = new Float32Array((cells + 1) * (cells + 1));
  for (let i = 0; i < grid.length; i++) grid[i] = rand();
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const fx = (x / size) * cells;
      const fy = (y / size) * cells;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const tx = fx - x0;
      const ty = fy - y0;
      const sx = tx * tx * (3 - 2 * tx);
      const sy = ty * ty * (3 - 2 * ty);
      const a = grid[y0 * (cells + 1) + x0];
      const b = grid[y0 * (cells + 1) + x0 + 1];
      const c = grid[(y0 + 1) * (cells + 1) + x0];
      const d = grid[(y0 + 1) * (cells + 1) + x0 + 1];
      out[y * size + x] = a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
    }
  }
  return out;
}

export interface AsphaltSet {
  map: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
  rough: THREE.CanvasTexture;
}

export function createAsphaltTextures(): AsphaltSet {
  const size = 512;
  const rand = mulberry32(1337);
  const c = canvas(size);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#1d1f23';
  ctx.fillRect(0, 0, size, size);

  // Broad tonal blotches
  for (let i = 0; i < 70; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 25 + rand() * 80;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const tone = rand() > 0.5 ? 255 : 0;
    g.addColorStop(0, `rgba(${tone},${tone},${tone},${0.025 + rand() * 0.04})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // Longitudinal tire grooves / wear lanes
  for (const lane of [0.22, 0.36, 0.64, 0.78]) {
    const g = ctx.createLinearGradient((lane - 0.05) * size, 0, (lane + 0.05) * size, 0);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.5, 'rgba(8,9,11,0.24)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect((lane - 0.05) * size, 0, 0.1 * size, size);
  }

  // Aggregate chips
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rand() - 0.5) * 38;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n * 1.05));
  }
  ctx.putImageData(img, 0, 0);
  for (let i = 0; i < 5200; i++) {
    const light = rand();
    ctx.fillStyle = light > 0.72 ? `rgba(160,160,156,${0.25 + rand() * 0.4})` : `rgba(0,0,0,${0.2 + rand() * 0.3})`;
    const s = 0.6 + rand() * 1.7;
    ctx.fillRect(rand() * size, rand() * size, s, s);
  }

  // Tar seams and cracks
  ctx.lineCap = 'round';
  for (let i = 0; i < 11; i++) {
    let x = rand() * size;
    let y = 40 + rand() * (size - 80);
    ctx.strokeStyle = `rgba(7,8,10,${0.35 + rand() * 0.3})`;
    ctx.lineWidth = 1 + rand() * 1.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 0; k < 14; k++) {
      x += (rand() - 0.5) * 22;
      y += 5 + rand() * 10;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // Repair patch
  ctx.fillStyle = 'rgba(10,11,13,0.26)';
  ctx.fillRect(size * 0.58, size * 0.16, size * 0.22, size * 0.19);
  ctx.strokeStyle = 'rgba(0,0,0,0.4)';
  ctx.lineWidth = 2;
  ctx.strokeRect(size * 0.58, size * 0.16, size * 0.22, size * 0.19);

  // Bump from aggregate noise
  const b = canvas(size);
  const bctx = b.getContext('2d')!;
  const bimg = bctx.createImageData(size, size);
  const n1 = valueNoise(rand, size, 16);
  const n2 = valueNoise(rand, size, 96);
  for (let i = 0; i < size * size; i++) {
    const v = 128 + (n1[i] * 0.35 + n2[i] * 0.65 - 0.5) * 220;
    bimg.data[i * 4] = bimg.data[i * 4 + 1] = bimg.data[i * 4 + 2] = v;
    bimg.data[i * 4 + 3] = 255;
  }
  bctx.putImageData(bimg, 0, 0);

  // Roughness (green channel used by three)
  const r = canvas(size);
  const rctx = r.getContext('2d')!;
  const rimg = rctx.createImageData(size, size);
  const n3 = valueNoise(rand, size, 9);
  for (let i = 0; i < size * size; i++) {
    const v = 178 + (n3[i] - 0.5) * 92 + (rand() - 0.5) * 26;
    rimg.data[i * 4] = rimg.data[i * 4 + 1] = rimg.data[i * 4 + 2] = Math.max(0, Math.min(255, v));
    rimg.data[i * 4 + 3] = 255;
  }
  rctx.putImageData(rimg, 0, 0);

  return { map: tex(c), bump: tex(b, false), rough: tex(r, false) };
}

export function createConcreteTexture(tint = '#9a9992'): THREE.CanvasTexture {
  const size = 256;
  const rand = mulberry32(77);
  const c = canvas(size);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = tint;
  ctx.fillRect(0, 0, size, size);
  const img = ctx.getImageData(0, 0, size, size);
  const n = valueNoise(rand, size, 12);
  for (let i = 0; i < size * size; i++) {
    const v = (n[i] - 0.5) * 34 + (rand() - 0.5) * 22;
    img.data[i * 4] = Math.max(0, Math.min(255, img.data[i * 4] + v));
    img.data[i * 4 + 1] = Math.max(0, Math.min(255, img.data[i * 4 + 1] + v));
    img.data[i * 4 + 2] = Math.max(0, Math.min(255, img.data[i * 4 + 2] + v));
  }
  ctx.putImageData(img, 0, 0);
  ctx.strokeStyle = 'rgba(20,20,20,0.3)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 2; i++) {
    ctx.beginPath();
    ctx.moveTo((i * size) / 2, 0);
    ctx.lineTo((i * size) / 2, size);
    ctx.moveTo(0, (i * size) / 2);
    ctx.lineTo(size, (i * size) / 2);
    ctx.stroke();
  }
  return tex(c);
}

export function createGroundTexture(): THREE.CanvasTexture {
  const size = 512;
  const rand = mulberry32(2024);
  const c = canvas(size);
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const n1 = valueNoise(rand, size, 6);
  const n2 = valueNoise(rand, size, 22);
  const n3 = valueNoise(rand, size, 80);
  for (let i = 0; i < size * size; i++) {
    const a = n1[i];
    const b = n2[i];
    const grain = (rand() - 0.5) * 28;
    // dry alpine grass, earth, and scrub
    const dry = Math.max(0, Math.min(1, (a * 0.65 + b * 0.35 - 0.38) * 2.4));
    const g = 74 + b * 46 + a * 26 + grain + dry * 16;
    const r = 62 + a * 46 + dry * 34 + grain;
    const bl = 36 + b * 26 + (1 - dry) * 12 + grain * 0.6;
    img.data[i * 4] = r;
    img.data[i * 4 + 1] = g;
    img.data[i * 4 + 2] = bl;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  ctx.globalAlpha = 0.45;
  for (let i = 0; i < 1500; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.strokeStyle = rand() > 0.5 ? '#8b8b55' : '#3d4a2b';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rand() - 0.5) * 6, y - 2 - rand() * 7);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const t = tex(c);
  t.repeat.set(48, 48);
  return t;
}

export function createCarbonTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = canvas(size);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#101114';
  ctx.fillRect(0, 0, size, size);
  const cell = 16;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const odd = ((x / cell + y / cell) | 0) % 2 === 0;
      const g = ctx.createLinearGradient(x, y, x + cell, y + (odd ? cell : 0));
      g.addColorStop(0, odd ? '#25272c' : '#0d0e11');
      g.addColorStop(0.5, odd ? '#4a4d54' : '#1e2025');
      g.addColorStop(1, odd ? '#16171a' : '#34373d');
      ctx.fillStyle = g;
      ctx.fillRect(x, y, cell, cell);
    }
  }
  return tex(c);
}

export function createSmokeTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = canvas(size);
  const ctx = c.getContext('2d')!;
  const rand = mulberry32(9);
  const img = ctx.createImageData(size, size);
  const n1 = valueNoise(rand, size, 5);
  const n2 = valueNoise(rand, size, 13);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x / size - 0.5) * 2;
      const dy = (y / size - 0.5) * 2;
      const r = Math.sqrt(dx * dx + dy * dy);
      const i = y * size + x;
      const cloud = 0.55 + n1[i] * 0.3 + n2[i] * 0.25;
      const a = Math.max(0, (1 - r * 1.08)) ** 1.5 * cloud;
      img.data[i * 4] = 235;
      img.data[i * 4 + 1] = 235;
      img.data[i * 4 + 2] = 236;
      img.data[i * 4 + 3] = Math.round(255 * Math.min(1, a));
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createGlowTexture(inner = 'rgba(255,255,255,1)', mid = 'rgba(255,190,110,0.35)'): THREE.CanvasTexture {
  const size = 128;
  const c = canvas(size);
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(0.22, mid);
  g.addColorStop(0.55, 'rgba(255,150,70,0.08)');
  g.addColorStop(1, 'rgba(255,120,40,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createGrassBladeTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = canvas(size);
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);
  const rand = mulberry32(41);
  for (let i = 0; i < 34; i++) {
    const x = 18 + rand() * 92;
    const h = 45 + rand() * 70;
    const lean = (rand() - 0.5) * 34;
    const g = ctx.createLinearGradient(x, size, x + lean, size - h);
    const tone = rand();
    g.addColorStop(0, tone > 0.5 ? '#3b4a22' : '#5d552d');
    g.addColorStop(1, tone > 0.5 ? '#9b9a52' : '#b8a15b');
    ctx.strokeStyle = g;
    ctx.lineWidth = 2 + rand() * 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, size);
    ctx.quadraticCurveTo(x + lean * 0.3, size - h * 0.55, x + lean, size - h);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export interface AdSpec {
  title: string;
  sub: string;
  fa: string;
  bg: [string, string];
  accent: string;
  ink: string;
}

const ads: AdSpec[] = [
  { title: 'SAKURA OIL', sub: 'PURE SYNTHETIC · 0W-40', fa: 'TOKYO · JAPAN', bg: ['#101316', '#202b31'], accent: '#ff5a7a', ink: '#f4f1e8' },
  { title: 'FUJI TYRES', sub: 'GRIP THE MOUNTAIN', fa: 'FUJI SPEED · 富士', bg: ['#f2efe7', '#e2d2d6'], accent: '#d21d2c', ink: '#17191d' },
  { title: 'TOKYO NIGHTS', sub: 'RACING FUEL · 102 OCTANE', fa: 'NEON DISTRICT', bg: ['#10142f', '#2a2461'], accent: '#ff5fd2', ink: '#f5f7fb' },
  { title: 'DRIFT KINGS', sub: 'STREET LEGENDS · EST. 1998', fa: 'KANTO REGION', bg: ['#17181a', '#2c2f33'], accent: '#ffcf4a', ink: '#f5f5f5' },
  { title: 'HANAMI COLA', sub: 'ICE COLD · BLOSSOM FIZZ', fa: 'SPRING LIMITED', bg: ['#8b0e2f', '#c22155'], accent: '#fff0f5', ink: '#fff6fa' },
  { title: 'KANSEI WORKS', sub: 'TUNING & PERFORMANCE', fa: 'OSAKA · JAPAN', bg: ['#0e4037', '#0e6150'], accent: '#f7c948', ink: '#eefaf5' },
];

export function createAdTexture(index: number): THREE.CanvasTexture {
  const ad = ads[index % ads.length];
  const w = 640;
  const h = 256;
  const c = canvas(w, h);
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, ad.bg[0]);
  g.addColorStop(1, ad.bg[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // diagonal racing stripes
  ctx.save();
  ctx.globalAlpha = 0.12;
  ctx.strokeStyle = ad.accent;
  ctx.lineWidth = 22;
  for (let i = -h; i < w + h; i += 74) {
    ctx.beginPath();
    ctx.moveTo(i, h);
    ctx.lineTo(i + h, 0);
    ctx.stroke();
  }
  ctx.restore();
  // accent block
  ctx.fillStyle = ad.accent;
  ctx.fillRect(0, 0, 16, h);
  ctx.fillRect(w - 120, 0, 120, 10);
  // title
  ctx.fillStyle = ad.ink;
  ctx.font = '700 86px "Barlow Condensed", "Arial Narrow", sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(ad.title, 42, 100, w - 100);
  ctx.font = '600 28px "Barlow Condensed", "Arial Narrow", sans-serif';
  ctx.fillStyle = ad.accent;
  ctx.fillText(ad.sub, 46, 172, w - 100);
  ctx.font = '600 28px "Barlow Condensed", sans-serif';
  ctx.direction = 'ltr';
  ctx.textAlign = 'right';
  ctx.fillStyle = ad.ink;
  ctx.globalAlpha = 0.78;
  ctx.fillText(ad.fa, w - 28, 222);
  ctx.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function createSignTexture(kind: 'chevron' | 'brake' | 'speed' | 'start' | 'name' | 'direction'): THREE.CanvasTexture {
  const c = canvas(256, 256);
  const ctx = c.getContext('2d')!;
  if (kind === 'chevron') {
    ctx.fillStyle = '#0b0c0e';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#ffcb2a';
    ctx.lineWidth = 30;
    ctx.lineCap = 'round';
    for (let k = 0; k < 2; k++) {
      const y = 80 + k * 78;
      ctx.beginPath();
      ctx.moveTo(58, y + 40);
      ctx.lineTo(128, y);
      ctx.lineTo(198, y + 40);
      ctx.stroke();
    }
  } else if (kind === 'brake') {
    ctx.fillStyle = '#d61d25';
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#fff';
    ctx.font = '700 96px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('BRAKE', 128, 92);
    ctx.font = '600 88px Vazirmatn, sans-serif';
    ctx.fillText('ترمز', 128, 184);
  } else if (kind === 'speed') {
    ctx.fillStyle = '#f3f0e8';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#d61d25';
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.arc(128, 128, 104, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#111';
    ctx.font = '700 122px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('80', 128, 132);
  } else if (kind === 'start') {
    ctx.fillStyle = '#0b0d10';
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#f1efe9';
    ctx.font = '700 68px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SAKURA', 128, 92);
    ctx.fillStyle = '#ff5a24';
    ctx.font = '700 86px "Barlow Condensed", sans-serif';
    ctx.fillText('RING', 128, 166);
  } else if (kind === 'name') {
    ctx.fillStyle = '#0e1013';
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#f1eee7';
    ctx.font = '700 56px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SAKURA', 128, 84);
    ctx.fillStyle = '#ff5a7a';
    ctx.font = '600 26px "Barlow Condensed", sans-serif';
    ctx.fillText('MOUNT FUJI', 128, 146);
    ctx.fillStyle = '#9aa0a6';
    ctx.font = '600 24px "Barlow Condensed", sans-serif';
    ctx.fillText('SAKURA CIRCUIT', 128, 198);
  } else {
    ctx.fillStyle = '#0d4d86';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, 236, 236);
    ctx.fillStyle = '#fff';
    ctx.font = '700 92px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('PADDOCK', 128, 100);
    ctx.font = '600 52px Vazirmatn, sans-serif';
    ctx.font = '600 42px "Barlow Condensed", sans-serif';
    ctx.fillText('PIT LANE', 128, 178);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function createBannerTexture(text = 'SAKURA CIRCUIT', fa = 'SAKURA RING · JAPAN'): THREE.CanvasTexture {
  const c = canvas(1024, 128);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0b0d10';
  ctx.fillRect(0, 0, 1024, 128);
  ctx.fillStyle = '#ff5a24';
  ctx.fillRect(0, 0, 14, 128);
  ctx.fillRect(1010, 0, 14, 128);
  ctx.fillStyle = '#f2f0ea';
  ctx.font = '700 64px "Barlow Condensed", sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(text, 46, 66);
  ctx.textAlign = 'right';
  ctx.font = '600 42px "Barlow Condensed", sans-serif';
  ctx.fillStyle = '#ff8fb0';
  ctx.fillText(fa, 980, 68);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function createTireWallTexture(): THREE.CanvasTexture {
  const c = canvas(256, 128);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0c0d0f';
  ctx.fillRect(0, 0, 256, 128);
  for (let j = 0; j < 4; j++) {
    for (let i = 0; i < 8; i++) {
      const x = i * 32 + (j % 2) * 16;
      const y = j * 32 + 16;
      ctx.beginPath();
      ctx.arc(x % 256, y, 13, 0, Math.PI * 2);
      ctx.fillStyle = '#1c1d21';
      ctx.fill();
      ctx.strokeStyle = '#34363b';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x % 256, y, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#08090a';
      ctx.fill();
    }
  }
  ctx.fillStyle = 'rgba(240,240,240,0.85)';
  for (let i = 0; i < 8; i++) ctx.fillRect(i * 32 + 4, 2, 24, 5);
  ctx.fillStyle = 'rgba(255,80,30,0.85)';
  for (let i = 0; i < 8; i++) ctx.fillRect(i * 32 + 4, 120, 24, 5);
  return tex(c);
}
