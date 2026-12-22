// Downloads the OpenStreetMap data for the wide Bengaluru area into data/raw_city/, one file per layer and tile.
// The area is cut into ROWS x COLS boxes so that no single request is large; a file that is already there and
// parses is kept, so the script can be stopped and run again. Run: node pipeline/fetch.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'data/raw_city');
// south, west, north, east: Malleswaram and RT Nagar in the north to JP Nagar and HSR Layout in the south,
// Vijayanagar in the west to Marathahalli in the east
export const AREA = { s: 12.885, w: 77.535, n: 13.025, e: 77.705 };
export const ROWS = 4, COLS = 4;
const HOSTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const LAYERS = {
  highways: (b) => `way[highway](${b});out tags geom;`,
  buildings: (b) => `(way[building](${b});way['building:part'](${b});relation[building](${b}););out tags geom;`,
  areas: (b) => `(way[leisure](${b});relation[leisure](${b});way[landuse](${b});relation[landuse](${b});way[natural](${b});relation[natural](${b});way[amenity=parking](${b});way[waterway](${b});way[barrier](${b});way[man_made](${b}););out tags geom;`,
  nodes: (b) => `(node[natural=tree](${b});node[shop](${b});node[amenity](${b});node[highway](${b});node[tourism](${b});node[historic](${b});node[office](${b});node[barrier](${b});node[man_made](${b});node[leisure](${b});node[public_transport](${b});node[place](${b}););out;`,
};
const RAIL = (b) => `(way[railway](${b});node[railway=station](${b});node[station=subway](${b}););out tags geom;`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const good = (f) => { try { return Array.isArray(JSON.parse(fs.readFileSync(f, 'utf8')).elements); } catch (e) { return false; } };
let turn = 0;
async function get(file, query) {
  if (good(file)) return true;
  for (let attempt = 0; attempt < 10; attempt++) {
    const host = HOSTS[turn % HOSTS.length]; /* stay with the server that answered last; move on only when it fails */
    try {
      const res = await fetch(host, { method: 'POST', headers: { 'User-Agent': 'city-map-build/1.0', 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent('[out:json][timeout:240];' + query), signal: AbortSignal.timeout(300000) });
      const text = await res.text();
      const j = JSON.parse(text); // an error page is not JSON and lands in the catch
      if (!Array.isArray(j.elements) || (j.remark && /error|timed out/i.test(j.remark))) throw new Error(j.remark || 'no elements');
      fs.writeFileSync(file, text);
      console.log(path.basename(file), j.elements.length, 'elements', (text.length / 1048576).toFixed(1) + ' MB', new URL(host).host);
      await sleep(9000); return true;
    } catch (e) { console.log(path.basename(file), 'failed on', new URL(host).host, String(e.message).slice(0, 80)); turn++; await sleep(12000 + attempt * 4000); }
  }
  console.log(path.basename(file), 'GAVE UP'); return false;
}

fs.mkdirSync(OUT, { recursive: true });
let missing = 0;
const box = (r, c) => { const dy = (AREA.n - AREA.s) / ROWS, dx = (AREA.e - AREA.w) / COLS; return [AREA.s + r * dy, AREA.w + c * dx, AREA.s + (r + 1) * dy, AREA.w + (c + 1) * dx].map((v) => v.toFixed(5)).join(','); };
if (!(await get(path.join(OUT, 'rail.json'), RAIL([AREA.s - 0.03, AREA.w - 0.05, AREA.n + 0.03, AREA.e + 0.05].join(','))))) missing++;
for (const layer of Object.keys(LAYERS)) for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (!(await get(path.join(OUT, `${layer}_${r}_${c}.json`), LAYERS[layer](box(r, c))))) missing++;
console.log(missing ? `DONE WITH ${missing} FILES MISSING: run again` : 'ALL DOWNLOADED');
