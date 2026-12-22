// Picture in/out through ffmpeg, and a small orthographic triangle rasteriser with a depth buffer.
// It is what turns the scanned leaves into leaf-cluster cards and far-away stand-ins without Blender.
import { execFileSync } from 'node:child_process';

export function loadImage(file, size, gray = false) {
  const ch = gray ? 1 : 3;
  const data = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `scale=${size}:${size}:flags=area`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', gray ? 'gray' : 'rgb24', '-'], { maxBuffer: size * size * ch + 65536 });
  if (data.length !== size * size * ch) throw new Error('unexpected picture size from ' + file);
  return { w: size, h: size, ch, data: new Uint8Array(data.buffer, data.byteOffset, data.length) };
}
export function saveImage(file, w, h, data, { gray = false, quality = 3, scale = 0 } = {}) {
  const args = ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', gray ? 'gray' : 'rgb24', '-s', `${w}x${h}`, '-i', '-'];
  if (scale) args.push('-vf', `scale=${scale}:${scale}:flags=area`);
  if (/\.jpe?g$/.test(file)) args.push('-q:v', String(quality), '-pix_fmt', gray ? 'gray' : 'yuvj420p');
  args.push('-frames:v', '1', '-update', '1', file);
  execFileSync('ffmpeg', args, { input: Buffer.from(data.buffer, data.byteOffset, data.length) });
}

// A view looks down -ez from far away; ex is right, ey is up. Half-sizes hx, hy are in world units.
export class Target {
  constructor(w, h) { this.w = w; this.h = h; this.rgb = new Uint8Array(w * h * 3); this.cov = new Uint8Array(w * h); this.depth = new Float32Array(w * h).fill(-Infinity); this.nrm = new Float32Array(w * h * 3); }
}

// prim: { position, normal, uv (glTF convention, v down), index }, tex: {w,h,data rgb}, alpha: {w,h,data gray} or null.
// triFilter(i) may skip triangles; tint multiplies the colour.
export function drawPrim(T, view, prim, tex, alpha, { tris = null, cutoff = 110, shade = null } = {}) {
  const { c, ex, ey, ez, hx, hy } = view, W = T.w, H = T.h, P = prim.position, N = prim.normal, UV = prim.uv, I = prim.index;
  const kx = W / (2 * hx), ky = H / (2 * hy);
  const n = tris ? tris.length : I.length / 3;
  for (let q = 0; q < n; q++) {
    const t = tris ? tris[q] : q, ia = I[t * 3], ib = I[t * 3 + 1], ic = I[t * 3 + 2];
    const ax = P[ia * 3] - c[0], ay = P[ia * 3 + 1] - c[1], az = P[ia * 3 + 2] - c[2], bx = P[ib * 3] - c[0], by = P[ib * 3 + 1] - c[1], bz = P[ib * 3 + 2] - c[2], cx = P[ic * 3] - c[0], cy = P[ic * 3 + 1] - c[1], cz = P[ic * 3 + 2] - c[2];
    const x0 = (ax * ex[0] + ay * ex[1] + az * ex[2] + hx) * kx, y0 = (hy - (ax * ey[0] + ay * ey[1] + az * ey[2])) * ky, z0 = ax * ez[0] + ay * ez[1] + az * ez[2];
    const x1 = (bx * ex[0] + by * ex[1] + bz * ex[2] + hx) * kx, y1 = (hy - (bx * ey[0] + by * ey[1] + bz * ey[2])) * ky, z1 = bx * ez[0] + by * ez[1] + bz * ez[2];
    const x2 = (cx * ex[0] + cy * ex[1] + cz * ex[2] + hx) * kx, y2 = (hy - (cx * ey[0] + cy * ey[1] + cz * ey[2])) * ky, z2 = cx * ez[0] + cy * ez[1] + cz * ez[2];
    let minX = Math.max(0, Math.floor(Math.min(x0, x1, x2))), maxX = Math.min(W - 1, Math.ceil(Math.max(x0, x1, x2))), minY = Math.max(0, Math.floor(Math.min(y0, y1, y2))), maxY = Math.min(H - 1, Math.ceil(Math.max(y0, y1, y2)));
    if (minX > maxX || minY > maxY) continue;
    const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0); if (Math.abs(area) < 1e-9) continue; const inv = 1 / area;
    const u0 = UV[ia * 2], v0 = UV[ia * 2 + 1], u1 = UV[ib * 2], v1 = UV[ib * 2 + 1], u2 = UV[ic * 2], v2 = UV[ic * 2 + 1];
    for (let py = minY; py <= maxY; py++) for (let px = minX; px <= maxX; px++) {
      const sx = px + 0.5, sy = py + 0.5;
      const w0 = ((x1 - sx) * (y2 - sy) - (x2 - sx) * (y1 - sy)) * inv, w1 = ((x2 - sx) * (y0 - sy) - (x0 - sx) * (y2 - sy)) * inv, w2 = 1 - w0 - w1;
      if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;
      const z = w0 * z0 + w1 * z1 + w2 * z2, k = py * W + px; if (z <= T.depth[k]) continue;
      let u = w0 * u0 + w1 * u1 + w2 * u2, v = w0 * v0 + w1 * v1 + w2 * v2; u -= Math.floor(u); v -= Math.floor(v);
      if (alpha) { const a = alpha.data[Math.min(alpha.h - 1, Math.floor(v * alpha.h)) * alpha.w + Math.min(alpha.w - 1, Math.floor(u * alpha.w))]; if (a < cutoff) continue; }
      const ti = (Math.min(tex.h - 1, Math.floor(v * tex.h)) * tex.w + Math.min(tex.w - 1, Math.floor(u * tex.w))) * 3;
      T.depth[k] = z; T.cov[k] = 255; T.rgb[k * 3] = tex.data[ti]; T.rgb[k * 3 + 1] = tex.data[ti + 1]; T.rgb[k * 3 + 2] = tex.data[ti + 2];
      if (N) { T.nrm[k * 3] = w0 * N[ia * 3] + w1 * N[ib * 3] + w2 * N[ic * 3]; T.nrm[k * 3 + 1] = w0 * N[ia * 3 + 1] + w1 * N[ib * 3 + 1] + w2 * N[ic * 3 + 1]; T.nrm[k * 3 + 2] = w0 * N[ia * 3 + 2] + w1 * N[ib * 3 + 2] + w2 * N[ic * 3 + 2]; }
      if (shade) shade(k, t);
    }
  }
}

// Box-filter a supersampled target down by s. Colour is averaged over covered samples only, so edges do not darken.
export function downsample(T, s) {
  const w = T.w / s, h = T.h / s, rgb = new Uint8Array(w * h * 3), a = new Uint8Array(w * h), nrm = new Float32Array(w * h * 3), depth = new Float32Array(w * h).fill(-Infinity);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0, n = 0, nx = 0, ny = 0, nz = 0, d = 0;
    for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) { const k = (y * s + j) * T.w + x * s + i; if (!T.cov[k]) continue; n++; r += T.rgb[k * 3]; g += T.rgb[k * 3 + 1]; b += T.rgb[k * 3 + 2]; nx += T.nrm[k * 3]; ny += T.nrm[k * 3 + 1]; nz += T.nrm[k * 3 + 2]; d += T.depth[k]; }
    const k = y * w + x; a[k] = Math.round((n / (s * s)) * 255);
    if (n) { rgb[k * 3] = r / n; rgb[k * 3 + 1] = g / n; rgb[k * 3 + 2] = b / n; nrm[k * 3] = nx / n; nrm[k * 3 + 1] = ny / n; nrm[k * 3 + 2] = nz / n; depth[k] = d / n; }
  }
  return { w, h, rgb, a, nrm, depth };
}

// Spread colour (and normals) outward from covered texels so that filtering and mip levels never pull in the empty background.
export function dilate(img, passes, fill = null) {
  const { w, h, rgb, a, nrm } = img; let have = new Uint8Array(w * h); for (let k = 0; k < w * h; k++) have[k] = a[k] > 0 ? 1 : 0;
  for (let p = 0; p < passes; p++) {
    const next = have.slice(); let changed = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = y * w + x; if (have[k]) continue; let r = 0, g = 0, b = 0, nx = 0, ny = 0, nz = 0, n = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const xx = x + i, yy = y + j; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; const q = yy * w + xx; if (!have[q]) continue; n++; r += rgb[q * 3]; g += rgb[q * 3 + 1]; b += rgb[q * 3 + 2]; if (nrm) { nx += nrm[q * 3]; ny += nrm[q * 3 + 1]; nz += nrm[q * 3 + 2]; } }
      if (n) { rgb[k * 3] = r / n; rgb[k * 3 + 1] = g / n; rgb[k * 3 + 2] = b / n; if (nrm) { nrm[k * 3] = nx / n; nrm[k * 3 + 1] = ny / n; nrm[k * 3 + 2] = nz / n; } next[k] = 1; changed++; } }
    have = next; if (!changed) break;
  }
  // whatever is still empty takes the mean colour
  let r = 0, g = 0, b = 0, n = 0; for (let k = 0; k < w * h; k++) if (a[k] > 128) { r += rgb[k * 3]; g += rgb[k * 3 + 1]; b += rgb[k * 3 + 2]; n++; }
  const m = fill || (n ? [r / n, g / n, b / n] : [60, 80, 40]);
  for (let k = 0; k < w * h; k++) if (!have[k]) { rgb[k * 3] = m[0]; rgb[k * 3 + 1] = m[1]; rgb[k * 3 + 2] = m[2]; if (nrm) { nrm[k * 3] = 0; nrm[k * 3 + 1] = 0; nrm[k * 3 + 2] = 0; } }
  return m;
}
