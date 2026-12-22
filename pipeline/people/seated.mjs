// Seated poses for the people on and in the traffic, and the helmet two-wheeler riders wear.
//
// A seated clip starts from Rocketbox's own "sitting on a chair, breathing" motion capture (so the
// chest, shoulders, head and relaxed fingers move as a person's do) and then, frame by frame, puts the
// body where a vehicle needs it: the trunk leant, the feet on the floorboard or the pegs and the hands
// on the grips or the wheel, each limb solved as a two-bone chain.
//
// Everything below is in metres in the vehicle's own frame (x to its left, y up, z forwards), measured
// from the SEAT POINT: the top of the seat cushion under the sitter, which is where src/vehicles.js puts
// `anchors.seat`. The numbers were read off src/vehicles.js; if a vehicle's seat, bars, wheel or floor
// move there, change them here and convert again. A clip's origin is that seat point, so the game only
// has to put the person at the anchor, at the size in `meta.seat.scale`.

// how tall the people in traffic are drawn (the models stand about 1.82 m and 1.74 m)
export const SEAT_HEIGHT = { m: 1.68, f: 1.57 };
// the motion every seated clip is built on, and the stretch of it that is kept (it is eased into a loop)
export const SEAT_BASE = { m: 'm_sit_chair_breathe_01', f: 'f_sit_chair_breathe_01', t0: 0.5, len: 5, fps: 4, fade: 1.2 };

const bar = (x, y, z, tilt = -10, r = 0.018) => ({ type: 'bar', x, y, z, tilt, r, curl: [62, 78, 50] });
const wheel = (y, z, R, n, at = 18) => ({ type: 'wheel', y, z, R, n, at, r: 0.015, curl: [52, 72, 46] });
const lap = { type: 'thigh' };

// hip: [forwards, up] of the hip joints' seat contact from the seat point (slide: how much further forward a short-armed
// person may sit to reach). lean: the trunk from upright, degrees forwards.
// curl: extra rounding of the back. feet: where the sole under each ankle goes (x is mirrored for the right foot),
// in: degrees the toes are turned in from the model's own slight toe-out, pitch: toes down, knee: where the knees point.
export const SEATED = [
  // scooter: seat anchor (0, 0.775, -0.30); grips (±0.27, 0.985, 0.335); floorboard mat top 0.3285, z -0.10..0.30, ±0.155
  { id: 'scooter', hip: [0.12, -0.018], slide: 0.05, lean: 9, curl: 8, feet: { x: 0.088, y: -0.446, z: 0.34, in: 10, pitch: 0, knee: [0.45, 0.6, 1] }, hands: bar(0.27, 0.21, 0.635, -12), elbow: [0.75, -0.65, -0.2] },
  // motorbike: seat anchor (0, 0.805, -0.22); grips (±0.30, 1.0, 0.41); pegs y 0.30 r 0.014, z -0.14, x 0.12..0.225
  { id: 'moto', hip: [0.075, -0.004], slide: 0.05, lean: 17, curl: 10, feet: { x: 0.178, y: -0.491, z: 0.045, in: 8, pitch: 8, knee: [0.2, 0.25, 1] }, hands: bar(0.30, 0.195, 0.63, -14), elbow: [0.7, -0.7, -0.2] },
  // auto driver: seat anchor (0, 0.635, 0.24); grips (±0.27, 0.99, 0.59) r 0.019; deck 0.35 as far as the front panel at z 0.84
  { id: 'autodrv', hip: [0, 0], lean: 3, curl: 6, feet: { x: 0.17, y: -0.285, z: 0.37, in: 0, pitch: 0, knee: [0.55, 0.7, 1] }, hands: bar(0.27, 0.355, 0.35, 4, 0.019), elbow: [0.8, -0.6, -0.1] },
  // hatchback and saloon: wheel centre 0.30 above and 0.50 ahead of the seat point, radius 0.175, facing (0, 0.42, -1); floor 0.27 below
  { id: 'drive', hip: [0.11, -0.08], slide: 0.05, lean: -14, curl: 9, head: 0.75, feet: { x: 0.11, y: -0.27, z: 0.6, in: 6, pitch: -22, knee: [0.12, 1, 0.3] }, hands: wheel(0.30, 0.50, 0.175, [0.42, -1]), elbow: [0.35, -1, -0.1] },
  // SUV: the same wheel 0.415 above and 0.47 ahead
  { id: 'drive_suv', hip: [0.1, -0.03], slide: 0.05, lean: -10, curl: 8, head: 0.75, feet: { x: 0.11, y: -0.27, z: 0.6, in: 6, pitch: -22, knee: [0.12, 1, 0.3] }, hands: wheel(0.415, 0.47, 0.175, [0.42, -1]), elbow: [0.35, -1, -0.1] },
  // tempo (cab over the engine): wheel 0.22 above and 0.25 ahead, so the knees go either side of it
  { id: 'drive_tempo', hip: [-0.02, -0.02], lean: -5, curl: 6, feet: { x: 0.2, y: -0.27, z: 0.42, in: 0, pitch: -10, knee: [0.75, 1, 0.6] }, hands: wheel(0.22, 0.25, 0.175, [0.42, -1], 8), elbow: [0.6, -0.5, -1] },
  // bus: a flatter wheel of radius 0.24, 0.26 above and 0.50 ahead; floor 0.52 below
  { id: 'drive_bus', hip: [0.1, 0], slide: 0.06, lean: 2, curl: 6, feet: { x: 0.14, y: -0.5, z: 0.34, in: 4, pitch: 0, knee: [0.3, 0.6, 1] }, hands: wheel(0.26, 0.50, 0.24, [1, -0.55], 12), elbow: [0.6, -1, -0.2] },
  // a passenger on a bus seat (cushion 0.465 above the floor), hands on the thighs
  { id: 'sit', hip: [0, 0], lean: -3, curl: 4, feet: { x: 0.1, y: -0.455, z: 0.36, in: 6, pitch: 0, knee: [0.18, 0.6, 1] }, hands: lap, elbow: [0.8, -0.4, -0.7] },
  // the back bench of the auto: cushion 0.645, deck 0.35, leaning on the backrest
  { id: 'autopass', hip: [0, 0], lean: -7, curl: 5, feet: { x: 0.11, y: -0.295, z: 0.46, in: 6, pitch: 0, knee: [0.22, 0.8, 1] }, hands: lap, elbow: [0.8, -0.4, -0.7] },
  // behind a motorbike rider, astride: pillion pegs 0.41 up at z -0.42, x 0.13..0.205, the seat there is about 0.828 high
  { id: 'pillion', hip: [0, 0], lean: 5, curl: 6, feet: { x: 0.172, y: -0.405, z: 0.13, in: 6, pitch: 6, knee: [0.55, 0.3, 1] }, hands: lap, elbow: [0.8, -0.4, -0.7] },
  // behind a scooter rider: the feet go outside the body panels, on the fold-out rests
  { id: 'pillion_s', hip: [0, 0], lean: 4, curl: 6, feet: { x: 0.275, y: -0.43, z: 0.25, in: 4, pitch: 4, knee: [0.6, 0.3, 1] }, hands: lap, elbow: [0.8, -0.4, -0.7] },
];

// ---------- a pose fitted to a vehicle's anchors ----------
// fitted(id, anchors, options) writes the entry above from the points a vehicle publishes (src/vehicles.js `anchors`), so
// that a new two-wheeler needs no numbers worked out by hand. All in the vehicle's own frame, metres:
//   seat      the seat point (top of the cushion under the rider)
//   grip      the middle of the LEFT grip (x > 0); the right one is its mirror image
//   gripAxis  the way the left grip points, from its inner end to its outer end ([1, 0, 0]: a straight bar; pulled-back bars
//             point outwards and backwards, and usually a little down). gripR: the grip's radius.
//   foot      the middle of the top of the LEFT footboard or peg, where the sole rests. board: its length front to back (0: a peg)
// options: lean (trunk from upright, degrees forwards), curl, hip, slide, tilt (the hand rolled round the grip: 0 has the
// knuckles on top), toes (degrees the toes point out), pitch (toes down), knee, elbow, bend (the straightest the knee may be).
// height (metres): how tall the rider is to be on this vehicle when the usual SEAT_HEIGHT is too small for it (a big
// machine whose boards a 1.68 m man only reaches with straight legs). The pose is then fitted for a person of that size
// and the clip says so (`size` in the converted file's clip list), and the game draws whoever sits in this pose that much larger.
// On a footboard the toes reach its front edge; if the leg would be straighter than `bend` there, the foot comes back
// along the board until the heel is at its back edge (decided once per person, on the clip's first frame).
export function fitted(id, a, o = {}) {
  const k = o.height ? o.height / SEAT_HEIGHT.m : 1, sc = (v) => v.map((c) => c / k), S = sc(a.seat), G = sc(a.grip), F = sc(a.foot); a = { ...a, gripR: (a.gripR ?? 0.018) / k, board: (a.board || 0) / k };
  const ax = a.gripAxis || [1, 0, 0], al = Math.hypot(ax[0], ax[1], ax[2]), A = [ax[0] / al, ax[1] / al, ax[2] / al], t = (o.tilt ?? -8) * RAD_;
  // fingers lie across the grip, level; the palm faces down onto it; `tilt` rolls both round the grip
  let fh = [-A[2], 0, A[0]]; const fl = Math.hypot(fh[0], fh[2]) || 1; fh = [fh[0] / fl, 0, fh[2] / fl]; const up = [fh[1] * A[2] - fh[2] * A[1], fh[2] * A[0] - fh[0] * A[2], fh[0] * A[1] - fh[1] * A[0]];
  const f1 = fh.map((v, i) => v * Math.cos(t) + up[i] * Math.sin(t)), p1 = fh.map((v, i) => v * Math.sin(t) - up[i] * Math.cos(t)), mir = (v) => [-v[0], v[1], v[2]];
  const gy = G[1] - S[1], gz = G[2] - S[2], hand = (sg) => ({ pos: [sg * G[0], gy, gz], f1: sg > 0 ? f1 : mir(f1), p1: sg > 0 ? p1 : mir(p1), r: a.gripR ?? 0.018 });
  const board = a.board || 0, heel = 0.085, fwd = board ? Math.max(0, board / 2 - 0.19) : -0.035, fz = F[2] - S[2] + fwd; // the ankle: 0.19 behind the front of a board (the toes reach its front edge), or just behind a peg
  return { id, size: k, hip: (o.hip || [0, 0]).map((c) => c / k), slide: (o.slide ?? 0.04) / k, lean: o.lean ?? 4, curl: o.curl ?? 8, head: o.head,
    feet: { x: F[0], y: F[1] - S[1], z: fz, in: -(o.toes ?? 8), pitch: o.pitch ?? -3, knee: o.knee || [0.42, 0.55, 1], back: board ? Math.max(0, fwd + board / 2 - heel) : 0, bend: o.bend ?? 148 },
    hands: { type: 'bar', r: a.gripR ?? 0.018, curl: [62, 78, 50], L: hand(1), R: hand(-1) }, elbow: o.elbow || [0.75, -0.65, -0.25] };
}
const RAD_ = Math.PI / 180;
// The player's motorbike (src/vehicles.js buildCruiser): a 1940s V-twin with a low sprung saddle, wide bars pulled back to the
// rider and footboards. These are that model's anchors as they stood when this was written; pipeline/people/convert.mjs reads
// the current ones from src/vehicles.js when it runs (seat, gripL, footL, and gripAxisL / gripR / board if the model gives
// them), so after the model changes it is enough to convert again. The grip direction is the model's own: hb[2] -> hb[3].
export const CRUISER = { seat: [0, 0.74, -0.2251], grip: [0.36, 1.021, 0.2119], gripAxis: [0.63, -0.18, -0.75], gripR: 0.0175, foot: [0.24, 0.166, 0.2099], board: 0.27 };
export const CRUISER_FIT = { height: 1.78, hip: [0.025, -0.03], lean: 2, curl: 8, tilt: -6, toes: 12, pitch: -2, knee: [0.5, 0.45, 1], elbow: [0.8, -0.6, -0.25], slide: 0.03, bend: 146 }; // relaxed and upright, knees a little apart, elbows low; the saddle is sprung and gives a little
export const cruiserPose = (anchors = CRUISER) => fitted('cruiser', { ...CRUISER, ...anchors }, CRUISER_FIT);

const RAD = Math.PI / 180;

// createSeater must be called while the skeleton is in its bind pose. node: bone name -> bone. rs: the size the
// person is drawn at in traffic (metres in the game per metre of the model). The skeleton is in centimetres.
export function createSeater(THREE, node, rs) {
  const V3 = THREE.Vector3, Q4 = THREE.Quaternion, M4 = THREE.Matrix4;
  const bone = (n) => node.get('Bip01' + (n ? '_' + n : ''));
  const wp = (o) => o.getWorldPosition(new V3()), wq = (o) => o.getWorldQuaternion(new Q4());
  const setW = (o, q) => { o.quaternion.copy(wq(o.parent).invert().multiply(q)).normalize(); o.updateMatrixWorld(true); };
  const turn = (o, axis, deg) => setW(o, new Q4().setFromAxisAngle(axis, deg * RAD).multiply(wq(o)));
  const X = new V3(1, 0, 0), Y = new V3(0, 1, 0), Z = new V3(0, 0, 1);
  const perp = (v, n) => v.clone().addScaledVector(n, -v.dot(n)).normalize(); // v with its part along the unit vector n taken out
  const frame = (x, y) => new Q4().setFromRotationMatrix(new M4().makeBasis(x, y, new V3().crossVectors(x, y)));
  const bip = bone(''), spine1 = bone('Spine1'), spine2 = bone('Spine2'), neck = bone('Neck'), head = bone('Head');
  const U = 100 / rs; // centimetres of the model per metre in the game

  const sides = ['L', 'R'].map((s) => {
    const F = (k) => bone(s + '_Finger' + k), o = { s, sg: s === 'L' ? 1 : -1, thigh: bone(s + '_Thigh'), calf: bone(s + '_Calf'), foot: bone(s + '_Foot'), toe: bone(s + '_Toe0'), upper: bone(s + '_UpperArm'), fore: bone(s + '_Forearm'), hand: bone(s + '_Hand') };
    o.legA = o.calf.position.length(); o.legB = o.foot.position.length(); o.armA = o.fore.position.length(); o.armB = o.hand.position.length();
    o.ankle = wp(o.foot).y; o.footQ = wq(o.foot); o.toeQ = o.toe.quaternion.clone(); o.handQ = wq(o.hand);
    o.fingers = [1, 2, 3, 4].map((k) => [F(k), F(k + '1'), F(k + '2')].map((b) => ({ b, q: b.quaternion.clone() })));
    o.knuckle = F(2).position.length();
    // the hand's own directions in the bind pose: f along the fingers, across the knuckles, and (sign set in calibrate) out of the palm
    o.f0 = wp(F(2)).sub(wp(o.hand)).normalize(); o.p0 = new V3().crossVectors(o.f0, wp(F(1)).sub(wp(F(4)))).normalize();
    const mid = F(21), mq = wq(mid); o.flexDir = new V3().crossVectors(Z.clone().applyQuaternion(mq), X.clone().applyQuaternion(mq)); // where a fingertip goes when that joint turns about +z
    o.legSign = 1; o.armSign = 1; return o;
  });
  const st = { flex: 1, hipH: 9, thighTop: 9, report: [] };

  // Call once with the skeleton in the sitting clip's pose: learns which way knees and elbows bend. (Fingers close with a turn
  // about +z: that is how the gripping hand in Rocketbox's bag-carrying clip differs from the open one.)
  st.calibrate = () => {
    const notes = [];
    for (const o of sides) {
      for (const [top, mid, end, key] of [[o.thigh, o.calf, o.foot, 'legSign'], [o.upper, o.fore, o.hand, 'armSign']]) {
        const H = wp(top), K = wp(mid), T = wp(end), n = T.clone().sub(H).normalize(), x = K.clone().sub(H).normalize(); const out = perp(perp(K.clone().sub(H), n), x); // towards the knee, square to the bone
        const q = wq(top), d = Y.clone().applyQuaternion(q).dot(out); o[key] = d < 0 ? -1 : 1; notes.push(`${o.s}${key[0]} ${d.toFixed(2)}/${X.clone().applyQuaternion(q).dot(x).toFixed(2)}`);
      }
    }
    for (const o of sides) { const palm = o.flexDir.clone().multiplyScalar(st.flex); if (o.p0.dot(palm) < 0) o.p0.negate(); notes.push(`${o.s}palm ${o.p0.dot(palm).toFixed(2)} y ${o.p0.y.toFixed(2)}`); }
    return notes.join(' ');
  };

  // two bones of lengths a and b from H towards T, the middle joint pushed towards `pole`
  const solve = (H, T, a, b, pole) => { const d = T.clone().sub(H), L = d.length(), n = d.clone().divideScalar(L || 1), Lc = Math.min(L, (a + b) * 0.992);
    const ca = Math.min(1, Math.max(-1, (a * a + Lc * Lc - b * b) / (2 * a * Lc))), out = perp(pole, n);
    return { K: H.clone().addScaledVector(n, a * ca).addScaledVector(out, a * Math.sqrt(1 - ca * ca)), T: H.clone().addScaledVector(n, Lc), out, miss: L - Lc }; };
  const aim = (top, mid, H, r, sign) => { const x1 = r.K.clone().sub(H).normalize(), y1 = perp(r.out, x1).multiplyScalar(sign); setW(top, frame(x1, y1));
    const x2 = r.T.clone().sub(r.K).normalize(), z1 = new V3().crossVectors(x1, y1), y2 = new V3().crossVectors(z1, x2).normalize(); setW(mid, frame(x2, y2)); };
  const orient = (o, f1, p1) => { const b0 = new M4().makeBasis(o.f0, o.p0, new V3().crossVectors(o.f0, o.p0)), b1 = new M4().makeBasis(f1, p1, new V3().crossVectors(f1, p1)); setW(o.hand, new Q4().setFromRotationMatrix(b1.multiply(b0.transpose())).multiply(o.handQ)); };

  // Put the skeleton (already in the base clip's pose for this frame) into `spec`. `keep` carries what was decided on the
  // clip's first frame (how much further the trunk had to lean for the hands to reach). Returns the seat point, in centimetres.
  st.pose = (spec, keep) => {
    const base = [bip, spine1, spine2, head].map((o) => o.quaternion.clone()); let O = null, miss = {};
    for (let more = keep.more ?? 0, slide = keep.slide ?? 0; ;) {
      [bip, spine1, spine2, head].forEach((o, i) => o.quaternion.copy(base[i])); bip.updateMatrixWorld(true);
      // the pelvis square to the vehicle, then the whole trunk leant from the hips
      const hl = wp(sides[0].thigh).sub(wp(sides[1].thigh)).normalize(); setW(bip, new Q4().setFromUnitVectors(hl, X).multiply(wq(bip)));
      const hip0 = wp(sides[0].thigh).add(wp(sides[1].thigh)).multiplyScalar(0.5), up = wp(neck).sub(hip0), cur = Math.atan2(up.z, up.y) / RAD, lean = spec.lean + more, d = lean - cur;
      turn(bip, X, d); if (spec.curl) { turn(spine1, X, spec.curl / 2); turn(spine2, X, spec.curl / 2); }
      if (spec.twist) turn(spine2, Y, spec.twist); // shoulders turned with the handlebars
      turn(head, X, -(d + (spec.curl || 0)) * (spec.head ?? 0.85)); // the eyes stay on the road if (spec.twist) turn(head, Y, -spec.twist * 0.8);
      const hip = wp(sides[0].thigh).add(wp(sides[1].thigh)).multiplyScalar(0.5);
      O = new V3(hip.x, hip.y - st.hipH - spec.hip[1] * U, hip.z - (spec.hip[0] + slide) * U); const at = (x, y, z) => new V3(O.x + x * U, O.y + y * U, O.z + z * U);
      // hands first, to see whether they reach
      const h = spec.hands, arms = []; let short = 0;
      if (h.type !== 'thigh') for (const o of sides) { let G, f1, p1;
        if (h.type === 'bar') { const hh = h[o.s] || h, t = (hh.tilt || 0) * RAD; G = hh.pos ? at(hh.pos[0], hh.pos[1], hh.pos[2]) : at(o.sg * hh.x, hh.y, hh.z); f1 = hh.f1 ? new V3().fromArray(hh.f1) : new V3(0, Math.sin(t), Math.cos(t)); p1 = hh.p1 ? new V3().fromArray(hh.p1) : new V3(0, -Math.cos(t), Math.sin(t)); } // a side of its own (h.L, h.R) may give the grip's place and directions outright
        else { const n = new V3(0, h.n[0], h.n[1]).normalize(), u = perp(Y, n), e = X.clone().multiplyScalar(o.sg), a = h.at * RAD, rad = e.clone().multiplyScalar(Math.cos(a)).addScaledVector(u, Math.sin(a)); G = at(0, h.y, h.z).addScaledVector(rad, h.R * U); f1 = n.clone().negate(); p1 = rad.clone().negate(); }
        const T = G.clone().addScaledVector(f1, -0.72 * o.knuckle).addScaledVector(p1, -(h.r * U + 1.2)), S = wp(o.upper); short = Math.max(short, T.distanceTo(S) - (o.armA + o.armB) * 0.975); arms.push({ o, T, f1, p1 }); }
      // too far for the arms: sit a little further forward on the seat, and after that lean further
      if (short > 0 && keep.more === undefined) { if (slide < (spec.slide ?? 0) - 1e-6) { slide += 0.01; continue; } if (more < 16) { more += 1.5; continue; } }
      keep.more = more; keep.slide = slide; keep.lean = lean;
      // legs
      for (const o of sides) { const f = spec.feet[o.s] || spec.feet; const H = wp(o.thigh), T = f.pos ? at(f.pos[0], f.pos[1], f.pos[2]) : at(o.sg * f.x, f.y, f.z); T.y += o.ankle;
        // on a footboard the foot may come back along it (f.back metres at most) until the knee is bent at least to f.bend degrees
        if (f.back) { const kk = 'fz' + o.s; if (keep[kk] === undefined) { const Lm = Math.sqrt(o.legA * o.legA + o.legB * o.legB - 2 * o.legA * o.legB * Math.cos((f.bend ?? 150) * RAD)); let b = 0; while (b < f.back - 1e-6 && T.distanceTo(H) > Lm) { b += 0.01; T.z -= 0.01 * U; } keep[kk] = b; } else T.z -= keep[kk] * U; }
        const r = solve(H, T, o.legA, o.legB, new V3(o.sg * f.knee[0], f.knee[1], f.knee[2])); aim(o.thigh, o.calf, H, r, o.legSign); o.K = r.K; o.H = H; miss[o.s + 'foot'] = r.miss / U;
        setW(o.foot, new Q4().setFromAxisAngle(Y, -o.sg * f.in * RAD).multiply(new Q4().setFromAxisAngle(X, f.pitch * RAD)).multiply(o.footQ)); o.toe.quaternion.copy(o.toeQ); o.toe.updateMatrixWorld(true); }
      // hands on the thighs: flat on top, a little past half way to the knee, fingers turned slightly inwards
      if (h.type === 'thigh') for (const o of sides) { const tx = o.K.clone().sub(o.H).normalize(), nrm = perp(Y, tx), G = o.H.clone().addScaledVector(tx, o.legA * 0.6).addScaledVector(nrm, st.thighTop + 1.6).addScaledVector(X, -o.sg * 1.0);
        const f1 = perp(tx.clone().addScaledVector(X, -o.sg * 0.3), nrm), p1 = nrm.clone().negate(); arms.push({ o, T: G.clone().addScaledVector(f1, -0.55 * o.knuckle), f1, p1 }); }
      for (const { o, T, f1, p1 } of arms) { const S = wp(o.upper), e = spec.elbow, r = solve(S, T, o.armA, o.armB, new V3(o.sg * e[0], e[1], e[2])); aim(o.upper, o.fore, S, r, o.armSign); orient(o, f1, p1); miss[o.s + 'hand'] = r.miss / U;
        if (h.curl) for (const ch of o.fingers) ch.forEach((j, k) => { j.b.quaternion.copy(j.q).multiply(new Q4().setFromAxisAngle(Z, st.flex * h.curl[k] * RAD)); }); }
      bip.updateMatrixWorld(true); break;
    }
    return { O, miss };
  };
  return st;
}

// ---------- helmet ----------
// An open-face helmet as most riders in Bengaluru wear: a shell over the skull down to the ears and the nape, a short peak
// and a chin strap. Built round the eyes (eye: midpoint of the eye bones, k: head size against the male model's), in the
// model's own units and bind pose. Returns the ellipsoid (the shader pulls hair inside it) and two meshes: full and far.
export function buildHelmet(eye, k, unit) {
  const c = [eye[0], eye[1] + 2.0 * k * unit, eye[2] - 7.35 * k * unit], r = [11.4 * k * unit, 13.4 * k * unit, 13.6 * k * unit];
  // how far down the shell comes, as a fraction of its height from the centre: over the brow (RIM_F), and round the ears and
  // nape (RIM_B); between the two it steps down in front of the ear, where the cosine of the angle from straight ahead is S0..S1
  const RIM_F = 0.14, RIM_B = -0.5, S0 = 0.45, S1 = 0.8;
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const rimY = (cz) => RIM_B + (RIM_F - RIM_B) * sm(S0, S1, cz); // cz: cosine of the angle round from straight ahead
  const make = (N, M, detail) => {
    const pos = [], nrm = [], dark = [], idx = []; const v = (p, n, d) => { pos.push(p[0], p[1], p[2]); const l = Math.hypot(n[0], n[1], n[2]) || 1; nrm.push(n[0] / l, n[1] / l, n[2] / l); dark.push(d); return pos.length / 3 - 1; };
    const on = (q, s = 1) => [c[0] + r[0] * q[0] * s, c[1] + r[1] * q[1] * s, c[2] + r[2] * q[2] * s];
    const top = v(on([0, 1, 0]), [0, 1, 0], 0); const ring = [];
    for (let i = 0; i < N; i++) { const ph = (i / N) * 2 * Math.PI, sx = Math.sin(ph), cz = Math.cos(ph), te = Math.acos(rimY(cz)); ring.push([]);
      for (let j = 1; j <= M; j++) { const th = (j / M) * te, q = [Math.sin(th) * sx, Math.cos(th), Math.sin(th) * cz]; ring[i].push(v(on(q), [q[0] / r[0], q[1] / r[1], q[2] / r[2]], 0)); } }
    for (let i = 0; i < N; i++) { const a = ring[i], b = ring[(i + 1) % N]; idx.push(top, a[0], b[0]); for (let j = 0; j < M - 1; j++) idx.push(a[j], a[j + 1], b[j + 1], a[j], b[j + 1], b[j]); }
    const rimQ = (i) => { const ph = (i / N) * 2 * Math.PI, y = rimY(Math.cos(ph)), s = Math.sqrt(1 - y * y); return [s * Math.sin(ph), y, s * Math.cos(ph)]; };
    if (detail) { // the edge of the shell: a dark band turned in towards the head
      const out = [], inn = []; for (let i = 0; i < N; i++) { const q = rimQ(i); out.push(v(on(q), [q[0] * 0.3, -1, q[2] * 0.3], 1)); inn.push(v(on(q, 0.86), [q[0] * 0.3, -1, q[2] * 0.3], 1)); }
      for (let i = 0; i < N; i++) { const j = (i + 1) % N; idx.push(out[i], inn[i], inn[j], out[i], inn[j], out[j], out[i], inn[j], inn[i], out[i], out[j], inn[j]); } }
    // peak over the brow, both faces
    { const span = Math.round(N / 6), a = [], b = []; for (let s = -span; s <= span; s++) { const i = (s + N) % N, q = rimQ(i), p = on(q), w = Math.cos((s / (span + 0.6)) * Math.PI / 2), o = [p[0] * 1 + (p[0] - c[0]) * 0.1 * w, p[1] - 0.9 * k * unit * w, p[2] + 4.6 * k * unit * w];
        a.push([v(p, [0, 1, 0.25], 1), v(o, [0, 1, 0.25], 1)]); b.push([v(p, [0, -1, -0.1], 1), v(o, [0, -1, -0.1], 1)]); }
      for (let s = 0; s < a.length - 1; s++) { idx.push(a[s][0], a[s][1], a[s + 1][1], a[s][0], a[s + 1][1], a[s + 1][0]); idx.push(b[s][0], b[s + 1][1], b[s][1], b[s][0], b[s + 1][0], b[s + 1][1]); } }
    if (detail) for (const sd of [1, -1]) { // chin strap: from the shell in front of the ear, round the jaw, to under the chin
      const u = k * unit, pts = [[sd * 9.3 * u + c[0], c[1] - 6.4 * u, c[2] + 4.6 * u], [sd * 6.9 * u + c[0], eye[1] - 8.6 * u, eye[2] - 1.4 * u], [sd * 4.6 * u + c[0], eye[1] - 11.7 * u, eye[2] - 0.2 * u], [c[0], eye[1] - 12.9 * u, eye[2] + 0.6 * u]], w = 0.85 * u;
      const rows = pts.map((p, i) => { const n = [sd * (i < 3 ? 1 : 0.3), i < 2 ? -0.1 : -0.8, 0.25]; return [v([p[0], p[1], p[2] + w], n, 1), v([p[0], p[1], p[2] - w], n, 1)]; });
      for (let i = 0; i < rows.length - 1; i++) { const A = rows[i], B = rows[i + 1]; if (sd > 0) idx.push(A[0], B[0], B[1], A[0], B[1], A[1], A[0], B[1], B[0], A[0], A[1], B[1]); else idx.push(A[0], B[1], B[0], A[0], A[1], B[1], A[0], B[0], B[1], A[0], B[1], A[1]); } }
    return { pos, nrm, dark, idx };
  };
  return { c, r, rim: [RIM_F, RIM_B, S0, S1], full: make(24, 6, true), far: make(10, 3, false) };
}
