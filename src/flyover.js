import { THREE, Geo, Grid } from './core.js';
import { surface as texturedSurface } from './materials.js';

// Flyovers: the bridges that cross another road or a railway line, raised off the ground (which ones and how high is worked out
// by pipeline/flyovers.mjs and comes in data/flyovers.json). A raised road is an ordinary road of the city's with a height at
// every point (road.h); this file draws its deck, walls and pillars, and answers what the rider needs to know: how high the deck
// is here, and whether a spot is blocked by a wall, a ramp or a pillar.
const SLAB = 0.9, WALL = 0.9, WALL_W = 0.3, PIER = 0.85, SOLID_BELOW = 1.6; // a deck lower than SOLID_BELOW is a filled ramp, not a span

// the file: Map(road number -> { p: Float32Array [x, z ...], h: Float32Array, j, L, R, pl })
export async function loadFlyovers(stamp) {
  try { const res = await fetch('/data/flyovers.json' + (stamp ? '?v=' + stamp : '')); if (!res.ok) throw new Error(res.status + ' flyovers.json'); const j = await res.json(), m = new Map();
    for (const id in j.roads) { const r = j.roads[id]; m.set(+id, { p: Float32Array.from(r.p, (v) => v / 100), h: Float32Array.from(r.h, (v) => v / 100), j: r.j, L: r.L, R: r.R, pl: r.pl, po: r.po || r.pl.map(() => 0), w: r.w || 8, k: r.k || 0 }); } return m; }
  catch (e) { console.warn('flyovers not loaded (' + (e.message || e) + '): bridges stay flat'); return new Map(); }
}

// For the maps: the stretches of a raised road that are really up in the air (higher than 1.5 m), each a list [x, z, x, z ...],
// with the box they lie in. Worked out once per road.
export function raisedRuns(f) { if (f.runs) return f.runs; const runs = [], p = f.p, h = f.h; let cur = null, x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
  for (let i = 0; i < h.length; i++) { if (h[i] >= 1.5) { if (!cur) runs.push((cur = [])); const x = p[i * 2], z = p[i * 2 + 1]; cur.push(x, z); if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; } else cur = null; }
  f.runs = runs.filter((r) => r.length >= 4); f.bb = [x0, z0, x1, z1]; return f.runs; }

export function makeFlyovers({ scene, roads, mats, data }) {
  roads.fly = data; // Roads.add() takes the raised shape of a road from here
  const grid = new Grid(48), shown = new Map(), tmp = [];
  // cast concrete (the photographed surface the metro viaduct uses), tinted per part; a little of its own light stands in for what the
  // street throws back up, so the shaded side and the underside read as grey concrete and not as the blue of the sky
  const conc = texturedSurface('concrete034', { size: 5, macroAmt: 0.35, side: THREE.DoubleSide }); conc.vertexColors = true; conc.emissive = new THREE.Color(0x221f1b); conc.envMapIntensity = 0.45;
  const C_WALL = [0.71, 0.7, 0.67], C_SIDE = [0.6, 0.59, 0.56], C_UNDER = [0.4, 0.4, 0.39], C_PIER = [0.63, 0.62, 0.59], C_FILL = [0.55, 0.54, 0.51];

  // ---------- drawing one raised road ----------
  function build(r) {
    const p = r.p, h = r.h, n = h.length, half = r.w / 2, top = new Geo({ position: 3, normal: 3, uv: 2 }), cg = new Geo({ position: 3, normal: 3, uv: 2, color: 3 });
    // a flat face with the normal its own corners give (the material is two-sided, so either way round is lit rightly)
    const face = (a, b, c, d, col) => { const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2]; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l; const N = [nx, ny, nz], flat = Math.abs(ny) > 0.7, hl = Math.hypot(nx, nz) || 1, tx = -nz / hl, tz = nx / hl, uv = (q) => (flat ? [q[0], q[2]] : [q[0] * tx + q[2] * tz, q[1]]); // the texture is laid in metres: across the ground on a flat face, along and up on a wall
      cg.quad(cg.v({ position: a, normal: N, uv: uv(a), color: col }), cg.v({ position: b, normal: N, uv: uv(b), color: col }), cg.v({ position: c, normal: N, uv: uv(c), color: col }), cg.v({ position: d, normal: N, uv: uv(d), color: col })); };
    // the way the road runs at each point, and the point to its left
    const dir = new Float32Array(n * 2); for (let i = 0; i < n; i++) { const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1); let dx = p[b * 2] - p[a * 2], dz = p[b * 2 + 1] - p[a * 2 + 1]; const l = Math.hypot(dx, dz) || 1; dir[i * 2] = dx / l; dir[i * 2 + 1] = dz / l; }
    const edge = (i, side, inset = 0) => [p[i * 2] + dir[i * 2 + 1] * (half - inset) * side, p[i * 2 + 1] - dir[i * 2] * (half - inset) * side];
    const up = (i) => Math.max(h[i], h[i + 1]) > 0.02, solid = (i) => (h[i] + h[i + 1]) / 2 < SOLID_BELOW, bot = (i, k) => (solid(i) ? -0.05 : h[k] - SLAB);
    for (let i = 0; i + 1 < n; i++) { if (!up(i)) continue; const a = i, b = i + 1, la = edge(a, 1), ra = edge(a, -1), lb = edge(b, 1), rb = edge(b, -1), len = Math.hypot(p[b * 2] - p[a * 2], p[b * 2 + 1] - p[a * 2 + 1]) || 1, sl = (h[b] - h[a]) / len;
      // the carriageway
      { const nl = Math.hypot(sl, 1), N = [(-dir[a * 2] * sl) / nl, 1 / nl, (-dir[a * 2 + 1] * sl) / nl]; top.quad(top.v({ position: [la[0], h[a], la[1]], normal: N, uv: [la[0], la[1]] }), top.v({ position: [ra[0], h[a], ra[1]], normal: N, uv: [ra[0], ra[1]] }), top.v({ position: [rb[0], h[b], rb[1]], normal: N, uv: [rb[0], rb[1]] }), top.v({ position: [lb[0], h[b], lb[1]], normal: N, uv: [lb[0], lb[1]] })); }
      const ya = bot(i, a), yb = bot(i, b), fill = solid(i);
      for (const side of [1, -1]) { const flags = side > 0 ? r.L : r.R, on = flags[i] === '1', ea = side > 0 ? la : ra, eb = side > 0 ? lb : rb, ta = h[a] + (on ? WALL : 0), tb = h[b] + (on ? WALL : 0);
        face([ea[0], ya, ea[1]], [eb[0], yb, eb[1]], [eb[0], tb, eb[1]], [ea[0], ta, ea[1]], fill ? C_FILL : C_SIDE); // the outside: the edge of the slab (or the ramp's wall) and the back of the parapet
        if (on) { const ia = edge(a, side, WALL_W), ib = edge(b, side, WALL_W); face([ea[0], ta, ea[1]], [eb[0], tb, eb[1]], [ib[0], tb, ib[1]], [ia[0], ta, ia[1]], C_WALL); face([ia[0], ta, ia[1]], [ib[0], tb, ib[1]], [ib[0], h[b], ib[1]], [ia[0], h[a], ia[1]], C_WALL);
          // where the wall starts or stops, its end is closed
          if (i === 0 || flags[i - 1] !== '1' || !up(i - 1)) face([ea[0], h[a], ea[1]], [ia[0], h[a], ia[1]], [ia[0], ta, ia[1]], [ea[0], ta, ea[1]], C_WALL);
          if (i + 2 >= n || flags[i + 1] !== '1' || !up(i + 1)) face([eb[0], h[b], eb[1]], [ib[0], h[b], ib[1]], [ib[0], tb, ib[1]], [eb[0], tb, eb[1]], C_WALL); } }
      if (!fill) { face([la[0], ya, la[1]], [lb[0], yb, lb[1]], [rb[0], yb, rb[1]], [ra[0], ya, ra[1]], C_UNDER);
        // the end of a span, where the filled ramp takes over: a wall across
        if (i > 0 && up(i - 1) && solid(i - 1)) face([la[0], -0.05, la[1]], [ra[0], -0.05, ra[1]], [ra[0], ya, ra[1]], [la[0], ya, la[1]], C_FILL);
        if (i + 2 < n && up(i + 1) && solid(i + 1)) face([lb[0], -0.05, lb[1]], [rb[0], -0.05, rb[1]], [rb[0], yb, rb[1]], [lb[0], yb, lb[1]], C_FILL); } }
    // pillars: a column with a wide head under the slab
    const box = (cx, cz, dx, dz, ha, hl, y0, y1, col) => { const c = (sa, sl) => [cx + dz * ha * sa + dx * hl * sl, cz - dx * ha * sa + dz * hl * sl], q = [c(1, 1), c(1, -1), c(-1, -1), c(-1, 1)]; for (let k = 0; k < 4; k++) { const u = q[k], v = q[(k + 1) % 4]; face([u[0], y0, u[1]], [v[0], y0, v[1]], [v[0], y1, v[1]], [u[0], y1, u[1]], col); } face([q[0][0], y0, q[0][1]], [q[1][0], y0, q[1][1]], [q[2][0], y0, q[2][1]], [q[3][0], y0, q[3][1]], C_UNDER); };
    for (let k = 0; k < r.pl.length; k++) { const s = r.pl[k], of = r.po[k]; let i = 1; while (i < n - 1 && r.cum[i] < s) i++; const t = (s - r.cum[i - 1]) / (r.cum[i] - r.cum[i - 1] || 1), x = p[i * 2 - 2] + (p[i * 2] - p[i * 2 - 2]) * t, z = p[i * 2 - 1] + (p[i * 2 + 1] - p[i * 2 - 1]) * t, hh = h[i - 1] + (h[i] - h[i - 1]) * t - SLAB, dx = dir[i * 2], dz = dir[i * 2 + 1];
      const head = Math.min(0.9, Math.max(0.4, hh * 0.25)); box(x + dz * of, z - dx * of, dx, dz, Math.min(PIER, half * 0.3), 0.6, -0.05, hh - head, C_PIER); box(x, z, dx, dz, Math.max(1.2, half - 0.5), 0.8, hh - head, hh, C_PIER); }
    const g = new THREE.Group(), ox = p[0], oz = p[1]; g.position.set(ox, 0, oz);
    if (!top.empty) { const m = new THREE.Mesh(top.build(ox, oz), mats.road); m.receiveShadow = true; m.castShadow = true; g.add(m); }
    if (!cg.empty) { const m = new THREE.Mesh(cg.build(ox, oz), conc); m.receiveShadow = true; m.castShadow = true; g.add(m); }
    return g;
  }
  // roads that have just come with a tile / that no tile holds any more
  function add(list) { for (const r of list) { if (!r.h || shown.has(r.id)) continue; const g = build(r); scene.add(g); shown.set(r.id, { g, r }); for (const it of r.items) { const s = it.s, p = r.p; grid.add(it, Math.min(p[s], p[s + 2]) - 1, Math.min(p[s + 1], p[s + 3]) - 1, Math.max(p[s], p[s + 2]) + 1, Math.max(p[s + 1], p[s + 3]) + 1); } } }
  function remove(list) { for (const r of list) { const o = shown.get(r.id); if (!o) continue; shown.delete(r.id); scene.remove(o.g); o.g.traverse((m) => { if (m.geometry) m.geometry.dispose(); }); for (const it of r.items) { const s = it.s, p = r.p; grid.remove(it, Math.min(p[s], p[s + 2]) - 1, Math.min(p[s + 1], p[s + 3]) - 1, Math.max(p[s], p[s + 2]) + 1, Math.max(p[s + 1], p[s + 3]) + 1); } } }

  // ---------- questions ----------
  // every raised road whose carriageway (widened by pad) covers the spot: f(road, pieceIndex, t along the piece, distance from the middle, height, side)
  // (measured square to the piece, and only beside the piece itself: the rounded end of the next piece must not count, or a
  // spot in the middle of the road would read as against the next piece's wall and at the next piece's height)
  const each = (x, z, pad, f) => { if (!shown.size) return; for (const it of grid.near(x, z, 16 + pad, tmp)) { const r = it.r, s = it.s, p = r.p, ax = p[s], az = p[s + 1], dx = p[s + 2] - ax, dz = p[s + 3] - az, l2 = dx * dx + dz * dz; if (!l2) continue; const l = Math.sqrt(l2), al = ((x - ax) * dx + (z - az) * dz) / l; if (al < -0.5 - pad || al > l + 0.5 + pad) continue; const cr = (dx * (z - az) - dz * (x - ax)) / l, d = Math.abs(cr); if (d > r.w / 2 + pad) continue; const t = al < 0 ? 0 : al > l ? 1 : al / l, i = s >> 1; f(r, i, t, d, r.h[i] + (r.h[i + 1] - r.h[i]) * t, cr < 0 ? 1 : -1); } };
  // The deck under a wheel at (x, z) for something that is at height y: the highest one it can be standing on (it cannot be on a
  // deck that is well above it: then it is underneath). -1 when there is none.
  let best = -1; const pick = (y) => (r, i, t, d, h) => { if (h > 0.02 && h <= y + 1.2 && h > best) best = h; };
  function surface(x, z, y) { if (!shown.size) return -1; best = -1; each(x, z, 0.05, pick(y)); return best; }
  // Is a circle at (x, z), at height y, stopped by a flyover? On a deck: by its side walls. Beside or under one: by the filled
  // ramp, by a deck too low to pass under, and by the pillars.
  let hit = false;
  function solid(x, z, rad, y) { if (!shown.size) return false; hit = false;
    each(x, z, rad, (r, i, t, d, h, side) => { if (hit || h < 0.3) return;
      if (y >= h - 1.2) { if ((side > 0 ? r.L : r.R)[i] === '1' && d > r.w / 2 - WALL_W - rad) hit = true; return; }
      if (h < y + 2.9) { hit = true; return; }
      if (r.pl.length) { const s = r.cum[i] + (r.cum[i + 1] - r.cum[i]) * t, lat = d * side; for (let k = 0; k < r.pl.length; k++) if (Math.abs(r.pl[k] - s) < 0.7 + rad && Math.abs(lat - r.po[k]) < Math.min(PIER, r.w * 0.15) + rad) { hit = true; return; } } });
    return hit; }
  // is there a raised deck (higher than `min`) over or beside this spot? Trees, lamps, parked cars and walkers are kept out from under it.
  let cov = false; function covers(x, z, pad = 1.5, min = 0.6) { if (!shown.size) return false; cov = false; each(x, z, pad, (r, i, t, d, h) => { if (h >= min) cov = true; }); return cov; }
  // the height of a road at a spot roads.nearest() found on it
  const heightOn = (n) => (n && n.r.h ? n.r.h[n.s >> 1] + (n.r.h[(n.s >> 1) + 1] - n.r.h[n.s >> 1]) * n.t : 0);
  const api = { add, remove, surface, solid, covers, heightOn, shown, get count() { return shown.size; } }; roads.decks = api; return api;
}
