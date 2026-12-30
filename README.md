# Gradient Circuit

A driving simulator that lets you lap two real F1 circuits, Monaco and Suzuka, in your browser. The roads, including their elevation, come from real telemetry and aerial photographs; the scenery, car and sound are all generated in code.

**[Play now](https://patakuti.github.io/gradient-circuit/)** — no install needed. On Android, you can also download the APK from the [Releases page](https://github.com/patakuti/gradient-circuit/releases) instead of building it yourself.

> **Disclaimer**: Gradient Circuit is an unofficial, fan-made project and is not affiliated with, endorsed by, or associated in any way with Formula 1, FIA, or Formula One Licensing B.V. F1, FORMULA 1, FIA FORMULA ONE WORLD CHAMPIONSHIP, and related marks are trademarks of Formula One Licensing B.V. Course and reference-speed data are derived from public FIA/Formula 1 timing data via [FastF1](https://github.com/theOehrly/Fast-F1) and are used here only as a summarized/derived pacing reference for gameplay — not to identify or represent any individual driver.

## Overview

- Generates course data for Monaco and Suzuka: the racing line, elevation and curvature from FastF1 telemetry, and the road's edges from aerial photographs.
- Runs a lap-driving simulation in the browser (Three.js) with throttle, brake, and steering. You can let it steer and brake along the racing line (Auto), drive with partial assistance (Assist), or do everything yourself (Manual). Behavior when you go off-track (curb, grass, gravel, barrier) is modeled per surface type.
- Also works on Android (Chrome, or as an installable APK wrapped with Capacitor). Steer by tilting the device; use touch pedals or front/back tilt for throttle/brake.
- Course data generation (Python) and the simulator (TypeScript/Three.js) are connected through a loosely-coupled intermediate format (JSON), designed to allow porting to a different engine later.

## Screenshots

| Monaco (chase camera) | Monaco (cockpit camera) | Suzuka (chase camera) |
|---|---|---|
| ![Monaco chase camera](docs/screenshots/monaco-chase.jpg) | ![Monaco cockpit camera](docs/screenshots/monaco-cockpit.jpg) | ![Suzuka chase camera](docs/screenshots/suzuka-chase.jpg) |

| Monaco — hairpin | Suzuka — chicane |
|---|---|
| ![Monaco hairpin](docs/gifs/monaco-hairpin.gif) | ![Suzuka chicane](docs/gifs/suzuka-chicane.gif) |

## Layout

```
gradient-circuit/
├── tools/   # Course data generation (Python + FastF1)
└── web/     # The driving simulator (Vite + TypeScript + Three.js)
```

## Setup

### Course data generation (`tools/`)

```bash
cd tools
uv sync
```

Requires Python 3.12+ and [uv](https://docs.astral.sh/uv/).

### Simulator (`web/`)

```bash
cd web
npm install
npm run dev
```

Requires Node.js 18+ (22+ to [build the Android app](#android-webandroid)). After `npm run dev`, open the printed URL (default `http://localhost:5173/`) in your browser.

## How to play

In the default Auto mode, just hold the throttle: steering and braking are handled for you. The car doesn't move until you press it.

| Key | Action |
|---|---|
| `↑` / `W` | Throttle |
| `↓` / `S` | Brake |
| `←` / `A`, `→` / `D` | Steer left, right |
| `M` | Next drive mode |
| `C` | Switch between the chase camera (from behind) and the cockpit camera (driver's-eye view) |
| `R` | Reset onto the track with speed 0; lap count and distance are kept |

The panel at the bottom left also has the camera, drive mode, course, graphics quality, speed effects and mute. On a phone, see [Android](#android-webandroid).

### Drive modes

| Mode | Behavior |
|---|---|
| Auto (default) | Steering and braking are automatic; the throttle alone is enough to complete laps |
| Assist 25% / 50% / 75% | You control steering and braking yourself, with assistance blended in at the chosen strength (steering nudged back toward the line, braking topped up where you're short) |
| Manual | You control steering and braking entirely yourself |

In Manual the car never brakes for you. If you enter a corner too fast, it pushes wide (understeer), so brake early enough to hold your line. Steering ramps up smoothly while held and self-centers when released.

### Courses

Use the "course" dropdown, or append `?course=<id>` to the URL, e.g. `http://localhost:5173/?course=suzuka`.

| Course | `id` |
|---|---|
| Monaco (default) | `monaco` |
| Suzuka | `suzuka` |

### Graphics quality

The "graphics" dropdown can be changed while driving, and the choice is remembered.

| Graphics | Shadows | Bloom and motion blur | Tire smoke | Trees |
|---|---|---|---|---|
| Low (default on touch devices) | Contact shadow under the car only | No | Sparse | 50% |
| Medium | Sun shadows up to 120 m | No | Medium | 80% |
| High (default on desktop) | Finer sun shadows up to 260 m | Yes | Dense | 100% |

As you go faster the view widens and the camera shakes slightly (more on curbs, grass and gravel), and on High graphics the scenery streaks past. Turn this off with the "speed effects" button if it makes you feel sick; the choice is remembered.

## What is simulated

### Going off the track

The current surface is shown in the desktop HUD. Curbs cost some grip and tilt the car, grass costs you most of your grip, and gravel slows you down harder still, but you can steer back onto the track from either. You can't cross the barrier, but you can keep driving alongside it.

- **Monaco** (a street circuit) mostly has a barrier immediately outside the track. A handful of corners have a curb before it: Sainte Devote, Mirabeau Haute (inside only), the Fairmont/Grand Hotel hairpin, Mirabeau Bas, Portier, the Nouvelle Chicane (right side only), the Swimming Pool (both sides of the first esses, and the inside of each turn of the second), and Anthony Noghes. They are modeled on photos of the real ones: flat painted bands, raised curbs along the foot of the guardrail, and sausage curbs (red at the chicane, yellow at the Swimming Pool), which cost more grip and tilt the car further. Positions are estimated from the photos and the course's curvature, not surveyed. The barrier swings back around each curb, so using the curb's whole width doesn't put you into it.
- **Suzuka** (a purpose-built circuit) has 6.6 m between the road and the barrier. Its curbs are where the real ones are, read off an aerial photograph: single red-and-white ones, mostly on the inside of corners, and double ones at corner exits, whose outer row of green-and-white teeth is rougher. Around them lie green painted strips, asphalt run-off and gravel, updated for the changes made in February 2025; the rest is grass. Paint and asphalt are drivable.

### Speed, grip and gears

- **Grip** in corners rises with speed (`min(a0 + k*v^2, a_cap)`). The coefficients come from a [fit against real telemetry](#real-telemetry-fit-for-the-vehicle-grip-model).
- **Auto's target speed** is the lesser of that grip limit and the speed profile of the race's fastest clean lap, stored in `course/*.json`. The `?debug=1` overlay shows both speeds (reference/target).
- **Gear (1st–8th) and engine RPM** follow from your speed; there's no manual shifting. The mapping and the shift points were [measured from real telemetry](#real-telemetry-fit-for-gearrpm). A tachometer and speedometer are at the bottom right in the chase view; in the cockpit view, the steering wheel shows them instead.

### Car

The car is an original open-wheeler, generated in code and not modeled after any real team; the names on it are made up. The front wheels turn with your steering, and all four roll with your speed. Under braking the rear light comes on and the brake discs glow. At speed the lettering on the tires blurs. In the cockpit view the driver's hands turn the steering wheel, whose display shows gear, speed and RPM, with shift lights above it, and the mirrors show the road behind. In the chase view the body leans toward the outside of a turn, and the whole car lifts on whichever side rides a curb.

### Sound

All sound is generated with the Web Audio API; there are no audio files. It starts on your first key press or touch (a browser autoplay restriction), stops while the app is in the background, and resumes when you come back.

- **Engine**: built from the uneven firing order of a 90° V6, pitched at the real firing frequency for the current RPM. It gets muffled with pops when you lift off, cuts briefly on upshifts, blips on downshifts, and echoes in Monaco's tunnel. In Auto and Assist it follows the throttle and brake actually applied to the car, not just your keys.
- **Everything else**: wind, brakes, tire scrub beyond the grip limit (rising in pitch with speed), and contact with curbs, grass, gravel and the barrier.

### Scenery

Everything around the track is generated in code (no external 3D assets), inspired by the real places rather than reconstructing them. Every sponsor on the signboards is made up.

- **Monaco** climbs from a harbor full of yachts through streets of shuttered townhouses and balconied apartment blocks, with the rest of the town stacked up the hillside behind. There are stone retaining walls, a lit tunnel under a hotel (where the exposure adapts as you enter and leave), a casino, an old town on its rock, palms and umbrella pines, and guardrails and catch fences all the way around.
- **Suzuka** lies in rolling, wooded countryside with cherry trees in bloom. It has guardrails, tire barriers and catch fences, packed grandstands, a pit building, braking markers, marshal posts, a Ferris wheel, and a proper bridge where the figure-eight crosses itself.

### Road surface

The road is computed per pixel: asphalt grain, paving joints, repairs (plus tar-filled cracks and manhole covers in Monaco), painted edge lines, and a start/finish line with grid slots (standard F1 spacing, not a copy of the real markings). A rubbered line follows the real racing line and is darkest where the reference lap brakes, corners and accelerates hardest; old tire marks lie in the braking zones and slow-corner exits.

Braking, cornering or launching beyond the available grip makes your own tires smoke and leaves marks. Grass kicks up dust and bits of turf, and gravel throws up stones. This is visual only and doesn't affect handling. Auto brakes within the grip limit, so to see a lock-up, brake hard down to low speed in Manual or Assist.

## Development

- `npm run build` outputs a production build to `web/dist/`.
- `npm run lint` runs ESLint (it will flag any `import` of `three` from under `sim/`).
- `?debug=1` shows a debug overlay; adding `&s=<meters>` starts the drive at that distance along the course.

## Android (`web/android/`)

Opening the app in a browser on a touch-primary device (e.g. a smartphone) switches from the keyboard UI to a touch-oriented layout, locked to landscape orientation.

- **Steering**: tilt the device left/right
- **Throttle/brake**: touch pedals at the bottom left (brake) and bottom right (throttle), or select "Tilt" in the settings panel's "throttle/brake" dropdown to use front/back tilt instead (tilt forward = throttle, tilt back = brake)
- **Settings panel**: opened/closed with the "☰" button at the top right (driving pauses while it's open). It bundles drive mode switching (Manual/Assist 25/50/75%/Auto), tilt calibration, a reset button (equivalent to the `R` key), camera/course selection, graphics quality, speed effects on/off, mute, and vibration on/off
- **Vibration**: the device vibrates (Web Vibration API, `web/src/haptics/vibration.ts`) when you ride a curb, drive on grass or gravel, hit the barrier, brake (not at low speed), or exceed the grip limit in a corner (the same moment the cornering-scrub sound starts). Only the strongest applies at a time (barrier > curb > grass/gravel > grip limit > brake), and each is a different pulse pattern since the vibration strength itself can't be controlled. It stops while the settings panel is open or the app is in the background. The pulse patterns are tuning constants, not yet confirmed on a real device.
- **HUD**: the top-left display is reduced to just speed / lap / mode. Throttle/brake/steer %, elevation, surface type, etc. are shown on desktop only

> The left/right and front/back tilt mapping (which way you tilt vs. which way it responds) has been verified on a real device (`ROLL_SIGN=-1`/`PITCH_SIGN=+1`). If it feels reversed on a different device, flip these constants in `web/src/sim/tiltInput.ts`.

A prebuilt APK is available from the **[Releases page](https://github.com/patakuti/gradient-circuit/releases)** — download and install it directly rather than building your own. The steps below are only needed if you want to build it yourself.

To package it as an installable app (APK), [Capacitor](https://capacitorjs.com/) wraps the existing web build. This requires Node.js 22+, JDK 21, and the Android SDK (build-tools, platform-tools) with `ANDROID_HOME` set.

```bash
cd web
npm run build
npx cap sync android
cd android
./gradlew assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

`web/android/` is the native project generated by Capacitor. Build output, signing keys (`*.keystore`/`*.jks`), and `local.properties` are not tracked in git. Only debug builds are supported; store-signed release builds are out of scope.

## Distribution

There's no Play Store release — distribution relies only on standard GitHub features (Actions/Pages/Releases).

- **Desktop/browser**: pushing to `main` triggers GitHub Actions (`.github/workflows/pages.yml`), which builds and deploys automatically to **[GitHub Pages](https://patakuti.github.io/gradient-circuit/)**. Publishing requires a one-time repository setting: **Settings → Pages → Source → "GitHub Actions"**. Note that GitHub Pages for a *private* repository needs a paid plan (GitHub Pro/Team/Enterprise) — on the Free plan, the repository needs to be public for Pages to serve it.
- **Android (APK)**: pushing a tag matching `v*` triggers GitHub Actions (`.github/workflows/android-apk.yml`), which builds a debug APK and attaches it to that tag's **[GitHub Release](https://github.com/patakuti/gradient-circuit/releases)**. Since it isn't distributed through a store, installing it requires allowing "install from unknown sources" on the device. A manual run (`workflow_dispatch`) instead saves the APK as a workflow artifact (`app-debug-apk`) without creating a Release.
  - **Updating**: from the first version after v0.2.0, every APK built by this workflow is signed with the same key, so a newer one installs over the older one. To update from v0.2.0 or earlier, or from an APK you built yourself, uninstall the app first (its settings are lost).
  - **Signing key**: the workflow needs the repository secrets `ANDROID_KEYSTORE_BASE64` (a base64-encoded PKCS12 keystore whose key alias is `gradient-circuit`) and `ANDROID_KEYSTORE_PASSWORD`. A fork needs its own key, and its certificate's SHA-256 in the workflow's `EXPECTED_SHA256`. Local builds don't need any of this: they use your own debug key.

## Regenerating course data

The bundled `web/public/course/monaco.json` / `web/public/course/suzuka.json` were generated from each race's FastF1 data. To regenerate them:

```bash
cd tools
uv run gradient-circuit generate --circuit monaco --out ../web/public/course/monaco.json
uv run gradient-circuit generate --circuit suzuka --sg-window-narrow 9 --out ../web/public/course/suzuka.json
```

- `--circuit` (default `monaco`) selects the course. Per-course settings (the FastF1 event name, acceptance-criteria targets, track-width range) live in `tools/src/gradient_circuit/circuits.py`.
- Suzuka requires `--sg-window-narrow 9` (works around the chicanes being smoothed into too-wide a curve; don't apply it to Monaco — it breaks the closure seam near the reference line's own start/end).
- The session is auto-selected by default (the most recent race with available position data, searching backward from the current year). You can specify one explicitly, e.g. `--year 2026`.
- The first run takes a few minutes since FastF1 fetches data from its API. Fetched data is cached under `tools/.fastf1cache/` (not tracked in git).
- The road's edges are not in the telemetry: it only shows where cars drove. They come from outlines measured on public aerial photographs (`tools/src/gradient_circuit/road_edges/`), which `generate` lays the racing line over, so the line runs wide, cuts to the apex and runs wide again as it does on the real road. Where Monaco's photographs don't show the race layout (the tunnel, plazas, traffic islands removed for the race), the edges are estimates; the file lists those stretches. To update only the widths of an existing course file, without reprocessing telemetry: `uv run gradient-circuit road-edges --circuit suzuka`.
- After generation, the course data is automatically checked against acceptance criteria (total length, elevation range, overall width, loop-closure error, curvature continuity, no missing values, consistent sample-array lengths, reference-speed reachability), and the results are printed to the console. Target values differ per course (Monaco: length 3337 m ±3%, elevation range 40 m ±15%, width 7.5–12.5 m; Suzuka: length 5807 m ±3%, elevation range 40 m ±15%, width 8–17 m) — see `circuits.py` for specifics.
- During generation, the fastest clean lap's speed from real telemetry for that session is extracted and stored as a `reference` block in `course/<id>.json` (used for the Auto mode target speed above). If too many segments are unreachable given the grip limit (more than 20% by default), it automatically falls back to a slower clean lap.

### Tests

```bash
cd tools
uv run pytest
```

These are unit tests for geometry calculations (curvature sign, arc-length resampling, reading the road's edges off measured outlines, acceptance-criteria checks, grip-model fitting, reference speed profiles, gear/RPM fitting) that don't require network access to FastF1.

## Real-telemetry fit for the vehicle grip model

The cornering grip limit used by the simulator's vehicle model (`web/src/sim/vehicleParams.ts`) isn't a hand-picked constant — it's fit from real telemetry. It's speed-dependent (`a = min(a0 + k * v^2, a_cap)`, representing increasing downforce with a tire-load-sensitivity cap), and measured via a separate subcommand from course data generation.

```bash
cd tools
uv run gradient-circuit fit-grip
```

- Projects every clean lap's real speed onto the target course's `course/<id>.json` (must already be generated), then fits a least-squares curve to the p95 envelope per speed bin.
- Targets every course in `circuits.py` by default; narrow it with `--circuit`.
- The resulting `mechLateralAccel` / `aeroLateralCoeff` / `maxLateralAccelCap` values are applied to `web/src/sim/vehicleParams.ts`.

## Real-telemetry fit for gear/RPM

The simulator's gear and engine RPM (display/sound only, `DEFAULT_SHIFT_PARAMS` in `web/src/sim/vehicleParams.ts`) are likewise fit from real telemetry (FastF1's `nGear`/`RPM` channels) rather than guessed. As with the grip model, this is measured via a separate subcommand from course data generation.

```bash
cd tools
uv run gradient-circuit fit-shift
```

- Pools `nGear`/`RPM`/`Speed` across every clean lap, fits a linear RPM-vs-speed relationship per gear, and computes shift-up/down speeds per gear boundary (the measured median). Course position isn't a factor here, since gear/RPM are vehicle characteristics independent of course position `s`.
- Targets every course in `circuits.py` by default; narrow it with `--circuit`.
- The resulting `gearCount` / `idleRpm` / `redlineRpm` / `shiftUpSpeeds` / `shiftDownSpeeds` / `gearRpmCoeffs` values are applied to `web/src/sim/vehicleParams.ts`.

## Porting to another engine

`web/public/course/*.json` (both Monaco and Suzuka) is an engine-agnostic intermediate format (`gradient-circuit/course@2`) that contains nothing Three.js-specific. Coordinates are right-handed with Z up (conversion to Three.js's Y-up is handled by `web/src/course/loader.ts`). Any engine — Unity, for example — can load this JSON directly and use the same course data.

| Needs reimplementing | Reusable as-is |
|---|---|
| `web/src/render/*` (Three.js-specific rendering) | `web/public/course/*.json` (the data itself) |
| `web/src/ui/*` (DOM-specific HUD/controls) | The algorithms in `web/src/sim/track.ts` / `sim/vehicle.ts` (pure math, no `three` dependency — enforced mechanically by ESLint) |
| `web/src/camera/*Rig` (camera-API-specific) | The interface definitions in `web/src/camera/types.ts` |

## About this project

This tool was designed and implemented entirely by Claude. The human provided the idea. However, this isn't a one-shot output; the human shaped it through hands-on testing and iterative, detail-oriented feedback.

## License

[MIT](LICENSE)

The road edges in `tools/src/gradient_circuit/road_edges/` and `web/public/course/`, and Suzuka's curbs and run-off areas in `web/src/course/curbs.ts`, were measured on aerial photographs. The photographs themselves are not included.

- Suzuka: [Geospatial Information Authority of Japan (GSI)](https://maps.gsi.go.jp/development/ichiran.html) website
- Monaco: IGN France, BD ORTHO, [Licence Ouverte 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/)
