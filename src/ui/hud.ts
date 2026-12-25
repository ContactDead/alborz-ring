import type { Telemetry } from '../types';
import { Track } from '../track/core';
import { formatLapTime, getLang, t } from '../i18n';

const $ = <T extends HTMLElement>(sel: string): T => document.querySelector(sel) as T;

export class HUD {
  readonly root = $('#hud');
  private timeEl = $('#hud-time');
  private lastEl = $('#hud-last');
  private bestEl = $('#hud-best');
  private deltaEl = $('#hud-delta');
  private lapEl = $('#hud-lap');
  private lapsEl = $('#hud-laps');
  private lapSlash = $('#hud-lap-slash');
  private gearEl = $('#hud-gear');
  private speedEl = $('#hud-speed');
  private rpmEl = $('#hud-rpm');
  private damageEl = $('#hud-damage');
  private barNitro = $('#bar-nitro');
  private nosRow = document.querySelector('.tele-row--nos') as HTMLElement;
  private driftEl = $('#drift-meter');
  private driftScoreEl = $('#drift-score');
  private driftMultEl = $('#drift-mult');
  private driftTimer = 0;
  private barThrottle = $('#bar-throttle');
  private barBrake = $('#bar-brake');
  private steerDot = $('#steer-dot');
  private modeEl = $('#hud-mode');
  private clockEl = $('#hud-clock');
  private warningEl = $('#hud-warning');
  private messageEl = $('#hud-message');
  private tireCells = Array.from(document.querySelectorAll<HTMLElement>('#tire-grid i'));
  private hintsEl = document.querySelector('.hud__hints') as HTMLElement;
  private speedoCtx: CanvasRenderingContext2D;
  private mapCtx: CanvasRenderingContext2D;
  private mapBase: HTMLCanvasElement;
  private mapTransform: { ox: number; oy: number; scale: number; minX: number; maxZ: number } = { ox: 0, oy: 0, scale: 1, minX: 0, maxZ: 0 };
  private messageTimer = 0;
  private hintFadeTimer = 0;
  lastWarning = '';
  private minimapW = 220;
  private minimapH = 156;
  progress = 0;
  yaw = 0;

  constructor(private track: Track) {
    this.speedoCtx = ($('#speedo-canvas') as HTMLCanvasElement).getContext('2d')!;
    this.mapCtx = ($('#minimap') as HTMLCanvasElement).getContext('2d')!;
    this.mapBase = document.createElement('canvas');
    this.mapBase.width = this.minimapW * 2;
    this.mapBase.height = this.minimapH * 2;
    this.prepareMinimap();
  }

  private prepareMinimap(): void {
    const pts = this.track.mapPoints;
    let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
    for (const p of pts) {
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
    }
    const pad = 20 * 2;
    const w = this.mapBase.width - pad * 2;
    const h = this.mapBase.height - pad * 2;
    const scale = Math.min(w / (maxX - minX), h / (maxZ - minZ));
    const ox = pad + (w - (maxX - minX) * scale) / 2;
    const oy = pad + (h - (maxZ - minZ) * scale) / 2;
    this.mapTransform = { ox, oy, scale, minX, maxZ };
    const ctx = this.mapBase.getContext('2d')!;
    const toXY = (x: number, z: number): [number, number] => [ox + (x - minX) * scale, oy + (maxZ - z) * scale];
    ctx.clearRect(0, 0, this.mapBase.width, this.mapBase.height);
    // faint track bed
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const drawPath = () => {
      ctx.beginPath();
      for (let i = 0; i < pts.length; i += 4) {
        const [x, y] = toXY(pts[i].x, pts[i].z);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
    };
    ctx.strokeStyle = 'rgba(4, 6, 8, 0.9)';
    ctx.lineWidth = 13;
    drawPath();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 6;
    drawPath();
    ctx.stroke();
    const grad = ctx.createLinearGradient(0, 0, this.mapBase.width, this.mapBase.height);
    grad.addColorStop(0, '#ff8a4c');
    grad.addColorStop(0.5, '#ffbf45');
    grad.addColorStop(1, '#ff5a24');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 3.2;
    ctx.shadowColor = 'rgba(255, 90, 36, 0.55)';
    ctx.shadowBlur = 10;
    drawPath();
    ctx.stroke();
    ctx.shadowBlur = 0;
    // start line tick
    const sp = this.track.sampleAtDistance(this.track.startDist);
    const [sx, sy] = toXY(sp.pos.x, sp.pos.z);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(sx, sy, 4, 0, Math.PI * 2);
    ctx.fill();
    // sector dots
    for (const sd of this.track.sectors.slice(1)) {
      const ss = this.track.sampleAtDistance(sd);
      const [dx, dy] = toXY(ss.pos.x, ss.pos.z);
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.beginPath();
      ctx.arc(dx, dy, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  updateTelemetry(tel: Telemetry): void {
    this.speedEl.textContent = String(Math.round(tel.speedKmh));
    this.gearEl.textContent = tel.gear < 0 ? 'R' : String(tel.gear);
    this.rpmEl.textContent = String(Math.round(tel.rpm / 10) * 10);
    this.damageEl.textContent = `${Math.round(tel.damage * 100)}%`;
    if (this.barNitro) this.barNitro.style.width = `${Math.round(Math.min(1, tel.nitro) * 100)}%`;
    this.nosRow?.classList.toggle('is-active', tel.nitroActive);
    this.barThrottle.style.width = `${Math.round(Math.min(1, tel.throttle) * 100)}%`;
    this.barBrake.style.width = `${Math.round(Math.min(1, tel.brake) * 100)}%`;
    this.steerDot.style.transform = `translateX(${(tel.steer * 36).toFixed(1)}px)`;
    this.tireCells.forEach((cell, i) => {
      const w = tel.wheels[i];
      const slip = Math.max(Math.abs(w.slipAngle) * 3.6, w.longSlip * 2.6);
      cell.style.setProperty('--slip', String(Math.min(1, slip).toFixed(2)));
    });
    this.yaw = tel.yaw;
    this.drawSpeedo(tel);
    this.drawMinimap();
  }

  setDrift(score: number, combo: number, hot: boolean): void {
    this.driftTimer = hot ? 1.1 : Math.max(0, this.driftTimer - 1 / 60);
    const on = this.driftTimer > 0;
    this.driftEl.classList.toggle('is-on', on);
    this.driftEl.classList.toggle('is-hot', hot && combo > 2.2);
    if (on) {
      this.driftScoreEl.textContent = String(Math.round(score));
      this.driftMultEl.textContent = `×${(1 + combo * 0.35).toFixed(1)}`;
    }
  }

  setProgress(p: number): void {
    this.progress = ((p % this.track.length) + this.track.length) % this.track.length;
  }

  setSession(modeLabel: string, clock: string): void {
    this.modeEl.textContent = modeLabel;
    this.clockEl.textContent = clock;
  }

  setLapTimes(lapTime: number, last: number | null, best: number | null, delta: number | null, liveDelta: boolean): void {
    this.timeEl.textContent = formatLapTime(lapTime, false);
    this.lastEl.textContent = formatLapTime(last);
    this.bestEl.textContent = formatLapTime(best);
    if (delta == null) {
      this.deltaEl.textContent = '±0.000';
      this.deltaEl.classList.remove('is-slow');
    } else {
      this.deltaEl.textContent = `${delta >= 0 ? '+' : '−'}${Math.abs(delta).toFixed(3)}`;
      this.deltaEl.classList.toggle('is-slow', delta > 0);
    }
    void liveDelta;
  }

  setLap(lap: number, total: number): void {
    if (total <= 0) {
      this.lapEl.textContent = '∞';
      this.lapSlash.style.display = 'none';
      this.lapsEl.textContent = '';
    } else {
      this.lapEl.textContent = String(Math.min(lap, total));
      this.lapSlash.style.display = '';
      this.lapsEl.textContent = String(total);
    }
  }

  message(title: string, sub = '', best = false, duration = 2.2): void {
    const b = this.messageEl.querySelector('b')!;
    const s = this.messageEl.querySelector('span')!;
    b.textContent = title;
    s.textContent = sub;
    this.messageEl.classList.toggle('is-best', best);
    this.messageEl.classList.add('is-on');
    this.messageTimer = duration;
  }

  warning(text: string | null): void {
    if ((text ?? '') === this.lastWarning) return;
    this.lastWarning = text ?? '';
    if (text) {
      this.warningEl.textContent = text;
      this.warningEl.classList.add('is-on');
    } else {
      this.warningEl.classList.remove('is-on');
    }
  }

  tick(dt: number): void {
    if (this.messageTimer > 0) {
      this.messageTimer -= dt;
      if (this.messageTimer <= 0) this.messageEl.classList.remove('is-on');
    }
    if (this.hintFadeTimer >= 0) {
      this.hintFadeTimer += dt;
      if (this.hintFadeTimer > 9) {
        this.hintsEl.classList.add('is-faded');
        this.hintFadeTimer = -1;
      }
    }
  }

  resetHints(): void {
    this.hintFadeTimer = 0;
    this.hintsEl.classList.remove('is-faded');
  }

  private drawSpeedo(tel: Telemetry): void {
    const c = this.speedoCtx;
    const W = 520, H = 300;
    const cx = 260, cy = 252;
    const start = (146 * Math.PI) / 180;
    const sweep = (248 * Math.PI) / 180;
    c.clearRect(0, 0, W, H);
    const R = 200;
    // glass backing arc
    c.lineCap = 'round';
    c.strokeStyle = 'rgba(8, 11, 15, 0.55)';
    c.lineWidth = 30;
    c.beginPath();
    c.arc(cx, cy, R - 12, start, start + sweep);
    c.stroke();
    c.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    c.lineWidth = 1.5;
    c.beginPath();
    c.arc(cx, cy, R + 8, start, start + sweep);
    c.stroke();

    // ticks & labels
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const maxSpeed = 340;
    for (let v = 0; v <= maxSpeed; v += 20) {
      const a = start + sweep * (v / maxSpeed);
      const major = v % 40 === 0;
      const r1 = R + 4;
      const r2 = R + (major ? 17 : 10);
      c.strokeStyle = v >= 320 ? 'rgba(255, 94, 64, 0.95)' : major ? 'rgba(255,255,255,0.88)' : 'rgba(255,255,255,0.36)';
      c.lineWidth = major ? 2.4 : 1.2;
      c.beginPath();
      c.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      c.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
      c.stroke();
      if (major) {
        const rl = R - 26;
        c.fillStyle = v >= 320 ? 'rgba(255, 110, 80, 0.95)' : 'rgba(255,255,255,0.55)';
        c.font = '600 17px "Barlow Condensed", sans-serif';
        c.fillText(String(v), cx + Math.cos(a) * rl, cy + Math.sin(a) * rl);
      }
    }
    // speed progress
    const frac = Math.min(1, tel.speedKmh / maxSpeed);
    const endSpeed = start + sweep * frac;
    const grad = c.createLinearGradient(cx - R, cy, cx + R, cy);
    grad.addColorStop(0, '#ffd27a');
    grad.addColorStop(0.55, '#ff8a3c');
    grad.addColorStop(1, '#ff3d2e');
    c.strokeStyle = grad;
    c.lineWidth = 6;
    c.lineCap = 'round';
    c.beginPath();
    c.arc(cx, cy, R, start, endSpeed);
    c.stroke();
    // bright head
    c.fillStyle = '#fff4e6';
    c.shadowColor = '#ff7a3c';
    c.shadowBlur = 14;
    c.beginPath();
    c.arc(cx + Math.cos(endSpeed) * R, cy + Math.sin(endSpeed) * R, 4.2, 0, Math.PI * 2);
    c.fill();
    c.shadowBlur = 0;

    // RPM inner arc
    const rR = 148;
    const rpmFrac = Math.min(1, tel.rpm / 8000);
    c.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    c.lineWidth = 5;
    c.beginPath();
    c.arc(cx, cy, rR, start + 0.05, start + sweep - 0.05);
    c.stroke();
    // redline zone
    c.strokeStyle = 'rgba(255, 70, 50, 0.55)';
    c.lineWidth = 5;
    c.beginPath();
    c.arc(cx, cy, rR, start + sweep * 0.9, start + sweep - 0.05);
    c.stroke();
    const hot = tel.rpm > 7000 || tel.limiterFlash > 0;
    c.strokeStyle = hot ? '#ff4034' : rpmFrac > 0.65 ? '#ffb23c' : '#f4f0e6';
    c.lineWidth = 5;
    c.beginPath();
    c.arc(cx, cy, rR, start + 0.05, start + 0.05 + (sweep - 0.1) * rpmFrac);
    c.stroke();

    // subtle center ring & baseline
    c.strokeStyle = 'rgba(255,255,255,0.1)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(cx - 216, cy + 20);
    c.lineTo(cx - 80, cy + 20);
    c.moveTo(cx + 80, cy + 20);
    c.lineTo(cx + 216, cy + 20);
    c.stroke();
    const status = tel.launchActive ? t('hud.launch') : tel.nitroActive ? t('hud.nos') : tel.antiLagActive ? t('hud.antilag') : tel.limiterActive || tel.limiterFlash > 0.3 ? t('hud.cutoff') : '';
    if (status) {
      c.fillStyle = tel.launchActive ? '#ffd15c' : tel.nitroActive ? '#72dcff' : tel.antiLagActive ? '#ffb347' : '#ff4a3a';
      c.shadowColor = c.fillStyle;
      c.shadowBlur = 14;
      c.font = `700 15px ${getLang() === 'fa' ? 'Vazirmatn' : '"Barlow Condensed"'}, sans-serif`;
      c.fillText(status, cx, cy + 19);
      c.shadowBlur = 0;
    } else {
      c.fillStyle = 'rgba(255,255,255,0.34)';
      c.font = '600 10px "Barlow Condensed", sans-serif';
      c.fillText('S A K U R A   R I N G', cx, cy + 20);
    }
  }

  private drawMinimap(): void {
    const c = this.mapCtx;
    const W = this.minimapW, H = this.minimapH;
    c.clearRect(0, 0, W, H);
    c.drawImage(this.mapBase, 0, 0, W, H);
    // car marker
    const s = this.track.sampleAtDistance(this.track.startDist + this.progress);
    const { ox, oy, scale, minX, maxZ } = this.mapTransform;
    const x = (ox + (s.pos.x - minX) * scale) / 2;
    const y = (oy + (maxZ - s.pos.z) * scale) / 2;
    const pulse = (Math.sin(performance.now() * 0.006) + 1) * 0.5;
    c.fillStyle = `rgba(255, 90, 36, ${0.22 - pulse * 0.12})`;
    c.beginPath();
    c.arc(x, y, 13 + pulse * 6, 0, Math.PI * 2);
    c.fill();
    c.save();
    c.translate(x, y);
    // map coordinates: +x right, -z up. Car heading (sin yaw, cos yaw) in x,z -> map (sin yaw, -cos yaw).
    c.rotate(Math.atan2(Math.sin(this.yaw), -Math.cos(this.yaw)) + Math.PI / 2);
    c.fillStyle = '#fff6ec';
    c.shadowColor = '#ff5a24';
    c.shadowBlur = 8;
    c.beginPath();
    c.moveTo(0, -7.5);
    c.lineTo(5.5, 6);
    c.lineTo(0, 3);
    c.lineTo(-5.5, 6);
    c.closePath();
    c.fill();
    c.restore();
  }
}

export function modeLabelKey(mode: string): string {
  return mode === 'free' ? 'mode.free' : mode === 'night' ? 'mode.night' : 'mode.timeattack';
}

export function localizedLapMessage(key: string): string {
  return t(key);
}
