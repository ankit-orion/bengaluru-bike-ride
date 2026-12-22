// Checks src/vehicles.js without a browser.  Run from the project root:
//   node pipeline/check_vehicles.mjs            (src/vehicles.js)
//   node pipeline/check_vehicles.mjs other.js   (another file in src/)
const FILE = '../src/' + (process.argv[2] || 'vehicles.js');
const { VEHICLE_KINDS, VEHICLE_PARTS, buildVehicleGeometry } = await import(FILE);

// stated sizes [length, body width, height] and triangle budgets [full detail, reduced, far].
// Budgets carry the 10% slack that "about" allows; the reduced level is about a fifth.
const SPEC = {
  hatch: [3.7, 1.62, 1.55, 14000, 3000, 700],
  sedan: [4.3, 1.70, 1.50, 14000, 3000, 700],
  suv: [4.3, 1.80, 1.66, 14000, 3000, 700],
  auto: [2.65, 1.31, 1.73, 12000, 2700, 600],
  bus: [11.6, 2.50, 3.14, 22000, 4500, 1000],
  scooter: [1.80, 0.66, 1.20, 8000, 1600, 400],
  motorbike: [2.0, 0.70, 1.20, 8000, 1600, 400],
  tempo: [3.8, 1.5, 1.85, 14000, 3000, 700],
};
const SLACK = 1.10;
// parts whose faces are meant to be seen from outside the vehicle (interior is a lining seen from inside)
const OUTER = ['paint', 'trim', 'glass', 'chrome', 'lights', 'far'];

let failures = 0;
const fail = (kind, msg) => { failures++; console.log(`   FAIL ${kind}: ${msg}`); };
const pct = (v) => (v * 100).toFixed(1) + '%';

const t0 = performance.now();
const built = {};
for (const lod of [0, 1, 2]) for (const k of VEHICLE_KINDS) built[k + ':' + lod] = buildVehicleGeometry(k, lod);
const buildMs = performance.now() - t0;

function analyse(g, H) {
  const p = g.attributes.position.array, n = g.attributes.normal.array;
  const tris = p.length / 9;
  let nan = 0, badLen = 0, inward = 0, inwardArea = 0, area = 0, vnAgainst = 0, vol = 0;
  const bb = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i++) if (!Number.isFinite(p[i]) || !Number.isFinite(n[i])) nan++;
  for (let i = 0; i < p.length; i += 3) {
    for (let a = 0; a < 3; a++) { bb[a] = Math.min(bb[a], p[i + a]); bb[a + 3] = Math.max(bb[a + 3], p[i + a]); }
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]);
    if (Math.abs(l - 1) > 1e-3) badLen++;
  }
  for (let t = 0; t < tris; t++) {
    const o = t * 9;
    const ax = p[o], ay = p[o + 1], az = p[o + 2], bx = p[o + 3], by = p[o + 4], bz = p[o + 5], cx = p[o + 6], cy = p[o + 7], cz = p[o + 8];
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const a2 = Math.hypot(nx, ny, nz) / 2;
    area += a2;
    vol += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
    // away from the centre axis (the line x = 0, y = H/2, running along z)
    const mx = (ax + bx + cx) / 3, my = (ay + by + cy) / 3 - H / 2;
    if (nx * mx + ny * my < -1e-9) { inward++; inwardArea += a2; }
    for (let c = 0; c < 3; c++) if (n[o + c * 3] * nx + n[o + c * 3 + 1] * ny + n[o + c * 3 + 2] * nz < 0) vnAgainst++;
  }
  return { tris, nan, badLen, inward, inwardArea, area, vnAgainst, vol, bb };
}

// Weld the three parts together, split into connected pieces and test each piece:
// signed volume about its own centre must be positive (faces point out), and no
// edge may be used twice in the same direction (faces wound consistently).
function winding(v) {
  const ids = new Map(), pts = [], tri = [];
  for (const name of OUTER) {
    const g = v[name];
    if (!g) continue;
    const p = g.attributes.position.array;
    for (let i = 0; i < p.length; i += 3) {
      const k = `${Math.round(p[i] * 1e4)},${Math.round(p[i + 1] * 1e4)},${Math.round(p[i + 2] * 1e4)}`;
      let id = ids.get(k);
      if (id === undefined) { id = pts.length; ids.set(k, id); pts.push([p[i], p[i + 1], p[i + 2]]); }
      tri.push(id);
    }
  }
  const parent = pts.map((_, i) => i);
  const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
  for (let t = 0; t < tri.length; t += 3) { parent[find(tri[t])] = find(tri[t + 1]); parent[find(tri[t + 1])] = find(tri[t + 2]); }
  const comps = new Map();
  for (let t = 0; t < tri.length; t += 3) {
    if (tri[t] === tri[t + 1] || tri[t + 1] === tri[t + 2] || tri[t] === tri[t + 2]) continue;
    const r = find(tri[t]);
    if (!comps.has(r)) comps.set(r, []);
    comps.get(r).push(t);
  }
  let negative = 0, conflicts = 0, closed = 0, openEdges = 0, junctions = 0;
  for (const list of comps.values()) {
    const c = [0, 0, 0]; let n = 0;
    for (const t of list) for (let k = 0; k < 3; k++) { const q = pts[tri[t + k]]; c[0] += q[0]; c[1] += q[1]; c[2] += q[2]; n++; }
    c[0] /= n; c[1] /= n; c[2] /= n;
    let vol = 0, area = 0;
    const edges = new Map();
    for (const t of list) {
      const a = pts[tri[t]].map((x, i) => x - c[i]), b = pts[tri[t + 1]].map((x, i) => x - c[i]), d = pts[tri[t + 2]].map((x, i) => x - c[i]);
      vol += (a[0] * (b[1] * d[2] - b[2] * d[1]) - a[1] * (b[0] * d[2] - b[2] * d[0]) + a[2] * (b[0] * d[1] - b[1] * d[0])) / 6;
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
      area += Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2;
      for (let k = 0; k < 3; k++) { const e = tri[t + k] + '>' + tri[t + (k + 1) % 3]; edges.set(e, (edges.get(e) || 0) + 1); }
    }
    // An edge with exactly two faces that both run along it the same way joins a face to a flipped
    // neighbour (or to a copy of itself). Three or more faces on one edge is a junction, where a part
    // sits flush on another or a pocket has a cover; those are counted but are not a fault.
    let open = 0;
    for (const [e, cnt] of edges) {
      const [x, y] = e.split('>');
      const back = edges.get(y + '>' + x) || 0;
      if (!back) open++;
      if (cnt === 2 && !back) { conflicts++; open--; }
      else if (cnt + back > 2 && +x < +y) junctions++;
    }
    openEdges += open;
    if (!open) closed++;
    if (!open && vol < -1e-7 * Math.max(1, area)) negative++;
  }
  return { comps: comps.size, closed, negative, conflicts, openEdges, junctions };
}

console.log(`Built ${VEHICLE_KINDS.length} kinds at all three levels in ${buildMs.toFixed(1)} ms (first call, includes engine warm-up)`);
if (VEHICLE_PARTS.map((p) => p.name).join() !== 'paint,trim,glass,chrome,lights,interior,plate,far') fail('all', 'VEHICLE_PARTS changed');
if (buildVehicleGeometry('hatch') !== built['hatch:0']) fail('all', 'a call without a level did not return the full-detail object');

const summary = [];
for (const kind of VEHICLE_KINDS) for (const lod of [0, 1, 2]) {
  const v = built[kind + ':' + lod], [L, W, H] = SPEC[kind], budget = SPEC[kind][3 + lod], id = `${kind} lod ${lod}`;
  if (buildVehicleGeometry(kind, lod) !== v) fail(id, 'second call did not return the cached object');
  if (v.lod !== lod) fail(id, 'lod field is wrong');
  const parts = {};
  let total = 0;
  const bb = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const part of VEHICLE_PARTS) {
    const g = v[part.name];
    if (!g) { if (part.lods.includes(lod)) fail(id, `${part.name} is missing`); continue; }
    if (!part.lods.includes(lod)) fail(id, `${part.name} should be null at level ${lod}`);
    const a = parts[part.name] = analyse(g, H);
    total += a.tris;
    if (a.tris) for (let i = 0; i < 3; i++) { bb[i] = Math.min(bb[i], a.bb[i]); bb[i + 3] = Math.max(bb[i + 3], a.bb[i + 3]); }
  }
  const len = bb[5] - bb[2], wid = bb[3] - bb[0], hgt = bb[4] - bb[1];
  const d = (got, want) => `${got.toFixed(3)} vs ${want} (${((got / want - 1) * 100).toFixed(1)}%)`;
  console.log(`\n${id}`);
  console.log(`   triangles  ${Object.entries(parts).map(([n, a]) => `${n} ${a.tris}`).join('  ')}  total ${total} / about ${budget}`);
  console.log(`   length ${d(len, L)}   body width ${d(v.width, W)} (overall ${wid.toFixed(3)} with mirrors)   height ${d(hgt, H)}`);
  console.log(`   bbox x ${bb[0].toFixed(3)}..${bb[3].toFixed(3)}  y ${bb[1].toFixed(4)}..${bb[4].toFixed(3)}  z ${bb[2].toFixed(3)}..${bb[5].toFixed(3)}`);
  summary.push([kind, lod, total]);
  if (total > budget * SLACK) fail(id, `over triangle budget: ${total} > ${budget} + 10%`);
  for (const [got, want, name, tol] of [[len, L, 'length', lod === 2 ? 0.08 : 0.03], [v.width, W, 'body width', 0.03], [hgt, H, 'height', lod === 2 ? 0.2 : 0.04]]) {
    if (Math.abs(got / want - 1) > tol) fail(id, `${name} ${got.toFixed(3)} is more than ${tol * 100}% from ${want}`);
  }
  if (bb[1] < -0.01 || bb[1] > 0.01) fail(id, `min y ${bb[1]}`);
  // the far level gathers corners into a coarse grid, so its box is a little inside the stated size
  if (lod < 2) {
    if (Math.abs(bb[2] + bb[5]) > 0.002) fail(id, 'not centred along z');
    if (Math.abs(v.length - len) > 1e-3 || Math.abs(v.widthOverall - wid) > 1e-3 || Math.abs(v.height - hgt) > 1e-3) fail(id, 'returned size differs from bounding box');
    if (v.width > wid + 1e-3) fail(id, 'body width is wider than the bounding box');
  } else if (len > v.length + 1e-3 || wid > v.widthOverall + 1e-3) fail(id, 'far shape is larger than the vehicle');

  for (const part of VEHICLE_PARTS) {
    const name = part.name, g = v[name], a = parts[name];
    if (!g) continue;
    if (g.index) fail(id, `${name} is indexed`);
    if (!g.boundingBox || !g.boundingSphere) fail(id, `${name} has no bounding box/sphere`);
    if (a.tris && !Number.isFinite(g.boundingSphere.radius)) fail(id, `${name} bounding sphere is not finite`);
    if (a.nan) fail(id, `${name} has ${a.nan} non-finite values`);
    if (a.badLen) fail(id, `${name} has ${a.badLen} normals that are not unit length`);
    if (a.vnAgainst) fail(id, `${name} has ${a.vnAgainst} vertex normals pointing against their face`);
    const have = Object.keys(g.attributes).sort().join(), want = [...part.attributes].sort().join();
    if (have !== want) fail(id, `${name} has attributes ${have}, expected ${want}`);
    const count = g.attributes.position.count;
    if (g.attributes.color) {
      const c = g.attributes.color.array;
      let lo = Infinity, hi = -Infinity;
      for (const x of c) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
      if (c.length !== count * 3) fail(id, `${name} color count differs from position count`);
      if (c.length && !(lo >= 0 && hi <= 1)) fail(id, `${name} color out of range ${lo}..${hi}`);
    }
    if (g.attributes.paintMask) { for (const x of g.attributes.paintMask.array) if (x !== 0 && x !== 1) { fail(id, 'paintMask must be 0 or 1'); break; } }
    if (g.attributes.uv) {
      const u = g.attributes.uv.array;
      if (u.length !== count * 2) fail(id, `${name} uv count differs from position count`);
      for (const x of u) if (!(x >= 0 && x <= 1)) { fail(id, `${name} uv out of range`); break; }
    }
  }
  if (lod < 2) {
  const pa = parts.paint;
    console.log(`   paint faces pointing toward the centre axis: ${pct(pa.inward / pa.tris)} by count, ${pct(pa.inwardArea / pa.area)} by area`);
    // two-wheelers and the open auto have no shell around the centre axis, so this only gates the enclosed bodies
    if (!['scooter', 'motorbike', 'auto'].includes(kind) && pa.inwardArea / pa.area > 0.12) fail(id, 'too much of the paint shell faces the centre axis');
    const w = winding(v);
    console.log(`   winding (outer parts welded): ${w.comps} connected pieces, ${w.closed} closed; ${w.negative} closed pieces inside out; ${w.conflicts} edges joining a face to a flipped neighbour; ${w.junctions} junction edges; ${w.openEdges} open edges`);
    if (w.negative) fail(id, `${w.negative} closed piece(s) are inside out`);
    if (w.conflicts) fail(id, `${w.conflicts} edges are shared by faces wound in opposite senses`);
    if (!parts.glass.tris && !['scooter', 'motorbike'].includes(kind)) fail(id, 'glass geometry is empty');
    if (!lod && parts.plate.tris !== 4) fail(id, `expected two plates, found ${parts.plate.tris / 2}`);
  }

  // wheels
  const ws = v.wheels || [];
  const zs = [...new Set(ws.map((w) => +w.z.toFixed(3)))].sort((a, b) => b - a);
  const wb = zs.length > 1 ? zs[0] - zs[zs.length - 1] : 0;
  console.log(`   wheels ${ws.length}: ` + ws.map((w) => `(x ${w.x.toFixed(2)}, z ${w.z.toFixed(2)}, r ${w.radius}, w ${w.width})`).join(' '));
  console.log(`   wheelbase ${wb.toFixed(2)} m, front overhang ${(len / 2 - zs[0]).toFixed(2)} m, rear overhang ${(zs[zs.length - 1] + len / 2).toFixed(2)} m`);
  if (!ws.length) fail(id, 'no wheels listed');
  for (const w of ws) {
    if (Math.abs(w.y - w.radius) > 1e-6) fail(id, 'wheel centre is not one radius above the ground');
    if (Math.abs(w.x) + w.width / 2 > v.width / 2 + 0.02) fail(id, 'wheel sticks out past the body width');
    if (Math.abs(w.z) + w.radius * 0.97 > v.length / 2 + 0.01) fail(id, 'wheel sticks out past the overall length');
  }
  if (wb < 0.45 * v.length || wb > 0.8 * v.length) fail(id, `wheelbase ${wb.toFixed(2)} is an odd share of length ${len.toFixed(2)}`);
  if (v.anchors && v.anchors.seat) console.log(`   anchors ${Object.entries(v.anchors).map(([k, p]) => `${k} (${p.map((x) => x.toFixed(2)).join(', ')})`).join('  ')}`);
}

// repeat-build timing through fresh imports (new module state each time); the best of three is
// tested, since one slow run only says the machine was busy
let againMs = Infinity;
for (let r = 0; r < 3; r++) {
  const again = await import(FILE + '?again=' + r + '-' + Date.now());
  const t1 = performance.now();
  for (const lod of [0, 1, 2]) for (const k of again.VEHICLE_KINDS) again.buildVehicleGeometry(k, lod);
  againMs = Math.min(againMs, performance.now() - t1);
}
console.log(`\nCold build of all kinds at all three levels, best of three more: ${againMs.toFixed(1)} ms (limit 400)`);
// With more runnable programs than processors the clock measures the queue, not this code, so the
// limit is only enforced when the machine has room; otherwise the figure is printed and not judged.
const os = await import('node:os');
const load = os.loadavg()[0], cores = os.cpus().length;
if (Math.min(buildMs, againMs) > 400) {
  if (load > cores * 0.75) console.log(`   NOT JUDGED: build time is over the limit, but the machine is busy (load ${load.toFixed(1)} on ${cores} processors). Run again when it is quiet.`);
  else fail('all', `build took ${Math.min(buildMs, againMs).toFixed(0)} ms`);
}

console.log('\nTriangles   kind        full   reduced       far');
for (const k of VEHICLE_KINDS) {
  const n = [0, 1, 2].map((l) => summary.find((s) => s[0] === k && s[1] === l)[2]);
  console.log(`            ${k.padEnd(10)} ${String(n[0]).padStart(6)} ${String(n[1]).padStart(8)} (${pct(n[1] / n[0])}) ${String(n[2]).padStart(6)} (${pct(n[2] / n[1])} of reduced)`);
}

console.log(failures ? `\n${failures} FAILURE(S)` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
