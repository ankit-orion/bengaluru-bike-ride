// Turns the raw OpenStreetMap downloads in data/raw_city (see pipeline/fetch.mjs) into the game's city data:
//   public/data/tiles/X_Z.tile   one binary file per 2048 m square (src/tilecodec.js), gzipped
//   public/data/index.json       what the whole city is: the grid, which tiles exist, suburb names, named parks and lakes, the metro,
//                                and the places added by hand (data/extra_places.json)
//   public/data/overview.tile    every road, park and lake of the whole city, simplified, for the big map
// Every tile is read back and compared with what was written, value for value, before the run counts as good.
// RAW=raw_wide builds the old 5 x 5 km area from data/raw_wide instead (same code, for a quick try-out).
// RAW=raw_25km builds from the folder pipeline/pbf.mjs cuts out of a bulk OpenStreetMap file: the box in its area.json, or with
// BOX=city only the box pipeline/fetch.mjs downloads. OUT=folder writes somewhere other than public/data. PARTIAL=1 goes on
// without a layer that has not been downloaded yet (a try-out only).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import ClipperLib from 'clipper-lib';
import { encodeTile, decodeTile, keyCells, encodeOverview, decodeOverview, LAYERS, THINGS } from '../src/tilecodec.js';
import { flyovers } from './flyovers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAWNAME = process.env.RAW || 'raw_city';
const RAW = path.join(ROOT, 'data', RAWNAME);
const OUT = process.env.OUT ? path.resolve(process.env.OUT) : path.join(ROOT, 'public/data'); /* OUT=folder writes somewhere else (a try-out that leaves the game's data alone) */
const T0 = Date.now(); const lapse = () => ((Date.now() - T0) / 1000).toFixed(1) + ' s';

// every file of a layer (one, or one per box of the download); an element that lies across two boxes comes once
function* layer(name) {
  const files = fs.readdirSync(RAW).filter((f) => f === name + '.json' || new RegExp('^' + name + '_\\d+_\\d+\\.json$').test(f)).sort();
  if (!files.length) { if (process.env.PARTIAL) { console.log('  PARTIAL: no ' + name + ' files yet, going on without that layer'); return; } throw new Error('no ' + name + ' files in ' + RAW + ' (run node pipeline/fetch.mjs until it says ALL DOWNLOADED)'); }
  const seen = new Set();
  for (const f of files) { const els = JSON.parse(fs.readFileSync(path.join(RAW, f), 'utf8')).elements; for (const e of els) { const k = e.type[0] + e.id; if (seen.has(k)) continue; seen.add(k); yield e; } }
}

// ---------- projection: metres east (x) and south (z) of MG Road ----------
const LAT0 = 12.9748, LON0 = 77.6065;
const MX = 111320 * Math.cos((LAT0 * Math.PI) / 180), MZ = 110574;
const P = (lat, lon) => [(lon - LON0) * MX, -(lat - LAT0) * MZ];
const CELL = 256, TILE_CELLS = 8, TILE = CELL * TILE_CELLS; // a tile is 8 x 8 cells = 2048 m
// the area the data really covers: the download's box (read from fetch.mjs so the two cannot drift apart)
let BOUND;
const areaFile = path.join(RAW, 'area.json'); /* a folder made by pipeline/pbf.mjs says itself what box it covers */
const boxed = (a) => { const [x0, z1] = P(+a.s, +a.w), [x1, z0] = P(+a.n, +a.e); return { x0: Math.ceil(x0), x1: Math.floor(x1), z0: Math.ceil(z0), z1: Math.floor(z1) }; };
if (RAWNAME === 'raw_wide') BOUND = { x0: -2535, x1: 2535, z0: -2385, z1: 2230 };
else if (fs.existsSync(areaFile) && process.env.BOX !== 'city') { /* BOX=city: read this folder, but keep to the box pipeline/fetch.mjs downloads */ const a = JSON.parse(fs.readFileSync(areaFile, 'utf8')); if (![a.s, a.w, a.n, a.e].every((v) => isFinite(v))) throw new Error('area.json has no s, w, n, e'); BOUND = boxed(a); }
else { const src = fs.readFileSync(path.join(ROOT, 'pipeline/fetch.mjs'), 'utf8'), m = src.match(/AREA\s*=\s*\{\s*s:\s*([\d.]+),\s*w:\s*([\d.]+),\s*n:\s*([\d.]+),\s*e:\s*([\d.]+)/); if (!m) throw new Error('AREA not found in fetch.mjs');
  const [x0, z1] = P(+m[1], +m[2]), [x1, z0] = P(+m[3], +m[4]); BOUND = { x0: Math.ceil(x0), x1: Math.floor(x1), z0: Math.ceil(z0), z1: Math.floor(z1) }; }
// tile edges fall 1024 m either side of the origin, so the start of the ride (MG Road) is in the middle of a tile
const X0 = Math.floor((BOUND.x0 + TILE / 2) / TILE) * TILE - TILE / 2, Z0 = Math.floor((BOUND.z0 + TILE / 2) / TILE) * TILE - TILE / 2;
const NTX = Math.ceil((BOUND.x1 - X0) / TILE), NTZ = Math.ceil((BOUND.z1 - Z0) / TILE), NX = NTX * TILE_CELLS, NZ = NTZ * TILE_CELLS;
const S = 100; // clipper works in centimetres
console.log('area', JSON.stringify(BOUND), ((BOUND.x1 - BOUND.x0) / 1000).toFixed(1) + ' x ' + ((BOUND.z1 - BOUND.z0) / 1000).toFixed(1) + ' km; tiles', NTX + ' x ' + NTZ, 'from', X0, Z0);

// ---------- small helpers ----------
let seedState = 1;
const hash = (n) => { let t = (n ^ 0x9e3779b9) >>> 0; t = Math.imul(t ^ (t >>> 16), 0x85ebca6b); t = Math.imul(t ^ (t >>> 13), 0xc2b2ae35); return ((t ^ (t >>> 16)) >>> 0) / 4294967296; };
const rnd = () => hash(seedState++);
const num = (v) => { if (v == null) return NaN; const m = String(v).replace(',', '.').match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : NaN; };
const cm = (v) => Math.round(v * 100);
// lines and outlines are flat [x, z, x, z ...] in metres
const flatPts = (g) => { const o = new Float64Array(g.length * 2); for (let i = 0; i < g.length; i++) { const p = P(g[i].lat, g[i].lon); o[i * 2] = p[0]; o[i * 2 + 1] = p[1]; } return o; };
const ringArea = (r) => { let a = 0; const n = r.length; for (let i = 0; i < n; i += 2) { const j = (i + 2) % n; a += r[i] * r[j + 1] - r[j] * r[i + 1]; } return a / 2; };
const closeRing = (p) => { const n = p.length; if (n >= 8 && Math.abs(p[0] - p[n - 2]) < 0.01 && Math.abs(p[1] - p[n - 1]) < 0.01) return p.slice(0, n - 2); return null; };
const reversed = (p) => { const o = new Float64Array(p.length); for (let i = 0; i < p.length; i += 2) { o[i] = p[p.length - 2 - i]; o[i + 1] = p[p.length - 1 - i]; } return o; };
const boxOf = (p) => { let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (let i = 0; i < p.length; i += 2) { if (p[i] < x0) x0 = p[i]; if (p[i] > x1) x1 = p[i]; if (p[i + 1] < z0) z0 = p[i + 1]; if (p[i + 1] > z1) z1 = p[i + 1]; } return [x0, z0, x1, z1]; };
const inBound = (x, z, m = 0) => x > BOUND.x0 - m && x < BOUND.x1 + m && z > BOUND.z0 - m && z < BOUND.z1 + m;
const anyIn = (p, m) => { for (let i = 0; i < p.length; i += 2) if (inBound(p[i], p[i + 1], m)) return true; return false; };
function pip(r, x, z) { let c = false; for (let i = 0, n = r.length, j = n - 2; i < n; j = i, i += 2) { const az = r[i + 1], bz = r[j + 1]; if ((az > z) !== (bz > z) && x < ((r[j] - r[i]) * (z - az)) / (bz - az) + r[i]) c = !c; } return c; }
function segDist(px, pz, ax, az, bx, bz) { const dx = bx - ax, dz = bz - az; const l2 = dx * dx + dz * dz; let t = l2 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(px - ax - t * dx, pz - az - t * dz); }
const concat = (a, b) => { const o = new Float64Array(a.length + b.length); o.set(a); o.set(b, a.length); return o; };

function ringsOfRelation(e) {
  // stitch member ways into closed rings, per role
  const out = { outer: [], inner: [] };
  for (const role of ['outer', 'inner']) {
    const parts = (e.members || []).filter((m) => m.type === 'way' && m.geometry && (m.role === role || (role === 'outer' && !m.role))).map((m) => flatPts(m.geometry));
    const open = [];
    for (const p of parts) { const c = closeRing(p); if (c) out[role].push(c); else if (p.length >= 4) open.push(p); }
    while (open.length) {
      let cur = open.pop(); let grew = true;
      while (grew) {
        grew = false; const c = closeRing(cur); if (c) { out[role].push(c); cur = null; break; }
        const ex = cur[cur.length - 2], ez = cur[cur.length - 1];
        for (let i = 0; i < open.length; i++) {
          const o = open[i];
          if (Math.abs(o[0] - ex) < 0.05 && Math.abs(o[1] - ez) < 0.05) { cur = concat(cur, o.subarray(2)); open.splice(i, 1); grew = true; break; }
          if (Math.abs(o[o.length - 2] - ex) < 0.05 && Math.abs(o[o.length - 1] - ez) < 0.05) { cur = concat(cur, reversed(o).subarray(2)); open.splice(i, 1); grew = true; break; }
        }
      }
      if (cur) { const c = closeRing(cur); if (c) out[role].push(c); }
    }
  }
  return out;
}

// ---------- clipper helpers ----------
const toC = (p) => { const o = new Array(p.length / 2); for (let i = 0; i < o.length; i++) o[i] = { X: Math.round(p[i * 2] * S), Y: Math.round(p[i * 2 + 1] * S) }; return o; };
function union(paths) {
  if (!paths.length) return [];
  const c = new ClipperLib.Clipper(); c.AddPaths(paths, ClipperLib.PolyType.ptSubject, true);
  const sol = new ClipperLib.Paths(); c.Execute(ClipperLib.ClipType.ctUnion, sol, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero); return sol;
}
function boolOp(type, a, b) {
  if (!a.length) return [];
  const c = new ClipperLib.Clipper(); c.AddPaths(a, ClipperLib.PolyType.ptSubject, true); if (b.length) c.AddPaths(b, ClipperLib.PolyType.ptClip, true);
  const sol = new ClipperLib.Paths(); c.Execute(type, sol, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero); return sol;
}
const diff = (a, b) => boolOp(ClipperLib.ClipType.ctDifference, a, b);
const inter = (a, b) => (b.length ? boolOp(ClipperLib.ClipType.ctIntersection, a, b) : []);
function bufferLines(groups) {
  // groups: Map(halfWidth -> [line...]); returns the union of all the buffers
  const all = [];
  for (const [hw, lines] of groups) {
    const co = new ClipperLib.ClipperOffset(2, 12);
    for (const l of lines) if (l.length >= 4) co.AddPath(toC(l), ClipperLib.JoinType.jtRound, ClipperLib.EndType.etOpenRound);
    const sol = new ClipperLib.Paths(); co.Execute(sol, hw * S); for (const p of sol) all.push(p);
  }
  return union(all);
}
const polyPaths = (rings) => rings.map((r) => { const c = toC(r); if (!ClipperLib.Clipper.Orientation(c)) c.reverse(); return c; });
const clean = (paths) => ClipperLib.Clipper.CleanPolygons(paths, 3).filter((p) => p.length >= 3 && Math.abs(ClipperLib.Clipper.Area(p)) > 0.3 * S * S);
const rectC = (x0, z0, x1, z1) => [[{ X: x0 * S, Y: z0 * S }, { X: x1 * S, Y: z0 * S }, { X: x1 * S, Y: z1 * S }, { X: x0 * S, Y: z1 * S }]];

// things that have a box, sorted into the tiles the box touches (with a margin)
class TileIndex {
  constructor(margin) { this.m = margin; this.t = new Map(); }
  add(item, bb) { const m = this.m; for (let tx = Math.max(0, Math.floor((bb[0] - m - X0) / TILE)); tx <= Math.min(NTX - 1, Math.floor((bb[2] + m - X0) / TILE)); tx++) for (let tz = Math.max(0, Math.floor((bb[1] - m - Z0) / TILE)); tz <= Math.min(NTZ - 1, Math.floor((bb[3] + m - Z0) / TILE)); tz++) { const k = tx + ',' + tz; let l = this.t.get(k); if (!l) this.t.set(k, (l = [])); l.push(item); } }
  get(tx, tz) { return this.t.get(tx + ',' + tz) || []; }
}
const tileOf = (x, z) => { const tx = Math.floor((x - X0) / TILE), tz = Math.floor((z - Z0) / TILE); return tx < 0 || tz < 0 || tx >= NTX || tz >= NTZ ? null : tx + ',' + tz; };
const GM = 48; // how far beyond a tile's edge the ground is worked out, so that what is built at the edge is whole

// ============================ ROADS ============================
const VEH = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service', 'primary_link', 'secondary_link', 'tertiary_link', 'trunk_link', 'motorway_link', 'pedestrian', 'road']);
const FOOT = new Set(['footway', 'path', 'cycleway', 'steps', 'track']);
const DEFW = { motorway: 11, trunk: 11, primary: 10.5, secondary: 9, tertiary: 8, unclassified: 6, residential: 6, living_street: 5, service: 3.8, primary_link: 5.5, secondary_link: 5.5, tertiary_link: 5, trunk_link: 5.5, motorway_link: 5.5, pedestrian: 6.5, road: 6, footway: 2.2, path: 1.6, cycleway: 2.4, steps: 2.2, track: 2.5 };
const ONEW = { primary: 8.2, secondary: 7.4, tertiary: 6.6, trunk: 8.5 };
const SIDE = { motorway: 0, trunk: 3, primary: 3.2, secondary: 2.8, tertiary: 2.4, unclassified: 1.6, residential: 1.6, road: 1.6, primary_link: 2, secondary_link: 2, tertiary_link: 1.6, trunk_link: 2 };
const KIND = { primary: 0, trunk: 0, motorway: 0, secondary: 1, tertiary: 2, unclassified: 3, residential: 3, road: 3, living_street: 4, service: 5, primary_link: 1, secondary_link: 2, tertiary_link: 2, trunk_link: 1, motorway_link: 1, pedestrian: 6 };

let roads = []; const footLines = [], plazas = [];
const nodeUse = new Map(); const nkey = (x, z) => cm(x) + ',' + cm(z);
for (const e of layer('highways')) {
  const t = e.tags || {}, k = t.highway; if (!e.geometry || e.geometry.length < 2) continue;
  if (t.tunnel === 'yes' || num(t.layer) < 0 || t.indoor === 'yes' || t.access === 'no' && k === 'service') continue;
  const pts = flatPts(e.geometry);
  if (!anyIn(pts, 60)) continue;
  if (t.area === 'yes') { const c = closeRing(pts); if (c) plazas.push(c); continue; }
  if (VEH.has(k)) {
    const oneway = t.oneway === 'yes' || t.junction === 'roundabout';
    let w = num(t.width); const lanes = Math.round(num(t.lanes));
    if (!(w > 1.5)) w = lanes > 0 ? lanes * 3.25 + 0.8 : oneway && ONEW[k] ? ONEW[k] : DEFW[k];
    if (k === 'service') w = Math.min(w, t.service === 'driveway' ? 3.2 : t.service === 'parking_aisle' ? 4.6 : 4.2);
    w = Math.max(2.6, Math.min(w, 22));
    const surf = t.surface || '';
    const sett = k === 'pedestrian' || /sett|cobble|paving_stones|stone|bricks?$/.test(surf);
    const lay = num(t.layer), br = (t.bridge && t.bridge !== 'no') || lay >= 1 ? Math.max(1, Math.min(3, Math.round(lay) || 1)) : 0; /* a bridge, and the layer it is on: see pipeline/flyovers.mjs */
    roads.push({ osm: e.id, br, k: KIND[k], n: (t.name || '').trim(), kn: (t['name:kn'] || '').trim(), w: +w.toFixed(2), ow: oneway ? 1 : 0, sw: SIDE[k] || 0, sett: sett ? 1 : 0, lanes: lanes > 0 ? Math.min(lanes, 12) : 0, pts });
  } else if (FOOT.has(k)) {
    let w = num(t.width); if (!(w > 0.8)) w = DEFW[k]; footLines.push({ w: Math.min(w, 5), pts, bb: boxOf(pts) });
  }
}
// a road keeps its number for good (the runtime knows one road by it when it arrives with two tiles), so the order is the map's own
roads.sort((a, b) => a.osm - b.osm); roads.forEach((r, i) => { r.id = i; r.bb = boxOf(r.pts); });
for (const r of roads) { const p = r.pts, n = p.length / 2; for (let i = 0; i < n; i++) { const key = nkey(p[i * 2], p[i * 2 + 1]); nodeUse.set(key, (nodeUse.get(key) || 0) + (i === 0 || i === n - 1 ? 1 : 2)); } }
// junction marks per road: [pointIndex, clearRadius]
{ const widthAt = new Map();
  for (const r of roads) for (let i = 0; i < r.pts.length; i += 2) { const key = nkey(r.pts[i], r.pts[i + 1]); if ((nodeUse.get(key) || 0) >= 3) widthAt.set(key, Math.max(widthAt.get(key) || 0, r.k <= 4 ? r.w : 0)); }
  for (const r of roads) { r.j = []; for (let i = 0; i < r.pts.length; i += 2) { const key = nkey(r.pts[i], r.pts[i + 1]); if (widthAt.has(key) && widthAt.get(key) > 0) r.j.push(i / 2, +(widthAt.get(key) / 2 + 2.5).toFixed(1)); } } }
nodeUse.clear();
console.log('roads', roads.length, 'named', roads.filter((r) => r.n).length, 'different street names', new Set(roads.filter((r) => r.n).map((r) => r.n)).size, 'footways', footLines.length, 'plazas', plazas.length, lapse());

// ============================ FLYOVERS ============================
// Bridges that cross a road or a railway line are raised (pipeline/flyovers.mjs). They go into their own small file, keyed by the
// road's number, which the game reads at the start: the tiles themselves do not change. ONLY=flyovers writes just that file (and
// its stamp into index.json) and stops, for when nothing else has changed.
const FLY_STAMP = Date.now().toString(36);
{ const rails = []; for (const e of layer('rail')) { const t = e.tags || {}; if (e.type !== 'way' || !e.geometry || e.geometry.length < 2) continue; if (!/^(rail|light_rail|tram)$/.test(t.railway || '') || t.tunnel === 'yes' || (t.bridge && t.bridge !== 'no') || num(t.layer) !== 0 && !isNaN(num(t.layer))) continue; const p = flatPts(e.geometry); if (anyIn(p, 60)) rails.push(p); }
  const fly = flyovers({ roads, rails }); const fj = JSON.stringify({ v: 1, roads: fly.roads }); fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, 'flyovers.json'), fj);
  console.log('flyovers', JSON.stringify(fly.stats), 'flyovers.json', (fj.length / 1024).toFixed(0) + ' KB (gzipped ' + (zlib.gzipSync(fj).length / 1024).toFixed(0) + ' KB)', lapse());
  if (process.env.ONLY === 'flyovers') { const f = path.join(OUT, 'index.json'); if (fs.existsSync(f)) { const ix = JSON.parse(fs.readFileSync(f, 'utf8')); if (ix.meta.count && ix.meta.count.roads !== undefined && ix.meta.count.roads !== roads.length) throw new Error('the roads here (' + roads.length + ') are not the ones the tiles were built from (' + ix.meta.count.roads + '): build everything'); ix.meta.fv = FLY_STAMP; fs.writeFileSync(f, JSON.stringify(ix)); console.log('index.json stamped', FLY_STAMP); } process.exit(0); } }

// A real place the map names (a shop, a restaurant, a bank, a mall, an office, a hospital, a park...): the exact tag that says what
// it is, and the details the map records for it. Every detail is optional; an empty one is simply left out.
const PLACE_KEYS = ['shop', 'amenity', 'office', 'tourism', 'leisure', 'craft', 'healthcare'];
const NOT_PLACE = new Set(['parking', 'bench', 'toilets', 'drinking_water', 'waste_basket', 'bicycle_parking', 'parking_space', 'shelter']);
const placeTag = (t) => { for (const k of PLACE_KEYS) { const v = typeof t[k] === 'string' ? t[k].trim() : ''; if (!v || v === 'no' || (k === 'amenity' && NOT_PLACE.has(v))) continue; return k + '=' + v.slice(0, 40); } return ''; };
const cut = (v, n) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, n).trim() : '');
// a website: the first of the tags that reads as an http or https address (a bare domain gets https://); anything else is dropped
const webOf = (t) => { for (const k of ['website', 'contact:website', 'brand:website', 'url']) { let v = typeof t[k] === 'string' ? t[k].trim().split(/[;\s]/)[0] : ''; if (!v) continue;
    if (!/^https?:\/\//i.test(v)) { if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(v)) v = 'https://' + v; else continue; }
    if (v.length > 200) continue; try { const u = new URL(v); if ((u.protocol === 'http:' || u.protocol === 'https:') && u.hostname.includes('.')) return v; } catch (e) { /* not an address */ } } return ''; };
const BRAND_SITES = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data/brand_sites.json'), 'utf8')).sites || {}; } catch (e) { return {}; } })();
const placeInfo = (t, type, id, tag) => { const o = {}; if (type && id > 0) o.id = type + id; if (tag) o.tag = tag;
  const brand = cut(t.brand, 60); if (brand) o.brand = brand; const web = webOf(t) || (brand && BRAND_SITES[brand]) || ''; if (web) o.web = web; /* a branch with no website of its own gets its brand's (data/brand_sites.json, made by pipeline/brands.mjs) */ const wd = cut(t['brand:wikidata'], 16); if (/^Q\d+$/.test(wd)) o.wd = wd;
  const phone = cut(t.phone || t['contact:phone'], 40); if (phone) o.phone = phone; const hours = cut(t.opening_hours, 120); if (hours) o.hours = hours;
  /* the floor only with a house number or a street before it; the map's own `level` (counted from 0, for indoor maps) is left out */ const fl = cut(t['addr:floor'], 12), base = [cut(t['addr:housenumber'], 30), cut(t['addr:street'], 70)].filter(Boolean).join(', '), addr = base ? cut(base + (fl ? ', floor ' + fl : ''), 120) : ''; if (addr) o.addr = addr;
  const cuisine = cut(t.cuisine, 60); if (cuisine) o.cuisine = cuisine; return Object.keys(o).length ? o : null; };
// ============================ AREAS ============================
const grassRings = [], waterRings = [], earthRings = [], pitchRings = [], named = [], treeRows = [], walls = [];
const areaStats = {};
const areaPlaces = []; // named grounds that are places (a park, a sports centre, a stadium): [x, z, tags, type, id], put with the places further down
for (const e of layer('areas')) {
  const t = e.tags || {};
  if (t.name && placeTag(t)) { let bb = null; if (e.type === 'way' && e.geometry) bb = boxOf(flatPts(e.geometry)); else if (e.type === 'relation') { const o = ringsOfRelation(e).outer; for (const r of o) { const q = boxOf(r); bb = bb ? [Math.min(bb[0], q[0]), Math.min(bb[1], q[1]), Math.max(bb[2], q[2]), Math.max(bb[3], q[3])] : q; } }
    if (bb && bb[0] < 1e8) areaPlaces.push([(bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2, t, e.type[0], e.id]); }
  const cls = t.natural === 'water' || t.leisure === 'swimming_pool' || t.waterway === 'riverbank' ? 'water'
    : /^(park|garden|golf_course|playground|dog_park|nature_reserve)$/.test(t.leisure || '') || /^(grass|meadow|forest|village_green|recreation_ground|cemetery|greenfield|flowerbed|orchard|plant_nursery)$/.test(t.landuse || '') || /^(wood|scrub|grassland|heath)$/.test(t.natural || '') ? 'grass'
    : t.leisure === 'pitch' || t.leisure === 'track' ? 'pitch'
    : t.landuse === 'military' || t.landuse === 'brownfield' || t.natural === 'sand' || t.natural === 'bare_rock' ? 'earth' : null;
  const key = (t.leisure && 'leisure=' + t.leisure) || (t.landuse && 'landuse=' + t.landuse) || (t.natural && 'natural=' + t.natural) || (t.barrier && 'barrier=' + t.barrier) || (t.man_made && 'man_made=' + t.man_made) || 'other';
  areaStats[key] = (areaStats[key] || 0) + 1;
  if (e.type === 'way' && e.geometry) {
    const pts = flatPts(e.geometry);
    if (t.natural === 'tree_row') { treeRows.push(pts); continue; }
    if (t.barrier === 'wall' || t.barrier === 'fence' || t.barrier === 'retaining_wall' || t.barrier === 'hedge') { if (anyIn(pts, 0)) walls.push({ k: t.barrier === 'fence' ? 1 : t.barrier === 'hedge' ? 2 : 0, pts, bb: boxOf(pts) }); if (!cls) continue; }
  }
  if (!cls) continue;
  let rings = [], holes = [];
  if (e.type === 'way' && e.geometry) { const c = closeRing(flatPts(e.geometry)); if (c) rings = [c]; }
  else if (e.type === 'relation') { const r = ringsOfRelation(e); rings = r.outer; holes = r.inner; }
  rings = rings.filter((r) => r.length >= 6); if (!rings.length) continue;
  const dense = t.natural === 'wood' || t.landuse === 'forest' ? 2 : t.leisure === 'park' || t.leisure === 'garden' || t.landuse === 'cemetery' ? 1 : 0;
  const target = cls === 'water' ? waterRings : cls === 'grass' ? grassRings : cls === 'pitch' ? pitchRings : earthRings;
  for (const r of rings) { const bb = boxOf(r); if (bb[2] < BOUND.x0 - 100 || bb[0] > BOUND.x1 + 100 || bb[3] < BOUND.z0 - 100 || bb[1] > BOUND.z1 + 100) continue; target.push({ r, holes, dense, bb }); }
  if (t.name && rings[0]) { let sx = 0, sz = 0; const r0 = rings[0]; for (let i = 0; i < r0.length; i += 2) { sx += r0[i]; sz += r0[i + 1]; } const a = Math.abs(rings.reduce((s, r) => s + ringArea(r), 0)); const x = Math.round(sx / (r0.length / 2)), z = Math.round(sz / (r0.length / 2)); if (a > 1500 && inBound(x, z, 300)) named.push({ n: t.name, kn: t['name:kn'] || '', x, z, r: Math.round(Math.sqrt(a / Math.PI)), t: cls }); }
}
console.log('areas', Object.entries(areaStats).sort((a, b) => b[1] - a[1]).slice(0, 22).map((e) => e.join(':')).join('  '));
console.log('named areas', named.length, 'grass', grassRings.length, 'water', waterRings.length, 'pitch', pitchRings.length, 'earth', earthRings.length, 'walls', walls.length, lapse());

// ============================ BUILDINGS ============================
const BK = (t) => {
  const b = t.building || '', a = t.amenity || '';
  if (b === 'roof' || b === 'carport') return 6;
  if (b === 'train_station' || t.railway === 'station' || t.public_transport === 'station') return 8;
  if (b === 'stadium' || b === 'grandstand' || t.leisure === 'stadium') return 10;
  if (/church|cathedral|chapel|temple|mosque|shrine|religious/.test(b) || a === 'place_of_worship') return 5;
  if (/school|college|university|public|government|civic|hospital|kindergarten/.test(b) || /school|college|university|hospital|townhall|courthouse|library/.test(a)) return 4;
  if (b === 'hotel' || t.tourism === 'hotel') return 7;
  if (/commercial|retail|office|supermarket|kiosk|mall/.test(b) || t.shop) return 1;
  if (/apartments|residential|dormitory/.test(b)) return 2;
  if (/house|detached|bungalow|semidetached_house|terrace|hut/.test(b)) return 3;
  if (/industrial|warehouse|garage|garages|shed|service|construction/.test(b)) return 9;
  return 0;
};
const TRADE = (t) => {
  const s = t.shop, a = t.amenity, o = t.office, to = t.tourism;
  if (a === 'restaurant' || a === 'food_court') return 'restaurant'; if (a === 'cafe' || s === 'coffee' || s === 'tea') return 'cafe'; if (a === 'fast_food' || a === 'ice_cream') return 'fastfood';
  if (a === 'bar' || a === 'pub' || a === 'nightclub') return 'pub'; if (a === 'bank' || a === 'atm' || a === 'bureau_de_change') return 'bank'; if (a === 'pharmacy' || s === 'chemist') return 'pharmacy';
  if (s === 'bakery' || s === 'confectionery' || s === 'pastry') return 'bakery'; if (s === 'books' || s === 'stationery') return 'books'; if (s === 'clothes' || s === 'fashion' || s === 'boutique' || s === 'tailor' || s === 'fabric') return 'clothes';
  if (s === 'shoes' || s === 'bag') return 'shoes'; if (s === 'jewelry' || s === 'watches') return 'jewellery'; if (s === 'electronics' || s === 'mobile_phone' || s === 'computer') return 'electronics';
  if (s === 'supermarket' || s === 'convenience' || s === 'general' || s === 'greengrocer') return 'grocery'; if (s === 'optician') return 'optician'; if (s === 'hairdresser' || s === 'beauty' || s === 'cosmetics') return 'salon';
  if (s === 'gift' || s === 'art' || s === 'craft' || s === 'antiques') return 'gifts'; if (s === 'sports' || s === 'bicycle' || s === 'outdoor') return 'sports'; if (s === 'furniture' || s === 'interior_decoration' || s === 'houseware') return 'home';
  if (s === 'travel_agency' || o === 'travel_agent') return 'travel'; if (to === 'hotel' || to === 'guest_house' || to === 'hostel') return 'hotel'; if (a === 'clinic' || a === 'doctors' || a === 'dentist' || a === 'hospital') return 'clinic';
  if (s) return 'shop'; if (o) return 'office'; return null;
};
const KN = /[\u0C80-\u0CFF]/;
// [name in Latin letters, name in Kannada] as the map records them; nothing is invented or transliterated here
const placeName = (t) => { const raw = (t.name || '').trim(); if (!raw) return null; let en = (t['name:en'] || '').trim(), kn = (t['name:kn'] || '').trim(); if (!kn && KN.test(raw)) kn = raw.split(/\s*[\/|]\s*/).find((x) => KN.test(x)) || ''; if (!en) en = KN.test(raw) ? (raw.split(/\s*[\/|]\s*/).find((x) => !KN.test(x)) || '') : raw; if (/[^\u0000-\u024F\u2010-\u2027]/.test(en)) en = ''; if (!en && !kn) return null; return [en.slice(0, 60), kn.slice(0, 60)]; };

const buildings = [];
let bWithH = 0;
// How some real buildings look (data/building_looks.json, kept by hand and read afresh at every build): for the building with that
// OpenStreetMap id, levels (and the height that follows from them), colour, material and kind replace what the map says, before
// anything else uses them. A field left out leaves the map's value alone.
const LOOKS = new Map(), looksHit = new Set();
{ const f = path.join(ROOT, 'data/building_looks.json'); if (fs.existsSync(f)) { const o = JSON.parse(fs.readFileSync(f, 'utf8')).buildings; if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) if (v && typeof v === 'object' && /^(way|relation)\/\d+$/.test(k)) LOOKS.set(k, v); } }
const str = (v, n = 40) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
for (const e of layer('buildings')) {
  let t = e.tags || {}; const lkKey = e.type + '/' + e.id, lk = LOOKS.get(lkKey);
  if (lk) { t = Object.assign({}, t); if (num(lk.levels) > 0) { t['building:levels'] = String(Math.round(num(lk.levels))); delete t.height; } if (str(lk.colour)) t['building:colour'] = str(lk.colour); if (str(lk.material)) t['building:material'] = str(lk.material); }
  if (num(t.layer) < 0 || t.location === 'underground') continue;
  let outer = [], inner = [];
  if (e.type === 'way' && e.geometry) { const c = closeRing(flatPts(e.geometry)); if (c) outer = [c]; }
  else if (e.type === 'relation') { const r = ringsOfRelation(e); outer = r.outer; inner = r.inner; }
  const isPart = !t.building && t['building:part'];
  if (isPart && !(num(t.height) > 0 || num(t['building:levels']) > 0)) continue;
  for (let oi = 0; oi < outer.length; oi++) {
    let ring = outer[oi]; const area = Math.abs(ringArea(ring)); if (area < 7 || ring.length < 6) continue;
    let cx = 0, cz = 0; for (let i = 0; i < ring.length; i += 2) { cx += ring[i]; cz += ring[i + 1]; } cx /= ring.length / 2; cz /= ring.length / 2;
    if (!inBound(cx, cz, 30) || !tileOf(cx, cz)) continue;
    if (ringArea(ring) < 0) ring = reversed(ring);          // counter-clockwise in x,z
    const k = lk && str(lk.kind) ? BK({ building: str(lk.kind) }) : BK(t); if (lk) looksHit.add(lkKey); const hsh = hash(e.id + oi * 7919); const hs2 = hash(e.id * 3 + 17);
    let levels = num(t['building:levels']); let h = num(t.height);
    if (h > 0 || levels > 0) bWithH++;
    if (!(levels > 0) && !(h > 0)) {
      // guess, steadily per building: this is a 2-6 storey city with a few towers
      if (k === 6) levels = 1; else if (k === 3) levels = 1 + Math.floor(hsh * 2.2);
      else if (k === 5) levels = 3; else if (k === 10) levels = 7; else if (k === 9) levels = 1 + Math.floor(hsh * 1.6);
      else if (k === 4) levels = 2 + Math.floor(hsh * 2);
      else if (k === 1 || k === 7) levels = area < 120 ? 2 + Math.floor(hsh * 2) : area < 500 ? 3 + Math.floor(hsh * 3) : 3 + Math.floor(hsh * 5);
      else if (k === 2) levels = 3 + Math.floor(hsh * 3);
      else levels = area < 45 ? 1 : area < 110 ? 1 + Math.floor(hsh * 2.4) : area < 400 ? 2 + Math.floor(hsh * 3) : 2 + Math.floor(hsh * 4);
    }
    if (!(h > 0)) h = k === 6 ? 4.2 : levels * 3.25 + (k === 1 || k === 7 ? 0.9 : 0.4) + hs2 * 0.5;
    if (!(levels > 0)) levels = Math.max(1, Math.round(h / 3.3));
    h = Math.min(h, 400); levels = Math.min(Math.round(levels), 120);
    let m = num(t.min_height); if (!(m > 0)) m = num(t['building:min_level']) > 0 ? num(t['building:min_level']) * 3.25 : 0; if (m >= h) m = 0;
    const holes = inner.filter((hr) => hr.length >= 6 && pip(ring, hr[0], hr[1]));
    const tr = t.name ? TRADE(t) : null, nm = t.name ? placeName(t) : null, pt = t.name ? placeTag(t) : '', info = t.name ? placeInfo(t, e.type[0], e.id, pt) : null;
    buildings.push({ id: e.id, k, h: +h.toFixed(1), m: +m.toFixed(1), l: levels, n: (t.name || '').trim(), c: t['building:colour'] || '', mt: t['building:material'] || '', rc: t['roof:colour'] || '', rs: t['roof:shape'] || '', ring, holes, cx, cz, area, bb: boxOf(ring), tr, nm, pt, info, look: lk ? 1 : 0 });
  }
}
console.log('buildings', buildings.length, 'with recorded height or levels', bWithH, lapse());
console.log('building looks (data/building_looks.json):', LOOKS.size, 'entries,', looksHit.size, 'matched a building' + (LOOKS.size > looksHit.size ? '; not found: ' + [...LOOKS.keys()].filter((k) => !looksHit.has(k)).join(', ') : ''));
// Places added by hand (data/extra_places.json), part one: their buildings. An entry with building.ring brings a footprint drawn by
// hand for a building the map has not got; it goes in as a real building unless a mapped building already covers more than half of
// it, and then that one is used. An entry with way names a mapped building. Either way the building takes the place's name and
// trade, so the ordinary signboard code puts the name on its street front; the board is asked for on the side that faces the
// biggest road next to the plot. An entry with neither stays a landmark only (part two, further down).
const extraPlaces = [];
{ const f = path.join(ROOT, 'data/extra_places.json'); if (fs.existsSync(f)) { const byWay = new Map(); for (const b of buildings) byWay.set(b.id, b); let ni = 0;
    for (const e of JSON.parse(fs.readFileSync(f, 'utf8')).places || []) { if (!e || typeof e.name !== 'string' || !isFinite(e.lat) || !isFinite(e.lon)) continue; ni++;
      const name = e.name.trim().slice(0, 80), kind = typeof e.kind === 'string' && e.kind ? e.kind : 'office'; let [x, z] = P(+e.lat, +e.lon);
      if (!name || !inBound(x, z) || !tileOf(x, z)) { console.log('  hand-added place outside the area, left out:', name); continue; }
      let b = null; const hr = e.building && Array.isArray(e.building.ring) ? e.building.ring.filter((c) => Array.isArray(c) && isFinite(c[0]) && isFinite(c[1])) : null;
      if (hr && hr.length >= 3) {
        if (hr.length > 3 && hr[0][0] === hr[hr.length - 1][0] && hr[0][1] === hr[hr.length - 1][1]) hr.pop();
        let ring = new Float64Array(hr.length * 2); hr.forEach((c, i) => { const q = P(+c[0], +c[1]); ring[i * 2] = q[0]; ring[i * 2 + 1] = q[1]; }); if (ringArea(ring) < 0) ring = reversed(ring);
        const area = Math.abs(ringArea(ring)), bb = boxOf(ring); let cx = 0, cz = 0; for (let i = 0; i < ring.length; i += 2) { cx += ring[i]; cz += ring[i + 1]; } cx /= ring.length / 2; cz /= ring.length / 2;
        // how much of it a mapped building already covers: a grid of spots over the footprint
        const cand = buildings.filter((o) => o.bb[0] < bb[2] && o.bb[2] > bb[0] && o.bb[1] < bb[3] && o.bb[3] > bb[1]), seen = new Map(); let inside = 0;
        for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) { const sx = bb[0] + (bb[2] - bb[0]) * (i + 0.5) / 16, sz = bb[1] + (bb[3] - bb[1]) * (j + 0.5) / 16; if (!pip(ring, sx, sz)) continue; inside++; for (const o of cand) if (pip(o.ring, sx, sz)) { seen.set(o, (seen.get(o) || 0) + 1); break; } }
        let most = null, mc = 0; for (const [o, c] of seen) if (c > mc) { mc = c; most = o; }
        if (most && mc > inside / 2) { b = most; console.log('  hand-added place', name, ': the map already has a building there (way ' + most.id + '), used instead of the hand-drawn one'); }
        else if (area >= 7 && tileOf(cx, cz)) { const id = 9000000000000 + ni, lv = Math.max(1, Math.min(120, Math.round(num(e.building.levels)) || 3)), k = BK({ building: typeof e.building.kind === 'string' ? e.building.kind : kind });
          b = { id, k, h: +(lv * 3.25 + (k === 1 || k === 7 ? 0.9 : 0.4) + hash(id * 3 + 17) * 0.5).toFixed(1), m: 0, l: lv, n: '', c: str(e.building.colour), mt: str(e.building.material), rc: '', rs: '', ring, holes: [], cx, cz, area, bb, tr: null, nm: null, hand: 1, look: 1 }; buildings.push(b);
          console.log('  hand-added building for', name, ':', area.toFixed(0), 'm2,', lv, 'levels, at', cx.toFixed(0), cz.toFixed(0)); }
      } else if (e.way != null) { b = byWay.get(+e.way) || null; if (!b) console.log('  hand-added place', name, ': building way', e.way, 'is not in the data, kept as a landmark only'); }
      if (b) { b.n = name; b.nm = [name, '']; b.tr = kind; { const o = {}; const web = webOf({ website: e.website || e.web }); if (web) o.web = web; const addr = cut(e.address, 120); if (addr) o.addr = addr; b.info = Object.keys(o).length ? o : null; b.pt = ''; } if (!b.hand && (b.k === 0 || b.k === 2 || b.k === 3 || b.k === 9)) b.k = 1; x = b.cx; z = b.cz;
        // the side its board goes on: the wall that looks at the biggest road beside it (the nearest one when they are alike)
        let best = null; const R = b.ring, n = R.length;
        for (let i = 0; i < n; i += 2) { const ax = R[i], az = R[i + 1], bx = R[(i + 2) % n], bz = R[(i + 3) % n], L = Math.hypot(bx - ax, bz - az); if (L < 3) continue; const mx = (ax + bx) / 2, mz = (az + bz) / 2; let nx = (bz - az) / L, nz = -(bx - ax) / L; if (pip(R, mx + nx * 0.3, mz + nz * 0.3)) { nx = -nx; nz = -nz; }
          for (const r of roads) { if (r.k > 4 || r.bb[0] > mx + 45 || r.bb[2] < mx - 45 || r.bb[1] > mz + 45 || r.bb[3] < mz - 45) continue; let d0 = 1e9, d1 = 1e9;
            for (let q = 0; q + 3 < r.pts.length; q += 2) { d0 = Math.min(d0, segDist(mx, mz, r.pts[q], r.pts[q + 1], r.pts[q + 2], r.pts[q + 3])); d1 = Math.min(d1, segDist(mx + nx * 5, mz + nz * 5, r.pts[q], r.pts[q + 1], r.pts[q + 2], r.pts[q + 3])); }
            if (d0 > 40 || d1 > d0 - 3.5) continue; /* not beside this wall, or the wall does not look at it */ const sc = r.k * 100 + d0; if (!best || sc < best.sc) best = { sc, x: mx, z: mz, road: r.n || '', ax, az, bx, bz, nx, nz, L }; } }
        if (best) { b.px = best.x; b.pz = best.z; console.log('  ', name, ': board on the side facing', best.road || 'the road'); }
        // a fin: a full-height strip standing just proud of the street front at one end of it (wooden slats on the real building).
        // It goes in as a very thin plain building of its own, the colour asked for, against that end of the wall.
        const fin = b.hand && e.building.fin; if (best && fin && typeof fin === 'object') { const dir = { east: [1, 0], west: [-1, 0], north: [0, -1], south: [0, 1] }[fin.side] || [1, 0];
          const atA = best.ax * dir[0] + best.az * dir[1] > best.bx * dir[0] + best.bz * dir[1], ex = atA ? best.ax : best.bx, ez = atA ? best.az : best.bz, ux = (atA ? best.bx - best.ax : best.ax - best.bx) / best.L, uz = (atA ? best.bz - best.az : best.az - best.bz) / best.L;
          const w = Math.min(1.5, best.L * 0.16), o0 = 0.03, o1 = 0.42; let fr = Float64Array.from([ex + best.nx * o0, ez + best.nz * o0, ex + ux * w + best.nx * o0, ez + uz * w + best.nz * o0, ex + ux * w + best.nx * o1, ez + uz * w + best.nz * o1, ex + best.nx * o1, ez + best.nz * o1]); if (ringArea(fr) < 0) fr = reversed(fr);
          const fb = boxOf(fr); buildings.push({ id: b.id + 500000, k: 9, h: +(b.h + 0.6).toFixed(1), m: 0, l: b.l, n: '', c: str(fin.colour) || '#7b4f30', mt: 'wood', rc: '', rs: '', ring: fr, holes: [], cx: (fb[0] + fb[2]) / 2, cz: (fb[1] + fb[3]) / 2, area: Math.abs(ringArea(fr)), bb: fb, tr: null, nm: null, hand: 1, look: 1 });
          console.log('  ', name, ': fin on the', fin.side, 'end of the street front,', w.toFixed(1), 'm wide'); } }
      extraPlaces.push({ name, kind, x, z, b, landmark: e.landmark !== false }); } } }
// Buildings that line the main shopping streets are shops at street level, whatever the map tag says (most are untagged).
{ const HIGH = /brigade|church street|mahatma gandhi|commercial street|residency|st\.? ?mark|museum road|lavelle|kamaraj|dispensary|dickenson|infantry|rest house|magrath|cubbon road|richmond|wood street|castle street|100 feet|80 feet|main road|chinmaya|sampige|gandhi bazaar|avenue road|chickpet/i;
  const main = roads.filter((r) => r.k <= 2 || HIGH.test(r.n || ''));
  const RG = 64, rg = new Map(); for (const r of main) for (let i = 0; i + 3 < r.pts.length; i += 2) { const ax = r.pts[i], az = r.pts[i + 1], bx = r.pts[i + 2], bz = r.pts[i + 3]; for (let gx = Math.floor((Math.min(ax, bx) - 30) / RG); gx <= Math.floor((Math.max(ax, bx) + 30) / RG); gx++) for (let gz = Math.floor((Math.min(az, bz) - 30) / RG); gz <= Math.floor((Math.max(az, bz) + 30) / RG); gz++) { const key = gx * 100003 + gz; let l = rg.get(key); if (!l) rg.set(key, (l = [])); l.push(ax, az, bx, bz, r.w / 2 + (r.sw || 0) + 9); } }
  let turned = 0;
  for (const b of buildings) { if (b.k !== 0 && b.k !== 3 && b.k !== 2) continue; if (b.area < 30 || b.look) continue; /* one whose look was noted by hand stays what it is */ let hit = false;
    for (let q = 0; q < b.ring.length && !hit; q += 2) { const l = rg.get(Math.floor(b.ring[q] / RG) * 100003 + Math.floor(b.ring[q + 1] / RG)); if (!l) continue; for (let i = 0; i < l.length; i += 5) if (segDist(b.ring[q], b.ring[q + 1], l[i], l[i + 1], l[i + 2], l[i + 3]) < l[i + 4]) { hit = true; break; } }
    if (!hit || b.k === 2) continue;
    b.k = 1; turned++; if (b.l < 2) { b.l = 2 + Math.floor(hash(b.id * 5 + 3) * 3); b.h = +(b.l * 3.25 + 0.9).toFixed(1); } }
  console.log('buildings turned into shops along main streets', turned); }

// building lookup grid
const BG = 32, bgrid = new Map();
for (const b of buildings) { const bb = b.bb; for (let gx = Math.floor(bb[0] / BG); gx <= Math.floor(bb[2] / BG); gx++) for (let gz = Math.floor(bb[1] / BG); gz <= Math.floor(bb[3] / BG); gz++) { const k = gx * 100003 + gz; let l = bgrid.get(k); if (!l) bgrid.set(k, (l = [])); l.push(b); } }
const inBuilding = (x, z, pad = 0) => { const gx = Math.floor(x / BG), gz = Math.floor(z / BG); for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) { const l = bgrid.get((gx + dx) * 100003 + gz + dz); if (!l) continue; for (const b of l) { if (x < b.bb[0] - pad || x > b.bb[2] + pad || z < b.bb[1] - pad || z > b.bb[3] + pad) continue; if (pip(b.ring, x, z)) return true; if (pad > 0) { const r = b.ring, n = r.length; for (let i = 0; i < n; i += 2) { const j = (i + 2) % n; if (segDist(x, z, r[i], r[i + 1], r[j], r[j + 1]) < pad) return true; } } } } return false; };

// ============================ GROUND, TILE BY TILE ============================
// Each tile's ground is worked out from what lies within GM metres of it and then cut to the tile, so no union ever has to
// hold the whole city. What is road, footpath, grass or water is also drawn into a 1 m raster for the trees further down.
const RW = NX * CELL, RH = NZ * CELL; const raster = new Uint8Array(RW * RH); // bit1 road, bit2 walk, bit4 grass, bit8 water/pitch
function rasterise(paths, bit) {
  // scanline fill, even-odd across all rings (holes handled since rings alternate)
  const rows = new Map();
  for (const p of paths) for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; let y0 = a.Y / S - Z0, y1 = b.Y / S - Z0, x0 = a.X / S - X0, x1 = b.X / S - X0; if (y0 === y1) continue; if (y0 > y1) { [y0, y1] = [y1, y0]; [x0, x1] = [x1, x0]; } for (let y = Math.max(0, Math.ceil(y0 - 0.5)); y <= Math.min(RH - 1, Math.floor(y1 - 0.5)); y++) { const yy = y + 0.5; if (yy < y0 || yy >= y1) continue; const x = x0 + ((yy - y0) / (y1 - y0)) * (x1 - x0); let l = rows.get(y); if (!l) rows.set(y, (l = [])); l.push(x); } }
  for (const [y, xs] of rows) { xs.sort((a, b) => a - b); for (let i = 0; i + 1 < xs.length; i += 2) { const a = Math.max(0, Math.ceil(xs[i] - 0.5)), b = Math.min(RW - 1, Math.floor(xs[i + 1] - 0.5)); for (let x = a; x <= b; x++) raster[y * RW + x] |= bit; } }
}
const rast = (x, z) => { const ix = Math.floor(x - X0), iz = Math.floor(z - Z0); return ix < 0 || iz < 0 || ix >= RW || iz >= RH ? 1 : raster[iz * RW + ix]; };

const roadIdx = new TileIndex(GM), footIdx = new TileIndex(GM), plazaIdx = new TileIndex(GM), grassIdx = new TileIndex(GM), waterIdx = new TileIndex(GM), pitchIdx = new TileIndex(GM), earthIdx = new TileIndex(GM);
// a line is given to a tile if one of its pieces comes within the margin of it
const addLine = (idx, item, pts) => { const seen = new Set(), m = idx.m; for (let i = 0; i + 3 < pts.length; i += 2) { const x0 = Math.min(pts[i], pts[i + 2]) - m, x1 = Math.max(pts[i], pts[i + 2]) + m, z0 = Math.min(pts[i + 1], pts[i + 3]) - m, z1 = Math.max(pts[i + 1], pts[i + 3]) + m;
  for (let tx = Math.max(0, Math.floor((x0 - X0) / TILE)); tx <= Math.min(NTX - 1, Math.floor((x1 - X0) / TILE)); tx++) for (let tz = Math.max(0, Math.floor((z0 - Z0) / TILE)); tz <= Math.min(NTZ - 1, Math.floor((z1 - Z0) / TILE)); tz++) { const k = tx + ',' + tz; if (seen.has(k)) continue; seen.add(k); let l = idx.t.get(k); if (!l) idx.t.set(k, (l = [])); l.push(item); } } };
for (const r of roads) addLine(roadIdx, r, r.pts); for (const f of footLines) addLine(footIdx, f, f.pts); for (const p of plazas) plazaIdx.add(p, boxOf(p));
for (const g of grassRings) grassIdx.add(g, g.bb); for (const g of waterRings) waterIdx.add(g, g.bb); for (const g of pitchRings) pitchIdx.add(g, g.bb); for (const g of earthRings) earthIdx.add(g, g.bb);

const tileCells = new Map(); // 'tx,tz' -> { 'cx,cz': { layer: [{ o: Int32Array, h: [Int32Array] }] } }
const flatC = (p) => { const o = new Int32Array(p.length * 2); for (let i = 0; i < p.length; i++) { o[i * 2] = p[i].X; o[i * 2 + 1] = p[i].Y; } return o; };
function emit(cells, name, paths, cx, cz) {
  const c = new ClipperLib.Clipper(); c.AddPaths(paths, ClipperLib.PolyType.ptSubject, true); c.AddPaths(rectC(X0 + cx * CELL, Z0 + cz * CELL, X0 + (cx + 1) * CELL, Z0 + (cz + 1) * CELL), ClipperLib.PolyType.ptClip, true);
  const tree = new ClipperLib.PolyTree(); c.Execute(ClipperLib.ClipType.ctIntersection, tree, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  const ex = ClipperLib.JS.PolyTreeToExPolygons(tree); if (!ex.length) return;
  const polys = []; for (const e of ex) { if (Math.abs(ClipperLib.Clipper.Area(e.outer)) < 0.2 * S * S) continue; polys.push({ o: flatC(e.outer), h: e.holes.filter((h) => Math.abs(ClipperLib.Clipper.Area(h)) > 0.05 * S * S).map(flatC) }); }
  if (!polys.length) return; const key = cx + ',' + cz; (cells[key] ||= {})[name] = polys;
}
function split(cells, name, paths, cx0, cx1, cz0, cz1) {
  if (!paths.length) return;
  if (cx1 - cx0 === 1 && cz1 - cz0 === 1) return emit(cells, name, paths, cx0, cz0);
  const rectOf = (a, b, c, d) => rectC(X0 + a * CELL, Z0 + c * CELL, X0 + b * CELL, Z0 + d * CELL);
  if (cx1 - cx0 >= cz1 - cz0) { const m = (cx0 + cx1) >> 1; split(cells, name, inter(paths, rectOf(cx0, m, cz0, cz1)), cx0, m, cz0, cz1); split(cells, name, inter(paths, rectOf(m, cx1, cz0, cz1)), m, cx1, cz0, cz1); }
  else { const m = (cz0 + cz1) >> 1; split(cells, name, inter(paths, rectOf(cx0, cx1, cz0, m)), cx0, cx1, cz0, m); split(cells, name, inter(paths, rectOf(cx0, cx1, m, cz1)), cx0, cx1, m, cz1); }
}
const grp = (list, hwOf) => { const m = new Map(); for (const r of list) { const hw = Math.round(hwOf(r) * 4) / 4; if (!(hw > 0)) continue; if (!m.has(hw)) m.set(hw, []); m.get(hw).push(r.pts); } return m; };
const tiles = []; for (let tz = 0; tz < NTZ; tz++) for (let tx = 0; tx < NTX; tx++) { const x0 = X0 + tx * TILE, z0 = Z0 + tz * TILE; if (x0 + TILE <= BOUND.x0 || x0 >= BOUND.x1 || z0 + TILE <= BOUND.z0 || z0 >= BOUND.z1) continue; tiles.push({ tx, tz, x0, z0, key: tx + ',' + tz }); }
console.log('ground for', tiles.length, 'tiles…');
{ let done = 0, tLast = Date.now();
  for (const T of tiles) {
    const tr = rectC(T.x0, T.z0, T.x0 + TILE, T.z0 + TILE), er = rectC(T.x0 - GM, T.z0 - GM, T.x0 + TILE + GM, T.z0 + TILE + GM);
    const rs = roadIdx.get(T.tx, T.tz), fl = footIdx.get(T.tx, T.tz);
    const areaPaths = (idx) => inter(union(polyPaths(idx.get(T.tx, T.tz).map((g) => g.r))), er);
    const carriage = inter(bufferLines(grp(rs, (r) => r.w / 2)), er);
    const settPart = inter(bufferLines(grp(rs.filter((r) => r.sett), (r) => r.w / 2 + 0.05)), carriage);
    const walkBuf = inter(union([...bufferLines(grp(rs.filter((r) => r.sw > 0), (r) => r.w / 2 + r.sw)), ...bufferLines(grp(fl, (r) => r.w / 2)), ...polyPaths(plazaIdx.get(T.tx, T.tz))]), er);
    const walk = diff(walkBuf, carriage);
    const roadish = union([...carriage, ...walkBuf]);
    const water = diff(areaPaths(waterIdx), roadish);
    const pitch = diff(areaPaths(pitchIdx), roadish);
    const grass = diff(areaPaths(grassIdx), union([...roadish, ...water, ...pitch]));
    const apronBuf = inter(bufferLines(grp(rs.filter((r) => r.k <= 3 || r.k === 6 || r.sett), (r) => r.w / 2 + Math.max(r.sw, r.k <= 1 ? 9 : 7))), er);
    const apron = diff(apronBuf, union([...roadish, ...water, ...pitch, ...grass]));
    const earth = diff(areaPaths(earthIdx), union([...roadish, ...water, ...pitch, ...grass, ...apron]));
    const base = diff(tr, union([...carriage, ...walk, ...water, ...pitch, ...grass, ...earth, ...apron]));
    const cells = {}; const inT = (p) => inter(p, tr);
    const L = { road: inT(carriage), sett: inT(settPart), walk: inT(walk), apron: inT(apron), grass: inT(grass), earth: inT(earth), pitch: inT(pitch), water: inT(water), base };
    for (const name of LAYERS) split(cells, name, clean(L[name]), T.tx * TILE_CELLS, (T.tx + 1) * TILE_CELLS, T.tz * TILE_CELLS, (T.tz + 1) * TILE_CELLS);
    rasterise(L.road, 1); rasterise(L.walk, 2); rasterise(L.grass, 4); rasterise([...L.water, ...L.pitch], 8);
    tileCells.set(T.key, cells); done++;
    if (Date.now() - tLast > 15000) { tLast = Date.now(); console.log('  ground', done + '/' + tiles.length, lapse()); }
  }
  console.log('ground done', lapse()); }

// ============================ TREES ============================
const trees = []; const tgrid = new Map();
function addTree(x, z, size, minGap, force) {
  if (!inBound(x, z, -8)) return false;
  const r = rast(x, z); if (r & 1 || r & 8) return false;
  if (!force && inBuilding(x, z, 1.6)) return false; if (force && inBuilding(x, z, 0.2)) return false;
  const gx = Math.floor(x / 6), gz = Math.floor(z / 6);
  for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) { const l = tgrid.get((gx + dx) * 100003 + gz + dz); if (l) for (let i = 0; i < l.length; i += 2) if (Math.hypot(l[i] - x, l[i + 1] - z) < minGap) return false; }
  trees.push(x, z, size, Math.floor(rnd() * 5)); const k = gx * 100003 + gz; let l = tgrid.get(k); if (!l) tgrid.set(k, (l = [])); l.push(x, z); return true;
}

// ============================ PLACES AND STREET THINGS (and the mapped trees) ============================
const LANDMARK = /^(place_of_worship|school|college|university|hospital|library|theatre|cinema|police|post_office|courthouse|townhall|museum|arts_centre|community_centre|fire_station|bus_station|marketplace)$/;
const PLACE_KIND = { suburb: 0, town: 0, quarter: 1, neighbourhood: 1, village: 1, locality: 2, hamlet: 2 };
const places = [], landmarks = [], suburbs = [], things = {}; for (const k of THINGS) things[k] = [];
// A named place: [x, z, trade, name, Kannada name, whole building (1) or a spot (0), details]. trade is the game's own word for what
// is sold there (it picks the room behind the glass and the board) and is '' for a place that is not a shop front (a school, a park);
// details: { id, tag, web, brand, wd, phone, hours, addr, cuisine }, each only when the map has it. One place mapped twice (a spot
// and its building, the same name within 40 m) is kept once, the first to come.
const placeSeen = new Map(), placeIds = new Set();
function addPlace(x, z, trade, nm, whole, info) { if (info && info.id) { if (placeIds.has(info.id)) return false; placeIds.add(info.id); }
  const key = (nm[0] || nm[1]).toLowerCase(); let l = placeSeen.get(key); if (!l) placeSeen.set(key, (l = [])); for (let i = 0; i < l.length; i += 2) if (Math.hypot(l[i] - x, l[i + 1] - z) < 40) return false; l.push(x, z);
  const p = [x, z, trade, nm[0], nm[1], whole ? 1 : 0]; if (info) p.push(info); places.push(p); return true; }
let nMapped = 0;
for (const e of layer('nodes')) {
  const t = e.tags || {}; if (e.type !== 'node') continue; const [x, z] = P(e.lat, e.lon);
  if (t.natural === 'tree') { if (addTree(x, z, 0.75 + rnd() * 0.5, 2.5, true)) nMapped++; }
  if (t.place && t.name && PLACE_KIND[t.place] !== undefined && inBound(x, z, 400)) { const nm = placeName(t); if (nm && nm[0]) suburbs.push({ n: nm[0], kn: nm[1], x: Math.round(x), z: Math.round(z), k: PLACE_KIND[t.place] }); }
  if (!inBound(x, z) || !tileOf(x, z)) continue; const X = Math.round(x * 10) / 10, Z = Math.round(z * 10) / 10;
  if (t.highway === 'traffic_signals') things.signal.push(X, Z); else if (t.highway === 'crossing' || t.crossing) things.crossing.push(X, Z);
  else if (t.highway === 'bus_stop' || t.public_transport === 'platform' && t.bus === 'yes') things.busstop.push(X, Z); else if (t.highway === 'street_lamp') things.lamp.push(X, Z);
  else if (t.barrier === 'bollard') things.bollard.push(X, Z); else if (t.amenity === 'bench') things.bench.push(X, Z); else if (t.amenity === 'waste_basket') things.bin.push(X, Z);
  if ((LANDMARK.test(t.amenity || '') || t.tourism === 'museum' || t.tourism === 'attraction' || t.historic) && t.name) landmarks.push({ n: t.name.trim().slice(0, 80), x: X, z: Z });
  const tr = TRADE(t), pt = t.name ? placeTag(t) : ''; if (tr || pt) { const nm = placeName(t); if (nm) addPlace(X, Z, tr || '', nm, 0, placeInfo(t, 'n', e.id, pt)); else if (tr) places.push([X, Z, tr]); }
  if (t.shop === 'mall' && t.name) landmarks.push({ n: t.name.trim().slice(0, 80), x: X, z: Z });
}
// named shops, offices and other places mapped as whole buildings; then the named grounds
{ let nb = 0, na = 0;
  for (const b of buildings) { if (!b.n || !b.nm) continue; const tr = b.tr || (b.k === 1 ? 'office' : b.k === 7 ? 'hotel' : null); if (!tr && !b.pt) continue; if (addPlace(Math.round((b.px ?? b.cx) * 10) / 10, Math.round((b.pz ?? b.cz) * 10) / 10, tr || '', b.nm, 1, b.info)) nb++; }
  for (const [x, z, t, ty, id] of areaPlaces) { if (!inBound(x, z) || !tileOf(x, z)) continue; const nm = placeName(t); if (nm && addPlace(Math.round(x * 10) / 10, Math.round(z * 10) / 10, '', nm, 0, placeInfo(t, ty, id, placeTag(t)))) na++; }
  const np = places.filter((p) => p.length > 3); console.log('named places', np.length, 'of which whole buildings', nb, 'grounds', na, '; with a website', np.filter((p) => p[6] && p[6].web).length, 'a brand', np.filter((p) => p[6] && p[6].brand).length, 'a phone', np.filter((p) => p[6] && p[6].phone).length, 'opening hours', np.filter((p) => p[6] && p[6].hours).length, 'an address', np.filter((p) => p[6] && p[6].addr).length); }
for (const b of buildings) if (b.n && (b.k === 4 || b.k === 5 || b.k === 8 || b.k === 10 || b.area > 1800 || b.pt === 'shop=mall')) landmarks.push({ n: b.n.slice(0, 80), x: Math.round(b.cx), z: Math.round(b.cz) });
// Places added by hand, part two: each is a landmark, so the ride says "Near ..." and the big map shows and names it.
// (One with a building already became a named place of that whole building in the block above; one without hangs no board anywhere.)
const extra = [];
for (const e of extraPlaces) { const X = Math.round(e.x * 10) / 10, Z = Math.round(e.z * 10) / 10; if (e.b || e.landmark) { landmarks.unshift({ n: e.name, x: X, z: Z }); extra.push({ n: e.name, x: X, z: Z, kind: e.kind, building: e.b ? 1 : 0 }); } }
console.log('hand-added places', extra.length, extra.map((e) => e.n + (e.building ? ' (building)' : ' (landmark only)')).join(', '));
// one name, one dot: a suburb written twice on the map (a node for the suburb and one for its neighbourhood) is kept once
{ const seen = new Map(), out = []; suburbs.sort((a, b) => a.k - b.k); for (const s of suburbs) { const key = s.n.toLowerCase(); const o = seen.get(key); if (o && Math.hypot(o.x - s.x, o.z - s.z) < 1500) continue; seen.set(key, s); out.push(s); } suburbs.length = 0; suburbs.push(...out); }
console.log('places', places.length, 'landmarks', landmarks.length, 'suburb and neighbourhood names', suburbs.length, Object.entries(things).map(([k, v]) => k + ':' + v.length / 2).join(' '), lapse());

// the rest of the trees: rows, avenues, parks, compounds
for (const row of treeRows) for (let i = 0; i + 3 < row.length; i += 2) { const ax = row[i], az = row[i + 1], bx = row[i + 2], bz = row[i + 3], L = Math.hypot(bx - ax, bz - az); for (let d = 0; d < L; d += 9) addTree(ax + ((bx - ax) * d) / L, az + ((bz - az) * d) / L, 0.8 + rnd() * 0.4, 5, true); }
const afterMapped = trees.length / 4;
// avenue trees along streets, in the footpath strip
for (const r of roads) {
  if (r.k > 3 || !(r.sw > 0)) continue; const prob = r.k === 0 ? 0.62 : r.k === 1 ? 0.6 : 0.5; let carry = rnd() * 12; const p = r.pts;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3], L = Math.hypot(bx - ax, bz - az); if (L < 0.5) continue; const ux = (bx - ax) / L, uz = (bz - az) / L;
    let d = carry; for (; d < L; d += 13 + rnd() * 9) for (const side of [-1, 1]) { if (rnd() > prob) continue; const off = r.w / 2 + Math.min(1.1, r.sw * 0.45); addTree(ax + ux * d - uz * off * side, az + uz * d + ux * off * side, (r.k <= 1 ? 0.95 : 0.8) + rnd() * 0.45, 7.5, false); }
    carry = d - L;
  }
}
const afterAvenue = trees.length / 4;
// parks and woods
for (const g of grassRings) {
  const a = Math.abs(ringArea(g.r)); if (a < 40) continue; const per = g.dense === 2 ? 110 : g.dense === 1 ? 300 : 650; const n = Math.round(a / per);
  const [x0, z0, x1, z1] = g.bb;
  for (let i = 0, tries = 0; i < n && tries < n * 6; tries++) { const x = x0 + rnd() * (x1 - x0), z = z0 + rnd() * (z1 - z0); if (!pip(g.r, x, z) || g.holes.some((h) => pip(h, x, z))) continue; if (!(rast(x, z) & 4)) { continue; } if (addTree(x, z, 0.8 + rnd() * 0.7, g.dense === 2 ? 5 : 7, false)) i++; }
}
const afterPark = trees.length / 4;
// compound trees: Bengaluru is leafy between its buildings too
{ const n = Math.round(((BOUND.x1 - BOUND.x0) * (BOUND.z1 - BOUND.z0)) / 950); for (let i = 0; i < n; i++) { const x = BOUND.x0 + rnd() * (BOUND.x1 - BOUND.x0), z = BOUND.z0 + rnd() * (BOUND.z1 - BOUND.z0); const r = rast(x, z); if (r & 15) continue; addTree(x, z, 0.65 + rnd() * 0.6, 8, false); } }
const nTrees = trees.length / 4;
console.log('trees: mapped', nMapped, 'rows', afterMapped - nMapped, 'avenue', afterAvenue - afterMapped, 'park', afterPark - afterAvenue, 'compound', nTrees - afterPark, 'total', nTrees, lapse());

// ============================ METRO ============================
const metro = { lines: [], stations: [] };
for (const e of layer('rail')) {
  const t = e.tags || {};
  if (e.type === 'way' && e.geometry && t.railway === 'subway' && num(t.layer) > 0 && t.tunnel !== 'yes') { const p = flatPts(e.geometry); if (!anyIn(p, 300)) continue; metro.lines.push(Array.from(p, (v) => +v.toFixed(2))); }
  if (e.type === 'node' && t.railway === 'station' && num(t.layer) > 0) { const [x, z] = P(e.lat, e.lon); if (inBound(x, z, 300)) metro.stations.push({ n: t.name, kn: t['name:kn'] || '', x: +x.toFixed(1), z: +z.toFixed(1) }); }
}
console.log('metro lines', metro.lines.length, 'elevated stations', metro.stations.length);

// ============================ TILES ============================
const per = new Map(); const slot = (key) => { let s = per.get(key); if (!s) per.set(key, (s = { buildings: [], trees: [], places: [], landmarks: [], things: Object.fromEntries(THINGS.map((k) => [k, []])) })); return s; };
for (const b of buildings) slot(tileOf(b.cx, b.cz)).buildings.push(b);
for (let i = 0; i < trees.length; i += 4) { const k = tileOf(trees[i], trees[i + 1]); if (k) slot(k).trees.push(i); }
for (const p of places) slot(tileOf(p[0], p[1])).places.push(p);
for (const l of landmarks) { const k = tileOf(l.x, l.z); if (k) slot(k).landmarks.push(l); }
for (const kind of THINGS) { const a = things[kind]; for (let i = 0; i < a.length; i += 2) slot(tileOf(a[i], a[i + 1])).things[kind].push(a[i], a[i + 1]); }
const RM = 64; // a tile also carries the roads that come within this of it, so that what is built at its edge finds the same streets whichever tiles are there
const roadTiles = new TileIndex(RM), wallTiles = new TileIndex(2); for (const r of roads) addLine(roadTiles, r, r.pts); for (const w of walls) addLine(wallTiles, w, w.pts);

const flat = (p) => { const o = new Array(p.length); for (let i = 0; i < p.length; i++) o[i] = cm(p[i]); return o; };
const same = (a, b, where) => { // value for value; a typed array and a plain one with the same numbers are the same
  if (a === b) return; const la = Array.isArray(a) || ArrayBuffer.isView(a), lb = Array.isArray(b) || ArrayBuffer.isView(b);
  if (la || lb) { if (!la || !lb || a.length !== b.length) throw new Error('round trip: ' + where + ' differs in length'); for (let i = 0; i < a.length; i++) same(a[i], b[i], where + '[' + i + ']'); return; }
  if (a && b && typeof a === 'object' && typeof b === 'object') { const ka = Object.keys(a), kb = Object.keys(b); if (ka.length !== kb.length) throw new Error('round trip: ' + where + ' has other fields: ' + ka + ' / ' + kb); for (const k of ka) same(a[k], b[k], where + '.' + k); return; }
  throw new Error('round trip: ' + where + ' is ' + JSON.stringify(a) + ' but came back as ' + JSON.stringify(b)); };
const plain = (k, v) => (ArrayBuffer.isView(v) ? Array.from(v) : v);

const TDIR = path.join(OUT, 'tiles'); fs.rmSync(TDIR, { recursive: true, force: true }); fs.mkdirSync(TDIR, { recursive: true });
const tileList = {}; const sum = { json: 0, jsonGz: 0, bin: 0, gz: 0, roads: 0, buildings: 0, trees: 0, places: 0, decodeMs: 0 }; const perTile = [];
for (const T of tiles) {
  const s = slot(T.key), cells = tileCells.get(T.key) || {};
  const tile = {
    tx: T.tx, tz: T.tz, ox: T.x0 * 100, oz: T.z0 * 100, cell: CELL * 100, cx0: T.tx * TILE_CELLS, cz0: T.tz * TILE_CELLS, cells,
    roads: roadTiles.get(T.tx, T.tz).map((r) => ({ id: r.id, k: r.k, n: r.n, kn: r.kn, w: r.w, ow: r.ow, sw: r.sw, st: r.sett, ln: r.lanes, j: r.j, p: flat(r.pts) })),
    buildings: s.buildings.map((b) => { const o = { k: b.k, h: b.h, l: b.l, p: flat(b.ring) }; if (b.m) o.m = b.m; if (b.n) o.n = b.n; if (b.c) o.c = b.c; if (b.mt) o.mt = b.mt; if (b.rc) o.rc = b.rc; if (b.rs) o.rs = b.rs; if (b.holes.length) o.q = b.holes.map(flat); return o; }),
    trees: (() => { const l = s.trees.map((i) => [cm(trees[i]), cm(trees[i + 1]), Math.round(trees[i + 2] * 100), trees[i + 3]]); l.sort((a, b) => (Math.floor(a[1] / 3200) - Math.floor(b[1] / 3200)) || (a[0] - b[0])); return l.flat(); })(), // in rows 32 m deep, west to east: neighbours in the file are neighbours on the ground
    walls: wallTiles.get(T.tx, T.tz).map((w) => ({ k: w.k, p: flat(w.pts) })),
    places: s.places, landmarks: s.landmarks, things: s.things,
  };
  const bin = encodeTile(tile), gz = zlib.gzipSync(bin, { level: 9 });
  // read it back the way the browser will, and compare everything
  const t1 = performance.now(); const back = keyCells(decodeTile(zlib.gunzipSync(gz)), tile.cx0, tile.cz0); sum.decodeMs += performance.now() - t1; same(tile, back, 'tile ' + T.key);
  fs.writeFileSync(path.join(TDIR, T.tx + '_' + T.tz + '.tile'), gz);
  const json = JSON.stringify({ cells: tile.cells, roads: tile.roads, buildings: tile.buildings, trees: tile.trees, walls: tile.walls, places: tile.places, landmarks: tile.landmarks, things: tile.things }, plain);
  sum.json += json.length; sum.jsonGz += zlib.gzipSync(json, { level: 9 }).length; sum.bin += bin.length; sum.gz += gz.length; sum.roads += tile.roads.length; sum.buildings += tile.buildings.length; sum.trees += tile.trees.length / 4; sum.places += tile.places.length;
  tileList[T.key] = gz.length; perTile.push([T.key, gz.length, tile.buildings.length, tile.roads.length, tile.trees.length / 4]);
  tileCells.delete(T.key);
}
console.log('tiles', tiles.length, 'all read back and equal;', lapse());
const MB = (v) => (v / 1048576).toFixed(2) + ' MB';
console.log('  the same data as JSON text', MB(sum.json), '(gzipped ' + MB(sum.jsonGz) + ')');
console.log('  binary', MB(sum.bin), '(gzipped, as written ' + MB(sum.gz) + ')  average tile on the wire', (sum.gz / tiles.length / 1024).toFixed(0) + ' KB, largest', (Math.max(...perTile.map((p) => p[1])) / 1024).toFixed(0) + ' KB');
console.log('  decode (gunzip + read) in Node', (sum.decodeMs / tiles.length).toFixed(1) + ' ms a tile');
console.log('  buildings per tile: most', Math.max(...perTile.map((p) => p[2])), 'fewest', Math.min(...perTile.map((p) => p[2])), ' tiles with under 300 buildings:', perTile.filter((p) => p[2] < 300).map((p) => p[0] + '(' + p[2] + ')').join(' '));

// ============================ OVERVIEW FOR THE BIG MAP ============================
// Douglas-Peucker: points nearer than tol metres to the line through their neighbours are left out
function simplify(p, tol) { const n = p.length / 2; if (n <= 2) return Array.from(p); const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1; const st = [[0, n - 1]];
  while (st.length) { const [a, b] = st.pop(); let md = 0, mi = -1; for (let i = a + 1; i < b; i++) { const d = segDist(p[i * 2], p[i * 2 + 1], p[a * 2], p[a * 2 + 1], p[b * 2], p[b * 2 + 1]); if (d > md) { md = d; mi = i; } } if (md > tol) { keep[mi] = 1; st.push([a, mi], [mi, b]); } }
  const o = []; for (let i = 0; i < n; i++) if (keep[i]) o.push(p[i * 2], p[i * 2 + 1]); return o; }
const dm = (p) => p.map((v) => Math.round(v * 10));
const ovRoads = roads.filter((r) => r.k <= 4 || r.k === 6).map((r) => ({ k: r.k, ow: r.ow, n: r.n, kn: r.kn, w: r.w, p: dm(simplify(r.pts, r.k <= 1 ? 1.5 : 2.5)) })).sort((a, b) => a.k - b.k);
const ovAreas = []; for (const [kind, list, minA] of [['earth', earthRings, 4000], ['grass', grassRings, 600], ['pitch', pitchRings, 1500], ['water', waterRings, 300]]) {
  const u = ClipperLib.Clipper.CleanPolygons(union(polyPaths(list.map((g) => g.r))), 250); const c = new ClipperLib.Clipper(); c.AddPaths(u.filter((p) => p.length >= 3), ClipperLib.PolyType.ptSubject, true); const tree = new ClipperLib.PolyTree(); c.Execute(ClipperLib.ClipType.ctUnion, tree, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  for (const e of ClipperLib.JS.PolyTreeToExPolygons(tree)) { if (Math.abs(ClipperLib.Clipper.Area(e.outer)) < minA * S * S) continue; const ring = (q) => { const o = []; for (const v of q) o.push(Math.round(v.X / 10), Math.round(v.Y / 10)); return o; }; ovAreas.push({ kind, rings: [ring(e.outer), ...e.holes.filter((h) => Math.abs(ClipperLib.Clipper.Area(h)) > 400 * S * S).map(ring)] }); } }
{ const bin = encodeOverview({ roads: ovRoads, areas: ovAreas }), gz = zlib.gzipSync(bin, { level: 9 }); const back = decodeOverview(zlib.gunzipSync(gz)); if (back.roads.length !== ovRoads.length || back.areas.length !== ovAreas.length) throw new Error('overview did not read back');
  fs.writeFileSync(path.join(OUT, 'overview.tile'), gz); console.log('overview.tile', ovRoads.length, 'roads', ovAreas.length, 'parks, lakes and grounds', MB(bin.length), 'gzipped', MB(gz.length)); }

// ============================ INDEX ============================
const index = {
  meta: { name: 'Bengaluru', lat0: LAT0, lon0: LON0, cell: CELL, tile: TILE_CELLS, nx: NX, nz: NZ, x0: X0, z0: Z0, ntx: NTX, ntz: NTZ, bound: BOUND, source: 'OpenStreetMap contributors, ODbL 1.0', built: new Date().toISOString().slice(0, 10),
    count: { roads: roads.length, namedRoads: roads.filter((r) => r.n).length, streetNames: new Set(roads.filter((r) => r.n).map((r) => r.n)).size, buildings: buildings.length, trees: nTrees, places: places.length, namedPlaces: places.filter((p) => p[3] || p[4]).length, placesWithWebsite: places.filter((p) => p[6] && p[6].web).length, placesWithBrand: places.filter((p) => p[6] && p[6].brand).length, landmarks: landmarks.length } },
  tiles: tileList, suburbs, named, metro, extra,
};
index.meta.fv = FLY_STAMP; index.meta.v = Date.now().toString(36); /* a stamp for this build: the game asks for tiles as name?v=stamp, so a browser may keep them for good and still gets the new ones after a rebuild */
const ij = JSON.stringify(index); fs.writeFileSync(path.join(OUT, 'index.json'), ij);
console.log('index.json', (ij.length / 1024).toFixed(0) + ' KB (gzipped ' + (zlib.gzipSync(ij).length / 1024).toFixed(0) + ' KB)', JSON.stringify(index.meta.count));
console.log('done in', lapse());
