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

// PBR surface from an ambientCG set; uv is in metres, `size` is how many metres one tile covers
export function surface(name, { size = 4, color = 0xffffff, rough = 1, normal = 1, macroAmt = 0.3, macroScale = 0.06, side = THREE.FrontSide, wear = 0 } = {}) {
  const m = new THREE.MeshStandardMaterial({
    map: loadTex(name + '_c.jpg', { srgb: true, size }), normalMap: loadTex(name + '_n.jpg', { size }), roughnessMap: loadTex(name + '_r.jpg', { size }),
    color, roughness: rough, metalness: 0, side,
  });
  m.normalScale.set(normal, normal);
  if (macroAmt > 0) {
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uMacro = { value: macro() };
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        { float mv = texture2D(uMacro, vMapUv * ${macroScale.toFixed(4)}).r; float mv2 = texture2D(uMacro, vMapUv * ${(macroScale * 0.23).toFixed(4)} + 0.37).r; diffuseColor.rgb *= ${(1 - macroAmt * 0.5).toFixed(3)} + ${macroAmt.toFixed(3)} * (mv * 0.6 + mv2 * 0.4);${wear ? ` vec2 wp = vMapUv * ${size.toFixed(2)}; float w1 = texture2D(uMacro, wp * 0.013 + 0.11).r, w2 = texture2D(uMacro, wp * 0.047 + 0.63).r, w3 = texture2D(uMacro, wp * 0.21 + 0.29).r; float patchM = smoothstep(0.555, 0.57, w1 * 0.75 + w2 * 0.25); float stain = smoothstep(0.6, 0.78, w3) * 0.7; float crack = smoothstep(0.012, 0.0, abs(texture2D(uMacro, wp * 0.09 + 0.51).r - 0.5)) * smoothstep(0.45, 0.6, w1); diffuseColor.rgb *= 1.0 - crack * 0.45; float dust = smoothstep(0.35, 0.2, w2); diffuseColor.rgb *= mix(1.0, 0.6, patchM * ${wear.toFixed(2)}) * (1.0 - stain * 0.35 * ${wear.toFixed(2)}); diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.22 + 0.015, dust * 0.5 * ${wear.toFixed(2)});` : ''} }`).replace('uniform float opacity;', 'uniform float opacity;\nuniform sampler2D uMacro;');
    };
    m.customProgramCacheKey = () => 'macro' + macroAmt + '_' + macroScale + '_' + wear + '_' + size;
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
    apron: surface('concrete034', { size: 5, color: 0xb9b2a6, macroAmt: 0.55, macroScale: 0.11 }),
    grass: Object.assign(surface('grass004', { size: 3.2, color: 0xa9b885, macroAmt: 0.5, macroScale: 0.05 }), { envMapIntensity: 0.12, roughnessMap: null, roughness: 1 }),
    earth: surface('ground054', { size: 4.5, color: 0xc4ad8a, macroAmt: 0.45 }),
    pitch: surface('ground054', { size: 4, color: 0xc9c2a0, macroAmt: 0.35 }),
    base: surface('ground037', { size: 5, color: 0xb5a58c, macroAmt: 0.6, macroScale: 0.09 }),
    water: waterMaterial(),
    kerb: new THREE.MeshStandardMaterial({ map: loadTex('granite002a_c.jpg', { srgb: true, size: 1 }), roughness: 0.9, vertexColors: true, side: THREE.DoubleSide }),
    paint: new THREE.MeshStandardMaterial({ map: worn, transparent: true, roughness: 0.75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  };
}
