// Test helper for the riding suit, for people_test.html (not loaded by the site). In that page's console:
//   const S = await import('/dev_suit.js?' + Date.now()); await S.suit([[2.2, 1.25, 0.9, 0, 0.95, 0.05], [-1.2, 1.5, -2.3, 0, 1, 0.1]], { kind: 'motorbike', pose: 'moto' })
// puts the suited rider on a vehicle, draws him from each camera [x, y, z, lookAtX, lookAtY, lookAtZ, fov] and lays the pictures over the page side by side.
export async function suit(views, { kind = 'motorbike', pose = 'moto', helm = 17, cols = 2, i = -1, lean = 0, color = 0x1c1c1e, off = [0, 0, 0], w = 800 } = {}) {
  await window.__t.ready; const t = window.__t, c = t.crowd, n = i >= 0 ? i : c.avatars.indexOf(c.suited);
  t.show('seat', { kind, dist: 2, lean, color, people: [{ i: n, pose, helm, off }] });
  const src = t.renderer.domElement, h = Math.round((w * src.height) / src.width), rows = Math.ceil(views.length / cols), out = document.createElement('canvas'); out.width = cols * w; out.height = rows * h; const g = out.getContext('2d');
  views.forEach((v, k) => { t.cam(v[0], v[1], v[2], v[3], v[4], v[5], v[6] || 40); t.step(1, 0); g.drawImage(src, (k % cols) * w, Math.floor(k / cols) * h, w, h); });
  let el = document.getElementById('__shot'); if (el) el.remove(); out.id = '__shot'; out.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;object-fit:contain;background:#111;z-index:99999'; document.body.appendChild(out); window.__sheet = out;
  return [out.width, out.height, n];
}
export function save(c, name, q = 0.92) { return new Promise((ok) => c.toBlob((b) => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; document.body.appendChild(a); a.click(); a.remove(); ok(b.size); }, 'image/jpeg', q)); }
