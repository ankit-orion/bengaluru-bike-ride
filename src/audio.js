import { clamp, damp, hash, smooth } from './core.js';

// Sound for the ride. Every sound is a recording listed in /audio/manifest.json; nothing is generated in code.
// A missing file simply stays silent.
export async function makeAudio() {
  const NAMES = ['amb_city', 'amb_side', 'amb_park', 'bike_roll', 'bike_freewheel', 'wind', 'eng_car', 'eng_auto', 'eng_bus', 'eng_bike', 'bell_1', 'bell_2', 'brake', 'horn_car_1', 'horn_car_2', 'horn_car_3', 'horn_auto_1', 'horn_auto_2', 'horn_bus', 'metro_pass', 'kerb', 'crash', 'splash_big', 'splash_small', 'dog', 'crow'];
  let raw; try { const res = await fetch('/audio/manifest.json'); raw = res.ok ? await res.json() : null; } catch (e) { raw = null; } if (!raw) { raw = {}; for (const n of NAMES) raw[n] = n + '.mp3'; }
  // accept either { name: "file" | { file, gain, loop } } or [{ name, file, gain }] or { sounds: ... }
  const table = {}; const src = raw.sounds || raw.files || raw; const put = (name, v) => { if (!name || !v) return; const o = typeof v === 'string' ? { file: v } : v; const file = o.file || o.src || o.path || o.url; if (!file) return; table[name] = { url: file.startsWith('/') ? file : '/audio/' + file.replace(/^(\.\/|public\/audio\/|audio\/)/, ''), gain: o.gain ?? 1, hz: o.hz || 0 }; };
  if (Array.isArray(src)) for (const o of src) put(o.name || o.id || o.key, o); else for (const k in src) put(k, src[k]);
  if (!Object.keys(table).length) return null;

  let ctx = null, master = null, muted = false, started = false; const buf = {}; const loops = {}; let seed = 7;
  const load = async (name) => { const t = table[name]; if (!t || buf[name] !== undefined) return; buf[name] = null; try { const ab = await (await fetch(t.url)).arrayBuffer(); buf[name] = await ctx.decodeAudioData(ab); } catch (e) { console.warn('sound not loaded:', name); } };
  const loop = (name) => { if (loops[name] || !buf[name]) return loops[name]; const s = ctx.createBufferSource(); s.buffer = buf[name]; s.loop = true; const g = ctx.createGain(); g.gain.value = 0; const p = ctx.createStereoPanner(); s.connect(g).connect(p).connect(master); s.start(0, hash(seed++) * buf[name].duration); return (loops[name] = { s, g, p, base: table[name].gain, v: 0 }); };
  const setLoop = (name, vol, rate, pan, dt, k = 4) => { const l = loop(name); if (!l) return; l.v = damp(l.v, vol, k, dt); l.g.gain.value = l.v * l.base; if (rate) l.s.playbackRate.value = rate; if (pan !== undefined) l.p.pan.value = pan; };
  const shot = (name, vol = 1, pan = 0, rate = 1) => { if (!ctx || !buf[name]) return; const s = ctx.createBufferSource(); s.buffer = buf[name]; s.playbackRate.value = rate; const g = ctx.createGain(); g.gain.value = vol * table[name].gain; const p = ctx.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); s.connect(g).connect(p).connect(master); s.start(); };
  const variants = (prefix) => Object.keys(table).filter((k) => k === prefix || k.startsWith(prefix + '_')); const pick = (prefix) => { const v = variants(prefix).filter((k) => buf[k]); return v.length ? v[Math.floor(hash(seed++) * v.length)] : null; };

  function start() { if (started) return; started = true; ctx = new (window.AudioContext || window.webkitAudioContext)(); master = ctx.createGain(); master.gain.value = 0.9; const comp = ctx.createDynamicsCompressor(); master.connect(comp).connect(ctx.destination);
    const first = ['amb_city', 'amb_side', 'amb_park', 'bike_roll', 'bike_freewheel', 'wind']; first.forEach(load); Object.keys(table).filter((k) => !first.includes(k)).forEach((k, i) => setTimeout(() => load(k), 300 + i * 120)); }
  let hushed = false; const level = () => { if (master) master.gain.value = muted ? 0 : hushed ? 0.1 : 0.9; };
  function toggle() { muted = !muted; level(); return muted; }
  function hush(on) { hushed = !!on; level(); } // quiet while the map is open

  // engine voices follow the nearest vehicles
  const ENG = { hatch: 'eng_car', sedan: 'eng_car', suv: 'eng_car', tempo: 'eng_bus', bus: 'eng_bus', auto: 'eng_auto', scooter: 'eng_bike', motorbike: 'eng_bike' }; const HORN = { hatch: 'horn_car', sedan: 'horn_car', suv: 'horn_car', tempo: 'horn_bus', bus: 'horn_bus', auto: 'horn_auto', scooter: 'horn_auto', motorbike: 'horn_auto' };
  const voices = []; const voice = (i, name) => { let v = voices[i]; if (v && v.name === name) return v; if (v) { try { v.s.stop(); } catch (e) {} v.g.disconnect(); } if (!buf[name]) return (voices[i] = null); const s = ctx.createBufferSource(); s.buffer = buf[name]; s.loop = true; const g = ctx.createGain(); g.gain.value = 0; const p = ctx.createStereoPanner(); s.connect(g).connect(p).connect(master); s.start(0, hash(seed++) * buf[name].duration); return (voices[i] = { name, s, g, p, v: 0 }); };
  let ambT = 0, main = 0, park = 0, bellI = 0, birdT = 6, metroV = 0, near = [], own = 0, ownT = 0;
  // top: the note or firing rate at the top of a gear; xw: how wide the hand-over between two loops is (in log frequency: the single-cylinder
  // loops hand over quickly, because two sets of thumps heard together sound like twice the revs)
  const ladder = (prefix) => Object.keys(table).filter((k) => k.startsWith(prefix) && table[k].hz > 0).map((k) => [k, table[k].hz]).sort((a, b) => a[1] - b[1]);
  const SETS = [{ car: true, list: ladder('eng_supra_'), top: 421, xw: 0.1 }, { car: false, list: ladder('eng_bullet_'), top: 25.5, xw: 0.045 }].filter((q) => q.list.length);
  const panOf = (bike, x, z) => { const dx = x - bike.x, dz = z - bike.z; const h = bike.h + (bike.lookYaw || 0); return clamp((dx * Math.cos(h) + dz * Math.sin(h)) / (Math.hypot(dx, dz) + 4), -1, 1); };

  function update(dt, bike, W, traffic) {
    if (!started || !ctx) return; const v = Math.abs(bike.v);
    // where are we: a main road, a side street, or among the trees
    ambT -= dt; if (ambT <= 0) { ambT = 0.4; const n = W.roads.nearest(bike.x, bike.z, 70, (r) => r.k <= 1); main = n ? clamp(1 - n.d / 70, 0, 1) : 0; let trees = 0; if (W.trees) for (const t of W.trees.grid.near(bike.x, bike.z, 45)) if (Math.hypot(t.x - bike.x, t.z - bike.z) < 45) trees++; park = clamp((trees - 14) / 30, 0, 1) * (1 - main);
      near = traffic ? traffic.active.map((c) => ({ c, d: Math.hypot(c.x - bike.x, c.z - bike.z) })).filter((o) => o.d < 60).sort((a, b) => a.d - b.d).slice(0, 4) : []; }
    setLoop('amb_city', 0.25 + main * 0.6, 1, 0, dt, 1.5); setLoop('amb_side', (1 - main) * 0.55 * (1 - park * 0.6), 1, 0, dt, 1.5); setLoop('amb_park', park * 0.8, 1, 0, dt, 1.5);
    const motor = bike.ride && bike.ride.kind ? bike.ride.kind : null, car = motor === 'supercar';
    setLoop('bike_roll', motor ? 0 : clamp(v / 6, 0, 1) * (bike.pedal ? 0.8 : 0.35), 0.75 + v / 14, 0, dt, 6); setLoop('bike_freewheel', !motor && !bike.pedal && v > 1.2 ? 0.7 : 0, 0.8 + v / 12, 0, dt, 8); setLoop('wind', clamp((v - 2.5) / (car ? 30 : motor ? 16 : 8), 0, 1) ** 1.5 * (car ? 0.55 : 0.9), 0.9 + v / (motor ? 90 : 30), 0, dt, 3);
    // The player's own engine. The car is a turbocharged Toyota Supra recorded on a dyno and the motorbike is a Royal Enfield Bullet: each was cut into
    // short loops at a ladder of engine speeds (manifest.json gives each loop's own note or firing rate as `hz`). The loop nearest the revs plays, at
    // the speed that puts its note exactly where the revs are, and hands over to the next one as the revs pass between them, so nothing is stretched far.
    // Until the loops have loaded, the ordinary car or motorcycle idle stands in.
    { const rev = motor ? bike.rev || 0 : 0, thr = motor ? (bike.throttle || 0) * (bike.shift > 0 ? 0.15 : 1) : 0; own = damp(own, rev, 9, dt); ownT = damp(ownT, thr, 7, dt);
      for (const set of SETS) { const mine = motor && set.car === car; let ok = mine; if (mine) for (const q of set.list) { if (buf[q[0]] === undefined) load(q[0]); if (!buf[q[0]]) ok = false; } set.ok = ok;
        const L = set.list, f = Math.max(L[0][1] * 1.02, set.top * own) * (1 + 0.03 * ownT), lf = Math.log(f), vol = (0.34 + 0.66 * ownT) * (bike.sink ? Math.max(0, 1 - bike.sink.t / 1.1) : 1); /* the engine drowns as it goes under */
        for (let j = 0; j < L.length; j++) { if (!ok) { if (loops[L[j][0]]) setLoop(L[j][0], 0, 1, 0, dt, 6); continue; }
          const up = j ? smooth(-set.xw, set.xw, lf - (Math.log(L[j - 1][1]) + Math.log(L[j][1])) / 2) : 1, dn = j < L.length - 1 ? 1 - smooth(-set.xw, set.xw, lf - (Math.log(L[j][1]) + Math.log(L[j + 1][1])) / 2) : 1;
          setLoop(L[j][0], vol * Math.sqrt(up * dn), f / L[j][1], 0, dt, 18); } }
      const sup = SETS.some((q) => q.ok);
      for (const n of ['eng_car', 'eng_bike']) { const on = motor && !sup && (car ? n === 'eng_car' : n === 'eng_bike'); if (on) { if (buf[n] === undefined && ctx) load(n); setLoop(n, 0.42 + ownT * 0.5, (car ? 0.8 : 0.9) + own * (car ? 1.35 : 1.25) + ownT * 0.12, 0, dt, 5); } else if (loops[n]) setLoop(n, 0, 1, 0, dt, 5); } }
    // the brake recording could not be confirmed as a bicycle brake, so braking stays silent
    for (const e of bike.events) { if (e === 'bell') { const vs = variants(motor ? (car ? 'horn_car' : 'horn_auto') : 'bell').filter((k) => buf[k]); if (vs.length) shot(motor ? vs[0] : vs[bellI++ % vs.length], 0.9); } else if (e === 'kerb') { const n = motor ? null : pick('kerb'); if (n) shot(n, clamp(0.3 + v / 10, 0, 1)); } else if (e === 'crash') { const n = pick('crash'); if (n) shot(n, 0.9, 0, car ? 0.62 : motor ? 0.8 : 1); } else if (e === 'splash') { const n = motor ? 'splash_big' : 'splash_small'; if (buf[n]) shot(n, clamp(0.55 + (bike.sink ? bike.sink.v : v) / 25, 0.55, 1), 0, car ? 0.9 : 1); /* into the water: a recorded plunge, a little deeper for the car */ } }
    if (traffic) { for (const e of traffic.events) { const d = Math.hypot(e.x - bike.x, e.z - bike.z); if (d < 140) { const n = pick(HORN[e.kind] || 'horn_car'); if (n) shot(n, clamp(1.1 - d / 140, 0.08, 1) ** 1.6, panOf(bike, e.x, e.z), 0.96 + hash(seed++) * 0.08); } } traffic.events.length = 0;
      for (let i = 0; i < 4; i++) { const o = near[i]; if (!o) { const vv = voices[i]; if (vv) { vv.v = damp(vv.v, 0, 5, dt); vv.g.gain.value = vv.v; } continue; } const name = ENG[o.c.kind]; const vv = voice(i, name); if (!vv) continue; const d = Math.hypot(o.c.x - bike.x, o.c.z - bike.z); vv.v = damp(vv.v, clamp(1 - d / 60, 0, 1) ** 2 * 0.85 * (table[name].gain || 1), 5, dt); vv.g.gain.value = vv.v; vv.p.pan.value = panOf(bike, o.c.x, o.c.z); vv.s.playbackRate.value = 0.78 + o.c.v / 22; } }
    // a metro train overhead
    if (W.metro) { let best = 0, pan = 0; for (const t of W.metro.trains) if (t.on) { const d = Math.hypot(t.x - bike.x, t.z - bike.z); const g = clamp(1 - d / 220, 0, 1) ** 2; if (g > best) { best = g; pan = panOf(bike, t.x, t.z); } } metroV = best; setLoop('metro_pass', best, 1, pan, dt, 2.5); }
    // now and then, a crow or a dog somewhere off the main road
    birdT -= dt; if (birdT <= 0) { birdT = 7 + hash(seed++) * 16; const n = pick(hash(seed++) < 0.65 ? 'crow' : 'dog'); if (n && main < 0.6) shot(n, 0.25 + hash(seed++) * 0.3, hash(seed++) * 2 - 1); }
  }
  return { start, toggle, hush, update, table, get ctx() { return ctx; }, buf, loops };
}
