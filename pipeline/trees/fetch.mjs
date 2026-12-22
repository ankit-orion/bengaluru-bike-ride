// Downloads the Poly Haven glTF package (gltf + bin + textures) of each asset into <out>/<asset>/.
// Poly Haven assets are CC0. Nothing from the download is executed; convert.mjs only parses it.
//   node pipeline/trees/fetch.mjs <outDir> [res=2k] [asset ...]
import fs from 'node:fs'; import path from 'node:path';
import { ASSETS } from './config.mjs';
const [out, res = '2k', ...only] = process.argv.slice(2);
if (!out) { console.error('usage: node pipeline/trees/fetch.mjs <outDir> [1k|2k] [asset ...]'); process.exit(1); }
const UA = { 'User-Agent': 'asset-fetch/1.0' };
const get = async (url) => { const r = await fetch(url, { headers: UA }); if (!r.ok) throw new Error(r.status + ' ' + url); return r; };
for (const id of only.length ? only : ASSETS) {
  const dir = path.join(out, id); fs.mkdirSync(path.join(dir, 'textures'), { recursive: true });
  const files = await (await get('https://api.polyhaven.com/files/' + id)).json();
  const g = files.gltf?.[res]?.gltf; if (!g) { console.error(id, 'has no gltf at', res); continue; }
  const list = [[id + '.gltf', g.url, g.size], ...Object.entries(g.include || {}).map(([rel, v]) => [rel, v.url, v.size])];
  // the glTF package leaves out the opacity maps of leaves and blades; they are separate downloads
  for (const [key, v] of Object.entries(files)) { const j = /alpha/i.test(key) && v?.[res]?.jpg; if (j) list.push(['textures/' + id + '_' + key.toLowerCase() + '_' + res + '.jpg', j.url, j.size]); }
  for (const [rel, url, size] of list) {
    if (rel.includes('..') || path.isAbsolute(rel)) throw new Error('odd path in listing: ' + rel);
    const dst = path.join(dir, rel); if (fs.existsSync(dst) && fs.statSync(dst).size === size) { console.log('have', id, rel); continue; }
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    const buf = Buffer.from(await (await get(url)).arrayBuffer()); fs.writeFileSync(dst, buf); console.log('got ', id, rel, (buf.length / 1e6).toFixed(1) + ' MB');
  }
}
