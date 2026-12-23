import * as THREE from 'three';
export { THREE };

// steady pseudo-random numbers
export const hash = (n) => { let t = (n ^ 0x9e3779b9) >>> 0; t = Math.imul(t ^ (t >>> 16), 0x85ebca6b); t = Math.imul(t ^ (t >>> 13), 0xc2b2ae35); return ((t ^ (t >>> 16)) >>> 0) / 4294967296; };
export function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
export const wrapPi = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

export function pip(ring, x, z) { // ring: flat [x,z,...]
  let c = false; const n = ring.length;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) { const az = ring[i + 1], bz = ring[j + 1]; if ((az > z) !== (bz > z) && x < ((ring[j] - ring[i]) * (z - az)) / (bz - az) + ring[i]) c = !c; }
  return c;
}
export function segDist(px, pz, ax, az, bx, bz) { const dx = bx - ax, dz = bz - az; const l2 = dx * dx + dz * dz; let t = l2 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0; t = clamp(t, 0, 1); return Math.hypot(px - ax - t * dx, pz - az - t * dz); }

// a bucket grid for things with a bounding box in x,z
export class Grid {
  constructor(size) { this.s = size; this.m = new Map(); this.bb = [1e9, 1e9, -1e9, -1e9]; }
  add(item, x0, z0, x1, z1) { const s = this.s, bb = this.bb; if (x0 < bb[0]) bb[0] = x0; if (z0 < bb[1]) bb[1] = z0; if (x1 > bb[2]) bb[2] = x1; if (z1 > bb[3]) bb[3] = z1; for (let gx = Math.floor(x0 / s); gx <= Math.floor(x1 / s); gx++) for (let gz = Math.floor(z0 / s); gz <= Math.floor(z1 / s); gz++) { const k = gx * 73856093 ^ gz * 19349663; let l = this.m.get(k); if (!l) this.m.set(k, (l = [])); l.push(item); } }
  // take an item out again: give the same box it was added with
  remove(item, x0, z0, x1, z1) { const s = this.s; for (let gx = Math.floor(x0 / s); gx <= Math.floor(x1 / s); gx++) for (let gz = Math.floor(z0 / s); gz <= Math.floor(z1 / s); gz++) { const k = gx * 73856093 ^ gz * 19349663, l = this.m.get(k); if (!l) continue; const i = l.indexOf(item); if (i >= 0) { l[i] = l[l.length - 1]; l.pop(); if (!l.length) this.m.delete(k); } } }
  at(x, z) { const s = this.s; return this.m.get(Math.floor(x / s) * 73856093 ^ Math.floor(z / s) * 19349663) || EMPTY; }
  near(x, z, r, out = []) { const s = this.s; out.length = 0; for (let gx = Math.floor((x - r) / s); gx <= Math.floor((x + r) / s); gx++) for (let gz = Math.floor((z - r) / s); gz <= Math.floor((z + r) / s); gz++) { const l = this.m.get(gx * 73856093 ^ gz * 19349663); if (l) for (const it of l) if (!out.includes(it)) out.push(it); } return out; }
}
const EMPTY = [];

// Several grids of the same cell size seen as one: each city tile brings its own grid of buildings, trunks and so on, and
// the tile is let go by taking its grid out again. A question is put only to the grids whose things reach that far.
export class MultiGrid {
  constructor(size) { this.s = size; this.parts = []; this._t = []; }
  attach(grid) { if (grid && !this.parts.includes(grid)) this.parts.push(grid); return grid; }
  detach(grid) { const i = this.parts.indexOf(grid); if (i >= 0) this.parts.splice(i, 1); }
  at(x, z) { let one = null, many = null; for (const g of this.parts) { const bb = g.bb; if (x < bb[0] - this.s || x > bb[2] + this.s || z < bb[1] - this.s || z > bb[3] + this.s) continue; const l = g.at(x, z); if (!l.length) continue; if (!one) one = l; else { if (!many) { many = this._t; many.length = 0; for (const it of one) many.push(it); } for (const it of l) many.push(it); } } return many || one || EMPTY; }
  near(x, z, r, out = []) { out.length = 0; const s = this.s; for (const g of this.parts) { const bb = g.bb; if (x + r < bb[0] - s || x - r > bb[2] + s || z + r < bb[1] - s || z - r > bb[3] + s) continue; for (let gx = Math.floor((x - r) / s); gx <= Math.floor((x + r) / s); gx++) for (let gz = Math.floor((z - r) / s); gz <= Math.floor((z + r) / s); gz++) { const l = g.m.get(gx * 73856093 ^ gz * 19349663); if (l) for (const it of l) if (!out.includes(it)) out.push(it); } } return out; }
}

// Long jobs (laying a tile's ground, raising its buildings) are written as generators that yield now and then; run() takes one
// to its end in one go, for the places that do not mind waiting.
export const run = (gen) => { let r; while (!(r = gen.next()).done); return r.value; };

// geometry accumulator
export class Geo {
  // The numbers are kept in typed arrays that double when full, not in ordinary lists: a tile is some millions of numbers, and
  // as lists those were a few hundred megabytes of rubbish for the browser to clear away, which it did in the middle of a ride.
  // Positions stay 64-bit until build() has taken the mesh's own place off them.
  constructor(attrs) { this.a = {}; this.cap = 32; for (const [k, n] of Object.entries(attrs)) this.a[k] = { n, d: new Float64Array(n * this.cap) }; this.idx = new Uint32Array(96); this.ni = 0; this.count = 0; }
  v(vals) { if (this.count === this.cap) { this.cap *= 2; for (const k in this.a) { const A = this.a[k], d = new Float64Array(A.n * this.cap); d.set(A.d); A.d = d; } }
    const c = this.count; for (const k in this.a) { const A = this.a[k], src = vals[k], d = A.d, n = A.n, o = c * n; for (let i = 0; i < n; i++) d[o + i] = src[i]; } return this.count++; }
  room(n) { if (this.ni + n > this.idx.length) { const d = new Uint32Array(Math.max(this.idx.length * 2, this.ni + n)); d.set(this.idx); this.idx = d; } }
  tri(a, b, c) { this.room(3); const x = this.idx, i = this.ni; x[i] = a; x[i + 1] = b; x[i + 2] = c; this.ni = i + 3; }
  quad(a, b, c, d) { this.room(6); const x = this.idx, i = this.ni; x[i] = a; x[i + 1] = b; x[i + 2] = c; x[i + 3] = a; x[i + 4] = c; x[i + 5] = d; this.ni = i + 6; }
  // ox, oz: where the mesh that gets this shape will stand (its position). The points are stored from there, worked out before they
  // are cut to the 32-bit numbers a graphics card uses: far from the middle of the map those hold a place only to a few millimetres,
  // and a street drawn in whole-map numbers would tremble as the camera moves. Measured from its own square it stays exact.
  build(ox = 0, oz = 0) { const g = new THREE.BufferGeometry(), c = this.count;
    for (const k in this.a) { const A = this.a[k], len = c * A.n, d = A.d, arr = new Float32Array(len); arr.set(len === d.length ? d : d.subarray(0, len)); if (k === 'position' && (ox || oz)) for (let i = 0; i < len; i += 3) { arr[i] = d[i] - ox; arr[i + 2] = d[i + 2] - oz; } g.setAttribute(k, new THREE.BufferAttribute(arr, A.n)); }
    const ix = c > 65535 ? this.idx.slice(0, this.ni) : new Uint16Array(this.ni); if (c <= 65535) ix.set(this.idx.subarray(0, this.ni)); g.setIndex(new THREE.BufferAttribute(ix, 1));
    g.computeBoundingSphere(); g.computeBoundingBox(); return g; }
  get empty() { return this.ni === 0; }
}

// Shapes that every tile shares (a lamp post, a pipe): a tile that is let go leaves them alone and throws away only its own.
export const KEEP = new WeakSet();
export function disposeTree(obj) { obj.traverse((o) => { if (o.isInstancedMesh) o.dispose(); const g = o.geometry; if (g && !KEEP.has(g)) g.dispose(); }); }
