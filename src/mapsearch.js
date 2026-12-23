// Search and place names for the big map. public/data/search.json (made by pipeline/placeindex.mjs) lists every named place and
// street of the whole city; it is fetched the first time the map is opened. This module finds things by name, hands the map the
// places inside the part of the city it is showing, and puts the search box on the map.
// All names come from the map data and are only ever set as text.
import { kindLabel } from './placecard.js';

const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’'`.]/g, '').replace(/[^a-z0-9\u0c80-\u0cff]+/g, ' ').trim();
// which kinds of place are worth a name on the map from far out (the rest only close in)
const BIG = new Set(['shop=mall', 'amenity=hospital', 'amenity=university', 'amenity=college', 'tourism=museum', 'tourism=attraction', 'leisure=stadium', 'amenity=bus_station', 'amenity=cinema', 'shop=department_store', 'shop=supermarket', 'tourism=hotel', 'amenity=marketplace']);

const CSS = `#bigmap .find{position:absolute;left:50%;top:14px;transform:translateX(-50%);width:min(440px,calc(100vw - 190px));z-index:3}
#bigmap .find input{width:100%;box-sizing:border-box;font-weight:500;font-size:15px;line-height:1.2;font-family:inherit;color:#fff;background:#0b0d10f2;border:1px solid #ffffff55;border-radius:9px;padding:11px 13px;outline:none;user-select:text;-webkit-user-select:text}
#bigmap .find input:focus{border-color:#fff}#bigmap .find input::placeholder{color:#ffffff80}
#bigmap .find ul{list-style:none;margin:6px 0 0;padding:4px;background:#0b0d10f7;border:1px solid #ffffff38;border-radius:9px;max-height:min(56vh,420px);overflow:auto}
#bigmap .find li{padding:8px 10px;border-radius:6px;cursor:pointer;display:flex;justify-content:space-between;gap:12px;align-items:baseline}
#bigmap .find li.on,#bigmap .find li:hover{background:#ffffff1f}#bigmap .find li b{font-weight:600;font-size:14px;overflow-wrap:anywhere}
#bigmap .find li span{font-weight:500;font-size:12px;color:#ffffffa0;white-space:nowrap}#bigmap .find li i{font-style:normal;font-weight:500;font-size:12px;color:#ffffffa0;display:block;margin-top:2px}
#bigmap .find .none{padding:9px 10px;font-weight:500;font-size:13px;color:#ffffffa0}
@media (max-width:700px){#bigmap .find{left:12px;right:12px;top:62px;width:auto;transform:none}}`;

/** o: { el (the #bigmap element), city, areaAt(x, z), where() -> [x, z] of the rider, onPick(result), onReady() } */
export function makeMapSearch({ el, city, areaAt, where, onPick, onReady }) {
  let data = null, promise = null, grid = null, big = [];
  const G = 256; // metres: the squares the places are sorted into, for the map and for the pointer
  const load = () => promise || (promise = fetch('/data/search.json' + (city.meta && city.meta.v ? '?v=' + city.meta.v : '')).then((r) => { if (!r.ok) throw new Error('search list: ' + r.status); return r.json(); }).then((j) => {
    const tags = j.tags || [], kinds = tags.map((t) => norm(kindLabel(t) || '')), places = (j.places || []).map((p) => ({ n: p[0], x: p[1], z: p[2], tag: tags[p[3]] || '', web: !!p[4], q: norm(p[0]), k: kinds[p[3]] || '', t: 'place' }));
    grid = new Map(); for (const p of places) { const k = Math.floor(p.x / G) + ',' + Math.floor(p.z / G); let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(p); if (BIG.has(p.tag)) big.push(p); }
    const streets = (j.streets || []).map((s) => ({ n: s[0], x: s[1], z: s[2], q: norm(s[0]), t: 'street' }));
    const parts = (city.suburbs || []).map((s) => ({ n: s.n, x: s.x, z: s.z, q: norm(s.n), t: 'area' })), open = (city.named || []).filter((a) => a.n).map((a) => ({ n: a.n, x: a.x, z: a.z, q: norm(a.n), t: a.t === 'water' ? 'lake' : 'park' }));
    const metro = ((city.metro && city.metro.stations) || []).map((s) => ({ n: s.n + ' metro station', x: s.x, z: s.z, q: norm(s.n + ' metro station'), t: 'metro' }));
    data = { all: [...parts, ...metro, ...open, ...places, ...streets], places: places.length, streets: streets.length }; if (onReady) onReady(); return data; }).catch((e) => { console.warn(e.message || e); promise = null; return null; }));

  // ---- finding by name: every word typed must be in the name, or say what kind of place it is ("mall", "hospital", "pizza hut atm");
  // a kind asked for by its own word comes first, then names that begin with what was typed, then the nearest ----
  function find(text, max = 8) {
    const q = norm(text); if (!data || q.length < 2) return []; const words = q.split(' '), [rx, rz] = where(), out = [];
    for (const it of data.all) { const s = it.q, k = it.k; let ok = true, byKind = 0; for (const w of words) { if (s.includes(w)) continue; if (k && w.length > 2 && (' ' + k + ' ').includes(' ' + w.replace(/s$/, '') + ' ')) { byKind++; continue; } ok = false; break; } if (!ok) continue;
      const at = s.indexOf(words[0]), kindOnly = k && (' ' + k + ' ').includes(' ' + q.replace(/s$/, '') + ' '), rank = s === q ? 0 : kindOnly ? 0.5 : s.startsWith(q) ? 1 : byKind ? 2.5 : at === 0 || s[at - 1] === ' ' ? 2 : 3, d = Math.hypot(it.x - rx, it.z - rz);
      out.push({ it, score: rank * 1e6 + (it.t === 'area' ? -3e5 : it.t === 'metro' ? -1e5 : 0) + d * (it.t === 'street' ? 1.15 : 1) - (it.tag === 'shop=mall' ? 4000 : 0), d }); }
    out.sort((a, b) => a.score - b.score); return out.slice(0, max).map((o) => ({ ...o.it, d: o.d }));
  }
  const kindOf = (it) => (it.t === 'place' ? kindLabel(it.tag) || 'Place' : it.t === 'street' ? 'Street' : it.t === 'area' ? 'Area' : it.t === 'metro' ? 'Metro' : it.t === 'lake' ? 'Lake' : 'Park');
  // the places inside a box of the city (for drawing), and the one nearest a point (for the pointer)
  function inBox(x0, z0, x1, z1, out = []) { out.length = 0; if (!grid) return out; for (let gx = Math.floor(x0 / G); gx <= Math.floor(x1 / G); gx++) for (let gz = Math.floor(z0 / G); gz <= Math.floor(z1 / G); gz++) { const l = grid.get(gx + ',' + gz); if (l) for (const p of l) if (p.x >= x0 && p.x <= x1 && p.z >= z0 && p.z <= z1) out.push(p); } return out; }
  const tmp = [];
  function nearest(x, z, r) { let best = null, bd = r; for (const p of inBox(x - r, z - r, x + r, z + r, tmp)) { const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; best = p; } } return best; }

  // ---- the box on the map ----
  const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
  const box = document.createElement('div'); box.className = 'find'; const input = document.createElement('input'); input.type = 'search'; input.placeholder = 'Search a street, area, shop or mall, or click the map'; input.autocomplete = 'off'; input.spellcheck = false; input.setAttribute('aria-label', 'Search the map');
  const list = document.createElement('ul'); list.hidden = true; box.appendChild(input); box.appendChild(list); el.appendChild(box);
  let results = [], sel = 0;
  function show() {
    list.textContent = ''; const text = input.value.trim(); if (text.length < 2) { list.hidden = true; return; }
    if (!data) { const li = document.createElement('div'); li.className = 'none'; li.textContent = 'Loading the names…'; list.appendChild(li); list.hidden = false; return; }
    results = find(text); sel = 0; if (!results.length) { const li = document.createElement('div'); li.className = 'none'; li.textContent = 'Nothing by that name in the map data.'; list.appendChild(li); list.hidden = false; return; }
    results.forEach((r, i) => { const li = document.createElement('li'); if (i === 0) li.className = 'on'; const a = document.createElement('div'), b = document.createElement('b'), sub = document.createElement('i'), far = document.createElement('span');
      b.textContent = r.n; const area = areaAt ? areaAt(r.x, r.z).replace(' · Bengaluru', '') : ''; sub.textContent = kindOf(r) + (area && area !== 'Bengaluru' && area !== r.n ? ' · ' + area : ''); far.textContent = r.d < 950 ? Math.round(r.d / 10) * 10 + ' m' : (r.d / 1000).toFixed(1) + ' km';
      a.appendChild(b); a.appendChild(sub); li.appendChild(a); li.appendChild(far); li.addEventListener('click', () => pick(i)); list.appendChild(li); }); list.hidden = false;
  }
  function mark() { [...list.children].forEach((li, i) => li.classList.toggle('on', i === sel)); const li = list.children[sel]; if (li && li.scrollIntoView) li.scrollIntoView({ block: 'nearest' }); }
  function pick(i) { const r = results[i]; if (!r) return; list.hidden = true; input.blur(); onPick(r, kindOf(r)); }
  input.addEventListener('input', show); input.addEventListener('focus', () => { load().then(() => { if (document.activeElement === input) show(); }); });
  // nothing typed here may reach the ride (W, A, S, D, T, 1, 2, 3 are its keys)
  for (const ev of ['keydown', 'keyup', 'keypress']) input.addEventListener(ev, (e) => { e.stopPropagation(); if (ev !== 'keydown') return;
    if (e.key === 'ArrowDown') { e.preventDefault(); if (results.length) { sel = (sel + 1) % results.length; mark(); } } else if (e.key === 'ArrowUp') { e.preventDefault(); if (results.length) { sel = (sel + results.length - 1) % results.length; mark(); } }
    else if (e.key === 'Enter') { e.preventDefault(); if (!list.hidden) pick(sel); } else if (e.key === 'Escape') { if (input.value) { input.value = ''; list.hidden = true; } else input.blur(); } });
  for (const ev of ['pointerdown', 'pointerup', 'wheel', 'click']) box.addEventListener(ev, (e) => e.stopPropagation());

  return { load, find, inBox, nearest, kindOf, get ready() { return !!data; }, get big() { return big; }, get counts() { return data ? { places: data.places, streets: data.streets } : null; }, reset() { input.value = ''; list.hidden = true; results = []; }, input };
}
