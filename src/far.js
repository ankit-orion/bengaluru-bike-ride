import { THREE, rng } from './core.js';

// Low blocks beyond the mapped area, so the city runs on to the horizon instead of stopping at an edge.
export function buildFar(city) {
  const B = city.meta.bound, r = rng(4242), group = new THREE.Group();
  const cx = (B.x0 + B.x1) / 2, cz = (B.z0 + B.z1) / 2, R = 3400, step = 36;
  const ground = new THREE.Mesh(new THREE.CircleGeometry(R + 2600, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x77786f, roughness: 1 }));
  ground.position.set(cx, -1.45, cz); /* under the water basins (the water lies at -0.3, its banks go down to -1.2) */ ground.receiveShadow = false; group.add(ground);
  const spots = [];
  for (let x = cx - R; x < cx + R; x += step) for (let z = cz - R; z < cz + R; z += step) {
    const d = Math.hypot(x - cx, z - cz); if (d > R) continue;
    if (x > B.x0 + 10 && x < B.x1 - 10 && z > B.z0 + 10 && z < B.z1 - 10) continue;
    const street = (Math.floor(x / step) % 4 === 0) || (Math.floor(z / step) % 5 === 0); if (street) continue;
    const park = Math.sin(x * 0.0031 + 1.7) * Math.cos(z * 0.0027 - 0.4) > 0.72; if (park) { if (r() < 0.7) continue; }
    if (r() < 0.12) continue; spots.push([x + (r() - 0.5) * 8, z + (r() - 0.5) * 8, d]);
  }
  const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0); geo.deleteAttribute('uv');
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
  const im = new THREE.InstancedMesh(geo, mat, spots.length); im.castShadow = false; im.receiveShadow = false; im.frustumCulled = false;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
  const pal = [0xd9d2c2, 0xcfc8b6, 0xe2dccf, 0xc4beb0, 0xb9b6ae, 0xd8c7a8, 0xc9b9a0, 0xa9b4bd, 0xd6c2b4, 0xbfc7c0, 0xe0d5b8, 0x9aa3ad];
  spots.forEach(([x, z, d], i) => {
    const tall = r(); const h = tall > 0.985 ? 55 + r() * 60 : tall > 0.93 ? 24 + r() * 26 : 5 + r() * 12;
    const w = 14 + r() * 16, l = 14 + r() * 16;
    q.setFromAxisAngle(up, (r() < 0.8 ? 0 : (r() - 0.5) * 0.6) + 0.12); p.set(x, 0, z); s.set(w, h, l); m.compose(p, q, s); im.setMatrixAt(i, m);
    c.setHex(pal[Math.floor(r() * pal.length)]).multiplyScalar(0.72 + r() * 0.2); im.setColorAt(i, c);
  });
  im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; group.add(im);
  // dark green clumps for tree cover between the blocks
  const tg = new THREE.IcosahedronGeometry(1, 0); const tm = new THREE.MeshStandardMaterial({ color: 0x3f5a34, roughness: 1 });
  const n = Math.floor(spots.length * 0.9), tim = new THREE.InstancedMesh(tg, tm, n); tim.frustumCulled = false;
  for (let i = 0; i < n; i++) { const sp = spots[Math.floor(r() * spots.length)]; const rr = 5 + r() * 6; p.set(sp[0] + (r() - 0.5) * 44, rr * 0.9, sp[1] + (r() - 0.5) * 44); s.set(rr * 1.3, rr, rr * 1.3); q.identity(); m.compose(p, q, s); tim.setMatrixAt(i, m); }
  tim.instanceMatrix.needsUpdate = true; group.add(tim);
  return { group, count: spots.length };
}
