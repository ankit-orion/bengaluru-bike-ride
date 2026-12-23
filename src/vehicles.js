// Procedural Indian street vehicles, geometry only (no textures needed, one optional).
//
// Conventions: metres. Origin on the ground at the centre of the footprint.
// Forward is +Z, up is +Y. In this right-handed frame the vehicle's LEFT side
// is +X and its RIGHT side is -X. India drives on the left, so the kerb side /
// bus doors are on +X and the driver of a car sits on -X.
//
// buildVehicleGeometry(kind, lod = 0) returns, per kind and level of detail:
//   paint     position + normal            body colour comes from instanceColor
//   trim      position + normal + color    plastics, rubber, tyres, canvas (linear rgb per vertex)
//   glass     position + normal            windows, visors
//   chrome    position + normal + color    bright metal: alloy rims, bezels, bars, exhausts, mirror faces
//   lights    position + normal + color    lamp lenses (head warm white, tail red, indicators amber)
//   interior  position + normal + color    seats, dashboard, door cards, steering wheel
//   plate     position + normal + uv       number plates, uv into createPlateTexture()
// plus length / width / height, `wheels` [{x, y, z, radius, width}] and
// `anchors` (seat and handlebar positions for riders; the supercar also has `eye`, the driver's eye).
// 'supercar' is the last kind: a low mid-engined two-seater of our own design, also the car the player can drive.
// buildPlayerVehicle('supercar' | 'motorbike') returns the same model taken apart (body, each road wheel, the car's
// steering wheel) so that the wheels can spin and steer: see the comment on that function.
// At lod 1 chrome, interior and plate are folded into trim and come back null.
// At lod 2 (far away, about a tenth of lod 1) everything is one part, `far`, with a
// `paintMask` attribute: 1 where the instance colour applies, 0 elsewhere.
// Normals are finished here: smooth where the surface is curved, split where
// there is a real crease. Do not run toCreasedNormals on these.

import * as THREE from 'three';

export const VEHICLE_KINDS = ['hatch', 'sedan', 'suv', 'auto', 'bus', 'scooter', 'motorbike', 'tempo', 'supercar', 'cruiser'];

export const VEHICLE_PARTS = [
  { name: 'paint', attributes: ['position', 'normal'], instanceColor: true, lods: [0, 1], material: 'white clearcoat car paint, tinted per instance by the body colour' },
  { name: 'trim', attributes: ['position', 'normal', 'color'], lods: [0, 1], material: 'vertex-coloured plastic, rubber and canvas: roughness about 0.62, metalness 0.15' },
  { name: 'glass', attributes: ['position', 'normal'], lods: [0, 1], material: 'dark tinted see-through glass with strong reflections, drawn after the opaque parts, no shadow casting' },
  { name: 'chrome', attributes: ['position', 'normal', 'color'], lods: [0], material: 'vertex-coloured polished metal: metalness 1, roughness about 0.22' },
  { name: 'lights', attributes: ['position', 'normal', 'color'], lods: [0, 1], material: 'vertex-coloured glossy lens, the same colour added as emissive when lamps are on' },
  { name: 'interior', attributes: ['position', 'normal', 'color'], lods: [0], material: 'vertex-coloured matte fabric and plastic: roughness about 0.9, metalness 0' },
  { name: 'plate', attributes: ['position', 'normal', 'uv'], lods: [0], material: 'number plate texture from createPlateTexture(), roughness about 0.5' },
  { name: 'far', attributes: ['position', 'normal', 'color', 'paintMask'], instanceColor: true, lods: [2], material: 'one vertex-coloured material for the whole far-away vehicle; the instance colour tints only where paintMask is 1' },
];

// ---------------------------------------------------------------- materials
const M_PAINT = 0, M_TRIM = 1, M_GLASS = 2, M_CHROME = 3, M_LIGHT = 4, M_INT = 5;
const N_MAT = 6;
const PAINT = [M_PAINT, null];
const GLASS = [M_GLASS, null];
const trim = (r, g, b) => [M_TRIM, [r, g, b]];
const metal = (r, g = r, b = r) => [M_CHROME, [r, g, b]];
const lamp = (r, g, b) => [M_LIGHT, [r, g, b]];
const cabin = (r, g = r, b = r) => [M_INT, [r, g, b]];

// linear rgb
const T = {
  tyre: trim(0.016, 0.016, 0.018),
  tyreWall: trim(0.022, 0.022, 0.024),
  under: trim(0.012, 0.012, 0.014),
  bumper: trim(0.028, 0.03, 0.032),
  clad: trim(0.024, 0.024, 0.027),
  grille: trim(0.008, 0.008, 0.01),
  gap: trim(0.006, 0.006, 0.007),
  rubber: trim(0.010, 0.010, 0.011),
  black: trim(0.012, 0.012, 0.013),
  gloss: trim(0.006, 0.006, 0.008),
  seat: trim(0.028, 0.026, 0.025),
  seatBrown: trim(0.07, 0.04, 0.025),
  metal: trim(0.14, 0.14, 0.15),
  engine: trim(0.27, 0.27, 0.28),
  steel: trim(0.33, 0.33, 0.34),
  steelDark: trim(0.10, 0.10, 0.105),
  hood: trim(0.80, 0.52, 0.02),
  hoodDark: trim(0.60, 0.38, 0.015),
  board: trim(0.015, 0.015, 0.018),
  boardLit: trim(0.85, 0.42, 0.03),
  door: trim(0.07, 0.075, 0.08),
  deck: trim(0.25, 0.26, 0.27),
  deckFloor: trim(0.11, 0.11, 0.115),
  mat: trim(0.02, 0.02, 0.022),
  hatch: trim(0.5, 0.5, 0.5),
  cream: trim(0.78, 0.74, 0.62),
  flap: trim(0.02, 0.02, 0.02),
  plateW: trim(0.80, 0.80, 0.77),
  plateY: trim(0.80, 0.55, 0.03),
  meter: trim(0.55, 0.06, 0.04),
  silver: trim(0.42, 0.43, 0.44),
};
const C = {
  chrome: metal(0.88),
  alloy: metal(0.62, 0.63, 0.65),
  alloyDark: metal(0.20, 0.20, 0.215),
  steel: metal(0.45, 0.45, 0.46),
  mirror: metal(0.95),
  pipe: metal(0.55, 0.52, 0.48),
  disc: metal(0.50, 0.50, 0.52),
};
const L = {
  head: lamp(1.0, 0.96, 0.84),
  housing: lamp(0.12, 0.125, 0.135),
  headLo: lamp(0.36, 0.37, 0.38),
  headDim: lamp(0.5, 0.5, 0.48),
  tail: lamp(0.62, 0.012, 0.010),
  tailDark: lamp(0.30, 0.008, 0.008),
  amber: lamp(0.95, 0.36, 0.02),
  white: lamp(0.85, 0.85, 0.85),
  reflector: lamp(0.42, 0.01, 0.01),
};
const I = {
  dark: cabin(0.018, 0.018, 0.02),
  floor: cabin(0.012, 0.012, 0.013),
  card: cabin(0.07, 0.07, 0.075),
  roof: cabin(0.30, 0.29, 0.27),
  seat: cabin(0.045, 0.045, 0.05),
  seatGrey: cabin(0.12, 0.12, 0.125),
  seatBeige: cabin(0.32, 0.27, 0.20),
  seatBlue: cabin(0.05, 0.09, 0.20),
  seatBrown: cabin(0.10, 0.055, 0.03),
  dash: cabin(0.022, 0.022, 0.024),
  wheel: cabin(0.012, 0.012, 0.012),
  pole: cabin(0.55, 0.55, 0.50),
};

// level of detail for the build in progress: 0 full, 1 reduced
let LOD = 0;
const sg = (n, lo) => (LOD ? (lo ?? Math.max(4, Math.round(n * 0.42))) : n);

// ------------------------------------------------------------- vector utils
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const lerp = (a, b, t) => a + (b - a) * t;
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sq = (v) => v * v;
const RAD = Math.PI / 180;

// piecewise-linear keyframes [[u, v], ...], clamped
function key(keys, u) {
  if (u <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (u <= keys[i][0]) {
      const a = keys[i - 1], b = keys[i];
      return a[1] + (b[1] - a[1]) * ((u - a[0]) / (b[0] - a[0] || 1));
    }
  }
  return keys[keys.length - 1][1];
}
// smooth keyframes (Catmull-Rom through the keys, monotone clamped)
function skey(keys, u) {
  const n = keys.length;
  if (u <= keys[0][0]) return keys[0][1];
  if (u >= keys[n - 1][0]) return keys[n - 1][1];
  let i = 1;
  while (u > keys[i][0]) i++;
  const p1 = keys[i - 1], p2 = keys[i], p0 = keys[Math.max(0, i - 2)], p3 = keys[Math.min(n - 1, i + 1)];
  const h = p2[0] - p1[0], t = (u - p1[0]) / h;
  let m1 = i - 2 >= 0 ? (p2[1] - p0[1]) / (p2[0] - p0[0]) : (p2[1] - p1[1]) / h;
  let m2 = i + 1 < n ? (p3[1] - p1[1]) / (p3[0] - p1[0]) : (p2[1] - p1[1]) / h;
  const d = (p2[1] - p1[1]) / h;
  if (d === 0) { m1 = 0; m2 = 0; } else {
    if (m1 / d < 0) m1 = 0; if (m2 / d < 0) m2 = 0;
    if (m1 / d > 3) m1 = 3 * d; if (m2 / d > 3) m2 = 3 * d;
  }
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * p1[1] + (t3 - 2 * t2 + t) * h * m1 + (-2 * t3 + 3 * t2) * p2[1] + (t3 - t2) * h * m2;
}

// quarter-ellipse plan rounding: inset at distance u from an end
function ell(u, p) {
  if (!p || u >= p.D) return 0;
  const t = 1 - Math.max(0, u) / p.D;
  return p.c * (1 - Math.sqrt(Math.max(0, 1 - t * t)));
}

const mk = (a, b, c, t) => ({ a, b, c, t });
const flip = (tris) => { for (const t of tris) { const b = t.b; t.b = t.c; t.c = b; } return tris; };
const xf = (tris, f) => tris.map((t) => mk(f(t.a), f(t.b), f(t.c), t.t));
const move = (tris, dx, dy, dz) => xf(tris, (p) => [p[0] + dx, p[1] + dy, p[2] + dz]);
const mirrorX = (tris) => flip(xf(tris, (p) => [-p[0], p[1], p[2]]));
// rotate about an axis ('x' | 'y' | 'z') through pivot
function rot(tris, axis, ang, pv = [0, 0, 0]) {
  const c = Math.cos(ang), s = Math.sin(ang);
  return xf(tris, (p) => {
    const x = p[0] - pv[0], y = p[1] - pv[1], z = p[2] - pv[2];
    if (axis === 'x') return [pv[0] + x, pv[1] + y * c - z * s, pv[2] + y * s + z * c];
    if (axis === 'y') return [pv[0] + x * c + z * s, pv[1] + y, pv[2] - x * s + z * c];
    return [pv[0] + x * c - y * s, pv[1] + x * s + y * c, pv[2] + z];
  });
}

function signedVolume(list) {
  let v = 0;
  for (const [a, b, c] of list) {
    v += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  }
  return v / 6;
}

function orientAway(tris, p) {
  for (const t of tris) {
    const n = cross(sub(t.b, t.a), sub(t.c, t.a));
    const cx = (t.a[0] + t.b[0] + t.c[0]) / 3 - p[0];
    const cy = (t.a[1] + t.b[1] + t.c[1]) / 3 - p[1];
    const cz = (t.a[2] + t.b[2] + t.c[2]) / 3 - p[2];
    if (n[0] * cx + n[1] * cy + n[2] * cz < 0) { const b = t.b; t.b = t.c; t.c = b; }
  }
  return tris;
}
// make every triangle face along direction d
function orientDir(tris, d) {
  for (const t of tris) {
    const n = cross(sub(t.b, t.a), sub(t.c, t.a));
    if (dot(n, d) < 0) { const b = t.b; t.b = t.c; t.c = b; }
  }
  return tris;
}

// ------------------------------------------------------------------- soup
// Collects triangles in "parts". Normals are smoothed inside a part between
// faces that share a position, are both glass or both not glass, and meet at
// less than the part's crease angle.
class Soup {
  constructor() { this.parts = []; this.wheels = []; this.plates = []; this.anchors = {}; this.bodyWidth = 0; this.kind = 0; }
  add(tris, creaseDeg = 50) {
    const keep = [];
    for (const t of tris) {
      const n = cross(sub(t.b, t.a), sub(t.c, t.a));
      if (n[0] * n[0] + n[1] * n[1] + n[2] * n[2] > 1e-14) keep.push(t);
    }
    if (keep.length) this.parts.push({ tris: keep, cos: Math.cos(creaseDeg * RAD) });
  }
  // number plate: centre, unit right vector (as read from outside), unit up vector
  plate(c, right, up, w, h, style = 'long') {
    const r = mul(right, w / 2), u = mul(up, h / 2);
    this.plates.push({ p: [sub(sub(c, r), u), sub(add3(c, r), u), add3(add3(c, r), u), add3(sub(c, r), u)], style });
  }
}

function partNormals(part) {
  const tris = part.tris, n = tris.length;
  const fn = new Float32Array(n * 3), ang = new Float32Array(n * 3), next = new Int32Array(n * 3), slot = new Int32Array(n * 3);
  // corners at the same place (to a tenth of a millimetre) share a slot in an open hash table; glass is kept apart
  let size = 64;
  while (size < n * 6) size *= 2;
  const mask = size - 1, tKey = new Float64Array(size).fill(-1), tHead = new Int32Array(size);
  for (let i = 0; i < n; i++) {
    const t = tris[i], A = t.a, B = t.b, C = t.c;
    const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    fn[i * 3] = nx / nl; fn[i * 3 + 1] = ny / nl; fn[i * 3 + 2] = nz / nl;
    const cls = t.t[0] === M_GLASS ? 1 : 0;
    for (let c = 0; c < 3; c++) {
      const p = c === 0 ? A : c === 1 ? B : C, p1 = c === 0 ? B : c === 1 ? C : A, p2 = c === 0 ? C : c === 1 ? A : B;
      const ax = p1[0] - p[0], ay = p1[1] - p[1], az = p1[2] - p[2], bx = p2[0] - p[0], by = p2[1] - p[1], bz = p2[2] - p[2];
      const d = (ax * bx + ay * by + az * bz) / (Math.sqrt((ax * ax + ay * ay + az * az) * (bx * bx + by * by + bz * bz)) || 1);
      ang[i * 3 + c] = Math.acos(d > 1 ? 1 : d < -1 ? -1 : d);
      const qx = Math.round(p[0] * 1e4) + 65536, qy = Math.round(p[1] * 1e4) + 65536, qz = Math.round(p[2] * 1e4) + 65536;
      const k = ((qx * 131072 + qy) * 131072 + qz) * 2 + cls;
      let h = (Math.imul(qx, 73856093) ^ Math.imul(qy, 19349663) ^ Math.imul(qz, 83492791) ^ cls) & mask;
      while (tKey[h] !== -1 && tKey[h] !== k) h = (h + 1) & mask;
      if (tKey[h] === -1) { tKey[h] = k; next[i * 3 + c] = -1; } else next[i * 3 + c] = tHead[h];
      tHead[h] = i * 3 + c;
      slot[i * 3 + c] = h;
    }
  }
  const out = new Float32Array(n * 9), cosC = part.cos;
  for (let i = 0; i < n; i++) {
    const fx = fn[i * 3], fy = fn[i * 3 + 1], fz = fn[i * 3 + 2];
    for (let c = 0; c < 3; c++) {
      let x = 0, y = 0, z = 0;
      for (let e = tHead[slot[i * 3 + c]]; e >= 0; e = next[e]) {
        const j = ((e / 3) | 0) * 3;
        const gx = fn[j], gy = fn[j + 1], gz = fn[j + 2];
        if (fx * gx + fy * gy + fz * gz >= cosC) { const w = ang[e]; x += gx * w; y += gy * w; z += gz * w; }
      }
      const len = Math.sqrt(x * x + y * y + z * z);
      const o = i * 9 + c * 3;
      if (len > 1e-9) { out[o] = x / len; out[o + 1] = y / len; out[o + 2] = z / len; }
      else { out[o] = fx; out[o + 1] = fy; out[o + 2] = fz; }
    }
  }
  return out;
}

// plate atlas: 512 x 512, one 64 px row per kind; a 4:1 plate in the left half, a 2:1 two-line plate after it
const PLATE_UV = (kind, style) => {
  if (kind > 8) { kind = 0; style = 'square'; } // the tenth kind (cruiser) has one two-line plate: it takes the two-line cell of row 0, which the hatchback never uses
  const v1 = 1 - kind / 8, v0 = v1 - 1 / 8;
  return style === 'long' ? [0, v0, 0.5, v1] : [0.5, v0, 0.75, v1];
};
const PLATE_COMMERCIAL = { auto: true, bus: true, tempo: true };
// kinds after the first eight have no row left: one long plate stands on end in the spare right-hand column (see createPlateTexture)
const PLATE_EXTRA = [[0.75, 1], [0.75, 0], [1, 0], [1, 1]];

function finish(S, kindName, fixedDz) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const count = new Int32Array(N_MAT);
  // at reduced detail chrome and interior are drawn with the trim material
  const remap = LOD ? [M_PAINT, M_TRIM, M_GLASS, M_TRIM, M_LIGHT, M_TRIM] : [0, 1, 2, 3, 4, 5];
  for (const part of S.parts) {
    for (const t of part.tris) {
      count[remap[t.t[0]]]++;
      for (let c = 0; c < 3; c++) {
        const p = c === 0 ? t.a : c === 1 ? t.b : t.c;
        if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
        if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1];
        if (p[2] < minZ) minZ = p[2]; if (p[2] > maxZ) maxZ = p[2];
      }
    }
  }
  for (const pl of S.plates) for (const p of pl.p) {
    if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
    if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1];
    if (p[2] < minZ) minZ = p[2]; if (p[2] > maxZ) maxZ = p[2];
  }
  const yellow = !!PLATE_COMMERCIAL[kindName];
  if (LOD) count[M_TRIM] += S.plates.length * 2;
  const dz = fixedDz !== undefined ? fixedDz : -(minZ + maxZ) / 2; // centre the footprint along the length
  S.dz = dz;
  const pos = [], nor = [], col = [], fill = new Int32Array(N_MAT);
  for (let m = 0; m < N_MAT; m++) {
    pos.push(new Float32Array(count[m] * 9)); nor.push(new Float32Array(count[m] * 9));
    col.push(m === M_PAINT || m === M_GLASS ? null : new Float32Array(count[m] * 9));
  }
  const put = (m, a, b, c, N, no, rgb, k) => {
    const o = fill[m] * 9, P = pos[m], Q = nor[m];
    P[o] = a[0]; P[o + 1] = a[1]; P[o + 2] = a[2] + dz; P[o + 3] = b[0]; P[o + 4] = b[1]; P[o + 5] = b[2] + dz; P[o + 6] = c[0]; P[o + 7] = c[1]; P[o + 8] = c[2] + dz;
    for (let j = 0; j < 9; j++) Q[o + j] = N[no + j];
    const cc = col[m];
    if (cc) { for (let j = 0; j < 9; j += 3) { cc[o + j] = rgb[0] * k; cc[o + j + 1] = rgb[1] * k; cc[o + j + 2] = rgb[2] * k; } }
    fill[m]++;
  };
  for (const part of S.parts) {
    const N = partNormals(part), tris = part.tris;
    for (let i = 0; i < tris.length; i++) {
      const t = tris[i], m0 = t.t[0], m = remap[m0];
      // folded chrome is drawn as a mid grey: without a mirror finish the bright value reads as white paint
      put(m, t.a, t.b, t.c, N, i * 9, t.t[1], m0 === M_CHROME && m === M_TRIM ? 0.6 : 1);
    }
  }
  // plates
  const np = S.plates.length;
  const pp = new Float32Array(np * 18), pn = new Float32Array(np * 18), pu = new Float32Array(np * 12);
  S.plates.forEach((pl, i) => {
    const [a, b, c, d] = pl.p, n = norm(cross(sub(b, a), sub(d, a)));
    if (LOD) {
      const N9 = [n[0], n[1], n[2], n[0], n[1], n[2], n[0], n[1], n[2]], rgb = (yellow ? T.plateY : T.plateW)[1];
      put(M_TRIM, a, b, c, N9, 0, rgb, 1); put(M_TRIM, a, c, d, N9, 0, rgb, 1);
      return;
    }
    const [u0, v0, u1, v1] = PLATE_UV(S.kind, pl.style), X = S.kind === 8 ? PLATE_EXTRA : null;
    const V = [a, b, c, a, c, d], U = X ? [X[0], X[1], X[2], X[0], X[2], X[3]] : [[u0, v0], [u1, v0], [u1, v1], [u0, v0], [u1, v1], [u0, v1]];
    for (let k = 0; k < 6; k++) {
      pp[i * 18 + k * 3] = V[k][0]; pp[i * 18 + k * 3 + 1] = V[k][1]; pp[i * 18 + k * 3 + 2] = V[k][2] + dz;
      pn[i * 18 + k * 3] = n[0]; pn[i * 18 + k * 3 + 1] = n[1]; pn[i * 18 + k * 3 + 2] = n[2];
      pu[i * 12 + k * 2] = U[k][0]; pu[i * 12 + k * 2 + 1] = U[k][1];
    }
  });
  const geo = (m) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos[m], 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor[m], 3));
    if (col[m]) g.setAttribute('color', new THREE.BufferAttribute(col[m], 3));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  };
  let plate = null;
  if (!LOD) {
    plate = new THREE.BufferGeometry();
    plate.setAttribute('position', new THREE.BufferAttribute(pp, 3));
    plate.setAttribute('normal', new THREE.BufferAttribute(pn, 3));
    plate.setAttribute('uv', new THREE.BufferAttribute(pu, 2));
    plate.computeBoundingBox(); plate.computeBoundingSphere();
  }
  const anchors = {};
  for (const [k, v] of Object.entries(S.anchors)) anchors[k] = [v[0], v[1], v[2] + dz];
  return {
    paint: geo(M_PAINT), trim: geo(M_TRIM), glass: geo(M_GLASS),
    chrome: LOD ? null : geo(M_CHROME), lights: geo(M_LIGHT), interior: LOD ? null : geo(M_INT), plate,
    length: maxZ - minZ, width: S.bodyWidth || maxX - minX, widthOverall: maxX - minX, height: maxY,
    wheels: S.wheels.map((w) => ({ x: w.x, y: w.y, z: w.z + dz, radius: w.radius, width: w.width })),
    far: null, anchors, lod: LOD,
  };
}

// Far-away version: the reduced model with its corners gathered into a coarse grid, so
// that small parts fall away and the big shapes stay. One part, no lining, opaque glass.
const FAR_CELL = { hatch: 0.26, sedan: 0.26, suv: 0.27, auto: 0.22, bus: 0.42, scooter: 0.17, motorbike: 0.17, tempo: 0.25, supercar: 0.26 };
const FAR_GLASS = [0.035, 0.045, 0.055];
function finishFar(S, kindName, dz) {
  const cell = FAR_CELL[kindName] || 0.2, inv = 1 / cell;
  const ids = new Map(), sum = [], src = [];
  const vid = (p) => {
    const k = (Math.floor(p[0] * inv) + 512) * 1048576 + (Math.floor(p[1] * inv) + 512) * 1024 + Math.floor(p[2] * inv) + 512;
    let id = ids.get(k);
    if (id === undefined) { id = sum.length; ids.set(k, id); sum.push([0, 0, 0, 0]); }
    const q = sum[id]; q[0] += p[0]; q[1] += p[1]; q[2] += p[2]; q[3]++;
    return id;
  };
  for (const part of S.parts) for (const t of part.tris) {
    if (t.t[0] === M_INT) continue;
    src.push([vid(t.a), vid(t.b), vid(t.c), t.t]);
  }
  // the lowest corners stay on the ground, the rest sit at the middle of what they gathered
  const pts = sum.map((q) => [q[0] / q[3], q[1] / q[3], q[2] / q[3] + dz]);
  let lo = Infinity;
  for (const q of pts) lo = Math.min(lo, q[1]);
  for (const q of pts) if (q[1] < lo + cell * 0.6) q[1] -= lo;
  const seen = new Set(), tris = [];
  for (const [a, b, c, tag] of src) {
    if (a === b || b === c || a === c) continue;
    const lo3 = Math.min(a, b, c), hi3 = Math.max(a, b, c), key = (lo3 * 4096 + (a + b + c - lo3 - hi3)) * 4096 + hi3;
    if (seen.has(key)) continue;
    seen.add(key);
    tris.push({ a: pts[a], b: pts[b], c: pts[c], t: tag });
  }
  const N = partNormals({ tris, cos: Math.cos(48 * RAD) }), n = tris.length;
  const pos = new Float32Array(n * 9), col = new Float32Array(n * 9), mask = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const t = tris[i], m = t.t[0], k = m === M_CHROME ? 0.6 : 1, rgb = m === M_PAINT ? [1, 1, 1] : m === M_GLASS ? FAR_GLASS : t.t[1];
    for (let c = 0; c < 3; c++) {
      const p = c === 0 ? t.a : c === 1 ? t.b : t.c, o = i * 9 + c * 3;
      pos[o] = p[0]; pos[o + 1] = p[1]; pos[o + 2] = p[2];
      col[o] = rgb[0] * k; col[o + 1] = rgb[1] * k; col[o + 2] = rgb[2] * k;
      mask[i * 3 + c] = m === M_PAINT ? 1 : 0;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('paintMask', new THREE.BufferAttribute(mask, 1));
  g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}

// -------------------------------------------------------------- primitives

// Loft a list of closed rings (each an array of [x,y,z], same count).
// o.tag(s, i) -> tag or null, or o.def; o.capA / o.capB tags (fan caps);
// o.stripCaps: caps made of quads pairing ring[i] with ring[n-1-i] (thin sheets);
// o.domeA / o.domeB: round the end off over this depth (full detail only);
// o.closed: the last ring joins the first (a torus), no caps.
function loft(rings, o = {}) {
  let tagFn = o.tag;
  if (!LOD && (o.domeA || o.domeB) && rings.length > 1) {
    const cen = (r) => { const c = [0, 0, 0]; for (const p of r) { c[0] += p[0] / r.length; c[1] += p[1] / r.length; c[2] += p[2] / r.length; } return c; };
    const dome = (r0, r1, d) => {
      const c0 = cen(r0), ax = norm(sub(c0, cen(r1)));
      return [[0.5, 0.9], [0.84, 0.55]].map(([s, f]) => r0.map((p) => add3(add3(c0, mul(sub(p, c0), s)), mul(ax, d * f))));
    };
    const ns0 = rings.length;
    let pre = 0;
    const list = rings.slice();
    if (o.domeA) { list.unshift(...dome(rings[0], rings[1], o.domeA)); pre = 2; }
    if (o.domeB) list.push(...dome(rings[ns0 - 1], rings[ns0 - 2], o.domeB).reverse());
    rings = list;
    const base = o.tag, def = o.def, cA = o.capA || def, cB = o.capB || def;
    tagFn = (s, i) => (s < pre ? cA : s >= pre + ns0 - 1 ? cB : base ? base(s - pre, i) : def);
  }
  const ns = rings.length, n = rings[0].length;
  const out = [], all = [];
  const lim = o.closed ? ns : ns - 1;
  for (let s = 0; s < lim; s++) {
    const s1 = (s + 1) % ns;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const a = rings[s][i], b = rings[s][j], c = rings[s1][j], d = rings[s1][i];
      all.push([a, b, c], [a, c, d]);
      const tg = tagFn ? tagFn(s, i) : o.def;
      if (tg) out.push(mk(a, b, c, tg), mk(a, c, d, tg));
    }
  }
  if (!o.closed) {
    const cap = (ring, rev, tg) => {
      const c = [0, 0, 0];
      for (const p of ring) { c[0] += p[0] / n; c[1] += p[1] / n; c[2] += p[2] / n; }
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        all.push(rev ? [c, ring[j], ring[i]] : [c, ring[i], ring[j]]);
      }
      if (!tg) return;
      if (o.stripCaps) {
        for (let i = 0; i < n / 2 - 1; i++) {
          const a = ring[i], b = ring[i + 1], cc = ring[n - 2 - i], d = ring[n - 1 - i];
          if (rev) out.push(mk(a, cc, b, tg), mk(a, d, cc, tg));
          else out.push(mk(a, b, cc, tg), mk(a, cc, d, tg));
        }
      } else {
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          out.push(rev ? mk(c, ring[j], ring[i], tg) : mk(c, ring[i], ring[j], tg));
        }
      }
    };
    cap(rings[0], true, o.capA);
    cap(rings[ns - 1], false, o.capB);
  }
  if (signedVolume(all) < 0) flip(out);
  return out;
}

// Box, optionally rotated about its own X axis (rx) and tapered at the top.
function box(cx, cy, cz, sx, sy, sz, tag, o = {}) {
  const hx = sx / 2, hy = sy / 2, hz = sz / 2, rx = o.rx || 0, cs = Math.cos(rx), sn = Math.sin(rx);
  const ts = o.top || [1, 1];
  const P = (i, j, k) => {
    let x = i * hx, y = j * hy, z = k * hz;
    if (j > 0) { x *= ts[0]; z *= ts[1]; }
    return [cx + x, cy + y * cs - z * sn, cz + y * sn + z * cs];
  };
  const v = [];
  for (const i of [-1, 1]) for (const j of [-1, 1]) for (const k of [-1, 1]) v.push(P(i, j, k));
  // index = (i>0?4:0) + (j>0?2:0) + (k>0?1:0)
  const F = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]];
  const out = [];
  for (const f of F) {
    if (o.skipBottom && f === F[2]) continue;
    const tg = o.faces ? o.faces(F.indexOf(f)) : tag; // 0 -x, 1 +x, 2 -y, 3 +y, 4 -z, 5 +z
    if (!tg) continue;
    out.push(mk(v[f[0]], v[f[1]], v[f[2]], tg), mk(v[f[0]], v[f[2]], v[f[3]], tg));
  }
  return orientAway(out, [cx, cy, cz]);
}

// Box with rounded vertical edges and softened top and bottom (cushions, cases, lamps).
// Built along its local Y; o.rx tilts it about X; o.r is the corner radius.
function rbox(cx, cy, cz, sx, sy, sz, tag, o = {}) {
  if (LOD) return box(cx, cy, cz, sx, sy, sz, tag, o);
  const r = Math.min(o.r ?? 0.03, sx / 2 - 1e-3, sz / 2 - 1e-3), bev = Math.min(o.bev ?? r * 0.6, sy / 2 - 1e-3);
  const rx = o.rx || 0, cs = Math.cos(rx), sn = Math.sin(rx), ts = o.top || [1, 1];
  const ring = (y, grow) => {
    const pts = [], hx = sx / 2 + grow, hz = sz / 2 + grow, rr = Math.max(1e-4, r + grow);
    const k = y > 0 ? ts : [1, 1];
    for (const [qx, qz, a0] of [[1, 1, 0], [-1, 1, 90], [-1, -1, 180], [1, -1, 270]]) {
      for (let j = 0; j <= 2; j++) {
        const a = (a0 + j * 45) * RAD;
        const x = (qx * (hx - rr) + rr * Math.cos(a)) * k[0], z = (qz * (hz - rr) + rr * Math.sin(a)) * k[1];
        pts.push([cx + x, cy + y * cs - z * sn, cz + y * sn + z * cs]);
      }
    }
    return pts;
  };
  const hy = sy / 2;
  return loft([ring(-hy, -bev), ring(-hy + bev, 0), ring(hy - bev, 0), ring(hy, -bev)], { def: tag, capA: o.skipBottom ? null : tag, capB: tag });
}

// Solid of revolution about an axis parallel to X through (cy, cz).
// profile: [[rho, a], ...] with a measured along X from cx, times `side`.
function lathe(profile, cx, cy, cz, side, n, tagFn, closedLoop = false) {
  const P = profile.map(([rho, a]) => {
    const row = [];
    for (let k = 0; k < n; k++) {
      const ph = -Math.PI / 2 + (2 * Math.PI * k) / n;
      row.push([cx + side * a, cy + rho * Math.sin(ph), cz + rho * Math.cos(ph)]);
    }
    return row;
  });
  const out = [], all = [];
  const np = profile.length, lim = closedLoop ? np : np - 1;
  for (let p = 0; p < lim; p++) {
    const q = (p + 1) % np;
    for (let k = 0; k < n; k++) {
      const l = (k + 1) % n;
      const a = P[p][k], b = P[q][k], c = P[q][l], d = P[p][l];
      all.push([a, b, c], [a, c, d]);
      const tg = tagFn(p, k);
      if (tg) out.push(mk(a, b, c, tg), mk(a, c, d, tg));
    }
  }
  if (signedVolume(all) < 0) flip(out);
  return out;
}

// Cylinder / cone between two points.
function tube(p0, p1, r0, r1, n, tag, o = {}) {
  const d = norm(sub(p1, p0));
  const up = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = norm(cross(up, d)), v = cross(d, u);
  const ring = (p, r) => {
    const out = [];
    for (let k = 0; k < n; k++) {
      const a = (2 * Math.PI * k) / n + (o.phase || 0), c = Math.cos(a) * r, s = Math.sin(a) * r;
      out.push([p[0] + u[0] * c + v[0] * s, p[1] + u[1] * c + v[1] * s, p[2] + u[2] * c + v[2] * s]);
    }
    return out;
  };
  const caps = o.caps !== false;
  return loft([ring(p0, r0), ring(p1, r1)], { def: tag, capA: caps ? (o.capA || tag) : null, capB: caps ? (o.capB || tag) : null });
}

// Round the corners of a polyline: each inner corner becomes k points on a curve of about radius r.
function bend(pts, r, k = 3) {
  if (LOD) return pts;
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i], a = pts[i - 1], b = pts[i + 1];
    const la = dist(p, a), lb = dist(p, b), ra = Math.min(r, la * 0.45), rb = Math.min(r, lb * 0.45);
    const A = lerp3(p, a, ra / la), B = lerp3(p, b, rb / lb);
    for (let j = 0; j <= k; j++) {
      const t = j / k, s = 1 - t;
      out.push([s * s * A[0] + 2 * s * t * p[0] + t * t * B[0], s * s * A[1] + 2 * s * t * p[1] + t * t * B[1], s * s * A[2] + 2 * s * t * p[2] + t * t * B[2]]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

// Round tube through a list of points. r is a number or one radius per point. o.closed joins the ends.
function pipe(pts, r, n, tag, o = {}) {
  const np = pts.length, rings = [];
  let nrm = null;
  for (let i = 0; i < np; i++) {
    const a = pts[o.closed ? (i - 1 + np) % np : Math.max(0, i - 1)], b = pts[o.closed ? (i + 1) % np : Math.min(np - 1, i + 1)];
    const t = norm(sub(b, a));
    if (!nrm) { const up = Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]; nrm = norm(cross(up, t)); }
    else { const d = dot(nrm, t); nrm = norm([nrm[0] - t[0] * d, nrm[1] - t[1] * d, nrm[2] - t[2] * d]); }
    const bi = cross(t, nrm), rr = Array.isArray(r) ? r[i] : r, ring = [];
    for (let k = 0; k < n; k++) {
      const ang = (2 * Math.PI * k) / n, c = Math.cos(ang) * rr, s = Math.sin(ang) * rr;
      ring.push([pts[i][0] + nrm[0] * c + bi[0] * s, pts[i][1] + nrm[1] * c + bi[1] * s, pts[i][2] + nrm[2] * c + bi[2] * s]);
    }
    rings.push(ring);
  }
  const caps = o.caps !== false && !o.closed;
  return loft(rings, { def: tag, closed: o.closed, capA: caps ? (o.capA || tag) : null, capB: caps ? (o.capB || tag) : null });
}

// circle of points about centre c in the plane of unit vectors u, v
function circle(c, u, v, R, n, a0 = 0, a1 = 2 * Math.PI) {
  const out = [], full = Math.abs(a1 - a0 - 2 * Math.PI) < 1e-6, m = full ? n : n + 1;
  for (let k = 0; k < m; k++) {
    const a = a0 + ((a1 - a0) * k) / n, cs = Math.cos(a) * R, sn = Math.sin(a) * R;
    out.push([c[0] + u[0] * cs + v[0] * sn, c[1] + u[1] * cs + v[1] * sn, c[2] + u[2] * cs + v[2] * sn]);
  }
  return out;
}
// flat disc facing along n (unit), fan from the centre
function disc(c, nrm, R, n, tag) {
  const up = Math.abs(nrm[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = norm(cross(up, nrm)), v = cross(nrm, u), ring = circle(c, u, v, R, n), out = [];
  for (let k = 0; k < n; k++) out.push(mk(c, ring[k], ring[(k + 1) % n], tag));
  return orientDir(out, nrm);
}
// flat quad from four corners, facing along d
const quad = (a, b, c, d, tag, dir) => orientDir([mk(a, b, c, tag), mk(a, c, d, tag)], dir);

// Mudguard: a curved strip that follows a wheel. Angles in degrees,
// 0 = straight ahead (+Z), 90 = top, 180 = behind. hw may be [start, end].
function arcStrip(cy, cz, rho, thick, hw, a0, a1, nSeg, tag, cx = 0, o = {}) {
  const rings = [];
  for (let k = 0; k <= nSeg; k++) {
    const f = k / nSeg, a = (a0 + (a1 - a0) * f) * RAD, s = Math.sin(a), c = Math.cos(a);
    const w = Array.isArray(hw) ? lerp(hw[0], hw[1], f) : hw, lip = o.lip || 0;
    const r2 = rho + (o.flare ? o.flare * f * f : 0);
    const prof = [[-w, r2 - lip], [w, r2 - lip], [w, r2 + thick * 0.55], [w * 0.55, r2 + thick], [-w * 0.55, r2 + thick], [-w, r2 + thick * 0.55]];
    rings.push(prof.map(([x, q]) => [cx + x, cy + q * s, cz + q * c]));
  }
  return loft(rings, { def: tag, capA: tag, capB: tag });
}

// Superellipse rings for lofted "blob" panels.
const spow = (v, e) => Math.sign(v) * Math.pow(Math.abs(v), e);
function ringXY(z, yBot, yTop, hw, n = 10, p = 2.6, cx = 0) { // loft along Z
  const yc = (yBot + yTop) / 2, ry = (yTop - yBot) / 2, out = [];
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / n;
    out.push([cx + hw * spow(Math.cos(a), 2 / p), yc + ry * spow(Math.sin(a), 2 / p), z]);
  }
  return out;
}
function ringXZ(y, zc, hw, rz, n = 10, p = 2.6, cx = 0) { // loft along Y
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    out.push([cx + hw * spow(Math.cos(a), 2 / p), y, zc + rz * spow(Math.sin(a), 2 / p)]);
  }
  return out;
}
function ringZY(x, zc, yc, rz, ry, n = 10, p = 2.6) { // loft along X
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    out.push([x, yc + ry * spow(Math.sin(a), 2 / p), zc + rz * spow(Math.cos(a), 2 / p)]);
  }
  return out;
}
// Smooth blob lofted along Z from keyed stations [z, yBot, yTop, halfWidth]; sub extra rings between keys.
function blobZ(K, n, p, tag, o = {}) {
  const sub2 = LOD ? 1 : (o.sub || 2), rings = [];
  const ks = (j) => K.map((k) => [k[0], k[j]]);
  const kb = ks(1), kt = ks(2), kw = ks(3);
  for (let i = 0; i < K.length - 1; i++) {
    for (let j = 0; j < sub2; j++) {
      const z = lerp(K[i][0], K[i + 1][0], j / sub2);
      rings.push(ringXY(z, skey(kb, z), skey(kt, z), skey(kw, z), n, p, o.cx || 0));
    }
  }
  const e = K[K.length - 1];
  rings.push(ringXY(e[0], e[1], e[2], e[3], n, p, o.cx || 0));
  return loft(rings, { def: tag, tag: o.tag, capA: o.capA === undefined ? tag : o.capA, capB: o.capB === undefined ? tag : o.capB, domeA: o.domeA, domeB: o.domeB });
}

// ------------------------------------------------------------------ wheels
// While buildPlayerVehicle runs a builder, SPLIT is set: road wheels (and a car's steering wheel) are
// then collected apart from the body, each in its own soup. Otherwise everything goes into the one soup.
let SPLIT = null;
const wheelSoup = (S, x, y, z) => { if (!SPLIT) return S; const W = new Soup(); SPLIT.wheels.push({ S: W, x, y, z }); return W; };
// Car wheel. Axis along X; `side` is +1 when the outer face looks toward +X.
// st: { rimFrac, spokes, twin, color (rim tag), steel: {...} }
function carWheel(S, x, z, r, w, side, st = {}) {
  const n = sg(st.segs || 28, st.segsLo || 10), o2 = w / 2, rimR = r * (st.rimFrac || 0.66);
  const rimTag = st.color || C.alloy, wallTag = T.tyreWall, W = wheelSoup(S, x, r, z);
  if (LOD) {
    const prof = [[0, o2 - 0.03], [rimR, o2 - 0.012], [r - 0.02, o2], [r, o2 - 0.04], [r, -o2 + 0.04], [r - 0.02, -o2], [0, -o2]];
    W.add(lathe(prof, x, r, z, side, n, (p) => (p === 0 ? rimTag : p === 5 ? T.under : T.tyre)), 50);
    S.wheels.push({ x, y: r, z, radius: r, width: w });
    return;
  }
  const deep = st.deep ?? 0.06, steel = st.steel;
  const prof = steel
    ? [[0, o2 - steel.hub], [steel.hubR * 0.7, o2 - steel.hub], [steel.hubR, o2 - steel.hub - 0.012], [steel.hubR + 0.012, o2 - steel.dish],
      [rimR * 0.72, o2 - steel.dish - 0.004], [rimR - 0.03, o2 - steel.dish + 0.012], [rimR - 0.012, o2 - 0.014]]
    : [[0, o2 - deep], [rimR - 0.024, o2 - deep], [rimR - 0.012, o2 - 0.014]];
  const nIn = prof.length;
  prof.push([rimR, o2 - 0.006], [rimR + 0.010, o2 - 0.003], [lerp(rimR, r, 0.5), o2 + 0.004], [r - 0.02, o2 - 0.008], [r - 0.004, o2 - 0.022], [r, o2 - 0.045],
    [r, -o2 + 0.045], [r - 0.02, -o2 + 0.008], [rimR, -o2], [0, -o2]);
  const last = prof.length - 2;
  W.add(lathe(prof, x, r, z, side, n, (p) => {
    if (p === last) return T.under;
    if (p >= nIn + 3) return T.tyre;
    if (p >= nIn + 1) return wallTag;
    if (steel) return p <= 1 ? (steel.capTag || rimTag) : rimTag;
    return p === 0 ? T.under : rimTag;
  }), 42);
  const at = (rho, ph, a) => [x + side * a, r + rho * Math.sin(ph), z + rho * Math.cos(ph)];
  if (steel) {
    // vent holes (dark dimples) and wheel nuts
    const nh = steel.holes || 0, rhoH = rimR * 0.56;
    for (let k = 0; k < nh; k++) {
      const ph = (2 * Math.PI * (k + 0.5)) / nh;
      W.add(disc(at(rhoH, ph, o2 - steel.dish + 0.004), [side, 0, 0], steel.holeR || 0.02, 8, T.under), 30);
    }
    const nn = steel.nuts || 0;
    for (let k = 0; k < nn; k++) {
      const ph = (2 * Math.PI * k) / nn;
      const na = steel.nutDeep !== undefined ? o2 - steel.nutDeep : o2 - steel.hub - 0.012;
      W.add(tube(at(steel.nutR, ph, na), at(steel.nutR, ph, na + 0.018), steel.nutSize || 0.009, (steel.nutSize || 0.009) * 0.8, 6, C.steel), 40);
    }
  } else {
    // alloy spokes and hub
    const ns = st.spokes || 5, rh = 0.04, ro = rimR - 0.016, twin = st.twin !== false, blades = [];
    const blade = (pa, pb, wi, wo) => {
      const c0 = at(rh, pa, 0), c1 = at(ro, pb, 0), d = norm(sub(c1, c0)), t = [0, -d[2], d[1]];
      const ring = (c, ww, af) => [[c[0] + side * af, c[1] + t[1] * ww, c[2] + t[2] * ww], [c[0] + side * af, c[1] - t[1] * ww, c[2] - t[2] * ww],
        [c[0] + side * (af - 0.02), c[1] - t[1] * ww * 0.6, c[2] - t[2] * ww * 0.6], [c[0] + side * (af - 0.02), c[1] + t[1] * ww * 0.6, c[2] + t[2] * ww * 0.6]];
      blades.push(...loft([ring(c0, wi, o2 - 0.012), ring(c1, wo, o2 - 0.022)], { def: rimTag }));
    };
    for (let k = 0; k < ns; k++) {
      const ph = (2 * Math.PI * k) / ns + (st.phase || 0.3);
      if (twin) { const sp = (Math.PI / ns) * 0.42; blade(ph - 0.1, ph - sp, 0.011, 0.009); blade(ph + 0.1, ph + sp, 0.011, 0.009); }
      else blade(ph, ph, st.spokeW || 0.02, (st.spokeW || 0.02) * 0.7);
    }
    W.add(blades, 35);
    W.add(lathe([[0, o2 - 0.006], [0.022, o2 - 0.007], [0.05, o2 - 0.016], [0.056, o2 - 0.045]], x, r, z, side, 12, (p) => (p === 0 ? C.chrome : rimTag)), 50);
    if (st.brake) {
      // brake disc behind the spokes (turns with the wheel) and a caliper (does not: it goes with the body, or to `hub` when split)
      const bk = st.brake, a0 = o2 - deep + 0.006;
      W.add(lathe([[bk.R * 0.5, a0], [bk.R * 0.5, a0 + 0.012], [bk.R, a0 + 0.012], [bk.R, a0]], x, r, z, side, 20, (p) => (p === 3 ? null : C.disc), true), 30);
      const Hs = SPLIT ? (SPLIT.wheels[SPLIT.wheels.length - 1].hub = new Soup()) : S, rc = bk.R * 0.78;
      Hs.add(rot(rbox(x + side * (a0 + 0.016), r + rc, z, 0.04, bk.R * 0.42, bk.R * 0.95, bk.tag, { r: 0.02, bev: 0.012 }), 'x', (z > 0 ? -bk.at : bk.at) * RAD, [x, r, z]), 50); /* behind the axle at the front, ahead of it at the back */
    }
  }
  S.wheels.push({ x, y: r, z, radius: r, width: w });
}

// Two-wheeler wheel on the centre line (or at x for an auto's front wheel): round tyre,
// rim, alloy spokes through the full width, drum hub and an optional brake disc.
function bikeWheel(S, z, r, w, st = {}) {
  const n = sg(st.segs || 28, 10), x = st.x || 0, o2 = w / 2, rimR = r - (st.tyre || w * 0.95), rimTag = st.color || C.alloyDark;
  const W = wheelSoup(S, x, r, z);
  if (LOD) {
    const P = [[rimR, -o2 * 0.8], [r - 0.012, -o2], [r, -o2 * 0.4], [r, o2 * 0.4], [r - 0.012, o2], [rimR, o2 * 0.8]];
    W.add(lathe(P, x, r, z, 1, n, () => T.tyre, true), 50);
    W.add(lathe([[0, 0.012], [rimR, 0.012], [rimR, -0.012], [0, -0.012]], x, r, z, 1, n, (p) => (p === 1 ? null : rimTag)), 30);
    S.wheels.push({ x, y: r, z, radius: r, width: w });
    return;
  }
  // tyre: rounded section, closed loop
  const P = [[rimR + 0.004, -o2 * 0.72], [lerp(rimR, r, 0.45), -o2], [r - 0.018, -o2 * 0.86], [r - 0.004, -o2 * 0.5], [r, 0], [r - 0.004, o2 * 0.5], [r - 0.018, o2 * 0.86], [lerp(rimR, r, 0.45), o2], [rimR + 0.004, o2 * 0.72]];
  W.add(lathe(P, x, r, z, 1, n, (p) => (p === 8 ? null : p <= 1 || p >= 6 ? T.tyreWall : T.tyre), true), 55);
  // rim: a shallow channel, closed loop
  const rw = o2 * 0.78, R = [[rimR + 0.006, -rw], [rimR + 0.006, rw], [rimR - 0.012, rw * 0.9], [rimR - 0.02, rw * 0.45], [rimR - 0.02, -rw * 0.45], [rimR - 0.012, -rw * 0.9]];
  W.add(lathe(R, x, r, z, 1, n, (p) => (p === 0 ? null : rimTag), true), 40);
  if (st.disc2) {
    // pressed steel disc, the same on both faces
    const D = [[0, 0.028], [0.032, 0.028], [0.046, 0.016], [rimR * 0.6, 0.02], [rimR - 0.03, 0.006], [rimR - 0.018, o2 * 0.5]];
    const prof = [...D, ...D.slice().reverse().map(([q, a]) => [q, -a])];
    W.add(lathe(prof, x, r, z, 1, n, () => rimTag), 40);
    S.wheels.push({ x, y: r, z, radius: r, width: w });
    return;
  }
  // spokes
  const ns = st.spokes || 5, hubR = st.hubR || 0.055, blades = [];
  for (let k = 0; k < ns; k++) {
    for (const off of st.twin === false ? [0] : [-1, 1]) {
      const pa = (2 * Math.PI * k) / ns + 0.25 + off * 0.16, pb = (2 * Math.PI * k) / ns + 0.25 + off * (Math.PI / ns) * 0.5;
      const c0 = [x, r + hubR * 0.8 * Math.sin(pa), z + hubR * 0.8 * Math.cos(pa)], c1 = [x, r + (rimR - 0.016) * Math.sin(pb), z + (rimR - 0.016) * Math.cos(pb)];
      const d = norm(sub(c1, c0)), t = [0, -d[2], d[1]];
      const ring = (c, ww, hx) => [[c[0] + hx, c[1] + t[1] * ww, c[2] + t[2] * ww], [c[0] + hx, c[1] - t[1] * ww, c[2] - t[2] * ww], [c[0] - hx, c[1] - t[1] * ww, c[2] - t[2] * ww], [c[0] - hx, c[1] + t[1] * ww, c[2] + t[2] * ww]];
      blades.push(...loft([ring(c0, 0.012, 0.02), ring(c1, 0.008, 0.012)], { def: rimTag }));
    }
  }
  W.add(blades, 35);
  // hub / drum
  const hw = st.hubW || 0.05;
  W.add(lathe([[0, hw + 0.004], [hubR * 0.5, hw + 0.004], [hubR, hw - 0.008], [hubR, -hw + 0.008], [hubR * 0.5, -hw - 0.004], [0, -hw - 0.004]], x, r, z, 1, 12, () => T.metal), 45);
  if (st.disc) {
    const dx = st.disc * 0.045, R2 = st.discR || 0.12;
    W.add(lathe([[R2 * 0.45, 0.002], [R2, 0.002], [R2, -0.002], [R2 * 0.45, -0.002]], x + dx, r, z, 1, 16, () => C.disc, true), 30);
  }
  S.wheels.push({ x, y: r, z, radius: r, width: w });
}

// ------------------------------------------------------------ body shells
// Mirror a half section (x >= 0, from bottom centre up to top centre) into a full ring.
function fullRing(half, z) {
  const K = half.length, out = [];
  for (let i = 0; i < K; i++) out.push([half[i][0], half[i][1], z]);
  for (let i = K - 2; i >= 1; i--) out.push([-half[i][0], half[i][1], z]);
  return out;
}

// Stations for a wheel arch: a half circle above the wheel centre (n points),
// plus one station just outside each end where the opening drops to the sill.
const archY = (d, Ra, rT) => { const q = Ra * Ra - d * d; return q > -1e-7 ? rT + Math.sqrt(Math.max(0, q)) : -1; };

// Station list with "hard" values that must exist exactly and "soft" ones that are
// only added where no other station is already close.
function stationList(lo, hi) {
  const list = [];
  return {
    hard(u) { if (u < lo - 1e-9 || u > hi + 1e-9) return; for (const v of list) if (Math.abs(v - u) < 1e-4) return; list.push(u); },
    soft(u, tol = 0.02) { if (u < lo - 1e-9 || u > hi + 1e-9) return; for (const v of list) if (Math.abs(v - u) < tol) return; list.push(u); },
    arch(ax, Ra, n) {
      this.hard(ax - Ra); this.hard(ax + Ra); this.hard(ax - Ra - 0.02); this.hard(ax + Ra + 0.02);
      for (let k = 1; k < n; k++) this.soft(ax - Ra * Math.cos((Math.PI * k) / n), 0.012);
    },
    fill(maxGap) {
      list.sort((a, b) => a - b);
      for (let i = list.length - 1; i > 0; i--) {
        const g = list[i] - list[i - 1], m = Math.ceil(g / maxGap);
        for (let k = 1; k < m; k++) list.push(list[i - 1] + (g * k) / m);
      }
    },
    sorted(desc) { return list.slice().sort((a, b) => (desc ? b - a : a - b)); },
  };
}

// Symmetric body shell lofted along Z.
// zs: ascending station positions. H[s]: half section [[x, y], ...] (x >= 0), bottom centre to top centre.
// o.tag(s, i, side)  -> tag | null for the cell between stations s, s+1 and rows i, i+1
// o.push(s, i, side) -> distance to move vertex (s, i) inward along the surface normal (window insets)
// Returns the grids { 1: [s][i], -1: [s][i] } of final positions.
function shell(S, zs, H, o) {
  const ns = zs.length, K = H[0].length;
  const base = H.map((h, s) => h.map((p) => [p[0], p[1], zs[s]]));
  const G = { 1: [], [-1]: [] };
  for (const side of [1, -1]) {
    for (let s = 0; s < ns; s++) {
      const row = [];
      for (let i = 0; i < K; i++) {
        const p = base[s][i], d = o.push ? o.push(s, i, side) : 0;
        let q = p;
        if (d) {
          const tS = sub(base[Math.min(ns - 1, s + 1)][i], base[Math.max(0, s - 1)][i]);
          const tI = sub(base[s][Math.min(K - 1, i + 1)], base[s][Math.max(0, i - 1)]);
          let nn = cross(tI, tS);
          if (p[0] < 1e-6) nn[0] = 0;
          nn = norm(nn);
          q = [p[0] - nn[0] * d, p[1] - nn[1] * d, p[2] - nn[2] * d];
        }
        row.push(side > 0 ? q : [-q[0], q[1], q[2]]);
      }
      G[side].push(row);
    }
  }
  const tris = [];
  for (const side of [1, -1]) {
    const g = G[side];
    for (let s = 0; s < ns - 1; s++) {
      for (let i = 0; i < K - 1; i++) {
        const tg = o.tag(s, i, side);
        if (!tg) continue;
        const a = g[s][i], b = g[s + 1][i], c = g[s + 1][i + 1], d = g[s][i + 1];
        const shortBD = dist(b, d) < dist(a, c);
        if (side > 0) { if (shortBD) tris.push(mk(a, d, b, tg), mk(d, c, b, tg)); else tris.push(mk(a, d, c, tg), mk(a, c, b, tg)); }
        else if (shortBD) tris.push(mk(a, b, d, tg), mk(d, b, c, tg)); else tris.push(mk(a, c, d, tg), mk(a, b, c, tg));
      }
    }
  }
  S.add(tris, o.crease || 60);
  return G;
}

// Inside lining of a shell: a coarser copy of the same grid facing inward, so the cabin
// is closed when seen through the glass. ss: station indices, rr: row indices (ascending).
// tag(sA, sB, iA, iB, side) -> tag | null (null leaves a window opening).
function liner(S, G, ss, rr, tag) {
  const tris = [];
  for (const side of [1, -1]) {
    const g = G[side];
    for (let a = 0; a < ss.length - 1; a++) {
      for (let b = 0; b < rr.length - 1; b++) {
        const tg = tag(ss[a], ss[a + 1], rr[b], rr[b + 1], side);
        if (!tg) continue;
        const p = g[ss[a]][rr[b]], q = g[ss[a + 1]][rr[b]], r = g[ss[a + 1]][rr[b + 1]], t = g[ss[a]][rr[b + 1]];
        if (side > 0) tris.push(mk(p, r, t, tg), mk(p, q, r, tg)); else tris.push(mk(p, t, r, tg), mk(p, r, q, tg));
      }
    }
  }
  S.add(tris, 40);
}

// End face for a symmetric section: horizontal bands between matching left and right
// points, split into columns and bowed outward along Z.
// H3: half ring of [x, y, z]. o.cols: column fractions -1..1. o.bulge(i) -> bow at the centre for row i.
// o.tag(i, c, f, y) -> tag | { tag, recess } | null. A recess is a pocket pushed back by that depth with walls.
function capGrid(H3, zSign, o) {
  const K = H3.length, cols = o.cols, nc = cols.length;
  let xMax = 0;
  for (const p of H3) xMax = Math.max(xMax, p[0]);
  const P = (i, c, back = 0) => {
    const f = cols[c], x = H3[i][0], k = Math.min(1, x / (0.6 * xMax));
    return [f * x, H3[i][1], H3[i][2] + zSign * ((o.bulge ? o.bulge(i) : 0) * (1 - f * f) * k - back)];
  };
  const tg = [];
  for (let i = 0; i < K - 1; i++) {
    const row = [];
    for (let c = 0; c < nc - 1; c++) row.push(o.tag(i, c, (cols[c] + cols[c + 1]) / 2, (H3[i][1] + H3[i + 1][1]) / 2));
    tg.push(row);
  }
  const rec = (i, c) => (i >= 0 && i < K - 1 && c >= 0 && c < nc - 1 && tg[i][c] && tg[i][c].recess ? tg[i][c].recess : 0);
  const out = [], dir = [0, 0, o.inward ? -zSign : zSign];
  let yLo = Infinity, yHi = -Infinity;
  for (const p of H3) { yLo = Math.min(yLo, p[1]); yHi = Math.max(yHi, p[1]); }
  const yMid = (yLo + yHi) / 2;
  for (let i = 0; i < K - 1; i++) {
    for (let c = 0; c < nc - 1; c++) {
      const t = tg[i][c];
      if (!t) continue;
      const d = t.recess || 0, tag = t.recess ? t.tag : t;
      const a = P(i, c, d), b = P(i, c + 1, d), cc = P(i + 1, c + 1, d), e = P(i + 1, c, d);
      // a strip that lies edge-on to the cap (flat top or bottom of the section) faces away from the middle
      const rx = (a[0] + cc[0]) / 2, ry = (a[1] + cc[1]) / 2 - yMid, rl = Math.hypot(rx, ry) || 1;
      const dirC = [dir[0] + (0.35 * rx) / rl, dir[1] + (0.35 * ry) / rl, dir[2]];
      out.push(...orientDir([mk(a, b, cc, tag), mk(a, cc, e, tag)], dirC));
      if (!d) continue;
      if (t.cover) { const a0 = P(i, c), b0 = P(i, c + 1), c0 = P(i + 1, c + 1), e0 = P(i + 1, c); out.push(...orientDir([mk(a0, b0, c0, t.cover), mk(a0, c0, e0, t.cover)], dir)); }
      const mid = [(a[0] + cc[0]) / 2, (a[1] + cc[1]) / 2, (a[2] + cc[2]) / 2];
      const wall = (p0, p1, q0, q1, other) => {
        if (Math.abs(other - d) < 1e-6) return;
        const w = [mk(p0, p1, q1, t.wall || tag), mk(p0, q1, q0, t.wall || tag)];
        const cen = [(p0[0] + q1[0]) / 2, (p0[1] + q1[1]) / 2, (p0[2] + q1[2]) / 2];
        out.push(...orientDir(w, [mid[0] - cen[0], mid[1] - cen[1], 0]));
      };
      wall(P(i, c, rec(i - 1, c)), P(i, c + 1, rec(i - 1, c)), a, b, rec(i - 1, c));
      wall(P(i + 1, c, rec(i + 1, c)), P(i + 1, c + 1, rec(i + 1, c)), e, cc, rec(i + 1, c));
      wall(P(i, c, rec(i, c - 1)), P(i + 1, c, rec(i, c - 1)), a, e, rec(i, c - 1));
      wall(P(i, c + 1, rec(i, c + 1)), P(i + 1, c + 1, rec(i, c + 1)), b, cc, rec(i, c + 1));
    }
  }
  out.P = P;
  return out;
}

// ------------------------------------------------------------------- cars
// All `u` values are distances back from the front station of the body loft.
// Rows of the half section, bottom centre to top centre, and the zone of the
// surface between each row and the next.
const CAR_ROWS = [['c0', 'under'], ['in', 'under'], ['well', 'under'], ['lip', 'lip'], ['lip2', 'low'], ['mid', 'low'], ['clad', 'cline'], ['cladT', 'body'],
  ['crL', 'body'], ['crH', 'body'], ['shS', 'sho'], ['shM', 'sho'], ['belt', 'bframe'], ['gB', 'glass'], ['gM', 'glass'], ['gT', 'tframe'],
  ['fT', 'rail'], ['f1', 'rail'], ['f2', 'rail'], ['edge', 'strip'], ['strip', 'roof'], ['r1', 'roof'], ['r2', 'roof'], ['top', null]];
const CAR_ROWS_LO = [['c0', 'under'], ['in', 'under'], ['well', 'under'], ['lip', 'low'], ['clad', 'body'], ['crL', 'body'], ['shS', 'sho'],
  ['belt', 'glass'], ['gM', 'glass'], ['fT', 'rail'], ['edge', 'roof'], ['r1', 'roof'], ['top', null]];

// Named section points at station u.
function carPoints(sp, u) {
  const hw = sp.hw - ell(u, sp.planF) - ell(sp.Lb - u, sp.planR) - (sp.planW ? skey(sp.planW, u) : 0); /* planW: optional waist, an inset along the length */
  const yF = key(sp.floor, u);
  let yA = yF;
  for (const ax of sp.arches) yA = Math.max(yA, archY(u - ax, sp.Ra, sp.rT));
  const yB = key(sp.belt, u), yT = Math.max(key(sp.top, u), yB + 0.012), cr = key(sp.crown, u), yC = key(sp.crease, u);
  // the body side as a function of height: tucked under at the sill, rounded in at the shoulder, one crease
  const shI = sp.shoulder ? skey(sp.shoulder, u) : 0; /* optional: how much further the top of the body side leans in (wide hips under a narrow cabin) */
  const sx = (y) => {
    const lo = 0.04 * sq(clamp((yF + 0.22 - y) / 0.22, 0, 1));
    const sh = shI ? (0.045 + shI) * sq(clamp(1 - (yB - y) / (0.12 + shI * 2.2), 0, 1)) : 0.045 * sq(clamp(1 - (yB - y) / 0.12, 0, 1));
    const d = y - yC;
    const cb = d >= 0.016 ? -0.003 : d >= 0 ? lerp(0.004, -0.003, d / 0.016) : 0.004 * Math.max(0, 1 + d / 0.3);
    return hw - lo - sh + cb;
  };
  const fl = sp.flare || 0, g = 0.012;
  const yCl = Math.max(key(sp.clad, u), yA + sp.flareW);
  const yCr = Math.max(yC, yCl + 0.008 + g);
  const ySh = Math.max(yB - key(sp.drop, u), yCr + 0.016 + g);
  let ys = [yA + 0.014, (yA + 0.014 + yCl) / 2, yCl, yCl + 0.008, yCr, yCr + 0.016, ySh];
  if (ySh > yB - 2 * g) { const k = (yB - 2 * g - yA) / (ySh - yA); ys = ys.map((y) => yA + (y - yA) * k); }
  const lipx = sx(yA) - 0.03 + fl, xIn = Math.min(sp.hw - sp.tw - 0.09, lipx - 0.04);
  const P = {
    c0: [0, yF], in: [xIn, yF], well: [xIn, yA], lip: [lipx, yA],
    lip2: [sx(ys[0]) + fl, ys[0]], mid: [sx(ys[1]) + fl, ys[1]], clad: [sx(ys[2]) + fl, ys[2]], cladT: [sx(ys[3]), ys[3]],
    crL: [sx(ys[4]), ys[4]], crH: [sx(ys[5]), ys[5]], shS: [sx(ys[6]), ys[6]], shM: [sx((ys[6] + yB) / 2), (ys[6] + yB) / 2],
  };
  // greenhouse
  const h = yT - yB, rc = Math.min(0.06, 0.9 * h), ins = sp.tumble * Math.max(0, h - 0.05), rcx = 0.05 + Math.min(0.03, 0.15 * ins);
  const wB = sx(yB), ex = wB - ins, ey = yT - rc, hg = Math.max(1e-4, ey - yB);
  const gl = (t) => [lerp(wB, ex, t) + Math.min(0.02, 0.05 * hg) * 4 * t * (1 - t), lerp(yB, ey, t)];
  const fb = Math.min(0.3, 0.026 / hg), ft = Math.min(0.3, 0.03 / hg);
  P.belt = [wB, yB]; P.gB = gl(fb); P.gM = gl(0.5); P.gT = gl(1 - ft); P.fT = [ex, ey];
  const cxr = ex - rcx;
  P.f1 = [cxr + rcx * Math.cos(30 * RAD), ey + rc * Math.sin(30 * RAD)];
  P.f2 = [cxr + rcx * Math.cos(60 * RAD), ey + rc * Math.sin(60 * RAD)];
  P.edge = [cxr, yT];
  const roof = (x) => yT + cr * (1 - sq(x / cxr));
  const xs = cxr - key(sp.stripW, u);
  P.strip = [xs, roof(xs)]; P.r1 = [xs * 0.66, roof(xs * 0.66)]; P.r2 = [xs * 0.33, roof(xs * 0.33)]; P.top = [0, yT + cr];
  return { P, sx, roof, hw, yF, yA, yB, yT, xe: cxr, xs };
}

function buildCar(S, sp) {
  const Lb = sp.Lb, z0 = Lb / 2, zOf = (u) => z0 - u;
  sp.hw = sp.W / 2; sp.Ra = sp.rT + (sp.archGap || 0.055); sp.flareW = sp.flareW || 0.05;
  const rows = LOD ? CAR_ROWS_LO : CAR_ROWS, K = rows.length, R = {};
  rows.forEach((r, i) => { R[r[0]] = i; });
  const fw = LOD ? 0 : 0.024, wsA = LOD ? 0 : 0.035, wsB = LOD ? 0 : 0.03, cowlW = 0.055;
  const lf = sp.lampF, lr = sp.lampR, RS = sp.rearScreen, panes = sp.panes;
  const green = [panes[0][0], panes[panes.length - 1][1]];
  sp.drop = [[0, lf.h], [lf.len, 0.035], [lf.len + 0.12, 0.06]];
  if (lr) sp.drop.push([Lb - lr.len - 0.12, 0.06], [Lb - lr.len, lr.tip ?? 0.04], [Lb, lr.h]);
  sp.stripW = [[sp.cowl - cowlW - 0.02, 0.008], [sp.cowl, 0.03], [sp.header, 0.03], [sp.header + 0.04, 0.014]];
  if (RS) sp.stripW.push([RS[0] - 0.04, 0.014], [RS[0], 0.03], [RS[1], 0.03], [RS[1] + 0.03, 0.008]);

  // ---- stations
  const st = stationList(0, Lb);
  st.hard(0); st.hard(Lb);
  for (const p of panes) { st.hard(p[0]); st.hard(p[1]); if (!LOD) { st.hard(p[0] + fw); st.hard(p[1] - fw); } }
  st.hard(sp.cowl); st.hard(sp.header);
  if (RS) { st.hard(RS[0]); st.hard(RS[1]); }
  st.hard(lf.len); if (lr) st.hard(Lb - lr.len);
  if (!LOD) {
    st.hard(sp.cowl - cowlW); st.hard(sp.cowl + wsA); st.hard(sp.header - wsB);
    if (RS) { st.hard(RS[0] + wsB); st.hard(RS[1] - wsA); }
    for (const d of sp.doors) { st.hard(d); st.hard(d + 0.009); }
    st.hard(sp.bonnetLine); st.hard(sp.bonnetLine + 0.009);
    if (sp.bootLine) { st.hard(sp.bootLine); st.hard(sp.bootLine + 0.009); }
    st.hard(lf.len * 0.62);
  }
  if (sp.stations) for (const u of sp.stations) st.hard(u);
  for (const ax of sp.arches) st.arch(ax, sp.Ra, LOD ? 4 : 12);
  for (const d of LOD ? [0.06, 0.2] : [0.012, 0.035, 0.07, 0.12, 0.19, 0.28]) if (d < sp.planF.D) st.soft(d, 0.01);
  st.soft(sp.planF.D);
  if (sp.planR) { for (const d of LOD ? [0.06, 0.16] : [0.012, 0.035, 0.07, 0.12, 0.2]) if (d < sp.planR.D) st.soft(Lb - d, 0.01); st.soft(Lb - sp.planR.D); }
  for (const k of [...sp.top, ...sp.belt]) st.soft(k[0], LOD ? 0.08 : 0.02);
  if (!LOD) { for (const k of [...sp.floor, ...sp.crease, ...sp.clad]) st.soft(k[0], 0.04); st.fill(sp.fill || 0.3); }
  const us = st.sorted(true); // descending u = ascending z
  const ns = us.length, zs = us.map(zOf);
  const pts = us.map((u) => carPoints(sp, u));
  const H = pts.map((q) => rows.map((r) => q.P[r[0]]));
  const uMid = us.map((u, s) => (s < ns - 1 ? (u + us[s + 1]) / 2 : u));
  const si = (u) => { let b = 0; for (let s = 1; s < ns; s++) if (Math.abs(us[s] - u) < Math.abs(us[b] - u)) b = s; return b; };

  // ---- zones
  const inR = (u, r) => !!r && u > r[0] && u < r[1];
  const paneOf = (u) => panes.some((p) => u > p[0] && u < p[1]);
  const glassOf = (u) => panes.some((p) => u > p[0] + fw && u < p[1] - fw);
  const doorLine = (u) => !LOD && sp.doors.some((d) => u > d && u < d + 0.009);
  const WS = [sp.cowl, sp.header], wsIn = [sp.cowl + wsA, sp.header - wsB], rsIn = RS ? [RS[0] + wsB, RS[1] - wsA] : null;
  const pillar = sp.blackPillars ? T.gloss : PAINT;
  const valance = sp.cladding ? T.clad : T.bumper;
  const tagOf = (u, zone) => {
    switch (zone) {
      case 'under': return T.under;
      case 'lip': case 'low':
        if (sp.cladding) return T.clad;
        return u < sp.bumpF || (sp.bumpR && u > Lb - sp.bumpR) ? valance : PAINT;
      case 'cline':
        if (sp.cladding) return T.clad;
        return !LOD && u > sp.doors[0] && u < sp.doors[sp.doors.length - 1] ? T.gap : PAINT;
      case 'body': return doorLine(u) ? T.gap : PAINT;
      case 'sho':
        if (u < lf.len) return LOD ? L.headLo : u > lf.len * 0.62 ? L.amber : L.housing;
        if (lr && u > Lb - lr.len) return L.tail;
        return doorLine(u) ? T.gap : PAINT;
      case 'bframe': case 'tframe':
        if (paneOf(u)) return T.rubber;
        return inR(u, green) ? pillar : PAINT;
      case 'glass':
        if (glassOf(u)) return GLASS;
        if (paneOf(u)) return T.rubber;
        return inR(u, green) ? pillar : PAINT;
      case 'rail': return PAINT;
      case 'strip':
        if (u < sp.bonnetLine) return PAINT;
        if (u < sp.cowl - cowlW) return T.gap;
        if (u < sp.header) return T.gloss;
        if (!RS) return sp.roofStrip ? T.rubber : PAINT;
        if (u < RS[0]) return sp.roofStrip ? T.rubber : PAINT;
        if (u < RS[1]) return T.gloss;
        return sp.bootLine && u > sp.bootLine ? T.gap : PAINT;
      default: // roof
        if (!LOD && u > sp.bonnetLine && u < sp.bonnetLine + 0.009) return T.gap;
        if (!LOD && u > sp.cowl - cowlW && u < sp.cowl) return T.black;
        if (inR(u, WS)) return inR(u, wsIn) ? GLASS : T.gloss;
        if (inR(u, RS)) return inR(u, rsIn) ? GLASS : T.gloss;
        if (!LOD && sp.bootLine && u > sp.bootLine && u < sp.bootLine + 0.009) return T.gap;
        return PAINT;
    }
  };
  const gd = 0.007, e = 1e-5;
  const G = shell(S, zs, H, {
    crease: 62,
    /* sp.tagX(u, zone, rowName) and sp.pushX(u, rowName) are optional overrides for one kind: a tag (or nothing), and an inward push of a body point */
    tag: sp.tagX ? (s, i) => sp.tagX(uMid[s], rows[i][1], rows[i][0]) || tagOf(uMid[s], rows[i][1]) : (s, i) => tagOf(uMid[s], rows[i][1]),
    push: LOD ? (sp.pushX ? (s, i) => sp.pushX(us[s], rows[i][0]) : null) : (s, i) => {
      const u = us[s];
      if (i >= R.gB && i <= R.gT) { for (const p of panes) if (u >= p[0] + fw - e && u <= p[1] - fw + e) return gd; }
      if (i >= R.strip) {
        if (u >= wsIn[0] - e && u <= wsIn[1] + e) return gd;
        if (rsIn && u >= rsIn[0] - e && u <= rsIn[1] + e) return gd;
      }
      return sp.pushX ? sp.pushX(u, rows[i][0]) : 0;
    },
  });

  // ---- nose and tail
  const zoneAt = (i) => rows[i][1];
  const bandBulge = (b0, extra) => (i) => b0 + (zoneAt(Math.min(i, K - 2)) === 'body' || rows[i][0] === 'cladT' ? extra : 0);
  const COLS = LOD ? [-1, -0.56, 0, 0.56, 1] : [-1, -0.93, -0.8, -0.68, -0.56, -0.5, -0.25, 0, 0.25, 0.5, 0.56, 0.68, 0.8, 0.93, 1];
  const noseH = G[1][ns - 1], tailH = G[1][0];
  const fr = sp.front || {};
  const front = capGrid(noseH, 1, {
    cols: COLS, bulge: bandBulge(sp.bulgeF, sp.bumpOut ?? 0.02),
    tag: (i, c, f) => {
      const zone = zoneAt(i), af = Math.abs(f), own = fr.tag ? fr.tag(zone, rows[i][0], af) : null;
      if (own) return own;
      if (zone === 'under') return T.under;
      if (zone === 'lip') return valance;
      if (zone === 'low') return af < 0.5 && !LOD && fr.intake !== false ? { tag: T.grille, recess: 0.05 } : valance;
      if (zone === 'cline') return sp.cladding ? T.clad : PAINT;
      if (zone === 'body') return fr.bumperTag || PAINT;
      if (zone === 'sho') {
        if (af > 0.56) return LOD ? L.headLo : { tag: af > 0.86 ? L.amber : L.housing, wall: L.housing, recess: 0.035, cover: GLASS };
        if (af < 0.5 && fr.grille !== false) return LOD ? T.grille : { tag: T.grille, recess: 0.045 };
        return fr.grille === false ? PAINT : T.gloss;
      }
      return PAINT;
    },
  });
  const rear = sp.cabWall
    ? capGrid(tailH, -1, { cols: COLS, bulge: () => 0, tag: (i, c, f) => (zoneAt(i) === 'under' ? T.under : zoneAt(i) === 'glass' && Math.abs(f) < 0.56 ? GLASS : PAINT) })
    : capGrid(tailH, -1, {
      cols: COLS, bulge: bandBulge(sp.bulgeR, sp.bumpOut ?? 0.02),
      tag: (i, c, f) => {
        const zone = zoneAt(i), af = Math.abs(f), name = rows[i][0], own = sp.rearTag ? sp.rearTag(zone, name, af) : null;
        if (own) return own;
        if (zone === 'under') return T.under;
        if (zone === 'lip' || zone === 'low') return valance;
        if (zone === 'cline') return sp.cladding ? T.clad : PAINT;
        if (name === 'crL' && !LOD) return T.gap;
        if (zone === 'sho' && af > 0.56) return af < 0.68 && name === 'shS' && !LOD ? L.white : L.tail;
        return PAINT;
      },
    });
  S.add([...front, ...rear], 62);

  // ---- helpers on the surface
  const at = (u) => carPoints(sp, u);
  const yBelt = (u) => key(sp.belt, u);
  const onRoof = (u, x, lift = 0) => { const q = at(u); return [x, q.roof(x) + lift, zOf(u)]; };
  const noseP = front.P, tailP = rear.P;
  const FALL = { cladT: 'clad', lip2: 'lip', mid: 'lip', shM: 'shS' };
  const rowY = (H3, name) => H3[R[name] ?? R[FALL[name]]][1];
  const zNose = zOf(0) + sp.bulgeF, zTail = zOf(Lb) - sp.bulgeR;

  // ---- wheels, mud flaps
  const wx = sp.hw - 0.028 - sp.tw / 2;
  for (const ax of sp.axles) {
    for (const sd of [1, -1]) {
      carWheel(S, sd * wx, zOf(ax), sp.rT, sp.tw, sd, sp.wheel);
      if (!LOD && sp.flaps !== false) S.add(box(sd * wx, sp.rT * 0.95, zOf(ax + sp.Ra - 0.012), sp.tw + 0.03, sp.rT * 1.0, 0.008, T.flap), 30);
    }
  }

  // ---- number plates and their holders
  const yPF = (rowY(noseH, 'cladT') + rowY(noseH, 'shS')) / 2 + (sp.plateFdy || 0), bo = sp.bumpOut ?? 0.02;
  S.plate([0, yPF, zNose + bo + 0.012], [1, 0, 0], [0, 1, 0], 0.46, 0.115);
  S.add(box(0, yPF, zNose + bo + 0.003, 0.49, 0.135, 0.016, T.black), 30);
  let yPR = 0;
  if (!sp.cabWall) {
    yPR = (rowY(tailH, 'shS') + rowY(tailH, 'belt')) / 2 + (sp.plateRdy || 0);
    S.plate([0, yPR, zTail - 0.012], [-1, 0, 0], [0, 1, 0], 0.46, 0.115);
    S.add(box(0, yPR, zTail - 0.004, 0.50, 0.14, 0.014, T.black), 30);
  }

  if (!LOD) {
    // grille bars: proud of the recessed backing
    const bar = (H3, Pf, rowA, rowB, t, fHalf, tag, zs2) => {
      const y = lerp(rowY(H3, rowA), rowY(H3, rowB), t), iA = R[rowA], xr = lerp(H3[iA][0], H3[R[rowB]][0], t), line = [];
      for (let k = 0; k <= 6; k++) { const f = -fHalf + (2 * fHalf * k) / 6; line.push([f * xr, y, H3[iA][2] + zs2 * (sp.bulgeF * (1 - f * f) - 0.012)]); }
      S.add(pipe(line, 0.007, 4, tag, { caps: false }), 30);
    };
    if (fr.grille !== false) for (const t of fr.bars || [0.3, 0.62]) bar(noseH, noseP, 'shS', 'belt', t, 0.5, fr.barTag || C.chrome, 1);
    if (fr.intake !== false) for (const t of [0.35, 0.68]) bar(noseH, noseP, 'lip2', 'clad', t, 0.5, T.bumper, 1);
    // fog lamps in the lower corners, reflectors at the back
    const yFog = lerp(rowY(noseH, 'lip2'), rowY(noseH, 'clad'), 0.55), xr = noseH[R.mid][0];
    for (const sd of [1, -1]) {
      const zf = zOf(0) + sp.bulgeF * (1 - 0.72 * 0.72);
      if (fr.fog !== false) S.add(tube([sd * 0.72 * xr, yFog, zf - 0.02], [sd * 0.72 * xr, yFog, zf + 0.006], 0.038, 0.034, 12, T.gloss, { capB: L.headDim }), 40);
      // projector lamps inside the headlamp housings
      const yL = (rowY(noseH, 'shS') + rowY(noseH, 'belt')) / 2, xL = noseH[R.shM][0], rL = Math.min(0.036, (rowY(noseH, 'belt') - rowY(noseH, 'shS')) * 0.36);
      for (const fx of [0.64, 0.78]) { const zl = zOf(0) + sp.bulgeF * (1 - fx * fx); S.add(tube([sd * fx * xL, yL, zl - 0.036], [sd * fx * xL, yL, zl - 0.012], rL * 0.9, rL, 10, C.chrome, { capB: L.head }), 45); }
      if (!sp.cabWall && sp.reflectors !== false) {
        const yR = lerp(rowY(tailH, 'lip2'), rowY(tailH, 'clad'), 0.6), xt = tailH[R.mid][0], zr = zOf(Lb) - sp.bulgeR * (1 - 0.7 * 0.7);
        S.add(box(sd * 0.7 * xt, yR, zr - 0.002, 0.13, 0.03, 0.012, L.reflector), 30);
      }
    }
    // exhaust tip under the rear bumper, on the right
    if (!sp.cabWall && sp.exhaust !== false) S.add(tube([-0.42, rowY(tailH, 'c0') + 0.005, zOf(Lb) + 0.16], [-0.42, rowY(tailH, 'c0') - 0.005, zOf(Lb) - 0.012], 0.024, 0.027, 10, C.pipe, { capB: T.under }), 45);

    // door mirrors: pod on a short foot at the base of the front pillar, mirror face looking back
    const um = green[0] + (sp.mirrorU ?? 0.03), qm = at(um), ym = qm.yB + 0.085, zm = zOf(um) + 0.02;
    const pod = (sd) => {
      const x0 = qm.sx(qm.yB) - 0.01;
      const rings = [[x0 + 0.03, 0.035, 0.03], [x0 + 0.075, 0.095, 0.052], [x0 + 0.14, 0.11, 0.058], [x0 + 0.195, 0.095, 0.05], [x0 + 0.215, 0.06, 0.03]]
        .map(([x, rz, ry]) => ringZY(x, zm + 0.03 - rz * 0.3, ym, rz * 0.62, ry, 10, 2.6));
      let t = loft(rings, { def: sp.mirrorTag || PAINT, capA: T.black, capB: sp.mirrorTag || PAINT });
      t.push(...tube([x0 - 0.02, ym - 0.045, zm + 0.01], [x0 + 0.05, ym - 0.03, zm + 0.01], 0.022, 0.02, 6, T.black, { caps: false }));
      t.push(...quad([x0 + 0.07, ym - 0.04, zm - 0.022], [x0 + 0.2, ym - 0.04, zm - 0.018], [x0 + 0.2, ym + 0.04, zm - 0.018], [x0 + 0.07, ym + 0.04, zm - 0.022], C.mirror, [0, 0, -1]));
      return sd > 0 ? t : mirrorX(t);
    };
    for (const sd of [1, -1]) S.add(pod(sd), 55);

    // door handles
    for (const uh of sp.handles || []) {
      const q = at(uh), yh = q.yB - 0.095;
      for (const sd of [1, -1]) {
        S.add(rbox(sd * (q.sx(yh) + 0.006), yh, zOf(uh), 0.026, 0.028, 0.17, sp.handleTag || PAINT, { r: 0.011, bev: 0.008 }), 50);
        S.add(box(sd * (q.sx(yh) - 0.001), yh - 0.004, zOf(uh), 0.012, 0.05, 0.2, T.gap), 30);
      }
    }

    // wipers, parked along the base of the windscreen
    const wiper = (xPivot, xa, xb) => {
      const uA = sp.cowl + wsA + 0.03, uB = uA + 0.035, lift = 0.012;
      const a = onRoof(uA + 0.01, xa, lift), b = onRoof(uB, xb, lift), pv = onRoof(sp.cowl - 0.02, xPivot, 0.012), m = lerp3(a, b, 0.45);
      S.add(pipe([a, lerp3(a, b, 0.5), b], 0.007, 4, T.black), 30);
      S.add(pipe([pv, [m[0], m[1] + 0.012, m[2]]], 0.005, 4, T.black), 30);
      S.add(tube(pv, [pv[0], pv[1] + 0.012, pv[2]], 0.012, 0.01, 6, T.black), 40);
    };
    const xw = at(sp.cowl + 0.07).xs;
    wiper(-0.72 * xw, -0.88 * xw, -0.1 * xw);
    if (sp.wipers !== 1) wiper(0.1 * xw, -0.04 * xw, 0.74 * xw);
    if (sp.rearWiper && RS) {
      const a = onRoof(RS[1] - wsA - 0.05, -0.02, 0.012), b = onRoof(RS[1] - wsA - 0.05, 0.36, 0.012);
      S.add(pipe([a, b], 0.007, 4, T.black), 30);
    }
    // short aerial
    if (sp.aerial !== false) { const p = onRoof(sp.aerial || (RS ? RS[0] - 0.1 : sp.header + 0.3), 0, 0); S.add(box(p[0], p[1] + 0.028, p[2], 0.03, 0.06, 0.15, T.gloss, { top: [0.4, 0.35] }), 40); }
  }

  // ---- roof rails
  if (sp.rails) {
    const [ra, rb] = sp.rails, n = LOD ? 2 : 5;
    for (const sd of [1, -1]) {
      const q0 = at(ra - 0.06), q1 = at(rb + 0.06), line = [[sd * (q0.xe - 0.02), q0.yT, zOf(ra - 0.06)]];
      for (let k = 0; k <= n; k++) { const u = lerp(ra, rb, k / n), q = at(u); line.push([sd * (q.xe - 0.02), q.yT + 0.05, zOf(u)]); }
      line.push([sd * (q1.xe - 0.02), q1.yT, zOf(rb + 0.06)]);
      S.add(pipe(bend(line, 0.04, 2), 0.015, sg(6, 4), sp.railTag || C.alloy), 50);
      if (!LOD) { const um2 = (ra + rb) / 2, q = at(um2); S.add(box(sd * (q.xe - 0.02), q.yT + 0.02, zOf(um2), 0.03, 0.05, 0.08, T.black), 30); }
    }
  }

  // ---- cabin: lining, end walls, floor, dashboard, seats, steering wheel
  const cab0 = sp.cowl, cab1 = sp.cabinEnd;
  const lu = [cab0, cab1, sp.header];
  if (!LOD) lu.push(wsIn[0], wsIn[1]);
  for (const p of panes) lu.push(p[0] + fw, p[1] - fw);
  if (RS) lu.push(RS[0], rsIn[0], rsIn[1], RS[1]);
  for (const ax of sp.arches) for (const d of [-1.03, -0.7, 0, 0.7, 1.03]) lu.push(ax + d * sp.Ra);
  const ss = [...new Set(lu.filter((u) => u >= cab0 - 1e-6 && u <= cab1 + 1e-6).map(si))].sort((a, b) => a - b);
  const rr = (LOD ? ['c0', 'in', 'well', 'lip', 'belt', 'fT', 'edge', 'top'] : ['c0', 'in', 'well', 'lip2', 'clad', 'belt', 'gB', 'gT', 'fT', 'edge', 'strip', 'r1', 'top']).map((n) => R[n]);
  const glA = LOD ? R.belt : R.gB, glB = LOD ? R.fT : R.gT, wsRow = LOD ? R.edge : R.strip;
  liner(S, G, ss, rr, (sA, sB, iA, iB) => {
    const u = (us[sA] + us[sB]) / 2;
    if (iA >= glA && iB <= glB && glassOf(u)) return null;
    if (iA >= wsRow && (inR(u, wsIn) || inR(u, rsIn))) return null;
    return iA < R.well ? I.floor : iB <= R.belt ? I.card : iA >= R.fT ? (sp.roofTag || I.roof) : I.card;
  });
  const wallCols = [-1, 0, 1];
  const walls = [...capGrid(G[1][si(cab0)], -1, { cols: wallCols, tag: () => I.dark }), ...capGrid(G[1][si(cab1)], 1, { cols: wallCols, tag: () => I.dark })];
  S.add(walls, 30);
  (sp.cabinFn || buildCabin)(S, sp, { at, zOf, yBelt });
  S.bodyWidth = sp.W;
  return { zOf, at, G, us, R, rows, noseH, tailH, noseP, tailP, rowY, onRoof, zNose, zTail };
}

// Seats, dashboard and steering wheel of a car.
function buildCabin(S, sp, { at, zOf, yBelt }) {
  const seatTag = sp.seatTag || I.seatGrey, wIn = sp.W - 0.2;
  const yDash = yBelt(sp.cowl) - 0.02, uDash = sp.cowl + 0.2;
  // floor (above the sills, hides the wheel wells), tunnel, dashboard
  const yFl = key(sp.floor, (sp.cowl + sp.cabinEnd) / 2) + 0.14;
  S.add(box(0, yFl - 0.03, zOf((sp.cowl + sp.cabinEnd) / 2), wIn, 0.06, sp.cabinEnd - sp.cowl, I.floor, { faces: (f) => (f === 3 ? I.floor : null) }), 30);
  S.add(rbox(0, yDash - 0.13, zOf(uDash), wIn, 0.30, 0.44, I.dash, { r: 0.08, bev: 0.05 }), 50);
  if (!LOD) {
    S.add(rbox(-0.36 * (sp.W / 1.62), yDash + 0.045, zOf(uDash + 0.1), 0.36, 0.09, 0.2, I.dash, { r: 0.06, bev: 0.04 }), 50); // instrument hood
    S.add(box(0, yFl + 0.09, zOf(lerp(sp.cowl, sp.cabinEnd, 0.42)), 0.2, 0.18, (sp.cabinEnd - sp.cowl) * 0.5, I.dark), 30); // console
  }
  // seats
  const yS = yFl + 0.2;
  const seat = (x, u, w, bench) => {
    S.add(rbox(x, yS, zOf(u), w, 0.14, 0.5, seatTag, { r: 0.05, bev: 0.035 }), 55);
    S.add(rbox(x, yS + (bench ? 0.31 : 0.34), zOf(u + 0.29), w, bench ? 0.56 : 0.62, 0.12, seatTag, { rx: bench ? -0.2 : -0.28, r: 0.045, bev: 0.05, top: [0.88, 1] }), 55);
    for (const hx of bench ? [-w * 0.3, w * 0.3] : [0]) S.add(rbox(x + hx, yS + (bench ? 0.66 : 0.72), zOf(u + (bench ? 0.36 : 0.39)), 0.25, bench ? 0.13 : 0.17, 0.1, seatTag, { rx: -0.2, r: 0.04, bev: 0.04 }), 55);
  };
  const xs = 0.225 * sp.W;
  for (const [u, kind] of sp.seats) {
    if (kind === 2) { seat(xs, u, 0.47, false); seat(-xs, u, 0.47, false); }
    else seat(0, u, wIn - 0.14, true);
  }
  // steering wheel (right-hand drive: driver on -X)
  if (!LOD) {
    const c = [-xs, yDash + 0.02, zOf(uDash + 0.33)], n = norm([0, 0.42, -1]), uu = [1, 0, 0], vv = cross(n, uu);
    S.add(pipe(circle(c, uu, vv, 0.175, 16), 0.015, 6, I.wheel, { closed: true }), 60);
    S.add(tube(c, [c[0], c[1] - 0.09, c[2] + 0.22], 0.03, 0.035, 6, I.dark), 40);
    for (const a of [0, 2.1, 4.2]) { const p = circle(c, uu, vv, 0.17, 1, a + 0.52, a + 0.53)[0]; S.add(pipe([c, p], 0.012, 4, I.wheel, { caps: false }), 30); }
    S.add(disc(add3(c, mul(n, 0.012)), n, 0.05, 10, I.wheel), 30);
  }
  S.anchors.seat = [-xs, yS + 0.07, zOf(sp.seats[0][0])];
}

const HATCH = {
  Lb: 3.60, W: 1.62, rT: 0.285, tw: 0.175, bulgeF: 0.045, bulgeR: 0.03, tumble: 0.27,
  arches: [0.68, 3.05], axles: [0.68, 3.05],
  floor: [[0, 0.27], [0.05, 0.235], [0.14, 0.21], [0.28, 0.195], [0.40, 0.19], [3.24, 0.19], [3.42, 0.215], [3.54, 0.25], [3.60, 0.30]],
  clad: [[0, 0.40], [0.3, 0.37], [0.45, 0.33], [3.20, 0.33], [3.40, 0.40], [3.60, 0.44]],
  crease: [[0, 0.52], [0.4, 0.60], [1.0, 0.65], [3.0, 0.71], [3.60, 0.675]],
  belt: [[0, 0.675], [0.03, 0.712], [0.08, 0.742], [0.18, 0.772], [0.5, 0.835], [0.86, 0.905], [2.90, 0.955], [3.38, 0.98], [3.50, 0.96], [3.57, 0.92], [3.60, 0.86]],
  top: [[0, 0.72], [0.03, 0.76], [0.08, 0.792], [0.18, 0.822], [0.5, 0.885], [0.86, 0.955], [1.44, 1.455], [2.05, 1.495], [2.92, 1.475], [3.36, 1.035], [3.50, 1.01], [3.57, 0.97], [3.60, 0.91]],
  crown: [[0, 0.02], [0.5, 0.035], [0.86, 0.035], [1.44, 0.03], [2.92, 0.03], [3.36, 0.02], [3.60, 0.012]],
  planF: { c: 0.24, D: 0.40 }, planR: { c: 0.16, D: 0.30 },
  cowl: 0.86, header: 1.44, rearScreen: [2.95, 3.36],
  panes: [[1.04, 1.98], [2.06, 2.80]], blackPillars: true,
  doors: [0.97, 2.015, 2.86], handles: [1.86, 2.70], bonnetLine: 0.12,
  lampF: { len: 0.27, h: 0.105 }, lampR: { len: 0.14, h: 0.2, tip: 0.19 }, bumpF: 0.26, bumpR: 0.2,
  cabinEnd: 3.46, seats: [[1.88, 2], [2.64, 1]], rearWiper: true,
  wheel: { spokes: 7, twin: false, spokeW: 0.017, color: C.alloy },
};

const SEDAN = {
  Lb: 4.20, W: 1.70, rT: 0.30, tw: 0.185, bulgeF: 0.045, bulgeR: 0.03, tumble: 0.33,
  arches: [0.82, 3.33], axles: [0.82, 3.33],
  floor: [[0, 0.26], [0.05, 0.23], [0.14, 0.205], [0.3, 0.19], [0.42, 0.18], [3.78, 0.18], [4.0, 0.21], [4.13, 0.25], [4.20, 0.30]],
  clad: [[0, 0.385], [0.3, 0.36], [0.48, 0.32], [3.75, 0.32], [3.98, 0.40], [4.20, 0.44]],
  crease: [[0, 0.51], [0.4, 0.58], [1.1, 0.64], [3.4, 0.71], [4.20, 0.69]],
  belt: [[0, 0.665], [0.03, 0.70], [0.08, 0.728], [0.18, 0.755], [0.55, 0.82], [1.02, 0.89], [3.0, 0.935], [3.55, 0.965], [4.03, 0.96], [4.14, 0.93], [4.20, 0.875]],
  top: [[0, 0.71], [0.03, 0.748], [0.08, 0.778], [0.18, 0.805], [0.55, 0.87], [1.02, 0.94], [1.70, 1.405], [2.3, 1.445], [2.96, 1.415], [3.56, 1.02], [4.03, 1.01], [4.14, 0.98], [4.20, 0.925]],
  crown: [[0, 0.02], [0.55, 0.035], [1.02, 0.035], [1.7, 0.03], [2.96, 0.03], [3.56, 0.022], [4.20, 0.012]],
  planF: { c: 0.24, D: 0.40 }, planR: { c: 0.17, D: 0.32 },
  cowl: 1.02, header: 1.70, rearScreen: [2.99, 3.55],
  panes: [[1.22, 2.15], [2.23, 2.90]], blackPillars: true,
  doors: [1.14, 2.185, 2.98], handles: [2.03, 2.80], bonnetLine: 0.12, bootLine: 3.62,
  lampF: { len: 0.30, h: 0.10 }, lampR: { len: 0.24, h: 0.125, tip: 0.05 }, bumpF: 0.26, bumpR: 0.22,
  cabinEnd: 3.585, seats: [[2.06, 2], [2.80, 1]], handleTag: C.chrome,
  front: { bars: [0.25, 0.5, 0.75] },
  fill: 0.36, wheel: { spokes: 5, twin: true, color: C.alloy, segs: 24 },
};

const SUV = {
  Lb: 4.20, W: 1.80, rT: 0.335, tw: 0.215, bulgeF: 0.04, bulgeR: 0.03, tumble: 0.26, archGap: 0.065, flare: 0.014, flareW: 0.075, cladding: true,
  arches: [0.86, 3.44], axles: [0.86, 3.44],
  floor: [[0, 0.36], [0.05, 0.31], [0.14, 0.27], [0.3, 0.24], [0.42, 0.225], [3.85, 0.225], [4.03, 0.27], [4.14, 0.32], [4.20, 0.38]],
  clad: [[0, 0.52], [0.3, 0.48], [0.46, 0.40], [3.82, 0.40], [3.98, 0.50], [4.20, 0.55]],
  crease: [[0, 0.66], [0.5, 0.72], [1.1, 0.78], [3.6, 0.84], [4.20, 0.80]],
  belt: [[0, 0.885], [0.03, 0.93], [0.08, 0.958], [0.18, 0.98], [0.55, 1.015], [1.08, 1.05], [3.68, 1.095], [4.04, 1.10], [4.14, 1.055], [4.20, 0.975]],
  top: [[0, 0.93], [0.03, 0.975], [0.08, 1.005], [0.18, 1.028], [0.55, 1.065], [1.08, 1.10], [1.66, 1.565], [2.3, 1.595], [3.60, 1.57], [4.02, 1.15], [4.14, 1.105], [4.20, 1.025]],
  crown: [[0, 0.02], [0.55, 0.035], [1.08, 0.035], [1.66, 0.03], [3.6, 0.03], [4.02, 0.02], [4.20, 0.012]],
  planF: { c: 0.20, D: 0.34 }, planR: { c: 0.14, D: 0.26 },
  cowl: 1.08, header: 1.66, rearScreen: [3.63, 4.0],
  panes: [[1.26, 2.14], [2.22, 2.96], [3.04, 3.54]], blackPillars: true,
  doors: [1.18, 2.18, 3.0], handles: [2.04, 2.86], bonnetLine: 0.12,
  lampF: { len: 0.30, h: 0.13 }, lampR: { len: 0.16, h: 0.22, tip: 0.2 }, bumpF: 0.26, bumpR: 0.2,
  cabinEnd: 4.08, seats: [[2.08, 2], [2.93, 1]], rearWiper: true, roofStrip: true,
  rails: [1.9, 3.5], mirrorTag: T.gloss, handleTag: C.chrome,
  front: { bars: [0.22, 0.48, 0.74] },
  fill: 0.42, wheel: { spokes: 5, twin: false, spokeW: 0.03, color: C.alloyDark, segs: 24 },
};
// @@CARS
// ------------------------------------------------------------------ tempo
// Small goods carrier: a cab-over cab from the car builder, then a chassis and an open load bed.
const TEMPO_CAB = {
  Lb: 1.50, W: 1.50, rT: 0.27, tw: 0.15, bulgeF: 0.025, bulgeR: 0, tumble: 0.14, bumpOut: 0.03,
  arches: [0.62], axles: [0.62],
  floor: [[0, 0.36], [0.04, 0.33], [0.12, 0.31], [0.25, 0.30], [1.50, 0.30]],
  clad: [[0, 0.47], [1.50, 0.44]],
  crease: [[0, 0.60], [1.50, 0.66]],
  belt: [[0, 0.80], [0.03, 0.85], [0.08, 0.885], [0.20, 0.93], [1.50, 0.99]],
  top: [[0, 0.845], [0.03, 0.895], [0.08, 0.93], [0.20, 0.98], [0.62, 1.74], [0.85, 1.81], [1.50, 1.81]],
  crown: [[0, 0.02], [0.20, 0.03], [0.62, 0.04], [1.50, 0.04]],
  planF: { c: 0.14, D: 0.25 }, planR: null,
  cowl: 0.20, header: 0.62, rearScreen: null,
  panes: [[0.42, 1.36]], blackPillars: false,
  doors: [0.33, 1.42], handles: [1.27], bonnetLine: 0.07,
  lampF: { len: 0.14, h: 0.12 }, lampR: null, bumpF: 0.22, bumpR: 0,
  cabWall: true, cabinEnd: 1.47, seats: [[0.98, 1]], aerial: false, handleTag: T.black, mirrorTag: T.black,
  front: { bars: [0.5], barTag: T.gloss, bumperTag: T.bumper },
  wheel: { steel: { hub: 0.012, hubR: 0.05, dish: 0.045, holes: 6, holeR: 0.016, nuts: 5, nutR: 0.035 }, color: T.steel, rimFrac: 0.62 },
};

function buildTempo(S) {
  const sp = { ...TEMPO_CAB };
  const { zOf } = buildCar(S, sp);
  const hwD = 0.75, uA = 1.56, uB = 3.74, uMid = (uA + uB) / 2, len = uB - uA;
  const yDeck = 0.66, rT = sp.rT, uAx = 2.72;
  // chassis rails, cross members, rear axle with differential, fuel tank, spare wheel, exhaust
  for (const sd of [1, -1]) S.add(box(sd * 0.30, 0.50, zOf(2.25), 0.07, 0.13, 2.95, T.under), 30);
  for (const u of [1.7, 2.3, 3.2, 3.66]) S.add(box(0, 0.50, zOf(u), 0.60, 0.08, 0.06, T.under), 30);
  S.add(tube([-0.60, rT, zOf(uAx)], [0.60, rT, zOf(uAx)], 0.045, 0.045, sg(8, 5), T.under, { caps: false }), 50);
  S.add(rbox(0, rT, zOf(uAx), 0.24, 0.22, 0.24, T.under, { r: 0.09, bev: 0.06 }), 50);
  S.add(rbox(-0.50, 0.46, zOf(2.0), 0.26, 0.2, 0.5, T.metal, { r: 0.06, bev: 0.04 }), 50);
  if (!LOD) {
    for (const sd of [1, -1]) S.add(pipe([[sd * 0.30, 0.46, zOf(uAx - 0.42)], [sd * 0.30, rT - 0.04, zOf(uAx)], [sd * 0.30, 0.46, zOf(uAx + 0.42)]], 0.02, 4, T.under), 40); // leaf springs
    S.add(pipe(bend([[-0.2, 0.36, zOf(1.3)], [-0.2, 0.34, zOf(2.4)], [-0.55, 0.34, zOf(2.5)], [-0.55, 0.34, zOf(3.1)]], 0.08, 2), 0.022, 6, T.steelDark), 50);
    S.add(tube([0, 0.37, zOf(3.36)], [0, 0.50, zOf(3.36)], 0.24, 0.24, 14, T.tyre), 40); // spare wheel under the bed
  }
  // deck floor and under-frame
  S.add(box(0, yDeck - 0.03, zOf(uMid), hwD * 2, 0.06, len, T.deckFloor), 30);
  S.add(box(0, yDeck - 0.085, zOf(uMid), hwD * 2 - 0.2, 0.05, len - 0.1, T.under), 30);
  // drop sides with pressed ribs, hinges and a top rail; head board with a guard frame behind the cab
  const hb = 0.36, yb0 = yDeck, th = 0.028;
  const panel = (cx, cz, sx, sz, alongZ) => {
    S.add(box(cx, yb0 + hb / 2, cz, sx, hb, sz, T.deck), 30);
    S.add(box(cx, yb0 + hb + 0.012, cz, sx + (alongZ ? 0.014 : 0), 0.03, sz + (alongZ ? 0 : 0.014), T.deck), 30);
  };
  for (const sd of [1, -1]) {
    panel(sd * (hwD - th / 2), zOf(uMid), th, len, true);
    if (!LOD) {
      const nr = 7;
      for (let k = 0; k < nr; k++) { const u = lerp(uA + 0.16, uB - 0.16, k / (nr - 1)); S.add(box(sd * (hwD + 0.006), yb0 + hb / 2, zOf(u), 0.014, hb - 0.07, 0.09, T.deck, { top: [1, 0.7] }), 30); }
      for (const u of [uA + 0.3, uMid, uB - 0.3]) S.add(box(sd * (hwD + 0.004), yb0 + 0.01, zOf(u), 0.02, 0.07, 0.06, T.steelDark), 30);
      S.add(pipe([[sd * (hwD + 0.012), yb0 + hb - 0.05, zOf(uA + 0.05)], [sd * (hwD + 0.012), yb0 + hb - 0.05, zOf(uB - 0.05)]], 0.009, 4, T.steelDark, { caps: false }), 30);
    }
  }
  panel(0, zOf(uB - th / 2), hwD * 2 - 2 * th, th, false);
  if (!LOD) {
    for (const x of [-0.45, 0, 0.45]) S.add(box(x, yb0 + hb / 2, zOf(uB + 0.006), 0.09, hb - 0.07, 0.014, T.deck, { top: [0.7, 1] }), 30);
    for (const x of [-0.62, 0.62]) S.add(box(x, yb0 + hb - 0.05, zOf(uB + 0.008), 0.05, 0.08, 0.02, T.steelDark), 30);
  }
  S.add(box(0, yb0 + 0.30, zOf(uA + th / 2), hwD * 2, 0.60, th, T.deck), 30);
  const fr = [[-hwD + 0.03, yb0 + 0.6, zOf(uA + 0.015)], [-hwD + 0.03, 1.80, zOf(uA + 0.015)], [hwD - 0.03, 1.80, zOf(uA + 0.015)], [hwD - 0.03, yb0 + 0.6, zOf(uA + 0.015)]];
  S.add(pipe(bend(fr, 0.07, 3), 0.018, sg(6, 4), T.steelDark), 50);
  if (!LOD) for (const y of [1.25, 1.52]) S.add(pipe([[-hwD + 0.03, y, zOf(uA + 0.015)], [hwD - 0.03, y, zOf(uA + 0.015)]], 0.012, 4, T.steelDark, { caps: false }), 30);
  // rear wheels, mudguards with flaps
  const wx = hwD - 0.035 - 0.075;
  for (const sd of [1, -1]) {
    carWheel(S, sd * wx, zOf(uAx), rT, 0.15, sd, sp.wheel);
    S.add(arcStrip(rT, zOf(uAx), rT + 0.045, 0.018, 0.105, 12, 168, sg(10, 4), T.black, sd * wx), 50);
    if (!LOD) S.add(box(sd * wx, 0.25, zOf(uAx + rT + 0.075), 0.2, 0.26, 0.008, T.flap), 30);
  }
  // under-run bar, tail lamps, yellow plate
  S.add(box(0, 0.47, zOf(uB - 0.03), 1.40, 0.07, 0.05, T.bumper), 30);
  for (const sd of [1, -1]) {
    S.add(rbox(sd * 0.60, 0.56, zOf(uB - 0.012), 0.16, 0.03, 0.09, L.tail, { rx: Math.PI / 2, r: 0.02, bev: 0.008 }), 40);
    if (!LOD) S.add(rbox(sd * 0.47, 0.56, zOf(uB - 0.012), 0.07, 0.03, 0.09, L.amber, { rx: Math.PI / 2, r: 0.02, bev: 0.008 }), 40);
  }
  S.plate([0, 0.565, zOf(uB) - (LOD ? 0.03 : 0.006)], [-1, 0, 0], [0, 1, 0], 0.40, 0.10);
  S.add(box(0, 0.565, zOf(uB - 0.004), 0.43, 0.12, 0.012, T.black), 30);
  S.bodyWidth = 1.5;
}
// ---------------------------------------------------------- auto-rickshaw
function buildAuto(S) {
  const rT = 0.20, RaR = 0.262, zR = -0.98, zFw = 1.06, RaF = 0.285, zN = 1.165, zB = -1.30;
  const HW = [[-1.30, 0.59], [-1.27, 0.625], [-1.20, 0.648], [-1.05, 0.655], [0.62, 0.655], [0.84, 0.632], [0.96, 0.595], [1.05, 0.535], [1.12, 0.445], [1.165, 0.34]];
  const FL = [[-1.30, 0.44], [-1.24, 0.38], [-1.15, 0.31], [-1.05, 0.27], [0.74, 0.27]];
  // top of the body side: tail, rear body, the slanted edge down to the sill, the sill, the front panel
  const YS = [[-1.30, 0.97], [-1.27, 0.99], [-1.20, 1.0], [-0.90, 1.0], [-0.78, 0.97], [-0.66, 0.86], [-0.52, 0.62], [-0.42, 0.45], [-0.36, 0.37],
    [0.40, 0.37], [0.44, 0.385], [0.50, 0.48], [0.60, 0.70], [0.74, 0.93], [0.86, 0.995], [0.96, 0.992], [1.05, 0.975], [1.12, 0.94], [1.165, 0.885]];
  // the deck inside: rear shelf, seat box, floor, then the inner face of the front panel
  const YD = [[-1.30, 2], [-0.94, 2], [-0.90, 0.52], [-0.44, 0.52], [-0.40, 0.35], [0.80, 0.35], [0.84, 2]];
  const CR = [[0.80, 0], [0.84, 0.012], [1.0, 0.03], [1.165, 0.03]];
  const TK = [[-1.30, 0.035], [-1.20, 0.015], [0.62, 0.015], [0.80, 0.05], [1.0, 0.12], [1.165, 0.10]];
  const RT = [[-1.30, 0.045], [-1.20, 0.022], [0.62, 0.022], [0.84, 0.05], [1.0, 0.09], [1.165, 0.10]];
  const rows = LOD
    ? [['c0', 'under'], ['tun', 'under'], ['in', 'under'], ['well', 'under'], ['lip', 'side'], ['s2', 'side'], ['s3', 'side'], ['rimO', 'rim'], ['rimI', 'wall'], ['inW', 'deck'], ['top', null]]
    : [['c0', 'under'], ['tun', 'under'], ['in', 'under'], ['well', 'under'], ['lip', 'side'], ['s1', 'side'], ['s2', 'side'], ['s3', 'side'], ['sA', 'side'], ['rimO', 'rim'], ['rimI', 'wall'], ['inW', 'deck'], ['d1', 'deck'], ['top', null]];
  const K = rows.length, R = {};
  rows.forEach((r, i) => { R[r[0]] = i; });
  const sect = (z) => {
    const w = key(HW, z);
    const yF = key(FL, z), qf = RaF * RaF - sq(z - zFw);
    const yTun = qf > 0 ? Math.max(yF, rT + Math.sqrt(qf)) : yF; // cut-out over the front wheel, in the middle only
    const yA = Math.max(yF, archY(z - zR, RaR, rT));
    const yS = Math.max(key(YS, z), yA + 0.08), yD = Math.min(key(YD, z), yS), cr = key(CR, z);
    const tuck = Math.min(key(TK, z), 0.45 * w), rt = Math.min(key(RT, z), 0.4 * (yS - yA)), wt = 0.035 + rt;
    const xIn = Math.max(0.18, Math.min(0.475, w - tuck - 0.04));
    const P = {
      c0: [0, yTun], tun: [0.115, yTun], in: [xIn, yF], well: [xIn, yA], lip: [w - tuck - 0.012, yA],
      s1: [w - 0.45 * tuck, lerp(yA, yS - rt, 0.3)], s2: [w, lerp(yA, yS - rt, 0.62)], s3: [w, yS - rt],
      sA: [w - 0.29 * rt, yS - 0.29 * rt], rimO: [w - rt, yS], rimI: [w - wt, yS], inW: [w - wt - 0.006, yD],
      d1: [(w - wt) * 0.55, yD + cr * 0.72], top: [0, yD + cr],
    };
    return rows.map((r) => P[r[0]]);
  };
  const st = stationList(zB, zN);
  for (const k of [...HW, ...YS, ...YD, ...TK]) st.hard(k[0]);
  st.arch(zR, RaR, LOD ? 4 : 10);
  if (!LOD) { for (const z of [-1.285, -1.24, -1.15, 0.92, 1.0, 1.09, 1.145]) st.soft(z, 0.012); st.fill(0.22); }
  const zs = st.sorted(false), ns = zs.length, H = zs.map(sect);
  const zMid = zs.map((z, s) => (s < ns - 1 ? (z + zs[s + 1]) / 2 : z));
  const G = shell(S, zs, H, {
    crease: 55,
    tag: (s, i) => {
      const zone = rows[i][1], z = zMid[s];
      if (zone === 'under') return T.under;
      if (zone === 'side') return PAINT;
      const open = z > -0.94 && z < 0.80;
      if (zone === 'rim') return open && z > -0.36 && z < 0.44 ? T.black : PAINT;
      if (zone === 'wall') return PAINT;
      if (z >= 0.80) return PAINT; // top of the front panel
      if (z <= -0.94) return PAINT;
      return z < -0.44 ? T.under : T.mat;
    },
  });
  const cols = LOD ? [-1, 0, 1] : [-1, -0.8, -0.5, 0, 0.5, 0.8, 1];
  const capTag = (i) => (rows[i][1] === 'under' ? T.under : PAINT);
  // the front-wheel tunnel stays open at the nose
  const front = capGrid(G[1][ns - 1], 1, { cols, bulge: () => 0.04, tag: (i) => (rows[i][0] === 'c0' || rows[i][0] === 'tun' ? null : capTag(i)) });
  const rear = capGrid(G[1][0], -1, { cols, bulge: () => 0.018, tag: capTag });
  S.add([...front, ...rear], 55);

  // ---- wheels: two at the back inside the body, one in front under a mudguard
  const steel = { steel: { hub: 0.012, hubR: 0.042, dish: 0.04, holes: 0, nuts: 4, nutR: 0.03, nutSize: 0.008 }, color: T.steel, rimFrac: 0.56, segs: 24 };
  for (const sd of [1, -1]) {
    carWheel(S, sd * 0.565, zR, rT, 0.11, sd, steel);
    if (!LOD) S.add(box(sd * 0.565, 0.21, zR - RaR + 0.012, 0.13, 0.22, 0.008, T.flap), 30);
  }
  bikeWheel(S, zFw, rT, 0.10, { segs: 24, disc2: true, tyre: 0.075, color: T.steel });
  S.add(arcStrip(rT, zFw, rT + 0.022, 0.022, 0.082, 18, 172, sg(14, 5), PAINT, 0, { lip: 0.075 }), 55);
  for (const sd of [1, -1]) S.add(tube([sd * 0.068, rT, zFw], [sd * 0.068, 0.50, zFw - 0.07], 0.016, 0.018, sg(8, 4), T.metal, { caps: false }), 50);
  if (!LOD) {
    S.add(pipe([[0.092, rT + 0.02, zFw + 0.02], [0.092, 0.47, zFw - 0.03]], 0.02, 8, C.steel), 50); // front spring
    for (const sd of [1, -1]) S.add(tube([sd * 0.068, rT, zFw], [sd * 0.105, rT, zFw], 0.014, 0.014, 6, C.steel), 40);
  }

  // ---- face: one headlamp in a bright ring, indicators, front plate
  const zF = zN + 0.04;
  S.add(tube([0, 0.705, zF - 0.045], [0, 0.705, zF + 0.022], 0.088, 0.082, sg(18, 8), C.chrome, { capB: L.head }), 50);
  if (!LOD) S.add(tube([0, 0.705, zF + 0.022], [0, 0.705, zF + 0.03], 0.066, 0.05, 14, L.head, { capB: L.head }), 60);
  for (const sd of [1, -1]) {
    S.add(rbox(sd * 0.43, 0.80, 1.13, 0.075, 0.055, 0.055, L.amber, { r: 0.02, bev: 0.015 }), 55);
    if (!LOD) S.add(box(sd * 0.415, 0.80, 1.105, 0.09, 0.065, 0.05, T.black), 30);
  }
  S.plate([0, 0.565, zF + (LOD ? 0.03 : 0.006)], [1, 0, 0], [0, 1, 0], 0.30, 0.075);
  if (!LOD) S.add(box(0, 0.565, zF - 0.002, 0.32, 0.09, 0.012, T.black), 30);

  // ---- windscreen: flat glass in a black frame, leaning back; wiper; mirrors on stalks
  const lean = -0.165, wy = 1.30, wz = 0.81, wsTop = [0, wy + 0.3 * Math.cos(lean), wz + 0.3 * Math.sin(lean)];
  const onWs = (x, t, out = 0) => [x, wy + t * 0.3 * Math.cos(lean) + out * -Math.sin(lean) * -1, wz + t * 0.3 * Math.sin(lean) + out * Math.cos(lean)];
  S.add(box(0, wy, wz, 1.13, 0.60, 0.008, GLASS, { rx: lean }), 30);
  for (const sd of [1, -1]) S.add(rbox(sd * 0.585, wy, wz, 0.045, 0.66, 0.045, T.black, { rx: lean, r: 0.012, bev: 0.008 }), 50);
  for (const t of [-1.04, 1.04]) { const p = onWs(0, t); S.add(box(0, p[1], p[2], 1.17, 0.045, 0.045, T.black, { rx: lean }), 30); }
  if (!LOD) {
    const pv = onWs(0.0, 0.93, 0.02), tip = onWs(-0.30, 0.1, 0.014);
    S.add(pipe([pv, tip], 0.006, 4, T.black), 30);
    S.add(pipe([onWs(-0.33, 0.55, 0.012), onWs(-0.27, -0.42, 0.012)], 0.008, 4, T.black), 30);
    for (const sd of [1, -1]) {
      const a = [sd * 0.60, 1.20, wz + 0.02], b = [sd * 0.70, 1.26, wz + 0.05], c = [sd * 0.705, 1.33, wz + 0.05];
      S.add(pipe([a, b, c], 0.007, 5, T.black), 40);
      S.add(rbox(sd * 0.71, 1.37, wz + 0.05, 0.085, 0.13, 0.024, T.black, { r: 0.01, bev: 0.006 }), 50);
      S.add(quad([sd * 0.71 - 0.035, 1.315, wz + 0.037], [sd * 0.71 + 0.035, 1.315, wz + 0.037], [sd * 0.71 + 0.035, 1.425, wz + 0.037], [sd * 0.71 - 0.035, 1.425, wz + 0.037], C.mirror, [0, 0, -1]), 30);
    }
  }

  // ---- soft canopy: a crowned sheet with a peak over the windscreen, across the roof and down the back
  const path0 = [[0.90, 1.575], [0.80, 1.632], [0.66, 1.662], [0.30, 1.685], [-0.30, 1.685], [-0.70, 1.668], [-0.94, 1.628], [-1.10, 1.555], [-1.20, 1.445], [-1.258, 1.30], [-1.285, 1.15], [-1.295, 1.0]];
  const path = [];
  if (LOD) path.push(...path0.filter((_, k) => k !== 2 && k !== 5 && k !== 10));
  else {
    const kz = path0.map((p, k) => [k, p[0]]), ky = path0.map((p, k) => [k, p[1]]);
    for (let k = 0; k < path0.length - 1; k++) for (const f of k < 4 ? [0, 0.5] : [0, 1 / 3, 2 / 3]) path.push([skey(kz, k + f), skey(ky, k + f)]);
    path.push(path0[path0.length - 1]);
  }
  const hoodW = (z) => key([[-1.295, 0.628], [-0.9, 0.638], [0.3, 0.636], [0.9, 0.615]], z);
  const m = LOD ? 2 : 4, thick = 0.018;
  const hoodRings = path.map((p, k) => {
    const a = path[Math.max(0, k - 1)], b = path[Math.min(path.length - 1, k + 1)];
    const tz = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tz, ty), nz = ty / l, ny = -tz / l;
    const hw = hoodW(p[0]), crown = 0.05 * clamp(ny, 0.25, 1), dv = 0.07;
    // [x, height along the normal]
    const prof = [[hw, -dv], [hw, -0.03], [hw - 0.012, -0.009], [hw - 0.045, 0]];
    for (let j = m - 1; j >= 1; j--) { const f = j / m; prof.push([(hw - 0.045) * f, crown * (1 - f * f)]); }
    prof.push([0, crown]);
    const outer = [...prof, ...prof.slice(0, -1).reverse().map(([x, h]) => [-x, h])];
    const inner = outer.map(([x, h], i2) => { const edge = i2 < 2 || i2 >= outer.length - 2; return [x - Math.sign(x) * (edge ? thick : Math.min(thick, Math.abs(x))), edge ? h : h - thick]; });
    const P3 = ([x, h]) => [x, p[1] + ny * h, p[0] + nz * h];
    return [...outer.map(P3), ...inner.reverse().map(P3)];
  });
  const nRing = hoodRings[0].length, half = nRing / 2;
  const backA = path.findIndex((p) => p[1] < 1.50 && p[0] < -1.0), backB = path.findIndex((p) => p[1] < 1.17 && p[0] < -1.0);
  S.add(loft(hoodRings, {
    tag: (s, i) => {
      // rear window: clear panel in the back of the canopy, through both skins
      if (s >= backA && s < backB) { const j = i < half ? i : nRing - 2 - i; if (j >= 4 && j < half - 5) return GLASS; }
      return i >= half ? T.hoodDark : T.hood;
    },
    capA: T.hood, capB: T.hood, stripCaps: true,
  }), 50);
  // canopy side panels over the rear seat
  const quarter = [[-0.46, 1.628], [-0.70, 1.622], [-0.94, 1.582], [-1.085, 1.515], [-1.175, 1.415], [-1.235, 1.28], [-1.265, 1.14], [-1.275, 1.0], [-0.86, 1.0], [-0.62, 1.30]];
  for (const sd of [1, -1]) {
    S.add(loft([quarter.map(([z, y]) => [sd * 0.618, y, z]), quarter.map(([z, y]) => [sd * 0.634, y, z])],
      { def: T.hood, capA: sd > 0 ? T.hoodDark : T.hood, capB: sd > 0 ? T.hood : T.hoodDark }), 30);
    // frame: hoop behind the driver, front edge of the side panel
    S.add(pipe(bend([[sd * 0.612, 0.37, 0.02], [sd * 0.612, 1.60, 0.02], [sd * 0.55, 1.655, 0.02]], 0.05, 2), 0.016, sg(6, 4), T.black), 50);
    if (!LOD) S.add(pipe([[sd * 0.625, 1.0, -0.86], [sd * 0.625, 1.30, -0.62], [sd * 0.625, 1.628, -0.46]], 0.012, 5, T.black), 40);
  }
  S.add(pipe([[-0.612, 1.03, 0.02], [0.612, 1.03, 0.02]], 0.015, sg(6, 4), C.steel, { caps: false }), 50);

  // ---- inside: driver seat on its box, partition, bench, handlebar, meter
  S.add(box(0, 0.44, 0.24, 0.44, 0.18, 0.30, PAINT), 30);
  S.add(rbox(0, 0.575, 0.24, 0.52, 0.12, 0.38, I.seatBrown, { r: 0.05, bev: 0.035 }), 55);
  S.add(rbox(0, 0.80, 0.045, 1.14, 0.40, 0.05, I.seatBrown, { r: 0.02, bev: 0.02 }), 50);
  S.add(rbox(0, 0.585, -0.665, 1.12, 0.12, 0.43, I.seatBrown, { r: 0.05, bev: 0.035 }), 55);
  S.add(rbox(0, 0.90, -0.915, 1.12, 0.48, 0.10, I.seatBrown, { rx: -0.13, r: 0.04, bev: 0.04 }), 55);
  const hb = [[-0.31, 0.99, 0.585], [-0.17, 0.99, 0.60], [-0.06, 0.955, 0.62], [0.06, 0.955, 0.62], [0.17, 0.99, 0.60], [0.31, 0.99, 0.585]];
  S.add(pipe(bend(hb, 0.03, 2), 0.013, sg(6, 4), T.metal), 50);
  for (const sd of [1, -1]) S.add(tube([sd * 0.215, 0.99, 0.595], [sd * 0.325, 0.99, 0.583], 0.019, 0.019, sg(8, 4), T.black), 50);
  S.add(tube([0, 0.955, 0.62], [0, 0.50, 0.87], 0.024, 0.028, sg(8, 4), T.metal, { caps: false }), 50);
  if (!LOD) {
    S.add(rbox(0, 0.99, 0.645, 0.13, 0.06, 0.09, T.black, { r: 0.025, bev: 0.02 }), 50); // speedometer pod
    for (const sd of [1, -1]) S.add(pipe([[sd * 0.215, 0.985, 0.615], [sd * 0.30, 0.98, 0.625]], 0.005, 4, C.steel), 30); // levers
    // fare meter on the kerb side of the dash
    S.add(rbox(0.40, 1.085, 0.765, 0.105, 0.15, 0.07, T.black, { r: 0.015, bev: 0.012 }), 50);
    S.add(quad([0.36, 1.05, 0.729], [0.44, 1.05, 0.729], [0.44, 1.12, 0.729], [0.36, 1.12, 0.729], T.meter, [0, 0, -1]), 30);
    S.add(tube([0.40, 0.99, 0.78], [0.40, 1.02, 0.77], 0.012, 0.012, 5, T.black, { caps: false }), 30);
  }

  // ---- back: engine cover with louvres, tail lamps, yellow plate, guard bar
  const zb = zB - 0.018;
  if (!LOD) {
    for (let k = 0; k < 5; k++) S.add(box(0, 0.555 + k * 0.034, zb - 0.004, 0.44, 0.014, 0.012, T.gap, { rx: 0.5 }), 30);
    const lid = [[-0.29, 0.50, zb - 0.002], [0.29, 0.50, zb - 0.002], [0.29, 0.725, zb - 0.002], [-0.29, 0.725, zb - 0.002]];
    S.add(pipe(lid, 0.004, 4, T.gap, { closed: true }), 30);
    S.add(box(0.27, 0.61, zb - 0.006, 0.02, 0.05, 0.012, C.steel), 30);
  }
  for (const sd of [1, -1]) {
    S.add(rbox(sd * 0.50, 0.835, zb - 0.004, 0.075, 0.03, 0.10, L.tail, { rx: Math.PI / 2, r: 0.02, bev: 0.008 }), 45);
    S.add(rbox(sd * 0.50, 0.735, zb - 0.004, 0.075, 0.03, 0.07, L.amber, { rx: Math.PI / 2, r: 0.02, bev: 0.008 }), 45);
  }
  S.plate([0, 0.835, zb - (LOD ? 0.03 : 0.008)], [-1, 0, 0], [0, 1, 0], 0.27, 0.135, 'square');
  if (!LOD) S.add(box(0, 0.835, zb - 0.003, 0.29, 0.155, 0.01, T.black), 30);
  S.add(pipe(bend([[-0.56, 0.44, zB + 0.03], [-0.56, 0.40, zB - 0.05], [0.56, 0.40, zB - 0.05], [0.56, 0.44, zB + 0.03]], 0.03, 2), 0.016, sg(6, 4), T.black), 50);

  S.anchors.seat = [0, 0.635, 0.24];
  S.anchors.gripL = [0.27, 0.99, 0.59]; S.anchors.gripR = [-0.27, 0.99, 0.59];
  S.bodyWidth = 1.31;
}
// --------------------------------------------------------------------- bus
function buildBus(S) {
  const hw0 = 1.25, zA = -5.75, zB = 5.75, rT = 0.50, Ra = 0.585, zFa = 3.35, zRa = -2.55;
  const planF = { c: 0.14, D: 0.35 }, planR = { c: 0.10, D: 0.26 };
  const FL = [[-5.75, 0.52], [-5.45, 0.44], [-4.6, 0.38], [5.1, 0.38], [5.75, 0.44]];
  const yFloor = 0.95, yBand = 1.30, yW0 = 1.47, yW1 = 2.45, yCant = 2.62, fw = LOD ? 0 : 0.032;
  const rows = LOD
    ? [['c0', 'under'], ['in', 'under'], ['well', 'under'], ['lip', 'skirt'], ['k2', 'side'], ['k3', 'band'], ['belt', 'glass'], ['fT', 'cant'], ['c2', 'roof'], ['c4', 'roof'], ['top', null]]
    : [['c0', 'under'], ['in', 'under'], ['well', 'under'], ['lip', 'skirt'], ['k1', 'skirt'], ['k2', 'side'], ['k3', 'band'], ['belt', 'bframe'], ['gB', 'glass'], ['gM', 'glass'],
      ['gT', 'tframe'], ['fT', 'cant'], ['c1', 'roof'], ['c2', 'roof'], ['c3', 'roof'], ['c4', 'roof'], ['c5', 'roof'], ['top', null]];
  const K = rows.length, R = {};
  rows.forEach((r, i) => { R[r[0]] = i; });
  const sect = (z) => {
    const w = hw0 - ell(zB - z, planF) - ell(z - zA, planR), yF = key(FL, z);
    let yA = yF;
    for (const ax of [zFa, zRa]) yA = Math.max(yA, archY(z - ax, Ra, rT));
    const lean = (y) => w - 0.02 * clamp((y - yW0) / 1.0, 0, 1);
    const P = {
      c0: [0, yF], in: [0.60, yF], well: [0.60, yA], lip: [w - 0.03, yA], k1: [w, Math.min(yA + 0.035, yFloor - 0.05)], k2: [w, Math.max(yFloor, yA + 0.05)], k3: [w, yBand],
      belt: [w, yW0], gB: [lean(yW0 + fw), yW0 + fw], gM: [lean(1.96), 1.96], gT: [lean(yW1 - fw), yW1 - fw], fT: [lean(yW1), yW1],
      c1: [w - 0.022, yCant], c2: [w - 0.05, 2.80], c3: [w - 0.12, 2.93], c4: [w - 0.25, 3.02], c5: [w * 0.58, 3.075], top: [0, 3.10],
    };
    return rows.map((r) => P[r[0]]);
  };
  // window bays, rear to front; on the kerb side (+X) bay 3 and the front are doors
  const bays = [];
  for (let i = 0; i < 7; i++) bays.push([-5.42 + i * 1.39, -5.42 + i * 1.39 + 1.30]);
  const drv = [4.36, 5.34], doors = [bays[3], [4.36, 5.32]];
  const winL = bays.filter((_, i) => i !== 3), winR = [...bays, drv];
  const st = stationList(zA, zB);
  st.hard(zA); st.hard(zB);
  const pane = (b, split) => {
    st.hard(b[0]); st.hard(b[1]);
    if (LOD) return;
    st.hard(b[0] + fw); st.hard(b[1] - fw);
    if (split) { const m = (b[0] + b[1]) / 2; st.hard(m - 0.016); st.hard(m + 0.016); }
  };
  for (const b of bays) pane(b, true);
  pane(drv, false); pane(doors[1], true);
  for (const ax of [zFa, zRa]) st.arch(ax, Ra, LOD ? 4 : 12);
  for (const d of LOD ? [0.1, 0.35] : [0.012, 0.04, 0.09, 0.16, 0.25, 0.35]) st.soft(zB - d, 0.01);
  for (const d of LOD ? [0.08, 0.26] : [0.012, 0.04, 0.09, 0.17, 0.26]) st.soft(zA + d, 0.01);
  for (const k of FL) st.soft(k[0], 0.05);
  const zs = st.sorted(false), ns = zs.length, H = zs.map(sect);
  const zMid = zs.map((z, s) => (s < ns - 1 ? (z + zs[s + 1]) / 2 : z));
  const si = (z) => { let b = 0; for (let s = 1; s < ns; s++) if (Math.abs(zs[s] - z) < Math.abs(zs[b] - z)) b = s; return b; };
  const inAny = (z, list, pad = 0) => list.some((r) => z > r[0] + pad && z < r[1] - pad);
  const midOf = (z, list) => !LOD && list.some((r) => Math.abs(z - (r[0] + r[1]) / 2) < 0.016);
  const e = 1e-5;
  const G = shell(S, zs, H, {
    crease: 55,
    tag: (s, i, side) => {
      const zone = rows[i][1], z = zMid[s];
      if (zone === 'under') return T.under;
      if (zone === 'roof') return PAINT;
      if (side > 0 && inAny(z, doors) && zone !== 'cant' && rows[i][0] !== 'lip') {
        // door: rubber edge, split down the middle, glazed leaves
        if (!inAny(z, doors, fw) || midOf(z, doors)) return T.rubber;
        if (zone === 'glass') return GLASS;
        if (zone === 'side') return LOD ? T.silver : GLASS;
        return zone === 'bframe' || zone === 'tframe' ? T.rubber : T.silver;
      }
      if (zone === 'skirt' || zone === 'side' || zone === 'cant') return PAINT;
      if (zone === 'band') return T.cream;
      const wins = side > 0 ? winL : winR;
      if (!inAny(z, wins)) return PAINT;
      if (zone === 'bframe' || zone === 'tframe') return T.rubber;
      if (!inAny(z, wins, fw)) return T.rubber;
      return midOf(z, bays) && inAny(z, bays) ? T.rubber : GLASS;
    },
    push: LOD ? null : (s, i, side) => {
      const z = zs[s];
      if (side > 0) for (const d of doors) if (z >= d[0] + fw - e && z <= d[1] - fw + e && i >= R.k1 + 1 && i <= R.gT) return 0.045;
      if (i >= R.gB && i <= R.gT) for (const b of side > 0 ? winL : winR) if (z >= b[0] + fw - e && z <= b[1] - fw + e) return 0.012;
      return 0;
    },
  });

  // ---- front and rear faces
  const COLS = LOD ? [-1, -0.8, 0, 0.8, 1] : [-1, -0.93, -0.84, -0.6, -0.45, -0.012, 0.012, 0.45, 0.6, 0.84, 0.93, 1];
  const zoneAt = (i) => rows[i][1];
  const frontTag = (i, c, f) => {
    const zone = zoneAt(i), af = Math.abs(f);
    if (zone === 'under') return T.under;
    if (zone === 'glass' || zone === 'bframe' || zone === 'tframe') {
      if (af > 0.93) return PAINT;
      if (LOD) return GLASS;
      return zone !== 'glass' || af > 0.84 || af < 0.012 ? T.gloss : GLASS;
    }
    if (zone === 'cant') return af < 0.84 ? T.board : PAINT;
    if (zone === 'side') return af < 0.45 && !LOD ? { tag: T.grille, recess: 0.05 } : af < 0.93 && af > 0.6 ? T.gloss : PAINT;
    return PAINT;
  };
  const rearTag = (i, c, f) => {
    const zone = zoneAt(i), af = Math.abs(f);
    if (zone === 'under') return T.under;
    if (zone === 'glass' || zone === 'bframe' || zone === 'tframe') {
      if (af > 0.84) return PAINT;
      if (LOD) return GLASS;
      return zone !== 'glass' || af > 0.6 ? T.gloss : GLASS;
    }
    if (zone === 'side') return af < 0.6 && !LOD ? { tag: T.grille, recess: 0.04 } : PAINT;
    if (zone === 'band') return af > 0.84 ? T.gloss : PAINT;
    return PAINT;
  };
  const noseH = G[1][ns - 1], tailH = G[1][0], bF = 0.07, bR = 0.04;
  const front = capGrid(noseH, 1, { cols: COLS, bulge: () => bF, tag: frontTag });
  const rear = capGrid(tailH, -1, { cols: COLS, bulge: () => bR, tag: rearTag });
  S.add([...front, ...rear], 55);
  const zFr = (f) => zB + bF * (1 - f * f), zRr = (f) => zA - bR * (1 - f * f), wN = noseH[R.belt][0], wT = tailH[R.belt][0];

  // ---- wheels: singles in front, twins behind; mud flaps
  const steelF = { steel: { hub: -0.035, hubR: 0.115, dish: 0.07, holes: 8, holeR: 0.026, nuts: 10, nutR: 0.165, nutDeep: 0.072, nutSize: 0.014 }, color: T.steel, rimFrac: 0.57, segs: 24, segsLo: 12 };
  const steelR = { steel: { hub: -0.02, hubR: 0.14, dish: 0.17, holes: 0, nuts: 10, nutR: 0.185, nutDeep: 0.17, nutSize: 0.014 }, color: T.steel, rimFrac: 0.57, segs: 24, segsLo: 12 };
  for (const sd of [1, -1]) {
    carWheel(S, sd * (hw0 - 0.045 - 0.15), zFa, rT, 0.30, sd, steelF);
    carWheel(S, sd * (hw0 - 0.045 - 0.14), zRa, rT, 0.28, sd, steelR);
    S.add(lathe([[0, 0.14], [rT - 0.03, 0.14], [rT, 0.10], [rT, -0.10], [rT - 0.03, -0.14], [0, -0.14]], sd * (hw0 - 0.045 - 0.45), rT, zRa, sd, sg(24, 12), () => T.tyre), 50);
    if (!LOD) for (const ax of [zFa, zRa]) S.add(box(sd * (hw0 - 0.24), 0.36, ax - Ra + 0.01, 0.40, 0.42, 0.01, T.flap), 30);
  }

  // ---- front: bumper, lamps, grille bars, board, wipers, mirrors, plate
  S.add(rbox(0, 0.60, zB + 0.045, 2.40, 0.30, 0.20, T.bumper, { r: 0.07, bev: 0.05 }), 55);
  S.add(rbox(0, 0.64, zA - 0.03, 2.40, 0.26, 0.16, T.bumper, { r: 0.06, bev: 0.05 }), 55);
  const yLamp = (yFloor + yBand) / 2;
  for (const sd of [1, -1]) {
    for (const [fx, tg] of [[0.66, L.head], [0.83, L.head]]) {
      const x = sd * fx * wN, z = zFr(fx);
      S.add(tube([x, yLamp, z - 0.02], [x, yLamp, z + 0.012], 0.092, 0.086, sg(14, 6), C.chrome, { capB: tg }), 50);
    }
    S.add(rbox(sd * 0.955 * wN, yLamp, zFr(0.955) - 0.004, 0.07, 0.03, 0.15, L.amber, { rx: Math.PI / 2, r: 0.02, bev: 0.008 }), 45);
    // tail lamp stack
    const xt = sd * 0.92 * wT, zt = zRr(0.92);
    for (const [k, tg] of [[0, L.tail], [1, L.amber], [2, L.white]]) S.add(tube([xt, 1.40 - k * 0.14 - 0.02, zt + 0.02], [xt, 1.40 - k * 0.14 - 0.02, zt - 0.012], 0.055, 0.05, sg(10, 5), T.black, { capB: tg }), 45);
    if (!LOD) {
      // roof marker lamps
      S.add(box(sd * 0.9, 3.0, zB - 0.02, 0.10, 0.03, 0.04, L.amber), 30);
      S.add(box(sd * 0.9, 3.0, zA + 0.02, 0.10, 0.03, 0.04, L.tail), 30);
      // mirrors hung from the top corners
      const a = [sd * (wN - 0.01), 2.52, zB - 0.12], b = [sd * (hw0 + 0.16), 2.46, zB + 0.16], c = [sd * (hw0 + 0.16), 2.30, zB + 0.18];
      S.add(pipe(bend([a, b, c], 0.05, 2), 0.014, 5, T.black), 50);
      S.add(rbox(sd * (hw0 + 0.16), 2.10, zB + 0.18, 0.20, 0.38, 0.05, T.black, { r: 0.02, bev: 0.012 }), 50);
      S.add(quad([sd * (hw0 + 0.16) - 0.085, 1.93, zB + 0.154], [sd * (hw0 + 0.16) + 0.085, 1.93, zB + 0.154], [sd * (hw0 + 0.16) + 0.085, 2.27, zB + 0.154], [sd * (hw0 + 0.16) - 0.085, 2.27, zB + 0.154], C.mirror, [0, 0, -1]), 30);
      // wipers
      const pv = [sd * 0.38, yW0 - 0.02, zFr(0.3) + 0.02], tip = [sd * 0.38 - 0.55, yW0 + 0.42, zFr(0.1) + 0.012];
      S.add(pipe([pv, tip], 0.008, 4, T.black), 30);
      S.add(pipe([[tip[0] + 0.02, tip[1] - 0.30, tip[2]], [tip[0] - 0.02, tip[1] + 0.30, tip[2]]], 0.01, 4, T.black), 30);
    }
  }
  if (!LOD) {
    for (const t of [0.25, 0.5, 0.75]) { const y = lerp(yFloor, yBand, t), line = []; for (let k = 0; k <= 4; k++) { const f = -0.45 + 0.225 * k; line.push([f * wN, y, zFr(f) - 0.014]); } S.add(pipe(line, 0.012, 4, T.bumper, { caps: false }), 30); }
    // destination board: lit blocks standing for the route text
    for (const [x, w] of [[-0.62, 0.22], [-0.2, 0.5], [0.32, 0.4], [0.68, 0.2]]) S.add(quad([x * wN - w / 2, yW1 + 0.045, zFr(x) + 0.004], [x * wN + w / 2, yW1 + 0.045, zFr(x) + 0.004], [x * wN + w / 2, yCant - 0.045, zFr(x) + 0.004], [x * wN - w / 2, yCant - 0.045, zFr(x) + 0.004], L.amber, [0, 0, 1]), 30);
    // rear engine grille bars, exhaust
    for (const t of [0.2, 0.4, 0.6, 0.8]) { const y = lerp(yFloor, yBand, t); S.add(pipe([[-0.6 * wT, y, zRr(0.6) + 0.012], [0, y, zRr(0) + 0.012], [0.6 * wT, y, zRr(0.6) + 0.012]], 0.01, 4, T.bumper, { caps: false }), 30); }
    S.add(tube([0.85, 0.42, zA + 0.5], [0.87, 0.40, zA - 0.08], 0.04, 0.045, 10, T.steelDark, { capB: T.under }), 45);
    // roof hatches, side indicator repeaters, fuel flap lines
    for (const z of [-2.6, 2.0]) S.add(rbox(0, 3.105, z, 0.85, 0.07, 0.85, T.hatch, { r: 0.08, bev: 0.03 }), 50);
    for (const sd of [1, -1]) for (const z of [4.3, -4.6]) S.add(box(sd * (hw0 + 0.002), 1.12, z, 0.016, 0.05, 0.10, L.amber), 30);
  } else for (const z of [-2.6, 2.0]) S.add(box(0, 3.11, z, 0.85, 0.07, 0.85, T.hatch), 30);
  S.plate([0, 0.62, zB + 0.146 + (LOD ? 0.025 : 0.004)], [1, 0, 0], [0, 1, 0], 0.50, 0.125);
  S.plate([0, 1.13, zRr(0) - 0.04 - (LOD ? 0.03 : 0.012)], [-1, 0, 0], [0, 1, 0], 0.50, 0.125);
  if (!LOD) S.add(box(0, 1.13, zRr(0) - 0.035, 0.56, 0.16, 0.03, T.black), 30);

  // ---- inside: lining with window openings, end walls, floor, seats, rails, driver's place
  const lz = [zA, zB];
  for (const b of [...bays, drv, doors[1]]) lz.push(b[0] + fw, b[1] - fw);
  for (const ax of [zFa, zRa]) for (const d of [-1.03, -0.6, 0, 0.6, 1.03]) lz.push(ax + d * Ra);
  const ss = [...new Set(lz.map(si))].sort((a, b) => a - b);
  const rr = (LOD ? ['c0', 'in', 'well', 'lip', 'k2', 'belt', 'fT', 'c2', 'c4', 'top'] : ['c0', 'in', 'well', 'k1', 'k2', 'belt', 'gB', 'gT', 'fT', 'c2', 'c4', 'top']).map((n) => R[n]);
  const glA = LOD ? R.belt : R.gB, glB = LOD ? R.fT : R.gT;
  liner(S, G, ss, rr, (sA, sB, iA, iB, side) => {
    const z = (zs[sA] + zs[sB]) / 2;
    if (iA >= glA && iB <= glB && inAny(z, side > 0 ? [...winL, ...doors] : winR, fw)) return null;
    return iB <= R.k2 ? I.floor : iA >= R.fT ? I.roof : I.card;
  });
  const inner = (H3, zSign, tagFn) => capGrid(H3, zSign, { cols: COLS, bulge: () => (zSign > 0 ? bF : bR), inward: true, tag: (i, c, f) => { const t = tagFn(i, c, f); return t === GLASS ? null : I.card; } });
  S.add([...inner(noseH, 1, frontTag), ...inner(tailH, -1, rearTag)], 30);
  S.add(box(0, yFloor - 0.04, 0, 2.42, 0.08, 11.3, I.floor, { faces: (f) => (f === 3 ? I.floor : null) }), 30);
  const skip = (z, sd) => sd > 0 && doors.some((d) => z > d[0] - 0.45 && z < d[1] + 0.2);
  for (let z = -5.1; z < 3.9; z += 0.80) {
    for (const sd of [1, -1]) {
      if (skip(z, sd)) continue;
      S.add(box(sd * 0.74, yFloor + 0.42, z + 0.2, 0.88, 0.09, 0.40, I.seatBlue), 30);
      S.add(rbox(sd * 0.74, yFloor + 0.76, z, 0.88, 0.60, 0.07, I.seatBlue, { rx: -0.1, r: 0.025, bev: 0.03 }), 50);
      if (!LOD) S.add(pipe([[sd * 0.32, yFloor + 1.07, z - 0.04], [sd * 1.14, yFloor + 1.07, z - 0.04]], 0.012, 4, I.pole, { caps: false }), 30);
    }
  }
  if (!LOD) {
    for (const sd of [1, -1]) {
      S.add(pipe([[sd * 0.30, 2.72, -5.3], [sd * 0.30, 2.72, 4.2]], 0.016, 5, I.pole, { caps: false }), 40);
      for (const z of [-3.9, -0.7, 0.9, 3.3]) S.add(pipe([[sd * 0.30, yFloor, z], [sd * 0.30, 2.72, z]], 0.016, 5, I.pole, { caps: false }), 40);
    }
    // steps inside the doors
    for (const d of doors) { const zc = (d[0] + d[1]) / 2, len = d[1] - d[0] - 0.1; S.add(box(0.95, 0.52, zc, 0.5, 0.26, len, I.dark), 30); S.add(box(0.80, 0.76, zc, 0.36, 0.22, len, I.dark), 30); }
    // driver: seat, wheel, dashboard
    S.add(rbox(-0.72, yFloor + 0.45, 4.55, 0.50, 0.12, 0.46, I.seat, { r: 0.05, bev: 0.035 }), 55);
    S.add(rbox(-0.72, yFloor + 0.85, 4.30, 0.50, 0.70, 0.10, I.seat, { rx: -0.12, r: 0.045, bev: 0.04 }), 55);
    const c = [-0.72, yFloor + 0.78, 5.05], n = norm([0, 1, -0.55]), uu = [1, 0, 0], vv = cross(n, uu);
    S.add(pipe(circle(c, uu, vv, 0.24, 18), 0.018, 6, I.wheel, { closed: true }), 60);
    S.add(tube(c, [c[0], c[1] - 0.4, c[2] + 0.25], 0.035, 0.04, 6, I.dark), 40);
    for (const a of [0.5, 2.6, 4.7]) S.add(pipe([c, circle(c, uu, vv, 0.235, 1, a, a + 0.01)[0]], 0.014, 4, I.wheel, { caps: false }), 30);
  }
  S.add(rbox(0, yFloor + 0.30, 5.42, 2.30, 0.50, 0.40, I.dash, { r: 0.1, bev: 0.06 }), 50);
  S.anchors.seat = [-0.72, yFloor + 0.52, 4.55];
  S.bodyWidth = 2.5;
}
// ----------------------------------------------------------------- scooter
// mirror head on a stalk: black shell, bright face looking back
function stalkMirror(S, sd, base, head, w, h) {
  S.add(pipe(bend([base, [lerp(base[0], head[0], 0.55), lerp(base[1], head[1], 0.75), base[2]], [head[0], head[1] - h * 0.55, head[2]]], 0.03, 2), 0.006, sg(5, 3), T.black), 45);
  S.add(rbox(head[0], head[1], head[2], w, h, 0.022, T.black, { r: Math.min(w, h) * 0.3, bev: 0.007 }), 50);
  if (!LOD) S.add(quad([head[0] - w * 0.42, head[1] - h * 0.4, head[2] - 0.0125], [head[0] + w * 0.42, head[1] - h * 0.4, head[2] - 0.0125], [head[0] + w * 0.42, head[1] + h * 0.4, head[2] - 0.0125], [head[0] - w * 0.42, head[1] + h * 0.4, head[2] - 0.0125], C.mirror, [0, 0, -1]), 30);
}

function buildScooter(S) {
  const r = 0.215, zF = 0.62, zR = -0.62;
  bikeWheel(S, zF, r, 0.095, { spokes: 5, color: C.alloyDark, tyre: 0.078, hubR: 0.045, hubW: 0.04, disc: -1, discR: 0.085 });
  bikeWheel(S, zR, r, 0.10, { spokes: 5, color: C.alloyDark, tyre: 0.08, hubR: 0.06, hubW: 0.045 });

  // front mudguard and fork
  S.add(arcStrip(r, zF, r + 0.02, 0.018, [0.058, 0.07], 22, 168, sg(14, 5), PAINT, 0, { lip: 0.035 }), 55);
  for (const sd of [1, -1]) S.add(tube([sd * 0.072, r, zF], [sd * 0.072, 0.52, zF - 0.108], 0.019, 0.021, sg(8, 4), T.metal, { caps: false }), 50);

  // apron (leg shield): crescent sections stacked up the steering column, painted in front, plain plastic behind
  const AP = [[0.215, 0.285, 0.185, 0.07, 0], [0.30, 0.29, 0.205, 0.09, 0], [0.42, 0.295, 0.215, 0.16, -0.01], [0.54, 0.29, 0.215, 0.235, -0.015],
    [0.68, 0.275, 0.20, 0.23, -0.02], [0.80, 0.255, 0.165, 0.20, -0.015], [0.90, 0.235, 0.12, 0.16, -0.005], [0.945, 0.23, 0.085, 0.125, 0]];
  const apK = (j) => AP.map((a) => [a[0], a[j]]);
  const na = sg(9, 4), apY = [];
  for (let i = 0; i < AP.length - 1; i++) for (let j = 0; j < (LOD ? 1 : 2); j++) apY.push(lerp(AP[i][0], AP[i + 1][0], j / (LOD ? 1 : 2)));
  apY.push(AP[AP.length - 1][0]);
  const apFront = (y, x = 0) => { const w = skey(apK(2), y), c = Math.sqrt(Math.max(0, 1 - sq(x / w))); return skey(apK(1), y) + skey(apK(3), y) * Math.pow(c, 0.9); };
  const apRings = apY.map((y) => {
    const zb = skey(apK(1), y), w = skey(apK(2), y), dF = skey(apK(3), y), dB = skey(apK(4), y), ring = [];
    for (let k = 0; k <= na; k++) { const th = (-90 + (180 * k) / na) * RAD; ring.push([w * Math.sin(th), y, zb + dF * Math.pow(Math.cos(th), 0.9)]); }
    for (let k = na - 1; k >= 1; k--) { const th = (-90 + (180 * k) / na) * RAD; ring.push([w * Math.sin(th), y, zb + dB * Math.cos(th)]); }
    return ring;
  });
  S.add(loft(apRings, { tag: (s, i) => (i < na ? PAINT : T.bumper), capA: T.under, capB: PAINT }), 50);
  // on the apron: indicators, centre garnish, front plate
  for (const sd of [1, -1]) S.add(rbox(sd * 0.135, 0.705, apFront(0.705, 0.135) + 0.004, 0.07, 0.035, 0.036, L.amber, { rx: 1.2, r: 0.014, bev: 0.01 }), 50);
  if (!LOD) S.add(rbox(0, 0.60, apFront(0.60) + 0.002, 0.075, 0.016, 0.17, T.gloss, { rx: 1.43, r: 0.03, bev: 0.006 }), 45);
  { const y = 0.79, up = norm([0, 1, -0.42]); S.plate([0, y, apFront(y) + (LOD ? 0.02 : 0.006)], [1, 0, 0], up, 0.17, 0.0425); }

  // handlebar cowl with the headlamp, instruments, grips, levers, mirrors
  const hy = 0.985, hz = 0.345;
  const Hc = [[-0.17, 0.028, 0.026], [-0.125, 0.075, 0.05], [-0.06, 0.112, 0.07], [0, 0.12, 0.076], [0.06, 0.112, 0.07], [0.125, 0.075, 0.05], [0.17, 0.028, 0.026]];
  S.add(loft(Hc.map((h) => ringZY(h[0], hz, hy, h[1], h[2], sg(14, 8), 2.4)), { def: PAINT, capA: PAINT, capB: PAINT }), 55);
  S.add(rbox(0, hy - 0.004, hz + 0.108, 0.15, 0.03, 0.082, L.head, { rx: 1.45, r: 0.03, bev: 0.012 }), 50);
  if (!LOD) {
    S.add(rbox(0, hy - 0.004, hz + 0.104, 0.172, 0.022, 0.102, C.chrome, { rx: 1.45, r: 0.036, bev: 0.008 }), 50);
    S.add(rbox(0, hy + 0.066, hz - 0.03, 0.16, 0.02, 0.09, T.gloss, { rx: 0.35, r: 0.03, bev: 0.008 }), 45);
  }
  for (const sd of [1, -1]) {
    S.add(tube([sd * 0.165, hy, hz], [sd * 0.30, hy, hz - 0.012], 0.017, 0.018, sg(8, 4), T.black), 50);
    stalkMirror(S, sd, [sd * 0.125, hy + 0.05, hz], [sd * 0.275, hy + 0.20, hz - 0.03], 0.115, 0.075);
    if (!LOD) S.add(pipe([[sd * 0.17, hy + 0.004, hz + 0.03], [sd * 0.29, hy - 0.004, hz + 0.036]], 0.005, 4, C.steel), 30);
  }

  // floorboard with a mat, belly pan
  S.add(rbox(0, 0.287, 0.10, 0.40, 0.07, 0.50, PAINT, { r: 0.06, bev: 0.025 }), 50);
  S.add(box(0, 0.3245, 0.10, 0.31, 0.008, 0.40, T.mat), 30);
  S.add(box(0, 0.215, 0.02, 0.26, 0.09, 0.66, T.under), 30);

  // rear body under the seat
  const B = [[-0.93, 0.60, 0.69, 0.06], [-0.86, 0.53, 0.715, 0.13], [-0.70, 0.44, 0.73, 0.205], [-0.50, 0.36, 0.73, 0.235], [-0.32, 0.30, 0.72, 0.235],
    [-0.18, 0.27, 0.70, 0.215], [-0.10, 0.255, 0.56, 0.20], [-0.04, 0.25, 0.36, 0.19]];
  S.add(blobZ(B, sg(16, 8), 2.8, PAINT, { sub: 2, domeA: 0.03 }), 55);
  // seat
  const Se = [[-0.86, 0.72, 0.775, 0.10], [-0.78, 0.71, 0.80, 0.15], [-0.55, 0.705, 0.795, 0.165], [-0.34, 0.70, 0.775, 0.16], [-0.20, 0.69, 0.755, 0.14], [-0.12, 0.68, 0.73, 0.09]];
  S.add(blobZ(Se, sg(12, 6), 3, T.seat, { sub: 2, domeA: 0.03, domeB: 0.03 }), 55);
  // grab rail
  S.add(pipe(bend([[0.175, 0.70, -0.52], [0.195, 0.745, -0.80], [0.12, 0.78, -0.965], [-0.12, 0.78, -0.965], [-0.195, 0.745, -0.80], [-0.175, 0.70, -0.52]], 0.05, 2), 0.011, sg(6, 4), C.alloy), 50);

  // tail: lamp, indicators, hugger, plate
  S.add(rbox(0, 0.655, -0.935, 0.14, 0.03, 0.07, L.tail, { rx: Math.PI / 2, r: 0.025, bev: 0.01 }), 50);
  for (const sd of [1, -1]) S.add(rbox(sd * 0.105, 0.655, -0.915, 0.055, 0.03, 0.05, L.amber, { rx: Math.PI / 2, r: 0.018, bev: 0.01 }), 50);
  S.add(arcStrip(r, zR, r + 0.022, 0.012, 0.055, 128, 196, sg(6, 3), T.black), 50);
  { const up = norm([0, 1, 0.2]); S.plate([0, 0.50, -0.918 - (LOD ? 0.02 : 0.007)], [-1, 0, 0], up, 0.20, 0.10, 'square'); }
  S.add(box(0, 0.515, -0.905, 0.22, 0.14, 0.014, T.black, { rx: -0.2 }), 30);

  // engine and belt case on the left, air box, silencer with a shield on the right, shock
  const E = [[-0.74, 0.17, 0.27, 0.028], [-0.62, 0.125, 0.31, 0.05], [-0.42, 0.14, 0.335, 0.055], [-0.25, 0.17, 0.33, 0.045], [-0.15, 0.20, 0.30, 0.03]];
  S.add(blobZ(E, sg(10, 6), 3, T.engine, { sub: 2, cx: 0.125, domeA: 0.02, domeB: 0.02 }), 50);
  S.add(rbox(0.135, 0.385, -0.44, 0.07, 0.10, 0.27, T.black, { r: 0.025, bev: 0.02 }), 50);
  S.add(pipe([[-0.15, 0.27, -0.26], [-0.158, 0.272, -0.33], [-0.17, 0.31, -0.80], [-0.17, 0.312, -0.83]], [0.02, 0.047, 0.052, 0.036], sg(10, 5), T.steelDark, { capB: T.under }), 50);
  if (!LOD) {
    S.add(rbox(-0.218, 0.30, -0.57, 0.014, 0.075, 0.34, C.steel, { rx: 0.08, r: 0.006, bev: 0.006 }), 45);
    S.add(pipe([[0.15, 0.26, -0.62], [0.16, 0.56, -0.55]], 0.02, 8, C.steel), 50);
    // stands, folded
    S.add(pipe([[0.12, 0.21, 0.0], [0.17, 0.15, -0.26]], 0.008, 4, T.black), 30);
    S.add(pipe([[-0.13, 0.13, -0.24], [-0.11, 0.19, -0.11], [0.11, 0.19, -0.11], [0.13, 0.13, -0.24]], 0.009, 4, T.black), 30);
  }
  S.anchors.seat = [0, 0.775, -0.30];
  S.anchors.gripL = [0.27, hy, hz - 0.01]; S.anchors.gripR = [-0.27, hy, hz - 0.01];
  S.bodyWidth = 0.66;
}

// --------------------------------------------------------------- motorbike
function buildMotorbike(S) {
  const r = 0.30, zF = 0.68, zR = -0.62;
  bikeWheel(S, zF, r, 0.08, { spokes: 5, color: C.alloyDark, tyre: 0.068, hubR: 0.048, hubW: 0.04, disc: -1, discR: 0.115 });
  bikeWheel(S, zR, r, 0.09, { spokes: 5, color: C.alloyDark, tyre: 0.072, hubR: 0.068, hubW: 0.05 });

  // front mudguard, fork, yokes, steering head
  S.add(arcStrip(r, zF, r + 0.022, 0.014, [0.046, 0.055], 38, 162, sg(12, 5), PAINT, 0, { lip: 0.012 }), 55);
  const fk = (t) => [zF + (0.415 - zF) * t, r + (0.93 - r) * t]; // [z, y] along the fork
  for (const sd of [1, -1]) {
    const P = (t) => { const [z, y] = fk(t); return [sd * 0.085, y, z]; };
    S.add(tube(P(0), P(0.46), 0.023, 0.023, sg(8, 4), C.alloy), 50);
    S.add(tube(P(0.44), P(1), 0.016, 0.016, sg(8, 4), C.chrome, { caps: false }), 50);
  }
  for (const t of [0.78, 1]) { const [z, y] = fk(t); S.add(rbox(0, y, z, 0.22, 0.03, 0.06, T.black, { rx: -0.4, r: 0.02, bev: 0.008 }), 45); }
  { const [z0, y0] = fk(0.76), [z1, y1] = fk(1.02); S.add(tube([0, y0, z0 - 0.03], [0, y1, z1 - 0.03], 0.026, 0.026, sg(8, 4), T.black), 50); }

  // headlamp cowl with lens and bezel, small visor, instruments, indicators, front plate
  const Hc = [[0.47, 0.80, 0.975, 0.095], [0.53, 0.775, 1.0, 0.115], [0.60, 0.785, 0.99, 0.108], [0.64, 0.81, 0.96, 0.088]];
  S.add(blobZ(Hc, sg(12, 6), 3.2, PAINT, { sub: 2, domeA: 0.02 }), 55);
  S.add(rbox(0, 0.885, 0.644, 0.145, 0.02, 0.115, L.head, { rx: Math.PI / 2, r: 0.035, bev: 0.008 }), 50);
  if (!LOD) {
    S.add(rbox(0, 0.885, 0.640, 0.165, 0.016, 0.135, C.chrome, { rx: Math.PI / 2, r: 0.042, bev: 0.006 }), 50);
    S.add(box(0, 1.035, 0.545, 0.19, 0.10, 0.006, GLASS, { rx: -0.75 }), 30);
    S.add(rbox(0, 1.0, 0.455, 0.19, 0.045, 0.07, T.gloss, { rx: 0.4, r: 0.02, bev: 0.01 }), 45);
  }
  for (const sd of [1, -1]) {
    S.add(tube([sd * 0.09, 0.855, 0.51], [sd * 0.165, 0.855, 0.51], 0.008, 0.008, 4, T.black, { caps: false }), 30);
    S.add(rbox(sd * 0.19, 0.855, 0.51, 0.055, 0.04, 0.05, L.amber, { r: 0.015, bev: 0.012 }), 50);
    S.add(tube([sd * 0.08, 0.715, -0.90], [sd * 0.15, 0.715, -0.90], 0.008, 0.008, 4, T.black, { caps: false }), 30);
    S.add(rbox(sd * 0.175, 0.715, -0.90, 0.055, 0.04, 0.05, L.amber, { r: 0.015, bev: 0.012 }), 50);
  }
  { const up = norm([0, 1, -0.3]); S.plate([0, 0.725, 0.62 + (LOD ? 0.02 : 0.006)], [1, 0, 0], up, 0.18, 0.045); S.add(box(0, 0.725, 0.613, 0.19, 0.055, 0.008, T.black, { rx: 0.29 }), 30); }

  // handlebar, grips, levers, mirrors
  const hb = [[-0.34, 1.0, 0.40], [-0.20, 1.0, 0.435], [-0.08, 0.955, 0.44], [0.08, 0.955, 0.44], [0.20, 1.0, 0.435], [0.34, 1.0, 0.40]];
  S.add(pipe(bend(hb, 0.035, 2), 0.012, sg(6, 4), T.black), 50);
  for (const sd of [1, -1]) {
    S.add(tube([sd * 0.235, 1.0, 0.427], [sd * 0.345, 1.0, 0.399], 0.018, 0.018, sg(8, 4), T.black), 50);
    stalkMirror(S, sd, [sd * 0.19, 1.0, 0.435], [sd * 0.30, 1.175, 0.40], 0.115, 0.075);
    if (!LOD) S.add(pipe([[sd * 0.22, 1.0, 0.455], [sd * 0.335, 0.995, 0.45]], 0.005, 4, C.steel), 30);
  }

  // tank with a filler cap, seat, side panels, tail cowl
  const Tk = [[-0.16, 0.70, 0.83, 0.085], [-0.10, 0.67, 0.86, 0.125], [0.0, 0.655, 0.895, 0.15], [0.15, 0.66, 0.905, 0.15], [0.28, 0.69, 0.885, 0.115], [0.34, 0.74, 0.84, 0.06]];
  S.add(blobZ(Tk, sg(14, 8), 2.5, PAINT, { sub: 2, domeA: 0.03, domeB: 0.03 }), 55);
  if (!LOD) S.add(tube([0, 0.895, 0.17], [0, 0.915, 0.17], 0.036, 0.032, 12, C.chrome), 50);
  const Se = [[-0.84, 0.77, 0.83, 0.09], [-0.74, 0.745, 0.84, 0.125], [-0.50, 0.73, 0.82, 0.135], [-0.26, 0.72, 0.805, 0.13], [-0.14, 0.72, 0.80, 0.105], [-0.08, 0.73, 0.79, 0.07]];
  S.add(blobZ(Se, sg(12, 6), 3.2, T.seat, { sub: 2, domeA: 0.03, domeB: 0.02 }), 55);
  const Tl = [[-0.98, 0.735, 0.775, 0.05], [-0.90, 0.70, 0.78, 0.10], [-0.70, 0.66, 0.775, 0.125], [-0.50, 0.63, 0.76, 0.125], [-0.42, 0.62, 0.74, 0.11]];
  S.add(blobZ(Tl, sg(12, 6), 3, PAINT, { sub: 2, domeA: 0.02 }), 55);
  const Sp = [[-0.46, 0.56, 0.70, 0.018], [-0.38, 0.50, 0.73, 0.03], [-0.22, 0.47, 0.73, 0.035], [-0.12, 0.50, 0.70, 0.02]];
  for (const sd of [1, -1]) S.add(blobZ(Sp, sg(10, 6), 3, PAINT, { sub: 2, cx: sd * 0.115, domeA: 0.015, domeB: 0.015 }), 55);
  // tail lamp, rear mudguard, plate, grab rail
  S.add(rbox(0, 0.757, -0.99, 0.10, 0.03, 0.055, L.tail, { rx: Math.PI / 2, r: 0.02, bev: 0.01 }), 50);
  S.add(arcStrip(r, zR, r + 0.028, 0.012, 0.058, 92, 178, sg(10, 4), T.black), 50);
  { const up = norm([0, 1, 0.22]); S.plate([0, 0.52, -0.992 - (LOD ? 0.02 : 0.007)], [-1, 0, 0], up, 0.20, 0.10, 'square'); }
  S.add(box(0, 0.54, -0.978, 0.22, 0.16, 0.014, T.black, { rx: -0.22 }), 30);
  S.add(pipe(bend([[0.14, 0.735, -0.50], [0.165, 0.80, -0.80], [0.10, 0.825, -0.985], [-0.10, 0.825, -0.985], [-0.165, 0.80, -0.80], [-0.14, 0.735, -0.50]], 0.05, 2), 0.011, sg(6, 4), T.black), 50);

  // engine: crankcase with side covers, gearbox, finned cylinder leaning forward
  S.add(tube([-0.125, 0.36, 0.02], [0.125, 0.36, 0.02], 0.115, 0.115, sg(14, 7), T.engine), 50);
  S.add(rbox(0, 0.375, -0.13, 0.22, 0.19, 0.24, T.engine, { r: 0.05, bev: 0.03 }), 50);
  const cyl = (t) => [0, 0.44 + 0.19 * t, 0.085 + 0.075 * t];
  { const c = cyl(0.5); S.add(box(c[0], c[1], c[2], 0.105, 0.2, 0.105, T.metal, { rx: 0.375 }), 30); }
  if (!LOD) {
    for (const sd of [1, -1]) S.add(tube([sd * 0.125, 0.36, 0.02], [sd * 0.14, 0.36, 0.02], 0.085, 0.07, 12, C.steel), 50);
    for (let k = 0; k < 6; k++) { const c = cyl(0.08 + k * 0.15); S.add(rbox(c[0], c[1], c[2], 0.155, 0.011, 0.155, T.engine, { rx: 0.375, r: 0.02, bev: 0.004 }), 40); }
    { const c = cyl(1.02); S.add(rbox(c[0], c[1], c[2], 0.13, 0.05, 0.13, T.engine, { rx: 0.375, r: 0.03, bev: 0.015 }), 45); }
  }
  // exhaust: header pipe, silencer with a heat shield
  S.add(pipe(bend([[0, 0.53, 0.20], [-0.04, 0.42, 0.275], [-0.13, 0.29, 0.20], [-0.155, 0.265, -0.10], [-0.16, 0.30, -0.24]], 0.07, LOD ? 1 : 3), 0.019, sg(8, 4), C.pipe, { caps: false }), 55);
  S.add(pipe([[-0.16, 0.30, -0.23], [-0.165, 0.305, -0.33], [-0.188, 0.372, -0.86], [-0.19, 0.376, -0.90]], [0.022, 0.05, 0.056, 0.04], sg(12, 6), C.chrome, { capB: T.under }), 50);
  // frame, swing arm, shocks, chain case, pegs
  S.add(pipe([[0, 0.86, 0.365], [0, 0.50, 0.225], [0, 0.29, 0.13]], 0.02, sg(6, 4), T.black, { caps: false }), 50);
  for (const sd of [1, -1]) {
    S.add(pipe([[sd * 0.09, 0.36, -0.17], [sd * 0.108, r, zR]], 0.018, 4, T.black), 30);
    S.add(pipe([[sd * 0.128, 0.33, -0.575], [sd * 0.128, 0.69, -0.405]], 0.022, sg(8, 4), C.chrome), 50);
    S.add(pipe([[sd * 0.10, 0.62, -0.18], [sd * 0.125, 0.71, -0.76]], 0.012, 4, T.black, { caps: false }), 30);
    S.add(tube([sd * 0.12, 0.30, -0.14], [sd * 0.225, 0.30, -0.14], 0.014, 0.014, sg(6, 4), T.black), 40);
  }
  S.add(rbox(0.118, 0.345, -0.37, 0.022, 0.105, 0.52, T.black, { rx: -0.12, r: 0.01, bev: 0.02 }), 50);
  if (!LOD) {
    S.add(rbox(-0.236, 0.345, -0.56, 0.012, 0.062, 0.36, T.black, { rx: 0.125, r: 0.005, bev: 0.005 }), 45);
    // sari guard over the left of the rear wheel, crash guard round the engine, pillion pegs, side stand
    const sgd = [[0.178, 0.36, -0.40], [0.178, 0.63, -0.44], [0.178, 0.63, -0.83], [0.178, 0.36, -0.85]];
    S.add(pipe(sgd, 0.006, 4, C.steel, { closed: true }), 30);
    for (const z of [-0.54, -0.64, -0.74]) S.add(pipe([[0.178, 0.36, z], [0.178, 0.63, z]], 0.005, 4, C.steel, { caps: false }), 30);
    for (const sd of [1, -1]) {
      S.add(pipe(bend([[0, 0.60, 0.265], [sd * 0.24, 0.53, 0.305], [sd * 0.25, 0.36, 0.265], [sd * 0.10, 0.30, 0.15]], 0.05, 2), 0.012, 6, C.chrome), 50);
      S.add(tube([sd * 0.13, 0.41, -0.42], [sd * 0.205, 0.41, -0.42], 0.012, 0.012, 5, T.black), 40);
    }
    S.add(pipe([[0.11, 0.27, -0.08], [0.17, 0.20, -0.36]], 0.009, 4, T.black), 30);
  }
  S.anchors.seat = [0, 0.805, -0.22];
  S.anchors.gripL = [0.30, 1.0, 0.41]; S.anchors.gripR = [-0.30, 1.0, 0.41];
  S.bodyWidth = 0.70;
}
// ----------------------------------------------------------------- cruiser
// The player's motorbike: a black 1940s American V-twin, drawn here by hand from photographs of the type.
// Rigid frame, springer fork, balloon tyres on wire wheels, deep valanced mudguards, a two-piece teardrop
// tank and a sprung solo saddle. No maker's name anywhere.
// Everything that turns with the handlebars (fork legs, springs, bars, lamps, front mudguard) goes to
// forkSoup: a soup of its own while buildPlayerVehicle runs (SPLIT.fork), the one soup otherwise.
const forkSoup = (S, pivot, axis) => { if (!SPLIT) return S; SPLIT.fork = { S: new Soup(), pivot, axis }; return SPLIT.fork.S; };
const CR = {
  alu: trim(0.50, 0.50, 0.51), fin: trim(0.022, 0.022, 0.024), frame: trim(0.007, 0.007, 0.008), leather: trim(0.020, 0.018, 0.017),
  red: trim(0.42, 0.012, 0.010), dial: trim(0.62, 0.58, 0.46), chain: trim(0.16, 0.16, 0.17), spring: metal(0.50),
};
// solid of revolution about any axis through c: profile [[radius, distance along the axis], ...]
function turned(c, ax, profile, n, tagFn, capA = null, capB = null) {
  const up = Math.abs(ax[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], u = norm(cross(up, ax)), v = cross(ax, u);
  const rings = profile.map(([R, d]) => circle(add3(c, mul(ax, d)), u, v, Math.max(R, 1e-4), n));
  return loft(rings, { tag: (s) => tagFn(s), capA, capB });
}
function ball(c, R, n, tag) {
  const m = Math.max(3, n >> 1), P = [];
  for (let k = 0; k <= m; k++) { const a = -Math.PI / 2 + (Math.PI * k) / m; P.push([R * Math.cos(a), R * Math.sin(a)]); }
  return lathe(P, c[0], c[1], c[2], 1, n, () => tag);
}
// coil spring from a to b: coil radius R, wire radius rw
function coil(a, b, R, rw, turns, tag) {
  if (LOD) return tube(a, b, R, R, 5, tag);
  const d = norm(sub(b, a)), up = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], u = norm(cross(up, d)), v = cross(d, u), n = Math.round(turns * 8), pts = [];
  for (let k = 0; k <= n; k++) {
    const t = k / n, an = 2 * Math.PI * turns * t, c = Math.cos(an) * R, s = Math.sin(an) * R, p = lerp3(a, b, t);
    pts.push([p[0] + u[0] * c + v[0] * s, p[1] + u[1] * c + v[1] * s, p[2] + u[2] * c + v[2] * s]);
  }
  return pipe(pts, rw, 5, tag);
}
// outline round two circles [z, y, radius] and their outer tangents, in the ZY plane at x
function capsule(x, c0, c1, n, grow = 0) {
  const ang = Math.atan2(c1[1] - c0[1], c1[0] - c0[0]), len = Math.hypot(c1[1] - c0[1], c1[0] - c0[0]), ph = Math.acos(clamp((c0[2] - c1[2]) / len, -1, 1)), out = [];
  for (let k = 0; k <= n; k++) { const a = ang + ph + ((2 * Math.PI - 2 * ph) * k) / n, q = c0[2] + grow; out.push([x, c0[1] + q * Math.sin(a), c0[0] + q * Math.cos(a)]); }
  for (let k = 0; k <= n; k++) { const a = ang - ph + (2 * ph * k) / n, q = c1[2] + grow; out.push([x, c1[1] + q * Math.sin(a), c1[0] + q * Math.cos(a)]); }
  return out;
}
// Valanced mudguard round a wheel centred at (cy, cz): f(a) -> [radius of the crown, half width, depth of the side skirts]
// at a degrees (0 straight ahead, 90 on top, 180 behind). A thin shell, painted outside, with a bright trim line under the shoulder.
function valance(cy, cz, a0, a1, nSeg, f, tagOut, tagIn, trimTag) {
  const rings = [], th = 0.005, lines = [[], []];
  for (let k = 0; k <= nSeg; k++) {
    const a = lerp(a0, a1, k / nSeg), s = Math.sin(a * RAD), c = Math.cos(a * RAD);
    let [q, w, d] = f(a);
    d = Math.max(d, 0.052);
    const O = [[-w, q - d], [-w, q - 0.045], [-w + 0.004, q - 0.026], [-w + 0.014, q - 0.011], [-w + 0.034, q - 0.003], [0, q], [w - 0.034, q - 0.003], [w - 0.014, q - 0.011], [w - 0.004, q - 0.026], [w, q - 0.045], [w, q - d]];
    const In = O.slice().reverse().map(([x, qq], i) => [x * (1 - th / w), i === 0 || i === 10 ? qq : qq - th]);
    rings.push([...O, ...In].map(([x, qq]) => [x, cy + qq * s, cz + qq * c]));
    for (const sd of [0, 1]) lines[sd].push([(sd ? 1 : -1) * (w + 0.0012), cy + (q - 0.062) * s, cz + (q - 0.062) * c]);
  }
  const out = loft(rings, { tag: (s, i) => (i <= 10 || i === 21 ? tagOut : tagIn), capA: tagOut, capB: tagOut, stripCaps: true });
  if (trimTag && !LOD) for (const ln of lines) out.push(...pipe(ln, 0.0035, 4, trimTag));
  return out;
}
// Wire wheel on the centre line: balloon tyre with block tread, bright rim, forty laced spokes, hub with a brake drum on the left.
function wireWheel(S, z, r, w, st = {}) {
  const W = wheelSoup(S, 0, r, z), o2 = w / 2, rimR = st.rimR || 0.215;
  S.wheels.push({ x: 0, y: r, z, radius: r, width: w });
  if (LOD) {
    const P = [[rimR, -o2 * 0.8], [r - 0.02, -o2], [r, -o2 * 0.4], [r, o2 * 0.4], [r - 0.02, o2], [rimR, o2 * 0.8]];
    W.add(lathe(P, 0, r, z, 1, 12, () => T.tyre, true), 50);
    W.add(lathe([[0, 0.02], [rimR, 0.014], [rimR, -0.014], [0, -0.02]], 0, r, z, 1, 12, (p) => (p === 1 ? null : C.alloy)), 30);
    return;
  }
  const at = (rho, ph, a) => [a, r + rho * Math.sin(ph), z + rho * Math.cos(ph)];
  // tyre section from bead to bead: [radius, across / half width, 1 where the tread blocks stand]
  const half = [[rimR + 0.002, 0.80], [rimR + 0.022, 0.93], [rimR + 0.05, 1.0], [r - 0.05, 0.985], [r - 0.031, 0.885, 1], [r - 0.016, 0.71, 1], [r - 0.0065, 0.50, 1], [r - 0.0125, 0.455], [r - 0.011, 0.30], [r - 0.002, 0.255], [r, 0.09]];
  const sec = [...half.map(([q, a, b]) => [q, -a * o2, b]), ...half.slice().reverse().map(([q, a, b]) => [q, a * o2, b])], nS = sec.length;
  const nB = 46, rings = [];
  for (let j = 0; j < nB; j++) for (const e of [0.06, 0.94]) {
    const ph = (2 * Math.PI * (j + e)) / nB;
    rings.push(sec.map(([q, a, b]) => at(q - (b && (j & 1) ? 0.006 : 0), ph, a)));
  }
  W.add(loft(rings, { closed: true, tag: (s, i) => (i === nS - 1 ? null : i < 3 || i >= nS - 4 ? T.tyreWall : T.tyre) }), 32);
  // rim
  const R = [[rimR + 0.011, -0.0575], [rimR + 0.002, -0.06], [rimR - 0.012, -0.05], [rimR - 0.021, -0.022], [rimR - 0.021, 0.022], [rimR - 0.012, 0.05], [rimR + 0.002, 0.06], [rimR + 0.011, 0.0575]];
  W.add(lathe(R, 0, r, z, 1, 48, (p) => (p === 7 ? null : C.chrome), true), 40);
  // hub: barrel, spoke flange on the right, brake drum on the left (its edge carries the left spokes)
  const dR = st.drum || 0.085;
  const H = [[0, -0.066], [0.016, -0.066], [0.019, -0.052], [0.05, -0.049], [0.05, -0.043], [0.03, -0.038], [0.028, 0.022], [dR - 0.012, 0.027], [dR, 0.034], [dR, 0.066], [dR - 0.012, 0.072], [0.032, 0.074], [0.016, 0.08], [0, 0.08]];
  W.add(lathe(H, 0, r, z, 1, 28, (p) => (p >= 7 && p <= 10 ? T.gloss : C.steel)), 40);
  // spokes: twenty a side, alternately leading and trailing, each to its own hole in the rim
  const nsp = 20, cr = 3 * ((2 * Math.PI) / nsp), rr = rimR - 0.019, sp = [];
  for (const sd of [1, -1]) {
    const hubR = sd > 0 ? dR - 0.003 : 0.047, hubA = sd > 0 ? 0.031 : -0.046, off = sd > 0 ? 0 : Math.PI / nsp;
    for (let j = 0; j < nsp; j++) {
      const h = (2 * Math.PI * j) / nsp + off, q = h + (j & 1 ? -cr : cr);
      sp.push(...tube(at(hubR, h, hubA + (j & 1 ? 0.004 : -0.004)), at(rr, q, sd * 0.012), 0.003, 0.003, 5, C.chrome, { caps: false }));
    }
  }
  W.add(sp, 70);
  if (st.sprocket) {
    const nt = 42, ring = (a) => { const o = []; for (let k = 0; k < nt * 2; k++) o.push(at(st.sprocket - (k & 1 ? 0.009 : 0), (Math.PI * k) / nt, a)); return o; };
    W.add(loft([ring(0.0755), ring(0.0805)], { def: C.steel, capA: C.steel, capB: C.steel }), 30);
  }
}

function buildCruiser(S) {
  const r = 0.33, zF = 0.75, zR = -0.755, tw = 0.14;
  // steering: the head is at PV, raked 26 degrees. Fork coordinates: fk(x, up along the steering axis, ahead of it).
  const rake = 26 * RAD, PV = [0, 0.88, 0.40], AX = [0, Math.cos(rake), -Math.sin(rake)], FW = [0, Math.sin(rake), Math.cos(rake)];
  const fk = (x, s, t) => [x, PV[1] + s * AX[1] + t * FW[1], PV[2] + s * AX[2] + t * FW[2]];
  const sA = dot([0, r - PV[1], zF - PV[2]], AX), tA = dot([0, r - PV[1], zF - PV[2]], FW); // the front axle in fork coordinates
  wireWheel(S, zF, r, tw, { drum: 0.082 });
  wireWheel(S, zR, r, tw, { drum: 0.095, sprocket: 0.108 });
  const F = forkSoup(S, PV.slice(), AX.slice());
  const n8 = sg(8, 4), n12 = sg(12, 6);

  // ------------------------------------------------ springer fork (turns with the bars)
  const tR = 0.008, tS = 0.058, tC = 0.07;
  for (const sd of [1, -1]) {
    // rigid leg behind, spring leg ahead of it, the rocker between their feet carrying the axle
    F.add(pipe([fk(sd * 0.086, 0.09, tR), fk(sd * 0.09, -0.12, tR), fk(sd * 0.113, -0.30, tR), fk(sd * 0.117, sA - 0.012, tR + 0.004)], [0.0145, 0.0145, 0.013, 0.011], n8, CR.frame), 50);
    F.add(pipe([fk(sd * 0.117, sA - 0.006, tS - 0.006), fk(sd * 0.113, -0.28, tS), fk(sd * 0.10, -0.20, tS + 0.004)], [0.0095, 0.0105, 0.0105], n8, CR.frame), 50);
    F.add(pipe([fk(sd * 0.133, sA - 0.012, tR + 0.004), fk(sd * 0.133, sA - 0.005, tS - 0.006), fk(sd * 0.133, sA, tA)], [0.012, 0.011, 0.013], sg(6, 4), CR.frame), 50);
    if (!LOD) for (const [s, t, q] of [[sA - 0.012, tR + 0.004, 0.009], [sA - 0.005, tS - 0.006, 0.008], [sA, tA, 0.012]]) F.add(tube(fk(sd * 0.139, s, t), fk(sd * 0.151, s, t), q, q * 0.8, 6, C.chrome), 40);
    // spring rod with its long spring above the lower bracket and the short one below it, bright cap on top
    F.add(tube(fk(sd * 0.04, -0.20, tC), fk(sd * 0.04, 0.15, tC), 0.007, 0.007, sg(6, 4), C.steel, { caps: false }), 50);
    F.add(coil(fk(sd * 0.04, -0.092, tC), fk(sd * 0.04, 0.135, tC), 0.0235, 0.0055, 10, CR.spring), 60);
    F.add(coil(fk(sd * 0.04, -0.192, tC), fk(sd * 0.04, -0.122, tC), 0.02, 0.005, 4, CR.spring), 60);
    F.add(turned(fk(sd * 0.04, 0.133, tC), AX, [[0.029, 0], [0.029, 0.01], [0.018, 0.02], [0.009, 0.04], [0.004, 0.047]], sg(10, 5), () => C.chrome, C.chrome, C.chrome), 50);
  }
  F.add(tube(fk(-0.104, -0.20, tS + 0.004), fk(0.104, -0.20, tS + 0.004), 0.013, 0.013, n8, CR.frame), 50); // bridge of the spring fork
  { const a = fk(0, 0.085, 0.034), b = fk(0, -0.115, 0.034); // top and bottom brackets either end of the steering head
    F.add(rbox(a[0], a[1], a[2], 0.212, 0.024, 0.122, CR.frame, { rx: -rake, r: 0.03, bev: 0.007 }), 50);
    F.add(rbox(b[0], b[1], b[2], 0.212, 0.026, 0.122, CR.frame, { rx: -rake, r: 0.03, bev: 0.007 }), 50);
    if (!LOD) F.add(turned(fk(0, 0.096, 0), AX, [[0.02, 0], [0.02, 0.012], [0.012, 0.02]], 6, () => C.chrome, null, C.chrome), 40); }
  F.add(tube([-0.137, r, zF], [0.137, r, zF], 0.0085, 0.0085, 6, C.steel), 40); // axle
  // handlebars: wide, pulled back to the rider; grips, levers
  const hb = [[0.07, 0.993, 0.345], [0.19, 1.045, 0.325], [0.275, 1.045, 0.24], [0.40, 1.008, 0.09]];
  const hbAll = [...hb.slice().reverse().map((p) => [-p[0], p[1], p[2]]), ...hb];
  F.add(pipe(bend(hbAll, 0.06, 3), 0.0125, n8, C.chrome), 55);
  const g0 = lerp3(hb[2], hb[3], 0.37), g1 = hb[3], gd = norm(sub(g1, g0));
  for (const sd of [1, -1]) {
    const mx = (p) => [sd * p[0], p[1], p[2]];
    F.add(tube(fk(sd * 0.05, 0.09, 0), fk(sd * 0.05, 0.128, 0), 0.013, 0.013, sg(6, 4), CR.frame), 50); // riser
    F.add(tube(mx(g0), mx(add3(g1, mul(gd, 0.004))), 0.0175, 0.0175, sg(10, 5), T.rubber), 50);
    if (!LOD) {
      F.add(tube(mx(add3(g0, mul(gd, -0.004))), mx(add3(g0, mul(gd, 0.006))), 0.021, 0.021, 10, T.rubber), 40);
      F.add(tube(mx(add3(g1, mul(gd, -0.004))), mx(add3(g1, mul(gd, 0.006))), 0.021, 0.019, 10, T.rubber), 40);
      const l0 = add3(g0, [-0.03, 0.004, 0.016]);
      F.add(tube(mx(add3(g0, mul(gd, -0.03))), mx(l0), 0.008, 0.007, 5, C.steel), 40);
      F.add(pipe([mx(l0), mx(add3(g0, [0.0, -0.002, 0.045])), mx(add3(g1, [-0.005, -0.006, 0.05]))], [0.006, 0.0055, 0.0045], 5, C.chrome), 50);
    }
  }
  if (!LOD) F.add(pipe(bend([[0.30, 1.03, 0.225], [0.25, 0.99, 0.37], [0.12, 0.86, 0.46], fk(0.135, -0.30, tR - 0.03), fk(0.135, sA + 0.11, tR - 0.02), [0.10, r + 0.065, zF - 0.02]], 0.05, 2), 0.0042, 4, T.black), 50);
  // headlamp: round bucket, bright rim, domed lens; its bracket; the horn under it
  { const c = [0, 0.995, 0.64];
    const P = [[0.012, -0.14], [0.042, -0.128], [0.068, -0.10], [0.084, -0.06], [0.0895, -0.022], [0.09, -0.006], [0.0945, -0.004], [0.0955, 0.004], [0.09, 0.011], [0.084, 0.010], [0.062, 0.017], [0.032, 0.022], [0, 0.0235]];
    F.add(turned(c, [0, 0, 1], P, sg(32, 10), (s) => (s < 5 ? PAINT : s < 9 ? C.chrome : s === 9 ? L.headDim : L.head), PAINT, null), 40);
    F.add(pipe([fk(0, 0.09, 0.075), [0, 0.98, 0.49], [0, 0.985, 0.52]], 0.012, sg(6, 4), CR.frame), 50);
    const h = [0, 0.80, 0.625];
    F.add(turned(h, [0, 0, 1], [[0.018, -0.055], [0.04, -0.045], [0.051, -0.018], [0.053, 0.0], [0.047, 0.006], [0.03, 0.011], [0.013, 0.013], [0, 0.0135]], sg(16, 8), (s) => (s < 2 ? CR.frame : s < 4 ? C.chrome : s === 6 ? C.chrome : T.grille), CR.frame, null), 40);
    if (!LOD) for (let k = 0; k < 8; k++) { const a = (Math.PI * 2 * k) / 8; F.add(tube([h[0] + 0.013 * Math.cos(a), h[1] + 0.013 * Math.sin(a), h[2] + 0.0125], [h[0] + 0.046 * Math.cos(a), h[1] + 0.046 * Math.sin(a), h[2] + 0.0065], 0.0028, 0.0028, 4, C.chrome, { caps: false }), 40); }
    F.add(pipe([fk(0, -0.20, tS + 0.004), [0, 0.775, 0.575]], 0.008, sg(5, 4), CR.frame), 50); }
  // front mudguard: deep valance, flared lip, bright ornament on top, stays to the fork
  const fFr = (a) => [0.395 + (a < 75 ? 0.02 * sq((75 - a) / 37) : 0), 0.095 - (a < 62 ? 0.02 * sq((62 - a) / 20) : 0), key([[38, 0.055], [62, 0.105], [88, 0.155], [155, 0.155], [182, 0.13], [198, 0.09]], a)];
  F.add(valance(r, zF, 38, 198, sg(34, 10), fFr, PAINT, T.black, C.chrome), 40);
  if (!LOD) {
    const a = 72 * RAD, q = 0.397, c = [0, r + q * Math.sin(a), zF + q * Math.cos(a)];
    const Or = [[-0.085, 0.0, 0.012, 0.007], [-0.05, -0.004, 0.028, 0.02], [0.0, -0.006, 0.04, 0.027], [0.045, -0.004, 0.036, 0.023], [0.072, 0.0, 0.02, 0.01]];
    F.add(rot(move(blobZ(Or, 10, 2.2, C.chrome, { sub: 2, domeA: 0.008, domeB: 0.012 }), c[0], c[1], c[2]), 'x', 18 * RAD, c), 50);
    F.add(rot(rbox(c[0], c[1] + 0.016, c[2] + 0.078, 0.03, 0.008, 0.022, L.headDim, { rx: Math.PI / 2, r: 0.008, bev: 0.003 }), 'x', 18 * RAD, c), 50);
    for (const sd of [1, -1]) for (const ad of [190, 52]) {
      const aa = ad * RAD, qq = fFr(ad)[0] - fFr(ad)[2] + 0.02;
      F.add(tube(fk(sd * 0.117, sA + 0.035, tR + 0.004), [sd * 0.098, r + qq * Math.sin(aa), zF + qq * Math.cos(aa)], 0.0045, 0.0045, 4, CR.frame, { caps: false }), 40);
    }
  }

  // ------------------------------------------------ frame: steering head, backbone, twin down tubes into a cradle, rigid rear triangle
  S.add(tube(fk(0, -0.10, 0), fk(0, 0.072, 0), 0.03, 0.03, n12, CR.frame), 50);
  S.add(pipe([fk(0, 0.03, -0.02), [0, 0.745, 0.10], [0, 0.64, -0.165]], 0.02, n8, CR.frame, { caps: false }), 50);
  S.add(tube([0, 0.645, -0.165], [0, 0.135, -0.095], 0.018, 0.018, n8, CR.frame), 50);
  S.add(tube([-0.116, 0.625, -0.165], [0.116, 0.625, -0.165], 0.016, 0.016, n8, CR.frame), 50);
  for (const z of [0.17, -0.33]) S.add(tube([-0.095, 0.135, z], [0.095, 0.135, z], 0.014, 0.014, sg(6, 4), CR.frame, { caps: false }), 50);
  for (const sd of [1, -1]) {
    S.add(pipe(bend([fk(sd * 0.028, -0.085, -0.012), [sd * 0.092, 0.165, 0.245], [sd * 0.095, 0.135, 0.17], [sd * 0.095, 0.135, -0.33], [sd * 0.126, r, zR]], 0.06, 3), 0.017, n8, CR.frame), 50);
    S.add(tube([sd * 0.113, 0.625, -0.165], [sd * 0.126, r, zR], 0.0145, 0.0145, n8, CR.frame), 50);
    S.add(rbox(sd * 0.126, r, zR + 0.005, 0.012, 0.08, 0.12, CR.frame, { r: 0.035, bev: 0.004 }), 50);
    if (!LOD) S.add(tube([sd * 0.132, r, zR], [sd * 0.16, r, zR], 0.014, 0.011, 6, C.chrome), 40);
  }
  S.add(tube([-0.138, r, zR], [0.138, r, zR], 0.009, 0.009, 6, C.steel, { caps: false }), 40);

  // ------------------------------------------------ tank: two teardrop halves, dash panel with the speedometer between them
  const TK = [[-0.18, 0.63, 0.662, 0.028], [-0.10, 0.615, 0.703, 0.064], [0.0, 0.606, 0.75, 0.086], [0.12, 0.603, 0.793, 0.095], [0.23, 0.607, 0.822, 0.096], [0.30, 0.625, 0.828, 0.083], [0.346, 0.66, 0.808, 0.052]];
  const tkX = 0.082, tkP = 2.4, tkK = (j) => TK.map((k) => [k[0], k[j]]), tkB = tkK(1), tkT = tkK(2), tkW = tkK(3);
  for (const sd of [1, -1]) S.add(blobZ(TK, sg(18, 8), tkP, PAINT, { sub: 3, cx: sd * tkX, domeA: 0.025, domeB: 0.028 }), 55);
  const tkSide = (z, y) => { const yb = skey(tkB, z), yt = skey(tkT, z), v = clamp((y - (yb + yt) / 2) / ((yt - yb) / 2), -0.98, 0.98); return tkX + skey(tkW, z) * Math.pow(1 - Math.pow(Math.abs(v), tkP), 1 / tkP); };
  const tkTop = (z) => skey(tkT, z);
  S.add(blobZ([-0.04, 0.05, 0.15, 0.24, 0.30, 0.335].map((z, i) => [z, tkTop(z) - 0.055, tkTop(z) + [0.008, 0.016, 0.02, 0.021, 0.016, 0.006][i], [0.022, 0.044, 0.056, 0.057, 0.042, 0.02][i]]), sg(12, 6), 2.6, T.gloss, { sub: 2, domeA: 0.01, domeB: 0.012 }), 50);
  if (!LOD) {
    // speedometer (plain face), switch, two warning lamps, filler caps
    const z0 = 0.225, n = norm([0, 1, -0.2]), c = [0, tkTop(z0) + 0.019, z0];
    S.add(turned(c, n, [[0.049, -0.006], [0.049, 0.007], [0.043, 0.010], [0.043, 0.005], [0, 0.005]], 24, (s) => (s < 3 ? C.chrome : CR.dial), null, null), 40);
    S.add(box(0.012, c[1] + 0.0075, z0 + 0.014, 0.0035, 0.002, 0.05, CR.red, { rx: -0.2 }), 30);
    S.add(turned(add3(c, mul(n, 0.005)), n, [[0.006, 0], [0.006, 0.004]], 8, () => T.gloss, null, T.gloss), 40);
    S.add(turned([0, tkTop(0.12) + 0.016, 0.12], n, [[0.013, 0], [0.013, 0.012], [0.008, 0.016]], 10, () => C.chrome, null, C.chrome), 40);
    for (const sd of [1, -1]) {
      S.add(turned([sd * 0.024, tkTop(0.165) + 0.017, 0.165], n, [[0.008, 0], [0.008, 0.005], [0.004, 0.008]], 8, () => (sd > 0 ? lamp(0.03, 0.30, 0.06) : L.tailDark), null, L.housing), 40);
      S.add(turned([sd * 0.092, tkTop(0.262) - 0.004, 0.262], [0, 1, 0], [[0.031, 0], [0.031, 0.011], [0.024, 0.018], [0, 0.02]], 14, () => C.chrome, null, null), 45);
    }
  }
  // bright strip with a red ball at its front on each side of the tank (no lettering)
  if (!LOD) for (const sd of [1, -1]) {
    const yb = 0.688, rings = [];
    for (let k = 0; k <= 5; k++) { const z = 0.045 + (0.16 * k) / 5, x = tkSide(z, yb), h = 0.008 + (0.005 * k) / 5; rings.push([[sd * (x - 0.003), yb - h, z], [sd * (x + 0.005), yb - h * 0.7, z], [sd * (x + 0.005), yb + h * 0.7, z], [sd * (x - 0.003), yb + h, z]]); }
    S.add(loft(rings, { def: C.chrome, capA: C.chrome, capB: C.chrome }), 40);
    S.add(ball([sd * (tkSide(0.228, yb) + 0.003), yb, 0.228], 0.022, 14, CR.red), 70);
  }

  // ------------------------------------------------ solo saddle on its post and springs
  const SE = [[-0.47, 0.712, 0.758, 0.14], [-0.435, 0.694, 0.762, 0.185], [-0.36, 0.682, 0.746, 0.195], [-0.28, 0.678, 0.737, 0.165], [-0.20, 0.674, 0.728, 0.105], [-0.14, 0.668, 0.712, 0.052]];
  S.add(blobZ(SE, sg(18, 8), 3.0, CR.leather, { sub: 3, domeA: 0.02, domeB: 0.02 }), 50);
  S.add(tube([0, 0.69, -0.215], [0, 0.64, -0.17], 0.012, 0.012, sg(6, 4), C.steel), 50);
  if (!LOD) {
    S.add(tube([0, 0.68, -0.15], [0, 0.65, -0.13], 0.009, 0.009, 5, CR.frame), 50);
    S.add(tube([-0.145, 0.596, -0.41], [0.145, 0.596, -0.41], 0.008, 0.008, 5, CR.frame), 50);
    for (const sd of [1, -1]) {
      S.add(coil([sd * 0.125, 0.69, -0.415], [sd * 0.125, 0.60, -0.41], 0.022, 0.0042, 6, CR.spring), 60);
      S.add(tube([sd * 0.135, 0.596, -0.41], [sd * 0.119, 0.505, -0.41], 0.007, 0.007, 5, CR.frame, { caps: false }), 50);
    }
  }
  // under the saddle: black oil tank (seen from the right), bright battery box on the left
  S.add(rbox(0, 0.465, -0.30, 0.20, 0.23, 0.19, T.gloss, { r: 0.045, bev: 0.02 }), 50);
  S.add(rbox(0.056, 0.462, -0.30, 0.098, 0.20, 0.168, C.alloy, { r: 0.03, bev: 0.014 }), 50);
  if (!LOD) S.add(turned([0.05, 0.58, -0.30], [0, 1, 0], [[0.02, 0], [0.02, 0.012], [0.013, 0.016]], 8, () => C.chrome, null, C.chrome), 40);

  // ------------------------------------------------ engine: 45-degree V-twin, gearbox behind it
  const EY = 0.25, EZ = 0.07;
  const cyl = (sgn, d, off = 0, x = 0) => { const a = sgn * 22.5 * RAD; return [x, EY + d * Math.cos(a) - off * Math.sin(a), EZ + d * Math.sin(a) + off * Math.cos(a)]; };
  S.add(tube([-0.105, EY, EZ], [0.105, EY, EZ], 0.105, 0.105, sg(22, 8), CR.alu), 50);
  S.add(rbox(0, 0.178, EZ, 0.16, 0.08, 0.19, CR.alu, { r: 0.04, bev: 0.02 }), 50);
  for (const sgn of [1, -1]) {
    const an = sgn * 22.5 * RAD, ax = [0, Math.cos(an), Math.sin(an)];
    S.add(turned(cyl(sgn, 0.085), ax, [[0.062, 0], [0.062, 0.035], [0.048, 0.04], [0.048, 0.16]], sg(14, 6), (s) => (s < 2 ? CR.alu : CR.fin)), 50);
    if (!LOD) for (let k = 0; k < 9; k++) S.add(turned(cyl(sgn, 0.132 + k * 0.0135), ax, [[0.066, 0], [0.066, 0.0045]], 16, () => CR.fin, CR.fin, CR.fin), 30);
    else S.add(turned(cyl(sgn, 0.13), ax, [[0.064, 0], [0.064, 0.115]], 6, () => CR.fin, CR.fin, CR.fin), 30);
    S.add(turned(cyl(sgn, 0.245), ax, [[0.057, 0], [0.057, 0.072]], sg(14, 6), () => CR.alu, CR.alu, CR.alu), 50);
    if (!LOD) for (let k = 0; k < 4; k++) S.add(turned(cyl(sgn, 0.252 + k * 0.0155), ax, [[0.075, 0], [0.075, 0.006]], 16, () => CR.alu, CR.alu, CR.alu), 30);
    { const c = cyl(sgn, 0.339); S.add(rbox(c[0], c[1], c[2], 0.17, 0.056, 0.118, C.alloy, { rx: an, r: 0.03, bev: 0.016 }), 50); }
    if (!LOD) {
      for (const sd of [1, -1]) for (const o of [-0.031, 0.031]) S.add(tube(cyl(sgn, 0.339, o, sd * 0.08), cyl(sgn, 0.339, o, sd * 0.102), 0.021, 0.016, 8, C.chrome), 45);
      // pushrod tubes on the right, fanning up from the cam case
      for (const o of [-0.021, 0.021]) S.add(pipe([[-0.094, EY + 0.09, EZ + sgn * 0.03 + o * 0.6], cyl(sgn, 0.18, o * 0.9, -0.09), cyl(sgn, 0.318, o, -0.088)], [0.012, 0.0095, 0.0095], 6, C.chrome), 50);
    }
  }
  if (!LOD) {
    // round air cleaner on the right between the cylinders, on its manifold; small bright carburettor body on the left
    S.add(tube([0.07, 0.485, EZ], [-0.118, 0.50, EZ], 0.022, 0.022, 8, CR.alu, { caps: false }), 50);
    S.add(turned([-0.115, 0.50, EZ], [-1, 0, 0], [[0.04, 0], [0.064, 0.006], [0.068, 0.013], [0.068, 0.04], [0.06, 0.05], [0.036, 0.055], [0.014, 0.056], [0.014, 0.062], [0, 0.063]], 22, (s) => (s === 2 || s === 4 || s >= 6 ? C.chrome : T.gloss)), 40);
    S.add(turned([0.07, 0.485, EZ], [1, 0, 0], [[0.028, 0], [0.031, 0.03], [0.022, 0.052], [0, 0.057]], 12, () => C.chrome), 50);
    // cam (timing) case cover on the right, ribbed
    const c0 = [EZ, EY, 0.074], c1 = [0.195, 0.262, 0.05];
    S.add(loft([capsule(-0.104, c0, c1, 8), capsule(-0.136, c0, c1, 8), capsule(-0.147, c0, c1, 8, -0.014)], { def: C.alloy, capB: C.alloy }), 40);
    for (let k = 0; k < 4; k++) S.add(box(-0.149, 0.224 + k * 0.016, 0.125, 0.006, 0.005, 0.15 - Math.abs(k - 1.5) * 0.02, C.alloy), 30);
  }
  // generator across the front of the case
  S.add(tube([-0.05, 0.235, 0.20], [0.128, 0.235, 0.20], 0.04, 0.04, n12, CR.alu), 50);
  if (!LOD) S.add(tube([0.128, 0.235, 0.20], [0.142, 0.235, 0.20], 0.034, 0.027, 12, C.chrome), 50);
  // primary chain case on the left, black, with its two round covers
  { const c0 = [EZ, EY, 0.088], c1 = [-0.22, 0.25, 0.104], n = sg(10, 4);
    S.add(loft([capsule(0.10, c0, c1, n), capsule(0.16, c0, c1, n), capsule(0.174, c0, c1, n, -0.016)], { def: T.black, capB: T.black }), 40);
    if (!LOD) {
      S.add(turned([0.174, EY, EZ], [1, 0, 0], [[0.052, 0], [0.052, 0.01], [0.04, 0.018], [0, 0.02]], 16, () => T.gloss), 45);
      S.add(turned([0.174, 0.25, -0.22], [1, 0, 0], [[0.08, 0], [0.08, 0.011], [0.068, 0.019], [0, 0.021]], 20, (s) => (s === 1 ? C.steel : T.gloss)), 45);
      for (let k = 0; k < 6; k++) { const a = (Math.PI * 2 * k) / 6 + 0.3; S.add(tube([0.19, 0.25 + 0.058 * Math.sin(a), -0.22 + 0.058 * Math.cos(a)], [0.197, 0.25 + 0.058 * Math.sin(a), -0.22 + 0.058 * Math.cos(a)], 0.006, 0.005, 6, C.steel), 40); }
    } }
  // gearbox with its bright cover and the kick starter on the right
  S.add(rbox(-0.02, 0.25, -0.24, 0.16, 0.165, 0.18, CR.alu, { r: 0.04, bev: 0.02 }), 50);
  S.add(turned([-0.10, 0.25, -0.24], [-1, 0, 0], [[0.074, 0], [0.074, 0.03], [0.06, 0.044], [0, 0.047]], sg(16, 6), () => C.alloy), 45);
  if (!LOD) {
    S.add(pipe(bend([[-0.147, 0.25, -0.24], [-0.172, 0.29, -0.30], [-0.186, 0.47, -0.36]], 0.03, 2), 0.009, 6, C.chrome), 50);
    S.add(tube([-0.186, 0.47, -0.36], [-0.27, 0.47, -0.36], 0.012, 0.012, 8, T.rubber), 50);
    // hand gear lever on the left of the tank and its rod down to the gearbox
    S.add(pipe([[0.15, 0.50, 0.285], [0.165, 0.60, 0.29], [0.192, 0.755, 0.30]], 0.0055, 5, C.chrome), 50);
    S.add(ball([0.194, 0.765, 0.30], 0.015, 10, T.gloss), 70);
    S.add(tube([0.15, 0.50, 0.285], [0.085, 0.345, -0.19], 0.0045, 0.0045, 4, C.steel, { caps: false }), 40);
  }

  // ------------------------------------------------ exhaust on the right: two pipes down into one, long silencer, fishtail
  const exF = bend([[-0.05, 0.505, 0.195], [-0.10, 0.475, 0.265], [-0.14, 0.30, 0.28], [-0.15, 0.158, 0.215], [-0.152, 0.15, 0.0], [-0.178, 0.152, -0.22], [-0.192, 0.158, -0.43]], 0.07, LOD ? 1 : 3);
  S.add(pipe(exF, 0.017, n8, C.chrome, { caps: false }), 55);
  const exR = bend([[-0.05, 0.505, -0.06], [-0.105, 0.47, -0.115], [-0.135, 0.33, -0.13], [-0.165, 0.18, -0.15], [-0.18, 0.153, -0.27]], 0.06, LOD ? 1 : 3);
  S.add(pipe(exR, 0.017, n8, C.chrome, { caps: false }), 55);
  { const ns = sg(14, 6), ring = (z, y, rx, ry) => { const o = []; for (let k = 0; k < ns; k++) { const a = (2 * Math.PI * k) / ns; o.push([-0.194 + rx * Math.cos(a), y + ry * Math.sin(a), z]); } return o; };
    const M = [[-0.40, 0.157, 0.02, 0.02], [-0.47, 0.159, 0.033, 0.033], [-0.60, 0.162, 0.035, 0.035], [-0.90, 0.170, 0.035, 0.035], [-0.935, 0.171, 0.029, 0.03], [-0.96, 0.172, 0.025, 0.032], [-1.01, 0.174, 0.016, 0.046], [-1.07, 0.176, 0.009, 0.06]];
    S.add(loft(M.map((m) => ring(...m)), { def: C.chrome, capA: C.chrome, capB: T.under }), 50);
    if (!LOD) S.add(tube([-0.126, r - 0.06, -0.70], [-0.17, 0.195, -0.70], 0.006, 0.006, 4, CR.frame, { caps: false }), 40); }

  // ------------------------------------------------ footboards, pedals, stands
  for (const sd of [1, -1]) {
    S.add(rbox(sd * 0.24, 0.153, 0.135, 0.10, 0.02, 0.27, T.rubber, { rx: -0.035, r: 0.03, bev: 0.006 }), 45);
    if (!LOD) {
      S.add(rbox(sd * 0.24, 0.144, 0.135, 0.108, 0.006, 0.278, C.steel, { rx: -0.035, r: 0.032, bev: 0.002 }), 45);
      for (let k = 0; k < 5; k++) S.add(box(sd * (0.21 + k * 0.015), 0.1645, 0.135, 0.006, 0.004, 0.225, T.black, { rx: -0.035 }), 30);
      for (const z of [0.05, 0.22]) S.add(tube([sd * 0.095, 0.135, z], [sd * 0.20, 0.146, z], 0.008, 0.008, 5, CR.frame, { caps: false }), 40);
      // brake pedal on the right, clutch pedal on the left
      S.add(pipe([[sd * 0.19, 0.15, 0.27], [sd * 0.235, 0.20, 0.315]], 0.007, 5, C.steel), 40);
      S.add(rbox(sd * 0.245, 0.207, 0.325, 0.065, 0.012, 0.042, T.rubber, { rx: -0.5, r: 0.012, bev: 0.004 }), 45);
    }
  }
  if (!LOD) {
    S.add(pipe(bend([[0.095, 0.14, 0.13], [0.165, 0.118, 0.10], [0.215, 0.10, -0.17]], 0.03, 2), 0.009, 5, CR.frame), 50); // side stand, folded
    S.add(rbox(0.218, 0.098, -0.18, 0.03, 0.01, 0.05, CR.frame, { r: 0.01, bev: 0.003 }), 45);
  }
  // rear stand, folded up and clipped under the tail of the mudguard
  S.add(pipe(bend([[0.152, r, zR], [0.152, 0.285, -1.215], [-0.152, 0.285, -1.215], [-0.152, r, zR]], 0.035, 2), 0.011, sg(6, 4), CR.frame), 50);

  // ------------------------------------------------ final drive on the left: gearbox sprocket, chain (the wheel carries the big sprocket)
  if (!LOD) {
    const cx = 0.078, gz = -0.24, gy = 0.25, gr = 0.038, sr = 0.103;
    S.add(turned([cx - 0.004, gy, gz], [1, 0, 0], [[gr, 0], [gr, 0.008]], 12, () => C.steel, C.steel, C.steel), 30);
    for (const sn of [1, -1]) S.add(tube([cx, gy + sn * gr, gz], [cx, r + sn * sr, zR + sn * 0.012], 0.0075, 0.0075, 4, CR.chain, { phase: Math.PI / 4, caps: false }), 30);
  }

  // ------------------------------------------------ rear mudguard: long, deep, flared tail; tail lamp and plate
  const fRr = (a) => [0.352 + (a > 150 ? 0.124 * Math.pow((a - 150) / 34, 1.7) : 0), 0.095 + (a > 150 ? (0.016 * (a - 150)) / 34 : 0), key([[10, 0.06], [40, 0.112], [140, 0.12], [165, 0.09], [184, 0.052]], a)];
  S.add(valance(r, zR, 10, 184, sg(38, 10), fRr, PAINT, T.black, C.chrome), 40);
  S.add(rbox(0, 0.447, -1.136, 0.064, 0.06, 0.08, T.gloss, { rx: Math.PI / 2, r: 0.02, bev: 0.012 }), 50);
  S.add(rbox(0, 0.447, -1.17, 0.046, 0.014, 0.062, L.tail, { rx: Math.PI / 2, r: 0.014, bev: 0.005 }), 50);
  { const up = norm([0, 1, 0.2]), pc = [0, 0.555, -1.078];
    S.plate([pc[0], pc[1], pc[2] - (LOD ? 0.02 : 0.006)], [-1, 0, 0], up, 0.19, 0.095, 'square');
    S.add(box(pc[0], pc[1], pc[2], 0.20, 0.105, 0.008, T.black, { rx: 0.2 }), 30);
    if (!LOD) for (const sd of [1, -1]) S.add(tube([sd * 0.05, 0.585, -1.068], [sd * 0.05, 0.56, -1.01], 0.005, 0.005, 4, T.black, { caps: false }), 40); }

  S.anchors.seat = [0, 0.74, -0.30];
  S.anchors.gripL = [0.36, 1.021, 0.137]; S.anchors.gripR = [-0.36, 1.021, 0.137];
  S.anchors.footL = [0.24, 0.166, 0.135]; S.anchors.footR = [-0.24, 0.166, 0.135];
  S.anchors.eye = [0, 0.74 + 0.72, -0.30 + 0.10];
  S.bodyWidth = 0.82;
}
// ---------------------------------------------------------------- supercar
// A Le Mans-prototype style hypercar, also the car the player drives: a narrow teardrop fuselage (pointed nose,
// glass canopy, spine) with four pontoon wings standing proud of it over the wheels, open valleys in between,
// a deep undercut behind the front wheels and a full-width wing on two struts.
// Built in its own frame (z = 0 half-way between the axles; finish() centres the footprint afterwards) from closed
// pieces that run into one another: the lines where they meet are the car's creases.
// It is black in the game, so its shape is carried by edges, gaps and the lighter satin carbon parts.
const HY = { zF: 1.375, zR: -1.375, r: 0.355, gap: 0.022, xF: 0.83, wF: 0.27, xR: 0.805, wR: 0.32, cowl: 1.25, header: 0.5, glassEnd: -0.56, xs: 0.27, seat: [0.15, 0.42], eye: [0.87, 0.22] };
const HT = {
  carbon: trim(0.030, 0.031, 0.034), carbonHi: trim(0.048, 0.049, 0.053), duct: trim(0.006, 0.006, 0.007), caliper: trim(0.74, 0.56, 0.02),
  silver: metal(0.80, 0.81, 0.83), barrel: metal(0.26, 0.26, 0.28), polish: metal(0.93, 0.93, 0.95), drill: metal(0.04, 0.04, 0.045),
  led: lamp(1.0, 0.98, 0.93), tailHi: lamp(0.95, 0.03, 0.02),
};
const IS = { leather: cabin(0.032, 0.030, 0.030), accent: cabin(0.30, 0.065, 0.02), suede: cabin(0.016, 0.016, 0.018), carbon: cabin(0.010, 0.010, 0.012), lit: lamp(0.012, 0.035, 0.06), needle: lamp(0.75, 0.06, 0.03), lens: lamp(0.02, 0.022, 0.026) };
// flat-sided solid: an outline [[z, y], ...] pulled along X from x0 to x1
const slabX = (poly, x0, x1, tag) => loft([x0, x1].map((x) => poly.map(([z, y]) => [x, y, z])), { def: tag, capA: tag, capB: tag });
// shell() with its two sides shaded apart, so that the centre line keeps its crease
function hyShell(S, zs, H, o) {
  const tmp = new Soup(), G = shell(tmp, zs, H, o);
  for (const part of tmp.parts) { const A = [], B = []; for (const t of part.tris) (t.a[0] + t.b[0] + t.c[0] > 0 ? A : B).push(t); S.add(A, o.crease || 60); S.add(B, o.crease || 60); }
  return G;
}
// a flat strip laid along a line on a surface: pts with their outward normals, h tall, standing `proud` of the surface
function hyRibbon(pts, nrm, h, proud, tag, up = [0, 1, 0]) {
  const rings = pts.map((p, i) => { const n = nrm[i], a = add3(p, mul(n, proud)), b = add3(p, mul(n, -0.012)), u = mul(up, h / 2); return [add3(a, u), sub(a, u), sub(b, u), add3(b, u)]; });
  return loft(rings, { def: tag, capA: tag, capB: tag });
}

// ---- fuselage: z, underside, belt (widest) line, top line, half width
const HF = [[-2.02, 0.56, 0.665, 0.745, 0.10], [-1.9, 0.50, 0.665, 0.80, 0.15], [-1.375, 0.30, 0.68, 0.955, 0.27], [-0.9, 0.12, 0.69, 1.045, 0.40], [-0.5, 0.09, 0.70, 1.11, 0.50],
  [-0.1, 0.09, 0.70, 1.148, 0.55], [0.2, 0.09, 0.69, 1.15, 0.565], [0.5, 0.09, 0.68, 1.10, 0.56], [0.9, 0.10, 0.66, 0.925, 0.53], [1.25, 0.12, 0.64, 0.765, 0.51],
  [1.375, 0.14, 0.635, 0.725, 0.50], [1.8, 0.24, 0.525, 0.60, 0.36], [2.1, 0.33, 0.445, 0.50, 0.2], [2.3, 0.40, 0.425, 0.44, 0]];
const HFK = { bot: HF.map((k) => [k[0], k[1]]), belt: HF.map((k) => [k[0], k[2]]), top: HF.map((k) => [k[0], k[3]]), w: HF.map((k) => [k[0], k[4]]),
  p: [[-2.02, 2.2], [0.5, 2.4], [1.0, 2.8], [1.25, 3.2], [1.6, 3.4], [2.3, 3.4]], ridge: [[0.9, 0], [1.25, 0.022], [1.8, 0.03], [2.2, 0.02], [2.3, 0]], pL: [[0.9, 2.4], [1.3, 1.3]] };
const hyFus = (z) => ({ yBot: skey(HFK.bot, z), yBelt: skey(HFK.belt, z), yTop: skey(HFK.top, z), w: Math.max(0, skey(HFK.w, z)), p: key(HFK.p, z), rd: key(HFK.ridge, z) });
// a point [x, y] of the upper half, t degrees round from the belt line (90 = the centre line on top)
function hyFusUp(q, t) {
  const a = t * RAD, c = Math.pow(Math.max(0, Math.cos(a)), 2 / q.p), s = Math.pow(Math.max(0, Math.sin(a)), 2 / q.p);
  return [q.w * c, q.yBelt + (q.yTop - q.yBelt - q.rd) * s + q.rd * (1 - c)];
}
// the glass band of the canopy at z, as [lower, upper] angles: the base of the screen runs round in a U,
// the side glass narrows to a point behind the doors
function hyGlass(z) {
  const z1 = 0.88;
  if (z >= HY.cowl) return [90, 90];
  if (z <= HY.glassEnd) return [40, 40];
  let gb;
  if (z > z1) { const u = (z - z1) / (HY.cowl - z1); gb = 7 + 83 * (1 - Math.sqrt(Math.max(0, 1 - u * u))); } else gb = key([[HY.glassEnd, 40], [-0.2, 27], [0.3, 13], [z1, 7]], z);
  const gt = z >= HY.header ? 90 : key([[HY.glassEnd, 40], [-0.2, 45], [HY.header, 46]], z); /* the screen runs over the top; behind its head the roof is paint */
  return [gb, gt];
}
// half width of the fuselage at height y
function hyFusX(z, y) {
  const q = hyFus(z);
  if (y >= q.yTop || y <= q.yBot) return 0;
  if (y >= q.yBelt) { const s = Math.pow((y - q.yBelt) / (q.yTop - q.yBelt), q.p / 2); return q.w * Math.pow(Math.sqrt(1 - s * s), 2 / q.p); }
  const pL = key(HFK.pL, z), s = Math.pow((q.yBelt - y) / (q.yBelt - q.yBot), pL / 2);
  return q.w * Math.pow(Math.sqrt(1 - s * s), 2 / pL);
}
function hyFusSection(z, nL, nA, nB, nC) {
  const q = hyFus(z), [gb, gt] = hyGlass(z), out = [], pL = key(HFK.pL, z);
  for (let j = 0; j < nL; j++) { const a = (-90 + (90 * j) / nL) * RAD; out.push([q.w * Math.pow(Math.max(0, Math.cos(a)), 2 / pL), q.yBelt - (q.yBelt - q.yBot) * Math.pow(-Math.sin(a), 2 / pL)]); }
  for (let j = 0; j < nA; j++) out.push(hyFusUp(q, (gb * j) / nA));
  for (let j = 0; j < nB; j++) out.push(hyFusUp(q, gb + ((gt - gb) * j) / nB));
  for (let j = 0; j <= nC; j++) out.push(hyFusUp(q, gt + ((90 - gt) * j) / nC));
  out[0][0] = 0; out[out.length - 1][0] = 0;
  return out;
}
function hyFuselage(S) {
  const nL = sg(6, 3), nA = sg(8, 3), nB = sg(10, 3), nC = sg(6, 2);
  const st = stationList(-2.02, 2.3);
  for (const k of HF) st.hard(k[0]);
  for (const z of [HY.glassEnd, HY.header, 0.88, HY.cowl]) st.hard(z);
  if (!LOD) for (let k = 1; k < 6; k++) st.hard(0.88 + (HY.cowl - 0.88) * Math.sin((k * Math.PI) / 12));
  st.fill(LOD ? 0.45 : 0.1);
  const zs = st.sorted();
  zs.splice(zs.findIndex((z) => z >= HY.header - 1e-9), 0, HY.header - 1e-4); /* the screen's head: the same section twice, divided for the roof behind and for the screen ahead; nothing is drawn between the two */
  const H = zs.map((z) => hyFusSection(z, nL, nA, nB, nC));
  zs.unshift(-2.03); H.unshift(H[0].map(() => [0, 0.67])); /* closed at the tail */
  const iB = nL + nA, iC = iB + nB, glassAt = (z) => z < HY.cowl && z > HY.glassEnd;
  const G = hyShell(S, zs, H, { crease: 38, tag: (s, i) => {
    const z = (zs[s] + zs[s + 1]) / 2;
    if (zs[s + 1] - zs[s] < 1e-3) return null;
    if (i < nL) return z > 0.95 ? HT.duct : T.under;
    return i >= iB && i < iC && glassAt(z) ? GLASS : PAINT;
  } });
  if (LOD) return;
  // the cabin's lining, open where the glass is
  const ss = [], rr = [];
  zs.forEach((z, s) => { if (z > -0.7 && z < HY.cowl + 0.08) ss.push(s); });
  for (let i = 1; i < H[0].length; i++) rr.push(i);
  liner(S, G, ss, rr, (sA, sB, a) => (zs[sB] - zs[sA] < 1e-3 ? null : a >= iB && a < iC && glassAt((zs[sA] + zs[sB]) / 2) ? null : IS.suede));
  // thin black pillars between the screen and the side glass, and the line down the middle of the screen
  const pil = [];
  for (let k = 0; k <= 7; k++) { const z = lerp(1.03, HY.header - 0.002, k / 7), g = hyGlass(z), p = hyFusUp(hyFus(z), lerp(g[0], 46, Math.pow(k / 7, 0.8))); pil.push([p[0], p[1], z]); }
  for (const sd of [1, -1]) S.add(pipe(pil.map((p) => [sd * p[0], p[1], p[2]]), 0.006, 5, T.gloss), 40);
  const head = [], qh = hyFus(HY.header);
  for (let k = -8; k <= 8; k++) { const p = hyFusUp(qh, 90 - Math.abs(k) * 5.5); head.push([Math.sign(k) * p[0], p[1], HY.header]); }
  S.add(pipe(head, 0.006, 5, T.gloss), 40); /* the seal across the screen's head */
  const onF = (z, t, lift = 0.001) => { const q = hyFusUp(hyFus(z), t); return [q[0], q[1] + lift, z]; };
  const seam = (pts) => { for (const sd of [1, -1]) S.add(pipe(pts.map((q) => [sd * q[0], q[1], q[2]]), 0.003, 4, HT.duct), 40); };
  { const a = [], b = [];
    for (let t = 90; t >= 34; t -= 7) { a.push(onF(1.31, t)); b.push(onF(-0.8, t)); }
    for (let z = 1.4; z < 2.1; z += 0.1) a.push(onF(z, 34));
    for (let z = -0.9; z > -1.86; z -= 0.12) b.push(onF(z, 34));
    seam(a); seam(b); }
  { const blade = []; for (let k = 0; k <= 8; k++) blade.push(onF(1.17 - 0.012 * k, 86 - 5.5 * k, 0.007).map((v, i) => (i ? v : -v)));
    S.add(pipe(blade, 0.006, 5, T.black), 40);
    S.add(pipe([[0, hyFus(1.28).yTop + 0.004, 1.28], [-0.02, hyFus(1.2).yTop + 0.012, 1.2], blade[4]], 0.004, 4, T.black), 40); }
  const mid = [];
  for (let k = 0; k <= 6; k++) { const z = lerp(HY.cowl, HY.header, k / 6); mid.push([0, hyFus(z).yTop, z]); }
  S.add(pipe(mid, 0.005, 4, T.gloss), 40);
}

// ---- hull: the body between the wheels (side pods with their undercut) and the deck between the rear wings
const HH = {
  xS: [[-2.0, 0.58], [-1.0, 0.60], [-0.74, 0.5]],
  ySh: [[-2.0, 0.66], [-1.375, 0.72], [-0.95, 0.80], [-0.74, 0.64]],
  yLow: [[-2.0, 0.30], [-1.0, 0.27], [-0.74, 0.27]],
  xT: [[-2.0, 0.52], [-0.74, 0.42]],
  yF: [[-2.0, 0.30], [-1.55, 0.09], [-0.74, 0.085]],
};
function hyHullSection(z) {
  const xS = skey(HH.xS, z), ySh = skey(HH.ySh, z), yLow = Math.min(skey(HH.yLow, z), ySh - 0.12), xT = Math.min(skey(HH.xT, z), xS - 0.06), yF = Math.min(skey(HH.yF, z), yLow - 0.03);
  const bx = (f) => xS - 0.05 * sq(1 - f) - 0.03 * f * f, y0 = yLow + 0.022, y1 = ySh - 0.02;
  const out = [[0, yF], [xT * 0.6, yF], [xT, yF], [xT, yLow - 0.015], [bx(0) - 0.012, yLow]];
  for (let j = 0; j <= 5; j++) out.push([bx(j / 5), lerp(y0, y1, j / 5)]);
  const xa = xS - 0.1, cab = clamp((z + 0.76) / 0.04, 0, 1), xv = Math.min(cab ? Math.max(0.36, hyFusX(z, ySh - 0.06) - 0.012) : 0.36, xa - 0.05), yIn = lerp(ySh - 0.06, 0.097, cab);
  out.push([xS - 0.042, ySh - 0.003], [xa, ySh + 0.02]);
  for (let j = 1; j <= 3; j++) { const f = j / 3, e = f * f * (3 - 2 * f); out.push([lerp(xa, xv, f), ySh + 0.02 - 0.08 * e]); }
  out.push([xv, yIn], [0, yIn]); /* beside the cabin the deck stops at the fuselage and turns down, so that nothing crosses the cabin */
  return out;
}
function hyHull(S) {
  const st = stationList(-2.0, -0.74);
  for (const k of [...HH.xS, ...HH.ySh, ...HH.yLow, ...HH.xT, ...HH.yF]) st.hard(k[0]);
  st.fill(LOD ? 0.5 : 0.11);
  const zs = st.sorted(), H = zs.map(hyHullSection);
  zs.unshift(-2.004); H.unshift(H[0].map(([x, y]) => [x * 0.02, y]));
  zs.push(-0.72); H.push(H[H.length - 1].map(([x, y]) => [Math.min(x, 0.42), y]));
  const last = zs.length - 2;
  shell(S, zs, H, { crease: 42, tag: (s, i) => {
    const z = (zs[s] + zs[s + 1]) / 2;
    if (s === 0) return T.gloss;
    if (s === last) return HT.duct;
    if (i < 2) return z < -1.5 ? HT.carbon : T.under;
    if (i === 2) return z > 0.62 || z < -0.74 ? HT.duct : HT.carbon;
    if (i >= 15 && z > -0.76) return null; /* open toward the cabin, whose lining covers it */
    return PAINT;
  } });
}

// ---- side bodies: one skin a side from the tail to the prow: the rear haunch, the door with its crease and
// undercut, the front wing. A closed tube along the car; both wheels' wells are let into it from below.
const HY_P = 2.4;
const HS = { z0: -2.0, z1: 2.27, zt: 1.85, xcT: 0.82,
  xo: [[-2.0, 0.935], [-1.88, 0.98], [-1.375, 1.0], [-0.95, 0.995], [-0.5, 0.968], [0.0, 0.955], [0.5, 0.96], [0.95, 0.988], [1.375, 1.0], [1.85, 0.985]],
  xi: [[-2.0, 0.60], [-1.375, 0.575], [-1.0, 0.59], [-0.8, 0.40], [0.85, 0.40], [1.1, 0.565], [1.375, 0.565], [1.85, 0.585]],
  yT: [[-2.0, 0.745], [-1.8, 0.81], [-1.5, 0.875], [-1.3, 0.89], [-1.0, 0.885], [-0.7, 0.868], [-0.3, 0.83], [0.1, 0.79], [0.5, 0.768], [0.9, 0.772], [1.2, 0.788], [1.42, 0.79], [1.7, 0.75], [1.98, 0.63], [2.15, 0.53], [2.27, 0.43]],
  cr: [[-2.0, 0.14], [-0.9, 0.14], [-0.5, 0.09], [0.6, 0.08], [1.0, 0.1], [1.2, 0.13], [1.98, 0.13], [2.27, 0.08]],
  yI: [[-2.0, 0.22], [-0.95, 0.22], [-0.8, 0.12], [0.9, 0.12], [0.98, 0.22], [2.27, 0.26]],
  yL: [[-2.0, 0.46], [-1.74, 0.3], [-1.0, 0.27], [-0.9, 0.2], [-0.78, 0.11], [0.3, 0.11], [0.7, 0.2], [0.9, 0.45], [0.99, 0.585], [1.6, 0.585], [1.7, 0.335], [2.27, 0.385]],
  yC: [[-1.0, 0.36], [-0.6, 0.42], [0.0, 0.5], [0.6, 0.57], [1.0, 0.61]],
  tU: [[-1.0, 0], [-0.6, 0.012], [0.3, 0.02], [0.9, 0.012], [1.0, 0]],
  tL: [[-1.0, 0.012], [-0.75, 0.02], [-0.3, 0.09], [0.3, 0.17], [0.8, 0.2], [0.95, 0.1], [1.0, 0.012]] };
// the section at z: xi..xo across, crest yT with a crown cr deep, outer skin down to yL, inner wall down to yI;
// tl tilts the crown down to the canopy's belt beside the cabin; below the crease yC the flank draws in by tL
const hySide = (z) => {
  const K = HS, u = clamp((z - K.zt) / (K.z1 - K.zt), 0, 1), e = Math.pow(1 - Math.pow(u, 2.2), 1 / 2.2), F = hyFus(z);
  const cab = clamp((z + 0.95) / 0.15, 0, 1) * clamp((1.25 - z) / 0.3, 0, 1), sm = cab * cab * (3 - 2 * cab);
  const yT = skey(K.yT, z), cr = key(K.cr, z), xiK = Math.max(key(K.xi, z), F.w + 0.004 - 0.3 * (1 - sm));
  return { xo: K.xcT + (skey(K.xo, z) - K.xcT) * e, xi: K.xcT - (K.xcT - xiK) * e, yT, cr, yL: key(K.yL, z), yI: key(K.yI, z),
    tl: (yT - cr - F.yBelt) * sm, yC: key(K.yC, z), tU: key(K.tU, z), tL: key(K.tL, z) };
};
const hyFront = hySide;
// the outer skin's x at height y, below the shoulder
const hyFlankX = (q, y) => {
  const ySh = q.yT - q.cr, H = Math.max(1e-4, ySh - q.yL), f = clamp((ySh - y) / H, 0, 1), fc = clamp((ySh - q.yC) / H, 0.15, 0.85);
  if (f <= fc) return q.xo - q.tU * Math.pow(f / fc, 1.6);
  return q.xo - q.tU - (q.tL - q.tU) * (1 - Math.pow(1 - (f - fc) / (1 - fc), 2.4));
};
const hyPSurfX = (q, y) => { const ySh = q.yT - q.cr, xc = (q.xi + q.xo) / 2, hw = (q.xo - q.xi) / 2; if (y <= ySh) return hyFlankX(q, y); const s = Math.pow(Math.min(1, (y - ySh) / q.cr), HY_P / 2); return xc + hw * Math.pow(Math.sqrt(Math.max(0, 1 - s * s)), 2 / HY_P); };
const hyPTopY = (q, x) => { const xc = (q.xi + q.xo) / 2, hw = (q.xo - q.xi) / 2, c = Math.pow(Math.min(1, Math.abs(x - xc) / hw), HY_P / 2); return q.yT - q.cr + q.cr * Math.pow(Math.sqrt(Math.max(0, 1 - c * c)), 2 / HY_P) - q.tl * clamp((q.xo - x) / (2 * hw), 0, 1); };
function hySideBody(S, sd) {
  const rT = HY.r, Ra = rT + HY.gap, Rw = Ra + 0.025, nArc = sg(14, 5), nW = LOD ? 2 : 8, p = HY_P, K = HS;
  const st = stationList(K.z0, K.z1);
  st.hard(K.z0); st.hard(K.z1); st.hard(K.zt);
  for (const zAx of [HY.zF, HY.zR]) { st.arch(zAx, Ra, sg(12, 4)); st.hard(zAx - Rw - 0.012); st.hard(zAx + Rw + 0.012); }
  for (const u of [0.3, 0.55, 0.75, 0.88, 0.95, 0.985]) st.hard(lerp(K.zt, K.z1, u));
  st.fill(LOD ? 0.35 : 0.07);
  const zs = st.sorted(), iE = 2 + nArc + nW;
  const rings = zs.map((z) => {
    const q = hySide(z), dF = z - HY.zF, dR = z - HY.zR, d = Math.abs(dF) < Math.abs(dR) ? dF : dR;
    const xc = (q.xi + q.xo) / 2, hw = Math.max(1e-4, (q.xo - q.xi) / 2), ySh = q.yT - q.cr, k = clamp(hw / 0.2, 0, 1);
    const yE = Math.min(Math.max(q.yL, archY(d, Ra, rT)), q.yT - 0.012);
    const well = Math.abs(d) < Rw ? rT + Math.sqrt(Rw * Rw - d * d) : -1, yW = Math.max(yE, Math.min(well, q.yT - 0.03)), yI = Math.min(q.yI, yW);
    const lean = 0.03 * k, pts = [], put = (x, y) => pts.push([sd * x, y, z]);
    put(q.xi + lean, yI); put(q.xi + lean * 0.4, (yI + ySh - q.tl) / 2);
    const t1 = yE > ySh ? Math.asin(Math.pow(Math.min(1, (yE - ySh) / q.cr), p / 2)) : 0;
    let xe = q.xo, ye = ySh;
    for (let j = 0; j <= nArc; j++) {
      const a = Math.PI + (t1 - Math.PI) * (j / nArc), c = Math.cos(a), s = Math.max(0, Math.sin(a));
      xe = xc + hw * Math.sign(c) * Math.pow(Math.abs(c), 2 / p); ye = ySh + q.cr * Math.pow(s, 2 / p) - q.tl * clamp((q.xo - xe) / (2 * hw), 0, 1);
      put(xe, ye);
    }
    if (yE < ySh - 1e-6) {
      const H = ySh - q.yL, fc = clamp((ySh - q.yC) / Math.max(1e-4, H), 0.15, 0.85);
      const fs = LOD ? [0.5, 1] : [0.45 * fc, 0.85 * fc, fc - 0.012, fc + 0.012, fc + 0.2 * (1 - fc), fc + 0.45 * (1 - fc), fc + 0.75 * (1 - fc), 1];
      for (const f of fs) { ye = Math.max(yE, ySh - f * H); xe = q.xo - (q.xo - hyFlankX(q, ye)) * k; put(xe, ye); }
    } else for (let j = 0; j < nW; j++) put(xe, ye);
    put(xe - 0.028 * k, ye); put(xe - 0.034 * k, Math.min(yW, ye + 0.012)); put(xe - 0.10 * k, yW); put(q.xi + lean + 0.035 * k, yW); put(q.xi + lean + 0.035 * k, yI);
    return pts;
  });
  S.add(loft(rings, { tag: (s, i) => { const z = (zs[s] + zs[s + 1]) / 2; return i < iE ? (i >= iE - 1 && z > -0.8 && z < 0.62 ? HT.carbon : PAINT) : i === iE ? T.black : T.under; }, capA: PAINT, capB: PAINT }), 50);
  return zs;
}
// a flat bar swept along a path [z, y, width] in a plane x = const: the wing's swan-neck mounts
function hySweep(path, x0, x1, tag) {
  const rings = path.map(([z, y, w], i) => {
    const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)], t = norm([0, b[1] - a[1], b[0] - a[0]]), n = [0, t[2] * (w / 2), -t[1] * (w / 2)];
    return [[x0, y - n[1], z - n[2]], [x1, y - n[1], z - n[2]], [x1, y + n[1], z + n[2]], [x0, y + n[1], z + n[2]]];
  });
  return loft(rings, { def: tag, capA: tag, capB: tag });
}

// ---- wheel: polished disc with five big round holes, a deep rim, grooved tyre; drilled brake disc and caliper behind
function hyWheel(S, x, z, r, w, side, calAt) {
  const n = sg(44, 12), o2 = w / 2, rimR = r * 0.835, W = wheelSoup(S, x, r, z);
  const at = (rho, ph, a) => [x + side * a, r + rho * Math.sin(ph), z + rho * Math.cos(ph)];
  if (LOD) {
    const prof = [[0, o2 - 0.05], [rimR - 0.02, o2 - 0.04], [rimR, o2 - 0.006], [r - 0.02, o2], [r, o2 - 0.04], [r, -o2 + 0.04], [r - 0.02, -o2], [0, -o2]];
    W.add(lathe(prof, x, r, z, side, n, (p) => (p < 2 ? HT.silver : p === 6 ? T.under : T.tyre)), 50);
    S.wheels.push({ x, y: r, z, radius: r, width: w });
    return;
  }
  const Rf = rimR - 0.026, aF = o2 - 0.045, aB = -o2 + 0.03;
  // one closed turning: the cavity behind the disc, the barrel, the rim's lip, the tyre with three grooves, the back
  const prof = [[0, aB], [Rf, aB], [Rf, aF], [rimR - 0.012, o2 - 0.03], [rimR - 0.003, o2 - 0.008], [rimR + 0.005, o2 - 0.002], [rimR + 0.014, o2 - 0.006],
    [lerp(rimR, r, 0.5), o2 + 0.005], [r - 0.022, o2 - 0.006], [r - 0.005, o2 - 0.022], [r, o2 - 0.05]];
  const tags = [T.under, HT.barrel, HT.polish, HT.polish, HT.polish, HT.polish, T.tyreWall, T.tyreWall, T.tyreWall, T.tyre];
  for (const g of [0.055, 0, -0.055]) { prof.push([r, g + 0.008], [r - 0.006, g + 0.005], [r - 0.006, g - 0.005], [r, g - 0.008]); tags.push(T.tyre, T.gap, T.gap, T.gap); }
  prof.push([r, -o2 + 0.05], [r - 0.02, -o2 + 0.008], [rimR, -o2], [0, -o2]); tags.push(T.tyre, T.tyre, T.tyreWall, T.under);
  W.add(lathe(prof, x, r, z, side, n, (p) => tags[p]), 42);
  // the disc: five sectors, each a hole with a rounded edge; the metal between a hole and its sector's outline is filled along rays from the hole's centre
  const Rh = 0.05, rc = 0.17, hsp = 0.008, af = (rho) => aF - 0.028 * (1 - sq(rho / Rf)), N = 30, face = [], walls = [];
  const P3 = (u, v, da) => { const rho = Math.hypot(u, v); return at(rho, Math.atan2(v, u), af(rho) + da); };
  for (let k = 0; k < 5; k++) {
    const pk = (2 * Math.PI * k) / 5 + Math.PI / 2, cu = rc * Math.cos(pk), cv = rc * Math.sin(pk), dirs = [];
    for (let j = 0; j < N; j++) dirs.push((2 * Math.PI * j) / N);
    for (const [rho, da] of [[Rf, 1], [Rf, -1], [Rh, 1], [Rh, -1]]) { const a = pk + (da * Math.PI) / 5; let d = Math.atan2(rho * Math.sin(a) - cv, rho * Math.cos(a) - cu) - pk; d = ((d % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI); dirs.push(d); }
    dirs.sort((a, b) => a - b);
    const ring = dirs.map((psi) => {
      const ang = pk + psi, dx = Math.cos(ang), dy = Math.sin(ang), b = cu * dx + cv * dy, c2 = cu * cu + cv * cv;
      let t = -b + Math.sqrt(b * b - (c2 - Rf * Rf));
      const di = b * b - (c2 - Rh * Rh);
      if (di > 0 && b < 0) t = Math.min(t, -b - Math.sqrt(di));
      for (const da of [1, -1]) { const th = pk + (da * Math.PI) / 5, nx = -Math.sin(th), ny = Math.cos(th), den = dx * nx + dy * ny; if (Math.abs(den) < 1e-9) continue; const tt = -(cu * nx + cv * ny) / den; if (tt > 1e-6 && (cu + tt * dx) * Math.cos(th) + (cv + tt * dy) * Math.sin(th) > 0) t = Math.min(t, tt); }
      let ti = Math.min(-b + Math.sqrt(b * b - (c2 - sq(Rf - 0.012))), b < 0 && b * b - (c2 - sq(Rh + 0.026)) > 0 ? -b - Math.sqrt(b * b - (c2 - sq(Rh + 0.026))) : 9);
      for (const da of [1, -1]) { const th = pk + (da * Math.PI) / 5, nx = -Math.sin(th), ny = Math.cos(th), den = dx * nx + dy * ny; if (Math.abs(den) < 1e-9) continue; const tt = (-da * hsp - (cu * nx + cv * ny)) / den; if (tt > 1e-6) ti = Math.min(ti, tt); }
      const re = Math.pow(Math.pow(ti, -8) + Math.pow(0.092, -8), -1 / 8), rm = Math.min(re + 0.012, (re + t) / 2), Q = (q, da) => P3(cu + q * dx, cv + q * dy, da);
      return [Q(t, 0), Q(rm, 0), Q(re, -0.006), Q(re, -0.03)];
    });
    for (let j = 0; j < ring.length; j++) {
      const A = ring[j], B = ring[(j + 1) % ring.length];
      face.push(mk(A[0], B[0], B[1], HT.silver), mk(A[0], B[1], A[1], HT.silver), mk(A[1], B[1], B[2], HT.silver), mk(A[1], B[2], A[2], HT.silver));
      walls.push(mk(A[2], B[2], B[3], HT.silver), mk(A[2], B[3], A[3], HT.silver));
    }
    flip(orientAway(walls.slice(-ring.length * 2), P3(cu, cv, -0.02))); /* the holes' walls face their own middles */
  }
  W.add([...orientDir(face, [side, 0, 0]), ...walls], 40);
  // hub, cap and nuts
  const a1 = aF - 0.028;
  W.add(lathe([[0, a1 + 0.014], [0.02, a1 + 0.014], [0.032, a1 + 0.008], [0.046, a1 + 0.004], [Rh + 0.004, af(Rh) + 0.001], [Rh + 0.004, af(Rh) - 0.03]], x, r, z, side, 20, (p) => (p === 0 ? HT.barrel : HT.silver)), 40);
  for (let k = 0; k < 5; k++) { const ph = (2 * Math.PI * (k + 0.5)) / 5 + Math.PI / 2; W.add(tube(at(0.046, ph, a1 - 0.004), at(0.046, ph, a1 + 0.009), 0.0065, 0.0055, 6, C.chrome), 40); }
  // brake disc with its drillings, turning with the wheel
  const a0 = aF - 0.085, Rd = 0.215;
  W.add(lathe([[0.085, a0], [0.085, a0 + 0.022], [Rd, a0 + 0.022], [Rd, a0]], x, r, z, side, 30, (p) => (p === 3 ? null : C.disc), true), 30);
  W.add(lathe([[0, a0 + 0.05], [0.062, a0 + 0.05], [0.082, a0 + 0.022]], x, r, z, side, 16, () => HT.barrel), 40);
  const dots = [];
  for (let q = 0; q < 3; q++) for (let k = 0; k < 18; k++) dots.push(...disc(at(0.112 + q * 0.036, (2 * Math.PI * (k + q * 0.33)) / 18, a0 + 0.0235), [side, 0, 0], 0.0055, 5, HT.drill));
  W.add(dots, 30);
  // caliper: with the body, or the wheel's `hub` when the car is taken apart
  const Hs = SPLIT ? (SPLIT.wheels[SPLIT.wheels.length - 1].hub = new Soup()) : S, rings = [];
  for (let k = 0; k <= 8; k++) {
    const ph = (calAt - 36 + 9 * k) * RAD, e = k === 0 || k === 8 ? 0.014 : 0;
    rings.push([[0.115 + e, a0 - 0.022], [0.236 - e, a0 - 0.022], [0.242 - e, a0 + 0.02], [0.232 - e, a0 + 0.054], [0.115 + e, a0 + 0.054]].map(([rho, a]) => at(rho, ph, a)));
  }
  Hs.add(loft(rings, { def: HT.caliper, capA: HT.caliper, capB: HT.caliper }), 50);
  S.wheels.push({ x, y: r, z, radius: r, width: w });
}

// ---- nose: the valleys between the nose and the front wings, the intakes under them, the splitter, the light strips
function hyFrontEnd(S, fz) {
  const zf = 2.03, base = [[0.92, 0.71], [1.15, 0.675], [1.375, 0.625], [1.75, 0.535], [2.05, 0.46]];
  const xsn = LOD ? [0.16, 0.38, 0.6] : [0.16, 0.22, 0.3, 0.38, 0.46, 0.52, 0.57, 0.62, 0.67];
  const noseZ = (x) => { let a = 0.9, b = 2.3; for (let i = 0; i < 24; i++) { const m = (a + b) / 2; if (hyFus(m).w > x) a = m; else b = m; } return (a + b) / 2; };
  for (const sd of [1, -1]) {
    const rings = xsn.map((x) => {
      const f = x / 0.6, yb = 0.13 + 0.31 * f, top = (z) => { const q = hySide(z); return Math.min(key(base, z) + 0.05 * f + 0.09 * sq(clamp((x - 0.4) / (q.xi - 0.4), 0, 1)) * clamp((2.0 - z) / 0.3, 0, 1), q.yT - q.cr - q.tl - 0.012); }, zr = clamp(noseZ(x - 0.01), 0.92, zf - 0.02), Z = (z) => Math.max(zr, z); /* each slice starts at the fuselage's skin: nothing reaches into the cabin */
      return [[zf, yb], [zf + 0.02, top(2.05)], [Z(1.75), top(Z(1.75))], [Z(1.375), top(Z(1.375))], [Z(1.15), top(Z(1.15))], [zr, top(zr)], [zr, yb - 0.01], [Z(1.8), yb - 0.01]].map(([z, y]) => [sd * x, y, z]);
    });
    S.add(loft(rings, { tag: (s, i) => (i < 5 ? PAINT : i === 5 ? T.under : HT.duct), capA: HT.duct, capB: T.under }), 40);
    // the edge of the cheek, a lighter blade running down to the middle: with its twin, the V under the nose
    S.add(loft([0.06, 0.6].map((x) => { const yb = 0.13 + (0.31 * x) / 0.6; return [[zf + 0.03, yb - 0.008], [zf + 0.03, yb + 0.008], [zf - 0.16, yb + 0.008], [zf - 0.16, yb - 0.008]].map(([z, y]) => [sd * x, y, z]); }), { def: HT.carbon, capA: HT.carbon, capB: HT.carbon }), 30);
    S.add(box(sd * 0.32, 0.27, 1.8, 0.56, 0.37, 0.02, HT.duct), 30); /* the dark back of the lower intake */
    // carbon under the wing's prow
    const chin = [1.775, 1.9, 1.98, 2.08, 2.16, 2.21].map((z) => { const q = hyFront(z), yt = q.yL + 0.012, wd = q.xo - q.xi, f = Math.min(1, wd / 0.3), yb = key([[1.9, 0.085], [2.21, yt - 0.05]], z); return [[q.xi + 0.05 * f, yb], [q.xo - 0.12 * f, yb], [q.xo - 0.085 * f, lerp(yb, yt, 0.45)], [q.xo - 0.04 * f, yt], [q.xi + 0.03 * f, yt]].map(([x, y]) => [sd * x, y, z]); });
    S.add(loft(chin, { tag: (s, i) => (i === 1 ? HT.carbonHi : HT.carbon), capA: HT.carbon, capB: HT.carbon }), 40);
    if (LOD) continue;
    // the slot above the cheek, the slats of the lower intake, the fence at the splitter's end
    S.add(rot(box(sd * 0.385, 0.457, zf + 0.012, 0.41, 0.03, 0.03, HT.duct), 'z', sd * Math.atan(0.05 / 0.6), [sd * 0.385, 0.457, zf]), 30);
    for (let k = 0; k < 4; k++) { /* stacked blades, each steeper than the one below: half of the M under the nose */
      const zF = zf + 0.1 - 0.03 * k, zB = zf - 0.2;
      S.add(loft([0.045, 0.64].map((x) => { const y = lerp(0.115 + 0.05 * k, [0.15, 0.23, 0.31, 0.385][k], (x - 0.045) / 0.595); return [[zF, y - 0.005], [zF, y + 0.005], [zB, y + 0.005], [zB, y - 0.005]].map(([z, yy]) => [sd * x, yy, z]); }), { def: k % 2 ? HT.carbon : HT.carbonHi, capA: HT.carbon, capB: HT.carbon }), 30);
    }
    S.add(slabX([[zf + 0.075, 0.095], [zf + 0.055, 0.31], [zf - 0.15, 0.31], [zf - 0.15, 0.095]], sd * 0.3 - 0.007, sd * 0.3 + 0.007, HT.carbonHi), 30);
    // the light strip: a dark slot round the prow and along the flank, white lamps in it
    const led = [], ln = [], lp = (x, y, z) => { led.push([sd * x, y, z]); ln.push(norm([sd * (x - HS.xcT), 0, z - 1.9])); };
    const lz = fz.filter((z) => z > HY.zF + HY.r + HY.gap + 0.05 && z < HS.z1 - 0.004);
    for (const z of lz) { const q = hySide(z), y = q.yL + 0.024; if (y < q.yT - 0.02) lp(hyPSurfX(q, y), y, z); }
    for (const z of lz.slice().reverse()) { if (z < 1.98) break; const q = hySide(z), y = q.yL + 0.024; if (y < q.yT - 0.02) lp(q.xi + q.xo - hyPSurfX(q, y), y, z); }
    if (led.length > 2) { S.add(hyRibbon(led, ln, 0.024, 0.002, HT.duct), 30); S.add(hyRibbon(led, ln, 0.007, 0.0045, HT.led), 30); }
    // three short vents on the wing's crown, behind the wheel's top
    for (let k = 0; k < 3; k++) { const z = 1.33 - k * 0.05, q = hyFront(z), x = (q.xi + q.xo) / 2 - 0.02; S.add(box(sd * x, hyPTopY(q, x) + 0.001, z, 0.11, 0.006, 0.016, HT.duct), 30); }
  }
  // splitter: a carbon blade across the nose, its front edge a shallow W
  const edge = [[0, 2.36], [0.14, 2.31], [0.4, 2.295], [0.62, 2.33], [0.95, 2.31], [1.0, 2.24]], xsp = [];
  for (const k of edge) { xsp.push(k[0]); if (k[0]) xsp.push(-k[0]); }
  xsp.sort((a, b) => a - b);
  S.add(loft(xsp.map((x) => { const z = key(edge, Math.abs(x)); return [[z, 0.068], [z - 0.035, 0.084], [1.78, 0.09], [1.78, 0.062], [z - 0.035, 0.062]].map(([zz, y]) => [x, y, zz]); }), { def: HT.carbon, capA: HT.carbon, capB: HT.carbon }), 40);
  S.add(box(0, 0.075, 1.36, 1.16, 0.02, 0.86, T.under), 30); /* floor between the front wheels */
}

// ---- flanks: the carbon panel behind each front wheel, the sill, the arrow intake ahead of each rear wheel
function hySides(S) {
  const xe = [[-0.99, 0.88], [-0.9, 0.97], [0.35, 0.97], [0.42, 0.93], [0.985, 0.93]];
  S.add(loft(xe.map(([z, x]) => [[-x, 0.062, z], [x, 0.062, z], [x, 0.092, z], [-x, 0.092, z]]), { def: HT.carbon, capA: HT.carbon, capB: HT.carbon }), 40);
  for (const sd of [1, -1]) {
    S.add(slabX([[0.985, 0.092], [0.6, 0.092], [0.64, 0.2], [0.83, 0.59], [0.985, 0.59]], sd * 0.955, sd * 0.97, HT.carbon), 30); /* the blade behind the front wheel */
    S.add(slabX([[0.99, 0.09], [0.3, 0.09], [0.3, 0.12], [0.7, 0.21], [0.9, 0.46], [0.99, 0.59]], sd * 0.5, sd * 0.76, HT.duct), 30); /* the dark hollow behind it */
    if (LOD) continue;
    S.add(box(sd * 0.9715, 0.505, 0.88, 0.004, 0.012, 0.15, L.amber), 30);
    const on = (z, y) => [sd * hyPSurfX(hySide(z), y), y, z];
    // the arrow intake ahead of the rear wheel: two dark arms lying on the skin
    for (const [z1, y1] of [[-0.7, 0.705], [-0.67, 0.415]]) {
      const z0 = -0.47, y0 = 0.545, L2 = Math.hypot(z1 - z0, y1 - y0), up = [0, (z1 - z0) / L2, -(y1 - y0) / L2], pts = [];
      for (let k = 0; k <= 5; k++) pts.push(on(lerp(z0, z1, k / 5), lerp(y0, y1, k / 5)));
      S.add(hyRibbon(pts, pts.map(() => [sd, 0, 0]), 0.062, 0.003, HT.duct, up), 30);
    }
    // door shut lines
    for (const z of [0.44, -0.4]) { const q = hySide(z), pts = []; for (let k = 0; k <= 9; k++) pts.push(on(z, lerp(q.yL + 0.01, q.yT - q.cr, k / 9))); S.add(hyRibbon(pts, pts.map(() => [sd, 0, 0]), 0.005, 0.0012, HT.duct, [0, 0, 1]), 30); }
    // mirror on a thin stalk
    S.add(pipe([[sd * 0.5, 0.76, 1.0], [sd * 0.7, 0.85, 0.99], [sd * 0.85, 0.875, 0.985]], 0.008, 6, HT.carbon), 40);
    S.add(blobZ([[0.94, 0.842, 0.912, 0.07], [0.985, 0.838, 0.916, 0.076], [1.03, 0.852, 0.904, 0.058], [1.062, 0.868, 0.89, 0.02]], 10, 3, PAINT, { cx: sd * 0.9, sub: 2, capA: C.chrome }), 50);
  }
}

// ---- tail: black panel with two round lamps, the exhaust in its polished surround, diffuser, plate
function hyTail(S) {
  const zt = -2.004;
  S.add(box(0, 0.48, zt - 0.004, 1.2, 0.36, 0.012, HT.duct), 30); /* the open back, dark */
  S.add(slabX([[zt + 0.03, 0.652], [zt - 0.075, 0.666], [zt - 0.075, 0.684], [zt + 0.03, 0.70]], -0.61, 0.61, PAINT), 30); /* a brow over it */
  S.add(slabX([[zt + 0.03, 0.30], [zt - 0.07, 0.303], [zt - 0.07, 0.32], [zt + 0.03, 0.33]], -0.61, 0.61, HT.carbonHi), 30);
  S.add(box(0, 0.405, zt - 0.009, 0.54, 0.165, 0.008, HT.carbon), 30);
  S.plate([0, 0.405, zt - 0.014], [-1, 0, 0], [0, 1, 0], 0.5, 0.125);
  // diffuser: a ramp with fins
  for (const sd of [1, -1]) {
    const xl = sd * 0.47, yl = 0.52;
    if (LOD) { S.add(box(xl, yl, zt - 0.012, 0.12, 0.12, 0.01, L.tail), 30); continue; }
    S.add(tube([xl, yl, zt + 0.02], [xl, yl, zt - 0.065], 0.074, 0.07, 20, T.gloss, { capB: HT.duct }), 45); /* lamp in its own barrel */
    S.add(pipe(circle([xl, yl, zt - 0.066], [1, 0, 0], [0, 1, 0], 0.07, 20), 0.004, 5, C.chrome, { closed: true }), 40);
    for (const y of [0.345, 0.385, 0.425, 0.615, 0.645]) S.add(box(sd * (y < 0.5 ? 0.44 : 0.36), y, zt - 0.014, y < 0.5 ? 0.32 : 0.46, 0.01, 0.02, HT.carbonHi), 30);
    S.add(disc([xl, yl, zt - 0.067], [0, 0, -1], 0.058, 20, L.tail), 30);
    S.add(disc([xl, yl, zt - 0.069], [0, 0, -1], 0.042, 16, HT.duct), 30);
    S.add(disc([xl, yl, zt - 0.071], [0, 0, -1], 0.03, 16, HT.tailHi), 30);
    // the recess in the end of the rear wing, a thin red strip across it
    S.add(box(sd * 0.765, 0.545, -2.003, 0.215, 0.13, 0.008, HT.duct), 30);
    S.add(box(sd * 0.765, 0.585, -2.009, 0.2, 0.012, 0.006, HT.tailHi), 30);
    for (const x of [0.17, 0.46]) S.add(slabX([[-1.56, 0.062], [-2.03, 0.075], [-2.05, 0.3], [-1.56, 0.092]], sd * x - 0.006, sd * x + 0.006, HT.carbonHi), 30);
    // dark outlets in the deck, either side of the spine
    S.add(blobZ([[-1.72, 0.69, 0.735, 0.06], [-1.45, 0.70, 0.775, 0.1], [-1.2, 0.72, 0.80, 0.08], [-1.05, 0.74, 0.79, 0.03]], 10, 2.6, HT.duct, { cx: sd * 0.42, sub: 2 }), 50);
  }
  if (LOD) { S.add(box(0, 0.705, -2.07, 0.13, 0.13, 0.07, HT.polish), 30); return; } /* same overall length as the full model, so the wheels sit at the same place */
  // exhaust: one large pipe in a polished three-opening surround at the end of the spine
  const ye = 0.705, hex = [[-0.215, ye], [-0.09, ye + 0.07], [0.09, ye + 0.07], [0.215, ye], [0.09, ye - 0.07], [-0.09, ye - 0.07]];
  S.add(loft([-1.95, -2.035, -2.045].map((z, i) => hex.map(([x, y]) => [i === 2 ? x * 0.94 : x, i === 2 ? ye + (y - ye) * 0.9 : y, z])), { def: HT.polish, capA: HT.polish, capB: HT.polish }), 35);
  S.add(tube([0, ye, -2.0], [0, ye, -2.1], 0.064, 0.064, 24, HT.polish, { caps: false }), 50);
  S.add(pipe(circle([0, ye, -2.1], [1, 0, 0], [0, 1, 0], 0.061, 24), 0.005, 6, HT.polish, { closed: true }), 50);
  S.add(disc([0, ye, -2.075], [0, 0, -1], 0.06, 24, HT.duct), 30);
  for (const sd of [1, -1]) S.add(orientDir([mk([sd * 0.084, ye + 0.043, -2.0462], [sd * 0.084, ye - 0.043, -2.0462], [sd * 0.172, ye, -2.0462], HT.duct)], [0, 0, -1]), 30);
  S.add(orientDir([mk([-0.035, 0.3, zt - 0.011], [0.035, 0.3, zt - 0.011], [0, 0.255, zt - 0.011], L.tail)], [0, 0, -1]), 30); /* fog lamp under the plate */
}

// ---- wing on two struts, the fin along the spine, the roof scoop
function hyWing(S) {
  const foil = (z0, y0, ch) => [[0, 0], [-0.05, 0.03], [-0.2, 0.058], [-0.45, 0.077], [-0.75, 0.08], [-1, 0.072], [-1, 0.058], [-0.8, 0.032], [-0.55, 0.004], [-0.3, -0.016], [-0.1, -0.016]].map(([d, y]) => [z0 + d * ch, y0 + y * (ch / 0.34) - d * ch * 0.12]);
  S.add(slabX(foil(-1.62, 1.13, 0.36), -0.79, 0.79, PAINT), 38);
  for (const sd of [1, -1]) {
    S.add(slabX([[-1.56, 0.84], [-1.8, 0.8], [-1.93, 1.17], [-1.8, 1.16]], sd * 0.84, sd * 0.856, HT.carbon), 30); /* a raked leg under each end */
    if (LOD) continue;
    // swan necks: long blades from the back of the canopy, over the leading edge and down onto the wing's top
    S.add(loft([[0.3, -0.42, 0.98, 1.085], [0.4, -0.75, 1.0, 1.125], [0.5, -1.1, 1.04, 1.18], [0.585, -1.4, 1.115, 1.245], [0.635, -1.58, 1.19, 1.268], [0.665, -1.69, 1.2, 1.256], [0.69, -1.78, 1.21, 1.236]].map(([x, z, y0, y1]) => [[sd * (x - 0.008), y0, z], [sd * (x + 0.008), y0, z], [sd * (x + 0.005), y1, z], [sd * (x - 0.005), y1, z]]), { def: HT.carbon, capA: HT.carbon, capB: HT.carbon }), 40);
    S.add(slabX(foil(-1.66, 1.105, 0.32), sd * 0.802, sd * 0.99, HT.carbon), 38);
    S.add(slabX([[-1.52, 1.085], [-1.6, 1.02], [-2.04, 1.045], [-2.06, 1.275], [-1.9, 1.285], [-1.66, 1.215]], sd * 0.985, sd * 1.0, HT.carbon), 30);
  }
  if (LOD) return;
  // fin
  const fin = [];
  for (let k = 0; k <= 12; k++) { const z = lerp(-0.25, -1.9, k / 12), yt = hyFus(z).yTop, h = 0.012 + 0.05 * Math.sin((Math.PI * k) / 12); fin.push([[-0.006, yt - 0.02, z], [0.006, yt - 0.02, z], [0.003, yt + h, z], [-0.003, yt + h, z]]); }
  S.add(loft(fin, { def: PAINT, capA: PAINT, capB: PAINT }), 40);
  // scoop on the roof, its mouth just behind the screen's head
  const ys = (z) => hyFus(z).yTop;
  S.add(blobZ([[-0.78, ys(-0.78) - 0.02, ys(-0.78) + 0.012, 0.05], [-0.46, ys(-0.46) - 0.02, ys(-0.46) + 0.05, 0.1], [-0.14, ys(-0.14) - 0.02, ys(-0.14) + 0.058, 0.115]], 12, 2.6, PAINT, { sub: 3, capB: HT.duct }), 50);
  // aerial
  S.add(tube([0.2, hyFusUp(hyFus(0.42), 70)[1] - 0.01, 0.42], [0.2, 1.21, 0.4], 0.004, 0.002, 5, T.black), 40);
}

// ---- cabin: two fixed seats on the floor, a low dashboard with a hooded screen, the steering wheel (right-hand drive)
function hyCabin(S) {
  const xs = HY.xs, [ys, zs] = HY.seat, yFl = 0.105;
  S.anchors.seat = [-xs, ys, zs];
  S.anchors.eye = [-xs, HY.eye[0], HY.eye[1]];
  S.add(box(0, yFl - 0.01, 0.45, 1.0, 0.02, 1.7, I.floor, { faces: (f) => (f === 3 ? I.floor : null) }), 30);
  if (LOD) {
    S.add(box(0, 0.62, 1.03, 0.8, 0.26, 0.26, I.dash), 30);
    for (const x of [xs, -xs]) { S.add(box(x, 0.13, zs + 0.08, 0.4, 0.06, 0.46, IS.leather), 30); S.add(box(x, 0.45, zs - 0.3, 0.4, 0.66, 0.09, IS.leather, { rx: -0.4 }), 30); }
    return;
  }
  // dashboard, drawn in at the front to stay under the screen's rounded base
  S.add(blobZ([[0.9, 0.5, 0.745, 0.46], [0.94, 0.47, 0.76, 0.47], [1.02, 0.46, 0.758, 0.455], [1.12, 0.46, 0.75, 0.36], [1.21, 0.5, 0.745, 0.2]], 16, 5, I.dash, { sub: 2 }), 50);
  // instrument hood in front of the driver: a screen, two dial rings and needles
  const zh = 0.858;
  S.add(blobZ([[zh, 0.7, 0.785, 0.15], [0.93, 0.7, 0.79, 0.16], [1.02, 0.71, 0.785, 0.15], [1.12, 0.72, 0.765, 0.11]], 14, 3.4, I.dash, { sub: 2, cx: -xs, capA: IS.carbon }), 50);
  S.add(rbox(-xs, 0.743, zh - 0.002, 0.25, 0.006, 0.056, IS.lit, { rx: Math.PI / 2, r: 0.02, bev: 0.002 }), 40);
  for (const sd of [1, -1]) {
    const c = [-xs + sd * 0.075, 0.743, zh - 0.007];
    S.add(pipe(circle(c, [1, 0, 0], [0, 1, 0], 0.023, 14), 0.003, 4, C.alloy, { closed: true }), 40);
    S.add(box(c[0] + sd * 0.007, c[1] + 0.007, c[2], 0.022, 0.004, 0.002, IS.needle), 30);
  }
  S.add(box(-xs, 0.743, zh - 0.007, 0.045, 0.02, 0.002, lamp(0.5, 0.5, 0.48)), 30);
  // centre screen and vents on the dashboard's face
  S.add(rbox(0.03, 0.675, 0.893, 0.2, 0.012, 0.125, IS.carbon, { rx: Math.PI / 2 - 0.2, r: 0.02, bev: 0.004 }), 40);
  S.add(rbox(0.03, 0.675, 0.885, 0.178, 0.004, 0.104, IS.lit, { rx: Math.PI / 2 - 0.2, r: 0.012, bev: 0.001 }), 40);
  for (const x of [0.36, -0.43, 0.43]) S.add(rbox(x, 0.7, 0.9, 0.07, 0.012, 0.04, IS.carbon, { rx: Math.PI / 2 - 0.1, r: 0.016, bev: 0.004 }), 40);
  // console between the seats, rising into the dashboard; start button and drive selector
  S.add(blobZ([[-0.28, 0.1, 0.36, 0.07], [0.3, 0.1, 0.34, 0.07], [0.7, 0.1, 0.42, 0.066], [0.93, 0.1, 0.62, 0.06]], 10, 6, I.dark, { sub: 2 }), 50);
  S.add(rbox(0, 0.352, 0.36, 0.1, 0.012, 0.3, IS.carbon, { rx: -0.03, r: 0.02, bev: 0.004 }), 40);
  S.add(tube([0, 0.352, 0.28], [0, 0.366, 0.28], 0.018, 0.016, 12, IS.needle), 45);
  S.add(rbox(0, 0.374, 0.43, 0.04, 0.032, 0.07, C.alloy, { r: 0.014, bev: 0.012 }), 45);
  // seats: thin pads on the floor, coloured centre panels, high bolsters, headrest in one piece with the back
  const sn = Math.sin(0.4), cs = Math.cos(0.4), zc = zs + 0.08, back = (d) => [ys + d * cs, zc - 0.26 - d * sn];
  for (const x of [xs, -xs]) {
    S.add(rbox(x, ys - 0.02, zc, 0.24, 0.05, 0.46, IS.accent, { rx: -0.06, r: 0.04, bev: 0.02 }), 55);
    for (const s of [1, -1]) S.add(rbox(x + s * 0.155, ys + 0.01, zc, 0.085, 0.11, 0.44, IS.leather, { rx: -0.06, r: 0.035, bev: 0.035 }), 55);
    const [yb, zb] = back(0.3), [yh, zh2] = back(0.67);
    S.add(rbox(x, yb, zb, 0.24, 0.6, 0.08, IS.accent, { rx: -0.4, r: 0.04, bev: 0.04 }), 55);
    for (const s of [1, -1]) S.add(rbox(x + s * 0.155, yb, zb + 0.02, 0.085, 0.58, 0.12, IS.leather, { rx: -0.4, r: 0.035, bev: 0.05, top: [1, 0.7] }), 55);
    S.add(rbox(x, yh, zh2 + 0.012, 0.21, 0.2, 0.08, IS.leather, { rx: -0.25, r: 0.04, bev: 0.04 }), 55);
    S.add(rbox(x, yb + 0.05, zb - 0.05, 0.4, 0.72, 0.045, IS.carbon, { rx: -0.4, r: 0.05, bev: 0.02, top: [0.72, 1] }), 55);
  }
  // the wall behind the seats follows the fuselage's section
  { const zb = -0.34, hs = hyFusSection(zb, 6, 6, 4, 4), ring = fullRing(hs, zb), cen = [0, 0.6, zb], wall = [];
    for (let i = 0; i < ring.length; i++) { const a = lerp3(cen, ring[i], 0.985), b = lerp3(cen, ring[(i + 1) % ring.length], 0.985); wall.push(mk(cen, a, b, I.dark)); }
    S.add(orientDir(wall, [0, 0, 1]), 30);
    S.add(orientDir(move(wall, 0, 0, -0.004).map((t) => mk(t.a, t.b, t.c, IS.carbon)), [0, 0, -1]), 30); }
  // steering wheel on its column. Built flat about its own axis, then tilted into place;
  // when the player's car is assembled it goes to its own soup so that it can turn.
  const c = [-xs, HY.eye[0] - 0.285, HY.eye[1] + 0.52], n = norm([0, 0.36, -1]), Rw = 0.165, flat = -Rw * 0.84, w = [];
  const rim = [];
  for (let k = 0; k < 28; k++) { const a = (2 * Math.PI * k) / 28; rim.push([Rw * Math.sin(a), 0, Math.max(flat, Rw * Math.cos(a))]); }
  w.push(...pipe(rim, 0.0165, 8, IS.suede, { closed: true }));
  w.push(...tube([-0.014, 0, Rw], [0.014, 0, Rw], 0.0178, 0.0178, 8, IS.accent, { caps: false })); /* mark at twelve o'clock */
  for (const sd of [1, -1]) {
    w.push(...box(sd * 0.1, -0.006, 0.004, 0.12, 0.012, 0.04, IS.carbon, { top: [1, 0.8] }));
    w.push(...box(sd * 0.113, -0.032, 0.03, 0.05, 0.004, 0.09, IS.carbon)); /* shift paddles */
  }
  w.push(...box(0, -0.006, (flat - 0.04) / 2, 0.034, 0.012, -flat - 0.04, C.alloyDark));
  w.push(...rbox(0, 0.002, -0.004, 0.11, 0.03, 0.09, I.dark, { r: 0.03, bev: 0.012 }));
  w.push(...disc([0, 0.0175, 0.0], [0, 1, 0], 0.012, 12, C.alloyDark));
  const tilt = Math.atan2(n[2], n[1]);
  const SW = SPLIT ? (SPLIT.steering = { S: new Soup(), pivot: c, axis: n }).S : S;
  SW.add(move(rot(w, 'x', tilt), c[0], c[1], c[2]), 50);
  S.add(tube(add3(c, mul(n, -0.012)), add3(c, mul(n, -0.3)), 0.032, 0.042, 10, I.dark), 45);
  for (const sd of [1, -1]) S.add(tube(add3(c, mul(n, -0.07)), add3(add3(c, mul(n, -0.075)), [sd * 0.14, 0.012, 0]), 0.009, 0.007, 6, IS.carbon), 40); /* stalks */
}

function buildSupercar(S) {
  hyFuselage(S);
  hyHull(S);
  let fz = [];
  for (const sd of [1, -1]) {
    fz = hySideBody(S, sd);
  }
  hyFrontEnd(S, fz);
  hySides(S);
  hyTail(S);
  hyWing(S);
  hyCabin(S);
  for (const [z, xw, w, cal] of [[HY.zF, HY.xF, HY.wF, 205], [HY.zR, HY.xR, HY.wR, -15]]) for (const sd of [1, -1]) hyWheel(S, sd * xw, z, HY.r, w, sd, cal);
  S.bodyWidth = 2.0;
}
// --------------------------------------------------------------------- api
const BUILDERS = {
  hatch: (S) => buildCar(S, { ...HATCH }),
  sedan: (S) => buildCar(S, { ...SEDAN }),
  suv: (S) => buildCar(S, { ...SUV }),
  auto: buildAuto,
  bus: buildBus,
  scooter: buildScooter,
  motorbike: buildMotorbike,
  tempo: buildTempo,
  supercar: buildSupercar,
  cruiser: buildCruiser,
};

const cache = new Map();

// Returns { paint, trim, glass, chrome, lights, interior, plate, length, width, height, wheels, anchors }
// for one kind. lod 0 = full detail, 1 = reduced (about a fifth of the triangles, same outline;
// chrome, interior and plate are null there, folded into trim).
// lod 2 = far away: only `far` is set (one part, a few hundred triangles).
// Cached: calling twice returns the same objects.
export function buildVehicleGeometry(kind, lod = 0) {
  lod = lod >= 2 ? 2 : lod ? 1 : 0;
  const id = kind + ':' + lod;
  let out = cache.get(id);
  if (out) return out;
  const b = BUILDERS[kind];
  if (!b) throw new Error(`Unknown vehicle kind: ${kind}`);
  LOD = lod ? 1 : 0;
  const S = new Soup();
  S.kind = VEHICLE_KINDS.indexOf(kind);
  try {
    b(S); out = finish(S, kind);
    if (lod === 2) {
      // the far version is cut from the reduced one, which is kept too
      if (!cache.has(kind + ':1')) cache.set(kind + ':1', out);
      const near = cache.get(kind + ':1');
      out = { paint: null, trim: null, glass: null, chrome: null, lights: null, interior: null, plate: null, far: finishFar(S, kind, S.dz),
        length: near.length, width: near.width, widthOverall: near.widthOverall, height: near.height, wheels: near.wheels, anchors: near.anchors, lod: 2 };
    }
  } finally { LOD = 0; }
  cache.set(id, out);
  return out;
}

// A vehicle for the player to drive: 'supercar' or 'motorbike'. The same model as
// buildVehicleGeometry(kind, 0), taken apart so that the wheels can spin and steer:
//   body           parts { paint, trim, glass, chrome, lights, interior, plate } (null where empty) without the road
//                  wheels and, for the car, without the steering wheel (the column stays)
//   wheels         [{ parts, hub, x, y, z, radius, width, steer }]: `parts` is that wheel with its centre at the origin
//                  and its axle along X, already the right way round for its side; put it at (x, y, z), spin it about X.
//                  `steer` is true for front wheels. `hub` (car only, else null) is the brake caliper in the same frame:
//                  it follows the steering but does not spin.
//   steeringWheel  (car only, else null) { parts, pivot: [x, y, z], axis: [x, y, z] }: geometry about the pivot,
//                  already tilted; put it at the pivot and turn it about `axis` (a unit vector along the column, toward the driver)
//   anchors        eye (driver's or rider's eye), seat, and gripL / gripR for the motorbike
//   length, width, widthOverall, height
// Cached per kind.
const PLAYER_KINDS = { supercar: true, motorbike: true, cruiser: true };
const playerCache = new Map();
export function buildPlayerVehicle(kind) {
  let out = playerCache.get(kind);
  if (out) return out;
  if (!PLAYER_KINDS[kind]) throw new Error(`No player vehicle of kind: ${kind}`);
  const full = buildVehicleGeometry(kind, 0);
  const names = ['paint', 'trim', 'glass', 'chrome', 'lights', 'interior', 'plate'];
  const tidy = (g) => { const o = {}; for (const n of names) o[n] = g[n] && g[n].attributes.position.count ? g[n] : null; return o; };
  const S = new Soup();
  S.kind = VEHICLE_KINDS.indexOf(kind);
  LOD = 0; SPLIT = { wheels: [], steering: null };
  let sp;
  try { BUILDERS[kind](S); sp = SPLIT; } finally { SPLIT = null; }
  const dz = full.wheels[0].z - S.wheels[0].z; /* the same shift along the length as the whole model */
  const about = (soup, c) => { for (const part of soup.parts) part.tris = move(part.tris, -c[0], -c[1], -c[2]); return tidy(finish(soup, kind, 0)); };
  let zMid = 0;
  for (const w of sp.wheels) zMid += w.z / sp.wheels.length;
  const wheels = sp.wheels.map((w, i) => ({
    parts: about(w.S, [w.x, w.y, w.z]), hub: w.hub ? about(w.hub, [w.x, w.y, w.z]) : null,
    x: w.x, y: w.y, z: w.z + dz, radius: S.wheels[i].radius, width: S.wheels[i].width, steer: w.z > zMid,
  }));
  const st = sp.steering;
  const steeringWheel = st ? { parts: about(st.S, st.pivot), pivot: [st.pivot[0], st.pivot[1], st.pivot[2] + dz], axis: st.axis.slice() } : null;
  const body = tidy(finish(S, kind, dz));
  const anchors = {};
  for (const [k, v] of Object.entries(full.anchors)) anchors[k] = v.slice();
  if (!anchors.eye) anchors.eye = [anchors.seat[0], anchors.seat[1] + 0.72, anchors.seat[2] + 0.14]; /* a rider sitting upright, leaning a little to the bars */
  out = { kind, body, wheels, steeringWheel, anchors, length: full.length, width: full.width, widthOverall: full.widthOverall, height: full.height };
  /* cruiser only: everything that turns with the handlebars except the front wheel, given about `pivot` (a point on the steering axis); +angle about `axis` (unit, pointing up) turns the bars to the left */
  out.fork = sp.fork ? { parts: about(sp.fork.S, sp.fork.pivot), pivot: [sp.fork.pivot[0], sp.fork.pivot[1], sp.fork.pivot[2] + dz], axis: sp.fork.axis.slice() } : null;
  playerCache.set(kind, out);
  return out;
}

// ---------------------------------------------------------------- materials
// Number plate atlas for the `plate` part (browser only). 512 x 512, one row per kind.
const PLATE_TEXT = { hatch: 'KA 01 MJ 4821', sedan: 'KA 03 NB 7354', suv: 'KA 05 MX 2290', auto: 'KA 02 AC 6178', bus: 'KA 57 F 3046', scooter: 'KA 04 JT 9163', motorbike: 'KA 51 HE 5507', tempo: 'KA 53 D 8842', supercar: 'KA 01 SC 0007', cruiser: 'KA 01 KH 1947' };
export function createPlateTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#777'; g.fillRect(0, 0, 512, 512);
  const draw = (x, y, w, h, text, yellow, twoLine) => {
    g.fillStyle = yellow ? '#f1c21a' : '#f3f3ee'; g.fillRect(x, y, w, h);
    g.strokeStyle = '#101010'; g.lineWidth = 3; g.strokeRect(x + 3.5, y + 3.5, w - 7, h - 7);
    g.fillStyle = '#101010'; g.textAlign = 'center'; g.textBaseline = 'middle';
    if (twoLine) {
      const cut = text.indexOf(' ', 4);
      g.font = '700 23px "Arial Narrow", Arial, sans-serif';
      g.fillText(text.slice(0, cut), x + w / 2, y + h * 0.31, w - 16);
      g.fillText(text.slice(cut + 1), x + w / 2, y + h * 0.71, w - 16);
    } else {
      if (!yellow) { g.fillStyle = '#1f3f9a'; g.fillRect(x + 7, y + 7, 16, h - 14); g.fillStyle = '#101010'; }
      g.font = '700 36px "Arial Narrow", Arial, sans-serif';
      g.fillText(text, x + w / 2 + (yellow ? 0 : 9), y + h / 2 + 2, w - (yellow ? 22 : 42));
    }
  };
  VEHICLE_KINDS.forEach((k, i) => {
    if (i >= 8) {
      // no row left: the ninth kind's long plate stands on end in the spare column on the right, at twice the size (uv: PLATE_EXTRA)
      if (i > 8) { if (i === 9) draw(256, 0, 128, 64, PLATE_TEXT[k], false, true); return; } /* the tenth kind: over row 0's unused two-line cell (see PLATE_UV) */
      g.save(); g.translate(512, 0); g.rotate(Math.PI / 2); g.scale(2, 2);
      draw(0, 0, 256, 64, PLATE_TEXT[k], !!PLATE_COMMERCIAL[k], false);
      g.restore();
      return;
    }
    draw(0, i * 64, 256, 64, PLATE_TEXT[k], !!PLATE_COMMERCIAL[k], false);
    draw(256, i * 64, 128, 64, PLATE_TEXT[k], !!PLATE_COMMERCIAL[k], true);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// The materials these parts are meant for, one per entry of VEHICLE_PARTS.
// `lights.userData.glow.value` is the lamp brightness: about 0.25 by day, 3 at night.
// The sky is held well down as fill light for the street; paint, glass and chrome take it at their own strength so they still mirror it.
const shiny = []; let envTex = null;
export function setVehicleEnvironment(tex) { envTex = tex; for (const m of shiny) { m.envMap = tex; m.needsUpdate = true; } }
export function createVehicleMaterials({ glow = 0.25, plateTexture = null } = {}) {
  const paint = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.34, metalness: 0.45, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 0.95 }); // metallic paint under a hard clear coat: the sky and the street show in it
  const trim = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.56, metalness: 0.15 });
  // Tinted glass you can see through. The reflection is added on top at full strength
  // (the premultiply step is removed), the cabin behind is dimmed by `opacity`.
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x06090b, roughness: 0.03, metalness: 0, ior: 1.9, envMapIntensity: 1.3, transparent: true, opacity: 0.62, premultipliedAlpha: true, depthWrite: false });
  glass.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <premultiplied_alpha_fragment>', ''); };
  glass.customProgramCacheKey = () => 'vehicleGlass';
  const chrome = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.16, metalness: 1, envMapIntensity: 1.25 });
  const lights = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.16, metalness: 0.1, envMapIntensity: 1.3 });
  lights.userData.glow = { value: glow };
  lights.onBeforeCompile = (sh) => {
    sh.uniforms.uGlow = lights.userData.glow;
    sh.fragmentShader = sh.fragmentShader.replace('uniform float opacity;', 'uniform float opacity;\nuniform float uGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += vColor.rgb * uGlow;');
  };
  lights.customProgramCacheKey = () => 'vehicleLights';
  const interior = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  const plate = new THREE.MeshStandardMaterial({ map: plateTexture || (typeof document !== 'undefined' ? createPlateTexture() : null), roughness: 0.5, metalness: 0.1 });
  // far-away vehicles: one material, the instance colour tints only the painted faces
  const far = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.2 });
  far.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float paintMask;')
      .replace('#include <color_vertex>', 'vColor = vec4( 1.0 );\n\tvColor.rgb *= color;\n\t#ifdef USE_INSTANCING_COLOR\n\tvColor.rgb *= mix( vec3( 1.0 ), instanceColor.rgb, paintMask );\n\t#endif');
  };
  far.customProgramCacheKey = () => 'vehicleFar';
  const set = { paint, trim, glass, chrome, lights, interior, plate, far }; shiny.push(paint, glass, chrome); if (envTex) for (const m of [paint, glass, chrome]) m.envMap = envTex;
  return set;
}
