// Makes the search list for the big map: every named place and every named street of the whole city, in one small file
// (public/data/search.json), read from the tiles and the overview that pipeline/build.mjs wrote. The game fetches it only when the
// map is opened.   node pipeline/placeindex.mjs      DIR=folder reads and writes somewhere other than public/data
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { decodeTile, decodeOverview } from '../src/tilecodec.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = process.env.DIR ? path.resolve(process.env.DIR) : path.join(ROOT, 'public/data');
const gun = (f) => { const b = fs.readFileSync(f); return b[0] === 0x1f && b[1] === 0x8b ? zlib.gunzipSync(b) : b; };
const index = JSON.parse(fs.readFileSync(path.join(DIR, 'index.json'), 'utf8'));

// ---- places: name, position (whole metres), what it is (the map tag, as a number into `tags`), 1 if it has a website ----
const tags = [], tagNo = new Map(), P = [], seen = new Set();
const tagOf = (t) => { let i = tagNo.get(t); if (i === undefined) { i = tags.length; tags.push(t); tagNo.set(t, i); } return i; };
let malls = 0, web = 0;
for (const key of Object.keys(index.tiles)) { const [tx, tz] = key.split(','), t = decodeTile(gun(path.join(DIR, 'tiles', tx + '_' + tz + '.tile')));
  for (const p of t.places) { if (p.length <= 3 || !p[3]) continue; const info = p[6] || {}, id = info.id || p[3] + '|' + Math.round(p[0] / 20) + '|' + Math.round(p[1] / 20); if (seen.has(id)) continue; seen.add(id);
    const tag = info.tag || (p[2] ? 'trade=' + p[2] : ''); if (tag === 'shop=mall') malls++; if (info.web) web++;
    P.push([p[3], Math.round(p[0]), Math.round(p[1]), tagOf(tag), info.web ? 1 : 0]); } }
P.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

// ---- streets: one entry per name and neighbourhood (a long road is found in each part of the city it runs through) ----
const ov = decodeOverview(gun(path.join(DIR, 'overview.tile'))), S = new Map(), CELL = 1500;
for (const r of ov.roads) { if (!r.name) continue; const p = r.p, m = (p.length >> 2) << 1, x = p[m], z = p[m + 1], k = r.name + '|' + Math.floor(x / CELL) + '|' + Math.floor(z / CELL); let len = 0; for (let i = 2; i < p.length; i += 2) len += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
  const s = S.get(k); if (!s || len > s[3]) S.set(k, [r.name, Math.round(x), Math.round(z), Math.round(len)]); }
const streets = [...S.values()].map((s) => [s[0], s[1], s[2]]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

const out = { about: 'Every named place and street, for the search on the big map. places: [name, x, z, tag number, 1 if it has a website]; streets: [name, x, z].', tags, places: P, streets };
const text = JSON.stringify(out); fs.writeFileSync(path.join(DIR, 'search.json'), text);
console.log('search.json', (text.length / 1048576).toFixed(2), 'MB (gzipped', (zlib.gzipSync(text).length / 1024).toFixed(0), 'KB) |', P.length, 'places,', malls, 'malls,', web, 'with a website,', streets.length, 'street entries,', new Set(streets.map((s) => s[0])).size, 'street names');
