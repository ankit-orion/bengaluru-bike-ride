import { THREE, Grid, Geo, clamp, run } from './core.js';

// Road centre lines: lookup, names, markings, and the graph traffic drives on.
export class Roads {
  // new Roads(city) takes a whole city's roads at once (the old way); new Roads() starts empty and is given roads tile by tile with add()
  constructor(city) { this.list = []; this.byId = new Map(); this.grid = new Grid(48); this._tmp = []; this.version = 0; if (city && city.roads) this.add(city.roads.map((r, i) => (r.id === undefined ? Object.assign({ id: i }, r) : r))); }
  // Roads as a tile lists them. A road that is already here (it came with a neighbouring tile) is the same road: it is counted
  // once more and handed back. Returns this tile's roads, and in `fresh` the ones that were not here before.
  add(raw, fresh = null) {
    const out = [];
    for (const r of raw) { let o = this.byId.get(r.id);
      if (!o) { const f = this.fly ? this.fly.get(r.id) : null; /* a flyover (src/flyover.js): the same road with a point every few metres and a height at each */
        const p = f ? f.p : new Float32Array(r.p.length); if (!f) for (let k = 0; k < p.length; k++) p[k] = r.p[k] / 100; const cum = new Float32Array(p.length / 2); for (let k = 1; k < cum.length; k++) cum[k] = cum[k - 1] + Math.hypot(p[k * 2] - p[k * 2 - 2], p[k * 2 + 1] - p[k * 2 - 1]);
        o = { i: r.id, id: r.id, k: r.k, name: r.n, kn: r.kn, w: r.w, ow: r.ow, sw: r.sw, sett: r.st, lanes: r.ln, j: f ? f.j : r.j || [], p, cum, len: cum[cum.length - 1], refs: 0, li: this.list.length, items: [] }; if (f) { o.h = f.h; o.L = f.L; o.R = f.R; o.pl = f.pl; o.po = f.po; }
        for (let s = 0; s + 3 < p.length; s += 2) { const it = { r: o, s }; o.items.push(it); const ax = p[s], az = p[s + 1], bx = p[s + 2], bz = p[s + 3]; this.grid.add(it, Math.min(ax, bx) - 1, Math.min(az, bz) - 1, Math.max(ax, bx) + 1, Math.max(az, bz) + 1); }
        this.list.push(o); this.byId.set(o.id, o); if (fresh) fresh.push(o); }
      o.refs++; out.push(o); }
    this.version++; return out;
  }
  // a tile gives its roads back; one that no tile holds any more is taken out. Returns the ones taken out.
  release(roads) {
    const gone = [];
    for (const o of roads) { if (--o.refs > 0) continue; const p = o.p; for (const it of o.items) { const s = it.s, ax = p[s], az = p[s + 1], bx = p[s + 2], bz = p[s + 3]; this.grid.remove(it, Math.min(ax, bx) - 1, Math.min(az, bz) - 1, Math.max(ax, bx) + 1, Math.max(az, bz) + 1); }
      const last = this.list.pop(); if (last !== o) { this.list[o.li] = last; last.li = o.li; } this.byId.delete(o.id); o.gone = true; gone.push(o); }
    this.version++; return gone;
  }
  // the same roads seen through one tile: `list` is that tile's roads, everything else is asked of the whole city
  scope(list, inside) { const v = Object.create(this); v.list = list; v.inside = inside; return v; }
  // nearest road segment; filter(road) optional
  nearest(x, z, maxD = 40, filter = null) {
    let best = null, bd = maxD; const c = this.grid.near(x, z, maxD, this._tmp);
    for (const it of c) { const r = it.r; if (filter && !filter(r)) continue; const s = it.s, ax = r.p[s], az = r.p[s + 1], bx = r.p[s + 2], bz = r.p[s + 3]; const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz; let t = l2 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0; t = clamp(t, 0, 1); const d = Math.hypot(x - ax - t * dx, z - az - t * dz); if (d < bd) { bd = d; const l = Math.sqrt(l2) || 1; best = { r, s, t, d, dx: dx / l, dz: dz / l, px: ax + t * dx, pz: az + t * dz }; } }
    return best;
  }
  // point at distance s along road r, shifted `off` metres to the LEFT of travel
  at(r, s, off, out) {
    s = clamp(s, 0, r.len); let i = 1; const cum = r.cum; while (i < cum.length - 1 && cum[i] < s) i++;
    const ax = r.p[i * 2 - 2], az = r.p[i * 2 - 1], bx = r.p[i * 2], bz = r.p[i * 2 + 1]; const l = cum[i] - cum[i - 1] || 1; const t = (s - cum[i - 1]) / l; const dx = (bx - ax) / l, dz = (bz - az) / l;
    out.x = ax + (bx - ax) * t + dz * off; out.z = az + (bz - az) * t - dx * off; out.dx = dx; out.dz = dz; if (r.h) { const h0 = r.h[i - 1], h1 = r.h[i]; out.y = h0 + (h1 - h0) * t; out.sl = (h1 - h0) / l; } else { out.y = 0; out.sl = 0; } return out;
  }
  // painted lines and zebra crossings as one mesh per cell
  buildMarkings(city, material) { return run(this.markingSteps(city, material)); }
  *markingSteps(city, material) {
    const cell = city.meta.cell, geos = new Map(); const P = { x: 0, z: 0, dx: 0, dz: 0 }, Q = { x: 0, z: 0, dx: 0, dz: 0 };
    const inside = this.inside || null; const geoAt = (x, z) => { if (inside && !inside(x, z)) return null; const k = Math.floor((x - city.meta.x0) / cell) + ',' + Math.floor((z - city.meta.z0) / cell); let g = geos.get(k); if (!g) geos.set(k, (g = new Geo({ position: 3, normal: 3, uv: 2 }))); return g; };
    const strip = (r, s0, s1, off, wd, y = 0.02) => {
      this.at(r, s0, off, P); this.at(r, s1, off, Q); const g = geoAt(P.x, P.z); if (!g) return; const h = wd / 2; const u0 = s0 * 0.35 + off, u1 = s1 * 0.35 + off;
      const yp = y + P.y, yq = y + Q.y; /* on a flyover the paint lies on the deck */
      const a = g.v({ position: [P.x + P.dz * h, yp, P.z - P.dx * h], normal: [0, 1, 0], uv: [u0, 0] }), b = g.v({ position: [P.x - P.dz * h, yp, P.z + P.dx * h], normal: [0, 1, 0], uv: [u0, wd * 2] });
      const c = g.v({ position: [Q.x - Q.dz * h, yq, Q.z + Q.dx * h], normal: [0, 1, 0], uv: [u1, wd * 2] }), d = g.v({ position: [Q.x + Q.dz * h, yq, Q.z - Q.dx * h], normal: [0, 1, 0], uv: [u1, 0] });
      g.quad(a, b, c, d);
    };
    for (const r of this.list) { yield 'm1';
      // side streets: one solid white line that keeps a strip by the kerb for parked vehicles
      if ((r.k > 2 || r.sett) && r.k <= 5 && r.w >= 5.2 && r.len >= 14) { const jd2 = []; for (let i = 0; i < r.j.length; i += 2) jd2.push(r.cum[r.j[i]], r.j[i + 1]); const ok = (s) => { for (let i = 0; i < jd2.length; i += 2) if (Math.abs(s - jd2[i]) < jd2[i + 1] + 1.5) return false; return true; }; const off = r.w / 2 - Math.min(2.05, r.w * 0.3); for (let s = 0; s + 4 <= r.len + 0.01; s += 4) if (ok(s) && ok(s + 4)) strip(r, s, Math.min(s + 4, r.len), off, 0.12, r.sett ? 0.034 : 0.02); }
      if (r.k > 2 || r.w < 5.6 || r.sett || r.len < 14) continue;
      const jd = []; for (let i = 0; i < r.j.length; i += 2) jd.push(r.cum[r.j[i]], r.j[i + 1]);
      const clear = (s, pad = 0) => { for (let i = 0; i < jd.length; i += 2) if (Math.abs(s - jd[i]) < jd[i + 1] + pad) return false; return true; };
      const lanes = r.ow ? Math.max(1, r.lanes || Math.round(r.w / 3.4)) : 2; const offs = [];
      if (r.ow) for (let l = 1; l < lanes; l++) offs.push(-r.w / 2 + (r.w * l) / lanes); else offs.push(0);
      for (const off of offs) for (let s = 2; s + 3 < r.len; s += 7.5) if (clear(s) && clear(s + 3)) strip(r, s, s + 3, off, 0.13);
      if (r.k <= 1) for (const off of [-r.w / 2 + 0.3, r.w / 2 - 0.3]) for (let s = 0; s + 6 <= r.len + 0.01; s += 6) if (clear(s, -1) && clear(s + 6, -1)) strip(r, s, Math.min(s + 6, r.len), off, 0.1);
    }
    // zebra crossings
    yield 'm2'; const cr = city.things.crossing; const done = new Grid(8);
    for (let i = 0; i < cr.length; i += 2) {
      const x = cr[i], z = cr[i + 1]; if (done.at(x, z).length) continue; const n = this.nearest(x, z, 5, (r) => r.k <= 3); if (!n) continue; done.add(1, x - 4, z - 4, x + 4, z + 4);
      const r = n.r, g = geoAt(x, z), hw = r.w / 2 - 0.35, y = 0.022 + (r.h ? r.h[n.s >> 1] + (r.h[(n.s >> 1) + 1] - r.h[n.s >> 1]) * n.t : 0); if (!g) continue;
      for (let o = -hw; o < hw - 0.3; o += 1.0) { const cx = n.px + n.dz * (o + 0.25), cz = n.pz - n.dx * (o + 0.25); const hx = n.dx * 1.5, hz = n.dz * 1.5, wx = n.dz * 0.25, wz = -n.dx * 0.25;
        const a = g.v({ position: [cx - hx - wx, y, cz - hz - wz], normal: [0, 1, 0], uv: [o, 0] }), b = g.v({ position: [cx - hx + wx, y, cz - hz + wz], normal: [0, 1, 0], uv: [o + 0.5, 0] }), c = g.v({ position: [cx + hx + wx, y, cz + hz + wz], normal: [0, 1, 0], uv: [o + 0.5, 1.5] }), d = g.v({ position: [cx + hx - wx, y, cz + hz - wz], normal: [0, 1, 0], uv: [o, 1.5] }); g.quad(a, d, c, b); }
    }
    const out = []; for (const [k, g] of geos) { if (g.empty) continue; const [cx, cz] = k.split(',').map(Number), mx = city.meta.x0 + (cx + 0.5) * cell, mz = city.meta.z0 + (cz + 0.5) * cell; const m = new THREE.Mesh(g.build(mx, mz), material); m.position.set(mx, 0, mz); m.receiveShadow = true; m.renderOrder = 2; m.userData.cell = k; m.userData.x = mx; m.userData.z = mz; out.push(m); }
    return out;
  }
  // directed graph for vehicles (left-hand traffic)
  buildGraph() {
    const nodes = new Map(); const key = (x, z) => Math.round(x * 100) + ',' + Math.round(z * 100); const edges = [];
    const node = (x, z) => { const k = key(x, z); let n = nodes.get(k); if (!n) nodes.set(k, (n = { x, z, out: [] })); return n; };
    for (const r of this.list) {
      if (r.k > 3 || r.len < 4) continue; const n = r.p.length / 2;
      const a = node(r.p[0], r.p[1]), b = node(r.p[n * 2 - 2], r.p[n * 2 - 1]);
      const lanes = r.ow ? Math.max(1, Math.min(3, r.lanes || Math.round(r.w / 3.4))) : 1;
      const fwd = { r, dir: 1, from: a, to: b, lanes, cars: [] }; a.out.push(fwd); edges.push(fwd);
      if (!r.ow) { const back = { r, dir: -1, from: b, to: a, lanes, cars: [] }; b.out.push(back); edges.push(back); fwd.twin = back; back.twin = fwd; }
    }
    this.edges = edges; this.nodes = nodes; return edges;
  }
}
