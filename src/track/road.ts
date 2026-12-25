import * as THREE from 'three';
import { BARRIER_OFFSET, ROAD_HALF, Track, type TrackSample } from './core';
import { createAsphaltTextures, mulberry32 } from '../textures';

export interface RoadBuild {
  group: THREE.Group;
  roadMaterial: THREE.MeshStandardMaterial;
  setWetness: (w: number) => void;
}

function buildRibbon(
  track: Track,
  stride: number,
  latA: number,
  latB: number,
  yA: number,
  yB: number,
  vScale: number,
  closed = true,
): THREE.BufferGeometry {
  const count = track.count;
  const rings = closed ? Math.floor(count / stride) : Math.floor(count / stride);
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const ds = track.length / count;
  for (let i = 0; i <= rings; i++) {
    const si = (i * stride) % count;
    const s = track.samples[si];
    const dist = i === rings && closed ? track.length : i * stride * ds;
    for (let k = 0; k < 2; k++) {
      const lat = k === 0 ? latA : latB;
      const yo = k === 0 ? yA : yB;
      pos.push(s.pos.x + s.right.x * lat, s.pos.y + yo, s.pos.z + s.right.z * lat);
      uv.push(k, dist / vScale);
    }
  }
  for (let i = 0; i < rings; i++) {
    const a = i * 2;
    const b = (i + 1) * 2;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function buildRoadSurface(track: Track): THREE.BufferGeometry {
  const stride = 2;
  const count = track.count;
  const rings = Math.floor(count / stride);
  const ds = track.length / count;
  const cols = 7;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const half = ROAD_HALF + 0.2;
  for (let i = 0; i <= rings; i++) {
    const si = (i * stride) % count;
    const s = track.samples[si];
    const dist = i === rings ? track.length : i * stride * ds;
    for (let j = 0; j < cols; j++) {
      const u = j / (cols - 1);
      const lat = (u - 0.5) * 2 * half;
      const crown = (1 - Math.pow(Math.abs(u - 0.5) * 2, 2)) * 0.055;
      pos.push(s.pos.x + s.right.x * lat, s.pos.y + 0.03 + crown, s.pos.z + s.right.z * lat);
      uv.push(u, dist / 11.0);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < cols - 1; j++) {
      const a = i * cols + j;
      const b = (i + 1) * cols + j;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function buildDashes(track: Track, lat: number, width: number, dash: number, gap: number, y: number, phase = 0): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  const period = dash + gap;
  const ds = track.length / track.count;
  for (let start = phase; start < track.length - dash; start += period) {
    const n = Math.ceil(dash / 2.2);
    const base = pos.length / 3;
    for (let k = 0; k <= n; k++) {
      const d = start + (k / n) * dash;
      const s = track.sampleAtDistance(d);
      for (const side of [-1, 1]) {
        const l = lat + side * width * 0.5;
        pos.push(s.pos.x + s.right.x * l, s.pos.y + y, s.pos.z + s.right.z * l);
      }
    }
    for (let k = 0; k < n; k++) {
      const a = base + k * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function buildCurbs(track: Track): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const red = new THREE.Color('#c51d24');
  const white = new THREE.Color('#e9e7e0');
  const ds = track.length / track.count;
  const stride = 2;
  const runs: number[][] = [];
  let cur: number[] = [];
  for (let i = 0; i < track.count; i += stride) {
    if (Math.abs(track.samples[i].curv) > 0.0052) cur.push(i);
    else if (cur.length) {
      runs.push(cur);
      cur = [];
    }
  }
  if (cur.length) runs.push(cur);
  for (const run of runs) {
    if (run.length < 2) continue;
    for (const sign of [-1, 1]) {
      const base = pos.length / 3;
      const n = run.length;
      for (let k = 0; k < n; k++) {
        const si = (run[k] + (run[k] < run[0] ? track.count : 0)) % track.count;
        const s = track.samples[si];
        // avoid wrapping artifacts: reconstruct distance from index delta
        let di = run[k];
        const startIdx = run[0];
        const dist = ((di - startIdx) * ds + track.samples[startIdx].dist + track.length) % track.length;
        const c = Math.floor(dist / 2.6) % 2 === 0 ? red : white;
        for (const [off, yo] of [
          [0.0, 0.055],
          [0.42, 0.085],
          [0.86, 0.145],
        ]) {
          const lat = sign * (ROAD_HALF + 0.02 + off);
          pos.push(s.pos.x + s.right.x * lat, s.pos.y + yo, s.pos.z + s.right.z * lat);
          col.push(c.r, c.g, c.b);
        }
      }
      for (let k = 0; k < n - 1; k++) {
        for (let j = 0; j < 2; j++) {
          const a = base + k * 3 + j;
          const b = base + (k + 1) * 3 + j;
          if (sign > 0) idx.push(a, b, a + 1, a + 1, b, b + 1);
          else idx.push(a, a + 1, b, a + 1, b + 1, b);
        }
      }
    }
  }
  let geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function buildBarrier(track: Track, sign: number): THREE.BufferGeometry {
  const profile: [number, number][] = [
    [0.0, 0.47],
    [-0.055, 0.54],
    [-0.02, 0.62],
    [-0.085, 0.7],
    [-0.02, 0.78],
    [-0.055, 0.86],
    [0.0, 0.93],
  ];
  const stride = 2;
  const count = track.count;
  const rings = Math.floor(count / stride);
  const ds = track.length / count;
  const rows = profile.length;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const si = (i * stride) % count;
    const s = track.samples[si];
    const dist = i === rings ? track.length : i * stride * ds;
    for (let j = 0; j < rows; j++) {
      const lat = sign * (BARRIER_OFFSET + profile[j][0]);
      pos.push(s.pos.x + s.right.x * lat, s.pos.y + profile[j][1], s.pos.z + s.right.z * lat);
      uv.push(dist / 3, j / (rows - 1));
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < rows - 1; j++) {
      const a = i * rows + j;
      const b = (i + 1) * rows + j;
      if (sign > 0) idx.push(a, b, a + 1, a + 1, b, b + 1);
      else idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function gridTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 512);
  ctx.strokeStyle = 'rgba(240,238,230,0.92)';
  ctx.lineWidth = 12;
  // open box: top and sides
  ctx.beginPath();
  ctx.moveTo(16, 496);
  ctx.lineTo(16, 28);
  ctx.lineTo(240, 28);
  ctx.lineTo(240, 496);
  ctx.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function checkerTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const cols = 32;
  const rows = 2;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#ecebe6' : '#101114';
      ctx.fillRect((x * 512) / cols, (y * 64) / rows, 512 / cols + 1, 64 / rows + 1);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

export function buildRoad(track: Track): RoadBuild {
  const group = new THREE.Group();
  group.name = 'road';
  const asphalt = createAsphaltTextures();
  const roadMaterial = new THREE.MeshStandardMaterial({
    map: asphalt.map,
    bumpMap: asphalt.bump,
    bumpScale: 0.045,
    roughnessMap: asphalt.rough,
    roughness: 0.86,
    metalness: 0.02,
    color: 0xffffff,
    envMapIntensity: 0.8,
  });
  const road = new THREE.Mesh(buildRoadSurface(track), roadMaterial);
  road.receiveShadow = true;
  road.name = 'asphalt';
  group.add(road);

  // Painted lines
  const paintMat = new THREE.MeshStandardMaterial({
    color: 0xd8d6cd,
    roughness: 0.6,
    metalness: 0,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    envMapIntensity: 0.4,
  });
  for (const sign of [-1, 1]) {
    const edge = new THREE.Mesh(
      buildRibbon(track, 2, sign * (ROAD_HALF - 0.62) - 0.075, sign * (ROAD_HALF - 0.62) + 0.075, 0.075, 0.075, 8),
      paintMat,
    );
    edge.receiveShadow = true;
    group.add(edge);
  }
  const centerDasher = new THREE.Mesh(buildDashes(track, 0, 0.14, 3.0, 5.5, 0.09, 0), paintMat);
  group.add(centerDasher);
  // subtle darker tar line in the center
  const tarMat = new THREE.MeshStandardMaterial({
    color: 0x0b0c0e,
    roughness: 0.48,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const tar = new THREE.Mesh(buildRibbon(track, 2, -0.025, 0.025, 0.078, 0.078, 8), tarMat);
  group.add(tar);

  // Curbs
  const curbGeo = buildCurbs(track);
  const curbMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.6,
    metalness: 0.02,
    envMapIntensity: 0.5,
  });
  const curbs = new THREE.Mesh(curbGeo, curbMat);
  curbs.receiveShadow = true;
  curbs.name = 'curbs';
  group.add(curbs);

  // Guardrails
  const railMat = new THREE.MeshStandardMaterial({
    color: 0x7d848b,
    metalness: 0.82,
    roughness: 0.42,
    side: THREE.DoubleSide,
    envMapIntensity: 1.15,
  });
  for (const sign of [-1, 1]) {
    const rail = new THREE.Mesh(buildBarrier(track, sign), railMat);
    rail.castShadow = true;
    rail.receiveShadow = true;
    group.add(rail);
  }
  // Posts
  const postGeo = new THREE.BoxGeometry(0.12, 0.98, 0.14);
  const postMat = new THREE.MeshStandardMaterial({ color: 0x565b61, metalness: 0.72, roughness: 0.48 });
  const postCount = Math.floor(track.count / 3);
  const posts = new THREE.InstancedMesh(postGeo, postMat, postCount * 2);
  const reflectorGeo = new THREE.BoxGeometry(0.035, 0.09, 0.16);
  const reflectorMat = new THREE.MeshStandardMaterial({
    color: 0xff3b20,
    emissive: 0xff2a10,
    emissiveIntensity: 0.4,
    roughness: 0.4,
  });
  const reflectors = new THREE.InstancedMesh(reflectorGeo, reflectorMat, postCount * 2);
  const dummy = new THREE.Object3D();
  let pi = 0;
  for (let k = 0; k < postCount; k++) {
    const s = track.samples[(k * 3) % track.count];
    for (const sign of [-1, 1]) {
      const lat = sign * (BARRIER_OFFSET + 0.09);
      dummy.position.set(s.pos.x + s.right.x * lat, s.pos.y + 0.43, s.pos.z + s.right.z * lat);
      dummy.rotation.set(0, s.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      posts.setMatrixAt(pi, dummy.matrix);
      const rlat = sign * (BARRIER_OFFSET - 0.075);
      dummy.position.set(s.pos.x + s.right.x * rlat, s.pos.y + 0.715, s.pos.z + s.right.z * rlat);
      dummy.updateMatrix();
      reflectors.setMatrixAt(pi, dummy.matrix);
      pi++;
    }
  }
  posts.instanceMatrix.needsUpdate = true;
  reflectors.instanceMatrix.needsUpdate = true;
  posts.receiveShadow = true;
  posts.castShadow = true;
  group.add(posts, reflectors);

  // Start/finish checker line
  const start = track.sampleAtDistance(track.startDist);
  const startGeo = new THREE.PlaneGeometry(ROAD_HALF * 2 - 0.4, 1.15);
  const startMat = new THREE.MeshStandardMaterial({
    map: checkerTexture(),
    roughness: 0.62,
    metalness: 0,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const startLine = new THREE.Mesh(startGeo, startMat);
  const bankY = (x: number, z: number) => {
    const n = 1 - Math.pow((x / ROAD_HALF) * 0.55, 2);
    return 0.095 + n * 0.02;
  };
  startLine.rotation.set(-Math.PI / 2, 0, 0);
  const holder = new THREE.Group();
  holder.position.copy(start.pos);
  holder.position.y += 0.082;
  holder.rotation.y = start.yaw;
  startLine.rotation.x = -Math.PI / 2;
  holder.add(startLine);
  bankY(0, 0);
  group.add(holder);

  // Grid slots
  const gTex = gridTexture();
  const gridMat = new THREE.MeshBasicMaterial({ map: gTex, transparent: true, depthWrite: false, opacity: 0.85, polygonOffset: true, polygonOffsetFactor: -4 });
  for (let i = 0; i < 8; i++) {
    const back = 10 + i * 7.2;
    const pose = track.gridPose(back, i % 2 === 0 ? -1.7 : 1.7);
    const slot = new THREE.Mesh(new THREE.PlaneGeometry(2.05, 5.0), gridMat);
    slot.rotation.x = -Math.PI / 2;
    const wrap = new THREE.Group();
    wrap.position.copy(pose.pos);
    wrap.position.y += 0.085;
    wrap.rotation.y = pose.yaw;
    wrap.add(slot);
    group.add(wrap);
  }

  // A few rubber skid marks already baked into the racing line around corners
  const markMat = new THREE.MeshBasicMaterial({ color: 0x070707, transparent: true, opacity: 0.22, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const markGeo = new THREE.PlaneGeometry(0.24, 1);
  const rand = mulberry32(31337);
  const marks = new THREE.InstancedMesh(markGeo, markMat, 180);
  let mi = 0;
  for (let k = 0; k < 90; k++) {
    const dist = (k / 90) * track.length + rand() * 8;
    for (let lane = 0; lane < 2; lane++) {
      const s = track.sampleAtDistance(dist);
      const lat = (lane === 0 ? -2.2 : 2.2) + (rand() - 0.5) * 0.4;
      dummy.position.set(s.pos.x + s.right.x * lat, s.pos.y + 0.094, s.pos.z + s.right.z * lat);
      dummy.rotation.set(-Math.PI / 2, 0, -s.yaw);
      dummy.scale.set(1, 0.5 + rand() * 1.0, 1);
      dummy.updateMatrix();
      marks.setMatrixAt(mi++, dummy.matrix);
    }
  }
  marks.instanceMatrix.needsUpdate = true;
  group.add(marks);

  const setWetness = (w: number) => {
    const wet = THREE.MathUtils.clamp(w * 1.55, 0, 1);
    roadMaterial.roughness = THREE.MathUtils.lerp(0.86, 0.15, wet);
    roadMaterial.metalness = THREE.MathUtils.lerp(0.02, 0.26, wet);
    roadMaterial.color.setScalar(THREE.MathUtils.lerp(1, 0.55, wet));
    roadMaterial.bumpScale = THREE.MathUtils.lerp(0.045, 0.022, wet);
    roadMaterial.envMapIntensity = THREE.MathUtils.lerp(0.8, 2.7, wet);
    roadMaterial.needsUpdate = true;
    paintMat.roughness = THREE.MathUtils.lerp(0.6, 0.26, wet);
    paintMat.envMapIntensity = THREE.MathUtils.lerp(0.4, 1.4, wet);
    curbMat.roughness = THREE.MathUtils.lerp(0.6, 0.3, wet);
    railMat.roughness = THREE.MathUtils.lerp(0.36, 0.22, wet);
  };

  return { group, roadMaterial, setWetness };
}

export function trackPoint(track: Track, s: TrackSample, lateral: number, yOff = 0): THREE.Vector3 {
  return new THREE.Vector3(s.pos.x + s.right.x * lateral, s.pos.y + yOff, s.pos.z + s.right.z * lateral);
}
