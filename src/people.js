import { THREE, hash, clamp, damp, wrapPi } from './core.js';
import { makeSolid, reach } from './physics.js';
import { KERB } from './ground.js';

// People on the footpaths: scanned, motion-captured human models (Microsoft Rocketbox, MIT; see
// public/people/CREDITS.md), converted by pipeline/people/convert.mjs.
//
// Every avatar is drawn with instancing. Its clips are baked into one float texture of bone matrices
// (a row per frame, three texels per bone) and the vertex shader does the skinning, so a person costs
// no CPU beyond one matrix. Each walker follows a line along its street with a place, a heading and
// a speed of its own: it turns at the rate a person does and is only ever moved the way it faces, and
// its walk cycle advances with the ground it has actually covered, so feet stay planted (see step()).
//
// The same models, in seated clips fitted to each vehicle (pipeline/people/seated.mjs), are the riders, drivers and
// passengers of the traffic: src/traffic.js lists them every frame through people.riders, and they are drawn by the
// same instanced meshes and material as everyone else. A rider can be given a helmet, which is part of every model
// and folded away on everyone who has none.

const DIR = '/people/';
const LOD_NEAR = 8, LOD_MID = 34, SHADOW_R = 75;   // metres from the rider
const NORMAL = 1.25;       // strength of the cloth and skin relief; 1 is as Rocketbox made it (green up, as three.js expects)
const CAPS = [28, 56, 72], SHADOW_CAP = 110;
// What a person's clothes are multiplied by (skin, hair and faces are left alone). Mostly none; light clothes show it, dark ones barely.
const KHAKI = [0.8, 0.68, 0.44]; // tint -1: the uniform shirt of an auto driver, over a light shirt
const TINTS = [[1, 1, 1], [1, 1, 1], [1, 1, 1], [0.84, 0.91, 1], [1, 0.9, 0.82], [0.88, 1, 0.9], [1, 0.95, 0.78], [0.8, 0.8, 0.84], [0.96, 0.85, 0.96], [0.74, 0.8, 0.92], [1, 0.84, 0.86], [0.9, 0.86, 0.78]];

const VERT_HEAD = /* glsl */`
uniform highp sampler2D uAnim; uniform float uTime; uniform float uPropRow; uniform vec3 uHelmC; uniform vec3 uHelmR; uniform vec4 uHelmRim; uniform vec3 uFullC; uniform vec3 uFullR;
attribute vec4 aAnim; attribute vec4 aSkinI; attribute vec4 aSkinW; attribute float aOp; attribute vec4 aTint; varying float vOp; varying vec3 vTint; varying float vSkin; varying float vSuit; varying vec3 vBind;
// helmet shells: aTint.w picks one (0 is no helmet); 16 more than that and the person is in the riding suit (its full-face helmet takes the same colours)
const vec3 P_HELM[8] = vec3[8](vec3(0.025, 0.025, 0.028), vec3(0.025, 0.025, 0.028), vec3(0.78, 0.78, 0.76), vec3(0.42, 0.03, 0.03), vec3(0.03, 0.09, 0.3), vec3(0.3, 0.31, 0.33), vec3(0.72, 0.5, 0.03), vec3(0.06, 0.06, 0.07));
vec4 pR0, pR1, pR2;
void pBone(float b, float w, int f0, int f1, float t) {
  int x = int(b + 0.5) * 3;
  pR0 += w * mix(texelFetch(uAnim, ivec2(x, f0), 0), texelFetch(uAnim, ivec2(x, f1), 0), t);
  pR1 += w * mix(texelFetch(uAnim, ivec2(x + 1, f0), 0), texelFetch(uAnim, ivec2(x + 1, f1), 0), t);
  pR2 += w * mix(texelFetch(uAnim, ivec2(x + 2, f0), 0), texelFetch(uAnim, ivec2(x + 2, f1), 0), t);
}
void pSkin() {
  // aAnim: first row of the clip, its frame count, this person's offset in frames, frames per second
  float fr = mod(uTime * aAnim.w + aAnim.z, aAnim.y); float f = min(floor(fr), aAnim.y - 1.0); float t = clamp(fr - f, 0.0, 1.0);
  int f0 = int(aAnim.x + f + 0.5), f1 = int(aAnim.x + mod(f + 1.0, aAnim.y) + 0.5);
  pR0 = vec4(0.0); pR1 = vec4(0.0); pR2 = vec4(0.0);
  pBone(aSkinI.x, aSkinW.x, f0, f1, t);
  if (aSkinW.y > 0.0) pBone(aSkinI.y, aSkinW.y, f0, f1, t);
  if (aSkinW.z > 0.0) pBone(aSkinI.z, aSkinW.z, f0, f1, t);
  if (aSkinW.w > 0.0) pBone(aSkinI.w, aSkinW.w, f0, f1, t);
}
vec3 pPos(vec3 p) { vec4 q = vec4(p, 1.0); return vec3(dot(pR0, q), dot(pR1, q), dot(pR2, q)); }
vec3 pDir(vec3 n) { return vec3(dot(pR0.xyz, n), dot(pR1.xyz, n), dot(pR2.xyz, n)); }
// Where a vertex goes. The phone exists only in the texting clip, the helmet only on a rider who has one and the riding
// gear (full-face helmet, armour, cuffs, boots) only on a rider in the suit; under a helmet, hair, a cap or a scarf that
// would stand out through the shell is pulled inside it (the shell is an ellipsoid).
vec3 pPlace(vec3 p) {
  float suit = step(15.5, aTint.w);
  if (aOp < -0.93) return abs(aAnim.x - uPropRow) > 0.5 ? vec3(0.0) : pPos(p);
  if (aOp < -0.5) return suit < 0.5 ? vec3(0.0) : pPos(p);
  if (aOp < -0.2) return aTint.w < 0.5 || suit > 0.5 ? vec3(0.0) : pPos(p);
  if (suit > 0.5) { if ((aOp > 0.1 && aOp < 0.3) || aOp > 0.9) { vec3 q = (p - uFullC) / uFullR; float l = length(q); if (l > 0.84 && l < 2.4) p = uFullC + uFullR * q * (0.84 / l); } }
  else if (aTint.w > 0.5) { vec3 q = (p - uHelmC) / uHelmR; float l = length(q);
    if (l > 0.9 && l < 1.9) { float rim = mix(uHelmRim.y, uHelmRim.x, smoothstep(uHelmRim.z, uHelmRim.w, q.z / max(length(q.xz), 1e-4))); if (q.y / l > rim + 0.03) p = uHelmC + uHelmR * q * (0.9 / l); } }
  return pPos(p);
}
`;
// What the fragment shader adds to the standard material. FX (shared by every model) scales each part, so the test page can
// switch them off: x the normal map, y the roughness map, z the softer light on skin.
export const FX = { value: new THREE.Vector3(1, 1, 1) };
const FRAG_HEAD = 'varying float vOp; varying vec3 vTint; varying float vSkin; varying float vSuit; varying vec3 vBind; uniform vec3 uPeopleFx;\n';
// ---------- the riding suit ----------
// A rider in the suit (riders.add with the RIDER_SUIT flag) is the avatar that has the riding gear (pipeline/people/suit.mjs)
// with its own clothes drawn as black leather. Nothing here is a texture: the leather, its seams and the hardware are
// worked out per pixel from where the pixel is on the body in the bind pose (vBind) and the avatar's joints (uSJ: shoulder,
// elbow, wrist, knuckles, hip, knee, ankle, toe, neck, chest, pelvis, head; the left side, the right is its mirror image).
//   body      black leather over everything the body texture covers, so hands are gloves and shoes are boots (shinier,
//             with a dull rubber sole); the folds of the avatar's own clothes are kept as the folds of the leather
//   details   a metal zip down the front with a raised placket, a belt where jacket and trousers join, a stitched yoke
//             seam, ribbed stretch panels over the knees and the small of the back, two cream bands round each upper arm
//   head      everything the head texture covers is a black balaclava (only the neck shows under the helmet)
//   gear      vOp tells the kinds apart: helmet shell (gloss, in the helmet colour), visor (dark mirror), rubber trim,
//             leather-covered pads, cuffs and boot shafts, hard satin knee and shin armour
// The details are raised or sunk by pSuitH (metres), which bends the normal where the surface is lit.
const FRAG_SUIT = /* glsl */`
uniform vec3 uSJ[12];
float pSuitR = 0.5, pSuitM = 0.0, pSuitH = 0.0;
float pSeg(vec3 p, vec3 a, vec3 b, out float t) { vec3 ab = b - a; t = clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0); return length(p - a - ab * t); }
float pHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float pNoise(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(pHash(i), pHash(i + vec3(1.0, 0.0, 0.0)), f.x), mix(pHash(i + vec3(0.0, 1.0, 0.0)), pHash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y), mix(mix(pHash(i + vec3(0.0, 0.0, 1.0)), pHash(i + vec3(1.0, 0.0, 1.0)), f.x), mix(pHash(i + vec3(0.0, 1.0, 1.0)), pHash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z); }
float pBand(float d, float w, float e) { return 1.0 - smoothstep(w - e, w, abs(d)); } // 1 within w of the line, gone e further in
void pSuit(inout vec3 col, vec2 uv) {
  vec3 p = vBind, q = vec3(abs(p.x), p.y, p.z); float lum = dot(col, vec3(0.3, 0.6, 0.1)), wear = pNoise(p * 38.0) * 0.6 + pNoise(p * 9.0) * 0.4, t, d;
  vec3 leather = vec3(0.021, 0.02, 0.02) * (0.85 + 0.6 * min(lum, 0.3)) * (0.88 + 0.26 * wear);
  pSuitM = 0.0; pSuitH = 0.0;
  if (vOp < -0.5) { // the gear
    if (vOp > -0.59) { col = vTint * 0.8; pSuitR = 0.13; } // helmet shell
    else if (vOp > -0.67) { col = vec3(0.085, 0.095, 0.115); pSuitR = 0.06; pSuitM = 1.0; } // visor
    else if (vOp > -0.75) { col = vec3(0.012); pSuitR = 0.75; } // rubber
    else if (vOp > -0.83) { col = leather; pSuitR = (q.y < uSJ[5].y ? 0.3 : 0.37) + 0.1 * wear; } // leather-covered: the boot shafts are polished
    else { col = vec3(0.017); pSuitR = 0.31; d = pSeg(q, uSJ[5], uSJ[6], t); pSuitH -= 0.0012 * pBand((t - 0.07) * length(uSJ[6] - uSJ[5]), 0.0025, 0.002); } // hard armour, with the joint between knee cup and shin plate
    return; }
  if (uv.x > 0.5) { col = vec3(0.011); pSuitR = 0.92; return; } // the head and neck: a balaclava
  col = leather; pSuitR = 0.38 + 0.12 * wear;
  if (q.y < uSJ[6].y + 0.03) { if (q.y < 0.03) { col *= 0.7; pSuitR = 0.85; } else pSuitR = 0.27 + 0.08 * wear; } // boots, and their soles
  d = pSeg(q, uSJ[0], uSJ[1], t); // two bands round the upper arm
  if (d < 0.1 && q.x > uSJ[0].x + 0.05) { float L = length(uSJ[1] - uSJ[0]), s = max(pBand((t - 0.6) * L, 0.0085, 0.002), pBand((t - 0.71) * L, 0.0085, 0.002)); col = mix(col, vec3(0.5, 0.47, 0.41) * (0.8 + 0.3 * wear), s); pSuitH += 0.0005 * s; }
  if (q.x < 0.24 && q.y > uSJ[10].y - 0.02 && q.y < uSJ[8].y) { // the trunk
    if (p.z > 0.0) { float z = pBand(p.x, 0.0045, 0.0015) * step(uSJ[10].y + 0.07, p.y) * step(p.y, uSJ[8].y - 0.03), teeth = mix(0.5, 0.5 + 0.5 * sin(p.y * 2200.0), clamp(1.0 - fwidth(p.y) * 700.0, 0.0, 1.0));
      col = mix(col, vec3(0.45, 0.44, 0.42) * (0.55 + 0.45 * teeth), z); pSuitM = z; pSuitR = mix(pSuitR, 0.32, z); pSuitH += 0.0012 * z + 0.0012 * pBand(p.x, 0.017, 0.004) * step(uSJ[10].y + 0.07, p.y); }
    float belt = pBand(p.y - (uSJ[10].y + 0.085), 0.019, 0.004); pSuitH += 0.0016 * belt; pSuitR = mix(pSuitR, 0.3, belt);
    pSuitH -= 0.001 * pBand(p.y - (uSJ[0].y - 0.05), 0.0024, 0.002); // yoke seam
    if (p.z < 0.0 && q.x < 0.15) { float y = p.y - uSJ[10].y; pSuitH += 0.0011 * smoothstep(0.125, 0.14, y) * (1.0 - smoothstep(0.24, 0.255, y)) * smoothstep(0.15, 0.13, q.x) * (0.5 + 0.5 * sin(y * 299.2)); } }
  d = pSeg(q, uSJ[4], uSJ[5], t); // ribs over the knee
  if (d < 0.13 && q.y < uSJ[4].y - 0.05) { float y = q.y - uSJ[5].y; pSuitH += 0.0012 * smoothstep(0.075, 0.09, y) * (1.0 - smoothstep(0.2, 0.215, y)) * smoothstep(0.0, 0.03, p.z - mix(uSJ[4].z, uSJ[5].z, t)) * (0.5 + 0.5 * sin(y * 314.2)); }
}
`;
// roughness: the blue channel of the normal atlas; without that atlas, two plain levels
const FRAG_ROUGH = `
float roughnessFactor = roughness;
#ifdef USE_NORMALMAP
  vec4 pNR = texture2D( normalMap, vNormalMapUv );
  roughnessFactor = mix( 0.82, pNR.b, uPeopleFx.y );
#else
  roughnessFactor = mix( 0.82, mix( 0.8, 0.56, vSkin ), uPeopleFx.y );
#endif
if ( vSuit > 0.5 ) roughnessFactor = pSuitR;
`;
// normal: x and y from the atlas, z rebuilt
const FRAG_NORMAL = `
#ifdef USE_NORMALMAP_TANGENTSPACE
  vec3 mapN = vec3( pNR.xy * 2.0 - 1.0, 0.0 );
  mapN.xy *= normalScale * uPeopleFx.x * ( vSuit > 0.5 ? 0.75 : 1.0 );
  mapN.z = sqrt( saturate( 1.0 - dot( mapN.xy, mapN.xy ) ) );
  normal = normalize( tbn * mapN );
#endif
if ( vSuit > 0.5 ) { // the suit's raised and sunk details: the normal leans down the slope of pSuitH
  vec3 pSp = - vViewPosition, pSx = dFdx( pSp ), pSy = dFdy( pSp ), pR1 = cross( pSy, normal ), pR2 = cross( normal, pSx ); float pDet = dot( pSx, pR1 );
  normal = normalize( abs( pDet ) * normal - sign( pDet ) * ( dFdx( pSuitH ) * pR1 + dFdy( pSuitH ) * pR2 ) ); }
`;
// skin only: light from the sun reaches a little past the edge of the lit side, and reddens there, as it does through real skin
const FRAG_WRAP = `
		{ float pN = dot( geometryNormal, directLight.direction );
		  reflectedLight.directDiffuse += ( vSkin * uPeopleFx.z * 0.8 ) * directLight.color * max( saturate( ( pN + 0.4 ) / 1.4 ) / 1.4 - saturate( pN ), 0.0 ) * vec3( 1.0, 0.42, 0.3 ) * diffuseColor.rgb * RECIPROCAL_PI; }
`;
// skin only: a little more of the light from the sky and the street, slightly warm, so a face in shade does not go grey
const FRAG_FILL = '\n  reflectedLight.indirectDiffuse *= 1.0 + ( vSkin * uPeopleFx.z ) * vec3( 0.2, 0.11, 0.05 );\n';
function lightsChunk() {
  const c = THREE.ShaderChunk.lights_fragment_begin, call = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
  const k = c.indexOf('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )'), j = k < 0 ? -1 : c.indexOf(call, k);
  return j < 0 ? c : c.slice(0, j + call.length) + FRAG_WRAP + c.slice(j + call.length);
}
function patch(mat, uniforms, animTex, opacity, propRow, helmet, suit) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime; sh.uniforms.uAnim = { value: animTex }; sh.uniforms.uPropRow = { value: propRow }; sh.uniforms.uPeopleFx = FX;
    sh.uniforms.uHelmC = { value: new THREE.Vector3().fromArray(helmet ? helmet.c : [0, 99, 0]) }; sh.uniforms.uHelmR = { value: new THREE.Vector3().fromArray(helmet ? helmet.r : [1, 1, 1]) }; sh.uniforms.uHelmRim = { value: new THREE.Vector4().fromArray(helmet ? helmet.rim : [0, 0, 0, 1]) };
    sh.uniforms.uFullC = { value: new THREE.Vector3().fromArray(suit ? suit.helmet.c : [0, 99, 0]) }; sh.uniforms.uFullR = { value: new THREE.Vector3().fromArray(suit ? suit.helmet.r : [1, 1, 1]) }; sh.uniforms.uSJ = { value: Array.from({ length: 12 }, (_, i) => new THREE.Vector3().fromArray(suit && suit.joints[i] ? suit.joints[i] : [0, 0, 0])) };
    // aOp: 1 cut-out hair, -1 the phone, -0.39 the helmet, -0.55 to -0.87 riding gear (shell, visor, rubber, leather, armour), 0.39 clothing (takes the tint), 0.2 the head where it is not skin, 0 skin
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_HEAD).replace('void main() {', 'void main() {\n  pSkin(); vOp = aOp; vSuit = step(15.5, aTint.w); vBind = position; vTint = aOp < -0.2 && aOp > -0.93 ? P_HELM[int(aTint.w + 0.5) & 7] : mix(vec3(1.0), aTint.rgb, step(0.3, aOp) * step(aOp, 0.45)); vSkin = step(-0.05, aOp) * step(aOp, 0.1) * (1.0 - vSuit);')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n  objectNormal = pDir(objectNormal);').replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed = pPlace(transformed);');
    const lit = sh.fragmentShader.includes('#include <lights_fragment_begin>');
    // hair cards and lashes: their cut-out is stored a quarter of the atlas to the right of their colour
    if (sh.fragmentShader.includes('#include <map_fragment>')) sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + FRAG_HEAD + (lit ? FRAG_SUIT : ''))
      .replace('#include <map_fragment>', '#include <map_fragment>\n  ' + (lit ? 'if (vSuit > 0.5) pSuit(diffuseColor.rgb, vMapUv); else ' : '') + 'diffuseColor.rgb *= vTint;' + (opacity ? '\n  if (vOp > 0.5) diffuseColor.a = pow(texture2D(map, vMapUv + vec2(0.25, 0.0)).g, 0.4545);' : ''));
    if (lit) sh.fragmentShader = sh.fragmentShader.replace('#include <roughnessmap_fragment>', FRAG_ROUGH).replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n  if ( vSuit > 0.5 ) metalnessFactor = pSuitM;').replace('#include <normal_fragment_maps>', FRAG_NORMAL)
      .replace('#include <lights_fragment_begin>', lightsChunk()).replace('#include <lights_fragment_end>', '#include <lights_fragment_end>' + FRAG_FILL);
  };
  mat.customProgramCacheKey = () => 'people4' + (opacity ? 1 : 0) + (mat.normalMap ? 'n' : '');
  return mat;
}

async function loadAvatar(entry, uniforms) {
  // the normal and roughness atlas is optional: without it the person is drawn smooth
  const [buf, tex, ntex] = await Promise.all([fetch(DIR + entry.name + '.bin').then((r) => { if (!r.ok) throw new Error(r.status + ' ' + entry.name + '.bin'); return r.arrayBuffer(); }), new THREE.TextureLoader().loadAsync(DIR + entry.name + '.jpg'),
    new THREE.TextureLoader().loadAsync(DIR + entry.name + '_n.jpg').catch(() => { console.warn('people: no normal map for ' + entry.name); return null; })]);
  if (new TextDecoder().decode(new Uint8Array(buf, 0, 4)) !== 'PPL1') throw new Error(entry.name + '.bin is not a people file');
  const jl = new DataView(buf).getUint32(4, true); const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, jl))); const base = 8 + jl;
  const sec = (k, T) => new T(buf, base + meta.sec[k][0], meta.sec[k][1]);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  if (ntex) { ntex.colorSpace = THREE.NoColorSpace; ntex.anisotropy = 4; ntex.wrapS = ntex.wrapT = THREE.ClampToEdgeWrapping; }
  const attrs = { position: new THREE.BufferAttribute(sec('pos', Float32Array), 3), uv: new THREE.BufferAttribute(sec('uv', Uint16Array), 2, true), aSkinI: new THREE.BufferAttribute(sec('si', Uint8Array), 4), aSkinW: new THREE.BufferAttribute(sec('sw', Uint8Array), 4, true) };
  const nb = new THREE.InterleavedBuffer(sec('nrm', Int8Array), 4); attrs.normal = new THREE.InterleavedBufferAttribute(nb, 3, 0, true); attrs.aOp = new THREE.InterleavedBufferAttribute(nb, 1, 3, true);
  const anim = new THREE.DataTexture(sec('anim', Uint16Array), meta.animSize[0], meta.animSize[1], THREE.RGBAFormat, THREE.HalfFloatType); anim.minFilter = anim.magFilter = THREE.NearestFilter; anim.generateMipmaps = false; anim.needsUpdate = true;
  const mat = patch(new THREE.MeshStandardMaterial({ map: tex, normalMap: ntex, normalScale: new THREE.Vector2(NORMAL, NORMAL), roughness: 0.82, metalness: 0, side: THREE.FrontSide, shadowSide: THREE.DoubleSide, alphaTest: meta.opacity ? 0.5 : 0, alphaToCoverage: !!meta.opacity }), uniforms, anim, meta.opacity, meta.propRow ?? -1, meta.helmet, meta.suit);
  const depth = patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), uniforms, anim, false, meta.propRow ?? -1, meta.helmet, meta.suit);
  const mk = (lod, cap, shadowOnly) => {
    const g = new THREE.BufferGeometry(); for (const k in attrs) g.setAttribute(k, attrs[k]); g.setIndex(new THREE.BufferAttribute(sec('i' + lod, Uint16Array), 1));
    const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aAnim', a);
    const tc = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4).fill(1), 4); for (let i = 0; i < cap; i++) tc.array[i * 4 + 3] = 0; /* clothes tint, and which helmet (0: none) */ tc.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aTint', tc);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.3); g.boundingBox = new THREE.Box3(new THREE.Vector3(-0.9, 0, -0.9), new THREE.Vector3(0.9, 1.9, 0.9));
    const im = new THREE.InstancedMesh(g, mat, cap); im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.count = 0; im.frustumCulled = false; im.castShadow = shadowOnly; im.receiveShadow = !shadowOnly; im.customDepthMaterial = depth; im.name = entry.name + (shadowOnly ? ':shadow' : ':lod' + lod);
    const m = { im, a, tc, n: 0, cap };
    // the shadow copy is drawn into the shadow map only: it holds no instances while the picture itself is drawn
    if (shadowOnly) { im.onBeforeShadow = () => { im.count = m.n; }; im.onAfterShadow = () => { im.count = 0; }; }
    return m;
  };
  const clips = {}; for (const c of meta.clips) clips[c.id] = c;
  return { name: entry.name, sex: meta.sex, meta, clips, walks: meta.clips.filter((c) => c.kind === 'walk'), idles: meta.clips.filter((c) => c.kind === 'idle'), lods: [mk(0, CAPS[0], false), mk(1, CAPS[1], false), mk(2, CAPS[2], false)], shadow: mk(2, SHADOW_CAP, true), mat, depth, tex, ntex, anim };
}

// The models and the instanced meshes that draw them. Between begin() and end(), add() places one person.
export async function loadCrowd({ scene, uniforms }) {
  const group = new THREE.Group(); group.name = 'people'; scene.add(group);
  let index = null; try { const r = await fetch(DIR + 'index.json'); if (!r.ok) throw new Error(r.status + ' index.json'); index = await r.json(); } catch (e) { console.warn('people: no models (' + e.message + ')'); }
  const avatars = (await Promise.all((index ? index.avatars : []).map((e) => loadAvatar(e, uniforms).catch((err) => { console.warn('people: skipped ' + e.name + ' (' + err.message + ')'); return null; })))).filter(Boolean);
  for (const av of avatars) { for (const l of av.lods) group.add(l.im); group.add(av.shadow.im); }
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), QL = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), FW = new THREE.Vector3(0, 0, 1);
  // one instance, at the matrix M: tint -1 is khaki, helm 0 is no helmet, minLod keeps the nearest level of detail away
  const put = (av, clip, phase, rate, dist, tint, helm, minLod, shadow) => {
    let li = dist < LOD_NEAR ? 0 : dist < LOD_MID ? 1 : 2; if (li < minLod) li = minLod; while (li < 2 && av.lods[li].n >= av.lods[li].cap) li++; const l = av.lods[li]; if (l.n >= l.cap) return -1;
    const i = l.n++; l.im.setMatrixAt(i, M); l.a.setXYZW(i, clip.row, clip.frames, phase * clip.fps, clip.fps * rate); const tn = tint < 0 ? KHAKI : TINTS[tint % TINTS.length]; l.tc.setXYZW(i, tn[0], tn[1], tn[2], helm);
    const sh = av.shadow; if (shadow && crowd.shadows && sh.n < sh.cap) { const j = sh.n++; sh.im.setMatrixAt(j, M); sh.a.setXYZW(j, clip.row, clip.frames, phase * clip.fps, clip.fps * rate); sh.tc.setW(j, helm); }
    crowd.count++; return li;
  };
  const crowd = {
    group, avatars, count: 0, ox: 0, oz: 0, shadows: true, fx: FX.value, suited: avatars.find((a) => a.meta.suit) || null, // suited: the avatar that has the riding gear
    // ox, oz: where the people are counted from this frame, a spot near the rider (see Geo.build in core.js for why)
    begin(ox = 0, oz = 0) { crowd.ox = ox; crowd.oz = oz; group.position.set(ox, 0, oz); crowd.count = 0; for (const av of avatars) { for (const l of av.lods) l.n = 0; av.shadow.n = 0; } },
    // dist: metres from the eye, which picks the level of detail. phase is in seconds of the clip.
    add(av, clip, x, y, z, angle, scale, wide, phase, rate, dist, tint = 0) {
      Q.setFromAxisAngle(UP, angle); P.set(x - crowd.ox, y, z - crowd.oz); S.set(scale * wide, scale, scale); M.compose(P, Q, S); return put(av, clip, phase, rate, dist, tint, 0, 0, dist < SHADOW_R) >= 0;
    },
    // Someone sitting on or in a vehicle. (x, y, z) is the seat point in the world (the top of the cushion under them), lean the
    // vehicle's roll about its direction of travel. The clip is one of the model's seated ones; the model's own seated size is applied.
    // Returns the level of detail used, or -1 when nothing was drawn.
    seat(av, clip, x, y, z, angle, lean, scale, phase, dist, tint = 0, helm = 0, minLod = 0, shadow = true) {
      Q.setFromAxisAngle(UP, angle); if (lean) Q.multiply(QL.setFromAxisAngle(FW, lean)); const s = scale * (av.meta.seat ? av.meta.seat.scale : 0.92) * (clip.size || 1); /* clip.size: a pose fitted for a taller rider (the cruiser's) */ P.set(x - crowd.ox, y, z - crowd.oz); S.set(s, s, s); M.compose(P, Q, S); return put(av, clip, phase, 1, dist, tint, helm, minLod, shadow);
    },
    end() { for (const av of avatars) { for (const l of av.lods) { l.im.count = l.n; if (l.n) { l.im.instanceMatrix.needsUpdate = true; l.a.needsUpdate = true; l.tc.needsUpdate = true; } } const sh = av.shadow; sh.im.visible = sh.n > 0; if (sh.n) { sh.im.instanceMatrix.needsUpdate = true; sh.a.needsUpdate = true; sh.tc.needsUpdate = true; } } },
  };
  return crowd;
}

// Like roads.at (a point s metres along road r, shifted `off` to the left), but the direction turns gradually
// within SOFT metres of each bend, so someone walking an offset line rounds the corner instead of jumping across it.
const SOFT = 1.6;
function along(r, s, off, out) {
  const cum = r.cum, p = r.p, last = cum.length - 1; s = s < 0 ? 0 : s > r.len ? r.len : s; let i = 1; while (i < last && cum[i] < s) i++;
  const ax = p[i * 2 - 2], az = p[i * 2 - 1], bx = p[i * 2], bz = p[i * 2 + 1], l = cum[i] - cum[i - 1] || 1, t = (s - cum[i - 1]) / l; let dx = (bx - ax) / l, dz = (bz - az) / l;
  const m = Math.min(SOFT, l / 2), a = s - cum[i - 1], b = cum[i] - s;
  if (a < m && i > 1) { const l0 = cum[i - 1] - cum[i - 2] || 1, w = 0.5 - (0.5 * a) / m; dx += ((ax - p[i * 2 - 4]) / l0 - dx) * w; dz += ((az - p[i * 2 - 3]) / l0 - dz) * w; }
  else if (b < m && i < last) { const l1 = cum[i + 1] - cum[i] || 1, w = 0.5 - (0.5 * b) / m; dx += ((p[i * 2 + 2] - bx) / l1 - dx) * w; dz += ((p[i * 2 + 3] - bz) / l1 - dz) * w; }
  const n = Math.hypot(dx, dz) || 1; dx /= n; dz /= n;
  out.x = ax + (bx - ax) * t + dz * off; out.z = az + (bz - az) * t - dx * off; out.dx = dx; out.dz = dz; return out;
}

const NOBODY = { update() {}, total: 0, visible: 0, hits: () => false, crowd: null };

// ---------- people on and in vehicles ----------
// The seated clips (pipeline/people/seated.mjs): two-wheeler riders, the auto driver, car, SUV, tempo and bus drivers,
// a seated passenger, the auto's back bench, and a pillion on a motorbike and on a scooter.
// 'cruiser' is the player's 1940s V-twin: upright, hands on wide pulled-back bars, feet forward on the footboards. It is
// fitted by pipeline/people/seated.mjs (fitted(), CRUISER_FIT) to that model's own anchors (seat, gripL, footL), which
// convert.mjs reads from src/vehicles.js, and for a rider of 1.78 m (the clip's `size`: whoever sits in it is drawn that
// much larger than the usual 1.68 m). After the model's seat, bars or boards move: node pipeline/people/convert.mjs <source folder>
export const POSES = ['scooter', 'moto', 'autodrv', 'drive', 'drive_suv', 'drive_tempo', 'drive_bus', 'sit', 'autopass', 'pillion', 'pillion_s', 'cruiser'];
const POSE_MEN = [0.62, 0.93, 1, 0.8, 0.8, 1, 1, 0.5, 0.45, 0.45, 0.35, 1]; // the share of men in each seat
const HELMETS = 7;                       // shell colours in the shader, 1..HELMETS; black comes up most
export const RIDER_SHADOW = 1, RIDER_INSIDE = 2, RIDER_SUIT = 4; // flags: casts a shadow; is behind glass (never the most detailed model); wears the riding suit
const RIDER_SHADOW_R = 55, STRIDE = 13;
// The list the traffic fills each frame. It can be used before the models have loaded (nothing is drawn until then).
//   riders.begin(); riders.add(x, y, z, heading, lean, pose, seed, dist, helmet, flags); ...      or      riders.set([{ x, y, z, heading, lean, pose, seed, dist, helmet, flags, avatar, tint, scale }, ...])
// (x, y, z): the seat point in the world, the top of the cushion under the person (vehicles.js `anchors.seat` for whoever steers).
// heading: as for people, 0 faces +z. lean: the vehicle's roll (radians). pose: a name from POSES. seed: any number that stays with
// the vehicle seat (a whole number): it decides who sits there (model, clothes tint, helmet colour), so nobody changes between frames.
// dist: metres from the eye. helmet: 0 none, 1 one whose colour comes from the seed, 2.. a given colour.
// flags: RIDER_SHADOW | RIDER_INSIDE | RIDER_SUIT, added together. RIDER_SUIT draws a motorcyclist in full riding gear: black
// leather jacket and trousers, gloves with gauntlet cuffs, boots, knee, elbow and shoulder armour and a full-face helmet with a
// dark visor (see FRAG_SUIT above and pipeline/people/suit.mjs). He is always the same man (the avatar converted with
// `suit: true`, Male_Adult_04), whatever the seed, `avatar` and `tint` say; `helmet` 2.. still picks the shell's colour
// (0 and 1: black). The player's rider:   riders.add(x, y, z, heading, lean, 'moto', 9001, dist, 1, RIDER_SHADOW | RIDER_SUIT)
function makeRiders() {
  let buf = new Float32Array(192 * STRIDE), n = 0; const ix = new Map(POSES.map((p, i) => [p, i]));
  const r = { poses: POSES, count: 0, drawn: 0, tris: 0, shadowTris: 0, enabled: true,
    begin() { n = 0; },
    add(x, y, z, heading, lean, pose, seed, dist, helmet = 0, flags = RIDER_SHADOW, avatar = -1, tint = -2, scale = 1) {
      const p = ix.get(pose); if (p === undefined) return; if ((n + 1) * STRIDE > buf.length) { const b = new Float32Array(buf.length * 2); b.set(buf); buf = b; }
      const o = n++ * STRIDE; buf[o] = x; buf[o + 1] = y; buf[o + 2] = z; buf[o + 3] = heading; buf[o + 4] = lean; buf[o + 5] = p; buf[o + 6] = seed; buf[o + 7] = dist; buf[o + 8] = helmet; buf[o + 9] = flags; buf[o + 10] = avatar; buf[o + 11] = tint; buf[o + 12] = scale; },
    set(list) { n = 0; for (const e of list) r.add(e.x, e.y, e.z, e.heading || 0, e.lean || 0, e.pose, e.seed || 0, e.dist || 0, e.helmet || 0, e.flags ?? RIDER_SHADOW, e.avatar ?? -1, e.tint ?? -2, e.scale || 1); },
    get length() { return n; }, get data() { return buf; },
  };
  return r;
}
// who sits in a seat, from its seed: auto drivers are men in a light shirt that takes the khaki of the uniform
function seatPicker(avs) {
  const men = avs.filter((a) => a.sex === 'm'), women = avs.filter((a) => a.sex === 'f'), light = men.filter((a) => /Business_Male_06|Male_Adult_08|Male_Adult_14|Male_Adult_15/.test(a.name));
  return (pose, seed) => { const m = hash(seed * 7 + 1) < POSE_MEN[pose]; let pool = m ? men : women; if (pose === 2 && light.length) pool = light; if (!pool.length) pool = avs; return pool[Math.floor(hash(seed * 13 + 5) * pool.length) % pool.length]; };
}
const TURN_GAP = 0.4;       // a walker comes back along its street on a line this far beside the one it went out on
const LEAD = 1.2;           // metres ahead along its line that a walker heads for
const BODY = 0.27;         // how wide a person is to the bicycle

// buildPeople({ scene, roads, city, uniforms }) -> { update(dt, bike), hits(x, z, r), total, visible, crowd, ready }
// The result can be used at once (it draws nobody until the models have arrived) and it can be awaited:
// `await buildPeople(...)` resolves, with the same functions, when the models are in. It never rejects.
export function buildPeople(opts) {
  let live = NOBODY; const riders = makeRiders(); const stops = new Set(); /* the bus stops of the tiles that are there now */
  const api = { riders, addStops(bs, salt) { const h = { bs, salt, mine: live.addStops ? live.addStops(bs, salt) : null }; stops.add(h); return h; }, removeStops(h) { if (stops.delete(h) && h.mine && live.removeStops) live.removeStops(h.mine); }, update(dt, bike) { live.update(dt, bike); }, hits(x, z, r) { return live.hits(x, z, r); }, get total() { return live.total; }, get visible() { return live.visible; }, get crowd() { return live.crowd; }, get spots() { return live.spots; }, get steered() { return live.steered; }, get lines() { return live.lines; } };
  const ready = start(opts, riders).then((l) => { live = l; if (l.addStops) for (const h of stops) h.mine = l.addStops(h.bs, h.salt); return api; }, (e) => { console.warn('people: not loaded (' + e.message + ')'); return api; });
  const handle = Object.create(api); handle.ready = ready; handle.then = (ok, no) => ready.then(ok, no); return handle;
}

async function start({ scene, roads, city, uniforms, W }, riders) {
  const crowd = await loadCrowd({ scene, uniforms }); const avs = crowd.avatars; if (!avs.length) return NOBODY;
  // who a given id is: model, height, build. Men and women alternate through the hash so the street is mixed.
  const men = avs.filter((a) => a.sex === 'm'), women = avs.filter((a) => a.sex === 'f');
  const who = (id) => { const pool = (hash(id * 29 + 7) < 0.5 ? men : women); const l = pool.length ? pool : avs; const av = l[Math.floor(hash(id * 53 + 3) * l.length) % l.length]; return { av, scale: (av.sex === 'm' ? 0.92 : 0.9) * (0.93 + hash(id * 31) * 0.13), wide: 0.965 + hash(id * 41) * 0.08, tint: Math.floor(hash(id * 43 + 11) * TINTS.length) }; }; // the models stand 1.80 m (men) and 1.74 m (women); this brings them to about 1.54-1.77 m and 1.45-1.66 m
  const slowWalk = (av) => av.walks.reduce((a, b) => (b.speed < a.speed ? b : a), av.walks[0]);
  const idleOf = (av, id) => { const h = hash(id * 61 + 5); return av.clips[h < 0.4 ? 'phone' : h < 0.7 ? 'look' : 'idle'] || av.idles[0] || av.meta.clips[0]; };

  // walkers per street. A line along a street is used only if it clears every building; one that does not is moved in towards the kerb, and dropped if nothing clears.
  const solid = W ? makeSolid(W) : null, Q = {}, clearMemo = new Map(); let moved = 0, dropped = 0;
  const spotClear = (r, s, off) => { if (!solid) return true; roads.at(r, s, off, Q); return !solid.inBuilding(Q.x, Q.z) && !solid.inBuilding(Q.x + Q.dz * 0.3 * Math.sign(off || 1), Q.z - Q.dx * 0.3 * Math.sign(off || 1)); };
  const lineClear = (r, off) => { if (!solid) return true; const k = r.i * 64 + Math.round(off * 4) + 32; let v = clearMemo.get(k); if (v === undefined) { v = true; for (let q = 2; q < r.len - 1; q += 3) if (!spotClear(r, q, off)) { v = false; break; } clearMemo.set(k, v); } return v; };
  /* a street's walkers are worked out the first time the rider comes near it (the city arrives in tiles, so there is no list of every street) */
  const byRoad = new WeakMap(); let total = 0;
  const walkersOf = (r) => { let l = byRoad.get(r); if (l !== undefined) return l; byRoad.set(r, null); if (r.h) return null; /* nobody walks on a flyover */ const ped = r.k === 6 || r.sett; if (!ped && !(r.sw > 0.9 && r.k <= 3)) return null; if (r.len < 20) return null; const per100 = ped ? 16 : r.k <= 1 ? 5 : r.k === 2 ? 3 : 1.3; const n = Math.floor((r.len / 100) * per100 + hash(r.i * 5 + 1)); if (!n) return null; l = [];
    for (let i = 0; i < n; i++) { const id = r.i * 37 + i; const h = hash(id * 3 + 2); const side = hash(id) < 0.5 ? 1 : -1; const inStreet = ped && hash(id * 7) < 0.45 && !(h < 0.14 && r.k <= 3); /* nobody stands still in a street that carries cars */ let off = inStreet ? (hash(id * 11) - 0.5) * (r.w - 1.2) : side * (r.w / 2 + Math.max(0.7, Math.min(r.sw, 3) * (0.3 + hash(id * 13) * 0.45))); const standing = h < 0.14;
      { const s0 = hash(id * 5 + 3) * r.len, sg = Math.sign(off) || 1, tries = inStreet ? [off, off * 0.5, 0] : [off, sg * (r.w / 2 + 0.7), sg * (r.w / 2 + 0.35), sg * (r.w / 2 - 0.6)]; let pick = null; for (const t of tries) if (standing ? spotClear(r, s0, t) : lineClear(r, t)) { pick = t; break; } if (pick === null) { dropped++; continue; } if (pick !== off) { moved++; off = pick; } }
      const p = who(id); const w = { id, off, av: p.av, scale: p.scale, wide: p.wide, tint: p.tint, turn: hash(id * 23) * 6.28, ph: hash(id * 47) * 60 };
      w.idle = idleOf(p.av, id);
      if (standing) { w.sp = 0; w.clip = idleOf(p.av, id); w.rate = 0.9 + hash(id * 67) * 0.2; w.s0 = hash(id * 5 + 3) * r.len; w.walk = slowWalk(p.av); w.wsp = Math.min(1.05, w.walk.speed * w.scale); } // the walk is for stepping out of the way
      else { const walks = p.av.walks; w.clip = walks[Math.floor(hash(id * 17) * walks.length) % walks.length]; w.rate = 0.92 + hash(id * 19) * 0.16; w.sp = w.clip.speed * w.rate * w.scale; // metres a second: what the clip covers, at this playback rate and body size
        w.walk = w.clip; w.f0 = hash(id * 5 + 3); // where round its loop it starts. It comes back on a line TURN_GAP nearer the middle of the footpath (or either way in a walking street)
        w.bend = inStreet ? (hash(id * 71) < 0.5 ? 1 : -1) : (Math.abs(off) - r.w / 2 > 0.95 ? -Math.sign(off) : Math.sign(off)); }
      l.push(w); } byRoad.set(r, l); total += l.length; return l; };
  // a few people waiting at each bus stop, turned towards the road
  let waiting = []; const addStops = (bs, salt = 0) => { const mine = []; for (let i = 0; i < bs.length; i += 2) { const n = 1 + Math.floor(hash(i * 3 + 9 + salt) * 4); const near = roads.nearest(bs[i], bs[i + 1], 30, (r) => r.k <= 3);
    for (let j = 0; j < n; j++) { const id = 900000 + (salt % 9973) * 640 + i * 5 + j; let x = bs[i] + (hash(i + j * 7) - 0.5) * 4.5, z = bs[i + 1] + (hash(i + j * 11) - 0.5) * 2.2; if (solid && solid.hit(x, z, 0.3)) { let ok = false; if (near) for (let q = 1; q <= 8 && !ok; q++) { const d = Math.hypot(near.px - x, near.pz - z) || 1, nx = x + ((near.px - x) / d) * 0.6, nz = z + ((near.pz - z) / d) * 0.6; x = nx; z = nz; ok = !solid.hit(x, z, 0.3); } if (!ok) { dropped++; continue; } moved++; } const p = who(id); const a = near ? Math.atan2(near.px - x, near.pz - z) + (hash(i + j * 13) - 0.5) * 1.5 : hash(i + j * 13) * 6.28; const walk = slowWalk(p.av); mine.push({ hx: x, hz: z, hdx: Math.sin(a), hdz: Math.cos(a), turn: a, off: 0, sp: 0, id, av: p.av, scale: p.scale, wide: p.wide, tint: p.tint, clip: idleOf(p.av, id), rate: 0.9 + hash(id * 67) * 0.2, ph: hash(id * 47) * 60, walk, wsp: Math.min(1.05, walk.speed * p.scale) }); } } for (const w of mine) waiting.push(w); return mine; };
  const removeStops = (mine) => { const gone = new Set(mine); waiting = waiting.filter((w) => !gone.has(w)); };
  addStops((city && city.things && city.things.busstop) || []);

  const P = { x: 0, z: 0, dx: 0, dz: 0, i: 0 }, tmp = [], seen = new Set(); const R = 115; let spots = new Float32Array(512), nSpots = 0;
  const place = (w, clip, x, y, z, a, d2, phase, rate) => { if (!crowd.add(w.av, clip, x, y, z, a, w.scale, w.wide, phase, rate, Math.sqrt(d2), w.tint)) return; if (nSpots * 2 + 2 > spots.length) { const s = new Float32Array(spots.length * 2); s.set(spots); spots = s; } spots[nSpots * 2] = x; spots[nSpots * 2 + 1] = z; nSpots++; };
  // ---------- the line a walker keeps to ----------
  // Out along the street on its own line and back on one TURN_GAP beside it, as one closed loop of points with the distance
  // round it. The points follow along(), so the line rounds each bend of the street; where the street bends towards the
  // walker's side the offset line would double back on itself, and those points are left out (the corner is then walked as
  // an arc by step()). Made the first time the walker is needed and dropped again when its street has been out of range a while.
  const lineOf = (r, o, out) => { const cum = r.cum, last = cum.length - 1, s0 = 2, s1 = Math.max(3, r.len - 2), n0 = out.length; let px = 0, pz = 0;
    const put = (s) => { if (s < s0 || s > s1) return; along(r, s, o, P); if (out.length > n0 && (P.x - px) * P.dx + (P.z - pz) * P.dz < 0.05) return; out.push(P.x, P.z); px = P.x; pz = P.z; };
    put(s0); for (let i = 1; i <= last; i++) { const a = cum[i - 1], b = cum[i], m = Math.min(SOFT, (b - a) / 2); put(a + m / 3); put(a + (m * 2) / 3); put(a + m); put(b - m); put(b - (m * 2) / 3); put(b - m / 3); put(b); } put(s1); };
  const pathed = [];
  const pathOf = (r, w) => { const a = [], b = []; lineOf(r, w.off, a); lineOf(r, w.off + w.bend * TURN_GAP, b); const n = (a.length + b.length) / 2, p = new Float32Array(n * 2), cum = new Float32Array(n + 1); p.set(a); for (let i = b.length - 2, j = a.length; i >= 0; i -= 2, j += 2) { p[j] = b[i]; p[j + 1] = b[i + 1]; }
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; cum[i + 1] = cum[i] + Math.hypot(p[j * 2] - p[i * 2], p[j * 2 + 1] - p[i * 2 + 1]); } pathed.push(w); return { p, cum, n, out: cum[a.length / 2 - 1], lap: cum[n] || 1 }; };
  // the point u metres round the loop and the way the line runs there; i: a guess at which stretch it is on
  const onPath = (pa, u, i, o) => { const c = pa.cum, n = pa.n, p = pa.p; u %= pa.lap; if (u < 0) u += pa.lap; if (!(i >= 0 && i < n)) i = 0; while (i < n - 1 && c[i + 1] <= u) i++; while (i > 0 && c[i] > u) i--;
    const j = (i + 1) % n, ax = p[i * 2], az = p[i * 2 + 1], dx = p[j * 2] - ax, dz = p[j * 2 + 1] - az, dl = Math.hypot(dx, dz) || 1, t = (u - c[i]) / (c[i + 1] - c[i] || 1); o.x = ax + dx * t; o.z = az + dz * t; o.dx = dx / dl; o.dz = dz / dl; o.i = i; return o; };

  // ---------- what is in the way ----------
  // Whatever is in the next few steps (parked and moving vehicles, the player, poles, carts, tree trunks) is reduced to
  // boxes in the walker's own frame: `f` metres along its line from the point beside it, `l` metres to its left. sense()
  // fills them and returns how far to the side of its line the walker should be to get past (0: on its line). It does not
  // move anybody: step() walks there. Only those near enough to be seen clearly do this.
  const LOOK = 2.5, ROOM = 0.31, EDGE = 0.05, TOL = 0.09, MAXI = 40, NEAR = 85, SIDE = 2.1;
  const iLo = new Float32Array(MAXI), iHi = new Float32Array(MAXI), iF = new Float32Array(MAXI), iB = new Float32Array(MAXI); let nI = 0, frame = 0, nSteered = 0, nHeld = 0;
  let sx = 0, sz = 0, sfx = 0, sfz = 0, slx = 0, slz = 0, look = LOOK;
  const span = (f, l, ef, el) => { if (f + ef < -0.3 || f - ef > look || nI >= MAXI) return; iLo[nI] = l - el - ROOM; iHi[nI] = l + el + ROOM; iF[nI] = f - ef; iB[nI] = f + ef; nI++; };
  const box = (x, z, a, hl, hw, v) => { let dx = x - sx, dz = z - sz; if (dx > 10 || dx < -10 || dz > 10 || dz < -10) return; if (v > 0.3) { const e = Math.min(5, v * 0.9); dx += Math.sin(a) * e; dz += Math.cos(a) * e; hl += e; } // a moving one also takes the ground it is about to cover
    span(dx * sfx + dz * sfz, dx * slx + dz * slz, reach(a, hl, hw, sfx, sfz), reach(a, hl, hw, slx, slz)); };
  const blockedAt = (v) => { for (let i = 0; i < nI; i++) if (v > iLo[i] && v < iHi[i]) return i; return -1; };
  const within = (a, l) => { for (let i = 0; i < nI; i++) if (l > iLo[i] + TOL && l < iHi[i] - TOL && a > iF[i] && a < iB[i]) return true; return false; }; // standing in something (in the frame sense() set up)
  // Someone who has only just come into view, or is a long way off, and turns out to be standing in a parked car (their
  // line runs through it and nothing was known of the car until now) is put beside it at once; close by and in view they
  // would turn and walk out of it instead.
  const FRESH = 0.7, FAR2 = 45 * 45;
  const walled = (v) => solid && (solid.inBuilding(sx + slx * v, sz + slz * v) || solid.inBuilding(sx + slx * v + sfx * 0.8, sz + slz * v + sfz * 0.8));
  // (x, z): the point on the walker's line beside it; (fx, fz): the way the line runs; lat: how far to the left of that point the walker is now
  function sense(w, x, z, fx, fz, lat, reachAhead, dt, bike) {
    sx = x; sz = z; sfx = fx; sfz = fz; slx = fz; slz = -fx; look = reachAhead; nI = 0;
    if (w.ghost > 0) { w.ghost -= dt; return 0; } // walking on regardless, back to its own line
    const T = W && W.traffic; if (T) { for (const c of T.active) box(c.x, c.z, c.a, c.halfL, c.halfW, c.v); for (const q of T.nearParked) box(q.x, q.z, q.a, q.hl, q.hw, 0); }
    if (bike && bike.h !== undefined) box(bike.x, bike.z, Math.PI - bike.h, bike.halfL || 0.92, bike.halfW || 0.36, Math.max(0, bike.v));
    if (W && W.clutter) for (const o of W.clutter.solids.at(x + fx * 0.8, z + fz * 0.8)) { if (o.ax === undefined) span((o.x - x) * fx + (o.z - z) * fz, (o.x - x) * slx + (o.z - z) * slz, o.r, o.r); else { const a = Math.atan2(o.bx - o.ax, o.bz - o.az), hl = Math.hypot(o.bx - o.ax, o.bz - o.az) / 2 + o.r, cx = (o.ax + o.bx) / 2 - x, cz = (o.az + o.bz) / 2 - z; span(cx * fx + cz * fz, cx * slx + cz * slz, reach(a, hl, o.r, fx, fz), reach(a, hl, o.r, slx, slz)); } }
    if (W && W.trees) for (const t of W.trees.grid.at(x, z)) span((t.x - x) * fx + (t.z - z) * fz, (t.x - x) * slx + (t.z - z) * slz, t.r, t.r);
    let target = 0;
    if (nI && blockedAt(0) >= 0) { let hi = 0, lo = 0, i; for (let k = 0; k < 8 && (i = blockedAt(hi)) >= 0; k++) hi = iHi[i] + EDGE; for (let k = 0; k < 8 && (i = blockedAt(lo)) >= 0; k++) lo = iLo[i] - EDGE;
      const okH = hi < SIDE && blockedAt(hi) < 0 && !walled(hi), okL = lo > -SIDE && blockedAt(lo) < 0 && !walled(lo);
      if (okH && okL) target = Math.abs(lat) > 0.08 ? (lat > 0 ? hi : lo) : (hi < -lo ? hi : lo); else target = okH ? hi : okL ? lo : lat; }
    if (Math.abs(lat) > 0.45 && walled(lat)) { w.ghost = 3; nI = 0; return 0; } // the way round has closed (a wall): go back to its own line
    if (nI) nSteered++; return target;
  }

  // ---------- one step ----------
  // Everyone on foot has a place (w.x, w.z), a heading w.h and a speed w.v of their own, and is only ever moved the way
  // they face. Each frame the body turns towards where it wants to be, no faster than a person turns while walking
  // (about 125 to 170 degrees a second, less the faster it walks, eased in and out), and then steps forward. So a change
  // of direction is walked as an arc, a step to the side is a turn and a few steps, and the body never faces one way while
  // going another. It slows into a sharp turn, slows down for what is in front of it and stands, and picks up speed
  // again gradually. The walk cycle (w.cyc, seconds into the clip) advances with the ground actually covered, plus a
  // little for turning on the spot, so the feet do not skate at any speed.
  // (fx, fz): the way its line runs; (a, l): where it is in the frame sense() set up; (af, al): where it wants to be in
  // that frame; vmax: its walking speed; arrive: it is going to that point to stand there. Returns true while it is being kept waiting.
  const ACC = 1.6, DEC = 3.4;
  function step(w, fx, fz, a, l, af, al, vmax, arrive, dt) {
    const hf = Math.atan2(fx, fz), th = wrapPi(w.h - hf), c = Math.cos(th), s = Math.sin(th); let gf = af - a; const gl = al - l, dist = Math.hypot(gf, gl); let vd = vmax, want = w.h, held = false;
    if (arrive && dist < (w.v > 0.05 ? 0.1 : 0.15)) vd = 0; // there: stand
    else { if (!arrive && nI) { let near = 9; for (let i = 0; i < nI; i++) if (l > iLo[i] && l < iHi[i] && iB[i] > a - 0.1 && iF[i] < near) near = iF[i]; if (near < 9) gf = clamp(near - a - 0.35, 0.15, gf); } // close behind something: more to the side than forward
      want = hf + Math.atan2(gl, gf); }
    const err = wrapPi(want - w.h), ae = Math.abs(err);
    if (vd) { vd *= clamp(1.25 - ae * 0.7, 0.4, 1); if (arrive) vd = Math.min(vd, Math.sqrt(DEC * dist), ae > 1 ? dist * 1.2 : 9);
      // how far it can go the way it faces before it touches something
      let free = 9, inside = false;
      for (let i = 0; i < nI; i++) { const lo = iLo[i] + TOL, hi = iHi[i] - TOL, f0 = iF[i], f1 = iB[i];
        if (l > lo && l < hi && a > f0 && a < f1) { if (!((al > l ? s : -s) > 0.45)) inside = true; continue; } // touching it already: only a step that leads out is taken
        let t0 = 0, t1 = 9;
        if (Math.abs(c) < 1e-3) { if (a <= f0 || a >= f1) continue; } else { let ta = (f0 - a) / c, tb = (f1 - a) / c; if (ta > tb) { const q = ta; ta = tb; tb = q; } if (ta > t0) t0 = ta; if (tb < t1) t1 = tb; }
        if (Math.abs(s) < 1e-3) { if (l <= lo || l >= hi) continue; } else { let ta = (lo - l) / s, tb = (hi - l) / s; if (ta > tb) { const q = ta; ta = tb; tb = q; } if (ta > t0) t0 = ta; if (tb < t1) t1 = tb; }
        if (t0 <= t1 && t0 < free) free = t0; }
      if (inside) vd = 0; else if (free < 9) vd = Math.min(vd, Math.sqrt(1.6 * DEC * Math.max(0, free - 0.4)));
      held = vd < 0.05; }
    w.v += clamp(vd - w.v, -DEC * dt, ACC * dt); if (w.v < 0.02 && vd === 0) w.v = 0;
    const wmax = clamp(3.4 - 0.6 * w.v, 2.2, 3.0); w.om = clamp(damp(w.om || 0, clamp(err * 6, -wmax, wmax), 14, dt), -wmax, wmax); if (ae < 0.002 && Math.abs(w.om) < 0.01) w.om = 0; w.h = wrapPi(w.h + w.om * dt);
    const d = w.v * dt, nx = w.x + Math.sin(w.h) * d, nz = w.z + Math.cos(w.h) * d; let moved = d;
    // never into a wall: it stands and keeps turning towards its line (and if its own line is what runs through the wall, it is let through after a moment)
    if (w.pass > 0) w.pass -= dt; if (d > 0 && solid && !(w.pass > 0) && solid.inBuilding(nx, nz)) { w.v = 0; moved = 0; if ((w.stuck = (w.stuck || 0) + dt) > 1.5) { w.stuck = 0; w.pass = 3; } } else { w.x = nx; w.z = nz; }
    const k = w.walk.speed * w.scale || 1; w.cyc = ((w.cyc || 0) + (moved + (w.v < 0.9 ? Math.abs(w.om) * dt * 0.12 * (1 - w.v / 0.9) : 0)) / k) % (w.walk.frames / w.walk.fps);
    w.still = w.v < 0.03 && Math.abs(w.om) < 0.3 ? (w.still || 0) + dt : 0;
    return held;
  }
  // someone who stands in one spot (w.hx, w.hz), the street running (dx, dz) past them: they step aside for a vehicle and come back
  function stand(w, dx, dz, half, road, dt, bike, sensing) {
    const fresh = w.seen !== frame - 1; if (fresh) { w.x = w.hx; w.z = w.hz; w.h = w.turn; w.v = 0; w.om = 0; w.goal = 0; w.calm = 0; w.still = 9; w.ghost = 0; w.pass = 0; w.yy = undefined; w.fresh = FRESH; }
    const ex = w.x - bikeX, ez = w.z - bikeZ, d2 = ex * ex + ez * ez; if (d2 > R * R) return; w.seen = frame; const lx = dz, lz = -dx, rx = w.x - w.hx, rz = w.z - w.hz, a = rx * dx + rz * dz; let l = rx * lx + rz * lz, busy = false;
    if (d2 < NEAR * NEAR && sensing) { const tg = sense(w, w.hx, w.hz, dx, dz, l, 0.45, dt, bike);
      if (nI && (w.fresh > 0 || d2 > FAR2) && tg !== l && within(a, l) && !within(a, tg)) { w.x += lx * (tg - l); w.z += lz * (tg - l); l = tg; }
      if (tg !== 0) { w.goal = tg; w.calm = 0; } else if (w.goal !== 0 && (w.calm += dt) > 1.5) w.goal = 0; // back to their spot once it has been clear for a moment
      if (w.v > 0 || Math.hypot(a, w.goal - l) > 0.15) { busy = true; if (step(w, dx, dz, a, l, 0, w.goal, w.wsp, true, dt)) nHeld++; } }
    if (!busy) w.still = (w.still || 0) + dt; if (w.fresh > 0) w.fresh -= dt;
    const y = Math.abs(w.off + l) < half ? road : KERB; w.yy = w.yy === undefined ? y : damp(w.yy, y, 12, dt); const idle = w.still > 0.4; place(w, idle ? w.clip : w.walk, w.x, w.yy, w.z, w.h, d2, idle ? w.ph : w.cyc, idle ? w.rate : 0);
  }
  const spotsRef = { d: spots, n: 0 }, steered = { n: 0, held: 0 }; let bikeX = 0, bikeZ = 0;
  function update(dt, bike) {
    crowd.begin(Math.round(bike.x / 64) * 64, Math.round(bike.z / 64) * 64); nSpots = 0; const t = uniforms.uTime.value; seen.clear(); frame++; nSteered = 0; nHeld = 0; const N2 = NEAR * NEAR, R2 = R * R, sensing = !steered.off; bikeX = bike.x; bikeZ = bike.z;
    for (const it of roads.grid.near(bike.x, bike.z, R, tmp)) { const r = it.r; if (seen.has(r)) continue; seen.add(r); const l = walkersOf(r); if (!l) continue; const half = r.w / 2, road = r.sett ? 0.012 : 0;
      for (const w of l) {
        if (!w.sp) { if (w.hx === undefined) { along(r, w.s0, w.off, P); w.hx = P.x; w.hz = P.z; w.hdx = P.dx; w.hdz = P.dz; } stand(w, w.hdx, w.hdz, half, road, dt, bike, sensing); continue; }
        // a walker: the point it heads for runs round its loop, and is kept LEAD metres ahead of wherever the walker has got to
        const pa = w.path || (w.path = pathOf(r, w)), ref = w.f0 * pa.lap + w.sp * t + LEAD; w.used = frame; let d2;
        if (w.seen !== frame - 1) { // not on screen a moment ago: where its clock puts it (less whatever it lost waiting when last seen)
          w.c = ref - (w.du || 0); onPath(pa, w.c - LEAD, w.ci, P); const ex = P.x - bike.x, ez = P.z - bike.z; d2 = ex * ex + ez * ez; if (d2 > R2) continue;
          w.x = P.x; w.z = P.z; w.h = Math.atan2(P.dx, P.dz); w.v = w.sp; w.om = 0; w.still = 0; w.wait = 0; w.ghost = 0; w.stuck = 0; w.pass = 0; w.yy = undefined; w.fresh = FRESH; }
        else { const ex = w.x - bike.x, ez = w.z - bike.z; d2 = ex * ex + ez * ez; if (d2 > R2) continue; }
        w.seen = frame; let gap = 0;
        for (let k = 0; k < 48; k++) { onPath(pa, w.c, w.ci, P); w.ci = P.i; gap = (P.x - w.x) * P.dx + (P.z - w.z) * P.dz; if (gap >= LEAD - 0.005) break; w.c += clamp(LEAD - gap, 0.03, 0.3); }
        w.du = ref - w.c;
        const lx = P.dz, lz = -P.dx; let lat = (w.x - P.x) * lx + (w.z - P.z) * lz, tg = 0; nI = 0;
        if (d2 < N2 && sensing) { tg = sense(w, w.x - lx * lat, w.z - lz * lat, P.dx, P.dz, lat, LOOK, dt, bike);
          if (nI && (w.fresh > 0 || d2 > FAR2) && tg !== lat && within(0, lat) && !within(0, tg)) { w.x += lx * (tg - lat); w.z += lz * (tg - lat); lat = tg; } }
        if (w.fresh > 0) w.fresh -= dt;
        const held = step(w, P.dx, P.dz, 0, lat, clamp(gap, 0.3, LEAD), tg, w.sp, false, dt);
        // kept waiting: after a long wait it walks on, so nobody is left standing for good
        if (held) { nHeld++; w.wait = (w.wait || 0) + dt; if (w.wait > 5) { w.wait = 0; w.ghost = 4; } } else w.wait = 0;
        const c = ((w.c % pa.lap) + pa.lap) % pa.lap, off = c > pa.out ? w.off + w.bend * TURN_GAP - lat : w.off + lat, y = Math.abs(off) < half ? road : KERB; w.yy = w.yy === undefined ? y : damp(w.yy, y, 12, dt);
        const idle = w.still > 0.5; place(w, idle ? w.idle : w.clip, w.x, w.yy, w.z, w.h, d2, idle ? w.ph : w.cyc, idle ? w.rate : 0);
      } }
    for (const w of waiting) stand(w, w.hdx, w.hdz, 0, 0, dt, bike, sensing);
    // the lines of walkers whose streets have been out of range for half a minute are dropped
    if (frame % 600 === 0 && pathed.length > 400) { let n = 0; for (const w of pathed) { if (w.used > frame - 900) pathed[n++] = w; else w.path = null; } pathed.length = n; }
    seatRiders();
    crowd.end(); spotsRef.d = spots; spotsRef.n = nSpots; steered.n = nSteered; steered.held = nHeld;
  }
  // whoever the traffic listed this frame, through the same meshes
  const sitter = seatPicker(avs);
  function seatRiders() {
    const b = riders.data, n = riders.enabled ? riders.length : 0; let drawn = 0, tris = 0, sh = 0; riders.count = n;
    for (let i = 0; i < n; i++) { const o = i * STRIDE, pose = b[o + 5], seed = b[o + 6], dist = b[o + 7], flags = b[o + 9], suit = (flags & RIDER_SUIT) !== 0 && crowd.suited; const av = suit || (b[o + 10] >= 0 ? avs[b[o + 10] % avs.length] : sitter(pose, seed)), clip = av.clips[POSES[pose]]; if (!clip) continue;
      const tint = b[o + 11], scale = b[o + 12] || 1; let helm = b[o + 8]; if (suit) helm = 16 + (helm >= 2 ? helm : 1); else if (helm === 1) { const h = hash(seed * 3 + 9); helm = h < 0.5 ? 1 : 2 + Math.floor((h - 0.5) * 2 * (HELMETS - 1)); }
      const shadow = (flags & RIDER_SHADOW) !== 0 && dist < RIDER_SHADOW_R;
      const li = crowd.seat(av, clip, b[o], b[o + 1], b[o + 2], b[o + 3], b[o + 4], scale, hash(seed * 19 + 2) * 20, dist, pose === 2 ? -1 : tint < -1.5 ? Math.floor(hash(seed * 17 + 3) * TINTS.length) : tint, helm, flags & RIDER_INSIDE ? 1 : 0, shadow);
      if (li >= 0) { drawn++; tris += av.meta.tris[li]; if (shadow && crowd.shadows) sh += av.meta.tris[2]; } }
    riders.drawn = drawn; riders.tris = tris; riders.shadowTris = sh;
  }
  // true when a circle of radius r at (x, z) touches someone who is on screen now
  const hits = (x, z, r) => { const rr = (r + BODY) * (r + BODY); for (let i = 0; i < nSpots; i++) { const dx = spots[i * 2] - x, dz = spots[i * 2 + 1] - z; if (dx * dx + dz * dz < rr) return true; } return false; };
  return { update, get total() { return total + waiting.length; }, addStops, removeStops, hits, crowd, spots: spotsRef, steered, lines: { moved, dropped }, get visible() { return nSpots; } };
}
