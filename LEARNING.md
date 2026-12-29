# Learning with APEX

## The idea in one paragraph

Two cars drive the same lap. If we know, for every point on the track, how long each car took to get there, then subtracting those two times tells us who was ahead at that point and how the gap grew or shrank. APEX builds exactly that: it turns each lap's timestamped samples into "time at distance d", puts both laps on the same distance ruler, and subtracts.

## Walk through the real files

1. `tools/fetch_openf1.py` — downloads one qualifying session's laps, `car_data` and `location` for two drivers, caches the raw JSON in `data/raw/`, and writes `app/data/session_<key>.js` (one file per session; it registers itself in `window.APEX_SESSIONS[key]`). Every sample's time is stored as seconds since that lap's official start (`date_start`).
2. `app/js/engine.js` — all the maths. Read it top to bottom: `cleanCar` → `validateLap` → `processLap` → `compare` → `detectCorners`/`analyzeSegment` → `insights` → `toCSV`.
3. `app/js/app.js` — draws the map and charts and reacts to the mouse. It never changes numbers; it only asks the engine.
4. `tests/engine.test.js` — each test is a small claim about the maths you can read as documentation.

## Units

OpenF1 speed is in km/h. Distance needs m/s: v[m/s] = v[km/h] × 1000 / 3600 = v / 3.6.
Example: 324 km/h ÷ 3.6 = 90 m/s. In one car_data interval of 0.27 s the car covers 90 × 0.27 = 24.3 m.

Position `x, y` units are not documented by the source. APEX measured them: the pole lap's position path is 57 572 units and its speed-integrated length is 5 755.1 m → 10.004 units per metre, i.e. about 0.1 m per unit.

## Sampling

`car_data` arrives about every 0.27 s (≈ 3.7 Hz). At 340 km/h (94.4 m/s) that is ~25 m between samples. Anything shorter than that — the exact metre the brake goes on — is not observed; APEX can only say "between these two samples". `location` uses different timestamps (≈ 4 Hz), so the two streams never line up exactly.

## Interpolation

Linear interpolation between (x0, y0) and (x1, y1): y = y0 + (y1 − y0)·(x − x0)/(x1 − x0).
Example: car_data says 280 km/h at t = 10.00 s and 300 km/h at t = 10.27 s. At t = 10.10 s: 280 + 20 × 0.10/0.27 = 287.4 km/h.
Synchronization uses the same formula: position is interpolated onto car_data times (`processLap`). Gear, brake and DRS are steps, so APEX holds the previous value instead (`hold`).

## Numerical integration (trapezoid rule)

Distance between two samples = average speed × time step:
Δs = ½(v_i + v_{i−1}) × (t_i − t_{i−1}).
Example: 252 km/h (70 m/s) then 270 km/h (75 m/s), 0.27 s apart → ½(70 + 75) × 0.27 = 19.575 m.
Check from the tests: constant 180 km/h for 10 s → 50 m/s × 10 s = 500 m exactly (`tests/engine.test.js`).

## Time differences (the delta)

After both laps are on a 5 m grid, Δ(d) = t_A(d) − t_B(d).
Example: at 2 000 m, t_A = 27.412 s and t_B = 27.380 s → Δ = +0.032 s: B got there 0.032 s sooner. If at 2 500 m Δ = +0.010 s, then between 2 000 and 2 500 m A gained 0.022 s back. The time gained in a section is Δ(end) − Δ(start), which is why the section ranking sums to the lap delta.

## Coordinate transforms (map)

To draw world (x, y) on a w × h canvas: rotate by θ, scale by one factor k (keeps the shape), offset to centre, flip y (screen y grows downward).
x' = x cosθ − y sinθ, y' = x sinθ + y cosθ;
k = min((w − 2p)/(maxX' − minX'), (h − 2p)/(maxY' − minY'));
screen = (ox + (x' − minX')·k, h − (oy + (y' − minY')·k)).
Example: θ = 0, track spans x ∈ [−2000, 6000] (8 000 units) and y ∈ [−3000, 1000] (4 000 units), canvas 800 × 500, p = 20: k = min(760/8000, 460/4000) = min(0.095, 0.115) = 0.095. Width used = 760 px, height used = 380 px, so oy = (500 − 380)/2 = 60. The point (2000, −1000) → x = 20 + 4000 × 0.095 = 400, y = 500 − (60 + 2000 × 0.095) = 250 — the centre.

## Sectors and the theoretical best

OpenF1 gives each lap's three official sector durations s₁, s₂, s₃. For one driver with laps j = 1…n:

theoretical best = min_j s₁ʲ + min_j s₂ʲ + min_j s₃ʲ, which is always ≤ the fastest lap (each term is ≤ that lap's own sector).

Example (the unit test): laps (26.0, 27.0, 27.0) = 80.0, (25.8, 27.3, 27.1) = 80.2, (26.2, 27.4, 26.9) = 80.5. Best sectors 25.8 + 27.0 + 26.9 = 79.7 s, i.e. 0.3 s under the best real lap. Norris's three cached Monza laps give 79.227 s vs his 79.327 s pole lap (−0.100 s). It is *theoretical*: nobody drove it, and with only three cached laps a better value may exist in the full session.

Sector comparison is just per-sector differences Δₖ = s_Aₖ − s_Bₖ; their sum equals the difference of the sector sums (Monza default: +0.085, −0.064, −0.130 → −0.109 s, the lap delta).

To draw a sector boundary on the map we need a distance, not a time: d = distance on lap A at elapsed time s₁ (and s₁ + s₂), read from the aligned t_A(d) curve by inverse interpolation. With ~4 Hz samples this is approximate.

## Curvature and chicanes

Heading θ(s) = atan2(Δy, Δx) of the position trace, computed with a centred difference over ±10 m and *unwrapped* (add ±2π so it never jumps by more than π). Curvature κ = dθ/ds in rad per metre; κ > 0 is a left turn (counter-clockwise, y up), κ < 0 a right turn. A circle of radius R has κ = 1/R (test: R = 200 m → 0.005 rad/m). Monza's tightest point gives |κ| ≈ 0.05 rad/m, i.e. R ≈ 20 m.

A chicane is two short turns in opposite directions. The speed trace often shows only one minimum, so APEX looks at κ around each detected corner: if within ±80 m there is a run of κ > 0 and a run of κ < 0 whose integrals ∫κ ds (total heading change) are each ≥ 0.35 rad (≈ 20°), the corner is split where the first run ends. When the speed trace does show two minima 40–150 m apart, the weaker one is kept only if the heading change across it (θ(apex + 30 m) − θ(apex − 30 m)) has the opposite sign to the stronger one.

## Exercises

1. **Change the grid.** Compare the lap with `step: 1` and `step: 20` in Node. Does the final delta change? Does the maximum speed difference?
2. **Unit check.** Write a test: 90 m/s constant for 4 s gives 360 m.
3. **Corner sensitivity.** Run `detectCorners` with `minProminence` 10, 20, 40. How many corners each time? Which ones disappear first?
4. **Section ranking proof.** Show in a test that the sum of `lapSegments(...).timeDelta` equals `delta[last] − delta[0]` for synthetic laps.
5. **Remove normalization.** Write a variant of `compare` that does not scale lengths. What happens to the final delta at the end of the grid?

### Hints
1. `node -e` with `require('./app/js/engine.js')` and `global.window={}; require('./app/data/session_9586.js'); const D = window.APEX_SESSIONS[9586]`.
2. Build `car` rows `[t, 324, 100, 0, 8, 11000, 0]` (324 km/h = 90 m/s) and a `loc` with any non-zero values.
3. Loop over thresholds and print `.length` and `.map(c => c.dApex)`.
4. Each segment's time is `t[i1] − t[i0]` for both laps.
5. The two laps' distance arrays end at different values; one lap runs out of grid first.

### Solutions
1. The final delta does not change (−0.1090 s at 1, 5 and 20 m on the bundled pole-lap comparison; it is anchored at both ends). The maximum speed difference changes slightly (21.53 km/h at 1 m vs 21.38 km/h at 5 and 20 m), because a coarser grid can skip interpolated peaks.
2. `assert.ok(Math.abs(E.processLap({lap_duration:4, car, loc}).length - 360) < 1e-9)`.
3. On the bundled Monza laps the count is 9 at 10, 20 and 40 km/h (6 with `splitByCurvature: false`): every speed minimum found there is a large drop, and the extra 3 come from splitting the two chicanes and Ascari by curvature, which does not depend on the speed threshold. On a track with shallow dips, or with `syntheticLap({corners:[[600,280,100],…]})`, shallow dips disappear first as the threshold rises.
4. Segments are contiguous, so Σ(Δt_A − Δt_B) telescopes to (t_A(L) − t_B(L)) − (t_A(0) − t_B(0)) = Δ(L) − Δ(0).
5. The end of the delta no longer matches the lap-time difference. On the bundled laps (A integrates to 5755.1 m, B to 5756.8 m) the last 5 m grid point gives −0.090 s instead of −0.109 s: the 1.7 m length mismatch is worth about 1.7 / 85 m/s ≈ 0.02 s at the finish-line speed.

## Interview questions (with answers from this implementation)

1. **Why align by distance instead of time?** Engineers ask "where on track" — at the same time the cars are at different places, so comparing values by time mixes corners.
2. **How do you combine streams sampled at different times?** Pick one time base (car_data timestamps plus lap boundaries) and linearly interpolate the other stream (position) onto it.
3. **Why the trapezoid rule?** It assumes speed changes linearly between samples, which halves the error of a left-endpoint sum for accelerating/braking cars at no extra cost.
4. **How do you validate integrated distance?** Compare with the path length from positions; on the pole lap they agree within 0.04 % if position units are 0.1 m.
5. **What does a negative delta mean?** A reached that distance sooner; on the delta chart the line is below zero.
6. **Why does the final delta equal the lap-time difference exactly?** Both traces are anchored at 0 and the official lap_duration and scaled to a common length, so the last grid point is the finish line for both. The residual is shown to prove it.
7. **What is lost by normalizing lap length?** Real differences in line length; they are spread uniformly across the lap.
8. **How are corners found?** Local minima of smoothed mean speed whose prominence (drop below the lower neighbouring peak) is ≥ 20 km/h, kept ≥ 150 m apart.
9. **Why is the brake point uncertain?** Brake is a flag sampled at ~3.7 Hz; at 300 km/h the true onset lies anywhere within ~22 m before the first "on" sample.
10. **How do you keep the UI fast?** Analysis runs once per lap change; charts draw a decimated index set (one point per pixel); redraws are coalesced in one rAF; the playback loop only runs while playing.
