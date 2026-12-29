/* APEX UI: wires the engine (window.Apex) to the DOM. Classic script, no modules. */
(function () {
  'use strict';
  var E = window.Apex;
  var $ = function (id) { return document.getElementById(id); };
  var css = getComputedStyle(document.documentElement);
  var COL = { a: css.getPropertyValue('--a').trim() || '#ff9a2e', b: css.getPropertyValue('--b').trim() || '#36c9f0',
              grid: '#242a30', line: '#353c44', muted: '#8b949e', txt: '#e6e9ec', sel: '#f4f4f4', warn2: '#c9a6ff' };

  /* ---------- data (real or clearly labelled synthetic fallback) ---------- */
  // Each app/data/session_<key>.js registers itself in window.APEX_SESSIONS[key] (classic scripts, works over file://).
  var SESSIONS = {};
  var REG = window.APEX_SESSIONS || {};
  Object.keys(REG).forEach(function (k) { var d = REG[k]; if (d && d.drivers && d.drivers.length >= 2) SESSIONS[k] = d; });
  if (window.APEX_DATA && window.APEX_DATA.drivers) SESSIONS[String(window.APEX_DATA.meta && window.APEX_DATA.meta.session_key || 'legacy')] = window.APEX_DATA;
  var KEYS = Object.keys(SESSIONS).sort(function (p, q) { // chronological by session start, if known
    return String(SESSIONS[p].drivers[0].laps[0] && SESSIONS[p].drivers[0].laps[0].date_start).localeCompare(String(SESSIONS[q].drivers[0].laps[0] && SESSIONS[q].drivers[0].laps[0].date_start));
  });
  var DEFAULT_KEY = SESSIONS['9586'] ? '9586' : KEYS[0];
  var DATA = DEFAULT_KEY ? SESSIONS[DEFAULT_KEY] : null;
  if (!DATA || !DATA.drivers || DATA.drivers.length < 2) {
    DATA = { synthetic: true, meta: { source: 'SYNTHETIC demo generated in the browser by Apex.syntheticLap (not real data)', circuit: 'Synthetic oval', session_name: 'Synthetic' },
      drivers: [
        { number: 1, acronym: 'SYA', name: 'Synthetic A', laps: [E.syntheticLap({ lap_number: 1 }), E.syntheticLap({ lap_number: 2, kSpeed: 0.99 })] },
        { number: 2, acronym: 'SYB', name: 'Synthetic B', laps: [E.syntheticLap({ lap_number: 1, kSpeed: 0.985, corners: [[600, 95, 120], [1500, 130, 90], [2400, 72, 150]] })] }
      ] };
  }
  var processed = {}; // cache "driverIdx:lapIdx" -> processed lap
  function getLap(di, li) {
    var k = di + ':' + li;
    if (!processed[k]) processed[k] = E.processLap(DATA.drivers[di].laps[li]);
    return processed[k];
  }

  var S = { session: DEFAULT_KEY || 'synthetic', mapSide: 'a', dA: 0, lA: 0, dB: 1, lB: 0, mode: 'advantage', cursor: 0, range: null, cmp: null, corners: [], segs: [], mini: [],
            names: ['A', 'B'], pb: null, pbMode: 'time', raf: 0, last: 0, charts: {}, show: {}, selCorner: null };

  /* ---------- selectors ---------- */
  function fillDrivers(sel, val) {
    sel.innerHTML = DATA.drivers.map(function (d, i) { return '<option value="' + i + '">' + esc((d.acronym || d.number) + ' · #' + d.number + ' ' + (d.name || '')) + '</option>'; }).join('');
    sel.value = val;
  }
  function fillLaps(sel, di, val) {
    var fastest = Math.min.apply(null, DATA.drivers[di].laps.map(function (l) { return l.lap_duration; }));
    sel.innerHTML = DATA.drivers[di].laps.map(function (l, i) {
      return '<option value="' + i + '">Lap ' + l.lap_number + ' · ' + fmtLap(l.lap_duration) + (l.lap_duration === fastest ? ' ★' : '') + '</option>';
    }).join('');
    sel.value = val;
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function fmtLap(t) { var m = Math.floor(t / 60); return m + ':' + (t - m * 60).toFixed(3).padStart(6, '0'); }
  function sgn(x, n) { return (x > 0 ? '+' : x < 0 ? '−' : '±') + Math.abs(x).toFixed(n); }

  function sessionLabel(d) { var m = d.meta || {}; return (m.year || '') + ' ' + (m.circuit || m.meeting_name || '') + ' · ' + (m.session_name || '') + ' · ' + d.drivers.map(function (x) { return x.acronym; }).join(' v '); }
  function initSessionSelect() {
    var sel = $('sessionSel');
    if (DATA.synthetic) { sel.innerHTML = '<option>Synthetic demo</option>'; sel.disabled = true; return; }
    sel.innerHTML = KEYS.map(function (k) { return '<option value="' + esc(k) + '">' + esc(sessionLabel(SESSIONS[k])) + '</option>'; }).join('');
    sel.value = S.session;
    sel.onchange = function () { loadSession(this.value); };
  }
  function loadSession(key) {
    if (!SESSIONS[key]) return;
    stop(); DATA = SESSIONS[key]; S.session = key; processed = {};
    S.dA = 0; S.lA = 0; S.dB = 1; S.lB = 0; S.cursor = 0;
    $('sessionSel').value = key;
    initSelectors(); recompute();
  }
  /* First-15-seconds: pre-select the section with the largest |time delta| so the analysis panel is populated. */
  function autoSelect() {
    if (!S.segs.length) return;
    var best = 0;
    S.segs.forEach(function (s, i) { if (Math.abs(s.timeDelta) > Math.abs(S.segs[best].timeDelta)) best = i; });
    var s = S.segs[best];
    S.autoSeg = best; S.cursor = s.d0; if (S.pb) pbPosFromCursor();
    setRange(s.d0, s.d1);
  }

  function initSelectors() {
    fillDrivers($('drvA'), S.dA); fillDrivers($('drvB'), S.dB); fillLaps($('lapA'), S.dA, S.lA); fillLaps($('lapB'), S.dB, S.lB);
    $('drvA').onchange = function () { S.dA = +this.value; S.lA = 0; fillLaps($('lapA'), S.dA, 0); recompute(); };
    $('drvB').onchange = function () { S.dB = +this.value; S.lB = 0; fillLaps($('lapB'), S.dB, 0); recompute(); };
    $('lapA').onchange = function () { S.lA = +this.value; recompute(); };
    $('lapB').onchange = function () { S.lB = +this.value; recompute(); };
    $('swap').onclick = function () {
      var d = S.dA, l = S.lA; S.dA = S.dB; S.lA = S.lB; S.dB = d; S.lB = l;
      fillDrivers($('drvA'), S.dA); fillDrivers($('drvB'), S.dB); fillLaps($('lapA'), S.dA, S.lA); fillLaps($('lapB'), S.dB, S.lB); recompute();
    };
  }

  /* ---------- compute ---------- */
  function recompute() {
    var A = getLap(S.dA, S.lA), B = getLap(S.dB, S.lB);
    var da = DATA.drivers[S.dA], db = DATA.drivers[S.dB];
    S.names = [(da.acronym || 'A') + ' L' + A.lap_number, (db.acronym || 'B') + ' L' + B.lap_number];
    if (S.names[0] === S.names[1]) S.names = ['A ' + S.names[0], 'B ' + S.names[1]];
    S.cmp = E.compare(A, B, { step: 5 });
    S.corners = E.detectCorners(S.cmp);
    S.segs = E.lapSegments(S.cmp, S.corners);
    S.mini = E.miniSegments(S.cmp, 50);
    S.rot = E.bestRotation(S.cmp.a.x, S.cmp.a.y, 4 / 3);
    var rawA = da.laps[S.lA], rawB = db.laps[S.lB];
    S.sec = E.sectorCompare(rawA, rawB);
    S.secD = S.sec ? E.sectorBoundaries(S.cmp, 'a', rawA.sectors) : null;
    S.tb = [E.theoreticalBest(da.laps), E.theoreticalBest(db.laps)];
    S.autoSeg = null;
    S.range = null; S.selCorner = null; S.cursor = Math.min(S.cursor, S.cmp.length);
    stop();
    S.pb = E.createPlayback(S.pbMode === 'time' ? Math.max(S.cmp.lapA, S.cmp.lapB) : S.cmp.length, S.pbMode);
    S.pb.rate = +$('pbRate').value || 1; pbPosFromCursor(); renderStatic(); autoSelect(); drawAll();
  }

  /* ---------- side panel ---------- */
  function renderStatic() {
    var c = S.cmp, n = S.names;
    $('times').innerHTML =
      '<div class="tcard a"><div class="lbl">' + esc(n[0]) + '</div><div class="t">' + fmtLap(c.lapA) + '</div></div>' +
      '<div class="tcard b"><div class="lbl">' + esc(n[1]) + '</div><div class="t">' + fmtLap(c.lapB) + '</div></div>' +
      '<div class="tcard d"><div class="lbl">Lap delta (A − B) · negative = A quicker</div><div class="t">' + sgn(c.lapDiff, 3) + ' s</div>' +
      '<div class="muted small mono">Final aligned Δ ' + sgn(c.delta[c.delta.length - 1], 4) + ' s · residual ' + c.residual.toExponential(1) + ' s (tolerance 1 ms)<br>' +
      'Integrated length A ' + c.rawLengthA.toFixed(1) + ' m · B ' + c.rawLengthB.toFixed(1) + ' m → common ' + c.length.toFixed(1) + ' m</div></div>';
    $('cornerList').innerHTML = S.corners.map(function (k, i) {
      var s = E.analyzeSegment(c, k.i0, k.i1);
      return '<li><button type="button" data-c="' + i + '" aria-pressed="false" title="' + esc(k.label) + '"><span>' + k.id + ' <span class="muted">@' + k.dApex.toFixed(0) + ' m</span></span><span>' +
        s.a.min.toFixed(0) + '/' + s.b.min.toFixed(0) + ' km/h</span><span class="' + (s.timeDelta < 0 ? 'va' : 'vb') + '">' + sgn(s.timeDelta, 3) + '</span></button></li>';
    }).join('') || '<li class="muted">No corners above the prominence threshold.</li>';
    Array.prototype.forEach.call($('cornerList').querySelectorAll('button'), function (b) {
      b.onclick = function () { selectCorner(+b.getAttribute('data-c')); };
    });
    var ranked = S.segs.map(function (s, i) { return { s: s, i: i }; }).sort(function (p, q) { return p.s.timeDelta - q.s.timeDelta; });
    var maxAbs = Math.max.apply(null, S.segs.map(function (s) { return Math.abs(s.timeDelta); })) || 1;
    $('ranking').innerHTML = ranked.map(function (r) {
      var s = r.s, w = Math.round(60 * Math.abs(s.timeDelta) / maxAbs);
      return '<li><button type="button" data-r="' + r.i + '"><span>' + esc(s.name.replace('Section from ', '')) + ' <span class="muted">' + s.d0.toFixed(0) + '–' + s.d1.toFixed(0) + '</span></span><span class="' + (s.timeDelta < 0 ? 'va' : 'vb') + '">' +
        sgn(s.timeDelta, 3) + '<i class="bar" style="width:' + w + 'px;background:' + (s.timeDelta < 0 ? COL.a : COL.b) + '"></i></span></button></li>';
    }).join('');
    Array.prototype.forEach.call($('ranking').querySelectorAll('button'), function (b) {
      b.onclick = function () { var s = S.segs[+b.getAttribute('data-r')]; setRange(s.d0, s.d1); };
    });
    renderSectors();
    $('insights').innerHTML = E.insights(c, S.corners, n).map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('');
    var m = DATA.meta || {};
    $('badge').className = 'badge ' + (DATA.synthetic ? 'synth' : 'real');
    $('badge').textContent = DATA.synthetic ? 'SYNTHETIC DEMO DATA' : 'REAL DATA · OPENF1';
    $('sessionInfo').textContent = DATA.synthetic ? 'Synthetic circuit — not real telemetry' :
      ((m.meeting_name || '') + ' · session_key ' + m.session_key);
    $('sessionInfo').title = (m.year + ' ' + (m.meeting_name || '') + ' · ' + m.session_name + ' · ' + (m.circuit || '') + ' · session_key ' + m.session_key + ' · meeting_key ' + m.meeting_key);
    $('prov').innerHTML = DATA.synthetic ? '<p>This is generated demo data, not a real session.</p>' :
      '<p>Source: ' + esc(m.source) + ' (<span class="mono">' + esc(m.source_url) + '</span>), retrieved ' + esc(m.retrieved) + '. Session key ' + m.session_key + ', meeting key ' + m.meeting_key + '.</p>' +
      '<p>car_data is sampled at roughly 3.7 Hz and location at roughly 4 Hz; both are interpolated onto a 5 m grid, so short events (brake onset, gear shifts) are located only to within a few tens of metres. This is public timing-feed data, not team telemetry. Position units are unspecified by the source; in this lap they measure ≈ ' +
      (c.pathUnitsA / c.rawLengthA).toFixed(2) + ' units per integrated metre. Corner labels are automatic estimates, not official turn numbers; chicane parts are split using the heading change of the position trace. ' +
      'Sector times are OpenF1\'s official duration_sector_1/2/3; sector boundaries on the map are placed where lap A\'s own clock reaches each sector time, so they are approximate (±1 sample). ' +
      'APEX uses its own amber (A) / cyan (B) accent colours for every session, not team branding.</p>';
    renderSection();
  }

  function renderSectors() {
    var box = $('sectorBox'), sc = S.sec, n = S.names;
    if (!sc) { box.innerHTML = '<p class="muted small">Sector times are not available for this lap pair.</p>'; return; }
    var rows = [0, 1, 2].map(function (k) {
      return '<tr><td><button type="button" class="linkbtn plain" data-s="' + k + '">S' + (k + 1) + '</button></td><td>' + sc.a[k].toFixed(3) + '</td><td>' + sc.b[k].toFixed(3) + '</td><td class="' + (sc.delta[k] < 0 ? 'va' : 'vb') + '">' + sgn(sc.delta[k], 3) + '</td></tr>';
    }).join('');
    var tbRow = function (t, cls, name) {
      return t ? '<tr><td>' + esc(name) + '</td><td colspan="2" class="' + cls + '">' + t.total.toFixed(3) + ' s</td><td>' + sgn(-t.gain, 3) + '</td></tr>' : '';
    };
    box.innerHTML = '<table><thead><tr><th scope="col">Sector</th><th scope="col" class="va">' + esc(n[0]) + '</th><th scope="col" class="vb">' + esc(n[1]) + '</th><th scope="col">Δ A − B</th></tr></thead><tbody>' + rows +
      '<tr><td>Sum of sectors</td><td>' + sc.sumA.toFixed(3) + '</td><td>' + sc.sumB.toFixed(3) + '</td><td class="' + (sc.sumDelta < 0 ? 'va' : 'vb') + '">' + sgn(sc.sumDelta, 3) + '</td></tr></tbody></table>' +
      '<table class="tb"><thead><tr><th scope="col">Theoretical best*</th><th scope="col" colspan="2">sum of best sectors</th><th scope="col">vs best lap</th></tr></thead><tbody>' +
      tbRow(S.tb[0], 'va', DATA.drivers[S.dA].acronym || 'A') + (S.dB !== S.dA ? tbRow(S.tb[1], 'vb', DATA.drivers[S.dB].acronym || 'B') : '') + '</tbody></table>' +
      '<p class="muted small">*Theoretical: best S1 + S2 + S3 from the ' + (S.tb[0] ? S.tb[0].lapsUsed : 0) + ' cached laps per driver, not a lap anyone drove; more laps could lower it. Click S1–S3 to select that sector.</p>';
    Array.prototype.forEach.call(box.querySelectorAll('button[data-s]'), function (b) {
      b.onclick = function () { var k = +b.getAttribute('data-s'), d = [0].concat(S.secD, [S.cmp.length]); setRange(d[k], d[k + 1]); };
    });
  }

  function selectCorner(i) {
    var k = S.corners[i]; S.selCorner = i;
    Array.prototype.forEach.call($('cornerList').querySelectorAll('button'), function (b) { b.setAttribute('aria-pressed', String(+b.getAttribute('data-c') === i)); });
    S.cursor = k.dApex; if (S.pb) pbPosFromCursor(); setRange(k.d0, k.d1, true);
  }
  function setRange(d0, d1, keepCorner) {
    if (!keepCorner) { S.selCorner = null; Array.prototype.forEach.call($('cornerList').querySelectorAll('button'), function (b) { b.setAttribute('aria-pressed', 'false'); }); }
    S.range = [Math.min(d0, d1), Math.max(d0, d1)]; renderSection(); markRanking(); drawAll();
  }

  function markRanking() {
    Array.prototype.forEach.call($('ranking').querySelectorAll('button'), function (b) {
      var s = S.segs[+b.getAttribute('data-r')], on = !!(S.range && s && Math.abs(s.d0 - S.range[0]) < 1e-6 && Math.abs(s.d1 - S.range[1]) < 1e-6);
      b.setAttribute('aria-pressed', String(on));
    });
  }
  function renderSection() {
    var c = S.cmp, box = $('sectionBox');
    if (!S.range || S.range[1] - S.range[0] < c.step) { box.innerHTML = '<p class="muted small">Select a detected corner, a ranked section, or drag across a chart to analyse a distance range.</p>'; return; }
    var s = E.analyzeSegment(c, E.indexAtDistance(c, S.range[0]), E.indexAtDistance(c, S.range[1]));
    var title = S.selCorner !== null ? S.corners[S.selCorner].label : 'Manual range';
    if (S.selCorner === null && S.autoSeg !== null && S.autoSeg !== undefined && S.segs[S.autoSeg] && S.segs[S.autoSeg].d0 === S.range[0] && S.segs[S.autoSeg].d1 === S.range[1]) title = 'Largest time difference: ' + S.segs[S.autoSeg].name + ' (auto-selected)';
    function m(v) { return v === null ? '—' : v.toFixed(0) + ' m'; }
    var rows = [['Entry speed', s.a.entry.toFixed(1), s.b.entry.toFixed(1), 'km/h'], ['Minimum speed', s.a.min.toFixed(1), s.b.min.toFixed(1), 'km/h'],
      ['Min speed at', m(s.a.minAt), m(s.b.minAt), ''], ['Exit speed', s.a.exit.toFixed(1), s.b.exit.toFixed(1), 'km/h'],
      ['Braking start', m(s.a.brakeStart), m(s.b.brakeStart), ''], ['Brake release', m(s.a.brakeRelease), m(s.b.brakeRelease), ''],
      ['Throttle ≥95%', m(s.a.throttleRecovery), m(s.b.throttleRecovery), ''], ['Time in section', s.a.time.toFixed(3), s.b.time.toFixed(3), 's']];
    box.innerHTML = '<p class="small"><b>' + esc(title) + '</b> <span class="mono muted">' + s.d0.toFixed(0) + '–' + s.d1.toFixed(0) + ' m · ' + s.length.toFixed(0) + ' m</span></p>' +
      '<table><thead><tr><th scope="col">Metric</th><th scope="col" class="va">' + esc(S.names[0]) + '</th><th scope="col" class="vb">' + esc(S.names[1]) + '</th><th scope="col">unit</th></tr></thead><tbody>' +
      rows.map(function (r) { return '<tr><td>' + r[0] + '</td><td>' + r[1] + '</td><td>' + r[2] + '</td><td>' + r[3] + '</td></tr>'; }).join('') +
      '<tr><td>Time gained/lost (A − B)</td><td colspan="2" class="' + (s.timeDelta < 0 ? 'va' : 'vb') + '">' + sgn(s.timeDelta, 3) + '</td><td>s</td></tr>' +
      '<tr><td>Max speed diff (A − B)</td><td colspan="2">' + sgn(s.maxSpeedDiff, 1) + ' @ ' + s.maxSpeedDiffAt.toFixed(0) + ' m</td><td>km/h</td></tr></tbody></table>' +
      '<p class="muted small">Brake points are the first/last 5 m grid cells with the brake flag on; with ~3.7 Hz source data they are uncertain by roughly ±20 m at high speed.</p>';
  }

  /* ---------- canvas helpers ---------- */
  function fitCanvas(cv) {
    var r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    var w = Math.max(10, Math.round(r.width)), h = Math.max(10, Math.round(r.height));
    if (cv.width !== w * dpr || cv.height !== h * dpr) { cv.width = w * dpr; cv.height = h * dpr; }
    var ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx: ctx, w: w, h: h };
  }
  function ramp(t) { // dark blue -> teal -> yellow -> red, for speed/throttle
    t = Math.max(0, Math.min(1, t));
    var stops = [[40, 60, 140], [30, 170, 170], [240, 210, 70], [235, 70, 50]];
    var f = t * 3, i = Math.min(2, Math.floor(f)), u = f - i, a = stops[i], b = stops[i + 1];
    return 'rgb(' + Math.round(a[0] + (b[0] - a[0]) * u) + ',' + Math.round(a[1] + (b[1] - a[1]) * u) + ',' + Math.round(a[2] + (b[2] - a[2]) * u) + ')';
  }

  /* ---------- map ---------- */
  function carDistances() {
    var c = S.cmp;
    if (S.pbMode === 'time' && S.pb) {
      var t = S.pb.pos;
      return { a: E.distanceAtTime(c, 'a', Math.min(t, c.lapA)), b: E.distanceAtTime(c, 'b', Math.min(t, c.lapB)), t: t };
    }
    return { a: S.cursor, b: S.cursor };
  }
  function drawMap() {
    var cv = $('map'), f = fitCanvas(cv), ctx = f.ctx, c = S.cmp;
    ctx.clearRect(0, 0, f.w, f.h);
    var tf = E.fitTransform(c.a.x, c.a.y, f.w, f.h, 36, S.rot); S.tf = tf;
    var P = c.d.map(function (_, i) { return tf(c.a.x[i], c.a.y[i]); });
    function path(i0, i1, off) {
      ctx.beginPath();
      for (var i = i0; i <= i1; i++) {
        var p = P[i];
        if (off) { var q = P[Math.min(P.length - 1, i + 1)], o = P[Math.max(0, i - 1)], dx = q[0] - o[0], dy = q[1] - o[1], L = Math.hypot(dx, dy) || 1; p = [p[0] - dy / L * off, p[1] + dx / L * off]; }
        if (i === i0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]);
      }
      ctx.stroke();
    }
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = '#2b3138'; ctx.lineWidth = 14; path(0, P.length - 1);
    var lw = 6, i, n = P.length;
    if (S.mode === 'advantage') {
      var mx = Math.max.apply(null, S.mini.map(function (m) { return Math.abs(m.gain); })) || 1;
      S.mini.forEach(function (m) {
        ctx.globalAlpha = 0.35 + 0.65 * Math.min(1, Math.abs(m.gain) / mx);
        ctx.strokeStyle = m.gain < 0 ? COL.a : m.gain > 0 ? COL.b : COL.muted; ctx.lineWidth = lw; path(m.i0, m.i1);
      });
      ctx.globalAlpha = 1;
    } else if (S.mode === 'speed' || S.mode === 'throttle') {
      var ch = c[S.mapSide][S.mode], lo = Math.min.apply(null, ch), hi = Math.max.apply(null, ch);
      for (i = 0; i < n - 1; i += 2) { ctx.strokeStyle = ramp((ch[i] - lo) / (hi - lo || 1)); ctx.lineWidth = lw; path(i, Math.min(n - 1, i + 2)); }
    } else if (S.mode === 'braking') {
      ctx.strokeStyle = '#3a424b'; ctx.lineWidth = 3; path(0, n - 1);
      [['a', -4], ['b', 4]].forEach(function (sd) {
        ctx.strokeStyle = COL[sd[0]]; ctx.lineWidth = 3.5;
        for (i = 0; i < n - 1; i++) if (c[sd[0]].brake[i] > 0) { var j = i; while (j < n - 1 && c[sd[0]].brake[j] > 0) j++; path(i, j, sd[1]); i = j; }
      });
    } else if (S.mode === 'comparison') {
      // Offset traces: A drawn on the left of the racing line, B on the right; width encodes speed.
      [['a', -5], ['b', 5]].forEach(function (sd) {
        for (i = 0; i < n - 1; i += 2) { ctx.strokeStyle = COL[sd[0]]; ctx.lineWidth = 1 + 3.5 * (c[sd[0]].speed[i] / 350); path(i, Math.min(n - 1, i + 2), sd[1]); }
      });
    }
    // selected segment
    if (S.range) {
      ctx.strokeStyle = 'rgba(244,244,244,.85)'; ctx.lineWidth = 16; ctx.globalAlpha = 0.22;
      path(E.indexAtDistance(c, S.range[0]), E.indexAtDistance(c, S.range[1])); ctx.globalAlpha = 1;
    }
    // official sector boundaries (where lap A's clock reaches the sector times)
    if (S.secD) S.secD.forEach(function (dd, k) {
      var j = E.indexAtDistance(c, dd), pj = P[j], pq = P[Math.min(n - 1, j + 1)], sx = pq[0] - pj[0], sy = pq[1] - pj[1], sl = Math.hypot(sx, sy) || 1, ux = -sy / sl, uy = sx / sl;
      ctx.strokeStyle = COL.warn2; ctx.lineWidth = 2; ctx.setLineDash([3, 2]); ctx.beginPath(); ctx.moveTo(pj[0] - ux * 10, pj[1] - uy * 10); ctx.lineTo(pj[0] + ux * 10, pj[1] + uy * 10); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = COL.warn2; ctx.font = '10px ' + css.getPropertyValue('--mono'); ctx.fillText('S' + (k + 1) + '|S' + (k + 2), pj[0] + ux * 13 - 10, pj[1] + uy * 13 + 4);
    });
    // start/finish line (perpendicular to direction at d=0)
    var p0 = P[0], p1 = P[2], dx = p1[0] - p0[0], dy = p1[1] - p0[1], L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
    ctx.strokeStyle = COL.txt; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(p0[0] - nx * 12, p0[1] - ny * 12); ctx.lineTo(p0[0] + nx * 12, p0[1] + ny * 12); ctx.stroke();
    ctx.fillStyle = COL.txt; ctx.font = '10px ' + css.getPropertyValue('--mono'); ctx.fillText('S/F', p0[0] + nx * 16 - 8, p0[1] + ny * 16 + 4);
    // direction arrow ~150 m after the line
    var ia = E.indexAtDistance(c, 150), q0 = P[ia], q1 = P[ia + 3] || P[ia];
    var ang = Math.atan2(q1[1] - q0[1], q1[0] - q0[0]), ax = q0[0] - nx * 22, ay = q0[1] - ny * 22;
    ctx.save(); ctx.translate(ax, ay); ctx.rotate(ang); ctx.fillStyle = COL.warn || '#ffd166';
    ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(-6, -6); ctx.lineTo(-2, 0); ctx.lineTo(-6, 6); ctx.closePath(); ctx.fillStyle = '#ffd166'; ctx.fill(); ctx.restore();
    // distance markers every 500 m
    ctx.fillStyle = COL.muted; ctx.font = '9.5px ' + css.getPropertyValue('--mono');
    for (var d = 500; d < c.length; d += 500) {
      var k = E.indexAtDistance(c, d), pk = P[k], pn = P[Math.min(n - 1, k + 1)], ddx = pn[0] - pk[0], ddy = pn[1] - pk[1], LL = Math.hypot(ddx, ddy) || 1;
      var ox = ddy / LL, oy = -ddx / LL;
      ctx.strokeStyle = COL.muted; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(pk[0] + ox * 8, pk[1] + oy * 8); ctx.lineTo(pk[0] + ox * 13, pk[1] + oy * 13); ctx.stroke();
      ctx.fillText((d / 1000).toFixed(1) + 'k', pk[0] + ox * 15 - 8, pk[1] + oy * 15 + 3);
    }
    // corner labels
    ctx.fillStyle = '#c9d1d9'; ctx.font = 'bold 10px ' + css.getPropertyValue('--mono');
    var placed = []; // simple label de-collision: try offsets on both sides of the track, farther out each time
    S.corners.forEach(function (k) { var p = P[k.apex], pn2 = P[Math.min(n - 1, k.apex + 1)], ex = pn2[0] - p[0], ey = pn2[1] - p[1], le = Math.hypot(ex, ey) || 1, tries = [20, -20, 34, -34, 48, -48], lx = 0, ly = 0;
      for (var t = 0; t < tries.length; t++) { lx = p[0] - ey / le * tries[t] - 7; ly = p[1] + ex / le * tries[t] + 4; if (!placed.some(function (q) { return Math.abs(q[0] - lx) < 18 && Math.abs(q[1] - ly) < 12; })) break; }
      placed.push([lx, ly]); ctx.fillText(k.id, lx, ly); });
    // cursor ring + cars
    var cd = carDistances();
    // All markers sit on the drawn reference line (lap A's path) at their own distance, so the ring and the
    // dots never disagree. Dots are nudged sideways (A left, B right) so they stay visible when level.
    function onLine(d, off) {
      var j = E.indexAtDistance(c, d), pj = P[j], pq = P[Math.min(n - 1, j + 1)], po = P[Math.max(0, j - 1)], sx = pq[0] - po[0], sy = pq[1] - po[1], sl = Math.hypot(sx, sy) || 1;
      return [pj[0] - sy / sl * off, pj[1] + sx / sl * off];
    }
    var pc = onLine(S.cursor, 0);
    ctx.strokeStyle = COL.sel; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(pc[0], pc[1], 12, 0, 7); ctx.stroke();
    [['b', cd.b, 4], ['a', cd.a, -4]].forEach(function (s) {
      var p = onLine(s[1], s[2]);
      ctx.fillStyle = COL[s[0]]; ctx.strokeStyle = '#0c0e10'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(p[0], p[1], 6, 0, 7); ctx.fill(); ctx.stroke();
    });
    // scale caption
    ctx.fillStyle = COL.muted; ctx.font = '10px ' + css.getPropertyValue('--mono');
    ctx.fillText('lap length ' + c.length.toFixed(0) + ' m · ticks every 500 m', 8, f.h - 8);
    renderLegend();
  }
  function ptArr(p) { return [p.x, p.y]; }
  function renderLegend() {
    var n = S.names, h = '';
    if (S.mode === 'advantage') h = '<span><i style="background:' + COL.a + '"></i>' + esc(n[0]) + ' gains in 50 m mini-segment</span><span><i style="background:' + COL.b + '"></i>' + esc(n[1]) + ' gains</span><span>opacity ∝ size of gain</span>';
    else if (S.mode === 'speed' || S.mode === 'throttle') h = '<span><i style="background:linear-gradient(90deg,' + ramp(0) + ',' + ramp(.5) + ',' + ramp(1) + ')"></i>' + (S.mode === 'speed' ? 'Speed' : 'Throttle') + ' low → high, lap ' + esc(n[S.mapSide === 'b' ? 1 : 0]) + ' (toggle A/B or press A / B)</span>';
    else if (S.mode === 'braking') h = '<span><i style="background:' + COL.a + '"></i>' + esc(n[0]) + ' brake on (inside)</span><span><i style="background:' + COL.b + '"></i>' + esc(n[1]) + ' brake on (outside)</span>';
    else h = '<span><i style="background:' + COL.a + '"></i>' + esc(n[0]) + ' (left offset)</span><span><i style="background:' + COL.b + '"></i>' + esc(n[1]) + ' (right offset)</span><span>line width ∝ speed</span>';
    h += '<span><i style="background:' + COL.sel + ';height:2px"></i>selected section / cursor ring (in time mode = car A)</span><span><i style="background:#ffd166"></i>racing direction</span>' +
      (S.secD ? '<span><i style="background:' + COL.warn2 + '"></i>official sector boundary (approx.)</span>' : '');
    $('legend').innerHTML = h;
  }

  /* ---------- charts ---------- */
  var CHARTS = [
    { key: 'speed', title: 'Speed', unit: 'km/h', dp: 1 },
    { key: 'delta', title: 'Cumulative delta A − B', unit: 's', dp: 3 },
    { key: 'throttle', title: 'Throttle', unit: '%', dp: 0 },
    { key: 'brake', title: 'Brake', unit: '', dp: 0 },
    { key: 'gear', title: 'Gear', unit: '', dp: 0 },
    { key: 'rpm', title: 'RPM', unit: 'rpm', dp: 0 }
  ];
  function buildCharts() {
    var stack = $('chartStack'), tg = $('toggles');
    CHARTS.forEach(function (ch) {
      S.show[ch.key] = true;
      var el = document.createElement('div'); el.className = 'chart' + (ch.key === 'delta' ? ' delta' : '');
      el.innerHTML = '<header><b id="h_' + ch.key + '">' + ch.title + (ch.unit ? ' <span class="muted">(' + ch.unit + ')</span>' : '') + '</b><span class="vals mono" id="v_' + ch.key + '"></span></header>' +
        '<canvas tabindex="0" aria-labelledby="h_' + ch.key + '" role="img"></canvas>';
      stack.appendChild(el);
      var cv = el.querySelector('canvas'); S.charts[ch.key] = { el: el, cv: cv, def: ch };
      bindChart(cv);
      var lab = document.createElement('label');
      lab.innerHTML = '<input type="checkbox" checked> ' + ch.title.split(' ')[0];
      lab.querySelector('input').onchange = function () { S.show[ch.key] = this.checked; el.hidden = !this.checked; drawAll(); };
      tg.appendChild(lab);
    });
  }
  function series(key) {
    var c = S.cmp;
    if (key === 'delta') return [c.delta];
    return [c.a[key], c.b[key]];
  }
  var PAD = { l: 44, r: 8, t: 6, b: 16 };
  function xOf(d, w) { return PAD.l + (w - PAD.l - PAD.r) * d / S.cmp.length; }
  function dOf(x, w) { return Math.max(0, Math.min(S.cmp.length, (x - PAD.l) / (w - PAD.l - PAD.r) * S.cmp.length)); }
  function drawChart(key) {
    var o = S.charts[key]; if (!S.show[key]) return;
    var f = fitCanvas(o.cv), ctx = f.ctx, w = f.w, h = f.h, c = S.cmp, ss = series(key);
    ctx.clearRect(0, 0, w, h);
    var lo = Infinity, hi = -Infinity;
    ss.forEach(function (s) { s.forEach(function (v) { if (v < lo) lo = v; if (v > hi) hi = v; }); });
    if (key === 'delta') { var m = Math.max(Math.abs(lo), Math.abs(hi), 0.01); lo = -m; hi = m; }
    if (key === 'throttle' || key === 'brake') { lo = 0; hi = 100; }
    var pad = (hi - lo) * 0.08 || 1; lo -= pad; hi += pad;
    var yOf = function (v) { return PAD.t + (h - PAD.t - PAD.b) * (1 - (v - lo) / (hi - lo)); };
    // range shading
    if (S.range) { ctx.fillStyle = 'rgba(244,244,244,.08)'; var x0 = xOf(S.range[0], w), x1 = xOf(S.range[1], w); ctx.fillRect(x0, PAD.t, x1 - x0, h - PAD.t - PAD.b); }
    // grid
    ctx.strokeStyle = COL.grid; ctx.lineWidth = 1; ctx.fillStyle = COL.muted; ctx.font = '9.5px ' + css.getPropertyValue('--mono');
    for (var g = 0; g <= 4; g++) { var v = lo + (hi - lo) * g / 4, y = Math.round(yOf(v)) + 0.5; ctx.beginPath(); ctx.moveTo(PAD.l, y); ctx.lineTo(w - PAD.r, y); ctx.stroke(); ctx.fillText(v.toFixed(key === 'delta' ? 2 : 0), 2, y + 3); }
    for (var d = 0; d <= c.length; d += 500) { var xx = Math.round(xOf(d, w)) + 0.5; ctx.beginPath(); ctx.moveTo(xx, PAD.t); ctx.lineTo(xx, h - PAD.b); ctx.stroke(); if (d % 1000 === 0) ctx.fillText((d / 1000) + 'k', xx - 6, h - 3); }
    if (key === 'speed') { ctx.fillStyle = '#c9d1d9'; var lastX = -1e9, row = 0; S.corners.forEach(function (k) { var x = xOf(k.dApex, w) - 6; row = (x - lastX < 18) ? (row + 1) % 2 : 0; lastX = x; ctx.fillText(k.id, x, h - PAD.b - 3 - row * 11); }); }
    if (key === 'delta') { ctx.strokeStyle = COL.line; ctx.beginPath(); ctx.moveTo(PAD.l, yOf(0)); ctx.lineTo(w - PAD.r, yOf(0)); ctx.stroke();
      ctx.fillStyle = COL.a; ctx.fillText('▼ A ahead', w - 70, h - PAD.b - 3); ctx.fillStyle = COL.b; ctx.fillText('▲ B ahead', w - 70, PAD.t + 9); }
    // traces (downsampled for drawing only)
    var idx = E.downsampleIdx(c.d.length, Math.max(50, Math.floor(w)));
    var cols = key === 'delta' ? ['#e6e9ec'] : [COL.b, COL.a];
    var order = key === 'delta' ? [0] : [1, 0];
    order.forEach(function (si, k) {
      var s = ss[si]; ctx.strokeStyle = cols[k]; ctx.lineWidth = 1.5; ctx.beginPath();
      var discrete = key === 'gear' || key === 'brake';
      idx.forEach(function (i, j) { var x = xOf(c.d[i], w), y = yOf(s[i]); if (!j) ctx.moveTo(x, y); else { if (discrete) ctx.lineTo(x, yOf(s[idx[j - 1]])); ctx.lineTo(x, y); } });
      ctx.stroke();
    });
    // cursor(s)
    var cd = carDistances();
    ctx.strokeStyle = COL.sel; ctx.lineWidth = 1; var cx = Math.round(xOf(S.cursor, w)) + 0.5;
    ctx.beginPath(); ctx.moveTo(cx, PAD.t); ctx.lineTo(cx, h - PAD.b); ctx.stroke();
    if (cd.t !== undefined) { ctx.setLineDash([3, 3]); ctx.strokeStyle = COL.b; var bx = xOf(cd.b, w); ctx.beginPath(); ctx.moveTo(bx, PAD.t); ctx.lineTo(bx, h - PAD.b); ctx.stroke(); ctx.setLineDash([]); }
    // header values
    var def = o.def, el = $('v_' + key), dd = S.cursor;
    if (key === 'delta') { var dv = E.valueAt(c, 'a', 't', dd) - E.valueAt(c, 'b', 't', dd); el.innerHTML = '<span>' + dd.toFixed(0) + ' m</span><span>Δ ' + sgn(dv, 3) + ' s</span>'; }
    else {
      var disc = key === 'gear' || key === 'brake' || key === 'drs';
      var va = disc ? c.a[key][E.indexAtDistance(c, dd)] : E.valueAt(c, 'a', key, dd), vb = disc ? c.b[key][E.indexAtDistance(c, dd)] : E.valueAt(c, 'b', key, dd);
      el.innerHTML = '<span class="va">A ' + va.toFixed(def.dp) + '</span><span class="vb">B ' + vb.toFixed(def.dp) + '</span><span>Δ ' + sgn(va - vb, def.dp) + (def.unit ? ' ' + def.unit : '') + '</span>';
    }
    o.cv.setAttribute('aria-label', def.title + ' versus distance. Cursor at ' + dd.toFixed(0) + ' m. ' + el.textContent);
  }
  function bindChart(cv) {
    var drag = null;
    function d(ev) { var r = cv.getBoundingClientRect(); return dOf(ev.clientX - r.left, r.width); }
    cv.addEventListener('pointerdown', function (ev) { cv.setPointerCapture(ev.pointerId); drag = { d0: d(ev), x0: ev.clientX, moved: false }; });
    cv.addEventListener('pointermove', function (ev) {
      var dd = d(ev);
      if (drag && Math.abs(ev.clientX - drag.x0) > 4) { drag.moved = true; S.selCorner = null; S.range = [Math.min(drag.d0, dd), Math.max(drag.d0, dd)]; }
      if (!S.pb.playing) setCursor(dd);
    });
    cv.addEventListener('pointerup', function () { if (drag && drag.moved) setRange(S.range[0], S.range[1]); drag = null; });
    cv.addEventListener('keydown', function (ev) {
      var st = ev.shiftKey ? 100 : 10;
      if (ev.key === 'ArrowRight') setCursor(Math.min(S.cmp.length, S.cursor + st)); else if (ev.key === 'ArrowLeft') setCursor(Math.max(0, S.cursor - st)); else return;
      ev.preventDefault();
    });
  }

  function drawCursorBox() {
    var c = S.cmp, cd = carDistances(), d = S.cursor;
    var ta = E.valueAt(c, 'a', 't', d), tb = E.valueAt(c, 'b', 't', d);
    var h = '<div>Cursor <b>' + d.toFixed(0) + ' m</b> · t<sub>A</sub> ' + ta.toFixed(3) + ' s · t<sub>B</sub> ' + tb.toFixed(3) + ' s · Δ ' + sgn(ta - tb, 3) + ' s</div>';
    if (cd.t !== undefined) h += '<div>Time mode t = ' + cd.t.toFixed(2) + ' s · A at ' + cd.a.toFixed(0) + ' m · B at ' + cd.b.toFixed(0) + ' m · gap ' + sgn(cd.a - cd.b, 0) + ' m</div>';
    $('cursorBox').innerHTML = h;
  }

  var pending = false;
  function drawAll() {
    if (pending) return; pending = true;
    requestAnimationFrame(function () { pending = false; drawMap(); CHARTS.forEach(function (ch) { drawChart(ch.key); }); drawCursorBox(); pbStatus(); });
  }

  /* ---------- playback ---------- */
  function pbStatus() {
    var pb = S.pb; if (!pb) return;
    $('pbStatus').textContent = (pb.mode === 'time' ? 'TIME ' + pb.pos.toFixed(2) + ' / ' + pb.end.toFixed(2) + ' s' : 'DIST ' + pb.pos.toFixed(0) + ' / ' + pb.end.toFixed(0) + ' m') + (pb.playing ? ' ▶' : '');
    $('pbPlay').textContent = pb.playing ? '❚❚' : '▶'; $('pbPlay').setAttribute('aria-label', pb.playing ? 'Pause' : 'Play');
  }
  function syncCursorFromPb() {
    S.cursor = S.pb.mode === 'time' ? E.distanceAtTime(S.cmp, 'a', Math.min(S.pb.pos, S.cmp.lapA)) : S.pb.pos;
  }
  function tick(ts) {
    var dt = S.last ? (ts - S.last) / 1000 : 0; S.last = ts;
    E.advance(S.pb, Math.min(dt, 0.1)); syncCursorFromPb(); drawAll();
    if (S.pb.playing) S.raf = requestAnimationFrame(tick); else { S.raf = 0; S.last = 0; }
  }
  function play() { if (S.pb.pos >= S.pb.end) S.pb.pos = 0; S.pb.playing = true; S.last = 0; if (!S.raf) S.raf = requestAnimationFrame(tick); drawAll(); }
  function stop() { if (S.pb) S.pb.playing = false; if (S.raf) cancelAnimationFrame(S.raf); S.raf = 0; S.last = 0; }
  function setCursor(d) { S.cursor = d; if (S.pb) pbPosFromCursor(); drawAll(); }
  function pbPosFromCursor() { S.pb.pos = S.pb.mode === 'time' ? E.valueAt(S.cmp, 'a', 't', S.cursor) : S.cursor; }
  function initPlayback() {
    $('pbPlay').onclick = function () { if (S.pb.playing) { stop(); drawAll(); } else { pbPosFromCursor(); play(); } };
    $('pbRestart').onclick = function () { stop(); S.pb.pos = 0; syncCursorFromPb(); drawAll(); };
    function step(sign) { stop(); pbPosFromCursor(); S.pb.pos = Math.max(0, Math.min(S.pb.end, S.pb.pos + sign * (S.pb.mode === 'time' ? 0.5 : 25))); syncCursorFromPb(); drawAll(); }
    $('pbBack').onclick = function () { step(-1); };
    $('pbFwd').onclick = function () { step(1); };
    function seg(dir) {
      if (!S.corners.length) return;
      var cur = S.selCorner === null ? -1 : S.selCorner, i;
      if (S.selCorner === null) { i = dir > 0 ? S.corners.findIndex(function (k) { return k.dApex > S.cursor + 1; }) : -1; if (dir < 0) for (var j = S.corners.length - 1; j >= 0; j--) if (S.corners[j].dApex < S.cursor - 1) { i = j; break; } }
      else i = cur + dir;
      if (i < 0 || i >= S.corners.length) i = dir > 0 ? 0 : S.corners.length - 1;
      stop(); selectCorner(i); pbPosFromCursor();
    }
    S.seg = seg; S.step = step;
    $('pbPrevSeg').onclick = function () { seg(-1); };
    $('pbNextSeg').onclick = function () { seg(1); };
    $('pbRate').onchange = function () { S.pb.rate = +this.value; };
    radio($('pbModes'), 'data-pb', function (v) {
      stop(); S.pbMode = v; S.pb = E.createPlayback(v === 'time' ? Math.max(S.cmp.lapA, S.cmp.lapB) : S.cmp.length, v);
      S.pb.rate = +$('pbRate').value; pbPosFromCursor(); drawAll();
    });
    document.addEventListener('keydown', onKey);
  }
  /* Global keyboard shortcuts. Ignored while typing in a form control or with Ctrl/Cmd/Alt held;
     arrows already handled by a focused chart (defaultPrevented) are not handled twice. */
  var MODES = ['advantage', 'speed', 'braking', 'throttle', 'comparison'];
  function onKey(ev) {
    if (ev.defaultPrevented || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    var tag = (ev.target && ev.target.tagName) || (document.activeElement && document.activeElement.tagName) || '';
    if (/INPUT|SELECT|TEXTAREA/.test(tag)) return;
    var k = ev.key, handled = true;
    if (k === ' ') { if (tag === 'BUTTON') return; $('pbPlay').click(); }
    else if (k === 'ArrowRight' || k === 'ArrowLeft') S.step(k === 'ArrowRight' ? 1 : -1);
    else if (k === ']' || k === '[') S.seg(k === ']' ? 1 : -1);
    else if (/^[1-5]$/.test(k)) setMode(MODES[+k - 1]);
    else if (k === 'a' || k === 'A' || k === 'b' || k === 'B') setSide(k.toLowerCase());
    else if (k === '?') toggleKeys();
    else if (k === 'Escape') { if (!$('keysPop').hidden) toggleKeys(false); else handled = false; }
    else handled = false;
    if (handled && ev.preventDefault) ev.preventDefault();
  }
  function setRadio(group, attr, val) {
    Array.prototype.forEach.call(group.querySelectorAll('button'), function (x) { x.setAttribute('aria-checked', String(x.getAttribute(attr) === val)); });
  }
  function setMode(m) {
    S.mode = m; setRadio($('modes'), 'data-mode', m);
    $('mapSide').hidden = !(m === 'speed' || m === 'throttle'); drawAll();
  }
  function setSide(v) { S.mapSide = v === 'b' ? 'b' : 'a'; setRadio($('mapSide'), 'data-side', S.mapSide); drawAll(); }
  function toggleKeys(force) {
    var pop = $('keysPop'), show = force === undefined ? pop.hidden : force;
    pop.hidden = !show; $('keysBtn').setAttribute('aria-expanded', String(show));
  }
  function initHelp() {
    $('keysBtn').onclick = function () { toggleKeys(); };
    var dismissed = false;
    try { dismissed = window.localStorage && window.localStorage.getItem('apex.howto') === 'off'; } catch (e) { /* storage blocked on file:// in some browsers */ }
    $('howto').hidden = dismissed;
    $('howtoClose').onclick = function () {
      $('howto').hidden = true;
      try { window.localStorage.setItem('apex.howto', 'off'); } catch (e) { /* ignore */ }
    };
  }
  function radio(group, attr, cb) {
    var btns = group.querySelectorAll('button');
    Array.prototype.forEach.call(btns, function (b) {
      b.onclick = function () { Array.prototype.forEach.call(btns, function (x) { x.setAttribute('aria-checked', String(x === b)); }); cb(b.getAttribute(attr)); };
    });
  }

  /* ---------- export ---------- */
  function download(name, blob) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }
  function baseName() { return 'apex_' + (DATA.synthetic ? 'synthetic' : (DATA.meta.session_key)) + '_' + S.names.join('_vs_').replace(/[^A-Za-z0-9_]+/g, ''); }
  function report() {
    var c = S.cmp;
    return {
      generated_by: 'APEX 0.2.0', data_kind: DATA.synthetic ? 'SYNTHETIC' : 'REAL (OpenF1)', metadata: DATA.meta,
      laps: { A: { driver: DATA.drivers[S.dA].name, number: DATA.drivers[S.dA].number, lap: c && getLap(S.dA, S.lA).lap_number, lap_time_s: c.lapA, integrated_length_m: c.rawLengthA },
              B: { driver: DATA.drivers[S.dB].name, number: DATA.drivers[S.dB].number, lap: getLap(S.dB, S.lB).lap_number, lap_time_s: c.lapB, integrated_length_m: c.rawLengthB } },
      lap_delta_s: c.lapDiff, final_aligned_delta_s: c.delta[c.delta.length - 1], residual_s: c.residual, common_length_m: c.length, grid_step_m: c.step,
      sign_convention: 'delta = tA - tB; negative means A reached the point sooner',
      corners: S.corners.map(function (k) { var s = E.analyzeSegment(c, k.i0, k.i1); return { id: k.id, label: k.label, apex_m: k.dApex, from_m: k.d0, to_m: k.d1, A: s.a, B: s.b, time_delta_s: s.timeDelta, max_speed_diff_kmh: s.maxSpeedDiff }; }),
      sections: S.segs.map(function (s) { return { name: s.name, from_m: s.d0, to_m: s.d1, time_delta_s: s.timeDelta }; }),
      official_sectors_s: S.sec ? { A: S.sec.a, B: S.sec.b, delta_A_minus_B: S.sec.delta, source: 'OpenF1 laps duration_sector_1/2/3' } : null,
      theoretical_best: { note: 'THEORETICAL: sum of each driver\'s best sector times across the laps cached in APEX; not a lap that was driven.', A: S.tb[0], B: S.tb[1] },
      insights: E.insights(c, S.corners, S.names)
    };
  }
  function initExport() {
    $('expCsv').onclick = function () { download(baseName() + '.csv', new Blob([E.toCSV(S.cmp)], { type: 'text/csv' })); };
    $('expJson').onclick = function () { download(baseName() + '_report.json', new Blob([JSON.stringify(report(), null, 2)], { type: 'application/json' })); };
    $('expPng').onclick = function () { drawMap(); $('map').toBlob(function (b) { if (b) download(baseName() + '_map.png', b); }, 'image/png'); };
  }

  /* ---------- boot ---------- */
  function boot() {
    if (DATA.drivers[0].laps.length === 0 || DATA.drivers[1].laps.length === 0) throw new Error('dataset has no laps');
    initSelectors(); buildCharts();
    initSessionSelect();
    radio($('modes'), 'data-mode', setMode);
    radio($('mapSide'), 'data-side', setSide);
    initPlayback(); initExport(); initHelp();
    $('resetRange').onclick = function () { S.range = null; S.selCorner = null; S.autoSeg = null; renderStatic(); drawAll(); };
    window.addEventListener('resize', drawAll);
    recompute();
    drawAll();
  }
  try { boot(); } catch (e) {
    document.body.insertAdjacentHTML('afterbegin', '<p role="alert" style="background:#511;padding:8px">APEX failed to start: ' + esc(e.message) + '</p>');
    throw e;
  }
  window.__APEX_STATE = S; // debugging hook for manual inspection
})();
