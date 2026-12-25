import type { Telemetry } from '../types';

function makeNoiseBuffer(ctx: AudioContext, seconds = 2): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    last = last * 0.72 + white * 0.28;
    d[i] = last;
  }
  return buf;
}

function makeImpulse(ctx: AudioContext, seconds = 1.8): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 2.8) * (ch === 0 ? 0.9 : 0.72);
    }
  }
  return buf;
}

function makeDriveCurve(amount = 12): Float32Array {
  const n = 1024;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * amount * 0.35);
  }
  return curve;
}

export class AudioEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private engineBus!: GainNode;
  private engineGain!: GainNode;
  private engineFilter!: BiquadFilterNode;
  private enginePan!: StereoPannerNode;
  private oscs: OscillatorNode[] = [];
  private oscGains: GainNode[] = [];
  private hfGain!: GainNode;
  private intakeGain!: GainNode;
  private intakeFilter!: BiquadFilterNode;
  private roadGain!: GainNode;
  private roadFilter!: BiquadFilterNode;
  private windGain!: GainNode;
  private windFilter!: BiquadFilterNode;
  private squealGain!: GainNode;
  private squealFilter!: BiquadFilterNode;
  private squealOscGain!: GainNode;
  private squealOsc!: OscillatorNode;
  private turboGain!: GainNode;
  private turboOsc!: OscillatorNode;
  private growlGain!: GainNode;
  private growlFilter!: BiquadFilterNode;
  private growlOscA!: OscillatorNode;
  private growlOscB!: OscillatorNode;
  private lastThrottle = 0;
  private lastRpm = 0;
  private rainGain!: GainNode;
  private ambGain!: GainNode;
  private noiseBuf!: AudioBuffer;
  private wet!: GainNode;
  private compressor!: DynamicsCompressorNode;
  private masterVol = 0.8;
  private engineVol = 0.85;
  private muted = false;
  private running = false;
  private lastSlip = 0;
  private crackleTimer = 0;
  private birdTimer = 2;
  private ready = false;
  lastGear = 1;

  async init(): Promise<void> {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctor) return;
    const ctx: AudioContext = new Ctor();
    this.ctx = ctx;
    this.noiseBuf = makeNoiseBuffer(ctx, 2.5);

    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.masterVol;
    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -14;
    this.compressor.knee.value = 18;
    this.compressor.ratio.value = 4;
    this.compressor.attack.value = 0.006;
    this.compressor.release.value = 0.22;
    this.master.connect(this.compressor).connect(ctx.destination);

    // convolution space
    const conv = ctx.createConvolver();
    conv.buffer = makeImpulse(ctx);
    this.wet = ctx.createGain();
    this.wet.gain.value = 0.16;
    conv.connect(this.wet).connect(this.master);

    // ---------------------------------------------------------------- engine
    this.engineBus = ctx.createGain();
    this.engineBus.gain.value = this.engineVol;
    const shaper = ctx.createWaveShaper();
    shaper.curve = makeDriveCurve(14);
    shaper.oversample = '2x';
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.Q.value = 1.1;
    this.engineFilter.frequency.value = 700;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0.0001;
    this.enginePan = ctx.createStereoPanner();
    const preGain = ctx.createGain();
    preGain.gain.value = 0.42;
    preGain.connect(shaper).connect(this.engineFilter).connect(this.engineGain).connect(this.enginePan);
    this.engineGain.connect(this.engineBus);
    this.enginePan.connect(this.master);
    this.engineBus.connect(conv);

    const makeOsc = (type: OscillatorType, ratio: number, gain: number, detune = 0) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = 60 * ratio;
      o.detune.value = detune;
      const g = ctx.createGain();
      g.gain.value = gain;
      o.connect(g).connect(preGain);
      o.start();
      this.oscs.push(o);
      this.oscGains.push(g);
    };
    makeOsc('sawtooth', 1.0, 0.42);
    makeOsc('square', 0.5, 0.36);
    makeOsc('sawtooth', 1.5, 0.16, 9);
    makeOsc('sine', 2.0, 0.12);
    makeOsc('triangle', 0.25, 0.3);

    // low exhaust growl layer (pre-shaper for a fatter, chestier rumble)
    this.growlOscA = ctx.createOscillator();
    this.growlOscA.type = 'sawtooth';
    this.growlOscA.frequency.value = 40;
    this.growlOscB = ctx.createOscillator();
    this.growlOscB.type = 'square';
    this.growlOscB.frequency.value = 20;
    const growlShaper = ctx.createWaveShaper();
    growlShaper.curve = makeDriveCurve(20);
    growlShaper.oversample = '2x';
    this.growlFilter = ctx.createBiquadFilter();
    this.growlFilter.type = 'lowpass';
    this.growlFilter.frequency.value = 210;
    this.growlFilter.Q.value = 2.2;
    this.growlGain = ctx.createGain();
    this.growlGain.gain.value = 0;
    this.growlOscA.connect(growlShaper);
    this.growlOscB.connect(growlShaper);
    growlShaper.connect(this.growlFilter).connect(this.growlGain).connect(this.enginePan);
    this.growlOscA.start();
    this.growlOscB.start();

    // high-rpm harmonic bite
    const hfOsc = ctx.createOscillator();
    hfOsc.type = 'sawtooth';
    hfOsc.frequency.value = 300;
    const hfFilter = ctx.createBiquadFilter();
    hfFilter.type = 'bandpass';
    hfFilter.frequency.value = 1700;
    hfFilter.Q.value = 2.4;
    this.hfGain = ctx.createGain();
    this.hfGain.gain.value = 0.0;
    hfOsc.connect(hfFilter).connect(this.hfGain).connect(this.enginePan);
    hfOsc.start();
    this.oscs.push(hfOsc);

    // intake noise
    const intake = ctx.createBufferSource();
    intake.buffer = this.noiseBuf;
    intake.loop = true;
    this.intakeFilter = ctx.createBiquadFilter();
    this.intakeFilter.type = 'bandpass';
    this.intakeFilter.frequency.value = 520;
    this.intakeFilter.Q.value = 0.7;
    this.intakeGain = ctx.createGain();
    this.intakeGain.gain.value = 0;
    intake.connect(this.intakeFilter).connect(this.intakeGain).connect(this.enginePan);
    intake.start();

    // turbocharger spool whine
    this.turboOsc = ctx.createOscillator();
    this.turboOsc.type = 'sine';
    this.turboOsc.frequency.value = 2400;
    const turbo2 = ctx.createOscillator();
    turbo2.type = 'triangle';
    turbo2.frequency.value = 4800;
    const tGain = ctx.createGain();
    tGain.gain.value = 0.22;
    this.turboGain = ctx.createGain();
    this.turboGain.gain.value = 0;
    this.turboOsc.connect(this.turboGain);
    turbo2.connect(tGain).connect(this.turboGain);
    this.turboGain.connect(this.enginePan);
    this.turboOsc.start();
    turbo2.start();
    this.oscs.push(this.turboOsc, turbo2);

    // ---------------------------------------------------------------- road noise
    const road = ctx.createBufferSource();
    road.buffer = this.noiseBuf;
    road.loop = true;
    road.playbackRate.value = 0.8;
    this.roadFilter = ctx.createBiquadFilter();
    this.roadFilter.type = 'lowpass';
    this.roadFilter.frequency.value = 420;
    this.roadGain = ctx.createGain();
    this.roadGain.gain.value = 0;
    road.connect(this.roadFilter).connect(this.roadGain).connect(this.master);
    road.start();

    // ---------------------------------------------------------------- wind
    const wind = ctx.createBufferSource();
    wind.buffer = this.noiseBuf;
    wind.loop = true;
    wind.playbackRate.value = 1.37;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 950;
    this.windFilter.Q.value = 0.45;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    wind.connect(this.windFilter).connect(this.windGain).connect(this.master);
    wind.start();

    // ---------------------------------------------------------------- tyre squeal
    const squealNoise = ctx.createBufferSource();
    squealNoise.buffer = this.noiseBuf;
    squealNoise.loop = true;
    squealNoise.playbackRate.value = 1.6;
    this.squealFilter = ctx.createBiquadFilter();
    this.squealFilter.type = 'bandpass';
    this.squealFilter.frequency.value = 1250;
    this.squealFilter.Q.value = 11;
    this.squealGain = ctx.createGain();
    this.squealGain.gain.value = 0;
    squealNoise.connect(this.squealFilter).connect(this.squealGain).connect(this.master);
    squealNoise.start();
    this.squealOsc = ctx.createOscillator();
    this.squealOsc.type = 'sawtooth';
    this.squealOsc.frequency.value = 680;
    const vib = ctx.createOscillator();
    vib.frequency.value = 7.5;
    const vibGain = ctx.createGain();
    vibGain.gain.value = 26;
    vib.connect(vibGain).connect(this.squealOsc.frequency);
    vib.start();
    const soff = ctx.createBiquadFilter();
    soff.type = 'bandpass';
    soff.frequency.value = 900;
    soff.Q.value = 5;
    this.squealOscGain = ctx.createGain();
    this.squealOscGain.gain.value = 0;
    this.squealOsc.connect(soff).connect(this.squealOscGain).connect(this.master);
    this.squealOsc.start();
    this.squealGain.connect(conv);
    this.squealOscGain.connect(conv);

    // ---------------------------------------------------------------- rain
    const rain = ctx.createBufferSource();
    rain.buffer = this.noiseBuf;
    rain.loop = true;
    rain.playbackRate.value = 1.9;
    const rainHP = ctx.createBiquadFilter();
    rainHP.type = 'highpass';
    rainHP.frequency.value = 1100;
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0;
    rain.connect(rainHP).connect(this.rainGain).connect(this.master);
    rain.start();

    // ---------------------------------------------------------------- ambient bed
    const amb = ctx.createBufferSource();
    amb.buffer = this.noiseBuf;
    amb.loop = true;
    amb.playbackRate.value = 0.35;
    const ambLP = ctx.createBiquadFilter();
    ambLP.type = 'lowpass';
    ambLP.frequency.value = 240;
    this.ambGain = ctx.createGain();
    this.ambGain.gain.value = 0;
    amb.connect(ambLP).connect(this.ambGain).connect(this.master);
    amb.start();

    this.ready = true;
  }

  async resume(): Promise<void> {
    await this.init();
    if (this.ctx && this.ctx.state === 'suspended') await this.ctx.resume();
  }

  setRunning(on: boolean): void {
    this.running = on;
    if (!this.ready || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (!on) {
      this.engineGain.gain.setTargetAtTime(0.0001, now, 0.08);
      this.roadGain.gain.setTargetAtTime(0.0001, now, 0.08);
      this.windGain.gain.setTargetAtTime(0.0001, now, 0.08);
      this.squealGain.gain.setTargetAtTime(0.0001, now, 0.05);
      this.squealOscGain.gain.setTargetAtTime(0.0001, now, 0.05);
    }
  }

  setVolumes(master: number, engine: number, muted: boolean): void {
    this.masterVol = master;
    this.engineVol = engine;
    this.muted = muted;
    if (!this.ready || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(muted ? 0 : master, now, 0.04);
    this.engineBus.gain.setTargetAtTime(engine, now, 0.04);
  }

  update(t: Telemetry, dt: number, rain: number, menOnly = false): void {
    if (!this.ready || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (!this.running || menOnly) return;
    const rpm = t.rpm;
    const load = t.engineLoad;
    const speed = t.speedMs;
    const firing = (rpm / 60) * 3; // 2JZ-style inline six
    let shiftDip = t.shiftFlash > 0 ? 0.25 : 1;
    // hard rev-limiter stutter
    const limiterDip = t.limiterFlash > 0 ? 0.5 + 0.5 * Math.abs(Math.sin(now * 88)) : 1;
    shiftDip *= limiterDip;
    const boost = Math.min(1, Math.max(0, (rpm - 2200) / 3200)) * (0.35 + 0.65 * load);
    this.turboOsc.frequency.setTargetAtTime(2100 + boost * 3400 + rpm * 0.08, now, 0.06);
    this.turboGain.gain.setTargetAtTime(boost * 0.036, now, 0.08);

    for (let i = 0; i < 5; i++) {
      const mult = [1, 0.5, 1.5, 2, 0.25][i];
      this.oscs[i].frequency.setTargetAtTime(Math.max(20, firing * mult), now, 0.025);
    }
    this.oscs[5].frequency.setTargetAtTime(Math.max(40, firing * 2.0), now, 0.025);
    this.growlOscA.frequency.setTargetAtTime(Math.max(18, firing * 0.5), now, 0.03);
    this.growlOscB.frequency.setTargetAtTime(Math.max(10, firing * 0.25), now, 0.03);
    this.growlFilter.frequency.setTargetAtTime(150 + load * 180 + rpm * 0.035, now, 0.04);
    this.growlGain.gain.setTargetAtTime((0.12 + load * 0.2) * (0.55 + 0.45 * Math.min(1, rpm / 3000)) * shiftDip, now, 0.04);

    const vol = (0.16 + load * 0.2 + (rpm / 8000) * 0.12) * (0.55 + 0.45 * Math.min(1, rpm / 2500));
    this.engineGain.gain.setTargetAtTime(vol * shiftDip, now, 0.035);
    this.engineFilter.frequency.setTargetAtTime(420 + load * 1900 + rpm * 0.42, now, 0.04);
    this.engineFilter.Q.setTargetAtTime(1.1 + load * 2.2, now, 0.05);
    this.hfGain.gain.setTargetAtTime((0.015 + load * 0.075 + Math.max(0, rpm - 5000) / 70000) * shiftDip, now, 0.03);
    this.intakeGain.gain.setTargetAtTime(load * (0.035 + rpm / 48000), now, 0.04);
    this.intakeFilter.frequency.setTargetAtTime(380 + load * 1100 + rpm * 0.12, now, 0.04);
    this.enginePan.pan.setTargetAtTime(Math.max(-0.35, Math.min(0.35, -t.lateralG * 0.24)), now, 0.08);

    const speedFactor = Math.min(1, speed / 48);
    const surfaceMul = t.surface === 'road' ? 1 : t.surface === 'curb' ? 2.6 : 1.9;
    this.roadGain.gain.setTargetAtTime((0.02 + speedFactor * 0.22) * surfaceMul * (t.offTrack && t.surface === 'curb' ? 1.5 : 1), now, 0.05);
    this.roadFilter.frequency.setTargetAtTime(280 + speed * 22 + (t.surface === 'curb' ? 500 : 0), now, 0.06);
    this.windGain.gain.setTargetAtTime(Math.pow(speedFactor, 1.6) * 0.34, now, 0.08);
    this.windFilter.frequency.setTargetAtTime(650 + speed * 18, now, 0.08);

    // squeal builds smoothly from lateral slip and wheelspin
    let slip = 0;
    for (const w of t.wheels) {
      slip = Math.max(slip, Math.max(0, Math.abs(w.slipAngle) - 0.11) * 3.4, Math.max(0, w.longSlip - 0.08) * 2.4);
    }
    if (t.handbrake && speed > 4) slip = Math.max(slip, 0.45);
    slip = Math.max(0, Math.min(1.2, slip));
    this.lastSlip += (slip - this.lastSlip) * Math.min(1, dt * 10);
    const sGain = Math.max(0, this.lastSlip - 0.06) * 0.26 * (0.6 + 0.4 * Math.min(1, speed / 8));
    this.squealGain.gain.setTargetAtTime(sGain, now, 0.04);
    this.squealOscGain.gain.setTargetAtTime(sGain * 0.3, now, 0.05);
    this.squealFilter.frequency.setTargetAtTime(1100 + this.lastSlip * 520, now, 0.05);
    this.squealOsc.frequency.setTargetAtTime(610 + this.lastSlip * 150, now, 0.05);

    this.rainGain.gain.setTargetAtTime(rain * 0.15, now, 0.2);
    this.ambGain.gain.setTargetAtTime(rain > 0.2 ? 0.03 : 0.055, now, 0.3);

    // turbo blow-off valve when lifting off
    if (this.lastThrottle > 0.62 && load < 0.22 && this.lastRpm > 3800) this.bov();
    this.lastThrottle = load;
    this.lastRpm = rpm;

    // exhaust crackles when lifting off at high rpm
    this.crackleTimer -= dt;
    if (this.crackleTimer <= 0 && load < 0.25 && (t.antiLagActive || rpm > 5200)) {
      this.crackleTimer = t.antiLagActive ? 0.045 + Math.random() * 0.08 : 0.08 + Math.random() * 0.25;
      this.crackle((t.antiLagActive ? 0.55 : 0.35) + Math.random() * 0.4);
    }
    // distant ambient life
    this.birdTimer -= dt;
    if (this.birdTimer <= 0) {
      this.birdTimer = 3.5 + Math.random() * 6;
      if (rain < 0.3) this.chirp();
    }
  }

  private noiseBurst(duration: number, gain: number, filterType: BiquadFilterType, freq: number, q = 1, when = 0): void {
    if (!this.ctx || !this.ready) return;
    const ctx = this.ctx;
    const now = ctx.currentTime + when;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = 0.8 + Math.random() * 0.6;
    const f = ctx.createBiquadFilter();
    f.type = filterType;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(gain, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    src.connect(f).connect(g).connect(this.master);
    src.start(now, Math.random() * 1.2, duration + 0.05);
  }

  crackle(amount: number): void {
    this.noiseBurst(0.08, 0.22 * amount, 'bandpass', 420 + Math.random() * 320, 1.2);
  }

  bov(): void {
    this.noiseBurst(0.3, 0.2, 'bandpass', 3800, 0.8);
    this.noiseBurst(0.16, 0.12, 'highpass', 5600, 0.6);
  }

  private chirp(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime + 0.05;
    const o = ctx.createOscillator();
    o.type = 'sine';
    const g = ctx.createGain();
    g.gain.value = 0;
    const f0 = 2100 + Math.random() * 900;
    o.frequency.setValueAtTime(f0, now);
    o.frequency.exponentialRampToValueAtTime(f0 * 1.4, now + 0.08);
    o.frequency.exponentialRampToValueAtTime(f0 * 1.08, now + 0.17);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.018, now + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    o.connect(g).connect(this.master);
    o.start(now);
    o.stop(now + 0.25);
  }

  impact(strength: number, surface: 'road' | 'curb' | 'grass' = 'road'): void {
    if (!this.ready || !this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const s = Math.max(0.15, Math.min(1.2, strength));
    // low-frequency chassis thump
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(115 * (0.8 + s * 0.2), now);
    o.frequency.exponentialRampToValueAtTime(32, now + 0.26);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.65 * s, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
    o.connect(g).connect(this.master);
    o.start(now);
    o.stop(now + 0.42);

    // metal/plastic crunch
    this.noiseBurst(0.26 + s * 0.2, 0.55 * s, 'lowpass', 1400 + s * 1400, 0.8);
    this.noiseBurst(0.16, 0.28 * s, 'bandpass', 2600, 2.0, 0.012);
    this.noiseBurst(0.5, 0.12 * s, 'bandpass', 900, 3.0, 0.04);
    if (surface === 'grass') this.noiseBurst(0.3, 0.2 * s, 'lowpass', 480, 0.6);
    if (this.wet.gain) this.wet.gain.setTargetAtTime(0.16 + 0.2 * s, now, 0.05);
  }

  uiTick(kind: 'click' | 'confirm' | 'back' = 'click'): void {
    if (!this.ready || !this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = kind === 'confirm' ? 'triangle' : 'sine';
    const base = kind === 'confirm' ? 520 : kind === 'back' ? 240 : 420;
    o.frequency.setValueAtTime(base, now);
    o.frequency.exponentialRampToValueAtTime(kind === 'confirm' ? base * 1.6 : base * 0.78, now + 0.07);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.06, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
    o.connect(g).connect(this.master);
    o.start(now);
    o.stop(now + 0.12);
  }
}
