// Turns the Poly Haven scanned grass (grass_medium_01, CC0) into what src/grass.js loads from public/trees/:
//   grass.jpg / grass_a.png   eight scanned clumps seen from the side, colour and cut-out, 4 x 2 tiles
//   grass.json                tile boxes, the size a tile stands for, and the colour change that takes the blades to the ground's green
//
//   node pipeline/trees/grass.mjs <downloadDir> <outDir> [ground colour picture]
//
// The download is only parsed (glTF json + bin, jpg through ffmpeg). Nothing in it is run.
import fs from 'node:fs'; import path from 'node:path';
import { readGltf } from './gltf.mjs';
import { loadImage, saveImage, Target, drawPrim, downsample, dilate } from './raster.mjs';

const [SRC, OUT, GROUND = 'public/tex/grass004_c.jpg'] = process.argv.slice(2);
if (!SRC || !OUT) { console.error('usage: node pipeline/trees/grass.mjs <downloadDir> <outDir> [ground colour picture]'); process.exit(1); }
const ASSET = 'grass_medium_01', PICK = ['mid_a', 'mid_b', 'mid_c', 'large_b', 'large_a', 'tall_a', 'tall_b', 'small_a'];
const TILE = 256, SS = 3, COLS = 4, ROWS = 2, SPAN = 0.36, BASE = 0.02;   // every tile shows 0.36 m x 0.36 m, the ground line 0.02 m above its lower edge
const GROUND_TINT = [0xb9, 0xc3, 0x9a];                                    // the colour src/materials.js multiplies the ground grass by
const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };

const g = readGltf(path.join(SRC, ASSET, ASSET + '.gltf'));
const W = TILE * COLS, H = TILE * ROWS, rgb = new Uint8Array(W * H * 3), a = new Uint8Array(W * H), tiles = []; const sum = [0, 0, 0]; let sumN = 0; let tex = null, alpha = null;
PICK.forEach((name, ti) => {
  const node = g.nodes.find((n) => n.name.includes('_' + name + '_')); if (!node) throw new Error('no clump named ' + name); const prim = node.prims[0];
  if (!tex) { tex = loadImage(prim.material.color, 2048); alpha = loadImage(path.join(SRC, ASSET, 'textures', ASSET + '_alpha_2k.jpg'), 2048, true); }
  const P = prim.position; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < P.length; i += 3) { x0 = Math.min(x0, P[i]); x1 = Math.max(x1, P[i]); z0 = Math.min(z0, P[i + 2]); z1 = Math.max(z1, P[i + 2]); }
  const T = new Target(TILE * SS, TILE * SS), view = { c: [(x0 + x1) / 2, SPAN / 2 - BASE, (z0 + z1) / 2], ex: [1, 0, 0], ey: [0, 1, 0], ez: [0, 0, 1], hx: SPAN / 2, hy: SPAN / 2 };
  drawPrim(T, view, prim, tex, alpha); const d = downsample(T, SS);
  let bx0 = TILE, bx1 = 0, by0 = TILE; for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) { const k = y * TILE + x; if (d.a[k] > 100) { bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x + 1); by0 = Math.min(by0, y); sum[0] += lin(d.rgb[k * 3]); sum[1] += lin(d.rgb[k * 3 + 1]); sum[2] += lin(d.rgb[k * 3 + 2]); sumN++; } }
  dilate({ w: TILE, h: TILE, rgb: d.rgb, a: d.a, nrm: d.nrm }, 12);
  const ox = (ti % COLS) * TILE, oy = Math.floor(ti / COLS) * TILE; for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) { const k = y * TILE + x, q = (oy + y) * W + ox + x; rgb[q * 3] = d.rgb[k * 3]; rgb[q * 3 + 1] = d.rgb[k * 3 + 1]; rgb[q * 3 + 2] = d.rgb[k * 3 + 2]; a[q] = d.a[k]; }
  bx0 = Math.max(0, bx0 - 3); bx1 = Math.min(TILE, bx1 + 3); by0 = Math.max(0, by0 - 3);
  // box of what is there, as u0 v0 u1 v1 in the sheet (v up), with how wide and tall it is in metres
  tiles.push({ name, u0: (ox + bx0) / W, u1: (ox + bx1) / W, v0: 1 - (oy + TILE) / H, v1: 1 - (oy + by0) / H, w: +((bx1 - bx0) / TILE * SPAN).toFixed(4), h: +((TILE - by0) / TILE * SPAN).toFixed(4) });
  console.log(name, 'triangles', prim.index.length / 3, 'box', bx0, bx1, by0, 'size', tiles[ti].w, 'x', tiles[ti].h);
});
// colour change that takes the scanned blades to the ground picture's own green
const gt = loadImage(GROUND, 256), gs = [0, 0, 0]; for (let k = 0; k < 256 * 256; k++) for (let c = 0; c < 3; c++) gs[c] += lin(gt.data[k * 3 + c]);
const ground = gs.map((v, c) => (v / (256 * 256)) * lin(GROUND_TINT[c])), blade = sum.map((v) => v / Math.max(1, sumN)), match = ground.map((v, c) => +(v / blade[c]).toFixed(4));
fs.mkdirSync(OUT, { recursive: true });
saveImage(path.join(OUT, 'grass.jpg'), W, H, rgb, { quality: 3 }); saveImage(path.join(OUT, 'grass_a.png'), W, H, a, { gray: true });
fs.writeFileSync(path.join(OUT, 'grass.json'), JSON.stringify({ asset: ASSET, color: 'grass.jpg', alpha: 'grass_a.png', base: +(BASE / SPAN).toFixed(4), tiles, ground: ground.map((v) => +v.toFixed(4)), blade: blade.map((v) => +v.toFixed(4)), match }, null, 1));
console.log('ground', ground.map((v) => v.toFixed(3)).join(' '), 'blade', blade.map((v) => v.toFixed(3)).join(' '), 'match', match.join(' '));
