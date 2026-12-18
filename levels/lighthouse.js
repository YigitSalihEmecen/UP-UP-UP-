import * as THREE from 'three';
import { makeKit, toon, canvasTex, rng, GEO, FONT, mergeGeos, flock, dropper } from '../kit.js';
import { audioOut, play, bell as bellTone } from '../audio.js';
import { makeWind } from '../wind.js';
import { FX_LAYER } from '../post.js';

// A storm-light on a headland at night: a wet shelf where the swell breaks, a stratified cliff with the keeper's
// ladder and cut stair, the plateau with his cottage, then the whitewashed tower, its gallery and the lantern.
const C = {
  fog: '#0E1820', sky: '#0E1820', zenith: '#03060A', rock: '#FFFFFF', grass: '#3A4632', grassDry: '#5E5C40',
  white: '#D8D4C8', red: '#8A3A31', iron: '#2B3135', ironRed: '#5E2A24', rust: '#7A4A2E', copper: '#4F8C7A',
  wood: '#5B4636', woodDark: '#3A2C22', slate: '#2E343A', stone: '#6E6E68', lamp: '#FFCF8A', warm: '#FFB45E',
  moon: '#C9D8EF', foam: '#AFC0C8', deep: '#061117', shallow: '#173A3F',
};
const SEA = -1.4;
const TILE = 2.4;
const D = Math.PI / 180;
const clamp = THREE.MathUtils.clamp, sm = (a, b, v) => THREE.MathUtils.smoothstep(v, a, b);

// ---------- the swell: the same sums drive the sea shader, the boat, the buoy and the spray ----------
const WAVES = [[0.15, -1, 14, 0.3], [-0.4, -1, 8.5, 0.17], [0.6, -0.8, 5.2, 0.09], [-0.8, -0.6, 3.1, 0.05], [0.3, -0.95, 23, 0.38]]
  .map(([dx, dz, L, A]) => { const n = Math.hypot(dx, dz); return [dx / n, dz / n, L, A]; });
const SURGE_EVERY = 16, IMPACT = 4.6;
export function surge(t) {
  const p = ((t % SURGE_EVERY) + SURGE_EVERY) % SURGE_EVERY;
  if (p < 5) { const f = p / 5; return { z: 48 - 44 * f, a: 1.45 * f * f, p }; }
  if (p < 6.5) { const f = (p - 5) / 1.5; return { z: 4 - 3 * f, a: 1.45 * (1 - f) ** 1.5, p }; }
  return { z: 60, a: 0, p };
}
const impactEnv = p => (p > IMPACT && p < IMPACT + 3.4 ? Math.sin(Math.PI * (p - IMPACT) / 3.4) : 0);
export function waveH(x, z, t) {
  let h = 0;
  for (const [dx, dz, L, A] of WAVES) { const kk = 2 * Math.PI / L; h += A * Math.sin(kk * (dx * x + dz * z - Math.sqrt(9.8 / kk) * t)); }
  const s = surge(t), q = (z - s.z) / 3.5;
  return SEA + h + s.a * Math.exp(-((x / 16) ** 2)) * Math.exp(-q * q);
}
const GUST_EVERY = 13, GUST_AT = 6, GUST_LEN = 3.5;
export const gustAt = t => { const p = ((t % GUST_EVERY) + GUST_EVERY) % GUST_EVERY - GUST_AT; return p > 0 && p < GUST_LEN ? Math.sin(Math.PI * p / GUST_LEN) ** 2 : 0; };
const BEAM_PERIOD = 12;

// ---------- the cliff: one surface z = F(x, y), so mesh, holds and solids all agree ----------
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
function vn(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}
const BAND = 1.75, TOPY = 14.5;
const bandTop = (x, k) => (k <= 0 ? 0.2 : BAND * k + 0.32 * vn(x * 0.33, k * 5.1));
const bandAmp = (x, k) => 0.36 * clamp(vn(x * 0.45 + 11, k * 3.7) * 1.4 + 0.45, 0, 1);
function strata(x, y) {
  if (y < 0.2) return 0;
  let k = Math.max(1, Math.floor(y / BAND));
  while (k > 1 && y < bandTop(x, k - 1)) k--;
  while (y >= bandTop(x, k)) k++;
  const y0 = bandTop(x, k - 1), y1 = bandTop(x, k);
  return bandAmp(x, k) * ((y - y0) / (y1 - y0)) ** 1.6;
}
const CRACK_X = -1.8;
export function F(x, y) {
  let z = 5.25 - 0.045 * y + strata(x, y) + 0.14 * vn(x * 0.7, y * 0.7) + 0.05 * vn(x * 2.3 + 5, y * 2.3);
  z -= 0.12 * Math.max(0, Math.abs(x) - 7) ** 2;
  z -= 0.42 * Math.exp(-(((y + 0.8) / 0.6) ** 2));
  if (y > 3 && y < 10.2) z -= 0.26 * Math.exp(-(((x - CRACK_X) / 0.16) ** 2)) * sm(3, 3.6, y) * sm(10.2, 9.6, y);
  z -= 0.55 * sm(13.85, TOPY, y) ** 2;
  return z;
}

// ---------- the tower ----------
const TY0 = 15.2, TY1 = 39.3, R0 = 3.1, R1 = 2.35;
const TR = y => (y <= TY0 ? R0 : R0 - (Math.min(y, TY1) - TY0) * (R0 - R1) / (TY1 - TY0));
const YG = 39.55, YL0 = 40.5, YL1 = 42.9, LAMP_Y = 41.7, RL = 1.86;

// ---------- textures ----------
const wrap = (W, H, f) => { for (const dx of [-W, 0, W]) for (const dy of [-H, 0, H]) f(dx, dy); };
const rockTex = () => canvasTex(512, 512, (g, W, H) => {
  const r = rng(41);
  g.fillStyle = '#7C8288'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 26; i++) {
    const y = r() * H, h = 6 + r() * 30, l = 40 + r() * 22;
    g.fillStyle = `hsla(${200 + r() * 20}, ${6 + r() * 8}%, ${l}%, 0.35)`;
    wrap(W, H, (dx, dy) => g.fillRect(dx, y + dy, W, h));
  }
  for (let i = 0; i < 240; i++) {
    const x = r() * W, y = r() * H, rad = 6 + r() * 40, a = 0.05 + r() * 0.1, dark = r() < 0.55;
    wrap(W, H, (dx, dy) => {
      const gr = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, rad);
      gr.addColorStop(0, dark ? `rgba(20,24,30,${a})` : `rgba(200,210,215,${a})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(x + dx - rad, y + dy - rad, rad * 2, rad * 2);
    });
  }
  for (let i = 0; i < 22; i++) {
    let x = r() * W, y = r() * H, a = r() < 0.6 ? (r() - 0.5) * 0.5 : Math.PI / 2 + (r() - 0.5) * 0.6;
    const pts = [[x, y]];
    for (let j = 0; j < 18; j++) { a += (r() - 0.5) * 0.7; x += Math.cos(a) * 9; y += Math.sin(a) * 9; pts.push([x, y]); }
    const lw = 0.8 + r() * 2;
    wrap(W, H, (dx, dy) => { g.strokeStyle = 'rgba(14,16,20,0.55)'; g.lineWidth = lw; g.beginPath(); pts.forEach(([px, py], k) => k ? g.lineTo(px + dx, py + dy) : g.moveTo(px + dx, py + dy)); g.stroke(); });
  }
  for (let i = 0; i < 70; i++) {
    const x = r() * W, y = r() * H, n = 4 + Math.floor(r() * 8), col = r() < 0.6 ? '196,178,92' : r() < 0.5 ? '150,170,130' : '210,214,206';
    for (let j = 0; j < n; j++) {
      const px = x + (r() - 0.5) * 26, py = y + (r() - 0.5) * 26, rad = 2 + r() * 7;
      wrap(W, H, (dx, dy) => { g.fillStyle = `rgba(${col},${0.25 + r() * 0.3})`; g.beginPath(); g.arc(px + dx, py + dy, rad, 0, 7); g.fill(); });
    }
  }
});
const towerTex = () => canvasTex(512, 512, (g, W, H) => {
  const r = rng(77), rows = 4;
  g.fillStyle = '#F2F0EA'; g.fillRect(0, 0, W, H);
  for (let j = 0; j < rows; j++) {
    const n = 3 + Math.floor(r() * 2), off = r() * W;
    for (let i = 0; i < n; i++) {
      const x = off + i * W / n, l = 86 + r() * 8;
      g.fillStyle = `hsl(40, 8%, ${l}%)`;
      wrap(W, H, (dx, dy) => g.fillRect(x + dx + 2, j * H / rows + dy + 2, W / n - 4, H / rows - 4));
    }
  }
  for (let i = 0; i < 7; i++) {
    const x = r() * W, y = r() * H, n = 3 + Math.floor(r() * 5);
    for (let j = 0; j < n; j++) {
      const px = x + (r() - 0.5) * 40, py = y + (r() - 0.5) * 30, rx = 6 + r() * 18, ry = 4 + r() * 10;
      wrap(W, H, (dx, dy) => { g.fillStyle = 'rgba(160,160,154,0.3)'; g.beginPath(); g.ellipse(px + dx, py + dy, rx, ry, r(), 0, 7); g.fill(); });
    }
  }
  for (let i = 0; i < 30; i++) {
    const x = r() * W, y = r() * H, len = 60 + r() * 200, w = 2 + r() * 7, col = r() < 0.6 ? '122,74,40' : '60,62,60';
    wrap(W, H, (dx, dy) => {
      const gr = g.createLinearGradient(0, y + dy, 0, y + dy + len);
      gr.addColorStop(0, `rgba(${col},0.35)`); gr.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = gr; g.fillRect(x + dx, y + dy, w, len);
    });
  }
});
const rubbleTex = () => canvasTex(256, 256, (g, W, H) => {
  const r = rng(9);
  g.fillStyle = '#3A3B3A'; g.fillRect(0, 0, W, H);
  for (let y = 0; y < H; y += 26) for (let x = -20; x < W + 20; x += 30 + r() * 20) {
    const l = 40 + r() * 20;
    g.fillStyle = `hsl(${30 + r() * 40}, 5%, ${l}%)`;
    g.beginPath(); g.ellipse(x, y + 13, 16 + r() * 8, 10 + r() * 3, (r() - 0.5) * 0.3, 0, 7); g.fill();
  }
});
const slateTex = () => canvasTex(256, 256, (g, W, H) => {
  const r = rng(5);
  g.fillStyle = '#20252A'; g.fillRect(0, 0, W, H);
  for (let y = 0; y < H; y += 16) for (let x = (y / 16) % 2 ? -12 : 0; x < W; x += 24) {
    g.fillStyle = `hsl(205, 8%, ${20 + r() * 12}%)`; g.fillRect(x + 1, y + 1, 22, 14);
  }
});
const glowTex = () => canvasTex(128, 128, (g, W, H) => {
  const gr = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.18, 'rgba(255,255,255,0.55)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.12)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
});
const mistTex = () => canvasTex(512, 256, (g, W, H) => {
  const r = rng(61);
  for (let i = 0; i < 90; i++) {
    const x = W * (0.1 + r() * 0.8), y = H * (0.3 + r() * 0.4), rad = 30 + r() * 90;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, 'rgba(255,255,255,0.10)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
});
const floodTex = () => canvasTex(256, 256, (g, W, H) => {
  const r = rng(13);
  for (let i = 0; i < 160; i++) {
    const x = r() * W, y = r() * H, rx = 4 + r() * 24, ry = 2 + r() * 8;
    wrap(W, H, (dx, dy) => { g.fillStyle = `rgba(230,240,245,${0.2 + r() * 0.5})`; g.beginPath(); g.ellipse(x + dx, y + dy, rx, ry, 0, 0, 7); g.fill(); });
  }
});

// ---------- shaders ----------
const NOISE = `
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), u.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), u.x), u.y); }
float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + 7.1; a *= .5; } return s; }`;
const ROCKS = 22;
const seaVert = `
uniform float uTime, uSurgeA, uSurgeZ, uSteep;
uniform vec4 uW[5];
varying vec3 vW; varying vec3 vN; varying float vCrest;
void main(){
  vec3 p = (modelMatrix * vec4(position, 1.)).xyz;
  vec3 q = p; vec3 n = vec3(0., 1., 0.); float crest = 0.;
  for (int i = 0; i < 5; i++) {
    vec2 d = uW[i].xy; float L = uW[i].z, A = uW[i].w;
    float k = 6.2831853 / L, c = sqrt(9.8 / k), f = k * (dot(d, p.xz) - c * uTime);
    float Q = uSteep / (k * A * 5.);
    q.x += Q * A * d.x * cos(f); q.z += Q * A * d.y * cos(f); q.y += A * sin(f);
    n.x -= d.x * k * A * cos(f); n.z -= d.y * k * A * cos(f); n.y -= Q * k * A * sin(f);
    crest += Q * k * A * sin(f);
  }
  float sx = exp(-pow(p.x / 16., 2.)), dz = (p.z - uSurgeZ) / 3.5, g = uSurgeA * sx * exp(-dz * dz);
  q.y += g; n.z += g * 2. * dz / 3.5; crest += g * 0.7;
  vW = q; vN = n; vCrest = crest;
  gl_Position = projectionMatrix * viewMatrix * vec4(q, 1.);
}`;
const seaFrag = `
uniform float uTime, uImpact, uFogNear, uFogFar;
uniform vec3 uDeep, uShallow, uFoam, uSky, uMoonDir, uMoonCol, uLamp, uLampCol, uFogCol;
uniform vec2 uBeam;
uniform vec4 uRocks[${ROCKS}];
varying vec3 vW; varying vec3 vN; varying float vCrest;
${NOISE}
float shore(vec2 p){
  float d = p.y - (5.3 - 0.12 * pow(max(0., abs(p.x) - 7.), 2.));
  for (int i = 0; i < ${ROCKS}; i++) d = min(d, length((p - uRocks[i].xy) / vec2(1., uRocks[i].w)) - uRocks[i].z);
  return d;
}
void main(){
  vec3 V = normalize(cameraPosition - vW);
  float dist = length(cameraPosition - vW);
  vec2 rp = vW.xz * 0.8 + vec2(uTime * 0.3, -uTime * 0.45);
  vec3 det = vec3(fbm(rp) - .5, 0., fbm(rp + vec2(17., 3.) + uTime * .1) - .5) * 0.7 * smoothstep(90., 4., dist);
  vec3 N = normalize(normalize(vN) + det);
  float fres = 0.03 + 0.97 * pow(1. - max(dot(N, V), 0.), 5.);
  float sd = shore(vW.xz);
  float shallow = smoothstep(7., 0., sd);
  vec3 body = mix(uDeep, uShallow, shallow * 0.85 + clamp(vCrest, 0., 1.) * 0.35);
  float diff = max(dot(N, uMoonDir), 0.);
  vec3 col = body * (0.45 + 0.55 * diff);
  col = mix(col, uSky, fres * 0.85);
  vec3 R = reflect(-V, N);
  col += uMoonCol * (pow(max(dot(R, uMoonDir), 0.), 160.) * 2.2 + pow(max(dot(R, uMoonDir), 0.), 12.) * 0.05);
  vec3 Lv = uLamp - vW; float ld = length(Lv); vec3 L = Lv / ld;
  float lspec = pow(max(dot(R, L), 0.), 70.);
  col += uLampCol * lspec * 2400. / (ld * ld + 60.);
  vec2 bd = normalize(vW.xz - uLamp.xz);
  float swath = smoothstep(0.986, 0.9995, abs(dot(bd, uBeam))) * smoothstep(6., 26., ld) * exp(-ld / 160.);
  col += uLampCol * swath * (0.05 + 1.6 * pow(max(dot(R, L), 0.), 18.) + 0.5 * fres);
  float n1 = fbm(vW.xz * 1.2 + vec2(uTime * 0.2, uTime * 0.05));
  float crestFoam = smoothstep(0.62, 1.0, vCrest + n1 * 0.4);
  float surf = 0.5 + 0.5 * sin(uTime * 1.3 + sd * 2.0 - n1 * 3.);
  float band = 0.7 + 2.2 * uImpact + 0.5 * surf;
  float shoreFoam = smoothstep(band, 0., sd) * smoothstep(0.3, 0.62, fbm(vW.xz * 2.1 - uTime * 0.35) + 0.35 * smoothstep(1.4, 0., sd));
  float lace = smoothstep(0.52, 0.78, fbm(vW.xz * 0.55 + vec2(uTime * 0.03, -uTime * 0.06))) * smoothstep(16., 1.5, sd) * 0.55;
  float foam = clamp(max(max(crestFoam, shoreFoam), lace), 0., 1.);
  vec3 foamCol = uFoam * (0.3 + 0.45 * diff) + uLampCol * (0.12 * lspec + 260. / (ld * ld + 900.)) + uLampCol * swath * 0.5;
  col = mix(col, foamCol, foam);
  col = mix(col, uFogCol, smoothstep(uFogNear, uFogFar, dist));
  gl_FragColor = vec4(col, 1.);
}`;
const skyVert = `varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;
const skyFrag = `
uniform vec3 uTop, uHor, uMoonDir, uMoonCol; uniform float uTime;
varying vec3 vD;
${NOISE}
void main(){
  vec3 d = normalize(vD);
  float h = clamp(d.y, 0., 1.);
  vec3 c = mix(uHor, uTop, pow(h, 0.45));
  float m = max(dot(d, uMoonDir), 0.);
  c += uMoonCol * (smoothstep(0.99955, 0.9997, m) * 1.1 + pow(m, 40.) * 0.16 + pow(m, 6.) * 0.035);
  vec2 cp = d.xz / (d.y + 0.25) * 2.2 + vec2(uTime * 0.006, uTime * 0.002);
  float cl = smoothstep(0.42, 0.78, fbm(cp)) * smoothstep(0.02, 0.2, d.y);
  vec3 cloud = mix(vec3(0.010, 0.016, 0.024), uMoonCol * 0.22, pow(m, 10.));
  c = mix(c, cloud, cl * 0.9);
  gl_FragColor = vec4(c, 1.);
}`;
const beamVert = `varying float vT; varying vec3 vN; varying vec3 vV; varying float vDist;
void main(){ vT = 1. - uv.y; vec4 w = modelMatrix * vec4(position, 1.); vN = normalize(mat3(modelMatrix) * normal);
  vV = cameraPosition - w.xyz; vDist = length(vV); gl_Position = projectionMatrix * viewMatrix * w; }`;
const beamFrag = `uniform vec3 uCol; uniform float uI; varying float vT; varying vec3 vN; varying vec3 vV; varying float vDist;
void main(){ float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);
  float along = pow(1. - vT, 1.4) * smoothstep(0., 0.03, vT);
  float fade = 1. - 0.8 * smoothstep(30., 200., vDist);
  gl_FragColor = vec4(uCol * uI * edge * along * fade, 1.); }`;
const sprayVert = `attribute float aLife; attribute float aSize; uniform float uScale; varying float vA; varying float vD;
void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.); vD = -mv.z; vA = aLife;
  gl_PointSize = aSize * uScale / max(vD, 0.5); gl_Position = projectionMatrix * mv; }`;
const sprayFrag = `uniform vec3 uCol, uFogCol; uniform float uFogNear, uFogFar; varying float vA; varying float vD;
void main(){ vec2 c = gl_PointCoord - .5; float r = length(c); if (r > .5) discard;
  float a = smoothstep(.5, .1, r) * vA; vec3 col = mix(uCol, uFogCol, smoothstep(uFogNear, uFogFar, vD));
  gl_FragColor = vec4(col, a * 0.32); }`;

export function build(scene) {
  const k = makeKit(scene, { sky: C.sky });
  const { B, root } = k;
  const rand = rng(2203);
  const fx = o => { o.traverse(c => c.layers.set(FX_LAYER)); return o; };
  const V = (x, y, z) => new THREE.Vector3(x, y, z), V2 = (x, y) => new THREE.Vector2(x, y);
  const _q = new THREE.Quaternion(), _e = new THREE.Euler(), UP = V(0, 1, 0);
  const tube = (a, b, r, col, batch = B) => {
    const d = V().subVectors(b, a), L = d.length();
    _e.setFromQuaternion(_q.setFromUnitVectors(UP, d.normalize()));
    batch.add('cyl', (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2, 2 * r, L, 2 * r, col, [_e.x, _e.y, _e.z]);
  };
  const HL = (pts, mat, o) => { const out = []; for (let i = 0; i + 1 < pts.length; i++) { const a = pts[i], b = pts[i + 1]; out.push(k.hold(a[0], a[1], b[0], b[1], (a[2] + b[2]) / 2, mat, o)); } return out; };
  const uvScale = (g, su, sv) => { const a = g.attributes.uv; for (let i = 0; i < a.count; i++) a.setXY(i, a.getX(i) * su, a.getY(i) * sv); return g; };
  const glow = glowTex();
  const sprite = (col, s, pos, op = 1) => {
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: col, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    m.scale.setScalar(s); m.position.copy(pos); root.add(fx(m)); return m;
  };
  const light = (col, I, dist, pos) => { const l = new THREE.PointLight(col, I, dist, 2); l.position.copy(pos); root.add(l); return l; };

  const rTex = rockTex(); rTex.wrapS = rTex.wrapT = THREE.RepeatWrapping;
  const mRock = toon('#fff', { map: rTex, vertexColors: true });
  const tTex = towerTex(); tTex.wrapS = tTex.wrapT = THREE.RepeatWrapping;
  const mWhite = toon(C.white, { map: tTex }), mRed = toon(C.red, { map: tTex });
  const mIron = toon(C.iron), mIronRed = toon(C.ironRed);
  const moonDir = V(-0.36, 0.42, -0.83).normalize();
  const fogCol = new THREE.Color(C.fog);
  const fog = new THREE.Fog(C.fog, 15, 120);

  // =========================================================
  // SKY, SEA, WEATHER
  // =========================================================
  {
    const m = new THREE.Mesh(new THREE.SphereGeometry(560, 48, 24), new THREE.ShaderMaterial({
      vertexShader: skyVert, fragmentShader: skyFrag, side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { uTop: { value: new THREE.Color(C.zenith) }, uHor: { value: fogCol.clone() }, uMoonDir: { value: moonDir }, uMoonCol: { value: new THREE.Color(C.moon) }, uTime: { value: 0 } },
    }));
    m.renderOrder = -10; m.frustumCulled = false; m.castShadow = m.receiveShadow = false;
    root.add(fx(m));
    k.anim((dt, t) => { m.material.uniforms.uTime.value = t; });
  }
  const rocks = [];
  const seaU = {
    uTime: { value: 0 }, uSurgeA: { value: 0 }, uSurgeZ: { value: 60 }, uSteep: { value: 0.55 }, uImpact: { value: 0 },
    uW: { value: WAVES.map(([dx, dz, L, A]) => new THREE.Vector4(dx, dz, L, A)) },
    uDeep: { value: new THREE.Color(C.deep) }, uShallow: { value: new THREE.Color(C.shallow) }, uFoam: { value: new THREE.Color('#8396A0') },
    uSky: { value: new THREE.Color('#22303C') }, uMoonDir: { value: moonDir }, uMoonCol: { value: new THREE.Color(C.moon) },
    uLamp: { value: V(0, LAMP_Y, 0) }, uLampCol: { value: new THREE.Color(C.lamp) }, uBeam: { value: new THREE.Vector2(1, 0) },
    uFogCol: { value: fogCol.clone() }, uFogNear: { value: fog.near }, uFogFar: { value: fog.far },
    uRocks: { value: Array.from({ length: ROCKS }, () => new THREE.Vector4(0, -999, 0, 1)) },
  };
  {
    const nx = 300, nz = 240, pos = new Float32Array((nx + 1) * (nz + 1) * 3), idx = [];
    for (let j = 0; j <= nz; j++) {
      const v = j / nz * 2 - 1, z = v > 0 ? 90 * (0.45 * v + 0.55 * v ** 3) : -480 * (0.1 * -v + 0.9 * (-v) ** 3);
      for (let i = 0; i <= nx; i++) {
        const u = i / nx * 2 - 1, x = Math.sign(u) * 520 * (0.1 * Math.abs(u) + 0.9 * Math.abs(u) ** 3), o = (j * (nx + 1) + i) * 3;
        pos[o] = x; pos[o + 1] = SEA; pos[o + 2] = z;
      }
    }
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx);
    const sea = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: seaVert, fragmentShader: seaFrag, uniforms: seaU }));
    sea.frustumCulled = false;
    root.add(fx(sea));
  }

  // =========================================================
  // THE CLIFF
  // =========================================================
  const X0 = -30, X1 = 30, DX = 0.2, Y0 = -6, DY = 0.1;
  const NXc = Math.round((X1 - X0) / DX), NYc = Math.round((TOPY - Y0) / DY);
  {
    const pos = [], col = [], uv = [], idx = [], c = new THREE.Color(), wet = new THREE.Color('#56666A'), algae = new THREE.Color('#4F6145'), dry = new THREE.Color('#D2D4D0'), salt = new THREE.Color('#ECEEEA');
    for (let j = 0; j <= NYc; j++) for (let i = 0; i <= NXc; i++) {
      const x = X0 + i * DX, y = Y0 + j * DY, z = F(x, y);
      pos.push(x, y, z); uv.push(x / 4.2, y / 4.2);
      c.copy(dry).lerp(salt, clamp(vn(x * 0.9 + 3, y * 0.9) * 0.6, 0, 0.35));
      const st = y > 0.2 && y < 13.9 ? strata(x, y) / 0.36 : 0.3;
      c.multiplyScalar(0.72 + 0.42 * st);
      c.lerp(wet, sm(3.4, 0.6, y + 0.5 * vn(x * 0.8, 9)));
      c.lerp(algae, sm(1.2, -0.3, y) * 0.75);
      if (y > 13.7) c.lerp(new THREE.Color('#5F6A48'), sm(13.7, 14.5, y) * 0.6);
      col.push(c.r, c.g, c.b);
    }
    for (let j = 0; j < NYc; j++) for (let i = 0; i < NXc; i++) { const a = j * (NXc + 1) + i, b = a + 1, cc = a + NXc + 1, d = cc + 1; idx.push(a, b, cc, b, d, cc); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    k.mesh(g, mRock);
  }
  // the plateau, sewn onto the cliff's top row
  const edgeZ = x => F(x, TOPY);
  const plateauY = (x, z) => TOPY + 0.18 * sm(0, 1.4, edgeZ(x) - z) * (0.5 + 0.5 * vn(x * 0.5, z * 0.5));
  {
    const NR = 130, pos = [], col = [], idx = [], c = new THREE.Color(), g1 = new THREE.Color(C.grass), g2 = new THREE.Color(C.grassDry);
    for (let r = 0; r <= NR; r++) for (let i = 0; i <= NXc; i++) {
      const x = X0 + i * DX, z = edgeZ(x) - r * 0.4 * (1 + r / 60), y = r === 0 ? TOPY : plateauY(x, z);
      pos.push(x, y, z);
      c.copy(g1).lerp(g2, clamp(vn(x * 0.4, z * 0.4) * 0.8 + 0.3, 0, 1));
      col.push(c.r, c.g, c.b);
    }
    for (let r = 0; r < NR; r++) for (let i = 0; i < NXc; i++) { const a = r * (NXc + 1) + i, b = a + 1, cc = a + NXc + 1, d = cc + 1; idx.push(a, b, cc, b, d, cc); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx); g.computeVertexNormals();
    k.mesh(g, toon('#fff', { vertexColors: true }));
    for (let i = 0; i < 260; i++) {
      const x = -24 + rand() * 48, z = edgeZ(x) - 0.3 - rand() * 14;
      if (Math.hypot(x, z) < 3.6) continue;
      B.add('cone8', x, plateauY(x, z) + 0.16, z, 0.22 + rand() * 0.2, 0.34 + rand() * 0.3, 0.22, rand() < 0.5 ? C.grassDry : '#4A5538', [(rand() - 0.5) * 0.4, 0, (rand() - 0.5) * 0.4]);
    }
  }
  // the shelf the swell breaks over
  const shelfOutline = [[-6.8, 3.6], [-6.6, 5.9], [-5.8, 6.7], [-4.4, 6.9], [-3.6, 7.6], [-2.2, 7.4], [-1.0, 7.9], [0.6, 7.6], [1.8, 7.9], [3.0, 7.3], [4.1, 7.0], [5.0, 6.1], [5.2, 4.4]];
  {
    const pts = []; shelfOutline.forEach((p, i) => { const q = shelfOutline[(i + 1) % shelfOutline.length]; for (let s = 0; s < 4; s++) pts.push(V2(p[0] + (q[0] - p[0]) * s / 4, p[1] + (q[1] - p[1]) * s / 4)); });
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: 6, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.14, bevelSegments: 2, curveSegments: 4 });
    g.rotateX(Math.PI / 2); g.translate(0, -0.12, 0);
    uvScale(g, 1 / 4.2, 1 / 4.2);
    const n = g.attributes.position.count, colA = new Float32Array(n * 3), c = new THREE.Color();
    for (let i = 0; i < n; i++) { const y = g.attributes.position.getY(i); c.set('#55625E').lerp(new THREE.Color('#2F3B36'), sm(-0.1, -1.4, y)); colA.set([c.r, c.g, c.b], i * 3); }
    g.setAttribute('color', new THREE.BufferAttribute(colA, 3));
    k.mesh(g, mRock);
    for (const [x, z, r] of [[-3.1, 6.2, 0.55], [1.2, 6.6, 0.4], [-0.6, 5.4, 0.3], [3.4, 5.8, 0.36]]) B.add('cyl', x, 0.005, z, r * 2, 0.02, r * 1.4, '#0B1418');
    shelfOutline.slice(1, -1).forEach(([x, z], i) => rocks.push([x, z + 0.1, 0.85, 1]));
  }
  // boulders in the surf
  const boulderGeo = (() => {
    const g = new THREE.IcosahedronGeometry(1, 3), p = g.attributes.position, v = V();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const n = 1 + 0.22 * vn(v.x * 1.7 + 4, v.y * 1.7 + v.z) + 0.08 * vn(v.z * 4, v.x * 4); v.multiplyScalar(n); if (v.y < 0) v.y *= 1.4; p.setXYZ(i, v.x, v.y, v.z); }
    g.computeVertexNormals();
    const col = new Float32Array(p.count * 3), c = new THREE.Color();
    for (let i = 0; i < p.count; i++) { c.set('#8C9092').lerp(new THREE.Color('#2C3834'), sm(0.3, -0.5, p.getY(i))); col.set([c.r, c.g, c.b], i * 3); }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  })();
  const BOULDERS = [[-9.2, 7.6, 1.5, 1.1], [-12.6, 4.6, 2.1, 2.3], [-15.5, 1.8, 2.6, 2.8], [7.6, 8.6, 1.2, 0.8], [10.4, 5.6, 1.8, 1.7], [-8.2, 10.4, 0.9, 0.5],
    [13.8, 2.6, 2.4, 2.6], [-18.5, -3, 3.2, 3.6], [18.4, -5.5, 3, 3.1], [5.2, 12.5, 0.8, 0.35], [-29, -18, 5, 6], [27, -22, 5.6, 7], [-42, -48, 7, 9]];
  for (const [x, z, r, h] of BOULDERS) {
    const m = k.mesh(boulderGeo, mRock);
    m.scale.set(r, h, r * (0.8 + rand() * 0.4)); m.position.set(x, SEA - 0.2, z); m.rotation.y = rand() * 6;
    if (rocks.length < ROCKS) rocks.push([x, z, r * 0.9, 1]);
    for (let i = 0; i < 6; i++) { const a = rand() * 6.28; B.add('cone', x + Math.cos(a) * r * 0.9, SEA + 0.1, z + Math.sin(a) * r * 0.9, 0.12, 0.5, 0.12, '#2D3A22', [Math.cos(a) * 0.6, 0, Math.sin(a) * 0.6]); }
  }
  rocks.slice(0, ROCKS).forEach(([x, z, r, s], i) => seaU.uRocks.value[i].set(x, z, r, s));
  // mussels and weed along the waterline
  for (let i = 0; i < 260; i++) {
    const x = -9 + rand() * 18, y = -1.3 + rand() * 1.2, z = F(x, y);
    if (x > -6.6 && x < 5.1 && y > -0.5) continue;
    B.add('sph', x, y, z + 0.03, 0.08, 0.05, 0.05, rand() < 0.7 ? '#1A2230' : '#2D3A22', [0, 0, rand() * 3]);
  }

  // ---------- cliff holds ----------
  const zone = (x, y) => {
    if (x > 4.6 && x < 6.1) return 'ladder';
    if (x > -1.0 && x < 2.3 && y > 5.6 && y < 9.0) return 'slab';
    return '';
  };
  const STAIR = [];
  for (const [x0, y0, dir, n] of [[-2.7, 0.35, -1, 10], [-7.0, 3.55, 1, 9], [-3.0, 6.45, -1, 9], [-7.0, 9.35, 1, 9], [-3.0, 12.25, -1, 6]]) for (let i = 0; i < n; i++) STAIR.push([x0 + dir * i * 0.47, y0 + i * 0.32]);
  const ledges = [];
  for (let kb = 1; bandTop(0, kb) < TOPY - 0.6; kb++) {
    let run = [];
    const flush = () => { if (run.length > 1) { for (let i = 0; i + 1 < run.length; i += 2) { const a = run[i], b = run[Math.min(i + 2, run.length - 1)]; ledges.push(k.hold(a[0], a[1], b[0], b[1], (a[2] + b[2]) / 2, 'stone')); } } run = []; };
    for (let x = -8.6; x <= 8.6; x += 0.2) {
      const y = bandTop(x, kb) - 0.02;
      if (bandAmp(x, kb) > 0.14 && !zone(x, y)) run.push([x, y, F(x, y - 0.01) + 0.03]); else flush();
    }
    flush();
  }
  const stairNear = (x, y) => STAIR.some(([sx, sy]) => Math.abs(sx - x) < 0.7 && Math.abs(sy - y) < 0.55);
  const nearLedge = (x, y) => { for (let kb = 1; kb < 9; kb++) if (Math.abs(y - bandTop(x, kb)) < 0.32 && bandAmp(x, kb) > 0.14) return true; return false; };
  const rockC = ['#59605F', '#4F5656', '#626968'];
  const knob = (x, y, s = 1) => {
    const z = F(x, y);
    B.add('dodo', x, y - 0.02, z, (0.3 + rand() * 0.16) * s, (0.17 + rand() * 0.08) * s, 0.26 * s, rockC[Math.floor(rand() * 3)], [rand() * 0.4, rand() * 3, (rand() - 0.5) * 0.5]);
    k.hold(x - 0.11 * s, y + 0.07 * s, x + 0.11 * s, y + 0.07 * s, z + 0.15 * s, 'stone');
  };
  for (let y = 0.9; y < TOPY - 0.5; y += 0.72) for (let x = -8.4; x < 8.4; x += 0.82) {
    const jx = x + (rand() - 0.5) * 0.75, jy = y + (rand() - 0.5) * 0.6;
    if (zone(jx, jy) || nearLedge(jx, jy) || rand() < 0.3 || (jx > -7.6 && jx < -2.6 && jy < 13.8 && stairNear(jx, jy))) continue;
    knob(jx, jy, 0.85 + rand() * 0.35);
  }
  for (const [x, y] of [[0.1, 6.5], [1.5, 7.6], [-0.4, 8.2]]) knob(x, y, 0.6);
  {
    const pts = []; for (let y = 3.4; y <= 9.9; y += 0.42) pts.push([CRACK_X, y, F(CRACK_X, y) + 0.04]);
    HL(pts, 'stone');
    for (let y = 3.6; y < 9.8; y += 0.9) B.add('dodo', CRACK_X + 0.12, y, F(CRACK_X + 0.12, y) - 0.02, 0.16, 0.22, 0.12, '#3B4246', [0, rand(), 0.3]);
  }

  // ---------- the keeper's cut stair with its chain, on the left ----------
  {
    const stoneC = ['#6A6E6C', '#737775', '#626664'];
    for (const [x, y] of STAIR) {
      const z = Math.max(F(x - 0.28, y), F(x + 0.28, y), F(x, y - 0.2));
      B.add('box', x, y - 0.15, z - 0.12, 0.58, 0.3, 0.7, stoneC[Math.floor(rand() * 3)], [0, (rand() - 0.5) * 0.08, 0]);
      k.hold(x - 0.25, y, x + 0.25, y, z + 0.2, 'stone');
      k.solidBox(x - 0.29, x + 0.29, y - 0.16, y, z + 0.22);
    }
    const posts = [];
    for (let i = 0; i < STAIR.length; i += 3) { const [x, y] = STAIR[i]; posts.push([x, y + 1.0, Math.max(F(x, y), F(x, y + 1)) + 0.32]); }
    const rustC = '#5B3424';
    for (const [x, y, z] of posts) { tube(V(x, y - 1.0, z - 0.25), V(x, y + 0.02, z), 0.03, rustC); B.add('tor', x, y + 0.05, z, 0.1, 0.1, 0.1, rustC); }
    for (let i = 0; i + 1 < posts.length; i++) {
      const a = posts[i], b = posts[i + 1];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 2.2) continue;
      const pts = [];
      for (let s = 0; s <= 4; s++) { const u = s / 4; pts.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u - 0.18 * Math.sin(Math.PI * u), a[2] + (b[2] - a[2]) * u + 0.02]); }
      HL(pts, 'metal');
      for (let s = 0; s < 18; s++) {
        const u = (s + 0.5) / 18, x = a[0] + (b[0] - a[0]) * u, y = a[1] + (b[1] - a[1]) * u - 0.18 * Math.sin(Math.PI * u), z = a[2] + (b[2] - a[2]) * u;
        B.add('tor', x, y, z, 0.11, 0.11, 0.16, rustC, [0, s % 2 ? Math.PI / 2 : 0, Math.atan2(b[1] - a[1], b[0] - a[0])]);
      }
    }
  }
  // ---------- the iron ladder on the right ----------
  const loose = [];
  {
    const LX = 5.3, rail = '#4C3226', rungC = '#5E3A28';
    const brackets = [];
    for (let y = 0.4; y <= TOPY + 0.01; y += BAND * 0.5) brackets.push([y, Math.max(F(LX - 0.3, y), F(LX + 0.3, y), F(LX, y + 0.4), F(LX, y - 0.4)) + 0.2]);
    const zAt = y => { for (let i = 0; i + 1 < brackets.length; i++) { const [y0, z0] = brackets[i], [y1, z1] = brackets[i + 1]; if (y <= y1) return z0 + (z1 - z0) * (y - y0) / (y1 - y0); } return brackets.at(-1)[1]; };
    for (let i = 0; i + 1 < brackets.length; i++) for (const sx of [-0.28, 0.28]) tube(V(LX + sx, brackets[i][0], brackets[i][1]), V(LX + sx, brackets[i + 1][0], brackets[i + 1][1]), 0.028, rail);
    for (const [y, z] of brackets) for (const sx of [-0.28, 0.28]) tube(V(LX + sx, y, z), V(LX + sx, y, F(LX + sx, y) - 0.05), 0.022, rail);
    const ez = edgeZ(LX);
    for (const sx of [-0.28, 0.28]) { tube(V(LX + sx, TOPY, brackets.at(-1)[1]), V(LX + sx, TOPY + 1.0, ez + 0.1), 0.028, rail); tube(V(LX + sx, TOPY + 1.0, ez + 0.1), V(LX + sx, TOPY + 0.02, ez - 0.6), 0.028, rail); }
    for (let y = 0.7; y < TOPY; y += 0.3) {
      if (y > 6.0 && y < 7.0) continue;
      const z = zAt(y), isLoose = Math.abs(y - 3.1) < 0.14 || Math.abs(y - 9.4) < 0.14 || Math.abs(y - 12.1) < 0.14;
      if (isLoose) {
        const m = k.mesh(GEO.cyl, toon(rungC)); m.scale.set(0.04, 0.56, 0.04); m.rotation.z = Math.PI / 2; m.position.set(LX, y, z);
        const h = k.hold(LX - 0.24, y, LX + 0.24, y, z + 0.02, 'metal', { kind: 'loose' }); k.looseMesh(h, m); loose.push(h);
      } else { B.add('cyl', LX, y, z, 0.04, 0.56, 0.04, rungC, [0, 0, Math.PI / 2]); k.hold(LX - 0.24, y, LX + 0.24, y, z + 0.02, 'metal'); }
    }
    for (const sx of [-0.28, 0.28]) { const pts = []; for (let y = 6.0; y <= 7.01; y += 0.5) pts.push([LX + sx, y, zAt(y) + 0.02]); HL(pts, 'metal'); }
    for (const [x, y] of [[LX, 6.3], [LX, 6.75]]) B.add('box', x + 0.29, y, zAt(y), 0.05, 0.04, 0.04, rungC);
    k.solidBox(LX - 0.3, LX + 0.3, 0.3, TOPY, zAt(7) - 0.1);
  }
  // ---------- cliff solids ----------
  for (let x = -9.5; x < 9.5; x += 0.5) for (let y = -1.5; y < TOPY; y += 0.5) {
    let z = -99;
    for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) z = Math.max(z, F(x + i * 0.125, y + j * 0.125));
    k.solidBox(x, x + 0.5, y, y + 0.5, z);
  }

  // =========================================================
  // THE CLIFF TOP: wall, gate and lamp, cottage, crane, the cross
  // =========================================================
  const stoneCols = ['#4C504E', '#575B58', '#42464A', '#5E605A'];
  for (let x = -9.6; x < 9.6; x += 0.52) {
    if (x > -0.95 && x < 0.95) continue;
    const ez = edgeZ(x + 0.26) - 0.12;
    for (let r = 0; r < 2; r++) B.add('box', x + 0.26 + (r ? 0.13 : 0), TOPY + 0.17 + r * 0.32, ez - 0.28, 0.5, 0.3, 0.5, stoneCols[Math.floor(rand() * 4)], [0, (rand() - 0.5) * 0.1, 0]);
    B.add('box', x + 0.26, TOPY + 0.72, ez - 0.28, 0.54, 0.14, 0.6, '#636662', [0, (rand() - 0.5) * 0.06, 0]);
    k.hold(x + 0.02, TOPY + 0.79, x + 0.5, TOPY + 0.79, ez + 0.02, 'stone');
    k.solidBox(x, x + 0.52, TOPY - 0.1, TOPY + 0.79, ez + 0.02);
  }
  for (let x = -9.4; x < 9.4; x += 0.45) {
    const za = edgeZ(x) - 0.85, zb = edgeZ(x + 0.45) - 0.85;
    if (x > -1.6 && x < 1.15) continue;
    k.hold(x, plateauY(x, za) - 0.02, x + 0.45, plateauY(x + 0.45, zb) - 0.02, Math.min(za, zb), 'stone');
    B.add('box', x + 0.22, TOPY + 0.02, Math.min(za, zb) + 0.05, 0.42, 0.05, 0.5, ['#4E524F', '#5A5D59', '#46494A'][Math.floor(rand() * 3)], [0, (rand() - 0.5) * 0.2, 0]);
  }
  for (const sx of [-1, 1]) {
    const x = sx * 1.15, ez = edgeZ(x) - 0.4;
    B.add('box', x, TOPY + 0.6, ez, 0.42, 1.2, 0.42, '#555853');
    B.add('box', x, TOPY + 1.25, ez, 0.5, 0.1, 0.5, '#636662');
    k.hold(x - 0.2, TOPY + 1.3, x + 0.2, TOPY + 1.3, ez + 0.25, 'stone');
  }
  // the gate hangs open and creaks
  const gate = new THREE.Group();
  {
    const ez = edgeZ(0.95) - 0.4;
    gate.position.set(0.95, TOPY + 0.1, ez); root.add(gate);
    const bar = (x1, y1, x2, y2) => { const m = k.mesh(GEO.cyl, mIron, gate); const d = Math.hypot(x2 - x1, y2 - y1); m.scale.set(0.035, d, 0.035); m.position.set(-(x1 + x2) / 2, (y1 + y2) / 2, 0); m.rotation.z = -Math.atan2(x2 - x1, y2 - y1); };
    for (const x of [0.05, 0.4, 0.75]) bar(x, 0, x, 0.95);
    bar(0, 0.1, 0.8, 0.1); bar(0, 0.9, 0.8, 0.9); bar(0.05, 0.1, 0.75, 0.9);
  }
  // the lamp on its post by the gate
  const lampPivot = new THREE.Group(), gateLight = light(C.warm, 9, 9, V(0, 0, 0));
  {
    const x = -1.6, ez = edgeZ(x) - 0.55;
    B.add('cyl', x, TOPY + 1.25, ez, 0.12, 2.5, 0.12, C.iron);
    tube(V(x, TOPY + 2.4, ez), V(x + 0.55, TOPY + 2.4, ez + 0.2), 0.03, C.iron);
    lampPivot.position.set(x + 0.55, TOPY + 2.38, ez + 0.2); root.add(lampPivot);
    const body = new THREE.Group(); body.position.y = -0.34; lampPivot.add(body);
    const frame = k.mesh(GEO.cyl6, mIron, body); frame.scale.set(0.24, 0.04, 0.24); frame.position.y = -0.14;
    const top = k.mesh(GEO.cone8, mIron, body); top.scale.set(0.3, 0.16, 0.3); top.position.y = 0.2;
    const glass = new THREE.Mesh(GEO.cyl6, new THREE.MeshBasicMaterial({ color: '#FFC77A', fog: false })); glass.scale.set(0.18, 0.24, 0.18); body.add(fx(glass));
    const hook = k.mesh(GEO.tor, mIron, lampPivot); hook.scale.setScalar(0.12); hook.position.y = -0.06;
    gateLight.position.set(0, -0.36, 0.1); lampPivot.add(gateLight);
    const gs = sprite('#FFB866', 1.6, V(0, 0, 0), 0.55); root.remove(gs); body.add(gs);
  }
  // the cross for the keeper who did not come back, a wreath gone brown
  {
    const x = -6.4, ez = edgeZ(x) - 1.3, y = plateauY(x, ez);
    B.add('box', x, y + 0.6, ez, 0.1, 1.25, 0.08, '#6B5A48', [0, 0.1, 0.06]);
    B.add('box', x, y + 0.9, ez, 0.62, 0.09, 0.08, '#6B5A48', [0, 0.1, 0.06]);
    B.add('tor', x + 0.02, y + 0.72, ez + 0.08, 0.44, 0.44, 0.9, '#4A4A30', [0, 0.1, 0]);
    for (let i = 0; i < 4; i++) { const a = i * 1.57 + 0.4; B.add('sph', x + 0.02 + Math.cos(a) * 0.22, y + 0.72 + Math.sin(a) * 0.22, ez + 0.1, 0.07, 0.07, 0.07, '#5E2A2A'); }
  }
  // an empty bench facing the sea
  {
    const x = 4.0, z = edgeZ(x) - 2.2, y = plateauY(x, z);
    for (const sx of [-0.7, 0.7]) B.add('box', x + sx, y + 0.22, z, 0.08, 0.44, 0.42, C.woodDark);
    B.add('box', x, y + 0.46, z, 1.7, 0.06, 0.44, C.wood);
    B.add('box', x, y + 0.78, z - 0.24, 1.7, 0.24, 0.05, C.wood, [-0.12, 0, 0]);
  }
  // the keeper's cottage: rubble walls, slate roof, one window still lit
  const cottageLight = light('#FF9A4A', 14, 12, V(-6.6, TOPY + 1.3, 1.3));
  {
    const x0 = -9.3, x1 = -4.3, z0 = -3.6, z1 = 0.7, h = 2.7, ru = rubbleTex(); ru.wrapS = ru.wrapT = THREE.RepeatWrapping; ru.repeat.set(3, 1.5);
    const walls = k.mesh(GEO.box, toon('#B0ACA2', { map: ru })); walls.scale.set(x1 - x0, h + 0.4, z1 - z0); walls.position.set((x0 + x1) / 2, TOPY + h / 2 - 0.2, (z0 + z1) / 2);
    const st = slateTex(); st.wrapS = st.wrapT = THREE.RepeatWrapping; st.repeat.set(4, 2);
    const mSl = toon('#9AA0A6', { map: st });
    const pitch = 0.62, half = (z1 - z0) / 2 + 0.3, rl = half / Math.cos(pitch);
    for (const s of [-1, 1]) { const m = k.mesh(GEO.box, mSl); m.scale.set(x1 - x0 + 0.5, 0.1, rl); m.position.set((x0 + x1) / 2, TOPY + h - 0.2 + Math.tan(pitch) * half / 2, (z0 + z1) / 2 + s * half / 2); m.rotation.x = s * pitch; }
    const gable = new THREE.Shape([V2(-(z1 - z0) / 2, 0), V2((z1 - z0) / 2, 0), V2(0, Math.tan(pitch) * (z1 - z0) / 2)]);
    for (const x of [x0, x1]) { const m = k.mesh(new THREE.ExtrudeGeometry(gable, { depth: 0.02, bevelEnabled: false }), toon('#9B978E', { map: ru })); m.rotation.y = Math.PI / 2; m.position.set(x - 0.01, TOPY + h - 0.2, (z0 + z1) / 2); }
    B.add('box', x0 + 0.8, TOPY + h + 1.0, (z0 + z1) / 2 - 0.6, 0.6, 1.6, 0.7, '#4C4E4B');
    B.add('box', x0 + 0.8, TOPY + h + 1.85, (z0 + z1) / 2 - 0.6, 0.7, 0.1, 0.8, '#3C3E3B');
    B.add('box', x1 - 1.2, TOPY + 0.95, z1 + 0.02, 0.9, 1.9, 0.06, '#33261D');
    B.add('box', x1 - 1.2, TOPY + 1.95, z1 + 0.05, 1.1, 0.12, 0.12, '#4A4642');
    const win = (x, lit) => {
      B.add('box', x, TOPY + 1.3, z1 + 0.04, 0.95, 0.95, 0.08, '#3D3934');
      const g = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.75), lit ? new THREE.MeshBasicMaterial({ color: '#FFB26A', fog: true }) : toon('#0C1116'));
      g.position.set(x, TOPY + 1.3, z1 + 0.085); root.add(lit ? fx(g) : g);
      B.add('box', x, TOPY + 1.3, z1 + 0.1, 0.05, 0.75, 0.03, '#2A2520'); B.add('box', x, TOPY + 1.3, z1 + 0.1, 0.75, 0.05, 0.03, '#2A2520');
      B.add('box', x, TOPY + 0.8, z1 + 0.12, 1.05, 0.08, 0.2, '#5A5650');
      if (lit) { B.add('box', x - 0.22, TOPY + 1.3, z1 + 0.09, 0.3, 0.75, 0.01, '#C77A3E'); sprite('#FF9E50', 2.4, V(x, TOPY + 1.3, z1 + 0.3), 0.35); }
    };
    win(-7.9, false); win(-6.6, true);
    B.add('cyl', x1 - 0.3, TOPY + 0.45, z1 + 0.45, 0.6, 0.9, 0.6, '#3C3026');
    for (const y of [0.15, 0.75]) B.add('tor', x1 - 0.3, TOPY + y, z1 + 0.45, 0.62, 0.62, 0.62, '#2A2A2A', [Math.PI / 2, 0, 0]);
  }
  // chimney smoke
  const smoke = [];
  {
    const mat = new THREE.SpriteMaterial({ map: glow, color: '#5C6670', transparent: true, opacity: 0.0, depthWrite: false });
    for (let i = 0; i < 16; i++) { const s = new THREE.Sprite(mat.clone()); root.add(fx(s)); smoke.push({ s, t: i / 16 }); }
  }
  // the supply crane leaning over the edge, its hook swinging on the wind
  {
    const x = 7.7, ez = edgeZ(x) - 0.5;
    B.add('cyl', x, TOPY + 1.5, ez, 0.26, 3.0, 0.26, C.ironRed);
    tube(V(x, TOPY + 2.9, ez), V(x - 0.05, TOPY + 3.3, ez + 1.4), 0.09, C.ironRed);
    tube(V(x, TOPY + 1.8, ez), V(x - 0.05, TOPY + 3.3, ez + 1.4), 0.05, C.ironRed);
    B.add('cyl', x, TOPY + 1.2, ez + 0.3, 0.5, 0.5, 0.5, '#3A2C22', [Math.PI / 2, 0, 0]);
    B.add('tor', x - 0.05, TOPY + 3.2, ez + 1.4, 0.3, 0.3, 0.6, C.iron, [0, Math.PI / 2, 0]);
    const px = x - 0.05, py = TOPY + 3.15, hz = ez + 1.4;
    const mv = k.mover(px, py, t => 0.13 * Math.sin(t * 0.85) + 0.1 * gustAt(t) * Math.sin(t * 2.1));
    const len = 6.4;
    mv.batch.add('box', px, py - len / 2, hz, 0.035, len, 0.035, '#8A7A60');
    mv.batch.add('box', px, py - len - 0.05, hz, 0.22, 0.18, 0.12, C.iron);
    mv.batch.add('tor', px, py - len - 0.32, hz, 0.34, 0.34, 0.34, C.iron);
    k.hold(px - 0.15, py - len - 0.45, px + 0.15, py - len - 0.45, hz, 'metal', { mover: mv });
    for (let y = 1.2; y < len - 0.3; y += 0.45) k.hold(px, py - y, px, py - y - 0.45, hz, 'wood', { mover: mv });
  }

  // =========================================================
  // THE TOWER
  // =========================================================
  const parts = new Map();
  const put = (mat, g) => (parts.get(mat) ?? parts.set(mat, []).get(mat)).push(g.index ? g.toNonIndexed() : g);
  const ring = (profile, mat, segs = 128) => {
    for (let i = 0; i + 1 < profile.length; i++) {
      const [r1, y1] = profile[i], [r2, y2] = profile[i + 1];
      if (r1 < 1e-6 && r2 < 1e-6) continue;
      put(mat, uvScale(new THREE.LatheGeometry([V2(r1, y1), V2(r2, y2)], segs), Math.max(1, Math.round(Math.PI * (r1 + r2) / TILE)), Math.hypot(r2 - r1, y2 - y1) / TILE));
    }
  };
  const onT = (phi, y, dr = 0) => { const r = TR(y) + dr; return [r * Math.sin(phi), r * Math.cos(phi)]; };
  const boxOn = (phi, y1, y2, rIn, rOut, tw, col, batch = B) => { const r = (rIn + rOut) / 2; batch.add('box', r * Math.sin(phi), (y1 + y2) / 2, r * Math.cos(phi), tw, y2 - y1, rOut - rIn, col, [0, phi, 0]); };
  const vline = (phi, y1, y2, dr, mat = 'stone', o) => { const n = Math.max(1, Math.ceil((y2 - y1) / 0.42)); return HL(Array.from({ length: n + 1 }, (_, i) => { const y = y1 + (y2 - y1) * i / n, [x, z] = onT(phi, y, dr); return [x, y, z]; }), mat, o); };
  const harc = (p1, p2, y, r, mat = 'stone', o) => { const n = Math.max(1, Math.ceil(Math.abs(p2 - p1) * r / 0.42)); return HL(Array.from({ length: n + 1 }, (_, i) => { const p = p1 + (p2 - p1) * i / n; return [r * Math.sin(p), y, r * Math.cos(p)]; }), mat, o); };
  const SOLR = (y1, y2, rf) => { for (let x = -3.5; x < 3.5; x += 0.5) for (let y = y1; y < y2 - 1e-6; y += 0.5) { const r = rf(y), xm = Math.min(Math.abs(x), Math.abs(x + 0.5)); if (x < 0 && x + 0.5 > 0) k.solidBox(x, x + 0.5, y, Math.min(y2, y + 0.5), r); else if (xm < r) k.solidBox(x, x + 0.5, y, Math.min(y2, y + 0.5), Math.sqrt(r * r - xm * xm)); } };

  // plinth and shaft, whitewash with two red daymark bands
  ring([[0, TOPY - 0.6], [3.36, TOPY - 0.6], [3.36, 14.8], [3.2, 14.8], [3.2, TY0], [0, TY0]], toon('#8C8C86', { map: tTex }));
  const bands = [[TY0, 23.2, mWhite], [23.2, 25.6, mRed], [25.6, 31.2, mWhite], [31.2, 33.6, mRed], [33.6, TY1, mWhite]];
  for (const [ya, yb, m] of bands) { const n = Math.max(1, Math.round((yb - ya) / 1.2)); const prof = Array.from({ length: n + 1 }, (_, i) => { const y = ya + (yb - ya) * i / n; return [TR(y), y]; }); ring(prof, m); }
  ring([[TR(TY1) - 0.4, TY1], [TR(TY1), TY1]], mWhite);
  const COURSES = [21, 27, 33];
  for (const yc of COURSES) { const r = TR(yc); ring([[r - 0.05, yc - 0.13], [r + 0.13, yc - 0.12], [r + 0.16, yc - 0.03], [r + 0.13, yc + 0.08], [r - 0.05, yc + 0.11]], toon('#BDB9AE', { map: tTex })); }
  // the door
  {
    const r = R0;
    for (const sx of [-1, 1]) boxOn(sx * 0.62 / r, TY0, TY0 + 2.35, r - 0.1, r + 0.14, 0.24, '#8E8B82');
    boxOn(0, TY0 + 2.35, TY0 + 2.7, r - 0.1, r + 0.16, 1.5, '#8E8B82');
    boxOn(0, TY0, TY0 + 2.3, r - 0.12, r + 0.04, 1.0, '#2E2219');
    for (let i = 0; i < 5; i++) boxOn(0, TY0 + 0.3 + i * 0.44, TY0 + 0.34 + i * 0.44, r + 0.03, r + 0.07, 0.96, '#1C1A18');
    boxOn(0.25 / r, TY0 + 1.1, TY0 + 1.2, r + 0.04, r + 0.1, 0.1, '#9C7A3A');
    for (const sx of [-1, 1]) vline(sx * 0.62 / r, TY0 + 0.1, TY0 + 2.3, 0.15);
    harc(-0.75 / r, 0.75 / r, TY0 + 2.7, r + 0.16);
    ring([[3.2, 14.8], [3.36, 14.8]], toon('#8C8C86'));
    harc(-0.6, 0.6, 14.8, 3.3, 'stone', { cp: 1 });
    harc(-0.55, 0.55, TOPY, 3.45);
    tube(V(0, TY0 + 3.0, r), V(0, TY0 + 3.25, r + 0.5), 0.025, C.iron);
    const dl = new THREE.Mesh(GEO.sph, new THREE.MeshBasicMaterial({ color: '#FFD9A0', fog: true })); dl.scale.setScalar(0.16); dl.position.set(0, TY0 + 3.05, r + 0.52); root.add(fx(dl));
    B.add('cone8', 0, TY0 + 3.24, r + 0.52, 0.32, 0.14, 0.32, C.iron);
    sprite('#FFC37A', 1.8, V(0, TY0 + 3.05, r + 0.55), 0.6);
    light('#FFC37A', 10, 7, V(0, TY0 + 3.0, r + 0.7));
    k.hold(-0.05, TY0 + 3.1, 0.05, TY0 + 3.2, r + 0.3, 'metal');
  }
  // windows climbing round with the stair inside; one shutter has broken loose
  const WINDOWS = [[0.32, 18.8, false], [-0.44, 22.6, true], [0.36, 29.8, false], [-0.3, 35.2, true], [0.52, 36.9, false]];
  const shutter = new THREE.Group();
  for (const [phi, yc, lit] of WINDOWS) {
    const r = TR(yc), w = 0.62, h = 1.05;
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), lit ? new THREE.MeshBasicMaterial({ color: '#C98A4A', fog: true }) : toon('#0A0F13'));
    pane.position.set(...[(r + 0.015) * Math.sin(phi), yc, (r + 0.015) * Math.cos(phi)]); pane.rotation.y = phi;
    root.add(lit ? fx(pane) : pane);
    const dp = w / 2 / r;
    for (const s of [-1, 1]) boxOn(phi + s * (dp + 0.06 / r), yc - h / 2, yc + h / 2, r - 0.1, r + 0.12, 0.12, '#A9A59A');
    boxOn(phi, yc - h / 2 - 0.12, yc - h / 2, r - 0.1, r + 0.22, w + 0.4, '#A9A59A');
    boxOn(phi, yc + h / 2, yc + h / 2 + 0.16, r - 0.1, r + 0.16, w + 0.36, '#A9A59A');
    boxOn(phi, yc, yc + 0.02, r, r + 0.04, w, '#1E2226');
    boxOn(phi, yc - h / 2, yc + h / 2, r, r + 0.04, 0.03, '#1E2226');
    harc(phi - dp - 0.1, phi + dp + 0.1, yc - h / 2, r + 0.22);
    harc(phi - dp - 0.08, phi + dp + 0.08, yc + h / 2 + 0.16, r + 0.16);
    for (const s of [-1, 1]) vline(phi + s * (dp + 0.06 / r), yc - h / 2 + 0.1, yc + h / 2 - 0.05, 0.12);
    if (lit) sprite('#E8A055', 2.2, V((r + 0.3) * Math.sin(phi), yc, (r + 0.3) * Math.cos(phi)), 0.28);
    for (let i = 0; i < 6; i++) { const [x, z] = onT(phi + (rand() - 0.5) * 0.12, yc - h / 2 - 0.2 - i * 0.3, 0.005); B.add('box', x, yc - h / 2 - 0.4 - i * 0.35, z, 0.05 + rand() * 0.05, 0.4 + rand() * 0.3, 0.01, '#6E4A32', [0, phi, 0]); }
    const leaf = (s, open) => {
      const g = new THREE.Group(), [hx, hz] = onT(phi + s * (dp + 0.12 / r), yc, 0.14);
      g.position.set(hx, yc, hz); g.rotation.y = phi + s * open; root.add(g);
      const m = k.mesh(GEO.box, toon('#3D5148'), g); m.scale.set(w * 0.52, h, 0.04); m.position.x = s * w * 0.26;
      for (const y of [-0.3, 0.3]) { const b = k.mesh(GEO.box, toon('#2E3D36'), g); b.scale.set(w * 0.52, 0.08, 0.05); b.position.set(s * w * 0.26, y, 0.01); }
      return g;
    };
    leaf(-1, 1.9);
    if (lit && yc < 23) { const g = leaf(1, 0.6); shutter.add(...g.children.slice()); shutter.position.copy(g.position); shutter.rotation.copy(g.rotation); root.remove(g); root.add(shutter); shutter.userData.base = phi; }
    else leaf(1, 1.9);
  }
  // string courses all the way round
  COURSES.forEach((yc, i) => harc(-1.05, 1.05, yc + 0.11, TR(yc) + 0.13, 'stone', i === 1 ? { cp: 2 } : undefined));
  // the lightning conductor, snapped between the red band and the second course
  {
    const phi = -0.16, cu = C.copper, segs = [[TY0 + 0.2, 25.0], [27.4, 38.6]];
    for (const [ya, yb] of segs) {
      for (let y = ya; y < yb; y += 0.5) { const [x, z] = onT(phi, y, 0.07), [x2, z2] = onT(phi, Math.min(yb, y + 0.5), 0.07); tube(V(x, y, z), V(x2, Math.min(yb, y + 0.5), z2), 0.022, cu); }
      for (let y = ya + 0.3; y < yb; y += 1.1) { const [x, z] = onT(phi, y, 0.04); B.add('box', x, y, z, 0.1, 0.06, 0.12, '#3A3F3C', [0, phi, 0]); }
      vline(phi, ya, yb, 0.09, 'metal');
    }
  }
  const dangling = new THREE.Group();
  {
    const [x, z] = onT(-0.16, 27.4, 0.07);
    dangling.position.set(x, 27.4, z); root.add(dangling);
    const m = k.mesh(GEO.cyl, toon(C.copper), dangling); m.scale.set(0.044, 1.3, 0.044); m.position.set(0.12, -0.6, 0.05); m.rotation.z = 0.2;
  }
  // old iron eyebolts left from a cable that once ran up the tower
  const EYES = [[0.18, 17.9], [-0.1, 19.7], [0.08, 21.9], [-0.22, 23.9], [0.12, 24.8], [-0.05, 26.1], [0.22, 28.0], [-0.12, 28.0], [0.05, 30.2], [-0.2, 31.6], [0.16, 32.4], [-0.02, 34.3], [0.3, 35.0], [-0.12, 36.4], [0.1, 37.3]];
  for (const [phi, y] of EYES) {
    const [x, z] = onT(phi, y, 0.08);
    B.add('tor', x, y, z, 0.13, 0.13, 0.13, '#4A3426', [0, phi, 0]);
    B.add('cyl', x, y - 0.06, z - 0.04, 0.03, 0.03, 0.12, '#4A3426', [Math.PI / 2, 0, 0]);
    k.hold(x - 0.06, y + 0.05, x + 0.06, y + 0.05, z, 'metal');
  }
  // maintenance rungs up the last of the shaft
  {
    const phi = 0.2;
    for (let y = 30.6; y < 37.4; y += 0.38) {
      if (y > 33.2 && y < 34.1) continue;
      const [x, z] = onT(phi, y, 0.14), isLoose = Math.abs(y - 31.74) < 0.1 || Math.abs(y - 35.54) < 0.1;
      const cx = x - Math.cos(phi) * 0, w = 0.38;
      if (isLoose) {
        const m = k.mesh(GEO.cyl, toon(C.rust)); m.scale.set(0.035, w, 0.035); m.rotation.set(0, phi, Math.PI / 2, 'YXZ'); m.position.set(cx, y, z);
        const h = k.hold(cx - w / 2 * Math.cos(phi), y, cx + w / 2 * Math.cos(phi), y, z, 'metal', { kind: 'loose' }); k.looseMesh(h, m); loose.push(h);
      } else {
        B.add('cyl', cx, y, z, 0.035, w, 0.035, C.rust, [0, phi, Math.PI / 2]);
        k.hold(cx - w / 2 * Math.cos(phi), y, cx + w / 2 * Math.cos(phi), y, z, 'metal');
      }
      for (const s of [-1, 1]) { const [bx, bz] = onT(phi + s * 0.075, y, 0.07); B.add('cyl', bx, y, bz, 0.03, 0.03, 0.16, C.rust, [Math.PI / 2, phi, 0, 'YXZ']); }
    }
  }
  // corbels carrying the gallery, the gallery, its railing
  const CORB = 24;
  for (let c = 0; c < CORB; c++) {
    const phi = (c + 0.5) * 2 * Math.PI / CORB, front = Math.cos(phi) > 0.72;
    const steps = [[37.6, 38.1, 0.26], [38.1, 38.65, 0.5], [38.65, 39.3, 0.74]];
    for (const [ya, yb, out] of steps) {
      boxOn(phi, ya, yb, TR(yb) - 0.15, TR(yb) + out, 0.36, '#B7B3A8');
      if (front) { const r = TR(yb) + out + 0.02; k.hold(r * Math.sin(phi) - 0.14 * Math.cos(phi), yb, r * Math.sin(phi) + 0.14 * Math.cos(phi), yb, r * Math.cos(phi), 'stone'); }
    }
  }
  ring([[0, TY1], [3.24, TY1], [3.3, TY1 + 0.08], [3.3, YG], [0, YG]], toon('#A9A59A', { map: tTex }));
  harc(-0.95, 0.95, YG, 3.3, 'stone');
  for (let i = 0; i < 64; i++) { const a = i / 64 * Math.PI * 2; B.add('cyl', 3.12 * Math.sin(a), YG + 0.55, 3.12 * Math.cos(a), 0.05, 1.1, 0.05, C.iron); }
  for (const y of [YG + 0.55, YG + 1.1]) ring([[3.08, y - 0.025], [3.16, y - 0.025], [3.16, y + 0.025], [3.08, y + 0.025], [3.08, y - 0.025]], mIron, 96);
  harc(-0.9, 0.9, YG + 0.57, 3.16, 'metal'); harc(-0.9, 0.9, YG + 1.12, 3.16, 'metal', { cp: 3 });
  harc(-0.85, 0.85, YG, 2.75, 'stone');
  // ---------- the lantern ----------
  ring([[0, YG], [2.0, YG], [2.0, YL0 - 0.05], [2.05, YL0 - 0.02], [2.05, YL0], [RL - 0.02, YL0]], mIronRed, 96);
  for (const y of [YL0, YL1]) ring([[RL - 0.06, y - 0.05], [RL + 0.06, y - 0.05], [RL + 0.06, y + 0.05], [RL - 0.06, y + 0.05], [RL - 0.06, y - 0.05]], mIron, 96);
  {
    const g = new THREE.Mesh(new THREE.CylinderGeometry(RL - 0.02, RL - 0.02, YL1 - YL0, 48, 1, true), toon('#1A2830', { transparent: true, opacity: 0.32, emissive: '#FFB866', emissiveIntensity: 0.18, depthWrite: false, side: THREE.DoubleSide }));
    g.position.y = (YL0 + YL1) / 2; g.castShadow = false; root.add(g);
  }
  const NH = 10, turn = (YL1 - YL0) / RL;
  for (const dir of [-1, 1]) for (let i = 0; i < NH; i++) {
    const p0 = i * 2 * Math.PI / NH, pts = [];
    for (let s = 0; s <= 8; s++) { const y = YL0 + (YL1 - YL0) * s / 8, p = p0 + dir * turn * s / 8; pts.push([RL * Math.sin(p), y, RL * Math.cos(p)]); }
    for (let s = 0; s < 8; s++) tube(V(...pts[s]), V(...pts[s + 1]), 0.035, C.iron);
    const front = pts.map(([x, y, z]) => [x, y, z + 0.04]).filter(p => p[2] > RL * 0.55);
    for (let s = 0; s + 1 < front.length; s++) if (Math.abs(front[s][1] - front[s + 1][1]) < 0.4) k.hold(front[s][0], front[s][1], front[s + 1][0], front[s + 1][1], (front[s][2] + front[s + 1][2]) / 2, 'metal');
  }
  ring([[RL - 0.2, YL1], [2.18, YL1], [2.18, YL1 + 0.16], [2.0, YL1 + 0.22], [1.6, 43.5], [1.0, 43.95], [0.45, 44.3], [0.24, 44.45], [0, 44.47]], mIronRed, 96);
  const CUP = [[2.18, YL1 + 0.16], [2.0, YL1 + 0.22], [1.6, 43.5], [1.0, 43.95], [0.45, 44.3], [0.24, 44.45]];
  for (let i = 0; i < 12; i++) {
    const phi = i * Math.PI / 6;
    const pts = CUP.map(([r, y]) => [(r + 0.04) * Math.sin(phi), y + 0.03, (r + 0.04) * Math.cos(phi)]);
    for (let s = 0; s + 1 < pts.length; s++) tube(V(...pts[s]), V(...pts[s + 1]), 0.035, C.iron);
    if (Math.cos(phi) > 0.4) HL(pts.map(([x, y, z]) => [x, y, z + 0.03]), 'metal');
  }
  harc(-0.75, 0.75, YL1 + 0.16, 2.2, 'metal');
  B.add('sph', 0, 44.76, 0, 0.64, 0.6, 0.64, C.iron);
  for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; B.add('cyl', 0.31 * Math.sin(a), 44.76, 0.31 * Math.cos(a), 0.09, 0.02, 0.09, '#0A0C0E', [Math.PI / 2, a, 0, 'YXZ']); }
  B.add('cyl', 0, 45.15, 0, 0.18, 0.18, 0.18, C.iron);
  B.add('cyl', 0, 45.9, 0, 0.06, 1.5, 0.06, C.iron);
  B.add('cone8', 0, 46.75, 0, 0.08, 0.3, 0.08, '#9C7A3A');
  for (const a of [0, Math.PI / 2]) B.add('box', 0, 45.45, 0, 0.75 * Math.abs(Math.cos(a)) + 0.03, 0.03, 0.75 * Math.abs(Math.sin(a)) + 0.03, C.iron);
  B.add('tor', 0, 45.18, 0, 0.36, 0.36, 0.36, C.iron, [Math.PI / 2, 0, 0]);
  const finish = k.hold(-0.2, 45.2, 0.2, 45.2, 0.36, 'metal', { kind: 'finish' });
  const vane = new THREE.Group(); vane.position.set(0, 45.95, 0); root.add(vane);
  { const a = k.mesh(GEO.box, mIron, vane); a.scale.set(0.9, 0.03, 0.03); const tail = k.mesh(GEO.box, mIron, vane); tail.scale.set(0.24, 0.22, 0.015); tail.position.x = -0.42; const tip = k.mesh(GEO.cone8, mIron, vane); tip.scale.set(0.08, 0.16, 0.08); tip.rotation.z = -Math.PI / 2; tip.position.x = 0.48; }
  // the optic and the lamp: they turn, and the beams turn with them
  const optic = new THREE.Group(); optic.position.set(0, LAMP_Y, 0); root.add(optic);
  {
    const prism = new THREE.MeshBasicMaterial({ color: '#E8B870', transparent: true, opacity: 0.55, depthWrite: false, fog: false });
    for (let i = -4; i <= 4; i++) { const m = new THREE.Mesh(GEO.tor, prism); m.rotation.x = Math.PI / 2; m.scale.set(1.5 - Math.abs(i) * 0.08, 1.5 - Math.abs(i) * 0.08, 1); m.position.y = i * 0.15; optic.add(m); }
    for (const s of [-1, 1]) { const m = new THREE.Mesh(GEO.cyl, new THREE.MeshBasicMaterial({ color: '#FFE2A8', transparent: true, opacity: 0.85, fog: false })); m.scale.set(0.9, 0.04, 0.9); m.rotation.z = Math.PI / 2; m.position.x = s * 0.72; optic.add(m); }
    const core = new THREE.Mesh(GEO.sph, new THREE.MeshBasicMaterial({ color: '#FFF4DC', fog: false })); core.scale.setScalar(0.34); optic.add(core);
    B.add('cyl', 0, YG + 0.55, 0, 0.5, 1.1, 0.5, '#2A2F33'); B.add('cyl', 0, (YG + 1.1 + LAMP_Y - 0.7) / 2, 0, 0.12, LAMP_Y - 0.7 - YG - 1.1, 0.12, '#2A2F33');
    fx(optic);
  }
  const lampGlow = sprite('#FFD7A0', 9, V(0, LAMP_Y, 0), 0.75), glare = sprite('#FFE6BE', 40, V(0, LAMP_Y, 0), 0);
  const beams = new THREE.Group(); beams.position.set(0, LAMP_Y, 0); root.add(beams);
  {
    const g = new THREE.ConeGeometry(13, 170, 40, 1, true); g.translate(0, -85, 0); g.rotateZ(Math.PI / 2);
    const mat = new THREE.ShaderMaterial({ vertexShader: beamVert, fragmentShader: beamFrag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false, uniforms: { uCol: { value: new THREE.Color('#FFE2AE') }, uI: { value: 0.55 } } });
    for (const s of [0, Math.PI]) { const m = new THREE.Mesh(g, mat); m.rotation.y = s; m.frustumCulled = false; beams.add(m); }
    fx(beams);
  }
  const lampLight = light(C.lamp, 260, 40, V(0, LAMP_Y, 0));
  // tower and lantern solids
  SOLR(TOPY, TY0, () => 3.36);
  SOLR(TY0, 37.6, y => TR(y) + 0.14);
  SOLR(37.6, TY1, y => TR(TY1) + (y - 37.6) / 1.7 * 0.74);
  SOLR(TY1, YG + 1.15, () => 3.3);
  SOLR(YG + 1.15, YL1, () => RL + 0.05);
  SOLR(YL1, 44.5, y => 2.2 - (y - YL1) * 1.2);
  SOLR(44.5, 45.2, () => 0.34);
  for (const [, yc] of WINDOWS) SOLR(yc - 0.65, yc + 0.7, y => TR(y) + 0.22);

  for (const [mat, list] of parts) { const m = k.mesh(mergeGeos(list), mat); m.castShadow = m.receiveShadow = true; }

  // =========================================================
  // THE NIGHT AROUND: headlands, a wreck, a far light, the boat and the buoy, mist, rain, spray
  // =========================================================
  const far = (hex, z) => new THREE.Color(hex).lerp(fogCol, clamp((-z - 40) / 200, 0, 0.85)).getHex();
  for (const [x, z, sx, sy, sz] of [[-70, -90, 40, 26, 30], [-120, -150, 70, 44, 40], [-210, -210, 90, 60, 50], [90, -120, 50, 30, 30], [160, -190, 80, 52, 40], [260, -260, 110, 70, 60], [0, -95, 70, 22, 30], [40, -160, 90, 34, 40]]) {
    const m = k.mesh(boulderGeo, toon(far('#20282C', z), { vertexColors: true })); m.scale.set(sx, sy, sz); m.position.set(x, SEA - sy * 0.25, z); m.rotation.y = rand() * 6; m.castShadow = false;
  }
  {
    const g = new THREE.Group(); g.position.set(38, SEA - 0.2, -62); g.rotation.set(0.1, -0.7, 0.32); root.add(g);
    const hull = k.mesh(new THREE.SphereGeometry(1, 24, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), toon('#1B1C1C', { side: THREE.DoubleSide }), g); hull.scale.set(3.2, 2.6, 13);
    const deck = k.mesh(GEO.box, toon('#26221E'), g); deck.scale.set(6.0, 0.2, 24); deck.position.y = -0.05;
    const mast = k.mesh(GEO.cyl, toon('#1E1C1A'), g); mast.scale.set(0.3, 11, 0.3); mast.position.set(0, 5.4, 3); mast.rotation.z = 0.15;
    const stub = k.mesh(GEO.cyl, toon('#1E1C1A'), g); stub.scale.set(0.26, 4.5, 0.26); stub.position.set(0.2, 2.2, -5);
    const yard = k.mesh(GEO.cyl, toon('#1E1C1A'), g); yard.scale.set(0.14, 6, 0.14); yard.position.set(0.6, 8.2, 3); yard.rotation.set(0, 0, 1.3);
  }
  const farLight = sprite('#FFE0B0', 10, V(-230, 26, -330), 0);
  const buoy = new THREE.Group(), buoyLamp = sprite('#FF4A3A', 2.2, V(0, 0, 0), 0);
  {
    const m1 = k.mesh(GEO.cone, toon('#6A1E1A'), buoy); m1.scale.set(1.1, 1.6, 1.1); m1.position.y = 0.9;
    const m2 = k.mesh(GEO.cyl, toon('#1A1C1E'), buoy); m2.scale.set(1.4, 0.5, 1.4);
    const cage = k.mesh(GEO.tor, mIron, buoy); cage.scale.setScalar(0.6); cage.position.y = 1.9; cage.rotation.x = Math.PI / 2;
    root.remove(buoyLamp); buoyLamp.position.y = 2.0; buoy.add(buoyLamp);
    buoy.position.set(-17, SEA, -14); root.add(buoy);
  }
  const boat = new THREE.Group();
  {
    const hull = k.mesh(new THREE.SphereGeometry(1, 18, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), toon('#3E4A52', { side: THREE.DoubleSide }), boat); hull.scale.set(0.75, 0.45, 1.9);
    const rim = k.mesh(GEO.tor, toon('#5B4636'), boat); rim.scale.set(1.5, 3.8, 1.6); rim.rotation.x = Math.PI / 2;
    for (const z of [-0.6, 0.4]) { const t = k.mesh(GEO.box, toon('#5B4636'), boat); t.scale.set(1.4, 0.05, 0.22); t.position.set(0, -0.1, z); }
    const oar = k.mesh(GEO.cyl, toon('#6B5644'), boat); oar.scale.set(0.05, 2.4, 0.05); oar.position.set(0.3, 0.0, 0.1); oar.rotation.set(1.45, 0, 0.3);
    boat.position.set(7.4, SEA, 9.6); boat.rotation.y = 0.5; root.add(boat);
    B.add('tor', 4.6, 0.06, 6.6, 0.16, 0.16, 0.16, C.iron, [Math.PI / 2, 0, 0]);
  }
  const rope = new THREE.Mesh(GEO.cyl, toon('#6E6248')); root.add(rope);
  // mist banks drifting across the headland and the water
  const mists = [];
  {
    const mt = mistTex();
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: mt, color: '#7E92A4', transparent: true, opacity: 0.2 + rand() * 0.2, depthWrite: false, fog: true }));
      const z = -6 - rand() * 90, w = 40 + rand() * 60;
      m.scale.set(w, w * 0.3, 1); m.position.set(-80 + rand() * 160, SEA + 2 + rand() * (i < 6 ? 6 : 36), z);
      m.renderOrder = 2; root.add(fx(m)); mists.push({ m, v: 0.4 + rand() * 0.8 });
    }
  }
  // rain
  const RAIN = 900, rainPos = new Float32Array(RAIN * 6), rainSeed = Float32Array.from({ length: RAIN * 3 }, () => Math.random());
  const rainGeo = new THREE.BufferGeometry(); rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: '#90A6BC', transparent: true, opacity: 0.3, fog: true, depthWrite: false }));
  rain.frustumCulled = false; root.add(fx(rain));
  // spray
  const NS = 1400, sp = new Float32Array(NS * 3), sv = new Float32Array(NS * 3), sl = new Float32Array(NS), sz = new Float32Array(NS), sAge = new Float32Array(NS).fill(9), sMax = new Float32Array(NS).fill(1);
  const sprayGeo = new THREE.BufferGeometry();
  sprayGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3)); sprayGeo.setAttribute('aLife', new THREE.BufferAttribute(sl, 1)); sprayGeo.setAttribute('aSize', new THREE.BufferAttribute(sz, 1));
  const sprayMat = new THREE.ShaderMaterial({ vertexShader: sprayVert, fragmentShader: sprayFrag, transparent: true, depthWrite: false, uniforms: { uCol: { value: new THREE.Color('#BFCCD4') }, uScale: { value: 400 }, uFogCol: { value: fogCol.clone() }, uFogNear: { value: fog.near }, uFogFar: { value: fog.far } } });
  const spray = new THREE.Points(sprayGeo, sprayMat); spray.frustumCulled = false; root.add(fx(spray));
  let sNext = 0;
  const burst = (x, y, z, n, up, spread, size = 1) => {
    for (let i = 0; i < n; i++) {
      const j = sNext; sNext = (sNext + 1) % NS;
      sp[j * 3] = x + (Math.random() - 0.5) * spread; sp[j * 3 + 1] = y + Math.random() * 0.3; sp[j * 3 + 2] = z + (Math.random() - 0.5) * spread * 0.5;
      sv[j * 3] = (Math.random() - 0.5) * 2; sv[j * 3 + 1] = up * (0.5 + Math.random() * 0.7); sv[j * 3 + 2] = 0.5 + Math.random() * 2.2;
      sAge[j] = 0; sMax[j] = 1.1 + Math.random() * 1.4; sz[j] = (0.6 + Math.random() * 1.1) * size;
    }
  };
  const emitters = BOULDERS.slice(0, 10).map(([x, z, r, h]) => ({ x, z, r, h, next: Math.random() * 4 }));
  // the wash that pours over the shelf after a big one
  const flood = new THREE.Mesh(new THREE.PlaneGeometry(12, 4.6), new THREE.MeshBasicMaterial({ map: floodTex(), color: '#C8D6DE', transparent: true, opacity: 0, depthWrite: false, fog: true }));
  flood.material.map.wrapS = flood.material.map.wrapT = THREE.RepeatWrapping; flood.material.map.repeat.set(3, 1.2);
  flood.rotation.x = -Math.PI / 2; flood.position.set(-0.8, 0.04, 5.6); root.add(fx(flood));

  B.build();
  for (const m of k.movers) m.batch.build();

  // gulls asleep on the wall and the railing
  const perch = [];
  for (const x of [-7.2, -3.1, 2.6, 6.8]) perch.push([x, TOPY + 0.79, edgeZ(x) - 0.3]);
  for (const a of [-0.5, 0.35]) perch.push([3.16 * Math.sin(a), YG + 1.13, 3.16 * Math.cos(a)]);
  for (const [x, z, r, h] of BOULDERS.slice(0, 5)) perch.push([x, SEA + h * 0.95, z]);
  flock(k, perch, { color: '#E4E8EA', wing: '#8E98A2', neck: '#E4E8EA', size: 1.2 });
  dropper(k, {
    every: 10,
    spots: () => [-0.9, -0.3, 0.3, 0.9].map(p => [3.3 * Math.sin(p), 37.4, 3.3 * Math.cos(p)]),
    make: () => { const g = new THREE.Group(); for (let i = 0; i < 3; i++) { const m = k.mesh(GEO.dodo, toon('#B7B3A8'), g); m.scale.setScalar(0.1 + Math.random() * 0.1); m.position.set((Math.random() - 0.5) * 0.25, Math.random() * 0.2, 0); } return g; },
    sound: ['crumble', 1.2],
  });

  // =========================================================
  // EVENTS: the swell, the gusts
  // =========================================================
  let lastP = 0, lastGust = 0;
  k.tickers.push((dt, host, rig) => {
    const s = surge(k.time), g = gustAt(k.time), env = impactEnv(s.p);
    if (host && rig && lastP <= IMPACT && s.p > IMPACT && rig.pos.y < 6) k.emit({ type: 'wave', say: 'SWELL!' });
    if (host && rig && rig.pos.y > 18 && g > 0.05 && lastGust <= 0.05) k.emit({ type: 'gust', say: 'GUST!' });
    lastP = s.p; lastGust = g;
    for (const h of k.holds) h.strain = (h.ay < 3.2 ? 0.1 + 0.55 * env : 0) + (h.ay > 18 ? 0.36 * g * sm(18, 46, h.ay) : 0);
  });
  k.onEvent.wave = () => {};
  k.onEvent.gust = () => {};

  // =========================================================
  // SOUND: surf, crash, wind, foghorn, the bell buoy
  // =========================================================
  let snd = null;
  const startSound = a => {
    const { ctx, master } = a, len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let b = 0; for (let i = 0; i < len; i++) { b = 0.97 * b + 0.03 * (Math.random() * 2 - 1); d[i] = b * 6; }
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520;
    const gain = ctx.createGain(); gain.gain.value = 0;
    src.connect(lp).connect(gain).connect(master); src.start();
    const crash = vol => {
      const s = ctx.createBufferSource(); s.buffer = buf; const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 700; f.Q.value = 0.5;
      const g = ctx.createGain(), t = ctx.currentTime; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.12); g.gain.exponentialRampToValueAtTime(0.001, t + 2.6);
      s.connect(f).connect(g).connect(master); s.start(t, Math.random()); s.stop(t + 2.8);
    };
    const horn = () => {
      const t = ctx.currentTime, g = ctx.createGain(), f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 380;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.13, t + 0.5); g.gain.setValueAtTime(0.13, t + 2.4); g.gain.linearRampToValueAtTime(0.0, t + 3.8);
      for (const [hz, type] of [[87, 'sawtooth'], [130.5, 'sawtooth'], [43.5, 'sine']]) { const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(hz * 1.04, t); o.frequency.linearRampToValueAtTime(hz, t + 0.6); o.frequency.linearRampToValueAtTime(hz * 0.97, t + 3.8); o.connect(f); o.start(t); o.stop(t + 3.9); }
      f.connect(g).connect(master);
    };
    return { src, gain, crash, horn, wind: makeWind(ctx, master, 0.32) };
  };
  const dispose = k.dispose;
  k.dispose = () => { snd?.wind.stop(); try { snd?.src.stop(); } catch {} lantern.removeFromParent(); lgeo.forEach(g => g.dispose()); lmat.forEach(m => m.dispose()); dispose(); };

  // =========================================================
  // EVERY FRAME
  // =========================================================
  // the climber's lantern: hooked to the pack, swinging as they move
  const lantern = new THREE.Group(), swing = new THREE.Group(); lantern.add(swing);
  const lgeo = [], lmat = [];
  const lpart = (geo, mat, x, y, z, rx = 0) => { lgeo.push(geo); lmat.push(mat); const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.x = rx; m.castShadow = true; swing.add(m); return m; };
  {
    const iron = toon('#24282B'), brass = toon('#A8803C');
    lpart(new THREE.TorusGeometry(0.014, 0.004, 6, 12), iron, 0, -0.006, 0);
    lpart(new THREE.TorusGeometry(0.036, 0.0035, 6, 18, Math.PI), iron, 0, -0.058, 0);
    lpart(new THREE.CylinderGeometry(0.008, 0.012, 0.022, 8), iron, 0, -0.03, 0);
    lpart(new THREE.CylinderGeometry(0.014, 0.042, 0.03, 12), iron, 0, -0.056, 0);
    const glass = lpart(new THREE.SphereGeometry(0.034, 16, 12), new THREE.MeshBasicMaterial({ color: '#FFC77A' }), 0, -0.1, 0);
    glass.scale.y = 1.3; glass.castShadow = false; glass.layers.set(FX_LAYER);
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; lpart(new THREE.CylinderGeometry(0.0028, 0.0028, 0.074, 5), iron, Math.cos(a) * 0.04, -0.1, Math.sin(a) * 0.04); }
    lpart(new THREE.TorusGeometry(0.04, 0.003, 5, 16), iron, 0, -0.1, 0, Math.PI / 2);
    lpart(new THREE.CylinderGeometry(0.044, 0.04, 0.026, 14), brass, 0, -0.147, 0);
    lpart(new THREE.CylinderGeometry(0.004, 0.004, 0.012, 6), brass, 0.046, -0.147, 0).rotation.z = Math.PI / 2;
  }
  const climberLight = new THREE.PointLight('#FFC88A', 16, 9, 2); climberLight.position.set(0, -0.12, 0.4); swing.add(climberLight);
  const lglow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: '#FFB866', transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false })); lglow.scale.setScalar(0.42); lglow.position.y = -0.1; lglow.layers.set(FX_LAYER); swing.add(lglow);
  lgeo.push(lglow.geometry); lmat.push(lglow.material);
  const lst = { th: 0.2, thv: 0, ph: 0.1, phv: 0, p: null, v: V(), a: V() };
  const hookP = V(), _p = V(), _nv = V();
  const hang = rig => {
    const r0 = rig.torso.rotation.z, p0 = rig.torso.position.clone();
    rig.torso.rotation.z = 0; rig.torso.position.set(0, 0, 0); rig.torso.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(rig.torso);
    rig.torso.rotation.z = r0; rig.torso.position.copy(p0); rig.torso.updateMatrixWorld(true);
    lantern.position.set(0.17, 0.05, box.max.z - 0.03); lantern.scale.setScalar(1.55);
    rig.torso.add(lantern); lst.p = null;
  };
  const swingLamp = (dt, t, rig) => {
    if (lantern.parent !== rig.torso) hang(rig);
    dt = Math.min(dt, 0.05);
    lantern.getWorldPosition(_p);
    if (lst.p && dt > 0) { _nv.subVectors(_p, lst.p).divideScalar(dt); lst.a.lerp(_nv.clone().sub(lst.v).divideScalar(dt), 0.5); lst.v.copy(_nv); }
    lst.p = (lst.p ?? V()).copy(_p);
    const ax = clamp(lst.a.x, -40, 40), ay = clamp(lst.a.y, -40, 40), L = 0.3, g = gustAt(t);
    lst.thv += (-(9.8 / L) * Math.sin(lst.th) - (ax / L) * Math.cos(lst.th) + g * 6 * Math.sin(t * 2.7) - 1.6 * lst.thv) * dt;
    lst.phv += (-(9.8 / L) * Math.sin(lst.ph - 0.06) + Math.abs(ay) * 0.05 * Math.sin(t * 1.9) + g * 3 * Math.sin(t * 3.4 + 1) - 1.6 * lst.phv) * dt;
    lst.th = clamp(lst.th + lst.thv * dt, -1.1, 1.1); lst.ph = clamp(lst.ph + lst.phv * dt, -0.05, 0.7);
    swing.rotation.set(lst.ph, 0, lst.th - rig.ang, 'ZXY');
    climberLight.intensity = 15 + 1.4 * Math.sin(t * 11) * Math.sin(t * 4.3);
    lglow.material.opacity = 0.5 + 0.08 * Math.sin(t * 11) * Math.sin(t * 4.3);
  };
  const _v = V(), _d = V();
  let prevImpact = 0, hornAt = 4, bellAt = 9, prevShut = 0, prevShutV = 0;
  k.anim((dt, t, rig) => {
    const s = surge(t), env = impactEnv(s.p), g = gustAt(t);
    seaU.uTime.value = t; seaU.uSurgeA.value = s.a; seaU.uSurgeZ.value = s.z; seaU.uImpact.value = env;
    const ba = t * 2 * Math.PI / BEAM_PERIOD;
    beams.rotation.y = ba; optic.rotation.y = ba;
    seaU.uBeam.value.set(Math.cos(ba), -Math.sin(ba));
    // glare when a beam swings across the viewer
    if (rig) {
      _v.set(Math.cos(ba), 0, -Math.sin(ba)); _d.set(rig.pos.x, rig.pos.y + 6, rig.z + 12).sub(optic.position).normalize();
      const a = Math.abs(_v.dot(_d)), flash = Math.pow(Math.max(0, a), 60);
      glare.material.opacity = flash * 0.85; glare.scale.setScalar(26 + flash * 30);
    }
    lampGlow.material.opacity = 0.65 + 0.1 * Math.sin(t * 7.3) * Math.sin(t * 3.1);
    lampLight.intensity = 240 + 30 * Math.sin(t * 5.7);
    // lights by the climber, the gate and the cottage
    if (rig) swingLamp(dt, t, rig);
    lampPivot.rotation.z = 0.12 * Math.sin(t * 1.6) + 0.25 * g * Math.sin(t * 4.2);
    lampPivot.rotation.x = 0.08 * Math.sin(t * 1.1 + 1);
    gateLight.intensity = 8 + 1.2 * Math.sin(t * 9) * Math.sin(t * 3.7);
    cottageLight.intensity = 13 + 2.5 * Math.sin(t * 6.1) * Math.sin(t * 2.3);
    gate.rotation.y = -1.25 + 0.12 * Math.sin(t * 0.7) + 0.2 * g;
    vane.rotation.y = 2.4 + 0.25 * Math.sin(t * 0.5) + 0.4 * g * Math.sin(t * 3);
    dangling.rotation.z = 0.15 * Math.sin(t * 1.4) + 0.3 * g * Math.sin(t * 3.3);
    // the shutter that will not stay shut
    const sh = 0.2 + 1.4 * (0.5 + 0.5 * Math.sin(t * 1.15 + 0.9 * Math.sin(t * 0.41))) ** (1.5 - g);
    shutter.rotation.y = shutter.userData.base + sh;
    const shv = sh - prevShut;
    if (prevShutV < 0 && shv >= 0 && sh < 0.4 && audioOut()) play('wood', { vol: 0.25 * clamp(1 - Math.abs((rig?.pos.y ?? 22) - 22.6) / 14, 0.1, 1), rate: 0.8 });
    prevShut = sh; prevShutV = shv;
    // far light and buoy
    farLight.material.opacity = Math.pow(Math.max(0, Math.sin(t * 2 * Math.PI / 5)), 30) * 0.8;
    buoyLamp.material.opacity = (t % 4) < 0.5 ? 0.9 : 0.05;
    const bh = waveH(buoy.position.x, buoy.position.z, t);
    buoy.position.y = bh - 0.5; buoy.rotation.z = 0.12 * Math.sin(t * 1.3); buoy.rotation.x = 0.1 * Math.sin(t * 0.9);
    const h0 = waveH(boat.position.x, boat.position.z - 0.9, t), h1 = waveH(boat.position.x, boat.position.z + 0.9, t);
    boat.position.y = (h0 + h1) / 2 + 0.12; boat.rotation.x = Math.atan2(h0 - h1, 1.8); boat.rotation.z = 0.08 * Math.sin(t * 1.1);
    {
      const a = V(4.6, 0.06, 6.6), b = V(boat.position.x - 0.5, boat.position.y + 0.2, boat.position.z - 1.4), d = V().subVectors(b, a), L = d.length();
      rope.position.copy(a).add(b).multiplyScalar(0.5); rope.scale.set(0.03, L, 0.03); rope.quaternion.setFromUnitVectors(UP, d.normalize());
    }
    for (const m of mists) { m.m.position.x += m.v * dt * (1 + 2 * g); if (m.m.position.x > 110) m.m.position.x = -110; }
    flood.material.opacity = 0.75 * env * env; flood.material.map.offset.y -= dt * 0.6;
    // smoke
    for (const p of smoke) {
      p.t = (p.t + dt * 0.12) % 1;
      p.s.position.set(-8.5 + p.t * (2.5 + 4 * g), TOPY + 4.6 + p.t * 4, -1.0 - p.t * 1.5);
      p.s.scale.setScalar(0.6 + p.t * 3); p.s.material.opacity = 0.35 * Math.sin(Math.PI * p.t);
    }
    // spray: small bursts on the boulders, a wall of it when the swell lands
    for (const e of emitters) if ((e.next -= dt) < 0) { e.next = 2 + Math.random() * 4; burst(e.x + (Math.random() - 0.5) * e.r, SEA + e.h * 0.6, e.z + e.r * 0.7, 14 + Math.floor(e.r * 10), 3 + e.r * 1.5, e.r); }
    if (env > 0 && prevImpact === 0) {
      for (const [x, z] of shelfOutline.slice(1, -1)) burst(x, 0.2, z, 60, 9, 1.4, 1.5);
      for (let x = -12; x < 12; x += 1.5) if (x < -6.8 || x > 5.2) burst(x, SEA + 0.5, F(x, SEA) + 0.6, 30, 7, 1.4, 1.3);
      if (snd) snd.crash(0.5 * clamp(1 - (rig?.pos.y ?? 0) / 40, 0.15, 1));
    }
    prevImpact = env;
    for (let j = 0; j < NS; j++) {
      if (sAge[j] > sMax[j]) { sl[j] = 0; continue; }
      sAge[j] += dt;
      sv[j * 3 + 1] -= 9.8 * dt * 0.75; sv[j * 3] += g * 3 * dt;
      sp[j * 3] += sv[j * 3] * dt; sp[j * 3 + 1] += sv[j * 3 + 1] * dt; sp[j * 3 + 2] += sv[j * 3 + 2] * dt;
      sl[j] = Math.sin(Math.PI * sAge[j] / sMax[j]);
      sz[j] *= 1 + dt * 0.6;
    }
    sprayGeo.attributes.position.needsUpdate = sprayGeo.attributes.aLife.needsUpdate = sprayGeo.attributes.aSize.needsUpdate = true;
    // rain, slanted by the wind, around wherever the climber is
    const cx = rig ? rig.pos.x : 0, cy = rig ? rig.pos.y : 10, cz = rig ? rig.z : 5, wx = 0.25 + 1.4 * g;
    for (let i = 0; i < RAIN; i++) {
      const fall = (rainSeed[i * 3] * 20 - t * (16 + rainSeed[i * 3 + 1] * 6)) % 20;
      const y = cy + 10 + (fall < 0 ? fall + 20 : fall) - 20, x = cx - 14 + rainSeed[i * 3 + 1] * 28 + wx * (y - cy) * -0.3, z = cz - 3 + rainSeed[i * 3 + 2] * 14;
      rainPos.set([x, y, z, x - wx * 0.35, y + 0.55, z], i * 6);
    }
    rainGeo.attributes.position.needsUpdate = true;
    rain.material.opacity = 0.22 + 0.2 * g;
    // sound
    const a = audioOut();
    if (!a) return;
    snd ??= startSound(a);
    const y = rig ? rig.pos.y : 10;
    snd.gain.gain.value = (0.16 + 0.25 * env + 0.06 * Math.sin(t * 0.7)) * clamp(1.1 - y / 55, 0.25, 1);
    snd.wind.update(dt, g * sm(12, 30, y), clamp(y / 46, 0, 1), 0);
    if ((hornAt -= dt) < 0) { hornAt = 26; snd.horn(); }
    if ((bellAt -= dt) < 0) { bellAt = 7 + Math.random() * 9; bellTone(79 + Math.floor(Math.random() * 3) * 2, 0.025); }
  });

  // =========================================================
  // LEVEL
  // =========================================================
  const cpGrips = [[null, null, [0.35, 0], [-0.35, 0]],
    [[-(R0 + 0.15) * Math.sin(0.62 / R0), TY0 + 1.6], [(R0 + 0.15) * Math.sin(0.62 / R0), TY0 + 1.6], [0.3, 14.8], [-0.3, 14.8]],
    [[EYES[7][0] * TR(28), 28.05], [EYES[6][0] * TR(28), 28.05], [0.3, 27.11], [-0.3, 27.11]],
    [[-0.35, YG + 1.12], [0.35, YG + 1.12], [0.3, YG], [-0.3, YG]]];
  const ledge0 = ledges.filter(h => h.ay < 2.4 && Math.abs(h.ax) < 2.5).sort((p, q) => Math.abs(p.ax) - Math.abs(q.ax));
  k.ledge(-6.2, 4.6, 0, 6.2, 'stone', { cp: 0 });
  return Object.assign(k, {
    name: 'LIGHTHOUSE',
    fog, ink: '#05080C', sunOffset: [-13, 8, 7],
    lights: { ambient: ['#6F84A6', 1.35], sun: ['#AFC3E4', 2.1] },
    depthRange: [-1, 9],
    camFar: 760,
    checkpoints: [
      { name: 'THE SHELF', y: 0, grips: cpGrips[0] },
      { name: 'CLIFF TOP', y: 14.8, grips: cpGrips[1] },
      { name: 'THE RED BAND', y: 27.1, grips: cpGrips[2] },
      { name: 'THE GALLERY', y: YG, grips: cpGrips[3] },
    ],
    title: { grips: ledge0.length ? [[ledge0[0].ax, ledge0[0].ay], [ledge0[0].bx, ledge0[0].by], [0.35, 0], null] : cpGrips[0] },
    sections: [
      { name: 'THE SHELF', y: 0 }, { name: 'SPLASH ZONE', y: 1.8 }, { name: 'THE CUT STAIR', y: 5.2 }, { name: 'THE CHAIN', y: 9.4 },
      { name: 'CLIFF TOP', y: 14.5 }, { name: 'THE DOOR', y: 15.4 }, { name: 'STORM WINDOWS', y: 20 }, { name: 'THE RED BAND', y: 27.1 },
      { name: 'IRON RUNGS', y: 31.2 }, { name: 'THE GALLERY', y: 37.6 }, { name: 'THE LANTERN', y: YL0 }, { name: 'THE CUPOLA', y: YL1 },
    ],
    finish, top: 46.5, bounds: [-9, 9],
  });
}
