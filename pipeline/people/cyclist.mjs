// The rider of the player's cycle: Rocketbox's Sports_Male_01 (an athlete in swimming trunks) repainted as a
// cyclist in a tight yellow and black jersey and shorts, and posed on the mountain bike in src/bikegeom.js.
//
//   node pipeline/people/cyclist.mjs <source dir>
//
// <source dir> holds fbx/Sports_Male_01.fbx, tex/Sports_Male_01__{body,head}_{color,normal}.tga and
// anim/m_sit_chair_breathe_01.fbx (the same folder convert.mjs reads). Writes into public/rider/:
//   rider.json + rider.bin   the skinned mesh, its skeleton and a grid of poses (crank angle x handlebar turn)
//   body.jpg, head.jpg       colour (the kit is painted into the body texture here)
//   body_n.jpg, head_n.jpg   normal maps
// The game blends between the stored poses, so the feet follow the pedals and the hands the grips.
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
import { loadFBX, THREE } from './fbx_node.mjs';
import { SEAT_BASE, createSeater } from './seated.mjs';
import * as BG from '../../src/bikegeom.js';

const SRC = process.argv[2]; if (!SRC) { console.error('usage: node pipeline/people/cyclist.mjs <source dir>'); process.exit(1); }
const NAME = 'Sports_Male_01', OUT = path.resolve(import.meta.dirname, '../../public/rider'); fs.mkdirSync(OUT, { recursive: true });
const CM = 0.01, RS = 1, RAD = Math.PI / 180;
const PHASES = 24, STEERS = 5;      // poses stored: crank angles round the circle x bar turns from -STEER_MAX to +STEER_MAX
const SOLE = 0.016;                 // shoe sole between the foot and the pedal

const root = loadFBX(path.join(SRC, 'fbx', NAME + '.fbx')); root.updateMatrixWorld(true);
let mesh = null; root.traverse((o) => { if (o.isSkinnedMesh) mesh = o; }); const skel = mesh.skeleton, bones = skel.bones;
const A = new THREE.Matrix4().makeScale(CM, CM, CM).multiply(mesh.matrixWorld).multiply(mesh.bindMatrixInverse), Ainv = A.clone().invert(), GM = A.clone().multiply(mesh.bindMatrix);
const node = new Map(); root.traverse((o) => { if (o.isBone) node.set(o.name, o); });
const jointAt = (n) => node.get(n).getWorldPosition(new THREE.Vector3()).applyMatrix4(A);

// ---------- geometry ----------
const geo = mesh.geometry, P = geo.attributes.position, N = geo.attributes.normal, UV = geo.attributes.uv, SI = geo.attributes.skinIndex, SW = geo.attributes.skinWeight, n = P.count;
const kind = new Uint8Array(n); for (const g of geo.groups) kind.fill(/_head$/.test(mesh.material[g.materialIndex].name) ? 1 : 0, g.start, g.start + g.count);
const armBone = bones.map((b) => /UpperArm|Forearm|Hand|Finger/.test(b.name));
const v = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(GM); const map = new Map(); const index = new Uint32Array(n); const W = { pos: [], nrm: [], uv: [], si: [], sw: [], kind: [], arm: [] };
for (let i = 0; i < n; i++) {
  v.fromBufferAttribute(P, i).applyMatrix4(GM); const p = [v.x, v.y, v.z]; v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); const q = [v.x, v.y, v.z]; const uv = [UV.getX(i), UV.getY(i)];
  const key = [Math.round(p[0] * 2e4), Math.round(p[1] * 2e4), Math.round(p[2] * 2e4), Math.round(q[0] * 60), Math.round(q[1] * 60), Math.round(q[2] * 60), Math.round(uv[0] * 8192), Math.round(uv[1] * 8192), kind[i]].join(',');
  let j = map.get(key); if (j === undefined) { j = W.kind.length; map.set(key, j); W.pos.push(...p); W.nrm.push(...q); W.uv.push(...uv); W.kind.push(kind[i]);
    const l = []; for (let k = 0; k < 4; k++) { const wt = SW.getComponent(i, k); if (wt > 0) l.push([SI.getComponent(i, k), wt]); } l.sort((a, b) => b[1] - a[1]); const sum = l.reduce((s, x) => s + x[1], 0) || 1; let arm = 0;
    for (let k = 0; k < 4; k++) { W.si.push(l[k] ? l[k][0] : 0); W.sw.push(l[k] ? l[k][1] / sum : 0); if (l[k] && armBone[l[k][0]]) arm += l[k][1] / sum; } W.arm.push(arm); }
  index[i] = j;
}
const nv = W.kind.length; const body = [], head = []; for (let i = 0; i < n; i += 3) (W.kind[index[i]] ? head : body).push(index[i], index[i + 1], index[i + 2]);
console.log(`${NAME}: ${nv} vertices, ${body.length / 3} body and ${head.length / 3} head triangles, ${bones.length} skin bones`);

// ---------- the kit, painted into the body texture ----------
// Every texel of the body texture is traced back to where it lies on the body in the bind pose (arms out, legs straight),
// and the kit is decided there: so the design is laid out on the body, not on the texture's own islands.
const TS = 2048; const raw = (file, size) => execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `scale=${size}:${size}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 28 });
const jpg = (buf, size, file, q = 2) => execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${size}x${size}`, '-i', '-', '-q:v', String(q), file], { input: buf, maxBuffer: 1 << 28 });
const tex = raw(path.join(SRC, 'tex', NAME + '__body_color.tga'), TS), out = Buffer.from(tex), done = new Uint8Array(TS * TS);
const Sh = jointAt('Bip01_L_UpperArm'), El = jointAt('Bip01_L_Forearm'), armDir = El.clone().sub(Sh), armLen = armDir.length(); armDir.normalize();
const neck = jointAt('Bip01_Neck'), spine = jointAt('Bip01_Spine1'), knee = jointAt('Bip01_L_Calf').y;
const YEL = [238, 178, 30], YEL2 = [196, 138, 14], BLK = [27, 24, 23], BLK2 = [40, 37, 36], GREY = [84, 86, 88], GREY2 = [58, 60, 62], WHT = [232, 232, 226], ZIP = [176, 178, 182], POCK = [44, 42, 42];
const HEM = knee + 0.085, WAIST0 = 0.985, WAIST1 = 1.018;
const hex = (dx, dy, r) => Math.max(Math.abs(dy), Math.abs(dx) * 0.866 + Math.abs(dy) * 0.5) < r;
const meshDots = (c, px, py) => { const row = Math.floor(py / 8), x = (px + (row % 2) * 5) % 10 - 5, y = py % 8 - 4; return x * x + y * y < 5.2 ? [c[0] * 0.66, c[1] * 0.62, c[2] * 0.5] : c; };
const comb = (c, c2, a, b) => { const s = 0.024, q = b / (s * 0.866), r = Math.round(q), ox = (r % 2) * 0.5, p = a / s - ox, dx = (p - Math.round(p)) * s, dy = (q - r) * s * 0.866; return hex(dx, dy, s * 0.42) ? c : c2; }; // honeycomb: cells of c in a net of c2
function kit(p, nr, arm, px, py) {
  const ax = Math.abs(p.x), y = p.y, zf = p.z - spine.z, ang = Math.atan2(ax, zf) / RAD; // ang: 0 straight ahead, 180 behind
  if (arm > 0.5) { const t = ((ax - Sh.x) * armDir.x + (y - Sh.y) * armDir.y + (p.z - Sh.z) * armDir.z) / armLen; return t > 0.56 ? null : t > 0.53 ? YEL2 : meshDots(YEL, px, py); }
  if (y < 0.078) return BLK; // inside the shoe
  if (y < HEM) return null;
  if (y < WAIST0) { // shorts
    if (y < HEM + 0.014) return BLK2;
    if (ax < 0.04 + Math.max(0, y - 0.8) * 0.5 && y < 0.93 || (zf < -0.03 && y > 0.8 && y < 0.965 && ax < 0.17 - (0.965 - y) * 0.25)) return comb(GREY, GREY2, ax, y);
    const outer = nr.x * Math.sign(p.x); if (y < HEM + 0.15 && y > HEM + 0.03 && outer > 0.62 + (y - HEM - 0.03) * 2.2 && ((y - HEM - 0.03) / 0.02) % 1 < 0.5) return YEL;
    return BLK;
  }
  if (y < WAIST1) return WHT;
  { const r = Math.hypot(p.x, p.z - neck.z); if (r < 0.088 && y > neck.y - 0.03) return null; if (r < 0.088 && y > neck.y - 0.068) return BLK2; } // collar, then the neck
  if (ang < 14 && ax < 0.0042 && y < neck.y - 0.05) return ZIP;
  const yoke = ang < 95 ? ax > 0.058 + (neck.y - 0.04 - y) * 0.74 : y > 1.338 + Math.max(0, 0.11 - ax) * 0.25;
  if (yoke) return meshDots(YEL, px, py);
  if (ang > 72 && ang < 108 && y < 1.34) return meshDots(YEL, px, py); // side panel under the arm
  const arc = (a0) => (ang - a0) * RAD * 0.165;
  if (ang < 72) { for (const yc of [1.275, 1.19, 1.105]) if (hex(arc(52) * 1.1, y - yc, 0.027)) return YEL; }
  else { for (const yc of [1.27, 1.19]) if (hex(arc(140), y - yc, 0.026)) return YEL;
    if (ang > 120 && y < 1.165 && y > WAIST1) return y > 1.15 ? WHT : (Math.abs(ang - 152) < 0.9 ? BLK : POCK); }
  return BLK;
}
// skin shading (the muscles' soft shadows) is kept under the cloth where the original texel was skin
const skinRef = (() => { let r = 0, g = 0, b = 0, c = 0; for (let y = 1100; y < 1400; y += 7) for (let x = 800; x < 1200; x += 7) { const o = (y * TS + x) * 3; r += tex[o]; g += tex[o + 1]; b += tex[o + 2]; c++; } return [r / c, g / c, b / c]; })(), skinLum = skinRef[0] + skinRef[1] + skinRef[2];
let painted = 0;
for (let t = 0; t < body.length; t += 3) {
  const ia = body[t], ib = body[t + 1], ic = body[t + 2]; const X = (i) => W.uv[i * 2] * TS, Y = (i) => (1 - W.uv[i * 2 + 1]) * TS;
  const x0 = X(ia), y0 = Y(ia), x1 = X(ib), y1 = Y(ib), x2 = X(ic), y2 = Y(ic), den = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2); if (Math.abs(den) < 1e-9) continue;
  const ix0 = Math.max(0, Math.floor(Math.min(x0, x1, x2) - 1)), ix1 = Math.min(TS - 1, Math.ceil(Math.max(x0, x1, x2) + 1)), iy0 = Math.max(0, Math.floor(Math.min(y0, y1, y2) - 1)), iy1 = Math.min(TS - 1, Math.ceil(Math.max(y0, y1, y2) + 1));
  for (let py = iy0; py <= iy1; py++) for (let px = ix0; px <= ix1; px++) {
    const cx = px + 0.5, cy = py + 0.5, w0 = ((y1 - y2) * (cx - x2) + (x2 - x1) * (cy - y2)) / den, w1 = ((y2 - y0) * (cx - x2) + (x0 - x2) * (cy - y2)) / den, w2 = 1 - w0 - w1; if (w0 < -0.04 || w1 < -0.04 || w2 < -0.04) continue;
    const mix = (a, k) => w0 * a[ia * k.n + k.o] + w1 * a[ib * k.n + k.o] + w2 * a[ic * k.n + k.o];
    const p = { x: mix(W.pos, { n: 3, o: 0 }), y: mix(W.pos, { n: 3, o: 1 }), z: mix(W.pos, { n: 3, o: 2 }) }, nr = { x: mix(W.nrm, { n: 3, o: 0 }), y: mix(W.nrm, { n: 3, o: 1 }), z: mix(W.nrm, { n: 3, o: 2 }) }, arm = mix(W.arm, { n: 1, o: 0 });
    const o = (py * TS + px) * 3, c = kit(p, nr, arm, px, py); done[py * TS + px] = 1; if (!c) continue;
    const lum = tex[o] + tex[o + 1] + tex[o + 2], rr = tex[o] / (lum + 1), isSkin = Math.abs(rr - skinRef[0] / skinLum) < 0.06 && lum > skinLum * 0.45, sh = isSkin ? Math.min(1.12, Math.max(0.72, 0.25 + 0.75 * lum / skinLum)) : 1;
    out[o] = Math.min(255, c[0] * sh); out[o + 1] = Math.min(255, c[1] * sh); out[o + 2] = Math.min(255, c[2] * sh); painted++;
  }
}
// spread the islands' edges outwards so the kit does not bleed into skin-coloured padding at a distance
for (let pass = 0; pass < 16; pass++) { const d0 = done.slice(); for (let y = 1; y < TS - 1; y++) for (let x = 1; x < TS - 1; x++) { const i = y * TS + x; if (d0[i]) continue; for (const j of [i - 1, i + 1, i - TS, i + TS]) if (d0[j]) { out[i * 3] = out[j * 3]; out[i * 3 + 1] = out[j * 3 + 1]; out[i * 3 + 2] = out[j * 3 + 2]; done[i] = 1; break; } } }
jpg(out, TS, path.join(OUT, 'body.jpg')); jpg(raw(path.join(SRC, 'tex', NAME + '__head_color.tga'), 1024), 1024, path.join(OUT, 'head.jpg'));
jpg(raw(path.join(SRC, 'tex', NAME + '__body_normal.tga'), 1024), 1024, path.join(OUT, 'body_n.jpg'), 3); jpg(raw(path.join(SRC, 'tex', NAME + '__head_normal.tga'), 1024), 1024, path.join(OUT, 'head_n.jpg'), 3);
console.log(`kit: ${painted} texels painted`);

// ---------- skeleton ----------
const bip = node.get('Bip01'); const nodes = []; bip.traverse((o) => { if (o.isBone) nodes.push(o); }); const idOf = new Map(nodes.map((o, i) => [o, i]));
const headBone = node.get('Bip01_Head'); const face = new Set(); headBone.traverse((o) => { if (o !== headBone) face.add(o); });
const animated = nodes.filter((o) => !face.has(o)), rest = animated.map((o) => o.quaternion.clone()), restPos = bip.position.clone();
const holder = A.clone().multiply(bip.parent.matrixWorld);
const meta = { source: 'Microsoft Rocketbox Sports_Male_01 (MIT), kit painted by pipeline/people/cyclist.mjs', scale: RS, phases: PHASES, steers: STEERS, steerMax: BG.STEER_MAX, seat: BG.SEAT,
  nodes: nodes.map((o) => ({ name: o.name, parent: idOf.has(o.parent) ? idOf.get(o.parent) : -1, p: o.position.toArray().map((x) => +x.toFixed(4)), q: o.quaternion.toArray().map((x) => +x.toFixed(6)), s: o.scale.toArray().map((x) => +x.toFixed(5)) })),
  holder: holder.toArray(), skin: bones.map((b) => idOf.get(b)), animated: animated.map((o) => idOf.get(o)),
  joints: Object.fromEntries(['Bip01_Head', 'Bip01_Neck', 'Bip01_L_Foot', 'Bip01_R_Foot', 'Bip01_L_Toe0', 'Bip01_R_Toe0', 'Bip01_LEye', 'Bip01_REye', 'Bip01_L_Hand', 'Bip01_R_Hand'].map((k) => [k, jointAt(k).toArray().map((x) => +x.toFixed(4))])) };
const inverses = new Float32Array(bones.length * 16); bones.forEach((b, i) => inverses.set(skel.boneInverses[i].clone().multiply(Ainv).toArray(), i * 16));

// ---------- poses ----------
const clip = (() => { const r = loadFBX(path.join(SRC, 'anim', SEAT_BASE.m + '.fbx')), c = r.animations[0], q = new Map(); let pos = null; for (const t of c.tracks) { const [nn, prop] = t.name.split('.'); if (prop === 'quaternion') q.set(nn, t.createInterpolant()); if (t.name === 'Bip01.position') pos = t; }
  const by = (k) => c.tracks.find((t) => t.name === k); return { q, pos: pos.createInterpolant(), leg: by('Bip01_L_Calf.position').values[0] + by('Bip01_L_Foot.position').values[0] }; })();
const legAv = node.get('Bip01_L_Calf').position.x + node.get('Bip01_L_Foot').position.x, kLeg = legAv / clip.leg, qq = new THREE.Quaternion();
const base = () => { animated.forEach((b, i) => { const it = clip.q.get(b.name); if (it) b.quaternion.copy(qq.fromArray(it.evaluate(SEAT_BASE.t0))); else b.quaternion.copy(rest[i]); }); const p = clip.pos.evaluate(SEAT_BASE.t0); bip.position.set(p[0] * kLeg, p[1] * kLeg, p[2] * kLeg); root.updateMatrixWorld(true); };
const seater = createSeater(THREE, node, RS); base(); console.log('joints:', seater.calibrate()); seater.hipH = 10.5; seater.thighTop = 8.5;
// bike frame (x right, y up, front at -z) -> the rider's seat frame (x left, y up, z forwards, from the seat point)
const S = BG.SEAT, toSeat = (p) => [-(p[0] - S[0]), p[1] - S[1], -(p[2] - S[2])], dirSeat = (d) => [-d[0], d[1], -d[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]); return [a[0] / l, a[1] / l, a[2] / l]; };
const ankleH = jointAt('Bip01_L_Foot').y * RS, ball = 0.125 * RS, TILT = -16 * RAD;
const gripAxis = unit([BG.BAR_LINE[4][0] - BG.BAR_LINE[3][0], BG.BAR_LINE[4][1] - BG.BAR_LINE[3][1], BG.BAR_LINE[4][2] - BG.BAR_LINE[3][2]]); // the right grip, pointing outwards
function specAt(crank, steer) {
  const feet = {}, hands = { type: 'bar', r: BG.GRIP_R, curl: [64, 80, 52] };
  for (const [s, side] of [['L', -1], ['R', 1]]) {
    const ph = side > 0 ? crank : crank + Math.PI, pitch = 14 + 11 * Math.sin(ph - 2.3), pr = pitch * RAD; const ax = BG.pedal(side, crank), B = toSeat([ax[0], ax[1] + BG.PEDAL_TOP + SOLE, ax[2]]);
    feet[s] = { pos: [B[0], B[1] + ankleH * Math.cos(pr) + ball * Math.sin(pr) - ankleH, B[2] + ankleH * Math.sin(pr) - ball * Math.cos(pr)], in: 12, pitch, knee: [0.1, 0.25, 1] };
    const g = BG.steered([side * BG.GRIP[0], BG.GRIP[1], BG.GRIP[2]], steer), left = side > 0 ? [-gripAxis[0], -gripAxis[1], -gripAxis[2]] : [-gripAxis[0], gripAxis[1], gripAxis[2]];
    const f0 = unit([side * gripAxis[2] * Math.cos(TILT), Math.sin(TILT), -gripAxis[0] * Math.cos(TILT)]); const f1 = unit(dirSeat(BG.steeredDir(f0, steer))), l1 = unit(dirSeat(BG.steeredDir(left, steer)));
    hands[s] = { pos: toSeat(g), f1, p1: unit(cross(l1, f1)) };
  }
  return { hip: [-0.045, 0], slide: 0, lean: 37, curl: 17, head: 0.8, twist: steer / RAD * 0.75, feet, hands, elbow: [1, -0.5, -0.12] };
}
const NP = PHASES * STEERS, na = animated.length, poses = new Float32Array(NP * (na * 4 + 6)); const keep = {}; let worst = {}, o = 0;
{ base(); seater.pose(specAt(0, 0), keep); console.log(`trunk lean ${keep.lean.toFixed(1)} deg${keep.more ? ' (+' + keep.more + ' to reach the bars)' : ''}`); }
for (let si = 0; si < STEERS; si++) for (let pi = 0; pi < PHASES; pi++) {
  const steer = -BG.STEER_MAX + (2 * BG.STEER_MAX * si) / (STEERS - 1), crank = (pi / PHASES) * Math.PI * 2; base(); const r = seater.pose(specAt(crank, steer), keep); root.updateMatrixWorld(true);
  for (const [k, m] of Object.entries(r.miss)) if (m > (worst[k] || 0)) worst[k] = m;
  for (const b of animated) { poses[o++] = b.quaternion.x; poses[o++] = b.quaternion.y; poses[o++] = b.quaternion.z; poses[o++] = b.quaternion.w; }
  poses[o++] = bip.position.x; poses[o++] = bip.position.y; poses[o++] = bip.position.z; const O = r.O.clone().applyMatrix4(A); poses[o++] = O.x; poses[o++] = O.y; poses[o++] = O.z;
  if (si === 2 && pi === 0) { const e = jointAt('Bip01_LEye').add(jointAt('Bip01_REye')).multiplyScalar(0.5).sub(O); meta.eye = [-e.x * RS + S[0], e.y * RS + S[1], -e.z * RS + S[2]].map((x) => +x.toFixed(4)); }
}
console.log('short of reach (cm):', Object.entries(worst).map(([k, m]) => `${k} ${(m * 100).toFixed(1)}`).join(', '), ' eye in the bike frame:', meta.eye.join(', '));
animated.forEach((b, i) => b.quaternion.copy(rest[i])); bip.position.copy(restPos); root.updateMatrixWorld(true);

// ---------- write ----------
const parts = { position: new Float32Array(W.pos), normal: new Float32Array(W.nrm), uv: new Float32Array(W.uv), skinIndex: new Uint8Array(W.si), skinWeight: new Float32Array(W.sw), index: new Uint32Array([...body, ...head]), inverses, poses };
let off = 0; const chunks = []; meta.buffers = {}; for (const [k, a] of Object.entries(parts)) { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength); meta.buffers[k] = [off, a.length, a.constructor.name]; chunks.push(b); off += b.length; const pad = (4 - (off % 4)) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); off += pad; } }
meta.vertices = nv; meta.groups = [[0, body.length], [body.length, head.length]];
fs.writeFileSync(path.join(OUT, 'rider.bin'), Buffer.concat(chunks)); fs.writeFileSync(path.join(OUT, 'rider.json'), JSON.stringify(meta));
console.log(`wrote public/rider: rider.bin ${(off / 1024).toFixed(0)} KB, ${NP} poses of ${na} bones`);
