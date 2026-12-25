# ALBORZ RING

A bilingual (English / فارسی) mountain-circuit driving simulator built as an installable, offline-capable Progressive Web App. Everything in the game is generated procedurally at runtime: the circuit, terrain, vegetation, buildings, car, materials, textures, sky, particles and engine audio.

## Play

The production build is served at **http://127.0.0.1:4173/** while the workspace preview server is running. The dev server is at **http://127.0.0.1:5173/**.

```bash
npm install
npm run dev        # development server
npm run build      # production PWA build into dist/
npm run preview    # serve dist/ at http://127.0.0.1:4173
```

`dist/` is a self-contained static PWA. Serve it over HTTP(S) (not `file://`) so the service worker can register. Use the browser's Install action, or the in-app **Install app** chip, to install it. After the first visit the entire game is precached; reloading with the network disabled still starts the menu.

## Controls

| Action | Keyboard | Gamepad | Touch |
| --- | --- | --- | --- |
| Throttle | W / ↑ | RT | GAS |
| Brake / reverse | S / ↓ | LT | BRAKE |
| Steer | A D / ← → | Left stick | ‹ › |
| Handbrake | Space | A | — |
| Shift up / down (manual mode) | Shift / Ctrl, or E / Q | RB / LB | — |
| Camera (chase, close, hood, cockpit, cinematic) | C | Y | CAM |
| Reset car to the racing line | R | — | — |
| Pause | Esc / P | Start | II |
| Mute | M | — | — |

Reverse is engaged by releasing the brake at a standstill and then holding it again briefly.

## Sessions

- **Time Attack** — three timed laps with a persistent best-lap record, sector-zone delta against your best, and live HUD telemetry. Best laps are stored locally per mode.
- **Free Roam** — no lap limit or results screen.
- **Night Shift** — Time Attack with the circuit lighting, headlights and street lamps active at 22:30.

## Features

- **Circuit / world** — a closed 1.66 km mountain loop with ~37 m of elevation change and clear uphill/downhill sections, 2,100 centreline samples, cambered-ish crown geometry, lane markings, start grid, checkered line, red/white curbs on corners, W-beam guardrails with reflective markers, tyre walls, corner brake/chevron signs, 10 rotating advertising boards, a paddock, garage block, control tower, grandstand, hillside landmark sign, start/finish gantry with five animated start lights, street lamps, utility poles, billboards, grass tufts, rocks, shrubs, three instanced tree species (560 trees), and a procedurally modelled Alborz skyline with a snow-capped hero peak.
- **Vehicle** — the *SUPRA TURBO*, a custom Toyota Supra-inspired MK4: lofted body-in-white, greenhouse, roof panel and pillars, front splitter, canards, grille, intakes, hood vents, headlights with beam projectors, four round Supra tail lamps, diffuser fins, large twin exhausts, high hoop rear wing, wide arches, bronze multi-spoke wheels, mirrors, door furniture, SUPRA TURBO badges and a full interior (seats, dash, display, centre console, an animated steering wheel with spokes, hub and horn). Each wheel has a lathed tyre, 108 tread blocks, rim barrel, lip, ten spokes, hub, five lug nuts, cross-drilled brake disc and a fixed caliper. Paint, glass, carbon, rubber and interior materials are distinct PBR materials.
- **Damage** — barrier impacts deform hull vertices locally in body space, raise roughness, reduce engine torque above 45% damage, trigger sparks/dust, camera shake, chassis thump audio and a HUD alert. The effect is visible in the shape of the bodywork and is reset by restarting or pressing R.
- **Dynamics** — a 120 Hz fixed-step four-wheel model: 1,560 kg, 47:53 static balance, 2.55 m wheelbase, load-sensitive Pacejka-style slip curves, combined-slip friction limiting, Ackermann steering geometry, speed- and grip-limited steering lock, longitudinal/lateral weight transfer from filtered accelerations, aero drag/downforce, a 2JZ-style torque curve, six-speed gearbox ratios with automatic or paddle shifting, reverse logic, engine braking, traction control, ABS, stability yaw damping that eases off during deliberate slides, a bouncing rev limiter/cut-off, per-wheel suspension travel, stronger handbrake breakaway for drifting, spring-damper body roll/pitch/heave, gravity along the slope (uphill slows, downhill pulls), tyre warm-up from cold rubber to working temperature, load-sensitive grip, turbo boost spool lag, slope-following body pitch, and wet/curb/grass grip changes. Steering input is screen-aligned: D / right goes right.
- **Lighting** — a physically based HDR pipeline with ACES tone mapping, PCF soft shadows, PMREM environment reflections generated from the live procedural sky, a directional sun, hemisphere ambient, camera-opposed fill, real-time shadow frustum following the car, six pooled point lights tracking the nearest lamp heads, additive lamp ground pools/halos and car headlight spots. Time of day is continuous; weather can be Dry, Wet or Storm with rain streaks, reduced grip, changing fog and lightning flashes.
- **Post-processing** — HalfFloat multisampled render targets, selective UnrealBloom, output tone mapping and a custom grade pass with filmic contrast, split toning, saturation, vignette, soft highlight haze, film grain, speed-based radial blur and chromatic aberration.
- **Brakes & tyres** — brake discs glow orange with heat under hard high-speed braking, skid marks are laid by all four tyres when they slide or lock, and handbrake slides emit a denser tyre-smoke plume.
- **Particles** — GPU point-sprite smoke and dust with growth and drag, collision sparks, wet spray, skid marks and rain streaks.
- **Audio** — fully synthesised Web Audio engine: inline-six firing-order engine layer, high-RPM harmonic layer, intake noise, turbo spool whine, blow-off valve on lift-off, limiter stutter, speed-dependent road/curb/grass noise, wind, tyre squeal from slip, rain, ambient bed with procedural bird calls, exhaust crackles, convolution reverb, collision thumps/crunches, UI ticks, master compressor and volume/mute controls.
- **Interface** — English and Persian (فارسی) with a live toggle, full RTL layout mirroring, translated menus, HUD, garage, pause/results and settings. Responsive from phone portrait to desktop; phone landscape gets a compact fit-to-screen menu and a centred speedometer between the touch controls. Touch controls cover steering, throttle, brake, DRIFT handbrake, camera and pause; coarse-pointer devices default to the lighter graphics preset. Four cameras plus a dedicated cockpit mode with a stylised cabin frame, rear-view mirror and steering-wheel animation.
- **PWA** — web manifest, maskable icons, generated Workbox service worker, precache of every built asset, install prompt handling and an offline-verified reload path.
- **Memory** — reduced geometry/texture pressure: 160-segment terrain, 560 instanced trees, tighter DPR caps (1 / 1.25 / 1.6), 1024/1536/3072 shadow maps, 2x–4x MSAA and a single shared badge texture.

## Architecture

```
index.html                 App shell, menu, HUD, modals, touch controls
src/main.ts                Game loop, state machine, camera, input, settings, session logic
src/i18n.ts                English/Persian dictionary and RTL handling
src/types.ts               Settings, telemetry and shared types
src/style.css              Full UI design system, responsive + RTL rules
src/textures.ts            Canvas-generated PBR/UI/advert textures
src/track/core.ts          Circuit control points, arc-length sampling, projection, queries
src/track/sky.ts           Procedural sky shader, sun/ambient/fill lighting, fog, PMREM
src/track/road.ts          Asphalt ribbon, lines, curbs, W-beam barriers, posts, grid
src/track/terrain.ts       Heightfield terrain, verges, mountain peaks, instanced vegetation
src/track/structures.ts    Lamps, gantry, start lights, paddock, grandstand, ads, signs
src/track/world.ts         World orchestration, lamp-light pooling, settings application
src/vehicle/model.ts       Procedural SUPRA TURBO model, materials, lights, damage, cabin
src/vehicle/physics.ts     Four-wheel vehicle dynamics, engine/gearbox, barriers, telemetry
src/fx/effects.ts          Smoke, dust, spray, sparks, rain, skid-mark ring buffer
src/fx/postfx.ts           EffectComposer, bloom, output pass, custom grade shader
src/audio/engine.ts        Web Audio synthesis graph and spatialisation
src/ui/hud.ts              DOM HUD, canvas speedometer, minimap
tools/                     Headless Playwright QA harnesses used during development
```

## Verification

All checks were run against real Chromium WebGL2 rendering in this workspace.

- `npx tsc --noEmit` — clean.
- `npm run build` — succeeds; generates `dist/sw.js`, Workbox runtime and a precache of 20 files (~1.6 MB).
- PWA test — manifest fetches with 200, service worker becomes active and controlling, and a full reload with the browser context set offline still reaches the menu.
- Logic test — language toggle (`dir=rtl`/`ltr`), wet road roughness change, paint switching, audio context running, 3-lap time attack completing into a results modal, best lap saved to `localStorage`, free-roam lap label, pause/resume, exit-to-menu.
- Physics test — 0–100 km/h in ≈4.4 s, screen-aligned steering verified (positive input moves the car screen-right), stable low-speed cornering, six-gear auto shifting, rev-limiter bounce at ~7,550 rpm in manual first gear, and handbrake-slide yaw response.
- Lap test — a low-speed pure-driving autopilot completes a clean (0 damage) lap in 1:52.8 and triggers lap timing/best-lap storage; the test also stresses barrier collisions, damage accumulation and reset behavior.
- Visual QA — headless captures at 1280×720, 1440×900 and phone portrait cover the English/Persian menu, Supra hero car, in-race chase HUD, cockpit + cabin overlay, wet race, night race, settings, Persian RTL settings, garage and mobile menu.

The provided `tools/shot.mjs` scenario runner is the fastest way to re-render these checks:

```bash
SCENARIO=menu W=1440 H=900 QUALITY=high NAME=menu node tools/shot.mjs
SCENARIO=nightrace W=1280 H=720 QUALITY=medium NAME=night node tools/shot.mjs
```

## Honest scope notes

- Rendering uses Three.js `WebGLRenderer` with custom GLSL (HDR pipeline, sky, particles, post-processing). It does **not** use WebGPU. A WebGPU path via Three's `WebGPURenderer` was deliberately not bolted on because the custom shader/post stack and offline software-rendered verification all depend on WebGL2 and would have doubled the renderer surface.
- No Blender or downloaded assets were used. The car, scenery and textures are generated in TypeScript and Canvas at runtime, which keeps the PWA small and fully offline, but it also means the geometry is procedural rather than hand-sculpted in Blender.
- The result targets a high-end arcade-sim look with physically based lighting and materials; it is not a direct asset-level equal of Gran Turismo 7 or Assetto Corsa Competizione. The physics model is a real four-wheel dynamic model with Pacejka-style tyres, load transfer and drivetrain, but without a rigid-body solver, tyre thermal model, or laser-scanned geometry.
- Audio was verified to initialise and run without errors, but was not auditioned through physical speakers in this automated environment.
- The FPS in headless SwiftShader is not representative of GPU performance; desktop browsers with hardware acceleration are the intended target.
