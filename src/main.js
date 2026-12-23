import { THREE, clamp, damp } from './core.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { makeGroundMaterials, surface, setAniso } from './materials.js';
import { Roads } from './roads.js';
import { makeGroundStore } from './ground.js';
import { makeFacadeTextures, makeFacadeMaterial } from './facades.js';
import { makePost } from './post.js';
import { PHONE } from './device.js';

const Q = new URLSearchParams(location.search);
const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const DPR = Math.min(window.devicePixelRatio || 1, Q.has('dpr') ? +Q.get('dpr') : 1.5);
renderer.setPixelRatio(DPR); renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace; { const tm = Q.get('tm') || 'neutral'; renderer.toneMapping = tm === 'aces' ? THREE.ACESFilmicToneMapping : tm === 'agx' ? THREE.AgXToneMapping : THREE.NeutralToneMapping; renderer.toneMappingExposure = +(Q.get('exp') || (tm === 'aces' ? 0.92 : tm === 'agx' ? 1.25 : 1.02)); }
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
setAniso(Math.min(8, renderer.capabilities.getMaxAnisotropy()));

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.08, 6000);
const HAZE = new THREE.Color(0xb9c6d2);
scene.fog = new THREE.FogExp2(HAZE, 0.0012);
scene.background = HAZE;

// map chunks that are switched off do not need their transforms walked every frame (there are thousands of them)
const baseUMW = THREE.Object3D.prototype.updateMatrixWorld; function skipHidden(force) { if (this.visible) baseUMW.call(this, force); }
// a pale veil over the sky photo: Bengaluru's sky is milky near the horizon, not deep blue
const skyHaze = new THREE.Mesh(new THREE.SphereGeometry(5200, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, transparent: true, depthWrite: false, fog: false, uniforms: { uCol: { value: new THREE.Color(0xdde6ee) }, uA: { value: new THREE.Vector2(0.72, 0.16) } },
  vertexShader: 'varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: 'varying vec3 vDir; uniform vec3 uCol; uniform vec2 uA; void main() { float h = clamp(vDir.y, 0.0, 1.0); float a = mix(uA.x, uA.y, smoothstep(0.0, 0.55, h)); gl_FragColor = vec4(uCol * 1.3, a);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' }));
skyHaze.frustumCulled = false; skyHaze.renderOrder = -10; scene.add(skyHaze);
const sun = new THREE.DirectionalLight(0xffecd0, 5.2);
sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.06;
const SH = 115; Object.assign(sun.shadow.camera, { left: -SH, right: SH, top: SH, bottom: -SH, near: 10, far: 900 }); sun.shadow.camera.updateProjectionMatrix();
scene.add(sun, sun.target);
const sunDir = new THREE.Vector3(0.45, 0.72, 0.35).normalize();

const state = { mode: 'intro', t: 0, world: null, chunks: [], view: 1500 };
window.__ride = { scene, camera, renderer, state, THREE, sun, skyHaze };

const go = document.getElementById('go');
const say = (t) => { go.textContent = t; };
const tick = () => new Promise((r) => setTimeout(r, 0));

async function loadSky() {
  const tex = await new HDRLoader().loadAsync('/sky/sky_2k.hdr'); tex.mapping = THREE.EquirectangularReflectionMapping;
  // find the sun in the picture so the light and the shadows agree with the sky
  const d = tex.image.data, w = tex.image.width, h = tex.image.height; let best = -1, bx = 0, by = 0; const half = tex.type === THREE.HalfFloatType;
  for (let y = 0; y < h / 2; y += 2) for (let x = 0; x < w; x += 2) { const i = (y * w + x) * 4; const v = half ? THREE.DataUtils.fromHalfFloat(d[i]) + THREE.DataUtils.fromHalfFloat(d[i + 1]) : d[i] + d[i + 1]; if (v > best) { best = v; bx = x; by = y; } }
  const u = (bx + 0.5) / w, v = (by + 0.5) / h; const phi = (u - 0.5) * Math.PI * 2, theta = v * Math.PI; // equirect: u=0.5 looks down -z? three maps u = atan2(z, x)/2pi + 0.5
  const dir = new THREE.Vector3(Math.sin(theta) * Math.cos(phi), Math.cos(theta), Math.sin(theta) * Math.sin(phi)); if (!tex.flipY) dir.y = Math.cos(theta);
  { let r = 0, g = 0, b = 0, n = 0; const yy = Math.floor(h * 0.485); for (let x = 0; x < w; x += 8) { const i = (yy * w + x) * 4; const f = (k) => (half ? THREE.DataUtils.fromHalfFloat(d[i + k]) : d[i + k]); r += Math.min(f(0), 4); g += Math.min(f(1), 4); b += Math.min(f(2), 4); n++; } HAZE.setRGB((r / n) * 0.9, (g / n) * 0.9, (b / n) * 0.9); scene.fog.color.copy(HAZE); window.__ride.haze = HAZE; }
  sunDir.copy(dir).normalize(); if (sunDir.y < 0.25) { sunDir.y = 0.45; sunDir.normalize(); }
  scene.background = tex; scene.environment = tex; scene.backgroundIntensity = 0.98; scene.environmentIntensity = 0.5; import('./vehicles.js').then((m) => m.setVehicleEnvironment(tex)); // sky fill kept well under the sun, so shade reads as shade
  window.__ride.sunDir = sunDir;
}

// The city comes in tiles (src/tiles.js). Here only the small index is read: where the tiles are, the names of the areas,
// the metro. The streets, buildings and the rest arrive tile by tile once world2 has set up the things that build them.
async function boot() {
  const t0 = performance.now(); say('Loading the map…'); const index = await (await fetch('/data/index.json')).json(); await tick();
  const [,] = await Promise.all([loadSky()]);
  const meta = index.meta, city = { meta, named: index.named || [], suburbs: index.suburbs || [], metro: index.metro || { lines: [], stations: [] }, extra: index.extra || [], landmarks: [], places: [] };
  const roads = new Roads(); const gm = makeGroundMaterials(); const store = makeGroundStore(meta), ground = { onRoad: store.onRoad, inWater: store.inWater, store };
  // far ground, so the horizon is not empty beyond the mapped area
  const far = new THREE.Mesh(new THREE.PlaneGeometry(40000, 40000).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x6f7468 })); far.position.y = -1.5; scene.add(far); state.farPlane = far;
  const ftex = makeFacadeTextures(Q.has('lowtex') || PHONE ? 512 : 1024, Math.min(8, renderer.capabilities.getMaxAnisotropy()));
  const wallMat = makeFacadeMaterial(ftex); const roofMat = surface('concrete045', { size: 5, macroAmt: 0.4 }); roofMat.vertexColors = true;
  state.world = { city, roads, ground, index }; window.__ride.world = state.world; window.__ride.bootT0 = t0;
  const more = await import('./world2.js');
  await more.extend({ scene, camera, renderer, state, city, index, roads, ground, mats: { gm, wallMat, roofMat }, say, tick, sun, sunDir, Q, canvas });
  say('Ride'); go.disabled = false; state.ready = true; window.__ride.bootMs = Math.round(performance.now() - t0);
}

// plain fly-about camera for looking at the city while it is being built (?fly)
const fly = { x: 0, y: 260, z: 520, yaw: 0, pitch: -0.5, keys: {} };
addEventListener('keydown', (e) => { fly.keys[e.code] = true; }); addEventListener('keyup', (e) => { fly.keys[e.code] = false; });
window.__ride.fly = fly;

const post = Q.get('ao') === '0' ? null : makePost(renderer, scene, camera); window.__ride.post = post;
const clock = new THREE.Clock();
function frame() { requestAnimationFrame(frame); tickOnce(Math.min(0.05, clock.getDelta())); }
renderer.info.autoReset = false;
function tickOnce(dt) {
  renderer.info.reset(); state.t += dt;
  if (state.onFrame) state.onFrame(dt);
  if (state.update) state.update(dt);
  else {
    const k = fly.keys, sp = (k.ShiftLeft ? 240 : 60) * dt; if (k.KeyW) { fly.x += Math.sin(fly.yaw) * sp; fly.z -= Math.cos(fly.yaw) * sp; } if (k.KeyS) { fly.x -= Math.sin(fly.yaw) * sp; fly.z += Math.cos(fly.yaw) * sp; } if (k.KeyA) fly.yaw -= dt * 1.4; if (k.KeyD) fly.yaw += dt * 1.4; if (k.KeyQ) fly.y -= sp; if (k.KeyE) fly.y += sp; if (k.ArrowUp) fly.pitch += dt; if (k.ArrowDown) fly.pitch -= dt;
    camera.position.set(fly.x, fly.y, fly.z); camera.rotation.set(fly.pitch, -fly.yaw, 0, 'YXZ');
  }
  skyHaze.position.copy(camera.position); if (state.farPlane) { state.farPlane.position.x = camera.position.x; state.farPlane.position.z = camera.position.z; }
  { const hy = Math.min(1, Math.max(0, (camera.position.y - 15) / 250)); const f0 = state.fog0 ?? 0.0007; scene.fog.density = f0 + (Math.min(f0, 0.00034) - f0) * hy; }
  // shadow box follows the eye
  const c = camera.position; if (sun.userData.cx !== undefined) sun.target.position.set(sun.userData.cx, 0, sun.userData.cz); else sun.target.position.set(c.x, 0, c.z); sun.position.copy(sun.target.position).addScaledVector(sunDir, sun.userData.dist || 400); sun.target.updateMatrixWorld();
  // show only chunks near enough to matter
  const view = state.view; for (const g of state.chunks) { if (!g.userData.lazyM) { g.userData.lazyM = 1; g.updateMatrixWorld = skipHidden; } const d = Math.hypot(g.userData.x - c.x, g.userData.z - c.z); g.visible = d < (g.userData.range || view) && d >= (g.userData.minRange || 0); }
  if (post) post.render(); else renderer.render(scene, camera);
}
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); if (post) post.setSize(); });
window.__ride.step = (n = 1, dt = 1 / 30) => { for (let i = 0; i < n; i++) tickOnce(dt); };
boot().catch((e) => { console.error(e); say('Could not load: ' + e.message); });
frame();
