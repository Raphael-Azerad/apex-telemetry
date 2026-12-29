# Changelog

## 0.2.0

- Data: two more OpenF1 2024 qualifying sessions — Bahrain/Sakhir (session_key 9468: VER #1 Red Bull Racing vs LEC #16 Ferrari) and Great Britain/Silverstone (session_key 9554: RUS #63 Mercedes vs NOR #4 McLaren), 3 fastest valid laps per driver, retrieved 2026-12-29 (~1.9 MB new raw + normalized + app data).
- Fetch script writes one `app/data/session_<key>.js` per session that registers in `window.APEX_SESSIONS`; `app/data/session.js` and `data/normalized/laps.json` replaced by per-session files.
- UI: working session selector; A/B colours are APEX's own for every session.
- Engine: chicane splitting in `detectCorners` (opposite-turn rule for nearby minima, curvature-lobe split for single minima); new `headings`, `curvature`, `sectorCompare`, `theoreticalBest`, `sectorBoundaries`.
- UI: official sector table, theoretical best per driver (labelled theoretical), sector boundaries on the map, Speed/Throttle map A/B toggle, cursor ring and car dots drawn on the same reference line, auto-selected largest-difference section on load, dismissible how-to strip, keyboard shortcuts with a help popover, header/focus polish.
- JSON report: `official_sectors_s` and `theoretical_best`; `generated_by` = APEX 0.2.0.
- Tests: 23 Node tests (19 engine + 4 fake-DOM UI) and 2 Python tests (dataset check now covers all three sessions and sector values).

## 0.1.0

- OpenF1 fetch script with raw cache and normalized CSV/JS output (2024 Monza qualifying, Norris vs Piastri, 3 laps each).
- Engine: cleaning, lap validation, position→car_data synchronization, trapezoid distance, common-length normalization, 5 m alignment, delta with residual, corner detection, section analysis and ranking, deterministic observations, CSV export, playback state machine.
- Workstation UI: selectors, data badge, circuit map with five modes, six synchronized charts with shared cursor and range brush, corner/section panels, playback (time and distance modes), CSV/JSON/PNG export.
- Tests: 13 Node tests (engine + fake-DOM UI smoke), 2 Python tests.
