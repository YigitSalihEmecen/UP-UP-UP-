import * as THREE from 'three';
import { makeKit, toon, canvasTex, rng, GEO, flock, drift, dropper, tubeGeo } from '../kit.js';
import { rock, rough, block, plate, turned, crease, foliage, tuft, paint, weather, join, place, scatter, paintMat } from '../shape.js';
import { play, audioOut } from '../audio.js';
import { makeWind } from '../wind.js';

const P = {
  base: '#B5A48E', slab: '#E8D8BA', crack: '#9DA9C0', roof: '#938CA8', upper: '#B3ABB8', chimney: '#8BA0C0', summit: '#CDC9D2',
  rust: ['#C96F3C', '#E0A05A', '#A95538', '#D08A5E', '#8E4A3A', '#E8B878'],
  moss: ['#5E8F3C', '#7DAA48'], snow: '#F6FAFF', snowShade: '#C9DBF5', ice: '#BFE9FF', blueIce: '#8CC9F0', ink: '#3A3C4C',
  lichen: ['#D9B23C', '#B9C46A', '#E8DFC0', '#C98A3A'],
  metal: '#BCC3CC', rusty: '#8A5A3A',
};
const LY = 15.8, RY = 26.2, TOPY = 40.6, ROOF0 = 22.2;
const CX = 0.45;
// two clean stretches with only a few chosen holds: the headwall where the crack pinches shut, and the iced throat of the chimney
const PY = 12, GOAL2 = 31.9, FLOOR2 = 28.1, CLEAN = [[PY + 0.1, LY - 0.1], [FLOOR2 + 0.15, GOAL2 - 0.1]];
const KEYS1 = [[0.04, 13.42, 0.36], [1.13, 13.14, 0.34], [0.79, 14.64, 0.34]], KEYS2 = [[0.11, 29.61, 0.36], [0.72, 28.96, 0.34], [-0.57, 30.32, 0.34]], ROTTEN = [0.31, 30.35];
const clean = y => CLEAN.some(([a, b]) => y > a && y < b);
const GUST_EVERY = 17, GUST_AT = 9, GUST_LEN = 4;
export const gustAt = t => { const p = ((t % GUST_EVERY) + GUST_EVERY) % GUST_EVERY - GUST_AT; return p > 0 && p < GUST_LEN ? Math.sin(Math.PI * p / GUST_LEN) ** 2 : 0; };

const { lerp, clamp } = THREE.MathUtils;
const sm = (a, b, v) => THREE.MathUtils.smoothstep(v, a, b);
const frac = v => v - Math.floor(v);
const hash = (x, y) => { let h = Math.imul(Math.floor(x * 1009) ^ Math.imul(Math.floor(y * 1013), -1640531535), -2048144789); h = Math.imul(h ^ h >>> 13, -1028477387); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
const vnoise = (x, y) => {
  const xi = Math.floor(x), yi = Math.floor(y), u = sm(0, 1, x - xi), v = sm(0, 1, y - yi);
  return lerp(lerp(hash(xi, yi), hash(xi + 1, yi), u), lerp(hash(xi, yi + 1), hash(xi + 1, yi + 1), u), v);
};
// a broken line instead of a wave: straight runs between uneven corners
const jag = (t, s) => { const i = Math.floor(t), a = i + 0.35 * hash(i, s + 9), b = i + 1 + 0.35 * hash(i + 1, s + 9), q = t < a ? [i - 1, i - 1 + 0.35 * hash(i - 1, s + 9), i, a] : [i, a, i + 1, b]; return lerp(hash(q[0], s), hash(q[2], s), (t - q[1]) / (q[3] - q[1])) * 2 - 1; };
const fbm = (x, y) => vnoise(x, y) * 0.5 + vnoise(x * 2.1 + 5, y * 2.1) * 0.3 + vnoise(x * 4.3, y * 4.3 + 9) * 0.2;

// ---------- the shape of the mountain: z = how far out the rock stands at (x, y) ----------
const ridgeX = y => -0.2 + 0.4 * Math.sin((y - 34.2) * 0.6);
const halfW = y => (y < 34 ? lerp(4.0, 2.8, sm(6, 30, y)) : lerp(2.8, 0.9, sm(34, 40.8, y))) + 0.9 * (vnoise(3, y * 0.35) - 0.5) * (1 - sm(34, 38, y));
const flakeX = y => lerp(-1.6, -2.3, (y - 4.3) / 3.6) + 0.1 * jag(y * 1.6, 3);
const crackX = y => CX + 0.2 * jag(y * 1.1, 5) + 0.05 * jag(y * 4, 6);
const chimX = y => 0.14 * jag(y * 0.7, 8);
const peakY = x => {
  const a = Math.abs(x), n = 2.6 * (vnoise(x * 0.62 + 4, 3) - 0.42) * sm(1.8, 3.6, a);
  return TOPY + 0.3 - (a < 1.6 ? 0.3 * a * a : 0.77 + Math.min(a - 1.6, 2.4) * 1.15 + Math.max(0, a - 4) * 2.5) + n;
};
// beds of the rotten band, folded and dipping: level k of the strata at x
const bedWarp = x => 0.1 * x + 0.16 * Math.sin(x * 0.7 + 1) + 0.05 * jag(x * 2.6, 18);
const BEDS = (() => { const r = rng(12), out = [LY + 0.62]; while (out.at(-1) < ROOF0 - 0.45) out.push(out.at(-1) + 0.34 + r() * 0.5); return out; })();
// the roof goes out in three broken steps
const ROOFS = [
  { out: 0.27, f: x => 22.95 + 0.3 * jag(x * 1.1, 11) + 0.07 * jag(x * 4, 12) },
  { out: 0.33, f: x => 24.3 - 0.13 * x + 0.24 * jag(x * 1.3, 13) + 0.06 * jag(x * 4.3, 14) },
  { out: 0.25, f: x => 25.4 + 0.08 * x + 0.18 * jag(x * 1.5, 15) + 0.05 * jag(x * 4, 16) },
];
const worn = y => sm(FLOOR2 - 0.6, FLOOR2, y) * (1 - sm(GOAL2 - 0.5, GOAL2, y));
const chimW = y => 0.74 + 0.07 * jag(y * 1.7, 21);
// where one kind of rock ends and the next begins
const CONTACT = [[x => 2.3 + 0.3 * jag(x * 0.8, 31), 'slab'], [x => 9.65 + 0.35 * jag(x * 0.7, 32), 'crack'], null, [x => RY + 0.02, 'upper'], [x => 28.5 + 0.35 * jag(x * 0.8, 33), 'chimney'], [x => pillarTop(x) + 0.35 * sm(1.6, 2.6, Math.abs(x)), 'summit']];
const damp = (r, x) => r.f(x) - 0.3 - 0.16 * jag(x * 2.7, 90);
const pillarTop = x => (x < 0 ? 33.75 : 34.35) + 0.16 * jag(x * 2.2, 17);

// Big planes: the face is folded along uneven upright lines and cross lines, flat in between.
const foldX = (i, y) => i * 1.35 + 0.5 * jag(y * 0.42, 40 + i) + 0.3;
const foldY = (j, x) => j * 1.7 + 0.45 * jag(x * 0.5, 80 + j);
const foldAmp = y => 0.24 + 0.14 * sm(9, 10.5, y) - 0.26 * sm(15.4, 16.2, y) * (1 - sm(22, 23, y)) - 0.14 * sm(28.2, 29.4, y) * (1 - sm(33, 34.4, y)) + 0.04 * sm(34, 36, y) - 0.16 * (1 - sm(0.6, 2, y));
function folds(x, y) {
  let i = Math.floor((x - 0.3) / 1.35), j = Math.floor(y / 1.7);
  while (foldX(i, y) > x) i--; while (foldX(i + 1, y) <= x) i++;
  while (foldY(j, x) > y) j--; while (foldY(j + 1, x) <= y) j++;
  const a = foldX(i, y), b = foldY(j, x), u = (x - a) / (foldX(i + 1, y) - a), v = (y - b) / (foldY(j + 1, x) - b);
  const q = (m, n) => hash(m * 1.7 + 3, n * 2.3 + 1) * 2 - 1;
  return lerp(lerp(q(i, j), q(i + 1, j), u), lerp(q(i, j + 1), q(i + 1, j + 1), u), v) * foldAmp(y) * (1 + 1.6 * sm(3, 5, Math.abs(x)));
}
export function face(x, y) {
  let z = 0.1 * Math.sin(x * 0.8 + y * 0.35) * Math.sin(y * 0.27) + 0.34 * (vnoise(x * 0.42 + 11, y * 0.3) - 0.5) + folds(x, y);
  if (y > 22) for (const r of ROOFS) if (y > r.f(x)) z += r.out;
  const cx = chimX(y), a0 = Math.abs(x - cx), ch = sm(26.3, 29.4, y) * (y < pillarTop(x) ? 1 : 0.12 * (1 - sm(34.6, 36, y)));
  if (y > 26.3 && y < 36) z += ch * (0.4 * lerp(a0 > chimW(y) ? 1 : 0, sm(-0.35, 0.35, a0 - chimW(y)), worn(y)) + 0.34 * sm(0.5, 1.15, a0)) * (1 - sm(2.0, 3.0, a0));
  const ar = sm(33.2, 35.4, y);
  if (ar) { const d = x - ridgeX(y); z += ar * (0.62 - 0.46 * (d < 0 ? -d * 0.85 : d * 1.2)); }
  const a = Math.abs(x) - halfW(y);
  if (a > 0) z -= Math.min(16, 0.7 * a ** 1.7) - 1.5 * sm(0.3, 1.5, a) * (vnoise(x * 0.5 + 20, y * 0.13) - 0.35) * (1 - sm(34, 38, y));
  if (y > TOPY + 0.1) z -= 3 * (y - TOPY - 0.1) ** 2;
  // the foot of the wall spreads out, except where the climb starts
  const side = sm(1.3, 3.6, Math.abs(x)), toe = Math.max(0, 0.3 + 1.7 * side - y);
  return z + toe ** 1.6 * (0.2 + 0.5 * side);
}

const _c = new THREE.Color();
function rockColor(x, y, out) {
  const n = fbm(x * 0.55, y * 0.4), step = Math.round(n * 7) / 7;
  if (y > LY - 0.004 && y < ROOFS[0].f(x)) { const f = bedWarp(x); let b = 0; while (b < BEDS.length && y > BEDS[b] + f) b++; out.set(P.rust[(b * 5 + 1) % 6]); }
  else {
    out.set(y < LY ? P.base : P.roof);
    for (let i = y < LY ? 1 : 5; i >= (y < LY ? 0 : 3); i--) if (y > CONTACT[i][0](x)) { out.set(P[CONTACT[i][1]]); break; }
    if (y > 22 && y < 26) for (const r of ROOFS) if (y < r.f(x) && y > damp(r, x)) out.multiply(_c.set('#8F92B4'));
    if (y > 28 && y < 34.4 && Math.abs(x - chimX(y)) < chimW(y)) out.multiplyScalar(1 - 0.32 * sm(28.4, 29.6, y) * (1 - sm(33.2, 34.3, y)));
  }
  return out.multiplyScalar(0.8 + 0.36 * step);
}

export function build(scene) {
  const k = makeKit(scene, { sky: '#A9D4F2' });
  const { B, root } = k;
  const rand = rng(31), V = (x, y, z) => new THREE.Vector3(x, y, z), tmpC = new THREE.Color();
  const rr = (a, b) => a + rand() * (b - a);
  const inCorridor = (x, y) => Math.abs(x) < halfW(y) - 0.2;

  const rockTex = canvasTex(1024, 1024, (g, w, h) => {
    const r = rng(5);
    g.fillStyle = '#F1F0EE'; g.fillRect(0, 0, w, h);
    const wrap = fn => { for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) { g.save(); g.translate(dx, dy); fn(); g.restore(); } };
    for (let i = 0; i < 18; i++) {
      const x = r() * w, y = r() * h, rad = 60 + r() * 130, sq = 0.45 + r() * 0.5, rot = r() * 3, pts = Array.from({ length: 7 }, (_, j) => { const a = j / 7 * 6.283, q = rad * (0.6 + r() * 0.5); return [Math.cos(a) * q, Math.sin(a) * q * sq]; });
      g.fillStyle = i % 2 ? 'rgba(255,255,255,0.45)' : `rgba(96,98,122,${0.04 + r() * 0.04})`;
      wrap(() => { g.translate(x, y); g.rotate(rot); g.beginPath(); pts.forEach(p => g.lineTo(...p)); g.fill(); });
    }
    g.strokeStyle = 'rgba(60,60,84,0.3)'; g.lineCap = 'round';
    for (let i = 0; i < 13; i++) { // little sheaves of hatching, like a pen would leave
      const x = r() * w, y = r() * h, a = -0.9 + r() * 0.5, n = 3 + r() * 4;
      wrap(() => { g.translate(x, y); g.rotate(a); for (let j = 0; j < n; j++) { g.lineWidth = 2.5; g.beginPath(); g.moveTo(j * 13, 0); g.lineTo(j * 13 + 3, 26 + 24 * hash(i, j)); g.stroke(); } });
    }
  }, [1, 1]);
  const rockMat = toon('#fff', { map: rockTex, vertexColors: true });

  // =========================================================
  // GEOLOGY: breaks laid over the big shape. Each adds to the height inside its box and tells the mesh where its crisp edge runs.
  // =========================================================
  const cracks = [], bins = Array.from({ length: 52 }, () => []), xLines = [], yLines = [], lips = [];
  const feature = (x1, x2, y1, y2, at) => { for (let b = Math.max(0, Math.floor(y1) + 3); b <= Math.min(51, Math.floor(y2) + 3); b++) bins[b].push({ x1, x2, y1, y2, at }); };
  const H = (x, y) => {
    let z = face(x, y);
    const list = bins[clamp(Math.floor(y) + 3, 0, 51)];
    for (const f of list) if (x > f.x1 && x < f.x2 && y > f.y1 && y < f.y2) z += f.at(x, y);
    return z;
  };
  let nLip = 0;
  // a break that juts out at its top edge and dies away below: the hold of this mountain
  function lip(x1, x2, y, out, { drop = 0.8, slope = 0, bow = 0, e1 = 0.12, e2 = 0.12, s1 = 0, s2 = 0, wob = 0.05, hold = true, mat = 'stone', o = {}, soft, key } = {}) {
    if (hold && !key && clean(y)) return;
    drop = Math.max(drop, out * 3.2);
    const s = ++nLip * 3.7, cx = (x1 + x2) / 2, hw = (x2 - x1) / 2;
    const f = x => y + slope * (x - cx) - bow * ((x - cx) / hw) ** 2 + wob * (soft ? 2 * vnoise(x * 2.6 + s, s) - 1 : jag(x * 2.4 + s, s));
    const pad = Math.abs(slope) * hw + Math.abs(bow) + wob + 0.02;
    feature(x1, x2, y - drop - pad, y + pad, (x, yy) => {
      const t = f(x) - yy, a = x1 + s1 * t, b = x2 - s2 * t;
      return t < 0 || t > drop || x < a || x > b ? 0 : out * Math.min(sm(a, a + e1, x), 1 - sm(b - e2, b, x)) * (1 - t / drop);
    });
    yLines.push({ x1, x2, f });
    const L = { x1, x2, y, out, f, hold, mat, o, key };
    lips.push(L);
    return L;
  }
  // a slab standing proud between two side edges, a top and a bottom: the big flake
  function slabOf(l, r, b, t, out, { hold = true, o = {} } = {}) {
    const ym = (t(0) + b(0)) / 2, x1 = Math.min(l(b(0)), l(ym), l(t(0))) - 0.3, x2 = Math.max(r(b(0)), r(ym), r(t(0))) + 0.3, y1 = Math.min(b(x1), b(x2)) - 0.2, y2 = Math.max(t(x1), t(x2)) + 0.2;
    feature(x1, x2, y1, y2, (x, y) => (x > l(y) && x < r(y) && y > b(x) && y < t(x) ? (typeof out === 'number' ? out : out(x, y)) : 0));
    xLines.push({ y1, y2, f: l, jump: true }, { y1, y2, f: r, jump: true });
    const tx1 = l(ym), tx2 = r(ym);
    yLines.push({ x1: tx1 - 0.2, x2: tx2 + 0.2, f: t }, { x1: tx1 - 0.2, x2: tx2 + 0.2, f: b });
    lips.push({ x1: l(t(0)), x2: r(t(0)), y: t((tx1 + tx2) / 2), out: 0.2, f: t, hold, mat: 'stone', o });
  }
  function crackV(f, y1, y2, w, d, { step = 0, reach = 1.4 } = {}) {
    const wd = y => w * (0.75 + 0.45 * jag(y * 1.9, w * 90)), xs = [y1, (y1 + y2) / 2, y2].map(f), lo = Math.min(...xs) - 0.4, hi = Math.max(...xs) + 0.4 + (step ? reach : 0);
    feature(lo, hi, y1, y2, (x, y) => {
      const e = sm(y1, y1 + 0.5, y) * (1 - sm(y2 - 0.5, y2, y)), dx = x - f(y);
      return e * ((dx > 0 ? step * (1 - sm(0, reach, dx)) : 0) - d * Math.max(0, 1 - (Math.abs(dx) / wd(y)) ** 2));
    });
    xLines.push({ y1, y2, f: y => f(y) - wd(y) }, { y1, y2, f }, { y1, y2, f: y => f(y) + wd(y) });
    cracks.push({ y1, y2, f, wd, x: f((y1 + y2) / 2) });
  }

  // breaks thrown at a section, none too close to the last ones; bigger ones are thrown first
  const free = (x, y, gx, gy) => lips.every(l => Math.max(0, l.x1 - x, x - l.x2) / gx + Math.abs(l.f(clamp(x, l.x1, l.x2)) - y) / gy > 1);
  function strew(y1, y2, n, { len, out, slope = [-0.1, 0.1], bow = 0, drop = [0.5, 1], gx = 0.45, gy = 0.42, ...rest }) {
    for (let i = 0, tries = 0; i < n && tries < n * 14; tries++) {
      const y = rr(y1, y2), w = halfW(y) - 0.25, l = rr(...len), x = rr(-w, w - l);
      const s = rr(...slope), ok = [0, 0.5, 1].every(t => free(x + l * t, y + s * l * (t - 0.5), gx, gy));
      if (!ok) continue;
      lip(x, x + l, y, rr(...out), { drop: rr(...drop), slope: s, bow: bow * l * l * 0.25, e1: rand() < 0.5 ? 0.04 : rr(0.15, 0.4) * l, e2: rand() < 0.5 ? 0.04 : rr(0.15, 0.4) * l, s1: rr(-0.05, 0.35), s2: rr(-0.05, 0.35), ...rest });
      i++;
    }
  }

  // no blank longer than a reach along the line of the climb
  function mend(y1, y2, step, xAt, { len = [0.36, 0.62], out = [0.13, 0.18], soft } = {}) {
    for (let y = y1, s = 1; y < y2; y += step, s = -s) {
      const c = xAt(y) + s * 0.42 + rr(-0.1, 0.1), l = rr(...len);
      if (lips.some(q => c > q.x1 - 0.22 && c < q.x2 + 0.22 && Math.abs(q.f(clamp(c, q.x1, q.x2)) - y) < step * 0.62)) continue;
      lip(c - l / 2, c + l / 2, y, rr(...out), { soft, drop: rr(0.35, 0.8), slope: rr(-0.12, 0.12), e1: rand() < 0.5 ? 0.04 : 0.12, e2: rand() < 0.5 ? 0.04 : 0.12, s1: rr(0, 0.3), s2: rr(0, 0.3) });
    }
  }

  // ---- shoulders of the mountain, outside the climb ----
  for (const [x1, x2, y, out, drop] of [[-6.6, -3.9, 5.2, 0.8, 4], [3.8, 6.8, 7.4, 0.9, 5], [-7.2, -4, 12.4, 1.0, 5.5], [4.6, 7.4, 14.6, 1.2, 5], [-6.4, -3.3, 19.6, 0.9, 4], [3.4, 6.2, 21, 0.8, 4], [-6, -3.3, 28, 1.0, 5], [3.3, 6, 30.5, 1.1, 6], [-5, -2.9, 34.2, 0.8, 4], [2.6, 4.4, 36, 0.7, 4], [-3.3, -1.7, 38, 0.5, 2.5], [-9, -6.8, 16, 1.4, 9], [6.6, 9.4, 21, 1.4, 11]])
    lip(x1, x2, y, out, { drop, slope: rr(-0.12, 0.12), wob: 0.16, e1: 0.5, e2: 0.5, s1: 0.06, s2: 0.06, hold: false });

  // ---- the ledges that mark the checkpoints and the summit ----
  lip(-3.1, 2.7, LY, 0.42, { drop: 2.6, wob: 0.035, e1: 0.3, e2: 0.3, o: { cp: 2 } });
  lip(-1.75, 1.75, PY, 0.36, { drop: 1.3, wob: 0.03, e1: 0.25, e2: 0.25, o: { cp: 1 } });
  lip(-2.6, 2.5, RY, 0.26, { drop: 1.5, wob: 0.05, e1: 0.25, e2: 0.25, o: { cp: 3 } });
  for (const y of [LY, RY]) lip(-0.62, 0.66, y + 1.0, 0.13, { drop: 0.45, wob: 0.015 });
  lip(-0.95, 0.9, TOPY, 0.24, { drop: 0.8, wob: 0, e1: 0.1, e2: 0.1, hold: false });

  // ---- BOULDERS: rounded, water-worn lumps at the foot ----
  lip(-2.9, -0.95, 1.18, 0.3, { soft: 1, drop: 1.2, bow: 0.22, e1: 0.4, e2: 0.35 });
  lip(-0.7, 0.85, 1.62, 0.24, { soft: 1, drop: 1.0, bow: 0.12, e1: 0.25, e2: 0.3, slope: 0.08 });
  lip(1.0, 3.0, 1.35, 0.32, { soft: 1, drop: 1.2, bow: 0.2, e1: 0.4, e2: 0.4 });
  lip(-0.5, 0.6, 0.62, 0.18, { soft: 1, drop: 0.6, bow: 0.05 });
  lip(-2.2, -0.6, 2.42, 0.26, { soft: 1, drop: 0.9, bow: 0.16, slope: -0.05, e1: 0.3, e2: 0.2 });
  lip(0.5, 2.4, 2.62, 0.26, { soft: 1, drop: 1.0, bow: 0.18, slope: 0.07, e1: 0.2, e2: 0.3 });

  // ---- SLAB: sheets of pale rock peeling off one over the other, in long arcs ----
  slabOf(y => flakeX(y) - 0.62 - 0.12 * Math.sin(y * 1.7), flakeX, x => 4.15 - 0.4 * (x + 2), x => 7.95 + 0.25 * (x + 2.4), (x, y) => 0.26 + 0.05 * Math.sin(y * 1.3));
  lip(-1.2, 2.9, 4.35, 0.26, { soft: 1, drop: 2, slope: 0.16, bow: 0.3, e1: 0.4, e2: 0.6 });
  lip(-0.9, 1.6, 6.25, 0.24, { soft: 1, drop: 2.1, slope: -0.14, bow: 0.22, e1: 0.4, e2: 0.4 });
  lip(0.9, 3.4, 7.55, 0.26, { soft: 1, drop: 2, slope: 0.12, bow: 0.2, e1: 0.3, e2: 0.5 });
  lip(-1.7, 0.7, 8.45, 0.24, { soft: 1, drop: 1.9, slope: 0.1, bow: 0.18, e1: 0.4, e2: 0.4 });
  strew(2.9, 9.4, 15, { soft: 1, len: [0.4, 0.85], out: [0.14, 0.2], slope: [-0.05, 0.22], bow: 0.8, drop: [0.3, 0.7], gx: 0.5, gy: 0.4 });

  mend(2.9, 9.5, 0.44, y => 0.25 * Math.sin(y * 0.9), { soft: 1 });

  // ---- CRACK: tall columns either side of one long corner ----
  crackV(crackX, 9.3, 12.2, 0.12, 0.34, { step: -0.26, reach: 1.7 });
  crackV(y => -1.75 + 0.1 * Math.sin(y * 1.3), 9.9, 12.4, 0.07, 0.2, { step: 0.12, reach: 1.1 });
  crackV(y => 2.15 + 0.12 * Math.sin(y * 0.9 + 2), 9.7, 12.2, 0.07, 0.22, { step: -0.14, reach: 1.2 });
  lip(-1.66, 0.2, 11.35, 0.2, { drop: 1.9, slope: 0.1, e1: 0.05, e2: 0.2 });
  lip(0.75, 2.05, 12.35, 0.19, { drop: 2.1, slope: -0.12, e1: 0.15, e2: 0.05 });
  lip(-3.0, -1.85, 12.9, 0.24, { drop: 2.4, slope: 0.12, e1: 0.2, e2: 0.05 });
  lip(-1.3, 0.1, 13.75, 0.18, { drop: 1.6, slope: -0.1, e1: 0.1, e2: 0.2 });
  lip(0.8, 2.0, 14.35, 0.24, { drop: 1.9, slope: 0.32, e1: 0.4, e2: 0.04, s1: 0.25 });
  lip(2.2, 3.3, 11.5, 0.26, { drop: 2.3, slope: -0.25, e1: 0.04, e2: 0.5, s2: 0.2 });
  strew(9.7, 15.0, 10, { len: [0.4, 0.8], out: [0.14, 0.2], slope: [-0.2, 0.2], drop: [0.5, 1.1], gx: 0.45, gy: 0.44 });
  mend(9.8, 15.2, 0.46, crackX);

  // ---- ROTTEN BAND: beds that jut and break off ----
  BEDS.forEach((y, i) => {
    yLines.push({ x1: -9, x2: 9, f: x => y + bedWarp(x) });
    const th = i ? y - BEDS[i - 1] : 0.6;
    for (let x = -4.4 + rand() * 0.8; x < 3.6;) {
      const l = rr(0.7, 2.3), x2 = Math.min(4.6, x + l), s = ++nLip * 3.1, out = rr(0.09, 0.27), e = [rr(0.05, 0.2), rr(0.05, 0.2)], sk = rr(-0.2, 0.3), a0 = x;
      const f = q => y + bedWarp(q);
      feature(x, x2, y - th - 0.9, y + 0.9, (q, yy) => { const t = f(q) - yy; return t < 0 || t > th ? 0 : out * Math.min(sm(a0 + sk * t, a0 + sk * t + e[0], q), 1 - sm(x2 - e[1], x2, q)) * (1 - 0.65 * (t / th) ** 1.5) * (0.85 + 0.3 * vnoise(q * 3 + s, yy * 2)); });
      if (y > LY + 0.8 && y < ROOF0) lips.push({ x1: x, x2, y, out, f, hold: true, mat: 'stone', o: {}, bed: i, crumbly: rand() < 0.3 });
      x = x2 + (rand() < 0.4 ? rr(0.25, 0.7) : 0.02);
    }
  });

  // ---- ROOF: three steps out, thin breaks between them ----
  for (const r of ROOFS) lips.push({ x1: -4, x2: 4, y: r.f(0), out: 0, f: r.f, hold: false, quiet: true });
  for (const r of ROOFS) yLines.push({ x1: -17, x2: 17, f: r.f }, { x1: -17, x2: 17, f: x => damp(r, x) });
  crackV(y => -1.05 + 0.1 * Math.sin(y * 2), 22.6, 26, 0.09, 0.22);
  crackV(y => 1.25 + 0.12 * Math.sin(y * 1.6 + 1), 23.2, 25.9, 0.07, 0.18);
  strew(22.4, 25.9, 12, { len: [0.35, 0.8], out: [0.12, 0.17], slope: [-0.12, 0.12], drop: [0.3, 0.6], gx: 0.4, gy: 0.36 });
  mend(22.5, 25.9, 0.42, y => 0.1);
  lip(-2.2, -0.3, 27.95, 0.17, { drop: 0.9, slope: 0.14, e1: 0.2, e2: 0.2 });
  lip(0.7, 2.3, 27.75, 0.18, { drop: 0.8, slope: -0.1, e1: 0.2, e2: 0.2 });

  // ---- CHIMNEY: two pillars leaning together, holds on their inner corners and on the back wall ----
  yLines.push({ x1: -3.2, x2: 0, f: pillarTop }, { x1: 0.001, x2: 3.2, f: pillarTop });
  lips.push({ x1: -2.5, x2: -0.75, y: 33.75, out: 0.5, f: pillarTop, hold: true, mat: 'stone', o: {} }, { x1: 0.75, x2: 2.5, y: 34.35, out: 0.5, f: pillarTop, hold: true, mat: 'stone', o: {} });
  crackV(chimX, GOAL2 - 0.6, 34, 0.1, 0.2);
  for (const s of [-1, 1]) xLines.push({ y1: GOAL2 - 0.2, y2: s < 0 ? 33.75 : 34.35, f: y => chimX(y) + s * chimW(y), jump: true });
  lip(-2.5, -1.0, 32.1, 0.24, { drop: 2.8, slope: 0.3, e1: 0.5, e2: 0.04, s1: 0.18, s2: 0.05 });
  lip(1.1, 2.5, 31.3, 0.24, { drop: 2.4, slope: -0.28, e1: 0.04, e2: 0.5, s2: 0.2 });
  for (let y = 28.75, s = 1; y < 33.6; y += rr(0.42, 0.6), s = -s) { const x = chimX(y) + s * rr(0.74, 0.95), l = rr(0.4, 0.62); lip(x - l / 2, x + l / 2, y, rr(0.12, 0.17), { drop: rr(0.4, 0.8), slope: -s * 0.12 }); }
  for (const [x, y] of [[-0.36, 32.1], [0.34, 32.32], [-0.3, 32.72], [0.36, 33.05]]) lip(x - 0.24, x + 0.24, y, 0.16, { drop: 0.5, slope: -0.3 * x }); // an easy way on from the upper stone
  strew(28.8, 33.4, 6, { len: [0.4, 0.8], out: [0.13, 0.18], slope: [-0.15, 0.15], drop: [0.7, 1.5], gx: 0.5, gy: 0.6 });

  // ---- the chosen holds of the clean stretches: [x, y, width] ----
  for (const [x, y, w] of [...KEYS1, ...KEYS2]) lip(x - w / 2, x + w / 2, y, 0.13, { key: true, drop: 0.55, wob: 0.02, e1: 0.05, e2: 0.05, s1: 0.2, s2: 0.2 });

  // ---- ARETE: wind-carved: long scoops with a sharp upper rim ----
  lip(-0.3, 1.15, 36.7, 0.26, { drop: 2.1, slope: -0.32, e1: 0.05, e2: 0.4, s1: 0.1, s2: 0.25 });
  lip(-1.3, 0.1, 38.75, 0.24, { drop: 1.9, slope: 0.3, e1: 0.4, e2: 0.05, s1: 0.2 });
  lip(-1.9, -0.5, 35.9, 0.24, { drop: 1.8, slope: 0.25, e1: 0.4, e2: 0.05, s1: 0.2 });
  strew(34.7, 39.6, 7, { len: [0.7, 1.4], out: [0.14, 0.22], slope: [0.05, 0.4], bow: 0.35, drop: [0.7, 1.3], gx: 0.3, gy: 0.5 });
  strew(34.4, 40.1, 9, { len: [0.35, 0.6], out: [0.13, 0.18], slope: [-0.1, 0.3], drop: [0.3, 0.7], gx: 0.35, gy: 0.36 });

  for (const c of CONTACT) if (c) yLines.push({ x1: -17, x2: 17, f: c[0] });
  mend(34.6, 40.2, 0.5, y => ridgeX(y) + 0.55 * Math.sin(y * 1.9), { len: [0.36, 0.95] });
  // the folds of the face come last: a break has the first claim on the mesh
  for (let i = -8; i <= 7; i++) xLines.push({ y1: -1, y2: 42, f: y => foldX(i, y) });
  for (let j = 0; j < 25; j++) yLines.push({ x1: -10, x2: 10, f: x => foldY(j, x), bend: true });
  const front = H;

  // =========================================================
  // THE ROCK ITSELF: one mesh over the height field, its rows and columns pulled onto the breaks
  // =========================================================
  {
    const D = 0.066, X = [], EPS = 0.006;
    for (let x = 0; x < 4.5; x += D) X.push(x);
    for (let x = 4.5, d = D; x < 17; d *= 1.11, x += d) X.push(x);
    const xs = [...X.slice(1).reverse().map(x => -x), ...X], NX = xs.length, Y0 = -0.7, NY = Math.ceil((TOPY + 1.4 - Y0) / D);
    const px = new Float32Array(NX * NY), py = new Float32Array(NX * NY), pz = new Float32Array(NX * NY), took = new Uint8Array(NX * NY), over = new Uint8Array(NX * NY);
    const colOf = x => { let a = 0, b = NX - 1; while (b - a > 1) { const m = (a + b) >> 1; xs[m] <= x ? a = m : b = m; } return a; };
    for (let j = 0; j < NY; j++) {
      const y = Y0 + j * D;
      for (let i = 0; i < NX; i++) { px[j * NX + i] = xs[i]; py[j * NX + i] = y; }
      for (const l of xLines) {
        if (y < l.y1 || y > l.y2) continue;
        const x = l.f(y), i = colOf(x), o = j * NX + i;
        if (l.jump) { if (took[o] & 1 || took[o + 1] & 1) continue; px[o] = x - EPS; px[o + 1] = x + EPS; took[o] |= 1; took[o + 1] |= 1; }
        else { const q = x - xs[i] < xs[i + 1] - x ? o : o + 1; if (!(took[q] & 1)) { px[q] = x; took[q] |= 1; } }
      }
    }
    for (const l of [...yLines, { x1: -17, x2: 17, f: peakY }]) for (let i = 0; i < NX; i++) {
      if (xs[i] < l.x1 - D || xs[i] > l.x2 + D) continue;
      const j = Math.floor((l.f(xs[i]) - Y0) / D), o = j * NX + i;
      if (l.bend) { const q = l.f(xs[i]) - Y0 - j * D > D / 2 ? o + NX : o; if (j > 0 && j < NY - 2 && !(took[q] & 2)) { py[q] = l.f(px[q]); took[q] |= 2; } continue; }
      if (j < 0 || j > NY - 2 || took[o] & 2 || took[o + NX] & 2) continue;
      py[o] = l.f(px[o]) - EPS; py[o + NX] = l.f(px[o + NX]) + EPS; took[o] |= 2; took[o + NX] |= 2;
    }
    for (let o = 0; o < NX * NY; o++) {
      const p = peakY(px[o]), v = py[o] - p;
      if (v > 0.02) { over[o] = v > 0.5 ? 1 : 0; pz[o] = H(px[o], p) - v * 2.2; py[o] = p + 0.05 - v * 0.25; } else pz[o] = H(px[o], py[o]);
    }
    const T = [];
    for (let j = 0; j < NY - 1; j++) for (let i = 0; i < NX - 1; i++) {
      const a = j * NX + i, b = a + 1, c = b + NX, d = a + NX;
      if (over[a] && over[b]) continue;
      Math.abs(pz[a] - pz[c]) <= Math.abs(pz[b] - pz[d]) ? T.push(a, b, c, a, c, d) : T.push(a, b, d, b, c, d);
    }
    // smooth where the rock bends, split where it breaks
    const NT = T.length / 3, fn = new Float32Array(T.length), fl = new Float32Array(NT), start = new Uint32Array(NX * NY + 1);
    for (let t = 0; t < NT; t++) {
      const a = T[t * 3], b = T[t * 3 + 1], c = T[t * 3 + 2], ux = px[b] - px[a], uy = py[b] - py[a], uz = pz[b] - pz[a], vx = px[c] - px[a], vy = py[c] - py[a], vz = pz[c] - pz[a];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      fl[t] = Math.hypot(nx, ny, nz) || 1e-9; fn[t * 3] = nx / fl[t]; fn[t * 3 + 1] = ny / fl[t]; fn[t * 3 + 2] = nz / fl[t];
      start[a + 1]++; start[b + 1]++; start[c + 1]++;
    }
    for (let i = 0; i < NX * NY; i++) start[i + 1] += start[i];
    const fill = start.slice(), inc = new Uint32Array(T.length), idx = new Uint32Array(T.length), pos = [], nor = [], col = [], uv = [], cos = Math.cos(0.66);
    for (let q = 0; q < T.length; q++) inc[fill[T[q]]++] = q;
    const shade = (v, x, y, nx, ny, nz) => {
      if (ny > 0.6) rockColor(x, y - 0.03, tmpC);
      else if (near[v * 3] >= 0) tmpC.fromArray(near, v * 3);
      else rockColor(x, y, tmpC).toArray(near, v * 3);
      if (ny > 0.62) {
        const g = fbm(x * 0.9 + 3, y * 1.3);
        if (y < 16.3 && Math.abs(x) < 2.7 && y > 0.8 && g > 0.45) tmpC.set(P.moss[g > 0.58 ? 0 : 1]);
        else tmpC.multiplyScalar(1.1);
      } else {
        if (ny < -0.8) tmpC.multiplyScalar(0.62);
        for (const c of cracks) if (y > c.y1 && y < c.y2 && Math.abs(x - c.x) < 0.6 && Math.abs(x - c.f(y)) < c.wd(y) * 0.8) tmpC.multiplyScalar(0.42);
      }
    };
    const seen = [], near = new Float32Array(3 * NX * NY).fill(-1); // colour is worked out once for all copies of a vertex
    const put = (v, nx, ny, nz) => { const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l; pos.push(px[v], py[v], pz[v]); nor.push(nx, ny, nz); uv.push((px[v] + pz[v] * 0.7) * 0.28, (py[v] - pz[v] * 0.7) * 0.28); shade(v, px[v], py[v], nx, ny, nz); col.push(tmpC.r, tmpC.g, tmpC.b); return pos.length / 3 - 1; };
    for (let v = 0; v < NX * NY; v++) {
      const s = start[v], e = start[v + 1];
      let nx = 0, ny = 0, nz = 0, one = true;
      for (let q = s; q < e; q++) { const t = inc[q] / 3 | 0; nx += fn[t * 3] * fl[t]; ny += fn[t * 3 + 1] * fl[t]; nz += fn[t * 3 + 2] * fl[t]; }
      const L = Math.hypot(nx, ny, nz) || 1;
      for (let q = s; q < e && one; q++) { const t = inc[q] / 3 | 0; one = (fn[t * 3] * nx + fn[t * 3 + 1] * ny + fn[t * 3 + 2] * nz) / L > 0.9; }
      if (e > s && one) { const n = put(v, nx, ny, nz); for (let q = s; q < e; q++) idx[inc[q]] = n; continue; }
      seen.length = 0;
      for (let q = s; q < e; q++) {
        const t = inc[q] / 3 | 0; let mask = 0, ax = 0, ay = 0, az = 0;
        for (let r = s; r < e; r++) { const u = inc[r] / 3 | 0; if (fn[t * 3] * fn[u * 3] + fn[t * 3 + 1] * fn[u * 3 + 1] + fn[t * 3 + 2] * fn[u * 3 + 2] > cos) { mask |= 1 << (r - s); ax += fn[u * 3] * fl[u]; ay += fn[u * 3 + 1] * fl[u]; az += fn[u * 3 + 2] * fl[u]; } }
        const had = seen.find(m => m[0] === mask), n = had ? had[1] : put(v, ax, ay, az);
        if (!had) seen.push([mask, n]);
        idx[inc[q]] = n;
      }
    }
    const g = new THREE.BufferGeometry();
    for (const [n, a, s] of [['position', pos, 3], ['normal', nor, 3], ['color', col, 3], ['uv', uv, 2]]) g.setAttribute(n, new THREE.Float32BufferAttribute(a, s));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    k.mesh(g, rockMat);

    // Snow is a second skin that dips under the rock where it runs out, so its edge is a clean line.
    const depth = new Float32Array(NX * NY).fill(-1);
    const pockets = lips.filter(l => !l.quiet && (l.key ? l.y > 28 : l.hold ? l.y > 31 && l.out > 0.14 && hash(l.y, 7) < sm(29, 37, l.y) : l.y > 17)).map(l => ({ l, h: l.key ? 0.13 : l.hold ? 0.1 + 0.22 * hash(l.y, 5) : 0.7, d: l.hold ? 0.06 : 0.2, x1: Math.max(l.x1, -8), x2: Math.min(l.x2, 8) }));
    for (let v = 0; v < NX * NY; v++) {
      const x = px[v], y = Math.min(py[v], peakY(x)), a = Math.abs(x) - halfW(y);
      if (y < 17 || Math.abs(x) > 13) continue;
      let d = y < 32 && a < 0 ? -1 : 0.3 * (0.55 * sm(-0.1, 1.6, a) + 0.95 * (fbm(x * 0.7 + 9, y * 0.55) - 0.5) - lerp(0.7, 0.24, sm(17, 38, y)));
      for (const p of pockets) {
        if (x < p.x1 || x > p.x2 || y < p.l.y - 1 || y > p.l.y + 1.4) continue;
        const t = y - p.l.f(x), u = (x - p.x1) / (p.x2 - p.x1), h = p.h * (0.45 + 0.9 * vnoise(x * 3 + p.l.y, 2)) * Math.min(1, 6 * u * (1 - u));
        if (t > 0) d = Math.max(d, p.d * Math.min(1, 1.6 * (1 - t / (h + 0.01))));
      }
      depth[v] = clamp(d, -0.08, a < 0 ? 0.07 : 0.2);
    }
    const skin = (depth, rise, color) => {
      const sp = [], si = [], at = new Int32Array(NX * NY).fill(-1);
      for (let q = 0; q < T.length; q += 3) {
        if (Math.max(depth[T[q]], depth[T[q + 1]], depth[T[q + 2]]) <= 0) continue;
        for (let c = 0; c < 3; c++) { const v = T[q + c]; if (at[v] < 0) { at[v] = sp.length / 3; const d = Math.max(-0.08, depth[v]); sp.push(px[v], py[v] + Math.max(0, d) * rise, pz[v] + d); } si.push(at[v]); }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3)); g.setIndex(si); g.computeVertexNormals();
      k.mesh(g, toon(color)).userData.prop = true;
    };
    skin(depth, 0.4, P.snow);
    // blue ice in the throat of the chimney, poured from under the upper stone; it keeps clear of the few holds
    const ice = new Float32Array(NX * NY).fill(-1), shine = ice.slice();
    for (let v = 0; v < NX * NY; v++) {
      const x = px[v], y = py[v];
      if (y < FLOOR2 - 0.5 || y > GOAL2 || Math.abs(x) > 1.7) continue;
      const u = (GOAL2 - y) / (GOAL2 - FLOOR2), w = 0.5 + 0.55 * Math.sin(Math.PI * Math.min(1, u * 0.75 + 0.1)) + 0.13 * jag(y * 1.6 + (x > 0 ? 30 : 0), 61);
      let d = Math.min(0.045, 0.22 * (w - Math.abs(x - chimX(y))), 0.2 * (y - FLOOR2 - 0.35 - 0.5 * vnoise(x * 4, 7)));
      for (const [a, b, q = 0.5] of [...KEYS2, ROTTEN]) d = Math.min(d, 0.25 * (Math.hypot(Math.max(0, Math.abs(x - a) - q / 2), Math.max(0, y > b ? y - b : (b - y) * (a === KEYS2[0][0] ? 0.25 : 0.6))) - 0.1 - 0.12 * vnoise(x * 7, y * 5)));
      ice[v] = Math.max(-0.08, d);
      shine[v] = Math.min(d + 0.015, 0.3 * (vnoise(x * 6.5 + 0.4 * jag(y * 1.3, 63), y * 0.55) - 0.68));
    }
    for (let v = 0; v < shine.length; v++) if (shine[v] > 0) shine[v] = ice[v] + 0.015;
    skin(ice, 0, P.blueIce); skin(shine, 0, '#E9F7FF');
  }
  const gridDepth = k.depthAt;
  k.depthAt = (x, y, r = 0.2) => Math.max(gridDepth(x, y, r), H(x, y), H(x - r, y), H(x + r, y), H(x, y - r), H(x, y + r));

  // =========================================================
  // HOLDS: every break is one; upright edges get their own
  // =========================================================
  for (const L of lips) {
    if (!L.hold) continue;
    const a = L.x1 + 0.05, b = L.x2 - 0.05, n = Math.max(1, Math.ceil((b - a) / 0.8));
    for (let i = 0; i < n; i++) {
      const u = lerp(a, b, i / n), v = lerp(a, b, (i + 1) / n), m = (u + v) / 2;
      if (!inCorridor(m, L.f(m)) || b - a < 0.08) continue;
      const h = k.hold(u, L.f(u), v, L.f(v), H(m, L.f(m) - 0.02), L.mat, L.o);
      h.base = L.crumbly ? 0.12 : L.y > 36.5 ? 0.06 : 0; h.crumbly = L.crumbly; h.snowy = L.y > 36;
    }
  }
  const upright = (f, y1, y2, base = () => 0) => { for (let y = y1; y < y2; y += 0.5) { const e = Math.min(y2, y + 0.48); k.hold(f(y), y, f(e), e, H(f(y + 0.2), y + 0.2), 'stone').base = base(y); } };
  upright(y => flakeX(y) - 0.02, 4.25, 7.85);
  for (const s of [-1, 1]) upright(y => chimX(y) + s * (chimW(y) + 0.02), GOAL2, s < 0 ? 33.6 : 34.2);
  upright(y => crackX(y) + 0.15, 9.6, 11.6);
  const finish = k.ledge(-0.6, 0.55, TOPY, H(0, TOPY - 0.02), 'stone', { kind: 'finish' });
  k.ledge(-16, 16, 0, Math.max(0.3, H(0, 0.15)), 'stone', { cp: 0 });

  // Everything that stands still goes into one of two meshes: solid (can be climbed) and deco (cannot).
  const solid = [], deco = [], tint = (g, c, o) => weather(g, c, { blotch: 0.05, ...o });
  const flatTint = (g, c) => paint(g, () => c);

  // ---- marks on the rock: thin shapes laid over it, so they get crisp hand-drawn edges ----
  const marks = { p: [], n: [], c: [] }, nrm = V(0, 0, 0);
  function markTri(a, b, c, color, sure) {
    const z = [a, b, c].map(([x, y]) => H(x, y)), mx = (a[0] + b[0] + c[0]) / 3, my = (a[1] + b[1] + c[1]) / 3;
    const near = [H(mx, my + 0.08), H(mx, my - 0.08), H(mx - 0.08, my), H(mx + 0.08, my)];
    if (!sure && Math.max(...z, ...near) - Math.min(...z, ...near) > 0.075) return;
    [a, b, c].forEach(([x, y], i) => {
      nrm.set(H(x - 0.05, y) - H(x + 0.05, y), H(x, y - 0.05) - H(x, y + 0.05), 0.1).normalize();
      marks.p.push(x, y, z[i] + 0.014); marks.n.push(nrm.x, nrm.y, nrm.z); marks.c.push(color.r, color.g, color.b);
    });
  }
  function blot(x, y, r, color, { sx = 1, sy = 1, seg = 13 } = {}) {
    const c = new THREE.Color(color), s = rand() * 50, ring = q => Array.from({ length: seg }, (_, i) => { const a = -i / seg * 6.283, d = r * q * (0.62 + 0.75 * vnoise(Math.cos(a) * 1.5 + s, Math.sin(a) * 1.5 + s)); return [x + Math.cos(a) * d * sx, y + Math.sin(a) * d * sy]; });
    const A = ring(1), M = r > 0.12 ? ring(0.5) : null;
    for (let i = 0; i < seg; i++) {
      const j = (i + 1) % seg;
      if (!M) { markTri([x, y], A[j], A[i], c); continue; }
      markTri([x, y], M[j], M[i], c); markTri(M[i], M[j], A[j], c); markTri(M[i], A[j], A[i], c);
    }
  }
  function stroke(pts, w, color, sure) {
    const c = new THREE.Color(color), n = pts.length - 1, L = [], R = [];
    pts.forEach(([x, y], i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1, q = typeof w === 'function' ? w(i / n) : w * Math.sin(Math.PI * clamp(i / n, 0.04, 0.96)); L.push([x - dy / d * q, y + dx / d * q]); R.push([x + dy / d * q, y - dx / d * q]); });
    for (let i = 0; i < n; i++) { markTri(L[i], R[i], R[i + 1], c, sure); markTri(L[i], R[i + 1], L[i + 1], c, sure); }
  }
  const wander = (x, y, dx, dy, len, jag = 0.7) => { const pts = [[x, y]], st = 0.1; let a = Math.atan2(dy, dx), b = a; for (let i = 0; i < len / st; i++) { if (rand() < 0.35) b = a + (rand() - 0.5) * 2 * jag; x += Math.cos(b) * st; y += Math.sin(b) * st; pts.push([x, y]); } return pts; };
  const wide = y => Math.min(5.2, halfW(y) + 1);
  // a dark hollow drawn under every edge a hand can hook, a sunlit band on the edge itself
  const under = (L, w, y0, color) => { const n = Math.max(4, Math.ceil((L.x2 - L.x1) / 0.09)), pts = []; for (let i = 0; i <= n; i++) { const x = lerp(L.x1 + 0.03, L.x2 - 0.03, i / n); pts.push([x, L.f(x) - y0]); } stroke(pts, t => w * Math.min(1, 7 * Math.min(t, 1 - t) + 0.15), color, true); };
  for (const L of lips) {
    if (!L.hold || L.bed !== undefined || L.quiet || L.o.cp || L.x2 - L.x1 < 0.25) continue;
    const c = rockColor((L.x1 + L.x2) / 2, L.y - 0.2, new THREE.Color()), low = L.y < 10;
    under(L, low ? 0.05 : 0.035, low ? 0.15 : 0.12, c.clone().multiplyScalar(0.55));
    under(L, L.key ? 0.055 : 0.038, L.key ? 0.06 : 0.045, L.key ? '#FFFFFF' : c.multiplyScalar(1.22));
  }
  // chalk where hands have been and boot rubber where feet must go: the same sign in both clean stretches
  for (const [x, y] of [KEYS1[0], KEYS2[0]]) {
    for (let i = 0; i < 5; i++) blot(x + rr(-0.3, 0.3), y - rr(0.28, 0.5), rr(0.03, 0.07), '#FFFFFF', { sy: 0.7 });
    for (let i = 0; i < 5; i++) { const a = x + (i - 2) * 0.09, b = y - rr(0.26, 0.34); stroke([[a, b], [a + 0.02, b - 0.07], [a + 0.01, b - 0.15]], 0.017, '#2E2C36'); }
  }
  for (const L of lips) { // black streaks where water runs off a ledge
    if (L.x2 - L.x1 < 0.8 || (!L.quiet && rand() < 0.45)) continue;
    for (let i = 0, n = 1 + Math.floor(rand() * 4), x = rr(L.x1 + 0.2, L.x2 - 0.5); i < n; i++, x += rr(0.07, 0.2)) {
      const y = L.f(x) - 0.14, len = rr(0.5, 1.9), w = rr(0.018, 0.055), pts = [];
      for (let t = 0; t <= len; t += 0.12) pts.push([x + 0.02 * Math.sin(t * 5 + i), y - t]);
      stroke(pts, t => w * (1 - t) ** 0.7, rockColor(x, y - 0.3, new THREE.Color()).multiplyScalar(0.74));
    }
  }
  stroke(wander(-3.6, 3.3, 1, 0.42, 7.6, 0.35), t => 0.035 + 0.02 * Math.sin(t * 40), '#FBF6EA'); // a quartz vein across the slab
  stroke(Array.from({ length: 32 }, (_, i) => [crackX(12.1 + i * 0.1), 12.1 + i * 0.1]), t => 0.035 * (1 - t) + 0.008, P.ink); // the crack runs on as a closed seam
  stroke(wander(-1.6, 3.8, 1, 0.5, 4.6, 0.4), 0.02, '#FBF6EA');
  for (let i = 0; i < 46; i++) {
    const y = rr(0.6, 39.6), x = rr(-wide(y), wide(y)), rot = y > LY && y < ROOF0, a = rot ? rr(-1.9, -1.2) : rr(-2.1, -1.0), len = rr(0.5, 1.7), pts = wander(x, y, Math.cos(a), Math.sin(a), len);
    stroke(pts, 0.013, P.ink);
    if (rand() < 0.6) { const q = pts[Math.floor(pts.length * 0.4)]; stroke(wander(q[0], q[1], Math.cos(a + 0.8), Math.sin(a + 0.8), len * 0.4), 0.009, P.ink); }
  }
  for (let i = 0; i < 26; i++) {
    const y = rr(0.8, 38), x = rr(-wide(y), wide(y)), c = P.lichen[Math.floor(rand() * 4)];
    if (y > LY && y < ROOF0) continue;
    for (let j = 0, n = 3 + rand() * 6; j < n; j++) { const a = rand() * 6.28, d = rand() ** 0.7 * 0.5, r = rr(0.03, 0.13); blot(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.8, r, c); if (r > 0.09) blot(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.8, r * 0.4, tmpC.set(c).multiplyScalar(1.25).getStyle()); }
  }

  // ---- gear left on the mountain ----
  const HANGER = join([
    flatTint(plate([[-0.035, -0.06], [0.035, -0.06], [0.045, 0.02], [0.03, 0.07], [-0.03, 0.07], [-0.045, 0.02]], 0.014, { bevel: 0.004, holes: [Array.from({ length: 10 }, (_, i) => [0.018 * Math.cos(i * 0.628), -0.03 + 0.018 * Math.sin(i * 0.628)])] }), '#D6DBE2'),
    flatTint(place(new THREE.CylinderGeometry(0.017, 0.019, 0.03, 6), 0, 0.035, 0.018, { rx: Math.PI / 2 }), '#8A9099'),
  ]);
  const bolt = (x, y, usable = true, rust) => {
    const z = front(x, y);
    deco.push(rust ? paint(place(HANGER, x, y, z + 0.03, { rx: 0.35, s: 1.25 }), () => P.rusty) : place(HANGER, x, y, z + 0.03, { rx: 0.35, s: 1.25 }));
    if (usable) { const h = k.hold(x - 0.06, y - 0.045, x + 0.06, y - 0.045, z + 0.07, 'metal'); h.base = 0; }
  };
  const ring = (r, t, sy = 1) => new THREE.TorusGeometry(r, t, 7, 20).scale(1, sy, 1);
  const piton = (x, y) => {
    const z = H(x + 0.17, y) - 0.04;
    deco.push(tint(place(rough(block(0.035, 0.09, 0.2, { bevel: 0.01 }), { amount: 0.008, size: 0.1 }), x, y, z), P.rusty), tint(place(ring(0.045, 0.01), x, y - 0.055, z + 0.09, { ry: 1.2 }), '#7A6A62'));
    k.hold(x - 0.07, y + 0.04, x + 0.07, y + 0.04, z + 0.08, 'metal').base = 0;
  };
  const CARABINER = flatTint(tubeGeo([[-0.03, -0.07], [-0.045, 0.02], [-0.025, 0.08], [0.02, 0.075], [0.04, 0.03], [0.03, -0.06], [0, -0.085], [-0.03, -0.07]].map(([x, y]) => V(x, y, 0)), [0.009, 0.009], { seg: 6 }), '#DDE2EA');
  function quickdraw(x, y, color, ph) {
    const z = Math.max(front(x, y), front(x, y - 0.3)) + 0.05;
    bolt(x, y, false);
    const mv = k.mover(x, y, t => 0.16 * Math.sin(t * 1.8 + ph) + 0.5 * gustAt(t) * Math.sin(t * 5 + ph));
    k.mesh(join([place(CARABINER, 0, -0.1, z, { ry: 0.9 }), place(CARABINER, 0, -0.38, z, { ry: 0.5 }), flatTint(place(block(0.036, 0.19, 0.014, { bevel: 0.006 }), 0, -0.24, z), color), flatTint(place(block(0.038, 0.035, 0.018, { bevel: 0.006 }), 0, -0.29, z), '#20222C')]), paintMat(), mv.group);
    k.hold(x - 0.06, y - 0.42, x + 0.06, y - 0.42, z + 0.03, 'metal', { mover: mv }).base = 0;
  }
  for (const y of [3.4, 5.6, 7.8]) bolt(1.55, y);
  for (const y of [10.4, 11.4]) piton(crackX(y), y);
  bolt(1.4, 21.15, true, true);
  quickdraw(-0.9, 25.1, '#3D5AFE', 0); quickdraw(1.1, 24.1, '#FFE14D', 2); quickdraw(0.1, 23.0, '#00C48C', 4);
  { // a rusty old bolt that pops
    const g = new THREE.Group(), x = -1.2, y = 19.95, z = front(x, y);
    k.mesh(paint(place(HANGER, 0, 0, 0.03, { rx: 0.5, rz: 0.4, s: 1.3 }), () => P.rusty), paintMat(), g);
    g.position.set(x, y, z);
    const h = k.hold(x - 0.06, y - 0.045, x + 0.06, y - 0.045, z + 0.05, 'metal', { kind: 'loose' });
    h.gear = true; h.base = 0; k.looseMesh(h, g);
  }
  { // a horn of rock with a faded sling round it
    const x = 1.75, y = LY + 0.42, z = front(x, LY + 0.3);
    solid.push(paint(place(rough(turned([[0.26, -0.45], [0.23, -0.15], [0.15, 0.08], [0.13, 0.2], [0.08, 0.3], [0, 0.34]], 14), { amount: 0.07, size: 0.25, seed: 4 }), x, y, z + 0.04, { sz: 0.8, rz: -0.12 }), (a, b, c, nx, ny) => (ny > 0.55 ? '#E9B98C' : P.rust[0])));
    k.hold(x - 0.02, y + 0.28, x + 0.14, y + 0.28, z + 0.1, 'stone').base = 0;
    deco.push(flatTint(tubeGeo(Array.from({ length: 13 }, (_, i) => { const a = i / 12 * 6.283; return V(x + Math.cos(a) * 0.2, y + 0.02 - 0.2 * Math.max(0, Math.sin(a)) ** 2, z + 0.05 + Math.sin(a) * 0.21); }), [0.016, 0.016], { seg: 6 }), '#FF4D6D'));
  }

  // rock flakes in the rotten band that shake loose and go
  const flakes = [];
  const flake = (i, x, y, w, h, z, tilt, back) => {
    const W = w / 2, T = h / 2, low = [[[0.96, 0.1], [0.5, -0.35], [0.3, -1], [-0.3, -0.7], [-0.9, -0.5]], [[0.8, -0.6], [0.1, -0.75], [-0.35, -1], [-0.7, -0.3]], [[0.95, -0.35], [0.4, -0.6], [0.05, -1], [-0.8, -0.8], [-1.04, 0]], [[0.75, 0], [0.62, -0.8], [-0.15, -1], [-0.55, -0.2]]][i % 4];
    const out = [[-W, T], [-W * 0.3, T * 0.94], [W * 0.35, T * 1.05], [W, T * 0.95], ...low.map(([a, b]) => [a * W * rr(0.92, 1.08), b * T * rr(0.9, 1.1)])].reverse();
    const m = k.mesh(paint(plate(out, 0.17, { bevel: 0.022 }), (a, b, c, nx, ny) => (ny > 0.6 ? '#FFDDAE' : nx > 0.5 || ny < -0.4 ? '#A8683A' : b > h * 0.12 + a * 0.3 ? '#EDB67C' : '#E2A268')), paintMat());
    m.position.set(x, y - h / 2, z + 0.03); m.rotation.z = tilt;
    const dx = w * 0.36, top = h / 2 - 0.02, c = Math.cos(tilt), s = Math.sin(tilt), at = q => [x + q * c - top * s, y - h / 2 + q * s + top * c];
    const hd = k.hold(...at(-dx), ...at(dx), z + 0.1, 'stone', { kind: 'loose', back });
    hd.base = 0; k.looseMesh(hd, m); flakes.push(hd);
  };
  for (let i = 0, tries = 0; i < 11 && tries < 400; tries++) {
    const y = rr(LY + 1.35, ROOF0 - 0.1), w = rr(0.42, 0.72), h = rr(0.3, 0.52), x = rr(-halfW(y) + 0.6, halfW(y) - 0.6);
    const near = flakes.some(f => Math.hypot((f.ax + f.bx) / 2 - x, f.ay - y) < 0.95) || lips.some(l => l.y > LY + 0.6 && x > l.x1 - 0.1 && x < l.x2 + 0.1 && Math.abs(l.f(x) - y) < 0.14);
    if (near || Math.hypot(x + 1.2, y - 19.9) < 0.6) continue;
    i++;
    flake(i, x, y, w, h, Math.max(H(x, y - 0.05), H(x - w / 3, y - h / 2), H(x + w / 3, y - h / 2)), rr(-0.12, 0.12));
  }

  flake(0, ...ROTTEN, 0.46, 0.38, H(...ROTTEN), 0.06, 6); // the one in the chimney freezes back on

  // blocks jammed in the chimney
  for (const [y, s, seed] of [[FLOOR2 - 0.42, 1.25, 3], [GOAL2 - 0.48, 1.1, 8]]) {
    const x = chimX(y), z = H(x + 0.2, y) + 0.12;
    solid.push(tint(place(rock(seed, { detail: 5, flat: 9, lump: 0.6, angle: 0.4 }), x, y, z, { sx: 1.5 * s, sy: 0.78, sz: 0.74, rz: 0.12 * (seed - 5) / 3 }), '#A7AEBB', { growth: P.snow, amount: 0.45, blotch: 0.08 }));
  }
  { // the fixed rope to the summit, frayed and faded
    const rx = y => -1.1 + 0.12 * Math.sin(y * 2.2), pts = [];
    for (let y = 39.3; y >= 33.6; y -= 0.25) pts.push(V(rx(y), y, Math.max(front(rx(y), y), front(rx(y), y + 0.12), front(rx(y), y - 0.12)) + 0.035));
    const g = tubeGeo(pts, [0.024, 0.024], { seg: 7 });
    solid.push(paint(g, (x, y) => (frac(y * 5.5) < 0.24 ? '#FFD9A0' : '#FF7A1A')));
    for (let i = 0; i + 2 < pts.length; i += 2) { const a = pts[i], b = pts[i + 2]; k.hold(b.x, b.y, a.x, a.y, Math.max(a.z, b.z) + 0.01, 'plastic').base = 0; }
    const e = pts.at(-1), q = pts[0];
    for (let i = 0; i < 5; i++) deco.push(flatTint(tubeGeo([V(e.x, e.y, e.z), V(e.x + (i - 2) * 0.012, e.y - 0.07, e.z + 0.02), V(e.x + (i - 2) * 0.035, e.y - 0.13 - 0.02 * (i % 2), e.z + 0.02)], [0.008, 0.003], { seg: 4 }), i % 2 ? '#FFD9A0' : '#FF7A1A'));
    bolt(-1.27, 39.45, false); bolt(-0.93, 39.5, false);
    deco.push(flatTint(tubeGeo([V(-1.27, 39.41, front(-1.27, 39.41) + 0.07), V(q.x, q.y + 0.03, q.z + 0.03), V(-0.93, 39.46, front(-0.93, 39.46) + 0.07)], [0.014, 0.014], { seg: 6 }), '#3D5AFE'), flatTint(place(ring(0.04, 0.02), q.x, q.y - 0.02, q.z + 0.02), '#FF7A1A'));
  }

  // =========================================================
  // ALPINE LIFE on the ledges and in the cracks
  // =========================================================
  const on = (L, u, back = 0.4) => { const x = lerp(L.x1, L.x2, u), y = L.f(x), zf = H(x, y - 0.02), zb = H(x, y + 0.04); return { x, y: y - 0.01, z: lerp(zf, zb, back) }; };
  const shelves = lips.filter(L => L.x2 - L.x1 > 0.55 && L.out > 0.13 && Math.abs((L.x1 + L.x2) / 2) < 5.5);
  const PINE = ['#1F5F48', '#2C7A52', '#4A9A5A'], twoTone = (g, a, b) => paint(g, (x, y, z, nx, ny) => (ny > 0.3 ? b : a));

  const cushion = (seed, green, dots, flower) => {
    const r = rng(seed), dome = rough(new THREE.SphereGeometry(0.5, 18, 9, 0, 6.2832, 0, 1.7).scale(1, 0.62, 0.8), { amount: 0.12, size: 0.4, seed, angle: 1.2 }), out = [twoTone(dome, green[0], green[1])];
    const petal = plate(Array.from({ length: 20 }, (_, i) => { const a = i / 20 * 6.283, q = 0.1 * (0.62 + 0.38 * Math.abs(Math.cos(a * 2.5))); return [Math.cos(a) * q, Math.sin(a) * q]; }), 0.016, { bevel: 0 }), eye = new THREE.SphereGeometry(0.022, 6, 4);
    for (let i = 0; i < dots; i++) { const a = r() * 6.283, e = 0.25 + r() * 0.95, n = V(Math.cos(a) * Math.cos(e), Math.sin(e), Math.abs(Math.sin(a)) * Math.cos(e)), o = { rx: -e * 0.8, ry: Math.atan2(n.x, n.z) }; out.push(flatTint(place(petal, n.x * 0.52, n.y * 0.34, n.z * 0.42, o), flower), flatTint(place(eye, n.x * 0.54, n.y * 0.35, n.z * 0.44), '#FFE27A')); }
    return join(out);
  };
  const edelweiss = (() => {
    const out = [], leaf = (len, w, c, a, tip, y) => { const g = plate([[0, 0], [w, len * 0.45], [w * 0.55, len * 0.85], [0, len], [-w * 0.55, len * 0.85], [-w, len * 0.45]].reverse(), 0.012, { bevel: 0 }); g.rotateX(-tip).rotateY(0); return flatTint(place(g, 0, y, 0, { rz: 0 }).applyMatrix4(new THREE.Matrix4().makeRotationZ(a)), c); };
    for (let i = 0; i < 7; i++) out.push(leaf(i % 2 ? 0.17 : 0.145, 0.045, i % 2 ? '#FFFFFF' : '#EEF3EA', i / 7 * 6.283, -0.12, 0));
    out.push(flatTint(new THREE.SphereGeometry(0.045, 9, 6).scale(1, 1, 0.6).translate(0, 0, 0.02), '#F2C94C'));
    const flower = join(out).applyMatrix4(new THREE.Matrix4().makeRotationX(-0.5)).translate(0, 0.2, 0.06);
    return join([flower, flatTint(tubeGeo([V(0, 0, 0), V(0.01, 0.09, 0.01), V(0, 0.2, 0.03)], [0.012, 0.01], { seg: 5 }), '#8FB08A'), ...[-1, 1].map(s => flatTint(place(plate([[0, 0], [0.035, 0.07], [0, 0.17], [-0.035, 0.07]].reverse(), 0.01, { bevel: 0 }), 0, 0.01, 0.01, { rz: s * 0.9, rx: 0.3 }), '#9DBF95'))]);
  })();
  const GRASS = [1, 2, 3].map(s => tuft(s, { blades: 7, height: 0.3, spread: 0.2, width: 0.03, colors: ['#4C8A3E', '#79B24A', '#B4C95A'] }));
  const CUSH = [cushion(3, ['#4F8A3A', '#82B84C'], 8, '#FF7FB2'), cushion(8, ['#3F7F4A', '#66A85A'], 6, '#FFFFFF'), cushion(12, ['#5C8E46', '#93BE58'], 7, '#7B6BFF')];
  const grass = [[], [], []], cush = [[], [], []], stars = [];
  for (const L of shelves) {
    if (L.quiet || L.y > 33 || (L.y > 16.4 && L.y < ROOF0 && rand() < 0.8)) continue;
    const thin = L.y > 24 ? 0.4 : 1, big = L === lips.find(q => q.o.cp === 2);
    for (let i = 0, n = big ? 12 : 3; i < n; i++) {
      if (rand() > 0.62 * thin) continue;
      const u = rand() < 0.5 ? rand() * 0.24 : 1 - rand() * 0.24, p = on(L, big ? rand() : u, 0.5), q = rand();
      if (H(p.x, p.y - 0.03) - H(p.x, p.y + 0.05) < 0.08) continue;
      if (q < 0.5) grass[i % 3].push({ ...p, s: rr(0.5, 0.95), ry: rand() * 6 });
      else if (q < 0.88) cush[Math.floor(rand() * 3)].push({ ...p, s: rr(0.22, 0.4), ry: rr(-0.4, 0.4) });
      else for (let j = 0; j < 2; j++) stars.push({ x: p.x + j * 0.17 - 0.08, y: p.y, z: p.z, s: rr(0.45, 0.75), rz: rr(-0.25, 0.25) });
    }
  }
  for (let y = 9.9; y < 11.8; y += rr(0.45, 1.0)) { const f = crackX(y), z = H(f, y) + 0.1; rand() < 0.6 ? grass[1].push({ x: f, y, z, s: rr(0.5, 0.8), rx: 0.7 }) : cush[1].push({ x: f, y: y - 0.05, z: z - 0.02, s: 0.24, rx: 0.8 }); }
  for (const [x, y] of [[-2.05, LY], [2.3, LY], [-1.72, 11.3], [1.2, PY]]) for (let j = 0; j < 3; j++) stars.push({ x: x + j * 0.16, y, z: H(x + j * 0.16, y - 0.03) - 0.1, s: rr(0.5, 0.78), rz: rr(-0.3, 0.3) });
  grass.forEach((g, i) => scatter(k, GRASS[i], g, { prop: true, shadow: false, sway: (t, it, j) => 0.07 * Math.sin(t * 2.1 + it.x * 2 + j) + 0.2 * gustAt(t) * sm(18, 30, it.y) }));
  cush.forEach((c, i) => scatter(k, CUSH[i], c, { prop: true, shadow: false }));
  scatter(k, edelweiss, stars, { prop: true, shadow: false, sway: (t, it, j) => 0.06 * Math.sin(t * 1.7 + j) });

  // dwarf pines: a twisted stem out of a crack, needles in flat pads
  const pine = seed => {
    const r = rng(seed * 7), s = seed % 2 ? 1 : -1, stem = [V(0, -0.1, -0.15), V(0.05 * s, 0.05, 0.12), V(0.22 * s, 0.12, 0.28), V(0.3 * s, 0.38, 0.26), V(0.16 * s, 0.62, 0.3), V(0.3 * s, 0.86, 0.26)], out = [];
    out.push(paint(tubeGeo(stem, [0.075, 0.025], { seg: 9, noise: 0.35, rand: r }), (x, y, z, nx) => (nx > 0.35 ? '#5B3A2C' : '#8A5F45')));
    for (const [x, y, z, w] of [[0.62 * s, 0.34, 0.34, 0.62], [0.3 * s, 0.98, 0.26, 0.66], [-0.16 * s, 0.68, 0.32, 0.56], [0.66 * s, 0.74, 0.2, 0.44]]) {
      out.push(place(foliage(seed * 5 + Math.round(w * 50), { leaves: 80, size: 0.2, lobes: 7, squash: 0.55, colors: PINE }), x, y, z, { sx: w, sy: w * 0.85, sz: w * 0.8 }));
      out.push(flatTint(tubeGeo([V(0.24 * s, y - 0.2, 0.28), V((x + 0.2 * s) / 2, y - 0.1, z), V(x, y - 0.05, z)], [0.028, 0.014], { seg: 6 }), '#7A5340'));
    }
    return join(out);
  };
  const PINES = [pine(1), pine(2)], pines = [[], []];
  for (const [x, y, s, v] of [[-3.55, 5.2, 1.15, 0], [3.95, 7.45, 1.25, 1], [-3.7, 12.35, 1.2, 0], [2.55, LY - 0.03, 0.8, 1], [3.7, 14.5, 1.0, 1], [-3.35, 19.5, 0.9, 0], [3.35, 1.4, 1.2, 1]]) pines[v].push({ x, y, z: Math.max(H(x, y - 0.04) - 0.3, H(x, y + 0.1)), s, rz: rr(-0.08, 0.08) });
  pines.forEach((p, i) => scatter(k, PINES[i], p, { prop: true, sway: (t, it) => 0.012 * Math.sin(t * 1.3 + it.x) + 0.04 * gustAt(t) * sm(8, 20, it.y) }));

  // icicles under every roof and high ledge
  {
    const ice = [2, 5].map(s => paint(rough(turned([[0, -1], [0.022, -0.8], [0.045, -0.55], [0.06, -0.5], [0.075, -0.22], [0.12, -0.06], [0.14, 0]], 9), { amount: 0.05, size: 0.3, seed: s, angle: 1 }), (x, y, z, nx) => (nx < -0.3 ? '#FFFFFF' : nx > 0.5 ? '#8FC4EE' : P.ice))), items = [[], []];
    const hang = (f, x1, x2, n, big) => { for (let i = 0; i < n; i++) { const x = lerp(x1, x2, (i + rand()) / n), y = f(x), c = Math.sin(i * 1.9 + x1) * 0.5 + 0.5, l = big * (0.25 + 0.75 * c * rand()); items[i % 2].push({ x, y: y + 0.03, z: H(x, y + 0.06) - 0.07, sx: 0.32 + l * 0.35, sy: l, sz: 0.32 + l * 0.35 }); } };
    hang(ROOFS[0].f, -2.9, -1.5, 9, 0.5); hang(ROOFS[0].f, 1.5, 2.4, 6, 0.42); hang(ROOFS[1].f, -0.7, 0.5, 8, 0.5); hang(ROOFS[1].f, 2.0, 3.1, 8, 0.55); hang(ROOFS[2].f, -2.5, -1.6, 6, 0.36); hang(ROOFS[2].f, 0.2, 1.0, 5, 0.32); hang(ROOFS[2].f, 2.2, 3.4, 8, 0.6);
    for (const y of [FLOOR2 - 0.42, GOAL2 - 0.48]) hang(() => y - 0.24, chimX(y) - 0.45, chimX(y) + 0.45, 6, 0.3);
    items.forEach((it, i) => scatter(k, ice[i], it, { prop: true, shadow: false }));
  }

  // a thread of meltwater down the corner on the right: it runs over the rock and falls free below each shoulder
  const fallX = y => 4.35 + 0.28 * jag(y * 0.6, 71) + 0.1 * Math.sin(y * 1.7);
  let fallTex;
  {
    fallTex = canvasTex(128, 512, (g, w, h) => {
      const r = rng(9); g.fillStyle = '#A9DCF7'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 46; i++) { g.fillStyle = r() < 0.62 ? '#FFFFFF' : '#6FB8E6'; const x = r() * w, y = r() * h, l = 50 + r() * 150, q = 3 + r() * 9; for (const d of [-h, 0, h]) { g.beginPath(); g.ellipse(x, y + d, q / 2, l / 2, 0, 0, 7); g.fill(); } }
    }, [1, 1]);
    const p = [], uv = [], ix = [], n = 230; let z = -9;
    for (let i = 0; i <= n; i++) {
      const y = 22.6 * (1 - i / n), w = (0.06 + 0.07 * vnoise(y * 1.3, 4) + 0.08 * (1 - sm(0, 4, y))) * (0.25 + 0.75 * sm(0, 0.12, i / n)), x = fallX(y);
      z = Math.max(z - 0.02, H(x, y), H(x - w * 0.7, y), H(x + w * 0.7, y)) + (i ? 0 : 0.03);
      for (let j = 0; j < 4; j++) { const t = j / 3 * 2 - 1; p.push(x + t * w, y, z + 0.05 - 0.04 * t * t); uv.push(j / 3, y * 0.3); }
      if (i < n) for (let j = 0; j < 3; j++) { const a = i * 4 + j; ix.push(a, a + 4, a + 5, a, a + 5, a + 1); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.computeVertexNormals();
    const m = k.mesh(g, toon('#fff', { map: fallTex })); m.userData.prop = true; m.castShadow = false;
    k.anim(dt => { fallTex.offset.y = (fallTex.offset.y + dt * 0.75) % 1; });
    const spots = [[fallX(0.25), 0.25], [fallX(7.1), 7.15], [fallX(14.6), 14.6]], S = 24, items = Array.from({ length: S }, (_, i) => ({ x: 0, y: -5, z: 0, s: 0.05 + 0.03 * (i % 3), a: i * 2.4, o: spots[i % 3], t: i * 0.37 }));
    for (const it of items) it.z0 = H(it.o[0], it.o[1] - 0.05) + 0.12;
    const mesh = scatter(k, GEO.ico, items, { mat: toon('#F2FBFF'), prop: true, shadow: false }), m4 = new THREE.Matrix4();
    mesh.frustumCulled = false;
    k.anim((dt, t) => { items.forEach((it, i) => { const q = frac(t * 1.1 + it.t), v = 0.35 + 0.1 * (i % 4); mesh.setMatrixAt(i, m4.makeScale(it.s * (1 - q), it.s * (1 - q), it.s * (1 - q)).setPosition(it.o[0] + Math.cos(it.a) * v * q, it.o[1] + 1.5 * q - 2.2 * q * q, it.z0 + Math.abs(Math.sin(it.a)) * v * q)); }); mesh.instanceMatrix.needsUpdate = true; });
  }

  // ---- animals ----
  const eased = (v, to, dt, s) => v + (to - v) * Math.min(1, dt * s);
  const tube = (pts, r, c, o = {}) => { const n = r.length - 1; return paint(tubeGeo(pts.map(p => V(...p)), t => { const q = Math.min(n - 1e-6, t * n), i = Math.floor(q); return lerp(r[i], r[i + 1], sm(0, 1, q - i)); }, { seg: 12, rings: 18, ...o }), typeof c === 'function' ? c : () => c); };
  const ball = (x, y, z, r, c, o = {}) => flatTint(place(new THREE.SphereGeometry(r, 12, 9), x, y, z, o), c);
  { // an ibex on the shoulder to the right: chews, looks round, follows you with its head
    const g = new THREE.Group(), coat = (x, y, z, nx, ny) => (ny < -0.45 ? '#E6D3B4' : ny > 0.75 ? '#6B4A36' : '#A67C58');
    const parts = [tube([[-0.42, 0.62, 0], [-0.3, 0.66, 0], [0, 0.62, 0], [0.28, 0.67, 0], [0.42, 0.7, 0]], [0.09, 0.19, 0.2, 0.2, 0.1], coat), tube([[0.3, 0.7, 0], [0.42, 0.84, 0], [0.5, 1.0, 0]], [0.16, 0.12, 0.085], coat), tube([[-0.44, 0.72, 0], [-0.52, 0.76, 0], [-0.55, 0.7, 0]], [0.035, 0.03, 0.01], '#3E2A20')];
    for (const [x, z, b] of [[0.3, 0.1, 0.05], [0.27, -0.1, 0.02], [-0.3, 0.1, -0.09], [-0.34, -0.1, -0.05]]) parts.push(tube([[x, 0.62, z], [x + b, 0.36, z], [x + b * 0.2, 0.18, z], [x + b * 0.4, 0.02, z]], [0.1, 0.06, 0.035, 0.035], (a, y) => (y < 0.3 ? '#4A3226' : '#A67C58')), ball(x + b * 0.4 + 0.015, 0.025, z, 0.042, '#2B2220', { sx: 1.2, sy: 0.7 }));
    k.mesh(join(parts), paintMat(), g);
    const head = new THREE.Group(); head.position.set(0.5, 1.0, 0); g.add(head);
    const hp = [tube([[-0.05, 0.03, 0], [0.05, 0.05, 0], [0.16, -0.02, 0], [0.24, -0.07, 0]], [0.06, 0.082, 0.055, 0.038], (x, y) => (x > 0.19 ? '#4A3226' : y < -0.06 ? '#E6D3B4' : '#A67C58')), tube([[0.08, -0.05, 0], [0.09, -0.14, 0], [0.07, -0.2, 0]], [0.028, 0.03, 0.005], '#4A3226')];
    for (const s of [-1, 1]) {
      hp.push(paint(tubeGeo([[0.02, 0.1], [0, 0.28], [-0.1, 0.44], [-0.27, 0.52], [-0.44, 0.46]].map(([x, y], i) => V(x, y, s * (0.035 + i * 0.02))), t => (0.036 - 0.026 * t) * (1 + 0.16 * Math.sin(t * 60)), { seg: 8, rings: 60 }), (x, y) => (Math.sin(Math.atan2(y - 0.12, x + 0.3) * 22) > 0.2 ? '#5C4A3E' : '#85705E')));
      hp.push(tube([[-0.02, 0.06, s * 0.06], [-0.05, 0.08, s * 0.13], [-0.06, 0.06, s * 0.18]], [0.02, 0.028, 0.006], '#8A6446'), ball(0.085, 0.055, s * 0.066, 0.016, '#15151A'));
    }
    k.mesh(join(hp), paintMat(), head);
    const x = 4.95, y = lips.find(l => l.y === 21).f(x);
    g.position.set(x, y - 0.02, H(x, y - 0.03) - 0.2); g.rotation.y = Math.PI + 0.45; g.scale.setScalar(0.95); g.userData.prop = true; root.add(g);
    let yaw = 0;
    k.anim((dt, t, rig) => {
      const near = rig && Math.abs(rig.pos.y - 21) < 4;
      yaw = eased(yaw, near ? 0.75 : 0.5 * Math.sign(Math.sin(t * 0.37)) * (Math.sin(t * 0.9) > -0.2 ? 1 : 0), dt, 3);
      head.rotation.set(0, yaw, (near ? 0.05 : -0.16) + 0.025 * Math.sin(t * 6) * (Math.sin(t * 0.7) > 0 ? 1 : 0));
    });
  }
  { // a marmot by the ledge: sits up, whistles and drops into its hole when you come close
    const g = new THREE.Group(), body = new THREE.Group(), L = lips.find(l => l.o.cp === 1), x = -2.62, y = L.f(x), fur = (a, b, c, nx, ny, nz) => (nz > 0.45 && b > 0.05 ? '#E2B983' : b > 0.44 ? '#7A5238' : '#A8764C');
    const parts = [tube([[0, 0, 0], [0, 0.1, 0], [0, 0.24, 0.01], [0, 0.36, 0.02], [0, 0.42, 0.03]], [0.06, 0.135, 0.125, 0.085, 0.05], fur), tube([[0, 0.38, -0.03], [0, 0.45, 0.01], [0, 0.45, 0.09], [0, 0.43, 0.14]], [0.045, 0.082, 0.06, 0.034], fur), ball(0, 0.445, 0.148, 0.018, '#1B1B22'), flatTint(place(block(0.03, 0.03, 0.01, { bevel: 0.003 }), 0, 0.395, 0.135), '#FFFFFF')];
    for (const s of [-1, 1]) parts.push(ball(s * 0.055, 0.475, 0.075, 0.015, '#15151A'), ball(s * 0.07, 0.505, 0.0, 0.024, '#7A5238', { sz: 0.6 }), tube([[s * 0.09, 0.3, 0.05], [s * 0.1, 0.22, 0.12], [s * 0.04, 0.21, 0.15]], [0.035, 0.028, 0.022], '#8E6040'), ball(s * 0.08, 0.02, 0.09, 0.045, '#5E3F2C', { sy: 0.6, sz: 1.5 }));
    parts.push(tube([[0, 0.05, -0.1], [0.12, 0.04, -0.14], [0.24, 0.06, -0.1]], [0.04, 0.045, 0.015], '#5E3F2C'));
    k.mesh(join(parts), paintMat(), body); g.add(body);
    g.position.set(x, y - 0.02, H(x, y - 0.03) - 0.2); g.rotation.y = 0.5; g.scale.setScalar(1.05); g.userData.prop = true; root.add(g);
    let up = 1, was = false;
    k.anim((dt, t, rig) => {
      const near = rig && Math.hypot(rig.pos.x - x, rig.pos.y - y - 0.3) < 1.7;
      if (near && !was) play('whoosh', { vol: 0.25, rate: 3 });
      was = near; up = eased(up, near ? 0 : 1, dt, near ? 12 : 2);
      body.position.y = -0.62 * (1 - up); body.visible = up > 0.05; body.rotation.y = 0.6 * Math.sin(Math.floor(t / 1.9) * 12.9); body.rotation.x = 0.05 * Math.sin(t * 2.2);
    });
  }

  // ---- the summit: a cairn, an old axe, prayer flags in the wind ----
  const sz = H(0, TOPY + 0.05), pole = V(-0.55, TOPY - 0.1, sz - 0.12), STONE = [1, 4, 6].map(s => rock(s, { detail: 3, flat: 5, lump: 0.25, angle: 0.9 }));
  { let y = TOPY + 0.05; for (let i = 0; i < 6; i++) { const w = 0.5 - i * 0.06, h = 0.2 - i * 0.012; deco.push(tint(place(STONE[i % 3], 0.58 + rr(-0.03, 0.03), y + h * 0.42, sz - 0.18, { sx: w * 1.15, sy: h * 1.5, sz: w, ry: rand() * 6, rz: rr(-0.08, 0.08) }), ['#A7A6AE', '#C2BFC2', '#908F9C'][i % 3])); y += h * 0.82; } }
  deco.push(paint(tubeGeo([pole, V(-0.54, TOPY + 0.7, pole.z), V(-0.57, TOPY + 1.55, pole.z)], [0.028, 0.02], { seg: 7 }), (x, y) => (frac(y * 2) < 0.12 ? '#E8E2D4' : '#8A5F45')));
  deco.push(flatTint(tubeGeo([V(1.02, TOPY - 0.35, sz + 0.02), V(1.1, TOPY + 0.28, sz - 0.05)], [0.018, 0.02], { seg: 7 }), '#C98A4A'), tint(place(plate([[-0.22, -0.05], [-0.1, 0.02], [0.02, 0.035], [0.1, 0.03], [0.16, 0.055], [0.16, -0.01], [0.08, -0.015], [-0.02, -0.02], [-0.12, -0.03]].reverse(), 0.024, { bevel: 0.005 }), 1.1, TOPY + 0.3, sz - 0.05, { rz: -0.1 }), '#C9D0DA'));
  {
    const COL = ['#3D7BFF', '#FFFFFF', '#FF4D5E', '#2FBF71', '#FFD23F'], strings = [[V(-0.57, TOPY + 1.5, pole.z), V(-2.9, 38.3, H(-2.6, 38.2) + 0.5)], [V(-0.57, TOPY + 1.5, pole.z), V(3.1, 37.9, H(2.8, 37.8) + 0.5)]], hangs = [];
    const cloth = crease(plate([[-0.105, 0], [0.105, 0], [0.11, -0.14], [0.1, -0.26], [0.05, -0.245], [0, -0.265], [-0.05, -0.245], [-0.1, -0.26], [-0.11, -0.14]].reverse(), 0.01, { bevel: 0 }), 0.6);
    strings.forEach(([a, b], s) => {
      const at = t => V(lerp(a.x, b.x, t), lerp(a.y, b.y, t) - 0.75 * 4 * t * (1 - t) * 0.6, lerp(a.z, b.z, t) + 1.1 * Math.sin(Math.PI * t)), n = s ? 15 : 11;
      deco.push(flatTint(tubeGeo(Array.from({ length: 9 }, (_, i) => at(i / 8)), [0.008, 0.008], { seg: 5 }), '#F2EBDC'));
      for (let i = 0; i < n; i++) { const t = (i + 0.7) / (n + 0.4), p = at(t), q = at(t + 0.02); hangs.push({ x: p.x, y: p.y, z: p.z, rz: Math.atan2(q.y - p.y, q.x - p.x) * 0.8, color: COL[i % 5] }); }
    });
    const m = scatter(k, flatTint(cloth, '#fff'), hangs, { prop: true, shadow: false }), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), one = V(1, 1, 1), at = V(0, 0, 0);
    k.anim((dt, t, rig) => { if (rig && rig.pos.y < 26) return; const g = gustAt(t); hangs.forEach((h, i) => m.setMatrixAt(i, M.compose(at.set(h.x, h.y, h.z), Q.setFromEuler(E.set(0.15 + (0.35 + g * 0.8) * (0.5 + 0.5 * Math.sin(t * (3.2 + g * 6) - i * 0.9)), 0.35 * Math.sin(t * 2.3 - i * 0.7), h.rz + 0.1 * Math.sin(t * 3 - i))), one))); m.instanceMatrix.needsUpdate = true; });
  }
  // the summit pennant: strips hinged one after the other
  const flag = new THREE.Group(), strips = []; flag.position.set(-0.57, TOPY + 1.38, pole.z); flag.userData.prop = true; root.add(flag);
  { const mat = toon('#FF7A1A'); let at = flag; for (let i = 0; i < 6; i++) { const g = new THREE.Group(), h = 0.32 - i * 0.045; if (i) g.position.x = 0.115; at.add(g); const m = k.mesh(plate([[0, -h / 2], [0.12, -(h - 0.045) / 2], [0.12, (h - 0.045) / 2], [0, h / 2]], 0.012, { bevel: 0 }), mat, g); m.castShadow = false; strips.push(g); at = g; } }

  // =========================================================
  // THE FOOT: meadow, scree, base camp
  // =========================================================
  const groundH = (x, z) => {
    const a = Math.hypot(x, z - 2), lump = (Math.sin(x * 0.7) * Math.cos(z * 0.9) + Math.sin(x * 1.9 + z * 1.3) * 0.45) * 0.1 * sm(2.2, 6, Math.hypot(x, z - 1));
    return lump + Math.max(0, 1 - z / 3.2) ** 1.5 * 0.4 * sm(1.8, 4.5, Math.abs(x)) * (1 - sm(8, 11, a)) - 17 * sm(11, 62, a) + (3.2 * (fbm(x * 0.06 + 3, z * 0.06) - 0.5) + 9 * (fbm(x * 0.02 + 9, z * 0.02) - 0.45)) * sm(12, 40, a);
  };
  const riverX = z => -26 + 9 * Math.sin(z * 0.05) + 4 * Math.sin(z * 0.13 + 2);
  const wood = (x, z) => fbm(x * 0.045 + 31, z * 0.045 + 8) + 0.12 * sm(20, 70, Math.hypot(x, z));
  {
    const NX = 170, NZ = 130, p = [], c = [], ix = [], warp = u => 150 * (0.1 * u + 0.9 * u ** 3), pal = ['#8DBF5E', '#A5CE69', '#79AE57', '#4E8A5C', '#3F7A55', '#7CC4EA', '#B9B2A6', '#CFC8BA'].map(q => new THREE.Color(q));
    for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++) {
      const x = warp(i / NX * 2 - 1), v = j / NZ, z = 13 - 175 * (0.16 * v + 0.84 * v ** 2.4), d = Math.hypot(x, z - 2), river = Math.abs(x - riverX(z)) < 1.6 && d > 24, w = wood(x, z), n = fbm(x * 0.5, z * 0.5);
      p.push(x, groundH(x, z) - (river ? 0.5 : 0) - 0.01, z);
      const q = river ? pal[5] : z < 2.6 + 1.6 * (n - 0.5) && z > -4 && Math.abs(x) < 12 ? pal[n > 0.52 ? 6 : 7] : d > 18 && w > 0.56 ? pal[w > 0.62 ? 4 : 3] : pal[n > 0.56 ? 1 : n > 0.44 ? 0 : 2];
      c.push(q.r, q.g, q.b);
      if (j < NZ && i < NX) { const a = j * (NX + 1) + i, b = a + NX + 1; ix.push(a, a + 1, b + 1, a, b + 1, b); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setIndex(ix); g.computeVertexNormals();
    const m = k.mesh(g, paintMat()); m.castShadow = false;
  }
  const tr = rng(77), tt = (a, b) => a + tr() * (b - a);
  { // fallen blocks and scree
    const big = [[], [], []], small = [[], [], []], tone = ['#B9B2A6', '#A39C92', '#CDC5B6'];
    for (const [x, z, s] of [[-2.55, 1.25, 1.5], [-3.9, 1.7, 2.1], [2.75, 1.2, 1.35], [4.0, 2.1, 1.9], [-5.6, 2.6, 1.6], [5.9, 1.6, 2.3], [-1.75, 1.05, 0.62], [1.95, 0.95, 0.55], [7.6, 3.4, 1.2], [-7.4, 1.4, 2.4]]) big[Math.floor(tr() * 3)].push({ x, y: groundH(x, z) + s * 0.2, z, sx: s * 1.15, sy: s * 0.72, sz: s * 0.9, ry: tr() * 6, rz: tt(-0.15, 0.15), color: tone[Math.floor(tr() * 3)] });
    for (let i = 0; i < 90; i++) { const x = tt(-8, 8), z = 0.5 + tr() ** 1.6 * 4, s = 0.07 + tr() ** 2.5 * 0.4; if (Math.abs(x) < 1.3 && z < 1.4) continue; small[i % 3].push({ x, y: groundH(x, z) + s * 0.18, z, sx: s * 1.2, sy: s * 0.7, sz: s, ry: tr() * 6, rz: tt(-0.2, 0.2), color: tone[i % 3] }); }
    const BIG = [2, 7, 11].map(s => weather(rock(s, { detail: 12, flat: 9, angle: 0.4 }), '#fff', { growth: '#9CC36A', amount: 0.36, blotch: 0.05, size: 0.45, seed: s }));
    big.forEach((b, i) => scatter(k, BIG[i], b)); small.forEach((b, i) => scatter(k, STONE[i], b));
    const g3 = [[], [], []], fl = [[], []];
    for (let i = 0; i < 130; i++) { const x = tt(-9, 9), z = tt(2.2, 8.5); g3[i % 3].push({ x, y: groundH(x, z) - 0.01, z, s: tt(0.6, 1.25), ry: tr() * 6 }); }
    for (const [x, z] of [[-1.7, 1.3], [-3.0, 2.1], [2.2, 1.6], [3.2, 2.3], [-4.8, 2.0], [5.0, 2.9], [1.5, 2.2]]) for (let j = 0; j < 4; j++) { g3[j % 3].push({ x: x + tt(-0.3, 0.3), y: groundH(x, z) - 0.01, z: z + tt(-0.2, 0.2), s: tt(0.7, 1.1), ry: tr() * 6 }); if (j < 2) fl[j].push({ x: x + tt(-0.5, 0.5), y: groundH(x, z), z: z + tt(0, 0.4), s: tt(0.3, 0.5) }); }
    g3.forEach((g, i) => scatter(k, GRASS[i], g, { prop: true, shadow: false, sway: (t, it, j) => 0.07 * Math.sin(t * 1.9 + it.x * 1.3 + j * 0.2) }));
    fl.forEach((g, i) => scatter(k, CUSH[i * 2], g, { prop: true, shadow: false }));
    scatter(k, PINES[0], [{ x: -6.3, y: groundH(-6.3, 3.4), z: 3.4, s: 1.7 }, { x: 6.9, y: groundH(6.9, 2.6), z: 2.6, s: 1.5, ry: 2 }], { prop: true });
  }
  { // base camp: a dome tent, a pack, the rope
    const NU = 24, NV = 10, p = [], c = [], ix = [], col = ['#FF7A1A', '#FFA63D', '#FFF1D6'].map(q => new THREE.Color(q)), tx = -4.55, tz = 3.35, ty = groundH(tx, tz) - 0.03;
    for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) { const a = i / NU * 6.2832, e = j / NV * 1.5708, seam = 1 - 0.09 * Math.abs(Math.cos(a * 2)) ** 0.5 * Math.cos(e), q = Math.max(0, Math.cos(e)) ** 0.72; p.push(Math.cos(a) * q * seam * 1.05, Math.sin(e) ** 0.9 * 0.98, Math.sin(a) * q * seam * 0.85); const r = col[j < 2 ? 2 : Math.floor(i / 6 + 0.5) % 2]; c.push(r.r, r.g, r.b); if (i < NU && j < NV) { const s = j * (NU + 1) + i, b = s + NU + 1; ix.push(s, b, b + 1, s, b + 1, s + 1); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setIndex(ix);
    const skin = (a, e, o) => { const q = Math.cos(e) ** 0.72 * (1 - 0.09 * Math.abs(Math.cos(a * 2)) ** 0.5 * Math.cos(e)) + o; return [Math.cos(a) * q * 1.05, Math.sin(e) ** 0.9 * 0.98 + o, Math.sin(a) * q * 0.85]; };
    const dp = [], arch = i => { const u = i / 14 * 2 - 1; return [1.1 - u * 0.42, 0.95 * Math.sqrt(1 - u * u) + 0.02]; };
    for (let i = 0; i < 14; i++) for (let j = 0; j < 6; j++) { const [a0, h0] = arch(i), [a1, h1] = arch(i + 1), q = (a, h, v) => skin(a, 0.02 + h * v / 6, 0.035), A = q(a0, h0, j), B = q(a1, h1, j), C = q(a1, h1, j + 1), D = q(a0, h0, j + 1); dp.push(...A, ...B, ...C, ...A, ...C, ...D); }
    const door = new THREE.BufferGeometry(); door.setAttribute('position', new THREE.Float32BufferAttribute(dp, 3));
    deco.push(place(crease(g, 0.5), tx, ty, tz, { ry: 0.3 }), place(flatTint(crease(door, 1), '#5A3A4A'), tx, ty, tz, { ry: 0.3 }));
    for (const s of [0.25, 1.82]) deco.push(flatTint(tubeGeo(Array.from({ length: 11 }, (_, i) => { const a = i / 10 * Math.PI, b = s + 0.29; return V(tx + Math.cos(b) * Math.cos(a) * 1.06, ty + Math.sin(a) ** 0.9 * 1.02, tz + Math.sin(b) * Math.cos(a) * 0.88); }), [0.014, 0.014], { seg: 5 }), '#3A3C4C'));
    const bx = -3.1, bz = 3.2, by = groundH(bx, bz);
    deco.push(tint(place(rough(block(0.36, 0.5, 0.24, { bevel: 0.09, wear: 0.02, cell: 0.1 }), { amount: 0.03, size: 0.2, angle: 1 }), bx, by + 0.25, bz, { rx: -0.15, ry: 0.4 }), '#2F6FD6'), tint(place(block(0.38, 0.13, 0.27, { bevel: 0.05 }), bx, by + 0.53, bz - 0.04, { rx: -0.15, ry: 0.4 }), '#1E4FA8'), tint(place(block(0.24, 0.2, 0.09, { bevel: 0.04 }), bx + 0.06, by + 0.19, bz + 0.16, { rx: -0.15, ry: 0.4 }), '#4B8AF0'), flatTint(place(new THREE.CapsuleGeometry(0.075, 0.34, 4, 10), bx, by + 0.66, bz - 0.05, { rz: Math.PI / 2, ry: 0.4 }), '#FFD23F'));
    const coil = []; for (let i = 0; i <= 90; i++) { const a = i / 90 * 6.283 * 6; coil.push(V(-2.35 + Math.cos(a) * (0.17 + 0.03 * Math.sin(i)), groundH(-2.35, 2.9) + 0.03 + 0.05 * Math.sin(a * 0.5) ** 2 + i * 0.0007, 2.9 + Math.sin(a) * (0.17 + 0.02 * Math.cos(i * 1.3)))); }
    deco.push(flatTint(tubeGeo(coil, [0.017, 0.017], { seg: 5 }), '#FF4D6D'));
  }

  // =========================================================
  // THE VALLEY AND THE RANGES
  // =========================================================
  { // firs in two woods, a hut by the river
    const HUT_ROOF = plate([[-1.35, 0], [1.35, 0], [0, 0.95]], 1.9, { bevel: 0.04 }).rotateY(Math.PI / 2);
    const tiers = 5, p = [], c = [], N = 14, dark = new THREE.Color('#2B6B52'), lit = new THREE.Color('#4A9A62');
    for (let t = 0; t < tiers; t++) { const y0 = 0.14 + t * 0.165, y1 = y0 + 0.3 - t * 0.012, r = 0.27 * (1 - t / (tiers + 0.7)); for (let i = 0; i < N; i++) { const q = j => { const a = (j + t * 0.5) / N * 6.283, s = r * (j % 2 ? 0.72 : 1.05); return [Math.cos(a) * s, y0 - (j % 2 ? 0 : 0.035), Math.sin(a) * s]; }, A = q(i), B = q(i + 1); p.push(0, y1, 0, ...B, ...A); const k2 = i % 2 ? dark : lit; for (let j = 0; j < 3; j++) c.push(k2.r, k2.g, k2.b); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.computeVertexNormals();
    const fir = join([crease(g, 1.2), flatTint(new THREE.CylinderGeometry(0.03, 0.045, 0.2, 6).translate(0, 0.08, 0), '#6E4426')]), items = [];
    for (let i = 0; i < 2600 && items.length < 300; i++) { const a = tr() * 6.283, d = 15 + tr() * 62, x = Math.cos(a) * d, z = -Math.abs(Math.sin(a)) * d + 4; if (Math.abs(x) < 9 || wood(x, z) < 0.55 || Math.abs(x - riverX(z)) < 3) continue; const s = tt(2.2, 4); items.push({ x, y: groundH(x, z) - 0.1, z, sx: s * tt(0.9, 1.2), sy: s, sz: s, ry: tr() * 6, color: ['#FFFFFF', '#D8EFE2', '#E9F5C9'][i % 3] }); }
    scatter(k, fir, items, { prop: true, shadow: false });
    for (const [x, z, s] of [[-19, -20, 1.6], [-22.5, -24, 1.25], [21, -26, 1.5]]) { const y = groundH(x, z); deco.push(tint(place(block(2.2, 1.1, 1.6, { bevel: 0.05 }), x, y + 0.5 * s, z, { s, ry: 0.5 }), '#9A6A48'), tint(place(HUT_ROOF, x, y + 1.05 * s, z, { s, ry: 0.5 }), '#D9534A')); }
  }
  { // ranges, each paler than the one before it
    const haze = new THREE.Color('#BFD9F2'), tri3 = (P3, C3, a, b, c, col) => { P3.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) C3.push(col.r, col.g, col.b); };
    [[-78, 32, 52, '#3F5C93', '#6F8DC0', 0.12, 5], [-120, 62, 84, '#4C69A6', '#829DCF', 0.36, 17], [-168, 96, 120, '#627EB8', '#98B1DE', 0.58, 29]].forEach(([z0, top, step, dark, lit, fade, seed]) => {
      const P3 = [], C3 = [], N = 120, R = 15, W = Math.abs(z0) * 1.25, cols = [dark, lit, '#D3E3F8', '#FFFFFF'].map(q => new THREE.Color(q).lerp(haze, fade));
      const crest = x => -20 + (top + 20) * (0.5 + 0.5 * (0.5 + 0.5 * jag(x / step * 2.1 + seed * 0.37, seed))) + step * 0.05 * jag(x / step * 7, seed + 4) + step * 0.018 * jag(x / step * 21, seed + 1);
      const at = (i, j) => { const x = -W + 2 * W * i / N, v = j / R, c = crest(x), s = 1 - v, off = Math.min(s * 5, 1) * (step * 0.05 * jag(i * 0.13 + v * 3, seed + 2) + step * 0.02 * (hash(i, j + seed) - 0.5)); return [x + off, lerp(-22, c, v) + Math.min(s * 5, 1) * step * 0.02 * (hash(i + 7, j + seed) - 0.5), z0 + s * 16 + 5 * s * jag(i * 0.37 + v, seed + 3)]; };
      for (let j = 0; j < R; j++) for (let i = 0; i < N; i++) {
        const a = at(i, j), b = at(i + 1, j), c = at(i + 1, j + 1), d = at(i, j + 1);
        for (const [q, w, e] of [[a, b, c], [a, c, d]]) {
          const mx = (q[0] + w[0] + e[0]) / 3, my = (q[1] + w[1] + e[1]) / 3, up = my > top * 0.52 - 6 + step * 0.13 * (jag(mx / step * 9, seed + 6) + 0.6 * jag(mx / step * 31, seed + 7)), sun = crest(mx + step * 0.05 + (1 - (my + 22) / (top + 22)) * step * 0.12 * jag(j * 0.5, seed)) > crest(mx - step * 0.02) + step * 0.02 * (hash(i, j) - 0.5);
          tri3(P3, C3, q, w, e, cols[(up ? 2 : 0) + (sun ? 1 : 0)]);
        }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P3, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(P3.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C3, 3));
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false })); m.userData.prop = true; root.add(m);
    });
  }
  { // morning sky: pale at the rim, deep overhead
    const g = new THREE.SphereGeometry(330, 32, 24), rim = new THREE.Color('#FFEBD0'), mid = new THREE.Color('#BFE0F7'), top = new THREE.Color('#5FA8E6');
    paint(g, (x, y) => { const v = y / 330; return tmpC.copy(rim).lerp(mid, sm(-0.02, 0.16, v)).lerp(top, sm(0.16, 0.7, v)); });
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })); m.renderOrder = -1; m.userData.prop = true; root.add(m);
    const s = new THREE.Mesh(new THREE.CircleGeometry(11, 48), new THREE.MeshBasicMaterial({ color: '#FFF9E4', fog: false })); s.position.set(-120, 96, -230); s.lookAt(0, 20, 0); s.userData.prop = true; root.add(s);
  }
  { // clouds: flat below, heaped above; some drift past close behind the mountain
    const puff = seed => { const r = rng(seed), out = []; let x = -2.2; for (let i = 0; i < 6; i++) { const s = 0.7 + 0.9 * Math.sin((i + 0.7) / 6.2 * Math.PI) + r() * 0.3; out.push([x, s]); x += s * 0.75; }
      const g = new THREE.IcosahedronGeometry(1, 16), p = g.attributes.position, v = V(0, 0, 0);
      for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize(); let best = 0; for (const [cx, s] of out) { const c = V((cx + 0.2) * 0.62, 0.18 * s, 0.12 * Math.sin(cx * 3)), b = v.dot(c), q = b * b - c.lengthSq() + (s * 0.62) ** 2; if (q > 0) best = Math.max(best, b + Math.sqrt(q)); } if (!best) best = 0.5; p.setXYZ(i, v.x * best, Math.max(-0.12, v.y * best), v.z * best); }
      return paint(crease(g, 0.6), (a, b, c, nx, ny) => (ny < -0.2 || b < 0.02 ? '#C6D8F2' : '#FFFFFF')); };
    const shapes = [puff(3), puff(9)], items = [[], []];
    for (let i = 0; i < 16; i++) { const near = i < 5, z = near ? tt(-20, -12) : tt(-105, -45), s = near ? tt(0.9, 1.5) : tt(3, 6.5); items[i % 2].push({ x: tt(-1, 1) * (near ? 22 : 80), y: near ? 9 + i * 7 + tt(-1, 1) : tt(9, 62), z, sx: s * 1.35, sy: s * 0.8, sz: s, v: near ? 0.35 : 0.8, w: near ? 24 : 95 }); }
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), A = V(0, 0, 0), Z = V(1, 1, 1);
    items.forEach((it, n) => { const m = scatter(k, shapes[n], it, { mat: new THREE.MeshToonMaterial({ color: '#fff', vertexColors: true, gradientMap: rockMat.gradientMap, fog: false }), prop: true, shadow: false }); m.receiveShadow = false; m.frustumCulled = false; k.anim(dt => { it.forEach((c, i) => { c.x += dt * c.v; if (c.x > c.w) c.x = -c.w; m.setMatrixAt(i, M.compose(A.set(c.x, c.y, c.z), Q, Z.set(c.sx, c.sy, c.sz))); }); m.instanceMatrix.needsUpdate = true; }); });
  }

  for (const m of k.movers) m.batch.build();
  B.build();
  k.mesh(join(solid), paintMat());
  k.mesh(join(deco), paintMat()).userData.prop = true;
  {
    const g = new THREE.BufferGeometry();
    for (const [n, a] of [['position', marks.p], ['normal', marks.n], ['color', marks.c]]) g.setAttribute(n, new THREE.Float32BufferAttribute(a, 3));
    const m = k.mesh(g, paintMat({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); m.castShadow = false; m.userData.prop = true;
  }
  // =========================================================
  // EVENTS
  // =========================================================
  let climber = null;
  k.anim((dt, t, rig) => { climber = rig; });

  // pebbles and dust that bounce down the face after slips, crumbles and crunchy grabs
  const N = 90, pebs = [], pm = new THREE.InstancedMesh(GEO.dodo, toon(), N);
  pm.frustumCulled = false; root.add(pm);
  const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), e4 = new THREE.Euler(), s4 = new THREE.Vector3();
  for (let i = 0; i < N; i++) { pebs.push({ life: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), s: 0, r: 0, g: 9.8, dust: false }); pm.setColorAt(i, _c.set(P.granite)); pm.setMatrixAt(i, m4.makeScale(0, 0, 0)); }
  let pi = 0;
  function trickle(x, y, z, n, kind = 'rock') {
    for (let j = 0; j < n; j++) {
      const q = pebs[pi], dust = kind !== 'rock' && j % 2 === 0;
      q.life = dust ? 0.7 + Math.random() * 0.4 : 1.2 + Math.random() * 0.8;
      q.dust = dust; q.g = dust ? 1.2 : 9.8;
      q.p.set(x + (Math.random() - 0.5) * 0.25, y + (Math.random() - 0.3) * 0.1, z + 0.04);
      q.v.set((Math.random() - 0.5) * 0.9, Math.random() * (dust ? 0.4 : 0.8), 0.15 + Math.random() * 0.5);
      q.s = dust ? 0.05 + Math.random() * 0.05 : 0.025 + Math.random() * 0.05;
      q.r = Math.random() * 6;
      pm.setColorAt(pi, kind === "snow" ? _c.set(P.snow) : dust ? _c.set("#E6DED2") : rockColor(x, y, tmpC).offsetHSL(0, 0, -0.1));
      pi = (pi + 1) % N;
    }
    pm.instanceColor.needsUpdate = true;
  }
  k.anim(dt => {
    pebs.forEach((q, i) => {
      if (q.life <= 0) return;
      q.life -= dt;
      q.v.y -= q.g * dt;
      q.p.addScaledVector(q.v, dt);
      const fz = front(q.p.x, q.p.y) + q.s;
      if (q.p.z < fz) { q.p.z = fz; q.v.z = Math.abs(q.v.z) * 0.5 + 0.1; q.v.y *= 0.7; if (!q.dust && Math.random() < 0.05) play('stone', { vol: 0.05, rate: 2.2 }); }
      q.r += dt * 8;
      const s = q.life <= 0 || q.p.y < 0 ? 0 : q.dust ? q.s * (1.6 - q.life) : q.s;
      if (q.p.y < 0) q.life = 0;
      pm.setMatrixAt(i, m4.compose(q.p, q4.setFromEuler(e4.set(q.r, q.r * 0.7, 0)), s4.setScalar(s)));
    });
    pm.instanceMatrix.needsUpdate = true;
  });

  // loose rock and old gear
  const crumble = k.onEvent.crumble, touch = k.onEvent.touch;
  k.onEvent.crumble = e => {
    const h = k.holds[e.id], c = k.holdPoint(h, 0.5);
    crumble(e);
    trickle(c.x, c.y, c.z, h.gear ? 4 : 12, h.gear ? 'rock' : 'dust');
    if (h.gear) { play('metal', { vol: 0.9, rate: 1.7 }); e.say = 'PING!'; }
  };
  k.onEvent.touch = e => {
    touch(e);
    const h = k.holds[e.id];
    play(h.gear ? 'metal' : 'crumble', { vol: 0.35, rate: h.gear ? 0.45 : 1.8 });
  };
  let creak = 0;
  k.anim(dt => {
    for (const h of flakes) if (h.timer > 0 && h.alive && Math.random() < dt * 6) { const c = k.holdPoint(h, Math.random()); trickle(c.x, c.y - 0.08, c.z, 1, 'dust'); }
    const g = k.holds.find(h => h.gear);
    if (g.timer > 0 && g.alive && (creak -= dt) < 0) { creak = 0.4; play('metal', { vol: 0.3, rate: 0.4 + Math.random() * 0.1 }); }
  });
  k.onEvent.grab = e => {
    const h = k.holds[e.id];
    if (h?.crumbly) { trickle(e.x, e.y, e.z, 5, 'dust'); play('crumble', { vol: 0.22, rate: 1.9 }); }
    else if (h?.snowy) trickle(e.x, e.y + 0.03, e.z, 4, 'snow');
  };
  for (const type of ['slip', 'fail']) k.onEvent[type] = e => {
    const l = climber?.limbs[e.i];
    if (l) trickle(l.end.x, l.end.y, l.endZ ?? climber.z, 8, 'dust');
  };

  // alpine choughs on the ledges
  const spots = [];
  for (const L of [...lips].sort((a, b) => a.y - b.y)) {
    if (L.y < 2 || L.x2 - L.x1 < 0.5 || (spots.length && L.y - spots.at(-1)[1] < 3.4)) continue;
    const x = spots.length % 2 ? L.x1 + 0.3 : L.x2 - 0.3, y = L.f(x);
    if (Math.abs(x) < halfW(y) + 0.6 && Math.abs(L.f(x + 0.1) - y) < 0.04) spots.push([x, y, H(x, y - 0.02) - 0.05]);
  }
  flock(k, spots, { color: '#26262C', wing: '#1A1A20', size: 0.95 });

  // water seeping off the roof lip and out of the crack
  const drips = [[-1.8, RY - 0.62], [-0.4, RY - 0.62], [0.9, RY - 0.62], [2.0, RY - 0.62], [CX, 13.0]].map(([x, y], i) => {
    const m = new THREE.Mesh(GEO.sph, toon(P.ice));
    m.position.set(x, y, (y > 20 ? front(x, RY - 0.3) - 0.1 : front(x, y)));
    root.add(m);
    return { m, x, y, z: m.position.z, t: -i * 0.7, vy: 0 };
  });
  k.anim(dt => {
    for (const d of drips) {
      d.t += dt;
      if (d.t < 1.8) { const s = 0.02 + 0.04 * Math.max(0, d.t / 1.8); d.m.scale.set(s, s * 1.3, s); d.m.position.set(d.x, d.y - s * 0.6, d.z); d.vy = 0; continue; }
      d.vy -= 9.8 * dt;
      d.m.position.y += d.vy * dt;
      d.m.scale.set(0.035, 0.07, 0.035);
      if (d.m.position.y < d.y - 6 || d.m.position.z < front(d.x, d.m.position.y)) d.t = -Math.random() * 2;
    }
  });

  // wind higher up: gusts tug at every hold above the roof, spindrift blows across, the flag snaps
  let lastGust = 0;
  k.tickers.push((dt, host, rig) => {
    const g = gustAt(k.time);
    if (host && rig && rig.pos.y > 27 && g > 0.05 && lastGust <= 0.05) k.emit({ type: 'gust', say: 'GUST!' });
    lastGust = g;
    for (const h of k.holds) h.strain = (h.base ?? 0) + (h.ay > 28 ? 0.4 * g * sm(28, 36, h.ay) : 0);
  });
  k.onEvent.gust = () => {
    const c = climber;
    if (c) for (let i = 0; i < 3; i++) trickle(c.pos.x + (Math.random() - 0.5) * 2, c.pos.y + 1 + Math.random(), front(c.pos.x, c.pos.y + 1) + 0.1, 3, 'snow');
  };
  drift(k, { count: 70, colors: ['#FFFFFF', '#E8F4FF', '#DDEBF5'], area: [-9, 9, 27, 46], size: 0.07, fall: 0.6, wind: t => 0.1 + gustAt(t) * 1.4 });
  k.anim((dt, t) => { const g = gustAt(t); strips.forEach((s, i) => { s.rotation.y = (i ? 0.32 : 0.2) * (1 + 0.5 * g) * Math.sin(t * (4 + g * 7) - i * 0.95); }); flag.rotation.z = -0.35 + 0.35 * g; });
  let wind = null;
  k.anim((dt, t, rig) => {
    const a = audioOut();
    if (!a) return;
    wind ??= makeWind(a.ctx, a.master, 0.36);
    const y = rig ? rig.pos.y : 8;
    wind.update(dt, gustAt(t) * sm(18, 30, y), THREE.MathUtils.clamp((y - 6) / 32, 0, 1), 0);
  });
  const dispose = k.dispose;
  k.dispose = () => { wind?.stop(); dispose(); };

  // rockfall from the rotten band and the ridge
  const FALLING = weather(rock(5, { detail: 3, flat: 7, angle: 0.35 }), '#9A948F');
  dropper(k, {
    every: 18,
    spots: () => [[-1.6, 19.6], [1.2, 21.2], [0.3, 22.6], [-0.5, 29.5], [0.4, 31.8], [-0.2, 35.2], [0.3, 37.6]].map(([x, y]) => [x, y, front(x, y) + 0.3]),
    make: () => { const g = new THREE.Group(); k.mesh(FALLING, paintMat(), g).scale.set(0.3, 0.22, 0.25); return g; },
    sound: ['crumble', 1.2],
  });
  const drop = k.onEvent.drop;
  k.onEvent.drop = e => { drop(e); e.say = 'ROCK!'; trickle(e.x, e.y, e.z - 0.2, 6, 'dust'); };

  return Object.assign(k, {
    name: 'MOUNTAIN',
    checkpoints: [
      { name: 'BASE', y: 0, grips: [null, null, [0.22, 0], [-0.22, 0]] },
      { name: 'HEADWALL', y: PY, grips: [[-0.06, 13.42], [0.14, 13.42], [0.3, PY], [-0.3, PY]] },
      { name: 'LEDGE', y: LY, grips: [[-0.35, LY + 1.0], [0.35, LY + 1.0], [0.3, LY], [-0.3, LY]] },
      { name: 'ROOF', y: RY, grips: [[-0.35, RY + 1.0], [0.35, RY + 1.0], [0.3, RY], [-0.3, RY]] },
    ],
    sections: [
      { name: 'BOULDERS', y: 0 }, { name: 'SLAB', y: 2.6 }, { name: 'CRACK', y: 9.6 }, { name: 'HEADWALL', y: PY }, { name: 'LEDGE', y: 15.2 },
      { name: 'ROTTEN BAND', y: 16.8 }, { name: 'ROOF', y: ROOF0 }, { name: 'CHIMNEY', y: 28.4 }, { name: 'ARETE', y: 34.2 }, { name: 'SUMMIT', y: 39.2 },
    ],
    finish, top: TOPY + 1, bounds: [-4, 4],
    sunOffset: [-13, 8.5, 7.2], camFar: 480, fog: new THREE.Fog('#BFD9F2', 24, 190),
    lights: { ambient: ['#C2D0FF', 1.12], sun: ['#FFEBCB', 3.0] },
  });
}
