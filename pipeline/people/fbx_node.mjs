// Parse an FBX file in Node with three's FBXLoader. Only geometry, skin, skeleton and animation
// are wanted, so the few browser things its texture loading touches are stubbed out.
import fs from 'node:fs';
const fakeImg = () => ({ addEventListener() {}, removeEventListener() {}, setAttribute() {}, style: {}, set src(v) {}, get src() { return ''; } });
globalThis.document ??= { createElementNS: () => fakeImg(), createElement: () => fakeImg() };
globalThis.Image ??= function () { return fakeImg(); };
globalThis.self ??= globalThis;
globalThis.window ??= globalThis;
const THREE = await import('three');
const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');
export { THREE };
export function loadFBX(file) {
  const buf = fs.readFileSync(file); const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const warn = console.warn; console.warn = () => {}; // the loader complains about every texture it cannot fetch
  try { return new FBXLoader().parse(ab, ''); } finally { console.warn = warn; }
}
