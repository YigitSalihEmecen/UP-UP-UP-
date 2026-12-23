import * as THREE from 'three';
import { makeKit, toon, canvasTex, rng, FONT, flock, dropper, tubeGeo } from '../kit.js';
import { block as cut, crease, turned, moulding, plate, tuft, ivy, paint, join, place, scatter, paintMat, noise } from '../shape.js';
import { FX_LAYER } from '../post.js';
import { audioOut, bell as bellTone, tweet, play } from '../audio.js';
import { makeWind } from '../wind.js';

const { lerp, clamp, smoothstep: smooth } = THREE.MathUtils, { sin, cos, PI, abs, hypot, max, min, floor, round } = Math, TAU = PI * 2;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const C = {
  gold: ['#FFF2D2', '#F5DEAE', '#E3C48B'], soot: ['#A08872', '#6F6065'], recess: '#4C4456', shade: '#8D7566',
  tile: { ivory: '#F6EFD8', ink: '#3A3F63', teal: '#4FA08D', gold: '#F2BE3A', sea: '#7FC0A6', brown: '#8C4A38' },
  copper: '#63B79B', copperDark: '#3F8F7B', copperNew: '#C77B45', iron: '#3D4152', galv: '#9FACB8', wood: '#C08A4E', woodDark: '#85552F', rope: '#E3C68C',
  gilt: '#F6C945', bronze: '#A9743A', red: '#D8343C', white: '#FBF5E6', ink: '#2A2236',
  sky: '#7FC1F2', haze: '#CFE3F0', hill: '#8DB6C4', paving: '#E4CFA6',
};

// ---------- the building, compressed from the real one (136 m tower, 66 m Heathen Towers) with its proportions kept ----------
const EAVE = 12, RIDGE = 25.4, ROOF0 = 12.3, SLOPE = 2.9;                  // nave
const roofZ = y => -0.8 - (y - ROOF0) / SLOPE;
const TX = 9, TZ = -3.6, H1 = 4.3, H2 = 3.7, H3 = 3.15, H4 = 2.6;          // south tower: axis, half widths storey by storey
const Y1 = 13.4, Y2 = 22.5, Y3 = 30, Y4 = 37.2, SY1 = 53.2, CROWN = 53.9, TOP = 57.6;
const F1 = TZ + H1, F2 = TZ + H2, F3 = TZ + H3, F4 = TZ + H4;              // where each storey's front stands
const apo = y => { const t = clamp((y - Y4) / (SY1 - Y4), 0, 1); return lerp(1.5, 0.3, t) - 0.12 * sin(PI * t); };
const spireZ = y => TZ + apo(y);
const RINGS = [38.45, 40.1, 42.9, 45, 46.8, 50.08, 52.2], FRESH = [[40.1, 42.9], [46.8, 50.08]]; // FRESH: rebuilt lately, the crockets are not all back yet
const isFresh = y => FRESH.some(([a, b]) => y > a - 0.05 && y < b - 0.25);
const GUST_EVERY = 14, GUST_AT = 6, GUST_LEN = 3.6, PEAL_EVERY = 48;
export const gustAt = t => { const p = ((t % GUST_EVERY) + GUST_EVERY) % GUST_EVERY - GUST_AT; return p > 0 && p < GUST_LEN ? sin(PI * p / GUST_LEN) ** 2 : 0; };

// ---------- outlines ----------
const pointed = (cx, y0, w, n = 8) => { // equilateral arch springing at y0
  const half = Array.from({ length: n + 1 }, (_, i) => { const a = PI - PI / 3 * i / n; return [w / 2 + w * cos(a), y0 + w * sin(a)]; });
  return [...half.map(([x, y]) => [cx + x, y]), ...half.slice(0, -1).reverse().map(([x, y]) => [cx - x, y])];
};
const opening = (cx, y0, w, h, n) => [[cx - w / 2, y0], ...pointed(cx, y0 + h, w, n), [cx + w / 2, y0]];
const foil = (cx, cy, r, k = 4, a0 = 0, n = 6) => {
  const d = r / (1 + sin(PI / k)), q = r - d, open = PI / 2 + PI / k, pts = [];
  for (let i = 0; i < k; i++) { const a = a0 + i / k * TAU; for (let j = 0; j <= n; j++) { const b = a - open + 2 * open * j / n; pts.push([cx + d * sin(a) + q * sin(b), cy + d * cos(a) + q * cos(b)]); } }
  return pts;
};
const circle = (cx, cy, r, n = 28) => Array.from({ length: n }, (_, i) => [cx + r * sin(i / n * TAU), cy + r * cos(i / n * TAU)]);
const ring8 = (r, cx = 0, cz = 0) => Array.from({ length: 8 }, (_, i) => { const a = PI / 8 + i * PI / 4, q = r / cos(PI / 8); return [cx + q * sin(a), cz + q * cos(a)]; });
const rect = (x1, x2, z1, z2) => [[x1, z1], [x2, z1], [x2, z2], [x1, z2]];
// a profile [[outward, z], ...] carried along a path (clockwise = outward is left of travel), mitred at the corners
function sweep(path, prof, { closed = false, angle = 0.7 } = {}) {
  const n = path.length, P = [], pos = [], m = prof.length;
  const dir = (a, b) => { const x = b[0] - a[0], y = b[1] - a[1], L = hypot(x, y) || 1; return [x / L, y / L]; };
  for (let i = 0; i < n; i++) {
    const a = closed || i ? dir(path[(i + n - 1) % n], path[i]) : null, b = closed || i < n - 1 ? dir(path[i], path[(i + 1) % n]) : null;
    const u = a ?? b, v = b ?? a, x = -(u[1] + v[1]), y = u[0] + v[0], L = hypot(x, y) || 1, k = min(2, 2 / L) / L;
    P.push(prof.map(([o, z]) => [path[i][0] + x * k * o, path[i][1] + y * k * o, z]));
  }
  for (let i = 0; i < (closed ? n : n - 1); i++) for (let j = 0; j < m - 1; j++) {
    const A = P[i][j], B = P[(i + 1) % n][j], D = P[(i + 1) % n][j + 1], E = P[i][j + 1];
    pos.push(...A, ...B, ...D, ...A, ...D, ...E);
  }
  if (!closed) for (let j = 1; j < m - 1; j++) pos.push(...P[0][0], ...P[0][j], ...P[0][j + 1], ...P[n - 1][0], ...P[n - 1][j + 1], ...P[n - 1][j]);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return crease(g, angle);
}
const roll = (r, z0 = 0) => [[-r, z0], ...Array.from({ length: 5 }, (_, i) => { const a = PI - PI * i / 4; return [r * cos(a), z0 + r * 0.6 + r * sin(a)]; }), [r, z0]];
// a moulding right round a plan [[x, z], ...]; the profile is the same bottom-up [[out, y], ...] as moulding() takes
const belt = (plan, y, prof) => { const p = plan.map(([x, z]) => [x, -z]), area = p.reduce((s, [x, q], i) => { const [a, b] = p[(i + 1) % p.length]; return s + (a - x) * (b + q); }, 0); return sweep(area > 0 ? p : p.reverse(), [...prof].reverse().map(([o, h]) => [o, h]), { closed: true, angle: 0.5 }).rotateX(-PI / 2).translate(0, y, 0); };
const shapeOf = (pts, holes = []) => { const v = a => a.map(([x, y]) => new THREE.Vector2(x, y)), s = new THREE.Shape(v(pts)); s.holes = holes.map(h => new THREE.Path(v(h))); return s; };
const once = fn => { const m = new Map(); return (...a) => { const k = a.join(); if (!m.has(k)) m.set(k, fn(...a)); return m.get(k); }; };
const tint = (g, c) => { const q = new THREE.Color(c); return paint(g, () => q); };
const tube = (pts, r, o = {}) => tubeGeo(pts.map(p => V(...p)), Array.isArray(r) || typeof r === 'function' ? r : [r, r], { seg: 7, ...o });
const orb = once(d => new THREE.SphereGeometry(1, 6 + d * 4, 4 + d * 3));
const ball = (x, y, z, sx, sy = sx, sz = sx, d = 2) => place(orb(d), x, y, z, { sx, sy, sz });
const slab = once((w, h, d, b, wear, cell) => cut(w, h, d, { bevel: b, wear, cell, seed: w * 7 + h }));
const bar = (x1, x2, y1, y2, z1, z2, b = 0.03, wear = 0, cell = 0.3) => place(slab(+(x2 - x1).toFixed(3), +(y2 - y1).toFixed(3), +(z2 - z1).toFixed(3), b, wear, cell), (x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2);
// split long edges at their middle until none is longer than L, so that broad walls can carry painted patches
function tess(geo, L = 0.8) {
  const g = geo.index ? geo.toNonIndexed() : geo, p = g.attributes.position, out = [], todo = [];
  for (let i = 0; i < p.count; i += 3) todo.push([0, 1, 2].map(j => [p.getX(i + j), p.getY(i + j), p.getZ(i + j)]));
  const d = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  while (todo.length) {
    const [a, b, c] = todo.pop(), e = [d(a, b), d(b, c), d(c, a)], k = e.indexOf(max(...e));
    if (e[k] <= L * L) { out.push(...a, ...b, ...c); continue; }
    const [u, v, w] = [[a, b, c], [b, c, a], [c, a, b]][k], m = [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2, (u[2] + v[2]) / 2];
    todo.push([u, m, w], [m, v, w]);
  }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(out, 3)); o.computeVertexNormals();
  return o;
}
const wallGeo = (pts, holes, z1, z2, L = 0.8) => tess(new THREE.ExtrudeGeometry(shapeOf(pts, holes), { depth: z2 - z1, bevelEnabled: false }), L).translate(0, 0, z1);
const boxGeo = (x1, x2, y1, y2, z1, z2, L = 0.9) => tess(new THREE.BoxGeometry(x2 - x1, y2 - y1, z2 - z1), L).translate((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2);

// ---------- limestone: pale gold where the rain and the restorers have been, black where neither has ----------
const KG = C.gold.map(c => new THREE.Color(c)), KS = C.soot.map(c => new THREE.Color(c));
const grime = (x, y) => x > 4.2 ? 0.2 * (1 - smooth(y, 3, 19)) - 0.06 + 0.05 * smooth(y, 38, 50) - (y > 40 && isFresh(y) ? 1.1 : 0) : 0.16 * smooth(x, -5.4, 0.6) - 0.1;
const sootAt = (x, y, z) => noise(x / 1.4 + 3, y / 2.2, z / 1.4) * 1.05 + grime(x, y);
const stoneTone = f => f > 0.3 ? KS[0] : f > 0.02 ? KG[2] : f > -0.3 ? KG[1] : KG[0];
// The stone material reads a vertex colour as (grime, shade, tint) and cuts the grime into flat tones per pixel, like brushwork.
const stonePaint = map => {
  const m = paintMat({ map }), v = c => `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
  m.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `
    vec2 w = vMapUv * 6.; float f = vColor.r + .08 * sin(w.x * 3.1 + 2. * sin(w.y * 1.7)) * sin(w.y * 2.3 + 1.5 * sin(w.x * 1.3)) + .035 * sin(w.x * 9. + 3. * sin(w.y * 4.)), e = fwidth(f) + .002;
    vec3 tone = ${v(KG[0])};
    ${[[-0.3, KG[1]], [0.02, KG[2]], [0.27, KS[0]], [0.44, KS[1]]].map(([t, c]) => `tone = mix(tone, ${v(c)}, smoothstep(${t.toFixed(2)} - e, ${t.toFixed(2)} + e, f));`).join('\n    ')}
    diffuseColor.rgb *= tone * vColor.g * vColor.b;`); };
  return m;
};
function patina(g, soot = 0) {
  const p = g.attributes.position, n = g.attributes.normal, was = g.attributes.color?.array, a = new Float32Array(p.count * 3), uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), nx = abs(n.getX(i)), ny = n.getY(i), nz = abs(n.getZ(i));
    a[i * 3] = sootAt(x, y, z) + soot; a[i * 3 + 1] = ny > 0.5 ? 1.05 : ny < -0.4 ? 0.7 : 1; a[i * 3 + 2] = was ? (was[i * 3] + was[i * 3 + 1] + was[i * 3 + 2]) / 3 : 1;
    const top = abs(ny) > max(nx, nz); uv[i * 2] = (nx > nz + 0.05 && !top ? z : x) / 6; uv[i * 2 + 1] = (top ? z : y) / 6;
  }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

// ---------- textures ----------
const wrapped = t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
const ashlar = () => wrapped(canvasTex(1024, 1024, (g, W) => { // 6 × 6 m, multiplied over the painted stone
  const r = rng(11), m = W / 6; g.fillStyle = '#fff'; g.fillRect(0, 0, W, W);
  for (let j = 0; j < 14; j++) {
    const y = j * W / 14, h = W / 14, cuts = []; let x = r() * 0.7 * m; while (x < W - 0.35 * m) { cuts.push(x); x += (0.55 + r() * 0.75) * m; }
    cuts.forEach((c, i) => {
      const e = cuts[i + 1] ?? cuts[0] + W, q = r(), t = q < 0.62 ? 255 : q < 0.84 ? 244 : q < 0.95 ? 228 : 206;
      for (const o of [0, -W]) { g.fillStyle = `rgb(${t},${t - 2},${t - 6})`; g.fillRect(c + o, y, e - c, h); g.fillStyle = 'rgba(120,80,70,.13)'; g.fillRect(c + o, y + h * 0.88, e - c, h * 0.12); g.fillStyle = 'rgba(90,58,62,.42)'; g.fillRect(c + o - 1.5, y, 3, h); }
      if (r() < 0.12) { g.fillStyle = 'rgba(110,80,70,.28)'; for (let k = 0; k < 4; k++) { g.beginPath(); g.ellipse(c + (e - c) * (0.2 + r() * 0.6), y + h * (0.25 + r() * 0.5), 4 + r() * 6, 3 + r() * 3, 0, 0, 7); g.fill(); } }
      if (r() < 0.06) { g.strokeStyle = 'rgba(80,50,58,.6)'; g.lineWidth = 2.5; g.beginPath(); let X = c + (e - c) * r(); g.moveTo(X, y); for (let k = 1; k < 5; k++) { X += (r() - 0.5) * 22; g.lineTo(X, y + h * k / 4); } g.stroke(); }
    });
    g.fillStyle = 'rgba(90,58,62,.45)'; g.fillRect(0, y - 1.5, W, 3);
  }
}));
// The roof: about 230,000 glazed tiles in ten colours on the real one. Pattern first, tile by tile, all of it paint:
// zigzags below, a band of nested diamonds between two gold borders, great zigzags up to the gilded crest.
const ROOFW = 8.8, ROOFL = (RIDGE - ROOF0) * hypot(1, 1 / SLOPE); // one repeat of the pattern across, the whole slope up
const roofTex = () => wrapped(canvasTex(1920, 2944, (g, W, H) => {
  const m = W / ROOFW, T = C.tile, r = rng(4), n = 4, P = W / n, Y = v => H - v * m, B0 = 2.75, B1 = 6.05, mid = (B0 + B1) / 2;
  const zig = (v0, v1, c) => { g.fillStyle = c; g.beginPath(); for (let i = 0; i <= n * 2; i++) g.lineTo(i * P / 2, Y(v0 + (i % 2 ? 2.45 : 0))); for (let i = n * 2; i >= 0; i--) g.lineTo(i * P / 2, Y(v1 + (i % 2 ? 2.45 : 0))); g.fill(); };
  const field = (lo, hi, at) => { g.save(); g.beginPath(); g.rect(0, Y(hi), W, (hi - lo) * m); g.clip(); for (let v = lo - 4.6 + at; v < hi;) for (const [h, c] of [[0.56, T.ivory], [0.36, T.ink], [0.56, T.teal], [0.26, T.sea], [0.36, T.ink]]) { zig(v, v + h + 0.02, c); v += h; } g.restore(); };
  field(0, B0, 0.3); field(B1, ROOFL, 0);
  const gem = (x, v) => { for (const [k, c] of [[1, T.gold], [0.86, T.teal], [0.68, T.ivory], [0.54, T.ink], [0.36, T.sea], [0.2, T.gold]]) { g.fillStyle = c; g.beginPath(); g.moveTo(x - P / 2 * k, Y(v)); g.lineTo(x, Y(v + 1.5 * k)); g.lineTo(x + P / 2 * k, Y(v)); g.lineTo(x, Y(v - 1.5 * k)); g.fill(); } };
  g.save(); g.beginPath(); g.rect(0, Y(B1), W, (B1 - B0) * m); g.clip(); for (let i = 0; i <= n; i++) { gem(i * P, B0 + 0.15); gem(i * P, B1 - 0.15); gem((i + 0.5) * P, mid); } g.restore();
  for (const [v, h, c] of [[B0, 0.3, T.gold], [B1 - 0.3, 0.3, T.gold], [B0 + 0.3, 0.1, T.ink], [B1 - 0.4, 0.1, T.ink], [B0 - 0.1, 0.1, T.ink], [B1, 0.1, T.ink], [ROOFL - 0.45, 0.45, T.gold]]) { g.fillStyle = c; g.fillRect(0, Y(v + h), W, h * m); }
  const cols = 60, rows = 92, w = W / cols, h = H / rows; // then the tiles themselves: a joint here, an odd one there
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const u = r(); if (u < 0.3) { g.fillStyle = u < 0.17 ? 'rgba(255,255,255,.13)' : 'rgba(30,24,56,.12)'; g.fillRect(i * w, j * h, w, h); } }
  g.fillStyle = 'rgba(30,24,56,.2)'; for (let j = 0; j < rows; j++) g.fillRect(0, j * h, W, 3.5); g.fillStyle = 'rgba(30,24,56,.13)'; for (let i = 0; i < cols; i++) g.fillRect(i * w, 0, 2, H);
}));
const hipTex = () => wrapped(canvasTex(512, 512, (g, W) => { // the chapel: a gold net on brown
  const r = rng(8), n = 16, s = W / n, q = new THREE.Color();
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const d = (i + j) % 8 === 0 || (i - j + 16) % 8 === 0; g.fillStyle = '#' + q.set(d ? C.tile.gold : (i + j) % 8 === 4 && (i - j + 16) % 8 === 4 ? C.tile.ivory : C.tile.brown).multiplyScalar(0.92 + r() * 0.14).getHexString(); g.fillRect(i * s, W - (j + 1) * s, s, s); g.fillStyle = 'rgba(30,16,30,.3)'; g.fillRect(i * s, W - (j + 1) * s, s, 4); g.fillRect(i * s, W - (j + 1) * s, 2, s); }
}));
const glassTex = () => wrapped(canvasTex(512, 512, (g, W) => { // leaded quarries from outside: dark, with the sun caught in a few
  const r = rng(21), s = W / 8, col = ['#33406B', '#3B4C7C', '#2D3760', '#40608A', '#3F4A78', '#5A4B7E']; g.fillStyle = '#33406B'; g.fillRect(0, 0, W, W);
  for (let j = -1; j < 9; j++) for (let i = -1; i < 9; i++) for (const o of [0, 0.5]) {
    const X = (i + o) * s, Y = (j + o) * s, k = ((i + 8) % 8) * 31 + ((j + 8) % 8) * 7 + o * 5, c = noise(k * 1.7, 3) > 0.62 ? '#FFD27E' : noise(k * 2.3, 8) > 0.55 ? '#7FB7D8' : col[floor(abs(noise(k * 3.1, 1)) * 5.99)];
    g.fillStyle = c; g.strokeStyle = '#1F1D38'; g.lineWidth = 6; g.beginPath(); g.moveTo(X, Y - s / 2); g.lineTo(X + s / 2, Y); g.lineTo(X, Y + s / 2); g.lineTo(X - s / 2, Y); g.closePath(); g.fill(); g.stroke();
  }
}));
const setts = () => wrapped(canvasTex(1024, 1024, (g, W) => { // the square: small granite setts between bands of long slabs, 8 × 8 m
  const r = rng(5), q = new THREE.Color(), row = W / 20; g.fillStyle = '#B99C78'; g.fillRect(0, 0, W, W);
  for (let j = 0; j < 20; j++) { const long = j % 10 === 0; let x = -r() * 60; while (x < W) { const w = long ? 90 + r() * 70 : 40 + r() * 26; g.fillStyle = '#' + q.set(r() < 0.12 ? '#CDB48C' : r() < 0.2 ? '#D9C6B4' : long ? '#F0DDB6' : C.paving).multiplyScalar(0.94 + r() * 0.1).getHexString(); g.beginPath(); g.roundRect(x + 2, j * row + 2, w - 4, row - 4, 8); g.fill(); x += w; } }
}));
const textTex = (w, h, bg, fg, lines, sizes, font = FONT) => canvasTex(w, h, (g, W, H) => {
  g.fillStyle = bg; g.fillRect(0, 0, W, H); g.strokeStyle = fg; g.lineWidth = H * 0.03; g.strokeRect(H * 0.05, H * 0.05, W - H * 0.1, H * 0.9);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  lines.forEach((t, i) => { g.font = `${sizes[i]}px ${font}`; g.fillText(t, W / 2, H * (0.1 + 0.8 * (i + 0.5) / lines.length), W * 0.88); });
});
const netTex = () => canvasTex(768, 1024, (g, W, H) => { // scaffold net, printed with the wall it hides
  const s = (f, lw, c = 'rgba(74,58,92,.75)') => { g.strokeStyle = c; g.lineWidth = lw; g.beginPath(); f(); g.stroke(); };
  g.fillStyle = '#D9C3B4'; g.fillRect(0, 0, W, H); g.fillStyle = '#C6AFA9'; g.fillRect(W * 0.2, H * 0.3, W * 0.6, H * 0.6);
  for (const k of [0, 22]) s(() => { g.moveTo(W * 0.2 - k, H * 0.92); g.lineTo(W * 0.2 - k, H * 0.45); g.quadraticCurveTo(W * 0.22, H * 0.24, W / 2, H * 0.14 - k); g.quadraticCurveTo(W * 0.78, H * 0.24, W * 0.8 + k, H * 0.45); g.lineTo(W * 0.8 + k, H * 0.92); }, 7);
  for (const x of [0.4, 0.6]) s(() => { g.moveTo(W * x, H * 0.92); g.lineTo(W * x, H * 0.42); }, 7);
  s(() => { g.arc(W / 2, H * 0.31, 78, 0, 7); }, 7); for (let i = 0; i < 4; i++) s(() => g.arc(W / 2 + 34 * cos(i * PI / 2), H * 0.31 + 34 * sin(i * PI / 2), 34, 0, 7), 4);
  g.fillStyle = 'rgba(255,255,255,.16)'; for (let x = 0; x < W; x += 16) g.fillRect(x, 0, 3, H); for (let y = 0; y < H; y += 16) g.fillRect(0, y, W, 3);
  g.fillStyle = '#B9A0A8'; g.fillRect(560, 700, 90, 80); s(() => { g.setLineDash([12, 8]); g.rect(560, 700, 90, 80); }, 4); g.setLineDash([]);
  g.fillStyle = C.white; g.fillRect(24, H * 0.5, 300, 300); g.strokeStyle = C.red; g.lineWidth = 10; g.strokeRect(24, H * 0.5, 300, 300); // hung in the gap between two poles
  g.fillStyle = C.ink; g.textAlign = 'center'; g.textBaseline = 'middle'; for (const [t, y, f] of [['BAUSTELLE', 575, 50], ['SEIT 1137', 640, 58], ['WIR BITTEN UM', 715, 30], ['ETWAS GEDULD', 760, 30]]) { g.font = `${f}px ${FONT}`; g.fillText(t, 174, y, 265); }
});

// ---------- carving ----------
function makeParts() {
  // a stalk that leans out along +x and a fat three-lobed leaf nodding on it: smooth, so it stays one shape at game distance
  const crocket = (() => {
    const g = new THREE.SphereGeometry(1, 12, 7).rotateZ(PI / 2), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), q = hypot(y, z), a = Math.atan2(z, y), r = 0.17 * (0.5 + 0.62 * abs(cos(a * 1.5)) ** 0.8), rib = 0.05 * abs(cos(a * 1.5)) ** 4 * q * (1 - q); p.setXYZ(i, x * 0.06 + rib * 2 * (x > 0) - 0.1 * q * q, y * r, z * r); }
    g.rotateZ(0.45).translate(0.17, 0.1, 0); return join([crease(g, 1.5), tube([[-0.06, -0.2, 0], [0.05, -0.06, 0], [0.15, 0.08, 0]], [0.075, 0.05], { seg: 6 })]);
  })();
  const leaf = plate([[-0.05, 0], [-0.17, 0.12], [-0.12, 0.17], [-0.2, 0.28], [-0.09, 0.32], [-0.08, 0.42], [0, 0.5], [0.08, 0.42], [0.09, 0.32], [0.2, 0.28], [0.12, 0.17], [0.17, 0.12], [0.05, 0]], 0.07, { bevel: 0.02, angle: 1 });
  // cross-flower: a stalk, a whorl of four fat buds, a smaller one, a tip; 1 tall
  const finial = join([turned([[0.1, 0], [0.06, 0.12], [0.06, 0.3], [0.1, 0.38], [0.05, 0.46], [0.05, 0.7], [0.1, 0.86], [0.05, 0.98], [0, 1.02]], 7), ...[0, 1, 2, 3].flatMap(i => [place(crocket, 0, 0.38, 0, { s: 1.15, ry: i * PI / 2 })])]);
  const gablet = once((w, plain) => join([plate([[-w / 2, 0], [w / 2, 0], [0, w * 1.05]], 0.09, { bevel: plain ? 0 : 0.02, holes: plain ? [] : [circle(0, w * 0.34, w * 0.17, 9)] }), ...(plain ? [] : [-1, 1].map(s => place(crocket, s * w * 0.29, w * 0.44, 0, { s: w * 0.75, ry: s > 0 ? 0 : PI })))]));
  // square shaft with sunk panels, a gablet to each side, a crocketed needle. plain: what is left of it from across the square
  const pinnacle = once((h, s, plain) => {
    const y1 = h * 0.5, sq = rect(-s / 2, s / 2, -s / 2, s / 2), out = [cut(s, y1, s, { bevel: 0.04 }).translate(0, y1 / 2, 0), belt(sq, y1 - 0.12, [[0, 0], [0.09, 0.05], [0.09, 0.15], [0, 0.18]])];
    out.push(crease(new THREE.ConeGeometry(s * 0.64, h * 0.48, 4, 1).rotateY(PI / 4), 0.5).translate(0, y1 + h * 0.24, 0));
    for (let i = 0; i < 4; i++) {
      const a = i * PI / 2; if (i !== 2) out.push(place(gablet(+(s * 1.02).toFixed(3), plain), s * 0.5 * sin(a), y1, s * 0.5 * cos(a), { ry: a }));
      if (!plain && i !== 2) out.push(place(sweep(opening(0, y1 * 0.16, s * 0.5, y1 * 0.5, 4), roll(0.03)), s / 2 * sin(a), 0, s / 2 * cos(a), { ry: a }));
      for (const t of plain ? [0.55] : [0.46, 0.74]) out.push(place(crocket, s * 0.6 * (1 - t) * sin(a + PI / 2), y1 + h * 0.48 * t, s * 0.6 * (1 - t) * cos(a + PI / 2), { s: (1.35 - t * 0.55) * min(1, s * 1.7), ry: a }));
    }
    out.push(plain ? turned([[0.05, 0], [0.13, 0.2], [0.05, 0.36], [0.08, 0.44], [0, 0.56]], 7).translate(0, h * 0.94, 0) : place(finial, 0, h * 0.93, 0, { s: h * 0.14 + 0.16 }));
    return paint(join(out), (x, y, z) => { const f = noise(x * 2 + h, y * 1.3, z * 2) + 0.25 * (y / h < 0.5) - 0.1; return f > 0.42 ? '#C9B6A6' : f > 0.05 ? '#EADDCB' : '#FFFFFF'; });
  });
  const console_ = join([turned([[0, -0.42], [0.07, -0.4], [0.05, -0.33], [0.13, -0.24], [0.2, -0.12], [0.29, -0.07], [0.31, -0.02], [0.31, 0.02], [0, 0.03]], 8, 0.5).rotateY(PI / 8)]);
  // the little stone house over a statue's head; its rim (y = 0) is a hold
  const canopy = join([turned([[0.18, -0.06], [0.35, -0.06], [0.37, -0.02], [0.37, 0.03], [0.2, 0.08]], 8, 0.4).rotateY(PI / 8), ...[-1, 0, 1].map(i => place(join([sweep(pointed(0, -0.24, 0.22, 4), roll(0.03)), plate([[-0.15, -0.02], [0.15, -0.02], [0, 0.34]], 0.07, { bevel: 0.015 }), ball(0, 0.37, 0, 0.045, 0.06, 0.045, 1)]), 0.33 * sin(i * PI / 4), 0, 0.33 * cos(i * PI / 4), { ry: i * PI / 4 })),
    turned([[0.24, 0.05], [0.2, 0.3], [0.13, 0.5], [0.05, 0.98], [0, 1]], 8, 0.4).rotateY(PI / 8), ...[-1, 1].flatMap(s => [0.42, 0.68].map(y => place(crocket, s * (0.17 - y * 0.12), y, 0.04, { s: 0.62, ry: s > 0 ? 0 : PI }))), place(finial, 0, 0.92, 0, { s: 0.36 })]);
  return { crocket, leaf, finial, gablet, pinnacle, console_, canopy };
}
// A robed figure, feet at y = 0, about 1.6 tall, looking along +z.
function statue(attr, seed = 1) {
  const T = [[0, 0.23, 0.19], [0.04, 0.24, 0.2], [0.45, 0.18, 0.155], [0.78, 0.155, 0.13], [0.98, 0.18, 0.14], [1.12, 0.195, 0.12], [1.19, 0.15, 0.1], [1.25, 0.065, 0.065], [1.33, 0.06, 0.06]], sway = y => 0.04 * sin(y * 2.4 + 0.4) * (seed % 2 ? 1 : -1);
  const at = y => { let i = 1; while (i < T.length - 1 && T[i][0] < y) i++; const [a, p, q] = T[i - 1], [b, r, s] = T[i], t = smooth(y, a, b); return [lerp(p, r, t), lerp(q, s, t)]; };
  const loft = (y0, y1, grow, folds, deep, a0, a1) => {
    const g = new THREE.PlaneGeometry(1, 1, 30, 12), p = g.attributes.position;
    for (let i = 0, n = 0; i <= 12; i++) for (let j = 0; j <= 30; j++, n++) { const y = lerp(y1, y0, i / 12), a = lerp(a0, a1, j / 30), [rx, rz] = at(y), low = 1 - smooth(y, 0.1, 0.95), k = 1 + grow + deep * (0.25 + low) * (abs(sin(a * folds / 2 + seed + y * sin(a + seed))) - 0.6); p.setXYZ(n, sway(y) + sin(a) * rx * k, y, cos(a) * rz * k); }
    g.computeVertexNormals(); return g;
  };
  const x = sway(1), out = [loft(0.02, 1.33, 0, 8, 0.22, 0, TAU), loft(0.1, 1.21, 0.17, 7, 0.18, 0.6, TAU - 0.6), ball(sway(1.4), 1.46, 0.02, 0.115, 0.14, 0.12, 3), ball(sway(1.4), 1.45, 0.14, 0.022, 0.034, 0.03, 1)];
  const hx = sway(1.4), hand = attr === 'crozier' || attr === 'sword' ? [[x - 0.2, 0.98, 0.2], [x + 0.08, 0.9, 0.22]] : [[x - 0.07, 0.9, 0.22], [x + 0.09, 0.96, 0.22]];
  [-1, 1].forEach((s, i) => out.push(tube([[x + s * 0.16, 1.13, 0.01], [x + s * 0.25, 0.92, 0.06], [x + s * 0.18, 0.86, 0.14], hand[i]], t => 0.057 + 0.022 * t, { seg: 8 }), ball(...hand[i], 0.045, 0.04, 0.04, 1)));
  if (attr === 'model') out.push(place(bar(-0.1, 0.1, 0, 0.13, -0.05, 0.05, 0.008), x, 0.98, 0.25), place(plate([[-0.11, 0], [0.11, 0], [0, 0.13]], 0.11, { bevel: 0.006 }), x, 1.11, 0.25), place(crease(new THREE.ConeGeometry(0.035, 0.34, 6), 0.5), x + 0.1, 1.24, 0.26)); // the founder, holding his church
  if (attr === 'model' || attr === 'sword') { out.push(turned([[0.1, 1.53], [0.125, 1.54], [0.13, 1.6], [0.1, 1.6]], 12).translate(hx, 0, 0.01)); for (let i = 0; i < 6; i++) out.push(ball(hx + 0.12 * sin(i * PI / 3), 1.63, 0.01 + 0.12 * cos(i * PI / 3), 0.024, 0.035, 0.024, 1)); }
  if (attr === 'sword') out.push(tube([[x - 0.2, 1.1, 0.23], [x - 0.2, 0.12, 0.24]], 0.024, { seg: 5 }), tube([[x - 0.3, 1.02, 0.23], [x - 0.1, 1.02, 0.23]], 0.024, { seg: 5 }));
  if (attr === 'crozier') out.push(plate([[-0.1, 0], [0.1, 0], [0.12, 0.13], [0, 0.29], [-0.12, 0.13]], 0.16, { bevel: 0.03 }).translate(hx, 1.53, 0.01), tube([[x - 0.21, 0.05, 0.22], [x - 0.21, 1.0, 0.24], [x - 0.21, 1.5, 0.23], [x - 0.15, 1.63, 0.23], [x - 0.07, 1.57, 0.23], [x - 0.1, 1.5, 0.23]], 0.022, { seg: 6, rings: 26 }));
  if (attr === 'wheel') { out.push(place(new THREE.TorusGeometry(0.19, 0.03, 6, 18), x + 0.06, 0.86, 0.27)); for (let i = 0; i < 3; i++) out.push(place(tube([[-0.19, 0, 0], [0.19, 0, 0]], 0.018, { seg: 5 }), x + 0.06, 0.86, 0.27, { rz: i * PI / 3 })); out.push(place(crease(new THREE.SphereGeometry(0.15, 12, 8, 0, TAU, 0, 1.9), 1.2), hx, 1.48, -0.03, { sy: 1.15 })); }
  if (attr === 'mallet') out.push(place(turned([[0.035, -0.18], [0.03, 0], [0.075, 0.01], [0.09, 0.16], [0, 0.17]], 9), x + 0.1, 1.0, 0.24, { rz: -0.4 }), tube([[x - 0.09, 0.98, 0.26], [x - 0.02, 0.7, 0.27]], [0.02, 0.028], { seg: 5 }), turned([[0.15, 1.5], [0.16, 1.53], [0.1, 1.61], [0, 1.62]], 12).translate(hx, 0, 0)); // a master of the lodge, tools and cap
  if (attr !== 'wheel') out.push(ball(hx, 1.36, 0.08, 0.075, 0.095, 0.06, 2));
  return join(out);
}
// Water-spout hound leaning out along +z from the origin, about 1.1 long
function gargoyle(seed = 1) {
  const out = [tube([[0, -0.04, -0.15], [0, 0, 0.2], [0, 0.05, 0.5], [0, 0.14, 0.78]], t => 0.17 - 0.06 * t + 0.03 * sin(t * PI), { seg: 10 })];
  out.push(ball(0, 0.24, 0.92, 0.135, 0.13, 0.15, 2), place(tube([[0, 0, 0], [0, 0.0, 0.16], [0, -0.02, 0.3]], [0.095, 0.06], { seg: 8 }), 0, 0.24, 0.98), place(tube([[0, 0, 0], [0, -0.07, 0.12], [0, -0.1, 0.24]], [0.075, 0.04], { seg: 7 }), 0, 0.17, 0.98), tint(ball(0, 0.27, 1.3, 0.035, 0.03, 0.03, 1), '#8A6A78'));
  for (const s of [-1, 1]) {
    out.push(tube([[s * 0.08, 0.34, 0.86], [s * 0.17, 0.36, 0.82], [s * 0.21, 0.24, 0.76]], [0.05, 0.03], { seg: 6 }), ball(s * 0.075, 0.31, 1.03, 0.036, 0.036, 0.036, 1), tint(ball(s * 0.078, 0.315, 1.062, 0.016, 0.018, 0.012, 1), '#3A2E3E'));
    out.push(tube([[s * 0.13, 0.02, 0.5], [s * 0.2, -0.12, 0.52], [s * 0.16, -0.24, 0.42], [s * 0.16, -0.27, 0.54]], [0.07, 0.045], { seg: 7 }), ball(s * 0.12, -0.04, 0.05, 0.11, 0.16, 0.17, 2));
    if (seed % 2) out.push(place(plate([[0, 0], [0.14, 0.24], [0.38, 0.34], [0.62, 0.26], [0.48, 0.18], [0.44, 0.04], [0.3, 0.09], [0.2, -0.04]].reverse(), 0.05, { bevel: 0.012 }), s * 0.17, 0.05, 0.45, { ry: PI / 2 - s * 0.3 }));
  }
  return join(out);
}

// ---------- people, horses, cloth ----------
const GEO = { skin: '#EDBE97' };
// about 1.65 tall, facing +z; hands: [[x, y, z] left, right]
function person({ coat = '#4F6FB0', legs = '#3A3F5C', skin = GEO.skin, hair = '#5B3A2A', hat, hatC = '#2A2533', long = false, hands = [[-0.27, 0.78, 0.1], [0.27, 0.78, 0.1]], sit = false, scarf, apron } = {}) {
  const out = [], limb = (pts, r0, r1, c) => tint(tube(pts, [r0, r1], { seg: 8 }), c);
  for (const s of [-1, 1]) {
    out.push(sit ? limb([[s * 0.09, 0.78, 0], [s * 0.11, 0.8, 0.36], [s * 0.11, 0.42, 0.44], [s * 0.11, 0.38, 0.45]], 0.095, 0.06, legs) : limb([[s * 0.09, 0.8, 0], [s * 0.1, 0.42, 0.02], [s * 0.11, 0.07, 0]], 0.095, 0.06, legs));
    out.push(tint(sit ? ball(s * 0.11, 0.33, 0.5, 0.06, 0.05, 0.12) : ball(s * 0.11, 0.05, 0.05, 0.06, 0.055, 0.125), '#33262B'));
    const [hx, hy, hz] = hands[s < 0 ? 0 : 1]; out.push(limb([[s * 0.17, 1.2, 0], [(s * 0.24 + hx) / 2 + s * 0.07, (1.2 + hy) / 2 - 0.07, hz * 0.35], [hx, hy, hz]], 0.07, 0.045, coat), tint(ball(hx, hy, hz, 0.052, 0.052, 0.052, 1), skin));
  }
  out.push(tint(turned([[0, long ? 0.46 : 0.7], [long ? 0.24 : 0.19, long ? 0.46 : 0.7], [0.165, 0.9], [0.195, 1.13], [0.16, 1.25], [0.065, 1.29], [0.055, 1.36], [0, 1.36]], 14).scale(1, 1, 0.74), coat));
  if (apron) out.push(tint(plate([[-0.13, 0.5], [-0.12, 1.12], [0.12, 1.12], [0.13, 0.5]].reverse(), 0.03, { bevel: 0.008 }).translate(0, 0, 0.145), apron));
  if (scarf) out.push(tint(turned([[0.07, 1.26], [0.12, 1.28], [0.12, 1.34], [0.06, 1.37]], 12), scarf), tint(bar(0.02, 0.1, 0.98, 1.3, 0.13, 0.17, 0.012), scarf));
  out.push(tint(ball(0, 1.49, 0.01, 0.125, 0.145, 0.128, 3), skin), tint(ball(0, 1.53, -0.035, 0.137, 0.135, 0.128, 3), hair), tint(ball(0, 1.475, 0.14, 0.024, 0.03, 0.026, 1), skin), ...[-1, 1].map(s => tint(ball(s * 0.046, 1.505, 0.125, 0.015, 0.02, 0.01, 1), '#2A2236')));
  if (hat === 'bowler') out.push(tint(turned([[0.2, 1.585], [0.215, 1.6], [0.2, 1.61], [0.142, 1.605], [0.145, 1.69], [0.1, 1.76], [0, 1.775]], 18), hatC));
  if (hat === 'helmet') out.push(tint(turned([[0.18, 1.58], [0.18, 1.6], [0.15, 1.61], [0.14, 1.68], [0.08, 1.74], [0, 1.75]], 16), hatC));
  if (hat === 'cap') out.push(tint(turned([[0.145, 1.57], [0.15, 1.63], [0.1, 1.68], [0, 1.69]], 14), hatC), tint(ball(0, 1.59, 0.13, 0.1, 0.016, 0.09, 1), hatC));
  if (hat === 'straw') out.push(tint(turned([[0.24, 1.58], [0.24, 1.595], [0.135, 1.6], [0.13, 1.69], [0, 1.7]], 16), '#F4DA94'), tint(turned([[0.138, 1.605], [0.137, 1.64]], 16), C.red));
  return join(out);
}
// harness horse, 1.55 at the withers, facing +x; the head and ears come apart
function horse(coat, dark) {
  const s = (g, c = coat) => tint(g, c), out = [s(tube([[-0.86, 1.18, 0], [-0.6, 1.24, 0], [-0.1, 1.16, 0], [0.4, 1.2, 0], [0.72, 1.3, 0]], t => 0.2 + 0.13 * sin(PI * min(1, t * 1.05)) + 0.05 * sin(t * PI * 2.2) ** 2, { seg: 14, rings: 18 })), s(ball(-0.62, 1.22, 0, 0.32, 0.31, 0.27, 3)), s(ball(0.52, 1.2, 0, 0.3, 0.33, 0.25, 3)), s(tube([[0.55, 1.28, 0], [0.82, 1.62, 0], [1.0, 1.94, 0]], [0.24, 0.125], { seg: 12 }))];
  for (const [x, z, hind] of [[0.56, 0.14, 0], [0.62, -0.14, 0], [-0.68, 0.15, 1], [-0.6, -0.15, 1]]) out.push(s(tube(hind ? [[x + 0.06, 1.12, z], [x + 0.08, 0.72, z], [x - 0.1, 0.46, z], [x - 0.02, 0.1, z]] : [[x, 1.1, z], [x + 0.03, 0.62, z], [x, 0.36, z], [x, 0.1, z]], t => 0.13 * (1 - t) ** 1.4 + 0.052, { seg: 8 })), s(turned([[0.085, 0], [0.075, 0.07], [0.055, 0.13], [0, 0.14]], 9).translate(x + (hind ? 0 : 0.01), 0, z), '#2F2830'), s(turned([[0.066, 0.12], [0.075, 0.16], [0.06, 0.3]], 9).translate(x, 0, z), C.white));
  for (let i = 0; i < 7; i++) { const t = i / 6; out.push(s(ball(lerp(0.6, 0.97, t) - 0.06, lerp(1.52, 2.0, t), 0.05 * sin(i * 2), 0.09, 0.12, 0.05, 1), dark)); }
  out.push(s(new THREE.TorusGeometry(0.3, 0.055, 7, 18).rotateY(PI / 2).scale(1, 1.15, 0.9).rotateZ(-0.35).translate(0.55, 1.36, 0), '#3A2B33'), s(new THREE.TorusGeometry(0.335, 0.022, 5, 18).rotateY(PI / 2).translate(0.05, 1.17, 0), '#3A2B33'), s(tube([[0.55, 1.2, 0.27], [-0.2, 1.14, 0.35], [-0.95, 1.1, 0.27]], 0.022, { seg: 5 }), '#3A2B33'));
  const head = join([s(tube([[-0.04, 0.03, 0], [0.12, 0.02, 0], [0.3, -0.16, 0], [0.42, -0.32, 0]], t => 0.145 - 0.065 * t, { seg: 10 })), s(ball(0.44, -0.33, 0, 0.085, 0.08, 0.075, 2), '#6B5558'), s(place(cut(0.05, 0.3, 0.05, { bevel: 0.015 }), 0.27, -0.03, 0, { rz: 0.82 }), C.white), ...[-1, 1].flatMap(q => [s(ball(0.13, 0.03, q * 0.115, 0.028, 0.034, 0.02, 1), C.ink), s(place(plate([[0, 0], [0.13, 0.02], [0.13, 0.13], [0, 0.12]].reverse(), 0.02, { bevel: 0.005 }), 0.02, -0.02, q * 0.15), '#3A2B33'), s(tube([[0.38, -0.27, q * 0.08], [0.2, -0.12, q * 0.13], [0.0, 0.14, q * 0.1]], 0.014, { seg: 5 }), '#3A2B33')]), s(ball(0.04, 0.17, 0, 0.09, 0.06, 0.05, 1), dark)]);
  return { body: join(out), head, ear: s(crease(new THREE.ConeGeometry(0.045, 0.17, 7).translate(0, 0.08, 0), 1), coat), tail: s(tube([[0, 0, 0], [-0.14, -0.05, 0], [-0.2, -0.35, 0], [-0.17, -0.72, 0]], t => 0.05 + 0.045 * sin(PI * t), { seg: 7 }), dark) };
}
function fiaker() { // open landau, hood folded back, facing +x, about 2.9 long
  const black = '#2E2A3A', red = '#C23B45', out = [], wheel = (x, r) => { for (const z of [-0.62, 0.62]) { out.push(tint(place(new THREE.TorusGeometry(r, 0.035, 6, 24), x, r + 0.03, z), black), tint(place(new THREE.TorusGeometry(r - 0.05, 0.026, 5, 24), x, r + 0.03, z), red), tint(ball(x, r + 0.03, z, 0.08, 0.08, 0.09), red)); for (let i = 0; i < 5; i++) out.push(tint(place(tube([[-r + 0.04, 0, 0], [r - 0.04, 0, 0]], 0.02, { seg: 5 }), x, r + 0.03, z, { rz: i * PI / 5 }), red)); } };
  wheel(-0.95, 0.52); wheel(0.85, 0.4);
  const tub = [[-1.3, 1.35], [-1.32, 1.0], [-1.05, 0.72], [-0.35, 0.62], [0.35, 0.72], [0.62, 1.05], [0.6, 1.28], [0.42, 1.22], [0.24, 1.0], [-0.55, 0.98], [-0.8, 1.32]];
  out.push(tint(plate(tub, 1.02, { bevel: 0.03 }), black), tint(place(sweep(tub.slice(1, 7).reverse(), roll(0.018)), 0, 0, 0.5), C.gilt), tint(bar(-1.18, -0.62, 1.0, 1.14, -0.44, 0.44, 0.05), '#8E3B4A'), tint(bar(-1.28, -1.12, 1.1, 1.62, -0.44, 0.44, 0.06), '#8E3B4A'), tint(bar(0.78, 1.12, 1.3, 1.42, -0.42, 0.42, 0.04), '#8E3B4A'), tint(bar(0.72, 1.3, 0.84, 1.3, -0.4, 0.4, 0.05), black), tint(place(bar(-0.02, 0.02, 0, 0.5, -0.4, 0.4, 0.015), 1.42, 0.92, 0, { rz: -0.35 }), black));
  for (let i = 0; i < 4; i++) out.push(tint(place(bar(0, 0.6 - i * 0.05, 0, 0.09, -0.53, 0.53, 0.035), -1.32, 1.32, 0, { rz: PI * 0.66 + i * 0.16 }), i % 2 ? '#3D3850' : black));
  out.push(tint(tube([[1.3, 0.62, 0], [2.3, 0.86, 0], [3.4, 1.02, 0]], 0.035, { seg: 6 }), '#7A4A30'), ...[-1, 1].map(s => tint(turned([[0.05, 0], [0.09, 0.05], [0.09, 0.2], [0.05, 0.26], [0, 0.3]], 8).translate(0.68, 1.16, s * 0.56), C.gilt)));
  return join(out);
}
const eagle = () => { // two heads, a crown between, sword and orb left to the imagination
  const half = [[0, 0.72], [0.05, 0.62], [0.11, 0.78], [0.09, 0.98], [0.14, 1.1], [0.23, 1.12], [0.3, 1.06], [0.44, 0.99], [0.31, 0.95], [0.26, 0.86], [0.27, 0.74], [0.38, 0.86], [0.5, 1.1], [0.62, 1.22], [0.72, 1.12], [0.7, 1.02], [0.86, 1.06], [0.84, 0.9], [0.97, 0.86], [0.88, 0.74], [0.98, 0.62], [0.84, 0.56], [0.88, 0.4], [0.72, 0.4], [0.7, 0.24], [0.56, 0.32], [0.48, 0.16], [0.38, 0.3], [0.24, 0.16], [0.3, 0.02], [0.4, -0.06], [0.24, -0.1], [0.14, 0.0], [0.13, -0.16], [0.26, -0.34], [0.1, -0.3], [0, -0.42]];
  const pts = [...half, ...half.slice(1, -1).reverse().map(([x, y]) => [-x, y])].reverse(), feathers = [];
  for (const s of [-1, 1]) for (const [x0, y0, x1, y1] of [[0.4, 0.72, 0.66, 1.06], [0.4, 0.62, 0.86, 0.82], [0.38, 0.52, 0.82, 0.58], [0.34, 0.42, 0.68, 0.38]]) feathers.push(tube([[s * x0, y0, 0.06], [s * (x0 + x1) / 2, (y0 + y1) / 2 + 0.02, 0.085], [s * x1, y1, 0.055]], [0.04, 0.022], { seg: 6 }));
  return join([plate(pts, 0.12, { bevel: 0.03 }), ball(0, 0.36, 0.05, 0.2, 0.34, 0.12, 3), ...feathers, ...[-1, 1].map(s => ball(s * 0.2, 1.03, 0.06, 0.028, 0.028, 0.02, 1)), plate([[-0.14, 0], [0.14, 0], [0.18, 0.2], [0.07, 0.12], [0, 0.26], [-0.07, 0.12], [-0.18, 0.2]], 0.1, { bevel: 0.015 }).translate(0, 1.16, 0)]);
};
const birdGeo = c => tint(join([ball(0, 0, 0, 0.055, 0.05, 0.17), ball(0, 0.02, 0.17, 0.045, 0.045, 0.05, 1), plate([[-0.03, 0], [-0.075, -0.24], [0, -0.27], [0.075, -0.24], [0.03, 0]], 0.02, { bevel: 0.004 }).rotateX(PI / 2).translate(0, 0, -0.12)]), c);
const wingGeo = c => tint(plate([[0, 0.07], [0.22, 0.11], [0.44, 0.02], [0.62, -0.2], [0.4, -0.12], [0.2, -0.12], [0, -0.08]].reverse(), 0.02, { bevel: 0.004 }).rotateX(PI / 2), c);

export function build(scene) {
  const k = makeKit(scene, { sky: C.sky }), { root } = k, K = makeParts(), { crocket, leaf, finial, gablet, console_, canopy } = K;
  const ledge = (x1, x2, y, z, m = 'stone', o) => k.ledge(x1, x2, y, z, m, o);
  const prop = o => { o.traverse(c => { c.userData.prop = true; }); return o; };
  const mat = paintMat(), stoneMat = stonePaint(ashlar());
  const mesh = (g, m = mat, x = 0, y = 0, z = 0, parent = root) => { const q = k.mesh(g, m, parent); q.position.set(x, y, z); return q; };
  const zones = {}, paints = {};                     // everything fixed ends up in a few meshes, cut into bands of height so the camera can drop what it doesn't see
  const into = (bag, g, y) => { const key = (y ?? (g.computeBoundingBox(), (g.boundingBox.min.y + g.boundingBox.max.y) / 2)) / 8 | 0; (bag[key] ??= []).push(g); };
  const put = (g, x = 0, y = 0, z = 0, o, soot = 0) => into(zones, patina(place(g, x, y, z, o), soot));
  const add = (g, x = 0, y = 0, z = 0, o) => into(paints, x || y || z || o ? place(g, x, y, z, o) : g);
  const crockets = [], pins = {};
  const stoneTint = (x, y, z) => stoneTone(sootAt(x, y, z)).clone();
  const bud = (x, y, z, s, o = {}) => crockets.push({ x, y, z, s, color: stoneTint(x, y, z), ...o });
  const pin = (x, y, z, h, s, plain = z < TZ + 1 || x < -4 || x > 14) => (pins[[h, s, plain]] ??= { h, s, plain, at: [] }).at.push({ x, y, z, color: stoneTint(x, y + 1, z) });
  const COURSE = [[0, 0], [0.05, 0.02], [0.07, 0.08], [0.15, 0.11], [0.17, 0.15], [0.17, 0.2], [0, 0.3]], CORNICE = [[0, 0], [0.06, 0.02], [0.08, 0.1], [0.2, 0.2], [0.27, 0.22], [0.3, 0.3], [0.3, 0.4], [0, 0.42]], PLINTH = [[0, 0], [0.14, 0], [0.14, 0.24], [0, 0.4]];
  const course = (x1, x2, y, z, prof = COURSE, soot = 0) => put(moulding(prof, x2 - x1, { wear: 0.01, seed: y + x1, angle: 0.5 }), (x1 + x2) / 2, y, z, undefined, soot);
  const windows = [];
  const glaze = (cx, sill, spring, w, z) => { const g = new THREE.ShapeGeometry(shapeOf(opening(cx, sill, w, spring - sill, 8))), p = g.attributes.position, u = g.attributes.uv; for (let i = 0; i < p.count; i++) u.setXY(i, p.getX(i) / 1.7, p.getY(i) / 1.7); windows.push(g.translate(0, 0, z)); };
  // moulded jambs, slender mullions, pointed lights under foiled circles
  const tracery = (cx, sill, spring, w, z, n = 3, { bars = 0, soot = 0 } = {}) => {
    put(sweep(opening(cx, sill, w, spring - sill, 9), [[-0.03, -0.45], [-0.03, -0.2], [0.04, -0.1], [0.06, 0.02], [0.13, 0.08], [0.2, 0.02], [0.22, -0.02]]), 0, 0, z, undefined, soot - 0.1);
    const lw = w / n, m = z - 0.24;
    for (let i = 1; i < n; i++) put(bar(cx - w / 2 + i * lw - 0.045, cx - w / 2 + i * lw + 0.045, sill, spring + 0.02, m - 0.07, m + 0.07, 0.03), 0, 0, 0, undefined, soot);
    for (let i = 0; i < n; i++) put(sweep(pointed(cx - w / 2 + (i + 0.5) * lw, spring, lw - 0.03, 5), roll(0.045)), 0, 0, m - 0.03, undefined, soot);
    const R = w * (n > 2 ? 0.235 : 0.215), cy = spring + w * (n > 2 ? 0.53 : 0.5);
    put(sweep(circle(cx, cy, R + 0.03), roll(0.05), { closed: true }), 0, 0, m - 0.03, undefined, soot); put(sweep(foil(cx, cy, R - 0.03, 4, PI / 4, 5), roll(0.032), { closed: true }), 0, 0, m - 0.02, undefined, soot);
    if (n > 2) for (const s of [-1, 1]) put(sweep(foil(cx + s * w * 0.29, spring + w * 0.37, w * 0.095, 3, 0, 4), roll(0.03), { closed: true }), 0, 0, m - 0.02, undefined, soot);
    for (let i = 1; i <= bars; i++) { const y = sill + (spring - sill) * i / (bars + 0.35); add(tint(bar(cx - w / 2, cx + w / 2, y - 0.03, y + 0.03, m - 0.1, m + 0.1, 0.012), C.iron)); ledge(cx - w / 2 + 0.05, cx + w / 2 - 0.05, y + 0.03, m + 0.1, 'metal'); }
    glaze(cx, sill, spring, w, z - 0.42);
  };
  const figure = (kind, x, y, z, s = 1, soot = 0) => { put(statue(kind, round(x * 3 + y)), x, y + 0.03 * s, z, { s, ry: clamp((TX - x) * 0.06, -0.3, 0.3) }, soot); };
  const niche = (kind, x, y, z, s = 1) => { put(console_, x, y, z, { s }); figure(kind, x, y, z, s); put(canopy, x, y + 1.95 * s, z - 0.04, { s }); };
  // a stepped buttress; each set-off is a weathered slope with a lip
  const pier = (x, w, z0, steps, { top, soot = 0 } = {}) => steps.forEach(([ya, yb, z], i) => {
    put(tess(cut(w, yb - ya, z - z0, { bevel: 0.05 }), 1.1), x, (ya + yb) / 2, (z + z0) / 2, undefined, soot);
    if (yb - ya > 1.6) put(sweep(opening(x, ya + 0.45, w * 0.52, yb - ya - 0.9 - w * 0.5, 5), roll(0.032)), 0, 0, z - 0.005, undefined, soot);
    course(x - w / 2 - 0.04, x + w / 2 + 0.04, yb - 0.24, z - 0.02, COURSE, soot);
    if (steps[i + 1]) put(moulding([[0, 0], [z - steps[i + 1][2] + 0.02, 0], [0, 0.42]], w, { angle: 0.4 }), x, yb, steps[i + 1][2] - 0.01, undefined, soot);
  });
  const rail = (x1, x2, y, z, ry = 0) => { // pierced parapet: quatrefoils in squares, coping on top
    const n = max(1, round((x2 - x1) / 0.62)), w = (x2 - x1) / n, holes = Array.from({ length: n }, (_, i) => foil(-(x2 - x1) / 2 + (i + 0.5) * w, 0.42, min(w, 0.62) * 0.43, 4, PI / 4, 6));
    put(plate([[-(x2 - x1) / 2, 0], [(x2 - x1) / 2, 0], [(x2 - x1) / 2, 0.76], [-(x2 - x1) / 2, 0.76]], 0.14, { bevel: 0.02, holes }), (x1 + x2) / 2, y, z, { ry }); put(cut(x2 - x1 + 0.06, 0.13, 0.26, { bevel: 0.035, wear: 0.008, cell: 0.4 }), (x1 + x2) / 2, y + 0.82, z, { ry });
  };

  // =========================================================
  // THE SQUARE and the old sacristy with its copper roof
  // =========================================================
  { const g = new THREE.PlaneGeometry(90, 60).rotateX(-PI / 2).translate(4, 0, -8), p = g.attributes.position, u = g.attributes.uv; for (let i = 0; i < p.count; i++) u.setXY(i, p.getX(i) / 8, p.getZ(i) / 8); const m = mesh(g, toon('#fff', { map: setts() })); m.castShadow = false; }
  ledge(-9, 14, 0, 2.0, 'stone', { cp: 0 });
  const SZ = 1.6;
  put(boxGeo(-3.3, 3.3, 0, 2.6, 0, SZ, 0.7), 0, 0, 0, undefined, 0.12);
  course(-3.42, 3.42, 0, SZ, PLINTH); course(-3.42, 3.42, 2.42, SZ, CORNICE);
  for (const s of [-1, 1]) put(cut(0.36, 2.42, 0.16, { bevel: 0.04, wear: 0.012, cell: 0.3, seed: s }), s * 3.14, 1.21, SZ);
  for (const x of [-2.32, 2.32]) {
    const w = 0.92; add(tint(new THREE.PlaneGeometry(w, 1.25), '#3B4468'), x, 1.6, SZ + 0.015);
    put(bar(x - 0.62, x + 0.62, 0.84, 0.97, SZ, SZ + 0.2, 0.03, 0.008)); for (const s of [-1, 1]) put(bar(x + s * 0.53 - 0.08, x + s * 0.53 + 0.08, 0.95, 2.15, SZ - 0.05, SZ + 0.1)); put(bar(x - 0.66, x + 0.66, 2.1, 2.24, SZ - 0.05, SZ + 0.18, 0.03));
    for (let i = 0; i < 4; i++) add(tint(tube([[x - 0.33 + i * 0.22, 0.95, SZ + 0.09], [x - 0.33 + i * 0.22, 2.12, SZ + 0.09]], 0.018, { seg: 6 }), C.iron)); // grille
    for (const y of [1.36, 1.74]) { add(tint(bar(x - 0.48, x + 0.48, y - 0.028, y + 0.028, SZ + 0.03, SZ + 0.14, 0.012), C.iron)); ledge(x - 0.44, x + 0.44, y + 0.028, SZ + 0.14, 'metal'); }
  }
  { // the door, and a sign for people with plans
    add(tint(plate(opening(0, 0.02, 1.0, 1.35, 6).map(([x, y]) => [x, min(y, 2.08)]), 0.08, { bevel: 0.01 }), '#8A4A33'), 0, 0, SZ + 0.02); put(sweep([[-0.5, 0], [-0.5, 1.9], [-0.38, 2.06], [0.38, 2.06], [0.5, 1.9], [0.5, 0]], [[-0.02, 0], [0, 0.1], [0.1, 0.16], [0.17, 0.08], [0.18, 0]]), 0, 0, SZ);
    for (let i = -2; i <= 2; i++) add(tint(bar(i * 0.2 - 0.09, i * 0.2 + 0.09, 0.06, 1.95, SZ + 0.05, SZ + 0.08, 0.012), i % 2 ? '#9A5539' : '#8A4A33'));
    for (const y of [0.62, 1.55]) { add(tint(plate([[-0.46, -0.05], [0.2, -0.05], [0.3, -0.1], [0.4, 0], [0.3, 0.1], [0.2, 0.05], [-0.46, 0.05]], 0.07, { bevel: 0.012 }), C.iron), 0, y, SZ + 0.1); ledge(-0.42, 0.34, y + 0.05, SZ + 0.14, 'metal'); }
    add(tint(new THREE.TorusGeometry(0.075, 0.018, 6, 14), C.gilt), 0.33, 1.08, SZ + 0.13);
    const sg = mesh(new THREE.PlaneGeometry(0.82, 0.54), toon('#fff', { map: textTex(512, 320, C.white, C.ink, ['TURM →', '343 STUFEN', '…oder außen rum'], [92, 74, 46]) }), -1.18, 1.62, SZ + 0.085); add(tint(bar(-1.63, -0.73, 1.31, 1.93, SZ, SZ + 0.07, 0.015), C.woodDark)); prop(sg);
    put(cut(1.5, 0.16, 0.5, { bevel: 0.04, wear: 0.01 }), 0, 0.08, SZ + 0.28);
  }
  // standing-seam copper, old green with one new patch
  const cu = (y, o = 0) => { const t = (y - 2.82) / 1.55; return lerp(SZ + 0.24, 0.42, t) + o; }, cuA = Math.atan2(SZ - 0.18, 1.55);
  { const L = hypot(1.55, SZ - 0.18), at = (x, y, o) => [x, y, cu(y, o)];
    for (let i = 0; i < 9; i++) { const x = -3.28 + (i + 0.5) * 0.73; add(tint(cut(0.74, L, 0.06, { bevel: 0.01 }), i === 6 ? C.copperNew : ['#63B79B', '#5AAE94', '#6FC0A3'][i % 3]), ...at(x, 3.595, 0), { rx: -cuA }); }
    for (let i = 0; i <= 9; i++) add(tint(cut(0.045, L, 0.07, { bevel: 0.015 }), C.copperDark), ...at(-3.28 + i * 0.73, 3.6, 0.05), { rx: -cuA });
    for (const y of [3.28, 3.8]) { add(tint(tube([[-3.2, y, cu(y, 0.13)], [3.2, y, cu(y, 0.13)]], 0.032, { seg: 7 }), C.copperDark)); for (let i = 0; i < 9; i++) add(tint(bar(-0.03, 0.03, -0.07, 0.03, -0.12, 0.03, 0.01), C.copperDark), -2.92 + i * 0.73, y, cu(y, 0.13)); ledge(-3.2, 3.2, y + 0.03, cu(y, 0.14), 'metal'); }
    add(tint(moulding([[0, 0], [0.12, 0], [0.12, 0.07], [0, 0.16]], 6.7), C.copperDark), 0, 4.3, 0.3); for (const s of [-1, 1]) add(tint(wallGeo([[0, 0], [SZ + 0.2, 0], [0.35, 1.5], [0, 1.5]], [], -0.03, 0.03, 9).rotateY(-PI / 2), C.copperDark), s * 3.32, 2.84, 0); }

  // =========================================================
  // THE NAVE, south side
  // =========================================================
  const BAYS = [-7.2, -3.6, 0, 3.6], BUTT = [-9, -5.4, -1.8, 1.8], WY = 5.1, WS = 8.3, WW = 2.15;
  put(boxGeo(-9.4, 5, 0, 4.7, -3, 0.14, 0.8)); put(boxGeo(-9.4, 5, 4.7, EAVE, -5, -0.46, 1.6), 0, 0, 0, undefined, 0.2);
  for (const x of BAYS) { put(wallGeo([[x - 1.8, 4.6], [x + 1.8, 4.6], [x + 1.8, EAVE], [x - 1.8, EAVE]], [opening(x, WY, WW, WS - WY, 9)], -0.5, 0, 0.75)); tracery(x, WY, WS, WW, 0, 3, { bars: 5 }); course(x - 1.4, x + 1.4, 4.74, 0.06, [[0, 0], [0.12, 0.05], [0.2, 0.14], [0.2, 0.2], [0, 0.42]]); }
  course(-9.4, 5, 0, 0.14, PLINTH);
  BUTT.forEach((x, i) => {
    pier(x, 0.86, -0.1, i === 3 ? [[3.2, 4.7, 0.62], [4.7, 7.7, 0.5], [7.7, 11.6, 0.38]] : [[i === 2 ? 3.2 : 0, 4.7, 0.72], [4.7, 7.7, 0.56], [7.7, 11.3, 0.4]]);
    if (i < 3) { niche(['crozier', 'wheel', 'sword'][i], x, 8.35, 0.62, 0.82); pin(x, 11.3, 0.12, 4.2, 0.6); }
  });
  // gravestones from the churchyard that lay here until 1732, let into the wall
  [[-4.35, 1.25, 0.8, 1.5], [-3.75, 0.95, 0.42, 0.9], [-6.6, 1.35, 1.0, 1.7], [-7.75, 1.15, 0.7, 1.2]].forEach(([x, y, w, h], i) => { add(tint(plate(i % 2 ? opening(0, -h / 2, w, h * 0.55, 5) : [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]], 0.12, { bevel: 0.03 }), ['#C98F7E', '#CFC2B4', '#B9AFA9', '#D3A58E'][i]), x, y + 0.2, 0.18); add(tint(join([plate(foil(0, h * 0.2, w * 0.26, 4, 0, 4), 0.05, { bevel: 0.01 }), ...[0, 1, 2].map(j => place(cut(w * (0.6 - 0.1 * j), 0.05, 0.04, { bevel: 0.01 }), 0, -h * (0.1 + j * 0.1), 0))]), '#A07C74'), x, y + 0.2, 0.25); });
  // openwork gables over the windows
  const gable = (x, z) => {
    const arch = pointed(x, WS, WW + 0.45, 9), feet = [x - 1.72, 9.55], inner = arch.filter(q => q[1] > 9.55), apex = 15.1, hw = y => 1.72 * (apex - y) / (apex - 9.55);
    const out = [feet, [x, apex], [x + 1.72, 9.55], ...inner.reverse()];
    put(wallGeo(out, [foil(x, 11.65, 0.56, 4, PI / 4, 6), foil(x, 13.0, 0.3, 3, 0, 6)], 0.02, 0.24, 0.7));
    add(tint(new THREE.ShapeGeometry(shapeOf([[x - 0.85, 10.9], [x + 0.85, 10.9], [x + 0.35, 13.5], [x - 0.35, 13.5]])), '#5E5470'), 0, 0, 0.1);
    put(sweep(circle(x, 11.65, 0.72), roll(0.05), { closed: true }), 0, 0, 0.23);
    put(sweep([[x - 1.76, 9.5], [x, apex + 0.06], [x + 1.76, 9.5]], [[-0.17, 0.2], [-0.15, 0.3], [-0.05, 0.36], [0.08, 0.32], [0.1, 0.0], [0.08, -0.04]], { angle: 0.6 }));
    put(sweep(inner.length ? pointed(x, WS, WW + 0.5, 9).filter(q => q[1] > 9.2) : arch, roll(0.06)), 0, 0, 0.2);
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { const y = 10.3 + i * 1.12; bud(x + s * (hw(y) + 0.1), y, 0.2, 1.45 - i * 0.08, { ry: s > 0 ? 0 : PI, rz: 0.15 }); }
    put(finial, x, apex - 0.1, 0.16, { s: 1.15 });
  };
  for (const x of BAYS.slice(0, 3)) gable(x, 0.2);
  // the eaves: a gutter walk behind a parapet
  course(1.75, 5.05, EAVE - 0.42, -0.02, CORNICE); course(-9.4, 1.75, EAVE - 0.42, -0.28, CORNICE); put(boxGeo(-9.4, 5.05, EAVE - 0.3, EAVE - 0.02, -1.4, 0.0, 1.5));
  for (const [a, b] of [[-9.0, -5.4], [-5.4, -1.8], [-1.8, 1.8], [1.8, 4.95]]) rail(a, b, EAVE, -0.1);
  for (const x of BUTT.slice(0, 3)) put(gargoyle(round(x)), x, 10.95, 0.42, { s: 0.9, rx: 0.12 });
  ledge(1.85, 4.9, EAVE + 0.885, 0.03, 'stone', { cp: 1 }); ledge(1.85, 4.9, EAVE - 0.02, 0.28, 'stone', { cp: 1 });

  // =========================================================
  // SCAFFOLD on the fourth bay, whose gable is down for repair
  // =========================================================
  const SX1 = 2.35, SX2 = 4.85, SF = 0.92, decks = [5.55, 7.25, 8.95, 10.65];
  { const pipes = [], couplers = [];
    for (const x of [SX1, 3.6, SX2]) for (const z of [0.42, SF]) pipes.push(tube([[x, 4.4, z], [x, 11.55, z]], 0.032, { seg: 7 }));
    decks.forEach((y, i) => {
      for (const z of [0.42, SF]) pipes.push(tube([[SX1 - 0.2, y - 0.09, z], [SX2 + 0.2, y - 0.09, z]], 0.03, { seg: 7 }));
      for (let j = 0; j < 2; j++) { const x1 = SX1 - 0.12 + j * 1.3, x2 = x1 + (j ? 1.42 : 1.28); if (i === 2 && !j) continue; for (const [q, c] of [[0, C.wood], [1, '#CF9A5C']]) add(place(tint(cut(x2 - x1, 0.055, 0.25, { bevel: 0.012, wear: 0.006 }), c), (x1 + x2) / 2, y, 0.55 + q * 0.27, { rz: 0.008 * (j - q) })); ledge(x1, x2, y + 0.028, 0.945, 'wood'); }
      if (i < 4) { const yy = y + (i < 3 ? 1.0 : 0.62); pipes.push(tube([[SX1 - 0.15, yy, SF + 0.03], [SX2 + 0.15, yy, SF + 0.03]], 0.028, { seg: 7 })); ledge(SX1 - 0.15, SX2 + 0.15, yy + 0.028, SF + 0.06, 'metal'); for (const x of [SX1, 3.6, SX2]) couplers.push(bar(x - 0.05, x + 0.05, yy - 0.05, yy + 0.05, SF - 0.03, SF + 0.075, 0.015)); }
      for (const x of [SX1, 3.6, SX2]) couplers.push(bar(x - 0.05, x + 0.05, y - 0.14, y - 0.04, SF - 0.03, SF + 0.05, 0.015));
    });
    pipes.push(tube([[SX1, 5.5, SF - 0.05], [3.6, 7.15, SF - 0.05]], 0.026, { seg: 6 }), tube([[SX2, 8.9, SF - 0.05], [3.6, 10.55, SF - 0.05]], 0.026, { seg: 6 }));
    add(tint(join(pipes), C.galv)); add(tint(join(couplers), '#D08A3E'));
    const net = prop(mesh(new THREE.PlaneGeometry(2.62, 3.5, 10, 10), toon('#fff', { map: netTex(), side: THREE.DoubleSide }), 3.6, 10.4 - 1.72, 0.38)); { const p = net.geometry.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, 0.035 * sin(p.getX(i) * 5) * sin(p.getY(i) * 2.2)); net.geometry.computeVertexNormals(); }
    // stones of the missing gable, numbered for the way back up
    [[4.55, 10.68, 0.52, 0.42, 0.3, '14'], [4.1, 10.68, 0.34, 0.3, 0.28, '7'], [2.35, 5.58, 0.42, 0.34, 0.3, '23']].forEach(([x, y, w, h, d, n], i) => { put(cut(w, h, d, { bevel: 0.04, wear: 0.02, seed: i }), x, y + h / 2, 0.62, undefined, -0.4); prop(mesh(new THREE.PlaneGeometry(0.24, 0.2), new THREE.MeshBasicMaterial({ map: canvasTex(96, 80, g => { g.clearRect(0, 0, 96, 80); g.fillStyle = '#F6DFA8'; g.fillRect(0, 0, 96, 80); g.fillStyle = C.red; g.font = `64px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(n, 48, 44); }) }), x, y + h * 0.5, 0.62 + d / 2 + 0.012)); });
  }
  // the hoist: a tub on a rope, swinging between the window and the scaffold
  { const px = 1.42, py = 12.55, mv = k.mover(px, py, t => 0.11 * sin(t * 0.95) + 0.05 * gustAt(t) * sin(t * 2.6)), G = [], z = 0.8, len = 3.5;
    G.push(tint(tube([[0, 0.1, z], [0, -len + 0.55, z]], 0.024, { seg: 6 }), C.rope)); for (const y of [-0.9, -1.55, -2.2]) { G.push(tint(turned([[0, -0.07], [0.06, -0.05], [0.09, 0], [0.06, 0.05], [0, 0.07]], 9).translate(0, y, z), C.rope)); k.hold(px - 0.06, py + y + 0.04, px + 0.06, py + y + 0.04, z + 0.05, 'wood', { mover: mv }); }
    for (const s of [-1, 1]) G.push(tint(tube([[0, -len + 0.6, z], [s * 0.27, -len + 0.02, z]], 0.016, { seg: 5 }), C.iron));
    G.push(tint(turned([[0, -0.4], [0.24, -0.4], [0.29, 0], [0.32, 0.02], [0.3, 0.05], [0.26, 0.03], [0.22, -0.32], [0, -0.32]], 16).translate(0, -len, z), '#D9833B'), tint(turned([[0.26, -0.24], [0.285, -0.23], [0.29, -0.17], [0.265, -0.17]], 16).translate(0, -len, z), C.white), tint(ball(0.05, -len - 0.02, z, 0.19, 0.12, 0.18), '#E6D3A2'));
    k.hold(px - 0.28, py - len + 0.05, px + 0.28, py - len + 0.05, z + 0.28, 'metal', { mover: mv }); mesh(join(G), mat, 0, 0, 0, mv.group);
    add(tint(tube([[1.42, 12.62, 0.82], [2.1, 12.75, 0.4], [2.6, 12.95, -0.25]], 0.05, { seg: 8 }), C.woodDark)); add(tint(tube([[2.35, 11.6, 0.42], [2.35, 13.2, 0.42]], 0.032, { seg: 7 }), C.galv)); add(tint(new THREE.TorusGeometry(0.1, 0.03, 7, 16), C.iron), 1.42, 12.6, 0.8);
  }

  // the carpenters' template for the missing gable, shored back to the roof
  { const G = [], a = 0.12, y0 = 12.92, top = 14.72, hw = y => 0.62 - (y - y0) * a;
    for (const s of [-1, 1]) G.push(tint(place(cut(0.13, (top - y0) * hypot(1, a), 0.1, { bevel: 0.018, wear: 0.006, cell: 0.4 }), 3.2 + s * hw((y0 + top) / 2), (y0 + top) / 2, -0.17, { rz: s * Math.atan(a), rx: -0.05 }), C.red), tint(tube([[3.2 + s * 0.38, 14.4, -0.2], [3.2 + s * 0.38, 15.9, roofZ(15.9) + 0.03]], 0.045, { seg: 7 }), C.woodDark));
    [[2.6, 3.8, 13.31, -0.06], [2.6, 3.8, 13.8, -0.06], [2.6, 3.8, 14.25, -0.25], [2.6, 3.8, 14.7, -0.6], [2.6, 3.8, 15.1, -1.05], [2.6, 3.8, 15.5, -1.5]].forEach(([x1, x2, y, z], i) => { G.push(tint(cut(x2 - x1 + 0.06, 0.09, 0.09, { bevel: 0.014, wear: 0.006, cell: 0.25 }).translate((x1 + x2) / 2, y - 0.045, z - 0.04), i % 2 ? '#CF9A5C' : C.wood)); ledge(x1, x2, y, z, 'wood'); });
    add(join(G)); }

  // =========================================================
  // THE ROOF
  // =========================================================
  const roofMat = toon('#fff', { map: roofTex() }), roofA = Math.atan(1 / SLOPE), onRoof = (x, y, o = 0) => [x, y, roofZ(y) + o];
  const roofSlab = (x1, x2, y0, y1, m = roofMat, dz = 0) => { const g = new THREE.BufferGeometry(), n = [0, sin(roofA), cos(roofA)], u = x => x / ROOFW, v = y => (y - ROOF0) / (RIDGE - ROOF0); g.setAttribute('position', new THREE.Float32BufferAttribute([x1, y0, roofZ(y0) + dz, x2, y0, roofZ(y0) + dz, x2, y1, roofZ(y1) + dz, x1, y1, roofZ(y1) + dz], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute([...n, ...n, ...n, ...n], 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([u(x1), v(y0), u(x2), v(y0), u(x2), v(y1), u(x1), v(y1)], 2)); g.setIndex([0, 1, 2, 0, 2, 3]); return mesh(g, m); };
  roofSlab(-13.5, 7.2, ROOF0 - 0.4, RIDGE); roofSlab(7, 26, ROOF0 - 0.4, 21.6);
  add(tint(moulding([[0.1, 0], [0.2, 0.05], [0.18, 0.2], [0.08, 0.34], [-0.05, 0.36]], 20.8, { depth: 0.2 }), C.tile.gold), -3.1, RIDGE - 0.1, roofZ(RIDGE)); add(tint(moulding([[0.1, 0], [0.2, 0.05], [0.18, 0.2], [0.05, 0.3]], 19, { depth: 0.2 }), C.tile.gold), 16.5, 21.5, roofZ(21.6));
  for (let i = 0; i < 12; i++) add(tint(place(leaf, 0, 0, 0, { s: 0.75 }), C.tile.gold), -12.6 + i * 1.75, RIDGE + 0.2, roofZ(RIDGE));
  add(tint(boxGeo(-13.5, 7.2, 12, RIDGE - 0.1, -14, -13.9, 30), '#5F6B86')); 
  const dormers = [];
  const dormer = (x, y, open = 0) => { // y = sill
    const z = roofZ(y) + 0.42, w = 0.33, back = -1.1, g = [];
    g.push(tint(plate([[-w, 0], [w, 0], [w, 0.5], [0, 0.88], [-w, 0.5]], 0.9, { bevel: 0.015 }).translate(0, 0, -0.45), C.copper));
    for (const s of [-1, 1]) g.push(tint(place(cut(0.56, 0.055, 1.15, { bevel: 0.015 }), s * 0.21, 0.73, -0.42, { rz: -s * 0.85 }), C.copperDark));
    g.push(tint(cut(0.86, 0.07, 0.22, { bevel: 0.02 }).translate(0, -0.03, 0.04), C.copperDark), tint(ball(0, 0.95, 0.12, 0.045, 0.07, 0.045), C.gilt));
    g.push(tint(new THREE.PlaneGeometry(0.42, 0.44).translate(0, 0.27, 0.008), C.recess));
    if (!open) { for (let i = 0; i < 4; i++) g.push(tint(bar(-0.2, 0.2, 0.09 + i * 0.1, 0.15 + i * 0.1, 0, 0.025, 0.008), i % 2 ? '#B5694A' : '#C27A52')); } else g.push(tint(place(cut(0.2, 0.42, 0.03, { bevel: 0.008 }), 0.3, 0.27, 0.07, { ry: -0.9 }), '#C27A52'));
    add(join(g), x, y, z); ledge(x - 0.42, x + 0.42, y + 0.005, z + 0.14, 'metal'); dormers.push([x, y, z]);
  };
  const board = (x1, x2, y, tilt = 0) => { const z = roofZ(y); add(place(tint(cut(x2 - x1, 0.06, 0.3, { bevel: 0.014, wear: 0.008, cell: 0.2 }), C.wood), (x1 + x2) / 2, y, z + 0.17, { rz: tilt })); for (const x of [x1 + 0.2, x2 - 0.2]) add(tint(place(plate([[0, 0], [0.3, 0.26], [0.3, 0.3], [0, 0.3]], 0.05, { bevel: 0.01 }), 0, 0, 0, { ry: -PI / 2 }), C.iron), x, y - 0.33 + tilt * (x - (x1 + x2) / 2), z + 0.02); k.hold(x1, y + 0.03 - tilt * (x2 - x1) / 2, x2, y + 0.03 + tilt * (x2 - x1) / 2, z + 0.32, 'wood'); };
  const hookGeo = tint(join([tube([[-0.085, 0.14, -0.06], [-0.085, 0, 0.0], [-0.075, -0.05, 0.1], [0, -0.055, 0.12], [0.075, -0.05, 0.1], [0.085, 0, 0], [0.085, 0.14, -0.06]], 0.024, { seg: 6, rings: 20 }), cut(0.22, 0.12, 0.03, { bevel: 0.01 }).translate(0, 0.1, -0.03)]), C.copperNew), hooks = [];
  const hook = (x, y) => { hooks.push({ x, y, z: roofZ(y) + 0.02 }); ledge(x - 0.08, x + 0.08, y - 0.03, roofZ(y) + 0.13, 'metal'); };
  const looseTiles = (x, y, seed) => { // replacements that don't match, and don't hold
    const g = join([0, 1, 2].map(i => tint(place(plate([[-0.115, 0.13], [0.115, 0.13], [0.115, -0.08], [0.06, -0.13], [-0.06, -0.13], [-0.115, -0.08]], 0.05, { bevel: 0.012 }), (i - 1) * 0.22, (i % 2) * 0.03, 0.01 * i, { rz: (i - 1) * 0.07 * seed }), ['#E9785A', '#F09A6B', '#DE6A50'][i]))).rotateX(-roofA);
    const h = ledge(x - 0.28, x + 0.28, y + 0.13, roofZ(y) + 0.1, 'stone', { kind: 'loose' }); k.looseMesh(h, mesh(g, mat, x, y, roofZ(y) + 0.09));
  };
  const guard = (x1, x2, y) => { for (const o of [0, 0.17]) add(tint(tube([onRoof(x1, y + o, 0.2), onRoof(x2, y + o, 0.2)], 0.028, { seg: 7 }), C.iron)); for (let x = x1 + 0.15; x < x2; x += 1.15) add(tint(bar(-0.025, 0.025, -0.06, 0.24, -0.2, 0.03, 0.01), C.iron), ...onRoof(x, y, 0.2)); ledge(x1, x2, y + 0.198, roofZ(y) + 0.2, 'metal'); };

  board(2.1, 3.7, 13.55); board(2.27, 3.17, 16.46); dormer(4.25, 13.75); dormer(-2.4, 13.75, 1); dormer(-7, 13.75);
  for (const [x, y] of [[2.0, 14.3], [1.05, 14.6], [0.75, 14.35], [-0.2, 14.1], [-1.1, 14.55], [-3.6, 14.4]]) hook(x, y);
  looseTiles(1.7, 14.62, 1); guard(-6.2, 4.75, 15.05);
  for (const [x, y] of [[2.93, 16.01], [3.38, 16.0], [3.28, 16.68], [3.05, 17.32], [3.22, 17.08], [3.21, 18.5], [3.75, 18.0], [4.45, 16.9], [-0.9, 15.9], [-0.35, 16.5], [-1.4, 17.0], [4.2, 18.55], [3.5, 18.45], [4.75, 17.75]]) hook(x, y);
  dormer(3.95, 17.35, 1); dormer(-1.0, 17.65); dormer(-5, 17.4); looseTiles(2.0, 17.6, -1); looseTiles(-1.75, 18.4, 1);
  board(0.0, 1.3, 19.95, 0.0); board(2.0, 3.1, 19.05, 0.05);
  for (const [x, y] of [[-0.6, 18.95], [-0.1, 19.35], [1.65, 19.5], [3.45, 19.45], [2.75, 19.75], [1.75, 20.3], [3.95, 19.15], [0.7, 20.6], [-1.2, 19.3]]) hook(x, y);
  dormer(0.2, 21.3); dormer(-3.4, 21.0); dormer(-7, 20.9);
  // the slater's ladder: hung on one hook, so it walks
  { const px = 1.45, py = 19.35, len = 3.0, mv = k.mover(px, py, t => 0.13 * sin(t * 1.05) + 0.1 * gustAt(t) * sin(t * 2.3)), G = [], zl = y => roofZ(py + y) + 0.2;
    for (const s of [-1, 1]) G.push(tint(tube([[s * 0.21, 0.05, zl(0.05)], [s * 0.22, -len / 2, zl(-len / 2)], [s * 0.23, -len, zl(-len)]], 0.034, { seg: 7 }), C.wood), tint(tube([[s * 0.21, 0.05, zl(0)], [0, 0.24, zl(0.1) - 0.1]], 0.02, { seg: 5 }), C.iron));
    for (let i = 0; i < 6; i++) { const y = -0.2 - i * 0.5; if (i === 3) continue; G.push(tint(place(tube([[-0.23, 0, 0], [0.23, 0, 0]], 0.032, { seg: 7 }), 0, y, zl(y) + 0.02), '#D7A462')); k.hold(px - 0.19, py + y + 0.03, px + 0.19, py + y + 0.03, zl(y) + 0.05, 'wood', { mover: mv }); }
    mesh(join(G), mat, 0, 0, 0, mv.group); add(tint(new THREE.TorusGeometry(0.07, 0.024, 6, 14), C.iron), px, py + 0.24, roofZ(py) + 0.12); }
  // the catwalk: from the roof out to the tower
  const CA = [2.35, roofZ(20.5) + 0.35], CB = [4.86, F2 + 0.42], cwY = 20.45, cw = t => [lerp(CA[0], CB[0], t), lerp(CA[1], CB[1], t)], cwL = hypot(CB[0] - CA[0], CB[1] - CA[1]), cwR = -Math.atan2(CB[1] - CA[1], CB[0] - CA[0]);
  { const G = [], rise = 0.85, P = (t, y) => { const [x, z] = cw(t); return [x, y + rise * t, z]; };
    for (const q of [0, 1]) for (let i = 0; i < 2; i++) { const [x, z] = cw(0.25 + i * 0.5); G.push(place(tint(cut(cwL / 2 + 0.06, 0.06, 0.24, { bevel: 0.014, wear: 0.008, cell: 0.3 }), (i + q) % 2 ? C.wood : '#CF9A5C'), x - q * 0.25 * sin(-cwR), cwY + rise * (0.25 + i * 0.5), z - q * 0.25 * cos(cwR), { ry: cwR, rz: Math.atan(rise / cwL) })); }
    const top = t => cwY + 0.5 + 0.45 * clamp((t - 0.2) / 0.4, 0, 1); // the rail climbs toward the tower: that is the way
    for (let i = 0; i <= 5; i++) G.push(tint(tube([P(i / 5, cwY - 0.1), P(i / 5, top(i / 5) + 0.03)], 0.028, { seg: 6 }), C.galv)); G.push(tint(tube([P(-0.02, cwY + 0.5), P(1.02, cwY + 0.5)], 0.028, { seg: 7 }), C.galv), tint(tube([P(0.2, top(0.2)), P(0.6, top(0.6))], 0.028, { seg: 7 }), C.galv), tint(tube([P(0.6, top(0.6)), P(1.02, top(1))], 0.028, { seg: 7 }), C.galv));
    { const [x, y, z] = P(1, cwY + 1.0); G.push(tint(turned([[0.09, 0], [0.1, 0.05], [0.07, 0.06]], 8).translate(x, y, z), C.iron), tint(turned([[0.075, 0.05], [0.085, 0.15], [0.07, 0.24]], 8).translate(x, y, z), '#FFD98A'), tint(turned([[0.1, 0.24], [0.04, 0.32], [0, 0.33]], 8).translate(x, y, z), C.red)); } // a lamp at the far end
    for (const t of [0.2, 0.55]) { const A = P(t, cwY - 0.05), B = [A[0] - 0.5, cwY - 1.1, roofZ(cwY - 1.1)], at = u => A.map((v, i) => lerp(B[i], v, u)); G.push(tint(tube([A, B], 0.04, { seg: 6 }), C.woodDark)); for (const u of [0.3, 0.55, 0.8]) { const [x, y, z] = at(u); G.push(place(tint(cut(0.34, 0.06, 0.09, { bevel: 0.014 }), C.wood), x, y, z + 0.05)); ledge(x - 0.15, x + 0.15, y + 0.03, z + 0.1, 'wood'); } } // cleated struts: a second way up
    add(join(G)); for (let i = 0; i < 10; i++) { const a = cw(i / 10), b = cw((i + 1) / 10); for (const [y, m, dz] of [[cwY + 0.03, 'wood', 0.1], [i < 2 ? 0 : top((i + 0.5) / 10) + 0.03, 'metal', 0.02], [cwY + 0.53, 'metal', 0.02]]) if (y) ledge(a[0], b[0], y + rise * (i + 0.5) / 10, (a[1] + b[1]) / 2 + dz, m); } }
  for (const [x, y] of [[5.42, 20.95], [5.56, 21.4], [5.4, 21.85], [4.95, 22.85]]) { const z = F2 + 0.02; add(tint(tube([[x - 0.19, y, z - 0.03], [x - 0.19, y, z + 0.13], [x + 0.19, y, z + 0.13], [x + 0.19, y, z - 0.03]], 0.028, { seg: 6 }), '#DB5F45')); ledge(x - 0.17, x + 0.17, y + 0.03, z + 0.14, 'metal'); } add(tint(join([tube([[4.76, 22.85, F2 + 0.13], [4.84, 22.25, F2 + 0.4]], 0.028, { seg: 6 }), tube([[5.14, 22.85, F2 + 0.13], [5.14, 22.44, F2 + 0.1]], 0.028, { seg: 6 })]), '#DB5F45')); // the lodge's own steps up

  // =========================================================
  // THE SOUTH TOWER
  // =========================================================
  const plan = (h, o = 0) => rect(TX - h - o, TX + h + o, TZ - h - o, TZ + h + o);
  const face = (h, y1, y2, z, holes, d = 0.6, soot = 0) => put(wallGeo([[TX - h, y1], [TX + h, y1], [TX + h, y2], [TX - h, y2]], holes, z - d, z, 0.85), 0, 0, 0, undefined, soot);
  const core = (h, y1, y2, d = 0.6) => put(boxGeo(TX - h, TX + h, y1, y2, TZ - h, TZ + h - d, 1.1));
  const arcade = (x1, x2, y, h, z, n) => { const w = (x2 - x1) / n; for (let i = 0; i < n; i++) put(sweep(opening(x1 + (i + 0.5) * w, 0, w - 0.05, h - w * 0.87, 5), roll(0.035)), 0, y, z - 0.01); }; // blind arches in low relief
  // first storey: mostly passed by, but it carries the weight of the picture
  core(H1, 0, Y1); face(H1, 0, Y1, F1, [opening(TX, 4.9, 2.4, 3.6, 9)]); tracery(TX, 4.9, 8.5, 2.4, F1, 3, { soot: 0.1 }); put(belt(plan(H1), 0, PLINTH.map(([a, b]) => [a * 1.6, b * 1.8]))); put(belt(plan(H1), 4.2, COURSE)); put(belt(plan(H1), Y1 - 0.42, CORNICE));
  for (const s of [-1, 1]) {
    pier(TX + s * 2.35, 1.0, F1 - 0.1, [[0, 5.2, F1 + 0.75], [5.2, 9.6, F1 + 0.55], [9.6, Y1 - 0.4, F1 + 0.35]]); pin(TX + s * 2.35, Y1 - 0.4, F1 + 0.02, 4.2, 0.6);
    pier(TX + s * (H1 + 0.1), 0.9, F1 - 1.6, [[0, 5.2, F1 + 0.2], [5.2, 9.6, F1], [9.6, Y1, F1 - 0.2]]); pin(TX + s * (H1 + 0.05), Y1, F1 - 0.55, 4.2, 0.6); put(boxGeo(TX + s * (H1 + 0.45) - 0.45, TX + s * (H1 + 0.45) + 0.45, 0, 9, TZ - 1, TZ + 1.2)); pin(TX + s * (H1 + 0.4), 9, TZ + 0.2, 3.4, 0.6);
    niche(s > 0 ? 'wheel' : 'model', TX + s * 2.35, 6.0, F1 + 0.72, 0.95); put(gargoyle(1 + s), TX + s * 3.4, Y1 - 0.3, F1 + 0.1, { ry: s * 0.4 });
  }
  add(tint(join([place(new THREE.TorusGeometry(0.17, 0.045, 8, 18), 0, 0, 0.1), cut(0.2, 0.2, 0.08, { bevel: 0.03 }).translate(0, 0.2, 0)]), C.iron), TX - 3.6, 1.25, F1 + 0.04); // the iron ring at the foot, about which every coachman has a theory
  arcade(TX - 1.85, TX + 1.85, 11.5, 1.35, F1, 6); for (const s of [-1, 1]) { arcade(TX + s * 3.35 - 0.42, TX + s * 3.35 + 0.42, 5.6, 6.6, F1, 1); arcade(TX + s * 1.52 - 0.28, TX + s * 1.52 + 0.28, 0.9, 3.0, F1, 1); }
  // second storey: the great window behind its own crocketed gable
  const G2 = [opening(TX, 14.6, 2.3, 4.2, 9)];
  core(H2, Y1, Y2); face(H2, Y1, Y2, F2, G2); tracery(TX, 14.6, 18.8, 2.3, F2, 3, { bars: 6 }); put(belt(plan(H2), 17.0, COURSE)); put(belt(plan(H2), Y2 - 0.42, CORNICE));
  { const z = F2 + 0.3, ap = 18.0, y0 = 13.5, hw = y => 1.75 * (1 - (y - y0) / (ap - y0)) ** 1.35; const L = Array.from({ length: 9 }, (_, i) => { const y = lerp(y0, ap, i / 8); return [hw(y), y]; });
    put(sweep([...L.map(([x, y]) => [TX - x, y]), ...L.slice(0, -1).reverse().map(([x, y]) => [TX + x, y])], [[-0.12, -0.1], [-0.1, 0.05], [0, 0.12], [0.1, 0.05], [0.12, -0.1]]), 0, 0, z); put(sweep(foil(TX, 14.7, 0.7, 4, 0, 7), roll(0.06), { closed: true }), 0, 0, z - 0.03); put(sweep(foil(TX, 16.05, 0.36, 3, 0, 6), roll(0.045), { closed: true }), 0, 0, z - 0.03);
    for (const s of [-1, 1]) for (const y of [14.2, 14.9, 15.6, 16.3, 17.0]) bud(TX + s * (hw(y) + 0.1), y, z, 1.05, { ry: s > 0 ? 0 : PI, rz: 0.1 }); put(finial, TX, ap - 0.1, z, { s: 1.0 }); }
  for (const s of [-1, 1]) {
    pier(TX + s * 2.1, 0.95, F2 - 0.1, [[Y1, 17.4, F2 + 0.5], [17.4, Y2 - 0.4, F2 + 0.32]]); niche(s > 0 ? 'crozier' : 'sword', TX + s * 2.1, 18.1, F2 + 0.52, 0.95);
    pier(TX + s * (H2 - 0.2), 0.95, F2 - 1.4, [[Y1, 18.2, F2 + 0.18], [18.2, Y2 - 0.4, F2 + 0.02]]); pin(TX + s * (H2 + 0.12), Y2 - 0.35, F2 - 0.7, 2.1, 0.5); pin(TX + s * 2.95, Y2 - 0.1, F2 - 0.05, 1.7, 0.36);
    put(boxGeo(TX + s * (H2 + 0.3) - 0.35, TX + s * (H2 + 0.3) + 0.35, Y1, 19.5, TZ - 0.6, TZ + 1.0)); pin(TX + s * (H2 + 0.25), 19.5, TZ + 0.2, 3.4, 0.6);
  }
  arcade(TX - 1.6, TX + 1.6, 21.2, 0.86, F2, 6); for (const s of [-1, 1]) arcade(TX + s * 1.4 - 0.2, TX + s * 1.4 + 0.2, 17.5, 3.0, F2, 1);
  ledge(TX - H2 + 0.1, TX + H2 - 0.1, Y2 - 0.02, F2 + 0.28, 'stone', { cp: 2 });

  // third storey: the bell chamber stands open
  const BW = 2.0, BS = 24.0, BH = 27.2, louver = [];
  put(boxGeo(TX - H3, TX + H3, Y2, Y3, TZ - H3, TZ - 0.4, 1.1), 0, 0, 0, undefined, 0.3); for (const s of [-1, 1]) put(boxGeo(min(TX + s * H3, TX + s * 1.6), max(TX + s * H3, TX + s * 1.6), Y2, Y3, TZ - 0.6, F3 - 0.5, 1.1));
  face(H3, Y2, Y3, F3, [opening(TX, BS, BW, BH - BS, 9)], 0.55); put(belt(plan(H3), 23.5, COURSE)); put(belt(plan(H3), Y3 - 0.42, CORNICE)); add(tint(new THREE.PlaneGeometry(4, 7).translate(TX, 26.4, TZ - 0.38), '#3B3350'));
  put(sweep(opening(TX, BS, BW, BH - BS, 9), [[-0.03, -0.5], [-0.03, -0.2], [0.05, -0.08], [0.08, 0.05], [0.18, 0.12], [0.27, 0.03], [0.28, -0.02]]), 0, 0, F3);
  put(sweep(foil(TX, 28.15, 0.42, 4, PI / 4, 6), roll(0.055), { closed: true }), 0, 0, F3 - 0.25); for (const s of [-1, 1]) put(sweep(pointed(TX + s * BW / 4, BH - 0.1, BW / 2 - 0.04, 6), roll(0.055)), 0, 0, F3 - 0.25);
  ledge(TX - 3, TX + 3, 23.7, F3 + 0.17, 'stone', { cp: 2 });
  // oak bell frame, and the bells in it
  for (const [y, z] of [[25.4, F3 - 0.2], [27.12, F3 - 0.2]]) { add(tint(cut(BW + 0.3, 0.2, 0.24, { bevel: 0.03, wear: 0.01, cell: 0.25 }), y < 26 ? '#A9713F' : '#8A5732'), TX, y, z); ledge(TX - BW / 2 + 0.05, TX + BW / 2 - 0.05, y + 0.1, z + 0.12, 'wood'); }
  add(tint(cut(1.64, 0.2, 0.24, { bevel: 0.03, wear: 0.01, cell: 0.25 }), '#A9713F'), TX, 26.47, F3 - 0.38); ledge(TX - 0.76, TX + 0.76, 26.57, F3 - 0.26, 'wood');
  for (const s of [-1, 1]) add(tint(tube([[TX + s * 0.17, 25.5, F3 - 0.2], [TX + s * 0.17, 24.43, F3 - 0.2]], 0.022), C.iron)); // the ringer's stirrup
  add(tint(cut(0.42, 0.1, 0.2, { bevel: 0.02 }), C.red), TX, 24.43, F3 - 0.2); ledge(TX - 0.17, TX + 0.17, 24.48, F3 - 0.1, 'wood');
  add(tint(cut(BW + 0.1, 0.08, 0.16, { bevel: 0.02 }), C.iron), TX, 25.9, F3 - 0.3); ledge(TX - 0.85, TX + 0.85, 25.94, F3 - 0.22, 'metal'); // tie rod: a step to leave the yoke from
  for (const s of [-1, 1]) for (const [x, y] of [[0.64, 26.32], [0.75, 24.85]]) { add(tint(cut(0.5, 0.12, 0.42, { bevel: 0.03 }), '#C08A50'), TX + s * x, y - 0.06, F3 - 0.41); ledge(TX + s * x - 0.22, TX + s * x + 0.22, y, F3 - 0.22, 'wood'); }
  for (const s of [-1, 1]) add(tint(cut(0.16, 3.2, 0.16, { bevel: 0.02 }), '#7C4C2C'), TX + s * 0.78, 25.6, F3 - 0.62);
  const bellGeo = tint(turned([[0, 0.02], [0.4, 0], [0.44, 0.05], [0.36, 0.24], [0.3, 0.52], [0.27, 0.68], [0.2, 0.78], [0.08, 0.82], [0.07, 0.95], [0, 0.95]], 24), C.bronze), bellBand = tint(join([turned([[0.4, 0.09], [0.42, 0.11], [0.4, 0.13]], 24), turned([[0.28, 0.58], [0.305, 0.6], [0.28, 0.63]], 24)]), '#D7A552'), bells = [];
  for (const [x, y, s, note] of [[TX - 0.1, 25.64, 0.98, 45], [TX - 0.62, 23.95, 0.8, 57], [TX + 0.62, 27.0, 0.62, 64]]) { const g = prop(new THREE.Group()); g.position.set(x, y + 0.95 * s, F3 - 1.15); root.add(g); prop(mesh(join([bellGeo, bellBand, tint(ball(0, -0.02, 0, 0.09), '#6B4A2C'), tint(cut(1.0, 0.13, 0.13, { bevel: 0.02 }).translate(0, 0.98, 0), '#7C4C2C')]).translate(0, -0.95, 0), mat, 0, 0, 0, g)).scale.setScalar(s); bells.push({ g, note, v: 0, a: 0 }); }
  const bellBack = mesh(new THREE.PlaneGeometry(BW + 0.4, 3.3), mat, TX, 25.65, F3 - 0.7); bellBack.castShadow = false; // there for the surface scan only: the climber leans on the bell frame instead of falling in between the bells
  // the bell rope hangs out of the window
  const rope = k.mover(TX + 0.42, 28.2, t => 0.1 * sin(t * 1.15) + 0.09 * gustAt(t) * sin(t * 2.4)), ropeHolds = [];
  { const G = [tint(tube([[0, 0, 0], [0, -1.45, 0]], 0.03, { seg: 7 }), C.rope)]; for (let i = 0; i < 2; i++) { const y = -0.2 - i * 0.4; G.push(tint(turned([[0, -0.08], [0.07, -0.06], [0.1, 0], [0.07, 0.06], [0, 0.08]], 10).translate(0, y, 0), C.rope)); ropeHolds.push(k.hold(rope.px - 0.07, rope.py + y + 0.05, rope.px + 0.07, rope.py + y + 0.05, F3 + 0.22, 'wood', { mover: rope })); } G.push(tint(turned([[0, -0.35], [0.09, -0.3], [0.05, 0]], 10).translate(0, -1.45, 0), C.red)); mesh(join(G), mat, 0, 0, F3 + 0.17, rope.group); add(tint(tube([[TX + 0.42, 28.25, F3 - 0.4], [TX + 0.42, 28.27, F3 + 0.2]], 0.04, { seg: 6 }), C.iron)); }
  for (const s of [-1, 1]) for (const [t, i] of [[0.12, 0], [0.36, 1], [0.6, 2], [0.82, 3]]) { const a = PI - PI / 3 * t; bud(TX - s * (BW / 2 + (BW + 0.28) * cos(a)), BH + (BW + 0.28) * sin(a), F3 + 0.06, 1.0, { ry: s > 0 ? 0 : PI, rz: PI / 2 - PI / 3 * t }); }
  put(finial, TX, 28.95, F3 + 0.06, { s: 0.95 });
  for (const s of [-1, 1]) { const x = TX + s * 2.2; pier(x, 0.95, F3 - 0.1, [[Y2, 28.02, F3 + 0.4], [28.02, Y3 - 0.4, F3 + 0.26]]);
    put(console_, x, 28.02, F3 + 0.4, { s: 0.75 }); figure(s < 0 ? 'model' : 'mallet', x, 28.02, F3 + 0.4, 0.75);
    pin(TX + s * (H3 + 0.1), Y3 - 0.1, F3 - 0.4, 4.2, 0.6); put(boxGeo(TX + s * (H3 + 0.15) - 0.3, TX + s * (H3 + 0.15) + 0.3, Y2, 28.6, TZ - 0.5, TZ + 1.6)); pin(TX + s * (H3 + 0.2), 28.6, TZ + 1.1, 2.4, 0.6); }
  { const g = new THREE.PlaneGeometry(0.76, 1.0), m = prop(mesh(g, toon('#fff', { map: canvasTex(288, 384, (g, W, H) => { // a sundial, painted flat on the pier
    g.fillStyle = '#F3DFB4'; g.fillRect(0, 0, W, H); g.strokeStyle = '#9C5A3E'; g.lineWidth = 9; g.strokeRect(12, 12, W - 24, H - 24); const x = W / 2, y = 104; g.lineWidth = 4;
    g.fillStyle = '#7FAEB8'; g.beginPath(); g.moveTo(x, y); g.arc(x, y, 205, 0.32, PI - 0.32); g.fill(); g.fillStyle = '#F3DFB4'; g.beginPath(); g.arc(x, y, 150, 0, PI); g.fill();
    for (let i = 0; i < 9; i++) { const a = 0.32 + i * (PI - 0.64) / 8; g.beginPath(); g.moveTo(x + 40 * cos(a), y + 40 * sin(a)); g.lineTo(x + 200 * cos(a), y + 200 * sin(a)); g.stroke(); }
    g.fillStyle = '#F2B233'; g.beginPath(); g.arc(x, y - 14, 40, 0, 7); g.fill(); g.strokeStyle = '#4A3A4E'; g.lineWidth = 8; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 78, y + 150); g.stroke(); g.fillStyle = '#4A3A4E'; g.textAlign = 'center'; g.font = `30px ${FONT}`; g.fillText('CARPE DIEM', x, H - 34, W - 50); }) }), TX - 2.2, 25.3, F3 + 0.455)); m.castShadow = false; }
  arcade(TX - 1.7, TX + 1.7, Y2 + 0.08, 0.84, F3, 6); for (const s of [-1, 1]) arcade(TX + s * 1.45 - 0.23, TX + s * 1.45 + 0.23, 24.1, 4.6, F3, 1);
  put(bar(TX - 2.3, TX - 0.1, 23.18, 23.3, F3 - 0.05, F3 + 0.2, 0.03, 0.01)); ledge(TX - 2.2, TX - 0.2, 23.3, F3 + 0.2); // a string course under the sill
  // toothing left in the jamb for a repair that never came
  for (const [x, y, w = 0.54] of [[7.65, 23.97], [7.7, 24.25]]) { put(tess(cut(w, 0.2, 0.3, { bevel: 0.035 }), 0.4), x, y - 0.1, F3 - 0.02, undefined, -0.5); ledge(x - w / 2 + 0.03, x + w / 2 - 0.03, y, F3 + 0.13); }
  // a cannonball from the siege, walled in where it struck
  { const x = TX + 2.35, y = 24.38, z = F3 + 0.355; put(plate([[-0.4, -0.52], [0.4, -0.52], [0.4, 0.4], [-0.4, 0.4]], 0.14, { bevel: 0.03 }), x, y, z, undefined, -0.4); add(tint(ball(x, y + 0.08, z + 0.1, 0.19, 0.19, 0.19, 4), '#4A4F60')); const m = prop(mesh(new THREE.PlaneGeometry(0.6, 0.2), new THREE.MeshBasicMaterial({ map: canvasTex(192, 64, g => { g.fillStyle = '#E9CB90'; g.fillRect(0, 0, 192, 64); g.fillStyle = '#6A4A44'; g.font = `52px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('1683', 96, 35); }) }), x, y - 0.32, z + 0.082)); m.castShadow = false; }

  // the watchman's storey, an octagon behind a parapet
  const oct = (o = 0) => ring8(H4 + o, TX, TZ), OW = 1.05, OS = 31.2, OH = 32.0;
  put(tess(new THREE.ExtrudeGeometry(shapeOf(ring8(H4 - 0.02).map(([x, z]) => [x, -z])), { depth: Y4 - Y3, bevelEnabled: false }).rotateX(-PI / 2), 1).translate(TX, Y3, TZ)); put(belt(oct(), 33.55, COURSE)); put(belt(oct(), Y4 - 0.42, CORNICE));
  rail(TX - 2.7, TX + 2.7, Y3, F3 - 0.05); put(boxGeo(TX - H3, TX + H3, Y3 - 0.1, Y3 - 0.01, TZ - H3, F3 + 0.1, 2));
  ledge(TX - 2.7, TX + 2.7, Y3 + 0.885, F3 + 0.08, 'stone', { cp: 3 }); ledge(TX - 3, TX + 3, Y3 - 0.02, F3 + 0.28, 'stone', { cp: 3 });
  { add(tint(new THREE.PlaneGeometry(OW, 1.75), '#FFD98A'), TX, 32.05, F4 + 0.02); add(tint(new THREE.PlaneGeometry(OW, 0.5), '#E8A25A'), TX, 31.42, F4 + 0.03);
    put(sweep([[TX - OW / 2, OS], [TX - OW / 2, 32.9], [TX + OW / 2, 32.9], [TX + OW / 2, OS]], [[-0.02, 0], [0, 0.12], [0.1, 0.16], [0.18, 0.08], [0.2, 0]]), 0, 0, F4); put(bar(TX - 0.85, TX + 0.85, OS - 0.12, OS + 0.02, F4 - 0.05, F4 + 0.44, 0.03, 0.008)); put(moulding([[0, 0], [0.12, 0.04], [0.26, 0.14], [0.26, 0.2], [0, 0.34]], 1.7), TX, 33.02, F4);
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) add(tint(place(cut(0.44, 0.24, i % 2 ? 0.14 : 0.05, { bevel: 0.012 }), 0, 0, 0, { ry: s * 0.3 }), i % 2 ? C.red : C.white), TX + s * 0.9, OS + 0.16 + i * 0.27, F4 + 0.12); // red-white shutters, the red boards proud enough to stand on
    for (const s of [-1, 1]) for (const i of [1, 3, 5]) ledge(TX + s * 0.9 - 0.18, TX + s * 0.9 + 0.18, OS + 0.28 + i * 0.27, F4 + 0.18, 'wood');
    put(moulding([[0, 0], [0.08, 0.1], [0.12, 0.3], [0.34, 0.5], [0.36, 0.6], [0, 0.6]], 1.15), TX, OS - 0.72, F4);
    add(tint(bar(TX - 0.5, TX + 0.5, OS + 0.0, OS + 0.18, F4 + 0.3, F4 + 0.48, 0.02), '#B5694A')); const fl = [], r = rng(6); for (let i = 0; i < 16; i++) fl.push({ x: TX - 0.45 + i * 0.06, y: OS + 0.2, z: F4 + 0.39 + (r() - 0.5) * 0.08, s: 0.75 + r() * 0.5, ry: r() * 6 }); scatter(k, join([tuft(2, { blades: 8, height: 0.18, colors: ['#3F8C4A', '#6BB85A'] }), tint(ball(0.02, 0.18, 0, 0.045, 0.04, 0.045, 1), '#EE4B55'), tint(ball(-0.03, 0.13, 0.03, 0.04, 0.035, 0.04, 1), '#FF7D72')]), fl, { prop: true, shadow: false }); }
  // his rose trellis
  { const G = [], z = F3 + 0.18, lathW = 1.3; for (const s of [-1, 1]) G.push(cut(0.07, 3.5, 0.07, { bevel: 0.012 }).translate(TX + s * 0.58, 32.65, z - 0.07), tube([[TX + s * 0.58, 34.3, z - 0.07], [TX + s * 0.58, 34.05, F4 + 0.02]], 0.03, { seg: 6 }));
    for (const y of [31.38, 31.85, 32.35, 32.85, 33.35, 33.82, 34.27]) { G.push(cut(lathW, 0.07, 0.07, { bevel: 0.012 }).translate(TX, y - 0.035, z)); ledge(TX - lathW / 2 + 0.05, TX + lathW / 2 - 0.05, y, z + 0.04, 'wood'); }
    add(tint(join(G), C.white)); const q = rng(8), iv = [-1, 1].map(s => ivy([[TX + s * 0.6, 31.0, 0], [TX + s * 0.5, 32.2, 0], [TX + s * 0.66, 33.3, 0], [TX + s * 0.45, 34.35, 0]], { seed: 11 + s, per: 16, size: 0.12, spread: 0.13 })), buds = Array.from({ length: 16 }, (_, i) => { const s = i % 2 ? 1 : -1; return tint(ball(TX + s * (0.58 + (q() - 0.5) * 0.24), 31.3 + i * 0.19, 0.05, 0.055, 0.05, 0.045, 1), i % 3 ? '#EE4B55' : '#FF7D72'); });
    prop(mesh(join([...iv, ...buds]), mat, 0, 0, z - 0.02)).castShadow = false; }
  // the commander's bench of 1683
  put(cut(1.1, 0.12, 0.34, { bevel: 0.035 }), TX - 1.85, Y3 + 0.42, F3 - 0.55); 
  for (const s of [-1, 1]) {
    const px = TX + s * 1.08, pz = F4 - 0.02; pier(px, 0.4, pz - 0.35, [[33.6, 35.6, pz + 0.22], [35.6, Y4 - 0.35, pz + 0.14]]); pin(px, Y4 - 0.1, pz - 0.1, 2.1, 0.42);
    const qx = TX + s * 2.05, qz = F4 - 0.75; pier(qx, 0.66, qz - 0.6, [[Y3, 33.6, qz + 0.3]]); pin(qx, 33.55, qz - 0.05, 4.2, 0.6); pin(TX + s * 2.6, 33.4, TZ + 0.6, 4.2, 0.6); pin(TX + s * 2.15, Y4 - 0.2, TZ + 0.5, 2.2, 0.42); pin(TX + s * 1.75, Y4 - 0.2, TZ + 1.7, 2.2, 0.42);
  }
  // blind tracery between the shafts
  for (const s of [-1, 1]) { put(sweep(opening(TX + s * 0.42, 33.95, 0.72, 1.75, 6), roll(0.06)), 0, 0, F4 - 0.02); put(sweep(foil(TX + s * 0.42, 35.0, 0.27, 3, 0, 5), roll(0.045), { closed: true }), 0, 0, F4 - 0.02); put(bar(TX + s * 0.42 - 0.34, TX + s * 0.42 + 0.34, 34.48, 34.6, F4 - 0.05, F4 + 0.28, 0.025)); put(gablet(0.78), TX + s * 0.42, 35.95, F4 + 0.06, { s: 1 }); }
  put(bar(TX - 0.09, TX + 0.09, 33.9, 36.0, F4 - 0.05, F4 + 0.13, 0.03)); for (const [x, y, w, z] of [[TX, 34.98, 0.44, 0.13], [TX, 35.29, 0.52, 0.3], [TX, 35.8, 0.6, 0.28], [TX, 36.45, 0.7, 0.28], [TX - 0.6, 35, 0.34, 0.2], [TX + 0.6, 35, 0.34, 0.2]]) { put(tess(cut(w, 0.14, z + 0.12, { bevel: 0.03 }), 0.4), x, y - 0.07, F4 + (z - 0.12) / 2, undefined, -0.5); ledge(x - w / 2 + 0.03, x + w / 2 - 0.03, y, F4 + z); }
  ledge(TX - 0.72, TX + 0.72, 34.6, F4 + 0.28);
  ledge(TX - 1.2, TX + 1.2, Y4 - 0.02, F4 + 0.28, 'stone', { cp: 4 });
  { const y = Y4 + 0.78, z = F4 + 0.18; add(tint(join([tube([[TX - 1.08, y, z], [TX, y + 0.015, z + 0.02], [TX + 1.08, y, z]], 0.032, { seg: 7 }), ...[-1, 1].map(s => bar(TX + s * 1.08 - 0.25, TX + s * 1.08 + 0.25, y - 0.05, y + 0.05, F4 - 0.35, F4 + 0.15, 0.015))]), C.iron)); ledge(TX - 1.05, TX + 1.05, y + 0.035, z + 0.02, 'metal'); } put(tess(cut(1.6, 0.2, 0.5, { bevel: 0.04 }), 0.4), 9, 37.52, F4 + 0.03, undefined, -0.4); ledge(8.24, 9.76, 37.62, F4 + 0.28); // an iron tie between the two shafts

  // more ties above it, stepping back to the first ring
  { const G = []; for (const s of [-1, 1]) G.push(tube([[TX + s * 0.72, 38.0, F4 + 0.16], [TX + s * 0.72, 39.4, F4 + 0.16], [TX + s * 0.66, 40.0, F4 - 0.54], [TX + s * 0.6, 40.02, spireZ(40) + 0.05]], 0.026, { seg: 6 }));
    for (const [w, y, z, o = 0] of [[0.82, 38.46, 0.2], [0.82, 38.9, 0.2], [0.82, 39.35, 0.18], [0.72, 39.75, -0.08], [0.62, 40.02, -0.2], [0.17, 40.03, -0.95, -0.52]]) { G.push(tube([[TX + o - w, y - 0.03, F4 + z], [TX + o + w, y - 0.03, F4 + z]], 0.03, { seg: 7 })); ledge(TX + o - w + 0.02, TX + o + w - 0.02, y, F4 + z + 0.03, 'metal'); }
    prop(mesh(tint(join(G), C.iron), mat)); }

  // =========================================================
  // THE SPIRE
  // =========================================================
  { const pr = []; for (let i = 0; i <= 26; i++) { const y = lerp(Y4 - 0.1, SY1, i / 26); pr.push([(apo(y) - 0.05) / cos(PI / 8), y]); } pr.push([0, SY1 + 0.01]);
    put(turned(pr, 8, 0.5).rotateY(PI / 8), TX, 0, TZ, undefined, 0.16);
    for (let i = 0; i < 8; i++) { const a = PI / 8 + i * PI / 4; put(tube(Array.from({ length: 9 }, (_, j) => { const y = lerp(Y4, SY1, j / 8), q = apo(y) / cos(PI / 8) - 0.02; return [q * sin(a), y, q * cos(a)]; }), t => 0.1 - 0.035 * t, { seg: 7, rings: 24 }), TX, 0, TZ); } }
  RINGS.forEach((y, i) => { const a = apo(y), w = a * 0.828; put(belt(ring8(a, TX, TZ), y - 0.2, COURSE.map(([o, h]) => [o * 1.05, h * 0.9])));
    for (let j = -2; j <= 2; j++) { const b = j * PI / 4, q = apo(y + 0.2) + 0.03; if (w > 0.35 && !isFresh(y)) put(gablet(+w.toFixed(2), i > 0), TX + q * sin(b), y + 0.03, TZ + q * cos(b), { ry: b }); }
    const y2 = RINGS[i + 1] ?? SY1, h = y2 - y; if (isFresh(y)) for (let j = -1; j <= 1; j++) for (let q = 0; q < 2; q++) { const b = j * PI / 4, m = y + 0.3 + q * h * 0.47, g = sweep(opening(0, 0, w * 0.4, h * 0.36 - w * 0.4, 5), [[-0.03, -0.03], [-0.02, 0.012], [0.02, 0.012], [0.03, -0.03]]), lean = Math.atan((apo(m) - apo(m + 1))); const q2 = apo(m) - (j ? 0.075 : 0.045); put(g, TX + q2 * sin(b), m, TZ + q2 * cos(b), { ry: b, rx: -lean }); }
    else if (i < 6) for (let j = -1; j <= 1; j++) { const b = j * PI / 4, m = y + h * 0.44, q = apo(m) - 0.03; put(sweep(opening(0, 0, w * 0.42, h * 0.3, 4), roll(0.035)), TX + q * sin(b), m, TZ + q * cos(b), { ry: b }); } });
  // crockets climb every rib; authored holds on the four you can see
  const spireBuds = [];
  for (let i = 0; i < 8; i++) { const a = PI / 8 + i * PI / 4, front = cos(a) > 0; for (const y of RINGS.flatMap((q, j) => { if (isFresh(q)) return []; const h = (RINGS[j + 1] ?? SY1) - q; return h < 1.2 ? [q + h * 0.45] : [0.21, 0.52, 0.83].map(u => q + u * h); })) {
    const q = apo(y) / cos(PI / 8) + 0.02, x = TX + q * sin(a), z = TZ + q * cos(a), s = 1.1 - 0.35 * (y - 39) / 14; bud(x, y - 0.08, z, s, { ry: a - PI / 2 }); if (front) { spireBuds.push([x, y, z]); k.hold(x + 0.14 * s * sin(a) - 0.05, y + 0.12 * s, x + 0.14 * s * sin(a) + 0.05, y + 0.12 * s, z + 0.16 * s * cos(a), 'stone'); } } }
  const boss = (x, y, w = 0.36, mark) => { const z = spireZ(y) - 0.06 - 0.6 * max(0, abs(x - TX) - 0.414 * apo(y)); put(tess(cut(w, 0.2, 0.3, { bevel: 0.04 }), 0.4), x, y - 0.1, z, undefined, -0.6); if (mark) add(tint(cut(w - 0.12, 0.08, 0.05, { bevel: 0.01 }), C.red), x, y - 0.1, z + 0.16); ledge(x - w / 2 + 0.03, x + w / 2 - 0.03, y, z + 0.14); }; // a block left standing for a crocket still to be cut
  boss(TX, 41.18, 0.44); boss(TX, 48.15); boss(9.32, 40.88, 0.36, true); boss(8.65, 42.05); boss(8.63, 47.43, 0.36, true); boss(9.52, 48.66); boss(8.95, 49.12); boss(8.42, 48.6); for (const x of [8.6, 9.4]) boss(x, 49.7); ledge(TX - 0.9, TX + 0.9, RINGS[1] - 0.02, spireZ(RINGS[1]) + 0.17);
  ledge(TX - 0.45, TX + 0.45, RINGS[4] - 0.02, spireZ(RINGS[4]) + 0.17, 'stone', { cp: 5 });
  // gilded collar, the cross-flower, the ball, the double eagle and the cross
  add(tint(belt(ring8(0.34, TX, TZ), SY1 - 0.25, [[0, 0], [0.1, 0.03], [0.12, 0.12], [0.1, 0.2], [0, 0.24]]), C.gilt));
  put(turned([[0.3, SY1], [0.36, SY1 + 0.15], [0.55, CROWN - 0.2], [0.62, CROWN - 0.05], [0.62, CROWN + 0.05], [0.3, CROWN + 0.1], [0, CROWN + 0.1]], 8, 0.4).rotateY(PI / 8), TX, 0, TZ, undefined, 0.2); for (let i = 0; i < 8; i++) { const a = i * PI / 4; put(crocket, TX + 0.5 * sin(a), CROWN + 0.02, TZ + 0.5 * cos(a), { s: 1.35, ry: a - PI / 2 }, 0.2); }
  ledge(TX - 0.3, TX + 0.3, CROWN + 0.05, TZ + 0.62);
  add(tint(join([turned([[0.12, 0], [0.09, 0.3], [0.17, 0.4], [0.17, 0.46], [0.1, 0.5]], 14), ball(0, 0.74, 0, 0.29, 0.29, 0.29, 4), turned([[0.29, 0.7], [0.32, 0.74], [0.29, 0.78]], 22), turned([[0.1, 1.0], [0.06, 1.1], [0.06, 1.3]], 10)]), C.gilt), TX, CROWN + 0.05, TZ);
  add(tint(eagle(), '#F0B93A'), TX, 55.5, TZ, { s: 0.92 });
  add(tint(join([bar(-0.04, 0.04, 55.7, 56.7, -0.04, 0.04, 0.015), bar(-0.05, 0.05, 56.6, TOP + 0.05, -0.05, 0.05, 0.02), bar(-0.34, 0.34, 57.05, 57.16, -0.06, 0.06, 0.02), bar(-0.21, 0.21, 57.38, 57.48, -0.06, 0.06, 0.02), ...[[-0.36, 57.105], [0.36, 57.105], [-0.23, 57.43], [0.23, 57.43], [0, TOP + 0.08]].map(([x, y]) => ball(x, y, 0, 0.065, 0.065, 0.065, 2))]), C.gilt), TX, 0, TZ);
  const finish = ledge(TX - 0.32, TX + 0.32, 57.16, TZ + 0.06, 'metal', { kind: 'finish' });

  // =========================================================
  // THE WEST END: chapel, Heathen Towers, and the copper cap of the unfinished north tower behind the roof
  // =========================================================
  { put(boxGeo(-14.2, -9.6, 0, 10, -5, 0.8, 1)); for (const y of [0, 4.9, 9.62]) course(-14.3, -9.5, y, 0.8, y ? CORNICE : PLINTH); for (const x of [-13, -10.8]) { tracery(x, 1.4, 3.1, 1.2, 0.85, 2); for (const d of [-0.5, 0.5]) tracery(x + d, 6.1, 8.0, 0.75, 0.85, 1 + 1); } for (const x of [-14.2, -11.9, -9.6]) { pier(x, 0.6, 0.5, [[0, 5, 1.25], [5, 9.6, 1.05]]); pin(x, 9.9, 0.8, 2.7, 0.44); } rail(-14.2, -9.6, 10, 0.7);
    const g = new THREE.BufferGeometry(), a = [-14.1, 10.2, 0.4], b = [-9.7, 10.2, 0.4], c = [-11.9, 15.2, -2.2], d = [-9.7, 10.2, -4.8], e = [-14.1, 10.2, -4.8]; g.setAttribute('position', new THREE.Float32BufferAttribute([a, b, c, b, d, c, e, a, c].flat(), 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0.5, 1.2, 0, 0, 1, 0, 0.5, 1.2, 0, 0, 1, 0, 0.5, 1.2], 2)); g.computeVertexNormals(); mesh(g, toon('#fff', { map: hipTex() })); put(finial, -11.9, 15.1, -2.2, { s: 1 }); }
  const heathen = (x, z) => { // square below, eight-sided above the third floor, a stone helm with a crown on it
    put(boxGeo(x - 2.1, x + 2.1, 0, 11, z - 2.1, z + 2.1, 1.6), 0, 0, 0, undefined, -0.1); put(belt(rect(x - 2.1, x + 2.1, z - 2.1, z + 2.1), 10.7, CORNICE), 0, 0, 0, undefined, -0.1);
    put(turned([[2.05, 11], [2.0, 13.6], [2.0, 16.2], [2.0, 18.6]].map(([r, y]) => [r / cos(PI / 8), y]), 8, 0.4).rotateY(PI / 8), x, 0, z, undefined, -0.12); for (const y of [13.4, 15.9, 18.4]) put(belt(ring8(2.0, x, z), y, COURSE), 0, 0, 0, undefined, -0.1);
    for (let i = -2; i <= 2; i++) { const a = i * PI / 4, o = { ry: a }; for (const y of [11.6, 14.0, 16.5]) { const X = x + 2.02 * sin(a), Z = z + 2.02 * cos(a); add(tint(new THREE.ShapeGeometry(shapeOf(opening(0, 0, 0.62, 1.0, 5))), C.recess), X, y, Z, o); put(sweep(opening(0, 0, 0.7, 1.0, 5), roll(0.06)), X, y, Z, o, -0.1); put(bar(-0.04, 0.04, 0, 1.2, -0.02, 0.07, 0.02), X, y, Z, o, -0.1); } put(gablet(1.62, 1), x + 1.98 * sin(a), 18.65, z + 1.98 * cos(a), o, -0.1); }
    put(turned([[2.05, 18.6], [0.85, 23.2]], 8, 0.4).rotateY(PI / 8), x, 0, z, undefined, -0.15); for (let j = 0; j < 4; j++) for (let i = 0; i < 8; i++) { const a = PI / 8 + i * PI / 4, t = (j + 0.7) / 4.2, r = lerp(2.05, 0.85, t); if (cos(a) > -0.1) bud(x + r * sin(a), lerp(18.6, 23.2, t), z + r * cos(a), 1.7, { ry: a - PI / 2 }); }
    put(turned([[0.8, 23], [1.15, 23.5], [1.2, 23.7], [1.2, 23.85], [0.6, 23.9]], 8, 0.4).rotateY(PI / 8), x, 0, z, undefined, -0.1); for (let i = 0; i < 8; i++) { const a = i * PI / 4; put(plate([[-0.45, 0], [0.45, 0], [0.45, 0.5], [-0.45, 0.5]], 0.09, { holes: [foil(-0.2, 0.25, 0.16, 4, 0, 3), foil(0.2, 0.25, 0.16, 4, 0, 3)] }), x + 1.1 * sin(a), 23.85, z + 1.1 * cos(a), { ry: a }, -0.1); if (i % 2) pin(x + 1.15 * sin(a), 23.7, z + 1.15 * cos(a), 2.1, 0.3); }
    put(turned([[0.72, 23.9], [0.12, 27.2], [0, 27.2]], 8, 0.4).rotateY(PI / 8), x, 0, z, undefined, -0.1); for (let j = 0; j < 3; j++) for (let i = 0; i < 8; i++) { const a = PI / 8 + i * PI / 4, t = (j + 0.7) / 3.6; if (abs(cos(a)) < 0.5) bud(x + lerp(0.72, 0.12, t) * sin(a), lerp(23.9, 27.2, t), z + lerp(0.72, 0.12, t) * cos(a), 1.1, { ry: a - PI / 2 }); }
    put(finial, x, 27.0, z, { s: 1.3 }); };
  heathen(-16.2, -3.4); heathen(-16.4, -14);
  { const x = 1.5, z = -19; put(boxGeo(x - 3.4, x + 3.4, 14, 25.6, z - 3.4, z + 3.4, 2), 0, 0, 0, undefined, 0.2); put(belt(rect(x - 3.4, x + 3.4, z - 3.4, z + 3.4), 25.4, CORNICE)); put(boxGeo(x - 1.7, x + 1.7, 25.6, 28.4, z - 1.7, z + 1.7, 2)); add(tint(new THREE.ShapeGeometry(shapeOf(opening(0, 0, 1.3, 1.1, 6))), C.recess), x, 26, z + 1.72); for (const s of [-1, 1]) pin(x + s * 3, 25.7, z + 3, 3.4, 0.6);
    add(tint(turned([[2.1, 28.3], [2.15, 28.5], [1.95, 28.7], [1.95, 29.5], [1.6, 30.3], [0.8, 30.8], [0.5, 31], [0.5, 31.7], [0.62, 31.8], [0.2, 32.4], [0.05, 33.4], [0, 33.4]], 8, 0.4).rotateY(PI / 8), C.copper), x, 0, z); }
  // the choir, right of the tower, with its own lower roof
  put(boxGeo(13, 26, 0, EAVE, -5, -0.6, 1.8)); course(13, 26, EAVE - 0.42, -0.6, CORNICE); for (const x of [15.6, 19.4, 23.2]) { tracery(x, 3.6, 8.2, 2.1, -0.55, 3); pier(x + 1.9, 0.9, -0.7, [[0, 6, 0.3], [6, EAVE, 0.05]]); pin(x + 1.9, EAVE, -0.4, 4.2, 0.6); } rail(13.4, 26, EAVE, -0.7);

  // =========================================================
  // VIENNA: town houses round the square, roofs beyond roofs, the Karlskirche, the Votive Church, the wheel, the hills
  // =========================================================
  const r = rng(77), pick = a => a[floor(r() * a.length)], paintedFar = [];
  const house = (seed, w, h, d, rh, wall, roof) => { // rows of framed windows, a cornice, a hipped roof with dormers and chimneys
    const q = rng(seed), out = [tint(new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), wall), tint(new THREE.BoxGeometry(w + 0.5, 0.35, d + 0.5).translate(0, h, 0), '#FFF3D6'), tint(new THREE.BoxGeometry(w + 0.15, 0.18, d + 0.15).translate(0, h * 0.3, 0), '#FFF3D6')], n = round(w / 1.5), m = round(h / 2.1);
    for (const [len, depth, ry] of [[w, d, 0], [d, w, PI / 2], [d, w, -PI / 2]]) { const c = round(len / 1.5); for (let i = 0; i < c; i++) for (let j = 0; j < m; j++) { const x = (i + 0.5) / c * len - len / 2, y = (j + 0.55) * h / m; for (const [ww, hh, col, o] of [[0.86, 1.35, '#FFF3D6', 0.02], [0.56, 1.05, q() < 0.16 ? '#FFD98A' : '#5C7196', 0.045]]) out.push(tint(new THREE.PlaneGeometry(ww, hh), col).translate(x, y, depth / 2 + o).rotateY(ry)); } }
    const A = w / 2 + 0.2, B = d / 2 + 0.2, e = min(A, B) * 0.9, P = [[-A, h + 0.15, B], [A, h + 0.15, B], [A, h + 0.15, -B], [-A, h + 0.15, -B]], R = [[-A + e, h + rh, 0], [A - e, h + rh, 0]], pos = [P[0], P[1], R[1], P[0], R[1], R[0], P[2], P[3], R[0], P[2], R[0], R[1], P[1], P[2], R[1], P[3], P[0], R[0]].flat();
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); out.push(tint(g, roof));
    for (let i = 0; i < n - 2; i += 2) { const x = (i + 1.5) / n * w - w / 2; out.push(tint(new THREE.BoxGeometry(0.75, 0.8, 1.1).translate(x, h + rh * 0.32, B - rh * 0.32 * B / rh - 0.15), '#FFF3D6'), tint(new THREE.PlaneGeometry(0.42, 0.5).translate(x, h + rh * 0.32, B - 0.32 * B + 0.42), '#5C7196'), tint(place(plate([[-0.5, 0], [0.5, 0], [0, 0.35]], 1.2, { bevel: 0 }), x, h + rh * 0.32 + 0.4, B - 0.32 * B - 0.2), roof)); }
    for (let i = 0; i < 2; i++) { const x = (q() - 0.5) * w * 0.6; out.push(tint(new THREE.BoxGeometry(0.9, 1.5, 0.5).translate(x, h + rh + 0.1, -0.3), '#D9A184'), tint(new THREE.BoxGeometry(1.05, 0.16, 0.65).translate(x, h + rh + 0.9, -0.3), '#A8705F'), ...[-0.25, 0.25].map(o => tint(new THREE.CylinderGeometry(0.1, 0.12, 0.4, 7).translate(x + o, h + rh + 1.15, -0.3), '#C96A45'))); }
    return join(out);
  };
  const kinds = [house(1, 9, 9, 7, 3.4, '#FFE1A8', '#D9694A'), house(2, 7, 10.5, 7, 3.8, '#FBD3BE', '#C65B45'), house(3, 11, 8, 7, 3, '#E9E3CF', '#E07B52'), house(4, 7.5, 9.6, 7, 4.2, '#F6D9D2', '#B8584A'), house(5, 9, 11, 7, 2.6, '#DDE5D2', '#7E9C96')], lots = kinds.map(() => []);
  for (const [z, x0, step, gap, base] of [[-22, 30, 10, 27, 0], [-38, 60, 10, 0, 0], [-54, 80, 10.5, 0, 0.8], [-72, 100, 11, 0, 1.6], [-92, 124, 12, 0, 2.6], [-116, 150, 13, 0, 4]]) for (let x = -x0; x <= x0; x += step * (0.88 + r() * 0.2)) { if (abs(x - 3) < gap) continue; const far = clamp((-z - 30) / 110, 0, 1); lots[floor(r() * 5)].push({ x: x + r() * 2, y: base - 3 * far + r() * 0.8, z: z + (r() - 0.5) * 5, sx: 0.95 + r() * 0.2, sy: 0.85 + r() * 0.35, sz: 1, ry: (r() - 0.5) * 0.35, color: new THREE.Color('#fff').lerp(new THREE.Color(pick(['#FFE8D2', '#EFE6F6', '#FFF1D8'])), 0.5) }); }
  // the two near rows framing the square
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) lots[(i * 2 + (s > 0 ? 1 : 0)) % 5].push({ x: s > 0 ? 30.5 : -28.5, y: 0, z: 0.5 - i * 10.5, sx: 1.1, sy: 1.2, sz: 1, ry: -s * PI / 2, color: '#FFFFFF' });
  kinds.forEach((g, i) => { if (lots[i].length) { const m = scatter(k, g, lots[i], { prop: true, shadow: false }); m.receiveShadow = false; } });
  const dome = (x, z, s, body, cap) => paintedFar.push(...[tint(new THREE.CylinderGeometry(3.2, 3.2, 9, 16).translate(0, 4.5, 0), body), tint(turned([[3.6, 9], [3.6, 9.6], [2.9, 9.8], [2.9, 13], [3.4, 13.2], [3.4, 13.7], [3.1, 13.8], [3.0, 15.4], [2.4, 17.2], [1.2, 18.5], [0.6, 18.8], [0.6, 20.2], [0.8, 20.4], [0.1, 21.6], [0, 21.6]], 20), cap), tint(new THREE.CylinderGeometry(2.95, 2.95, 3.2, 20).translate(0, 11.4, 0), body), ...Array.from({ length: 7 }, (_, i) => { const a = (i - 3) * 0.45; return tint(new THREE.PlaneGeometry(0.7, 1.9), '#6E86A8').translate(0, 11.3, 2.98).rotateY(a); })].map(g => place(g, x, 0, z, { s })));
  dome(-34, -66, 1.0, '#FBE9CF', '#7CC2A8'); for (const s of [-1, 1]) paintedFar.push(tint(turned([[0.9, 0], [0.9, 15], [1.2, 15.2], [1.2, 15.8], [0.8, 16], [0.7, 17.4], [0, 18.4]], 12), '#FBE9CF').translate(-34 + s * 6, 0, -63)); dome(47, -84, 0.85, '#F6DFC8', '#86C4B4');
  for (const s of [-1, 1]) paintedFar.push(tint(new THREE.BoxGeometry(3, 17, 3).translate(26 + s * 3.4, 8.5, -92), '#E9DDD6'), tint(turned([[2.0, 17], [1.0, 23], [0, 32]], 8, 0.4).translate(26 + s * 3.4, 0, -92), '#D8CBD0')); paintedFar.push(tint(new THREE.BoxGeometry(6, 13, 9).translate(26, 6.5, -94), '#E9DDD6'));
  { const m = prop(mesh(join(paintedFar), mat)); m.castShadow = m.receiveShadow = false; }
  // hills with vineyards and a white chapel on top
  for (const [z, h, c, f] of [[-150, 13, '#86B7A2', 0.03], [-185, 21, C.hill, 0.02], [-230, 28, '#A9CADA', 0.014]]) { const pts = [[-700, -40]]; for (let x = -700; x <= 700; x += 7) pts.push([x, h + 6 * sin(x * f + z) + 3.4 * sin(x * f * 2.6 + 1) + 0.8 * noise(x * 0.2, z)]); pts.push([700, -40]); const m = prop(new THREE.Mesh(new THREE.ShapeGeometry(shapeOf(pts)), new THREE.MeshBasicMaterial({ color: c, fog: false }))); m.position.z = z; root.add(m); }
  // the Riesenrad, turning
  const wheel = prop(new THREE.Group()), cabins = []; wheel.position.set(-14, 15.5, -120); root.add(wheel);
  { const R = 13, G = []; for (const q of [R, R - 1.6]) G.push(new THREE.TorusGeometry(q, 0.16, 5, 48)); for (let i = 0; i < 15; i++) { const a = i / 15 * TAU; G.push(tube([[0, 0, 0], [R * sin(a), R * cos(a), 0]], 0.09, { seg: 4 })); } mesh(tint(join(G), '#8D7C92'), mat, 0, 0, 0, wheel).castShadow = false; const legs = prop(mesh(tint(join([tube([[-7, -18, 1], [0, 0, 1]], 0.45, { seg: 6 }), tube([[7, -18, 1], [0, 0, 1]], 0.45, { seg: 6 })]), '#8D7C92'), mat, -14, 15.5, -120)); legs.castShadow = false;
    const cg = tint(join([new THREE.BoxGeometry(2.3, 1.7, 1.5), place(plate([[-1.4, 0], [1.4, 0], [0, 0.7]], 1.6, { bevel: 0 }), 0, 0.85, 0)]), '#D8433C'); for (let i = 0; i < 15; i++) { const m = mesh(cg, mat, 0, 0, 0.6, wheel); m.castShadow = false; m.userData.prop = true; cabins.push(m); } }
  // sky: deep blue above, honey at the foot, a low sun out to the left
  { const m = prop(new THREE.Mesh(new THREE.PlaneGeometry(1800, 660), new THREE.MeshBasicMaterial({ fog: false, depthWrite: false, map: canvasTex(8, 512, g => { const q = g.createLinearGradient(0, 512, 0, 0); for (const [t, c] of [[0, '#FFE2B0'], [0.28, '#FFE3B4'], [0.36, '#E6E9DC'], [0.48, '#A9DAF2'], [0.68, '#6DB6F0'], [1, '#3F86D8']]) q.addColorStop(t / 2, c); g.fillStyle = q; g.fillRect(0, 0, 8, 512); }) }))); m.position.set(0, 225, -300); m.renderOrder = -1; m.layers.set(FX_LAYER); root.add(m); }
  const cloudGeo = seed => { const q = rng(seed * 91 + 7), g = new THREE.IcosahedronGeometry(1, 8), p = g.attributes.position, d = V(), L = Array.from({ length: 6 }, (_, i) => [V((i / 5 * 2 - 1) * 1.6, (1 - abs(i / 5 * 2 - 1)) * 0.5 * q() + 0.05, (q() - 0.5) * 0.5), 0.4 + 0.42 * (1 - abs(i / 5 * 2 - 1) ** 2) * (0.7 + 0.5 * q())]);
    for (let i = 0; i < p.count; i++) { d.fromBufferAttribute(p, i).normalize(); let far = 0.2; for (const [c, R] of L) { const b = c.dot(d), e = b * b - c.lengthSq() + R * R; if (e > 0) far = max(far, b + Math.sqrt(e)); } p.setXYZ(i, d.x * far, max(d.y * far, -0.25), d.z * far); }
    return paint(crease(g, 0.9), (x, y, z, nx, ny) => ny < -0.25 ? '#B9CDEB' : ny < 0.3 ? '#FFE9CC' : '#FFFFFF'); }, clouds = [];
  { const G = [1, 2, 3].map(cloudGeo), cm = toon('#fff', { vertexColors: true, fog: false }); for (let i = 0; i < 11; i++) { const m = prop(new THREE.Mesh(G[i % 3], cm)), s = 6 + r() * 6; m.scale.set(s * 1.5, s * 0.75, s); m.position.set(-150 + i * 30 + r() * 12, 34 + (i * 17) % 62, -170 - r() * 40); root.add(m); clouds.push(m); } }

  // =========================================================
  // LIFE
  // =========================================================
  const anim = [() => { bellBack.visible = false; }]; // fn(t, dt, rig, gust)
  const group = (x, y, z, ry = 0, s = 1, parent = root) => { const g = prop(new THREE.Group()); g.position.set(x, y, z); g.rotation.y = ry; g.scale.setScalar(s); parent.add(g); return g; };
  const near = (rig, x, y, d) => rig && hypot(rig.pos.x - x, rig.pos.y - y) < d;
  { // a fiaker waiting for a fare: two horses, a coachman in his bowler
    const g = group(-6.4, 0, 3.0, -0.12); prop(mesh(fiaker(), mat, 0, 0, 0, g)); const nags = [];
    [['#B9774E', '#4A2F2A', -0.42], ['#E9E1D6', '#B9A99F', 0.42]].forEach(([a, b, z], i) => { const h = horse(a, b), q = group(2.45, 0, z, 0, 0.95, g); prop(mesh(h.body, mat, 0, 0, 0, q)); const hd = group(1.02, 1.93, 0, 0, 1, q); prop(mesh(h.head, mat, 0, 0, 0, hd)); const ears = [-1, 1].map(s => { const e = prop(mesh(h.ear, mat, 0.02, 0.12, s * 0.075, hd)); return e; }), tail = prop(mesh(h.tail, mat, -0.9, 1.26, 0, q)); nags.push({ hd, ears, tail, i }); });
    const man = group(0.9, 0.62, 0, PI / 2, 1, g), body = person({ coat: '#3B3A55', legs: '#3B3F52', hat: 'bowler', scarf: C.red, sit: true, hair: '#8A6A4E', hands: [[-0.16, 0.98, 0.42], [0.2, 0.98, 0.42]] }); prop(mesh(body, mat, 0, 0, 0, man)); prop(mesh(tint(tube([[0.95, 1.55, 0.15], [2.2, 1.62, 0.35], [3.35, 1.72, 0.42]], 0.012, { seg: 4 }), '#3A2B33'), mat, 0.3, 0, 0, g));
    anim.push((t, dt, rig) => { const on = rig && rig.pos.y < 9; for (const n of nags) { const p = t * 0.7 + n.i * 2.3, nod = max(0, sin(p)) ** 6; n.hd.rotation.z = -0.12 * nod * sin(t * 6) - 0.1 * sin(t * 0.5 + n.i) + (on && n.i ? 0.1 : 0); n.hd.rotation.y = 0.15 * sin(t * 0.37 + n.i * 2); n.ears.forEach((e, j) => { e.rotation.z = -0.2 - 0.7 * max(0, sin(t * 1.3 + j * 1.9 + n.i)) ** 14; e.rotation.x = (j ? 1 : -1) * 0.2; }); n.tail.rotation.x = 0.35 * sin(t * 2.1 + n.i) * max(0, sin(t * 0.6 + n.i * 2)); } man.rotation.y += ((rig && rig.pos.y > 1.6 && rig.pos.y < 12 ? 0.55 : PI / 2) - man.rotation.y) * min(1, dt * 2); }); }
  { // people on the square: one points, one photographs, a child holds a balloon
    const crowd = [[5.1, 3.4, { coat: '#E8A33D', legs: '#4B5B8C', hat: 'straw', hands: [[-0.27, 0.8, 0.1], [0.42, 1.72, 0.18]] }], [6.0, 3.0, { coat: '#D9576B', legs: '#F2E6D2', long: true, hair: '#8A4B2A', hands: [[-0.08, 1.46, 0.3], [0.08, 1.46, 0.3]] }], [-9.9, 3.6, { coat: '#5E9E86', legs: '#5A4B5E', hat: 'cap', hatC: '#F1E3C8' }], [10.6, 3.1, { coat: '#6C7BC2', legs: '#3E3A4E' }], [12.0, 2.6, { coat: '#F1E3C8', legs: '#8A5B4A', hair: '#33262B' }]].map(([x, z, o]) => { const m = prop(mesh(person(o), mat, x, 0, z)); m.rotation.y = PI + (x > 0 ? 0.5 : -0.5); return { m, x, ry: m.rotation.y }; });
    const kid = group(7.0, 0, 3.2, PI + 0.4, 0.68); prop(mesh(person({ coat: '#7FC0A6', legs: '#D9576B', hair: '#E3B25C', hands: [[-0.25, 0.8, 0.1], [0.24, 1.7, 0.12]] }), mat, 0, 0, 0, kid)); const balloon = group(6.85, 2.1, 3.1); prop(mesh(join([tint(ball(0, 0, 0, 0.2, 0.25, 0.2, 4), '#F0474F'), tint(crease(new THREE.ConeGeometry(0.045, 0.07, 8), 1), '#F0474F').translate(0, -0.27, 0), tint(tube([[0, -0.28, 0], [0.04, -0.6, 0], [-0.02, -0.95, 0]], 0.008, { seg: 4 }), C.white)]), mat, 0, 0, 0, balloon));
    const flash = new THREE.Mesh(plate(Array.from({ length: 16 }, (_, i) => { const a = i * PI / 8, q = i % 2 ? 0.14 : i % 4 ? 0.28 : 0.56; return [sin(a) * q, cos(a) * q]; }), 0.02, { bevel: 0 }), new THREE.MeshBasicMaterial({ color: '#FFFFFF', fog: false })); flash.position.set(5.95, 1.6, 2.65); flash.visible = false; prop(flash); root.add(flash); let shot = 0, on = 0;
    anim.push((t, dt, rig) => { crowd.forEach((c, i) => { c.m.rotation.y = c.ry + 0.2 * sin(t * 0.4 + i * 2); c.m.rotation.x = rig ? -0.05 * smooth(rig.pos.y, 2, 9) : 0; }); balloon.rotation.z = 0.1 * sin(t * 1.3); balloon.position.y = 2.15 + 0.06 * sin(t * 1.7); if ((on -= dt) < 0) flash.visible = false; if (rig) { const q = floor(rig.pos.y / 3); if (q < 1) shot = 0; else if (q > shot && rig.pos.y < 13) { shot = q; on = 0.16; flash.visible = true; } } }); }
  { // a mason of the lodge at work on the third deck
    const x = 4.25, y = decks[2] + 0.03, g = group(x, y, 0.62, 2.7, 0.92); prop(mesh(person({ coat: '#5D86C9', legs: '#4B5B7A', hat: 'helmet', hatC: C.gilt, apron: '#C98C58', sit: true, hands: [[-0.12, 1.0, 0.42], [0.2, 0.95, 0.3]] }).translate(0, -0.35, 0), mat, 0, 0, 0, g)); const arm = group(x - 0.32, y + 0.62, 0.86); prop(mesh(tint(join([tube([[0, 0, 0], [0, 0.26, 0]], 0.02, { seg: 6 }), cut(0.18, 0.1, 0.1, { bevel: 0.02 }).translate(0, 0.28, 0)]), '#8A5732'), mat, 0, 0, 0, arm)); prop(mesh(patina(join([place(gargoyle(0), 0, 0, 0, { s: 0.55, ry: PI / 2 + 0.3 })]), -0.5), stoneMat, x - 0.95, y + 0.26, 0.72)); let tick = 0;
    anim.push((t, dt, rig) => { const c = near(rig, x, y, 2.4), q = (t * 1.6) % 1; arm.rotation.z = c ? 0.3 : 0.9 * (q < 0.75 ? smooth(q, 0, 0.75) : 1 - (q - 0.75) * 4) - 0.2; g.rotation.y += ((c ? 0.4 : 2.7) - g.rotation.y) * min(1, dt * 3); if (rig && !c && near(rig, x, y, 7) && floor(t * 1.6) !== tick && floor(t * 1.6) % 4) play('stone', { vol: 0.1, rate: 2.2 }); tick = floor(t * 1.6); }); }
  { // the watchman: lit window, long glass, red flag by day and lantern by night to point at a fire. No fire today, just you
    const x = TX, y = OS - 0.55, g = group(x + 0.05, y - 0.1, F4 + 0.13, 0, 0.92), above = q => { const p = q.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, max(0.68, p.getY(i))); return q; }; prop(mesh(above(person({ coat: '#3F6B5C', hair: '#E9E1D6', hat: 'cap', hatC: '#2F4F45', scarf: C.gilt, hands: [[-0.2, 1.02, 0.36], [0.12, 1.34, 0.36]] })), mat, 0, 0, 0, g)); const glass = group(0.1, 1.47, 0.18, 0, 1, g); prop(mesh(tint(join([turned([[0.03, 0], [0.035, 0.14], [0.045, 0.15], [0.045, 0.3], [0.058, 0.31], [0.058, 0.46], [0, 0.46]], 12).rotateX(PI / 2)]), '#C99440'), mat, 0, 0, 0, glass));
    add(tint(turned([[0, 0], [0.05, 0], [0.055, 0.1], [0.045, 0.1], [0, 0.02]], 12), C.white), TX - 0.42, OS + 0.02, F4 + 0.1);
    const lamp = group(TX + 1.52, 32.75, F4 + 0.3); prop(mesh(join([tint(tube([[-0.4, 0.42, -0.35], [-0.1, 0.5, -0.1], [0, 0.3, 0]], 0.022, { seg: 6 }), C.iron), tint(turned([[0.1, -0.2], [0.13, 0.12], [0.16, 0.13], [0.06, 0.26], [0, 0.28]], 6, 0.4), C.iron), tint(turned([[0.14, -0.14], [0.155, 0.08]], 6, 0.4), '#FFD98A')]), mat, 0, 0, 0, lamp));
    const px = TX - 1.55, py = 32.2, cloth = new THREE.PlaneGeometry(1.25, 0.8, 12, 5).translate(-0.625, 0, 0), flagM = prop(mesh(cloth, toon(C.red, { side: THREE.DoubleSide }), px, py + 1.25, F4 + 0.35)); flagM.castShadow = false; add(tint(tube([[px + 0.12, py - 0.8, F4 - 0.1], [px, py + 1.75, F4 + 0.35]], 0.03, { seg: 7 }), C.wood)); add(tint(ball(px, py + 1.8, F4 + 0.36, 0.06), C.gilt)); const fp = cloth.attributes.position, fx = fp.array.slice();
    anim.push((t, dt, rig, gust) => { if (rig && abs(rig.pos.y - py) > 16) return; for (let i = 0; i < fp.count; i++) { const u = -fx[i * 3], w = u / 1.25; fp.setXYZ(i, -u * (0.92 + 0.08 * gust), fx[i * 3 + 1] - 0.22 * w * w * (1 - gust), 0.13 * w * sin(u * 5.2 - t * (5 + 0.4 * w)) * (0.7 + 0.5 * gust)); } fp.needsUpdate = true; cloth.computeVertexNormals(); const c = rig && rig.pos.y > 25 && rig.pos.y < 37; g.rotation.y += ((c ? clamp((rig.pos.x - x) * 0.5, -0.7, 0.7) : 0.5 * sin(t * 0.25)) - g.rotation.y) * min(1, dt * 2); glass.rotation.x = c ? clamp((31.5 - rig.pos.y) * 0.18, -0.3, 0.7) : 0.05; lamp.rotation.z = 0.06 * sin(t * 1.6) + 0.2 * gust * sin(t * 3); }); }
  // kestrels: one hangs in the wind beside the spire, one sits on a pinnacle until you are close
  const falcons = [0, 1].map(i => { const g = group(0, 0, 0, 0, 1.25); g.rotation.order = 'YXZ'; prop(mesh(birdGeo('#C9764A'), mat, 0, 0, 0, g)); const w = [-1, 1].map(s => { const p = group(s * 0.04, 0.02, 0.04, s < 0 ? PI : 0, 1, g), wg = wingGeo('#A95B3A'); if (s < 0) wg.scale(1, 1, -1).index.array.reverse(); prop(mesh(wg, mat, 0, 0, 0, p)); return p; }); return { g, w, i, up: 0, a: 0 }; }), perch = [TX + 1.08, Y4 + 2.28, F4 - 0.12];
  anim.push((t, dt, rig, gust) => { const y = rig ? rig.pos.y : 30; for (const f of falcons) { let hover = 0;
    if (f.i === 0) { const c = t * 0.23, p = (t % 23) < 9; hover = p ? 1 : 0; f.a += dt * (p ? 0.02 : 0.42); const Y = max(20, min(y + 3.2, 50)); f.up += (Y - f.up) * min(1, dt * 0.6); f.g.position.set(TX + 6.2 * cos(f.a), f.up + 0.5 * sin(c * 5), TZ - 0.5 + 4.2 * sin(f.a)); f.g.rotation.set(p ? -0.35 : 0, -f.a + (p ? 0.4 : 0), p ? 0 : 0.45); }
    else { if (f.fly === undefined && near(rig, perch[0], perch[1], 2.3)) { f.fly = 0; tweet(0.05); } if (f.fly !== undefined && (f.fly += dt) > 14 && !near(rig, perch[0], perch[1], 5)) f.fly = undefined; const q = f.fly; if (q === undefined) { f.g.position.set(...perch); f.g.rotation.set(-1.05, 0.5 + 0.5 * sin(floor(t / 2.4) * 9.1), 0); } else { f.g.position.set(perch[0] + 1.6 * q, perch[1] + 1.2 * sin(min(q, 3)) + 0.4 * q, perch[2] - 0.7 * q); f.g.rotation.set(0, 1.9, -0.2); } }
    const flap = f.i && f.fly === undefined ? null : hover ? 0.5 * sin(t * 26) + 0.15 : 0.12 + 0.35 * max(0, sin(t * 0.8)) * sin(t * 15); f.w.forEach((w, j) => { w.scale.x = flap === null ? 0.22 : 1; w.rotation.z = flap === null ? 0 : (j ? 1 : 1) * flap; }); } });
  const doves = flock(k, [[-2.4, 4.46, 0.42], [2.75, 4.46, 0.42], [0.5, 2.85, 1.78], [-3.3, 12.9, 0], [2.3, 12.9, -0.05], [4.4, 12.9, -0.05], [3.95, 18.35, roofZ(17.35) + 0.4], [-1, 18.65, roofZ(17.65) + 0.4], [TX - 2.9, Y2 - 0.02, F2 + 0.12], [TX + 2.8, Y2 - 0.02, F2 + 0.12], [TX + 2.1, Y3 + 0.89, F3 - 0.02], [-3.9, 0, 2.7], [4.1, 0, 2.6], [3.6, 0, 3.0]]);
  // moss and a few plants where water sits
  { const T = [], q = rng(3); for (let i = 0; i < 46; i++) { const on = [[-9, 4.6, 0, 0.35], [-3.2, 3.2, 0, SZ + 0.3], [-9, 5, EAVE - 0.02, 0.2], [TX - 4, TX + 4, Y1, F1 + 0.1], [TX - 3.5, TX + 3.5, Y2, F2 + 0.1]][i % 5]; T.push({ x: lerp(on[0], on[1], q()), y: on[2], z: on[3], s: 0.5 + q() * 0.6, ry: q() * 6 }); } scatter(k, tuft(4, { blades: 9, height: 0.22, colors: ['#5C9A56', '#86BE62', '#B9D77E'] }), T, { prop: true, shadow: false });
    const iv = prop(mesh(join([ivy([[-3.0, 0.1, 0], [-3.12, 1.2, 0], [-2.95, 2.3, 0]], { seed: 3, per: 20, size: 0.14, spread: 0.18 }), ivy([[4.2, 0.05, -1.4], [4.35, 2, -1.4], [4.25, 4.2, -1.4]], { seed: 5, per: 18, size: 0.17, spread: 0.24 })]), mat, 0, 0, SZ + 0.02)); iv.castShadow = false; }

  // ---------- everything fixed becomes a handful of meshes ----------
  for (const g of Object.values(zones)) mesh(join(g), stoneMat);
  for (const g of Object.values(paints)) mesh(join(g), mat);
  { const m = mesh(join(windows), toon('#fff', { map: glassTex() })); m.castShadow = false; }
  scatter(k, tint(crocket, '#fff'), crockets); scatter(k, hookGeo, hooks);
  for (const { h, s, plain, at } of Object.values(pins)) scatter(k, K.pinnacle(h, s, plain), at);
  for (const m of k.movers) m.batch.build();

  // =========================================================
  // WIND, BELLS, FALLING TILES
  // =========================================================
  let lastGust = 0, rung = floor(k.time / PEAL_EVERY), pulled = -1;
  k.tickers.push((dt, host, rig) => {
    const g = gustAt(k.time), n = floor(k.time / PEAL_EVERY), y = rig ? rig.pos.y : 0;
    if (host && y > 38 && g > 0.05 && lastGust <= 0.05) k.emit({ type: 'gust', say: 'HUIII!' });
    if (host && n !== rung && k.time > 1) k.emit({ type: 'peal', say: y > 20 && y < 38 ? 'BIM BAM!' : undefined });
    rung = n; lastGust = g;
    if (host && rig) { const id = rig.limbs.find(l => l.arm && l.grip?.hold?.mover === rope)?.grip.hold.id ?? -1; if (id >= 0 && id !== pulled) k.emit({ type: 'tug' }); pulled = id; }
    for (const h of k.holds) h.strain = h.ay > Y4 ? 0.42 * g * smooth(h.ay, Y4, 54) : 0;
  });
  k.onEvent.gust = () => {};
  k.onEvent.tug = () => { bells[1].v += 2.4; bellTone(57, 0.16); };
  k.onEvent.peal = () => { bells.forEach((b, i) => { b.v += 3.2; for (let j = 0; j < 3; j++) setTimeout(() => bellTone(b.note, 0.1), 380 * i + 1200 * j); }); doves.scare(TX, 24, 9); };
  k.resetHooks = [() => { rung = floor(k.time / PEAL_EVERY); pulled = -1; }];
  const shard = [C.tile.teal, C.tile.ivory, C.tile.gold].map(c => tint(plate([[-0.11, 0.14], [0.11, 0.14], [0.11, -0.08], [0.05, -0.14], [-0.06, -0.13], [-0.11, -0.08]], 0.045, { bevel: 0.01 }), c)); let nShed = 0;
  dropper(k, { every: 14, spots: () => [[2.2, 18.4], [3.4, 19.6], [0.6, 19.2], [-0.8, 20.4], [1.6, 21.8], [3.0, 22.4], [4.2, 20.2], [1.0, 23.4]].map(([x, y]) => [x, y, roofZ(y) + 0.5]), make: () => { const g = new THREE.Group(), m = shard[nShed++ % 3]; k.mesh(m, mat, g); return g; }, sound: ['stone', 1.6] });

  let wind = null, tweetAt = 3;
  k.anim((dt, t, rig) => {
    const g = gustAt(t), a = audioOut(), y = rig ? rig.pos.y : 30;
    for (const f of anim) f(t, dt, rig, g);
    for (const c of clouds) { c.position.x += dt * 0.6; if (c.position.x > 190) c.position.x = -190; }
    wheel.rotation.z = -t * 0.03; cabins.forEach((c, i) => { const q = i / 15 * TAU; c.position.set(13.9 * sin(q), 13.9 * cos(q), 0.6); c.rotation.z = t * 0.03; });
    const d = min(dt, 0.03); for (const b of bells) { b.v += (-b.a * 8 - b.v * 0.35) * d; b.a = clamp(b.a + b.v * d, -0.7, 0.7); b.g.rotation.x = b.a; }
    if (!a) return;
    wind ??= makeWind(a.ctx, a.master, 0.28); wind.update(dt, g * smooth(y, 28, 42), clamp((y - 5) / 48, 0, 1), 0);
    if (rig && y < 14 && (tweetAt -= dt) < 0) { tweetAt = 4 + Math.random() * 7; tweet(0.035); }
  });
  const dispose = k.dispose; k.dispose = () => { wind?.stop(); dispose(); };

  return Object.assign(k, {
    name: 'STEPHANSDOM',
    depthRange: [-7, 5], camFar: 760,
    fog: new THREE.Fog(C.haze, 55, 330),
    lights: { ambient: ['#C3CDFA', 1.35], sun: ['#FFDDA0', 2.75] },
    sunOffset: [-11, 8, 12], ink: '#33253A',
    checkpoints: [
      { name: 'STEPHANSPLATZ', y: 0, grips: [null, null, [0.9, 0], [0.45, 0]] },
      { name: 'GUTTER WALK', y: EAVE, grips: [[2.75, EAVE + 0.885], [3.45, EAVE + 0.885], [3.35, EAVE], [2.85, EAVE]] },
      { name: 'SOUTH TOWER', y: Y2, grips: [[TX - 1.65, 23.7], [TX - 0.95, 23.7], [TX - 1.05, Y2], [TX - 1.55, Y2]] },
      { name: 'WATCHMAN', y: Y3, grips: [[TX - 0.35, Y3 + 0.885], [TX + 0.35, Y3 + 0.885], [TX + 0.25, Y3], [TX - 0.25, Y3]] },
      { name: 'PINNACLES', y: Y4, grips: [[TX - 0.35, RINGS[0]], [TX + 0.35, RINGS[0]], [TX + 0.25, Y4], [TX - 0.25, Y4]] },
      { name: 'HIGH SPIRE', y: RINGS[4], grips: [[TX - 0.1, RINGS[4] + 1.35], [TX + 0.1, RINGS[4] + 1.35], [TX + 0.2, RINGS[4]], [TX - 0.2, RINGS[4]]] },
    ],
    title: { grips: [[TX - 4, Y2 - 0.02], [TX - 3.5, Y2 - 0.02], [TX - 3.6, 20.98], null] },
    sections: [
      { name: 'STEPHANSPLATZ', y: 0 }, { name: 'NAVE', y: 4.7 }, { name: 'SCAFFOLD', y: 8.5 }, { name: 'GUTTER WALK', y: EAVE }, { name: 'ZIGZAG', y: 15 }, { name: 'CATWALK', y: 20 }, { name: 'STEFFL', y: Y2 + 0.5 },
      { name: 'BELL ROPE', y: 26 }, { name: 'WATCHMAN', y: Y3 }, { name: 'PINNACLES', y: 33.6 }, { name: 'SPIRE', y: Y4 }, { name: 'HIGH WIND', y: RINGS[4] }, { name: 'DOUBLE EAGLE', y: 53 },
    ],
    finish, top: TOP + 0.6, bounds: [-8, 13],
  });
}
