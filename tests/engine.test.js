const withSessions = [9586,9468,9554].every(k => !require('node:fs').readFileSync(require('node:path').join(__dirname,'../app/data/session_'+k+'.js'),'utf8').startsWith('// Optional OpenF1'));
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const E = require('../app/js/engine.js');

let REAL = null;
const SESSION_KEYS = [9586, 9468, 9554];
function loadAll() {
  global.window = global.window || {};
  SESSION_KEYS.forEach((k) => require(path.join(__dirname, '..', 'app', 'data', 'session_' + k + '.js')));
  return global.window.APEX_SESSIONS;
}
function loadReal() {
  if (REAL) return REAL;
  loadAll();
  REAL = global.window.APEX_SESSIONS[9586];
  return REAL;
}
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b} ± ${tol}, got ${a}`);

test('identical laps give zero delta everywhere', () => {
  const L = E.processLap(E.syntheticLap());
  const c = E.compare(L, L);
  c.delta.forEach((d) => assert.equal(d, 0));
});

test('swapping drivers flips the sign of the delta', () => {
  const A = E.processLap(E.syntheticLap()), B = E.processLap(E.syntheticLap({ kSpeed: 0.97 }));
  const ab = E.compare(A, B), ba = E.compare(B, A);
  ab.delta.forEach((d, i) => near(d, -ba.delta[i], 1e-9));
  assert.ok(ab.delta[ab.delta.length - 1] < 0);
});

test('higher constant speed gives lower elapsed time', () => {
  const fast = E.processLap(E.syntheticLap({ constant: 200 }));
  const slow = E.processLap(E.syntheticLap({ constant: 180 }));
  assert.ok(fast.T < slow.T);
  const c = E.compare(fast, slow);
  for (let i = 1; i < c.d.length; i++) assert.ok(c.delta[i] < 0);
});

test('180 km/h for 10 s integrates to 500 m (manual check: 180/3.6 = 50 m/s × 10 s)', () => {
  const car = [], loc = [];
  for (let t = -1; t <= 11.0001; t += 0.27) { car.push([+t.toFixed(4), 180, 100, 0, 7, 11000, 0]); }
  for (let t = -1; t <= 11.0001; t += 0.25) loc.push([+t.toFixed(4), 500 * t, 1, 0]);
  const P = E.processLap({ lap_duration: 10, car, loc });
  near(P.length, 500, 1e-9, 'distance');
  near(P.pathUnits, 5000, 1e-6, 'position path (units are 0.1 m in this test)');
});

test('different sampling rates give consistent distance and delta', () => {
  const a = E.processLap(E.syntheticLap({ hz: 3.7 })), b = E.processLap(E.syntheticLap({ hz: 10, phase: 0.4 }));
  near(a.length, b.length, 0.01 * a.length, 'length within 1%');
  const c = E.compare(a, b);
  const maxAbs = Math.max(...c.delta.map(Math.abs));
  assert.ok(maxAbs < 0.1, 'max |delta| between same lap at different rates < 0.1 s, got ' + maxAbs);
});

test('missing samples and gaps are interpolated; invalid rows are dropped', () => {
  const lap = E.syntheticLap({ constant: 200 });
  const full = E.processLap(lap);
  const holed = JSON.parse(JSON.stringify(lap));
  holed.car = holed.car.filter((_, i) => i % 7 !== 3);          // missing samples
  holed.car.splice(40, 6);                                       // ~1.6 s gap
  holed.car.push([5, null, 99, 0, 7, 10000, 0], [6, -3, 99, 0, 7, 1, 0], holed.car[10]); // invalid + duplicate
  holed.loc.push([7, 0, 0, 0]);                                  // placeholder position
  const P = E.processLap(holed);
  near(P.length, full.length, 0.5, 'constant speed survives gaps');
  P.speed.forEach((v) => near(v, 200, 1e-9));
  for (let i = 1; i < P.t.length; i++) assert.ok(P.t[i] > P.t[i - 1], 'strictly increasing time');
});

test('invalid laps are rejected', () => {
  const lap = E.syntheticLap();
  assert.equal(E.validateLap({ ...lap, lap_duration: null }).ok, false);
  assert.equal(E.validateLap({ ...lap, is_pit_out_lap: true }).ok, false);
  assert.equal(E.validateLap({ ...lap, car: lap.car.slice(0, 5) }).ok, false);
  assert.equal(E.validateLap({ ...lap, car: lap.car.filter((r) => r[0] < 20) }).ok, false);
  assert.throws(() => E.processLap({ ...lap, lap_duration: -1 }), /Invalid lap/);
  assert.equal(E.validateLap(lap).ok, true);
});

test('real OpenF1 data: final delta equals lap-time difference within 1 ms', {skip: !withSessions && 'Requires the optional OpenF1 sessions'}, () => {
  const D = loadReal();
  assert.equal(D.synthetic, false);
  const A = E.processLap(D.drivers[0].laps[0]), B = E.processLap(D.drivers[1].laps[0]);
  const c = E.compare(A, B);
  near(c.delta[c.delta.length - 1], A.T - B.T, 0.001);
  // speed-integrated and position-derived lengths agree within 1% (position units ≈ 0.1 m)
  near(A.pathUnits / 10, A.length, 0.01 * A.length, 'path vs integral');
});

test('real data: lap segments sum to total delta; corners labelled as estimates', {skip: !withSessions && 'Requires the optional OpenF1 sessions'}, () => {
  const D = loadReal();
  const c = E.compare(E.processLap(D.drivers[0].laps[0]), E.processLap(D.drivers[1].laps[0]));
  const corners = E.detectCorners(c);
  assert.ok(corners.length >= 3);
  corners.forEach((k) => assert.match(k.label, /^Detected corner C\d+ \((chicane part, )?estimate\)$/));
  const sum = E.lapSegments(c, corners).reduce((s, x) => s + x.timeDelta, 0);
  near(sum, c.lapDiff, 1e-6);
});

test('cursor distance → circuit point mapping is consistent with transform', () => {
  const c = E.compare(E.processLap(E.syntheticLap()), E.processLap(E.syntheticLap({ kSpeed: 0.98 })));
  const tf = E.fitTransform(c.a.x, c.a.y, 800, 500, 20, 0.3);
  for (const d of [0, 777, 1500, c.length]) {
    const i = E.indexAtDistance(c, d);
    const p = E.pointAtDistance(c, c.d[i]);
    assert.deepEqual(tf(p.x, p.y), tf(c.a.x[i], c.a.y[i]));
    const [sx, sy] = tf(p.x, p.y);
    assert.ok(sx >= 19.99 && sx <= 780.01 && sy >= 19.99 && sy <= 480.01, 'inside padded box');
  }
  // time-mode inverse: distance at A's elapsed time at d equals d
  near(E.distanceAtTime(c, 'a', E.valueAt(c, 'a', 't', 1234)), 1234, 1e-6);
});

test('playback advances deterministically and stops at lap end', () => {
  const pb = E.createPlayback(10, 'time');
  pb.playing = true; pb.rate = 2;
  E.advance(pb, 1); assert.equal(pb.pos, 2);
  for (let i = 0; i < 20; i++) E.advance(pb, 1);
  assert.equal(pb.pos, 10); assert.equal(pb.playing, false);
  E.advance(pb, 1); assert.equal(pb.pos, 10);
});

test('exported CSV values equal computed values', () => {
  const c = E.compare(E.processLap(E.syntheticLap()), E.processLap(E.syntheticLap({ kSpeed: 0.95 })));
  const rows = E.parseCSV(E.toCSV(c));
  assert.equal(rows.length, c.d.length);
  assert.deepEqual(Object.keys(rows[0]), E.CSV_COLS);
  rows.forEach((r, i) => {
    near(r.distance_m, c.d[i], 5e-4); near(r.delta_s, c.delta[i], 5e-5);
    near(r.t_a_s, c.a.t[i], 5e-5); near(r.speed_b_kmh, c.b.speed[i], 5e-3);
  });
});

/* ---------- 0.2.0: chicanes, sectors, theoretical best, multi-session ---------- */
// Build a minimal comparison object: speed profile from (d, km/h) knots, XY path from turn events [d0, d1, dHeading rad].
function synthCmp(knots, turns, L = 2000, step = 5) {
  const d = [], speed = [], x = [], y = [];
  let h = 0, px = 0, py = 0;
  for (let s = 0; s <= L; s += step) {
    d.push(s);
    speed.push(E.interp(knots.map((k) => k[0]), knots.map((k) => k[1]), s));
    turns.forEach(([a, b, dh]) => { if (s > a && s <= b) h += dh * step / (b - a); });
    if (s) { px += step * Math.cos(h); py += step * Math.sin(h); }
    x.push(px); y.push(py);
  }
  return { d, step, length: L, a: { speed, x, y }, b: { speed: speed.slice() } };
}

test('chicane: two speed minima 70 m apart with opposite turns are split into two corners', () => {
  const knots = [[0, 300], [800, 300], [990, 120], [1025, 150], [1060, 130], [1250, 300], [2000, 300]];
  const c = synthCmp(knots, [[960, 1000, 0.6], [1040, 1080, -0.6]]);
  const k = E.detectCorners(c);
  assert.equal(k.length, 2);
  near(k[0].dApex, 990, 10, 'first apex'); near(k[1].dApex, 1060, 10, 'second apex');
  assert.deepEqual(k.map((x) => x.turn), ['left', 'right']);
  k.forEach((x) => assert.match(x.label, /\(.*estimate\)$/));
  // the 0.1.0 behaviour (separation only, no XY) merges them
  const noXY = { d: c.d, step: c.step, a: { speed: c.a.speed }, b: c.b };
  assert.equal(E.detectCorners(noXY).length, 1);
});

test('chicane: same double minimum but both turns the same way stays one corner', () => {
  const knots = [[0, 300], [800, 300], [990, 120], [1025, 150], [1060, 130], [1250, 300], [2000, 300]];
  const c = synthCmp(knots, [[960, 1000, 0.6], [1040, 1080, 0.6]]);
  assert.equal(E.detectCorners(c).length, 1);
});

test('chicane: one speed minimum on an S-bend is split at the curvature sign change', () => {
  const c = synthCmp([[0, 300], [800, 300], [1000, 90], [1200, 300], [2000, 300]], [[950, 990, -0.7], [1010, 1050, 0.7]]);
  const k = E.detectCorners(c);
  assert.equal(k.length, 2);
  assert.deepEqual(k.map((x) => x.turn), ['right', 'left']);
  assert.ok(k.every((x) => x.chicaneSplit));
  assert.equal(k[0].i1, k[1].i0, 'parts are contiguous');
  assert.ok(k[0].dApex < 1000 && k[1].dApex > 1000);
});

test('curvature of a circle of radius R is 1/R rad per metre', () => {
  const R = 200, step = 5, d = [], x = [], y = [];
  for (let s = 0; s <= 600; s += step) { d.push(s); x.push(R * Math.cos(s / R)); y.push(R * Math.sin(s / R)); }
  const k = E.curvature({ d, step, a: { x, y } }, 'a', 10);
  for (let i = 10; i < k.length - 10; i++) near(k[i], 1 / R, 0.02 / R, 'kappa');
});

test('sector comparison and theoretical best arithmetic', () => {
  const laps = [
    { lap_number: 3, lap_duration: 80.0, sectors: [26.0, 27.0, 27.0] },
    { lap_number: 5, lap_duration: 80.2, sectors: [25.8, 27.3, 27.1] },
    { lap_number: 7, lap_duration: 80.5, sectors: [26.2, 27.4, 26.9] },
    { lap_number: 9, lap_duration: 79.0, sectors: [null, 26.0, 26.0] } // incomplete: ignored
  ];
  const tb = E.theoreticalBest(laps);
  assert.deepEqual(tb.sectors.map((s) => s.lap_number), [5, 3, 7]);
  near(tb.total, 25.8 + 27.0 + 26.9, 1e-9);
  near(tb.gain, 80.0 - 79.7, 1e-9);
  assert.equal(tb.bestLapNumber, 3); assert.equal(tb.lapsUsed, 3);
  assert.equal(E.theoreticalBest([{ lap_duration: 80, sectors: null }]), null);
  const sc = E.sectorCompare(laps[0], laps[1]);
  sc.delta.forEach((x, i) => near(x, [0.2, -0.3, -0.1][i], 1e-9));
  near(sc.sumDelta, -0.2, 1e-9);
  assert.equal(E.sectorCompare(laps[0], laps[3]), null);
});

test('sector boundaries map to increasing distances inside the lap', {skip: !withSessions && 'Requires the optional OpenF1 sessions'}, () => {
  const D = loadReal();
  const LA = D.drivers[0].laps[0];
  const c = E.compare(E.processLap(LA), E.processLap(D.drivers[1].laps[0]));
  const b = E.sectorBoundaries(c, 'a', LA.sectors);
  assert.ok(b[0] > 0 && b[0] < b[1] && b[1] < c.length);
});

test('every bundled session: provenance, 2 drivers from different teams, valid laps with sectors', {skip: !withSessions && 'Requires the optional OpenF1 sessions'}, () => {
  const all = loadAll();
  SESSION_KEYS.forEach((k) => {
    const D = all[k];
    assert.ok(D && !D.synthetic, 'session ' + k);
    assert.equal(D.meta.session_key, k);
    assert.ok(D.meta.retrieved && /api\.openf1\.org/.test(D.meta.source_url));
    assert.equal(D.drivers.length, 2);
    if (k !== 9586) assert.notEqual(D.drivers[0].team, D.drivers[1].team, 'new sessions compare different teams');
    D.drivers.forEach((dr) => {
      assert.ok(dr.laps.length >= 2);
      dr.laps.forEach((l) => { assert.ok(l.lap_duration > 0 && l.sectors.length === 3); assert.ok(E.validateLap(l).ok, 'valid lap ' + l.lap_number); });
    });
    const c = E.compare(E.processLap(D.drivers[0].laps[0]), E.processLap(D.drivers[1].laps[0]));
    near(c.delta[c.delta.length - 1], c.lapDiff, 1e-3, 'final delta ' + k);
    const segs = E.lapSegments(c, E.detectCorners(c));
    near(segs.reduce((s, x) => s + x.timeDelta, 0), c.lapDiff, 1e-6, 'segments ' + k);
  });
});
