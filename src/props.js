import { THREE, Geo, hash } from './core.js';

// Street lamps, traffic signals and bus shelters, each drawn many times from one shape.
function lampGeo() { const g = new Geo({ position: 3, normal: 3, color: 3 }); const steel = [0.42, 0.44, 0.46];
  const tube = (x0, y0, x1, y1, r0, r1, n = 6) => { const b = g.count; for (let i = 0; i < n; i++) { const a = (i / n) * 6.2832, c = Math.cos(a), s = Math.sin(a); g.v({ position: [x0 + c * r0, y0, s * r0], normal: [c, 0, s], color: steel }); g.v({ position: [x1 + c * r1, y1, s * r1], normal: [c, 0, s], color: steel }); } for (let i = 0; i < n; i++) { const j = (i + 1) % n; g.quad(b + i * 2, b + i * 2 + 1, b + j * 2 + 1, b + j * 2); } };
  tube(0, 0, 0, 8.2, 0.11, 0.07); tube(0, 8.2, 1.6, 8.9, 0.06, 0.05);
  const b = g.count, lamp = [0.86, 0.87, 0.85], glow = [1.0, 0.97, 0.86]; const box = [[1.3, 8.78, -0.16], [2.15, 8.86, -0.16], [2.15, 8.86, 0.16], [1.3, 8.78, 0.16], [1.3, 8.98, -0.16], [2.15, 9.02, -0.16], [2.15, 9.02, 0.16], [1.3, 8.98, 0.16]];
  const f = (i0, i1, i2, i3, N, col) => { const s = g.count; for (const i of [i0, i1, i2, i3]) g.v({ position: box[i], normal: N, color: col }); g.quad(s, s + 1, s + 2, s + 3); };
  f(4, 7, 6, 5, [0, 1, 0], lamp); f(0, 1, 2, 3, [0, -1, 0], glow); f(0, 4, 5, 1, [0, 0, -1], lamp); f(3, 2, 6, 7, [0, 0, 1], lamp); f(1, 5, 6, 2, [1, 0, 0], lamp); f(0, 3, 7, 4, [-1, 0, 0], lamp); return g.build(); }
function signalGeo() { const g = new Geo({ position: 3, normal: 3, color: 3 }); const dark = [0.08, 0.08, 0.09], yel = [0.85, 0.62, 0.05];
  const b = g.count; for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.2832, c = Math.cos(a), s = Math.sin(a); g.v({ position: [c * 0.08, 0, s * 0.08], normal: [c, 0, s], color: yel }); g.v({ position: [c * 0.08, 3.4, s * 0.08], normal: [c, 0, s], color: yel }); } for (let i = 0; i < 6; i++) { const j = (i + 1) % 6; g.quad(b + i * 2, b + i * 2 + 1, b + j * 2 + 1, b + j * 2); }
  const boxAt = (x0, y0, z0, x1, y1, z1, col) => { const c = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]]; const f = (a, b2, c2, d, N) => { const s = g.count; for (const i of [a, b2, c2, d]) g.v({ position: c[i], normal: N, color: col }); g.quad(s, s + 1, s + 2, s + 3); }; f(4, 7, 6, 5, [0, 1, 0]); f(0, 1, 2, 3, [0, -1, 0]); f(0, 4, 5, 1, [0, 0, -1]); f(3, 2, 6, 7, [0, 0, 1]); f(1, 5, 6, 2, [1, 0, 0]); f(0, 3, 7, 4, [-1, 0, 0]); };
  boxAt(-0.17, 2.45, -0.14, 0.17, 3.45, 0.14, dark);
  [[0.9, 0.08, 0.06], [0.95, 0.6, 0.05], [0.1, 0.75, 0.25]].forEach((col, i) => { const y = 3.25 - i * 0.3, s = g.count; for (let k = 0; k < 8; k++) { const a = (k / 8) * 6.2832; g.v({ position: [Math.cos(a) * 0.1, y + Math.sin(a) * 0.1, 0.145], normal: [0, 0, 1], color: i === 2 ? col : [col[0] * 0.25, col[1] * 0.25, col[2] * 0.25] }); } for (let k = 1; k < 7; k++) g.tri(s, s + k, s + k + 1); });
  return g.build(); }
function shelterGeo() { const g = new Geo({ position: 3, normal: 3, color: 3 }); const steel = [0.5, 0.52, 0.54], roof = [0.78, 0.2, 0.12], seat = [0.3, 0.32, 0.34], glassC = [0.55, 0.62, 0.66];
  const boxAt = (x0, y0, z0, x1, y1, z1, col) => { const c = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]]; const f = (a, b2, c2, d, N) => { const s = g.count; for (const i of [a, b2, c2, d]) g.v({ position: c[i], normal: N, color: col }); g.quad(s, s + 1, s + 2, s + 3); }; f(4, 7, 6, 5, [0, 1, 0]); f(0, 1, 2, 3, [0, -1, 0]); f(0, 4, 5, 1, [0, 0, -1]); f(3, 2, 6, 7, [0, 0, 1]); f(1, 5, 6, 2, [1, 0, 0]); f(0, 3, 7, 4, [-1, 0, 0]); };
  for (const x of [-2.4, 0, 2.4]) boxAt(x - 0.05, 0, -0.75, x + 0.05, 2.5, -0.65, steel); boxAt(-2.7, 2.5, -0.95, 2.7, 2.62, 0.9, roof); boxAt(-2.4, 0.42, -0.6, 2.4, 0.5, -0.2, seat); boxAt(-2.4, 0.9, -0.72, 2.4, 2.1, -0.7, glassC); for (const x of [-2.2, 2.2]) boxAt(x - 0.04, 0, -0.6, x + 0.04, 0.42, -0.2, steel); return g.build(); }

export function buildProps(city, roads) {
  const group = new THREE.Group(); const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.5 }); const mat2 = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.2 });
  const M = new THREE.Matrix4(), Qt = new THREE.Quaternion(), Ps = new THREE.Vector3(), Sc = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0); const P = {};
  const place = (geo, material, list, shadow) => { const im = new THREE.InstancedMesh(geo, material, list.length); list.forEach((l, i) => { Ps.set(l[0], 0.15, l[1]); Qt.setFromAxisAngle(up, l[2]); M.compose(Ps, Qt, Sc); im.setMatrixAt(i, M); }); im.castShadow = shadow; im.receiveShadow = true; group.add(im); return im; };
  // lamps along the main streets, arm reaching over the carriageway. lamp shape has its arm along +x.
  const lamps = [];
  for (const r of roads.list) { if (r.k > 2 || r.len < 30) continue; let side = hash(r.i) < 0.5 ? 1 : -1; for (let s = 12 + hash(r.i * 3) * 10; s < r.len; s += 34) { roads.at(r, s, side * (r.w / 2 + 0.55), P); const ax = -P.dz * side, az = P.dx * side; lamps.push([P.x, P.z, Math.atan2(-az, ax)]); if (!r.ow) side = -side; } }
  place(lampGeo(), mat, lamps, true);
  const sig = []; const S = city.things.signal; for (let i = 0; i < S.length; i += 2) { const n = roads.nearest(S[i], S[i + 1], 12, (r) => r.k <= 3); if (!n) continue; const r = n.r; sig.push([n.px + n.dz * (r.w / 2 + 0.5), n.pz - n.dx * (r.w / 2 + 0.5), Math.atan2(-n.dx, -n.dz)]); }
  place(signalGeo(), mat2, sig, true);
  const bs = []; const B = city.things.busstop; for (let i = 0; i < B.length; i += 2) { const n = roads.nearest(B[i], B[i + 1], 16, (r) => r.k <= 3); if (!n) continue; const r = n.r; const sx = B[i] - n.px, sz = B[i + 1] - n.pz; const side = sx * n.dz + sz * -n.dx >= 0 ? 1 : -1; const ox = n.dz * side, oz = -n.dx * side; bs.push([n.px + ox * (r.w / 2 + 1.5), n.pz + oz * (r.w / 2 + 1.5), Math.atan2(-ox, -oz)]); }
  place(shelterGeo(), mat2, bs, true);
  return { group, lamps: lamps.length, signals: sig.length, shelters: bs.length };
}
