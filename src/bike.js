import { THREE, clamp, damp, pip, smooth, wrapPi } from './core.js';
import { KERB, WATER_Y } from './ground.js';
import { makeBike } from './bikemodel.js';
import { loadRider } from './rider.js';
import * as BG from './bikegeom.js';
// A phone held upright: the angle is measured top to bottom, so the same number shows a narrow slice of the street. Open it up
// until the picture is as wide as on a screen 1.2 times wider than tall, but never past 96 degrees, where the edges stretch.
export function tallFov(fov, aspect) { if (!(aspect < 1.2)) return fov; return Math.min(96, 2 * Math.atan(Math.tan(fov * Math.PI / 360) * 1.2 / aspect) * 180 / Math.PI); }
import { makeSolid } from './physics.js';
import { RIDES, makeMotor } from './rides.js';

// The ride: its physics, the cycle and rider models, and the two cameras (the rider's eyes, and a chase view).
const PROBES = [[0.6, 0.26], [0.02, 0.3], [-0.62, 0.26]], RING = []; for (let k = 0; k < 16; k++) RING.push(Math.cos((k * Math.PI) / 8), Math.sin((k * Math.PI) / 8)); // the cycle's three circles (metres ahead of its middle, radius), and the directions tried when one is stuck
// what the traffic weighs, for knocks (kg)
const MASS = { hatch: 1050, sedan: 1300, suv: 1900, tempo: 3500, bus: 12000, auto: 400, scooter: 170, motorbike: 210 };
const GAME_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyV', 'KeyC', 'KeyT', 'Space', 'Digit1', 'Digit2', 'Digit3', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
export class Bike {
  constructor(ctx) {
    this.ctx = ctx; this.x = 0; this.z = 0; this.h = 0; this.v = 0; this.y = 0; this.steer = 0; this.lean = 0; this.lookYaw = 0; this.lookPitch = 0; this.lookIdle = 9; this.dist = 0; this.wheelSpin = 0; this.events = []; this.pedal = 0; this.braking = 0; this.bump = 0;
    this.keys = {}; this.touch = null; this.enabled = false; this.ride = RIDES.cycle; this.rideId = 'cycle'; this.halfL = RIDES.cycle.halfL; this.halfW = RIDES.cycle.halfW; this.motors = {}; this.motor = null; this.roll = 0; this.throttle = 0; this.gear = 0; this.shift = 0; this.rev = 0; this.leanV = 0; this.pitch = 0; this.pitchV = 0; this.delta = 0; this.yawRate = 0; this.along = 0; this._sv = new THREE.Vector3();
    const m = makeBike(); this.model = m; this.group = new THREE.Group(); this.group.add(m.root); ctx.scene.add(this.group); this.group.visible = false; m.root.traverse((o) => { if (o.isMesh) o.receiveShadow = true; });
    // crank angle (0: right pedal at the top), which view is up, and where the chase camera is looking from
    this.slx = 0; this.slz = 0; this.spin = 0; this.down = null; this.sink = null; this.stun = 0; this.hitDv = 0; // after a knock: sideways speed (world), spin, lying on its side, in the water, engine cut
    this.crank = 1.2; this.steerAngle = 0; this.view = 'fpp'; try { if (localStorage.getItem('ride.view') === 'tpp') this.view = 'tpp'; } catch (e) { /* private window */ } this.camYaw = null; this.camDist = 3.6; this.rider = null; this.eye = [0, 1.56, 0.42]; // first-person eye: behind and above the bars, so they and the arms are in view
    this.riderReady = loadRider().then((r) => { this.rider = r; m.root.add(r.group); m.root.add(r.extras); r.shoulder = [0.2, this.eye[1] - 0.29, this.eye[2] + 0.02]; r.setHead(this.view === 'tpp'); }).catch((e) => console.warn('rider not loaded (' + e.message + ')'));
    const el = ctx.canvas;
    addEventListener('keydown', (e) => { if (e.metaKey || e.ctrlKey || e.altKey) return; this.keys[e.code] = true; if (this.enabled && GAME_KEYS.has(e.code)) e.preventDefault(); if ((e.code === 'KeyV' || e.code === 'KeyC') && this.enabled && !e.repeat) this.toggleView(); if (this.enabled && !e.repeat && /^Digit[123]$/.test(e.code)) this.setRide(['cycle', 'moto', 'car'][+e.code.slice(5) - 1], true); if (e.code === 'Space' && this.enabled) { this.events.push('bell'); e.preventDefault(); } if (e.code.startsWith('Arrow')) e.preventDefault(); });
    addEventListener('keyup', (e) => { this.keys[e.code] = false; }); addEventListener('blur', () => { this.keys = {}; });
    let drag = null;
    el.addEventListener('pointerdown', (e) => { if (!this.enabled) return; if (e.pointerType === 'touch' && !this.pad) { this.touch = { id: e.pointerId, x0: e.clientX, x: e.clientX, y0: e.clientY, y: e.clientY }; } else { drag = { x: e.clientX, y: e.clientY }; } el.setPointerCapture(e.pointerId); });
    el.addEventListener('pointermove', (e) => { if (this.touch && e.pointerId === this.touch.id) { this.touch.x = e.clientX; this.touch.y = e.clientY; } else if (drag) { this.lookYaw = clamp(this.lookYaw + (e.clientX - drag.x) * 0.0045, -2.4, 2.4); this.lookPitch = clamp(this.lookPitch - (e.clientY - drag.y) * 0.0035, -0.9, 0.75); drag.x = e.clientX; drag.y = e.clientY; this.lookIdle = 0; } });
    const end = (e) => { if (this.touch && e.pointerId === this.touch.id) this.touch = null; drag = null; }; el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  }
  // change what is ridden: the cycle, the motorbike or the supercar (built the first time it is asked for)
  setRide(id, keepPlace) {
    let R = RIDES[id] || RIDES.cycle;
    if (R.kind && !this.motors[R.id]) { try { const mo = makeMotor(R); mo.root.visible = false; if (mo.wheelbase > 0.5) { R.wb = mo.wheelbase; R.rearB = mo.rearB; } this.motors[R.id] = mo; this.group.add(mo.root); } catch (e) { console.warn(R.name + ' not built (' + e.message + ')'); R = RIDES.cycle; } }
    if (R === this.ride) return R.id;
    this.ride = R; this.rideId = R.id; this.halfL = R.halfL; this.halfW = R.halfW; this.motor = R.kind ? this.motors[R.id] : null; this.model.root.visible = !R.kind; for (const k in this.motors) this.motors[k].root.visible = k === R.id;
    this.eye = (R.kind && this.motor && this.motor.eye && (R.kind === 'supercar' ? this.motor.eye : [0, this.motor.eye[1], this.motor.eye[2]])) || R.eye; this.v = 0; this.lean = 0; this.leanV = 0; this.pitch = 0; this.pitchV = 0; this.steer = 0; this.delta = 0; this.gear = 0; this.shift = 0; this.rev = 0; this.throttle = 0; this.camYaw = null; this.camDist = R.cam.d; this.touching = 0; this.lookYaw = 0; this.lookPitch = 0;
    try { localStorage.setItem('ride.vehicle', R.id); } catch (e) { /* private window */ } if (keepPlace) this.findRoom(); if (this.onRide) this.onRide(R); return R.id;
  }
  // is the whole vehicle clear of walls, trunks, furniture and other vehicles here?
  fits(x, z, h) { const fx = Math.sin(h), fz = -Math.cos(h); for (const pr of this.ride.probes) if (this.solidAt(x + fx * pr[0], z + fz * pr[0], pr[1] + 0.12)) return false; return true; }
  // move to the nearest spot where it fits: tried along its own line first, then to either side
  findRoom() { if (this.fits(this.x, this.z, this.h)) return true; const fx = Math.sin(this.h), fz = -Math.cos(this.h), rx = -fz, rz = fx; for (let d = 1; d <= 40; d += 1) for (const sd of [0, 1.2, -1.2, 2.4, -2.4, 3.8, -3.8]) for (const al of [d, -d]) { const x = this.x + fx * al + rx * sd, z = this.z + fz * al + rz * sd; if (this.fits(x, z, this.h)) { this.x = x; this.z = z; this.y = this.restY(x, z); return true; } } return false; }
  // whoever rides the motorbike or drives the car is one of the seated people the traffic uses: listed each frame after the traffic's own
  seatRider(rd, cam) { const R = this.ride, mo = this.motor; if (!mo || !mo.seat || !rd || !this.group.visible || !R.pose) return; if (this.view !== 'tpp' && !R.fppRider) return;
    (mo.bodyG || mo.turn).updateWorldMatrix(true, false); const p = this._sv.copy(mo.seat); if (R.seatUp) p.y += R.seatUp; p.applyMatrix4((mo.bodyG || mo.turn).matrixWorld); rd.add(p.x, p.y, p.z, Math.PI - this.h, -this.lean /* the people's roll is the other way round from the ride's */, R.pose, 9001, Math.hypot(cam.position.x - p.x, cam.position.z - p.z), R.helmet || 0, (R.kind === 'supercar' ? 2 : 1) | (R.suit ? 4 : 0)); }
  toggleView() { this.view = this.view === 'tpp' ? 'fpp' : 'tpp'; this.camYaw = null; this.lookYaw = 0; this.lookPitch = 0; if (this.rider) this.rider.setHead(this.view === 'tpp'); try { localStorage.setItem('ride.view', this.view); } catch (e) { /* private window */ } if (this.onView) this.onView(this.view); }
  camBlocked(x, z, y) { if (this.inBuilding(x, z)) return true; const tr = this.ctx.trees; if (tr && y < this.y + 3.2) for (const t of tr.grid.at(x, z)) if (Math.hypot(t.x - x, t.z - z) < t.r + 0.3) return true; return false; }
  inBuilding(x, z) { for (const b of this.ctx.bld.grid.at(x, z)) { if (x < b.bb[0] || x > b.bb[2] || z < b.bb[1] || z > b.bb[3]) continue; if (pip(b.ring, x, z)) { let hole = false; for (const h of b.holes) if (pip(h, x, z)) { hole = true; break; } if (!hole) return true; } } return false; }
  // put down somewhere else, at rest: a clear spot is found near it and the camera starts again behind
  teleport(x, z, h) { this.place(x, z, h); this.lean = this.leanV = this.steer = this.throttle = this.roll = this.pitch = this.pitchV = this.delta = this.yawRate = this.along = 0; this.gear = 0; this.shift = 0; this.rev = 0; this.touching = 0; this.slx = this.slz = this.spin = this.stun = 0; this.down = null; this.sink = null; this.camYaw = null; this.lookYaw = this.lookPitch = 0; for (const c in this.keys) this.keys[c] = false; return this.findRoom(); }
  place(x, z, h) { this.x = x; this.z = z; this.h = h; this.v = 0; this.y = this.restY(x, z); this.targetY = this.y; this.slope = 0; }
  // does a circle of radius rad at (x, z) touch anything solid: walls, trunks, street furniture, people, vehicles, the edge of the map?
  solidAt(x, z, rad) { const w = this.ctx, B = w.meta.bound; if (x < B.x0 + 30 || x > B.x1 - 30 || z < B.z0 + 30 || z > B.z1 - 30) return true; if (!this.solid) this.solid = makeSolid(w);
    this.hitCar = null; const F = w.fly; if (F && F.solid(x, z, rad, this.y)) return true;
    if (this.y > 1.7) { if (w.traffic && w.traffic.hits(x, z, rad, this.y)) { this.hitCar = w.traffic.hitCar; return true; } return false; } // up on a flyover: the street below is not in the way
    if (this.solid.hit(x, z, rad) || (w.people && w.people.hits && w.people.hits(x, z, rad))) return true; if (w.traffic && w.traffic.hits(x, z, rad, this.y)) { this.hitCar = w.traffic.hitCar; return true; } return false; }
  // the height something put down at (x, z) stands at: on the deck when the nearest road there is a flyover, else road or kerb
  restY(x, z) { const w = this.ctx, F = w.fly; if (F && F.count) { const n = w.roads.nearest(x, z, 9); if (n && n.r.h) { const h = F.heightOn(n); if (h > 0.3 && n.d < n.r.w / 2) return h; } } return w.ground.onRoad(x, z) ? 0 : KERB; }
  blocked(x, z) {
    const w = this.ctx; const B = w.meta.bound; if (x < B.x0 + 30 || x > B.x1 - 30 || z < B.z0 + 30 || z > B.z1 - 30) return true;
    for (const b of w.bld.grid.at(x, z)) { if (x < b.bb[0] || x > b.bb[2] || z < b.bb[1] || z > b.bb[3]) continue; if (pip(b.ring, x, z)) { let hole = false; for (const h of b.holes) if (pip(h, x, z)) { hole = true; break; } if (!hole) return true; } }
    if (w.trees) for (const t of w.trees.grid.at(x, z)) if (Math.hypot(t.x - x, t.z - z) < t.r + 0.22) return true;
    if (w.people && w.people.hits && w.people.hits(x, z, 0.32)) return true;
    if (w.solids && w.solids.hits && w.solids.hits(x, z, 0.3)) return true;
    if (w.metro) for (const p of w.metro.piers) if (Math.hypot(p[0] - x, p[1] - z) < 1.25) return true;
    if (w.traffic && w.traffic.hits(x, z, 0.35)) return true;
    return false;
  }
  update(dt) {
    const k = this.keys, t = this.touch; let thr = (k.KeyW || k.ArrowUp ? 1 : 0), brk = (k.KeyS || k.ArrowDown ? 1 : 0), st = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0); const sprint = k.ShiftLeft || k.ShiftRight;
    if (t) { thr = 1; st = clamp((t.x - t.x0) / 90, -1, 1); if (t.y - t.y0 > 70) { thr = 0; brk = 1; } }
    if (!this.enabled) { thr = 0; brk = 0; st = 0; }
    if (this.stun > 0) { this.stun -= dt; thr = 0; } if (this.down) { thr = 0; brk = 0; st = 0; } if (this.sink) { thr = 0; brk = 0; st *= 0.15; }
    const R = this.ride, motor = !!R.kind, v0 = this.v; this.pedal = thr; this.braking = brk;
    if (motor) {
      // an engine and a gearbox: the throttle comes on over a quarter of a second, the push is what the tyres can take at low speed and what the
      // engine's power gives at high speed, and each change up cuts the drive for a moment
      this.throttle = thr ? Math.min(1, this.throttle + 4 * dt) : Math.max(0, this.throttle - 7 * dt);
      const G = R.gears; let g = Math.min(this.gear, G.length - 1); if (this.v > G[g] * 0.985 && g < G.length - 1) { g++; this.shift = R.shift; } else if (g > 0 && this.v < G[g - 1] * 0.62) g--; this.gear = g; if (this.shift > 0) this.shift -= dt;
      if (this.v >= 0 && this.throttle > 0 && !(this.shift > 0) && this.v < G[G.length - 1]) this.v += Math.min(R.acc, R.power / Math.max(this.v, 1)) * this.throttle * dt;
      this.rev = clamp(Math.max(Math.max(0, this.v) / G[g], g ? 0 : this.throttle * 0.24), 0, 1);
      if (this.v > 0) this.v -= (R.drag0 + R.drag2 * this.v * this.v + (this.throttle > 0 ? 0 : R.engBrake)) * dt;
    } else {
      this.throttle = thr ? (sprint ? 1 : 0.7) : 0;
      const vmax = sprint ? R.sprint : R.vmax; if (thr && this.v < vmax) this.v += (sprint ? R.accSprint : R.acc) * (1 - (this.v / vmax) * R.fade) * dt;
      if (this.v > 0) this.v -= (R.drag0 + R.drag2 * this.v * this.v + (this.y > 0.1 ? 0.12 : 0)) * dt; if (!thr && this.v > vmax) this.v -= 1.2 * dt;
    }
    // S brakes while rolling forward; held at a standstill it walks the cycle backward (or puts the car in reverse)
    if (this.v > 0) { if (brk) this.v -= (R.brake + (R.brake2 || 0) * this.v * this.v) * dt; if (this.v < 0) this.v = 0; this.revHold = this.v > 0.05 ? 0 : (brk ? (this.revHold || 0) + dt : 0); }
    if (this.v <= 0) { if (brk && !thr) { this.revHold = (this.revHold || 0) + dt; if (this.revHold > 0.4) this.v = Math.max(-R.rev, this.v - R.revAcc * dt); } else { this.revHold = 0; this.v = Math.min(0, this.v + (thr ? 7 : 2.2) * dt); } }
    this.reversing = this.v < -0.02;
    // the bars or the steering wheel are turned at a steady rate and come back a little faster
    { const sr = (st && Math.sign(st) !== -Math.sign(this.steer) ? R.steerIn : R.steerOut) * dt; this.steer += clamp(st - this.steer, -sr, sr); }
    // How it turns (om: radians a second, to the right).
    // A car follows its front wheels: they turn as far as the steering lock allows at low speed and only as far as the tyres can hold at high speed.
    // Two wheels lean first: steering asks for a lean, the machine rolls over to it in about half a second, and the lean is what bends its path,
    // so it leans into a turn before it turns and stands up again as it straightens. At walking pace the bars steer it directly.
    const av = Math.abs(this.v); let om, latA = 0;
    if (R.wb && !R.leanMax) {
      const grip = Math.min(R.alatMax, R.alat + R.aero * av * av), dmax = Math.min(R.lock, Math.atan((R.wb * grip) / Math.max(av * av, 0.01))); this.delta = this.steer * dmax; om = (this.v / R.wb) * Math.tan(this.delta); latA = om * this.v;
      const k = R.rollW * R.rollW; this.leanV += ((R.roll * latA * 0.1 - this.lean) * k - this.leanV * 2 * 0.45 * R.rollW) * dt; this.lean += this.leanV * dt;
    } else {
      // two wheels answer the bars at once (as tightly as the steering allows at low speed, as the tyres allow at speed) and lean over by what
      // that turn needs, quickly and without swinging past it, so the machine never keeps turning after the bars are let go
      om = this.steer * Math.min(av / R.rmin, R.alat / Math.max(av, 0.5)) * (this.v < 0 ? -1 : 1) + this.steer * R.spot * (this.touching > 0 ? 2.2 : 1) * Math.max(0, 1 - av / 1.5) * (this.v < -0.05 ? -1 : 1); latA = om * this.v;
      const dn = this.down, cmd = dn && !dn.up ? dn.lean : -clamp(Math.atan((om * av) / 9.81), -R.leanMax, R.leanMax) + (R.kind || dn ? 0 : (this.stand || 0) * 0.13) /* stopped, the cycle rests over on the rider's left foot */, lw = dn ? (dn.up ? 4.5 : 10) : R.leanW, k = lw * lw; this.leanV += ((cmd - this.lean) * k - this.leanV * 2 * R.leanZ * lw) * dt; this.lean += this.leanV * dt; if (dn) om = 0; { const lim = R.leanMax + 0.02; if (Math.abs(this.lean) > lim) { this.lean = Math.sign(this.lean) * lim; if (this.leanV * this.lean > 0) this.leanV *= -0.2; /* its lowest parts would touch the road beyond this */ } }
      this.delta = clamp(Math.atan2(R.wb * om * (this.v < 0 ? -1 : 1), Math.max(av, 1.2)) + this.steer * 0.3 * Math.max(0, 1 - av / 1.2), -R.barMax, R.barMax);
    }
    this.yawRate = om; if (this.v > 0) this.v = Math.max(0, this.v - R.scrub * Math.abs(latA) * dt);
    // the body squats under power and dives under the brakes, on its springs
    { const a = clamp((this.v - v0) / Math.max(dt, 1e-3), -26, 16); this.along = damp(this.along, a, 12, dt); const pw = R.pitchW || 9, k = pw * pw; this.pitchV += (((R.pitchK || 0) * this.along - this.pitch) * k - this.pitchV * 2 * 0.5 * pw) * dt; this.pitch += this.pitchV * dt; }
    // move, then settle against whatever is solid: the cycle is three circles (front wheel, frame, back wheel). A circle
    // that ends up inside something is moved to the nearest clear spot, which also tells which way the surface faces: the
    // cycle then loses the speed it had into that surface and keeps the rest, so it slides along a wall or a bus and stops
    // dead (with a knock back) only when it hits square on. A push on the front or back wheel turns the cycle as well.
    // A fast vehicle is moved in short steps so that it cannot skip over something thin.
    const PR = R.probes, nsub = Math.max(1, Math.min(12, Math.ceil((Math.abs(this.v) * dt) / 0.45))), sdt = dt / nsub, rb = R.rearB; let moved = 0;
    const two = !!R.leanMax, KK2 = (R.halfL * R.halfL + R.halfW * R.halfW) / 3; // KK2: the square of its radius of gyration (a box of its length and width)
    for (let si = 0; si < nsub; si++) {
      // knocked loose: it keeps the sideways speed and the spin a hit gave it until the tyres (or, lying down, the road) scrub them off. The heading
      // turns with the spin while the whole motion carries on the way it was going, so a car that is spun slides on sideways.
      const loose = Math.hypot(this.slx, this.slz);
      if (loose > 0 || this.spin) { let f0x = Math.sin(this.h), f0z = -Math.cos(this.h); const wvx = f0x * this.v + this.slx, wvz = f0z * this.v + this.slz; this.h = wrapPi(this.h + this.spin * sdt); f0x = Math.sin(this.h); f0z = -Math.cos(this.h); this.v = wvx * f0x + wvz * f0z; this.slx = wvx - this.v * f0x; this.slz = wvz - this.v * f0z;
        const sl = Math.hypot(this.slx, this.slz), dec = (this.down ? 6 : R.slipDec || 9) * sdt; if (sl <= dec) { this.slx = 0; this.slz = 0; } else { this.slx *= (sl - dec) / sl; this.slz *= (sl - dec) / sl; }
        this.spin -= Math.sign(this.spin) * Math.min(Math.abs(this.spin), (two ? 5 : 3.2) * sdt); this.spin *= Math.exp(-0.9 * sdt); if (sl > 1) this.v -= Math.sign(this.v) * Math.min(Math.abs(this.v), 3 * Math.min(1, sl / 6) * sdt); this.x += this.slx * sdt; this.z += this.slz * sdt;
        }
      const omS = om * (1 - Math.min(1, loose / 5)); const step = this.v * sdt; let fx = Math.sin(this.h), fz = -Math.cos(this.h); /* it turns about its back wheel: that follows the path and the front swings round */ const bx = this.x - fx * rb + fx * step, bz = this.z - fz * rb + fz * step; this.h = wrapPi(this.h + omS * sdt); fx = Math.sin(this.h); fz = -Math.cos(this.h); this.x = bx + fx * rb; this.z = bz + fz * rb; this.dist += step; moved += step;
      let px = 0, pz = 0, turn = 0, n = 0, pa = 0, prad = 0; let car = null; for (const pr of PR) { const cx = this.x + fx * pr[0], cz = this.z + fz * pr[0], rad = pr[1]; if (!this.solidAt(cx, cz, rad)) continue; if (this.hitCar) car = this.hitCar;
        let ox = 0, oz = 0, got = false; for (let ring = 1; ring <= 24 && !got; ring++) { const d = ring <= 8 ? ring * 0.06 : 0.48 + (ring - 8) * 0.16; let ax = 0, az = 0; for (let k = 0; k < 16; k++) { const dx = RING[k * 2], dz = RING[k * 2 + 1]; if (!this.solidAt(cx + dx * d, cz + dz * d, rad)) { ax += dx; az += dz; got = true; } }
          if (got) { const l = Math.hypot(ax, az); if (l > 0.01) { ox = (ax / l) * d; oz = (az / l) * d; } else got = false; } }
        if (!got) continue; px += ox; pz += oz; n++; pa += pr[0]; prad += rad; turn += ((ox * Math.cos(this.h) + oz * Math.sin(this.h)) * Math.sign(pr[0])) / R.front; }
      if (n) { px /= n; pz /= n; const pl = Math.hypot(px, pz) || 1, nx = px / pl, nz = pz / pl, dir = this.v < 0 ? -1 : 1, mx = fx * dir, mz = fz * dir, dot = mx * nx + mz * nz, sp = Math.abs(this.v); // (mx, mz): the way it is moving; dot < 0: into the surface
        this.x += px; this.z += pz;
        // what it hit may itself be moving: only the speed the two close at counts, and afterwards the cycle goes at most as fast as that thing does along the cycle's own line
        const ovx = car ? Math.sin(car.a) * car.v : 0, ovz = car ? Math.cos(car.a) * car.v : 0, into = -((fx * this.v - ovx) * nx + (fz * this.v - ovz) * nz), along = clamp(ovx * fx + ovz * fz, -3, 12);
        // A real knock: worked out as an impulse at the point of contact, as for a rigid body. The speed into the surface is given back in part (cars
        // and walls crumple, so only a little), rubbing along it takes some of the speed along it, and because the blow lands away from the middle
        // it spins the vehicle: a corner clipped at speed swings the tail round, a square hit stops it and throws it back. Against a moving
        // vehicle only the closing speed counts and the heavier of the two is moved less.
        const ra = pa / n, rr = prad / n, rx = fx * ra - nx * rr, rz = fz * ra - nz * rr, cvx = fx * this.v + this.slx - ovx - this.spin * rz, cvz = fz * this.v + this.slz - ovz + this.spin * rx, vn = cvx * nx + cvz * nz;
        if (vn < -1.8 || ((loose > 0.5 || Math.abs(this.spin) > 0.3) && vn < 0)) {
          const e = car ? 0.26 : 0.16, mu = 0.38, mo = car ? MASS[car.kind] || 1200 : 0, share = car ? mo / ((R.mass || 100) + mo) : 1;
          const rn = rx * nz - rz * nx, jn = (-(1 + e) * vn / (1 + (rn * rn) / KK2)) * share, tx = -nz, tz = nx, vt = cvx * tx + cvz * tz, rt = rx * tz - rz * tx, jt = clamp((-vt / (1 + (rt * rt) / KK2)) * share, -mu * jn, mu * jn);
          const dvx = jn * nx + jt * tx, dvz = jn * nz + jt * tz, wvx = fx * this.v + this.slx + dvx, wvz = fz * this.v + this.slz + dvz, hard = Math.hypot(dvx, dvz);
          this.spin = clamp(this.spin + (jn * rn + jt * rt) / KK2, -(R.spinMax || 5), R.spinMax || 5); this.v = wvx * fx + wvz * fz; this.slx = wvx - this.v * fx; this.slz = wvz - this.v * fz;
          this.hitDv = hard; if (hard > 2.4) this.events.push('crash'); this.bump = Math.max(this.bump || 0, clamp(hard / 7, 0.3, 1.8)); this.stun = Math.max(this.stun, clamp(hard / 22, 0, 0.9)); this.pitchV += clamp(-(dvx * fx + dvz * fz) * 0.02, -0.5, 0.5);
          if (car && hard > 1) car.v = Math.max(0, car.v - hard * (1 - share) * 0.6); // the one it ran into is slowed too
          if (two && hard > 1.5) { this.leanV += (dvx * Math.cos(this.h) + dvz * Math.sin(this.h) > 0 ? -1 : 1) * clamp(hard * 0.55, 0.8, 4.5); /* knocked over towards the side away from the blow: it rocks as far as its lowest parts allow and comes back up, it is never laid on the road */ if (hard > (R.fall || 4)) this.stun = Math.max(this.stun, 0.55); }
        } else
        if (into > 0) {
          if (into > 2.6 && dot < -0.72) { this.events.push('crash'); this.bump = 1; this.v = along - dir * Math.min(1.2, into * 0.2); } // square on: stopped and knocked back
          else { // otherwise it gives up the speed it had into the surface; a glancing hit also turns it to run along the surface (the faster, the harder), which leaves the rider free to steer out when slow
            if (dot > -0.72 && dot < 0) { let tx = mx - dot * nx, tz = mz - dot * nz; const tl = Math.hypot(tx, tz); if (tl > 0.05) { tx = (tx / tl) * dir; tz = (tz / tl) * dir; const want = Math.atan2(tx, -tz), dh = wrapPi(want - this.h), rate = sp * 0.9 * sdt; this.h = wrapPi(this.h + clamp(dh, -rate, rate)); } }
            const k = Math.min(1, (dot < -0.72 ? 14 : 0.6 - Math.min(0, dot) * 5) * sdt); this.v += (along - this.v) * k; if (into > 1.6 && !(this.touching > 0)) this.bump = Math.max(this.bump || 0, 0.4); } }
        else this.h = wrapPi(this.h + clamp(turn * 0.6, -0.08, 0.08));
        this.touching = 0.25; } else if (this.touching > 0) this.touching -= sdt; }
    const step = moved;
    // down on its side after a fall: it scrapes to a stop, lies there a moment, and is then stood up again
    if (this.down) { const d = this.down; d.t += dt; this.v -= Math.sign(this.v) * Math.min(Math.abs(this.v), 6.5 * dt); if (!d.up && d.t > 1.5 && Math.abs(this.v) < 0.3 && Math.hypot(this.slx, this.slz) < 0.3) d.up = true; if (d.up && Math.abs(this.lean) < 0.06) this.down = null; }
    // into the water: it drops onto the surface with a jolt, loses its way, fills and goes down; the ride then puts it back on the nearest road
    const GR = this.ctx.ground; if (!this.sink && GR.inWater && GR.inWater(this.x, this.z)) { this.sink = { t: 0, v: Math.abs(this.v) }; this.events.push('splash'); this.bump = 1.4; this.slx *= 0.3; this.slz *= 0.3; this.spin *= 0.3; }
    if (this.sink) { const s = this.sink; s.t += dt; this.v *= Math.exp(-(s.t < 0.3 ? 3.6 : 2.4) * dt); const afloat = WATER_Y - (R.kind === 'supercar' ? 0.3 : 0.5), under = WATER_Y - (R.kind === 'supercar' ? 1.6 : 2.1); this.y = s.t < 0.4 ? damp(this.y, afloat, 10, dt) : Math.max(under, this.y - (R.kind === 'supercar' ? 0.55 : 0.95) * dt * Math.min(1, s.t)); this.targetY = this.y; this.pitch = damp(this.pitch, R.kind === 'supercar' ? -0.16 : 0, 1.2, dt); this.bump = damp(this.bump, 0, 7, dt); if (s.t > 2.7 && !s.done) { s.done = true; if (this.onSunk) this.onSunk(); } }
    else { const sh = Math.sin(this.h), ch = Math.cos(this.h), F = this.ctx.fly, dF = F ? F.surface(this.x + sh * R.front, this.z - ch * R.front, this.y) : -1, dB = F && dF >= 0 ? F.surface(this.x - sh * R.front, this.z + ch * R.front, this.y) : -1;
      if (dF >= 0) { // on a flyover: it follows the deck under its two wheels, and tips with the slope
        const gy = dB >= 0 ? (dF + dB) / 2 : dF; this.targetY = gy; this.y = damp(this.y, gy, 30, dt); this.slope = damp(this.slope || 0, dB >= 0 ? Math.atan2(dF - dB, 2 * R.front) : 0, 12, dt); this.bump = damp(this.bump, 0, 7, dt); }
      else { const gy = this.ctx.ground.onRoad(this.x + sh * R.front, this.z - ch * R.front) ? 0 : KERB; if (Math.abs(gy - this.targetY) > 0.05 && Math.abs(this.v) > 0.8) { this.events.push(this.y - gy > 1.5 ? 'crash' : 'kerb'); this.bump = motor ? 0.6 : 1; this.v *= 0.94; } this.targetY = gy; this.y = this.y - gy > 0.6 ? Math.max(gy, this.y - Math.max(4, (this.y - gy) * 9) * dt) : damp(this.y, gy, 14, dt); this.slope = damp(this.slope || 0, 0, 10, dt); this.bump = damp(this.bump, 0, 7, dt); } }
    this.lookIdle += dt; if (this.lookIdle > 1.6) { this.lookYaw = damp(this.lookYaw, 0, 2.2, dt); this.lookPitch = damp(this.lookPitch, 0, 2.2, dt); }
    this.wheelSpin += step / BG.WHEEL_R; this.roll += step;
    const g = this.group; g.position.set(this.x, this.y, this.z); g.rotation.set(this.slope || 0, -this.h, 0, 'YXZ');
    if (motor) { const mo = this.motor, two = !!R.leanMax; mo.root.rotation.z = two ? this.lean : 0; mo.root.position.y = two ? (R.tyreR || 0.06) * (1 - Math.cos(this.lean)) : 0; mo.pose(this.roll, this.delta, this.pitch, two ? 0 : -this.lean); return; }
    { const kmh = Math.round(Math.abs(this.v) * 3.6), key = kmh + (this.reversing ? 1000 : 0); if (key !== this.dispKey) { this.dispKey = key; this.model.drawSpeed(kmh, this.reversing); } }
    // the cranks turn only while pedalling; coasting, the feet settle level
    const tip = Math.abs(this.lean) > 0.16; if (thr && this.v > 0.25 && !tip) this.crank += (0.5 + 0.105 * this.v) * 6.2832 * dt; else if (tip) { const up = this.lean > 0 ? Math.PI : 0, lv = Math.round((this.crank - up) / 6.2832) * 6.2832 + up; this.crank = damp(this.crank, lv, 9, dt); /* leaning: the inside pedal is held at the top, as a rider does in a turn */ } else { const lv = Math.round((this.crank - 1.5708) / Math.PI) * Math.PI + 1.5708; this.crank = damp(this.crank, lv, 3.5, dt); }
    // pose the cycle and the rider
    // Stopped for a moment, the rider puts the left foot down; it is back on its pedal as the cycle pushes off. Pedalling hard from low speed rocks the
    // cycle from side to side under the rider. The head turns into a bend, stays nearer upright than the cycle, and looks about while waiting.
    this.stillT = Math.abs(this.v) < 0.3 && !thr && !this.down ? (this.stillT || 0) + dt : 0; const wait = this.stillT > 0.25;
    this.stand = damp(this.stand || 0, wait ? 1 : 0, wait ? 5 : 9, dt);
    this.rockA = damp(this.rockA || 0, thr && this.v > 0.25 && !tip ? clamp(1.15 - this.v / 8, 0.2, 1) : 0, 5, dt);
    this.headLook = damp(this.headLook || 0, this.stillT > 1.2 ? Math.sin((this.stillT - 1.2) * 0.75) * 0.6 : clamp((this.yawRate || 0) * 0.6, -0.5, 0.5), 3.5, dt);
    const m = this.model; m.root.rotation.z = this.lean + Math.sin(this.crank) * 0.028 * this.rockA;
    const sd = clamp(-this.delta, -BG.STEER_MAX, BG.STEER_MAX); this.steerAngle = sd; m.steer.rotation.y = sd; m.frontWheel.rotation.x = -this.wheelSpin; m.rearWheel.rotation.x = -this.wheelSpin; m.crank.rotation.x = -this.crank;
    m.pedals.forEach((p, i) => { const ph = this.crank + i * Math.PI; p.rotation.x = this.crank - (14 + 11 * Math.sin(ph - 2.3)) * 0.01745; });
    if (this.rider) this.rider.update({ crank: this.crank, steer: sd, look: this.headLook, level: this.lean * 0.6, foot: this.stand, at: [this.x, this.y, this.z, Math.sin(this.h), -Math.cos(this.h)] });
  }
  // the camera: at the rider's eyes, or following a few metres behind and above
  applyCamera(cam, dt) {
    const sh = Math.sin(this.h), ch = Math.cos(this.h), R = this.ride, C = R.cam, motor = !!R.kind; let fov;
    if (this.view === 'tpp') {
      // the chase camera swings round behind the cycle with a little lag; dragging orbits it, and it comes in closer rather than pass through a building
      if (this.camYaw === null) this.camYaw = this.h; this.camYaw += wrapPi(this.h - this.camYaw) * Math.min(1, 3.4 * dt);
      const yaw = this.camYaw + this.lookYaw, pitch = clamp(0.2 - this.lookPitch * 0.8, -0.12, 1.1), sy = Math.sin(yaw), cy = Math.cos(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), want = C.d + Math.max(0, this.v) * C.dv;
      const fx = this.x, fy = this.y + C.h, fz = this.z; let d = want; for (let i = 1; i <= 9; i++) { const t = (want * i) / 9; if (this.camBlocked(fx - sy * cp * t, fz + cy * cp * t, fy + sp * t)) { d = Math.max(C.min, (want * (i - 1)) / 9 - 0.25); break; } }
      this.camDist = d < this.camDist ? d : damp(this.camDist, d, 2.5, dt); d = this.camDist;
      cam.position.set(fx - sy * cp * d, Math.max(this.y + 0.35, fy + sp * d + 0.25), fz + cy * cp * d); cam.up.set(0, 1, 0); cam.lookAt(fx + sy * C.look, fy + 0.3, fz - cy * C.look); fov = C.fov + (motor ? Math.min(16, Math.max(0, this.v) * 0.22) : Math.min(9, Math.max(0, this.v) * 0.75));
    } else {
      const tl = motor ? 0 : (this.turnLook = damp(this.turnLook || 0, this.v > 1 ? clamp((this.yawRate || 0) * 0.14, -0.1, 0.1) : 0, 4, dt)) /* the eyes lead a little into a bend */, rk = motor ? 0 : this.rockA || 0, bob = (motor ? 0 : Math.sin(this.dist * 2.1) * 0.004 * Math.min(1, this.v / 3) + Math.sin(this.crank * 2) * 0.007 * rk) + this.bump * 0.03 * Math.sin(this.ctx.state.t * 40), e = this.eye, cl = Math.cos(this.lean), sl = Math.sin(this.lean), ey = e[1] * cl + e[0] * sl, ex = e[0] * cl - e[1] * sl + Math.sin(this.crank) * 0.012 * rk, ez = e[2];
      cam.position.set(this.x + ex * ch - ez * sh, this.y + ey + bob, this.z + ex * sh + ez * ch); cam.rotation.set(R.pitch + this.lookPitch + (this.slope || 0) * Math.cos(this.lookYaw), -this.h - this.lookYaw - tl, this.lean * (motor && !R.leanMax ? 1 : 0.55), 'YXZ'); fov = R.fov + (motor ? Math.min(14, Math.max(0, this.v) * 0.19) : Math.min(8, this.v * 0.7));
    }
    fov = tallFov(fov, cam.aspect);
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov = damp(cam.fov, fov, 3, dt); cam.updateProjectionMatrix(); }
  }
}
