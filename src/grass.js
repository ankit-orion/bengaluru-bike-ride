import { THREE } from './core.js';
import { macro } from './materials.js';

// Grass blades on the park and verge polygons. The clumps are photographs (side views rasterised from the Poly Haven
// scan grass_medium_01, CC0, by pipeline/trees/grass.mjs); each tuft is two crossed cards carrying one clump each.
// Tufts exist only around the camera: thick up to about 22 m, thinning to nothing by about 56 m, where the ground
// picture takes over. Their colour is pulled to the ground picture's own green so that there is no visible edge.
const BASE = '/trees/';
export const GRASS = { tile: 8, perM2: 26, near: 15, far: 50, max: 37000, level: 0.15, scale: 1.2, perFrame: 3, cache: 400 };

export async function buildGrass({ city, ground, uniforms }) {
  const C = GRASS, meta = await (await fetch(BASE + 'grass.json')).json(); const loader = new THREE.TextureLoader();
  const [tc, ta] = await Promise.all([loader.loadAsync(BASE + meta.color), loader.loadAsync(BASE + meta.alpha)]); tc.colorSpace = THREE.SRGBColorSpace; tc.anisotropy = 4; ta.anisotropy = 4;
  // lawn clumps first, the two tall weeds last (they are used now and then)
  const order = [...meta.tiles.filter((t) => !t.name.startsWith('tall')), ...meta.tiles.filter((t) => t.name.startsWith('tall'))], nLawn = order.filter((t) => !t.name.startsWith('tall')).length;
  const U = { uTime: uniforms.uTime, uGrass: { value: tc }, uGrassA: { value: ta }, uMacro: { value: macro() }, uRect: { value: order.map((t) => new THREE.Vector4(t.u0, t.v0, t.u1, t.v1)) }, uSize: { value: order.map((t) => new THREE.Vector2(t.w, t.h)) },
    uMatch: { value: new THREE.Vector3(...meta.match.map((v) => 1 + (v - 1) * 0.85)) }, uRange: { value: new THREE.Vector4(C.near, C.far, C.level, C.scale) }, uSink: { value: meta.base * 0.36 } };

  // two crossed cards a tuft; position = (across -0.5..0.5, up 0..1, which card)
  const g = new THREE.InstancedBufferGeometry(), P = [], N = [], I = [];
  for (let q = 0; q < 2; q++) { const b = q * 4; P.push(-0.5, 0, q, 0.5, 0, q, 0.5, 1, q, -0.5, 1, q); for (let k = 0; k < 4; k++) N.push(0, 1, 0); I.push(b, b + 1, b + 2, b, b + 2, b + 3); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setIndex(I);
  const inst = new THREE.InstancedBufferAttribute(new Float32Array(C.max * 4), 4); inst.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aG', inst); g.instanceCount = 0;
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);

  // The blades leave no mark in the depth picture: the game's ambient-occlusion pass reads it and would turn a lawn of little cards nearly black.
  // So the grass is drawn after everything else that is solid (which still hides it), far tiles first.
  const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, alphaTest: 0.5, alphaToCoverage: true, roughness: 0.9, metalness: 0, depthWrite: false });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      attribute vec4 aG; uniform float uTime, uSink; uniform vec4 uRange; uniform vec4 uRect[${order.length}]; uniform vec2 uSize[${order.length}];
      varying vec2 vGuv; varying vec2 vWxz; varying float vUp; varying float vShade;`)
      .replace('#include <begin_vertex>', /* glsl */`
        float seed = aG.w, q = position.z; vec2 at = aG.xy;
        float dist = distance( cameraPosition, vec3( at.x, uRange.z, at.y ) );
        float keep = 1.0 - smoothstep( uRange.x, uRange.y, dist ); keep *= keep;
        float grow = clamp( ( keep - aG.z ) * 5.0, 0.0, 1.0 );                    // a tuft sinks into the ground as its turn to go comes
        int ti = fract( seed * 61.7 + q * 0.37 ) < 0.035 ? ${nLawn} + int( mod( q + floor( seed * 8.0 ), ${(order.length - nLawn).toFixed(1)} ) ) : int( floor( fract( seed * 23.1 + q * 0.29 ) * ${nLawn.toFixed(1)} ) );
        vec4 rect = uRect[ ti ]; vec2 sz = uSize[ ti ];
        float sc = uRange.w * ( 0.8 + 0.55 * fract( seed * 7.7 ) ), ang = seed * 6.2832 + q * 1.5708, w = sz.x * sc, h = sz.y * sc * ( 0.8 + 0.45 * fract( seed * 3.3 + q * 0.5 ) ) * grow;
        vec2 dir = vec2( cos( ang ), sin( ang ) ), nor = vec2( - dir.y, dir.x );
        vec3 transformed = vec3( at.x, uRange.z - uSink * sc, at.y ); transformed.xz += dir * position.x * w + nor * 0.1 * w; transformed.y += position.y * h;
        // wind: tips lean and come back, in slow waves that travel across the lawn
        { float t = uTime, wave = 0.6 + 0.4 * sin( t * 0.45 + ( at.x + at.y ) * 0.07 ), k = position.y * position.y * h;
          transformed.xz += vec2( sin( t * 1.7 + at.x * 0.9 + at.y * 0.6 + seed * 3.0 ), cos( t * 1.4 - at.x * 0.5 + at.y * 0.8 ) ) * 0.22 * k * wave; }
        vGuv = vec2( mix( rect.x, rect.z, position.x + 0.5 ), mix( rect.y, rect.w, position.y ) ); vWxz = transformed.xz; vUp = position.y * sz.y / 0.16;
        vShade = 0.9 + 0.22 * fract( seed * 5.3 );`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      uniform sampler2D uGrass, uGrassA, uMacro; uniform vec3 uMatch; varying vec2 vGuv; varying vec2 vWxz; varying float vUp; varying float vShade;`)
      .replace('#include <map_fragment>', /* glsl */`
        { vec3 gc = texture2D( uGrass, vGuv ).rgb * uMatch; float mv = texture2D( uMacro, vWxz * 0.015625 ).r, mv2 = texture2D( uMacro, vWxz * 0.00359375 + 0.37 ).r;
          gc *= 0.75 + 0.5 * ( mv * 0.6 + mv2 * 0.4 );                              // the same slow blotches the ground has
          gc *= mix( 0.9, 1.25, smoothstep( 0.0, 0.8, vUp ) ) * vShade;             // darker down between the blades
          diffuseColor.rgb *= gc; diffuseColor.a = texture2D( uGrassA, vGuv ).g; }`)
      .replace('#include <alphatest_fragment>', '{ float a = diffuseColor.a; a = clamp( ( a - 0.45 ) / max( fwidth( a ), 0.0001 ) + 0.5, 0.0, 1.0 ); if ( a <= 0.0 ) discard; diffuseColor.a = a; }')
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''));   // lit like the ground it stands on, from both sides
  };
  mat.customProgramCacheKey = () => 'scangrass';
  const mesh = new THREE.Mesh(g, mat); mesh.name = 'grass'; mesh.frustumCulled = false; mesh.renderOrder = 6; mesh.castShadow = false; mesh.receiveShadow = true; mesh.userData = { x: 0, z: 0, range: 1e9 };

  // ---- where grass is: the map's grass polygons, by 256 m cell ----
  const { cell, x0, z0 } = city.meta, polys = new Map();
  // the cells of a tile that has arrived (and, with removeCells, of one that has gone): the tufts already worked out are forgotten, since some were made when there was no grass to stand on
  // only the tufts that stand in those cells are worked out again
  const forget = (keys) => { if (!keys.size) return; for (const key of [...tiles.keys()]) { const c = key.indexOf(','), tx = +key.slice(0, c), tz = +key.slice(c + 1); if (keys.has(Math.floor(((tx + 0.5) * C.tile - x0) / cell) + ',' + Math.floor(((tz + 0.5) * C.tile - z0) / cell))) tiles.delete(key); } api.pending = true; };
  const addCells = (cells) => { const ks = new Set(); for (const [key, layers] of Object.entries(cells || {})) { if (!layers.grass || !layers.grass.length) continue; ks.add(key);
    polys.set(key, layers.grass.map((p) => { const o = Float32Array.from(p.o, (v) => v / 100), h = (p.h || []).map((r) => Float32Array.from(r, (v) => v / 100)); let ax = 1e9, az = 1e9, bx = -1e9, bz = -1e9; for (let i = 0; i < o.length; i += 2) { ax = Math.min(ax, o[i]); bx = Math.max(bx, o[i]); az = Math.min(az, o[i + 1]); bz = Math.max(bz, o[i + 1]); } return { o, h, ax, az, bx, bz }; })); } forget(ks); };
  const removeCells = (keys) => { const ks = new Set(); for (const k of keys) if (polys.delete(k)) ks.add(k); forget(ks); };
  const pip = (r, x, z) => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { const az = r[i + 1], bz = r[j + 1]; if ((az > z) !== (bz > z) && x < ((r[j] - r[i]) * (z - az)) / (bz - az) + r[i]) c = !c; } return c; };
  const onGrass = (x, z) => { const l = polys.get(Math.floor((x - x0) / cell) + ',' + Math.floor((z - z0) / cell)); if (!l) return false;
    for (const p of l) { if (x < p.ax || x > p.bx || z < p.az || z > p.bz || !pip(p.o, x, z)) continue; let hole = false; for (const h of p.h) if (pip(h, x, z)) { hole = true; break; } if (!hole) return true; } return false; };
  const mayHave = (tx, tz) => { const ax = tx * C.tile, az = tz * C.tile, bx = ax + C.tile, bz = az + C.tile; for (let cx = Math.floor((ax - x0) / cell); cx <= Math.floor((bx - x0) / cell); cx++) for (let cz = Math.floor((az - z0) / cell); cz <= Math.floor((bz - z0) / cell); cz++) { const l = polys.get(cx + ',' + cz); if (l) for (const p of l) if (p.ax < bx && p.bx > ax && p.az < bz && p.bz > az) return true; } return false; };
  // one 8 m tile of tufts: x, z, turn (0..1: the order in which tufts go as the tile gets far), seed. Spread so that any first part of the list still covers the tile evenly.
  const perTile = Math.round(C.perM2 * C.tile * C.tile), tiles = new Map(), EMPTY = new Float32Array(0);
  const makeTile = (tx, tz) => { if (!mayHave(tx, tz)) return EMPTY; const out = new Float32Array(perTile * 4); let n = 0, s = (Math.imul(tx, 73856093) ^ Math.imul(tz, 19349663)) >>> 0; const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; const ox = rnd(), oz = rnd();
    for (let i = 0; i < perTile; i++) { const x = (tx + ((ox + (i + 1) * 0.7548776662) % 1)) * C.tile, z = (tz + ((oz + (i + 1) * 0.5698402910) % 1)) * C.tile, seed = rnd(); if (!onGrass(x, z)) continue; out[n * 4] = x; out[n * 4 + 1] = z; out[n * 4 + 2] = Math.min(0.985, (i + rnd()) / perTile); out[n * 4 + 3] = seed; n++; }
    return n ? out.subarray(0, n * 4) : EMPTY; };

  const frustum = new THREE.Frustum(), pm = new THREE.Matrix4(), box = new THREE.Box3(), last = new THREE.Matrix4().set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0), want = [], sel = [];
  const api = { chunks: [mesh], mesh, stats: { tufts: 0, tiles: 0, made: 0 }, onGrass, addCells, removeCells,
    update(camera) {
      camera.updateMatrixWorld(); if (last.equals(camera.matrixWorld) && !api.pending) return; last.copy(camera.matrixWorld); api.pending = false;
      const cp = camera.position, arr = inst.array; let n = 0, made = 0; api.stats.tiles = 0;
      if (cp.y - C.level < C.far) {
        frustum.setFromProjectionMatrix(pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)); want.length = 0;
        for (let tx = Math.floor((cp.x - C.far) / C.tile); tx <= Math.floor((cp.x + C.far) / C.tile); tx++) for (let tz = Math.floor((cp.z - C.far) / C.tile); tz <= Math.floor((cp.z + C.far) / C.tile); tz++) {
          const ax = tx * C.tile, az = tz * C.tile, dx = Math.max(ax - cp.x, 0, cp.x - ax - C.tile), dz = Math.max(az - cp.z, 0, cp.z - az - C.tile), d = Math.hypot(dx, dz, cp.y - C.level); if (d >= C.far) continue;
          box.min.set(ax - 0.3, C.level - 0.05, az - 0.3); box.max.set(ax + C.tile + 0.3, C.level + 0.6, az + C.tile + 0.3); if (!frustum.intersectsBox(box)) continue; want.push([d, tx, tz]); }
        want.sort((a, b) => a[0] - b[0]);
        for (const [d, tx, tz] of want) { const key = tx + ',' + tz; let t = tiles.get(key);
          if (!t) { if (made >= C.perFrame && d > 12) { api.pending = true; continue; } t = makeTile(tx, tz); made++; tiles.set(key, t); if (tiles.size > C.cache) tiles.delete(tiles.keys().next().value); }
          if (!t.length) continue;
          // the shader's curve is (1 - smoothstep)^2; tufts whose turn is past it are not sent at all
          const s = Math.min(1, Math.max(0, (d - C.near) / (C.far - C.near))), k = 1 - s * s * (3 - 2 * s), lim = k * k; let m = t.length / 4; if (lim < 0.985) { let lo = 0, hi = m; while (lo < hi) { const mid = (lo + hi) >> 1; if (t[mid * 4 + 2] < lim) lo = mid + 1; else hi = mid; } m = lo; }
          if (n + m > C.max) m = C.max - n; if (m <= 0) continue; sel.push(t, m); n += m; api.stats.tiles++; }
        for (let q = sel.length - 2, w = 0; q >= 0; q -= 2) { const m = sel[q + 1]; arr.set(sel[q].subarray(0, m * 4), w * 4); w += m; } sel.length = 0;
      }
      g.instanceCount = n; api.stats.tufts = n; api.stats.made += made;
      if (n) { inst.clearUpdateRanges(); inst.addUpdateRange(0, n * 4); inst.needsUpdate = true; }
    } };
  // steps itself just before the scene is drawn; calling update(camera) from outside as well does no harm
  let cam = null; mesh.onBeforeRender = (r, s, camera) => { if (camera.isPerspectiveCamera) cam = camera; };
  mesh.updateMatrixWorld = function (force) { if (cam && api.auto !== false) api.update(cam); THREE.Mesh.prototype.updateMatrixWorld.call(this, force); };
  addCells(city.cells);
  return api;
}
