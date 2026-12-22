// Turns Poly Haven scanned trees (millions of leaf triangles each) into what the game loads from public/trees/:
//   <id>.bin         three levels of detail: scanned trunk (simplified), main branches, and leaf-cluster cards
//   <id>_leaf.jpg    36 leaf clusters photographed (rasterised) from the scan, colour
//   <id>_alpha.png   their cut-out
//   <id>_leafn.jpg   their normals, in the card's own frame
//   <id>_bark.jpg / _barkn.jpg / _twig.jpg   the scan's own trunk and branch textures
//   impostors.jpg / impostors_a.png / impostors_n.jpg   each tree seen from two sides and from above, for far away
//   index.json       sizes, offsets, texture names
//
//   node pipeline/trees/convert.mjs <downloadDir> <outDir> [species id ...]
//
// The download is only parsed (glTF json + bin, jpg through ffmpeg). Nothing in it is run.
import fs from 'node:fs'; import path from 'node:path';
import { MeshoptSimplifier } from 'meshoptimizer';
import { readGltf } from './gltf.mjs';
import { loadImage, saveImage, Target, drawPrim, downsample, dilate } from './raster.mjs';
import { SPECIES, ATLAS, IMPOSTOR } from './config.mjs';

const [SRC, OUT, ...ONLY] = process.argv.slice(2);
if (!SRC || !OUT) { console.error('usage: node pipeline/trees/convert.mjs <downloadDir> <outDir> [species ...]'); process.exit(1); }
fs.mkdirSync(OUT, { recursive: true }); const CACHE = path.join(SRC, '_cache'); fs.mkdirSync(CACHE, { recursive: true });
await MeshoptSimplifier.ready;

const hash = (n) => { let t = (n ^ 0x9e3779b9) >>> 0; t = Math.imul(t ^ (t >>> 16), 0x85ebca6b); t = Math.imul(t ^ (t >>> 13), 0xc2b2ae35); return ((t ^ (t >>> 16)) >>> 0) / 4294967296; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// eigenvectors of a symmetric 3x3 matrix [xx, xy, xz, yy, yz, zz], largest first
function eig3(m) {
  let a = [[m[0], m[1], m[2]], [m[1], m[3], m[4]], [m[2], m[4], m[5]]], v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 24; sweep++) {
    let p = 0, q = 1, big = Math.abs(a[0][1]); if (Math.abs(a[0][2]) > big) { big = Math.abs(a[0][2]); p = 0; q = 2; } if (Math.abs(a[1][2]) > big) { big = Math.abs(a[1][2]); p = 1; q = 2; }
    if (big < 1e-12) break;
    const th = 0.5 * Math.atan2(2 * a[p][q], a[q][q] - a[p][p]), c = Math.cos(th), s = Math.sin(th);
    for (let k = 0; k < 3; k++) { const akp = a[k][p], akq = a[k][q]; a[k][p] = c * akp - s * akq; a[k][q] = s * akp + c * akq; }
    for (let k = 0; k < 3; k++) { const apk = a[p][k], aqk = a[q][k]; a[p][k] = c * apk - s * aqk; a[q][k] = s * apk + c * aqk; }
    for (let k = 0; k < 3; k++) { const vkp = v[k][p], vkq = v[k][q]; v[k][p] = c * vkp - s * vkq; v[k][q] = s * vkp + c * vkq; }
  }
  const order = [0, 1, 2].sort((i, j) => a[j][j] - a[i][i]);
  return order.map((i) => norm([v[0][i], v[1][i], v[2][i]]));
}

function convert(sp) {
  const t0 = Date.now(); const log = (...a) => console.log(`[${sp.id}]`, ...a);
  const dir = path.join(SRC, sp.asset); const g = readGltf(path.join(dir, sp.asset + '.gltf')); const prims = g.nodes[0].prims;
  const leaves = prims.find((p) => /leaves/i.test(p.material.name)), branch = prims.find((p) => /branch|twig/i.test(p.material.name)), trunk = prims.find((p) => p !== leaves && p !== branch);
  if (!leaves || !trunk) throw new Error('could not tell leaves from trunk in ' + sp.asset);

  // ---- bring the scan to game size: trunk foot at the origin, ground at y = 0 ----
  let top = -1e9; for (const p of prims) for (let i = 1; i < p.position.length; i += 3) top = Math.max(top, p.position[i]);
  // street trees are lopped below a clear height; the scans are low shrubby trees, so do the same: drop whole leaves and twigs that hang low
  const dropLow = (p, cut, fuzz) => { const P = p.position, I = p.index, nv = P.length / 3; const par = new Int32Array(nv); for (let i = 0; i < nv; i++) par[i] = i; const find = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
    for (let i = 0; i < I.length; i += 3) { const a = find(I[i]), b = find(I[i + 1]); if (a !== b) par[b] = a; const c = find(I[i + 2]), a2 = find(a); if (a2 !== c) par[c] = a2; }
    const sy = new Float64Array(nv), sn = new Int32Array(nv); for (let i = 0; i < nv; i++) { const r = find(i); sy[r] += P[i * 3 + 1]; sn[r]++; }
    const keep = []; for (let i = 0; i < I.length; i += 3) { const r = find(I[i]); if (sy[r] / sn[r] >= cut + (hash(r) - 0.5) * fuzz) keep.push(I[i], I[i + 1], I[i + 2]); } const before = I.length / 3; p.index = Uint32Array.from(keep); return before - keep.length / 3; };
  const srcH = top - sp.sink, scale = sp.height / srcH;
  { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; const ya = sp.sink + 0.03 * srcH, yb = sp.sink + 0.09 * srcH, P = trunk.position; for (let i = 0; i < P.length; i += 3) if (P[i + 1] > ya && P[i + 1] < yb) { x0 = Math.min(x0, P[i]); x1 = Math.max(x1, P[i]); z0 = Math.min(z0, P[i + 2]); z1 = Math.max(z1, P[i + 2]); }
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2; for (const p of prims) { const P2 = p.position; for (let i = 0; i < P2.length; i += 3) { P2[i] = (P2[i] - cx) * scale; P2[i + 1] = (P2[i + 1] - sp.sink) * scale; P2[i + 2] = (P2[i + 2] - cz) * scale; } } }
  if (sp.prune) { const a = dropLow(leaves, sp.prune, 0.9), b = branch ? dropLow(branch, sp.prune - 0.5, 0.5) : 0; log('lopped below', sp.prune, 'm:', a, 'leaf triangles,', b, 'twig triangles'); }
  let R = 0; for (const p of prims) for (let q = 0; q < p.index.length; q++) { const i = p.index[q] * 3; R = Math.max(R, Math.hypot(p.position[i], p.position[i + 2])); }
  // how far the trunk reaches from its foot below 1.45 m (a leaning or many-stemmed trunk reaches further), and at the foot itself
  let trunkR = 0, footR = 0; { const P = trunk.position; for (let i = 0; i < P.length; i += 3) { const y = P[i + 1], r = Math.hypot(P[i], P[i + 2]); if (y > 0.25 && y < 1.45) trunkR = Math.max(trunkR, r); if (y > 0.25 && y < 0.6) footR = Math.max(footR, r); } }
  log('scale', scale.toFixed(2), 'height', sp.height, 'reach', R.toFixed(1), 'trunk reach below 1.45 m', trunkR.toFixed(2), 'at the foot', footR.toFixed(2));

  // ---- textures ----
  const tex = (p, size, gray) => loadImage(p, size, gray);
  const leafTex = tex(leaves.material.color, 2048), leafA = tex(path.join(dir, 'textures', `${sp.asset}_leaves_alpha_2k.jpg`), 2048, true);
  const twigTex = branch ? tex(branch.material.color, 512) : null, barkTex = tex(trunk.material.color, 1024);

  // ---- leaves: one component per leaf; group triangles by leaf ----
  const LP = leaves.position, LI = leaves.index, nv = LP.length / 3, nt = LI.length / 3;
  const par = new Int32Array(nv); for (let i = 0; i < nv; i++) par[i] = i; const find = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  for (let i = 0; i < LI.length; i += 3) { const a = find(LI[i]), b = find(LI[i + 1]); if (a !== b) par[b] = a; const c = find(LI[i + 2]), a2 = find(a); if (a2 !== c) par[c] = a2; }
  const compOf = new Int32Array(nv).fill(-1); let nc = 0; const triComp = new Int32Array(nt); for (let t = 0; t < nt; t++) { const r = find(LI[t * 3]); if (compOf[r] < 0) compOf[r] = nc++; triComp[t] = compOf[r]; }
  const compStart = new Int32Array(nc + 1); for (let t = 0; t < nt; t++) compStart[triComp[t] + 1]++; for (let c = 0; c < nc; c++) compStart[c + 1] += compStart[c];
  const triOrder = new Int32Array(nt); { const fill = compStart.slice(0, nc); for (let t = 0; t < nt; t++) triOrder[fill[triComp[t]]++] = t; }
  const cen = new Float32Array(nc * 3), compArea = new Float32Array(nc);
  for (let c = 0; c < nc; c++) { let x = 0, y = 0, z = 0, n = 0, ar = 0; for (let q = compStart[c]; q < compStart[c + 1]; q++) { const t = triOrder[q], a = LI[t * 3] * 3, b = LI[t * 3 + 1] * 3, d = LI[t * 3 + 2] * 3; x += LP[a] + LP[b] + LP[d]; y += LP[a + 1] + LP[b + 1] + LP[d + 1]; z += LP[a + 2] + LP[b + 2] + LP[d + 2]; n += 3;
      const ux = LP[b] - LP[a], uy = LP[b + 1] - LP[a + 1], uz = LP[b + 2] - LP[a + 2], vx = LP[d] - LP[a], vy = LP[d + 1] - LP[a + 1], vz = LP[d + 2] - LP[a + 2]; ar += 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx); }
    cen[c * 3] = x / n; cen[c * 3 + 1] = y / n; cen[c * 3 + 2] = z / n; compArea[c] = ar; }
  let bb = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (let c = 0; c < nc; c++) for (let k = 0; k < 3; k++) { bb[k] = Math.min(bb[k], cen[c * 3 + k]); bb[k + 3] = Math.max(bb[k + 3], cen[c * 3 + k]); }
  const crownC = [(bb[0] + bb[3]) / 2, (bb[1] + bb[4]) / 2, (bb[2] + bb[5]) / 2], crownR = [(bb[3] - bb[0]) / 2 + 0.3, (bb[4] - bb[1]) / 2 + 0.3, (bb[5] - bb[2]) / 2 + 0.3];
  log('leaves', nc, 'leaf triangles', nt, 'crown centre', crownC.map((v) => v.toFixed(1)).join(','), 'radii', crownR.map((v) => v.toFixed(1)).join(','));

  // ---- how much sky each point in the crown sees: leaf density on a grid, then a few rays upward ----
  const GN = 30, gs = Math.max(bb[3] - bb[0], bb[4] - bb[1], bb[5] - bb[2]) / GN + 1e-6, gd = [Math.ceil((bb[3] - bb[0]) / gs) + 1, Math.ceil((bb[4] - bb[1]) / gs) + 1, Math.ceil((bb[5] - bb[2]) / gs) + 1];
  const dens = new Float32Array(gd[0] * gd[1] * gd[2]); for (let c = 0; c < nc; c++) { const ix = Math.floor((cen[c * 3] - bb[0]) / gs), iy = Math.floor((cen[c * 3 + 1] - bb[1]) / gs), iz = Math.floor((cen[c * 3 + 2] - bb[2]) / gs); dens[(iz * gd[1] + iy) * gd[0] + ix] += compArea[c] / (gs * gs * gs); }
  const RAYS = []; for (let i = 0; i < 18; i++) { const el = i < 6 ? 1.25 : i < 12 ? 0.75 : 0.25, az = (i % 6) * 1.047 + (i < 6 ? 0 : i < 12 ? 0.52 : 0.26); RAYS.push([Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az), Math.sin(el) + 0.25]); }
  const sky = (x, y, z) => { let sum = 0, wsum = 0; for (const r of RAYS) { let tau = 0; for (let s = 0.75; s < GN * 1.8; s += 1) { const px = x + r[0] * s * gs, py = y + r[1] * s * gs, pz = z + r[2] * s * gs; const ix = Math.floor((px - bb[0]) / gs), iy = Math.floor((py - bb[1]) / gs), iz = Math.floor((pz - bb[2]) / gs); if (iy >= gd[1] || ix < 0 || iz < 0 || ix >= gd[0] || iz >= gd[2]) break; if (iy < 0) continue; tau += dens[(iz * gd[1] + iy) * gd[0] + ix] * gs * 0.5; if (tau > 6) break; } sum += Math.exp(-tau) * r[3]; wsum += r[3]; } return sum / wsum; };
  const aoAt = (x, y, z) => clamp(0.28 + 0.72 * Math.pow(sky(x, y, z), 0.55), 0, 1);
  const windAt = (x, y, z) => clamp(0.55 * Math.pow(clamp(y / sp.height, 0, 1), 1.5) + 0.45 * clamp(Math.hypot(x, z) / R, 0, 1), 0, 1);
  const crownDir = (x, y, z) => norm([(x - crownC[0]) / (crownR[0] * crownR[0]), (y - crownC[1]) / (crownR[1] * crownR[1]) + 0.25 / crownR[1], (z - crownC[2]) / (crownR[2] * crownR[2])]);

  // ---- group leaves into clusters: split along the longest side until a cluster is small enough ----
  function kd(size) { const items = new Int32Array(nc); for (let i = 0; i < nc; i++) items[i] = i; const outC = []; const stack = [[0, nc]];
    while (stack.length) { const [a, b] = stack.pop(); let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; for (let q = a; q < b; q++) { const c = items[q] * 3; for (let k = 0; k < 3; k++) { if (cen[c + k] < mn[k]) mn[k] = cen[c + k]; if (cen[c + k] > mx[k]) mx[k] = cen[c + k]; } }
      const ext = [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]], ax = ext[0] >= ext[1] && ext[0] >= ext[2] ? 0 : ext[1] >= ext[2] ? 1 : 2;
      if (b - a <= 2 || ext[ax] <= size) { outC.push(items.slice(a, b)); continue; }
      const sub = items.subarray(a, b); sub.sort((p, q) => cen[p * 3 + ax] - cen[q * 3 + ax]); const mid = a + ((b - a) >> 1); stack.push([a, mid], [mid, b]); }
    return outC; }
  function clusters(K) { let lo = 0.02, hi = R * 2, best = null; for (let it = 0; it < 22; it++) { const mid = Math.sqrt(lo * hi), cl = kd(mid); if (!best || Math.abs(cl.length - K) < Math.abs(best.length - K)) best = cl; if (cl.length > K) lo = mid; else hi = mid; if (Math.abs(cl.length - K) < K * 0.04) break; } return best; }
  function frame(comps) {
    let n = 0, mx = 0, my = 0, mz = 0, area = 0; const tris = []; for (const c of comps) { area += compArea[c]; for (let q = compStart[c]; q < compStart[c + 1]; q++) tris.push(triOrder[q]); }
    const pts = new Float32Array(tris.length * 9); for (const t of tris) for (let k = 0; k < 3; k++) { const v = LI[t * 3 + k] * 3; pts[n * 3] = LP[v]; pts[n * 3 + 1] = LP[v + 1]; pts[n * 3 + 2] = LP[v + 2]; mx += LP[v]; my += LP[v + 1]; mz += LP[v + 2]; n++; }
    mx /= n; my /= n; mz /= n; const m = [0, 0, 0, 0, 0, 0]; for (let i = 0; i < n; i++) { const x = pts[i * 3] - mx, y = pts[i * 3 + 1] - my, z = pts[i * 3 + 2] - mz; m[0] += x * x; m[1] += x * y; m[2] += x * z; m[3] += y * y; m[4] += y * z; m[5] += z * z; }
    let [e1, , e3] = eig3(m); const outward = [mx - crownC[0], my - crownC[1] + crownR[1] * 0.35, mz - crownC[2]]; if (dot(e3, outward) < 0) e3 = [-e3[0], -e3[1], -e3[2]]; const e2 = norm(cross(e3, e1)); e1 = norm(cross(e2, e3));
    const ext = (e) => { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = (pts[i * 3] - mx) * e[0] + (pts[i * 3 + 1] - my) * e[1] + (pts[i * 3 + 2] - mz) * e[2]; a.sort(); const lo = a[Math.floor(n * 0.02)], hi = a[Math.min(n - 1, Math.floor(n * 0.98))]; return [(lo + hi) / 2, Math.max(0.02, ((hi - lo) / 2) * 1.08)]; };
    const [o1, h1] = ext(e1), [o2, h2] = ext(e2), [o3, h3] = ext(e3);
    const c = [mx + e1[0] * o1 + e2[0] * o2 + e3[0] * o3, my + e1[1] * o1 + e2[1] * o2 + e3[1] * o3, mz + e1[2] * o1 + e2[2] * o2 + e3[2] * o3];
    return { c, e1, e2, e3, h1, h2, h3, area, tris, n: comps.length, rho: area / (4 * h1 * h2) };
  }
  const levels = sp.k.map((K) => clusters(K).map(frame)); log('clusters', levels.map((l) => l.length).join(' / '), 'typical size', levels.map((l) => (l.map((f) => f.h1 * 2).sort((a, b) => a - b)[l.length >> 1]).toFixed(2)).join(' / '), 'm');

  // ---- photograph 36 well-filled clusters of the finest level into the atlas ----
  const { size: AS, cols, rows, gutter, ss } = ATLAS, cell = Math.floor(AS / cols), NT = cols * rows, inner = cell - 2 * gutter;
  const typical = levels[0].map((f) => f.n).sort((a, b) => a - b)[levels[0].length >> 1];
  const cand = levels[0].filter((f) => f.n >= typical * 0.8).sort((a, b) => a.rho - b.rho); const band = cand.slice(Math.floor(cand.length * 0.55), Math.floor(cand.length * 0.93)).sort((a, b) => a.h2 / a.h1 - b.h2 / b.h1);
  const reps = []; for (let i = 0; i < NT; i++) reps.push(band[Math.floor(((i + 0.5) / NT) * band.length)]);
  const atlasRGB = new Uint8Array(AS * AS * 3), atlasA = new Uint8Array(AS * AS), atlasN = new Uint8Array(AS * AS * 3); const tiles = []; let mean = [0, 0, 0];
  // branch triangles by position, to put each cluster's own twigs in its picture
  const BP = branch ? branch.position : null, BI = branch ? branch.index : null;
  reps.forEach((f, ti) => {
    const grow = cell / inner, view = { c: f.c, ex: f.e1, ey: f.e2, ez: f.e3, hx: f.h1 * grow, hy: f.h2 * grow }; const T = new Target(cell * ss, cell * ss);
    drawPrim(T, view, leaves, leafTex, leafA, { tris: f.tris });
    if (branch) { const tw = []; for (let t = 0; t < BI.length / 3; t++) { const a = BI[t * 3] * 3; const x = BP[a] - f.c[0], y = BP[a + 1] - f.c[1], z = BP[a + 2] - f.c[2]; if (Math.abs(x * f.e1[0] + y * f.e1[1] + z * f.e1[2]) < f.h1 && Math.abs(x * f.e2[0] + y * f.e2[1] + z * f.e2[2]) < f.h2 && Math.abs(x * f.e3[0] + y * f.e3[1] + z * f.e3[2]) < f.h3 * 1.15) tw.push(t); } drawPrim(T, view, branch, twigTex, null, { tris: tw }); }
    const d = downsample(T, ss);
    // normals into the card's frame, facing the viewer
    for (let k = 0; k < cell * cell; k++) { let x = d.nrm[k * 3], y = d.nrm[k * 3 + 1], z = d.nrm[k * 3 + 2]; let a = x * f.e1[0] + y * f.e1[1] + z * f.e1[2], b = x * f.e2[0] + y * f.e2[1] + z * f.e2[2], c = x * f.e3[0] + y * f.e3[1] + z * f.e3[2]; if (c < 0) { a = -a; b = -b; c = -c; } const l = Math.hypot(a, b, c) || 1; d.nrm[k * 3] = a / l; d.nrm[k * 3 + 1] = b / l; d.nrm[k * 3 + 2] = Math.max(c / l, 0.25); }
    // tight box around what is opaque, inside the tile's own area
    let x0 = cell, x1 = 0, y0 = cell, y1 = 0, cov = 0; for (let y = gutter; y < cell - gutter; y++) for (let x = gutter; x < cell - gutter; x++) if (d.a[y * cell + x] > 100) { cov++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    x0 = Math.max(gutter, x0 - 1); y0 = Math.max(gutter, y0 - 1); x1 = Math.min(cell - gutter, x1 + 2); y1 = Math.min(cell - gutter, y1 + 2);
    const m = dilate({ w: cell, h: cell, rgb: d.rgb, a: d.a, nrm: d.nrm }, 12); mean = mean.map((v, k) => v + m[k] / NT);
    const ox = (ti % cols) * cell, oy = Math.floor(ti / cols) * cell;
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) { const k = y * cell + x, q = (oy + y) * AS + ox + x; atlasRGB[q * 3] = d.rgb[k * 3]; atlasRGB[q * 3 + 1] = d.rgb[k * 3 + 1]; atlasRGB[q * 3 + 2] = d.rgb[k * 3 + 2]; atlasA[q] = d.a[k]; const nl = Math.hypot(d.nrm[k * 3], d.nrm[k * 3 + 1], d.nrm[k * 3 + 2]); if (nl > 0.1) { atlasN[q * 3] = 127.5 + 127.5 * d.nrm[k * 3] / nl; atlasN[q * 3 + 1] = 127.5 + 127.5 * d.nrm[k * 3 + 1] / nl; atlasN[q * 3 + 2] = 127.5 + 127.5 * d.nrm[k * 3 + 2] / nl; } else { atlasN[q * 3] = 128; atlasN[q * 3 + 1] = 128; atlasN[q * 3 + 2] = 255; } }
    // fractions of the cluster's own rectangle that the trimmed picture covers, and where it sits in the atlas (v up)
    tiles.push({ h1: f.h1, h2: f.h2, rho: f.rho, fx0: (x0 - gutter) / inner, fx1: (x1 - gutter) / inner, fy0: 1 - (y1 - gutter) / inner, fy1: 1 - (y0 - gutter) / inner, u0: (ox + x0) / AS, u1: (ox + x1) / AS, v0: 1 - (oy + y1) / AS, v1: 1 - (oy + y0) / AS, fill: cov / Math.max(1, (x1 - x0) * (y1 - y0)) });
  });
  // unused corners of the atlas (none with a full grid) take the mean leaf colour
  for (let k = 0; k < AS * AS; k++) if (atlasA[k] === 0 && atlasRGB[k * 3] === 0 && atlasRGB[k * 3 + 1] === 0 && atlasRGB[k * 3 + 2] === 0) { atlasRGB[k * 3] = mean[0]; atlasRGB[k * 3 + 1] = mean[1]; atlasRGB[k * 3 + 2] = mean[2]; atlasN[k * 3] = 128; atlasN[k * 3 + 1] = 128; atlasN[k * 3 + 2] = 255; }
  saveImage(path.join(OUT, sp.id + '_leaf.jpg'), AS, AS, atlasRGB, { quality: 4 }); saveImage(path.join(OUT, sp.id + '_alpha.png'), AS, AS, atlasA, { gray: true }); saveImage(path.join(OUT, sp.id + '_leafn.jpg'), AS, AS, atlasN, { quality: 5, scale: AS / 2 });
  saveImage(path.join(OUT, sp.id + '_bark.jpg'), 1024, 1024, barkTex.data, { quality: 4 }); { const n = tex(trunk.material.normal, 1024); saveImage(path.join(OUT, sp.id + '_barkn.jpg'), 1024, 1024, n.data, { quality: 4 }); }
  if (twigTex) saveImage(path.join(OUT, sp.id + '_twig.jpg'), 512, 512, twigTex.data, { quality: 4 });
  log('atlas done, tile fill', (tiles.reduce((s, t) => s + t.fill, 0) / NT).toFixed(2), 'mean leaf colour', mean.map((v) => Math.round(v)).join(','), ((Date.now() - t0) / 1000).toFixed(1) + ' s');

  // ---- build the three levels ----
  const lods = []; const chunks = []; let byteOff = 0; const push = (arr) => { const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength); const pad = (4 - (b.length % 4)) % 4; const o = byteOff; chunks.push(b); if (pad) chunks.push(Buffer.alloc(pad)); byteOff += b.length + pad; return o; };
  for (let L = 0; L < 3; L++) {
    const pos = [], nrm = [], aux = [], uv = [], idx = []; let nvert = 0;
    const vert = (p, n, u, v, kind, ao, wind, phase) => { pos.push(p[0], p[1], p[2]); nrm.push(Math.round(n[0] * 127), Math.round(n[1] * 127), Math.round(n[2] * 127), 0); aux.push(Math.round(clamp(ao, 0, 1) * 255), Math.round(clamp(wind, 0, 1) * 255), kind, Math.round(phase * 255) & 255); uv.push(u, v); return nvert++; };
    // trunk and branches: the scan itself, simplified
    const solid = (prim, target, kind) => { if (!prim || !target) return 0; let I = prim.index;
      if (I.length / 3 > target && kind === 1) { I = MeshoptSimplifier.simplify(prim.index, prim.position, 3, target * 3, 0.08, [])[0]; if (I.length / 3 > target * 1.3) I = MeshoptSimplifier.simplify(prim.index, prim.position, 3, target * 3, 0.08, ['Permissive'])[0]; }
      // branches: thousands of separate twigs. Let the thin ones go and keep the thick ones, as near the budget as an error limit gets
      if (I.length / 3 > target && kind === 2) { let best = null; for (const e of [0.4, 0.28, 0.2, 0.14, 0.1, 0.07, 0.05, 0.035, 0.025, 0.018, 0.012, 0.008]) { const J = MeshoptSimplifier.simplify(prim.index, prim.position, 3, target * 3, e, ['Prune'])[0]; if (J.length / 3 <= target * 1.25 && (!best || J.length > best.length)) best = J; if (J.length / 3 > target * 1.25) break; } I = best || new Uint32Array(0); }
      const map = new Map(); for (let i = 0; i < I.length; i++) { const s = I[i]; let d = map.get(s); if (d === undefined) { const x = prim.position[s * 3], y = prim.position[s * 3 + 1], z = prim.position[s * 3 + 2]; const n = norm([prim.normal[s * 3], prim.normal[s * 3 + 1], prim.normal[s * 3 + 2]]);
          const ao = kind === 1 ? clamp(aoAt(x, y, z) + 0.25 * clamp(1 - y / (crownC[1] - crownR[1] + 0.5), 0, 1), 0, 1) : aoAt(x, y, z);
          d = vert([x, y, z], n, prim.uv[s * 2], 1 - prim.uv[s * 2 + 1], kind, ao, kind === 1 ? 0 : windAt(x, y, z) * 0.85, hash(s) * 0.2); map.set(s, d); } idx.push(d); } return I.length / 3; };
    const nTrunk = solid(trunk, sp.trunk[L], 1), nBranch = solid(branch, sp.branch[L], 2);
    // leaf cards
    let nCards = 0; const card = (f, ea, eb, en, ha, hb, seed) => {
      const want = hb / ha; let best = null, bd = 1e9; for (let q = 0; q < 5; q++) { const t = tiles[Math.floor(hash(seed * 7 + q) * NT)], d = Math.abs(Math.log(want / (t.h2 / t.h1))); if (d < bd) { bd = d; best = t; } }
      const t = best, grow = clamp(Math.sqrt(f.rho / t.rho), 0.8, 1.3) * (L === 0 ? 1 : 1.06); let a = ha * grow, b = hb * grow;
      // a long thin cluster on a squarer picture would smear the leaves along it: the card gives up length instead
      { const tAsp = (t.h2 * (t.fy1 - t.fy0)) / (t.h1 * (t.fx1 - t.fx0)), cAsp = (b * (t.fy1 - t.fy0)) / (a * (t.fx1 - t.fx0)), LIM = 1.45; if (cAsp < tAsp / LIM) a *= cAsp * LIM / tAsp; else if (cAsp > tAsp * LIM) b *= tAsp * LIM / cAsp; }
      const flip = hash(seed * 3 + 1) < 0.5, phase = hash(seed * 5 + 2);
      const outer = dot(ea, [f.c[0], 0, f.c[2]]) >= 0 ? 1 : -1; const base = nvert;
      for (const [fx, fy, u, v] of [[t.fx0, t.fy0, t.u0, t.v0], [t.fx1, t.fy0, t.u1, t.v0], [t.fx1, t.fy1, t.u1, t.v1], [t.fx0, t.fy1, t.u0, t.v1]]) {
        const sx = (flip ? 1 - fx : fx) * 2 - 1, sy = fy * 2 - 1; const p = [f.c[0] + ea[0] * a * sx + eb[0] * b * sy, f.c[1] + ea[1] * a * sx + eb[1] * b * sy, f.c[2] + ea[2] * a * sx + eb[2] * b * sy];
        const cd = crownDir(p[0], p[1], p[2]), n = norm([en[0] * 0.42 + cd[0] * 0.58, en[1] * 0.42 + cd[1] * 0.58, en[2] * 0.42 + cd[2] * 0.58]);
        vert(p, n, u, v, 0, aoAt(p[0], p[1], p[2]), clamp(windAt(p[0], p[1], p[2]) + (sx * outer > 0 ? 0.12 : 0), 0.03, 1), phase); }
      if (flip) idx.push(base, base + 2, base + 1, base, base + 3, base + 2); else idx.push(base, base + 1, base + 2, base, base + 2, base + 3); nCards++; };
    levels[L].forEach((f, i) => { card(f, f.e1, f.e2, f.e3, f.h1, f.h2, i * 2 + L * 100003);
      // a second card across the first where the cluster is thick, so it holds up from every side
      if (L < 2 && f.h3 > f.h2 * (L === 0 ? 0.42 : 0.6)) { let en = f.e2; const outward = [f.c[0] - crownC[0], f.c[1] - crownC[1], f.c[2] - crownC[2]]; if (dot(en, outward) < 0) en = [-en[0], -en[1], -en[2]]; card(f, f.e1, f.e3, en, f.h1, f.h3, i * 2 + 1 + L * 100003); } });
    const P = new Float32Array(pos), N = new Int8Array(nrm), A = new Uint8Array(aux), U = new Float32Array(uv), I = nvert > 65535 ? new Uint32Array(idx) : new Uint16Array(idx);
    lods.push({ verts: nvert, tris: idx.length / 3, trunkTris: nTrunk, branchTris: nBranch, cards: nCards, index32: nvert > 65535, pos: push(P), nrm: push(N), aux: push(A), uv: push(U), idx: push(I), idxCount: idx.length });
    log('level', L, 'triangles', idx.length / 3, '(trunk', nTrunk, 'branches', nBranch, 'cards', nCards + ')', 'vertices', nvert);
  }
  fs.writeFileSync(path.join(OUT, sp.id + '.bin'), Buffer.concat(chunks));

  // ---- far-away stand-in: the whole scan seen from two sides and from above ----
  const IT = IMPOSTOR.tile, iss = IMPOSTOR.ss, H = sp.height, views = [
    { c: [0, H / 2, 0], ex: [1, 0, 0], ey: [0, 1, 0], ez: [0, 0, 1], hx: R, hy: H / 2 },
    { c: [0, H / 2, 0], ex: [0, 0, -1], ey: [0, 1, 0], ez: [1, 0, 0], hx: R, hy: H / 2 },
    { c: [0, H / 2, 0], ex: [1, 0, 0], ey: [0, 0, -1], ez: [0, 1, 0], hx: R, hy: R }];
  const imp = { rgb: new Uint8Array(IT * IT * 9), a: new Uint8Array(IT * IT * 3), n: new Uint8Array(IT * IT * 9) }; let topY = 0, topN = 0;
  views.forEach((view, vi) => { const T = new Target(IT * iss, IT * iss), kind = new Uint8Array(IT * iss * IT * iss);
    drawPrim(T, view, trunk, barkTex, null, { shade: (k) => { kind[k] = 1; } }); if (branch) drawPrim(T, view, branch, twigTex, null, { shade: (k) => { kind[k] = 1; } }); drawPrim(T, view, leaves, leafTex, leafA, { shade: (k) => { kind[k] = 0; } });
    // light each sample the way the game will: crown-shaped normal, darker where little sky reaches
    const W = IT * iss; for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { const k = y * W + x; if (!T.cov[k]) continue; const sx = ((x + 0.5) / W) * 2 - 1, sy = 1 - ((y + 0.5) / W) * 2, d = T.depth[k]; const p = [view.c[0] + view.ex[0] * sx * view.hx + view.ey[0] * sy * view.hy + view.ez[0] * d, view.c[1] + view.ex[1] * sx * view.hx + view.ey[1] * sy * view.hy + view.ez[1] * d, view.c[2] + view.ex[2] * sx * view.hx + view.ey[2] * sy * view.hy + view.ez[2] * d];
      let n = norm([T.nrm[k * 3], T.nrm[k * 3 + 1], T.nrm[k * 3 + 2]]); if (dot(n, view.ez) < 0) n = [-n[0], -n[1], -n[2]]; let ao = aoAt(p[0], p[1], p[2]);
      if (!kind[k]) { const cd = crownDir(p[0], p[1], p[2]); n = norm([n[0] * 0.3 + cd[0] * 0.7, n[1] * 0.3 + cd[1] * 0.7, n[2] * 0.3 + cd[2] * 0.7]); if (vi === 2) { topY += p[1]; topN++; } } else ao = clamp(ao + 0.25 * clamp(1 - p[1] / (crownC[1] - crownR[1] + 0.5), 0, 1), 0, 1);
      T.rgb[k * 3] *= ao; T.rgb[k * 3 + 1] *= ao; T.rgb[k * 3 + 2] *= ao; T.nrm[k * 3] = n[0]; T.nrm[k * 3 + 1] = n[1]; T.nrm[k * 3 + 2] = n[2]; }
    const d = downsample(T, iss); dilate({ w: IT, h: IT, rgb: d.rgb, a: d.a, nrm: d.nrm }, 10);
    for (let k = 0; k < IT * IT; k++) { const q = vi * IT * IT + k; imp.rgb[q * 3] = d.rgb[k * 3]; imp.rgb[q * 3 + 1] = d.rgb[k * 3 + 1]; imp.rgb[q * 3 + 2] = d.rgb[k * 3 + 2]; imp.a[q] = d.a[k]; const l = Math.hypot(d.nrm[k * 3], d.nrm[k * 3 + 1], d.nrm[k * 3 + 2]); const nn = l > 0.05 ? [d.nrm[k * 3] / l, d.nrm[k * 3 + 1] / l, d.nrm[k * 3 + 2] / l] : [0, 1, 0]; imp.n[q * 3] = 127.5 + 127.5 * nn[0]; imp.n[q * 3 + 1] = 127.5 + 127.5 * nn[1]; imp.n[q * 3 + 2] = 127.5 + 127.5 * nn[2]; } });
  fs.writeFileSync(path.join(CACHE, sp.id + '_imp.bin'), Buffer.concat([Buffer.from(imp.rgb.buffer), Buffer.from(imp.a.buffer), Buffer.from(imp.n.buffer)]));
  const meta = { id: sp.id, asset: sp.asset, label: sp.label, height: sp.height, reach: +R.toFixed(3), trunkR: +trunkR.toFixed(3), footR: +footR.toFixed(3), crownC: crownC.map((v) => +v.toFixed(3)), crownR: crownR.map((v) => +v.toFixed(3)), topY: +(topN ? topY / topN : H * 0.7).toFixed(3), leafColor: mean.map((v) => Math.round(v)), bin: sp.id + '.bin', tex: { leaf: sp.id + '_leaf.jpg', alpha: sp.id + '_alpha.png', leafN: sp.id + '_leafn.jpg', bark: sp.id + '_bark.jpg', barkN: sp.id + '_barkn.jpg', twig: twigTex ? sp.id + '_twig.jpg' : null }, lods };
  fs.writeFileSync(path.join(CACHE, sp.id + '.json'), JSON.stringify(meta)); log('done in', ((Date.now() - t0) / 1000).toFixed(1), 's');
}

for (const sp of SPECIES) if (!ONLY.length || ONLY.includes(sp.id)) convert(sp);

// ---- pack every tree's far-away pictures into one sheet and write the index ----
{ const { tile: IT, cols, rows } = IMPOSTOR, W = IT * cols, Hh = IT * rows, rgb = new Uint8Array(W * Hh * 3), a = new Uint8Array(W * Hh), n = new Uint8Array(W * Hh * 3).fill(128); const species = [];
  SPECIES.forEach((sp, si) => { const jf = path.join(CACHE, sp.id + '.json'); if (!fs.existsSync(jf)) return; const meta = JSON.parse(fs.readFileSync(jf, 'utf8')); const buf = fs.readFileSync(path.join(CACHE, sp.id + '_imp.bin')); const n3 = IT * IT * 3; const srgb = buf.subarray(0, n3 * 3), sa = buf.subarray(n3 * 3, n3 * 3 + n3), sn = buf.subarray(n3 * 4);
    meta.imp = []; for (let v = 0; v < 3; v++) { const slot = species.length * 3 + v, ox = (slot % cols) * IT, oy = Math.floor(slot / cols) * IT; for (let y = 0; y < IT; y++) for (let x = 0; x < IT; x++) { const k = v * IT * IT + y * IT + x, q = (oy + y) * W + ox + x; rgb[q * 3] = srgb[k * 3]; rgb[q * 3 + 1] = srgb[k * 3 + 1]; rgb[q * 3 + 2] = srgb[k * 3 + 2]; a[q] = sa[k]; n[q * 3] = sn[k * 3]; n[q * 3 + 1] = sn[k * 3 + 1]; n[q * 3 + 2] = sn[k * 3 + 2]; }
      const e = 0.5 / W; meta.imp.push([ox / W + e, 1 - (oy + IT) / Hh + e, (ox + IT) / W - e, 1 - oy / Hh - e]); }
    species.push(meta); });
  saveImage(path.join(OUT, 'impostors.jpg'), W, Hh, rgb, { quality: 3 }); saveImage(path.join(OUT, 'impostors_a.png'), W, Hh, a, { gray: true }); saveImage(path.join(OUT, 'impostors_n.jpg'), W, Hh, n, { quality: 3 });
  fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({ version: 1, source: 'Poly Haven (CC0)', impostor: { color: 'impostors.jpg', alpha: 'impostors_a.png', normal: 'impostors_n.jpg' }, species }));
  console.log('index.json:', species.map((s) => s.id + ' ' + s.lods.map((l) => l.tris).join('/')).join('  '));
}
