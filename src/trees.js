import { THREE, Grid, MultiGrid, hash, run } from './core.js';

// Trees are Poly Haven photo-scanned trees (CC0), cut down for the game by pipeline/trees/convert.mjs into public/trees/:
// the scanned trunk and main branches, and the crown as cards that each carry a photographed cluster of the scan's own leaves.
//   level 0  about 25-40 thousand triangles, the nearest few trees
//   level 1  about 5 thousand, out to about 110 m (also what near trees cast as their shadow)
//   beyond   three crossed pictures of the same scan (two sides and from above), all trees in one draw call
// Which tree gets which level is decided each frame around the camera, with a short dithered cross-fade between levels.
const BASE = '/trees/';
export const TREE_LOD = { r0: 34, r1: 112, max0: 9, tri0: 250000, tri1: 290000, shadowNear: 42, maxShadowOnly: 36, fade: 0.45 };

const loader = new THREE.TextureLoader();
const loadTex = async (file, srgb, aniso = 4) => { const t = await loader.loadAsync(BASE + file); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; return t; };

const NOISE = 'float treeIgn(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }\n';
// wind: the crown leans and returns slowly, each leaf cluster flutters a little; the trunk stays still
const WIND = /* glsl */`
uniform float uTime; attribute vec4 aAux;
vec3 treeWind(vec3 p, vec4 aux, vec3 ip) {
  float w = aux.y, kind = aux.z * 255.0; if (kind > 0.5 && kind < 1.5) return p;
  float ph = ip.x * 0.31 + ip.z * 0.17, t = uTime, gust = 0.6 + 0.4 * sin(t * 0.23 + ph * 0.5);
  vec2 sway = vec2(sin(t * 0.83 + ph) + 0.45 * sin(t * 1.9 + ph * 1.7 + p.y * 0.35), cos(t * 0.71 + ph * 0.6) + 0.45 * sin(t * 1.6 + ph + p.x * 0.3));
  p.xz += sway * (0.085 * w * w) * gust;
  if (kind < 0.5) { float f = aux.w * 6.2832; p += vec3(sin(t * 3.3 + f + p.y * 1.7), 0.6 * sin(t * 2.7 + f * 1.9), cos(t * 3.0 + f + p.x * 1.3)) * (0.02 * (0.35 + w)) * gust; }
  return p;
}
`;
// light that comes through leaves: the side of the crown away from the sun is not black, and leaves between the eye and the sun glow
const through = (isLeaf) => /* glsl */`
void RE_Direct_Tree( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  RE_Direct_Physical( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  if ( ${isLeaf} ) {
    float away = saturate( 0.3 - dot( geometryNormal, directLight.direction ) );
    float toSun = saturate( dot( - geometryViewDir, directLight.direction ) ); toSun = toSun * toSun * toSun;
    reflectedLight.directDiffuse += directLight.color * material.diffuseColor * vec3( 1.0, 1.12, 0.42 ) * ( away * 0.42 + toSun * ( 0.3 + 0.55 * away ) ) * RECIPROCAL_PI * 2.0;
  }
}
#undef RE_Direct
#define RE_Direct RE_Direct_Tree
`;
const FADE = /* glsl */`{ float fd = vFade; if ( fd < 0.999 && fd > -0.999 ) { float n = treeIgn( gl_FragCoord.xy ); if ( fd >= 0.0 ? n >= fd : n < 1.0 + fd ) discard; } }`;

function treeMaterial(t, uniforms) {
  const mat = new THREE.MeshStandardMaterial({ map: t.leaf, normalMap: t.leafN, side: THREE.DoubleSide, alphaTest: 0.5, alphaToCoverage: true, roughness: 0.6, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uTime: uniforms.uTime, uAlpha: { value: t.alpha }, uBark: { value: t.bark }, uBarkN: { value: t.barkN }, uTwig: { value: t.twig || t.bark } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + WIND + 'attribute vec4 aInst; varying float vKind; varying float vAO; varying vec3 vTint; varying float vFade;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          transformed = treeWind( transformed, aAux, ( modelMatrix * vec4( instanceMatrix[3].xyz, 1.0 ) ).xyz ); vTint = aInst.rgb; vFade = aInst.a;
        #else
          vTint = vec3( 1.0 ); vFade = 1.0;
        #endif
        vKind = aAux.z * 255.0; vAO = aAux.x;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uAlpha, uBark, uBarkN, uTwig; varying float vKind; varying float vAO; varying vec3 vTint; varying float vFade;\n' + NOISE)
      .replace('#include <map_fragment>', /* glsl */`
        { vec3 lc = texture2D( map, vMapUv ).rgb; float la = texture2D( uAlpha, vMapUv ).g; vec3 bc = texture2D( uBark, vMapUv ).rgb, tc = texture2D( uTwig, vMapUv ).rgb;
          if ( vKind < 0.5 ) { vec3 l2 = lc * vTint; float lg = dot( l2, vec3( 0.3, 0.6, 0.1 ) ); diffuseColor.rgb *= max( mix( vec3( lg ), l2, 1.4 ), 0.0 ) * 0.7; diffuseColor.a = la; }
          else { diffuseColor.rgb *= ( vKind < 1.5 ? bc : tc ) * ( 0.6 + 0.4 * dot( vTint, vec3( 0.3333 ) ) ); diffuseColor.a = 1.0; } }`)
      .replace('#include <alphatest_fragment>', /* glsl */`
        { float a = 1.0;
          if ( vKind < 0.5 ) { vec2 tx = vMapUv * 2048.0; float lod = max( 0.0, 0.5 * log2( max( dot( dFdx( tx ), dFdx( tx ) ), dot( dFdy( tx ), dFdy( tx ) ) ) ) );
            a = diffuseColor.a * ( 1.0 + 0.25 * lod );            // leaves keep their cover as the picture gets small
            a = clamp( ( a - 0.5 ) / max( fwidth( a ), 0.0001 ) + 0.5, 0.0, 1.0 ); if ( a <= 0.0 ) discard; }
          diffuseColor.a = a; }
        ${FADE}`)
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', 'if ( vKind > 0.5 ) normal *= faceDirection;'))
      .replace('#include <normal_fragment_maps>', /* glsl */`
        { vec3 ln = texture2D( normalMap, vNormalMapUv ).xyz, bn = texture2D( uBarkN, vNormalMapUv ).xyz;
          vec3 mapN = ( vKind < 0.5 ? ln : ( vKind < 1.5 ? bn : vec3( 0.5, 0.5, 1.0 ) ) ) * 2.0 - 1.0; mapN.xy *= vKind < 0.5 ? 0.85 : 1.3; normal = normalize( tbn * mapN ); }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = vKind < 0.5 ? 0.86 : 0.93;')
      .replace('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + through('vKind < 0.5'))
      // how much sky each part of the crown sees, worked out from the scan: dark inside and underneath, bright on top
      .replace('#include <aomap_fragment>', '{ float ao = vAO; reflectedLight.indirectDiffuse *= ao; reflectedLight.indirectSpecular *= ao * ao; reflectedLight.directDiffuse *= mix( 1.0, ao, 0.8 ); reflectedLight.directSpecular *= ao; }');
  };
  mat.customProgramCacheKey = () => 'scantree';
  // three copies map and alphaTest from the drawn material onto this one when it draws shadows, so the cut-out is read through the map's uv
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: t.leaf, alphaTest: 0.5, side: THREE.DoubleSide });
  depth.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime; sh.uniforms.uAlpha = { value: t.alpha };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + WIND + 'varying float vKind;').replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        transformed = treeWind( transformed, aAux, ( modelMatrix * vec4( instanceMatrix[3].xyz, 1.0 ) ).xyz );
      #endif
      vKind = aAux.z * 255.0;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uAlpha; varying float vKind;').replace('#include <map_fragment>', 'diffuseColor.a = vKind < 0.5 ? texture2D( uAlpha, vMapUv ).g : 1.0;');
  };
  depth.customProgramCacheKey = () => 'scantree-depth';
  return { mat, depth };
}

// two levels in one geometry: the first is drawn, the second is what the first casts as its shadow
function joinGeo(a, b) {
  const na = a.pos.length / 3, nb = b.pos.length / 3, nv = na + nb; const cat = (T, x, y) => { const o = new T(x.length + y.length); o.set(x); o.set(y, x.length); return o; };
  const idx = new (nv > 65535 ? Uint32Array : Uint16Array)(a.idx.length + b.idx.length); idx.set(a.idx); for (let k = 0; k < b.idx.length; k++) idx[a.idx.length + k] = b.idx[k] + na;
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(cat(Float32Array, a.pos, b.pos), 3)); g.setAttribute('normal', new THREE.BufferAttribute(cat(Int8Array, a.nrm, b.nrm), 4, true));
  g.setAttribute('aAux', new THREE.BufferAttribute(cat(Uint8Array, a.aux, b.aux), 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(cat(Float32Array, a.uv, b.uv), 2)); g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.setDrawRange(0, a.idx.length); g.userData = { main: a.idx.length, shadow: b.idx.length }; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 8, 0), 30); return g;
}

let kitPromise = null;
// everything the trees need, loaded once: geometry, textures, materials
export function loadTreeKit(uniforms) {
  if (kitPromise) return kitPromise;
  return (kitPromise = (async () => {
    const index = await (await fetch(BASE + 'index.json')).json();
    const species = await Promise.all(index.species.map(async (meta) => {
      const [buf, leaf, alpha, leafN, bark, barkN, twig] = await Promise.all([fetch(BASE + meta.bin).then((r) => r.arrayBuffer()), loadTex(meta.tex.leaf, true, 8), loadTex(meta.tex.alpha, false, 8), loadTex(meta.tex.leafN, false), loadTex(meta.tex.bark, true, 8), loadTex(meta.tex.barkN, false), meta.tex.twig ? loadTex(meta.tex.twig, true) : null]);
      const L = meta.lods.map((l) => ({ pos: new Float32Array(buf, l.pos, l.verts * 3), nrm: new Int8Array(buf, l.nrm, l.verts * 4), aux: new Uint8Array(buf, l.aux, l.verts * 4), uv: new Float32Array(buf, l.uv, l.verts * 2), idx: l.index32 ? new Uint32Array(buf, l.idx, l.idxCount) : new Uint16Array(buf, l.idx, l.idxCount) }));
      return { meta, geo: [joinGeo(L[0], L[1]), joinGeo(L[1], L[2])], tris: [meta.lods[0].tris, meta.lods[1].tris], ...treeMaterial({ leaf, alpha, leafN, bark, barkN, twig }, uniforms) };
    }));
    const [impC, impA, impN] = await Promise.all([loadTex(index.impostor.color, true, 4), loadTex(index.impostor.alpha, false, 4), loadTex(index.impostor.normal, false, 1)]);
    for (const t of [impC, impA, impN]) t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return { index, species, imp: impostorMaterial(species, impC, impA, impN) };
  })());
}

// far-away trees: two upright pictures crossed and one lying flat at crown height, lit with the normals stored beside them
function impostorMaterial(species, impC, impA, impN) {
  const rects = [], dims = []; for (const s of species) { for (const r of s.meta.imp) rects.push(new THREE.Vector4(...r)); dims.push(new THREE.Vector4(s.meta.reach, s.meta.height, s.meta.topY, 0)); }
  const U = { uImpC: { value: impC }, uImpA: { value: impA }, uImpN: { value: impN }, uRect: { value: rects }, uDim: { value: dims } };
  const VPARS = `attribute float aView; attribute vec2 aImp; uniform vec4 uRect[${rects.length}]; uniform vec4 uDim[${dims.length}]; varying vec2 vIuv; varying vec2 vCS; varying float vFade; varying float vCard;`;
  const VBODY = /* glsl */`
    int si = int( aImp.x + 0.5 ); vec4 dim = uDim[ si ]; vec4 rect = uRect[ si * 3 + int( aView + 0.5 ) ];
    vec3 transformed = aView > 1.5 ? vec3( position.x * dim.x, dim.z, position.z * dim.x ) : vec3( position.x * dim.x, position.y * dim.y, position.z * dim.x );
    if ( aImp.y == 0.0 ) transformed = vec3( 0.0 );
    vIuv = mix( rect.xy, rect.zw, uv ); vFade = aImp.y; vCS = vec2( 1.0, 0.0 ); vCard = 1.0;
    #ifdef USE_INSTANCING
      vCS = instanceMatrix[0].xz / length( instanceMatrix[0].xyz );
      // a picture seen edge-on is only a line: the flat one goes as the view gets level, an upright one as the eye comes round to its edge
      { vec3 toCam = cameraPosition - ( modelMatrix * vec4( instanceMatrix[3].xyz + vec3( 0.0, dim.z * 0.6, 0.0 ), 1.0 ) ).xyz; float len = max( length( toCam ), 0.001 );
        if ( aView > 1.5 ) vCard = smoothstep( 0.2, 0.5, toCam.y / len );
        else { vec3 nW = normalize( ( instanceMatrix * vec4( normal, 0.0 ) ).xyz ); vCard = smoothstep( 0.06, 0.32, abs( dot( nW.xz, toCam.xz ) ) / max( length( toCam.xz ), 0.001 ) ); }
        if ( vCard <= 0.0 ) transformed = vec3( 0.0 ); }
    #endif`;
  const FPARS = 'uniform sampler2D uImpC, uImpA, uImpN; varying vec2 vIuv; varying vec2 vCS; varying float vFade; varying float vCard;\n' + NOISE;
  const ALPHA = /* glsl */`{ float a = texture2D( uImpA, vIuv ).g; a = clamp( ( a - 0.42 ) / max( fwidth( a ), 0.0001 ) + 0.5, 0.0, 1.0 ) * vCard; if ( a <= 0.01 ) discard; diffuseColor.a = a; } ${FADE}`;
  const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, alphaTest: 0.5, alphaToCoverage: true, roughness: 0.88, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + VPARS).replace('#include <begin_vertex>', VBODY);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + FPARS)
      .replace('#include <map_fragment>', '{ vec3 l2 = texture2D( uImpC, vIuv ).rgb; float lg = dot( l2, vec3( 0.3, 0.6, 0.1 ) ); diffuseColor.rgb *= max( mix( vec3( lg ), l2, 1.4 ), 0.0 ) * 0.7; }')
      .replace('#include <alphatest_fragment>', ALPHA)
      .replace('#include <normal_fragment_maps>', '{ vec3 n = texture2D( uImpN, vIuv ).xyz * 2.0 - 1.0; vec3 nW = vec3( vCS.x * n.x - vCS.y * n.z, n.y, vCS.y * n.x + vCS.x * n.z ); normal = normalize( ( viewMatrix * vec4( nW, 0.0 ) ).xyz ); }')
      .replace('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + through('true'));
  };
  mat.customProgramCacheKey = () => 'scantree-far';
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  depth.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + VPARS).replace('#include <begin_vertex>', VBODY);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + FPARS).replace('#include <alphatest_fragment>', 'if ( texture2D( uImpA, vIuv ).g < 0.45 || vFade == 0.0 ) discard;'); };
  depth.customProgramCacheKey = () => 'scantree-far-depth';
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0, 0, 0, 1, 0, 0, -1, 0, 1, -1, 0, 1, 1, -1, 0, 1, 1, 0, 1, 1, 0, -1, -1, 0, -1]), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1]), 2));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
  g.setAttribute('aView', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2]), 1));
  g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 8, 9, 10, 8, 10, 11]);
  return { mat, depth, geo: g };
}

// list: [{ x, y, z, s (scale), vy (extra height factor), yaw, sp (species index), tint: [r, g, b] }]
// The trees come in sets (one per city tile): each set has its own far pictures, and all of them share the detailed models,
// which are handed out each frame to the trees nearest the camera whichever set they are in. addSet / removeSet as tiles come and go.
export function makeTreeSystem(kit, list, uniforms, opt = {}) {
  const C = Object.assign({}, TREE_LOD, opt), S = kit.species;
  const root = new THREE.Group(); root.name = 'trees'; root.userData = { x: 0, z: 0, range: 1e9 };
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), SC = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  const CELL = 32, sets = [], BITS = 2097152; // a tree is known inside a frame as (its set's place in the list) * BITS + (its place in the set)
  // models: per species and level, filled each frame
  const CAP = [20, 150]; const meshes = S.map((sp) => [0, 1].map((L) => {
    const m = new THREE.InstancedMesh(sp.geo[L], sp.mat, CAP[L]); m.count = 0; m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true; m.customDepthMaterial = sp.depth; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const aInst = new THREE.InstancedBufferAttribute(new Float32Array(CAP[L] * 4), 4); aInst.setUsage(THREE.DynamicDrawUsage); m.geometry = sp.geo[L].clone(); m.geometry.userData = sp.geo[L].userData; m.geometry.boundingSphere = sp.geo[L].boundingSphere; m.geometry.setAttribute('aInst', aInst);
    const g = m.geometry; m.userData = { main: 0, all: 0, aInst };
    m.onBeforeShadow = () => { m.count = m.userData.all; g.setDrawRange(g.userData.main, g.userData.shadow); }; m.onAfterShadow = () => { m.count = m.userData.main; g.setDrawRange(0, g.userData.main); };
    m.visible = false; root.add(m); return m; }));
  let frameNo = 0, lastT = null; const lastCam = new THREE.Vector3(1e9, 0, 0), frustum = new THREE.Frustum(), pm = new THREE.Matrix4(), sphere = new THREE.Sphere(), cand = [];
  const buckets = S.map(() => [{ a: [], b: [] }, { a: [], b: [] }]);
  const byDist = (a, b) => sets[Math.floor(a / BITS)].dist[a % BITS] - sets[Math.floor(b / BITS)].dist[b % BITS];
  const sys = { root, far: null, meshes, list: null, sets, camera: null, viewRange: 1e9, force: opt.force ?? -1, stats: { l0: 0, l1: 0, shadowOnly: 0 }, config: C,
    // far pictures for a set of trees: every tree, always there; a tree that is being drawn as a model is switched off in its instance attribute
    addSet(src) { return run(sys.addSetSteps(src)); },
    *addSetSteps(src) {
      const list = src.slice().sort((a, b) => (Math.floor(a.z / 64) - Math.floor(b.z / 64)) || (Math.floor(a.x / 64) - Math.floor(b.x / 64))), N = list.length;
      const fox = N ? Math.round(list[0].x) : 0, foz = N ? Math.round(list[0].z) : 0; /* the pictures are counted from the first tree of the set (see Geo.build in core.js for why) */
      const far = new THREE.InstancedMesh(kit.imp.geo, kit.imp.mat, Math.max(1, N)); far.position.set(fox, 0, foz); far.count = N; far.frustumCulled = false; far.customDepthMaterial = kit.imp.depth; far.castShadow = false; far.receiveShadow = true;
      const aImp = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, N) * 2), 2); aImp.setUsage(THREE.DynamicDrawUsage); far.geometry = kit.imp.geo.clone(); far.geometry.setAttribute('aImp', aImp);
      const cells = new Map(), bb = [1e9, 1e9, -1e9, -1e9];
      for (let i = 0; i < N; i++) { const t = list[i]; if ((i & 511) === 511) yield 't1'; Q.setFromAxisAngle(UP, t.yaw); P.set(t.x - fox, t.y, t.z - foz); SC.set(t.s, t.s * t.vy, t.s); M.compose(P, Q, SC); far.setMatrixAt(i, M); col.setRGB(t.tint[0], t.tint[1], t.tint[2]); far.setColorAt(i, col); aImp.array[i * 2] = t.sp; aImp.array[i * 2 + 1] = 1;
        if (t.x < bb[0]) bb[0] = t.x; if (t.x > bb[2]) bb[2] = t.x; if (t.z < bb[1]) bb[1] = t.z; if (t.z > bb[3]) bb[3] = t.z;
        const k = Math.floor(t.x / CELL) * 100003 + Math.floor(t.z / CELL); let l = cells.get(k); if (!l) cells.set(k, (l = [])); l.push(i); }
      yield 't2'; const T = { list, N, far, aImp, cells, bb, lv: new Uint8Array(N).fill(2), prev: new Uint8Array(N).fill(255), fd: new Float32Array(N).fill(1), stamp: new Int32Array(N), want: new Uint8Array(N), inView: new Uint8Array(N), dist: new Float32Array(N), active: [] };
      // no update call is needed from outside: the system steps itself just before the scene is drawn
      far.onBeforeRender = (r, s, camera) => { if (!camera.isPerspectiveCamera) return; const first = !sys.camera; sys.camera = camera; if (first) sys.update(camera); };
      sets.push(T); root.add(far); if (!sys.far) { sys.far = far; sys.list = list; } return T;
    },
    removeSet(T) { const i = sets.indexOf(T); if (i < 0) return; sets.splice(i, 1); root.remove(T.far); T.far.geometry.dispose(); T.far.dispose(); if (sys.far === T.far) { sys.far = sets.length ? sets[0].far : null; sys.list = sets.length ? sets[0].list : null; } },
    update(camera) {
      frameNo++; const t = uniforms.uTime.value, dt = lastT === null ? 0 : Math.max(0, Math.min(0.1, t - lastT)); lastT = t;
      camera.updateMatrixWorld(); const cp = camera.position, snap = cp.distanceTo(lastCam) > 25; lastCam.copy(cp);
      frustum.setFromProjectionMatrix(pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      const reach = C.r1 * 1.1; cand.length = 0;
      for (let si = 0; si < sets.length; si++) { const T = sets[si], bb = T.bb, vr = sys.viewRange;
        // a whole set beyond the view draws nothing at all
        T.far.visible = T.N > 0 && !(cp.x + vr < bb[0] || cp.x - vr > bb[2] || cp.z + vr < bb[1] || cp.z - vr > bb[3]);
        if (cp.y >= reach + 30 || cp.x + reach < bb[0] || cp.x - reach > bb[2] || cp.z + reach < bb[1] || cp.z - reach > bb[3]) continue; const list = T.list, dist = T.dist;
        for (let gx = Math.floor((cp.x - reach) / CELL); gx <= Math.floor((cp.x + reach) / CELL); gx++) for (let gz = Math.floor((cp.z - reach) / CELL); gz <= Math.floor((cp.z + reach) / CELL); gz++) { const l = T.cells.get(gx * 100003 + gz); if (!l) continue;
          for (const i of l) { const tr = list[i], h = S[tr.sp].meta.height * tr.s * tr.vy, d = Math.hypot(tr.x - cp.x, tr.z - cp.z, Math.max(0, cp.y - (tr.y + h))); if (d < reach) { dist[i] = d; cand.push(si * BITS + i); } } } }
      cand.sort(byDist);
      let n0 = 0, t0 = 0, t1 = 0, nS = 0; const st = sys.stats; st.l0 = st.l1 = st.shadowOnly = 0;
      for (const code of cand) { const T = sets[Math.floor(code / BITS)], i = code % BITS, tr = T.list[i], sp = S[tr.sp], m = sp.meta, d = T.dist[i], cur = T.lv[i]; T.stamp[i] = frameNo;
        sphere.center.set(tr.x, tr.y + m.height * tr.s * 0.5, tr.z); sphere.radius = Math.max(m.reach, m.height * 0.5) * tr.s * 1.15 + 2; const inF = frustum.intersectsSphere(sphere); T.inView[i] = inF ? 1 : 0;
        let w = 2;
        if (sys.force >= 0) w = d < C.r1 ? sys.force : 2;
        else if (inF && d < (cur === 0 ? C.r0 * 1.1 : C.r0) && n0 < C.max0 && t0 + sp.tris[0] <= C.tri0) { w = 0; n0++; t0 += sp.tris[0]; }
        else if (inF && d < (cur <= 1 ? C.r1 * 1.08 : C.r1) && t1 + sp.tris[1] <= C.tri1) { w = 1; t1 += sp.tris[1]; }
        else if (d < C.shadowNear && nS < C.maxShadowOnly) { w = 1; nS++; }
        T.want[i] = w; if (T.lv[i] === 2 && T.prev[i] === 255 && w !== 2) T.active.push(i); }
      // step every tree that is, or was just, a model
      for (const b of buckets) for (const l of b) { l.a.length = 0; l.b.length = 0; }
      for (const T of sets) { if (!T.active.length) continue; const { lv, prev, fd, stamp, want, inView, list, aImp } = T; let lo = T.N, hi = -1; const keep = [];
        for (const i of T.active) { const w = stamp[i] === frameNo ? want[i] : 2, away = stamp[i] !== frameNo;
          if (prev[i] === 255) { if (w !== lv[i]) { if (snap || away) lv[i] = w; else { prev[i] = lv[i]; lv[i] = w; fd[i] = 0; } } }
          else { fd[i] += dt / C.fade; if (fd[i] >= 1 || snap || away) { prev[i] = 255; fd[i] = 1; if (snap || away) lv[i] = w; } }
          const tr = list[i], tin = prev[i] !== 255, vis = away ? 0 : inView[i];
          if (lv[i] < 2) { (vis ? buckets[tr.sp][lv[i]].a : buckets[tr.sp][lv[i]].b).push(T, i, tin ? fd[i] : 1); if (lv[i] === 0) st.l0++; else if (vis) st.l1++; else st.shadowOnly++; }
          if (tin && prev[i] < 2) (vis ? buckets[tr.sp][prev[i]].a : buckets[tr.sp][prev[i]].b).push(T, i, -(1 - fd[i]));
          const f = lv[i] === 2 ? (tin ? Math.max(fd[i], 0.001) : 1) : (tin && prev[i] === 2 ? -Math.max(1 - fd[i], 0.001) : 0);
          if (aImp.array[i * 2 + 1] !== f) { aImp.array[i * 2 + 1] = f; if (i < lo) lo = i; if (i > hi) hi = i; }
          if (lv[i] !== 2 || prev[i] !== 255) keep.push(i); }
        T.active = keep; if (hi >= lo) { aImp.addUpdateRange(lo * 2, (hi - lo + 1) * 2); aImp.needsUpdate = true; }
        // from high up the pictures are all there is, so they cast the shadows
        T.far.castShadow = cp.y > 45; }
      const mox = Math.round(cp.x / 64) * 64, moz = Math.round(cp.z / 64) * 64; /* the models are counted from a spot near the eye */
      S.forEach((sp, si) => [0, 1].forEach((L) => { const m = meshes[si][L], b = buckets[si][L], a = m.userData.aInst.array; let n = 0; m.position.set(mox, 0, moz);
        for (const src of [b.a, b.b]) for (let q = 0; q < src.length && n < CAP[L]; q += 3, n++) { const tr = src[q].list[src[q + 1]]; Q.setFromAxisAngle(UP, tr.yaw); P.set(tr.x - mox, tr.y, tr.z - moz); SC.set(tr.s, tr.s * tr.vy, tr.s); M.compose(P, Q, SC); m.setMatrixAt(n, M); a[n * 4] = tr.tint[0]; a[n * 4 + 1] = tr.tint[1]; a[n * 4 + 2] = tr.tint[2]; a[n * 4 + 3] = src[q + 2]; }
        m.userData.main = Math.min(b.a.length / 3, CAP[L]); m.userData.all = n; m.count = m.userData.main; m.visible = n > 0; if (n) { m.instanceMatrix.needsUpdate = true; m.userData.aInst.needsUpdate = true; } }));
    } };
  root.updateMatrixWorld = function (force) { if (sys.camera && sys.auto !== false) sys.update(sys.camera); THREE.Group.prototype.updateMatrixWorld.call(this, force); };
  if (list && list.length) sys.addSet(list);
  return sys;
}

// The trees of the whole city, a tile at a time: addTile(city) plants one tile's trees, removeTile() takes them away again.
// `grid` is every trunk there is at the moment (what the ride bumps into).
export async function makeTreeField(uniforms) {
  const kit = await loadTreeKit(uniforms); const ids = kit.species.map((s) => s.meta.id), id = (n) => Math.max(0, ids.indexOf(n));
  const JAC = id('jacaranda'), I1 = id('island1'), I2 = id('island2'), SM = id('small2');
  const sys = makeTreeSystem(kit, null, uniforms), all = new MultiGrid(16); let count = 0;
  function* tileSteps(city) {
    // is the tree on a footpath beside a street? those take the upright and the tall kinds, not the low spreading ones
    const rg = new Map(), RC = 48; for (const r of city.roads) { if (r.k > 3) continue; const p = r.p; for (let i = 0; i + 3 < p.length; i += 2) { const ax = p[i] / 100, az = p[i + 1] / 100, bx = p[i + 2] / 100, bz = p[i + 3] / 100; const pad = r.w / 2 + 3.5;
      for (let gx = Math.floor((Math.min(ax, bx) - pad) / RC); gx <= Math.floor((Math.max(ax, bx) + pad) / RC); gx++) for (let gz = Math.floor((Math.min(az, bz) - pad) / RC); gz <= Math.floor((Math.max(az, bz) + pad) / RC); gz++) { const k = gx * 100003 + gz; let l = rg.get(k); if (!l) rg.set(k, (l = [])); l.push(ax, az, bx, bz, pad); } } }
    const nearRoad = (x, z) => { const l = rg.get(Math.floor(x / RC) * 100003 + Math.floor(z / RC)); if (!l) return false; for (let i = 0; i < l.length; i += 5) { const ax = l[i], az = l[i + 1], dx = l[i + 2] - ax, dz = l[i + 3] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); if (Math.hypot(ax + dx * t - x, az + dz * t - z) < l[i + 4]) return true; } return false; };
    yield 't3'; const T = city.trees, list = [], grid = new Grid(16);
    for (let i = 0; i < T.length; i += 4) {
      if ((i & 1023) === 0) yield 't4';
      const x = T[i] / 100, z = T[i + 1] / 100, size = T[i + 2] / 100, n = i / 4, h1 = hash(n * 7 + 3), h2 = hash(n * 13 + 5), h3 = hash(n * 29 + 11), street = nearRoad(x, z); if (city.decks && city.decks.covers(x, z, 1.6)) continue; /* no tree grows through a flyover */
      const sp = street ? (h1 < 0.6 ? SM : JAC) : (h1 < 0.3 ? JAC : h1 < 0.56 ? I1 : h1 < 0.78 ? I2 : SM);
      // the record's size (0.65 to 1.5) becomes a gentler spread of heights; street trees stay a little smaller so the trunk fits the footpath
      let s = 0.8 + (size - 0.65) * 0.47; if (street && sp !== SM) s *= 0.78;
      const v = 0.86 + h2 * 0.2, hue = h3 - 0.5, m = kit.species[sp].meta;
      list.push({ x, y: 0.13, z, s, vy: 0.94 + hash(n * 3 + 1) * 0.14, yaw: hash(n * 5 + 2) * 6.2832, sp, tint: [v * (1 + hue * 0.16), v, v * (1 - hue * 0.22)] });
      // what the bicycle bumps into is the foot of the trunk; a trunk that leans out of a 0.5 m guard says so with a radius over 0.42
      let r = m.footR * s; if (m.trunkR * s > 0.47 && r <= 0.42) r = 0.43; grid.add({ x, z, r }, x - r - 0.3, z - r - 0.3, x + r + 0.3, z + r + 0.3);
    }
    yield 't5'; const set = yield* sys.addSetSteps(list); all.attach(grid); count += list.length; return { set, grid, count: list.length };
  }
  return { chunks: [sys.root], grid: all, system: sys, uniforms, kit, get count() { return count; }, update: (camera) => sys.update(camera), tileSteps, addTile: (city) => run(tileSteps(city)),
    removeTile(h) { sys.removeSet(h.set); all.detach(h.grid); count -= h.count; } };
}
// all of one city's trees at once (the old way, and the test pages)
export async function buildTrees(city, uniforms) { const f = await makeTreeField(uniforms), h = f.addTile(city); return { chunks: f.chunks, grid: h.grid, count: h.count, system: f.system, uniforms, update: f.update }; }
