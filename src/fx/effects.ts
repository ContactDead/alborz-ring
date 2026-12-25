import * as THREE from 'three';
import { createSmokeTexture } from '../textures';
import type { Telemetry } from '../types';
import { CAR_SPEC } from '../vehicle/physics';

interface Particle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  s0: number;
  s1: number;
  a0: number;
  r: number;
  g: number;
  b: number;
  drag: number;
  gravity: number;
  spin: number;
}

const particleVert = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
attribute vec3 aColor;
uniform float uPixelScale;
varying float vAlpha;
varying vec3 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aSize * uPixelScale / max(0.15, -mv.z), 1.0, 900.0);
  vAlpha = aAlpha;
  vColor = aColor;
}
`;

const particleFrag = /* glsl */ `
precision highp float;
uniform sampler2D uMap;
uniform float uSoft;
varying float vAlpha;
varying vec3 vColor;
void main() {
  vec4 t = texture2D(uMap, gl_PointCoord);
  float a = t.a * vAlpha;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vColor * t.rgb, a);
}
`;

class ParticlePool {
  readonly points: THREE.Points;
  readonly material: THREE.ShaderMaterial;
  private parts: Particle[] = [];
  private posAttr: THREE.BufferAttribute;
  private sizeAttr: THREE.BufferAttribute;
  private alphaAttr: THREE.BufferAttribute;
  private colorAttr: THREE.BufferAttribute;
  private cursor = 0;

  constructor(
    private capacity: number,
    map: THREE.Texture,
    additive: boolean,
    private pixelScaleRef: { value: number },
  ) {
    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3);
    this.sizeAttr = new THREE.BufferAttribute(new Float32Array(capacity), 1);
    this.alphaAttr = new THREE.BufferAttribute(new Float32Array(capacity), 1);
    this.colorAttr = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.sizeAttr.setUsage(THREE.DynamicDrawUsage);
    this.alphaAttr.setUsage(THREE.DynamicDrawUsage);
    this.colorAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.posAttr);
    geo.setAttribute('aSize', this.sizeAttr);
    geo.setAttribute('aAlpha', this.alphaAttr);
    geo.setAttribute('aColor', this.colorAttr);
    this.material = new THREE.ShaderMaterial({
      vertexShader: particleVert,
      fragmentShader: particleFrag,
      uniforms: {
        uMap: { value: map },
        uPixelScale: pixelScaleRef as unknown as { value: number },
        uSoft: { value: 1 },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 8 : 7;
    for (let i = 0; i < capacity; i++) {
      this.parts.push({
        active: false, x: 0, y: -100, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 1, s0: 1, s1: 1, a0: 1, r: 1, g: 1, b: 1, drag: 0, gravity: 0, spin: 0,
      });
    }
  }

  spawn(
    x: number, y: number, z: number,
    vx: number, vy: number, vz: number,
    life: number, s0: number, s1: number, a0: number,
    r: number, g: number, b: number, drag = 1.5, gravity = 0,
  ): void {
    let p = this.parts[this.cursor];
    for (let k = 0; k < this.capacity; k++) {
      const idx = (this.cursor + k) % this.capacity;
      if (!this.parts[idx].active) {
        p = this.parts[idx];
        this.cursor = idx;
        break;
      }
    }
    p.active = true;
    p.x = x; p.y = y; p.z = z;
    p.vx = vx; p.vy = vy; p.vz = vz;
    p.life = 0; p.maxLife = life;
    p.s0 = s0; p.s1 = s1; p.a0 = a0;
    p.r = r; p.g = g; p.b = b;
    p.drag = drag; p.gravity = gravity;
  }

  update(dt: number): void {
    const pos = this.posAttr.array as Float32Array;
    const size = this.sizeAttr.array as Float32Array;
    const alpha = this.alphaAttr.array as Float32Array;
    const col = this.colorAttr.array as Float32Array;
    for (let i = 0; i < this.capacity; i++) {
      const p = this.parts[i];
      if (!p.active) {
        alpha[i] = 0;
        pos[i * 3 + 1] = -100;
        continue;
      }
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        alpha[i] = 0;
        pos[i * 3 + 1] = -100;
        continue;
      }
      const f = Math.exp(-p.drag * dt);
      p.vx *= f;
      p.vz *= f;
      p.vy = p.vy * f + p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const t = p.life / p.maxLife;
      pos[i * 3] = p.x;
      pos[i * 3 + 1] = p.y;
      pos[i * 3 + 2] = p.z;
      size[i] = p.s0 + (p.s1 - p.s0) * Math.sin(Math.min(1, t) * Math.PI * 0.5);
      alpha[i] = p.a0 * Math.pow(1 - t, 1.35) * Math.min(1, t * 9);
      col[i * 3] = p.r;
      col[i * 3 + 1] = p.g;
      col[i * 3 + 2] = p.b;
    }
    this.posAttr.needsUpdate = true;
    this.sizeAttr.needsUpdate = true;
    this.alphaAttr.needsUpdate = true;
    this.colorAttr.needsUpdate = true;
  }
}

function rainTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 64, 64);
  const g = ctx.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.35, 'rgba(210,225,240,0.28)');
  g.addColorStop(0.85, 'rgba(235,244,255,0.75)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(28, 0, 7, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function petalTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 64, 64);
  const g = ctx.createLinearGradient(10, 8, 54, 58);
  g.addColorStop(0, '#fff4f8');
  g.addColorStop(0.45, '#ffd1e2');
  g.addColorStop(1, '#f58bb4');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(32, 6);
  ctx.bezierCurveTo(52, 8, 60, 30, 40, 46);
  ctx.bezierCurveTo(36, 50, 34, 54, 32, 58);
  ctx.bezierCurveTo(30, 54, 28, 50, 24, 46);
  ctx.bezierCurveTo(4, 30, 12, 8, 32, 6);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(210,80,120,0.35)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(32, 14);
  ctx.lineTo(32, 50);
  ctx.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Effects {
  readonly group = new THREE.Group();
  private smoke: ParticlePool;
  private sparks: ParticlePool;
  private spray: ParticlePool;
  private rainPool: ParticlePool;
  private rainPoints: THREE.Points;
  private rainPos: Float32Array;
  private rainVel: Float32Array;
  private rainCount = 1400;
  private petalPoints!: THREE.Points;
  private petalPos!: Float32Array;
  private petalMeta!: Float32Array;
  private petalCount = 300;
  private age = 0;
  private skidMesh: THREE.Mesh;
  private skidPos: Float32Array;
  private skidGeom: THREE.BufferGeometry;
  private skidMax = 1600;
  private skidCursor = 0;
  private skidCount = 0;
  private skidLast: { active: boolean; x: number; z: number }[] = [
    { active: false, x: 0, z: 0 },
    { active: false, x: 0, z: 0 },
    { active: false, x: 0, z: 0 },
    { active: false, x: 0, z: 0 },
  ];
  private smokeAcc = 0;
  private sprayAcc = 0;
  private pixelScale = { value: 800 };
  private wetness = 0;
  private quality = 'high';

  constructor(scene: THREE.Scene) {
    const smokeTex = createSmokeTexture();
    const glow = (() => {
      const c = document.createElement('canvas');
      c.width = 64; c.height = 64;
      const ctx = c.getContext('2d')!;
      const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.25, 'rgba(255,220,160,0.85)');
      g.addColorStop(0.65, 'rgba(255,120,30,0.25)');
      g.addColorStop(1, 'rgba(255,80,10,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 64, 64);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    })();

    this.smoke = new ParticlePool(300, smokeTex, false, this.pixelScale);
    this.sparks = new ParticlePool(220, glow, true, this.pixelScale);
    this.spray = new ParticlePool(220, smokeTex, false, this.pixelScale);
    this.rainPool = new ParticlePool(20, rainTexture(), false, this.pixelScale);

    // Rain streaks
    this.rainPos = new Float32Array(this.rainCount * 3);
    this.rainVel = new Float32Array(this.rainCount * 3);
    for (let i = 0; i < this.rainCount; i++) {
      this.rainPos[i * 3] = (Math.random() - 0.5) * 56;
      this.rainPos[i * 3 + 1] = Math.random() * 26;
      this.rainPos[i * 3 + 2] = (Math.random() - 0.5) * 56;
      this.rainVel[i * 3] = (Math.random() - 0.5) * 2.5;
      this.rainVel[i * 3 + 1] = -22 - Math.random() * 9;
      this.rainVel[i * 3 + 2] = 1.2 + Math.random() * 2.5;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3));
    const rainMat = new THREE.PointsMaterial({
      map: rainTexture(),
      size: 0.85,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      color: 0xcfe2ff,
      blending: THREE.NormalBlending,
    });
    this.rainPoints = new THREE.Points(rainGeo, rainMat);
    this.rainPoints.frustumCulled = false;
    this.rainPoints.visible = false;
    this.rainPoints.renderOrder = 9;

    // Sakura petals drifting on the wind around the camera
    this.petalPos = new Float32Array(this.petalCount * 3);
    this.petalMeta = new Float32Array(this.petalCount * 3);
    for (let i = 0; i < this.petalCount; i++) {
      this.petalPos[i * 3] = (Math.random() - 0.5) * 70;
      this.petalPos[i * 3 + 1] = Math.random() * 22;
      this.petalPos[i * 3 + 2] = (Math.random() - 0.5) * 70;
      this.petalMeta[i * 3] = 0.55 + Math.random() * 0.85;
      this.petalMeta[i * 3 + 1] = Math.random() * Math.PI * 2;
      this.petalMeta[i * 3 + 2] = 0.6 + Math.random() * 1.2;
    }
    const petalGeo = new THREE.BufferGeometry();
    const petalAttr = new THREE.BufferAttribute(this.petalPos, 3);
    petalAttr.setUsage(THREE.DynamicDrawUsage);
    petalGeo.setAttribute('position', petalAttr);
    const petalMat = new THREE.PointsMaterial({
      map: petalTexture(),
      size: 0.24,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      color: 0xffc9df,
      alphaTest: 0.04,
    });
    this.petalPoints = new THREE.Points(petalGeo, petalMat);
    this.petalPoints.frustumCulled = false;
    this.petalPoints.renderOrder = 6;

    // Skid marks
    this.skidPos = new Float32Array(this.skidMax * 4 * 3);
    for (let i = 0; i < this.skidPos.length; i += 3) {
      this.skidPos[i] = 0;
      this.skidPos[i + 1] = -50;
      this.skidPos[i + 2] = 0;
    }
    const idx: number[] = [];
    for (let i = 0; i < this.skidMax; i++) {
      const a = i * 4;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    this.skidGeom = new THREE.BufferGeometry();
    const attr = new THREE.BufferAttribute(this.skidPos, 3);
    attr.setUsage(THREE.DynamicDrawUsage);
    this.skidGeom.setAttribute('position', attr);
    this.skidGeom.setIndex(idx);
    this.skidGeom.setDrawRange(0, 0);
    const skidMat = new THREE.MeshBasicMaterial({
      color: 0x070707,
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
      side: THREE.DoubleSide,
    });
    this.skidMesh = new THREE.Mesh(this.skidGeom, skidMat);
    this.skidMesh.frustumCulled = false;
    this.skidMesh.renderOrder = 2;

    this.group.add(this.smoke.points, this.sparks.points, this.spray.points, this.rainPoints, this.petalPoints, this.skidMesh);
    scene.add(this.group);
  }

  setQuality(q: string): void {
    this.quality = q;
    this.rainPoints.visible = false;
  }

  setWetness(w: number): void {
    this.wetness = w;
  }

  setPixelScale(height: number, fovDeg: number, dpr: number): void {
    this.pixelScale.value = (height * dpr * 0.5) / Math.tan(THREE.MathUtils.degToRad(fovDeg) * 0.5);
  }

  reset(): void {
    this.skidLast.forEach((s) => (s.active = false));
  }

  spawnImpact(point: THREE.Vector3, strength: number, surface: 'road' | 'curb' | 'grass'): void {
    const count = Math.floor(24 + strength * 70);
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const sp = (2 + Math.random() * 9) * (0.4 + strength);
      this.sparks.spawn(
        point.x, point.y + Math.random() * 0.15, point.z,
        Math.cos(ang) * sp, 1 + Math.random() * 5.5 * strength, Math.sin(ang) * sp,
        0.32 + Math.random() * 0.5, 0.07 + Math.random() * 0.1, 0.02,
        1, 1.0, 0.62 + Math.random() * 0.25, 0.22,
        0.7, -15,
      );
    }
    const dustCount = Math.floor(10 + strength * 24);
    for (let i = 0; i < dustCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const sp = Math.random() * 2.5;
      this.spray.spawn(
        point.x + (Math.random() - 0.5) * 0.5, 0.3 + Math.random() * 0.3, point.z + (Math.random() - 0.5) * 0.5,
        Math.cos(ang) * sp, 0.6 + Math.random() * 1.4, Math.sin(ang) * sp,
        1.0 + Math.random() * 1.4, 0.4, 2.0 + Math.random() * 1.5, 0.22,
        surface === 'grass' ? 0.6 : 0.5, surface === 'grass' ? 0.52 : 0.48, surface === 'grass' ? 0.36 : 0.44,
        1.2, 0.25,
      );
    }
  }

  private addSkid(x1: number, z1: number, x2: number, z2: number, y: number): void {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (len < 0.05 || len > 6) return;
    const nx = -dz / len;
    const nz = dx / len;
    const w = 0.135;
    const base = this.skidCursor * 12;
    const arr = this.skidPos;
    arr[base] = x1 + nx * w; arr[base + 1] = y; arr[base + 2] = z1 + nz * w;
    arr[base + 3] = x1 - nx * w; arr[base + 4] = y; arr[base + 5] = z1 - nz * w;
    arr[base + 6] = x2 + nx * w; arr[base + 7] = y; arr[base + 8] = z2 + nz * w;
    arr[base + 9] = x2 - nx * w; arr[base + 10] = y; arr[base + 11] = z2 - nz * w;
    this.skidCursor = (this.skidCursor + 1) % this.skidMax;
    this.skidCount = Math.min(this.skidMax, this.skidCount + 1);
    this.skidGeom.setDrawRange(0, this.skidCount * 6);
    (this.skidGeom.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  update(dt: number, t: Telemetry, camera: THREE.Camera, rain: number): void {
    // ------------------------------------------------------------ smoke & spray from tires
    const fx = Math.sin(t.yaw);
    const fz = Math.cos(t.yaw);
    const rx = Math.cos(t.yaw);
    const rz = -Math.sin(t.yaw);
    const speed = t.speedMs;
    const wet = this.wetness;
    const nightDim = 1.0;

    let rearSlip = 0;
    let frontSlip = 0;
    for (let i = 0; i < 4; i++) {
      const w = t.wheels[i];
      const slip = Math.max(Math.abs(w.slipAngle), w.longSlip * 1.1);
      if (i < 2) frontSlip = Math.max(frontSlip, slip);
      else rearSlip = Math.max(rearSlip, slip);
    }
    if (t.handbrake && speed > 3) rearSlip = Math.max(rearSlip, 0.42);

    const smoking = rearSlip > 0.09 && speed > 2.5 && t.surface !== 'grass';
    const dusty = t.surface === 'grass' && speed > 3;
    const rate = smoking ? Math.min(60, 8 + rearSlip * 44 + (t.handbrake ? 11 : 0)) : 0;
    this.smokeAcc += rate * dt;
    const baseY = t.pos.y;
    const emitSmoke = () => {
      for (let side = 0; side < 2; side++) {
        const lat = side === 0 ? CAR_SPEC.visualHalfTrack : -CAR_SPEC.visualHalfTrack;
        const lz = CAR_SPEC.rearZ * (0.9 + Math.random() * 0.2);
        const wx = t.pos.x + fx * lz + rx * lat;
        const wz = t.pos.z + fz * lz + rz * lat;
        const g = 0.62 + Math.random() * 0.16;
        this.smoke.spawn(
          wx + (Math.random() - 0.5) * 0.2, baseY + 0.12, wz + (Math.random() - 0.5) * 0.2,
          -fx * (1.5 + Math.random() * 1.8) + rx * lat * 0.9 + (Math.random() - 0.5) * 0.8,
          0.55 + Math.random() * 0.8,
          -fz * (1.5 + Math.random() * 1.8) + rz * lat * 0.9 + (Math.random() - 0.5) * 0.8,
          1.0 + Math.random() * 1.15, 0.34, 1.5 + Math.random() * 0.95, 0.26 * nightDim,
          g, g, g * 1.03, 2.2, 0.3,
        );
      }
    };
    while (this.smokeAcc >= 1) {
      this.smokeAcc -= 1;
      emitSmoke();
    }
    if (dusty || (frontSlip > 0.17 && speed > 4)) {
      this.sprayAcc += dt * (dusty ? 32 : 10);
      while (this.sprayAcc >= 1) {
        this.sprayAcc -= 1;
        const lat = (Math.random() > 0.5 ? 1 : -1) * 0.8;
        const lz = -1.0 - Math.random() * 0.7;
        this.spray.spawn(
          t.pos.x + fx * lz + rx * lat, baseY + 0.16, t.pos.z + fz * lz + rz * lat,
          -fx * (1 + Math.random() * 1.5) + (Math.random() - 0.5) * 0.6, 0.4 + Math.random() * 0.7, -fz * (1 + Math.random() * 1.5) + (Math.random() - 0.5) * 0.6,
          0.9 + Math.random(), 0.35, 1.8 + Math.random(), dusty ? 0.28 : 0.14,
          0.57, 0.5, 0.35, 1.5, 0.15,
        );
      }
    }

    // wet spray behind all four wheels
    if (wet > 0.15 && speed > 8) {
      let acc = dt * wet * Math.min(52, speed * 0.8);
      while (acc >= 1) {
        acc -= 1;
        const side = Math.random() > 0.5 ? 1 : -1;
        const lat = side * (0.75 + Math.random() * 0.1);
        const lz = -1.2 - Math.random() * 0.3;
        this.spray.spawn(
          t.pos.x + fx * lz + rx * lat, baseY + 0.1, t.pos.z + fz * lz + rz * lat,
          -fx * (2 + Math.random() * 3) + (Math.random() - 0.5) * 0.7, 0.35 + Math.random() * 0.7, -fz * (2 + Math.random() * 3) + (Math.random() - 0.5) * 0.7,
          0.45 + Math.random() * 0.5, 0.25, 1.3 + Math.random() * 0.9, 0.12,
          0.78, 0.84, 0.9, 2.2, 0.1,
        );
      }
    }

    // ------------------------------------------------------------ skid marks
    for (let i = 0; i < 4; i++) {
      const w = t.wheels[i];
      const slip = Math.max(Math.abs(w.slipAngle), w.longSlip * 1.3);
      const locked = (t.handbrake || t.brake > 0.82) && speed > 1.5;
      const threshold = i < 2 ? 0.14 : 0.115;
      const active = (slip > threshold || locked) && speed > 1.8 && t.surface !== 'grass';
      const side = i % 2 === 0 ? 1 : -1;
      const lat = side * CAR_SPEC.visualHalfTrack;
      const lz = i < 2 ? CAR_SPEC.frontZ : CAR_SPEC.rearZ;
      const wx = t.pos.x + fx * lz + rx * lat;
      const wz = t.pos.z + fz * lz + rz * lat;
      const st = this.skidLast[i];
      if (active) {
        if (st.active) this.addSkid(st.x, st.z, wx, wz, t.pos.y + 0.108);
        st.x = wx;
        st.z = wz;
        st.active = true;
      } else st.active = false;
    }

    // ------------------------------------------------------------ rain
    const camPos = camera.position;
    if (rain > 0.02) {
      this.rainPoints.visible = true;
      (this.rainPoints.material as THREE.PointsMaterial).opacity = 0.42 * rain * (this.quality === 'medium' ? 0.7 : 1);
      const count = this.quality === 'medium' ? Math.floor(this.rainCount * 0.55) : this.rainCount;
      (this.rainPoints.geometry as THREE.BufferGeometry).setDrawRange(0, count);
      for (let i = 0; i < count; i++) {
        const k = i * 3;
        this.rainPos[k] += this.rainVel[k] * dt;
        this.rainPos[k + 1] += this.rainVel[k + 1] * dt;
        this.rainPos[k + 2] += this.rainVel[k + 2] * dt;
        if (this.rainPos[k + 1] < -1) {
          this.rainPos[k] = camPos.x + (Math.random() - 0.5) * 56;
          this.rainPos[k + 1] = camPos.y + 20 + Math.random() * 10;
          this.rainPos[k + 2] = camPos.z + (Math.random() - 0.5) * 56;
        }
        const dx = this.rainPos[k] - camPos.x;
        const dz = this.rainPos[k + 2] - camPos.z;
        if (Math.abs(dx) > 31) this.rainPos[k] = camPos.x - Math.sign(dx) * 29;
        if (Math.abs(dz) > 31) this.rainPos[k + 2] = camPos.z - Math.sign(dz) * 29;
      }
      (this.rainPoints.geometry as THREE.BufferGeometry).attributes.position.needsUpdate = true;
    } else {
      this.rainPoints.visible = false;
      for (let i = 0; i < this.rainCount; i++) {
        this.rainPos[i * 3] = camPos.x + (Math.random() - 0.5) * 56;
        this.rainPos[i * 3 + 1] = camPos.y - 10 + Math.random() * 26;
        this.rainPos[i * 3 + 2] = camPos.z + (Math.random() - 0.5) * 56;
      }
    }

    // nitrous exhaust flames and overrun pops
    if (t.nitroActive) {
      for (const side of [-0.34, 0.34]) {
        const wx = t.pos.x + fx * -2.36 + rx * side;
        const wz = t.pos.z + fz * -2.36 + rz * side;
        this.sparks.spawn(
          wx, t.pos.y + 0.33, wz,
          -fx * (4 + Math.random() * 4) + (Math.random() - 0.5) * 0.7, 0.1 + Math.random() * 0.5, -fz * (4 + Math.random() * 4) + (Math.random() - 0.5) * 0.7,
          0.16 + Math.random() * 0.14, 0.42, 0.12, 0.85,
          0.32, 0.62, 1.0, 0.8, 0.2,
        );
      }
    } else if (t.gear > 0 && t.throttle < 0.15 && t.rpm > 4300 && Math.random() < (t.antiLagActive ? 0.34 : 0.07)) {
      const side = Math.random() > 0.5 ? 0.34 : -0.34;
      this.sparks.spawn(
        t.pos.x + fx * -2.36 + rx * side, t.pos.y + 0.33, t.pos.z + fz * -2.36 + rz * side,
        -fx * (2 + Math.random() * 2), 0.25 + Math.random() * 0.4, -fz * (2 + Math.random() * 2),
        t.antiLagActive ? 0.3 : 0.2, t.antiLagActive ? 0.5 : 0.3, 0.08, 0.9, 1.0, 0.42, 0.12, 0.9, -1.2,
      );
    }

    // sakura petals: gentle wind + flutter, wrapped around the camera
    this.age += dt;
    {
      const px = camera.position.x, py = camera.position.y, pz = camera.position.z;
      for (let i = 0; i < this.petalCount; i++) {
        const k = i * 3;
        const fall = this.petalMeta[k];
        const phase = this.petalMeta[k + 1];
        const drift = this.petalMeta[k + 2];
        this.petalPos[k] += (1.25 + Math.sin(this.age * 1.6 + phase) * 0.9) * dt;
        this.petalPos[k + 1] -= fall * dt * 0.62;
        this.petalPos[k + 2] += (0.55 + Math.cos(this.age * 1.1 + phase) * 0.7 + drift * 0.25) * dt;
        if (this.petalPos[k + 1] < py - 5) {
          this.petalPos[k] = px + (Math.random() - 0.5) * 70;
          this.petalPos[k + 1] = py + 16 + Math.random() * 8;
          this.petalPos[k + 2] = pz + (Math.random() - 0.5) * 70;
        }
        const dx = this.petalPos[k] - px, dz = this.petalPos[k + 2] - pz;
        if (dx > 36) this.petalPos[k] = px - 34;
        else if (dx < -36) this.petalPos[k] = px + 34;
        if (dz > 36) this.petalPos[k + 2] = pz - 34;
        else if (dz < -36) this.petalPos[k + 2] = pz + 34;
      }
      (this.petalPoints.geometry as THREE.BufferGeometry).attributes.position.needsUpdate = true;
    }

    this.smoke.update(dt);
    this.sparks.update(dt);
    this.spray.update(dt);
    this.rainPool.update(dt);
  }
}
