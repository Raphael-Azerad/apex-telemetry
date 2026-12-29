# Good first issues

## 1. Show DRS on the charts
- **Problem:** DRS is aligned (`cmp.a.drs`) and exported but not drawn.
- **Why:** DRS explains part of straight-line speed differences in qualifying.
- **Files:** `app/js/app.js` (`CHARTS`, `drawChart`).
- **Expected:** a thin band under the speed chart where each driver's DRS value indicates open (OpenF1 uses 10/12/14 for open).
- **Acceptance:** band visible for both drivers; toggle works; header shows open/closed at the cursor.
- **Tests:** add an engine helper `drsOpen(value)` with a unit test for the OpenF1 codes.

## 2. Keyboard brush
- **Problem:** a range can only be selected with a pointer.
- **Why:** keyboard users cannot analyse a manual section.
- **Files:** `app/js/app.js` (`bindChart`).
- **Expected:** Shift+Enter marks range start, Enter marks end at the cursor.
- **Acceptance:** section table updates; works on every chart.
- **Tests:** extend `tests/ui-smoke.test.js` to dispatch the keydown handler and assert `S.range`.

## 3. Configurable grid step and corner threshold
- **Problem:** 5 m and 20 km/h are hard-coded in `app.js`.
- **Why:** lets learners see the sensitivity of results (LEARNING.md exercises 1 and 3).
- **Files:** `app/index.html`, `app/js/app.js` (`recompute`).
- **Expected:** two labelled number inputs; changing them recomputes.
- **Acceptance:** final delta unchanged across steps; corner list changes with threshold.
- **Tests:** engine test that `compare(...,{step})` for 1/5/20 m gives the same final delta.
