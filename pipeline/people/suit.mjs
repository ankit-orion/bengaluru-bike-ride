// Riding gear for the one avatar the player's motorcycle rider uses (config.mjs: `suit: true`): a full-face helmet with a
// visor, and the hard parts of a leather riding suit that a shader cannot fake because they change the outline: knee and
// shin armour, elbow and shoulder pads, the gauntlet cuffs of the gloves and the shafts of the boots.
//
// Everything is made here in code, in the model's own bind pose (metres, y up, facing +z, the model's left on +x), and
// each piece rides rigidly on one bone. The pads and cuffs are shells that follow the avatar's own surface: rays are
// cast outwards from the bone through the clothes, and the shell sits a few millimetres outside where they come out.
// The leather itself (the jacket and trousers going black, seams, the zip, the gloves) is drawn by src/people.js on the
// avatar's own body, from the joint positions written to `meta.suit`.
//
// A part is { bone, kind, pos, nrm, idx } with kind one of KIND below; src/people.js shades each kind differently and
// shows none of them on anybody who is not wearing the suit.
export const KIND = { shell: 4, visor: 5, trim: 6, leather: 7, armour: 8 };
// the byte each kind is stored as beside the normal (aOp in the shader is this / 127)
export const KIND_BYTE = { 4: -70, 5: -80, 6: -90, 7: -100, 8: -110 };

const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---------- the helmet ----------
// A retro full-face helmet: a round shell that comes down over the jaw to a chin bar, a wide eye port closed by a dark
// visor, a rubber edge round the bottom and a padded ring closing the opening round the neck. Built round the eyes
// (eye: the midpoint of the eye bones; k: head size against the male model's), in metres. The shell is a stack of
// rings; two of them follow the top and bottom edge of the visor, so its outline is a clean curve and not a staircase.
export function buildFullFace(eye, k, far = false) {
  const u = 0.01 * k, C = [eye[0], eye[1] + 1.2 * u, eye[2] - 6.2 * u], RX = 12.3 * u, RT = 14.2 * u, RF = 15.3 * u, RB = 15.3 * u, H = 15.4 * u; // half width, height above the centre, depth in front and behind, depth below
  const YC = eye[1] - 0.3 * u, VU = 4.6 * u, VL = 4.4 * u, PV = 1.18; // visor: the height of its middle line, how far it reaches above and below, and its half angle round the head (radians)
  // the outline at height y (from the centre), going round by angle ph (0 is straight ahead)
  const at = (y, ph) => { const s = Math.sin(ph), c = Math.cos(ph); let a, f, b;
    if (y >= 0) { const q = Math.sqrt(Math.max(0, 1 - (y / RT) * (y / RT))); a = RX * q; f = RF * Math.pow(q, 0.92); b = RB * q; }
    else { const d = Math.min(1, -y / H); a = RX * (1 - 0.13 * Math.pow(d, 2.2)); b = RB * (1 - 0.3 * Math.pow(d, 2.0)); f = RF * (1 + 0.035 * Math.sin(Math.PI * Math.pow(d, 0.75)) - 0.1 * Math.pow(d, 3)); }
    const e = 2.35, r = 1 / Math.pow(Math.pow(Math.abs(s), e) + Math.pow(Math.abs(c), e), 1 / e); // a little squarer than an ellipse, as a helmet is from above
    return [C[0] + a * s * r, C[1] + y, C[2] + (c > 0 ? f : b) * c * r]; };
  const w = (ph) => { const t = Math.min(1, Math.abs(ph) / PV); return Math.sqrt(Math.max(0, 1 - Math.pow(t, 3.2))); }; // how open the eye port is at this angle (1 in the middle, 0 at its ends)
  const yc = YC - C[1];
  // the height of ring j at angle ph: fixed rings over the crown and down the chin bar, and three that follow the visor
  const top = far ? [0.5, 0.82] : [0.3, 0.55, 0.76, 0.9, 0.97], low = far ? [0.5, 1] : [0.3, 0.62, 0.86, 1];
  const rings = []; for (const t of top) rings.push({ y: (ph) => { const yu = yc + VU * w(ph) + 0.1 * u; return yu + (RT - yu) * Math.cos((t * Math.PI) / 2); }, kind: KIND.shell });
  rings.push({ y: (ph) => yc + VU * w(ph), edge: 1 }); if (!far) rings.push({ y: (ph) => yc + (VU - VL) * 0.5 * w(ph), mid: 1 }); rings.push({ y: (ph) => yc - VL * w(ph), edge: 1 });
  for (const t of low) rings.push({ y: (ph) => { const yl = yc - VL * w(ph); return yl + (-H - yl) * t; } });
  const N = far ? 12 : 40, pos = [], nrm = [], parts = { [KIND.shell]: [], [KIND.visor]: [], [KIND.trim]: [] };
  const P = (j, i) => { const ph = ((i % N) / N) * 2 * Math.PI, a = ph > Math.PI ? ph - 2 * Math.PI : ph; return at(rings[j].y(a), a); };
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  // the surface normal at ring j, column i: from the shell's own shape (not the visor-following rings, which bunch up at the sides)
  const normalAt = (p) => { const y = p[1] - C[1], ph = Math.atan2(p[0] - C[0], (p[2] - C[2])), e = 0.004, a = at(Math.min(RT * 0.999, y + e), ph), b = at(Math.max(-H, y - e), ph), c1 = at(y, ph + 0.03), c0 = at(y, ph - 0.03); let n = unit(cross(sub(c1, c0), sub(a, b))); if (n[0] * (p[0] - C[0]) + n[1] * (p[1] - C[1]) * 0.3 + n[2] * (p[2] - C[2]) < 0) n = [-n[0], -n[1], -n[2]]; return n; };
  const V = (p, n) => { pos.push(p[0], p[1], p[2]); nrm.push(n[0], n[1], n[2]); return pos.length / 3 - 1; };
  // crown
  const apex = V(at(RT, 0), [0, 1, 0]); const grid = rings.map((r, j) => { const row = []; for (let i = 0; i < N; i++) { const p = P(j, i); row.push(V(p, normalAt(p))); } return row; });
  for (let i = 0; i < N; i++) parts[KIND.shell].push(apex, grid[0][i], grid[0][(i + 1) % N]);
  const jv0 = rings.findIndex((r) => r.edge), jv1 = rings.length - 1 - [...rings].reverse().findIndex((r) => r.edge);
  // the visor has vertices of its own (it is shaded differently right up to its edge), pushed out a hair so it sits proud of the port
  const vis = []; for (let j = jv0; j <= jv1; j++) { const row = []; for (let i = 0; i < N; i++) { const p = P(j, i), n = normalAt(p); row.push(V([p[0] + n[0] * 0.0015, p[1] + n[1] * 0.0015, p[2] + n[2] * 0.0015], n)); } vis.push(row); }
  for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < N; i++) { const i1 = (i + 1) % N, pa = ((i + 0.5) / N) * 2 * Math.PI, a = pa > Math.PI ? pa - 2 * Math.PI : pa; const inV = j >= jv0 && j < jv1 && Math.abs(a) < PV;
    const g = inV ? vis : grid, o = inV ? jv0 : 0, A = g[j - o][i], B = g[j - o][i1], Cc = g[j + 1 - o][i1], D = g[j + 1 - o][i]; if (!inV && j >= jv0 && j < jv1) continue; // beside the visor the rings run together: nothing to draw
    parts[inV ? KIND.visor : KIND.shell].push(A, D, Cc, A, Cc, B); }
  if (!far) {
    // rubber edge round the eye port: a thin raised bead along the two visor rings
    for (const j of [jv0, jv1]) { const up = j === jv0 ? 1 : -1; for (let i = 0; i < N; i++) { const i1 = (i + 1) % N, pa = ((i + 0.5) / N) * 2 * Math.PI, a = pa > Math.PI ? pa - 2 * Math.PI : pa; if (Math.abs(a) > PV + 0.08) continue;
      const mk = (ii) => { const p = P(j, ii), n = normalAt(p); return [V([p[0] + n[0] * 0.0032, p[1] + n[1] * 0.0032 + up * 0.0045, p[2] + n[2] * 0.0032], unit([n[0], n[1] + up * 0.8, n[2]])), V([p[0] + n[0] * 0.0032, p[1] + n[1] * 0.0032 - up * 0.001, p[2] + n[2] * 0.0032], n), V([p[0] - n[0] * 0.002, p[1] + up * 0.0052, p[2] - n[2] * 0.002], [0, up, 0])]; };
      const a0 = mk(i), a1 = mk(i1), q = (x, y, z, wv) => parts[KIND.trim].push(x, y, z, x, z, wv, x, z, y, x, wv, z); q(a0[1], a0[0], a1[0], a1[1]); q(a0[0], a0[2], a1[2], a1[0]); } } // (drawn from both sides)
    // the visor's pivots: a small round cover on each side, just behind the end of the port
    for (const sd of [1, -1]) { const ph = sd * (PV + 0.2), c = at(yc, ph), n = normalAt(c), t1 = unit(cross(n, [0, 1, 0])), t2 = cross(n, t1), r = 1.25 * u, ring = [], lift = 0.004; const mid = V([c[0] + n[0] * lift, c[1] + n[1] * lift, c[2] + n[2] * lift], n);
      for (let s = 0; s < 10; s++) { const an = (s / 10) * 2 * Math.PI, dx = Math.cos(an) * r, dy = Math.sin(an) * r, e = [t1[0] * dx + t2[0] * dy, t1[1] * dx + t2[1] * dy, t1[2] * dx + t2[2] * dy]; ring.push([V([c[0] + e[0] + n[0] * lift * 0.8, c[1] + e[1] + n[1] * lift * 0.8, c[2] + e[2] + n[2] * lift * 0.8], unit([n[0] + e[0] * 25, n[1] + e[1] * 25, n[2] + e[2] * 25])), V([c[0] + e[0] * 1.12 - n[0] * 0.002, c[1] + e[1] * 1.12 - n[1] * 0.002, c[2] + e[2] * 1.12 - n[2] * 0.002], unit(e))]); }
      for (let s = 0; s < 10; s++) { const a = ring[s], b = ring[(s + 1) % 10]; parts[KIND.trim].push(mid, b[0], a[0], a[0], b[0], b[1], a[0], b[1], a[1], mid, a[0], b[0], a[0], b[1], b[0], a[0], a[1], b[1]); } }
  }
  // the bottom: a rolled rubber edge, then the padding that closes the opening round the neck
  { const jb = rings.length - 1, NK = 6.9 * u, rows = far ? [[0, -0.5, 1], [0.3, -0.2, 0.6]] : [[0, 0, 1], [0.0, -0.75, 0.6], [0.45 , -1.1, 0], [1.4, -0.7, -0.6], [1, 0.4, -1]]; // [how far in towards the neck, metres down (in u), normal's turn]
    let prev = grid[jb]; rows.forEach((rw, ri) => { if (!ri) return; const last = ri === rows.length - 1, row = []; for (let i = 0; i < N; i++) { const p = P(jb, i), dx = p[0] - C[0], dz = p[2] - (C[2] - 1.0 * u), l = Math.hypot(dx, dz) || 1, inw = last ? Math.max(0, l - NK) : rw[0] * u; const q = [p[0] - (dx / l) * inw, p[1] + rw[1] * u, p[2] - (dz / l) * inw]; row.push(V(q, unit([(dx / l) * rw[2], -1 + Math.abs(rw[2]) * 0.6, (dz / l) * rw[2]]))); }
      for (let i = 0; i < N; i++) { const i1 = (i + 1) % N; parts[KIND.trim].push(prev[i], row[i], row[i1], prev[i], row[i1], prev[i1]); } prev = row; });
    // (the first row of trim shares the shell's last ring, whose normals face outwards: close enough for a 7 mm bead)
  }
  return { c: C, r: [RX, (RT + H) / 2, (RF + RB) / 2], cy: C[1] + (RT - H) / 2, pos, nrm, parts };
}

// ---------- shells that follow the body ----------
// tris: the avatar's own triangles as [ax, ay, az, bx, by, bz, cx, cy, cz, ...] (bind pose, metres), already narrowed to the limb in question.
function rayFar(tris, o, d, rmax) { let best = -1; const E = 1e-9;
  for (let i = 0; i < tris.length; i += 9) { const ax = tris[i], ay = tris[i + 1], az = tris[i + 2], e1x = tris[i + 3] - ax, e1y = tris[i + 4] - ay, e1z = tris[i + 5] - az, e2x = tris[i + 6] - ax, e2y = tris[i + 7] - ay, e2z = tris[i + 8] - az;
    const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x, det = e1x * px + e1y * py + e1z * pz; if (det > -E && det < E) continue; const inv = 1 / det, tx = o[0] - ax, ty = o[1] - ay, tz = o[2] - az, uu = (tx * px + ty * py + tz * pz) * inv; if (uu < 0 || uu > 1) continue;
    const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x, vv = (d[0] * qx + d[1] * qy + d[2] * qz) * inv; if (vv < 0 || uu + vv > 1) continue; const t = (e2x * qx + e2y * qy + e2z * qz) * inv; if (t > 0.004 && t < rmax && t > best) best = t; }
  return best; }
// A shell over the limb whose bone runs from A to B. t0..t1: the stretch of the bone it covers (0 at A, 1 at B, may run past
// either end). ref: the direction its middle faces; half: half its width in degrees round the limb (180: all the way round).
// thick(u, v): metres above the surface at u (0..1 along) and v (0..1 round); where that is below zero the shell is under the
// clothes, which is how a pad gets a rounded outline. lipU: which ends (u = 0 and/or 1) are an open edge with a rim.
function shell(tris, A, B, { t0, t1, ref, half, nT, nA, thick, rmax, lipU = [], fallback = 0.05 }) {
  const ax = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], L = Math.hypot(ax[0], ax[1], ax[2]), d = [ax[0] / L, ax[1] / L, ax[2] / L]; const dr = ref[0] * d[0] + ref[1] * d[1] + ref[2] * d[2]; let e1 = [ref[0] - d[0] * dr, ref[1] - d[1] * dr, ref[2] - d[2] * dr]; const l1 = Math.hypot(e1[0], e1[1], e1[2]); e1 = [e1[0] / l1, e1[1] / l1, e1[2] / l1]; const e2 = [d[1] * e1[2] - d[2] * e1[1], d[2] * e1[0] - d[0] * e1[2], d[0] * e1[1] - d[1] * e1[0]];
  const ring = half >= 180, cols = ring ? nA : nA + 1, rad = [], dirs = [], orgs = [];
  for (let i = 0; i <= nT; i++) { const t = t0 + ((t1 - t0) * i) / nT, o = [A[0] + ax[0] * t, A[1] + ax[1] * t, A[2] + ax[2] * t]; orgs.push(o); rad.push([]); dirs.push([]);
    for (let j = 0; j < cols; j++) { const an = ((ring ? j / nA : j / nA - 0.5) * 2 * half * Math.PI) / 180, c = Math.cos(an), s = Math.sin(an), dir = [e1[0] * c + e2[0] * s, e1[1] * c + e2[1] * s, e1[2] * c + e2[2] * s]; dirs[i].push(dir); rad[i].push(rayFar(tris, o, dir, rmax)); } }
  // holes (a ray that found nothing) take their neighbours' value; then the whole thing is smoothed a little, since a pad is stiff and does not follow every fold
  const each = (f) => { for (let i = 0; i <= nT; i++) for (let j = 0; j < cols; j++) f(i, j); };
  const around = (g, i, j, diag) => { let sum = 0, n = 0; for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) { if ((!di && !dj) || (!diag && di && dj)) continue; const a = i + di; let b = j + dj; if (a < 0 || a > nT) continue; if (ring) b = (b + cols) % cols; else if (b < 0 || b >= cols) continue; if (g[a][b] >= 0) { sum += g[a][b]; n++; } } return n ? sum / n : -1; };
  let miss = 0; each((i, j) => { if (rad[i][j] < 0) miss++; });
  for (let pass = 0; pass < 12; pass++) { const prev = rad.map((r) => r.slice()); let left = 0; each((i, j) => { if (prev[i][j] < 0) { rad[i][j] = around(prev, i, j, true); if (rad[i][j] < 0) left++; } }); if (!left) break; }
  each((i, j) => { if (rad[i][j] < 0) rad[i][j] = fallback; });
  for (let pass = 0; pass < 2; pass++) { const prev = rad.map((r) => r.slice()); each((i, j) => { rad[i][j] = Math.max(prev[i][j], prev[i][j] * 0.5 + around(prev, i, j, false) * 0.5); }); } // only ever outwards: the shell must not sink into the limb
  const pos = [], nrm = [], idx = [], id = [], pt = (i, j, extra = 0) => { const jj = ring ? j % cols : j, r = rad[i][jj] + thick(i / nT, ring ? jj / nA : jj / nA) + extra, o = orgs[i], dd = dirs[i][jj]; return [o[0] + dd[0] * r, o[1] + dd[1] * r, o[2] + dd[2] * r]; };
  const grid = []; for (let i = 0; i <= nT; i++) { grid.push([]); for (let j = 0; j < cols; j++) grid[i].push(pt(i, j)); }
  const G = (i, j) => grid[Math.min(nT, Math.max(0, i))][ring ? (j + cols) % cols : Math.min(cols - 1, Math.max(0, j))];
  for (let i = 0; i <= nT; i++) { id.push([]); for (let j = 0; j < cols; j++) { const a = G(i + 1, j), b = G(i - 1, j), c = G(i, j + 1), e = G(i, j - 1), tu = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], tv = [c[0] - e[0], c[1] - e[1], c[2] - e[2]]; let n = [tu[1] * tv[2] - tu[2] * tv[1], tu[2] * tv[0] - tu[0] * tv[2], tu[0] * tv[1] - tu[1] * tv[0]]; const dd = dirs[i][j]; if (n[0] * dd[0] + n[1] * dd[1] + n[2] * dd[2] < 0) n = [-n[0], -n[1], -n[2]]; const l = Math.hypot(n[0], n[1], n[2]) || 1; const p = grid[i][j]; pos.push(p[0], p[1], p[2]); nrm.push(n[0] / l, n[1] / l, n[2] / l); id[i].push(pos.length / 3 - 1); } }
  // which way round the triangles go: so that they face outwards
  const flip = (() => { const a = grid[0][0], b = grid[1][0], c = grid[0][1], n = [(b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])], dd = dirs[0][0]; return n[0] * dd[0] + n[1] * dd[1] + n[2] * dd[2] < 0; })();
  const quad = (a, b, c, e) => { if (flip) idx.push(a, c, b, a, e, c); else idx.push(a, b, c, a, c, e); };
  const nj = ring ? cols : cols - 1; for (let i = 0; i < nT; i++) for (let j = 0; j < nj; j++) { const j1 = ring ? (j + 1) % cols : j + 1; quad(id[i][j], id[i + 1][j], id[i + 1][j1], id[i][j1]); }
  // an open end: the rim turns in to the surface underneath
  for (const end of lipU) { const i = end ? nT : 0, sgn = end ? 1 : -1, nrmE = [d[0] * sgn, d[1] * sgn, d[2] * sgn], out = [], inn = []; for (let j = 0; j < cols; j++) { const p = grid[i][j], q = pt(i, j, -thick(end, ring ? j / nA : j / nA) - 0.006); pos.push(p[0], p[1], p[2]); nrm.push(...nrmE); out.push(pos.length / 3 - 1); pos.push(q[0], q[1], q[2]); nrm.push(...nrmE); inn.push(pos.length / 3 - 1); }
    for (let j = 0; j < nj; j++) { const j1 = ring ? (j + 1) % cols : j + 1; idx.push(out[j], inn[j], inn[j1], out[j], inn[j1], out[j1], out[j], inn[j1], inn[j], out[j], out[j1], inn[j1]); } } // drawn from both sides
  return { pos, nrm, idx, miss };
}

// buildSuit({ J, trisOf, eye, k }) -> { parts, joints, helmet, log }
// J(name): a joint's place in the bind pose (metres); trisOf(regexp): the body's triangles whose three corners all belong mostly to bones matching it.
export function buildSuit({ J, trisOf, eye, k }) {
  const parts = [], log = [], add = (bone, kind, m, far = false) => { if (m.idx.length) parts.push({ bone, kind, pos: m.pos, nrm: m.nrm, idx: m.idx, far }); };
  const hel = buildFullFace(eye, k), helFar = buildFullFace(eye, k, true);
  for (const kd of Object.keys(hel.parts)) add('Bip01_Head', +kd, { pos: hel.pos, nrm: hel.nrm, idx: hel.parts[kd] });
  for (const kd of Object.keys(helFar.parts)) add('Bip01_Head', +kd, { pos: helFar.pos, nrm: helFar.nrm, idx: helFar.parts[kd] }, true);
  const pad = (e = 2.6) => (T, sink = 0.004) => (u, v) => T * sm(0, 0.42, 1 - Math.pow(Math.abs(2 * u - 1), e) - Math.pow(Math.abs(2 * v - 1), e)) - sink * (1 - sm(0, 0.12, 1 - Math.pow(Math.abs(2 * u - 1), e) - Math.pow(Math.abs(2 * v - 1), e)));
  const chest = J('Bip01_Spine2');
  for (const s of ['L', 'R']) { const sg = s === 'L' ? 1 : -1, B = (n) => `Bip01_${s}_${n}`;
    const hip = J(B('Thigh')), knee = J(B('Calf')), ankle = J(B('Foot')), sh = J(B('UpperArm')), el = J(B('Forearm')), wr = J(B('Hand'));
    const leg = trisOf(new RegExp(`_${s}_(Thigh|Calf|Foot|Toe)`)), arm = trisOf(new RegExp(`_${s}_(UpperArm|Forearm|Hand|Finger)`)), shoulder = trisOf(new RegExp(`_${s}_(UpperArm|Clavicle|Forearm)|Spine2|Neck`));
    // knee and shin armour: a hard cup over the kneecap that runs a hand's width down the shin
    { const m = shell(leg, knee, ankle, { t0: -0.1, t1: 0.36, ref: [sg * 0.18, 0, 1], half: 66, nT: 12, nA: 10, thick: pad()(0.013), rmax: 0.14 }); add(B('Calf'), KIND.armour, m); log.push(`${s} knee miss ${m.miss}`); }
    // boot: the shaft, from above the ankle to mid calf, with an open top
    { const m = shell(leg, knee, ankle, { t0: 0.5, t1: 0.97, ref: [0, 0, 1], half: 180, nT: 5, nA: 16, thick: (u) => 0.011 - 0.004 * u, rmax: 0.14, lipU: [0] }); add(B('Calf'), KIND.leather, m); log.push(`${s} boot miss ${m.miss}`); }
    // elbow: a leather-covered pad over the point of the elbow and the top of the forearm
    { const m = shell(arm, el, wr, { t0: -0.2, t1: 0.36, ref: [sg * 0.35, -0.1, -1], half: 62, nT: 9, nA: 8, thick: pad()(0.009), rmax: 0.1 }); add(B('Forearm'), KIND.leather, m); log.push(`${s} elbow miss ${m.miss}`); }
    // glove: the gauntlet cuff over the end of the sleeve, flared and open towards the elbow
    { const m = shell(arm, el, wr, { t0: 0.6, t1: 1.02, ref: [0, 0, -1], half: 180, nT: 5, nA: 14, thick: (u) => 0.012 - 0.008 * u, rmax: 0.1, lipU: [0] }); add(B('Forearm'), KIND.leather, m); log.push(`${s} cuff miss ${m.miss}`); }
    // shoulder: a pad over the point of the shoulder and down the outside of the upper arm
    { const out = [sh[0] - chest[0], sh[1] - chest[1] + 0.12, sh[2] - chest[2]]; const m = shell(shoulder, sh, el, { t0: -0.2, t1: 0.5, ref: out, half: 70, nT: 10, nA: 9, thick: pad()(0.011), rmax: 0.13 }); add(B('UpperArm'), KIND.leather, m); log.push(`${s} shoulder miss ${m.miss}`); }
  }
  const names = ['Bip01_L_UpperArm', 'Bip01_L_Forearm', 'Bip01_L_Hand', 'Bip01_L_Finger2', 'Bip01_L_Thigh', 'Bip01_L_Calf', 'Bip01_L_Foot', 'Bip01_L_Toe0', 'Bip01_Neck', 'Bip01_Spine2', 'Bip01_Pelvis', 'Bip01_Head'];
  return { parts, joints: names.map((n) => J(n).map((x) => +x.toFixed(4))), helmet: { c: [hel.c[0], hel.cy, hel.c[2]].map((x) => +x.toFixed(4)), r: hel.r.map((x) => +x.toFixed(4)) }, log: log.join(', ') };
}
