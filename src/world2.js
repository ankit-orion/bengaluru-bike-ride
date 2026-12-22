import { THREE, clamp, damp, lerp, smooth } from './core.js';
import { buildTrees } from './trees.js';
import { buildMetro } from './metro.js';
import { buildSigns } from './signs.js';
import { buildProps } from './props.js';
import { Bike } from './bike.js';
import { makeBigMap } from './bigmap.js';
import { waterTime } from './materials.js';
import { RIDES, RIDE_IDS, ridePictures } from './rides.js';
import { buildPeople } from './people.js';
import { buildFar } from './far.js';

export async function extend(ctx) {
  const { scene, camera, state, city, roads, ground, bld, say, tick, sun, Q, canvas } = ctx;
  const uniforms = { uTime: { value: 0 } }; ctx.uniforms = uniforms;
  const W = { scene, canvas, state, ground, bld, roads, meta: city.meta, trees: null, metro: null, traffic: null }; state.world = Object.assign(state.world, W); window.__ride.W = W;

  say('Planting the trees…'); await tick();
  W.trees = await buildTrees(city, uniforms); for (const c of W.trees.chunks) scene.add(c); state.chunks.push(...W.trees.chunks);
  W.grass = Q.get('grass') === '0' ? null : await import('./grass.js').then((m) => m.buildGrass({ city, ground, uniforms })).catch((e) => { console.warn('grass not loaded:', e.message); return null; });
  if (W.grass) { for (const c of W.grass.chunks) scene.add(c); state.chunks.push(...W.grass.chunks); }
  if (Q.get('litter') !== '0') { const litter = await import('./litter.js').then((m) => m.buildLitter({ roads, ground, trees: W.trees })).catch((e) => { console.warn('litter not loaded:', e.message); return null; }); if (litter) { scene.add(litter.group); W.litter = litter; } }
  say('Building the metro…'); await tick();
  W.metro = buildMetro(city); scene.add(W.metro.group);
  say('Hanging the signboards…'); await tick();
  const signs = buildSigns(city, bld.fronts, roads, Q.has('lowtex')); for (const c of signs.chunks) scene.add(c); state.chunks.push(...signs.chunks); scene.add(signs.boards); W.signs = signs;
  const props = buildProps(city, roads); scene.add(props.group);
  { const far = buildFar(city); scene.add(far.group); W.far = far; }
  say('Putting up poles, wires and carts…'); await tick();
  const clutter = Q.get('clutter') === '0' ? null : await import('./clutter.js').then((m) => m.buildClutter({ city, roads, ground, bld, trees: W.trees, uniforms })).catch((e) => { console.warn('clutter not loaded:', e.message); return null; });
  if (clutter) { for (const c of clutter.chunks) scene.add(c); state.chunks.push(...clutter.chunks); W.clutter = clutter; W.solids = { hits: (x, z, r) => !!clutter.solids.hit(x, z, r) }; }

  // traffic and sound arrive as separate modules; the ride works without them
  const traffic = await import('./traffic.js').then((m) => m.buildTraffic({ scene, roads, ground, city, W })).catch((e) => { console.warn('traffic not loaded:', e.message); return null; }); W.traffic = traffic;
  say('Bringing people onto the street…'); await tick();
  const people = await Promise.resolve(buildPeople({ scene, roads, city, uniforms, W })).catch((e) => { console.warn('people not loaded:', e.message); return { update() {}, total: 0 }; }); W.people = people;
  const audio = await import('./audio.js').then((m) => m.makeAudio()).catch((e) => { console.warn('audio not loaded:', e.message); return null; });

  window.__ride.audio = audio;
  // ---------- the bike, and where the ride begins: the Brigade Road end of Church Street, facing west ----------
  const bike = new Bike(W); W.bike = bike; window.__ride.bike = bike;
  { const vb = document.getElementById('viewBtn'); if (vb) { const lab = () => { vb.textContent = bike.view === 'tpp' ? 'View: behind' : bike.ride && bike.ride.kind === 'supercar' ? 'View: driver' : 'View: rider'; }; bike.viewLabel = lab; lab(); bike.onView = lab; vb.addEventListener('click', () => { if (bike.enabled) bike.toggleView(); vb.blur(); }); } }
  { let best = null; for (const r of roads.list) if (r.name === 'Church Street') for (let i = 0; i < r.p.length; i += 2) if (!best || r.p[i] > best.x) best = { x: r.p[i], z: r.p[i + 1], r, i: i / 2 };
    if (!best) { const r = roads.list.find((q) => q.name === 'Mahatma Gandhi Road'); best = { x: r.p[0], z: r.p[1], r, i: 0 }; }
    const r = best.r, n = r.p.length / 2, j = best.i === 0 ? 1 : best.i - 1; const dx = r.p[j * 2] - best.x, dz = r.p[j * 2 + 1] - best.z, l = Math.hypot(dx, dz) || 1; bike.place(best.x + (dx / l) * 14, best.z + (dz / l) * 14, Math.atan2(dx, -dz)); }
  if (Q.has('at')) { const [x, z, h] = Q.get('at').split(',').map(Number); bike.place(x, z, h || 0); }

  // ---------- on-screen text and the little map ----------
  const $ = (id) => document.getElementById(id); const hud = $('hud'), elStreet = $('street'), elKn = $('streetKn'), elArea = $('area'), elNear = $('near'), elKmh = $('kmh'), map = $('map'), mg = map.getContext('2d');
  let hudT = 0, lastStreet = '', lastNear = '';
  function updateHud(dt) {
    elKmh.textContent = Math.round(Math.abs(bike.v) * 3.6); if (bike.dist > 60 && !hud.dataset.q) { hud.dataset.q = 1; $('keys').classList.add('quiet'); } hudT -= dt; if (hudT > 0) return; hudT = 0.12;
    const n = roads.nearest(bike.x, bike.z, 40, (r) => r.name); const name = n ? n.r.name : ''; if (name !== lastStreet) { lastStreet = name; elStreet.textContent = name || ' '; elKn.textContent = n ? n.r.kn : ''; }
    let area = 'Bengaluru', ar = 1e9; for (const a of city.named) { const d = Math.hypot(a.x - bike.x, a.z - bike.z); if (d < a.r && a.r < ar) { ar = a.r; area = a.n; } } elArea.textContent = area === 'Bengaluru' ? 'Bengaluru · Cantonment' : area;
    let near = '', nd = 85; for (const l of city.landmarks) { const d = Math.hypot(l.x - bike.x, l.z - bike.z); if (d < nd) { nd = d; near = l.n; } } if (near !== lastNear) { lastNear = near; elNear.textContent = near ? 'Near ' + near : ''; }
    // map: heading up, 190 m across the radius
    const S = map.width, R = 190, k = S / 2 / R, c = Math.cos(bike.h), s = Math.sin(bike.h); mg.clearRect(0, 0, S, S); mg.save(); mg.beginPath(); mg.arc(S / 2, S / 2, S / 2, 0, 7); mg.clip(); mg.fillStyle = 'rgba(18,22,28,0.82)'; mg.fillRect(0, 0, S, S); mg.lineCap = 'round'; mg.lineJoin = 'round';
    const tx = (x, z) => [S / 2 + ((x - bike.x) * c + (z - bike.z) * s) * k, S / 2 + (-(x - bike.x) * s + (z - bike.z) * c) * k];
    const seen = new Set(); for (const it of roads.grid.near(bike.x, bike.z, R + 30)) { const r = it.r; if (seen.has(r)) continue; seen.add(r); if (r.k > 5 && r.k !== 6) continue; mg.strokeStyle = r.k <= 1 ? '#f2e9cf' : r.k === 6 || r.sett ? '#c9b48a' : r.k <= 3 ? '#aeb4bc' : '#6d737b'; mg.lineWidth = Math.max(1.5, r.w * k * (r.k <= 1 ? 1 : 0.8)); mg.beginPath(); for (let i = 0; i < r.p.length; i += 2) { const [px, py] = tx(r.p[i], r.p[i + 1]); if (i) mg.lineTo(px, py); else mg.moveTo(px, py); } mg.stroke(); }
    if (W.metro) { mg.strokeStyle = '#a56ad6'; mg.lineWidth = 3; mg.setLineDash([10, 6]); for (const t of W.metro.tracks.slice(0, 1)) { mg.beginPath(); t.p.forEach((p, i) => { const [px, py] = tx(p[0], p[1]); if (i) mg.lineTo(px, py); else mg.moveTo(px, py); }); mg.stroke(); } mg.setLineDash([]); }
    mg.fillStyle = '#ffd34d'; mg.beginPath(); mg.moveTo(S / 2, S / 2 - 15); mg.lineTo(S / 2 + 10, S / 2 + 11); mg.lineTo(S / 2, S / 2 + 5); mg.lineTo(S / 2 - 10, S / 2 + 11); mg.closePath(); mg.fill();
    const [nx, ny] = [S / 2 + Math.sin(-bike.h) * (S / 2 - 22), S / 2 - Math.cos(-bike.h) * (S / 2 - 22)]; mg.fillStyle = '#fff'; mg.font = '700 24px sans-serif'; mg.textAlign = 'center'; mg.textBaseline = 'middle'; mg.fillText('N', nx, ny); mg.restore();
  }

  // ---------- opening: circle high over MG Road, then come down onto the saddle ----------
  const eye = new THREE.Object3D(); const fromP = new THREE.Vector3(), fromQ = new THREE.Quaternion(), toQ = new THREE.Quaternion(); let landT = 0; const LAND = 4.2;
  const setShadow = (half) => { const sc = sun.shadow.camera; if (Math.abs(sc.right - half) / half < 0.06) return; sc.left = sc.bottom = -half; sc.right = sc.top = half; const big = half > 300; sc.near = big ? 60 : 10; sc.far = big ? 2000 : 900; sun.userData.dist = big ? 1000 : 400; sun.shadow.bias = big ? -0.0015 : -0.0002; sun.shadow.normalBias = big ? 1.5 : 0.06; sc.updateProjectionMatrix(); };
  const cover = $('cover'), go = $('go');
  // ---------- what to ride: chosen on the opening screen (and with 1, 2, 3 during the ride), remembered for next time ----------
  let choice = Q.get('ride') || Q.get('vehicle') || ''; if (!RIDES[choice]) { try { choice = localStorage.getItem('ride.vehicle') || ''; } catch (e) { choice = ''; } } if (!RIDES[choice]) choice = 'cycle';
  { const pick = $('pick'), btns = pick ? [...pick.querySelectorAll('button[data-ride]')] : [], by = $('byRide'), keys = $('keys');
    const show = (R) => { for (const b of btns) b.setAttribute('aria-checked', b.dataset.ride === R.id ? 'true' : 'false'); if (by) by.textContent = R.by; if (keys) { keys.innerHTML = R.keys + ' <b>T</b> map <b>1</b><b>2</b><b>3</b> change ride'; keys.classList.remove('quiet'); delete hud.dataset.q; bike.dist = 0; } };
    for (const id of RIDE_IDS) if (id !== 'cycle') bike.setRide(id); /* built now, so that changing later is instant */ choice = bike.setRide(choice); if (bike.rideId !== choice) choice = bike.setRide('cycle'); show(bike.ride); try { localStorage.setItem('ride.vehicle', choice); } catch (e) { /* private window */ }
    bike.onRide = (R) => { choice = R.id; show(R); if (bike.viewLabel) bike.viewLabel(); };
    for (const b of btns) b.addEventListener('click', () => { if (state.mode === 'intro') bike.setRide(b.dataset.ride); b.blur(); });
    bike.riderReady.finally(() => { const r = bike.rider, things = [{ id: 'cycle', object: bike.model.root, size: 1.75, w: 0.6, h: 1.78 }]; for (const id of RIDE_IDS) { const mo = bike.motors[id]; if (mo) things.push({ id, object: mo.root, size: mo.length, w: mo.width, h: mo.height }); }
      if (r) r.setHead(true); const pics = ridePictures(things, scene.environment); if (r) r.setHead(bike.view === 'tpp'); for (const b of btns) { const u = pics[b.dataset.ride]; if (u) b.querySelector('.pic').style.backgroundImage = 'url(' + u + ')'; else if (!bike.motors[b.dataset.ride] && b.dataset.ride !== 'cycle') b.hidden = true; } }); }
  const start = () => { if (state.mode !== 'intro') return; bike.findRoom(); state.mode = 'land'; landT = 0; fromP.copy(camera.position); fromQ.copy(camera.quaternion); cover.classList.add('gone'); go.blur(); bike.group.visible = true; if (audio) audio.start(); };
  // the keys only reach the ride while this page has the keyboard: say so when it does not, and take it back on a click
  { const note = $('focusNote'); if (note) { const show = () => { note.hidden = !(state.mode === 'ride' && !document.hasFocus()); }; addEventListener('blur', show); addEventListener('focus', show); setInterval(show, 500); addEventListener('pointerdown', () => { window.focus(); if (document.activeElement && document.activeElement !== document.body && document.activeElement.blur) document.activeElement.blur(); setTimeout(show, 50); }); } }
  go.addEventListener('click', start); addEventListener('keydown', (e) => { if (e.code === 'Enter' && state.ready) start(); if (e.code === 'KeyM' && audio) audio.toggle(); });
  // ---------- the big map: T, the Map button or a click on the little map opens it; a click on it puts you down on the road there ----------
  const fade = $('fade'); let jumpT = 0;
  const jump = (x, z, h) => { if (fade) fade.classList.add('on'); clearTimeout(jumpT); jumpT = setTimeout(() => { bike.teleport(x, z, h); lastStreet = '\u0000'; hudT = 0; if (traffic && traffic.resettle) traffic.resettle(bike); setTimeout(() => { if (fade) fade.classList.remove('on'); }, 260); }, 230); };
  const bigmap = makeBigMap({ roads, city, bike, onJump: jump, onToggle: (on) => { for (const c in bike.keys) bike.keys[c] = false; if (audio && audio.hush) audio.hush(on); if (!on) window.focus(); } }); W.bigmap = bigmap; window.__ride.bigmap = bigmap; window.__ride.jump = jump;
  // a word to the rider that fades by itself
  const sayEl = $('sayNote'); let sayT = 0; const say2 = (text) => { if (!sayEl) return; sayEl.textContent = text; sayEl.hidden = false; clearTimeout(sayT); sayT = setTimeout(() => { sayEl.hidden = true; }, 3200); };
  // into the water: the picture goes green as it sinks, and the ride starts again on the nearest road
  bike.onSunk = () => { const o = bigmap && bigmap.roadAt(bike.x, bike.z); if (o) bike.teleport(o.px, o.pz, o.h); else bike.sink = null; lastStreet = '\u0000'; hudT = 0; say2('You went into the water. Back on the nearest road.'); if (fade) { fade.style.transition = ''; fade.style.background = ''; fade.style.opacity = ''; } };
  const sinkFade = () => { if (!fade) return; if (bike.sink) { fade.style.transition = 'none'; fade.style.background = '#0b2a27'; fade.style.opacity = String(clamp((bike.sink.t - 0.8) / 1.1, 0, 1)); } };
  if (bigmap) { const openMap = () => { if (state.mode === 'ride' && !bike.sink) bigmap.toggle(); }; map.addEventListener('click', openMap); const mb = $('mapBtn'); if (mb) mb.addEventListener('click', () => { openMap(); mb.blur(); }); addEventListener('keydown', (e) => { if (e.code === 'KeyT' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) openMap(); }); }
  if (Q.has('ride')) setTimeout(() => { bike.findRoom(); state.mode = 'ride'; cover.classList.add('gone'); bike.group.visible = true; bike.enabled = true; hud.hidden = false; }, 0);

  if (!Q.has('fly')) state.update = (dt) => {
    if (bigmap && bigmap.open) return; // the ride waits while the map is open
    uniforms.uTime.value += dt; waterTime.value = uniforms.uTime.value; W.metro.update(dt);
    if (state.mode === 'intro') {
      const a = state.t * 0.03 + 0.6, rad = 560, h = 330; camera.position.set(bike.x + Math.cos(a) * rad, h, bike.z + Math.sin(a) * rad * 0.8); camera.lookAt(bike.x - 40, 0, bike.z); camera.fov = 52; camera.near = 14; camera.updateProjectionMatrix(); if (window.__ride.post) window.__ride.post.smooth = 0.86; state.view = 3200; setShadow(820); sun.userData.cx = bike.x - 40; sun.userData.cz = bike.z;
    } else if (state.mode === 'land') {
      landT += dt; const t = clamp(landT / LAND, 0, 1), e = t * t * t * (t * (t * 6 - 15) + 10); bike.update(dt); bike.applyCamera(eye, dt); toQ.copy(eye.quaternion);
      camera.position.lerpVectors(fromP, eye.position, e); camera.position.y += Math.sin(t * Math.PI) * 26 * (1 - t); camera.quaternion.slerpQuaternions(fromQ, toQ, smooth(0.15, 1, t)); camera.fov = lerp(52, 70, e); camera.near = clamp((camera.position.y - 6) * 0.045, 0.08, 14); camera.updateProjectionMatrix(); if (window.__ride.post) window.__ride.post.smooth = 0.86 * clamp(1 - t * 2.5, 0, 1);
      state.view = lerp(3200, 1500, e); setShadow(clamp(camera.position.y * 2.4, 115, 820));
      if (t >= 1) { state.mode = 'ride'; bike.enabled = true; hud.hidden = false; camera.near = 0.08; camera.updateProjectionMatrix(); if (window.__ride.post) window.__ride.post.smooth = 0; }
    } else {
      sun.userData.cx = undefined; if (camera.near !== 0.08) { camera.near = 0.08; camera.updateProjectionMatrix(); if (window.__ride.post) window.__ride.post.smooth = 0; } bike.update(dt); bike.applyCamera(camera, dt); state.view = 1500; setShadow(115); updateHud(dt); sinkFade();
    }
    if (clutter) clutter.update(dt, camera); if (W.litter) W.litter.update(camera);
    if (traffic) traffic.update(dt, bike, camera);
    if (people.riders && state.mode !== 'intro') { if (!traffic) people.riders.begin(); bike.seatRider(people.riders, camera); }
    people.update(dt, state.mode === 'intro' ? { x: 1e6, z: 1e6 } : bike);
    if (audio) audio.update(dt, bike, W, traffic);
    bike.events.length = 0; if (traffic) traffic.events.length = 0;
  };
  else { state.onFrame = (dt) => { uniforms.uTime.value += dt; W.metro.update(dt); if (traffic) traffic.update(dt, bike, camera); people.update(dt, bike); if (clutter) clutter.update(dt, camera); if (W.litter) W.litter.update(camera); if (traffic) traffic.events.length = 0; }; bike.group.visible = true; bike.update(0.016); }
  ctx.sunTint && ctx.sunTint();
}
