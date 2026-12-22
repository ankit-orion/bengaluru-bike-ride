import { THREE, Geo, Grid, hash } from './core.js';

// Shop boards carry the real names recorded on OpenStreetMap, at the shopfront nearest to where each
// place is mapped. Kannada is shown only where the map itself records it. A shop bay with no mapped
// name gets no board. Lettering and colours are plain designs, not copies of anyone's real signboard.
const LOOK = [['#ffffff', '#b3131b'], ['#ffd400', '#1d1d1d'], ['#b3131b', '#ffffff'], ['#0d3b8c', '#ffffff'], ['#0b6b3a', '#fff3c2'], ['#111111', '#f4c430'], ['#5c0f1f', '#f6e7c1'], ['#f47b20', '#ffffff'], ['#f2efe6', '#1f3a5f'], ['#1f7a8c', '#ffffff'], ['#3a2a6b', '#ffe9a6'], ['#e9e6dc', '#0b6b3a'], ['#1d1d1f', '#ffffff'], ['#f7f4ec', '#111111']];
const FONT_KN = '"Noto Sans Kannada","Kannada Sangam MN","Kannada MN","Tunga",sans-serif';
const FONTS = ['800 %px "Arial Narrow","Helvetica Neue",Arial,sans-serif', '700 %px Georgia,"Times New Roman",serif', '900 %px "Helvetica Neue",Arial,sans-serif', '700 %px "Trebuchet MS",Verdana,sans-serif', '600 %px "Avenir Next","Helvetica Neue",Arial,sans-serif'];
const fit = (g, text, font, size, maxW) => { let s = size; g.font = font.replace('%', s); while (g.measureText(text).width > maxW && s > 10) { s -= 1; g.font = font.replace('%', s); } return s; };
const strHash = (t) => { let h = 2166136261; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; };
const twoLines = (t) => { const w = t.split(' '); if (w.length < 2) return [t]; let best = 1, bd = 1e9; for (let i = 1; i < w.length; i++) { const d = Math.abs(w.slice(0, i).join(' ').length - w.slice(i).join(' ').length); if (d < bd) { bd = d; best = i; } } return [w.slice(0, best).join(' '), w.slice(best).join(' ')]; };

export function buildSigns(city, fronts, roads, lowtex) {
  const COLS = 5, CW = lowtex ? 256 : 384, CH = CW / 4, k = CW / 512, MAXROWS = Math.floor(4096 / CH);
  // one slot per shop bay along each street-facing wall
  const slots = []; const sgrid = new Grid(24);
  fronts.forEach((f, fi) => { const n = Math.max(1, Math.min(6, Math.floor(f.L / 4.2))); const seg = f.L / n; for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; const sl = { f, x: f.ax + (f.bx - f.ax) * t, z: f.az + (f.bz - f.az) * t, w: Math.min(3.6, seg - 0.4), place: null }; if (sl.w < 1.6) continue; slots.push(sl); sgrid.add(sl, sl.x, sl.z, sl.x, sl.z); } });
  // give each mapped place the nearest free bay, closest matches first
  const named = city.places.filter((p) => p[3] || p[4]); const tmp = []; const want = [];
  for (const p of named) { let bd = 30, bs = null; for (const sl of sgrid.near(p[0], p[1], 30, tmp)) { const d = Math.hypot(sl.x - p[0], sl.z - p[1]); if (d < bd) { bd = d; bs = sl; } } if (bs) want.push({ p, d: bd }); }
  want.sort((a, b) => a.d - b.d); let placed = 0;
  for (const wnt of want) { const p = wnt.p; let bd = 30, bs = null; for (const sl of sgrid.near(p[0], p[1], 30, tmp)) { if (sl.place) continue; const d = Math.hypot(sl.x - p[0], sl.z - p[1]); if (d < bd) { bd = d; bs = sl; } } if (bs) { bs.place = p; placed++; } }

  const { cell, x0, z0 } = city.meta; const cells = new Map(); const blank = new THREE.DataTexture(new Uint8Array([70, 70, 72, 255]), 1, 1); blank.colorSpace = THREE.SRGBColorSpace; blank.needsUpdate = true; let dropped = 0;
  for (const sl of slots) { if (!sl.place) continue; const kk = Math.floor((sl.x - x0) / cell) + ',' + Math.floor((sl.z - z0) / cell); let c = cells.get(kk); if (!c) cells.set(kk, (c = { list: [] })); if (c.list.length >= COLS * MAXROWS) { dropped++; continue; } c.list.push(sl); }
  const draw = (c) => { const rows = Math.ceil(c.list.length / COLS); const cv = document.createElement('canvas'); cv.width = COLS * CW; cv.height = rows * CH; const g = cv.getContext('2d');
    c.list.forEach((sl, idx) => { const en = sl.place[3] || '', kn = sl.place[4] || ''; const hv = strHash(en + kn); const look = LOOK[Math.floor(hv * LOOK.length)], font = FONTS[Math.floor(((hv * 97) % 1) * FONTS.length)]; const x = (idx % COLS) * CW, y = Math.floor(idx / COLS) * CH; g.save(); g.translate(x, y); g.beginPath(); g.rect(0, 0, CW, CH); g.clip();
      g.fillStyle = look[0]; g.fillRect(0, 0, CW, CH); const gr = g.createLinearGradient(0, 0, 0, CH); gr.addColorStop(0, 'rgba(255,255,255,0.10)'); gr.addColorStop(1, 'rgba(0,0,0,0.14)'); g.fillStyle = gr; g.fillRect(0, 0, CW, CH);
      g.strokeStyle = look[1]; g.globalAlpha = 0.5; g.lineWidth = 3 * k; g.strokeRect(5 * k, 5 * k, CW - 10 * k, CH - 10 * k); g.globalAlpha = 1; g.fillStyle = look[1]; g.textAlign = 'center'; g.textBaseline = 'middle'; const E = en.toUpperCase();
      if (kn && en) { fit(g, kn, '600 %px ' + FONT_KN, 34 * k, CW - 40 * k); g.fillText(kn, CW / 2, 36 * k); fit(g, E, font, 50 * k, CW - 36 * k); g.fillText(E, CW / 2, 86 * k); }
      else if (kn) { fit(g, kn, '600 %px ' + FONT_KN, 56 * k, CW - 40 * k); g.fillText(kn, CW / 2, 64 * k); }
      else { const ln = E.length > 18 ? twoLines(E) : [E]; if (ln.length === 2) { const sz = Math.min(fit(g, ln[0], font, 46 * k, CW - 36 * k), fit(g, ln[1], font, 46 * k, CW - 36 * k)); g.font = font.replace('%', sz); g.fillText(ln[0], CW / 2, 40 * k); g.fillText(ln[1], CW / 2, 90 * k); } else { fit(g, E, font, 64 * k, CW - 36 * k); g.fillText(E, CW / 2, 66 * k); } }
      for (let d = 0; d < 14; d++) { const a = hash(idx * 31 + d * 7), b = hash(idx * 17 + d * 13); g.fillStyle = `rgba(${a < 0.5 ? '255,255,255' : '60,50,40'},${0.02 + b * 0.05})`; g.fillRect(a * CW, b * CH, 20 + a * 120, 2 + b * 14); }
      g.restore(); });
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; return tex; };
  const live = new Set(); const chunks = []; const frameMat = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.5, metalness: 0.6 });
  for (const [kk, c] of cells) { const rows = Math.ceil(c.list.length / COLS); const ge = new Geo({ position: 3, normal: 3, uv: 2 }), fr = new Geo({ position: 3, normal: 3 });
    c.list.forEach((sl, idx) => { const f = sl.f, w = sl.w, h = w / 4, y = f.y - 0.475, off = 0.12, dp = 0.1; const rx = f.nz, rz = -f.nx; const u0 = (idx % COLS) / COLS, u1 = u0 + 1 / COLS, v1 = 1 - Math.floor(idx / COLS) / rows, v0 = v1 - 1 / rows; const px = sl.x + f.nx * off, pz = sl.z + f.nz * off, N = [f.nx, 0, f.nz];
      const P4 = (sx, sy, o) => [px + rx * sx * w / 2 - f.nx * o, y + sy * h / 2, pz + rz * sx * w / 2 - f.nz * o];
      const a = ge.v({ position: P4(-1, -1, 0), normal: N, uv: [u0, v0] }), b = ge.v({ position: P4(1, -1, 0), normal: N, uv: [u1, v0] }), cc = ge.v({ position: P4(1, 1, 0), normal: N, uv: [u1, v1] }), d = ge.v({ position: P4(-1, 1, 0), normal: N, uv: [u0, v1] }); ge.quad(a, b, cc, d);
      // the box behind the face: top, bottom and two ends
      const side = (p0, p1, n) => { const i0 = fr.v({ position: P4(p0[0], p0[1], 0), normal: n }), i1 = fr.v({ position: P4(p1[0], p1[1], 0), normal: n }), i2 = fr.v({ position: P4(p1[0], p1[1], dp), normal: n }), i3 = fr.v({ position: P4(p0[0], p0[1], dp), normal: n }); fr.quad(i0, i1, i2, i3); fr.quad(i3, i2, i1, i0); };
      side([-1, 1], [1, 1], [0, 1, 0]); side([1, -1], [-1, -1], [0, -1, 0]); side([1, 1], [1, -1], [rx, 0, rz]); side([-1, -1], [-1, 1], [-rx, 0, -rz]); });
    const [cx, cz] = kk.split(',').map(Number); const mat = new THREE.MeshStandardMaterial({ map: blank, roughness: 0.55, metalness: 0.05 }); const m = new THREE.Mesh(ge.build(), mat); m.receiveShadow = true; c.x = x0 + (cx + 0.5) * cell; c.z = z0 + (cz + 0.5) * cell; c.mat = mat;
    m.onBeforeRender = (renderer, scene, camera) => { if (c.tex) return; c.tex = draw(c); mat.map = c.tex; live.add(c); for (const o of live) if (o !== c && Math.hypot(o.x - camera.position.x, o.z - camera.position.z) > 950) { o.tex.dispose(); o.tex = null; o.mat.map = blank; live.delete(o); } };
    const fm = new THREE.Mesh(fr.build(), frameMat); fm.castShadow = true; const grp = new THREE.Group(); grp.add(m); grp.add(fm); grp.userData = { cx, cz, x: c.x, z: c.z, range: 520 }; chunks.push(grp); }
  console.info(`signboards: ${placed} real names placed of ${named.length} mapped (${named.length - want.length} had no shopfront within 30 m, ${dropped} dropped for space); ${slots.length - placed} shop bays have no mapped name and no board`);

  // street name boards: green, Kannada over English, from the map's own names
  const byName = new Map(); for (const rd of roads.list) if (rd.name && rd.k <= 4) { const e = byName.get(rd.name) || { name: rd.name, kn: rd.kn, len: 0, roads: [] }; e.len += rd.len; e.roads.push(rd); if (!e.kn && rd.kn) e.kn = rd.kn; byName.set(rd.name, e); }
  const names = [...byName.values()].sort((a, b) => b.len - a.len).slice(0, 64); const bc = document.createElement('canvas'); bc.width = 2048; bc.height = 2048; const bg = bc.getContext('2d');
  names.forEach((nm, i) => { const x = (i % 4) * 512, y = Math.floor(i / 4) * 128; bg.save(); bg.translate(x, y); bg.fillStyle = '#0a5c33'; bg.fillRect(0, 0, 512, 128); bg.strokeStyle = '#fff'; bg.lineWidth = 5; bg.strokeRect(7, 7, 498, 114); bg.fillStyle = '#fff'; bg.textAlign = 'center'; bg.textBaseline = 'middle';
    if (nm.kn) { fit(bg, nm.kn, '600 %px ' + FONT_KN, 40, 470); bg.fillText(nm.kn, 256, 40); fit(bg, nm.name.toUpperCase(), '700 %px "Helvetica Neue",Arial,sans-serif', 38, 470); bg.fillText(nm.name.toUpperCase(), 256, 90); } else { fit(bg, nm.name.toUpperCase(), '700 %px "Helvetica Neue",Arial,sans-serif', 46, 470); bg.fillText(nm.name.toUpperCase(), 256, 66); } bg.restore(); nm.i = i; });
  const batlas = new THREE.CanvasTexture(bc); batlas.colorSpace = THREE.SRGBColorSpace; batlas.anisotropy = 8; const bmat = new THREE.MeshStandardMaterial({ map: batlas, roughness: 0.5, metalness: 0.1 }); const pmat = new THREE.MeshStandardMaterial({ color: 0x70757a, roughness: 0.5, metalness: 0.7 });
  const bgeo = new Geo({ position: 3, normal: 3, uv: 2 }), pgeo = new Geo({ position: 3, normal: 3 }); const P = {};
  for (const nm of names) { const u0 = (nm.i % 4) / 4, v1 = 1 - Math.floor(nm.i / 4) / 16, u1 = u0 + 0.25, v0 = v1 - 1 / 16; let since = 1e9;
    for (const rd of nm.roads) { for (let s = Math.min(9, rd.len / 2); s < rd.len; s += 260) { if (since < 200 && s < 20) { since += rd.len; continue; } since = 0; roads.at(rd, s, rd.w / 2 + 0.7, P); const x = P.x, z = P.z, w = 1.5, h = 0.42, y = 2.75;
      for (const sgn of [1, -1]) { const N = [-P.dx * sgn, 0, -P.dz * sgn]; const rx = N[2], rz = -N[0]; const ox = N[0] * 0.03, oz = N[2] * 0.03;
        const a = bgeo.v({ position: [x + ox - rx * w / 2, y - h / 2, z + oz - rz * w / 2], normal: N, uv: [u0, v0] }), b = bgeo.v({ position: [x + ox + rx * w / 2, y - h / 2, z + oz + rz * w / 2], normal: N, uv: [u1, v0] }), c = bgeo.v({ position: [x + ox + rx * w / 2, y + h / 2, z + oz + rz * w / 2], normal: N, uv: [u1, v1] }), d = bgeo.v({ position: [x + ox - rx * w / 2, y + h / 2, z + oz - rz * w / 2], normal: N, uv: [u0, v1] }); bgeo.quad(a, b, c, d); }
      for (const o of [-0.55, 0.55]) { const cx = x + P.dz * o, cz = z - P.dx * o, pr = 0.035; const b0 = pgeo.count; for (let i = 0; i < 6; i++) { const an = (i / 6) * 6.2832, nx = Math.cos(an), nz = Math.sin(an); pgeo.v({ position: [cx + nx * pr, 0.1, cz + nz * pr], normal: [nx, 0, nz] }); pgeo.v({ position: [cx + nx * pr, y + h / 2, cz + nz * pr], normal: [nx, 0, nz] }); } for (let i = 0; i < 6; i++) { const j = (i + 1) % 6; pgeo.quad(b0 + i * 2, b0 + i * 2 + 1, b0 + j * 2 + 1, b0 + j * 2); } }
    } since += rd.len; } }
  const boards = new THREE.Group(); if (!bgeo.empty) { const bm = new THREE.Mesh(bgeo.build(), bmat); bm.castShadow = true; boards.add(bm); const pm = new THREE.Mesh(pgeo.build(), pmat); pm.castShadow = true; boards.add(pm); }
  return { chunks, boards, count: placed, mapped: named.length, bays: slots.length };
}
