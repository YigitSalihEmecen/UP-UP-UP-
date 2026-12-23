import * as THREE from 'three';
import { makeKit, toon, canvasTex, rng, FONT, flock, dropper, tubeGeo } from '../kit.js';
import { block, turned, moulding, plate, foliage, tuft, ivy, crease, paint, join, place, scatter, paintMat, fbm } from '../shape.js';

const PAL = {
  brick: '#E06A4C', mortar: '#C4533B', brickOld: '#B8584A', cream: '#F6EFE0', frame: '#FBF7EE',
  stone: '#E9DFCB', curtain: ['#FF8FB1', '#7FD1FF', '#B8F28C', '#FFFFFF', '#C7B8FF', '#FFE14D'],
  room: ['#2C419C', '#27408F', '#34489F', '#2A5088', '#463F96'], lit: '#FFC861',
  ac: '#E2DFD2', acDark: '#8A8C93', zinc: '#BFC3C9', metal: '#4A5168', iron: '#3C4560', pipe: '#2FA58F', shop: '#2B2F3C',
  tin: '#2FA08C', tinDark: '#23776B', pink: '#FF4D6D', wood: '#C99A62', woodDark: '#8C6239', clay: '#D9764A', plant: '#3BB273', sidewalk: '#D3CEC3', asphalt: '#3A3A42',
};

const FLOOR0 = 4.2, FH = 3.2;
const F = n => (n === 0 ? 0 : FLOOR0 + FH * (n - 1));
const BX1 = -8, BX2 = 8, ROOF = F(9);
const V3 = THREE.Vector3, TAU = Math.PI * 2, { lerp, clamp, smoothstep } = THREE.MathUtils;

// ---------- shapes this street needs ----------
const cache = {};
// the two hard passages in metres. Every number is rated: five centimetres change the difficulty, so rate again after moving one
const CRUX1 = { key: [1.95, 16.08], hooks: [[1.35, 15.42]], goal: [1.6, 17.94] };
const CRUX2 = { key: [4.95, 25.69], hooks: [[4.04, 25.32]], loose: [4.69, 26.42], step: [5.8,26.85], goal: [4.8, 27.8] };
const memo = (key, make) => (cache[key] ??= make());
const blk = (w, h, d, bevel = 0.015, wear = 0, seed = 1) => memo(`b${w.toFixed(3)},${h.toFixed(3)},${d.toFixed(3)},${bevel},${wear},${seed}`, () => (wear || bevel > 0.012 ? block(w, h, d, { bevel, wear, seed }) : new THREE.BoxGeometry(w, h, d)));
const run = (name, profile, len, o) => memo(`m${name}${len.toFixed(2)}${o?.seed ?? ''}`, () => moulding(profile, len, o));
const spline = (pts, n = 24) => new THREE.SplineCurve(pts.map(p => new THREE.Vector2(...p))).getPoints(n).map(p => [p.x, p.y]);
const outward = g => g.rotateY(-Math.PI / 2); // a plate drawn as (out, up) turned to stand away from the wall
const cyl = (r, h, seg = 10) => memo(`c${r},${h},${seg}`, () => crease(new THREE.CylinderGeometry(r, r, h, seg), 0.9));
const ball = (seg = 14) => memo(`s${seg}`, () => new THREE.SphereGeometry(0.5, seg, Math.ceil(seg * 0.7)));
const ring = (R, r, seg = 24, arc = TAU) => memo(`t${R},${r},${seg},${arc}`, () => new THREE.TorusGeometry(R, r, 6, seg, arc));

// scrolled console: w out, h down, t wide; hangs from its top edge
const consoleGeo = (w, h, t) => memo(`k${w},${h},${t}`, () => {
  const side = [[0, 0], [w, 0], [w, -0.1 * h], ...spline([[w * 0.97, -0.2 * h], [w * 0.9, -0.34 * h], [w * 0.6, -0.42 * h], [w * 0.4, -0.55 * h], [w * 0.36, -0.7 * h], [w * 0.44, -0.8 * h], [w * 0.4, -0.93 * h], [w * 0.2, -h]], 18), [0, -h]];
  const cheek = outward(plate(side, t, { bevel: 0.018 }));
  const eye = (y, z, r) => [-1, 1].map(s => place(ring(r, r * 0.3, 14), s * t / 2, y, z, { ry: Math.PI / 2 }));
  if (h < 0.3) return join([cheek, place(blk(t * 1.25, h * 0.16, w * 1.08, 0.012), 0, -0.08 * h, w * 0.54)]);
  return join([cheek, place(blk(t * 1.25, h * 0.1, w * 1.08, 0.012), 0, -0.05 * h, w * 0.54), place(blk(t * 0.42, h * 0.62, 0.03, 0.01), 0, -0.36 * h, w * 0.74, { rx: 0.62 }), ...eye(-0.24 * h, w * 0.74, h * 0.09), ...eye(-0.83 * h, w * 0.24, h * 0.07)]);
});
// ring segment of an arch, springing at y = 0, rising to `rise` at its crown
const arcPts = (hw, rise, n = 12) => { const R = (hw * hw + rise * rise) / (2 * rise), a = Math.asin(hw / R); return Array.from({ length: n + 1 }, (_, i) => { const q = -a + 2 * a * i / n; return [Math.sin(q) * R, Math.cos(q) * R - R + rise]; }); };
const arch = (hw, rise, h, t) => memo(`a${hw},${rise},${h},${t}`, () => { const lo = arcPts(hw, rise), hi = arcPts(hw + h * 0.35, rise).map(([x, y]) => [x, y + h]); return plate([...lo, ...hi.reverse()], t, { bevel: 0.014 }); });
const star = memo('star', () => { // five-pointed tie-rod plate
  const pos = [], P = i => { const a = i * Math.PI / 5 + Math.PI / 2, r = i % 2 ? 0.085 : 0.2; return [Math.cos(a) * r, Math.sin(a) * r]; };
  for (let i = 0; i < 10; i++) { const [ax, ay] = P(i), [bx, by] = P(i + 1); pos.push(0, 0, 0.085, ax, ay, 0.02, bx, by, 0.02, ax, ay, 0.02, ax, ay, -0.01, bx, by, -0.01, ax, ay, 0.02, bx, by, -0.01, bx, by, 0.02); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return crease(g, 0.3);
});
// hanging cloth with folds: top edge at y = 0, drop h; gather pulls it in at a tie-back; keep: which side stays put (-1, 0, 1)
function drape(w, h, { folds = 4, gather = 0, keep = 0, deep = 0.035, tie = 0.62, bands } = {}) {
  const nx = folds * 6, ny = 12, g = new THREE.PlaneGeometry(1, 1, nx, ny), p = g.attributes.position, c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) + 0.5, t = 0.5 - p.getY(i), k = 1 - gather * smoothstep(t, 0.1, tie) * (1 - 0.35 * smoothstep(t, tie, 1));
    const x = keep < 0 ? u * k : keep > 0 ? 1 - (1 - u) * k : 0.5 + (u - 0.5) * k;
    p.setXYZ(i, (x - 0.5) * w, -t * h, Math.sin(u * folds * TAU) * deep * (0.5 + 0.7 * t));
  }
  g.computeVertexNormals();
  return paint(g, (x, y) => c.set('#fff').multiplyScalar(bands && Math.floor(-y / h * bands) % 2 ? 0.82 : 1));
}
// a curtain the wind has pulled out under a raised sash
function billow(w, h) {
  const g = new THREE.PlaneGeometry(1, 1, 30, 18), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const u = p.getX(i) + 0.5, t = 0.5 - p.getY(i), out = smoothstep(t, 0.66, 1), k = 1 - 0.3 * smoothstep(t, 0, 0.62) + 0.12 * out; p.setXYZ(i, (u - 0.5) * w * k + out * 0.08, -h * (t - 0.24 * out * out * (0.6 + u * 0.4)), out * (0.34 + 0.16 * u) + Math.sin(u * 5 * TAU + t * 2) * 0.034 * (0.5 + t)); }
  g.computeVertexNormals();
  return paint(g, (x, y) => (Math.floor(-y / h * 9) % 2 ? '#FFFFFF' : '#F1ECE2'));
}
// striped cloth on a frame: falls from the wall (y = rise, z = 0) to a bar at (0, out), then a scalloped valance
function awningGeo(w, out, rise, n, colors, drop = 0.17) {
  const pos = [], col = [], c = new THREE.Color(), prof = [[rise, 0], [rise * 0.6, out * 0.36], [rise * 0.27, out * 0.7], [0, out]], quad = (a, b, d, e) => { pos.push(...a, ...b, ...d, ...a, ...d, ...e); for (let i = 0; i < 6; i++) col.push(c.r, c.g, c.b); };
  for (let i = 0; i < n; i++) {
    const x1 = -w / 2 + w * i / n, x2 = x1 + w / n; c.set(colors[i % 2]);
    for (let j = 0; j < 3; j++) { const [ya, za] = prof[j], [yb, zb] = prof[j + 1]; quad([x1, yb, zb], [x2, yb, zb], [x2, ya, za], [x1, ya, za]); quad([x1, ya - 0.02, za], [x2, ya - 0.02, za], [x2, yb - 0.02, zb], [x1, yb - 0.02, zb]); }
    const m = 5, low = q => -drop * (0.62 + 0.38 * Math.sin(q / m * Math.PI));
    for (let q = 0; q < m; q++) { const xa = lerp(x1, x2, q / m), xb = lerp(x1, x2, (q + 1) / m); quad([xa, low(q), out + 0.012], [xb, low(q + 1), out + 0.012], [xb, 0.01, out + 0.005], [xa, 0.01, out + 0.005]); }
  }
  for (const s of [-1, 1]) { c.set(colors[0]).multiplyScalar(0.8); const x = s * w / 2; for (let j = 0; j < 3; j++) { const [ya, za] = prof[j], [yb, zb] = prof[j + 1], t = [[x, ya, za], [x, yb, zb], [x, 0, zb], [x, 0, za]]; s > 0 ? quad(t[2], t[1], t[0], t[3]) : quad(t[3], t[0], t[1], t[2]); } }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return crease(g, 0.5);
}
// a head of flowers about 1 across: soft lobes, dark between them
const blossom = memo('blossom', () => {
  const g = new THREE.IcosahedronGeometry(0.5, 3), p = g.attributes.position, v = new V3(), petals = Array.from({ length: 14 }, (_, i) => { const y = 1 - 2 * (i + 0.5) / 14, a = i * 2.4, r = Math.sqrt(1 - y * y); return new V3(Math.cos(a) * r, y, Math.sin(a) * r); });
  const lobe = q => petals.reduce((m, d) => Math.max(m, q.dot(d)), 0);
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize(); const k = 0.34 + 0.16 * smoothstep(lobe(v), 0.8, 0.97); p.setXYZ(i, v.x * k, v.y * k * 0.9, v.z * k); }
  return paint(crease(g, 1.3), (x, y, z) => (lobe(v.set(x, y / 0.9, z).normalize()) > 0.88 ? '#FFFFFF' : '#C9BFD2'));
});
const potGeo = memo('pot', () => paint(turned([[0, 0], [0.075, 0], [0.1, 0.16], [0.118, 0.165], [0.122, 0.215], [0.1, 0.215], [0.09, 0.19], [0, 0.185]], 18), (x, y) => (y > 0.183 && Math.hypot(x) < 0.09 && y < 0.2 ? '#5A3B2C' : y > 0.16 ? '#E88A5C' : PAL.clay)));
const greens = [['#23804F', '#3BB273', '#7BD67A'], ['#2F8F4E', '#5CBF55', '#A6DE63'], ['#1F7A5C', '#35A57A', '#6FD0A0']];
const bushes = memo('bushes', () => greens.map((colors, i) => foliage(i + 2, { leaves: 62, size: 0.27, colors, lobes: 7 })));
const snake = memo('snake', () => tuft(4, { blades: 11, height: 0.55, spread: 0.1, width: 0.032, colors: ['#1F7A5C', '#3FAE6E', '#B9DE6A'] }));
const puffs = colors => foliage(6, { leaves: 0, lobes: 8, squash: 0.85, colors });
const tee = [[-0.13, 0], [-0.05, 0], [0, -0.03], [0.05, 0], [0.13, 0], [0.24, -0.11], [0.17, -0.18], [0.125, -0.14], [0.135, -0.46], [-0.135, -0.46], [-0.125, -0.14], [-0.17, -0.18], [-0.24, -0.11]];
const pants = [[-0.14, 0], [0.14, 0], [0.17, -0.56], [0.03, -0.56], [0, -0.17], [-0.03, -0.56], [-0.17, -0.56]];
const garments = memo('garments', () => {
  const bow = g => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + 0.05 * Math.sin(p.getX(i) * 9) * Math.min(1, -p.getY(i) * 3)); return g; };
  const c = new THREE.Color();
  return {
    tee: plate(tee, 0.018, { bevel: 0.005 }), pants: plate(pants, 0.02, { bevel: 0.005 }),
    towel: bow(paint(plate([[-0.2, 0], [0.2, 0], [0.2, -0.3], [0.2, -0.62], [-0.2, -0.62], [-0.2, -0.3]], 0.016, { bevel: 0.004 }), (x, y) => c.set(y < -0.44 && y > -0.52 ? '#fff' : '#eee'))),
    sheet: drape(1.1, 0.95, { folds: 3, deep: 0.03 }), sock: plate([[-0.035, 0], [0.035, 0], [0.04, -0.17], [0.12, -0.2], [0.12, -0.25], [-0.02, -0.25], [-0.04, -0.2]], 0.016, { bevel: 0.004 }),
  };
});

// people and animals, drawn with few, soft forms
function catParts(fur, dark) {
  const c = new THREE.Color(), coat = g => paint(g, (x, y, z) => c.set(Math.sin(y * 46 + x * 9) > 0.55 && z < 0.06 ? dark : fur));
  const ear = s => place(crease(new THREE.ConeGeometry(0.045, 0.085, 4), 0.3), s * 0.055, 0.105, 0, { rz: -s * 0.3, ry: 0.78 });
  return {
    body: join([coat(turned([[0, 0], [0.12, 0], [0.145, 0.06], [0.13, 0.17], [0.085, 0.29], [0.06, 0.34], [0, 0.36]], 18)), ...[-1, 1].map(s => paint(place(ball(10), s * 0.05, 0.025, 0.12, { sx: 0.07, sy: 0.05, sz: 0.11 }), () => fur)), paint(place(ball(), 0, 0.17, 0.075, { sx: 0.13, sy: 0.24, sz: 0.1 }), () => '#F6EFE0')]),
    head: join([coat(place(ball(), 0, 0, 0, { sx: 0.24, sy: 0.2, sz: 0.2 })), coat(ear(-1)), coat(ear(1)), paint(place(ball(10), 0, -0.035, 0.085, { sx: 0.1, sy: 0.065, sz: 0.06 }), () => '#F6EFE0'), paint(place(ball(8), 0, -0.012, 0.115, { s: 0.022 }), () => '#FF8FB1'),
      ...[-1, 1].flatMap(s => [paint(place(ball(8), s * 0.052, 0.022, 0.083, { sx: 0.045, sy: 0.05, sz: 0.03 }), () => '#C9F26B'), paint(place(ball(8), s * 0.052, 0.022, 0.097, { sx: 0.014, sy: 0.042, sz: 0.014 }), () => '#121212')])]),
    tail: coat(tubeGeo([new V3(0, 0, 0), new V3(0.12, 0.0, 0.03), new V3(0.2, 0.06, 0.05), new V3(0.23, 0.18, 0.05), new V3(0.19, 0.25, 0.05)], [0.03, 0.022], { seg: 8 })),
  };
}
function neighbourParts() { // Mrs Adele from the sixth floor: rollers in her hair, elbows on a cushion
  const skin = () => '#C98256', dress = new THREE.Color(), arm = s => paint(tubeGeo([new V3(s * 0.25, 0.3, 0.02), new V3(s * 0.33, 0.12, 0.1), new V3(s * 0.22, 0.06, 0.24), new V3(-s * 0.06, 0.07, 0.27 + s * 0.02)], t => lerp(0.07, 0.043, t), { seg: 10 }), skin);
  const torso = paint(turned([[0, 0], [0.24, 0], [0.27, 0.12], [0.26, 0.26], [0.17, 0.36], [0.075, 0.4], [0, 0.4]], 20), (x, y, z) => dress.set(Math.sin(x * 38) * Math.sin(y * 38) > 0.45 ? '#FFE14D' : '#2B5CE6')).scale(1, 1, 0.72);
  const curls = Array.from({ length: 11 }, (_, i) => { const a = i / 10 * Math.PI, two = i % 2; return paint(place(cyl(0.036, 0.09, 9), Math.cos(a) * (0.135 - two * 0.03), 0.07 + Math.sin(a) * (0.1 - two * 0.02), -0.01 + two * 0.07, { rz: a }), () => (two ? '#FF8FB1' : '#7FD1FF')); });
  const specs = [-1, 1].map(s => paint(place(ring(0.042, 0.009, 16), s * 0.05, 0.015, 0.122), () => '#FF4D6D'));
  return {
    body: join([torso, arm(-1), arm(1), paint(place(cyl(0.05, 0.14), 0, 0.42, 0.01), skin), paint(place(blk(0.86, 0.1, 0.24, 0.045), 0, 0, 0.18), () => '#FF8FB1')]),
    head: join([paint(place(ball(18), 0, 0, 0, { sx: 0.24, sy: 0.29, sz: 0.25 }), skin), paint(place(ball(18), 0, 0.045, -0.025, { sx: 0.265, sy: 0.26, sz: 0.25 }), () => '#4A2F3A'), ...curls, ...specs,
      paint(place(ball(8), 0, -0.02, 0.125, { sx: 0.045, sy: 0.06, sz: 0.05 }), skin), paint(place(ring(0.034, 0.011, 10, Math.PI), 0, -0.066, 0.112, { rz: Math.PI, rx: -0.2 }), () => '#D8344F'),
      ...[-1, 1].flatMap(s => [paint(place(ball(8), s * 0.05, 0.015, 0.117, { s: 0.022 }), () => '#121212'), paint(place(ball(8), s * 0.125, -0.05, 0.02, { s: 0.035 }), () => '#FFE14D')])]),
  };
}

export function build(scene) {
  const k = makeKit(scene, { sky: '#8FD3FB' });
  k.fog = new THREE.Fog('#C6E8F8', 30, 150);
  const { root } = k;
  const rand = rng(7), pick = a => a[Math.floor(rand() * a.length)];
  const hold = (x1, x2, y, z, mat, kind, cp) => k.ledge(x1, x2, y, z, mat, { kind, cp });

  // ---- everything static is baked into a few meshes per storey ----
  const brickUnit = canvasTex(256, 256, (g, w, h) => { // 2 x 2 m, near white so it can be tinted
    g.fillStyle = '#C9B4AC'; g.fillRect(0, 0, w, h);
    const r = rng(3), bh = h / 12, bw = w / 4;
    for (let i = 0; i < 12; i++) for (let j = -1; j < 4; j++) { const q = r(); g.fillStyle = q > 0.86 ? '#D9CFCB' : q > 0.7 ? '#FFFFFF' : '#F2EBE8'; g.fillRect((j + (i % 2) / 2) * bw + 1.5, i * bh + 1.5, bw - 3, bh - 3); if (j < 0) g.fillRect((j + 4 + (i % 2) / 2) * bw + 1.5, i * bh + 1.5, bw - 3, bh - 3); }
  }, [0.5, 0.5]);
  const LAYERS = {
    solid: { mat: paintMat() }, decor: { mat: paintMat(), prop: true },
    brick: { mat: paintMat({ map: brickUnit }) }, brickFar: { mat: paintMat({ map: brickUnit }), prop: true },
    room: { mat: new THREE.MeshBasicMaterial({ vertexColors: true }), prop: true, flat: true }, far: { mat: paintMat(), prop: true, flat: true },
  };
  const tone = new THREE.Color();
  const euler = new THREE.Euler(), quat = new THREE.Quaternion(), spot = new V3(), size = new V3();
  const put = (layer, geo, x, y, z, color, { s = 1, sx = s, sy = s, sz = s, rx = 0, ry = 0, rz = 0 } = {}) => {
    const L = LAYERS[layer], at = Math.floor(y / 6.4), m = new THREE.Matrix4().compose(spot.set(x, y, z), quat.setFromEuler(euler.set(rx, ry, rz)), size.set(sx, sy, sz));
    ((L.at ??= new Map()).get(at) ?? L.at.set(at, []).get(at)).push([geo, m, new THREE.Color(color ?? '#fff')]);
  };
  // writes placed pieces straight into one geometry: thousands of clones would cost a quarter of a second
  const bake = (items, shaded) => {
    let nv = 0, ni = 0; for (const [g] of items) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
    const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), T = new Float32Array(nv * 2), C = new Float32Array(nv * 3), I = new Uint32Array(ni), N3 = new THREE.Matrix3(); let v = 0, q = 0;
    for (const [g, m, tint] of items) {
      const { position: { array: p, count: n }, normal: { array: o }, uv, color } = g.attributes, e = m.elements, f = N3.getNormalMatrix(m).elements;
      for (let i = 0; i < n; i++) {
        const a = i * 3, b = (v + i) * 3, x = p[a], y = p[a + 1], z = p[a + 2], X = o[a], Y = o[a + 1], Z = o[a + 2];
        for (let j = 0; j < 3; j++) P[b + j] = e[j] * x + e[4 + j] * y + e[8 + j] * z + e[12 + j];
        const nx = f[0] * X + f[3] * Y + f[6] * Z, ny = f[1] * X + f[4] * Y + f[7] * Z, nz = f[2] * X + f[5] * Y + f[8] * Z, l = 1 / (Math.hypot(nx, ny, nz) || 1);
        N[b] = nx * l; N[b + 1] = ny * l; N[b + 2] = nz * l;
        const k2 = !shaded ? 1 : ny * l > 0.5 ? 1.12 : ny * l < -0.4 ? 0.62 : nx * l > 0.35 ? 0.74 : 1, c = color?.array;
        C[b] = (c ? c[a] : 1) * tint.r * k2; C[b + 1] = (c ? c[a + 1] : 1) * tint.g * k2; C[b + 2] = (c ? c[a + 2] : 1) * tint.b * k2;
      }
      if (uv) T.set(uv.array, v * 2);
      if (g.index) for (const i of g.index.array) I[q++] = i + v; else for (let i = 0; i < n; i++) I[q++] = i + v;
      v += n;
    }
    const out = new THREE.BufferGeometry(); for (const [name, arr, w] of [['position', P, 3], ['normal', N, 3], ['uv', T, 2], ['color', C, 3]]) out.setAttribute(name, new THREE.BufferAttribute(arr, w));
    return out.setIndex(new THREE.BufferAttribute(I, 1));
  };
  const S = (...a) => put('solid', ...a), D = (...a) => put('decor', ...a), R = (...a) => put('room', ...a);
  // a worn block between corners; o: { bevel, wear, body: also a solid for the body }
  const bx = (x1, x2, y1, y2, z1, z2, color, o = {}) => {
    put(o.layer ?? 'solid', blk(x2 - x1, y2 - y1, z2 - z1, o.bevel ?? 0.015, o.wear ?? 0, o.seed), (x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2, color);
    if (o.body ?? (z2 > 0.12 && y2 > 0.05 && (o.layer ?? 'solid') === 'solid')) k.solidBox(x1, x2, y1, y2, z2);
  };
  const stone = (x1, x2, y1, y2, z1, z2, o = {}) => bx(x1, x2, y1, y2, z1, z2, new THREE.Color(PAL.stone).multiplyScalar(0.95 + rand() * 0.07), { bevel: 0.022, wear: 0.012, seed: 1 + Math.floor(rand() * 4), ...o });
  const rod = (a, b, r, color, layer = 'solid', seg = 7) => {
    const p = new V3(...a), q = new V3(...b), d = q.clone().sub(p), len = d.length(), e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), d.normalize()));
    p.add(q).multiplyScalar(0.5);
    put(layer, memo(`r${r},${seg}`, () => crease(new THREE.CylinderGeometry(r, r, 1, seg), 0.95)), p.x, p.y, p.z, color, { sy: len, rx: e.x, ry: e.y, rz: e.z });
  };
  const tube = (pts, r, color, layer = 'solid', seg = 9) => put(layer, tubeGeo(pts.map(p => new V3(...p)), Array.isArray(r) ? r : [r, r], { seg }), 0, 0, 0, color);
  const bolt = (x, y, z, color = PAL.metal, r = 0.022) => S(ball(8), x, y, z, color, { sx: r * 2, sy: r * 2, sz: r * 1.6 });
  const sag = (a, b, drop, n = 12) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return [lerp(a[0], b[0], t), lerp(a[1], b[1], t) - 4 * drop * t * (1 - t), lerp(a[2], b[2], t)]; });
  const mesh = (geo, x, y, z, mat, o = {}) => { const m = k.mesh(geo, mat, o.parent ?? root); m.position.set(x, y, z); m.userData.prop = o.prop ?? true; return m; };
  const cloth = c => paintMat({ color: c, side: THREE.DoubleSide });
  const near = (rig, x, y, r) => rig && Math.hypot(rig.pos.x - x, rig.pos.y - y) < r;
  const inView = (rig, y) => !rig || Math.abs(rig.pos.y - y) < 9;

  // painted on the brickwork: [x, y, width, length] streaks, cracks, holes in the wall for windows
  const stains = [], chalk = [], runs = [], cracks = [], openings = [], shopOpenings = [], panes = [], shields = [], potSpots = [], drips = [], swinging = [], plants = [], flowers = [];
  const plant = (x, y, z, s, kind = Math.floor(rand() * 3)) => plants.push({ x, y, z, s, ry: rand() * 6, kind });
  const flower = (x, y, z, s, color) => flowers.push({ x, y, z, s, ry: rand() * 6, color });
  const pot = (x, y, z, s = 1, kind) => { D(potGeo, x, y, z, pick(['#ffffff', '#ffffff', '#FFE3C2']), { s }); kind === 'snake' ? D(snake, x, y + 0.18 * s, z, null, { s }) : plant(x, y + 0.34 * s, z, 0.42 * s, kind); };
  // glass: the hands and the body meet it (shield), the eye sees through it (panes, on the layer without ink)
  const glassAt = (x1, x2, y1, y2, z, shine = 1) => { shields.push([x1, x2, y1, y2, z]); panes.push([x1, x2, y1, y2, z, shine]); };

  // ---- rooms behind the glass ----
  function room(x1, x2, y1, y2, z1, z2, wall, lit) {
    const c = new THREE.Color(wall), w = x2 - x1, h = y2 - y1, d = z2 - z1, X = (x1 + x2) / 2, Y = (y1 + y2) / 2, Z = (z1 + z2) / 2, P = memo('plane', () => new THREE.PlaneGeometry(1, 1)), q = (x, y, z, sx, sy, k2, o) => put('room', P, x, y, z, c.clone().multiplyScalar(k2), { sx, sy, ...o });
    q(X, Y, z1, w, h, 1); q(x1, Y, Z, d, h, 0.8 / 0.74, { ry: Math.PI / 2 }); q(x2, Y, Z, d, h, 0.86, { ry: -Math.PI / 2 }); q(X, y1, Z, w, d, 0.6, { rx: -Math.PI / 2 }); q(X, y2, Z, w, d, 1.05, { rx: Math.PI / 2 });
    if (lit) R(memo('lamp', () => turned([[0.15, 0], [0.07, 0.17], [0.065, 0.17], [0.14, 0]], 16)), X + 0.2, y2 - 0.75, Z - 0.1, '#FFF3B0'), R(cyl(0.008, 0.6, 5), X + 0.2, y2 - 0.3, Z - 0.1, '#1C2A66');
  }
  const FURNISH = {
    shelf(x, y, z) { for (const h of [0, 0.36]) { R(blk(0.8, 0.03, 0.16), x, y + 0.35 + h, z + 0.1, '#8C6239'); for (let i = 0, px = x - 0.36; i < 9; i++) { const w = 0.045 + rand() * 0.04, bh = 0.17 + rand() * 0.1; R(blk(w, bh, 0.12, 0.004), px + w / 2, y + 0.37 + h + bh / 2, z + 0.1, pick(['#FF7A6B', '#FFD35C', '#7FD1FF', '#B8F28C', '#F6EFE0'])); px += w + 0.008; } } },
    frame(x, y, z) { R(blk(0.42, 0.52, 0.03), x - 0.1, y + 0.85, z + 0.03, '#F6EFE0'); R(blk(0.32, 0.42, 0.03), x - 0.1, y + 0.85, z + 0.04, '#7FD1FF'); R(ball(10), x - 0.1, y + 0.78, z + 0.05, '#FF8FB1', { sx: 0.2, sy: 0.16, sz: 0.02 }); },
    hang(x, y, z) { R(cyl(0.006, 0.6, 5), x + 0.25, y + 1.3, z + 0.35, '#F6EFE0'); R(potGeo, x + 0.25, y + 0.84, z + 0.35, null, { s: 0.9 }); R(ivy([[0, 0, 0], [0.12, -0.12, 0.08], [0.15, -0.5, 0.1]], { seed: 4, per: 26, size: 0.12 }), x + 0.25, y + 1.02, z + 0.35); R(ivy([[0, 0, 0], [-0.13, -0.1, 0.08], [-0.16, -0.36, 0.1]], { seed: 5, per: 26, size: 0.12 }), x + 0.25, y + 1.02, z + 0.35); },
    kitchen(x, y, z) { R(blk(0.5, 1.2, 0.3, 0.05), x - 0.3, y + 0.5, z + 0.2, '#BFE9DC'); R(blk(0.03, 0.3, 0.03), x - 0.12, y + 0.75, z + 0.37, '#F6EFE0'); R(blk(0.7, 0.04, 0.2), x + 0.4, y + 0.95, z + 0.12, '#8C6239'); for (const [dx, c] of [[0.2, '#FF7A6B'], [0.4, '#FFD35C'], [0.6, '#F6EFE0']]) R(cyl(0.06, 0.13), x + dx, y + 1.04, z + 0.12, c); },
  };

  // ---- fronts ----
  const STONE = {
    belt: [[0.05, -0.3], [0.09, -0.3], [0.1, -0.24], [0.14, -0.21], [0.17, -0.15], [0.2, -0.13], [0.2, 0]],
    cap: [[0.04, -0.18], [0.07, -0.18], [0.09, -0.12], [0.125, -0.08], [0.15, -0.07], [0.15, 0]],
    course: [[0.02, -0.12], [0.04, -0.12], [0.04, -0.02], [0.03, 0]],
    slab: [[0.6, -0.3], [0.62, -0.24], [0.68, -0.2], [0.72, -0.17], [0.72, 0]],
  };
  const trim = (name, x1, x2, y, o = {}) => S(run(name, STONE[name], x2 - x1, { depth: 0.02, wear: 0.009, seed: 1 + Math.floor(rand() * 5) }), (x1 + x2) / 2, y, 0, o.color ?? weatherTone());
  const weatherTone = () => new THREE.Color(PAL.stone).multiplyScalar(0.95 + rand() * 0.07);
  function band(y, x1 = BX1, x2 = BX2, grab = true, teeth = true) {
    trim('belt', x1 - 0.1, x2 + 0.1, y);
    if (teeth) for (let x = x1 + 0.12; x < x2 - 0.05; x += 0.24) put('decor', blk(0.12, 0.09, 0.07, 0.01), x, y - 0.345, 0.035, x * 10 % 3 < 1 ? '#C9573D' : PAL.brick);
    k.solidBox(x1 - 0.1, x2 + 0.1, y - 0.3, y, 0.2);
    if (grab) hold(x1 + 0.05, x2 - 0.05, y, 0.2, 'stone');
  }

  // window heads; every one ends in a ledge near y, 0.15 deep
  const HEADS = {
    jack(x, y, w) { // splayed flat arch with a keystone under a moulded cap
      for (let i = -3; i <= 3; i++) { const t = i / 3.5 * w / 2, b = w / 7.6, sk = i * 0.022, h = i ? 0.2 : 0.27; S(memo(`v${i},${w.toFixed(2)}`, () => plate([[t - b / 2 - sk * 0.2, 0], [t + b / 2 - sk * 0.2, 0], [t + b / 2 + sk, h - (i ? 0 : 0.05)], [t - b / 2 + sk, h - (i ? 0 : 0.05)]], i ? 0.05 : 0.13, { bevel: 0.014 })), x, y - 0.27 - (i ? 0 : 0.03), i ? 0.025 : 0.06, weatherTone()); }
      trim('cap', x - w / 2 - 0.06, x + w / 2 + 0.06, y);
    },
    arch(x, y, w) { // brick arch, stone hood, keystone
      for (let i = -5; i <= 5; i++) { const a = i * 0.107; S(blk(0.1, 0.2, 0.06, 0.012), x + Math.sin(a) * 1.16, y - 0.27 + (Math.cos(a) - 1) * 1.16 + 0.06, 0.02, i % 2 ? '#C9573D' : '#D9634A', { rz: -a }); }
      S(arch(w / 2, 0.17, 0.09, 0.17), x, y - 0.17, 0.065, weatherTone());
      for (const s of [-1, 1]) S(consoleGeo(0.11, 0.16, 0.1), x + s * (w / 2 + 0.02), y - 0.14, 0, weatherTone());
      S(plate([[-0.065, -0.14], [0.065, -0.14], [0.1, 0.17], [-0.1, 0.17]], 0.19, { bevel: 0.016 }), x, y - 0.08, 0.085, weatherTone());
    },
    soldier(x, y, w) { // bricks on end between three stones
      const n = Math.round((w - 0.1) / 0.105);
      for (let i = 0; i <= n; i++) { const key = i === 0 || i === n || i * 2 === n; S(blk(key ? 0.12 : 0.085, key ? 0.23 : 0.19, key ? 0.1 : 0.05, 0.012), x - w / 2 + 0.05 + (w - 0.1) * i / n, y - 0.17, 0.02, key ? weatherTone() : i % 2 ? '#C9573D' : '#D9634A'); }
      trim('cap', x - w / 2 - 0.04, x + w / 2 + 0.04, y);
    },
    flush(x, y, w) { // splayed jack arch laid flush with the wall
      const n = Math.round(w / 0.17) | 1, b = w / n;
      for (let i = 0; i < n; i++) { const t = (i - (n - 1) / 2) * b, key = i * 2 === n - 1, sk = t * 0.24; S(plate([[t - b / 2 + 0.006, 0], [t + b / 2 - 0.006, 0], [t + b / 2 + sk, key ? 0.29 : 0.25], [t - b / 2 + sk, key ? 0.29 : 0.25]], 0.05, { bevel: 0.008 }), x, y - 0.24, key ? 0.002 : -0.004, key || !i || i === n - 1 ? weatherTone() : i % 2 ? '#C9573D' : '#D9634A'); }
    },
    gable(x, y, w) { // French doors: entablature with a low pediment set back on top of it
      trim('cap', x - w / 2, x + w / 2, y); stone(x - w / 2 + 0.06, x + w / 2 - 0.06, y - 0.27, y - 0.17, 0, 0.06);
      S(plate([[-w / 2 + 0.04, 0], [w / 2 - 0.04, 0], [0, 0.3]], 0.07, { bevel: 0.02, holes: [[[-w / 2 + 0.3, 0.06], [w / 2 - 0.3, 0.06], [0, 0.22]]] }), x, y - 0.01, 0.02, weatherTone());
      S(ball(12), x, y + 0.11, 0.01, weatherTone(), { sx: 0.12, sy: 0.12, sz: 0.06 });
    },
  };

  function windowAt(bx0, y0, o = {}) {
    const W = o.small ? 0.7 : 1.2, hw = W / 2, x1 = bx0 - hw, x2 = bx0 + hw, sy = y0 + (o.small ? 1.35 : 0.97), top = y0 + (o.small ? 2.1 : 2.42), H = top - sy, cy = (sy + top) / 2, ledge = top + 0.25;
    if (o.bricked) {
      openings.push([x1 - 0.02, x2 + 0.02, sy, top, 0, 'blind']);
      trim('course', x1 - 0.14, x2 + 0.14, top + 0.16); trim('course', x1 - 0.14, x2 + 0.14, sy);
      return;
    }
    const head = o.head ?? (o.small ? 'soldier' : 'jack'), frame = o.frame ?? PAL.frame, trimCol = c => ({ layer: 'solid', bevel: 0.01, body: false, ...c });
    HEADS[head](bx0, ledge, W + 0.24 + (head === 'arch' ? 0.1 : 0));
    if (head !== 'flush') k.solidBox(x1 - 0.18, x2 + 0.18, ledge - 0.18, ledge, 0.15);
    if (!o.boarded && head !== 'flush') hold(x1 - 0.12, x2 + 0.12, ledge, 0.15, 'stone');

    if (o.boarded) {
      bx(x1 - 0.06, x2 + 0.06, sy - 0.04, top + 0.04, -0.06, 0.01, '#5A3F30', { bevel: 0.01 });
      for (let i = 0, y = sy + 0.02; i < 7; i++) { const h = 0.17 + rand() * 0.05; S(blk(W + 0.1, h, 0.035, 0.008, 0.012, i % 3 + 1), bx0 + (rand() - 0.5) * 0.05, y + h / 2, 0.024, pick(['#C99A62', '#D9AE74', '#B98A54']), { rz: (rand() - 0.5) * 0.025 }); for (const s of [-1, 1]) bolt(bx0 + s * (hw - 0.03), y + h / 2, 0.045, PAL.metal, 0.012); y += h + 0.008; if (y > top - 0.1) break; }
      S(blk(0.13, 1.66, 0.03, 0.008, 0.01, 2), bx0, cy, 0.05, '#A97C48', { rz: 0.72 });
      return;
    }
    openings.push([x1 - 0.05, x2 + 0.05, sy - 0.03, top + 0.03, head === 'arch' ? 0.1 : 0]);

    // casing and sashes
    const mid = y0 + 1.66;
    for (const s of [-1, 1]) bx(bx0 + s * (hw + 0.01) - 0.035, bx0 + s * (hw + 0.01) + 0.035, sy, top + 0.03, -0.15, -0.015, frame, trimCol());
    bx(x1, x2, top - 0.04, top + 0.03, -0.15, -0.015, frame, trimCol());
    const lift = o.ac ? 0.47 : o.open ? 0.42 : 0, sash = (a, b, z, bars) => {
      for (const s of [-1, 1]) bx(bx0 + s * (hw - 0.05) - 0.025, bx0 + s * (hw - 0.05) + 0.025, a, b, z - 0.04, z, frame, trimCol({ bevel: 0.006 }));
      bx(x1 + 0.03, x2 - 0.03, a, a + 0.07, z - 0.045, z + 0.005, frame, trimCol({ bevel: 0.006 })); bx(x1 + 0.03, x2 - 0.03, b - 0.05, b, z - 0.04, z, frame, trimCol({ bevel: 0.006 }));
      for (let i = 1; i < bars; i++) { const x = lerp(x1 + 0.05, x2 - 0.05, i / bars); bx(x - 0.012, x + 0.012, a + 0.05, b - 0.03, z - 0.03, z - 0.008, frame, trimCol({ bevel: 0.004 })); }
      glassAt(x1 + 0.03, x2 - 0.03, a + 0.03, b - 0.03, z - 0.03);
    };
    if (o.small) sash(sy + 0.01, top - 0.03, -0.07, 2);
    else {
      sash(mid - 0.04, top - 0.03, -0.06, o.panes ?? 2);
      sash(sy + 0.01 + lift, Math.max(mid, sy + lift + 0.4), -0.1, lift ? 1 : (o.panes ?? 2) > 2 ? 1 : 2);
      bx(x1 + 0.02, x2 - 0.02, y0 + 1.62, y0 + 1.7, -0.12, -0.015, frame, trimCol({ bevel: 0.012 }));
      hold(x1 + 0.06, x2 - 0.06, y0 + 1.7, -0.015, 'wood');
    }
    if (lift && !o.ac) shields.push([x1, x2, sy, sy + lift + 0.05, -0.13]);

    // the room, its blind or curtains
    const lit = o.lit ?? rand() < 0.3, wall = o.wall ?? (lit ? pick([PAL.lit, '#FFB27A']) : pick(PAL.room));
    room(x1 - 0.35, x2 + 0.35, sy - 0.12, top + 0.2, -1.15, -0.165, wall, lit && !o.small);
    const inside = o.inside ?? pick(['shelf', 'frame', 'hang', 'kitchen', 'frame']);
    if (!o.small) FURNISH[inside]?.(bx0, sy, -1.13);
    const dress = o.dress ?? pick(['blind', 'pair', 'left', 'shade', 'pair']), cc = o.curtain ?? pick(PAL.curtain), zc = -0.24;
    if (dress === 'shade') { const h = H * (0.28 + rand() * 0.3); D(blk(W - 0.02, h, 0.015, 0.004), bx0, top - h / 2, zc + 0.03, o.curtain ?? '#FFF0BF'); D(cyl(0.004, 0.16, 5), bx0, top - h - 0.07, zc + 0.04, '#F6EFE0'); D(ring(0.022, 0.006, 12), bx0, top - h - 0.17, zc + 0.04, '#F6EFE0'); }
    if (dress === 'blind') { const n = Math.round(H * (0.5 + rand() * 0.45) / 0.075); for (let i = 0; i < n; i++) D(blk(W - 0.04, 0.012, 0.06, 0.004), bx0, top - 0.05 - i * 0.075, zc + 0.02, '#FFFFFF', { rx: 0.75 }); D(blk(W - 0.04, 0.03, 0.04), bx0, top - 0.05 - n * 0.075, zc + 0.02, '#FFFFFF'); }
    if (dress === 'pair' || dress === 'left') for (const s of dress === 'pair' ? [-1, 1] : [rand() < 0.5 ? -1 : 1]) D(drape(W * (dress === 'pair' ? 0.5 : 0.72), H - 0.02, { folds: dress === 'pair' ? 3 : 4, gather: o.small ? 0.25 : 0.55, keep: s }), bx0 + s * W * (dress === 'pair' ? 0.25 : 0.14), top + 0.02, zc, cc);
    if (dress === 'pair') D(drape(W + 0.1, 0.24, { folds: 7, deep: 0.02 }), bx0, top + 0.03, zc + 0.05, cc);

    // sill
    if (o.loose) looseLedge(x1 - 0.2, x2 + 0.2, sy, 0.22);
    else {
      stone(x1 - 0.2, x2 + 0.2, sy - 0.12, sy, -0.14, 0.22, { bevel: 0.03 });
      if (!o.small) for (const s of [-1, 1]) S(consoleGeo(0.14, 0.17, 0.1), bx0 + s * (hw + 0.02), sy - 0.115, 0, weatherTone());
      if (!o.flower) hold(x1 - 0.14, x2 + 0.14, sy, 0.22, 'stone');
      stains.push([x1 - 0.12, sy - 0.12, 0.26, 0.5 + rand() * 0.6], [x2 - 0.14, sy - 0.12, 0.26, 0.4 + rand() * 0.6], [bx0 - 0.25, sy - 0.12, 0.5, 0.25 + rand() * 0.3]);
    }
    if (o.flower) flowerBox(bx0, sy, W, o.flower);
    if (o.shutters) for (const s of [-1, 1]) shutter(bx0 + s * (hw + 0.08 + W * 0.25), sy - 0.02, top + 0.02, W * 0.46, o.shutters, s > 0 && o.askew ? 0.07 : 0);
    if (o.grille) {
      const gy1 = sy + 0.06, gy2 = top - 0.04;
      for (let x = x1 + 0.1; x < x2; x += 0.2) { tube([[x, gy1, 0.1], [x, gy1 + 0.2, 0.17], [x, gy1 + 0.45, 0.17], [x, gy2, 0.15]], 0.016, PAL.metal, 'solid', 7); S(memo('spear', () => turned([[0.012, 0], [0.03, 0.03], [0, 0.11]], 8)), x, gy2, 0.15, PAL.metal); }
      for (const y of [sy + 0.5, sy + 1.1]) { bx(x1 - 0.04, x2 + 0.04, y - 0.03, y + 0.03, 0.13, 0.2, PAL.metal, { bevel: 0.012 }); for (const s of [-1, 1]) rod([bx0 + s * (hw + 0.02), y, 0], [bx0 + s * (hw + 0.02), y, 0.16], 0.022, PAL.metal); hold(x1, x2, y + 0.03, 0.2, 'metal'); }
      for (const s of [-1, 1]) D(ring(0.09, 0.014, 18), bx0 + s * 0.1, sy + 0.8, 0.17, PAL.metal);
    }
    if (o.juliet) {
      const y = sy + 0.7, a = x1 - 0.1, b = x2 + 0.1;
      S(cyl(0.032, 1), (a + b) / 2, y - 0.032, 0.33, PAL.metal, { rz: Math.PI / 2, sy: b - a + 0.06 });
      bx(a, b, sy + 0.05, sy + 0.09, 0.27, 0.32, PAL.metal, { bevel: 0.01, body: false });
      for (let i = 0, n = 9; i <= n; i++) { const x = lerp(a, b, i / n); tube([[x, sy + 0.06, 0.29], [x, sy + 0.22, 0.4], [x, sy + 0.45, 0.38], [x, y - 0.04, 0.33]], 0.013, PAL.metal, 'decor', 6); }
      for (const s of [a, b]) { rod([s, y - 0.032, 0], [s, y - 0.032, 0.33], 0.025, PAL.metal); rod([s, sy + 0.07, 0], [s, sy + 0.07, 0.3], 0.02, PAL.metal); }
      hold(x1 - 0.08, x2 + 0.08, y, 0.36, 'metal');
      k.solidBox(x1 - 0.12, x2 + 0.12, sy, y, 0.36);
      pot(x1 + 0.22, sy, 0.13, 0.9, 1); flower(x1 + 0.2, sy + 0.5, 0.2, 0.13, '#FF5C8A'); flower(x1 + 0.32, sy + 0.42, 0.22, 0.12, '#FFE14D');
    }
    if (o.awning) awningAt(bx0, top + 0.08, W + 0.3, o.awning);
    if (o.ac) acUnit(bx0 + (o.acOff ?? 0), sy, x1, x2);
    if (o.small) vent(bx0, y0 + 0.75, 0.45, o.ventH ?? 0.3);
    if (o.plantPot) { pot(bx0 + 0.35, sy, 0.1, 1, 0); flower(bx0 + 0.3, sy + 0.44, 0.2, 0.12, '#FF5C8A'); flower(bx0 + 0.43, sy + 0.36, 0.22, 0.1, '#FFFFFF'); potSpots.push([bx0 + 0.35, sy + 0.1]); }
    return { x: bx0, sy, top, W, mid };
  }

  function flowerBox(x, y, W, color) {
    const w = W - 0.04;
    bx(x - w / 2, x + w / 2, y, y + 0.17, 0.02, 0.235, PAL.wood, { bevel: 0.02, wear: 0.008 });
    bx(x - w / 2 - 0.02, x + w / 2 + 0.02, y + 0.16, y + 0.22, 0.0, 0.26, '#DDB27A', { bevel: 0.018 });
    for (const s of [-0.28, 0, 0.28]) S(blk(0.2, 0.08, 0.02, 0.008), x + s, y + 0.085, 0.235, '#B98A54');
    hold(x - w / 2 + 0.04, x + w / 2 - 0.04, y + 0.22, 0.26, 'wood');
    for (let i = 0; i < 4; i++) plant(x - 0.4 + i * 0.27 + rand() * 0.05, y + 0.27 + (i % 2) * 0.05 + rand() * 0.03, 0.1 + (i % 2) * 0.03, 0.34 + rand() * 0.09, i % 2);
    for (const [dx, dy] of [[-0.42, 0.42], [-0.3, 0.5], [-0.2, 0.37], [0.1, 0.45], [0.19, 0.53], [0.44, 0.4], [0.33, 0.35]]) flower(x + dx, y + dy + 0.03, 0.25 + rand() * 0.05, 0.13 + rand() * 0.04, rand() < 0.2 ? '#FFFFFF' : color);
    for (const s of [-0.45, 0.4]) D(ivy([[0, 0, 0], [0.03, -0.08, 0.05], [0.0, -0.3 - rand() * 0.12, 0.02]], { seed: Math.floor(rand() * 90), per: 30, size: 0.09, spread: 0.05 }), x + s, y + 0.24, 0.26);
    potSpots.push([x + 0.3, y + 0.3]);
  }

  function shutter(x, y1, y2, w, color, tilt) {
    const h = y2 - y1, dark = new THREE.Color(color).multiplyScalar(0.72), geo = memo(`sh${w},${h.toFixed(2)}`, () => {
      const parts = [place(blk(w, h, 0.012, 0.004), 0, 0, 0.006)];
      for (const s of [-1, 1]) parts.push(place(blk(0.05, h, 0.04, 0.008), s * (w / 2 - 0.025), 0, 0.02));
      for (const [y, t] of [[h / 2 - 0.035, 0.07], [-h / 2 + 0.045, 0.09], [0.02, 0.07]]) parts.push(place(blk(w, t, 0.04, 0.008), 0, y, 0.02));
      return join(parts);
    });
    S(geo, x, (y1 + y2) / 2, 0.003, color, { rz: tilt });
    const n = Math.floor(h / 0.105);
    for (let i = 1; i < n; i++) { const y = -h / 2 + i * h / n; if (Math.abs(y - 0.02) < 0.06 || y < -h / 2 + 0.1 || y > h / 2 - 0.08) continue; D(blk(w - 0.1, 0.055, 0.012, 0.004), x - Math.sin(tilt) * y, (y1 + y2) / 2 + y, 0.026, dark, { rx: 0.55, rz: tilt }); }
    for (const s of [-1, 1]) D(blk(0.09, 0.03, 0.02, 0.006), x + s * (w / 2 - 0.03), (y1 + y2) / 2 + s * h * 0.36, 0.045, PAL.metal);
  }

  function awningAt(cx, y, w, colors) {
    S(awningGeo(w, 0.555, 0.46, Math.round(w / 0.19), colors), cx, y - 0.03, 0);
    S(cyl(0.022, 1), cx, y - 0.04, 0.54, PAL.metal, { rz: Math.PI / 2, sy: w });
    for (const s of [-1, 1]) { rod([cx + s * (w / 2 - 0.03), y - 0.04, 0.54], [cx + s * (w / 2 - 0.03), y - 0.42, 0.01], 0.014, PAL.metal, 'decor'); bolt(cx + s * (w / 2 - 0.03), y - 0.42, 0.01); }
    hold(cx - w / 2 + 0.05, cx + w / 2 - 0.05, y - 0.02, 0.56, 'plastic');
    k.solidBox(cx - w / 2, cx + w / 2, y - 0.1, y + 0.45, 0.56);
  }

  const acGeo = memo('ac', () => {
    const w = 0.72, h = 0.46, d = 0.58, parts = [place(blk(w, h - 0.02, d, 0.035), 0, h / 2, d / 2), place(blk(w + 0.03, 0.03, d - 0.02, 0.012), 0, h - 0.015, d / 2)];
    const dark = g => paint(g, () => '#6E7079');
    parts.push(dark(place(blk(0.47, 0.31, 0.02, 0.008), -0.09, 0.225, d)));
    for (let i = 0; i < 6; i++) parts.push(place(blk(0.46, 0.026, 0.04, 0.008), -0.09, 0.1 + i * 0.051, d + 0.008, { rx: 0.5 }));
    parts.push(paint(place(blk(0.13, 0.31, 0.014, 0.006), 0.255, 0.225, d + 0.002), () => '#F3EEDD'));
    for (const y of [0.3, 0.2]) parts.push(dark(place(cyl(0.034, 0.03, 14), 0.255, y, d + 0.02, { rx: Math.PI / 2 })));
    parts.push(paint(place(blk(0.07, 0.025, 0.02, 0.005), 0.255, 0.11, d + 0.006), () => '#FF4D6D'));
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) parts.push(dark(place(blk(0.012, 0.035, 0.26, 0.004), s * (w / 2 + 0.002), 0.14 + i * 0.07, d * 0.6)));
    return join(parts);
  });
  function acUnit(x, sy, x1, x2) {
    const w = 0.72, h = 0.46, d = 0.58;
    S(acGeo, x, sy, 0, pick(['#F0EBDC', '#E6E4DA', '#EFE6CC']));
    k.solidBox(x - w / 2, x + w / 2, sy, sy + h, d);
    for (const [a, b] of [[x1 + 0.02, x - w / 2], [x + w / 2, x2 - 0.02]]) for (let q = a; q < b - 0.02; q += 0.05) S(blk(Math.min(0.045, b - q), h, 0.03, 0.012), q + 0.022, sy + h / 2, -0.09, '#D8D2C0'); // folding side panels
    shields.push([x1, x2, sy, sy + h, -0.11]);
    for (const s of [-0.28, 0.28]) {
      bx(x + s - 0.022, x + s + 0.022, sy - 0.035, sy + 0.005, 0, 0.53, PAL.metal, { bevel: 0.006, body: false });
      rod([x + s, sy - 0.02, 0.47], [x + s, sy - 0.46, 0.015], 0.02, PAL.metal);
      bx(x + s - 0.045, x + s + 0.045, sy - 0.54, sy - 0.38, 0, 0.022, PAL.metal, { bevel: 0.008 }); bolt(x + s, sy - 0.49, 0.026, PAL.zinc, 0.013);
    }
    tube([[x + 0.18, sy + 0.02, 0.1], [x + 0.19, sy - 0.08, 0.06], [x + 0.2, sy - 0.3, 0.04], [x + 0.21, sy - 0.44, 0.07]], 0.014, '#F6EFE0', 'decor', 7);
    drips.push([x + 0.21, sy - 0.45, 0.08]);
    hold(x - w / 2 + 0.05, x + w / 2 - 0.05, sy + h, d, 'metal');
    stains.push([x + 0.14, sy - 0.42, 0.14, 1.5 + rand() * 0.8, 'rust']);
  }

  // iron ledge: a bolted plate, a small shelf and a scroll that carries it
  function smallLedge(x, y, z, w, mat) {
    bx(x - w / 2 - 0.03, x + w / 2 + 0.03, y - 0.3, y - 0.0, 0, 0.022, PAL.acDark, { bevel: 0.01 });
    bx(x - w / 2, x + w / 2, y - 0.055, y, 0, z, PAL.metal, { bevel: 0.014 });
    S(outward(plate([[0, 0], [z * 0.9, 0], ...spline([[z * 0.86, -0.04], [z * 0.6, -0.08], [z * 0.32, -0.13], [z * 0.24, -0.21]], 8), [0, -0.23]], 0.045, { bevel: 0.008 })), x, y - 0.05, 0, PAL.metal);
    for (const s of [-1, 1]) bolt(x + s * w * 0.42, y - 0.25, 0.024, PAL.zinc, 0.016);
    stains.push([x - 0.06, y - 0.3, 0.12, 0.35 + rand() * 0.4, 'rust']);
    return hold(x - w / 2 + 0.02, x + w / 2 - 0.02, y, z, mat);
  }

  // the holds that matter in the hard passages: a bleached brick pushed out of the wall, rubbed white
  const keyBrick = memo('keyBrick', () => { const c = new THREE.Color(), g = join([place(block(0.34, 0.15, 0.24, { bevel: 0.02, wear: 0.018, seed: 4, cell: 0.08 }), 0, -0.075, 0.08)]); return paint(g, (x, y, z) => c.set(fbm(x * 9 + 4, z * 9 + y * 5) + (y > -0.03 ? 0.22 : 0) > 0.56 ? '#FFFFFF' : '#FFC38F')); });
  function proudBrick(x, y) {
    S(keyBrick, x, y, 0); S(blk(0.42, 0.22, 0.02, 0.004), x, y - 0.075, 0, '#8E3B2C');
    chalk.push([x, y]);
    return hold(x - 0.15, x + 0.15, y, 0.2, 'stone');
  }
  // a plain iron hook left over from an older sign
  function hook(x, y) {
    bx(x - 0.07, x + 0.07, y - 0.2, y + 0.04, 0, 0.025, PAL.iron, { bevel: 0.008 }); for (const dy of [-0.15, 0]) bolt(x, y + dy - 0.01, 0.027, PAL.zinc, 0.013);
    bx(x - 0.11, x + 0.11, y - 0.05, y, 0, 0.17, PAL.iron, { bevel: 0.016 });
    stains.push([x - 0.05, y - 0.2, 0.1, 0.45, 'rust']);
    return hold(x - 0.09, x + 0.09, y, 0.17, 'metal');
  }

  function looseLedge(x1, x2, y, z) {
    const h = hold(x1 + 0.06, x2 - 0.06, y, z, 'stone', 'loose'), w = x2 - x1, r = rng(Math.floor(x1 * 100 + y * 1000));
    const parts = [block(w, 0.12, z, { bevel: 0.026, wear: 0.03, seed: 1 + Math.floor(r() * 9), cell: 0.12 })], ink = g => paint(g, () => '#5C4A44');
    for (let c = 0, n = w > 0.8 ? 3 : 1; c < n; c++) { // cracks run over the front, wide enough to read
      let px = (n > 1 ? -w / 2 + w * (c + 0.6) / n : 0) + (r() - 0.5) * 0.1, py = 0.066;
      for (let i = 0; i < 3; i++) { const nx = px + (i % 2 ? -1 : 1) * (0.035 + r() * 0.03), ny = py - 0.044; parts.push(ink(place(blk(0.016 - i * 0.003, Math.hypot(nx - px, ny - py) + 0.012, 0.012, 0.003), (px + nx) / 2, (py + ny) / 2, z / 2 + 0.008, { rz: Math.atan2(px - nx, py - ny) + Math.PI }))); px = nx; py = ny; }
    }
    const m = mesh(join(parts), (x1 + x2) / 2, y - 0.06, z / 2, paintMat({ color: '#F0DDB8' }), { prop: false });
    m.rotation.z = 0.025;
    k.looseMesh(h, m);
    cracks.push([(x1 + x2) / 2 + Math.min(0.12, w * 0.3), y - 0.1, 1], [(x1 + x2) / 2 - Math.min(0.1, w * 0.3), y - 0.1, -1]);
    return h;
  }

  // socketed cast-iron pipe with eared straps
  const collar = memo('collar', () => turned([[0.07, -0.1], [0.095, -0.09], [0.098, 0.05], [0.112, 0.06], [0.112, 0.1], [0.07, 0.11]], 18)), strap = memo('strap', () => join([turned([[0.075, -0.05], [0.093, -0.05], [0.093, 0.05], [0.075, 0.05]], 18), ...[-1, 1].map(s => place(blk(0.09, 0.1, 0.03, 0.01), s * 0.125, 0, -0.105))]));
  function pipe(x, y1, y2, clamps, color = PAL.pipe) {
    S(cyl(0.07, 1, 18), x, (y1 + y2) / 2, 0.13, color, { sy: y2 - y1 });
    for (let y = y1 + 0.35; y < y2 - 0.2; y += 1.8) S(collar, x, y, 0.13, color);
    k.solidCap(x, y1, x, y2, 0.07, 0.13);
    for (const y of clamps) { S(strap, x, y, 0.13, PAL.metal); for (const s of [-1, 1]) bolt(x + s * 0.13, y, 0.042, PAL.zinc, 0.016); hold(x - 0.1, x + 0.1, y + 0.05, 0.23, 'metal'); }
  }
  const elbow = (x, y, color) => { tube([[x, y + 0.3, 0.13], [x, y + 0.12, 0.13], [x, y + 0.04, 0.2], [x, y + 0.02, 0.34]], 0.075, color, 'solid', 16); S(memo('lip', () => new THREE.TorusGeometry(0.078, 0.016, 8, 18)), x, y + 0.02, 0.34, color); };
  const broken = (x, y, color) => { S(memo('jag', () => { const g = new THREE.CylinderGeometry(0.075, 0.072, 0.16, 18, 1, true), p = g.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setY(i, 0.05 + 0.055 * Math.sin(i * 2.6) + 0.03 * Math.sin(i * 0.7)); return crease(g, 0.6); }), x, y, 0.13, color, { rx: 0.06 }); S(cyl(0.06, 0.02), x, y - 0.06, 0.13, '#2A2E3A'); };

  function anchor(x, y) {
    S(star, x, y, 0, PAL.iron, { s: 1.12, rz: (rand() - 0.5) * 0.4 });
    S(blk(0.17, 0.12, 0.08, 0.02), x, y, 0.1, PAL.metal);
    S(cyl(0.028, 0.05, 8), x, y, 0.15, PAL.zinc, { rx: Math.PI / 2 });
    hold(x - 0.08, x + 0.08, y + 0.06, 0.14, 'metal');
    stains.push([x - 0.05, y - 0.16, 0.1, 0.4 + rand() * 0.5, 'rust']);
  }

  function vent(x, y, w = 0.6, h = 0.4) {
    bx(x - w / 2 + 0.03, x + w / 2 - 0.03, y - h + 0.03, y, 0, 0.012, '#3A4152', { bevel: 0.004 });
    for (const s of [-1, 1]) bx(x + s * (w / 2 - 0.025) - 0.025, x + s * (w / 2 - 0.025) + 0.025, y - h, y, 0, 0.07, PAL.zinc, { bevel: 0.01 });
    bx(x - w / 2, x + w / 2, y - h, y - h + 0.05, 0, 0.07, PAL.zinc, { bevel: 0.01 });
    for (let i = 1; i < 5; i++) D(blk(w - 0.08, 0.075, 0.014, 0.005), x, y - h + 0.03 + i * (h - 0.05) / 5, 0.045, '#D5D9DE', { rx: -0.65 });
    S(memo(`hood${w}`, () => moulding([[0.07, -0.05], [0.14, -0.02], [0.14, 0.03], [0.05, 0.06]], w + 0.06, { depth: 0 })), x, y + 0.03, 0, PAL.zinc);
    hold(x - w / 2 + 0.02, x + w / 2 - 0.02, y + 0.06, 0.14, 'metal');
    stains.push([x - w * 0.35, y - h, w * 0.7, 0.4 + rand() * 0.3]);
  }

  const baluster = memo('baluster', () => turned([[0.014, 0], [0.014, 0.3], [0.03, 0.34], [0.034, 0.4], [0.03, 0.46], [0.014, 0.5], [0.014, 0.98]], 8));
  function railing(x1, x2, y, z, cp, ornate) {
    const zc = z - 0.01, n = Math.round((x2 - x1) / 0.28);
    S(memo(`rail${(x2 - x1).toFixed(2)}`, () => moulding([[-0.04, 0.985], [0.03, 0.985], [0.04, 1.01], [0.034, 1.04], [0.015, 1.05]], x2 - x1 + 0.08, { depth: 0.045 })), (x1 + x2) / 2, y, zc, PAL.metal);
    bx(x1, x2, y + 0.08, y + 0.115, zc - 0.02, zc + 0.015, PAL.metal, { bevel: 0.008, body: false });
    for (let i = 0; i <= n; i++) { const x = lerp(x1, x2, i / n); if (ornate) S(baluster, x, y, zc, PAL.metal); else rod([x, y, zc], [x, y + 0.98, zc], 0.014, PAL.metal); }
    for (let i = 0; i < n; i++) { const x = lerp(x1, x2, (i + 0.5) / n); if (ornate) D(ring(0.1, 0.011, 18), x, y + 0.865, zc, PAL.metal); else if (i % 5 === 2) for (const s of [-1, 1]) D(blk(0.022, 0.78, 0.014, 0.004), x, y + 0.53, zc, PAL.metal, { rz: s * 0.37 }); else if (i % 5 === 0) for (const s of [-1, 1]) D(ring(0.055, 0.011, 14, 5), x, y + 0.53 + s * 0.055, zc, PAL.metal, { rz: s > 0 ? -1.2 : 1.9 }); }
    for (const sx of [x1, x2]) {
      bx(sx - 0.025, sx + 0.025, y, y + 1.03, zc - 0.025, zc + 0.025, PAL.metal, { bevel: 0.01, body: false });
      S(memo('finial', () => turned([[0.03, 0], [0.018, 0.02], [0.042, 0.06], [0.036, 0.1], [0, 0.13]], 14)), sx, y + 1.04, zc, PAL.metal);
      bx(sx - 0.02, sx + 0.02, y + 0.99, y + 1.03, 0, z, PAL.metal, { bevel: 0.01, body: false });
      for (let q = 0.22; q < z - 0.1; q += 0.24) rod([sx, y, q], [sx, y + 1, q], 0.013, PAL.metal);
    }
    return hold(x1 + 0.05, x2 - 0.05, y + 1.05, z + 0.03, 'metal', 'normal', cp);
  }

  function cable(x1, y1, x2, y2, drop, z = 0.12) {
    const pts = sag([x1, y1, z], [x2, y2, z], drop, 6);
    tube(pts, 0.03, '#2A2E3A');
    for (let i = 0; i < 6; i++) k.hold(pts[i][0], pts[i][1] + 0.025, pts[i + 1][0], pts[i + 1][1] + 0.025, z, 'plastic');
    for (const [x, y] of [[x1, y1], [x2, y2]]) { S(memo('knob', () => turned([[0.05, 0], [0.05, 0.05], [0.028, 0.07], [0.05, 0.1], [0.03, 0.15], [0, 0.16]], 14)), x, y, 0, '#F6EFE0', { rx: Math.PI / 2 }); }
  }

  const textMesh = (w, h, pw, ph, draw, mat = 'toon') => {
    const map = canvasTex(pw, ph, draw), m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat === 'basic' ? new THREE.MeshBasicMaterial({ map, transparent: true }) : toon('#fff', { map, transparent: true }));
    m.userData.prop = true;
    return m;
  };
  // things pegged to a line: they swing about their top edge
  const hang = (kind, x, y, z, color, o = {}) => { const m = mesh(garments[kind], x, y, z, cloth(color)); m.scale.setScalar(o.s ?? 1); m.rotation.y = o.ry ?? 0; swinging.push([m, o.amp ?? 0.12, rand() * 6, y]); for (const s of [-1, 1]) if (kind !== 'sock') D(blk(0.018, 0.06, 0.03, 0.005), x + s * 0.13, y + 0.012, z, '#FFE14D'); return m; };

  // =========================================================
  // GROUND FLOOR — "STREET"
  // =========================================================
  hold(-14, 14, 0, 0.3, 'stone', 'normal', 0);
  {
    const W = 2048, H = 192, X = 40 / W, slab = canvasTex(W, H, (g, w, h) => { // 40 x 3.75 m of pavement
      g.fillStyle = PAL.sidewalk; g.fillRect(0, 0, w, h);
      const r = rng(31), m = 1 / X;
      for (let i = 0; i < 27; i++) for (let j = 0; j < 2; j++) { g.fillStyle = pick(['#D3CEC3', '#DAD5CA', '#CBC5B8', '#D3CEC3']); g.fillRect(i * 1.5 * m, j * h / 2, 1.5 * m, h / 2); }
      g.fillStyle = '#ADA698'; for (let i = 0; i < 27; i++) g.fillRect(i * 1.5 * m, 0, 2.5, h); g.fillRect(0, h / 2 - 1, w, 2.5);
      g.strokeStyle = '#ADA698'; g.lineWidth = 2; for (let i = 0; i < 9; i++) { let x = r() * w, y = r() * h; g.beginPath(); g.moveTo(x, y); for (let q = 0; q < 5; q++) g.lineTo(x += (r() - 0.4) * 40, y += (r() - 0.5) * 40); g.stroke(); }
      g.fillStyle = '#B7AFA0'; for (let i = 0; i < 70; i++) { g.beginPath(); g.ellipse(r() * w, r() * h, 2 + r() * 3, 2 + r() * 2, 0, 0, 7); g.fill(); }
      g.strokeStyle = '#FF8FB1'; g.lineWidth = 3; g.font = `26px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      for (let i = 0; i < 7; i++) { const two = i % 3 === 2, x = (15.2 + i * 0.62) * m; g.strokeStyle = g.fillStyle = ['#FF8FB1', '#7FD1FF', '#FFFFFF'][i % 3]; for (const s of two ? [-0.31, 0.31] : [0]) { g.strokeRect(x, h * 0.62 + s * m - 0.29 * m, 0.58 * m, 0.58 * m); } if (!two) g.fillText(i + 1, x + 0.29 * m, h * 0.62); }
    });
    const walk = mesh(new THREE.PlaneGeometry(40, 3.75), 0, 0, 1.87, toon('#fff', { map: slab }), { prop: false }); walk.rotation.x = -Math.PI / 2; walk.castShadow = false;
    const road = mesh(new THREE.PlaneGeometry(90, 26), 0, -0.2, 17, toon('#fff', { map: canvasTex(1024, 296, (g, w, h) => {
      g.fillStyle = PAL.asphalt; g.fillRect(0, 0, w, h); const r = rng(8);
      for (let i = 0; i < 14; i++) { g.fillStyle = r() < 0.5 ? '#34343C' : '#42424B'; g.beginPath(); g.ellipse(r() * w, r() * h, 20 + r() * 60, 6 + r() * 16, 0, 0, 7); g.fill(); }
      g.fillStyle = '#F6EFE0'; for (let x = 10; x < w; x += 60) g.fillRect(x, 70, 30, 4); g.fillStyle = '#FFD35C'; g.fillRect(0, 9, w, 4);
    }) })); road.rotation.x = -Math.PI / 2; road.castShadow = false;
    bx(-20, 20, -0.24, -0.02, 3.4, 3.75, '#8C8478', { body: false });
    for (let x = -20; x < 20; x += 2) bx(x + 0.01, x + 1.99, -0.24, 0.012, 3.68, 3.92, pick(['#BDB7AA', '#C7C1B4', '#B3AD9F']), { bevel: 0.035, wear: 0.014, seed: 1 + ((x + 20) % 6) / 2, body: false });
  }

  // cast-iron shop front
  const SG = 0.62, ST = 2.8;
  shopOpenings.push([-4.5, 4.5, SG, ST], [-0.72, 0.72, 0.04, SG + 0.1], [-6.6, -5.4, 0.0, 2.5]);
  for (const [a, b] of [[-4.6, -0.75], [0.75, 4.6]]) {
    bx(a, b, 0, 0.14, 0, 0.17, PAL.shop, { bevel: 0.02 }); bx(a, b, 0.5, SG, -0.02, 0.17, '#3C4358', { bevel: 0.025, body: false }); k.solidBox(a, b, 0, SG, 0.16);
    bx(a, b, 0.14, 0.5, 0, 0.1, PAL.shop, { body: false });
    for (let i = 0; i < 3; i++) { const w = (b - a) / 3, x = a + w * (i + 0.5); D(plate([[-w / 2 + 0.1, -0.13], [w / 2 - 0.1, -0.13], [w / 2 - 0.1, 0.13], [-w / 2 + 0.1, 0.13]], 0.05, { bevel: 0.014, holes: [[[-w / 2 + 0.15, -0.08], [w / 2 - 0.15, -0.08], [w / 2 - 0.15, 0.08], [-w / 2 + 0.15, 0.08]]] }), x, 0.32, 0.11, '#4D566F'); D(ball(10), x, 0.32, 0.1, PAL.pink, { sx: 0.1, sy: 0.1, sz: 0.05 }); }
  }
  hold(-4.5, 4.5, SG, 0.16, 'stone');
  const colonnette = memo('colonnette', () => turned([[0.065, 0], [0.065, 0.05], [0.045, 0.08], [0.036, 0.12], [0.036, 1.86], [0.05, 1.9], [0.04, 1.94], [0.07, 2.04], [0.07, 2.18]], 14));
  for (const [a, b] of [[-4.5, -0.75], [0.75, 4.5]]) for (let i = 0; i <= 3; i++) S(colonnette, lerp(a, b, i / 3), SG, 0.05, '#4D566F');
  for (const [a, b] of [[-4.5, -0.75], [0.75, 4.5], [-0.72, 0.72]]) {
    bx(a, b, 2.1, 2.18, -0.05, 0.12, '#4D566F', { bevel: 0.016, body: false });
    glassAt(a, b, a < -0.7 && b > 0.7 ? 0.05 : a === -0.72 ? 0.05 : SG, ST, -0.02, 2);
    for (let i = 1, n = Math.round((b - a) / 0.32); i < n; i++) D(blk(0.016, 0.6, 0.02, 0.004), lerp(a, b, i / n), 2.48, 0, '#4D566F');
  }
  hold(-4.45, 4.45, 2.18, 0.12, 'metal');
  // door
  for (const s of [-1, 1]) {
    for (const x of [0.03, 0.66]) bx(Math.min(s * x, s * (x + 0.06)), Math.max(s * x, s * (x + 0.06)), 0.03, 2.1, -0.03, 0.045, '#FF4D6D', { bevel: 0.012, body: false });
    bx(Math.min(s * 0.05, s * 0.7), Math.max(s * 0.05, s * 0.7), 0.03, 0.42, -0.03, 0.035, '#FF4D6D', { bevel: 0.015 }); bx(Math.min(s * 0.05, s * 0.7), Math.max(s * 0.05, s * 0.7), 2.02, 2.1, -0.03, 0.035, '#FF4D6D', { bevel: 0.012 });
  }
  rod([-0.56, 1.03, 0.11], [0.56, 1.03, 0.11], 0.032, '#DDE1E8');
  for (const x of [-0.5, 0.5]) S(blk(0.05, 0.13, 0.1, 0.014), x, 1.03, 0.06, '#C9CCD2');
  hold(-0.5, 0.5, 1.06, 0.14, 'metal');

  // the deli itself: tiles, shelves of tins and bottles, fruit in the window, someone behind the counter
  room(-4.6, 4.6, 0.02, 3.1, -3.2, -0.17, '#FFE3A8');
  {
    const tiles = textMesh(9.2, 0.66, 1024, 74, (g, w, h) => { g.fillStyle = '#FFF6E0'; g.fillRect(0, 0, w, h); for (let i = 0; i < 42; i++) for (let j = 0; j < 3; j++) if ((i + j) % 2) { g.fillStyle = j === 1 ? '#7FD1FF' : '#FF8FB1'; g.fillRect(i * w / 42, j * h / 3, w / 42, h / 3); } }, 'basic'); tiles.position.set(0, 2.62, -3.19); root.add(tiles);
    const tin = cyl(0.07, 0.17, 12), jar = memo('jar', () => turned([[0, 0], [0.065, 0], [0.07, 0.13], [0.03, 0.2], [0.03, 0.27], [0, 0.27]], 10)), pack = blk(0.15, 0.24, 0.1, 0.008), cols = ['#FF4D6D', '#FFE14D', '#7FD1FF', '#46AE5C', '#FFFFFF', '#FF9A3D', '#8E7CF0'];
    for (const [a, b] of [[-4.3, -1.5], [1.0, 4.3]]) for (const y of [0.95, 1.42, 1.89]) {
      R(blk(b - a, 0.04, 0.34, 0.008), (a + b) / 2, y, -2.95, '#A0673C');
      for (let x = a + 0.12; x < b - 0.1;) { const n = 2 + Math.floor(rand() * 4), kind = Math.floor(rand() * 3), c = pick(cols); for (let i = 0; i < n && x < b - 0.1; i++, x += kind === 2 ? 0.18 : 0.165) { R([tin, jar, pack][kind], x, y + [0.105, 0.02, 0.14][kind], -2.9, c); if (kind === 0) R(cyl(0.072, 0.07, 12), x, y + 0.105, -2.9, '#FFF6E0'); } x += 0.07; }
    }
    // counter with a scale and a clerk
    bx(-3.2, -1.2, 0.02, 1.02, -2.1, -1.5, '#2FA58F', { layer: 'room', bevel: 0.02 }); bx(-3.28, -1.12, 1.02, 1.09, -2.16, -1.42, '#F6EFE0', { layer: 'room' });
    R(turned([[0, 0], [0.16, 0], [0.12, 0.1], [0.05, 0.14], [0.05, 0.2], [0.18, 0.24], [0.2, 0.27], [0, 0.27]], 14), -1.5, 1.09, -1.8, '#FF4D6D');
    // crates of fruit stepping up behind the glass
    const fruit = [['#FF9A3D', 0.115], ['#E8372B', 0.105], ['#B8E04C', 0.11], ['#FFE14D', 0.1], ['#8E3B7A', 0.09], ['#FF9A3D', 0.115]];
    for (const [a, sgn] of [[-4.42, 0], [0.86, 3]]) for (let c = 0; c < 6; c++) {
      const row = c < 3 ? 0 : 1, x = a + 0.58 + (c % 3) * 1.2, y = SG + 0.03 + row * 0.24, z = -0.42 - row * 0.44, [fc, fr] = fruit[(c + sgn) % 6];
      if (row === 0 && c % 3 === 1 && sgn) continue;
      for (const [dx, dz, w, d] of [[0, 0.2, 1.1, 0.025], [0, -0.2, 1.1, 0.025], [-0.54, 0, 0.025, 0.4], [0.54, 0, 0.025, 0.4]]) R(blk(w, 0.17, d, 0.006), x + dx, y + 0.07, z + dz, '#C99A62');
      for (let i = 0; i < 9; i++) for (let j = 0; j < 3; j++) R(ball(9), x - 0.47 + i * 0.117 + (j % 2) * 0.04, y + 0.13 + j * 0.035 + rand() * 0.02, z + 0.13 - j * 0.12, tone.clone().set(fc).multiplyScalar(0.92 + rand() * 0.12), { s: fr + 0.012 });
      R(blk(0.24, 0.13, 0.01, 0.003), x, y + 0.09, z + 0.225, '#FFFFFF'); R(blk(0.15, 0.03, 0.01, 0.002), x, y + 0.1, z + 0.232, PAL.pink);
    }
    for (let i = 0; i < 6; i++) { const x = -3.9 + i * 0.4; R(turned([[0, 0], [0.05, 0.02], [0.06, 0.1], [0.055, 0.42], [0.03, 0.5], [0, 0.5]], 10), x, 2.12 - (i % 2) * 0.1, -1.0, i % 3 ? '#C2453E' : '#E88A5C'); R(cyl(0.006, 0.5, 4), x, 2.8, -1.0, '#F6EFE0'); }
    rod([-4.2, 3.0, -1.0], [-1.6, 3.0, -1.0], 0.02, '#A0673C', 'room');
    // window posters
    const bill = (x, y, w, h, bg, fg, lines, rz = 0) => { const m = textMesh(w, h, 256, Math.round(256 * h / w), (g, W, H) => { g.fillStyle = bg; g.fillRect(0, 0, W, H); g.strokeStyle = fg; g.lineWidth = 8; g.strokeRect(10, 10, W - 20, H - 20); g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; lines.forEach((t, i) => { let s = 90; do g.font = `${--s}px ${FONT}`; while (g.measureText(t).width > W - 44); g.fillText(t, W / 2, H * (i + 0.6) / (lines.length + 0.2)); }); }, 'basic'); m.position.set(x, y, -0.055); m.rotation.z = rz; root.add(m); };
    bill(-3.9, 1.72, 0.62, 0.5, '#FFE14D', '#E8372B', ['HOT DOG', '2 FOR $3']); bill(1.35, 1.75, 0.5, 0.62, '#FFFFFF', '#2B5CE6', ['ICED', 'COFFEE', '99¢'], 0.03); bill(3.95, 1.3, 0.6, 0.42, '#FF8FB1', '#1C1C1C', ['BEER', 'LOTTO'], -0.03);
    // clerk
    const c = memo('clerk', () => join([paint(turned([[0, 0], [0.24, 0], [0.25, 0.3], [0.2, 0.5], [0.07, 0.56], [0.06, 0.62], [0, 0.62]], 18), (x, y, z) => (z > 0.05 && Math.abs(x) < 0.15 && y < 0.42 ? '#FF4D6D' : '#FFFFFF')), paint(place(ball(16), 0, 0.74, 0.01, { sx: 0.24, sy: 0.29, sz: 0.25 }), () => '#A9683F'), paint(place(ball(12), 0, 0.69, 0.115, { sx: 0.15, sy: 0.05, sz: 0.05 }), () => '#2A2126'), ...[-1, 1].map(s => paint(place(ball(8), s * 0.05, 0.765, 0.12, { s: 0.026 }), () => '#121212')), paint(place(blk(0.24, 0.1, 0.2, 0.03), 0, 0.89, 0), () => '#FFFFFF')]));
    const clerk = mesh(c, -2.3, 1.05, -2.35, new THREE.MeshBasicMaterial({ vertexColors: true })), arm = mesh(memo('arm', () => paint(tubeGeo([new V3(0, 0, 0), new V3(0.12, -0.05, 0.05), new V3(0.17, 0.2, 0.1)], [0.05, 0.04], { seg: 8 }), (x, y) => (y > 0.08 ? '#A9683F' : '#FFFFFF'))), 0.22, 0.44, 0.03, clerk.material, { parent: clerk });
    const fan = mesh(memo('fan', () => join([turned([[0, -0.08], [0.09, -0.05], [0.09, 0.05], [0.02, 0.07], [0.02, 0.3], [0, 0.3]], 14), ...[0, 1, 2, 3].map(i => place(plate([[0.08, -0.04], [0.75, -0.09], [0.8, 0], [0.75, 0.09], [0.08, 0.04]], 0.02), 0, 0, 0, { rx: -Math.PI / 2 }).applyMatrix4(new THREE.Matrix4().makeRotationY(i * Math.PI / 2)))])), 0.2, 2.62, -1.5, new THREE.MeshBasicMaterial({ color: '#A0673C' }));
    k.anim((dt, t, rig) => { if (rig && rig.pos.y > 9) return; fan.rotation.y = t * 5; const hi = near(rig, 0, 1, 4.5); clerk.position.x = -2.3 + (hi ? 0.5 : Math.sin(t * 0.5) * 0.45); clerk.rotation.y = hi ? 0.35 : Math.cos(t * 0.5) * 0.5; arm.rotation.z = hi ? 0.6 + Math.sin(t * 9) * 0.35 : Math.sin(t * 2) * 0.1 - 0.4; });
  }
  const open = textMesh(0.7, 0.3, 256, 110, (g, w, h) => {
    g.fillStyle = '#1C1C1C'; g.roundRect(4, 4, w - 8, h - 8, 20); g.fill();
    g.strokeStyle = '#FF4D6D'; g.lineWidth = 8; g.roundRect(14, 14, w - 28, h - 28, 14); g.stroke();
    g.fillStyle = '#FF4D6D'; g.font = `70px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('OPEN', w / 2, h / 2 + 4);
  }, 'basic');
  open.position.set(2.6, 1.85, 0.02); root.add(open);

  // awning, sign, lamps over it
  S(awningGeo(9.2, 0.6, 0.47, 16, [PAL.pink, '#FFFFFF'], 0.2), 0, 2.965, 0);
  S(cyl(0.028, 1), 0, 2.945, 0.585, PAL.metal, { rz: Math.PI / 2, sy: 9.2 });
  hold(-4.5, 4.5, 2.98, 0.62, 'metal');
  [[2.82, 2.98, 0.62], [2.98, 3.15, 0.44], [3.15, 3.3, 0.26], [3.3, 3.45, 0.1]].forEach(([a, b, z]) => k.solidBox(-4.6, 4.6, a, b, z));
  const sign = canvasTex(1024, 128, (g, w, h) => {
    g.fillStyle = '#1C1C1C'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#FFFFFF'; g.font = `88px ${FONT}`; g.textBaseline = 'middle';
    g.fillText('CORNER DELI', 40, h / 2 + 4);
    g.fillStyle = '#FF4D6D'; g.fillRect(w - 300, 16, 260, h - 32);
    g.fillStyle = '#FFFFFF'; g.fillText('24H', w - 260, h / 2 + 4);
  });
  bx(-3.6, 3.6, 3.43, 4.03, 0, 0.15, '#1C1C1C', { bevel: 0.02 });
  const signM = mesh(new THREE.PlaneGeometry(7.06, 0.48), 0, 3.73, 0.152, toon('#fff', { map: sign }));
  signM.castShadow = false;
  for (const y of [3.45, 4.005]) bx(-3.63, 3.63, y - 0.025, y + 0.025, 0.05, 0.18, PAL.pink, { bevel: 0.014, body: false });
  for (const s of [-1, 1]) bx(s * 3.6 - 0.03, s * 3.6 + 0.03, 3.42, 4.03, 0.05, 0.18, PAL.pink, { bevel: 0.014, body: false });
  hold(-3.55, 3.55, 4.03, 0.18, 'wood');

  // iron piers either side of the shop and at the corners, with capitals under the first belt
  for (const x of [-7.72, -4.95, 4.95, 7.4]) {
    bx(x - 0.2, x + 0.2, 0, 0.3, 0, 0.09, '#3C4358', { bevel: 0.02 }); bx(x - 0.16, x + 0.16, 0.3, 3.62, 0, 0.045, '#363C4E', { bevel: 0.012 });
    for (const dx of [-0.07, 0.07]) D(blk(0.05, 2.9, 0.03, 0.012), x + dx, 1.98, 0.045, '#4D566F');
    if (x !== -4.95) S(consoleGeo(0.16, 0.36, 0.3), x, 3.98, 0, '#4D566F');
  }

  // apartment entrance
  room(-6.7, -5.3, 0, 2.6, -1.4, -0.17, '#4B3F8F', false);
  glassAt(-6.55, -5.45, 0.02, 2.5, -0.08);
  {
    const door = '#2FA58F', deep = '#1F7F6E';
    for (const x of [-6.57, -5.49]) bx(x - 0.045, x + 0.105 - 0.045, 0, 2.5, -0.1, 0.0, PAL.frame, { bevel: 0.014 });
    bx(-6.55, -5.45, 0.02, 0.62, -0.12, -0.04, door, { bevel: 0.012 }); bx(-6.55, -5.45, 1.93, 2.06, -0.12, -0.03, door, { bevel: 0.012 });
    for (const x of [-6.46, -5.54]) bx(x - 0.06, x + 0.06, 0.02, 2.0, -0.12, -0.035, door, { bevel: 0.012 });
    for (const x of [-6.2, -5.8]) { bx(x - 0.15, x + 0.15, 0.12, 0.52, -0.05, -0.018, deep, { bevel: 0.016 }); }
    for (let x = -6.35; x < -5.6; x += 0.115) D(cyl(0.008, 1.3, 6), x, 1.28, -0.06, PAL.metal);
    for (let i = 0; i < 4; i++) { D(ring(0.085, 0.01, 16), -6 + (i % 2 ? 0.1 : -0.1), 1.1 + Math.floor(i / 2) * 0.36, -0.055, PAL.metal); }
    S(ball(12), -5.6, 1.02, 0.02, '#FFD35C', { s: 0.075 }); bx(-5.63, -5.57, 0.92, 1.12, -0.04, -0.015, '#FFD35C', { bevel: 0.006 });
    stone(-6.85, -5.15, 0, 0.1, 0, 0.42, { body: false });
    trim('course', -6.75, -5.25, 2.6);
    S(run('canopy', [[0.0, -0.04], [0.7, -0.04], [0.75, -0.01], [0.75, 0.08], [0.62, 0.12], [0.0, 0.12]], 1.6, { depth: 0 }), -6, 2.7, 0, deep);
    for (let x = -6.72; x < -5.2; x += 0.16) D(memo('drop', () => turned([[0, -0.1], [0.022, -0.07], [0.03, -0.02], [0.03, 0]], 8)), x, 2.66, 0.73, '#FFD35C');
    for (const s of [-1, 1]) S(consoleGeo(0.42, 0.42, 0.09), -6 + s * 0.68, 2.66, 0, PAL.metal);
    k.solidBox(-6.8, -5.2, 2.7, 2.82, 0.75);
    hold(-6.74, -5.26, 2.82, 0.75, 'metal');
  }
  const num = textMesh(0.42, 0.2, 128, 64, (g, w, h) => {
    g.fillStyle = '#2B5CE6'; g.fillRect(0, 0, w, h); g.strokeStyle = '#FFF'; g.lineWidth = 5; g.strokeRect(5, 5, w - 10, h - 10);
    g.fillStyle = '#FFF'; g.font = `40px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('117', w / 2, h / 2 + 2);
  });
  num.position.set(-6, 3.25, 0.01); root.add(num);
  // door bells
  bx(-4.96, -4.74, 1.2, 1.55, 0, 0.085, '#C9CCD2', { bevel: 0.014 });
  for (let i = 0; i < 6; i++) D(ball(8), -4.9 + (i % 2) * 0.1, 1.27 + Math.floor(i / 2) * 0.09, 0.088, i === 3 ? PAL.pink : '#1C1C1C', { s: 0.035 });
  hold(-4.95, -4.75, 1.55, 0.08, 'plastic');
  // letter boxes
  for (let i = 0; i < 6; i++) { const x = -7.36 + (i % 3) * 0.2, y = 1.16 + Math.floor(i / 3) * 0.24; bx(x - 0.095, x + 0.095, y - 0.112, y + 0.112, 0, 0.1, i === 4 ? '#C9A24B' : '#B08A3E', { bevel: 0.014 }); D(blk(0.12, 0.022, 0.01, 0.003), x, y + 0.055, 0.1, '#1C1C1C'); D(ball(8), x, y - 0.03, 0.1, '#5C4A1F', { s: 0.026 }); }
  S(blk(0.13, 0.09, 0.012, 0.003), -7.13, 1.53, 0.08, '#FFFFFF', { rz: 0.3 });
  hold(-7.45, -6.87, 1.53, 0.1, 'metal');
  // camera over the door
  bx(-6.99, -6.91, 3.12, 3.4, 0, 0.025, PAL.metal, { bevel: 0.01 }); tube([[-6.95, 3.3, 0.02], [-6.95, 3.28, 0.14], [-6.95, 3.14, 0.18]], 0.018, PAL.metal);
  const cctv = mesh(memo('cctv', () => join([paint(place(blk(0.12, 0.12, 0.3, 0.03), 0, 0, 0.1), () => '#FFFFFF'), paint(place(blk(0.15, 0.02, 0.32, 0.008), 0, 0.075, 0.12), () => '#D5D9DE'), paint(place(cyl(0.045, 0.05, 14), 0, 0, 0.26, { rx: Math.PI / 2 }), () => '#1C1C1C'), paint(place(ball(8), 0.03, 0.03, 0.25, { s: 0.02 }), () => '#FF4D6D')])), -6.95, 3.05, 0.17, paintMat());
  cctv.rotation.order = 'YXZ';
  k.anim((dt, t, rig) => { if (!inView(rig, 3)) return; const see = near(rig, -6.9, 2, 7); cctv.rotation.x = 0.35; cctv.rotation.y += ((see ? clamp(Math.atan2(rig.pos.x + 6.95, 1.4), -0.9, 1.1) : Math.sin(t * 0.6) * 0.7) - cctv.rotation.y) * Math.min(1, dt * 3); });
  // wall lantern
  tube([[-7.27, 3.3, 0], [-7.27, 3.42, 0.16], [-7.27, 3.56, 0.34], [-7.27, 3.5, 0.48], [-7.27, 3.4, 0.5]], 0.02, PAL.metal);
  bx(-7.35, -7.19, 3.55, 3.6, 0, 0.5, PAL.metal, { bevel: 0.014, body: false });
  S(turned([[0.0, 0.2], [0.13, 0.13], [0.135, 0.11], [0.1, 0.1]], 14), -7.27, 3.22, 0.5, PAL.metal); R(turned([[0, -0.12], [0.06, -0.1], [0.1, 0], [0.095, 0.1], [0, 0.1]], 14), -7.27, 3.22, 0.5, '#FFF3B0');
  hold(-7.34, -7.2, 3.6, 0.5, 'metal');
  // handbills on the pier
  [['LOST CAT', '#FFE14D', '#1C1C1C'], ['GIG FRI', '#FF4D6D', '#FFFFFF'], ['ROOM 4 RENT', '#FFFFFF', '#2B5CE6']].forEach(([t, bg, fg], i) => {
    const p = textMesh(0.42, 0.56, 128, 170, (g, w, h) => {
      g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = fg; g.font = `24px ${FONT}`; g.textAlign = 'center';
      t.split(' ').forEach((s, j) => g.fillText(s, w / 2, 40 + j * 30));
      for (let j = 0; j < 4; j++) g.fillRect(16, 110 + j * 12, w - 32 - (j % 2) * 30, 5);
      if (!i) { g.beginPath(); g.ellipse(100, 92, 16, 14, 0, 0, 7); g.moveTo(88, 86); g.lineTo(88, 68); g.lineTo(98, 80); g.lineTo(104, 80); g.lineTo(114, 68); g.lineTo(114, 88); g.fill(); }
    });
    p.position.set(4.92 + i * 0.03, 1.55 + i * 0.52, 0.068 + i * 0.002); p.rotation.z = (i - 1) * 0.06; p.scale.setScalar(0.85); root.add(p);
  });

  // service side: dumpster, sacks, meters
  {
    const g1 = '#2F9E6E', g2 = '#23774F', x1 = 4.9, x2 = 7.4;
    S(outward(plate([[0.24, 0], [1.3, 0], [1.45, 0.42], [1.45, 1.14], [0.15, 1.14], [0.15, 0.3]], x2 - x1, { bevel: 0.03 })), (x1 + x2) / 2, 0.12, 0, g1);
    for (let i = 0; i < 6; i++) S(blk(0.07, 0.74, 0.07, 0.018), x1 + 0.2 + i * 0.42, 0.86, 1.46, '#38B27D');
    bx(x1 - 0.03, x2 + 0.03, 1.12, 1.2, 0.13, 1.5, g2, { bevel: 0.025 });
    for (const s of [0, 1]) { bx(x1 + 0.02 + s * 1.24, x1 + 1.22 + s * 1.24, 1.2, 1.31, 0.13, 1.5, s ? '#2A8A5E' : '#28825A', { bevel: 0.05, wear: 0.012 }); for (const dx of [0.35, 0.85]) S(blk(0.12, 0.03, 1.2, 0.014), x1 + dx + s * 1.24, 1.315, 0.8, g2); }
    k.solidBox(x1, x2, 0.1, 1.31, 1.45);
    for (const s of [x1 + 0.0, x2 - 0.0]) S(blk(0.09, 0.14, 0.7, 0.02), s, 0.86, 0.8, g2);
    hold(4.95, 7.35, 1.31, 1.5, 'metal');
    for (const x of [5.2, 7.1]) { S(cyl(0.085, 0.07, 16), x, 0.085, 1.22, '#1C1C1C', { rz: Math.PI / 2 }); S(blk(0.13, 0.1, 0.12, 0.02), x, 0.17, 1.22, PAL.metal); }
    const tag = textMesh(1.0, 0.34, 256, 87, (g, w, h) => { g.font = `42px ${FONT}`; g.fillStyle = '#F6EFE0'; g.textBaseline = 'middle'; g.fillText('NO PARK', 6, h / 2); }, 'toon'); tag.position.set(5.75, 0.36, 1.415); tag.rotation.x = 0.3; tag.scale.setScalar(0.8); root.add(tag);
    const sack = memo('sack', () => { const g = turned([[0, 0], [0.3, 0], [0.42, 0.12], [0.44, 0.3], [0.33, 0.5], [0.1, 0.62], [0.06, 0.68], [0.12, 0.8], [0, 0.78]], 22, 1.2), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), q = 1 + 0.07 * Math.sin(a * 7 + p.getY(i) * 5) * smoothstep(p.getY(i), 0.1, 0.5) + 0.12 * fbm(Math.cos(a) * 2, p.getY(i) * 3, Math.sin(a) * 2); p.setX(i, p.getX(i) * q); p.setZ(i, p.getZ(i) * q); } return crease(g, 1); });
    for (const [x, z, s, c, ry] of [[7.95, 0.85, 0.95, '#3A3F52', 0], [8.5, 1.2, 0.8, '#30354A', 2], [7.85, 1.6, 0.7, '#3A3F52', 4], [8.75, 0.6, 0.86, '#4A5168', 1]]) S(sack, x, 0, z, c, { s, ry });
    S(blk(0.55, 0.42, 0.4, 0.012, 0.012, 3), 9.3, 0.21, 0.6, '#C99A62', { ry: 0.3 });
    // meters
    bx(5.6, 6.5, 1.7, 2.35, 0, 0.26, PAL.zinc, { bevel: 0.03 }); bx(5.56, 6.54, 2.29, 2.35, 0, 0.29, '#D5D9DE', { bevel: 0.014 });
    for (const x of [5.83, 6.27]) { S(turned([[0.17, 0], [0.17, 0.05], [0.14, 0.09], [0, 0.11]], 20), x, 2.05, 0.25, '#DDF1FA', { rx: Math.PI / 2 }); D(blk(0.16, 0.05, 0.012, 0.003), x, 2.09, 0.352, '#1C1C1C'); D(blk(0.012, 0.07, 0.012, 0.003), x, 2.0, 0.352, PAL.pink, { rz: x }); }
    for (const x of [5.75, 6.05, 6.35]) tube([[x, 1.72, 0.1], [x, 1.5, 0.1], [x + 0.02, 1.3, 0.09]], 0.026, PAL.acDark);
    tube([[6.05, 2.34, 0.1], [6.05, 2.6, 0.08], [6.25, 2.72, 0.05], [7.3, 2.74, 0.05], [7.42, 2.85, 0.05], [7.42, 3.6, 0.05]], 0.024, PAL.acDark, 'decor');
    hold(5.64, 6.46, 2.35, 0.26, 'metal');
  }
  vent(7.3, 3.45, 0.5, 0.35);
  const graf = textMesh(2.4, 1.2, 512, 256, (g, w, h) => {
    g.font = `italic 120px ${FONT}`; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.lineWidth = 26; g.strokeStyle = '#7FD1FF'; g.strokeText('GRIP!', 36, h / 2 + 6);
    g.lineWidth = 14; g.strokeStyle = '#1C1C1C'; g.strokeText('GRIP!', 30, h / 2);
    g.fillStyle = '#FF4D6D'; g.fillText('GRIP!', 30, h / 2);
    g.fillStyle = '#7FD1FF'; for (const [x, y, l] of [[120, 178, 40], [260, 178, 56], [380, 178, 30]]) { g.fillRect(x, y, 7, l); g.beginPath(); g.arc(x + 3.5, y + l, 5, 0, 7); g.fill(); }
  }, 'basic');
  graf.position.set(6.1, 3.12, 0.012); graf.scale.setScalar(0.74); graf.rotation.z = 0.06;
  root.add(graf);

  // street furniture: a bishop's crook lamp with a bike, a hydrant running for the children, a cone
  const lampX = -10.5, iron = '#2F5C4E';
  D(turned([[0.26, 0], [0.26, 0.12], [0.2, 0.2], [0.17, 0.55], [0.12, 0.7], [0.14, 0.76], [0.09, 0.86], [0.065, 1.2], [0.05, 4.6], [0.08, 4.64], [0.05, 4.7]], 18), lampX, 0, 3.1, iron);
  tube([[lampX, 4.7, 3.1], [lampX, 5.4, 3.1], [lampX + 0.25, 5.95, 3.1], [lampX + 0.75, 6.02, 3.1], [lampX + 1.02, 5.7, 3.1], [lampX + 1.0, 5.45, 3.1]], [0.05, 0.035], iron, 'decor');
  tube([[lampX, 4.9, 3.1], [lampX + 0.3, 5.05, 3.1], [lampX + 0.42, 5.35, 3.1], [lampX + 0.25, 5.5, 3.1], [lampX + 0.15, 5.36, 3.1]], [0.03, 0.02], iron, 'decor');
  D(turned([[0.0, 0.3], [0.05, 0.3], [0.08, 0.2], [0.26, 0.04], [0.27, 0], [0.2, 0]], 18), lampX + 1.0, 5.15, 3.1, iron); D(turned([[0, -0.16], [0.12, -0.12], [0.17, 0], [0, 0]], 16), lampX + 1.0, 5.15, 3.1, '#FFF3B0');
  for (const dx of [-0.52, 0.52]) { D(ring(0.33, 0.028, 26), lampX + 0.1 + dx, 0.36, 2.7, '#2A2E3A'); for (let i = 0; i < 4; i++) D(cyl(0.005, 0.64, 4), lampX + 0.1 + dx, 0.36, 2.7, '#C9CCD2', { rz: i * Math.PI / 4 }); }
  for (const [a, b] of [[[-0.52, 0.36], [-0.22, 0.84]], [[-0.22, 0.84], [0.38, 0.8]], [[-0.06, 0.34], [0.38, 0.8]], [[-0.06, 0.34], [-0.27, 0.94]], [[-0.52, 0.36], [-0.06, 0.34]], [[0.36, 0.95], [0.52, 0.36]]]) rod([lampX + 0.1 + a[0], a[1], 2.7], [lampX + 0.1 + b[0], b[1], 2.7], 0.022, '#00C48C', 'decor');
  D(blk(0.26, 0.05, 0.13, 0.024), lampX - 0.2, 0.97, 2.7, '#2A2E3A'); tube([[lampX + 0.36, 1.0, 2.95], [lampX + 0.48, 1.02, 2.8], [lampX + 0.48, 1.02, 2.6], [lampX + 0.36, 1.0, 2.45]], 0.018, '#2A2E3A', 'decor');
  const HYD = [9.6, 0, 2.6];
  D(turned([[0.2, 0], [0.2, 0.07], [0.135, 0.09], [0.125, 0.5], [0.17, 0.52], [0.17, 0.57], [0.14, 0.62], [0.1, 0.72], [0.04, 0.76], [0.045, 0.82], [0, 0.82]], 18), ...HYD, '#E8372B');
  for (const s of [-1, 1]) D(turned([[0.075, 0], [0.075, 0.1], [0.09, 0.1], [0.09, 0.15], [0.03, 0.16], [0.03, 0.2], [0, 0.2]], 12), HYD[0] + s * 0.1, 0.4, HYD[2], s < 0 ? '#E8372B' : '#FFD35C', { rz: -s * Math.PI / 2 });
  D(turned([[0.34, -0.03], [0.22, 0.04], [0.15, 0.05], [0.13, 0.12], [0.09, 0.4], [0.05, 0.62], [0.03, 0.68], [0, 0.68]], 18), -9.2, 0.03, 1.8, '#FF7A1A'); D(turned([[0.122, 0.2], [0.095, 0.4], [0.09, 0.4], [0.11, 0.2]], 18), -9.2, 0.03, 1.8, '#FFFFFF');
  { // the open hydrant: a clear arc and a stream of drops that follow it
    const jet = t => [HYD[0] - 0.28 - t * 2.1, 0.42 + t * 1.0 - t * t * 1.42, HYD[2] + 0.1 + t * 0.5];
    const stream = (r0, r1, dz, color) => mesh(tubeGeo([0, 0.2, 0.4, 0.6, 0.86].map(t => { const [x, y, z] = jet(t); return new V3(x, y + dz * 0.35, z + dz); }), t => (r0 + t * r1) * (1 - smoothstep(t, 0.55, 1) * 0.98), { seg: 10, rings: 26 }), 0, 0, 0, toon(color)), water = stream(0.05, 0.12, 0, '#8FD9FF'); stream(0.022, 0.06, 0.09, '#F2FBFF');
    const pool = mesh(new THREE.ShapeGeometry(new THREE.Shape(Array.from({ length: 40 }, (_, i) => { const a = i / 40 * TAU, r = 1 + 0.14 * Math.sin(a * 3 + 1) + 0.07 * Math.sin(a * 7); return new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r); }))), jet(1)[0] - 0.1, 0.008, jet(1)[2], toon('#8FD6FA')); pool.rotation.x = -Math.PI / 2; pool.scale.set(1.25, 0.5, 1); pool.castShadow = false;
    const n = 46, drops = new THREE.InstancedMesh(ball(8), toon('#E4F7FF'), n), m = new THREE.Matrix4(); drops.userData.prop = true; root.add(drops);
    k.anim((dt, t, rig) => { if (!inView(rig, 0)) return; for (let i = 0; i < n; i++) { const u = (t * 0.9 + i / n) % 1.25, a = i * 2.4, [x, y, z] = jet(Math.min(u, 1)), h = u > 1 ? (u - 1) * 4 : 0, s = u > 1 ? 0.12 * (1.1 - h) : 0.035 + u * 0.07 + 0.02 * Math.sin(i * 5), r = u > 1 ? 0.1 + h * 0.6 : 0.05 + u * 0.14; m.makeScale(s, s * 1.2, s).setPosition(x + Math.cos(a) * r, Math.max(0.03, y + Math.sin(a) * r * (u > 1 ? 0 : 1) + (u > 1 ? h * (1 - h) * 1.3 : 0)), z + Math.sin(a) * r); drops.setMatrixAt(i, m); } drops.instanceMatrix.needsUpdate = true; water.scale.y = 1 + Math.sin(t * 17) * 0.015; });
  }

  band(FLOOR0 + 0.1);

  // =========================================================
  // FLOORS 1–2 — EASY: regular bays, lots of features
  // =========================================================
  windowAt(-6, F(1), { plantPot: true, shutters: '#3BB273', askew: true, dress: 'pair', curtain: '#FFE14D', inside: 'frame', lit: false });
  windowAt(-3, F(1), { ac: true, dress: 'blind', lit: false });
  windowAt(0, F(1), { flower: '#FF5C8A', dress: 'pair', curtain: '#C7B8FF', inside: 'shelf', lit: true });
  windowAt(3, F(1), { ac: true, acOff: 0.2, dress: 'shade', inside: 'kitchen', lit: false });
  windowAt(6, F(1), { grille: true, dress: 'left', curtain: '#7FD1FF', inside: 'frame', lit: false });
  windowAt(-6, F(2), { ac: true, head: 'arch', dress: 'shade' });
  windowAt(-3, F(2), { flower: '#FF7A1A', head: 'arch', dress: 'left', curtain: '#B8F28C', inside: 'kitchen', lit: true });
  windowAt(0, F(2), { ac: true, acOff: -0.2, head: 'arch', dress: 'blind', inside: 'frame' });
  const breezy = [windowAt(3, F(2), { awning: ['#2B5CE6', '#FFFFFF'], head: 'arch', open: true, dress: 'none', inside: 'hang', lit: false })];
  windowAt(6, F(2), { ac: true, head: 'arch', dress: 'pair', curtain: '#FF8FB1' });
  band(F(2) + 0.35);
  const clampsEasy = [];
  for (let y = 1.2; y < F(3) + 2.6; y += 0.9) clampsEasy.push(+y.toFixed(2));
  pipe(-7.4, 0.15, F(3) + 2.9, clampsEasy);
  elbow(-7.4, 0.02, PAL.pipe);
  // second downpipe on the right: rusted through above the 2nd floor
  pipe(7.75, 0.15, F(2) + 1.6, [1.6, 3.1, 4.6, 6.1, 7.6], PAL.acDark);
  elbow(7.75, 0.02, PAL.acDark); broken(7.75, F(2) + 1.68, '#8A5A48');
  for (const y of [F(3) + 0.5, F(4) + 0.4]) { bx(7.68, 7.82, y, y + 0.05, 0, 0.2, PAL.metal, { bevel: 0.012 }); S(ring(0.075, 0.014, 14, Math.PI), 7.75, y + 0.03, 0.2, PAL.metal, { rx: -Math.PI / 2, rz: 0 }); stains.push([7.7, y, 0.1, 0.8, 'rust']); }
  smallLedge(1.5, F(1) + 2.0, 0.3, 0.3, 'metal');
  smallLedge(4.5, F(2) + 1.2, 0.3, 0.3, 'metal');

  // HOTEL neon, on scrolled arms, with bulbs that chase round it
  {
    const x1 = -4.8, x2 = -4.2, y1 = F(1) + 0.45, y2 = F(2) - 0.25, X = (x1 + x2) / 2;
    bx(x1, x2, y1, y2, 0.12, 0.3, '#252938', { bevel: 0.045 });
    bx(x1 + 0.04, x2 - 0.04, y2 - 0.02, y2 + 0.0, 0.13, 0.29, PAL.pink, { bevel: 0.006, body: false });
    for (const y of [y1 + 0.3, y2 - 0.3]) { bx(X - 0.05, X + 0.05, y - 0.04, y + 0.04, 0, 0.13, PAL.metal, { bevel: 0.01 }); for (const s of [-1, 1]) tube([[X + s * 0.05, y, 0.03], [X + s * 0.34, y + 0.02, 0.05], [X + s * 0.42, y + 0.14, 0.05], [X + s * 0.34, y + 0.18, 0.05]], [0.02, 0.012], PAL.metal, 'decor', 6); }
    hold(x1 + 0.04, x2 - 0.04, y2, 0.3, 'metal');
    const neon = textMesh(0.4, y2 - y1 - 0.3, 96, 512, (g, w, h) => {
      g.font = `82px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.shadowColor = '#FF4D6D'; g.shadowBlur = 18; g.fillStyle = '#FFD1DC';
      'HOTEL'.split('').forEach((c, i) => g.fillText(c, w / 2, 56 + i * 100));
    }, 'basic');
    neon.position.set(X, (y1 + y2) / 2, 0.305);
    root.add(neon);
    const bulbs = [], n = 14, w = x2 - x1 - 0.1, h = y2 - y1 - 0.1;
    for (let i = 0; i < n; i++) bulbs.push([x1 + 0.05, y1 + 0.05 + h * i / n]); for (let i = 0; i < 4; i++) bulbs.push([x1 + 0.05 + w * i / 4, y2 - 0.05]); for (let i = 0; i < n; i++) bulbs.push([x2 - 0.05, y2 - 0.05 - h * i / n]); for (let i = 0; i < 4; i++) bulbs.push([x2 - 0.05 - w * i / 4, y1 + 0.05]);
    const lamps = scatter(k, ball(8), bulbs.map(([x, y]) => ({ x, y, z: 0.305, s: 0.05 })), { mat: new THREE.MeshBasicMaterial(), prop: true, shadow: false }), on = new THREE.Color('#FFF3B0'), off = new THREE.Color('#A2683A');
    let step = -1;
    k.anim((dt, t, rig) => {
      if (!inView(rig, 6)) return;
      const f = Math.sin(t * 23) + Math.sin(t * 7.1) + Math.sin(t * 1.3) * 1.5, q = Math.floor(t * 6);
      neon.material.opacity = f > 2.8 ? 0.25 : 1;
      if (q === step) return;
      step = q; for (let i = 0; i < bulbs.length; i++) lamps.setColorAt(i, (i + q) % 3 ? on : off);
      lamps.instanceColor.needsUpdate = true;
    });
  }

  // =========================================================
  // FLOOR 3 — BALCONY (checkpoint)
  // =========================================================
  const by = F(3);
  S(run('slab', STONE.slab, 9.2, { depth: 0, wear: 0.008 }), 0, by, 0, weatherTone());
  k.solidBox(-4.6, 4.6, by - 0.3, by, 0.72);
  for (let x = -4.2; x < 4.3; x += 1.4) {
    S(consoleGeo(0.36, 0.55, 0.2), x, by - 0.29, 0, weatherTone());
    k.solidBox(x - 0.1, x + 0.1, by - 0.8, by - 0.3, 0.3);
    k.hold(x, by - 0.72, x, by - 0.36, 0.3, 'stone');
  }
  hold(-4.5, 4.5, by, 0.72, 'stone', 'normal', 1);
  railing(-4.55, 4.55, by, 0.68, 1, true);
  for (const x of [-3, 0, 3]) {
    openings.push([x - 0.6, x + 0.6, by + 0.02, by + 2.5, 0]);
    const f = (a, b, c, d, z1 = -0.1, z2 = -0.04) => bx(a, b, c, d, z1, z2, PAL.frame, { bevel: 0.01, body: false });
    for (const s of [-1, 1]) {
      f(x + s * 0.575 - 0.03, x + s * 0.575 + 0.03, by, by + 2.5, -0.15, -0.01);
      for (const q of [0.05, 0.5]) f(x + s * q - 0.035, x + s * q + 0.035, by + 0.03, by + 1.7);
      f(x + Math.min(s * 0.03, s * 0.53), x + Math.max(s * 0.03, s * 0.53), by + 0.03, by + 0.5); bx(x + s * 0.28 - 0.15, x + s * 0.28 + 0.15, by + 0.12, by + 0.42, -0.05, -0.022, '#E4DDCB', { bevel: 0.014 });
      for (const y of [0.92, 1.3]) f(x + Math.min(s * 0.08, s * 0.48), x + Math.max(s * 0.08, s * 0.48), by + y - 0.013, by + y + 0.013, -0.09, -0.06);
      D(ball(8), x + s * 0.05, by + 0.86, -0.02, '#FFD35C', { s: 0.05 });
    }
    bx(x - 0.55, x + 0.55, by + 1.66, by + 1.75, -0.12, -0.01, PAL.frame, { bevel: 0.014, body: false });
    for (const s of [-0.28, 0, 0.28]) f(x + s - 0.013, x + s + 0.013, by + 1.75, by + 2.45, -0.09, -0.06);
    f(x - 0.55, x + 0.55, by + 2.43, by + 2.5);
    glassAt(x - 0.55, x + 0.55, by + 0.02, by + 2.48, -0.09, 2);
    hold(x - 0.5, x + 0.5, by + 1.75, -0.01, 'wood');
    HEADS.gable(x, by + 2.72, 1.5);
    k.solidBox(x - 0.75, x + 0.75, by + 2.5, by + 2.72, 0.15);
    hold(x - 0.7, x + 0.7, by + 2.72, 0.15, 'stone');
    room(x - 0.9, x + 0.9, by - 0.02, by + 2.7, -1.6, -0.165, x ? '#34489F' : PAL.lit, !x);
    FURNISH[x < 0 ? 'hang' : x ? 'kitchen' : 'shelf'](x, by + 0.55, -1.58);
    if (x) for (const s of [-1, 1]) D(drape(0.5, 2.4, { folds: 3, gather: 0.5, keep: s, tie: 0.55 }), x + s * 0.32, by + 2.46, -0.25, x < 0 ? '#FF8FB1' : '#FFFFFF');
  }
  // tomatoes, a bistro table, washing over the rail
  for (const [x, s, kind] of [[-4.2, 1.15, 0], [-3.72, 1.35, 1], [2.36, 1.2, 'snake'], [1.75, 0.95, 2]]) pot(x, by, 0.34, s, kind);
  for (const [dx, dy, dz] of [[-0.12, 0.52, 0.16], [0.08, 0.44, 0.2], [0.0, 0.62, 0.15], [0.14, 0.58, 0.1], [-0.05, 0.4, 0.21]]) D(ball(12), -3.72 + dx, by + dy, 0.36 + dz, '#E8372B', { s: 0.085 });
  flower(-4.25, by + 0.58, 0.48, 0.14, '#FFE14D'); flower(-4.08, by + 0.5, 0.5, 0.12, '#FFE14D');
  D(turned([[0, 0], [0.2, 0], [0.06, 0.03], [0.022, 0.06], [0.022, 0.44], [0.3, 0.46], [0.3, 0.49], [0, 0.49]], 20), -1.9, by, 0.36, '#FF8FB1');
  D(turned([[0, 0], [0.055, 0], [0.06, 0.13], [0, 0.13]], 12), -1.98, by + 0.49, 0.36, '#FFE14D'); D(turned([[0, 0], [0.035, 0], [0.04, 0.14], [0.014, 0.2], [0.014, 0.26], [0, 0.26]], 12), -1.78, by + 0.49, 0.32, '#46AE5C');
  for (const s of [-1, 1]) { const x = -1.9 + s * 0.48; D(cyl(0.16, 0.03, 16), x, by + 0.32, 0.34, '#7FD1FF'); for (const a of [0.6, 2.2, 3.8, 5.4]) rod([x + Math.cos(a) * 0.1, by + 0.32, 0.34 + Math.sin(a) * 0.1], [x + Math.cos(a) * 0.15, by, 0.34 + Math.sin(a) * 0.15], 0.01, PAL.metal, 'decor', 5); D(ring(0.15, 0.012, 14, Math.PI), x + s * 0.13, by + 0.5, 0.34, PAL.metal, { ry: Math.PI / 2 }); for (const q of [-0.15, 0.15]) rod([x + s * 0.13, by + 0.3, 0.34 + q], [x + s * 0.13, by + 0.5, 0.34 + q], 0.011, PAL.metal, 'decor', 5); }
  hang('towel', 0.75, by + 0.98, 0.735, '#FFFFFF'); hang('tee', 1.3, by + 0.98, 0.735, '#7FD1FF'); hang('pants', 3.35, by + 0.98, 0.735, '#4C6FE0'); hang('towel', 3.85, by + 0.98, 0.735, '#FF4D6D', { s: 0.85 }); hang('sock', 2.95, by + 0.97, 0.735, '#FFE14D', { amp: 0.25 }); hang('sock', 2.72, by + 0.97, 0.735, '#FFE14D', { amp: 0.25 });
  // dishes
  const dish = memo('dish', () => join([crease(new THREE.LatheGeometry([[0, 0], [0.12, 0.012], [0.22, 0.045], [0.3, 0.1], [0.31, 0.1], [0.3, 0.075], [0.2, 0.02], [0, -0.02]].map(p => new THREE.Vector2(...p)).reverse(), 26), 0.7).rotateX(Math.PI / 2), paint(place(blk(0.02, 0.02, 0.34, 0.005), 0, -0.13, 0.17, { rx: -0.35 }), () => '#6E7079'), paint(place(blk(0.06, 0.06, 0.1, 0.014), 0, -0.05, 0.33), () => '#6E7079')]));
  S(dish, 4.35, by + 1.55, 0.5, '#F3EFE4', { rx: -0.45, ry: 0.5 }); rod([4.42, by + 1.05, 0.5], [4.4, by + 1.5, 0.46], 0.022, PAL.metal);
  windowAt(-6, F(3), { plantPot: true, dress: 'blind', inside: 'shelf', lit: true });
  windowAt(6, F(3), { ac: true, dress: 'pair', curtain: '#B8F28C' });
  band(F(3) - 0.3, BX1, -4.6, false);
  band(F(3) - 0.3, 4.6, BX2, false);

  // =========================================================
  // FLOORS 4–5 — MEDIUM: sparser rhythm, crumbling sills, a broken pipe
  // =========================================================
  windowAt(-6, F(4), { juliet: true, dress: 'left', curtain: '#FFFFFF', inside: 'frame', head: 'flush' });
  windowAt(-3, F(4), { small: true, dress: 'shade', head: 'flush' });
  windowAt(0, F(4), { loose: true, dress: 'pair', curtain: '#FFFFFF', inside: 'hang', head: 'flush', lit: false });
  const shy = [windowAt(3, F(4), { small: true, dress: 'none', lit: true, head: 'flush' })];
  windowAt(6, F(4), { ac: true, shutters: '#2B5CE6', dress: 'shade', head: 'flush' });
  windowAt(-6, F(5), { loose: true, dress: 'blind', head: 'soldier' });
  shy.push(windowAt(-3, F(5), { small: true, ventH: 0.2, dress: 'none', lit: true }));
  const telly = windowAt(0, F(5), { ac: true, dress: 'none', inside: 'none', head: 'soldier', lit: false, wall: '#2A3A86' });
  windowAt(3, F(5), { small: true, ventH: 0.2, dress: 'pair', curtain: '#FF8FB1' });
  windowAt(6, F(5), { boarded: true, head: 'soldier' });
  pipe(-7.4, F(4) + 0.2, F(4) + 1.5, [F(4) + 0.5, F(4) + 1.2]);
  broken(-7.4, F(4) + 1.58, '#8A5A48');
  pipe(-7.4, F(5) + 0.9, F(9) - 0.2, [F(5) + 1.2, F(5) + 2.5]);
  for (const [a, b] of [[-8, -5.4], [-3.9, -1.3], [0.9, 3.6], [5.2, 8]]) band(F(4) + 0.25, a, b, true, false);
  anchor(-0.4, F(4) + 0.2);
  // hard passage 1: from the belt course up the bare brick under the painted hotel sign to the date stone
  proudBrick(...CRUX1.key); for (const p of CRUX1.hooks) hook(...p);
  { // the date stone: a carved panel on a sill with two consoles
    const [x, y] = CRUX1.goal, W = 1.0;
    stone(x - W / 2, x + W / 2, y - 0.12, y, -0.05, 0.3, { bevel: 0.03 }); hold(x - W / 2 + 0.06, x + W / 2 - 0.06, y, 0.3, 'stone');
    for (const s of [-1, 1]) S(consoleGeo(0.2, 0.22, 0.12), x + s * 0.34, y - 0.115, 0, weatherTone());
    stone(x - 0.42, x + 0.42, y, y + 0.72, -0.02, 0.045, { bevel: 0.015 });
    const t = mesh(new THREE.PlaneGeometry(0.72, 0.56), x, y + 0.36, 0.05, toon('#fff', { map: canvasTex(288, 224, (g, w, h) => { g.fillStyle = '#E7DCC0'; g.fillRect(0, 0, w, h); g.strokeStyle = '#7A6A50'; g.lineWidth = 7; g.strokeRect(10, 10, w - 20, h - 20); g.fillStyle = '#5C4A3C'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `46px ${FONT}`; g.fillText('ANNO', w / 2, 72); g.font = `84px ${FONT}`; g.fillText('1904', w / 2, 146); }) }));
    t.castShadow = false;
    trim('cap', x - 0.5, x + 0.5, y + 0.9); hold(x - 0.44, x + 0.44, y + 0.9, 0.15, 'stone');
    stains.push([x - 0.44, y - 0.12, 0.2, 0.5], [x + 0.22, y - 0.12, 0.2, 0.4]);
  }
  cable(-7.3, F(5) + 2.75, -4.5, F(5) + 2.65, 0.32);
  // junction box + conduit feeding the fire escape lamp
  bx(5.2, 5.6, F(5) + 0.68, F(5) + 0.98, 0, 0.18, PAL.zinc, { bevel: 0.025 }); bx(5.25, 5.55, F(5) + 0.73, F(5) + 0.91, 0.17, 0.195, '#D5D9DE', { bevel: 0.01 });
  for (const [dx, dy] of [[0.08, 0.76], [0.32, 0.76], [0.08, 0.88], [0.32, 0.88]]) bolt(5.2 + dx, F(5) + dy, 0.197, PAL.acDark, 0.012);
  hold(5.24, 5.56, F(5) + 0.98, 0.18, 'metal');
  tube([[5.6, F(5) + 0.84, 0.05], [6.15, F(5) + 0.84, 0.05], [6.28, F(5) + 0.9, 0.05], [6.3, F(5) + 1.05, 0.05], [6.3, F(5) + 2.95, 0.05]], 0.026, PAL.acDark, 'decor');
  for (const y of [F(5) + 1.45, F(5) + 2.25]) { bx(6.2, 6.4, y - 0.06, y, 0, 0.13, PAL.metal, { bevel: 0.012 }); for (const s of [-1, 1]) bolt(6.3 + s * 0.07, y - 0.03, 0.132, PAL.zinc, 0.012); hold(6.21, 6.39, y, 0.13, 'metal'); }
  bx(7.2, 7.3, F(5) + 1.5, F(5) + 1.6, 0, 0.42, PAL.metal, { bevel: 0.012 }); bx(7.12, 7.38, F(5) + 1.36, F(5) + 1.7, 0, 0.02, PAL.metal, { bevel: 0.008 });
  hold(7.18, 7.32, F(5) + 1.6, 0.42, 'metal');
  D(dish, 7.25, F(5) + 1.97, 0.42, '#F3EFE4', { rx: -0.45, ry: -0.35 }); rod([7.25, F(5) + 1.6, 0.36], [7.25, F(5) + 1.95, 0.4], 0.022, PAL.metal);

  // =========================================================
  // FLOOR 6 — FIRE ESCAPE
  // =========================================================
  band(F(6) + 0.1);
  const adele = windowAt(-6, F(6), { awning: ['#FFE14D', '#2A2E3A'], head: 'arch', open: true, dress: 'pair', curtain: '#FFFFFF', inside: 'frame', wall: '#FFB27A', lit: true });
  windowAt(-3, F(6), { ac: true, head: 'arch', dress: 'shade' });
  windowAt(0, F(6), { flower: '#FF4D6D', head: 'arch', dress: 'pair', curtain: '#7FD1FF' });
  breezy.push(windowAt(3, F(6), { head: 'arch', open: true, dress: 'none', inside: 'shelf', lit: false }));
  windowAt(6, F(6), { head: 'arch', dress: 'pair', curtain: '#FFE14D', inside: 'hang' });
  const FE1 = 2.0, FE2 = 7.7;
  function platform(y, cp) {
    bx(FE1, FE2, y - 0.09, y, 1.08, 1.15, PAL.iron, { bevel: 0.012, body: false }); bx(FE1, FE2, y - 0.09, y, 0, 0.05, PAL.iron, { bevel: 0.012, body: false });
    for (const x of [FE1 + 0.03, FE2 - 0.03]) bx(x - 0.03, x + 0.03, y - 0.09, y, 0, 1.12, PAL.iron, { bevel: 0.01, body: false });
    for (let z = 0.13; z < 1.06; z += 0.115) S(blk(FE2 - FE1, 0.025, 0.07, 0.006), (FE1 + FE2) / 2, y - 0.02, z, '#5A6382');
    for (let x = FE1 + 0.7; x < FE2 - 0.4; x += 0.72) S(blk(0.05, 0.05, 1.1, 0.008), x, y - 0.06, 0.56, PAL.iron);
    k.solidBox(FE1, FE2, y - 0.09, y, 1.15);
    hold(FE1 + 0.1, FE2 - 0.1, y, 1.15, 'metal', 'normal', cp);
    railing(FE1, FE2, y, 1.12, cp);
    for (const x of [FE1 + 0.3, 4.85, FE2 - 0.3]) { tube([[x, y - 0.1, 1.02], [x, y - 0.3, 0.86], [x, y - 0.62, 0.36], [x, y - 0.86, 0.03]], 0.026, PAL.iron, 'decor', 7); D(ring(0.1, 0.016, 18), x, y - 0.24, 0.46, PAL.iron, { ry: Math.PI / 2 }); D(ring(0.055, 0.014, 14), x, y - 0.22, 0.2, PAL.iron, { ry: Math.PI / 2 }); bx(x - 0.05, x + 0.05, y - 0.95, y - 0.75, 0, 0.03, PAL.iron, { bevel: 0.008 }); }
  }
  platform(F(6), -1);
  platform(F(7), 2);
  { // open stair between the landings
    const y1 = F(6), y2 = F(7), x1 = FE1 + 0.5, x2 = FE2 - 1.0, n = 11, len = Math.hypot(x2 - x1, y2 - y1), ang = Math.atan2(y2 - y1, x2 - x1);
    for (const z of [0.15, 0.85]) S(blk(len, 0.12, 0.035, 0.01), (x1 + x2) / 2, (y1 + y2) / 2, z, PAL.iron, { rz: ang });
    for (let i = 1; i < n; i++) {
      const t = i / n, x = x1 + (x2 - x1) * t, y = y1 + (y2 - y1) * t;
      for (const dx of [-0.1, 0, 0.1]) S(blk(0.075, 0.025, 0.68, 0.006), x + dx, y - 0.013, 0.5, '#5A6382');
      bx(x - 0.14, x + 0.14, y - 0.045, y, 0.83, 0.87, '#5A6382', { bevel: 0.008, body: false });
      if (i % 2 === 0) hold(x - 0.12, x + 0.12, y, 0.85, 'metal');
      if (i % 3 === 1) D(cyl(0.011, 0.72, 6), x, y + 0.36, 0.86, PAL.iron);
    }
    D(cyl(0.018, 1, 8), (x1 + x2) / 2, (y1 + y2) / 2 + 0.74, 0.86, PAL.iron, { rz: ang + Math.PI / 2, sy: len * 0.86 });
  }
  { // drop ladder
    const lx = 6.8;
    for (const dx of [-0.22, 0.22]) { S(blk(0.04, 1.62, 0.05, 0.01), lx + dx, F(6) - 0.66, 1.03, PAL.iron); D(ring(0.05, 0.014, 14, Math.PI), lx + dx, F(6) - 1.47, 1.08, PAL.iron, { ry: Math.PI / 2, rx: Math.PI }); }
    for (let y = F(6) - 1.3; y < F(6) - 0.1; y += 0.3) { rod([lx - 0.22, y - 0.018, 1.035], [lx + 0.22, y - 0.018, 1.035], 0.02, '#5A6382'); hold(lx - 0.18, lx + 0.18, y, 1.06, 'metal'); }
  }
  // summer on the landings: herbs, a folding chair, a radio, a towel
  pot(2.42, F(7), 0.62, 1.05, 1); pot(2.86, F(7), 0.66, 0.9, 'snake'); pot(7.35, F(6), 0.6, 1.1, 2); flower(7.3, F(6) + 0.52, 0.8, 0.13, '#FF5C8A'); flower(7.42, F(6) + 0.45, 0.8, 0.12, '#FFFFFF');
  { // radio
    const radio = mesh(memo('radio', () => join([paint(blk(0.5, 0.26, 0.14, 0.03), () => '#FF4D6D'), ...[-1, 1].flatMap(s => [paint(place(cyl(0.085, 0.02, 18), s * 0.15, -0.02, 0.075, { rx: Math.PI / 2 }), () => '#2A2E3A'), paint(place(cyl(0.035, 0.03, 12), s * 0.15, -0.02, 0.08, { rx: Math.PI / 2 }), () => '#FFE14D')]), paint(place(blk(0.16, 0.05, 0.02, 0.006), 0, 0.075, 0.07), () => '#7FD1FF'), paint(place(tubeGeo([new V3(-0.2, 0.12, 0), new V3(-0.17, 0.2, 0), new V3(0.17, 0.2, 0), new V3(0.2, 0.12, 0)], [0.013, 0.013], { seg: 6 }), 0, 0, 0), () => '#2A2E3A'), paint(place(cyl(0.006, 0.36, 5), 0.2, 0.28, -0.03, { rz: -0.4 }), () => '#C9CCD2')])), 3.6, F(7) + 0.13, 0.72, paintMat());
    const note = memo('note', () => join([place(ball(10), -0.05, -0.1, 0, { sx: 0.09, sy: 0.07, sz: 0.03 }), place(blk(0.018, 0.2, 0.02, 0.005), -0.012, 0, 0), place(plate([[0, 0], [0.09, -0.05], [0.07, -0.1], [0, -0.05]], 0.02, { bevel: 0.004 }), -0.01, 0.1, 0)])), notes = [0, 1, 2].map(i => mesh(note, 3.6, F(7), 0.8, toon(['#1C1C1C', '#FF4D6D', '#2B5CE6'][i])));
    k.anim((dt, t, rig) => { const show = inView(rig, F(7)); notes.forEach((m, i) => { const u = (t * 0.35 + i / 3) % 1; m.visible = show; m.position.set(3.7 + Math.sin(u * 7 + i * 2) * 0.16 + i * 0.12, F(7) + 0.35 + u * 1.2, 0.8); m.rotation.z = Math.sin(u * 9 + i) * 0.35; m.scale.setScalar(Math.min(1, u * 6, (1 - u) * 5) + 0.001); }); if (show) { const b = Math.max(0, Math.sin(t * 7.8)) ** 6; radio.scale.set(1 + b * 0.05, 1 - b * 0.06, 1); } });
  }
  hang('towel', 6.95, F(7) + 0.99, 1.175, '#FFE14D'); hang('tee', 5.75, F(6) + 0.99, 1.175, '#FFFFFF'); hang('sheet', 4.55, F(6) + 0.99, 1.18, '#FF8FB1', { s: 0.8, amp: 0.06 });

  // =========================================================
  // FLOORS 7–8 — HARD: blank ghost-sign wall, sparse hardware
  // =========================================================
  const MX1 = -4.6, MX2 = BX2, MY1 = F(7) + 0.1, MY2 = ROOF - 0.35;
  windowAt(-6, F(7), { bricked: true });
  windowAt(-6, F(8), { bricked: true });
  { // roof-landing door
    const y = F(7), red = '#B93A3A', dark = '#8E2C2E';
    for (const [a, b, c, d] of [[5.36, 5.48, 0, 2.36], [6.52, 6.64, 0, 2.36], [5.36, 6.64, 2.26, 2.36]]) bx(a, b, y + c, y + d, 0, 0.034, '#6A7496', { bevel: 0.016, body: false }); bx(5.46, 6.54, y + 0.02, y + 2.28, 0, 0.03, red, { bevel: 0.012 });
    for (const [a, b] of [[0.14, 0.86], [1.0, 1.36]]) bx(5.6, 6.4, y + a, y + b, 0.03, 0.047, dark, { bevel: 0.012 });
    bx(5.75, 6.25, y + 1.5, y + 2.06, 0.03, 0.047, '#2C419C', { bevel: 0.006 }); for (const s of [-0.125, 0, 0.125]) D(blk(0.014, 0.54, 0.02, 0.003), 6 + s, y + 1.78, 0.055, '#C9CCD2'); for (const s of [-0.14, 0, 0.14]) D(blk(0.48, 0.014, 0.02, 0.003), 6, y + 1.78 + s, 0.055, '#C9CCD2');
    trim('course', 5.32, 6.68, y + 2.48);
    S(blk(0.07, 0.2, 0.03, 0.01), 6.38, y + 1.05, 0.05, '#C9CCD2'); rod([6.38, y + 1.08, 0.09], [6.24, y + 1.08, 0.09], 0.014, '#C9CCD2');
    D(turned([[0, 0.02], [0.11, 0], [0.12, -0.04], [0.05, -0.07], [0, -0.07]], 14), 6, y + 2.44, 0.2, PAL.metal); R(ball(10), 6, y + 2.36, 0.2, '#FFF3B0', { s: 0.09 });
  }
  { const y1 = F(7) + 1.2, y2 = ROOF - 0.5; S(cyl(0.035, 1, 12), 3.6, (y1 + y2) / 2, 0.055, PAL.acDark, { sy: y2 - y1 }); for (let y = y1 + 0.6; y < y2; y += 1.4) S(cyl(0.046, 0.1, 12), 3.6, y, 0.055, PAL.zinc); }
  smallLedge(3.6, 28.65, 0.16, 0.2, 'metal');
  smallLedge(4.8, 28.95, 0.2, 0.3, 'metal');
  for (const x of [-4.5, -1.5, 1.6, 7.2]) anchor(x, F(8) + 0.6);
  for (const x of [-4.5, -1.5, 1.35]) anchor(x, F(7) - 0.62);
  { // washing line from the left windows to the fire escape: the way across for whoever came up on that side
    const a = [-2.2, F(7) + 0.38], b = [1.95, F(7) + 0.72], drop = 0.26, on = x => { const t = (x - a[0]) / (b[0] - a[0]); return lerp(a[1], b[1], t) - 4 * drop * t * (1 - t) - 0.03; };
    cable(...a, ...b, drop, 0.2);
    for (const [kind, x, c, s] of [['towel', -1.62, '#FFE14D', 0.8], ['sock', -1.05, '#FFFFFF', 1], ['sock', -0.86, '#FFFFFF', 1], ['tee', -0.3, '#FF8FB1', 0.85], ['pants', 0.5, '#4C6FE0', 0.8], ['towel', 1.3, '#FFFFFF', 0.8]]) hang(kind, x, on(x), 0.2, c, { s });
  }
  // hard passage 2: the freshly painted sign, up to the sign painter's plank
  proudBrick(...CRUX2.key); for (const p of CRUX2.hooks) hook(...p);
  smallLedge(...CRUX2.step, 0.17, 0.5, 'metal'); // for the feet once the hands are on the plank
  looseLedge(CRUX2.loose[0] - 0.2, CRUX2.loose[0] + 0.2, CRUX2.loose[1], 0.2).back = 6;
  {
    const [x, y] = CRUX2.goal, L = 1.9, tin = memo('tin', () => turned([[0, 0], [0.1, 0], [0.1, 0.19], [0.108, 0.2], [0.1, 0.21], [0.085, 0.2], [0.085, 0.16], [0, 0.16]], 18));
    S(blk(L, 0.07, 0.34, 0.012, 0.008, 2), x, y - 0.035, 0.2, '#D9AE74'); hold(x - L / 2 + 0.06, x + L / 2 - 0.06, y, 0.37, 'wood'); k.solidBox(x - L / 2, x + L / 2, y - 0.07, y, 0.37);
    for (const s of [-1, 1]) { const q = x + s * (L / 2 - 0.16); S(blk(0.06, 0.05, 0.42, 0.01), q, y - 0.085, 0.2, '#A97C48'); for (const z of [0.05, 0.35]) rod([q, y - 0.08, z], [q, ROOF - 0.35, 0.26], 0.014, '#F6E7C4', 'decor'); }
    rod([x - L / 2 + 0.1, y + 0.5, 0.35], [x + L / 2 - 0.1, y + 0.5, 0.35], 0.03, '#C99A62'); hold(x - L / 2 + 0.2, x + L / 2 - 0.2, y + 0.53, 0.38, 'wood');
    for (const [dx, c] of [[-0.62, '#3D5AFE'], [-0.36, '#F6EFE0'], [0.58, '#C94F3A']]) { D(tin, x + dx, y, 0.17, '#C9CCD2'); D(cyl(0.084, 0.02, 16), x + dx, y + 0.17, 0.17, c); D(blk(0.05, 0.13, 0.012, 0.005), x + dx + 0.03, y + 0.13, 0.272, c); }
    rod([x + 0.3, y + 0.02, 0.18], [x + 0.02, y + 0.03, 0.3], 0.014, '#C99A62', 'decor'); D(blk(0.09, 0.035, 0.06, 0.01), x - 0.02, y + 0.03, 0.31, '#3D5AFE');
    runs.push([x - 0.7, y - 0.07, 0.5, 1.15, '61,90,254'], [x + 0.45, y - 0.07, 0.3, 0.7, '246,239,224']);
  }
  smallLedge(-0.4, 28.4, 0.2, 0.25, 'metal');
  looseLedge(-3.0, -2.6, 27.5, 0.16);
  cable(-4.6, ROOF - 0.9, 1.2, ROOF - 0.75, 0.55, 0.1);

  // =========================================================
  // ROOF — pressed-tin cornice + parapet (finish)
  // =========================================================
  {
    const top = ROOF + 0.1, w = BX2 - BX1 + 0.6, tin = PAL.tin, hi = '#46BFA8';
    S(run('crown', [[0.09, -0.56], [0.14, -0.56], [0.14, -0.5], [0.1, -0.48], [0.1, -0.27], [0.19, -0.24], [0.21, -0.2], [0.42, -0.18], [0.44, -0.13], [0.5, -0.09], [0.55, -0.06], [0.55, 0]], w, { depth: 0 }), 0, top, 0, tin);
    k.solidBox(BX1 - 0.3, BX2 + 0.3, top - 0.24, top, 0.55); k.solidBox(BX1 - 0.3, BX2 + 0.3, top - 0.56, top - 0.24, 0.16);
    for (let x = -7.2; x < 7.5; x += 1.6) { S(consoleGeo(0.44, 0.62, 0.2), x, top - 0.18, 0, hi); k.solidBox(x - 0.1, x + 0.1, top - 0.8, top - 0.2, 0.42); }
    for (let i = -4; i <= 4; i++) { const c = i * 1.6; D(memo('swag', () => join([...[-1, 1].map(s => place(tubeGeo([new V3(0, 0.03, 0.01), new V3(0.16, -0.05, 0.03), new V3(0.34, -0.05, 0.03), new V3(0.5, 0.04, 0.01)], t => 0.014 + 0.026 * Math.sin(t * Math.PI), { seg: 8 }), s > 0 ? 0 : -0.5, 0, 0)), place(ball(14), 0, 0.02, 0.01, { sx: 0.14, sy: 0.14, sz: 0.07 }), ...[0, 1, 2, 3, 4, 5, 6, 7].map(q => place(ball(8), Math.cos(q * TAU / 8) * 0.075, 0.02 + Math.sin(q * TAU / 8) * 0.075, 0, { sx: 0.06, sy: 0.06, sz: 0.035 }))])), c, top - 0.375, 0.1, hi); for (let q = -4; q <= 4; q++) D(blk(0.09, 0.07, 0.06, 0.012), c + q * 0.145, top - 0.225, 0.2, hi); }
  }
  hold(BX1 - 0.2, BX2 + 0.2, ROOF + 0.1, 0.55, 'stone');
  bx(BX1 - 0.1, BX2 + 0.1, ROOF + 0.05, ROOF + 0.86, -0.5, 0.3, PAL.brick, { layer: 'brick', bevel: 0.02, body: true });
  for (let x = -7.2; x < 7.5; x += 1.6) bx(x - 0.16, x + 0.16, ROOF + 0.1, ROOF + 0.86, 0.2, 0.335, '#C9573D', { bevel: 0.016, body: false });
  const checker = canvasTex(64, 16, (g) => { for (let i = 0; i < 8; i++) for (let j = 0; j < 2; j++) { g.fillStyle = (i + j) % 2 ? '#1C1C1C' : '#FFFFFF'; g.fillRect(i * 8, j * 8, 8, 8); } }, [1 / 0.56, 1 / 0.14]);
  checker.magFilter = THREE.NearestFilter;
  mesh(block(BX2 - BX1 + 0.4, 0.15, 0.9, { bevel: 0.03 }), 0, ROOF + 0.915, -0.12, toon('#fff', { map: checker }), { prop: false });
  const finish = hold(BX1, BX2, ROOF + 0.99, 0.33, 'stone', 'finish');
  { // name stone over the middle of the parapet
    const y = ROOF + 0.95, z = -0.3;
    D(plate([[-2.1, 0], [2.1, 0], [2.1, 0.42], [1.55, 0.5], ...arcPts(1.35, 0.62, 14).reverse().map(([x, q]) => [x, q + 0.55]), [-1.55, 0.5], [-2.1, 0.42]], 0.26, { bevel: 0.03 }), 3.6, y, z, PAL.tin);
    D(arch(1.38, 0.62, 0.1, 0.36), 3.6, y + 0.53, z, '#46BFA8');
    for (const s of [-1, 1]) D(turned([[0.13, 0], [0.13, 0.05], [0.05, 0.1], [0.17, 0.26], [0.18, 0.34], [0.1, 0.4], [0.12, 0.44], [0.04, 0.52], [0.05, 0.6], [0, 0.66]], 16), 3.6 + s * 1.9, y + 0.42, z, '#46BFA8');
    const t = textMesh(2.4, 0.75, 512, 160, (g, w, h) => { g.fillStyle = '#F6EFE0'; g.textAlign = 'center'; g.font = `62px ${FONT}`; g.fillText('THE ADELE', w / 2, 72); g.font = `46px ${FONT}`; g.fillText('· 1904 ·', w / 2, 136); }); t.position.set(3.6, y + 0.52, z + 0.136); root.add(t);
  }

  // rooftop
  D(blk(16, 0.2, 13.4, 0.01), 0, ROOF + 0.1, -7.3, '#8C8478');
  {
    const x = -2.5, z = -4, y = ROOF, W = PAL.wood;
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) rod([x + dx * 1.05, y, z + dz * 1.05], [x + dx * 0.88, y + 2.1, z + dz * 0.88], 0.06, PAL.iron, 'decor', 8);
    for (const s of [-1, 1]) { rod([x - 1.0, y + 0.3, z + s], [x + 0.9, y + 1.9, z + s * 0.9], 0.022, PAL.iron, 'decor'); rod([x + 1.0, y + 0.3, z + s], [x - 0.9, y + 1.9, z + s * 0.9], 0.022, PAL.iron, 'decor'); D(blk(2.2, 0.12, 0.12, 0.012), x, y + 1.95, z + s * 0.9, PAL.iron); }
    for (let i = -5; i <= 5; i++) D(blk(0.2, 0.08, 2.7 - Math.abs(i) * 0.13, 0.012), x + i * 0.24, y + 2.1, z, PAL.woodDark);
    const n = 30, tank = new THREE.CylinderGeometry(1.2, 1.32, 2.4, n * 4, 1, true), p = tank.attributes.position;
    for (let i = 0; i < p.count; i++) { const q = i % (n * 4 + 1) % 4, r = q ? 1 : 0.978; p.setX(i, p.getX(i) * r); p.setZ(i, p.getZ(i) * r); }
    D(paint(crease(tank, 0.35), (px, py, pz) => { const s = Math.floor((Math.atan2(pz, px) / TAU + 1) * n + 0.02), t = Math.sin(s * 91.7) * 0.5 + 0.5; return tone.set(W).multiplyScalar(0.86 + Math.round(t * 2) * 0.09); }), x, y + 3.35, z);
    for (const h of [2.28, 2.5, 2.78, 3.14, 3.56, 4.0, 4.4]) { const R0 = lerp(1.325, 1.205, (h - 2.15) / 2.4); D(ring(+R0.toFixed(3), 0.022, 48), x, y + h, z, PAL.iron, { rx: Math.PI / 2 }); D(blk(0.12, 0.07, 0.06, 0.012), x + 0.35, y + h, z + Math.sqrt(R0 * R0 - 0.12) + 0.01, PAL.iron); }
    D(turned([[1.36, 0], [1.38, 0.05], [1.05, 0.26], [1.07, 0.3], [0.72, 0.52], [0.74, 0.56], [0.36, 0.78], [0.38, 0.82], [0.08, 0.98], [0.1, 1.04], [0, 1.16]], 14, 0.3), x, y + 4.54, z, '#A0673C');
    for (const s of [-0.16, 0.16]) rod([x + 0.75 + s, y, z + 1.45], [x + 0.6 + s, y + 4.6, z + 1.2], 0.018, PAL.iron, 'decor'); for (let h = 0.3; h < 4.5; h += 0.3) rod([x + 0.59 - h * 0.033, y + h, z + 1.44 - h * 0.054], [x + 0.91 - h * 0.033, y + h, z + 1.44 - h * 0.054], 0.013, PAL.iron, 'decor', 5);
    D(cyl(0.1, 2.2, 12), x, y + 1.0, z, PAL.pipe);
  }
  { // aerial, flag, chimneys, stair head, parasol, loft
    rod([4.03, ROOF, -2], [4.03, ROOF + 4.5, -2], 0.028, PAL.metal, 'decor'); for (const s of [-1, 1]) rod([4.03, ROOF + 2.6, -2], [4.03 + s * 1.1, ROOF + 0.2, -2.6], 0.008, PAL.metal, 'decor', 4);
    rod([3.35, ROOF + 3.25, -2], [4.75, ROOF + 3.45, -2], 0.018, PAL.metal, 'decor'); for (let i = 0; i < 7; i++) rod([3.4 + i * 0.21, ROOF + 2.98 + i * 0.03 + i * 0.012, -2 + 0.02], [3.4 + i * 0.21, ROOF + 3.54 + i * 0.03 - i * 0.03, -2 + 0.02], 0.012, PAL.metal, 'decor', 5);
    for (const [x, z] of [[-6.4, -1.6], [6.6, -3.2]]) {
      bx(x - 0.42, x + 0.42, ROOF, ROOF + 1.75, z - 0.4, z + 0.4, '#C4553B', { layer: 'brickFar', bevel: 0.02 });
      [[0.47, 1.72, 0.1], [0.53, 1.82, 0.1], [0.47, 1.92, 0.12]].forEach(([r, h, t]) => bx(x - r, x + r, ROOF + h, ROOF + h + t, z - r, z + r, '#D05F43', { layer: 'brickFar', bevel: 0.02 }));
      for (const dx of [-0.2, 0.2]) D(turned([[0.1, 0], [0.12, 0.04], [0.09, 0.1], [0.085, 0.36], [0.115, 0.4], [0.115, 0.46], [0.07, 0.46]], 14), x + dx, ROOF + 2.02, z, dx > 0 ? PAL.clay : '#C9683F');
    }
    const cream = '#EADFC8';
    D(outward(plate([[0, 0], [2.2, 0], [2.2, 1.7], [0, 2.7]], 2.2, { bevel: 0.03 })), 1.7, ROOF, -3.8, cream); D(blk(2.5, 0.09, 2.7, 0.02), 1.7, ROOF + 2.26, -2.66, PAL.iron, { rx: 0.427 });
    D(blk(0.95, 1.55, 0.05, 0.02), 1.6, ROOF + 0.8, -1.57, '#2B5CE6'); D(blk(0.7, 0.5, 0.03, 0.012), 1.6, ROOF + 1.15, -1.55, '#7FD1FF');
    D(turned([[0.2, 0], [0.14, 0.05], [0.14, 0.4], [0, 0.4]], 14), -0.6, ROOF, -1.6, PAL.zinc);
    rod([-4.6, ROOF, -1.5], [-4.75, ROOF + 2.35, -1.5], 0.03, '#F6EFE0', 'decor');
    const parts = []; for (let i = 0; i < 10; i++) { const g = new THREE.SphereGeometry(1.25, 5, 7, i * TAU / 10, TAU / 10, 0, 0.98); g.scale(1, 0.75, 1); parts.push(paint(crease(g.index ? g.toNonIndexed() : g, 0.6), () => (i % 2 ? '#FFFFFF' : '#FF4D6D'))); }
    const shade = join(parts); D(shade, -4.72, ROOF + 1.55, -1.5, null, { rz: 0.08 });
    // pigeon loft
    bx(5.0, 6.05, ROOF + 0.4, ROOF + 1.5, -2.6, -1.7, '#46A6C9', { layer: 'decor', bevel: 0.02 }); D(blk(1.25, 0.07, 1.15, 0.02), 5.52, ROOF + 1.6, -2.15, '#FFE14D', { rx: 0.2 }); bx(5.1, 5.95, ROOF + 0.75, ROOF + 1.35, -1.72, -1.68, '#1F4E63', { layer: 'decor', bevel: 0.01 }); for (let i = 0; i < 6; i++) D(blk(0.025, 0.62, 0.02, 0.005), 5.18 + i * 0.14, ROOF + 1.05, -1.67, '#F6EFE0'); bx(5.0, 6.05, ROOF + 0.62, ROOF + 0.68, -1.75, -1.4, '#F6EFE0', { layer: 'decor' });
  }
  const spinner = mesh(memo('spinner', () => join([turned([[0, -0.2], [0.13, -0.16], [0.14, 0.16], [0, 0.24]], 12), ...Array.from({ length: 12 }, (_, i) => place(blk(0.02, 0.36, 0.12, 0.006), Math.cos(i * TAU / 12) * 0.18, 0, Math.sin(i * TAU / 12) * 0.18, { ry: -i * TAU / 12 + 0.7 }))])), -0.6, ROOF + 0.62, -1.6, toon('#D5D9DE'));
  const flag = mesh(memo('flag', () => { const g = new THREE.PlaneGeometry(1.1, 0.62, 14, 3), p = g.attributes.position; g.translate(0.55, 0, 0); for (let i = 0; i < p.count; i++) { p.setZ(i, Math.sin(p.getX(i) * 6.5) * 0.09 * Math.min(1, p.getX(i) * 2)); p.setY(i, p.getY(i) - p.getX(i) * 0.08); } g.computeVertexNormals(); return paint(g, () => '#FF4D6D'); }), 4.05, ROOF + 4.15, -2, paintMat({ side: THREE.DoubleSide }));
  { // party lights from the aerial to the tank
    const pts = sag([4.03, ROOF + 4.3, -2], [-1.3, ROOF + 3.6, -2.8], 0.7, 14), cols = ['#FFE14D', '#FF4D6D', '#7FD1FF', '#B8F28C', '#FFFFFF'];
    tube(pts, 0.012, '#2A2E3A', 'decor', 5);
    pts.forEach(([x, y, z], i) => { R(turned([[0, -0.15], [0.045, -0.1], [0.05, -0.05], [0.02, 0]], 10), x, y - 0.02, z, cols[i % 5]); D(cyl(0.024, 0.05, 8), x, y - 0.01, z, '#2A2E3A'); });
  }

  // corner stones
  for (let y = FLOOR0 + 0.14, i = 0; y < ROOF - 0.9; y += 0.5, i++) for (const s of [-1, 1]) {
    if (rand() < 0.05) continue;
    const w = i % 2 ? 0.52 : 0.82, x = s < 0 ? BX1 - 0.02 : BX2 + 0.02 - w;
    put('solid', blk(w, 0.45, 0.24, 0.03, 0.012, 1 + i % 5), x + w / 2, y + 0.235, -0.078, weatherTone());
  }
  const BW = 0.5, BH = 0.16, clear = (x, y, m = 0) => x > BX1 + 1 && x < BX2 - 1 && !openings.some(([a, b, c, d]) => x > a - m - 0.35 && x < b + m + 0.35 && y > c - m - 0.3 && y < d + m + 0.5);

  // ---- the painted wall: every brick, its repairs, soot, drips, cracks and the ghost sign ----
  {
    const PX = 104, W = Math.round((BX2 - BX1) * PX), H = Math.round((ROOF - FLOOR0) * PX), X = x => (x - BX1) * PX, Y = y => (ROOF - y) * PX, bw = BW * PX, bh = BH * PX;
    const ad = document.createElement('canvas'), aw = (MX2 - MX1) * PX, ah = (MY2 - MY1) * PX; ad.width = aw; ad.height = ah;
    {
      const g = ad.getContext('2d'), s = aw / 1024, h = ah / s; g.scale(s, s);
      g.fillStyle = '#C94F3A'; g.fillRect(0, 0, 1024, h);
      g.fillStyle = '#3D5AFE'; g.fillRect(0, 62, 1024, 20); g.fillRect(0, h - 82, 1024, 20); g.fillStyle = '#F6EFE0'; g.fillRect(0, 88, 1024, 4); g.fillRect(0, h - 92, 1024, 4);
      g.textBaseline = 'middle'; g.textAlign = 'center'; g.font = `150px ${FONT}`;
      const m = h / 2 - 18; g.fillStyle = '#8E2C2E'; g.fillText('BOLT COLA', 519, m + 7, 980); g.fillStyle = '#FBF3E2'; g.fillText('BOLT COLA', 512, m, 980);
      g.beginPath(); g.moveTo(70, m + 82); g.quadraticCurveTo(420, m + 60, 700, m + 78); g.quadraticCurveTo(860, m + 88, 950, m + 66); g.quadraticCurveTo(860, m + 104, 690, m + 92); g.quadraticCurveTo(420, m + 76, 70, m + 82); g.fill();
      g.font = `54px ${FONT}`; g.fillText('ICE COLD  ·  5¢  ·  ICE COLD', 512, m + 138);
    }
    const inn = document.createElement('canvas'), HX1 = BX1 + 0.55, HX2 = BX2 - 0.45, HY1 = F(5) - 0.42, HY2 = F(5) + 0.5; inn.width = (HX2 - HX1) * PX; inn.height = (HY2 - HY1) * PX;
    {
      const g = inn.getContext('2d'), w = inn.width, h = inn.height;
      g.fillStyle = '#23665C'; g.fillRect(0, 0, w, h); g.fillStyle = '#F6E7C4'; g.fillRect(0, 7, w, 4); g.fillRect(0, h - 11, w, 4);
      g.textBaseline = 'middle'; g.textAlign = 'center'; g.font = `54px ${FONT}`;
      for (const [t, x, c] of [['HOTEL PALOMA', -4.85, '#FFD35C'], ['COOL ROOMS', 0.1, '#F6E7C4'], ['ROOF GARDEN', 4.95, '#F6E7C4']]) { g.fillStyle = '#123F3A'; g.fillText(t, (x - HX1) * PX + 4, h / 2 + 8); g.fillStyle = c; g.fillText(t, (x - HX1) * PX, h / 2 + 4); }
    }
    const signs = [[ad, MX1, MX2, MY1, MY2, '#8E2C2E'], [inn, HX1, HX2, HY1, HY2, '#123F3A']];
    const map = canvasTex(W, H, g => {
      const r = rng(5), rows = Math.ceil(H / bh), cols = Math.ceil(W / bw), c = new THREE.Color(), base = ['#E06A4C', '#E3714F', '#DC6547', '#E57553'], COURSES = [F(1) + 2.24, F(2) + 2.24, F(6) + 2.24];
      g.fillStyle = PAL.mortar; g.fillRect(0, 0, W, H);
      const patches = [[-1.6, 13.1, 1.3, 1.1], [5.0, 17.4, 0.9, 1.2], [-4.7, 9.0, 0.7, 1.3], [1.5, 21.2, 1.2, 0.7], [-7.3, 21.4, 0.8, 1.4]];
      for (let row = 0; row < rows; row++) {
        const y = FLOOR0 + (row + 0.5) * BH, py = Y(y) - bh / 2, header = row % 7 === 3, n = header ? cols * 2 : cols;
        for (let col = -1; col <= n; col++) {
          const w = header ? bw / 2 : bw, px = header ? col * w + bw / 4 : col * bw + (row % 2) * bw / 2, x = BX1 + (px + w / 2) / PX, soot = fbm(x / 2.6 + 3, y / 2.2), q = r();
          const patch = patches.some(([a, b, u, v]) => Math.abs(x - a) < u * (0.75 + 0.25 * Math.sin(y * 9)) && Math.abs(y - b) < v);
          c.set(patch ? (q > 0.5 ? '#F2916A' : '#EC855F') : COURSES.some(v => Math.abs(y - v) < BH * 0.99) ? (Math.abs(col + row) % 2 ? '#A94A36' : '#B8543D') : q > 0.975 ? '#B24C36' : q > 0.95 ? '#EE8862' : base[Math.floor(q * 13) % 4]);
          c.multiplyScalar(1 - 0.09 * Math.max(0, Math.round(soot * 5) / 5) - (y > ROOF - 1.0 ? 0.05 : 0));
          g.fillStyle = '#' + c.getHexString(); g.fillRect(px + 1.4, py + 1.4, w - 2.8, bh - 2.8);
          const sign = signs.find(q => x > q[1] && x < q[2] && y > q[3] && y < q[4]);
          if (sign) { // the sign has flaked off brick by brick
            const wear = fbm(x / 1.5 + 11, y / 1.1 + 4) * 0.5 + r();
            if (wear < 1.13) { const [art, sx1, , , sy2, line] = sign, sx = px - X(sx1), sy = py - Y(sy2), a = Math.max(0, sx), cut = wear > 1.02 ? 0.3 + r() * 0.5 : 1, ww = Math.min(w * cut + Math.min(0, sx), art.width - a); if (sy >= 0 && sy + bh < art.height && ww > 1) { g.globalAlpha = 0.95; g.drawImage(art, a, sy, ww, bh, a + X(sx1), py, ww, bh); g.globalAlpha = 0.3; g.fillStyle = line; g.fillRect(px, py + bh - 1.2, w, 2.4); g.fillRect(px + w - 1.2, py, 2.4, bh); g.globalAlpha = 1; } }
          } else if (r() < 0.0022 && clear(x, y)) { g.fillStyle = '#6E2A22'; g.fillRect(px + 1.4, py + 1, w - 2.8, bh - 2); g.fillStyle = '#4A1C1A'; g.fillRect(px + 1.4, py + 1, w - 2.8, bh * 0.4); }
        }
      }
      // drips in flat tones, tapering
      for (const [x, y, w, len, kind] of stains) {
        for (const [k2, a] of [[1, 0.17], [0.62, 0.17]]) { g.fillStyle = kind === 'rust' ? `rgba(122,52,20,${a * 1.25})` : `rgba(74,26,30,${a})`; g.beginPath(); g.moveTo(X(x), Y(y)); const n = Math.max(1, Math.round(w / 0.1)); for (let i = 0; i < n; i++) { const xa = x + w * i / n, l = len * k2 * (0.45 + r() * 0.55); g.lineTo(X(xa + w / n * 0.12), Y(y)); g.quadraticCurveTo(X(xa + w / n * 0.2), Y(y - l * 0.6), X(xa + w / n * 0.5), Y(y - l)); g.quadraticCurveTo(X(xa + w / n * 0.8), Y(y - l * 0.6), X(xa + w / n * 0.88), Y(y)); } g.closePath(); g.fill(); }
      }
      for (const [x, y, w, len, c] of runs) for (let i = 0; i < 6; i++) { const xa = x + w * (i + r() * 0.6) / 6, l = len * (0.3 + r() * 0.7); g.fillStyle = `rgb(${c})`; g.fillRect(X(xa) - 3, Y(y), 6, l * PX); g.beginPath(); g.arc(X(xa), Y(y - l), 5, 0, 7); g.fill(); }
      // chalk: hands above and below, shoe rubber at the side
      for (const [x, y] of chalk) for (let i = 0; i < 16; i++) { const u = (r() * 2 - 1) * 0.24; g.strokeStyle = `rgba(255,250,240,${0.3 + r() * 0.3})`; g.lineCap = 'round'; g.lineWidth = 3 + r() * 5; g.beginPath(); g.moveTo(X(x + u), Y(y + 0.04 + r() * 0.12)); g.lineTo(X(x + u * 1.15 + (r() - 0.5) * 0.05), Y(y + 0.12 + r() * 0.16)); g.stroke(); }
      g.lineJoin = g.lineCap = 'round';
      for (const [x, y, dir] of cracks) { let px = x, py = y; for (let i = 0; i < 6; i++) { const nx = px + dir * (i % 2 ? 0.02 : 0.11) * (1 + r() * 0.5), ny = py - (i % 2 ? 0.13 : 0.06) - r() * 0.03; g.strokeStyle = '#2A1512'; g.lineWidth = 5 - i * 0.6; g.beginPath(); g.moveTo(X(px), Y(py)); g.lineTo(X(nx), Y(ny)); g.stroke(); if (i === 2) { g.lineWidth = 2; g.lineTo(X(nx + dir * 0.13), Y(ny + 0.05)); g.stroke(); } px = nx; py = ny; } }
      const grad = g.createLinearGradient(0, H, 0, H - 1.2 * PX); grad.addColorStop(0, 'rgba(70,24,30,0.34)'); grad.addColorStop(1, 'rgba(70,24,30,0)'); g.fillStyle = grad; g.fillRect(0, H - 1.2 * PX, W, 1.2 * PX);
    });
    const wall = (y1, y2, holes, mat) => {
      const s = new THREE.Shape([[BX1, y1], [BX2, y1], [BX2, y2], [BX1, y2]].map(p => new THREE.Vector2(...p)));
      s.holes = holes.map(([a, b, c, d, rise]) => { const up = rise ? arcPts((b - a) / 2, rise, 10).map(([x, y]) => [x + (a + b) / 2, d - rise + y]).reverse() : [[b, d], [a, d]]; return new THREE.Path([[a, c], [b, c], ...up].map(p => new THREE.Vector2(...p))); });
      const g = new THREE.ExtrudeGeometry(s, { depth: 0.165, bevelEnabled: false }).translate(0, 0, -0.165), p = g.attributes.position, uv = g.attributes.uv;
      for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - BX1) / (BX2 - BX1), (p.getY(i) - y1) / (y2 - y1));
      return mesh(g, 0, 0, 0, mat, { prop: false });
    };
    wall(FLOOR0, ROOF, openings, toon('#fff', { map }));
    wall(0, FLOOR0, shopOpenings, toon(PAL.shop));
    for (const [a, b, c, d, , blind] of openings) if (blind) bx(a, b, c, d, -0.12, -0.042, '#C4604C', { layer: 'brick', bevel: 0.02 });
    for (const s of [-1, 1]) bx(s < 0 ? BX1 : BX2 - 0.2, s < 0 ? BX1 + 0.2 : BX2, 0, ROOF, -14, -0.17, '#C9573D', { layer: 'brickFar', bevel: 0.02 });
  }

  // =========================================================
  // SURROUNDINGS — neighbours, skyline, clouds
  // =========================================================
  const houseWindow = memo('houseWindow', () => [0, 1, 2, 3].map(v => {
    const c = (g, col) => paint(g, () => col), f = v % 2 ? '#F6EFE0' : '#E9DFCB', parts = [c(place(blk(1.0, 1.44, 0.04, 0.004), 0, 0, 0), v === 2 ? '#FFD98A' : '#2B3A7E')];
    for (const s of [-1, 1]) parts.push(c(place(blk(0.07, 1.5, 0.08, 0.01), s * 0.5, 0, 0.02), '#FBF7EE')); for (const y of [-0.71, 0.02, 0.72]) parts.push(c(place(blk(1.0, 0.06, 0.08, 0.01), 0, y, 0.02), '#FBF7EE'));
    parts.push(c(place(blk(1.36, 0.12, 0.24, 0.02), 0, -0.8, 0.08), f), c(place(moulding([[0.04, 0], [0.08, 0.02], [0.08, 0.16], [0.16, 0.22], [0.16, 0.28]], 1.4, { depth: 0 }), 0, 0.76, 0), f));
    if (v === 0) parts.push(c(place(drape(0.42, 1.36, { folds: 3, gather: 0.4, keep: -1 }), -0.27, 0.7, 0.06), '#FF8FB1'), c(place(drape(0.42, 1.36, { folds: 3, gather: 0.4, keep: 1 }), 0.27, 0.7, 0.06), '#FF8FB1'));
    if (v === 1) parts.push(c(place(blk(0.92, 0.62, 0.02, 0.004), 0, 0.38, 0.035), '#FFF0BF')); if (v === 3) parts.push(c(place(blk(0.66, 0.42, 0.4, 0.03), 0, -0.5, 0.2), '#DAD6C8'), ...[0, 1, 2].map(i => c(place(blk(0.5, 0.03, 0.02, 0.004), 0, -0.6 + i * 0.1, 0.405), '#8A8C93')));
    return join(parts);
  }));
  function neighbour(x1, x2, h, color, cornice, seed, o = {}) {
    const r = rng(seed), Z = o.z ?? -1.4, w = x2 - x1, n = Math.floor((w - 1.2) / 2.4), layer = 'brickFar';
    put(layer, blk(w, h, 13, 0.02), (x1 + x2) / 2, h / 2, Z - 6.5, color);
    put('far', run('eaves', [[0.05, -0.7], [0.12, -0.66], [0.1, -0.6], [0.1, -0.3], [0.3, -0.24], [0.5, -0.18], [0.55, 0], [0.55, 0.12]], w + 0.5, { depth: 0 }), (x1 + x2) / 2, h, Z, cornice);
    for (let x = x1 + 0.4; x < x2; x += 1.2) put('far', consoleGeo(0.44, 0.62, 0.2), x, h - 0.2, Z, cornice);
    for (let y = 5.6, fl = 0; y < h - 1.4; y += 3.1, fl++) {
      for (let i = 0; i < n; i++) put('far', houseWindow[o.z ? 1 + Math.floor(r() * 3) : Math.floor(r() * 4)], x1 + (w - (n - 1) * 2.4) / 2 + i * 2.4, y, Z + 0.02);
      if (fl % 2 === 0) put('far', blk(w + 0.1, 0.16, 0.2, 0.02), (x1 + x2) / 2, y - 1.42, Z + 0.06, PAL.cream);
    }
    put('far', blk(w - 0.3, 0.1, 12.6, 0.02), (x1 + x2) / 2, h + 0.04, Z - 6.5, '#9A9184');
    if (o.side) for (let y = 5.6, i = 0; y < h - 2; y += 3.1, i++) for (const q of i % 2 ? [3.2] : [2.4, 5.6]) put('far', houseWindow[1 + Math.floor(r() * 3)], o.side > 0 ? x2 + 0.02 : x1 - 0.02, y, Z - q, null, { ry: o.side * Math.PI / 2 });
    // shops at street level
    put('far', blk(w - 0.4, 0.5, 0.3, 0.03), (x1 + x2) / 2, 3.45, Z + 0.1, cornice);
    for (let i = 0, m = Math.floor(w / 4.2); i < m; i++) { const x = x1 + (i + 0.5) * w / m; put('far', blk(3.2, 2.3, 0.1, 0.02), x, 1.75, Z, '#2C419C'); for (const dx of [-1.6, -0.5, 0.6, 1.6]) put('far', blk(0.1, 2.5, 0.2, 0.02), x + dx, 1.7, Z + 0.04, PAL.cream); put('far', blk(3.3, 0.6, 0.24, 0.03), x, 0.3, Z + 0.04, cornice); put('far', awningGeo(3.3, 1.0, 0.7, 11, [[PAL.pink, '#FFFFFF'], ['#2B5CE6', '#FFE14D'], ['#46AE5C', '#FFFFFF']][(i + seed) % 3]), x, 2.65, Z + 0.1); }
    if (o.escape !== undefined) { // fire escape: three landings and their stairs
      const X = o.escape; for (let y = 4.9 + 3.1, i = 0; y < h - 2; y += 3.1, i++) { put('far', blk(3.6, 0.08, 1.0, 0.01), X, y - 0.45, Z + 0.5, PAL.iron); for (const q of [0.3, 0.75]) put('far', blk(3.6, 0.045, 0.04, 0.01), X, y - 0.45 + q, Z + 1.0, PAL.iron); for (let q = -1.8; q <= 1.81; q += 0.3) put('far', blk(0.025, 0.8, 0.03, 0.006), X + q, y - 0.05, Z + 1.0, PAL.iron); if (y + 3.1 < h - 2) for (const z of [0.45, 0.85]) put('far', blk(4.1, 0.12, 0.05, 0.01), X, y + 1.1, Z + z, PAL.iron, { rz: (i % 2 ? -1 : 1) * 0.86 }); }
    }
  }
  const tower = (x, y, z, s, layer = 'far', c1 = '#C98F58', c2 = '#8C6239', c3 = PAL.iron) => {
    put(layer, memo('tank', () => turned([[0.96, 0], [0.98, 0.3], [1, 0.31], [1, 0.36], [0.96, 0.37], [0.93, 1.0], [0.96, 1.01], [0.96, 1.07], [0.92, 1.08], [0.9, 1.7]], 16)), x, y + 1.5 * s, z, c1, { s }); put(layer, memo('cap', () => turned([[1.05, 0], [1.05, 0.06], [0, 0.72]], 16)), x, y + 3.2 * s, z, c2, { s });
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put(layer, blk(0.12, 1.6, 0.12, 0.01), x + a * 0.66 * s, y + 0.75 * s, z + b * 0.66 * s, c3, { s }); for (const q of [-1, 1]) put(layer, blk(0.06, 1.9, 0.06, 0.01), x, y + 0.75 * s, z + 0.66 * s, c3, { s, rz: q * 0.78 });
  };
  neighbour(-24, -10, 14.5, '#58BDAE', '#F6EFE0', 3, { escape: -14.6, side: 1 });
  neighbour(10, 24, 21, '#A497F2', '#F6EFE0', 9, { escape: 14.4, side: -1 });
  neighbour(24.2, 40, 9, '#F7A072', '#A8503A', 11);
  neighbour(-40, -24.2, 23, '#F2B4C6', '#7D3A5A', 13);
  neighbour(-14, 14, 19, '#E7B07A', '#A8503A', 17, { z: -21 });
  tower(-15.5, 14.5, -5, 1.15); tower(16, 21, -5.5, 1.3); tower(-31, 23, -6, 1.2); tower(9.5, 19, -26, 1.3);
  for (const [x, y, z] of [[-11.6, 14.5, -3], [-20, 14.5, -4], [12.2, 21, -4], [20.5, 21, -3.4]]) { put('brickFar', blk(0.8, 1.5, 0.8, 0.02), x, y + 0.75, z, '#D0694C'); put('far', blk(1.0, 0.16, 1.0, 0.02), x, y + 1.55, z, PAL.cream); for (const s of [-0.2, 0.2]) put('far', cyl(0.11, 0.4, 10), x + s, y + 1.8, z, PAL.clay); }

  // washing strung over the alleys
  for (const [a, b, list] of [
    [[-8.02, 9.4, -0.55], [-13.4, 9.7, -1.1], [['sheet', '#FFFFFF'], ['tee', '#FF4D6D'], ['pants', '#4C6FE0'], ['towel', '#FFE14D'], ['tee', '#FFFFFF']]],
    [[-8.02, 12.7, -0.55], [-13.0, 12.6, -1.1], [['tee', '#B8F28C'], ['sheet', '#7FD1FF'], ['sock', '#FF8FB1'], ['sock', '#FF8FB1'], ['pants', '#C7B8FF']]],
    [[8.02, 12.4, -0.55], [13.2, 12.8, -1.1], [['pants', '#3F9C8A'], ['towel', '#FF7A1A'], ['tee', '#FFE14D'], ['sheet', '#FF8FB1']]],
    [[8.02, 18.6, -0.55], [13.2, 18.4, -1.1], [['sheet', '#FFFFFF'], ['tee', '#2B5CE6'], ['sock', '#FF4D6D'], ['sock', '#FF4D6D'], ['towel', '#7FD1FF']]],
  ]) {
    const pts = sag(a, b, 0.28); tube(pts, 0.014, '#F6EFE0', 'decor', 5);
    list.forEach(([kind, c], i) => { const t = 0.1 + i * 0.8 / list.length, q = t * 12, j = Math.floor(q), p = [0, 1, 2].map(n => lerp(pts[j][n], pts[j + 1][n], q - j)); hang(kind, ...p, c, { s: kind === 'sheet' ? 0.8 : 1.15 }); });
  }

  // skyline: two fading layers of setback towers, some with tanks and crowns
  {
    const wins = canvasTex(64, 64, (g, w, h) => { g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, w, h); g.fillStyle = '#CFE3F2'; for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) g.fillRect(i * 16 + 4, j * 16 + 4, 8, 9); }, [1 / 6, 1 / 7]);
    const layers = [[-34, 13, ['#8CC4E8', '#9ACDEB', '#A9C3EE', '#92CFDF'], 5, 15, 26], [-64, 17, ['#B3DDF6', '#BCE2F7', '#ABD8F4'], 8, 24, 44]], sr = rng(21);
    layers.forEach(([Z, n, cols, wd, h1, h2], L) => {
      const geos = [], add = (g, x, y, z, c, o) => { const q = place(g, x, y, z, o); tone.set(c); paint(q, () => tone); geos.push(q); };
      for (let i = 0; i < n; i++) {
        const x = (i - (n - 1) / 2) * (L ? 11 : 9.5) + (sr() - 0.5) * 3, w = wd * (1 + sr() * 0.7), h = h1 + sr() * (h2 - h1), z = Z - sr() * 8, c = cols[Math.floor(sr() * cols.length)], kind = L && i === 4 ? 9 : L && i === 12 ? 8 : Math.floor(sr() * 4);
        if (kind >= 8) { // two crowned landmarks
          let q = w * 1.1, y = 0; for (const [k1, h0] of [[1, 24], [0.78, 9], [0.6, 7], [0.42, 5]]) { add(blk(q * k1, h0, 4 * k1, 0.02), x, y + h0 / 2, z, c); y += h0; }
          if (kind === 9) { add(turned([[2, 0], [1.7, 1.6], [1.0, 2.4], [0.5, 3.4], [0.25, 4], [0.12, 9], [0, 9.5]], 8), x, y, z, c); } else { for (let j = 0; j < 4; j++) add(plate(arcPts(2 - j * 0.42, 2.6 - j * 0.5, 12), 0.6, { bevel: 0.02 }), x, y + j * 1.5, z + 0.8, c); add(turned([[0.4, 0], [0.16, 3], [0, 9]], 8), x, y + 4.5, z, c); }
          continue;
        }
        add(blk(w, h, 4, 0.02), x, h / 2, z, c);
        if (kind === 0) { add(blk(w * 0.7, 4, 3, 0.02), x, h + 2, z, c); add(blk(w * 0.4, 3, 2, 0.02), x, h + 5.5, z, c); add(blk(0.2, 5, 0.2, 0.01), x, h + 9, z, c); }
        else if (kind === 1) { add(blk(w + 0.6, 0.6, 4.6, 0.05), x, h, z, c); add(memo('fartank', () => turned([[0, 0], [1, 0], [0.92, 1.8], [1.08, 1.8], [0, 2.6]], 12)), x + w * 0.2, h + 1.8, z, c); for (const s of [-0.6, 0.6]) add(blk(0.16, 1.7, 0.16, 0.01), x + w * 0.2 + s, h + 0.95, z, c); }
        else if (kind === 2) { add(blk(w * 0.35, 2.4, 2.5, 0.02), x - w * 0.22, h + 1.2, z, c); add(turned([[0.35, 0], [0.35, 2.2], [0.5, 2.3], [0, 2.8]], 10), x + w * 0.25, h, z, c); }
        else { add(plate([[-w / 2, 0], [w / 2, 0], [w / 2 - 1, 2.6], [-w / 2 + 1, 2.6]], 4, { bevel: 0.02 }), x, h, z, c); add(blk(w * 0.25, 1.4, 1.5, 0.02), x + 0.5, h + 3.2, z, c); }
      }
      const m = mesh(join(geos), 0, -2, 0, new THREE.MeshBasicMaterial({ vertexColors: true, map: wins, fog: false })); m.castShadow = m.receiveShadow = false;
    });
    const sky = mesh(new THREE.PlaneGeometry(420, 190), 0, 55, -100, new THREE.MeshBasicMaterial({ fog: false, map: canvasTex(8, 256, (g, w, h) => { const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, '#58B8F5'); q.addColorStop(0.5, '#8FD3FB'); q.addColorStop(0.78, '#CDEBF5'); q.addColorStop(0.92, '#FFF1D2'); g.fillStyle = q; g.fillRect(0, 0, w, h); }) })); sky.castShadow = false;
  }
  const clouds = [];
  {
    const cr = rng(4), geo = [0, 1].map(v => { const r = rng(v + 2), g = join(Array.from({ length: 6 }, (_, i) => place(new THREE.IcosahedronGeometry(1, 4), (i - 2.5) * 1.15, r() * 0.5 + (i > 0 && i < 5 ? 0.45 : 0), (r() - 0.5) * 0.8, { sx: 1.25, sy: 0.75 + r() * 0.65, sz: 0.9 }))), p = g.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) < -0.15) p.setY(i, -0.15 + (p.getY(i) + 0.15) * 0.12); return crease(g, 1.1); }), mat = toon('#FFFFFF', { fog: false });
    for (let i = 0; i < 9; i++) { const m = mesh(geo[i % 2], -55 + i * 13 + cr() * 6, 14 + cr() * 34, -40 - cr() * 12, mat); m.scale.setScalar(1.3 + cr() * 1.3); m.castShadow = false; clouds.push(m); }
  }

  // ---- bake it all ----
  for (const L of Object.values(LAYERS)) for (const geos of L.at?.values() ?? []) { const m = new THREE.Mesh(bake(geos, L === LAYERS.room), L.mat); m.castShadow = !L.flat; m.receiveShadow = L.mat.type !== 'MeshBasicMaterial'; m.userData.prop = !!L.prop; root.add(m); }
  {
    const shield = new THREE.Mesh(join(shields.map(([a, b, c, d, z]) => place(new THREE.BoxGeometry(b - a, d - c, 0.5), (a + b) / 2, (c + d) / 2, z - 0.25))), new THREE.MeshBasicMaterial());
    root.add(shield); k.anim(() => { shield.visible = false; }); // only the scan at load sees it
    const quad = [], glint = [], tri = (l, ...p) => l.push(...p.flat());
    for (const [a, b, c, d, z, n] of panes) {
      tri(quad, [a, c, z], [b, c, z], [b, d, z], [a, c, z], [b, d, z], [a, d, z]);
      const h = d - c, w = b - a, lean = Math.min(0.55, h * 0.6);
      for (let i = 0; i < n; i++) for (const [o, t] of [[0.18, 0.09], [0.36, 0.035]]) { const x = a + w * (i + 0.12) / n + Math.min(w / n, 1.2) * o, y1 = c + h * 0.3, y2 = c + h * 0.3 + lean, s = lean * 0.7; if (x + s + t > b) continue; tri(glint, [x, y1, z + 0.004], [x + t, y1, z + 0.004], [x + t + s, y2, z + 0.004], [x, y1, z + 0.004], [x + t + s, y2, z + 0.004], [x + s, y2, z + 0.004]); }
    }
    for (const [list, color, opacity] of [[quad, '#9AD2FF', 0.17], [glint, '#FFFFFF', 0.62]]) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(list, 3)); const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, fog: false })); m.layers.set(1); m.userData.prop = true; root.add(m); }
  }

  // ---- life ----
  bushes.forEach((g, i) => { const list = plants.filter(p => p.kind === i); if (list.length) scatter(k, g, list, { prop: true, sway: (t, p) => Math.sin(t * 1.7 + p.x * 3 + p.y) * 0.05 }); });
  scatter(k, blossom, flowers, { prop: true, mat: paintMat({ side: THREE.DoubleSide }), sway: (t, p) => Math.sin(t * 1.9 + p.x * 5) * 0.12 });

  // curtains sucked out of the open windows
  const airy = breezy.map(({ x, sy, W }, i) => { const m = mesh(billow(W * 0.94, 1.55), x, sy + 1.42, -0.21, cloth(i ? '#FFE14D' : '#FFFFFF')); return [m, x, sy]; });
  // cats: they follow you with their eyes
  const cats = [[6 - 0.28, F(1) + 0.97, 0.03, '#3B3F52', '#2A2E3F', 0.3], [3.3, 0.66, -0.62, '#F2A65A', '#C9743A', -0.4], [5.35, F(6), 0.55, '#F2A65A', '#D9853E', 0.2], [-0.2, F(4) + 0.98, -0.3, '#8E94AA', '#5F667F', 0]].map(([x, y, z, fur, dark, ry]) => {
    const P = catParts(fur, dark), body = mesh(P.body, x, y, z, paintMat()), head = mesh(P.head, 0, 0.42, 0.05, body.material, { parent: body }), tail = mesh(P.tail, 0.06, 0.03, -0.03, body.material, { parent: body }); body.rotation.y = ry; head.rotation.order = 'YXZ';
    return { x, y, ry, head, tail };
  });
  // Mrs Adele leans out over her cushion, and steps back when a climber comes too near
  const NP = neighbourParts(), lady = mesh(NP.body, adele.x + 0.02, adele.sy + 0.03, -0.02, paintMat()), face = mesh(NP.head, 0, 0.56, 0.04, lady.material, { parent: lady }); face.rotation.order = 'YXZ'; let inAt = 0;
  // blinds that drop when somebody looks in
  const blinds = shy.map(({ x, sy, top, W }) => { const h = top - sy, m = mesh(join([place(blk(W - 0.03, h, 0.012, 0.004), 0, -h / 2, 0), place(blk(W - 0.03, 0.035, 0.03, 0.01), 0, -h, 0.005), place(ring(0.024, 0.007, 12), 0, -h - 0.045, 0.01)]), x, top, -0.21, paintMat({ color: '#FFE9A8' })); m.scale.y = 0.3; return [m, x, sy, 0.3]; });
  // somebody watching the game, their set flickering
  const glow = [mesh(new THREE.PlaneGeometry(2.0, 1.75), telly.x, telly.sy + 0.7, -1.12, new THREE.MeshBasicMaterial({ color: '#7FD1FF' })), mesh(join([paint(place(ball(16), 0, 0.72, 0, { sx: 0.27, sy: 0.31, sz: 0.1 }), () => '#1C2A66'), paint(turned([[0, 0], [0.33, 0], [0.32, 0.36], [0.24, 0.52], [0.08, 0.58], [0.07, 0.66], [0, 0.66]], 16).scale(1, 1, 0.3), () => '#1C2A66')]), telly.x + 0.12, telly.sy + 0.2, -0.75, new THREE.MeshBasicMaterial({ vertexColors: true }))], tv = [new THREE.Color('#7FB4FF'), new THREE.Color('#A9E4FF'), new THREE.Color('#8E9CFF'), new THREE.Color('#FFE3C2')];

  // steam: a grating in the pavement, a chimney, the laundry's vent
  const PUFF = 9, vents = [[-8.8, 0.05, 1.0, 1.7, 2.2], [6.8, ROOF + 2.4, -3.2, 1.3, 1.9], [-0.6, ROOF + 0.95, -1.6, 1.1, 1.4]], steam = new THREE.InstancedMesh(memo('puff', () => puffs(['#DCEBF5', '#F4FAFF', '#FFFFFF'])), paintMat({ fog: false }), PUFF * vents.length);
  steam.userData.prop = true; steam.frustumCulled = false; root.add(steam);
  bx(-9.3, -8.3, 0.0, 0.025, 0.7, 1.3, PAL.iron, { bevel: 0.008, body: false }); for (let i = 0; i < 8; i++) D(blk(0.05, 0.02, 0.5, 0.005), -9.2 + i * 0.115, 0.03, 1.0, '#8A93AB');
  // tame pigeons wheeling over the loft
  const BIRDS = 11, wheel = new THREE.InstancedMesh(memo('gull', () => { const pos = []; for (const s of [-1, 1]) pos.push(...(s > 0 ? [0, 0, 0.1, 0.2, 0.09, 0.07, 0, 0, -0.07, 0.2, 0.09, 0.07, 0.44, 0.02, -0.06, 0, 0, -0.07] : [0, 0, 0.1, 0, 0, -0.07, -0.2, 0.09, 0.07, -0.2, 0.09, 0.07, 0, 0, -0.07, -0.44, 0.02, -0.06])); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); return join([crease(g, 0.3), place(ball(8), 0, 0, 0, { sx: 0.09, sy: 0.08, sz: 0.32 })]); }), toon('#F4F1EA', { side: THREE.DoubleSide }), BIRDS);
  wheel.userData.prop = true; wheel.frustumCulled = false; wheel.castShadow = false; root.add(wheel);
  const drops = new THREE.InstancedMesh(ball(8), toon('#A9E4FF'), drips.length); drops.userData.prop = true; drops.frustumCulled = false; root.add(drops);

  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new V3(), Sc = new V3();
  const ease = (o, key, to, k2) => { o[key] += (to - o[key]) * Math.min(1, k2); };
  k.anim((dt, t, rig) => {
    for (const c of clouds) { c.position.x += dt * 0.5; if (c.position.x > 66) c.position.x = -66; }
    flag.rotation.y = Math.sin(t * 3) * 0.2 - 0.2; spinner.rotation.y = t * 4;
    for (const [m, amp, phase, y] of swinging) if (inView(rig, y)) { m.rotation.x = Math.sin(t * 1.6 + phase) * amp * 0.6 + amp * 0.3; m.rotation.z = Math.sin(t * 1.1 + phase * 2) * amp * 0.3; }
    for (const [m, x, y] of airy) if (inView(rig, y)) { m.scale.z = 0.85 + 0.22 * Math.sin(t * 1.3 + x) + 0.08 * Math.sin(t * 3.1); m.scale.y = 1.0 - 0.05 * Math.sin(t * 1.3 + x); }
    for (const c of cats) if (inView(rig, c.y)) {
      const see = near(rig, c.x, c.y, 4.5), hx = see ? clamp(Math.atan2(rig.pos.x - c.x, 1.2) - c.ry, -1.1, 1.1) : Math.sin(Math.floor(t / 3 + c.x) * 12.9) * 0.6, hy = see ? clamp((c.y + 0.4 - rig.pos.y) * 0.4, -0.5, 0.5) : 0.1;
      ease(c.head.rotation, 'y', hx, dt * 5); ease(c.head.rotation, 'x', hy, dt * 5); c.tail.rotation.y = Math.sin(t * (see ? 5 : 1.8) + c.x) * 0.45;
    }
    if (inView(rig, adele.sy)) {
      const shyNow = near(rig, adele.x, adele.sy + 0.2, 1.7); ease(lady.position, 'z', shyNow ? -0.72 : -0.02, dt * 4); lady.rotation.z = Math.sin(t * 0.8) * 0.02;
      ease(face.rotation, 'y', rig ? clamp(Math.atan2(rig.pos.x - adele.x, 2), -0.9, 0.9) : Math.sin(t * 0.4) * 0.6, dt * 3); ease(face.rotation, 'x', rig ? clamp((adele.sy + 0.4 - rig.pos.y) * 0.16, -0.45, 0.5) : 0.12, dt * 3); face.position.y = 0.56 + Math.sin(t * 2.2) * 0.006;
    }
    for (const b of blinds) ease(b[0].scale, 'y', near(rig, b[1], b[2], 1.9) ? 1 : b[3], dt * 7);
    if (inView(rig, telly.sy)) { glow[0].material.color.copy(tv[Math.floor((Math.sin(Math.floor(t * 3.3) * 91.7) * 0.5 + 0.5) * 3.99)]); glow[1].rotation.z = Math.sin(t * 1.4) * 0.05; }
    vents.forEach(([x, y, z, s, rise], v) => { for (let i = 0; i < PUFF; i++) { const u = (t * 0.22 + i / PUFF + v * 0.31) % 1, q = s * Math.sin(Math.min(1, u * 1.15) * Math.PI) ** 0.7 * (0.25 + u * 0.75) + 0.0001; M.compose(P.set(x + Math.sin(i * 2.3 + t * 0.5) * 0.12 * (1 + u * 2) + u * u * 0.9, y + u * rise, z + Math.cos(i * 1.7) * 0.12), Q.setFromEuler(E.set(0, i * 2.1 + t * 0.2, 0)), Sc.setScalar(q)); steam.setMatrixAt(v * PUFF + i, M); } });
    steam.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < BIRDS; i++) { const a = t * 0.42 + i * 0.16 + Math.sin(i * 7) * 0.12, r = 7 + Math.sin(i * 3.1) * 1.2 + Math.sin(t * 0.21) * 1.5; M.compose(P.set(2 + Math.cos(a) * r, ROOF + 3.6 + Math.sin(a * 2 + i) * 0.5 + (i % 3) * 0.5, -11 + Math.sin(a) * r * 0.6), Q.setFromEuler(E.set(0, -a, 0.25)), Sc.set(1, Math.sin(t * 11 + i * 1.7) * 2.2, 1)); wheel.setMatrixAt(i, M); }
    wheel.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < drips.length; i++) { const [x, y, z] = drips[i], u = (t * 0.45 + i * 0.37) % 1, s = u < 0.55 ? u / 0.55 * 0.04 : 0.04, fall = u < 0.55 ? 0 : (u - 0.55) ** 2 * 26; M.makeScale(s, s * 1.35, s).setPosition(x, y - fall, z); drops.setMatrixAt(i, M); }
    drops.instanceMatrix.needsUpdate = true;
  });

  flock(k, [[3.3, F(2) + 0.97, 0.14], [3.6, F(2) + 0.97, 0.16], [-2.7, F(4) + 1.35, 0.16], [5.6, ROOF + 0.1, 0.5], [6.1, ROOF + 0.1, 0.6], [-5.2, F(3) - 0.3, 0.12], [-5.5, F(6) + 0.1, 0.12], [-2.1, 4.03, 0.12], [CRUX2.goal[0] + 0.25, CRUX2.goal[1], 0.24], [CRUX1.goal[0] - 0.3, CRUX1.goal[1] + 0.9, 0.08], [5.4, ROOF + 0.68, -1.5], [5.75, ROOF + 0.68, -1.5]]);

  // event: someone's flower pot gets knocked off a sill above you
  dropper(k, { spots: () => potSpots, make: () => {
    const g = new THREE.Group(), p = k.mesh(potGeo, paintMat(), g), l = k.mesh(bushes[0], p.material, g);
    l.scale.setScalar(0.34); l.position.y = 0.32;
    return g;
  } });

  return Object.assign(k, {
    name: 'ROOFTOP',
    checkpoints: [
      { name: 'STREET', y: 0, grips: [null, null, [0.22, 0], [-0.22, 0]] },
      { name: 'BALCONY', y: by, grips: [[-0.35, by + 1.05], [0.35, by + 1.05], [0.25, by], [-0.25, by]] },
      { name: 'FIRE ESCAPE', y: F(7), grips: [[4.6, F(7) + 1.05], [5.3, F(7) + 1.05], [5.2, F(7)], [4.7, F(7)]] },
    ],
    title: { grips: [[-1.0, ROOF + 0.1], [-0.6, ROOF + 0.1], [-0.4, 28.4], null] },
    sections: [
      { name: 'STREET', y: 0 }, { name: 'EASY', y: F(1) }, { name: 'BALCONY', y: F(3) },
      { name: 'CRUMBLE', y: F(4) }, { name: 'FIRE ESCAPE', y: F(6) }, { name: 'THE WALL', y: F(7) }, { name: 'ROOF', y: ROOF },
    ],
    finish, top: ROOF + 1, bounds: [BX1, BX2],
  });
}
