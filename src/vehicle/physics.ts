import * as THREE from 'three';
import { BARRIER_OFFSET, ROAD_HALF, Track, type TrackProjection } from '../track/core';
import { TIRES, type DriveInput, type Settings, type Telemetry, type WheelTelemetry, type Weather } from '../types';
import { CARS, type CarPreset } from '../cars';

export interface ImpactEvent {
  strength: number;
  worldPoint: THREE.Vector3;
  localPoint: THREE.Vector3;
  localDir: THREE.Vector3;
  speedLoss: number;
}

const MASS = 1560;
const G = 9.81;
const WHEELBASE = 2.55;
const A_CG = 1.35; // CG to front axle
const B_CG = 1.2; // CG to rear axle
const HALF_TRACK_PHYS = 0.8;
const CG_HEIGHT = 0.45;
const WHEEL_R = 0.345;
const IZZ = 1900;
const FINAL_DRIVE = 3.133;
const EFFICIENCY = 0.9;
const RHO = 1.225;
const CDA = 0.7;
const CLA = 1.45;

// Gear ratios: index 0 is reverse, 1..7 forward
const GEAR_RATIOS = [-3.3, 3.83, 2.36, 1.69, 1.31, 1.0, 0.79];

const TORQUE_RPM = [900, 1500, 2200, 2800, 3400, 4000, 4600, 5200, 5800, 6400, 7000, 7450, 7800];
const TORQUE_NM = [250, 380, 560, 700, 790, 812, 806, 780, 745, 700, 640, 540, 180];

function torqueCurve(rpm: number): number {
  if (rpm <= TORQUE_RPM[0]) return TORQUE_NM[0];
  for (let i = 0; i < TORQUE_RPM.length - 1; i++) {
    if (rpm <= TORQUE_RPM[i + 1]) {
      const f = (rpm - TORQUE_RPM[i]) / (TORQUE_RPM[i + 1] - TORQUE_RPM[i]);
      return THREE.MathUtils.lerp(TORQUE_NM[i], TORQUE_NM[i + 1], f);
    }
  }
  return 0;
}

/** Simplified Pacejka Magic Formula curve. Returns roughly -1..1. */
function magic(alpha: number, B = 10.2, C = 1.38, E = 0.86): number {
  const x = B * alpha;
  return Math.sin(C * Math.atan(x - E * (x - Math.atan(x))));
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export class VehiclePhysics {
  car: CarPreset = CARS[0];
  pos = new THREE.Vector3();
  yaw = 0;
  vLong = 0;
  vLat = 0;
  yawRate = 0;

  throttle = 0;
  brake = 0;
  steerVis = 0;
  steerAngle = 0;
  handbrake = false;

  rpm = 950;
  gear = 1;
  shiftTimer = 0;
  shiftFlash = 0;
  limiter = 0;
  limiterFlash = 0;
  limiterCut = 0;
  limiterActive = false;
  tireWarm = 0.95;
  boost = 0;
  nitro = 1;
  nitroActive = false;
  launchActive = false;
  antiLagActive = false;
  private alphaRelax = [0, 0, 0, 0];
  engineLoad = 0;
  damage = 0;

  aLongSmooth = 0;
  aLatSmooth = 0;
  reverseHold = 0;
  reverseArmed = true;
  hint = 0;
  projection: TrackProjection;
  wheels: WheelTelemetry[] = [];
  lastSurface: 'road' | 'curb' | 'grass' = 'road';
  wrongWayTime = 0;
  wrongWay = false;
  offTrack = false;
  impacts: ImpactEvent[] = [];
  private collisionCooldown = 0;
  private gearShiftCount = 0;
  private sampleSpeed = 0;
  private wetGrip = 1;

  constructor(readonly track: Track) {
    this.projection = track.nearestGlobal(0, 0);
    for (let i = 0; i < 4; i++) {
      this.wheels.push({
        fz: 3500,
        slipAngle: 0,
        slipRatio: 0,
        longSlip: 0,
        spin: 0,
        surf: 'road',
        contact: true,
        travel: 0,
        rotation: 0,
      });
    }
  }

  setCar(preset: CarPreset): void {
    this.car = preset;
    if (this.gear > preset.maxGear) this.gear = 1;
    this.launchActive = false;
    this.nitroActive = false;
  }

  get speed(): number {
    return Math.hypot(this.vLong, this.vLat);
  }

  placeOnGrid(backMeters: number, lateral = 0, yawOffset = 0): void {
    const pose = this.track.gridPose(backMeters, lateral);
    this.pos.copy(pose.pos);
    this.yaw = pose.yaw + yawOffset;
    this.vLong = 0;
    this.vLat = 0;
    this.yawRate = 0;
    this.throttle = 0;
    this.brake = 0;
    this.steerVis = 0;
    this.steerAngle = 0;
    this.rpm = 950;
    this.gear = 1;
    this.shiftTimer = 0;
    this.aLongSmooth = 0;
    this.aLatSmooth = 0;
    this.reverseHold = 0;
    this.reverseArmed = true;
    this.tireWarm = 0.95;
    this.boost = 0;
    this.nitro = 1;
    this.nitroActive = false;
    this.launchActive = false;
    this.alphaRelax = [0, 0, 0, 0];
    this.wrongWay = false;
    this.offTrack = false;
    this.projection = this.track.nearestGlobal(this.pos.x, this.pos.z);
    this.hint = this.projection.index;
    this.wheels.forEach((w) => {
      w.slipAngle = 0;
      w.longSlip = 0;
      w.slipRatio = 0;
      w.fz = 3500;
      w.travel = 0;
    });
  }

  resetToTrack(): void {
    const s = this.track.sampleAtDistance(this.projection.dist);
    this.pos.set(s.pos.x, s.pos.y, s.pos.z);
    this.yaw = s.yaw;
    this.vLong = 0;
    this.vLat = 0;
    this.yawRate = 0;
    this.gear = 1;
    this.rpm = 950;
    this.shiftTimer = 0;
    this.steerVis = 0;
    this.reverseHold = 0;
    this.reverseArmed = false;
    this.launchActive = false;
    this.nitroActive = false;
    this.alphaRelax = [0, 0, 0, 0];
    this.aLongSmooth = 0;
    this.aLatSmooth = 0;
    this.projection = this.track.nearestGlobal(this.pos.x, this.pos.z);
    this.hint = this.projection.index;
  }

  setConditions(weather: Weather): void {
    this.wetGrip = weather === 'dry' ? 1.0 : weather === 'wet' ? 0.78 : 0.66;
  }

  private shiftTo(g: number, flash = true): void {
    this.gear = g;
    this.shiftTimer = 0.13;
    if (flash) {
      this.shiftFlash = 0.22;
      this.gearShiftCount++;
    }
  }

  step(dt: number, input: DriveInput, settings: Settings, t: number): void {
    const speed = this.speed;
    this.collisionCooldown -= dt;
    this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    this.shiftFlash = Math.max(0, this.shiftFlash - dt);
    this.limiterFlash = Math.max(0, this.limiterFlash - dt);

    // ---------------------------------------------------------------- driver inputs
    const thrTarget = clamp(input.throttle, 0, 1);
    const brkTarget = clamp(input.brake, 0, 1);
    const thrRate = thrTarget > this.throttle ? 7.5 : 11;
    const brkRate = brkTarget > this.brake ? 10 : 14;
    this.throttle += clamp(thrTarget - this.throttle, -thrRate * dt, thrRate * dt);
    this.brake += clamp(brkTarget - this.brake, -brkRate * dt, brkRate * dt);
    this.handbrake = input.handbrake;

    // Speed-sensitive steering lock: falls with speed and is capped near the available grip envelope
    const absSpeed = Math.abs(this.vLong);
    const tireMuForLock = TIRES[settings.tire].mu * this.wetGrip;
    const baseLock = this.car.steerBase / (1 + Math.pow(absSpeed / 8.6, 1.9)) + 0.012;
    const gripLock = (tireMuForLock * G * 1.32 * this.car.wheelbase) / Math.max(6, absSpeed * absSpeed);
    const maxSteer = Math.min(baseLock, Math.max(0.011, gripLock));
    // Input convention: +1 = user's right. Physics yaw is positive toward +X, so negate here.
    const steerTarget = clamp(-input.steer, -1, 1);
    const movingTowardCenter = Math.abs(steerTarget) < Math.abs(this.steerVis) || Math.sign(steerTarget) !== Math.sign(this.steerVis);
    const steerRate = movingTowardCenter ? 8.0 : 5.2;
    this.steerVis += clamp(steerTarget - this.steerVis, -steerRate * dt, steerRate * dt);
    this.steerAngle = this.steerVis * maxSteer;

    // ---------------------------------------------------------------- gearbox
    if (settings.transmission === 'manual') {
      if (input.shiftUp && this.shiftTimer <= 0 && this.gear >= 1 && this.gear < this.car.maxGear) this.shiftTo(this.gear + 1);
      if (input.shiftDown && this.shiftTimer <= 0 && this.gear > 1) this.shiftTo(this.gear - 1);
    }
    // Reverse engagement: release the brake at a standstill, then hold it again briefly
    if (this.gear > 0) {
      if (absSpeed < 0.45 && this.brake < 0.05) this.reverseArmed = true;
      if (absSpeed > 1.4) this.reverseArmed = false;
      if (this.reverseArmed && absSpeed < 0.35 && this.brake > 0.5 && this.throttle < 0.08) this.reverseHold += dt;
      else this.reverseHold = 0;
      if (this.reverseHold > 0.28) {
        this.shiftTo(-1, false);
        this.reverseHold = 0;
        this.reverseArmed = false;
      }
    } else if (this.gear < 0 && absSpeed < 0.6 && this.throttle > 0.25) {
      this.shiftTo(1, false);
    }

    const reversing = this.gear < 0;
    const drivePedal = reversing ? this.brake : this.throttle;
    const brakePedal = reversing ? this.throttle : this.brake;
    const ratio = this.car.gears[reversing ? 0 : this.gear];

    // launch control: hold handbrake + throttle at a standstill to build boost on a soft limiter
    const wantLaunch = settings.launchControl && this.gear > 0 && this.handbrake && drivePedal > 0.55 && absSpeed < 1.0;
    this.launchActive = wantLaunch;

    // ---------------------------------------------------------------- engine speed
    const wheelRpm = (absSpeed / WHEEL_R) * Math.abs(ratio) * this.car.finalDrive * (60 / (Math.PI * 2));
    let rpmTarget = wheelRpm;
    if (absSpeed < 5) {
      rpmTarget = Math.max(rpmTarget, 950 + drivePedal * 2900);
    }
    if (this.gear === 1 && absSpeed < 18) {
      rpmTarget = Math.max(rpmTarget, 950 + drivePedal * 2100);
    }
    if (wantLaunch) rpmTarget = this.car.launchRpm;
    rpmTarget = clamp(rpmTarget, 900, 7750);
    this.rpm += (rpmTarget - this.rpm) * (1 - Math.exp(-dt * (wantLaunch ? 8.5 : 15)));
    this.limiterCut = Math.max(0, this.limiterCut - dt);
    this.limiterActive = false;
    if (wantLaunch) {
      if (this.rpm >= this.car.launchRpm - 60 && this.limiterCut <= 0) this.limiterCut = 0.055;
    } else if (this.rpm >= 7500 && drivePedal > 0.15 && !reversing) {
      if (this.limiterCut <= 0) {
        this.limiterCut = 0.07;
        this.limiterFlash = 0.55;
      }
      this.limiterActive = true;
    }

    // Automatic shifting
    if (settings.transmission === 'auto' && this.gear > 0 && this.shiftTimer <= 0) {
      if (this.rpm > 7160 && this.gear < this.car.maxGear && (drivePedal > 0.15 || this.rpm > 7300)) {
        this.shiftTo(this.gear + 1);
        this.rpm *= 0.68;
      } else if (this.gear > 1) {
        const lowerRpm = (absSpeed / WHEEL_R) * this.car.gears[this.gear - 1] * this.car.finalDrive * (60 / (Math.PI * 2));
        if (this.rpm < 2300 && lowerRpm < 6700) {
          this.shiftTo(this.gear - 1);
          this.rpm = Math.max(this.rpm, lowerRpm);
        }
      }
    }

    // ---------------------------------------------------------------- engine torque and drive force
    const tq = torqueCurve(this.rpm) * this.car.torqueScale;
    const idleBrake = (1 - drivePedal) * (16 + this.rpm * 0.022);
    // turbo boost builds with load and exhaust energy, then dumps when the throttle closes
    const boostTarget = drivePedal * THREE.MathUtils.smoothstep(this.rpm, 1500, 3900);
    const antiLagCond = settings.antiLag && !wantLaunch && this.gear > 0 && this.rpm > 4200 && drivePedal < 0.25 && absSpeed > 8;
    this.antiLagActive = antiLagCond;
    this.boost += (boostTarget - this.boost) * (1 - Math.exp(-dt * (boostTarget > this.boost ? 5.0 : antiLagCond ? 0.85 : 9.0)));
    let engineTorque = tq * Math.pow(drivePedal, 1.18) * (0.86 + 0.14 * this.boost) - idleBrake;
    if (this.limiterCut > 0) engineTorque = -idleBrake * 1.5;
    if (this.shiftTimer > 0) engineTorque *= 0.12;
    if (this.damage > 0.45) engineTorque *= 1 - (this.damage - 0.45) * 0.55;
    let axleDrive = (engineTorque * ratio * this.car.finalDrive * EFFICIENCY) / WHEEL_R;
    this.engineLoad = drivePedal;

    // nitrous oxide injection: a finite bottle of extra torque, refilled only by reset/new session
    const nitroRequested = Boolean(input.nitro) && drivePedal > 0.35 && !reversing && this.gear > 0 && absSpeed > 3;
    this.nitroActive = nitroRequested && this.nitro > 0.005 && !this.handbrake && !wantLaunch;
    if (this.nitroActive) this.nitro = Math.max(0, this.nitro - dt * 0.22);
    else if (!nitroRequested) this.nitro = Math.min(1, this.nitro + dt * 0.006);

    // ---------------------------------------------------------------- track projection and surface
    const proj = this.track.nearest(this.pos.x, this.pos.z, this.hint, 48);
    this.projection = proj;
    this.hint = proj.index;
    const s = proj.sample;
    const absLat = Math.abs(proj.lateral);
    const curbActive = Math.abs(s.curv) > 0.0052;
    let surface: 'road' | 'curb' | 'grass' = 'road';
    if (absLat > ROAD_HALF - 0.32) {
      surface = curbActive && absLat < ROAD_HALF + 0.95 ? 'curb' : 'grass';
    }
    this.lastSurface = surface;
    this.offTrack = absLat > ROAD_HALF - 0.12;
    const surfaceGrip = surface === 'road' ? 1 : surface === 'curb' ? 0.9 : 0.58;
    // tyre heat: cold rubber is a little slick, then comes up to working temperature
    const heatRate = 0.0016 + speed * 0.00017 + Math.abs(this.aLatSmooth) * 0.0012 + surfaceGrip * 0.0004;
    this.tireWarm = Math.min(1.045, this.tireWarm + dt * heatRate * (1.04 - this.tireWarm) * 9);
    const tireMu = TIRES[settings.tire].mu;
    const muBase = tireMu * this.wetGrip * surfaceGrip * this.tireWarm;

    // ---------------------------------------------------------------- aero + normal loads
    const drag = 0.5 * RHO * this.car.cda * this.vLong * Math.abs(this.vLong);
    const down = 0.5 * RHO * this.car.cla * this.vLong * this.vLong;
    const W = this.car.mass * G;
    let fzFrontAxle = W * (this.car.bCg / this.car.wheelbase) - (this.car.mass * this.aLongSmooth * this.car.cgHeight) / this.car.wheelbase + down * 0.42;
    let fzRearAxle = W * (this.car.aCg / this.car.wheelbase) + (this.car.mass * this.aLongSmooth * this.car.cgHeight) / this.car.wheelbase + down * 0.58;
    fzFrontAxle = Math.max(700, fzFrontAxle);
    fzRearAxle = Math.max(800, fzRearAxle);
    const latTransfer = (this.car.mass * this.aLatSmooth * this.car.cgHeight) / (HALF_TRACK_PHYS * 2);
    const fzF = [fzFrontAxle / 2 + latTransfer * 0.54, fzFrontAxle / 2 - latTransfer * 0.54];
    const fzR = [fzRearAxle / 2 + latTransfer * 0.46, fzRearAxle / 2 - latTransfer * 0.46];
    const fz = [Math.max(180, fzF[0]), Math.max(180, fzF[1]), Math.max(200, fzR[0]), Math.max(200, fzR[1])];

    // traction control limits rear axle drive; drift intent relaxes it so the tail can step out
    const fdShare = clamp(this.car.driveFront, 0, 0.5);
    const rearAvail = fz[2] * muBase + fz[3] * muBase;
    const frontAvail = fz[0] * muBase + fz[1] * muBase;
    let driveAvail = rearAvail / (1 - fdShare);
    if (fdShare > 0.001) driveAvail = Math.min(driveAvail, frontAvail / fdShare);
    const driftIntent = this.handbrake || (drivePedal > 0.62 && Math.abs(this.steerVis) > 0.24 && Math.abs(this.yawRate) > 0.28);
    if (settings.tc && this.gear > 0 && !this.handbrake) {
      const tcCap = driftIntent ? 1.02 : 0.93;
      if (axleDrive > driveAvail * tcCap) axleDrive = driveAvail * tcCap;
      if (driftIntent && Math.abs(this.steerAngle) > 0.02) {
        // keep a little extra torque flowing during a slide
        axleDrive *= 1.04;
      }
    }
    if (this.handbrake) axleDrive *= 0.22;
    if (this.nitroActive) axleDrive *= 1.27;

    // brake distribution (front-biased) and ABS
    const brakeTotal = brakePedal * (this.car.mass * 13.2);
    let bF = (brakeTotal * this.car.brakeBiasF) / 2;
    let bR = (brakeTotal * (1 - this.car.brakeBiasF)) / 2;

    // Ackermann steering (front wheels)
    let dL = this.steerAngle;
    let dR = this.steerAngle;
    if (Math.abs(this.steerAngle) > 0.002) {
      const sign = Math.sign(this.steerAngle);
      const rt = this.car.wheelbase / Math.tan(Math.abs(this.steerAngle));
      const inner = Math.atan(this.car.wheelbase / Math.max(0.7, rt - HALF_TRACK_PHYS));
      const outer = Math.atan(this.car.wheelbase / (rt + HALF_TRACK_PHYS));
      // Right turn (positive steer): right wheel is inner
      if (sign > 0) {
        dR = inner;
        dL = outer;
      } else {
        dL = -inner;
        dR = -outer;
      }
    }

    // ---------------------------------------------------------------- per-wheel tire forces
    let sumFl = 0;
    let sumFt = 0;
    let torque = 0;
    const speedFade = clamp(speed / 0.65, 0, 1);
    for (let i = 0; i < 4; i++) {
      const front = i < 2;
      const left = i % 2 === 0;
      const l = front ? this.car.aCg : -this.car.bCg;
      const tr = left ? HALF_TRACK_PHYS : -HALF_TRACK_PHYS;
      const delta = front ? (left ? dL : dR) : 0;
      const cd = Math.cos(delta);
      const sd = Math.sin(delta);
      const vl = this.vLong - this.yawRate * tr;
      const vt = this.vLat + this.yawRate * l;
      const vwl = vl * cd + vt * sd;
      const vwt = -vl * sd + vt * cd;
      const alpha = clamp(Math.atan2(vwt, Math.abs(vwl) + 1.15), -1.35, 1.35);
      // tyre relaxation length: lateral force builds over ~0.75 m of travel instead of instantly
      const relax = clamp((Math.abs(vwl) * dt) / 0.75 + 0.035, 0, 1);
      this.alphaRelax[i] += (alpha - this.alphaRelax[i]) * relax;
      const alphaEff = this.alphaRelax[i];
      const loadSens = THREE.MathUtils.clamp(1 - 0.000035 * Math.max(0, fz[i] - 3600), 0.82, 1.04);
      const fzMax = fz[i] * muBase * loadSens;

      const drive_i = front ? axleDrive * fdShare * 0.5 : axleDrive * (1 - fdShare) * 0.5;
      let brake_i = front ? bF : bR;
      if (this.handbrake && !front) brake_i = fzMax * 1.08;
      if (settings.abs && !(this.handbrake && !front)) brake_i = Math.min(brake_i, fzMax * 0.94);
      // when rolling backwards against drive, braking still opposes motion
      const rollRes = 0.014 * fz[i] * Math.tanh(vwl * 4);
      const FxReq = drive_i - Math.sign(vwl) * brake_i * clamp(Math.abs(vwl) / 0.12, 0, 1) - rollRes;
      const FxUsed = clamp(FxReq, -fzMax, fzMax);
      const longSlip = Math.max(0, Math.abs(FxReq) - Math.abs(FxUsed)) / Math.max(1, fzMax);
      const fxNorm = Math.min(1, Math.abs(FxUsed) / Math.max(1, fzMax));
      const fyMax = fzMax * Math.sqrt(Math.max(0.3, 1 - 0.58 * fxNorm * fxNorm));
      let FyPure = -fyMax * magic(alphaEff) * speedFade;
      if (!front && this.handbrake) FyPure *= 0.58;
      const fbL = FxUsed * cd - FyPure * sd;
      const fbT = FxUsed * sd + FyPure * cd;
      sumFl += fbL;
      sumFt += fbT;
      torque += l * fbT - tr * fbL;

      const w = this.wheels[i];
      w.fz = fz[i];
      w.slipAngle = alpha;
      w.longSlip = longSlip;
      w.surf = surface;
      w.contact = true;
      w.travel = clamp((fz[i] - (front ? W * (this.car.bCg / this.car.wheelbase) : W * (this.car.aCg / this.car.wheelbase)) / 2) / 52000, -0.038, 0.06);
      // wheel angular speed for visuals
      const locked = (!front && this.handbrake) || (brakePedal > 0.92 && !settings.abs && Math.abs(vwl) > 3);
      const wheelspin = longSlip > 0.04 && drive_i > Math.abs(FxUsed) - 1 && !front;
      let omega = vwl / WHEEL_R;
      if (locked) omega = 0;
      else if (wheelspin) omega = Math.sign(vwl || 1) * (Math.abs(vwl) / WHEEL_R + longSlip * 85);
      w.spin = omega;
      w.rotation += omega * dt;
      w.slipRatio = longSlip;
    }

    // gravity along the slope: uphill slows, downhill pulls the car forward
    sumFl -= this.car.mass * G * Math.sin(Math.atan(clamp(s.grade, -0.22, 0.22)));
    sumFl -= Math.sign(this.vLong) * drag;

    // Stability control yaw damping: eases off while the driver is deliberately sliding
    const slideScale = driftIntent ? 0.36 : 1;
    if (settings.esp && !this.handbrake && speed > 3.5) {
      const targetYaw = clamp((this.vLong * Math.tan(this.steerAngle)) / this.car.wheelbase, -2.4, 2.4);
      const authority = clamp((speed - 3.5) / 16, 0, 1);
      const correction = ((targetYaw - this.yawRate) * 2300 * authority - this.yawRate * 720 * authority) * slideScale;
      torque += clamp(correction, -4200, 4200);
    } else if (!settings.esp) {
      torque += -this.yawRate * 55;
    }

    // ---------------------------------------------------------------- integrate rigid body
    const aLong = sumFl / this.car.mass + this.yawRate * this.vLat;
    const aLat = sumFt / this.car.mass - this.yawRate * this.vLong;
    const yawAcc = torque / this.car.izz;

    this.vLong += aLong * dt;
    this.vLat += aLat * dt;
    this.yawRate += yawAcc * dt;

    // low-speed damping
    if (speed < 1.6) {
      const f = Math.exp(-dt * (this.throttle > 0.05 || this.brake > 0.05 ? 1.2 : 5.5));
      this.vLat *= f;
      this.yawRate *= Math.exp(-dt * 2.4);
    }
    if (Math.abs(this.vLong) < 0.06 && drivePedal < 0.02 && Math.abs(this.brake) < 0.02) {
      this.vLong = 0;
    }
    this.aLongSmooth += (aLong - this.aLongSmooth) * clamp(dt * 14, 0, 1);
    this.aLatSmooth += (aLat - this.aLatSmooth) * clamp(dt * 14, 0, 1);

    this.yaw += this.yawRate * dt;
    this.yaw = wrapAngle(this.yaw);
    const fx = Math.sin(this.yaw);
    const fzDir = Math.cos(this.yaw);
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);
    this.pos.x += (this.vLong * fx + this.vLat * rx) * dt;
    this.pos.z += (this.vLong * fzDir + this.vLat * rz) * dt;

    // ---------------------------------------------------------------- barrier collisions
    const proj2 = this.track.nearest(this.pos.x, this.pos.z, this.hint, 24);
    this.projection = proj2;
    this.hint = proj2.index;
    const s2 = proj2.sample;
    const limit = BARRIER_OFFSET - 1.0;
    const lat = proj2.lateral;
    if (Math.abs(lat) > limit) {
      const wallSign = Math.sign(lat);
      const pen = Math.abs(lat) - limit;
      this.pos.x -= s2.right.x * wallSign * pen;
      this.pos.z -= s2.right.z * wallSign * pen;
      // world velocity
      let vx = this.vLong * fx + this.vLat * rx;
      let vz = this.vLong * fzDir + this.vLat * rz;
      const nx = s2.right.x * wallSign;
      const nz = s2.right.z * wallSign;
      const vn = vx * nx + vz * nz;
      if (vn > 0) {
        const restitution = 0.12;
        vx -= nx * vn * (1 + restitution);
        vz -= nz * vn * (1 + restitution);
        // wall friction on the tangential velocity
        const tangScale = 1 - clamp(vn * 0.028, 0, 0.42);
        const tx = vx + nx * 0 + 0;
        void tx;
        // decompose again: tangential velocity is v - (v.n)n
        const vn2 = vx * nx + vz * nz;
        vx = (vx - nx * vn2) * tangScale + nx * vn2;
        vz = (vz - nz * vn2) * tangScale + nz * vn2;
        this.vLong = vx * fx + vz * fzDir;
        this.vLat = vx * rx + vz * rz;
        // spin the car away from the wall
        const dirSign = this.vLong >= 0 ? 1 : -1;
        this.yawRate -= wallSign * dirSign * clamp(vn * 0.035, 0, 0.5);
        const strength = clamp(vn / 17, 0.06, 1);
        if (this.collisionCooldown <= 0 || strength > 0.45) {
          const isFront = Math.abs(wrapAngle(this.yaw - s2.yaw)) < 1.2 === dirSign > 0;
          const lz = isFront ? 1.0 : -1.0;
          const localPoint = new THREE.Vector3(wallSign > 0 ? -0.9 : 0.9, 0.56, lz);
          const localDir = new THREE.Vector3(-wallSign, 0.05, -wallSign * 0.25).normalize();
          const worldPoint = new THREE.Vector3(
            this.pos.x + fx * lz * 0.9 + s2.right.x * wallSign * 0.9,
            0.6,
            this.pos.z + fzDir * lz * 0.9 + s2.right.z * wallSign * 0.9,
          );
          this.impacts.push({ strength, worldPoint, localPoint, localDir, speedLoss: vn });
          this.damage = Math.min(1, this.damage + strength * 0.085);
          this.collisionCooldown = 0.45;
        }
      }
    }

    // ---------------------------------------------------------------- yaw / wrong-way detection
    const relYaw = wrapAngle(this.yaw - s2.yaw);
    const wrongNow = this.vLong > 3 && Math.abs(relYaw) > 1.85;
    this.wrongWayTime = wrongNow ? this.wrongWayTime + dt : Math.max(0, this.wrongWayTime - dt * 2);
    this.wrongWay = this.wrongWayTime > 0.8;

    // riding surface height + subtle crown
    const targetY = s2.pos.y + 0.035 + (1 - clamp(Math.abs(lat) / ROAD_HALF, 0, 1)) * 0.035;
    this.pos.y += (targetY - this.pos.y) * clamp(dt * 18, 0, 1);
    this.sampleSpeed = speed;
    void t;
  }

  getTelemetry(dt: number): Telemetry {
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);
    const speed = this.speed;
    let maxSlip = 0;
    for (const w of this.wheels) maxSlip = Math.max(maxSlip, Math.abs(w.slipAngle), w.longSlip * 0.7);
    return {
      speedMs: speed,
      speedKmh: speed * 3.6,
      rpm: this.rpm,
      gear: this.gear,
      throttle: this.throttle,
      brake: this.brake,
      steer: -this.steerVis,
      handbrake: this.handbrake,
      slip: clamp(maxSlip, 0, 1.5),
      lateralG: this.aLatSmooth / G,
      longitudinalG: this.aLongSmooth / G,
      damage: Math.min(1, this.damage),
      wheels: this.wheels,
      surface: this.lastSurface,
      offTrack: this.offTrack,
      wrongWay: this.wrongWay,
      yawRate: this.yawRate,
      yaw: this.yaw,
      steerAngle: this.steerAngle,
      engineLoad: this.engineLoad,
      pos: { x: this.pos.x, y: this.pos.y, z: this.pos.z },
      reversing: this.gear < 0,
      shiftFlash: this.shiftFlash,
      limiter: 7500,
      limiterFlash: this.limiterFlash,
      limiterActive: this.limiterActive,
      nitro: this.nitro,
      nitroActive: this.nitroActive,
      launchActive: this.launchActive,
      antiLagActive: this.antiLagActive,
      grade: this.projection?.sample?.grade ?? 0,
    } as Telemetry & { vLat?: number };
  }

  get worldVelocity(): THREE.Vector3 {
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);
    return new THREE.Vector3(this.vLong * fx + this.vLat * rx, 0, this.vLong * fz + this.vLat * rz);
  }

  consumeImpacts(): ImpactEvent[] {
    if (!this.impacts.length) return [];
    const out = this.impacts;
    this.impacts = [];
    return out;
  }

  repair(): void {
    this.damage = 0;
    this.vLat = 0;
    this.vLong = 0;
    this.yawRate = 0;
  }
}

export const CAR_SPEC = {
  mass: MASS,
  wheelbase: WHEELBASE,
  a: A_CG,
  b: B_CG,
  halfTrack: HALF_TRACK_PHYS,
  wheelRadius: WHEEL_R,
  frontZ: 1.36,
  rearZ: -1.32,
  visualHalfTrack: 0.855,
  gears: GEAR_RATIOS,
  finalDrive: FINAL_DRIVE,
};
