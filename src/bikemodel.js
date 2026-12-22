import { THREE } from './core.js';
import * as G from './bikegeom.js';

// The cycle: a black hardtail mountain bike with lime lettering, knobbly tyres, a suspension fork, disc brakes
// and a 3 x 8 drivetrain. Everything is built here from the measurements in bikegeom.js; nothing is downloaded.
// Returns the groups the ride turns: steer (bars, fork and front wheel), wheels, crank and pedals.
const V = (x, y, z) => new THREE.Vector3(x, y, z), P = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const LIME = '#9be22d';

function canvasTex(w, h, draw, repeat) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; }
// lettering that runs along a tube: the same word on both sides, each the right way round for someone looking at that side
function tubeTex(word, opts = {}) {
  return canvasTex(256, 1024, (g, w, h) => { g.fillStyle = opts.bg || '#060607'; g.fillRect(0, 0, w, h);
    if (opts.band) { g.fillStyle = LIME; for (const x of [0, w - 26]) { g.beginPath(); g.moveTo(x, h * 0.08); g.lineTo(x + 26, h * 0.08); g.lineTo(x + 26, h * 0.5); g.lineTo(x, h * 0.56); g.fill(); } }
    g.fillStyle = opts.color || LIME; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `italic 900 ${opts.size || 108}px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`;
    const at = (x, rot) => { g.save(); g.translate(x, h * (opts.at ?? 0.5)); g.rotate(rot); g.scale(opts.stretch || 1.5, 1); g.fillText(word, 0, 4); g.restore(); };
    at(64, -Math.PI / 2); at(192, Math.PI / 2);
    if (opts.lines) { g.fillStyle = LIME; g.fillRect(118, h * 0.1, 5, h * 0.8); g.fillRect(133, h * 0.1, 5, h * 0.8); } });
}
// lettering round a ring (tyre wall, rim): transparent except for the letters
function ringTex(parts, size = 1024) {
  return canvasTex(size, size, (g, w) => { g.clearRect(0, 0, w, w); g.translate(w / 2, w / 2); g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const p of parts) { g.fillStyle = p.color; g.font = `${p.weight || 800} ${p.size}px "Arial Narrow", Arial, sans-serif`; const step = (p.gap || 0.62) * p.size / p.r;
      for (const a0 of p.at) { const n = p.text.length; for (let i = 0; i < n; i++) { const a = a0 + (i - (n - 1) / 2) * step; g.save(); g.rotate(a); g.translate(0, -p.r); g.fillText(p.text[i], 0, 0); g.restore(); } } } });
}

export function makeBike() {
  const root = new THREE.Group(); root.name = 'bike';
  const paint = new THREE.MeshPhysicalMaterial({ color: 0x060607, roughness: 0.36, metalness: 0, clearcoat: 0.55, clearcoatRoughness: 0.22 });
  const alu = new THREE.MeshStandardMaterial({ color: 0xd3d6da, metalness: 1, roughness: 0.26 }), steel = new THREE.MeshStandardMaterial({ color: 0x9a9da3, metalness: 1, roughness: 0.38 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.55, metalness: 0.5 }), rubber = new THREE.MeshStandardMaterial({ color: 0x121213, roughness: 0.9 }), plastic = new THREE.MeshStandardMaterial({ color: 0x18181a, roughness: 0.7 });
  const lime = new THREE.MeshStandardMaterial({ color: 0x9be22d, roughness: 0.5 }), red = new THREE.MeshStandardMaterial({ color: 0xd0201c, roughness: 0.3, emissive: 0x400000 });
  const painted = (tex) => new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.36, metalness: 0, clearcoat: 0.55, clearcoatRoughness: 0.22 });
  const tube = (a, b, r0, r1, mat, parent, seg = 14) => { const d = new THREE.Vector3().subVectors(b, a), len = d.length(); const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, len, seg), mat); m.position.copy(a).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); m.castShadow = true; parent.add(m); return m; };
  const ball = (p, r, mat, parent) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), mat); m.position.copy(p); parent.add(m); return m; };
  const box = (w, h, d, mat, parent, p, rot) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); if (p) m.position.copy(p); if (rot) m.rotation.set(rot[0], rot[1], rot[2]); m.castShadow = true; parent.add(m); return m; };
  const axleX = (r, w, mat, parent, p, seg = 20) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, seg), mat); m.rotation.z = Math.PI / 2; if (p) m.position.copy(p); m.castShadow = true; parent.add(m); return m; };

  // ---------- frame ----------
  const bb = P(G.BB), rear = P(G.REAR), htTop = P(G.PIVOT), htBot = P(G.HT_BOTTOM), seatTop = P(G.along(0.46)), ttSeat = P(G.along(0.4)), saddle = P(G.SADDLE);
  tube(htBot.clone().addScaledVector(P(G.AXIS), -0.004), htTop, 0.027, 0.027, paint, root);
  const dtA = bb.clone(), dtB = htBot.clone().addScaledVector(P(G.AXIS), 0.03).add(V(0, 0, 0.012)); tube(dtA, dtB, 0.03, 0.027, painted(tubeTex('BENGALURU', { band: true, size: 104, stretch: 1.75, at: 0.5 })), root, 20);
  const ttB = htTop.clone().addScaledVector(P(G.AXIS), -0.022).add(V(0, 0, 0.014)); tube(ttSeat, ttB, 0.019, 0.021, painted(tubeTex('TRAIL 27.5', { size: 54, stretch: 1.3, at: 0.3, lines: true })), root, 16);
  tube(bb, seatTop, 0.0185, 0.0175, painted(tubeTex('NAMMA', { size: 70, stretch: 1.3, at: 0.55 })), root, 16);
  tube(P(G.along(0.445)), ttSeat.clone().lerp(ttB, 0.13), 0.011, 0.011, paint, root, 10); // the little brace under the seat cluster
  axleX(0.024, 0.074, paint, root, bb); ball(ttSeat, 0.02, paint, root); ball(dtB, 0.027, paint, root);
  for (const s of [-1, 1]) {
    const dz = rear.clone().add(V(s * 0.07, 0, 0)); tube(bb.clone().add(V(s * 0.034, 0.004, 0.02)), dz, 0.0115, 0.009, paint, root, 10); tube(P(G.along(0.39)).add(V(s * 0.021, 0, 0.012)), dz, 0.0085, 0.0075, paint, root, 10);
    box(0.006, 0.05, 0.045, dark, root, dz.clone().add(V(0, 0.004, -0.008)));
  }
  tube(P(G.along(0.39)).add(V(-0.021, 0, 0.012)), P(G.along(0.39)).add(V(0.021, 0, 0.012)), 0.0085, 0.0085, paint, root, 8);
  // seat post, clamp and saddle
  tube(P(G.along(0.44)), P(G.along(0.6)), 0.0136, 0.0136, alu, root, 14); tube(P(G.along(0.452)), P(G.along(0.472)), 0.0205, 0.0205, dark, root, 14); box(0.04, 0.02, 0.045, dark, root, P(G.along(0.598)));
  { const sh = new THREE.Shape(); const pts = [[0, -0.15], [0.02, -0.14], [0.024, -0.09], [0.04, -0.03], [0.068, 0.04], [0.074, 0.09], [0.058, 0.118], [0, 0.125]]; sh.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) sh.lineTo(pts[i][0], pts[i][1]); for (let i = pts.length - 2; i >= 0; i--) sh.lineTo(-pts[i][0], pts[i][1]);
    const sg = new THREE.ExtrudeGeometry(sh, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.011, bevelSize: 0.01, bevelSegments: 4, curveSegments: 8 }); sg.rotateX(Math.PI / 2); { const sp = sg.attributes.position; for (let i = 0; i < sp.count; i++) { const x = sp.getX(i), z = sp.getZ(i); sp.setY(i, sp.getY(i) - x * x * 2.6 + Math.max(0, z - 0.04) * 0.16 - Math.max(0, -z - 0.09) * 0.12); } sg.computeVertexNormals(); } // outline now in x-z (nose towards -z), thickness downwards
    const sd = new THREE.Mesh(sg, new THREE.MeshStandardMaterial({ color: 0x141415, roughness: 0.62 })); sd.position.copy(saddle).add(V(0, -0.011, 0.012)); sd.rotation.x = 0.02; sd.castShadow = true; root.add(sd);
    for (const s of [-1, 1]) { const y = saddle.y - 0.05; tube(V(s * 0.022, y + 0.012, saddle.z - 0.085), V(s * 0.022, y, saddle.z - 0.03), 0.0035, 0.0035, alu, root, 6); tube(V(s * 0.022, y, saddle.z - 0.03), V(s * 0.022, y, saddle.z + 0.05), 0.0035, 0.0035, alu, root, 6); tube(V(s * 0.022, y, saddle.z + 0.05), V(s * 0.04, y + 0.016, saddle.z + 0.105), 0.0035, 0.0035, alu, root, 6); } }

  // ---------- wheels ----------
  const tyreWall = ringTex([{ text: 'COUNTRY TRAIL  27.5 x 2.25', color: '#e8e8e4', size: 26, r: 468, at: [0, Math.PI], weight: 700, gap: 0.66 }, { text: 'BLR', color: LIME, size: 34, r: 468, at: [Math.PI / 2, -Math.PI / 2], weight: 900, gap: 0.8 }]);
  const rimSide = ringTex([{ text: 'TUBELESS READY', color: LIME, size: 36, r: 490, at: [0.5, 0.5 + 2.094, 0.5 + 4.189], weight: 900, gap: 0.7 }]);
  const knobGeo = new THREE.BoxGeometry(1, 1, 1), spokeGeo = new THREE.CylinderGeometry(0.0011, 0.0011, 1, 4, 1, true);
  const makeWheel = (rearWheel) => {
    const w = new THREE.Group(); const R = G.WHEEL_R, tr = 0.027, Rc = R - tr - 0.005;
    const tyre = new THREE.Mesh(new THREE.TorusGeometry(Rc, tr, 14, 56), rubber); tyre.rotation.y = Math.PI / 2; tyre.scale.z = 0.98; tyre.castShadow = true; w.add(tyre);
    // tread blocks: a staggered centre row and a row on each shoulder
    const rows = [], N = 46; for (let i = 0; i < N; i++) { const a = (i / N) * Math.PI * 2; rows.push([a, i % 2 ? 0.22 : -0.22, 0.013, 0.0052, 0.015], [a, i % 2 ? -0.5 : 0.5, 0.011, 0.005, 0.014], [a + Math.PI / N, 1.02, 0.012, 0.0062, 0.017], [a + Math.PI / N, -1.02, 0.012, 0.0062, 0.017]); }
    const knobs = new THREE.InstancedMesh(knobGeo, rubber, rows.length); const M = new THREE.Matrix4(), M2 = new THREE.Matrix4();
    rows.forEach(([a, b, sx, sy, sz], i) => { M.makeRotationX(a); M2.makeTranslation(0, Rc, 0); M.multiply(M2); M2.makeRotationZ(-b); M.multiply(M2); M2.makeTranslation(0, tr + sy * 0.4, 0); M.multiply(M2); M2.makeScale(sx, sy, sz); M.multiply(M2); knobs.setMatrixAt(i, M); }); knobs.castShadow = false; w.add(knobs);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(Rc - tr - 0.006, 0.0125, 8, 56), dark); rim.rotation.y = Math.PI / 2; rim.scale.set(1, 1, 1); rim.castShadow = true; w.add(rim);
    for (const s of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.RingGeometry(Rc - 0.03, Rc + 0.012, 64), new THREE.MeshStandardMaterial({ map: tyreWall, transparent: true, alphaTest: 0.35, roughness: 0.8, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }));
      wall.rotation.y = s * Math.PI / 2; wall.position.x = s * (tr * 0.93); w.add(wall);
      const rs = new THREE.Mesh(new THREE.RingGeometry(Rc - tr - 0.02, Rc - tr + 0.004, 64), new THREE.MeshStandardMaterial({ map: rimSide, transparent: true, alphaTest: 0.35, roughness: 0.5, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }));
      rs.rotation.y = s * Math.PI / 2; rs.position.x = s * 0.0128; w.add(rs);
    }
    // 28 spokes, laced three-cross to two flanges
    const hubW = rearWheel ? 0.062 : 0.05, fl = 0.027, rr = Rc - tr - 0.012, NS = 28; const sp = new THREE.InstancedMesh(spokeGeo, alu, NS); const q = new THREE.Quaternion(), a3 = V(0, 0, 0), b3 = V(0, 0, 0), d3 = V(0, 0, 0), mid = V(0, 0, 0), sc = V(1, 1, 1);
    for (let i = 0; i < NS; i++) { const side = i % 2 ? 1 : -1, lead = (i >> 1) % 2 ? 1 : -1, ar = (i / NS) * Math.PI * 2, ah = ar + lead * 1.02; a3.set(side * hubW * 0.5, Math.cos(ah) * fl, Math.sin(ah) * fl); b3.set(side * 0.004, Math.cos(ar) * rr, Math.sin(ar) * rr); d3.subVectors(b3, a3); const len = d3.length(); q.setFromUnitVectors(V(0, 1, 0), d3.normalize()); mid.addVectors(a3, b3).multiplyScalar(0.5); sc.set(1, len, 1); M.compose(mid, q, sc); sp.setMatrixAt(i, M); } w.add(sp);
    axleX(0.016, hubW + 0.03, alu, w, V(0, 0, 0)); for (const s of [-1, 1]) axleX(fl + 0.003, 0.004, alu, w, V(s * hubW * 0.5, 0, 0));
    // brake disc on the left
    const disc = new THREE.Mesh(new THREE.RingGeometry(0.058, 0.08, 40), new THREE.MeshStandardMaterial({ color: 0xc8cbd0, metalness: 1, roughness: 0.3, side: THREE.DoubleSide })); disc.rotation.y = Math.PI / 2; disc.position.x = -(hubW * 0.5 + 0.012); w.add(disc);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; tube(V(-(hubW * 0.5 + 0.012), Math.cos(a) * 0.022, Math.sin(a) * 0.022), V(-(hubW * 0.5 + 0.012), Math.cos(a + 0.5) * 0.06, Math.sin(a + 0.5) * 0.06), 0.004, 0.003, alu, w, 5).castShadow = false; }
    return w;
  };
  const rearWheel = makeWheel(true); rearWheel.position.copy(rear); root.add(rearWheel);
  // cassette on the rear wheel (it turns with it)
  for (let i = 0; i < 7; i++) axleX(0.026 + (6 - i) * 0.0058, 0.0028, steel, rearWheel, V(0.036 + i * 0.0048, 0, 0), 28);
  box(0.016, 0.04, 0.05, dark, root, rear.clone().add(V(-0.052, 0.062, -0.062)), [0.5, 0, 0]); // rear brake caliper
  // rear mech: a body below the axle and a cage with two jockey wheels
  { const ax = rear.clone().add(V(0.066, 0, 0)); box(0.022, 0.05, 0.03, alu, root, ax.clone().add(V(0.004, -0.045, 0.006)), [0.3, 0, 0]); const j1 = ax.clone().add(V(0, -0.085, -0.02)), j2 = ax.clone().add(V(0, -0.165, 0.012)); axleX(0.021, 0.006, dark, root, j1, 12); axleX(0.021, 0.006, dark, root, j2, 12); for (const s of [-1, 1]) box(0.002, 0.1, 0.018, dark, root, j1.clone().lerp(j2, 0.5).add(V(s * 0.005, 0, 0)), [-0.38, 0, 0]); }

  // ---------- cranks, rings, pedals and chain ----------
  const crank = new THREE.Group(); crank.position.copy(bb); root.add(crank); const pedals = [];
  for (const s of [1, -1]) { // right crank points up at angle 0
    const dir = s, x = s * 0.062; const arm = box(0.014, G.CRANK + 0.03, 0.03, alu, crank, V(x + s * 0.012, dir * G.CRANK * 0.5, 0)); arm.geometry = new THREE.BoxGeometry(0.014, G.CRANK + 0.03, 0.03); axleX(0.019, 0.016, alu, crank, V(x + s * 0.012, 0, 0), 14);
    const ped = new THREE.Group(); ped.position.set(s * G.PEDAL_X, dir * G.CRANK, 0); crank.add(ped); pedals.push(ped);
    axleX(0.006, 0.07, steel, ped, V(-s * 0.03, 0, 0), 8); box(0.09, G.PEDAL_TOP * 2, 0.085, plastic, ped, V(0, 0, 0)); box(0.07, G.PEDAL_TOP * 2 - 0.008, 0.01, red, ped, V(0, 0, 0.044)); box(0.07, G.PEDAL_TOP * 2 - 0.008, 0.01, red, ped, V(0, 0, -0.044));
    for (const pz of [-0.03, 0, 0.03]) box(0.084, G.PEDAL_TOP * 2 + 0.004, 0.004, dark, ped, V(0, 0, pz));
  }
  for (const [r, x] of [[0.098, 0.05], [0.079, 0.043], [0.058, 0.036]]) { const ring = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.003, 40, 1, true), steel); ring.rotation.z = Math.PI / 2; ring.position.x = x; crank.add(ring); const face = new THREE.Mesh(new THREE.RingGeometry(r - 0.014, r, 40), new THREE.MeshStandardMaterial({ color: 0xb9bcc1, metalness: 1, roughness: 0.35, side: THREE.DoubleSide })); face.rotation.y = Math.PI / 2; face.position.x = x; face.castShadow = true; crank.add(face); }
  for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + 0.4; tube(V(0.046, 0, 0), V(0.046, Math.cos(a) * 0.088, Math.sin(a) * 0.088), 0.009, 0.006, alu, crank, 6); }
  { const cx = 0.05, top = [bb.clone().add(V(cx, 0.098, 0)), rear.clone().add(V(cx, 0.05, 0))], low = [bb.clone().add(V(cx, -0.098, 0)), rear.clone().add(V(cx, -0.165, 0.012 + 0.021)), rear.clone().add(V(cx, -0.085, -0.02 - 0.021)), rear.clone().add(V(cx, -0.03, 0.03))];
    const link = (a, b) => { const m = tube(a, b, 0.0042, 0.0042, steel, root, 5); m.scale.x = 0.55; return m; }; link(top[0], top[1]); link(low[0], low[1]); link(low[1], low[2]); link(low[2], low[3]); }

  // ---------- steering: bars, stem, fork and front wheel ----------
  const pivot = new THREE.Group(); pivot.position.copy(htTop); pivot.rotation.x = G.HEAD_TILT; root.add(pivot); const steer = new THREE.Group(); pivot.add(steer); const st = new THREE.Group(); st.rotation.x = -G.HEAD_TILT; steer.add(st);
  const L = (a) => P(a).sub(htTop); // a bike-frame point, seen from the pivot
  const bar = L(G.BAR), crown = L(G.CROWN), axle = L(G.FRONT), ax = P(G.AXIS);
  tube(crown, bar.clone().setY(0).setZ(0).addScaledVector(ax, 0.045), 0.0145, 0.0145, dark, st, 10); // steerer, spacers and top cap
  tube(V(0, 0, 0).addScaledVector(ax, 0.004), V(0, 0, 0).addScaledVector(ax, 0.058), 0.019, 0.019, dark, st, 14); tube(V(0, 0, 0).addScaledVector(ax, 0.036), bar, 0.016, 0.017, dark, st, 12); axleX(0.021, 0.044, dark, st, bar, 14);
  // handlebar: bright alloy with black grips
  { const pts = []; for (let i = G.BAR_LINE.length - 1; i > 0; i--) pts.push(V(-G.BAR_LINE[i][0], G.BAR_LINE[i][1], G.BAR_LINE[i][2])); for (const p of G.BAR_LINE) pts.push(V(p[0], p[1], p[2])); const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.35);
    const hb = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, 0.0118, 12), alu); hb.position.copy(bar); hb.castShadow = true; st.add(hb);
    for (const s of [-1, 1]) { const a = curve.getPointAt(s > 0 ? 0.845 : 0.155).add(bar), b = curve.getPointAt(s > 0 ? 1 : 0).add(bar); tube(a, b, G.GRIP_R, G.GRIP_R, rubber, st, 16); const d = b.clone().sub(a).normalize(); const fl = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.006, 16), rubber); fl.position.copy(a); fl.quaternion.setFromUnitVectors(V(0, 1, 0), d); st.add(fl); const cap = fl.clone(); cap.position.copy(b); st.add(cap);
      for (let i = 1; i < 9; i++) { const rib = new THREE.Mesh(new THREE.TorusGeometry(G.GRIP_R + 0.0006, 0.0016, 4, 14), rubber); rib.position.copy(a).lerp(b, i / 9); rib.quaternion.setFromUnitVectors(V(0, 0, 1), d); st.add(rib); }
      // brake lever, its clamp and a thumb shifter
      const c = a.clone().addScaledVector(d, -0.03); box(0.022, 0.022, 0.03, dark, st, c.clone().add(V(0, -0.004, -0.012))); const lv = box(0.105, 0.008, 0.013, alu, st, c.clone().add(V(s * 0.05, -0.012, -0.038))); lv.rotation.y = -s * 0.33; box(0.03, 0.016, 0.026, plastic, st, c.clone().add(V(-s * 0.02, -0.018, 0.006)));
      const cable = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([c.clone().add(V(-s * 0.008, -0.004, -0.028)), c.clone().add(V(-s * 0.07, 0.02, -0.12)), V(-s * 0.035, bar.y - 0.03, bar.z - 0.13), V(s * 0.02, bar.y - 0.16, bar.z - 0.07), V(s * (s > 0 ? 0.03 : 0.058), crown.y - 0.02, crown.z - 0.03)]), 28, 0.0026, 5), rubber); st.add(cable); } }
  // a small bell and the ride computer
  { const bell = new THREE.Mesh(new THREE.SphereGeometry(0.022, 14, 8, 0, 6.3, 0, 1.7), alu); bell.position.copy(bar).add(V(-0.105, 0.03, 0.004)); st.add(bell); axleX(0.006, 0.02, dark, st, bar.clone().add(V(-0.105, 0.016, 0.004))).rotation.z = 0; }
  const unit = new THREE.Group(); unit.position.copy(bar).add(V(0, 0.034, 0.036)); unit.rotation.x = -1.0; st.add(unit);
  box(0.094, 0.062, 0.016, dark, unit); const dc = document.createElement('canvas'); dc.width = 256; dc.height = 152; const dtex = new THREE.CanvasTexture(dc); dtex.colorSpace = THREE.SRGBColorSpace; dtex.anisotropy = 8;
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.082, 0.05), new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: dtex, emissiveIntensity: 0.85, roughness: 0.25 })); screen.position.z = 0.0086; unit.add(screen);
  const drawSpeed = (kmh, back) => { const g = dc.getContext('2d'); g.fillStyle = '#16303c'; g.fillRect(0, 0, 256, 152); g.fillStyle = '#e9f6fb'; g.textBaseline = 'alphabetic'; g.textAlign = 'right'; g.font = '700 104px -apple-system, "Segoe UI", Roboto, sans-serif'; g.fillText(String(kmh), 158, 112); g.textAlign = 'left'; g.font = '600 26px -apple-system, "Segoe UI", Roboto, sans-serif'; g.fillStyle = '#bfe0ea'; g.fillText('km/h', 168, 110); g.fillText(back ? 'R' : '', 172, 52);
    g.fillStyle = '#5d8794'; for (let i = 0; i < 14; i++) g.fillRect(22 + i * 15.4, 130, 11, 6); g.fillStyle = '#e9f6fb'; for (let i = 0; i < Math.min(14, Math.round(kmh / 2.8)); i++) g.fillRect(22 + i * 15.4, 130, 11, 6); dtex.needsUpdate = true; };
  drawSpeed(0, false);
  // fork: crown, bright stanchions, black lowers with an arch, and the caliper
  box(0.15, 0.03, 0.045, dark, st, crown.clone().addScaledVector(ax, -0.004), [G.HEAD_TILT, 0, 0]);
  const fw = V(0, Math.sin(G.HEAD_TILT), -Math.cos(G.HEAD_TILT)); const lowTex = tubeTex('XC 100', { size: 58, stretch: 1.2, at: 0.42, color: LIME });
  for (const s of [-1, 1]) { const top = crown.clone().add(V(s * 0.06, 0, 0)), mid = top.clone().addScaledVector(ax, -0.106), low = top.clone().addScaledVector(ax, -0.47).addScaledVector(fw, 0.012); tube(mid, top, 0.0155, 0.0155, alu, st, 14); tube(low, mid.clone().addScaledVector(ax, 0.012), 0.0195, 0.021, painted(lowTex), st, 16); axleX(0.0225, 0.012, dark, st, mid.clone().addScaledVector(ax, 0.012), 14).quaternion.setFromUnitVectors(V(0, 1, 0), ax);
    tube(low, axle.clone().add(V(s * 0.06, 0, 0)), 0.017, 0.013, paint, st, 10); }
  { const archAt = crown.clone().addScaledVector(ax, -0.1).addScaledVector(fw, 0.004); const arch = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.0125, 8, 18, Math.PI), paint); arch.position.copy(archAt); arch.rotation.x = G.HEAD_TILT - 0.95; arch.castShadow = true; st.add(arch); }
  box(0.016, 0.045, 0.04, dark, st, axle.clone().add(V(-0.045, 0.07, 0.055)), [-0.5, 0, 0]);
  const frontWheel = makeWheel(false); frontWheel.position.copy(axle); st.add(frontWheel);
  return { root, steer, frontWheel, rearWheel, crank, pedals, drawSpeed, unit };
}
