import { THREE, Grid, MultiGrid, Geo, run } from './core.js';
import * as MAT from './materials.js';
import { Target, Wires, solidMaterial, decalMaterial, wireMaterial } from './clutter/kit.js';
import { makeAtlas, makePrints } from './clutter/atlas.js';
import { makeModels } from './clutter/models.js';
import { placeSteps } from './clutter/place.js';

// Street clutter: overhead wires and poles, vendor carts, shopfront things, road furniture, compound
// walls, hoardings and small life. Where everything goes is decided once at start (so `solids` is
// complete from the first frame); the triangles for a cell are only made when the rider comes near it.
//
// Two sizes of cell: 256 m cells drawn to 330 m hold the long things (walls, medians, kerb railings,
// hoardings, barricades), 128 m cells drawn to 205 m hold poles and wires, footpath life and road marks.
const TIERS = [{ size: 256, range: 330 }, { size: 128, range: 205 }];
const KEEP = 380; // a built cell is thrown away again once it is this far beyond its draw range

function wallMaterial() {
  const lt = MAT.loadTex; const opt = { roughness: 1, metalness: 0, vertexColors: true };
  if (lt) { opt.map = lt('plaster001_c.jpg', { srgb: true, size: 2.4 }); opt.normalMap = lt('plaster001_n.jpg', { size: 2.4 }); opt.roughnessMap = lt('plaster001_r.jpg', { size: 2.4 }); }
  const m = new THREE.MeshStandardMaterial(opt); const mac = MAT.macro ? MAT.macro() : null; if (!mac || !lt) return m;
  // rain streaks under the coping, damp at the foot, and blotches, all from one soft noise picture
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uMacro = { value: mac };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vRawUv;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRawUv = uv;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vRawUv; uniform sampler2D uMacro;').replace('#include <map_fragment>', `#include <map_fragment>
      { float n1 = texture2D(uMacro, vec2(vRawUv.x * 0.9, vRawUv.y * 0.035)).r, n2 = texture2D(uMacro, vec2(vRawUv.x * 2.3 + 0.31, vRawUv.y * 0.03 + 0.4)).r, n3 = texture2D(uMacro, vRawUv * 0.11).r;
        // the noise picture sits in a narrow band around 0.5 (0.33 to 0.64), so stretch it before use
        float st = smoothstep(0.492, 0.55, n1 * 0.6 + n2 * 0.4), bl = clamp((n3 - 0.42) * 6.5, 0.0, 1.0), dn = clamp((texture2D(uMacro, vec2(vRawUv.x * 0.07, 0.5)).r - 0.4) * 5.0, 0.0, 1.0);
        float k = smoothstep(0.2, 1.9, vRawUv.y) * st; diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.46, 0.44, 0.4), k * 0.62);
        float damp = (1.0 - smoothstep(0.0, 0.25 + 0.95 * dn, vRawUv.y)) * (0.5 + 0.5 * bl);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.36, 0.41, 0.3), clamp(damp, 0.0, 1.0) * 0.85);
        diffuseColor.rgb *= 0.66 + 0.34 * bl; }`);
  };
  m.customProgramCacheKey = () => 'clutterWall'; return m;
}

// everything at once for one city (the old way, and the test pages)
export async function buildClutter({ city, roads, ground, bld, trees, uniforms }) { const sys = makeClutter({ meta: city.meta, uniforms }); const h = sys.addTile({ city, roads, ground, bld, trees }); sys.chunks = h.chunks; sys.stats.cells = h.chunks.length; return sys; }

// The clutter of the whole city, a tile at a time. The sheets of pictures, the models and the materials are made once;
// tileSteps() decides where one tile's things stand (in steps, so it can be spread over frames), removeTile() forgets them.
export function makeClutter({ meta, uniforms }) {
  const t0 = performance.now(); const { x0, z0 } = meta;
  const atlas = makeAtlas(8), prints = makePrints(null, 8), models = makeModels(atlas.R); const tAtlas = performance.now() - t0;
  const mats = { solid: solidMaterial(atlas.tex), decal: decalMaterial(atlas.tex), wire: wireMaterial(), print: solidMaterial(prints.tex), wall: wallMaterial() };

  // ---------- cells ----------
  const cells = new Map(), list = []; const sentGeo = new THREE.BufferGeometry(); sentGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)); const sentMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false });
  const cellAt = (tier, x, z) => { const T = TIERS[tier], cx = Math.floor((x - x0) / T.size), cz = Math.floor((z - z0) / T.size), key = tier + ':' + cx + ',' + cz; let c = cells.get(key);
    if (!c) { c = { tier, key, inst: [], jobs: [], built: false, meshes: [], group: new THREE.Group(), x: x0 + (cx + 0.5) * T.size, z: z0 + (cz + 0.5) * T.size, range: T.range, tris: 0 }; c.group.userData = { x: c.x, z: c.z, range: T.range, clutter: tier }; c.group.position.set(c.x, 0, c.z); /* what stands in the cell is stored from its middle */
      // until the cell is built, a dummy that draws nothing asks for it the first time the cell is shown
      c.sent = new THREE.Mesh(sentGeo, sentMat); c.sent.frustumCulled = false; c.sent.onBeforeRender = (rnd) => want(c, rnd.info.render.frame); c.group.add(c.sent); cells.set(key, c); list.push(c); }
    return c; };
  const counts = {};

  // ---------- things a bicycle cannot pass: circles { x, z, r } and capsules { ax, az, bx, bz, r } ----------
  const solids = new MultiGrid(8);
  solids.hit = (x, z, rad = 0.3) => { let best = null; for (const o of solids.at(x, z)) { let px, pz; if (o.ax === undefined) { px = o.x; pz = o.z; } else { const dx = o.bx - o.ax, dz = o.bz - o.az, l2 = dx * dx + dz * dz || 1; const t = Math.max(0, Math.min(1, ((x - o.ax) * dx + (z - o.az) * dz) / l2)); px = o.ax + dx * t; pz = o.az + dz * t; }
    const d = Math.hypot(x - px, z - pz), pen = o.r + rad - d; if (pen > 0 && (!best || pen > best.depth)) best = { depth: pen, nx: d > 1e-5 ? (x - px) / d : 1, nz: d > 1e-5 ? (z - pz) / d : 0, o }; } return best; };
  const stats = { circles: 0, capsules: 0, placeMs: 0 };

  // ---------- one tile ----------
  // rect: the tile's square. Its roads reach a little past it, and so does what is worked out along them; only what stands inside is kept.
  function* tileSteps({ city, roads, ground, bld, trees, rect = null }) {
    const t1 = performance.now(), mine = [], grid = new Grid(8), boards = [], inR = rect ? (x, z) => x >= rect.x0 && x < rect.x1 && z >= rect.z0 && z < rect.z1 : () => true;
    const own = (tier, x, z) => { const c = cellAt(tier, x, z); if (!c.owned) { c.owned = true; mine.push(c); } return c; };
    const inst = (tier, name, x, y, z, ry = 0, s = 1, ta = null, tb = null, sx = 0, rx = 0) => { if (!inR(x, z)) return; if (roads.decks && roads.decks.covers(x, z, 0.9)) return; /* nothing stands under a flyover or through its deck */ own(tier, x, z).inst.push([name, x, y, z, ry, s, ta, tb, sx, rx]); counts[name] = (counts[name] || 0) + 1; };
    const job = (tier, x, z, fn) => { if (!inR(x, z)) return; own(tier, x, z).jobs.push(fn); };
    const solidC = (x, z, r) => { if (!inR(x, z)) return; const pad = 0.6; grid.add({ x, z, r }, x - r - pad, z - r - pad, x + r + pad, z + r + pad); stats.circles++; };
    const solidS = (ax, az, bx, bz, r) => { if (!inR((ax + bx) / 2, (az + bz) / 2)) return; const pad = 0.6; grid.add({ ax, az, bx, bz, r }, Math.min(ax, bx) - r - pad, Math.min(az, bz) - r - pad, Math.max(ax, bx) + r + pad, Math.max(az, bz) + r + pad); stats.capsules++; };
    const board = (x, z, c, sn, name, kn) => { if (inR(x, z)) boards.push({ x, z, c, sn, name, kn }); };
    yield* placeSteps({ city, roads, ground, bld, trees, inst, job, solidC, solidS, board, rect, R: atlas.R, prints, models, counts });
    solids.attach(grid); stats.placeMs += Math.round(performance.now() - t1);
    return { cells: mine, grid, boards, chunks: mine.filter((c) => c.inst.length || c.jobs.length).map((c) => c.group) };
  }
  const addTile = (o) => run(tileSteps(o));
  function removeTile(h) { solids.detach(h.grid); for (const c of h.cells) { if (c.built) drop(c); cells.delete(c.key); c.gone = true; } const gone = new Set(h.cells); let n = 0; for (const c of list) if (!gone.has(c)) list[n++] = c; list.length = n; }
  const tPlace = 0;

  // ---------- building a cell ----------
  const S = { solid: new Target(32768), decal: new Target(4096), print: new Target(1024), wire: new Wires(16384) };
  const M = new THREE.Matrix4(), Qt = new THREE.Quaternion(), Ps = new THREE.Vector3(), Sc = new THREE.Vector3(), Eu = new THREE.Euler(), v2 = new THREE.Vector2();
  const uPx = mats.wire.userData.uPx; let builtN = 0, buildMs = 0, frameSeen = -1, frameBuilt = 0;
  function build(c) {
    if (c.built || c.gone) return; const t = performance.now(); for (const k in S) { S[k].n = 0; S[k].ni = 0; S[k].ox = c.x; S[k].oz = c.z; } const ctx = { solid: S.solid, decal: S.decal, print: S.print, wire: S.wire, wall: new Geo({ position: 3, normal: 3, uv: 2, color: 3 }), models };
    for (const it of c.inst) { Ps.set(it[1], it[2], it[3]); Qt.setFromEuler(Eu.set(it[9], it[4], 0, 'YXZ')); Sc.set(it[8] || it[5], it[5], it[5]); M.compose(Ps, Qt, Sc); S.solid.add(models.get(it[0]), M.elements, it[6] || undefined, it[7] || undefined); }
    ctx.stamp = (name, x, y, z, ry = 0, s = 1, ta, tb) => { Ps.set(x, y, z); Qt.setFromEuler(Eu.set(0, ry, 0, 'YXZ')); Sc.set(s, s, s); M.compose(Ps, Qt, Sc); S.solid.add(models.get(name), M.elements, ta || undefined, tb || undefined); };
    for (const fn of c.jobs) fn(ctx);
    const add = (geo, mat, cast, order) => { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = true; if (order) m.renderOrder = order; c.group.add(m); c.meshes.push(m); return m; };
    c.tris = S.solid.tris + S.decal.tris + S.print.tris + S.wire.tris + ctx.wall.ni / 3;
    if (!S.solid.empty) add(S.solid.build(), mats.solid, true);
    if (!S.print.empty) add(S.print.build(), mats.print, true);
    if (!ctx.wall.empty) add(ctx.wall.build(c.x, c.z), mats.wall, true);
    if (!S.decal.empty) add(S.decal.build(), mats.decal, false, 3);
    if (!S.wire.empty) { const m = add(S.wire.build(), mats.wire, false, 4); m.receiveShadow = false; m.onBeforeRender = (rnd, sc, cam) => { rnd.getDrawingBufferSize(v2); uPx.value = 1.6 / (cam.projectionMatrix.elements[5] * v2.y); }; }
    c.group.remove(c.sent); c.built = true; builtN++; buildMs += performance.now() - t;
  }
  function drop(c) { for (const m of c.meshes) { c.group.remove(m); m.geometry.dispose(); } c.meshes.length = 0; c.built = false; c.group.add(c.sent); builtN--; }
  // a cell shown before it was built: build at most two a frame so a turn of the head never stalls
  function want(c, frame) { if (c.built) return; if (frame !== frameSeen) { frameSeen = frame; frameBuilt = 0; } if (frameBuilt >= 2) return; frameBuilt++; build(c); }

  // called every frame: get the next nearby cell ready before it is needed, and let go of far ones
  let sweep = 0;
  function update(dt, camera) {
    if (!camera) return; const px = camera.position.x, pz = camera.position.z; let best = null, bd = 1e9;
    for (const c of list) { if (c.built) continue; const d = Math.hypot(c.x - px, c.z - pz) - c.range; if (d < 90 && d < bd) { bd = d; best = c; } }
    if (best) build(best);
    sweep += dt; if (sweep > 2) { sweep = 0; for (const c of list) if (c.built && Math.hypot(c.x - px, c.z - pz) > c.range + KEEP) drop(c); }
  }
  // build everything within reach of a point now (use before the first frame, or in a test)
  function prewarm(x, z, extra = 40) { let n = 0; for (const c of list) if (!c.built && Math.hypot(c.x - x, c.z - z) < c.range + extra) { build(c); n++; } return n; }

  // test helper: one of each named prototype in a row (x0, z0 = first spot, step along +x)
  function showcase(names, x, z, step = 2.6, perRow = 8) { const t = new Target(8192); names.forEach((n, i) => { const tint = [[0.6, 0.08, 0.06], [0.1, 0.25, 0.6], [0.12, 0.42, 0.2], [0.8, 0.78, 0.7]][i % 4]; Ps.set(x + (i % perRow) * step, 0.15, z + Math.floor(i / perRow) * step * 1.4); Qt.identity(); Sc.set(1, 1, 1); M.compose(Ps, Qt, Sc); t.add(models.get(n), M.elements, tint, [0.9, 0.88, 0.8]); }); const m = new THREE.Mesh(t.build(), mats.solid); m.castShadow = m.receiveShadow = true; return m; }
  stats.counts = counts; stats.atlasMs = Math.round(tAtlas); stats.startMs = Math.round(performance.now() - t0); void tPlace;
  Object.defineProperty(stats, 'built', { get: () => builtN }); Object.defineProperty(stats, 'buildMs', { get: () => Math.round(buildMs) }); Object.defineProperty(stats, 'trisBuilt', { get: () => list.reduce((a, c) => a + (c.built ? c.tris : 0), 0) });
  void uniforms;
  return { chunks: [], solids, update, prewarm, stats, materials: mats, cells: list, showcase, protoNames: () => Object.keys(models.defs), tileSteps, addTile, removeTile };
}
