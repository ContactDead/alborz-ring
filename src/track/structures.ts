import * as THREE from 'three';
import { BARRIER_OFFSET, ROAD_HALF, Track } from './core';
import {
  createAdTexture,
  createBannerTexture,
  createConcreteTexture,
  createGlowTexture,
  createSignTexture,
  createTireWallTexture,
  mulberry32,
} from '../textures';

export interface StructuresBuild {
  group: THREE.Group;
  lampPositions: THREE.Vector3[];
  setNight: (lightsOn: number, night: number) => void;
  startLights: { material: THREE.MeshStandardMaterial; mesh: THREE.Mesh }[];
  gantryGlow: THREE.MeshBasicMaterial;
}

function makePoolTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.2, 'rgba(255,235,205,0.55)');
  g.addColorStop(0.55, 'rgba(255,210,160,0.18)');
  g.addColorStop(1, 'rgba(255,190,120,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeLandmarkTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 1024, 256);
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f1efe8';
  ctx.font = '700 190px "Barlow Condensed", "Arial Narrow", sans-serif';
  ctx.fillText('SAKURA', 24, 118);
  ctx.strokeStyle = '#ff7fa6';
  ctx.lineWidth = 5;
  ctx.strokeText('RING', 678, 190);
  ctx.fillStyle = 'rgba(255,170,200,0.16)';
  ctx.fillText('RING', 678, 190);
  ctx.fillStyle = '#ff9abc';
  ctx.font = '600 40px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('富士山 · JAPAN', 1004, 224);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function buildStructures(track: Track, heightAt: (x: number, z: number) => number): StructuresBuild {
  const group = new THREE.Group();
  group.name = 'structures';
  const steel = new THREE.MeshStandardMaterial({ color: 0x1c2024, metalness: 0.72, roughness: 0.4, envMapIntensity: 0.8 });
  const darkSteel = new THREE.MeshStandardMaterial({ color: 0x241713, metalness: 0.45, roughness: 0.55 });
  const lightSteel = new THREE.MeshStandardMaterial({ color: 0x9aa1a8, metalness: 0.8, roughness: 0.34, envMapIntensity: 1 });
  const concreteCanvas = createConcreteTexture('#8b8982');
  concreteCanvas.repeat.set(3, 1.5);
  const concrete = new THREE.MeshStandardMaterial({ map: concreteCanvas, color: 0xb4b0a8, roughness: 0.88, metalness: 0.02, bumpMap: concreteCanvas, bumpScale: 0.15 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x1a2833,
    metalness: 0.75,
    roughness: 0.12,
    envMapIntensity: 1.4,
    emissive: 0x6f94b8,
    emissiveIntensity: 0.06,
  });
  const windowMat = new THREE.MeshStandardMaterial({
    color: 0x0b1118,
    roughness: 0.2,
    metalness: 0.5,
    emissive: 0xffc47c,
    emissiveIntensity: 0.05,
  });
  const garageDoorMat = new THREE.MeshStandardMaterial({ color: 0x232a31, metalness: 0.55, roughness: 0.45 });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xb21a20, roughness: 0.45, metalness: 0.2 });
  const tireWallTex = createTireWallTexture();
  tireWallTex.repeat.set(4, 1);
  const tireWallMat = new THREE.MeshStandardMaterial({ map: tireWallTex, roughness: 0.9, metalness: 0 });

  const dummy = new THREE.Object3D();
  const rand = mulberry32(991);

  // ---------------------------------------------------------------- Street lamps
  const lampPositions: THREE.Vector3[] = [];
  const lampSpacing = 36;
  const lampCount = Math.floor(track.length / lampSpacing);
  const poleGeo = new THREE.CylinderGeometry(0.085, 0.17, 9.3, 10);
  poleGeo.translate(0, 4.65, 0);
  const armGeo = new THREE.BoxGeometry(2.5, 0.11, 0.13);
  const headGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.08, 12);
  const lensGeo = new THREE.CylinderGeometry(0.2, 0.23, 0.6, 12);
  const poles = new THREE.InstancedMesh(poleGeo, darkSteel, lampCount);
  const arms = new THREE.InstancedMesh(armGeo, darkSteel, lampCount);
  const heads = new THREE.InstancedMesh(headGeo, steel, lampCount);
  const lensMat = new THREE.MeshStandardMaterial({ color: 0x6e2a1e, emissive: 0xffa35a, emissiveIntensity: 0.0, roughness: 0.05 });
  const lenses = new THREE.InstancedMesh(lensGeo, lensMat, lampCount);
  const lampSamples: { pos: THREE.Vector3; yaw: number; sign: number; baseY: number }[] = [];
  for (let i = 0; i < lampCount; i++) {
    const dist = track.startDist + 12 + i * lampSpacing;
    const s = track.sampleAtDistance(dist);
    const sign = i % 2 === 0 ? 1 : -1;
    const lat = sign * (BARRIER_OFFSET + 1.15);
    const base = new THREE.Vector3(s.pos.x + s.right.x * lat, s.pos.y - 0.04, s.pos.z + s.right.z * lat);
    lampSamples.push({ pos: base, yaw: s.yaw, sign, baseY: s.pos.y });
    dummy.position.copy(base);
    dummy.rotation.set(0, s.yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poles.setMatrixAt(i, dummy.matrix);
    const armPos = base.clone().addScaledVector(s.right, -sign * 1.2).setY(base.y + 9.25);
    dummy.position.copy(armPos);
    dummy.rotation.set(0, s.yaw, sign * 0.1);
    dummy.updateMatrix();
    arms.setMatrixAt(i, dummy.matrix);
    const headPos = base.clone().addScaledVector(s.right, -sign * 2.2).setY(base.y + 9.08);
    dummy.position.copy(headPos);
    dummy.rotation.set(0, s.yaw, 0);
    dummy.updateMatrix();
    heads.setMatrixAt(i, dummy.matrix);
    const lensPos = base.clone().addScaledVector(s.right, -sign * 2.2).setY(base.y + 8.72);
    dummy.position.copy(lensPos);
    dummy.rotation.set(0, s.yaw, 0);
    dummy.updateMatrix();
    lenses.setMatrixAt(i, dummy.matrix);
    lampPositions.push(new THREE.Vector3(lensPos.x, lensPos.y - 0.1, lensPos.z));
  }
  poles.castShadow = true;
  poles.receiveShadow = true;
  arms.castShadow = true;
  heads.castShadow = true;
  group.add(poles, arms, heads, lenses);

  // Halo sprites at each lamp head
  const haloGeo = new THREE.BufferGeometry().setFromPoints(lampPositions.map((p) => p.clone().add(new THREE.Vector3(0, -0.05, 0))));
  const haloMat = new THREE.PointsMaterial({
    map: createGlowTexture('rgba(255,255,255,1)', 'rgba(255,214,160,0.55)'),
    size: 5.5,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    color: 0xffd3a0,
  });
  const halos = new THREE.Points(haloGeo, haloMat);
  halos.frustumCulled = false;
  group.add(halos);

  // Warm pools of light cast on the road beneath each lamp
  const poolGeo = new THREE.PlaneGeometry(17, 17);
  poolGeo.rotateX(-Math.PI / 2);
  const poolMat = new THREE.MeshBasicMaterial({
    map: makePoolTexture(),
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const pools = new THREE.InstancedMesh(poolGeo, poolMat, lampCount);
  lampSamples.forEach((l, i) => {
    const s = track.sampleAtDistance(track.startDist + 12 + i * lampSpacing);
    const lat = l.sign * (ROAD_HALF * 0.55);
    dummy.position.set(s.pos.x + s.right.x * lat, s.pos.y + 0.1, s.pos.z + s.right.z * lat);
    dummy.rotation.set(0, l.yaw, 0);
    dummy.scale.set(1, 1, 1.6);
    dummy.updateMatrix();
    pools.setMatrixAt(i, dummy.matrix);
  });
  pools.renderOrder = 3;
  pools.frustumCulled = false;
  group.add(pools);

  // ---------------------------------------------------------------- Start / finish gantry
  const start = track.sampleAtDistance(track.startDist);
  const gantry = new THREE.Group();
  gantry.position.copy(start.pos);
  gantry.rotation.y = start.yaw;
  const columnGeo = new THREE.BoxGeometry(0.52, 9.6, 0.52);
  for (const sx of [-1, 1]) {
    const col = new THREE.Mesh(columnGeo, steel);
    col.position.set(sx * (BARRIER_OFFSET + 0.7), 4.8, 0);
    col.castShadow = true;
    gantry.add(col);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.5, 1.0), concrete);
    foot.position.set(sx * (BARRIER_OFFSET + 0.7), 0.25, 0);
    gantry.add(foot);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry((BARRIER_OFFSET + 0.7) * 2 + 0.8, 1.05, 0.72), steel);
  beam.position.set(0, 9.0, 0);
  beam.castShadow = true;
  gantry.add(beam);
  // truss pattern
  for (let i = -4; i <= 4; i++) {
    const brace = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.55, 0.08), darkSteel);
    brace.position.set(i * 1.75, 7.95, 0);
    const brace2 = brace.clone();
    brace.rotation.z = 0.72;
    brace2.rotation.z = -0.72;
    brace2.position.x = i * 1.75 + 0.8;
    brace2.position.y = 7.95;
    gantry.add(brace, brace2);
  }
  const lowerBeam = new THREE.Mesh(new THREE.BoxGeometry((BARRIER_OFFSET + 0.7) * 2, 0.18, 0.36), darkSteel);
  lowerBeam.position.set(0, 8.05, 0);
  gantry.add(lowerBeam);

  const bannerMat = new THREE.MeshStandardMaterial({
    map: createBannerTexture(),
    roughness: 0.5,
    metalness: 0.1,
    emissive: 0xffffff,
    emissiveIntensity: 0.08,
  });
  bannerMat.emissiveMap = bannerMat.map;
  const bannerFront = new THREE.Mesh(new THREE.PlaneGeometry(13.2, 1.05), bannerMat);
  bannerFront.position.set(0, 9.0, -0.375);
  bannerFront.rotation.y = Math.PI;
  const bannerBack = bannerFront.clone();
  bannerBack.position.z = 0.375;
  bannerBack.rotation.y = 0;
  gantry.add(bannerFront, bannerBack);

  const startLights: { material: THREE.MeshStandardMaterial; mesh: THREE.Mesh }[] = [];
  const podMat = new THREE.MeshStandardMaterial({ color: 0x0b0d0f, metalness: 0.6, roughness: 0.4 });
  for (let i = 0; i < 5; i++) {
    const pod = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.72, 0.35), podMat);
    pod.position.set((i - 2) * 1.05, 7.25, -0.2);
    gantry.add(pod);
    const lm = new THREE.MeshStandardMaterial({
      color: 0x1a0808,
      emissive: 0xff2218,
      emissiveIntensity: 0.0,
      roughness: 0.25,
    });
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.24, 20), lm);
    lens.position.set((i - 2) * 1.05, 7.25, -0.385);
    lens.rotation.y = Math.PI;
    gantry.add(lens);
    startLights.push({ material: lm, mesh: lens });
  }
  group.add(gantry);

  // ---------------------------------------------------------------- Pit building & control tower
  const pitDist = track.startDist + 28;
  const ps = track.sampleAtDistance(pitDist);
  const pit = new THREE.Group();
  pit.position.copy(ps.pos).setY(ps.pos.y);
  pit.rotation.y = ps.yaw;
  // main garage block
  const garageBody = new THREE.Mesh(new THREE.BoxGeometry(9.5, 5.4, 126), concrete);
  garageBody.position.set(18.2, 2.7, 0);
  garageBody.castShadow = false;
  garageBody.receiveShadow = true;
  pit.add(garageBody);
  // facade glass & glowing garage strips
  const facade = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.3, 123), glassMat);
  facade.position.set(13.38, 2.35, 0);
  pit.add(facade);
  const doorMat = garageDoorMat.clone();
  for (let i = 0; i < 11; i++) {
    const z = -55 + i * 11;
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.3, 5.6), i % 3 === 0 ? windowMat : doorMat);
    door.position.set(13.25, 1.5, z);
    pit.add(door);
    const frameL = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2.6, 0.16), darkSteel);
    frameL.position.set(13.2, 1.5, z - 3.0);
    pit.add(frameL);
    const frameR = frameL.clone();
    frameR.position.z = z + 3.0;
    pit.add(frameR);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 4.6), new THREE.MeshBasicMaterial({ color: 0xffe0b0, toneMapped: false }));
    (strip.material as THREE.MeshBasicMaterial).opacity = 0.15;
    strip.position.set(13.18, 3.95, z);
    pit.add(strip);
  }
  // roof slab + overhang
  const roof = new THREE.Mesh(new THREE.BoxGeometry(13.5, 0.42, 134), steel);
  roof.position.set(16.2, 5.6, 0);
  roof.castShadow = false;
  pit.add(roof);
  const fascia = new THREE.Mesh(new THREE.BoxGeometry(13.5, 0.5, 0.4), redMat);
  fascia.position.set(16.2, 5.36, -67);
  pit.add(fascia);
  // canopy columns
  for (let i = 0; i < 11; i++) {
    const col = new THREE.Mesh(new THREE.BoxGeometry(0.18, 5.3, 0.18), darkSteel);
    col.position.set(9.7, 2.65, -60 + i * 12);
    col.castShadow = true;
    pit.add(col);
  }
  // upper hospitality level with windows
  const upper = new THREE.Mesh(new THREE.BoxGeometry(8.6, 3.4, 96), concrete);
  upper.position.set(18.6, 7.5, 8);
  upper.castShadow = false;
  pit.add(upper);
  const upperGlass = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.05, 93), windowMat);
  upperGlass.position.set(14.22, 7.75, 8);
  pit.add(upperGlass);
  const upperRoof = new THREE.Mesh(new THREE.BoxGeometry(10.4, 0.32, 100), steel);
  upperRoof.position.set(18.2, 9.36, 8);
  upperRoof.castShadow = false;
  pit.add(upperRoof);

  // Race control tower
  const tower = new THREE.Mesh(new THREE.BoxGeometry(10.5, 13.5, 23), concrete);
  tower.position.set(18.8, 6.75, -51);
  tower.castShadow = false;
  tower.receiveShadow = true;
  pit.add(tower);
  const towerGlass = new THREE.Mesh(new THREE.BoxGeometry(10.8, 2.4, 21), glassMat);
  towerGlass.position.set(18.8, 12.0, -51);
  pit.add(towerGlass);
  const towerBack = new THREE.Mesh(new THREE.BoxGeometry(10.9, 0.4, 24.2), steel);
  towerBack.position.set(18.8, 13.55, -51);
  towerBack.castShadow = false;
  pit.add(towerBack);
  const towerSign = new THREE.Mesh(new THREE.PlaneGeometry(10, 2.5), bannerMat);
  towerSign.position.set(13.52, 10.2, -51);
  towerSign.rotation.y = -Math.PI / 2;
  pit.add(towerSign);
  // timing pylon
  const pylon = new THREE.Mesh(new THREE.BoxGeometry(1.5, 19, 1.5), darkSteel);
  pylon.position.set(13.2, 11.5, -76);
  pylon.castShadow = false;
  pit.add(pylon);
  const pylonHead = new THREE.Mesh(new THREE.BoxGeometry(2.4, 3.2, 0.8), new THREE.MeshStandardMaterial({ color: 0x0f1318, emissive: 0xff3a1a, emissiveIntensity: 0.25, roughness: 0.4 }));
  pylonHead.position.set(13.2, 21.2, -76);
  pit.add(pylonHead);
  group.add(pit);

  // Pit wall
  const pitWall = new THREE.Mesh(new THREE.BoxGeometry(0.35, 1.05, 128), concrete);
  pitWall.position.copy(ps.pos).addScaledVector(ps.right, 10.45).setY(ps.pos.y + 0.52);
  pitWall.rotation.y = ps.yaw;
  pitWall.castShadow = true;
  group.add(pitWall);
  const pitWallStripe = new THREE.Mesh(new THREE.BoxGeometry(0.37, 0.16, 128), redMat);
  pitWallStripe.position.copy(ps.pos).addScaledVector(ps.right, 10.45).setY(ps.pos.y + 0.97);
  pitWallStripe.rotation.y = ps.yaw;
  group.add(pitWallStripe);

  // ---------------------------------------------------------------- Grandstand (left of the straight)
  const gs = track.sampleAtDistance(track.startDist - 24);
  const stand = new THREE.Group();
  stand.position.copy(gs.pos).setY(gs.pos.y);
  stand.rotation.y = gs.yaw;
  const rowCount = 8;
  const rowDepth = 1.65;
  const rowH = 0.62;
  const standLen = 86;
  const seatMats: THREE.MeshStandardMaterial[] = [];
  const seatColors = [0x7f1b20, 0xbabcb8, 0x1a232d, 0x8e6720];
  for (let r = 0; r < rowCount; r++) {
    const x = -(11.1 + r * rowDepth);
    const step = new THREE.Mesh(new THREE.BoxGeometry(rowDepth, rowH * (r + 1), standLen), concrete);
    step.position.set(x, (rowH * (r + 1)) / 2, 0);
    step.castShadow = true;
    step.receiveShadow = true;
    stand.add(step);
    const seatMat = new THREE.MeshStandardMaterial({ color: seatColors[r % seatColors.length], roughness: 0.65 });
    seatMats.push(seatMat);
    // Seat backs are instanced strips
    const backs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.4, 0.42), seatMat, 124);
    for (let i = 0; i < 124; i++) {
      dummy.position.set(x + rowDepth * 0.32, rowH * (r + 1) + 0.25, -standLen / 2 + 0.5 + i * 0.69);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      backs.setMatrixAt(i, dummy.matrix);
    }
    backs.castShadow = true;
    stand.add(backs);
  }
  // crowd: small colored figures on the lower rows
  const crowdMat = new THREE.MeshStandardMaterial({ roughness: 0.85 });
  const crowdGeo = new THREE.BoxGeometry(0.34, 0.48, 0.24);
  const crowd = new THREE.InstancedMesh(crowdGeo, crowdMat, 170);
  const skinMat = new THREE.MeshStandardMaterial({ color: 0x8d6b55, roughness: 0.85 });
  const crowdHeads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.105, 8, 6), skinMat, 170);
  let ci = 0;
  for (let r = 0; r < rowCount - 1 && ci < 170; r++) {
    for (let k = 0; k < 118 && ci < 170; k++) {
      if (rand() > 0.42) continue;
      const x = -(11.1 + r * rowDepth) + (rand() - 0.5) * 0.35;
      const y = rowH * (r + 1) + 0.46;
      const z = -standLen / 2 + 0.6 + k * 0.72 + (rand() - 0.5) * 0.2;
      dummy.position.set(x, y + 0.02, z);
      dummy.rotation.set(0, (rand() - 0.5) * 0.5, 0);
      const sc = 0.86 + rand() * 0.26;
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      crowd.setMatrixAt(ci, dummy.matrix);
      crowd.setColorAt(ci, new THREE.Color().setHSL(rand() > 0.45 ? 0.01 + rand() * 0.04 : 0.58 + rand() * 0.06, 0.14 + rand() * 0.28, 0.14 + rand() * 0.2));
      dummy.position.set(x, y + 0.43, z);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      crowdHeads.setMatrixAt(ci, dummy.matrix);
      ci++;
    }
  }
  crowd.count = ci;
  crowdHeads.count = ci;
  crowd.instanceMatrix.needsUpdate = true;
  crowdHeads.instanceMatrix.needsUpdate = true;
  if (crowd.instanceColor) crowd.instanceColor.needsUpdate = true;
  crowd.castShadow = true;
  stand.add(crowd, crowdHeads);
  // cantilever roof
  const standRoof = new THREE.Mesh(new THREE.BoxGeometry(21, 0.34, standLen + 6), steel);
  standRoof.position.set(-18.2, 10.2, 0);
  standRoof.rotation.z = 0.1;
  standRoof.castShadow = false;
  stand.add(standRoof);
  const roofEdge = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.52, standLen + 6), redMat);
  roofEdge.position.set(-7.8, 9.2, 0);
  roofEdge.rotation.z = 0.1;
  stand.add(roofEdge);
  for (let i = -2; i <= 2; i++) {
    const col = new THREE.Mesh(new THREE.BoxGeometry(0.36, 9.7, 0.36), steel);
    col.position.set(-27.6, 4.85, i * 20);
    col.castShadow = true;
    stand.add(col);
    const truss = new THREE.Mesh(new THREE.BoxGeometry(19.5, 0.22, 0.22), steel);
    truss.position.set(-18.2, 9.86, i * 20);
    truss.rotation.z = 0.1;
    stand.add(truss);
  }
  // rear wall + front barrier
  const standWall = new THREE.Mesh(new THREE.BoxGeometry(0.5, 6.2, standLen), concrete);
  standWall.position.set(-24.8, 3.1, 0);
  stand.add(standWall);
  const standFront = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.3, standLen), concrete);
  standFront.position.set(-10.1, 0.65, 0);
  stand.add(standFront);
  // advertising ribbon on stand front
  const ribbonMat = new THREE.MeshStandardMaterial({
    map: createBannerTexture('SAKURA RING · HANAMI RUN', 'SAKURA CIRCUIT · JAPAN'),
    emissive: 0xffffff,
    emissiveIntensity: 0.06,
    roughness: 0.5,
  });
  ribbonMat.emissiveMap = ribbonMat.map;
  const ribbon = new THREE.Mesh(new THREE.PlaneGeometry(standLen, 0.78), ribbonMat);
  ribbon.position.set(-9.86, 0.82, 0);
  ribbon.rotation.y = Math.PI / 2;
  stand.add(ribbon);
  group.add(stand);

  // ---------------------------------------------------------------- Torii gates over the circuit
  const toriiRed = new THREE.MeshStandardMaterial({ color: 0xc9271f, roughness: 0.42, metalness: 0.18, emissive: 0x260604, emissiveIntensity: 0.3 });
  const toriiDark = new THREE.MeshStandardMaterial({ color: 0x111012, roughness: 0.48, metalness: 0.25 });
  const mkBox = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  for (const u of [0.2, 0.47, 0.735]) {
    const s = track.sampleAtDistance(track.startDist + u * track.length);
    const gate = new THREE.Group();
    gate.position.copy(s.pos);
    gate.rotation.y = s.yaw;
    const halfW = BARRIER_OFFSET + 1.85;
    for (const sx of [-1, 1]) {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.44, 7.3, 12), toriiRed);
      pillar.position.set(sx * halfW, 3.65, 0);
      pillar.castShadow = true;
      gate.add(pillar);
      mkBox(1.15, 0.5, 1.15, concrete, sx * halfW, 0.25, 0, gate);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.22, 12), toriiDark);
      band.position.set(sx * halfW, 0.92, 0);
      gate.add(band);
      const tip = mkBox(2.5, 0.24, 0.98, toriiDark, sx * (halfW + 1.05), 8.06, 0, gate);
      tip.rotation.z = sx * 0.17;
      mkBox(0.26, 1.0, 0.34, toriiRed, sx * 2.9, 6.78, 0, gate);
    }
    mkBox(halfW * 2 + 2.7, 0.56, 0.82, toriiRed, 0, 7.54, 0, gate);
    mkBox(halfW * 2 + 1.9, 0.24, 1.06, toriiDark, 0, 7.94, 0, gate);
    mkBox(halfW * 2 + 1.25, 0.42, 0.52, toriiRed, 0, 6.16, 0, gate);
    mkBox(1.55, 0.98, 0.32, toriiDark, 0, 6.92, 0, gate);
    const plaque = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 0.72), new THREE.MeshStandardMaterial({ map: createBannerTexture('SAKURA', 'RING'), roughness: 0.5, emissive: 0xffffff, emissiveIntensity: 0.25 }));
    plaque.material.emissiveMap = (plaque.material as THREE.MeshStandardMaterial).map;
    plaque.position.set(0, 6.92, -0.17);
    plaque.rotation.y = Math.PI;
    gate.add(plaque);
    const plaque2 = plaque.clone();
    plaque2.position.z = 0.17;
    plaque2.rotation.y = 0;
    gate.add(plaque2);
    group.add(gate);
  }

  // ---------------------------------------------------------------- Five-storey pagoda on the western hill
  {
    const pagoda = new THREE.Group();
    const px = -82;
    const pz = 62;
    pagoda.position.set(px, heightAt(px, pz) - 0.35, pz);
    pagoda.rotation.y = 0.35;
    const wood = new THREE.MeshStandardMaterial({ color: 0x4a1d17, roughness: 0.62, metalness: 0.08 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x22262c, roughness: 0.5, metalness: 0.3 });
    const gold = new THREE.MeshStandardMaterial({ color: 0xd6a43b, roughness: 0.28, metalness: 0.85, emissive: 0x3a2605, emissiveIntensity: 0.35 });
    const glow = new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xffb35c, emissiveIntensity: 1.4, roughness: 0.4 });
    mkBox(12.6, 0.34, 12.6, concrete, 0, 0.17, 0, pagoda);
    mkBox(10.2, 0.72, 10.2, concrete, 0, 0.68, 0, pagoda);
    mkBox(7.4, 0.5, 2.2, concrete, 0, 0.3, 6.0, pagoda);
    let yy = 1.04;
    const widths = [6.0, 5.2, 4.4, 3.6, 2.8];
    const tierH = 2.1;
    widths.forEach((w, i) => {
      mkBox(w, tierH, w, wood, 0, yy + tierH / 2, 0, pagoda);
      for (const gx of [-w * 0.27, 0, w * 0.27]) {
        mkBox(w * 0.15, 0.86, 0.06, glow, gx, yy + tierH * 0.52, w / 2 + 0.035, pagoda);
        mkBox(w * 0.15, 0.86, 0.06, glow, gx, yy + tierH * 0.52, -w / 2 - 0.035, pagoda);
      }
      const roof = new THREE.Mesh(new THREE.ConeGeometry(w * 1.12, 1.1, 4, 1), roofMat);
      roof.rotation.y = Math.PI / 4;
      roof.position.y = yy + tierH + 0.38;
      roof.castShadow = true;
      pagoda.add(roof);
      mkBox(w * 1.04, 0.16, w * 1.04, toriiRed, 0, yy + tierH + 0.06, 0, pagoda);
      yy += tierH + 0.92;
    });
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.17, 4.0, 10), gold);
    spire.position.y = yy + 1.85;
    pagoda.add(spire);
    for (let k = 0; k < 3; k++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42 - k * 0.08, 0.06, 8, 18), gold);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = yy + 1.3 + k * 0.68;
      pagoda.add(ring);
    }
    const jewel = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), gold);
    jewel.position.y = yy + 3.95;
    pagoda.add(jewel);
    group.add(pagoda);
  }

  // ---------------------------------------------------------------- Billboards
  const adMaterials: THREE.MeshStandardMaterial[] = [];
  for (let i = 0; i < 6; i++) {
    const tex = createAdTexture(i);
    adMaterials.push(
      new THREE.MeshStandardMaterial({
        map: tex,
        emissiveMap: tex,
        emissive: 0xffffff,
        emissiveIntensity: 0.08,
        roughness: 0.55,
        metalness: 0.05,
        side: THREE.DoubleSide,
      }),
    );
  }
  const adPositions = [0.06, 0.14, 0.23, 0.34, 0.45, 0.55, 0.66, 0.76, 0.86, 0.94];
  const billboards = new THREE.Group();
  adPositions.forEach((u, i) => {
    const s = track.sampleAtDistance(track.startDist + u * track.length);
    const sign = i % 2 === 0 ? -1 : 1;
    const lat = sign * (BARRIER_OFFSET + 5.0);
    const p = new THREE.Vector3(s.pos.x + s.right.x * lat, s.pos.y, s.pos.z + s.right.z * lat);
    const b = new THREE.Group();
    b.position.copy(p);
    b.position.y = Math.max(heightAt(p.x, p.z), p.y - 0.2);
    b.rotation.y = s.yaw;
    const w = 8.8;
    const h = 3.5;
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(w, h), adMaterials[i % adMaterials.length]);
    panel.position.set(0, 5.4, 0);
    panel.rotation.y = sign > 0 ? -Math.PI / 2 : Math.PI / 2;
    b.add(panel);
    const backing = new THREE.Mesh(new THREE.BoxGeometry(0.3, h + 0.35, w + 0.35), darkSteel);
    backing.position.set(sign * 0.2, 5.4, 0);
    backing.castShadow = true;
    b.add(backing);
    for (const zz of [-w * 0.32, w * 0.32]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.26, 6.0, 0.26), steel);
      post.position.set(sign * 0.26, 3.0, zz);
      post.castShadow = true;
      b.add(post);
      const lampArm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 1.2), darkSteel);
      lampArm.position.set(sign * -0.1, 7.5, zz);
      lampArm.rotation.x = 0.4;
      b.add(lampArm);
    }
    billboards.add(b);
  });
  group.add(billboards);

  // ---------------------------------------------------------------- Trackside signs
  const signDefs: { kind: 'chevron' | 'brake' | 'speed' | 'start' | 'name' | 'direction'; s: number; side: number; distEdge: number; h?: number }[] = [];
  let lastChevron = -999;
  for (let i = 0; i < 200; i++) {
    const dist = (i / 200) * track.length;
    const smp = track.sampleAtDistance(dist);
    if (Math.abs(smp.curv) > 0.0085 && smp.dist - lastChevron > 55) {
      // approaching a significant corner
      const cornerDist = smp.dist;
      signDefs.push({ kind: 'brake', s: cornerDist - 62, side: 1, distEdge: 2.0, h: 2.1 });
      signDefs.push({ kind: 'chevron', s: cornerDist - 18, side: -1, distEdge: 1.8, h: 1.9 });
      signDefs.push({ kind: 'chevron', s: cornerDist + 4, side: -1, distEdge: 1.8, h: 1.9 });
      lastChevron = dist;
    }
  }
  signDefs.push({ kind: 'speed', s: track.startDist - 120, side: 1, distEdge: 2.0, h: 2.2 });
  signDefs.push({ kind: 'name', s: track.startDist - 175, side: -1, distEdge: 2.2, h: 2.5 });
  signDefs.push({ kind: 'direction', s: track.startDist - 70, side: 1, distEdge: 2.2, h: 2.1 });
  const signMats = new Map<string, THREE.MeshStandardMaterial>();
  const getSignMat = (kind: string) => {
    let m = signMats.get(kind);
    if (!m) {
      const t = createSignTexture(kind as any);
      m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.5, metalness: 0.1, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.07 });
      signMats.set(kind, m);
    }
    return m;
  };
  for (const def of signDefs) {
    const s = track.sampleAtDistance(def.s);
    const lat = def.side * (BARRIER_OFFSET + def.distEdge);
    const x = s.pos.x + s.right.x * lat;
    const z = s.pos.z + s.right.z * lat;
    const g = new THREE.Group();
    g.position.set(x, Math.max(heightAt(x, z), s.pos.y - 0.2), z);
    g.rotation.y = s.yaw;
    const size = def.kind === 'chevron' ? 1.25 : 1.05;
    const board = new THREE.Mesh(new THREE.PlaneGeometry(size, size), getSignMat(def.kind));
    board.position.y = def.h ?? 2.0;
    const faceLeft = def.side > 0;
    board.rotation.y = faceLeft ? -Math.PI / 2 : Math.PI / 2;
    g.add(board);
    const backing = new THREE.Mesh(new THREE.BoxGeometry(0.08, size + 0.08, size + 0.08), darkSteel);
    backing.position.set(def.side * -0.05 + 0.0, def.h ?? 2.0, 0);
    backing.rotation.y = 0;
    // orient backing with board
    backing.geometry = new THREE.BoxGeometry(0.08, size + 0.08, size + 0.08);
    backing.rotation.y = Math.PI / 2;
    backing.position.x = def.side * 0.06;
    g.add(backing);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, def.h ?? 2.0, 6), lightSteel);
    post.position.y = (def.h ?? 2.0) / 2;
    g.add(post);
    group.add(g);
  }

  // ---------------------------------------------------------------- Hillside landmark sign
  const lmX = 170;
  const lmZ = 352;
  const lmY = heightAt(lmX, lmZ) + 23;
  const lmMat = new THREE.MeshStandardMaterial({
    map: makeLandmarkTexture(),
    transparent: true,
    alphaTest: 0.15,
    roughness: 0.6,
    metalness: 0.1,
    side: THREE.DoubleSide,
    emissive: 0xffffff,
    emissiveIntensity: 0.035,
  });
  lmMat.emissiveMap = lmMat.map;
  const landmark = new THREE.Mesh(new THREE.PlaneGeometry(80, 20), lmMat);
  landmark.position.set(lmX, lmY, lmZ);
  landmark.rotation.y = Math.PI - 0.1;
  group.add(landmark);
  for (let i = 0; i < 7; i++) {
    const px = lmX - 33 + i * 11;
    const pz = lmZ - 15;
    const gy = heightAt(px, pz);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.5, lmY - gy + 3, 0.5), darkSteel);
    post.position.set(px, (lmY + gy) / 2 - 1.5, pz);
    group.add(post);
  }

  // ---------------------------------------------------------------- Corner tyre walls
  let lastWall = -999;
  for (let i = 0; i < 240; i++) {
    const dist = (i / 240) * track.length;
    const smp = track.sampleAtDistance(dist);
    if (Math.abs(smp.curv) > 0.009 && dist - lastWall > 40) {
      lastWall = dist;
      const outside = smp.curv > 0 ? -1 : 1; // outside of the turn
      const pos = smp.pos.clone().addScaledVector(smp.right, outside * (BARRIER_OFFSET + 0.75));
      const wall = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.25, 18), tireWallMat);
      wall.position.copy(pos).setY(pos.y + 0.62);
      wall.rotation.y = smp.yaw;
      wall.castShadow = true;
      wall.receiveShadow = true;
      group.add(wall);
      // red/white marker blocks before each wall
      for (const off of [-11, -9]) {
        const s2 = track.sampleAtDistance(dist + off);
        const p2 = s2.pos.clone().addScaledVector(s2.right, outside * (BARRIER_OFFSET - 0.42));
        const marker = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.65, 1.25), off === -11 ? redMat : new THREE.MeshStandardMaterial({ color: 0xe9e7e0, roughness: 0.7 }));
        marker.position.copy(p2).setY(p2.y + 0.33);
        marker.rotation.y = s2.yaw;
        marker.castShadow = true;
        group.add(marker);
      }
    }
  }

  // ---------------------------------------------------------------- Start-line marshal posts and flag poles
  for (const side of [-1, 1]) {
    for (let k = 0; k < 4; k++) {
      const s = track.sampleAtDistance(track.startDist - 70 + k * 22);
      const lat = side * (BARRIER_OFFSET + 2.3);
      const x = s.pos.x + s.right.x * lat;
      const z = s.pos.z + s.right.z * lat;
      const g = new THREE.Group();
      g.position.set(x, s.pos.y - 0.05, z);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.055, 4.4, 6), lightSteel);
      pole.position.y = 2.2;
      g.add(pole);
      const flagMat = new THREE.MeshStandardMaterial({ color: (k + (side > 0 ? 1 : 0)) % 2 === 0 ? 0xff5a24 : 0xededea, roughness: 0.8, side: THREE.DoubleSide });
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 0.72, 8, 2), flagMat);
      flag.position.set(0.6, 3.85, 0);
      flag.rotation.y = s.yaw;
      const fp = flag.geometry.attributes.position as THREE.BufferAttribute;
      for (let vi = 0; vi < fp.count; vi++) {
        const u = (fp.getX(vi) + 0.575) / 1.15;
        fp.setZ(vi, Math.sin(u * 5.2 + k) * 0.1 * u);
      }
      flag.geometry.computeVertexNormals();
      g.add(flag);
      group.add(g);
    }
  }

  // ---------------------------------------------------------------- Utility: dynamic light state
  const setNight = (lightsOn: number, night: number) => {
    const on = THREE.MathUtils.clamp(lightsOn, 0, 1);
    lensMat.emissiveIntensity = on * 3.3;
    haloMat.opacity = on * 0.95;
    poolMat.opacity = on * 0.62;
    windowMat.emissiveIntensity = 0.05 + on * 1.35 + night * 0.3;
    glassMat.emissiveIntensity = 0.06 + on * 0.12 + night * 0.03;
    adMaterials.forEach((m) => (m.emissiveIntensity = 0.08 + on * 1.25));
    bannerMat.emissiveIntensity = 0.08 + on * 0.65;
    ribbonMat.emissiveIntensity = 0.06 + on * 0.5;
    lmMat.emissiveIntensity = 0.035 + on * 0.6;
    pylonHead.material instanceof THREE.MeshStandardMaterial && ((pylonHead.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.2 + on * 2.5);
  };

  return { group, lampPositions, setNight, startLights, gantryGlow: new THREE.MeshBasicMaterial() };
}
