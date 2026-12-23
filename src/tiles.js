import { disposeTree, KEEP } from './core.js';
import { decodeTile, keyCells, gunzip } from './tilecodec.js';
import { groundSteps } from './ground.js';
import { buildingSteps } from './buildings.js';

// The city arrives in tiles (squares of about 2 km, see pipeline/build.mjs). This keeps the tiles round the rider
// there and lets go of the ones left behind, so the load time and the memory stay the same however big the map is.
//
// A tile goes: asked for -> fetched and unpacked -> built -> there -> let go. Building is the long part (ground, buildings,
// trees, street furniture, parked vehicles: a second or two of work), so every builder is written in steps and a tile is
// built a few milliseconds a frame. Only one tile is built at a time, the nearest first.
//
// o: { index, scene, state, roads, W, mats: { gm, wallMat, roofMat }, sys: { store, trees, grass, litter, metro, signs, props, clutter, traffic, people, far } }
export function makeTiles(o) {
  const { index, scene, state, roads, W, mats, sys } = o, meta = index.meta, N = meta.tile, TS = meta.cell * N, X0 = meta.x0, Z0 = meta.z0;
  const VQ = meta.v ? '?v=' + meta.v : ''; /* the build's stamp: tiles are kept by the browser for good (vercel.json), and a new build has a new stamp */
  const tiles = new Map(), cache = new Map(), trash = []; let active = null, fetching = 0, frame = 0, farDone = false;
  const stats = { built: 0, dropped: 0, fetchMs: [], decodeMs: [], buildMs: [], longestStep: 0, longestStepAt: '', stepMax: {}, stageMs: {}, removeStepMax: 0, slow: [], bytes: 0, held: 0 };
  const exists = (tx, tz) => index.tiles[tx + ',' + tz] !== undefined;
  const at = (x, z) => [Math.floor((x - X0) / TS), Math.floor((z - Z0) / TS)];
  const rectOf = (tx, tz) => ({ x0: X0 + tx * TS, z0: Z0 + tz * TS, x1: X0 + (tx + 1) * TS, z1: Z0 + (tz + 1) * TS });
  const distTo = (r, x, z) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));

  // ---------- fetching ----------
  async function fetchTile(T) {
    const hit = cache.get(T.key); if (hit) { cache.delete(T.key); cache.set(T.key, hit); T.data = hit; T.state = 'data'; return; }
    fetching++; const t0 = performance.now();
    try { const res = await fetch('/data/tiles/' + T.tx + '_' + T.tz + '.tile' + VQ); if (!res.ok) throw new Error('tile ' + T.key + ': ' + res.status); const raw = await res.arrayBuffer(), t1 = performance.now(), buf = await gunzip(raw), t2 = performance.now();
      const d = keyCells(decodeTile(buf), T.tx * N, T.tz * N), t3 = performance.now(); stats.fetchMs.push(Math.round(t1 - t0)); stats.decodeMs.push(+(t3 - t2).toFixed(1)); stats.gunzipMs = (stats.gunzipMs || 0) + (t2 - t1); stats.bytes += raw.byteLength;
      indexPlaces(d); cache.set(T.key, d); if (cache.size > 8) cache.delete(cache.keys().next().value); if (T.state === 'fetch') { T.data = d; T.state = 'data'; } }
    catch (e) { console.warn(e.message || e); T.state = 'failed'; T.retry = performance.now() + 4000; }
    fetching--;
  }
  // The real places of a tile, as records the game can show: { x, z, trade, name, kn, whole, and what the map has of id, tag, web,
  // brand, wd, phone, hours, addr, cuisine }. d.shops: the ones that are shop fronts (they get the boards and the rooms); d.named:
  // every named place, also bucketed by squares of 128 m for placesNear().
  const PG = 128;
  function indexPlaces(d) { const m = new Map(), list = []; d.shops = d.places.filter((p) => p[2]);
    for (const p of d.places) { if (p.length <= 3) continue; const o = Object.assign({ x: p[0], z: p[1], trade: p[2], name: p[3], kn: p[4], whole: p[5] }, p[6] || null); list.push(o); const k = Math.floor(o.x / PG) + ',' + Math.floor(o.z / PG); let l = m.get(k); if (!l) m.set(k, (l = [])); l.push(o); }
    d.named = list; d.placeGrid = m; }
  // the named places within `radius` metres of a spot, from the tiles that are there (not sorted; the records are shared: do not change them)
  function placesNear(x, z, radius = 60, out = []) { out.length = 0; const r2 = radius * radius, gx0 = Math.floor((x - radius) / PG), gx1 = Math.floor((x + radius) / PG), gz0 = Math.floor((z - radius) / PG), gz1 = Math.floor((z + radius) / PG);
    for (const T of tiles.values()) { if (T.state !== 'ready' || !T.data || distTo(T.rect, x, z) > radius) continue; const m = T.data.placeGrid;
      for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) { const l = m.get(gx + ',' + gz); if (l) for (const o of l) { const dx = o.x - x, dz = o.z - z; if (dx * dx + dz * dz <= r2) out.push(o); } } }
    return out; }
  const want = (tx, tz) => { const key = tx + ',' + tz; let T = tiles.get(key); if (!T) { T = { key, tx, tz, rect: rectOf(tx, tz), state: 'fetch', data: null, gen: null, h: null, solid: false, ms: 0 }; tiles.set(key, T); T.promise = fetchTile(T); } else if (T.state === 'failed' && performance.now() > T.retry) { T.state = 'fetch'; T.promise = fetchTile(T); } return T; };

  // ---------- building one tile, in steps ----------
  function* buildSteps(T) {
    const d = T.data, rect = T.rect, inside = (x, z) => x >= rect.x0 && x < rect.x1 && z >= rect.z0 && z < rect.z1, h = T.h = { chunks: [], loose: [] }; T.stage = 'roads';
    // what is built goes into the picture a few pieces a frame (show(), below): a whole tile handed to the graphics card in one frame is a hitch
    const add = (list) => { for (const c of list) { h.chunks.push(c); showing.push(c, T); } };
    // its roads join the city's (one that a neighbouring tile already brought is the same road), and the traffic's graph
    const fresh = []; h.roads = roads.add(d.roads, fresh); if (sys.fly) sys.fly.add(fresh); const touched = sys.traffic ? sys.traffic.addRoads(fresh) : null; const rv = roads.scope(h.roads, inside);
    yield 'T1'; const city = { meta, decks: sys.fly, cells: d.cells, roads: d.roads, buildings: d.buildings, trees: d.trees, walls: d.walls, places: d.shops, landmarks: d.landmarks, things: d.things, metro: { lines: sys.metro ? sys.metro.linesFor(rect) : [], stations: [] } };
    T.stage = 'ground'; const g = yield* groundSteps(city, mats.gm, roads, sys.store); h.cellKeys = g.keys; add(g.chunks);
    T.stage = 'markings'; const mk = yield* rv.markingSteps(city, mats.gm.paint); for (const m of mk) m.userData.range = 1300; add(mk);
    T.stage = 'buildings'; const bld = yield* buildingSteps(city, roads, mats.wallMat, mats.roofMat); h.bld = bld; add(bld.chunks); W.bld.grid.attach(bld.grid); W.bld.stats.buildings += d.buildings.length;
    T.stage = 'trees'; if (sys.trees) h.trees = yield* sys.trees.tileSteps(city);
    if (sys.grass) sys.grass.addCells(d.cells);
    if (sys.metro) h.metro = sys.metro.addTile(T.tx, T.tz);
    yield 'T2'; T.stage = 'clutter';
    if (sys.clutter) { h.clutter = yield* sys.clutter.tileSteps({ city, roads: rv, ground: W.ground, bld, trees: { grid: h.trees ? h.trees.grid : null }, rect }); for (const c of h.clutter.chunks) showing.push(c, T); }
    T.solid = true; /* everything that can be run into is there: the rider may come in */
    T.stage = 'signs'; if (sys.signs) { h.signs = yield* sys.signs.tileSteps(city, bld.fronts, rv, h.clutter ? h.clutter.boards : []); add(h.signs.chunks); }
    yield 'T3'; if (sys.props) { h.props = sys.props.tile(city, rv); showing.push(h.props.group, null, T); }
    T.stage = 'parking'; if (sys.traffic) { h.parked = yield* sys.traffic.parkSteps(h.roads, inside); yield* sys.traffic.settleSteps(h.roads, rect, touched); }
    if (sys.people && sys.people.addStops) h.stops = sys.people.addStops(d.things.busstop || [], T.tx * 131 + T.tz * 17 + 1);
    if (sys.litter) sys.litter.reset(rect);
    T.stage = ''; T.state = 'ready'; stats.built++; stats.buildMs.push(Math.round(T.ms)); relist(); farDone = false;
  }
  // pieces waiting to go into the picture: [object, its tile] pairs; ([object, null, tile]: one that is not a chunk the world lists)
  const showing = []; let showAt = 0;
  // Once a piece's shapes are on the graphics card, the copy of them in ordinary memory is let go: nothing reads it again, and it was
  // about 75 MB a tile (600 MB for the city round the rider). Shapes that move or are shared between tiles keep theirs.
  function letGo() { this.array = null; }
  const lean = (c) => c.traverse((o) => { if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh) return; const g = o.geometry; if (!g || g.isInstancedBufferGeometry || KEEP.has(g) || g.userData.lean) return; g.userData.lean = true;
    if (!g.boundingSphere) g.computeBoundingSphere(); if (!g.boundingBox) g.computeBoundingBox();
    for (const k in g.attributes) { const at = g.attributes[k]; if (at.isBufferAttribute && !at.isInstancedBufferAttribute) at.onUpload(letGo); } if (g.index) g.index.onUpload(letGo); });
  const show = (n) => { while (n > 0 && showAt < showing.length) { const c = showing[showAt++]; let T = showing[showAt++], chunk = true; if (T === null) { T = showing[showAt++]; chunk = false; } if (T.state === 'gone') continue; lean(c); scene.add(c); if (chunk) state.chunks.push(c); n--; } if (showAt >= showing.length) { showing.length = 0; showAt = 0; } };
  // run the tile being built for about `ms` milliseconds; true when it is finished
  function work(ms) {
    if (!active) return true; const T = active, t0 = performance.now(); let t = t0, r;
    do { const st = T.stage; r = T.gen.next(); const n = performance.now(), d = n - t; if (d > (stats.stepMax[st] || 0)) stats.stepMax[st] = +d.toFixed(1); stats.stageMs[st] = (stats.stageMs[st] || 0) + d; if (d > stats.longestStep) { stats.longestStep = +d.toFixed(1); stats.longestStepAt = T.key + ' ' + st; } if (d > 16 && stats.slow.length < 60) stats.slow.push(T.key + ' ' + st + ' ' + (r.value || '') + ' ' + Math.round(d)); /* which piece of work it was: each yield names itself */ t = n; } while (!r.done && t - t0 < ms);
    T.ms += t - t0; if (r.done) { active = null; T.gen = null; return true; } return false;
  }
  const begin = (T) => { T.state = 'build'; T.gen = buildSteps(T); active = T; };

  // ---------- letting a tile go ----------
  // taken out of the scene at once (it is far away and in the haze), then taken apart over the next frames
  const leaving = new Map();
  function remove(T) { tiles.delete(T.key); if (!T.h) return; T.state = 'gone'; stats.dropped++; leaving.set(T.key, removeSteps(T)); }
  function* removeSteps(T) {
    const h = T.h, gone = new Set(h.chunks); if (h.clutter) for (const c of h.clutter.chunks) gone.add(c); state.chunks = state.chunks.filter((c) => !gone.has(c));
    for (const c of h.chunks) { scene.remove(c); trash.push(c); } if (h.props) { scene.remove(h.props.group); trash.push(h.props.group); }
    if (h.clutter) for (const c of h.clutter.chunks) scene.remove(c); yield 'T4';
    if (h.clutter) sys.clutter.removeTile(h.clutter); yield 'T5';
    if (h.cellKeys) { sys.store.forget(h.cellKeys); if (sys.grass) sys.grass.removeCells(h.cellKeys); }
    if (h.bld) { W.bld.grid.detach(h.bld.grid); W.bld.stats.buildings -= T.data.buildings.length; }
    if (h.trees) sys.trees.removeTile(h.trees); if (h.metro) sys.metro.removeTile(h.metro); if (h.signs) sys.signs.remove(h.signs); yield 'T6';
    if (h.parked) sys.traffic.unpark(h.parked); if (h.stops) sys.people.removeStops(h.stops); yield 'T7';
    // its roads: one that a tile still there also holds stays
    if (h.roads) for (let i = 0; i < h.roads.length; i += 100) { const left = roads.release(h.roads.slice(i, i + 100)); if (sys.fly) sys.fly.remove(left); if (sys.traffic) sys.traffic.removeRoads(left); yield 'T8'; }
    if (sys.litter) sys.litter.reset(T.rect); T.h = null; T.data = null; relist(); farDone = false;
  }
  const unbuild = (ms) => { for (const [k, gen] of leaving) { const t0 = performance.now(); let r, t = t0; do { r = gen.next(); const n = performance.now(); if (n - t > stats.removeStepMax) stats.removeStepMax = +(n - t).toFixed(1); t = n; } while (!r.done && t - t0 < ms); if (r.done) leaving.delete(k); break; } };
  // the landmarks and places of the tiles that are there, as one list each (the rider's "near ..." line reads them)
  function relist() { const L = [], P = []; for (const T of tiles.values()) if (T.state === 'ready') { for (const l of T.data.landmarks) L.push(l); for (const p of T.data.places) P.push(p); } W.city.landmarks = L; W.city.places = P; }

  // ---------- every frame ----------
  // x, z: the rider; vx, vz: its velocity (tiles ahead are asked for early). radius: how far round the rider the city should be there.
  // budget: milliseconds of building this frame.
  function update(x, z, vx = 0, vz = 0, { radius = 1300, budget = 5 } = {}) {
    frame++; const sp = Math.hypot(vx, vz), pts = sp > 3 ? [x, z, x + vx * 4, z + vz * 4, x + vx * 8, z + vz * 8] : [x, z]; if (api.pin) pts.push(api.pin.x, api.pin.z); /* a place the rider is about to be put down at */
    const dist = (r) => { let b = 1e9; for (let i = 0; i < pts.length; i += 2) b = Math.min(b, distTo(r, pts[i], pts[i + 1])); return b; };
    const reach = radius + 700 + (sp > 3 ? sp * 8 : 0), [ax, az] = at(x - reach, z - reach), [bx, bz] = at(x + reach, z + reach);
    // ask for the tiles within reach (those a little beyond `radius` are only fetched, so that they are at hand when wanted)
    for (let tx = ax; tx <= bx; tx++) for (let tz = az; tz <= bz; tz++) { if (!exists(tx, tz) || leaving.has(tx + ',' + tz)) continue; const T = tiles.get(tx + ',' + tz); if (T && T.state !== 'failed') continue; const d = dist(rectOf(tx, tz)); if (d < radius + 700 && (fetching < 3 || d < radius)) want(tx, tz); }
    // start building the nearest one that is wanted and has arrived
    if (!active) { let best = null, bd = radius; for (const T of tiles.values()) if (T.state === 'data') { const d = dist(T.rect); if (d < bd) { bd = d; best = T; } } if (best) begin(best); }
    // let go of what is far behind (never the one being built), one a frame
    for (const T of tiles.values()) { if (T === active) continue; const d = dist(T.rect); if ((T.state === 'ready' && d > radius + 600) || ((T.state === 'data' || T.state === 'failed') && d > radius + 1300)) { remove(T); break; } }
    // hurry when the rider is about to reach a tile that is not there yet
    let ms = budget; if (active && !active.solid) { const d = distTo(active.rect, x, z); if (d < 60 + sp * 2) ms = Math.max(ms, 30); else if (d < 250 + sp * 5) ms = Math.max(ms, 12); }
    work(ms); if (showing.length) show(ms > budget ? 24 : 6); if (leaving.size) unbuild(2);
    // what was taken out of the scene is thrown away a little at a time
    if (trash.length) { const t0 = performance.now(); while (trash.length && performance.now() - t0 < 1.5) disposeTree(trash.pop()); }
    if (sys.far && (!farDone || frame % 20 === 0)) farDone = sys.far.update(x, z, present, 1);
  }
  const present = (tx, tz) => { const T = tiles.get(tx + ',' + tz); return !!T && T.state === 'ready'; };
  // may the rider be at this spot: is the ground and everything solid there? (true outside the mapped city: nothing to wait for)
  const ready = (x, z) => { const [tx, tz] = at(x, z); if (!exists(tx, tz)) return true; const T = tiles.get(tx + ',' + tz); return !!T && T.solid; };
  // have the tile at a spot built before going on (the first load, and a jump on the map). step(): called between slices of work.
  async function loadAt(x, z, step = null) {
    const [tx, tz] = at(x, z); if (!exists(tx, tz)) return false; const pause = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); }); /* lets the page breathe; not a timer, because a browser slows the timers of a tab that is not in front to one a second */
    while (leaving.has(tx + ',' + tz)) unbuild(50); /* it was on its way out: let that finish before it is fetched again */
    for (let n = 0; n < 4000; n++) { const T = want(tx, tz); if (T.state === 'ready') { show(1e9); return true; } if (T.state === 'failed') { await new Promise((r) => setTimeout(r, 500)); T.retry = 0; continue; }
      if (T.state === 'fetch') { await T.promise; continue; }
      if (active && active !== T) { work(40); show(1e9); await pause(); continue; } /* another tile is half built: finish it first */
      if (T.state === 'data') begin(T);
      work(40); show(1e9); if (step) step(T); await pause(); }
    return false;
  }
  const loaded = () => [...tiles.values()].filter((T) => T.state === 'ready').map((T) => T.key);
  const busy = () => !!active || fetching > 0 || trash.length > 0 || leaving.size > 0 || showing.length > 0;
  const api = { update, ready, present, loadAt, loaded, busy, placesNear, tiles, stats, at, rectOf, exists, size: TS, pin: null, get active() { return active; } }; return api;
}
