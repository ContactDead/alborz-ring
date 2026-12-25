import type { PaintId } from './types';

export type CarId = 'supra' | 'r34' | 'rx7' | 'nsx';

export interface CarPreset {
  id: CarId;
  name: string;
  model: string;
  engine: string;
  layout: string;
  hp: number;
  torque: number;
  weightKg: number;
  zeroTo100: string;
  topSpeed: number;
  gripG: string;
  balance: string;
  // dynamics
  mass: number;
  aCg: number;
  bCg: number;
  wheelbase: number;
  cgHeight: number;
  izz: number;
  finalDrive: number;
  gears: number[];
  maxGear: number;
  torqueScale: number;
  driveFront: number;
  cda: number;
  cla: number;
  brakeBiasF: number;
  launchRpm: number;
  steerBase: number;
  // visuals
  paint: PaintId;
  rimColor: number;
  wing: 'hoop' | 'swan' | 'touring' | 'none';
  tail: 'quad' | 'bar';
  bodyScale: [number, number, number];
  badge: [string, string];
}

export const CARS: CarPreset[] = [
  {
    id: 'supra',
    name: 'SUPRA',
    model: 'TURBO',
    engine: '3.0L INLINE-6 TWIN-TURBO',
    layout: 'RWD · 6-SPEED',
    hp: 640,
    torque: 780,
    weightKg: 1560,
    zeroTo100: '4.4',
    topSpeed: 318,
    gripG: '1.28',
    balance: '47:53',
    mass: 1560,
    aCg: 1.35,
    bCg: 1.2,
    wheelbase: 2.55,
    cgHeight: 0.45,
    izz: 1900,
    finalDrive: 3.133,
    gears: [-3.3, 3.83, 2.36, 1.69, 1.31, 1.0, 0.79],
    maxGear: 6,
    torqueScale: 1.0,
    driveFront: 0,
    cda: 0.7,
    cla: 1.45,
    brakeBiasF: 0.64,
    launchRpm: 5200,
    steerBase: 0.55,
    paint: 'rosso',
    rimColor: 0x8f7248,
    wing: 'hoop',
    tail: 'quad',
    bodyScale: [1, 1, 1],
    badge: ['SUPRA', 'TURBO'],
  },
  {
    id: 'r34',
    name: 'SKYLINE',
    model: 'R34 GT-R',
    engine: '2.6L RB26DETT TWIN-TURBO',
    layout: 'ATTESA AWD · 6-SPEED',
    hp: 550,
    torque: 690,
    weightKg: 1560,
    zeroTo100: '3.9',
    topSpeed: 305,
    gripG: '1.34',
    balance: '55:45',
    mass: 1560,
    aCg: 1.32,
    bCg: 1.23,
    wheelbase: 2.55,
    cgHeight: 0.46,
    izz: 1920,
    finalDrive: 3.545,
    gears: [-3.3, 3.827, 2.36, 1.685, 1.312, 1.0, 0.793],
    maxGear: 6,
    torqueScale: 0.86,
    driveFront: 0.34,
    cda: 0.76,
    cla: 1.3,
    brakeBiasF: 0.6,
    launchRpm: 5600,
    steerBase: 0.52,
    paint: 'blu',
    rimColor: 0xb08a3a,
    wing: 'touring',
    tail: 'quad',
    bodyScale: [1.03, 0.99, 1.0],
    badge: ['SKYLINE', 'R34'],
  },
  {
    id: 'rx7',
    name: 'RX-7',
    model: 'FD3S',
    engine: '1.3L 13B-REW TWIN-ROTOR',
    layout: 'RWD · 5-SPEED',
    hp: 450,
    torque: 560,
    weightKg: 1280,
    zeroTo100: '4.5',
    topSpeed: 296,
    gripG: '1.3',
    balance: '50:50',
    mass: 1280,
    aCg: 1.24,
    bCg: 1.22,
    wheelbase: 2.46,
    cgHeight: 0.43,
    izz: 1560,
    finalDrive: 4.1,
    gears: [-3.4, 3.483, 2.015, 1.391, 1.0, 0.762],
    maxGear: 5,
    torqueScale: 0.72,
    driveFront: 0,
    cda: 0.62,
    cla: 1.2,
    brakeBiasF: 0.66,
    launchRpm: 5600,
    steerBase: 0.56,
    paint: 'giallo',
    rimColor: 0x1d1f24,
    wing: 'swan',
    tail: 'bar',
    bodyScale: [0.97, 0.93, 0.98],
    badge: ['RX-7', 'FD3S'],
  },
  {
    id: 'nsx',
    name: 'NSX',
    model: 'NA2 TYPE-R',
    engine: '3.2L C32B V6 VTEC',
    layout: 'MID-ENGINE RWD · 6-SPEED',
    hp: 320,
    torque: 380,
    weightKg: 1270,
    zeroTo100: '4.8',
    topSpeed: 292,
    gripG: '1.3',
    balance: '42:58',
    mass: 1270,
    aCg: 1.15,
    bCg: 1.35,
    wheelbase: 2.5,
    cgHeight: 0.4,
    izz: 1520,
    finalDrive: 4.23,
    gears: [-3.4, 3.066, 2.0, 1.43, 1.13, 0.93, 0.77],
    maxGear: 6,
    torqueScale: 0.48,
    driveFront: 0,
    cda: 0.62,
    cla: 1.32,
    brakeBiasF: 0.62,
    launchRpm: 5000,
    steerBase: 0.58,
    paint: 'argento',
    rimColor: 0x9aa1ac,
    wing: 'swan',
    tail: 'bar',
    bodyScale: [0.97, 0.92, 0.98],
    badge: ['NSX', 'TYPE-R'],
  },
];

export function getCar(id: string | undefined): CarPreset {
  return CARS.find((c) => c.id === id) ?? CARS[0];
}
