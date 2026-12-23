import { THREE, Geo, Grid, hash, run } from './core.js';
import { KERB } from './ground.js';

// Shop boards carry the real names recorded on OpenStreetMap, at the shopfront nearest to where each
// place is mapped. Kannada is shown only where the map itself records it. A shop bay with no mapped
// name gets no board. Lettering and colours are plain designs, not copies of anyone's real signboard.
const LOOK = [['#ffffff', '#b3131b'], ['#ffd400', '#1d1d1d'], ['#b3131b', '#ffffff'], ['#0d3b8c', '#ffffff'], ['#0b6b3a', '#fff3c2'], ['#111111', '#f4c430'], ['#5c0f1f', '#f6e7c1'], ['#f47b20', '#ffffff'], ['#f2efe6', '#1f3a5f'], ['#1f7a8c', '#ffffff'], ['#3a2a6b', '#ffe9a6'], ['#e9e6dc', '#0b6b3a'], ['#1d1d1f', '#ffffff'], ['#f7f4ec', '#111111']];
const FONT_KN = '"Noto Sans Kannada","Kannada Sangam MN","Kannada MN","Tunga",sans-serif';
const FONTS = ['800 %px "Arial Narrow","Helvetica Neue",Arial,sans-serif', '700 %px Georgia,"Times New Roman",serif', '900 %px "Helvetica Neue",Arial,sans-serif', '700 %px "Trebuchet MS",Verdana,sans-serif', '600 %px "Avenir Next","Helvetica Neue",Arial,sans-serif'];
const fit = (g, text, font, size, maxW) => { let s = size; g.font = font.replace('%', s); while (g.measureText(text).width > maxW && s > 10) { s -= 1; g.font = font.replace('%', s); } return s; };
const strHash = (t) => { let h = 2166136261; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; };
const twoLines = (t) => { const w = t.split(' '); if (w.length < 2) return [t]; let best = 1, bd = 1e9; for (let i = 1; i < w.length; i++) { const d = Math.abs(w.slice(0, i).join(' ').length - w.slice(i).join(' ').length); if (d < bd) { bd = d; best = i; } } return [w.slice(0, best).join(' '), w.slice(best).join(' ')]; };

// everything at once for one city (the old way, and the test pages)
export function buildSigns(city, fronts, roads, lowtex) { const sys = makeSigns(city.meta, lowtex), h = run(sys.tileSteps(city, fronts, roads, [])); return { chunks: h.chunks, boards: new THREE.Group(), count: h.count, mapped: h.mapped, bays: h.bays }; }

// Signboards for the whole city, a tile at a time: tileSteps() makes one tile's boards (in steps), remove() throws them away.
// A board's picture is only drawn when the rider first comes near it, and is let go again once it is far behind.
export function makeSigns(meta, lowtex) {
  const COLS = 5, CW = lowtex ? 256 : 384, CH = CW / 4, k = CW / 512, MAXROWS = Math.floor(4096 / CH), { cell, x0, z0 } = meta;
  const blank = new THREE.DataTexture(new Uint8Array([70, 70, 72, 255]), 1, 1); blank.colorSpace = THREE.SRGBColorSpace; blank.needsUpdate = true;
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.5, metalness: 0.6 }), pmat = new THREE.MeshStandardMaterial({ color: 0x70757a, roughness: 0.5, metalness: 0.7 });
  const live = new Set(); const total = { placed: 0, named: 0, bays: 0, streetBoards: 0 };
  // draw a sheet the first time its boards are shown, and drop the sheets of boards now far away
  const lazy = (c, mat, draw) => (renderer, scene, camera) => { if (c.tex || c.gone) return; c.tex = draw(c); mat.map = c.tex; live.add(c); for (const o of live) if (o !== c && Math.hypot(o.x - camera.position.x, o.z - camera.position.z) > 950) { o.tex.dispose(); o.tex = null; o.mat.map = blank; live.delete(o); } };
  const drawShops = (c) => { const rows = Math.ceil(c.list.length / COLS); const cv = document.createElement('canvas'); cv.width = COLS * CW; cv.height = rows * CH; const g = cv.getContext('2d');
    c.list.forEach((sl, idx) => { const en = sl.place[3] || '', kn = sl.place[4] || ''; const hv = strHash(en + kn); const look = LOOK[Math.floor(hv * LOOK.length)], font = FONTS[Math.floor(((hv * 97) % 1) * FONTS.length)]; const x = (idx % COLS) * CW, y = Math.floor(idx / COLS) * CH; g.save(); g.translate(x, y); g.beginPath(); g.rect(0, 0, CW, CH); g.clip();
      g.fillStyle = look[0]; g.fillRect(0, 0, CW, CH); const gr = g.createLinearGradient(0, 0, 0, CH); gr.addColorStop(0, 'rgba(255,255,255,0.10)'); gr.addColorStop(1, 'rgba(0,0,0,0.14)'); g.fillStyle = gr; g.fillRect(0, 0, CW, CH);
      g.strokeStyle = look[1]; g.globalAlpha = 0.5; g.lineWidth = 3 * k; g.strokeRect(5 * k, 5 * k, CW - 10 * k, CH - 10 * k); g.globalAlpha = 1; g.fillStyle = look[1]; g.textAlign = 'center'; g.textBaseline = 'middle'; const E = /^[a-z]+[A-Z]/.test(en) ? en : en.toUpperCase(); /* a name that is spelt with a small first letter and a capital inside (takeUforward) keeps its own spelling */
      if (kn && en) { fit(g, kn, '600 %px ' + FONT_KN, 34 * k, CW - 40 * k); g.fillText(kn, CW / 2, 36 * k); fit(g, E, font, 50 * k, CW - 36 * k); g.fillText(E, CW / 2, 86 * k); }
      else if (kn) { fit(g, kn, '600 %px ' + FONT_KN, 56 * k, CW - 40 * k); g.fillText(kn, CW / 2, 64 * k); }
      else { const ln = E.length > 18 ? twoLines(E) : [E]; if (ln.length === 2) { const sz = Math.min(fit(g, ln[0], font, 46 * k, CW - 36 * k), fit(g, ln[1], font, 46 * k, CW - 36 * k)); g.font = font.replace('%', sz); g.fillText(ln[0], CW / 2, 40 * k); g.fillText(ln[1], CW / 2, 90 * k); } else { fit(g, E, font, 64 * k, CW - 36 * k); g.fillText(E, CW / 2, 66 * k); } }
      for (let d = 0; d < 14; d++) { const a = hash(idx * 31 + d * 7), b = hash(idx * 17 + d * 13); g.fillStyle = `rgba(${a < 0.5 ? '255,255,255' : '60,50,40'},${0.02 + b * 0.05})`; g.fillRect(a * CW, b * CH, 20 + a * 120, 2 + b * 14); }
      g.restore(); });
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; return tex; };
  // street-name sheets: one row per name and colour. Kannada over English, both straight from the map; a plain design of our own
  // (green on tall posts along the street, blue at the mouth of a street), not a copy of any civic board.
  const SW = 512, SH = 128, SANS = '700 %px "Helvetica Neue",Arial,sans-serif';
  const drawNames = (c) => { const cv = document.createElement('canvas'); cv.width = SW; cv.height = SH * c.rows.length; const g = cv.getContext('2d');
    c.rows.forEach((nm, i) => { const w = nm.blue ? 384 : SW; g.save(); g.translate(0, i * SH); g.fillStyle = nm.blue ? '#1c4e9a' : '#0a5c33'; g.fillRect(0, 0, SW, SH); g.strokeStyle = '#fff'; g.lineWidth = 5; g.strokeRect(7, 7, w - 14, SH - 14); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; const E = nm.name.toUpperCase();
      if (nm.kn) { fit(g, nm.kn, '600 %px ' + FONT_KN, 40, w - 42); g.fillText(nm.kn, w / 2, 40); fit(g, E, SANS, 38, w - 42); g.fillText(E, w / 2, 90); } else { fit(g, E, SANS, 46, w - 42); g.fillText(E, w / 2, 66); }
      for (let d = 0; d < 10; d++) { const a = hash(i * 31 + d * 7 + 3), b = hash(i * 17 + d * 13 + 5); g.fillStyle = `rgba(${a < 0.5 ? '255,255,255' : '40,30,20'},${0.03 + b * 0.06})`; g.fillRect(a * w, b * SH, 10 + a * 60, 2 + b * 6); } g.restore(); });
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; return tex; };

  // fronts: the street-facing walls of this tile's buildings. roads: this tile's roads. mouth: the blue boards the clutter stood at street mouths.
  function* tileSteps(city, fronts, roads, mouth = []) {
    // one slot per shop bay along each street-facing wall
    const slots = []; const sgrid = new Grid(24);
    fronts.forEach((f) => { const n = Math.max(1, Math.min(6, Math.floor(f.L / 4.2))); const seg = f.L / n; for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; const sl = { f, x: f.ax + (f.bx - f.ax) * t, z: f.az + (f.bz - f.az) * t, w: Math.min(3.6, seg - 0.4), place: null }; if (sl.w < 1.6) continue; slots.push(sl); sgrid.add(sl, sl.x, sl.z, sl.x, sl.z); } });
    yield 's1';
    // give each mapped place the nearest free bay, closest matches first
    const named = city.places.filter((p) => p[3] || p[4]); const tmp = []; const want = [];
    for (const p of named) { let bd = 30, bs = null; for (const sl of sgrid.near(p[0], p[1], 30, tmp)) { const d = Math.hypot(sl.x - p[0], sl.z - p[1]); if (d < bd) { bd = d; bs = sl; } } if (bs) want.push({ p, d: bd }); }
    want.sort((a, b) => a.d - b.d); let placed = 0; yield 's2';
    for (const wnt of want) { const p = wnt.p; let bd = 30, bs = null; for (const sl of sgrid.near(p[0], p[1], 30, tmp)) { if (sl.place) continue; const d = Math.hypot(sl.x - p[0], sl.z - p[1]); if (d < bd) { bd = d; bs = sl; } } if (bs) { bs.place = p; placed++; } }
    yield 's3';
    const cells = new Map(); let dropped = 0; const made = [], chunks = [];
    for (const sl of slots) { if (!sl.place) continue; const kk = Math.floor((sl.x - x0) / cell) + ',' + Math.floor((sl.z - z0) / cell); let c = cells.get(kk); if (!c) cells.set(kk, (c = { list: [] })); if (c.list.length >= COLS * MAXROWS) { dropped++; continue; } c.list.push(sl); }
    for (const [kk, c] of cells) { yield 's4'; const rows = Math.ceil(c.list.length / COLS); const ge = new Geo({ position: 3, normal: 3, uv: 2 }), fr = new Geo({ position: 3, normal: 3 });
      c.list.forEach((sl, idx) => { const f = sl.f, w = sl.w, h = w / 4, y = f.y - 0.475, off = 0.12, dp = 0.1; const rx = f.nz, rz = -f.nx; const u0 = (idx % COLS) / COLS, u1 = u0 + 1 / COLS, v1 = 1 - Math.floor(idx / COLS) / rows, v0 = v1 - 1 / rows; const px = sl.x + f.nx * off, pz = sl.z + f.nz * off, N = [f.nx, 0, f.nz];
        const P4 = (sx, sy, o) => [px + rx * sx * w / 2 - f.nx * o, y + sy * h / 2, pz + rz * sx * w / 2 - f.nz * o];
        const a = ge.v({ position: P4(-1, -1, 0), normal: N, uv: [u0, v0] }), b = ge.v({ position: P4(1, -1, 0), normal: N, uv: [u1, v0] }), cc = ge.v({ position: P4(1, 1, 0), normal: N, uv: [u1, v1] }), d = ge.v({ position: P4(-1, 1, 0), normal: N, uv: [u0, v1] }); ge.quad(a, b, cc, d);
        // the box behind the face: top, bottom and two ends
        const side = (p0, p1, n) => { const i0 = fr.v({ position: P4(p0[0], p0[1], 0), normal: n }), i1 = fr.v({ position: P4(p1[0], p1[1], 0), normal: n }), i2 = fr.v({ position: P4(p1[0], p1[1], dp), normal: n }), i3 = fr.v({ position: P4(p0[0], p0[1], dp), normal: n }); fr.quad(i0, i1, i2, i3); fr.quad(i3, i2, i1, i0); };
        side([-1, 1], [1, 1], [0, 1, 0]); side([1, -1], [-1, -1], [0, -1, 0]); side([1, 1], [1, -1], [rx, 0, rz]); side([-1, -1], [-1, 1], [-rx, 0, -rz]); });
      const [cx, cz] = kk.split(',').map(Number); const mat = new THREE.MeshStandardMaterial({ map: blank, roughness: 0.55, metalness: 0.05 }); c.x = x0 + (cx + 0.5) * cell; c.z = z0 + (cz + 0.5) * cell; const m = new THREE.Mesh(ge.build(c.x, c.z), mat); m.receiveShadow = true; c.mat = mat; made.push(c);
      m.onBeforeRender = lazy(c, mat, drawShops);
      const fm = new THREE.Mesh(fr.build(c.x, c.z), frameMat); fm.castShadow = true; const grp = new THREE.Group(); grp.position.set(c.x, 0, c.z); grp.add(m); grp.add(fm); grp.userData = { cx, cz, x: c.x, z: c.z, range: 520 }; chunks.push(grp); }
    yield 's5';
    // street names. Green boards on two posts stand a little way into every longer named street, and again every 260 m along it.
    const P = {}, ncell = new Map(), seen = new Grid(200), inside = roads.inside || (() => true);
    const nameCell = (x, z) => { const kk = Math.floor((x - x0) / cell) + ',' + Math.floor((z - z0) / cell); let c = ncell.get(kk); if (!c) { const [cx, cz] = kk.split(',').map(Number); ncell.set(kk, (c = { rows: [], idx: new Map(), quads: [], posts: [], x: x0 + (cx + 0.5) * cell, z: z0 + (cz + 0.5) * cell })); } return c; };
    const rowOf = (c, name, kn, blue) => { const key = (blue ? 'b' : 'g') + name; let i = c.idx.get(key); if (i === undefined) { if (c.rows.length >= 30) return -1; i = c.rows.length; c.rows.push({ name, kn: kn || '', blue }); c.idx.set(key, i); } return i; };
    let nBoards = 0, ri = 0;
    for (const rd of roads.list) { if (!rd.name || rd.h || rd.k > 4 || rd.len < 24) continue; if ((ri++ & 31) === 0) yield 's6'; if (rd.len < 90 && hash(rd.i * 17 + 3) > 0.3) continue;
      for (let s = Math.min(9, rd.len / 2); s < rd.len; s += 260) { roads.at(rd, s, rd.w / 2 + 0.7, P); const x = P.x, z = P.z; if (!inside(x, z)) continue; let dup = false; for (const o of seen.near(x, z, 170, tmp)) if (o.n === rd.name && Math.hypot(o.x - x, o.z - z) < 170) { dup = true; break; } if (dup) continue; const c = nameCell(x, z), row = rowOf(c, rd.name, rd.kn, false); if (row < 0) continue; seen.add({ n: rd.name, x, z }, x, z, x, z); nBoards++;
        for (const sgn of [1, -1]) c.quads.push({ x, z, y: 2.75, w: 1.5, h: 0.42, nx: -P.dx * sgn, nz: -P.dz * sgn, row, u1: 1 });
        c.posts.push(x + P.dz * 0.55, z - P.dx * 0.55, x - P.dz * 0.55, z + P.dx * 0.55); } }
    // blue boards at the mouths of streets (their posts are part of the clutter): the name faces out of the street, and reads from behind too
    for (const b of mouth) { const c = nameCell(b.x, b.z), row = rowOf(c, b.name, b.kn, true); if (row < 0) continue; nBoards++; for (const sgn of [1, -1]) c.quads.push({ x: b.x, z: b.z, y: KERB + 1.81, w: 1.2, h: 0.4, nx: b.sn * sgn, nz: b.c * sgn, row, u1: 0.75 }); }
    for (const c of ncell.values()) { if (!c.quads.length) continue; yield 's7'; const bgeo = new Geo({ position: 3, normal: 3, uv: 2 }), pgeo = new Geo({ position: 3, normal: 3 }), R = c.rows.length;
      for (const q of c.quads) { const N = [q.nx, 0, q.nz], rx = N[2], rz = -N[0], ox = N[0] * 0.03, oz = N[2] * 0.03, { x, z, y, w, h } = q, v1 = 1 - q.row / R, v0 = v1 - 1 / R;
        const a = bgeo.v({ position: [x + ox - rx * w / 2, y - h / 2, z + oz - rz * w / 2], normal: N, uv: [0, v0] }), b = bgeo.v({ position: [x + ox + rx * w / 2, y - h / 2, z + oz + rz * w / 2], normal: N, uv: [q.u1, v0] }), cc = bgeo.v({ position: [x + ox + rx * w / 2, y + h / 2, z + oz + rz * w / 2], normal: N, uv: [q.u1, v1] }), d = bgeo.v({ position: [x + ox - rx * w / 2, y + h / 2, z + oz - rz * w / 2], normal: N, uv: [0, v1] }); bgeo.quad(a, b, cc, d); }
      for (let q = 0; q < c.posts.length; q += 2) { const cx = c.posts[q], cz = c.posts[q + 1], pr = 0.035, b0 = pgeo.count; for (let i = 0; i < 6; i++) { const an = (i / 6) * 6.2832, nx = Math.cos(an), nz = Math.sin(an); pgeo.v({ position: [cx + nx * pr, 0.1, cz + nz * pr], normal: [nx, 0, nz] }); pgeo.v({ position: [cx + nx * pr, 2.96, cz + nz * pr], normal: [nx, 0, nz] }); } for (let i = 0; i < 6; i++) { const j = (i + 1) % 6; pgeo.quad(b0 + i * 2, b0 + i * 2 + 1, b0 + j * 2 + 1, b0 + j * 2); } }
      const mat = new THREE.MeshStandardMaterial({ map: blank, roughness: 0.5, metalness: 0.1 }); c.mat = mat; made.push(c); const bm = new THREE.Mesh(bgeo.build(c.x, c.z), mat); bm.castShadow = true; bm.onBeforeRender = lazy(c, mat, drawNames);
      const grp = new THREE.Group(); grp.position.set(c.x, 0, c.z); grp.add(bm); if (!pgeo.empty) { const pm = new THREE.Mesh(pgeo.build(c.x, c.z), pmat); pm.castShadow = true; grp.add(pm); } grp.userData = { x: c.x, z: c.z, range: 330 }; chunks.push(grp); }
    total.placed += placed; total.named += named.length; total.bays += slots.length; total.streetBoards += nBoards;
    return { chunks, made, count: placed, mapped: named.length, bays: slots.length, streetBoards: nBoards, dropped };
  }
  // the geometry is thrown away by whoever takes the chunks out of the scene; here go the sheets and the materials
  function remove(h) { for (const c of h.made) { c.gone = true; if (c.tex) { c.tex.dispose(); c.tex = null; } live.delete(c); c.mat.dispose(); } total.placed -= h.count; total.named -= h.mapped; total.bays -= h.bays; total.streetBoards -= h.streetBoards; }
  return { tileSteps, remove, total };
}
