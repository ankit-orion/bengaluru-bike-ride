// node pipeline/people/check_feet.mjs <Avatar> [clip]
// Reads a converted avatar and follows the lowest vertices of the left foot through each walk clip, with the
// body carried forward at the clip's speed as the game does. A planted foot should stay where it is on the ground.
import fs from 'node:fs'; import path from 'node:path';
import * as THREE from 'three';
const file = path.resolve(import.meta.dirname, '../../public/people', process.argv[2] + '.bin'); const buf = fs.readFileSync(file); const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
const jl = new DataView(ab).getUint32(4, true); const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(ab, 8, jl))); const base = 8 + jl; const sec = (k, T) => new T(ab, base + meta.sec[k][0], meta.sec[k][1]);
const pos = sec('pos', Float32Array), si = sec('si', Uint8Array), sw = sec('sw', Uint8Array), anim = sec('anim', Uint16Array); const W = meta.animSize[0] * 4; const h = THREE.DataUtils.fromHalfFloat;
const skin = (v, row, out) => { out[0] = out[1] = out[2] = 0; for (let k = 0; k < 4; k++) { const w = sw[v * 4 + k] / 255; if (!w) continue; const o = row * W + si[v * 4 + k] * 12; for (let r = 0; r < 3; r++) out[r] += w * (h(anim[o + r * 4]) * pos[v * 3] + h(anim[o + r * 4 + 1]) * pos[v * 3 + 1] + h(anim[o + r * 4 + 2]) * pos[v * 3 + 2] + h(anim[o + r * 4 + 3])); } return out; };
// left foot = low vertices on the +x side in the bind pose; heel = rearmost, toe = foremost of the sole
const sole = []; for (let v = 0; v < meta.verts; v++) if (pos[v * 3 + 1] < 0.03 && pos[v * 3] > 0.02) sole.push(v);
sole.sort((a, b) => pos[a * 3 + 2] - pos[b * 3 + 2]); const heel = sole[0], toe = sole[sole.length - 1]; const o = [0, 0, 0];
for (const c of meta.clips) { if (c.kind !== 'walk' || (process.argv[3] && c.id !== process.argv[3])) continue;
  const tr = []; for (let f = 0; f < c.frames; f++) { const t = f / c.fps; const a = skin(heel, c.row + f, o).slice(), b = skin(toe, c.row + f, o).slice(); tr.push({ f, hy: a[1], hz: a[2] + c.speed * t, ty: b[1], tz: b[2] + c.speed * t }); }
  // the longest unbroken stretch (the clip loops) in which the point stays within 1.2 cm of its lowest height: how far it drifts along the ground meanwhile
  const span = (key, zk) => { const n = tr.length, lo = Math.min(...tr.map((x) => x[key])); const down = tr.map((x) => x[key] < lo + 0.012); if (down.every(Boolean)) return 'always down'; let best = [0, 0]; for (let s0 = 0; s0 < n; s0++) { if (!down[s0] || down[(s0 + n - 1) % n]) continue; let L = 0; while (down[(s0 + L) % n]) L++; if (L > best[1]) best = [s0, L]; }
    const stride = c.speed * c.frames / c.fps; const zs = []; for (let k = 0; k < best[1]; k++) { const i = best[0] + k; zs.push(tr[i % n][zk] + (i >= n ? stride : 0)); } return `${best[1]} frames (${(best[1] / c.fps).toFixed(2)} s) down, drift ${((Math.max(...zs) - Math.min(...zs)) * 100).toFixed(1)} cm`; };
  console.log(`${meta.name} ${c.id}: speed ${c.speed} m/s, stride ${(c.speed * c.frames / c.fps).toFixed(2)} m | heel ${span('hy', 'hz')} | toe ${span('ty', 'tz')}`);
  if (process.argv[3]) for (const x of tr) console.log(`  f${String(x.f).padStart(2)} heel y ${(x.hy * 100).toFixed(1).padStart(5)} z ${(x.hz * 100).toFixed(1).padStart(6)} | toe y ${(x.ty * 100).toFixed(1).padStart(5)} z ${(x.tz * 100).toFixed(1).padStart(6)}`);
}
