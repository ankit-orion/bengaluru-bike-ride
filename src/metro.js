import { THREE, Geo, Grid } from './core.js';
import { loadTex } from './materials.js';

const RAIL = 11.2; // top of the deck slab, metres above the road

function stitch(lines) { // join the mapped pieces into long tracks
  const paths = lines.map((l) => { const p = []; for (let i = 0; i < l.length; i += 2) p.push([l[i], l[i + 1]]); return p; }); const out = [];
  while (paths.length) { let cur = paths.pop(), grew = true; while (grew) { grew = false; for (let i = 0; i < paths.length; i++) { const o = paths[i], a = cur[0], b = cur[cur.length - 1]; const d = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (d(b, o[0]) < 3) cur = cur.concat(o.slice(1)); else if (d(b, o[o.length - 1]) < 3) cur = cur.concat(o.slice(0, -1).reverse()); else if (d(a, o[o.length - 1]) < 3) cur = o.slice(0, -1).concat(cur); else if (d(a, o[0]) < 3) cur = o.slice(1).reverse().concat(cur); else continue; paths.splice(i, 1); grew = true; break; } } out.push(cur); }
  return out.map((p) => { const cum = [0]; for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])); return { p, cum, len: cum[cum.length - 1] }; });
}
function at(path, s, out) { s = Math.max(0, Math.min(path.len, s)); let i = 1; while (i < path.cum.length - 1 && path.cum[i] < s) i++; const a = path.p[i - 1], b = path.p[i], l = path.cum[i] - path.cum[i - 1] || 1, t = (s - path.cum[i - 1]) / l; out.x = a[0] + (b[0] - a[0]) * t; out.z = a[1] + (b[1] - a[1]) * t; out.dx = (b[0] - a[0]) / l; out.dz = (b[1] - a[1]) / l; return out; }

export function buildMetro(city) {
  const group = new THREE.Group(); const tracks = stitch(city.metro.lines).filter((t) => t.len > 80); if (!tracks.length) return { group, update() {}, tracks, trains: [] };
  const conc = new THREE.MeshStandardMaterial({ map: loadTex('concrete034_c.jpg', { srgb: true, size: 5 }), color: 0xc9c6bf, roughness: 0.9 });
  const g = new Geo({ position: 3, normal: 3, uv: 2 }); const P = {}, Q2 = {};
  // deck: a U-shaped girder swept along each track
  const prof = [[-2.45, RAIL - 0.85], [2.45, RAIL - 0.85], [2.45, RAIL + 1.15], [2.2, RAIL + 1.15], [2.2, RAIL], [-2.2, RAIL], [-2.2, RAIL + 1.15], [-2.45, RAIL + 1.15]];
  for (const t of tracks) for (let s = 0; s < t.len; s += 6) { at(t, s, P); at(t, Math.min(t.len, s + 6), Q2);
    for (let i = 0; i < prof.length; i++) { const a = prof[i], b = prof[(i + 1) % prof.length]; const ex = b[0] - a[0], ey = b[1] - a[1], el = Math.hypot(ex, ey) || 1; const pt = (R, o, y) => [R.x + R.dz * o, y, R.z - R.dx * o];
      // face normal: profile edge rotated, expressed in world (left vector = (dz, -dx))
      const nlx = ey / el, nly = -ex / el; const N = [P.dz * nlx, nly, -P.dx * nlx];
      const v0 = g.v({ position: pt(P, a[0], a[1]), normal: N, uv: [s, a[0] + a[1]] }), v1 = g.v({ position: pt(P, b[0], b[1]), normal: N, uv: [s, b[0] + b[1]] }), v2 = g.v({ position: pt(Q2, b[0], b[1]), normal: N, uv: [s + 6, b[0] + b[1]] }), v3 = g.v({ position: pt(Q2, a[0], a[1]), normal: N, uv: [s + 6, a[0] + a[1]] }); g.quad(v0, v3, v2, v1); } }
  // piers: one under each pair of tracks, about every 28 m
  const seen = new Grid(14); const piers = [];
  tracks.forEach((t, ti) => { for (let s = 8; s < t.len; s += 28) { at(t, s, P); let mx = P.x, mz = P.z, best = 9;
    for (let oj = 0; oj < tracks.length; oj++) { if (oj === ti) continue; const o = tracks[oj]; for (let k = 0; k + 1 < o.p.length; k++) { const a = o.p[k], b = o.p[k + 1]; const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1; let tt = ((P.x - a[0]) * dx + (P.z - a[1]) * dz) / l2; tt = Math.max(0, Math.min(1, tt)); const qx = a[0] + dx * tt, qz = a[1] + dz * tt, d = Math.hypot(P.x - qx, P.z - qz); if (d < best) { best = d; mx = (P.x + qx) / 2; mz = (P.z + qz) / 2; } } }
    if (seen.near(mx, mz, 13).length) continue; seen.add(1, mx - 1, mz - 1, mx + 1, mz + 1); piers.push([mx, mz, P.dx, P.dz, best < 9 ? best / 2 + 2.6 : 2.8]); } });
  for (const [x, z, dx, dz, half] of piers) {
    const n = 10, r = 0.95, top = RAIL - 2.4; const base = g.count; for (let i = 0; i <= n; i++) { const a = (i / n) * 6.2832, cx = Math.cos(a), cz = Math.sin(a); g.v({ position: [x + cx * r, 0, z + cz * r], normal: [cx, 0, cz], uv: [i * 0.6, 0] }); g.v({ position: [x + cx * r, top, z + cz * r], normal: [cx, 0, cz], uv: [i * 0.6, top] }); }
    for (let i = 0; i < n; i++) g.quad(base + i * 2, base + i * 2 + 1, base + i * 2 + 3, base + i * 2 + 2);
    // hammerhead cap across the road
    const lx = dz, lz = -dx; const c = (o, a, y) => [x + lx * o + dx * a, y, z + lz * o + dz * a]; const y0 = top, y1 = RAIL - 0.85, w0 = 1.2, w1 = half, al = 1.15;
    const corners = [[-w0, -al, y0], [w0, -al, y0], [w0, al, y0], [-w0, al, y0], [-w1, -al, y1], [w1, -al, y1], [w1, al, y1], [-w1, al, y1]].map((q) => c(q[0], q[1], q[2]));
    const face = (i0, i1, i2, i3, N) => { const b0 = g.count; for (const i of [i0, i1, i2, i3]) g.v({ position: corners[i], normal: N, uv: [corners[i][0] * 0.3 + corners[i][2] * 0.3, corners[i][1]] }); g.quad(b0, b0 + 1, b0 + 2, b0 + 3); };
    face(0, 4, 5, 1, [-dx, 0, -dz]); face(2, 6, 7, 3, [dx, 0, dz]); face(1, 5, 6, 2, [lx * 0.6, -0.8, lz * 0.6]); face(3, 7, 4, 0, [-lx * 0.6, -0.8, -lz * 0.6]);
  }
  const mesh = new THREE.Mesh(g.build(), conc); mesh.castShadow = mesh.receiveShadow = true; conc.side = THREE.DoubleSide; group.add(mesh);

  // trains: six cars, steel with a purple band
  const car = new Geo({ position: 3, normal: 3, color: 3 }); const L = 20.6, W = 1.45, H0 = 0.9, H1 = 4.35; const steel = [0.62, 0.64, 0.66], glassC = [0.05, 0.07, 0.09], band = [0.36, 0.11, 0.5], dark = [0.1, 0.1, 0.11];
  const sec = [[-W, H0, steel], [-W, H0 + 0.75, band], [-W, H0 + 1.0, steel], [-W, H0 + 1.25, glassC], [-W, H0 + 2.25, steel], [-W * 0.93, H1 - 0.35, steel], [-W * 0.6, H1, steel], [W * 0.6, H1, steel], [W * 0.93, H1 - 0.35, steel], [W, H0 + 2.25, glassC], [W, H0 + 1.25, steel], [W, H0 + 1.0, band], [W, H0 + 0.75, steel], [W, H0, steel]];
  for (let i = 0; i + 1 < sec.length; i++) { const a = sec[i], b = sec[i + 1]; const ex = b[0] - a[0], ey = b[1] - a[1], el = Math.hypot(ex, ey) || 1; const N = [-ey / el, ex / el, 0]; const colr = i < 6 ? sec[i][2] : sec[i + 1][2];
    const v0 = car.v({ position: [a[0], a[1], -L / 2], normal: N, color: colr }), v1 = car.v({ position: [b[0], b[1], -L / 2], normal: N, color: colr }), v2 = car.v({ position: [b[0], b[1], L / 2], normal: N, color: colr }), v3 = car.v({ position: [a[0], a[1], L / 2], normal: N, color: colr }); car.quad(v0, v1, v2, v3); }
  for (const zz of [-L / 2, L / 2]) { const b0 = car.count; const N = [0, 0, Math.sign(zz)]; for (const p of sec) car.v({ position: [p[0], p[1], zz], normal: N, color: dark }); for (let i = 1; i + 1 < sec.length; i++) if (zz > 0) car.tri(b0, b0 + i, b0 + i + 1); else car.tri(b0, b0 + i + 1, b0 + i); }
  const carGeo = car.build(); const carMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.75, side: THREE.DoubleSide });
  const CARS = 6, GAP = 21.4; const trains = tracks.slice(0, 2).map((t, i) => ({ t, dir: i ? -1 : 1, s: i ? t.len + 300 : -200, wait: i * 45, speed: 15 }));
  const inst = new THREE.InstancedMesh(carGeo, carMat, CARS * trains.length); inst.castShadow = true; inst.frustumCulled = false; group.add(inst);
  const M = new THREE.Matrix4(), Qt = new THREE.Quaternion(), Ps = new THREE.Vector3(), Sc = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
  function update(dt) {
    trains.forEach((tr, ti) => {
      if (tr.wait > 0) tr.wait -= dt; else tr.s += tr.dir * tr.speed * dt;
      const span = CARS * GAP; if (tr.dir > 0 && tr.s - span > tr.t.len + 40) { tr.s = -60; tr.wait = 50 + Math.random() * 60; } if (tr.dir < 0 && tr.s + span < -40) { tr.s = tr.t.len + 60; tr.wait = 50 + Math.random() * 60; }
      for (let c = 0; c < CARS; c++) { const s = tr.s - tr.dir * c * GAP; if (s < 0 || s > tr.t.len) { M.makeScale(0, 0, 0); inst.setMatrixAt(ti * CARS + c, M); continue; } at(tr.t, s, P); Ps.set(P.x, RAIL + 0.1, P.z); Qt.setFromAxisAngle(up, Math.atan2(P.dx, P.dz)); M.compose(Ps, Qt, Sc); inst.setMatrixAt(ti * CARS + c, M); }
      at(tr.t, tr.s, P); tr.x = P.x; tr.z = P.z; tr.on = tr.wait <= 0 && tr.s > 0 && tr.s < tr.t.len;
    });
    inst.instanceMatrix.needsUpdate = true;
  }
  return { group, update, tracks, trains, piers };
}
