import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PAINTS, type PaintId, type Telemetry } from '../types';
import { CARS, type CarPreset } from '../cars';
import { createCarbonTexture, createGlowTexture } from '../textures';

interface HullStation {
  z: number;
  hw: number;
  top: number;
  bottom: number;
  p?: number;
}

const HULL: HullStation[] = [
  { z: -2.26, hw: 0.66, top: 0.79, bottom: 0.36, p: 3.4 },
  { z: -2.2, hw: 0.8, top: 0.84, bottom: 0.3, p: 3.2 },
  { z: -2.05, hw: 0.89, top: 0.86, bottom: 0.26, p: 3.2 },
  { z: -1.72, hw: 0.925, top: 0.875, bottom: 0.24, p: 3.0 },
  { z: -1.32, hw: 0.935, top: 0.868, bottom: 0.23, p: 3.0 },
  { z: -0.92, hw: 0.918, top: 0.862, bottom: 0.225, p: 3.0 },
  { z: -0.5, hw: 0.9, top: 0.845, bottom: 0.22, p: 3.0 },
  { z: 0.0, hw: 0.895, top: 0.83, bottom: 0.22, p: 3.0 },
  { z: 0.5, hw: 0.905, top: 0.826, bottom: 0.22, p: 3.0 },
  { z: 0.95, hw: 0.92, top: 0.828, bottom: 0.23, p: 3.0 },
  { z: 1.36, hw: 0.925, top: 0.818, bottom: 0.245, p: 3.0 },
  { z: 1.74, hw: 0.895, top: 0.778, bottom: 0.27, p: 3.0 },
  { z: 2.02, hw: 0.83, top: 0.722, bottom: 0.3, p: 3.1 },
  { z: 2.2, hw: 0.72, top: 0.66, bottom: 0.33, p: 3.3 },
  { z: 2.27, hw: 0.57, top: 0.59, bottom: 0.37, p: 3.4 },
];

const CABIN: HullStation[] = [
  { z: -1.2, hw: 0.62, top: 0.885, bottom: 0.8, p: 2.7 },
  { z: -1.04, hw: 0.72, top: 1.03, bottom: 0.8, p: 2.5 },
  { z: -0.75, hw: 0.765, top: 1.17, bottom: 0.8, p: 2.4 },
  { z: -0.4, hw: 0.775, top: 1.245, bottom: 0.8, p: 2.4 },
  { z: 0.0, hw: 0.775, top: 1.275, bottom: 0.8, p: 2.4 },
  { z: 0.22, hw: 0.765, top: 1.255, bottom: 0.8, p: 2.4 },
  { z: 0.48, hw: 0.725, top: 1.135, bottom: 0.8, p: 2.5 },
  { z: 0.7, hw: 0.68, top: 0.985, bottom: 0.8, p: 2.6 },
  { z: 0.84, hw: 0.62, top: 0.86, bottom: 0.8, p: 2.7 },
];

const FRONT_Z = 1.36;
const REAR_Z = -1.32;
const HALF_TRACK = 0.855;
const WHEEL_R = 0.345;

function superRing(hw: number, bottom: number, top: number, z: number, p: number, n: number): THREE.Vector3[] {
  const yc = (top + bottom) / 2;
  const hh = (top - bottom) / 2;
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const x = hw * Math.sign(c) * Math.pow(Math.abs(c), 2 / p);
    const y = yc + hh * Math.sign(s) * Math.pow(Math.abs(s), 2 / p);
    pts.push(new THREE.Vector3(x, y, z));
  }
  return pts;
}

function loftGeometry(stations: HullStation[], segs = 24, cap = true): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  const n = segs;
  for (const st of stations) {
    const ring = superRing(st.hw, st.bottom, st.top, st.z, st.p ?? 3, n);
    for (const p of ring) pos.push(p.x, p.y, p.z);
  }
  for (let i = 0; i < stations.length - 1; i++) {
    for (let j = 0; j < n; j++) {
      const a = i * n + j;
      const a1 = i * n + ((j + 1) % n);
      const b = (i + 1) * n + j;
      const b1 = (i + 1) * n + ((j + 1) % n);
      idx.push(a, a1, b, a1, b1, b);
    }
  }
  if (cap) {
    const frontBase = pos.length / 3;
    const fs = stations[stations.length - 1];
    pos.push(0, (fs.top + fs.bottom) / 2, fs.z + 0.004);
    const lastRing = (stations.length - 1) * n;
    for (let j = 0; j < n; j++) idx.push(frontBase, lastRing + j, lastRing + ((j + 1) % n));
    const rearBase = pos.length / 3;
    const rs = stations[0];
    pos.push(0, (rs.top + rs.bottom) / 2, rs.z - 0.004);
    for (let j = 0; j < n; j++) idx.push(rearBase, (j + 1) % n, j);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function roofStrip(a0: number, a1: number, nAng: number): THREE.BufferGeometry {
  const zs = [-1.02, -0.8, -0.55, -0.3, 0.0, 0.2, 0.36];
  const pos: number[] = [];
  const idx: number[] = [];
  for (let zi = 0; zi < zs.length; zi++) {
    const z = zs[zi];
    // interpolate cabin profile
    let k = 0;
    while (k < CABIN.length - 2 && z > CABIN[k + 1].z) k++;
    const a = CABIN[k];
    const b = CABIN[k + 1];
    const f = THREE.MathUtils.clamp((z - a.z) / (b.z - a.z), 0, 1);
    const hw = THREE.MathUtils.lerp(a.hw, b.hw, f) * 1.008;
    const top = THREE.MathUtils.lerp(a.top, b.top, f) + 0.012;
    const yc = (top + a.bottom) / 2;
    const hh = (top - a.bottom) / 2;
    for (let j = 0; j <= nAng; j++) {
      const ang = THREE.MathUtils.lerp(a0, a1, j / nAng) * Math.PI;
      const c = Math.cos(ang);
      const s = Math.sin(ang);
      const x = hw * Math.sign(c) * Math.pow(Math.abs(c), 2 / 2.4);
      const y = yc + hh * Math.pow(Math.max(0, s), 2 / 2.4) * 1.008;
      pos.push(x, y, z);
    }
  }
  const cols = nAng + 1;
  for (let i = 0; i < zs.length - 1; i++) {
    for (let j = 0; j < nAng; j++) {
      const a = i * cols + j;
      const b = (i + 1) * cols + j;
      // angles run from left (x<0) to right (x>0), so winding is reversed vs loft
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function tube(points: [number, number, number][], radius: number, mat: THREE.Material, closed = false): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const geo = new THREE.TubeGeometry(curve, 16, radius, 8, closed);
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  return m;
}

function box(w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function discTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#9a9ea4';
  ctx.fillRect(0, 0, 256, 256);
  const g = ctx.createRadialGradient(128, 128, 15, 128, 128, 128);
  g.addColorStop(0, '#8f949b');
  g.addColorStop(0.35, '#b7bbc1');
  g.addColorStop(0.75, '#8c9198');
  g.addColorStop(1, '#6f747b');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  // cross-drilled holes
  for (let ring = 0; ring < 3; ring++) {
    const rad = 70 + ring * 22;
    const count = 12 + ring * 4;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + ring * 0.3;
      ctx.beginPath();
      ctx.arc(128 + Math.cos(a) * rad, 128 + Math.sin(a) * rad, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = '#2b2e33';
      ctx.fill();
    }
  }
  ctx.strokeStyle = 'rgba(60,64,70,0.7)';
  ctx.lineWidth = 2;
  for (let r = 48; r < 122; r += 12) {
    ctx.beginPath();
    ctx.arc(128, 128, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function plateTexture(text = 'SAKURA · 01'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#efeee9';
  ctx.fillRect(0, 0, 256, 64);
  ctx.strokeStyle = '#151515';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 248, 56);
  ctx.fillStyle = '#131313';
  ctx.font = '700 36px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 34);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function badgeTexture(main = 'SUPRA', sub = 'TURBO'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 96);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.font = '700 58px "Barlow Condensed", "Arial Narrow", sans-serif';
  ctx.fillStyle = '#f1efe9';
  ctx.fillText(main, 165, 50);
  ctx.fillStyle = '#ff5a7a';
  ctx.fillText(sub, 388, 50);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export interface WheelVisual {
  root: THREE.Group;
  steer: THREE.Group;
  spin: THREE.Group;
  side: number;
  isFront: boolean;
  baseY: number;
}

export class CarModel {
  readonly preset: CarPreset;
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  readonly interiorGroup = new THREE.Group();
  readonly wheels: WheelVisual[] = [];
  readonly paintMat: THREE.MeshPhysicalMaterial;
  readonly glassMat: THREE.MeshPhysicalMaterial;
  readonly carbonMat: THREE.MeshPhysicalMaterial;
  readonly tailMat: THREE.MeshStandardMaterial;
  readonly headMat: THREE.MeshStandardMaterial;
  readonly drlMat: THREE.MeshBasicMaterial;
  readonly reverseMat: THREE.MeshStandardMaterial;
  readonly spots: THREE.SpotLight[] = [];
  readonly interiorMats: THREE.MeshStandardMaterial[] = [];
  private bodyPositions: Float32Array;
  private bodyBaseGeo: THREE.BufferGeometry;
  private bodyMesh: THREE.Mesh;
  private basePositions: Float32Array;
  private damageOffset: Float32Array;
  private tailGlow: THREE.Sprite;
  private headlightMats: THREE.MeshStandardMaterial[] = [];
  private headlightsOn = 0.7;
  private roll = 0;
  private pitch = 0;
  private heave = 0;
  private steerDisplay = 0;
  private exhaustGlowMat: THREE.MeshStandardMaterial;
  readonly cabinCameraPos = new THREE.Vector3(0.36, 1.13, -0.02);
  readonly hoodCameraPos = new THREE.Vector3(0.0, 1.04, 1.2);
  private glassMesh!: THREE.Mesh;
  private roofMesh!: THREE.Mesh;
  private steeringWheel!: THREE.Group;
  private cockpitHood!: THREE.Mesh;
  private discMat!: THREE.MeshStandardMaterial;
  private rollVel = 0;
  private pitchVel = 0;
  private heaveVel = 0;
  damage = 0;

  constructor(preset: CarPreset = CARS[0]) {
    this.preset = preset;
    this.root.name = `${preset.name} ${preset.model}`;
    this.root.rotation.order = 'YXZ';
    this.root.scale.set(preset.bodyScale[0], preset.bodyScale[1], preset.bodyScale[2]);
    this.root.add(this.body);
    this.root.add(this.interiorGroup);

    const carbonTex = createCarbonTexture();
    carbonTex.repeat.set(4, 2);
    this.paintMat = new THREE.MeshPhysicalMaterial({
      color: PAINTS[preset.paint].hex,
      metalness: PAINTS[preset.paint].metalness,
      roughness: PAINTS[preset.paint].roughness,
      clearcoat: 1.0,
      clearcoatRoughness: 0.035,
      envMapIntensity: 1.35,
      side: THREE.FrontSide,
    });
    this.glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x0b141c,
      metalness: 0.92,
      roughness: 0.045,
      transparent: true,
      opacity: 0.72,
      clearcoat: 1,
      clearcoatRoughness: 0.02,
      envMapIntensity: 2.1,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.carbonMat = new THREE.MeshPhysicalMaterial({
      map: carbonTex,
      color: 0xffffff,
      metalness: 0.35,
      roughness: 0.32,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.05,
    });
    const rubber = new THREE.MeshStandardMaterial({ color: 0x0c0d0f, roughness: 0.86, metalness: 0.02, envMapIntensity: 0.5 });
    const rimMat = new THREE.MeshStandardMaterial({ color: preset.rimColor, metalness: 0.94, roughness: 0.26, envMapIntensity: 1.5 });
    const rimDark = new THREE.MeshStandardMaterial({ color: 0x17191d, metalness: 0.85, roughness: 0.36, envMapIntensity: 1.0 });
    const chrome = new THREE.MeshStandardMaterial({ color: 0xc8cdd3, metalness: 1.0, roughness: 0.12, envMapIntensity: 1.5 });
    const blackPlastic = new THREE.MeshStandardMaterial({ color: 0x0c0e10, roughness: 0.62, metalness: 0.12 });
    const caliperMat = new THREE.MeshStandardMaterial({ color: 0xc91d22, roughness: 0.34, metalness: 0.5, emissive: 0x2a0505, emissiveIntensity: 0.25 });
    const interiorDark = new THREE.MeshStandardMaterial({ color: 0x101113, roughness: 0.82, metalness: 0.05 });
    this.interiorMats.push(interiorDark);

    // ------------------------------------------------------------- Hull
    this.bodyBaseGeo = loftGeometry(HULL, 28, true);
    this.basePositions = (this.bodyBaseGeo.attributes.position as THREE.BufferAttribute).array.slice() as Float32Array;
    this.bodyPositions = this.bodyBaseGeo.attributes.position as unknown as Float32Array;
    this.damageOffset = new Float32Array(this.basePositions.length);
    this.bodyMesh = new THREE.Mesh(this.bodyBaseGeo, this.paintMat);
    this.bodyMesh.castShadow = true;
    this.bodyMesh.receiveShadow = true;
    this.body.add(this.bodyMesh);

    // ------------------------------------------------------------- Cabin glass & roof
    const cabinGeo = loftGeometry(CABIN, 26, true);
    const cabin = new THREE.Mesh(cabinGeo, this.glassMat);
    cabin.renderOrder = 2;
    this.glassMesh = cabin;
    this.body.add(cabin);
    const roof = new THREE.Mesh(roofStrip(0.14, 0.86, 14), this.paintMat);
    roof.castShadow = true;
    this.roofMesh = roof;
    this.body.add(roof);
    // pillars
    this.body.add(tube([[0.7, 0.85, 0.76], [0.63, 1.06, 0.5], [0.555, 1.235, 0.24], [0.54, 1.26, 0.12]], 0.036, this.paintMat));
    this.body.add(tube([[-0.7, 0.85, 0.76], [-0.63, 1.06, 0.5], [-0.555, 1.235, 0.24], [-0.54, 1.26, 0.12]], 0.036, this.paintMat));
    this.body.add(tube([[0.77, 0.85, -0.42], [0.64, 1.06, -0.42], [0.55, 1.245, -0.42]], 0.035, this.paintMat));
    this.body.add(tube([[-0.77, 0.85, -0.42], [-0.64, 1.06, -0.42], [-0.55, 1.245, -0.42]], 0.035, this.paintMat));
    this.body.add(tube([[0.74, 0.85, -1.12], [0.66, 1.02, -0.92], [0.55, 1.2, -0.66]], 0.043, this.paintMat));
    this.body.add(tube([[-0.74, 0.85, -1.12], [-0.66, 1.02, -0.92], [-0.55, 1.2, -0.66]], 0.043, this.paintMat));
    // window trim
    this.body.add(tube([[0.62, 0.845, 0.84], [0.72, 0.845, 0.3], [0.74, 0.845, -0.4], [0.66, 0.845, -1.16]], 0.016, blackPlastic));
    this.body.add(tube([[-0.62, 0.845, 0.84], [-0.72, 0.845, 0.3], [-0.74, 0.845, -0.4], [-0.66, 0.845, -1.16]], 0.016, blackPlastic));

    // ------------------------------------------------------------- Wheel arches
    const archMat = new THREE.MeshStandardMaterial({ color: 0x060708, roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
    for (const sx of [-1, 1]) {
      for (const wz of [FRONT_Z, REAR_Z]) {
        const arch = new THREE.Mesh(new THREE.CircleGeometry(0.425, 28, -0.08, Math.PI + 0.16), archMat);
        arch.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
        arch.position.set(sx * 0.922, WHEEL_R, wz);
        this.body.add(arch);
        const flare = new THREE.Mesh(new THREE.TorusGeometry(0.442, 0.06, 10, 30, Math.PI), this.paintMat);
        flare.rotation.y = Math.PI / 2;
        flare.position.set(sx * 0.935, WHEEL_R + 0.005, wz);
        flare.castShadow = true;
        this.body.add(flare);
        // small aero lip at the rear of each front flare
        const lip = box(0.06, 0.035, 0.3, this.carbonMat, sx * 0.955, 0.3, wz - 0.5);
        this.body.add(lip);
      }
      // side skirt
      this.body.add(box(0.055, 0.085, 2.02, this.carbonMat, sx * 0.915, 0.255, 0.02));
      // side vent blade behind front wheel
      this.body.add(box(0.018, 0.115, 0.33, blackPlastic, sx * 0.913, 0.68, 0.76));
      const ventAccent = box(0.022, 0.016, 0.31, this.paintMat, sx * 0.918, 0.742, 0.76);
      this.body.add(ventAccent);
      // door seams
      this.body.add(box(0.014, 0.43, 0.012, blackPlastic, sx * 0.904, 0.6, 0.47));
      this.body.add(box(0.014, 0.4, 0.012, blackPlastic, sx * 0.9, 0.59, -0.5));
      // door handle
      this.body.add(box(0.022, 0.028, 0.16, chrome, sx * 0.907, 0.715, -0.36));
    }

    // ------------------------------------------------------------- Underbody & aero
    this.body.add(box(1.62, 0.09, 3.9, blackPlastic, 0, 0.2, 0));
    // front splitter
    const splitter = box(1.88, 0.035, 0.46, this.carbonMat, 0, 0.215, 2.05);
    this.body.add(splitter);
    const splitterLip = box(1.94, 0.022, 0.08, this.carbonMat, 0, 0.2, 2.27);
    this.body.add(splitterLip);
    for (const sx of [-1, 1]) {
      const canard = box(0.26, 0.018, 0.22, this.carbonMat, sx * 0.82, 0.31, 2.16);
      canard.rotation.z = sx * -0.16;
      this.body.add(canard);
    }
    // front grille
    const grille = box(1.2, 0.2, 0.06, blackPlastic, 0, 0.43, 2.25);
    this.body.add(grille);
    for (let i = 0; i < 4; i++) this.body.add(box(1.12, 0.014, 0.075, chrome, 0, 0.36 + i * 0.045, 2.26));
    // side front intakes
    for (const sx of [-1, 1]) {
      const intake = box(0.32, 0.18, 0.07, blackPlastic, sx * 0.55, 0.45, 2.22);
      intake.rotation.y = sx * -0.32;
      this.body.add(intake);
      const fin = box(0.02, 0.17, 0.075, this.carbonMat, sx * 0.48, 0.45, 2.24);
      fin.rotation.y = sx * -0.32;
      this.body.add(fin);
    }

    // Hood vents
    for (const sx of [-1, 1]) {
      const vent = box(0.23, 0.014, 0.31, blackPlastic, sx * 0.3, 0.836, 0.98);
      vent.rotation.x = 0.075;
      this.body.add(vent);
      for (let k = 0; k < 3; k++) {
        const slat = box(0.21, 0.02, 0.018, this.carbonMat, sx * 0.3, 0.846 - k * 0.012, 0.89 + k * 0.085);
        slat.rotation.x = 0.075;
        this.body.add(slat);
      }
    }
    // hood crease lines
    for (const sx of [-1, 1]) {
      const crease = box(0.012, 0.012, 1.0, blackPlastic, sx * 0.55, 0.83, 1.42);
      crease.rotation.x = 0.125;
      this.body.add(crease);
    }

    // ------------------------------------------------------------- Headlights
    this.headMat = new THREE.MeshStandardMaterial({
      color: 0x1a2026,
      emissive: 0xeaf3ff,
      emissiveIntensity: 3.8,
      roughness: 0.18,
      metalness: 0.4,
      envMapIntensity: 1.4,
    });
    this.drlMat = new THREE.MeshBasicMaterial({ color: 0xe9f4ff, toneMapped: false });
    for (const sx of [-1, 1]) {
      const housing = box(0.44, 0.1, 0.24, blackPlastic, sx * 0.58, 0.64, 2.115);
      housing.rotation.set(-0.22, sx * -0.22, sx * -0.08);
      this.body.add(housing);
      const lens = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.052, 0.055), this.headMat);
      lens.position.set(sx * 0.59, 0.665, 2.19);
      lens.rotation.set(-0.22, sx * -0.22, sx * -0.08);
      this.body.add(lens);
      const drl = new THREE.Mesh(new THREE.BoxGeometry(0.37, 0.017, 0.028), this.drlMat);
      drl.position.set(sx * 0.585, 0.623, 2.225);
      drl.rotation.set(-0.22, sx * -0.22, sx * -0.08);
      this.body.add(drl);
      const inner = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.06, 0.06), this.headMat);
      inner.position.set(sx * 0.69, 0.662, 2.165);
      inner.rotation.set(-0.22, sx * -0.22, sx * -0.08);
      this.body.add(inner);
    }
    // headlight beams
    for (const sx of [-1, 1]) {
      const spot = new THREE.SpotLight(0xf2f6ff, 0, 95, 0.55, 0.65, 1.4);
      spot.position.set(sx * 0.56, 0.68, 2.1);
      spot.target.position.set(sx * 0.9, -0.4, 24);
      this.body.add(spot);
      this.body.add(spot.target);
      this.spots.push(spot);
    }

    // ------------------------------------------------------------- Tail
    this.tailMat = new THREE.MeshStandardMaterial({
      color: 0x240303,
      emissive: 0xff150b,
      emissiveIntensity: 3.0,
      roughness: 0.2,
      metalness: 0.25,
    });
    this.reverseMat = new THREE.MeshStandardMaterial({ color: 0x292929, emissive: 0xffffff, emissiveIntensity: 0.12, roughness: 0.3 });
    // dark rear valance with a modern slim L-shaped light signature
    this.body.add(box(1.56, 0.38, 0.055, new THREE.MeshStandardMaterial({ color: 0x0a0b0d, roughness: 0.52, metalness: 0.25 }), 0, 0.49, -2.248));
    const tailHousing = box(1.68, 0.2, 0.08, blackPlastic, 0, 0.75, -2.225);
    this.body.add(tailHousing);
    // tail lamp signature varies by model: quad round lamps or a horizontal LED bar
    const ringMat = new THREE.MeshStandardMaterial({ color: 0x2a0808, emissive: 0xd3140b, emissiveIntensity: 1.1, roughness: 0.28, metalness: 0.35 });
    if (preset.tail === 'quad') {
      for (const x of [-0.57, -0.37, 0.37, 0.57]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.078, 0.018, 10, 28), ringMat);
        ring.position.set(x, 0.752, -2.272);
        this.body.add(ring);
        const lens = new THREE.Mesh(new THREE.CircleGeometry(0.064, 24), this.tailMat);
        lens.position.set(x, 0.752, -2.276);
        lens.rotation.y = Math.PI;
        this.body.add(lens);
        const cap = new THREE.Mesh(new THREE.CircleGeometry(0.022, 16), new THREE.MeshBasicMaterial({ color: 0xffb08a, toneMapped: false }));
        cap.position.set(x, 0.752, -2.279);
        cap.rotation.y = Math.PI;
        this.body.add(cap);
      }
    } else {
      this.body.add(box(1.46, 0.038, 0.035, this.tailMat, 0, 0.752, -2.272));
      for (const sx of [-1, 1]) {
        this.body.add(box(0.3, 0.085, 0.045, this.tailMat, sx * 0.62, 0.752, -2.27));
        this.body.add(box(0.035, 0.13, 0.045, this.tailMat, sx * 0.8, 0.73, -2.27));
      }
    }
    for (const sx of [-1, 1]) {
      const rev = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.024, 0.03), this.reverseMat);
      rev.position.set(sx * 0.25, 0.655, -2.278);
      this.body.add(rev);
    }
    const badgeTex = badgeTexture(preset.badge[0], preset.badge[1]);
    const badgeMat = new THREE.MeshStandardMaterial({ map: badgeTex, transparent: true, roughness: 0.4, metalness: 0.35, emissive: 0xffffff, emissiveMap: badgeTex, emissiveIntensity: 0.12 });
    const badge = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.087), badgeMat);
    badge.position.set(0, 0.752, -2.274);
    badge.rotation.y = Math.PI;
    this.body.add(badge);
    // rear mesh grille
    for (let i = 0; i < 5; i++) this.body.add(box(1.24, 0.013, 0.03, new THREE.MeshStandardMaterial({ color: 0x1e2126, roughness: 0.4, metalness: 0.6 }), 0, 0.57 - i * 0.036, -2.285));
    // plate
    const plateMat = new THREE.MeshStandardMaterial({ map: plateTexture('SAKURA · 01'), roughness: 0.5, metalness: 0.1 });
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.105), plateMat);
    plate.position.set(0, 0.49, -2.282);
    plate.rotation.y = Math.PI;
    this.body.add(plate);
    // badge accent above the valance
    this.body.add(box(0.2, 0.022, 0.025, chrome, 0, 0.84, -2.27));

    // diffuser
    const diff = box(1.64, 0.055, 0.5, this.carbonMat, 0, 0.24, -2.08);
    diff.rotation.x = -0.3;
    this.body.add(diff);
    for (const x of [-0.62, -0.32, 0, 0.32, 0.62]) {
      const fin = box(0.022, 0.2, 0.44, this.carbonMat, x, 0.25, -2.13);
      fin.rotation.x = -0.16;
      this.body.add(fin);
    }
    // exhausts
    const exhaustMat = new THREE.MeshStandardMaterial({ color: 0x6f6d68, metalness: 0.95, roughness: 0.26, envMapIntensity: 1.2 });
    const exhaustInner = new THREE.MeshStandardMaterial({ color: 0x080808, roughness: 0.8, emissive: 0xff4a10, emissiveIntensity: 0.0 });
    this.exhaustGlowMat = exhaustInner;
    for (const x of [-0.34, 0.34]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.074, 0.22, 18, 1, true), exhaustMat);
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(x, 0.33, -2.24);
      this.body.add(pipe);
      const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.04, 14), exhaustInner);
      inner.rotation.x = Math.PI / 2;
      inner.position.set(x, 0.33, -2.32);
      this.body.add(inner);
    }

    // model-specific rear wing
    if (preset.wing === 'hoop') {
      const wing = box(1.86, 0.052, 0.34, this.carbonMat, 0, 1.14, -1.95);
      wing.rotation.x = 0.12;
      this.body.add(wing);
      const wingTop = box(1.7, 0.018, 0.26, this.paintMat, 0, 1.172, -1.968);
      wingTop.rotation.x = 0.12;
      this.body.add(wingTop);
      for (const sx of [-1, 1]) {
        this.body.add(box(0.026, 0.2, 0.42, this.carbonMat, sx * 0.93, 1.13, -1.95));
        const strut = tube([[sx * 0.5, 0.845, -1.84], [sx * 0.5, 0.99, -1.88], [sx * 0.5, 1.15, -1.95]], 0.026, this.carbonMat);
        this.body.add(strut);
      }
    } else if (preset.wing === 'touring') {
      const wing = box(1.74, 0.06, 0.3, this.carbonMat, 0, 1.15, -1.95);
      wing.rotation.x = 0.08;
      this.body.add(wing);
      for (const sx of [-1, 1]) {
        this.body.add(box(0.026, 0.26, 0.36, this.carbonMat, sx * 0.87, 1.08, -1.95));
        this.body.add(box(0.1, 0.3, 0.16, this.carbonMat, sx * 0.62, 0.98, -1.92));
      }
      this.body.add(box(1.48, 0.03, 0.08, this.paintMat, 0, 0.98, -1.92));
    } else if (preset.wing === 'swan') {
      const wing = box(1.7, 0.04, 0.25, this.carbonMat, 0, 1.04, -1.95);
      wing.rotation.x = 0.1;
      this.body.add(wing);
      for (const sx of [-1, 1]) {
        this.body.add(box(0.022, 0.13, 0.3, this.carbonMat, sx * 0.85, 1.035, -1.95));
        this.body.add(tube([[sx * 0.38, 0.85, -1.7], [sx * 0.42, 0.96, -1.82], [sx * 0.42, 1.05, -1.93]], 0.02, this.carbonMat));
      }
    }

    // mirrors
    for (const sx of [-1, 1]) {
      const stalk = tube([[sx * 0.79, 0.845, 0.58], [sx * 0.9, 0.895, 0.56], [sx * 0.96, 0.92, 0.54]], 0.021, this.carbonMat);
      this.body.add(stalk);
      const pod = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), this.paintMat);
      pod.scale.set(0.075, 0.055, 0.11);
      pod.position.set(sx * 0.975, 0.93, 0.535);
      pod.castShadow = true;
      this.body.add(pod);
      const mirror = new THREE.Mesh(new THREE.CircleGeometry(0.004, 8), chrome);
      mirror.scale.set(20, 10, 1);
      mirror.position.set(sx * 0.975, 0.925, 0.425);
      mirror.rotation.y = Math.PI;
      this.body.add(mirror);
    }

    // wiper
    this.body.add(tube([[-0.12, 0.875, 0.82], [0.2, 0.99, 0.67], [0.42, 1.03, 0.59]], 0.011, blackPlastic));

    // ------------------------------------------------------------- Interior
    // floor, dash, console
    this.interiorGroup.add(box(1.48, 0.06, 1.75, interiorDark, 0, 0.72, -0.18));
    const dash = box(1.42, 0.24, 0.34, interiorDark, 0, 0.87, 0.55);
    dash.rotation.x = 0.1;
    this.interiorGroup.add(dash);
    const dashInset = box(0.44, 0.12, 0.02, new THREE.MeshStandardMaterial({ color: 0x05070a, emissive: 0x3f94ff, emissiveIntensity: 0.6, roughness: 0.2 }), 0.36, 0.92, 0.39);
    dashInset.rotation.x = 0.1;
    this.interiorGroup.add(dashInset);
    this.interiorGroup.add(box(0.22, 0.36, 1.0, interiorDark, 0, 0.84, 0.0));
    // seats
    const seatMat = new THREE.MeshStandardMaterial({ color: 0x17181b, roughness: 0.72, metalness: 0.05 });
    const bolsterMat = new THREE.MeshStandardMaterial({ color: 0x5a1015, roughness: 0.68, metalness: 0.05 });
    for (const sx of [0.36, -0.36]) {
      const cushion = box(0.5, 0.12, 0.56, seatMat, sx, 0.83, -0.22);
      cushion.rotation.x = -0.1;
      this.interiorGroup.add(cushion);
      const back = box(0.46, 0.52, 0.12, seatMat, sx, 0.95, -0.52);
      back.rotation.x = -0.2;
      this.interiorGroup.add(back);
      for (const bx of [-0.26, 0.26]) {
        const bolster = box(0.075, 0.62, 0.18, bolsterMat, sx + bx, 0.94, -0.47);
        bolster.rotation.x = -0.18;
        this.interiorGroup.add(bolster);
      }
      const headrest = box(0.22, 0.16, 0.1, seatMat, sx, 1.15, -0.6);
      headrest.rotation.x = -0.2;
      this.interiorGroup.add(headrest);
    }
    // steering wheel (pivots with the steering input)
    this.steeringWheel = new THREE.Group();
    this.steeringWheel.position.set(0.36, 0.96, 0.23);
    this.steeringWheel.rotation.x = -0.28;
    this.interiorGroup.add(this.steeringWheel);
    const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.02, 10, 28), interiorDark);
    this.steeringWheel.add(wheelRim);
    const spokeMat = new THREE.MeshStandardMaterial({ color: 0xa3a8ae, metalness: 0.8, roughness: 0.3 });
    for (let k = 0; k < 3; k++) {
      const ang = (k * Math.PI * 2) / 3 + 0.5;
      const spoke = box(0.016, 0.145, 0.022, spokeMat, 0, 0, 0);
      spoke.rotation.z = ang;
      spoke.position.set(Math.sin(ang) * 0.07, Math.cos(ang) * 0.07, 0);
      this.steeringWheel.add(spoke);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.05, 0.04, 18), interiorDark);
    hub.rotation.x = Math.PI / 2;
    this.steeringWheel.add(hub);
    const horn = new THREE.Mesh(new THREE.CircleGeometry(0.03, 16), new THREE.MeshStandardMaterial({ color: 0xd9a11a, metalness: 0.6, roughness: 0.3 }));
    horn.position.z = 0.023;
    this.steeringWheel.add(horn);

    // ------------------------------------------------------------- Wheels
    const discTex = discTexture();
    const discMat = new THREE.MeshStandardMaterial({ map: discTex, color: 0xb8bcc2, metalness: 0.82, roughness: 0.34, envMapIntensity: 1.2, emissive: 0xff4a12, emissiveIntensity: 0 });
    this.discMat = discMat;
    for (let i = 0; i < 4; i++) {
      const isFront = i < 2;
      const left = i % 2 === 0;
      const side = left ? 1 : -1;
      const wz = isFront ? FRONT_Z : REAR_Z;
      const wRoot = new THREE.Group();
      wRoot.position.set(side * HALF_TRACK, WHEEL_R, wz);
      const steer = new THREE.Group();
      wRoot.add(steer);
      const spin = new THREE.Group();
      steer.add(spin);

      // tyre via lathe profile (built around Y then rotated to X axis)
      const prof: [number, number][] = [
        [0.225, -0.128],
        [0.27, -0.142],
        [0.315, -0.134],
        [0.34, -0.108],
        [0.35, -0.062],
        [0.352, 0.0],
        [0.35, 0.062],
        [0.34, 0.108],
        [0.315, 0.134],
        [0.27, 0.142],
        [0.225, 0.128],
      ];
      const lathe = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 56);
      lathe.rotateZ(Math.PI / 2);
      const tyre = new THREE.Mesh(lathe, rubber);
      tyre.castShadow = true;
      tyre.receiveShadow = true;
      spin.add(tyre);

      // tread blocks
      const blocks: THREE.BufferGeometry[] = [];
      const blockRows = [-0.075, 0, 0.075];
      for (let row = 0; row < 3; row++) {
        for (let k = 0; k < 36; k++) {
          const a = (k / 36) * Math.PI * 2 + row * 0.06;
          const b = new THREE.BoxGeometry(0.064, 0.012, 0.058);
          b.rotateX(a);
          b.translate(blockRows[row], Math.cos(a) * 0.3535, Math.sin(a) * 0.3535);
          blocks.push(b);
        }
      }
      const tread = new THREE.Mesh(mergeGeometries(blocks, false)!, new THREE.MeshStandardMaterial({ color: 0x0d0e10, roughness: 0.92, metalness: 0.0 }));
      spin.add(tread);

      // sidewall lettering (subtle ring)
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.287, 0.005, 6, 56), new THREE.MeshStandardMaterial({ color: 0x222326, roughness: 0.7 }));
      ring.rotation.y = Math.PI / 2;
      ring.position.x = side * 0.136;
      spin.add(ring);

      // rim barrel & lip
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.236, 0.236, 0.225, 40, 1, true), rimDark);
      barrel.rotation.z = Math.PI / 2;
      barrel.material.side = THREE.DoubleSide;
      spin.add(barrel);
      const lip = new THREE.Mesh(new THREE.TorusGeometry(0.236, 0.017, 10, 48), rimMat);
      lip.rotation.y = Math.PI / 2;
      lip.position.x = side * 0.12;
      spin.add(lip);
      const innerLip = lip.clone();
      innerLip.position.x = -side * 0.12;
      spin.add(innerLip);
      // spokes: 5 twin pairs
      for (let k = 0; k < 5; k++) {
        for (const off of [-0.085, 0.085]) {
          const ang = (k / 5) * Math.PI * 2 + off;
          const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.19, 0.032), rimMat);
          spoke.position.set(side * 0.095, Math.cos(ang) * 0.142, Math.sin(ang) * 0.142);
          spoke.rotation.x = ang;
          // slim spokes taper visually toward the rim
          spin.add(spoke);
        }
      }
      // hub & cap
      const hubMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.08, 0.045, 24), rimMat);
      hubMesh.rotation.z = Math.PI / 2;
      hubMesh.position.x = side * 0.1;
      spin.add(hubMesh);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.04, 0.02, 20), new THREE.MeshStandardMaterial({ color: 0xb21b1b, metalness: 0.5, roughness: 0.3 }));
      cap.rotation.z = Math.PI / 2;
      cap.position.x = side * 0.128;
      spin.add(cap);
      for (let k = 0; k < 5; k++) {
        const ang = (k / 5) * Math.PI * 2;
        const lug = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.03, 6), chrome);
        lug.rotation.z = Math.PI / 2;
        lug.position.set(side * 0.12, Math.cos(ang) * 0.056, Math.sin(ang) * 0.056);
        spin.add(lug);
      }
      // brake disc
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.205, 0.026, 36), discMat);
      disc.rotation.z = Math.PI / 2;
      disc.position.x = side * 0.035;
      spin.add(disc);
      // caliper (does not spin)
      const caliper = box(0.085, 0.18, 0.105, caliperMat, side * 0.052, 0.075, -0.135);
      caliper.rotation.x = 0.35;
      steer.add(caliper);

      this.root.add(wRoot);
      this.wheels.push({ root: wRoot, steer, spin, side, isFront, baseY: WHEEL_R });
    }

    // hood section shown from inside the cabin so the cockpit view has a real bonnet out front
    const hoodStations = HULL.filter((st) => st.z >= 0.95);
    this.cockpitHood = new THREE.Mesh(loftGeometry(hoodStations, 24, false), this.paintMat);
    this.cockpitHood.visible = false;
    this.cockpitHood.castShadow = true;
    this.interiorGroup.add(this.cockpitHood);

    // pre-create soft tail glow sprite
    this.tailGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: createGlowTexture('rgba(255,255,255,0.95)', 'rgba(255,70,36,0.5)'),
        color: 0xff3a18,
        transparent: true,
        opacity: 0.28,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.tailGlow.scale.set(2.5, 0.9, 1);
    this.tailGlow.position.set(0, 0.75, -2.34);
    this.body.add(this.tailGlow);
  }

  setPaint(id: PaintId): void {
    const p = PAINTS[id];
    this.paintMat.color.set(p.hex);
    this.paintMat.metalness = p.metalness;
    this.paintMat.roughness = p.roughness;
    this.paintMat.needsUpdate = true;
  }

  setHeadlights(level: number): void {
    this.headlightsOn = THREE.MathUtils.clamp(level, 0, 1);
    this.headMat.emissiveIntensity = 0.25 + this.headlightsOn * 5.5;
    this.drlMat.color.setRGB(0.85 + 0.15 * this.headlightsOn, 0.92 + 0.08 * this.headlightsOn, 1.0 * Math.max(0.55, this.headlightsOn));
    for (const s of this.spots) s.intensity = this.headlightsOn * 850;
  }

  applyDamage(localPoint: THREE.Vector3, strength: number, direction: THREE.Vector3): void {
    // deform hull vertices near the impact point
    const positions = this.bodyBaseGeo.attributes.position as THREE.BufferAttribute;
    const arr = positions.array as Float32Array;
    const radius = 0.55 + Math.min(strength, 0.5);
    const dir = direction.clone().normalize();
    let changed = false;
    for (let i = 0; i < arr.length; i += 3) {
      const bx = this.basePositions[i];
      const by = this.basePositions[i + 1];
      const bz = this.basePositions[i + 2];
      const d = Math.hypot(bx - localPoint.x, by - localPoint.y, bz - localPoint.z);
      if (d < radius) {
        const f = Math.pow(1 - d / radius, 2) * Math.min(0.32, 0.045 + strength * 0.28);
        this.damageOffset[i] = THREE.MathUtils.clamp(this.damageOffset[i] - dir.x * f, -0.24, 0.24);
        this.damageOffset[i + 1] = THREE.MathUtils.clamp(this.damageOffset[i + 1] - dir.y * f, -0.18, 0.18);
        this.damageOffset[i + 2] = THREE.MathUtils.clamp(this.damageOffset[i + 2] - dir.z * f, -0.24, 0.24);
        changed = true;
      }
    }
    if (changed) {
      for (let i = 0; i < arr.length; i++) {
        arr[i] = this.basePositions[i] + this.damageOffset[i];
        if (i % 3 !== 1 && i % 3 !== 0) continue;
      }
      positions.needsUpdate = true;
      this.bodyBaseGeo.computeVertexNormals();
      this.damage = Math.min(1, this.damage + strength * 0.8);
      this.paintMat.roughness = Math.min(0.7, PAINTS.rosso.roughness + this.damage * 0.35);
    }
  }

  resetDamage(): void {
    const positions = this.bodyBaseGeo.attributes.position as THREE.BufferAttribute;
    const arr = positions.array as Float32Array;
    arr.set(this.basePositions);
    positions.needsUpdate = true;
    this.bodyBaseGeo.computeVertexNormals();
    this.damageOffset.fill(0);
    this.damage = 0;
  }

  update(t: Telemetry, dt: number, cameraMode = 'chase'): void {
    this.root.position.set(t.pos.x, t.pos.y, t.pos.z);
    this.root.rotation.y = t.yaw;
    this.root.rotation.x = -THREE.MathUtils.clamp(Math.atan(t.grade ?? 0), -0.24, 0.24);

    // Body motion: spring-damper roll, pitch and heave driven by real accelerations
    const targetRoll = THREE.MathUtils.clamp(-t.lateralG * 0.0137 - t.yawRate * 0.011, -0.068, 0.068);
    const targetPitch = THREE.MathUtils.clamp(-t.longitudinalG * 0.0128 - (t.brake > 0.45 ? 0.0045 : 0), -0.06, 0.064);
    const h = Math.min(dt, 1 / 45);
    this.rollVel += ((targetRoll - this.roll) * 150 - this.rollVel * 16) * h;
    this.roll = THREE.MathUtils.clamp(this.roll + this.rollVel * h, -0.085, 0.085);
    this.pitchVel += ((targetPitch - this.pitch) * 165 - this.pitchVel * 17.5) * h;
    this.pitch = THREE.MathUtils.clamp(this.pitch + this.pitchVel * h, -0.08, 0.085);
    const targetHeave = THREE.MathUtils.clamp((t.speedMs > 2 ? -Math.abs(t.lateralG) * 0.012 : 0), -0.025, 0);
    this.heaveVel += ((targetHeave - this.heave) * 200 - this.heaveVel * 24) * h;
    this.heave = THREE.MathUtils.clamp(this.heave + this.heaveVel * h, -0.032, 0.03);
    this.body.rotation.z = this.roll;
    this.body.rotation.x = this.pitch;
    this.body.position.y = this.heave;
    this.interiorGroup.rotation.z = this.roll;
    this.interiorGroup.rotation.x = this.pitch;
    this.interiorGroup.position.y = this.heave;

    // Wheels: suspension travel, steering, spin
    const steerTarget = t.steerAngle;
    this.steerDisplay += (steerTarget - this.steerDisplay) * Math.min(1, dt * 20);
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      const wt = t.wheels[i];
      w.root.position.y = w.baseY + (wt ? wt.travel : 0);
      w.steer.rotation.y = w.isFront ? this.steerDisplay : 0;
      w.spin.rotation.x = wt ? wt.rotation : 0;
    }
    this.steeringWheel.rotation.z = -t.steer * 2.1;

    // Brake + reverse lights
    this.tailMat.emissiveIntensity = t.brake > 0.05 ? 6.0 : 3.0;
    const brakeHeat = THREE.MathUtils.clamp(t.brake * Math.min(1, t.speedMs / 32), 0, 1);
    this.discMat.emissiveIntensity = 0.03 + brakeHeat * 2.3;
    this.reverseMat.emissiveIntensity = t.gear < 0 ? 3.5 : 0.08;
    this.tailGlow.material.opacity = t.brake > 0.05 ? 0.72 : 0.26;
    this.tailGlow.scale.set(t.brake > 0.05 ? 3.0 : 2.5, t.brake > 0.05 ? 1.05 : 0.9, 1);
    this.exhaustGlowMat.emissiveIntensity = t.shiftFlash > 0 ? 3.5 : t.throttle > 0.8 && t.rpm > 6200 ? 1.1 : 0.1;

    // In cockpit view the roof and windscreen would block the eye-level camera, so hide them.
    const cockpit = cameraMode === 'cockpit';
    this.body.visible = !cockpit;
    this.interiorGroup.visible = true;
    this.cockpitHood.visible = cockpit;
  }
}
