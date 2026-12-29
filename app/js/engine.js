/* APEX telemetry engine: pure functions, no DOM. Shared by the browser app and Node tests. */
(function (root) {
  'use strict';

  var KMH_TO_MS = 1 / 3.6;
  var CAR = { t: 0, speed: 1, throttle: 2, brake: 3, gear: 4, rpm: 5, drs: 6 };
  var LOC = { t: 0, x: 1, y: 2 };

  function isNum(v) { return typeof v === 'number' && isFinite(v); }

  /* Sort by time, drop rows whose required fields are not finite numbers, drop duplicate timestamps
     (first occurrence wins). Returns a new array. */
  function cleanRows(rows, requiredIdx, validators) {
    var out = [];
    var sorted = (rows || []).filter(function (r) {
      if (!r || !isNum(r[0])) return false;
      for (var i = 0; i < requiredIdx.length; i++) if (!isNum(r[requiredIdx[i]])) return false;
      if (validators) for (var k in validators) if (!validators[k](r[k])) return false;
      return true;
    }).slice().sort(function (a, b) { return a[0] - b[0]; });
    for (var j = 0; j < sorted.length; j++) {
      if (out.length && sorted[j][0] === out[out.length - 1][0]) continue;
      out.push(sorted[j]);
    }
    return out;
  }

  function cleanCar(rows) {
    return cleanRows(rows, [1, 2, 3, 4, 5], {
      1: function (v) { return v >= 0 && v < 420; },      // speed km/h
      2: function (v) { return v >= 0 && v <= 104; },     // throttle % (OpenF1 occasionally reports 104)
      3: function (v) { return v >= 0 && v <= 100; },     // brake
      4: function (v) { return v >= 0 && v <= 8; },       // gear
      5: function (v) { return v >= 0 && v < 20000; }     // rpm
    });
  }
  function cleanLoc(rows) {
    // OpenF1 sometimes emits (0,0,0) placeholder positions; reject them.
    return cleanRows(rows, [1, 2], { 1: function (v) { return v !== 0; } });
  }

  /* Binary search: largest i with xs[i] <= x (xs ascending). */
  function bisect(xs, x) {
    var lo = 0, hi = xs.length - 1;
    if (x < xs[0]) return -1;
    if (x >= xs[hi]) return hi;
    while (hi - lo > 1) { var m = (lo + hi) >> 1; if (xs[m] <= x) lo = m; else hi = m; }
    return lo;
  }

  /* Linear interpolation with clamping at the ends. */
  function interp(xs, ys, x) {
    var n = xs.length;
    if (!n) return NaN;
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    var i = bisect(xs, x), x0 = xs[i], x1 = xs[i + 1];
    if (x1 === x0) return ys[i];
    return ys[i] + (ys[i + 1] - ys[i]) * (x - x0) / (x1 - x0);
  }
  /* Previous-sample hold, used for discrete channels (gear, DRS, brake flag). */
  function hold(xs, ys, x) {
    var i = bisect(xs, x);
    return ys[Math.max(0, i)];
  }

  function validateLap(lap) {
    if (!lap) return { ok: false, reason: 'missing lap' };
    if (!isNum(lap.lap_duration) || lap.lap_duration <= 0) return { ok: false, reason: 'lap_duration missing or not positive' };
    if (lap.is_pit_out_lap) return { ok: false, reason: 'pit out lap' };
    var car = cleanCar(lap.car), loc = cleanLoc(lap.loc);
    if (car.length < 10) return { ok: false, reason: 'too few car_data samples' };
    if (loc.length < 10) return { ok: false, reason: 'too few location samples' };
    var T = lap.lap_duration;
    if (car[0][0] > 1.0 || car[car.length - 1][0] < T - 1.0) return { ok: false, reason: 'car_data does not cover the lap window' };
    if (loc[0][0] > 1.0 || loc[loc.length - 1][0] < T - 1.0) return { ok: false, reason: 'location does not cover the lap window' };
    var maxGap = 0;
    for (var i = 1; i < car.length; i++) maxGap = Math.max(maxGap, car[i][0] - car[i - 1][0]);
    if (maxGap > 5) return { ok: false, reason: 'car_data gap of ' + maxGap.toFixed(1) + ' s' };
    return { ok: true, car: car, loc: loc };
  }

  function col(rows, k) { return rows.map(function (r) { return r[k]; }); }

  /* Process one lap: clip to [0, T], put position onto the car_data time base, integrate distance. */
  function processLap(lap) {
    var v = validateLap(lap);
    if (!v.ok) throw new Error('Invalid lap: ' + v.reason);
    var T = lap.lap_duration, car = v.car, loc = v.loc;
    var ct = col(car, 0);
    var ch = {};
    ['speed', 'throttle', 'brake', 'gear', 'rpm', 'drs'].forEach(function (k) { ch[k] = col(car, CAR[k]); });
    var lt = col(loc, 0), lx = col(loc, 1), ly = col(loc, 2);
    // Time base: car_data timestamps strictly inside (0,T) plus the two exact boundaries.
    var t = [0];
    ct.forEach(function (x) { if (x > 0 && x < T) t.push(x); });
    t.push(T);
    var out = { T: T, lap_number: lap.lap_number, t: t, x: [], y: [], dist: [] };
    ['speed', 'throttle', 'rpm'].forEach(function (k) { out[k] = t.map(function (x) { return interp(ct, ch[k], x); }); });
    ['brake', 'gear', 'drs'].forEach(function (k) { out[k] = t.map(function (x) { return hold(ct, ch[k], x); }); });
    out.x = t.map(function (x) { return interp(lt, lx, x); });
    out.y = t.map(function (x) { return interp(lt, ly, x); });
    // Trapezoidal integration of speed (m/s) over time.
    var d = 0; out.dist.push(0);
    for (var i = 1; i < t.length; i++) {
      d += 0.5 * (out.speed[i] + out.speed[i - 1]) * KMH_TO_MS * (t[i] - t[i - 1]);
      out.dist.push(d);
    }
    out.length = d;
    // Path length from raw positions inside the window (in OpenF1 position units).
    var p = 0, px = interp(lt, lx, 0), py = interp(lt, ly, 0);
    lt.forEach(function (x, i) {
      if (x > 0 && x < T) { p += Math.hypot(lx[i] - px, ly[i] - py); px = lx[i]; py = ly[i]; }
    });
    p += Math.hypot(interp(lt, lx, T) - px, interp(lt, ly, T) - py);
    out.pathUnits = p;
    out.samples = { car: car.length, loc: loc.length };
    return out;
  }

  /* Map distance -> value for a processed lap whose distance array may contain flat parts. */
  function monotone(dist, vals) {
    var xs = [], ys = [];
    for (var i = 0; i < dist.length; i++) {
      if (xs.length && dist[i] <= xs[xs.length - 1]) continue;
      xs.push(dist[i]); ys.push(vals[i]);
    }
    return [xs, ys];
  }

  var CHANNELS = ['t', 'speed', 'throttle', 'brake', 'gear', 'rpm', 'drs', 'x', 'y'];
  var DISCRETE = { brake: 1, gear: 1, drs: 1 };

  /* Align two processed laps on a common distance grid.
     Both integrated lengths are scaled to their mean (common lap length L). */
  function compare(A, B, opts) {
    opts = opts || {};
    var step = opts.step || 5;
    var L = (A.length + B.length) / 2;
    var grid = [];
    for (var d = 0; d < L - 1e-9; d += step) grid.push(d);
    grid.push(L);
    function align(P) {
      var k = L / P.length, sd = P.dist.map(function (x) { return x * k; });
      var r = { scale: k };
      CHANNELS.forEach(function (c) {
        var m = monotone(sd, P[c]);
        r[c] = grid.map(DISCRETE[c] ? function (g) { return hold(m[0], m[1], g); } : function (g) { return interp(m[0], m[1], g); });
      });
      return r;
    }
    var a = align(A), b = align(B);
    var delta = grid.map(function (_, i) { return a.t[i] - b.t[i]; });
    var lapDiff = A.T - B.T;
    return {
      step: step, length: L, d: grid, a: a, b: b, delta: delta,
      lapA: A.T, lapB: B.T, lapDiff: lapDiff,
      residual: delta[delta.length - 1] - lapDiff,
      rawLengthA: A.length, rawLengthB: B.length,
      pathUnitsA: A.pathUnits, pathUnitsB: B.pathUnits
    };
  }

  function indexAtDistance(cmp, d) { return Math.max(0, Math.min(cmp.d.length - 1, Math.round(d / cmp.step))); }

  function valueAt(cmp, side, channel, d) { return interp(cmp.d, cmp[side][channel], d); }

  /* Circuit position for a distance, using the given car's own interpolated track (default A). */
  function pointAtDistance(cmp, d, side) {
    side = side || 'a';
    return { x: interp(cmp.d, cmp[side].x, d), y: interp(cmp.d, cmp[side].y, d) };
  }

  /* Distance reached by a car at elapsed time t (inverse of t(d)). Used by Time-mode playback. */
  function distanceAtTime(cmp, side, t) {
    var m = monotone(cmp[side].t, cmp.d);
    return interp(m[0], m[1], t);
  }

  /* Fit points into a w x h box keeping aspect ratio; optional rotation (radians). y is flipped. */
  function fitTransform(xs, ys, w, h, pad, rot) {
    rot = rot || 0; pad = pad || 0;
    var c = Math.cos(rot), s = Math.sin(rot);
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (var i = 0; i < xs.length; i++) {
      var rx = xs[i] * c - ys[i] * s, ry = xs[i] * s + ys[i] * c;
      if (rx < minX) minX = rx; if (rx > maxX) maxX = rx; if (ry < minY) minY = ry; if (ry > maxY) maxY = ry;
    }
    var k = Math.min((w - 2 * pad) / (maxX - minX || 1), (h - 2 * pad) / (maxY - minY || 1));
    var ox = (w - k * (maxX - minX)) / 2, oy = (h - k * (maxY - minY)) / 2;
    return function (x, y) {
      var rx = x * c - y * s, ry = x * s + y * c;
      return [ox + (rx - minX) * k, h - (oy + (ry - minY) * k)];
    };
  }

  /* Choose a rotation that makes the circuit's bounding box widest (tests 0..175 deg). */
  function bestRotation(xs, ys, aspect) {
    var best = 0, bestScore = -Infinity;
    for (var deg = 0; deg < 180; deg += 5) {
      var r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
      var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (var i = 0; i < xs.length; i += 4) {
        var rx = xs[i] * c - ys[i] * s, ry = xs[i] * s + ys[i] * c;
        minX = Math.min(minX, rx); maxX = Math.max(maxX, rx); minY = Math.min(minY, ry); maxY = Math.max(maxY, ry);
      }
      var score = Math.min(aspect / (maxX - minX), 1 / (maxY - minY));
      if (score > bestScore) { bestScore = score; best = r; }
    }
    return best;
  }

  /* Heading (rad, unwrapped) of the XY path on the grid, from a centred difference over +/-hw metres. */
  function headings(cmp, side, hw) {
    var P = cmp[side || 'a'], n = cmp.d.length, w = Math.max(1, Math.round((hw || 10) / cmp.step)), h = [], prev = 0;
    for (var i = 0; i < n; i++) {
      var i0 = Math.max(0, i - w), i1 = Math.min(n - 1, i + w);
      var a = Math.atan2(P.y[i1] - P.y[i0], P.x[i1] - P.x[i0]);
      if (i) { while (a - prev > Math.PI) a -= 2 * Math.PI; while (a - prev < -Math.PI) a += 2 * Math.PI; }
      h.push(a); prev = a;
    }
    return h;
  }
  /* Curvature in rad per metre (heading change per metre of grid distance). Sign = turn direction. */
  function curvature(cmp, side, hw) {
    var h = headings(cmp, side, hw), n = h.length, k = [];
    for (var i = 0; i < n; i++) {
      var i0 = Math.max(0, i - 1), i1 = Math.min(n - 1, i + 1);
      k.push((h[i1] - h[i0]) / ((cmp.d[i1] - cmp.d[i0]) || 1));
    }
    return k;
  }

  /* Candidate corners = local minima of the mean speed trace.
     Rule 1: prominence >= minProminence (20 km/h) and >= minSeparation (150 m) from stronger minima.
     Rule 2 (chicanes, 0.2.0): a weaker minimum (prominence >= chicaneProminence, 8 km/h) closer than
     minSeparation but >= chicaneSeparation (40 m) is kept when the XY path turns the OTHER way around it
     (heading change over +/-turnWindow m has opposite sign, each |change| >= minTurn rad). Needs cmp.a.x/y. */
  function detectCorners(cmp, opts) {
    opts = opts || {};
    var minProm = opts.minProminence || 20, minSep = opts.minSeparation || 150;
    var chProm = opts.chicaneProminence || 8, chSep = opts.chicaneSeparation || 40;
    var turnWin = opts.turnWindow || 30, minTurn = opts.minTurn || 0.15;
    var n = cmp.d.length, sp = [];
    var w = Math.max(1, Math.round(15 / cmp.step));
    var raw = cmp.d.map(function (_, i) { return (cmp.a.speed[i] + cmp.b.speed[i]) / 2; });
    for (var i = 0; i < n; i++) {
      var s = 0, c = 0;
      for (var j = Math.max(0, i - w); j <= Math.min(n - 1, i + w); j++) { s += raw[j]; c++; }
      sp.push(s / c);
    }
    var hasXY = !!(cmp.a.x && cmp.a.y && cmp.a.x.length === n);
    var head = hasXY ? headings(cmp, 'a', 10) : null, tw = Math.max(1, Math.round(turnWin / cmp.step));
    function turn(i) { return head[Math.min(n - 1, i + tw)] - head[Math.max(0, i - tw)]; }
    var cands = [];
    for (i = 1; i < n - 1; i++) {
      if (!(sp[i] <= sp[i - 1] && sp[i] < sp[i + 1])) continue;
      var lm = sp[i], rm = sp[i];
      for (j = i - 1; j >= 0 && sp[j] >= sp[i]; j--) lm = Math.max(lm, sp[j]);
      for (j = i + 1; j < n && sp[j] >= sp[i]; j++) rm = Math.max(rm, sp[j]);
      var prom = Math.min(lm, rm) - sp[i];
      if (prom >= Math.min(minProm, chProm)) cands.push({ i: i, prom: prom, turn: hasXY ? turn(i) : 0 });
    }
    cands.sort(function (p, q) { return q.prom - p.prom; });
    var keep = [];
    cands.forEach(function (c) {
      var ok = keep.every(function (k) {
        var sep = Math.abs(cmp.d[k.i] - cmp.d[c.i]);
        if (sep >= minSep) return true;
        return hasXY && sep >= chSep && Math.abs(c.turn) >= minTurn && Math.abs(k.turn) >= minTurn && c.turn * k.turn < 0;
      });
      if (!ok) return;
      var near = keep.some(function (k) { return Math.abs(cmp.d[k.i] - cmp.d[c.i]) < minSep; });
      if (c.prom >= minProm || near) { c.chicane = near; keep.push(c); }
    });
    keep.sort(function (p, q) { return p.i - q.i; });
    var maxSpan = Math.round(400 / cmp.step);
    var out = keep.map(function (c, k) {
      var lo = k ? keep[k - 1].i : 0, hi = k < keep.length - 1 ? keep[k + 1].i : n - 1;
      var s0 = argmax(sp, Math.max(lo, c.i - maxSpan * 2), c.i);
      var s1 = argmax(sp, c.i, Math.min(hi, c.i + maxSpan));
      return { apex: c.i, i0: s0, i1: s1, prominence: c.prom, turn: hasXY ? (c.turn > 0 ? 'left' : 'right') : null, chicaneSplit: !!c.chicane };
    });
    // Rule 3 (chicanes with ONE speed minimum): split where the path turns one way then the other.
    if (hasXY && opts.splitByCurvature !== false) out = splitByCurvature(cmp, out, opts);
    return out.map(function (c, k) {
      c.id = 'C' + (k + 1); c.label = 'Detected corner C' + (k + 1) + (c.chicaneSplit ? ' (chicane part, estimate)' : ' (estimate)');
      c.dApex = cmp.d[c.apex]; c.d0 = cmp.d[c.i0]; c.d1 = cmp.d[c.i1];
      return c;
    });
  }
  /* Split a detected corner in two when, within +/-window m of its apex, the XY path has a significant
     left lobe and a significant right lobe (each heading change >= minLobe rad). The split point is the
     curvature sign change between the two lobes; each part's apex is its curvature peak. */
  function splitByCurvature(cmp, corners, opts) {
    var win = opts.lobeWindow || 80, minLobe = opts.minLobe || 0.35, eps = 0.002;
    var k = curvature(cmp, 'a', 10), n = k.length, wi = Math.round(win / cmp.step), res = [];
    corners.forEach(function (c, ci) {
      var lo = Math.max(c.i0, c.apex - wi, ci ? Math.ceil((corners[ci - 1].apex + c.apex) / 2) : 0);
      var hi = Math.min(c.i1, c.apex + wi, ci < corners.length - 1 ? Math.floor((corners[ci + 1].apex + c.apex) / 2) : n - 1);
      if (c.chicaneSplit) { res.push(c); return; }
      var runs = [], cur = null;
      for (var i = lo; i <= hi; i++) {
        var sg = k[i] > eps ? 1 : k[i] < -eps ? -1 : 0;
        if (!cur || sg !== cur.sg) { cur = { sg: sg, a: i, b: i, sum: 0, peak: i }; runs.push(cur); }
        cur.b = i; cur.sum += k[i] * cmp.step; if (Math.abs(k[i]) > Math.abs(k[cur.peak])) cur.peak = i;
      }
      var big = runs.filter(function (r) { return r.sg !== 0 && Math.abs(r.sum) >= minLobe; });
      var pos = big.filter(function (r) { return r.sg > 0; }).sort(function (p, q) { return q.sum - p.sum; })[0];
      var neg = big.filter(function (r) { return r.sg < 0; }).sort(function (p, q) { return p.sum - q.sum; })[0];
      if (!pos || !neg) { res.push(c); return; }
      var first = pos.a < neg.a ? pos : neg, second = first === pos ? neg : pos;
      var cut = first.b + 1; // first index after the first lobe
      if (cut <= c.i0 || cut >= c.i1 || first.peak <= c.i0 || second.peak >= c.i1) { res.push(c); return; }
      res.push({ apex: first.peak, i0: c.i0, i1: cut, prominence: c.prominence, turn: first.sg > 0 ? 'left' : 'right', chicaneSplit: true });
      res.push({ apex: second.peak, i0: cut, i1: c.i1, prominence: c.prominence, turn: second.sg > 0 ? 'left' : 'right', chicaneSplit: true });
    });
    return res;
  }

  /* ---------- sectors (official OpenF1 sector durations) ---------- */
  function sumArr(a) { return a.reduce(function (s, x) { return s + x; }, 0); }
  /* Per-sector A vs B. delta = A - B (negative = A quicker). Returns null if either lap lacks sectors. */
  function sectorCompare(lapA, lapB) {
    var a = lapA && lapA.sectors, b = lapB && lapB.sectors;
    if (!a || !b || a.length !== 3 || b.length !== 3 || a.concat(b).some(function (x) { return typeof x !== 'number' || !(x > 0); })) return null;
    return { a: a.slice(), b: b.slice(), delta: a.map(function (x, i) { return x - b[i]; }), sumA: sumArr(a), sumB: sumArr(b), sumDelta: sumArr(a) - sumArr(b) };
  }
  /* Theoretical best = sum of the driver's best sector times across the given laps (only laps with all 3 sectors).
     It is NOT a lap anyone drove; it is bounded by the laps cached here. */
  function theoreticalBest(laps) {
    var ok = (laps || []).filter(function (l) { return l.sectors && l.sectors.length === 3 && l.sectors.every(function (x) { return typeof x === 'number' && x > 0; }); });
    if (!ok.length) return null;
    var best = [0, 1, 2].map(function (k) {
      var bl = ok[0];
      ok.forEach(function (l) { if (l.sectors[k] < bl.sectors[k]) bl = l; });
      return { time: bl.sectors[k], lap_number: bl.lap_number };
    });
    var total = sumArr(best.map(function (b) { return b.time; }));
    var fastest = ok.reduce(function (m, l) { return l.lap_duration < m.lap_duration ? l : m; }, ok[0]);
    return { sectors: best, total: total, bestLap: fastest.lap_duration, bestLapNumber: fastest.lap_number,
             gain: fastest.lap_duration - total, lapsUsed: ok.length };
  }
  /* Grid distance at which each sector boundary is reached on side 'a'|'b' (uses the lap's own time base). */
  function sectorBoundaries(cmp, side, sectors) {
    if (!sectors || sectors.length !== 3) return null;
    return [sectors[0], sectors[0] + sectors[1]].map(function (t) { return distanceAtTime(cmp, side, t); });
  }

  function argmax(a, i0, i1) { var b = i0; for (var i = i0; i <= i1; i++) if (a[i] > a[b]) b = i; return b; }

  function sideStats(cmp, side, i0, i1) {
    var s = cmp[side], minI = i0;
    for (var i = i0; i <= i1; i++) if (s.speed[i] < s.speed[minI]) minI = i;
    var brakeStart = null, brakeEnd = null, thr = null;
    for (i = i0; i <= i1; i++) {
      if (s.brake[i] > 0) { if (brakeStart === null) brakeStart = cmp.d[i]; brakeEnd = cmp.d[i]; }
    }
    for (i = minI; i <= i1; i++) if (s.throttle[i] >= 95) { thr = cmp.d[i]; break; }
    return {
      entry: s.speed[i0], min: s.speed[minI], minAt: cmp.d[minI], exit: s.speed[i1],
      brakeStart: brakeStart, brakeRelease: brakeEnd, throttleRecovery: thr, time: s.t[i1] - s.t[i0]
    };
  }

  /* Section analysis between grid indices i0..i1. timeDelta < 0 => A faster through the section. */
  function analyzeSegment(cmp, i0, i1) {
    if (i1 < i0) { var tmp = i0; i0 = i1; i1 = tmp; }
    var A = sideStats(cmp, 'a', i0, i1), B = sideStats(cmp, 'b', i0, i1);
    var md = 0, mdAt = cmp.d[i0];
    for (var i = i0; i <= i1; i++) {
      var df = cmp.a.speed[i] - cmp.b.speed[i];
      if (Math.abs(df) > Math.abs(md)) { md = df; mdAt = cmp.d[i]; }
    }
    return { i0: i0, i1: i1, d0: cmp.d[i0], d1: cmp.d[i1], length: cmp.d[i1] - cmp.d[i0],
             a: A, b: B, timeDelta: A.time - B.time, maxSpeedDiff: md, maxSpeedDiffAt: mdAt };
  }

  /* Partition the whole lap at corner entry points; deltas sum exactly to the final delta. */
  function lapSegments(cmp, corners) {
    var cuts = [0];
    corners.forEach(function (c) { if (c.i0 > cuts[cuts.length - 1]) cuts.push(c.i0); });
    if (cuts[cuts.length - 1] !== cmp.d.length - 1) cuts.push(cmp.d.length - 1);
    var segs = [];
    for (var k = 0; k < cuts.length - 1; k++) {
      var s = analyzeSegment(cmp, cuts[k], cuts[k + 1]);
      var c = corners.filter(function (c) { return c.i0 === cuts[k]; })[0];
      s.name = c ? 'Section from ' + c.id + ' entry' : 'Start/finish to ' + (corners[0] ? corners[0].id : 'line');
      segs.push(s);
    }
    return segs;
  }

  /* Advantage per mini-segment of `len` metres: change of delta across the segment. */
  function miniSegments(cmp, len) {
    len = len || 50;
    var per = Math.max(1, Math.round(len / cmp.step)), out = [];
    for (var i = 0; i < cmp.d.length - 1; i += per) {
      var j = Math.min(cmp.d.length - 1, i + per);
      out.push({ i0: i, i1: j, gain: cmp.delta[j] - cmp.delta[i] });
    }
    return out;
  }

  function fmt(x, n) { return (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(n === undefined ? 3 : n); }

  /* Deterministic observations from measured numbers only. */
  function insights(cmp, corners, names) {
    var A = names[0], B = names[1], out = [];
    var faster = cmp.lapDiff < 0 ? A : B;
    out.push('Lap times: ' + A + ' ' + cmp.lapA.toFixed(3) + ' s, ' + B + ' ' + cmp.lapB.toFixed(3) + ' s; ' +
      faster + ' was ' + Math.abs(cmp.lapDiff).toFixed(3) + ' s quicker over the lap.');
    var segs = lapSegments(cmp, corners).slice().sort(function (p, q) { return p.timeDelta - q.timeDelta; });
    if (segs.length) {
      var g = segs[0], l = segs[segs.length - 1];
      if (g.timeDelta < 0) out.push('Largest gain for ' + A + ': ' + g.name + ' (' + g.d0.toFixed(0) + '–' + g.d1.toFixed(0) + ' m), ' + (-g.timeDelta).toFixed(3) + ' s.');
      if (l.timeDelta > 0) out.push('Largest gain for ' + B + ': ' + l.name + ' (' + l.d0.toFixed(0) + '–' + l.d1.toFixed(0) + ' m), ' + l.timeDelta.toFixed(3) + ' s.');
    }
    var mi = 0;
    cmp.d.forEach(function (_, i) { if (Math.abs(cmp.a.speed[i] - cmp.b.speed[i]) > Math.abs(cmp.a.speed[mi] - cmp.b.speed[mi])) mi = i; });
    var dv = cmp.a.speed[mi] - cmp.b.speed[mi];
    out.push('The speed trace shows the largest gap at ' + cmp.d[mi].toFixed(0) + ' m: ' + (dv > 0 ? A : B) + ' ' + Math.abs(dv).toFixed(1) + ' km/h higher (interpolated samples; ~3.7 Hz source).');
    var topA = Math.max.apply(null, cmp.a.speed), topB = Math.max.apply(null, cmp.b.speed);
    out.push('Highest recorded speed: ' + A + ' ' + topA.toFixed(0) + ' km/h, ' + B + ' ' + topB.toFixed(0) + ' km/h.');
    corners.forEach(function (c) {
      var s = analyzeSegment(cmp, c.i0, c.i1);
      if (Math.abs(s.a.min - s.b.min) >= 5) out.push(c.id + ' (estimate): minimum speed ' + A + ' ' + s.a.min.toFixed(0) + ' vs ' + B + ' ' + s.b.min.toFixed(0) + ' km/h; section time ' + fmt(s.timeDelta) + ' s (' + A + ' − ' + B + ').');
    });
    out.push('Distance check: speed-integrated lap length ' + cmp.rawLengthA.toFixed(0) + ' m (' + A + ') and ' + cmp.rawLengthB.toFixed(0) + ' m (' + B + '); both normalized to ' + cmp.length.toFixed(0) + ' m.');
    return out;
  }

  var CSV_COLS = ['distance_m', 't_a_s', 't_b_s', 'delta_s', 'speed_a_kmh', 'speed_b_kmh', 'throttle_a', 'throttle_b',
    'brake_a', 'brake_b', 'gear_a', 'gear_b', 'rpm_a', 'rpm_b', 'drs_a', 'drs_b', 'x_a', 'y_a', 'x_b', 'y_b'];
  function toCSV(cmp) {
    var lines = [CSV_COLS.join(',')];
    for (var i = 0; i < cmp.d.length; i++) {
      var a = cmp.a, b = cmp.b;
      lines.push([cmp.d[i].toFixed(3), a.t[i].toFixed(4), b.t[i].toFixed(4), cmp.delta[i].toFixed(4),
        a.speed[i].toFixed(2), b.speed[i].toFixed(2), a.throttle[i].toFixed(1), b.throttle[i].toFixed(1),
        a.brake[i], b.brake[i], a.gear[i], b.gear[i], a.rpm[i].toFixed(0), b.rpm[i].toFixed(0), a.drs[i], b.drs[i],
        a.x[i].toFixed(1), a.y[i].toFixed(1), b.x[i].toFixed(1), b.y[i].toFixed(1)].join(','));
    }
    return lines.join('\n') + '\n';
  }
  function parseCSV(text) {
    var lines = text.trim().split('\n'), head = lines[0].split(',');
    return lines.slice(1).map(function (l) {
      var o = {}, v = l.split(','); head.forEach(function (h, i) { o[h] = parseFloat(v[i]); }); return o;
    });
  }

  /* Playback state machine. mode: 'time' | 'distance'. pos is seconds (time) or metres (distance). */
  function createPlayback(end, mode) { return { pos: 0, end: end, playing: false, rate: 1, mode: mode || 'time' }; }
  function advance(pb, dtReal) {
    if (!pb.playing) return pb;
    var unit = pb.mode === 'time' ? 1 : 60; // distance mode advances 60 m per real second at 1x
    pb.pos = Math.min(pb.end, pb.pos + dtReal * pb.rate * unit);
    if (pb.pos >= pb.end) pb.playing = false;
    return pb;
  }

  /* Min/max bucket downsampling for drawing only. Returns indices to plot. */
  function downsampleIdx(n, buckets) {
    if (n <= buckets * 2) { var all = []; for (var i = 0; i < n; i++) all.push(i); return all; }
    var out = [], size = n / buckets;
    for (var b = 0; b < buckets; b++) out.push(Math.floor(b * size));
    out.push(n - 1);
    return out;
  }

  /* Synthetic lap generator (clearly synthetic): oval-ish circuit with three slow corners.
     hz = sampling rate of car_data; kSpeed scales speed; locHz = location rate. */
  function syntheticLap(opts) {
    opts = opts || {};
    var hz = opts.hz || 3.7, locHz = opts.locHz || 4, k = opts.kSpeed || 1, Ltrack = opts.length || 3000;
    var corners = opts.corners || [[600, 90, 120], [1500, 140, 90], [2400, 70, 150]];
    function v(s) { // km/h
      var x = 300;
      corners.forEach(function (c) { var dd = Math.abs(s - c[0]); x = Math.min(x, c[1] + (300 - c[1]) * Math.min(1, dd / (c[2] * 2.2))); });
      return (opts.constant || x) * k;
    }
    // integrate time along the track at 1 m resolution
    var ss = [0], ts = [0];
    for (var s = 1; s <= Ltrack + 400; s++) { ss.push(s); ts.push(ts[s - 1] + 1 / (v(s - 0.5) * KMH_TO_MS)); }
    var T = interp(ss, ts, Ltrack);
    function sAt(t) { return interp(ts, ss, Math.max(0, t)); }
    function pos(s) { var a = 2 * Math.PI * (s % Ltrack) / Ltrack; return [Ltrack / (2 * Math.PI) * 10 * Math.cos(a) * 1.4, Ltrack / (2 * Math.PI) * 10 * Math.sin(a) * 0.6]; }
    var car = [], loc = [], phase = opts.phase || 0;
    for (var t = -1 + phase / hz; t <= T + 1; t += 1 / hz) {
      var s2 = sAt(t), sp = v(s2), slow = sp < 250 * k;
      car.push([+t.toFixed(4), sp, slow ? 0 : 100, slow && v(s2 + 40) < sp ? 100 : 0, Math.max(1, Math.min(8, Math.round(sp / 40))), sp * 40, 0]);
    }
    for (t = -1; t <= T + 1; t += 1 / locHz) { var p = pos(sAt(t)); loc.push([+t.toFixed(4), p[0], p[1], 0]); }
    return { lap_number: opts.lap_number || 1, lap_duration: +T.toFixed(3), car: car, loc: loc, synthetic: true };
  }

  var API = {
    KMH_TO_MS: KMH_TO_MS, cleanCar: cleanCar, cleanLoc: cleanLoc, interp: interp, hold: hold, bisect: bisect,
    validateLap: validateLap, processLap: processLap, compare: compare, indexAtDistance: indexAtDistance,
    valueAt: valueAt, pointAtDistance: pointAtDistance, distanceAtTime: distanceAtTime, fitTransform: fitTransform,
    bestRotation: bestRotation, detectCorners: detectCorners, analyzeSegment: analyzeSegment, lapSegments: lapSegments,
    miniSegments: miniSegments, insights: insights, toCSV: toCSV, parseCSV: parseCSV, CSV_COLS: CSV_COLS,
    createPlayback: createPlayback, advance: advance, headings: headings, curvature: curvature,
    sectorCompare: sectorCompare, theoreticalBest: theoreticalBest, sectorBoundaries: sectorBoundaries, downsampleIdx: downsampleIdx, syntheticLap: syntheticLap
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.Apex = API;
})(this);
