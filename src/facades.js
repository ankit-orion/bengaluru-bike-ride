import { THREE, rng } from './core.js';
import { makeRooms, ROOMS, NROOM } from './facade_extras.js';

// Building fronts are drawn here, in code, as a stack of tiling pictures: each layer shows
// two bays by two floors of one kind of wall. Per layer there is a colour picture, a data picture
// (red = roughness, green = metal, with full green meaning "glass, look into the room behind",
// blue = paint: 1 takes the building's wall colour, 0.5 its trim colour, 0 keeps its own) and a
// height picture that is turned into a normal map (stored in the two alpha channels).
export const BAY = 3.2, FLOOR = 3.25;
export const STYLE = { PLASTER: 0, APART: 1, RIBBON: 2, CURTAIN: 3, GRID: 4, HERITAGE: 5, BLANK: 6, SHOP_GLASS: 7, SHOP_SHUTTER: 8, STILT: 9, PANEL: 10, HOUSE: 11, CORRUGATED: 12, PARAPET: 13, PLAIN: 14, SCHOOL: 15, SHOP_OPEN: 16, STONE: 17 };
const N = 18;
// Things painted on a bay that buildings.js also builds in the round on walls that face a street:
// FEATURES[layer][bx + by * 2] = [{ t: 'chajja' | 'ac' | 'balcony', x, y, w, h }] in metres inside the bay, y down from the top.
export const FEATURES = Array.from({ length: N }, () => [[], [], [], []]);

export function makeFacadeTextures(res = 1024, aniso = 8) {
  const mkc = () => { const cv = document.createElement('canvas'); cv.width = cv.height = res; return cv; };
  const col = mkc(), dat = mkc(), hgt = mkc();
  const c = col.getContext('2d', { willReadFrequently: true }), d = dat.getContext('2d', { willReadFrequently: true }), z = hgt.getContext('2d', { willReadFrequently: true });
  const colData = new Uint8Array(res * res * 4 * N), datData = new Uint8Array(res * res * 4 * N);
  const half = res / 2, sx = half / BAY, sy = half / FLOOR;
  let r = rng(1), curL = 0, curV = 0;
  const D = (rough, metal, tint) => `rgb(${Math.round(rough * 255)},${Math.round(metal * 255)},${Math.round(tint * 255)})`;
  const Z = (h) => { const v = Math.max(0, Math.min(255, Math.round(128 + h * 400))); return `rgb(${v},${v},${v})`; };
  // paint a rectangle (metres, inside the current bay) on the pictures; h is how far it stands out of the wall (metres)
  const box = (x, y, w, hh, color, rough = 0.9, metal = 0, tint = 0, h) => { c.fillStyle = color; c.fillRect(x, y, w, hh); d.fillStyle = D(rough, metal, tint); d.fillRect(x, y, w, hh); if (h !== undefined) { z.fillStyle = Z(h); z.fillRect(x, y, w, hh); } };
  const high = (x, y, w, hh, h) => { z.fillStyle = Z(h); z.fillRect(x, y, w, hh); };
  const shade = (x, y, w, h, a) => { c.fillStyle = `rgba(0,0,0,${a})`; c.fillRect(x, y, w, h); };
  const light = (x, y, w, h, a) => { c.fillStyle = `rgba(255,255,255,${a})`; c.fillRect(x, y, w, h); };
  const fadeDown = (x, y, w, h, a, rgb = '0,0,0') => { const g = c.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`); c.fillStyle = g; c.fillRect(x, y, w, h); };
  const fadeUp = (x, y, w, h, a, rgb = '0,0,0') => { const g = c.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, `rgba(${rgb},0)`); g.addColorStop(1, `rgba(${rgb},${a})`); c.fillStyle = g; c.fillRect(x, y, w, h); };
  const feat = (f) => FEATURES[curL][curV].push(f);
  const GLASS = ['#39434d', '#333c45', '#3f4a54', '#2e373f'];
  // glass: full green in the data picture, so the shader looks into a room there
  const glass = (x, y, w, h, i = 0, hz = -0.1) => { box(x, y, w, h, GLASS[i % 4], 0.06, 1, 0, hz); const g = c.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, 'rgba(255,255,255,0.08)'); g.addColorStop(0.5, 'rgba(0,0,0,0.04)'); g.addColorStop(1, 'rgba(0,0,0,0.18)'); c.fillStyle = g; c.fillRect(x, y, w, h); };
  const streak = (x, y, w, h, a, n = 7) => { for (let i = 0; i < n; i++) { const sxp = x + r() * w, sw = 0.03 + r() * 0.1, sh = h * (0.3 + r() * 0.7); const g = c.createLinearGradient(0, y, 0, y + sh); g.addColorStop(0, `rgba(40,34,26,${a * (0.5 + r())})`); g.addColorStop(1, 'rgba(40,34,26,0)'); c.fillStyle = g; c.fillRect(sxp, y, sw, sh); } };
  const grille = (x, y, w, h, step = 0.14) => { c.fillStyle = 'rgba(28,28,30,0.9)'; d.fillStyle = D(0.55, 0.4, 0); z.fillStyle = Z(-0.03); for (let gx = x + step * 0.8; gx < x + w - 0.04; gx += step) for (const cx of [c, d, z]) cx.fillRect(gx, y, 0.022, h); for (const gy of [0.33, 0.66]) for (const cx of [c, d, z]) cx.fillRect(x, y + h * gy, w, 0.025); };
  const FRAMES = ['#e8e6e0', '#5b4634', '#d9d9d6', '#3a3d40', '#7a5a3e', '#2f5d50'];
  const windowAt = (x, y, w, h, o = {}) => {
    const fr = o.frame || FRAMES[0], ft = o.ft ?? 0.07, wood = fr === '#5b4634' || fr === '#7a5a3e';
    if (o.chajja) { box(x - 0.25, y - 0.3, w + 0.5, 0.1, '#e3e1db', 0.9, 0, 0.5, 0.12); fadeDown(x - 0.25, y - 0.2, w + 0.5, 0.32, 0.3); feat({ t: 'chajja', x: x - 0.25, y: y - 0.3, w: w + 0.5 }); }
    if (o.band) { box(x - 0.14, y - 0.14, w + 0.28, h + 0.28, '#efede8', 0.88, 0, 0.5, 0.035); } // a raised plaster surround
    shade(x - 0.05, y - 0.05, w + 0.1, h + 0.1, 0.45); high(x - 0.02, y - 0.02, w + 0.04, h + 0.04, -0.08);
    box(x, y, w, h, fr, wood ? 0.6 : 0.4, wood ? 0 : 0.45, 0, -0.07);
    const n = o.panes || 2; const pw = (w - ft * (n + 1)) / n;
    for (let i = 0; i < n; i++) glass(x + ft + i * (pw + ft), y + ft, pw, h - 2 * ft, i + (o.seed || 0));
    if (o.transom) box(x, y + h * 0.28, w, ft * 0.8, fr, 0.5, 0.3, 0, -0.07);
    shade(x + ft, y + ft, w - 2 * ft, 0.1, 0.4); shade(x + ft, y + ft, 0.05, h - 2 * ft, 0.25); // shadow of the head and one jamb
    if (o.grill) grille(x + ft, y + ft, w - 2 * ft, h - 2 * ft);
    if (o.sill !== false) { feat({ t: 'sill', x: x - 0.12, y: y + h, w: w + 0.24 }); if (w >= 1) feat({ t: 'jamb', x, y, w, h }); box(x - 0.12, y + h, w + 0.24, 0.08, '#dedcd6', 0.85, 0, 0.5, 0.06); fadeDown(x - 0.1, y + h + 0.08, w + 0.2, 0.16, 0.28); streak(x + 0.05, y + h + 0.1, w - 0.1, 1.0, 0.13); }
  };
  const acUnit = (x, y) => { fadeDown(x + 0.1, y + 0.5, 0.6, 0.8, 0.08, '50,42,30'); feat({ t: 'ac', x, y, w: 0.82, h: 0.56 }); };
  const pipe = (x, colr = '#8d8780') => { shade(x + 0.04, 0, 0.08, FLOOR, 0.25); box(x, 0, 0.1, FLOOR, colr, 0.6, 0, 0); light(x + 0.02, 0, 0.025, FLOOR, 0.3); shade(x + 0.07, 0, 0.03, FLOOR, 0.25); const g = z.createLinearGradient(x - 0.01, 0, x + 0.11, 0); g.addColorStop(0, Z(0)); g.addColorStop(0.5, Z(0.09)); g.addColorStop(1, Z(0)); z.fillStyle = g; z.fillRect(x - 0.01, 0, 0.12, FLOOR); box(x - 0.03, 1.5, 0.16, 0.05, '#55504a', 0.6, 0.3, 0, 0.1); };
  const slabLine = (a = 0.1) => { shade(0, 0, BAY, 0.05, a); light(0, 0.05, BAY, 0.03, 0.07); high(0, 0, BAY, 0.04, -0.012); };
  const band = (y, h, colr = '#efede8', hz = 0.045) => { box(0, y, BAY, h, colr, 0.88, 0, 0.5, hz); fadeDown(0, y + h, BAY, 0.14, 0.22); light(0, y, BAY, 0.02, 0.2); };
  const plaster = (base = '#ebe9e4', tint = 1, rough = 0.93) => {
    for (const cx of [c, d, z]) cx.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = base; c.fillRect(0, 0, res, res); d.fillStyle = D(rough, 0, tint); d.fillRect(0, 0, res, res); z.fillStyle = Z(0); z.fillRect(0, 0, res, res);
    for (let i = 0; i < 420; i++) { const x = r() * res, y = r() * res, rad = res * (0.01 + r() * 0.07), dark = r() < 0.62; const g = c.createRadialGradient(x, y, 0, x, y, rad); g.addColorStop(0, dark ? `rgba(70,60,46,${0.025 + r() * 0.05})` : `rgba(255,255,250,${0.03 + r() * 0.05})`); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; for (const ox of [-res, 0, res]) for (const oy of [-res, 0, res]) c.fillRect(x - rad + ox, y - rad + oy, rad * 2, rad * 2); }
    for (let i = 0; i < 7000; i++) { c.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.03)' : 'rgba(255,255,255,0.035)'; c.fillRect(r() * res, r() * res, 1 + r() * 2, 1 + r() * 2); }
  };
  const flat = (base, rough, metal, tint) => { for (const cx of [c, d, z]) cx.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = base; c.fillRect(0, 0, res, res); d.fillStyle = D(rough, metal, tint); d.fillRect(0, 0, res, res); z.fillStyle = Z(0); z.fillRect(0, 0, res, res); };
  const eachBay = (fn) => { for (let by = 0; by < 2; by++) for (let bx = 0; bx < 2; bx++) { curV = bx + by * 2; for (const cx of [c, d, z]) { cx.save(); cx.setTransform(sx, 0, 0, sy, bx * half, by * half); cx.beginPath(); cx.rect(0, 0, BAY, FLOOR); cx.clip(); } fn(bx, by, bx + by * 2); for (const cx of [c, d, z]) cx.restore(); } };
  const poly = (pts, color, rough, metal, tint, hz) => { for (const [cx, fs] of [[c, color], [d, D(rough, metal, tint)], [z, hz === undefined ? null : Z(hz)]]) { if (!fs) continue; cx.fillStyle = fs; cx.beginPath(); pts.forEach((p, i) => (i ? cx.lineTo(p[0], p[1]) : cx.moveTo(p[0], p[1]))); cx.closePath(); cx.fill(); } };
  // the shop floor: a fascia for the name board, then the opening, then a stone plinth
  const fascia = (colr, tint = 0) => { box(0, 0, BAY, 0.85, colr, 0.6, 0.05, tint, 0.05); fadeDown(0, 0, BAY, 0.3, 0.12); streak(0, 0.05, BAY, 0.7, 0.06, 5); fadeDown(0, 0.85, BAY, 0.2, 0.5); shade(0, 0.83, BAY, 0.02, 0.35); };
  const plinth = (colr = '#5b5853') => { box(0, 3.07, BAY, 0.18, colr, 0.35, 0, 0, 0.03); shade(0, 3.07, BAY, 0.02, 0.35); light(0, 3.09, BAY, 0.012, 0.12); };

  const draw = {
    [STYLE.PLASTER]() { plaster(); eachBay((bx, by, i) => { slabLine(); if (by === 0) band(0, 0.12);
      if (i === 0) windowAt(0.85, 0.95, 1.5, 1.35, { chajja: true, panes: 2, seed: i, frame: FRAMES[3] });
      if (i === 1) windowAt(0.65, 0.95, 1.9, 1.35, { chajja: true, panes: 3, grill: true, seed: i });
      if (i === 2) { windowAt(1.0, 0.95, 1.5, 1.35, { chajja: true, panes: 2, grill: true, seed: i, frame: FRAMES[1] }); acUnit(0.08, 1.75); }
      if (i === 3) { windowAt(0.55, 0.95, 1.4, 1.35, { chajja: true, panes: 2, seed: i }); windowAt(2.35, 1.0, 0.55, 0.6, { panes: 1, grill: true, sill: false }); pipe(3.02); } }); },
    [STYLE.APART]() { plaster(); eachBay((bx, by, i) => { slabLine(0.14); band(0, 0.1);
      if (bx === 0) { // the balcony bay: a door and a window set back; the balcony itself is built in the round on street walls
        shade(0.32, 0.6, 2.56, 2.5, 0.1); high(0.35, 0.62, 2.5, 2.46, -0.03);
        box(0.5, 0.82, 1.0, 2.28, by ? '#6b4a32' : '#5b6b73', 0.55, 0, 0, -0.08); shade(0.5, 0.82, 1.0, 0.1, 0.35); glass(0.6, 0.95, 0.8, 1.0, i + 1); box(0.5, 2.0, 1.0, 0.04, '#3b3026', 0.6);
        windowAt(1.75, 0.95, 1.05, 1.3, { panes: 2, grill: true, seed: i, sill: true });
        fadeDown(0.3, 0.6, 2.6, 0.5, 0.22); feat({ t: 'balcony', x: 0.18, y: 3.2, w: 2.84, h: 1.0 });
        if (by === 1) { c.fillStyle = 'rgba(170,70,52,0.9)'; c.fillRect(2.0, 2.35, 0.55, 0.5); c.fillStyle = 'rgba(226,220,200,0.9)'; c.fillRect(1.35, 2.38, 0.5, 0.46); } // washing behind the rail
      } else { windowAt(0.75, 1.0, 1.7, 1.3, { chajja: true, panes: 3, grill: true, seed: i, frame: by ? FRAMES[0] : FRAMES[2] }); if (by === 0) acUnit(2.3, 0.22); if (by === 1) pipe(0.1); } }); },
    [STYLE.RIBBON]() { plaster('#e6e4df'); eachBay((bx, by, i) => { box(0, 0.85, BAY, 1.45, '#b9bcbe', 0.4, 0.5, 0, -0.06); for (let k = 0; k < 4; k++) glass(0.04 + k * 0.8, 0.9, 0.72, 1.35, k + i); shade(0, 0.85, BAY, 0.12, 0.45); band(2.3, 0.07, '#e9e7e2', 0.05); fadeDown(0, 2.37, BAY, 0.3, 0.22); streak(0, 2.38, BAY, 0.9, 0.11); band(0.76, 0.09, '#e9e7e2', 0.08); shade(0, 0, BAY, 0.04, 0.16); if (i === 3) acUnit(0.2, 2.55); if (i === 0) acUnit(2.1, 2.55); }); },
    [STYLE.CURTAIN]() { flat('#5a6f80', 0.08, 0.85, 0.12);
      eachBay((bx, by, i) => { for (let k = 0; k < 2; k++) { glass(k * 1.6 + 0.03, 0.75, 1.54, 2.47, k + i * 2, -0.02); box(k * 1.6 + 0.03, 0.03, 1.54, 0.69, ['#34444f', '#3b4c58'][(k + i) % 2], 0.12, 0.85, 0.1, -0.02); } c.fillStyle = '#a4a9ac'; d.fillStyle = D(0.35, 0.8, 0); z.fillStyle = Z(0.03); for (const cx of [c, d, z]) { for (const x of [0, 1.585, 3.185]) cx.fillRect(x - 0.01, 0, 0.05, FLOOR); for (const y of [0, 0.72]) cx.fillRect(0, y, BAY, 0.035); } }); },
    [STYLE.GRID]() { plaster('#e6e3dd'); eachBay((bx, by, i) => { box(0.3, 0.5, 2.6, 2.75, '#33363a', 0.9, 0, 0, -0.2); fadeDown(0.3, 0.5, 2.6, 1.0, 0.5); for (let k = 0; k < 3; k++) glass(0.42 + k * 0.82, 0.9, 0.72, 1.55, k + i, -0.2); box(0.36, 2.5, 2.48, 0.75, '#dbd8d1', 0.9, 0, 1, -0.16); shade(0.3, 2.5, 2.6, 0.06, 0.35); shade(0.3, 0.5, 0.1, 2.75, 0.3); light(0, 0, 0.3, FLOOR, 0.05); shade(2.9, 0, 0.04, FLOOR, 0.1); streak(0.3, 0, 2.6, 0.5, 0.09); if (i === 2) acUnit(1.9, 2.6); }); },
    [STYLE.HERITAGE]() { plaster('#efece5'); eachBay((bx, by, i) => { box(0, 0, BAY, 0.24, '#f3f0e9', 0.85, 0, 0.5, 0.1); box(0, 0.24, BAY, 0.07, '#efece5', 0.85, 0, 0.5, 0.05); fadeDown(0, 0.31, BAY, 0.25, 0.28); box(0, 0, 0.3, FLOOR, '#f1eee7', 0.85, 0, 0.5, 0.07); shade(0.3, 0.3, 0.05, FLOOR, 0.16); light(0.02, 0.3, 0.03, FLOOR, 0.2);
        const x = 1.05, w = 1.25, y = 0.8, h = 2.0; const arch = (cx, o) => { cx.beginPath(); cx.moveTo(x - o, y + h + (o ? 0.05 : 0)); cx.lineTo(x - o, y + 0.5); cx.arc(x + w / 2, y + 0.5, w / 2 + o, Math.PI, 0); cx.lineTo(x + w + o, y + h + (o ? 0.05 : 0)); cx.closePath(); cx.fill(); };
        c.fillStyle = '#f4f1ea'; d.fillStyle = D(0.8, 0, 0.5); z.fillStyle = Z(0.06); for (const cx of [c, d, z]) arch(cx, 0.15);
        c.fillStyle = by ? '#3f5a4b' : '#4b3a2c'; d.fillStyle = D(0.55, 0, 0); z.fillStyle = Z(-0.1); for (const cx of [c, d, z]) arch(cx, 0);
        for (const px of [x + 0.09, x + w / 2 + 0.04]) glass(px, y + 0.6, w / 2 - 0.13, 0.62, i); c.fillStyle = GLASS[i % 4]; d.fillStyle = D(0.06, 1, 0); for (const cx of [c, d]) { cx.beginPath(); cx.arc(x + w / 2, y + 0.5, w / 2 - 0.09, Math.PI, 0); cx.closePath(); cx.fill(); }
        c.fillStyle = 'rgba(0,0,0,0.28)'; for (let ly = y + 1.36; ly < y + h - 0.06; ly += 0.07) c.fillRect(x + 0.09, ly, w - 0.18, 0.03); // louvred shutters below
        box(x + w / 2 - 0.03, y - 0.1, 0.06, h + 0.1, by ? '#35503f' : '#3f3024', 0.55, 0, 0, -0.08); shade(x, y + 0.5, w, 0.1, 0.3);
        box(x - 0.24, y + h, w + 0.48, 0.11, '#f1eee7', 0.85, 0, 0.5, 0.09); fadeDown(x - 0.24, y + h + 0.11, w + 0.48, 0.2, 0.3); streak(x - 0.1, y + h + 0.11, w + 0.2, 0.4, 0.16); streak(0, 0.3, BAY, 0.6, 0.08); }); },
    [STYLE.BLANK]() { plaster('#e8e5df'); eachBay((bx, by, i) => { slabLine(0.1); streak(0, 0, BAY, 2.6, 0.1, 9); if (i === 1) windowAt(1.9, 1.0, 0.7, 0.55, { panes: 1, grill: true, sill: false, frame: FRAMES[3] }); if (i === 2) pipe(0.6); if (i === 3) { pipe(2.2, '#a9a49b'); windowAt(0.6, 1.1, 0.9, 1.0, { panes: 1, grill: true, chajja: true }); } if (i === 0) { const g = c.createRadialGradient(2.0, 1.8, 0.1, 2.0, 1.8, 1.3); g.addColorStop(0, 'rgba(90,78,60,0.14)'); g.addColorStop(1, 'rgba(90,78,60,0)'); c.fillStyle = g; c.fillRect(0, 0, BAY, FLOOR); } }); },
    [STYLE.SHOP_GLASS]() { plaster('#e3e1dc', 0.5); eachBay((bx, by, i) => { fascia(by ? '#ece9e3' : '#34373b', by ? 0.5 : 0); box(0, 0.95, BAY, 2.12, '#b3b6b8', 0.35, 0.7, 0, -0.04); shade(0, 0.95, BAY, 0.05, 0.4);
        if (i === 0) { glass(0.06, 1.0, 1.9, 2.02, i); glass(2.02, 1.0, 1.12, 2.02, i + 1); box(2.6, 1.9, 0.04, 0.38, '#e2e2e2', 0.25, 0.8, 0, -0.02); box(1.96, 0.95, 0.06, 2.12, '#8d9092', 0.35, 0.7, 0, -0.02); }
        else if (i === 1) { glass(0.06, 1.0, 1.5, 2.02, i); glass(1.62, 1.0, 1.52, 2.02, i + 2); }
        else if (i === 2) { glass(0.06, 1.0, 3.08, 1.62, i); box(0, 2.62, BAY, 0.45, '#6f6a62', 0.4, 0, 0, 0.0); light(0, 2.62, BAY, 0.02, 0.2); for (const mx of [1.06, 2.12]) box(mx - 0.02, 1.0, 0.04, 1.62, '#9a9d9f', 0.35, 0.7, 0, -0.03); }
        else { glass(0.06, 1.0, 0.9, 2.02, i); glass(1.02, 1.0, 0.56, 2.02, i + 1); glass(1.64, 1.0, 0.56, 2.02, i + 1); glass(2.26, 1.0, 0.88, 2.02, i + 2); for (const hx of [1.5, 1.66]) box(hx, 1.75, 0.035, 0.5, '#e2e2e2', 0.25, 0.8, 0, -0.02); }
        box(0, 1.0 - 0.05, BAY, 0.05, '#9a9d9f', 0.35, 0.7, 0, -0.03); fadeDown(0.06, 1.0, 3.08, 0.5, 0.25); plinth(i % 2 ? '#4c4a47' : '#6a655d'); box(0, 0.95, 0.06, 2.12, '#9a9d9f', 0.35, 0.7, 0, -0.03); box(BAY - 0.06, 0.95, 0.06, 2.12, '#9a9d9f', 0.35, 0.7, 0, -0.03); }); },
    [STYLE.SHOP_SHUTTER]() { plaster('#e3e1dc', 0.5); eachBay((bx, by, i) => { fascia(by ? '#ece9e3' : '#d9d2bf', by ? 0.5 : 0);
        const base = [['#8f9498', '#7d8286'], ['#6f8fae', '#5f7e9c'], ['#a39c8a', '#918a79'], ['#7f8a7c', '#6f7a6c']][i]; box(0.04, 0.92, 3.12, 2.2, base[0], 0.45, 0.6, 0, -0.05);
        c.fillStyle = base[1]; for (let y = 0.92; y < 3.1; y += 0.09) c.fillRect(0.04, y + 0.045, 3.12, 0.045); for (let y = 0.92; y < 3.1; y += 0.09) { light(0.04, y, 3.12, 0.012, 0.25); high(0.04, y, 3.12, 0.045, -0.035); }
        if (i === 3) { box(0.04, 1.75, 3.12, 1.37, '#1d1e20', 0.2, 1, 0, -0.12); box(0.04, 1.67, 3.12, 0.1, '#5c6064', 0.5, 0.6, 0, -0.03); } // half open: the shop shows below
        streak(0.04, 0.92, 3.12, 1.8, 0.12); if (i !== 3) { box(1.45, 2.95, 0.3, 0.12, '#3c3f42', 0.5, 0.7, 0, -0.02); box(0.04, 3.02, 3.12, 0.1, '#55585b', 0.5, 0.6, 0, -0.03); }
        box(0, 0.92, 0.05, 2.2, '#4f5356', 0.5, 0.6, 0, 0); box(BAY - 0.05, 0.92, 0.05, 2.2, '#4f5356', 0.5, 0.6, 0, 0); plinth('#77736b'); }); },
    [STYLE.SHOP_OPEN]() { plaster('#e3e1dc', 0.5); eachBay((bx, by, i) => { fascia(by ? '#e6e2d6' : '#ece9e3', by ? 0 : 0.5);
        box(0, 0.88, BAY, 0.3, '#7a7f83', 0.45, 0.6, 0, 0.0); for (let y = 0.9; y < 1.18; y += 0.07) shade(0, y, BAY, 0.02, 0.25); shade(0, 1.16, BAY, 0.03, 0.5); // the rolled-up shutter
        box(0, 1.18, BAY, 1.94, '#16171a', 0.2, 1, 0, -0.15); plinth(['#8a857c', '#6f6a62', '#8a857c', '#5b5853'][i]); light(0, 3.07, BAY, 0.03, 0.1); }); },
    [STYLE.STILT]() { plaster('#e6e3dd'); eachBay((bx, by, i) => { box(0.42, 0.5, 2.78, 2.75, '#17181a', 0.2, 1, 0, -0.25); // the opening: the shader shows the car park through it
        
        if (i === 0) { c.fillStyle = 'rgba(40,40,44,1)'; d.fillStyle = D(0.5, 0.5, 0); for (let x = 0.5; x < 3.2; x += 0.16) { c.fillRect(x, 1.3, 0.035, 1.95); d.fillRect(x, 1.3, 0.035, 1.95); } box(0.42, 1.28, 2.78, 0.07, '#2a2a2e', 0.5, 0.5, 0); box(0.42, 3.1, 2.78, 0.07, '#2a2a2e', 0.5, 0.5, 0); }
        shade(0.42, 0.5, 2.78, 0.08, 0.4); light(0, 0, 0.42, FLOOR, 0.04); shade(0.42, 0.5, 0.06, 2.75, 0.25); streak(0, 0, 0.42, 1.2, 0.1); fadeUp(0, 2.6, 0.42, 0.65, 0.16, '60,52,40'); }); },
    [STYLE.PANEL]() { flat('#dfe0e0', 0.38, 0.3, 0.75);
      eachBay((bx, by, i) => { c.fillStyle = 'rgba(0,0,0,0.3)'; z.fillStyle = Z(-0.03); for (const cx of [c, z]) { for (const x of [0, 1.6]) cx.fillRect(x, 0, 0.025, FLOOR); for (const y of [0, 0.8, 2.45]) cx.fillRect(0, y, BAY, 0.025); } box(0.5, 0.9, 2.2, 1.5, '#2b2f33', 0.4, 0.6, 0, -0.06); glass(0.56, 0.96, 1.02, 1.38, i, -0.08); glass(1.62, 0.96, 1.02, 1.38, i + 1, -0.08); shade(0.56, 0.96, 2.08, 0.08, 0.35); const g = c.createLinearGradient(0, 0, BAY, FLOOR); g.addColorStop(0, 'rgba(255,255,255,0.06)'); g.addColorStop(1, 'rgba(0,0,0,0.06)'); c.fillStyle = g; c.fillRect(0, 0, BAY, FLOOR); streak(0.5, 2.42, 2.2, 0.6, 0.07, 4); }); },
    [STYLE.HOUSE]() { plaster(); eachBay((bx, by, i) => { slabLine(0.12);
        if (i === 2) { feat({ t: 'door', x: 1.0, y: 0.9, w: 1.2, h: 2.35 }); box(1.0, 0.9, 1.2, 2.35, '#efede8', 0.85, 0, 0.5, 0.04); box(1.1, 1.0, 1.0, 2.25, '#6b4a30', 0.55, 0, 0, -0.07); shade(1.1, 1.0, 1.0, 0.1, 0.35); c.lineWidth = 0.02; c.strokeStyle = 'rgba(0,0,0,0.3)'; for (const [px, py] of [[1.2, 1.15], [1.65, 1.15], [1.2, 2.2], [1.65, 2.2]]) c.strokeRect(px, py, 0.36, 0.9); box(1.98, 2.15, 0.06, 0.14, '#c9b46a', 0.3, 0.9, 0); box(0.8, 3.1, 1.6, 0.15, '#9a968e', 0.9, 0, 0, 0.1); windowAt(2.45, 1.1, 0.5, 0.9, { panes: 1, grill: true, sill: false }); }
        else if (i === 3) { windowAt(0.5, 1.0, 1.4, 1.25, { chajja: true, panes: 2, grill: true, seed: i, frame: FRAMES[4] }); box(2.35, 1.6, 0.45, 0.6, '#8a8f93', 0.5, 0.5, 0, 0.08); shade(2.35, 2.2, 0.45, 0.04, 0.3); pipe(3.0); }
        else if (i === 0) { windowAt(0.9, 1.0, 1.4, 1.25, { chajja: true, panes: 2, grill: true, seed: i, band: true }); }
        else { windowAt(0.7, 1.0, 1.8, 1.25, { chajja: true, panes: 3, grill: true, seed: i, frame: FRAMES[5] }); acUnit(0.05, 0.3); }
        fadeUp(0, 2.5, BAY, 0.75, 0.1, '70,60,44'); }); },
    [STYLE.CORRUGATED]() { flat('#c4c6c6', 0.42, 0.55, 0.8);
      eachBay((bx, by, i) => { for (let x = 0; x < BAY; x += 0.16) { shade(x, 0, 0.05, FLOOR, 0.16); light(x + 0.08, 0, 0.03, FLOOR, 0.14); const g = z.createLinearGradient(x, 0, x + 0.16, 0); g.addColorStop(0, Z(-0.02)); g.addColorStop(0.5, Z(0.02)); g.addColorStop(1, Z(-0.02)); z.fillStyle = g; z.fillRect(x, 0, 0.16, FLOOR); } shade(0, 0, BAY, 0.03, 0.25); streak(0, 0, BAY, 2.2, 0.1); }); },
    [STYLE.PARAPET]() { plaster('#e9e6e0'); eachBay(() => { box(0, 0, BAY, 0.12, '#dedbd4', 0.9, 0, 0.5, 0.05); fadeDown(0, 0.12, BAY, 0.3, 0.3); streak(0, 0.1, BAY, 2.6, 0.16, 10); shade(0, FLOOR - 0.06, BAY, 0.06, 0.12); }); },
    [STYLE.PLAIN]() { plaster('#eae8e3'); eachBay(() => { slabLine(0.1); streak(0, 0, BAY, 1.6, 0.05, 4); }); },
    [STYLE.SCHOOL]() { plaster('#ebe8e2'); eachBay((bx, by, i) => { box(0.38, 0.6, 2.82, 2.0, '#25282b', 0.95, 0, 0, -0.25); const g = c.createLinearGradient(0, 0.6, 0, 2.6); g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(1, 'rgba(120,112,98,0.35)'); c.fillStyle = g; c.fillRect(0.38, 0.6, 2.82, 2.0);
        box(1.0, 1.1, 0.9, 1.5, '#5d6f63', 0.6, 0, 0); c.fillStyle = 'rgba(210,205,190,0.25)'; c.fillRect(2.1, 1.2, 0.85, 0.9); box(0.38, 2.6, 2.82, 0.65, '#e3e0d9', 0.9, 0, 1, -0.02); shade(0.38, 2.6, 2.82, 0.05, 0.3); shade(0.38, 0.6, 2.82, 0.1, 0.45); light(0, 0, 0.38, FLOOR, 0.05); shade(0.38, 0.6, 0.06, 2.0, 0.25); streak(0.4, 2.65, 2.8, 0.6, 0.12); }); },
    [STYLE.STONE]() { flat('#b9b2a4', 0.86, 0, 0.5); // coursed stone with tall shuttered windows, as on the old Cantonment buildings
      for (let row = 0; row < 26; row++) { const hgtpx = res / 26, y = row * hgtpx; let x = -(row % 2) * res * 0.06 - r() * 10; while (x < res) { const w = res * (0.07 + r() * 0.09), v = 150 + Math.floor(r() * 60); c.fillStyle = `rgb(${v + 22},${v + 14},${v})`; c.fillRect(x + 1, y + 1, w - 2, hgtpx - 2); z.fillStyle = Z(0.012 + r() * 0.014); z.fillRect(x + 2, y + 2, w - 4, hgtpx - 4); c.fillStyle = 'rgba(70,62,50,0.5)'; c.fillRect(x, y, 1.5, hgtpx); x += w; } c.fillStyle = 'rgba(70,62,50,0.5)'; c.fillRect(0, y, res, 1.5); }
      for (let i = 0; i < 160; i++) { const x = r() * res, y = r() * res, rad = res * (0.02 + r() * 0.06); const g = c.createRadialGradient(x, y, 0, x, y, rad); g.addColorStop(0, `rgba(50,44,34,${0.04 + r() * 0.07})`); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(x - rad, y - rad, rad * 2, rad * 2); }
      eachBay((bx, by, i) => { box(0, 0, BAY, 0.2, '#c9c3b6', 0.85, 0, 0.5, 0.08); fadeDown(0, 0.2, BAY, 0.22, 0.3); const x = 1.0, w = 1.2, y = 0.85, h = 1.95;
        box(x - 0.16, y - 0.16, w + 0.32, h + 0.16, '#d6d0c3', 0.85, 0, 0.5, 0.05); shade(x - 0.03, y - 0.03, w + 0.06, h + 0.03, 0.4); box(x, y, w, h, by ? '#3f5a4b' : '#54402f', 0.55, 0, 0, -0.1);
        glass(x + 0.08, y + 0.08, w / 2 - 0.12, 0.6, i); glass(x + w / 2 + 0.04, y + 0.08, w / 2 - 0.12, 0.6, i + 1); c.fillStyle = 'rgba(0,0,0,0.3)'; for (let ly = y + 0.8; ly < y + h - 0.06; ly += 0.07) c.fillRect(x + 0.08, ly, w - 0.16, 0.03);
        box(x + w / 2 - 0.03, y, 0.06, h, by ? '#35503f' : '#48362a', 0.55, 0, 0, -0.08); shade(x, y, w, 0.1, 0.3); box(x - 0.24, y + h, w + 0.48, 0.12, '#d6d0c3', 0.85, 0, 0.5, 0.09); fadeDown(x - 0.24, y + h + 0.12, w + 0.48, 0.2, 0.3); streak(x - 0.1, y + h + 0.12, w + 0.2, 0.5, 0.2); streak(0, 0.2, BAY, 0.8, 0.1); }); },
  };

  const tex = Math.max(1, Math.round(res / 512)); // how many pixels either side to measure the slope over
  for (let l = 0; l < N; l++) {
    r = rng(100 + l * 17); curL = l; draw[l]();
    const ci = c.getImageData(0, 0, res, res).data, di = d.getImageData(0, 0, res, res).data, zi = z.getImageData(0, 0, res, res).data; const off = l * res * res * 4;
    const k = 0.3 / 400 / (2 * tex * (BAY / half)); // grey step to metres to slope, then softened
    for (let y = 0; y < res; y++) { const ty = res - 1 - y, yu = ((y - tex + res) % res) * res, yd = ((y + tex) % res) * res, yr = y * res;
      for (let x = 0; x < res; x++) { const s = (yr + x) * 4, t = off + (ty * res + x) * 4; const xl = (x - tex + res) % res, xr = (x + tex) % res;
        const nx = -(zi[(yr + xr) * 4] - zi[(yr + xl) * 4]) * k, ny = (zi[(yd + x) * 4] - zi[(yu + x) * 4]) * k;
        colData[t] = ci[s]; colData[t + 1] = ci[s + 1]; colData[t + 2] = ci[s + 2]; colData[t + 3] = Math.max(0, Math.min(255, 128 + nx * 127));
        datData[t] = di[s]; datData[t + 1] = di[s + 1]; datData[t + 2] = di[s + 2]; datData[t + 3] = Math.max(0, Math.min(255, 128 + ny * 127)); } }
  }
  const mk = (data, srgb) => { const t = new THREE.DataArrayTexture(data, res, res, N); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; };

  // blotches, runs and patches for weathering: red = soft blotches, green = vertical runs, blue = patches with harder edges
  const nz = document.createElement('canvas'); nz.width = nz.height = 256; const ng = nz.getContext('2d'); const nr = rng(31); ng.fillStyle = '#000'; ng.fillRect(0, 0, 256, 256); ng.globalCompositeOperation = 'lighter';
  const wrapDraw = (fn) => { for (const ox of [-256, 0, 256]) for (const oy of [-256, 0, 256]) { ng.setTransform(1, 0, 0, 1, ox, oy); fn(); } ng.setTransform(1, 0, 0, 1, 0, 0); };
  for (let i = 0; i < 260; i++) { const x = nr() * 256, y = nr() * 256, rad = 8 + nr() * 40, v = Math.floor(20 + nr() * 60); wrapDraw(() => { const g = ng.createRadialGradient(x, y, 0, x, y, rad); g.addColorStop(0, `rgba(${v},0,0,1)`); g.addColorStop(1, 'rgba(0,0,0,1)'); ng.fillStyle = g; ng.fillRect(x - rad, y - rad, rad * 2, rad * 2); }); }
  for (let i = 0; i < 420; i++) { const x = nr() * 256, y = nr() * 256, w = 1 + nr() * 5, h = 20 + nr() * 110, v = Math.floor(30 + nr() * 90); wrapDraw(() => { const g = ng.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, `rgba(0,${v},0,1)`); g.addColorStop(1, 'rgba(0,0,0,1)'); ng.fillStyle = g; ng.fillRect(x, y, w, h); }); }
  for (let i = 0; i < 150; i++) { const x = nr() * 256, y = nr() * 256, rad = 5 + nr() * 22, v = Math.floor(40 + nr() * 90); wrapDraw(() => { ng.fillStyle = `rgba(0,0,${v},1)`; ng.beginPath(); ng.ellipse(x, y, rad, rad * (0.4 + nr() * 0.8), nr() * 3, 0, 7); ng.fill(); }); }
  const noise = new THREE.CanvasTexture(nz); noise.wrapS = noise.wrapT = THREE.RepeatWrapping; noise.colorSpace = THREE.NoColorSpace;
  const detail = new THREE.TextureLoader().load('/tex/paintedplaster017_n.jpg'); detail.wrapS = detail.wrapT = THREE.RepeatWrapping; detail.anisotropy = aniso;
  const rooms = makeRooms(res / 2, aniso);
  return { color: mk(colData, true), data: mk(datData, false), noise, detail, rooms };
}

// one material draws every wall in the city. Each wall piece carries: its paint colour (color), which layer it shows,
// between which bays the windows run (outside that the wall is plain), a number that makes this building differ from
// the next (fa = layer, first bay, last bay, seed) and the height of the top of the wall plus which shop is behind the glass (fb).
export function makeFacadeMaterial(tex) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, vertexColors: true, side: THREE.DoubleSide });
  m.defines = { USE_UV: '' };
  const RS = tex.rooms.image.width;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uFacade = { value: tex.color }; sh.uniforms.uFacadeData = { value: tex.data }; sh.uniforms.uRooms = { value: tex.rooms }; sh.uniforms.uNoise = { value: tex.noise }; sh.uniforms.uDetailN = { value: tex.detail };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 fa; attribute vec2 fb; varying vec4 vFa; varying vec2 vFb; varying vec3 vWPos; varying vec3 vWN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFa = fa; vFb = fb; vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vWN = normal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        precision highp sampler2DArray; uniform sampler2DArray uFacade; uniform sampler2DArray uFacadeData; uniform sampler2DArray uRooms; uniform sampler2D uNoise; uniform sampler2D uDetailN;
        varying vec4 vFa; varying vec2 vFb; varying vec3 vWPos; varying vec3 vWN;
        vec4 gFD; vec2 gFN; float gGlass; float gSpec; vec3 gRoom; float gPlaster; float gRev = 0.0;
        float fhash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`)
      .replace('#include <map_fragment>', `
        { float L = floor(vFa.x + 0.5), seed = vFa.w; vec2 uv = vUv;
          float pier = step(uv.x, vFa.y) + step(vFa.z, uv.x); if (pier > 0.5) L = ${STYLE.PLAIN}.0;
          vec3 fuv = vec3(uv * 0.5, L); vec4 fc = texture(uFacade, fuv); gFD = texture(uFacadeData, fuv); gFN = vec2(fc.a, gFD.a) * 2.0 - 1.0;
          // paint and trim
          vec3 paint = vColor.rgb; float ts = fract(seed * 7.31); if (L == ${STYLE.BLANK}.0) paint = mix(paint, vec3(0.47, 0.46, 0.43), step(0.62, fract(seed * 23.0)) * 0.8); // side walls are often left as bare cement
          vec3 trim = ts < 0.5 ? mix(paint, vec3(0.86, 0.84, 0.78), 0.8) : ts < 0.8 ? paint * 0.7 : ts < 0.9 ? vec3(0.30, 0.07, 0.05) : vec3(0.78, 0.76, 0.70);
          float wP = clamp(gFD.b * 2.0 - 1.0, 0.0, 1.0), wT = 1.0 - abs(gFD.b * 2.0 - 1.0); gPlaster = wP + wT;
          vec3 base = fc.rgb * (paint * wP + trim * wT + vec3(1.0 - wP - wT));
          // weather: blotches, runs from the top of the wall, damp above the ground
          vec2 wm = vec2(uv.x * 3.2, vWPos.y); vec4 n1 = texture(uNoise, wm * 0.021 + seed * 13.7); vec4 n2 = texture(uNoise, vec2(wm.x * 0.13, wm.y * 0.045) + seed * 5.3);
          float dTop = max(vFb.x - vWPos.y, 0.0);
          float runs = smoothstep(0.10, 0.42, n2.g) * exp(-dTop * 0.33) * (0.35 + 0.65 * fract(seed * 3.7));
          float damp = smoothstep(1.7, 0.2, vWPos.y) * smoothstep(0.5, 1.0, n1.b + n2.r * 0.6) * 0.5;
          float blot = (n1.r - 0.45) * 0.3 + (n2.b - 0.45) * 0.10;
          base *= mix(1.0, 1.0 - blot, gPlaster);
          base = mix(base, base * vec3(0.56, 0.54, 0.49), gPlaster * clamp(runs * 0.5 + damp * 0.8, 0.0, 0.7));
          // glass: look into a room behind it
          gGlass = smoothstep(0.86, 0.97, gFD.g); gSpec = 0.0; gRoom = vec3(0.0);
          if (gGlass > 0.003) {
            bool shop = vFb.y >= 0.0, park = L == ${STYLE.STILT}.0; vec2 cell = floor(uv);
            // a shop's room is as wide as the shop; upstairs one room runs behind three windows
            float x0 = shop ? vFa.y : floor(cell.x / 3.0) * 3.0, x1 = shop ? vFa.z : x0 + 3.0; vec2 rid = vec2(x0, cell.y);
            float h1 = fhash(cell + L * 7.3 + seed * 91.0), h2 = fhash(rid * 1.7 + 3.1 + seed * 57.0), h3 = fhash(rid + L * 3.3 + seed * 23.0);
            float fh = shop ? 3.7 : 3.25, Hc = (shop ? 0.75 : 0.9) * fh, Wm = (x1 - x0) * 3.2;
            vec3 Nw = normalize(vWN), Tw = vec3(Nw.z, 0.0, -Nw.x), Vw = vWPos - cameraPosition;
            vec3 rd = vec3(dot(Vw, Tw), Vw.y, -dot(Vw, Nw)); rd.z = max(abs(rd.z), 1e-4); rd /= length(rd);
            vec3 ro = vec3((uv.x - x0) * 3.2, (uv.y - cell.y) * fh, 0.0);
            float office = (L == 2.0 || L == 3.0 || L == 4.0 || L == 10.0) ? 1.0 : 0.0;
            float uvar = shop ? fract(vFb.y) * 1.25 : h2; float typ = shop ? floor(vFb.y + 0.01) : park ? ${ROOMS.PARKING}.0 : (office > 0.5 ? ${ROOMS.OFFICE}.0 : ${ROOMS.HOME}.0 + floor(h2 * 2.0));
            float Dp = shop ? 4.2 + 2.0 * fract(uvar * 7.3 + seed) : park ? 6.0 : 3.9 + h3;
            float tx = (rd.x > 0.0 ? Wm - ro.x : -ro.x) / (abs(rd.x) < 1e-5 ? 1e-5 : rd.x), ty = (rd.y > 0.0 ? Hc - ro.y : -ro.y) / (abs(rd.y) < 1e-5 ? 1e-5 : rd.y), tz = Dp / rd.z;
            float t = min(tz, min(tx, ty)); vec3 hp = ro + rd * t;
            vec2 ddx = dFdx(uv), ddy = dFdy(uv); float lod = clamp(0.25 * log2(max(dot(ddx, ddx), 1e-12) * ${(RS * RS).toFixed(1)}) + 0.25 * log2(max(dot(ddy, ddy), 1e-12) * ${(RS * RS).toFixed(1)}), 0.0, 5.0);
            // the pictures are of a room about 4.6 m wide: a longer room shows it again as a mirror image, and some rooms are flipped
            float nrep = max(1.0, floor(Wm / 4.6 + 0.5)), ub = 1.0 - abs(mod(hp.x / Wm * nrep, 2.0) - 1.0); if (fract(uvar * 4.7 + 0.3) > 0.5) ub = 1.0 - ub;
            vec3 ruv; float edge = 0.008 * exp2(lod), zd = clamp(hp.z / Dp, edge, 1.0 - edge) * 0.5;
            if (t == tz) ruv = vec3(clamp(ub, edge * 0.5, 1.0 - edge * 0.5), hp.y / Hc, typ * 3.0);
            else if (t == tx) ruv = vec3((ub > 0.5 ? 0.5 : 0.0) + zd, hp.y / Hc, typ * 3.0 + 1.0);
            else ruv = vec3(clamp(ub, edge * 0.5, 1.0 - edge * 0.5), (rd.y > 0.0 ? 0.5 : 0.0) + zd, typ * 3.0 + 2.0);
            vec3 ic = textureLod(uRooms, ruv, lod + 0.2).rgb;
            ic *= mix(1.12, 0.78, clamp(hp.z / Dp, 0.0, 1.0)); // daylight from the street fades towards the back
            // curtains and blinds hang just inside upstairs windows
            if (!shop && !park && L != 3.0) { float tp = 0.22 / rd.z; if (tp < t) { vec3 pp = ro + rd * tp; vec4 pc = textureLod(uRooms, vec3(pp.x / 3.2, clamp(pp.y / Hc, 0.004, 0.996), ${NROOM * 3}.0 + office * 2.0 + floor(fract(h1 * 7.0) * 2.0)), lod); ic = ic * (1.0 - pc.a) + pc.rgb * 2.2; } }
            float open = (L == ${STYLE.SHOP_OPEN}.0 || park) ? 1.0 : 0.0;
            // by day a room is several stops darker than the street; about one shop in four has its lights on
            float lit = shop ? (fract(uvar * 5.7 + seed * 11.0) < 0.27 ? 0.95 : 0.3 + 0.2 * fract(uvar * 3.3)) + 0.18 * open : (office > 0.5 ? 0.16 + 0.2 * h3 : 0.13 + 0.22 * step(0.6, h3)); if (shop) ic *= mix(vec3(1.0, 0.94, 0.86), vec3(0.9, 0.96, 1.0), fract(uvar * 9.1));
            if (L == 3.0) lit *= 0.5;
            // some upstairs windows have the curtains or blinds drawn
            if (park) lit = 0.3; float drawn = (!shop && !park && h1 < (office > 0.5 ? 0.16 : 0.3)) ? 1.0 : 0.0; vec3 curtain = h2 < 0.33 ? vec3(0.58, 0.54, 0.44) : h2 < 0.66 ? vec3(0.36, 0.42, 0.48) : vec3(0.48, 0.30, 0.20);
            if (L == ${STYLE.SHOP_SHUTTER}.0) { drawn = 0.0; lit *= shop ? 0.7 : 0.2; } // under a half-raised shutter
            gRoom = mix(ic * lit, curtain * 0.5, drawn);
            float dirt = 0.02 + 0.05 * n1.b + 0.03 * n2.g; gSpec = mix(L == 3.0 ? 0.22 : (shop ? 0.11 : 0.14), 0.0, open); ic *= mix(vec3(0.88, 0.93, 0.9), vec3(1.0), open);
            base = mix(base, mix(vec3(dirt), vec3(0.0), open), gGlass);
            gRoom *= mix(1.0 - dirt * 2.0, 1.0, open) * (1.0 - 0.75 * pow(1.0 - rd.z, 4.0) * (1.0 - open));
            // The wall has thickness and the glass sits back in it. Follow the line of sight that far into the opening: if it has left the
            // pane by then, what is seen is the side of the opening (the reveal), its underside dark, its sill catching the light.
            if (!shop && !park && L != 3.0) { vec2 off = vec2(rd.x / (rd.z * 3.2), rd.y / (rd.z * fh)) * 0.17;
              float gx = smoothstep(0.86, 0.97, texture(uFacadeData, vec3((uv + vec2(off.x, 0.0)) * 0.5, L)).g), gy = smoothstep(0.86, 0.97, texture(uFacadeData, vec3((uv + vec2(0.0, off.y)) * 0.5, L)).g);
              if (min(gx, gy) < 0.5) { gRev = gGlass; vec3 rc = trim * (gy < 0.5 ? (rd.y > 0.0 ? 0.4 : 0.95) : 0.6); base = mix(base, rc, gGlass); gRoom = vec3(0.0); gSpec = 0.0; gGlass = 0.0; } }
          }
          diffuseColor.rgb = base; }`)
      .replace('#include <color_fragment>', '')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(mix(gFD.r, 0.05, gGlass), 0.9, gRev);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = gFD.g * (1.0 - gGlass) * step(gFD.g, 0.9);')
      .replace('#include <normal_fragment_maps>', `
        { vec3 Nw2 = normalize(vWN); vec3 Tv = normalize((viewMatrix * vec4(Nw2.z, 0.0, -Nw2.x, 0.0)).xyz), Bv = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
          vec2 dn = texture(uDetailN, vec2(vUv.x * 3.2, vWPos.y) * vec2(0.31, 0.62) + vFa.w * 9.0).xy * 2.0 - 1.0;
          vec2 nxy = (gFN * 1.6 + dn * 0.55 * gPlaster) * (1.0 - gGlass);
          normal = normalize(normal + (Tv * nxy.x + Bv * nxy.y) * faceDirection); }`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        material.specularColor = mix(material.specularColor, vec3(gSpec), gGlass); material.specularColorBlended = mix(material.specularColorBlended, vec3(gSpec), gGlass);`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += gRoom * gGlass + diffuseColor.rgb * (1.0 - metalnessFactor) * (1.0 - gGlass) * vec3(0.190, 0.170, 0.135) * (0.5 + 0.5 * exp(-max(vWPos.y, 0.0) * 0.07)); // the second term stands in for light bounced off the street');
  };
  m.customProgramCacheKey = () => 'facade4';
  return m;
}
