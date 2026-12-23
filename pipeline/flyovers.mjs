// Which of the map's bridges are flyovers, and how high every point of them is.
//
// The map says of a road only that it is a bridge and which layer it is on, never a height. A bridge that crosses another road or a
// railway line without meeting it is a flyover: it is raised so that it clears what it crosses, and comes down to the ground where
// it meets a road that is not a bridge. A bridge that crosses nothing (over a drain, a lake channel) stays flat, as it is in real
// life: the water there lies below the ground.
//
// The heights are worked out on the graph of all bridge roads at once, so a ramp that joins an elevated road meets it at the same
// height, and a road on layer 2 passes over one on layer 1.
//
// roads: [{ id, pts: Float64Array [x, z ...] metres, w, br: 0 or the layer (1..3) of a bridge, j: [pointIndex, radius ...] }]
// rails: [Float64Array] railway lines on the ground
// returns { roads: { id: { p, h, j, L, R, pl } }, stats }   p, h in centimetres; L, R: '1' where that side of a piece has a wall;
//         pl: metres along the road where a pillar stands, po: how far to the left of the middle (metres);
//         w, k: the road's width and class (for the map, which draws flyovers everywhere, also where no tile is loaded)
const LAYER_H = 6.5, STEP = 8, SLOPE = 0.075, SLOPE_MAX = 0.16, CLEAR = 5.0, G = 64;

class Heap { constructor() { this.a = []; }
  push(k, v) { const a = this.a; a.push([k, v]); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  pop() { const a = this.a, top = a[0], last = a.pop(); if (a.length) { a[0] = last; let i = 0; for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < a.length && a[l][0] < a[m][0]) m = l; if (r < a.length && a[r][0] < a[m][0]) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } } return top; }
  get size() { return this.a.length; } }

const cm = (v) => Math.round(v * 100), key = (x, z) => cm(x) + ',' + cm(z);
// where two pieces cross: [t, u] along each, or null (touching ends do not count)
function cross(ax, az, bx, bz, cx, cz, dx, dz) { const rx = bx - ax, rz = bz - az, sx = dx - cx, sz = dz - cz, den = rx * sz - rz * sx; if (Math.abs(den) < 1e-9) return null; const t = ((cx - ax) * sz - (cz - az) * sx) / den, u = ((cx - ax) * rz - (cz - az) * rx) / den; return t > 0 && t < 1 && u > 0 && u < 1 ? [t, u] : null; }

export function flyovers({ roads, rails = [] }) {
  const cand = roads.filter((r) => r.br > 0), ground = roads.filter((r) => !(r.br > 0));
  // ---- the bridge roads, with a point at least every STEP metres ----
  const ways = cand.map((r) => { const p = r.pts, out = [p[0], p[1]], at = [0];
    for (let i = 2; i < p.length; i += 2) { const ax = p[i - 2], az = p[i - 1], bx = p[i], bz = p[i + 1], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / STEP)); for (let k = 1; k <= n; k++) out.push(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n); at.push(out.length / 2 - 1); }
    return { r, p: Float64Array.from(out), at, cap: LAYER_H * Math.min(3, r.br), keys: null }; });
  // ---- the graph ----
  const nodes = new Map(), node = (k, x, z) => { let n = nodes.get(k); if (!n) nodes.set(k, (n = { k, x, z, nb: [], cap: 1e9, anchor: false, h: 0, d: 1e9, comp: -1, ways: 0 })); return n; };
  for (const w of ways) { const p = w.p, n = p.length / 2; w.nodes = []; for (let i = 0; i < n; i++) { const nd = node(key(p[i * 2], p[i * 2 + 1]), p[i * 2], p[i * 2 + 1]); nd.cap = Math.min(nd.cap, w.cap); w.nodes.push(nd); }
    for (let i = 1; i < n; i++) { const a = w.nodes[i - 1], b = w.nodes[i]; if (a === b) continue; const L = Math.hypot(a.x - b.x, a.z - b.z); a.nb.push([b, L]); b.nb.push([a, L]); } }
  // it is on the ground wherever a road that is not a bridge meets it, and at an end that leads nowhere
  for (const r of ground) { const p = r.pts; for (let i = 0; i < p.length; i += 2) { const n = nodes.get(key(p[i], p[i + 1])); if (n) n.anchor = true; } }
  for (const n of nodes.values()) if (new Set(n.nb.map((e) => e[0])).size <= 1) n.anchor = true;
  // ---- how far along the bridges each point is from the ground ----
  { const hp = new Heap(); for (const n of nodes.values()) if (n.anchor) { n.d = 0; hp.push(0, n); }
    while (hp.size) { const [d, n] = hp.pop(); if (d > n.d) continue; for (const [m, L] of n.nb) if (d + L < m.d) { m.d = d + L; hp.push(m.d, m); } } }
  // ---- stretches between anchors ----
  const comps = []; for (const s of nodes.values()) { if (s.anchor || s.comp >= 0) continue; const c = { i: comps.length, nodes: [], slope: SLOPE, need: [], raised: false }; comps.push(c); const st = [s]; s.comp = c.i; while (st.length) { const n = st.pop(); c.nodes.push(n); for (const [m] of n.nb) if (!m.anchor && m.comp < 0) { m.comp = c.i; st.push(m); } } }
  // ---- what each stretch crosses ----
  const grid = new Map(), put = (o, ax, az, bx, bz) => { for (let gx = Math.floor(Math.min(ax, bx) / G); gx <= Math.floor(Math.max(ax, bx) / G); gx++) for (let gz = Math.floor(Math.min(az, bz) / G); gz <= Math.floor(Math.max(az, bz) / G); gz++) { const k = gx + ',' + gz; let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(o); } };
  for (const r of ground) { const p = r.pts; for (let i = 0; i + 3 < p.length; i += 2) put({ ax: p[i], az: p[i + 1], bx: p[i + 2], bz: p[i + 3], w: r.w, lay: 0 }, p[i], p[i + 1], p[i + 2], p[i + 3]); }
  for (const p of rails) for (let i = 0; i + 3 < p.length; i += 2) put({ ax: p[i], az: p[i + 1], bx: p[i + 2], bz: p[i + 3], w: 4, lay: 0 }, p[i], p[i + 1], p[i + 2], p[i + 3]);
  for (const w of ways) { const p = w.p; for (let i = 0; i + 3 < p.length; i += 2) put({ ax: p[i], az: p[i + 1], bx: p[i + 2], bz: p[i + 3], w: w.r.w, lay: w.r.br, way: w, i: i / 2 }, p[i], p[i + 1], p[i + 2], p[i + 3]); }
  const near = (ax, az, bx, bz, f) => { const seen = new Set(); for (let gx = Math.floor(Math.min(ax, bx) / G); gx <= Math.floor(Math.max(ax, bx) / G); gx++) for (let gz = Math.floor(Math.min(az, bz) / G); gz <= Math.floor(Math.max(az, bz) / G); gz++) { const l = grid.get(gx + ',' + gz); if (l) for (const o of l) if (!seen.has(o)) { seen.add(o); f(o); } } };
  let nCross = 0;
  for (const w of ways) { const p = w.p; for (let i = 0; i + 3 < p.length; i += 2) { const a = w.nodes[i / 2], b = w.nodes[i / 2 + 1], ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3]; if (a.anchor && b.anchor) continue;
    near(ax, az, bx, bz, (o) => { if (o.way === w || o.lay >= w.r.br) return; const t = cross(ax, az, bx, bz, o.ax, o.az, o.bx, o.bz); if (!t) return; const L = Math.hypot(bx - ax, bz - az), d = Math.min(a.d + t[0] * L, b.d + (1 - t[0]) * L); if (d < 1.5) return; /* at a junction */
      const c = comps[(a.anchor ? b : a).comp]; c.need.push({ d, h: CLEAR + LAYER_H * o.lay, a, b, t: t[0] }); nCross++; }); } }
  // a stretch that crosses something is raised: at the usual slope if that clears everything, steeper for a short one
  for (const c of comps) { if (!c.need.length) continue; let s = SLOPE; for (const n of c.need) s = Math.max(s, n.h / n.d); c.slope = Math.min(SLOPE_MAX, s); c.raised = c.need.some((n) => Math.min(n.h, c.slope * n.d) >= 4.4); }
  // ---- heights: no higher than its layer, and no steeper than the slope from any neighbour ----
  { const hp = new Heap(); for (const n of nodes.values()) { n.h = n.anchor || !comps[n.comp].raised ? 0 : n.cap; hp.push(n.h, n); }
    while (hp.size) { const [h, n] = hp.pop(); if (h > n.h) continue; for (const [m, L] of n.nb) { if (m.anchor || !comps[m.comp].raised) continue; const v = h + comps[m.comp].slope * L; if (v < m.h) { m.h = v; hp.push(v, m); } } } }
  // round off the foot and the top of every ramp
  for (let it = 0; it < 10; it++) { const next = new Map(); for (const n of nodes.values()) { if (n.anchor || !n.h || !n.nb.length) continue; let s = 0; for (const [m] of n.nb) s += m.h; next.set(n, Math.min(n.cap, 0.5 * n.h + (0.5 * s) / n.nb.length)); } for (const [n, v] of next) n.h = v; }
  // ---- what is written: the roads with a raised part ----
  const up = ways.filter((w) => w.nodes.some((n) => n.h >= 1));
  const hAt = (w, i, t = 0) => w.nodes[i].h + (w.nodes[Math.min(i + 1, w.nodes.length - 1)].h - w.nodes[i].h) * t;
  const upSet = new Set(up);
  // is this spot on the carriageway of another raised road at about this height? (a wall is left out there: the two decks join)
  const onOther = (w, x, z, h) => { let hit = false; near(x, z, x, z, (o) => { if (hit || !o.way || o.way === w || !upSet.has(o.way)) return; const dx = o.bx - o.ax, dz = o.bz - o.az, l2 = dx * dx + dz * dz; let t = l2 ? ((x - o.ax) * dx + (z - o.az) * dz) / l2 : 0; t = Math.max(0, Math.min(1, t)); if (Math.hypot(x - o.ax - t * dx, z - o.az - t * dz) > o.w / 2 - 0.3) return; if (Math.abs(hAt(o.way, o.i, t) - h) < 1.5) hit = true; }); return hit; };
  // is this spot on a road that crosses underneath? (no pillar there)
  // (a road that runs along under the deck does not count: the pillars stand in its middle, as they do in real life)
  const onRoadBelow = (w, x, z, h, ux, uz, along = false) => { let hit = false; near(x, z, x, z, (o) => { if (hit || o.way === w) return; const dx = o.bx - o.ax, dz = o.bz - o.az, l2 = dx * dx + dz * dz; if (along && Math.abs(dx * ux + dz * uz) > 0.82 * Math.sqrt(l2)) return; let t = l2 ? ((x - o.ax) * dx + (z - o.az) * dz) / l2 : 0; t = Math.max(0, Math.min(1, t)); if (Math.hypot(x - o.ax - t * dx, z - o.az - t * dz) > o.w / 2 + 1.1) return; const oh = o.way ? hAt(o.way, o.i, t) : 0; if (oh < h - 2) hit = true; }); return hit; };
  const out = {}; let nPil = 0, nInRoad = 0, len = 0, top = 0;
  for (const w of up) { const p = w.p, n = p.length / 2, L = [], R = [], cum = [0]; for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]));
    for (let i = 0; i + 1 < n; i++) { const ax = p[i * 2], az = p[i * 2 + 1], bx = p[i * 2 + 2], bz = p[i * 2 + 3], l = Math.hypot(bx - ax, bz - az) || 1, dx = (bx - ax) / l, dz = (bz - az) / l, mx = (ax + bx) / 2, mz = (az + bz) / 2, h = hAt(w, i, 0.5), e = w.r.w / 2 - 0.12;
      const wall = (side) => (h >= 0.3 && !onOther(w, mx + dz * e * side, mz - dx * e * side, h) ? '1' : '0'); L.push(wall(1)); R.push(wall(-1)); if (h >= 0.3) len += l; top = Math.max(top, h); }
    // A pillar every 22 m or so where the deck is high enough. It stands clear of every road underneath: under the middle of
    // the deck if that is free, else to one side of it (its head still spans the deck), else a few metres on. Only where the
    // deck runs along above a road and no spot is free does it stand in that road, as the piers of an elevated road do.
    const pl = [], po = [], half = w.r.w / 2, offs = [0, half * 0.45, -half * 0.45, half - 1.3, 1.3 - half];
    for (let s = 9 + ((w.r.id * 7) % 11); s < cum[n - 1] - 4; s += 22) { let ok = -1, okOff = 0, fall = -1;
      for (const ds of [0, 5, -5, 9, -9]) { const ss = s + ds; if (ss < 2 || ss > cum[n - 1] - 2) continue; let i = 1; while (i < n - 1 && cum[i] < ss) i++; const t = (ss - cum[i - 1]) / (cum[i] - cum[i - 1] || 1), x = p[i * 2 - 2] + (p[i * 2] - p[i * 2 - 2]) * t, z = p[i * 2 - 1] + (p[i * 2 + 1] - p[i * 2 - 1]) * t, h = hAt(w, i - 1, t), sl = cum[i] - cum[i - 1] || 1, ux = (p[i * 2] - p[i * 2 - 2]) / sl, uz = (p[i * 2 + 1] - p[i * 2 - 1]) / sl; if (h < 3.2) continue;
        for (const of of offs) if (!onRoadBelow(w, x + uz * of, z - ux * of, h, ux, uz)) { ok = ss; okOff = of; break; } if (ok >= 0) break;
        if (fall < 0 && !onRoadBelow(w, x, z, h, ux, uz, true)) fall = ss; }
      if (ok < 0 && fall >= 0) { ok = fall; okOff = 0; nInRoad++; } if (ok >= 0) { pl.push(+ok.toFixed(1)); po.push(+okOff.toFixed(2)); nPil++; } }
    const idx = new Map(w.at.map((v, i) => [i, v])), j = []; for (let i = 0; i < (w.r.j || []).length; i += 2) j.push(idx.get(w.r.j[i]), w.r.j[i + 1]);
    out[w.r.id] = { p: Array.from(p, cm), h: w.nodes.map((nd) => Math.round(nd.h * 100)), j, L: L.join(''), R: R.join(''), pl, po, w: w.r.w, k: w.r.k }; }
  const stats = { bridges: cand.length, crossings: nCross, stretches: comps.length, raisedStretches: comps.filter((c) => c.raised).length, roads: up.length, km: +(len / 1000).toFixed(1), highest: +top.toFixed(1), pillarsInARoad: nInRoad, pillars: nPil, steep: comps.filter((c) => c.raised && c.slope > SLOPE + 0.001).length };
  return { roads: out, stats };
}
