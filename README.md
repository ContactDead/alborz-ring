# SAKURA RING — Mount Fuji Circuit

A bilingual (English / فارسی) mountain-circuit driving simulator set beneath Mount Fuji, built as an installable, offline-capable Progressive Web App. Everything is generated procedurally at runtime: the circuit, terrain, sakura groves, torii gates, pagoda, paper lanterns, car, materials, sky, particles and engine audio.

## Play

```bash
npm install
npm run dev        # development server on http://127.0.0.1:5173
npm run build      # production PWA build into dist/
npm run preview    # serve dist/ on http://127.0.0.1:4173
```

`dist/` is a self-contained static PWA. Serve it over HTTP(S) so the service worker can register. Use the browser's Install action or the in-app **Install app** chip. After the first visit the whole game is precached and runs offline. The game is designed for landscape phones as well as desktop.

## Controls

| Action | Keyboard | Gamepad | Touch |
| --- | --- | --- | --- |
| Throttle | W / ↑ | RT | GAS |
| Brake / reverse | S / ↓ | LT | BRAKE |
| Steer | A D / ← → (D = right) | Left stick | ‹ › |
| Handbrake / drift | Space | A | DRIFT |
| Launch control | hold Space + W at a standstill | A + RT | DRIFT + GAS |
| NOS | N (or F) | — | NOS |
| Shift up / down (manual mode) | Shift / Ctrl, or E / Q | RB / LB | — |
| Camera (chase, close, hood, cockpit, cinematic) | C | Y | CAM |
| Reset car to the racing line | R | — | — |
| Pause | Esc / P | Start | II |
| Mute | M | — | — |

Reverse is engaged by releasing the brake at a standstill and then holding it again briefly.

## Sessions

- **Time Attack** — three timed laps with persistent best-lap records and sector-zone delta against your best.
- **Free Roam** — no lap limit or results screen.
- **Night Shift** — Time Attack at 22:30 with lanterns, headlights, glowing pagoda windows, petals and street lamps.

## Feature highlights

- **Japanese blossom circuit** — a wide 1.87 km Fuji foothills loop with ~43 m of elevation change and a 16 m asphalt ribbon, 2,100 centreline samples, lane paint, curbs, grid, guardrails with reflectors, three vermilion torii gates, a five-storey pagoda, lantern-style street lamps, a hillside SAKURA RING landmark, JDM billboards and a separate snow-capped Mount Fuji hero peak.
- **Sakura atmosphere** — ~290 pink cherry trees line the circuit, 300 drifting petals wrap around the camera, and a red-orange sunset sky, volumetric-ish bloom, fog and PMREM reflections finish the scene.
- **Four-car JDM roster** — choose in the Garage: **SUPRA TURBO** (640 hp RWD, hoop wing, quad lamps), **SKYLINE R34 GT-R** (550 hp ATTESA AWD, touring wing, Bayside Blue), **RX-7 FD3S** (450 hp twin-rotor, 5-speed, swan wing, LED tail bar) and **NSX NA2 TYPE-R** (320 hp mid-engine V6, swan wing). Each car has its own mass, balance, centre of gravity, wheelbase, aero, gearbox, final drive, torque scale, brake bias, launch rpm, steering response, wheel colour, wing, tail-light signature, body scaling and default paint. The garage rebuilds the procedural model and updates physics when you switch cars. Paint swatches recolour any car; shared details include 10-spoke wheels, cross-drilled brake discs with fixed red calipers, twin exhausts, detailed interior with animated steering wheel, and impact deformation.
- **Physics** — 120 Hz fixed-step four-wheel model, parameterised per car. 1,560 kg, 47:53 balance, 2.55 m wheelbase, Pacejka-style lateral curves with a 0.75 m tyre relaxation length, combined-slip friction limiting, load-sensitive grip, cold-to-warm tyre temperature, longitudinal/lateral weight transfer, aero drag and downforce, slope gravity, Ackermann steering, speed- and grip-limited lock, six-speed auto/manual gearbox, turbo boost spool, engine braking, traction control, ABS, drift-aware stability control, a bouncing rev limiter, handbrake lock, spring-damper body roll/pitch/heave, and slope-following body pitch.
- **Special features** — launch control (hold handbrake + throttle at rest to build boost), a finite NOS bottle with blue exhaust flames and HUD gauge, an **anti-lag system** that holds turbo pressure off-throttle with popping exhaust flames and crackles, a drift score/combo meter, glowing brake discs, four-wheel skid marks, tyre smoke, wet spray, rain, lightning and wet-road reflections. The HUD speedometer shows LAUNCH / NOS / ANTI-LAG / CUT-OFF status live.
- **Audio** — inline-six firing-order engine layer, high-RPM harmonics, intake, turbo spool, blow-off valve, limiter stutter, NOS/backfire details, speed-dependent road/curb/grass noise, wind, tyre squeal, rain, birds, convolution reverb, collision thumps and UI ticks.
- **Bilingual interface** — English and Persian with live toggle, full RTL mirroring, translated menus, HUD, settings, garage, pause/results and dynamic strings; responsive desktop, phone portrait and a dedicated phone-landscape layout with touch controls.
- **Adaptive performance** — an FPS governor lowers render scale step by step and drops bloom/extra effects if the GPU cannot hold ~42 fps; quality caps are tighter for laptop and mobile GPUs.

## Architecture

```
index.html                 App shell, menu, HUD, modals, touch controls
src/main.ts                Game loop, state machine, camera, input, settings, session logic
src/i18n.ts                English/Persian dictionary and RTL handling
src/types.ts               Settings, telemetry and shared types
src/style.css              Full UI design system, responsive + RTL rules
src/textures.ts            Canvas-generated PBR/UI/advert textures
src/track/core.ts          Circuit control points, arc-length sampling, projection
src/track/sky.ts           Procedural sky shader, lighting, fog, PMREM environment
src/track/road.ts          Asphalt ribbon, lines, curbs, W-beam barriers, posts, grid
src/track/terrain.ts       Heightfield terrain, verges, Mount Fuji, tree species, sakura, rocks
src/track/structures.ts    Lanterns, gantry, start lights, paddock, grandstand, torii, pagoda, ads, signs
src/track/world.ts         World orchestration, lamp-light pooling, settings application
src/vehicle/model.ts       Procedural SUPRA TURBO, materials, lights, damage, cabin, chassis dynamics
src/cars.ts                Car roster: dynamics and visual tuning for Supra, R34, RX-7 and NSX
src/vehicle/physics.ts     Four-wheel vehicle dynamics, drivetrain, features, barriers, telemetry
src/fx/effects.ts          Smoke, dust, spray, sparks, rain, petals, nitrous flames, skid marks
src/fx/postfx.ts           EffectComposer, bloom, output pass, custom grade shader
src/audio/engine.ts        Web Audio synthesis graph and spatialisation
src/ui/hud.ts              DOM HUD, canvas speedometer, minimap, drift meter
tools/                     Headless Playwright QA harnesses
```

## Verification

- `npx tsc --noEmit` and `npm run build` pass.
- PWA offline test passes: manifest 200, service worker active and controlling, full reload while offline reaches the menu.
- Steering test: positive right input moves the car screen-right.
- Launch control holds 5,200 rpm at rest; release gives a clean launch (31.9 km/h after 1.4 s in the test). Anti-lag holds boost off-throttle and drives exhaust pops/flames.
- NOS test: speed gain rose from 49.6 km/h to 81.1 km/h over the same interval, consuming the bottle; HUD bar updated to 69%.
- Drift test: handbrake slide produced slip 1.06, an active drift meter and score.
- Autopilot lap test on the enlarged 1.87 km circuit completes a clean (0 damage) lap in 2:08.60 with lap counting and best-lap storage working.
- 0–100 km/h measured at ≈4.45 s for the Supra; the switched R34 AWD test reached 100 km/h in 3.23 s and the RX-7 correctly uses its 5-speed gearbox.
- Mobile test at 844×390 with `hasTouch` confirms compact landscape menu, visible touch controls, working GAS/NOS/DRIFT buttons, and a centred speedometer between the steering and pedal controls.

## Honest scope notes

- Rendering uses Three.js `WebGLRenderer` with custom GLSL, not WebGPU. No Blender or downloaded assets were used; models, textures and audio are generated procedurally in TypeScript/Canvas.
- This targets a polished arcade-sim look and feel; the car and scenery are stylised rather than GT7/ACC asset-quality scans. Audio was verified to initialise and run without errors, but not auditioned through physical speakers in this automated environment.
- Cloudflare Workers is not used; the project is plain static PWA output.
