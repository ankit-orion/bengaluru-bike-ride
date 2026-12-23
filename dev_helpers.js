// Test helpers for the ride (not loaded by the site). In the page's console: await import('/dev_helpers.js')
// Then: __put(__mk('Brigade Road', 5)); __auto(600, false, 2, __mk('Brigade Road', 5))
const R = window.__ride, b = R.bike, W = R.W;
document.getElementById('cover').style.display = 'none';
window.__ev = {};
if (!b.events.__h) { b.events.push = function (e) { window.__ev[e] = (window.__ev[e] || 0) + 1; return Array.prototype.push.call(this, e); }; b.events.__h = 1; }
window.__mk = (name, minW) => W.roads.list.filter((r) => r.name === name && r.w >= minW).sort((a, c) => c.len - a.len)[0];
window.__put = (road, i0 = 1) => { b.place(road.p[i0 * 2], road.p[i0 * 2 + 1], Math.atan2(road.p[i0 * 2 + 2] - road.p[i0 * 2], -(road.p[i0 * 2 + 3] - road.p[i0 * 2 + 1]))); return b.findRoom(); };
// drive along a road for a number of frames, keeping `lat` metres left of its middle; counts what went wrong
window.__auto = (frames, sprint, lat, road, thr = true) => {
  const st = { frames, inB: 0, vmax: 0, carOverlap: 0, pplHit: 0, stuck: 0, t0: performance.now() }; window.__ev = {}; b.keys.KeyW = thr; b.keys.ShiftLeft = !!sprint;
  for (let f = 0; f < frames; f++) {
    const n = W.roads.nearest(b.x, b.z, 60, road ? (r) => r.name === road.name : (r) => r.k <= 3);
    if (n && thr) { let tx = n.dx, tz = n.dz; const fx = Math.sin(b.h), fz = -Math.cos(b.h); if (tx * fx + tz * fz < 0) { tx = -tx; tz = -tz; } const want = Math.atan2(tx, -tz), lx = tz, lz = -tx, off = (b.x - n.px) * lx + (b.z - n.pz) * lz; let dh = want - b.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); const cmd = dh * 2.2 + (off - lat) * 0.08; b.keys.KeyD = cmd > 0.04; b.keys.KeyA = cmd < -0.04; }
    R.step(1, 1 / 30); st.vmax = Math.max(st.vmax, b.v); if (Math.abs(b.v) < 0.3) st.stuck++;
    const fx = Math.sin(b.h), fz = -Math.cos(b.h); for (const pr of b.ride.probes) if (b.inBuilding(b.x + fx * pr[0], b.z + fz * pr[0])) { st.inB++; break; }
    if (W.traffic) for (const c of W.traffic.active) { const cx = Math.sin(c.a), cz = Math.cos(c.a), rx = b.x - c.x, rz = b.z - c.z, al = Math.abs(rx * cx + rz * cz), sd = Math.abs(rx * cz - rz * cx), bc = Math.abs(fx * cx + fz * cz), bs = Math.sqrt(Math.max(0, 1 - bc * bc)); if (al < c.halfL + bc * b.halfL + bs * b.halfW - 0.3 && sd < c.halfW + bs * b.halfL + bc * b.halfW - 0.3) { st.carOverlap++; break; } }
    const sp = W.people.spots; if (sp) for (let i = 0; i < sp.n; i++) { const rx = sp.d[i * 2] - b.x, rz = sp.d[i * 2 + 1] - b.z; if (Math.abs(rx * fx + rz * fz) < b.halfL - 0.15 && Math.abs(rx * fz - rz * fx) < b.halfW - 0.15) { st.pplHit++; break; } }
  }
  b.keys.KeyW = b.keys.ShiftLeft = b.keys.KeyA = b.keys.KeyD = false; st.ms = +((performance.now() - st.t0) / frames).toFixed(1); st.v = +b.v.toFixed(1); st.vmax = +st.vmax.toFixed(1); st.ev = window.__ev; delete st.t0; return st;
};
// accelerate along a road, then hold a steering key: into whatever is beside it
window.__wall = (road, i0, accel, key, sprint) => {
  window.__put(road, i0); window.__ev = {}; let inB = 0, vm = 0, vHit = 0; b.keys.KeyW = true; b.keys.ShiftLeft = !!sprint;
  for (let f = 0; f < accel + 150; f++) { if (f === accel) b.keys[key] = true; const v0 = b.v; R.step(1, 1 / 30); vm = Math.max(vm, b.v); if (v0 - b.v > 4) vHit = Math.max(vHit, v0); const fx = Math.sin(b.h), fz = -Math.cos(b.h); for (const pr of b.ride.probes) if (b.inBuilding(b.x + fx * pr[0], b.z + fz * pr[0])) { inB++; break; } }
  b.keys.KeyW = b.keys.ShiftLeft = b.keys[key] = false; return { inB, vm: +vm.toFixed(1), vHit: +vHit.toFixed(1), v: +b.v.toFixed(1), ev: window.__ev };
};
// drive along a road, then steer into whatever is beside it; let go of everything shortly after the first knock and watch it come to rest
window.__crash = (ride, road, accel, key) => { b.setRide(ride); window.__put(road, 1); window.__ev = {}; let inB = 0, maxSpin = 0, maxSl = 0, maxDv = 0, vHit = 0, down = 0, nan = 0, tHit = -1, restT = -1, turned = 0, h0 = 0; b.keys.KeyW = true;
  for (let f = 0; f < accel + 240; f++) { if (f === accel) b.keys[key] = true; if (tHit >= 0 && f === tHit + 8) { b.keys.KeyW = false; b.keys[key] = false; } const v0 = b.v; b.hitDv = 0; const hb = b.h; R.step(1, 1 / 30); if (b.hitDv > 0) { if (tHit < 0) { tHit = f; vHit = v0; h0 = hb; } maxDv = Math.max(maxDv, b.hitDv); } maxSpin = Math.max(maxSpin, Math.abs(b.spin)); maxSl = Math.max(maxSl, Math.hypot(b.slx, b.slz)); if (b.down) down++; if (!isFinite(b.x + b.z + b.h + b.v)) nan++;
    const fx = Math.sin(b.h), fz = -Math.cos(b.h); for (const pr of b.ride.probes) if (b.inBuilding(b.x + fx * pr[0], b.z + fz * pr[0])) { inB++; break; } if (tHit >= 0 && restT < 0 && Math.abs(b.v) < 0.2 && Math.hypot(b.slx, b.slz) < 0.1 && !b.down) { restT = f - tHit; turned = Math.atan2(Math.sin(b.h - h0), Math.cos(b.h - h0)); } }
  b.keys.KeyW = false; b.keys[key] = false; return { vHit: +(vHit * 3.6).toFixed(0), dv: +maxDv.toFixed(1), spin: +maxSpin.toFixed(2), slide: +maxSl.toFixed(1), turnedDeg: +(turned * 57.3).toFixed(0), downFrames: down, inB, nan, restFrames: restT, lean: +b.lean.toFixed(2), ev: window.__ev }; };
export const ready = true;
// ---- tiles ----
// Ride along the main roads in one direction (heading in radians: 0 north, PI/2 east) for a number of frames, letting the page
// breathe between frames so that tiles can arrive. Reports the longest frame, the tile borders crossed, what was loaded and let go.
const breathe = () => new Promise((r) => { const ch = new MessageChannel(); ch.port1.onmessage = () => r(); ch.port2.postMessage(0); });
window.__cross = async (o = {}) => {
  const { ride = 'car', heading = Math.PI / 2, frames = 1500, sprint = true, kMax = 2, dt = 1 / 30, from = null, ghost = true, vcap = 30, rail = false } = o; const T = R.tiles, info = R.renderer.info;
  // ghost: other vehicles and people do not stop the ride (this is a test of the streets arriving, not of the driving)
  const keep = { th: W.traffic && W.traffic.hits, ph: W.people && W.people.hits }; if (ghost) { if (W.traffic) W.traffic.hits = () => false; if (W.people) { try { W.people.hits = () => false; } catch (e) { /* */ } } }
  if (b.rideId !== ride) b.setRide(ride); if (from) { T.pin = { x: from[0], z: from[1] }; await T.loadAt(from[0], from[1]); const n = rail ? null : W.roads.nearest(from[0], from[1], 400, (r) => r.k <= kMax); b.teleport(n ? n.px : from[0], n ? n.pz : from[1], heading); T.pin = null; for (let i = 0; i < 20; i++) { R.step(1, dt); await breathe(); } T.stats.longestStep = 0; T.stats.stepMax = {}; }
  const st = { ride, frames: 0, maxMs: 0, over33: 0, over50: 0, over100: 0, held: 0, notReady: 0, noGround: 0, borders: 0, vmax: 0, inB: 0, start: [Math.round(b.x), Math.round(b.z)], mem0: { ...info.memory }, memMax: { geometries: 0, textures: 0 }, tilesMax: 0, built0: T.stats.built, dropped0: T.stats.dropped, held0: T.stats.held, slow: [] };
  let key = T.at(b.x, b.z).join(','), tAll = 0; window.__ev = {}; const wx = Math.sin(heading), wz = -Math.cos(heading);
  // rail: the rider is carried along a dead straight line at vcap whatever stands in the way (every frame is still a full game frame:
  // tiles, traffic, people, picture). The autopilot below cannot hold a road for kilometres; this is the test of the streets arriving.
  let rx = b.x, rz = b.z; st.tilesSeen = [key];
  for (let f = 0; f < frames; f++) {
    // steer: along the nearest main road, in the direction asked for; pulled back towards the line when it wanders
    const n = W.roads.nearest(b.x + wx * 14, b.z + wz * 14, 80, (r) => r.k <= kMax && (Math.abs(((r.p[r.p.length - 2] - r.p[0]) * wx + (r.p[r.p.length - 1] - r.p[1]) * wz)) > r.len * 0.5));
    let want = heading; if (n) { let tx = n.dx, tz = n.dz; if (tx * wx + tz * wz < 0) { tx = -tx; tz = -tz; } const lx = tz, lz = -tx, off = (b.x - n.px) * lx + (b.z - n.pz) * lz, lat = n.r.ow ? 0 : Math.min(2.2, n.r.w * 0.22); want = Math.atan2(tx, -tz) + Math.max(-0.5, Math.min(0.5, (off - lat) * 0.06)); }
    let dh = want - b.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); b.keys.KeyD = dh > 0.03; b.keys.KeyA = dh < -0.03; b.keys.KeyW = b.v < vcap; b.keys.ShiftLeft = !!sprint;
    /* the game holds the rider (it skips the bike's own step) while the streets ahead are not there; a rider on the rail obeys the same sign */
    const waitEl = document.getElementById('sayNote'), waiting = rail && waitEl && !waitEl.hidden && /Loading the streets/.test(waitEl.textContent); if (waiting) st.held++;
    if (rail && !waiting) { rx += wx * vcap * dt; rz += wz * vcap * dt; b.x = rx; b.z = rz; b.h = heading; b.v = vcap; if ('stun' in b) b.stun = 0; }
    const t0 = performance.now(); R.step(1, dt); const ms = performance.now() - t0; tAll += ms; st.frames++; if (ms > st.maxMs) st.maxMs = ms; if (ms > 33) st.over33++; if (ms > 50) { st.over50++; if (st.slow.length < 12) st.slow.push([f, Math.round(ms), T.active ? T.active.key + ' ' + T.active.stage : '']); } if (ms > 100) st.over100++;
    st.vmax = Math.max(st.vmax, b.v); const k2 = T.at(b.x, b.z).join(','); if (k2 !== key) { key = k2; st.borders++; st.tilesSeen.push(k2); }
    if (!T.ready(b.x, b.z)) st.notReady++; else if (T.exists(...T.at(b.x, b.z)) && !W.ground.store.roadPolys.has(Math.floor((b.x - W.meta.x0) / W.meta.cell) + ',' + Math.floor((b.z - W.meta.z0) / W.meta.cell)) && W.ground.onRoad(b.x, b.z) === false && W.roads.nearest(b.x, b.z, 3)) st.noGround++;
    if (b.inBuilding(b.x, b.z)) st.inB++;
    st.memMax.geometries = Math.max(st.memMax.geometries, info.memory.geometries); st.memMax.textures = Math.max(st.memMax.textures, info.memory.textures); st.tilesMax = Math.max(st.tilesMax, T.loaded().length);
    if (rail && !T.exists(...T.at(rx + wx * 60, rz + wz * 60))) break; /* the end of the downloaded city */
    if (f % 2 === 0) await breathe();
  }
  if (ghost) { if (W.traffic) W.traffic.hits = keep.th; if (W.people) { try { W.people.hits = keep.ph; } catch (e) { /* */ } } }
  b.keys.KeyW = b.keys.ShiftLeft = b.keys.KeyA = b.keys.KeyD = false; st.end = [Math.round(b.x), Math.round(b.z)]; st.dist = Math.round(Math.hypot(st.end[0] - st.start[0], st.end[1] - st.start[1])); st.avgMs = +(tAll / st.frames).toFixed(1); st.maxMs = Math.round(st.maxMs); st.vmax = Math.round(st.vmax * 3.6);
  st.mem1 = { ...info.memory }; st.built = T.stats.built - st.built0; st.dropped = T.stats.dropped - st.dropped0; st.heldTimes = T.stats.held - st.held0; st.loaded = T.loaded(); st.longestStep = T.stats.longestStep + ' ms at ' + T.stats.longestStepAt; st.stepMax = { ...T.stats.stepMax }; st.removeStepMax = T.stats.removeStepMax; st.ev = window.__ev; return st;
};
// wait until nothing is being fetched, built or thrown away (frames are stepped meanwhile)
window.__settle = async (max = 3000) => { let n = 0; while (R.tiles.busy() && n++ < max) { R.step(1, 1 / 30); await breathe(); } for (let i = 0; i < 40; i++) { R.step(1, 1 / 30); await breathe(); } return { frames: n, loaded: R.tiles.loaded(), mem: { ...R.renderer.info.memory } }; };
