import { THREE } from './core.js';

// The rider on the player's cycle: a skinned body (public/rider, made by pipeline/people/cyclist.mjs) whose stored
// poses are blended by crank angle and handlebar turn, so the feet stay on the pedals and the hands on the grips.
// The helmet, its visor and the shoes are built here and ride on the head and foot bones.
const V = (x, y, z) => new THREE.Vector3(x, y, z);

function makeHelmet(J) {
  // bind-pose metres: the skull's middle is a little above and behind the eyes
  const eye = V(0, (J.Bip01_LEye[1] + J.Bip01_REye[1]) / 2, (J.Bip01_LEye[2] + J.Bip01_REye[2]) / 2), c = V(0, eye.y + 0.035, eye.z - 0.092), r = V(0.097, 0.105, 0.128);
  const g = new THREE.Group(); const gloss = (color) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.12 });
  const black = gloss(0x0d1118), yellow = gloss(0xf2b21c), navy = gloss(0x101a3a), strap = new THREE.MeshStandardMaterial({ color: 0x111113, roughness: 0.85, side: THREE.DoubleSide });
  // a point on the shell: lat towards the ears, lon from the nape (-90) over the crown (0) to the brow (+90), in degrees
  const at = (lat, lon, k = 1) => { const a = lat * Math.PI / 180, b = lon * Math.PI / 180; return V(c.x + r.x * k * Math.sin(a), c.y + r.y * k * Math.cos(a) * Math.cos(b), c.z + r.z * k * Math.cos(a) * Math.sin(b)); };
  const run = (pts, rad, mat, flat = 1) => { const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 4, rad, 8), mat); m.castShadow = true; g.add(m); return m; };
  // the lining seen through the vents
  { const inner = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.6), new THREE.MeshStandardMaterial({ color: 0x23180f, roughness: 0.95 })); inner.scale.set(r.x * 0.93, r.y * 0.95, r.z * 0.94); inner.position.copy(c); inner.castShadow = true; g.add(inner); }
  // ribs from brow to nape with open vents between them; the outer ones and the tail are yellow
  const lats = [-64, -43, -21.5, 0, 21.5, 43, 64];
  lats.forEach((lat, i) => { const out = Math.abs(lat) > 50, mid = Math.abs(lat) > 30; const lon0 = out ? -62 : -84, lon1 = out ? 62 : 80; const front = [], back = [];
    for (let l = 8; l <= lon1; l += 12) front.push(at(lat, l)); front.push(at(lat * 0.96, lon1, 0.99)); for (let l = lon0; l <= 8; l += 12) back.push(at(lat, l)); back.unshift(at(lat * 0.94, lon0 - 4, 0.97));
    const w = out ? 0.0125 : 0.0135; const f = run(front, w, out ? yellow : black), b = run(back, w, mid ? yellow : (i === 3 ? black : yellow)); for (const m of [f, b]) { m.geometry.translate(-c.x, -c.y, -c.z); m.position.copy(c); m.scale.set(1.0, 0.9, 1.0); } });
  // bands that tie the ribs: over the brow, across the crown and round the back, and the rim round the head
  const band = (lon, k, mat, rad, span = 66) => { const pts = []; for (let a = -span; a <= span; a += 11) pts.push(at(a, lon, k)); return run(pts, rad, mat); };
  band(80, 1.0, navy, 0.0125, 70); band(22, 0.995, black, 0.011, 64); band(-42, 0.995, yellow, 0.012, 64); band(-82, 0.99, yellow, 0.0125, 58);
  { const pts = []; for (let i = 0; i <= 28; i++) { const a = (i / 28) * Math.PI * 2, front = Math.cos(a); pts.push(V(c.x + Math.sin(a) * r.x * 1.0, c.y + (front > 0 ? 0.004 + front * 0.014 : front * 0.026) - 0.004, c.z + Math.cos(a) * r.z * 1.0)); } const rim = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 84, 0.0105, 8), black); rim.castShadow = true; g.add(rim); }
  // visor: a clear tinted shield from the brow to the tip of the nose
  { const N = 20, M = 6, pos = [], idx = []; for (let j = 0; j <= M; j++) for (let i = 0; i <= N; i++) { const u = i / N * 2 - 1, a = u * 1.18, drop = (0.062 - 0.024 * u * u) * (j / M), rad = 1.0 + 0.012 * (j / M); pos.push(c.x + Math.sin(a) * r.x * 1.01 * rad, c.y + 0.012 - drop, c.z + Math.cos(a) * r.z * 1.01 * rad + 0.004 * (j / M)); }
    for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + 1, d = a + N + 1, e = d + 1; idx.push(a, d, b, b, d, e); }
    const vg = new THREE.BufferGeometry(); vg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); vg.setIndex(idx); vg.computeVertexNormals();
    const visor = new THREE.Mesh(vg, new THREE.MeshPhysicalMaterial({ color: 0x8fa3bd, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.6 })); visor.renderOrder = 3; g.add(visor); }
  // straps: from in front of and behind each ear to a buckle under the chin
  for (const s of [-1, 1]) { const ear = V(s * 0.081, eye.y - 0.075, eye.z - 0.075), chin = V(0, eye.y - 0.128, eye.z - 0.03);
    run([V(s * 0.094, c.y - 0.004, c.z + 0.05), V(s * 0.088, eye.y - 0.03, eye.z - 0.06), ear], 0.0032, strap).scale.set(1, 1, 1); run([V(s * 0.094, c.y - 0.022, c.z - 0.055), V(s * 0.088, eye.y - 0.045, eye.z - 0.1), ear], 0.0032, strap);
    run([ear, V(s * 0.066, eye.y - 0.108, eye.z - 0.06), V(s * 0.036, eye.y - 0.126, eye.z - 0.04), chin], 0.0032, strap); }
  return g;
}

function makeShoe(J, side) {
  // side: 'L' or 'R'. Built along the foot from heel to toe, in bind-pose metres.
  const ank = V(...J['Bip01_' + side + '_Foot']), toe = V(...J['Bip01_' + side + '_Toe0']); const dir = V(toe.x - ank.x, 0, toe.z - ank.z).normalize(), across = V(dir.z, 0, -dir.x), heel = V(ank.x, 0, ank.z).addScaledVector(dir, -0.075);
  const Lg = 0.292, N = 22, M = 14, pos = [], col = [], idx = []; const Y = new THREE.Color(0xf0b020), K = new THREE.Color(0x121214), W = new THREE.Color(0xe9e9e4), cc = new THREE.Color();
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let i = 0; i <= N; i++) { const s = i / N, end = Math.sin(Math.min(1, Math.min(s / 0.07, (1 - s) / 0.1)) * Math.PI / 2); // rounded heel and toe
    const w = (0.031 + 0.019 * sm(0.15, 0.66, s) - 0.012 * sm(0.74, 1, s)) * (0.25 + 0.75 * end), h = (0.07 + 0.016 * sm(0, 0.22, s) - 0.034 * sm(0.3, 0.62, s) - 0.016 * sm(0.62, 1, s)) * (0.35 + 0.65 * end), z = s * Lg;
    for (let j = 0; j <= M; j++) { const a = (j / M) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a); // round the foot: up over the top, flat along the sole
      const x = ca * w * (sa < 0 ? 0.92 : 1), y = sa > 0 ? 0.016 + sa * (h - 0.016) : 0.016 + sa * 0.016; const p = heel.clone().addScaledVector(dir, z).addScaledVector(across, x); pos.push(p.x, y, p.z);
      if (sa < -0.35) cc.copy(K); else if (y < 0.02) cc.copy(W); else if (s < 0.2 || s > 0.86) cc.copy(K); else if ((s > 0.42 && s < 0.5 || s > 0.58 && s < 0.66) && sa > 0.25) cc.copy(K); else if (s > 0.3 && s < 0.4 && sa > 0.75) cc.copy(W); else cc.copy(Y); col.push(cc.r, cc.g, cc.b); } }
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const a = i * (M + 1) + j, b = a + 1, d = a + M + 1, e = d + 1; idx.push(a, b, d, b, e, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide })); m.castShadow = true; return m;
}

export async function loadRider(base = '/rider/') {
  const [meta, buf] = await Promise.all([fetch(base + 'rider.json').then((r) => { if (!r.ok) throw new Error('rider.json ' + r.status); return r.json(); }), fetch(base + 'rider.bin').then((r) => r.arrayBuffer())]);
  const arr = (k) => { const [off, n, type] = meta.buffers[k]; return new globalThis[type](buf, off, n); };
  const loader = new THREE.TextureLoader(), tex = (f, srgb) => { const t = loader.load(base + f); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  // skeleton
  const holder = new THREE.Group(); holder.matrixAutoUpdate = false; holder.matrix.fromArray(meta.holder);
  const nodes = meta.nodes.map((n) => { const b = new THREE.Bone(); b.name = n.name; b.position.fromArray(n.p); b.quaternion.fromArray(n.q); b.scale.fromArray(n.s); return b; });
  meta.nodes.forEach((n, i) => (n.parent < 0 ? holder : nodes[n.parent]).add(nodes[i])); holder.updateMatrixWorld(true);
  const inv = arr('inverses'), skinBones = meta.skin.map((i) => nodes[i]), skeleton = new THREE.Skeleton(skinBones, skinBones.map((_, i) => new THREE.Matrix4().fromArray(inv, i * 16)));
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(arr('position'), 3)); geo.setAttribute('normal', new THREE.BufferAttribute(arr('normal'), 3)); geo.setAttribute('uv', new THREE.BufferAttribute(arr('uv'), 2));
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(arr('skinIndex')), 4)); geo.setAttribute('skinWeight', new THREE.BufferAttribute(arr('skinWeight'), 4)); geo.setIndex(new THREE.BufferAttribute(arr('index'), 1)); meta.groups.forEach(([s, c], i) => geo.addGroup(s, c, i));
  const mats = [new THREE.MeshStandardMaterial({ map: tex('body.jpg', true), normalMap: tex('body_n.jpg'), roughness: 0.62 }), new THREE.MeshStandardMaterial({ map: tex('head.jpg', true), normalMap: tex('head_n.jpg'), roughness: 0.66 })];
  // riding gloves: the skin of the hands and fingers is drawn as dark knitted cloth with a padded palm, told apart by which bones move it
  { const handBone = meta.skin.map((i) => /Hand|Finger/.test(meta.nodes[i].name)), gi = arr('skinIndex'), gw = arr('skinWeight'), n = gi.length / 4, gl = new Float32Array(n);
    for (let v = 0; v < n; v++) { let w = 0; for (let k = 0; k < 4; k++) if (handBone[gi[v * 4 + k]]) w += gw[v * 4 + k]; gl[v] = w; } geo.setAttribute('aGlove', new THREE.BufferAttribute(gl, 1));
    mats[0].onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aGlove; varying float vGlove;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlove = aGlove;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vGlove; float gloveM = 0.0;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          { gloveM = smoothstep(0.42, 0.58, vGlove); float cuff = smoothstep(0.42, 0.58, vGlove) * (1.0 - smoothstep(0.62, 0.74, vGlove));
            float knit = 0.82 + 0.18 * sin(vMapUv.x * 1900.0) * sin(vMapUv.y * 1900.0); vec3 cloth = vec3(0.045, 0.047, 0.052) * knit; cloth = mix(cloth, vec3(0.2, 0.16, 0.03), cuff * 0.9);
            diffuseColor.rgb = mix(diffuseColor.rgb, cloth, gloveM); }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.93, gloveM);');
    }; mats[0].customProgramCacheKey = () => 'rider-gloves'; }
  const mesh = new THREE.SkinnedMesh(geo, mats); mesh.bind(skeleton, new THREE.Matrix4()); mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true;
  // helmet and shoes: made in the bind pose, then hung on their bones
  const byName = new Map(nodes.map((b) => [b.name, b])), hang = (obj, bone) => { obj.matrixAutoUpdate = false; obj.matrix.copy(bone.matrixWorld).invert(); bone.add(obj); };
  const headBone = byName.get('Bip01_Head'), helmet = makeHelmet(meta.joints); hang(helmet, headBone); for (const s of ['L', 'R']) hang(makeShoe(meta.joints, s), byName.get('Bip01_' + s + '_Foot'));
  // first-person parts: the real arms and legs (a camera above the saddle would otherwise look into the trunk),
  // with a lap and belly under the camera. The camera sits behind the real head so the bars are in view, so the arms are re-posed to start under it.
  const legBone = meta.skin.map((i) => /Thigh|Calf|Foot|Toe/.test(meta.nodes[i].name)), armBone = meta.skin.map((i) => /UpperArm|Fore|Hand|Finger/.test(meta.nodes[i].name)), si = arr('skinIndex'), sw = arr('skinWeight'), ix = arr('index');
  const bp = arr('position'), downArm = (v) => ((Math.abs(bp[v * 3]) - 0.21) * 0.206 + (bp[v * 3 + 1] - 1.428) * -0.198) / 0.0816; // how far a vertex is from shoulder (0) to elbow (1) in the bind pose
  const wOf = (v, set) => { let w = 0; for (let k = 0; k < 4; k++) if (set[si[v * 4 + k]]) w += sw[v * 4 + k]; return w; }; const sub = [];
  for (let t = meta.groups[0][0]; t < meta.groups[0][0] + meta.groups[0][1]; t += 3) { const a = ix[t], b = ix[t + 1], c = ix[t + 2]; if (wOf(a, legBone) + wOf(b, legBone) + wOf(c, legBone) > 1.5 || (Math.min(wOf(a, armBone), wOf(b, armBone), wOf(c, armBone)) > 0.5 && Math.min(downArm(a), downArm(b), downArm(c)) > 0.14)) sub.push(a, b, c); }
  // these arms follow only their own bones: what the trunk held of the under-arm skin is handed to the upper arm, so nothing is left behind when the arm is re-posed
  const li = new Uint16Array(geo.attributes.skinIndex.array), skinNames = meta.skin.map((i) => meta.nodes[i].name), uaL = skinNames.indexOf('Bip01_L_UpperArm'), uaR = skinNames.indexOf('Bip01_R_UpperArm');
  for (let v = 0; v < li.length / 4; v++) if (downArm(v) > 0.1 && wOf(v, armBone) > 0.4 && bp[v * 3 + 1] > 0.95) for (let k = 0; k < 4; k++) if (!armBone[li[v * 4 + k]]) li[v * 4 + k] = bp[v * 3] > 0 ? uaL : uaR;
  const lgeo = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'uv', 'skinWeight', 'aGlove']) lgeo.setAttribute(k, geo.attributes[k]); lgeo.setAttribute('skinIndex', new THREE.BufferAttribute(li, 4)); lgeo.setIndex(sub);
  const limbs = new THREE.SkinnedMesh(lgeo, mats[0]); limbs.bind(skeleton, new THREE.Matrix4()); limbs.frustumCulled = false; limbs.receiveShadow = true; limbs.visible = false;
  const unseen = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }); // still throws the whole rider's shadow
  const extras = new THREE.Group(); extras.visible = false; const kitK = new THREE.MeshStandardMaterial({ color: 0x1b1817, roughness: 0.7 }), skinM = new THREE.MeshStandardMaterial({ color: 0xb98263, roughness: 0.66 });
  // the sleeve cloth: yellow mesh with its rows of small holes
  const cloth = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); x.fillStyle = '#eeb21e'; x.fillRect(0, 0, 64, 64); x.fillStyle = '#b9820f'; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { x.beginPath(); x.arc(i * 16 + (j % 2 ? 12 : 4), j * 16 + 8, 3.1, 0, 7); x.fill(); } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(14, 12); t.anisotropy = 8; return t; })(), sleeveM = new THREE.MeshStandardMaterial({ map: cloth, roughness: 0.8 });
  // the arms in first person are the real ones, re-posed each frame from a shoulder under the camera (see update);
  // a rounded cap closes each sleeve where it was cut from the trunk
  const arms = ['L', 'R'].map((sd) => { const cap = new THREE.Mesh(new THREE.SphereGeometry(0.082, 20, 14), sleeveM); cap.receiveShadow = true; extras.add(cap);
    return { cap, ua: byName.get('Bip01_' + sd + '_UpperArm'), fa: byName.get('Bip01_' + sd + '_Forearm'), hd: byName.get('Bip01_' + sd + '_Hand'), sx: sd === 'L' ? -1 : 1 }; });
  { const lap = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), kitK); lap.scale.set(0.185, 0.115, 0.15); lap.position.set(0, meta.seat[1] + 0.085, meta.seat[2] + 0.02); extras.add(lap); const belly = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), kitK); belly.scale.set(0.17, 0.26, 0.12); belly.position.set(0, meta.seat[1] + 0.3, meta.seat[2] + 0.1); belly.rotation.x = -0.25; extras.add(belly); }
  const tmpM = new THREE.Matrix4(), tmpI = new THREE.Matrix4(), Mu = new THREE.Matrix4(), Mf = new THREE.Matrix4(), Mh = new THREE.Matrix4(), Bm = new THREE.Matrix4(), Sk = new THREE.Matrix4(), Rq = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
  const S0 = new THREE.Vector3(), E0 = new THREE.Vector3(), W0 = new THREE.Vector3(), S = new THREE.Vector3(), E = new THREE.Vector3(), nV = new THREE.Vector3(), pV = new THREE.Vector3(), x0 = new THREE.Vector3(), x1 = new THREE.Vector3();
  const basisOf = (out, m, from, to, k, at) => { x0.copy(from).normalize(); x1.copy(to).normalize(); Rq.setFromUnitVectors(x0, x1); Bm.copy(m).setPosition(0, 0, 0); Sk.makeScale(k, 1, 1); return out.makeRotationFromQuaternion(Rq).multiply(Bm).multiply(Sk).setPosition(at); }; // the bone's own turn, swung to its new line and stretched along its length
  // group: at the seat point of the bike, turned to face the bike's front
  const group = new THREE.Group(); group.name = 'rider'; group.position.fromArray(meta.seat); group.rotation.y = Math.PI; group.scale.setScalar(meta.scale); const off = new THREE.Group(); group.add(off); off.add(holder); group.add(mesh); group.add(limbs);
  // The bones are worked out from the rider's own place, not from the middle of the map. A graphics card holds them as 32-bit numbers,
  // and 25 km out those are good to a few millimetres only: counted from the middle of the map the rider would tremble as it moves.
  { const ref = new THREE.Matrix4(), offM = new THREE.Matrix4(), ident = new THREE.Matrix4();
    for (const sm of [mesh, limbs]) { sm.bindMode = THREE.DetachedBindMode; sm.bindMatrixInverse.identity(); }
    skeleton.update = function () { const bones = this.bones, inv = this.boneInverses, bm = this.boneMatrices; ref.copy(mesh.matrixWorld).invert();
      for (let i = 0; i < bones.length; i++) { offM.multiplyMatrices(bones[i] ? bones[i].matrixWorld : ident, inv[i]).premultiply(ref); offM.toArray(bm, i * 16); }
      if (this.boneTexture !== null) this.boneTexture.needsUpdate = true; }; }
  const poses = arr('poses'), anim = meta.animated.map((i) => nodes[i]), na = anim.length, stride = na * 4 + 6, bip = nodes[0], NPH = meta.phases, NST = meta.steers;
  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), qc = new THREE.Quaternion(), qd = new THREE.Quaternion(), TAU = Math.PI * 2;
  let headOn = true;
  const neck = byName.get('Bip01_Neck'), legL = [byName.get('Bip01_L_Thigh'), byName.get('Bip01_L_Calf'), byName.get('Bip01_L_Foot')];
  const Qp = new THREE.Quaternion(), Qr = new THREE.Quaternion(), fV = new THREE.Vector3(), rV = new THREE.Vector3(), Gp = new THREE.Vector3(), Tg = new THREE.Vector3(), Kn = new THREE.Vector3(), Mt = new THREE.Matrix4(), Mc = new THREE.Matrix4(), Mfo = new THREE.Matrix4();
  const turnWorld = (bone, q) => { bone.parent.getWorldQuaternion(Qp); bone.quaternion.premultiply(Qp).premultiply(q).premultiply(Qp.invert()); }; // turn a bone by a rotation given in the world's frame
  const api = { group, mesh, meta, helmet, eye: meta.eye, extras, // extras: add it beside `group` (it is in the bike's own frame)
    // crank: radians (0: right pedal at the top). steer: radians of bar turn. Blends the four stored poses around that point.
    // look: radians the head is turned to the right. level: radians the head is rolled back upright. foot: 0..1, how far the left foot is down on the road;
    // at: where the cycle stands and which way it faces [x, y, z, forward x, forward z], needed for the foot.
    update({ crank = 0, steer = 0, look = 0, level = 0, foot = 0, at = null } = {}) {
      for (const b of legL) b.matrixAutoUpdate = true;
      const fp = (((crank % TAU) + TAU) % TAU) / TAU * NPH, p0 = Math.floor(fp) % NPH, p1 = (p0 + 1) % NPH, tp = fp - Math.floor(fp);
      const fs = Math.min(NST - 1, Math.max(0, (steer / meta.steerMax * 0.5 + 0.5) * (NST - 1))), s0 = Math.min(NST - 2, Math.floor(fs)), s1 = s0 + 1, ts = fs - s0;
      const o00 = (s0 * NPH + p0) * stride, o01 = (s0 * NPH + p1) * stride, o10 = (s1 * NPH + p0) * stride, o11 = (s1 * NPH + p1) * stride;
      for (let i = 0; i < na; i++) { const k = i * 4; qa.fromArray(poses, o00 + k); qb.fromArray(poses, o01 + k); qc.fromArray(poses, o10 + k); qd.fromArray(poses, o11 + k); qa.slerp(qb, tp); qc.slerp(qd, tp); anim[i].quaternion.copy(qa.slerp(qc, ts)); }
      const k = na * 4, L = (j) => { const a = poses[o00 + k + j] + (poses[o01 + k + j] - poses[o00 + k + j]) * tp, b = poses[o10 + k + j] + (poses[o11 + k + j] - poses[o10 + k + j]) * tp; return a + (b - a) * ts; };
      bip.position.set(L(0), L(1), L(2)); off.position.set(-L(3), -L(4), -L(5));
      if (group.parent && at && (look || level)) { // the head leads into a turn and stays nearer upright than the cycle does; the neck does part of the turning
        fV.set(at[3], 0, at[4]); group.parent.updateWorldMatrix(true, false);
        turnWorld(neck, Qr.setFromAxisAngle(UP, -look * 0.4)); turnWorld(headBone, Qr.setFromAxisAngle(UP, -look * 0.6)); if (level) turnWorld(headBone, Qr.setFromAxisAngle(fV, level)); }
      if (group.parent && at && foot > 0.002) { // stopped: the left leg leaves its pedal and reaches for the road beside the cycle, the foot flat on the ground
        const P = group.parent, th = legL[0], ca = legL[1], ft = legL[2]; P.updateWorldMatrix(true, false); group.updateMatrixWorld(true);
        S0.setFromMatrixPosition(th.matrixWorld); E0.setFromMatrixPosition(ca.matrixWorld); W0.setFromMatrixPosition(ft.matrixWorld); fV.set(at[3], 0, at[4]); rV.set(-at[4], 0, at[3]);
        const s = foot * foot * (3 - 2 * foot), along = (S0.x - at[0]) * at[3] + (S0.z - at[2]) * at[4] + 0.1; Gp.set(at[0] + fV.x * along - rV.x * 0.36, at[1] + 0.105, at[2] + fV.z * along - rV.z * 0.36);
        Tg.lerpVectors(W0, Gp, s); Tg.y += Math.sin(Math.PI * s) * 0.05;
        const l1 = E0.distanceTo(S0), l2 = W0.distanceTo(E0); nV.subVectors(Tg, S0); const d = nV.length(); nV.divideScalar(d); const k = Math.max(1, d / (0.985 * (l1 + l2))), a1 = l1 * k, a2 = l2 * k, al = (a1 * a1 - a2 * a2 + d * d) / (2 * d), hh = Math.sqrt(Math.max(0, a1 * a1 - al * al));
        pV.copy(fV).addScaledVector(rV, -0.3); pV.addScaledVector(nV, -pV.dot(nV)).normalize(); Kn.copy(S0).addScaledVector(nV, al).addScaledVector(pV, hh); // the knee points ahead and a little out
        basisOf(Mt, th.matrixWorld, x0.subVectors(E0, S0).clone(), x1.subVectors(Kn, S0).clone(), k, S0); basisOf(Mc, ca.matrixWorld, x0.subVectors(W0, E0).clone(), x1.subVectors(Tg, Kn).clone(), k, Kn);
        x0.set(0, 1, 0).transformDirection(P.matrixWorld); Qp.setFromUnitVectors(x0, UP); Qr.identity().slerp(Qp, s); Mfo.copy(ft.matrixWorld).setPosition(0, 0, 0).premultiply(tmpM.makeRotationFromQuaternion(Qr)).setPosition(Tg); // the cycle's lean is taken out of the foot as it comes down
        th.matrix.copy(tmpM.copy(th.parent.matrixWorld).invert()).multiply(Mt); ca.matrix.copy(tmpM.copy(Mt).invert()).multiply(Mc); ft.matrix.copy(tmpM.copy(Mc).invert()).multiply(Mfo);
        for (const b of legL) b.matrixAutoUpdate = false; th.updateMatrixWorld(true); }
      if (!headOn && group.parent) { // first-person: each arm keeps its hand where it is on the grip, but starts from a shoulder under the camera
        for (const u of arms) u.ua.matrixAutoUpdate = u.fa.matrixAutoUpdate = u.hd.matrixAutoUpdate = true;
        const P = group.parent; P.updateWorldMatrix(true, false); group.updateMatrixWorld(true); tmpI.copy(P.matrixWorld).invert();
        for (const u of arms) { S0.setFromMatrixPosition(u.ua.matrixWorld); E0.setFromMatrixPosition(u.fa.matrixWorld); W0.setFromMatrixPosition(u.hd.matrixWorld); Mh.copy(u.hd.matrixWorld);
          const l1 = E0.distanceTo(S0), l2 = W0.distanceTo(E0); S.set(u.sx * api.shoulder[0], api.shoulder[1], api.shoulder[2]).applyMatrix4(P.matrixWorld);
          nV.subVectors(W0, S); const d = nV.length(); nV.divideScalar(d); const k = Math.max(1, d / (0.95 * (l1 + l2))), a1 = l1 * k, a2 = l2 * k, al = (a1 * a1 - a2 * a2 + d * d) / (2 * d), hh = Math.sqrt(Math.max(0, a1 * a1 - al * al));
          pV.set(u.sx, -0.45, 0.15).transformDirection(P.matrixWorld); pV.addScaledVector(nV, -pV.dot(nV)).normalize(); E.copy(S).addScaledVector(nV, al).addScaledVector(pV, hh); // elbows out and a little down
          basisOf(Mu, u.ua.matrixWorld, x0.subVectors(E0, S0).clone(), x1.subVectors(E, S).clone(), k, S); basisOf(Mf, u.fa.matrixWorld, x0.subVectors(W0, E0).clone(), x1.subVectors(W0, E).clone(), k, E);
          u.ua.matrix.copy(tmpM.copy(u.ua.parent.matrixWorld).invert()).multiply(Mu); u.fa.matrix.copy(tmpM.copy(Mu).invert()).multiply(Mf); u.hd.matrix.copy(tmpM.copy(Mf).invert()).multiply(Mh);
          u.ua.matrixAutoUpdate = u.fa.matrixAutoUpdate = u.hd.matrixAutoUpdate = false; u.ua.updateMatrixWorld(true);
          S.applyMatrix4(tmpI); E.applyMatrix4(tmpI); x1.subVectors(E, S).normalize(); u.cap.position.copy(S).addScaledVector(x1, 0.02); } }
    },
    // fold the head away (and stand a shadow-only one in) so a camera at the eyes sees past it
    shoulder: [0.2, 1.27, 0.42], // where the first-person upper arms start, in the bike's frame (set by the ride, behind its camera)
    // on: the whole rider (third person). off: first-person parts only; the whole rider is kept unseen for its shadow
    setHead(on) { if (on === headOn) return; headOn = on; mesh.material = on ? mats : [unseen, unseen]; limbs.visible = !on; extras.visible = !on; helmet.visible = on; if (on) for (const u of arms) u.ua.matrixAutoUpdate = u.fa.matrixAutoUpdate = u.hd.matrixAutoUpdate = true; } };
  api.update({}); return api;
}
