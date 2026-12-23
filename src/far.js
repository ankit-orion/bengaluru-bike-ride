import { THREE, hash } from './core.js';

// Low blocks wherever the real city is not there: beyond the mapped area, and over the parts of it that are too far from
// the rider to be loaded. So the city runs on to the horizon instead of stopping at an edge. The blocks stand on a fixed
// lattice (a spot always gets the same block), in squares the size of a city tile: a square is made when it comes within
// sight without its real tile, and thrown away when the real tile arrives or it falls behind.
export function buildFar(city) {
  const meta = city.meta, TS = meta.tile ? meta.tile * meta.cell : 2048, X0 = meta.x0, Z0 = meta.z0, group = new THREE.Group(), R = 3400, step = 36;
  const ground = new THREE.Mesh(new THREE.CircleGeometry(R + 2600, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x77786f, roughness: 1 }));
  ground.position.set(0, -1.45, 0); /* under the water basins (the water lies at -0.3, its banks go down to -1.2) */ ground.receiveShadow = false; ground.frustumCulled = false; group.add(ground);
  const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0); geo.deleteAttribute('uv');
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
  // dark green clumps for tree cover between the blocks
  const tg = new THREE.IcosahedronGeometry(1, 0), tm = new THREE.MeshStandardMaterial({ color: 0x3f5a34, roughness: 1 });
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
  const pal = [0xd9d2c2, 0xcfc8b6, 0xe2dccf, 0xc4beb0, 0xb9b6ae, 0xd8c7a8, 0xc9b9a0, 0xa9b4bd, 0xd6c2b4, 0xbfc7c0, 0xe0d5b8, 0x9aa3ad];
  const squares = new Map(); let count = 0;
  function make(tx, tz) {
    const ax = X0 + tx * TS, az = Z0 + tz * TS, spots = [];
    for (let ix = Math.ceil(ax / step); ix * step < ax + TS; ix++) for (let iz = Math.ceil(az / step); iz * step < az + TS; iz++) {
      const x = ix * step, z = iz * step, sd = ((ix * 73856093) ^ (iz * 19349663)) & 0x3fffff, r = (k) => hash(sd * 13 + k);
      if (ix % 4 === 0 || iz % 5 === 0) continue; /* streets */
      if (Math.sin(x * 0.0031 + 1.7) * Math.cos(z * 0.0027 - 0.4) > 0.72 && r(1) < 0.7) continue; /* parks */
      if (r(2) < 0.12) continue; spots.push(x + (r(3) - 0.5) * 8, z + (r(4) - 0.5) * 8, sd);
    }
    const n = spots.length / 3; if (!n) return { im: null, tim: null, n: 0 };
    const im = new THREE.InstancedMesh(geo, mat, n); im.castShadow = false; im.receiveShadow = false;
    for (let i = 0; i < n; i++) { const sd = spots[i * 3 + 2], r = (k) => hash(sd * 13 + k), tall = r(5); const h = tall > 0.985 ? 55 + r(6) * 60 : tall > 0.93 ? 24 + r(6) * 26 : 5 + r(6) * 12;
      q.setFromAxisAngle(up, (r(9) < 0.8 ? 0 : (r(10) - 0.5) * 0.6) + 0.12); p.set(spots[i * 3], 0, spots[i * 3 + 1]); s.set(14 + r(7) * 16, h, 14 + r(8) * 16); m.compose(p, q, s); im.setMatrixAt(i, m);
      c.setHex(pal[Math.floor(r(11) * pal.length)]).multiplyScalar(0.72 + r(12) * 0.2); im.setColorAt(i, c); }
    im.computeBoundingSphere(); group.add(im);
    const nt = Math.floor(n * 0.9), tim = new THREE.InstancedMesh(tg, tm, Math.max(1, nt)); tim.count = nt;
    for (let i = 0; i < nt; i++) { const sd = spots[i * 3 + 2], r = (k) => hash(sd * 13 + k), rr = 5 + r(14) * 6; p.set(spots[i * 3] + (r(15) - 0.5) * 44, rr * 0.9, spots[i * 3 + 1] + (r(16) - 0.5) * 44); s.set(rr * 1.3, rr, rr * 1.3); q.identity(); m.compose(p, q, s); tim.setMatrixAt(i, m); }
    tim.computeBoundingSphere(); group.add(tim); count += n; return { im, tim, n };
  }
  function drop(k) { const o = squares.get(k); squares.delete(k); if (!o || !o.im) return; group.remove(o.im, o.tim); o.im.dispose(); o.tim.dispose(); count -= o.n; }
  // x, z: where the eye is. present(tx, tz): is the real tile there (then no blocks stand on it).
  // Makes at most `most` new squares a call, nearest first; returns true when there is nothing left to make.
  function update(x, z, present, most = 2) {
    ground.position.x = x; ground.position.z = z; const cx = Math.floor((x - X0) / TS), cz = Math.floor((z - Z0) / TS), want = [];
    for (let tx = cx - 2; tx <= cx + 2; tx++) for (let tz = cz - 2; tz <= cz + 2; tz++) { const ax = X0 + tx * TS, az = Z0 + tz * TS, d = Math.hypot(Math.max(ax - x, 0, x - ax - TS), Math.max(az - z, 0, z - az - TS)); if (d < R && !(present && present(tx, tz))) want.push([d, tx + ',' + tz, tx, tz]); }
    const keep = new Set(want.map((w) => w[1])); for (const k of [...squares.keys()]) if (!keep.has(k)) drop(k);
    want.sort((a, b) => a[0] - b[0]); let made = 0, left = 0; for (const w of want) { if (squares.has(w[1])) continue; if (made < most) { squares.set(w[1], make(w[2], w[3])); made++; } else left++; }
    return !left;
  }
  return { group, update, get count() { return count; }, squares };
}
