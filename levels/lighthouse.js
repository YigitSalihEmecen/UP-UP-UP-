import * as THREE from 'three';
import { makeKit, toon, canvasTex, rng, GEO, mergeGeos, tubeGeo, flock, dropper } from '../kit.js';
import { audioOut, play, bell as bellTone } from '../audio.js';
import { makeWind } from '../wind.js';
import { FX_LAYER } from '../post.js';
import { block, rock, rough, crease, turned, moulding, plate, foliage, tuft, paint, weather, join, place, paintMat, scatter, fbm } from '../shape.js';

// A storm-light on a headland at night: a wet shelf where the swell breaks, a stratified cliff with the keeper's
// ladder and cut stair, the plateau with his cottage, then the whitewashed tower, its gallery and the lantern.
const C = {
  fog: '#20333F', sky: '#20333F', zenith: '#070D18', rock: '#FFFFFF', grass: '#3A4632', grassDry: '#5E5C40',
  white: '#D8D4C8', red: '#8A3A31', iron: '#2B3135', ironRed: '#5E2A24', rust: '#7A4A2E', copper: '#4F8C7A',
  wood: '#5B4636', woodDark: '#3A2C22', slate: '#2E343A', stone: '#6E6E68', lamp: '#FFCF8A', warm: '#FFB45E',
  moon: '#C9D8EF', foam: '#AFC0C8', deep: '#061117', shallow: '#173A3F',
};
const SEA = -1.4;
const TILE = 2.4;
const D = Math.PI / 180;
const clamp = THREE.MathUtils.clamp, sm = (a, b, v) => (a < b ? THREE.MathUtils.smoothstep(v, a, b) : 1 - THREE.MathUtils.smoothstep(v, b, a)); // either way round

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
const TOPY = 14.5, CRACK_X = -1.8, LADDER_X = 5.3;
const STAIR = [];
for (const [x0, y0, dir, n] of [[-2.7, 0.35, -1, 10], [-7.0, 3.55, 1, 9], [-3.0, 6.45, -1, 9], [-7.0, 9.35, 1, 9], [-3.0, 12.25, -1, 6]]) for (let i = 0; i < n; i++) STAIR.push([x0 + dir * i * 0.47, y0 + i * 0.32]);
// beds of rock, each split by joints into blocks with their own depth, tilt and height
const BEDS = (() => {
  const r = rng(94), out = [];
  for (let y = 0.2; y < TOPY - 0.1;) {
    const joints = [-32], left = TOPY - y, h = left < 1.7 ? left : 0.42 + r() * r() * 1.25;
    while (joints.at(-1) < 32) { const x = joints.at(-1); joints.push(x + (Math.abs(x + 1) > 10 ? 2 + r() * 2 : 0.6 + r() * r() * 3.4)); }
    out.push({ y, joints, blocks: joints.slice(1).map(() => { const q = r(); return { d: q < 0.32 ? r() * 0.05 : q < 0.7 ? 0.12 + r() * 0.14 : 0.3 + r() * 0.18, tx: (r() - 0.5) * 0.26, ty: (r() - 0.5) * 0.24, up: (r() - 0.5) * 0.18, tone: r() }; }) });
    y += h;
  }
  return out;
})();
const blockAt = (k, x) => { const J = BEDS[k].joints; let j = 0; while (J[j + 1] <= x) j++; return j; };
// the foot of bed k at x (also the top of the one below)
function bedY(x, k) {
  if (k <= 0) return 0.2;
  if (k >= BEDS.length) return TOPY;
  const y = BEDS[k].y, b = BEDS[k - 1];
  return y + sm(0.2, 3.4, y) * sm(TOPY, 11.4, y) * (0.13 * clamp(x, -10, 10) + 0.16 * vn(x * 0.45, k * 5.1) + b.blocks[blockAt(k - 1, x)].up);
}
const bedAt = (x, y) => { let k = 0; while (k < BEDS.length - 1 && y >= bedY(x, k + 1)) k++; return k; };
const CAVES = [[-6.3, 1.75, 0, 1.95, 2.6], [7.9, 1.3, -1.6, 4.1, 3]]; // x, half width, floor, height, depth
const caveAt = (x, y) => CAVES.reduce((m, [cx, a, y0, h, d]) => Math.max(m, d * sm(0, 0.4, 1 - ((x - cx) / a) ** 2 - (Math.max(0, y - y0) / h) ** 2 + 0.12 * vn(x * 2, y * 2))), 0);
const inSlab = (x, y) => sm(-1.3, -0.9, x) * sm(2.6, 2.2, x) * sm(5.3, 5.7, y) * sm(9.3, 8.9, y);
const nearStair = (x, y, reach, fn) => { let m = 0; if (x < -1.9 && x > -8) for (const [sx, sy] of STAIR) if (Math.abs(x - sx) < reach && y > sy - 1.3 && y < sy + 1.5) m = Math.max(m, fn(Math.abs(x - sx), y - sy)); return m; };
const stairWay = (x, y) => nearStair(x, y, 0.75, (dx, dy) => sm(0.75, 0.4, dx) * sm(-0.9, -0.5, dy) * sm(1.5, 1, dy));
// the ledge the stair was cut from
const stairMass = (x, y) => nearStair(x, y, 0.5, (dx, dy) => (dy < -0.1 ? sm(0.5, 0.2, dx) * sm(-1.25, -0.5, dy) : 0));
// buttresses: [x at the foot, lean, half width, how far out]
const PIERS = [[-0.2, 0.1, 1.5, 0.42], [3.6, -0.06, 0.8, 0.3], [-4.6, 0.12, 0.9, 0.34], [7.6, -0.1, 1.6, 0.3], [-8.6, 0.05, 1.3, 0.4]];
function shapeZ(x, y) {
  let z = 5.0 - 0.045 * y + 0.2 * vn(x * 0.3 + 3, y * 0.2) + 0.05 * vn(x * 1.9 + 5, y * 1.9) + 0.3 * stairMass(x, y);
  for (const [x0, lean, w, out] of PIERS) if (Math.abs(x - x0 - lean * y) < w + 0.45) z += out * sm(w + 0.16, w - 0.16, Math.abs(x - x0 - lean * y + 0.25 * vn(y * 0.7, x0))) * sm(0.1, 1.6, y);
  z -= 0.12 * Math.max(0, Math.abs(x) - 7) ** 2;
  if (y > 3 && y < 10.2) z -= 0.5 * Math.exp(-(((x - CRACK_X) / 0.19) ** 2)) * sm(3, 3.6, y) * sm(10.2, 9.6, y);
  return z - 0.45 * sm(13.6, TOPY, y) ** 2 - caveAt(x, y);
}
export function F(x, y, k = y < 0.2 ? -1 : bedAt(x, y), y0 = bedY(x, k), y1 = bedY(x, k + 1)) {
  const z0 = shapeZ(x, y);
  if (k < 0) return z0 + 0.1 * vn(x * 1.2, y * 1.2) - 0.2 * sm(-0.6, 0.2, y);
  const { joints, blocks } = BEDS[k], j = blockAt(k, x), b = blocks[j], xa = joints[j], xb = joints[j + 1], f = clamp((y - y0) / (y1 - y0), 0, 1), e = Math.min(x - xa, xb - x);
  const d = b.d + clamp(b.tx * (x - (xa + xb) / 2), -0.16, 0.16) + b.ty * (f - 0.5) - 0.12 * (1 - sm(0, 0.35, f)) - 0.09 * Math.exp(-e / 0.045) - 0.035 * sm(0.93, 1, f) + 0.045 * vn(x * 2.6 + k, y * 2.6);
  const calm = 1 - Math.max(0.93 * inSlab(x, y), 0.75 * sm(0.8, 0.5, Math.abs(x - LADDER_X)), 0.7 * stairWay(x, y), 0.6 * sm(13.4, TOPY, y));
  return z0 + d * calm + 0.07 * (1 - calm);
}

// ---------- the tower ----------
const TY0 = 15.2, TY1 = 39.3, R0 = 3.1, R1 = 2.35;
const TR = y => (y <= TY0 ? R0 : R0 - (Math.min(y, TY1) - TY0) * (R0 - R1) / (TY1 - TY0));
const YG = 39.55, YL0 = 40.5, YL1 = 42.9, LAMP_Y = 41.7, RL = 1.86;

// ---------- textures ----------
const wrap = (W, H, f) => { for (const dx of [-W, 0, W]) for (const dy of [-H, 0, H]) f(dx, dy); };
const rockTex = () => canvasTex(512, 512, (g, W, H) => { // calm blotches, bedding lines, a few cracks, crusts of ochre lichen
  const r = rng(41), blob = (x, y, rx, ry, col) => { const n = 9, q = Array.from({ length: n }, () => 0.7 + r() * 0.5); wrap(W, H, (dx, dy) => { g.fillStyle = col; g.beginPath(); for (let i = 0; i <= n; i++) { const a0 = i / n * 6.283, a1 = (i + 0.5) / n * 6.283, k0 = q[i % n], k1 = (q[i % n] + q[(i + 1) % n]) / 2 * 1.12; i ? g.quadraticCurveTo(x + dx + Math.cos(a0 - 3.1416 / n) * rx * k1, y + dy + Math.sin(a0 - 3.1416 / n) * ry * k1, x + dx + Math.cos(a0) * rx * k0, y + dy + Math.sin(a0) * ry * k0) : g.moveTo(x + dx + rx * k0, y + dy); } g.fill(); }); };
  g.fillStyle = '#E4E4E6'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 34; i++) blob(r() * W, r() * H, 30 + r() * 70, 10 + r() * 26, r() < 0.5 ? 'rgba(120,128,150,0.16)' : 'rgba(255,255,255,0.3)');
  for (let i = 0; i < 46; i++) { const x = r() * W, y = r() * H, L = 30 + r() * 110, w = 1.5 + r() * 2.5, s = (r() - 0.5) * 8; wrap(W, H, (dx, dy) => { g.strokeStyle = r() < 0.3 ? 'rgba(255,255,255,0.5)' : 'rgba(60,66,90,0.3)'; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(x + dx, y + dy); g.quadraticCurveTo(x + dx + L / 2, y + dy + s, x + dx + L, y + dy + s / 2); g.stroke(); }); }
  for (let i = 0; i < 9; i++) { const x = r() * W, y = r() * H, col = ['#D9A441', '#E2B95A', '#C9D0B0'][i % 3]; for (let j = 0; j < 6; j++) blob(x + (r() - 0.5) * 34, y + (r() - 0.5) * 26, 3 + r() * 9, 3 + r() * 7, col); }
});
// the front half of the shaft, unrolled: x = phi, y = height. Granite and brick under failing limewash, daymark bands, rust below every iron
// The climb up it: easy irons and windows, then three blank stretches with a few holds each (tested, so a hold moved by 5 cm may close one): the arch to the first course, the
// kettle window to the second, the third course to the corbels.
const COURSES = [21.19, 27.43, 33.09], DAY = [[24.6, 26.85], [30.65, 32.9]];
const WINDOWS = [[0.56, 22.35, false], [-0.44, 23.3, true], [0.38, 29.2, false], [-0.34, 31.1, true]], WW = 0.62, WH = 1.05;
const EYES = [[0.05, 22.65], [-0.04, 22.65], [0.04, 28.89], [-0.04, 28.89], [0.0, 30.2], [0.06, 31.6], [-0.12, 32.3]];
// x, y, how, width: a loose one, or the key one, with the painter's yellow rag tied to it
const IRONS = [[-0.06, 19.28, 'key'], [0.1, 20.02, 'loose'], [-1.05, 25.34], [1.2, 25.7], [0.2, 34.55], [1.2, 34.8], [-0.85, 35.25, 'key', 0.21]];
// bricks standing proud where the coat has gone: a step up onto the ledge above, for feet that are still far below it
const BRICKS = [[-0.82, 20.63, 0.42], [-1.1, 36.3, 0.42]];
const CHAIR = [0.1, 25.5];
const shaftTex = () => canvasTex(1024, 2560, (g, W, H) => {
  const r = rng(77), S = H / (TY1 - TY0), X = phi => (phi / Math.PI + 0.5) * W, Y = y => H - (y - TY0) * S, mx = y => W / (Math.PI * TR(y));
  const smooth = pts => { g.beginPath(); const n = pts.length; g.moveTo((pts[0][0] + pts[n - 1][0]) / 2, (pts[0][1] + pts[n - 1][1]) / 2); for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; g.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); } g.closePath(); };
  const blob = (x, y, rx, ry, n = 12, j = 0.5) => Array.from({ length: n }, (_, i) => { const a = i / n * 6.283, q = 1 - j / 2 + r() * j; return [x + Math.cos(a) * rx * q, y + Math.sin(a) * ry * q]; });
  const LIME = ['#EFE9DB', '#E4DDCF', '#F7F3E8'], REDS = ['#B8432F', '#A53A2A', '#C75540'];
  g.fillStyle = LIME[0]; g.fillRect(0, 0, W, H);
  for (const [a, b] of DAY) { // brushed edges, not ruled ones
    g.fillStyle = REDS[0]; g.beginPath(); g.moveTo(0, Y(a)); for (let x = 0; x <= W; x += 14) g.lineTo(x, Y(a) + (r() - 0.5) * 6); for (let x = W; x >= 0; x -= 14) g.lineTo(x, Y(b) + (r() - 0.5) * 6); g.fill();
  }
  const red = y => DAY.some(([a, b]) => y > a && y < b);
  for (let i = 0; i < 130; i++) { const y = TY0 + r() * (TY1 - TY0), rx = 30 + r() * 80, ry = 14 + r() * 34, c = red(y) ? REDS : LIME; if (red(y) !== red(y + ry / S) || red(y) !== red(y - ry / S)) continue; g.globalAlpha = 0.55; g.fillStyle = c[1 + Math.floor(r() * 2)]; smooth(blob(r() * W, Y(y), rx, ry)); g.fill(); }
  // the joints of the granite ghosting through
  g.lineWidth = 2.5; g.lineCap = 'round';
  for (let j = 0, y = TY0; y < TY1; j++, y += 0.62) {
    g.strokeStyle = red(y) ? '#7E2C22' : '#B9AE9C';
    for (let x = r() * 60; x < W;) { const L = 40 + r() * 170; g.globalAlpha = 0.25 + r() * 0.45; g.beginPath(); g.moveTo(x, Y(y)); g.lineTo(x + L, Y(y) + (r() - 0.5) * 3); g.stroke(); x += L + 20 + r() * 120; }
    for (let x = (j % 2) * 60 + r() * 20; x < W; x += 120 + r() * 14) if (r() < 0.6) { g.globalAlpha = 0.25 + r() * 0.35; g.beginPath(); g.moveTo(x, Y(y) - 3); g.lineTo(x + (r() - 0.5) * 3, Y(y + 0.62) + 3 + r() * 20); g.stroke(); }
  }
  g.globalAlpha = 1;
  // the painter has got this far: a faded compass rose above the door, a wet red coat round the hanging chair
  { const cx = X(0), cy = Y(19.72), Rr = 1.02 * S, px = mx(19.72) / S, pt = (a, q) => [cx + Math.sin(a) * q * px, cy - Math.cos(a) * q], tri = (a, L, w, side, col) => { g.fillStyle = col; g.beginPath(); g.moveTo(...pt(a, L)); g.lineTo(...pt(a + side * 0.393, w)); g.lineTo(cx, cy); g.fill(); };
    g.globalAlpha = 0.62; g.strokeStyle = '#7FA0AE'; for (const [q, w] of [[0.86, 7], [0.76, 3]]) { g.lineWidth = w; g.beginPath(); g.ellipse(cx, cy, Rr * q * px, Rr * q, 0, 0, 6.3); g.stroke(); }
    for (const [o, L, w, A, B] of [[Math.PI / 4, 0.72, 0.3, '#9DB8C2', '#CFD9D8'], [0, 1.12, 0.32, '#5F8798', '#A9C2CA']]) for (let i = 0; i < 4; i++) { tri(o + i * Math.PI / 2, Rr * L, Rr * w, 1, A); tri(o + i * Math.PI / 2, Rr * L, Rr * w, -1, B); }
    g.globalAlpha = 0.5; g.fillStyle = LIME[0]; for (let i = 0; i < 16; i++) { smooth(blob(cx + (r() - 0.5) * 2 * Rr * px, cy + (r() - 0.5) * 2 * Rr, 8 + r() * 26, 5 + r() * 14)); g.fill(); }
    g.globalAlpha = 0.9; g.fillStyle = '#CB4A34'; const [wx, wy] = [X(CHAIR[0] / 2.75), Y(25.9)]; smooth(blob(wx, wy, 120, 88, 16, 0.3)); g.fill(); for (let i = 0; i < 9; i++) { g.lineWidth = 9; g.strokeStyle = '#CB4A34'; const q = wx - 95 + i * 23; g.beginPath(); g.moveTo(q, wy + 30); g.lineTo(q, wy + 62 + r() * 50); g.stroke(); }
    g.globalAlpha = 1; }
  // where the coat has let go: brick, a broken lip lit from above, crumbs of paint left standing
  const peel = (phi, y, w, h, lean = 0) => {
    const cx = X(phi), cy = Y(y), n = 16, pts = Array.from({ length: n }, (_, i) => { const a = i / n * 6.283, q = 0.68 + r() * 0.55, s = Math.sin(a); return [cx + Math.cos(a) * w / 2 * mx(y) * q + lean * s * 40, cy + s * h / 2 * S * q * (s > 0 ? 1.15 : 0.9)]; });
    g.save(); g.translate(0, 4); g.fillStyle = red(y) ? '#E08A72' : '#FFFFFF'; smooth(pts.map(([a, b]) => [cx + (a - cx) * 1.07, cy + (b - cy) * 1.06])); g.fill(); g.restore();
    g.save(); smooth(pts); g.clip(); g.fillStyle = '#8C7B6C'; g.fillRect(cx - 400, cy - 400, 800, 800);
    const bw = 44, bh = 17, BR = ['#B4634A', '#A4553F', '#C2765A', '#93503F', '#B87A62'];
    for (let j = -14; j < 14; j++) for (let i = -8; i < 8; i++) { g.fillStyle = BR[Math.floor(r() * 5)]; const bx = Math.round(cx / bw) * bw + i * bw + (j % 2 ? bw / 2 : 0), by = Math.round(cy / bh) * bh + j * bh; g.beginPath(); g.roundRect(bx + 1.5, by + 1.5, bw - 4, bh - 4, 3); g.fill(); }
    g.globalAlpha = 0.45; g.strokeStyle = '#2E2220'; g.lineWidth = 13; g.translate(0, -1); smooth(pts); g.stroke(); g.restore();
    g.strokeStyle = '#4A3A34'; g.lineWidth = 3; smooth(pts); g.stroke();
    for (let i = 0; i < 4; i++) { const a = r() * 6.283; g.fillStyle = '#A4553F'; smooth(blob(cx + Math.cos(a) * w * 0.68 * mx(y), cy + Math.sin(a) * h * 0.62 * S, 5 + r() * 9, 4 + r() * 6, 7)); g.fill(); g.lineWidth = 2; g.stroke(); }
  };
  [[-0.62, 16.4, 0.9, 0.8], [0.66, 17.0, 1.1, 1.5, 0.3], [-0.56, 19.3, 0.7, 1.2], ...BRICKS.map(([x, y]) => [Math.asin(x / TR(y)), y - 0.06, 0.75, 0.7]), [0.12, 23.3, 0.5, 0.7], [0.72, 25.2, 1.0, 1.4, -0.3], [-0.78, 25.6, 1.0, 1.3], [-0.42, 28.7, 1.0, 1.3, 0.4], [0.78, 28.0, 0.8, 0.8], [0.02, 30.9, 0.4, 0.5], [-0.72, 32.0, 0.8, 0.8], [0.6, 34.0, 0.9, 1.1], [-0.62, 34.4, 0.7, 0.9], [0.4, 36.2, 0.5, 0.6], [0.95, 20.8, 1.2, 1.6], [1.05, 31.2, 1.1, 1.5], [-1.1, 30.6, 1.0, 1.4], [-1.05, 21.6, 1.2, 1.5]].forEach(a => peel(...a));
  // rust: tapering tears with a bead at the end, two tones
  const tear = (x, y, len, w) => { for (const [q, c, a] of [[1.7, '#C98A55', 0.45], [1, '#A5562E', 0.85]]) { const x1 = x + (r() - 0.5) * 8, L = len * (q > 1 ? 0.8 : 1), ww = w * q; g.globalAlpha = a; g.fillStyle = c; g.beginPath(); g.moveTo(x - ww, y); g.quadraticCurveTo(x - ww * 0.5, y + L * 0.5, x1 - ww * 0.35, y + L * 0.86); g.quadraticCurveTo(x1 - ww * 0.55, y + L, x1, y + L); g.quadraticCurveTo(x1 + ww * 0.55, y + L, x1 + ww * 0.35, y + L * 0.86); g.quadraticCurveTo(x + ww * 0.4, y + L * 0.45, x + ww, y); g.fill(); } g.globalAlpha = 1; };
  for (const [phi, y] of EYES) { tear(X(phi), Y(y) + 4, 60 + r() * 90, 5); if (r() < 0.6) tear(X(phi) + 7, Y(y) + 6, 30 + r() * 40, 3); }
  for (const [phi, yc] of WINDOWS) for (const s of [-1, -0.3, 0.55, 1]) tear(X(phi) + s * 0.44 * mx(yc), Y(yc - WH / 2 - 0.1), 50 + r() * 120, 3 + r() * 4);
  for (const [x, y, , w = 0.38] of IRONS) for (const s of [-1, 1]) tear(X(Math.asin(x / TR(y))) + s * w / 2 * mx(y), Y(y), 60 + r() * 90, 4);
  // the ladder went in the great storm: sockets, their rust, and nothing to hold
  for (let y = 30.3; y < 36.9; y += 0.38) for (const s of [-1, 1]) { const x = X(0.2 + s * 0.075); tear(x, Y(y), (y > 33.2 ? 40 : 18) + r() * 44, 3); if (y > 33.2) { g.fillStyle = '#5A3323'; g.beginPath(); g.ellipse(x, Y(y), 5, 5, 0, 0, 6.3); g.fill(); } }
  for (let i = 0; i < 26; i++) tear(r() * W, Y(37), 40 + r() * 130, 3 + r() * 4);
  // green where water sits: the foot, and under each string course
  const drip = (y, h, col, a) => { g.globalAlpha = a; g.fillStyle = col; g.beginPath(); g.moveTo(0, Y(y)); for (let x = 0; x <= W; x += 26) g.quadraticCurveTo(x + 6, Y(y) + (h > 0 ? -1 : 1) * Math.abs(h) * S * (0.25 + r() * 0.75), x + 26, Y(y) + (h > 0 ? -1 : 1) * Math.abs(h) * S * (0.1 + r() * 0.3)); g.lineTo(W, Y(y)); g.fill(); g.globalAlpha = 1; };
  drip(TY0, 1.1, '#8FA27A', 0.55); drip(TY0, 0.55, '#6E8A62', 0.6);
  for (const y of COURSES) { drip(y - 0.15, -0.55, '#A9A892', 0.4); drip(y + 0.1, 0.22, '#8FA27A', 0.5); }
  // hairline cracks
  g.strokeStyle = '#5E5048'; for (let i = 0; i < 9; i++) { let x = r() * W, y = r() * H; g.lineWidth = 2; g.globalAlpha = 0.6; g.beginPath(); g.moveTo(x, y); for (let j = 0; j < 7; j++) { x += (r() - 0.5) * 34; y += 12 + r() * 26; g.lineTo(x, y); } g.stroke(); }
  g.globalAlpha = 1;
});
const rubbleTex = () => canvasTex(512, 384, (g, W, H) => {
  const r = rng(9), rows = 9, h = H / rows, C2 = ['#A79A88', '#8E8F92', '#B5A48A', '#7F8790', '#9A8878'];
  g.fillStyle = '#5E554E'; g.fillRect(0, 0, W, H);
  for (let j = 0; j < rows; j++) for (let x = 0; x < W - 8;) {
    const w = Math.min(34 + r() * 52, W - x), y = j * h, q = () => (r() - 0.5) * 7, pts = [[x + 3, y + 4], [x + w / 2, y + 2], [x + w - 3, y + 4], [x + w - 2, y + h / 2], [x + w - 4, y + h - 4], [x + w / 2, y + h - 2], [x + 4, y + h - 3], [x + 2, y + h / 2]].map(([a, b]) => [a + q() * 0.6, b + q() * 0.6]);
    const path = (dy, col) => { g.fillStyle = col; g.beginPath(); pts.forEach((p, i) => { const n = pts[(i + 1) % 8]; i ? 0 : g.moveTo((p[0] + n[0]) / 2, (p[1] + n[1]) / 2 + dy); const m = pts[(i + 2) % 8]; g.quadraticCurveTo(n[0], n[1] + dy, (n[0] + m[0]) / 2, (n[1] + m[1]) / 2 + dy); }); g.fill(); };
    path(0, 'rgba(255,255,255,0.28)'); path(2.5, C2[Math.floor(r() * 5)]);
    x += w;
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
  float holes = smoothstep(0.38, 0.6, fbm(vW.xz * 1.7 + vec2(uTime * 0.12, -uTime * 0.3)));
  float foam = clamp(max(max(crestFoam, shoreFoam * (0.35 + 0.65 * holes)), lace), 0., 1.);
  vec3 foamCol = uFoam * (0.55 + 0.45 * diff) * (0.75 + 0.35 * holes) + uLampCol * (0.12 * lspec + 60. / (ld * ld + 900.)) + uLampCol * swath * 0.5;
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
  float along = pow(max(1. - vT, 0.), 1.4) * smoothstep(0., 0.03, vT);
  float fade = 1. - 0.8 * smoothstep(30., 200., vDist);
  gl_FragColor = vec4(uCol * uI * edge * along * fade, 1.); }`;
const sprayVert = `attribute float aLife; attribute float aSize; uniform float uScale; varying float vA; varying float vD; varying vec2 vR;
void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.); vD = -mv.z; vA = aLife; vR = vec2(cos(aSize * 40.), sin(aSize * 40.));
  gl_PointSize = aSize * uScale / max(vD, 0.5); gl_Position = projectionMatrix * mv; }`;
const sprayFrag = `uniform vec3 uCol, uFogCol; uniform float uFogNear, uFogFar; varying float vA; varying float vD; varying vec2 vR;
float drop(vec2 c, vec2 o, float r){ vec2 d = c - o; return smoothstep(r, r * .7, length(d * vec2(1.25, .85))); }
void main(){ vec2 c = gl_PointCoord - .5; c = vec2(c.x * vR.x - c.y * vR.y, c.x * vR.y + c.y * vR.x);
  float a = max(max(max(drop(c, vec2(.02, .05), .15), drop(c, vec2(-.24, -.12), .07)), max(drop(c, vec2(.22, -.2), .09), drop(c, vec2(.28, .2), .045))), max(drop(c, vec2(-.14, .3), .06), drop(c, vec2(-.04, -.32), .05))) * min(1., vA * 1.6);
  if (a < .02) discard; vec3 col = mix(uCol, uFogCol, smoothstep(uFogNear, uFogFar, vD));
  gl_FragColor = vec4(col, a * 0.72); }`;

export function build(scene) {
  const k = makeKit(scene, { sky: C.sky });
  const { root } = k;
  const rand = rng(2203);
  const fx = o => { o.traverse(c => c.layers.set(FX_LAYER)); return o; };
  const V = (x, y, z) => new THREE.Vector3(x, y, z), V2 = (x, y) => new THREE.Vector2(x, y);
  const UP = V(0, 1, 0);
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
  const moonDir = V(-0.36, 0.25, -0.88).normalize();
  const fogCol = new THREE.Color(C.fog);
  const fog = new THREE.Fog(C.fog, 18, 170);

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
  const rocks = [], surgeNow = { env: 0 }, weeds = [];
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
    const bed = k.mesh(new THREE.PlaneGeometry(900, 900).rotateX(-Math.PI / 2), toon(C.deep)); bed.position.y = SEA - 0.55; bed.userData.prop = true; bed.castShadow = false;
  }

  // =========================================================
  // THE CLIFF
  // =========================================================
  const mPaint = paintMat(), mBoth = paintMat({ side: THREE.DoubleSide });
  const stat = {}; // painted static geometry, merged per region at the end
  const memo = (f, norm) => { const m = new Map(); return (...a) => { const q = norm(...a), key = q.join(); return m.get(key) ?? m.set(key, f(...q)).get(key); }; }; // place() copies, so equal stones are cut once
  const add = (zone, ...g) => (stat[zone] ??= []).push(...g);
  const rod = (pts, r, col, o = {}) => weather(tubeGeo(pts.map(p => (p.isVector3 ? p : V(...p))), Array.isArray(r) || typeof r === 'function' ? r : [r, r], { seg: 6, ...o }), col, { blotch: 0.12, size: 0.3 });
  const line = (a, b, r, col, o) => rod([a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], b], r, col, { rings: 2, ...o });
  const prop = m => { m.userData.prop = true; return m; };
  const RUST = '#8A4B2C', IRON = '#454D54';
  const gridGeo = (nu, nv, at) => { // at(i, j, out) fills out = [x, y, z, r, g, b]
    const pos = [], col = [], uv = [], idx = [], o = [0, 0, 0, 1, 1, 1];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { at(i, j, o); pos.push(o[0], o[1], o[2]); col.push(o[3], o[4], o[5]); uv.push(o[0] / 6, (o[1] - o[2] * 0.5) / 6); }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1; idx.push(a, b, c, b, c + 1, c); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    return g;
  };
  const TONES = ['#7C909C', '#8B9296', '#9C978C', '#718794', '#8E9FA6'].map(c => new THREE.Color(c));
  const wetC = new THREE.Color('#3E5A66'), tarC = new THREE.Color('#2E3A44'), weedC = new THREE.Color('#4C6B3C'), saltC = new THREE.Color('#DCE6EC'), mossC = new THREE.Color('#6F8F4A'), soilC = new THREE.Color('#6B5341'), rustC = new THREE.Color('#9A5630');
  // rock colour by height: weed at the waterline, a black tar-lichen belt, then dry stone
  const tide = (c, x, y) => {
    const h = y + 0.35 * vn(x * 0.9, 4) + 0.15 * vn(x * 3, y * 3);
    c.lerp(wetC, sm(3.2, 1.6, h) * 0.55); c.lerp(tarC, sm(0.9, 1.1, h) * sm(2.1, 1.7, h) * 0.6); c.lerp(weedC, sm(0.35, 0.05, h) * 0.8);
    return c;
  };
  {
    const base = []; for (let x = -22; x < -10; x += 0.5) base.push(x); for (let i = 0; i <= 200; i++) base.push(-10 + i * 0.1); for (let x = 10.5; x <= 22; x += 0.5) base.push(x);
    const NU = base.length - 1, low = [-6, -3, -1.7, -1.2, -0.8, -0.4, -0.1, 0.2], FR = [0, 0.07, 0.4, 0.8, 0.94, 1];
    // columns slide so that a pair of them straddles every joint: crisp cracks from a coarse grid
    const warped = BEDS.map(({ joints }) => {
      const xs = base.slice(), kn = [[0, base[0]]];
      for (const xj of joints) {
        let i = base.findIndex(x => x > xj) - 1;
        if (i < 1 || i >= NU - 1) continue;
        if (i <= kn.at(-1)[0] + 1) continue;
        kn.push([i, xj - 0.012], [i + 1, xj + 0.012]);
      }
      kn.push([NU, base[NU]]);
      for (let q = 0; q + 1 < kn.length; q++) { const [i0, x0] = kn[q], [i1, x1] = kn[q + 1]; for (let i = i0; i <= i1; i++) xs[i] = x0 + (x1 - x0) * (base[i] - base[i0]) / (base[i1] - base[i0]); }
      return xs;
    });
    const foot = warped.map((xs, q) => xs.map(x => bedY(x, q))), foot2 = warped.map((xs, q) => xs.map(x => bedY(x, q + 1)));
    const c = new THREE.Color(), rows = [...low.map(y => [-1, y]), ...BEDS.flatMap((_, k) => FR.map(f => [k, f]))];
    const put = (o, x, y, z) => { o[0] = x; o[1] = y; o[2] = z; o[3] = c.r; o[4] = c.g; o[5] = c.b; };
    k.mesh(gridGeo(NU, rows.length - 1, (i, j, o) => {
      const [bed, f] = rows[j];
      if (bed < 0) { const x = base[i]; c.copy(TONES[0]); tide(c, x, f); c.multiplyScalar(1 - 0.75 * sm(0, 1.6, caveAt(x, f))); return put(o, x, f, F(x, f, -1)); }
      const x = warped[bed][i], y0 = foot[bed][i], y1 = foot2[bed][i], y = y0 + (y1 - y0) * f, b = BEDS[bed].blocks[blockAt(bed, x)];
      c.copy(TONES[Math.floor(clamp(vn(x * 0.13 + 7, y * 0.2) * 1.6 + 2 + b.tone * 1.3, 0, 4.99))]).multiplyScalar(0.8 + 0.3 * ((b.tone * 7) % 1));
      c.multiplyScalar(1 - 0.8 * Math.exp(-(((x - CRACK_X) / 0.2) ** 2)) * sm(3, 3.6, y) * sm(10.2, 9.6, y));
      tide(c, x, y);
      if (f > 0.9) c.lerp(saltC, 0.35);
      if (f < 0.1 && y > 3) c.lerp(mossC, 0.75 * sm(-0.1, 0.2, vn(x * 0.8, bed * 3.3))); else if (f < 0.1) c.multiplyScalar(0.7);
      if (y > 0.4 && y < 14) for (const s of [-0.28, 0.28]) c.lerp(rustC, 0.6 * sm(0.11, 0.04, Math.abs(x - LADDER_X - s)) * sm(-0.2, 0.4, vn(x * 2, y * 0.8)));
      c.lerp(soilC, sm(13.55, 13.75, y + 0.12 * vn(x * 2, 1)) * 0.85); c.lerp(mossC, sm(14.2, 14.3, y));
      c.multiplyScalar(1 - 0.75 * sm(0, 1.6, caveAt(x, y)));
      put(o, x, y, F(x, y - (f === 1 ? 1e-4 : 0), bed, y0, y1));
    }), mRock);
  }
  // the plateau, tucked under the cliff's top row and falling away at the sides
  const edgeZ = x => F(x, TOPY);
  const plateauY = (x, z) => { const d = edgeZ(x) - z; return TOPY + 0.18 * sm(0, 1.4, d) * (0.5 + 0.5 * vn(x * 0.5, z * 0.5)) + 1.6 * sm(12, 28, d) * (0.6 + 0.5 * vn(x * 0.1, z * 0.09)) - 17 * sm(30, 56, d) ** 1.5; };
  {
    const xs = [-22.2]; for (let x = -22; x < -10; x += 1.5) xs.push(x); for (let i = 0; i <= 50; i++) xs.push(-10 + i * 0.4); for (let x = 11.5; x <= 22; x += 1.5) xs.push(x); xs.push(22.2);
    const c = new THREE.Color(), g1 = new THREE.Color('#4F6B45'), g2 = new THREE.Color('#8A8450'), dirt = new THREE.Color('#8B7558');
    const g = gridGeo(xs.length - 1, 52, (i, j, o) => {
      const x0 = xs[i], d = -0.05 + 0.4 * j + 0.00025 * j ** 3, x = x0 * (1 - 0.6 * sm(12, 56, d)), z = edgeZ(x0) - d;
      c.copy(g1).lerp(g2, Math.round(clamp(vn(x * 0.4, z * 0.4) * 0.8 + 0.4, 0, 1) * 3) / 3);
      if (d < 9) c.lerp(dirt, 0.8 * sm(1.1, 0.6, Math.abs(x + 0.35 * Math.sin(z * 1.1))) * sm(9, 6, d));
      const side = i === 0 || i === xs.length - 1;
      o[0] = x; o[1] = side ? SEA - 1 : j === 0 ? TOPY - 0.03 : plateauY(x, z); o[2] = z; o[3] = c.r; o[4] = c.g; o[5] = c.b;
    });
    k.mesh(g, mPaint);
  }
  // ---------- the wave-cut shelf: worn flat on top, broken steps at its edge, pools the tide forgot ----------
  const shelfOutline = [[-6.8, 3.6], [-6.6, 5.9], [-5.8, 6.7], [-4.4, 6.9], [-3.6, 7.6], [-2.2, 7.4], [-1.0, 7.9], [0.6, 7.6], [1.8, 7.9], [3.0, 7.3], [4.1, 7.0], [5.0, 6.1], [5.2, 4.4]];
  const POOLS = [[-3.0, 6.45, 0.62, 0.34], [1.75, 6.75, 0.72, 0.36], [3.55, 5.95, 0.4, 0.26], [-4.9, 5.7, 0.42, 0.28]];
  {
    const edge = x => { const o = shelfOutline; let i = 0; while (i < o.length - 2 && x > o[i + 1][0]) i++; return o[i][1] + (o[i + 1][1] - o[i][1]) * clamp((x - o[i][0]) / (o[i + 1][0] - o[i][0]), 0, 1); };
    const jx = [-7.0]; while (jx.at(-1) < 5.4) jx.push(jx.at(-1) + 0.55 + rand() * 1.1);
    const xs = jx.flatMap((x, i) => { const x1 = jx[i + 1]; if (x1 === undefined) return [x]; const n = Math.max(3, Math.round((x1 - x) / 0.14)); return Array.from({ length: n }, (_, q) => (q ? x + (x1 - x) * q / n : x + 0.02)).concat(x1 - 0.02); });
    const jag = jx.map(() => [rand() * 0.3, rand() * 0.45, rand() * 0.5, rand()]), c = new THREE.Color();
    const pool = (x, z) => POOLS.reduce((m, [px, pz, a, b]) => Math.max(m, sm(1.25, 0.75, Math.hypot((x - px) / a, (z - pz) / b) + 0.18 * vn(x * 4, z * 4))), 0);
    const TOPN = 26, face = [[-0.03, 0, 0], [-0.1, 0.05, 0], [-0.36, 0.0, 0], [-0.38, 0.12, 1], [-0.45, 0.17, 1], [-0.86, 0.1, 1], [-0.88, 0.3, 2], [-0.96, 0.36, 2], [-1.7, 0.4, 2], [-3.5, 0.6, 2]];
    xs.reverse();
    k.mesh(gridGeo(xs.length - 1, TOPN + face.length, (i, j, o) => {
      const x = xs[i]; let q = 0; while (q < jx.length - 2 && x > jx[q + 1]) q++;
      const J = jag[q], crack = Math.min(Math.abs(x - jx[q]), Math.abs((jx[q + 1] ?? 9) - x)) < 0.03 ? 1 : 0, zE = edge(x) - 0.1 + (J[0] - 0.15) * 0.8 - crack * 0.12;
      let y, z;
      if (j <= TOPN) { z = 2 + (zE - 2) * j / TOPN; y = clamp(0.05 * vn(x * 1.3, z * 1.3), -0.04, 0.02) - 0.16 * pool(x, z); } else { const [dy, out, t] = face[j - TOPN - 1]; y = dy; z = zE + out + (t > 0 ? J[1] * 0.8 : 0) + (t > 1 ? J[2] * 0.8 : 0); }
      c.copy(TONES[Math.floor(J[3] * 5)]).multiplyScalar(j <= TOPN ? 0.95 : 0.85); c.lerp(wetC, 0.35);
      if (j <= TOPN) { const p = pool(x, z); c.lerp(saltC, 0.35 * sm(0.05, 0.3, p) * sm(0.8, 0.4, p)); c.lerp(weedC, 0.6 * sm(0.25, 0.4, vn(x * 0.8 + 9, z * 0.8))); if (z > zE - 0.25) c.lerp(saltC, 0.2); }
      else { c.multiplyScalar(y > -0.4 ? 1 : 0.8); c.lerp(weedC, y > -0.37 ? 0.1 : 0.45 + 0.4 * J[3]); if (y === -0.45 || y === -0.96) c.lerp(saltC, 0.3); }
      o[0] = x; o[1] = y; o[2] = z; o[3] = c.r; o[4] = c.g; o[5] = c.b;
    }), mRock);
    shelfOutline.slice(1, -1).forEach(([x, z]) => rocks.push([x, z + 0.1, 0.85, 1]));
  }
  // pools: still water with rings where the rain lands, a starfish, anemones
  const rings = [];
  {
    const ringG = new THREE.RingGeometry(0.86, 1, 20); ringG.rotateX(-Math.PI / 2);
    for (const [x, z, a, b] of POOLS) {
      const s = Array.from({ length: 22 }, (_, i) => { const p = i / 22 * 6.283, q = 1.02 + 0.12 * Math.sin(p * 3 + x); return V2(Math.cos(p) * a * q, Math.sin(p) * b * q); });
      const w = prop(k.mesh(new THREE.ShapeGeometry(new THREE.Shape(s)), toon('#3F7480', { emissive: '#0E2C36' }))); w.rotation.x = -Math.PI / 2; w.position.set(x, -0.045, z); w.castShadow = false;
      for (let i = 0; i < 2; i++) { const m = new THREE.Mesh(ringG, new THREE.MeshBasicMaterial({ color: '#BFE0E6', transparent: true, opacity: 0, depthWrite: false })); m.position.set(x, -0.035, z); root.add(prop(fx(m))); rings.push({ m, x, z, a: a * 0.6, b: b * 0.6, t: rand() }); }
    }
    const star = Array.from({ length: 10 }, (_, i) => { const a = i * Math.PI / 5, r = i % 2 ? 0.032 : 0.1; return [Math.sin(a) * r, Math.cos(a) * r]; });
    const starG = weather(plate(star, 0.04, { bevel: 0.014 }), '#E8743C', { blotch: 0.12, size: 0.06 });
    add('life', place(starG, 2.35, 0.03, 6.95, { rx: -1.4, rz: 0.4 }), place(starG, -3.72, 0.02, 6.5, { rx: -1.5, rz: 1.2, s: 0.8 }), place(starG, -5.1, 0.55, F(-5.1, 0.55) + 0.02, { rz: 0.3, s: 1.1 }));
    const anem = join([weather(turned([[0.05, 0], [0.045, 0.03], [0.05, 0.05], [0, 0.045]], 10), '#8E2F4C'), place(tuft(3, { blades: 12, height: 0.06, spread: 0.06, width: 0.01, colors: ['#C8476A', '#F08AA0', '#F6B0B8'] }), 0, 0.04, 0)]);
    for (const [x, z] of [[-3.45, 6.3], [1.25, 6.5], [1.12, 6.62], [3.3, 5.85], [-4.6, 5.55]]) add('life', place(anem, x, -0.02, z, { s: 0.9 + rand() * 0.5 }));
  }
  // ---------- boulders in the surf ----------
  const BOULDERS = [[-9.2, 7.6, 1.5, 1.1], [-12.6, 4.6, 2.1, 2.3], [-15.5, 1.8, 2.6, 2.8], [9.9, 9.0, 1.2, 0.8], [10.4, 5.6, 1.8, 1.7], [-8.2, 10.4, 0.9, 0.5],
    [13.8, 2.6, 2.4, 2.6], [-18.5, -3, 3.2, 3.6], [18.4, -5.5, 3, 3.1], [5.2, 12.5, 0.8, 0.35], [-26, -20, 5, 6], [25, -22, 5.6, 7]];
  const stoneAt = (seed, x, y, z, sx, sy, sz, ry, base = '#8A97A6') => { // a sea boulder: dry pale crown, tar belt, weed skirt
    const c = new THREE.Color(), b = new THREE.Color(base);
    return paint(place(rock(seed, { detail: Math.max(sx, sy) > 4 && z > 0 ? 4 : Math.max(sx, sy) < 0.6 ? 2 : 3, lump: 0.5, flat: 9, angle: 0.5 }), x, y, z, { sx, sy, sz, ry }), (px, py, pz, nx, ny) => { c.copy(b).multiplyScalar(ny > 0.5 ? 1.15 : 0.95); return tide(c, px + pz, py + 0.9).multiplyScalar(ny < -0.3 ? 0.7 : 1); });
  };
  BOULDERS.forEach(([x, z, r, h], i) => {
    add('surf', stoneAt(i + 2, x, SEA + h * 0.25, z, r * 2.1, h * 1.9 + 0.6, r * 1.9, rand() * 6));
    if (i < 7) add('surf', stoneAt(i + 40, x + r * 0.95, SEA, z + r * 0.4, r * 0.9, h * 0.7 + 0.4, r * 0.8, rand() * 6, '#7F8FA3'));
    if (rocks.length < ROCKS) rocks.push([x, z, r * 0.9, 1]);
  });
  rocks.slice(0, ROCKS).forEach(([x, z, r, s], i) => seaU.uRocks.value[i].set(x, z, r, s));
  // fallen blocks at the cliff's foot, either side of the way up
  for (const [s, x, z, w, h, d] of [[21, -4.2, 5.75, 0.8, 0.5, 0.6], [22, 4.0, 5.35, 0.9, 0.6, 0.7], [23, 4.55, 5.8, 0.5, 0.34, 0.5], [24, -5.6, 6.1, 0.5, 0.3, 0.45], [25, 2.9, 5.2, 0.4, 0.28, 0.4], [26, -7.6, 5.0, 1.5, 1.5, 1.4], [27, 6.0, 5.6, 1.5, 1.6, 1.3]]) add('surf', stoneAt(s, x, h * 0.32 - (Math.abs(x) > 5.8 ? 0.9 : 0), z, w, h, d, s, '#9AA3AE'));

  // ---------- growth: kelp, bladder wrack, mussels, barnacles; thrift and samphire above the spray ----------
  const kelp = (seed, n, len, colors) => {
    const r = rng(seed * 53), pos = [], col = [], C = colors.map(q => new THREE.Color(q));
    for (let i = 0; i < n; i++) {
      const x0 = (r() - 0.5) * 0.5, L = len * (0.55 + r() * 0.45), w = 0.035 + r() * 0.035, dr = (r() - 0.5) * 0.4, ph = r() * 6, c = C[i % C.length], N = 7, P = [];
      for (let s = 0; s <= N; s++) { const t = s / N, x = x0 + dr * t * t + 0.05 * Math.sin(t * 7 + ph), z = 0.1 * Math.sin(t * 2.6) + 0.03 * Math.sin(t * 9 + ph), ww = w * (0.35 + 1.1 * Math.sin(Math.PI * (0.12 + 0.86 * t))) * (s % 2 ? 1.18 : 0.9); P.push([[x - ww, -L * t, z + 0.02], [x + ww, -L * t, z - 0.01]]); }
      for (let s = 0; s < N; s++) for (const q of [P[s][0], P[s + 1][0], P[s][1], P[s][1], P[s + 1][0], P[s + 1][1]]) { pos.push(...q); const kk = 0.8 + 0.3 * s / N; col.push(c.r * kk, c.g * kk, c.b * kk); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
    return crease(g, 1.2);
  };
  {
    const hangs = [[], []], sway = (t, it, i) => 0.07 * Math.sin(t * 1.5 + i * 1.7) + 0.2 * surgeNow.env * Math.sin(t * 3 + i);
    const hang = (x, y, z, s) => hangs[hangs[0].length > hangs[1].length ? 1 : 0].push({ x, y, z, s, ry: (rand() - 0.5) * 0.7 });
    for (let x = -6.4; x < 5.0; x += 0.3 + rand() * 0.5) { const o = shelfOutline; let i = 0; while (i < o.length - 2 && x > o[i + 1][0]) i++; const zE = o[i][1] + (o[i + 1][1] - o[i][1]) * (x - o[i][0]) / (o[i + 1][0] - o[i][0]); if (vn(x * 1.1, 3) > 0.05) hang(x, -0.4 - rand() * 0.15, zE + 0.5 + rand() * 0.15, 0.35 + rand() * rand() * 0.9); }
    for (const [cx, a, y0, h] of CAVES) for (let i = 0; i < 9; i++) { const p = (i / 8 - 0.5) * 1.9, x = cx + Math.sin(p) * a * 0.95, y = y0 + Math.cos(p) * h * 0.98; hang(x, y, F(x, y + 0.15) - 0.1, 0.45 + rand() * 0.4); }
    for (const [x, z, r, h] of BOULDERS.slice(0, 7)) for (let i = 0; i < 6; i++) { const p = -1.2 + i * 0.48; hang(x + Math.sin(p) * r * 0.9, SEA + 0.75 + rand() * 0.3, z + Math.cos(p) * r * 0.85, 0.45 + rand() * 0.3); }
    hangs.forEach((list, i) => weeds.push(scatter(k, kelp(i + 1, 6, i ? 0.75 : 1.05, i ? ['#6E6630', '#5C6A36', '#7F7234'] : ['#46643A', '#5F6B36', '#385638']), list, { mat: mBoth, prop: true, shadow: false, sway })));
    const cluster = (seed, n, one, rad) => { const r = rng(seed); return join(Array.from({ length: n }, () => { const a = r() * 6.28, q = Math.sqrt(r()) * rad; return place(one, Math.cos(a) * q, Math.sin(a) * q, 0, { s: 0.6 + r() * 0.7, rz: r() * 6.28, rx: (r() - 0.5) * 0.6 }); })); };
    const mussel = weather(rough(new THREE.SphereGeometry(1, 7, 5).scale(0.032, 0.062, 0.032), { amount: 0.01, size: 0.05 }), '#39466B', { top: 1.3, size: 0.05, blotch: 0.2 });
    const barnacle = paint(place(turned([[0.05, -0.01], [0.038, 0.02], [0.02, 0.03], [0, 0.028]], 7, 1.2), 0, 0, 0, { rx: Math.PI / 2 }), (x, y, z) => (z > 0.022 ? '#C4C8C6' : '#9DA5A8'));
    const spots = (n, y0, y1) => Array.from({ length: n }, () => { const x = -8.6 + rand() * 17.2, y = y0 + rand() * (y1 - y0); return { x, y, z: F(x, y) + 0.005, s: 0.8 + rand() * 0.7, rz: rand() * 6 }; }).filter(q => caveAt(q.x, q.y) < 0.02);
    scatter(k, cluster(4, 12, mussel, 0.15), spots(34, 0.2, 0.75), { prop: true, shadow: false });
    scatter(k, cluster(5, 9, barnacle, 0.15), spots(34, 0.5, 1.3).map(q => ({ ...q, s: q.s * 0.62 })), { prop: true, shadow: false });
    // cushions of thrift and samphire in the cracks, tufts along the brink
    const thrift = join([foliage(8, { leaves: 46, size: 0.3, colors: ['#4E7A48', '#6C9A55', '#8AB565'], squash: 0.45 }), ...Array.from({ length: 6 }, (_, i) => { const a = i * 2.4, q = 0.12 + 0.05 * i, x = Math.cos(a) * q, z = Math.sin(a) * q; return join([rod([[x * 0.7, 0.1, z * 0.7], [x, 0.24, z], [x * 1.2, 0.4 - q * 0.3, z * 1.2]], 0.012, '#7FA45C', { seg: 3, rings: 3 }), place(weather(rock(3, { detail: 1, flat: 0 }), '#F08DB0', { top: 1.15, size: 0.3 }), x * 1.2, 0.42 - q * 0.3, z * 1.2, { sx: 0.21, sy: 0.16, sz: 0.21 })]); })]);
    const samphire = tuft(12, { blades: 16, height: 0.34, spread: 0.22, width: 0.028, colors: ['#5E8A4E', '#8DB45A', '#B7CC6A'] });
    const nooks = [];
    BEDS.forEach((b, kb) => { if (kb && b.y > 3.4) b.joints.forEach(x => { if (Math.abs(x) > 9 || rand() < 0.45 || inSlab(x, b.y) > 0.1 || Math.abs(x - LADDER_X) < 0.6 || stairWay(x, b.y) > 0.1 || Math.abs(x - CRACK_X) < 0.5) return; const y = bedY(x + 0.05, kb); nooks.push({ x: x + 0.05, y: y - 0.02, z: F(x + 0.05, y + 0.06) + 0.05, s: 0.55 + rand() * 0.4, ry: rand() * 6 }); }); });
    scatter(k, thrift, nooks.filter((_, i) => i % 3 === 0).map(n => ({ ...n, s: n.s * 0.8 })), { prop: true });
    scatter(k, samphire, nooks.filter((_, i) => i % 3), { mat: mBoth, prop: true, sway: (t, it, i) => (0.05 + 0.25 * gustAt(t)) * Math.sin(t * 2.3 + i) });
    const brink = []; for (let x = -13; x < 13; x += 0.17 + rand() * 0.16) if (Math.abs(x) > 1.0 || rand() < 0.4) brink.push({ x, y: TOPY - 0.03 - rand() * 0.1, z: edgeZ(x) + 0.02 - rand() * 0.12, s: 0.7 + rand() * 0.6, rx: 0.75 + rand() * 0.7, ry: (rand() - 0.5) * 0.5 });
    const grass = ['#5F7F45', '#86A052', '#B3B462'];
    scatter(k, tuft(5, { blades: 8, height: 0.5, spread: 0.24, width: 0.045, colors: grass }), brink, { mat: mBoth, prop: true, shadow: false });
    const field = []; for (let i = 0; i < 380; i++) { const x = -20 + rand() * 40, z = edgeZ(x) - 1 - rand() * rand() * 26; if (Math.hypot(x, z) < 3.8 || (x < -4 && x > -9.6 && z > -4 && z < 1)) continue; field.push({ x, y: plateauY(x, z) - 0.03, z, s: 0.8 + rand() * 0.9, ry: rand() * 6 }); }
    scatter(k, tuft(6, { blades: 7, height: 0.5, spread: 0.3, width: 0.05, colors: grass }), field, { mat: mBoth, prop: true, shadow: false, sway: (t, it) => 0.1 + (0.05 + 0.3 * gustAt(t)) * Math.sin(t * 2 + it.x * 0.6) });
  }
  // ---------- what the sea brought: driftwood, a creel, a coil of rope ----------
  {
    const bark = '#B9A88C';
    add('surf', weather(tubeGeo([V(2.5, 0.12, 7.35), V(3.2, 0.2, 7.0), V(3.9, 0.17, 6.7), V(4.7, 0.42, 6.05)], [0.15, 0.08], { seg: 9, noise: 0.3, rand }), bark, { blotch: 0.14, size: 0.25 }),
      rod([[3.55, 0.2, 6.85], [3.62, 0.5, 6.95], [3.85, 0.72, 6.9]], [0.06, 0.025], bark), rod([[3.1, 0.2, 7.05], [2.95, 0.42, 7.2], [2.98, 0.6, 7.3]], [0.05, 0.02], bark));
    const creel = [], w = 0.36, L = 0.72;
    for (let i = 0; i < 4; i++) creel.push(rod(Array.from({ length: 6 }, (_, q) => { const a = Math.PI * q / 5; return [Math.cos(a) * w * 0.6, Math.sin(a) * w, -L / 2 + L * i / 3]; }), 0.018, '#8B6B48'));
    for (let i = 0; i < 6; i++) { const a = Math.PI * i / 5; creel.push(line([Math.cos(a) * w * 0.6, Math.sin(a) * w, -L / 2 - 0.02], [Math.cos(a) * w * 0.6, Math.sin(a) * w, L / 2 + 0.02], 0.014, '#C9B48A')); }
    creel.push(place(weather(block(w * 1.4, 0.05, L + 0.08, { bevel: 0.015 }), '#7A5C3E'), 0, 0.02, 0), rod([[0, w, 0], [0.12, w + 0.1, 0.1], [0.3, 0.2, 0.3], [0.5, 0.02, 0.25]], 0.014, '#E07A3A'));
    add('surf', place(join(creel), -4.7, 0.02, 6.35, { ry: 1.1, s: 1.05 }), place(join(creel), -5.05, 0.4, 6.15, { ry: 0.6, rz: 0.25, s: 0.95 }));
    add('surf', place(rod(Array.from({ length: 40 }, (_, i) => { const a = i * 0.62, q = 0.26 - 0.03 * Math.floor(i / 10); return [Math.cos(a) * q, 0.03 + i * 0.0035, Math.sin(a) * q]; }), 0.028, '#D2BA86', { rings: 90, seg: 5 }), 4.35, 0.01, 6.3));
  }

  // ---------- cliff holds ----------
  const ledges = [];
  for (let kb = 1; kb < BEDS.length; kb++) {
    let run = [];
    const flush = () => {
      if (run.length > 2) for (let i = 0; i + 1 < run.length; i += 8) { const e = run.length - i < 12 ? run.length - 1 : i + 8, a = run[i], b = run[e]; ledges.push(k.hold(a[0], a[1], b[0], b[1], (a[2] + b[2]) / 2, 'stone')); if (e === run.length - 1) break; }
      run = [];
    };
    for (let x = -8.7, j = -1; x <= 8.7; x += 0.1) {
      const q = blockAt(kb - 1, x), y = bedY(x, kb) - 0.03; if (q !== j) { flush(); j = q; }
      const z = F(x, y, kb - 1); if (z - F(x, y + 0.12) > 0.08 && y < 13.6) run.push([x, y, z]); else flush();
    }
    flush();
  }
  // three flakes are all there is on the slab
  const flake = seed => { const g = rock(seed + 70, { detail: 3, lump: 0.6, flat: 8, angle: 0.5 }), p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * 0.5, Math.min(p.getY(i), 0.16) * 0.62, p.getZ(i) * 0.42); return weather(crease(g, 0.5), '#93A2AC', { size: 0.2, seed, top: 1.3, growth: '#6F8F4A', amount: 0.35 }); };
  [[0.1, 6.5], [1.5, 7.6], [-0.4, 8.2]].forEach(([x, y], i) => { const z = F(x, y); add('surf', place(flake(i + 1), x, y - 0.03, z, { s: 0.9 + 0.08 * i, rz: (i - 1) * 0.1 })); k.hold(x - 0.11, y + 0.05, x + 0.11, y + 0.05, z + 0.12, 'stone'); });
  // the crack, with stones jammed in it
  {
    const pts = []; for (let y = 3.4; y <= 9.9; y += 0.42) pts.push([CRACK_X, y, F(CRACK_X, y) + 0.04]);
    HL(pts, 'stone');
    [3.7, 4.9, 6.2, 7.3, 8.6, 9.5].forEach((y, i) => { const s = 0.26 + 0.05 * (i % 3); add('surf', stoneAt(60 + i, CRACK_X + 0.03, y, F(CRACK_X, y) + 0.04, s * 1.15, s, s * 1.1, i, '#A79F97')); });
  }

  // ---------- the keeper's stair, cut into the rock, with its chain ----------
  {
    const prof = [[-0.55, -0.62], [0.2, -0.46], [0.33, -0.34], [0.35, -0.04], [0.32, 0], [-0.5, 0]];
    const treads = [1, 2, 3, 4].map(seed => {
      const g = moulding(prof, 0.52, { depth: 0.55, wear: 0.022, seed }), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) if (p.getY(i) > -0.06) p.setY(i, p.getY(i) - 0.02 * Math.exp(-((p.getX(i) / 0.17) ** 2)) * sm(-0.2, 0.2, p.getZ(i)));
      return weather(crease(g, 0.7), ['#7F888E', '#78868F', '#8B8880', '#7C8893'][seed - 1], { size: 0.22, seed, blotch: 0.16, top: 1.2, growth: '#6F8F4A', amount: 0.32 });
    }), lists = [[], [], [], []];
    const zs = STAIR.map(([x, y]) => Math.max(...[[-0.24, -0.28], [0, -0.28], [0.24, -0.28], [-0.24, -0.1], [0, -0.1], [0.24, -0.1], [0, 0.1]].map(([a, b]) => F(x + a, y + b))) - 0.2);
    STAIR.forEach(([x, y], i) => {
      const near = zs.filter((_, q) => Math.abs(q - i) < 3 && Math.abs(STAIR[q][1] - y) < 0.8), z = Math.max(zs[i] - 0.04, near.reduce((a, b) => a + b, 0) / near.length);
      lists[Math.floor(rand() * 4)].push({ x, y, z, rz: (rand() - 0.5) * 0.04, ry: (rand() - 0.5) * 0.06 });
      k.hold(x - 0.25, y, x + 0.25, y, z + 0.32, 'stone');
      k.solidBox(x - 0.29, x + 0.29, y - 0.16, y, z + 0.34);
    });
    lists.forEach((l, i) => scatter(k, treads[i], l));
    const posts = [];
    for (let i = 0; i < STAIR.length; i += 3) { const [x, y] = STAIR[i]; posts.push([x, y + 1.0, Math.max(F(x, y), F(x, y + 1)) + 0.32]); }
    const post = weather(turned([[0.075, -0.02], [0.08, 0.03], [0.045, 0.06], [0.034, 0.12], [0.03, 0.55], [0.028, 0.88], [0.05, 0.9], [0.05, 0.94], [0.03, 0.96], [0.052, 1.0], [0.058, 1.04], [0.04, 1.09], [0, 1.1]], 9), RUST, { size: 0.12, blotch: 0.18 });
    scatter(k, post, posts.map(([x, y, z]) => ({ x, y: y - 1.0, z: z - 0.1, rx: 0.1, rz: (rand() - 0.5) * 0.12 })));
    const link = weather(new THREE.TorusGeometry(0.05, 0.015, 5, 10).scale(1.35, 0.85, 1), RUST, { size: 0.08, blotch: 0.2 }), links = [];
    for (let i = 0; i + 1 < posts.length; i++) {
      const a = posts[i], b = posts[i + 1];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 2.2) continue;
      const at = u => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u - 0.2 * Math.sin(Math.PI * u), a[2] + (b[2] - a[2]) * u + 0.02], pts = [0, 1, 2, 3, 4].map(s => at(s / 4));
      HL(pts, 'metal');
      const n = 18; for (let s = 0; s < n; s++) { const [x, y, z] = at((s + 0.5) / n), [x1, y1] = at((s + 1) / n), [x0, y0] = at(s / n); links.push({ x, y, z, rx: s % 2 ? Math.PI / 2 : 0.15, rz: Math.atan2(y1 - y0, x1 - x0) }); }
    }
    scatter(k, link, links);
  }
  // ---------- the iron ladder on the right ----------
  const loose = [];
  {
    const LX = LADDER_X, brackets = [];
    for (let y = 0.4; y <= TOPY + 0.01; y += 0.875) brackets.push([y, Math.max(F(LX - 0.3, y), F(LX + 0.3, y), F(LX, y + 0.4), F(LX, y - 0.4)) + 0.2]);
    const zAt = y => { for (let i = 0; i + 1 < brackets.length; i++) { const [y0, z0] = brackets[i], [y1, z1] = brackets[i + 1]; if (y <= y1) return z0 + (z1 - z0) * (y - y0) / (y1 - y0); } return brackets.at(-1)[1]; };
    const ez = edgeZ(LX), flange = weather(block(0.12, 0.16, 0.04, { bevel: 0.015 }), '#6E3D26'), top = brackets.at(-1)[1];
    for (const sx of [-0.28, 0.28]) {
      add('iron', rod(brackets.map(([y, z], i) => [LX + sx + 0.012 * Math.sin(i * 2.1), y, z]), 0.032, RUST), rod([[LX + sx, TOPY - 0.1, top], [LX + sx, TOPY + 0.7, top - 0.02], [LX + sx, TOPY + 1.05, (top + ez) / 2 - 0.1], [LX + sx, TOPY + 0.8, ez - 0.55], [LX + sx, TOPY, ez - 0.62]], 0.032, RUST));
      for (const [y, z] of brackets) { const w = F(LX + sx, y); add('iron', rod([[LX + sx, y, z], [LX + sx, y - 0.03, (z + w) / 2], [LX + sx, y, w - 0.05]], 0.024, '#6E3D26'), place(flange, LX + sx, y, w + 0.02)); }
    }
    const rung = weather(rough(turned([[0, -0.3], [0.034, -0.3], [0.034, -0.26], [0.022, -0.25], [0.018, 0], [0.022, 0.25], [0.034, 0.26], [0.034, 0.3], [0, 0.3]], 7), { amount: 0.008, size: 0.1 }).rotateZ(Math.PI / 2), '#A05A34', { size: 0.12, blotch: 0.2 }), fixedR = [];
    for (let y = 0.7; y < TOPY; y += 0.3) {
      if (y > 6.0 && y < 7.0) continue;
      const z = zAt(y), isLoose = Math.abs(y - 3.1) < 0.14 || Math.abs(y - 9.4) < 0.14 || Math.abs(y - 12.1) < 0.14;
      const h = k.hold(LX - 0.24, y, LX + 0.24, y, z + 0.02, 'metal', isLoose ? { kind: 'loose' } : undefined);
      if (isLoose) { const m = k.mesh(rung, mPaint); m.position.set(LX, y, z); m.rotation.z = 0.09; k.looseMesh(h, m); loose.push(h); } else fixedR.push({ x: LX, y, z, rz: (rand() - 0.5) * 0.03 });
    }
    scatter(k, rung, fixedR);
    for (const sx of [-0.28, 0.28]) { const pts = []; for (let y = 6.0; y <= 7.01; y += 0.5) pts.push([LX + sx, y, zAt(y) + 0.02]); HL(pts, 'metal'); }
    for (const [sx, y] of [[0.28, 6.3], [-0.28, 6.72]]) add('iron', rod([[LX + sx, y, zAt(y)], [LX + sx * 0.75, y - 0.01, zAt(y) + 0.02], [LX + sx * 0.6, y - 0.06, zAt(y) + 0.05]], [0.022, 0.008], '#A05A34'));
    k.solidBox(LX - 0.3, LX + 0.3, 0.3, TOPY, zAt(7) - 0.1);
  }
  // ---------- cliff solids ----------
  {
    const col = x => { const out = []; for (let y = -1.5; y < TOPY + 0.01; y += 0.25) out.push(F(x + 0.002, y)); return out; }, cols = []; // sampled every 25 cm, shared by neighbouring boxes
    for (let x = -9.5; x < 9.51; x += 0.25) cols.push(col(x));
    for (let i = 0; i + 2 < cols.length; i += 2) for (let j = 0; j + 2 < cols[0].length; j += 2) {
      let z = -99; for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) z = Math.max(z, cols[i + a][j + b]);
      k.solidBox(-9.5 + i * 0.25, -9 + i * 0.25, -1.5 + j * 0.25, -1 + j * 0.25, z);
    }
  }

  // =========================================================
  // THE CLIFF TOP: wall, gate and lamp, cottage, crane, the cross
  // =========================================================
  const WALLC = ['#9C9A94', '#8B939B', '#A8A093', '#7F8A92'];
  {
    const stones = [0.36, 0.44, 0.52, 0.62].map((w, i) => weather(block(w, 0.26, 0.48, { bevel: 0.05, wear: 0.045, seed: i + 3, cell: 0.3 }), '#fff', { size: 0.4, seed: i, top: 1.15, growth: '#7E9A58', amount: 0.3 }));
    const copes = [0.17, 0.22].map((w, i) => weather(block(w, 0.3, 0.6, { bevel: 0.05, wear: 0.05, seed: i + 9, cell: 0.3 }), '#fff', { size: 0.4, seed: i + 5, top: 1.15, growth: '#C9A84A', amount: 0.35 }));
    const lay = stones.map(() => []), cap = copes.map(() => []), W = [0.36, 0.44, 0.52, 0.62], CW = [0.17, 0.22];
    for (const [a, b] of [[-9.7, -1.0], [1.0, 9.7]]) {
      for (let r = 0; r < 2; r++) for (let x = a + (r ? -0.1 : 0); x < b - 0.15;) { const i = Math.floor(rand() * 4), w = Math.min(W[i], b - x); lay[i].push({ x: x + w / 2, y: TOPY + 0.13 + r * 0.25, z: edgeZ(x + w / 2) - 0.36 + (rand() - 0.5) * 0.05, sx: w / W[i] * 0.98, sy: 0.96 + rand() * 0.08, rz: (rand() - 0.5) * 0.05, ry: (rand() - 0.5) * 0.1, color: WALLC[Math.floor(rand() * 4)] }); x += w; }
      for (let x = a; x < b - 0.1;) { const i = rand() < 0.5 ? 0 : 1; cap[i].push({ x: x + CW[i] / 2, y: TOPY + 0.645 + (rand() - 0.5) * 0.015, z: edgeZ(x + CW[i] / 2) - 0.38, rz: 0.1 + (rand() - 0.5) * 0.12, ry: (rand() - 0.5) * 0.08, color: WALLC[Math.floor(rand() * 4)] }); x += CW[i] - 0.01; }
    }
    lay.forEach((l, i) => scatter(k, stones[i], l)); cap.forEach((l, i) => scatter(k, copes[i], l));
  }
  for (let x = -9.6; x < 9.6; x += 0.52) {
    if (x > -0.95 && x < 0.95) continue;
    const ez = edgeZ(x + 0.26) - 0.12;
    k.hold(x + 0.02, TOPY + 0.79, x + 0.5, TOPY + 0.79, ez + 0.02, 'stone');
    k.solidBox(x, x + 0.52, TOPY - 0.1, TOPY + 0.79, ez + 0.02);
  }
  {
    const flag = [1, 2].map(i => weather(block(0.44, 0.07, 0.5, { bevel: 0.025, wear: 0.02, seed: i }), '#A39F96', { size: 0.3, seed: i, growth: '#7E9A58', amount: 0.3 })), lists = [[], []];
    for (let x = -9.4; x < 9.4; x += 0.45) {
      const za = edgeZ(x) - 0.85, zb = edgeZ(x + 0.45) - 0.85;
      if (x > -1.6 && x < 1.15) continue;
      k.hold(x, plateauY(x, za) - 0.02, x + 0.45, plateauY(x + 0.45, zb) - 0.02, Math.min(za, zb), 'stone');
      lists[rand() < 0.5 ? 0 : 1].push({ x: x + 0.22, y: TOPY + 0.02, z: Math.min(za, zb) + 0.05, ry: (rand() - 0.5) * 0.2 });
    }
    for (let i = 0; i < 9; i++) lists[i % 2].push({ x: (rand() - 0.5) * 0.7, y: plateauY(0, edgeZ(0) - 0.5) - 0.02, z: edgeZ(0) - 0.2 - i * 0.09, s: 1.1, ry: rand() * 3 });
    lists.forEach((l, i) => scatter(k, flag[i], l));
  }
  for (const sx of [-1, 1]) {
    const x = sx * 1.15, ez = edgeZ(x) - 0.4;
    const stack = [[0.46, 0.34, 0], [0.4, 0.3, 0.32], [0.44, 0.3, 0.6], [0.39, 0.32, 0.88]].map(([w, h, y], i) => place(weather(block(w, h, w, { bevel: 0.04, wear: 0.025, seed: i + (sx > 0 ? 4 : 0) }), WALLC[(i + (sx > 0 ? 1 : 0)) % 4], { seed: i, growth: '#C9A84A', amount: 0.25 }), 0, y + h / 2 - 0.02, 0, { ry: (rand() - 0.5) * 0.1 }));
    stack.push(place(weather(turned([[0.36, 0], [0.37, 0.05], [0.33, 0.1], [0.12, 0.16], [0, 0.17]], 4, 0.5), '#B4AEA2'), 0, 1.17, 0, { ry: Math.PI / 4 }), place(weather(turned([[0.05, 0], [0.06, 0.03], [0.13, 0.1], [0.14, 0.18], [0.09, 0.26], [0, 0.28]], 14), '#B4AEA2'), 0, 1.31, 0));
    add('top', place(join(stack), x, TOPY, ez));
    k.hold(x - 0.2, TOPY + 1.25, x + 0.2, TOPY + 1.25, ez + 0.24, 'stone');
  }
  // the gate hangs open and creaks
  const gate = new THREE.Group();
  {
    gate.position.set(0.95, TOPY + 0.1, edgeZ(0.95) - 0.4); root.add(gate);
    const b = (p, r = 0.018) => rod(p, r, IRON, { seg: 6 }), scroll = (cx, cy, s) => b(Array.from({ length: 9 }, (_, i) => { const a = i * 0.75, q = 0.11 * (1 - i / 11); return [cx + s * Math.cos(a) * q, cy + Math.sin(a) * q, 0]; }), 0.012);
    const bars = [b([[-0.03, -0.05, 0], [-0.03, 0.5, 0], [-0.03, 1.0, 0]], 0.026), b([[-0.77, 0, 0], [-0.77, 0.4, 0], [-0.77, 0.82, 0]], 0.022), b([[0, 0.08, 0], [-0.4, 0.08, 0], [-0.78, 0.08, 0]]), b([[0, 0.62, 0], [-0.4, 0.62, 0], [-0.78, 0.62, 0]]), b([[-0.03, 0.98, 0], [-0.25, 0.94, 0], [-0.5, 0.86, 0], [-0.77, 0.82, 0]])];
    for (let i = 1; i < 5; i++) bars.push(b([[-0.03 - i * 0.148, 0.08, 0], [-0.03 - i * 0.148, 0.4, 0], [-0.03 - i * 0.148, 0.95 - i * 0.03, 0]], 0.013));
    bars.push(scroll(-0.2, 0.77, 1), scroll(-0.58, 0.73, -1));
    prop(k.mesh(join(bars), mPaint, gate));
  }
  // the lamp on its post by the gate
  const lampPivot = new THREE.Group(), gateLight = light(C.warm, 9, 9, V(0, 0, 0));
  {
    const x = -1.6, ez = edgeZ(x) - 0.55;
    add('top', place(weather(turned([[0.12, 0], [0.13, 0.12], [0.08, 0.2], [0.09, 0.26], [0.055, 0.34], [0.045, 1.3], [0.065, 1.33], [0.065, 1.38], [0.04, 1.42], [0.036, 2.42], [0.06, 2.45], [0.07, 2.5], [0.03, 2.56], [0, 2.62]], 12), IRON), x, TOPY, ez),
      rod([[x, TOPY + 2.36, ez], [x + 0.2, TOPY + 2.52, ez + 0.07], [x + 0.45, TOPY + 2.5, ez + 0.16], [x + 0.55, TOPY + 2.4, ez + 0.2]], 0.022, IRON), rod([[x, TOPY + 2.0, ez], [x + 0.16, TOPY + 2.14, ez + 0.06], [x + 0.24, TOPY + 2.34, ez + 0.09], [x + 0.36, TOPY + 2.5, ez + 0.12]], 0.015, IRON));
    lampPivot.position.set(x + 0.55, TOPY + 2.38, ez + 0.2); root.add(lampPivot);
    const body = new THREE.Group(); body.position.y = -0.34; lampPivot.add(body);
    const cage = [turned([[0.02, 0.32], [0.025, 0.26], [0.06, 0.24], [0.07, 0.2], [0.17, 0.12], [0.175, 0.1], [0.13, 0.1]], 8), turned([[0, -0.2], [0.05, -0.18], [0.12, -0.15], [0.12, -0.12], [0.1, -0.11]], 8)].map(g => weather(g, IRON));
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.4; cage.push(line([Math.cos(a) * 0.105, -0.13, Math.sin(a) * 0.105], [Math.cos(a) * 0.135, 0.11, Math.sin(a) * 0.135], 0.009, IRON)); }
    prop(k.mesh(join(cage), mPaint, body));
    const glass = new THREE.Mesh(turned([[0, -0.11], [0.05, -0.1], [0.065, 0], [0.05, 0.07], [0.03, 0.1], [0, 0.1]], 12), new THREE.MeshBasicMaterial({ color: '#FFD08A', fog: false })); body.add(prop(fx(glass)));
    gateLight.position.set(0, -0.36, 0.1); lampPivot.add(gateLight);
    const gs = sprite('#FFB866', 1.5, V(0, 0, 0), 0.5); root.remove(gs); body.add(gs);
  }
  // the cross for the keeper who did not come back, a wreath gone brown
  {
    const x = -6.4, ez = edgeZ(x) - 1.3, y = plateauY(x, ez), wood = '#9A8468';
    add('top', place(join([place(weather(block(0.12, 1.3, 0.09, { bevel: 0.02, wear: 0.012 }), wood, { size: 0.25 }), 0, 0.6, 0), place(weather(block(0.66, 0.11, 0.08, { bevel: 0.02, wear: 0.012, seed: 2 }), wood, { size: 0.25 }), 0, 0.92, 0.03, { rz: 0.03 }),
      place(weather(new THREE.TorusGeometry(0.2, 0.045, 7, 16), '#6B6A3E', { size: 0.1, blotch: 0.2 }), 0.02, 0.74, 0.09), ...Array.from({ length: 5 }, (_, i) => { const a = i * 1.257 + 0.4; return place(foliage(i + 2, { leaves: 14, size: 0.6, colors: i % 2 ? ['#A84A4E', '#D06A62'] : ['#6E7A40', '#8C9450'], core: false }), 0.02 + Math.cos(a) * 0.2, 0.74 + Math.sin(a) * 0.2, 0.12, { s: 0.15 }); }),
      ...[[-0.25, 0.1], [0.2, 0.16], [0, 0.2], [0.32, 0.02], [-0.12, 0.24]].map(([px, pz], i) => place(weather(rock(i + 4, { detail: 2 }), WALLC[i % 4]), px, 0.04, pz, { s: 0.24 }))]), x, y, ez, { ry: 0.15, rz: 0.06 }));
  }
  // a bench facing the sea, an oilskin forgotten on it
  {
    const x = 7.0, z = edgeZ(6.4) - 1.4, y = plateauY(x, z), P = [];
    for (const sx of [-0.68, 0.68]) P.push(place(weather(plate([[-0.24, 0], [-0.14, 0], [-0.1, 0.36], [0.12, 0.36], [0.16, 0], [0.26, 0], [0.2, 0.44], [-0.14, 0.44], [-0.24, 0.98], [-0.32, 0.98], [-0.2, 0.4]], 0.09, { bevel: 0.02 }), '#6B5240'), sx, 0, 0, { ry: -Math.PI / 2 }));
    for (const [yy, zz, rx] of [[0.46, -0.06, 0], [0.46, 0.1, 0.02], [0.68, -0.2, 1.37], [0.86, -0.24, 1.37]]) P.push(place(weather(block(1.75, 0.045, 0.14, { bevel: 0.015, wear: 0.008, cell: 0.4 }), '#A5886A', { size: 0.4 }), 0, yy, zz, { rx, ry: 0.01 }));
    P.push(place(weather(rough(block(0.42, 0.5, 0.09, { bevel: 0.04, wear: 0.05, cell: 0.1 }), { amount: 0.05, size: 0.2 }), '#F0B63A', { size: 0.2 }), 0.42, 0.72, -0.12, { rx: -0.2 }));
    add('top', place(join(P), x, y, z, { ry: -0.25 }));
  }
  // ---------- the keeper's cottage: rubble walls, slate roof, one window still lit and the cat in it ----------
  const cottageLight = light('#FF9A4A', 14, 12, V(-6.6, TOPY + 1.3, 1.5));
  const catTail = new THREE.Group();
  {
    const x0 = -9.3, x1 = -4.3, z0 = -3.6, z1 = 0.7, h = 2.7, xm = (x0 + x1) / 2, zm = (z0 + z1) / 2, ru = rubbleTex(); ru.wrapS = ru.wrapT = THREE.RepeatWrapping;
    const mRub = toon('#fff', { map: ru }), pitch = 0.72, half = (z1 - z0) / 2, rise = Math.tan(pitch) * half, eave = TOPY + h - 0.2;
    const front = new THREE.PlaneGeometry(x1 - x0, h + 0.3); uvScale(front, 2, 1.2); front.translate(xm, TOPY + h / 2 - 0.25, z1);
    const gab = new THREE.ShapeGeometry(new THREE.Shape([V2(-half, -h - 0.1), V2(half, -h - 0.1), V2(half, 0), V2(0, rise), V2(-half, 0)])); uvScale(gab, 0.4, 0.42); gab.rotateY(Math.PI / 2); gab.translate(x1, eave, zm);
    k.mesh(mergeGeos([front, gab.toNonIndexed()].map(g => (g.index ? g.toNonIndexed() : g))), mRub);
    const P = [], cut = memo((w, hh, d, seed) => weather(block(w, hh, d, { bevel: 0.03, wear: 0.018, seed, cell: 0.3 }), WALLC[seed], { seed, size: 0.4 }), (w, hh, d, seed) => [w, hh, d, seed % 4]), stone = (w, hh, d, x, y, z, seed = 1, o) => P.push(place(cut(w, hh, d, seed), x, y, z, o));
    for (let i = 0; i < 8; i++) for (const cx of [x0, x1]) { const L = i % 2 ? 0.5 : 0.3, D2 = i % 2 ? 0.3 : 0.5, s = cx === x0 ? 1 : -1; stone(L, 0.33, D2, cx + s * (L / 2 - 0.05), TOPY + 0.12 + i * 0.335, z1 - D2 / 2 + 0.05, i + 3); }
    // roof: courses of slates with a few slipped, ridge tiles, a lean chimney
    const slates = [], rl = half / Math.cos(pitch) + 0.3, NR = 9, NS = 13;
    for (const s of [1]) for (let r = 0; r < NR; r++) for (let i = 0; i <= NS; i++) {
      const d = (r + 0.5) * rl / NR, x = x0 - 0.2 + (i + (r % 2 ? 0 : 0.5)) * (x1 - x0 + 0.4) / (NS + 0.5) + 0.1, slip = rand() < 0.06 ? 0.12 : 0;
      slates.push({ x, y: eave + rise + 0.1 - Math.sin(pitch) * (d + slip), z: zm + s * Math.cos(pitch) * (d + slip), rx: s * (pitch - 0.07), rz: (rand() - 0.5) * 0.03 + slip, color: ['#8FA0B4', '#7D8DA3', '#9BA7B4', '#75879A', '#8D8FA6'][Math.floor(rand() * 5)] });
    }
    scatter(k, weather(block((x1 - x0 + 0.4) / (NS + 0.5) - 0.015, 0.05, rl / NR + 0.1, { bevel: 0.012 }), '#9FA9B4', { size: 0.6 }), slates);
    for (let i = 0; i < 11; i++) P.push(place(weather(turned([[0.13, -0.26], [0.15, -0.26], [0.15, 0.24], [0.13, 0.26]], 8), i % 3 ? '#A06048' : '#8C5444'), x0 + 0.02 + i * 0.496, eave + rise + 0.08, zm, { rz: Math.PI / 2 }));
    P.push(place(weather(moulding([[0.02, -0.12], [0.06, -0.1], [0.06, 0.02], [0, 0.04]], x1 - x0 + 0.5), '#5F4C3E'), xm, eave - 0.1, z1 + 0.16));
    P.push(line([x1 + 0.14, eave + rise, zm], [x1 + 0.14, eave - 0.2, z1 + 0.22], 0.05, '#5F4C3E'));
    for (let i = 0; i < 6; i++) stone(0.62 - (i === 5 ? -0.14 : 0), 0.3, 0.7 - (i === 5 ? -0.14 : 0), x0 + 0.85, TOPY + h + 0.55 + i * 0.29, zm - 0.2, i + 20);
    P.push(place(weather(turned([[0.13, 0], [0.15, 0.05], [0.11, 0.1], [0.12, 0.34], [0.16, 0.38], [0.15, 0.44], [0.1, 0.44]], 12), '#B5694C'), x0 + 0.85, TOPY + h + 2.12, zm - 0.2));
    // door: planks, strap hinges, a horseshoe
    const dx = x1 - 1.2;
    for (let i = 0; i < 5; i++) P.push(place(weather(block(0.17, 1.86, 0.05, { bevel: 0.015, wear: 0.006, seed: i, cell: 0.5 }), i % 2 ? '#3F7A78' : '#468482', { size: 0.5, seed: i }), dx - 0.36 + i * 0.18, TOPY + 0.95, z1 + 0.03));
    for (const y of [0.4, 1.45]) P.push(place(weather(plate([[-0.42, -0.035], [0.2, -0.02], [0.28, 0], [0.2, 0.02], [-0.42, 0.035]], 0.03, { bevel: 0.006 }), IRON), dx, TOPY + y, z1 + 0.07));
    P.push(rod(Array.from({ length: 7 }, (_, i) => { const a = Math.PI * (1.1 + i * 0.3); return [dx + Math.cos(a) * 0.075, TOPY + 1.68 + Math.sin(a) * 0.085, z1 + 0.075]; }), 0.012, '#B08A4A'));
    stone(1.3, 0.24, 0.2, dx, TOPY + 2.0, z1 + 0.02, 31); stone(1.1, 0.12, 0.5, dx, TOPY + 0.03, z1 + 0.25, 33);
    const win = (x, lit) => {
      const y = TOPY + 1.3;
      stone(1.12, 0.2, 0.16, x, y + 0.55, z1 + 0.01, 41); P.push(place(weather(moulding([[0.02, -0.08], [0.14, -0.05], [0.16, 0], [0, 0.02]], 1.05, { wear: 0.008 }), '#B4AEA2'), x, y - 0.42, z1));
      const g = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 0.8), lit ? new THREE.MeshBasicMaterial({ color: '#FFB562' }) : toon('#22303C')); g.position.set(x, y + 0.02, z1 + 0.012); root.add(lit ? fx(g) : g);
      const f = (w, hh, px, py) => P.push(place(weather(block(w, hh, 0.05, { bevel: 0.01 }), '#E6DECB'), x + px, y + py + 0.02, z1 + 0.04));
      f(0.07, 0.86, -0.4, 0); f(0.07, 0.86, 0.4, 0); f(0.8, 0.07, 0, 0.4); f(0.8, 0.07, 0, -0.38); f(0.035, 0.8, 0, 0); f(0.8, 0.035, 0, 0.06);
      if (lit) {
        const dark = new THREE.MeshBasicMaterial({ color: '#4A2418' }), flat = (pts, par, px, py) => { const m = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(pts.map(([a, b]) => V2(a, b)))), dark); m.position.set(px, py, 0); par.add(prop(fx(m))); return m; };
        const cur = weather(plate([[0, 0], [0.2, 0], [0.17, -0.3], [0.08, -0.55], [0, -0.78]], 0.012, { bevel: 0 }), '#D8654A'); P.push(place(cur, x - 0.38, y + 0.42, z1 + 0.024));
        const cat = new THREE.Group(); cat.position.set(x + 0.2, y - 0.33, z1 + 0.018); root.add(cat);
        flat([[-0.11, 0], [-0.13, 0.1], [-0.09, 0.2], [-0.07, 0.25], [-0.085, 0.31], [-0.075, 0.39], [-0.045, 0.355], [0.0, 0.36], [0.03, 0.395], [0.045, 0.31], [0.03, 0.25], [0.07, 0.16], [0.1, 0.06], [0.1, 0]], cat, 0, 0);
        catTail.position.set(0.08, 0.02, 0); cat.add(catTail); flat([[0, -0.015], [0.09, 0], [0.13, 0.06], [0.12, 0.13], [0.1, 0.12], [0.1, 0.07], [0.07, 0.03], [0, 0.02]], catTail, 0, 0);
        sprite('#FF9E50', 2.4, V(x, y, z1 + 0.3), 0.3);
      }
    };
    win(-8.0, false); win(-6.55, true);
    // water butt, creels, a buoy and a coil on the wall
    const bx = x1 - 0.32, stave = ['#9C7A58', '#8A6A4C'].map((q, i) => weather(block(0.155, 0.9, 0.05, { bevel: 0.012 }), q, { size: 0.4, seed: i })), staves = Array.from({ length: 12 }, (_, i) => { const a = i * Math.PI / 6; return place(stave[i % 3 ? 1 : 0], Math.sin(a) * 0.29, 0.45, Math.cos(a) * 0.29, { ry: a }); });
    P.push(place(join([...staves, ...[0.14, 0.76].map(y => place(weather(turned([[0.325, -0.035], [0.33, -0.03], [0.33, 0.03], [0.325, 0.035]], 18), IRON), 0, y, 0)), place(paint(new THREE.CircleGeometry(0.28, 16), () => '#3F6A78'), 0, 0.82, 0, { rx: -Math.PI / 2 })]), bx, TOPY, z1 + 0.42));
    P.push(place(weather(turned([[0, -0.2], [0.09, -0.17], [0.15, -0.06], [0.15, 0.06], [0.09, 0.17], [0.03, 0.2], [0.03, 0.27], [0, 0.27]], 14), '#E8683C', { size: 0.2 }), x0 + 0.62, TOPY + 1.75, z1 + 0.16, { rz: 0.1 }), rod([[x0 + 0.62, TOPY + 2.0, z1 + 0.15], [x0 + 0.62, TOPY + 2.15, z1 + 0.08], [x0 + 0.62, TOPY + 2.25, z1]], 0.012, '#D2BA86'));
    add('top', ...P);
  }
  // chimney smoke
  const smoke = [];
  {
    const mat = new THREE.SpriteMaterial({ map: glow, color: '#8A9AA8', transparent: true, opacity: 0.0, depthWrite: false });
    for (let i = 0; i < 16; i++) { const s = new THREE.Sprite(mat.clone()); root.add(fx(s)); smoke.push({ s, t: i / 16 }); }
  }
  // two sheep in the lee of the wall: they chew, and watch whoever comes up
  const sheep = [];
  {
    const wool = weather(rough(rock(5, { detail: 4, lump: 0.5, flat: 0, angle: 1.4 }), { amount: 0.07, size: 0.16, angle: 1.4 }), '#E9E3D2', { size: 0.25, blotch: 0.07, under: 0.75 }), face = '#3B3540';
    const headG = join([place(weather(rough(turned([[0, -0.13], [0.045, -0.12], [0.06, -0.04], [0.085, 0.06], [0.07, 0.13], [0, 0.16]], 12), { amount: 0.005 }), face), 0, 0, 0.05, { rx: -1.9 }), place(weather(rock(9, { detail: 2, flat: 0, angle: 1.4 }), '#E9E3D2'), 0, 0.09, -0.03, { sx: 0.17, sy: 0.12, sz: 0.15 }),
      ...[-1, 1].flatMap(s => [place(weather(plate([[0, -0.03], [0.09, -0.035], [0.15, 0], [0.09, 0.035], [0, 0.03]], 0.02, { bevel: 0.006 }), face), s * 0.06, 0.05, -0.02, { ry: s > 0 ? 0 : Math.PI, rz: s * -0.35 }), place(paint(new THREE.SphereGeometry(0.016, 6, 5), () => '#F2D27A'), s * 0.055, 0.035, 0.085)])]);
    for (const [x, dz, ry, s] of [[3.0, 1.5, 0.7, 1], [4.15, 1.75, -0.5, 0.86]]) {
      const g = prop(new THREE.Group()), z = edgeZ(x) - dz; g.position.set(x, plateauY(x, z), z); g.rotation.y = ry; g.scale.setScalar(s * 1.15); root.add(g);
      const b = k.mesh(join([place(wool, 0, 0.46, 0, { sx: 0.62, sy: 0.56, sz: 0.95 }), ...[[-0.14, 0.25], [0.14, 0.25], [-0.14, -0.25], [0.14, -0.25]].map(([a, c]) => place(weather(turned([[0.045, 0], [0.035, 0.05], [0.03, 0.3], [0, 0.31]], 7), face), a, 0, c))]), mPaint, g);
      const hd = k.mesh(headG, mPaint, g); hd.position.set(0, 0.68, 0.5); sheep.push({ g, hd, b, ry, x, seed: x });
    }
  }
  // gorse, thorn trees bent by the wind, a wire fence, stones in the grass
  {
    const gorse = join([foliage(4, { leaves: 110, size: 0.15, colors: ['#3F6B3E', '#567F45', '#6F9550'] }), foliage(14, { leaves: 34, size: 0.13, colors: ['#F0C23C', '#F7D860'], core: false })]), at = (x, d) => { const z = edgeZ(x) - d; return { x, y: plateauY(x, z), z }; };
    scatter(k, gorse, [[5.2, 3.0, 1.3], [8.6, 3.4, 1.7], [9.8, 2.2, 1.2], [-11, 2, 1.6], [12, 4, 2], [7, 7, 1.8], [-13, 6, 2.2], [15, 9, 2.6], [10, 13, 2.4], [-17, 9, 2.4], [18, 5, 2]].map(([x, d, s], i) => ({ ...at(x, d), y: at(x, d).y + s * 0.26, s, ry: i * 1.3 })), { prop: true });
    const thorn = seed => { const r = rng(seed), q = [weather(tubeGeo([V(0, -0.2, 0), V(0.1, 0.6, 0), V(0.45, 1.2, 0.05), V(1.0, 1.65, 0)], [0.13, 0.05], { seg: 8, noise: 0.4, rand: r }), '#6B5B50')]; for (const [a, b, z] of [[0.3, 1.0, 0.3], [0.5, 1.3, -0.25], [0.75, 1.5, 0.15]]) q.push(rod([[a, b, 0], [a + 0.5, b + 0.45, z], [a + 1.1, b + 0.55, z * 1.6]], [0.045, 0.015], '#6B5B50')); for (const [a, b, z, s] of [[1.1, 1.75, 0, 1.15], [1.7, 1.95, 0.25, 0.9], [1.3, 2.05, -0.3, 0.9], [2.1, 1.85, -0.1, 0.65]]) q.push(place(foliage(seed + a * 9, { leaves: 60, size: 0.2, colors: ['#3A5A40', '#4F7349', '#6A8A52'], squash: 0.5 }), a, b, z, { sx: s * 1.3, sy: s, sz: s })); return join(q); };
    scatter(k, thorn(3), [{ ...at(11.2, 6), s: 1.25 }, { ...at(-12.5, 10), s: 1.4, ry: 0.4 }, { ...at(16.5, 15), s: 1.6, ry: -0.3 }, { ...at(8.5, 19), s: 1.5, ry: 0.2 }], { prop: true });
    const posts = []; for (let i = 0; i < 12; i++) { const x = 9.5 + i * 0.9, p = at(x, 5.4 + i * 1.1); posts.push({ ...p, rz: (rand() - 0.5) * 0.25, rx: (rand() - 0.5) * 0.2 }); }
    scatter(k, weather(block(0.1, 1.5, 0.1, { bevel: 0.025, wear: 0.015 }), '#8C7A66'), posts, { prop: true });
    for (const dy of [0.35, 0.62]) for (let i = 0; i + 1 < posts.length; i++) { const a = posts[i], b = posts[i + 1]; add('far', line([a.x, a.y + dy, a.z], [b.x, b.y + dy, b.z], 0.012, '#6E7680', { seg: 3 })); }
    scatter(k, weather(rock(12), '#8B939B', { growth: '#C9A84A', amount: 0.35 }), Array.from({ length: 14 }, () => { const x = -14 + rand() * 30; const p = at(x, 2.2 + rand() * 12); return { ...p, s: 0.3 + rand() * 0.7, sy: 0.3 + rand() * 0.3, ry: rand() * 6 }; }).filter(p => Math.hypot(p.x, p.z) > 4.5 && !(p.x < -3.8 && p.x > -9.8 && p.z > -4)), { prop: true });
  }
  // the supply derrick leaning over the edge, its hook swinging on the wind
  {
    const x = 7.7, ez = edgeZ(x) - 0.5, px = x - 0.05, py = TOPY + 3.15, hz = ez + 1.4, wood = '#A2643F', P = [];
    const beam = (a, b, w, col = wood) => { const d = V().subVectors(V(...b), V(...a)), L = d.length(), g = weather(block(w, L, w, { bevel: 0.03, wear: 0.01, cell: 0.5 }), col, { size: 0.5 }); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize())); return g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); };
    P.push(beam([x, TOPY - 0.2, ez], [x, TOPY + 3.1, ez], 0.24), beam([x, TOPY + 2.75, ez - 0.35], [px, TOPY + 3.38, hz + 0.15], 0.17), beam([x, TOPY + 1.6, ez], [px, TOPY + 3.02, ez + 0.95], 0.12), beam([x, TOPY, ez - 1.0], [x, TOPY + 1.9, ez], 0.12));
    for (const y of [0.25, 1.55, 2.6]) P.push(place(weather(block(0.29, 0.09, 0.29, { bevel: 0.015 }), IRON), x, TOPY + y, ez));
    P.push(place(weather(turned([[0.0, -0.3], [0.24, -0.3], [0.24, -0.26], [0.13, -0.25], ...Array.from({ length: 11 }, (_, i) => [i % 2 ? 0.185 : 0.15, -0.23 + i * 0.046]), [0.13, 0.25], [0.24, 0.26], [0.24, 0.3], [0, 0.3]], 16), '#C9AE78', { size: 0.2 }), x, TOPY + 1.05, ez + 0.32, { rz: Math.PI / 2 }), rod([[x + 0.3, TOPY + 1.05, ez + 0.32], [x + 0.42, TOPY + 1.05, ez + 0.32], [x + 0.44, TOPY + 1.28, ez + 0.42], [x + 0.6, TOPY + 1.3, ez + 0.43]], 0.02, IRON));
    const wheel = join([weather(turned([[0.16, -0.05], [0.19, -0.05], [0.15, 0], [0.19, 0.05], [0.16, 0.05]], 20), IRON), ...[0, 1, 2].map(i => place(weather(block(0.32, 0.03, 0.03, { bevel: 0.008 }), IRON), 0, 0, 0, { ry: i * Math.PI / 3 }))]);
    P.push(place(wheel, px, py + 0.02, hz, { rz: Math.PI / 2 }), rod([[px, py + 0.17, hz], [x, TOPY + 2.3, ez + 0.85], [x, TOPY + 1.2, ez + 0.45]], 0.018, '#C9AE78'));
    add('top', ...P);
    const mv = k.mover(px, py, t => 0.13 * Math.sin(t * 0.85) + 0.1 * gustAt(t) * Math.sin(t * 2.1)), len = 6.4, Y = -len;
    const twist = tubeGeo([V(0, 0, hz), V(0.01, -len * 0.3, hz), V(-0.01, -len * 0.7, hz), V(0, Y, hz)], [0.024, 0.024], { seg: 6, rings: 60 });
    const knots = Array.from({ length: 4 }, (_, i) => place(weather(rock(i + 1, { detail: 2, flat: 0 }), '#D2BA86'), 0, -1.4 - i * 1.35, hz, { sx: 0.12, sy: 0.14, sz: 0.12 }));
    k.mesh(join([paint(twist, (qx, qy) => (Math.sin(qy * 38 + qx * 60) > 0 ? '#D8C08C' : '#B0935E')), ...knots, place(weather(rough(block(0.2, 0.26, 0.13, { bevel: 0.04 }), { amount: 0.01 }), '#8A5A3C'), 0, Y - 0.08, hz), place(weather(turned([[0.07, -0.08], [0.09, 0], [0.07, 0.08]], 12), IRON), 0, Y - 0.08, hz, { rz: Math.PI / 2 }),
      rod([[0, Y - 0.18, hz], [0.01, Y - 0.27, hz], [0.13, Y - 0.34, hz], [0.15, Y - 0.46, hz], [0.05, Y - 0.56, hz], [-0.08, Y - 0.52, hz], [-0.13, Y - 0.42, hz], [-0.1, Y - 0.37, hz]], [0.034, 0.016], IRON, { seg: 8 })]), mPaint, mv.group);
    k.hold(px - 0.13, py - len - 0.5, px + 0.13, py - len - 0.5, hz, 'metal', { mover: mv });
    for (let y = 1.2; y < len - 0.3; y += 0.45) k.hold(px, py - y, px, py - y - 0.45, hz, 'wood', { mover: mv });
  }

  // =========================================================
  // THE TOWER
  // =========================================================
  const lathe = (zone, profile, col, segs = 72, o = {}) => add(zone, weather(turned(profile, segs, 0.5), col, { size: 0.7, blotch: 0.07, ...o }));
  const onT = (phi, y, dr = 0) => { const r = TR(y) + dr; return [r * Math.sin(phi), r * Math.cos(phi)]; };
  const onWall = (g, phi, y, r = TR(y)) => place(g, r * Math.sin(phi), y, r * Math.cos(phi), { ry: phi }); // built flat, x across, z out of the wall
  const vline = (phi, y1, y2, dr, mat = 'stone', o) => { const n = Math.max(1, Math.ceil((y2 - y1) / 0.42)); return HL(Array.from({ length: n + 1 }, (_, i) => { const y = y1 + (y2 - y1) * i / n, [x, z] = onT(phi, y, dr); return [x, y, z]; }), mat, o); };
  const harc = (p1, p2, y, r, mat = 'stone', o) => { const n = Math.max(1, Math.ceil(Math.abs(p2 - p1) * r / 0.42)); return HL(Array.from({ length: n + 1 }, (_, i) => { const p = p1 + (p2 - p1) * i / n; return [r * Math.sin(p), y, r * Math.cos(p)]; }), mat, o); };
  const SOLR = (y1, y2, rf) => { for (let x = -3.5; x < 3.5; x += 0.5) for (let y = y1; y < y2 - 1e-6; y += 0.5) { const r = rf(y), xm = Math.min(Math.abs(x), Math.abs(x + 0.5)); if (x < 0 && x + 0.5 > 0) k.solidBox(x, x + 0.5, y, Math.min(y2, y + 0.5), r); else if (xm < r) k.solidBox(x, x + 0.5, y, Math.min(y2, y + 0.5), Math.sqrt(r * r - xm * xm)); } };
  const GRAN = '#B9B2A4', GRANC = ['#BDB6A8', '#AEAAA4', '#C4B9A4', '#A9A8A8'];
  const slab = memo((w, h, d, seed, col) => weather(block(w, h, d, { bevel: 0.03, wear: 0.012, seed, cell: 0.3 }), col, { seed, size: 0.4, top: 1.15 }), (w, h, d, seed = 1, col = GRANC[seed % 4]) => [w, h, d, seed % 4, col]);

  // the shaft: one skin with real openings; its limewash, brick and rust are painted for exactly this wall
  const OPEN = [[0, 0.5 / R0, TY0, TY0 + 2.36], ...WINDOWS.map(([phi, yc]) => [phi, WW / 2 / TR(yc), yc - WH / 2, yc + WH / 2])];
  {
    const uniq = a => a.sort((p, q) => p - q).filter((v, i) => !i || v - a[i - 1] > 1e-4);
    const ph = uniq([...Array.from({ length: 49 }, (_, i) => -Math.PI / 2 + i * Math.PI / 48), ...Array.from({ length: 11 }, (_, i) => Math.PI / 2 + (i + 1) * Math.PI / 12), ...OPEN.flatMap(([p, d]) => [p - d, p + d])]);
    const ys = uniq([...Array.from({ length: 31 }, (_, i) => TY0 + (TY1 - TY0) * i / 30), ...OPEN.flatMap(o => [o[2], o[3]])]);
    const pos = [], nor = [], uv = [], idx = [], np = ph.length;
    ys.forEach(y => ph.forEach(p => { const r = TR(y); pos.push(r * Math.sin(p), y, r * Math.cos(p)); nor.push(Math.sin(p), 0.03, Math.cos(p)); uv.push(p > Math.PI / 2 ? 1.5 - p / Math.PI : p / Math.PI + 0.5, (y - TY0) / (TY1 - TY0)); }));
    for (let j = 0; j + 1 < ys.length; j++) for (let i = 0; i + 1 < np; i++) {
      const pm = (ph[i] + ph[i + 1]) / 2, ym = (ys[j] + ys[j + 1]) / 2;
      if (OPEN.some(([p, d, a, b]) => Math.abs(pm - p) < d && ym > a && ym < b)) continue;
      const a = j * np + i, b = a + 1, c = a + np, d = c + 1; idx.push(a, b, c, b, d, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    k.mesh(g, toon('#D6D3CF', { map: shaftTex() }));
  }
  // plinth: two courses of big worn granite
  for (const [r, y0, y1, n, o] of [[3.36, TOPY - 0.3, 14.8, 26, 0], [3.2, 14.8, TY0, 24, 0.5]]) for (let i = 0; i < n; i++) {
    const p = (i + o) * 2 * Math.PI / n; if (Math.cos(p) < 0.1) continue;
    add('tower', place(slab(2 * r * Math.sin(Math.PI / n) + 0.02, y1 - y0, 0.4, i), (r - 0.2) * Math.sin(p), (y0 + y1) / 2, (r - 0.2) * Math.cos(p), { ry: p }));
  }
  add('tower', place(paint(new THREE.CircleGeometry(3.1, 40), () => '#A9A498'), 0, TY0 - 0.004, 0, { rx: -Math.PI / 2 }));
  for (const yc of COURSES) { const r = TR(yc); lathe('tower', [[r - 0.05, yc - 0.17], [r + 0.01, yc - 0.17], [r + 0.11, yc - 0.09], [r + 0.15, yc - 0.03], [r + 0.16, yc + 0.06], [r + 0.14, yc + 0.1], [r - 0.05, yc + 0.13]], GRAN, 72, { growth: '#8C9A5A', amount: 0.15 }); }
  // the inside of an opening: a box seen from within
  const reveal = (w, h, d, col) => { const g = new THREE.BoxGeometry(w, h, d).toNonIndexed(), p = g.attributes.position, n = g.attributes.normal; for (let i = 0; i < p.count; i += 3) for (const A of [p, n]) { const t = [A.getX(i), A.getY(i), A.getZ(i)]; A.setXYZ(i, A.getX(i + 2), A.getY(i + 2), A.getZ(i + 2)); A.setXYZ(i + 2, ...t); } for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i)); return paint(g, (x, y, z) => new THREE.Color(col).multiplyScalar(0.45 + 0.55 * (z / d + 0.5))).translate(0, 0, -d / 2); };
  const arch = (w, side, y0, rise, y1, d) => { const pts = [[-w / 2 - side, y0], [-w / 2, y0]]; for (let i = 0; i <= 10; i++) { const t = i / 10 * 2 - 1; pts.push([t * w / 2, y0 + rise * Math.sqrt(1 - t * t * 0.98)]); } pts.push([w / 2, y0], [w / 2 + side, y0], [w / 2 + side, y1], [-w / 2 - side, y1]); return plate(pts, d, { bevel: 0.02 }); };
  // the door
  const TEAL = '#3F7F86', strap = L => weather(plate([[0, -0.035], [L * 0.75, -0.022], [L * 0.82, -0.05], [L * 0.9, -0.045], [L, 0], [L * 0.9, 0.045], [L * 0.82, 0.05], [L * 0.75, 0.022], [0, 0.035]], 0.03, { bevel: 0.008 }), IRON);
  {
    const r = R0, y = TY0, P = [place(reveal(1.02, 2.38, 0.3, '#8D8474'), 0, 1.18, 0)];
    for (const sx of [-1, 1]) for (let i = 0; i < 5; i++) { const w = i % 2 ? 0.22 : 0.32; P.push(place(slab(w, 0.465, 0.27, i + (sx > 0 ? 5 : 0), i % 2 ? '#918A7F' : '#8A867F'), sx * (0.5 + w / 2), 0.235 + i * 0.47, 0.005)); }
    P.push(place(weather(arch(1.0, 0.27, 2.06, 0.26, 2.7, 0.3), '#8B8376', { size: 0.4 }), 0, 0, 0.01), place(slab(0.24, 0.42, 0.36, 2, '#8F8A82'), 0, 2.48, 0.02), place(slab(1.3, 0.1, 0.42, 3, '#B4AEA4'), 0, -0.02, 0.12));
    for (let i = 0; i < 5; i++) P.push(place(weather(block(0.205, 2.36, 0.06, { bevel: 0.018, wear: 0.008, seed: i, cell: 0.4 }), i % 2 ? TEAL : '#478A8E', { size: 0.35, seed: i, blotch: 0.09 }), -0.41 + i * 0.205, 1.18, -0.16));
    for (const yy of [0.42, 1.85]) P.push(place(strap(0.86), -0.49, yy, -0.115));
    P.push(place(weather(new THREE.TorusGeometry(0.07, 0.015, 7, 16), '#C79A48'), 0.32, 1.05, -0.09), place(weather(turned([[0.04, 0], [0.045, 0.02], [0.02, 0.05], [0, 0.055]], 10), '#C79A48'), 0.32, 1.12, -0.13, { rx: Math.PI / 2 }));
    for (let i = 0; i < 6; i++) P.push(place(weather(rock(3, { detail: 1, flat: 0 }), IRON), -0.41 + (i % 3) * 0.33, i < 3 ? 0.42 : 1.85, -0.095, { s: 0.045 }));
    // date stone over the arch
    P.push(place(slab(0.6, 0.3, 0.1, 6, '#B9B09E'), -0.16, 2.98, 0.0));
    const n = (pts, x) => rod(pts.map(([a, b]) => [x - 0.16 + a, 2.98 + b, 0.055]), 0.011, '#5E564C', { seg: 4 });
    P.push(n([[-0.02, 0.05], [0, 0.08], [0, 0], [0, -0.08]], -0.2), n([[0.04, 0.05], [0, 0.08], [-0.04, 0.04], [0, 0], [0.045, -0.04], [0, -0.08], [-0.045, -0.04], [0, 0], [0.04, 0.05]], -0.08), n([[-0.045, 0.08], [0.045, 0.08], [0.02, 0], [-0.01, -0.08]], 0.06), n([[-0.045, 0.08], [0.045, 0.08], [0.02, 0], [-0.01, -0.08]], 0.19));
    add('tower', place(join(P), 0, y, r - 0.02));
    for (const sx of [-1, 1]) vline(sx * 0.62 / r, TY0 + 0.1, TY0 + 2.3, 0.15);
    harc(-0.75 / r, 0.75 / r, TY0 + 2.7, r + 0.16);
    harc(-0.6, 0.6, 14.8, 3.3, 'stone', { cp: 1 });
    harc(-0.55, 0.55, TOPY, 3.45);
    // a ship's lamp on a swan neck
    const lx = 0.42, ly = TY0 + 3.05;
    add('iron', rod([[lx, ly + 0.05, r - 0.1], [lx, ly + 0.2, r + 0.12], [lx, ly + 0.34, r + 0.32], [lx, ly + 0.28, r + 0.5], [lx, ly + 0.14, r + 0.52]], 0.022, IRON), place(weather(turned([[0, 0.17], [0.05, 0.16], [0.07, 0.1], [0.19, 0.04], [0.2, 0.02], [0.17, 0.02]], 16), TEAL), lx, ly, r + 0.52), place(weather(turned([[0.075, 0], [0.08, 0.02], [0.03, 0.06], [0, 0.06]], 12), IRON), lx, ly + 0.05, r - 0.04, { rx: Math.PI / 2 }));
    const dl = new THREE.Mesh(turned([[0, -0.14], [0.05, -0.12], [0.075, -0.04], [0.06, 0.04], [0, 0.05]], 12), new THREE.MeshBasicMaterial({ color: '#FFE0AC', fog: true })); dl.position.set(lx, ly, r + 0.52); root.add(prop(fx(dl)));
    sprite('#FFC37A', 1.5, V(lx, ly - 0.05, r + 0.55), 0.5);
    light('#FFC37A', 2.4, 7, V(lx, ly - 0.1, r + 0.8));
    k.hold(lx - 0.05, ly + 0.28, lx + 0.05, ly + 0.28, r + 0.3, 'metal');
  }
  // windows climbing round with the stair inside; one shutter has broken loose
  const shutter = new THREE.Group(), lifeAt = {};
  {
    const w = WW, h = WH, leafG = s => { const q = []; for (let i = 0; i < 3; i++) q.push(place(weather(block(0.112, h, 0.035, { bevel: 0.012, wear: 0.005, seed: i, cell: 0.35 }), i % 2 ? '#3C7A62' : '#458A6E', { size: 0.3, seed: i }), s * (0.056 + i * 0.112), 0, 0)); for (const y of [-0.36, 0.36]) q.push(place(weather(block(0.33, 0.09, 0.03, { bevel: 0.01 }), '#356B57'), s * 0.168, y, 0.03)); q.push(place(weather(block(0.07, 0.78, 0.025, { bevel: 0.01 }), '#356B57'), s * 0.168, 0, 0.028, { rz: s * -0.36 })); for (const y of [-0.36, 0.36]) q.push(place(strap(0.24), 0, y, 0.055, { ry: s > 0 ? 0 : Math.PI })); return join(q); }, leaves = { [-1]: leafG(-1), 1: leafG(1) };
    const glowT = canvasTex(128, 192, (g, W, H) => { const gr = g.createRadialGradient(W * 0.6, H * 0.45, 8, W * 0.6, H * 0.45, H * 0.7); gr.addColorStop(0, '#FFE3A0'); gr.addColorStop(0.45, '#FFB75C'); gr.addColorStop(1, '#C9682E'); g.fillStyle = gr; g.fillRect(0, 0, W, H); });
    for (const [i, [phi, yc, lit]] of WINDOWS.entries()) {
      const r = TR(yc), dp = w / 2 / r, P = [place(reveal(w, h, 0.32, lit ? '#E0A868' : '#9A917F'), 0, 0, 0)];
      for (const s of [-1, 1]) for (let j = 0; j < 4; j++) { const ww = j % 2 ? 0.13 : 0.2; P.push(place(slab(ww, h / 4 - 0.004, 0.22, i + j + (s > 0 ? 3 : 0)), s * (w / 2 + ww / 2), -h / 2 + (j + 0.5) * h / 4, 0.01)); }
      P.push(place(weather(arch(w, 0.18, h / 2 - 0.14, 0.13, h / 2 + 0.16, 0.26), '#C4BBA9', { size: 0.35, seed: i }), 0, 0, 0.03), place(slab(0.15, 0.24, 0.3, i + 1), 0, h / 2 + 0.03, 0.035));
      P.push(place(weather(moulding([[0.02, -0.17], [0.09, -0.14], [0.11, -0.09], [0.2, -0.07], [0.225, -0.03], [0.21, 0], [-0.3, 0.02]], w + 0.4, { depth: 0.32, wear: 0.01, seed: i }), GRAN, { size: 0.3 }), 0, -h / 2, 0));
      const f = (a, b, x, y, z = -0.24) => P.push(place(weather(block(a, b, 0.045, { bevel: 0.01 }), '#EDE6D4'), x, y, z));
      f(0.06, h, -w / 2 + 0.03, 0); f(0.06, h, w / 2 - 0.03, 0); f(w, 0.06, 0, h / 2 - 0.05); f(w, 0.07, 0, -h / 2 + 0.05); f(w, 0.045, 0, 0.02, -0.22); f(0.028, h, 0, 0);
      for (const s of [-1, 1]) P.push(place(weather(turned([[0.022, -0.05], [0.022, 0.05]], 6), IRON), s * (w / 2 + 0.17), 0.36, 0.12), place(weather(turned([[0.022, -0.05], [0.022, 0.05]], 6), IRON), s * (w / 2 + 0.17), -0.36, 0.12));
      add('tower', onWall(join(P), phi, yc));
      const G = new THREE.Group(); G.position.set((r - 0.31) * Math.sin(phi), yc, (r - 0.31) * Math.cos(phi)); G.rotation.y = phi; root.add(prop(G));
      G.add(lit ? fx(new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: glowT }))) : new THREE.Mesh(new THREE.PlaneGeometry(w, h), toon('#1C2A36')));
      if (lit) sprite('#E8A055', 2.0, V((r + 0.35) * Math.sin(phi), yc, (r + 0.35) * Math.cos(phi)), 0.22);
      lifeAt[yc] = G;
      harc(phi - dp - 0.1, phi + dp + 0.1, yc - h / 2, r + 0.22);
      harc(phi - dp - 0.08, phi + dp + 0.08, yc + h / 2 + 0.16, r + 0.16);
      for (const s of [-1, 1]) vline(phi + s * (dp + 0.06 / r), yc - h / 2 + 0.1, yc + h / 2 - 0.05, 0.12);
      for (const s of [-1, 1]) {
        const banging = s > 0 && yc < 25 && lit, g = banging ? shutter : new THREE.Group(), [hx, hz] = onT(phi + s * (dp + 0.17 / r), yc, 0.13);
        g.position.set(hx, yc, hz); g.rotation.y = phi + s * (0.12 + 0.1 * ((i * 7 + s) % 3) / 3); root.add(g); k.mesh(leaves[s], mPaint, g);
        if (banging) { prop(g); g.userData.base = phi; }
      }
    }
  }
  // inside the lit windows: the keeper pacing, his kettle on the sill, a candle further up
  const keeper = new THREE.Group(), steam = [], flame = new THREE.Group();
  {
    const dark = new THREE.MeshBasicMaterial({ color: '#7A3A1E' }), flat = (pts, par, z = 0, m = dark) => { const q = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(pts.map(([a, b]) => V2(a, b)))), m); q.position.z = z; par.add(prop(fx(q))); return q; };
    const G = lifeAt[23.3]; keeper.position.set(0, -0.52, 0.01); G.add(keeper);
    flat([[-0.24, 0], [-0.25, 0.3], [-0.2, 0.44], [-0.08, 0.5], [-0.1, 0.55], [-0.15, 0.56], [-0.13, 0.62], [-0.16, 0.65], [-0.12, 0.68], [-0.13, 0.74], [-0.17, 0.745], [-0.12, 0.775], [-0.1, 0.84], [0, 0.87], [0.09, 0.84], [0.11, 0.75], [0.1, 0.62], [0.06, 0.52], [0.18, 0.46], [0.24, 0.32], [0.25, 0]], keeper);
    const kit = new THREE.Group(); kit.position.set(0.15, -0.43, 0.13); G.add(kit);
    k.mesh(join([weather(turned([[0, -0.07], [0.07, -0.07], [0.085, -0.03], [0.07, 0.04], [0.03, 0.06], [0.03, 0.07], [0.012, 0.08], [0.014, 0.1], [0, 0.105]], 14), '#C2703C'), rod([[-0.07, -0.01, 0], [-0.1, 0.0, 0], [-0.12, 0.05, 0], [-0.145, 0.06, 0]], [0.018, 0.008], '#C2703C'), rod([[-0.05, 0.05, 0], [-0.03, 0.13, 0], [0.03, 0.13, 0], [0.05, 0.05, 0]], 0.008, IRON)]), mPaint, kit);
    for (let i = 0; i < 4; i++) { const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: '#FFF1DC', transparent: true, opacity: 0, depthWrite: false })); kit.add(fx(m)); steam.push(m); }
    const G2 = lifeAt[31.1]; flame.position.set(-0.1, -0.3, 0.14); G2.add(flame);
    prop(k.mesh(join([place(weather(turned([[0.07, 0], [0.075, 0.015], [0.025, 0.03], [0.025, 0.05]], 10), '#C79A48'), 0, -0.2, 0), place(weather(turned([[0.02, 0], [0.02, 0.13], [0, 0.135]], 8), '#F4EBD6'), 0, -0.15, 0)]), mPaint, G2)).position.copy(flame.position);
    flat([[0, -0.03], [0.018, 0], [0.012, 0.03], [0, 0.07], [-0.012, 0.03], [-0.018, 0]], flame, 0, new THREE.MeshBasicMaterial({ color: '#FFF6D0' }));
    [[0.22, 0.02], [0.2, 0.2], [0.25, 0.32]].forEach(([x, y], i) => { const b = place(weather(block(0.05 + 0.02 * i, 0.2 - 0.02 * i, 0.12, { bevel: 0.008 }), ['#9C4A3E', '#4A6E8A', '#7E7A3E'][i]), x - 0.03 + i * 0.012, -0.44 - 0.01 * i, 0.1); prop(k.mesh(b, mPaint, G2)).position.x = i * 0.04 - 0.02; });
  }
  // string courses all the way round
  COURSES.forEach((yc, i) => harc(-1.05, 1.05, yc + 0.11, TR(yc) + 0.13, 'stone', { cp: i + 2 }));
  // the lightning conductor: two lengths of it left
  const COPPER = '#5FA892';
  {
    const phi = -0.16, clip = weather(join([place(block(0.13, 0.07, 0.03, { bevel: 0.01 }), 0, 0, 0.015), place(block(0.05, 0.08, 0.1, { bevel: 0.015 }), 0, 0, 0.05)]), '#4B5550'), clips = [];
    for (const [ya, yb] of [[21.35, 22.75], [27.6, 32.9]]) {
      const n = Math.round((yb - ya) / 0.55), pts = Array.from({ length: n + 1 }, (_, i) => { const y = ya + (yb - ya) * i / n, [x, z] = onT(phi + 0.0035 * Math.sin(i * 2.3), y, 0.07); return [x, y, z]; });
      pts.push([pts.at(-1)[0] + 0.03, yb + 0.12, pts.at(-1)[2] + 0.07], [pts.at(-1)[0] + 0.12, yb + 0.17, pts.at(-1)[2] + 0.13]);
      add('iron', rod(pts, 0.026, COPPER, { rings: n * 2 }));
      for (let y = ya + 0.3; y < yb; y += 1.1) { const [x, z] = onT(phi, y, 0); clips.push({ x, y, z, ry: phi, rz: (rand() - 0.5) * 0.15 }); }
      vline(phi, ya, yb, 0.09, 'metal');
    }
    scatter(k, clip, clips);
  }
  // old iron eyebolts left from a cable that once ran up the tower
  {
    const eye = weather(join([place(turned([[0.075, 0], [0.08, 0.015], [0.05, 0.03], [0.022, 0.035], [0.02, 0.09]], 10), 0, 0, 0, { rx: Math.PI / 2 }), place(new THREE.TorusGeometry(0.062, 0.017, 7, 16), 0, 0, 0.1)]), '#8A4B2C', { size: 0.08, blotch: 0.2 });
    scatter(k, eye, EYES.map(([phi, y]) => { const [x, z] = onT(phi, y, 0); return { x, y, z, ry: phi, rz: (rand() - 0.5) * 0.5 }; }));
    for (const [phi, y] of EYES) { const [x, z] = onT(phi, y, 0.1); k.hold(x - 0.06, y + 0.05, x + 0.06, y + 0.05, z, 'metal'); }
  }
  // maintenance rungs: what is left of them
  const rags = []; let rag;
  {
    const phi = 0.2, rungG = weather(tubeGeo([V(-0.19, 0.03, -0.17), V(-0.19, 0.01, -0.05), V(-0.17, 0, 0), V(0, -0.012, 0.004), V(0.17, 0, 0), V(0.19, 0.01, -0.05), V(0.19, 0.03, -0.17)], [0.021, 0.021], { seg: 7, rings: 24 }), '#9A5632', { size: 0.12, blotch: 0.2 }), fixed = [];
    const foot = weather(turned([[0.05, 0], [0.05, 0.015], [0.025, 0.03]], 9), '#6E3D26'), feet = [];
    const rung = (phi, y, how, W = 0.38) => {
      const [x, z] = onT(phi, y, 0.14), w = W * Math.cos(phi) / 2, loosened = how === 'loose', h = k.hold(x - w, y, x + w, y, z, 'metal', loosened ? { kind: 'loose', back: 6 } : undefined);
      if (loosened) { const m = k.mesh(rungG, mPaint); m.rotation.set(0, phi, 0.13, 'YXZ'); m.position.set(x, y, z); k.looseMesh(h, m); loose.push(h); } else (how ? keys : fixed).push({ x, y, z, ry: phi, sx: W / 0.38 });
      for (const s of [-1, 1]) { const p = phi + s * 0.075 * W / 0.38, [fx0, fz] = onT(p, y + 0.02, 0); feet.push({ x: fx0, y: y + 0.02, z: fz, ry: p }); }
    };
    const keys = [];
    for (let y = 30.3; y < 32.8; y += 0.38) rung(phi, y, Math.abs(y - 31.44) < 0.1 && 'loose');
    for (const [x, y, how, w] of IRONS) rung(Math.asin(x / (TR(y) + 0.14)), y, how, w);
    const bright = rungG.clone(); paint(bright, () => '#D8C49A'); scatter(k, bright, keys);
    rag = weather(join([rod([[0, 0.03, 0.02], [0.03, -0.01, 0.035], [0, -0.04, 0.02], [-0.02, 0, -0.02], [0, 0.03, 0.02]], 0.02, '#F2B632'), plate([[-0.03, 0], [0.03, 0], [0.07, -0.2], [0.03, -0.17], [0.01, -0.24], [-0.05, -0.19]], 0.012, { bevel: 0.003 })]), '#F2B632', { size: 0.1 });
    for (const q of keys) { const m = new THREE.Group(); m.position.set(q.x + 0.12 * q.sx * Math.cos(q.ry), q.y, q.z); m.rotation.y = q.ry; root.add(prop(m)); k.mesh(rag, mPaint, m); rags.push(m); }
    scatter(k, rungG, fixed); scatter(k, foot.rotateX(Math.PI / 2), feet);
  }
  for (const [x, y, w0] of BRICKS) {
    const phi = Math.asin(x / TR(y)), q = [[0, 0, w0, '#B4634A', 0.15], [-0.17, -0.1, 0.24, '#A4553F', 0.05], [0.12, -0.1, 0.28, '#C2765A', 0.04]].map(([a, b, w, col, out], i) => place(weather(block(w, 0.09, 0.2, { bevel: 0.014, wear: 0.008, seed: i, cell: 0.1 }), col, { size: 0.15, seed: i }), a, b - 0.045, out - 0.1));
    add('tower', onWall(join(q), phi, y));
    const [hx, hz] = onT(phi, y, 0.14), hw = w0 / 2 * Math.cos(phi); k.hold(hx - hw, y, hx + hw, y, hz, 'stone');
  }
  // the painter's chair, left hanging from the second course; the wind keeps it moving
  {
    const [cx, cy] = CHAIR, py = COURSES[1] + 0.2, r = TR(cy) + 0.24, len = py - cy, LINE = '#D8C08C', wob = (t, i) => 0.25 * Math.sin(t * 2 * Math.PI / 3.2);
    add('iron', rod([[cx, py - 0.02, TR(py) - 0.1], [cx, py + 0.02, TR(py) + 0.2], [cx, py + 0.03, r], [cx, py - 0.06, r + 0.03]], [0.032, 0.024], IRON));
    const mv = k.mover(cx, py, wob);
    k.mesh(join([place(weather(block(0.56, 0.05, 0.2, { bevel: 0.015, wear: 0.006 }), '#E0B878', { size: 0.2 }), 0, -len - 0.025, r), rod([[0, 0, r], [0, -len + 0.75, r]], 0.011, LINE, { seg: 5 }), ...[-1, 1].map(q => rod([[0, -len + 0.75, r], [q * 0.24, -len, r], [q * 0.24, -len - 0.07, r]], 0.011, LINE, { seg: 5 })),
      place(weather(turned([[0, -0.2], [0.085, -0.2], [0.095, 0], [0.08, 0], [0.075, -0.03], [0, -0.03]], 16), '#C9CDD0', { size: 0.1 }), 0.13, -len - 0.2, r), place(paint(new THREE.CircleGeometry(0.075, 14), () => '#CB4A34'), 0.13, -len - 0.225, r, { rx: -Math.PI / 2 }), rod([[0.04, -len - 0.2, r], [0.13, -len - 0.05, r], [0.22, -len - 0.2, r]], 0.007, IRON, { seg: 4 }),
      place(weather(block(0.1, 0.1, 0.03, { bevel: 0.01 }), '#CB4A34'), -0.15, -len - 0.2, r + 0.02), rod([[-0.15, -len - 0.05, r + 0.02], [-0.15, -len - 0.16, r + 0.02]], 0.012, '#8A5A3C', { seg: 5 })]), mPaint, mv.group);
    k.hold(cx - 0.26, cy, cx + 0.26, cy, r + 0.04, 'wood', { mover: mv });
    const m = new THREE.Group(); m.position.set(0.21, -len + 0.06, r); mv.group.add(prop(m)); k.mesh(rag, mPaint, m); rags.push(m);
  }
  // brackets carrying the gallery: three swelling courses, each with a nose to hook a finger over
  const CORB = 24;
  {
    const q = [], base = 37.6, C3 = [[0.0, 37.6, 0.26, 38.1], [0.2, 38.1, 0.5, 38.65], [0.43, 38.65, 0.74, 39.3]];
    q.push([-0.3, base - 0.12], [0.02, base - 0.12]);
    for (const [o0, ya, o1, yb] of C3) { for (let i = 0; i <= 5; i++) { const a = i / 5 * Math.PI / 2; q.push([o0 + (o1 - o0) * Math.sin(a), ya + (yb - ya - 0.14) * (1 - Math.cos(a))]); } q.push([o1, yb - 0.04], [o1 - 0.015, yb]); }
    q.push([-0.3, 39.3]);
    const g = [0, 1].map(s => weather(rough(plate(q.map(([a, b]) => [a, b - 38.4]), 0.34, { bevel: 0.028 }), { amount: 0.012, size: 0.3, seed: s, angle: 0.6 }).rotateY(-Math.PI / 2), s ? '#C2B9A6' : '#B3ADA2', { size: 0.4, seed: s, under: 0.7, top: 1.15 })), lists = [[], []];
    const rB = TR(38.4) - 0.01;
    for (let c = 0; c < CORB; c++) {
      const phi = (c + 0.5) * 2 * Math.PI / CORB;
      if (Math.cos(phi) > -0.6) lists[c % 2].push({ x: rB * Math.sin(phi), y: 38.4, z: rB * Math.cos(phi), ry: phi });
      if (Math.cos(phi) > 0.72) for (const [, , o1, yb] of C3) { const r = rB + o1; k.hold(r * Math.sin(phi) - 0.14 * Math.cos(phi), yb, r * Math.sin(phi) + 0.14 * Math.cos(phi), yb, r * Math.cos(phi), 'stone'); }
    }
    lists.forEach((l, i) => scatter(k, g[i], l));
    const r = TR(37.2); lathe('tower', [[r - 0.03, 36.9], [r + 0.04, 36.94], [r + 0.05, 37.02], [r + 0.02, 37.08], [r + 0.02, 37.14], [r + 0.07, 37.18], [r + 0.08, 37.24], [r - 0.03, 37.28]], GRAN);
    harc(-0.95, 0.95, 37.24, r + 0.07);
  }
  lathe('crown', [[2.2, TY1 - 0.06], [3.12, TY1 - 0.06], [3.16, TY1 - 0.02], [3.2, TY1 + 0.06], [3.29, TY1 + 0.1], [3.31, TY1 + 0.16], [3.31, YG - 0.03], [3.29, YG], [0, YG]], '#8C877E', 96, { growth: '#8C9A5A', amount: 0.12 });
  harc(-0.95, 0.95, YG, 3.3, 'stone');
  {
    const RAIL = '#3E5058', bal = weather(turned([[0.045, 0], [0.045, 0.03], [0.02, 0.06], [0.016, 0.2], [0.032, 0.26], [0.016, 0.32], [0.016, 0.47], [0.036, 0.53], [0.036, 0.58], [0.016, 0.64], [0.016, 0.82], [0.03, 0.88], [0.016, 0.94], [0.016, 1.08]], 8), RAIL, { size: 0.2 });
    const std = weather(turned([[0.07, 0], [0.07, 0.05], [0.036, 0.09], [0.03, 0.44], [0.055, 0.5], [0.055, 0.6], [0.03, 0.66], [0.028, 1.02], [0.05, 1.07], [0.05, 1.15], [0.025, 1.18], [0.06, 1.25], [0.05, 1.32], [0, 1.35]], 10), RAIL, { size: 0.2 }), lists = [[], []];
    for (let i = 0; i < 60; i++) { const a = (i + 0.5) / 60 * Math.PI * 2; lists[i % 6 === 2 ? 1 : 0].push({ x: 3.12 * Math.sin(a), y: YG, z: 3.12 * Math.cos(a), ry: a }); }
    scatter(k, bal, lists[0]); scatter(k, std, lists[1]);
    for (const [y, t] of [[YG + 0.55, 0.026], [YG + 1.1, 0.034]]) add('crown', place(weather(new THREE.TorusGeometry(3.12, t, 7, 96), RAIL), 0, y, 0, { rx: Math.PI / 2 }));
  }
  harc(-0.9, 0.9, YG + 0.57, 3.16, 'metal'); harc(-0.9, 0.9, YG + 1.12, 3.16, 'metal', { cp: 5 });
  harc(-0.85, 0.85, YG, 2.75, 'stone');
  // ---------- the lantern: riveted wall, helical glazing, the lens ----------
  const REDC = '#B0432F', DARKIRON = '#3A464D';
  lathe('crown', [[2.1, YG], [2.1, YG + 0.1], [2.03, YG + 0.14], [2.0, YG + 0.2], [2.0, YL0 - 0.18], [2.03, YL0 - 0.14], [2.03, YL0 - 0.1], [2.09, YL0 - 0.06], [2.09, YL0 + 0.01], [2.05, YL0 + 0.04], [RL - 0.02, YL0 + 0.04]], REDC, 80, { size: 0.5, blotch: 0.1 });
  {
    const panel = weather(join([place(block(0.09, 0.62, 0.05, { bevel: 0.012 }), 0, 0, 0), ...[-0.2, 0, 0.2].map(y => place(rock(3, { detail: 1, flat: 0 }), 0, y, 0.03, { s: 0.045 }))]), '#97382A'), vent = weather(join([place(turned([[0.13, 0], [0.13, 0.03], [0.1, 0.05], [0.09, 0.03]], 14), 0, 0, 0, { rx: Math.PI / 2 }), ...[-0.045, 0, 0.045].map(y => place(block(0.19, 0.03, 0.05, { bevel: 0.01 }), 0, y, 0.02, { rx: 0.5 }))]), '#C79A48');
    const at = (n, o, y) => Array.from({ length: n }, (_, i) => { const a = (i + o) / n * Math.PI * 2; return { x: 2.0 * Math.sin(a), y, z: 2.0 * Math.cos(a), ry: a }; }).filter(q => q.z > -0.8);
    scatter(k, panel, at(16, 0, YG + 0.47)); scatter(k, vent, at(8, 0.25, YG + 0.5));
  }
  for (const y of [YL0 + 0.04, YL1]) add('crown', place(weather(new THREE.TorusGeometry(RL, 0.055, 8, 80), DARKIRON), 0, y, 0, { rx: Math.PI / 2 }));
  {
    const g = new THREE.Mesh(new THREE.CylinderGeometry(RL - 0.03, RL - 0.03, YL1 - YL0, 48, 1, true), toon('#6FA3B0', { transparent: true, opacity: 0.13, emissive: '#FFB866', emissiveIntensity: 0.12, depthWrite: false }));
    g.position.y = (YL0 + YL1) / 2; g.castShadow = false; root.add(prop(fx(g)));
  }
  const NH = 10, turn = (YL1 - YL0) / RL;
  {
    const knob = weather(turned([[0.055, 0], [0.055, 0.02], [0.03, 0.045], [0, 0.05]], 8).rotateX(Math.PI / 2), '#C79A48'), knobs = [];
    for (const dir of [-1, 1]) for (let i = 0; i < NH; i++) {
      const p0 = i * 2 * Math.PI / NH, at = (s, r = RL) => { const y = YL0 + (YL1 - YL0) * s / 8, p = p0 + dir * turn * s / 8; return [r * Math.sin(p), y, r * Math.cos(p)]; }, pts = Array.from({ length: 9 }, (_, s) => at(s));
      add('crown', rod(pts, 0.036, DARKIRON, { rings: 16 }));
      if (dir > 0) for (let q = -1; q < 5; q++) { const a = (q * 2 * Math.PI / NH) / 2; const y = YL0 + a * RL; if (y > YL0 + 0.1 && y < YL1 - 0.1) { const p = p0 + a; if (Math.cos(p) > -0.2) knobs.push({ x: (RL + 0.025) * Math.sin(p), y, z: (RL + 0.025) * Math.cos(p), ry: p }); } }
      const front = pts.map(([x, y, z]) => [x, y, z + 0.04]).filter(p => p[2] > RL * 0.55);
      for (let s = 0; s + 1 < front.length; s++) if (Math.abs(front[s][1] - front[s + 1][1]) < 0.4) k.hold(front[s][0], front[s][1], front[s + 1][0], front[s + 1][1], (front[s][2] + front[s + 1][2]) / 2, 'metal');
    }
    scatter(k, knob, knobs, { shadow: false });
  }
  const CUP = [[2.18, YL1 + 0.16], [2.0, YL1 + 0.22], [1.6, 43.5], [1.0, 43.95], [0.45, 44.3], [0.24, 44.45]];
  const dome = new THREE.CatmullRomCurve3(CUP.slice(1).map(([r, y]) => V(r, y, 0)), false, 'centripetal').getPoints(14).map(p => [p.x, p.y]);
  lathe('crown', [[RL - 0.2, YL1], [2.06, YL1], [2.1, YL1 + 0.03], [2.2, YL1 + 0.07], [2.23, YL1 + 0.12], [2.22, YL1 + 0.17], [2.14, YL1 + 0.18], [2.08, YL1 + 0.14], ...dome, [0, 44.47]], REDC, 72, { size: 0.6, blotch: 0.12, growth: '#6FA590', amount: 0.14 });
  for (let i = 0; i < 12; i++) {
    const phi = i * Math.PI / 6, pts = CUP.map(([r, y]) => [(r + 0.04) * Math.sin(phi), y + 0.03, (r + 0.04) * Math.cos(phi)]);
    if (Math.cos(phi) > -0.6) add('crown', rod(dome.filter((_, j) => j % 2 === 0).map(([r, y]) => [(r + 0.015) * Math.sin(phi), y + 0.012, (r + 0.015) * Math.cos(phi)]), 0.036, '#8C3426', { rings: 16 }), place(weather(rock(3, { detail: 2, flat: 0 }), '#C79A48'), 2.2 * Math.sin(phi), YL1 + 0.2, 2.2 * Math.cos(phi), { s: 0.11 }));
    if (Math.cos(phi) > 0.4) HL(pts.map(([x, y, z]) => [x, y, z + 0.03]), 'metal');
  }
  harc(-0.75, 0.75, YL1 + 0.16, 2.2, 'metal');
  // vent ball, crown ring, cardinal points, the rod
  lathe('crown', [[0.26, 44.42], [0.3, 44.46], [0.22, 44.5], [0.2, 44.52], [0.3, 44.6], [0.335, 44.72], [0.335, 44.8], [0.3, 44.92], [0.2, 45.0], [0.1, 45.03], [0.09, 45.1], [0.12, 45.13], [0.09, 45.2], [0.05, 45.26], [0.045, 45.8], [0.075, 45.83], [0.075, 45.88], [0.035, 45.92], [0.03, 46.4], [0.05, 46.44], [0.03, 46.48], [0.012, 46.95], [0, 46.98]], '#C79A48', 20, { size: 0.3 });
  for (let i = 0; i < 9; i++) { const a = i * Math.PI * 2 / 9; add('crown', place(paint(turned([[0.045, 0], [0.045, 0.012], [0.028, 0.02], [0, 0.01]], 9), (x, y) => (Math.hypot(x) < 0.03 && y > 0.005 ? '#2A2420' : '#A67C34')), 0.33 * Math.sin(a), 44.76, 0.33 * Math.cos(a), { rx: Math.PI / 2, ry: 0 }).translate(-0.33 * Math.sin(a), -44.76, -0.33 * Math.cos(a)).rotateY(a).translate(0.33 * Math.sin(a), 44.76, 0.33 * Math.cos(a))); }
  add('crown', place(weather(new THREE.TorusGeometry(0.19, 0.032, 8, 22), DARKIRON), 0, 45.18, 0, { rx: Math.PI / 2 }));
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; add('crown', rod([[0.06 * Math.sin(a), 45.55, 0.06 * Math.cos(a)], [0.2 * Math.sin(a), 45.5, 0.2 * Math.cos(a)], [0.36 * Math.sin(a), 45.55, 0.36 * Math.cos(a)]], 0.014, DARKIRON), place(weather(rock(3, { detail: 2, flat: 0 }), '#C79A48'), 0.39 * Math.sin(a), 45.56, 0.39 * Math.cos(a), { s: 0.075 })); }
  const finish = k.hold(-0.2, 45.2, 0.2, 45.2, 0.36, 'metal', { kind: 'finish' });
  // a little ship for a weather vane
  const vane = new THREE.Group(); vane.position.set(0, 46.05, 0); root.add(prop(vane));
  k.mesh(join([weather(plate([[-0.42, 0.06], [-0.3, -0.05], [0.28, -0.05], [0.4, 0.07], [0.2, 0.045], [-0.28, 0.045]], 0.03, { bevel: 0.006 }), DARKIRON), weather(plate([[-0.24, 0.09], [-0.02, 0.09], [-0.03, 0.42], [-0.12, 0.38], [-0.2, 0.26]], 0.02, { bevel: 0.005 }), '#C79A48'), weather(plate([[0.03, 0.09], [0.25, 0.09], [0.18, 0.24], [0.08, 0.34], [0.02, 0.36]], 0.02, { bevel: 0.005 }), '#C79A48'),
    ...[[-0.12, 0.46], [0.1, 0.4]].map(([x, h]) => line([x, 0.03, 0], [x, h, 0], 0.01, DARKIRON)), rod([[0.36, 0.05, 0], [0.45, 0.1, 0], [0.54, 0.13, 0]], [0.012, 0.005], DARKIRON), weather(plate([[-0.12, 0.45], [-0.26, 0.43], [-0.21, 0.47], [-0.26, 0.51], [-0.12, 0.5]], 0.012, { bevel: 0.003 }), REDC)]), mPaint, vane);
  // the optic: stacked prism rings round a drum, a bullseye each way; it turns, and the beams turn with it
  const optic = new THREE.Group(); optic.position.set(0, LAMP_Y, 0); root.add(prop(optic));
  {
    const RINGS = []; for (let i = 0; i < 6; i++) { const y = 0.36 + i * 0.105, r = 0.66 * Math.sqrt(1 - (y / 1.12) ** 2); RINGS.push([r, y], [r, -y]); }
    const prismG = join(RINGS.map(([r, y]) => paint(turned(y > 0 ? [[r - 0.05, y - 0.045], [r + 0.03, y - 0.045], [r - 0.045, y + 0.045]] : [[r - 0.045, y - 0.045], [r + 0.03, y + 0.045], [r - 0.05, y + 0.045]], 28), (px, py) => new THREE.Color('#FFE9BC').lerp(new THREE.Color('#D98A3C'), Math.abs(y) * 0.9 + (py > y ? 0 : 0.22)))).concat([-0.2, 0, 0.2].map(y => paint(turned([[0.64, y - 0.09], [0.7, y], [0.64, y + 0.09]], 28), (px, py) => (py > y ? '#FFF3D2' : '#F4BE72')))));
    optic.add(fx(new THREE.Mesh(prismG, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.8, fog: false }))));
    const eyeG = join([0.32, 0.25, 0.18].map((r, i) => paint(new THREE.TorusGeometry(r, 0.03, 5, 24), () => ['#F0B45E', '#FFD48A', '#FFE9BC'][i])).concat(paint(new THREE.SphereGeometry(0.13, 14, 10).scale(1, 1, 0.5), () => '#FFFBEA')));
    const brass = [];
    for (const s of [-1, 1]) { const m = fx(new THREE.Mesh(eyeG, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }))); m.position.x = s * 0.73; m.rotation.y = s * Math.PI / 2; optic.add(m); brass.push(place(weather(new THREE.TorusGeometry(0.375, 0.026, 6, 26), '#D9A548'), s * 0.72, 0, 0, { ry: Math.PI / 2 })); }
    for (let i = 0; i < 6; i++) { const a = (i + 0.5) * Math.PI / 3; brass.push(rod([-0.92, -0.65, -0.33, 0, 0.33, 0.65, 0.92].map(y => { const r = 0.72 * Math.sqrt(1 - (y / 1.16) ** 2); return [r * Math.cos(a), y, r * Math.sin(a)]; }), 0.02, '#D9A548', { rings: 12, seg: 5 })); }
    brass.push(weather(turned([[0.5, -0.95], [0.52, -0.91], [0.46, -0.88], [0.4, -0.95]], 24), '#D9A548'), weather(turned([[0.43, 0.9], [0.44, 0.94], [0.2, 1.0], [0.1, 1.06], [0, 1.07]], 24), '#D9A548'));
    k.mesh(join(brass), mPaint, optic);
    optic.add(fx(new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), new THREE.MeshBasicMaterial({ color: '#FFF4DC', fog: false }))));
    lathe('crown', [[0.42, YG], [0.42, YG + 0.1], [0.3, YG + 0.18], [0.22, YG + 0.4], [0.2, YG + 0.8], [0.26, YG + 0.95], [0.46, YG + 1.05], [0.48, LAMP_Y - 0.97], [0, LAMP_Y - 0.97]], '#5E7F86', 24);
  }
  const lampGlow = sprite('#FFD7A0', 6.5, V(0, LAMP_Y, 0), 0.5), glare = sprite('#FFE6BE', 40, V(0, LAMP_Y, 0), 0);
  const beams = new THREE.Group(); beams.position.set(0, LAMP_Y, 0); root.add(beams);
  {
    const g = new THREE.ConeGeometry(13, 170, 40, 1, true); g.translate(0, -85, 0); g.rotateZ(Math.PI / 2);
    const mat = new THREE.ShaderMaterial({ vertexShader: beamVert, fragmentShader: beamFrag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false, uniforms: { uCol: { value: new THREE.Color('#FFE2AE') }, uI: { value: 0.55 } } });
    for (const s of [0, Math.PI]) { const m = new THREE.Mesh(g, mat); m.rotation.y = s; m.frustumCulled = false; beams.add(m); }
    fx(beams);
  }
  const lampLight = light(C.lamp, 95, 30, V(0, LAMP_Y, 0));
  // tower and lantern solids
  SOLR(TOPY, TY0, () => 3.36);
  SOLR(TY0, 37.6, y => TR(y) + 0.14);
  SOLR(37.6, TY1, y => TR(TY1) + (y - 37.6) / 1.7 * 0.74);
  SOLR(TY1, YG + 1.15, () => 3.3);
  SOLR(YG + 1.15, YL1, () => RL + 0.05);
  SOLR(YL1, 44.5, y => 2.2 - (y - YL1) * 1.2);
  SOLR(44.5, 45.2, () => 0.34);
  for (const [, yc] of WINDOWS) SOLR(yc - 0.65, yc + 0.7, y => TR(y) + 0.22);

  // =========================================================
  // THE NIGHT AROUND: headlands, stacks, a wreck, a steamer, the bell buoy, the boat, birds, mist, rain, spray
  // =========================================================
  // far land in flat tones, paler and mistier with distance, a moonlit rim along the top
  const ridge = (x0, x1, z, tone, h) => {
    const N = 90, c = new THREE.Color(), t = new THREE.Color(tone), rim = t.clone().lerp(new THREE.Color('#A9C4DC'), 0.13), F2 = [0, 0.5, 0.975, 1];
    const m = new THREE.Mesh(gridGeo(N, 3, (i, j, o) => { const x = x0 + (x1 - x0) * i / N, u = i / N, y = h(u, x) * sm(0, 0.06, u) * sm(1, 0.94, u), f = F2[j]; c.copy(j === 3 ? rim : t).lerp(fogCol, j === 0 ? 0.75 : j === 1 ? 0.25 : 0); o[0] = x; o[1] = SEA - 1 + y * f; o[2] = z; o[3] = c.r; o[4] = c.g; o[5] = c.b; }), new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }));
    root.add(prop(fx(m))); return m;
  };
  const crag = (x, s, q) => 0.5 + 0.5 * vn(x / s, q) + 0.22 * vn(x / s * 3.1, q + 5) + 0.1 * vn(x / s * 8, q + 9);
  ridge(-420, 380, -420, '#3B5566', (u, x) => 34 + 40 * crag(x, 90, 2));
  ridge(-330, -96, -300, '#263C4B', (u, x) => sm(1, 0.86, u) * (26 + 38 * crag(x, 55, 7)));
  ridge(70, 330, -270, '#22394A', (u, x) => sm(0, 0.1, u) * (18 + 34 * crag(x, 48, 11)));
  ridge(62, 210, -175, '#182A36', (u, x) => sm(0, 0.05, u) * (12 + 22 * crag(x, 30, 17)) + 3 * sm(0.03, 0, Math.abs(u - 0.2)));
  { // a village asleep under the far headland
    const m = new THREE.InstancedMesh(new THREE.SphereGeometry(0.55, 6, 5), new THREE.MeshBasicMaterial({ color: '#FFC777', fog: false }), 11), M = new THREE.Matrix4();
    for (let i = 0; i < 11; i++) m.setMatrixAt(i, M.makeTranslation(92 + i * 5.5 + rand() * 4, SEA + 3 + rand() * rand() * 9, -172)); root.add(prop(fx(m)));
  }
  // sea stacks, one of them holed through
  {
    const far = (g, z) => paint(g, (x, y, zz, nx, ny) => new THREE.Color(ny > 0.45 ? '#5F7A6A' : '#5B7080').lerp(wetC, sm(5, 0, y) * 0.7));
    const stack = (seed, x, z, w, h, d) => far(place(rock(seed, { detail: 3, lump: 0.6, flat: 11, angle: 0.5 }), x, SEA + h * 0.36, z, { sx: w, sy: h * 1.3, sz: d, ry: seed }));
    add('stacks', stack(31, -41, -58, 13, 17, 11), stack(32, -52, -76, 9, 26, 9), stack(33, -34, -84, 7, 9, 7), stack(34, 44, -74, 12, 21, 10), stack(35, 53, -70, 7, 9, 8),
      far(plate([[-14, -2], [-13, 6], [-11.5, 13], [-7, 16.5], [0, 15.5], [6, 16.8], [10.5, 14], [12.5, 7], [14, -2], [6.5, -2], [6.6, 4], [4.5, 8.4], [1.4, 9.6], [-2, 8], [-3.4, 3.5], [-3.6, -2]], 7, { bevel: 1.2 }).rotateY(0.35).translate(-66, SEA, -108)));
  }
  // the wreck: a schooner's ribs, half her planking, one mast still up
  {
    const W = '#5E5148', q = [], at = u => 2.6 * Math.sin(Math.PI * Math.min(1, 0.12 + u * 0.92)) ** 0.6;
    q.push(rod([[0, 0.8, -12], [0, -1.6, -8], [0, -2.2, 0], [0, -1.8, 8], [0, 1.6, 12.5]], 0.28, W));
    for (let i = 0; i < 12; i++) { const u = i / 11, z = -10.5 + u * 21, w = at(u), h = i % 4 === 1 ? 0.7 : 1.5 + 0.9 * rand(); for (const s of [-1, 1]) q.push(rod([[0, -2, z], [s * w * 0.75, -1.4, z], [s * w, 0, z], [s * w * 0.96, h, z]], [0.2, 0.1], W)); }
    for (let j = 0; j < 5; j++) for (const s of [-1, 1]) { const a = j > 2 && s > 0 ? 0.45 : 0.05, pts = []; for (let i = 0; i < 6; i++) { const u = a + (0.95 - a) * i / 5; pts.push([s * at(u) * (0.7 + 0.075 * j) * 1.04, -1.5 + j * 0.42, -10.5 + u * 21]); } q.push(rod(pts, 0.17, j % 2 ? '#6B5C50' : W, { seg: 5 })); }
    q.push(rod([[0, -1.5, 3], [0.2, 4, 3], [0.6, 11, 3.2]], [0.26, 0.12], W), rod([[-3, 7.2, 3], [0.4, 8, 3.1], [3.4, 9.6, 3]], 0.1, W), rod([[0, -1.5, -5], [0.1, 1, -5], [0.4, 2.8, -4.8]], [0.26, 0.16], W), rod([[0.6, 10.8, 3.2], [1.6, 4, 7.5], [0, 1.6, 12.2]], 0.05, W, { seg: 4 }), rod([[-3, 7.2, 3], [-2.8, 4, 2], [-2.4, 1, 1]], 0.05, W, { seg: 4 }));
    const m = prop(k.mesh(join(q), mBoth)); m.position.set(37, SEA + 0.4, -52); m.rotation.set(0.1, -0.7, 0.34); m.castShadow = false;
  }
  // a steamer far out, butting into the swell
  const steamer = prop(new THREE.Group()), shipSmoke = [];
  {
    const q = [weather(plate([[-13, 0], [-12, -3], [12, -3], [14.5, 2.6], [9, 1.2], [-8, 1], [-13.4, 1.6]], 5, { bevel: 0.8 }), '#3C4C5A'), place(weather(block(9, 2.4, 3.6, { bevel: 0.25 }), '#B9B6AC'), -2, 2.1, 0), place(weather(block(4.2, 1.9, 3, { bevel: 0.25 }), '#CFCABC'), 0.6, 4.1, 0), place(weather(turned([[0.95, 0], [0.9, 4.6], [1.05, 4.7], [1.05, 5.2], [0.7, 5.2]], 14), '#A8402F'), -3.4, 3.2, 0, { rz: 0.08 }), line([9, 1, 0], [8.6, 9.5, 0], 0.12, '#4B5660'), line([-9.5, 1, 0], [-9.9, 8, 0], 0.12, '#4B5660'), line([8.6, 9.3, 0], [14, 2.4, 0], 0.04, '#4B5660', { seg: 3 }), line([-9.9, 7.8, 0], [8.6, 9.3, 0], 0.03, '#4B5660', { seg: 3 })];
    const m = k.mesh(join(q), toon('#fff', { vertexColors: true, fog: false }), steamer); m.castShadow = false;
    const lit = new THREE.MeshBasicMaterial({ color: '#FFCF86', fog: false }), dots = join([...Array.from({ length: 7 }, (_, i) => new THREE.CircleGeometry(0.28, 8).translate(-5.6 + i * 1.2, 2.2, 2.0)), ...[0, 1, 2].map(i => new THREE.PlaneGeometry(0.8, 0.6).translate(-0.4 + i * 1.1, 4.3, 1.7))]); steamer.add(fx(new THREE.Mesh(dots, lit)));
    for (const [x, y, c, s] of [[8.6, 9.8, '#FFF0CC', 5], [-9.9, 8.2, '#FFF0CC', 3.5], [2.4, 3.2, '#FF5A4A', 3]]) { const sp = sprite(c, s, V(0, 0, 0), 0.9); root.remove(sp); sp.position.set(x, y, 1); steamer.add(sp); }
    for (let i = 0; i < 7; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: '#6F8292', transparent: true, opacity: 0, depthWrite: false, fog: false })); steamer.add(fx(s)); shipSmoke.push(s); }
    root.add(steamer);
  }
  const farLight = sprite('#FFE0B0', 12, V(118, 28, -178), 0);
  // the bell buoy
  const buoy = prop(new THREE.Group()), buoyLamp = sprite('#FF4A3A', 6, V(0, 0, 0), 0), clapper = new THREE.Group();
  {
    const red = '#C8452F', q = [weather(turned([[0, -1], [0.9, -0.8], [1.25, -0.2], [1.25, 0.15], [1.1, 0.3], [0.4, 0.36], [0, 0.36]], 20), red), weather(turned([[1.27, -0.12], [1.31, 0], [1.27, 0.1]], 20), '#E9E3D2')];
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.6, c = Math.cos(a), s = Math.sin(a), c2 = Math.cos(a + Math.PI / 2), s2 = Math.sin(a + Math.PI / 2); q.push(line([c * 0.85, 0.3, s * 0.85], [c * 0.3, 2.6, s * 0.3], 0.05, red), line([c * 0.66, 1.1, s * 0.66], [c2 * 0.5, 1.75, s2 * 0.5], 0.03, red)); }
    q.push(place(weather(turned([[0.34, 0], [0.36, 0.04], [0.32, 0.12], [0.1, 0.2], [0, 0.2]], 14), IRON), 0, 2.6, 0), place(weather(turned([[0.3, 0], [0.31, 0.04], [0.23, 0.12], [0.18, 0.34], [0.08, 0.44], [0, 0.45]], 16), '#C79A48'), 0, 1.45, 0), line([0, 1.88, 0], [0, 2.62, 0], 0.03, IRON), place(weather(turned([[0.12, 0], [0.13, 0.25], [0.05, 0.32], [0, 0.32]], 12), '#8E2F24'), 0, 2.8, 0));
    k.mesh(join(q), toon('#fff', { vertexColors: true }), buoy); clapper.position.y = 1.85; buoy.add(clapper); k.mesh(join([line([0, 0, 0], [0, -0.45, 0], 0.02, IRON), place(weather(rock(3, { detail: 2, flat: 0 }), IRON), 0, -0.5, 0, { s: 0.16 })]), mPaint, clapper);
    root.remove(buoyLamp); buoyLamp.position.y = 3.0; buoy.add(buoyLamp);
    buoy.position.set(-33, SEA, -44); buoy.scale.setScalar(1.7); root.add(buoy);
  }
  // the keeper's boat: clinker planks, thwarts, oars, a lantern box; moored to the ring on the shelf
  const boat = prop(new THREE.Group());
  {
    const L = 3.7, sec = u => [0.78 * Math.sin(Math.PI * Math.min(1, 0.1 + 0.93 * u) ** 0.9) ** 0.62, 0.2 * (2 * u - 1) ** 2 + (u > 0.8 ? 0.35 * (u - 0.8) : 0)], c = new THREE.Color(), NS = 5;
    const hull = gridGeo(24, NS * 4 + 1, (i, j, o) => {
      const u = 1 - i / 24, side = j <= NS * 2 ? -1 : 1, jj = side < 0 ? NS * 2 - j : j - NS * 2 - 1, st = Math.min(NS - 1, Math.floor(jj / 2)), v = (st + (jj % 2 ? 1 : 0)) / NS, [w, sheer] = sec(u);
      const a = v * 1.42; o[0] = side * (w * Math.sin(a) ** 0.8 + (jj % 2 ? 0 : 0.022)); o[1] = -0.42 * Math.cos(a) * Math.min(1, w * 1.6) + 0.1 + sheer * v; o[2] = (u - 0.5) * L;
      c.set(st === NS - 1 ? '#D9533A' : st % 2 ? '#DDD8C8' : '#CFC9B8'); o[3] = c.r; o[4] = c.g; o[5] = c.b;
    });
    const wood = '#9A7450', q = []; for (const s of [-1, 1]) q.push(rod(Array.from({ length: 9 }, (_, i) => { const u = 0.02 + 0.96 * i / 8, [w, sh] = sec(u); return [s * w * 1.0, 0.06 + sh + 0.02, (u - 0.5) * L]; }), 0.028, wood));
    for (const u of [0.3, 0.52, 0.76]) { const [w] = sec(u); q.push(place(weather(block(w * 1.9, 0.045, 0.24, { bevel: 0.012, wear: 0.006, cell: 0.4 }), wood, { size: 0.4 }), 0, -0.04, (u - 0.5) * L)); }
    for (const s of [-1, 1]) q.push(rod([[s * 0.3, 0.06, -1.5], [s * 0.34, 0.05, 0], [s * 0.36, 0.08, 0.9]], 0.022, '#C9A878'), place(weather(plate([[-0.03, 0], [-0.07, 0.3], [-0.05, 0.62], [0.05, 0.62], [0.07, 0.3], [0.03, 0]], 0.025, { bevel: 0.006 }), '#C9A878'), s * 0.36, 0.08, 0.88, { rx: Math.PI / 2 }));
    q.push(rod([[0, -0.3, L / 2 - 0.15], [0, 0.1, L / 2 + 0.02], [0, 0.42, L / 2 + 0.05]], 0.04, wood), place(rod(Array.from({ length: 24 }, (_, i) => [Math.cos(i * 0.7) * (0.17 - i * 0.002), i * 0.004, Math.sin(i * 0.7) * (0.17 - i * 0.002)]), 0.02, '#D2BA86', { rings: 50, seg: 5 }), 0, -0.2, 1.1));
    k.mesh(join([hull, ...q]), mBoth, boat);
    boat.position.set(7.4, SEA, 9.6); boat.rotation.y = 0.5; root.add(boat);
    add('surf', place(weather(new THREE.TorusGeometry(0.09, 0.02, 7, 16), IRON), 4.6, 0.05, 6.62, { rx: 1.2 }), place(weather(turned([[0.07, 0], [0.07, 0.02], [0.03, 0.05], [0, 0.05]], 10), IRON), 4.6, 0.0, 6.55));
  }
  const rope = prop(k.mesh(tubeGeo([V(0, -0.5, 0), V(0, 0, 0.05), V(0, 0.5, 0)], [1, 1], { seg: 6, rings: 8 }), toon('#C9AE78')));
  // a cormorant hanging its wings out to dry on the block by the cave
  const shag = { g: prop(new THREE.Group()), neck: new THREE.Group(), wings: [], alarm: 0 };
  {
    const blk = '#34424C', sheen = '#3F6466', g = shag.g; g.position.set(-7.35, 0.18, 5.35); g.rotation.y = 0.35; g.scale.setScalar(1.25); root.add(g);
    k.mesh(join([place(weather(rough(turned([[0, -0.2], [0.05, -0.17], [0.095, -0.02], [0.1, 0.1], [0.07, 0.22], [0.045, 0.28], [0, 0.29]], 14), { amount: 0.006, size: 0.1 }), blk, { size: 0.12, blotch: 0.15 }), 0, 0.3, 0, { rx: -0.25 }), place(weather(plate([[-0.03, 0], [0.03, 0], [0.055, -0.2], [0, -0.22], [-0.055, -0.2]], 0.02, { bevel: 0.005 }), blk), 0, 0.14, -0.06, { rx: 0.5 }), ...[-1, 1].map(s => rod([[s * 0.04, 0.14, 0], [s * 0.045, 0.04, 0.02], [s * 0.06, 0.01, 0.1]], [0.014, 0.012], '#2E2C30'))]), mPaint, g);
    shag.neck.position.set(0, 0.55, -0.05); g.add(shag.neck);
    k.mesh(join([rod([[0, -0.04, 0], [0, 0.08, 0.05], [0, 0.18, 0.01], [0, 0.26, 0.03]], [0.045, 0.026], sheen, { seg: 9 }), place(weather(turned([[0, -0.05], [0.03, -0.03], [0.036, 0.01], [0.022, 0.05], [0, 0.06]], 10), sheen), 0, 0.28, 0.05, { rx: Math.PI / 2 }), rod([[0, 0.28, 0.09], [0, 0.28, 0.16], [0, 0.275, 0.2], [0, 0.255, 0.21]], [0.014, 0.006], '#D9A65A'), place(weather(rock(3, { detail: 1, flat: 0 }), '#F0C45A'), 0, 0.255, 0.07, { sx: 0.045, sy: 0.03, sz: 0.05 })]), mPaint, shag.neck);
    const wing = weather(plate([[0, 0.07], [0.16, 0.13], [0.3, 0.09], [0.47, -0.02], [0.45, -0.07], [0.41, -0.05], [0.39, -0.14], [0.35, -0.11], [0.32, -0.2], [0.28, -0.15], [0.24, -0.23], [0.2, -0.16], [0.15, -0.22], [0.11, -0.14], [0.05, -0.17], [0, -0.1]], 0.018, { bevel: 0.004 }), sheen, { size: 0.15, blotch: 0.18 });
    for (const s of [-1, 1]) { const w = new THREE.Group(); w.position.set(s * 0.06, 0.46, -0.03); g.add(w); const m = k.mesh(wing, mPaint, w); if (s < 0) m.rotation.y = Math.PI; shag.wings.push(w); }
  }
  // a crab that never quite faces you
  const crab = { g: prop(new THREE.Group()), legs: [], x: 1.6, tx: 1.6 };
  {
    const red = '#D8573A', g = crab.g; g.scale.setScalar(1.35); root.add(g);
    k.mesh(join([place(weather(rock(6, { detail: 3, flat: 1, angle: 1.2 }), red, { size: 0.2, top: 1.2 }), 0, 0.07, 0, { sx: 0.2, sy: 0.09, sz: 0.14 }), ...[-1, 1].flatMap(s => [rod([[s * 0.07, 0.07, 0.05], [s * 0.13, 0.08, 0.1], [s * 0.1, 0.09, 0.15]], [0.016, 0.02], red), place(weather(plate([[-0.03, -0.02], [0.03, -0.02], [0.04, 0.03], [0.015, 0.075], [0.008, 0.03], [-0.02, 0.07], [-0.04, 0.02]], 0.03, { bevel: 0.01 }), '#E8785A'), s * 0.095, 0.1, 0.17, { rx: 0.9 }), line([s * 0.03, 0.09, 0.05], [s * 0.035, 0.14, 0.065], 0.007, red), place(paint(new THREE.SphereGeometry(0.013, 7, 6), () => '#1E1A20'), s * 0.035, 0.145, 0.066)])]), mPaint, g);
    const leg = [-1, 1].map(s => join([0, 1, 2].map(i => rod([[s * 0.08, 0.07, 0.02 - i * 0.035], [s * 0.15, 0.1, 0.03 - i * 0.05], [s * 0.2, 0, 0.03 - i * 0.06]], [0.012, 0.006], red))));
    for (let i = 0; i < 2; i++) { const m = k.mesh(leg[i], mPaint, g); crab.legs.push(m); }
  }
  // gulls riding the wind round the tower
  const gulls = [];
  {
    const body = weather(turned([[0, -0.3], [0.05, -0.24], [0.085, -0.05], [0.08, 0.1], [0.055, 0.2], [0.05, 0.26], [0, 0.31]], 12), '#F1F1EC').rotateX(Math.PI / 2), beak = place(weather(turned([[0.02, 0], [0.012, 0.07], [0, 0.09]], 7), '#F0B040'), 0, 0, 0.29, { rx: Math.PI / 2 }), bodyG = join([body, beak, place(weather(plate([[-0.03, 0], [0.03, 0], [0.09, -0.16], [-0.09, -0.16]], 0.015, { bevel: 0 }), '#F1F1EC'), 0, 0, -0.22, { rx: Math.PI / 2 })]);
    const wingG = paint(plate([[0, 0.09], [0.28, 0.15], [0.55, 0.09], [0.86, -0.08], [0.62, -0.06], [0.4, -0.08], [0.18, -0.11], [0, -0.09]], 0.014, { bevel: 0.003 }).rotateX(Math.PI / 2), x => (x > 0.66 ? '#3A424C' : '#AEBBC6'));
    for (let i = 0; i < 4; i++) { const g = prop(new THREE.Group()); k.mesh(bodyG, mPaint, g).castShadow = false; const W = [-1, 1].map(s => { const w = new THREE.Group(); w.position.x = s * 0.05; g.add(w); const m = k.mesh(wingG, mBoth, w); m.castShadow = false; if (s < 0) m.scale.x = -1; return w; }); g.scale.setScalar(1.3); root.add(g); gulls.push({ g, W, y: [21, 28, 33.5, 42][i], r: [6.5, 7.5, 6, 7][i], a: i * 1.9, v: [0.35, -0.3, 0.4, -0.33][i] }); }
  }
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
      sAge[j] = 0; sMax[j] = 1.1 + Math.random() * 1.4; sz[j] = (0.25 + 0.7 * Math.random() ** 2) * size;
    }
  };
  const emitters = BOULDERS.slice(0, 10).map(([x, z, r, h]) => ({ x, z, r, h, next: Math.random() * 4 }));
  // the wash that pours over the shelf after a big one
  const flood = new THREE.Mesh(new THREE.PlaneGeometry(12, 4.6), new THREE.MeshBasicMaterial({ map: floodTex(), color: '#C8D6DE', transparent: true, opacity: 0, depthWrite: false, fog: true }));
  flood.material.map.wrapS = flood.material.map.wrapT = THREE.RepeatWrapping; flood.material.map.repeat.set(3, 1.2);
  flood.rotation.x = -Math.PI / 2; flood.position.set(-0.8, 0.04, 5.6); root.add(fx(flood));

  for (const list of Object.values(stat)) k.mesh(join(list), mPaint);

  // gulls asleep on the wall and the railing
  const perch = [];
  for (const x of [-7.2, -3.1, 2.6, 6.8]) perch.push([x, TOPY + 0.79, edgeZ(x) - 0.3]);
  for (const a of [-0.5, 0.35]) perch.push([3.16 * Math.sin(a), YG + 1.13, 3.16 * Math.cos(a)]);
  for (const [x, z, r, h] of BOULDERS.slice(0, 5)) perch.push([x, SEA + h * 1.05 + 0.2, z]);
  flock(k, perch, { color: '#E4E8EA', wing: '#8E98A2', neck: '#E4E8EA', size: 1.2 });
  const chip = weather(rock(8), GRAN);
  dropper(k, {
    every: 10,
    spots: () => [-0.9, -0.3, 0.3, 0.9].map(p => [3.3 * Math.sin(p), 37.4, 3.3 * Math.cos(p)]),
    make: () => { const g = new THREE.Group(); for (let i = 0; i < 3; i++) { const m = k.mesh(chip, mPaint, g); m.scale.setScalar(0.12 + Math.random() * 0.12); m.position.set((Math.random() - 0.5) * 0.25, Math.random() * 0.2, 0); } return g; },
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
    lantern.position.set(0.17, 0.05, rig.packZ - 0.03); lantern.scale.setScalar(1.55);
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
    swing.rotation.set(lst.ph - rig.chestPitch, 0, lst.th - rig.ang, 'ZXY');
    climberLight.intensity = 15 + 1.4 * Math.sin(t * 11) * Math.sin(t * 4.3);
    lglow.material.opacity = 0.5 + 0.08 * Math.sin(t * 11) * Math.sin(t * 4.3);
  };
  const _v = V(), _d = V();
  let prevImpact = 0, hornAt = 4, bellAt = 9, prevShut = 0, prevShutV = 0;
  k.anim((dt, t, rig) => {
    const s = surge(t), env = impactEnv(s.p), g = gustAt(t);
    surgeNow.env = env; for (const w of weeds) w.layers.set(s.a > 0.35 ? FX_LAYER : 0); // no ink on weed the swell has covered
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
    lampGlow.material.opacity = 0.42 + 0.08 * Math.sin(t * 7.3) * Math.sin(t * 3.1);
    lampLight.intensity = 92 + 9 * Math.sin(t * 5.7);
    keeper.position.x = 0.75 * Math.sin(t * 0.35) + 0.2 * Math.sin(t * 0.9); keeper.position.y = -0.52 + 0.012 * Math.abs(Math.sin(t * 2.4)); keeper.scale.x = Math.cos(t * 0.35) > 0 ? -1 : 1;
    steam.forEach((m, i) => { const q = (t * 0.45 + i / 4) % 1; m.position.set(-0.15 - q * 0.05, 0.08 + q * 0.32, 0); m.scale.setScalar(0.05 + q * 0.16); m.material.opacity = 0.55 * Math.sin(Math.PI * q); });
    flame.scale.set(1 + 0.15 * Math.sin(t * 9), 1 + 0.2 * Math.sin(t * 7.3) * Math.sin(t * 3), 1);
    // lights by the climber, the gate and the cottage
    if (rig) swingLamp(dt, t, rig);
    lampPivot.rotation.z = 0.12 * Math.sin(t * 1.6) + 0.25 * g * Math.sin(t * 4.2);
    lampPivot.rotation.x = 0.08 * Math.sin(t * 1.1 + 1);
    gateLight.intensity = 5.5 + 1 * Math.sin(t * 9) * Math.sin(t * 3.7);
    cottageLight.intensity = 13 + 2.5 * Math.sin(t * 6.1) * Math.sin(t * 2.3);
    gate.rotation.y = -1.25 + 0.12 * Math.sin(t * 0.7) + 0.2 * g;
    vane.rotation.y = 2.4 + 0.25 * Math.sin(t * 0.5) + 0.4 * g * Math.sin(t * 3);
    rags.forEach((m, i) => { m.rotation.z = 0.25 + 0.2 * Math.sin(t * 3.1 + i) + 0.5 * g * Math.sin(t * 9 + i); });
    // the shutter that will not stay shut
    const sh = 0.2 + 1.4 * (0.5 + 0.5 * Math.sin(t * 1.15 + 0.9 * Math.sin(t * 0.41))) ** (1.5 - g);
    shutter.rotation.y = shutter.userData.base + sh;
    const shv = sh - prevShut;
    if (prevShutV < 0 && shv >= 0 && sh < 0.4 && audioOut()) play('wood', { vol: 0.25 * clamp(1 - Math.abs((rig?.pos.y ?? 23) - 23.3) / 14, 0.1, 1), rate: 0.8 });
    prevShut = sh; prevShutV = shv;
    // far light and buoy
    farLight.material.opacity = Math.pow(Math.max(0, Math.sin(t * 2 * Math.PI / 5)), 30) * 0.8;
    buoyLamp.material.opacity = (t % 4) < 0.5 ? 0.9 : 0.05;
    const bh = waveH(buoy.position.x, buoy.position.z, t);
    buoy.position.y = bh + 0.1; buoy.rotation.z = 0.2 * Math.sin(t * 1.3); buoy.rotation.x = 0.16 * Math.sin(t * 0.9); clapper.rotation.z = -0.9 * Math.sin(t * 1.3 - 0.5);
    const h0 = waveH(boat.position.x, boat.position.z - 0.9, t), h1 = waveH(boat.position.x, boat.position.z + 0.9, t);
    boat.position.y = (h0 + h1) / 2 + 0.3; boat.rotation.x = Math.atan2(h0 - h1, 1.8); boat.rotation.z = 0.08 * Math.sin(t * 1.1);
    _v.set(4.6, 0.06, 6.66); _d.set(boat.position.x - 0.75, boat.position.y + 0.15, boat.position.z - 1.55).sub(_v);
    { const L = _d.length(); rope.position.copy(_v).addScaledVector(_d, 0.5); rope.scale.set(0.02, L, 0.02); rope.quaternion.setFromUnitVectors(UP, _d.divideScalar(L)); }
    steamer.position.set(-62 + 14 * Math.sin(t * 0.012), SEA + 1.6 + 0.9 * Math.sin(t * 0.8), -128); steamer.rotation.z = 0.07 * Math.sin(t * 0.8 + 1.2); steamer.rotation.y = 0.12;
    shipSmoke.forEach((m, i) => { const q = (t * 0.07 + i / 7) % 1; m.position.set(-3.8 - q * 16, 8.6 + q * 4, 0); m.scale.setScalar(2 + q * 7); m.material.opacity = 0.5 * Math.sin(Math.PI * q); });
    // the birds, the crab
    for (const q of gulls) {
      q.a += q.v * dt * (1 + 0.5 * g); const s2 = Math.sign(q.v), flap = Math.max(0, Math.sin(t * 0.7 + q.y)) ** 3;
      q.g.position.set(q.r * Math.sin(q.a) * 1.3, q.y + 0.8 * Math.sin(t * 0.5 + q.r) + 0.8 * g, q.r * Math.cos(q.a) * 0.8 - 8.5); q.g.rotation.set(0, q.a + s2 * Math.PI / 2, -s2 * 0.35, 'YXZ');
      const w = 0.12 + 0.55 * flap * Math.sin(t * 9 + q.y); q.W[0].rotation.z = -w; q.W[1].rotation.z = w;
    }
    {
      const d = rig ? Math.hypot(rig.pos.x - shag.g.position.x, rig.pos.y - 0.6) : 9; shag.alarm += ((d < 3 ? 1 : 0) - shag.alarm) * Math.min(1, dt * 3);
      const w = -0.12 + 0.1 * Math.sin(t * 1.7) + 0.2 * g * Math.sin(t * 6) + shag.alarm * 0.5 * Math.sin(t * 15); shag.wings[0].rotation.z = -w; shag.wings[1].rotation.z = w;
      shag.neck.rotation.y = (1 - shag.alarm) * 0.9 * Math.sin(Math.floor(t / 2.6) * 7.1) + shag.alarm * 1.1; shag.neck.rotation.x = 0.12 * Math.sin(t * 1.1);
      if (rig && rig.pos.y < 3 && Math.abs(rig.pos.x - crab.x) < 1.5) crab.tx = clamp(rig.pos.x + (crab.x > rig.pos.x ? 1.9 : -1.9), -2.2, 4.0); else if (Math.sin(t * 0.37) > 0.995) crab.tx = clamp(crab.x + 0.5 * Math.sin(t * 5), -2.2, 4.0);
      const go = clamp(crab.tx - crab.x, -1, 1), run = Math.min(1, Math.abs(go) * 4); crab.x += go * Math.min(1, dt * 1.8);
      crab.g.position.set(crab.x, 0.02 + 0.012 * run * Math.abs(Math.sin(t * 22)), 7.05); crab.g.rotation.y = 0.15 * Math.sin(t * 0.8); crab.legs[0].rotation.z = 0.25 * run * Math.sin(t * 22); crab.legs[1].rotation.z = 0.25 * run * Math.sin(t * 22 + 2);
    }
    catTail.rotation.z = 0.35 * Math.sin(t * 1.3) + 0.2 * Math.sin(t * 3.1);
    for (const q of sheep) {
      const near = rig && Math.abs(rig.pos.y - 15) < 6, look = near ? clamp(Math.atan2(rig.pos.x - q.g.position.x, rig.z + 1.5 - q.g.position.z) - q.ry, -1.3, 1.3) : 0.5 * Math.sin(t * 0.3 + q.seed);
      q.hd.rotation.y += (look - q.hd.rotation.y) * Math.min(1, dt * 3); q.hd.rotation.x = (near ? -0.05 : 0.35) + 0.05 * Math.sin(t * 5 + q.seed); q.b.scale.y = 1 + 0.012 * Math.sin(t * 1.8 + q.seed);
    }
    for (const q of rings) { q.t += dt * 0.9; if (q.t > 1) { q.t %= 1; q.m.position.x = q.x + (Math.random() - 0.5) * q.a; q.m.position.z = q.z + (Math.random() - 0.5) * q.b; } q.m.scale.setScalar(0.03 + 0.17 * q.t); q.m.material.opacity = 0.7 * (1 - q.t); }
    for (const m of mists) { m.m.position.x += m.v * dt * (1 + 2 * g); if (m.m.position.x > 110) m.m.position.x = -110; }
    flood.material.opacity = 0.75 * env * env; flood.material.map.offset.y -= dt * 0.6;
    // smoke
    for (const p of smoke) {
      p.t = (p.t + dt * 0.12) % 1;
      p.s.position.set(-8.45 + p.t * (2.5 + 4 * g), TOPY + 5.35 + p.t * 4, -1.65 - p.t * 1.5);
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
    [[-(R0 + 0.15) * Math.sin(0.62 / R0), TY0 + 1.2], [(R0 + 0.15) * Math.sin(0.62 / R0), TY0 + 1.2], [0.3, 14.8], [-0.3, 14.8]],
    ...[[0, 0.12, 22.7, 21.3], [0, 0.11, 28.94, 27.54], [0.2, 0.1, 34.55, 33.2]].map(([c, x, h, f]) => [[c - x, h], [c + x, h], [c + 0.2, f], [c - 0.2, f]]),
    [[-0.35, YG + 1.12], [0.35, YG + 1.12], [0.3, YG], [-0.3, YG]]];
  const ledge0 = ledges.filter(h => h.ay < 2.4 && Math.abs(h.ax) < 2.5).sort((p, q) => Math.abs(p.ax) - Math.abs(q.ax));
  k.ledge(-6.2, 4.6, 0, 6.2, 'stone', { cp: 0 });
  return Object.assign(k, {
    name: 'LIGHTHOUSE',
    fog, ink: '#05080C', sunOffset: [-13, 8, 7],
    lights: { ambient: ['#7F9BC0', 1.35], sun: ['#C6D8F2', 2.5] },
    depthRange: [-1, 9],
    camFar: 760,
    checkpoints: [
      { name: 'THE SHELF', y: 0, grips: cpGrips[0] },
      { name: 'CLIFF TOP', y: 14.8, grips: cpGrips[1] },
      { name: 'STORM WINDOWS', y: 21.3, grips: cpGrips[2] },
      { name: 'THE RED BAND', y: 27.54, grips: cpGrips[3] },
      { name: 'TORN RUNGS', y: 33.2, grips: cpGrips[4] },
      { name: 'THE GALLERY', y: YG, grips: cpGrips[5] },
    ],
    title: { grips: ledge0.length ? [[ledge0[0].ax, ledge0[0].ay], [ledge0[0].bx, ledge0[0].by], [0.35, 0], null] : cpGrips[0] },
    sections: [
      { name: 'THE SHELF', y: 0 }, { name: 'SPLASH ZONE', y: 1.8 }, { name: 'THE CUT STAIR', y: 5.2 }, { name: 'THE CHAIN', y: 9.4 },
      { name: 'CLIFF TOP', y: 14.5 }, { name: 'THE DOOR', y: 15.4 }, { name: 'THE ROSE', y: 18 }, { name: 'STORM WINDOWS', y: 21.3 }, { name: "THE PAINTER'S CHAIR", y: 24.2 }, { name: 'THE RED BAND', y: 27.54 },
      { name: 'TORN RUNGS', y: 33.2 }, { name: 'THE GALLERY', y: 37.6 }, { name: 'THE LANTERN', y: YL0 }, { name: 'THE CUPOLA', y: YL1 },
    ],
    finish, top: 46.5, bounds: [-9, 9],
  });
}
