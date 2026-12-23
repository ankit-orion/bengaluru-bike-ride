// The binary form of one city tile, written by pipeline/build.mjs and read in the browser (and read back by the
// pipeline to prove nothing was lost). Every number is a whole number (coordinates are whole centimetres, as in the
// old city.json) stored as a variable-length integer: small values take one byte. Coordinates along an outline are
// stored as the step from the point before, so most take one or two bytes. Names are UTF-8, each stored once in a
// table at the head of the file. The file is then gzipped as a whole by the pipeline.
//
//   magic 'BLRT', version, tile x, tile z, tile origin (cm)
//   strings   count, then (byte length, UTF-8 bytes) each
//   cells     count, then per cell: local x, local z, and for each ground layer its polygons (outline + holes)
//   roads     id, kind, name, Kannada name, width, flags, footpath width, lanes, junction marks, centre line
//   buildings kind, height, levels, optional fields, outline, courtyards
//   trees     x, z, size, kind
//   walls     kind, line
//   places    x, z, trade, names, whole building or a spot, and for a real named place its details: the exact map tag
//             (shop=mall), website, brand, brand's Wikidata id, phone, opening hours, address, cuisine, OpenStreetMap id
//   landmarks name, x, z
//   things    seven lists of points (signals, crossings, bus stops, lamps, bollards, benches, bins)
//   metro     pieces of elevated track that pass through the tile are not stored here: the whole line is in the index
export const TILE_VERSION = 2;
// the details a named place may carry, each a string kept only when the map has it (the order is the order of the bits in the file)
export const PLACE_INFO = ['tag', 'web', 'brand', 'wd', 'phone', 'hours', 'addr', 'cuisine'];
const ID_TYPES = ['', 'n', 'w', 'r']; // a place's OpenStreetMap id: node, way or relation, then the number
export const LAYERS = ['road', 'sett', 'walk', 'apron', 'grass', 'earth', 'pitch', 'water', 'base'];
export const THINGS = ['signal', 'crossing', 'busstop', 'lamp', 'bollard', 'bench', 'bin'];
const MAGIC = [0x42, 0x4c, 0x52, 0x54];

class Writer {
  constructor() { this.b = new Uint8Array(1 << 16); this.n = 0; }
  room(k) { if (this.n + k <= this.b.length) return; const nb = new Uint8Array(Math.max(this.b.length * 2, this.n + k)); nb.set(this.b.subarray(0, this.n)); this.b = nb; }
  byte(v) { this.room(1); this.b[this.n++] = v; }
  u(v) { if (!(v >= 0) || v !== Math.floor(v)) throw new Error('not a whole number >= 0: ' + v); this.room(10); while (v >= 128) { this.b[this.n++] = (v % 128) | 128; v = Math.floor(v / 128); } this.b[this.n++] = v; }
  s(v) { this.u(v < 0 ? -2 * v - 1 : 2 * v); }
  bytes(a) { this.room(a.length); this.b.set(a, this.n); this.n += a.length; }
  done() { return this.b.slice(0, this.n); }
}
class Reader {
  constructor(buf) { this.b = buf; this.n = 0; }
  byte() { return this.b[this.n++]; }
  u() { const b = this.b; let c = b[this.n++]; if (c < 128) return c; let v = c & 127, m = 128; for (;;) { c = b[this.n++]; v += (c & 127) * m; if (c < 128) return v; m *= 128; } }
  s() { const v = this.u(); return v % 2 ? -(v + 1) / 2 : v / 2; }
}

// a line of points [x, z, x, z ...]: how many, the first from (ox, oz), the rest as steps
const putLine = (w, p, ox, oz) => { const n = p.length / 2; w.u(n); let px = ox, pz = oz; for (let i = 0; i < n; i++) { const x = p[i * 2], z = p[i * 2 + 1]; w.s(x - px); w.s(z - pz); px = x; pz = z; } };
const getLine = (r, ox, oz) => { const n = r.u(), p = new Array(n * 2); let px = ox, pz = oz; for (let i = 0; i < n; i++) { px += r.s(); pz += r.s(); p[i * 2] = px; p[i * 2 + 1] = pz; } return p; };
const int = (v, k, what) => { const i = Math.round(v * k); if (Math.abs(i / k - v) > 1e-9) throw new Error(what + ' does not fit the grid of 1/' + k + ': ' + v); return i; };

export function encodeTile(t) {
  const w = new Writer(), enc = new TextEncoder(); for (const m of MAGIC) w.byte(m); w.byte(TILE_VERSION);
  const ox = t.ox, oz = t.oz, cell = t.cell; w.u(t.tx); w.u(t.tz); w.s(ox); w.s(oz); w.u(cell);
  // names, each once
  const strs = [], ids = new Map(); const S = (v) => { if (v === undefined || v === null || v === '') return 0; let i = ids.get(v); if (i === undefined) { strs.push(v); i = strs.length; ids.set(v, i); } return i; };
  for (const r of t.roads) { S(r.n); S(r.kn); } for (const b of t.buildings) { S(b.n); S(b.c); S(b.mt); S(b.rc); S(b.rs); } for (const p of t.places) { S(p[2]); S(p[3]); S(p[4]); if (p[6]) for (const k of PLACE_INFO) S(p[6][k]); } for (const l of t.landmarks) S(l.n);
  w.u(strs.length); for (const s of strs) { const b = enc.encode(s); w.u(b.length); w.bytes(b); }
  // ground, by cell
  const keys = Object.keys(t.cells); w.u(keys.length);
  for (const key of keys) { const [cx, cz] = key.split(',').map(Number), lx = cx - t.cx0, lz = cz - t.cz0; if (lx < 0 || lz < 0 || lx > 255 || lz > 255) throw new Error('cell outside its tile: ' + key); w.byte(lx); w.byte(lz); const cox = ox + lx * cell, coz = oz + lz * cell, c = t.cells[key];
    for (const L of LAYERS) { const polys = c[L] || []; w.u(polys.length); for (const p of polys) { putLine(w, p.o, cox, coz); w.u(p.h.length); for (const h of p.h) putLine(w, h, cox, coz); } } }
  // roads
  w.u(t.roads.length);
  for (const r of t.roads) { w.u(r.id); w.byte(r.k); w.u(S(r.n)); w.u(S(r.kn)); w.u(int(r.w, 100, 'road width')); w.byte((r.ow ? 1 : 0) | (r.st ? 2 : 0)); w.u(int(r.sw, 100, 'footpath width')); w.u(int(r.ln, 1, 'lanes'));
    w.u(r.j.length / 2); for (let i = 0; i < r.j.length; i += 2) { w.u(r.j[i]); w.u(int(r.j[i + 1], 10, 'junction radius')); } putLine(w, r.p, ox, oz); }
  // buildings: a byte says which of the optional fields follow
  w.u(t.buildings.length);
  for (const b of t.buildings) { const f = (b.m ? 1 : 0) | (b.n ? 2 : 0) | (b.c ? 4 : 0) | (b.mt ? 8 : 0) | (b.rc ? 16 : 0) | (b.rs ? 32 : 0) | (b.q ? 64 : 0) | (b.shop ? 128 : 0);
    w.byte(b.k); w.byte(f); w.u(int(b.h, 10, 'height')); w.u(int(b.l, 1, 'levels')); if (b.m) w.u(int(b.m, 10, 'base height')); if (b.n) w.u(S(b.n)); if (b.c) w.u(S(b.c)); if (b.mt) w.u(S(b.mt)); if (b.rc) w.u(S(b.rc)); if (b.rs) w.u(S(b.rs));
    putLine(w, b.p, ox, oz); if (b.q) { w.u(b.q.length); for (const h of b.q) putLine(w, h, ox, oz); } }
  // trees: [x, z, size, kind] each, steps from the tree before
  { const T = t.trees, n = T.length / 4; w.u(n); let px = ox, pz = oz; for (let i = 0; i < n; i++) { w.s(T[i * 4] - px); w.s(T[i * 4 + 1] - pz); w.u(T[i * 4 + 2]); w.byte(T[i * 4 + 3]); px = T[i * 4]; pz = T[i * 4 + 1]; } }
  w.u(t.walls.length); for (const wl of t.walls) { w.byte(wl.k); putLine(w, wl.p, ox, oz); }
  // places, landmarks and street things are kept to a tenth of a metre, as before
  const dx = ox / 10, dz = oz / 10;
  w.u(t.places.length); for (const p of t.places) { w.s(int(p[0], 10, 'place x') - dx); w.s(int(p[1], 10, 'place z') - dz); w.u(S(p[2])); const named = p.length > 3, info = named ? p[6] : null; if (named && (p.length < 6 || p.length > 7 || (p[5] !== 0 && p[5] !== 1) || (p.length === 7 && !info))) throw new Error('place shape');
    const f = (named ? 1 : 0) | (named && p[5] ? 2 : 0) | (info ? 4 : 0); w.byte(f); if (named) { w.u(S(p[3])); w.u(S(p[4])); }
    if (info) { let m = 0; PLACE_INFO.forEach((k, i) => { if (info[k]) m |= 1 << i; }); for (const k of Object.keys(info)) if (k !== 'id' && (!PLACE_INFO.includes(k) || !info[k])) throw new Error('place detail ' + k);
      w.byte(m); PLACE_INFO.forEach((k, i) => { if (m & (1 << i)) w.u(S(info[k])); }); const id = info.id || '', ty = id ? ID_TYPES.indexOf(id[0]) : 0; if (ty < 0 || (id && !/^[nwr][1-9]\d*$/.test(id))) throw new Error('place id ' + id); w.byte(ty); if (ty) w.u(+id.slice(1)); } }
  w.u(t.landmarks.length); for (const l of t.landmarks) { w.u(S(l.n)); w.s(int(l.x, 10, 'landmark x') - dx); w.s(int(l.z, 10, 'landmark z') - dz); }
  for (const k of THINGS) { const a = t.things[k] || []; w.u(a.length / 2); let px = dx, pz = dz; for (let i = 0; i < a.length; i += 2) { const x = int(a[i], 10, k), z = int(a[i + 1], 10, k); w.s(x - px); w.s(z - pz); px = x; pz = z; } }
  return w.done();
}

export function decodeTile(buf) {
  const r = new Reader(buf instanceof Uint8Array ? buf : new Uint8Array(buf)), dec = new TextDecoder();
  for (const m of MAGIC) if (r.byte() !== m) throw new Error('not a city tile'); if (r.byte() !== TILE_VERSION) throw new Error('city tile of another version');
  const tx = r.u(), tz = r.u(), ox = r.s(), oz = r.s(), cell = r.u();
  const strs = ['']; { const n = r.u(); for (let i = 0; i < n; i++) { const len = r.u(); strs.push(dec.decode(r.b.subarray(r.n, r.n + len))); r.n += len; } }
  const t = { tx, tz, ox, oz, cell, cx0: 0, cz0: 0, cells: {}, roads: [], buildings: [], trees: null, walls: [], places: [], landmarks: [], things: {} };
  const nCells = r.u(), cells = []; for (let i = 0; i < nCells; i++) { const lx = r.byte(), lz = r.byte(), cox = ox + lx * cell, coz = oz + lz * cell, c = {};
    for (const L of LAYERS) { const n = r.u(); if (!n) continue; const polys = new Array(n); for (let k = 0; k < n; k++) { const o = getLine(r, cox, coz), nh = r.u(), h = new Array(nh); for (let q = 0; q < nh; q++) h[q] = getLine(r, cox, coz); polys[k] = { o, h }; } c[L] = polys; }
    cells.push([lx, lz, c]); }
  t._cells = cells; // keyed by the caller, who knows where the tile's first cell is in the city
  const nRoads = r.u(); for (let i = 0; i < nRoads; i++) { const id = r.u(), k = r.byte(), n = strs[r.u()], kn = strs[r.u()], w = r.u() / 100, f = r.byte(), sw = r.u() / 100, ln = r.u(), nj = r.u(), j = new Array(nj * 2); for (let q = 0; q < nj; q++) { j[q * 2] = r.u(); j[q * 2 + 1] = r.u() / 10; }
    t.roads.push({ id, k, n, kn, w, ow: f & 1, sw, st: (f >> 1) & 1, ln, j, p: getLine(r, ox, oz) }); }
  const nB = r.u(); for (let i = 0; i < nB; i++) { const k = r.byte(), f = r.byte(), b = { k, h: r.u() / 10, l: r.u(), p: null }; if (f & 1) b.m = r.u() / 10; if (f & 2) b.n = strs[r.u()]; if (f & 4) b.c = strs[r.u()]; if (f & 8) b.mt = strs[r.u()]; if (f & 16) b.rc = strs[r.u()]; if (f & 32) b.rs = strs[r.u()]; if (f & 128) b.shop = 1;
    b.p = getLine(r, ox, oz); if (f & 64) { const nh = r.u(); b.q = new Array(nh); for (let q = 0; q < nh; q++) b.q[q] = getLine(r, ox, oz); } t.buildings.push(b); }
  { const n = r.u(), T = new Int32Array(n * 4); let px = ox, pz = oz; for (let i = 0; i < n; i++) { px += r.s(); pz += r.s(); T[i * 4] = px; T[i * 4 + 1] = pz; T[i * 4 + 2] = r.u(); T[i * 4 + 3] = r.byte(); } t.trees = T; }
  const nW = r.u(); for (let i = 0; i < nW; i++) { const k = r.byte(); t.walls.push({ k, p: getLine(r, ox, oz) }); }
  const dx = ox / 10, dz = oz / 10;
  const nP = r.u(); for (let i = 0; i < nP; i++) { const x = (r.s() + dx) / 10, z = (r.s() + dz) / 10, tr = strs[r.u()], f = r.byte(); const p = [x, z, tr]; if (f & 1) { p.push(strs[r.u()], strs[r.u()], f & 2 ? 1 : 0); } if (f & 4) { const m = r.byte(), info = {}; PLACE_INFO.forEach((k, i) => { if (m & (1 << i)) info[k] = strs[r.u()]; }); const ty = r.byte(); if (ty) info.id = ID_TYPES[ty] + r.u(); p.push(info); } t.places.push(p); }
  const nL = r.u(); for (let i = 0; i < nL; i++) { const n = strs[r.u()]; t.landmarks.push({ n, x: (r.s() + dx) / 10, z: (r.s() + dz) / 10 }); }
  for (const k of THINGS) { const n = r.u(), a = new Array(n * 2); let px = dx, pz = dz; for (let i = 0; i < n; i++) { px += r.s(); pz += r.s(); a[i * 2] = px / 10; a[i * 2 + 1] = pz / 10; } t.things[k] = a; }
  if (r.n !== r.b.length) throw new Error('city tile: ' + (r.b.length - r.n) + ' bytes left over');
  return t;
}
// give the decoded cells their place in the city: key 'cx,cz' counted from the city's first cell
export function keyCells(t, cx0, cz0) { t.cx0 = cx0; t.cz0 = cz0; t.cells = {}; for (const [lx, lz, c] of t._cells) t.cells[(cx0 + lx) + ',' + (cz0 + lz)] = c; delete t._cells; return t; }

// ---------- the overview for the big map: the whole city's roads (simplified, to a tenth of a metre), water and parks ----------
//   magic 'BLRO', version; strings; roads by kind: name, Kannada name, width (cm), one-way, line; areas: kind, outline + holes
export const AREA_KINDS = ['earth', 'grass', 'pitch', 'sett', 'water'];
export function encodeOverview(o) {
  const w = new Writer(), enc = new TextEncoder(); for (const m of [0x42, 0x4c, 0x52, 0x4f]) w.byte(m); w.byte(TILE_VERSION);
  const strs = [], ids = new Map(); const S = (v) => { if (!v) return 0; let i = ids.get(v); if (i === undefined) { strs.push(v); i = strs.length; ids.set(v, i); } return i; };
  for (const r of o.roads) { S(r.n); S(r.kn); } w.u(strs.length); for (const s of strs) { const b = enc.encode(s); w.u(b.length); w.bytes(b); }
  w.u(o.roads.length); let px = 0, pz = 0; for (const r of o.roads) { w.byte(r.k | (r.ow ? 128 : 0)); w.u(S(r.n)); w.u(S(r.kn)); w.u(Math.round(r.w * 10)); const p = r.p, n = p.length / 2; w.u(n); for (let i = 0; i < n; i++) { w.s(p[i * 2] - px); w.s(p[i * 2 + 1] - pz); px = p[i * 2]; pz = p[i * 2 + 1]; } }
  w.u(o.areas.length); px = 0; pz = 0; for (const a of o.areas) { w.byte(AREA_KINDS.indexOf(a.kind)); w.u(a.rings.length); for (const p of a.rings) { const n = p.length / 2; w.u(n); for (let i = 0; i < n; i++) { w.s(p[i * 2] - px); w.s(p[i * 2 + 1] - pz); px = p[i * 2]; pz = p[i * 2 + 1]; } } }
  return w.done();
}
export function decodeOverview(buf) {
  const r = new Reader(buf instanceof Uint8Array ? buf : new Uint8Array(buf)), dec = new TextDecoder(); for (const m of [0x42, 0x4c, 0x52, 0x4f]) if (r.byte() !== m) throw new Error('not a city overview'); if (r.byte() !== TILE_VERSION) throw new Error('city overview of another version');
  const strs = ['']; { const n = r.u(); for (let i = 0; i < n; i++) { const len = r.u(); strs.push(dec.decode(r.b.subarray(r.n, r.n + len))); r.n += len; } }
  const roads = [], areas = []; let px = 0, pz = 0; const nR = r.u();
  for (let i = 0; i < nR; i++) { const kb = r.byte(), n = strs[r.u()], kn = strs[r.u()], w = r.u() / 10, np = r.u(), p = new Float32Array(np * 2); for (let q = 0; q < np; q++) { px += r.s(); pz += r.s(); p[q * 2] = px / 10; p[q * 2 + 1] = pz / 10; } roads.push({ k: kb & 127, ow: kb >> 7, name: n, kn, w, p }); }
  px = 0; pz = 0; const nA = r.u(); for (let i = 0; i < nA; i++) { const kind = AREA_KINDS[r.byte()], nr = r.u(), rings = []; for (let q = 0; q < nr; q++) { const np = r.u(), p = new Float32Array(np * 2); for (let v = 0; v < np; v++) { px += r.s(); pz += r.s(); p[v * 2] = px / 10; p[v * 2 + 1] = pz / 10; } rings.push(p); } areas.push({ kind, rings }); }
  return { roads, areas };
}

// the bytes as fetched are gzipped: this gives them back unpacked (browser and Node 18+)
export async function gunzip(body) { const ds = new DecompressionStream('gzip'); const stream = body instanceof ReadableStream ? body.pipeThrough(ds) : new Blob([body]).stream().pipeThrough(ds); return new Uint8Array(await new Response(stream).arrayBuffer()); }
