// node pipeline/people/tracks.mjs <anim.fbx> <regex>   prints matching tracks in full
import { loadFBX } from './fbx_node.mjs';
const root = loadFBX(process.argv[2]); const re = new RegExp(process.argv[3]);
const clip = root.animations[0]; console.log('dur', clip.duration, 'tracks', clip.tracks.length);
console.log('names', [...new Set(clip.tracks.map((t) => t.name.split('.')[0]))].join(' '));
for (const t of clip.tracks) if (re.test(t.name)) { const n = t.getValueSize(); console.log(t.name, t.times.length); for (let i = 0; i < t.times.length; i += Math.max(1, Math.floor(t.times.length / 12))) console.log('  ', t.times[i].toFixed(3), [...t.values.slice(i * n, i * n + n)].map((v) => v.toFixed(2)).join(' ')); }
