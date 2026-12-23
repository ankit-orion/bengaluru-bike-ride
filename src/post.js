import { THREE } from './core.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

// Screen-space ambient occlusion: darkens creases and the ground under things, which is what makes
// objects look planted rather than pasted on. The scene is drawn once into an anti-aliased buffer with
// a depth texture; occlusion is worked out from depth alone, then blurred and multiplied in.
const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const AO_FRAG = /* glsl */`
precision highp float; varying vec2 vUv; uniform sampler2D tDepth; uniform mat4 uInvProj; uniform vec2 uPx; uniform vec2 uProj; uniform float uRadius, uIntensity;
vec3 viewPos(vec2 uv) { float d = texture2D(tDepth, uv).x; vec4 p = uInvProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
void main() {
  float d0 = texture2D(tDepth, vUv).x; if (d0 >= 0.99999) { gl_FragColor = vec4(1.0); return; }
  vec3 p = viewPos(vUv); float dist = -p.z; if (dist > 260.0) { gl_FragColor = vec4(1.0, dist, 0.0, 1.0); return; }
  // normal from the nearer neighbour on each axis, so edges do not smear
  vec3 l = viewPos(vUv - vec2(uPx.x, 0.0)), r = viewPos(vUv + vec2(uPx.x, 0.0)), u = viewPos(vUv + vec2(0.0, uPx.y)), dn = viewPos(vUv - vec2(0.0, uPx.y));
  vec3 dx = abs(r.z - p.z) < abs(p.z - l.z) ? r - p : p - l; vec3 dy = abs(u.z - p.z) < abs(p.z - dn.z) ? u - p : p - dn; vec3 n = normalize(cross(dx, dy));
  float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); float ang = noise * 6.2831853;
  vec2 rUv = min(uRadius * uProj * 0.5 / dist, vec2(0.09)); float r2 = uRadius * uRadius; float sum = 0.0; const int N = 11;
  for (int i = 0; i < N; i++) { float t = (float(i) + 0.5 + noise * 0.5) / float(N); float a = ang + float(i) * 2.3999632; vec2 o = vec2(cos(a), sin(a)) * t;
    vec3 q = viewPos(vUv + o * rUv); vec3 v = q - p; float vv = dot(v, v); float vn = dot(v, n) - 0.012 * dist - 0.01; float f = max(r2 - vv, 0.0); sum += f * f * f * max(vn / (vv + 0.01), 0.0); }
  float ao = max(0.0, 1.0 - uIntensity * 5.0 * sum / (float(N) * r2 * r2 * r2));
  ao = mix(ao, 1.0, smoothstep(140.0, 260.0, dist));
  gl_FragColor = vec4(ao, dist, 0.0, 1.0);
}`;
const OUT_FRAG = /* glsl */`
varying vec2 vUv; uniform sampler2D tColor, tAO; uniform vec2 uPx; uniform float uOn; uniform vec3 uGrade;
void main() {
  vec4 c = texture2D(tColor, vUv); vec2 a0 = texture2D(tAO, vUv).xy; float ao = 0.0, w = 0.0;
  for (int y = -2; y <= 1; y++) for (int x = -2; x <= 1; x++) { vec2 s = texture2D(tAO, vUv + (vec2(float(x), float(y)) + 0.5) * uPx).xy; float k = 1.0 / (0.02 + abs(s.y - a0.y) / (0.04 * a0.y + 0.02)); ao += s.x * k; w += k; }
  ao = mix(1.0, ao / w, uOn);
  // occlusion bites hardest in shade and is nearly invisible in direct sun, as in life
  float lum = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722)); ao = mix(ao, 1.0, smoothstep(0.6, 2.2, lum) * 0.6);
  gl_FragColor = vec4(c.rgb * ao, 1.0);
  #include <tonemapping_fragment>
  { vec3 g = gl_FragColor.rgb; float l = dot(g, vec3(0.2126, 0.7152, 0.0722)); g = mix(vec3(l), g, uGrade.x); g = mix(g, g * g * (3.0 - 2.0 * g), uGrade.y); g *= mix(vec3(0.985, 0.995, 1.03), vec3(1.035, 1.0, 0.955), smoothstep(0.05, 0.7, l)); vec2 q = vUv - 0.5; g *= 1.0 - uGrade.z * smoothstep(0.35, 0.95, dot(q, q) * 2.2); gl_FragColor.rgb = clamp(g, 0.0, 1.0); }
  #include <colorspace_fragment>
}`;

const ACC_FRAG = /* glsl */`
varying vec2 vUv; uniform sampler2D tCur, tHist; uniform vec2 uPx; uniform float uK;
void main() {
  vec3 c = texture2D(tCur, vUv).rgb; vec3 mn = c, mx = c;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec3 s = texture2D(tCur, vUv + vec2(float(x), float(y)) * uPx).rgb; mn = min(mn, s); mx = max(mx, s); }
  vec3 h = clamp(texture2D(tHist, vUv).rgb, mn, mx);
  gl_FragColor = vec4(mix(c, h, uK), 1.0);
}`;

export function makePost(renderer, scene, camera) {
  const size = new THREE.Vector2(); renderer.getDrawingBufferSize(size);
  const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(size.x, size.y, THREE.UnsignedIntType) });
  const aoRT = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const aoMat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: AO_FRAG, depthTest: false, depthWrite: false, toneMapped: false, uniforms: { tDepth: { value: rt.depthTexture }, uInvProj: { value: new THREE.Matrix4() }, uPx: { value: new THREE.Vector2() }, uProj: { value: new THREE.Vector2() }, uRadius: { value: 0.9 }, uIntensity: { value: 1.45 } } });
  const outMat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: OUT_FRAG, depthTest: false, depthWrite: false, uniforms: { tColor: { value: rt.texture }, tAO: { value: aoRT.texture }, uPx: { value: new THREE.Vector2() }, uOn: { value: 1 }, uGrade: { value: new THREE.Vector3(1.04, 0.42, 0.18) } } });
  // temporal smoothing, used only in the slow aerial opening: steadies sub-pixel shimmer on distant windows and roofs
  const mkAcc = () => new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, depthBuffer: false });
  let accA = mkAcc(), accB = mkAcc(), hasHist = false;
  const accMat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: ACC_FRAG, depthTest: false, depthWrite: false, toneMapped: false, uniforms: { tCur: { value: rt.texture }, tHist: { value: null }, uPx: { value: new THREE.Vector2() }, uK: { value: 0 } } });
  const quad = new FullScreenQuad(aoMat);
  const api = { enabled: true, smooth: 0, ao: aoMat.uniforms, out: outMat.uniforms,
    setSize() { renderer.getDrawingBufferSize(size); rt.setSize(size.x, size.y); aoRT.setSize(size.x, size.y); accA.setSize(size.x, size.y); accB.setSize(size.x, size.y); hasHist = false; },
    render() {
      if (!api.enabled) { renderer.setRenderTarget(null); renderer.render(scene, camera); return; }
      renderer.setRenderTarget(rt); renderer.render(scene, camera);
      aoMat.uniforms.uInvProj.value.copy(camera.projectionMatrixInverse); aoMat.uniforms.uPx.value.set(1 / size.x, 1 / size.y); aoMat.uniforms.uProj.value.set(camera.projectionMatrix.elements[0], camera.projectionMatrix.elements[5]); outMat.uniforms.uPx.value.set(1 / size.x, 1 / size.y);
      quad.material = aoMat; renderer.setRenderTarget(aoRT); quad.render(renderer);
      if (api.smooth > 0.01) {
        accMat.uniforms.tHist.value = accB.texture; accMat.uniforms.uK.value = hasHist ? api.smooth : 0; accMat.uniforms.uPx.value.set(1 / size.x, 1 / size.y);
        quad.material = accMat; renderer.setRenderTarget(accA); quad.render(renderer); outMat.uniforms.tColor.value = accA.texture; const t = accA; accA = accB; accB = t; hasHist = true;
      } else { outMat.uniforms.tColor.value = rt.texture; hasHist = false; }
      quad.material = outMat; renderer.setRenderTarget(null); quad.render(renderer);
    } };
  return api;
}
