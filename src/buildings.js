import earcut from 'earcut';
import { THREE, Geo, Grid, hash, run } from './core.js';
import { BAY, FLOOR, STYLE, FEATURES } from './facades.js';
import { Parts, TILE, TRADE_ROOM } from './facade_extras.js';

const lin = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
// wall paints seen around the Cantonment: whites and creams first, then the ochres, greens, pinks, blues and terracottas
const PAINT = ['#f3f0e7', '#f3f0e7', '#f4f4f0', '#efe6cf', '#efe6cf', '#f2e2b4', '#f0d9a0', '#e9c86a', '#e3b04a', '#dde8cc', '#bfd9b4', '#9cc5a8', '#f1cfd0', '#e8a9a4', '#cde2ee', '#a4c8e4', '#7fb0d6', '#d98a62', '#c96f4d', '#e6d9c4', '#cbb89a', '#b7aea0', '#e7d3ea', '#f0d2b0', '#e2c1a0', '#d9d2c4'].map(lin);
const OFFICE = ['#ebe8e1', '#dedcd6', '#d3d4d2', '#c9cccd', '#e6dfd1', '#d6ccba', '#b7c3cc', '#dfd6c4', '#f1efe9', '#cdb89d', '#a3afb8'].map(lin);
const ROOF = ['#9a968e', '#8d8a84', '#a7a29a', '#b3aea4', '#7f7c77', '#c4bfb4', '#d9d6ce', '#a48a78', '#b39a86', '#8a8f93', '#bdb4a0', '#74706a', '#9d5f47'].map(lin);
const AWNING = ['#b3261e', '#1f6f4a', '#1f4f9a', '#e0a21c', '#7a1f2b', '#e06a1c', '#2a2a2a', '#0f7f8a', '#6a3a8a', '#c9302c'].map(lin);
const STONEC = [lin('#8f8c86'), lin('#a8a39a'), lin('#77746f'), lin('#b5ad9e'), lin('#9a958c')];
const PIPEC = [lin('#8d8780'), lin('#d9d6ce'), lin('#5a4a40'), lin('#6f757a')];
// the same list, in the same order, as the name boards use, so a shop's inside agrees with its board
const TRADES = ['restaurant', 'cafe', 'fastfood', 'pub', 'bank', 'pharmacy', 'bakery', 'books', 'clothes', 'shoes', 'jewellery', 'electronics', 'grocery', 'optician', 'salon', 'gifts', 'sports', 'home', 'travel', 'hotel', 'clinic', 'shop', 'office'];
const FILL = ['restaurant', 'cafe', 'fastfood', 'bakery', 'pharmacy', 'books', 'clothes', 'clothes', 'shoes', 'jewellery', 'electronics', 'grocery', 'grocery', 'shop', 'hardware', 'hardware', 'gifts', 'bank', 'salon']; // trades for shop units the map does not name
const OPEN_TRADE = { hardware: 0.8, grocery: 0.85, pharmacy: 0.7, bakery: 0.75, fastfood: 0.8, shop: 0.6, restaurant: 0.35, books: 0.45, gifts: 0.3, sports: 0.3, home: 0.3 };

const TANK = [lin('#16171a'), lin('#dcdddd'), lin('#2b4a7a'), lin('#e9d36a')];
function addTank(R, x, y, z, hv) { // a plastic water tank on a low stand
  const col = hv < 0.62 ? TANK[0] : hv < 0.8 ? TANK[1] : hv < 0.92 ? TANK[2] : TANK[3]; const r = 0.62, y0 = y + 0.4, y1 = y + 1.75, n = 8; const base = R.count;
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, cx = Math.cos(a), cz = Math.sin(a); R.v({ position: [x + cx * r, y0, z + cz * r], normal: [cx, 0, cz], uv: [0.5, 0.5], color: col }); R.v({ position: [x + cx * r, y1, z + cz * r], normal: [cx, 0.3, cz], uv: [0.5, 0.5], color: col }); }
  const topc = R.v({ position: [x, y1 + 0.18, z], normal: [0, 1, 0], uv: [0.5, 0.5], color: col });
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; R.quad(base + i * 2, base + i * 2 + 1, base + j * 2 + 1, base + j * 2); R.tri(base + i * 2 + 1, topc, base + j * 2 + 1); }
  const sb = R.count, s = 0.5, gc = [0.3, 0.3, 0.3]; for (const [dx, dz] of [[-s, -s], [s, -s], [s, s], [-s, s]]) { R.v({ position: [x + dx, y, z + dz], normal: [dx, 0, dz], uv: [0.5, 0.5], color: gc }); R.v({ position: [x + dx, y0, z + dz], normal: [dx, 0, dz], uv: [0.5, 0.5], color: gc }); }
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; R.quad(sb + i * 2, sb + i * 2 + 1, sb + j * 2 + 1, sb + j * 2); }
}
const PANEL = lin('#1b2a44'), STEEL = lin('#c9ccce'), DISH = lin('#d9d9d6');
function addSolar(R, x, y, z, ang) { // a solar water heater: a sloping dark panel with a steel drum along its top edge
  const ca = Math.cos(ang), sa = Math.sin(ang), w = 1.0, l = 1.9; const P = (u, v, h) => [x + ca * u - sa * v, y + h, z + sa * u + ca * v];
  let b = R.count; for (const [u, v, h] of [[-w, 0, 0.25], [w, 0, 0.25], [w, l, 1.15], [-w, l, 1.15]]) R.v({ position: P(u, v, h), normal: [sa * 0.42, 0.9, -ca * 0.42], uv: [0.5, 0.5], color: PANEL }); R.quad(b, b + 3, b + 2, b + 1); R.quad(b, b + 1, b + 2, b + 3);
  b = R.count; const rr = 0.24; for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2, cy = Math.cos(a) * rr, cv = Math.sin(a) * rr; for (const u of [-w - 0.1, w + 0.1]) R.v({ position: P(u, l + 0.2 + cv, 1.3 + cy), normal: [-sa * Math.sin(a), Math.cos(a), ca * Math.sin(a)], uv: [0.5, 0.5], color: STEEL }); }
  for (let i = 0; i < 6; i++) { const j = (i + 1) % 6; R.quad(b + i * 2, b + i * 2 + 1, b + j * 2 + 1, b + j * 2); }
}
function addDish(R, x, y, z, ang) { // a small television dish on a post
  const ca = Math.cos(ang), sa = Math.sin(ang), n = 8, rr = 0.36, cy = y + 0.75; const c0 = R.v({ position: [x, cy, z], normal: [ca * 0.7, 0.7, sa * 0.7], uv: [0.5, 0.5], color: DISH }); const b = R.count;
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, u = Math.cos(a) * rr, v = Math.sin(a) * rr; R.v({ position: [x - sa * u + ca * (0.1 - v * 0.6), cy + v * 0.8 + 0.06, z + ca * u + sa * (0.1 - v * 0.6)], normal: [ca * 0.7, 0.7, sa * 0.7], uv: [0.5, 0.5], color: DISH }); }
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; R.tri(c0, b + i, b + j); R.tri(c0, b + j, b + i); }
  const pb = R.count, pc = [0.35, 0.35, 0.36]; for (const [dx, dz] of [[-0.03, 0], [0.03, 0]]) { R.v({ position: [x + dx, y, z + dz], normal: [0, 0, 1], uv: [0.5, 0.5], color: pc }); R.v({ position: [x + dx, cy, z + dz], normal: [0, 0, 1], uv: [0.5, 0.5], color: pc }); } R.quad(pb, pb + 1, pb + 3, pb + 2); R.quad(pb, pb + 2, pb + 3, pb + 1);
}
// how many window bays fit a wall, how wide each is, and how much plain wall is left at each end
function bayFit(L) { let nb = Math.round(L / BAY); if (nb < 1) return { nb: 0, bw: BAY, pm: 0 }; if (L / nb < 2.75) nb--; if (nb < 1) return { nb: 0, bw: BAY, pm: 0 }; const bw = Math.min(3.75, L / nb); return { nb, bw, pm: (L - nb * bw) / 2 }; }

export function buildBuildings(city, roads, wallMat, roofMat) { return run(buildingSteps(city, roads, wallMat, roofMat)); }
// the same in steps: yields every few buildings and between cells, so a tile can be raised over many frames
export function* buildingSteps(city, roads, wallMat, roofMat) {
  const { cell, x0, z0 } = city.meta; const cells = new Map(); const grid = new Grid(32); const fronts = []; const parts = new Parts(); const tmp = []; let copings = 0;
  const places = new Grid(24); for (const p of city.places || []) places.add(p, p[0], p[1], p[0], p[1]);
  const bucket = (x, z) => { const k = Math.floor((x - x0) / cell) + ',' + Math.floor((z - z0) / cell); let c = cells.get(k); if (!c) cells.set(k, (c = { wall: new Geo({ position: 3, normal: 3, uv: 2, color: 3, fa: 4, fb: 2 }), roof: new Geo({ position: 3, normal: 3, uv: 2, color: 3 }), k })); return c; };

  for (let bi = 0; bi < city.buildings.length; bi++) { const b = city.buildings[bi]; yield 'b1';
    const ring = Float32Array.from(b.p, (v) => v / 100); const n = ring.length / 2; if (n < 3) continue;
    const holes = (b.q || []).map((h) => { const f = Float32Array.from(h, (v) => v / 100); let a = 0; for (let i = 0; i < f.length; i += 2) { const j = (i + 2) % f.length; a += f[i] * f[j + 1] - f[j] * f[i + 1]; } if (a > 0) { const rev = new Float32Array(f.length); for (let i = 0; i < f.length; i += 2) { rev[i] = f[f.length - 2 - i]; rev[i + 1] = f[f.length - 1 - i]; } return rev; } return f; });
    let cx = 0, cz = 0, bx0 = 1e9, bz0 = 1e9, bx1 = -1e9, bz1 = -1e9, area = 0;
    for (let i = 0; i < n; i++) { const x = ring[i * 2], z = ring[i * 2 + 1], j = (i + 1) % n; cx += x; cz += z; bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); bz0 = Math.min(bz0, z); bz1 = Math.max(bz1, z); area += x * ring[j * 2 + 1] - ring[j * 2] * z; }
    cx /= n; cz /= n; area = Math.abs(area / 2);
    const c = bucket(cx, cz); const W = c.wall, R = c.roof; const h1 = hash(bi * 7 + 1), h2 = hash(bi * 13 + 5), h3 = hash(bi * 29 + 11), h4 = hash(bi * 61 + 3); const seed = 0.03 + 0.94 * hash(bi * 53 + 7);
    const k = b.k, levels = b.l; const m = b.m || (k === 8 && roads.metroNear && roads.metroNear(cx, cz) ? 6.4 : 0); const H = k === 8 && m > 6 ? Math.max(b.h, 19) : b.h;
    if (m < 2.5 && k !== 6) grid.add({ ring, holes, bb: [bx0, bz0, bx1, bz1] }, bx0, bz0, bx1, bz1);

    // what kind of wall
    const nearMain = roads.nearest(cx, cz, 45, (r) => r.k <= 2 || r.k === 6);
    const commercial = k === 1 || k === 7 || (k === 0 && nearMain && area > 70 && h1 < 0.75);
    let upper, ground, tint, glassy = false; const slat = k === 9 && b.mt === 'wood'; /* a wall of upright wooden slats (a fin on a front): ribbed and its own colour on every side, however narrow */
    if (k === 6) { upper = ground = STYLE.PARAPET; tint = lin('#cfccc4'); }
    else if (k === 8) { upper = STYLE.PANEL; ground = STYLE.CORRUGATED; tint = lin('#d5d8da'); }
    else if (k === 9) { upper = h1 < 0.5 && !slat ? STYLE.BLANK : STYLE.CORRUGATED; ground = upper; tint = PAINT[Math.floor(h2 * 10)]; }
    else if (k === 10) { upper = ground = STYLE.GRID; tint = lin('#d9d6ce'); }
    else if (k === 5) { upper = ground = h1 < 0.4 ? STYLE.STONE : STYLE.HERITAGE; tint = [lin('#f1ede2'), lin('#e9dfc8'), lin('#f5f3ee'), lin('#d9a183'), lin('#e6c58a')][Math.floor(h2 * 5)]; }
    else if (k === 4) { upper = h1 < 0.4 ? STYLE.SCHOOL : h1 < 0.58 ? STYLE.HERITAGE : h1 < 0.72 ? STYLE.STONE : STYLE.PLASTER; ground = upper; tint = [lin('#efe6cf'), lin('#f1eee6'), lin('#e6d3b6'), lin('#e9c98a'), lin('#c98f6f'), lin('#d98a62')][Math.floor(h2 * 6)]; }
    else if (commercial) {
      glassy = b.mt === 'glass' || (levels >= 9 && h1 < 0.65) || (levels >= 5 && h1 < 0.16);
      upper = glassy ? STYLE.CURTAIN : levels >= 4 ? [STYLE.RIBBON, STYLE.GRID, STYLE.PANEL, STYLE.PLASTER, STYLE.RIBBON, STYLE.GRID, STYLE.PLASTER][Math.floor(h2 * 7)] : [STYLE.PLASTER, STYLE.PANEL, STYLE.RIBBON, STYLE.PLASTER, STYLE.PLASTER, STYLE.APART][Math.floor(h2 * 6)];
      ground = STYLE.SHOP_GLASS; tint = glassy ? [lin('#9fb3c2'), lin('#8fa8a0'), lin('#b9c2c8'), lin('#7f95ab')][Math.floor(h3 * 4)] : (h3 < 0.3 ? OFFICE[Math.floor(h1 * OFFICE.length)] : PAINT[Math.floor(h1 * PAINT.length)]);
    }
    else if (k === 2 || (k === 0 && area > 130 && levels >= 3)) { upper = STYLE.APART; ground = h3 < 0.6 && levels >= 3 ? STYLE.STILT : STYLE.APART; tint = PAINT[Math.floor(h1 * PAINT.length)]; }
    else { upper = area < 55 ? STYLE.BLANK : STYLE.PLASTER; ground = area < 55 ? STYLE.BLANK : STYLE.HOUSE; tint = PAINT[Math.floor(h1 * PAINT.length)]; }
    if (b.c) { try { tint = lin(b.c); if (tint[0] + tint[1] + tint[2] < 0.05) tint = lin('#3a3d42'); } catch (e) { /* keep */ } }
    const grime = 0.9 + h2 * 0.12; tint = [tint[0] * grime, tint[1] * grime, tint[2] * grime];
    const ts = (seed * 7.31) % 1; // the trim colour, worked out the same way the wall shader does
    const trim = ts < 0.5 ? [tint[0] * 0.2 + 0.688, tint[1] * 0.2 + 0.672, tint[2] * 0.2 + 0.624] : ts < 0.8 ? [tint[0] * 0.7, tint[1] * 0.7, tint[2] * 0.7] : ts < 0.9 ? [0.30, 0.07, 0.05] : [0.78, 0.76, 0.70];
    const groundH = Math.min(H - m, commercial && H > 6.4 ? 3.7 : FLOOR);
    const parapet = k === 6 ? 0 : H > 4.5 && k !== 5 ? 0.95 : 0.3;
    const top = H, yTop = top + parapet;
    const detailed = k !== 6 && k !== 8 && k !== 10; // gets solid sunshades, pipes and so on where it faces a street
    const balcSolid = h4 < 0.45, canopy = commercial && h4 > (glassy ? 0.8 : 0.55);

    const quad = (ax, az, bx, bz, yb, yt, layer, u0, u1, v0, v1, nx, nz, uLo = -1e4, uHi = 1e4, room = -1) => {
      const fa = [layer, uLo, uHi, seed], fb = [yTop, room], N = [nx, 0, nz];
      const A = W.v({ position: [ax, yb, az], normal: N, uv: [u1, v0], color: tint, fa, fb }), B = W.v({ position: [bx, yb, bz], normal: N, uv: [u0, v0], color: tint, fa, fb });
      const C = W.v({ position: [bx, yt, bz], normal: N, uv: [u0, v1], color: tint, fa, fb }), D = W.v({ position: [ax, yt, az], normal: N, uv: [u1, v1], color: tint, fa, fb });
      W.quad(B, A, D, C);
    };
    // the solid version of what a bay's picture shows: sunshades over windows, air conditioners, balconies.
    // (bx, bz) is the wall's low-u end, (ux, uz) the unit vector towards the other end.
    const bayParts = (layer, variant, bxw, bzw, ux, uz, nx, nz, s0, bw, yFloor, fh) => {
      for (const f of FEATURES[layer][variant]) { const sc = bw / BAY, s = s0 + (f.x + f.w / 2) * sc, px = bxw + ux * s, pz = bzw + uz * s, w = f.w * sc, y = yFloor + fh - (f.y / FLOOR) * fh;
        if (f.t === 'chajja') parts.box(px + nx * 0.25, y - 0.05, pz + nz * 0.25, w, 0.1, 0.52, nx, nz, TILE.STAIN, trim);
        else if (f.t === 'sill') parts.box(px + nx * 0.075, y - 0.045, pz + nz * 0.075, w, 0.09, 0.17, nx, nz, TILE.STAIN, trim, 0, false); // a stone sill that stands out from the wall and throws its own shadow
        else if (f.t === 'jamb') { const hh = (f.h / FLOOR) * fh, t = 0.1 * sc; for (const e of [-1, 1]) parts.box(px + ux * e * (w / 2 + t / 2) + nx * 0.04, y - hh / 2, pz + uz * e * (w / 2 + t / 2) + nz * 0.04, t, hh + 0.02, 0.08, nx, nz, TILE.PLAIN, trim, 0, false); } // the plaster band down each side of a window: with the sunshade above and the sill below, the window sits in a frame of real depth
        else if (f.t === 'door' && yFloor < 0.6) { const yT = y, stone = STONEC[Math.floor(h2 * 4.99)]; // a house door: a canopy slab over it and two steps up to it
          parts.box(px + nx * 0.36, yT + 0.06, pz + nz * 0.36, w + 0.5, 0.09, 0.74, nx, nz, TILE.STAIN, trim);
          for (const e of [-1, 1]) parts.box(px + ux * e * (w / 2 + 0.05) + nx * 0.05, yT - (f.h / FLOOR) * fh / 2, pz + uz * e * (w / 2 + 0.05) + nz * 0.05, 0.12, (f.h / FLOOR) * fh, 0.1, nx, nz, TILE.PLAIN, trim, 0, false);
          parts.box(px + nx * 0.34, yFloor + 0.085, pz + nz * 0.34, w + 0.7, 0.17, 0.7, nx, nz, TILE.STONE, stone); parts.box(px + nx * 0.18, yFloor + 0.255, pz + nz * 0.18, w + 0.3, 0.17, 0.38, nx, nz, TILE.STONE, stone, 0, false); }
        else if (f.t === 'ac') { if (hash(bi * 37 + Math.round(s * 7) * 131 + Math.round(yFloor * 3) * 17) < 0.5) parts.box(px + nx * 0.16, y - 0.28 * (fh / FLOOR), pz + nz * 0.16, w, 0.56 * (fh / FLOOR), 0.3, nx, nz, TILE.AC, [0.8, 0.8, 0.77]); }
        else if (f.t === 'balcony' && yFloor > 2) { const d = 1.0, lip = balcSolid ? 0.07 : 0.03; parts.box(px + nx * (d + lip) / 2, yFloor - 0.07, pz + nz * (d + lip) / 2, w + lip * 2, 0.14, d + lip, nx, nz, TILE.STAIN, trim); // the slab, a little wider than what stands on it
          const rt = balcSolid ? TILE.PLAIN : TILE.RAIL, rc = balcSolid ? tint : [0.12, 0.12, 0.13], rh = balcSolid ? 0.92 : 1.02, th = balcSolid ? 0.1 : 0.05;
          parts.box(px + nx * (d - th / 2), yFloor + rh / 2, pz + nz * (d - th / 2), w, rh, th, nx, nz, rt, rc, 0, balcSolid);
          for (const e of [-1, 1]) parts.box(px + ux * e * (w / 2 - th / 2) + nx * d / 2, yFloor + rh / 2, pz + uz * e * (w / 2 - th / 2) + nz * d / 2, d, rh, th, ux * e, uz * e, rt, rc, 0, false);
          if (balcSolid) copings++, parts.box(px + nx * (d - th / 2), yFloor + rh + 0.03, pz + nz * (d - th / 2), w + 0.06, 0.06, th + 0.08, nx, nz, TILE.STAIN, trim, 0, false); } } // a coping along the top of the front wall
    };
    const wallsOf = (rg, isHole) => { const cnt = rg.length / 2; for (let i = 0; i < cnt; i++) {
      const ax = rg[i * 2], az = rg[i * 2 + 1], j = (i + 1) % cnt, bx = rg[j * 2], bz = rg[j * 2 + 1]; const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz); if (L < 0.25) continue;
      const nx = dz / L, nz = -dx / L; const mx = (ax + bx) / 2, mz = (az + bz) / 2; const eh = hash(bi * 131 + i * 17 + (isHole ? 7 : 0)), eh2 = hash(bi * 173 + i * 29 + (isHole ? 3 : 0));
      let front = false, nr = null;
      if (!isHole && L > 2.2) { nr = roads.nearest(mx + nx * 2, mz + nz * 2, 30, (r) => r.k <= 4 || r.k === 6); if (nr) { const tx = nr.px - mx, tz = nr.pz - mz, td = Math.hypot(tx, tz) || 1; front = (tx * nx + tz * nz) / td > 0.35; } }
      if (k === 6) { const nb = Math.max(1, Math.round(L / BAY)); quad(ax, az, bx, bz, top - 0.45, top, STYLE.PARAPET, 0, nb, 0.86, 1, nx, nz); continue; }
      const fit = bayFit(L); const narrow = L < 1.9 || fit.nb === 0; const uo = Math.floor(eh * 2), vo = Math.floor(eh * 7) % 2, gv = Math.floor(eh2 * 2);
      let up = narrow && !slat ? STYLE.BLANK : upper, gr = narrow && !slat ? STYLE.BLANK : ground;
      if (!front && !narrow && !slat && up !== STYLE.CURTAIN && k !== 5 && k !== 6 && k !== 8 && eh < 0.5) up = STYLE.BLANK;
      const shopFront = front && commercial && !narrow && gr === STYLE.SHOP_GLASS;
      if (!front && gr === STYLE.SHOP_GLASS) gr = eh < 0.7 ? STYLE.BLANK : STYLE.SHOP_SHUTTER;
      // texture coordinates along the wall: whole bays between uLo and uHi, plain wall outside them
      const e = narrow ? 0 : fit.pm / fit.bw, nbu = narrow ? L / BAY : fit.nb; const u0 = uo - e, u1 = uo + nbu + e, uLo = narrow ? -1e4 : uo, uHi = narrow ? 1e4 : uo + nbu;
      const y0 = m, y1 = Math.min(top, m + groundH); const ux = -dx / L, uz = -dz / L; // from the b end towards a: the way u grows
      const solid = front && detailed && !narrow && nr && nr.d < 30 && m < 1;

      if (shopFront) {
        const isFront = L > 3 && nr && nr.d < 26; const fi = isFront ? fronts.length : -1; const nS = Math.max(1, Math.min(6, Math.floor(L / 4.2))), sS = L / nS, nU = nS * (sS < 11.5 ? 1 : sS < 22 ? 3 : 5), seg = L / nU, units = []; const pm = Math.min(0.22, seg * 0.08); // one unit per name-board slot of signs.js; a long slot is cut into 3 or 5 so its board still sits over the middle unit
        const pillar = STONEC[Math.floor(h2 * 4.99)], pillarC = h3 < 0.35 ? pillar : h3 < 0.7 ? trim : tint;
        let prevRoom = -1; for (let u = 0; u < nU; u++) { const t0 = u / nU, t1 = (u + 1) / nU, tc = (u + 0.5) / nU; const ucx = ax + dx * tc, ucz = az + dz * tc; const us = hash(bi * 977 + i * 131 + u * 17), us2 = hash(bi * 811 + i * 37 + u * 53);
          const ti = Math.floor(hash((fi >= 0 ? fi : bi + 7919) * 13 + u) * FILL.length); let trade = FILL[ti]; for (let q = 1; q < 6 && TRADE_ROOM[trade] === prevRoom; q++) trade = FILL[(ti + q * 5) % FILL.length]; prevRoom = TRADE_ROOM[trade]; // a stand-in, never the same room twice running; shops the map names get their real trade further down
          const closed = (fi >= 0 ? hash(fi * 31 + u * 7) : us2) < 0.12; // the name boards skip these too
          const style = closed ? STYLE.SHOP_SHUTTER : (levels < 5 && us < (OPEN_TRADE[trade] || 0)) ? STYLE.SHOP_OPEN : STYLE.SHOP_GLASS; const room = closed ? TRADE_ROOM.hardware : TRADE_ROOM[trade]; // a store room shows under a half-raised shutter
          const inner = seg - 2 * pm, kb = Math.max(1, Math.round(inner / 2.9)), bwU = inner / kb, eU = pm / bwU, uoU = Math.floor(us * 2), row = Math.floor(us * 7) % 2;
          quad(ax + dx * t0, az + dz * t0, ax + dx * t1, az + dz * t1, y0, y1, style, uoU - eU, uoU + kb + eU, row, row + 1, nx, nz, uoU, uoU + kb, room + 0.05 + us2 * 0.75); // the fraction makes one shop's room differ from the next
          units.push({ t0, t1, trade, room, style, closed, x: ucx, z: ucz, w: inner, name: null, geo: W, vi: W.count - 4, frac: 0.05 + us2 * 0.75 });
          if (!solid) continue; const gh = y1 - y0, yOpen = y1 - (0.93 / FLOOR) * gh, base = Math.max(y0, 0.15);
          if (style !== STYLE.SHOP_SHUTTER && (style === STYLE.SHOP_OPEN || us2 < 0.6)) parts.box(ucx + nx * 0.1, yOpen - 0.13, ucz + nz * 0.1, inner, 0.27, 0.22, nx, nz, TILE.RIBS, [0.42, 0.44, 0.46]);
          if (style !== STYLE.SHOP_SHUTTER && us2 > 0.62 && !canopy) { const col = AWNING[Math.floor(us * AWNING.length)], len = 1.0 + us * 0.5, sl = 0.38, yA = yOpen - 0.04, co = Math.cos(sl), si = Math.sin(sl);
            parts.box(ucx + nx * (co * len / 2 + 0.02), yA - si * len / 2, ucz + nz * (co * len / 2 + 0.02), inner * 0.98, len, 0.035, nx, nz, us2 > 0.78 ? TILE.STRIPE : TILE.PLAIN, col, Math.PI / 2 + sl);
            parts.box(ucx + nx * (co * len + 0.02), yA - si * len - 0.09, ucz + nz * (co * len + 0.02), inner * 0.98, 0.2, 0.03, nx, nz, us2 > 0.78 ? TILE.STRIPE : TILE.PLAIN, col); }
          if (us > 0.3) parts.box(ucx + nx * 0.2, base + 0.075, ucz + nz * 0.2, inner * (style === STYLE.SHOP_GLASS ? 0.6 : 1), 0.15, 0.44, nx, nz, TILE.STONE, STONEC[Math.floor(us2 * 4.99)], 0, false);
        }
        if (solid) { const base = Math.max(y0, 0.15), ph = Math.min(y1 - 0.97, y1 - (0.86 / FLOOR) * (y1 - y0)) - base; // pillars between the shops and half pillars at the corners, stopping under the band where the name boards go
          for (let u = 0; u <= nU; u++) { const w = u === 0 || u === nU ? pm : pm * 2, t = u === 0 ? pm / 2 / L : u === nU ? 1 - pm / 2 / L : u / nU; parts.box(ax + dx * t + nx * 0.04, base + ph / 2, az + dz * t + nz * 0.04, w + 0.02, ph, 0.14, nx, nz, TILE.PLAIN, pillarC, 0, false); }
          if (canopy) parts.box(mx + nx * 0.4, y1 + 0.06, mz + nz * 0.4, L, 0.12, 0.8, nx, nz, TILE.STAIN, trim); }
        if (isFront) fronts.push({ ax, az, bx, bz, nx, nz, L, y: m + groundH, bi, trade: null, used: 0, units });
      } else {
        quad(ax, az, bx, bz, y0, y1, gr, u0, u1, gv, gv + 1, nx, nz, uLo, uHi);
        if (front && commercial && !narrow && L > 3 && nr && nr.d < 26) fronts.push({ ax, az, bx, bz, nx, nz, L, y: m + groundH, bi, trade: null, used: 0, units: null });
        if (solid && gr !== STYLE.BLANK) for (let q = 0; q < fit.nb; q++) bayParts(gr, ((uo + q) & 1) + (gv ? 0 : 2), bx, bz, ux, uz, nx, nz, fit.pm + q * fit.bw, fit.bw, y0, y1 - y0);
      }
      let fl = 0;
      if (top - y1 > 0.3) { fl = Math.max(1, Math.round((top - y1) / FLOOR)); quad(ax, az, bx, bz, y1, top, up, u0, u1, vo, vo + fl, nx, nz, uLo, uHi);
        if (solid && up !== STYLE.BLANK) { const fh = (top - y1) / fl; for (let f = 0; f < fl && f < 12; f++) for (let q = 0; q < fit.nb; q++) bayParts(up, ((uo + q) & 1) + (((vo + f) & 1) ? 0 : 2), bx, bz, ux, uz, nx, nz, fit.pm + q * fit.bw, fit.bw, y1 + f * fh, fh); } }
      if (parapet > 0) quad(ax, az, bx, bz, top, top + parapet, STYLE.PARAPET, u0, u1, 1 - parapet / FLOOR, 1, nx, nz);
      if (solid && !glassy && (up === STYLE.PLASTER || up === STYLE.APART || up === STYLE.HOUSE || up === STYLE.SCHOOL || up === STYLE.BLANK && front)) { // what gives a plastered front its depth: a cornice under the roofline, a band at each floor, a stone plinth at the foot
        if (h3 < 0.7 && top > 3.2) { parts.box(mx + nx * 0.1, top - 0.1, mz + nz * 0.1, L + 0.2, 0.2, 0.22, nx, nz, TILE.STAIN, trim); parts.box(mx + nx * 0.05, top - 0.25, mz + nz * 0.05, L + 0.1, 0.1, 0.12, nx, nz, TILE.PLAIN, trim, 0, false); }
        if (h4 > 0.35 && fl > 0) { const fh = (top - y1) / fl; for (let f = 0; f < fl && f < 12; f++) parts.box(mx + nx * 0.035, y1 + f * fh, mz + nz * 0.035, L + 0.07, 0.09, 0.07, nx, nz, TILE.PLAIN, trim, 0, false); }
        if (!shopFront && gr !== STYLE.STILT && m < 0.3) parts.box(mx + nx * 0.035, 0.17, mz + nz * 0.035, L + 0.07, 0.34, 0.07, nx, nz, TILE.STONE, STONEC[Math.floor(h1 * 4.99)], 0, false); }
      if (solid) { // a coping along the top, and on some walls a rainwater pipe
        if (parapet > 0.5 && up !== STYLE.CURTAIN) parts.box(mx + nx * 0.02, yTop + 0.035, mz + nz * 0.02, L + 0.1, 0.07, 0.26, nx, nz, TILE.STAIN, trim, 0, false);
        if (k === 5 || up === STYLE.HERITAGE || up === STYLE.STONE) parts.box(mx + nx * 0.12, top - 0.14, mz + nz * 0.12, L + 0.24, 0.28, 0.3, nx, nz, TILE.STAIN, trim);
        if (L > 4 && eh2 < 0.5 && up !== STYLE.CURTAIN && up !== STYLE.PANEL && top > 5) { const s = Math.min(0.14, Math.max(0.08, fit.pm * 0.5)); parts.pipe(bx + ux * s + nx * 0.07, bz + uz * s + nz * 0.07, Math.max(m, 0.15), top - 0.2, 0.05, PIPEC[Math.floor(eh * 3.99)]); } }
    } };
    wallsOf(ring, false); for (const hr of holes) wallsOf(hr, true);

    // roof (and the underside, for parts that start above the ground)
    const flat = Array.from(ring), hidx = []; for (const hr of holes) { hidx.push(flat.length / 2); for (const v of hr) flat.push(v); }
    const tris = earcut(flat, hidx.length ? hidx : null, 2); const rc = b.rc && /red|#[a-c]/i.test(b.rc) ? ROOF[12] : ROOF[Math.floor(h3 * 11.99)]; const rg = 0.78 + h1 * 0.34; const rcol = [rc[0] * rg, rc[1] * rg, rc[2] * rg];
    for (const [y, upward] of m > 0.5 ? [[top, true], [m, false]] : [[top, true]]) { const base = R.count; for (let i = 0; i < flat.length; i += 2) R.v({ position: [flat[i], y, flat[i + 1]], normal: [0, upward ? 1 : -1, 0], uv: [flat[i], flat[i + 1]], color: rcol });
      for (let i = 0; i < tris.length; i += 3) { const a = tris[i], bb = tris[i + 1], cc = tris[i + 2]; const upSign = (flat[bb * 2 + 1] - flat[a * 2 + 1]) * (flat[cc * 2] - flat[a * 2]) - (flat[bb * 2] - flat[a * 2]) * (flat[cc * 2 + 1] - flat[a * 2 + 1]); if ((upSign >= 0) === upward) R.tri(base + a, base + bb, base + cc); else R.tri(base + a, base + cc, base + bb); } }
    // things on the roof: a stair head, water tanks, a solar heater, a dish, placed inside the largest roof triangles
    if (k !== 6 && k !== 5 && area > 45 && H > 5 && tris.length >= 3) {
      const spots = []; for (let i = 0; i < tris.length; i += 3) { const a = tris[i], bb = tris[i + 1], cc = tris[i + 2]; const ar = Math.abs((flat[bb * 2] - flat[a * 2]) * (flat[cc * 2 + 1] - flat[a * 2 + 1]) - (flat[cc * 2] - flat[a * 2]) * (flat[bb * 2 + 1] - flat[a * 2 + 1])) / 2; spots.push([ar, (flat[a * 2] + flat[bb * 2] + flat[cc * 2]) / 3, (flat[a * 2 + 1] + flat[bb * 2 + 1] + flat[cc * 2 + 1]) / 3]); }
      // nothing may hang over the edge: every corner of a roof object has to be on the roof, and things stand square to the longest wall
      const onRoof = (x, z) => { let c = false; for (let i = 0, n = ring.length / 2, j = n - 1; i < n; j = i++) { const xi = ring[i * 2], zi = ring[i * 2 + 1], xj = ring[j * 2], zj = ring[j * 2 + 1]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } if (!c) return false;
        for (const hr of holes) { let d = false; for (let i = 0, n = hr.length / 2, j = n - 1; i < n; j = i++) { const xi = hr[i * 2], zi = hr[i * 2 + 1], xj = hr[j * 2], zj = hr[j * 2 + 1]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) d = !d; } if (d) return false; } return true; };
      const fits = (x, z, r) => { for (let q = 0; q < 8; q++) if (!onRoof(x + Math.cos(q * 0.7854) * r, z + Math.sin(q * 0.7854) * r)) return false; return true; };
      let wang = 0, wl = 0; for (let i = 0, n = ring.length / 2; i < n; i++) { const j = (i + 1) % n, ex = ring[j * 2] - ring[i * 2], ez = ring[j * 2 + 1] - ring[i * 2 + 1], el = Math.hypot(ex, ez); if (el > wl) { wl = el; wang = Math.atan2(ez, ex); } }
      spots.sort((p, q) => q[0] - p[0]); const free = spots.filter((sp) => fits(sp[1], sp[2], 1.3)); const head = spots.find((sp) => sp[0] > 14 && fits(sp[1], sp[2], 2.6));
      if (head && h2 < 0.8) { const [, sx, sz] = head; const i0 = free.indexOf(head); if (i0 >= 0) free.splice(i0, 1); const s = 1.5, hh = 2.5, ang = wang; const ca = Math.cos(ang) * s, sa = Math.sin(ang) * s; const p = [[sx - ca + sa, sz - sa - ca], [sx + ca + sa, sz + sa - ca], [sx + ca - sa, sz + sa + ca], [sx - ca - sa, sz - sa + ca]];
        for (let i = 0; i < 4; i++) { const a = p[i], q = p[(i + 1) % 4]; const dx = q[0] - a[0], dz = q[1] - a[1], L = Math.hypot(dx, dz); quad(a[0], a[1], q[0], q[1], top, top + hh, STYLE.BLANK, 0, 1, 0.2, 1, dz / L, -dx / L); }
        const base = R.count; for (const q of p) R.v({ position: [q[0], top + hh, q[1]], normal: [0, 1, 0], uv: [q[0], q[1]], color: rcol }); R.tri(base, base + 2, base + 1); R.tri(base, base + 3, base + 2); }
      const nt = area > 400 ? 3 : area > 120 ? 2 : 1; let t = 0; for (; t < nt && t < free.length; t++) if (free[t][0] > 5) addTank(R, free[t][1], top, free[t][2], hash(bi * 3 + t));
      if (t < free.length && free[t][0] > 9 && h4 < 0.3 && !commercial && fits(free[t][1], free[t][2], 2.6)) addSolar(R, free[t][1], top, free[t][2], wang + (h3 < 0.5 ? 0 : Math.PI / 2));
      else if (t < free.length && free[t][0] > 3 && h4 > 0.55) addDish(R, free[t][1], top, free[t][2], 2.2 + h3 * 1.4);
    }
  }
  yield 'b2';

  yield 'b3';
  // Shops the map names: each takes the nearest free name-board slot, the same way signs.js hands out its boards, so the room behind the glass is the trade on the board above it.
  { const slots = [], sg = new Grid(24);
    for (const f of fronts) { const nS = Math.max(1, Math.min(6, Math.floor(f.L / 4.2))), seg = f.L / nS; if (Math.min(3.6, seg - 0.4) < 1.6) continue; const mU = f.units ? f.units.length / nS : 0;
      for (let i = 0; i < nS; i++) { const t = (i + 0.5) / nS, sl = { x: f.ax + (f.bx - f.ax) * t, z: f.az + (f.bz - f.az) * t, unit: f.units ? f.units[i * mU + ((mU - 1) >> 1)] : null, place: null }; slots.push(sl); sg.add(sl, sl.x, sl.z, sl.x, sl.z); } }
    const want = [], tm2 = []; for (const p of city.places || []) { if (!(p[3] || p[4])) continue; let bd = 30, bs = null; for (const sl of sg.near(p[0], p[1], 30, tm2)) { const d = Math.hypot(sl.x - p[0], sl.z - p[1]); if (d < bd) { bd = d; bs = sl; } } if (bs) want.push({ p, d: bd }); }
    want.sort((a, b) => a.d - b.d); yield 'b4';
    for (const { p } of want) { let bd = 30, bs = null; for (const sl of sg.near(p[0], p[1], 30, tm2)) { if (sl.place) continue; const d = Math.hypot(sl.x - p[0], sl.z - p[1]); if (d < bd) { bd = d; bs = sl; } } if (!bs) continue; bs.place = p; const u = bs.unit; if (!u) continue;
      u.name = p[3] || p[4]; if (!(p[2] in TRADE_ROOM)) continue; u.trade = p[2]; if (u.closed) continue; u.room = TRADE_ROOM[p[2]]; const d = u.geo.a.fb.d; for (let q = 0; q < 4; q++) d[(u.vi + q) * 2 + 1] = u.room + u.frac; }
    for (const f of fronts) if (f.units) for (const u of f.units) { delete u.geo; delete u.vi; delete u.frac; } }

  yield 'b5'; const chunks = []; const byCell = new Map();
  for (const c of cells.values()) { yield 'b6'; const [cx, cz] = c.k.split(',').map(Number); const g = new THREE.Group(), gx = x0 + (cx + 0.5) * cell, gz = z0 + (cz + 0.5) * cell; g.position.set(gx, 0, gz); /* walls and roofs are stored from the middle of their cell */
    if (!c.wall.empty) { const w = new THREE.Mesh(c.wall.build(gx, gz), wallMat); w.castShadow = w.receiveShadow = true; g.add(w); yield 'b7'; }
    if (!c.roof.empty) { const r = new THREE.Mesh(c.roof.build(gx, gz), roofMat); r.castShadow = r.receiveShadow = true; g.add(r); }
    g.userData = { cx, cz, x: gx, z: gz }; chunks.push(g); byCell.set(c.k, g); }
  // the solid wall fittings ride inside the same cell groups and hide themselves beyond about 210 m
  yield 'b8'; const partCount = parts.count; let fallback = null;
  for (const lod of yield* parts.buildSteps(210)) { const k = Math.floor((lod.position.x - x0) / cell) + ',' + Math.floor((lod.position.z - z0) / cell); let g = byCell.get(k); if (!g) { if (!fallback) { fallback = chunks[0]; } g = fallback; } lod.position.x -= g.position.x; lod.position.z -= g.position.z; g.add(lod); }

  return { chunks, grid, fronts, stats: { parts: partCount, partTriangles: parts.tris, balconyCopings: copings } };
}
