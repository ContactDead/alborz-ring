import * as THREE from 'three';

export interface TrackSample {
  pos: THREE.Vector3;
  tan: THREE.Vector3;
  right: THREE.Vector3;
  dist: number;
  curv: number;
  width: number;
  bank: number;
  yaw: number;
  grade: number;
}

export interface TrackProjection {
  index: number;
  dist: number;
  lateral: number;
  sample: TrackSample;
  progress: number;
}

export const ROAD_HALF = 8.0;
export const BARRIER_OFFSET = 9.45;
export const SHOULDER = 1.3;

export class Track {
  readonly curve: THREE.CatmullRomCurve3;
  readonly samples: TrackSample[] = [];
  readonly count: number;
  readonly length: number;
  readonly startIndex: number;
  readonly startDist: number;
  readonly bounds = { minX: 1e9, maxX: -1e9, minZ: 1e9, maxZ: -1e9, minY: 1e9, maxY: -1e9 };
  readonly mapPoints: { x: number; z: number }[] = [];
  readonly sectors: number[];

  constructor() {
    const pts: [number, number, number][] = [
      [10, 2.0, -130],
      [10, 2.0, -40],
      [14, 2.8, 35],
      [30, 4.5, 100],
      [70, 8.5, 150],
      [125, 14.5, 178],
      [185, 21.0, 185],
      [240, 27.0, 172],
      [284, 32.0, 140],
      [315, 35.5, 93],
      [326, 37.0, 40],
      [310, 36.5, -12],
      [276, 33.5, -44],
      [240, 30.0, -50],
      [212, 27.0, -22],
      [188, 25.0, -55],
      [162, 24.0, -102],
      [190, 23.0, -160],
      [152, 21.0, -205],
      [100, 20.0, -225],
      [56, 19.0, -205],
      [30, 17.5, -238],
      [-12, 15.0, -262],
      [-58, 12.0, -245],
      [-82, 9.0, -205],
      [-52, 6.5, -175],
      [-25, 4.0, -150],
    ];
    // Scale the Fuji loop up into a wider, longer circuit (~1.9 km, ~43 m elevation range)
    const SCALE_XZ = 1.28;
    const CENTER_X = 160;
    const SCALE_Y = 1.22;
    const scaled = pts.map(([x, y, z]) => [CENTER_X + (x - CENTER_X) * SCALE_XZ, 2 + (y - 2) * SCALE_Y, z * SCALE_XZ] as [number, number, number]);
    const startProbe = { x: CENTER_X + (10 - CENTER_X) * SCALE_XZ, z: 0 };
    this.curve = new THREE.CatmullRomCurve3(
      scaled.map((p) => new THREE.Vector3(p[0], p[1], p[2])),
      true,
      'centripetal',
      0.5,
    );
    this.count = 2100;
    const raw = this.curve.getSpacedPoints(this.count);
    const total = this.curve.getLength();
    this.length = total;
    const count = this.count;
    for (let i = 0; i < count; i++) {
      const p = raw[i];
      const prev = raw[(i - 1 + count) % count];
      const next = raw[(i + 1) % count];
      const tan = new THREE.Vector3().subVectors(next, prev);
      tan.y = 0;
      tan.normalize();
      let nextFlat = new THREE.Vector3(next.x - p.x, 0, next.z - p.z);
      const ds = Math.max(1e-4, Math.hypot(next.x - p.x, next.z - p.z));
      tan.copy(nextFlat.normalize());
      const right = new THREE.Vector3(tan.z, 0, -tan.x);
      const grade = (next.y - prev.y) / Math.max(1e-3, Math.hypot(next.x - prev.x, next.z - prev.z));
      const s: TrackSample = {
        pos: p.clone(),
        tan,
        right,
        dist: (i / count) * total,
        curv: 0,
        width: ROAD_HALF,
        bank: 0,
        yaw: Math.atan2(tan.x, tan.z),
        grade,
      };
      this.samples.push(s);
      this.mapPoints.push({ x: p.x, z: p.z });
      this.bounds.minX = Math.min(this.bounds.minX, p.x);
      this.bounds.maxX = Math.max(this.bounds.maxX, p.x);
      this.bounds.minZ = Math.min(this.bounds.minZ, p.z);
      this.bounds.maxZ = Math.max(this.bounds.maxZ, p.z);
      this.bounds.minY = Math.min(this.bounds.minY, p.y);
      this.bounds.maxY = Math.max(this.bounds.maxY, p.y);
    }
    const step = total / count;
    for (let i = 0; i < count; i++) {
      const prev = this.samples[(i - 1 + count) % count];
      const cur = this.samples[i];
      const next = this.samples[(i + 1) % count];
      let d = next.yaw - prev.yaw;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      cur.curv = d / (2 * step);
    }
    // Smooth curvature for curbs / banking
    const rawCurv = this.samples.map((s) => s.curv);
    for (let i = 0; i < count; i++) {
      let acc = 0;
      for (let k = -7; k <= 7; k++) acc += rawCurv[(i + k + count) % count];
      const c = acc / 15;
      this.samples[i].curv = c;
      this.samples[i].bank = THREE.MathUtils.clamp(c * 32, -0.055, 0.055);
    }
    // Start line near the end of the opening straight
    let best = 0;
    let bestD = 1e9;
    this.samples.forEach((s, i) => {
      const d = (s.pos.x - startProbe.x) ** 2 + (s.pos.z - startProbe.z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    this.startIndex = best;
    this.startDist = this.samples[best].dist;
    this.sectors = [this.startDist, (this.startDist + total / 3) % total, (this.startDist + (2 * total) / 3) % total];
  }

  wrapDist(d: number): number {
    return ((d % this.length) + this.length) % this.length;
  }

  sampleAtDistance(d: number): TrackSample {
    const count = this.count;
    const x = (this.wrapDist(d) / this.length) * count;
    const i0 = Math.floor(x) % count;
    const i1 = (i0 + 1) % count;
    const f = x - Math.floor(x);
    const a = this.samples[i0];
    const b = this.samples[i1];
    return {
      pos: new THREE.Vector3().lerpVectors(a.pos, b.pos, f),
      tan: new THREE.Vector3().lerpVectors(a.tan, b.tan, f).normalize(),
      right: new THREE.Vector3().lerpVectors(a.right, b.right, f).normalize(),
      dist: this.wrapDist(d),
      curv: a.curv + (b.curv - a.curv) * f,
      width: a.width,
      bank: a.bank + (b.bank - a.bank) * f,
      yaw: a.yaw + (b.yaw - a.yaw) * f,
      grade: a.grade + (b.grade - a.grade) * f,
    };
  }

  nearestGlobal(x: number, z: number): TrackProjection {
    return this.nearest(x, z, 0, this.count, true);
  }

  /** Find nearest centerline point, searching a window around hint (or the whole loop). */
  nearest(x: number, z: number, hint = 0, window = 42, global = false): TrackProjection {
    const count = this.count;
    let best = 0;
    let bestD = 1e9;
    if (global) {
      for (let i = 0; i < count; i += 3) {
        const s = this.samples[i];
        const d = (s.pos.x - x) ** 2 + (s.pos.z - z) ** 2;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      for (let k = -4; k <= 4; k++) {
        const i = (best + k + count) % count;
        const s = this.samples[i];
        const d = (s.pos.x - x) ** 2 + (s.pos.z - z) ** 2;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
    } else {
      for (let k = -window; k <= window; k++) {
        const i = (((hint + k) % count) + count) % count;
        const s = this.samples[i];
        const d = (s.pos.x - x) ** 2 + (s.pos.z - z) ** 2;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
    }
    const s = this.samples[best];
    const dx = x - s.pos.x;
    const dz = z - s.pos.z;
    const along = dx * s.tan.x + dz * s.tan.z;
    const lateral = dx * s.right.x + dz * s.right.z;
    const ds = along;
    const dist = this.wrapDist(s.dist + ds);
    const progress = this.wrapDist(dist - this.startDist);
    return { index: best, dist, lateral, sample: s, progress };
  }

  /** World pose on the grid: back along the track from the start line. */
  gridPose(backMeters: number, lateral = 0): { pos: THREE.Vector3; yaw: number; dist: number } {
    const s = this.sampleAtDistance(this.startDist - backMeters);
    return {
      pos: new THREE.Vector3(s.pos.x + s.right.x * lateral, s.pos.y, s.pos.z + s.right.z * lateral),
      yaw: s.yaw,
      dist: s.dist,
    };
  }

  /** Distance helper for terrain flattening; returns nearest centerline y and horizontal distance. */
  nearestInfo(x: number, z: number): { dist: number; y: number } {
    let best = 0;
    let bestD = 1e9;
    for (let i = 0; i < this.count; i += 14) {
      const s = this.samples[i];
      const d = (s.pos.x - x) ** 2 + (s.pos.z - z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    let refined = best;
    let refinedD = bestD;
    for (let k = -14; k <= 14; k++) {
      const i = (best + k + this.count) % this.count;
      const s = this.samples[i];
      const d = (s.pos.x - x) ** 2 + (s.pos.z - z) ** 2;
      if (d < refinedD) {
        refinedD = d;
        refined = i;
      }
    }
    return { dist: Math.sqrt(refinedD), y: this.samples[refined].pos.y };
  }
}
