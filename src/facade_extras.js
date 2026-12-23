import { THREE, rng, KEEP } from './core.js';

// ---------------------------------------------------------------------------------------------
// Rooms seen through glass. Every room is three square pictures in one stack:
//   layer kind*3      the back wall (floor at the bottom)
//   layer kind*3 + 1  the left wall in the left half, the right wall in the right half (glass end on the left of each)
//   layer kind*3 + 2  the ceiling in the top half (back of the room at the top), the floor in the bottom half (glass at the bottom)
//   layers NROOM*3 .. +3   curtains and blinds, with see-through gaps (colour already multiplied by its cover)
// The wall shader works out where the line of sight meets the room and reads these. Each room is three pictures:
// the back wall, the two side walls side by side, and the ceiling over the floor. Twelve rooms are photographs
// (CC0 panoramas from Poly Haven, unfolded onto a box; see public/rooms/CREDITS.md). The bookshop is drawn here,
// and so are the curtains and blinds that hang just inside upstairs windows.
export const ROOMS = { CLOTHES: 0, EATERY: 1, ELECTRONICS: 2, CAFE: 3, HALL: 4, WORKSHOP: 5, BOOKS: 6, STORE: 7, SHOWROOM: 8, HOME: 9, OFFICE: 11, PARKING: 12 };
export const NROOM = 13;
const PHOTO = ['witsand_woolshop', 'warm_restaurant', 'phone_shop', 'comfy_cafe', 'cinema_lobby', 'garage', null, 'gear_store', 'decor_shop', 'anniversary_lounge', 'lythwood_room', 'small_empty_room_1', 'parking_garage'];
// which room goes with which trade on the name board
const Rm = ROOMS;
export const TRADE_ROOM = { restaurant: Rm.EATERY, fastfood: Rm.EATERY, pub: Rm.EATERY, cafe: Rm.CAFE, bakery: Rm.CAFE, bank: Rm.HALL, travel: Rm.HALL, hotel: Rm.HALL, clinic: Rm.HALL, office: Rm.HALL,
  pharmacy: Rm.ELECTRONICS, electronics: Rm.ELECTRONICS, optician: Rm.ELECTRONICS, books: Rm.BOOKS, clothes: Rm.CLOTHES, sports: Rm.CLOTHES, shoes: Rm.SHOWROOM, jewellery: Rm.SHOWROOM, salon: Rm.SHOWROOM, gifts: Rm.SHOWROOM, home: Rm.SHOWROOM,
  grocery: Rm.STORE, shop: Rm.STORE, hardware: Rm.WORKSHOP };

export function makeRooms(RS = 512, aniso = 4) {
  const NL = NROOM * 3 + 4, W = 4.6, H = 2.8, DP = 4.6; const data = new Uint8Array(RS * RS * 4 * NL);
  for (let i = 0, e = NROOM * 3 * RS * RS * 4; i < e; i += 4) { data[i] = 34; data[i + 1] = 33; data[i + 2] = 32; data[i + 3] = 255; } // a dim grey box until a room's photograph arrives
  const cv = document.createElement('canvas'); cv.width = cv.height = RS; const g = cv.getContext('2d', { willReadFrequently: true }); let r = rng(5);
  const put = (layer, pre) => { const img = g.getImageData(0, 0, RS, RS).data, off = layer * RS * RS * 4; for (let y = 0; y < RS; y++) data.set(img.subarray((RS - 1 - y) * RS * 4, (RS - y) * RS * 4), off + y * RS * 4); if (pre) for (let i = off, e = off + RS * RS * 4; i < e; i += 4) { const a = data[i + 3] / 255; data[i] *= a; data[i + 1] *= a; data[i + 2] *= a; } };
  const begin = (px, py, pw, ph, wm, hm) => { g.save(); g.setTransform(pw / wm, 0, 0, ph / hm, px, py); g.beginPath(); g.rect(0, 0, wm, hm); g.clip(); };
  const end = () => g.restore();
  const R = (x, y, w, h, colr) => { g.fillStyle = colr; g.fillRect(x, y, w, h); };
  const pick = (a) => a[Math.floor(r() * a.length)];
  const vgrad = (x, y, w, h, c0, c1) => { const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, c0); gr.addColorStop(1, c1); g.fillStyle = gr; g.fillRect(x, y, w, h); };
  const hgrad = (x, y, w, h, c0, c1) => { const gr = g.createLinearGradient(x, 0, x + w, 0); gr.addColorStop(0, c0); gr.addColorStop(1, c1); g.fillStyle = gr; g.fillRect(x, y, w, h); };
  const BRIGHT = ['#d43d2f', '#e8a51c', '#1f8a5b', '#2563b0', '#e36a1e', '#b0257a', '#f1d43a', '#16a3a8', '#7b3fa0', '#e9e4d8', '#3c3c3c', '#c9302c'];
  const SOFT = ['#d9c7a8', '#b9c7d6', '#e7ded0', '#c9b0a0', '#a8b9a4', '#e2cfc0', '#9fb0c4', '#d6d2c8', '#c4a57a', '#8d9aa8'];
  const clear = () => { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, RS, RS); };
  // shelves full of books
  const shelf = (x, y, w, h, rows, pal, back) => { R(x, y, w, h, back); const rh = h / rows;
    for (let i = 0; i < rows; i++) { const y1 = y + (i + 1) * rh - 0.03; vgrad(x, y + i * rh, w, rh * 0.5, 'rgba(0,0,0,0.35)', 'rgba(0,0,0,0)'); let px = x + 0.03;
      while (px < x + w - 0.06) { const iw = 0.025 + r() * 0.035, ih = rh * (0.6 + r() * 0.3), lean = r() < 0.06; R(px, y1 - ih, iw - 0.004, ih, pick(pal)); if (r() < 0.3) R(px, y1 - ih * 0.8, iw - 0.004, ih * 0.08, 'rgba(255,240,200,0.7)'); R(px + iw - 0.008, y1 - ih, 0.004, ih, 'rgba(0,0,0,0.25)'); px += iw + (lean ? 0.05 : 0); }
      R(x, y1, w, 0.03, '#d8d2c6'); } };
  const tube = (x, y, w) => { const gr = g.createRadialGradient(x + w / 2, y, 0, x + w / 2, y, w * 0.9); gr.addColorStop(0, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(x - w, y - w, w * 3, w * 2); R(x, y - 0.02, w, 0.04, '#ffffff'); };
  const spot = (x, y, rad, a = 0.5, colr = '255,244,214') => { const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, `rgba(${colr},${a})`); gr.addColorStop(1, `rgba(${colr},0)`); g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2); };
  const wallLight = (w) => { vgrad(0, 0, w, H, 'rgba(255,250,235,0.16)', 'rgba(0,0,0,0.22)'); hgrad(0, 0, w * 0.12, H, 'rgba(0,0,0,0.22)', 'rgba(0,0,0,0)'); hgrad(w * 0.88, 0, w * 0.12, H, 'rgba(0,0,0,0)', 'rgba(0,0,0,0.22)'); R(0, H - 0.1, w, 0.1, 'rgba(0,0,0,0.25)'); };
  { // the bookshop
    r = rng(900 + 7 * 31); const pal = BRIGHT.concat(SOFT), k = ROOMS.BOOKS * 3;
    const dim = () => { g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = 'rgba(26,18,12,0.42)'; g.fillRect(0, 0, RS, RS); }; // as dark as the photographed rooms, which average about a fifth of full white
    clear(); begin(0, 0, RS, RS, W, H); R(0, 0, W, H, '#7a5c40'); shelf(0.05, 0.15, W - 0.1, 2.3, 7, pal, '#4a3626'); R(0.05, 2.47, W - 0.1, 0.33, '#5a4230'); tube(1.3, 0.1, 2.0); wallLight(W); end(); dim(); put(k, false);
    clear(); for (const ox of [0, RS / 2]) { begin(ox, 0, RS / 2, RS, DP, H); R(0, 0, DP, H, '#7a5c40'); shelf(0.2, 0.15, DP - 0.4, 2.3, 7, pal, '#4a3626'); R(0.2, 2.47, DP - 0.4, 0.33, '#5a4230'); vgrad(0, 0, DP, H, 'rgba(255,250,235,0.12)', 'rgba(0,0,0,0.22)'); hgrad(DP * 0.8, 0, DP * 0.2, H, 'rgba(0,0,0,0)', 'rgba(0,0,0,0.3)'); R(0, H - 0.08, DP, 0.08, 'rgba(0,0,0,0.25)'); end(); } dim(); put(k + 1, false);
    clear(); begin(0, 0, RS, RS / 2, W, DP); R(0, 0, W, DP, '#ece6da'); g.fillStyle = 'rgba(0,0,0,0.07)'; for (let x = 0; x <= W; x += 0.6) g.fillRect(x - 0.008, 0, 0.016, DP); for (let y = 0; y <= DP; y += 0.6) g.fillRect(0, y - 0.008, W, 0.016); for (const ly of [1.2, 3.2]) { spot(W / 2, ly, 1.4, 0.45); R(W / 2 - 0.7, ly - 0.04, 1.4, 0.08, '#ffffff'); } vgrad(0, 0, W, DP, 'rgba(0,0,0,0.28)', 'rgba(0,0,0,0)'); end();
    begin(0, RS / 2, RS, RS / 2, W, DP); R(0, 0, W, DP, '#a48a6c'); g.fillStyle = 'rgba(60,40,20,0.35)'; for (let x = 0; x <= W; x += 0.22) g.fillRect(x - 0.01, 0, 0.02, DP); for (let i = 0; i < 60; i++) R(Math.floor(r() * 20) * 0.22, r() * DP, 0.22, 0.6 + r(), r() < 0.5 ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.05)'); vgrad(0, 0, W, DP, 'rgba(0,0,0,0.3)', 'rgba(255,255,255,0.12)');
    for (const [tx, tz] of [[0.9, 1.4], [2.7, 2.6]]) { R(tx - 0.05, tz - 0.05, 1.3, 0.8, 'rgba(0,0,0,0.3)'); R(tx, tz, 1.2, 0.7, '#8a6a48'); for (let i = 0; i < 14; i++) R(tx + 0.05 + r() * 0.95, tz + 0.05 + r() * 0.45, 0.16, 0.22, pick(pal)); } end(); dim(); put(k + 2, false);
  }
  // what hangs just inside an upstairs window: curtains part drawn (two homes), blinds part lowered and part closed (two offices)
  const WP = 3.2, prop = (j, fn) => { r = rng(40 + j * 7); clear(); begin(0, 0, RS, RS, WP, H); fn(); end(); put(NROOM * 3 + j, true); };
  prop(0, () => { const cc = pick(['#b9523e', '#c9a25a', '#5d7f8a']); for (const [x, w] of [[0, 0.75], [2.5, 0.7]]) { R(x, 0.1, w, H - 0.1, cc); for (let fx = x; fx < x + w; fx += 0.13) hgrad(fx, 0.1, 0.13, H - 0.1, 'rgba(255,255,255,0.16)', 'rgba(0,0,0,0.25)'); } R(0, 0.04, WP, 0.08, '#5a4634'); });
  prop(1, () => { const cc = pick(['#e9e2d0', '#8aa0b8', '#c98a6a']); R(0, 0.1, 1.5, H - 0.1, cc); for (let fx = 0; fx < 1.5; fx += 0.15) hgrad(fx, 0.1, 0.15, H - 0.1, 'rgba(255,255,255,0.18)', 'rgba(0,0,0,0.22)'); R(0, 0.04, WP, 0.08, '#d9d9d6'); });
  prop(2, () => { g.fillStyle = 'rgba(226,226,220,0.95)'; for (let y = 0.02; y < H * 0.34; y += 0.055) g.fillRect(0, y, WP, 0.04); R(0, 0, WP, 0.05, '#c9c9c4'); });
  prop(3, () => { g.fillStyle = 'rgba(206,212,214,0.96)'; for (let x = 0.0; x < WP * 0.55; x += 0.115) g.fillRect(x, 0.05, 0.085, H - 0.1); R(0, 0, WP, 0.07, '#b9bcc0'); });

  const t = new THREE.DataArrayTexture(data, RS, RS, NL); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true;
  // The photographs come in after the first frames. Each file is three squares side by side, one per layer.
  let sent = false, waiting = 0; const got = []; t.onUpdate = () => { sent = true; };
  const done = () => { if (--waiting > 0) return; if (sent) for (const l of got) t.addLayerUpdate(l); t.needsUpdate = true; };
  const sc = document.createElement('canvas'); sc.width = RS * 3; sc.height = RS; const sg = sc.getContext('2d', { willReadFrequently: true });
  PHOTO.forEach((name, k) => { if (!name) return; waiting++; const im = new Image();
    im.onload = () => { sg.drawImage(im, 0, 0, RS * 3, RS); for (let j = 0; j < 3; j++) { const img = sg.getImageData(j * RS, 0, RS, RS).data, off = (k * 3 + j) * RS * RS * 4; for (let y = 0; y < RS; y++) data.set(img.subarray((RS - 1 - y) * RS * 4, (RS - y) * RS * 4), off + y * RS * 4); got.push(k * 3 + j); } done(); };
    im.onerror = () => { console.warn('room photograph missing: ' + name); done(); }; im.src = '/rooms/' + name + '.jpg'; });
  return t;
}

// The wall shader works out where the line of sight meets the room and reads these. All drawn here, no brands.
// ---------------------------------------------------------------------------------------------
// Solid things fixed to street walls: sunshades, balconies, air conditioners, awnings, pillars, pipes.
// Each is one stretched box (or one pipe) drawn many times over, grouped in squares of ground so
// that far-away squares switch themselves off.
export const TILE = { PLAIN: 0, AC: 1, STRIPE: 2, RAIL: 3, RIBS: 4, STAIN: 5, STONE: 6, GRILL: 7 };
const NT = 8;
function makePartTextures() {
  const S = 128, cv = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d', { willReadFrequently: true }); const data = new Uint8Array(S * S * 4 * NT); const r = rng(41);
  const put = (l) => { const img = g.getImageData(0, 0, S, S).data, off = l * S * S * 4; for (let y = 0; y < S; y++) data.set(img.subarray((S - 1 - y) * S * 4, (S - y) * S * 4), off + y * S * 4); };
  const clear = (colr) => { g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.clearRect(0, 0, S, S); if (colr) { g.fillStyle = colr; g.fillRect(0, 0, S, S); } };
  // 0 plain paint, a little uneven
  clear('#f2f2f0'); for (let i = 0; i < 60; i++) { const x = r() * S, y = r() * S, rad = 10 + r() * 30, gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, r() < 0.5 ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.07)'); gr.addColorStop(1, 'rgba(128,128,128,0)'); g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2); } put(0);
  // 1 the front of an air conditioner's outdoor unit
  clear('#eeeeea'); g.fillStyle = '#d8d8d2'; g.fillRect(0, 0, S, 6); g.fillRect(0, S - 8, S, 8); g.fillStyle = '#c4c6c4'; g.beginPath(); g.arc(S * 0.38, S * 0.5, S * 0.36, 0, 7); g.fill(); g.fillStyle = '#3a3d40'; g.beginPath(); g.arc(S * 0.38, S * 0.5, S * 0.32, 0, 7); g.fill(); g.strokeStyle = '#9a9d9f'; g.lineWidth = 1.6; for (let k = 3; k < 40; k += 5) { g.beginPath(); g.arc(S * 0.38, S * 0.5, k, 0, 7); g.stroke(); } for (let a = 0; a < 6; a++) { g.beginPath(); g.moveTo(S * 0.38, S * 0.5); g.lineTo(S * 0.38 + Math.cos(a * 1.047) * S * 0.33, S * 0.5 + Math.sin(a * 1.047) * S * 0.33); g.stroke(); } g.fillStyle = '#b9bcba'; g.beginPath(); g.arc(S * 0.38, S * 0.5, 6, 0, 7); g.fill(); g.fillStyle = '#c9cac6'; for (let y = 22; y < S - 20; y += 7) g.fillRect(S * 0.8, y, S * 0.16, 3); g.fillStyle = 'rgba(90,70,40,0.18)'; g.fillRect(0, S - 26, S, 26); put(1);
  // 2 awning cloth: stripes of the colour and of near-white (alpha says how much of the colour)
  clear(); for (let i = 0; i < 4; i++) { g.fillStyle = i % 2 ? 'rgba(244,240,230,0.12)' : 'rgba(255,255,255,1)'; g.fillRect(i * S / 4, 0, S / 4, S); } g.fillStyle = 'rgba(120,110,90,0.12)'; g.fillRect(0, 0, S, S * 0.2); put(2);
  // 3 a balcony railing: top rail, bottom rail, upright bars; the gaps are cut out
  clear(); g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, 10); g.fillRect(0, S - 14, S, 8); for (let i = 0; i < 4; i++) g.fillRect(i * S / 4 + S / 8 - 5, 0, 10, S - 6); put(3);
  // 4 ribbed sheet: a shutter box, a roller shutter
  clear('#e9e9e6'); for (let y = 0; y < S; y += 16) { const gr = g.createLinearGradient(0, y, 0, y + 16); gr.addColorStop(0, 'rgba(255,255,255,0.35)'); gr.addColorStop(0.5, 'rgba(0,0,0,0.0)'); gr.addColorStop(1, 'rgba(0,0,0,0.4)'); g.fillStyle = gr; g.fillRect(0, y, S, 16); } put(4);
  // 5 concrete edge with rain streaks running down
  clear('#efefec'); for (let i = 0; i < 46; i++) { const x = r() * S, w = 2 + r() * 7, gr = g.createLinearGradient(0, 0, 0, S); gr.addColorStop(0, `rgba(50,44,36,${0.1 + r() * 0.3})`); gr.addColorStop(1, 'rgba(50,44,36,0)'); g.fillStyle = gr; g.fillRect(x, 0, w, S * (0.4 + r() * 0.6)); } g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(0, S - 6, S, 6); put(5);
  // 6 speckled stone for steps
  clear('#e2e0dc'); for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '40,40,40' : '255,255,255'},${0.08 + r() * 0.2})`; g.fillRect(r() * S, r() * S, 1 + r() * 3, 1 + r() * 3); } put(6);
  // 7 a welded grille (for balconies closed in with a cage)
  clear(); g.fillStyle = '#ffffff'; for (let i = 0; i < 4; i++) { g.fillRect(i * S / 4 + S / 8 - 2, 0, 4, S); g.fillRect(0, i * S / 4 + S / 8 - 2, S, 4); } g.fillRect(0, 0, S, 6); g.fillRect(0, S - 6, S, 6); put(7);
  const t = new THREE.DataArrayTexture(data, S, S, NT); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
}

function makePartMaterial(tex) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0.0 });
  m.defines = { USE_UV: '' };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uParts = { value: tex };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float ptile; varying vec4 vPart;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        { float face = step(0.5, abs(normal.z)); vec2 sc = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz)); float T = floor(ptile + 0.5) * face; vec2 q = uv;
          if (T == 2.0) q.x *= sc.x / 0.9; else if (T == 3.0) q.x *= sc.x / 0.56; else if (T == 4.0) q.y *= sc.y / 0.36; else if (T == 5.0) q.x *= sc.x / 1.6; else if (T == 7.0) q *= sc / 0.5; else if (T == 0.0 || T == 6.0) q *= max(sc, vec2(0.3)) / 1.2;
          vPart = vec4(q, T, normal.y); }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nprecision highp sampler2DArray; uniform sampler2DArray uParts; varying vec4 vPart;')
      .replace('#include <map_fragment>', `{ float T = floor(vPart.z + 0.5); vec4 pc = texture(uParts, vec3(vPart.xy, T)); bool cut = (T == 3.0 || T == 7.0); if (cut && pc.a < 0.3) discard;
          diffuseColor.rgb = pc.rgb * mix(vec3(0.93, 0.92, 0.88), vColor.rgb, cut ? 1.0 : pc.a) * (vPart.w < -0.5 ? 0.72 : 1.0); }`)
      .replace('#include <color_fragment>', '')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(0.190, 0.170, 0.135) * (vPart.w < -0.5 ? 1.9 : 1.0); // light bounced off the street, most of it onto undersides');
  };
  m.customProgramCacheKey = () => 'facadeparts';
  return m;
}

const SUB = 128; let SHARED = null;
export class Parts {
  constructor() { this.cells = new Map(); this.count = 0; }
  _cell(x, z) { const k = Math.floor(x / SUB) + ',' + Math.floor(z / SUB); let c = this.cells.get(k); if (!c) this.cells.set(k, (c = { k, solid: [], light: [], pipe: [] })); return c; }
  // A box. (x, y, z) is its centre; nx, nz the way the wall faces. w runs along the wall, h up, d out from the wall.
  // tilt (radians) leans it about the wall's own line: 0 upright, PI/2 lying flat. shadow: does it throw one.
  box(x, y, z, w, h, d, nx, nz, tile, colr, tilt = 0, shadow = true) { (shadow ? this._cell(x, z).solid : this._cell(x, z).light).push(x, y, z, w, h, d, nx, nz, tile, colr[0], colr[1], colr[2], tilt); this.count++; }
  // an upright pipe from y0 to y1
  pipe(x, z, y0, y1, rad, colr) { this._cell(x, z).pipe.push(x, y0, z, y1, rad, colr[0], colr[1], colr[2]); this.count++; }
  build(range = 210) { let r; const g = this.buildSteps(range); while (!(r = g.next()).done); return r.value; }
  *buildSteps(range = 210) {
    if (!SHARED) { const tex = makePartTextures(); SHARED = { mat: makePartMaterial(tex), pmat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.05 }), boxGeo: new THREE.BoxGeometry(1, 1, 1), pipeGeo: new THREE.CylinderGeometry(1, 1, 1, 7, 1, true) }; KEEP.add(SHARED.pipeGeo); } /* one set of materials and shapes for every tile */
    const { mat, pmat, boxGeo, pipeGeo } = SHARED; const out = []; const M = new THREE.Matrix4(), e = M.elements, colr = new THREE.Color(); let tris = 0;
    for (const c of this.cells.values()) { yield 'f1';
      const [gx, gz] = c.k.split(',').map(Number); const ox = (gx + 0.5) * SUB, oz = (gz + 0.5) * SUB; const lod = new THREE.LOD(); lod.position.set(ox, 0, oz); const grp = new THREE.Group(); /* each fitting is stored from (ox, oz), the middle of its square */
      for (const [list, shadow] of [[c.solid, true], [c.light, false]]) { const n = list.length / 13; if (!n) continue; const mesh = new THREE.InstancedMesh(boxGeo, mat, n); const tl = new Float32Array(n);
        for (let i = 0; i < n; i++) { const o = i * 13, x = list[o], y = list[o + 1], z = list[o + 2], w = list[o + 3], h = list[o + 4], d = list[o + 5], nx = list[o + 6], nz = list[o + 7], tilt = list[o + 12], ct = Math.cos(tilt), st = Math.sin(tilt);
          // columns: along the wall, up (leaned), out (leaned)
          e[0] = nz * w; e[1] = 0; e[2] = -nx * w; e[3] = 0; e[4] = nx * st * h; e[5] = ct * h; e[6] = nz * st * h; e[7] = 0; e[8] = nx * ct * d; e[9] = -st * d; e[10] = nz * ct * d; e[11] = 0; e[12] = x - ox; e[13] = y; e[14] = z - oz; e[15] = 1;
          mesh.setMatrixAt(i, M); mesh.setColorAt(i, colr.setRGB(list[o + 9], list[o + 10], list[o + 11])); tl[i] = list[o + 8]; }
        mesh.geometry = boxGeo.clone(); mesh.geometry.setAttribute('ptile', new THREE.InstancedBufferAttribute(tl, 1)); mesh.castShadow = shadow; mesh.receiveShadow = true; mesh.computeBoundingSphere(); grp.add(mesh); tris += n * 12; }
      { const list = c.pipe, n = list.length / 8; if (n) { const mesh = new THREE.InstancedMesh(pipeGeo, pmat, n);
        for (let i = 0; i < n; i++) { const o = i * 8, rad = list[o + 4], h = list[o + 3] - list[o + 1]; M.makeScale(rad, h, rad); M.setPosition(list[o] - ox, list[o + 1] + h / 2, list[o + 2] - oz); mesh.setMatrixAt(i, M); mesh.setColorAt(i, colr.setRGB(list[o + 5], list[o + 6], list[o + 7])); }
        mesh.receiveShadow = true; mesh.computeBoundingSphere(); grp.add(mesh); tris += n * 14; } }
      lod.addLevel(grp, 0); lod.addLevel(new THREE.Object3D(), range); lod.userData = { x: ox, z: oz, range }; lod.updateMatrixWorld(true); out.push(lod);
    }
    this.cells.clear(); this.tris = tris; return out;
  }
}
