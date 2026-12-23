import { THREE, Geo, Grid } from './core.js';
import { loadTex } from './materials.js';

const RAIL = 11.2; // top of the deck slab, metres above the road

function stitch(lines) { // join the mapped pieces into long tracks
  const paths = lines.map((l) => { const p = []; for (let i = 0; i < l.length; i += 2) p.push([l[i], l[i + 1]]); return p; }); const out = [];
  while (paths.length) { let cur = paths.pop(), grew = true; while (grew) { grew = false; for (let i = 0; i < paths.length; i++) { const o = paths[i], a = cur[0], b = cur[cur.length - 1]; const d = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (d(b, o[0]) < 3) cur = cur.concat(o.slice(1)); else if (d(b, o[o.length - 1]) < 3) cur = cur.concat(o.slice(0, -1).reverse()); else if (d(a, o[o.length - 1]) < 3) cur = o.slice(0, -1).concat(cur); else if (d(a, o[0]) < 3) cur = o.slice(1).reverse().concat(cur); else continue; paths.splice(i, 1); grew = true; break; } } out.push(cur); }
  return out.map((p) => { const cum = [0]; for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])); return { p, cum, len: cum[cum.length - 1] }; });
}
function at(path, s, out) { s = Math.max(0, Math.min(path.len, s)); const cum = path.cum; let lo = 1, hi = cum.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < s) lo = m + 1; else hi = m; } const i = lo, a = path.p[i - 1], b = path.p[i], l = cum[i] - cum[i - 1] || 1, t = (s - cum[i - 1]) / l; out.x = a[0] + (b[0] - a[0]) * t; out.z = a[1] + (b[1] - a[1]) * t; out.dx = (b[0] - a[0]) / l; out.dz = (b[1] - a[1]) / l; return out; }

// The elevated metro of the whole city. The lines themselves are known from the start (they are light); the viaduct is
// built a tile at a time (addTile / removeTile), and `piers` always holds the pillars of the tiles that are there.
export function buildMetro(city) {
  const group = new THREE.Group(); const tracks = stitch(city.metro.lines).filter((t) => t.len > 80); const piers = [];
  if (!tracks.length) return { group, update() {}, tracks, trains: [], piers, near: () => false, addTile: () => null, removeTile() {}, linesFor: () => [] };
  const TS = city.meta.tile ? city.meta.tile * city.meta.cell : 1e7, TX0 = city.meta.tile ? city.meta.x0 : -5e6, TZ0 = city.meta.tile ? city.meta.z0 : -5e6, keyOf = (x, z) => Math.floor((x - TX0) / TS) + ',' + Math.floor((z - TZ0) / TS);
  const conc = new THREE.MeshStandardMaterial({ map: loadTex('concrete034_c.jpg', { srgb: true, size: 5 }), color: 0xc9c6bf, roughness: 0.9, side: THREE.DoubleSide });
  const P = {}, Q2 = {}, tmp = [];
  // every piece of track in a grid, for "is the metro near here" and for pairing the two tracks of a line
  const sg = new Grid(64); tracks.forEach((t, ti) => { for (let k = 0; k + 1 < t.p.length; k++) { const a = t.p[k], b = t.p[k + 1]; sg.add({ ti, a, b }, Math.min(a[0], b[0]) - 1, Math.min(a[1], b[1]) - 1, Math.max(a[0], b[0]) + 1, Math.max(a[1], b[1]) + 1); } });
  const segD = (x, z, a, b, out) => { const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1; let tt = ((x - a[0]) * dx + (z - a[1]) * dz) / l2; tt = Math.max(0, Math.min(1, tt)); const qx = a[0] + dx * tt, qz = a[1] + dz * tt; if (out) { out.x = qx; out.z = qz; } return Math.hypot(x - qx, z - qz); };
  const near = (x, z, d = 38) => { for (const it of sg.near(x, z, d, tmp)) if (segD(x, z, it.a, it.b) < d) return true; return false; };
  // which 6 m lengths of deck, and which piers, fall in which tile
  const deckBy = new Map(), pierBy = new Map(), slot = (m, k) => { let l = m.get(k); if (!l) m.set(k, (l = [])); return l; };
  tracks.forEach((t, ti) => { for (let s = 0; s < t.len; s += 6) { at(t, Math.min(t.len, s + 3), P); slot(deckBy, keyOf(P.x, P.z)).push(ti, s); } });
  // piers: one under each pair of tracks, about every 28 m
  { const seen = new Grid(14), q = {}, tmp2 = [];
    tracks.forEach((t, ti) => { for (let s = 8; s < t.len; s += 28) { at(t, s, P); let mx = P.x, mz = P.z, best = 9;
      for (const it of sg.near(P.x, P.z, 10, tmp2)) { if (it.ti === ti) continue; const d = segD(P.x, P.z, it.a, it.b, q); if (d < best) { best = d; mx = (P.x + q.x) / 2; mz = (P.z + q.z) / 2; } }
      if (seen.near(mx, mz, 13).length) continue; seen.add(1, mx - 1, mz - 1, mx + 1, mz + 1); slot(pierBy, keyOf(mx, mz)).push([mx, mz, P.dx, P.dz, best < 9 ? best / 2 + 2.6 : 2.8]); } }); }
  // the mapped pieces that pass through or near a square (for the builders that want to know where the line runs)
  const linesFor = (r, pad = 64) => city.metro.lines.filter((l) => { let ax = 1e9, az = 1e9, bx = -1e9, bz = -1e9; for (let i = 0; i < l.length; i += 2) { if (l[i] < ax) ax = l[i]; if (l[i] > bx) bx = l[i]; if (l[i + 1] < az) az = l[i + 1]; if (l[i + 1] > bz) bz = l[i + 1]; } return bx > r.x0 - pad && ax < r.x1 + pad && bz > r.z0 - pad && az < r.z1 + pad; });
  const prof = [[-2.45, RAIL - 0.85], [2.45, RAIL - 0.85], [2.45, RAIL + 1.15], [2.2, RAIL + 1.15], [2.2, RAIL], [-2.2, RAIL], [-2.2, RAIL + 1.15], [-2.45, RAIL + 1.15]];
  const live = new Set(); const relist = () => { piers.length = 0; for (const h of live) for (const p of h.piers) piers.push(p); };
  function addTile(tx, tz) {
    const key = tx + ',' + tz, deck = deckBy.get(key), mine = pierBy.get(key) || []; if (!deck && !mine.length) return null;
    const g = new Geo({ position: 3, normal: 3, uv: 2 });
    // deck: a U-shaped girder swept along each track
    if (deck) for (let q = 0; q < deck.length; q += 2) { const t = tracks[deck[q]], s = deck[q + 1]; at(t, s, P); at(t, Math.min(t.len, s + 6), Q2);
      for (let i = 0; i < prof.length; i++) { const a = prof[i], b = prof[(i + 1) % prof.length]; const ex = b[0] - a[0], ey = b[1] - a[1], el = Math.hypot(ex, ey) || 1; const pt = (R, o, y) => [R.x + R.dz * o, y, R.z - R.dx * o];
        // face normal: profile edge rotated, expressed in world (left vector = (dz, -dx))
        const nlx = ey / el, nly = -ex / el; const N = [P.dz * nlx, nly, -P.dx * nlx];
        const v0 = g.v({ position: pt(P, a[0], a[1]), normal: N, uv: [s, a[0] + a[1]] }), v1 = g.v({ position: pt(P, b[0], b[1]), normal: N, uv: [s, b[0] + b[1]] }), v2 = g.v({ position: pt(Q2, b[0], b[1]), normal: N, uv: [s + 6, b[0] + b[1]] }), v3 = g.v({ position: pt(Q2, a[0], a[1]), normal: N, uv: [s + 6, a[0] + a[1]] }); g.quad(v0, v3, v2, v1); } }
    for (const [x, z, dx, dz, half] of mine) {
      const n = 10, r = 0.95, top = RAIL - 2.4; const base = g.count; for (let i = 0; i <= n; i++) { const a = (i / n) * 6.2832, cx = Math.cos(a), cz = Math.sin(a); g.v({ position: [x + cx * r, 0, z + cz * r], normal: [cx, 0, cz], uv: [i * 0.6, 0] }); g.v({ position: [x + cx * r, top, z + cz * r], normal: [cx, 0, cz], uv: [i * 0.6, top] }); }
      for (let i = 0; i < n; i++) g.quad(base + i * 2, base + i * 2 + 1, base + i * 2 + 3, base + i * 2 + 2);
      // hammerhead cap across the road
      const lx = dz, lz = -dx; const c = (o, a, y) => [x + lx * o + dx * a, y, z + lz * o + dz * a]; const y0 = top, y1 = RAIL - 0.85, w0 = 1.2, w1 = half, al = 1.15;
      const corners = [[-w0, -al, y0], [w0, -al, y0], [w0, al, y0], [-w0, al, y0], [-w1, -al, y1], [w1, -al, y1], [w1, al, y1], [-w1, al, y1]].map((q) => c(q[0], q[1], q[2]));
      const face = (i0, i1, i2, i3, N) => { const b0 = g.count; for (const i of [i0, i1, i2, i3]) g.v({ position: corners[i], normal: N, uv: [corners[i][0] * 0.3 + corners[i][2] * 0.3, corners[i][1]] }); g.quad(b0, b0 + 1, b0 + 2, b0 + 3); };
      face(0, 4, 5, 1, [-dx, 0, -dz]); face(2, 6, 7, 3, [dx, 0, dz]); face(1, 5, 6, 2, [lx * 0.6, -0.8, lz * 0.6]); face(3, 7, 4, 0, [-lx * 0.6, -0.8, -lz * 0.6]);
    }
    const pd = g.a.position.d, ox = pd.length ? Math.round(pd[0]) : 0, oz = pd.length ? Math.round(pd[2]) : 0; /* stored from its own first point (see Geo.build in core.js) */
    const mesh = new THREE.Mesh(g.build(ox, oz), conc); mesh.position.set(ox, 0, oz); mesh.castShadow = mesh.receiveShadow = true; group.add(mesh); const h = { mesh, piers: mine }; live.add(h); relist(); return h;
  }
  function removeTile(h) { if (!h || !live.delete(h)) return; group.remove(h.mesh); h.mesh.geometry.dispose(); relist(); }
  if (!city.meta.tile) addTile(0, 0);

  // trains: six cars, steel with a purple band
  const car = new Geo({ position: 3, normal: 3, color: 3 }); const L = 20.6, W = 1.45, H0 = 0.9, H1 = 4.35; const steel = [0.62, 0.64, 0.66], glassC = [0.05, 0.07, 0.09], band = [0.36, 0.11, 0.5], dark = [0.1, 0.1, 0.11];
  const sec = [[-W, H0, steel], [-W, H0 + 0.75, band], [-W, H0 + 1.0, steel], [-W, H0 + 1.25, glassC], [-W, H0 + 2.25, steel], [-W * 0.93, H1 - 0.35, steel], [-W * 0.6, H1, steel], [W * 0.6, H1, steel], [W * 0.93, H1 - 0.35, steel], [W, H0 + 2.25, glassC], [W, H0 + 1.25, steel], [W, H0 + 1.0, band], [W, H0 + 0.75, steel], [W, H0, steel]];
  for (let i = 0; i + 1 < sec.length; i++) { const a = sec[i], b = sec[i + 1]; const ex = b[0] - a[0], ey = b[1] - a[1], el = Math.hypot(ex, ey) || 1; const N = [-ey / el, ex / el, 0]; const colr = i < 6 ? sec[i][2] : sec[i + 1][2];
    const v0 = car.v({ position: [a[0], a[1], -L / 2], normal: N, color: colr }), v1 = car.v({ position: [b[0], b[1], -L / 2], normal: N, color: colr }), v2 = car.v({ position: [b[0], b[1], L / 2], normal: N, color: colr }), v3 = car.v({ position: [a[0], a[1], L / 2], normal: N, color: colr }); car.quad(v0, v1, v2, v3); }
  for (const zz of [-L / 2, L / 2]) { const b0 = car.count; const N = [0, 0, Math.sign(zz)]; for (const p of sec) car.v({ position: [p[0], p[1], zz], normal: N, color: dark }); for (let i = 1; i + 1 < sec.length; i++) if (zz > 0) car.tri(b0, b0 + i, b0 + i + 1); else car.tri(b0, b0 + i + 1, b0 + i); }
  const carGeo = car.build(); const carMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.75, side: THREE.DoubleSide });
  // a train about every 3 km of track, the two tracks of a line running opposite ways
  const CARS = 6, GAP = 21.4; const trains = []; tracks.forEach((t, i) => { const n = Math.max(1, Math.min(6, Math.round(t.len / 3000))); for (let q = 0; q < n && trains.length < 36; q++) trains.push({ t, dir: i % 2 ? -1 : 1, s: i || q ? (t.len * (q + 0.35 + 0.3 * ((i * 7 + q * 3) % 5) / 5)) / n : -200, wait: trains.length === 1 ? 45 : 0, speed: 15 }); });
  const inst = new THREE.InstancedMesh(carGeo, carMat, CARS * trains.length); inst.castShadow = true; inst.frustumCulled = false; group.add(inst);
  const M = new THREE.Matrix4(), Qt = new THREE.Quaternion(), Ps = new THREE.Vector3(), Sc = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
  // cam (optional): trains far from it are moved along but not drawn
  function update(dt, cam) {
    trains.forEach((tr, ti) => {
      if (tr.wait > 0) tr.wait -= dt; else tr.s += tr.dir * tr.speed * dt;
      const span = CARS * GAP; if (tr.dir > 0 && tr.s - span > tr.t.len + 40) { tr.s = -60; tr.wait = 50 + Math.random() * 60; } if (tr.dir < 0 && tr.s + span < -40) { tr.s = tr.t.len + 60; tr.wait = 50 + Math.random() * 60; }
      at(tr.t, tr.s, P); tr.x = P.x; tr.z = P.z; tr.on = tr.wait <= 0 && tr.s > 0 && tr.s < tr.t.len; const far = cam && Math.hypot(P.x - cam.position.x, P.z - cam.position.z) > 3600; if (far && tr.far) return; tr.far = far;
      for (let c = 0; c < CARS; c++) { const s = tr.s - tr.dir * c * GAP; if (far || s < 0 || s > tr.t.len) { M.makeScale(0, 0, 0); inst.setMatrixAt(ti * CARS + c, M); continue; } at(tr.t, s, P); Ps.set(P.x, RAIL + 0.1, P.z); Qt.setFromAxisAngle(up, Math.atan2(P.dx, P.dz)); M.compose(Ps, Qt, Sc); inst.setMatrixAt(ti * CARS + c, M); }
    });
    inst.instanceMatrix.needsUpdate = true;
  }
  return { group, update, tracks, trains, piers, near, addTile, removeTile, linesFor };
}
