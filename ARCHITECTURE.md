# APEX architecture

## Data flow

```
OpenF1 API ──(tools/fetch_openf1.py, urllib, cached)──► data/raw/*.json
                                                     ├─► data/normalized/car_*.csv, location_*.csv, laps_<key>.json
                                                     └─► app/data/session_<key>.js  (window.APEX_SESSIONS[key])
app/index.html loads (classic scripts, works over file://):
  data/session_9586.js, session_9468.js, session_9554.js → js/engine.js (window.Apex) → js/app.js (UI)
```

`APEX_SESSIONS[key] = { synthetic, meta, drivers: [{ number, name, acronym, team, colour, laps: [{ lap_number, lap_duration, date_start, sectors, car: [[t,speed,throttle,brake,gear,rpm,drs]…], loc: [[t,x,y,z]…] }] }] }` with `t` in seconds relative to the lap's official `date_start` and `sectors` = OpenF1 `duration_sector_1/2/3`. The UI also still accepts a legacy single `window.APEX_DATA`. Sessions are sorted by date in the selector; Monza (9586) is the default. The fetch window is lap ± 1.5 s so that boundary values can be interpolated.

## Engine (`app/js/engine.js`)

Pure, DOM-free, UMD (`module.exports` in Node, `window.Apex` in the browser).

| Function | Purpose |
|---|---|
| `cleanCar`, `cleanLoc` | sort, dedupe timestamps, reject invalid rows |
| `validateLap` | reject null/negative duration, pit-out, too few samples, coverage, > 5 s gaps |
| `processLap` | clip to [0,T], interpolate position onto car time base, trapezoid distance, path length |
| `compare(A,B,{step})` | common length, 5 m grid, aligned channels, delta, residual |
| `pointAtDistance`, `distanceAtTime`, `valueAt`, `indexAtDistance` | cursor/playback mapping |
| `fitTransform`, `bestRotation` | map projection (uniform scale, y flipped, rotation) |
| `detectCorners`, `analyzeSegment`, `lapSegments`, `miniSegments` | section analysis; `detectCorners` splits chicanes (opposite-turn rule + curvature lobes) |
| `headings`, `curvature` | unwrapped heading and κ = dθ/ds of the XY path on the grid |
| `sectorCompare`, `theoreticalBest`, `sectorBoundaries` | official sector table, sum of best sectors, sector distances on lap A |
| `insights` | deterministic text from numbers |
| `toCSV`, `parseCSV` | export / round-trip test |
| `createPlayback`, `advance` | deterministic playback state machine |
| `downsampleIdx` | drawing-only decimation |
| `syntheticLap` | labelled synthetic laps for tests and fallback |

## UI (`app/js/app.js`)

A single state object `S` (session key, selected laps, comparison, cursor distance, range, map mode, playback). Any change calls `drawAll()`, which coalesces redraws into one `requestAnimationFrame`. Playback runs its own rAF loop only while playing. Charts and map are `<canvas>` sized for `devicePixelRatio`. Switching session swaps `DATA`, clears the processed-lap cache and recomputes. After every recompute `autoSelect()` selects the section with the largest |Δ| so the analysis panel is never empty. One `document` keydown handler implements the shortcuts (ignored in form controls, with modifiers, or when a focused chart already handled the arrow key). Map markers (cursor ring, both car dots) are all placed on the drawn reference line (lap A's path) at their own distance. Panels (times, sectors, corners, ranking, section table, insights) are HTML so they are readable by assistive tech.

## Decisions

- Analysis happens in the browser from cached samples so the user can change laps offline; the dataset is ~100 KB.
- Distance, not time, is the alignment axis, because "where on track" is the question engineers ask.
- Both laps are scaled to a common length (see README, Algorithms §4).
