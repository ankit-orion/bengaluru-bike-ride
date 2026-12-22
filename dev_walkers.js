// Test helper for the people on foot (not loaded by the site). In the page's console:
//   const P = await import('/dev_walkers.js?' + Date.now()); P.probe(300, { drive: null })      stand still and watch
//   P.probe(600, { drive: () => __auto(1, false, 2, road) })                                    watch while something moves the bike
// It listens to every walker the crowd places, frame by frame, and reports how each one moved against how it was drawn:
//   face: degrees between the way the body faces and the way it actually moved (only while moving faster than 0.2 m/s)
//   turn: degrees a second the body turned
//   slip: metres a second it moved across the way it faces
//   skate: metres a second between the ground it covered along its facing and the ground its walk cycle covered
//   glide: metres a second moved by someone drawn in a standing clip
//   skateStraight: skate while turning less than 60 degrees a second; inWall / inCar / onBike: frames with someone's middle inside a building, a vehicle, the player
//   deadStops: times a walker went from more than 0.5 m/s to nothing in one frame
const R = window.__ride;
const pct = (a, p) => { if (!a.length) return 0; const s = Float64Array.from(a).sort(); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const sum = (a) => ({ n: a.length, mean: +(a.reduce((x, y) => x + y, 0) / (a.length || 1)).toFixed(3), p50: +pct(a, 0.5).toFixed(3), p95: +pct(a, 0.95).toFixed(3), p99: +pct(a, 0.99).toFixed(3), max: +(a.length ? Math.max(...a) : 0).toFixed(3) });
export function probe(frames = 300, { drive = null, dt = 1 / 30, near = 60, people = R.W.people, eye = R.bike, uniforms = null, step = null } = {}) {
  const crowd = people.crowd, add = crowd.add, prev = new Map(); let cur = new Map(), t = 0;
  const face = [], turn = [], slip = [], skate = [], skateStraight = [], glide = [], speed = []; let jumps = 0, samples = 0, worst = null, inWall = 0, inCar = 0, onBike = 0, stops = 0;
  const W = R.W, inB = (x, z) => { if (!W || !W.bld) return false; for (const b of W.bld.grid.at(x, z)) { if (x < b.bb[0] || x > b.bb[2] || z < b.bb[1] || z > b.bb[3]) continue; let c = false; const g = b.ring, n = g.length; for (let i = 0, j = n - 2; i < n; j = i, i += 2) { const az = g[i + 1], bz = g[j + 1]; if ((az > z) !== (bz > z) && x < ((g[j] - g[i]) * (z - az)) / (bz - az) + g[i]) c = !c; } if (c) return true; } return false; };
  // is the middle of a person inside a vehicle's outline (shrunk by 5 cm)?
  const inBox = (x, z, cx, cz, a, hl, hw, pad = -0.05) => { const dx = x - cx, dz = z - cz, s = Math.sin(a), c = Math.cos(a); return Math.abs(dx * s + dz * c) < hl + pad && Math.abs(dx * c - dz * s) < hw + pad; };
  let touchCar = 0, touchBike = 0; const touches = []; // the middle of a person within 15 cm of a vehicle's outline: the body (27 cm) is well into it
  crowd.add = function (av, clip, x, y, z, angle, scale, wide, phase, rate, dist, tint) { cur.set(av.name + '|' + scale + '|' + wide + '|' + tint, { x, z, a: angle, clip, ph: phase, rate, scale, dist, y }); return add.apply(this, arguments); };
  try {
    for (let f = 0; f < frames; f++) {
      cur = new Map(); if (drive) drive(f); else if (step) step(dt); else R.step(1, dt); t += dt;
      for (const [k, c] of cur) { const p = prev.get(k); prev.set(k, c); c.t = t; if (!p || p.f !== f - 1) { c.f = f; continue; } c.f = f; if (c.dist > near) continue;
        const dx = c.x - p.x, dz = c.z - p.z, d = Math.hypot(dx, dz), v = d / dt; if (d > 0.5) { jumps++; continue; } samples++;
        if (inB(c.x, c.z)) inWall++; const T = W && W.traffic; if (T) { let hit = false; for (const q of T.active) if (inBox(c.x, c.z, q.x, q.z, q.a, q.halfL, q.halfW)) { hit = true; break; } if (!hit) for (const q of T.nearParked) if (inBox(c.x, c.z, q.x, q.z, q.a, q.hl, q.hw)) { hit = true; break; } if (hit) inCar++; hit = false; for (const q of T.active) if (inBox(c.x, c.z, q.x, q.z, q.a, q.halfL, q.halfW, 0.15)) { hit = true; if (touches.length < 8) touches.push({ f, who: k.split('|')[0], pv: +v.toFixed(2), carV: +q.v.toFixed(2), clip: c.clip.id, x: +c.x.toFixed(1), z: +c.z.toFixed(1) }); break; } if (!hit) for (const q of T.nearParked) if (inBox(c.x, c.z, q.x, q.z, q.a, q.hl, q.hw, 0.15)) { hit = true; if (touches.length < 8) touches.push({ f, who: k.split('|')[0], pv: +v.toFixed(2), parked: 1, clip: c.clip.id, x: +c.x.toFixed(1), z: +c.z.toFixed(1) }); break; } if (hit) touchCar++; }
        if (eye && eye.h !== undefined && inBox(c.x, c.z, eye.x, eye.z, Math.PI - eye.h, eye.halfL || 0.9, eye.halfW || 0.36, 0.15)) touchBike++;
        if (eye && eye.h !== undefined && inBox(c.x, c.z, eye.x, eye.z, Math.PI - eye.h, eye.halfL || 0.9, eye.halfW || 0.36)) onBike++;
        if (c.clip.speed && p.v > 0.5 && v < 0.02) stops++; c.v = v;
        const fx = Math.sin(c.a), fz = Math.cos(c.a), fwd = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx) / dt;
        let da = c.a - p.a; da = Math.abs(Math.atan2(Math.sin(da), Math.cos(da))) * 57.2958 / dt; turn.push(da); slip.push(side); speed.push(v);
        if (v > 0.2) { const an = Math.abs(Math.atan2(dx * fz - dz * fx, fwd)) * 57.2958; face.push(an); if (!worst || an > worst.face) worst = { face: +an.toFixed(1), v: +v.toFixed(2), x: +c.x.toFixed(1), z: +c.z.toFixed(1), clip: c.clip.id }; }
        // the ground the clip covered since the last frame: the same clip, its phase in seconds plus what the shader adds from the clock
        if (c.clip === p.clip) { let dph = c.ph - p.ph; const dur = c.clip.frames / c.clip.fps; if (dph < -dur / 2) dph += dur; const adv = (dph + c.rate * dt) * (c.clip.speed || 0) * c.scale; if (c.clip.speed) { skate.push(Math.abs(fwd - adv) / dt); if (da < 60) skateStraight.push(Math.abs(fwd - adv) / dt); } else glide.push(v); } else if (!c.clip.speed) glide.push(v);
      }
    }
  } finally { crowd.add = add; }
  return { frames, samples, jumps, face: sum(face), turn: sum(turn), slip: sum(slip), skate: sum(skate), skateStraight: sum(skateStraight), inWall, inCar, onBike, touchCar, touchBike, touches, deadStops: stops, glide: sum(glide), speed: sum(speed), slipOver03: slip.filter((s) => s > 0.3).length, faceOver20: face.filter((s) => s > 20).length, turnOver220: turn.filter((s) => s > 220).length, glideOver01: glide.filter((s) => s > 0.1).length, worst };
}

// the three standard runs, one per call (each is a few hundred frames): 'still' at the start of the ride, 'church' riding slowly
// down Church Street among the people in the street, 'mg' along MG Road beside its footpaths and traffic
export async function run(which) {
  await import('/dev_helpers.js?' + Date.now()); const b = R.bike, short = (o) => { const k = {}; for (const n of ['face', 'turn', 'slip', 'skate', 'skateStraight', 'glide']) k[n] = [o[n].mean, o[n].p95, o[n].p99, o[n].max].join(' / '); return Object.assign(k, { samples: o.samples, jumps: o.jumps, faceOver20: o.faceOver20, turnOver220: o.turnOver220, slipOver03: o.slipOver03, glideOver01: o.glideOver01, deadStops: o.deadStops, inWall: o.inWall, inCar: o.inCar, onBike: o.onBike, touchCar: o.touchCar, touchBike: o.touchBike, touches: o.touches, worst: o.worst }); };
  if (which === 'still') return short(probe(300, {}));
  const road = which === 'mg' ? window.__mk('Mahatma Gandhi Road', 8) : which === 'church' ? window.__mk('Church Street', 4) : window.__mk(which, 4), lat = which === 'church' ? 1.5 : 3, vv = which === 'church' ? 4.5 : 7; window.__put(road, 1); R.step(5, 1 / 30);
  const o = short(probe(600, { drive: () => { window.__auto(1, false, lat, road, b.v < vv); } })); o.at = [Math.round(b.x), Math.round(b.z)]; return o;
}

// ---------- pictures ----------
// view(x, y, z, tx, ty, tz, fov): draw the scene once from a camera of our own (the ride's camera is put back afterwards) and return a canvas
const T = R.THREE;
export function view(x, y, z, tx, ty, tz, fov = 40) {
  const cam = R.camera, p = cam.position.clone(), q = cam.quaternion.clone(), f = cam.fov; cam.position.set(x, y, z); cam.up.set(0, 1, 0); cam.lookAt(tx, ty, tz); cam.fov = fov; cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
  if (R.post) R.post.render(); else R.renderer.render(R.scene, cam); const src = R.renderer.domElement, c = document.createElement('canvas'); c.width = src.width; c.height = src.height; c.getContext('2d').drawImage(src, 0, 0);
  cam.position.copy(p); cam.quaternion.copy(q); cam.fov = f; cam.updateProjectionMatrix(); return c;
}
// put a canvas over the page (so a screenshot shows it); show(null) takes it away
export function show(c) { let el = document.getElementById('__shot'); if (el) el.remove(); if (!c) return; c.id = '__shot'; c.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;object-fit:contain;background:#111;z-index:99999'; document.body.appendChild(c); return [c.width, c.height]; }
// several canvases side by side in rows
export function sheet(list, cols = 4, w = 640) { const h = Math.round((w * list[0].height) / list[0].width), rows = Math.ceil(list.length / cols), c = document.createElement('canvas'); c.width = cols * w; c.height = rows * h; const g = c.getContext('2d'); list.forEach((s, i) => g.drawImage(s, (i % cols) * w, Math.floor(i / cols) * h, w, h)); return c; }
// save a canvas as a JPG through the browser's own download (it lands in the Downloads folder)
export function save(c, name, q = 0.9) { return new Promise((ok) => c.toBlob((b) => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; document.body.appendChild(a); a.click(); a.remove(); ok(b.size); }, 'image/jpeg', q)); }
// step until somebody within `near` metres of the bike is turning faster than `rate` degrees a second; returns where they are
export function findTurning(rate = 100, near = 30, maxFrames = 600, dt = 1 / 30) {
  const crowd = R.W.people.crowd, add = crowd.add, prev = new Map(); let cur = new Map(), hit = null;
  crowd.add = function (av, clip, x, y, z, angle, scale, wide, phase, r, dist) { cur.set(av.name + '|' + scale + '|' + wide, { x, z, a: angle, dist, clip: clip.id }); return add.apply(this, arguments); };
  try { for (let f = 0; f < maxFrames && !hit; f++) { cur = new Map(); R.step(1, dt); for (const [k, c] of cur) { const p = prev.get(k); if (p && c.dist < near) { let da = c.a - p.a; da = Math.abs(Math.atan2(Math.sin(da), Math.cos(da))) * 57.2958 / dt; if (da > rate && da < 400) { hit = { x: c.x, z: c.z, a: c.a, rate: Math.round(da), f, clip: c.clip, key: k }; break; } } } prev.clear(); for (const [k, c] of cur) prev.set(k, c); } } finally { crowd.add = add; }
  return hit;
}
