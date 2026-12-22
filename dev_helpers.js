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
