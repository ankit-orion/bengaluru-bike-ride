// The big map: the whole city with north at the top. Drag to move it, wheel or pinch to zoom, and click a place to be put down on
// the nearest road there. It is drawn from the same data as the streets themselves (city.json), so what it shows is what is built.
// World frame: x east, z south, metres; a point is at [W/2 + (x - cx) * k, H/2 + (z - cz) * k] on screen, k in pixels a metre.

const FILL = { earth: '#2b2a25', grass: '#21402c', pitch: '#2a5136', water: '#1d4a66', sett: '#3d3930' };
const CLASS = [ // how each kind of road is drawn: colour, width in metres, least width in pixels, the zoom from which it shows
  { c: '#f4e7bd', m: 13, px: 2.4, from: 0 }, { c: '#f4e7bd', m: 11, px: 2.0, from: 0 }, { c: '#c3c8cf', m: 9, px: 1.4, from: 0 }, { c: '#aab0b8', m: 7, px: 0.9, from: 0 },
  { c: '#7d848d', m: 5, px: 0.7, from: 0.16 }, { c: '#6a7079', m: 4, px: 0.6, from: 0.3 }, { c: '#cdb98f', m: 6, px: 1.2, from: 0 },
];

export function makeBigMap({ roads, city, bike, onJump, onToggle }) {
  const el = document.getElementById('bigmap'); if (!el) return null;
  const cv = el.querySelector('canvas'), g = cv.getContext('2d'), tip = el.querySelector('.tip'), note = el.querySelector('.note');
  const B = city.meta.bound, CW = B.x1 - B.x0, CH = B.z1 - B.z0;
  let open = false, cx = 0, cz = 0, k = 0.2, W = 1, H = 1, dpr = 1, queued = false, hover = null, kMin = 0.1; const kMax = 5;

  // ---------- what is drawn, made ready once ----------
  for (const r of roads.list) if (!r.bb) { let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (let i = 0; i < r.p.length; i += 2) { const x = r.p[i], z = r.p[i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; } r.bb = [x0, z0, x1, z1]; }
  const byClass = CLASS.map((_, c) => roads.list.filter((r) => r.k === c));
  // open ground: one outline per piece, in metres, with its box
  const areas = []; if (city.cells) for (const key in city.cells) { const cell = city.cells[key]; for (const kind in FILL) for (const poly of cell[kind] || []) { const rings = [poly.o, ...(poly.h || [])].map((ring) => { const a = new Float32Array(ring.length); for (let i = 0; i < a.length; i++) a[i] = ring[i] / 100; return a; }); const o = rings[0]; let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (let i = 0; i < o.length; i += 2) { if (o[i] < x0) x0 = o[i]; if (o[i] > x1) x1 = o[i]; if (o[i + 1] < z0) z0 = o[i + 1]; if (o[i + 1] > z1) z1 = o[i + 1]; } areas.push({ kind, rings, bb: [x0, z0, x1, z1] }); } }
  const ORDER = ['earth', 'grass', 'pitch', 'sett', 'water']; areas.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  // buildings, sorted into 160 m squares so that only the ones in view are looked at
  const BC = 160, bgrid = new Map(); let nb = 0;
  for (const b of city.buildings || []) { const src = b.p; if (!src || src.length < 6) continue; const p = new Float32Array(src.length); let sx = 0, sz = 0; for (let i = 0; i < p.length; i += 2) { p[i] = src[i] / 100; p[i + 1] = src[i + 1] / 100; sx += p[i]; sz += p[i + 1]; } const key = Math.floor(sx / (p.length / 2) / BC) + ',' + Math.floor(sz / (p.length / 2) / BC); let list = bgrid.get(key); if (!list) bgrid.set(key, (list = [])); list.push(p); nb++; }
  // one name per street: written along its longest piece
  const streets = []; { const best = new Map(); for (const r of roads.list) { if (!r.name || r.k > 4 && r.k !== 6) continue; const o = best.get(r.name); if (!o || r.len > o.len) best.set(r.name, r); } for (const r of best.values()) { let i = 1; while (i < r.cum.length - 1 && r.cum[i] < r.len / 2) i++; const ax = r.p[i * 2 - 2], az = r.p[i * 2 - 1], bx = r.p[i * 2], bz = r.p[i * 2 + 1]; let a = Math.atan2(bz - az, bx - ax); if (a > Math.PI / 2) a -= Math.PI; else if (a < -Math.PI / 2) a += Math.PI; streets.push({ n: r.name, x: (ax + bx) / 2, z: (az + bz) / 2, a, k: r.k, len: r.len }); } streets.sort((a, b) => a.k - b.k || b.len - a.len); }
  const places = (city.named || []).filter((a) => a.n && a.r >= 120).sort((a, b) => b.r - a.r);
  const marks = city.landmarks || [], lines = (city.metro && city.metro.lines) || [], stations = (city.metro && city.metro.stations) || [];

  // ---------- drawing ----------
  const sx = (x) => W / 2 + (x - cx) * k, sz = (z) => H / 2 + (z - cz) * k;
  const wx = (px) => cx + (px - W / 2) / k, wz = (py) => cz + (py - H / 2) / k;
  const size = () => { const r = el.getBoundingClientRect(); dpr = Math.min(2, window.devicePixelRatio || 1); W = Math.max(1, r.width); H = Math.max(1, r.height); cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); kMin = Math.min(W / CW, H / CH) * 0.92; k = Math.min(kMax, Math.max(kMin, k)); };
  const hold = () => { const mx = Math.max(0, CW / 2 - W / 2 / k + 60 / k), mz = Math.max(0, CH / 2 - H / 2 / k + 60 / k), mxc = (B.x0 + B.x1) / 2, mzc = (B.z0 + B.z1) / 2; cx = Math.min(mxc + mx, Math.max(mxc - mx, cx)); cz = Math.min(mzc + mz, Math.max(mzc - mz, cz)); };
  const redraw = () => { if (queued || !open) return; queued = true; requestAnimationFrame(() => { queued = false; if (open) draw(); }); };

  function draw() {
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#12161c'; g.fillRect(0, 0, W, H);
    const vx0 = wx(0), vx1 = wx(W), vz0 = wz(0), vz1 = wz(H), seen = (bb) => bb[2] >= vx0 && bb[0] <= vx1 && bb[3] >= vz0 && bb[1] <= vz1;
    g.fillStyle = '#171c23'; g.fillRect(sx(B.x0), sz(B.z0), CW * k, CH * k); // the part of the city that is built
    // open ground and water
    let kind = ''; for (const a of areas) { if (!seen(a.bb)) continue; if (a.kind !== kind) { if (kind) g.fill('evenodd'); kind = a.kind; g.fillStyle = FILL[kind]; g.beginPath(); } for (const r of a.rings) { g.moveTo(sx(r[0]), sz(r[1])); for (let i = 2; i < r.length; i += 2) g.lineTo(sx(r[i]), sz(r[i + 1])); g.closePath(); } } if (kind) g.fill('evenodd');
    // buildings, once they are big enough to be worth drawing
    if (k >= 0.55 && nb) { g.fillStyle = '#2c333d'; g.beginPath(); for (let gx = Math.floor(vx0 / BC) - 1; gx <= Math.floor(vx1 / BC) + 1; gx++) for (let gz = Math.floor(vz0 / BC) - 1; gz <= Math.floor(vz1 / BC) + 1; gz++) { const list = bgrid.get(gx + ',' + gz); if (!list) continue; for (const p of list) { g.moveTo(sx(p[0]), sz(p[1])); for (let i = 2; i < p.length; i += 2) g.lineTo(sx(p[i]), sz(p[i + 1])); g.closePath(); } } g.fill(); }
    // roads: the small ones first, the main ones over them
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const c of [5, 4, 6, 3, 2, 1, 0]) { const S = CLASS[c]; if (k < S.from) continue; g.strokeStyle = S.c; g.lineWidth = Math.max(S.px, S.m * k); g.beginPath(); for (const r of byClass[c]) { if (!seen(r.bb)) continue; const p = r.p; g.moveTo(sx(p[0]), sz(p[1])); for (let i = 2; i < p.length; i += 2) g.lineTo(sx(p[i]), sz(p[i + 1])); } g.stroke(); }
    // the metro
    g.strokeStyle = '#b57be6'; g.lineWidth = Math.max(2, 4 * k); g.setLineDash([9, 6]); for (const l of lines) { g.beginPath(); for (let i = 0; i < l.length; i += 2) { if (i) g.lineTo(sx(l[i]), sz(l[i + 1])); else g.moveTo(sx(l[i]), sz(l[i + 1])); } g.stroke(); } g.setLineDash([]);
    // names: nothing is written over a name already there
    const taken = []; const free = (x, y, w, h) => { if (x - w / 2 < 4 || x + w / 2 > W - 4 || y - h / 2 < 4 || y + h / 2 > H - 4) return false; for (const t of taken) if (Math.abs(t[0] - x) < (t[2] + w) / 2 + 6 && Math.abs(t[1] - y) < (t[3] + h) / 2 + 4) return false; taken.push([x, y, w, h]); return true; };
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    const write = (text, x, y, font, colour, a = 0) => { g.font = font; const w = g.measureText(text).width, h = parseFloat(font.split('px')[0].split(' ').pop()) * 1.25; const bw = Math.abs(Math.cos(a)) * w + Math.abs(Math.sin(a)) * h, bh = Math.abs(Math.sin(a)) * w + Math.abs(Math.cos(a)) * h; if (!free(x, y, bw, bh)) return false; g.save(); g.translate(x, y); if (a) g.rotate(a); g.lineWidth = 3.5; g.strokeStyle = '#0d1014e0'; g.strokeText(text, 0, 0); g.fillStyle = colour; g.fillText(text, 0, 0); g.restore(); return true; };
    taken.push([sx(bike.x), sz(bike.z), 34, 34]);
    for (const s of stations) { const x = sx(s.x), y = sz(s.z); if (x < 0 || x > W || y < 0 || y > H) continue; g.fillStyle = '#b57be6'; g.strokeStyle = '#12161c'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); g.stroke(); if (k > 0.3) write(s.n + ' metro', x, y - 14, '600 11px system-ui, sans-serif', '#d9bdf3'); }
    for (const a of places) { if (a.r * k < 26) continue; const x = sx(a.x), y = sz(a.z); if (x < 0 || x > W || y < 0 || y > H) continue; write(a.n.toUpperCase(), x, y, '700 ' + (k > 0.5 ? 13 : 11) + 'px system-ui, sans-serif', a.t === 'water' ? '#8cc4e6' : a.t === 'earth' ? '#b9b3a2' : '#8fd0a0'); }
    for (const s of streets) { if (s.k > 1 && k < 0.22 || s.k > 2 && k < 0.45 || s.k > 3 && k < 0.9 || s.len * k < 70) continue; const x = sx(s.x), y = sz(s.z); if (x < 0 || x > W || y < 0 || y > H) continue; write(s.n, x, y, (s.k <= 1 ? '700 13px' : '600 12px') + ' system-ui, sans-serif', s.k <= 1 ? '#fff6d8' : '#e3e7ec', s.a); }
    if (k > 0.75) for (const l of marks) { const x = sx(l.x), y = sz(l.z); if (x < 0 || x > W || y < 0 || y > H) continue; if (write(l.n, x, y - 11, '500 11px system-ui, sans-serif', '#c7ced7')) { g.fillStyle = '#c7ced7'; g.beginPath(); g.arc(x, y, 2.5, 0, 7); g.fill(); } }
    // where a click would put you
    if (hover) { const x = sx(hover.px), y = sz(hover.pz); g.strokeStyle = '#ffffff'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 9, 0, 7); g.stroke(); g.fillStyle = '#ff6a3d'; g.beginPath(); g.arc(x, y, 4.5, 0, 7); g.fill(); }
    // where you are now, pointing the way you face
    { const x = sx(bike.x), y = sz(bike.z); g.save(); g.translate(x, y); g.fillStyle = '#ffd34d33'; g.beginPath(); g.arc(0, 0, 17, 0, 7); g.fill(); g.rotate(bike.h); g.fillStyle = '#ffd34d'; g.strokeStyle = '#12161c'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, -13); g.lineTo(9, 10); g.lineTo(0, 5); g.lineTo(-9, 10); g.closePath(); g.fill(); g.stroke(); g.restore(); }
    // north, and how far 500 m (or 100 m) is
    { const m = k > 0.6 ? 100 : 500, w = m * k, x = 24, y = H - 26; g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y - 5); g.lineTo(x, y); g.lineTo(x + w, y); g.lineTo(x + w, y - 5); g.stroke(); g.fillStyle = '#fff'; g.font = '600 12px system-ui, sans-serif'; g.textAlign = 'left'; g.fillText(m + ' m', x + w + 8, y - 3); g.textAlign = 'center'; g.font = '700 15px system-ui, sans-serif'; g.fillText('N', W - 40, 114); g.beginPath(); g.moveTo(W - 40, 82); g.lineTo(W - 34, 100); g.lineTo(W - 46, 100); g.closePath(); g.fill(); }
  }

  // ---------- finding the road under a point ----------
  // the nearest road you can ride on, looked for a little further each time; the way to face is along it, on the left half of a two-way road
  function roadAt(x, z) {
    let n = null; for (const d of [40, 120, 350, 900]) { n = roads.nearest(x, z, d); if (n) break; } if (!n) return null;
    const r = n.r, h = Math.atan2(n.dx, -n.dz), side = r.ow ? 0 : Math.min(2.6, r.w * 0.24); // left of the way of travel
    let near = '', nd = 140; for (const l of marks) { const d = Math.hypot(l.x - n.px, l.z - n.pz); if (d < nd) { nd = d; near = l.n; } }
    return { px: n.px - Math.cos(h) * side, pz: n.pz - Math.sin(h) * side, h, name: r.name || '', near, d: n.d };
  }
  const label = (o) => (o.name || 'Unnamed road') + (o.near ? ' · near ' + o.near : '');

  // ---------- moving it about ----------
  const zoomAt = (px, py, f) => { const x = wx(px), z = wz(py), nk = Math.min(kMax, Math.max(kMin, k * f)); cx = x - (px - W / 2) / nk; cz = z - (py - H / 2) / nk; k = nk; hold(); redraw(); };
  const pts = new Map(); let moved = 0, pinch = 0, downAt = null;
  const local = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const point = (e) => { const [px, py] = local(e); const o = roadAt(wx(px), wz(py)); hover = o; if (tip) { if (o) { tip.textContent = label(o); tip.hidden = false; tip.style.left = Math.min(W - 20, Math.max(20, px)) + 'px'; tip.style.top = (py > 70 ? py - 30 : py + 34) + 'px'; } else tip.hidden = true; } redraw(); return o; };
  cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, local(e)); if (pts.size === 1) { moved = 0; downAt = local(e); } else { moved = 99; const [a, b] = [...pts.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); } });
  cv.addEventListener('pointermove', (e) => {
    const p = local(e), was = pts.get(e.pointerId); if (!was) { if (e.pointerType === 'mouse') point(e); return; }
    pts.set(e.pointerId, p);
    if (pts.size === 1) { moved += Math.abs(p[0] - was[0]) + Math.abs(p[1] - was[1]); if (moved > 6) { cx -= (p[0] - was[0]) / k; cz -= (p[1] - was[1]) / k; hold(); hover = null; if (tip) tip.hidden = true; cv.classList.add('drag'); redraw(); } }
    else if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch > 0 && d > 0) zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, d / pinch); pinch = d; }
  });
  const up = (e) => { const had = pts.has(e.pointerId); pts.delete(e.pointerId); cv.classList.remove('drag'); if (!had || pts.size) return; if (e.type === 'pointerup' && moved <= 6 && downAt) { const o = point(e); if (o) go(o); else say('There is no road near there.'); } downAt = null; };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('pointerleave', () => { if (!pts.size) { hover = null; if (tip) tip.hidden = true; redraw(); } });
  cv.addEventListener('wheel', (e) => { e.preventDefault(); const [px, py] = local(e); zoomAt(px, py, Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.0016))); }, { passive: false });
  for (const b of el.querySelectorAll('button[data-do]')) b.addEventListener('click', () => { const d = b.dataset.do; if (d === 'close') api.close(); else if (d === 'in') zoomAt(W / 2, H / 2, 1.6); else if (d === 'out') zoomAt(W / 2, H / 2, 1 / 1.6); else if (d === 'me') { cx = bike.x; cz = bike.z; k = Math.max(k, 0.9); hold(); redraw(); } b.blur(); });
  addEventListener('resize', () => { if (open) { size(); hold(); redraw(); } });
  addEventListener('keydown', (e) => { if (!open) return; if (e.code === 'Escape') api.close(); else if (e.code === 'Equal' || e.code === 'NumpadAdd') zoomAt(W / 2, H / 2, 1.4); else if (e.code === 'Minus' || e.code === 'NumpadSubtract') zoomAt(W / 2, H / 2, 1 / 1.4); });

  let sayT = 0; const say = (text) => { if (!note) return; note.textContent = text; note.hidden = false; clearTimeout(sayT); sayT = setTimeout(() => { note.hidden = true; }, 2600); };
  const go = (o) => { api.close(); if (onJump) onJump(o.px, o.pz, o.h, label(o)); };

  const api = {
    get open() { return open; },
    roadAt, label,
    show() { if (open) return; open = true; el.hidden = false; size(); k = Math.max(kMin, Math.min(1.1, Math.max(k, 0.55))); cx = bike.x; cz = bike.z; hold(); hover = null; if (tip) tip.hidden = true; if (note) note.hidden = true; pts.clear(); draw(); if (onToggle) onToggle(true); },
    close() { if (!open) return; open = false; el.hidden = true; if (onToggle) onToggle(false); },
    toggle() { if (open) api.close(); else api.show(); },
    // for tests: the screen point of a place, and a click on one
    screen(x, z) { return [sx(x), sz(z)]; }, view(x, z, kk) { cx = x; cz = z; if (kk) k = Math.min(kMax, Math.max(kMin, kk)); hold(); draw(); return { cx, cz, k }; },
  };
  return api;
}
