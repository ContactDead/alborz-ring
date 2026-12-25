import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import type { Quality } from '../types';

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uSpeed: { value: 0 },
    uNight: { value: 0 },
    uWet: { value: 0 },
    uDamage: { value: 0 },
    uAspect: { value: 16 / 9 },
    uLetterbox: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;
    uniform sampler2D tDiffuse;
    uniform float uTime, uSpeed, uNight, uWet, uDamage, uAspect, uLetterbox;
    varying vec2 vUv;

    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

    void main() {
      vec2 uv = vUv;
      vec2 cc = uv - 0.5;
      float r2 = dot(cc, cc);

      // subtle radial speed blur + chromatic aberration that grows with speed
      float speedAmt = uSpeed * smoothstep(0.08, 0.55, r2);
      vec2 dir = cc * (0.004 + speedAmt * 0.022);
      float ca = 0.0007 + speedAmt * 0.0032 + uDamage * 0.0015;
      vec3 col;
      col.r = texture2D(tDiffuse, uv + dir + cc * ca).r;
      col.g = texture2D(tDiffuse, uv + dir).g;
      col.b = texture2D(tDiffuse, uv + dir - cc * ca).b;
      if (uSpeed > 0.01) {
        vec3 b = texture2D(tDiffuse, uv + dir * 1.8).rgb;
        vec3 c = texture2D(tDiffuse, uv + dir * 0.5).rgb;
        col = mix(col, (col + b + c) / 3.0, clamp(speedAmt * 0.75, 0.0, 0.35));
      }

      // filmic contrast curve
      col = clamp(col, 0.0, 1.0);
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.22);

      // split-tone: teal shadows, warm amber highlights (subtle at night)
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 shadowTint = mix(vec3(0.94, 1.02, 1.08), vec3(0.96, 1.0, 1.06), uNight);
      vec3 highTint = vec3(1.045, 1.0, 0.93);
      vec3 tint = mix(shadowTint, highTint, smoothstep(0.18, 0.82, luma));
      col *= tint;

      // saturation
      float lum2 = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(lum2), col, 1.09 - uNight * 0.07 + uWet * 0.04);

      // gentle S-curve and lift
      col = col * col * (3.0 - 2.0 * col) * 0.35 + col * 0.65;
      col = col * 1.02 - 0.012;

      // vignette
      float vig = smoothstep(0.92, 0.22, r2 * 1.32);
      col *= mix(0.62, 1.0, vig);

      // lens dirt / subtle chromatic bloom on highlights (screen-space warm haze)
      vec3 haze = texture2D(tDiffuse, uv + cc * 0.01).rgb;
      float hl = smoothstep(0.72, 1.0, dot(haze, vec3(0.333)));
      col += vec3(1.0, 0.66, 0.38) * hl * 0.045;

      // film grain, stronger in the shadows
      float grain = hash(uv * vec2(1920.0, 1080.0) + fract(uTime) * 171.0) - 0.5;
      col += grain * (0.036 - luma * 0.016);

      // subtle scanline-free lens breathing and letterbox bars
      col = clamp(col, 0.0, 1.0);
      float bar = step(vUv.y, uLetterbox) + step(1.0 - uLetterbox, vUv.y);
      col *= 1.0 - bar;

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export class PostFX {
  readonly composer: EffectComposer;
  readonly bloom: UnrealBloomPass;
  readonly grade: ShaderPass;
  readonly renderPass: RenderPass;
  private quality: Quality = 'high';

  constructor(private renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, private width: number, private height: number) {
    const rt = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
      samples: 4,
      depthBuffer: true,
    });
    this.composer = new EffectComposer(renderer, rt);
    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(width, height), 0.42, 0.66, 0.82);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.grade = new ShaderPass(GradeShader);
    this.grade.renderToScreen = true;
    this.composer.addPass(this.grade);
  }

  setSceneCamera(scene: THREE.Scene, camera: THREE.Camera): void {
    this.renderPass.scene = scene;
    this.renderPass.camera = camera;
  }

  setQuality(q: Quality): void {
    this.quality = q;
    this.bloom.enabled = q !== 'medium';
    this.bloom.strength = q === 'ultra' ? 0.52 : q === 'high' ? 0.42 : 0.3;
    this.bloom.radius = q === 'ultra' ? 0.8 : 0.66;
    const samples = q === 'ultra' ? 4 : q === 'high' ? 2 : 2;
    const rt = (this.composer as any).renderTarget1 as THREE.WebGLRenderTarget;
    const rt2 = (this.composer as any).renderTarget2 as THREE.WebGLRenderTarget;
    for (const r of [rt, rt2]) {
      if (r && r.samples !== samples) {
        r.samples = samples;
        r.dispose();
      }
    }
  }

  setSize(w: number, h: number, dpr: number): void {
    this.width = w;
    this.height = h;
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
    this.grade.uniforms.uAspect.value = w / h;
  }

  render(dt: number, time: number): void {
    this.grade.uniforms.uTime.value = time;
    this.composer.render(dt);
  }
}
