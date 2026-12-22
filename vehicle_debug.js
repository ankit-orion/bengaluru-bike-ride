// Test helper for looking at traffic in the real game from the console (not loaded by the game).
//   const D = await (await import('/vehicle_debug.js')).setup();   D.at('auto', 4);   D.look(x, y, z, tx, ty, tz)
export async function setup(steps = 200) {
  for (let i = 0; i < 160 && !(window.__ride && window.__ride.bike && window.__ride.W && window.__ride.W.people && window.__ride.state.mode === 'ride'); i++) await new Promise((r) => setTimeout(r, 500));
  const R = window.__ride;
  if (!R || !R.W || !R.W.traffic) throw new Error('traffic is not loaded');
  if (steps) R.step(steps, 1 / 30);
  const T = R.W.traffic;
  let sun; R.scene.traverse((o) => { if (o.isDirectionalLight && o.castShadow) sun = o; });
  // The game keeps drawing from the saddle, so the camera is held by standing in for the bike's own
  // camera step; everything else (levels of detail, shadow box, chunks) then follows as in play.
  let pose = null;
  const own = R.bike.applyCamera;
  R.bike.applyCamera = function (cam, dt) { if (!pose) return own.call(this, cam, dt); const p = pose(); cam.position.set(p[0], p[1], p[2]); cam.lookAt(p[3], p[4], p[5]); cam.fov = p[6] || 68; cam.updateProjectionMatrix(); };
  const info = () => ({ calls: R.renderer.info.render.calls, frameTris: R.renderer.info.render.triangles });
  const frame = (dt = 0) => { R.step(1, dt); return { ...info(), ...T.stats() }; };
  const look = (px, py, pz, tx, ty, tz) => { pose = () => [px, py, pz, tx, ty, tz]; return frame(); };
  const release = () => { pose = null; return frame(); };
  const all = () => [...T.active.map((c) => ({ kind: c.kind, mv: 1, o: c })), ...T.nearParked.map((p) => ({ kind: p.kind, mv: 0, o: p }))];
  // camera `dist` metres from the nearest vehicle of a kind (to the bike), `ang` radians round from its nose; it follows the vehicle
  const at = (kind, dist, ang = 0.8, eye = 1.6, pick = 0, mv = -1, fov = 68) => {
    const b = R.bike, L = all().filter((v) => v.kind === kind && (mv < 0 || v.mv === mv)).sort((u, v) => Math.hypot(u.o.x - b.x, u.o.z - b.z) - Math.hypot(v.o.x - b.x, v.o.z - b.z)), v = L[pick];
    if (!v) return 'none';
    const o = v.o;
    pose = () => { const dir = o.a + ang; return [o.x + Math.sin(dir) * dist, eye, o.z + Math.cos(dir) * dist, o.x, 0.8, o.z, fov]; };
    return { v: { x: +o.x.toFixed(1), z: +o.z.toFixed(1), mv: v.mv, lod: (frame(), o.lod), n: L.length, away: +Math.hypot(o.x - b.x, o.z - b.z).toFixed(0) }, ...frame() };
  };
  // frame totals with the vehicles drawn and hidden, camera left where it is
  const onOff = () => { const on = frame(); T.group.visible = false; R.step(1, 0); const off = info(); T.group.visible = true; R.step(1, 0); return { on: { calls: on.calls, frameTris: on.frameTris }, off, vehicles: { calls: on.calls - off.calls, tris: on.frameTris - off.frameTris }, stats: T.stats() }; };
  // the picture as a small JPEG data URL, for when the pane cannot be captured
  const snap = (w = 480, q = 0.6) => { R.step(1, 0); const src = R.renderer.domElement, c = document.createElement('canvas'); c.width = w; c.height = Math.round((w * src.height) / src.width); c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', q); };
  const kinds = () => all().reduce((m, v) => { m[v.kind] = (m[v.kind] || 0) + 1; return m; }, {});
  const D = { R, T, look, at, all, onOff, snap, kinds, frame, release };
  window.D = D;
  return D;
}
