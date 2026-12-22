// Cuts the city out of a bulk OpenStreetMap file (.osm.pbf, for example Geofabrik's southern zone of India) and writes it
// in the same form the Overpass downloads have (see pipeline/fetch.mjs), so pipeline/build.mjs reads either.
//   node pipeline/pbf.mjs [file.osm.pbf]      OUT=raw_25km (folder under data/), KM=25 (distance from the centre, every way)
// The centre is the takeUforward office in HSR Layout. Nothing but Node is needed: the file format is read here.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = process.argv[2] || path.join(ROOT, 'data/osm_extract/southern-zone.osm.pbf');
const OUT = path.join(ROOT, 'data', process.env.OUT || 'raw_25km');
const CENTRE = { lat: 12.9091955, lon: 77.6452391 }, KM = +(process.env.KM || 25);
const MX = 111320 * Math.cos((12.9748 * Math.PI) / 180), MZ = 110574; // the game's metres per degree
const r4 = (v) => +v.toFixed(4);
const AREA = { s: r4(CENTRE.lat - (KM * 1000) / MZ), w: r4(CENTRE.lon - (KM * 1000) / MX), n: r4(CENTRE.lat + (KM * 1000) / MZ), e: r4(CENTRE.lon + (KM * 1000) / MX) };
const ROWS = 8, COLS = 8, MARGIN = 0.045; // nodes are kept 5 km past the edge so that what crosses it keeps its shape
const S7 = Math.round(AREA.s * 1e7), W7 = Math.round(AREA.w * 1e7), N7 = Math.round(AREA.n * 1e7), E7 = Math.round(AREA.e * 1e7), M7 = Math.round(MARGIN * 1e7);
const T0 = Date.now(), lapse = () => ((Date.now() - T0) / 1000).toFixed(0) + ' s';

// ---------- protocol buffers, as much as this file needs ----------
class Rd {
  constructor(b, p = 0, e = b.length) { this.b = b; this.p = p; this.e = e; }
  v() { const b = this.b; let p = this.p, x = b[p++]; if (x < 128) { this.p = p; return x; } let r = x & 127, m = 128; for (;;) { x = b[p++]; r += (x & 127) * m; if (x < 128) break; m *= 128; } this.p = p; return r; }
  s() { const v = this.v(); return v % 2 ? -(v + 1) / 2 : v / 2; }
  skip(w) { if (w === 0) this.v(); else if (w === 2) { const l = this.v(); this.p += l; } else if (w === 1) this.p += 8; else if (w === 5) this.p += 4; else throw new Error('wire type ' + w); }
}

const buf = fs.readFileSync(SRC);
console.log('read', (buf.length / 1048576).toFixed(0), 'MB;', 'area', JSON.stringify(AREA));
const blobs = [];
for (let p = 0; p < buf.length;) { const hl = buf.readUInt32BE(p); p += 4; const r = new Rd(buf, p, p + hl); let type = '', size = 0;
  while (r.p < r.e) { const t = r.v(), f = t >>> 3, w = t & 7; if (f === 1 && w === 2) { const l = r.v(); type = buf.toString('latin1', r.p, r.p + l); r.p += l; } else if (f === 3 && w === 0) size = r.v(); else r.skip(w); }
  p += hl; if (type === 'OSMData') blobs.push({ p, size }); p += size; }
function data(i) { const { p, size } = blobs[i], r = new Rd(buf, p, p + size); let raw = null, z = null;
  while (r.p < r.e) { const t = r.v(), f = t >>> 3, w = t & 7; if (w === 2) { const l = r.v(); if (f === 1) raw = buf.subarray(r.p, r.p + l); else if (f === 3) z = buf.subarray(r.p, r.p + l); else throw new Error('this file is packed in a way not read here (field ' + f + ')'); r.p += l; } else r.skip(w); }
  return raw || zlib.inflateSync(z); }
function block(d) { const r = new Rd(d), strs = [], groups = []; let gran = 100, latOff = 0, lonOff = 0;
  while (r.p < r.e) { const t = r.v(), f = t >>> 3, w = t & 7;
    if (w === 2) { const l = r.v(), s = r.p, e = s + l; r.p = e; if (f === 1) { const q = new Rd(d, s, e); while (q.p < q.e) { q.v(); const ll = q.v(); strs.push(q.p, q.p + ll); q.p += ll; } } else if (f === 2) groups.push(s, e); }
    else if (w === 0) { const v = r.v(); if (f === 17) gran = v; else if (f === 19) latOff = v; else if (f === 20) lonOff = v; } else r.skip(w); }
  const cache = new Array(strs.length / 2); return { d, groups, gran, latOff, lonOff, str: (i) => cache[i] ?? (cache[i] = d.toString('utf8', strs[i * 2], strs[i * 2 + 1])) }; }
// what a block holds: 1 nodes, 2 ways, 4 relations
function kinds(i) { const B = block(data(i)); let m = 0; for (let g = 0; g < B.groups.length; g += 2) { const r = new Rd(B.d, B.groups[g], B.groups[g + 1]); while (r.p < r.e) { const t = r.v(), f = t >>> 3; m |= f === 1 || f === 2 ? 1 : f === 3 ? 2 : f === 4 ? 4 : 0; r.skip(t & 7); } } return m; }
function firstWith(mask) { let lo = 0, hi = blobs.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (kinds(mid) & mask) hi = mid; else lo = mid + 1; } return lo; }
const firstWay = firstWith(6), firstRel = firstWith(4);
console.log(blobs.length, 'blocks; ways from', firstWay, 'relations from', firstRel, lapse());

// ---------- output: one file per layer and box, written as it goes ----------
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const files = new Map(), count = {};
function put(name, s) { let f = files.get(name); if (!f) { f = { fd: fs.openSync(path.join(OUT, name + '.json'), 'w'), q: ['{"elements":['], n: 0, len: 0 }; files.set(name, f); } f.q.push(f.n++ ? ',\n' + s : '\n' + s); f.len += s.length; if (f.len > 4e6) { fs.writeSync(f.fd, f.q.join('')); f.q = []; f.len = 0; } }
const boxOf = (lat7, lon7) => Math.min(ROWS - 1, Math.max(0, Math.floor(((lat7 - S7) / (N7 - S7)) * ROWS))) + '_' + Math.min(COLS - 1, Math.max(0, Math.floor(((lon7 - W7) / (E7 - W7)) * COLS)));
const emit = (layer, lat7, lon7, s) => { count[layer] = (count[layer] || 0) + 1; put(layer === 'rail' ? 'rail' : layer + '_' + boxOf(lat7, lon7), s); };
const deg = (v) => (v / 1e7).toFixed(7);
const inArea = (lat7, lon7) => lat7 >= S7 && lat7 <= N7 && lon7 >= W7 && lon7 <= E7;
const geomStr = (g) => { let s = '['; for (let i = 0; i < g.length; i += 2) s += (i ? ',' : '') + '{"lat":' + deg(g[i]) + ',"lon":' + deg(g[i + 1]) + '}'; return s + ']'; };

// ---------- relations first (they sit at the end of the file): which ways they are made of ----------
const WANT_REL = ['building', 'leisure', 'landuse', 'natural'];
const rels = [], member = new Set();
for (let i = firstRel; i < blobs.length; i++) { const B = block(data(i)), d = B.d;
  for (let g = 0; g < B.groups.length; g += 2) { const r = new Rd(d, B.groups[g], B.groups[g + 1]);
    while (r.p < r.e) { const t = r.v(), f = t >>> 3, w = t & 7; if (f !== 4 || w !== 2) { r.skip(w); continue; } const l = r.v(), q = new Rd(d, r.p, r.p + l); r.p += l;
      let id = 0, ks = null, vs = null, roles = null, mem = null, types = null;
      while (q.p < q.e) { const tt = q.v(), ff = tt >>> 3, ww = tt & 7; if (ww === 0) { const v = q.v(); if (ff === 1) id = v; } else if (ww === 2) { const ll = q.v(), a = [q.p, q.p + ll]; q.p += ll; if (ff === 2) ks = a; else if (ff === 3) vs = a; else if (ff === 8) roles = a; else if (ff === 9) mem = a; else if (ff === 10) types = a; } else q.skip(ww); }
      if (!ks || !mem) continue; const tags = {}, rk = new Rd(d, ks[0], ks[1]), rv = new Rd(d, vs[0], vs[1]); while (rk.p < rk.e) tags[B.str(rk.v())] = B.str(rv.v());
      if (!WANT_REL.some((k) => tags[k] !== undefined)) continue;
      const rm = new Rd(d, mem[0], mem[1]), rr = new Rd(d, roles[0], roles[1]), rt = new Rd(d, types[0], types[1]), ms = []; let ref = 0;
      while (rm.p < rm.e) { ref += rm.s(); const role = B.str(rr.v()), ty = rt.v(); if (ty === 1) { ms.push(ref, role); member.add(ref); } }
      if (ms.length) rels.push({ id, tags, ms }); } } }
console.log(rels.length, 'relations of buildings and areas in the whole file,', member.size, 'ways in them', lapse());

// ---------- nodes: every one near the area is kept by id, for the ways; the tagged ones inside are written ----------
let cap = 1 << 22, nn = 0, ids = new Float64Array(cap), la = new Int32Array(cap), lo = new Int32Array(cap), lastId = -1;
const NODE_KEYS = ['shop', 'amenity', 'highway', 'tourism', 'historic', 'office', 'barrier', 'man_made', 'leisure', 'public_transport', 'place'];
function find(id) { let a = 0, b = nn - 1; while (a <= b) { const m = (a + b) >> 1, v = ids[m]; if (v < id) a = m + 1; else if (v > id) b = m - 1; else return m; } return -1; }
function nodeOut(id, lat7, lon7, tags) {
  const head = '{"type":"node","id":' + id + ',"lat":' + deg(lat7) + ',"lon":' + deg(lon7) + ',"tags":' + JSON.stringify(tags) + '}';
  if (tags.railway === 'station' || tags.station === 'subway') emit('rail', lat7, lon7, head);
  if (inArea(lat7, lon7) && (tags.natural === 'tree' || NODE_KEYS.some((k) => tags[k] !== undefined))) emit('nodes', lat7, lon7, head); }
function dense(B, s, e) { const d = B.d, r = new Rd(d, s, e); let a = null, b = null, c = null, kv = null;
  while (r.p < r.e) { const t = r.v(), f = t >>> 3, w = t & 7; if (w === 2) { const l = r.v(), x = [r.p, r.p + l]; r.p += l; if (f === 1) a = x; else if (f === 8) b = x; else if (f === 9) c = x; else if (f === 10) kv = x; } else r.skip(w); }
  const ri = new Rd(d, a[0], a[1]), rla = new Rd(d, b[0], b[1]), rlo = new Rd(d, c[0], c[1]), rk = kv && kv[1] > kv[0] ? new Rd(d, kv[0], kv[1]) : null, g = B.gran / 100, oa = B.latOff / 100, ob = B.lonOff / 100;
  let id = 0, y = 0, x = 0;
  while (ri.p < ri.e) { id += ri.s(); y += rla.s(); x += rlo.s(); const lat7 = Math.round(y * g + oa), lon7 = Math.round(x * g + ob);
    const near = lat7 >= S7 - M7 && lat7 <= N7 + M7 && lon7 >= W7 - M7 && lon7 <= E7 + M7;
    if (near) { if (id <= lastId) throw new Error('nodes are not in order of id'); lastId = id; if (nn === cap) { cap *= 2; const i2 = new Float64Array(cap), a2 = new Int32Array(cap), o2 = new Int32Array(cap); i2.set(ids); a2.set(la); o2.set(lo); ids = i2; la = a2; lo = o2; } ids[nn] = id; la[nn] = lat7; lo[nn] = lon7; nn++; }
    if (rk) { if (near) { let tags = null; for (;;) { const k = rk.v(); if (!k) break; const v = rk.v(); (tags || (tags = {}))[B.str(k)] = B.str(v); } if (tags) nodeOut(id, lat7, lon7, tags); } else for (;;) { if (!rk.v()) break; rk.v(); } } } }

// ---------- ways ----------
const AREA_KEYS = ['leisure', 'landuse', 'natural', 'waterway', 'barrier', 'man_made'];
const wayGeom = new Map(); let waysSeen = 0;
function way(B, s, e) { const d = B.d, q = new Rd(d, s, e); let id = 0, ks = null, vs = null, refs = null; waysSeen++;
  while (q.p < q.e) { const t = q.v(), f = t >>> 3, w = t & 7; if (w === 0) { const v = q.v(); if (f === 1) id = v; } else if (w === 2) { const l = q.v(), a = [q.p, q.p + l]; q.p += l; if (f === 2) ks = a; else if (f === 3) vs = a; else if (f === 8) refs = a; } else q.skip(w); }
  if (!refs) return; const rr = new Rd(d, refs[0], refs[1]), g = []; let ref = 0, inside = -1;
  while (rr.p < rr.e) { ref += rr.s(); const i = find(ref); if (i < 0) continue; if (inside < 0 && inArea(la[i], lo[i])) inside = g.length; g.push(la[i], lo[i]); }
  if (g.length < 4) return;
  if (member.has(id)) wayGeom.set(id, Int32Array.from(g));
  if (!ks) return; const tags = {}, rk = new Rd(d, ks[0], ks[1]), rv = new Rd(d, vs[0], vs[1]); while (rk.p < rk.e) tags[B.str(rk.v())] = B.str(rv.v());
  const rail = tags.railway !== undefined, hw = tags.highway !== undefined, bd = tags.building !== undefined || tags['building:part'] !== undefined, ar = tags.amenity === 'parking' || AREA_KEYS.some((k) => tags[k] !== undefined);
  if (!rail && (inside < 0 || !(hw || bd || ar))) return;
  const s2 = '{"type":"way","id":' + id + ',"tags":' + JSON.stringify(tags) + ',"geometry":' + geomStr(g) + '}', i0 = Math.max(0, inside);
  if (rail) emit('rail', g[i0], g[i0 + 1], s2); if (inside < 0) return;
  if (hw) emit('highways', g[i0], g[i0 + 1], s2); if (bd) emit('buildings', g[i0], g[i0 + 1], s2); if (ar) emit('areas', g[i0], g[i0 + 1], s2); }

for (let i = 0; i <= Math.min(firstRel, blobs.length - 1); i++) { const B = block(data(i)), d = B.d;
  for (let g = 0; g < B.groups.length; g += 2) { const r = new Rd(d, B.groups[g], B.groups[g + 1]);
    while (r.p < r.e) { const t = r.v(), f = t >>> 3, w = t & 7; if (w !== 2) { r.skip(w); continue; } const l = r.v(), s = r.p, e = s + l; r.p = e; if (f === 2) dense(B, s, e); else if (f === 3) way(B, s, e); else if (f === 1) throw new Error('plain nodes are not read here'); } }
  if (i % 400 === 0 || i === firstWay) console.log('  block', i, 'of', firstRel, '|', nn, 'nodes kept,', waysSeen, 'ways seen', lapse()); }
console.log(nn, 'nodes near the area,', waysSeen, 'ways seen,', wayGeom.size, 'ways kept for relations', lapse());

// ---------- relations, with the shape of every way they are made of ----------
for (const r of rels) { let s = '', first = null, hit = false;
  for (let i = 0; i < r.ms.length; i += 2) { const g = wayGeom.get(r.ms[i]); if (!g) continue; if (!first) first = g; if (!hit) for (let k = 0; k < g.length; k += 2) if (inArea(g[k], g[k + 1])) { hit = true; first = [g[k], g[k + 1]]; break; }
    s += (s ? ',' : '') + '{"type":"way","ref":' + r.ms[i] + ',"role":' + JSON.stringify(r.ms[i + 1]) + ',"geometry":' + geomStr(g) + '}'; }
  if (!hit) continue; const out = '{"type":"relation","id":' + r.id + ',"tags":' + JSON.stringify(r.tags) + ',"members":[' + s + ']}';
  if (r.tags.building !== undefined) emit('buildings', first[0], first[1], out); if (r.tags.leisure !== undefined || r.tags.landuse !== undefined || r.tags.natural !== undefined) emit('areas', first[0], first[1], out); }

for (const f of files.values()) { fs.writeSync(f.fd, f.q.join('') + '\n]}\n'); fs.closeSync(f.fd); }
fs.writeFileSync(path.join(OUT, 'area.json'), JSON.stringify({ ...AREA, centre: CENTRE, km: KM, source: path.basename(SRC), made: new Date().toISOString().slice(0, 10), count }, null, 2) + '\n');
console.log('written', files.size, 'files to', OUT, JSON.stringify(count), lapse());
