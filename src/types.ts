export type Weather = 'dry' | 'wet' | 'storm';
export type Quality = 'medium' | 'high' | 'ultra';
export type PaintId = 'rosso' | 'giallo' | 'blu' | 'verde' | 'argento' | 'nero';
export type TireId = 'sport' | 'soft' | 'slick';
export type ModeId = 'timeattack' | 'free' | 'night';
export type CameraMode = 'chase' | 'close' | 'hood' | 'cockpit' | 'cinematic';

export interface Settings {
  lang: 'en' | 'fa';
  car: string;
  timeMinutes: number;
  weather: Weather;
  paint: PaintId;
  tire: TireId;
  transmission: 'auto' | 'manual';
  tc: boolean;
  abs: boolean;
  esp: boolean;
  autoHeadlights: boolean;
  launchControl: boolean;
  antiLag: boolean;
  master: number;
  engine: number;
  quality: Quality;
}

export interface SessionConfig {
  mode: ModeId;
  laps: number;
  timeAttack: boolean;
}

export interface DriveInput {
  throttle: number;
  brake: number;
  steer: number;
  handbrake: boolean;
  nitro?: boolean;
  shiftUp: boolean;
  shiftDown: boolean;
}

export interface WheelTelemetry {
  fz: number;
  slipAngle: number;
  slipRatio: number;
  longSlip: number;
  spin: number;
  surf: 'road' | 'curb' | 'grass';
  contact: boolean;
  travel: number;
  rotation: number;
}

export interface Telemetry {
  speedMs: number;
  speedKmh: number;
  rpm: number;
  gear: number;
  throttle: number;
  brake: number;
  steer: number;
  handbrake: boolean;
  slip: number;
  lateralG: number;
  longitudinalG: number;
  damage: number;
  wheels: WheelTelemetry[];
  surface: 'road' | 'curb' | 'grass';
  offTrack: boolean;
  wrongWay: boolean;
  yawRate: number;
  yaw: number;
  steerAngle: number;
  engineLoad: number;
  grade: number;
  limiterActive: boolean;
  nitro: number;
  nitroActive: boolean;
  launchActive: boolean;
  antiLagActive: boolean;
  pos: { x: number; y: number; z: number };
  reversing: boolean;
  shiftFlash: number;
  limiter: number;
  limiterFlash: number;
}

export const DEFAULT_SETTINGS: Settings = {
  lang: 'en',
  car: 'supra',
  timeMinutes: 1080,
  weather: 'dry',
  paint: 'rosso',
  tire: 'sport',
  transmission: 'auto',
  tc: true,
  abs: true,
  esp: true,
  autoHeadlights: true,
  launchControl: true,
  antiLag: true,
  master: 0.8,
  engine: 0.85,
  quality: 'high',
};

export const PAINTS: Record<PaintId, { name: string; hex: string; metalness: number; roughness: number }> = {
  rosso: { name: 'Rosso Sakura', hex: '#bf1420', metalness: 0.72, roughness: 0.23 },
  giallo: { name: 'Giallo Sol', hex: '#d99a08', metalness: 0.68, roughness: 0.28 },
  blu: { name: 'Blu Notte', hex: '#0f3a75', metalness: 0.82, roughness: 0.22 },
  verde: { name: 'Verde Bosco', hex: '#0c4a33', metalness: 0.78, roughness: 0.24 },
  argento: { name: 'Argento Luna', hex: '#b9c0c8', metalness: 1.0, roughness: 0.18 },
  nero: { name: 'Nero Assoluto', hex: '#0c0d11', metalness: 0.86, roughness: 0.2 },
};

export const TIRES: Record<TireId, { mu: number; name: string }> = {
  sport: { mu: 1.2, name: 'Sport' },
  soft: { mu: 1.32, name: 'Soft' },
  slick: { mu: 1.44, name: 'Slick' },
};

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem('alborz.settings.v1');
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem('alborz.settings.v1', JSON.stringify(s));
  } catch {
    /* storage can be unavailable in private mode */
  }
}
