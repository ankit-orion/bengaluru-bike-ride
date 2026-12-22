// Turns Microsoft Rocketbox avatars (FBX + TGA) and motion-capture clips (FBX) into the compact
// files the game loads from public/people/.
//
//   node pipeline/people/convert.mjs <source dir> [avatar name ...]
//
// <source dir> holds fbx/<Avatar>.fbx, tex/<Avatar>__{body,head,opacity}_color.tga and anim/<clip>.fbx
// (see pipeline/people/fetch.sh). For each avatar this writes
//   public/people/<Avatar>.bin   geometry (three levels of detail on one vertex buffer), skin weights and
//                                every clip baked to bone matrices (half floats, one row per frame)
//   public/people/<Avatar>.jpg   2048x1024 atlas: body 1024 | head 512 over hair/lash colour 512 | hair alpha
//   public/people/<Avatar>_n.jpg 1024x512, the same layout: normal x and y in red and green, roughness in blue
// and public/people/index.json listing them.
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
import { loadFBX, THREE } from './fbx_node.mjs';
import { AVATARS, CLIPS } from './config.mjs';
import { SEATED, SEAT_BASE, SEAT_HEIGHT, createSeater, buildHelmet, CRUISER, cruiserPose } from './seated.mjs';
import { buildSuit, KIND_BYTE } from './suit.mjs';
const { MeshoptSimplifier } = await import('three/addons/libs/meshopt_simplifier.module.js');
await MeshoptSimplifier.ready;

const SRC = process.argv[2]; if (!SRC) { console.error('usage: node pipeline/people/convert.mjs <source dir> [avatar ...]'); process.exit(1); }
const only = process.argv.slice(3);
const OUT = process.env.PEOPLE_OUT ? path.resolve(process.env.PEOPLE_OUT) : path.resolve(import.meta.dirname, '../../public/people'); fs.mkdirSync(OUT, { recursive: true }); // PEOPLE_OUT=<dir> writes somewhere else (to try a change without touching the game's files)
const CM = 0.01;
// The cruiser's seated pose is fitted to where src/vehicles.js puts its seat, grips and footboards now (seated.mjs: fitted()).
// CRUISER_ANCHORS='{"seat":[x,y,z],"grip":[x,y,z],"foot":[x,y,z]}' gives them outright instead (left grip and left footboard, x > 0).
let cruiser = { ...CRUISER }, cruiserFrom = 'seated.mjs (the vehicle model could not be read)';
try { if (process.env.CRUISER_ANCHORS) { Object.assign(cruiser, JSON.parse(process.env.CRUISER_ANCHORS)); cruiserFrom = 'CRUISER_ANCHORS'; }
  else { const V = await import('../../src/vehicles.js'), an = V.buildVehicleGeometry('cruiser', 0).anchors; if (!an || !an.seat || !an.gripL || !an.footL) throw new Error('no cruiser anchors');
    cruiser = { ...cruiser, seat: an.seat, grip: an.gripL, foot: an.footL }; if (an.gripAxisL) cruiser.gripAxis = an.gripAxisL; if (an.gripR > 0) cruiser.gripR = an.gripR; if (an.board !== undefined) cruiser.board = an.board; cruiserFrom = 'src/vehicles.js'; } }
catch (e) { console.warn('cruiser anchors: ' + e.message + '; using the ones written in seated.mjs'); }
const SEATS = [...SEATED, cruiserPose(cruiser)];
console.log(`cruiser pose fitted to anchors from ${cruiserFrom}: seat ${cruiser.seat.map((v) => +v.toFixed(3))} grip ${cruiser.grip.map((v) => +v.toFixed(3))} foot ${cruiser.foot.map((v) => +v.toFixed(3))}`);
const PHONE = { w: 0.07, l: 0.146, t: 0.008, along: 0.085, lift: 0.011, side: 0.03 }; // metres; along = centre's distance from the wrist towards the knuckles

// ---------- clips ----------
const clipCache = new Map();
function loadClip(file) {
  if (clipCache.has(file)) return clipCache.get(file);
  const root = loadFBX(path.join(SRC, 'anim', file + '.fbx')); const clip = root.animations[0]; const q = new Map(); let rootPos = null;
  for (const t of clip.tracks) { const [node, prop] = t.name.split('.'); if (prop === 'quaternion') q.set(node, { t, it: t.createInterpolant() }); if (t.name === 'Bip01.position') rootPos = { t, it: t.createInterpolant() }; }
  const by = (n) => clip.tracks.find((t) => t.name === n);
  const leg = by('Bip01_L_Calf.position').values[0] + by('Bip01_L_Foot.position').values[0];
  const n = rootPos.t.times.length, v = rootPos.t.values; const dur = rootPos.t.times[n - 1];
  const travel = [v[(n - 1) * 3] - v[0], v[(n - 1) * 3 + 2] - v[2]];
  const c = { q, rootPos, dur, leg, travel }; clipCache.set(file, c); return c;
}

// ---------- geometry ----------
function weld(a, n) {
  // a: { pos, nrm, uv, op, si, sw } flat arrays for n corners; returns unique vertices and an index
  const map = new Map(); const index = new Uint32Array(n); const keep = [];
  for (let i = 0; i < n; i++) {
    const k = [Math.round(a.pos[i * 3] * 2e4), Math.round(a.pos[i * 3 + 1] * 2e4), Math.round(a.pos[i * 3 + 2] * 2e4), Math.round(a.nrm[i * 3] * 60), Math.round(a.nrm[i * 3 + 1] * 60), Math.round(a.nrm[i * 3 + 2] * 60), Math.round(a.uv[i * 2] * 8192), Math.round(a.uv[i * 2 + 1] * 8192), a.op[i]].join(',');
    let j = map.get(k); if (j === undefined) { j = keep.length; keep.push(i); map.set(k, j); } index[i] = j;
  }
  const m = keep.length; const out = { n: m, pos: new Float32Array(m * 3), nrm: new Float32Array(m * 3), uv: new Float32Array(m * 2), op: new Uint8Array(m), mat: new Uint8Array(m), si: new Uint8Array(m * 4), sw: new Float32Array(m * 4), index };
  keep.forEach((i, j) => { for (let k = 0; k < 3; k++) { out.pos[j * 3 + k] = a.pos[i * 3 + k]; out.nrm[j * 3 + k] = a.nrm[i * 3 + k]; } out.uv[j * 2] = a.uv[i * 2]; out.uv[j * 2 + 1] = a.uv[i * 2 + 1]; out.op[j] = a.op[i]; out.mat[j] = a.mat[i]; for (let k = 0; k < 4; k++) { out.si[j * 4 + k] = a.si[i * 4 + k]; out.sw[j * 4 + k] = a.sw[i * 4 + k]; } });
  return out;
}
function simplify(g, index, ratio, maxErr) {
  const attrs = new Float32Array(g.n * 5); for (let i = 0; i < g.n; i++) { attrs[i * 5] = g.nrm[i * 3]; attrs[i * 5 + 1] = g.nrm[i * 3 + 1]; attrs[i * 5 + 2] = g.nrm[i * 3 + 2]; attrs[i * 5 + 3] = g.uv[i * 2]; attrs[i * 5 + 4] = g.uv[i * 2 + 1]; }
  const target = Math.floor((index.length * ratio) / 3) * 3;
  const [out, err] = MeshoptSimplifier.simplifyWithAttributes(index, g.pos, 3, attrs, 5, [0.4, 0.4, 0.4, 1.5, 1.5], null, target, maxErr, []);
  return { index: out, err };
}

// ---------- one avatar ----------
function convert(av) {
  const root = loadFBX(path.join(SRC, 'fbx', av.name + '.fbx')); root.updateMatrixWorld(true);
  let mesh = null; root.traverse((o) => { if (o.isSkinnedMesh) mesh = o; }); if (!mesh) throw new Error('no skinned mesh');
  const skel = mesh.skeleton; const bones = skel.bones; const byName = new Map(bones.map((b, i) => [b.name, i]));
  // world = A * sum(w * boneWorld * boneInverse) * B * position   (A also turns centimetres into metres)
  const A = new THREE.Matrix4().makeScale(CM, CM, CM).multiply(mesh.matrixWorld).multiply(mesh.bindMatrixInverse), Ainv = A.clone().invert(), B = mesh.bindMatrix, G = A.clone().multiply(B);
  let bindErr = 0; const I4 = new THREE.Matrix4(), tmp = new THREE.Matrix4();
  bones.forEach((b, i) => { tmp.multiplyMatrices(b.matrixWorld, skel.boneInverses[i]); for (let k = 0; k < 16; k++) bindErr = Math.max(bindErr, Math.abs(tmp.elements[k] - I4.elements[k]) * (k >= 12 && k < 15 ? CM : 1)); });

  // bones under the head (the face rig) are never animated here, so their vertices can ride on the head bone
  const head = byName.get('Bip01_Head'); const toHead = new Set(); bones[head].traverse((o) => { if (o !== bones[head] && byName.has(o.name)) toHead.add(byName.get(o.name)); });
  const geo = mesh.geometry; const P = geo.attributes.position, N = geo.attributes.normal, UV = geo.attributes.uv, SI = geo.attributes.skinIndex, SW = geo.attributes.skinWeight; const n = P.count;
  const matOf = new Uint8Array(n); for (const g of geo.groups) { const name = mesh.material[g.materialIndex].name; const kind = /_opacity$/.test(name) ? 2 : /_head$/.test(name) ? 1 : 0; matOf.fill(kind, g.start, g.start + g.count); }
  const used = new Map(); const useBone = (b) => { if (toHead.has(b)) b = head; if (!used.has(b)) used.set(b, used.size); return b; };
  const raw = { pos: new Float32Array(n * 3), nrm: new Float32Array(n * 3), uv: new Float32Array(n * 2), op: matOf, mat: matOf, si: new Uint16Array(n * 4), sw: new Float32Array(n * 4) };
  const v = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(G); let uvOut = 0, has2 = false;
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(P, i).applyMatrix4(G); raw.pos.set([v.x, v.y, v.z], i * 3);
    v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); raw.nrm.set([v.x, v.y, v.z], i * 3);
    let u = UV.getX(i), w = UV.getY(i); if (u < -0.001 || u > 1.001 || w < -0.001 || w > 1.001) uvOut++; u = Math.min(1, Math.max(0, u)); w = Math.min(1, Math.max(0, w)); const yi = 1 - w; // image row, from the top
    // into the atlas: body on the left half, head top-middle, hair/lash colour bottom-middle (its alpha is 0.25 to the right)
    let au, ay; if (matOf[i] === 0) { au = u * 0.5; ay = yi; } else if (matOf[i] === 1) { au = 0.5 + u * 0.25; ay = yi * 0.5; } else { au = 0.5 + u * 0.25; ay = 0.5 + yi * 0.5; has2 = true; }
    raw.uv[i * 2] = au; raw.uv[i * 2 + 1] = 1 - ay;
    const acc = new Map(); for (let k = 0; k < 4; k++) { const wt = SW.getComponent(i, k); if (wt <= 0) continue; const b = useBone(SI.getComponent(i, k)); acc.set(b, (acc.get(b) || 0) + wt); }
    const l = [...acc].sort((a, b) => b[1] - a[1]); const sum = l.reduce((s, x) => s + x[1], 0) || 1; for (let k = 0; k < 4; k++) { raw.si[i * 4 + k] = l[k] ? l[k][0] : (l[0] ? l[0][0] : useBone(head)); raw.sw[i * 4 + k] = l[k] ? l[k][1] / sum : 0; }
  }
  // compact bone numbering, parents first
  const order = bones.map((b, i) => i).filter((i) => used.has(i)); const slot = new Map(order.map((b, j) => [b, j])); const nb = order.length;
  const si8 = new Uint8Array(n * 4); for (let i = 0; i < n * 4; i++) si8[i] = slot.get(raw.si[i]); raw.si = si8;

  raw.op = matOf.map((k) => (k === 2 ? 1 : 0)); // only the hair-card and lash triangles are cut out
  const g = weld(raw, n);
  // ---------- which vertices are clothing (may take a per-person tint) and which are skin (never) ----------
  // Skin is recognised by colour: the body texture is sampled at each vertex and compared with the colour of the fingers.
  g.tint = new Uint8Array(g.n); let nCloth = 0, nSkin = 0;
  { const TS = 512; const px = execFileSync('ffmpeg', ['-v', 'error', '-i', path.join(SRC, 'tex', `${av.name}__body_color.tga`), '-vf', `scale=${TS}:${TS}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 26 });
    const at = (i) => { const u = g.uv[i * 2] * 2, y = 1 - g.uv[i * 2 + 1]; const cx = Math.min(TS - 2, Math.max(1, Math.round(u * TS))), cy = Math.min(TS - 2, Math.max(1, Math.round(y * TS))); let r = 0, gg = 0, b = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const o = ((cy + dy) * TS + cx + dx) * 3; r += px[o]; gg += px[o + 1]; b += px[o + 2]; } return [r / 9, gg / 9, b / 9]; };
    const finger = new Set(order.map((b, j) => (/Finger/.test(bones[b].name) ? j : -1)).filter((j) => j >= 0)); const ref = [];
    for (let i = 0; i < g.n; i++) if (g.mat[i] === 0 && finger.has(g.si[i * 4]) && g.sw[i * 4] > 0.6) ref.push(at(i));
    const med = (k) => { const l = ref.map((c) => c[k]).sort((a, b) => a - b); return l[l.length >> 1]; }; const sk = [med(0), med(1), med(2)], ss = sk[0] + sk[1] + sk[2];
    // none of the chosen avatars has bare legs or a bare waist, so skin-coloured cloth there (khaki trousers) is still cloth
    const canBeSkin = new Set(order.map((b, j) => (/Hand|Finger|Forearm|UpperArm|Clavicle|Neck|Spine2|Foot|Toe/.test(bones[b].name) ? j : -1)).filter((j) => j >= 0));
    for (let i = 0; i < g.n; i++) { if (g.mat[i] !== 0) continue; const c = at(i), cs = c[0] + c[1] + c[2] + 1e-3; const dr = c[0] / cs - sk[0] / ss, dg = c[1] / cs - sk[1] / ss, lum = cs / ss; const skin = canBeSkin.has(g.si[i * 4]) && Math.abs(dr) < 0.05 && Math.abs(dg) < 0.035 && lum > 0.3 && lum < 2.2; if (skin) nSkin++; else { g.tint[i] = 1; nCloth++; } }
    // a cloth vertex whose neighbours are mostly skin is a stray (a seam, a shadow in the texture): leave it untinted, and the other way round
    const nb = Array.from({ length: g.n }, () => []); for (let i = 0; i < g.index.length; i += 3) { const a = g.index[i], b = g.index[i + 1], c = g.index[i + 2]; nb[a].push(b, c); nb[b].push(a, c); nb[c].push(a, b); }
    for (let pass = 0; pass < 2; pass++) { const t0 = g.tint.slice(); for (let i = 0; i < g.n; i++) { if (g.mat[i] !== 0 || !nb[i].length) continue; let c = 0; for (const j of nb[i]) c += t0[j]; const f = c / nb[i].length; if (t0[i] && f < 0.34) g.tint[i] = 0; else if (!t0[i] && f > 0.75) g.tint[i] = 1; } }
    g.skinRef = sk.map((x) => Math.round(x)); }
  // ---------- the head: skin against hair, brows, eyes, lips, a beard, a cap or a scarf ----------
  // Skin vertices get a softer light in the game. The reference colour is the front of the face (nose, cheeks, forehead).
  g.hair = new Uint8Array(g.n); let nFace = 0, nHair = 0;
  { const TS = 512; const px = execFileSync('ffmpeg', ['-v', 'error', '-i', path.join(SRC, 'tex', `${av.name}__head_color.tga`), '-vf', `scale=${TS}:${TS}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 26 });
    const at = (i) => { const u = (g.uv[i * 2] - 0.5) * 4, y = (1 - g.uv[i * 2 + 1]) * 2; const cx = Math.min(TS - 2, Math.max(1, Math.round(u * TS))), cy = Math.min(TS - 2, Math.max(1, Math.round(y * TS))); let r = 0, gg = 0, b = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const o = ((cy + dy) * TS + cx + dx) * 3; r += px[o]; gg += px[o + 1]; b += px[o + 2]; } return [r / 9, gg / 9, b / 9]; };
    let zMax = -1e9, yMax = -1e9; for (let i = 0; i < g.n; i++) if (g.mat[i] === 1) { zMax = Math.max(zMax, g.pos[i * 3 + 2]); yMax = Math.max(yMax, g.pos[i * 3 + 1]); }
    const ref = []; for (let i = 0; i < g.n; i++) if (g.mat[i] === 1 && g.pos[i * 3 + 2] > zMax - 0.045 && g.pos[i * 3 + 1] > yMax - 0.21 && g.pos[i * 3 + 1] < yMax - 0.05) ref.push(at(i));
    const med = (k) => { const l = ref.map((c) => c[k]).sort((a, b) => a - b); return l[l.length >> 1] || 128; }; let sk = [med(0), med(1), med(2)], ss = sk[0] + sk[1] + sk[2];
    // a scarf or a cap can be what sticks out furthest: if that colour is nothing like the hands, go by the hands
    { const h = g.skinRef, hs = h[0] + h[1] + h[2]; if (ref.length < 20 || Math.abs(sk[0] / ss - h[0] / hs) > 0.05 || Math.abs(sk[1] / ss - h[1] / hs) > 0.04) { sk = h.slice(); ss = hs; } }
    for (let i = 0; i < g.n; i++) { if (g.mat[i] !== 1) continue; const c = at(i), cs = c[0] + c[1] + c[2] + 1e-3; const dr = c[0] / cs - sk[0] / ss, dg = c[1] / cs - sk[1] / ss, lum = cs / ss; const skin = Math.abs(dr) < 0.05 && Math.abs(dg) < 0.035 && lum > 0.55 && lum < 1.8; if (skin) nFace++; else { g.hair[i] = 1; nHair++; } }
    const nb = Array.from({ length: g.n }, () => []); for (let i = 0; i < g.index.length; i += 3) { const a = g.index[i], b = g.index[i + 1], c = g.index[i + 2]; nb[a].push(b, c); nb[b].push(a, c); nb[c].push(a, b); }
    for (let pass = 0; pass < 2; pass++) { const t0 = g.hair.slice(); for (let i = 0; i < g.n; i++) { if (g.mat[i] !== 1 || !nb[i].length) continue; let c = 0; for (const j of nb[i]) c += t0[j]; const f = c / nb[i].length; if (t0[i] && f < 0.34) g.hair[i] = 0; else if (!t0[i] && f > 0.75) g.hair[i] = 1; } }
    g.faceRef = sk.map((x) => Math.round(x)); }
  const idx0 = g.index; // every triangle, as indices into the welded vertices
  const solid = []; for (let i = 0; i < idx0.length; i += 3) if (!g.op[idx0[i]]) solid.push(idx0[i], idx0[i + 1], idx0[i + 2]);
  const l1 = simplify(g, idx0, 0.34, 0.02), l2 = simplify(g, new Uint32Array(solid), 0.115 * (idx0.length / solid.length), 0.06);
  const lods = [idx0, l1.index, l2.index].map((x) => Uint16Array.from(x));
  let y1 = -1e9, y0 = 1e9; for (let i = 0; i < g.n; i++) { y1 = Math.max(y1, g.pos[i * 3 + 1]); y0 = Math.min(y0, g.pos[i * 3 + 1]); }

  // ---------- bake the clips onto this skeleton ----------
  const node = new Map(); root.traverse((o) => { if (o.isBone) node.set(o.name, o); }); // the root bone Bip01 carries no skin, so it is not in skeleton.bones
  const bip = node.get('Bip01'); const restPos = bip.position.clone();
  const legAv = node.get('Bip01_L_Calf').position.x + node.get('Bip01_L_Foot').position.x;
  const faceNames = new Set([...toHead].map((i) => bones[i].name)); bones[head].traverse((o) => { if (o !== bones[head]) faceNames.add(o.name); });
  const animated = [...node.values()].filter((b) => !faceNames.has(b.name)); const rest = animated.map((b) => b.quaternion.clone());
  const feet = []; for (let i = 0; i < g.n; i++) if (g.pos[i * 3 + 1] < 0.3) feet.push(i);
  const rows = []; const clipsOut = []; const q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), T = new THREE.Matrix4();
  // people in traffic: seated clips, fitted to the vehicles at the size riders are drawn (see seated.mjs)
  const rs = SEAT_HEIGHT[av.sex] / y1, seater = createSeater(THREE, node, rs); let seatNote = null; const seatLog = [];
  const skinned = (row, i) => { let x = 0, y = 0, z = 0; for (let kk = 0; kk < 4; kk++) { const wt = g.sw[i * 4 + kk]; if (!wt) continue; const o = g.si[i * 4 + kk] * 12, px = g.pos[i * 3], py = g.pos[i * 3 + 1], pz = g.pos[i * 3 + 2]; x += wt * (row[o] * px + row[o + 1] * py + row[o + 2] * pz + row[o + 3]); y += wt * (row[o + 4] * px + row[o + 5] * py + row[o + 6] * pz + row[o + 7]); z += wt * (row[o + 8] * px + row[o + 9] * py + row[o + 10] * pz + row[o + 11]); } return [x, y, z]; };
  const rowNow = () => { root.updateMatrixWorld(true); const row = new Float32Array(nb * 12); order.forEach((b, j) => { T.copy(A).multiply(bones[b].matrixWorld).multiply(skel.boneInverses[b]).multiply(Ainv); const e = T.elements; row.set([e[0], e[4], e[8], e[12], e[1], e[5], e[9], e[13], e[2], e[6], e[10], e[14]], j * 12); }); return row; };
  const specs = [...CLIPS[av.sex], ...SEATS.map((s) => ({ id: s.id, kind: 'seat', file: SEAT_BASE[av.sex], fps: SEAT_BASE.fps, t0: SEAT_BASE.t0, len: SEAT_BASE.len, fade: SEAT_BASE.fade, seat: s }))];
  for (const spec of specs) {
    const c = loadClip(spec.file); const k = legAv / c.leg; const t0 = spec.t0 || 0, len = spec.len || c.dur, fps = spec.fps; const frames = Math.round(len * fps); const fade = spec.len ? Math.round((spec.fade || 0.6) * fps) : 0;
    const speed = Math.hypot(c.travel[0], c.travel[1]) / c.dur * CM * k;
    const pose = (t, w, into) => { // set (w = 1) or blend towards (w < 1) the pose at clip time t
      animated.forEach((b, bi) => { const tr = c.q.get(b.name); if (!tr) { if (w >= 1) b.quaternion.copy(rest[bi]); return; } q.fromArray(tr.it.evaluate(t)); if (w >= 1) b.quaternion.copy(q); else b.quaternion.slerp(q, w); });
      const p = c.rootPos.it.evaluate(t); const f = t / c.dur; const x = (p[0] - c.travel[0] * f) * k, y = p[1] * k, z = (p[2] - c.travel[1] * f) * k; if (w >= 1) bip.position.set(x, y, z); else bip.position.lerp(v.set(x, y, z), w);
    };
    const start = rows.length; let low = 1e9; const lows = []; const keep = {}; let seatMiss = null, seatTop = 0;
    if (spec.seat && !seatNote) { // once, in the sitting pose: which way the joints bend, how far the hip joints are above the chair, how thick the thighs are
      pose(t0, 1); root.updateMatrixWorld(true); seatNote = seater.calibrate(); const row = rowNow(); const P3 = (n) => node.get(n).getWorldPosition(new THREE.Vector3()).applyMatrix4(A);
      const hl = P3('Bip01_L_Thigh'), hr = P3('Bip01_R_Thigh'), kl = P3('Bip01_L_Calf'), hx = (hl.x + hr.x) / 2, hy = (hl.y + hr.y) / 2, hz = (hl.z + hr.z) / 2; const tx = kl.clone().sub(hl), tl = tx.length(); tx.normalize(); const up = new THREE.Vector3(0, 1, 0).addScaledVector(tx, -tx.y).normalize();
      const slotOf = (n) => slot.get(byName.get(n)), core = new Set(['Bip01_Pelvis', 'Bip01_Spine', 'Bip01_L_Thigh', 'Bip01_R_Thigh'].map(slotOf)), lt = slotOf('Bip01_L_Thigh'); let minY = 1e9, top = 0;
      for (let i = 0; i < g.n; i++) { if (g.mat[i] !== 0 || g.op[i]) continue; let wc = 0, wl = 0; for (let kk = 0; kk < 4; kk++) { if (core.has(g.si[i * 4 + kk])) wc += g.sw[i * 4 + kk]; if (g.si[i * 4 + kk] === lt) wl += g.sw[i * 4 + kk]; } if (wc < 0.6) continue; const p = skinned(row, i);
        if (Math.abs(p[0] - hx) < 0.15 && p[2] < hz + 0.03 && p[2] > hz - 0.17 && p[1] < minY) minY = p[1];
        if (wl > 0.8) { const dx = p[0] - hl.x, dy = p[1] - hl.y, dz = p[2] - hl.z, al = (dx * tx.x + dy * tx.y + dz * tx.z) / tl; if (al > 0.5 && al < 0.7) top = Math.max(top, dx * up.x + dy * up.y + dz * up.z); } }
      seater.hipH = Math.min(12.5, Math.max(10, (hy - minY) / CM - 1.2)); seater.thighTop = Math.min(9.5, Math.max(7.5, top / CM)); /* kept to what a body can be: a kurta or a long cardigan hangs lower than the person sits */ seatNote += ` hipH ${seater.hipH.toFixed(1)} thighTop ${seater.thighTop.toFixed(1)} scale ${rs.toFixed(3)}`;
    }
    for (let f = 0; f < frames; f++) {
      const t = t0 + f / fps; pose(t, 1);
      if (fade && f >= frames - fade) { const w = (f - (frames - fade) + 1) / (fade + 1); pose(t - len, w * w * (3 - 2 * w)); } // ease the end into the start so the window loops
      let seatO = null; if (spec.seat) { root.updateMatrixWorld(true); const r = seater.pose(spec.seat, keep); seatO = r.O.applyMatrix4(A); if (!f) seatMiss = r.miss; }
      const row = rowNow();
      if (seatO) { for (let j = 0; j < nb; j++) { row[j * 12 + 3] -= seatO.x; row[j * 12 + 7] -= seatO.y; row[j * 12 + 11] -= seatO.z; } if (!f) { for (let i = 0; i < g.n; i++) if (g.mat[i] === 1) seatTop = Math.max(seatTop, skinned(row, i)[1]); } rows.push(row); continue; }
      // lowest point of the feet in this frame
      let fl = 1e9; for (const i of feet) { let y = 0; for (let kk = 0; kk < 4; kk++) { const wt = g.sw[i * 4 + kk]; if (!wt) continue; const o = g.si[i * 4 + kk] * 12 + 4; y += wt * (row[o] * g.pos[i * 3] + row[o + 1] * g.pos[i * 3 + 1] + row[o + 2] * g.pos[i * 3 + 2] + row[o + 3]); } if (y < fl) fl = y; }
      lows.push(fl); if (fl < low) low = fl; rows.push(row);
    }
    if (spec.seat) { const ms = Object.entries(seatMiss).filter(([, v]) => v > 0.004).map(([k, v]) => k + ' short ' + (v * 100).toFixed(1) + ' cm').join(', ');
      { const sz = spec.seat.size || 1, c = { id: spec.id, kind: 'seat', row: start, frames, fps, speed: 0, lean: +keep.lean.toFixed(1), top: +(seatTop * rs * sz).toFixed(3) }; if (Math.abs(sz - 1) > 1e-4) c.size = +sz.toFixed(4); clipsOut.push(c); } seatLog.push(`${spec.id} lean ${keep.lean.toFixed(1)}${keep.more ? ' (+' + keep.more + ')' : ''}${keep.slide ? ' fwd ' + (keep.slide * 100).toFixed(0) + ' cm' : ''}${keep.fzL ? ' feet back ' + (keep.fzL * 100).toFixed(0) + ' cm' : ''} top ${(seatTop * rs).toFixed(3)}${ms ? ' ' + ms : ''}`); continue; }
    // stand the clip on the ground: its lowest foot point over the whole loop sits at y = 0
    for (let f = 0; f < frames; f++) { const row = rows[start + f]; for (let j = 0; j < nb; j++) row[j * 12 + 7] -= low; }
    // how fast the planted foot travels backwards, as a cross-check on the root speed (toe bone, frames where it is lowest)
    let slide = null; if (spec.kind === 'walk') { const toe = slot.get(byName.get('Bip01_L_Toe0')); const bp = bones[byName.get('Bip01_L_Toe0')].getWorldPosition(new THREE.Vector3()).applyMatrix4(A); /* any pose: only used as a rest point below */ const rp = skel.boneInverses[byName.get('Bip01_L_Toe0')].clone().invert(); const r0 = new THREE.Vector3().setFromMatrixPosition(rp).applyMatrix4(A);
      const zs = [], ys = []; for (let f = 0; f < frames; f++) { const row = rows[start + f], o = toe * 12; ys.push(row[o + 4] * r0.x + row[o + 5] * r0.y + row[o + 6] * r0.z + row[o + 7]); zs.push(row[o + 8] * r0.x + row[o + 9] * r0.y + row[o + 10] * r0.z + row[o + 11]); }
      const ymin = Math.min(...ys); let sum = 0, cnt = 0; for (let f = 0; f < frames; f++) { const g2 = (f + 1) % frames; if (ys[f] < ymin + 0.012 && ys[g2] < ymin + 0.012) { sum += (zs[f] - zs[g2]) * fps; cnt++; } } slide = cnt ? sum / cnt : null; }
    clipsOut.push({ id: spec.id, kind: spec.kind, row: start, frames, fps, speed: +speed.toFixed(4), lift: +(-low).toFixed(4), stance: slide === null ? undefined : +slide.toFixed(3), floorRange: +(Math.max(...lows) - low).toFixed(3) });
  }
  // back to the bind pose
  animated.forEach((b, bi) => b.quaternion.copy(rest[bi])); bip.position.copy(restPos);

  // ---------- a phone in the hand for the texting clip ----------
  // A thin box that rides on the hand bone. The shader folds it away in every other clip.
  const pc = clipsOut.find((c) => c.id === 'phone'); let propRow = -1;
  if (pc) {
    const row = rows[pc.row]; const R = (name) => { const j = slot.get(byName.get(name)) * 12; return new THREE.Matrix4().set(row[j], row[j + 1], row[j + 2], row[j + 3], row[j + 4], row[j + 5], row[j + 6], row[j + 7], row[j + 8], row[j + 9], row[j + 10], row[j + 11], 0, 0, 0, 1); };
    const at = (name) => new THREE.Vector3().setFromMatrixPosition(skel.boneInverses[byName.get(name)].clone().invert()).applyMatrix4(A).applyMatrix4(R(name)); // where a joint is in the first frame of the clip
    const sd = at('Bip01_R_Hand').y > at('Bip01_L_Hand').y ? 'R' : 'L', hb = `Bip01_${sd}_Hand`, F = (k) => at(`Bip01_${sd}_Finger${k}`);
    const W = at(hb), K1 = F(1), K2 = F(2), K4 = F(4); const a = K2.clone().sub(W).normalize(); const nn = new THREE.Vector3().crossVectors(a, K1.clone().sub(K4)).normalize(); if (nn.dot(F(22).sub(K2)) < 0) nn.negate(); const b = new THREE.Vector3().crossVectors(nn, a).normalize();
    // the phone lies across the curled fingers, pushed towards the thumb so the fingertips wrap its far edge
    let h = 0; for (const k of [11, 21, 31]) h = Math.max(h, F(k).sub(W).dot(nn)); // how far the curled fingers stand off the palm
    const C = W.clone().addScaledVector(a, PHONE.along).addScaledVector(nn, h + PHONE.lift).addScaledVector(b, Math.sign(F(0).sub(W).dot(b)) * PHONE.side); const inv = R(hb).invert(); const hs = slot.get(byName.get(hb));
    const ax = [b, nn, a], half = [PHONE.w / 2, PHONE.t / 2, PHONE.l / 2]; const add = { pos: [], nrm: [], uv: [], idx: [] }; const base = g.n;
    for (let f = 0; f < 6; f++) { const d = f >> 1, sg = f & 1 ? 1 : -1, u = (d + 1) % 3, w = (d + 2) % 3; const nrm = ax[d].clone().multiplyScalar(sg).transformDirection(inv); const screen = d === 1 && sg === 1;
      for (let c = 0; c < 4; c++) { const cu = c === 1 || c === 2 ? 1 : -1, cw = c >= 2 ? 1 : -1; const p = C.clone().addScaledVector(ax[d], sg * half[d]).addScaledVector(ax[u], cu * half[u]).addScaledVector(ax[w], cw * half[w]).applyMatrix4(inv); add.pos.push(p.x, p.y, p.z); add.nrm.push(nrm.x, nrm.y, nrm.z);
        // screen face: u runs across the phone (axis b), w along it (axis a); for d === 1, ax[u] = a and ax[w] = b
        const px = screen ? 1608 + (cw * 0.5 + 0.5) * 112 : 1920, py = screen ? 72 + (0.5 - cu * 0.5) * 240 : 192; add.uv.push(px / 2048, 1 - py / 1024); }
      const o = base + f * 4; if (sg > 0) add.idx.push(o, o + 1, o + 2, o, o + 2, o + 3); else add.idx.push(o, o + 2, o + 1, o, o + 3, o + 2); }
    const cat = (T, x, y) => { const r = new T(x.length + y.length); r.set(x); r.set(y, x.length); return r; }; const m = 24;
    g.pos = cat(Float32Array, g.pos, add.pos); g.nrm = cat(Float32Array, g.nrm, add.nrm); g.uv = cat(Float32Array, g.uv, add.uv); g.op = cat(Uint8Array, g.op, new Uint8Array(m).fill(2)); g.tint = cat(Uint8Array, g.tint, new Uint8Array(m)); g.hair = cat(Uint8Array, g.hair, new Uint8Array(m));
    const si = new Uint8Array(m * 4), sw = new Float32Array(m * 4); for (let i = 0; i < m; i++) { si.fill(hs, i * 4, i * 4 + 4); sw[i * 4] = 1; } g.si = cat(Uint8Array, g.si, si); g.sw = cat(Float32Array, g.sw, sw); g.n += m;
    lods[0] = cat(Uint16Array, lods[0], add.idx); lods[1] = cat(Uint16Array, lods[1], add.idx); propRow = pc.row;
  }

  // ---------- a helmet on the head bone: drawn only on riders that are given one ----------
  let helmet = null;
  { const eL = node.get('Bip01_LEye'), eR = node.get('Bip01_REye');
    if (eL && eR) { const a = eL.getWorldPosition(new THREE.Vector3()).applyMatrix4(A), b = eR.getWorldPosition(new THREE.Vector3()).applyMatrix4(A); const kH = (1 + a.distanceTo(b) / 0.064) / 2;
      const H = buildHelmet([(a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2], kH, CM); const hs = slot.get(head); const cat = (T, x, y) => { const r = new T(x.length + y.length); r.set(x); r.set(y, x.length); return r; };
      const put = (m) => { const base = g.n, n = m.pos.length / 3; const uv = []; for (let i = 0; i < n; i++) uv.push((m.dark[i] ? 1920 : 1888) / 2048, 1 - (m.dark[i] ? 192 : 416) / 1024);
        g.pos = cat(Float32Array, g.pos, m.pos); g.nrm = cat(Float32Array, g.nrm, m.nrm); g.uv = cat(Float32Array, g.uv, uv); g.op = cat(Uint8Array, g.op, new Uint8Array(n).fill(3)); g.tint = cat(Uint8Array, g.tint, new Uint8Array(n)); g.hair = cat(Uint8Array, g.hair, new Uint8Array(n));
        const si = new Uint8Array(n * 4).fill(hs), sw = new Float32Array(n * 4); for (let i = 0; i < n; i++) sw[i * 4] = 1; g.si = cat(Uint8Array, g.si, si); g.sw = cat(Float32Array, g.sw, sw); g.n += n; return m.idx.map((i) => i + base); };
      const full = put(H.full), far = put(H.far); lods[0] = cat(Uint16Array, lods[0], full); lods[1] = cat(Uint16Array, lods[1], full); lods[2] = cat(Uint16Array, lods[2], far);
      helmet = { c: H.c.map((x) => +x.toFixed(4)), r: H.r.map((x) => +x.toFixed(4)), rim: H.rim, tris: [full.length / 3, far.length / 3] }; } }

  // ---------- riding gear (suit.mjs): a full-face helmet, armour, cuffs and boots, each rigid on one bone, drawn only on a rider in the suit ----------
  let suit = null;
  if (av.suit) { const eL = node.get('Bip01_LEye'), eR = node.get('Bip01_REye'), W3 = (o) => o.getWorldPosition(new THREE.Vector3()).applyMatrix4(A); const a = W3(eL), b = W3(eR), kH = (1 + a.distanceTo(b) / 0.064) / 2;
    const dom = (i) => bones[order[g.si[i * 4]]].name; // the bone a vertex mostly follows
    const trisOf = (re) => { const out = []; for (let t = 0; t < idx0.length; t += 3) { const i = idx0[t], j = idx0[t + 1], k2 = idx0[t + 2]; if (g.mat[i] !== 0 || g.op[i] || !re.test(dom(i)) || !re.test(dom(j)) || !re.test(dom(k2))) continue; for (const q of [i, j, k2]) out.push(g.pos[q * 3], g.pos[q * 3 + 1], g.pos[q * 3 + 2]); } return out; };
    const S = buildSuit({ J: (n) => W3(node.get(n)).toArray(), trisOf, eye: [(a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2], k: kH });
    const cat = (T, x, y) => { const r = new T(x.length + y.length); r.set(x); r.set(y, x.length); return r; }; let nt = 0, ntFar = 0;
    for (const m of S.parts) { // only the vertices a part's triangles use
      const use = new Map(), pos = [], nrm = []; const ix = m.idx.map((i) => { let j = use.get(i); if (j === undefined) { j = pos.length / 3; use.set(i, j); pos.push(m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]); nrm.push(m.nrm[i * 3], m.nrm[i * 3 + 1], m.nrm[i * 3 + 2]); } return j; });
      const base = g.n, n = pos.length / 3, bs = slot.get(byName.get(m.bone)); if (bs === undefined) throw new Error('no bone ' + m.bone); const uv = []; for (let i = 0; i < n; i++) uv.push(1888 / 2048, 1 - 416 / 1024);
      g.pos = cat(Float32Array, g.pos, pos); g.nrm = cat(Float32Array, g.nrm, nrm); g.uv = cat(Float32Array, g.uv, uv); g.op = cat(Uint8Array, g.op, new Uint8Array(n).fill(m.kind)); g.tint = cat(Uint8Array, g.tint, new Uint8Array(n)); g.hair = cat(Uint8Array, g.hair, new Uint8Array(n));
      const si = new Uint8Array(n * 4).fill(bs), sw = new Float32Array(n * 4); for (let i = 0; i < n; i++) sw[i * 4] = 1; g.si = cat(Uint8Array, g.si, si); g.sw = cat(Float32Array, g.sw, sw); g.n += n; const add = ix.map((i) => i + base);
      if (m.far) { lods[2] = cat(Uint16Array, lods[2], add); ntFar += add.length / 3; } else { lods[0] = cat(Uint16Array, lods[0], add); lods[1] = cat(Uint16Array, lods[1], add); nt += add.length / 3; } }
    if (g.n > 65535) throw new Error('too many vertices for 16-bit indices');
    suit = { joints: S.joints, helmet: S.helmet, tris: [nt, ntFar] }; console.log(`    riding gear: ${nt} triangles (${ntFar} far), ${S.log}`); }

  const texk = (part, kind) => path.join(SRC, 'tex', `${av.name}__${part}_${kind}.tga`); const hasN = ['body', 'head'].every((k) => fs.existsSync(texk(k, 'normal')) && fs.existsSync(texk(k, 'specular')));
  // ---------- write ----------
  const toHalf = THREE.DataUtils.toHalfFloat; const anim = new Uint16Array(rows.length * nb * 12); rows.forEach((r, f) => { for (let i = 0; i < r.length; i++) anim[f * nb * 12 + i] = toHalf(r[i]); });
  const nrm8 = new Int8Array(g.n * 4); for (let i = 0; i < g.n; i++) { for (let k = 0; k < 3; k++) nrm8[i * 4 + k] = Math.round(g.nrm[i * 3 + k] * 127); nrm8[i * 4 + 3] = g.op[i] === 1 ? 127 : g.op[i] === 2 ? -127 : g.op[i] === 3 ? -50 : g.op[i] >= 4 ? KIND_BYTE[g.op[i]] : g.tint[i] ? 50 : g.hair[i] ? 25 : 0; } // 4th byte: 127 hair cards and lashes (cut out), -127 the phone, -50 the helmet, -70..-110 riding gear (suit.mjs), 50 clothing (takes the tint), 25 the head where it is not skin, 0 skin
  const uv16 = new Uint16Array(g.n * 2); for (let i = 0; i < g.n * 2; i++) uv16[i] = Math.round(Math.min(1, Math.max(0, g.uv[i])) * 65535);
  const sw8 = new Uint8Array(g.n * 4); for (let i = 0; i < g.n; i++) { let s = 0; const w = [0, 0, 0, 0]; for (let k = 1; k < 4; k++) { w[k] = Math.round(g.sw[i * 4 + k] * 255); s += w[k]; } w[0] = 255 - s; sw8.set(w, i * 4); }
  const parts = [['pos', g.pos], ['nrm', nrm8], ['uv', uv16], ['si', g.si], ['sw', sw8], ['i0', lods[0]], ['i1', lods[1]], ['i2', lods[2]], ['anim', anim]];
  const meta = { name: av.name, sex: av.sex, verts: g.n, bones: nb, height: +y1.toFixed(4), tris: lods.map((l) => l.length / 3), animSize: [nb * 3, rows.length], clips: clipsOut, opacity: has2, propRow, normal: hasN, seat: { scale: +rs.toFixed(4), height: SEAT_HEIGHT[av.sex] }, helmet, sec: {} }; if (suit) meta.suit = suit;
  let off = 0; for (const [k, arr] of parts) { meta.sec[k] = [off, arr.length]; off += Math.ceil(arr.byteLength / 4) * 4; }
  const json = Buffer.from(JSON.stringify(meta)); const jl = Math.ceil(json.length / 4) * 4; const buf = Buffer.alloc(8 + jl + off); buf.write('PPL1', 0); buf.writeUInt32LE(jl, 4); json.copy(buf, 8); buf.fill(0x20, 8 + json.length, 8 + jl);
  for (const [k, arr] of parts) Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength).copy(buf, 8 + jl + meta.sec[k][0]);
  fs.writeFileSync(path.join(OUT, av.name + '.bin'), buf);

  // ---------- texture atlas ----------
  const tex = (k) => path.join(SRC, 'tex', `${av.name}__${k}_color.tga`); const jpg = path.join(OUT, av.name + '.jpg'); const hasOp = fs.existsSync(tex('opacity'));
  const inputs = ['-i', tex('body'), '-i', tex('head')]; let fc = 'color=black:s=2048x1024[bg];[0]scale=1024:1024:flags=lanczos[b];[1]scale=512:512:flags=lanczos[h];[bg][b]overlay=0:0[x1];[x1][h]overlay=1024:0';
  if (hasOp) { inputs.push('-i', tex('opacity')); fc += '[x2];[2]split[o1][o2];[o1]format=rgb24,scale=512:512:flags=lanczos[oc];[o2]alphaextract,scale=512:512:flags=bicubic[oa];[x2][oc]overlay=1024:512[x3];[x3][oa]overlay=1536:512'; }
  // the spare top-right quarter holds the phone: dark body, and a lit screen with a header bar and a few message bubbles
  fc += ',drawbox=1536:0:512:512:0x101114:fill,drawbox=1600:64:128:256:0x8f9aa6:fill,drawbox=1600:64:128:34:0x135a47:fill,drawbox=1612:112:70:26:0xb9c2ca:fill,drawbox=1646:150:70:34:0x8fbf9c:fill,drawbox=1612:196:84:26:0xb9c2ca:fill,drawbox=1640:234:76:26:0x8fbf9c:fill,drawbox=1600:288:128:32:0xa9b2bb:fill,drawbox=1760:336:256:160:0xf4f4f2:fill'; // and, lower right, the white the helmet shell takes its colour over
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...inputs, '-filter_complex', fc, '-frames:v', '1', '-pix_fmt', 'yuvj420p', '-q:v', '3', jpg]);

  // ---------- normal and roughness atlas ----------
  // The colour atlas's layout at half its size. Red and green: x and y of the tangent-space normal (z is rebuilt in the shader).
  // Blue: roughness, from Rocketbox's specular map and from what the surface is (skin, cloth, hair, the phone).
  let nStat = 'no normal maps';
  if (hasN) {
    const NW = 1024, NH = 512, HS = NH / 2; const njpg = path.join(OUT, av.name + '_n.jpg');
    const rd = (file, size, fmt) => execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `scale=${size}:${size}:flags=area`, '-f', 'rawvideo', '-pix_fmt', fmt, '-'], { maxBuffer: 1 << 26 });
    const bn = rd(texk('body', 'normal'), NH, 'rgb24'), bs = rd(texk('body', 'specular'), NH, 'gray'), hn = rd(texk('head', 'normal'), HS, 'rgb24'), hs = rd(texk('head', 'specular'), HS, 'gray');
    // what each texel is, by drawing the triangles into the atlas: 0 nothing, 1 body, 2 head, 3 hair cards, 4 the phone; and how much of it is skin
    const kind = new Uint8Array(NW * NH), skin = new Float32Array(NW * NH), sure = new Uint8Array(NW * NH); const I = lods[0];
    const isSkin = (i) => (g.op[i] === 0 && !g.tint[i] && !g.hair[i] ? 1 : 0);
    for (let pass = 0; pass < 2; pass++) for (let t = 0; t < I.length; t += 3) { const a = I[t], b = I[t + 1], c = I[t + 2]; const k = g.op[a] >= 2 ? 4 : g.op[a] === 1 ? 3 : g.mat[a] === 1 ? 2 : 1;
      const x0 = g.uv[a * 2] * NW, y0 = (1 - g.uv[a * 2 + 1]) * NH, x1 = g.uv[b * 2] * NW, y1 = (1 - g.uv[b * 2 + 1]) * NH, x2 = g.uv[c * 2] * NW, y2 = (1 - g.uv[c * 2 + 1]) * NH;
      const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0); if (Math.abs(area) < 1e-6) continue; const sa = isSkin(a), sb = isSkin(b), sc = isSkin(c);
      // the second pass grows each triangle by about a texel and fills only what the first left empty
      const e0 = pass ? 1.2 * Math.hypot(x2 - x1, y2 - y1) / Math.abs(area) : 0, e1 = pass ? 1.2 * Math.hypot(x0 - x2, y0 - y2) / Math.abs(area) : 0, e2 = pass ? 1.2 * Math.hypot(x1 - x0, y1 - y0) / Math.abs(area) : 0;
      const xa = Math.max(0, Math.floor(Math.min(x0, x1, x2) - pass * 2)), xb = Math.min(NW - 1, Math.ceil(Math.max(x0, x1, x2) + pass * 2)), ya = Math.max(0, Math.floor(Math.min(y0, y1, y2) - pass * 2)), yb = Math.min(NH - 1, Math.ceil(Math.max(y0, y1, y2) + pass * 2));
      for (let py = ya; py <= yb; py++) for (let px = xa; px <= xb; px++) { const o = py * NW + px; if (sure[o]) continue; const cx = px + 0.5, cy = py + 0.5;
        const w0 = ((x1 - cx) * (y2 - cy) - (x2 - cx) * (y1 - cy)) / area, w1 = ((x2 - cx) * (y0 - cy) - (x0 - cx) * (y2 - cy)) / area, w2 = 1 - w0 - w1; if (w0 < -e0 || w1 < -e1 || w2 < -e2) continue;
        if (pass && kind[o]) continue; kind[o] = k; skin[o] = Math.min(1, Math.max(0, w0 * sa + w1 * sb + w2 * sc)); if (!pass) sure[o] = 1; } }
    const cl = (x, a, b) => Math.min(b, Math.max(a, x)); const cloth = (s) => cl(0.97 - 3.0 * s, 0.3, 0.97), skinR = (s) => cl(0.6 - 0.8 * s, 0.42, 0.6), hairR = (s) => cl(0.66 - 1.5 * s, 0.25, 0.66);
    const out = Buffer.alloc(NW * NH * 3); const st = { cloth: [0, 0, 0], skin: [0, 0, 0], face: [0, 0, 0], hair: [0, 0, 0] }; const note = (k, s, r, w) => { st[k][0] += s * w; st[k][1] += r * w; st[k][2] += w; };
    for (let y = 0; y < NH; y++) for (let x = 0; x < NW; x++) { const o = y * NW + x, k = kind[o], sw = skin[o]; let nx = 0, ny = 0, nz = 1, r = 0.85;
      if (x < NH) { const i = y * NH + x; nx = bn[i * 3] / 127.5 - 1; ny = bn[i * 3 + 1] / 127.5 - 1; nz = bn[i * 3 + 2] / 127.5 - 1; const s = bs[i] / 255; r = cloth(s) * (1 - sw) + skinR(s) * sw; if (k === 1) { note('cloth', s, cloth(s), 1 - sw); note('skin', s, skinR(s), sw); } }
      else if (x < NH + HS && y < HS) { const i = y * HS + (x - NH); nx = hn[i * 3] / 127.5 - 1; ny = hn[i * 3 + 1] / 127.5 - 1; nz = hn[i * 3 + 2] / 127.5 - 1; const s = hs[i] / 255; const other = av.headwear ? cloth(s) : hairR(s); r = other * (1 - sw) + skinR(s) * sw; if (k === 2) { note('hair', s, other, 1 - sw); note('face', s, skinR(s), sw); } }
      else if (k === 3 || (x < NH + HS && y >= HS)) r = 0.5; else if (k === 4 || (x >= NH + HS && y < HS)) r = 0.3;
      nz = Math.max(nz, 0.05); const l = Math.hypot(nx, ny, nz) || 1; out[o * 3] = Math.round((nx / l) * 127.5 + 127.5); out[o * 3 + 1] = Math.round((ny / l) * 127.5 + 127.5); out[o * 3 + 2] = Math.round(r * 255); }
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${NW}x${NH}`, '-i', '-', '-frames:v', '1', '-pix_fmt', 'yuvj444p', '-q:v', '2', njpg], { input: out });
    nStat = Object.entries(st).map(([k, v]) => `${k} spec ${(v[0] / (v[2] || 1)).toFixed(3)} rough ${(v[1] / (v[2] || 1)).toFixed(2)}`).join(', ') + ` | face ${nFace} hair ${nHair} ref ${g.faceRef} | ${(fs.statSync(njpg).size / 1024).toFixed(0)}K`;
  }
  console.log('    ' + nStat);
  console.log(`${av.name.padEnd(20)} ${av.sex} verts ${g.n} bones ${nb} tris ${meta.tris.join('/')} (lod err ${l1.err.toFixed(4)} ${l2.err.toFixed(4)}) height ${y1.toFixed(3)} minY ${y0.toFixed(3)} bindErr ${bindErr.toExponential(1)} uvOut ${uvOut} cloth ${nCloth} skin ${nSkin} ref ${g.skinRef} leg ${legAv.toFixed(1)} bin ${(buf.length / 1024).toFixed(0)}K jpg ${(fs.statSync(jpg).size / 1024).toFixed(0)}K`);
  console.log('    seated: ' + seatNote); for (const l of seatLog) console.log('      ' + l);
  for (const c of clipsOut) if (c.kind !== 'seat') console.log(`    ${c.id.padEnd(14)} frames ${String(c.frames).padStart(3)} @${c.fps} speed ${c.speed.toFixed(3)} stance ${c.stance ?? '-'} lift ${c.lift} floorRange ${c.floorRange}`);
  return { name: av.name, sex: av.sex, look: av.look };
}

const list = []; const indexFile = path.join(OUT, 'index.json'); const prev = fs.existsSync(indexFile) ? JSON.parse(fs.readFileSync(indexFile)).avatars : [];
for (const av of AVATARS) {
  if (only.length && !only.includes(av.name)) { const p = prev.find((x) => x.name === av.name); if (p) list.push(p); continue; }
  try { list.push(convert(av)); } catch (e) { console.error(av.name, 'FAILED', e); }
}
fs.writeFileSync(indexFile, JSON.stringify({ source: 'Microsoft Rocketbox (MIT), see CREDITS.md', avatars: list }, null, 1));
