// Minimal glTF 2.0 reader: enough for Poly Haven model packages (external .bin, no Draco, no sparse accessors).
import fs from 'node:fs'; import path from 'node:path';

const CT = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

export function readGltf(file) {
  const dir = path.dirname(file); const g = JSON.parse(fs.readFileSync(file, 'utf8'));
  const bufs = g.buffers.map((b) => { if (!b.uri || b.uri.startsWith('data:') || b.uri.includes('..') || path.isAbsolute(b.uri)) throw new Error('unsupported buffer uri'); return fs.readFileSync(path.join(dir, b.uri)); });
  const acc = (i) => {
    const a = g.accessors[i], bv = g.bufferViews[a.bufferView], T = CT[a.componentType], n = NC[a.type], buf = bufs[bv.buffer];
    const off = buf.byteOffset + (bv.byteOffset || 0) + (a.byteOffset || 0), stride = bv.byteStride || 0, bytes = T.BYTES_PER_ELEMENT * n;
    let out;
    if (!stride || stride === bytes) { out = new T(a.count * n); Buffer.from(out.buffer).set(buf.subarray(off - buf.byteOffset, off - buf.byteOffset + a.count * bytes)); }
    else { out = new T(a.count * n); const dv = new DataView(buf.buffer, off, (a.count - 1) * stride + bytes); const rd = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[a.componentType]; for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) out[k * n + c] = dv[rd](k * stride + c * T.BYTES_PER_ELEMENT, true); }
    if (a.normalized && T !== Float32Array) { const f = new Float32Array(out.length), d = T === Uint8Array ? 255 : T === Uint16Array ? 65535 : T === Int8Array ? 127 : 32767; for (let k = 0; k < out.length; k++) f[k] = out[k] / d; return f; }
    return out;
  };
  const img = (ti) => { if (ti == null) return null; const t = g.textures[ti.index]; const im = g.images[t.source]; if (!im.uri || im.uri.includes('..') || path.isAbsolute(im.uri)) return null; return path.join(dir, decodeURIComponent(im.uri)); };
  const materials = (g.materials || []).map((m) => ({ name: m.name || '', alpha: m.alphaMode || 'OPAQUE', color: img(m.pbrMetallicRoughness?.baseColorTexture), normal: img(m.normalTexture), arm: img(m.pbrMetallicRoughness?.metallicRoughnessTexture) }));
  // every mesh node, with its primitives in node-local space (translation kept separately)
  const nodes = [];
  (g.nodes || []).forEach((nd) => {
    if (nd.mesh == null) return; const mesh = g.meshes[nd.mesh];
    const prims = mesh.primitives.filter((p) => (p.mode ?? 4) === 4).map((p) => {
      const position = acc(p.attributes.POSITION), normal = p.attributes.NORMAL != null ? acc(p.attributes.NORMAL) : null, uv = p.attributes.TEXCOORD_0 != null ? acc(p.attributes.TEXCOORD_0) : null;
      let index = p.indices != null ? acc(p.indices) : null; if (!index) { index = new Uint32Array(position.length / 3); for (let k = 0; k < index.length; k++) index[k] = k; } else if (!(index instanceof Uint32Array)) index = Uint32Array.from(index);
      return { material: materials[p.material], position: Float32Array.from(position), normal: normal && Float32Array.from(normal), uv: uv && Float32Array.from(uv), index };
    });
    nodes.push({ name: nd.name || mesh.name || '', translation: nd.translation || [0, 0, 0], rotation: nd.rotation || null, scale: nd.scale || null, prims });
  });
  return { nodes, materials };
}
