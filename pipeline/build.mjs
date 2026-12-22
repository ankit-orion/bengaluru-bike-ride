// Turns the raw OpenStreetMap downloads in data/raw into public/data/city.json:
// ground polygons cut into 256 m cells, buildings with heights, roads, trees, places, metro.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ClipperLib from 'clipper-lib';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SMALL = process.env.SMALL === '1'; // SMALL=1 rebuilds the first, 3.8 x 3.3 km version from data/raw
const RAW = path.join(ROOT, SMALL ? 'data/raw' : 'data/raw_wide');
const OUT = path.join(ROOT, 'public/data');
const load = (n) => JSON.parse(fs.readFileSync(path.join(RAW, n + '.json'), 'utf8')).elements;

// ---------- projection: metres east (x) and south (z) of the MG Road / Brigade Road area ----------
const LAT0 = 12.9748, LON0 = 77.6065;
const MX = 111320 * Math.cos((LAT0 * Math.PI) / 180), MZ = 110574;
const P = (lat, lon) => [(lon - LON0) * MX, -(lat - LAT0) * MZ];
const CELL = 256, NX = SMALL ? 15 : 20, NZ = SMALL ? 13 : 19; // world = 5120 x 4864 m (small: 3840 x 3328 m)
const X0 = -(NX * CELL) / 2, Z0 = -(NZ * CELL) / 2;
const BOUND = SMALL ? { x0: -1890, x1: 1785, z0: -1565, z1: 1630 } : { x0: -2535, x1: 2535, z0: -2385, z1: 2230 }; // area the data really covers
const S = 100; // clipper works in centimetres

// ---------- small helpers ----------
let seedState = 1;
const hash = (n) => { let t = (n ^ 0x9e3779b9) >>> 0; t = Math.imul(t ^ (t >>> 16), 0x85ebca6b); t = Math.imul(t ^ (t >>> 13), 0xc2b2ae35); return ((t ^ (t >>> 16)) >>> 0) / 4294967296; };
const rnd = () => hash(seedState++);
const num = (v) => { if (v == null) return NaN; const m = String(v).replace(',', '.').match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : NaN; };
const cm = (v) => Math.round(v * 100);
const ringArea = (r) => { let a = 0; for (let i = 0, n = r.length; i < n; i++) { const p = r[i], q = r[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
const geomPts = (g) => g.map((p) => P(p.lat, p.lon));
const closeRing = (pts) => { const a = pts[0], b = pts[pts.length - 1]; if (a && b && Math.abs(a[0] - b[0]) < 0.01 && Math.abs(a[1] - b[1]) < 0.01) return pts.slice(0, -1); return null; };
const inBound = (x, z, m = 0) => x > BOUND.x0 - m && x < BOUND.x1 + m && z > BOUND.z0 - m && z < BOUND.z1 + m;

function ringsOfRelation(e) {
  // stitch member ways into closed rings, per role
  const out = { outer: [], inner: [] };
  for (const role of ['outer', 'inner']) {
    const parts = (e.members || []).filter((m) => m.type === 'way' && m.geometry && (m.role === role || (role === 'outer' && !m.role))).map((m) => geomPts(m.geometry));
    const open = [];
    for (const p of parts) { const c = closeRing(p); if (c) out[role].push(c); else open.push(p); }
    while (open.length) {
      let cur = open.pop(); let grew = true;
      while (grew) {
        grew = false; const c = closeRing(cur); if (c) { out[role].push(c); cur = null; break; }
        const end = cur[cur.length - 1];
        for (let i = 0; i < open.length; i++) {
          const o = open[i]; const near = (q) => Math.abs(q[0] - end[0]) < 0.05 && Math.abs(q[1] - end[1]) < 0.05;
          if (near(o[0])) { cur = cur.concat(o.slice(1)); open.splice(i, 1); grew = true; break; }
          if (near(o[o.length - 1])) { cur = cur.concat(o.slice(0, -1).reverse()); open.splice(i, 1); grew = true; break; }
        }
      }
      if (cur) { const c = closeRing(cur); if (c) out[role].push(c); }
    }
  }
  return out;
}

// ---------- clipper helpers ----------
const toC = (pts) => pts.map((p) => ({ X: Math.round(p[0] * S), Y: Math.round(p[1] * S) }));
function union(paths) {
  if (!paths.length) return [];
  const c = new ClipperLib.Clipper(); c.AddPaths(paths, ClipperLib.PolyType.ptSubject, true);
  const sol = new ClipperLib.Paths(); c.Execute(ClipperLib.ClipType.ctUnion, sol, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero); return sol;
}
function boolOp(type, a, b) {
  const c = new ClipperLib.Clipper(); c.AddPaths(a, ClipperLib.PolyType.ptSubject, true); if (b.length) c.AddPaths(b, ClipperLib.PolyType.ptClip, true);
  const sol = new ClipperLib.Paths(); c.Execute(type, sol, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero); return sol;
}
const diff = (a, b) => boolOp(ClipperLib.ClipType.ctDifference, a, b);
const inter = (a, b) => boolOp(ClipperLib.ClipType.ctIntersection, a, b);
function bufferLines(groups) {
  // groups: Map(halfWidth -> [pts...]); returns union of all buffers
  const all = [];
  for (const [hw, lines] of groups) {
    const co = new ClipperLib.ClipperOffset(2, 12);
    for (const l of lines) if (l.length >= 2) co.AddPath(toC(l), ClipperLib.JoinType.jtRound, ClipperLib.EndType.etOpenRound);
    const sol = new ClipperLib.Paths(); co.Execute(sol, hw * S); for (const p of sol) all.push(p);
  }
  return union(all);
}
const polyPaths = (rings) => rings.map((r) => { const c = toC(r); if (!ClipperLib.Clipper.Orientation(c)) c.reverse(); return c; });
const clean = (paths) => ClipperLib.Clipper.CleanPolygons(paths, 3).filter((p) => p.length >= 3 && Math.abs(ClipperLib.Clipper.Area(p)) > 0.3 * S * S);

// ============================ ROADS ============================
const VEH = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service', 'primary_link', 'secondary_link', 'tertiary_link', 'trunk_link', 'pedestrian', 'road']);
const FOOT = new Set(['footway', 'path', 'cycleway', 'steps', 'track']);
const DEFW = { motorway: 11, trunk: 11, primary: 10.5, secondary: 9, tertiary: 8, unclassified: 6, residential: 6, living_street: 5, service: 3.8, primary_link: 5.5, secondary_link: 5.5, tertiary_link: 5, trunk_link: 5.5, pedestrian: 6.5, road: 6, footway: 2.2, path: 1.6, cycleway: 2.4, steps: 2.2, track: 2.5 };
const ONEW = { primary: 8.2, secondary: 7.4, tertiary: 6.6, trunk: 8.5 };
const SIDE = { motorway: 0, trunk: 3, primary: 3.2, secondary: 2.8, tertiary: 2.4, unclassified: 1.6, residential: 1.6, road: 1.6, primary_link: 2, secondary_link: 2, tertiary_link: 1.6, trunk_link: 2 };
const KIND = { primary: 0, trunk: 0, motorway: 0, secondary: 1, tertiary: 2, unclassified: 3, residential: 3, road: 3, living_street: 4, service: 5, primary_link: 1, secondary_link: 2, tertiary_link: 2, trunk_link: 1, pedestrian: 6 };

const roads = [], footLines = [], plazas = [];
const nodeUse = new Map(); const nkey = (p) => cm(p[0]) + ',' + cm(p[1]);
for (const e of load('highways')) {
  const t = e.tags || {}, k = t.highway; if (!e.geometry || e.geometry.length < 2) continue;
  if (t.tunnel === 'yes' || num(t.layer) < 0 || t.indoor === 'yes' || t.access === 'no' && k === 'service') continue;
  const pts = geomPts(e.geometry);
  if (!pts.some((p) => inBound(p[0], p[1], 60))) continue;
  if (t.area === 'yes') { const c = closeRing(pts); if (c) plazas.push(c); continue; }
  if (VEH.has(k)) {
    const oneway = t.oneway === 'yes' || t.junction === 'roundabout';
    let w = num(t.width); const lanes = num(t.lanes);
    if (!(w > 1.5)) w = lanes > 0 ? lanes * 3.25 + 0.8 : oneway && ONEW[k] ? ONEW[k] : DEFW[k];
    if (k === 'service') w = Math.min(w, t.service === 'driveway' ? 3.2 : t.service === 'parking_aisle' ? 4.6 : 4.2);
    w = Math.max(2.6, Math.min(w, 22));
    const surf = t.surface || '';
    const sett = k === 'pedestrian' || /sett|cobble|paving_stones|stone|bricks?$/.test(surf);
    const r = { id: e.id, k: KIND[k], n: t.name || '', kn: t['name:kn'] || '', w: +w.toFixed(2), ow: oneway ? 1 : 0, sw: SIDE[k] || 0, sett: sett ? 1 : 0, lanes: lanes > 0 ? lanes : 0, pts };
    roads.push(r);
    pts.forEach((p, i) => { const key = nkey(p); nodeUse.set(key, (nodeUse.get(key) || 0) + (i === 0 || i === pts.length - 1 ? 1 : 2)); });
  } else if (FOOT.has(k)) {
    let w = num(t.width); if (!(w > 0.8)) w = DEFW[k]; footLines.push({ w: Math.min(w, 5), pts, steps: k === 'steps' });
  }
}
// junction marks per road: [pointIndex, clearRadius]
const widthAt = new Map();
for (const r of roads) for (const p of r.pts) { const key = nkey(p); if ((nodeUse.get(key) || 0) >= 3) widthAt.set(key, Math.max(widthAt.get(key) || 0, r.k <= 4 ? r.w : 0)); }
for (const r of roads) { r.j = []; r.pts.forEach((p, i) => { const key = nkey(p); if (widthAt.has(key) && widthAt.get(key) > 0) r.j.push(i, +(widthAt.get(key) / 2 + 2.5).toFixed(1)); }); }
console.log('roads', roads.length, 'footways', footLines.length, 'plazas', plazas.length);

// ============================ AREAS ============================
const grassRings = [], waterRings = [], earthRings = [], pitchRings = [], named = [], treeRows = [], walls = [];
const areaStats = {};
for (const e of load('areas')) {
  const t = e.tags || {};
  const cls = t.natural === 'water' || t.leisure === 'swimming_pool' || t.waterway === 'riverbank' ? 'water'
    : /^(park|garden|golf_course|playground|dog_park|nature_reserve)$/.test(t.leisure || '') || /^(grass|meadow|forest|village_green|recreation_ground|cemetery|greenfield|flowerbed|orchard|plant_nursery)$/.test(t.landuse || '') || /^(wood|scrub|grassland|heath)$/.test(t.natural || '') ? 'grass'
    : t.leisure === 'pitch' || t.leisure === 'track' ? 'pitch'
    : t.landuse === 'military' || t.landuse === 'brownfield' || t.natural === 'sand' || t.natural === 'bare_rock' ? 'earth' : null;
  const key = (t.leisure && 'leisure=' + t.leisure) || (t.landuse && 'landuse=' + t.landuse) || (t.natural && 'natural=' + t.natural) || (t.barrier && 'barrier=' + t.barrier) || (t.man_made && 'man_made=' + t.man_made) || 'other';
  areaStats[key] = (areaStats[key] || 0) + 1;
  if (e.type === 'way' && e.geometry) {
    const pts = geomPts(e.geometry);
    if (t.natural === 'tree_row') { treeRows.push(pts); continue; }
    if (t.barrier === 'wall' || t.barrier === 'fence' || t.barrier === 'retaining_wall' || t.barrier === 'hedge') { if (pts.some((p) => inBound(p[0], p[1]))) walls.push({ k: t.barrier === 'fence' ? 1 : t.barrier === 'hedge' ? 2 : 0, pts }); if (!cls) continue; }
  }
  if (!cls) continue;
  let rings = [], holes = [];
  if (e.type === 'way' && e.geometry) { const c = closeRing(geomPts(e.geometry)); if (c) rings = [c]; }
  else if (e.type === 'relation') { const r = ringsOfRelation(e); rings = r.outer; holes = r.inner; }
  if (!rings.length) continue;
  const dense = t.natural === 'wood' || t.landuse === 'forest' ? 2 : t.leisure === 'park' || t.leisure === 'garden' || t.landuse === 'cemetery' ? 1 : 0;
  const target = cls === 'water' ? waterRings : cls === 'grass' ? grassRings : cls === 'pitch' ? pitchRings : earthRings;
  for (const r of rings) target.push({ r, holes, dense });
  if (t.name && rings[0]) { let sx = 0, sz = 0; for (const p of rings[0]) { sx += p[0]; sz += p[1]; } const a = Math.abs(rings.reduce((s, r) => s + ringArea(r), 0)); if (a > 1500) named.push({ n: t.name, kn: t['name:kn'] || '', x: Math.round(sx / rings[0].length), z: Math.round(sz / rings[0].length), r: Math.round(Math.sqrt(a / Math.PI)), t: cls }); }
}
console.log('areas', Object.entries(areaStats).sort((a, b) => b[1] - a[1]).slice(0, 22).map((e) => e.join(':')).join('  '));
console.log('named areas', named.map((n) => n.n + '(' + n.r + ')').join(', '));

// ============================ BUILDINGS ============================
const BK = (t) => {
  const b = t.building || '', a = t.amenity || '';
  if (b === 'roof' || b === 'carport' || b === 'shed' && false) return 6;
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
const buildings = [];
let bWithH = 0;
for (const e of load('buildings')) {
  const t = e.tags || {};
  if (num(t.layer) < 0 || t.location === 'underground') continue;
  let outer = [], inner = [];
  if (e.type === 'way' && e.geometry) { const c = closeRing(geomPts(e.geometry)); if (c) outer = [c]; }
  else if (e.type === 'relation') { const r = ringsOfRelation(e); outer = r.outer; inner = r.inner; }
  const isPart = !t.building && t['building:part'];
  if (isPart && !(num(t.height) > 0 || num(t['building:levels']) > 0)) continue;
  for (let oi = 0; oi < outer.length; oi++) {
    let ring = outer[oi]; const area = Math.abs(ringArea(ring)); if (area < 7 || ring.length < 3) continue;
    let cx = 0, cz = 0; for (const p of ring) { cx += p[0]; cz += p[1]; } cx /= ring.length; cz /= ring.length;
    if (!inBound(cx, cz, 30)) continue;
    if (ringArea(ring) < 0) ring = ring.slice().reverse();          // counter-clockwise in x,z
    const k = BK(t); const hsh = hash(e.id + oi * 7919); const hs2 = hash(e.id * 3 + 17);
    let levels = num(t['building:levels']); let h = num(t.height);
    if (h > 0 || levels > 0) bWithH++;
    if (!(levels > 0) && !(h > 0)) {
      // guess, steadily per building: this is a 2-6 storey district with a few towers
      if (k === 6) levels = 1; else if (k === 3) levels = 1 + Math.floor(hsh * 2.2);
      else if (k === 5) levels = 3; else if (k === 10) levels = 7; else if (k === 9) levels = 1 + Math.floor(hsh * 1.6);
      else if (k === 4) levels = 2 + Math.floor(hsh * 2);
      else if (k === 1 || k === 7) levels = area < 120 ? 2 + Math.floor(hsh * 2) : area < 500 ? 3 + Math.floor(hsh * 3) : 3 + Math.floor(hsh * 5);
      else if (k === 2) levels = 3 + Math.floor(hsh * 3);
      else levels = area < 45 ? 1 : area < 110 ? 1 + Math.floor(hsh * 2.4) : area < 400 ? 2 + Math.floor(hsh * 3) : 2 + Math.floor(hsh * 4);
    }
    if (!(h > 0)) h = k === 6 ? 4.2 : levels * 3.25 + (k === 1 || k === 7 ? 0.9 : 0.4) + hs2 * 0.5;
    if (!(levels > 0)) levels = Math.max(1, Math.round(h / 3.3));
    let m = num(t.min_height); if (!(m > 0)) m = num(t['building:min_level']) > 0 ? num(t['building:min_level']) * 3.25 : 0;
    const holes = inner.filter((hr) => { const p = hr[0]; return pip(ring, p[0], p[1]); });
    buildings.push({ id: e.id, k, h: +h.toFixed(1), m: +m.toFixed(1), l: Math.round(levels), n: t.name || '', c: t['building:colour'] || '', mt: t['building:material'] || '', rc: t['roof:colour'] || '', rs: t['roof:shape'] || '', ring, holes, cx, cz, area });
  }
}
function pip(ring, x, z) { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i], b = ring[j]; if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
console.log('buildings', buildings.length, 'with recorded height or levels', bWithH);
// Buildings that line the main shopping streets are shops at street level, whatever the map tag says (most are untagged).
{ const HIGH = /brigade|church street|mahatma gandhi|commercial street|residency|st\.? ?mark|museum road|lavelle|kamaraj|dispensary|dickenson|infantry|rest house|magrath|cubbon road|richmond|wood street|castle street/i;
  const main = roads.filter((r) => r.k <= 2 || HIGH.test(r.name || ''));
  const RG = 64, rg = new Map(); for (const r of main) for (let i = 0; i + 1 < r.pts.length; i++) { const a = r.pts[i], b = r.pts[i + 1]; for (let gx = Math.floor((Math.min(a[0], b[0]) - 30) / RG); gx <= Math.floor((Math.max(a[0], b[0]) + 30) / RG); gx++) for (let gz = Math.floor((Math.min(a[1], b[1]) - 30) / RG); gz <= Math.floor((Math.max(a[1], b[1]) + 30) / RG); gz++) { const key = gx + ',' + gz; if (!rg.has(key)) rg.set(key, []); rg.get(key).push([a, b, r]); } }
  const sd = (px, pz, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1]; const l2 = dx * dx + dz * dz; let t = l2 ? ((px - a[0]) * dx + (pz - a[1]) * dz) / l2 : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(px - a[0] - t * dx, pz - a[1] - t * dz); };
  let turned = 0;
  for (const b of buildings) { if (b.k !== 0 && b.k !== 3 && b.k !== 2) continue; if (b.area < 30) continue; let hit = false;
    for (const p of b.ring) { const l = rg.get(Math.floor(p[0] / RG) + ',' + Math.floor(p[1] / RG)); if (!l) continue; for (const [a, c, r] of l) { if (sd(p[0], p[1], a, c) < r.w / 2 + (r.sw || 0) + 9) { hit = true; break; } } if (hit) break; }
    if (!hit) continue; if (b.k === 2) { b.shop = 1; continue; }
    b.k = 1; turned++; if (b.l < 2) { b.l = 2 + Math.floor(hash(b.id * 5 + 3) * 3); b.h = +(b.l * 3.25 + 0.9).toFixed(1); } }
  console.log('buildings turned into shops along main streets', turned); }

// building lookup grid
const BG = 32, bgrid = new Map();
const bkey = (x, z) => Math.floor(x / BG) + ',' + Math.floor(z / BG);
for (const b of buildings) { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const p of b.ring) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); } b.bb = [x0, z0, x1, z1]; for (let gx = Math.floor(x0 / BG); gx <= Math.floor(x1 / BG); gx++) for (let gz = Math.floor(z0 / BG); gz <= Math.floor(z1 / BG); gz++) { const k = gx + ',' + gz; if (!bgrid.has(k)) bgrid.set(k, []); bgrid.get(k).push(b); } }
const inBuilding = (x, z, pad = 0) => { for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) { const l = bgrid.get((Math.floor(x / BG) + dx) + ',' + (Math.floor(z / BG) + dz)); if (!l) continue; for (const b of l) { if (x < b.bb[0] - pad || x > b.bb[2] + pad || z < b.bb[1] - pad || z > b.bb[3] + pad) continue; if (pip(b.ring, x, z)) return true; if (pad > 0) { for (let i = 0; i < b.ring.length; i++) { const a = b.ring[i], c = b.ring[(i + 1) % b.ring.length]; if (segDist(x, z, a[0], a[1], c[0], c[1]) < pad) return true; } } } } return false; };
function segDist(px, pz, ax, az, bx, bz) { const dx = bx - ax, dz = bz - az; const l2 = dx * dx + dz * dz; let t = l2 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(px - ax - t * dx, pz - az - t * dz); }

// ============================ GROUND LAYERS ============================
console.time('ground');
const grp = (list, hwOf) => { const m = new Map(); for (const r of list) { const hw = Math.round(hwOf(r) * 4) / 4; if (!(hw > 0)) continue; if (!m.has(hw)) m.set(hw, []); m.get(hw).push(r.pts); } return m; };
const carriage = bufferLines(grp(roads, (r) => r.w / 2));
const settPart = inter(bufferLines(grp(roads.filter((r) => r.sett), (r) => r.w / 2 + 0.05)), carriage);
const walkBuf = union([
  ...bufferLines(grp(roads.filter((r) => r.sw > 0), (r) => r.w / 2 + r.sw)),
  ...bufferLines(grp(footLines, (r) => r.w / 2)),
  ...polyPaths(plazas),
]);
const walk = diff(walkBuf, carriage);
const water = diff(union(polyPaths(waterRings.map((g) => g.r))), union([...carriage, ...walkBuf]));
const pitch = diff(union(polyPaths(pitchRings.map((g) => g.r))), union([...carriage, ...walkBuf]));
const grassAll = union(polyPaths(grassRings.map((g) => g.r)));
const grass = diff(grassAll, union([...carriage, ...walkBuf, ...water, ...pitch]));
const apronBuf = bufferLines(grp(roads.filter((r) => r.k <= 3 || r.k === 6 || r.sett), (r) => r.w / 2 + Math.max(r.sw, r.k <= 1 ? 9 : 7)));
const apron = diff(apronBuf, union([...carriage, ...walkBuf, ...water, ...pitch, ...grass]));
const earth = diff(union(polyPaths(earthRings.map((g) => g.r))), union([...carriage, ...walkBuf, ...water, ...pitch, ...grass, ...apron]));
const worldRect = [[{ X: X0 * S, Y: Z0 * S }, { X: (X0 + NX * CELL) * S, Y: Z0 * S }, { X: (X0 + NX * CELL) * S, Y: (Z0 + NZ * CELL) * S }, { X: X0 * S, Y: (Z0 + NZ * CELL) * S }]];
const base = diff(worldRect, union([...carriage, ...walk, ...water, ...pitch, ...grass, ...earth, ...apron]));
console.timeEnd('ground');

// cut each layer into cells by halving
const cells = {};
function emit(layer, paths, cx, cz) {
  const rect = [[{ X: (X0 + cx * CELL) * S, Y: (Z0 + cz * CELL) * S }, { X: (X0 + (cx + 1) * CELL) * S, Y: (Z0 + cz * CELL) * S }, { X: (X0 + (cx + 1) * CELL) * S, Y: (Z0 + (cz + 1) * CELL) * S }, { X: (X0 + cx * CELL) * S, Y: (Z0 + (cz + 1) * CELL) * S }]];
  const c = new ClipperLib.Clipper(); c.AddPaths(paths, ClipperLib.PolyType.ptSubject, true); c.AddPaths(rect, ClipperLib.PolyType.ptClip, true);
  const tree = new ClipperLib.PolyTree(); c.Execute(ClipperLib.ClipType.ctIntersection, tree, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  const ex = ClipperLib.JS.PolyTreeToExPolygons(tree); if (!ex.length) return;
  const flat = (p) => { const o = []; for (const q of p) o.push(q.X, q.Y); return o; };
  const polys = []; for (const e of ex) { if (Math.abs(ClipperLib.Clipper.Area(e.outer)) < 0.2 * S * S) continue; polys.push({ o: flat(e.outer), h: e.holes.filter((h) => Math.abs(ClipperLib.Clipper.Area(h)) > 0.05 * S * S).map(flat) }); }
  if (!polys.length) return; const key = cx + ',' + cz; (cells[key] ||= {})[layer] = polys;
}
function split(layer, paths, cx0, cx1, cz0, cz1) {
  if (!paths.length) return;
  if (cx1 - cx0 === 1 && cz1 - cz0 === 1) return emit(layer, paths, cx0, cz0);
  const rectOf = (a, b, c, d) => [[{ X: (X0 + a * CELL) * S, Y: (Z0 + c * CELL) * S }, { X: (X0 + b * CELL) * S, Y: (Z0 + c * CELL) * S }, { X: (X0 + b * CELL) * S, Y: (Z0 + d * CELL) * S }, { X: (X0 + a * CELL) * S, Y: (Z0 + d * CELL) * S }]];
  if (cx1 - cx0 >= cz1 - cz0) { const m = (cx0 + cx1) >> 1; split(layer, inter(paths, rectOf(cx0, m, cz0, cz1)), cx0, m, cz0, cz1); split(layer, inter(paths, rectOf(m, cx1, cz0, cz1)), m, cx1, cz0, cz1); }
  else { const m = (cz0 + cz1) >> 1; split(layer, inter(paths, rectOf(cx0, cx1, cz0, m)), cx0, cx1, cz0, m); split(layer, inter(paths, rectOf(cx0, cx1, m, cz1)), cx0, cx1, m, cz1); }
}
console.time('cells');
for (const [name, paths] of Object.entries({ road: carriage, sett: settPart, walk, apron, grass, earth, pitch, water, base })) split(name, clean(paths), 0, NX, 0, NZ);
console.timeEnd('cells');

// ============================ TREES ============================
// point tests against the unioned layers, via a coarse raster (1 m) of what is road / walk / grass
const RW = NX * CELL, RH = NZ * CELL; const raster = new Uint8Array(RW * RH); // bit1 road, bit2 walk, bit4 grass, bit8 water/pitch
function rasterise(paths, bit) {
  // scanline fill, even-odd across all rings (holes handled since rings alternate)
  const edgesByRow = new Map();
  for (const p of paths) for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; let y0 = a.Y / S - Z0, y1 = b.Y / S - Z0, x0 = a.X / S - X0, x1 = b.X / S - X0; if (y0 === y1) continue; if (y0 > y1) { [y0, y1] = [y1, y0]; [x0, x1] = [x1, x0]; } for (let y = Math.max(0, Math.ceil(y0 - 0.5)); y <= Math.min(RH - 1, Math.floor(y1 - 0.5)); y++) { const yy = y + 0.5; if (yy < y0 || yy >= y1) continue; const x = x0 + ((yy - y0) / (y1 - y0)) * (x1 - x0); if (!edgesByRow.has(y)) edgesByRow.set(y, []); edgesByRow.get(y).push(x); } }
  for (const [y, xs] of edgesByRow) { xs.sort((a, b) => a - b); for (let i = 0; i + 1 < xs.length; i += 2) { const a = Math.max(0, Math.ceil(xs[i] - 0.5)), b = Math.min(RW - 1, Math.floor(xs[i + 1] - 0.5)); for (let x = a; x <= b; x++) raster[y * RW + x] |= bit; } }
}
rasterise(carriage, 1); rasterise(walk, 2); rasterise(grass, 4); rasterise([...water, ...pitch], 8);
const rast = (x, z) => { const ix = Math.floor(x - X0), iz = Math.floor(z - Z0); return ix < 0 || iz < 0 || ix >= RW || iz >= RH ? 1 : raster[iz * RW + ix]; };
const trees = []; const tgrid = new Map();
function addTree(x, z, size, minGap, force) {
  if (!inBound(x, z, -8)) return false;
  const r = rast(x, z); if (r & 1 || r & 8) return false;
  if (!force && inBuilding(x, z, 1.6)) return false; if (force && inBuilding(x, z, 0.2)) return false;
  const gx = Math.floor(x / 6), gz = Math.floor(z / 6);
  for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) { const l = tgrid.get((gx + dx) + ',' + (gz + dz)); if (l) for (const t of l) if (Math.hypot(t[0] - x, t[1] - z) < minGap) return false; }
  const t = [x, z, size, Math.floor(rnd() * 5)]; trees.push(t); const k = gx + ',' + gz; if (!tgrid.has(k)) tgrid.set(k, []); tgrid.get(k).push(t); return true;
}
let nMapped = 0;
for (const e of load('nodes')) if (e.tags && e.tags.natural === 'tree') { const [x, z] = P(e.lat, e.lon); if (addTree(x, z, 0.75 + rnd() * 0.5, 2.5, true)) nMapped++; }
for (const row of treeRows) for (let i = 0; i + 1 < row.length; i++) { const a = row[i], b = row[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let d = 0; d < L; d += 9) addTree(a[0] + ((b[0] - a[0]) * d) / L, a[1] + ((b[1] - a[1]) * d) / L, 0.8 + rnd() * 0.4, 5, true); }
const afterMapped = trees.length;
// avenue trees along streets, in the footpath strip
for (const r of roads) {
  if (r.k > 3 || !(r.sw > 0)) continue; const prob = r.k === 0 ? 0.62 : r.k === 1 ? 0.6 : 0.5; let carry = rnd() * 12;
  for (let i = 0; i + 1 < r.pts.length; i++) {
    const a = r.pts[i], b = r.pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.5) continue; const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L;
    let d = carry; for (; d < L; d += 13 + rnd() * 9) for (const side of [-1, 1]) { if (rnd() > prob) continue; const off = r.w / 2 + Math.min(1.1, r.sw * 0.45); addTree(a[0] + ux * d - uz * off * side, a[1] + uz * d + ux * off * side, (r.k <= 1 ? 0.95 : 0.8) + rnd() * 0.45, 7.5, false); }
    carry = d - L;
  }
}
const afterAvenue = trees.length;
// parks and woods
for (const g of grassRings) {
  const a = Math.abs(ringArea(g.r)); if (a < 40) continue; const per = g.dense === 2 ? 110 : g.dense === 1 ? 300 : 650; const n = Math.round(a / per);
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const p of g.r) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
  for (let i = 0, tries = 0; i < n && tries < n * 6; tries++) { const x = x0 + rnd() * (x1 - x0), z = z0 + rnd() * (z1 - z0); if (!pip(g.r, x, z) || g.holes.some((h) => pip(h, x, z))) continue; if (!(rast(x, z) & 4)) { continue; } if (addTree(x, z, 0.8 + rnd() * 0.7, g.dense === 2 ? 5 : 7, false)) i++; }
}
const afterPark = trees.length;
// compound trees: the cantonment is leafy between buildings too
{ const n = Math.round(((BOUND.x1 - BOUND.x0) * (BOUND.z1 - BOUND.z0)) / 950); for (let i = 0; i < n; i++) { const x = BOUND.x0 + rnd() * (BOUND.x1 - BOUND.x0), z = BOUND.z0 + rnd() * (BOUND.z1 - BOUND.z0); const r = rast(x, z); if (r & 15) continue; addTree(x, z, 0.65 + rnd() * 0.6, 8, false); } }
console.log('trees: mapped', nMapped, 'rows', afterMapped - nMapped, 'avenue', afterAvenue - afterMapped, 'park', afterPark - afterAvenue, 'compound', trees.length - afterPark, 'total', trees.length);

// ============================ PLACES AND STREET THINGS ============================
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
const LANDMARK = /^(place_of_worship|school|college|university|hospital|library|theatre|cinema|police|post_office|courthouse|townhall|museum|arts_centre|community_centre|fire_station|bus_station|marketplace)$/;
const places = [], landmarks = [], things = { signal: [], crossing: [], busstop: [], lamp: [], bollard: [], bench: [], bin: [] };
for (const e of load('nodes')) {
  const t = e.tags || {}; const [x, z] = P(e.lat, e.lon); if (!inBound(x, z)) continue; const X = Math.round(x * 10) / 10, Z = Math.round(z * 10) / 10;
  if (t.highway === 'traffic_signals') things.signal.push(X, Z); else if (t.highway === 'crossing' || t.crossing) things.crossing.push(X, Z);
  else if (t.highway === 'bus_stop' || t.public_transport === 'platform' && t.bus === 'yes') things.busstop.push(X, Z); else if (t.highway === 'street_lamp') things.lamp.push(X, Z);
  else if (t.barrier === 'bollard') things.bollard.push(X, Z); else if (t.amenity === 'bench') things.bench.push(X, Z); else if (t.amenity === 'waste_basket') things.bin.push(X, Z);
  if ((LANDMARK.test(t.amenity || '') || t.tourism === 'museum' || t.tourism === 'attraction' || t.historic) && t.name) landmarks.push({ n: t.name, x: X, z: Z });
  const tr = TRADE(t); if (tr) { const nm = placeName(t); places.push(nm ? [X, Z, tr, nm[0], nm[1]] : [X, Z, tr]); }
}
// named shops and offices mapped as whole buildings
{ const btags = new Map(load('buildings').filter((e) => e.tags).map((e) => [e.id, e.tags])); let nb = 0;
  for (const b of buildings) { if (!b.n) continue; const t = btags.get(b.id) || {}; const tr = TRADE(t) || (b.k === 1 ? 'office' : b.k === 7 ? 'hotel' : null); if (!tr) continue; const nm = placeName(t); if (!nm) continue; places.push([Math.round(b.cx * 10) / 10, Math.round(b.cz * 10) / 10, tr, nm[0], nm[1], 1]); nb++; }
  console.log('named places', places.filter((p) => p[3]).length, 'of which whole buildings', nb); }
for (const b of buildings) if (b.n && (b.k === 4 || b.k === 5 || b.k === 8 || b.k === 10 || b.area > 1800)) landmarks.push({ n: b.n, x: Math.round(b.cx), z: Math.round(b.cz) });
console.log('places', places.length, 'landmarks', landmarks.length, Object.entries(things).map(([k, v]) => k + ':' + v.length / 2).join(' '));

// ============================ METRO ============================
const metro = { lines: [], stations: [] };
for (const e of load('rail')) {
  const t = e.tags || {};
  if (e.type === 'way' && t.railway === 'subway' && num(t.layer) > 0 && t.tunnel !== 'yes') metro.lines.push(geomPts(e.geometry).flatMap((p) => [+p[0].toFixed(2), +p[1].toFixed(2)]));
  if (e.type === 'node' && t.railway === 'station' && num(t.layer) > 0) { const [x, z] = P(e.lat, e.lon); metro.stations.push({ n: t.name, kn: t['name:kn'] || '', x: +x.toFixed(1), z: +z.toFixed(1) }); }
}
console.log('metro lines', metro.lines.length, 'elevated stations', metro.stations.map((s) => s.n).join(', '));

// ============================ WRITE ============================
const flat = (ring) => { const o = []; for (const p of ring) o.push(cm(p[0]), cm(p[1])); return o; };
const out = {
  meta: { name: 'Bengaluru: MG Road, Church Street, Brigade Road, Cubbon Park', lat0: LAT0, lon0: LON0, cell: CELL, nx: NX, nz: NZ, x0: X0, z0: Z0, bound: BOUND, source: 'OpenStreetMap contributors, ODbL 1.0', built: new Date().toISOString().slice(0, 10) },
  cells,
  roads: roads.map((r) => ({ k: r.k, n: r.n, kn: r.kn, w: r.w, ow: r.ow, sw: r.sw, st: r.sett, ln: r.lanes, j: r.j, p: flat(r.pts) })),
  buildings: buildings.map((b) => { const o = { k: b.k, h: b.h, l: b.l, p: flat(b.ring) }; if (b.m) o.m = b.m; if (b.n) o.n = b.n; if (b.c) o.c = b.c; if (b.mt) o.mt = b.mt; if (b.rc) o.rc = b.rc; if (b.rs) o.rs = b.rs; if (b.holes.length) o.q = b.holes.map(flat); return o; }),
  trees: trees.flatMap((t) => [cm(t[0]), cm(t[1]), Math.round(t[2] * 100), t[3]]),
  walls: walls.map((w) => ({ k: w.k, p: flat(w.pts) })),
  places, landmarks, named, things, metro,
};
fs.mkdirSync(OUT, { recursive: true });
const json = JSON.stringify(out);
fs.writeFileSync(path.join(OUT, 'city.json'), json);
console.log('city.json', (json.length / 1048576).toFixed(1), 'MB; cells', Object.keys(cells).length, 'road polys', Object.values(cells).reduce((s, c) => s + (c.road ? c.road.length : 0), 0));
