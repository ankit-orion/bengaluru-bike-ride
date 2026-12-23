import { THREE, rng } from './core.js';

const loader = new THREE.TextureLoader();
let maxAniso = 8;
export const setAniso = (n) => { maxAniso = n; };

export function loadTex(file, { srgb = false, size = 1 } = {}) {
  const t = loader.load('/tex/' + file);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = maxAniso; t.repeat.set(1 / size, 1 / size);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// soft blotchy noise used to break up tiling over tens of metres
let macroTex = null;
export function macro() {
  if (macroTex) return macroTex;
  const n = 256, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'); const r = rng(7);
  g.fillStyle = '#808080'; g.fillRect(0, 0, n, n);
  for (let i = 0; i < 900; i++) { const x = r() * n, y = r() * n, rad = 6 + r() * 34, v = Math.floor(70 + r() * 120); const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, `rgba(${v},${v},${v},0.5)`); gr.addColorStop(1, `rgba(${v},${v},${v},0)`); g.fillStyle = gr; for (const ox of [-n, 0, n]) for (const oy of [-n, 0, n]) { g.setTransform(1, 0, 0, 1, ox, oy); g.fillRect(x - rad, y - rad, rad * 2, rad * 2); } }
  g.setTransform(1, 0, 0, 1, 0, 0);
  macroTex = new THREE.CanvasTexture(c); macroTex.wrapS = macroTex.wrapT = THREE.RepeatWrapping; return macroTex;
}

// Shader pieces shared by the ground surfaces: cheap hashes and noise, and the distance to the nearest wall of a scattered-cell
// pattern, which is thin where two cells meet and so draws wandering crack lines.
const RW_COMMON = /* glsl */`
uniform sampler2D uMacro; float rwRough = 0.0, rwMetal = 0.0;
float rw_h(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 rw_h2(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float rw_n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(rw_h(i), rw_h(i + vec2(1.0, 0.0)), f.x), mix(rw_h(i + vec2(0.0, 1.0)), rw_h(i + vec2(1.0, 1.0)), f.x), f.y); }
float rw_f(vec2 p) { return rw_n(p) * 0.5 + rw_n(p * 2.03 + 7.1) * 0.25 + rw_n(p * 4.1 + 3.3) * 0.125 + rw_n(p * 8.3 + 1.7) * 0.0625; }
float rw_crack(vec2 p) { vec2 n = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0; for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 g = vec2(float(i), float(j)); vec2 r = g + rw_h2(n + g) - f; float d = dot(r, r); if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; } return sqrt(d2) - sqrt(d1); }`;
// A used city road: tar-sealed cracks that wander for metres, finer open cracks, crazed sore spots, squared-off repair patches of
// newer and darker asphalt with a tar rim, iron manhole covers in a concrete collar, oil stains and pale dusty stretches.
// wp is the place on the ground in metres, so nothing here repeats with the texture.
const ROAD_WEAR = (k) => /* glsl */`
{ float rdist = length(vViewPosition), fade = 1.0 - smoothstep(45.0, 120.0, rdist), wide = rdist * 0.0007;
  diffuseColor.rgb *= 0.84 + 0.34 * rw_f(wp * 0.033);
  vec2 wq = wp + (vec2(rw_n(wp * 0.35), rw_n(wp * 0.35 + 19.0)) - 0.5) * 1.7, wq2 = wp + (vec2(rw_n(wp * 1.3 + 3.0), rw_n(wp * 1.3 + 31.0)) - 0.5) * 0.4;
  float seal = (1.0 - smoothstep(0.012, 0.03 + wide, rw_crack(wq * 0.21))) * smoothstep(0.6, 0.7, rw_n(wp * 0.021 + 4.0)) * smoothstep(0.3, 0.5, rw_n(wq * 0.3 + 61.0));
  float crack = (1.0 - smoothstep(0.0, 0.016 + wide * 2.0, rw_crack(wq2 * 0.5))) * smoothstep(0.62, 0.74, rw_n(wp * 0.05 + 11.0)) * smoothstep(0.4, 0.6, rw_n(wq2 * 0.7 + 50.0));
  float gator = (1.0 - smoothstep(0.0, 0.07 + wide * 6.0, rw_crack(wq2 * 4.6))) * smoothstep(0.74, 0.8, rw_n(wp * 0.085 + 23.0));
  vec2 pc = floor(wp / 11.0), pf = wp - (pc + 0.5) * 11.0; float pa = rw_h(pc + 9.1) * 6.2832, pe = step(rw_h(pc + 5.5), 0.42); vec2 ph = rw_h2(pc + 3.7);
  vec2 pq = vec2(cos(pa) * pf.x + sin(pa) * pf.y, cos(pa) * pf.y - sin(pa) * pf.x) - (rw_h2(pc + 1.3) - 0.5) * 4.0, pd = abs(pq) - vec2(0.7 + ph.x * 1.7, 0.45 + ph.y * 0.9);
  float psd = max(pd.x, pd.y) + (rw_n(wp * 2.2) - 0.5) * 0.035, patchM = (1.0 - smoothstep(0.0, 0.025, psd)) * pe, rim = (1.0 - smoothstep(0.0, 0.04 + wide, abs(psd))) * pe;
  vec2 mc = floor(wp / 27.0), mq = wp - (mc + 0.5) * 27.0 - (rw_h2(mc + 12.3) - 0.5) * 17.0; float mr = length(mq), me = step(rw_h(mc + 2.2), 0.6);
  float cover = (1.0 - smoothstep(0.30, 0.315, mr)) * me, collar = (1.0 - smoothstep(0.45, 0.47, max(abs(mq.x), abs(mq.y)))) * me * (1.0 - cover);
  float oil = smoothstep(0.6, 0.8, rw_f(wp * 0.55 + 40.0)) * smoothstep(0.45, 0.7, rw_n(wp * 0.07 + 2.0)), dust = smoothstep(0.52, 0.8, rw_f(wp * 0.22 + 9.0));
  vec3 c = diffuseColor.rgb; c *= 1.0 - 0.4 * oil * ${k}; c = mix(c, c * 1.2 + 0.014, dust * 0.5 * ${k});
  c = mix(c, c * vec3(0.6, 0.615, 0.64), patchM * ${k}); c *= 1.0 - 0.5 * rim * fade * ${k}; c *= 1.0 - 0.62 * seal * fade * ${k}; c *= 1.0 - 0.72 * crack * fade * ${k}; c *= 1.0 - 0.5 * gator * fade * ${k};
  c = mix(c, vec3(0.5, 0.49, 0.46) * (0.7 + 0.6 * rw_n(wp * 9.0)), collar);
  float ringP = smoothstep(0.3, 0.42, abs(fract(mr * 13.0) - 0.5)), spokeP = smoothstep(0.28, 0.42, abs(fract(atan(mq.y, mq.x) * 2.546) - 0.5));
  c = mix(c, vec3(0.105, 0.1, 0.095) * (0.65 + 0.7 * ringP * spokeP + 0.25 * step(mr, 0.05)), cover);
  diffuseColor.rgb = c; rwRough = -0.2 * patchM - 0.32 * seal * fade - 0.38 * oil - 0.3 * cover + 0.08 * dust; rwMetal = 0.7 * cover; }`;
// A concrete forecourt or yard: weather streaks, damp dark corners, hairline cracks.
const YARD_WEAR = /* glsl */`
{ float rdist = length(vViewPosition), fade = 1.0 - smoothstep(40.0, 110.0, rdist);
  float st = rw_f(wp * 0.16 + 5.0), damp = smoothstep(0.55, 0.78, rw_f(wp * 0.07 + 31.0));
  vec2 wq2 = wp + (vec2(rw_n(wp * 0.9 + 3.0), rw_n(wp * 0.9 + 31.0)) - 0.5) * 0.5; float crack = (1.0 - smoothstep(0.0, 0.02 + rdist * 0.001, rw_crack(wq2 * 0.42))) * smoothstep(0.45, 0.6, rw_n(wp * 0.04 + 8.0));
  diffuseColor.rgb *= (0.86 + 0.26 * st) * mix(vec3(1.0), vec3(0.72, 0.74, 0.72), damp * 0.7); diffuseColor.rgb *= 1.0 - 0.55 * crack * fade; rwRough = -0.12 * damp; }`;
// Open plot ground: bare trodden earth with dry grass and weeds coming up in patches.
const PLOT_WEAR = /* glsl */`
{ float g1 = rw_f(wp * 0.11 + 13.0), g2 = rw_f(wp * 0.9 + 3.0), grassM = smoothstep(0.46, 0.62, g1 * 0.75 + g2 * 0.25);
  vec3 turf = mix(vec3(0.13, 0.17, 0.07), vec3(0.24, 0.23, 0.11), rw_n(wp * 0.5 + 2.0)) * (0.55 + 0.9 * rw_n(wp * 7.0));
  diffuseColor.rgb = mix(diffuseColor.rgb * (0.8 + 0.3 * g2), turf, grassM * 0.7); }`;

// PBR surface from an ambientCG set; uv is in metres, `size` is how many metres one tile covers
export function surface(name, { size = 4, color = 0xffffff, rough = 1, normal = 1, macroAmt = 0.3, macroScale = 0.06, side = THREE.FrontSide, wear = 0, yard = 0, plot = 0 } = {}) {
  const m = new THREE.MeshStandardMaterial({
    map: loadTex(name + '_c.jpg', { srgb: true, size }), normalMap: loadTex(name + '_n.jpg', { size }), roughnessMap: loadTex(name + '_r.jpg', { size }),
    color, roughness: rough, metalness: 0, side,
  });
  m.normalScale.set(normal, normal);
  if (macroAmt > 0) {
    const extra = wear ? ROAD_WEAR(wear.toFixed(2)) : yard ? YARD_WEAR : plot ? PLOT_WEAR : '';
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uMacro = { value: macro() };
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        { float mv = texture2D(uMacro, vMapUv * ${macroScale.toFixed(4)}).r; float mv2 = texture2D(uMacro, vMapUv * ${(macroScale * 0.23).toFixed(4)} + 0.37).r; diffuseColor.rgb *= ${(1 - macroAmt * 0.5).toFixed(3)} + ${macroAmt.toFixed(3)} * (mv * 0.6 + mv2 * 0.4); vec2 wp = vMapUv * ${size.toFixed(2)};${extra} }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + rwRough, 0.06, 1.0);')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = max(metalnessFactor, rwMetal);')
        .replace('uniform float opacity;', 'uniform float opacity;\n' + RW_COMMON);
    };
    m.customProgramCacheKey = () => 'macro' + macroAmt + '_' + macroScale + '_' + wear + '_' + size + '_' + yard + plot;
  }
  return m;
}

// Water: a dark green body that mirrors the sky more the flatter you look across it, with small wind ripples that move. The ripples are a
// moving height field worked out in the shader (four sizes of noise drifting different ways); its slope bends the surface normal, which is
// what breaks the reflection up and makes the sun glitter. waterTime is advanced by the ride.
export const waterTime = { value: 0 };
function waterMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0x0f2a26, roughness: 0.05, metalness: 0, envMapIntensity: 0.25 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWT = waterTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vWP; uniform float uWT; vec3 wNw = vec3(0.0, 1.0, 0.0);
float wh(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float wn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(wh(i), wh(i + vec2(1.0, 0.0)), f.x), mix(wh(i + vec2(0.0, 1.0)), wh(i + vec2(1.0, 1.0)), f.x), f.y); }
float wave(vec2 p, float fine) { float t = uWT; return wn(p * 0.55 + vec2(t * 0.22, t * 0.14)) * 0.6 + wn(p * 1.7 + vec2(-t * 0.33, t * 0.27)) * 0.3 + (wn(p * 4.6 + vec2(t * 0.55, -t * 0.46)) * 0.12 + wn(p * 11.0 + vec2(-t * 0.9, -t * 0.7)) * 0.05) * fine; }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{ float wd = length(vWP - cameraPosition), fine = 1.0 / (1.0 + wd * 0.06), amp = 0.2 / (1.0 + wd * 0.02), e = 0.05 + wd * 0.004; float h0 = wave(vWP.xz, fine);
  vec3 nw = normalize(vec3(-(wave(vWP.xz + vec2(e, 0.0), fine) - h0) / e * amp, 1.0, -(wave(vWP.xz + vec2(0.0, e), fine) - h0) / e * amp));
  wNw = nw; normal = normalize((viewMatrix * vec4(nw, 0.0)).xyz);
  diffuseColor.rgb *= 0.7 + 0.6 * h0; }`)
      // what the surface mirrors: the sky overhead, and near the horizon the dark line of trees and buildings round the water. How much of it
      // shows follows the angle you look at: almost none looking straight down, nearly all looking flat across
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{ vec3 wv = normalize(cameraPosition - vWP), wr = reflect(-wv, wNw); wr.y = abs(wr.y); float fr = 0.03 + 0.97 * pow(1.0 - clamp(dot(wv, wNw), 0.0, 1.0), 5.0);
  vec3 sky = mix(vec3(0.5, 0.62, 0.78), vec3(0.16, 0.33, 0.62), smoothstep(0.1, 0.75, wr.y)), bank = mix(vec3(0.03, 0.06, 0.03), vec3(0.09, 0.13, 0.07), wn(vec2(atan(wr.z, wr.x) * 14.0, 0.0)));
  float tops = 0.17 + 0.09 * wn(vec2(atan(wr.z, wr.x) * 9.0, 3.0)); // how high the trees round the water stand in the mirror
  totalEmissiveRadiance += mix(bank, sky, smoothstep(tops - 0.03, tops + 0.03, wr.y)) * fr * 0.8; }`);
  };
  return m;
}

export function makeGroundMaterials() {
  const worn = (() => { // white road paint with wear
    const n = 256, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'); const r = rng(11);
    g.fillStyle = '#e9e6dc'; g.fillRect(0, 0, n, n);
    for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${40 + r() * 50},${40 + r() * 50},${40 + r() * 50},${0.05 + r() * 0.25})`; const s = 1 + r() * 5; g.fillRect(r() * n, r() * n, s, s * (0.4 + r())); }
    g.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 380; i++) { g.fillStyle = `rgba(0,0,0,${0.2 + r() * 0.7})`; const s = 2 + r() * 9; g.beginPath(); g.ellipse(r() * n, r() * n, s, s * (0.3 + r() * 0.6), r() * 3, 0, 7); g.fill(); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso; return t;
  })();
  return {
    road: surface('asphalt023s', { size: 3, color: 0xd4d3d0, normal: 1.5, macroAmt: 0.4, wear: 1 }),
    // the pedestrian-priority streets are surfaced like every other road: grey asphalt with patches
    sett: surface('asphalt023s', { size: 3, color: 0xdad9d5, normal: 1.5, macroAmt: 0.4, wear: 1 }),
    walk: surface('pavingstones129', { size: 2.4, color: 0xcfc6ba, macroAmt: 0.3 }),
    apron: surface('concrete034', { size: 5, color: 0xa39f97, normal: 0.7, macroAmt: 0.3, macroScale: 0.11, yard: 1 }),
    grass: Object.assign(surface('grass004', { size: 3.2, color: 0xa9b885, macroAmt: 0.5, macroScale: 0.05 }), { envMapIntensity: 0.12, roughnessMap: null, roughness: 1 }),
    earth: surface('ground054', { size: 4.5, color: 0xa8926f, macroAmt: 0.45, plot: 1 }),
    pitch: surface('ground054', { size: 4, color: 0xc9c2a0, macroAmt: 0.35 }),
    base: surface('ground037', { size: 5, color: 0x9a8a72, normal: 0.55, macroAmt: 0.45, macroScale: 0.09, plot: 1 }),
    water: waterMaterial(),
    kerb: new THREE.MeshStandardMaterial({ map: loadTex('granite002a_c.jpg', { srgb: true, size: 1 }), roughness: 0.9, vertexColors: true, side: THREE.DoubleSide }),
    paint: new THREE.MeshStandardMaterial({ map: worn, transparent: true, roughness: 0.75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  };
}
