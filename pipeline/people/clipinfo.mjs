// node pipeline/people/clipinfo.mjs <dir with anim fbx>   duration, root travel and how well each clip loops
import fs from 'node:fs'; import path from 'node:path';
import { loadFBX, THREE } from './fbx_node.mjs';
const dir = process.argv[2];
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.fbx')).sort()) {
  const root = loadFBX(path.join(dir, f)); const clip = root.animations[0]; const by = {}; for (const t of clip.tracks) by[t.name] = t;
  const rp = by['Bip01.position']; const n = rp.times.length; const a = rp.values.slice(0, 3), b = rp.values.slice((n - 1) * 3, n * 3);
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2]; const dur = rp.times[n - 1] - rp.times[0];
  // loop error: largest angle between first and last key over all bone rotations
  let worst = 0, wn = ''; const q0 = new THREE.Quaternion(), q1 = new THREE.Quaternion();
  for (const t of clip.tracks) { if (!t.name.endsWith('.quaternion') || /Footsteps|Helper/.test(t.name)) continue; const m = t.times.length; q0.fromArray(t.values, 0); q1.fromArray(t.values, (m - 1) * 4); const ang = q0.angleTo(q1) * 57.3; if (ang > worst) { worst = ang; wn = t.name; } }
  let hy = 1e9, hY = -1e9; for (let i = 0; i < n; i++) { hy = Math.min(hy, rp.values[i * 3 + 1]); hY = Math.max(hY, rp.values[i * 3 + 1]); }
  const leg = (by['Bip01_L_Calf.position'].values[0] + by['Bip01_L_Foot.position'].values[0]).toFixed(1);
  console.log(f.padEnd(34), 'keys', String(n).padStart(4), 'dur', dur.toFixed(3), 't0', rp.times[0].toFixed(3), 'travel cm', dx.toFixed(1), dy.toFixed(1), dz.toFixed(1), 'speed', (Math.hypot(dx, dz) / dur / 100).toFixed(3), 'm/s  hipY', hy.toFixed(1), hY.toFixed(1), 'leg', leg, 'loopErr', worst.toFixed(1) + '° ' + wn.replace('Bip01_', '').replace('.quaternion', ''));
}
