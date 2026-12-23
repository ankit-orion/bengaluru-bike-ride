// The big map: the whole city with north at the top. Drag to move it, wheel or pinch to zoom, and click a place to be put down on
// the nearest road there. The city itself is only there round the rider (it comes in tiles), so the map has a file of its own:
// public/data/overview.tile, every road, park and lake of the whole city, simplified, made by the same pipeline from the same
// OpenStreetMap data. It is fetched the first time the map is opened. Buildings and footways are drawn where the tiles are there.
// World frame: x east, z south, metres; a point is at [W/2 + (x - cx) * k, H/2 + (z - cz) * k] on screen, k in pixels a metre.
import { Grid } from './core.js';
import { raisedRuns } from './flyover.js';
import { decodeOverview, gunzip } from './tilecodec.js';

const FILL = { earth: '#2b2a25', grass: '#21402c', pitch: '#2a5136', water: '#1d4a66', sett: '#3d3930' };
const CLASS = [ // how each kind of road is drawn: colour, width in metres, least width in pixels, the zoom from which it shows
  { c: '#f4e7bd', m: 13, px: 2.0, from: 0 }, { c: '#f4e7bd', m: 11, px: 1.5, from: 0 }, { c: '#c3c8cf', m: 9, px: 1.0, from: 0.045 }, { c: '#aab0b8', m: 7, px: 0.7, from: 0.085 },
  { c: '#7d848d', m: 5, px: 0.7, from: 0.2 }, { c: '#6a7079', m: 4, px: 0.6, from: 0.3 }, { c: '#cdb98f', m: 6, px: 1.2, from: 0.12 },
];

import { makeMapSearch } from './mapsearch.js';
import { kindLabel } from './placecard.js';
export function makeBigMap({ roads, city, bike, tiles = null, areaAt = null, onJump, onToggle, onPlace = null }) {
  const el = document.getElementById('bigmap'); if (!el) return null;
  const cv = el.querySelector('canvas'), g = cv.getContext('2d'), tip = el.querySelector('.tip'), note = el.querySelector('.note');
  const B = city.meta.bound, CW = B.x1 - B.x0, CH = B.z1 - B.z0;
  let open = false, cx = 0, cz = 0, k = 0.2, W = 1, H = 1, dpr = 1, queued = false, hover = null, kMin = 0.1; const kMax = 5;

  // ---------- what is drawn ----------
  const boxOf = (p) => { let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (let i = 0; i < p.length; i += 2) { const x = p[i], z = p[i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; } return [x0, z0, x1, z1]; };
  const ORDER = ['earth', 'grass', 'pitch', 'sett', 'water'];
  // the whole city, once the overview has come: roads by kind, open ground, one name per street and stretch, and a grid to find the road under a point
  let ov = null, ovP = null, byClass = CLASS.map(() => []), areas = [], streets = [], fine = null; const FINE = 600;
  const loadOverview = () => ovP || (ovP = fetch('/data/overview.tile' + (city.meta.v ? '?v=' + city.meta.v : '')).then((r) => { if (!r.ok) throw new Error('overview: ' + r.status); return r.arrayBuffer(); }).then(gunzip).then((buf) => {
    const t0 = performance.now(), o = decodeOverview(buf), grid = new Grid(128), best = new Map(); fine = new Grid(FINE);
    // where a name can be written on a road: its middle, or every 320 m along a long one. Close in, the map writes every street's
    // name (so two different 3rd Cross Roads a few streets apart both get theirs), not just one for each name
    const spot = (r, d) => { let i = 1; while (i < r.cum.length - 1 && r.cum[i] < d) i++; const ax = r.p[i * 2 - 2], az = r.p[i * 2 - 1], bx = r.p[i * 2], bz = r.p[i * 2 + 1], t = (d - r.cum[i - 1]) / (r.cum[i] - r.cum[i - 1] || 1); let a = Math.atan2(bz - az, bx - ax); if (a > Math.PI / 2) a -= Math.PI; else if (a < -Math.PI / 2) a += Math.PI; return { n: r.name, x: ax + (bx - ax) * t, z: az + (bz - az) * t, a, k: r.k, len: r.len }; };
    for (const r of o.roads) { const p = r.p, n = p.length / 2; r.bb = boxOf(p); r.cum = new Float32Array(n); for (let i = 1; i < n; i++) r.cum[i] = r.cum[i - 1] + Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]); r.len = r.cum[n - 1]; if (byClass[r.k]) byClass[r.k].push(r);
      for (let s = 0; s + 3 < p.length; s += 2) grid.add({ r, s }, Math.min(p[s], p[s + 2]) - 1, Math.min(p[s + 1], p[s + 3]) - 1, Math.max(p[s], p[s + 2]) + 1, Math.max(p[s + 1], p[s + 3]) + 1);
      // the same street name turns up all over a big city (1st Main Road, 5th Cross): one label for each, in every 1.5 km square
      if (r.name && r.len > 25) { const n = Math.max(1, Math.round(r.len / 320)); for (let j = 0; j < n; j++) { const q = spot(r, (r.len * (j + 0.5)) / n); fine.add(q, q.x, q.z, q.x, q.z); } }
      if (r.name) { const key = r.name + '|' + Math.floor(r.bb[0] / 1500) + ',' + Math.floor(r.bb[1] / 1500), q = best.get(key); if (!q || r.len > q.len) best.set(key, r); } }
    for (const r of best.values()) { let i = 1; while (i < r.cum.length - 1 && r.cum[i] < r.len / 2) i++; const ax = r.p[i * 2 - 2], az = r.p[i * 2 - 1], bx = r.p[i * 2], bz = r.p[i * 2 + 1]; let a = Math.atan2(bz - az, bx - ax); if (a > Math.PI / 2) a -= Math.PI; else if (a < -Math.PI / 2) a += Math.PI; streets.push({ n: r.name, x: (ax + bx) / 2, z: (az + bz) / 2, a, k: r.k, len: r.len }); }
    streets.sort((a, b) => a.k - b.k || b.len - a.len);
    areas = o.areas.map((a) => ({ kind: a.kind, rings: a.rings, bb: boxOf(a.rings[0]) })).sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
    ov = { roads: o.roads, grid, ms: Math.round(performance.now() - t0), bytes: buf.length }; api.overview = ov; if (note) note.hidden = true; redraw(); return ov; }).catch((e) => { console.warn(e.message || e); ovP = null; say('The city map could not be loaded.'); return null; }));
  // buildings and footways come from the tiles that are there now (made ready the first time each tile is drawn)
  const tileArt = new Map();
  const artOf = (T) => { let a = tileArt.get(T.key); if (!a) { const blds = []; for (const b of T.data.buildings) { const src = b.p; if (!src || src.length < 6) continue; const p = new Float32Array(src.length); for (let i = 0; i < p.length; i++) p[i] = src[i] / 100; blds.push(p); } tileArt.set(T.key, (a = { blds })); for (const key of [...tileArt.keys()]) if (!tiles.tiles.has(key)) tileArt.delete(key); } return a; };
  const places = (city.named || []).filter((a) => a.n && a.r >= 120).sort((a, b) => b.r - a.r);
  const suburbs = (city.suburbs || []).slice().sort((a, b) => a.k - b.k), extra = city.extra || [], extraNames = new Set(extra.map((e) => e.n));
  // every named place and street of the city, by name (mapsearch.js): the search box, the place names on the map, the place under the pointer
  let found = null; const pbuf = [];
  const search = makeMapSearch({ el, city, areaAt, where: () => [bike.x, bike.z], onReady: () => redraw(),
    onPick: (r) => { found = r; const o = roadAt(r.x, r.z); if (!o) { cx = r.x; cz = r.z; k = Math.max(k, 1.2); hold(); redraw(); say('There is no road near ' + r.n + '.'); return; } if (r.t === 'place') o.place = r; go(o); } });
  const lines = (city.metro && city.metro.lines) || [], stations = (city.metro && city.metro.stations) || [], lineBox = lines.map(boxOf);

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
    if (k >= 0.55 && tiles) { g.fillStyle = '#2c333d'; g.beginPath(); for (const T of tiles.tiles.values()) { if (T.state !== 'ready' || !T.data) continue; const R = T.rect; if (R.x1 < vx0 || R.x0 > vx1 || R.z1 < vz0 || R.z0 > vz1) continue; for (const p of artOf(T).blds) { if (p[0] < vx0 - 80 || p[0] > vx1 + 80 || p[1] < vz0 - 80 || p[1] > vz1 + 80) continue; g.moveTo(sx(p[0]), sz(p[1])); for (let i = 2; i < p.length; i += 2) g.lineTo(sx(p[i]), sz(p[i + 1])); g.closePath(); } } g.fill(); }
    // roads: the small ones first, the main ones over them
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const c of [5, 4, 6, 3, 2, 1, 0]) { const S = CLASS[c]; if (k < S.from) continue; g.strokeStyle = S.c; g.lineWidth = Math.max(S.px, S.m * k); g.beginPath(); /* footways are not in the overview: they are drawn from the streets that are there */ const list = c === 5 || !ov ? roads.list : byClass[c];
      for (const r of list) { if (r.k !== c) continue; if (!r.bb) r.bb = boxOf(r.p); if (!seen(r.bb)) continue; const p = r.p; g.moveTo(sx(p[0]), sz(p[1])); for (let i = 2; i < p.length; i += 2) g.lineTo(sx(p[i]), sz(p[i + 1])); } g.stroke(); }
    // flyovers: a dark edge on both sides and the road again over it, so a road in the air reads as crossing over what is under it
    if (roads.fly && roads.fly.size) { g.lineCap = 'butt'; for (const pass of [0, 1]) for (const f of roads.fly.values()) { const S = CLASS[f.k]; if (!S || k < S.from) continue; const runs = raisedRuns(f); if (!runs.length || !seen(f.bb)) continue; const wd = Math.max(S.px, S.m * k); g.strokeStyle = pass ? S.c : '#07090c'; g.lineWidth = pass ? wd : wd + Math.max(2.5, wd * 0.5); g.beginPath(); for (const r of runs) { g.moveTo(sx(r[0]), sz(r[1])); for (let i = 2; i < r.length; i += 2) g.lineTo(sx(r[i]), sz(r[i + 1])); } g.stroke(); } g.lineCap = 'round'; }
    // the metro
    g.strokeStyle = '#b57be6'; g.lineWidth = Math.max(2, 4 * k); g.setLineDash([9, 6]); for (let li = 0; li < lines.length; li++) { const l = lines[li]; if (!seen(lineBox[li])) continue; g.beginPath(); for (let i = 0; i < l.length; i += 2) { if (i) g.lineTo(sx(l[i]), sz(l[i + 1])); else g.moveTo(sx(l[i]), sz(l[i + 1])); } g.stroke(); } g.setLineDash([]);
    // names: nothing is written over a name already there
    const taken = []; const free = (x, y, w, h, gap = 6) => { if (x - w / 2 < 4 || x + w / 2 > W - 4 || y - h / 2 < 4 || y + h / 2 > H - 4) return false; for (const t of taken) if (Math.abs(t[0] - x) < (t[2] + w) / 2 + gap && Math.abs(t[1] - y) < (t[3] + h) / 2 + gap - 2) return false; taken.push([x, y, w, h]); return true; };
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    const write = (text, x, y, font, colour, a = 0, gap = 6) => { g.font = font; const w = g.measureText(text).width, h = parseFloat(font.split('px')[0].split(' ').pop()) * 1.25; const bw = Math.abs(Math.cos(a)) * w + Math.abs(Math.sin(a)) * h, bh = Math.abs(Math.sin(a)) * w + Math.abs(Math.cos(a)) * h; if (!free(x, y, bw, bh, gap)) return false; g.save(); g.translate(x, y); if (a) g.rotate(a); g.lineWidth = 3.5; g.strokeStyle = '#0d1014e0'; g.strokeText(text, 0, 0); g.fillStyle = colour; g.fillText(text, 0, 0); g.restore(); return true; };
    taken.push([sx(bike.x), sz(bike.z), 34, 34]);
    for (const s of stations) { const x = sx(s.x), y = sz(s.z); if (x < 0 || x > W || y < 0 || y > H) continue; g.fillStyle = '#b57be6'; g.strokeStyle = '#12161c'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); g.stroke(); if (k > 0.3) write(s.n + ' metro', x, y - 14, '600 11px system-ui, sans-serif', '#d9bdf3'); }
    // the parts of the city: suburbs from far out, neighbourhoods and localities as the map is brought closer
    for (const q of suburbs) { if (q.k === 1 && k < 0.11 || q.k === 2 && k < 0.28) continue; const x = sx(q.x), y = sz(q.z); if (x < 0 || x > W || y < 0 || y > H) continue; write(q.n, x, y, (q.k === 0 ? '700 ' + (k < 0.2 ? 13 : 15) : '600 12') + 'px system-ui, sans-serif', q.k === 0 ? '#ffffff' : '#d9dee6'); }
    for (const a of places) { if (a.r * k < 26) continue; const x = sx(a.x), y = sz(a.z); if (x < 0 || x > W || y < 0 || y > H) continue; write(a.n.toUpperCase(), x, y, '700 ' + (k > 0.5 ? 13 : 11) + 'px system-ui, sans-serif', a.t === 'water' ? '#8cc4e6' : a.t === 'earth' ? '#b9b3a2' : '#8fd0a0'); }
    // street names. From far out: one for each name in every 1.5 km square. Close in (from about 300 m across the screen per
    // 150 px): every named street long enough on the screen to carry its name, the same name not twice within 240 px
    if (k < 0.5 || !fine) { for (const s of streets) { if (s.k > 1 && k < 0.22 || s.k > 2 && k < 0.45 || s.len * k < 70) continue; const x = sx(s.x), y = sz(s.z); if (x < 0 || x > W || y < 0 || y > H) continue; write(s.n, x, y, (s.k <= 1 ? '700 13px' : '600 12px') + ' system-ui, sans-serif', s.k <= 1 ? '#fff6d8' : '#e3e7ec', s.a); } }
    else { const list = [], put = []; for (let gx = Math.floor(vx0 / FINE); gx <= Math.floor(vx1 / FINE); gx++) for (let gz = Math.floor(vz0 / FINE); gz <= Math.floor(vz1 / FINE); gz++) for (const q of fine.at(gx * FINE + 1, gz * FINE + 1)) { if (q.k > 3 && k < 0.9) continue; if (q.len * k < q.n.length * 3.4 + 6) continue; /* a street is often mapped in short pieces of one name: a piece a little over half as long as the name may carry it */ list.push(q); }
      list.sort((a, b) => a.k - b.k || b.len - a.len);
      for (const q of list) { const x = sx(q.x), y = sz(q.z); if (x < 0 || x > W || y < 0 || y > H) continue; let twice = false; for (const t of put) if (t.n === q.n && Math.abs(t.x - x) < 240 && Math.abs(t.y - y) < 240) { twice = true; break; } if (twice) continue; const small = q.k > 2; if (write(q.n, x, y, (q.k <= 1 ? '700 13px' : small ? '600 11px' : '600 12px') + ' system-ui, sans-serif', q.k <= 1 ? '#fff6d8' : small ? '#cfd5dc' : '#e3e7ec', q.a, small ? 2 : 4)) put.push /* names of streets that run side by side may sit close */({ n: q.n, x, y }); } }
    // places added by hand (data/extra_places.json): a dot from far out, the name once the map is brought closer
    for (const l of extra) { const x = sx(l.x), y = sz(l.z); if (x < 0 || x > W || y < 0 || y > H) continue; g.fillStyle = '#ffb35c'; g.strokeStyle = '#12161c'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, k > 0.12 ? 5 : 3.5, 0, 7); g.fill(); g.stroke(); if (k > 0.12) write(l.n, x, y - 15, '700 12px system-ui, sans-serif', '#ffd9a8'); }
    if (k > 0.75) for (const l of city.landmarks || []) { if (extraNames.has(l.n)) continue; const x = sx(l.x), y = sz(l.z); if (x < 0 || x > W || y < 0 || y > H) continue; if (write(l.n, x, y - 11, '500 11px system-ui, sans-serif', '#c7ced7')) { g.fillStyle = '#c7ced7'; g.beginPath(); g.arc(x, y, 2.5, 0, 7); g.fill(); } }
    // the real places: malls, hospitals, colleges and the like from the middle distance, every shop and office close in
    if (search.ready && k > 0.3) { const dot = (p, c, r) => { g.fillStyle = c; g.beginPath(); g.arc(sx(p.x), sz(p.z), r, 0, 7); g.fill(); };
      if (k <= 1.6) { for (const p of search.big) { if (extraNames.has(p.n)) continue; if (p.x < vx0 || p.x > vx1 || p.z < vz0 || p.z > vz1) continue; const mall = p.tag === 'shop=mall'; if (!mall && k < 0.7) continue; if (write(p.n, sx(p.x), sz(p.z) - 11, (mall ? '700' : '500') + ' 11px system-ui, sans-serif', mall ? '#ffd08a' : '#c7ced7')) dot(p, mall ? '#ffd08a' : '#c7ced7', mall ? 3.5 : 2.5); } }
      else { const l = search.inBox(vx0, vz0, vx1, vz1, pbuf); for (const pass of [0, 1, 2]) for (const p of l) { if (extraNames.has(p.n)) continue; const mall = p.tag === 'shop=mall', cls = mall ? 0 : p.web ? 1 : 2; if (cls !== pass) continue; const c = mall ? '#ffd08a' : p.web ? '#ffffff' : '#b9c0c9'; if (write(p.n, sx(p.x), sz(p.z) - 11, (cls < 2 ? '600' : '500') + ' 11px system-ui, sans-serif', c)) dot(p, c, mall ? 3.5 : 2.5); else if (k > 3) dot(p, '#8b929b', 1.8); } } }
    // what the search box last found
    if (found) { const x = sx(found.x), y = sz(found.z); g.strokeStyle = '#ffd34d'; g.lineWidth = 2.5; g.beginPath(); g.arc(x, y, 12, 0, 7); g.stroke(); }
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
    // where the streets themselves are there, they answer; elsewhere the overview does (its roads are a little simplified: the
    // spot is set right on the real road once the tile there has been loaded)
    const live = !tiles || (tiles.exists(...tiles.at(x, z)) ? tiles.ready(x, z) : !ov); let n = null;
    if (live) { for (const d of [40, 120, 350, 900]) { n = roads.nearest(x, z, d); if (n) break; } }
    else if (ov) { for (const d of [40, 120, 350, 900]) { let bd = d; for (const it of ov.grid.near(x, z, d, tmp)) { const r = it.r, s = it.s, ax = r.p[s], az = r.p[s + 1], dx = r.p[s + 2] - ax, dz = r.p[s + 3] - az, l2 = dx * dx + dz * dz; let t = l2 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0; t = Math.max(0, Math.min(1, t)); const dd = Math.hypot(x - ax - t * dx, z - az - t * dz); if (dd < bd) { bd = dd; const l = Math.sqrt(l2) || 1; n = { r, d: dd, dx: dx / l, dz: dz / l, px: ax + t * dx, pz: az + t * dz }; } } if (n) break; } }
    if (!n) return null;
    const r = n.r, h = Math.atan2(n.dx, -n.dz), side = r.ow ? 0 : Math.min(2.6, r.w * 0.24); // left of the way of travel
    let near = '', nd = 140; for (const l of city.landmarks || []) { const d = Math.hypot(l.x - n.px, l.z - n.pz); if (d < nd) { nd = d; near = l.n; } } for (const l of extra) { const d = Math.hypot(l.x - n.px, l.z - n.pz); if (d < Math.max(nd, 100)) { nd = Math.min(nd, d * 0.5); near = l.n; } }
    return { px: n.px - Math.cos(h) * side, pz: n.pz - Math.sin(h) * side, h, name: r.name || '', near, d: n.d, area: areaAt ? areaAt(n.px, n.pz).replace(' · Bengaluru', '') : '' };
  }
  const tmp = [];
  const label = (o) => (o.place ? o.place.n + (kindLabel(o.place.tag) ? ' (' + kindLabel(o.place.tag).toLowerCase() + ')' : '') + ' · ' : '') + (o.name || 'Unnamed road') + (o.near ? ' · near ' + o.near : '') + (o.area && o.area !== 'Bengaluru' ? ' · ' + o.area : '');

  // ---------- moving it about ----------
  const zoomAt = (px, py, f) => { const x = wx(px), z = wz(py), nk = Math.min(kMax, Math.max(kMin, k * f)); cx = x - (px - W / 2) / nk; cz = z - (py - H / 2) / nk; k = nk; hold(); redraw(); };
  const pts = new Map(); let moved = 0, pinch = 0, downAt = null;
  const local = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const point = (e) => { const [px, py] = local(e); const o = roadAt(wx(px), wz(py)); if (o && search.ready && k > 0.5) { const pl = search.nearest(wx(px), wz(py), 13 / k); if (pl) o.place = pl; } hover = o; if (tip) { if (o) { tip.textContent = label(o); tip.hidden = false; tip.style.left = Math.min(W - 20, Math.max(20, px)) + 'px'; tip.style.top = (py > 70 ? py - 30 : py + 34) + 'px'; } else tip.hidden = true; } redraw(); return o; };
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
  for (const b of el.querySelectorAll('button[data-do]')) b.addEventListener('click', () => { const d = b.dataset.do; if (d === 'close') api.close(); else if (d === 'in') zoomAt(W / 2, H / 2, 1.6); else if (d === 'out') zoomAt(W / 2, H / 2, 1 / 1.6); else if (d === 'me') { cx = bike.x; cz = bike.z; k = Math.max(k, 0.9); hold(); redraw(); } else if (d === 'all') { cx = (B.x0 + B.x1) / 2; cz = (B.z0 + B.z1) / 2; k = kMin; hold(); redraw(); } b.blur(); });
  addEventListener('resize', () => { if (open) { size(); hold(); redraw(); } });
  addEventListener('keydown', (e) => { if (!open) return; if (e.code === 'Escape') api.close(); else if (e.code === 'Equal' || e.code === 'NumpadAdd') zoomAt(W / 2, H / 2, 1.4); else if (e.code === 'Minus' || e.code === 'NumpadSubtract') zoomAt(W / 2, H / 2, 1 / 1.4); });

  let sayT = 0; const say = (text) => { if (!note) return; note.textContent = text; note.hidden = false; clearTimeout(sayT); sayT = setTimeout(() => { note.hidden = true; }, 2600); };
  const go = (o) => { api.close(); if (onJump) onJump(o.px, o.pz, o.h, label(o)); if (o.place && onPlace) onPlace(o.place); };

  const api = {
    get open() { return open; },
    roadAt, label, overview: null, loadOverview,
    show() { if (open) return; open = true; el.hidden = false; search.load(); found = null; if (!ov) { loadOverview(); if (note) { clearTimeout(sayT); note.textContent = 'Loading the map of the whole city…'; note.hidden = false; } } size(); k = Math.max(kMin, Math.min(1.1, Math.max(k, 0.55))); cx = bike.x; cz = bike.z; hold(); hover = null; if (tip) tip.hidden = true; if (note && ov) note.hidden = true; pts.clear(); draw(); if (onToggle) onToggle(true); },
    close() { if (!open) return; open = false; el.hidden = true; search.reset(); if (onToggle) onToggle(false); },
    toggle() { if (open) api.close(); else api.show(); },
    // for tests: the screen point of a place, and a click on one
    screen(x, z) { return [sx(x), sz(z)]; }, view(x, z, kk) { cx = x; cz = z; if (kk) k = Math.min(kMax, Math.max(kMin, kk)); hold(); draw(); return { cx, cz, k }; },
  };
  return api;
}
