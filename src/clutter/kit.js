import { THREE } from '../core.js';

// Small modelling kit for street clutter: a shape builder (MB) for prototypes, a compact
// per-cell accumulator (Target) that prototypes are stamped into, a cable builder (Wires),
// and the materials they share.

export const ATLAS = 2048;
export const WU = 16 / ATLAS, WV = 1 - 16 / ATLAS; // a plain white texel block sits at the atlas corner
const TAU = Math.PI * 2;
const _c = new THREE.Color();
export const C = (hex, mul = 1) => { _c.set(hex); return [_c.r * mul, _c.g * mul, _c.b * mul]; };
export const mulC = (c, m) => [c[0] * m, c[1] * m, c[2] * m];
const _m = new THREE.Matrix4(), _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3();

export class MB {
  constructor() { this.P = []; this.N = []; this.U = []; this.K = []; this.R = []; this.T = []; this.I = []; this.count = 0; this.M = new THREE.Matrix4(); this.NM = new THREE.Matrix3(); this.st = []; this.col = [1, 1, 1]; this.ro = 0.8; this.me = 0; this.rect = null; this.ti = 0; }
  // colour (linear rgb), roughness, metalness, atlas rect [u0, vBottom, u1, vTop] or null, tint slot 0/1/2
  set(col, ro = 0.8, me = 0, rect = null, ti = 0) { this.col = col; this.ro = ro; this.me = me; this.rect = rect; this.ti = ti; return this; }
  at(pos, rot, fn, sc = 1) {
    _m.compose(_v.set(pos[0], pos[1], pos[2]), _q.setFromEuler(_e.set(rot ? rot[0] : 0, rot ? rot[1] : 0, rot ? rot[2] : 0, 'YXZ')), typeof sc === 'number' ? _s.set(sc, sc, sc) : _s.set(sc[0], sc[1], sc[2]));
    this.st.push(this.M.clone()); this.M.multiply(_m); this.NM.getNormalMatrix(this.M); fn(); this.M.copy(this.st.pop()); this.NM.getNormalMatrix(this.M); return this;
  }
  v(x, y, z, nx, ny, nz, u = 0.5, w = 0.5) {
    const e = this.M.elements, n = this.NM.elements;
    this.P.push(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]);
    const a = n[0] * nx + n[3] * ny + n[6] * nz, b = n[1] * nx + n[4] * ny + n[7] * nz, c = n[2] * nx + n[5] * ny + n[8] * nz, l = Math.hypot(a, b, c) || 1; this.N.push(a / l, b / l, c / l);
    const r = this.rect; if (r) this.U.push(r[0] + (r[2] - r[0]) * u, r[1] + (r[3] - r[1]) * w); else this.U.push(WU, WV);
    this.K.push(this.col[0], this.col[1], this.col[2]); this.R.push(this.ro, this.me); this.T.push(this.ti); return this.count++;
  }
  // triangles are wound to agree with their vertex normals, so shapes never come out inside-out
  tri(a, b, c) {
    const P = this.P, N = this.N; const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2]; const ux = P[b * 3] - ax, uy = P[b * 3 + 1] - ay, uz = P[b * 3 + 2] - az, vx = P[c * 3] - ax, vy = P[c * 3 + 1] - ay, vz = P[c * 3 + 2] - az;
    const gx = uy * vz - uz * vy, gy = uz * vx - ux * vz, gz = ux * vy - uy * vx; const d = gx * (N[a * 3] + N[b * 3] + N[c * 3]) + gy * (N[a * 3 + 1] + N[b * 3 + 1] + N[c * 3 + 1]) + gz * (N[a * 3 + 2] + N[b * 3 + 2] + N[c * 3 + 2]);
    if (d >= 0) this.I.push(a, b, c); else this.I.push(a, c, b);
  }
  quadI(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d); }
  mark() { return [this.count, this.I.length]; }
  // give everything made since `mark` a back face (for sheets seen from both sides)
  twoSided(mark) { const [v0, i0] = mark, v1 = this.count, i1 = this.I.length; const off = v1 - v0;
    for (let i = v0; i < v1; i++) { this.P.push(this.P[i * 3], this.P[i * 3 + 1], this.P[i * 3 + 2]); this.N.push(-this.N[i * 3], -this.N[i * 3 + 1], -this.N[i * 3 + 2]); this.U.push(this.U[i * 2], this.U[i * 2 + 1]); this.K.push(this.K[i * 3], this.K[i * 3 + 1], this.K[i * 3 + 2]); this.R.push(this.R[i * 2], this.R[i * 2 + 1]); this.T.push(this.T[i]); this.count++; }
    for (let i = i0; i < i1; i += 3) this.I.push(this.I[i] + off, this.I[i + 2] + off, this.I[i + 1] + off); return this; }
  // multiply the colour of everything made since `mark` (cheap shading tricks: darker undersides and so on)
  shade(mark, fn) { for (let i = mark[0]; i < this.count; i++) { const k = fn(this.P[i * 3], this.P[i * 3 + 1], this.P[i * 3 + 2]); this.K[i * 3] *= k; this.K[i * 3 + 1] *= k; this.K[i * 3 + 2] *= k; } return this; }

  // box on the ground plane: x and z centred, y from 0 to h. bev rounds the edges. fr = { px, nx, py, ny, pz, nz } per-face rects
  box(w, h, d, bev = 0, fr = null) {
    const lo = [-w / 2, 0, -d / 2], hi = [w / 2, h, d / 2], base = this.rect, id = {}, nm = ['x', 'y', 'z'];
    for (const [a, b, c] of [[0, 1, 2], [1, 2, 0], [2, 0, 1]]) for (const s of [-1, 1]) {
      const key = (s > 0 ? 'p' : 'n') + nm[a]; this.rect = fr && key in fr ? fr[key] : base; const q = [];
      for (const [sb, sc] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const p = [0, 0, 0], sg = [0, 0, 0]; p[a] = s > 0 ? hi[a] : lo[a]; p[b] = sb > 0 ? hi[b] - bev : lo[b] + bev; p[c] = sc > 0 ? hi[c] - bev : lo[c] + bev; sg[a] = s; sg[b] = sb; sg[c] = sc;
        const n = [0, 0, 0]; n[a] = s; const fx = (p[0] - lo[0]) / w, fy = (p[1] - lo[1]) / h, fz = (p[2] - lo[2]) / d; let u, v;
        if (a === 0) { u = s > 0 ? 1 - fz : fz; v = fy; } else if (a === 2) { u = s > 0 ? fx : 1 - fx; v = fy; } else { u = fx; v = s > 0 ? 1 - fz : fz; }
        const i = this.v(p[0], p[1], p[2], n[0], n[1], n[2], u, v); id[a + ':' + sg.join(',')] = i; q.push(i); }
      this.quadI(q[0], q[1], q[2], q[3]);
    }
    this.rect = base; if (!(bev > 0)) return this;
    const F = (a, sx, sy, sz) => id[a + ':' + sx + ',' + sy + ',' + sz];
    for (const [a, b, c] of [[0, 1, 2], [1, 2, 0], [2, 0, 1]]) for (const sa of [-1, 1]) for (const sb of [-1, 1]) { const g = (ax, sc) => { const sg = [0, 0, 0]; sg[a] = sa; sg[b] = sb; sg[c] = sc; return F(ax, sg[0], sg[1], sg[2]); }; this.quadI(g(a, -1), g(a, 1), g(b, 1), g(b, -1)); }
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) this.tri(F(0, sx, sy, sz), F(1, sx, sy, sz), F(2, sx, sy, sz));
    return this;
  }
  // upright cylinder or cone frustum, y from 0 to h
  cyl(r0, r1, h, n = 8, capB = false, capT = true) {
    const sl = (r0 - r1) / h, il = 1 / Math.hypot(1, sl), b = this.count;
    for (let i = 0; i <= n; i++) { const a = (i / n) * TAU, c = Math.cos(a), s = Math.sin(a); this.v(c * r0, 0, s * r0, c * il, sl * il, s * il, i / n, 0); this.v(c * r1, h, s * r1, c * il, sl * il, s * il, i / n, 1); }
    for (let i = 0; i < n; i++) this.quadI(b + i * 2, b + i * 2 + 1, b + i * 2 + 3, b + i * 2 + 2);
    for (const [on, y, r, ny] of [[capB, 0, r0, -1], [capT, h, r1, 1]]) { if (!on || r <= 0) continue; const cb = this.count; this.v(0, y, 0, 0, ny, 0, 0.5, 0.5); for (let i = 0; i < n; i++) { const a = (i / n) * TAU; this.v(Math.cos(a) * r, y, Math.sin(a) * r, 0, ny, 0, 0.5 + Math.cos(a) * 0.5, 0.5 + Math.sin(a) * 0.5); } for (let i = 0; i < n; i++) this.tri(cb, cb + 1 + i, cb + 1 + ((i + 1) % n)); }
    return this;
  }
  // shape turned around the y axis. profile = [[radius, y], ...]; repeat a point to make a hard edge
  lathe(prof, n = 8) {
    const m = prof.length, nr = [], b = this.count; const segN = (i) => { const dr = prof[i + 1][0] - prof[i][0], dy = prof[i + 1][1] - prof[i][1], l = Math.hypot(dr, dy); return l < 1e-6 ? null : [dy / l, -dr / l]; };
    for (let i = 0; i < m; i++) { const L = i > 0 ? segN(i - 1) : null, R = i < m - 1 ? segN(i) : null; let x = 0, y = 0; if (L) { x += L[0]; y += L[1]; } if (R) { x += R[0]; y += R[1]; } const l = Math.hypot(x, y) || 1; nr.push([x / l, y / l]); }
    let len = 0; const vv = [0]; for (let i = 1; i < m; i++) { len += Math.hypot(prof[i][0] - prof[i - 1][0], prof[i][1] - prof[i - 1][1]); vv.push(len); }
    for (let j = 0; j <= n; j++) { const a = (j / n) * TAU, c = Math.cos(a), s = Math.sin(a); for (let i = 0; i < m; i++) this.v(c * prof[i][0], prof[i][1], s * prof[i][0], c * nr[i][0], nr[i][1], s * nr[i][0], j / n, len ? vv[i] / len : 0); }
    for (let j = 0; j < n; j++) for (let i = 0; i < m - 1; i++) { if (!segN(i)) continue; const p = b + j * m + i, q = b + (j + 1) * m + i; if (prof[i][0] < 1e-6) this.tri(p, p + 1, q + 1); else if (prof[i + 1][0] < 1e-6) this.tri(p, p + 1, q); else this.quadI(p, p + 1, q + 1, q); }
    return this;
  }
  // tube along a list of points [[x, y, z], ...]; r is one radius or one per point
  tube(pts, r, n = 5, capA = false, capB = false) {
    const m = pts.length, b = this.count; let px = 0, py = 0, pz = 0;
    for (let i = 0; i < m; i++) { const A = pts[Math.max(0, i - 1)], B = pts[Math.min(m - 1, i + 1)]; let tx = B[0] - A[0], ty = B[1] - A[1], tz = B[2] - A[2]; const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
      if (i === 0) { if (Math.abs(ty) > 0.9) { px = 1; py = 0; pz = 0; } else { px = 0; py = 1; pz = 0; } }
      const d = px * tx + py * ty + pz * tz; px -= tx * d; py -= ty * d; pz -= tz * d; const pl = Math.hypot(px, py, pz) || 1; px /= pl; py /= pl; pz /= pl; const qx = ty * pz - tz * py, qy = tz * px - tx * pz, qz = tx * py - ty * px; const rr = typeof r === 'number' ? r : r[i];
      for (let j = 0; j <= n; j++) { const a = (j / n) * TAU, c = Math.cos(a), s = Math.sin(a); const nx = px * c + qx * s, ny = py * c + qy * s, nz = pz * c + qz * s; this.v(pts[i][0] + nx * rr, pts[i][1] + ny * rr, pts[i][2] + nz * rr, nx, ny, nz, j / n, i / (m - 1)); }
      if ((i === 0 && capA) || (i === m - 1 && capB)) { const sg = i === 0 ? -1 : 1, cb = this.count; this.v(pts[i][0], pts[i][1], pts[i][2], tx * sg, ty * sg, tz * sg); for (let j = 0; j < n; j++) { const a = (j / n) * TAU, c = Math.cos(a), s = Math.sin(a); this.v(pts[i][0] + (px * c + qx * s) * rr, pts[i][1] + (py * c + qy * s) * rr, pts[i][2] + (pz * c + qz * s) * rr, tx * sg, ty * sg, tz * sg); } for (let j = 0; j < n; j++) this.tri(cb, cb + 1 + j, cb + 1 + ((j + 1) % n)); }
    }
    const row = n + 1; let o = b; for (let i = 0; i < m - 1; i++) { const a0 = o, a1 = o + row + ((i === 0 && capA) ? n + 1 : 0); for (let j = 0; j < n; j++) this.quadI(a0 + j, a1 + j, a1 + j + 1, a0 + j + 1); o = a1; }
    return this;
  }
  // ellipsoid centred on the origin; lat0..lat1 in -1..1 cuts it into a dome or a band
  ball(rx, ry, rz, seg = 8, rings = 5, lat0 = -1, lat1 = 1) {
    const b = this.count; for (let i = 0; i <= rings; i++) { const t = lat0 + ((lat1 - lat0) * i) / rings, th = (t * Math.PI) / 2, cy = Math.sin(th), cr = Math.cos(th); for (let j = 0; j <= seg; j++) { const a = (j / seg) * TAU, x = Math.cos(a) * cr, z = Math.sin(a) * cr; this.v(x * rx, cy * ry, z * rz, x / rx, cy / ry, z / rz, j / seg, i / rings); } }
    for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) { const p = b + i * (seg + 1) + j, q = p + seg + 1; this.quadI(p, q, q + 1, p + 1); } return this;
  }
  // heap: the top half of an ellipsoid sitting on y = 0, texture laid over it from above, edge made uneven by `lump`
  dome(rx, ry, rz, seg = 8, rings = 3, lump = 0) {
    const b = this.count; for (let i = 0; i <= rings; i++) { const th = (i / rings) * Math.PI / 2, cy = Math.sin(th), cr = Math.cos(th); for (let j = 0; j <= seg; j++) { const a = (j / seg) * TAU, k = 1 + lump * Math.sin((j % seg) * 2.4 + i * 1.7) * (i < rings ? 1 : 0), x = Math.cos(a) * cr * k, z = Math.sin(a) * cr * k, yy = cy * (1 + lump * 0.6 * Math.sin((j % seg) * 1.3 + i * 2.9) * (i > 0 && i < rings ? 1 : 0)); this.v(x * rx, yy * ry, z * rz, x / rx, (cy + 0.25) / ry, z / rz, 0.5 + x * 0.46, 0.5 + z * 0.46); } }
    for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) { const p = b + i * (seg + 1) + j, q = p + seg + 1; this.quadI(p, q, q + 1, p + 1); } return this;
  }
  // ring lying flat (axis y), R to the tube centre
  torus(R, r, n = 12, m = 5, arc = TAU) {
    const b = this.count, full = Math.abs(arc - TAU) < 1e-4; for (let i = 0; i <= n; i++) { const a = (i / n) * arc, ca = Math.cos(a), sa = Math.sin(a); for (let j = 0; j <= m; j++) { const t = (j / m) * TAU, ct = Math.cos(t), st = Math.sin(t); this.v((R + r * ct) * ca, r * st, (R + r * ct) * sa, ct * ca, st, ct * sa, i / n, j / m); } }
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const p = b + i * (m + 1) + j, q = p + m + 1; this.quadI(p, q, q + 1, p + 1); } void full; return this;
  }
  // flat four-cornered sheet; corners a, b, c, d go round, texture bottom edge is a→b
  quad(a, b, c, d, two = false, nrm = null) {
    let nx, ny, nz; if (nrm) [nx, ny, nz] = nrm; else { const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2]; nx = uy * vz - uz * vy; ny = uz * vx - ux * vz; nz = ux * vy - uy * vx; }
    const mk = this.mark(); const i = this.v(a[0], a[1], a[2], nx, ny, nz, 0, 0); this.v(b[0], b[1], b[2], nx, ny, nz, 1, 0); this.v(c[0], c[1], c[2], nx, ny, nz, 1, 1); this.v(d[0], d[1], d[2], nx, ny, nz, 0, 1); this.quadI(i, i + 1, i + 2, i + 3); if (two) this.twoSided(mk); return this;
  }
  // flat disc facing +y at y = 0, texture mapped across it
  disc(r, n = 12, two = false) { const mk = this.mark(), cb = this.count; this.v(0, 0, 0, 0, 1, 0, 0.5, 0.5); for (let i = 0; i < n; i++) { const a = (i / n) * TAU; this.v(Math.cos(a) * r, 0, Math.sin(a) * r, 0, 1, 0, 0.5 + Math.cos(a) * 0.5, 0.5 - Math.sin(a) * 0.5); } for (let i = 0; i < n; i++) this.tri(cb, cb + 1 + i, cb + 1 + ((i + 1) % n)); if (two) this.twoSided(mk); return this; }
  // convex outline in the x-y plane pushed out along z (centred), flat-shaded sides
  prism(poly, depth, caps = true) {
    const m = poly.length, h = depth / 2; let ar = 0; for (let i = 0; i < m; i++) { const j = (i + 1) % m; ar += poly[i][0] * poly[j][1] - poly[j][0] * poly[i][1]; } const sg = ar > 0 ? 1 : -1;
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const p of poly) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    for (let i = 0; i < m; i++) { const a = poly[i], b = poly[(i + 1) % m]; const ex = b[0] - a[0], ey = b[1] - a[1], l = Math.hypot(ex, ey) || 1; const nx = (ey / l) * sg, ny = (-ex / l) * sg; const k = this.count; this.v(a[0], a[1], -h, nx, ny, 0, 0, 0); this.v(b[0], b[1], -h, nx, ny, 0, 1, 0); this.v(b[0], b[1], h, nx, ny, 0, 1, 1); this.v(a[0], a[1], h, nx, ny, 0, 0, 1); this.quadI(k, k + 1, k + 2, k + 3); }
    if (caps) for (const z of [-h, h]) { const k = this.count; for (const p of poly) this.v(p[0], p[1], z, 0, 0, z > 0 ? 1 : -1, z > 0 ? (p[0] - x0) / (x1 - x0) : 1 - (p[0] - x0) / (x1 - x0), (p[1] - y0) / (y1 - y0)); for (let i = 1; i < m - 1; i++) this.tri(k, k + i, k + i + 1); }
    return this;
  }
  done() { return { pos: new Float32Array(this.P), nrm: new Float32Array(this.N), uv: new Float32Array(this.U), col: new Float32Array(this.K), pbr: new Float32Array(this.R), tint: new Uint8Array(this.T), idx: new Uint32Array(this.I), count: this.count, tris: this.I.length / 3 }; }
}

const WH = [1, 1, 1];
const u8 = (v) => (v <= 0 ? 0 : v >= 1 ? 255 : (v * 255 + 0.5) | 0);
// Per-cell mesh data in compact types (24 bytes a vertex)
export class Target {
  // ox, oz: where the mesh made from this will stand; every point is stored from there (see Geo.build in core.js)
  constructor(cap = 2048) { this.ox = 0; this.oz = 0; this.n = 0; this.ni = 0; this.cv = cap; this.ci = cap * 3; this.pos = new Float32Array(cap * 3); this.nrm = new Int8Array(cap * 3); this.uv = new Uint16Array(cap * 2); this.col = new Uint8Array(cap * 3); this.pbr = new Uint8Array(cap * 2); this.idx = new Uint32Array(cap * 3); }
  need(nv, ni) {
    if (this.n + nv > this.cv) { let c = this.cv; while (c < this.n + nv) c *= 2; const g = (A, k) => { const o = new A.constructor(c * k); o.set(A.subarray(0, this.n * k)); return o; }; this.pos = g(this.pos, 3); this.nrm = g(this.nrm, 3); this.uv = g(this.uv, 2); this.col = g(this.col, 3); this.pbr = g(this.pbr, 2); this.cv = c; }
    if (this.ni + ni > this.ci) { let c = this.ci; while (c < this.ni + ni) c *= 2; const o = new Uint32Array(c); o.set(this.idx.subarray(0, this.ni)); this.idx = o; this.ci = c; }
  }
  // stamp a prototype with a 4x4 matrix (elements array); ta/tb recolour its tint slots
  add(p, e, ta = WH, tb = WH) {
    this.need(p.count, p.idx.length); const n0 = this.n, P = p.pos, N = p.nrm, U = p.uv, K = p.col, R = p.pbr, T = p.tint; const pos = this.pos, nrm = this.nrm, uv = this.uv, col = this.col, pbr = this.pbr;
    const sc = 1 / (Math.hypot(e[0], e[1], e[2]) || 1), ox = this.ox, oz = this.oz;
    for (let i = 0; i < p.count; i++) { const o = (n0 + i) * 3, s = i * 3; const x = P[s], y = P[s + 1], z = P[s + 2], a = N[s], b = N[s + 1], c = N[s + 2];
      pos[o] = e[0] * x + e[4] * y + e[8] * z + e[12] - ox; pos[o + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; pos[o + 2] = e[2] * x + e[6] * y + e[10] * z + e[14] - oz;
      nrm[o] = (e[0] * a + e[4] * b + e[8] * c) * sc * 127; nrm[o + 1] = (e[1] * a + e[5] * b + e[9] * c) * sc * 127; nrm[o + 2] = (e[2] * a + e[6] * b + e[10] * c) * sc * 127;
      const t = T[i] === 1 ? ta : T[i] === 2 ? tb : WH; col[o] = u8(K[s] * t[0]); col[o + 1] = u8(K[s + 1] * t[1]); col[o + 2] = u8(K[s + 2] * t[2]);
      const q = (n0 + i) * 2; uv[q] = U[i * 2] * 65535; uv[q + 1] = U[i * 2 + 1] * 65535; pbr[q] = u8(R[i * 2]); pbr[q + 1] = u8(R[i * 2 + 1]); }
    const I = p.idx, idx = this.idx, i0 = this.ni; for (let i = 0; i < I.length; i++) idx[i0 + i] = I[i] + n0; this.n += p.count; this.ni += I.length;
  }
  // a loose four-cornered sheet (corners go round; texture bottom edge is a→b)
  quad(a, b, c, d, rect, col = WH, ro = 0.8, me = 0, two = false, nrm = null) {
    this.need(two ? 8 : 4, two ? 12 : 6); let nx, ny, nz; if (nrm) [nx, ny, nz] = nrm; else { const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2]; nx = uy * vz - uz * vy; ny = uz * vx - ux * vz; nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l; }
    const U = rect ? [rect[0], rect[1], rect[2], rect[1], rect[2], rect[3], rect[0], rect[3]] : [WU, WV, WU, WV, WU, WV, WU, WV]; const P = [a, b, c, d];
    for (let s = 0; s < (two ? 2 : 1); s++) { const n0 = this.n, sg = s ? -1 : 1; for (let i = 0; i < 4; i++) { const o = (n0 + i) * 3, q = (n0 + i) * 2; this.pos[o] = P[i][0] - this.ox; this.pos[o + 1] = P[i][1]; this.pos[o + 2] = P[i][2] - this.oz; this.nrm[o] = nx * sg * 127; this.nrm[o + 1] = ny * sg * 127; this.nrm[o + 2] = nz * sg * 127; this.col[o] = u8(col[0]); this.col[o + 1] = u8(col[1]); this.col[o + 2] = u8(col[2]); this.uv[q] = U[i * 2] * 65535; this.uv[q + 1] = U[i * 2 + 1] * 65535; this.pbr[q] = u8(ro); this.pbr[q + 1] = u8(me); }
      const I = s ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]; for (let i = 0; i < 6; i++) this.idx[this.ni + i] = n0 + I[i]; this.n += 4; this.ni += 6; }
  }
  get empty() { return this.ni === 0; }
  get tris() { return this.ni / 3; }
  build() {
    const g = new THREE.BufferGeometry(), n = this.n;
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.slice(0, n * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(this.nrm.slice(0, n * 3), 3, true)); g.setAttribute('uv', new THREE.BufferAttribute(this.uv.slice(0, n * 2), 2, true));
    g.setAttribute('color', new THREE.BufferAttribute(this.col.slice(0, n * 3), 3, true)); g.setAttribute('pbr', new THREE.BufferAttribute(this.pbr.slice(0, n * 2), 2, true));
    g.setIndex(new THREE.BufferAttribute(n > 65535 ? this.idx.slice(0, this.ni) : Uint16Array.from(this.idx.subarray(0, this.ni)), 1)); g.computeBoundingSphere(); g.computeBoundingBox(); return g;
  }
}
const IDENT = new THREE.Matrix4().elements;
export const addMB = (target, mb) => target.add(mb.done(), IDENT);

// Hanging cables: thin tubes with their true radius stored, so the shader can keep them at least a pixel wide and fade them
export class Wires {
  constructor(cap = 4096) { this.ox = 0; this.oz = 0; this.n = 0; this.ni = 0; this.cv = cap; this.ci = cap * 4; this.pos = new Float32Array(cap * 3); this.nrm = new Int8Array(cap * 3); this.col = new Uint8Array(cap * 3); this.rad = new Float32Array(cap); this.idx = new Uint32Array(cap * 4); }
  need(nv, ni) {
    if (this.n + nv > this.cv) { let c = this.cv; while (c < this.n + nv) c *= 2; const g = (A, k) => { const o = new A.constructor(c * k); o.set(A.subarray(0, this.n * k)); return o; }; this.pos = g(this.pos, 3); this.nrm = g(this.nrm, 3); this.col = g(this.col, 3); this.rad = g(this.rad, 1); this.cv = c; }
    if (this.ni + ni > this.ci) { let c = this.ci; while (c < this.ni + ni) c *= 2; const o = new Uint32Array(c); o.set(this.idx.subarray(0, this.ni)); this.idx = o; this.ci = c; }
  }
  // a path of points [x, y, z, x, y, z, ...]
  path(pts, r, sides = 3, col = 14) {
    const m = pts.length / 3; this.need(m * sides, (m - 1) * sides * 6); const b = this.n; let px = 0, py = 1, pz = 0;
    for (let i = 0; i < m; i++) { const ia = Math.max(0, i - 1) * 3, ib = Math.min(m - 1, i + 1) * 3; let tx = pts[ib] - pts[ia], ty = pts[ib + 1] - pts[ia + 1], tz = pts[ib + 2] - pts[ia + 2]; const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
      if (i === 0 && Math.abs(ty) > 0.9) { px = 1; py = 0; }
      const d = px * tx + py * ty + pz * tz; px -= tx * d; py -= ty * d; pz -= tz * d; const pl = Math.hypot(px, py, pz) || 1; px /= pl; py /= pl; pz /= pl; const qx = ty * pz - tz * py, qy = tz * px - tx * pz, qz = tx * py - ty * px;
      for (let j = 0; j < sides; j++) { const a = (j / sides) * TAU, c = Math.cos(a), s = Math.sin(a), nx = px * c + qx * s, ny = py * c + qy * s, nz = pz * c + qz * s, o = (this.n) * 3; this.pos[o] = pts[i * 3] + nx * r - this.ox; this.pos[o + 1] = pts[i * 3 + 1] + ny * r; this.pos[o + 2] = pts[i * 3 + 2] + nz * r - this.oz; this.nrm[o] = nx * 127; this.nrm[o + 1] = ny * 127; this.nrm[o + 2] = nz * 127; this.col[o] = this.col[o + 1] = this.col[o + 2] = col; this.rad[this.n] = r; this.n++; } }
    for (let i = 0; i < m - 1; i++) for (let j = 0; j < sides; j++) { const k = (j + 1) % sides, a = b + i * sides + j, a2 = b + i * sides + k, c = a + sides, c2 = a2 + sides, o = this.ni; this.idx[o] = a; this.idx[o + 1] = c; this.idx[o + 2] = c2; this.idx[o + 3] = a; this.idx[o + 4] = c2; this.idx[o + 5] = a2; this.ni += 6; }
  }
  // a cable hanging between two points; sag is the drop at mid-span in metres
  cable(ax, ay, az, bx, by, bz, sag, r, seg = 8, sides = 3, col = 14, side = 0) {
    const pts = new Float64Array((seg + 1) * 3); const L = Math.hypot(bx - ax, bz - az) || 1, ox = -(bz - az) / L, oz = (bx - ax) / L;
    for (let i = 0; i <= seg; i++) { const t = i / seg, k = 4 * t * (1 - t); pts[i * 3] = ax + (bx - ax) * t + ox * side * k; pts[i * 3 + 1] = ay + (by - ay) * t - sag * k; pts[i * 3 + 2] = az + (bz - az) * t + oz * side * k; }
    this.path(pts, r, sides, col);
  }
  get empty() { return this.ni === 0; }
  get tris() { return this.ni / 3; }
  build() { const g = new THREE.BufferGeometry(), n = this.n; g.setAttribute('position', new THREE.BufferAttribute(this.pos.slice(0, n * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(this.nrm.slice(0, n * 3), 3, true)); g.setAttribute('color', new THREE.BufferAttribute(this.col.slice(0, n * 3), 3, true)); g.setAttribute('aRad', new THREE.BufferAttribute(this.rad.slice(0, n), 1)); g.setIndex(new THREE.BufferAttribute(this.idx.slice(0, this.ni), 1)); g.computeBoundingSphere(); g.computeBoundingBox(); return g; }
}

// ---------- materials ----------
const pbrPatch = (m, key) => {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 pbr; varying vec2 vPbr;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPbr = pbr;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vPbr;').replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= vPbr.x;').replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= vPbr.y;');
  };
  m.customProgramCacheKey = () => key; return m;
};
// everything solid: one atlas, vertex colour, per-vertex roughness and metalness, cut-outs by alpha test
export function solidMaterial(tex) { return pbrPatch(new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: 1, metalness: 1, alphaTest: 0.42 }), 'clutterSolid'); }
// thin marks lying on the road or the paving
export function decalMaterial(tex) { return pbrPatch(new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: 1, metalness: 1, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), 'clutterDecal'); }
export function wireMaterial() {
  // matt and unlit by the sky: a cable seen against the sky reads as a black line, never a shiny grey one
  const m = new THREE.MeshLambertMaterial({ color: 0x6a6a6a, vertexColors: true, transparent: true, depthWrite: false });
  const uPx = { value: 0.001 }; m.userData.uPx = uPx;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uPx = uPx;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aRad; uniform float uPx; varying float vThin;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n{ vec4 mvc = modelViewMatrix * vec4(position, 1.0); float want = max(1e-5, -mvc.z * uPx); vThin = clamp(aRad / want, 0.0, 1.0); transformed += normalize(normal) * max(0.0, want - aRad); }');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vThin;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= pow(vThin, 0.65);');
  };
  m.customProgramCacheKey = () => 'clutterWire'; return m;
}
