import './style.css';
import * as THREE from 'three';
import { registerSW } from 'virtual:pwa-register';
import { World } from './track/world';
import { CarModel } from './vehicle/model';
import { VehiclePhysics } from './vehicle/physics';
import { Effects } from './fx/effects';
import { PostFX } from './fx/postfx';
import { AudioEngine } from './audio/engine';
import { HUD } from './ui/hud';
import { applyI18n, formatLapTime, getLang, setLang, t } from './i18n';
import {
  DEFAULT_SETTINGS,
  PAINTS,
  loadSettings,
  saveSettings,
  type CameraMode,
  type DriveInput,
  type ModeId,
  type PaintId,
  type Quality,
  type Settings,
  type Telemetry,
  type TireId,
  type Weather,
} from './types';
import { CAR_SPEC } from './vehicle/physics';
import { CARS, getCar, type CarId, type CarPreset } from './cars';

const $ = <T extends HTMLElement>(sel: string): T => document.querySelector(sel) as T;
const $$ = <T extends HTMLElement>(sel: string): T[] => Array.from(document.querySelectorAll(sel));
const pad2 = (n: number) => String(n).padStart(2, '0');
const clockString = (minutes: number) => {
  const h = Math.floor(minutes / 60) % 24;
  const m = Math.floor(minutes % 60);
  return `${pad2(h)}:${pad2(m)}`;
};
const clamp = THREE.MathUtils.clamp;
const CAMERA_MODES: CameraMode[] = ['chase', 'close', 'hood', 'cockpit', 'cinematic'];
const PAINT_IDS: PaintId[] = ['rosso', 'giallo', 'blu', 'verde', 'argento', 'nero'];

type GameState = 'menu' | 'countdown' | 'racing' | 'finished';

function nextFrame(): Promise<void> {
  return new Promise((r) => requestAnimationFrame(() => r()));
}

class Game {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly world: World;
  car: CarModel;
  readonly physics: VehiclePhysics;
  readonly effects: Effects;
  readonly post: PostFX;
  readonly audio = new AudioEngine();
  readonly hud: HUD;

  settings: Settings;
  state: GameState = 'menu';
  paused = false;
  mode: ModeId = 'timeattack';
  totalLaps = 3;
  lap = 1;
  lapTime = 0;
  lastLap: number | null = null;
  bestLap: number | null = null;
  bestByMode: Record<string, number | null> = {};
  private currentZones: number[] = [];
  private bestZones: number[] | null = null;
  private lastZone = -1;
  private currentDelta: number | null = null;
  private prevProgress = 0;
  private zoneCount = 24;
  private progress = 0;
  private driftScore = 0;
  private driftCombo = 0;
  private driftHot = false;
  private finishTimer = 0;
  private pausedForSettings = false;
  private settingsFromPause = false;

  // input
  private keys = new Set<string>();
  private shiftUpQueued = false;
  private shiftDownQueued = false;
  autoInput: DriveInput | null = null;
  private touchState = { left: false, right: false, gas: false, brake: false, handbrake: false, nitro: false };
  private padPrevButtons: boolean[] = [];
  private isTouch = false;

  // timing / loop
  lastTime = 0;
  elapsed = 0;
  private accumulator = 0;
  private fixedStep = 1 / 120;
  private countdownElapsed = 0;
  private countdownTotal = 3.9;
  private countdownLastNum = '';
  private goLightsTimer = 0;
  private parts = 0;
  private frames = 0;
  private fps = 60;
  private fpsTimer = 0;
  lastTelemetry!: Telemetry;

  // camera
  private cameraModeIdx = 0;
  private camLook = new THREE.Vector3();
  private fov = 44;
  private shake = 0;
  private camInit = false;

  // environment override for the Night Shift session
  private envBackup: { time: number; weather: Weather } | null = null;
  private currentCarId: CarId = 'supra';

  // settings persistence
  private saveTimer = 0;
  private deferredInstall: any = null;
  private toastTimer = 0;
  debugFreeze = false;
  debugNoRender = false;
  private perfScale = 1;
  private perfClock = 0;

  constructor(settings: Settings, renderer: THREE.WebGLRenderer) {
    this.settings = settings;
    this.renderer = renderer;
    this.camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.12, 6500);
    this.scene.add(this.camera);

    this.world = new World(this.scene, renderer);
    this.physics = new VehiclePhysics(this.world.track);
    this.currentCarId = getCar(settings.car).id;
    this.physics.setCar(getCar(this.currentCarId));
    this.car = new CarModel(getCar(this.currentCarId));
    this.scene.add(this.car.root);
    this.hud = new HUD(this.world.track);
    this.effects = new Effects(this.scene);
    this.post = new PostFX(renderer, this.scene, this.camera, window.innerWidth, window.innerHeight);
    this.lastTelemetry = this.physics.getTelemetry(0);
    this.currentZones = new Array(this.zoneCount).fill(0);
    this.loadRecords();
    this.updateTrackStats();
    this.setupInput();
    this.bindUI();
    this.applySettings(true);
    this.placeInPaddock();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  private carDescription(preset: CarPreset): string {
    if (getLang() === 'fa') {
      return `${preset.engine} · ${preset.layout}. ${preset.hp} اسب بخار، ${preset.torque} نیوتن‌متر، ${preset.weightKg} کیلوگرم. یک ساخت کاستوم جی‌دی‌ام برای مسیر هانامی کوه فوجی، با کنترل لانچ، نیتروژن و شاسی تنظیم‌شده برای پیچ‌های میان شکوفه‌ها.`;
    }
    return `${preset.engine} · ${preset.layout}. ${preset.hp} hp / ${preset.torque} Nm / ${preset.weightKg} kg. A custom JDM build tuned for the Hanami Run at Mount Fuji, with launch control, NOS and a chassis set up for the blossom-lined switchbacks.`;
  }

  updateCarUI(): void {
    const preset = this.car?.preset ?? getCar(this.settings.car);
    const title = `${preset.name} <em>${preset.model}</em>`;
    const panelTitle = document.getElementById('car-panel-title');
    if (panelTitle) panelTitle.innerHTML = title;
    const gTitle = document.getElementById('garage-title');
    if (gTitle) gTitle.innerHTML = title;
    const gDesc = document.getElementById('garage-desc');
    if (gDesc) gDesc.textContent = this.carDescription(preset);
    const setText = (id: string, text: string) => { const el = document.getElementById(id); if (el) el.textContent = text; };
    setText('car-panel-hp', preset.hp.toLocaleString('en-US'));
    setText('car-panel-torque', preset.torque.toLocaleString('en-US'));
    setText('car-panel-kg', preset.weightKg.toLocaleString('en-US'));
    const accel = document.getElementById('car-panel-accel');
    if (accel) accel.innerHTML = `${preset.zeroTo100}<small>s</small>`;
    const layout = document.getElementById('car-panel-layout');
    if (layout) layout.textContent = `${preset.layout}`;
    const gPower = document.getElementById('garage-power');
    if (gPower) gPower.innerHTML = `${preset.hp} <small>hp</small>`;
    const gTorque = document.getElementById('garage-torque');
    if (gTorque) gTorque.innerHTML = `${preset.torque} <small>Nm</small>`;
    const gWeight = document.getElementById('garage-weight');
    if (gWeight) gWeight.innerHTML = `${preset.weightKg.toLocaleString('en-US')} <small>kg</small>`;
    const gGrip = document.getElementById('garage-grip');
    if (gGrip) gGrip.innerHTML = `${preset.gripG} <small>g</small>`;
    setText('garage-balance', preset.balance);
    const gTop = document.getElementById('garage-top');
    if (gTop) gTop.innerHTML = `${preset.topSpeed} <small>km/h</small>`;
    const bar = (id: string, v: number) => { const el = document.getElementById(id); if (el) el.style.setProperty('--v', `${Math.round(Math.max(5, Math.min(100, v)))}%`); };
    bar('garage-power-bar', (preset.hp / 660) * 100);
    bar('garage-torque-bar', (preset.torque / 800) * 100);
    bar('garage-weight-bar', 100 - ((preset.weightKg - 1100) / 600) * 40);
    bar('garage-grip-bar', (parseFloat(preset.gripG) / 1.4) * 100);
    bar('garage-balance-bar', parseFloat(preset.balance.split(':')[0]));
    bar('garage-top-bar', (preset.topSpeed / 330) * 100);
    $$('#garage-tabs button').forEach((b) => b.classList.toggle('is-active', b.dataset.car === preset.id));
  }

  setCar(id: CarId): void {
    const preset = getCar(id);
    if (preset.id === this.car.preset.id) return;
    this.settings.car = preset.id;
    this.settings.paint = preset.paint;
    this.physics.setCar(preset);
    this.physics.repair();
    this.scene.remove(this.car.root);
    this.car = new CarModel(preset);
    this.scene.add(this.car.root);
    this.currentCarId = preset.id;
    this.lastTelemetry = this.physics.getTelemetry(0);
    this.car.update(this.lastTelemetry, 0.016);
    this.applySettings(true);
    if (this.state === 'menu') this.placeInPaddock();
    else this.car.setPaint(this.settings.paint);
  }

  private updateTrackStats(): void {
    const tr = this.world.track;
    const lenEl = document.getElementById('stat-length');
    if (lenEl) lenEl.textContent = (tr.length / 1000).toFixed(2);
    const elevEl = document.getElementById('stat-elev');
    if (elevEl) elevEl.innerHTML = getLang() === 'fa' ? `${Math.round(tr.bounds.maxY - tr.bounds.minY)}<span> متر</span>` : `${Math.round(tr.bounds.maxY - tr.bounds.minY)}<span>m</span>`;
    let turns = 0;
    let sign = 0;
    let gap = 0;
    for (let i = 0; i < tr.count; i += 3) {
      const c = tr.samples[i].curv;
      if (Math.abs(c) > 0.0048) {
        const sg = Math.sign(c);
        if (sg !== sign || gap > 22) {
          turns++;
          sign = sg;
        }
        gap = 0;
      } else gap++;
    }
    const turnsEl = document.getElementById('stat-turns');
    if (turnsEl) turnsEl.textContent = String(turns);
  }

  // ---------------------------------------------------------------- setup & settings
  private loadRecords(): void {
    for (const m of ['timeattack', 'night', 'free']) {
      const raw = localStorage.getItem(`alborz.best.${m}`);
      this.bestByMode[m] = raw ? Number(raw) || null : null;
    }
  }

  private saveBest(): void {
    if (this.bestLap != null) {
      try {
        localStorage.setItem(`alborz.best.${this.mode}`, String(this.bestLap));
      } catch {
        /* ignore */
      }
    }
  }

  applySettings(persist = false): void {
    this.world.applySettings(this.settings);
    this.effects.setWetness(this.world.lighting.wetness);
    this.effects.setQuality(this.settings.quality);
    this.physics.setConditions(this.settings.weather);
    this.car.setPaint(this.settings.paint);
    this.post.setQuality(this.settings.quality);
    this.renderer.toneMappingExposure = this.world.lighting.exposure;
    this.audio.setVolumes(this.settings.master, this.settings.engine, this.muteFlag);
    this.applyPixelRatio();
    this.syncSettingsUI();
    this.updateCarUI();
    this.updateSessionLabels();
    if (persist) this.scheduleSave();
  }

  private get muteFlag(): boolean {
    return $('#btn-mute').classList.contains('is-muted');
  }

  private applyPixelRatio(): void {
    const cap = this.settings.quality === 'ultra' ? 1.5 : this.settings.quality === 'high' ? 1.2 : 0.95;
    const dpr = Math.min(window.devicePixelRatio || 1, cap) * this.perfScale;
    this.renderer.setPixelRatio(dpr);
    this.resize();
  }

  private scheduleSave(): void {
    window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => saveSettings(this.settings), 250);
  }

  syncSettingsUI(): void {
    const s = this.settings;
    const timeEl = $('#set-time') as HTMLInputElement;
    if (timeEl) timeEl.value = String(Math.round(s.timeMinutes));
    $('#out-time').textContent = clockString(s.timeMinutes);
    $('#out-master').textContent = `${Math.round(s.master * 100)}%`;
    $('#out-engine').textContent = `${Math.round(s.engine * 100)}%`;
    ($('#set-master') as HTMLInputElement).value = String(Math.round(s.master * 100));
    ($('#set-engine') as HTMLInputElement).value = String(Math.round(s.engine * 100));
    $$('#time-presets button').forEach((b) => b.classList.toggle('is-active', Math.abs(Number(b.dataset.time) - s.timeMinutes) < 8));
    $$('#weather-row button').forEach((b) => b.classList.toggle('is-active', b.dataset.weather === s.weather));
    $$('#tire-row button').forEach((b) => b.classList.toggle('is-active', b.dataset.tire === s.tire));
    $$('#trans-row button').forEach((b) => b.classList.toggle('is-active', b.dataset.trans === s.transmission));
    $$('#quality-row button').forEach((b) => b.classList.toggle('is-active', b.dataset.quality === s.quality));
    $$('#paint-row button, #paint-row-garage button').forEach((b) => b.classList.toggle('is-active', b.dataset.paint === s.paint));
    $$('.switch').forEach((sw) => sw.classList.toggle('is-on', Boolean((s as any)[sw.dataset.toggle!])));
  }

  // ---------------------------------------------------------------- UI wiring
  private bindUI(): void {
    $('#btn-start').addEventListener('click', () => this.startSession());
    $('#btn-lang').addEventListener('click', () => this.toggleLang());
    $('#btn-mute').addEventListener('click', () => this.toggleMute());
    $('#btn-settings').addEventListener('click', () => this.openSettings(false));
    $('#btn-garage').addEventListener('click', () => this.openModal('garage'));
    $('#btn-garage-close').addEventListener('click', () => this.closeModal('garage'));
    $$('#garage-tabs button').forEach((b) => b.addEventListener('click', () => { this.setCar(b.dataset.car as CarId); this.audio.uiTick('confirm'); }));
    $$('[data-close]').forEach((b) => b.addEventListener('click', () => this.closeModal(b.dataset.close!)));
    $('#btn-pause-settings').addEventListener('click', () => this.openSettings(true));
    $('#btn-resume').addEventListener('click', () => {
      if (this.state === 'finished') this.startSession();
      else this.resumeRace();
    });
    $('#btn-restart').addEventListener('click', () => this.startSession());
    $('#btn-exit').addEventListener('click', () => this.exitToMenu());
    $('#btn-reset-records').addEventListener('click', () => {
      localStorage.removeItem('alborz.best.timeattack');
      localStorage.removeItem('alborz.best.night');
      localStorage.removeItem('alborz.best.free');
      this.bestByMode = { timeattack: null, night: null, free: null };
      if (this.state !== 'racing') this.bestLap = null;
      this.toast(t('toast.saved'));
    });
    $$('.modal').forEach((m) => {
      m.addEventListener('mousedown', (e) => {
        if (e.target === m && m.id !== 'pause') {
          this.closeModal(m.id);
        }
      });
    });
    $$('#mode-list .mode').forEach((b) => {
      b.addEventListener('click', () => {
        this.mode = (b.dataset.mode as ModeId) || 'timeattack';
        $$('#mode-list .mode').forEach((x) => x.classList.toggle('is-active', x === b));
        this.updateSessionLabels();
        this.audio.uiTick('click');
      });
    });

    // Environment controls
    const timeInput = $('#set-time') as HTMLInputElement;
    timeInput.addEventListener('input', () => {
      this.settings.timeMinutes = Number(timeInput.value);
      this.applySettings(true);
      this.audio.uiTick('click');
    });
    $$('#time-presets button').forEach((b) => {
      b.addEventListener('click', () => {
        this.settings.timeMinutes = Number(b.dataset.time);
        this.applySettings(true);
      });
    });
    $$('#weather-row button').forEach((b) => {
      b.addEventListener('click', () => {
        this.settings.weather = b.dataset.weather as Weather;
        this.applySettings(true);
        this.audio.uiTick('click');
      });
    });
    $$('#paint-row button, #paint-row-garage button').forEach((b) => {
      b.addEventListener('click', () => {
        this.settings.paint = b.dataset.paint as PaintId;
        this.applySettings(true);
        this.audio.uiTick('click');
      });
    });
    $$('#tire-row button').forEach((b) => {
      b.addEventListener('click', () => {
        this.settings.tire = b.dataset.tire as TireId;
        this.applySettings(true);
      });
    });
    $$('#trans-row button').forEach((b) => {
      b.addEventListener('click', () => {
        this.settings.transmission = b.dataset.trans as 'auto' | 'manual';
        this.applySettings(true);
      });
    });
    $$('.switch').forEach((sw) => {
      sw.addEventListener('click', () => {
        const key = sw.dataset.toggle as 'tc' | 'abs' | 'esp' | 'autoHeadlights' | 'launchControl' | 'antiLag';
        (this.settings as any)[key] = !(this.settings as any)[key];
        this.applySettings(true);
        this.audio.uiTick('click');
      });
    });
    const master = $('#set-master') as HTMLInputElement;
    master.addEventListener('input', () => {
      this.settings.master = Number(master.value) / 100;
      this.applySettings(true);
    });
    const engineVol = $('#set-engine') as HTMLInputElement;
    engineVol.addEventListener('input', () => {
      this.settings.engine = Number(engineVol.value) / 100;
      this.applySettings(true);
    });
    $$('#quality-row button').forEach((b) => {
      b.addEventListener('click', () => {
        this.settings.quality = b.dataset.quality as Quality;
        this.perfScale = 1;
        this.applySettings(true);
        this.renderer.shadowMap.needsUpdate = true;
      });
    });

    // Touch controls
    this.isTouch = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    $$('#touch [data-touch]').forEach((b) => {
      const action = b.dataset.touch!;
      if (action === 'camera' || action === 'pause') {
        b.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          if (action === 'camera') this.cycleCamera();
          else this.togglePause();
        });
        return;
      }
      const press = (e: PointerEvent) => {
        e.preventDefault();
        (this.touchState as any)[action] = true;
        b.classList.add('is-down');
      };
      const release = () => {
        (this.touchState as any)[action] = false;
        b.classList.remove('is-down');
      };
      b.addEventListener('pointerdown', press);
      b.addEventListener('pointerup', release);
      b.addEventListener('pointercancel', release);
      b.addEventListener('pointerleave', release);
    });

    // UI click ticks
    document.addEventListener('pointerdown', (e) => {
      const el = (e.target as HTMLElement).closest('button');
      if (el && !el.closest('#touch')) this.audio.uiTick(el.classList.contains('primary-btn') || el.classList.contains('launch-btn') ? 'confirm' : 'click');
    });

    // Install prompt
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredInstall = e;
      $('#btn-install').classList.remove('hidden');
    });
    $('#btn-install').addEventListener('click', async () => {
      if (!this.deferredInstall) return;
      this.deferredInstall.prompt();
      await this.deferredInstall.userChoice;
      this.deferredInstall = null;
      $('#btn-install').classList.add('hidden');
    });
    if (window.matchMedia('(display-mode: standalone)').matches) {
      $('#btn-install').classList.add('hidden');
    }
  }

  private setupInput(): void {
    window.addEventListener('keydown', (e) => {
      const code = e.code;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(code);
      if (code === 'KeyC' && (this.state === 'racing' || this.state === 'countdown')) this.cycleCamera();
      if (code === 'KeyR' && (this.state === 'racing' || this.state === 'countdown') && !this.paused) this.resetCar();
      if (code === 'Escape' || code === 'KeyP') {
        if (!$('#settings').classList.contains('hidden')) this.closeModal('settings');
        else if (!$('#garage').classList.contains('hidden')) this.closeModal('garage');
        else if (this.state === 'racing') this.togglePause();
      }
      if (code === 'KeyM') this.toggleMute();
      if (code === 'Enter' && this.state === 'menu') {
        if ($('#settings').classList.contains('hidden') && $('#garage').classList.contains('hidden')) this.startSession();
      }
      if (code === 'ShiftLeft' || code === 'ShiftRight' || code === 'KeyE') this.shiftUpQueued = true;
      if (code === 'ControlLeft' || code === 'ControlRight' || code === 'KeyQ') this.shiftDownQueued = true;
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'racing' && !this.paused) this.togglePause();
    });
  }

  private toggleLang(): void {
    this.settings.lang = getLang() === 'en' ? 'fa' : 'en';
    setLang(this.settings.lang);
    this.syncSettingsUI();
    this.updateCarUI();
    this.updateSessionLabels();
    this.updateTrackStats();
    this.updateCarUI();
    this.scheduleSave();
    this.camInit = false;
    this.toast(t('toast.lang'));
  }

  private toggleMute(): void {
    const btn = $('#btn-mute');
    btn.classList.toggle('is-muted');
    this.audio.setVolumes(this.settings.master, this.settings.engine, this.muteFlag);
  }

  private toast(text: string): void {
    const el = $('#toast');
    el.textContent = text;
    el.classList.add('is-on');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => el.classList.remove('is-on'), 2200);
  }

  private openModal(id: string): void {
    $('#' + id).classList.remove('hidden');
    if (id === 'garage') $('#garage').classList.remove('hidden');
  }

  private closeModal(id: string): void {
    const modal = $('#' + id);
    if (modal.classList.contains('hidden')) return;
    modal.classList.add('hidden');
    if (id === 'settings') {
      if (this.settingsFromPause) {
        this.settingsFromPause = false;
        $('#pause').classList.remove('hidden');
      } else if (this.pausedForSettings) {
        this.pausedForSettings = false;
        this.resumeRace();
      }
    }
    if (id === 'pause' && this.state === 'racing' && this.paused) {
      this.resumeRace();
    }
  }

  private openSettings(fromPause: boolean): void {
    this.settingsFromPause = fromPause;
    $('#pause').classList.add('hidden');
    if (this.state === 'racing' && !this.paused) {
      this.paused = true;
      this.pausedForSettings = !fromPause;
      this.audio.setRunning(false);
    }
    this.syncSettingsUI();
    $('#settings').classList.remove('hidden');
  }

  // ---------------------------------------------------------------- session lifecycle
  private placeInPaddock(): void {
    this.physics.placeOnGrid(7.2, 0);
    // Hero display spot: a scenic sweep on the north-east ridge of the circuit
    const s = this.world.track.sampleAtDistance(this.world.track.startDist + this.world.track.length * 0.145);
    const lat = 2.05;
    this.physics.pos.set(s.pos.x + s.right.x * lat, s.pos.y + 0.05, s.pos.z + s.right.z * lat);
    this.physics.yaw = s.yaw;
    this.physics.projection = this.world.track.nearestGlobal(this.physics.pos.x, this.physics.pos.z);
    this.physics.hint = this.physics.projection.index;
    this.physics.damage = 0;
    this.car.resetDamage();
    this.lastTelemetry = this.physics.getTelemetry(0);
    this.car.update(this.lastTelemetry, 0.016);
    this.camInit = false;
  }

  private restoreEnv(): void {
    if (this.envBackup) {
      this.settings.timeMinutes = this.envBackup.time;
      this.settings.weather = this.envBackup.weather;
      this.envBackup = null;
      this.applySettings(true);
    }
  }

  async startSession(): Promise<void> {
    this.closeModalSilent('settings');
    this.closeModalSilent('garage');
    this.closeModalSilent('pause');
    this.paused = false;
    this.restoreEnv();

    this.mode = (($('#mode-list .mode.is-active') as HTMLElement)?.dataset.mode as ModeId) || 'timeattack';
    if (this.mode === 'night') {
      this.envBackup = { time: this.settings.timeMinutes, weather: this.settings.weather };
      this.settings.timeMinutes = 1350;
      this.settings.weather = 'dry';
      this.applySettings(false);
    }
    this.physics.setConditions(this.settings.weather);
    this.totalLaps = this.mode === 'free' ? 0 : 3;
    this.lap = 1;
    this.lapTime = 0;
    this.lastLap = null;
    this.bestLap = this.bestByMode[this.mode] ?? null;
    this.bestZones = null;
    this.currentZones = new Array(this.zoneCount).fill(0);
    this.lastZone = -1;
    this.currentDelta = null;
    this.prevProgress = 0;
    this.progress = 0;
    this.finishTimer = 0;
    this.driftScore = 0;
    this.driftCombo = 0;
    this.driftHot = false;
    this.hud.setDrift(0, 0, false);
    this.countdownElapsed = 0;
    this.countdownLastNum = '';
    this.goLightsTimer = 0;
    this.state = 'countdown';
    this.accumulator = 0;

    this.physics.placeOnGrid(7.2, 0);
    this.physics.damage = 0;
    this.car.resetDamage();
    this.car.setHeadlights(1);
    this.effects.reset();
    this.lastTelemetry = this.physics.getTelemetry(0);
    this.car.update(this.lastTelemetry, 0.016);
    this.progress = this.world.track.wrapDist(this.physics.projection.dist - this.world.track.startDist);
    this.prevProgress = this.progress;
    this.hud.setProgress(this.progress);
    this.hud.setLap(1, this.totalLaps);
    this.hud.setLapTimes(0, null, this.bestLap, null, true);
    this.hud.resetHints();
    this.camInit = false;
    this.cameraModeIdx = 0;
    document.getElementById('cockpit-frame')?.classList.add('hidden');
    this.updateSessionLabels();

    $('#menu').classList.add('hidden');
    $('#hud').classList.remove('hidden');
    $('#countdown').classList.remove('hidden');
    $('#countdown').classList.remove('is-go');
    $('#countdown-num').textContent = '3';
    $('.countdown > span').textContent = t('hud.getReady');
    this.setStartLights(0, false);
    if (this.isTouch) $('#touch').classList.remove('hidden');
    this.audio.resume().catch(() => {});
    this.audio.setRunning(true);
    this.audio.uiTick('confirm');
  }

  private closeModalSilent(id: string): void {
    const el = $('#' + id);
    if (el) el.classList.add('hidden');
  }

  private resetCar(): void {
    this.physics.resetToTrack();
    this.physics.damage = 0;
    this.car.resetDamage();
    this.effects.reset();
    this.camInit = false;
    this.shake = 0;
    this.toast('↺');
  }

  private togglePause(): void {
    if (this.state !== 'racing') return;
    if (this.paused) this.resumeRace();
    else this.pauseRace();
  }

  private pauseRace(): void {
    if (this.state !== 'racing' || this.paused) return;
    this.paused = true;
    this.audio.setRunning(false);
    const pause = $('#pause');
    pause.querySelector('.modal__eyebrow')!.textContent = t('pause.eyebrow');
    pause.querySelector('h2')!.textContent = t('pause.title');
    $('#btn-resume').textContent = t('pause.resume');
    $('#btn-restart').classList.remove('hidden');
    $('#btn-pause-settings').classList.remove('hidden');
    pause.classList.remove('hidden');
  }

  private resumeRace(): void {
    if (this.state !== 'racing') return;
    this.paused = false;
    this.closeModalSilent('pause');
    this.closeModalSilent('settings');
    this.audio.setRunning(true);
  }

  private exitToMenu(): void {
    this.paused = false;
    this.closeModalSilent('pause');
    this.closeModalSilent('settings');
    this.closeModalSilent('garage');
    $('#hud').classList.add('hidden');
    document.getElementById('cockpit-frame')?.classList.add('hidden');
    $('#countdown').classList.add('hidden');
    $('#touch').classList.add('hidden');
    $('#menu').classList.remove('hidden');
    this.state = 'menu';
    this.audio.setRunning(false);
    this.restoreEnv();
    this.physics.repair();
    this.placeInPaddock();
    this.effects.reset();
    this.setStartLights(0, false);
    this.mode = (($('#mode-list .mode.is-active') as HTMLElement)?.dataset.mode as ModeId) || 'timeattack';
    this.updateSessionLabels();
  }

  private finishSession(): void {
    this.state = 'finished';
    this.finishTimer = 2.6;
    this.hud.message(t('hud.sessionComplete'), this.bestLap ? formatLapTime(this.bestLap) : '', true, 2.6);
    if (this.isTouch) $('#touch').classList.add('hidden');
  }

  private showResults(): void {
    this.audio.setRunning(false);
    const pause = $('#pause');
    pause.querySelector('.modal__eyebrow')!.textContent = t('hud.sessionComplete');
    pause.querySelector('h2')!.textContent = `${t('hud.best')} ${formatLapTime(this.bestLap)}`;
    $('#btn-resume').textContent = t('pause.restart');
    $('#btn-restart').classList.add('hidden');
    $('#btn-pause-settings').classList.add('hidden');
    pause.classList.remove('hidden');
    this.paused = true;
  }

  private cycleCamera(): void {
    this.cameraModeIdx = (this.cameraModeIdx + 1) % CAMERA_MODES.length;
    this.camInit = false;
    this.toast(t(`cam.${CAMERA_MODES[this.cameraModeIdx]}`));
  }

  private updateSessionLabels(): void {
    const label = this.mode === 'free' ? t('mode.free') : this.mode === 'night' ? t('mode.night') : t('mode.timeattack');
    this.hud.setSession(label, clockString(this.settings.timeMinutes));
  }

  // ---------------------------------------------------------------- input sampling
  private pressed(...codes: string[]): boolean {
    for (const c of codes) if (this.keys.has(c)) return true;
    return false;
  }

  private sampleInput(): DriveInput {
    if (this.autoInput) {
      return { ...this.autoInput };
    }
    const keyThrottle = this.pressed('KeyW', 'ArrowUp') ? 1 : 0;
    const keyBrake = this.pressed('KeyS', 'ArrowDown') ? 1 : 0;
    const keySteer = (this.pressed('KeyD', 'ArrowRight') ? 1 : 0) - (this.pressed('KeyA', 'ArrowLeft') ? 1 : 0);
    let throttle = keyThrottle;
    let brake = keyBrake;
    let steer = keySteer;
    let handbrake = this.pressed('Space');
    if (this.touchState.handbrake) handbrake = true;
    if (this.touchState.gas) throttle = 1;
    if (this.touchState.brake) brake = 1;
    if (this.touchState.left) steer -= 1;
    if (this.touchState.right) steer += 1;

    let padShiftUp = false;
    let padShiftDown = false;
    try {
      const gp = navigator.getGamepads?.()[0];
      if (gp) {
        const ax = gp.axes[0] ?? 0;
        if (Math.abs(ax) > 0.08) steer = clamp(steer + ax, -1, 1);
        const rt = gp.buttons[7]?.value ?? 0;
        const lt = gp.buttons[6]?.value ?? 0;
        if (rt > 0.03) throttle = Math.max(throttle, rt);
        if (lt > 0.03) brake = Math.max(brake, lt);
        if (gp.buttons[0]?.pressed) handbrake = true;
        const up = Boolean(gp.buttons[5]?.pressed);
        const down = Boolean(gp.buttons[4]?.pressed);
        padShiftUp = up && !this.padPrevButtons[5];
        padShiftDown = down && !this.padPrevButtons[4];
        this.padPrevButtons[5] = up;
        this.padPrevButtons[4] = down;
        const cam = Boolean(gp.buttons[3]?.pressed);
        if (cam && !this.padPrevButtons[3]) this.cycleCamera();
        this.padPrevButtons[3] = cam;
        const start = Boolean(gp.buttons[9]?.pressed);
        if (start && !this.padPrevButtons[9]) this.togglePause();
        this.padPrevButtons[9] = start;
      }
    } catch {
      /* gamepad API can throw in some privacy modes */
    }
    steer = clamp(steer, -1, 1);
    const input: DriveInput = {
      throttle,
      brake,
      steer,
      handbrake,
      nitro: this.pressed('KeyN', 'KeyF') || this.touchState.nitro,
      shiftUp: this.shiftUpQueued || padShiftUp,
      shiftDown: this.shiftDownQueued || padShiftDown,
    };
    this.shiftUpQueued = false;
    this.shiftDownQueued = false;
    return input;
  }

  private zeroInput(): DriveInput {
    return { throttle: 0, brake: 0, steer: 0, handbrake: true, nitro: false, shiftUp: false, shiftDown: false };
  }

  // ---------------------------------------------------------------- race timing
  private updateRace(dt: number): void {
    if (this.state !== 'racing') return;
    this.lapTime += dt;
    const L = this.world.track.length;
    const progress = this.world.track.wrapDist(this.world.track.nearest(this.physics.pos.x, this.physics.pos.z, this.physics.hint, 10).dist - this.world.track.startDist);
    this.progress = progress;
    const zone = Math.min(this.zoneCount - 1, Math.floor((progress / L) * this.zoneCount));
    if (zone !== this.lastZone) {
      if (this.lapTime > 2) {
        this.currentZones[zone] = this.lapTime;
        if (this.bestZones && this.bestZones[zone]) {
          this.currentDelta = this.lapTime - this.bestZones[zone];
        }
      }
      this.lastZone = zone;
    }
    const wrapped = this.prevProgress > L * 0.8 && progress < L * 0.2;
    this.prevProgress = progress;
    if (wrapped && this.lapTime > 5) {
      this.completeLap();
    }
    this.hud.setProgress(progress);
    this.hud.setLap(this.lap, this.totalLaps);
    this.hud.setLapTimes(this.lapTime, this.lastLap, this.bestLap, this.currentDelta, true);
  }

  private completeLap(): void {
    const time = this.lapTime;
    this.lastLap = time;
    let isBest = false;
    if (this.bestLap == null || time < this.bestLap) {
      this.bestLap = time;
      this.bestZones = this.currentZones.slice();
      isBest = true;
      this.bestByMode[this.mode] = time;
      this.saveBest();
    }
    this.currentZones = new Array(this.zoneCount).fill(0);
    this.currentDelta = null;
    this.lastZone = -1;
    this.lapTime = 0;

    if (this.mode === 'free') {
      this.hud.message(t('hud.lapComplete'), formatLapTime(time), isBest, 2.0);
      return;
    }
    this.lap++;
    if (this.lap > this.totalLaps) {
      this.finishSession();
      return;
    }
    this.hud.setLap(this.lap, this.totalLaps);
    if (this.lap === this.totalLaps) {
      this.hud.message(t('hud.finalLap'), isBest ? `${t('hud.newBest')} · ${formatLapTime(time)}` : formatLapTime(time), isBest, 3.0);
    } else {
      this.hud.message(isBest ? t('hud.newBest') : t('hud.lapComplete'), formatLapTime(time), isBest, 2.6);
    }
  }

  // ---------------------------------------------------------------- countdown & start lights
  private setStartLights(count: number, green: boolean): void {
    const lights = this.world.structures.startLights;
    for (let i = 0; i < lights.length; i++) {
      const l = lights[i];
      if (green) {
        l.material.color.setHex(0x06240d);
        l.material.emissive.setHex(0x33ff66);
        l.material.emissiveIntensity = 5.5;
      } else {
        l.material.color.setHex(0x1a0808);
        l.material.emissive.setHex(0xff2218);
        l.material.emissiveIntensity = i < count ? 5.5 : 0.0;
      }
    }
  }

  private updateCountdown(dt: number): void {
    this.countdownElapsed += dt;
    const e = this.countdownElapsed;
    const num = e < 3.0 ? String(Math.max(1, Math.ceil((3.0 - e) / 1.0))) : t('hud.go');
    const countEl = $('#countdown');
    const numEl = $('#countdown-num');
    if (num !== this.countdownLastNum) {
      this.countdownLastNum = num;
      numEl.textContent = num;
      const ring = $('.countdown__ring');
      ring.classList.remove('is-count');
      void ring.offsetWidth;
      ring.classList.add('is-count');
      if (e < 3.0) {
        countEl.classList.remove('is-go');
      } else {
        countEl.classList.add('is-go');
        $('.countdown > span').textContent = t('menu.start.kicker');
      }
    }
    const lightsOn = e < 0.45 ? 0 : Math.min(5, Math.floor((e - 0.45) / 0.5) + 1);
    if (e < 3.0) this.setStartLights(lightsOn, false);
    else this.setStartLights(5, true);
    const arc = $('#countdown-arc') as unknown as SVGElement;
    const frac = e >= 3.0 ? Math.max(0, 1 - (e - 3.0) / 0.9) : 1 - ((e % 1) || 1) + 1;
    const p = e < 3.0 ? 1 - ((e * 1.0) % 1) : Math.max(0, 1 - (e - 3.0) / 0.9);
    arc.style.strokeDashoffset = String(553 * (1 - clamp(p, 0, 1)));
    void frac;
  }

  // ---------------------------------------------------------------- camera
  private updateAttractCamera(dt: number, time: number): void {
    const carPos = this.physics.pos;
    const yaw = this.physics.yaw;
    const f = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const r = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const ang = -0.56 + Math.sin(time * 0.07) * 0.2;
    const R = 7.6;
    const desired = new THREE.Vector3(
      carPos.x - f.x * Math.cos(ang) * R + r.x * Math.sin(ang) * R,
      carPos.y + 2.08 + Math.sin(time * 0.11) * 0.1,
      carPos.z - f.z * Math.cos(ang) * R + r.z * Math.sin(ang) * R,
    );
    const target = new THREE.Vector3(carPos.x + f.x * 0.9, carPos.y + 1.34, carPos.z + f.z * 0.9);
    const viewDir = target.clone().sub(desired).normalize();
    const viewRight = new THREE.Vector3().crossVectors(viewDir, new THREE.Vector3(0, 1, 0)).normalize();
    target.addScaledVector(viewRight, getLang() === 'fa' ? 2.15 : -2.15);
    if (!this.camInit) {
      this.camera.position.copy(desired);
      this.camLook.copy(target);
      this.camInit = true;
    } else {
      this.camera.position.lerp(desired, 1 - Math.exp(-dt * 2.4));
      this.camLook.lerp(target, 1 - Math.exp(-dt * 3.2));
    }
    this.fov += (47 - this.fov) * (1 - Math.exp(-dt * 2));
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(this.camLook);
  }

  private updateRaceCamera(dt: number, tel: Telemetry, time: number): void {
    const mode = CAMERA_MODES[this.cameraModeIdx];
    const f = new THREE.Vector3(Math.sin(tel.yaw), 0, Math.cos(tel.yaw));
    const r = new THREE.Vector3(Math.cos(tel.yaw), 0, -Math.sin(tel.yaw));
    const carPos = new THREE.Vector3(tel.pos.x, tel.pos.y, tel.pos.z);
    const kmh = tel.speedKmh;
    let desired: THREE.Vector3;
    let target: THREE.Vector3;
    let fovTarget: number;
    let posLerp = 6.5;
    let lookLerp = 8.5;

    if (mode === 'hood' || mode === 'cockpit') {
      const local = mode === 'hood' ? this.car.hoodCameraPos : this.car.cabinCameraPos;
      desired = carPos.clone().addScaledVector(f, local.z).addScaledVector(r, -local.x).add(new THREE.Vector3(0, local.y, 0));
      target = carPos.clone().addScaledVector(f, 24).addScaledVector(r, -local.x * 0.55).add(new THREE.Vector3(0, mode === 'hood' ? 0.94 : 1.16, 0));
      fovTarget = (mode === 'hood' ? 68 : 64) + Math.min(12, kmh * 0.04);
      posLerp = 26;
      lookLerp = 22;
    } else if (mode === 'cinematic') {
      const ang = 1.0 + Math.sin(time * 0.16) * 0.55;
      const dist = 8.6 + Math.sin(time * 0.23) * 0.8;
      desired = carPos.clone().addScaledVector(f, -Math.cos(ang) * dist).addScaledVector(r, Math.sin(ang) * dist).add(new THREE.Vector3(0, 2.0 + Math.sin(time * 0.31) * 0.35, 0));
      target = carPos.clone().addScaledVector(f, 1.8).add(new THREE.Vector3(0, 0.72, 0));
      fovTarget = 47;
      posLerp = 3.2;
      lookLerp = 4;
    } else {
      const close = mode === 'close';
      const dist = (close ? 5.3 : 6.9) + Math.min(kmh * 0.016, 1.5);
      const height = close ? 1.86 : 2.28;
      desired = carPos.clone().addScaledVector(f, -dist).addScaledVector(r, -tel.lateralG * 0.14).add(new THREE.Vector3(0, height, 0));
      target = carPos.clone().addScaledVector(f, close ? 3.8 : 4.4 + Math.min(kmh * 0.045, 3.0)).add(new THREE.Vector3(0, close ? 0.76 : 0.92, 0));
      fovTarget = (close ? 57 : 54) + Math.min(21, kmh * 0.058);
      posLerp = 6.2;
      lookLerp = 8.5;
    }

    if (!this.camInit) {
      this.camera.position.copy(desired);
      this.camLook.copy(target);
      this.camInit = true;
    } else {
      this.camera.position.lerp(desired, 1 - Math.exp(-dt * posLerp));
      this.camLook.lerp(target, 1 - Math.exp(-dt * lookLerp));
    }
    this.fov += (fovTarget - this.fov) * (1 - Math.exp(-dt * 3.4));
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();

    // shake: impacts, curbs, and high speed
    const surfaceKick = tel.surface === 'curb' ? 0.05 : tel.surface === 'grass' ? 0.07 : 0;
    const speedKick = Math.max(0, kmh - 110) * 0.00055 + surfaceKick * Math.min(1, kmh / 40);
    const amp = this.shake + speedKick;
    const sh = new THREE.Vector3(
      Math.sin(time * 61.3) * amp * 0.11 + (Math.random() - 0.5) * this.shake * 0.2,
      Math.sin(time * 53.7 + 1.3) * amp * 0.08 + (Math.random() - 0.5) * this.shake * 0.2,
      Math.sin(time * 47.1 + 0.4) * amp * 0.07,
    );
    const lookShift = new THREE.Vector3(
      Math.sin(time * 49.0) * amp * 0.06 + (Math.random() - 0.5) * this.shake * 0.3,
      Math.sin(time * 57.3 + 2.1) * amp * 0.04 + (Math.random() - 0.5) * this.shake * 0.25,
      0,
    );
    this.camera.position.add(sh);
    this.camera.lookAt(this.camLook.clone().add(lookShift));
    if (mode === 'chase' || mode === 'close' || mode === 'cinematic') {
      this.camera.rotateZ(-tel.lateralG * 0.008 + (Math.random() - 0.5) * this.shake * 0.03);
    }
    this.camera.updateMatrixWorld();
  }

  private resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = this.renderer.getPixelRatio();
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.post.setSize(w, h, dpr);
    this.effects.setPixelScale(h, 55, dpr);
  }

  // ---------------------------------------------------------------- handles & update
  private handleImpacts(): void {
    const impacts = this.physics.consumeImpacts();
    for (const imp of impacts) {
      this.car.applyDamage(imp.localPoint, imp.strength, imp.localDir);
      this.effects.spawnImpact(imp.worldPoint, imp.strength, this.physics.lastSurface);
      this.audio.impact(imp.strength, this.physics.lastSurface);
      this.shake = Math.min(0.9, this.shake + imp.strength * 0.55);
      if (this.state === 'racing') {
        this.hud.warning(t('hud.wallContact'));
        window.setTimeout(() => {
          if (this.hud['lastWarning'] === t('hud.wallContact')) this.hud.warning(null);
        }, 1200);
      }
    }
  }

  private applyHeadlights(): void {
    const l = this.world.lighting;
    const level = this.settings.autoHeadlights ? (l.lightsOn > 0.25 ? 1 : l.sunElevation < 12 && l.sunElevation > -6 ? 0.35 : 0) : 0;
    this.car.setHeadlights(level);
  }

  tick(dt: number, time: number): void {
    if (this.state === 'menu') {
      this.updateAttractCamera(dt, time);
      this.applyHeadlights();
      this.renderer.toneMappingExposure = this.world.lighting.exposure;
      this.car.update(this.lastTelemetry, dt);
      this.world.update(dt, this.camera.position, this.physics.pos);
      this.updatePost(dt, time, 0, 0);
      if (!this.debugNoRender) this.post.render(dt, time);
      return;
    }

    if (this.paused) {
      if (!this.debugNoRender) this.post.render(dt, time);
      return;
    }

    if (this.state === 'countdown') {
      this.updateCountdown(dt);
      if (this.countdownElapsed >= 3.0) {
        if (this.state === 'countdown') {
          // release the brakes once the lights go green
        }
      }
      if (this.countdownElapsed >= 3.9) {
        $('#countdown').classList.add('hidden');
        this.state = 'racing';
        this.goLightsTimer = 1.2;
        this.lapTime = 0;
        this.hud.message(t('hud.go'), '', false, 0.9);
        this.hud.resetHints();
        this.camInit = false;
      }
    }

    const drivingAllowed = this.state === 'racing';
    let input: DriveInput = this.zeroInput();
    if (this.state === 'racing' || this.state === 'finished') {
      input = this.sampleInput();
      if (this.state === 'finished') input.throttle = 0;
    }
    if (this.state === 'countdown') {
      this.shiftUpQueued = false;
      this.shiftDownQueued = false;
      this.accumulator = 0;
    }

    if (this.state === 'racing') {
      this.accumulator += dt;
      let steps = 0;
      while (this.accumulator >= this.fixedStep && steps < 8) {
        this.physics.step(this.fixedStep, input, this.settings, time);
        this.accumulator -= this.fixedStep;
        steps++;
      }
      if (steps === 8) this.accumulator = 0;
    } else if (this.state === 'finished' && this.finishTimer > 0) {
      this.accumulator += dt;
      let steps = 0;
      while (this.accumulator >= this.fixedStep && steps < 8) {
        this.physics.step(this.fixedStep, input, this.settings, time);
        this.accumulator -= this.fixedStep;
        steps++;
      }
      if (steps === 8) this.accumulator = 0;
    } else if (this.state === 'finished') {
      // let the car roll to a stop under drag after the session finishes
      this.accumulator += dt;
      let steps = 0;
      const coast: DriveInput = { throttle: 0, brake: 0.25, steer: 0, handbrake: false, shiftUp: false, shiftDown: false };
      while (this.accumulator >= this.fixedStep && steps < 8) {
        this.physics.step(this.fixedStep, coast, this.settings, time);
        this.accumulator -= this.fixedStep;
        steps++;
      }
    }

    this.handleImpacts();
    const tel = this.physics.getTelemetry(dt);
    this.lastTelemetry = tel;
    this.car.update(tel, dt, CAMERA_MODES[this.cameraModeIdx]);
    document.getElementById('cockpit-frame')?.classList.toggle('hidden', CAMERA_MODES[this.cameraModeIdx] !== 'cockpit');
    this.applyHeadlights();

    if (this.state === 'racing') {
      this.updateRace(dt);
      // style / drift scoring
      this.driftHot = tel.speedMs > 8.5 && tel.slip > 0.27 && !tel.offTrack && !tel.launchActive && tel.surface === 'road';
      if (this.driftHot) {
        this.driftCombo = Math.min(14, this.driftCombo + dt);
        this.driftScore += tel.slip * tel.speedMs * dt * 19 * (1 + this.driftCombo * 0.12);
      } else {
        this.driftCombo = Math.max(0, this.driftCombo - dt * 2.2);
      }
      this.hud.setDrift(this.driftScore, this.driftCombo, this.driftHot);
      // warnings
      if (tel.wrongWay) this.hud.warning(t('hud.wrongWay'));
      else if (tel.offTrack || tel.surface !== 'road') {
        if (this.hud['lastWarning'] !== t('hud.wallContact')) this.hud.warning(t('hud.offTrack'));
      } else if (this.hud['lastWarning'] === t('hud.offTrack') || this.hud['lastWarning'] === t('hud.wrongWay')) {
        this.hud.warning(null);
      }
    } else if (this.state === 'countdown') {
      this.hud.setLapTimes(0, null, this.bestLap, null, true);
    }

    if (this.goLightsTimer > 0) {
      this.goLightsTimer -= dt;
      if (this.goLightsTimer <= 0) this.setStartLights(0, false);
    }
    if (this.state === 'finished' && this.finishTimer > 0) {
      this.finishTimer -= dt;
      if (this.finishTimer <= 0) this.showResults();
    }

    this.shake *= Math.exp(-dt * 5.2);
    this.updateRaceCamera(dt, tel, time);
    this.hud.updateTelemetry(tel);
    this.hud.tick(dt);

    this.effects.update(dt, tel, this.camera, this.world.lighting.rain);
    this.audio.update(tel, dt, this.world.lighting.rain);
    this.world.update(dt, this.camera.position, this.physics.pos);
    this.renderer.toneMappingExposure = this.world.lighting.exposure;
    this.updatePost(dt, time, tel.speedKmh, tel.damage, tel);
    if (!this.debugNoRender) this.post.render(dt, time);
  }

  private updatePost(dt: number, time: number, speedKmh: number, damage: number, tel?: Telemetry): void {
    const g = this.post.grade.uniforms;
    const l = this.world.lighting;
    const speedAmt = clamp((speedKmh - 70) / 260, 0, 1) * 0.8;
    g.uSpeed.value += (speedAmt - g.uSpeed.value) * Math.min(1, dt * 4);
    g.uNight.value = l.nightFactor;
    g.uWet.value = l.wetness;
    g.uDamage.value = damage;
    g.uLetterbox.value = 0;
    void tel;
  }

  frame(nowMs: number): void {
    const now = nowMs / 1000;
    if (!this.lastTime) this.lastTime = now;
    let dt = now - this.lastTime;
    this.lastTime = now;
    if (dt > 0.08) dt = 0.08;
    if (dt <= 0) dt = 1 / 60;
    this.elapsed += dt;
    this.frames++;
    this.fpsTimer += dt;
    if (this.fpsTimer > 0.5) {
      this.fps = this.frames / this.fpsTimer;
      this.frames = 0;
      this.fpsTimer = 0;
    }
    // adaptive performance governor: step down render resolution (and bloom) if the GPU struggles
    this.perfClock += dt;
    if (this.perfClock > 2.2 && !this.debugFreeze && !this.debugNoRender) {
      this.perfClock = 0;
      if (this.fps < 42 && this.perfScale > 0.56) {
        this.perfScale = Math.max(0.55, this.perfScale - 0.15);
        this.applyPixelRatio();
        if (this.perfScale < 0.82 && this.settings.quality !== 'medium') {
          this.post.bloom.enabled = false;
          this.effects.setQuality('medium');
        }
        this.toast(`AUTO QUALITY ${Math.round(this.perfScale * 100)}%`);
      }
    }
    if (this.debugFreeze) return;
    this.tick(dt, this.elapsed);
  }
}

// ------------------------------------------------------------------ boot
async function boot(): Promise<void> {
  const loading = $('#loading');
  const bar = $('#loading-bar');
  const pct = $('#loading-pct');
  const setProgress = (p: number) => {
    bar.style.width = `${p}%`;
    pct.textContent = `${Math.round(p)}%`;
  };

  const settings = loadSettings();
  try {
    const savedRaw = localStorage.getItem('alborz.settings.v1');
    const coarse = window.matchMedia('(pointer: coarse)').matches || /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
    if (!savedRaw && coarse) settings.quality = 'medium';
  } catch {
    /* private mode */
  }
  // Enforce default language from storage / environment
  setLang(settings.lang || 'en');
  setProgress(8);
  await nextFrame();
  try {
    await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]);
  } catch {
    /* fonts fall back gracefully */
  }
  setProgress(18);
  await nextFrame();

  const canvas = $('#scene') as HTMLCanvasElement;
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    alpha: false,
    stencil: false,
    depth: true,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x07090c, 1);

  setProgress(28);
  await nextFrame();

  // World, car, physics, post FX — these are synchronous procedural builds
  const game = new Game(settings, renderer);
  setProgress(82);
  await nextFrame();

  // Warm up shaders with one hidden render
  setProgress(90);
  await nextFrame();
  game.frame(performance.now());
  game.frame(performance.now() + 16);
  await nextFrame();
  setProgress(100);

  let started = false;
  const raf = (now: number) => {
    game.frame(now);
    if (!started) {
      started = true;
      loading.classList.add('is-done');
      $('#menu').classList.remove('hidden');
      applyI18n();
      game.syncSettingsUI();
      game['updateSessionLabels']();
    }
    requestAnimationFrame(raf);
  };
  requestAnimationFrame(raf);

  // Debug / automation hooks (used by the test harness)
  (window as any).__alborz = {
    game,
    renderer,
    THREE,
    start: (mode: ModeId = 'timeattack') => {
      $$('#mode-list .mode').forEach((x) => x.classList.toggle('is-active', x.dataset.mode === mode));
      return game.startSession();
    },
    skipCountdown: () => {
      game['countdownElapsed'] = 3.7;
    },
    telemetry: () => game.lastTelemetry,
    drive: (input: Partial<DriveInput>) => {
      const base = { throttle: 0, brake: 0, steer: 0, handbrake: false, shiftUp: false, shiftDown: false, ...input };
      game.autoInput = base;
    },
    freeze: (v = true) => {
      game.debugFreeze = v;
    },
    renderOnce: () => {
      game.lastTime = 0;
      game.debugNoRender = false;
      game.tick(1 / 60, game.elapsed);
    },
    simulate: (seconds: number, input: Partial<DriveInput> = {}, render = false) => {
      game.autoInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, shiftUp: false, shiftDown: false, ...input };
      game.debugNoRender = true;
      const n = Math.round(seconds * 60);
      for (let i = 0; i < n; i++) {
        game.elapsed += 1 / 60;
        game.lastTime = 0;
        game.tick(1 / 60, game.elapsed);
      }
      game.autoInput = null;
      game.debugNoRender = false;
      if (render) {
        game.lastTime = 0;
        game.tick(1 / 60, game.elapsed);
      }
    },
  };

  // Service worker registration (offline support)
  try {
    registerSW({ immediate: true });
  } catch {
    /* PWA registration fails silently in dev */
  }
}

boot().catch((err) => {
  console.error('SAKURA RING boot failure', err);
  const el = document.getElementById('loading');
  if (el) {
    el.innerHTML = `<div style="max-width:560px;padding:24px;text-align:center;font-family:sans-serif;color:#eee">
      <h2 style="font-family:'Barlow Condensed',sans-serif;letter-spacing:.08em">SAKURA RING COULD NOT START</h2>
      <p style="opacity:.7;font-size:14px">${String(err?.message ?? err)}</p>
      <p style="opacity:.5;font-size:12px">WebGL 2 is required. Try a recent Chrome, Edge, Firefox, or Safari with hardware acceleration enabled.</p>
    </div>`;
  }
});
