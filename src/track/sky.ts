import * as THREE from 'three';
import type { Quality, Weather } from '../types';

const skyVert = /* glsl */ `
varying vec3 vWorldDir;
void main() {
  vec4 wpos = modelMatrix * vec4(position, 1.0);
  vWorldDir = normalize(wpos.xyz - cameraPosition);
  vec4 mv = viewMatrix * vec4(wpos.xyz, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_Position.z = gl_Position.w;
}
`;

const skyFrag = /* glsl */ `
precision highp float;
varying vec3 vWorldDir;
uniform vec3 uSunDir;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunColor;
uniform vec3 uCloudLit;
uniform vec3 uCloudDark;
uniform float uTime;
uniform float uCloudCover;
uniform float uStars;
uniform float uSunIntensity;
uniform float uHaze;
uniform float uFlash;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453123); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float a = 0.5; float s = 0.0;
  mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 5; i++) { s += a * noise(p); p = rot * p * 2.03 + 11.7; a *= 0.5; }
  return s;
}
void main() {
  vec3 d = normalize(vWorldDir);
  float h = clamp(d.y, -0.08, 1.0);
  float up = pow(clamp(h, 0.0, 1.0), 0.42);
  vec3 col = mix(uHorizon, uZenith, smoothstep(0.0, 0.92, up));
  // horizon glow toward sun azimuth
  float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
  float az = max(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(uSunDir.x, 0.0, uSunDir.z))), 0.0);
  col += uHorizon * uHaze * (1.0 - smoothstep(0.0, 0.3, abs(d.y))) * (0.25 + 0.75 * pow(az, 6.0));
  // sun scattering
  col += uSunColor * pow(sunDot, 6.0) * 0.16 * uSunIntensity;
  col += uSunColor * pow(sunDot, 64.0) * 0.55 * uSunIntensity;
  col += uSunColor * pow(sunDot, 900.0) * 6.0 * uSunIntensity;
  float disk = smoothstep(0.99945, 0.99978, sunDot);
  col += uSunColor * disk * 38.0 * uSunIntensity;
  // procedural clouds projected on a high plane
  float horizonFade = smoothstep(-0.02, 0.16, d.y);
  vec2 cp = d.xz / (max(d.y, 0.0) + 0.16) * 1.35;
  cp += vec2(uTime * 0.0045, uTime * 0.0021);
  vec2 warp = vec2(fbm(cp * 0.7 + 4.2), fbm(cp * 0.7 + 9.1));
  cp += (warp - 0.5) * 1.5;
  float f = fbm(cp * 0.85);
  float f2 = fbm(cp * 2.2 + 1.7);
  float detail = f * 0.78 + f2 * 0.22;
  float cover = clamp(uCloudCover, 0.0, 0.98);
  float threshold = 1.0 - cover;
  float cloud = smoothstep(threshold + 0.015, threshold + 0.25, detail);
  cloud *= horizonFade;
  // lighting on clouds from sun direction and density
  float lit = smoothstep(threshold + 0.02, threshold + 0.32, detail) * 0.85 + 0.15;
  float silver = pow(sunDot, 9.0) * 0.9 + pow(sunDot, 40.0) * 1.6;
  vec3 ccol = mix(uCloudDark, uCloudLit, clamp(lit + f2 * 0.25, 0.0, 1.0));
  ccol += uSunColor * silver * (1.0 - cloud * 0.55) * 0.85;
  col = mix(col, ccol, cloud * 0.94);
  // stars
  if (uStars > 0.01 && d.y > 0.0) {
    vec3 sd = d * 190.0;
    vec3 cell = floor(sd);
    float star = hash3(cell);
    float bright = smoothstep(0.9955, 1.0, star);
    float tw = 0.65 + 0.35 * sin(uTime * (1.5 + star * 4.0) + star * 90.0);
    vec3 f = fract(sd) - 0.5;
    float core = smoothstep(0.32, 0.0, length(f));
    col += vec3(0.85, 0.92, 1.0) * bright * core * tw * uStars * 5.0 * horizonFade;
  }
  // lightning flash
  col += vec3(0.65, 0.74, 1.0) * uFlash * (0.2 + fbm(cp * 1.7) * 1.6 + 0.5);
  // below horizon
  col = mix(col, uHorizon * 0.25, smoothstep(0.0, -0.08, d.y));
  gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
}
`;

interface Key {
  h: number;
  zenith: number;
  horizon: number;
  sun: number;
  cloudLit: number;
  cloudDark: number;
  sunI: number;
  hemiI: number;
  stars: number;
  cloud: number;
  fog: number;
  exposure: number;
  haze: number;
  hemiSky: number;
  hemiGround: number;
}

const KEYS: Key[] = [
  { h: 0, zenith: 0x02050e, horizon: 0x0b1730, sun: 0x8aa4d8, cloudLit: 0x26324c, cloudDark: 0x080d18, sunI: 0.0, hemiI: 0.16, stars: 1.0, cloud: 0.34, fog: 0.0018, exposure: 1.28, haze: 0.2, hemiSky: 0x1b2b4e, hemiGround: 0x0d0c0b },
  { h: 4.6, zenith: 0x030915, horizon: 0x122342, sun: 0x93a9d8, cloudLit: 0x2b3652, cloudDark: 0x0a101d, sunI: 0.0, hemiI: 0.18, stars: 0.85, cloud: 0.34, fog: 0.0018, exposure: 1.25, haze: 0.25, hemiSky: 0x22365c, hemiGround: 0x100e0c },
  { h: 5.55, zenith: 0x132449, horizon: 0xe06a42, sun: 0xff8e55, cloudLit: 0xff8f5e, cloudDark: 0x342b46, sunI: 0.85, hemiI: 0.32, stars: 0.25, cloud: 0.42, fog: 0.0012, exposure: 1.16, haze: 0.65, hemiSky: 0x8a6a86, hemiGround: 0x2b211b },
  { h: 6.6, zenith: 0x234a80, horizon: 0xffb377, sun: 0xffc48c, cloudLit: 0xffd2a6, cloudDark: 0x56506a, sunI: 2.2, hemiI: 0.42, stars: 0.0, cloud: 0.32, fog: 0.0011, exposure: 1.05, haze: 0.6, hemiSky: 0x9db8dd, hemiGround: 0x4a3827 },
  { h: 9.0, zenith: 0x2b67a8, horizon: 0xbcd6e7, sun: 0xfff1dc, cloudLit: 0xfff6ea, cloudDark: 0x8f9db4, sunI: 3.0, hemiI: 0.58, stars: 0.0, cloud: 0.42, fog: 0.00085, exposure: 0.95, haze: 0.22, hemiSky: 0xbcd5ec, hemiGround: 0x544536 },
  { h: 12.5, zenith: 0x2465ae, horizon: 0xb6d3e6, sun: 0xfff7ea, cloudLit: 0xffffff, cloudDark: 0x8e9db9, sunI: 3.4, hemiI: 0.64, stars: 0.0, cloud: 0.4, fog: 0.0007, exposure: 0.92, haze: 0.16, hemiSky: 0xc4daf0, hemiGround: 0x5c4c3b },
  { h: 16.3, zenith: 0x2c5b96, horizon: 0xe5c8a2, sun: 0xffe0b2, cloudLit: 0xffe5c4, cloudDark: 0x6d6f86, sunI: 3.4, hemiI: 0.56, stars: 0.0, cloud: 0.3, fog: 0.00065, exposure: 1.02, haze: 0.4, hemiSky: 0xc2c8da, hemiGround: 0x54412f },
  { h: 17.95, zenith: 0x1d3f78, horizon: 0xff8b45, sun: 0xffba6e, cloudLit: 0xffae76, cloudDark: 0x493d60, sunI: 3.7, hemiI: 0.5, stars: 0.0, cloud: 0.36, fog: 0.00072, exposure: 1.14, haze: 0.85, hemiSky: 0xae94a4, hemiGround: 0x4b3523 },
  { h: 18.65, zenith: 0x132957, horizon: 0xf56734, sun: 0xff733d, cloudLit: 0xff7a4a, cloudDark: 0x322945, sunI: 2.0, hemiI: 0.36, stars: 0.06, cloud: 0.34, fog: 0.00088, exposure: 1.18, haze: 0.95, hemiSky: 0x7f7098, hemiGround: 0x2e2119 },
  { h: 19.45, zenith: 0x0b1531, horizon: 0x8d3b45, sun: 0xff6a3a, cloudLit: 0x9a4c59, cloudDark: 0x151528, sunI: 0.25, hemiI: 0.2, stars: 0.4, cloud: 0.4, fog: 0.0016, exposure: 1.2, haze: 0.45, hemiSky: 0x3c456a, hemiGround: 0x171310 },
  { h: 20.4, zenith: 0x030712, horizon: 0x101d38, sun: 0x829cd4, cloudLit: 0x25304b, cloudDark: 0x080d18, sunI: 0.0, hemiI: 0.16, stars: 0.92, cloud: 0.35, fog: 0.0018, exposure: 1.28, haze: 0.22, hemiSky: 0x1b2b4e, hemiGround: 0x0c0b0a },
  { h: 24, zenith: 0x02050e, horizon: 0x0b1730, sun: 0x8aa4d8, cloudLit: 0x26324c, cloudDark: 0x080d18, sunI: 0.0, hemiI: 0.16, stars: 1.0, cloud: 0.34, fog: 0.0018, exposure: 1.28, haze: 0.2, hemiSky: 0x1b2b4e, hemiGround: 0x0d0c0b },
];

export interface LightingState {
  sunDir: THREE.Vector3;
  sunElevation: number;
  sunIntensity: number;
  nightFactor: number;
  lightsOn: number;
  wetness: number;
  rain: number;
  exposure: number;
  fogDensity: number;
  fogColor: THREE.Color;
  horizonColor: THREE.Color;
  zenithColor: THREE.Color;
  sunColor: THREE.Color;
  cloudCover: number;
  hemiIntensity: number;
}

export class SkySystem {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  readonly sun: THREE.DirectionalLight;
  readonly fill: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  readonly envScene: THREE.Scene;
  readonly envSky: THREE.Mesh;
  readonly envGround: THREE.Mesh;
  readonly envMat: THREE.ShaderMaterial;
  readonly fog: THREE.FogExp2;
  readonly state: LightingState;
  private envTarget: THREE.WebGLRenderTarget | null = null;
  private pmrem: THREE.PMREMGenerator | null = null;
  private cA = new THREE.Color();
  private cB = new THREE.Color();
  private cC = new THREE.Color();
  private cD = new THREE.Color();
  private cE = new THREE.Color();
  private cF = new THREE.Color();
  private cG = new THREE.Color();
  private flashes = 0;
  private lightPulse = 0;
  lastEnvKey = '';

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene) {
    this.material = new THREE.ShaderMaterial({
      vertexShader: skyVert,
      fragmentShader: skyFrag,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uSunDir: { value: new THREE.Vector3(0, 0.3, 1).normalize() },
        uZenith: { value: new THREE.Color(0x27456e) },
        uHorizon: { value: new THREE.Color(0xff9a55) },
        uSunColor: { value: new THREE.Color(0xffbd78) },
        uCloudLit: { value: new THREE.Color(0xffb07a) },
        uCloudDark: { value: new THREE.Color(0x473e58) },
        uTime: { value: 0 },
        uCloudCover: { value: 0.5 },
        uStars: { value: 0 },
        uSunIntensity: { value: 1 },
        uHaze: { value: 0.8 },
        uFlash: { value: 0 },
      },
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(3200, 48, 28), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -100;
    scene.add(this.mesh);

    this.fog = new THREE.FogExp2(0xd28a60, 0.001);
    scene.fog = this.fog;
    scene.background = new THREE.Color(0x07090c);

    this.sun = new THREE.DirectionalLight(0xffc48a, 3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 520;
    this.sun.shadow.camera.left = -95;
    this.sun.shadow.camera.right = 95;
    this.sun.shadow.camera.top = 95;
    this.sun.shadow.camera.bottom = -95;
    this.sun.shadow.bias = -0.00035;
    this.sun.shadow.normalBias = 0.045;
    scene.add(this.sun);
    scene.add(this.sun.target);

    this.hemi = new THREE.HemisphereLight(0xb18d95, 0x4b3523, 0.36);
    scene.add(this.hemi);

    // Soft fill light opposite the sun keeps shadowed bodywork readable and glossy
    this.fill = new THREE.DirectionalLight(0xa9bfff, 0.35);
    scene.add(this.fill);
    scene.add(this.fill.target);

    // Environment scene for PMREM reflections (uses the same sky shader)
    this.envScene = new THREE.Scene();
    this.envMat = this.material.clone();
    this.envMat.uniforms = THREE.UniformsUtils.clone(this.material.uniforms);
    this.envSky = new THREE.Mesh(new THREE.SphereGeometry(150, 32, 20), this.envMat);
    this.envSky.frustumCulled = false;
    this.envScene.add(this.envSky);
    const groundMat = new THREE.MeshBasicMaterial({ color: 0x2c251d });
    this.envGround = new THREE.Mesh(new THREE.CircleGeometry(120, 32), groundMat);
    this.envGround.rotation.x = -Math.PI / 2;
    this.envGround.position.y = -2;
    this.envScene.add(this.envGround);

    this.state = {
      sunDir: new THREE.Vector3(0.3, 0.4, 0.8).normalize(),
      sunElevation: 15,
      sunIntensity: 3,
      nightFactor: 0,
      lightsOn: 0,
      wetness: 0,
      rain: 0,
      exposure: 1,
      fogDensity: 0.001,
      fogColor: new THREE.Color(0xd28a60),
      horizonColor: new THREE.Color(0xff9a55),
      zenithColor: new THREE.Color(0x27456e),
      sunColor: new THREE.Color(0xffbd78),
      cloudCover: 0.5,
      hemiIntensity: 0.36,
    };
    this.update(1100 / 60, 'dry');
  }

  initPMREM(renderer: THREE.WebGLRenderer): void {
    this.renderer = renderer;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.pmrem.compileCubemapShader();
    this.refreshEnvironment(true);
  }

  private keyMix(hours: number) {
    let i = 0;
    while (i < KEYS.length - 2 && hours >= KEYS[i + 1].h) i++;
    const a = KEYS[i];
    const b = KEYS[i + 1];
    let f = THREE.MathUtils.clamp((hours - a.h) / (b.h - a.h), 0, 1);
    f = f * f * (3 - 2 * f);
    const mix = (target: THREE.Color, ca: number, cb: number) => {
      this.cA.setHex(ca);
      this.cB.setHex(cb);
      target.copy(this.cA).lerp(this.cB, f);
    };
    mix(this.cC, a.zenith, b.zenith); // zenith
    mix(this.cD, a.horizon, b.horizon); // horizon
    mix(this.cE, a.sun, b.sun); // sun
    mix(this.cF, a.cloudLit, b.cloudLit);
    mix(this.cG, a.cloudDark, b.cloudDark);
    return {
      f,
      zenith: this.cC,
      horizon: this.cD,
      sun: this.cE,
      cloudLit: this.cF,
      cloudDark: this.cG,
      sunI: a.sunI + (b.sunI - a.sunI) * f,
      hemiI: a.hemiI + (b.hemiI - a.hemiI) * f,
      stars: a.stars + (b.stars - a.stars) * f,
      cloud: a.cloud + (b.cloud - a.cloud) * f,
      fog: a.fog + (b.fog - a.fog) * f,
      exposure: a.exposure + (b.exposure - a.exposure) * f,
      haze: a.haze + (b.haze - a.haze) * f,
      hemiSky: new THREE.Color(a.hemiSky).lerp(new THREE.Color(b.hemiSky), f),
      hemiGround: new THREE.Color(a.hemiGround).lerp(new THREE.Color(b.hemiGround), f),
    };
  }

  update(minutes: number, weather: Weather): LightingState {
    const hours = ((minutes / 60) % 24 + 24) % 24;
    // Physical sun elevation for a mid-latitude summer day
    const t = THREE.MathUtils.clamp((hours - 5.6) / 13.6, 0, 1);
    const elevDeg = hours > 5.6 && hours < 19.2 ? Math.sin(t * Math.PI) * 64 : -18;
    const az = THREE.MathUtils.lerp(-1.05, 1.05, t) * (hours > 5.6 && hours < 19.2 ? 1 : 0.4);
    const el = THREE.MathUtils.degToRad(Math.max(elevDeg, -8));
    const sunDir = this.state.sunDir;

    const km = this.keyMix(hours);
    const wet = weather === 'wet' ? 0.72 : weather === 'storm' ? 1 : 0;
    const storm = weather === 'storm';

    // Weather grading of the sky
    if (wet > 0) {
      const grayZ = new THREE.Color(0x39424f);
      const grayH = new THREE.Color(0x8c929b);
      const wf = storm ? 0.8 : 0.55;
      km.zenith.lerp(grayZ, wf * Math.max(0.3, 1 - km.stars * 0.25));
      km.horizon.lerp(grayH, wf * Math.max(0.2, 1 - km.stars * 0.45));
      km.cloudLit.lerp(new THREE.Color(storm ? 0x9aa1ab : 0xc2c4c8), wf);
      km.cloudDark.lerp(new THREE.Color(storm ? 0x202732 : 0x444c58), wf);
      km.sun.lerp(new THREE.Color(0xd8dce4), wf * 0.8);
    }

    // Direction — azimuth from +Z toward +X, adjustment so the start straight catches raking light
    sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).normalize();

    const nightFactor = THREE.MathUtils.clamp(1 - THREE.MathUtils.smoothstep(elevDeg, -7, 3), 0, 1);
    const lightsOn = THREE.MathUtils.clamp(1 - THREE.MathUtils.smoothstep(elevDeg, 1, 11), 0, 1);
    const sunVis = THREE.MathUtils.clamp(THREE.MathUtils.smoothstep(elevDeg, -4, 2), 0, 1);
    const weatherSun = weather === 'wet' ? 0.42 : storm ? 0.2 : 1;
    const sunIntensity = km.sunI * (0.25 + 0.75 * sunVis) * weatherSun;
    const hemiIntensity = km.hemiI * 1.12 * (wet > 0 ? (storm ? 0.72 : 0.86) : 1) + lightsOn * 0.035;

    // Sun light / shadow
    this.sun.color.copy(km.sun);
    this.sun.intensity = sunIntensity;
    this.sun.position.copy(sunDir).multiplyScalar(260);
    // The target is moved by the main loop to follow the car (see trackLightOnTarget)
    // Sky uniforms
    const u = this.material.uniforms;
    u.uSunDir.value.copy(sunDir);
    u.uZenith.value.copy(km.zenith);
    u.uHorizon.value.copy(km.horizon);
    u.uSunColor.value.copy(km.sun);
    u.uCloudLit.value.copy(km.cloudLit);
    u.uCloudDark.value.copy(km.cloudDark);
    u.uCloudCover.value = THREE.MathUtils.clamp(km.cloud + wet * 0.34, 0.05, 0.97);
    u.uStars.value = km.stars * (1 - wet * 0.85);
    u.uSunIntensity.value = sunIntensity;
    u.uHaze.value = km.haze * (1 + wet * 0.3);

    this.hemi.color.copy(km.hemiSky);
    this.hemi.groundColor.copy(km.hemiGround);
    this.hemi.intensity = hemiIntensity;

    this.fill.color.copy(km.hemiSky).lerp(new THREE.Color(0xbcd2ff), 0.55);
    this.fill.intensity = (0.28 + nightFactor * 0.1 + wet * 0.08) * (0.55 + sunVis * 0.45);
    this.fill.position.copy(sunDir).multiplyScalar(-120).add(new THREE.Vector3(0, 50, 0));

    const fogColor = this.state.fogColor.copy(km.horizon).lerp(km.zenith, 0.46);
    if (wet > 0) fogColor.lerp(new THREE.Color(0x505965), wet * 0.45);
    this.fog.color.copy(fogColor);
    const fogDensity = km.fog * (1 + wet * (storm ? 1.5 : 0.65));
    this.fog.density = fogDensity;

    Object.assign(this.state, {
      sunElevation: elevDeg,
      sunIntensity,
      nightFactor,
      lightsOn,
      wetness: weather === 'dry' ? 0 : weather === 'wet' ? 0.62 : 1,
      rain: weather === 'dry' ? 0 : weather === 'wet' ? 0.55 : 1,
      exposure: km.exposure * 1.15 * (wet > 0 ? 0.98 : 1),
      fogDensity,
      horizonColor: km.horizon,
      zenithColor: km.zenith,
      sunColor: km.sun,
      cloudCover: u.uCloudCover.value,
      hemiIntensity,
    });
    return this.state;
  }

  refreshEnvironment(force = false): void {
    const key = `${this.material.uniforms.uSunDir.value.toArray().map((n: number) => n.toFixed(2)).join(',')}|${this.material.uniforms.uCloudCover.value.toFixed(2)}|${this.material.uniforms.uStars.value.toFixed(2)}`;
    if (!force && key === this.lastEnvKey) return;
    this.lastEnvKey = key;
    const u = this.material.uniforms;
    const e = this.envMat.uniforms;
    for (const k of Object.keys(u)) e[k].value = (u[k].value as any).clone ? (u[k].value as any).clone() : u[k].value;
    const rt = this.pmrem!.fromScene(this.envScene, 0, 0.1, 600);
    if (this.envTarget) this.envTarget.dispose();
    this.envTarget = rt;
    this.scene.environment = rt.texture;
    this.scene.environmentIntensity = 0.75;
  }

  updateTime(dt: number, rain: number, cameraPos: THREE.Vector3): void {
    this.material.uniforms.uTime.value += dt;
    this.envMat.uniforms.uTime.value = this.material.uniforms.uTime.value;
    this.mesh.position.set(cameraPos.x, 0, cameraPos.z);
    // Lightning flashes during storms
    if (rain > 0.8) {
      this.flashes -= dt;
      if (this.flashes <= -0.2 && Math.random() < dt * 0.12) this.flashes = 0.22;
      if (this.flashes > 0) {
        this.lightPulse = Math.max(0, this.flashes / 0.22) * (0.55 + Math.random() * 0.45);
      } else this.lightPulse *= Math.max(0, 1 - dt * 8);
    } else {
      this.lightPulse = 0;
    }
    this.material.uniforms.uFlash.value = this.lightPulse;
    this.envMat.uniforms.uFlash.value = this.lightPulse;
  }

  /** Keeps the directional shadow frustum centered around the player. */
  followPoint(p: THREE.Vector3): void {
    const target = this.sun.target;
    target.position.set(p.x, p.y, p.z);
    this.sun.position.copy(this.state.sunDir).multiplyScalar(240).add(p);
    target.updateMatrixWorld();
    this.sun.updateMatrixWorld();
    this.fill.target.position.set(p.x, p.y, p.z);
    this.fill.position.set(p.x - this.state.sunDir.x * 120, p.y + 50, p.z - this.state.sunDir.z * 120);
    this.fill.target.updateMatrixWorld();
    this.fill.updateMatrixWorld();
  }

  setShadowQuality(quality: Quality): void {
    const size = quality === 'ultra' ? 3072 : quality === 'high' ? 1536 : 1024;
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      if (this.sun.shadow.map) {
        this.sun.shadow.map.dispose();
        this.sun.shadow.map = null;
      }
    }
    const ext = quality === 'ultra' ? 110 : 95;
    const cam = this.sun.shadow.camera;
    cam.left = -ext;
    cam.right = ext;
    cam.top = ext;
    cam.bottom = -ext;
    cam.updateProjectionMatrix();
  }
}
