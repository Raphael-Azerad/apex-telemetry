# APEX Telemetry

Compare two laps corner by corner with synchronized speed, braking and time-delta traces.

![APEX Telemetry in action](screenshots/demo.gif)

[**Try the live demo →**](https://raphael-azerad.github.io/apex-telemetry/app/) · [MIT license](LICENSE)

**Run locally** · [Download ZIP](https://github.com/Raphael-Azerad/apex-telemetry/archive/refs/heads/main.zip), extract it and open `app/index.html` in a browser. No account or server required.

**Try this** · Start playback, then press **]** to jump to the next corner. Switch between elapsed time and distance to see why the gap changes.

**Data:** The offline demo uses synthetic laps. [Fetch real qualifying data locally](#local-data-only).

[Still image](screenshots/hero.png) · [Architecture](ARCHITECTURE.md) · [Learn by building](LEARNING.md) · [First contributions](GOOD-FIRST-ISSUES.md) · [Changelog](CHANGELOG.md)

---

Optional OpenF1 sessions (three 2024 qualifying sessions from the OpenF1 public API, three fastest valid laps per driver; switch with the session selector in the header):

| Session | session_key | meeting_key | Driver A | Driver B |
|---|---|---|---|---|
| 2024 Italian GP (Monza), Qualifying | 9586 | 1244 | Lando Norris #4 (McLaren) — laps 11/8/5 | Oscar Piastri #81 (McLaren) — laps 15/18/9 |
| 2024 Bahrain GP (Sakhir), Qualifying | 9468 | 1229 | Max Verstappen #1 (Red Bull Racing) — laps 16/8/13 | Charles Leclerc #16 (Ferrari) — laps 12/18/15 |
| 2024 British GP (Silverstone), Qualifying | 9554 | 1240 | George Russell #63 (Mercedes) — laps 25/22/19 | Lando Norris #4 (McLaren) — laps 19/15/11 |

"Fastest valid laps" are the fastest of the whole session (any of Q1/Q2/Q3). If no data file is present, the app starts with **clearly labelled synthetic demo data** instead.

## Quick start

- macOS: double-click **`Start APEX.command`** (it runs `open app/index.html`).
- Any OS: open `app/index.html` in a modern browser. No server, no install, no network needed.

After fetching session 9586, the app opens on Monza, Norris lap 11 (pole lap, 1:19.327) vs Piastri lap 15 (1:19.436), with the section that has the largest time difference already selected. A dismissible three-step "how to read this" strip sits above the workspace; press **?** for keyboard shortcuts.

## New in 0.2.0

- **Three optional real sessions** (Monza, Sakhir, Silverstone), each in its own `app/data/session_<key>.js`; the header session selector switches between them. Driver colours are APEX's own amber (A) / cyan (B) for every session, not team branding.
- **Chicane splitting** in corner detection, using the heading change of the position trace (see Algorithms §7). Split parts are labelled "(chicane part, estimate)".
- **Official sectors**: S1/S2/S3 table (A, B, Δ) from OpenF1 `duration_sector_1/2/3`, approximate sector boundaries on the map (click S1–S3 to select that stretch), and a **theoretical best** per driver = sum of that driver's best sectors over the cached laps (labelled theoretical; it is not a lap anyone drove).
- **Map A/B toggle** for Speed and Throttle modes (buttons or keys A/B). Cursor ring and both car dots now all sit on the drawn line (fixes the 0.1.0 time-mode mismatch).
- **First-15-seconds**: auto-selected largest-difference section, how-to strip (dismissal remembered when the browser allows localStorage), keyboard shortcuts: Space play/pause, ←/→ step, [ ] previous/next corner, 1–5 map modes, A/B map lap, ? help, Esc close.

## Features that work

- Session selector, driver/lap selectors (A and B, swap button), REAL DATA / SYNTHETIC badge, session metadata.
- Circuit canvas: fit-to-view with automatic rotation (aspect preserved), start/finish line, racing-direction arrow, distance ticks every 500 m, detected-corner labels, both car dots, cursor ring, highlighted selected section.
- Map modes: **Driver advantage** (50 m mini-segments coloured by who gained), **Speed**, **Braking** (A inside / B outside), **Throttle**, **Comparison** (offset A/B traces, width ∝ speed). Text legend for each mode.
- Lap time cards, lap delta, final aligned delta and its residual, integrated lap lengths.
- Six synchronized charts vs distance: speed, cumulative delta, throttle, brake, gear, RPM. Hover (or ←/→ on a focused chart) moves a shared cursor; headers show A, B and A−B with units; the cursor moves the map. Drag selects a distance range. Each chart can be hidden.
- Corner analysis: candidate corners from speed minima with prominence ≥ 20 km/h, labelled “Detected corner Cn (estimate)”. Section table: entry/min/exit speed, braking start, brake release, throttle ≥ 95 %, section time, time gained/lost, max speed difference, length. Ranking of whole-lap sections by time gained/lost (sums to the lap delta).
- Observations generated deterministically from the measured numbers, with cautious wording.
- Playback: play/pause, restart, step, previous/next corner, 0.25/0.5/1/2×. **Time mode** (both cars at the same elapsed time — positions differ, gap in metres shown) and **Distance mode** (same position — compare values). Stops at lap end; rAF loop stops when paused.
- Export: aligned-grid **CSV**, **JSON** comparison report, **PNG** of the circuit map (Blob downloads).

## Data provenance

- Source: OpenF1 public API, `https://api.openf1.org/v1/` (docs: https://openf1.org/docs/). Endpoints used: `sessions`, `meetings`, `drivers`, `laps`, `car_data`, `location`.
- Session keys 9586, 9468, 9554 (meeting keys 1244, 1229, 1240), all retrieved 2026-12-29; each file's `meta` stores source URL, retrieval date, session and meeting keys.
- Laps chosen by `tools/fetch_openf1.py`: fastest laps with a non-null `lap_duration`, all three sector times present, and `is_pit_out_lap` false.
- Raw responses are cached unchanged in `data/raw/`; per-lap normalized samples are in `data/normalized/*.csv` (time relative to the lap's `date_start`).
- Rebuild: `python3 tools/fetch_openf1.py` (stdlib only; uses the cache if present — delete `data/raw/` to refetch). Options: `--session`, `--drivers 4,81`, `--laps 3`. Bundled commands: `--session 9586 --drivers 4,81`, `--session 9468 --drivers 1,16`, `--session 9554 --drivers 63,4`. To bundle another session, add a `<script src="data/session_<key>.js">` tag to `app/index.html`.

### Local data only

The public download includes a synthetic lap pair. To run all seven additional data checks, fetch these optional sessions locally, then rerun the tests.

```sh
python3 tools/fetch_openf1.py --session 9586 --drivers 4,81
python3 tools/fetch_openf1.py --session 9468 --drivers 1,16
python3 tools/fetch_openf1.py --session 9554 --drivers 63,4
```

Review the [OpenF1 terms](https://openf1.org/) before reusing data. The fetcher overwrites the three small session placeholders. Keep those changes and the downloaded cache local.


## Architecture (short)

```
tools/fetch_openf1.py  → data/raw/*.json, data/normalized/*.csv + laps_<key>.json, app/data/session_<key>.js
app/js/engine.js       pure functions (UMD): cleaning, sync, integration, alignment, corners, insights, CSV, playback
app/js/app.js          DOM + canvas UI, uses window.Apex
app/index.html, app/css/apex.css
tests/                 node --test (engine + UI smoke) and python unittest (fetch helpers)
```
See ARCHITECTURE.md.

## Algorithms

1. **Clean**: sort by time, drop duplicate timestamps, drop rows with missing/out-of-range values (speed 0–420 km/h, throttle 0–104, gear 0–8, …) and `(0,0)` placeholder positions. Laps with < 10 samples, a > 5 s gap, or samples not covering the lap window are rejected.
2. **Synchronize**: the time base is the car_data timestamps inside (0, T) plus exact boundaries 0 and T (T = official lap_duration). Position (x, y) is linearly interpolated onto that time base; continuous channels are interpolated, discrete channels (gear, brake, DRS) use previous-sample hold.
3. **Distance**: trapezoidal integration of speed (km/h ÷ 3.6 → m/s) over time. Compared with the position-derived path length: on the reference pole lap these agree to within 0.04 % assuming position units of 0.1 m (ratio measured 10.004 units/m).
4. **Normalize**: both laps are scaled to the mean of their integrated lengths (e.g. 5755.1 m and 5756.8 m → 5756.0 m; scale factors differ from 1 by < 0.02 %). This forces both laps to start and finish at the same points; the cost is that small per-lap integration errors are spread uniformly over the lap.
5. **Align**: a 5 m common distance grid; every channel is interpolated onto it.
6. **Delta**: Δ(d) = t_A(d) − t_B(d). Negative ⇒ A reached that point sooner. Because both traces are anchored to the official start and end times, the final Δ equals the lap-time difference by construction; the UI shows the residual (≈ 1e-14 s, test tolerance 1 ms).
7. **Corners**: local minima of the 30 m-smoothed mean speed with prominence ≥ 20 km/h and ≥ 150 m apart. Section from the preceding speed maximum to the following one (max 400 m after the apex). **Chicanes (0.2.0)**: (a) a weaker minimum (prominence ≥ 8 km/h) 40–150 m from a stronger one is kept if the path turns the opposite way around it (heading change over ±30 m, each ≥ 0.15 rad); (b) a single-minimum corner is split in two when, within ±80 m of its apex, the curvature κ = dθ/ds has a left lobe and a right lobe each turning ≥ 0.35 rad; the split is at the end of the first lobe and each part's apex is its curvature peak. On the bundled laps this splits e.g. Monza's first chicane at ≈ 900 m (right) / 930 m (left).
8. **Sectors**: official sector durations from OpenF1. Boundaries on the map are where lap A's own clock reaches S1 and S1+S2 (so ±1 sample). Theoretical best = min S1 + min S2 + min S3 over the driver's cached laps; it can only be as good as the laps cached (3 per driver). Note that S1+S2+S3 can differ from `lap_duration` by a millisecond of rounding.

## Tests

```
npm test            # or:
node --test "tests/*.test.js"
python3 -m unittest discover -s tests -p "test_*.py"
```
23 Node tests + 2 Python tests, all passing as of 0.2.0.

## Limitations

- Sampling (~3.7 Hz) limits brake-point and minimum-speed accuracy to roughly ±20 m at high speed; short events can be missed.
- Linear interpolation between samples; no filtering or vehicle model.
- Corner detection is heuristic; IDs are not official turn numbers. Fast kinks without a 20 km/h dip are not detected; the curvature split can also split an S-shaped fast section (e.g. Monza's Ascari) — always an estimate.
- Sector boundaries on the map are approximate; the theoretical best only uses the 3 cached laps per driver.
- Distance normalization hides genuine differences in the line driven (a wider line is not detected as extra distance).
- The three supported sessions work offline after download; other sessions need the fetch script plus a script tag.
- The layout was checked in Chromium at 1440×900, 1280×800 and 390×844. It hasn't been tested in Safari or Firefox.

## Future work

- More drivers per session; generated session index instead of hand-written script tags.
- Uncertainty bands on delta from sample timing.
- Line-difference analysis using the two position traces before normalization.

## License

The original code is available under the [MIT license](LICENSE). Third-party data and assets are excluded and remain subject to their own terms.

The hosted demo uses synthetic laps. No cached OpenF1 telemetry is distributed. See [local data instructions](#local-data-only) for optional downloads and source terms.
