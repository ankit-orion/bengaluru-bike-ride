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
  constructor(size) { this.s = size; this.m = new Map(); }
  add(item, x0, z0, x1, z1) { const s = this.s; for (let gx = Math.floor(x0 / s); gx <= Math.floor(x1 / s); gx++) for (let gz = Math.floor(z0 / s); gz <= Math.floor(z1 / s); gz++) { const k = gx * 73856093 ^ gz * 19349663; let l = this.m.get(k); if (!l) this.m.set(k, (l = [])); l.push(item); } }
  at(x, z) { const s = this.s; return this.m.get(Math.floor(x / s) * 73856093 ^ Math.floor(z / s) * 19349663) || EMPTY; }
  near(x, z, r, out = []) { const s = this.s; out.length = 0; for (let gx = Math.floor((x - r) / s); gx <= Math.floor((x + r) / s); gx++) for (let gz = Math.floor((z - r) / s); gz <= Math.floor((z + r) / s); gz++) { const l = this.m.get(gx * 73856093 ^ gz * 19349663); if (l) for (const it of l) if (!out.includes(it)) out.push(it); } return out; }
}
const EMPTY = [];

// geometry accumulator
export class Geo {
  constructor(attrs) { this.a = {}; for (const [k, n] of Object.entries(attrs)) this.a[k] = { n, d: [] }; this.idx = []; this.count = 0; }
  v(vals) { for (const k in this.a) { const src = vals[k], d = this.a[k].d; for (let i = 0; i < src.length; i++) d.push(src[i]); } return this.count++; }
  tri(a, b, c) { this.idx.push(a, b, c); }
  quad(a, b, c, d) { this.idx.push(a, b, c, a, c, d); }
  build() { const g = new THREE.BufferGeometry(); for (const k in this.a) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(this.a[k].d), this.a[k].n)); g.setIndex(this.count > 65535 ? new THREE.BufferAttribute(new Uint32Array(this.idx), 1) : new THREE.BufferAttribute(new Uint16Array(this.idx), 1)); g.computeBoundingSphere(); g.computeBoundingBox(); return g; }
  get empty() { return this.idx.length === 0; }
}
