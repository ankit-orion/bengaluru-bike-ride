import { THREE, Grid, hash, clamp, damp, run } from './core.js';
import { buildVehicleGeometry, createVehicleMaterials } from './vehicles.js';
import { makeSolid, reach } from './physics.js';

// Traffic keeps left, as in India. Vehicles near the rider are simulated on the road graph;
// parked ones are placed once along the kerbs and drawn when close.
const KIND = {
  hatch: { cap: 80, speed: 9.5, colors: [0xf2f2f0, 0xf2f2f0, 0xc9cccf, 0x8d9196, 0x24262a, 0x9a1f1f, 0x2a4f86, 0xb9a98a, 0x5e6a70] },
  sedan: { cap: 50, speed: 10, colors: [0xf2f2f0, 0xc9cccf, 0x8d9196, 0x1b1c1f, 0x2b3a55, 0x6e1c1c, 0xb7b09d] },
  suv: { cap: 50, speed: 10, colors: [0xf2f2f0, 0x1b1c1f, 0x8d9196, 0x4a4f55, 0x7a1e1e, 0x2f4a3a, 0xc9cccf] },
  auto: { cap: 70, speed: 7.8, colors: [0x1f6a2e, 0x216f31, 0x1b5f2a] },
  bus: { cap: 12, speed: 7.5, colors: [0x2f5fa8, 0x2f8a57, 0xa33a2a, 0xdedcd4] },
  scooter: { cap: 150, speed: 8.8, colors: [0xf0f0ee, 0x1c1d20, 0x8d9196, 0x9c1f24, 0x1f6f7a, 0x2d4f8f, 0xc9a227, 0x5a2d82] },
  motorbike: { cap: 110, speed: 9.6, colors: [0x1c1d20, 0x1c1d20, 0x8c1d1d, 0x22407a, 0x8d9196, 0xd9d9d6] },
  tempo: { cap: 16, speed: 7.6, colors: [0xf0f0ee, 0xd8b21c, 0xe9e6dc, 0x3f6fae] },
};
const MOVING = [['scooter', 0.27], ['motorbike', 0.21], ['auto', 0.19], ['hatch', 0.13], ['sedan', 0.07], ['suv', 0.07], ['bus', 0.04], ['tempo', 0.02]];
const pickKind = (h) => { let a = 0; for (const [k, p] of MOVING) { a += p; if (h < a) return k; } return 'hatch'; };

// Who sits where on a moving vehicle. The people themselves are the footpath's scanned models in seated clips
// (src/people.js, pipeline/people/seated.mjs): this only lists them, every frame, through people.riders.
// o: offset from the vehicle's seat anchor (x to its left, y up, z forwards); pose: a clip fitted to that seat;
// p: how often the seat is taken; helmet: how often its occupant wears one; far: drawn coarse from close up.
// r: how far away they are still drawn; open: they sit in the open air, so also on the coarse far shape of the vehicle.
const SHADOW = 1, INSIDE = 2;
const SEATS = {
  scooter: { r: 130, open: true, list: [{ pose: 'scooter', helmet: 1, flags: SHADOW }, { o: [0, 0.022, -0.32], pose: 'pillion_s', p: 0.26, helmet: 0.5, flags: SHADOW }] },
  motorbike: { r: 130, open: true, list: [{ pose: 'moto', helmet: 1, flags: SHADOW }, { o: [0, 0.023, -0.38], pose: 'pillion', p: 0.24, helmet: 0.5, flags: SHADOW }] },
  auto: { r: 80, list: [{ pose: 'autodrv' }, { o: [0.27, 0.01, -0.94], pose: 'autopass', p: 0.55 }, { o: [-0.27, 0.01, -0.94], pose: 'autopass', p: 0.3 }] },
  hatch: { r: 50, list: [{ pose: 'drive', flags: INSIDE }] },
  sedan: { r: 50, list: [{ o: [0, -0.04, 0], pose: 'drive', flags: INSIDE }] }, // lower roof: the driver sits deeper
  suv: { r: 50, list: [{ pose: 'drive_suv', flags: INSIDE }] },
  tempo: { r: 55, list: [{ pose: 'drive_tempo', flags: INSIDE }] },
  bus: { r: 60, list: [{ pose: 'drive_bus', flags: INSIDE }] },
};
// the bus's double seats: rows 0.8 m apart either side of the aisle, none beside the middle door (see buildBus in vehicles.js)
for (let z = -5.1; z < 3.9; z += 0.8) for (const sd of [1, -1]) { if (sd > 0 && z > -1.7 && z < 0.25) continue; for (const dx of [0.2, -0.2]) SEATS.bus.list.push({ o: [sd * (0.74 + dx) + 0.72, -0.055, z + 0.165 - 4.55], pose: 'sit', p: 0.2, flags: INSIDE, far: true }); }

export function buildTraffic({ scene, roads, ground, city, W }) {
  // The road graph grows and shrinks with the city: roads arrive and leave tile by tile (addRoads / removeRoads below).
  let edges = []; const byRoad = new Map(), nodes = new Map(), nkey = (x, z) => Math.round(x * 100) + ',' + Math.round(z * 100);
  const node = (x, z) => { const k = nkey(x, z); let n = nodes.get(k); if (!n) nodes.set(k, (n = { k, x, z, out: [], ins: [], inside: [], t0: -1e9, want: -1e9, wantE: null, jn: false, rad: 0, tee: null, teeRad: 0 })); return n; };
  // Materials come with the models (see createVehicleMaterials). Three levels of detail per kind:
  // near (every part, within about 20 m of the eye), mid (reduced, to about 70 m) and far (one coarse
  // mesh). Each level is its own set of instanced meshes, filled every frame by distance.
  // Shadows are drawn from separate casters so the detailed meshes are never drawn twice: the
  // reduced shape for near vehicles, the coarse one for the rest. A caster has no instances
  // during the picture pass (so it costs no draw call) and gets them just for the shadow pass.
  const VM = createVehicleMaterials(), casterMat = new THREE.MeshBasicMaterial();
  const NEAR_IN = 18, NEAR_OUT = 22, MID_IN = 68, MID_OUT = 78, SHADOW_R = 125;
  const NEAR_CAP = { hatch: 14, sedan: 10, suv: 10, auto: 14, bus: 4, scooter: 40, motorbike: 40, tempo: 6 };
  const group = new THREE.Group(); scene.add(group); const pools = {};
  const mk = (geo, mat, cap, colored, shadow = true) => { const im = new THREE.InstancedMesh(geo, mat, cap); im.count = 0; im.frustumCulled = false; im.castShadow = shadow; im.receiveShadow = true; if (colored) { im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); } group.add(im); return im; };
  const caster = (geo, cap) => { const im = new THREE.InstancedMesh(geo, casterMat, cap); im.count = 0; im.frustumCulled = false; im.castShadow = true; im.userData.n = 0; im.onBeforeShadow = function () { this.count = this.userData.n; }; im.onAfterShadow = function () { this.count = 0; }; group.add(im); return im; };
  const outline = (g) => { const arr = ['paint', 'trim', 'glass'].map((k) => g[k].attributes.position.array); const pos = new Float32Array(arr.reduce((a, b) => a + b.length, 0)); let o = 0; for (const a of arr) { pos.set(a, o); o += a.length; } const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); return out; };
  const level = (g, names, cap) => { const meshes = []; let paint = null; for (const name of names) { const geo = g[name]; if (!geo || !geo.attributes.position.count) continue; const im = mk(geo, VM[name], cap, name === 'paint' || name === 'far', false); if (name === 'glass') im.renderOrder = 2; if (im.instanceColor) paint = im; meshes.push(im); } return { n: 0, cap, meshes, paint }; };
  for (const [kind, def] of Object.entries(KIND)) { const g0 = buildVehicleGeometry(kind, 0), g1 = buildVehicleGeometry(kind, 1), g2 = buildVehicleGeometry(kind, 2), nc = NEAR_CAP[kind];
    pools[kind] = { def, g: g0, halfL: g0.length / 2, halfW: g0.width / 2, lv: [level(g0, ['paint', 'trim', 'glass', 'chrome', 'lights', 'interior', 'plate'], nc), level(g1, ['paint', 'trim', 'glass', 'lights'], def.cap), level(g2, ['far'], def.cap)], shNear: { n: 0, cap: nc, im: caster(outline(g1), nc) }, shFar: { n: 0, cap: def.cap, im: caster(g2.far, def.cap) } }; }
  // The riders list belongs to the people (W.people, built after the traffic): looked up when first needed, or handed in with setPeople.
  let peopleRef = null, nRiders = 0; const riderList = () => { const p = peopleRef || (W && W.people) || null; return p && p.riders ? p.riders : null; };
  const Sv = new THREE.Vector3();
  // everyone on the vehicle whose matrix is in M: the same people every frame, from the vehicle's own number
  const seatPeople = (rd, kind, a, lean, d, o) => { const S = SEATS[kind]; if (!S || d > S.r) return; const an = pools[kind].g.anchors.seat; if (!S.open && o.lod === 2) return; // the coarse far shape is not see-through
    for (let i = 0; i < S.list.length; i++) { const st = S.list[i], sd = o.who * 64 + i; if (st.p !== undefined && hash(sd * 5 + 11) >= st.p) continue; const of = st.o;
      Sv.set(an[0] + (of ? of[0] : 0), an[1] + (of ? of[1] : 0), an[2] + (of ? of[2] : 0)).applyMatrix4(M);
      rd.add(Sv.x, Sv.y, Sv.z, a, lean, st.pose, sd, st.far ? d + 24 : d, st.helmet && hash(sd * 7 + 3) < st.helmet ? 1 : 0, st.flags || 0); nRiders++; } };

  // ---------- parked vehicles, decided once ----------
  // A street gives up a strip by the kerb to parked vehicles only where the traffic still has room beside it: both
  // kerbs on a wide street, one on a middling one, none on a narrow one. Each vehicle is then tested against the
  // buildings, tree trunks, street furniture and the vehicles already placed, and left out if it would touch any.
  const solid = makeSolid(W), STRIP = 2.05; const parked = new Grid(64); let placed = null, park = null; const P = {}; let nParked = 0; const parkStats = { tried: 0, inWall: 0, onAnother: 0 };
  const apart = (a, b) => { // two rectangles: is there a line between them?
    for (const q of [a, b]) for (let k = 0; k < 2; k++) { const ang = q.a + k * Math.PI / 2, dx = Math.sin(ang), dz = Math.cos(ang); const d = Math.abs((b.x - a.x) * dx + (b.z - a.z) * dz); if (d > reach(a.a, a.hl, a.hw, dx, dz) + reach(b.a, b.hl, b.hw, dx, dz) + 0.06) return true; } return false; };
  const parkOne = (kind, x, z, ang, col, lean, row) => { const pl = pools[kind], it = { kind, x, z, a: ang, c: col, lean, hl: pl.halfL, hw: pl.halfW, row }; parkStats.tried++;
    if (!solid.boxFree(x, z, ang, it.hl, it.hw)) { parkStats.inWall++; return null; }
    for (const o of placed.near(x, z, 7)) if (o.row !== row && !apart(it, o)) { parkStats.onAnother++; return null; }
    parked.add(it, x, z, x, z); placed.add(it, x, z, x, z); nParked++; return it; };
  // one tile's kerbs: list = the tile's roads, inside(x, z) = is this spot in the tile itself. Run it once the tile's buildings,
  // trees and street furniture are there (they decide where a vehicle fits). Returns what it parked, for unpark() later.
  function* parkSteps(list, inside = null) { const mine = []; placed = new Grid(8); park = (kind, x, z, ang, col, lean, row) => { if (inside && !inside(x, z)) return; if (roads.decks && roads.decks.covers(x, z, 0.4, 0.3)) return; /* not on a flyover, nor under one */ const it = parkOne(kind, x, z, ang, col, lean, row); if (it) mine.push(it); };
  for (const r of list) { yield 'k1'; if (r.pkL === undefined) { r.pkL = 0; r.pkR = 0; } if (!(r.k === 2 || r.k === 3 || r.sett) || r.len < 25 || r.w < 5) continue; const need = r.ow ? 2.4 : 3.9, both = r.w - STRIP * 2 >= need, one = r.w - STRIP >= need; if (!one) continue;
      const sides = both ? [1, -1] : [hash(r.i * 17 + 5) < 0.5 ? 1 : -1]; for (const sd of sides) { if (sd > 0) r.pkL = STRIP; else r.pkR = STRIP; }
      const jd = []; for (let i = 0; i < r.j.length; i += 2) jd.push(r.cum[r.j[i]], r.j[i + 1] + 4); const clear = (s) => { for (let i = 0; i < jd.length; i += 2) if (Math.abs(s - jd[i]) < jd[i + 1]) return false; return s > 4 && s < r.len - 4; };
      for (const side of sides) { let s = 6 + hash(r.i * 11 + side) * 20; let n = 0; while (s < r.len - 6) { const hv = hash(r.i * 131 + Math.floor(s) * 7 + side * 3); const two = hv < 0.6, row = r.i * 4000 + (side > 0 ? 2000 : 0) + n;
        if (two) { const cnt = 2 + Math.floor(hash(r.i + s * 3) * 6); for (let c = 0; c < cnt; c++) { const ss = s + c * 0.78; if (!clear(ss)) continue; roads.at(r, ss, side * (r.w / 2 - 1.02), P); const kind = hash(r.i * 7 + c + s) < 0.55 ? 'scooter' : 'motorbike'; const ang = Math.atan2(P.dx, P.dz) + side * 1.15 + (hash(c + s) - 0.5) * 0.25; park(kind, P.x, P.z, ang, KIND[kind].colors[Math.floor(hash(r.i + c * 13 + s) * KIND[kind].colors.length)], -0.16, row); } s += cnt * 0.78 + 5 + hash(s) * 22; }
        else { if (clear(s) && clear(s + 4)) { const kind = hv < 0.75 ? 'hatch' : hv < 0.85 ? 'sedan' : hv < 0.94 ? 'suv' : hv < 0.98 ? 'auto' : 'tempo'; roads.at(r, s + 2, side * (r.w / 2 - 1.0), P); park(kind, P.x, P.z, Math.atan2(P.dx, P.dz) + (side < 0 ? Math.PI : 0), KIND[kind].colors[Math.floor(hash(r.i * 5 + s) * KIND[kind].colors.length)], 0, row); } s += 6 + hash(s * 3 + r.i) * 26; }
        if (++n > 400) break; } } }
    placed = null; return mine; }
  function unpark(mine) { const gone = new Set(mine); for (const it of mine) parked.remove(it, it.x, it.z, it.x, it.z); nParked -= mine.length; nearParked = nearParked.filter((p) => !gone.has(p)); }
  // roads that have just arrived become stretches of the graph; a road that has not been here before has no parked strips yet
  function addRoads(fresh) { const touched = new Set();
    for (const r of fresh) { if (r.pkL === undefined) { r.pkL = 0; r.pkR = 0; } if (r.k > 3 || r.len < 4 || byRoad.has(r)) continue; const n = r.p.length / 2, a = node(r.p[0], r.p[1]), b = node(r.p[n * 2 - 2], r.p[n * 2 - 1]);
      const lanes = r.ow ? Math.max(1, Math.min(3, r.lanes || Math.round(r.w / 3.4))) : 1; const fwd = { r, dir: 1, from: a, to: b, lanes, cars: [] }; a.out.push(fwd); b.ins.push(fwd); edges.push(fwd); const l = [fwd];
      if (!r.ow) { const back = { r, dir: -1, from: b, to: a, lanes, cars: [] }; b.out.push(back); a.ins.push(back); edges.push(back); fwd.twin = back; back.twin = fwd; l.push(back); } byRoad.set(r, l); touched.add(a); touched.add(b); }
    return touched; }
  function removeRoads(gone) { let any = false;
    for (const r of gone) { const l = byRoad.get(r); if (!l) continue; any = true; byRoad.delete(r); for (const e of l) { for (const c of e.cars.slice()) drop(c); e.dead = true; let i = e.from.out.indexOf(e); if (i >= 0) e.from.out.splice(i, 1); i = e.to.ins.indexOf(e); if (i >= 0) e.to.ins.splice(i, 1); } for (const e of l) for (const n of [e.from, e.to]) if (!n.out.length && !n.ins.length) nodes.delete(n.k); }
    if (!any) return; edges = edges.filter((e) => !e.dead); for (const c of cars) if (c.next && c.next.dead) c.next = undefined;
    for (const n of nodes.values()) if ((n.tee && n.tee.some((t) => t.e.dead)) || n.dirty) fixNode(n); for (const r of gone) { const n = r.p.length / 2; for (const q of [nodes.get(nkey(r.p[0], r.p[1])), nodes.get(nkey(r.p[n * 2 - 2], r.p[n * 2 - 1]))]) if (q) fixNode(q); } }
  // after a tile has come: its junctions are worked out again (a road that was only half known may now meet others), and
  // every stretch in it is asked again whether its lane is clear of buildings, now that the buildings are there
  function* settleSteps(list, rect, touched = null) { let i = 0; for (const r of list) { const l = byRoad.get(r); if (l) for (const e of l) e.ok = undefined; }
    for (const n of nodes.values()) { if ((i++ & 63) === 0) yield 'k2'; if ((touched && touched.has(n)) || !rect || (n.x > rect.x0 - 70 && n.x < rect.x1 + 70 && n.z > rect.z0 - 70 && n.z < rect.z1 + 70)) fixNode(n); } }

  // ---------- moving vehicles ----------
  const cars = []; const MAXN = 118; let spawnT = 0, seed = 1; const events = []; const active = []; const tmp = [], tmpP = [];
  // where a vehicle is on its stretch: on the left of what the parked strips leave of the street
  const posOn = (e, s, lane, out) => { const r = e.r, U = r.w - r.pkL - r.pkR, c0 = (r.pkR - r.pkL) / 2;
    if (r.ow) { const L = Math.max(1, Math.min(e.lanes, Math.floor(U / 2.7))); out.lat = (U * (Math.min(lane, L - 1) + 0.5)) / L; roads.at(r, s, r.w / 2 - r.pkL - out.lat, out); return out; }
    const room = Math.max(0, U / 4 - 0.5), off = U / 4 + clamp(lane, -room, room); out.lat = off; if (e.dir > 0) roads.at(r, s, c0 + off, out); else { roads.at(r, r.len - s, c0 - off, out); out.dx = -out.dx; out.dz = -out.dz; out.sl = -out.sl; } return out; };
  // a stretch is driven only if its lane does not run through a building (the map has a few that overhang the street)
  const laneOk = (e) => { if (e.ok === undefined) { let bad = 0, n = 0; for (let q = 2; q < e.r.len; q += 5) { posOn(e, q, 0, P); n++; if (solid.inBuilding(P.x, P.z)) bad++; } e.ok = bad <= (n > 12 ? 1 : 0); if (!e.ok) badLanes++; } return e.ok; }; let badLanes = 0;
  // real junctions (three or more streets meet): one stream at a time goes through, the rest wait at a line drawn clear of the cross street
  let nTee = 0; const fixNode = (n) => { const rs = new Set(); let rad = 0; for (const e of n.out) { rs.add(e.r); rad = Math.max(rad, e.r.w / 2); } for (const e of n.ins) { rs.add(e.r); rad = Math.max(rad, e.r.w / 2); } n.jn = rs.size >= 3; n.rad = Math.min(9, rad); if (n.tee) nTee--; n.tee = null; n.dirty = false;
    // a street that ends on the side of another (the other is not cut there): its traffic joins that road part-way along, after giving way
    const hit = roads.nearest(n.x, n.z, 1.5, (r) => r.k <= 3 && r.len >= 4 && !rs.has(r)); if (!hit) return; const r = hit.r, i = hit.s / 2, at = r.cum[i] + hit.t * (r.cum[i + 1] - r.cum[i]); if (at < 6 || at > r.len - 6) return;
    n.tee = (byRoad.get(r) || []).map((e) => ({ e, s0: e.dir > 0 ? at : r.len - at })); n.teeRad = r.w / 2; if (n.tee.length) nTee++; else n.tee = null; };
  const pickNext = (c, e) => { const n = e.to, outs = n.out.filter((o) => o !== e.twin && o.r.k <= 3 && laneOk(o)); let k = outs.length; if (n.tee) for (const t of n.tee) if (laneOk(t.e)) k++; if (!k) { c.nextS0 = 0; return e.twin && laneOk(e.twin) ? e.twin : null; }
    let i = Math.floor(hash(seed++) * k); if (i < outs.length) { c.nextS0 = 0; return outs[i]; } i -= outs.length; for (const t of n.tee) if (laneOk(t.e) && i-- === 0) { c.nextS0 = t.s0; return t.e; } c.nextS0 = 0; return null; };
  let now = 0; const letGo = (c, i) => { const q = c.cl[i].nd, j = q.inside.indexOf(c); if (j >= 0) q.inside.splice(j, 1); c.cl.splice(i, 1); }, holds = (c, n) => { if (c.cl) for (const q of c.cl) if (q.nd === n) return true; return false; };
  function spawn(bike, cam) { const cand = roads.grid.near(bike.x, bike.z, 185, tmp); if (!cand.length) return; const own = roads.nearest(bike.x, bike.z, 30, (r) => r.k <= 3); const ownName = own && own.r && own.r.name; const same = ownName ? cand.filter((c) => c.r.name === ownName) : []; for (let tries = 0; tries < 24; tries++) { const it = same.length && hash(seed++) < 0.5 ? same[Math.floor(hash(seed++) * same.length)] : cand[Math.floor(hash(seed++) * cand.length)]; const rk = it.r.k; if (rk > 3 || hash(seed++) > (rk <= 1 ? 1 : rk === 2 ? 0.6 : 0.14)) continue; const es = byRoad.get(it.r); if (!es) continue; const e = es[Math.floor(hash(seed++) * es.length)]; if (!laneOk(e)) continue; const s = hash(seed++) * e.r.len; const kind = pickKind(hash(seed++)); const two = kind === 'scooter' || kind === 'motorbike'; const lane = e.r.ow ? Math.floor(hash(seed++) * e.lanes) : two ? (hash(seed++) - 0.3) * 1.4 : 0; posOn(e, s, lane, P);
      const d = Math.hypot(P.x - bike.x, P.z - bike.z); if (d < 48 || d > 240) continue; if ((e.to.jn && e.r.len - s < e.to.rad + 12) || (e.from.jn && s < e.from.rad + 8)) continue; if (e.cars.some((c) => Math.abs(c.s - s) < 12) || cars.some((c) => Math.abs(c.x - P.x) < 9 && Math.abs(c.z - P.z) < 9)) continue; if (e.r.k >= 3 && kind === 'bus') continue;
      const def = KIND[kind]; const c = { kind, e, s, lane, v: def.speed * 0.6, vmax: def.speed * (0.82 + hash(seed++) * 0.36) * (e.r.k >= 3 ? 0.72 : 1), x: P.x, z: P.z, y: P.y || 0, pitch: P.sl ? Math.atan(P.sl) : 0, lat: P.lat, latE: P.lat, a: Math.atan2(P.dx, P.dz), col: new THREE.Color(def.colors[Math.floor(hash(seed++) * def.colors.length)]), who: Math.floor(hash(seed++) * 1e6), honk: 2 + hash(seed++) * 8, halfL: pools[kind].halfL, halfW: pools[kind].halfW, wob: hash(seed++) * 6 }; cars.push(c); e.cars.push(c); return; } }
  const laneOn = (c, next) => next.r.ow ? Math.min(Math.floor(Math.abs(c.lane)), next.lanes - 1) : (c.kind !== 'scooter' && c.kind !== 'motorbike' ? 0 : c.lane); // the lane a vehicle takes when it turns into a stretch
  function drop(c) { if (c.cl) for (let k = c.cl.length - 1; k >= 0; k--) letGo(c, k); const i = c.e.cars.indexOf(c); if (i >= 0) c.e.cars.splice(i, 1); const j = cars.indexOf(c); if (j >= 0) cars.splice(j, 1); }

  const M = new THREE.Matrix4(), Qt = new THREE.Quaternion(), Ql = new THREE.Quaternion(), Ps = new THREE.Vector3(), One = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0), fw = new THREE.Vector3(0, 0, 1), rt = new THREE.Vector3(1, 0, 0), colr = new THREE.Color(); let parkT = 0, nearParked = [];
  let eyeX = 0, eyeZ = 0, orgX = 0, orgZ = 0; // org: where the vehicles are counted from this frame, a spot near the eye (see Geo.build in core.js for why)
  // o keeps the level a vehicle was last drawn at, so it does not flicker at a boundary
  const put = (kind, x, y, z, a, lean, col, rd, o) => { const p = pools[kind]; const d = Math.hypot(x - eyeX, z - eyeZ); let lv = o.lod;
    if (lv === undefined) lv = d < NEAR_IN ? 0 : d < MID_IN ? 1 : 2; else if (lv === 0) { if (d > NEAR_OUT) lv = d > MID_OUT ? 2 : 1; } else if (lv === 1) { if (d < NEAR_IN) lv = 0; else if (d > MID_OUT) lv = 2; } else if (d < MID_IN) lv = d < NEAR_IN ? 0 : 1;
    o.lod = lv; let set = p.lv[lv]; if (set.n >= set.cap) { if (lv !== 0) return; lv = 1; set = p.lv[1]; if (set.n >= set.cap) return; }
    Qt.setFromAxisAngle(up, a); if (o.pitch) { Ql.setFromAxisAngle(rt, -o.pitch); Qt.multiply(Ql); } if (lean) { Ql.setFromAxisAngle(fw, lean); Qt.multiply(Ql); } Ps.set(x - orgX, y, z - orgZ); M.compose(Ps, Qt, One); const i = set.n++; for (const im of set.meshes) im.setMatrixAt(i, M); set.paint.setColorAt(i, col);
    if (d < SHADOW_R) { const sh = lv === 0 ? p.shNear : p.shFar; if (sh.n < sh.cap) sh.im.setMatrixAt(sh.n++, M); }
    if (rd) seatPeople(rd, kind, a, lean, d, o); };

  // how much clear road c has before o, if o (at ox, oz from c) is in the way c is heading; FREE if it is not
  const FREE = 1e6, inPath = (c, fx, fz, ox, oz, o) => { const ah = ox * fx + oz * fz; if (ah <= 0) return FREE; const eA = reach(o.a, o.halfL, o.halfW, fx, fz); if (ah > c.halfL + eA + 1.2 + c.v * 0.9) return FREE; if (Math.abs(ox * fz - oz * fx) > c.halfW + reach(o.a, o.halfL, o.halfW, fz, -fx) + 0.2) return FREE; return ah - c.halfL - eA; };
  // how far to its right a vehicle can pull out to pass the rider: 0 if the road is too narrow there or something is, or is about to be, in that space
  function passRoom(c, r, fx, fz, wide = 0) { const U = r.w - r.pkL - r.pkR, room = r.ow ? U - 0.2 - c.halfW - c.lat : c.lat - c.halfW + U / 2 - 0.3, want = Math.min(c.halfW + 1.25 + wide, room); if (want < c.halfW + 0.8 + wide) return 0;
    const qx = -fz, qz = fx; // to its right
    for (const o of cars) { if (o === c) continue; const ox = o.x - c.x, oz = o.z - c.z; if (ox > 60 || ox < -60 || oz > 60 || oz < -60) continue; if (Math.abs((o.y || 0) - (c.y || 0)) > 2.5) continue; const sd = ox * qx + oz * qz; if (sd < 0.3 || sd - want > c.halfW + reach(o.a, o.halfL, o.halfW, qx, qz) + 0.3) continue;
      const ah = ox * fx + oz * fz, along = Math.sin(o.a) * fx + Math.cos(o.a) * fz, closing = Math.max(0, c.v - o.v * along); if (ah > -(c.halfL + o.halfL + 2 + Math.max(0, o.v * along - c.v) * 2) && ah < c.halfL + o.halfL + 6 + closing * 3.2) return 0; }
    for (const q of nearParked) { const ox = q.x - c.x, oz = q.z - c.z; if (ox > 20 || ox < -20 || oz > 20 || oz < -20) continue; const ah = ox * fx + oz * fz; if (ah < -c.halfL - q.hl || ah > c.halfL + q.hl + 14) continue; const sd = ox * qx + oz * qz; if (sd > 0.3 && sd - want < c.halfW + reach(q.a, q.hl, q.hw, qx, qz) + 0.25) return 0; }
    return want; }
  function update(dt, bike, cam) {
    now += dt;
    spawnT -= dt; if (spawnT <= 0 && cars.length < MAXN) { spawn(bike, cam); spawnT = cars.length < MAXN * 0.6 ? 0.03 : 0.25; }
    active.length = 0; const bfx = Math.sin(bike.h), bfz = -Math.cos(bike.h); const pp = peopleRef || (W && W.people) || null, walkers = pp && pp.spots ? pp.spots : null;
    for (let ci = cars.length - 1; ci >= 0; ci--) { const c = cars[ci]; const e = c.e, r = e.r;
      let target = c.vmax; const left = r.len - c.s; if (left < 14) target = Math.min(target, c.vmax * 0.55 + left * 0.12);
      // near the end it settles where it goes next, and treats what is at the start of that stretch as traffic ahead
      if (left < 30 && c.next === undefined) { c.next = pickNext(c, e); c.go = false; if (c.next) { posOn(c.next, c.nextS0, laneOn(c, c.next), P); c.nextLat = P.lat; } }
      let gap = 1e9; const s0 = c.nextS0 || 0; if (c.next && left < 30) for (const o of c.next.cars) if (o.s > s0 - 1 && Math.abs(o.latE - c.nextLat) < o.halfW + c.halfW + 0.6) gap = Math.min(gap, left + o.s - s0 - o.halfL - c.halfL);
      // joining the side of a road: wait at its edge until nothing on it is about to pass
      if (s0 && c.next && !c.go) { const stop = e.to.teeRad + c.halfL + 0.6; if (left < stop + 3 + c.v * 1.6) { let clear = (c.force || 0) > 10 || left < stop - 1.5;
          if (!clear) { clear = true; for (const o of c.next.cars) { const rel = o.s - s0; if (rel > -(10 + o.v * 2.6) && rel < 8) { clear = false; break; } }
            const tw = c.next.twin; if (clear && tw) { const st = tw.r.len - s0; for (const o of tw.cars) { const rel = o.s - st; if (rel > -(10 + o.v * 2.6) && rel < 5) { clear = false; break; } } } }
          if (clear) { c.go = true; c.force = 0; } else { target = Math.min(target, Math.max(0, (left - stop) * 1.2)); if (c.v < 0.3) c.force = (c.force || 0) + dt; } } }
      // a junction ahead: take it if nobody from another street is in it and there is room to get out the far side, otherwise wait at the line
      if (c.cl) for (let k = c.cl.length - 1; k >= 0; k--) { const q = c.cl[k]; if (c.e !== q.from && Math.hypot(c.x - q.nd.x, c.z - q.nd.z) > q.nd.rad + c.halfL + 0.3) letGo(c, k); }
      const nd = e.to; if (nd.jn && c.next && !holds(c, nd)) { const stop = nd.rad + c.halfL + 0.6; if (left < stop + 3 + c.v * 1.6) {
          const idx = Math.sin(c.a), idz = Math.cos(c.a); posOn(c.next, Math.min(s0 + 1, c.next.r.len), 0, P); const pl = Math.hypot(P.dx, P.dz) || 1, straight = (idx * P.dx + idz * P.dz) / pl > 0.88;
          let ok = true, mine = left < stop - 1.5 || (c.force || 0) > 12; // already over the line, or waited long enough
          if (!mine) { for (const q of nd.inside) { const m = q.cl.find((u) => u.nd === nd); if (m.from === e || (straight && m.straight && idx * m.dx + idz * m.dz < -0.7)) continue; ok = false; break; }
            if (!ok) { nd.want = now; nd.wantE = e; } else if (now - nd.want < 0.7 && nd.wantE !== e && now - nd.t0 > 6) ok = false; // someone else has waited: this street's turn is over
            if (ok) for (const o of c.next.cars) if (o.v < 1 && Math.abs(o.latE - c.nextLat) < o.halfW + c.halfW + 0.6 && o.s > s0 - 1 && o.s - s0 - o.halfL < nd.rad + c.halfL * 2 + 1.5) { ok = false; break; } } // no room beyond it yet
          if (ok || mine) { if (!nd.inside.length) nd.t0 = now; nd.inside.push(c); (c.cl || (c.cl = [])).push({ nd, from: e, straight, dx: idx, dz: idz }); c.force = 0; }
          else { target = Math.min(target, Math.max(0, (left - stop) * 1.2)); if (c.v < 0.3) c.force = (c.force || 0) + dt; } } }
      // the vehicle ahead on this stretch
      for (const o of e.cars) if (o !== c && (o.s > c.s || (o.s === c.s && o.who > c.who)) && Math.abs(o.latE - c.latE) < o.halfW + c.halfW + 0.15) gap = Math.min(gap, o.s - c.s - o.halfL - c.halfL); if (gap < 2 + c.v * 1.1) target = Math.min(target, Math.max(0, (gap - 1.2) * 1.2));
      // the rider: slow down behind the bicycle and sound the horn
      const fx = Math.sin(c.a), fz = Math.cos(c.a); const rx = bike.x - c.x + (Math.abs((c.y || 0) - (bike.y || 0)) > 2.5 ? 1e4 : 0) /* the rider is on another level: as good as far away */, rz = bike.z - c.z; /* the player may be a cycle, a motorbike or a car: what it adds to the cycle's size, along and across this vehicle's line */ const bc = Math.abs(bfx * fx + bfz * fz), bs = Math.sqrt(Math.max(0, 1 - bc * bc)), bL = (bike.halfL || 0.92) - 0.92, bW = (bike.halfW || 0.36) - 0.36, a0 = rx * fx + rz * fz; const ahead = a0 > 0 ? Math.max(0.01, a0 - bc * bL - bs * bW) : a0, side = Math.max(0, Math.abs(rx * fz - rz * fx) - bs * bL - bc * bW);
      if (ahead > 0 && ahead < c.halfL + 3 + c.v * 1.3 && side < c.halfW + 0.75) { const follow = Math.max(0, bike.v * (bfx * fx - bfz * -fz > 0 ? 0.9 : 0) - (ahead < c.halfL + 2.2 ? 3 : 0)), creep = c.dodgeT ? clamp((ahead - c.halfL - 1.7) * 0.9, 0, 1.6) : 0; target = Math.min(target, Math.max(follow, creep)); /* pulling out: it may edge forward while it steers round */ c.honk -= dt * 3; if (c.honk <= 0) { events.push({ t: 'honk', kind: c.kind, x: c.x, z: c.z }); c.honk = 2.5 + hash(seed++) * 4; } c.wait = (c.wait || 0) + dt; }
      else { c.wait = 0; if (c.dodgeT && (ahead < -c.halfL - 2.5 || rx * rx + rz * rz > 900)) c.dodgeT = 0; c.honk -= dt * 0.12; if (c.honk <= 0) { c.honk = 14 + hash(seed++) * 30; if (Math.hypot(bike.x - c.x, bike.z - c.z) < 90) events.push({ t: 'honk', kind: c.kind, x: c.x, z: c.z }); } }
      // going round the rider: pull out only if there is road and a gap to pull out into, and only by steering while moving (see below)
      if (c.kind !== 'bus') { const reachB = c.halfL + 9 + c.v * 2, inWay = ahead > 0 && ahead < reachB && side < c.halfW + 0.9, closing = c.v - bike.v * (bfx * fx + bfz * fz);
        if (inWay && (closing > 0.4 || c.wait > 0.7)) { const want = passRoom(c, r, fx, fz, bW); if (want) c.dodgeT = want; else if ((c.dodge || 0) < 0.6) c.dodgeT = 0; } }
      // give way: to a vehicle crossing or joining ahead (the one that arrived first goes), and to anyone on foot in the way.
      // After a long wait it edges forward regardless, so a junction never locks for good.
      let held = false; if (!(c.pushT > 0)) {
        for (const o of cars) { if (o === c || o.e === c.e) continue; const ox = o.x - c.x, oz = o.z - c.z; if (ox * ox + oz * oz > 500) continue; if (Math.abs((o.y || 0) - (c.y || 0)) > 2.5) continue; const ofx = Math.sin(o.a), ofz = Math.cos(o.a); if (fx * ofx + fz * ofz < -0.5) continue; // coming the other way: it passes
          if (o.e.to.jn && o.e.to !== e.to && holds(c, o.e.to) && !holds(o, o.e.to)) continue; if (nd.jn && o.e.to === nd && holds(c, nd) && !holds(o, nd)) continue; // it will wait at its line
          // is it in my way now, or about to be? and am I in its way?
          const mineNow = inPath(c, fx, fz, ox, oz, o), mineSoon = Math.min(inPath(c, fx, fz, ox + ofx * o.v * 0.7, oz + ofz * o.v * 0.7, o), inPath(c, fx, fz, ox + ofx * o.v * 1.5, oz + ofz * o.v * 1.5, o)); if (mineNow === FREE && mineSoon === FREE) continue;
          const itsNow = inPath(o, ofx, ofz, -ox, -oz, c), itsSoon = Math.min(inPath(o, ofx, ofz, -ox + fx * c.v * 0.7, -oz + fz * c.v * 0.7, c), inPath(o, ofx, ofz, -ox + fx * c.v * 1.5, -oz + fz * c.v * 1.5, c));
          if (mineNow >= 1.5) { if (itsNow < 1.5) continue; // I am already across its nose: it waits
            if ((itsNow !== FREE || itsSoon !== FREE) && (c.e.r.k < o.e.r.k || (c.e.r.k === o.e.r.k && c.who < o.who))) continue; } // both about to cross: the bigger road goes first
          else if (itsNow < 1.5 && c.who < o.who) continue; // nose to nose: one of the two has to move
          held = true; target = Math.min(target, Math.max(0, (Math.min(mineNow, mineSoon) - 0.9) * 1.2)); }
        if (walkers && !(c.y > 2) && rx * rx + rz * rz < 14400) { const S = walkers.d, n = walkers.n; for (let i = 0; i < n; i++) { const px = S[i * 2] - c.x, pz = S[i * 2 + 1] - c.z; if (px > 14 || px < -14 || pz > 14 || pz < -14) continue; const ah = px * fx + pz * fz; if (ah < c.halfL * 0.5 || ah > c.halfL + 1.8 + c.v * 1.1 || Math.abs(px * fz - pz * fx) > c.halfW + 0.42) continue;
          held = true; target = Math.min(target, Math.max(0, (ah - c.halfL - 1.1) * 1.5)); c.honk -= dt * 1.5; if (c.honk <= 0) { events.push({ t: 'honk', kind: c.kind, x: c.x, z: c.z }); c.honk = 3 + hash(seed++) * 5; } } } }
      else c.pushT -= dt;
      if (held && c.v < 0.4) { c.stuck = (c.stuck || 0) + dt; if (c.stuck > 7) { c.stuck = 0; c.pushT = 2; } } else if (!held) c.stuck = 0; if (c.pushT > 0) target = Math.min(target, 1.3);
      if (c.dodgeT) target = Math.min(target, 5.5); 
      c.v = target > c.v ? Math.min(target, c.v + 2.2 * dt) : Math.max(target, c.v - 7 * dt); c.s += c.v * dt;
      // sideways only as fast as its wheels can take it there: nothing at a standstill, a lane change at speed
      { const lim = Math.min(1.7, c.v * (c.v < 3 ? 0.5 : 0.34)), wantR = clamp(((c.dodgeT || 0) - (c.dodge || 0)) * 1.5, -lim, lim); c.dv = clamp(damp(c.dv || 0, wantR, 5, dt), -lim, lim); c.dodge = (c.dodge || 0) + c.dv * dt; if (!c.dodgeT && Math.abs(c.dodge) < 0.01) { c.dodge = 0; c.dv = 0; } }
      if (c.s >= r.len) { let next = c.next; if (next === undefined) next = pickNext(c, e); c.next = undefined; c.go = false; if (!next) { drop(c); continue; } const i = e.cars.indexOf(c); if (i >= 0) e.cars.splice(i, 1); c.s += (c.nextS0 || 0) - r.len; c.nextS0 = 0; c.e = next; c.lane = laneOn(c, next); next.cars.push(c); }
      posOn(c.e, c.s, c.lane, P); c.y = P.y; c.pitch = P.sl ? Math.atan(P.sl) : 0; /* on a flyover: up on the deck, nose along the slope */ c.lat = P.lat; c.latE = P.lat + (c.e.r.ow ? 1 : -1) * (c.dodge || 0); if (c.dodge > 0.01) { P.x -= P.dz * c.dodge; P.z += P.dx * c.dodge; } /* The vehicle itself is steered at a point a little further along its line and moves only the way it faces, so a change of lane or of street is driven as a turn and never slid. */
      { const ex = P.x - c.x, ez = P.z - c.z, el = Math.hypot(ex, ez);
        if (el > 7) { c.x = damp(c.x, P.x, 6, dt); c.z = damp(c.z, P.z, 6, dt); c.a = Math.atan2(P.dx, P.dz); c.turn = 0; } // lost its line altogether (a turn back at a dead end): put it back
        else { const L = 2.2 + c.v * 0.35; let da = Math.atan2(ex + P.dx * L, ez + P.dz * L) - c.a; while (da > Math.PI) da -= 6.2832; while (da < -Math.PI) da += 6.2832;
          const sp = Math.max(0, Math.min(c.v * 1.6 + 1.2, c.v + (ex * Math.sin(c.a) + ez * Math.cos(c.a)) * 2.5)), most = (sp / Math.min(6, Math.max(1.6, c.halfL * 1.6))) * dt; // its ground speed (its own, plus catching up with its place), and the tightest it can turn at that speed
          const a1 = c.a + clamp(da * (1 - Math.exp(-7 * dt)), -most, most), hx = Math.sin(a1), hz = Math.cos(a1), nx = c.x + hx * sp * dt, nz = c.z + hz * sp * dt, nose = c.halfL * 0.85;
          if (el > 0.6 && (solid.inBuilding(nx + hx * nose, nz + hz * nose) || solid.inBuilding(nx, nz)) && !solid.inBuilding(P.x, P.z)) { const k = el > 0.01 ? Math.min(1, (sp * dt) / el) : 0; c.x += ex * k; c.z += ez * k; let db = Math.atan2(P.dx, P.dz) - c.a; while (db > Math.PI) db -= 6.2832; while (db < -Math.PI) db += 6.2832; c.a += clamp(db, -most * 2, most * 2); c.turn = 0; } // that turn would clip a wall: go straight back to its line instead
          else { c.a = a1; c.x = nx; c.z = nz; c.turn = clamp(da, -0.6, 0.6); } } }
      if (Math.hypot(bike.x - c.x, bike.z - c.z) > 255) { drop(c); continue; }
      active.push(c);
    }
    parkT -= dt; if (parkT <= 0) { parkT = 0.5; nearParked = parked.near(bike.x, bike.z, 170, tmpP).slice().sort((a, b) => (a.x - bike.x) ** 2 + (a.z - bike.z) ** 2 - (b.x - bike.x) ** 2 - (b.z - bike.z) ** 2).slice(0, 260); }
    for (const k in pools) { const p = pools[k]; for (const set of p.lv) set.n = 0; p.shNear.n = 0; p.shFar.n = 0; } const rd = riderList(); nRiders = 0; if (rd) rd.begin();
    const eye = cam && cam.position ? cam.position : bike; eyeX = eye.x; eyeZ = eye.z; orgX = Math.round(eyeX / 64) * 64; orgZ = Math.round(eyeZ / 64) * 64; group.position.set(orgX, 0, orgZ);
    for (const c of active) { const two = c.kind === 'scooter' || c.kind === 'motorbike'; put(c.kind, c.x, c.y || 0, c.z, c.a, two ? clamp(-c.turn * 0.8, -0.35, 0.35) : 0, c.col, rd, c); }
    for (const p of nearParked) { colr.set(p.c); put(p.kind, p.x, 0, p.z, p.a, p.lean, colr, null, p); } // parked: nobody on them
    for (const k in pools) { const p = pools[k]; for (const set of p.lv) { for (const im of set.meshes) { im.count = set.n; im.visible = set.n > 0; if (set.n) im.instanceMatrix.needsUpdate = true; } if (set.n) set.paint.instanceColor.needsUpdate = true; }
      for (const sh of [p.shNear, p.shFar]) { sh.im.userData.n = sh.n; sh.im.visible = sh.n > 0; if (sh.n) sh.im.instanceMatrix.needsUpdate = true; } }
  }
  // does a circle at x,z touch a vehicle?
  let hitCar = null; // the moving vehicle the last hits() found, if it was one
  function hits(x, z, rad, y = 0) { hitCar = null; for (const c of active) { if (Math.abs((c.y || 0) - y) > 2.2) continue; /* one is on a flyover, the other under it */ const fx = Math.sin(c.a), fz = Math.cos(c.a); const rx = x - c.x, rz = z - c.z; const al = rx * fx + rz * fz, sd = rx * fz - rz * fx; if (Math.abs(al) < c.halfL + rad && Math.abs(sd) < c.halfW + rad) { hitCar = c; return true; } }
    if (y > 2.2) return false; for (const p of nearParked) { if (Math.abs(p.x - x) > 6 || Math.abs(p.z - z) > 6) continue; const fx = Math.sin(p.a), fz = Math.cos(p.a); const rx = x - p.x, rz = z - p.z; const al = rx * fx + rz * fz, sd = rx * fz - rz * fx; if (Math.abs(al) < p.hl + rad && Math.abs(sd) < p.hw + rad) return true; } return false; }
  // what was drawn last frame, for tuning: vehicles per level and the triangles they cost
  function stats() { const out = { near: 0, mid: 0, far: 0, shadowNear: 0, shadowFar: 0, riders: 0, tris: 0, shadowTris: 0, meshesDrawn: 0, castersDrawn: 0 }; const tri = (im) => (im.geometry.index ? im.geometry.index.count : im.geometry.attributes.position.count) / 3;
    for (const k in pools) { const p = pools[k]; ['near', 'mid', 'far'].forEach((nm, i) => { const set = p.lv[i]; out[nm] += set.n; if (set.n) for (const im of set.meshes) { out.tris += tri(im) * set.n; out.meshesDrawn++; } }); out.shadowNear += p.shNear.n; out.shadowFar += p.shFar.n; for (const sh of [p.shNear, p.shFar]) if (sh.n) { out.shadowTris += tri(sh.im) * sh.n; out.castersDrawn++; } }
    // riders: how many were listed this frame; their triangles are the people's (as drawn at the last people.update), counted apart
    const rd = riderList(); out.riders = nRiders; out.riderTris = rd ? rd.tris : 0; out.riderShadowTris = rd ? rd.shadowTris : 0; return out; }
  // everything at once (the old way, and the test pages): a city whose roads are all there from the start
  if (roads.list.length) { const t = addRoads(roads.list); run(parkSteps(roads.list)); run(settleSteps(roads.list, null, t)); }
  return { update, hits, events, cars, active, get parkedCount() { return nParked; }, parkStats, parked, get badLanes() { return badLanes; }, laneOk, get edges() { return edges; }, nodes, addRoads, removeRoads, parkSteps, unpark, settleSteps, get hitCar() { return hitCar; }, get tees() { return nTee; }, group, stats, get nearParked() { return nearParked; }, setPeople(p) { peopleRef = p; } };
}
