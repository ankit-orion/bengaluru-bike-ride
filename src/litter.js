import { THREE, Geo, hash } from './core.js';
import { KERB } from './ground.js';

// Fallen leaves and flowers: thick in the gutter under trees, thinning out across the road and footpath.
function leafAtlas() {
  const n = 256, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'); const q = n / 4;
  for (let i = 0; i < 16; i++) { const cx = (i % 4) * q + q / 2, cy = Math.floor(i / 4) * q + q / 2; const r = hash(i * 7 + 1), r2 = hash(i * 13 + 5);
    g.save(); g.translate(cx, cy); g.rotate(r * 6.283); const L = q * (0.36 + r2 * 0.08), Wd = L * (0.36 + hash(i * 3 + 9) * 0.3);
    if (i % 5 === 4) { // a small fallen flower: five petals
      for (let p = 0; p < 5; p++) { g.rotate(6.283 / 5); g.beginPath(); g.ellipse(0, -L * 0.42, L * 0.2, L * 0.42, 0, 0, 6.3); g.fillStyle = '#fff'; g.fill(); } g.beginPath(); g.arc(0, 0, L * 0.12, 0, 6.3); g.fillStyle = '#b9a58a'; g.fill();
    } else { // a leaf: pointed oval, curled a little, with a midrib
      const bend = (r2 - 0.5) * L * 0.5; g.beginPath(); g.moveTo(0, -L); g.bezierCurveTo(Wd + bend, -L * 0.45, Wd + bend, L * 0.5, 0, L); g.bezierCurveTo(-Wd + bend, L * 0.5, -Wd + bend, -L * 0.45, 0, -L); g.closePath();
      const gr = g.createLinearGradient(-Wd, 0, Wd, 0); gr.addColorStop(0, '#d9d9d9'); gr.addColorStop(0.5, '#ffffff'); gr.addColorStop(1, '#c4c4c4'); g.fillStyle = gr; g.fill();
      g.strokeStyle = 'rgba(90,80,70,0.55)'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(0, -L); g.quadraticCurveTo(bend * 0.6, 0, 0, L); g.stroke();
      if (r > 0.5) { g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(Wd * 0.7, L * (r2 - 0.5), L * 0.2, 0, 6.3); g.fill(); g.globalCompositeOperation = 'source-over'; } }
    g.restore(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

const TINTS = [[0.78, 0.55, 0.06], [0.82, 0.62, 0.1], [0.7, 0.42, 0.05], [0.6, 0.3, 0.06], [0.36, 0.2, 0.08], [0.28, 0.16, 0.07], [0.5, 0.48, 0.1], [0.74, 0.5, 0.04], [0.42, 0.25, 0.09]];

export function buildLitter({ roads, ground, trees }) {
  // Pass 1 (cheap, whole map): remember each metre of kerb that has trees near it. Pass 2 (near the rider only): lay the leaves.
  const CELL = 64, cells = new Map(); const P = { x: 0, z: 0, dx: 0, dz: 0 }; let seed = 1, samples = 0; const rnd = () => hash(seed++);
  for (const r of roads.list) {
    if (r.k > 5 || r.len < 12) continue; const jd = []; for (let i = 0; i < r.j.length; i += 2) jd.push(r.cum[r.j[i]], r.j[i + 1]);
    const clear = (s) => { for (let i = 0; i < jd.length; i += 2) if (Math.abs(s - jd[i]) < jd[i + 1] + 0.6) return false; return true; };
    const ry = (r.sett ? 0.012 : 0) + 0.027, half = r.w / 2;
    for (const side of [-1, 1]) for (let s = 0.5; s < r.len; s += 1) {
      if (!clear(s)) continue; roads.at(r, s, side * half, P); const kx = P.x, kz = P.z;
      let near = 0; for (const t of trees.grid.near(kx, kz, 10)) { const d = Math.hypot(t.x - kx, t.z - kz); if (d < 10) near += 1 - d / 11; }
      if (near <= 0) { if (hash(r.i * 977 + s * 2 + side) > 0.05) continue; near = 0.25; }
      const k = Math.floor(kx / CELL) + ',' + Math.floor(kz / CELL); let c = cells.get(k); if (!c) cells.set(k, (c = { d: [], mesh: null, x: (Math.floor(kx / CELL) + 0.5) * CELL, z: (Math.floor(kz / CELL) + 0.5) * CELL }));
      // "in" points from the kerb toward the middle of the road
      c.d.push(kx, kz, P.dx, P.dz, -side * P.dz, side * P.dx, near, ry, half, r.sw || 0, samples++); }
  }
  for (const c of cells.values()) c.d = new Float32Array(c.d);
  const mat = new THREE.MeshStandardMaterial({ map: leafAtlas(), alphaTest: 0.5, vertexColors: true, flatShading: true, roughness: 0.85, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const group = new THREE.Group(); let live = 0;
  const lay = (c) => { const pos = [], uv = [], col = [], idx = []; let n = 0;
    const leaf = (x, z, y, size) => { const a = rnd() * 6.283, cs = Math.cos(a) * size, sn = Math.sin(a) * size; const t = Math.floor(rnd() * 16), u0 = (t % 4) * 64, v0 = Math.floor(t / 4) * 64; const flower = t % 5 === 4;
      const cl = flower ? (rnd() < 0.8 ? [0.9, 0.62, 0.06] : [0.75, 0.36, 0.42]) : TINTS[Math.floor(rnd() * TINTS.length)]; const sh = (0.5 + rnd() * 0.3) * 255; const tip = rnd() * 0.012;
      pos.push(x - cs + sn, y, z - sn - cs, x + cs + sn, y + tip, z + sn - cs, x + cs - sn, y + tip, z + sn + cs, x - cs - sn, y, z - sn + cs); uv.push(u0, v0, u0 + 64, v0, u0 + 64, v0 + 64, u0, v0 + 64);
      for (let i = 0; i < 4; i++) col.push(Math.min(255, cl[0] * sh), Math.min(255, cl[1] * sh), Math.min(255, cl[2] * sh)); idx.push(n, n + 3, n + 2, n, n + 2, n + 1); n += 4; };
    const d = c.d; for (let i = 0; i < d.length; i += 11) { const kx = d[i], kz = d[i + 1], ax = d[i + 2], az = d[i + 3], ix = d[i + 4], iz = d[i + 5], near = d[i + 6], ry = d[i + 7], half = d[i + 8], sw = d[i + 9]; seed = d[i + 10] * 131 + 7;
      const cnt = Math.min(13, Math.floor(near * 3.6 + rnd()));
      for (let j = 0; j < cnt; j++) { const along = (rnd() - 0.5) * 1.1, u = rnd(); const dd = u < 0.72 ? 0.04 + rnd() * rnd() * 0.5 : 0.3 + rnd() * rnd() * Math.min(3.4, half - 0.3); const x = kx + ax * along + ix * dd, z = kz + az * along + iz * dd; if (!ground.onRoad(x, z)) continue; leaf(x, z, ry + rnd() * 0.004, 0.055 + rnd() * 0.06); }
      // a few on the footpath behind the kerb
      if (sw > 0.6) { const m = Math.floor(near * 1.0 + rnd() * 0.6); for (let j = 0; j < m; j++) { const dd = 0.22 + rnd() * Math.min(1.6, sw - 0.3), along = (rnd() - 0.5) * 1.1; const x = kx + ax * along - ix * dd, z = kz + az * along - iz * dd; if (ground.onRoad(x, z)) continue; leaf(x, z, KERB + 0.016 + rnd() * 0.004, 0.045 + rnd() * 0.045); } } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Uint8Array(uv.map((v) => Math.min(255, v))), 2, true)); g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(col), 3, true)); g.setIndex(n > 65535 ? new THREE.BufferAttribute(new Uint32Array(idx), 1) : new THREE.BufferAttribute(new Uint16Array(idx), 1)); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat); m.receiveShadow = true; return m; };
  let tick = 0;
  const update = (camera) => { if (tick++ % 12) return; const cx = camera.position.x, cz = camera.position.z, low = camera.position.y < 70; let built = 0;
    for (const c of cells.values()) { const d = Math.hypot(c.x - cx, c.z - cz);
      if (low && d < 150 && !c.mesh && built < 3) { c.mesh = lay(c); group.add(c.mesh); built++; live++; }
      if (c.mesh) { if (!low || d > 260) { group.remove(c.mesh); c.mesh.geometry.dispose(); c.mesh = null; live--; } else c.mesh.visible = d < 135; } } };
  return { group, update, get live() { return live; }, cells: cells.size, samples };
}
