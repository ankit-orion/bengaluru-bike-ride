// The card for the real place the rider is passing: its name, what it is, its address and hours as OpenStreetMap records them,
// and links out: the place's own website (or its brand's) and the same spot in a maps site. A small marker floats over the place
// the card is about. Nothing here is a logo or a copy of a shop's own design: it is text from the map data.
// Everything shown comes from outside (map data), so it is only ever set as text, and a link is kept only if it is http(s).

const KIND = {
  'amenity=restaurant': 'Restaurant', 'amenity=fast_food': 'Fast food', 'amenity=cafe': 'Café', 'amenity=food_court': 'Food court', 'amenity=ice_cream': 'Ice cream', 'amenity=pub': 'Pub', 'amenity=bar': 'Bar',
  'amenity=bank': 'Bank', 'amenity=atm': 'ATM', 'amenity=pharmacy': 'Pharmacy', 'amenity=hospital': 'Hospital', 'amenity=clinic': 'Clinic', 'amenity=dentist': 'Dentist', 'amenity=doctors': 'Doctor',
  'amenity=school': 'School', 'amenity=college': 'College', 'amenity=university': 'University', 'amenity=kindergarten': 'Preschool', 'amenity=library': 'Library', 'amenity=place_of_worship': 'Place of worship',
  'amenity=fuel': 'Petrol pump', 'amenity=cinema': 'Cinema', 'amenity=theatre': 'Theatre', 'amenity=police': 'Police station', 'amenity=post_office': 'Post office', 'amenity=marketplace': 'Market', 'amenity=bus_station': 'Bus station',
  'amenity=community_centre': 'Community hall', 'amenity=courthouse': 'Court', 'amenity=fire_station': 'Fire station', 'amenity=townhall': 'Civic office', 'amenity=car_wash': 'Car wash', 'amenity=charging_station': 'Charging station',
  'shop=mall': 'Shopping mall', 'shop=supermarket': 'Supermarket', 'shop=department_store': 'Department store', 'shop=clothes': 'Clothes shop', 'shop=bakery': 'Bakery', 'shop=convenience': 'Convenience store', 'shop=electronics': 'Electronics shop',
  'shop=jewelry': 'Jewellery shop', 'shop=beauty': 'Beauty salon', 'shop=hairdresser': 'Hair salon', 'shop=furniture': 'Furniture shop', 'shop=car': 'Car showroom', 'shop=motorcycle': 'Two-wheeler showroom', 'shop=mobile_phone': 'Mobile phone shop',
  'shop=shoes': 'Shoe shop', 'shop=books': 'Bookshop', 'shop=optician': 'Optician', 'shop=greengrocer': 'Fruit and vegetable shop', 'shop=confectionery': 'Sweet shop', 'shop=pastry': 'Pastry shop', 'shop=dairy': 'Milk parlour', 'shop=car_repair': 'Car workshop',
  'shop=chemist': 'Chemist', 'shop=stationery': 'Stationery shop', 'shop=hardware': 'Hardware shop', 'shop=sports': 'Sports shop', 'shop=toys': 'Toy shop', 'shop=gift': 'Gift shop', 'shop=laundry': 'Laundry', 'shop=dry_cleaning': 'Dry cleaner', 'shop=tailor': 'Tailor', 'shop=alcohol': 'Wine shop',
  'tourism=hotel': 'Hotel', 'tourism=hostel': 'Hostel', 'tourism=guest_house': 'Guest house', 'tourism=museum': 'Museum', 'tourism=attraction': 'Attraction', 'tourism=gallery': 'Gallery',
  'leisure=park': 'Park', 'leisure=fitness_centre': 'Gym', 'leisure=sports_centre': 'Sports centre', 'leisure=stadium': 'Stadium', 'leisure=playground': 'Playground', 'leisure=swimming_pool': 'Swimming pool', 'leisure=pitch': 'Sports ground', 'leisure=garden': 'Garden',
  'office=company': 'Office', 'office=government': 'Government office', 'office=coworking': 'Co-working space', 'office=it': 'IT office', 'office=educational_institution': 'Institute',
};
const kindOf = (p) => p.kind || p.tag || (p.trade ? 'trade=' + p.trade : '');
const words = (s) => String(s).replace(/[_;]+/g, ' ').replace(/\s+/g, ' ').trim();
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
export function kindLabel(kind) {
  if (!kind) return ''; if (KIND[kind]) return KIND[kind]; const i = kind.indexOf('='); if (i < 0) return cap(words(kind)); const k = kind.slice(0, i), v = words(kind.slice(i + 1)); if (!v || v === 'yes') return cap(k === 'amenity' ? 'place' : k);
  return k === 'shop' ? cap(v) + ' shop' : k === 'office' ? cap(v) + ' office' : cap(v);
}
export function safeUrl(u) { if (typeof u !== 'string' || !u || u.length > 300) return null; try { const x = new URL(/^https?:\/\//i.test(u) ? u : 'https://' + u); return (x.protocol === 'https:' || x.protocol === 'http:') && x.hostname.includes('.') ? x : null; } catch (e) { return null; } }
// the same spot in a maps site, found by the place's name and position
export function mapsUrl(name, lat, lon) { return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(name + ' ' + lat.toFixed(6) + ',' + lon.toFixed(6)); }

const CSS = `#placeCard{position:absolute;left:30px;bottom:96px;max-width:min(360px,78vw);pointer-events:auto;text-shadow:none;color:#fff;background:#0b0d10e6;border:1px solid #ffffff38;border-radius:10px;padding:12px 14px 12px;font-family:inherit;transition:opacity .18s;opacity:0}
#placeCard.on{opacity:1}#placeCard .pk{font-weight:600;font-size:11px;line-height:1.2;font-family:inherit;letter-spacing:.09em;text-transform:uppercase;color:#ffffffa8}
#placeCard .pn{font-weight:700;font-size:20px;line-height:1.2;font-family:inherit;margin:4px 0 3px;overflow-wrap:anywhere}#placeCard .pa{font-weight:500;font-size:13px;line-height:1.4;font-family:inherit;color:#ffffffc8;overflow-wrap:anywhere}
#placeCard .pl{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;align-items:center}#placeCard a{font-weight:600;font-size:13px;line-height:1;font-family:inherit;color:#fff;text-decoration:none;border:1px solid #ffffff66;border-radius:7px;padding:7px 10px;background:#ffffff14}
#placeCard a.pw{background:#fff;color:#0b0d10;border-color:#fff}#placeCard a:hover{background:#ffffff2e}#placeCard a.pw:hover{background:#e9e9e9}#placeCard .ky{font-weight:600;font-size:11px;line-height:1;font-family:inherit;color:#ffffff9a;margin-left:2px}
#placeCard .ky b{display:inline-block;border:1px solid #ffffff66;border-radius:4px;padding:2px 5px;margin-right:4px;color:#fff}
@media (max-width:700px){#placeCard{left:12px;bottom:182px;max-width:calc(100vw - 24px);padding:10px 12px}#placeCard .pn{font-size:17px}#placeCard .ky{display:none}}`;

/**
 * near(x, z, r) -> array of { name, kind, x, z, web, brand, phone, hours, addr, cuisine, id } (metres in the game's frame)
 * toLatLon(x, z) -> [lat, lon];   blocked() -> true while a card must not show (the map is open, the ride has not begun)
 */
export function makePlaceCard({ THREE, scene, hud, near, toLatLon, blocked = () => false }) {
  const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
  const el = document.createElement('div'); el.id = 'placeCard'; el.hidden = true;
  const mk = (tag, cls, parent = el) => { const e = document.createElement(tag); if (cls) e.className = cls; parent.appendChild(e); return e; };
  const pk = mk('div', 'pk'), pn = mk('div', 'pn'), pa = mk('div', 'pa'), pl = mk('div', 'pl');
  const pw = mk('a', 'pw', pl), pm = mk('a', 'pm', pl), ky = mk('span', 'ky', pl);
  for (const a of [pw, pm]) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
  { const b = document.createElement('b'); b.textContent = 'O'; ky.appendChild(b); ky.appendChild(document.createTextNode('opens it')); }
  pm.textContent = 'See on the map ↗'; hud.appendChild(el);

  // the marker over the place: a white dot on a dark ring, drawn here
  let pin = null;
  if (THREE && scene) { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); g.beginPath(); g.arc(32, 32, 27, 0, 6.2832); g.fillStyle = '#0b0d10'; g.fill(); g.beginPath(); g.arc(32, 32, 20, 0, 6.2832); g.fillStyle = '#fff'; g.fill(); g.beginPath(); g.arc(32, 32, 8, 0, 6.2832); g.fillStyle = '#0b0d10'; g.fill();
    const tex = new THREE.CanvasTexture(c); if ('colorSpace' in tex) tex.colorSpace = THREE.SRGBColorSpace; pin = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, depthWrite: false, transparent: true, fog: false, toneMapped: false })); pin.renderOrder = 999; pin.visible = false; pin.frustumCulled = false; scene.add(pin); }

  let cur = null, since = 0, clock = 0, tick = 0, hideT = 0, primary = null;
  const idOf = (p) => p.id || p.name + '|' + Math.round(p.x) + '|' + Math.round(p.z);
  function show(p) {
    cur = p; since = clock; primary = null; el.hidden = false; requestAnimationFrame(() => el.classList.add('on'));
    const kind = kindLabel(kindOf(p)), cuisine = p.cuisine ? cap(words(p.cuisine).split(' ').slice(0, 3).join(', ')) : '';
    pk.textContent = [kind, cuisine && !kind.toLowerCase().includes(cuisine.toLowerCase()) ? cuisine : ''].filter(Boolean).join(' · ');
    pn.textContent = p.name; const bits = []; if (p.addr && !/^(level|floor) /i.test(p.addr)) bits.push(p.addr); if (p.hours) bits.push('Open ' + (p.hours === '24/7' ? 'all day, every day' : p.hours)); if (p.phone) bits.push(p.phone); pa.textContent = bits.join(' · '); pa.hidden = !bits.length;
    const u = safeUrl(p.web); if (u) { pw.href = u.href; pw.textContent = u.hostname.replace(/^www\./, '') + ' ↗'; pw.hidden = false; primary = u.href; } else { pw.removeAttribute('href'); pw.hidden = true; }
    const [lat, lon] = toLatLon(p.x, p.z); pm.href = mapsUrl(p.name, lat, lon); if (!primary) primary = pm.href;
    if (pin) { pin.position.set(p.x, 9, p.z); pin.visible = true; }
  }
  function hide() { if (!cur) return; cur = null; primary = null; el.classList.remove('on'); hideT = clock; if (pin) pin.visible = false; }
  function score(p, x, z, fx, fz) { const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz), ahead = dx * fx + dz * fz; let s = d + (ahead < 0 ? 18 - ahead * 0.6 : 0); if (safeUrl(p.web)) s -= 10; const k = kindOf(p); if (k === 'shop=mall') s -= 25; if (k === 'amenity=atm') s += 25; return { s, d, ahead }; }

  window.addEventListener('keydown', (e) => { if (e.code !== 'KeyO' || e.repeat || e.metaKey || e.ctrlKey || e.altKey || !cur || !primary || blocked()) return; const t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return; window.open(primary, '_blank', 'noopener,noreferrer'); });

  // a place asked for by name (found on the big map): it is the one shown while the rider stays by it
  let wanted = null;
  return {
    el, get current() { return cur; },
    focus(name, x, z) { wanted = { name, x, z, from: null, till: clock + 40 }; tick = 0; },
    update(dt, x, z, h, v, camera) {
      clock += dt; if (!cur && !el.hidden && clock - hideT > 0.25) el.hidden = true;
      if (pin && pin.visible && camera) { const d = camera.position.distanceTo(pin.position), k = Math.max(0.9, Math.min(3.2, d * 0.035)); pin.scale.set(k, k, 1); pin.position.y = 9 + Math.sin(clock * 2.2) * 0.25; }
      tick -= dt; if (tick > 0) return; tick = 0.2;
      if (blocked() || Math.abs(v) > 26) { hide(); return; } // faster than about 95 km/h nothing can be read anyway
      if (wanted) { const dw = Math.hypot(wanted.x - x, wanted.z - z); /* the rider is still on the way there (the map fades, the streets load) until it is first near it */ if (!wanted.from) { if (dw < 95) wanted.from = [x, z]; else if (clock > wanted.till) wanted = null; }
        else if (dw > 95 || Math.hypot(wanted.from[0] - x, wanted.from[1] - z) > 60) wanted = null;
        if (wanted && wanted.from) { let hit = null, hd = 30; for (const p of near(x, z, 100) || []) { if (!p || p.name !== wanted.name) continue; const d = Math.hypot(p.x - wanted.x, p.z - wanted.z); if (d < hd) { hd = d; hit = p; } } if (hit) { if (!cur || idOf(hit) !== idOf(cur)) show(hit); return; } } }
      const fx = Math.sin(h), fz = -Math.cos(h), list = near(x, z, 55) || []; let best = null, bs = 1e9, curS = null;
      for (const p of list) { if (!p || !p.name) continue; const q = score(p, x, z, fx, fz); if (cur && idOf(p) === idOf(cur)) curS = q; if (q.ahead < -22 || q.d > 55) continue; if (q.s < bs) { bs = q.s; best = p; } }
      if (cur) { if (!curS || curS.d > 70 || curS.ahead < -30) { if (best && idOf(best) !== idOf(cur)) show(best); else if (!curS || curS.d > 70 || curS.ahead < -30) hide(); } else if (best && idOf(best) !== idOf(cur) && bs < curS.s - 12 && clock - since > 1.5) show(best); }
      else if (best && bs < 48) show(best);
    },
  };
}
