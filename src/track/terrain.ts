import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BARRIER_OFFSET, ROAD_HALF, Track } from './core';
import { createGroundTexture, mulberry32 } from '../textures';

function hash2(x: number, z: number): number {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}
function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}
function noise2(x: number, z: number): number {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const xf = x - xi;
  const zf = z - zi;
  const a = hash2(xi, zi);
  const b = hash2(xi + 1, zi);
  const c = hash2(xi, zi + 1);
  const d = hash2(xi + 1, zi + 1);
  const u = smooth(xf);
  const v = smooth(zf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm2(x: number, z: number, octaves = 4): number {
  let amp = 0.5;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise2(x, z) * amp;
    norm += amp;
    x = x * 2.03 + 13.1;
    z = z * 2.03 + 7.7;
    amp *= 0.5;
  }
  return sum / norm;
}

/** Natural terrain height before the track corridor is cut in. */
export function baseTerrainHeight(x: number, z: number): number {
  const broad = fbm2(x * 0.0042 + 10.3, z * 0.0042 - 4.1, 4);
  const mid = fbm2(x * 0.016 + 3.3, z * 0.016 + 9.4, 3);
  const fine = fbm2(x * 0.06, z * 0.06, 2);
  let h = (broad - 0.44) * 42 + (mid - 0.5) * 7.0 + (fine - 0.5) * 1.4;
  // Rolled hill inside the circuit
  const ix = (x - 150) / 145;
  const iz = (z + 35) / 170;
  const infield = Math.exp(-(ix * ix + iz * iz) * 1.25);
  h += infield * 26 + (mid - 0.5) * infield * 9;
  // Foothills rising toward the north and east
  const ridgeN = Math.max(0, (z - 260) / 420);
  const ridgeE = Math.max(0, (x - 400) / 360);
  const ridgeW = Math.max(0, (-260 - x) / 320);
  h += (ridgeN * ridgeN * 95 + ridgeE * ridgeE * 70 + ridgeW * ridgeW * 55) * (0.65 + broad * 0.7);
  // Shallow valley to the south-west
  const vx = (x + 190) / 200;
  const vz = (z + 380) / 170;
  h -= Math.exp(-(vx * vx + vz * vz)) * 12;
  return h - 2.0;
}

export interface TerrainBuild {
  group: THREE.Group;
  heightAt: (x: number, z: number) => number;
  material: THREE.MeshStandardMaterial;
}

function colorize(geo: THREE.BufferGeometry, color: THREE.Color): THREE.BufferGeometry {
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = color.r;
    arr[i * 3 + 1] = color.g;
    arr[i * 3 + 2] = color.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const clean = parts.map((g) => {
    const gg = g.index ? g.toNonIndexed() : g;
    if (!gg.attributes.uv) {
      const n = gg.attributes.position.count;
      gg.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    }
    return gg;
  });
  const m = mergeGeometries(clean, false)!;
  m.computeVertexNormals();
  return m;
}

export function buildTerrain(track: Track): TerrainBuild {
  const group = new THREE.Group();
  group.name = 'terrain';
  const extent = 1900;
  const cx = 150;
  const cz = -40;
  const segs = 160;

  const heightCache = new Map<string, number>();
  const heightAt = (x: number, z: number): number => {
    const key = `${Math.round(x)},${Math.round(z)}`;
    const cached = heightCache.get(key);
    if (cached !== undefined) return cached;
    const base = baseTerrainHeight(x, z);
    const info = track.nearestInfo(x, z);
    let h = base;
    if (info.dist < 70) {
      const shoulder = info.y - 0.12;
      const blend = 1 - smooth(THREE.MathUtils.clamp((info.dist - 9) / 60, 0, 1));
      h = base + (shoulder - base) * blend;
    }
    heightCache.set(key, h);
    return h;
  };

  const geo = new THREE.PlaneGeometry(extent, extent, segs, segs);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const cGrass = new THREE.Color(0x6d6a3b);
  const cDry = new THREE.Color(0x9a8253);
  const cRock = new THREE.Color(0x655c50);
  const cScree = new THREE.Color(0x8a8378);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + cx;
    const z = pos.getZ(i) + cz;
    const h = heightAt(x, z);
    pos.setX(i, x);
    pos.setZ(i, z);
    pos.setY(i, h);
    const hx = baseTerrainHeight(x + 3, z) - baseTerrainHeight(x - 3, z);
    const hz = baseTerrainHeight(x, z + 3) - baseTerrainHeight(x, z - 3);
    const slope = Math.sqrt(hx * hx + hz * hz) / 6;
    const patch = fbm2(x * 0.035 + 2, z * 0.035 + 5, 2);
    tmp.copy(cGrass).lerp(cDry, THREE.MathUtils.clamp((patch - 0.42) * 2.6, 0, 1));
    const rockMix = THREE.MathUtils.clamp((slope - 0.28) * 2.8 + Math.max(0, (h - 38) / 80), 0, 1);
    tmp.lerp(rockMix > 0.65 ? cScree : cRock, rockMix);
    const shade = 0.78 + fbm2(x * 0.01, z * 0.01, 2) * 0.4;
    colors[i * 3] = tmp.r * shade;
    colors[i * 3 + 1] = tmp.g * shade;
    colors[i * 3 + 2] = tmp.b * shade;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const groundTex = createGroundTexture();
  const material = new THREE.MeshStandardMaterial({
    map: groundTex,
    vertexColors: true,
    roughness: 0.97,
    metalness: 0,
    bumpMap: groundTex,
    bumpScale: 0.35,
    envMapIntensity: 0.35,
  });
  const terrain = new THREE.Mesh(geo, material);
  terrain.receiveShadow = true;
  terrain.name = 'terrain-mesh';
  group.add(terrain);

  // Verge ribbons that tightly follow both sides of the circuit
  const vergeTex = createGroundTexture().clone();
  vergeTex.needsUpdate = true;
  vergeTex.repeat.set(1, 1);
  const vergeMat = new THREE.MeshStandardMaterial({
    map: vergeTex,
    color: 0x9a9076,
    roughness: 0.98,
    metalness: 0,
    bumpMap: vergeTex,
    bumpScale: 0.25,
    envMapIntensity: 0.3,
  });
  const latCols = [ROAD_HALF + 0.18, BARRIER_OFFSET - 0.25, BARRIER_OFFSET + 0.85, BARRIER_OFFSET + 2.6, 16.0, 20.5, 27.0, 37.0, 51.0];
  const stride = 4;
  const count = track.count;
  const rings = Math.floor(count / stride);
  const ds = track.length / count;
  for (const sign of [-1, 1]) {
    const vp: number[] = [];
    const vuv: number[] = [];
    const vi: number[] = [];
    for (let i = 0; i <= rings; i++) {
      const si = (i * stride) % count;
      const s = track.samples[si];
      const dist = i === rings ? track.length : i * stride * ds;
      for (let j = 0; j < latCols.length; j++) {
        const d = latCols[j];
        const lat = sign * d;
        const x = s.pos.x + s.right.x * lat;
        const z = s.pos.z + s.right.z * lat;
        let y: number;
        if (d < BARRIER_OFFSET) {
          y = s.pos.y + 0.01 - ((d - (ROAD_HALF + 0.18)) / (BARRIER_OFFSET - 0.25 - ROAD_HALF - 0.18)) * 0.08;
        } else {
          const t = smooth(THREE.MathUtils.clamp((d - BARRIER_OFFSET) / 28, 0, 1));
          const target = heightAt(x, z);
          y = THREE.MathUtils.lerp(s.pos.y - 0.07, target, t) - Math.exp(-(d - BARRIER_OFFSET) * 0.7) * 0.12;
        }
        vp.push(x, y, z);
        vuv.push(x * 0.085, z * 0.085);
      }
    }
    const cols = latCols.length;
    for (let i = 0; i < rings; i++) {
      for (let j = 0; j < cols - 1; j++) {
        const a = i * cols + j;
        const b = (i + 1) * cols + j;
        if (sign > 0) vi.push(a, b, a + 1, a + 1, b, b + 1);
        else vi.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    const vg = new THREE.BufferGeometry();
    vg.setAttribute('position', new THREE.Float32BufferAttribute(vp, 3));
    vg.setAttribute('uv', new THREE.Float32BufferAttribute(vuv, 2));
    vg.setIndex(vi);
    vg.computeVertexNormals();
    const verge = new THREE.Mesh(vg, vergeMat);
    verge.receiveShadow = true;
    group.add(verge);
  }

  // Grassy run-off aprons on the inside of major corners are implicitly covered by the verge.

  group.add(buildMountains());
  group.add(buildVegetation(track, heightAt));
  return { group, heightAt, material };
}

function buildMountains(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'mountains';
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 1,
    metalness: 0,
    flatShading: false,
    envMapIntensity: 0.45,
  });
  const rockA = new THREE.Color(0x5b5550);
  const rockB = new THREE.Color(0x776c60);
  const snow = new THREE.Color(0xdfe7f2);
  const snowShade = new THREE.Color(0x9fb0c8);

  const makePeak = (radius: number, height: number, seed: number, snowline: number, radial = 26, calm = 0.2) => {
    const rand = mulberry32(seed);
    const geo = new THREE.ConeGeometry(radius, height, radial, 9, true);
    geo.translate(0, height / 2, 0);
    const p = geo.attributes.position as THREE.BufferAttribute;
    const col = new Float32Array(p.count * 3);
    const phase = rand() * 10;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i);
      let y = p.getY(i);
      let z = p.getZ(i);
      const a = Math.atan2(z, x);
      const r = Math.hypot(x, z);
      const noiseR = fbm2(Math.cos(a) * 2.2 + phase, Math.sin(a) * 2.2 + phase + y * 0.003, 3);
      const radialN = (1 - calm) * (0.72 + noiseR * 0.62) + calm * (0.95 + noiseR * 0.16);
      const yn = Math.min(1, Math.max(0, y / height));
      const ridge = 1 - Math.pow(yn, 1.45);
      x *= radialN;
      z *= radialN;
      const facets = (fbm2(x * 0.012 + phase, z * 0.012, 3) - 0.5) * height * 0.34;
      y += facets * ridge + (ridge - 0.5) * height * 0.06;
      p.setXYZ(i, x, Math.max(0, y), z);
      const hn = y / height;
      const n = fbm2(x * 0.018 + phase, y * 0.03, 3);
      const rockMix = fbm2(a * 1.7 + phase, hn * 6, 2);
      const c = new THREE.Color().copy(rockA).lerp(rockB, rockMix);
      c.multiplyScalar(0.78 + n * 0.45);
      const snowAmt = THREE.MathUtils.smoothstep(hn, snowline - 0.06 + (n - 0.5) * 0.15, snowline + 0.1 + (n - 0.5) * 0.12);
      const sc = snowShade.clone().lerp(snow, THREE.MathUtils.clamp(n * 1.2, 0, 1));
      c.lerp(sc, snowAmt);
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    return geo;
  };

  // Hero peak: Mount Fuji, snow-capped, with its own slightly hazy material so the silhouette reads at sunset
  const fujiMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, envMapIntensity: 0.5, fog: false, emissive: 0x1c1420, emissiveIntensity: 0.22 });
  const fuji = new THREE.Mesh(makePeak(820, 760, 77, 0.5, 52, 0.8), fujiMat);
  fuji.position.set(130, -55, 1950);
  group.add(fuji);
  const shoulderPeak = new THREE.Mesh(makePeak(430, 280, 78, 0.74, 28, 0.3), mat);
  shoulderPeak.position.set(-520, -45, 1950);
  shoulderPeak.rotation.y = 1.1;
  group.add(shoulderPeak);
  const shoulderPeak2 = new THREE.Mesh(makePeak(380, 240, 79, 0.72, 26, 0.3), mat);
  shoulderPeak2.position.set(820, -45, 1900);
  shoulderPeak2.rotation.y = 2.2;
  group.add(shoulderPeak2);

  const rand = mulberry32(555);
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2 + rand() * 0.15;
    const dist = 1500 + rand() * 450;
    const x = 150 + Math.cos(a) * dist;
    const z = -40 + Math.sin(a) * dist;
    // keep the northern view open for Damavand
    if (z > 900 && Math.abs(x - 130) < 980) continue;
    const radius = 280 + rand() * 240;
    const height = 130 + rand() * 220;
    const peak = new THREE.Mesh(makePeak(radius, height, 500 + i, 0.66 + rand() * 0.12, 14 + Math.floor(rand() * 8)), mat);
    peak.position.set(x, -45, z);
    peak.rotation.y = rand() * Math.PI * 2;
    group.add(peak);
  }
  return group;
}

function buildVegetation(track: Track, heightAt: (x: number, z: number) => number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'vegetation';
  const rand = mulberry32(8421);
  const trunk = new THREE.Color(0x4b3a2b);
  const leafDark = new THREE.Color(0x24351f);
  const leafMid = new THREE.Color(0x3c4f2a);
  const leafLight = new THREE.Color(0x59663a);

  const pineParts: THREE.BufferGeometry[] = [];
  pineParts.push(colorize(new THREE.CylinderGeometry(0.14, 0.3, 3.2, 6).translate(0, 1.6, 0), trunk));
  const pineLayers: [number, number, number, THREE.Color][] = [
    [1.8, 2.9, 3.2, leafDark],
    [1.5, 2.6, 4.9, leafMid],
    [1.15, 2.3, 6.4, leafDark],
    [0.75, 2.0, 7.7, leafLight],
  ];
  for (const [r, h, y, c] of pineLayers) {
    pineParts.push(colorize(new THREE.ConeGeometry(r, h, 7, 1).translate(0, y, 0), c));
  }
  const pineGeo = merge(pineParts);

  const cypressParts: THREE.BufferGeometry[] = [];
  cypressParts.push(colorize(new THREE.CylinderGeometry(0.11, 0.22, 1.8, 5).translate(0, 0.9, 0), trunk));
  const cyLayers: [number, number, number, THREE.Color][] = [
    [0.85, 3.6, 2.9, leafDark],
    [0.7, 3.2, 4.8, leafMid],
    [0.5, 2.8, 6.5, leafDark],
    [0.28, 2.2, 7.9, leafLight],
  ];
  for (const [r, h, y, c] of cyLayers) {
    cypressParts.push(colorize(new THREE.ConeGeometry(r, h, 7, 1).translate(0, y, 0), c));
  }
  const cypressGeo = merge(cypressParts);

  const oakParts: THREE.BufferGeometry[] = [];
  oakParts.push(colorize(new THREE.CylinderGeometry(0.22, 0.42, 3.2, 7).translate(0, 1.6, 0), trunk));
  const branchA = colorize(new THREE.CylinderGeometry(0.1, 0.18, 2.3, 5).translate(0, 1.15, 0), trunk);
  branchA.rotateZ(0.7);
  branchA.translate(0.55, 2.7, 0);
  const branchB = colorize(new THREE.CylinderGeometry(0.1, 0.17, 2.1, 5).translate(0, 1.05, 0), trunk);
  branchB.rotateZ(-0.85);
  branchB.translate(-0.6, 2.6, 0.2);
  oakParts.push(branchA, branchB);
  const blobs: [number, number, number, number, number, THREE.Color][] = [
    [0, 4.6, 0, 2.4, 1.8, leafMid],
    [1.7, 4.2, 0.4, 1.8, 1.4, leafDark],
    [-1.5, 4.3, -0.5, 1.9, 1.5, leafLight],
    [0.4, 5.6, -0.8, 1.7, 1.3, leafLight],
    [-0.4, 3.9, 1.2, 1.6, 1.2, leafMid],
    [0.8, 4.4, -1.2, 1.5, 1.15, leafMid],
  ];
  for (const [x, y, z, sx, sy, c] of blobs) {
    const b = new THREE.IcosahedronGeometry(1, 1);
    b.scale(sx, sy, sx);
    b.translate(x, y, z);
    oakParts.push(colorize(b, c));
  }
  const oakGeo = merge(oakParts);

  // Sakura (cherry blossom) canopy geometry
  const sakuraParts: THREE.BufferGeometry[] = [];
  sakuraParts.push(colorize(new THREE.CylinderGeometry(0.2, 0.4, 3.0, 7).translate(0, 1.5, 0), new THREE.Color(0x3b2a22)));
  const sakA = colorize(new THREE.CylinderGeometry(0.09, 0.17, 2.2, 5).translate(0, 1.1, 0), new THREE.Color(0x3b2a22));
  sakA.rotateZ(0.82); sakA.translate(0.65, 2.55, 0.1);
  const sakB = colorize(new THREE.CylinderGeometry(0.09, 0.16, 2.0, 5).translate(0, 1.0, 0), new THREE.Color(0x3b2a22));
  sakB.rotateZ(-0.9); sakB.translate(-0.65, 2.45, -0.2);
  sakuraParts.push(sakA, sakB);
  const blossColors = [new THREE.Color(0xf3a6c4), new THREE.Color(0xffd4e4), new THREE.Color(0xe67fa5), new THREE.Color(0xffc0d8), new THREE.Color(0xf7b6cf)];
  const blossoms: [number, number, number, number, number][] = [
    [0, 4.5, 0, 2.35, 1.55], [1.9, 4.1, 0.3, 1.85, 1.3], [-1.8, 4.2, -0.3, 1.9, 1.35],
    [0.5, 5.6, -0.6, 1.8, 1.25], [-0.7, 4.2, 1.45, 1.7, 1.2], [1.2, 4.7, -1.25, 1.6, 1.15],
    [-1.0, 5.0, 0.9, 1.6, 1.1], [0.1, 3.7, -1.5, 1.5, 1.05], [2.3, 4.6, -0.7, 1.35, 1.0],
  ];
  blossoms.forEach(([x, y, z, sx, sy], i) => {
    const b = new THREE.IcosahedronGeometry(1, 1);
    b.scale(sx, sy, sx * (0.9 + (i % 3) * 0.07));
    b.translate(x, y, z);
    sakuraParts.push(colorize(b, blossColors[i % blossColors.length]));
  });
  const sakuraGeo = merge(sakuraParts);

  const treeMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0,
    envMapIntensity: 0.35,
  });

  const scatterTrees = (
    geo: THREE.BufferGeometry,
    count: number,
    minH: number,
    maxH: number,
    colorTint: [number, number, number],
    avoidCenter = false,
  ) => {
    const inst = new THREE.InstancedMesh(geo, treeMat, count);
    inst.castShadow = true;
    inst.receiveShadow = true;
    const dummy = new THREE.Object3D();
    let placed = 0;
    let guard = 0;
    while (placed < count && guard++ < count * 30) {
      const x = -360 + rand() * 900;
      const z = -560 + rand() * 1020;
      const info = track.nearestInfo(x, z);
      if (info.dist < 17) continue;
      const h = heightAt(x, z);
      if (h > 95) continue;
      if (avoidCenter) {
        const ix = (x - 150) / 150;
        const iz = (z + 35) / 170;
        if (ix * ix + iz * iz < 0.42) continue;
      }
      // keep line-of-sight from the start straight toward Damavand reasonably open
      if (z > 280 && Math.abs(x + 20) < 90) continue;
      const scale = minH + rand() * (maxH - minH);
      dummy.position.set(x, h - 0.18, z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      const lean = (rand() - 0.5) * 0.06;
      dummy.rotation.z = lean;
      dummy.scale.set(scale * (0.85 + rand() * 0.3), scale, scale * (0.85 + rand() * 0.3));
      dummy.updateMatrix();
      inst.setMatrixAt(placed, dummy.matrix);
      const tint = 0.78 + rand() * 0.38;
      inst.setColorAt(placed, new THREE.Color(tint * colorTint[0], tint * colorTint[1], tint * colorTint[2]));
      placed++;
    }
    inst.count = placed;
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    group.add(inst);
  };

  scatterTrees(pineGeo, 175, 0.78, 1.7, [0.95, 1.0, 0.92], true);
  scatterTrees(cypressGeo, 90, 0.78, 1.55, [0.95, 1.0, 0.9], true);
  scatterTrees(oakGeo, 130, 0.72, 1.42, [1.0, 0.98, 0.88], false);

  const dummy = new THREE.Object3D();
  // Sakura groves hugging the circuit: a blossom corridor around the whole lap
  const sakuraMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.86,
    metalness: 0,
    envMapIntensity: 0.4,
    emissive: 0x3a1420,
    emissiveIntensity: 0.1,
  });
  const sakuraCount = 290;
  const sakura = new THREE.InstancedMesh(sakuraGeo, sakuraMat, sakuraCount);
  sakura.castShadow = true;
  sakura.receiveShadow = true;
  let sk = 0;
  let skGuard = 0;
  while (sk < sakuraCount && skGuard++ < 6000) {
    const sind = Math.floor(rand() * track.count);
    const s = track.samples[sind];
    const prog = track.wrapDist(s.dist - track.startDist);
    if (prog < 115 || prog > track.length - 95) continue;
    const side = rand() > 0.5 ? 1 : -1;
    const lat = side * (9.6 + rand() * rand() * 27);
    const x = s.pos.x + s.right.x * lat + (rand() - 0.5) * 6;
    const z = s.pos.z + s.right.z * lat + (rand() - 0.5) * 6;
    if (track.nearestInfo(x, z).dist < 9.2) continue;
    const h = heightAt(x, z);
    if (h > 98) continue;
    const sc = 0.78 + rand() * 0.62;
    dummy.position.set(x, h - 0.16, z);
    dummy.rotation.set(0, rand() * Math.PI * 2, (rand() - 0.5) * 0.05);
    dummy.scale.set(sc, sc * (0.92 + rand() * 0.16), sc);
    dummy.updateMatrix();
    sakura.setMatrixAt(sk, dummy.matrix);
    const tint = 0.92 + rand() * 0.16;
    sakura.setColorAt(sk, new THREE.Color(tint, tint * 0.96, tint * 0.99));
    sk++;
  }
  sakura.count = sk;
  sakura.instanceMatrix.needsUpdate = true;
  if (sakura.instanceColor) sakura.instanceColor.needsUpdate = true;
  group.add(sakura);

  // Shrubs
  const shrubGeo = new THREE.IcosahedronGeometry(1, 1);
  shrubGeo.scale(1.2, 0.72, 1.2);
  const shrubMat = new THREE.MeshStandardMaterial({ color: 0x4f5632, roughness: 1, metalness: 0 });
  const shrubs = new THREE.InstancedMesh(shrubGeo, shrubMat, 460);
  let sp = 0;
  let sguard = 0;
  while (sp < 460 && sguard++ < 8000) {
    let x: number;
    let z: number;
    if (sp < 200) {
      const s = track.samples[Math.floor(rand() * track.count)];
      const lat = (rand() > 0.5 ? 1 : -1) * (9.5 + rand() * 22);
      x = s.pos.x + s.right.x * lat;
      z = s.pos.z + s.right.z * lat;
    } else {
      x = -320 + rand() * 860;
      z = -520 + rand() * 960;
    }
    const info = track.nearestInfo(x, z);
    if (info.dist < 8.6) continue;
    const h = heightAt(x, z);
    const sc = 0.45 + rand() * 0.85;
    dummy.position.set(x, h + sc * 0.28, z);
    dummy.rotation.set(0, rand() * 6.28, 0);
    dummy.scale.set(sc * (0.8 + rand() * 0.5), sc * (0.6 + rand() * 0.5), sc * (0.8 + rand() * 0.5));
    dummy.updateMatrix();
    shrubs.setMatrixAt(sp, dummy.matrix);
    shrubs.setColorAt(sp, new THREE.Color().setHSL(0.19 + rand() * 0.06, 0.25 + rand() * 0.15, 0.24 + rand() * 0.13));
    sp++;
  }
  shrubs.count = sp;
  shrubs.instanceMatrix.needsUpdate = true;
  if (shrubs.instanceColor) shrubs.instanceColor.needsUpdate = true;
  shrubs.castShadow = true;
  shrubs.receiveShadow = true;
  group.add(shrubs);

  // Rocks
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x716a60, roughness: 0.94, metalness: 0, flatShading: true });
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, 220);
  let rp = 0;
  let rguard = 0;
  while (rp < 220 && rguard++ < 4000) {
    let x: number;
    let z: number;
    if (rp < 90) {
      const s = track.samples[Math.floor(rand() * track.count)];
      const lat = (rand() > 0.5 ? 1 : -1) * (9 + rand() * 20);
      x = s.pos.x + s.right.x * lat;
      z = s.pos.z + s.right.z * lat;
    } else {
      x = -360 + rand() * 920;
      z = -540 + rand() * 1000;
    }
    if (track.nearestInfo(x, z).dist < 8.3) continue;
    const h = heightAt(x, z);
    const sc = 0.25 + rand() * rand() * 1.4;
    dummy.position.set(x, h + sc * 0.2, z);
    dummy.rotation.set(rand() * 3, rand() * 3, rand() * 3);
    dummy.scale.set(sc * (0.8 + rand() * 0.6), sc * (0.5 + rand() * 0.5), sc * (0.8 + rand() * 0.6));
    dummy.updateMatrix();
    rocks.setMatrixAt(rp, dummy.matrix);
    rocks.setColorAt(rp, new THREE.Color().setHSL(0.08, 0.08 + rand() * 0.08, 0.34 + rand() * 0.16));
    rp++;
  }
  rocks.count = rp;
  rocks.instanceMatrix.needsUpdate = true;
  if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
  rocks.castShadow = true;
  rocks.receiveShadow = true;
  group.add(rocks);

  // Grass tufts (crossed alpha cards) hugging the verges
  const bladeCanvas = document.createElement('canvas');
  bladeCanvas.width = 128;
  bladeCanvas.height = 128;
  const bctx = bladeCanvas.getContext('2d')!;
  for (let i = 0; i < 32; i++) {
    const x = 14 + rand() * 100;
    const h = 42 + rand() * 74;
    const lean = (rand() - 0.5) * 36;
    bctx.strokeStyle = rand() > 0.4 ? `hsl(${54 + rand() * 24}, ${28 + rand() * 22}%, ${30 + rand() * 22}%)` : `hsl(${38 + rand() * 14}, 30%, ${38 + rand() * 14}%)`;
    bctx.lineWidth = 2 + rand() * 2;
    bctx.lineCap = 'round';
    bctx.beginPath();
    bctx.moveTo(x, 128);
    bctx.quadraticCurveTo(x + lean * 0.3, 128 - h * 0.55, x + lean, 128 - h);
    bctx.stroke();
  }
  const bladeTex = new THREE.CanvasTexture(bladeCanvas);
  bladeTex.colorSpace = THREE.SRGBColorSpace;
  const cardA = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const cardB = cardA.clone().rotateY(Math.PI / 2);
  const grassGeo = merge([cardA, cardB]);
  const grassMat = new THREE.MeshStandardMaterial({
    map: bladeTex,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 1,
    metalness: 0,
    color: 0xb8b18c,
    envMapIntensity: 0.2,
  });
  const tuftCount = 4200;
  const tufts = new THREE.InstancedMesh(grassGeo, grassMat, tuftCount);
  let tp = 0;
  let tguard = 0;
  while (tp < tuftCount && tguard++ < tuftCount * 3) {
    const s = track.samples[Math.floor(rand() * track.count)];
    const side = rand() > 0.5 ? 1 : -1;
    const lat = side * (8.1 + rand() * rand() * 16);
    const x = s.pos.x + s.right.x * lat + (rand() - 0.5) * 2;
    const z = s.pos.z + s.right.z * lat + (rand() - 0.5) * 2;
    const shrink = Math.max(0.45, 1 - Math.abs(Math.abs(lat) - 8.2) / 24);
    dummy.position.set(x, heightAt(x, z) - 0.02, z);
    dummy.rotation.set(0, rand() * Math.PI, 0);
    const sc = (0.45 + rand() * 0.75) * shrink;
    dummy.scale.set(sc * 1.25, sc * 0.85, sc * 1.25);
    dummy.updateMatrix();
    tufts.setMatrixAt(tp, dummy.matrix);
    tp++;
  }
  tufts.count = tp;
  tufts.instanceMatrix.needsUpdate = true;
  group.add(tufts);
  return group;
}
