import { Grid, hash, pip, segDist, clamp, run } from '../core.js';
import { KERB } from '../ground.js';
import { C } from './kit.js';

// Decides where every piece of clutter stands. Nothing here makes triangles: it records
// instances and small build jobs per cell, and the circles and capsules that block a bicycle.
const TAU = Math.PI * 2, GY = KERB;
const pick = (arr, h) => arr[Math.min(arr.length - 1, Math.floor(h * arr.length))];
const UMB = [['#c0392b', '#f2efe6'], ['#1f5fa8', '#f2efe6'], ['#1f7a3a', '#f2c21a'], ['#e0661c', '#f2efe6'], ['#c0392b', '#f2c21a'], ['#6a3fa0', '#f2efe6'], ['#1f5fa8', '#e0661c'], ['#d9d6cc', '#d9d6cc']].map((p) => p.map((c) => C(c)));
const TARPS = ['#2456a6', '#2456a6', '#d9a514', '#d2601a', '#2f7d4a', '#b9bcc0', '#1f4f9a'].map((c) => C(c));
const PLASTIC = ['#b3261e', '#1f4f9a', '#e8e4d8', '#2f7d4a', '#6e1f1c', '#d98a1c', '#1c1c1e'].map((c) => C(c));
const RAILC = ['#1f4a32', '#7d8286', '#1c1c1e', '#2a4f8a', '#d9d6cc'].map((c) => C(c));
const DOGS = ['#b08a5a', '#8a6a44', '#2a2623', '#d9cdb8', '#6e5238', '#b89a6c'].map((c) => C(c));
const FLAGS = ['#e0661c', '#f2efe6', '#1f7a3a', '#c0392b', '#f2c21a', '#1f5fa8'].map((c) => C(c));
const BIKEC = ['#161618', '#161618', '#1f4a32', '#22407a', '#6e1f1c', '#5a5d60'].map((c) => C(c));
const GRAIN = ['#d9c9a0', '#c98a2e', '#9a2a1a', '#e9e2cc', '#7a5a2a', '#b8a03a'].map((c) => C(c));

export function placeAll(E) { return run(placeSteps(E)); }
// the same in steps (it yields after every road and between its parts), so a city tile can be dressed over many frames
export function* placeSteps(E) {
  const { city, roads, bld, trees, inst, job, solidC, solidS, R, prints } = E; const P = { x: 0, z: 0, dx: 0, dz: 0 }, Q = { x: 0, z: 0, dx: 0, dz: 0 };

  const laps = {}; let lapT = performance.now(); const lap = (n) => { const t = performance.now(); laps[n] = Math.round(t - lapT); lapT = t; };
  // ---------- look-ups ----------
  const rg = new Grid(16); for (const r of roads.list) { const hw = r.w / 2 + 4.5; for (let s = 0; s + 3 < r.p.length; s += 2) { const ax = r.p[s], az = r.p[s + 1], bx = r.p[s + 2], bz = r.p[s + 3]; rg.add({ r, ax, az, bx, bz }, Math.min(ax, bx) - hw, Math.min(az, bz) - hw, Math.max(ax, bx) + hw, Math.max(az, bz) + hw); } }
  // distance to the nearest carriageway edge, negative on the road, capped at 4.5
  const clear = (x, z, skip = null) => { let best = 4.5; for (const it of rg.at(x, z)) { if (it.r === skip) continue; const d = segDist(x, z, it.ax, it.az, it.bx, it.bz) - it.r.w / 2; if (d < best) best = d; } return best; };
  yield 'p0a';
  const metroLines = (city.metro && city.metro.lines) || []; const mg = new Grid(32); for (const l of metroLines) for (let i = 0; i + 3 < l.length; i += 2) mg.add([l[i], l[i + 1], l[i + 2], l[i + 3]], Math.min(l[i], l[i + 2]) - 40, Math.min(l[i + 1], l[i + 3]) - 40, Math.max(l[i], l[i + 2]) + 40, Math.max(l[i + 1], l[i + 3]) + 40);
  const metroDist = (x, z) => { let b = 99; for (const s of mg.at(x, z)) b = Math.min(b, segDist(x, z, s[0], s[1], s[2], s[3])); return b; };
  const bg = new Grid(16), blds = [];
  const addB = (b, bi) => { const n = b.p.length / 2; if (n < 3) return; const ring = Float32Array.from(b.p, (v) => v / 100); let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9, cx = 0, cz = 0; for (let i = 0; i < n; i++) { const x = ring[i * 2], z = ring[i * 2 + 1]; cx += x; cz += z; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } cx /= n; cz /= n;
    const m = b.m || (b.k === 8 && metroDist(cx, cz) < 38 ? 6.4 : 0); if (m >= 2.5 || b.k === 6) return; const o = { ring, bb: [x0, z0, x1, z1], h: b.h, k: b.k, bi, cx, cz }; blds[bi] = o; bg.add(o, x0 - 3, z0 - 3, x1 + 3, z1 + 3); };
  for (let bi = 0; bi < city.buildings.length; bi++) { if ((bi & 255) === 255) yield 'p0b'; addB(city.buildings[bi], bi); }
  yield 'p0c';
  const inBld = (x, z, pad = 0) => { for (const b of bg.at(x, z)) { const bb = b.bb; if (x < bb[0] - pad || x > bb[2] + pad || z < bb[1] - pad || z > bb[3] + pad) continue; const rr = b.ring, n = rr.length; if (pip(rr, x, z)) return b; if (pad > 0) for (let i = 0, j = n - 2; i < n; j = i, i += 2) if (segDist(x, z, rr[j], rr[j + 1], rr[i], rr[i + 1]) < pad) return b; } return null; };
  const bldNear = (x, z, rad) => { for (let ox = -rad; ox <= rad; ox += 16) for (let oz = -rad; oz <= rad; oz += 16) for (const b of bg.at(x + ox, z + oz)) { const bb = b.bb; if (x > bb[0] - rad && x < bb[2] + rad && z > bb[1] - rad && z < bb[3] + rad) return true; } return false; };
  const tg = new Grid(8), treeList = []; if (trees && trees.grid && trees.grid.m) { const seen = new Set(); for (const l of trees.grid.m.values()) for (const t of l) if (!seen.has(t)) { seen.add(t); treeList.push(t); tg.add(t, t.x - t.r - 2, t.z - t.r - 2, t.x + t.r + 2, t.z + t.r + 2); } }
  yield 'p0d';
  const nearTree = (x, z, r) => { for (const t of tg.at(x, z)) if (Math.hypot(t.x - x, t.z - z) < t.r + r) return t; return null; };
  const occ = new Grid(8);
  const DK = roads.decks || null; const blocked = (x, z, r) => { if (DK && DK.covers(x, z, r + 0.9)) return true; /* under or on a flyover */ for (const o of occ.at(x, z)) if (Math.hypot(o.x - x, o.z - z) < o.r + r) return true; return false; };
  const claim = (x, z, r, solid = true) => { occ.add({ x, z, r }, x - r - 2.2, z - r - 2.2, x + r + 2.2, z + r + 2.2); if (solid) solidC(x, z, r); };
  const claimSeg = (ax, az, bx, bz, r, solid = true) => { const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / 1.0)); for (let i = 0; i <= n; i++) { const t = i / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t; occ.add({ x, z, r }, x - r - 2.2, z - r - 2.2, x + r + 2.2, z + r + 2.2); } if (solid) solidS(ax, az, bx, bz, r); };
  // a spot off the road, outside buildings, not on a tree or anything already placed
  const free = (x, z, r, bpad = 0.15, kerb = 0.15) => clear(x, z) >= r * 0.6 + kerb && !inBld(x, z, r * 0.7 + bpad) && !blocked(x, z, r) && !nearTree(x, z, r * 0.8);
  const jdist = new Map(); const J = (r) => { let l = jdist.get(r); if (!l) { l = []; for (let i = 0; i < r.j.length; i += 2) l.push(r.cum[r.j[i]], r.j[i + 1]); jdist.set(r, l); } return l; };
  const nearJ = (r, s, pad = 0) => { const l = J(r); for (let i = 0; i < l.length; i += 2) if (Math.abs(s - l[i]) < l[i + 1] + pad) return true; return false; };
  const pointGrid = (arr, size) => { const g = new Grid(size); for (let i = 0; i < arr.length; i += 2) g.add([arr[i], arr[i + 1]], arr[i] - size, arr[i + 1] - size, arr[i] + size, arr[i + 1] + size); return (x, z, d) => { for (const p of g.at(x, z)) if (Math.hypot(p[0] - x, p[1] - z) < d) return true; return false; }; };
  const T = city.things; const nearCrossing = pointGrid(T.crossing, 12), nearBus = pointGrid(T.busstop, 16);
  // how many shops and eating places the map records within about 48 m (a blurred count grid)
  const BC = 16, RX = E.rect || { x0: -2048, z0: -2048, x1: 2048, z1: 2048 }, bx0 = RX.x0 - 64, bz0 = RX.z0 - 64, bw = Math.ceil((Math.max(RX.x1 - RX.x0, RX.z1 - RX.z0) + 128) / BC), raw = new Float32Array(bw * bw), dens = new Float32Array(bw * bw); const tmp = [];
  for (const p of city.places) { if (p[2] === 'office' || p[2] === 'bank') continue; const i = Math.floor((p[0] - bx0) / BC), j = Math.floor((p[1] - bz0) / BC); if (i >= 0 && j >= 0 && i < bw && j < bw) raw[j * bw + i]++; }
  { const t = new Float32Array(bw * bw); for (let j = 0; j < bw; j++) for (let i = 0; i < bw; i++) { let a = 0; for (let k = -3; k <= 3; k++) { const q = i + k; if (q >= 0 && q < bw) a += raw[j * bw + q]; } t[j * bw + i] = a; } for (let j = 0; j < bw; j++) for (let i = 0; i < bw; i++) { let a = 0; for (let k = -3; k <= 3; k++) { const q = j + k; if (q >= 0 && q < bw) a += t[q * bw + i]; } dens[j * bw + i] = a * 0.62; } }
  const busy = (x, z) => { const i = Math.floor((x - bx0) / BC), j = Math.floor((z - bz0) / BC); return i >= 0 && j >= 0 && i < bw && j < bw ? dens[j * bw + i] : 0; };
  const yawZ = (tx, tz) => Math.atan2(tx, tz), yawX = (tx, tz) => Math.atan2(-tz, tx);

  // ---------- what the other modules already put on the kerb (kept clear, not ours to draw) ----------
  for (const r of roads.list) { yield 'p1'; if (r.k > 2 || r.len < 30) continue; let side = hash(r.i) < 0.5 ? 1 : -1; for (let s = 12 + hash(r.i * 3) * 10; s < r.len; s += 34) { roads.at(r, s, side * (r.w / 2 + 0.55), P); claim(P.x, P.z, 0.22, false); if (!r.ow) side = -side; } }
  if (T.lamp) for (let i = 0; i < T.lamp.length; i += 2) claim(T.lamp[i], T.lamp[i + 1], 0.25, false);
  for (let i = 0; i < T.signal.length; i += 2) { const n = roads.nearest(T.signal[i], T.signal[i + 1], 12, (r) => r.k <= 3); if (n) claim(n.px + n.dz * (n.r.w / 2 + 0.5), n.pz - n.dx * (n.r.w / 2 + 0.5), 0.3, false); }
  for (let i = 0; i < T.busstop.length; i += 2) { const n = roads.nearest(T.busstop[i], T.busstop[i + 1], 16, (r) => r.k <= 3); if (!n) continue; const side = (T.busstop[i] - n.px) * n.dz + (T.busstop[i + 1] - n.pz) * -n.dx >= 0 ? 1 : -1; const cx = n.px + n.dz * side * (n.r.w / 2 + 1.5), cz = n.pz - n.dx * side * (n.r.w / 2 + 1.5); for (const o of [-2, 0, 2]) claim(cx + n.dx * o, cz + n.dz * o, 1.3, false); }

  lap('before1'); yield 'p2';
  // =====================================================================================
  // 1. compound walls and fences from the map
  // =====================================================================================
  const WALLC = [[0.86, 0.84, 0.78], [0.9, 0.86, 0.74], [0.8, 0.8, 0.78], [0.88, 0.8, 0.7], [0.82, 0.86, 0.84], [0.93, 0.91, 0.86]];
  const wallBox = (g, ax, az, bx, bz, th, y0, y1, col, capOnly = false) => { const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1, nx = dz / L, nz = -dx / L, h = th / 2; const u0 = (ax + az) * 0.7, u1 = u0 + L;
    const face = (p, q, n, ya, yb, ua, ub) => { const a = g.v({ position: [p[0], ya, p[1]], normal: n, uv: [ua, ya - GY], color: col }), b = g.v({ position: [q[0], ya, q[1]], normal: n, uv: [ub, ya - GY], color: col }), c = g.v({ position: [q[0], yb, q[1]], normal: n, uv: [ub, yb - GY], color: col }), d = g.v({ position: [p[0], yb, p[1]], normal: n, uv: [ua, yb - GY], color: col }); g.quad(a, b, c, d); };
    const A1 = [ax + nx * h, az + nz * h], B1 = [bx + nx * h, bz + nz * h], A2 = [ax - nx * h, az - nz * h], B2 = [bx - nx * h, bz - nz * h];
    face(B1, A1, [nx, 0, nz], y0, y1, u1, u0); face(A2, B2, [-nx, 0, -nz], y0, y1, u0, u1); face(A1, A2, [-dx / L, 0, -dz / L], y0, y1, 0, th); face(B2, B1, [dx / L, 0, dz / L], y0, y1, 0, th);
    const a = g.v({ position: [A1[0], y1, A1[1]], normal: [0, 1, 0], uv: [u0, y1 - GY], color: col }), b = g.v({ position: [B1[0], y1, B1[1]], normal: [0, 1, 0], uv: [u1, y1 - GY], color: col }), c = g.v({ position: [B2[0], y1, B2[1]], normal: [0, 1, 0], uv: [u1, y1 - GY + th], color: col }), d = g.v({ position: [A2[0], y1, A2[1]], normal: [0, 1, 0], uv: [u0, y1 - GY + th], color: col }); g.quad(a, d, c, b);
    if (capOnly) { const e = g.v({ position: [A1[0], y0, A1[1]], normal: [0, -1, 0], uv: [u0, 0], color: col }), f = g.v({ position: [B1[0], y0, B1[1]], normal: [0, -1, 0], uv: [u1, 0], color: col }), gg = g.v({ position: [B2[0], y0, B2[1]], normal: [0, -1, 0], uv: [u1, th], color: col }), hh = g.v({ position: [A2[0], y0, A2[1]], normal: [0, -1, 0], uv: [u0, th], color: col }); g.quad(e, f, gg, hh); } };
  const pillar = (g, x, z, dx, dz, w, y1, col) => { wallBox(g, x - dx * w / 2, z - dz * w / 2, x + dx * w / 2, z + dz * w / 2, w, GY, y1, col); wallBox(g, x - dx * (w / 2 + 0.05), z - dz * (w / 2 + 0.05), x + dx * (w / 2 + 0.05), z + dz * (w / 2 + 0.05), w + 0.1, y1, y1 + 0.09, [col[0] * 0.9, col[1] * 0.9, col[2] * 0.9], true); };
  // one straight run of wall (or fence) between two points; `ends` = [gate pillar at a, gate pillar at b]
  const wallRun = (ax, az, bx, bz, H, col, fence, ends, seed) => { const L = Math.hypot(bx - ax, bz - az); if (L < 0.6) return; const dx = (bx - ax) / L, dz = (bz - az) / L; claimSeg(ax, az, bx, bz, 0.2);
    job(0, (ax + bx) / 2, (az + bz) / 2, (c) => { const g = c.wall, cap = [col[0] * 0.88, col[1] * 0.88, col[2] * 0.88];
      if (!fence) { wallBox(g, ax, az, bx, bz, 0.23, GY, GY + H, col); wallBox(g, ax - dx * 0.02, az - dz * 0.02, bx + dx * 0.02, bz + dz * 0.02, 0.34, GY + H, GY + H + 0.08, cap, true); const n = Math.max(1, Math.round(L / 3.3)); for (let i = 0; i <= n; i++) { if ((i === 0 && ends[0]) || (i === n && ends[1])) continue; const t = i / n; pillar(g, ax + (bx - ax) * t, az + (bz - az) * t, dx, dz, 0.36, GY + H + 0.16, col); } }
      else { wallBox(g, ax, az, bx, bz, 0.25, GY, GY + 0.5, col); wallBox(g, ax, az, bx, bz, 0.31, GY + 0.5, GY + 0.56, cap, true); const n = Math.max(1, Math.round(L / 2.4)), tint = RAILC[Math.floor(hash(seed) * 3)]; const a = yawX(dx, dz);
        for (let i = 0; i < n; i++) { const t0 = i / n, t1 = (i + 1) / n, x0 = ax + (bx - ax) * t0, z0 = az + (bz - az) * t0, x1 = ax + (bx - ax) * t1, z1 = az + (bz - az) * t1; c.solid.quad([x0, GY + 0.56, z0], [x1, GY + 0.56, z1], [x1, GY + 1.85, z1], [x0, GY + 1.85, z0], seed % 2 ? R.fence : R.rail, tint, 0.55, 0.5, true); }
        for (let i = 0; i <= n; i++) { const t = i / n; c.stamp('railPost', ax + (bx - ax) * t, GY + 0.56, az + (bz - az) * t, a, 1.2, tint); } }
      for (const [on, x, z, sg] of [[ends[0], ax, az, -1], [ends[1], bx, bz, 1]]) if (on) { pillar(g, x, z, dx, dz, 0.5, GY + Math.max(H, 1.9) + 0.45, col); const gx = x + dx * sg * 0.3, gz = z + dz * sg * 0.3, ox = dz * 0.92 + dx * sg * 0.38, oz = -dx * 0.92 + dz * sg * 0.38; c.solid.quad([gx, GY + 0.12, gz], [gx + ox * 1.7, GY + 0.12, gz + oz * 1.7], [gx + ox * 1.7, GY + 1.8, gz + oz * 1.7], [gx, GY + 1.8, gz], R.rail, [0.05, 0.06, 0.07], 0.5, 0.6, true); } }); };
  let wallLen = 0, gates = 0;
  city.walls.forEach((w, wi) => { const p = w.p, fence = w.k === 1, H = fence ? 1.85 : 1.8 + hash(wi * 7 + 1) * 0.4, col = fence ? [0.8, 0.79, 0.76] : WALLC[Math.floor(hash(wi * 13 + 5) * WALLC.length)];
    for (let i = 0; i + 3 < p.length; i += 2) { const ax = p[i] / 100, az = p[i + 1] / 100, bx = p[i + 2] / 100, bz = p[i + 3] / 100, L = Math.hypot(bx - ax, bz - az); if (L < 0.8) continue; const dx = (bx - ax) / L, dz = (bz - az) / L;
      // walk the edge in half-metre steps; keep the stretches that are off the road and outside buildings.
      // where a road cuts through, the wall ends in a gate pillar
      const st = 0.5, n = Math.ceil(L / st); let run = -1, gateA = false, prevBad = 0;
      const emit = (k0, k1, gA, gB) => { const a0 = k0 * st, a1 = Math.min(L, k1 * st); if (a1 - a0 < 0.9) return; wallRun(ax + dx * a0, az + dz * a0, ax + dx * a1, az + dz * a1, H, col, fence, [gA, gB], wi * 131 + i); wallLen += a1 - a0; gates += (gA ? 1 : 0) + (gB ? 1 : 0); };
      for (let k = 0; k <= n; k++) { const t = Math.min(L, k * st), x = ax + dx * t, z = az + dz * t; const bad = clear(x, z) < 0.45 ? 1 : inBld(x, z, 0.25) ? 2 : 0; if (!bad) { if (run < 0) { run = k; gateA = prevBad === 1; } } else if (run >= 0) { emit(run, k - 1, gateA, bad === 1); run = -1; } prevBad = bad; }
      if (run >= 0) emit(run, n, gateA, false); } });

  lap('before2'); yield 'p3';
  // =====================================================================================
  // 2. medians between the two carriageways of a divided road
  // =====================================================================================
  let medianLen = 0; const oppo = (r) => (q) => q !== r && q.ow && q.k <= 1 && q.name === r.name;
  for (const r of roads.list) { yield 'p4'; if (r.h || !r.ow || r.k > 1 || !r.name || r.len < 30) continue; const f = oppo(r), tint = RAILC[Math.floor(hash(r.name.length * 31 + r.name.charCodeAt(0)) * RAILC.length)]; let prev = null, runLen = 0;
    const endRun = () => { if (prev && runLen > 3) inst(0, 'medianEnd', prev.x, prev.y, prev.z, 0); prev = null; runLen = 0; };
    for (let s = 1; s < r.len; s += 2) { roads.at(r, s, 0, P); const rx = -P.dz, rz = P.dx; const n = roads.nearest(P.x + rx * (r.w / 2 + 1), P.z + rz * (r.w / 2 + 1), 26, f);
      if (!n || n.r.i < r.i || n.dx * P.dx + n.dz * P.dz > -0.75) { endRun(); continue; } const ox = n.px - P.x, oz = n.pz - P.z, d = ox * rx + oz * rz; if (d < 3 || Math.abs(ox * P.dx + oz * P.dz) > 6) { endRun(); continue; }
      const gap = d - r.w / 2 - n.r.w / 2; if (gap > 9 || gap < -1.2) { endRun(); continue; } const mo = r.w / 2 + gap / 2, mx = P.x + rx * mo, mz = P.z + rz * mo;
      const wide = gap >= 1.5, hw = wide ? 0.5 : 0.24, cl = clear(mx, mz), onRoad = cl < 0;
      if (nearJ(r, s, 1.5) || nearCrossing(mx, mz, 4.5) || metroDist(mx, mz) < 2.6 || inBld(mx, mz, 0.6) || nearTree(mx, mz, 0.5) || (!onRoad && wide && cl < hw) || (onRoad && gap > 0.5)) { endRun(); continue; }
      const y = onRoad ? 0 : GY - 0.02, cur = { x: mx, y, z: mz };
      if (prev) { const L = Math.hypot(mx - prev.x, mz - prev.z); if (L > 1.2 && L < 3.2) { if (runLen === 0) inst(0, 'medianEnd', prev.x, prev.y, prev.z, 0); inst(0, wide ? 'medianPlant' : 'medianRail', prev.x, prev.y, prev.z, yawX(mx - prev.x, mz - prev.z), 1, tint, null, L / 2); claimSeg(prev.x, prev.z, mx, mz, hw); medianLen += L; runLen += L; } else { endRun(); } }
      prev = cur; }
    endRun(); }

  lap('before3'); yield 'p5';
  // =====================================================================================
  // 3. utility poles, transformers and the wires between them
  // =====================================================================================
  const poles = [], spans = [], pgrid = new Grid(40), runs = [];
  const W3 = (p, lx, ly, lz) => [p.x + lx * p.c + lz * p.s, GY + ly, p.z - lx * p.s + lz * p.c];
  const conPts = (p) => (p.type ? [0, 1, 2, 3].map((i) => W3(p, 0.26, 7.85 - i * 0.3, 0)) : [-0.65, -0.25, 0.25, 0.65].map((x) => W3(p, x, 8.35, 0.1)));
  const clampPt = (p) => (p.type ? W3(p, 0.13, 5.69, 0) : W3(p, 0.18, 5.89, 0));
  const crossesBld = (ax, az, bx, bz) => { const L = Math.hypot(bx - ax, bz - az), n = Math.max(3, Math.ceil(L / 2.5)); for (let i = 1; i < n; i++) { const t = i / n; if (inBld(ax + (bx - ax) * t, az + (bz - az) * t, 0)) return true; } return false; };
  for (const r of roads.list) { yield 'p6';
    if (r.k < 2 || r.k > 5 || r.sett || r.len < (r.k === 5 ? 45 : 26) || r.w < 3) continue;
    const type = r.k >= 4 || hash(r.i * 13 + 2) < 0.26 ? 1 : 0, off = r.w / 2 + 0.42, side = hash(r.i * 7 + 3) < 0.5 ? 1 : -1; let prev = null, s = 4 + hash(r.i * 3 + 1) * 12; const run = [];
    while (s < r.len - 1.5) { let got = null;
      for (const ds of [0, 2.5, -2.5, 5, -5]) { const ss = s + ds; if (ss < 1.5 || ss > r.len - 1.5) continue; for (const sd of [side, -side]) { roads.at(r, ss, sd * off, P); if (clear(P.x, P.z) < 0.25 || inBld(P.x, P.z, 0.45) || blocked(P.x, P.z, 0.3) || nearTree(P.x, P.z, 0.3)) continue; const a = Math.atan2(-sd * P.dx, -sd * P.dz); got = { x: P.x, z: P.z, a, c: Math.cos(a), s: Math.sin(a), type, r, sd, dx: P.dx, dz: P.dz, i: poles.length, run: r.i, links: 0 }; break; } if (got) break; }
      if (got && !bldNear(got.x, got.z, 24)) got = null;
      if (!got) { prev = null; s += 14; continue; }
      poles.push(got); run.push(got); pgrid.add(got, got.x, got.z, got.x, got.z); claim(got.x, got.z, 0.2); inst(1, type ? 'poleB' : 'poleA', got.x, GY, got.z, got.a);
      const h1 = hash(got.i * 7 + 11), h2 = hash(got.i * 13 + 3), h3 = hash(got.i * 29 + 7); if (r.k >= 3 && h1 < 0.5) inst(1, 'poleLight', got.x, GY - (type ? 0.25 : 0), got.z, got.a); if (h2 < 0.62) inst(1, 'poleCoil', got.x, GY - (type ? 0.2 : 0), got.z, got.a + (type ? 0 : 0)); if (h3 < 0.22) inst(1, 'poleBox', got.x, GY, got.z, got.a); else if (h3 < 0.5) inst(1, 'poleSplice', got.x, GY - (type ? 0.2 : 0), got.z, got.a);
      if (prev && Math.hypot(prev.x - got.x, prev.z - got.z) < 48 && !crossesBld(prev.x, prev.z, got.x, got.z)) spans.push([prev, got, 0]);
      prev = got; s += 26 + hash(r.i * 31 + got.i) * 9; }
    if (run.length) runs.push(run);
  }
  // tie the end of each run to a neighbouring street's pole, so the lines form a net
  const linked = new Set(); for (const [a, b] of spans) linked.add(a.i + ',' + b.i);
  for (const run of runs) for (const e of [run[0], run[run.length - 1]]) { if (e.links) continue; let best = null, bd = 42; for (const q of pgrid.near(e.x, e.z, 42, tmp)) { if (q.run === e.run || q.links > 1) continue; const d = Math.hypot(q.x - e.x, q.z - e.z); if (d > 5 && d < bd && !linked.has(e.i + ',' + q.i) && !linked.has(q.i + ',' + e.i)) { bd = d; best = q; } } if (best && !crossesBld(e.x, e.z, best.x, best.z)) { spans.push([e, best, 1]); linked.add(e.i + ',' + best.i); e.links++; best.links++; } }
  for (const [A, B, thin] of spans) { const L = Math.hypot(B.x - A.x, B.z - A.z), sd = hash(A.i * 977 + B.i * 131);
    job(1, (A.x + B.x) / 2, (A.z + B.z) / 2, (c) => { const w = c.wire; let ca = conPts(A), cb = conPts(B); if (!A.type && !B.type && A.c * B.c + A.s * B.s < 0) cb = cb.slice().reverse();
      const nc = thin ? 2 : 4; for (let i = 0; i < nc; i++) w.cable(ca[i][0], ca[i][1], ca[i][2], cb[i][0], cb[i][1], cb[i][2], L * 0.012 + 0.05 + hash(A.i + i * 7) * 0.1, 0.009, 6, 3, 60);
      const pa = clampPt(A), pb = clampPt(B), sag = L * (0.026 + sd * 0.022) + 0.12; w.cable(pa[0], pa[1], pa[2], pb[0], pb[1], pb[2], sag, thin ? 0.028 : 0.05, 12, 6, 7);
      const n = (thin ? 2 : 4) + Math.floor(hash(A.i * 3 + B.i) * 5); for (let i = 0; i < n; i++) { const h1 = hash(A.i * 17 + i * 5 + 1), h2 = hash(B.i * 29 + i * 3 + 2); w.cable(pa[0], pa[1] + (h1 - 0.5) * 0.4, pa[2], pb[0], pb[1] + (h2 - 0.5) * 0.4, pb[2], sag * (0.65 + h1 * 1.0) + (i === 0 && h2 < 0.35 ? 0.6 : 0), 0.013 + h2 * 0.014, 10, 3, 8, (h1 - 0.5) * 0.45); }
      // a second, lower bundle on some spans, and a coil of slack tied on mid-way
      if (!thin && sd > 0.45) w.cable(pa[0], pa[1] - 0.55, pa[2], pb[0], pb[1] - 0.6, pb[2], sag * 1.15, 0.032, 12, 5, 8, 0.1);
      if (!thin && sd > 0.3 && sd < 0.75) { const t = 0.25 + sd * 0.5, k = 4 * t * (1 - t), cx = pa[0] + (pb[0] - pa[0]) * t, cy = pa[1] + (pb[1] - pa[1]) * t - sag * k, cz = pa[2] + (pb[2] - pa[2]) * t, ux = (pb[0] - pa[0]) / L, uz = (pb[2] - pa[2]) / L; const ring = new Float32Array(13 * 3); for (let q = 0; q <= 12; q++) { const a = (q / 12) * TAU; ring[q * 3] = cx + ux * Math.cos(a) * 0.24; ring[q * 3 + 1] = cy - 0.27 + Math.sin(a) * 0.27; ring[q * 3 + 2] = cz + uz * Math.cos(a) * 0.24; } w.path(ring, 0.022, 4, 7); for (let q = 0; q <= 12; q++) { ring[q * 3 + 1] -= 0.04; ring[q * 3] += uz * 0.03; ring[q * 3 + 2] -= ux * 0.03; } w.path(ring, 0.018, 3, 9); }
      // crows on the top conductor
      if (!thin && sd < 0.16) { const k = 1 + Math.floor(sd * 20); const sg = L * 0.012 + 0.05 + hash(A.i) * 0.1; for (let i = 0; i < k; i++) { const t = 0.3 + hash(A.i * 5 + i * 3) * 0.4 + i * 0.012, kk = 4 * t * (1 - t); c.stamp('crow', ca[0][0] + (cb[0][0] - ca[0][0]) * t, ca[0][1] + (cb[0][1] - ca[0][1]) * t - sg * kk + 0.008, ca[0][2] + (cb[0][2] - ca[0][2]) * t, yawX(-(B.z - A.z), B.x - A.x) + (hash(i + A.i) < 0.5 ? Math.PI : 0)); } } }); }
  // drops from each pole to the nearest walls, a few strings of flags, and the odd transformer
  // (worked out when a cell is first drawn, since they block nothing: the counts grow as cells are built)
  E.counts._drops = 0; E.counts._flagStrings = 0; let nTrans = 0;
  for (const p of poles) { job(1, p.x, p.z, (c) => { const cand = [], seen = new Set();
    for (let gx = -1; gx <= 1; gx++) for (let gz = -1; gz <= 1; gz++) for (const b of bg.at(p.x + gx * 16, p.z + gz * 16)) { if (seen.has(b) || b.h < 3) continue; seen.add(b); let bd = 19, qx = 0, qz = 0; const rr = b.ring, n = rr.length; for (let i = 0, j = n - 2; i < n; j = i, i += 2) { const ax = rr[j], az = rr[j + 1], dx = rr[i] - ax, dz = rr[i + 1] - az, l2 = dx * dx + dz * dz || 1, t = clamp(((p.x - ax) * dx + (p.z - az) * dz) / l2, 0.08, 0.92), x = ax + dx * t, z = az + dz * t, d = Math.hypot(x - p.x, z - p.z); if (d < bd) { bd = d; qx = x; qz = z; } } if (bd < 19 && bd > 2.2) cand.push({ b, x: qx, z: qz, d: bd }); }
    cand.sort((a, b) => a.d - b.d); const list = [];
    for (let i = 0; i < cand.length && list.length < 3; i++) { const cnd = cand[i]; if (hash(p.i * 41 + i * 7) > 0.8) continue; const ex = cnd.x + ((p.x - cnd.x) / cnd.d) * 0.06, ez = cnd.z + ((p.z - cnd.z) / cnd.d) * 0.06; let ok = true; for (const t of [0.25, 0.5, 0.75, 0.93]) if (inBld(p.x + (ex - p.x) * t, p.z + (ez - p.z) * t, 0)) { ok = false; break; } if (!ok) continue; list.push([ex, ez, GY + Math.min(cnd.b.h - 0.35, 3.3 + hash(p.i * 5 + i) * 2.8), cnd.d]); }
    { if (!p.counted) E.counts._drops += list.length; list.forEach((d, i) => { const from = i === 0 ? W3(p, p.type ? 0.26 : 0.25, p.type ? 7.25 : 8.3, p.type ? 0 : 0.1) : clampPt(p); c.wire.cable(from[0], from[1] - (i ? 0.05 * i : 0), from[2], d[0], d[2], d[1], 0.035 * d[3] + 0.12 + hash(p.i + i) * 0.2, i === 0 ? 0.009 : 0.012, 7, 3, 10); if (i && hash(p.i * 3 + i) < 0.4) c.wire.cable(from[0], from[1] - 0.12, from[2], d[0], d[2] - 0.25, d[1], 0.05 * d[3] + 0.25, 0.01, 7, 3, 12, 0.15); }); }
    // bunting across a narrow street
    if (p.r.k >= 3 && p.r.w <= 8 && hash(p.i * 53 + 9) < 0.05) { const tx = p.c, tz = -p.s; const far = cand.find((cd) => (cd.x - p.x) * tx + (cd.z - p.z) * tz > p.r.w + 1.2 && cd.d < 17 && cd.b.h > 5.2); if (far) { if (!p.counted) E.counts._flagStrings++; const a = W3(p, 0.1, 5.3, 0), yb = GY + Math.min(far.b.h - 0.3, 5.4), L = far.d, sag = 0.05 * L + 0.15; const ux = (far.x - p.x) / L, uz = (far.z - p.z) / L;
      { c.wire.cable(a[0], a[1], a[2], far.x, yb, far.z, sag, 0.006, 10, 3, 40); const n = Math.floor(L / 0.36); for (let i = 1; i < n; i++) { const t = i / n, k = 4 * t * (1 - t), x = a[0] + (far.x - a[0]) * t, y = a[1] + (yb - a[1]) * t - sag * k, z = a[2] + (far.z - a[2]) * t; const sw = (hash(i * 3 + p.i) - 0.5) * 0.05; c.solid.quad([x - ux * 0.11, y, z - uz * 0.11], [x + ux * 0.11, y, z + uz * 0.11], [x + ux * 0.015 + uz * sw, y - 0.3, z + uz * 0.015 - ux * sw], [x - ux * 0.015 + uz * sw, y - 0.3, z - uz * 0.015 - ux * sw], R.tarp, FLAGS[(i + p.i) % FLAGS.length], 0.8, 0, true); } } } } p.counted = true; });
    if (p.type === 0 && p.r.k <= 3 && hash(p.i * 61 + 17) < 0.06) { const tx = p.x + p.dx * 3.6, tz = p.z + p.dz * 3.6; let ok = true; for (const o of [-1.25, 0, 1.25]) { const x = tx + p.dx * o, z = tz + p.dz * o; if (clear(x, z) < 0.3 || inBld(x, z, 0.75) || blocked(x, z, 0.45) || nearTree(x, z, 0.4)) ok = false; }
      if (ok) { nTrans++; const ta = Math.atan2(-p.sd * p.dx, -p.sd * p.dz); const tr = { x: tx, z: tz, c: Math.cos(ta), s: Math.sin(ta) }; inst(1, 'transformer', tx, GY, tz, ta); for (const o of [-1.2, 1.2]) { const q = W3(tr, 0, 0, o); claim(q[0], q[2], 0.3); } const bx = W3(tr, 0.3, 0, 0); claim(bx[0], bx[2], 0.5);
        job(1, tx, tz, (c) => { const ca = conPts(p); [-0.99, 0, 0.99].forEach((zz, i) => { const q = W3(tr, 0, 8.33, zz); c.wire.cable(ca[i][0], ca[i][1], ca[i][2], q[0], q[1], q[2], 0.12, 0.009, 4, 3, 60); }); }); } } }

  lap('before4'); yield 'p7';
  // =====================================================================================
  // 4. mapped bins, benches and bollards; bollards along paved streets
  // =====================================================================================
  let nBins = 0, nBench = 0, nBoll = 0;
  const putBin = (x, z, face, h) => { if (!free(x, z, 0.5)) return false; const twin = h < 0.6; inst(1, twin ? 'binTwin' : 'binWheelie', x, GY, z, face + (twin ? 0 : (h - 0.8) * 0.6)); claim(x, z, twin ? 0.55 : 0.4); nBins++; if (h > 0.45) lit.push([x + Math.cos(h * 40) * 0.7, z + Math.sin(h * 40) * 0.7, 1.5]); return true; };
  const lit = []; // extra litter spots: [x, z, size]
  for (let i = 0; i < T.bin.length; i += 2) { let x = T.bin[i], z = T.bin[i + 1]; const n = roads.nearest(x, z, 14, (r) => r.k <= 4); let face = hash(i) * TAU; if (n) { const sd = (x - n.px) * n.dz - (z - n.pz) * n.dx >= 0 ? 1 : -1; if (clear(x, z) < 0.5) { x = n.px + n.dz * sd * (n.r.w / 2 + 0.6); z = n.pz - n.dx * sd * (n.r.w / 2 + 0.6); } face = yawZ(-n.dz * sd, n.dx * sd); } putBin(x, z, face, hash(i * 7 + 1)); }
  for (let i = 0; i < T.bench.length; i += 2) { const x = T.bench[i], z = T.bench[i + 1]; if (!free(x, z, 0.7, 0.2, 0.4)) continue; const n = roads.nearest(x, z, 22, null); const face = n ? yawZ(n.px - x, n.pz - z) : hash(i * 3) * TAU; inst(1, !n || n.d > 9 || hash(i) < 0.4 ? 'benchStone' : 'benchWood', x, GY, z, face); const c = Math.cos(face), s = Math.sin(face); claimSeg(x - c * 0.6, z + s * 0.6, x + c * 0.6, z - s * 0.6, 0.32); nBench++; }
  for (let i = 0; i < T.bollard.length; i += 2) { const x = T.bollard[i], z = T.bollard[i + 1]; const n = roads.nearest(x, z, 6, null); if (n && n.d < n.r.w / 2) { const k = Math.max(1, Math.floor((n.r.w - 0.6) / 1.5)); for (let j = 0; j <= k; j++) { const o = -n.r.w / 2 + 0.3 + (j * (n.r.w - 0.6)) / k, bx = n.px + n.dz * o, bz = n.pz - n.dx * o; inst(1, 'bollardSteel', bx, n.r.sett ? 0.012 : 0, bz, 0); solidC(bx, bz, 0.09); nBoll++; } } else if (!inBld(x, z, 0.2)) { inst(1, 'bollardSteel', x, GY, z, 0); claim(x, z, 0.09); nBoll++; } }
  for (const r of roads.list) { yield 'p8'; if (!r.sett || r.k > 4 || r.len < 20 || !(r.sw > 0)) continue; for (const sd of [1, -1]) for (let s = 2 + hash(r.i + sd) * 2; s < r.len - 1; s += 2.6) { if (nearJ(r, s, -0.5)) continue; roads.at(r, s, sd * (r.w / 2 + 0.3), P); if (clear(P.x, P.z) < 0.18 || blocked(P.x, P.z, 0.2) || inBld(P.x, P.z, 0.3) || nearTree(P.x, P.z, 0.2) || nearCrossing(P.x, P.z, 3)) continue; inst(1, 'bollardStone', P.x, GY, P.z, hash(s) * TAU); claim(P.x, P.z, 0.13); nBoll++; } }

  lap('before5'); yield 'p9';
  // =====================================================================================
  // 5. kerbside railings on the big roads; tree guards
  // =====================================================================================
  let railLen = 0;
  for (const r of roads.list) { yield 'p10'; if (r.h || r.k > 1 || r.sw < 2.4 || r.len < 24) continue; const tint = RAILC[Math.floor(hash(r.name ? r.name.length * 17 + r.name.charCodeAt(1) : r.i) * RAILC.length)];
    for (const sd of r.ow ? [1] : [1, -1]) { let prev = null; for (let s = 1.5; s < r.len - 1; s += 2) { const on = hash(r.i * 91 + Math.floor(s / 34) * 7 + sd) < (r.k === 0 ? 0.62 : 0.5); roads.at(r, s, sd * (r.w / 2 + 0.24), P);
      if (!on || nearJ(r, s, 2.5) || nearCrossing(P.x, P.z, 5.5) || nearBus(P.x, P.z, 11) || clear(P.x, P.z, r) < 0.2 || blocked(P.x, P.z, -0.12) || inBld(P.x, P.z, 0.3) || nearTree(P.x, P.z, 0.12)) { if (prev) inst(0, 'railPost', prev.x, GY, prev.z, 0, 1, tint); prev = null; continue; }
      if (prev) { const L = Math.hypot(P.x - prev.x, P.z - prev.z); inst(0, 'rail', prev.x, GY, prev.z, yawX(P.x - prev.x, P.z - prev.z), 1, tint, null, L / 2); claimSeg(prev.x, prev.z, P.x, P.z, 0.08); railLen += L; }
      prev = { x: P.x, z: P.z }; } if (prev) inst(0, 'railPost', prev.x, GY, prev.z, 0, 1, tint); } }
  let nGuards = 0; const GUARDC = [C('#1f6b3a'), C('#e9e6de'), C('#1f4f9a'), C('#2a2c2e')];
  treeList.forEach((t, ti) => { if (t.r > 0.42 || hash(ti * 7 + 3) > 0.42) return; const cl = clear(t.x, t.z); if (cl < 0.62 || cl > 3.4 || blocked(t.x, t.z, 0.55) || inBld(t.x, t.z, 0.7)) return; const n = roads.nearest(t.x, t.z, 12, (r) => r.k <= 3 && r.sw > 0); if (!n) return; inst(1, 'treeGuard', t.x, GY, t.z, hash(ti) * TAU, 1, GUARDC[Math.floor(hash(ti * 3) * GUARDC.length)]); claim(t.x, t.z, 0.52); nGuards++; });

  lap('before6'); yield 'p11';
  // =====================================================================================
  // 6. signs on posts and street-name boards
  // =====================================================================================
  let nSigns = 0, nNames = 0; const nameSeen = new Grid(160);
  const sign = (name, r, s, sd, faceBack, offK = 0.36) => { for (const ds of [0, 1.5, -1.5, 3]) { roads.at(r, clamp(s + ds, 1, r.len - 1), sd * (r.w / 2 + offK), P); if (clear(P.x, P.z) < 0.2 || blocked(P.x, P.z, 0.25) || inBld(P.x, P.z, 0.35) || nearTree(P.x, P.z, 0.2)) continue; const f = faceBack ? -1 : 1; inst(1, name, P.x, GY, P.z, yawZ(P.dx * f * sd, P.dz * f * sd)); claim(P.x, P.z, 0.12); nSigns++; return true; } return false; };
  for (const r of roads.list) { yield 'p12';
    if (r.k <= 2 && r.len > 50) for (let s = 18 + hash(r.i * 3 + 5) * 40; s < r.len - 8; s += 70 + hash(r.i + s) * 60) sign('signNoPark', r, s, 1, true);
    if (r.k === 3 && r.len > 90 && hash(r.i * 5 + 1) < 0.3) sign('signSpeed', r, 9, 1, true);
    if (r.ow && r.k >= 2 && r.k <= 4 && r.len > 40 && hash(r.i * 9 + 2) < 0.6) sign('signOneWay', r, 5, 1, true);
    if (r.k <= 2 && r.len > 80 && hash(r.i * 11 + 7) < 0.12) sign('signAuto', r, r.len * (0.3 + hash(r.i) * 0.4), 1, true, 0.5);
    // street-name board at the mouth of a named street, text facing out of the street
    const rect = !!r.name && !!E.board; if (rect && r.k <= 4 && r.len > 30) for (const end of [0, 1]) { const jl = J(r); const atJ = end ? jl.length && Math.abs(jl[jl.length - 2] - r.len) < 0.5 : jl.length && jl[0] < 0.5; if (!atJ) continue; const jr = end ? jl[jl.length - 1] : jl[1], s = end ? r.len - jr - 2.2 : jr + 2.2; if (s < 2 || s > r.len - 2) continue;
      roads.at(r, s, r.w / 2 + (r.sw > 0 ? Math.min(r.sw - 0.3, 1.2) : 0.8), P); let dup = false; for (const o of nameSeen.near(P.x, P.z, 150, tmp)) if (o.n === r.name && Math.hypot(o.x - P.x, o.z - P.z) < 150) dup = true; if (dup || clear(P.x, P.z) < 0.5 || blocked(P.x, P.z, 0.7) || inBld(P.x, P.z, 0.8) || nearTree(P.x, P.z, 0.5)) continue;
      const fx = end ? P.dx : -P.dx, fz = end ? P.dz : -P.dz, a = yawZ(fx, fz), x = P.x, z = P.z; nameSeen.add({ n: r.name, x, z }, x, z, x, z); inst(1, 'nameFrame', x, GY, z, a); const c = Math.cos(a), sn = Math.sin(a); claimSeg(x - c * 0.56, z + sn * 0.56, x + c * 0.56, z - sn * 0.56, 0.06); nNames++;
      E.board(x, z, c, sn, r.name, r.kn); /* the face with the street's name is drawn with the signboards, from a small sheet of its own */ }
  }

  lap('before7'); yield 'p13';
  // =====================================================================================
  // 7. vendor carts and kiosks
  // =====================================================================================
  const CARTS = ['cartFruit', 'cartFruit', 'cartFruit', 'cartCoco', 'cartCoco', 'cartFlower', 'cartCorn', 'cartChai', 'cartChai', 'kiosk']; let nCarts = 0, nKiosk = 0; const cartSpots = [];
  for (const r of roads.list) { yield 'p14'; if (r.k > 3 || !(r.sw > 0) || r.len < 20) continue;
    for (const sd of r.ow && r.k <= 1 ? [1] : [1, -1]) for (let s = 6 + hash(r.i * 17 + sd) * 9; s < r.len - 5; s += 9) { const hv = hash(r.i * 1301 + Math.floor(s) * 17 + sd * 5); roads.at(r, s, sd * (r.w / 2 + r.sw + 1.0), P); const b = busy(P.x, P.z), prob = clamp(0.005 + b * 0.011, 0.005, 0.13) * (nearJ(r, s, 14) ? 1.6 : 1); if (hv > prob) continue;
      let spot = null; if (free(P.x, P.z, 1.25, 0.25, 0.4)) spot = [P.x, P.z]; else if (r.sw >= 2.6) { roads.at(r, s, sd * (r.w / 2 + r.sw - 0.8), P); if (free(P.x, P.z, 1.15, 0.2, 0.2)) spot = [P.x, P.z]; } if (!spot || nearBus(spot[0], spot[1], 9)) continue;
      const tx = -P.dz * sd, tz = P.dx * sd, face = yawZ(tx, tz), kind = pick(CARTS, hash(r.i * 71 + Math.floor(s) * 3 + sd)), [x, z] = spot, u = pick(UMB, hash(r.i * 5 + s)), tp = pick(TARPS, hash(r.i * 9 + s * 3));
      if (kind === 'kiosk') { inst(1, 'kiosk', x, GY, z, face, 1, pick([C('#2a5aa8'), C('#2f7d4a'), C('#d9a514'), C('#a8322a'), C('#7d8286')], hash(s * 7 + r.i))); claimSeg(x - P.dx * 0.55, z - P.dz * 0.55, x + P.dx * 0.55, z + P.dz * 0.55, 0.85); nKiosk++; }
      else { const tarpish = kind === 'cartCoco' || kind === 'cartChai'; inst(1, kind, x, GY, z, face + (hash(s) - 0.5) * 0.2, 1, tarpish ? tp : u[0], u[1]); claimSeg(x - P.dx * 0.5, z - P.dz * 0.5, x + P.dx * 0.5, z + P.dz * 0.5, 0.72); nCarts++; }
      cartSpots.push([x, z]);
      // the vendor's bits: a stool behind, and what the trade needs beside the cart
      const bx = -tx, bz = -tz; const side = (o, back) => [x + P.dx * o + bx * back, z + P.dz * o + bz * back];
      const extra = (name, o, back, rad, tint, sc = 1) => { const [ex, ez] = side(o, back); if (!free(ex, ez, rad, 0.05, 0.1)) return; inst(1, name, ex, GY, ez, hash(ex * 3 + ez) * TAU, sc, tint); claim(ex, ez, rad); };
      extra('stool', 0.3, kind === 'kiosk' ? -1.5 : 0.95, 0.2, pick(PLASTIC, hash(s * 3 + 1)));
      if (kind === 'cartCoco') { extra('cocoHeap', 1.9, 0.15, 0.85); }
      if (kind === 'cartChai') { extra('gasCyl', -1.25, 0.5, 0.18); extra('waterCan', 1.3, 0.45, 0.16); extra('stool', -0.6, -1.25, 0.2, pick(PLASTIC, hash(s * 5 + 2))); extra('stool', 0.5, -1.35, 0.2, pick(PLASTIC, hash(s * 5 + 3))); }
      if (kind === 'cartFruit' || kind === 'cartFlower') extra(hash(s) < 0.5 ? 'crateFull' : 'crate', 1.35, 0.3, 0.36, pick(PLASTIC, hash(s * 9 + 4)));
      if (kind === 'cartCorn') extra('sack', -1.35, 0.3, 0.36);
      if (kind === 'kiosk') { extra('crate', 1.5, 0.2, 0.36, pick(PLASTIC, hash(s * 9 + 5))); extra('waterCan', -1.35, -0.3, 0.16); extra(pick(['sbTea', 'sbJuice'], hash(s)), 1.7, -1.3, 0.35); }
      lit.push([x + tx * 1.4, z + tz * 1.4, 2.2]); } }

  lap('before8'); yield 'p15';
  // =====================================================================================
  // 8. things outside shopfronts
  // =====================================================================================
  let nFront = 0; const POTS = ['potA', 'potA', 'potB', 'potC', 'potD', 'potA'];
  { const FR = bld.fronts || []; for (let fi = 0; fi < FR.length; fi++) { const f = FR[fi]; if ((fi & 63) === 63) yield 'p16a'; const nb = Math.max(1, Math.round(f.L / 3.2)); const dx = (f.bx - f.ax) / f.L, dz = (f.bz - f.az) / f.L; const hf = hash(fi * 7 + 1); if (hf > 0.7) continue; const potKind = pick(POTS, hash(fi * 13 + 2)), potTint = pick([C('#1f4f9a'), C('#a8322a'), C('#2a2c2e'), C('#d9d6cc'), C('#2f7d4a')], hash(fi * 3 + 5));
    for (let i = 0; i <= nb; i++) { const h = hash(fi * 131 + i * 17 + 3); if (h > 0.42) continue; const t = clamp((i * f.L) / nb, 0.35, f.L - 0.35), wx = f.ax + dx * t, wz = f.az + dz * t; const at = (out, along = 0) => [wx + f.nx * out + dx * along, wz + f.nz * out + dz * along];
      const put = (name, out, along, rad, ry, tint, sc = 1, solid = true) => { const [x, z] = at(out, along); if (clear(x, z) < rad * 0.6 + 0.2 || inBld(x, z, Math.min(rad * 0.6, out - 0.08)) || blocked(x, z, rad) || nearTree(x, z, rad * 0.8)) return false; inst(1, name, x, GY, z, ry, sc, tint); claim(x, z, rad, solid); nFront++; return true; };
      const faceOut = yawZ(f.nx, f.nz), k = h / 0.42;
      if (k < 0.44) put(potKind, 0.42, 0, 0.3, hash(i + fi) * TAU, potTint, 0.85 + hash(i * 3 + fi) * 0.35);
      else if (k < 0.56) { const col = pick(PLASTIC, hash(fi * 5 + i)); put('chair', 0.62, 0.1, 0.3, faceOut + (hash(i) - 0.5) * 0.7, col); if (hash(fi + i * 3) < 0.7) put('chair', 0.7, 0.85, 0.3, faceOut + (hash(i * 7) - 0.5) * 0.9 - 0.5, col); if (hash(fi * 3 + i) < 0.4) put('stool', 1.25, 0.45, 0.2, 0, pick(PLASTIC, hash(fi * 9 + i))); }
      else if (k < 0.7) { const col = pick(PLASTIC, hash(fi * 11 + i)), n = 1 + Math.floor(hash(fi * 17 + i) * 3.99); const [x, z] = at(0.4, 0); if (clear(x, z) > 0.5 && !blocked(x, z, 0.4) && !inBld(x, z, 0.15) && !nearTree(x, z, 0.3)) { const a = faceOut + (hash(fi + i) - 0.5) * 0.3; for (let j = 0; j < n; j++) inst(1, j === n - 1 && hash(fi * 3 + i * 5) < 0.4 ? 'crateFull' : 'crate', x + (hash(j + fi) - 0.5) * 0.05, GY + j * 0.315, z + (hash(j * 3 + fi) - 0.5) * 0.05, a + (hash(j * 7 + i) - 0.5) * 0.14, 1, j % 2 ? pick(PLASTIC, hash(fi * 13 + j)) : col); claim(x, z, 0.38); nFront += n; if (hash(fi * 19 + i) < 0.5) put('carton', 0.36, 0.75, 0.3, faceOut + 0.2); } }
      else if (k < 0.76) put(pick(['sbJuice', 'sbMeals', 'sbTea', 'sbOpen'], hash(fi * 23 + i)), 1.15, 0, 0.36, yawZ(dx, dz) + (hash(fi + i) - 0.5) * 0.3);
      else if (k < 0.82) { put('sackOpen', 0.4, 0, 0.28, 0, pick(GRAIN, hash(fi + i))); put('sackOpen', 0.42, 0.56, 0.28, 0, pick(GRAIN, hash(fi * 3 + i + 1))); if (hash(fi * 7 + i) < 0.6) put('sackOpen', 0.92, 0.3, 0.28, 0, pick(GRAIN, hash(fi * 5 + i + 2))); }
      else if (k < 0.87) { put('waterCan', 0.3, 0, 0.16, hash(i) * 6); put('waterCan', 0.3, 0.32, 0.16, hash(i + 1) * 6); if (hash(fi + i) < 0.6) put('waterCan', 0.6, 0.15, 0.16, hash(i + 2) * 6); }
      else if (k < 0.92) put('buckets', 0.38, 0, 0.22, hash(i) * 6);
      else if (k < 0.96) put('clothesRack', 0.6, 0, 0.5, yawZ(f.nx, f.nz) + Math.PI / 2 * 0 + (hash(i) - 0.5) * 0.2);
      else { const [x, z] = at(0.32, 0); if (clear(x, z) > 0.5 && !blocked(x, z, 0.4) && !inBld(x, z, 0.1)) { inst(1, 'bicycle', x, GY, z, yawX(dx, dz) + (hash(fi) < 0.5 ? Math.PI : 0), 1, pick(BIKEC, hash(fi * 3 + i)), null, 0, 0); claimSeg(x - dx * 0.7, z - dz * 0.7, x + dx * 0.7, z + dz * 0.7, 0.2); nFront++; } } } } }
  lap('fronts'); yield 'p16';
  // the same kind of things along any wall that lines a footpath, so streets whose shops are not
  // listed as fronts are not left bare; denser where the map records more shops nearby
  const wallAt = (x, z, ox, oz) => { for (let d = 0.2; d <= 7; d += 0.2) { const px = x + ox * d, pz = z + oz * d; if (inBld(px, pz, 0)) return d; if (d > 1 && clear(px, pz) < 0.3) return -1; } return -1; };
  for (const r of roads.list) { yield 'p17'; if (r.k > 3 || !(r.sw > 0) || r.len < 16) continue;
    for (const sd of [1, -1]) for (let s = 3 + hash(r.i * 43 + sd) * 4; s < r.len - 2; s += 3.2) { const hv = hash(r.i * 577 + Math.floor(s * 3) * 13 + sd * 7); if (hv > 0.34 || nearJ(r, s, 1)) continue; roads.at(r, s, sd * (r.w / 2 + r.sw * 0.7), P); const ox = -P.dz * sd * -1, oz = P.dx * sd * -1; const b = busy(P.x, P.z); if (hv > 0.05 + Math.min(b, 14) * 0.02 || clear(P.x, P.z) < 0.4 || inBld(P.x, P.z, 0)) continue; const wd = wallAt(P.x, P.z, ox, oz); if (wd < 0) continue; const wx = P.x + ox * wd, wz = P.z + oz * wd, k = hash(r.i * 91 + Math.floor(s) * 7 + sd), faceOut = yawZ(-ox, -oz);
      const put = (name, out, along, rad, ry, tint, sc = 1) => { const x = wx - ox * out + P.dx * along, z = wz - oz * out + P.dz * along; if (clear(x, z) < rad * 0.6 + 0.25 || inBld(x, z, Math.min(rad * 0.5, out - 0.1)) || blocked(x, z, rad) || nearTree(x, z, rad * 0.8)) return false; inst(1, name, x, GY, z, ry, sc, tint); claim(x, z, rad); nFront++; return true; };
      if (k < 0.34) put(pick(POTS, hash(r.i + s)), 0.42, 0, 0.3, hash(s) * TAU, pick([C('#1f4f9a'), C('#a8322a'), C('#2a2c2e'), C('#d9d6cc')], hash(s * 3 + r.i)), 0.85 + hash(s * 5) * 0.35);
      else if (k < 0.52) { const x = wx - ox * 0.34, z = wz - oz * 0.34; if (clear(x, z) > 0.5 && !blocked(x, z, 0.4) && !inBld(x, z, 0.12) && !nearTree(x, z, 0.3)) { inst(1, 'bicycle', x, GY, z, yawX(P.dx, P.dz) + (hash(s) < 0.5 ? Math.PI : 0), 1, pick(BIKEC, hash(r.i * 3 + s))); claimSeg(x - P.dx * 0.7, z - P.dz * 0.7, x + P.dx * 0.7, z + P.dz * 0.7, 0.2); nFront++; } }
      else if (k < 0.66) { const col = pick(PLASTIC, hash(r.i * 5 + s)); put('chair', 0.6, 0, 0.3, faceOut + (hash(s) - 0.5) * 0.8, col); if (hash(s * 7) < 0.5) put('stool', 0.55, 0.8, 0.2, 0, pick(PLASTIC, hash(s * 9))); }
      else if (k < 0.78) { const col = pick(PLASTIC, hash(r.i * 11 + s)), n = 1 + Math.floor(hash(r.i * 17 + s) * 2.99), x = wx - ox * 0.4, z = wz - oz * 0.4; if (clear(x, z) > 0.5 && !blocked(x, z, 0.4) && !inBld(x, z, 0.15) && !nearTree(x, z, 0.3)) { for (let j = 0; j < n; j++) inst(1, 'crate', x, GY + j * 0.315, z, faceOut + (hash(j * 7 + s) - 0.5) * 0.16, 1, j % 2 ? pick(PLASTIC, hash(s * 13 + j)) : col); claim(x, z, 0.38); nFront += n; } }
      else if (k < 0.86) { put('waterCan', 0.3, 0, 0.16, hash(s) * 6); put('waterCan', 0.3, 0.33, 0.16, hash(s + 1) * 6); }
      else if (k < 0.93 && b >= 3) put(pick(['sbJuice', 'sbMeals', 'sbTea', 'sbOpen'], hash(r.i * 23 + s)), Math.min(1.1, wd + r.sw * 0.3), 0, 0.36, yawZ(P.dx, P.dz) + (hash(s) - 0.5) * 0.3);
      else put('carton', 0.36, 0, 0.3, faceOut + 0.25); } }
  lap('edge'); yield 'p18';
  // bicycles propped by some poles, dogs dozing on quiet footpaths
  let nBikes = 0, nDogs = 0;
  for (const p of poles) { if (hash(p.i * 83 + 5) > 0.07) continue; const x = p.x - p.c * 0.28 + p.dx * 0.5, z = p.z + p.s * 0.28 + p.dz * 0.5; if (clear(x, z) < 0.3 || blocked(x, z, 0.3) || inBld(x, z, 0.4)) continue; inst(1, 'bicycle', x, GY, z, yawX(p.dx, p.dz), 1, pick(BIKEC, hash(p.i * 3)), null, 0, 0); claimSeg(x - p.dx * 0.7, z - p.dz * 0.7, x + p.dx * 0.7, z + p.dz * 0.7, 0.2); nBikes++; }
  for (const r of roads.list) { yield 'p19'; if (r.k < 2 || r.k > 4 || r.len < 40) continue; for (let s = 10 + hash(r.i * 37) * 120; s < r.len - 5; s += 110 + hash(r.i + s) * 160) { const sd = hash(r.i * 3 + s) < 0.5 ? 1 : -1; roads.at(r, s, sd * (r.w / 2 + (r.sw > 0 ? r.sw * 0.55 : 0.8)), P); if (!free(P.x, P.z, 0.5, 0.1, 0.25)) continue; inst(1, 'dog', P.x, GY, P.z, hash(s * 7) * TAU, 0.9 + hash(s) * 0.25, pick(DOGS, hash(r.i * 11 + s))); claim(P.x, P.z, 0.38); nDogs++; } }

  lap('before9'); yield 'p20';
  // =====================================================================================
  // 9. on the carriageway: barricades, cones, speed breakers, and marks on the tarmac
  // =====================================================================================
  let nBarr = 0, nCones = 0, nHumps = 0, nDecal = 0;
  for (const r of roads.list) { yield 'p21'; if (r.k > 2 || r.len < 40) continue; const jl = J(r);
    for (let j = 0; j < jl.length; j += 2) { const hv = hash(r.i * 311 + j * 13); if (hv > 0.3 || hash(r.i * 7 + j * 3 + 1) > 0.45) continue; const before = jl[j] - jl[j + 1] - 3 - hv * 20; if (before < 6) continue;
      if (!r.ow && r.w >= 8 && hv < 0.12) { const n = 2 + Math.floor(hv * 30) % 3; for (let k = 0; k < n; k++) { roads.at(r, before - k * 2.3, 0, P); if (nearCrossing(P.x, P.z, 4) || blocked(P.x, P.z, 0.9)) continue; const a = yawX(P.dx, P.dz) + (hash(k + r.i) - 0.5) * 0.12; inst(0, k % 2 ? 'barrStop' : 'barrPolice', P.x, 0, P.z, a); occ.add({ x: P.x, z: P.z, r: 0.9 }, P.x - 3, P.z - 3, P.x + 3, P.z + 3); solidS(P.x - P.dx * 0.75, P.z - P.dz * 0.75, P.x + P.dx * 0.75, P.z + P.dz * 0.75, 0.3); nBarr++; } }
      else if (r.sw >= 2.4) { const n = 2 + Math.floor(hv * 40) % 3; for (let k = 0; k < n; k++) { roads.at(r, before - k * 1.85, r.w / 2 + 0.62, P); if (clear(P.x, P.z) < 0.4 || blocked(P.x, P.z, 0.6) || inBld(P.x, P.z, 0.5) || nearTree(P.x, P.z, 0.5)) continue; const a = yawX(P.dx, P.dz) + (hash(k * 3 + r.i) - 0.5) * 0.25; inst(0, (k + j) % 3 === 0 ? 'barrStop' : 'barrPolice', P.x, GY, P.z, a); claimSeg(P.x - P.dx * 0.75, P.z - P.dz * 0.75, P.x + P.dx * 0.75, P.z + P.dz * 0.75, 0.32); nBarr++; } }
      if (r.k <= 1 && hv > 0.2) { const n = 3 + Math.floor(hv * 50) % 3; for (let k = 0; k < n; k++) { roads.at(r, before - 4 - k * 1.6, r.w / 2 - 0.34 - k * 0.05, P); if (nearCrossing(P.x, P.z, 3)) continue; inst(1, 'cone', P.x, 0, P.z, hash(k) * 6); solidC(P.x, P.z, 0.17); nCones++; } } } }
  const humps = new Map(); const humpProto = (w) => { const key = 'hump' + Math.round(w * 10); if (!E.models.defs[key]) E.models.defs[key] = (b) => { const half = w / 2 - 0.12, n = 6, len = 1.7, h = 0.075; const m = Math.max(1, Math.round((half * 2) / 1.28)); for (let j = 0; j < m; j++) { const z0 = -half + (j * half * 2) / m, z1 = -half + ((j + 1) * half * 2) / m; b.set([0.62, 0.62, 0.62], 0.9, 0, R.stripeBY); const base = b.count; for (let i = 0; i <= n; i++) { const t = i / n, x = (t - 0.5) * len, y = Math.sin(t * Math.PI) * h, sl = Math.cos(t * Math.PI) * h * Math.PI / len; b.v(x, y, z0, -sl, 1, 0, 0, t); b.v(x, y, z1, -sl, 1, 0, 1, t); } for (let i = 0; i < n; i++) b.quadI(base + i * 2, base + i * 2 + 1, base + i * 2 + 3, base + i * 2 + 2); } }; humps.set(key, 1); return key; };
  for (const r of roads.list) { yield 'p22'; if (r.k < 3 || r.k > 4 || r.sett || r.len < 70 || r.w > 8 || r.w < 4) continue; const list = []; if (hash(r.i * 3 + 1) < 0.55) list.push(13 + hash(r.i) * 6); if (hash(r.i * 5 + 2) < 0.55) list.push(r.len - 13 - hash(r.i * 7) * 6); if (r.len > 220 && hash(r.i * 9) < 0.7) list.push(r.len / 2);
    for (const s of list) { if (nearJ(r, s, 2.5)) continue; roads.at(r, s, 0, P); if (nearCrossing(P.x, P.z, 5)) continue; inst(1, humpProto(r.w), P.x, 0.002, P.z, yawX(P.dx, P.dz)); nHumps++; if (s > 30) sign('signHump', r, s - 16, 1, true); } }
  // decals: manholes, patches, drain grates, puddles, litter
  const dq = (c, x, y, z, dx, dz, len, wid, rect, col, ro = 0.9, me = 0) => { const hx = dx * len / 2, hz = dz * len / 2, wx = dz * wid / 2, wz = -dx * wid / 2; c.decal.quad([x - hx - wx, y, z - hz - wz], [x + hx - wx, y, z + hz - wz], [x + hx + wx, y, z + hz + wz], [x - hx + wx, y, z - hz + wz], rect, col, ro, me, false, [0, 1, 0]); };
  const decal = (x, z, dx, dz, len, wid, rect, col, ro, me, y) => { nDecal++; job(1, x, z, (c) => dq(c, x, y, z, dx, dz, len, wid, rect, col, ro, me)); };
  for (const r of roads.list) { yield 'p23'; if (r.k > 5 || r.len < 20) continue; const ry = r.sett ? 0.016 : 0.004, g = 0.75 + hash(r.i) * 0.2;
    if (r.k <= 4) for (let s = 8 + hash(r.i * 3) * 30; s < r.len - 4; s += 38 + hash(r.i * 7 + s) * 50) { roads.at(r, s, (hash(r.i + s * 3) - 0.5) * r.w * 0.5, P); if (clear(P.x, P.z) > -0.6) continue; decal(P.x, P.z, P.dx, P.dz, 0.82, 0.82, R.manhole, [g, g, g], 0.7, 0.3, ry + 0.002); }
    if (!r.sett) for (let s = 5 + hash(r.i * 11) * 25; s < r.len - 4; s += (r.k <= 1 ? 55 : 26) + hash(r.i * 13 + s) * 50) { const hv = hash(r.i * 17 + s * 5); roads.at(r, s, (hv - 0.5) * r.w * 0.7, P); if (clear(P.x, P.z) > -0.9) continue; const a = (hash(s) - 0.5) * 0.3, c = Math.cos(a), sn = Math.sin(a), light = hv > 0.72, v = light ? 0.95 : 0.8 + hv * 0.3; decal(P.x, P.z, P.dx * c - P.dz * sn, P.dz * c + P.dx * sn, 1.2 + hv * 2.6, 0.8 + hash(s * 3) * 1.3, light ? R.patchLight : R.patch, [v, v, v], 0.95, 0, ry); }
    if (r.k <= 3 && !r.sett) for (const sd of [1, -1]) { for (let s = 12 + hash(r.i * 19 + sd) * 40; s < r.len - 4; s += 42 + hash(r.i + s * sd) * 30) { roads.at(r, s, sd * (r.w / 2 - 0.3), P); if (clear(P.x, P.z, r) < 0.6) continue; decal(P.x, P.z, P.dx, P.dz, 0.9, 0.45, R.grate, [0.8, 0.8, 0.8], 0.8, 0.3, ry + 0.002); }
      for (let s = 20 + hash(r.i * 23 + sd) * 90; s < r.len - 4; s += 70 + hash(r.i * 3 + s * sd) * 120) { roads.at(r, s, sd * (r.w / 2 - 0.75), P); if (clear(P.x, P.z, r) < 1) continue; const L = 1.3 + hash(s) * 1.6; decal(P.x, P.z, P.dx, P.dz, L, L * 0.6, R.puddle, [0.55, 0.6, 0.62], 0.04, 0, ry + 0.003); } }
    if (r.k >= 1 && r.k <= 4) for (const sd of [1, -1]) for (let s = 3 + hash(r.i * 29 + sd) * 14; s < r.len - 2; s += 9 + hash(r.i * 31 + s * sd) * 16) { const hv = hash(r.i * 37 + s * 7 + sd), onPath = hv < 0.45 && r.sw > 0; roads.at(r, s, sd * (r.w / 2 + (onPath ? 0.5 + hv : -0.42)), P); const cl = clear(P.x, P.z, onPath ? null : r); if (onPath ? cl < 0.3 || inBld(P.x, P.z, 0.4) : cl < 0.5) continue; const L = 1.1 + hash(s * 3) * 1.3; decal(P.x, P.z, P.dx, P.dz, L * 1.5, L * 0.75, hv > 0.5 ? R.leafLitter : R.litter, [0.62, 0.6, 0.56], 0.95, 0, onPath ? GY + 0.004 : ry + 0.001); } }
  for (const [x, z, sz] of lit) { if (inBld(x, z, 0.3)) continue; const a = hash(x * 3 + z) * TAU; decal(x, z, Math.cos(a), Math.sin(a), sz, sz * 0.8, R.litter, [0.66, 0.64, 0.6], 0.95, 0, clear(x, z) < 0 ? 0.005 : GY + 0.004); }
  treeList.forEach((t, ti) => { if (hash(ti * 11 + 5) > 0.3) return; const cl = clear(t.x, t.z); if (cl > 3.5 || cl < -0.5) return; const a = hash(ti) * TAU, o = 0.6 + hash(ti * 3) * 1.2, x = t.x + Math.cos(a) * o, z = t.z + Math.sin(a) * o; if (inBld(x, z, 0.4)) return; const L = 1.8 + hash(ti * 7) * 1.6; decal(x, z, Math.cos(a), Math.sin(a), L, L * 0.85, R.leafLitter, [0.95, 0.95, 0.95], 0.95, 0, clear(x, z) < 0 ? 0.005 : GY + 0.004); });

  lap('before10'); yield 'p24';
  // =====================================================================================
  // 10. hoardings on commercial buildings along the big roads
  // =====================================================================================
  let nHoard = 0; const hgrid = new Grid(70), used = new Set();
  (bld.fronts || []).forEach((f, fi) => { const b = blds[f.bi]; if (!b || used.has(f.bi) || f.L < 7.5) return; const mx = (f.ax + f.bx) / 2, mz = (f.az + f.bz) / 2; const hv = hash(f.bi * 97 + 13); if (hv > 0.3) return; const n = roads.nearest(mx + f.nx * 3, mz + f.nz * 3, 24, (r) => r.k <= 1); if (!n) return; for (const o of hgrid.near(mx, mz, 55, tmp)) if (Math.hypot(o[0] - mx, o[1] - mz) < 55) return;
    const ad = prints.R['ad' + Math.floor(hash(f.bi * 7 + 3) * 8)], face = yawZ(f.nx, f.nz), fc = Math.cos(face), fs = Math.sin(face);
    const board = (x, y, z, hw, y0, y1, out) => job(0, x, z, (c) => { const p = (lx, ly) => [x + lx * fc + out * fs, y + ly, z - lx * fs + out * fc]; c.print.quad(p(-hw, y0), p(hw, y0), p(hw, y1), p(-hw, y1), ad, [1, 1, 1], 0.6, 0); });
    if (b.h >= 9 && b.h <= 42 && hv < 0.19 && f.L >= 9.5) { const s = f.L >= 13.5 ? 1 : 0.7, x = mx - f.nx * 0.75, z = mz - f.nz * 0.75, y = b.h + 0.95; inst(0, 'hoardFrame', x, y, z, face, s); board(x, y, z, 4.5 * s, 1.6 * s, 6.1 * s, 0); }
    else if (b.h >= 12.5 && f.L >= 8) { const y = f.y + 1.3, x = mx + f.nx * 0.1, z = mz + f.nz * 0.1; if (y + 3.2 > b.h) return; inst(0, 'hoardWall', x, y, z, face); board(x, y, z, 3, 0, 3, 0.1); }
    else return; used.add(f.bi); hgrid.add([mx, mz], mx, mz, mx, mz); nHoard++; });

  lap('end'); yield 'p25'; E.counts._laps = laps;
  Object.assign(E.counts, { _poles: poles.length, _spans: spans.length,  _transformers: nTrans, _wallMetres: Math.round(wallLen), _gatePillars: gates, _medianMetres: Math.round(medianLen), _railMetres: Math.round(railLen), _bins: nBins, _benches: nBench, _bollards: nBoll, _treeGuards: nGuards, _signs: nSigns, _nameBoards: nNames, _carts: nCarts, _kiosks: nKiosk, _shopfrontItems: nFront, _bicyclesAtPoles: nBikes, _dogs: nDogs, _barricades: nBarr, _cones: nCones, _speedBreakers: nHumps, _decals: nDecal, _hoardings: nHoard });
}
