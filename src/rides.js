import { THREE } from './core.js';
import * as V from './vehicles.js';

// What the player can ride: the cycle (built in bikemodel.js), a motorbike and a supercar (built in vehicles.js).
// Speeds in m/s, lengths in metres. `probes` are the circles the vehicle is to anything solid: [metres ahead of its
// middle, radius]. `eye` is the first-person eye in the vehicle's own frame: [to its right, up, behind its middle].
// `cam` is the view from behind: distance (plus dv per m/s), height of the point it circles, how far ahead it looks.
export const RIDES = {
  // steerIn / steerOut: how fast the bars or the wheel are turned and let go (full travel per second). Two wheels: rmin (the tightest turn,
  // metres), alat (the sideways grip, m/s2), leanMax (radians) on a spring of leanW, spot (turning on the spot, radians a second), barMax (how
  // far the bars are seen to turn: little on the motorbike, so the rider's hands stay on the grips). rearB: metres from its middle back to the
  // rear axle, about which it turns. wb: wheelbase. scrub: speed lost to cornering.
  cycle: {
    id: 'cycle', mass: 95, fall: 3.2, name: 'Cycle', by: 'by bicycle', top: 'up to 38 km/h',
    vmax: 7.3, sprint: 10.6, acc: 2.3, accSprint: 2.9, fade: 0.55, drag0: 0.16, drag2: 0.011, brake: 6.5, rev: 1.7, revAcc: 2.4,
    steerIn: 4.5, steerOut: 7, leanMax: 0.44, rmin: 1.9, alat: 7.5, tyreR: 0.02, leanW: 9, leanZ: 1, spot: 0.5, barMax: 0.6, rearB: 0.66, wb: 1.12, scrub: 0.012, pitchK: 0,
    probes: [[0.6, 0.26], [0.02, 0.3], [-0.62, 0.26]], halfL: 0.92, halfW: 0.36, front: 0.6,
    eye: [0, 1.56, 0.42], pitch: -0.17, fov: 70, cam: { d: 3.5, dv: 0.09, h: 1.22, look: 2.2, min: 0.9, fov: 58 },
    keys: '<b>W</b> pedal <b>S</b> brake, hold to go back <b>A</b><b>D</b> steer <b>Shift</b> sprint <b>Space</b> bell <b>V</b> view <b>drag</b> look <b>M</b> sound',
  },
  // Motors: gears (the speed at the top of each gear, m/s), shift (seconds without drive at a change up), acc (the most the tyres can push, m/s2),
  // power (watts per kilogram: the push at speed v is power / v), engBrake (extra slowing with the throttle shut), brake + brake2 * v * v.
  moto: {
    id: 'moto', mass: 330, fall: 4.5, name: 'Motorbike', by: 'by motorbike', top: 'up to 130 km/h', kind: 'cruiser', kindElse: 'motorbike', color: 0x0a0a0c, pose: 'cruiser', suit: 1, helmet: 1,
    gears: [11, 19, 28, 37], shift: 0.18, acc: 6.2, power: 120, drag0: 0.5, drag2: 0.00218, engBrake: 0.8, brake: 10.5, brake2: 0, rev: 1.2, revAcc: 2,
    steerIn: 4.5, steerOut: 7, leanMax: 0.36, rmin: 3.0, alat: 16, tyreR: 0.065, leanW: 8, leanZ: 1, spot: 0, barMax: 0.14, rearB: 0.75, wb: 1.5, scrub: 0.015, pitchK: 0.0016, pitchW: 8,
    probes: [[0.78, 0.32], [0.05, 0.36], [-0.72, 0.32]], halfL: 1.15, halfW: 0.42, front: 0.78,
    eye: [0, 1.46, 0.12], pitch: -0.14, fov: 72, cam: { d: 4.4, dv: 0.03, h: 1.15, look: 2.6, min: 1.3, fov: 58 },
    keys: '<b>W</b> throttle <b>S</b> brake, hold to go back <b>A</b><b>D</b> steer <b>Space</b> horn <b>V</b> view <b>drag</b> look <b>M</b> sound',
  },
  // The car: lock (the front wheels' most, radians), alat + aero * v * v up to alatMax (the sideways grip, m/s2: the wings press it down at speed),
  // roll (radians of body roll at 10 m/s2 sideways) on a spring of rollW, pitchK (radians of squat or dive per m/s2) on a spring of pitchW.
  car: {
    id: 'car', mass: 1450, slipDec: 9, spinMax: 5, name: 'Supercar', by: 'by supercar', top: 'up to 340 km/h', kind: 'supercar', color: 0x040405, pose: 'drive',
    gears: [17, 27, 38, 50, 63, 78, 97], shift: 0.13, acc: 12, power: 430, drag0: 0.7, drag2: 0.000424, engBrake: 1.0, brake: 15, brake2: 0.0012, rev: 6, revAcc: 4.5,
    steerIn: 3.8, steerOut: 5.5, wb: 2.75, lock: 0.456, alat: 24, aero: 0.003, alatMax: 38, roll: 0.034, rollW: 9, pitchK: 0.0014, pitchW: 9, rearB: 1.38, scrub: 0.02,
    probes: [[1.38, 0.92], [0.46, 0.95], [-0.46, 0.95], [-1.38, 0.92]], halfL: 2.23, halfW: 1.0, front: 1.6,
    eye: [0.36, 1.0, 0.1], pitch: -0.05, fov: 68, cam: { d: 6.0, dv: 0.022, h: 1.05, look: 3.4, min: 2.9, fov: 56 },
    keys: '<b>W</b> throttle <b>S</b> brake, hold to reverse <b>A</b><b>D</b> steer <b>Space</b> horn <b>V</b> view <b>drag</b> look <b>M</b> sound',
  },
};
export const RIDE_IDS = ['cycle', 'moto', 'car'];

// One set of materials for the player's motor vehicles (the traffic keeps its own).
let mats = null;
const materials = () => { if (!mats) { try { mats = V.createVehicleMaterials(); } catch (e) { const c = document.createElement('canvas'); c.width = c.height = 8; const g = c.getContext('2d'); g.fillStyle = '#e8e8e4'; g.fillRect(0, 0, 8, 8); mats = V.createVehicleMaterials({ plateTexture: new THREE.CanvasTexture(c) }); } } return mats; };
const PARTS = ['paint', 'trim', 'glass', 'chrome', 'lights', 'interior', 'plate'];
function partGroup(parts, paint) {
  const g = new THREE.Group(), M = materials();
  for (const name of PARTS) { const geo = parts && parts[name]; if (!geo || !geo.attributes || !geo.attributes.position || !geo.attributes.position.count) continue;
    const m = new THREE.Mesh(geo, name === 'paint' ? paint : M[name]); m.castShadow = name !== 'glass'; m.receiveShadow = true; if (name === 'glass') m.renderOrder = 2; g.add(m); }
  return g;
}

// The motorbike or the supercar as a group that faces the way the cycle does (forward is -z, its right is +x),
// with wheels that can spin and, on the car, front wheels and a steering wheel that turn.
export function makeMotor(ride) {
  if (!V.buildPlayerVehicle) throw new Error('no player vehicles in vehicles.js');
  let P; try { P = V.buildPlayerVehicle(ride.kind); } catch (e) { if (!ride.kindElse) throw e; console.warn(ride.kind + ' not built (' + e.message + '), using ' + ride.kindElse); P = V.buildPlayerVehicle(ride.kindElse); }
  const M = materials();
  const paint = M.paint.clone(); paint.color.setHex(ride.color); if (ride.kind === 'supercar') { paint.roughness = 0.22; paint.metalness = 0.55; paint.clearcoat = 1; paint.clearcoatRoughness = 0.04; paint.envMapIntensity = 1.9; } else if (ride.kind === 'cruiser') { paint.roughness = 0.28; paint.metalness = 0.3; }
  const root = new THREE.Group(); root.name = ride.kind; const turn = new THREE.Group(); turn.rotation.y = Math.PI; root.add(turn); // vehicles.js faces +z with its left on +x
  // the body sits on its springs (it rolls and pitches a little about a point near axle height); the wheels stay on the road
  const bodyG = new THREE.Group(); turn.add(bodyG); bodyG.add(partGroup(P.body, paint));
  // a motorcycle's fork, bars, lamp and front mudguard turn together about the steering head, and carry the front wheel
  let fork = null;
  if (P.fork) { const f = P.fork, g = new THREE.Group(); g.position.set(f.pivot[0], f.pivot[1], f.pivot[2]); const inner = new THREE.Group(); inner.add(partGroup(f.parts, paint)); g.add(inner); bodyG.add(g); fork = { inner, pivot: f.pivot, axis: new THREE.Vector3(f.axis[0], f.axis[1], f.axis[2]).normalize() }; }
  const wheels = P.wheels.map((w) => { const pivot = new THREE.Group(); const spin = partGroup(w.parts, paint); pivot.add(spin); if (w.hub) pivot.add(partGroup(w.hub, paint)); /* the brake caliper turns with the steering but does not spin */
    if (fork && w.steer) { pivot.position.set(w.x - fork.pivot[0], w.y - fork.pivot[1], w.z - fork.pivot[2]); fork.inner.add(pivot); } else { pivot.position.set(w.x, w.y, w.z); turn.add(pivot); } return { pivot, spin, radius: w.radius, steer: !!w.steer, z: w.z }; });
  let hand = null;
  if (P.steeringWheel) { const s = P.steeringWheel, g = new THREE.Group(); g.position.set(s.pivot[0], s.pivot[1], s.pivot[2]); const inner = partGroup(s.parts, paint); g.add(inner); bodyG.add(g); hand = { inner, axis: new THREE.Vector3(s.axis[0], s.axis[1], s.axis[2]).normalize() }; }
  const A = P.anchors || {}, at = (a) => (a ? [-a[0], a[1], -a[2]] : null); // into the cycle's frame: right, up, behind
  let zf = 0, zr = 0, nf = 0, nr = 0; for (const w of P.wheels) { if (w.steer) { zf += w.z; nf++; } else { zr += w.z; nr++; } } zf /= nf || 1; zr /= nr || 1;
  const car = ride.kind === 'supercar', HC = car ? 0.32 : 0.3;
  const api = { root, turn, bodyG, wheels, hand, fork, anchors: A, length: P.length, width: P.width, height: P.height, wheelbase: zf - zr, rearB: -zr, seat: P.anchors && P.anchors.seat ? new THREE.Vector3(...P.anchors.seat) : null, eye: at(A.eye),
    // roll: metres travelled; delta: the front wheel's steering angle, radians, + to the right; pitch: + nose up; bodyRoll: + top to the right
    pose(roll, delta, pitch = 0, bodyRoll = 0) {
      for (const w of wheels) { w.spin.rotation.x = roll / w.radius; if (w.steer && car) w.pivot.rotation.y = -delta; }
      if (fork) fork.inner.setRotationFromAxisAngle(fork.axis, -delta);
      if (hand) hand.inner.setRotationFromAxisAngle(hand.axis, -delta * 9);
      bodyG.rotation.set(-pitch, 0, bodyRoll); bodyG.position.set(HC * Math.sin(bodyRoll), 0, HC * Math.sin(pitch));
    } };
  return api;
}

// Small pictures of the three rides for the choice on the opening screen, drawn once with a renderer of their own.
// `things` is [{ id, object, size, w, h (its length, width and height in metres) }]; an object is borrowed for the picture and handed back.
export function ridePictures(things, env, w = 480, h = 300) {
  const out = {}; let r = null;
  try {
    r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); r.setPixelRatio(1); r.setSize(w, h, false); r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 1.0; r.setClearColor(0x000000, 0);
    const scene = new THREE.Scene(); scene.environment = env || null; scene.environmentIntensity = 0.9; const sun = new THREE.DirectionalLight(0xfff1dc, 2.6); sun.position.set(-3, 6, -4); scene.add(sun, new THREE.HemisphereLight(0xffffff, 0x444444, env ? 0.25 : 1.2));
    const cam = new THREE.PerspectiveCamera(26, w / h, 0.1, 100);
    for (const t of things) { const o = t.object; if (!o) continue; const parent = o.parent, vis = o.visible, px = o.position.clone(), rot = o.rotation.clone(); const hold = new THREE.Group(); scene.add(hold); hold.add(o); o.visible = true; o.position.set(0, 0, 0); o.rotation.set(0, 0, 0);
      const d = Math.max(t.h * 2.5, (t.size * 0.78 + (t.w || 0.6) * 0.62) * 1.36); cam.position.set(d * 0.62, t.h * 0.5 + d * 0.2, -d * 0.76); cam.lookAt(0, t.h * 0.47, 0); cam.updateMatrixWorld(); r.render(scene, cam);
      const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(r.domElement, 0, 0); out[t.id] = c.toDataURL('image/png');
      scene.remove(hold); o.visible = vis; o.position.copy(px); o.rotation.copy(rot); if (parent) parent.add(o); }
  } catch (e) { console.warn('ride pictures not made (' + e.message + ')'); }
  if (r) { r.dispose(); try { r.forceContextLoss(); } catch (e) { /* already gone */ } }
  return out;
}
