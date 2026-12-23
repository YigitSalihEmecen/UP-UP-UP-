import * as THREE from 'three';
import { makeKit, toon, canvasTex, rng, FONT, flock, drift, dropper } from '../kit.js';
import { noise, fbm, crease, rough, block, rock, turned, plate, tuft, paint, weather, join, place, paintMat, scatter } from '../shape.js';
import { tweet, hoot, chitter, audioOut } from '../audio.js';
import { makeWind } from '../wind.js';

const C = {
  bark: '#9C6A43', barkDark: '#54321E', barkLit: '#BC8550', heart: '#3A2314', sap: '#E2BC8C', moss: ['#6F9A3C', '#93B646'],
  leaf: ['#2C7F55', '#439D55', '#74BC55', '#B4D25C'], turn: ['#E9B044', '#E07F3A'], wood: '#C99A62', woodDark: '#94653A', grey: '#A89A86',
  roof: '#D94B3A', teal: '#4FA7A0', cream: '#FFF1D2', rope: '#DDBE85', iron: '#5B6470', grass: ['#5FA447', '#86C04E', '#B5D65F'],
  sky: '#FFE0B0', hill: ['#C3CF86', '#C9A9C4', '#E8AE8C'],
};
const { lerp, clamp, smoothstep } = THREE.MathUtils, sm = (a, b, y) => smoothstep(y, a, b);
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), K = c => new THREE.Color(c), TAU = Math.PI * 2;

// deterministic wind: a gentle sway plus a gust every 18 s
const GUST_EVERY = 18, GUST_AT = 12, GUST_LEN = 4.5;
export const gustAt = t => { const p = ((t % GUST_EVERY) + GUST_EVERY) % GUST_EVERY - GUST_AT; return p > 0 && p < GUST_LEN ? Math.sin(Math.PI * p / GUST_LEN) ** 2 : 0; };

// ---------- shapes of this level ----------
// a grid of points (rows x cols) as one smooth skin; wrap welds the last column onto the first. fn(i, j) → [x, y, z, colour, u, v]
function skin(rows, cols, fn, { wrap = false, flip = false } = {}) {
  const pos = [], col = [], uv = [], idx = [];
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) { const [x, y, z, c, u = 0, v = 0] = fn(i, j); pos.push(x, y, z); col.push(c.r, c.g, c.b); uv.push(u, v); }
  for (let i = 0; i < rows - 1; i++) for (let j = 0; j < cols - 1; j++) { const a = i * cols + j, b = a + 1, c = a + cols + 1, d = a + cols; flip ? idx.push(a, c, b, a, d, c) : idx.push(a, b, c, a, c, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  if (wrap) { const n = g.attributes.normal; for (let i = 0; i < rows; i++) { const a = i * cols, b = a + cols - 1, v = V(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize(); n.setXYZ(a, v.x, v.y, v.z); n.setXYZ(b, v.x, v.y, v.z); } }
  return g;
}
// oak bark: long lens-shaped plates between wandering cracks; 1 in a crack, 0 on a plate `s` metres wide
const furrow = (x, y, z, s) => { const w = noise(x / s * 0.45 + 9, y / s * 0.22, z / s * 0.45) * 1.1; return 1 - sm(0.02, 0.24, Math.abs(noise(x / s + w, y / (s * 4.2), z / s - w))); };
const bk = [C.bark, C.barkDark, C.barkLit].map(K), ms = C.moss.map(K);
const barkTone = (f, x, y, z, moss, out) => {
  const n = fbm(x / 0.9 + 3, y / 1.7, z / 0.9);
  out.copy(bk[0]).lerp(bk[2], n > 0.12 ? 0.75 : n > -0.12 ? 0.3 : 0).lerp(bk[1], f * 0.85);
  return moss > 0 ? out.lerp(ms[n > 0.05 ? 1 : 0], Math.min(1, moss * 9) * (1 - f * 0.45)) : out;
};
// a limb of the tree along a polyline: ridged, a little knobbly, moss lying on top. radius(t) in metres
function barkTube(points, radius, { seg = 12, rings, moss = 0, seed = 0, relief = 1, blunt = false } = {}) {
  const curve = new THREE.CatmullRomCurve3(points), L = curve.getLength();
  rings ??= clamp(Math.ceil(L / 0.16), 8, 70);
  const fr = curve.computeFrenetFrames(rings, false), c = V(), out = K(), wrap = Math.max(1, Math.round(radius(0.4) * 4));
  return skin(rings + 2, seg + 1, (i, j) => {
    const q = Math.min(i, rings), t = q / rings, a = j % seg / seg * TAU, N = fr.normals[q], B = fr.binormals[q], s = t * L;
    if (j === 0) curve.getPointAt(t, c);
    const r = radius(t), lx = Math.cos(a) * r, lz = Math.sin(a) * r, f = r > 0.05 ? furrow(lx + seed * 3.1, s + seed, lz, clamp(r * 0.6, 0.1, 0.32)) : 0;
    const k = i > rings ? 0 : (r * (1 + 0.13 * noise(lx / r * 0.8 + seed, s / (r * 3 + 0.2), lz / r * 0.8)) - f * relief * Math.min(0.045, r * 0.15)) / r;
    const ox = (N.x * lx + B.x * lz) * k, oy = (N.y * lx + B.y * lz) * k, oz = (N.z * lx + B.z * lz) * k, x = c.x + ox, y = c.y + oy, z = c.z + oz;
    const m = moss && oy / r > 0.35 ? moss - 0.55 + fbm(x / 0.8, z / 0.8, y / 0.8) + oy / r * 0.3 : 0;
    return [x, y, z, i > rings && blunt ? K(C.sap) : barkTone(f, x, y, z, m, out), j / seg * wrap, s / 1.6];
  }, { wrap: true });
}
// a round lump on the bark seen from the front: rows of [radius, height, colour] swept round, uneven like something grown
function boss(x, y, z, rx, ry, rows, { seed = 1, wob = 0.12, swirl = 0, brow = 0 } = {}) {
  const p1 = seed * 2.3, p2 = seed * 5.1;
  return skin(rows.length, 29, (i, j) => {
    const [r, h, c] = rows[i], th = j % 28 / 28 * TAU + r * swirl, n = 1 + wob * (Math.sin(2 * th + p1) + 0.6 * Math.sin(3 * th + p2)) * Math.min(1, r * 2);
    return [x + Math.cos(th) * rx * r * n, y + Math.sin(th) * ry * r * n, z + h * (1 + brow * Math.sin(th)) * (1 + 0.1 * Math.sin(5 * th + p2)), K(c), th / TAU * 2, r];
  }, { wrap: true, flip: true });
}
// twisted rope: three strands
function rope(points, r = 0.028) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => V(...p))), L = curve.getLength(), n = Math.max(3, Math.ceil(L / 0.055)), fr = curve.computeFrenetFrames(n, false), c = V(), hi = K(C.rope), lo = K('#A98650');
  return skin(n + 1, 10, (i, j) => {
    const a = j % 9 / 9 * TAU, k = r * (1 + 0.2 * Math.cos(3 * a + i * 1.05)), N = fr.normals[i], B = fr.binormals[i], u = Math.cos(a) * k, v = Math.sin(a) * k;
    if (j === 0) curve.getPointAt(i / n, c);
    return [c.x + N.x * u + B.x * v, c.y + N.y * u + B.y * v, c.z + N.z * u + B.z * v, k > r ? hi : lo];
  }, { wrap: true });
}
// a few turns of rope round a pole of radius r lying along `axis`
const lashing = (x, y, z, r, axis = 'y', turns = 4) => join(Array.from({ length: turns }, (_, i) => {
  const o = (i - (turns - 1) / 2) * 0.034, g = paint(new THREE.TorusGeometry(r + 0.012, 0.019, 5, 10), () => i % 2 ? C.rope : '#C9A668');
  return place(axis === 'y' ? g.rotateX(Math.PI / 2) : axis === 'x' ? g.rotateY(Math.PI / 2) : g, x + (axis === 'x' ? o : 0), y + (axis === 'y' ? o : 0), z + (axis === 'z' ? o : 0), { rx: axis === 'z' ? 0 : 0.08 * (i % 2 ? 1 : -1) });
}));
const OAK = [[0, 0.05], [0.16, 0.1], [0.3, 0.3], [0.42, 0.18], [0.62, 0.43], [0.76, 0.24], [0.9, 0.24], [1, 0]];
const IVY = [[0, 0.16], [0.16, 0.52], [0.34, 0.3], [0.5, 0.36], [1, 0]];
// one leaf from o along dir, facing `up`; its normal is handed in so a mass of leaves shades as one form
function leaf(out, o, dir, up, len, c, n = up, shape = OAK) {
  const side = V().crossVectors(dir, up).normalize(), at = (t, s) => {
    const d = t * len, w = s * len, b = -t * t * len * 0.16;
    return [o.x + dir.x * d + side.x * w + up.x * b, o.y + dir.y * d + side.y * w + up.y * b, o.z + dir.z * d + side.z * w + up.z * b];
  };
  const v = (p, k) => { out.p.push(...p); out.n.push(n.x, n.y, n.z); out.c.push(c.r * k, c.g * k, c.b * k); };
  for (let i = 0; i < shape.length - 1; i++) {
    const [t0, w0] = shape[i], [t1, w1] = shape[i + 1], A = at(t0, -w0), B = at(t0, w0), D = at(t1, w1), E = at(t1, -w1);
    if (shape === OAK) { for (const q of w1 ? [A, B, D, A, D, E] : [A, B, D]) v(q, 1); continue; }
    const M0 = at(t0, 0), M1 = at(t1, 0);
    for (const q of w1 ? [A, M0, M1, A, M1, E] : [A, M0, M1]) v(q, 0.88);
    for (const q of w1 ? [M0, B, D, M0, D, M1] : [M0, B, D]) v(q, 1.08);
  }
}
const leaves = () => ({ p: [], n: [], c: [] });
const leafGeo = ({ p, n, c }) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  return join([g]);
};
// billows: how far a ray from the middle reaches through a heap of balls. Clouds and crowns are both this.
function billows(seed, count, { spread = 0.27, ball = 0.25, squash = 1, flat = -9 } = {}) {
  const r = rng(seed * 131 + 7), S = Array.from({ length: count }, (_, i) => { const y = 1 - 2 * (i + 0.5) / count, a = i * 2.39996 + seed, q = Math.sqrt(1 - y * y), k = spread * (0.75 + r() * 0.5); return [V(Math.cos(a) * q * k, y * k, Math.sin(a) * q * k), ball * (0.75 + r() * 0.5)]; });
  return { reach: d => { let m = 0.24; for (const [c, b] of S) { const e = d.dot(c), q = e * e - c.lengthSq() + b * b; if (q > 0) m = Math.max(m, e + Math.sqrt(q)); } return m; }, squash, flat };
}
function heap(B, detail, tone, angle = 0.75) {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, d = V();
  for (let i = 0; i < p.count; i++) { d.fromBufferAttribute(p, i).normalize(); const k = B.reach(d), y = d.y * k * B.squash; p.setXYZ(i, d.x * k, y < B.flat ? B.flat + (y - B.flat) * 0.15 : y, d.z * k); }
  return paint(crease(g, angle), tone);
}
// a bough's worth of oak leaves about 1 m across: soft billows in flat tones, leaves lying on them and breaking the outline
function leafMass(seed, { n = 150, size = 0.12, detail = 5, balls = 11, squash = 0.74, tones = C.leaf, odd = C.turn } = {}) {
  const r = rng(seed * 17 + 3), B = billows(seed, balls, { squash }), T = tones.map(K), O = odd.map(K), d = V(), out = leaves();
  const tone = (y, k, j = 0) => T[clamp(Math.floor((y * 1.15 + (k - 0.42) * 2.4 + 0.42 + j) * T.length), 0, T.length - 1)];
  const core = heap(B, detail, (x, y, z) => { d.set(x, y / squash, z); return tone(y, d.length()); });
  for (let i = 0; i < n; i++) {
    const y = 1 - 2 * (i + 0.5) / n, a = i * 2.39996 + r() * 0.6, q = Math.sqrt(1 - y * y);
    d.set(Math.cos(a) * q, y, Math.sin(a) * q);
    if (d.z < -0.3) continue; // nobody ever sees the back
    const k = B.reach(d), o = d.clone().multiplyScalar(k + 0.004); o.y *= squash;
    const dir = V(d.x + (r() - 0.5) * 1.2, d.y * 0.4 - 0.55 + (r() - 0.5) * 0.6, d.z + (r() - 0.5) * 1.2).addScaledVector(d, -0.45).normalize();
    leaf(out, o, dir, d, size * (0.75 + r() * 0.5), r() < 0.045 ? O[Math.floor(r() * O.length)] : tone(o.y, k, 0.16 + r() * 0.16), d);
  }
  return join([core, leafGeo(out)]);
}
const acorn = () => join([
  paint(turned([[0, -0.15], [0.012, -0.135], [0.045, -0.1], [0.068, -0.04], [0.066, 0.02], [0, 0.03]], 12), (x, y) => y < -0.09 ? '#E0A552' : '#CC8E42'),
  paint(turned([[0.05, 0], [0.085, 0.012], [0.09, 0.035], [0.07, 0.07], [0.03, 0.09], [0.013, 0.095], [0.011, 0.14], [0, 0.142]], 12), (x, y) => Math.round(y * 60) % 2 ? '#94693D' : '#7A532E')]);
// a hanging spray of oak leaves, sometimes with acorns
function spray(seed, { n = 9, size = 0.24, acorns = 0 } = {}) {
  const r = rng(seed * 53 + 1), out = leaves(), T = C.leaf.map(K), parts = [];
  for (let i = 0; i < n; i++) { const a = i * 2.4 + r(), q = i / n, d = V(Math.cos(a) * 0.8, -0.35 - q * 0.8, Math.sin(a) * 0.5 + 0.35).normalize(); leaf(out, V(Math.cos(a) * 0.05, -q * 0.24, 0.02 + Math.sin(a) * 0.05), d, V(d.x * 0.3, 0.6, 0.8).normalize(), size * (0.75 + r() * 0.5), T[1 + Math.floor(r() * 3)]); }
  for (let i = 0; i < acorns; i++) parts.push(place(acorn(), (i - (acorns - 1) / 2) * 0.13, -0.3 - 0.05 * i, 0.12, { s: 0.75, rz: (i - 0.5) * 0.3 }));
  return join([leafGeo(out), ...parts]);
}
// cloth hung from its left edge (or its top); wave(t) moves it. Own normals, nothing allocated per frame
function cloth(parent, w, h, map, { nx = 12, ny = 6, amp = 0.12, freq = 5, len = 7, top = false } = {}) {
  const g = new THREE.PlaneGeometry(w, h, nx, ny).translate(w / 2, -h / 2, 0), p = g.attributes.position, n = g.attributes.normal, mesh = new THREE.Mesh(g, toon('#fff', { map, side: THREE.DoubleSide }));
  mesh.castShadow = true; mesh.userData.prop = true; parent.add(mesh);
  mesh.wave = (t, gust = 0) => {
    const A = amp * (1 + gust * 1.2), F = freq * (1 + gust * 0.4);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), q = top ? -y / h : x / w, ph = len * x - t * F + y * 1.6, s = Math.sin(ph), c = Math.cos(ph) * len;
      const dx = -A * (q * c + (top ? 0 : s / w)), l = Math.hypot(dx, 1);
      p.setZ(i, A * q * s); n.setXYZ(i, dx / l, 0, 1 / l);
    }
    p.needsUpdate = n.needsUpdate = true;
  };
  mesh.wave(0);
  return mesh;
}

export function build(scene) {
  const k = makeKit(scene, { sky: C.sky });
  const { root } = k;
  const rand = rng(11);

  // brush-stroke bark and wood grain: light strokes that multiply the painted vertex colours
  const strokes = (w, h, n, along, tones, wid) => canvasTex(w, h, (g, W, H) => {
    g.fillStyle = '#EFEBE6'; g.fillRect(0, 0, W, H);
    const r = rng(3); g.lineCap = 'round';
    for (let i = 0; i < n; i++) {
      const u = r() * W, v = r() * H, len = (0.12 + r() * 0.4) * (along ? W : H), b = (r() - 0.5) * 26;
      g.strokeStyle = tones[Math.floor(r() * tones.length)]; g.lineWidth = wid * (0.4 + r());
      for (const du of [-W, 0, W]) for (const dv of [-H, 0, H]) { g.beginPath(); g.moveTo(u + du, v + dv); along ? g.bezierCurveTo(u + du + len * 0.3, v + dv + b, u + du + len * 0.6, v + dv - b, u + du + len, v + dv) : g.bezierCurveTo(u + du + b, v + dv + len * 0.3, u + du - b, v + dv + len * 0.6, u + du, v + dv + len); g.stroke(); }
    }
    if (!along) { // cracks in the bark: tapered, forked, lit along one edge
      const at = (u, v, len, w, lean) => { for (const du of [-W, 0, W]) for (const dv of [-H, 0, H]) for (const [o, c, q] of [[w * 0.75, '#FFFFFF', 0.8], [0, '#6E4A35', 1]]) {
        const x = u + du + o, y = v + dv; g.fillStyle = c; g.beginPath(); g.moveTo(x, y);
        g.bezierCurveTo(x + w * q + lean * 0.3, y + len * 0.3, x + w * q - lean * 0.5, y + len * 0.7, x + lean, y + len); g.bezierCurveTo(x - w * q - lean * 0.5, y + len * 0.7, x - w * q + lean * 0.3, y + len * 0.3, x, y); g.fill(); } };
      for (let i = 0; i < 26; i++) { const u = (i * 0.382 % 1) * W + r() * 20, v = r() * H, len = H * (0.14 + r() * 0.26), w = 2.5 + r() * 4, lean = (r() - 0.5) * 30; at(u, v, len, w, lean); if (r() < 0.6) at(u + (r() - 0.5) * 4, v + len * 0.45, len * 0.45, w * 0.6, (r() < 0.5 ? -1 : 1) * (14 + r() * 16)); }
    }
  }, [1, 1]);
  const barkTex = strokes(512, 512, 90, false, ['#D3C6BC', '#D9CDC2', '#FFFFFF'], 9), grainTex = strokes(512, 256, 60, true, ['#DCCBB8', '#D2BFA9', '#FFFFFF'], 5);
  const MAT = { bark: paintMat({ map: barkTex }), wood: paintMat({ map: grainTex }), prop: paintMat() };
  // everything that stands still is collected per parent and kind, and merged at the end: bark, wood (both climbable), prop (not)
  const parts = new Map();
  const add = (kind, geo, parent = root) => { const m = parts.get(parent) ?? parts.set(parent, {}).get(parent); (m[kind] ??= []).push(geo); };
  // boards of nearly the same size share one of four worn blocks, stretched to fit
  const planed = new Map(), board = (len, w, th, color, seed = 1, o = {}) => {
    const v = Math.abs(Math.round(seed)) % 4, near = [len, w, th].map(q => q > 1 ? Math.round(q) : q > 0.1 ? Math.round(q * 8) / 8 || 0.125 : q), key = near + ':' + v;
    if (!planed.has(key)) planed.set(key, block(...near, { bevel: Math.min(0.018, th * 0.4), wear: 0.013, seed: v + 1, cell: 0.32 }));
    return weather(planed.get(key).clone().scale(len / near[0], w / near[1], th / near[2]), color, { blotch: 0.07, size: 0.6, seed, under: 0.8, ...o });
  };
  const nail = (x, y, z, s = 0.045) => add('prop', place(paint(turned([[0, -0.4], [0.5, -0.4], [0.5, 0.1], [0.3, 0.3], [0, 0.35]], 8), () => C.iron), x, y, z, { s, rx: Math.PI / 2 }));

  // ---- one continuous stem: the trunk flows into the left leader; axis pushed back so the front sits at z≈0.1 ----
  const R0 = y => y < 2 ? 2.8 - 0.3 * y : y < 10 ? 2.2 - 0.0375 * (y - 2) : 1.9 - 0.03 * (y - 10);
  const LR = y => lerp(1.15, 0.32, (y - 20.5) / 17);
  const LX = y => y < 29 ? lerp(-0.3, -2.4, (y - 20.5) / 8.5) : lerp(-2.4, -1.6, (y - 29) / 8.5);
  const R = y => lerp(R0(y), LR(y), sm(16.5, 22, y));
  const AX = y => lerp(0.45 * Math.sin(y * 0.16), LX(y), sm(18, 22.5, y));
  const AZ = y => -R(y) + 0.1, LZ = AZ;
  const rootAt = [-0.6, 0.55, 1.54, -1.6, 2.16, -2.23, 2.72, -2.8, 3.14]; // angles of the big roots, 0 = towards the player
  // below the fork and above the lookout the bark is old and worn smooth: nothing to hold but what is put there
  const calm = y => 1 - 0.85 * Math.max(sm(17.6, 18.2, y) * (1 - sm(20.2, 20.7, y)), sm(27.7, 28.1, y) * (1 - sm(31.1, 31.6, y)));
  const stem = (() => {
    const Ya = -0.9, DY = 0.12, NY = 325, F = 108, BK = 16, NA = F + BK, H = 1.8, D = V(), out = K();
    const ang = j => j <= F ? -H + 2 * H * j / F : H + (TAU - 2 * H) * (j - F) / BK;
    const geo = skin(NY + 1, NA + 1, (i, j) => {
      const y = Ya + i * DY, r0 = R(y) * (y > 37 ? lerp(1, 0.35, (y - 37) / 1.1) : 1), a = ang(j % NA), sx = Math.sin(a), sz = Math.cos(a), x = AX(y) + sx * r0, z = AZ(y) + sz * r0, big = Math.min(1, r0 / 1.2);
      let d = big * (0.1 * noise(x / 1.1, y / 1.7, z / 1.1) + 0.04 * noise(x / 0.4 + 5, y / 0.9, z / 0.4)) * calm(y);
      if (y < 5) for (const t of rootAt) { const q = Math.abs(((a - t) % TAU + TAU * 1.5) % TAU - Math.PI); d += 0.42 * Math.exp(-((Math.max(0, y) / 1.35) ** 1.3)) * Math.exp(-((q / 0.2) ** 2)); }
      const f = furrow(x, y + sx * 0.8, z, lerp(0.17, 0.36, big)), rr = r0 + d - f * lerp(0.035, 0.085, big) * calm(y);
      const wet = -sx * 0.8 - 0.1 * sz + 0.7 * fbm(x / 1.1, y / 1.3, z / 1.1), moss = wet - lerp(0.3, 0.85, sm(0, 21, y));
      return [AX(y) + sx * rr, y, AZ(y) + sz * rr, barkTone(f, x, y, z, moss, out), j / NA * 7, y / 2.2];
    }, { wrap: true });
    const P = geo.attributes.position, U = geo.attributes.uv, Q = geo.attributes.color, hit = { z: 0, u: 0, v: 0, r: 0, g: 0, b: 0 }, at = (i, j) => i * (NA + 1) + j;
    // the exact point of the bark in front of (x, y), with its paint; null beside the trunk
    const probe = (x, y) => {
      const fy = (y - Ya) / DY, i = clamp(Math.floor(fy), 0, NY - 1), t = fy - i, px = j => lerp(P.getX(at(i, j)), P.getX(at(i + 1, j)), t);
      let lo = 8, hi = F - 8, best = null;
      if (x <= px(lo) || x >= px(hi)) return null;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; px(m) <= x ? lo = m : hi = m; }
      for (let j = lo - 1; j <= lo + 1; j++) for (const [a, b, c] of [[at(i, j), at(i, j + 1), at(i + 1, j + 1)], [at(i, j), at(i + 1, j + 1), at(i + 1, j)]]) {
        const ax = P.getX(a), ay = P.getY(a), bx = P.getX(b) - ax, by = P.getY(b) - ay, cx = P.getX(c) - ax, cy = P.getY(c) - ay, D = bx * cy - by * cx, m = ((x - ax) * cy - (y - ay) * cx) / D, n = (bx * (y - ay) - by * (x - ax)) / D, l = 1 - m - n;
        if (l < -1e-4 || m < -1e-4 || n < -1e-4) continue;
        const z = l * P.getZ(a) + m * P.getZ(b) + n * P.getZ(c);
        if (best && z < best.z) continue;
        const mix3 = (A, g) => l * A[g](a) + m * A[g](b) + n * A[g](c);
        best = hit; hit.z = z; hit.u = mix3(U, 'getX'); hit.v = mix3(U, 'getY'); hit.r = mix3(Q, 'getX'); hit.g = mix3(Q, 'getY'); hit.b = mix3(Q, 'getZ');
      }
      return best;
    };
    return { geo, probe };
  })();
  add('bark', stem.geo);
  const trunkFront = (x, y) => stem.probe(x, y)?.z ?? AZ(y) + Math.sqrt(Math.max(0, R(y) ** 2 - (x - AX(y)) ** 2)), leaderFront = trunkFront;
  const plateFront = (x, y, r = 0.12) => Math.max(trunkFront(x, y), trunkFront(x - r, y), trunkFront(x + r, y)); // bridging the cracks
  {
    const ys = [-0.3, 1, 2, 4, 6, 8, 10, 12, 14, 16, 18, 19.5, 21, 22.5, 24.5, 27, 29, 31, 33, 35, 37, 37.6];
    for (let i = 0; i < ys.length - 1; i++)
      k.solidCap(AX(ys[i]), ys[i], AX(ys[i + 1]), ys[i + 1], (R(ys[i]) + R(ys[i + 1])) / 2, (AZ(ys[i]) + AZ(ys[i + 1])) / 2);
  }
  // branches lie along the front of their stem; their tubes start deep inside it
  const stems = []; // extra stems besides the main one: { p, r } samples
  const stemFront = (x, y) => {
    const dx = x - AX(y);
    let f = Math.abs(dx) < R(y) ? AZ(y) + Math.sqrt(R(y) ** 2 - dx * dx) : null;
    for (const s of stems) if (Math.abs(s.p.y - y) < 0.35 && Math.abs(x - s.p.x) < s.r) f = Math.max(f ?? -9, s.p.z + Math.sqrt(s.r ** 2 - (x - s.p.x) ** 2));
    return f;
  };
  const sink = (P, r) => { const f = stemFront(P.x, P.y); if (f !== null) P.z = Math.min(P.z, f - r); return P; };
  // the stem a point grows out of: the main stem's axis or the nearest sample of another stem
  const axisNear = P => {
    let best = { p: V(AX(P.y), P.y, AZ(P.y)), r: R(P.y) }, bd = P.distanceTo(best.p) / best.r;
    for (const s of stems) { const d = P.distanceTo(s.p) / s.r; if (d < bd) { bd = d; best = s; } }
    return best;
  };
  const knots = [];
  // creatures register here to be startled by a grab, slip or fall near them: f(x, y, radius)
  const startle = [], scare = (x, y, r) => startle.forEach(f => f(x, y, r));
  // bark scars (holes, cracks) are skins laid onto the stem's real surface, textured and painted like it at their edge
  // and faded out there, so they melt into the bark
  const scars = [];
  const hash = (x, y) => rng(Math.floor(x * 1000 + y * 7919));
  // scar colours multiply plain bark: dark cavity, a mid inner wall, pale exposed sapwood
  const DARK = [0.05, 0.035, 0.02], WALL = [0.7, 0.6, 0.5], SAP = [1.42, 1.69, 2.0];
  const mix = (a, b, t) => a.map((v, m) => lerp(v, b[m], t)), grey = g => [g, g, g];
  // an irregular hole: a lumpy callus lip, a ring of pale sapwood where the bark ends, an inner wall lit from
  // above (bright low, shadowed under the top lip) going dark deep inside, and hairline splits running off it
  const pocket = (cx, cy, rx, ry, lip) => {
    const r = hash(cx, cy), ph = Array.from({ length: 5 }, () => r() * 6.3), segs = 40;
    const qs = [0, 0.25, 0.5, 0.68, 0.8, 0.88, 0.92, 0.95, 0.98, 1, 1.03, 1.07, 1.11, 1.16, 1.22, 1.3, 1.4, 1.52, 1.65];
    const edge = th => 1 + 0.17 * Math.sin(2 * th + ph[0]) + 0.11 * Math.sin(3 * th + ph[1]) + 0.06 * Math.sin(5 * th + ph[2]);
    scars.push({ rows: qs.length, cols: segs + 1, sample: (i, j) => {
      const q = qs[i], th = j / segs * TAU, n = edge(th), low = (1 - Math.sin(th)) / 2;
      const bump = 1 + 0.3 * Math.sin(6 * th + ph[3]) + 0.15 * Math.sin(11 * th + ph[4]), G = Math.exp(-(((q - 1.12) / 0.11) ** 2));
      const wall = mix(DARK, WALL.map(v => v * (0.85 + 0.15 * Math.sin(th * 9 + ph[3]))), sm(0.25, 0.92, q) * lerp(0.25, 1, low));
      let c = q < 1 ? wall : grey(1 + 0.14 * Math.exp(-(((q - 1.1) / 0.06) ** 2)) * (0.4 + low));
      c = mix(c, SAP.map(v => v * lerp(0.4, 1, low)), Math.exp(-(((q - 0.955) / 0.035) ** 2)));
      return [cx + Math.cos(th) * rx * n * q, cy + Math.sin(th) * ry * n * q, lip * G * bump, c, q < 1.1 ? 1 : Math.min(1, 1.5 * G), sm(1.0, 1.25, q)];
    } });
    for (const th of [Math.PI / 2 + (r() - 0.5) * 0.8, -Math.PI / 2 + (r() - 0.5) * 0.8]) {
      const R0 = 1.3 * (Math.abs(Math.cos(th)) * rx + Math.abs(Math.sin(th)) * ry) * edge(th), len = 0.9 * ry;
      crack(cx + Math.cos(th) * (R0 + len / 2), cy + Math.sin(th) * (R0 + len / 2), th, len, ry * 0.9, false);
    }
  };
  // a lens-shaped split that wanders a little: lips curled up out of the bark, pale sapwood walls (the one facing
  // the light brighter) closing to a dark seam; main cracks branch into a couple of finer splits
  function crack(cx, cy, a, len, s, branch = true) {
    const r = hash(cx, cy), p1 = r() * 6.3, p2 = r() * 6.3, d = V(Math.cos(a), Math.sin(a), 0), nr = V(-d.y, d.x, 0);
    const us = Array.from({ length: 28 }, (_, j) => lerp(-len / 2 - 0.15 * s, len / 2 + 0.15 * s, j / 27));
    const vs = Array.from({ length: 19 }, (_, k) => Math.sign(k - 9) * 0.18 * s * (Math.abs(k - 9) / 9) ** 1.7);
    const lipH = 0.06 * s, litSide = nr.y + nr.x * 0.3 > 0 ? 1 : -1;
    scars.push({ rows: us.length, cols: vs.length, sample: (i, j) => {
      const u = us[i], v = vs[j], f = Math.max(0, 1 - (2 * u / len) ** 2), c = 0.022 * s * Math.sin(u / len * 9.4 + p1) + 0.012 * s * Math.sin(u / len * 21 + p2);
      const w = 0.07 * s * f ** 0.65, e = Math.abs(u) <= len / 2 ? Math.abs(v) - w : Math.hypot(Math.abs(u) - len / 2, v);
      const x = cx + d.x * u + nr.x * (v + c * f), y = cy + d.y * u + nr.y * (v + c * f);
      const lift = lipH * Math.exp(-(((e - 0.026 * s) / (0.024 * s)) ** 2)) * f ** 0.5;
      const col = e < 0 ? mix(SAP.map(m => m * (Math.sign(v) === litSide ? 1 : 0.45)), DARK, sm(0.15, 0.7, -e / Math.max(w, 1e-4))) : grey(1 + 0.1 * lift / lipH);
      return [x, y, lift, col, e < 0 ? 1 : Math.min(1, 1.6 * lift / lipH), e < 0 ? 0 : 1];
    } });
    if (branch) for (const [k, turn] of [[-0.22, 0.6 + r() * 0.3], [0.28, -0.6 - r() * 0.3]]) {
      const b = a + turn * (r() < 0.5 ? 1 : -1), bl = len * (0.3 + r() * 0.12), px = cx + d.x * k * len, py = cy + d.y * k * len;
      crack(px + Math.cos(b) * (bl / 2 - 0.02), py + Math.sin(b) * (bl / 2 - 0.02), b, bl, s * 0.45, false);
    }
  }
  function buildScars() {
    const pos = [], col = [], uv = [], idx = [], on = [], base0 = bk[0]; 
    for (const sc of scars) {
      const base = pos.length / 3;
      for (let i = 0; i < sc.rows; i++) for (let j = 0; j < sc.cols; j++) {
        const [x, y, lift, tint, alpha, own] = sc.sample(i, j), h = stem.probe(x, y), z = h?.z ?? trunkFront(x, y);
        pos.push(x, y, z + 0.005 + lift);
        col.push(tint[0] * lerp(base0.r, h?.r ?? base0.r, own), tint[1] * lerp(base0.g, h?.g ?? base0.g, own), tint[2] * lerp(base0.b, h?.b ?? base0.b, own), alpha);
        uv.push(h?.u ?? 0, h?.v ?? 0); on.push(!!h);
      }
      for (let i = 0; i < sc.rows - 1; i++) for (let j = 0; j < sc.cols - 1; j++) {
        const a = base + i * sc.cols + j, b = a + sc.cols;
        if (on[a] && on[b] && on[a + 1] && on[b + 1]) idx.push(a, b, a + 1, a + 1, b, b + 1); // never past the edge of the trunk
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, toon('#fff', { map: barkTex, vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
    m.receiveShadow = true;
    root.add(m);
  }
  // a burl: a swollen bulge whose grain runs in rings round an off-centre eye
  const burl = (x, y, z, sx, sy, sz, seed) => {
    const g = new THREE.IcosahedronGeometry(0.5, 9), P = g.attributes.position, d = V(), eye = V(0.25 * Math.sin(seed * 7), -0.15, 1).normalize(), ring = [], c = K();
    for (let i = 0; i < P.count; i++) {
      d.fromBufferAttribute(P, i).normalize();
      const q = Math.acos(clamp(d.dot(eye), -1, 1)), f = sm(0.45, 0.95, Math.sin(q * 14 + fbm(d.x * 2 + seed, d.y * 2, d.z * 2) * 3)), n = 0.5 * (1 + 0.16 * noise(d.x * 1.6 + seed, d.y * 1.6, d.z * 1.6) - 0.05 * f);
      P.setXYZ(i, d.x * n * sx, d.y * n * sy, d.z * n * sz); ring.push(q < 0.2 ? 1.1 : f * 0.75);
    }
    const o = crease(g, 1.3); let i = 0;
    add('bark', paint(o, (px, py, pz) => { const f = ring[i++]; return f > 1 ? c.set(C.heart) : barkTone(f, px + x, py + y, pz, 0, c); }).translate(x, y, z));
  };
  // a snapped twig: splinters round pale heartwood
  const stub = (x, y, z, s, parent = root) => {
    const tip = V(x + 0.05 * s, y + 0.05 * s, z + 0.28 * s), r = 0.085 * s;
    add('bark', barkTube([V(x, y - 0.1, z - 0.3), V(x, y, z), tip], t => lerp(0.17, r / s, Math.min(1, t * 1.4)) * s, { seg: 14, rings: 12, seed: x + y, blunt: true }), parent);
    const g = Array.from({ length: 5 }, (_, i) => { const a = i / 5 * TAU, h = (0.07 + 0.07 * (i * 2 % 5) / 5) * s; return place(paint(new THREE.ConeGeometry(0.05 * s, h, 6), (a, b) => b > 0 ? '#F1D3A4' : C.sap), tip.x + Math.cos(a) * r * 0.7, tip.y + Math.sin(a) * r * 0.7, tip.z + h * 0.35, { rx: Math.PI / 2 }); });
    add('prop', join(g), parent);
  };
  // bracket fungi: a shelf with bands of colour on top and gills underneath
  const shelf = (x, y, z, w, d, tone, seed) => skin(9, 25, (i, j) => {
    const [q, h, c] = [[0, 0.1, 0], [0.32, 0.09, 0], [0.34, 0.085, 1], [0.66, 0.06, 1], [0.68, 0.055, 2], [0.95, 0.02, 2], [1, -0.03, 2], [0.93, -0.065, 3], [0.1, -0.19, 3]][i], th = Math.PI * j / 24, n = 1 + 0.07 * Math.sin(3 * th + seed) + 0.03 * Math.sin(8 * th);
    return [x + Math.cos(th) * w * q * n, y + (h + (c === 3 ? (j % 2) * 0.012 : 0)) * w * 2 + 0.02 * Math.sin(4 * th + seed) * q, z + Math.sin(th) * d * q * n - 0.02, K(c === 3 ? (j % 2 ? '#DE9F62' : '#FBD59C') : tone[c])];
  });
  const FUNGI = [['#A8552F', '#DB8E47', '#FBE6BE'], ['#C65D4C', '#EE8F74', '#FFE0C9'], ['#8C5A3A', '#C98F55', '#F6DDAF']];
  const fungus = (x, y, w = 0.5, kind = 0, on = trunkFront) => {
    const z = on(x, y), s = kind % 2 ? -1 : 1, T = FUNGI[kind % 3];
    add('wood', shelf(x, y - 0.03, z, w * 0.56, 0.3, T, y));
    add('wood', shelf(x + s * w * 0.55, y - 0.19, on(x + s * w * 0.55, y - 0.19), w * 0.34, 0.19, T, y + 1));
    add('prop', shelf(x - s * w * 0.42, y + 0.16, on(x - s * w * 0.42, y + 0.16), w * 0.2, 0.1, T, y + 2));
    k.ledge(x - w * 0.4, x + w * 0.4, y + 0.01, z + 0.22, 'plastic');
  };
  // hand holds in the bark. Every kind grips at the same spot (centre x, y + 0.04s), so the route stays the same
  // whatever a hold looks like:
  //   knot   a healed branch scar with a heavy brow   pocket  a woodpecker hole, grabbed by its lower lip
  //   crack  a split in the bark, gripped along it    plank   a nailed board or a split log, gripped along its top
  //   burl   a big swollen bulge, gripped on its top  stub    a snapped-off twig
  let planks = 0;
  const knot = (x, y, s = 1, kind = 'knot') => {
    const z = plateFront(x, y) + 0.01, yh = y + 0.04 * s, hz = z + 0.08;
    if (kind === 'pocket') {
      pocket(x, yh + 0.15 * s, 0.15 * s, 0.18 * s, 0.045 * s);
    } else if (kind === 'crack') {
      const a = (Math.round(x * 10 + y * 3) % 2 ? 1 : -1) * 0.3 + Math.PI / 2, dx = Math.cos(a), dy = Math.sin(a);
      crack(x, yh, a, s, s);
      return knots.push(k.hold(x - dx * 0.2 * s, yh - dy * 0.2 * s, x + dx * 0.2 * s, yh + dy * 0.2 * s, hz, 'wood'));
    } else if (kind === 'plank') {
      const n = planks++, tilt = n % 2 ? 0.06 : -0.05, W = 0.68 * s;
      if (n % 3 === 1) { // half a log, flat side up
        const g = weather(rough(new THREE.CylinderGeometry(0.15, 0.13, W, 16, 6, false, 0, Math.PI).rotateY(-Math.PI / 2).rotateZ(Math.PI / 2), { amount: 0.02, size: 0.14, seed: n }), C.bark, { blotch: 0.16, size: 0.2 });
        add('bark', place(g, x, yh - 0.14 * s, z - 0.02, { rz: tilt, sy: 0.9 }));
        add('wood', place(board(W * 0.98, 0.045, 0.2, '#E3B983', n), x, yh - 0.03 * s, z + 0.05, { rz: tilt }));
      } else {
        add('wood', place(board(W, 0.15 * s, 0.06, n % 3 ? '#8FB9A8' : C.wood, n + 2, { blotch: 0.14, size: 0.25 }), x, yh - 0.075 * s, z + 0.03, { rz: tilt }));
        for (const e of [-1, 1]) nail(x + e * 0.26 * s, yh - 0.07 * s + e * 0.26 * s * tilt, z + 0.065);
      }
      return knots.push(k.hold(x - 0.3 * s, yh - 0.3 * s * tilt, x + 0.3 * s, yh + 0.3 * s * tilt, hz, 'wood'));
    } else if (kind === 'burl') {
      burl(x, yh - 0.19 * s, z - 0.08 * s, 0.82 * s, 0.54 * s, 0.46 * s, y);
    } else if (kind === 'stub') {
      stub(x, yh - 0.13 * s, z, s);
    } else {
      add('bark', boss(x, yh - 0.12 * s, z - 0.02, 0.24 * s, 0.18 * s, [[0, 0.03, C.heart], [0.24, 0.035, C.heart], [0.34, 0.055, '#6B4327'], [0.46, 0.115, '#8A5A38'], [0.56, 0.13, C.barkLit], [0.64, 0.128, '#8A5A38'], [0.74, 0.135, C.barkLit], [0.92, 0.1, C.bark], [1.08, 0.05, C.bark], [1.3, -0.03, C.bark]], { seed: y, brow: 0.35, wob: 0.13 }));
    }
    knots.push(k.ledge(x - 0.13 * s, x + 0.13 * s, yh, hz, 'wood'));
  };

  // generic branch: curve a→c→b, holds along its top, optional sway (mover)
  // the two puzzles share one sign: a pale split log, its top rubbed clean by feet, and a mark somebody carved as
  // high as they could reach while standing on it
  const step = (x, y, w, seed) => {
    const z = plateFront(x, y, w * 0.4) + 0.01, half = weather(rough(new THREE.CylinderGeometry(0.17, 0.12, w, 18, 8, false, 0, Math.PI).rotateY(-Math.PI / 2).rotateZ(Math.PI / 2), { amount: 0.025, size: 0.14, seed }), C.bark, { blotch: 0.16, size: 0.2 });
    add('bark', place(half, x, y - 0.2, z, { sy: 0.95, sz: 1.35 }));
    add('wood', place(weather(block(w * 1.02, 0.06, 0.27, { bevel: 0.014, wear: 0.012, seed, cell: 0.1 }), '#F4DDAC', { blotch: 0.12, size: 0.16, seed, top: 1.12 }), x, y - 0.03, z + 0.09));
    for (const s of [-1, 1]) add('wood', place(paint(turned([[0, 0], [0.028, 0], [0.028, 0.1], [0.018, 0.115], [0, 0.115]], 10), () => C.wood), x + s * w * 0.34, y - 0.17, z + 0.12, { rx: Math.PI / 2 }));
    knots.push(k.ledge(x - w * 0.42, x + w * 0.42, y, z + 0.12, 'wood'));
  };
  const carve = (pts, x, y, s, w = 0.036) => {
    const line = new THREE.CatmullRomCurve3(pts.map(([a, b]) => V(x + a * s, y + b * s, 0)), true, 'catmullrom', 0.2), N = 96, T = V(), P = V();
    scars.push({ rows: N + 1, cols: 6, sample: (i, j) => {
      line.getPoint(i / N % 1, P); line.getTangent(i / N % 1, T);
      const q = [-1.35, -1, -0.3, 0.3, 1, 1.35][j] * w;
      return [P.x - T.y * q, P.y + T.x * q, 0.004, j < 2 ? WALL.map(v => v * 0.45) : [2.1, 2.5, 2.9], j % 5 ? 1 : 0, 0];
    } });
  };
  const HEART = [[0, -0.5], [0.3, -0.18], [0.5, 0.12], [0.44, 0.38], [0.22, 0.45], [0, 0.22], [-0.22, 0.45], [-0.44, 0.38], [-0.5, 0.12], [-0.3, -0.18]];
  const STAR = Array.from({ length: 10 }, (_, i) => { const a = i / 10 * TAU + Math.PI / 2, r = i % 2 ? 0.24 : 0.55; return [Math.cos(a) * r, Math.sin(a) * r]; });
  const branches = [];
  function branch(a, c, b, r0, r1, o = {}) {
    const mv = o.sway ? k.mover(a[0], a[1], t => o.sway * (0.35 * Math.sin(1.3 * t + a[0]) + 0.22 * Math.sin(2.9 * t + a[1]) + 1.6 * gustAt(t) * (1 + 0.3 * Math.sin(7 * t)))) : null;
    const off = mv ? [mv.px, mv.py] : [0, 0];
    const curve = new THREE.CatmullRomCurve3([sink(V(...a), r0 * (o.sink ?? 0.6)), V(...c), V(...b)]);
    // the tube runs on into the parent stem along its own direction, and near the bark it widens into a collar
    // while sinking deeper, so it grows out of the stem instead of sitting on it
    const A = curve.getPoint(0), L = curve.getLength(), par = axisNear(A), flare = o.flare ?? 0.4;
    const collar = s => 1 - sm(0, 2.6 * r0, s), inward = par.p.clone().sub(A).setY(0);
    if (inward.lengthSq() < 1e-6) inward.set(0, 0, -1); else inward.normalize();
    const Q = A.clone().addScaledVector(curve.getTangent(0), -1.4 * r0).addScaledVector(inward, 1.1 * r0);
    if (Q.distanceTo(par.p) > par.r - r0 * 0.6) Q.lerp(par.p, 0.6);
    const tA = Q.distanceTo(A) / (Q.distanceTo(A) + L);
    const rad = u => {
      const v = clamp(u, 0, 1), r = lerp(r0, r1, v) * (v > 0.88 && !o.on ? lerp(1, 0.6, (v - 0.88) / 0.12) : 1) * (o.vein ? lerp(0.3, 1, sm(-0.05, o.vein, u)) : 1);
      return r * (1 + flare * collar(u * L)) * (u < 0 ? 1 + 0.5 * u * (1 - tA) / tA : 1);
    };
    const pts = [Q, ...Array.from({ length: 17 }, (_, i) => curve.getPoint(i / 16).addScaledVector(inward, 0.5 * r0 * collar(i / 16 * L)))]
      .map(p => p.sub(V(off[0], off[1], 0)));
    add('bark', barkTube(pts, t => rad((t - tA) / (1 - tA)), { seg: o.seg ?? 14, rings: o.rings, moss: o.moss ?? 0.45, seed: a[1] }), mv ? mv.group : root);
    const n = Math.max(1, Math.round(curve.getLength() / 0.9));
    for (let i = 0; i < n && !(o.noHold && o.noCap); i++) {
      const t0 = i / n, t1 = (i + 1) / n;
      const p0 = curve.getPoint(t0), p1 = curve.getPoint(t1);
      const r = lerp(r0, r1, (t0 + t1) / 2);
      const steep = Math.abs(p1.y - p0.y) > Math.abs(p1.x - p0.x) * 1.6;
      const lift = steep ? 0 : r * 0.85;
      const hz = (p0.z + p1.z) / 2 + r * (steep ? 1 : 0.55), hf = stemFront((p0.x + p1.x) / 2, (p0.y + p1.y) / 2 + lift);
      if (!o.noHold && (hf === null || hz > hf - 0.05)) k.hold(p0.x, p0.y + lift, p1.x, p1.y + lift, (p0.z + p1.z) / 2 + r * (steep ? 1 : 0.55), o.mat ?? 'wood', { mover: mv, kind: o.kind });
      if (!mv && !o.noCap) k.solidCap(p0.x, p0.y, p1.x, p1.y, r, (p0.z + p1.z) / 2);
    }
    const br = { curve, mv, r0, r1, rad };
    branches.push(br);
    return br;
  }
  // foliage: heaps of leaves gathered per parent and drawn as instances; leafSpots shed leaves when grabbed
  const leafSpots = [], masses = new Map(), sprays = [];
  const mass = (x, y, z, s, parent = root, light = 0) => (masses.get(parent) ?? masses.set(parent, []).get(parent)).push({ x, y, z, sx: s * (0.95 + rand() * 0.35), sy: s * (0.85 + rand() * 0.2), sz: s, ry: (rand() - 0.5) * 1.1, rz: (rand() - 0.5) * 0.25, color: K('#fff').lerp(K(z < -4.5 ? '#8DBDAA' : z < -2 ? '#B8D6BC' : '#fff'), 0.75).multiplyScalar(1 - light), ph: rand() * 6 });
  // clumps sit behind and above a branch so it stays in sight; sprigs hang from it
  function foliage(br, n = 3, s = 0.8, from = 0.55) {
    const mv = br.mv, ox = mv?.px ?? 0, oy = mv?.py ?? 0;
    for (let i = 0; i < n; i++) {
      const u = from + (1 - from) * i / Math.max(1, n - 1), q = s * (1.25 + rand() * 0.6), p = br.curve.getPoint(u), end = i === n - 1;
      mass(p.x - ox + (rand() - 0.5) * 0.3, p.y - oy + (0.12 + rand() * 0.22) * q, p.z - (end ? 0.12 : 0.42) * q - 0.12, q, mv?.group);
      leafSpots.push({ x: p.x, y: p.y, k: q * 0.75 });
      if (!mv && rand() < 0.8) sprays.push({ x: p.x + 0.25, y: p.y - (br.rad?.(u) ?? 0) * 0.6, z: p.z + 0.05, s: 0.8 + rand() * 0.4, ph: rand() * 6 });
    }
  }
  // the crown: limbs off the back and sides of a stem, each ending in a flat-bottomed cloud of leaves, behind the climbing plane
  function limb(P, Rp, phi, len, rise, s) {
    const d = V(Math.sin(phi), 0, Math.cos(phi)), side = V(d.z, 0, -d.x), r0 = Math.min(0.32, Rp * 0.4);
    const A = P.clone().addScaledVector(d, Rp - 0.6 * r0);
    const at = f => A.clone().addScaledVector(d, len * f).add(V(0, rise * len * f * (1.2 - 0.35 * f), 0));
    branch(A.toArray(), at(0.5).addScaledVector(side, (rand() - 0.5) * 0.7).toArray(), at(1).toArray(), r0, 0.07, { noHold: true, noCap: true, seg: 9, rings: 18 });
    const E = at(0.92);
    for (const [a, b, h, q] of [[0, 0.15, 0.2, 1.5], [-0.8, -0.1, 0, 1.2], [0.85, 0, -0.02, 1.25], [0.1, 0.8, -0.08, 1.05], [-0.3, -0.75, 0.32, 1.15]]) {
      const c = E.clone().addScaledVector(side, a * s).addScaledVector(d, b * s); c.y += h * s;
      mass(c.x, c.y, Math.min(c.z, -0.75 - q * s * 0.35), q * s * (0.9 + rand() * 0.25));
    }
  }

  const egg = (rx, ry, rz, color, x = 0, y = 0, z = 0, o = {}) => place(paint(new THREE.SphereGeometry(1, o.q ?? 14, o.q ? 5 : 10), typeof color === 'function' ? color : () => color), x, y, z, { ...o, sx: rx, sy: ry, sz: rz });
  const part = (geos, parent, mat = MAT.prop) => { const m = k.mesh([].concat(geos).length > 1 ? join([].concat(geos)) : [].concat(geos)[0], mat, parent); m.userData.prop = true; return m; };
  const pole = (pts, r, color = C.wood, seed = 1, taper = 0.85) => weather(barkTube(pts.map(p => V(...p)), t => r * lerp(1, taper, t), { seg: 9, relief: 0.5, seed }), color, { blotch: 0.12, size: 0.35, seed, under: 0.75 });
  const near = (rig, x, y) => rig ? Math.hypot(rig.pos.x - x, rig.pos.y - y) : 99;

  // =========================================================
  // ROOTS (0–3)
  // =========================================================
  k.ledge(-16, 16, 0, 0.3, 'wood', { cp: 0 });
  for (const [a, c, b, r0, r1, o] of [
    [[-1.05, 2.5, -0.3], [-2.3, 0.62, 0.05], [-6.4, -0.32, 0.9], 0.52, 0.12, { rings: 60, flare: 0, vein: 0.36, seg: 18 }],
    [[-1.5, 0.75, -0.2], [-2.3, 0.2, 0.75], [-3.7, -0.32, 1.9], 0.34, 0.1, { noHold: true }],
    [[1.2, 2.2, -0.3], [2.5, 0.55, 0.0], [6.5, -0.32, 0.8], 0.5, 0.12, { rings: 60, flare: 0, vein: 0.36, seg: 18 }],
    [[1.6, 0.7, -0.2], [2.4, 0.18, 0.7], [3.9, -0.32, 1.7], 0.32, 0.1, { noHold: true }],
    [[-3.2, 0.24, 0.4], [-4.4, 0.05, 0.1], [-5.8, -0.3, -0.5], 0.2, 0.08, { noHold: true }],
    [[3.4, 0.2, 0.4], [4.7, 0.05, 0.0], [6.0, -0.3, -0.6], 0.19, 0.08, { noHold: true }],
  ]) branch(a, c, b, r0, r1, { sink: 0.5, flare: 0.5, noCap: true, moss: 0.62, ...o });
  // the rest of the root flare, all the way round: buttresses that leave the trunk low, hug the ground and dive in
  {
    const O = V(AX(0), 0, AZ(0)), Rb = R(0);
    for (const [deg, len] of [[88, 4.6], [-92, 4.2], [124, 3.8], [-128, 4.4], [156, 4.0], [-160, 3.6], [180, 4.2]]) {
      const th = deg * Math.PI / 180, d = V(Math.sin(th), 0, Math.cos(th)), side = V(d.z, 0, -d.x).multiplyScalar((rand() - 0.5) * 0.9);
      const at = (k, y) => O.clone().addScaledVector(d, k).add(V(0, y, 0));
      const pts = [at(Rb * 0.5, 1.7), at(Rb * 0.9, 0.5), at(Rb + 0.8, 0.05).add(side), at(Rb + len * 0.6, -0.05).addScaledVector(side, -0.6), at(Rb + len, -0.35)];
      add('bark', barkTube(pts, t => lerp(0.1, 0.6, (1 - t) ** 1.7) * Math.min(1, 0.55 + t * 2.5), { seg: 12, moss: 0.6, seed: deg, rings: 26 }));
    }
  }
  fungus(-0.55, 1.95, 0.55, 0); fungus(0.7, 2.85, 0.45, 2); fungus(-0.2, 3.7, 0.4, 1);
  knot(0.45, 1.25, 1, 'plank'); knot(-0.7, 0.85, 0.9, 'pocket'); knot(0.05, 2.4, 1, 'knot');

  // =========================================================
  // TRUNK (3–10): knots, ivy, nailed slats, an owl's hollow
  // =========================================================
  // an old ladder of boards nailed up toward the treehouse; around the owl's hollow the wood is cracked and pecked
  [[-0.35, 4.6, 'plank'], [0.5, 5.3, 'plank'], [-0.55, 6.05, 'crack'], [0.25, 6.8, 'plank'], [-0.2, 7.6, 'crack'], [0.6, 9.2, 'pocket'], [-0.45, 9.85, 'pocket'], [0.1, 10.5, 'plank']]
    .forEach(([x, y, kind]) => knot(x, y, 1, kind));
  // ivy lies on the bark: a woody stem worth grabbing, runners, and leaves that follow the trunk round
  {
    const out = leaves(), T = ['#2C7446', '#3F9050', '#62AE50', '#93C85A'].map(K), r = rng(77);
    const cling = (path, per, size, spread, stem) => {
      const c = new THREE.CatmullRomCurve3(path.map(([x, y]) => V(x, y, 0))), L = c.getLength(), on = (p, h) => V(p.x, p.y, trunkFront(p.x, p.y) + h);
      const pts = c.getSpacedPoints(Math.ceil(L / 0.22)).map((p, i) => on(p, stem * 0.75));
      add('bark', weather(barkTube(pts, t => stem * lerp(1, 0.5, t) * (1 - 0.92 * sm(0.75, 1, t)), { seg: 7, relief: 0.4, rings: pts.length * 2 }), '#7A5B3C', { blotch: 0.15, size: 0.3 }));
      for (let i = 0, n = Math.ceil(L * per); i < n; i++) {
        const t = (i + r()) / n, p = c.getPointAt(clamp(t, 0, 1)); p.x += (r() - 0.5) * 2 * spread; p.y += (r() - 0.5) * spread;
        const u = clamp((p.x - AX(p.y)) / R(p.y), -0.97, 0.97), N = V(u, 0.12, Math.sqrt(1 - u * u)).normalize(), o = on(p, 0.035 + r() * 0.04), w = Math.floor(r() * 4);
        leaf(out, o, V((r() - 0.5) * 1.7, -0.85, 0.18 + r() * 0.2).normalize(), N, size * (0.6 + r() * 0.7), T[w], N, IVY);
      }
    };
    const main = [[-1.05, 2.2], [-0.7, 3.5], [-0.95, 4.9], [-0.55, 6.4], [-0.8, 7.8], [-0.4, 9.0]];
    cling([[-1.5, 0.75], [-1.35, 1.5], ...main], 11, 0.17, 0.17, 0.055);
    cling([[-1.35, 1.4], [-1.6, 2.6], [-1.45, 3.8], [-1.7, 5.0], [-1.6, 6.0]], 17, 0.18, 0.22, 0.035);
    cling([[-0.92, 4.7], [-1.3, 5.7], [-1.35, 7.0], [-1.6, 8.1]], 13, 0.17, 0.2, 0.03);
    cling([[-0.6, 7.3], [-1.1, 8.4], [-1.25, 9.7], [-1.05, 10.6]], 12, 0.16, 0.18, 0.028);
    add('prop', leafGeo(out));
    for (let i = 0; i < main.length - 1; i++) { const [x1, y1] = main[i], [x2, y2] = main[i + 1]; k.hold(x1, y1, x2, y2, (trunkFront(x1, y1) + trunkFront(x2, y2)) / 2 + 0.1, 'plastic'); }
  }
  // owl hollow: the owl dozes until you come close, then follows you with its head
  {
    const x = 0.55, y = 8.25, z = trunkFront(x, y);
    pocket(x, y, 0.3, 0.39, 0.1);
    k.ledge(x - 0.24, x + 0.24, y - 0.36, z + 0.1, 'wood');
    const owl = new THREE.Group(), head = new THREE.Group(), fur = '#A9825A', dark = '#7C5A3A', pale = '#F0DDB8';
    owl.userData.prop = true;
    part([
      egg(0.17, 0.2, 0.13, (a, b, c) => c > 0.25 && Math.abs(a) < 0.72 && b < 0.75 ? (Math.sin(b * 13) + Math.cos(a * 11 + Math.floor(b * 4)) > 1.0 ? '#B98E5E' : pale) : fur),
      ...[-1, 1].flatMap(s => [
        egg(0.05, 0.16, 0.1, (a, b) => Math.sin(b * 14) > 0.4 ? '#C59A68' : dark, s * 0.155, -0.02, 0.01, { rz: s * 0.14 }),
        ...[-1, 0, 1].map(j => egg(0.014, 0.012, 0.03, '#E8A33A', s * 0.07 + j * 0.022, -0.19, 0.11)),
      ]),
    ], owl);
    head.position.set(0, 0.22, 0.02); owl.add(head);
    const eyes = [], lids = [], tuftShape = [[-0.03, 0], [0.03, 0], [0.012, 0.13]];
    part([
      egg(0.165, 0.135, 0.13, (a, b) => b > 0.55 ? dark : fur),
      ...[-1, 1].flatMap(s => [
        egg(0.082, 0.086, 0.03, (a, b) => a * a + b * b > 0.72 ? '#C9A574' : pale, s * 0.068, -0.005, 0.105, { ry: s * 0.25 }),
        place(paint(plate(tuftShape, 0.04, { bevel: 0.01 }), (a, b) => b > 0.05 ? dark : fur), s * 0.1, 0.09, 0.02, { rz: -s * 0.4 }),
        egg(0.07, 0.016, 0.03, dark, s * 0.06, 0.068, 0.13, { rz: s * 0.35 }),
      ]),
      place(paint(turned([[0.024, 0], [0.02, 0.025], [0, 0.062]], 10), () => '#E8A33A'), 0, -0.02, 0.135, { rx: Math.PI - 0.5 }),
    ], head);
    for (const s of [-1, 1]) {
      const eye = part(join([egg(1, 1, 1, '#FFD63D'), egg(0.58, 0.58, 0.5, '#17120E', 0, 0, 0.62), egg(0.17, 0.17, 0.12, '#FFFFFF', -0.2, 0.26, 1.05)]), head); eye.scale.setScalar(0.0425); eye.position.set(s * 0.065, 0.005, 0.125);
      const lid = part(egg(0.5, 0.5, 0.5, dark), head); lid.position.set(s * 0.065, 0.005, 0.13);
      eyes.push(eye); lids.push(lid);
    }
    const home = V(x, y - 0.1, z - 0.02);
    owl.position.copy(home);
    root.add(owl);
    let lastHoot = -99, doze = 1, hide = 0, duck = 0, wide = 0;
    startle.push((sx, sy, r) => {
      if (Math.hypot(sx - x, sy - y) > r) return;
      if (hide <= 0 && k.time - lastHoot > 1.5) { lastHoot = k.time; hoot(0.16); }
      hide = 2.5; wide = 4.5; doze = 0;
    });
    k.anim((dt, t, rig) => {
      const d = near(rig, x, y);
      hide -= dt; wide -= dt;
      duck += ((hide > 0 ? 1 : 0) - duck) * Math.min(1, dt * (hide > 0 ? 14 : 2.5));
      owl.position.set(home.x, home.y - 0.08 * duck, home.z - 0.42 * duck);
      for (const e of eyes) e.scale.setScalar(0.0425 * (wide > 0 ? 1.3 : 1));
      doze += ((d < 5 || wide > 0 ? 0 : 1) - doze) * Math.min(1, dt * 1.5);
      const lid = wide > 0 ? 0 : Math.max((t % 4.3) < 0.14 ? 1 : 0, doze * 0.55);
      for (const l of lids) { l.scale.set(0.098, 0.098 * Math.max(0.01, lid), 0.11); l.position.y = 0.005 + 0.049 * (1 - lid); }
      let turn = rig && d < 9 ? clamp((rig.pos.x - x) * 0.5, -1.1, 1.1) : 0;
      if (d >= 5 && t % 11 > 9) turn = (Math.floor(t / 11) % 2 ? 1 : -1) * 1.9;
      head.rotation.y += (turn - head.rotation.y) * Math.min(1, dt * 5);
      head.rotation.x = rig && d < 9 ? clamp((y - rig.pos.y) * 0.12, -0.35, 0.35) : 0;
      head.rotation.z = Math.sin(t * 0.8) * 0.08 + (d < 3 ? Math.sin(t * 2.1) * 0.12 : 0);
      owl.scale.y = 1 + Math.sin(t * 1.6) * 0.015;
      if (d < 2.4 && t - lastHoot > 12) { lastHoot = t; hoot(); }
    });
  }

  // =========================================================
  // TREEHOUSE (checkpoint) on the right, rope ladder down
  // =========================================================
  const TY = 11;
  {
    const x1 = 0.7, x2 = 5.1, r = rng(23), tones = [C.wood, '#BE8D55', '#D6AC74', C.grey, '#C2955F'], tone = () => tones[Math.floor(r() * tones.length)];
    const stand = (len, w, th, color, x, y, z, seed, o = {}) => add('wood', place(place(board(len, w, th, color, seed), 0, 0, 0, { rz: Math.PI / 2 }), x, y, z, o)); // a board on end, foot at y
    // deck: boards of every length laid front to back over hewn joists and a log
    for (let x = x1; x < x2 - 0.1;) { const w = 0.24 + r() * 0.12, d = 2.62 + r() * 0.12; add('wood', place(board(d, 0.075, w - 0.014, tone(), Math.ceil(x * 40)), x + w / 2, TY - 0.0375 - r() * 0.008, -2.1 + d / 2, { ry: Math.PI / 2 })); x += w; }
    add('wood', place(board(x2 - x1 + 0.1, 0.17, 0.16, C.woodDark, 5), (x1 + x2) / 2, TY - 0.16, 0.42));
    k.solidBox(x1, x2, TY - 0.22, TY, 0.55);
    k.ledge(x1 + 0.05, x2 - 0.05, TY, 0.55, 'wood', { cp: 1 });
    // knee braces: rough logs from the deck's outer edge down into the trunk, bound to the joists
    const sideX = (y, z) => AX(y) + Math.sqrt(Math.max(0, R(y) ** 2 - (z - AZ(y)) ** 2));
    for (const [x, z] of [[4.75, -1.85], [4.7, -0.95], [3.7, 0.05]]) {
      const yb = TY - 1.9, zb = Math.min(z, -0.25), a = V(x + 0.1, TY - 0.14, z), b = V(sideX(yb, zb) - 0.3, yb - 0.05, zb);
      add('bark', barkTube([a, a.clone().lerp(b, 0.5).add(V(0, -0.07, 0)), b], t => 0.085 + 0.03 * t, { seg: 10, moss: 0.3, seed: x }));
      add('wood', place(board(x - x1, 0.12, 0.13, C.woodDark, 9), (x1 + x) / 2, TY - 0.14, z));
      add('wood', place(lashing(0, 0, 0, 0.12, 'x', 5), x - 0.12, TY - 0.2, z, { rz: 0.5 }));
    }
    // railing of crooked sticks, tied on (not solid: you can stand on the deck behind it)
    add('wood', pole([[x1 - 0.08, TY + 0.94, 0.47], [1.8, TY + 0.955, 0.48], [3.1, TY + 0.94, 0.46], [4.2, TY + 0.955, 0.48], [x2 + 0.14, TY + 0.95, 0.47]], 0.055, '#CFA36B', 3));
    add('wood', pole([[x1 - 0.04, TY + 0.36, 0.46], [2.9, TY + 0.31, 0.47], [x2 + 0.08, TY + 0.38, 0.46]], 0.034, C.woodDark, 4));
    [x1 + 0.06, 1.55, 2.45, 3.35, 4.25, x2 - 0.05].forEach((x, i) => {
      const lean = (r() - 0.5) * 0.09;
      add('wood', pole([[x - lean, TY - 0.2, 0.5], [x + (r() - 0.5) * 0.05, TY + 0.45, 0.48], [x + lean, TY + 1.0 + r() * 0.1, 0.47]], 0.05, i % 2 ? C.grey : C.woodDark, i + 6));
      add('wood', lashing(x + lean, TY + 0.945, 0.475, 0.062, 'x', 5));
      if (i < 5) for (const f of [0.34, 0.67]) add('wood', pole([[x + 0.9 * f, TY - 0.02, 0.47], [x + 0.9 * f + (r() - 0.5) * 0.14, TY + 0.92, 0.47]], 0.022, tone(), i * 3 + f));
    });
    k.ledge(x1 + 0.05, x2 - 0.05, TY + 1.0, 0.5, 'wood', { cp: 1 });
    // the hut: upright boards, no two alike, over a dark inside; the gable end follows the roof
    const ridge = TY + 3.46, slope = 0.92, wallN = [];
    add('wood', place(paint(new THREE.BoxGeometry(2.9, 2.6, 1.86), () => '#3B281A'), 3.0, TY + 1.28, -1.0));
    for (let x = 1.5; x < 4.46;) { const w = Math.min(4.5 - x, 0.25 + r() * 0.16); stand(2.42 + r() * 0.08, w - 0.02, 0.06, tone(), x + w / 2, TY + 1.24, -0.035 + r() * 0.02, Math.ceil(x * 30), { rz: (r() - 0.5) * 0.012 }); wallN.push(x + w / 2); x += w; }
    for (const [i, x] of wallN.entries()) if (i % 2) nail(x, TY + 2.2, 0.01, 0.03), nail(x + 0.04, TY + 0.22, 0.01, 0.03);
    for (let z = -2; z < -0.02;) { const w = Math.min(-z, 0.27 + r() * 0.12), h = 3.36 - slope * Math.abs(z + w / 2 + 1); stand(h, w - 0.02, 0.06, tone(), 4.5, TY + h / 2, z + w / 2, Math.ceil(20 - z * 30), { ry: Math.PI / 2 }); z += w; }
    add('wood', pole([[4.52, TY, 0.0], [4.5, TY + 1.3, 0.02], [4.53, TY + 2.45, 0.0]], 0.06, C.woodDark, 12)); add('wood', pole([[1.48, TY, 0.0], [1.52, TY + 1.3, 0.02], [1.47, TY + 2.45, 0.0]], 0.055, C.woodDark, 13));
    k.solidBox(1.5, 4.5, TY, TY + 2.5, 0.02);
    // door: three boards with a round top, strap hinges, a moon to look through
    const arch = x => 1.47 + Math.sqrt(Math.max(0, 0.29 ** 2 - x * x));
    for (const i of [-1, 0, 1]) add('wood', place(weather(rough(plate([[i * 0.184 - 0.086, 0], [i * 0.184 + 0.086, 0], ...[0.086, 0.043, 0, -0.043, -0.086].map(d => [i * 0.184 + d, arch(i * 0.184 + d)])], 0.055, { bevel: 0.012 }), { amount: 0.006, size: 0.2, seed: i + 3 }), i ? '#CB503E' : '#D9604A', { blotch: 0.12, size: 0.3, seed: i + 3 }), 1.975, TY + 0.03, 0.035));
    add('wood', pole([[1.655, TY, 0.04], [1.645, TY + 0.8, 0.045], [1.66, TY + 1.5, 0.04], [1.78, TY + 1.74, 0.045], [1.975, TY + 1.83, 0.05], [2.17, TY + 1.74, 0.045], [2.29, TY + 1.5, 0.04], [2.305, TY + 0.8, 0.045], [2.3, TY, 0.04]], 0.04, C.woodDark, 15, 1));
    for (const y of [0.4, 1.3]) { add('prop', place(paint(plate([[0, -0.035], [0.4, -0.015], [0.46, 0], [0.4, 0.015], [0, 0.035]], 0.02, { bevel: 0.005 }), () => C.iron), 1.72, TY + y, 0.075)); nail(1.77, TY + y, 0.09, 0.03); nail(2.0, TY + y, 0.09, 0.03); }
    add('prop', place(paint(plate(Array.from({ length: 22 }, (_, i) => { const a = i < 12 ? lerp(0.9, TAU - 0.9, i / 11) : lerp(TAU - 1.25, 1.25, (i - 12) / 9), q = i < 12 ? 0.09 : 0.075, o = i < 12 ? 0 : 0.033; return [o + Math.cos(a) * q, Math.sin(a) * q]; }), 0.012, { bevel: 0.002 }), () => '#FFE27A'), 1.965, TY + 1.5, 0.072));
    add('prop', place(paint(new THREE.TorusGeometry(0.045, 0.012, 8, 16), () => '#E9B044'), 2.17, TY + 0.85, 0.085));
    add('prop', place(weather(block(0.7, 0.05, 0.3, { bevel: 0.02, wear: 0.02 }), '#8FA05A', { blotch: 0.2, size: 0.1 }), 1.97, TY + 0.02, 0.22));
    // window: the lit den inside, crossed sticks, checked curtains stirring, painted shutters, a sill to hang from
    const den = k.mesh(new THREE.PlaneGeometry(0.8, 0.8), toon('#fff', { map: canvasTex(256, 256, (g, w) => {
      g.fillStyle = '#7A4A2B'; g.fillRect(0, 0, w, w);
      const q = g.createRadialGradient(150, 60, 10, 150, 60, 230); q.addColorStop(0, '#FFE9A8'); q.addColorStop(0.3, '#F6B45C'); q.addColorStop(1, 'rgba(90,50,30,0)'); g.fillStyle = q; g.fillRect(0, 0, w, w);
      g.fillStyle = '#5B361F'; g.fillRect(20, 128, 100, 9);
      ['#D94B3A', '#4FA7A0', '#F2CC5B', '#6A73B8', '#E98C5A'].forEach((c, i) => { g.fillStyle = c; g.fillRect(28 + i * 15, 88 + (i * 7) % 11, 12, 40 - (i * 7) % 11); });
      g.strokeStyle = '#3A2314'; g.lineWidth = 4; g.beginPath(); g.moveTo(150, 0); g.lineTo(150, 40); g.stroke(); g.fillStyle = '#FFF7D8'; g.beginPath(); g.arc(150, 54, 15, 0, 7); g.fill();
    }) }));
    den.position.set(2.85, TY + 1.55, 0.005); den.userData.prop = true;
    const WX = 2.85, WY = TY + 1.55;
    add('wood', pole([[WX - 0.55, WY + 0.44, 0.05], [WX, WY + 0.47, 0.06], [WX + 0.56, WY + 0.43, 0.05]], 0.05, C.woodDark, 21));
    for (const s of [-1, 1]) add('wood', pole([[WX + s * 0.42, WY - 0.4, 0.04], [WX + s * 0.41, WY, 0.05], [WX + s * 0.43, WY + 0.44, 0.04]], 0.038, C.woodDark, 22 + s));
    add('prop', pole([[WX - 0.4, WY + 0.02, 0.04], [WX + 0.4, WY - 0.01, 0.04]], 0.018, C.wood, 25)); add('prop', pole([[WX, WY - 0.4, 0.04], [WX + 0.01, WY + 0.42, 0.04]], 0.018, C.wood, 26));
    add('wood', place(board(1.06, 0.09, 0.2, '#B98A54', 27), WX, TY + 1.105, 0.09)); k.ledge(2.35, 3.35, TY + 1.15, 0.18, 'wood');
    const gingham = canvasTex(64, 64, (g, w) => { g.fillStyle = '#FFF6E0'; g.fillRect(0, 0, w, w); g.fillStyle = 'rgba(217,75,58,0.55)'; for (let i = 0; i < 4; i++) { g.fillRect(i * 16, 0, 8, w); g.fillRect(0, i * 16, w, 8); } });
    const curtains = [-1, 1].map(s => { const c = cloth(root, 0.27, 0.72, gingham, { nx: 10, ny: 6, amp: 0.03, freq: 2.1, len: 34, top: true }); c.position.set(WX + (s < 0 ? -0.4 : 0.13), WY + 0.4, 0.045); return c; });
    for (const o of [-0.085, 0.085]) stand(0.84, 0.16, 0.04, o < 0 ? C.teal : '#5FB3A8', WX + 0.6 + o, WY, 0.045, 32 + o * 10, { rz: -0.03 }); // one shutter left
    for (const y of [-0.25, 0.25]) add('wood', place(board(0.32, 0.07, 0.03, '#3F8C86', 33), WX + 0.6, WY + y, 0.075, { rz: -0.03 }));
    // a bear on the sill, watching
    part([egg(0.075, 0.085, 0.06, '#B77B45'), egg(0.045, 0.05, 0.02, '#E8C08C', 0, -0.005, 0.05), egg(0.07, 0.062, 0.058, '#C48850', 0, 0.12, 0.01), egg(0.03, 0.024, 0.024, '#F0CF9E', 0, 0.105, 0.06), egg(0.012, 0.009, 0.009, '#2A1A12', 0, 0.115, 0.083),
      ...[-1, 1].flatMap(s => [egg(0.026, 0.026, 0.015, '#A96C39', s * 0.055, 0.17, 0.01), egg(0.009, 0.011, 0.008, '#2A1A12', s * 0.027, 0.135, 0.062), egg(0.025, 0.055, 0.025, '#B77B45', s * 0.085, 0.02, 0.025, { rz: s * 0.6 }), egg(0.032, 0.03, 0.055, '#C48850', s * 0.05, -0.07, 0.06)])], root).position.set(WX + 0.3, TY + 1.25, 0.1);
    // hand-painted sign
    const sign = k.mesh(place(block(0.78, 0.46, 0.05, { bevel: 0.015, wear: 0.012, seed: 4 }), 0, 0, 0), toon('#fff', { map: canvasTex(384, 224, (g, w, h) => {
      g.fillStyle = '#F3DDB0'; g.fillRect(0, 0, w, h); g.fillStyle = '#E3C48C'; for (const y of [0, 74, 150]) g.fillRect(0, y, w, 5);
      g.textAlign = 'center'; g.fillStyle = '#D2402F'; g.font = '700 74px "Chalkboard SE", "Comic Sans MS", ' + FONT; g.save(); g.translate(w / 2, 88); g.rotate(-0.05); g.fillText('KEEP', 0, 0); g.restore(); g.save(); g.translate(w / 2, 172); g.rotate(0.04); g.fillStyle = '#2F5FA8'; g.fillText('CLIMBIN', 0, 0); g.restore();
    }) }));
    { const u = sign.geometry.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) / 0.78 + 0.5, u.getY(i) / 0.46 + 0.5); }
    sign.position.set(4.1, TY + 1.95, 0.035); sign.rotation.z = -0.07; sign.userData.prop = true; nail(3.79, TY + 2.12, 0.065); nail(4.42, TY + 2.08, 0.065);
    // roof: crooked round-tailed shingles, mended with whatever was about
    const pitch = Math.atan2(slope, 1), RL = Math.hypot(1, slope) + 0.15, sh = [], red = [C.roof, '#C94032', '#E25E45', '#D2563C'];
    for (const s of [-1, 1]) {
      add('wood', place(paint(new THREE.BoxGeometry(3.55, 0.06, RL), () => '#5A3423'), 3.0, ridge - 0.05 - RL / 2 * Math.sin(pitch), -1.0 + s * RL / 2 * Math.cos(pitch), { rx: s * pitch }));
      for (let row = 0; row < 7; row++) for (let i = 0; i < 12; i++) {
        const d = RL - 0.12 - row * 0.225, x = 1.2 + (i + (row % 2 ? 0.5 : 0) + 0.2) * 0.305 + (r() - 0.5) * 0.03, q = r();
        if (x > 4.86 || d < 0.05) continue;
        sh.push({ x, y: ridge + 0.02 - d * Math.sin(pitch), z: -1 + s * d * Math.cos(pitch), rx: s > 0 ? pitch - Math.PI / 2 - 0.09 : Math.PI / 2 - pitch + 0.09, rz: (r() - 0.5) * 0.13, sx: 0.94 + r() * 0.12, sy: 1, sz: 1, color: q < 0.05 ? C.teal : q < 0.13 ? '#D9B07A' : red[Math.floor(r() * 4)] });
      }
    }
    scatter(k, paint(plate([[-0.15, 0.2], [-0.15, -0.06], [-0.13, -0.13], [-0.075, -0.18], [0, -0.2], [0.075, -0.18], [0.13, -0.13], [0.15, -0.06], [0.15, 0.2]], 0.036, { bevel: 0.01 }), () => '#fff'), sh, { prop: true }); // too thin to hold: the slope under them is what counts
    add('wood', pole([[1.05, ridge + 0.06, -1], [2.2, ridge + 0.02, -1], [3.6, ridge + 0.035, -1], [4.98, ridge + 0.08, -1]], 0.075, '#A83A2D', 41, 1));
    add('wood', place(board(3.72, 0.15, 0.2, '#A8402F', 42), 3.0, TY + 2.445, 0.2, { rz: 0.006 }));
    k.ledge(1.2, 4.8, TY + 2.52, 0.3, 'wood');
    k.solidBox(1.15, 4.85, TY + 2.38, TY + 3.4, 0.3);
    // stovepipe: someone is making cocoa
    add('prop', join([place(paint(turned([[0.12, 0], [0.12, 0.05], [0.085, 0.07], [0.085, 0.42], [0.1, 0.43], [0.1, 0.47], [0.085, 0.48], [0.085, 0.8]], 14), (a, b) => b < 0.06 || Math.abs(b - 0.45) < 0.03 ? '#4A525C' : '#77828E'), 3.1, ridge - 0.42, -0.62, { rz: -0.07 }), place(paint(turned([[0.17, 0], [0.18, 0.02], [0.03, 0.14], [0, 0.17]], 14), () => '#4A525C'), 3.16, ridge + 0.44, -0.62, { rz: 0.1 })]));
    {
      const N = 5, puff = scatter(k, heap(billows(5, 7, { spread: 0.24, ball: 0.24 }), 4, () => '#FFF8EC'), Array.from({ length: N }, () => ({ x: 0, y: -50, z: 0 })), { prop: true, shadow: false }), M = new THREE.Matrix4(), Qt = new THREE.Quaternion(), P = V(), S = V(), ax = V(0, 0, 1);
      puff.frustumCulled = puff.receiveShadow = false;
      k.anim((dt, t, rig) => {
        if (rig && near(rig, 3, TY + 4) > 14) return;
        for (let i = 0; i < N; i++) { const q = (t * 0.09 + i / N) % 1, s = (0.2 + q * 0.6) * Math.min(1, (1 - q) * 5) * Math.min(1, q * 12); puff.setMatrixAt(i, M.compose(P.set(3.18 + q * q * 1.6 + Math.sin(q * 9 + i) * 0.08 + gustAt(t) * q * 1.5, ridge + 0.62 + q * 2.6, -0.62 - q * 0.5), Qt.setFromAxisAngle(ax, q * 2 + i), S.setScalar(s))); }
        puff.instanceMatrix.needsUpdate = true;
      });
    }
    // flag
    add('wood', pole([[4.72, TY + 2.9, -1.05], [4.7, TY + 3.7, -1.05], [4.75, TY + 4.55, -1.05]], 0.028, C.woodDark, 44));
    const flag = cloth(root, 0.72, 0.44, canvasTex(192, 120, (g, w, h) => { g.fillStyle = '#3F6FC4'; g.fillRect(0, 0, w, h); g.fillStyle = '#FFE27A'; g.beginPath(); for (let i = 0; i < 20; i++) { const a = i / 20 * TAU, q = i % 2 ? 22 : 38; g.lineTo(w / 2 + Math.cos(a) * q, h / 2 + Math.sin(a) * q); } g.fill(); g.fillStyle = '#F6B84A'; g.beginPath(); g.arc(w / 2, h / 2, 19, 0, 7); g.fill(); g.fillStyle = '#D94B3A'; g.fillRect(150, 82, 26, 26); }));
    flag.position.set(4.76, TY + 4.5, -1.05);
    // bunting along the rail
    {
      const flags = [], cols = [C.roof, '#F2CC5B', C.teal, '#FFF1D2', '#E98C5A'], swag = [];
      for (let i = 0; i < 5; i++) for (let j = 0; j <= 5; j++) { const u = j / 5, x = lerp(x1 + 0.06, x2 - 0.05, (i + u) / 5), y = TY + 0.86 - 0.2 * (1 - (2 * u - 1) ** 2); if (j < 5 || i === 4) swag.push([x, y, 0.545]); if (j && j < 5) flags.push({ x, y: y - 0.004, z: 0.55, rz: (0.5 - u) * 0.5, ph: i + j, color: cols[(i * 4 + j) % 5] }); }
      add('prop', rope(swag, 0.009));
      scatter(k, paint(plate([[-0.062, 0], [0.062, 0], [0, -0.15]], 0.01, { bevel: 0.002 }), () => '#fff'), flags, { prop: true, sway: (t, it) => Math.sin(t * 2.4 + it.ph) * 0.1 + gustAt(t) * 0.5 });
    }
    // lantern under the eave, with two moths
    const lamp = new THREE.Group(), moths = []; lamp.position.set(4.74, TY + 2.4, 0.3); lamp.userData.prop = true; root.add(lamp);
    part([rope([[0, 0, 0], [0, -0.1, 0], [0, -0.2, 0]], 0.012), place(paint(turned([[0.02, 0.17], [0.03, 0.16], [0.035, 0.13], [0.1, 0.1], [0.105, 0.085], [0.085, 0.08]], 12), () => C.iron), 0, -0.36, 0), place(paint(turned([[0.095, 0], [0.105, 0.015], [0.105, 0.035], [0.085, 0.045]], 12), () => C.iron), 0, -0.52, 0),
      ...[0, 1, 2, 3].map(i => place(paint(new THREE.CylinderGeometry(0.008, 0.008, 0.22, 6), () => C.iron), Math.cos(i * 1.57 + 0.78) * 0.088, -0.38, Math.sin(i * 1.57 + 0.78) * 0.088))], lamp);
    const glass = new THREE.Mesh(turned([[0.06, 0], [0.078, 0.05], [0.078, 0.13], [0.055, 0.19]], 14), new THREE.MeshBasicMaterial({ color: '#FFD873' })); glass.position.y = -0.48; lamp.add(glass);
    for (const i of [0, 1]) { const m = part([place(paint(plate([[0, 0], [0.05, 0.04], [0.06, 0], [0.03, -0.035]], 0.004, { bevel: 0 }), () => '#F3E4C4'), 0, 0, 0), place(paint(plate([[0, 0], [-0.03, -0.035], [-0.06, 0], [-0.05, 0.04]], 0.004, { bevel: 0 }), () => '#E2CDA2'), 0, 0, 0)], lamp); moths.push(m); }
    // rope ladder hanging off the deck, a bucket for hauling things up
    const lx = 4.3, side = [];
    for (const dx of [-0.2, 0.2]) add('wood', rope([[lx + dx, TY + 0.02, 0.44], [lx + dx, TY - 0.05, 0.62], [lx + dx * 1.05, TY - 1.3, 0.53], [lx + dx * 0.96, TY - 2.8, 0.52]], 0.024));
    for (let y = TY - 2.6; y < TY - 0.2; y += 0.38) {
      side.push(y); add('wood', pole([[lx - 0.26, y + (r() - 0.5) * 0.03, 0.535], [lx + 0.26, y + (r() - 0.5) * 0.03, 0.535]], 0.034, side.length % 3 ? C.woodDark : C.wood, y, 1));
      for (const dx of [-0.2, 0.2]) add('prop', lashing(lx + dx, y, 0.535, 0.034, 'x', 2));
      k.ledge(lx - 0.18, lx + 0.18, y + 0.03, 0.52, 'wood');
    }
    const pail = new THREE.Group(); pail.position.set(5.22, TY - 0.05, 0.3); pail.userData.prop = true; root.add(pail);
    part([rope([[0, 0.05, 0], [0, -0.8, 0], [0, -1.55, 0]], 0.016), place(paint(turned([[0, 0], [0.11, 0], [0.115, 0.02], [0.15, 0.24], [0.162, 0.245], [0.162, 0.27], [0.14, 0.265], [0.125, 0.14], [0, 0.13]], 18), (a, b) => b > 0.235 ? '#5F6A75' : Math.abs(b - 0.12) < 0.05 ? '#C9D3DA' : '#9FACB7'), 0, -1.9, 0),
      place(paint(new THREE.TorusGeometry(0.155, 0.009, 6, 18, Math.PI), () => C.iron), 0, -1.64, 0, { sy: 0.62 }), ...[[-0.05, 0.02], [0.06, 0.04], [0.0, -0.06]].map(([a, c]) => egg(0.062, 0.058, 0.062, (x, y) => y > 0.8 ? '#7A4A2B' : '#D8412F', a, -1.65, c))], pail);
    k.anim((dt, t, rig) => {
      if (rig && near(rig, 3, TY + 1) > 13) return;
      const g = gustAt(t);
      flag.wave(t, g); curtains[0].wave(t, g); curtains[1].wave(t + 2, g);
      lamp.rotation.z = Math.sin(t * 1.7) * 0.06 + g * 0.3 * Math.sin(t * 4); lamp.rotation.x = Math.sin(t * 1.3) * 0.05;
      pail.rotation.z = Math.sin(t * 1.1) * 0.035 + g * 0.12;
      glass.material.color.setRGB(1, 0.7 + 0.03 * Math.sin(t * 9) + 0.02 * Math.sin(t * 23), 0.2);
      moths.forEach((m, i) => { const a = t * (2.1 + i * 0.7) + i * 3; m.position.set(Math.cos(a) * 0.24, -0.4 + Math.sin(a * 1.7) * 0.13, 0.05 + Math.sin(a) * 0.2); m.rotation.set(0.5, Math.sin(t * 31 + i) * 1.0, a); });
    });
  }

  // =========================================================
  // LOWER BOUGHS (13.5–20)
  // =========================================================
  // above the treehouse the trunk is old and gnarled: burls and knots, and it splits as it nears the fork
  [[0.2, 12.2, 'knot'], [-0.4, 12.9, 'burl'], [0.35, 13.7, 'knot'], [0.55, 14.45, 'knot'], [-0.3, 15.2, 'burl'], [0.45, 16.0, 'pocket'], [-0.5, 17.1, 'burl']]
    .forEach(([x, y, kind]) => knot(x, y, 1, kind));
  const leftBough = branch([-0.4, 14.6, 0], [-3.6, 15.9, 0.15], [-7.6, 17.4, 0.1], 0.55, 0.18, { moss: 0.62 });
  const rightBough = branch([0.5, 16.7, 0], [3.6, 17.9, 0.15], [7.2, 18.8, 0.1], 0.5, 0.16, { moss: 0.55 });
  branch([0.3, 14.65, 0], [1.6, 15.15, 0.1], [2.8, 15.65, 0.05], 0.24, 0.1);
  branch([-0.3, 16.1, 0], [-1.7, 16.9, 0.1], [-2.7, 17.9, 0.05], 0.22, 0.09);
  // PUZZLE 1, stand tall: from the big bough the bark is bare up to the fork. Foot on the stub, both feet onto the log
  // the hands were holding, let go and stand up
  step(0.45, 18.7, 0.62, 5);
  stub(0.98, 17.86, trunkFront(0.98, 17.95), 0.9); k.ledge(0.9, 1.08, 17.95, trunkFront(0.98, 17.95) + 0.16, 'wood');
  knot(-0.82, 19.87, 0.85); // too far to help from the log, but a foothold for climbing out onto the fork
  carve(HEART, -0.56, 19.4, 0.4);
  k.ledge(0.62, 1.7, 17.32, 0.25, 'wood', { cp: 2 });
  foliage(leftBough, 5, 1.05, 0.5); foliage(rightBough, 4, 1.05);
  sprays.push({ x: 2.8, y: 15.63, z: 0.1, s: 0.8, ph: 1 }, { x: -2.72, y: 17.9, z: 0.1, s: 0.9, ph: 2 });
  // rope swing hanging off the left bough
  {
    const sx = -4.2, sy = 16.05;
    const mv = k.mover(sx, sy, t => 0.14 * Math.sin(t * 1.4) + 0.12 * gustAt(t)), G = mv.group;
    for (const s of [-1, 1]) {
      add('wood', rope([[s * 0.25, 0.1, 0.4], [s * 0.255, -1.2, 0.41], [s * 0.25, -2.4, 0.4], [s * 0.27, -3.3, 0.4]], 0.026), G);
      add('wood', place(rough(paint(new THREE.SphereGeometry(0.052, 10, 8), () => C.rope), { amount: 0.02, size: 0.05 }), s * 0.27, -3.3, 0.4), G);
      const u = [...Array(60).keys()].map(i => i / 59).reduce((a, b) => Math.abs(leftBough.curve.getPoint(b).x - sx - s * 0.25) < Math.abs(leftBough.curve.getPoint(a).x - sx - s * 0.25) ? b : a), p = leftBough.curve.getPoint(u), T = leftBough.curve.getTangent(u);
      add('wood', place(lashing(0, 0, 0, leftBough.rad(u) + 0.02, 'x', 4), p.x, p.y, p.z, { rz: Math.atan2(-T.y, -T.x) })); // round the bough, so it stays put
    }
    add('wood', place(board(0.82, 0.055, 0.27, '#C0603F', 51, { blotch: 0.2, size: 0.18, top: 1.15 }), 0, -3.2, 0.4), G);
    k.hold(sx - 0.25, sy - 3.0, sx - 0.25, sy - 0.3, 0.42, 'plastic', { mover: mv });
    k.hold(sx + 0.25, sy - 3.0, sx + 0.25, sy - 0.3, 0.42, 'plastic', { mover: mv });
    k.hold(sx - 0.3, sy - 3.17, sx + 0.3, sy - 3.17, 0.45, 'wood', { mover: mv });
  }
  // a nest woven onto the right bough; the chicks stretch up and beg when someone comes by
  const perch = (br, u, up = 0) => { const p = br.curve.getPoint(u); return [p.x, p.y + br.rad(u) + up, p.z]; };
  {
    const [x, y, z] = perch(rightBough, 0.64, 0.04), r = rng(9), twigs = [];
    add('wood', place(weather(rough(turned([[0, -0.06], [0.2, -0.04], [0.31, 0.06], [0.32, 0.12], [0.24, 0.13], [0.16, 0.05], [0, 0.03]], 20), { amount: 0.03, size: 0.09, seed: 2 }), '#9A7343', { blotch: 0.25, size: 0.08 }), x, y, z, { sz: 0.85 }));
    for (let i = 0; i < 26; i++) { const a = i * 2.4, q = 0.28 + r() * 0.05; twigs.push(place(paint(new THREE.CylinderGeometry(0.017, 0.012, 0.28 + r() * 0.16, 6), () => ['#B58D56', '#7E5A33', '#D0AE72'][i % 3]), x + Math.cos(a) * q, y + r() * 0.13, z + Math.sin(a) * q * 0.85, { rz: Math.PI / 2 + (r() - 0.5) * 0.4, ry: -a + Math.PI / 2 + (r() - 0.5) * 0.7 })); }
    add('prop', join(twigs));
    const chicks = [-0.12, 0.0, 0.12].map((dx, i) => {
      const g = new THREE.Group(); g.position.set(x + dx, y + 0.1, z + 0.05 - i % 2 * 0.06); root.add(g);
      part([egg(0.055, 0.08, 0.055, '#B9A58C'), egg(0.05, 0.045, 0.047, '#CDBBA0', 0, 0.095, 0), ...[-1, 1].map(s => egg(0.01, 0.012, 0.008, '#17120E', s * 0.025, 0.105, 0.04)), ...[0, 1, 2].map(j => place(paint(new THREE.ConeGeometry(0.005, 0.04, 4), () => '#E9DEC8'), (j - 1) * 0.016, 0.15, 0, { rz: (1 - j) * 0.5 }))], g);
      const beak = part([place(paint(new THREE.ConeGeometry(0.028, 0.05, 4), () => '#F5B43C'), 0, 0.02, 0)], g); beak.position.set(0, 0.095, 0.05); beak.rotation.x = 1.1;
      return { g, beak, y: g.position.y };
    });
    let up = 0, cheep = 0;
    k.anim((dt, t, rig) => {
      const d = near(rig, x, y);
      if (rig && d > 14) return;
      up += ((d < 3.2 ? 1 : (t % 9) < 1.6 ? 0.5 : 0) - up) * Math.min(1, dt * 5);
      if (d < 3.2 && t > cheep) { cheep = t + 0.9 + Math.random() * 1.4; tweet(0.035); }
      chicks.forEach((c, i) => { const q = up * (0.75 + 0.25 * Math.sin(t * 9 + i * 2)); c.g.position.y = c.y + q * 0.1; c.g.rotation.z = Math.sin(t * 5 + i * 1.7) * 0.18 * up; c.beak.scale.set(1 + up * 0.5, 1, 1 + up * (0.6 + 0.6 * Math.sin(t * 14 + i))); });
    });
  }

  // =========================================================
  // FORK (checkpoint) + MIDDLE (21–28)
  // =========================================================
  const rightLeader = branch([0.5, 20.3, -0.3], [2.9, 25.5, -0.2], [4.3, 31.0, -0.3], 0.85, 0.3, { noHold: true, on: true, flare: 0, seg: 40, rings: 90, moss: 0.3 });
  rightLeader.curve.getPoints(40).forEach((p, i) => stems.push({ p, r: lerp(0.85, 0.3, i / 40) }));
  foliage(rightLeader, 5, 1.1, 0.5);
  add('bark', barkTube([V(0.1, 18.2, -1.0), V(0.45, 20.0, -0.62), V(1.35, 22.4, -0.42), V(2.0, 23.8, -0.5)], t => (0.95 - 0.3 * t) * (1 - 0.6 * sm(0.62, 1, t)), { seg: 34, rings: 44, seed: 4 })); // a gusset: the fork swells out of the trunk
  foliage(branch([4.2, 30.6, -0.3], [4.5, 32.2, -0.4], [5.1, 33.8, -0.5], 0.29, 0.07, { noHold: true, noCap: true, flare: 0.1 }), 4, 1.2, 0.35);
  // the crotch where it splits: leaf litter and moss in a hollow, wide enough to stand on
  const crotch = new THREE.SphereGeometry(0.5, 32, 24), cp = crotch.attributes.position;
  for (let i = 0; i < cp.count; i++) { const d = Math.max(0, -cp.getY(i)); cp.setXYZ(i, cp.getX(i) * (1 - d * 0.9), cp.getY(i) - d * d * 7, cp.getZ(i) * (1 - d * 1.1)); } // runs down into the trunk
  crotch.computeVertexNormals();
  add('bark', place(weather(rough(crotch, { amount: 0.07, size: 0.2, seed: 3 }), C.bark, { blotch: 0.14, size: 0.3, growth: C.moss[1], amount: 0.62 }), 0.1, 20.48, -0.02, { sx: 1.6, sy: 0.6, sz: 0.62 }));
  k.ledge(-0.55, 0.75, 20.75, 0.22, 'wood', { cp: 3 });
  // the left leader: a burl at the fork, woodpecker holes below the birdhouse, a board left from nailing it up
  knot(-0.62, 21.1, 0.9);
  ['burl', 'knot', 'crack', 'pocket', 'knot', 'pocket', 'knot', 'plank']
    .forEach((kind, i) => { const y = [21.6, 22.4, 23.2, 24.0, 24.8, 25.6, 26.4, 27.3][i]; knot(LX(y) + (i % 2 ? -0.28 : 0.3), y, 0.95, kind); });
  [0.2, 0.32, 0.44, 0.56, 0.68].forEach((t, i) => {
    const p = rightLeader.curve.getPoint(t), z = p.z + lerp(0.85, 0.3, t), x = p.x + (i % 2 ? -0.15 : 0.15);
    if (i % 2) stub(x, p.y - 0.12, z - 0.04, 1); else burl(x, p.y - 0.15, z - 0.06, 0.56, 0.36, 0.34, i);
    k.ledge(x - 0.12, x + 0.12, p.y, z + 0.06, 'wood');
  });
  fungus(-0.95, 25.15, 0.4, 2, leaderFront);
  const midL = branch([-1.2, 23.4, 0], [-3.2, 24.0, 0.1], [-5.6, 25.3, 0.0], 0.3, 0.12);
  const midR = branch([2.3, 24.4, 0], [3.9, 24.6, 0.1], [5.8, 25.6, 0.0], 0.26, 0.1);
  foliage(midL, 3, 0.95); foliage(midR, 3, 0.95);
  // birdhouse nailed to the leader; a blue tit pops out to look around
  {
    const x = -1.25, y = 26.9, z = plateFront(x, y, 0.2), sky = '#7CC4DC';
    const face = [[-0.25, -0.35], [0.25, -0.35], [0.25, 0.14], [0, 0.4], [-0.25, 0.14]], hole = Array.from({ length: 14 }, (_, i) => [Math.cos(-i / 14 * TAU) * 0.075, -0.09 + Math.sin(-i / 14 * TAU) * 0.075]);
    add('wood', place(weather(plate(face, 0.045, { bevel: 0.012, holes: [hole] }), sky, { blotch: 0.12, size: 0.2 }), x, y, z + 0.27));
    add('wood', place(weather(plate(face, 0.045), '#5FA6BF'), x, y, z - 0.05));
    for (const s of [-1, 1]) add('wood', place(board(0.32, 0.46, 0.04, '#6BB3CC', 60 + s), x + s * 0.225, y - 0.11, z + 0.1, { ry: Math.PI / 2 }));
    add('wood', place(board(0.54, 0.05, 0.42, C.woodDark, 62), x, y - 0.36, z + 0.12)); add('prop', place(paint(new THREE.BoxGeometry(0.38, 0.4, 0.02), () => '#2A1B14'), x, y - 0.1, z + 0.05));
    const roof = plate([[-0.06, 0.11], [-0.06, -0.06], [0, -0.1], [0.06, -0.06], [0.06, 0.11]], 0.025, { bevel: 0.007 });
    for (const s of [-1, 1]) {
      add('wood', place(board(0.44, 0.04, 0.48, '#A8402F', 64 + s), x + s * 0.165, y + 0.285, z + 0.11, { rz: -s * 0.78 }));
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) add('wood', place(paint(roof.clone(), () => ['#D94B3A', '#C94032', '#E8705A'][(i * 3 + j * 5) % 3]), 0, 0, 0, { rx: -Math.PI / 2 + 0.12 }).applyMatrix4(new THREE.Matrix4().makeRotationY(s * Math.PI / 2)).applyMatrix4(new THREE.Matrix4().makeRotationZ(-s * 0.78)).translate(x + s * (0.31 - i * 0.075), y + 0.17 + i * 0.075, z - 0.07 + j * 0.122));
    }
    add('prop', place(paint(new THREE.CylinderGeometry(0.012, 0.014, 0.13, 8), () => C.wood), x, y - 0.21, z + 0.34, { rx: Math.PI / 2 }));
    add('prop', place(paint(new THREE.TorusGeometry(0.082, 0.012, 8, 20), () => C.cream), x, y - 0.09, z + 0.295));
    k.ledge(x - 0.2, x + 0.2, y + 0.44, z + 0.15, 'wood');
    const tit = new THREE.Group();
    part([egg(0.052, 0.048, 0.05, (a, b, c) => b > 0.35 ? '#3E7BD0' : c > 0.2 && Math.abs(b - 0.05) < 0.16 ? '#2A3A5A' : b > -0.25 ? '#FFFFFF' : '#FFD84A'), egg(0.056, 0.05, 0.06, (a, b) => b > 0.2 ? '#7FA24B' : '#FFD84A', 0, -0.055, -0.03),
      ...[-1, 1].map(s => egg(0.008, 0.009, 0.006, '#101010', s * 0.026, 0.008, 0.043)), place(paint(new THREE.ConeGeometry(0.011, 0.035, 6), () => '#4A4038'), 0, -0.006, 0.062, { rx: Math.PI / 2 })], tit);
    tit.position.set(x, y - 0.09, z + 0.2); root.add(tit);
    let out = 0, wasOut = false, hide = 0;
    startle.push((sx, sy, r) => {
      if (Math.hypot(sx - x, sy - y) > r + 0.5) return;
      if (out > 0.3) tweet(0.07);
      hide = 4 + Math.random() * 2;
    });
    k.anim((dt, t) => {
      const want = (hide -= dt) > 0 ? 0 : (t + 2) % 7 < 3.4 ? 1 : 0;
      out += (want - out) * Math.min(1, dt * (want ? 4 : 10));
      tit.position.z = z + 0.18 + 0.13 * out;
      tit.rotation.y = Math.sin(t * 2.6) * 0.7 * out;
      tit.rotation.x = Math.sin(t * 5.3) * 0.15 * out;
      if (out > 0.9 && !wasOut) tweet(0.03);
      wasOut = out > 0.9;
    });
  }
  // squirrel: scurries along the right bough between the trunk and the nest, stops to sit up and nibble
  {
    const sq = new THREE.Group(), body = new THREE.Group(), head = new THREE.Group(), tail = new THREE.Group(), fur = '#C8743A', cream = '#F3D3A6';
    sq.userData.prop = true; sq.add(body); root.add(sq);
    part([egg(0.115, 0.082, 0.072, (a, b) => b < -0.35 ? cream : fur, 0.02, 0, 0), egg(0.085, 0.092, 0.078, (a, b) => b < -0.5 ? cream : '#BD6A33', -0.075, 0, 0)], body);
    head.position.set(0.15, 0.08, 0); body.add(head);
    part([egg(0.072, 0.062, 0.057, fur), egg(0.042, 0.032, 0.034, (a, b) => b < 0 ? cream : fur, 0.062, -0.014, 0), egg(0.013, 0.012, 0.013, '#3A2418', 0.102, -0.006, 0),
      ...[-1, 1].flatMap(s => [egg(0.013, 0.016, 0.009, '#17120E', 0.038, 0.017, s * 0.049), egg(0.005, 0.005, 0.004, '#FFFFFF', 0.043, 0.023, s * 0.056), egg(0.018, 0.042, 0.012, (a, b) => b > 0.4 ? '#8A4A22' : fur, -0.015, 0.075, s * 0.034, { rx: s * 0.2 })])], head);
    const legs = [[0.09, 1], [0.09, -1], [-0.08, 1], [-0.08, -1]].map(([lx, s]) => { const l = new THREE.Group(); l.position.set(lx, -0.06, s * 0.05); body.add(l); part([egg(0.026, 0.05, 0.022, '#A85E2C', 0, -0.03, 0), egg(0.034, 0.014, 0.02, '#A85E2C', 0.016, -0.075, 0)], l); return l; });
    tail.position.set(-0.14, 0.02, 0); body.add(tail);
    {
      const src = new THREE.CatmullRomCurve3([[0, 0, 0], [-0.09, 0.06, 0], [-0.11, 0.2, 0], [-0.05, 0.32, 0], [-0.1, 0.42, 0], [-0.17, 0.41, 0]].map(p => V(...p))), fr = src.computeFrenetFrames(22), a = K('#D9833F'), b = K('#F2C48C');
      part(skin(23, 15, (i, j) => { const t = i / 22, c = src.getPointAt(t), an = j % 14 / 14 * TAU, r = 0.085 * Math.sin(Math.PI * Math.min(1, t * 0.86 + 0.09)) ** 0.7 * (1 + 0.1 * Math.sin(an * 5 + i)), N = fr.normals[i], B = fr.binormals[i], u = Math.cos(an) * r, v = Math.sin(an) * r; return [c.x + N.x * u + B.x * v, c.y + N.y * u + B.y * v, (N.z * u + B.z * v) * 0.8, t > 0.7 ? b : a]; }, { wrap: true }), tail);
    }
    const br = rightBough, U0 = 0.12, U1 = 0.54, T = V(), P = V();
    const sqd = { u: 0.3, goal: 0.5, dir: 1, mode: 'run', timer: 0, speed: 0.12, sit: 0, alert: 0, from: 0 };
    startle.push((sx, sy, r) => {
      const q = sqd, p = br.curve.getPoint(q.u);
      if (Math.hypot(sx - p.x, sy - p.y) > r + 0.4) return;
      const end = [U0, U1].map(u => br.curve.getPoint(u)), far = Math.hypot(sx - end[0].x, sy - end[0].y) > Math.hypot(sx - end[1].x, sy - end[1].y) ? U0 : U1;
      if (q.alert <= 0) chitter();
      q.alert = 3.5; q.from = sx;
      if (Math.abs(far - q.u) > 0.03) { q.goal = far; q.mode = 'run'; q.speed = 0.4; } else { q.mode = 'sit'; q.timer = 3.5; }
    });
    k.anim((dt, t) => {
      const q = sqd;
      q.alert -= dt;
      if (q.mode === 'sit') {
        if ((q.timer -= dt) <= 0) {
          q.goal = U0 + Math.random() * (U1 - U0);
          if (Math.abs(q.goal - q.u) < 0.08) q.goal = q.u > (U0 + U1) / 2 ? U0 : U1;
          q.mode = 'run'; q.speed = 0.1 + Math.random() * 0.05;
        }
      } else {
        const step = Math.sign(q.goal - q.u) * q.speed * dt;
        q.dir = Math.sign(q.goal - q.u) || q.dir;
        if (Math.abs(q.goal - q.u) <= Math.abs(step)) { q.u = q.goal; q.mode = 'sit'; q.timer = q.alert > 0 ? 3.5 : 1.2 + Math.random() * 2.5; } else q.u += step;
      }
      q.sit += ((q.mode === 'sit' ? 1 : 0) - q.sit) * Math.min(1, dt * 6);
      const p = br.curve.getPoint(q.u, P), r = br.rad(q.u), run = 1 - q.sit, nibble = t % 4 < 2 && q.alert <= 0;
      if (q.alert > 0 && q.mode === 'sit') q.dir = q.from > p.x ? 1 : -1;
      br.curve.getTangent(q.u, T);
      sq.position.set(p.x, p.y + r + 0.16 + Math.abs(Math.sin(t * 18)) * 0.05 * run + q.sit * 0.05, p.z + r * 0.35);
      sq.rotation.z = Math.atan2(T.y, T.x);
      body.scale.x = q.dir;
      body.rotation.z = q.sit * 0.9 * q.dir;
      legs.forEach((l, i) => { l.rotation.z = Math.sin(t * 18 + i * 1.6) * 0.7 * run; });
      head.rotation.z = q.sit * (nibble ? -0.5 + Math.sin(t * 16) * 0.08 : 0.1);
      head.rotation.y = q.sit * (nibble ? 0 : Math.sin(t * 1.7) * 0.6);
      tail.rotation.z = 0.3 + Math.sin(t * 9) * 0.2 * run + q.sit * Math.sin(t * (q.alert > 0 ? 11 : 3)) ** 8 * 0.4;
    });
  }

  // =========================================================
  // CANOPY (28–34): thinner branches sway in the wind; a dead one snaps
  // =========================================================
  // young wood up top: small knots and the stubs of twigs that snapped off
  ['knot', 'stub', 'pocket', 'knot', 'stub', 'knot', 'stub', 'knot']
    .forEach((kind, i) => { const y = [32.0, 32.6, 33.3, 34.0, 34.8, 35.6, 36.4, 37.05][i]; knot(LX(y) + (i % 2 ? 0.24 : -0.22), y, 0.8, kind); });
  const sway = [
    branch([-2.2, 27.6, 0], [-4.2, 28.3, 0.1], [-6.6, 29.2, 0.0], 0.26, 0.09, { sway: 0.02 }),
    branch([-1.8, 31.9, 0], [-0.2, 32.5, 0.1], [1.9, 33.5, 0.0], 0.22, 0.08, { sway: 0.045 }),
    branch([3.6, 28.8, 0], [5.0, 29.8, 0.1], [6.8, 30.6, 0.0], 0.2, 0.07, { sway: 0.06 }),
    branch([-1.9, 34.2, 0], [-3.4, 35.1, 0.1], [-5.0, 36.2, 0.0], 0.18, 0.07, { sway: 0.05 }),
    branch([-1.6, 34.8, 0], [-0.4, 35.6, 0.1], [0.8, 36.6, 0.0], 0.16, 0.06, { sway: 0.05 }),
  ];
  sway.forEach(b => foliage(b, 3, 0.85, 0.5));
  // PUZZLE 2, builds on the first: a lookout lashed to the lowest limb, then bare bark up to the big bracket fungus.
  // Standing on the log is not high enough any more: the knot is for the feet too
  {
    const y = 28.1, x0 = -3.25, x1 = -2.35;
    [0.02, 0.21, 0.4].forEach((z, i) => add('wood', place(board(x1 - x0 + 0.1 * (i % 2), 0.05, 0.175, ['#C99A62', '#B58A58', '#D8AE74'][i], 80 + i), (x0 + x1) / 2 + 0.03 * i, y - 0.025, z)));
    for (const x of [x0 + 0.16, x1 - 0.2]) add('wood', place(board(0.1, 0.07, 0.6, C.woodDark, 84), x, y - 0.085, 0.2));
    k.ledge(x0 + 0.05, x1 - 0.05, y, 0.42, 'wood', { cp: 4 });
    step(-2.12, 29.08, 0.46, 9);
    stub(-1.7, 28.62, trunkFront(-1.74, 28.7), 0.9); k.ledge(-1.78, -1.6, 28.71, trunkFront(-1.74, 28.7) + 0.16, 'wood');
    knot(-2.74, 29.88, 0.9);
    carve(STAR, -2.2, 30.55, 0.34);
    fungus(-1.9, 31.71, 0.95, 0);
    add('wood', shelf(-1.8, 31.22, leaderFront(-1.8, 31.22), 0.32, 0.2, FUNGI[0], 4)); k.ledge(-1.92, -1.68, 31.26, leaderFront(-1.8, 31.22) + 0.14, 'plastic'); // a toehold for getting on, too high to help from the log
  }
  // dead branch: grey, split, shedding bark; crumbles once touched
  {
    const x1 = -2.05, y1 = 33.3, x2 = -3.6, y2 = 33.65;
    const A = sink(V(x1, y1, 0.05), 0.15), root0 = A.clone().lerp(axisNear(A).p, 0.5), dead = (pts, r0, r1, seed) => weather(barkTube(pts, t => lerp(r0, r1, t), { seg: 9, seed, relief: 1.6 }), '#B3A898', { blotch: 0.2, size: 0.25, under: 0.7, seed });
    const h = k.hold(x1, y1 + 0.12, x2, y2 + 0.06, 0.18, 'wood', { kind: 'loose' });
    const grp = new THREE.Group(); root.add(grp);
    k.mesh(join([dead([root0, A, V((x1 + x2) / 2, y1 + 0.15, 0.1), V(x2, y2, 0.1)], 0.14, 0.045, 1), dead([V(-2.95, 33.48, 0.1), V(-3.15, 33.75, 0.14), V(-3.2, 33.95, 0.12)], 0.045, 0.015, 2), dead([V(-3.3, 33.58, 0.1), V(-3.55, 33.4, 0.16), V(-3.75, 33.38, 0.18)], 0.035, 0.012, 3)]), MAT.bark, grp);
    k.looseMesh(h, grp);
  }
  // the crown: leafy limbs off the back of both leaders (never toward the route)
  const cr = rng(31);
  [17.5, 19.6, 21.6, 23.6, 25.4, 27.2, 29, 30.8, 32.6, 34.4].forEach((y, i) => {
    const s = i % 2 ? 1 : -1, low = clamp((31 - y) / 13, 0, 1), aside = 0.55 + cr() * 0.75;
    limb(V(AX(y), y, AZ(y)), R(y), Math.PI + s * ([1, 6, 7].includes(i) ? 0.12 : aside), // those behind the puzzles point away, or their back edges would be a way round
      3.0 + cr() * 1.6 + low * 4, 0.3 + cr() * 0.35, 1.45 + cr() * 0.35 + low * 1.0);
  });
  [0.34, 0.55, 0.75, 0.93].forEach((u, i) => limb(rightLeader.curve.getPoint(u), lerp(0.85, 0.3, u), Math.PI - (i % 2 ? 1 : -1) * (0.35 + cr() * 0.8) * (i === 2 ? 0.15 : 1), 3.0 + cr() * 2, 0.3 + cr() * 0.4, 1.5 + cr() * 0.4));

  // =========================================================
  // CROWN (34–38): the summit flag
  // =========================================================
  const topY = 37.6;
  {
    const x = LX(topY), z = LZ(topY);
    add('wood', pole([[x - 0.02, topY - 0.3, z + 0.3], [x + 0.03, topY + 0.6, z + 0.3], [x, topY + 1.5, z + 0.3]], 0.04, C.wood, 71));
    add('wood', pole([[x - 0.56, topY + 0.1, z + 0.35], [x, topY + 0.115, z + 0.38], [x + 0.56, topY + 0.095, z + 0.35]], 0.05, '#CFA36B', 72, 1));
    add('wood', lashing(x, topY + 0.11, z + 0.36, 0.062, 'x', 5)); add('wood', lashing(x + 0.005, topY + 0.02, z + 0.3, 0.05, 'y', 4));
    add('prop', egg(0.055, 0.06, 0.055, '#F2B84B', x, topY + 1.53, z + 0.3));
  }
  const pennant = cloth(root, 0.95, 0.52, canvasTex(256, 144, (g, w, h) => {
    g.fillStyle = '#FFD94A'; g.fillRect(0, 0, w, h); g.fillStyle = '#F2B233'; g.fillRect(0, h - 26, w, 26);
    g.fillStyle = '#D94B3A'; g.save(); g.translate(w / 2, h / 2 - 8); for (const [dx, dy] of [[-34, 0], [34, 0]]) { g.beginPath(); g.moveTo(dx, dy - 40); g.lineTo(dx + 28, dy); g.lineTo(dx + 11, dy); g.lineTo(dx + 11, dy + 34); g.lineTo(dx - 11, dy + 34); g.lineTo(dx - 11, dy); g.lineTo(dx - 28, dy); g.fill(); } g.restore();
    g.strokeStyle = '#FFF7D8'; g.setLineDash([9, 7]); g.lineWidth = 4; g.strokeRect(7, 7, w - 14, h - 14);
  }));
  pennant.position.set(LX(topY) + 0.03, topY + 1.42, LZ(topY) + 0.3);
  k.anim((dt, t, rig) => { if (!rig || near(rig, 0, topY) < 16) pennant.wave(t, gustAt(t)); });
  const finish = k.ledge(LX(topY) - 0.42, LX(topY) + 0.42, topY + 0.16, LZ(topY) + 0.38, 'wood', { kind: 'finish' });
  for (const [y, phi] of [[35.8, 2.5], [36.6, -2.4]]) limb(V(AX(y), y, AZ(y)), R(y), phi, 1.4, 0.7, 0.95);
  // a kite that never came down
  {
    const kite = new THREE.Group(), tail = []; kite.position.set(1.3, 28.2, -0.75); kite.rotation.set(0.15, 0.1, 0.5); kite.userData.prop = true; root.add(kite);
    const S = [[0, 0.62], [0.42, 0.12], [0, -0.7], [-0.42, 0.12]], tri = (a, b, c) => paint(plate([a, b, c], 0.012, { bevel: 0 }), () => c);
    part([[S[0], S[1], '#E8574A'], [S[1], S[2], '#FFD94A'], [S[2], S[3], '#E8574A'], [S[3], S[0], '#4FA7C8']].map(([a, b, c]) => paint(plate([[0, 0.12], b, a], 0.012, { bevel: 0 }), () => c)), kite);
    part([pole([[0, -0.7, 0.015], [0, 0.62, 0.015]], 0.013), pole([[-0.42, 0.12, 0.02], [0.42, 0.12, 0.02]], 0.012)], kite);
    for (let i = 0; i < 6; i++) { const b = part([rope([[0, 0, 0], [0.01, -0.1, 0], [0, -0.21, 0]], 0.008), ...[-1, 1].map(s => place(paint(plate([[0, 0], [0.09, 0.045], [0.09, -0.045]], 0.012, { bevel: 0.002 }), () => ['#4FA7C8', '#FFD94A', '#E8574A'][i % 3]), 0, -0.19, 0, { ry: s < 0 ? Math.PI : 0 }))], tail[i - 1] ?? kite); b.position.set(0, i ? -0.21 : -0.7, 0); tail.push(b); }
    k.anim((dt, t) => { const g = gustAt(t); kite.rotation.y = 0.1 + Math.sin(t * 1.9) * 0.05 + g * 0.35 * Math.sin(t * 7); tail.forEach((b, i) => { b.rotation.z = -0.12 + Math.sin(t * 2.2 - i * 0.8) * 0.16 + g * 0.3; }); });
  }

  // ---- merge what stands still: one draw call per kind and parent ----
  for (const m of k.movers) m.batch.build();
  for (const [parent, kinds] of parts) for (const [kind, geos] of Object.entries(kinds)) {
    const m = new THREE.Mesh(join(geos), MAT[kind]);
    m.castShadow = m.receiveShadow = true; m.userData.prop = kind === 'prop';
    parent.add(m);
  }
  buildScars();
  {
    const kinds = [1, 2, 3].map(s => leafMass(s)), stir = (t, it) => Math.sin(t * 0.9 + it.ph) * 0.018 + gustAt(t) * 0.05 * Math.sin(t * 5 + it.ph);
    for (const [parent, items] of masses) {
      const still = parent === root;
      kinds.forEach((geo, i) => { // the big crown in bands of height, so what is off screen isn't drawn
        const mine = items.filter((_, n) => n % 3 === i);
        for (const [a, b] of still ? [[0, 23], [23, 29.5], [29.5, 60]] : [[-99, 99]]) { const part = mine.filter(m => m.y >= a && m.y < b); if (part.length) scatter(k, geo, part, { mat: MAT.prop, prop: true, parent, sway: still ? stir : undefined }); }
      });
    }
    [spray(1), spray(2, { n: 8, acorns: 2 })].forEach((geo, i) => scatter(k, geo, sprays.filter((_, n) => n % 2 === i), { mat: MAT.prop, prop: true, sway: (t, it) => Math.sin(t * 1.6 + it.ph) * 0.08 + gustAt(t) * 0.35 * Math.sin(t * 6 + it.ph) }));
  }

  // =========================================================
  // SURROUNDINGS: the oak's knoll, a valley of fields, village, windmill, hills, sun, clouds
  // =========================================================
  const hr = rng(5);
  const groundY = (x, z) => {
    const q = Math.hypot(x / 1.15, (z + 3) / (z > -3 ? 1.6 : 1)), far = Math.max(0, -z - 40);
    let y = -9 * sm(12, 52, q) - (z > 1.9 ? Math.min(0.055 * (z - 1.9) ** 2, 0.5 * (z - 1.9)) : 0);
    y += 0.1 * noise(x / 2.3, z / 2.3) * sm(3.4, 7, Math.hypot(x, z + 2));
    return y + sm(26, 80, q) * (4.5 * noise(x / 34 + 4, z / 30) + 2.5 * noise(x / 15, z / 15 + 8)) + far * 0.07 + 7 * sm(60, 150, far) * (0.6 + noise(x / 40 + 9, z / 60));
  };
  const GX = 190, GZ = 215, NEAR = 15, wx = s => GX * Math.sign(s) * Math.abs(s) ** 1.8, sx = x => Math.sign(x) * (Math.abs(x) / GX) ** (1 / 1.8), tz = z => clamp((NEAR - z) / GZ, 0, 1) ** (1 / 1.7);
  {
    const TW = 2048, TH = 1536, px = x => (sx(x) + 1) / 2 * TW, pz = z => tz(z) * TH;
    const land = canvasTex(TW, TH, g => {
      const path = (pts, close = true) => { g.beginPath(); pts.forEach(([x, z], i) => i ? g.lineTo(px(x), pz(z)) : g.moveTo(px(x), pz(z))); if (close) g.closePath(); };
      const wob = (x, z, r, n = 26, e = 0.22) => Array.from({ length: n }, (_, i) => { const a = i / n * TAU, q = r * (1 + e * noise(Math.cos(a) * 1.7 + x, Math.sin(a) * 1.7 + z)); return [x + Math.cos(a) * q, z + Math.sin(a) * q * 0.8]; });
      const line = (pts, col, w) => { for (let i = 0; i < pts.length - 1; i++) { const [a, b] = [pts[i], pts[i + 1]], pxm = Math.max(1, w * (px(a[0] + 0.5) - px(a[0] - 0.5))); g.strokeStyle = col; g.lineWidth = pxm; g.lineCap = 'round'; g.beginPath(); g.moveTo(px(a[0]), pz(a[1])); g.lineTo(px(b[0]), pz(b[1])); g.stroke(); } };
      g.fillStyle = '#A5CC68'; g.fillRect(0, 0, TW, TH);
      const crops = [['#F0CC72', '#E2B557'], ['#A9CF66', '#97BF58'], ['#C6B3DA', '#AE98CC'], ['#EBBE84', '#DCA768'], ['#BFD877', '#ADC966'], ['#F5DC92', '#E8C873']];
      for (let zz = -26; zz > -200; zz -= 21) for (let xx = -200; xx < 200; xx += 31) {
        const jit = (a, b) => [a + 7 * noise(a / 9, b / 9), b + 5 * noise(a / 9 + 5, b / 9)], c = [jit(xx, zz), jit(xx + 31, zz), jit(xx + 31, zz - 21), jit(xx, zz - 21)], q = crops[Math.floor(hr() * crops.length)], edge = [];
        for (let i = 0; i < 4; i++) for (let j = 0; j < 8; j++) edge.push([lerp(c[i][0], c[(i + 1) % 4][0], j / 8), lerp(c[i][1], c[(i + 1) % 4][1], j / 8)]);
        g.save(); path(edge); g.fillStyle = q[0]; g.fill(); g.clip();
        for (let i = 0; i < 9; i++) line(Array.from({ length: 7 }, (_, j) => [lerp(lerp(c[0][0], c[1][0], i / 9), lerp(c[3][0], c[2][0], i / 9), j / 6), lerp(lerp(c[0][1], c[1][1], i / 9), lerp(c[3][1], c[2][1], i / 9), j / 6)]), q[1], 1.3);
        g.restore(); line([...edge, edge[0]], '#6FA04E', 1.5);
      }
      // the knoll itself: meadow in washes, worn earth and leaf litter round the tree, a path to the door
      path(wob(0, -3, 30, 40, 0.15)); g.fillStyle = '#A5CC68'; g.fill();
      for (let i = 0; i < 90; i++) { const a = hr() * TAU, q = 4 + hr() * 24, x = Math.cos(a) * q, z = -2 + Math.sin(a) * q * 0.8; path(wob(x, z, 0.7 + hr() * 2.2)); g.fillStyle = ['#97C25C', '#B7D974', '#8DB957', '#C6E082'][i % 4]; g.fill(); }
      const way = [[1.5, 1.2], [2.8, 3.5], [2.2, 6], [4.5, 9], [4, 15]], round = [[2.5, 1.5], [6, -1], [9, -6], [10, -14], [16, -24], [14, -36], [-2, -52], [-16, -70], [-24, -92]];
      for (const [w, c] of [[1.5, '#D9BE85'], [0.95, '#EBD6A4']]) { line(new THREE.CatmullRomCurve3(way.map(([x, z]) => V(x, 0, z))).getPoints(40).map(p => [p.x, p.z]), c, w); line(new THREE.CatmullRomCurve3(round.map(([x, z]) => V(x, 0, z))).getPoints(90).map(p => [p.x, p.z]), c, w * 1.2); }
      path(wob(0, -2.4, 4.9, 40, 0.2)); g.fillStyle = '#93A855'; g.fill(); path(wob(0, -2.4, 4.0, 40, 0.25)); g.fillStyle = '#A98B55'; g.fill();
      for (let i = 0; i < 260; i++) { const a = hr() * TAU, q = 2.6 + hr() * 3.6; path(wob(Math.cos(a) * q, -2.4 + Math.sin(a) * q * 0.95, 0.07 + hr() * 0.06, 6, 0.4)); g.fillStyle = ['#E0A03C', '#C96F33', '#7FA648', '#D9C05A'][i % 4]; g.fill(); }
      const brook = new THREE.CatmullRomCurve3([[-190, -60], [-90, -74], [-50, -58], [-18, -78], [20, -64], [60, -86], [110, -70], [190, -96]].map(([x, z]) => V(x, 0, z))).getPoints(160).map(p => [p.x, p.z]);
      line(brook, '#6FA04E', 5.5); line(brook, '#8CCBD6', 3.4); line(brook, '#C5EAEA', 0.9);
    });
    const NX = 130, NZ = 100, white = K('#fff');
    const ground = k.mesh(skin(NZ + 1, NX + 1, (i, j) => { const x = wx(j / NX * 2 - 1), z = NEAR - GZ * (i / NZ) ** 1.7; return [x, groundY(x, z), z, white, j / NX, 1 - i / NZ]; }), paintMat({ map: land }));
    ground.castShadow = false; ground.userData.prop = true;
  }
  // grass, flowers and small things of the meadow, thick at the foot of the roots, thin where you stand
  const sit = (x, z, o = {}) => ({ x, y: groundY(x, z) - 0.02, z, ry: hr() * TAU, ...o }), free = (x, z) => Math.abs(x) > 1.5 || z > 2.6;
  const strew = (n, rx, z0, z1, f) => { const out = []; for (let i = 0; out.length < n && i < n * 6; i++) { const x = (hr() * 2 - 1) * rx, z = lerp(z0, z1, hr()); if (free(x, z) && Math.hypot(x, z + 2.7) > 2.9) out.push(sit(x, z, f(out.length))); } return out; };
  const breeze = (t, it) => Math.sin(t * 1.7 + it.x) * 0.07 + gustAt(t) * 0.28;
  [1, 2, 3].forEach(s => scatter(k, tuft(s, { blades: 8, height: 0.42, spread: 0.24, width: 0.075, colors: C.grass }), strew(60, 15, -6, 6.5, () => ({ s: 0.6 + hr() * 0.9 })), { mat: MAT.prop, prop: true, shadow: false, sway: breeze }));
  {
    const stem = (h, c = '#5C9A44') => paint(new THREE.CylinderGeometry(0.014, 0.02, h, 5).translate(0, h / 2, 0), () => c);
    const petals = (n, len, wid, h, tilt) => { const o = leaves(), c = K('#fff'); for (let i = 0; i < n; i++) { const a = i / n * TAU, d = V(Math.cos(a), tilt, Math.sin(a)).normalize(); leaf(o, V(0, h, 0), d, V(-d.x * tilt, 1, -d.z * tilt).normalize(), len, c, V(0, 0.9, 0.44), [[0, 0.1], [0.6, wid], [1, wid * 0.5]]); } return leafGeo(o); };
    const daisy = (h, mid, n, len, wid, tilt) => join([stem(h), place(join([petals(n, len, wid, 0, tilt), egg(0.036, 0.026, 0.036, mid, 0, 0.014, 0, { q: 8 })]), 0, h, 0, { rx: 0.85 })]);
    const bell = h => join([stem(h), ...[0, 1, 2, 3, 4].map(i => egg(0.032, 0.036, 0.032, '#fff', (i % 2 ? 1 : -1) * 0.03, h - i * 0.055, 0.015, { q: 7 }))]);
    const tint = cs => () => ({ s: 0.9 + hr() * 0.6, ry: (hr() - 0.5) * 1.6, color: cs[Math.floor(hr() * cs.length)] });
    scatter(k, daisy(0.3, '#F5B93C', 8, 0.11, 0.3, 0.25), strew(60, 13, -5, 6, tint(['#FFFFFF', '#FFF4D8', '#FFD9E6'])), { mat: MAT.prop, prop: true, shadow: false, sway: breeze });
    scatter(k, daisy(0.4, '#4A3050', 5, 0.13, 0.5, 0.9), strew(34, 14, -5, 6, tint(['#FF6B52', '#FF8A5B', '#F2C233'])), { mat: MAT.prop, prop: true, shadow: false, sway: breeze });
    scatter(k, bell(0.38), strew(34, 14, -5, 5, tint(['#A693E0', '#8FA6EE', '#D79BE0'])), { mat: MAT.prop, prop: true, shadow: false, sway: breeze });
    // toadstools in rings by the roots, ferns, stones with moss
    const cap = join([paint(turned([[0.045, 0], [0.032, 0.06], [0.03, 0.13], [0.05, 0.135], [0.052, 0.12], [0.034, 0.14]], 12), () => '#FFF6E4'), paint(turned([[0.03, 0.14], [0.12, 0.135], [0.135, 0.15], [0.125, 0.19], [0.085, 0.235], [0.03, 0.255], [0, 0.257]], 20), (x, y) => y < 0.148 ? '#F0DDC0' : '#E0452F'),
      ...[[0, 0.257, 0], [0.07, 0.235, 0.03], [-0.05, 0.24, 0.05], [0.02, 0.215, 0.1], [-0.09, 0.2, 0.06], [0.1, 0.195, 0.05], [-0.02, 0.235, -0.07]].map(([x, y, z]) => egg(0.018, 0.012, 0.018, '#FFF8E8', x, y, z, { q: 7 }))]);
    scatter(k, cap, [[-2.6, 1.35, 1.3], [-2.95, 1.55, 0.8], [-2.35, 1.65, 0.65], [2.5, 1.5, 1.1], [2.8, 1.3, 0.7], [4.3, 1.4, 1.2], [4.55, 1.15, 0.8], [-5.2, 1.7, 1.2], [-5.5, 1.5, 0.7]].map(([x, z, s]) => sit(x, z, { s, rz: (hr() - 0.5) * 0.25 })), { mat: MAT.prop, prop: true });
    const shrub = join([leafMass(31, { n: 70, size: 0.2, detail: 3, balls: 7, odd: ['#B4D25C'] }), ...Array.from({ length: 9 }, (_, i) => { const a = i * 2.4, q = 0.12 + i * 0.03; return egg(0.028, 0.022, 0.028, i % 2 ? '#FFF6EA' : '#FFD3DE', Math.cos(a) * q, 0.44 - q * 0.55, Math.sin(a) * q + 0.1, { q: 7 }); })]);
    scatter(k, shrub, [[-3.9, 0.7, 0.9], [-4.9, 0.1, 1.3], [4.2, 0.5, 0.85], [5.3, -0.2, 1.4], [-3.4, -1.4, 1.5], [3.5, -1.7, 1.4], [-7.0, -0.6, 1.7], [7.6, -0.4, 1.5]].map(([x, z, s]) => { const o = sit(x, z, { s, ry: (hr() - 0.5) }); o.y += s * 0.2; return o; }), { mat: MAT.prop, prop: true, sway: (t, it) => breeze(t, it) * 0.25 });
    [1, 2].forEach(s => scatter(k, weather(rock(s, { detail: 4 }), '#B9B2A6', { growth: '#8DB04A', amount: 0.55, blotch: 0.12, size: 0.3 }), [[-7.2, 0.4, 1.3], [-6.5, 1.0, 0.6], [5.9, 1.4, 0.8], [8.3, -0.6, 1.7], [-9.5, -3, 2.0], [3.3, 2.9, 0.5], [11, -5, 2.2], [-4.6, 3.3, 0.55]].filter((_, i) => i % 2 === s - 1).map(([x, z, q]) => sit(x, z, { sx: q, sy: q * 0.62, sz: q * 0.8 })), { mat: MAT.prop, prop: true }));
  }
  // far trees with real silhouettes: round oaks, a leaning elm, poplars; paler with distance
  {
    const far = ['#4E9A5B', '#6DB35C', '#98C75F'], crown = (seed, sx, sy, x, y, d = 3) => place(leafMass(seed, { n: 0, detail: d, balls: 9, squash: 1, tones: far }), x, y, 0, { sx, sy, sz: sx });
    const bole = (h, lean, r) => [weather(barkTube([V(0, -0.4, 0), V(lean * 0.4, h * 0.5, 0), V(lean, h, 0)], t => r * lerp(1, 0.55, t), { seg: 7, rings: 6 }), '#7A5439')];
    const trees = [
      join([...bole(0.42, 0.03, 0.045), ...bole(0.4, -0.13, 0.025), ...bole(0.44, 0.17, 0.024), crown(11, 0.52, 0.42, 0, 0.68), crown(12, 0.4, 0.3, -0.25, 0.5), crown(13, 0.42, 0.32, 0.27, 0.55)]),
      join([...bole(0.5, 0.1, 0.036), crown(14, 0.42, 0.34, 0.12, 0.78), crown(15, 0.36, 0.26, -0.08, 0.56), crown(16, 0.3, 0.22, 0.32, 0.58)]),
      join([...bole(0.2, 0, 0.025), crown(17, 0.24, 0.85, 0, 0.58), crown(18, 0.18, 0.45, 0.03, 0.36)]),
    ], sets = [[], [], []];
    const plant = (kind, x, z, h) => { if (Math.abs(x - 21 * (z - 9) / -66) < 6 && z > -70) x += 13; const q = clamp((-z - 15) / 130, 0, 1); sets[kind].push({ x, y: groundY(x, z) - 0.1, z, s: h, ry: hr() * TAU, color: K('#fff').lerp(K('#C9C2A6'), q * 0.7).multiplyScalar(1 + (hr() - 0.5) * 0.12) }); };
    for (let i = 0; i < 26; i++) { const s = i % 2 ? 1 : -1, z = -16 - hr() * 34; plant(hr() < 0.7 ? 0 : 1, s * (13 + hr() * 26 + -z * 0.25), z, 5 + hr() * 4); }
    for (let i = 0; i < 9; i++) plant(2, -12 - i * 2.9, -46 - i * 2.2, 5.5 + hr() * 4);
    for (let i = 0; i < 80; i++) { const z = -52 - hr() * 120; plant(hr() < 0.55 ? 0 : hr() < 0.7 ? 1 : 2, (hr() * 2 - 1) * (35 - z * 0.75), z, 5 + hr() * 5); }
    trees.forEach((g, i) => { scatter(k, g, sets[i], { mat: MAT.prop, prop: true, shadow: false }); });
    // hedgerow bushes
    scatter(k, leafMass(21, { n: 0, detail: 4, balls: 8, squash: 0.75, tones: far }), Array.from({ length: 70 }, () => { const z = -24 - Math.floor(hr() * 7) * 21 + hr() * 3, x = (hr() * 2 - 1) * (30 - z * 0.6); return { x, y: groundY(x, z) + 0.3, z, s: 2 + hr() * 2.4, ry: hr() * 6 }; }), { mat: MAT.prop, prop: true, shadow: false });
  }
  // the village round its church, and the windmill turning on its hill
  {
    const house = (w, h, d, wall, roof, x, z, ry) => { const y = groundY(x, z), g = new THREE.ExtrudeGeometry(new THREE.Shape([[-d / 2 - 0.25, 0], [d / 2 + 0.25, 0], [0, d * 0.62]].map(p => new THREE.Vector2(...p))), { depth: w + 0.5, bevelEnabled: false }).rotateY(Math.PI / 2).translate(-w / 2 - 0.25, h, 0);
      return place(join([paint(block(w, h + 1, d, { bevel: 0.08 }).translate(0, h / 2 - 0.5, 0), () => wall), paint(crease(g, 0.5), () => roof), paint(new THREE.BoxGeometry(0.5, d * 0.55, 0.5).translate(w * 0.28, h + d * 0.5, 0), () => '#C98B6B'),
        ...[-0.3, 0.02, 0.32].flatMap((u, i) => [paint(new THREE.BoxGeometry(0.62, i === 1 ? 1.5 : 0.8, 0.1).translate(u * w, i === 1 ? 0.75 : h * 0.55, d / 2 + 0.03), () => i === 1 ? '#8A5A3A' : '#5D7488')])]), x, y, z, { ry }); };
    const vill = [[4.5, 2.6, 3.6, '#FFF3DC', '#D9694A', -26, -84, 0.3], [4, 2.4, 3.4, '#F8E2C0', '#C95A40', -33, -88, -0.3], [5, 2.8, 3.8, '#FFF7E8', '#E07F56', -20, -91, -0.15], [4, 2.4, 3.2, '#F3D9BC', '#D9694A', -38, -95, 0.5], [4.6, 2.6, 3.6, '#FFF3DC', '#B9543E', -28, -98, 0.1], [4, 2.4, 3.4, '#FBE9CC', '#D9694A', 34, -72, -0.4], [5, 2.6, 3.8, '#FFF3DC', '#C95A40', 46, -110, 0.2]].map(a => house(...a));
    const cx = -31.5, cz = -104, cy = groundY(cx, cz);
    vill.push(place(join([paint(block(2.8, 9, 2.8, { bevel: 0.1 }).translate(0, 3.5, 0), () => '#FFF3DC'), paint(turned([[2.1, 0], [1.5, 1.2], [0.5, 4.6], [0, 6.2]], 4, 0.5).rotateY(Math.PI / 4).translate(0, 8, 0), () => '#6C8C9C'), paint(new THREE.CylinderGeometry(0.75, 0.75, 0.1, 20).rotateX(Math.PI / 2).translate(0, 6.3, 1.42), () => '#F5C95A')]), cx, cy, cz, { ry: 0.25 }), house(8, 4, 4.6, '#FFF3DC', '#C95A40', cx + 5, cz, 0.25));
    part(vill, root).castShadow = false;
    const mx = 21, mz = -57, my = groundY(mx, mz) - 0.2, sails = new THREE.Group();
    part([place(weather(turned([[2.5, 0], [2.3, 1], [1.75, 6.2], [1.85, 6.3], [1.85, 6.6]], 18), '#FFF1D6', { blotch: 0.08, size: 2 }), mx, my, mz), place(paint(turned([[2.0, 0], [1.9, 0.5], [1.2, 1.5], [0, 2.1]], 18), () => '#C95A40'), mx, my + 6.55, mz), ...[1.4, 3.9].map(y => place(paint(new THREE.BoxGeometry(0.75, 1.1, 0.2), () => '#5D7488'), mx - 0.5, my + y, mz + 2.15 - y * 0.09, { ry: -0.25 })), place(paint(new THREE.BoxGeometry(1.1, 2, 0.2), () => '#8A5A3A'), mx + 0.6, my + 0.9, mz + 2.3, { ry: 0.2 })], root).castShadow = false;
    sails.position.set(mx - 0.4, my + 7.2, mz + 2.4); sails.rotation.y = -0.3; root.add(sails);
    part([paint(new THREE.CylinderGeometry(0.3, 0.3, 0.7, 10).rotateX(Math.PI / 2), () => '#8A5A3A'), ...[0, 1, 2, 3].flatMap(i => { const o = { rz: i * Math.PI / 2 }; return [place(paint(new THREE.BoxGeometry(0.17, 5.6, 0.14).translate(0, 2.9, 0.2), () => '#8A5A3A'), 0, 0, 0, o), place(paint(plate([[0.1, 1.2], [1.25, 1.35], [1.2, 5.5], [0.1, 5.6]], 0.08, { bevel: 0, holes: [0, 1, 2, 3].map(j => [[0.3, 1.5 + j], [0.3, 2.25 + j], [1.0, 2.25 + j], [1.0, 1.5 + j]]) }), () => '#FFF7E4').translate(0, 0, 0.2), 0, 0, 0, o)]; })], sails).castShadow = false;
    k.anim((dt, t) => { sails.rotation.z = -t * 0.45; });
    // sheep on the near slope, and hay bales
    const sheep = join([place(heap(billows(8, 9, { spread: 0.2, ball: 0.24, squash: 0.85 }), 4, () => '#FFF6E6'), 0, 0.62, 0, { sx: 1.25, sy: 0.9 }), egg(0.17, 0.2, 0.15, '#4A3B36', 0.62, 0.72, 0), ...[[-0.28, 0.15], [0.28, 0.15], [-0.28, -0.15], [0.28, -0.15]].map(([x, z]) => place(paint(new THREE.CylinderGeometry(0.045, 0.045, 0.45, 6), () => '#4A3B36'), x, 0.2, z))]);
    scatter(k, sheep, [[-16, -22], [-18.5, -25], [-14, -27], [-21, -21], [-19, -30], [17, -34], [20, -31], [23, -37]].map(([x, z]) => sit(x, z, { s: 1.15, ry: hr() * 6 })), { mat: MAT.prop, prop: true, shadow: false });
    scatter(k, paint(turned([[0, -0.6], [0.8, -0.6], [0.85, -0.5], [0.85, 0.5], [0.8, 0.6], [0, 0.6]], 18).rotateZ(Math.PI / 2), (x, y, z) => Math.floor(Math.hypot(y, z) * 7) % 2 ? '#E9BE62' : '#D9A748'), [[13, -40], [18, -45], [9, -47], [-30, -44], [-36, -50], [-27, -52], [40, -58]].map(([x, z]) => { const o = sit(x, z, { s: 1.3 }); o.y += 1.0; return o; }), { mat: MAT.prop, prop: true, shadow: false });
  }
  // ranges of hills behind it all, flat washes one behind the other
  C.hill.forEach((c, i) => {
    const D = -205 - i * 22, seed = i * 13 + 2, W = 420;
    const m = k.mesh(skin(2, 361, (a, j) => { const x = (j / 360 * 2 - 1) * W; return [x, a ? 6 + i * 7 + 13 * noise(x / 62 + seed, 1) + 5 * noise(x / 21, seed) + 1.2 * noise(x / 5, seed) : -30, D, K(c)]; }), new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }));
    m.castShadow = m.receiveShadow = false; m.userData.prop = true;
  });
  // sky: a warm wash, deepest overhead; painted sun; billowing clouds
  {
    const dome = new THREE.Mesh(new THREE.SphereGeometry(320, 24, 16), new THREE.MeshBasicMaterial({ fog: false, side: THREE.BackSide, depthWrite: false, map: canvasTex(8, 512, (g, w, h) => { const q = g.createLinearGradient(0, 0, 0, h); [[0, '#F7B48A'], [0.3, '#FBC58F'], [0.42, '#FFD9A0'], [0.5, '#FFEBC4'], [1, '#FFEBC4']].forEach(s => q.addColorStop(...s)); g.fillStyle = q; g.fillRect(0, 0, w, h); }) }));
    dome.position.y = 10; dome.renderOrder = -1; dome.userData.prop = true; root.add(dome);
    for (const [r, c, z] of [[19, '#FFEFC6', -262], [14.5, '#FFF8E2', -261]]) { const s = new THREE.Mesh(new THREE.CircleGeometry(r, 48), new THREE.MeshBasicMaterial({ color: c, fog: false })); s.position.set(-78, 98, z); s.userData.prop = true; root.add(s); }
    const cm = paintMat({ fog: false }), T = ['#F6CDB0', '#FFE6CC', '#FFF9EE'].map(K), drifts = [];
    [3, 6, 9].forEach((s, n) => {
      const g = heap(billows(s, 15, { spread: 0.3, ball: 0.2, squash: 0.62, flat: -0.1 }), 9, (x, y) => T[y > 0.12 ? 2 : y > 0 ? 1 : 0], 1.0), items = Array.from({ length: 5 }, (_, i) => ({ x: -150 + (i * 3 + n) * 21 + hr() * 9, y: 14 + ((i * 7 + n * 4) % 11) * 6.5, z: -150 - hr() * 40, sx: 26 + hr() * 20, sy: 13 + hr() * 8, sz: 14 }));
      drifts.push([scatter(k, g, items, { mat: cm, prop: true, shadow: false }), items]); drifts[n][0].frustumCulled = false;
    });
    const M = new THREE.Matrix4(), Qi = new THREE.Quaternion(), P = V(), S = V();
    k.anim(dt => { for (const [m, items] of drifts) { items.forEach((o, i) => { o.x += dt * 0.9; if (o.x > 170) o.x = -170; m.setMatrixAt(i, M.compose(P.set(o.x, o.y, o.z), Qi, S.set(o.sx, o.sy, o.sz))); }); m.instanceMatrix.needsUpdate = true; } });
  }
  // a balloon on its way somewhere, high enough to keep the upper tree company
  {
    const b = new THREE.Group(), cols = [C.roof, '#FFF1D2', '#F2B84B', '#FFF1D2'].map(K);
    b.userData.prop = true; root.add(b);
    part(skin(19, 33, (i, j) => { const t = i / 18, a = j % 32 / 32 * TAU, r = 4.3 * Math.sin(Math.PI * Math.min(1, t * 0.93 + 0.07)) ** 0.75 * (t < 0.35 ? lerp(0.62, 1, t / 0.35) : 1) * (1 + 0.025 * Math.abs(Math.cos(a * 8))); return [Math.sin(a) * r, t * 10.5, Math.cos(a) * r, t < 0.12 ? cols[0] : cols[Math.floor(j / 4) % 4]]; }, { wrap: true }), b).castShadow = false;
    part([place(weather(turned([[0, 0], [0.75, 0], [0.85, 1], [0.92, 1.02], [0.92, 1.15], [0.8, 1.15]], 14), '#B07F48', { blotch: 0.15, size: 0.4 }), 0, -2.6, 0), ...[0, 1, 2, 3].map(i => pole([[Math.cos(i * 1.57) * 0.8, -1.5, Math.sin(i * 1.57) * 0.8], [Math.cos(i * 1.57) * 1.3, 0.3, Math.sin(i * 1.57) * 1.3]], 0.05))], b).castShadow = false;
    k.anim((dt, t) => { const q = (t * 0.45 + 62) % 150 - 75; b.position.set(q, 25 + Math.sin(t * 0.2) * 1.5, -82); b.rotation.z = Math.sin(t * 0.5) * 0.03; });
  }

  // ---- life & events ----
  const birds = flock(k, [perch(leftBough, 0.74), perch(leftBough, 0.85), perch(rightBough, 0.73), perch(midL, 0.7), perch(midR, 0.69), [3.9, TY + 3.54, -1.0]], { color: '#FF8A5B', wing: '#C2563A', neck: '#E9573F', size: 0.75 });
  // butterflies wander over the flowers and among the leaves
  {
    const cols = ['#FFB0D0', '#FFE14D', '#7FD1FF', '#FF8A5B', '#C7B8FF'];
    const wing = plate([[0, 0.02], [0.05, 0.09], [0.12, 0.1], [0.135, 0.05], [0.09, 0], [0.11, -0.05], [0.07, -0.1], [0.02, -0.07], [0, -0.02]], 0.006, { bevel: 0 }).rotateX(Math.PI / 2);
    const flies = [[-3, 0.8, 1.6], [2.5, 0.7, 1.3], [-1.2, 1.1, 2.4], [-5.2, 18.3, 0.8], [5.6, 26.0, 0.7]].map(([x, y, z], i) => {
      const g = new THREE.Group(), wings = [], c = cols[i % cols.length], edge = K(c).multiplyScalar(0.62);
      part([egg(0.009, 0.009, 0.05, '#3A2418'), ...[-1, 1].map(s => place(paint(new THREE.CylinderGeometry(0.002, 0.002, 0.05, 4), () => '#3A2418'), s * 0.012, 0.012, 0.065, { rx: 1.1, rz: -s * 0.4 }))], g);
      for (const s of [-1, 1]) {
        const w = new THREE.Group(), q = wing.clone().scale(s, 1, 1); if (s < 0) q.index.array.reverse();
        part(paint(q, (x, y, z) => Math.hypot(x, z) > 0.105 ? edge : c), w); g.add(w); wings.push(w);
      }
      root.add(g);
      return { g, wings, home: V(x, y, z), ph: i * 1.7, off: V(), vel: V(), flee: 0 };
    });
    startle.push((sx, sy, r) => {
      for (const f of flies) {
        const p = f.g.position, d = Math.hypot(p.x - sx, p.y - sy);
        if (d > r + 0.8) continue;
        f.vel.set((p.x - sx) / (d + 0.1) * 2.5, 1.5 + Math.random(), 0.6 + Math.random() * 0.6); f.flee = 1.4;
      }
    });
    k.anim((dt, t) => {
      for (const f of flies) {
        const a = t * 0.6 + f.ph;
        if ((f.flee -= dt) > 0) { f.off.addScaledVector(f.vel, dt); f.vel.multiplyScalar(1 - dt); } else f.off.multiplyScalar(1 - Math.min(1, dt * 0.4));
        f.g.position.set(f.home.x + Math.sin(a) * 0.9, f.home.y + Math.sin(a * 2.3) * 0.3 + Math.sin(t * 9 + f.ph) * 0.04, f.home.z + Math.sin(a * 1.3) * 0.4).add(f.off);
        f.g.rotation.y = Math.atan2(Math.cos(a) * 0.9, Math.cos(a * 1.3) * 0.52);
        const flap = Math.sin(t * (f.flee > 0 ? 40 : 22) + f.ph) * 1.1;
        f.wings[0].rotation.z = flap; f.wings[1].rotation.z = -flap;
      }
    });
  }
  startle.push((x, y, r) => { if (birds.scare(x, y, r)) tweet(0.08); });
  // a grab among the leaves shakes a few loose
  const loose1 = (() => { const o = leaves(); leaf(o, V(-0.5, 0, 0), V(1, 0, 0), V(0, 0, 1), 1, K('#fff')); const g = leafGeo(o).scale(1, 1.5, 1); g.computeVertexNormals(); return g; })();
  const shed = (() => {
    const N = 32, mesh = new THREE.InstancedMesh(loose1, toon('#fff', { side: THREE.DoubleSide }), N), ps = [], M = new THREE.Matrix4(), Qt = new THREE.Quaternion(), E = new THREE.Euler(), S = V(), col = new THREE.Color();
    for (let i = 0; i < N; i++) { ps.push({ p: V(), v: V(), life: 0, r: 0 }); mesh.setColorAt(i, col.set(C.leaf[i % 4])); mesh.setMatrixAt(i, M.makeScale(0, 0, 0)); }
    root.add(mesh);
    let next = 0;
    k.anim((dt, t) => {
      ps.forEach((o, i) => {
        if (o.life <= 0) return;
        o.life -= dt; o.r += dt * 5;
        o.v.y = Math.max(o.v.y - 4 * dt, -0.7); o.v.x *= 1 - dt;
        o.p.addScaledVector(o.v, dt); o.p.x += Math.sin(t * 3 + i) * 0.3 * dt;
        const s = o.life > 0 ? 0.2 : 0;
        mesh.setMatrixAt(i, M.compose(o.p, Qt.setFromEuler(E.set(o.r, o.r * 0.7, 0)), S.set(s, s * 0.6, 0.01)));
      });
      mesh.instanceMatrix.needsUpdate = true;
    });
    return (x, y, z, n) => {
      for (let j = 0; j < n; j++) {
        const o = ps[next++ % N];
        o.p.set(x + (Math.random() - 0.5) * 0.6, y + Math.random() * 0.4, z);
        o.v.set((Math.random() - 0.5) * 1.5, 0.5 + Math.random(), 0.3 + Math.random() * 0.5);
        o.life = 2.5 + Math.random(); o.r = Math.random() * 6;
      }
    };
  })();
  k.onEvent.grab = e => {
    scare(e.x, e.y, 1.6);
    if (leafSpots.some(l => Math.hypot(l.x - e.x, l.y - e.y) < l.k * 0.6 + 0.5)) shed(e.x, e.y, e.z + 0.2, 5);
  };
  // slipping or falling ("getting loose") startles everything nearby; a long fall startles more
  let jolt = 0, loose = false;
  k.onEvent.slip = k.onEvent.fail = () => { jolt = Math.max(jolt, 3); };
  k.onEvent.splat = () => { jolt = 6; };
  k.anim((dt, t, rig) => {
    if (!rig) return;
    const free = rig.gripCount === 0 && rig.vel.y < -4 && rig.pos.y > 1.5;
    if (free && !loose) jolt = Math.max(jolt, 6);
    loose = free || (loose && rig.gripCount === 0);
    if (jolt) { scare(rig.pos.x, rig.pos.y, jolt); jolt = 0; }
  });
  drift(k, { count: 60, colors: ['#8CC65A', '#F2B84B', '#E8763A', '#4FA357'], area: [-9, 9, 0, 38], size: 0.2, fall: 0.5, wind: gustAt }).geometry = loose1;
  let nextTweet = 3;
  k.anim((dt, t, rig) => { if (rig && t > nextTweet) { nextTweet = t + 2 + Math.random() * 5; if (rig.pos.y > 12) tweet(0.04); } });
  let lastGust = 0;
  k.tickers.push((dt, host) => {
    const g = gustAt(k.time);
    if (host && g > 0.05 && lastGust <= 0.05) k.emit({ type: 'gust', say: 'GUST!' });
    lastGust = g;
    for (const h of k.holds) if (h.mover) h.strain = 0.35 * g;
  });
  // wind is louder the higher you are and once you're out among the leaves
  let wind = null;
  k.anim((dt, t, rig) => {
    const a = audioOut();
    if (!a) return;
    wind ??= makeWind(a.ctx, a.master, 0.38);
    const y = rig ? rig.pos.y : 6;
    wind.update(dt, gustAt(t), clamp(y / 36, 0, 1), smoothstep(y, 10, 20));
  });
  const dispose = k.dispose;
  k.dispose = () => { wind?.stop(); dispose(); };
  const nut = acorn();
  dropper(k, {
    every: 20,
    spots: () => [[-3.6, 16.2], [3.5, 18.3], [-3.0, 24.2], [3.8, 24.8], [-4.4, 29.7], [0.4, 31.3], [-3.2, 34.1], [-0.6, 36.0], [-1.9, 20.6]],
    make: () => { const g = new THREE.Group(); part(nut, g).scale.setScalar(1.4); return g; },
    sound: ['whoosh', 1.8],
  });

  return Object.assign(k, {
    name: 'TREE', branches,
    checkpoints: [
      { name: 'ROOTS', y: 0, grips: [null, null, [0.22, 0], [-0.22, 0]] },
      { name: 'TREEHOUSE', y: TY, grips: [[2.0, TY + 1.0], [2.6, TY + 1.0], [2.5, TY], [2.1, TY]] },
      { name: 'BOUGHS', y: 17.32, grips: [[0.3, 18.7], [0.6, 18.7], [1.05, 17.32], [0.75, 17.32]] },
      { name: 'THE FORK', y: 20.75, grips: [[-0.3, 21.6], [0.35, 21.3], [0.4, 20.75], [-0.2, 20.75]] },
      { name: 'LOOKOUT', y: 28.1, grips: [[-2.25, 29.08], [-2.0, 29.08], [-2.5, 28.1], [-2.85, 28.1]] },
    ],
    sections: [
      { name: 'ROOTS', y: 0 }, { name: 'TRUNK', y: 3.5 }, { name: 'TREEHOUSE', y: TY }, { name: 'BOUGHS', y: 13.8 },
      { name: 'THE FORK', y: 20.5 }, { name: 'CANOPY', y: 28 }, { name: 'CROWN', y: 34.5 },
    ],
    finish, top: topY + 1, bounds: [-8, 8], camFar: 400,
    fog: new THREE.Fog('#FFE6BC', 40, 290), lights: { ambient: ['#FFF4E4', 1.25], sun: ['#FFF0D2', 2.7] },
  });
}
