import * as THREE from 'three';
import { makeKit, toon, canvasTex, rng, FONT, flock, dropper, tubeGeo } from '../kit.js';
import { block, rough, crease, turned, moulding, plate, foliage, tuft, ivy, paint, weather, join, place, scatter, paintMat, fbm, noise } from '../shape.js';
import { FX_LAYER } from '../post.js';
import { play, bell } from '../audio.js';

const { lerp, clamp, smoothstep: smooth } = THREE.MathUtils, { sin, cos, PI, abs, hypot, max, min } = Math, TAU = PI * 2;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const C = {
  stone: '#E9D3B6', pale: '#F4E4CA', dark: '#CFB596', shade: '#A98C88', recess: '#8B748C', moss: '#93A95C', lichen: '#DDB463', lime: '#F6F2EA',
  slate: ['#6A6AA3', '#5D5C94', '#7876B0'], slateDark: '#4A4878', lead: '#8C99B8', wood: '#8F5A36', woodDark: '#5E3823', iron: '#33323F',
  gold: '#F2BE4B', bronze: '#B9803F', ink: '#241C33', glow: '#FFD27A',
  glass: ['#3D5AFE', '#FF4D6D', '#FFD83D', '#00C48C', '#9B5CFF', '#6FD0FF'],
  paint: { blue: '#8FA5DA', rose: '#DE9A96', green: '#9DBF98', ochre: '#E8BF75', plum: '#B391C4', white: '#F1E6D6' },
};

// ---------- outlines ----------
// pointed (equilateral) arch, springing at y0, span w
const pointed = (cx, y0, w, n = 8) => {
  const half = Array.from({ length: n + 1 }, (_, i) => { const a = PI - PI / 3 * i / n; return [w / 2 + w * cos(a), y0 + w * sin(a)]; });
  return [...half.map(([x, y]) => [cx + x, y]), ...half.slice(0, -1).reverse().map(([x, y]) => [cx - x, y])];
};
const opening = (cx, y0, w, h, n) => [[cx - w / 2, y0], ...pointed(cx, y0 + h, w, n), [cx + w / 2, y0]];
const circle = (cx, cy, r, n = 40, a0 = 0) => Array.from({ length: n }, (_, i) => [cx + r * sin(a0 + i / n * TAU), cy + r * cos(a0 + i / n * TAU)]);
// k round lobes about a centre: trefoil, quatrefoil, sexfoil
const foil = (cx, cy, r, k = 4, a0 = 0, n = 7) => {
  const d = r / (1 + sin(PI / k)), q = r - d, open = PI / 2 + PI / k, pts = [];
  for (let i = 0; i < k; i++) { const a = a0 + i / k * TAU; for (let j = 0; j <= n; j++) { const b = a - open + 2 * open * j / n; pts.push([cx + d * sin(a) + q * sin(b), cy + d * cos(a) + q * cos(b)]); } }
  return pts;
};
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
const roll = (r, z0 = 0, o = 0) => [[o - r, z0], ...Array.from({ length: 7 }, (_, i) => { const a = PI - PI * i / 6; return [o + r * cos(a), z0 + r * 0.6 + r * sin(a)]; }), [o + r, z0]];
const shapeOf = (pts, holes = []) => { const v = a => a.map(([x, y]) => new THREE.Vector2(x, y)), s = new THREE.Shape(v(pts)); s.holes = holes.map(h => new THREE.Path(v(h))); return s; };
const _b = new THREE.Color(), _g = new THREE.Color(), _c = new THREE.Color();
const stone = (g, c = C.stone, { blotch = 0.045, size = 0.45, growth, amount = 0.5, seed = 1 } = {}) => {
  _b.set(c); _g.set(growth ?? c);
  return paint(g, (x, y, z, nx, ny) => {
    const f = noise(x / size + seed * 3, y / size, z / size);
    _c.copy(_b).multiplyScalar((1 + (f > 0.25 ? 1 : f < -0.25 ? -1 : 0) * blotch) * (ny > 0.5 ? 1.06 : ny < -0.4 ? 0.82 : 1));
    return growth && ny > 0.35 && noise(x / size * 1.6 + 40, z / size * 2, y) > 0.7 - amount * 1.6 ? _c.lerp(_g, 0.85) : _c;
  });
};
const once = fn => { const m = new Map(); return (...a) => { const k = a.join(); if (!m.has(k)) m.set(k, fn(...a)); return m.get(k); }; };
const tint = (g, c) => { const q = new THREE.Color(c); return paint(g, () => q); };
const tube = (pts, r, o = {}) => tubeGeo(pts.map(p => V(...p)), Array.isArray(r) || typeof r === 'function' ? r : [r, r], { seg: 8, ...o });
const orb = once(d => new THREE.SphereGeometry(1, 6 + d * 4, 4 + d * 3));
const ball = (x, y, z, sx, sy = sx, sz = sx, d = 3) => place(orb(d), x, y, z, { sx, sy, sz });

// ---------- carving ----------
// a gothic leaf standing 1 tall that rolls outwards (+z) at the tip
function leaf({ curl = 1.9, width = 0.55, lobes = 2.5, nu = 8, nv = 4 } = {}) {
  const pos = [], spine = [[0, 0]];
  for (let i = 1; i <= nu * 4; i++) { const a = curl * (i / (nu * 4)) ** 2.2 * 1.6, [y, z] = spine.at(-1); spine.push([y + cos(a) / (nu * 4), z + sin(a) / (nu * 4)]); }
  const at = (i, j, back) => {
    const u = i / nu, v = j / nv * 2 - 1, [y, z] = spine[i * 4], a = curl * u ** 2.2 * 1.6;
    const w = width * 0.5 * sin(PI * min(1, 0.16 + u * 0.84)) ** 0.7 * (0.8 + 0.25 * abs(sin(lobes * PI * u))), d = (0.16 * v * v - (abs(v) < 0.01 ? 0.05 : 0)) * width - back * 0.05;
    return [v * w, y - sin(a) * d, z + cos(a) * d];
  };
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) for (const back of [0, 1]) {
    const A = at(i, j, back), B = at(i, j + 1, back), D = at(i + 1, j + 1, back), E = at(i + 1, j, back);
    pos.push(...(back ? [A, D, B, A, E, D] : [A, B, D, A, D, E]).flat());
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return crease(g, 1.0);
}
const leafy = (g, c = C.stone) => stone(g, c, { blotch: 0.03 });

const makeParts = () => {
  const L1 = leafy(leaf()), L2 = leafy(leaf({ curl: 1.5, width: 0.7, nu: 6 }), C.pale);
  const ringOf = (g, n, r, y, s, a0 = 0, lean = 0) => Array.from({ length: n }, (_, i) => { const a = a0 + i / n * TAU; return place(place(g, 0, 0, 0, { s, rx: lean }), r * sin(a), y, r * cos(a), { ry: a }); });
  // capital: bell of two rows of leaves under a moulded abacus; y = 0 is the necking, top at h
  const capital = once((r, h) => join([
    stone(turned([[r, -0.03], [r * 1.25, -0.02], [r * 1.25, 0.02], [r, 0.03], [r * 1.05, h * 0.5], [r * 1.5, h * 0.78], [r * 1.5, h * 0.8]], 16)),
    ...ringOf(L2, 6, r * 1.02, 0.02, h * 0.88, PI / 6),
    stone(turned([[r * 1.55, h * 0.8], [r * 1.95, h * 0.86], [r * 1.95, h * 0.97], [r * 1.85, h], [0, h]], 8, 0.4).rotateY(PI / 8), C.pale),
  ]));
  const crocket = stone(plate([[-0.07, -0.16], [-0.08, 0.0], [-0.16, 0.07], [-0.13, 0.13], [-0.16, 0.2], [-0.07, 0.23], [-0.03, 0.3], [0.05, 0.27], [0.14, 0.26], [0.2, 0.16], [0.17, 0.07], [0.09, 0.06], [0.07, 0.12], [0.11, 0.15], [0.06, 0.18], [0.01, 0.13], [0.03, 0.03], [0.07, -0.04], [0.07, -0.16]], 0.15, { bevel: 0.035, angle: 0.9 }), C.pale);
  // fleuron: a stalk, two whorls of leaves and a bud; 1 tall
  const finial = join([
    stone(turned([[0.09, 0], [0.06, 0.1], [0.05, 0.25], [0.11, 0.3], [0.11, 0.34], [0.05, 0.38], [0.05, 0.6], [0.09, 0.64], [0.05, 0.68], [0.05, 0.76], [0.1, 0.86], [0.07, 0.95], [0, 1.02]], 10)),
    ...[-1, 1].flatMap(q => [place(crocket, q * 0.08, 0.38, 0, { s: 0.9, ry: q > 0 ? 0 : PI }), place(crocket, q * 0.05, 0.64, 0, { s: 0.6, ry: q > 0 ? 0 : PI })]), place(L2, 0, 0.3, 0.06, { s: 0.3, rx: 0.3 }),
  ]);
  return { L1, L2, ringOf, capital, crocket, finial };
};

// ---------- faces ----------
// A carved head about 1 tall looking along +z. Everything grows out of one skin, so it reads as cut from one block.
function head(o = {}) {
  const { seed = 1, sx = 0.4, sy = 0.5, sz = 0.44, nose = 0.17, lid = 0.42, slant = 0, noseW = 0.1, hook = 0, brow = 0.05, frown = 0, cheek = 0.05, chin = 0.05, jaw = 0, mouth = 0.05, smile = 0, wide = 0.2, muzzle = 0, hair = 0, beard = 0, color = C.stone, hairColor, detail = 9, ears = 'human', tongue, horns, crown, eye = 0.07, look = [0, 0], cap, mane, pupil = C.ink, leaves } = o;
  const g = new THREE.SphereGeometry(1, 14 + detail * 3, 10 + detail * 2).rotateY(-PI / 2), p = g.attributes.position, d = V(), q = V();
  const G = (x, y, z, rx, ry = rx, rz = rx) => Math.exp(-(((d.x - x) / rx) ** 2 + ((d.y - y) / ry) ** 2 + ((d.z - z) / rz) ** 2));
  const mouthAt = () => { const y = d.y + 0.46 - smile * d.x * d.x * 2; return mouth && d.z > 0 ? Math.exp(-((d.x / wide) ** 4) - (y / (0.045 + mouth * 0.8)) ** 2) : 0; };
  const hairAt = () => hair * smooth(max(d.y - 0.5 + abs(d.x) * 0.15, -d.z + (d.y > -0.6 ? 0.02 : -1)) + 0.08, 0, 0.07);
  const beardAt = () => beard * smooth(-d.y - 0.4 + abs(d.x) * 0.5 + (abs(d.x) < 0.3 && d.y > -0.42 && d.y < -0.26 ? 0.2 : 0), 0, 0.07) * smooth(d.z, -0.1, 0.1) * (1 - mouthAt());
  const cb = new THREE.Color(color), ch = new THREE.Color(hairColor ?? color).lerp(new THREE.Color(C.shade), hairColor ? 0 : 0.6), cs = new THREE.Color(color).lerp(new THREE.Color(C.shade), 0.75), ci = new THREE.Color('#5A3A4A'), c = V(), col = [], K = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    d.fromBufferAttribute(p, i).normalize();
    const mo = mouthAt(), h = hairAt(), b = beardAt(), ax = abs(d.x);
    const eyeD = Math.exp(-(((ax - 0.36) / 0.17) ** 2) - ((d.y - 0.13) / 0.13) ** 2) * (d.z > 0 ? 1 : 0);
    let k = 1 + brow * 2 * Math.exp(-(((ax - 0.3) / 0.25) ** 2) - ((d.y - 0.34 - frown * (ax - 0.3)) / 0.1) ** 2) * (d.z > 0 ? 1 : 0) - 0.13 * eyeD
      + cheek * 1.6 * Math.exp(-(((ax - 0.52) / 0.24) ** 2) - ((d.y + 0.16) / 0.2) ** 2) * (d.z > 0 ? 1 : 0) + chin * 2 * G(0, -0.78, 0.6, 0.28) + jaw * smooth(-d.y, 0.2, 0.7) * ax - mo * (0.08 + mouth * 1.6);
    if (h) k += h * (0.15 + 0.05 * sin(d.x * 14 + d.y * 7 + seed)); 
    if (b) k += b * (0.13 + 0.34 * max(0, -d.y) + 0.05 * sin(d.x * 17 + sin(d.y * 9) * 1.4));
    q.set(d.x * sx * k, d.y * sy * k, d.z * sz * k);
    if (d.z > 0) {
      const n = Math.exp(-((d.x / noseW) ** 2) - ((d.y + 0.02) / 0.2) ** 2) * (d.y < -0.05 ? smooth(d.y, -0.3, -0.14) : 1), w = Math.exp(-(((ax - noseW * 0.8) / (noseW * 0.7)) ** 2) - ((d.y + 0.14) / 0.07) ** 2);
      q.z += nose * (n * (1.1 - d.y * 1.6) + w * 0.5) + muzzle * Math.exp(-((d.x / 0.4) ** 2) - ((d.y + 0.28) / 0.36) ** 2) * (1 - mo * 0.4); q.y -= hook * n * 0.6;
    }
    p.setXYZ(i, q.x, q.y, q.z);
    K.copy(cb).lerp(ch, max(h, b) > 0.3 ? 1 : 0).lerp(new THREE.Color(C.lime), muzzle && hypot(d.x / 0.4, (d.y + 0.3) / 0.3) < 1 && d.z > 0 ? 0.6 : 0).lerp(cs, eyeD > 0.62 ? 0.55 : 0).lerp(ci, mo > 0.55 && mouth > 0.06 ? 0.9 : mo > 0.5 ? 0.45 : 0); col.push(K.r, K.g, K.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  const parts = [g], ez = sz * 0.86, ex = sx * 0.4;
  for (const s of [-1, 1]) {
    parts.push(tint(ball(s * ex, sy * 0.13, ez - 0.03, eye, eye * 0.95, eye, 2), C.lime), tint(ball(s * ex + look[0] * eye * 0.5, sy * 0.13 + look[1] * eye * 0.5, ez + eye * 0.6 - 0.03, eye * 0.48, eye * 0.52, eye * 0.5, 1), pupil));
    parts.push(stone(place(crease(new THREE.SphereGeometry(eye * 1.22, 12, 6, 0, TAU, 0, PI * 0.5), 1.2), s * ex, sy * 0.13, ez - 0.03, { rx: lid * 1.7 - 1.15, rz: s * slant }), color));
    if (ears === 'human') parts.push(stone(ball(s * sx * 0.98, 0.02, -0.02, 0.05, 0.11, 0.07, 1), color));
    if (ears === 'point') parts.push(stone(place(tube([[0, 0, 0], [0.16, 0.08, -0.03], [0.34, 0.26, -0.1]], t => 0.1 * (1 - t) ** 0.8 + 0.008, { seg: 7 }), sx * 0.85 * s, 0.02, 0, { sx: s, sz: 0.55 }).scale(1, 1, 1), color));
    if (ears === 'up') parts.push(stone(place(crease(new THREE.ConeGeometry(0.12, 0.34, 9, 3), 1), s * sx * 0.62, sy * 1.02, -0.02, { rz: -s * 0.35, sz: 0.55 }), color));
    if (ears === 'flop') parts.push(stone(place(tube([[0, 0, 0], [0.13, 0.02, 0.02], [0.2, -0.16, 0.03], [0.19, -0.34, 0.05]], t => 0.05 + 0.07 * sin(PI * min(1, t * 0.95 + 0.05)), { seg: 7 }), 0, 0, 0, { sz: 0.6 }).applyMatrix4(new THREE.Matrix4().makeScale(s, 1, 1)).translate(s * sx * 0.75, sy * 0.45, 0), color));
    if (horns) parts.push(stone(tube(horns.map(([x, y, z]) => [s * x, y, z]), t => 0.075 * (1 - t) + 0.012, { seg: 7 }), C.shade));
  }
  if (muzzle) parts.push(tint(ball(0, -0.03 * sy, sz + muzzle * 0.95 + nose * 0.6, 0.085, 0.06, 0.06, 2), '#6E5266'));
  if (tongue) parts.push(tint(tube([[0, -sy * 0.48, sz * 0.55 + muzzle * 0.6], [0, -sy * 0.55, sz * 0.95 + muzzle], [0.03, -sy * 0.95, sz * 1.02 + muzzle]], t => 0.075 * (1 - t * 0.35), { seg: 8 }).scale(1.25, 1, 1), '#D9667A'));
  if (crown) { const n = 7; parts.push(stone(turned([[0.36, 0.3], [0.39, 0.32], [0.38, 0.4], [0.4, 0.44], [0.34, 0.45]], 18), crown)); for (let i = 0; i < n; i++) { const a = i / n * TAU; parts.push(stone(place(place(crease(new THREE.ConeGeometry(0.075, 0.2, 5), 0.8), 0, 0.53, 0), 0.38 * sin(a), 0, 0.38 * cos(a)), crown), tint(ball(0.38 * sin(a), 0.65, 0.38 * cos(a), 0.035, 0.035, 0.035, 1), C.pale)); } }
  if (cap === 'mitre') parts.push(stone(place(plate([[-0.32, 0], [0.32, 0], [0.36, 0.3], [0.2, 0.55], [0, 0.78], [-0.2, 0.55], [-0.36, 0.3]], 0.4, { bevel: 0.05 }), 0, 0.28, 0.02), C.pale), tint(place(block(0.09, 0.6, 0.44, { bevel: 0.02 }), 0, 0.62, 0.02), C.paint.ochre));
  if (cap === 'hood') parts.push(stone(place(crease(new THREE.SphereGeometry(0.58, 20, 14, 0, TAU, 0, 1.95).rotateX(-0.62), 1.2), 0, 0.04, -0.08, { sx: 0.95, sy: 1.08 }), hairColor ?? color));
  if (mane) for (let i = 0; i < 13; i++) { const a = (i / 13) * TAU; parts.push(leafy(place(place(leaf({ curl: 0.8, width: 0.62, nu: 5, nv: 2 }), 0, 0, 0, { s: 0.36 + 0.06 * (i % 2), rx: 0.35 }), sx * 0.75 * sin(a), sy * 0.8 * cos(a), -0.06, { rz: -a }), mane)); }
  if (leaves) for (const [x, y, a, s] of [[0, 0.42, 0, 0.42], [-0.26, 0.3, 0.8, 0.4], [0.26, 0.3, -0.8, 0.4], [-0.38, 0, 1.5, 0.4], [0.38, 0, -1.5, 0.4], [-0.3, -0.3, 2.2, 0.38], [0.3, -0.3, -2.2, 0.38], [0, -0.46, 3.14, 0.36], [-0.17, -0.42, 2.7, 0.32], [0.17, -0.42, -2.7, 0.32]]) parts.push(leafy(place(leaf({ curl: 1, width: 0.7, nu: 6 }), x, y, 0.14, { s, rz: a }), leaves));
  return join(parts);
}
const FACES = [
  { hair: 1, beard: 1, crown: C.paint.ochre, brow: 0.07, slant: 0.2 },                                                                        // a king
  { ears: 'point', mouth: 0.13, wide: 0.34, smile: 0.5, tongue: 1, brow: 0.09, frown: 0.6, slant: -0.5, nose: 0.22, noseW: 0.13, chin: 0.09, sy: 0.44, horns: [[0.14, 0.36, 0.05], [0.2, 0.52, 0.04], [0.16, 0.64, 0.1]] }, // imp, tongue out
  { ears: 0, cap: 'hood', smile: 0.6, wide: 0.3, cheek: 0.13, nose: 0.14, noseW: 0.14, sx: 0.44, sy: 0.45, lid: 0.62, hairColor: C.shade },    // a fat, content monk
  { ears: 0, muzzle: 0.17, mane: C.paint.ochre, brow: 0.09, frown: -0.4, slant: 0.3, nose: 0.05, noseW: 0.16, mouth: 0.06, wide: 0.28, smile: -0.5, sx: 0.42, sy: 0.44 },   // lion
  { ears: 0, leaves: C.paint.green, smile: 0.35, wide: 0.28, nose: 0.17, brow: 0.08 },                                                        // green man
  { ears: 'human', cap: 'mitre', nose: 0.24, hook: 0.2, cheek: 0.01, chin: 0.1, smile: -0.7, wide: 0.25, mouth: 0.03, sx: 0.35, lid: 0.6, slant: 0.25 },   // sour bishop
  { ears: 'flop', muzzle: 0.24, nose: 0.03, tongue: 1, mouth: 0.08, smile: 0.4, brow: 0.05, sx: 0.4, sy: 0.42, lid: 0.55, slant: 0.35 },       // hound
  { ears: 'human', hair: 1, mouth: 0.24, wide: 0.22, brow: 0.09, frown: -0.7, slant: 0.4, lid: 0.2, look: [0, 0.6] },                          // a mason who just dropped his hammer
];

// ---------- figures ----------
// A robed saint, feet at y = 0, chin at 1.16. The head comes apart so it can turn.
function saint({ seed = 1, robe = C.stone, cape = C.paint.blue, attr = 'book', nu = 22, seg = 40 } = {}) {
  const parts = [], T = [[0, 0.215, 0.18], [0.03, 0.225, 0.19], [0.4, 0.165, 0.145], [0.72, 0.145, 0.12], [0.92, 0.17, 0.13], [1.04, 0.185, 0.115], [1.11, 0.15, 0.095], [1.17, 0.062, 0.062], [1.26, 0.058, 0.058]];
  const at = y => { let i = 1; while (i < T.length - 1 && T[i][0] < y) i++; const [a, p, q] = T[i - 1], [b, r, s] = T[i], t = smooth(y, a, b); return [lerp(p, r, t), lerp(q, s, t)]; };
  const lean = y => 0.035 * sin(y * 2.6 + 0.4) * (seed % 2 ? 1 : -1);
  const loft = (y0, y1, grow, folds, deep, a0, a1, c, flare = 0) => {
    const g = new THREE.PlaneGeometry(1, 1, seg, nu), p = g.attributes.position;
    for (let i = 0, n = 0; i <= nu; i++) for (let j = 0; j <= seg; j++, n++) {
      const y = lerp(y1, y0, i / nu), a = lerp(a0, a1, j / seg), [rx, rz] = at(y), low = 1 - smooth(y, 0.1, 0.95), f = abs(sin(a * folds / 2 + seed + y * 1.1 * sin(a + seed)));
      const k = 1 + grow + flare * low + deep * (0.25 + low) * (f - 0.6);
      p.setXYZ(n, lean(y) + sin(a) * rx * k, y + (i < nu ? 0 : 0.02 * sin(a * 3 + seed)), cos(a) * rz * k);
    }
    g.computeVertexNormals();
    return stone(g, c, { size: 0.3 });
  };
  parts.push(loft(0.03, 1.26, 0, 9, 0.24, 0, TAU, robe));
  parts.push(loft(0.09, 1.14, 0.16, 8, 0.2, 0.62, TAU - 0.62, cape, 0.1));
  for (const s of [-1, 1]) {
    const x = lean(1), hand = attr === 'rope' && s > 0 ? [x + 0.2, 0.98, 0.17] : [x + s * 0.055, 0.86 + s * 0.05, 0.215];
    parts.push(stone(tube([[x + s * 0.15, 1.06, 0.01], [x + s * 0.23, 0.86, 0.06], [x + s * 0.16, 0.82 + s * 0.04, 0.14], hand], t => 0.052 + 0.026 * t, { seg: 10 }), cape), stone(ball(hand[0] - s * 0.012, hand[1] + 0.005, hand[2] + 0.012, 0.042, 0.036, 0.036, 2), C.pale), stone(ball(hand[0], hand[1] + 0.038, hand[2] + 0.01, 0.013, 0.026, 0.014, 1), C.pale));
    parts.push(stone(ball(lean(0) + s * 0.08, 0.035, 0.19, 0.055, 0.038, 0.085, 2), C.dark));
  }
  for (let i = 0; i < 2; i++) parts.push(stone(tube([[lean(0.6) - 0.14, 0.74 - i * 0.05, 0.09], [lean(0.6) - 0.02, 0.6 - i * 0.13, 0.15], [lean(0.6) + 0.15, 0.72 - i * 0.12, 0.09]], t => 0.006 + 0.03 * sin(PI * t), { seg: 7 }), robe));
  const x = lean(1), hold = (g, dx, y, z = 0.25, o) => parts.push(place(g, x + dx, y, z, o));
  if (attr === 'book') { hold(tint(block(0.19, 0.25, 0.05, { bevel: 0.012 }), C.paint.rose), 0, 0.93, 0.25, { rz: 0.12, rx: -0.15 }); hold(tint(block(0.05, 0.05, 0.02), C.gold), 0, 0.93, 0.285, { rz: 0.9 }); }
  if (attr === 'key') for (const s of [-1, 1]) { const m = join([sweep(circle(0, 0.17, 0.045, 14), [[0, 0], [0, 0.03], [0.022, 0.03], [0.022, 0]], { closed: true }), tube([[0, 0.13, 0.015], [0, 0, 0.015], [0, -0.13, 0.015]], 0.014, { seg: 6 }), place(block(0.07, 0.03, 0.022, { bevel: 0.005 }), 0.035, -0.11, 0.015), place(block(0.05, 0.03, 0.022, { bevel: 0.005 }), 0.028, -0.06, 0.015)]); hold(tint(m, C.gold), s * 0.03, 0.84, 0.25 + s * 0.012, { rz: s * 0.45, s: 1.05 }); }
  if (attr === 'model') hold(join([tint(block(0.17, 0.12, 0.12, { bevel: 0.008 }), C.pale), tint(place(plate([[-0.1, 0], [0.1, 0], [0, 0.09]], 0.14, { bevel: 0.004 }), 0, 0.06, 0), C.paint.rose), tint(place(block(0.06, 0.2, 0.07, { bevel: 0.006 }), -0.055, 0.1, 0.03), C.pale), tint(place(crease(new THREE.ConeGeometry(0.052, 0.13, 6), 0.5), -0.055, 0.26, 0.03), C.paint.blue), tint(place(block(0.035, 0.06, 0.02, { bevel: 0.004 }), 0.03, -0.02, 0.058), C.shade)]), 0.01, 0.96, 0.27);
  // the patron saint of climbers: a coil of rope, a chalk bag, and a hand feeling for the next hold
  if (attr === 'rope') { for (let i = 0; i < 3; i++) parts.push(tint(tube(Array.from({ length: 13 }, (_, j) => { const t = lerp(0.07, 0.93, j / 12) * TAU, k = 1 + i * 0.09; return [x - 0.16 * sin(t) * k, 0.82 + 0.32 * cos(t) * k, 0.03 + 0.17 * sin(t / 2) + 0.012 * i]; }), 0.017, { seg: 6 }), i % 2 ? '#E88C7D' : '#C9574F')); hold(tint(turned([[0.045, 0], [0.06, 0.02], [0.055, 0.11], [0.065, 0.12], [0.05, 0.125], [0, 0.1]], 12), C.paint.ochre), 0.19, 0.58, 0.1); }
  parts.push(stone(turned([[0.24, -0.1], [0.27, -0.07], [0.25, -0.02], [0.24, 0.03], [0, 0.03]], 8, 0.4).rotateY(PI / 8).scale(1, 1, 0.85), C.dark));
  return { geo: join(parts), neck: [lean(1.22), 1.36, 0.02] };
}
const halo = () => join([tint(sweep(circle(0, 0, 0.2, 28), [[-0.012, -0.02], [-0.012, 0.012], [0.02, 0.02], [0.05, 0.012], [0.05, -0.02]], { closed: true }), C.gold), ...circle(0, 0, 0.17, 10).map(([x, y], i) => tint(place(plate([[-0.012, 0], [0.012, 0], [0, -0.06]], 0.02, { bevel: 0.003 }), x, y, -0.01, { rz: -i / 10 * TAU }), C.gold))]);

// A water-spout beast leaning out of the wall at the origin, about 1 m long. head: options for head()
function gargoyle({ skin = C.shade, wing = 1, belly = C.dark, face }) {
  const parts = [], neckEnd = [0, 0.16, 0.86], body = [[0, -0.06, -0.12], [0, -0.03, 0.15], [0, 0.0, 0.42], [0, 0.06, 0.66], neckEnd];
  parts.push(stone(tube(body, t => 0.15 + 0.045 * sin(t * PI * 1.3) - 0.06 * smooth(t, 0.55, 1), { seg: 14, rings: 20 }), skin));
  for (let i = 0; i < 6; i++) { const t = i / 5; parts.push(stone(place(plate([[-0.055, 0], [0.055, 0], [-0.02, 0.1]], 0.03, { bevel: 0.006 }), 0, lerp(0.09, 0.2, t) + 0.03 * sin(t * PI), lerp(0.05, 0.78, t), { ry: PI / 2, s: 0.8 + 0.4 * sin(t * PI) }), C.paint.plum)); }
  for (const s of [-1, 1]) {
    parts.push(stone(ball(s * 0.13, -0.06, 0.02, 0.1, 0.14, 0.15, 3), skin));
    parts.push(stone(tube([[s * 0.13, 0.0, 0.48], [s * 0.21, -0.1, 0.5], [s * 0.17, -0.24, 0.4], [s * 0.16, -0.27, 0.5]], t => 0.066 - 0.022 * t, { seg: 9 }), skin));
    for (const q of [-1, 0, 1]) parts.push(stone(tube([[s * 0.16 + q * 0.03, -0.25, 0.48], [s * 0.16 + q * 0.042, -0.25, 0.54], [s * 0.16 + q * 0.045, -0.31, 0.56]], t => 0.022 * (1.1 - t), { seg: 5 }), C.pale));
    if (wing) parts.push(stone(place(plate([[0, 0], [0.12, 0.2], [0.3, 0.33], [0.62, 0.3], [0.5, 0.2], [0.46, 0.06], [0.34, 0.1], [0.26, -0.03], [0.16, 0.03]], 0.035, { bevel: 0.01 }), s * 0.17, 0.0, 0.42, { ry: PI / 2, rz: 0, rx: 0, s: 0.95 }).applyMatrix4(new THREE.Matrix4().makeShear(0, 0, s * 0.45, 0, 0, 0)).translate(0, 0, 0), C.paint.plum));
  }
  return { geo: join(parts), neck: [0, 0.27, 0.98], head: place(head({ color: skin, detail: 6, ...face }), 0, 0, 0, { s: 0.44, rx: 0.12 }) };
}
const BEASTS = [
  { skin: '#B7A0A6', face: { ears: 'point', muzzle: 0.32, mouth: 0.14, wide: 0.42, smile: 0.4, tongue: 1, brow: 0.1, frown: 0.7, slant: -0.5, nose: 0.03, horns: [[0.16, 0.34, -0.02], [0.24, 0.52, -0.12], [0.2, 0.62, -0.28]], sy: 0.42 } },
  { skin: '#C6AE98', wing: 0, face: { ears: 'flop', muzzle: 0.36, mouth: 0.13, wide: 0.36, brow: 0.07, slant: 0.4, lid: 0.5, nose: 0.03, tongue: 1, sy: 0.4 } },
  { skin: '#A9A3B0', wing: 0, face: { ears: 0, mouth: 0.2, wide: 0.75, smile: 0.3, nose: 0.0, cheek: 0.02, eye: 0.13, brow: 0.12, frown: 0.2, lid: 0.45, sx: 0.5, sy: 0.36, sz: 0.46 } },
  { skin: '#BFA79C', face: { ears: 'up', beard: 0, muzzle: 0.22, mouth: 0.1, wide: 0.3, smile: 0.8, nose: 0.04, brow: 0.09, frown: 0.4, slant: -0.3, lid: 0.35, sx: 0.42, sy: 0.4 } },
];

const W = 7.5;            // half width of the west front
const EAVE = 13, APEX = 20, TOWER = 2.6, TBASE = 17, TTOP = 31, SPIRE = 41;
const BELL_EVERY = 22;
export const bellAt = t => ((t % BELL_EVERY) + BELL_EVERY) % BELL_EVERY;

// ---------- painted masonry: every stone of the front is drawn once, so stains and moss sit where the ledges are ----------
const TONES = ['#EBD6B9', '#E6CEB0', '#F0DDC2', '#E4C8B0', '#E8D0BC', '#EDD9B4'];
const COURSES = (() => { const r = rng(9), out = []; for (let y = 0; y < 32;) { const h = 0.34 + r() * 0.2; out.push([y, h, Math.floor(r() * 1e6)]); y += h; } return out; })();
function drawStones(g, ppm, x0, x1, y0, y1, rows = COURSES, wrap = 0) {
  g.fillStyle = '#C6A994'; g.fillRect(0, 0, (x1 - x0) * ppm, (y1 - y0) * ppm);
  for (const [y, h, seed] of rows) {
    if (y > y1 || y + h < y0) continue;
    const r = rng(seed);
    for (let x = -9 + r() * 0.6; x < 9;) {
      const w = 0.5 + r() * 0.75, t = TONES[Math.floor(r() * TONES.length)], q = [r(), r(), r(), r()];
      for (const o of wrap ? [-wrap, 0, wrap] : [0]) {
        const X = (x + o - x0 + 0.012) * ppm, Y = (y1 - y - h + 0.012) * ppm, bw = (w - 0.024) * ppm, bh = (h - 0.024) * ppm;
        if (X > (x1 - x0) * ppm || X + bw < 0) continue;
        g.fillStyle = t; g.beginPath(); g.roundRect(X, Y, bw, bh, [q[0] * 9, q[1] * 9, q[2] * 9, q[3] * 9]); g.fill();
        g.fillStyle = 'rgba(150,110,120,.1)'; g.fillRect(X + 2, Y + bh * 0.86, bw - 4, bh * 0.14);
        g.fillStyle = 'rgba(255,250,235,.3)'; g.fillRect(X + 4, Y + 2, bw - 8, 3);
        if (q[0] < 0.3) { g.fillStyle = 'rgba(150,110,120,.16)'; for (let k = 0; k < 4; k++) { g.beginPath(); g.ellipse(X + bw * (0.2 + 0.6 * ((q[1] * 7 + k * 0.37) % 1)), Y + bh * (0.25 + 0.5 * ((q[2] * 5 + k * 0.61) % 1)), 3 + k, 2 + k * 0.6, 0, 0, 7); g.fill(); } }
        if (q[3] < 0.07) { g.strokeStyle = 'rgba(110,75,90,.55)'; g.lineWidth = 2; g.beginPath(); g.moveTo(X + bw * 0.4, Y); g.lineTo(X + bw * 0.46, Y + bh * 0.4); g.lineTo(X + bw * 0.4, Y + bh * 0.65); g.lineTo(X + bw * 0.48, Y + bh); g.stroke(); }
      }
      x += w;
    }
  }
}
const facade = (x0, x1, y0, y1, ledges, ppm = 96) => canvasTex(Math.round((x1 - x0) * ppm), Math.round((y1 - y0) * ppm), g => {
  drawStones(g, ppm, x0, x1, y0, y1);
  const r = rng(31), at = (x, y) => [(x - x0) * ppm, (y1 - y) * ppm];
  for (const [a, b, y, len = 1] of ledges) {
    g.fillStyle = 'rgba(105,70,115,.17)'; g.fillRect(...at(a, y), (b - a) * ppm, 0.13 * ppm);
    for (let x = a; x < b; x += 0.13) if (r() < 0.6) { g.fillStyle = `rgba(115,80,115,${0.07 + r() * 0.07})`; g.beginPath(); g.roundRect(...at(x, y), (0.05 + r() * 0.14) * ppm, len * (0.25 + r() * 0.75) * ppm, 5); g.fill(); }
  }
  for (let x = x0; x < x1; x += 0.09) if (y0 < 1) { const h = 0.1 + 0.55 * abs(noise(x * 1.7, 3)) + r() * 0.12; g.fillStyle = 'rgba(147,169,92,.55)'; g.beginPath(); g.ellipse(...at(x, 0.7), 0.09 * ppm, h * 0.5 * ppm, 0, 0, 7); g.fill(); }
});
const worldUV = (geo, x0, x1, y0, y1) => { const p = geo.attributes.position, u = geo.attributes.uv; for (let i = 0; i < p.count; i++) u.setXY(i, (p.getX(i) - x0) / (x1 - x0), (p.getY(i) - y0) / (y1 - y0)); return geo; };

// ---------- stained glass, painted to fit the tracery in front of it ----------
const G6 = C.glass, LEAD = '#231B33';
function lancetGlass(seed, small) {
  return canvasTex(256, small ? 384 : 1024, (g, w, h) => {
    const r = rng(seed * 7 + 1), pick = () => G6[Math.floor(r() * 6)], [bg, bg2, robe, trim] = [[0, 4, 1, 2], [1, 4, 0, 2], [3, 0, 2, 1], [4, 0, 3, 2]][seed % 4].map(i => G6[i]);
    const cell = (path, c, lw = 5) => { g.beginPath(); path(); g.closePath(); g.fillStyle = c; g.fill(); g.strokeStyle = LEAD; g.lineWidth = lw; g.stroke(); };
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    for (let y = -32; y < h; y += 64) for (let x = 0; x <= w; x += 64) for (const o of [0, 1]) cell(() => { const X = x + o * 32, Y = y + o * 32; g.moveTo(X, Y - 32); g.lineTo(X + 32, Y); g.lineTo(X, Y + 32); g.lineTo(X - 32, Y); }, r() < 0.5 ? bg : r() < 0.6 ? bg2 : '#7FA8FF', 4);
    const fig = cx => {
      const y0 = h - 40, s = h / 1024 * 1.25, P = (x, y) => [cx + x * s, y0 - y * s];
      const hair = ['#8A4B2A', '#F2A03D', '#5B3A6B', '#D9D4E8'][Math.floor(r() * 4)], up = cx < w / 2 ? 1 : -1;
      cell(() => { g.moveTo(...P(-50, 0)); g.lineTo(...P(-44, 330)); g.quadraticCurveTo(...P(-44, 418), ...P(0, 424)); g.quadraticCurveTo(...P(44, 418), ...P(44, 330)); g.lineTo(...P(50, 0)); }, robe, 6);
      cell(() => { g.moveTo(...P(-24, 0)); g.quadraticCurveTo(...P(-6, 200), ...P(-22, 300)); g.lineTo(...P(0, 416)); g.lineTo(...P(22, 300)); g.quadraticCurveTo(...P(10, 200), ...P(26, 0)); }, '#FFF0CC', 5);
      for (const y of [70, 150, 225]) cell(() => { g.moveTo(...P(-20, y)); g.quadraticCurveTo(...P(0, y - 34), ...P(18, y + 6)); g.quadraticCurveTo(...P(0, y - 12), ...P(-20, y)); }, trim, 3);
      cell(() => { g.rect(P(up * 34 - 4, 0)[0], P(0, 440)[1], 8 * s, 400 * s); }, G6[2], 4);
      cell(() => { g.arc(...P(up * 34, 452), 17 * s, 0, 7); }, G6[1], 4);
      cell(() => { g.moveTo(...P(-44, 330)); g.quadraticCurveTo(...P(0, 230), ...P(44, 330)); g.lineTo(...P(38, 372)); g.quadraticCurveTo(...P(0, 290), ...P(-38, 372)); }, robe, 5);
      cell(() => { g.arc(...P(0, 478), 52 * s, 0, 7); }, G6[2], 6);
      cell(() => { g.arc(...P(0, 478), 35 * s, 0, 7); }, hair, 5);
      cell(() => { g.ellipse(...P(0, 470), 25 * s, 29 * s, 0, 0, 7); }, '#FFE0BE', 4);
      g.fillStyle = LEAD; for (const e of [-1, 1]) { g.beginPath(); g.arc(...P(e * 9, 474), 4 * s, 0, 7); g.fill(); } g.lineWidth = 3; g.beginPath(); g.arc(...P(0, 464), 9 * s, 0.5, PI - 0.5); g.stroke();
    };
    if (small) { cell(() => g.arc(w / 2, h * 0.62, 84, 0, 7), G6[2], 8); for (let i = 0; i < 6; i++) cell(() => { const a = i / 6 * TAU; g.arc(w / 2 + 48 * cos(a), h * 0.62 + 48 * sin(a), 26, 0, 7); }, i % 2 ? robe : G6[5], 5); cell(() => g.arc(w / 2, h * 0.62, 24, 0, 7), G6[1], 5); }
    else { fig(w * 0.26); fig(w * 0.74); for (const x of [0.26, 0.74]) { cell(() => g.arc(w * x, h * 0.3, 42, 0, 7), trim, 6); cell(() => g.arc(w * x, h * 0.3, 20, 0, 7), robe, 5); } cell(() => g.arc(w / 2, h * 0.12, 76, 0, 7), G6[2], 8); for (let i = 0; i < 8; i++) cell(() => { const a = i / 8 * TAU; g.moveTo(w / 2, h * 0.12); g.arc(w / 2, h * 0.12, 70, a, a + TAU / 8); }, i % 2 ? G6[1] : G6[0], 5); }
    for (const x of [0, w - 20]) for (let y = 0; y < h; y += 40) cell(() => g.rect(x, y, 20, 40), y / 40 % 3 ? G6[(y / 40) % 6] : '#FFF3C9', 4);
  });
}
const roseGlass = () => canvasTex(1024, 1024, g => {
  const R = 512 / 2.35; g.translate(512, 512); g.lineJoin = 'round';
  const cell = (path, c, lw = 6) => { g.beginPath(); path(); g.closePath(); g.fillStyle = c; g.fill(); g.strokeStyle = LEAD; g.lineWidth = lw; g.stroke(); };
  const seg = (r0, r1, a0, a1, c, lw) => cell(() => { g.arc(0, 0, r1 * R, a0, a1); g.arc(0, 0, r0 * R, a1, a0, true); }, c, lw);
  for (let i = 0; i < 12; i++) {
    const a0 = i / 12 * TAU, a1 = a0 + TAU / 12, m = (a0 + a1) / 2, A = G6[[0, 4, 5][i % 3]], Q = G6[[1, 2, 3][i % 3]];
    seg(1.9, 2.4, a0, m, G6[(i + 1) % 6]); seg(1.9, 2.4, m, a1, G6[(i + 4) % 6]);
    for (let j = 0; j < 4; j++) for (const h of [0, 1]) seg(0.75 + j * 0.29, 1.04 + j * 0.29, h ? m : a0, h ? a1 : m, (j + h) % 2 ? A : j === 1 ? '#8FB6FF' : G6[(i % 3 === 1 ? 0 : 4)], 4);
    const X = cos(m) * R, Y = sin(m) * R;
    cell(() => g.arc(X * 1.5, Y * 1.5, 0.25 * R, 0, 7), Q, 7);
    g.save(); g.translate(X * 1.5, Y * 1.5); g.rotate(m + PI / 2);
    const k = R * 0.16, c = i % 3 === 1 ? G6[1] : G6[2];
    if (i % 4 === 0) for (let q = 0; q < 6; q++) cell(() => { const b = q / 6 * TAU; g.moveTo(0, 0); g.arc(0, 0, k * 1.1, b, b + 0.55); }, c, 3);
    else if (i % 4 === 1) cell(() => { g.arc(0, 0, k, 0.6, TAU - 0.6); g.arc(k * 0.5, 0, k * 0.75, TAU - 0.9, 0.9, true); }, '#FFF3C9', 4);
    else if (i % 4 === 2) cell(() => { g.moveTo(-k * 1.1, k * 0.7); g.lineTo(-k * 0.3, -k * 0.7); g.lineTo(k * 0.1, 0); g.lineTo(k * 0.45, -k * 0.35); g.lineTo(k * 1.1, k * 0.7); }, G6[4], 4);
    else cell(() => { g.moveTo(0, k); g.bezierCurveTo(-k * 1.8, -k * 0.3, -k * 0.5, -k * 1.3, 0, -k * 0.4); g.bezierCurveTo(k * 0.5, -k * 1.3, k * 1.8, -k * 0.3, 0, k); }, '#FFF3C9', 4);
    g.restore();
    cell(() => g.arc(X * 0.95, Y * 0.95, 0.1 * R, 0, 7), G6[2], 5);
  }
  cell(() => g.arc(0, 0, 0.75 * R, 0, 7), G6[0], 8);
  for (let i = 0; i < 6; i++) cell(() => { const a = i / 6 * TAU; g.arc(cos(a) * 0.43 * R, sin(a) * 0.43 * R, 0.23 * R, 0, 7); }, i % 2 ? G6[1] : G6[4], 6);
  cell(() => g.arc(0, 0, 0.27 * R, 0, 7), G6[2], 8);
});
// panes flicker as if candles were moving about behind them; uFlash is the shiver when the bell strikes
const glassTime = { value: 0 }, glassFlash = { value: 0 };
// the sundial fresco under the clock: twelve hours round a painted sun, one long ray lying on the hour that matters
const DIAL = { x0: -2.12, x1: 2.12, y0: 17.4, y1: 20.42, sy: 19.92, sun: [0.37, 18.98], moon: [-0.76, 18.48], star: [-0.43, 17.94] };
const dialFresco = () => canvasTex(1060, 755, (g, w, h) => {
  const { x0, x1, y0, y1, sy, sun, moon, star } = DIAL, S = 250, X = x => (x - x0) * S, Y = y => (y1 - y) * S, r = rng(77);
  drawStones(g, S, x0, x1, y0, y1);
  const patch = (i, c) => { g.beginPath(); for (let k = 0; k <= 160; k++) { const t = k / 40, e = Math.floor(t) % 4, u = t % 1, n = i + 9 * abs(noise(k * 0.4, i)) + (k > 78 && k < 100 ? 46 * smooth(noise(k * 0.3, 4), -0.1, 0.7) : 0); g.lineTo(...[[lerp(i, w - i, u), n], [w - n, lerp(i, h - i, u)], [lerp(w - i, i, u), h - n], [n, lerp(h - i, i, u)]][e]); } g.closePath(); g.fillStyle = c; g.fill(); };
  patch(8, '#C9A58F'); patch(15, '#F3E1C2');
  const band = (i, c, lw) => { g.strokeStyle = c; g.lineWidth = lw; g.strokeRect(i, i, w - i * 2, h - i * 2); };
  band(44, '#CF8580', 22); band(62, '#8C6A86', 4); band(28, '#8C6A86', 4);
  g.save(); g.beginPath(); g.rect(66, 66, w - 132, h - 132); g.clip();
  const sky = g.createLinearGradient(0, Y(sy), 0, h); sky.addColorStop(0, '#8FA3DE'); sky.addColorStop(0.55, '#C9B2E2'); sky.addColorStop(1, '#F4C9B4'); g.fillStyle = sky; g.fillRect(0, 0, w, h);
  for (const [c, a, f, o] of [['#B79CCB', 34, 0.011, 116], ['#A3B58D', 26, 0.016, 84], ['#8CA57C', 16, 0.023, 48]]) { g.fillStyle = c; g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w; x += 10) g.lineTo(x, h - 66 - o - a * sin(x * f + o)); g.lineTo(w, h); g.fill(); }
  const [ox, oy] = [X(0), Y(sy)], R1 = 1.4 * S, R2 = 1.7 * S, A = i => PI / 2 + (6 - i) / 6 * 1.33;
  g.fillStyle = '#FFF1D2'; g.beginPath(); g.arc(ox, oy, R2, 0.1, PI - 0.1); g.arc(ox, oy, R1, PI - 0.1, 0.1, true); g.closePath(); g.fill(); g.strokeStyle = '#8C6A86'; g.lineWidth = 5; g.stroke();
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#5B4168';
  for (let i = 0; i <= 12; i++) {
    const a = A(i), c = cos(a), q = sin(a);
    g.strokeStyle = i % 3 ? '#FFF1D2' : '#F2BE4B'; g.lineWidth = i % 3 ? 4 : 7; g.beginPath(); g.moveTo(ox + 110 * c, oy + 110 * q); g.lineTo(ox + R1 * c, oy + R1 * q); g.stroke();
    if (i && i < 12 && i !== 4) { g.save(); g.translate(ox + (R1 + R2) / 2 * c, oy + (R1 + R2) / 2 * q); g.rotate(a - PI / 2); g.font = `42px ${FONT}`; g.fillText(['VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'I', 'II', 'III', 'IV', 'V', 'VI'][i], 0, 4); g.restore(); }
  }
  // the long ray: from the painted sun to the gilded one
  { const tx = X(sun[0]), ty = Y(sun[1] - 0.16), a = Math.atan2(ty - oy, tx - ox), n = a + PI / 2; g.fillStyle = '#FFD45E'; g.strokeStyle = '#B9803F'; g.lineWidth = 4; g.beginPath(); g.moveTo(ox + 20 * cos(n), oy + 20 * sin(n)); g.lineTo(tx + 46 * cos(n), ty + 46 * sin(n)); g.lineTo(tx - 46 * cos(n), ty - 46 * sin(n)); g.lineTo(ox - 20 * cos(n), oy - 20 * sin(n)); g.closePath(); g.fill(); g.stroke(); }
  g.fillStyle = '#F2BE4B'; g.strokeStyle = '#8A5A3A'; g.lineWidth = 5; g.beginPath(); for (let i = 0; i <= 32; i++) { const a = i / 32 * TAU, q = i % 2 ? 66 : i % 4 ? 88 : 112; g.lineTo(ox + q * cos(a), oy + q * sin(a)); } g.fill(); g.stroke();
  g.fillStyle = '#FFDD7E'; g.beginPath(); g.arc(ox, oy, 60, 0, 7); g.fill(); g.stroke();
  g.fillStyle = '#5B3A3A'; for (const e of [-1, 1]) { g.beginPath(); g.ellipse(ox + e * 21, oy - 8, 6, 9, 0, 0, 7); g.fill(); g.fillStyle = 'rgba(222,130,110,.6)'; g.beginPath(); g.arc(ox + e * 36, oy + 14, 10, 0, 7); g.fill(); g.fillStyle = '#5B3A3A'; } g.beginPath(); g.arc(ox, oy + 6, 24, 0.35, PI - 0.35); g.stroke();
  // soft halos behind the moon and the star, small stars in the corners
  for (const [[x, y], c] of [[moon, '#EDE6FF'], [star, '#FFF1D2']]) { g.fillStyle = c; g.globalAlpha = 0.5; g.beginPath(); g.arc(X(x), Y(y - 0.15), 58, 0, 7); g.fill(); g.globalAlpha = 1; }
  g.fillStyle = '#FFF1D2'; for (let i = 0; i < 26; i++) { const x = 80 + r() * (w - 160), y = 80 + r() * 420, q = 5 + r() * 8; if (hypot(x - ox, y - oy) < R2 + 20) continue; g.beginPath(); for (let j = 0; j < 8; j++) { const b = j / 8 * TAU, e = j % 2 ? q * 0.35 : q; g.lineTo(x + e * cos(b), y + e * sin(b)); } g.fill(); }
  // the motto every sundial wears: without the sun I am silent
  { const y = Y(17.74), a = X(0.02), b = X(1.72); g.fillStyle = '#E2B8A6'; for (const [x, d] of [[a, -1], [b, 1]]) { g.beginPath(); g.moveTo(x, y - 14); g.lineTo(x + d * 42, y - 14); g.lineTo(x + d * 24, y + 14); g.lineTo(x + d * 42, y + 42); g.lineTo(x, y + 42); g.fill(); g.stroke(); } g.fillStyle = '#FFF6E0'; g.beginPath(); g.rect(a - 10, y - 30, b - a + 20, 60); g.fill(); g.stroke(); g.fillStyle = '#5B4168'; g.font = `37px ${FONT}`; g.fillText('SINE SOLE SILEO', (a + b) / 2, y + 3); }
  g.restore();
  // a century of weather: damp under the clock sill, hairline cracks
  for (let x = 40; x < w - 40; x += 26) if (r() < 0.5) { g.fillStyle = `rgba(115,80,115,${0.05 + r() * 0.07})`; g.beginPath(); g.roundRect(x, 10, 10 + r() * 26, 50 + r() * 190, 6); g.fill(); }
  g.strokeStyle = 'rgba(100,70,95,.5)'; g.lineWidth = 3; for (const [x, y] of [[880, 30], [150, 560], [700, 690]]) { g.beginPath(); g.moveTo(x, y); for (let k = 1; k < 6; k++) g.lineTo(x + k * 13 + r() * 12, y + (y > 600 ? -1 : 1) * (k * 17 + r() * 14)); g.stroke(); }
});
const glassMat = (map, nx, ny) => new THREE.ShaderMaterial({
  uniforms: { map: { value: map }, uT: glassTime, uFlash: glassFlash, uN: { value: new THREE.Vector2(nx, ny) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: `varying vec2 vUv; uniform sampler2D map; uniform float uT, uFlash; uniform vec2 uN;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.99, 78.23))) * 43758.5); }
    void main(){
      vec3 c = texture2D(map, vUv).rgb; vec2 q = vUv * uN, i = floor(q), f = smoothstep(0., 1., fract(q));
      #define S(o) sin(uT * (.5 + h(i + o)) + h(i + o + 7.) * 6.28)
      float w = mix(mix(S(vec2(0, 0)), S(vec2(1, 0)), f.x), mix(S(vec2(0, 1)), S(vec2(1, 1)), f.x), f.y);
      gl_FragColor = vec4(c * (.98 + .3 * w + uFlash) + c * c * .25 * max(0., w), 1.);
    }`,
});

// soft clouds and tree crowns far away: one skin over a few lobes
function puff(seed, flat = 0.25, n = 6) {
  const r = rng(seed * 91 + 7), g = new THREE.IcosahedronGeometry(1, 9), p = g.attributes.position, d = V();
  const L = Array.from({ length: n }, (_, i) => [V((i / (n - 1) * 2 - 1) * 1.5, (1 - abs(i / (n - 1) * 2 - 1)) * 0.55 * r() + 0.05, (r() - 0.5) * 0.5), 0.42 + 0.42 * (1 - abs(i / (n - 1) * 2 - 1) ** 2) * (0.7 + 0.5 * r())]);
  for (let i = 0; i < p.count; i++) {
    d.fromBufferAttribute(p, i).normalize(); let far = 0.2;
    for (const [c, R] of L) { const b = c.dot(d), q = b * b - c.lengthSq() + R * R; if (q > 0) far = max(far, b + Math.sqrt(q)); }
    p.setXYZ(i, d.x * far, max(d.y * far, -flat + 0.04 * sin(d.x * far * 5)), d.z * far);
  }
  return crease(g, 0.9);
}

export function build(scene) {
  const k = makeKit(scene, { sky: '#C9B0F2' });
  const { root } = k, K = makeParts(), { L1, L2, ringOf, capital, crocket, finial } = K;
  k.fog = new THREE.Fog('#D9BDEB', 24, 125);
  k.lights = { ambient: ['#C9BCFF', 1.45], sun: ['#FFE0B4', 2.7] };
  k.sunOffset = [-9, 9, 12];
  const ledge = (x1, x2, y, z, mat = 'stone', o) => k.ledge(x1, x2, y, z, mat, o);
  const carved = [], walls = [], iron = [], crockets = [];  // merged at the end; carved = vertex colours, walls = vertex colours over drawn stones
  const put = (g, x = 0, y = 0, z = 0, o) => { carved.push(x || y || z || o ? place(g, x, y, z, o) : g); };
  const wall = (g, x = 0, y = 0, z = 0, o) => { walls.push(place(g, x, y, z, o)); };
  const prop = o => { o.traverse(c => { c.userData.prop = true; }); return o; };
  const mesh = (g, mat, x = 0, y = 0, z = 0, parent = root) => { const m = k.mesh(g, mat, parent); m.position.set(x, y, z); return m; };
  const mat = paintMat();
  const archHolds = (pts, z, step = 2) => { for (let i = 0; i + step < pts.length; i += step) k.hold(pts[i][0], pts[i][1], pts[i + step][0], pts[i + step][1], z, 'stone'); };
  const addCrocket = (x, y, z, s, rz = 0, o = {}) => crockets.push({ x, y, z, s, rz: -abs(rz), ry: rz > 0 ? 0 : PI, ...o });
  const course = (x1, x2, y, prof, c = C.dark, o) => put(stone(moulding(prof, x2 - x1, { wear: 0.012, seed: y, angle: 0.5 }), c, { growth: C.moss, amount: 0.12, seed: y, ...o }), (x1 + x2) / 2, y, 0);
  const watchers = [];  // heads that turn after you
  const watcher = (g, x, y, z, o = {}) => { const m = mesh(g, mat, x, y, z, o.parent); m.scale.setScalar(o.s ?? 1); m.rotation.set(o.rx ?? 0, o.ry ?? 0, 0); watchers.push({ m, x: o.wx ?? x, y: o.wy ?? y, ry: o.ry ?? 0, rx: o.rx ?? 0, far: o.far ?? 3.4, amp: o.amp ?? 0.75 }); return m; };

  // =========================================================
  // WALLS: west front, gable and tower as thick plates with real openings
  // =========================================================
  const GTOP = EAVE + (APEX - EAVE) * (1 - TOWER / W), GX = W * (1 - (TBASE - EAVE) / (APEX - EAVE)), BY = 23.6, GY = 10.6;
  const RY = 14.35, RR = 2.35, ROSE = circle(0, RY, RR, 48);
  const BAYS = [-1, 1].flatMap(s => [s * 5.25, s * 6.25]);
  const portalHole = opening(0, 0.05, 2.7, 3.35, 10), belfryHoles = [-1, 1].map(s => opening(s * 1.15, BY, 1.35, 3.6, 8));
  const lowHoles = [ROSE, ...[-1, 1].flatMap(s => [opening(s * 5.75, 3, 1.05, 4.2, 7), opening(s * 2.95, 8.2, 0.7, 0.75, 6), circle(s * 4.95, 14.15, 0.36, 22)]), ...BAYS.map(x => opening(x, 11.2, 0.76, 0.85, 6))];
  const QUATRE = [-1.72, 0, 1.72].map(x => circle(x, 29.6, 0.4, 28)), highHoles = QUATRE;
  const lowOut = [[-W, 0], [W, 0], [W, EAVE], [TOWER, GTOP], [-TOWER, GTOP], [-W, EAVE]], highOut = [[-TOWER, GTOP], [TOWER, GTOP], [TOWER, TTOP], [-TOWER, TTOP]];
  const lowTex = facade(-W, W, 0, GTOP, [[-W, W, 9.6, 1.1], [-3.9, 3.9, 10.3, 0.35], [-W, -2.9, 12.8, 0.8], [2.9, W, 12.8, 0.8], [-3.2, 3.2, 16.95, 0.8], [-6.75, -4.75, 11.05, 0.9], [4.75, 6.75, 11.05, 0.9], [-6.4, -5.1, 2.86, 0.8], [5.1, 6.4, 2.86, 0.8], [-3.4, -2.5, 8.06, 0.9], [2.5, 3.4, 8.06, 0.9], [-2.2, 2.2, 12, 0.7]]);
  const highTex = facade(-TOWER, TOWER, GTOP, TTOP, [[-2.5, 2.5, 23.36, 1.2], [-2.6, 2.6, 30.6, 0.9], [-2.1, 2.1, 28.95, 0.5]]);
  const plateOf = (out, holes, tex, box4) => { const g = worldUV(new THREE.ExtrudeGeometry(shapeOf(out, holes), { depth: 1.2, bevelEnabled: false }), ...box4); return mesh(g, toon('#fff', { map: tex }), 0, 0, -1.2); };
  plateOf(lowOut, [portalHole, ...lowHoles], lowTex, [-W, W, 0, GTOP]);
  plateOf(highOut, [...belfryHoles, ...highHoles], highTex, [-TOWER, TOWER, GTOP, TTOP]);
  for (const [out, holes, tex, b] of [[lowOut, [portalHole], lowTex, [-W, W, 0, GTOP]], [highOut, belfryHoles, highTex, [-TOWER, TOWER, GTOP, TTOP]]])
    mesh(worldUV(new THREE.ShapeGeometry(shapeOf(out, holes)), ...b), toon('#B79AB4', { map: tex }), 0, 0, -0.25);

  const tile = canvasTex(384, 384, g => drawStones(g, 96, 0, 4, 0, 4, Array.from({ length: 8 }, (_, i) => [i * 0.5, 0.5, 100 + i * 7]), 4), [0.25, 0.25]);
  const wallMat = paintMat({ map: tile });
  const slab = (x1, x2, y1, y2, z1, z2, c = '#fff', o = {}) => wall(tint(block(x2 - x1, y2 - y1, z2 - z1, { bevel: 0.03 }), c), (x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2, o);
  slab(-W + 0.02, W - 0.02, 0, EAVE, -10, -1.15); slab(-TOWER, TOWER, EAVE, TTOP - 0.02, -5.2, -2.3);
  for (const s of [-1, 1]) slab(s > 0 ? 2.2 : -TOWER, s > 0 ? TOWER : -2.2, 17, TTOP - 0.02, -2.4, -1.15);
  slab(-TOWER, TOWER, TTOP - 0.2, TTOP - 0.02, -5.2, -0.1, C.dark);

  // ---------- slates: scalloped, laid in courses, a diamond pattern in the glaze ----------
  const slateRows = (P, rows, y0, y1, hw, tone, w = 0.32) => { // P(x, y, out) → [x, y, z] on the roof plane
    const pos = [], col = [], c = new THREE.Color(), H = (y1 - y0) / rows;
    for (let r = 0; r < rows; r++) {
      const yb = y0 + r * H, yt = yb + H * 1.25, n = Math.ceil(hw(yb) * 2 / w / 2) * 2 + 2;
      for (let i = 0; i < n; i++) {
        const cx = (i - n / 2 + (r % 2 ? 0.5 : 0)) * w, cl = (x, y) => clamp(x, -hw(y), hw(y));
        if (abs(cx) - w / 2 > hw(yb)) continue;
        c.set(tone(Math.round(cx / w * 2) / 2, r, i));
        const rim = Array.from({ length: 7 }, (_, j) => { const a = -PI / 2 + PI * j / 6; return [cx + sin(a) * w * 0.485, yb + H * 0.42 * (1 - cos(a))]; });
        const f = ([x, y], o) => P(cl(x, y), y, o), T0 = f([cx - w * 0.485, min(yt, y1)], 0.004), T1 = f([cx + w * 0.485, min(yt, y1)], 0.004), tri = (...q) => { for (const v of q) { pos.push(...v); col.push(c.r, c.g, c.b); } };
        for (let j = 0; j < 6; j++) { const a = f(rim[j], 0.04), b = f(rim[j + 1], 0.04); tri(j < 3 ? T0 : T1, a, b); tri(a, f(rim[j], 0), b); tri(b, f(rim[j], 0), f(rim[j + 1], 0)); }
        tri(T0, f(rim[3], 0.04), T1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); g.setIndex([...Array(pos.length / 3).keys()]);
    return g;
  };
  const slateTone = (u, r, i) => { const d = (r / 2 + u + 60) % 6, e = (r / 2 - u + 60) % 6; return d === 0 && e === 0 ? '#EDB355' : d === 0 || e === 0 ? '#9C8FCB' : d === 3 && e === 3 ? '#4FA396' : C.slate[(i * 7 + r * 3) % 3]; };

  // nave roof behind the gable, aisles with lean-to roofs, flying buttresses
  for (const s of [-1, 1]) {
    const L = hypot(W, APEX - EAVE), a = Math.atan2(APEX - EAVE, W);
    mesh(new THREE.BoxGeometry(L, 0.3, 28), toon(C.slate[1]), s * W / 2, (EAVE + APEX) / 2 - 0.1, -15.2).rotation.z = -s * a;
    slab(s > 0 ? W : -W - 4, s > 0 ? W + 4 : -W, 0, 8.4, -12, -0.4, '#EADCF0');
    const g = slateRows((x, y, o) => [x, y, o], 10, 0, 4.7, () => 2.3, (x, r, i) => C.slate[(i * 7 + r * 3) % 3], 0.5);
    put(g, s * (W + 2), 8.35, -0.35, { rx: -1.0 });
    put(stone(moulding([[0, 0], [0.1, 0.04], [0.1, 0.12], [0.2, 0.2], [0.2, 0.32], [0, 0.34]], 4.2, { wear: 0.01 }), C.dark), s * (W + 2.05), 8.2, -0.4);
    for (const x of [W + 1.1, W + 3.0]) {
      const o = opening(s * x, 3, 0.8, 3.4, 6), gl = new THREE.Mesh(worldUV(new THREE.ShapeGeometry(shapeOf(o)), s * x - 0.4, s * x + 0.4, 3, 7.1), glassMat(lancetGlass(Math.round(x * 3 + s)), 3, 9)); gl.position.z = -0.38; root.add(gl);
      put(stone(sweep(o, [[-0.05, 0], [-0.03, 0.08], [0.05, 0.14], [0.13, 0.06], [0.15, 0]])), 0, 0, -0.4); put(stone(block(0.06, 3.9, 0.1), C.dark), s * x, 4.9, -0.35);
    }
    for (const x of [W + 2.05, W + 3.9]) { slab(s * x - 0.22, s * x + 0.22, 0, 7.6, -0.6, 0.05, '#F6E9F2'); put(stone(moulding([[0.5, 0], [0.5, 0.06], [0, 0.6]], 0.5), C.dark), s * x, 7.6, -0.4); }
    // the flyer: a quarter arch leaping from an outer pier to the nave wall
    const fly = Array.from({ length: 11 }, (_, i) => { const t = i / 10; return [s * (W + 3.7 - 3.7 * sin(t * PI / 2)), 9.6 + 2.6 * (1 - cos(t * PI / 2)) + 0.6 * t]; });
    put(stone(sweep(s > 0 ? [...fly].reverse() : fly, [[-0.14, -0.5], [-0.14, 0], [0.16, 0], [0.24, 0.05], [0.3, 0], [0.3, -0.5]]), C.stone), 0, 0, -2.2);
    slab(s * (W + 3.7) - 0.4, s * (W + 3.7) + 0.4, 7.5, 10.8, -3, -2);
  }

  // =========================================================
  // SHARED ORNAMENT: pinnacles, buttresses, canopies, windows
  // =========================================================
  const pinnacleGeo = once((h, s) => {
    const y1 = h * 0.6, parts = [stone(block(s, y1, s, { bevel: 0.03, wear: 0.012, cell: 0.2, seed: h }), C.stone).translate(0, y1 / 2, 0), stone(turned([[s * 0.72, y1 - 0.1], [s * 0.84, y1 - 0.05], [s * 0.84, y1], [0, y1 + 0.01]], 4, 0.4).rotateY(PI / 4), C.dark)];
    parts.push(stone(crease(new THREE.ConeGeometry(s * 0.62, h * 0.42, 4, 3).rotateY(PI / 4), 0.5), C.pale).translate(0, y1 + h * 0.21, 0));
    for (let i = 0; i < 4; i++) {
      const a = i * PI / 2, gab = stone(plate([[-s * 0.5, 0], [s * 0.5, 0], [0, s * 0.95]], 0.07, { bevel: 0.015 }), C.stone);
      parts.push(place(gab, s * 0.44 * sin(a), y1, s * 0.44 * cos(a), { ry: a }));
      if (i % 2 === 0) parts.push(place(stone(sweep(opening(0, y1 * 0.14, s * 0.46, y1 * 0.5, 4), roll(0.022))), 0, 0, s / 2 * (i ? -1 : 1), { ry: a }));
    }
    for (const q of [-1, 1]) for (const t of [0.42, 0.62, 0.82]) parts.push(place(crocket, q * (s * 0.44 * (1 - t) + 0.05), y1 + h * 0.42 * t, 0, { s: 0.5 - t * 0.2, ry: q > 0 ? 0 : PI, rz: -0.9 }));
    parts.push(place(finial, 0, h * 0.93, 0, { s: h * 0.17 }));
    return join(parts);
  });
  const impost = (x, y, w, z = 0) => { put(stone(moulding([[0, -0.2], [0.07, -0.17], [0.12, -0.08], [0.2, -0.05], [0.2, 0], [0, 0.02]], w, { wear: 0.01, seed: y + x }), C.dark), x, y, z); k.ledge(x - w * 0.42, x + w * 0.42, y, z + 0.2, 'stone'); };
  const pinnacle = (x, y, z, h, s) => { put(pinnacleGeo(h, s), x, y, z); ledge(x - s / 2, x + s / 2, y + h * 0.6, z + s * 0.6); };

  const canopy = (() => { // its rim (y = 0) is the hold
    const parts = [stone(turned([[0.17, -0.02], [0.3, -0.06], [0.32, -0.03], [0.31, 0.01], [0.16, 0.04]], 8, 0.4).rotateY(PI / 8), C.dark), tint(turned([[0.2, -0.32], [0.24, -0.05]], 8, 0.4).rotateY(PI / 8), C.recess)];
    const arch = pointed(0, -0.2, 0.17, 5), gab = join([stone(plate([[-0.125, -0.3], [-0.125, 0.0], [0, 0.23], [0.125, 0.0], [0.125, -0.3], [0.085, -0.3], ...arch.slice().reverse(), [-0.085, -0.3]], 0.05, { bevel: 0.008 }), C.pale), leafy(ball(0, 0.25, 0, 0.035, 0.045, 0.035, 1))]);
    for (const a of [-PI / 2, -PI / 4, 0, PI / 4, PI / 2]) parts.push(place(gab, 0.285 * sin(a), 0, 0.285 * cos(a), { ry: a }));
    parts.push(stone(crease(new THREE.ConeGeometry(0.19, 0.72, 8, 2), 0.5), C.stone).translate(0, 0.36, 0), place(finial, 0, 0.64, 0, { s: 0.3 }));
    for (const x of [-1, 1]) for (const t of [0.42, 0.7]) parts.push(leafy(ball(x * 0.2 * (1 - t), 0.72 * t, 0.03, 0.032, 0.038, 0.032, 1), C.pale));
    return join(parts);
  })();
  const bracket = join([stone(turned([[0, -0.44], [0.05, -0.42], [0.07, -0.36], [0.05, -0.32], [0.13, -0.18], [0.24, -0.1], [0.29, -0.08], [0.3, -0.01], [0.29, 0], [0, 0]], 8, 0.4).rotateY(PI / 8), C.dark), ...ringOf(L1, 8, 0.07, -0.36, 0.3, 0, 0.25)]);

  // a niche of tracery: frame, two lights under a foiled circle, glass far behind
  function lancet(cx, y0, w, h, seed) {
    const small = h < 1, o = opening(cx, y0, w, h, 7), top = y0 + h + w * 0.866;
    const gl = new THREE.Mesh(worldUV(new THREE.ShapeGeometry(shapeOf(o)), cx - w / 2, cx + w / 2, y0, top), glassMat(lancetGlass(seed, small), 3, small ? 4 : 10)); gl.position.z = -0.2; root.add(gl);
    put(stone(sweep(o, [[-0.07, -0.2], [-0.05, -0.02], [0.0, 0.05], [0.06, 0.09], [0.11, 0.05], [0.14, 0]]), C.pale));
    const bar = (path, r, z = -0.06, closed) => put(stone(sweep(path, roll(r), { closed }), C.stone), 0, 0, z);
    if (!small) {
      const q = w / 4, ys = y0 + h - 0.1;
      put(stone(turned([[0.07, 0], [0.07, 0.08], [0.04, 0.14], [0.035, h * 0.3], [0.035, h - 0.36], [0.05, h - 0.33], [0.035, h - 0.3], [0.07, h - 0.14], [0.07, h - 0.1], [0, h - 0.1]], 10), C.dark), cx, y0, 0.03);
      for (const s of [-1, 1]) bar(pointed(cx + s * q, ys, w / 2 - 0.02, 5), 0.035);
      bar(circle(cx, ys + w * 0.68, w * 0.23, 22), 0.035, -0.06, true);
      const hood = pointed(cx, y0 + h, w + 0.34, 8);
      put(stone(sweep(hood, [[-0.07, 0], [-0.07, 0.08], [0.0, 0.1], [0.05, 0.17], [0.11, 0.17], [0.12, 0.06], [0.12, 0]]), C.dark, { growth: C.moss, amount: 0.1 }));
      archHolds(hood.map(([x, y]) => [x, y + 0.12]), 0.17);
      for (const s of [-1, 1]) put(faces[(seed + (s > 0 ? 3 : 0)) % 8], cx + s * (w / 2 + 0.2), y0 + h - 0.1, 0.06, { s: 0.24 });
      put(finial, cx, y0 + h + (w + 0.34) * 0.866 + 0.06, 0.1, { s: 0.34 });
    } else bar(foil(cx, y0 + h + w * 0.2, w * 0.36, 3, 0, 6), 0.028, -0.08, true);
    course(cx - w / 2 - 0.18, cx + w / 2 + 0.18, y0, [[0, -0.2], [0.1, -0.17], [0.12, -0.1], [0.24, -0.06], [0.24, 0], [0.05, 0.03]]);
    ledge(cx - w / 2 - 0.12, cx + w / 2 + 0.12, y0, 0.24); k.solidBox(cx - w / 2 - 0.18, cx + w / 2 + 0.18, y0 - 0.14, y0, 0.24);
    const nT = small ? 0 : 2; // iron saddle bars
    for (let j = 1; j <= nT; j++) {
      const ty = y0 + h * j / 3;
      put(stone(block(w, 0.09, 0.2, { bevel: 0.025, wear: 0.01 }), C.dark), cx, ty, 0.03); ledge(cx - w / 2 + 0.04, cx + w / 2 - 0.04, ty + 0.04, 0.13);
    }
  }
  const faces = FACES.map(f => head({ ...f, detail: 6 }));

  // stepped buttress with weathered set-offs, blind panels on its face, and a plinth
  const shaft = once((w, h, d, i) => weather(block(w, h, d, { bevel: 0.05, wear: 0.02, cell: 0.45, seed: w * 9 + i }), '#fff', { blotch: 0.05, growth: C.moss, amount: i ? 0 : 0.2 }));
  function buttress(x, w, stages) {
    let y = 0;
    stages.forEach(([top, d, next], i) => {
      wall(shaft(w, top - y, d + 0.4, i), x, (y + top) / 2, d / 2 - 0.2);
      k.solidBox(x - w / 2, x + w / 2, y, top, d);
      const pw = w * 0.5, ph = top - y - (i ? 1.25 : 2), py = y + (i ? 0.45 : 1.15), o = opening(x, py, pw, max(0.6, ph - 0.4), 6);
      if (i < 2) { put(tint(new THREE.ShapeGeometry(shapeOf(o)), '#CFB3AB'), 0, 0, d + 0.012); put(stone(sweep(o, [[-0.03, 0], [-0.02, 0.03], [0.04, 0.045], [0.07, 0]]), C.pale), 0, 0, d); }
      if (next !== undefined) {
        put(stone(moulding([[d - 0.02, -0.16], [d + 0.03, -0.12], [d + 0.09, -0.05], [d + 0.09, 0.03], [d + 0.01, 0.06], [next, 0.55]], w + 0.08, { depth: 0, wear: 0.015, seed: x + i }), C.dark, { growth: C.moss, amount: 0.35 }), x, top + 0.02, 0);
        k.hold(x - w / 2 + 0.05, top + 0.05, x + w / 2 - 0.05, top + 0.05, d, 'stone');
        k.solidBox(x - w / 2, x + w / 2, top, top + 0.55, (d + next) / 2);
      }
      y = top + (next !== undefined ? 0.5 : 0);
    });
    put(stone(moulding([[0.98, 0], [0.98, 0.42], [0.9, 0.5], [0.8, 0.62]], w + 0.16, { depth: 0, wear: 0.02, seed: x }), C.dark, { growth: C.moss, amount: 0.4 }), x, 0, 0);
    return y;
  }
  // =========================================================
  // STEPS & PORTAL (0–7)
  // =========================================================
  ledge(-16, 16, 0, 0.3, 'stone', { cp: 0 });
  for (let i = 0; i < 3; i++) {
    const w = 4.2 - i * 0.3, n = 5 - (i % 2), d = 1.4 - i * 0.35;
    for (let j = 0; j < n; j++) {
      const a = lerp(-w, w, (j + (j ? noise(j * 3.1, i) * 0.15 : 0)) / n), b = lerp(-w, w, (j + 1 + (j < n - 1 ? noise(j * 3.1 + 3.1, i) * 0.15 : 0)) / n);
      const g = block(b - a - 0.012, 0.19, d, { bevel: 0.035, wear: 0.02, cell: 0.3, seed: i * 9 + j }), p = g.attributes.position; // feet have hollowed the middle
      for (let q = 0; q < p.count; q++) if (p.getY(q) > 0) p.setY(q, p.getY(q) - 0.03 * Math.exp(-(((p.getX(q) + (a + b) / 2) / 1.1) ** 2)));
      put(stone(g, C.dark, { growth: C.moss, amount: j === 0 || j === n - 1 ? 0.3 : 0, seed: j }), (a + b) / 2, i * 0.18 + 0.085, d / 2);
    }
  }
  ledge(-3.6, 3.6, 0.54, 0.75);
  // the doors: oak planks, strap hinges with scrolls, a lion with a ring in its mouth
  {
    const Z = -0.5, oak = [C.wood, '#99623B', '#87532F', '#A06A42'];
    put(tint(new THREE.PlaneGeometry(2.8, 5.4), C.recess), 0, 2.9, Z - 0.04);
    const plank = once(i => weather(block(0.255, 2.72, 0.07, { bevel: 0.014, wear: 0.006, cell: 0.3, seed: i }), oak[i], { blotch: 0.09, size: 0.25 }));
    for (const s of [-1, 1]) {
      for (let i = 0; i < 5; i++) put(plank((i * 3 + (s > 0 ? 1 : 0)) % 4), s * (0.16 + i * 0.262), 1.9, Z);
      for (const y of [1.0, 1.95, 2.85]) {
        const X = u => s * (1.32 - u), z = Z + 0.06;
        iron.push(tube([[X(0), y, z], [X(0.55), y, z + 0.012], [X(1.12), y, z]], t => 0.05 - 0.018 * t, { seg: 8 }));
        for (const v of [-1, 1]) for (const u of [0.38, 0.78]) iron.push(tube(Array.from({ length: 11 }, (_, j) => { const t = j / 10, a = t * 4.6, q = 0.17 * (1 - t * 0.72); return [X(u + 0.05 + q * sin(a) + t * 0.05), y + v * (0.17 - q * cos(a) * 1.0), z]; }), t => 0.022 - 0.008 * t, { seg: 6 }));
        iron.push(ball(X(1.16), y, z, 0.055, 0.055, 0.03, 2), ball(X(1.2), y + 0.055, z, 0.032, 0.032, 0.02, 1), ball(X(1.2), y - 0.055, z, 0.032, 0.032, 0.02, 1), ball(X(1.25), y, z, 0.032, 0.032, 0.02, 1));
        for (const u of [0.1, 0.58, 0.95]) iron.push(ball(X(u), y, z + 0.045, 0.026, 0.026, 0.018, 1));
        k.hold(X(0.1), y + 0.045, X(1.1), y + 0.04, z + 0.05, 'metal');
      }
    }
    put(weather(block(0.09, 2.74, 0.1, { bevel: 0.03, wear: 0.006 }), C.woodDark), 0, 1.9, Z + 0.03);
    put(head({ ...FACES[3], color: C.bronze, mane: '#D49A50', detail: 5 }), 0.3, 1.5, Z + 0.1, { s: 0.26 });
    iron.push(place(sweep(circle(0, 0, 0.1, 22), roll(0.018), { closed: true }), 0.3, 1.33, Z + 0.17, { rx: -0.15 }));
    // someone had a small door cut into the big one
    put(tint(new THREE.ShapeGeometry(shapeOf(opening(-0.72, 0.56, 0.3, 0.16, 5))), C.ink), 0, 0, Z + 0.04);
    put(weather(sweep(opening(-0.72, 0.55, 0.3, 0.16, 5), roll(0.028)), C.woodDark), 0, 0, Z + 0.035);
    // lintel with a quatrefoil frieze, and the ascent of the blessed, by rope
    put(stone(moulding([[0, -0.02], [0.07, 0], [0.07, 0.05], [0.04, 0.07], [0.04, 0.23], [0.09, 0.26], [0.09, 0.3], [0, 0.31]], 2.7, { wear: 0.006 }), C.stone), 0, 3.22, Z + 0.06);
    for (let i = 0; i < 7; i++) put(tint(ball((i - 3) * 0.37, 3.37, Z + 0.1, 0.07, 0.07, 0.035, 2), [C.gold, C.paint.rose, C.paint.blue][i % 3]));
    const Y = 3.53, T = Z + 0.06;
    put(tint(new THREE.ShapeGeometry(shapeOf([[-1.36, Y], ...pointed(0, Y, 2.72, 10), [1.36, Y]])), '#9FA8DE'), 0, 0, T);
    put(head({ ears: 0, color: C.gold, sx: 0.5, sy: 0.5, sz: 0.3, mouth: 0, cheek: 0.14, lid: 0.62, nose: 0.12, detail: 7 }), 0, 4.32, T, { s: 0.62 });
    put(tint(tube([[-0.13, 4.255, T + 0.17], [-0.07, 4.2, T + 0.195], [0, 4.185, T + 0.2], [0.07, 4.2, T + 0.195], [0.13, 4.255, T + 0.17]], t => 0.005 + 0.014 * sin(PI * t), { seg: 7 }), '#A84B3C'));
    for (let i = 0; i < 16; i++) { const a = i / 16 * TAU, long = i % 2; put(stone(plate(long ? [[-0.05, 0], [0.05, 0], [0.0, 0.3]] : [[-0.055, 0], [0.055, 0], [0.075, 0.09], [0.02, 0.17], [0.045, 0.25], [0, 0.34], [-0.02, 0.24], [-0.045, 0.16], [0.01, 0.08]], 0.05, { bevel: 0.012 }), long ? C.pale : C.gold), 0.33 * sin(a), 4.32 + 0.33 * cos(a), T + 0.03, { rz: -a }); }
    for (const [x, y, s] of [[-0.62, 4.95, 1], [0.66, 4.86, 0.8], [0.18, 5.3, 1], [-0.2, 5.05, 0.6], [0.95, 4.35, 0.6], [-0.98, 4.4, 0.7]]) put(tint(plate(Array.from({ length: 10 }, (_, i) => { const a = i / 10 * TAU, q = i % 2 ? 0.032 : 0.08; return [q * sin(a), q * cos(a)]; }), 0.04, { bevel: 0.008 }), C.pale), x, y, T + 0.02, { s });
    const pilgrim = (x, y, s, rz, c) => { const L = (p, r) => put(place(stone(tube(p, r, { seg: 7 }), C.pale), 0, 0, 0, { s, rz }), x, y, T + 0.03);
      put(place(stone(ball(0, 0, 0.02, 0.085, 0.13, 0.07, 2), c), 0, 0, 0, { s, rz }), x, y, T + 0.03); put(place(stone(ball(0.01, 0.19, 0.03, 0.062, 0.07, 0.06, 2), C.pale), 0, 0, 0, { s, rz }), x, y, T + 0.03);
      L([[-0.06, 0.08, 0.03], [-0.13, 0.17, 0.04], [-0.06, 0.32, 0.03]], 0.026); L([[0.06, 0.08, 0.03], [0.15, 0.1, 0.04], [0.09, 0.25, 0.03]], 0.026); L([[-0.05, -0.1, 0.03], [-0.13, -0.15, 0.05], [-0.08, -0.29, 0.03]], 0.032); L([[0.05, -0.1, 0.03], [0.15, -0.07, 0.06], [0.1, -0.21, 0.03]], 0.032); };
    for (const s of [-1, 1]) { put(tint(tube([[s * 1.1, Y, T + 0.03], [s * 0.93, 4.1, T + 0.04], [s * 0.66, 4.62, T + 0.03], [s * 0.2, 4.85, T + 0.03]], 0.014, { seg: 5 }), '#C9574F')); pilgrim(s * 1.0, 3.88, 0.8, s * 0.16, s > 0 ? C.paint.rose : C.paint.green); pilgrim(s * 0.76, 4.42, 0.72, s * 0.42, s > 0 ? C.paint.ochre : C.paint.plum); }
  }
  // splayed jambs: clustered shafts with rings and leaf capitals, carrying three orders of archivolt
  put(stone(sweep(opening(0, 0.54, 2.7, 2.86, 10), [[-0.09, -0.5], [-0.09, -0.36], [-0.03, -0.3], [-0.03, -0.18], [0.0, -0.12], [0, 0.02]]), C.stone));
  const inJamb = opening(0, 0.54, 2.56, 2.86, 10); put(stone(sweep(inJamb, roll(0.06, -0.3)), C.pale));
  for (let i = 0; i < 3; i++) {
    const w = 2.8 + i * 0.5, z = 0.12 + i * 0.12, ap = pointed(0, 3.4, w, 10);
    put(stone(sweep(ap, [[-0.125, 0], [-0.125, z - 0.06], [-0.085, z - 0.04], [-0.08, z + 0.02], [-0.045, z + 0.09], [0, z + 0.12], [0.045, z + 0.09], [0.08, z + 0.02], [0.085, z - 0.03], [0.125, z - 0.02], [0.125, 0]]), [C.pale, C.stone, C.pale][i]));
    if (i < 2) { const mid = pointed(0, 3.4, w + 0.25, 10); for (let j = 1; j < 20; j++) if (j !== 10) put(leafy(ball(0, 0, 0, 0.045, 0.045, 0.045, 1), (j + i) % 2 ? C.paint.ochre : C.pale), mid[j][0], mid[j][1], z + 0.07); }
    for (const s of [-1, 1]) {
      const x = s * w / 2;
      put(stone(turned([[0.17, 0.54], [0.17, 0.66], [0.13, 0.68], [0.15, 0.72], [0.14, 0.77], [0.1, 0.79], [0.115, 0.83], [0.085, 0.87], [0.08, 1.43], [0.125, 1.45], [0.14, 1.5], [0.13, 1.545], [0.08, 1.56], [0.08, 2.33], [0.125, 2.35], [0.14, 2.4], [0.13, 2.445], [0.08, 2.46], [0.078, 3.06]], 14), [C.stone, C.pale, C.stone][i]), x, 0, z);
      put(capital(0.085, 0.34), x, 3.08, z);
      for (const y of [1.5, 2.4]) k.ledge(x - 0.12, x + 0.12, y + 0.045, z + 0.13, 'stone');
      k.ledge(x - 0.17, x + 0.17, 3.42, z + 0.16, 'stone');
      slab(min(x, x + s * 0.24) - 0.01, max(x, x + s * 0.24) + 0.01, 0.5, 3.4, -0.05, z - 0.03, '#E9D3DE');
    }
    if (i === 2) archHolds(ap.map(([x, y]) => [x, y + 0.14]), z + 0.12);
  }
  // the outer band: small angels looking down, every one a slightly different mood
  const cherub = (() => {
    const w = join([0, 1, 2].map(i => place(leaf({ curl: 0.5, width: 0.42, nu: 5, nv: 2 }), 0, 0, -0.02 * i, { s: 1 - i * 0.2, rz: 0.25 + i * 0.42 })));
    return [0, 1, 2].map(i => join([head({ ears: 0, hair: 1, hairColor: [C.paint.ochre, '#C99A78', C.dark][i], color: C.pale, sx: 0.42, sy: 0.43, cheek: 0.13, nose: 0.1, noseW: 0.09, mouth: [0.03, 0.16, 0.03][i], wide: [0.24, 0.12, 0.3][i], smile: [0.6, 0, 0.9][i], lid: [0.5, 0.25, 0.75][i], detail: 5, seed: i }),
      ...[-1, 1].map(s => stone(place(w, 0, 0, 0, { sx: 0.8, sy: 0.8, sz: 0.8, rz: -PI / 2 * 0.8 }).applyMatrix4(new THREE.Matrix4().makeScale(s, 1, 1)).translate(s * 0.28, -0.22, -0.14), [C.paint.blue, C.paint.rose, C.paint.green][i]))]));
  })();
  for (let j = 1; j < 14; j += 2) { const b = pointed(0, 3.4, 4.14, 7), p = b[j]; put(cherub[(j >> 1) % 3], p[0], p[1], 0.2, { s: 0.32, rz: -Math.atan2(p[0], p[1] - 2.6) * 0.8 }); }
  {
    const hood = pointed(0, 3.4, 4.44, 10);
    put(stone(sweep(hood, [[-0.06, 0], [-0.06, 0.2], [0, 0.24], [0.04, 0.32], [0.1, 0.33], [0.12, 0.2], [0.12, 0]]), C.dark, { growth: C.moss, amount: 0.1 }));
    archHolds(hood.map(([x, y]) => [x, y + 0.11]), 0.32);
  }
  // jamb saints on leafy brackets under canopies; they turn their heads when you pass
  const SAINTS = [
    { x: -3.2, attr: 'key', cape: C.paint.blue, face: { ...FACES[0], crown: 0, hairColor: '#B98F72' } },
    { x: -2.52, attr: 'model', cape: C.paint.rose, robe: C.pale, face: { hair: 1, hairColor: '#A9735A', ears: 0, crown: C.gold, smile: 0.5, lid: 0.5, nose: 0.12, cheek: 0.08 } },
    { x: 2.52, attr: 'rope', cape: C.paint.ochre, face: { hair: 1, beard: 1, hairColor: '#8F5F48', smile: 0.6, lid: 0.25, brow: 0.07, frown: 0.2 } },
    { x: 3.2, attr: 'book', cape: C.paint.green, face: { ...FACES[5], cap: 0, beard: 1, hairColor: '#97848E', ears: 'human' } },
  ];
  const HALO = halo();
  SAINTS.forEach(({ x, attr, cape, robe, face }, i) => {
    put(bracket, x, 1.2, 0.17); ledge(x - 0.22, x + 0.22, 1.2, 0.45);
    const s = saint({ seed: i + 1, attr, cape, robe }), q = 1.02; put(s.geo, x, 1.27, 0.24, { s: q });
    put(HALO, x + s.neck[0] * q, 1.27 + (s.neck[1] + 0.03) * q, 0.14, { s: 0.95 });
    watcher(head({ lid: 0.42, ...face, detail: 7 }), x + s.neck[0] * q, 1.27 + s.neck[1] * q, 0.24 + s.neck[2], { s: 0.35, rx: 0.06, ry: -Math.sign(x) * 0.25 });
    put(canopy, x, 3.18, 0.2); ledge(x - 0.26, x + 0.26, 3.18, 0.48);
    k.solidBox(x - 0.25, x + 0.25, 1.0, 3.18, 0.42);
  });
  // wimperg: the crocketed gable over the portal
  {
    const rake = [[-3.3, 5.1], [0, 7.6], [3.3, 5.1]];
    put(stone(sweep(rake, [[-0.2, 0], [-0.2, 0.14], [-0.13, 0.2], [-0.1, 0.3], [-0.03, 0.3], [0.0, 0.4], [0.1, 0.45], [0.13, 0.4], [0.13, 0]]), C.dark, { growth: C.moss, amount: 0.12 }));
    for (const s of [-1, 1]) {
      k.hold(s * 3.3, 5.24, 0, 7.74, 0.45, 'stone');
      for (let t = 0.13; t < 0.95; t += 0.155) addCrocket(s * 3.3 * (1 - t) + s * 0.1, 5.1 + 2.5 * t + 0.22, 0.28, 0.85, -s * 0.65);
      put(faces[s > 0 ? 1 : 7], s * 3.42, 4.95, 0.24, { s: 0.46, ry: -s * 0.3 });
      const f = foil(s * 2.5, 5.08, 0.28, 3, 0, 7); put(tint(new THREE.ShapeGeometry(shapeOf(f)), '#C3A2A8'), 0, 0, 0.015); put(stone(sweep(f, roll(0.045), { closed: true }), C.pale));
      // corbels flanking the finial, a step up toward the string course
      const x = s * 0.75;
      put(stone(block(0.32, 0.1, 0.32, { bevel: 0.025, wear: 0.01 }), C.dark), x, 9.15, 0.14); put(faces[s > 0 ? 4 : 2], x, 8.97, 0.12, { s: 0.34 });
      ledge(x - 0.13, x + 0.13, 9.2, 0.3); k.solidBox(x - 0.16, x + 0.16, 9.04, 9.2, 0.3);
    }
    put(finial, 0, 7.72, 0.3, { s: 1.0 });
    k.ledge(-0.12, 0.12, 8.5, 0.46, 'stone');
    k.solidBox(-3.3, 3.3, 5.0, 7.7, 0.35);
  }

  // =========================================================
  // NAVE FRONT (2–10): buttresses, lancets, gargoyles
  // =========================================================
  const drips = [];
  [[-4.3, 0], [4.3, 1], [-7.15, 2], [7.15, 3]].forEach(([x, i]) => {
    const w = abs(x) > 7 ? 0.8 : 0.9, top = buttress(x, w, [[4.6, 0.85, 0.6], [8.4, 0.6, 0.38], [EAVE - 0.4, 0.38]]);
    course(x - w / 2 - 0.05, x + w / 2 + 0.05, top, [[0.38, -0.2], [0.44, -0.16], [0.47, -0.06], [0.47, 0], [0.3, 0.03]]);
    pinnacle(x, top, 0.2, 2.4, 0.4);
    const g = gargoyle(BEASTS[i]), gy = 8.02;
    put(stone(turned([[0.02, -0.5], [0.09, -0.44], [0.12, -0.34], [0.24, -0.22], [0.27, -0.12], [0.27, -0.08], [0, -0.06]], 8, 0.4).rotateY(PI / 8), C.dark), x, gy - 0.06, 0.62);
    put(g.geo, x, gy, 0.52, { s: 0.86 }); watcher(g.head, x, gy + g.neck[1] * 0.86, 0.52 + g.neck[2] * 0.86, { s: 0.86, ry: x > 0 ? -0.3 : 0.3, rx: 0.1, far: 4 });
    k.ledge(x - 0.1, x + 0.1, gy + 0.15, 0.95, 'stone');
    drips.push(V(x, gy + 0.02, 1.62));
  });
  for (const s of [-1, 1]) { lancet(s * 5.75, 3.0, 1.05, 4.2, 7 + s); lancet(s * 2.95, 8.2, 0.7, 0.75, 9 + s); }
  // plinth course, dado course, string course under the gallery
  for (const s of [-1, 1]) {
    const span = (a, b) => s > 0 ? [a, b] : [-b, -a];
    course(...span(3.4, W), 0.95, [[0.1, -0.95], [0.1, -0.24], [0.2, -0.16], [0.2, 0], [0.02, 0.06]]); ledge(...span(3.95, W - 0.05), 0.95, 0.2); k.solidBox(...span(3.9, W), 0.72, 0.95, 0.2);
    course(...span(4.75, 6.75), 1.98, [[0, -0.16], [0.09, -0.12], [0.15, -0.05], [0.15, 0], [0, 0.03]]); ledge(...span(4.8, 6.7), 1.98, 0.15);
  }
  course(-W, W, 9.95, [[0, -0.36], [0.06, -0.33], [0.06, -0.24], [0.1, -0.2], [0.16, -0.1], [0.22, -0.07], [0.22, 0], [0, 0.04]], C.dark, { growth: C.moss, amount: 0.25 }); ledge(-W + 0.1, W - 0.1, 9.95, 0.22); k.solidBox(-W, W, 9.75, 9.95, 0.22);
  for (let x = -7.2; x < 7.3; x += 0.48) if (abs(abs(x) - 4.3) > 0.5) put(L2, x, 9.62, 0.07, { s: 0.17, rx: 0.2, rz: PI });

  // =========================================================
  // GALLERY (checkpoint) + ROSE WINDOW (10.5–17)
  // =========================================================
  course(-3.9, 3.9, GY, [[0, -0.34], [0.36, -0.32], [0.42, -0.27], [0.5, -0.22], [0.56, -0.18], [0.6, -0.15], [0.6, 0], [0, 0.01]], C.dark, { growth: undefined }); k.solidBox(-3.9, 3.9, GY - 0.2, GY, 0.6);
  for (let i = 0; i < 6; i++) {
    const x = -3.25 + i * 1.3;
    put(stone(turned([[0.03, -0.42], [0.07, -0.38], [0.16, -0.06], [0.19, -0.02], [0.19, 0]], 8, 0.4).rotateY(PI / 8), C.dark), x, GY - 0.3, 0.1);
    watcher(faces[[0, 1, 5, 3, 6, 7][i]], x, GY - 0.5, 0.2, { s: 0.42, rx: 0.25, amp: 0.45, far: 2.6 }); k.hold(x, GY - 0.6, x, GY - 0.33, 0.36, 'stone');
  }
  ledge(-3.85, 3.85, GY, 0.6, 'stone', { cp: 1 });
  {
    const post = join([stone(block(0.24, 0.98, 0.24, { bevel: 0.025, wear: 0.01 }), C.pale).translate(0, 0.49, 0), stone(ball(0, 0.62, 0.12, 0.065, 0.065, 0.03, 2), C.dark)]);
    for (const x of [-3.78, -1.95, 0, 1.95, 3.78]) put(post, x, GY, 0.48);
    for (const [a, b] of [[-3.66, -2.07], [-1.83, -0.12], [0.12, 1.83], [2.07, 3.66]]) {
      const n = 5, w = (b - a) / n, H = [];
      for (let i = 0; i < n; i++) H.push(opening(a + w * (i + 0.5), GY + 0.59, w * 0.68, 0.03, 6));
      put(stone(plate([[a, GY + 0.55], [b, GY + 0.55], [b, GY + 0.93], [a, GY + 0.93]], 0.1, { bevel: 0.01, holes: H }), C.stone), 0, 0, 0.5);
      for (let i = 0; i < n + 1; i++) put(stone(turned([[0.055, 0], [0.055, 0.06], [0.03, 0.1], [0.045, 0.24], [0.028, 0.4], [0.03, 0.46], [0.055, 0.52], [0.055, 0.57]], 9), C.pale), a + clamp(w * i, 0.05, b - a - 0.05), GY, 0.5);
    }
    put(stone(moulding([[-0.02, -0.12], [0.02, -0.1], [0.1, -0.06], [0.1, -0.01], [0.07, 0.02], [-0.1, 0.02], [-0.12, -0.02], [-0.12, -0.06], [-0.05, -0.1]], 7.86, { depth: 0.1, wear: 0.008 }), C.pale), 0, GY + 0.99, 0.5);
  }
  ledge(-3.85, 3.85, GY + 1.0, 0.58, 'stone', { cp: 1 });
  {
    const gl = new THREE.Mesh(new THREE.CircleGeometry(RR, 64), glassMat(roseGlass(), 9, 9)); gl.position.set(0, RY, -0.2); root.add(gl);
    put(stone(sweep(circle(0, RY, RR, 72), [[-0.09, -0.25], [-0.09, -0.02], [-0.04, 0.07], [0.03, 0.09], [0.06, 0.05], [0.17, 0.05], [0.19, 0.18], [0.24, 0.25], [0.31, 0.27], [0.36, 0.2], [0.37, 0]], { closed: true }), C.pale));
    for (let i = 0; i < 24; i++) { const a = (i + 0.5) / 24 * TAU, r = RR + 0.115; put(leafy(ball(0, 0, 0, 0.06, 0.06, 0.045, 1), i % 2 ? C.pale : C.paint.ochre), r * sin(a), RY + r * cos(a), 0.06); }
    const bar = (path, r, z = 0.02, closed) => put(stone(sweep(path, roll(r), { closed }), C.stone), 0, 0, z), P = (r, a) => [r * cos(a), RY + r * sin(a)];
    bar(circle(0, RY, 0.75, 36), 0.075, 0.03, true); bar(foil(0, RY, 0.63, 6, 0, 6), 0.035, 0, true); bar(circle(0, RY, 0.27, 20), 0.03, 0.02, true);
    // twelve colonnettes as spokes, arches between their heads, foils in the spandrels
    const spoke = stone(turned([[0.07, 0], [0.07, 0.05], [0.045, 0.1], [0.045, 0.66], [0.075, 0.7], [0.045, 0.74], [0.05, 0.78], [0.085, 0.86], [0.085, 0.92], [0.03, 0.94], [0.03, 1.5]], 10), C.pale);
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * TAU, m = a + TAU / 24, b = a + TAU / 12;
      put(spoke, ...P(0.8, a), 0.09, { rz: a - PI / 2 });
      const arc = Array.from({ length: 9 }, (_, j) => { const t = j / 8, q = a + (b - a) * t; return P(1.7 + 0.42 * (1 - abs(2 * t - 1) ** 1.8), q); }).reverse();
      bar(arc, 0.042, 0.04); bar(circle(...P(2.13, a), 0.11, 14), 0.028, 0.03, true);
      bar(circle(...P(1.5, m), 0.27, 18), 0.022, -0.06, true);
      k.hold(...P(0.8, a), ...P(RR - 0.1, a), 0.16, 'stone');
    }
    for (let i = 0; i < 20; i++) { const a0 = i / 20 * TAU, a1 = (i + 1) / 20 * TAU, r = RR + 0.3; k.hold(r * cos(a0), RY + r * sin(a0), r * cos(a1), RY + r * sin(a1), 0.28, 'stone'); }
    k.solidCap(-0.01, RY, 0.01, RY, RR + 0.35, -0.05);
  }
  // four kings in the arcades beside the rose; one niche is lent to a nest
  const KINGS = [['key', C.paint.plum, 0, C.gold], ['book', C.paint.green, 7, C.paint.ochre], ['model', C.paint.blue, 2, C.gold], ['rope', C.paint.rose, 4, C.gold]];
  BAYS.forEach((x, i) => {
    const [attr, cape, f, crown] = KINGS[i], o = opening(x, 11.2, 0.76, 0.85, 7);
    put(stone(sweep(pointed(x, 12.05, 0.76, 7), [[-0.06, -0.24], [-0.05, 0], [0, 0.06], [0.06, 0.08], [0.1, 0.03], [0.11, 0]]), C.pale));
    for (const s of [-1, 1]) { put(stone(turned([[0.075, 0], [0.075, 0.05], [0.045, 0.09], [0.04, 0.64]], 10), C.stone), x + s * 0.44, 11.2, 0.05); put(capital(0.045, 0.2), x + s * 0.44, 11.84, 0.05); }
    const s = saint({ seed: i + 5, attr, cape, nu: 14, seg: 28 }), q = 0.7; put(s.geo, x, 11.27, -0.05, { s: q });
    watcher(head({ ...FACES[f], cap: 0, leaves: 0, ears: 0, muzzle: 0, tongue: 0, hair: 1, beard: i % 2 ? 1 : i === 0 ? 1 : 0, hairColor: ['#A9907E', '#8D6A5A', '#B78A5E', '#7F6A78'][i], crown, detail: 5 }), x + s.neck[0] * q, 11.27 + s.neck[1] * q, -0.04, { s: 0.23, far: 3 });
  });
  for (const s of [-1, 1]) { const [a, b] = s > 0 ? [4.78, 6.72] : [-6.72, -4.78]; course(a, b, 11.2, [[0, -0.18], [0.08, -0.15], [0.14, -0.08], [0.2, -0.05], [0.2, 0], [0, 0.02]]); ledge(a + 0.05, b - 0.05, 11.2, 0.2); }

  // =========================================================
  // GABLE (13–20): coping slopes with crockets, an owl in the vent
  // =========================================================
  for (const s of [-1, 1]) {
    const [a, b] = s > 0 ? [TOWER + 0.3, W + 0.2] : [-W - 0.2, -TOWER - 0.3];
    course(a, b, EAVE, [[0, -0.26], [0.08, -0.22], [0.12, -0.14], [0.24, -0.1], [0.3, -0.06], [0.3, 0], [0, 0.03]], C.dark, { growth: C.moss, amount: 0.3 }); ledge(max(a, -W), min(b, W), EAVE, 0.3); k.solidBox(a, b, EAVE - 0.2, EAVE, 0.3);
    const p = [s * (W + 0.1), EAVE], q = [s * TOWER, GTOP];
    put(stone(sweep(s < 0 ? [p, q] : [q, p], [[-0.16, 0], [-0.16, 0.1], [-0.08, 0.16], [-0.02, 0.2], [0.02, 0.28], [0.18, 0.31], [0.25, 0.27], [0.27, 0.1], [0.27, -0.9]]), C.dark, { growth: C.moss, amount: 0.15 }));
    k.hold(p[0], p[1] + 0.3, q[0], q[1] + 0.3, 0.3, 'stone');
    for (let t = 0.1; t < 0.95; t += 0.14) addCrocket(lerp(p[0], q[0], t) + s * 0.05, lerp(p[1], q[1], t) + 0.42, 0.2, 0.9, -s * 0.72);
    k.solidCap(p[0], p[1], q[0], q[1], 0.25, 0.1);
    put(faces[s > 0 ? 6 : 3], s * (W + 0.12), EAVE + 0.2, 0.2, { s: 0.55, ry: -s * 0.35 });
    put(stone(sweep(circle(s * 4.95, 14.15, 0.36, 28), [[-0.04, -0.2], [-0.03, 0.02], [0.02, 0.07], [0.07, 0.06], [0.09, 0]], { closed: true }), C.pale));
  }

  // =========================================================
  // TOWER (17–31): clock with moving hands, belfry, bells
  // =========================================================
  const quoin = once((i, c) => weather(block(0.5, 0.5, 0.6, { bevel: 0.04, wear: 0.014, cell: 0.22, seed: i + 3 }), c, { blotch: 0.04, growth: C.moss, amount: i === 2 ? 0.15 : 0, seed: i }));
  for (const s of [-1, 1]) {
    const x = s * (TOWER + 0.05);
    for (let y = EAVE + 4.5, i = 0; y < TTOP - 0.5; y += 1.25, i++) {
      const flush = i < 3, d = 0.32 - i * 0.012, h = 0.5 + 0.08 * noise(i * 3.3, s);
      const Q = j => quoin((i * 5 + j + s + 1) % 4, ['#fff', '#FFF3E6', '#F6E6E6'][(i * 2 + j) % 3]);
      wall(Q(0), x, y + h / 2, d - 0.3, { sy: h * 2 }); wall(Q(1), x - s * 0.01, y + (h + (flush ? 1.25 : 1)) / 2, d - 0.305, { sx: flush ? 1 : 0.94, sy: ((flush ? 1.25 : 0.99) - h) * 2 });
      slab(x - 0.24, x + 0.24, y, y + 1.25, -0.9, -0.2);
      if (flush) { k.solidBox(x - 0.25, x + 0.25, y, y + 1.25, d); continue; }
      put(stone(block(0.42, 0.27, 0.6, { bevel: 0.02 }), C.dark), x, y + 1.12, -0.14);
      k.solidBox(x - 0.25, x + 0.25, y, y + 1, d); k.solidBox(x - 0.27, x + 0.27, y + 1, y + 1.25, 0.18);
      ledge(x - 0.22, x + 0.22, y + 1.0, d - 0.01);
    }
  }
  course(-GX + 0.1, GX - 0.1, TBASE + 0.22, [[0, -0.34], [0.08, -0.3], [0.16, -0.18], [0.3, -0.12], [0.36, -0.08], [0.36, 0], [0, 0.05]], C.dark, { growth: C.moss, amount: 0.3 }); ledge(-GX, GX, TBASE + 0.22, 0.36, 'stone', { cp: 2 }); k.solidBox(-GX + 0.1, GX - 0.1, TBASE - 0.05, TBASE + 0.22, 0.36);
  // the sundial below the clock: smooth plaster, and three carved bosses to cross it by
  {
    const { x0, x1, y0, y1, sun, moon, star } = DIAL, fm = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, y1 - y0), toon('#fff', { map: dialFresco() }));
    fm.position.set(0, (y0 + y1) / 2, 0.015); fm.receiveShadow = true; root.add(fm);
    const disc = (R, c, z = 0.15) => stone(turned([[R * 0.94, 0], [R, z * 0.3], [R, z * 0.86], [R * 0.95, z * 0.97], [R * 0.86, z], [0, z]], 28).rotateX(PI / 2), c);
    const boss = ([x, y], R, geos, o = {}) => { put(join(geos), x, y - R, 0.01); k.ledge(x - R * 0.7, x + R * 0.7, y, 0.15, 'stone', o); k.solidCap(x, y - R - 0.01, x, y - R + 0.01, R * 0.8, 0.06); };
    boss(sun, 0.2, [tint(disc(0.2, C.gold), C.gold), place(head({ ears: 0, color: C.gold, sx: 0.5, sy: 0.5, sz: 0.25, smile: 0.7, wide: 0.34, nose: 0.1, lid: 0.5, cheek: 0.1, detail: 6 }), 0, 0, 0.13, { s: 0.3 })]);
    boss(moon, 0.19, [disc(0.19, C.pale), tint(place(plate([...Array.from({ length: 13 }, (_, i) => { const a = 0.7 + i / 12 * (TAU - 1.4); return [0.105 * cos(a), 0.105 * sin(a)]; }), ...Array.from({ length: 9 }, (_, i) => { const a = TAU - 1.15 - i / 8 * (TAU - 2.3); return [0.045 + 0.075 * cos(a), 0.075 * sin(a)]; })], 0.04, { bevel: 0.006 }), 0, 0, 0.14), '#C9BFE6')]);
    boss(star, 0.165, [disc(0.165, C.pale), tint(place(plate(Array.from({ length: 10 }, (_, i) => { const a = i / 10 * TAU, q = i % 2 ? 0.04 : 0.095; return [q * sin(a), q * cos(a)]; }), 0.04, { bevel: 0.006 }), 0, 0, 0.14), C.paint.rose)]);
  }
  // the clock: hours in gold on cream, the night sky inside, four winds in the corners
  const CX = 0, CY = 22, CRAD = 0.85, CF = 1.2, SILL = CY - CF;
  {
    const face = canvasTex(1024, 1024, g => {
      g.translate(512, 512);
      const disc = (r, c) => { g.beginPath(); g.arc(0, 0, r, 0, 7); g.fillStyle = c; g.fill(); }, ring = (r, w, c) => { g.beginPath(); g.arc(0, 0, r, 0, 7); g.lineWidth = w; g.strokeStyle = c; g.stroke(); };
      disc(512, '#F7ECD6'); ring(492, 14, C.gold);
      for (let i = 0; i < 60; i++) { g.save(); g.rotate(i / 60 * TAU); g.fillStyle = i % 5 ? '#8A6E88' : LEAD; g.fillRect(-3 - (i % 5 ? 0 : 3), -480, i % 5 ? 6 : 12, 26); g.restore(); }
      disc(300, '#33408F'); disc(300 * 0.985, '#3C4CA8'); ring(300, 16, C.gold); ring(322, 5, LEAD);
      const r = rng(5);
      for (let i = 0; i < 26; i++) { const a = r() * TAU, q = 90 + r() * 180, s = 5 + r() * 12; g.save(); g.translate(q * cos(a), q * sin(a)); g.rotate(a); g.fillStyle = i % 3 ? '#FFE9A6' : '#A9C0FF'; g.beginPath(); for (let j = 0; j < 8; j++) { const b = j / 8 * TAU, e = j % 2 ? s * 0.35 : s; g.lineTo(e * cos(b), e * sin(b)); } g.fill(); g.restore(); }
      g.fillStyle = '#FFF3C9'; g.beginPath(); g.arc(-150, 110, 52, 0.4, TAU - 0.9); g.arc(-128, 96, 44, TAU - 1.1, 0.7, true); g.fill();
      g.fillStyle = LEAD; g.textAlign = 'center'; g.textBaseline = 'middle';
      ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'].forEach((n, i) => { g.save(); g.rotate(i / 12 * TAU); g.translate(0, -388); g.font = `${n.length > 2 ? 76 : 98}px ${FONT}`; g.fillText(n, 0, 0); g.restore(); });
    });
    const fm = new THREE.Mesh(new THREE.CircleGeometry(CRAD, 64), toon('#fff', { map: face })); fm.position.set(CX, CY, 0.1); fm.receiveShadow = true; root.add(fm);
    put(tint(sweep(circle(CX, CY, CRAD, 64), [[-0.05, 0.08], [-0.03, 0.17], [0.03, 0.21], [0.08, 0.17], [0.1, 0.1], [0.12, 0]], { closed: true }), C.gold));
    put(stone(sweep(circle(CX, CY, CRAD + 0.12, 64), [[-0.02, 0], [-0.02, 0.09], [0.05, 0.09], [0.08, 0.17], [0.13, 0.2], [0.16, 0.15], [0.17, 0]], { closed: true }), C.pale));
    course(-CF - 0.12, CF + 0.12, SILL, [[0, -0.26], [0.1, -0.22], [0.16, -0.1], [0.28, -0.07], [0.28, 0], [0, 0.03]], C.dark, { amount: 0.05 }); ledge(-CF - 0.06, CF + 0.06, SILL, 0.28); k.solidBox(-CF - 0.1, CF + 0.1, SILL - 0.16, SILL, 0.28);
    for (let i = 0; i < 36; i++) { const a = i / 36 * TAU; put(tint(ball(0, 0, 0, 0.026, 0.026, 0.026, 1), C.gold), (CRAD + 0.135) * sin(a), CY + (CRAD + 0.135) * cos(a), 0.1); }
    put(stone(sweep([[-CF, SILL], [-CF, CY + CF], [CF, CY + CF], [CF, SILL]], [[-0.05, 0], [-0.05, 0.05], [0.02, 0.1], [0.08, 0.1], [0.1, 0]], { closed: true }), C.dark));
    for (const [sx, sy, i] of [[-1, 1, 1], [1, 1, 0], [-1, -1, 2], [1, -1, 1]]) put(cherub[i], sx * 1.02, CY + sy * 1.02, 0.12, { s: 0.3, rz: sx * sy * (sy > 0 ? -0.5 : 0.5) });
    for (const x of [-CF, CF]) for (const y of [21.4, 22.1, 22.8]) impost(x, y, 0.36);
    k.solidCap(CX, CY - 0.01, CX, CY + 0.01, CRAD + 0.15, -0.05);
    for (let i = 0; i < 12; i++) if (i < 4 || i > 8) { const a = i / 12 * TAU, b = (i + 1) / 12 * TAU, r = CRAD + 0.25; k.hold(CX + sin(a) * r, CY + cos(a) * r, CX + sin(b) * r, CY + cos(b) * r, 0.2, 'metal'); }
    // the hands are rideable: one lap every 40 s for the minute hand
    const hand = (len, wid, period, z, tip) => {
      const mv = k.mover(CX, CY, t => -t * TAU / period), g = plate([[-wid * 0.5, -0.3], [wid * 0.5, -0.3], [wid * 0.42, 0], [wid * 0.36, len - 0.3], [wid * 1.5, len - 0.16], [0, len + 0.12], [-wid * 1.5, len - 0.16], [-wid * 0.36, len - 0.3], [-wid * 0.42, 0]], 0.05, { bevel: 0.012 });
      const m = k.mesh(join([tint(g, '#2B2440'), tip]), mat, mv.group); m.position.z = z;
      k.hold(CX, CY + 0.15, CX, CY + len, z + 0.06, 'metal', { mover: mv });
    };
    hand(0.74, 0.08, 40, 0.24, tint(ball(0, -0.3, 0, 0.07, 0.07, 0.04, 2), C.gold));
    hand(0.5, 0.11, 480, 0.18, tint(plate(Array.from({ length: 16 }, (_, i) => { const a = i / 16 * TAU, q = i % 2 ? 0.06 : 0.11; return [q * sin(a), -0.26 + q * cos(a)]; }), 0.04, { bevel: 0.008 }), C.gold));
    put(head({ ears: 0, color: C.gold, sx: 0.5, sy: 0.5, sz: 0.25, smile: 0.7, wide: 0.34, nose: 0.1, lid: 0.55, cheek: 0.1, detail: 6 }), CX, CY, 0.28, { s: 0.17 });
  }
  // belfry: louvred openings, the bells swinging behind them
  course(-TOWER + 0.1, TOWER - 0.1, BY, [[0, -0.36], [0.1, -0.32], [0.18, -0.2], [0.34, -0.14], [0.4, -0.09], [0.4, 0], [0, 0.02]], C.dark, { growth: C.moss, amount: 0.25 }); k.solidBox(-TOWER + 0.1, TOWER - 0.1, BY - 0.22, BY, 0.4);
  ledge(-TOWER + 0.15, TOWER - 0.15, BY, 0.4, 'stone', { cp: 3 });
  const bells = [];
  {
    const glow = canvasTex(64, 256, (g, w, h) => { const q = g.createLinearGradient(0, h, 0, 0); q.addColorStop(0, '#F2A24E'); q.addColorStop(0.35, '#B0607A'); q.addColorStop(0.8, '#4B2F66'); q.addColorStop(1, '#2E2150'); g.fillStyle = q; g.fillRect(0, 0, w, h); });
    const back = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 5.6), new THREE.MeshBasicMaterial({ map: glow })); back.position.set(0, BY + 2.6, -2.2); root.add(back);
    for (const y of [BY + 1.3, BY + 3.75]) put(weather(block(4.4, 0.22, 0.22, { bevel: 0.03 }), C.woodDark), 0, y, -1.75);
    const bellGeo = join([tint(turned([[0.5, -0.95], [0.53, -0.9], [0.5, -0.8], [0.4, -0.66], [0.33, -0.45], [0.31, -0.25], [0.3, -0.16], [0.24, -0.07], [0.1, -0.03], [0.1, 0.05], [0, 0.06]], 26), C.bronze), ...[-0.72, -0.36, -0.3].map(y => tint(sweep(circle(0, 0, y < -0.5 ? 0.43 : 0.325, 26), roll(0.015), { closed: true }).rotateX(-PI / 2).translate(0, y, 0), C.gold)), tint(tube([[0, -0.3, 0], [0, -0.7, 0], [0, -0.98, 0]], t => 0.02 + 0.05 * smooth(t, 0.6, 0.9), { seg: 8 }), C.iron), weather(block(0.95, 0.24, 0.2, { bevel: 0.04 }), C.wood).translate(0, 0.12, 0)]);
    const louvre = once(i => weather(block(1.32, 0.05, 0.27, { bevel: 0.014, wear: 0.012, cell: 0.14, seed: i * 3 + 1 }), [C.wood, '#99623B', '#A06A42'][i], { blotch: 0.1, size: 0.2 }));
    for (const s of [-1, 1]) {
      const cx = s * 1.15, w = 1.35, ap = pointed(cx, BY + 3.6, w, 8);
      put(stone(sweep(opening(cx, BY, w, 3.6, 8), [[-0.09, -0.6], [-0.08, -0.04], [-0.02, 0.02], [0.03, 0.12], [0.09, 0.15], [0.13, 0.06], [0.14, 0]]), C.pale));
      const hood = pointed(cx, BY + 3.6, w + 0.3, 8); put(stone(sweep(hood, [[-0.02, 0], [-0.02, 0.12], [0.03, 0.2], [0.08, 0.2], [0.1, 0]]), C.dark, { growth: C.moss, amount: 0.15 }));
      archHolds(ap.map(([x, y]) => [x, y + 0.16]), 0.19); put(finial, cx, BY + 3.6 + 1.52, 0.12, { s: 0.36 });
      for (const q of [-1, 1]) put(stone(sweep(pointed(cx + q * w / 4, BY + 3.55, w / 2 - 0.03, 5), roll(0.035)), C.stone), 0, 0, -0.03);
      put(stone(sweep(foil(cx, BY + 4.2, 0.24, 4, 0, 6), roll(0.035), { closed: true }), C.stone), 0, 0, -0.03);
      for (let y = BY + 0.45, i = 0; y < BY + 3.6; y += 0.42, i++) {
        put(louvre((i * 2 + (s > 0 ? 1 : 0)) % 3), cx, y, 0.03, { rx: 0.62, rz: 0.02 * noise(i * 2.7, s * 3) });
        k.ledge(cx - w / 2 + 0.08, cx + w / 2 - 0.08, y - 0.06, 0.18, 'wood');
      }
      const b = prop(mesh(bellGeo, mat, cx, BY + 3.0, -1.0)); b.scale.setScalar(s > 0 ? 1 : 0.86); bells.push(b);
    }
    // the pier between: a cluster of shafts, and a small trumpeter on top
    for (const [x, z, r] of [[-0.15, 0.03, 0.05], [0.15, 0.03, 0.05], [0, 0.09, 0.075]]) { put(stone(turned([[r * 2, 0], [r * 2, 0.1], [r * 1.3, 0.16], [r, 0.24], [r, 1.75], [r * 1.5, 1.8], [r, 1.86], [r, 3.3]], 12), C.stone), x, BY, z); put(capital(r, 0.3), x, BY + 3.3, z); }
    const t = saint({ seed: 3, attr: 'book', cape: C.paint.rose, nu: 12, seg: 24 }); put(t.geo, 0, BY + 3.68, 0.1, { s: 0.6 }); watcher(head({ ...FACES[7], color: C.pale, hairColor: C.paint.ochre, detail: 6 }), t.neck[0] * 0.6, BY + 3.68 + t.neck[1] * 0.6, 0.12, { s: 0.19 });
    // a length of bell rope that got out over the sill: it jumps when the bell rings
    const mv = k.mover(2.02, BY - 0.02, t => { const p = bellAt(t); return 0.05 * sin(t * 1.1) + 0.22 * Math.exp(-p * 0.6) * sin(p * 5); });
    const rope = Array.from({ length: 12 }, (_, i) => tint(tube([[0.02 * sin(i * 2.2), -i * 0.16, 0.45], [0.02 * sin(i * 2.2 + 2.2), -(i + 1) * 0.16 - 0.01, 0.45]], i > 5 && i < 10 ? 0.052 : 0.026, { seg: 7 }), i > 5 && i < 10 ? ['#D9574F', '#F6F2EA', '#4F69C9'][i % 3] : '#D9B98A'));
    k.mesh(join([...rope, tint(ball(0, -1.98, 0.45, 0.06, 0.06, 0.06, 2), '#D9B98A'), tint(tube([[0, 0, 0.45], [0, 0.07, 0.36], [0, 0.05, 0.05], [0, -0.1, -0.3]], 0.026, { seg: 7 }), '#D9B98A')]), mat, mv.group);
    k.hold(2.02, BY - 0.3, 2.02, BY - 1.95, 0.5, 'wood', { mover: mv });
  }
  // tower top: quatrefoil band, heads carrying the cornice, corner pinnacles
  for (const f of QUATRE) put(stone(sweep(f, [[-0.05, -0.2], [-0.04, 0.03], [0.03, 0.08], [0.08, 0.06], [0.1, 0]], { closed: true }), C.pale));
  for (let x = -TOWER + 0.25, i = 0; x < TOWER; x += 0.52, i++) { put(faces[(i * 3 + 1) % 8], x, TTOP - 0.52, 0.1, { s: 0.28, rx: 0.2 }); if (x + 0.3 < TOWER) put(stone(sweep(pointed(x + 0.26, TTOP - 0.62, 0.34, 4), [[-0.03, 0], [-0.03, 0.07], [0.05, 0.07], [0.05, 0]]), C.pale)); }
  course(-TOWER - 0.3, TOWER + 0.3, TTOP, [[0, -0.36], [0.16, -0.34], [0.2, -0.28], [0.34, -0.2], [0.38, -0.14], [0.45, -0.12], [0.45, 0], [0, 0.02]], C.dark, { growth: C.moss, amount: 0.25 }); k.solidBox(-TOWER - 0.3, TOWER + 0.3, TTOP - 0.3, TTOP, 0.45);
  ledge(-TOWER - 0.25, TOWER + 0.25, TTOP, 0.45, 'stone', { cp: 4 });
  for (const s of [-1, 1]) pinnacle(s * (TOWER + 0.05), TTOP, 0.15, 2.2, 0.46);

  // =========================================================
  // SPIRE (31–41): octagonal, sheared so its front face stays climbable
  // =========================================================
  const SR = 2.25, SH = SPIRE - TTOP, under = new THREE.ConeGeometry(SR - 0.03, SH, 8).rotateY(PI / 8).translate(0, SH / 2, 0).applyMatrix4(new THREE.Matrix4().makeShear(0, 0, 0, SR * 0.92 / SH, 0, 0));
  mesh(under, toon(C.slateDark), 0, TTOP, -SR * 0.92);
  const edgeX = y => sin(PI / 8) * SR * (1 - (y - TTOP) / SH), apo = cos(PI / 8);
  for (const f of [-2, -1, 0, 1, 2]) {
    const a = f * PI / 4, n = V(sin(a), 0, cos(a)), u = V(cos(a), 0, -sin(a));
    carved.push(slateRows((x, y, o) => { const R = SR * (1 - (y - TTOP) / SH) * apo + o; return [n.x * R + u.x * x, y, n.z * R + u.z * x + SR * 0.92 * (y - TTOP) / SH - SR * 0.92]; }, 27, TTOP, SPIRE - 0.05, edgeX, slateTone));
  }
  for (const s of [-1, 1]) {
    put(tint(tube([[s * edgeX(TTOP), TTOP, 0.0], [s * edgeX((TTOP + SPIRE) / 2), (TTOP + SPIRE) / 2, 0.02], [0, SPIRE, 0.02]], t => 0.075 - 0.035 * t, { seg: 8, rings: 24 }), C.lead));
    for (let y = 36.5 + (s > 0 ? 0.36 : 0); y < SPIRE - 0.7; y += 0.72) { const x = s * (edgeX(y) + 0.05), q = 0.92 - 0.2 * (y - TTOP) / SH; addCrocket(x, y, 0.06, q, -s * 1.15, { lead: true }); k.ledge(x - 0.1, x + 0.1, y + 0.09, 0.14, 'stone'); }
  }
  // most of the lower crockets have weathered off; what is left is a slater's step, one that leads nowhere, the gilded one, and a foothold under the lucarne
  for (const [x, y, q, c] of [[-0.68, 32.64, 1, 0], [0.8, 32.9, 1.1, 1], [0.76, 34.29, 0.95, 0]]) {
    if (c) put(tint(place(crocket, 0, 0, 0, { s: q, rz: -1.15 }), C.gold), x, y, 0.06); else addCrocket(x, y, 0.06, q, -Math.sign(x) * 1.15, { lead: true });
    k.ledge(x - 0.1, x + 0.1, y + 0.09, 0.14, 'stone');
  }
  for (const [s, y] of [[-1, 31.8], [-1, 33.6], [-1, 34.4], [1, 31.6], [1, 32.25], [1, 34.3]]) put(tint(ball(0, 0, 0, 0.055, 0.045, 0.035, 2), C.shade), s * (edgeX(y) + 0.02), y, 0.05);
  {
    const [x, y] = [-0.22, 32.32], step = [weather(block(0.36, 0.055, 0.15, { bevel: 0.012, wear: 0.01, cell: 0.08, seed: 5 }), C.wood).translate(0, -0.028, 0.12)];
    for (const s of [-1, 1]) step.push(tint(tube([[s * 0.12, 0.34, 0.045], [s * 0.12, 0.05, 0.05], [s * 0.12, -0.075, 0.07], [s * 0.12, -0.075, 0.2], [s * 0.12, 0.0, 0.215]], 0.018, { seg: 6 }), C.iron), tint(ball(s * 0.12, 0.32, 0.05, 0.03, 0.03, 0.02, 1), C.iron));
    put(join(step), x, y, 0); k.ledge(x - 0.17, x + 0.17, y, 0.2, 'wood');
  }
  // lucarnes, each with a tenant
  for (const [ly, lw] of [[35, 0.9], [38.1, 0.6]]) {
    const hw = lw / 2 + 0.1, top = ly + lw * 1.3, o = opening(0, ly + 0.07, lw * 0.62, lw * 0.5, 6);
    put(stone(plate([[-hw, ly], [hw, ly], [hw, top], [-hw, top]], 0.3, { bevel: 0.02, holes: [o.slice().reverse()] }), C.pale), 0, 0, 0.08);
    put(tint(new THREE.PlaneGeometry(lw * 0.8, lw * 1.2), '#3A2D55'), 0, ly + lw * 0.62, 0.05); put(stone(sweep(o, roll(0.03)), C.dark), 0, 0, 0.23);
    for (const s of [-1, 1]) put(stone(turned([[0.05, 0], [0.05, 0.05], [0.03, 0.08], [0.028, lw * 1.1], [0.055, lw * 1.18], [0.055, lw * 1.25]], 9), C.stone), s * (hw - 0.05), ly, 0.24);
    course(-hw - 0.05, hw + 0.05, ly, [[0, -0.12], [0.16, -0.1], [0.27, -0.05], [0.27, 0], [0, 0.02]]); course(-hw - 0.05, hw + 0.05, top, [[0, -0.1], [0.2, -0.08], [0.28, -0.04], [0.28, 0], [0, 0.02]]);
    if (lw > 0.7) for (const s of [-1, 1]) for (const y of [0.42, 0.82]) impost(s * (hw - 0.02), ly + y, 0.26, 0.14);
    ledge(-lw / 2 - 0.05, lw / 2 + 0.05, ly, 0.27); ledge(-lw / 2 - 0.05, lw / 2 + 0.05, top, 0.27);
    const g = lw * 0.72; put(stone(plate([[-hw, 0], [hw, 0], [0, g]], 0.2, { bevel: 0.015 }), C.stone), 0, top, 0.06); put(tint(sweep([[-hw - 0.08, top - 0.02], [0, top + g + 0.04], [hw + 0.08, top - 0.02]], [[-0.02, -0.4], [-0.02, 0.2], [0.06, 0.2], [0.06, -0.4]]), C.lead)); put(tint(new THREE.CircleGeometry(g * 0.17, 16), '#3A2D55'), 0, top + g * 0.34, 0.165); put(finial, 0, top + g, 0.08, { s: 0.42 });
  }
  // orb, cross fleury and a very proud rooster
  put(tint(join([turned([[0.05, -0.3], [0.13, -0.26], [0.13, -0.2], [0.06, -0.15], [0.08, -0.08], [0.17, -0.02], [0.22, 0.1], [0.22, 0.2], [0.17, 0.32], [0.08, 0.38], [0.1, 0.42], [0.05, 0.48]], 20), place(sweep(circle(0, 0, 0.225, 24), roll(0.022), { closed: true }).rotateX(-PI / 2), 0, 0.15, 0)]), C.gold), 0, SPIRE, 0.02);
  { const arm = (l, w) => [[-w, 0], [-w * 0.8, l - 0.2], [-w * 2.6, l - 0.13], [-w * 1.5, l - 0.03], [0, l], [w * 1.5, l - 0.03], [w * 2.6, l - 0.13], [w * 0.8, l - 0.2], [w, 0]]; const P = (l, a) => place(plate(arm(l, 0.05), 0.09, { bevel: 0.015 }), 0, SPIRE + 1.4, 0.02, { rz: a }); put(tint(join([P(0.48, 0), P(0.95, PI), place(block(0.94, 0.1, 0.1, { bevel: 0.015 }), 0, SPIRE + 1.4, 0.02), ...[-1, 1].flatMap(s => [ball(s * 0.45, SPIRE + 1.4, 0.02, 0.075, 0.055, 0.06, 2)]), place(sweep(circle(0, 0, 0.17, 24), roll(0.018), { closed: true }), 0, SPIRE + 1.4, 0.04)]), C.gold)); }
  const finish = ledge(-0.45, 0.45, SPIRE + 1.45, 0.08, 'metal', { kind: 'finish' });
  ledge(-0.06, 0.06, SPIRE + 0.4, 0.3, 'metal'); k.hold(0, SPIRE + 0.55, 0, SPIRE + 1.3, 0.1, 'metal');
  const vane = prop(new THREE.Group()); vane.position.set(0, SPIRE + 2.05, 0.02); root.add(vane);
  {
    const body = [[-0.02, 0], [0.12, 0.05], [0.2, 0.17], [0.23, 0.3], [0.33, 0.3], [0.25, 0.37], [0.25, 0.46], [0.19, 0.42], [0.17, 0.5], [0.12, 0.43], [0.07, 0.47], [0.08, 0.38], [0.08, 0.28], [0.0, 0.2], [-0.1, 0.22], [-0.16, 0.36], [-0.27, 0.45], [-0.24, 0.36], [-0.38, 0.4], [-0.31, 0.3], [-0.44, 0.27], [-0.32, 0.2], [-0.4, 0.13], [-0.26, 0.1], [-0.14, 0.03]];
    const g = join([tint(plate(body, 0.05, { bevel: 0.012 }), C.gold), tint(ball(0.19, 0.38, 0, 0.022, 0.022, 0.04, 1), LEAD), tint(place(plate([[-0.55, -0.02], [0.35, -0.02], [0.35, -0.09], [0.55, 0], [0.35, 0.09], [0.35, 0.02], [-0.55, 0.02]], 0.035, { bevel: 0.008 }), 0, -0.05, 0), C.gold), tint(tube([[0, -0.2, 0], [0, -0.1, 0], [0, 0.03, 0]], 0.025, { seg: 6 }), C.gold)]);
    k.mesh(g, mat, vane);
  }

  // a crumbling cornice block and a loose crocketed stone
  for (const [x1, x2, y, z] of [[-2.05, -1.55, 16.9, 0.25], [1.55, 2.05, 27.95, 0.25]]) {
    const h = ledge(x1, x2, y, z, 'stone', { kind: 'loose' }), g = rough(block(x2 - x1 + 0.1, 0.2, z + 0.04, { bevel: 0.03, wear: 0.03, cell: 0.08, seed: y }), { amount: 0.03, size: 0.15 });
    const m = mesh(join([stone(g, '#D9B7A0'), tint(place(block(0.012, 0.21, 0.02), 0.07, 0, z / 2 + 0.012, { rz: 0.5 }), C.shade)]), mat, (x1 + x2) / 2, y - 0.1, z / 2); m.rotation.z = 0.04; k.looseMesh(h, m);
  }

  // ivy: an old stem up the left bay, round the window, along the string course
  {
    const main = [[-6.05, 0.05], [-6.42, 1], [-6.58, 2.2], [-6.45, 3.3], [-6.62, 4.5], [-6.5, 5.6], [-6.6, 6.8], [-6.42, 7.8], [-5.9, 8.65], [-5.35, 9.15], [-5.0, 9.7]].map(([x, y]) => [x, y, 0.07]);
    const arms = [[main[1], [-6.0, 1.35, 0.07], [-5.6, 1.4, 0.07], [-5.2, 1.7, 0.07]], [main[3], [-6.72, 3.9, 0.08], [-6.7, 4.4, 0.07]], [main[8], [-6.5, 8.9, 0.07], [-6.7, 9.35, 0.07]], [main[9], [-5.0, 8.75, 0.07], [-4.85, 8.3, 0.08]], [main[10], [-5.4, 10.15, 0.24], [-6.1, 10.2, 0.22], [-6.6, 10.5, 0.1]]];
    put(weather(tube(main, t => 0.055 - 0.022 * t, { seg: 7, rings: 60, noise: 0.25, rand: rng(3) }), '#7C5A4A', { size: 0.2 })); for (const a of arms) put(weather(tube(a, [0.032, 0.014], { seg: 6 }), '#7C5A4A'));
    for (let i = 0; i < main.length - 1; i++) k.hold(main[i][0], main[i][1], main[i + 1][0], main[i + 1][1], 0.12, 'plastic');
    const leaves = join([ivy(main, { seed: 2, per: 26, size: 0.17, spread: 0.2 }), ...arms.map((a, i) => ivy(a, { seed: i + 5, per: 24, size: 0.15, spread: 0.16 }))]);
    prop(mesh(leaves, paintMat({ side: THREE.DoubleSide })));
    prop(mesh(join([ivy([[7.0, 9.95, 0.1], [6.7, 10.4, 0.1], [6.75, 10.9, 0.1]], { seed: 9, per: 22, size: 0.14 }), ivy([[-2.5, 17.3, 0.3], [-2.0, 17.28, 0.36], [-1.3, 17.2, 0.4], [-1.05, 16.8, 0.4]], { seed: 11, per: 22, size: 0.13, spread: 0.1 }), ivy([[2.3, 23.66, 0.3], [1.8, 23.6, 0.42], [1.6, 23.2, 0.42]], { seed: 12, per: 18, size: 0.12, spread: 0.08 })]), paintMat({ side: THREE.DoubleSide })));
  }
  mesh(join(carved), mat); mesh(join(walls), wallMat);
  { const g = join(iron); mesh(g, toon(C.iron)); }
  scatter(k, crocket, crockets.map(c => ({ ...c, color: c.lead ? '#B4BEE0' : '#fff' })));
  // =========================================================
  // SURROUNDINGS: plaza, lamps, trees, the old town up its hill
  // =========================================================
  const tr = rng(77), pick = a => a[Math.floor(tr() * a.length)];
  const cobble = canvasTex(512, 512, g => {
    g.fillStyle = '#A48F9C'; g.fillRect(0, 0, 512, 512); const r = rng(2);
    for (let y = 0; y < 8; y++) for (let x = -1; x < 8; x++) { const X = x * 64 + (y % 2) * 32 + r() * 5, Y = y * 64 + r() * 5, w = 54 + r() * 5, h = 54 + r() * 4; g.fillStyle = ['#CDB9B4', '#D6C4B8', '#C3ADB2', '#D9C9C0', '#C9B7BE'][Math.floor(r() * 5)]; for (const o of [0, 512]) { g.beginPath(); g.roundRect(X + o * (x < 0 ? 1 : 0), Y, w, h, 14 + r() * 9); g.fill(); } }
  }, [34, 15]);
  const plaza = new THREE.Mesh(new THREE.PlaneGeometry(120, 54), toon('#fff', { map: cobble })); plaza.rotation.x = -PI / 2; plaza.position.set(0, 0, 12); plaza.receiveShadow = true; root.add(plaza);
  const lawn = mesh(tint(new THREE.PlaneGeometry(260, 60), '#A9BF86'), mat, 0, -0.05, -34); lawn.rotation.x = -PI / 2;

  const dots = canvasTex(64, 64, g => { const q = g.createRadialGradient(32, 32, 0, 32, 32, 32); q.addColorStop(0, 'rgba(255,255,255,1)'); q.addColorStop(0.35, 'rgba(255,255,255,.45)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(0, 0, 64, 64); });
  const glowAt = (x, y, z, s, color, opacity = 0.6) => { const m = prop(new THREE.Sprite(new THREE.SpriteMaterial({ map: dots, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }))); m.position.set(x, y, z); m.scale.setScalar(s); m.layers.set(FX_LAYER); root.add(m); return m; };
  const flames = [];
  // votive candles: wax stubs with a flame and a small halo of light
  const candles = (list) => {
    put(join(list.flatMap(([x, y, z, h]) => [stone(turned([[0.045, 0], [0.042, h * 0.8], [0.046, h], [0.025, h - 0.012], [0, h - 0.015]], 9), '#FBF1DC').translate(x, y, z), stone(ball(x + 0.035, y + h * 0.55, z + 0.02, 0.014, h * 0.3, 0.014, 1), '#FFF6E2')])));
    for (const [x, y, z, h] of list) { const f = prop(mesh(turned([[0, 0], [0.02, 0.025], [0.022, 0.045], [0.01, 0.085], [0, 0.12]], 8), new THREE.MeshBasicMaterial({ color: '#FFD45E' }), x, y + h, z)); f.castShadow = false; flames.push({ f, g: glowAt(x, y + h + 0.06, z + 0.05, 0.75, '#FF9A4A', 0.4), p: x * 7 + y }); }
  };
  candles([[-4.4, 0.0, 1.2, 0.18], [-4.24, 0.0, 1.12, 0.1], [-2.05, 0.56, 0.62, 0.2], [-2.2, 0.56, 0.52, 0.12], [-1.92, 0.56, 0.5, 0.1], [2.1, 0.56, 0.6, 0.12], [2.24, 0.56, 0.5, 0.21], [2.38, 0.56, 0.62, 0.09], [3.62, 0.2, 1.15, 0.14], [3.74, 0.2, 1.05, 0.22]]);
  mesh(join(carved.splice(-1)), mat);

  // a lantern lights the sundial after dark; its bracket is the step up to the clock
  {
    const x = 1.25, y = 20.2;
    mesh(tint(join([place(block(0.34, 0.05, 0.2, { bevel: 0.012 }), 0, -0.025, 0.1), place(block(0.1, 0.3, 0.03, { bevel: 0.01 }), 0, -0.14, 0.015), tube([[0, -0.27, 0.03], [0, -0.22, 0.1], [0, -0.12, 0.13], [0, -0.04, 0.17]], 0.016, { seg: 6 })]), C.iron), mat, x, y, 0);
    const lantern = prop(mesh(join([tint(turned([[0.02, 0.1], [0.03, 0.07], [0.09, 0.02], [0.095, 0], [0, 0]], 6, 0.4), C.iron), tint(turned([[0.06, -0.2], [0.085, 0], [0, 0]], 6, 0.4), '#FFD98A'), tint(turned([[0, -0.24], [0.04, -0.22], [0.07, -0.2], [0.06, -0.18], [0, -0.18]], 6, 0.4), C.iron)]), paintMat({ emissive: '#7A4A10' }), x + 0.11, y - 0.13, 0.19));
    lantern.castShadow = false; glowAt(x + 0.11, y - 0.23, 0.3, 1.5, '#FFB35C', 0.5);
  }
  // lamps with a moth or two
  const lampGeo = join([tint(turned([[0.22, 0], [0.24, 0.05], [0.2, 0.12], [0.12, 0.2], [0.14, 0.32], [0.09, 0.45], [0.06, 0.6], [0.055, 1.6], [0.09, 1.65], [0.055, 1.72], [0.04, 3.5], [0.09, 3.56], [0.05, 3.64], [0.05, 3.8], [0.18, 3.92], [0.18, 3.96], [0, 3.96]], 12), C.iron),
    tint(turned([[0.3, 4.52], [0.31, 4.56], [0.2, 4.68], [0.1, 4.78], [0.06, 4.86], [0.08, 4.9], [0, 5.0]], 6, 0.4), C.iron), ...Array.from({ length: 6 }, (_, i) => tint(tube([[0.16 * sin(i * PI / 3), 3.95, 0.16 * cos(i * PI / 3)], [0.23 * sin(i * PI / 3), 4.25, 0.23 * cos(i * PI / 3)], [0.29 * sin(i * PI / 3), 4.55, 0.29 * cos(i * PI / 3)]], 0.016, { seg: 5 }), C.iron)),
    ...[-1, 1].map(s => tint(tube(Array.from({ length: 12 }, (_, i) => { const t = i / 11 * 5; return [s * (0.06 + 0.28 * sin(t * 0.62) * (1 - t * 0.07)), 3.2 + 0.24 * (1 - cos(t * 0.8)) * (1 - t * 0.05), 0]; }), 0.02, { seg: 6 }), C.iron))]);
  const lit = turned([[0.13, 3.98], [0.19, 4.25], [0.24, 4.5], [0, 4.52]], 6, 0.4), litMat = new THREE.MeshBasicMaterial({ color: '#FFE3A0' }), moths = [];
  for (const x of [-9.4, 9.4]) { mesh(lampGeo, mat, x, 0, 2.6); mesh(lit, litMat, x, 0, 2.6).castShadow = false; glowAt(x, 4.25, 2.7, 3.4, '#FFB35C', 0.5); for (let i = 0; i < 2; i++) moths.push({ x, i, m: prop(mesh(tint(plate([[0, 0], [0.05, 0.045], [0.07, 0.01], [0.03, -0.03], [0, -0.01], [-0.03, -0.03], [-0.07, 0.01], [-0.05, 0.045]], 0.01, { bevel: 0.002 }), '#FFF1CF'), mat)) }); }

  // plane trees and clipped yews on the square
  const crowns = [0, 1, 2].map(i => foliage(i + 2, { leaves: 190, size: 0.15, lobes: 8, colors: ['#3F8C6A', '#58A873', '#8CC583'] })), trunk = weather(tube([[0, 0, 0], [0.08, 1.2, 0], [-0.06, 2.4, 0.05], [0.05, 3.6, 0]], t => 0.24 - 0.12 * t + 0.12 * (1 - t) ** 6, { seg: 10, noise: 0.15, rand: rng(5) }), '#8A6A66', { size: 0.4 });
  const bough = weather(tube([[0, 2.2, 0], [0.5, 2.9, 0.1], [1.0, 3.3, 0.1]], [0.12, 0.05], { seg: 8 }), '#8A6A66', { size: 0.4 });
  const T3 = [];
  for (const [x, z, s] of [[-13.4, -1.2, 1.05], [14.2, -1.6, 1.15], [-19.5, -3, 1.3], [19.8, -2.5, 1.1], [-27, -6, 1.4], [27, -7, 1.35]]) { T3.push(place(trunk, x, 0, z, { s }), place(bough, x, 0, z, { s }), place(bough, x, 0, z, { s, ry: 2.6 })); [[0, 4.4, 0, 2.7], [1.25, 3.7, 0.4, 1.9], [-1.2, 3.8, 0.3, 2.0]].forEach(([a, b, c, q], i) => T3.push(place(crowns[(i + Math.round(x * x)) % 3], x + a * s, b * s, z + c, { s: q * s, ry: x + i }))); }
  for (const s of [-1, 1]) for (const [x, h] of [[8.3, 1.5], [10.6, 1.25], [12.2, 1.4]]) { T3.push(place(crowns[1], s * x, h * 0.75, 0.5, { sx: 1.0, sy: h * 1.5, sz: 1.0, ry: x * s }), stone(turned([[0.3, 0], [0.36, 0.05], [0.4, 0.36], [0.46, 0.42], [0.46, 0.5], [0.36, 0.5], [0.34, 0.4], [0, 0.4]], 14), '#D98F6E').translate(s * x, 0, 0.5)); }
  const gr = Array.from({ length: 40 }, (_, i) => ({ x: (i % 2 ? 1 : -1) * (4.4 + tr() * 9), y: 0, z: 0.98 + tr() * 0.25, s: 0.7 + tr() * 0.7, ry: tr() * 6 }));
  prop(mesh(join(T3), mat)); scatter(k, tuft(3, { height: 0.34, colors: ['#5E9A62', '#83B96E', '#B5D480'] }), gr, { prop: true, shadow: false });

  // houses: gabled, crooked, lamplit; three terraces up a hill, paler with every step
  const house = (out, x, y, z, w, h, d, o = {}) => {
    const wallC = pick(['#E9B7B4', '#F1CFA6', '#C9B6EA', '#BFDCD2', '#F0DCC8', '#E3A694']), roofC = pick(['#B9615A', '#8D5F92', '#A4574F', '#7A6AA8', '#C27A58']), rh = w * (0.55 + tr() * 0.4), side = tr() < 0.35, q = [];
    const quad = (cx, cy, qw, qh, c, dz = 0.03) => q.push(tint(new THREE.PlaneGeometry(qw, qh), c).translate(cx, cy, d / 2 + dz));
    q.push(tint(new THREE.BoxGeometry(w, h + 8, d), wallC).translate(0, h / 2 - 4, 0));
    const roof = (rw, len) => tint(plate([[-rw / 2 - 0.25, -0.12], [-rw / 2 - 0.05, 0.12], [0, rh], [rw / 2 + 0.05, 0.12], [rw / 2 + 0.25, -0.12]], len, { bevel: 0 }), roofC);
    q.push(side ? place(roof(d, w + 0.4), 0, h, 0, { ry: PI / 2 }) : place(roof(w, d + 0.3), 0, h, 0));
    if (!side) { q.push(tint(new THREE.ShapeGeometry(shapeOf([[-w * 0.4, 0.05], [w * 0.4, 0.05], [0, rh * 0.84]])), wallC).translate(0, h, d / 2 + 0.18)); quad(0, h + rh * 0.28, w * 0.16, rh * 0.26, '#FFD98A', 0.2); }
    else if (w > 3) { q.push(tint(plate([[-0.55, 0], [0.55, 0], [0.55, 0.7], [0, 1.35], [-0.55, 0.7]], 1.2, { bevel: 0 }), wallC).translate(w * 0.18, h + 0.25, d / 2 - 0.5)); q.push(tint(new THREE.PlaneGeometry(0.5, 0.55), '#FFD98A').translate(w * 0.18, h + 0.65, d / 2 + 0.13)); }
    const nx = max(1, Math.round(w / 1.15)), ny = max(1, Math.floor(h / 1.5));
    for (let i = 0; i < nx; i++) for (let j = 0; j < min(ny, 3); j++) { const X = (i - (nx - 1) / 2) * w / nx, Y = h - 0.95 - j * 1.45; quad(X, Y, 0.62, 0.95, '#F4E6DC', 0.02); quad(X, Y, 0.44, 0.76, tr() < 0.55 ? '#FFD27A' : '#6B5C95', 0.05); }
    if (tr() < 0.4) { quad(0, h - 0.2, w, 0.16, '#8B5F63'); quad(0, h - 1.68, w, 0.13, '#8B5F63'); }
    const cx = (tr() - 0.5) * w * 0.6, ch = rh * 0.8 + 0.7; q.push(tint(new THREE.BoxGeometry(0.42, ch, 0.42), '#C08A86').translate(cx, h + ch / 2, -d * 0.1), tint(new THREE.BoxGeometry(0.56, 0.14, 0.56), '#A6737A').translate(cx, h + ch, -d * 0.1));
    if (o.smoke && tr() < 0.4) o.smoke.push([x + cx, y + h + ch + 0.2, z]);
    out.push(place(join(q), x, y, z, { ry: (tr() - 0.5) * 0.3, rz: (tr() - 0.5) * 0.02 }));
  };
  const spots = [];
  for (const [z, y0, n, wide, hh] of [[-25, 0, 17, 40, 4], [-38, 4, 20, 52, 4.5], [-55, 10, 24, 70, 5]]) {
    const out = [];
    for (let i = 0; i < n; i++) { const x = (i + 0.5 + (tr() - 0.5) * 0.4) / n * 2 * wide - wide; if (z > -30 && abs(x) < 13) continue; house(out, x, y0 + 1.5 * sin(x * 0.09 + z) - 0.02 * abs(x), z - tr() * 4, 3 + tr() * 2, hh * (0.75 + tr() * 0.7), 4, { smoke: z > -45 ? spots : null }); }
    const bush = foliage(5, { leaves: 60, size: 0.24, colors: ['#5E9C86', '#76B08A', '#9CC79A'] });
    for (let i = 0; i < n; i++) { const x = (i / n) * 2 * wide - wide, s = 2.6 + tr() * 2.4; if (abs(x) > 14) out.push(place(bush, x, y0 + 1 + 1.5 * sin(x * 0.09 + z), z + 2.6, { s, sy: s * (0.8 + tr() * 0.8), ry: tr() * 6 })); }
    const m = prop(mesh(join(out), mat)); m.castShadow = false; m.receiveShadow = false;
  }
  // hills behind, a castle on one of them
  for (const [z, h, c, f] of [[-78, 17, '#B79BCB', 0.05], [-104, 27, '#CFAFD8', 0.032]]) {
    const pts = [[-170, -10]]; for (let x = -170; x <= 170; x += 5) pts.push([x, h + 6 * sin(x * f + z) + 3 * sin(x * f * 2.7) + 0.7 * noise(x * 0.35, z)]); pts.push([170, -10]);
    const m = prop(new THREE.Mesh(new THREE.ShapeGeometry(shapeOf(pts)), new THREE.MeshBasicMaterial({ color: c, fog: false }))); m.position.z = z; root.add(m);
  }
  {
    const tw = (x, w, h) => [tint(turned([[w, -8], [w * 0.92, h], [w * 1.15, h + 0.3], [w * 1.15, h + 1], [0, h + 1]], 12, 0.5), '#C7A6CF').translate(x, 0, 0), tint(turned([[w * 1.35, h + 1], [w * 0.5, h + 1 + w * 2.2], [0, h + 1 + w * 4]], 12), '#8E76B4').translate(x, 0, 0)];
    prop(mesh(join([...tw(-4, 1.3, 7), ...tw(0, 1.7, 11), ...tw(4.2, 1.2, 5.5), tint(new THREE.BoxGeometry(8.5, 12, 2), '#C7A6CF').translate(0, -2, -0.5)]), mat, 33, 21, -74)).castShadow = false;
  }
  // evening sky, warm at the foot of the climb and deep lilac at the top
  {
    const m = prop(new THREE.Mesh(new THREE.PlaneGeometry(420, 200), new THREE.MeshBasicMaterial({ fog: false, depthWrite: false, map: canvasTex(8, 512, g => { const q = g.createLinearGradient(0, 512, 0, 0); for (const [t, c] of [[0, '#FFC3A0'], [0.3, '#FFC9B4'], [0.42, '#F3B9D6'], [0.56, '#CDA8F0'], [0.75, '#9F8DE6'], [1, '#6F6BC9']]) q.addColorStop(t, c); g.fillStyle = q; g.fillRect(0, 0, 8, 512); }) })));
    m.position.set(0, 40, -140); m.renderOrder = -1; m.layers.set(FX_LAYER); root.add(m);
    const st = Array.from({ length: 46 }, () => ({ x: (tr() - 0.5) * 220, y: 62 + tr() * 60, z: -136, s: 0.25 + tr() * 0.4, rz: tr() })), sm = scatter(k, plate(Array.from({ length: 8 }, (_, i) => { const a = i / 8 * TAU, q = i % 2 ? 0.28 : 1; return [q * sin(a), q * cos(a)]; }), 0.02, { bevel: 0 }), st, { mat: new THREE.MeshBasicMaterial({ color: '#FFF3C9', fog: false }), prop: true, shadow: false }); sm.layers.set(FX_LAYER);
  }
  const clouds = [], cloudGeo = [1, 2, 3].map(i => paint(puff(i), (x, y, z, nx, ny) => ny < -0.25 ? '#D9A9DA' : ny < 0.35 ? '#FFD3CB' : '#FFF0E2'));
  for (let i = 0; i < 9; i++) { const m = prop(new THREE.Mesh(cloudGeo[i % 3], toon('#fff', { vertexColors: true, fog: false }))), s = 2.6 + tr() * 2.6; m.scale.set(s * 1.3, s * 0.8, s); m.position.set(-62 + i * 14 + tr() * 6, 20 + ((i * 11) % 34), -62 - tr() * 12); root.add(m); clouds.push(m); }

  for (const m of k.movers) m.batch.build();

  // =========================================================
  // LIFE
  // =========================================================
  const doves = flock(k, [[-2.5, GY, 0.35], [-1.9, GY + 1.02, 0.5], [2.4, GY + 1.02, 0.5], [-5.75, 9.95, 0.15], [4.95, 9.95, 0.15], [-1.0, TTOP, 0.3], [1.6, TTOP, 0.3], [-6.2, EAVE, 0.2], [0.75, BY, 0.3], [1.1, 0.54, 1.0], [0.55, 0.54, 0.85]], { color: '#F7F3EE', wing: '#D9D0E6', neck: '#EFE6F2' });

  // what the doves leave behind: on the ledge, and down its front
  { const r = rng(12), splats = [];
    for (const [x, y, z] of [[-2.5, GY, 0.6], [-1.9, GY + 1.0, 0.58], [2.4, GY + 1.0, 0.58], [-5.75, 9.95, 0.22], [4.95, 9.95, 0.22], [-1, TTOP, 0.45], [1.6, TTOP, 0.45], [-6.2, EAVE, 0.3], [0.75, BY, 0.4]])
      for (let i = 0; i < 4; i++) { const q = x + (r() - 0.5) * 0.42, l = 0.03 + r() * 0.05; splats.push(ball(q, y + 0.004, z - 0.05 - r() * 0.08, 0.03 + r() * 0.03, 0.008, 0.035, 1), ball(q, y - l * 0.8, z, 0.013 + r() * 0.01, l, 0.008, 1)); }
    const m = prop(k.mesh(tint(join(splats), C.lime), mat, root)); m.castShadow = false; m.layers.set(FX_LAYER); }

  // tenants: an owl behind the quatrefoil, a cat behind the small door, a jackdaw high in the spire
  const eyes = [], eyeGeo = tint(ball(0, 0, 0, 0.05, 0.05, 0.03, 2), '#FFE27A'), pupilGeo = tint(ball(0, 0, 0.025, 0.02, 0.028, 0.015, 1), LEAD);
  const tenant = (x, y, z, s, gap, body) => {
    const g = prop(new THREE.Group()); g.position.set(x, y, z); g.scale.setScalar(s); root.add(g); if (body) k.mesh(body, mat, g);
    const e = [-1, 1].map(q => { const m = new THREE.Mesh(join([eyeGeo, pupilGeo]), new THREE.MeshBasicMaterial({ vertexColors: true })); m.position.set(q * gap, 0, 0.2); g.add(m); return m; });
    eyes.push({ g, e, x, y, z, seed: x * 3 + y });
  };
  const owl = (c, c2) => join([stone(ball(0, -0.32, 0, 0.22, 0.3, 0.17, 3), c), stone(ball(0, 0, 0, 0.2, 0.17, 0.16, 3), c), ...[-1, 1].flatMap(s => [stone(place(crease(new THREE.ConeGeometry(0.05, 0.15, 7), 1), s * 0.14, 0.17, 0, { rz: -s * 0.4 }), c), stone(ball(s * 0.09, 0, 0.12, 0.092, 0.098, 0.05, 2), c2), stone(ball(s * 0.2, -0.32, 0.02, 0.06, 0.24, 0.13, 2), C.shade)]), tint(place(crease(new THREE.ConeGeometry(0.03, 0.08, 6), 1), 0, -0.05, 0.19, { rx: PI }), '#F2A65A')]);
  tenant(4.95, 14.16, -0.2, 1.1, 0.085, owl('#C99E7E', '#F7E8D0')); tenant(-4.95, 14.06, -0.15, 0.9, 0.085, owl('#A995B8', '#F1E6F4')); tenant(0, 35.45, 0.08, 0.8, 0.085, owl('#8F86B4', '#E4DCF2')); tenant(-0.72, 0.66, -0.62, 0.62, 0.07);

  // swifts racing round the tower
  const swiftGeo = tint(join([place(ball(0, 0, 0, 0.05, 0.045, 0.17, 2), 0, 0, 0), ...[-1, 1].map(s => place(plate([[0, 0.07], [0.2, 0.09], [0.42, -0.02], [0.6, -0.22], [0.36, -0.1], [0.14, -0.05], [0, -0.06]], 0.018, { bevel: 0.004 }).rotateX(PI / 2), 0, 0.01, 0).applyMatrix4(new THREE.Matrix4().makeScale(s, 1, 1))), plate([[-0.02, 0], [0.02, 0], [0.07, -0.16], [0, -0.09], [-0.07, -0.16]], 0.015, { bevel: 0.003 }).rotateX(PI / 2).translate(0, 0, -0.13)]), '#4A3D66');
  { const ix = swiftGeo.index; for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i); ix.setX(i, ix.getX(i + 1)); ix.setX(i + 1, a); } }
  const swifts = new THREE.InstancedMesh(swiftGeo, paintMat({ side: THREE.DoubleSide }), 9); prop(swifts); swifts.frustumCulled = false; root.add(swifts);
  const swiftAt = (i, t, out) => { const w = 0.55 + 0.05 * (i % 3), a = t * w + i * 0.42 + (i % 3) * 2, R = 6.5 + 2 * sin(t * 0.21 + i) + (i % 3); return out.set(R * cos(a) * 1.25, 25 + (i % 3) * 5.5 + 3 * sin(a * 0.5 + i) + 1.4 * sin(t * 0.4), -4.5 + R * 0.85 * sin(a) * 0.95); };

  // smoke from the chimneys
  const puffs = new THREE.InstancedMesh(paint(puff(4, 0.5, 4), (x, y, z, nx, ny) => ny > 0.2 ? '#FFF2EC' : '#E6CDE6'), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.45, depthWrite: false }), min(5, spots.length) * 5); prop(puffs); puffs.layers.set(FX_LAYER); puffs.frustumCulled = false; root.add(puffs);
  // rain still draining out of the gargoyles
  const drops = new THREE.InstancedMesh(tint(turned([[0, -0.03], [0.022, -0.01], [0.018, 0.02], [0, 0.07]], 8), '#BFE4FF'), mat, 4); prop(drops); drops.frustumCulled = false; root.add(drops);

  // coloured light from the windows, lying on the steps and hanging in the air
  const pool = canvasTex(128, 128, g => { const r = rng(4); for (let i = 0; i < 26; i++) { const x = 64 + (r() - 0.5) * 70, y = 64 + (r() - 0.5) * 70, q = g.createRadialGradient(x, y, 2, x, y, 20), c = C.glass[i % 6]; q.addColorStop(0, c + 'A0'); q.addColorStop(1, c + '00'); g.fillStyle = q; g.fillRect(0, 0, 128, 128); } });
  const poolMat = new THREE.MeshBasicMaterial({ map: pool, transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending }), pools = [];
  for (const [x, y, z, sx, sy, up] of [[-5.75, 0.02, 2.4, 2.6, 3.2, 0], [5.75, 0.02, 2.4, 2.6, 3.2, 0], [0, GY + 0.012, 0.3, 6.5, 0.6, 0], [0, RY, 0.42, 6.6, 6.6, 1]]) { const m = prop(new THREE.Mesh(new THREE.PlaneGeometry(sx, sy), up ? poolMat.clone() : poolMat)); if (!up) m.rotation.x = -PI / 2; m.position.set(x, y, z); m.layers.set(FX_LAYER); root.add(m); pools.push(m); }
  pools[3].material.opacity = 0.13;

  // a cat on the steps, unimpressed
  const cat = prop(new THREE.Group()); cat.position.set(3.45, 0.55, 0.62); cat.rotation.y = -0.5; root.add(cat);
  k.mesh(join([stone(turned([[0.13, 0], [0.16, 0.05], [0.15, 0.16], [0.1, 0.3], [0.075, 0.36], [0, 0.38]], 16), '#5B4A6B').scale(1, 1, 1.15), ...[-1, 1].map(s => stone(tube([[s * 0.055, 0.2, 0.08], [s * 0.06, 0.1, 0.15], [s * 0.06, 0.02, 0.17]], [0.04, 0.035], { seg: 7 }), '#5B4A6B')), stone(ball(0, 0.17, 0.115, 0.06, 0.09, 0.05, 2), C.lime)]), mat, cat);
  const catHead = new THREE.Group(); catHead.position.set(0, 0.43, 0.05); cat.add(catHead); k.mesh(head({ ears: 'up', color: '#5B4A6B', sx: 0.42, sy: 0.38, sz: 0.38, muzzle: 0.1, nose: 0.02, mouth: 0.02, smile: 0.6, eye: 0.09, pupil: '#2B6B4F', lid: 0.6, detail: 6 }), mat, catHead).scale.setScalar(0.27);
  const tail = new THREE.Group(); tail.position.set(-0.08, 0.04, -0.12); cat.add(tail); k.mesh(stone(tube([[0, 0, 0], [-0.16, 0.0, 0.0], [-0.26, 0.05, 0.08], [-0.25, 0.13, 0.13]], [0.032, 0.022], { seg: 7 }), '#5B4A6B'), mat, tail);

  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P1 = V(), P2 = V(), S1 = V(), UP = V(0, 1, 0), ZA = V(0, 0, 1), QB = new THREE.Quaternion();
  k.anim((dt, t, rig) => {
    const p = bellAt(t), ringing = Math.exp(-p * 0.55), y = rig ? rig.pos.y : 0, ease = min(1, dt * 2.5);
    glassTime.value = t; glassFlash.value = p < 2 ? 0.6 * Math.exp(-p * 2.5) : 0;
    vane.rotation.y = sin(t * 0.3) * 1.2 + 0.12 * sin(t * 2.1);
    bells[0].rotation.x = ringing * 0.75 * sin(p * 4.4); bells[1].rotation.x = ringing * 0.75 * sin(p * 4.4 + 1.6);
    for (const w of watchers) {
      const dx = rig ? rig.pos.x - w.x : 9, dy = rig ? rig.pos.y + 0.4 - w.y : 9, near = rig && hypot(dx, dy) < w.far;
      w.m.rotation.y += ((near ? clamp(dx * 0.75, -w.amp, w.amp) : w.ry + 0.12 * sin(t * 0.4 + w.x * 5)) - w.m.rotation.y) * ease;
      w.m.rotation.x += ((near ? clamp(-dy * 0.4, -0.35, 0.45) : w.rx) - w.m.rotation.x) * ease;
    }
    for (const c of flames) { const q = sin(t * 9 + c.p) * 0.5 + sin(t * 14.3 + c.p * 2) * 0.5; c.f.scale.set(1 - q * 0.1, 1 + q * 0.18, 1); c.f.rotation.z = 0.16 * sin(t * 3 + c.p); c.g.material.opacity = 0.38 + q * 0.09; }
    for (const e of eyes) {
      const blink = (t * 0.6 + e.seed) % 3 < 0.12 ? 0.08 : 1, near = rig && hypot(rig.pos.x - e.x, rig.pos.y - e.y) < 1.5;
      for (const m of e.e) m.scale.set(near ? 1.25 : 1, blink * (near ? 1.25 : 1), 1);
      e.g.position.y += (e.y - (near ? 0.12 : 0) + 0.02 * sin(t * 1.4 + e.seed) - e.g.position.y) * ease; if (rig) e.g.rotation.y += (clamp((rig.pos.x - e.x) * 0.3, -0.6, 0.6) - e.g.rotation.y) * ease;
    }
    for (const o of moths) { const a = t * (2.2 + o.i) + o.x + o.i * 2; o.m.position.set(o.x + 0.55 * sin(a), 4.4 + 0.3 * sin(a * 1.7), 2.8 + 0.4 * cos(a)); o.m.rotation.set(0.5, 1.1 * sin(t * 26 + o.i), a); }
    pools[3].rotation.z = t * 0.05; poolMat.opacity = 0.36 + 0.06 * sin(t * 1.3);
    tail.rotation.y = 0.5 * max(0, sin(t * 0.9)) * sin(t * 4); catHead.rotation.y = rig && y < 5 ? clamp((rig.pos.x - 3.4) * 0.35 + 0.4, -0.9, 0.9) : 0.3 * sin(t * 0.3); catHead.rotation.x = rig && y < 5 ? -0.1 * y : 0;
    if (y > 9) { for (let i = 0; i < 9; i++) { swiftAt(i, t, P1); swiftAt(i, t + 0.05, P2); P2.sub(P1).normalize(); M.lookAt(P2, S1.set(0, 0, 0), UP); Q.setFromRotationMatrix(M).multiply(QB.setFromAxisAngle(ZA, 0.55)); const f = sin(t * 0.9 + i * 1.7) > 0 ? 0.8 + 0.25 * abs(sin(t * 24 + i)) : 1; swifts.setMatrixAt(i, M.compose(P1, Q, S1.set(f * 0.75, 0.75, 0.75))); } swifts.instanceMatrix.needsUpdate = true; }
    for (let i = 0; i < puffs.count; i++) { const s = spots[Math.floor(i / 5)], u = (t * 0.09 + (i % 5) / 5 + i * 0.13) % 1, q = 0.25 + u * 1.1; puffs.setMatrixAt(i, M.compose(P1.set(s[0] + u * u * 3 + 0.2 * sin(u * 9 + i), s[1] + u * 5, s[2]), Q.setFromEuler(E.set(0, i, u * 2)), S1.setScalar(q * smooth(1 - u, 0, 0.3)))); }
    puffs.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < 4; i++) { const u = (t * 0.33 + i * 0.27) % 1, d = drips[i], fall = max(0, u - 0.45) / 0.55 * 1.35; drops.setMatrixAt(i, M.compose(P1.set(d.x, d.y - 4.9 * fall * fall, d.z), Q.identity(), S1.setScalar(d.y - 4.9 * fall * fall < 0.1 ? 0 : min(1, u / 0.4)))); }
    drops.instanceMatrix.needsUpdate = true;
    for (const c of clouds) { c.position.x += dt * 0.3; if (c.position.x > 66) c.position.x = -66; }
  });

  let rung = -1;
  k.tickers.push((dt, host) => {
    const p = bellAt(k.time), shake = p < 1.6 ? 0.55 * (1 - p / 1.6) : 0;
    for (const h of k.holds) h.strain = shake;
    const n = Math.floor(k.time / BELL_EVERY);
    if (host && p < 0.1 && n !== rung && k.time > 1) { rung = n; k.emit({ type: 'bell', say: 'BONG!' }); }
  });
  k.onEvent.bell = () => {
    bell(43, 0.5);
    setTimeout(() => bell(43, 0.25), 1300);
    for (const b of doves) if (b.fly < 0) { b.fly = 0; b.wl.visible = b.wr.visible = true; b.v.set((Math.random() - 0.5) * 6, 3 + Math.random() * 2, 1 + Math.random() * 2); b.g.rotation.y = Math.atan2(b.v.x, b.v.z); }
  };
  k.resetHooks = [() => { rung = Math.floor(k.time / BELL_EVERY); }];
  const shed = C.slate.map(c => tint(plate([[-0.15, 0.2], [0.15, 0.2], [0.15, -0.05], [0.09, -0.16], [0, -0.2], [-0.09, -0.16], [-0.15, -0.05]], 0.04, { bevel: 0.01 }), c)); let nShed = 0;
  dropper(k, {
    every: 19,
    spots: () => [[-4.3, 14.0], [4.3, 14.0], [-6, EAVE + 0.5], [6, EAVE + 0.5], [-1.5, 22.5], [1.5, 22.5], [0.8, 26.5], [-0.6, 29.5], [0.4, 33], [-0.3, 35.5], [0, 38]],
    make: () => { const g = new THREE.Group(); k.mesh(shed[nShed++ % 3], mat, g).rotation.x = -0.9; return g; },
    sound: ['whoosh', 1.4],
  });

  return Object.assign(k, {
    name: 'CHURCH', camFar: 400,
    checkpoints: [
      { name: 'STEPS', y: 0, grips: [null, null, [0.22, 0], [-0.22, 0]] },
      { name: 'GALLERY', y: GY, grips: [[-0.35, GY + 1.0], [0.35, GY + 1.0], [0.3, GY], [-0.3, GY]] },
      { name: 'SUNDIAL', y: TBASE + 0.22, grips: [[DIAL.moon[0], DIAL.moon[1]], [DIAL.moon[0], DIAL.moon[1]], [-0.6, TBASE + 0.22], [-0.95, TBASE + 0.22]] },
      { name: 'BELFRY', y: BY, grips: [[-0.6, BY + 1.23], [0.6, BY + 1.23], [0.3, BY], [-0.3, BY]] },
      { name: 'SPIRE', y: TTOP, grips: [[-0.3, 32.32], [-0.14, 32.32], [-0.05, TTOP], [-0.4, TTOP]] },
    ],
    title: { grips: [[-0.6, BY + 1.23], [0.6, BY + 1.23], [0.3, BY], [-0.3, BY]] },
    sections: [
      { name: 'STEPS', y: 0 }, { name: 'PORTAL', y: 1.2 }, { name: 'NAVE', y: 5.5 }, { name: 'GALLERY', y: GY },
      { name: 'ROSE', y: 12.2 }, { name: 'TOWER', y: 18 }, { name: 'BELFRY', y: BY }, { name: 'SPIRE', y: TTOP },
    ],
    finish, top: SPIRE + 2, bounds: [-W, W],
  });
}
