const withSessions = [9586,9468,9554].every(k => !require('node:fs').readFileSync(require('node:path').join(__dirname,'../app/data/session_'+k+'.js'),'utf8').startsWith('// Optional OpenF1'));
/* Smoke test: runs app.js against a minimal fake DOM to catch runtime errors in boot, drawing,
   playback and export code paths. It does not check visual output (that needs a real browser). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function fakeEl(id) {
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  const el = {
    id, innerHTML: '', textContent: '', value: '0', hidden: false, className: '', width: 0, height: 0, style: {}, attrs: {}, children: [],
    listeners: {},
    getContext: () => ctx,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 600, height: 120 }),
    setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; },
    addEventListener(k, f) { this.listeners[k] = f; }, setPointerCapture() {},
    appendChild(c) { this.children.push(c); return c; }, remove() {}, click() { if (this.onclick) this.onclick(); },
    querySelector: () => fakeEl('q'), querySelectorAll: () => [],
    insertAdjacentHTML() {}, toBlob(cb) { cb({ png: true }); }
  };
  return el;
}

function boot() {
  const els = {};
  const downloads = [];
  const rafQ = [];
  const doc = {
    documentElement: {}, body: fakeEl('body'), activeElement: { tagName: 'BODY' },
    getElementById: (id) => (els[id] = els[id] || fakeEl(id)),
    createElement: (t) => { const e = fakeEl(t); if (t === 'a') e.click = () => downloads.push(e.download); return e; },
    listeners: {},
    addEventListener(k, f) { this.listeners[k] = f; }
  };
  const win = {
    document: doc, devicePixelRatio: 1, matchMedia: () => ({ matches: false }), addEventListener() {},
    requestAnimationFrame: (f) => { rafQ.push(f); return rafQ.length; }, cancelAnimationFrame() {}
  };
  Object.assign(win, { getComputedStyle: () => ({ getPropertyValue: () => '' }),
    Blob: class { constructor(p) { this.parts = p; } }, URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} }, setTimeout, console });
  win.window = win;
  const ctx = vm.createContext(win); // in a browser, a classic script's `this` is window
  const files = ['app/data/session_9586.js', 'app/data/session_9468.js', 'app/data/session_9554.js', 'app/js/engine.js', 'app/js/app.js'];
  for (const f of files) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), ctx, { filename: f });
  }
  let clock = 1000;
  const flush = (n = 1) => { for (let i = 0; i < n; i++) { clock += 100; const q = rafQ.splice(0); q.forEach((f) => f(clock)); } };
  flush(2);
  return { els, doc, win, downloads, flush, S: win.__APEX_STATE };
}
const key = (doc, k, extra = {}) => {
  let prevented = false;
  doc.listeners.keydown(Object.assign({ key: k, target: { tagName: 'BODY' }, preventDefault() { prevented = true; } }, extra));
  return prevented;
};

test('app boots, draws, plays to the end and exports without throwing', () => {
  const { els, downloads, flush, S } = boot();
  assert.ok(S && S.cmp, 'state computed');
  assert.ok(S.corners.length > 0);
  // every map mode draws
  for (const m of ['advantage', 'speed', 'braking', 'throttle', 'comparison']) { S.mode = m; flush(); }
  // playback runs to end and stops
  els.pbRate.value = '2'; els.pbRate.onchange.call(els.pbRate);
  els.pbPlay.onclick();
  for (let i = 0; i < 2000 && S.pb.playing; i++) flush();
  assert.equal(S.pb.playing, false); assert.equal(S.pb.pos, S.pb.end);
  els.pbNextSeg.onclick(); flush();
  assert.ok(S.range && S.selCorner !== null && S.corners[S.selCorner]);
  els.expCsv.onclick(); els.expJson.onclick(); els.expPng.onclick();
  assert.equal(downloads.length, 3);
  assert.match(downloads[0], /\.csv$/); assert.match(downloads[1], /\.json$/); assert.match(downloads[2], /\.png$/);
});

test('on load the largest-|delta| section is auto-selected and sectors are populated', {skip: !withSessions && 'Requires the optional OpenF1 sessions'}, () => {
  const { els, S } = boot();
  assert.ok(S.range, 'a range is selected on load');
  const best = S.segs.reduce((m, x) => (Math.abs(x.timeDelta) > Math.abs(m.timeDelta) ? x : m), S.segs[0]);
  assert.equal(S.range[0], best.d0); assert.equal(S.range[1], best.d1);
  assert.match(els.sectionBox.innerHTML, /auto-selected/);
  assert.ok(S.sec && S.secD && S.tb[0] && S.tb[1]);
  assert.match(els.sectorBox.innerHTML, /Theoretical best/);
});

test('session selector switches between all bundled sessions', {skip: !withSessions && 'Requires the optional OpenF1 sessions'}, () => {
  const { els, flush, S } = boot();
  assert.match(els.sessionSel.innerHTML, /Monza/); assert.match(els.sessionSel.innerHTML, /Sakhir/); assert.match(els.sessionSel.innerHTML, /Silverstone/);
  for (const k of ['9468', '9554', '9586']) {
    els.sessionSel.value = k; els.sessionSel.onchange.call(els.sessionSel); flush();
    assert.equal(S.session, k);
    assert.match(els.sessionInfo.textContent, new RegExp('session_key ' + k));
    assert.ok(S.cmp && S.corners.length > 0 && S.range);
    for (const m of ['advantage', 'speed', 'braking', 'throttle', 'comparison']) { S.mode = m; flush(); }
  }
});

test('keyboard shortcuts: modes, A/B side, play/pause, step, segments, help popover', () => {
  const { els, doc, flush, S } = boot();
  assert.ok(key(doc, '2')); assert.equal(S.mode, 'speed'); assert.equal(els.mapSide.hidden, false);
  key(doc, 'b'); assert.equal(S.mapSide, 'b'); flush();
  key(doc, '5'); assert.equal(S.mode, 'comparison'); assert.equal(els.mapSide.hidden, true);
  key(doc, '1'); assert.equal(S.mode, 'advantage');
  const c0 = S.cursor; key(doc, 'ArrowRight'); flush(); assert.ok(S.cursor > c0);
  key(doc, ']'); flush(); assert.ok(S.selCorner !== null);
  const sel = S.selCorner; key(doc, ']'); assert.equal(S.selCorner, (sel + 1) % S.corners.length);
  key(doc, '['); assert.equal(S.selCorner, sel);
  key(doc, ' '); assert.equal(S.pb.playing, true); key(doc, ' '); assert.equal(S.pb.playing, false);
  doc.getElementById('keysPop').hidden = true; key(doc, '?'); assert.equal(els.keysPop.hidden, false); key(doc, 'Escape'); assert.equal(els.keysPop.hidden, true);
  // ignored while typing in a control or when a chart already handled the arrow
  assert.equal(key(doc, '3', { target: { tagName: 'SELECT' } }), false); assert.equal(S.mode, 'advantage');
  const c1 = S.cursor; key(doc, 'ArrowRight', { defaultPrevented: true }); assert.equal(S.cursor, c1);
});
