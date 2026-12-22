// Works out one website per brand, for the places that carry a brand but no website of their own (a Domino's with no link still
// gets dominos.co.in). The site is the one most of that brand's own places give in the map data; a site seen only once counts
// only if the brand's name is in its address. A short hand list (pipeline/brand_sites_hand.json) fills the big names the data
// does not cover. Writes data/brand_sites.json.   node pipeline/brands.mjs   (RAW=raw_25km by default)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAW = path.join(ROOT, 'data', process.env.RAW || 'raw_25km');
const host = (w) => { try { const u = new URL(/^https?:\/\//i.test(w) ? w : 'https://' + w); return u.hostname.includes('.') ? u.hostname.toLowerCase().replace(/^www\./, '') : null; } catch (e) { return null; } };
const plain = (s) => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');

const B = new Map(), seen = new Set();
for (const f of fs.readdirSync(RAW)) { if (!/^(nodes|buildings|areas)_\d+_\d+\.json$/.test(f)) continue;
  for (const e of JSON.parse(fs.readFileSync(path.join(RAW, f), 'utf8')).elements) { const t = e.tags || {}; if (!t.brand) continue; const id = e.type[0] + e.id; if (seen.has(id)) continue; seen.add(id);
    let b = B.get(t.brand); if (!b) B.set(t.brand, (b = { n: 0, hosts: new Map() })); b.n++;
    const h = host(t['brand:website'] || t.website || t['contact:website'] || ''); if (h) b.hosts.set(h, (b.hosts.get(h) || 0) + 1); } }

const out = {}, how = { agreed: 0, named: 0, hand: 0 };
for (const [brand, b] of [...B].sort((a, c) => c[1].n - a[1].n)) { if (b.n < 2 || !b.hosts.size) continue;
  const top = [...b.hosts].sort((a, c) => c[1] - a[1] || (c[0].endsWith('.in') ? 1 : 0) - (a[0].endsWith('.in') ? 1 : 0)), total = top.reduce((s, x) => s + x[1], 0), key = plain(brand).slice(0, 5);
  // a branch page (stores.example.com/...) is cut back to the site itself
  const named = top.find((x) => key.length >= 3 && plain(x[0]).includes(key));
  if (top[0][1] >= 2 && top[0][1] * 2 >= total && (named ? named[0] === top[0][0] || top[0][1] >= 3 : top[0][1] >= 3)) { out[brand] = 'https://' + top[0][0] + '/'; how.agreed++; }
  else if (named) { out[brand] = 'https://' + named[0] + '/'; how.named++; } }
const handFile = path.join(ROOT, 'pipeline/brand_sites_hand.json');
if (fs.existsSync(handFile)) for (const [brand, url] of Object.entries(JSON.parse(fs.readFileSync(handFile, 'utf8')).sites || {})) { if (B.has(brand) && /^https:\/\/[a-z0-9.-]+\/?/.test(url)) { out[brand] = url; how.hand++; } }
fs.writeFileSync(path.join(ROOT, 'data/brand_sites.json'), JSON.stringify({ about: 'One website per brand, worked out by pipeline/brands.mjs from the OpenStreetMap data (and a short hand list). Used for places that have a brand but no website of their own.', sites: out }, null, 1) + '\n');
let covered = 0; for (const [brand, b] of B) if (out[brand]) covered += b.n;
console.log(B.size, 'brands,', Object.keys(out).length, 'with a site', JSON.stringify(how), '| places covered', covered, 'of', [...B.values()].reduce((s, b) => s + b.n, 0));
console.log(Object.entries(out).slice(0, 60).map(([k, v]) => k + ' -> ' + v.replace('https://', '').replace(/\/$/, '')).join(' | '));
