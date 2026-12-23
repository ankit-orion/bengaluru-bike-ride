import earcut from 'earcut';
import { THREE, Geo, pip, run } from './core.js';

export const KERB = 0.15, WATER_Y = -0.3; /* above the far ground plane at -0.4 */ // water lies in a basin below the ground round it, with a stone bank down to it
const LEVEL = { road: 0, sett: 0.012, walk: 0.15, apron: 0.15, grass: 0.15, earth: 0.15, pitch: 0.15, base: 0.15, water: WATER_Y };

// what the ground answers for the whole city, whichever tiles are there: the tiles put their road and water outlines into these two maps
export function makeGroundStore(meta) {
  const { cell, x0, z0 } = meta, roadPolys = new Map(), waterPolys = new Map();
  const onRoad = (x, z) => { const k = Math.floor((x - x0) / cell) + ',' + Math.floor((z - z0) / cell); const l = roadPolys.get(k); if (!l) return false; for (const p of l) { if (!pip(p.o, x, z)) continue; let inHole = false; for (const h of p.h) if (pip(h, x, z)) { inHole = true; break; } if (!inHole) return true; } return false; };
  // is this point over open water? (a road or a bridge over it counts as road)
  const inWater = (x, z) => { const k = Math.floor((x - x0) / cell) + ',' + Math.floor((z - z0) / cell); const l = waterPolys.get(k); if (!l) return false; for (const p of l) { if (!pip(p.o, x, z)) continue; let inHole = false; for (const h of p.h) if (pip(h, x, z)) { inHole = true; break; } if (!inHole) return !onRoad(x, z); } return false; };
  return { roadPolys, waterPolys, onRoad, inWater, forget(keys) { for (const k of keys) { roadPolys.delete(k); waterPolys.delete(k); } } };
}
export function buildGround(city, mats, roads, store) { return run(groundSteps(city, mats, roads, store)); }
// the same, a cell at a time: yields after each cell so that a tile can be laid over many frames
export function* groundSteps(city, mats, roads, store = makeGroundStore(city.meta)) {
  const { cell, x0, z0 } = city.meta; const chunks = []; const roadPolys = store.roadPolys, waterPolys = store.waterPolys, keys = []; let ne = 0;
  for (const [key, layers] of Object.entries(city.cells)) {
    yield 'g1'; keys.push(key);
    const [cx, cz] = key.split(',').map(Number); const group = new THREE.Group(); const ex0 = x0 + cx * cell, ez0 = z0 + cz * cell, ex1 = ex0 + cell, ez1 = ez0 + cell;
    const gx = ex0 + cell / 2, gz = ez0 + cell / 2; group.position.set(gx, 0, gz); /* the cell's shapes are stored from its own middle (see Geo.build) */
    for (const [name, polys] of Object.entries(layers)) { yield 'g2';
      const g = new Geo({ position: 3, normal: 3, uv: 2 }); const y = LEVEL[name]; let np = 0;
      for (const poly of polys) { if ((np += poly.o.length) > 4000) { np = 0; yield 'g3'; }
        const flat = [], holes = []; for (let i = 0; i < poly.o.length; i++) flat.push(poly.o[i] / 100);
        for (const h of poly.h) { holes.push(flat.length / 2); for (let i = 0; i < h.length; i++) flat.push(h[i] / 100); }
        const tris = earcut(flat, holes.length ? holes : null, 2); const base = g.count;
        for (let i = 0; i < flat.length; i += 2) g.v({ position: [flat[i], y, flat[i + 1]], normal: [0, 1, 0], uv: [flat[i], flat[i + 1]] });
        for (let i = 0; i < tris.length; i += 3) { const a = tris[i], b = tris[i + 1], c = tris[i + 2];
          const up = (flat[b * 2 + 1] - flat[a * 2 + 1]) * (flat[c * 2] - flat[a * 2]) - (flat[b * 2] - flat[a * 2]) * (flat[c * 2 + 1] - flat[a * 2 + 1]);
          if (up >= 0) g.tri(base + a, base + b, base + c); else g.tri(base + a, base + c, base + b); }
      }
      if (g.empty) continue; const m = new THREE.Mesh(g.build(gx, gz), mats[name]); m.receiveShadow = true; if (name === 'sett') m.renderOrder = 1; group.add(m);
      if (name === 'water') {
        // remember where the water is, and build the bank: a stone wall from the ground down under the surface, dry above and dark and wet near the water
        const keep = polys.map((p) => ({ o: Float32Array.from(p.o, (v) => v / 100), h: p.h.map((h) => Float32Array.from(h, (v) => v / 100)) })); waterPolys.set(key, keep);
        const bg = new Geo({ position: 3, normal: 3, uv: 2, color: 3 }), eps = 0.02, DRY = [0.6, 0.58, 0.53], DAMP = [0.34, 0.35, 0.31], WET = [0.16, 0.19, 0.17], TOP = [0.72, 0.7, 0.66];
        const atEdge = (ax, az, bx, bz) => (Math.abs(ax - bx) < eps && (Math.abs(ax - ex0) < eps || Math.abs(ax - ex1) < eps)) || (Math.abs(az - bz) < eps && (Math.abs(az - ez0) < eps || Math.abs(az - ez1) < eps));
        const wet = (p, x, z) => { if (!pip(p.o, x, z)) return false; for (const h of p.h) if (pip(h, x, z)) return false; return true; };
        for (const p of keep) for (const ring of [p.o, ...p.h]) { if ((ne += ring.length) > 500) { ne = 0; yield 'g5'; } let run = 0;
          for (let i = 0, n = ring.length; i < n; i += 2) { const ax = ring[i], az = ring[i + 1], bx = ring[(i + 2) % n], bz = ring[(i + 3) % n]; const L = Math.hypot(bx - ax, bz - az); if (L < 0.02 || atEdge(ax, az, bx, bz)) { run += L; continue; }
            let nx = (bz - az) / L, nz = -(bx - ax) / L; if (!wet(p, (ax + bx) / 2 + nx * 0.06, (az + bz) / 2 + nz * 0.06)) { nx = -nx; nz = -nz; } // (nx, nz): out over the water
            const u0 = run / 1.4, u1 = (run + L) / 1.4, lean = 0.22; // the wall leans back a little as a pitched bank does
            const row = (y, off, v, col) => [bg.v({ position: [ax + nx * off, y, az + nz * off], normal: [nx * 0.94, 0.34, nz * 0.94], uv: [u0, v], color: col }), bg.v({ position: [bx + nx * off, y, bz + nz * off], normal: [nx * 0.94, 0.34, nz * 0.94], uv: [u1, v], color: col })];
            const r0 = row(KERB + 0.01, 0, 0, DRY), r1 = row(WATER_Y + 0.22, lean * 0.45, 0.3, DRY), r1b = row(WATER_Y + 0.22, lean * 0.45, 0.3, DAMP), r2 = row(WATER_Y + 0.03, lean * 0.6, 0.45, WET), r3 = row(WATER_Y - 0.9, lean, 1.1, WET);
            bg.quad(r0[0], r0[1], r1[1], r1[0]); bg.quad(r1b[0], r1b[1], r2[1], r2[0]); bg.quad(r2[0], r2[1], r3[1], r3[0]);
            // a coping stone along the top edge, on the land side
            const c0 = bg.v({ position: [ax, KERB + 0.035, az], normal: [0, 1, 0], uv: [u0, 0], color: TOP }), c1 = bg.v({ position: [bx, KERB + 0.035, bz], normal: [0, 1, 0], uv: [u1, 0], color: TOP }), c2 = bg.v({ position: [bx - nx * 0.3, KERB + 0.035, bz - nz * 0.3], normal: [0, 1, 0], uv: [u1, 0.22], color: TOP }), c3 = bg.v({ position: [ax - nx * 0.3, KERB + 0.035, az - nz * 0.3], normal: [0, 1, 0], uv: [u0, 0.22], color: TOP });
            bg.quad(c0, c1, c2, c3); run += L; } }
        if (!bg.empty) { const bm = new THREE.Mesh(bg.build(gx, gz), mats.kerb); bm.receiveShadow = true; group.add(bm); }
      }
      if (name === 'road') { yield 'g4';
        // remember the carriageway for "am I on the road" tests, and raise kerbs along its edge
        const keep = polys.map((p) => ({ o: Float32Array.from(p.o, (v) => v / 100), h: p.h.map((h) => Float32Array.from(h, (v) => v / 100)) })); roadPolys.set(key, keep);
        const kg = new Geo({ position: 3, normal: 3, uv: 2, color: 3 }); const eps = 0.02;
        const onEdge = (ax, az, bx, bz) => (Math.abs(ax - bx) < eps && (Math.abs(ax - ex0) < eps || Math.abs(ax - ex1) < eps)) || (Math.abs(az - bz) < eps && (Math.abs(az - ez0) < eps || Math.abs(az - ez1) < eps));
        for (const p of keep) for (const ring of [p.o, ...p.h]) { if ((ne += ring.length) > 500) { ne = 0; yield 'g5'; } let run = 0;
          for (let i = 0, n = ring.length; i < n; i += 2) { const ax = ring[i], az = ring[i + 1], bx = ring[(i + 2) % n], bz = ring[(i + 3) % n]; if (onEdge(ax, az, bx, bz)) continue; const L = Math.hypot(bx - ax, bz - az); if (L < 0.02) continue;
            const nr = roads.nearest((ax + bx) / 2, (az + bz) / 2, 14, (r) => r.k <= 5); const main = nr && nr.r.k <= 1; const nx = (bz - az) / L, nz = -(bx - ax) / L;
            const pieces = Math.max(1, Math.round(L / 1.2));
            // A kerb on a main road is painted yellow and black a stone at a time, so each stone is its own piece. Everywhere else the
            // stones are one colour, and the whole edge is laid as one piece with the texture running the same number of stones
            // along it: the same picture, from a sixteenth of the points (the kerbs were over half of the city's shapes in memory).
            const step = main ? 1 : pieces;
            for (let s = 0; s < pieces; s += step) { const t0 = s / pieces, t1 = (s + step) / pieces; const yellow = main && (Math.floor((run + s)) % 2 === 0); const col = main ? (yellow ? [0.95, 0.72, 0.08] : [0.09, 0.09, 0.09]) : [0.86, 0.85, 0.82]; const top = main ? [0.8, 0.79, 0.76] : [0.9, 0.89, 0.86]; const KT = KERB + 0.012, KW = 0.17;
              const x0s = ax + (bx - ax) * t0, z0s = az + (bz - az) * t0, x1s = ax + (bx - ax) * t1, z1s = az + (bz - az) * t1, u0 = run + s, u1 = run + s + step;
              // the face looks at the road (its normal is the reverse of the inward one), and a stone lies along the top
              const a = kg.v({ position: [x0s, 0, z0s], normal: [-nx, 0, -nz], uv: [u0, 0], color: col }), b = kg.v({ position: [x1s, 0, z1s], normal: [-nx, 0, -nz], uv: [u1, 0], color: col }), c = kg.v({ position: [x1s, KT, z1s], normal: [-nx, 0, -nz], uv: [u1, 0.15], color: col }), d = kg.v({ position: [x0s, KT, z0s], normal: [-nx, 0, -nz], uv: [u0, 0.15], color: col });
              kg.quad(a, b, c, d);
              const e = kg.v({ position: [x0s, KT, z0s], normal: [0, 1, 0], uv: [u0, 0.2], color: top }), f = kg.v({ position: [x1s, KT, z1s], normal: [0, 1, 0], uv: [u1, 0.2], color: top }), g2 = kg.v({ position: [x1s + nx * KW, KT, z1s + nz * KW], normal: [0, 1, 0], uv: [u1, 0.37], color: top }), h2 = kg.v({ position: [x0s + nx * KW, KT, z0s + nz * KW], normal: [0, 1, 0], uv: [u0, 0.37], color: top });
              kg.quad(e, f, g2, h2); }
            run += pieces; }
        }
        if (!kg.empty) { const km = new THREE.Mesh(kg.build(gx, gz), mats.kerb); km.receiveShadow = true; group.add(km); }
      }
    }
    group.userData = { cx, cz, x: gx, z: gz }; chunks.push(group);
  }
  return { chunks, keys, onRoad: store.onRoad, inWater: store.inWater, store };
}
