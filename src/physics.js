import { pip } from './core.js';

// What is solid and never moves: buildings, tree trunks, street furniture, metro piers. One set of questions for the
// cycle, the traffic and the people, so all three agree on where the walls are.
// W: the world (bld, trees, clutter, metro, meta), looked up when asked, since parts of it arrive later.
export function makeSolid(W) {
  const inBuilding = (x, z) => { for (const b of W.bld.grid.at(x, z)) { if (x < b.bb[0] || x > b.bb[2] || z < b.bb[1] || z > b.bb[3]) continue; if (pip(b.ring, x, z)) { let hole = false; for (const h of b.holes) if (pip(h, x, z)) { hole = true; break; } if (!hole) return true; } } return false; };
  // does a circle of radius rad at (x, z) touch something fixed? (a building is tested at the centre and at eight points on the rim)
  const RIM = []; for (let i = 0; i < 8; i++) RIM.push(Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4));
  const hit = (x, z, rad = 0.3, walls = true) => {
    if (walls) { if (inBuilding(x, z)) return true; if (rad > 0.12) for (let i = 0; i < 16; i += 2) if (inBuilding(x + RIM[i] * rad, z + RIM[i + 1] * rad)) return true; }
    if (W.trees) for (const t of W.trees.grid.at(x, z)) if (Math.hypot(t.x - x, t.z - z) < t.r + rad) return true;
    if (W.clutter && W.clutter.solids.hit(x, z, rad)) return true;
    if (W.metro) for (const p of W.metro.piers) if (Math.abs(p[0] - x) < 2 && Math.abs(p[1] - z) < 2 && Math.hypot(p[0] - x, p[1] - z) < 0.95 + rad) return true;
    return false;
  };
  // is a rectangle (centre, heading a as vehicles use it, half length and half width) clear of everything fixed?
  const boxFree = (x, z, a, hl, hw, rad = 0.12) => { const fx = Math.sin(a), fz = Math.cos(a), sx = fz, sz = -fx; const nl = Math.max(1, Math.ceil(hl / 0.55)), nw = Math.max(1, Math.ceil(hw / 0.45));
    for (let i = -nl; i <= nl; i++) for (let j = -nw; j <= nw; j++) { if (Math.abs(i) !== nl && Math.abs(j) !== nw && (i || j)) continue; const l = (i / nl) * hl, s = (j / nw) * hw; if (hit(x + fx * l + sx * s, z + fz * l + sz * s, rad)) return false; } return true; };
  return { inBuilding, hit, boxFree };
}

// The reach of a rectangle (heading a, half length hl, half width hw) along a unit direction (dx, dz)
export const reach = (a, hl, hw, dx, dz) => Math.abs(Math.sin(a) * dx + Math.cos(a) * dz) * hl + Math.abs(Math.cos(a) * dx - Math.sin(a) * dz) * hw;
