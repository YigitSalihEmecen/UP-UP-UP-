import * as THREE from 'three';
import { makeKit, toon, canvasTex, rng, GEO, flock, drift, dropper, tubeGeo } from '../kit.js';
import { play, audioOut } from '../audio.js';
import { makeWind } from '../wind.js';

const P = {
  granite: '#AEB6BE', slab: '#D3D5D1', crack: '#8E979F', roof: '#7D858E', upper: '#A5ADB5', chimney: '#8C9AA8', summit: '#B8BEC4',
  rust: ['#C2703D', '#D49A5A', '#A65A3A', '#B98A6E'], dirt: '#8C8A80', joint: '#2F3A44',
  moss: '#5E8F3C', snow: '#F4F8FF', ice: '#BFE9FF',
  metal: '#BCC3CC', rusty: '#8A5A3A', grass: '#7DBE55', pine: ['#2E7D4F', '#3A8F5C'],
};
const LY = 15.8, RY = 26.2, TOPY = 40.6;
const ROOF0 = 22.2, ROOF1 = 26, OUT = 0.9;
const CX = 0.45;
const GUST_EVERY = 17, GUST_AT = 9, GUST_LEN = 4;
export const gustAt = t => { const p = ((t % GUST_EVERY) + GUST_EVERY) % GUST_EVERY - GUST_AT; return p > 0 && p < GUST_LEN ? Math.sin(Math.PI * p / GUST_LEN) ** 2 : 0; };

const sm = (a, b, v) => THREE.MathUtils.smoothstep(v, a, b);
const lerp = THREE.MathUtils.lerp;
const frac = v => v - Math.floor(v);
const hash = (x, y) => frac(Math.sin(x * 127.1 + y * 311.7) * 43758.5453);
const vnoise = (x, y) => {
  const xi = Math.floor(x), yi = Math.floor(y), u = sm(0, 1, x - xi), v = sm(0, 1, y - yi);
  return lerp(lerp(hash(xi, yi), hash(xi + 1, yi), u), lerp(hash(xi, yi + 1), hash(xi + 1, yi + 1), u), v);
};
const fbm = (x, y) => vnoise(x, y) * 0.5 + vnoise(x * 2.1 + 5, y * 2.1) * 0.3 + vnoise(x * 4.3, y * 4.3 + 9) * 0.2;

const ridgeX = y => -0.2 + 0.35 * Math.sin((y - 34.2) * 0.6);
const halfW = y => (y < 34 ? lerp(4.0, 2.6, sm(6, 30, y)) : lerp(2.6, 0.9, sm(34, 40.8, y))) + 0.9 * (vnoise(3, y * 0.35) - 0.5) * (1 - sm(34, 38, y));
const flakeX = y => lerp(-1.6, -2.3, (y - 4.3) / 3.6);

// The mountain's profile: how far out the rock stands at (x, y). Blocks are built on it, the backdrop follows it.
export function face(x, y) {
  let z = OUT * sm(ROOF0, ROOF1, y) + 0.12 * Math.sin(x * 0.8 + y * 0.35) * Math.sin(y * 0.27) + 0.32 * (vnoise(x * 0.42 + 11, y * 0.33) - 0.5);
  const ch = sm(28.3, 28.9, y) * (1 - sm(33.8, 34.4, y));
  if (ch) { const a = Math.abs(x); z += 0.9 * ch * sm(0.62, 0.86, a) * (1 - sm(2.2, 2.8, a)); }
  const ar = sm(33.8, 35.2, y);
  if (ar) z += ar * (0.3 - 0.3 * Math.abs(x - ridgeX(y)));
  const a = Math.abs(x) - halfW(y);
  if (a > 0.2) z += 1.3 * sm(0.2, 1.1, a) * sm(0.42, 0.62, vnoise(x > 0 ? 7 : 19, y * 0.16)) * (1 - sm(36, 39, y));
  if (a > 0) z -= Math.min(14, 0.7 * a ** 1.7);
  if (y > TOPY + 0.1) z -= 3 * (y - TOPY - 0.1) ** 2;
  return z;
}
const blockEdge = (x, y) => halfW(y) + 0.3 + 1.9 * vnoise(x * 0.6 + 2, y * 0.45);
const peakY = x => { const a = Math.abs(x); return TOPY + 0.3 - (a < 1.6 ? 0.3 * a * a : 0.77 + (a - 1.6) * 1.15) + 1.6 * (vnoise(x * 0.5, 3) - 0.5) * sm(1.5, 3, a); };

const _c = new THREE.Color();
function rockColor(x, y, out) {
  const n = fbm(x * 0.6, y * 0.6);
  const mix = (c, t) => { if (t > 0) out.lerp(_c.set(c), Math.min(1, t)); };
  out.set(P.granite);
  mix(P.dirt, (1 - sm(0, 2.2, y)) * 0.5);
  mix(P.slab, sm(2, 3, y) * (1 - sm(9.2, 10, y)));
  mix(P.crack, sm(9.2, 10, y) * (1 - sm(15.5, 16, y)));
  const rb = sm(15.6, 15.9, y) * (1 - sm(22.1, 22.4, y));
  if (rb) mix(P.rust[Math.floor((y - LY - 1.0) / 0.6 + 100) % 4], rb * 0.9);
  mix(P.roof, sm(22.1, 22.6, y) * (1 - sm(26.2, 27, y)));
  mix(P.upper, sm(26.2, 27, y) * (1 - sm(28.2, 29, y)));
  mix(P.chimney, sm(28.2, 29, y) * (1 - sm(34, 35, y)));
  mix(P.summit, sm(34, 35, y));
  return out.multiplyScalar(0.86 + 0.26 * n);
}

export function build(scene) {
  const k = makeKit(scene, { sky: '#BFE8DF' });
  const { B, root } = k;
  const rand = rng(31);
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const tmpC = new THREE.Color();
  const rnd = ([a, b]) => a + rand() * (b - a);

  const rockTex = canvasTex(512, 512, (g, w, h) => {
    const r = rng(5);
    g.fillStyle = '#ECECEC'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 420; i++) {
      const x = r() * w, y = r() * h, rad = 4 + r() * 22, q = r();
      g.fillStyle = q < 0.45 ? `rgba(255,255,255,${0.25 + r() * 0.3})` : q < 0.8 ? `rgba(70,95,100,${0.08 + r() * 0.14})` : `rgba(190,205,150,${0.15 + r() * 0.2})`;
      g.beginPath();
      for (let j = 0; j < 7; j++) { const a = j / 7 * Math.PI * 2, rr = rad * (0.5 + r() * 0.7); g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
      g.fill();
    }
    for (let i = 0; i < 2200; i++) { g.fillStyle = r() < 0.6 ? `rgba(50,60,70,${0.2 + r() * 0.3})` : 'rgba(255,255,255,0.6)'; g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2); }
    g.strokeStyle = 'rgba(40,48,56,0.35)';
    for (let i = 0; i < 10; i++) {
      g.lineWidth = 1 + r(); g.beginPath();
      let x = r() * w, y = r() * h; g.moveTo(x, y);
      for (let j = 0; j < 5; j++) { x += (r() - 0.5) * 50; y += 10 + r() * 30; g.lineTo(x, y); }
      g.stroke();
    }
  }, [1, 1]);
  rockTex.repeat.set(1, 1);
  const rockMat = toon('#fff', { map: rockTex, vertexColors: true });

  // =========================================================
  // BACKDROP: the massif behind and around the blocks, dark in the joints
  // =========================================================
  {
    const MW = 34, MH = 47;
    const geo = new THREE.PlaneGeometry(MW, MH, 90, 130);
    geo.translate(0, MH / 2 - 1.5, 0);
    const pos = geo.attributes.position, col = new Float32Array(pos.count * 3), uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      let y = pos.getY(i), z;
      const py = peakY(x);
      if (y > py) { const over = y - py; z = face(x, py) - over * 2.5; y = py + over * 0.35; } else z = face(x, y);
      const inBlocks = 1 - sm(-0.4, 0.2, Math.abs(x) - blockEdge(x, y));
      const off = sm(0, 2.5, Math.abs(x) - halfW(y));
      const r1 = Math.abs(vnoise(x * 0.5, y * 0.4 + 3) * 2 - 1);
      z += -0.34 * inBlocks + off * (1.6 * (fbm(x * 0.22 + 3, y * 0.22) - 0.5) + 0.6 * (r1 - 1));
      const side = sm(1.2, 3.6, Math.abs(x)), toeTop = 0.5 + 2.1 * side;
      const toe = Math.max(0, toeTop - y) ** 1.7 * (0.45 + 0.45 * side) * (0.8 + 0.4 * fbm(x * 0.35 + 9, 2));
      z += toe;
      pos.setXYZ(i, x, y, z);
      uv.setXY(i, (x + z) * 0.28, (y - toe * 0.6) * 0.28);
      rockColor(x, y, tmpC).lerp(_c.set(P.joint), inBlocks * 0.75);
      if (y > 33 && fbm(x * 0.7, y * 0.7) > 0.52) tmpC.lerp(_c.set(P.snow), sm(33, 37, y) * (1 - inBlocks));
      col[i * 3] = tmpC.r; col[i * 3 + 1] = tmpC.g; col[i * 3 + 2] = tmpC.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const flat = geo.toNonIndexed();
    flat.computeVertexNormals();
    k.mesh(flat, rockMat);
    geo.dispose();
  }

  // =========================================================
  // FRACTURED ROCK: each section is split along its own joint sets into pieces of every size.
  // Pieces inherit depth and tilt from the mass they broke from, so big structures stay coherent.
  // The upward-facing edges of the pieces are the holds.
  // =========================================================
  const MAIN = { p: [], c: [], u: [], ox: 0, oy: 0 };
  const areaOf = poly => { let a = 0; for (let i = 0; i < poly.length; i++) { const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length]; a += x1 * y2 - x2 * y1; } return a / 2; };
  const centroid = poly => { let x = 0, y = 0; for (const p of poly) { x += p[0]; y += p[1]; } return [x / poly.length, y / poly.length]; };
  const bbox = poly => { let x1 = 1e9, x2 = -1e9, y1 = 1e9, y2 = -1e9; for (const [x, y] of poly) { x1 = Math.min(x1, x); x2 = Math.max(x2, x); y1 = Math.min(y1, y); y2 = Math.max(y2, y); } return [x1, x2, y1, y2]; };
  // keep the side of the line n·p <= d
  const clip = (poly, nx, ny, d) => {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length], da = nx * a[0] + ny * a[1] - d, db = nx * b[0] + ny * b[1] - d;
      if (da <= 0) out.push(a);
      if ((da < 0) !== (db < 0) && da !== db) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    }
    return out.length >= 3 && Math.abs(areaOf(out)) > 1e-4 ? out : null;
  };
  const cutPoly = (poly, px, py, ang, gap = 0) => {
    const nx = -Math.sin(ang), ny = Math.cos(ang), d = nx * px + ny * py;
    return [clip(poly, nx, ny, d - gap), clip(poly, -nx, -ny, -d - gap)];
  };
  const rect = (x1, x2, y1, y2) => [[x1, y1], [x2, y1], [x2, y2], [x1, y2]];

  const leaves = [];
  function shatter(poly, S, z = 0, gx = S.gx ?? 0, gy = S.gy ?? 0, lvl = 0) {
    if (!poly) return;
    const a = Math.abs(areaOf(poly)), [x1, x2, y1, y2] = bbox(poly), w = x2 - x1, h = y2 - y1;
    const [cx, cy] = centroid(poly);
    if (S.zone && a < 7) S = S.zone(cx, cy);
    if (lvl > 1 && poly.every(([x, y]) => cut(x, y)) && cut(cx, cy)) return;
    const stop = a < S.min || Math.min(w, h) < 0.22 || (a < S.max && a < S.max * Math.pow(rand(), S.pow ?? 1.6)) || lvl > 14;
    if (stop) { leaves.push({ poly, z, gx, gy, S }); return; }
    const across = h > w * (S.aspect ?? 1);
    let ang = across ? (S.bed ?? 0) + (rand() - 0.5) * (S.bedJit ?? 0.3) : Math.PI / 2 + (S.joint ?? 0) + (rand() - 0.5) * (S.jointJit ?? 0.3);
    if (rand() < (S.mix ?? 0.12)) ang += Math.PI / 2 + (rand() - 0.5) * 0.6;
    const px = cx + (rand() - 0.5) * w * 0.35, py = cy + (rand() - 0.5) * h * 0.35;
    const [A, Bp] = cutPoly(poly, px, py, ang);
    if (!A || !Bp) { leaves.push({ poly, z, gx, gy, S }); return; }
    const k2 = Math.min(1, Math.sqrt(a) / 2), gm = S.gmax ?? 0.35;
    const jit = () => [z + (rand() - 0.5) * (S.dz ?? 0.25) * k2, THREE.MathUtils.clamp(gx + (rand() - 0.5) * (S.dg ?? 0.3) * k2, -gm, gm), THREE.MathUtils.clamp(gy + (rand() - 0.5) * (S.dg ?? 0.3) * k2 + (S.gy ?? 0) * 0.1, -gm, gm)];
    shatter(A, S, ...jit(), lvl + 1);
    shatter(Bp, S, ...jit(), lvl + 1);
  }

  // depth of the pieces for the body: planes over their bounding boxes
  const dgrid = new Map();
  const dkey = (cx, cy) => cx * 100003 + cy;
  const pieceDepth = (x, y, rq) => {
    let z = -9;
    for (let cx = Math.floor(x - rq); cx <= Math.floor(x + rq); cx++) for (let cy = Math.floor(y - rq); cy <= Math.floor(y + rq); cy++) {
      const list = dgrid.get(dkey(cx, cy));
      if (list) for (const e of list) {
        if (x + rq < e.x1 || x - rq > e.x2 || y + rq < e.y1 || y - rq > e.y2) continue;
        const px = Math.min(e.x2, Math.max(e.x1, x)), py = Math.min(e.y2, Math.max(e.y1, y));
        z = Math.max(z, e.z0 + e.gx * (px - e.cx) + e.gy * (py - e.cy) + e.bulge * 0.6);
      }
    }
    return z;
  };

  const tri = (T, a, b, c, out, col) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * out[0] + ny * out[1] + nz * out[2] < 0) [b, c] = [c, b];
    for (const p of [a, b, c]) { T.p.push(p[0] - T.ox, p[1] - T.oy, p[2]); T.c.push(col.r, col.g, col.b); T.u.push((p[0] + p[2]) * 0.28, p[1] * 0.28); }
  };
  const baseC = new THREE.Color(), sideC = new THREE.Color();
  // one piece → a faceted prism with a gently bulged, tilted face
  function piece(L, o = {}) {
    const T = o.target ?? MAIN, S = L.S;
    let poly = L.poly;
    if (areaOf(poly) < 0) poly = [...poly].reverse();
    const [cx, cy] = centroid(poly), a = areaOf(poly);
    const j = 0.025 + rand() * 0.05 * (S.irr ?? 1);
    const inset = poly.map(([x, y]) => { const dx = cx - x, dy = cy - y, d = Math.hypot(dx, dy) || 1, s = Math.min(j, d * 0.3) / d; return [x + dx * s, y + dy * s]; });
    const z0 = face(cx, cy) + (S.z ?? 0) + THREE.MathUtils.clamp(L.z, S.zmin ?? -0.05, S.zmax ?? 0.4) + (o.dz ?? 0);
    const zr = Math.max(0.15, 0.55 / Math.sqrt(a));
    const fgx = (face(cx + 0.35, cy) - face(cx - 0.35, cy)) / 0.7, fgy = (face(cx, cy + 0.35) - face(cx, cy - 0.35)) / 0.7;
    const gx = THREE.MathUtils.clamp(fgx + THREE.MathUtils.clamp(L.gx + (rand() - 0.5) * 0.14, -zr, zr), -1.4, 1.4);
    const gy = THREE.MathUtils.clamp(fgy + THREE.MathUtils.clamp(L.gy + (rand() - 0.5) * 0.14, -zr, zr), -1.4, 1.4);
    const zAt = (x, y) => z0 + gx * (x - cx) + gy * (y - cy);
    const bulge = Math.min(0.16, 0.05 + 0.06 * Math.sqrt(a)) * (0.4 + rand() * 0.6);
    const F = inset.map(([x, y]) => [x, y, zAt(x, y)]);
    const back = F.map(([x, y, z]) => [x, y, z - (o.depth ?? 1.0) - Math.abs(gx) - Math.abs(gy)]);
    const ax = cx + (rand() - 0.5) * 0.3 * Math.sqrt(a), ay = cy + (rand() - 0.5) * 0.3 * Math.sqrt(a), apex = [ax, ay, zAt(ax, ay) + bulge];
    o.color ? baseC.set(o.color) : rockColor(cx, cy, baseC);
    baseC.multiplyScalar(0.92 + rand() * 0.16);
    const topCol = o.top ?? S.top?.(cx, cy);
    for (let i = 0; i < F.length; i++) {
      const p = F[i], q = F[(i + 1) % F.length];
      tri(T, apex, p, q, [0, 0, 1], baseC);
      const ex = q[0] - p[0], ey = q[1] - p[1], el = Math.hypot(ex, ey) || 1, nx = ey / el, ny = -ex / el;
      sideC.copy(ny > 0.5 && topCol ? _c.set(topCol) : baseC).multiplyScalar(ny > 0.5 ? (topCol ? 1 : 1.08) : ny < -0.5 ? 0.5 : 0.72);
      const bp = back[i], bq = back[(i + 1) % F.length];
      tri(T, p, bp, bq, [nx, ny, 0], sideC);
      tri(T, p, bq, q, [nx, ny, 0], sideC);
    }
    const [x1, x2, y1, y2] = bbox(inset);
    if (o.solid !== false) {
      const e = { x1, x2, y1, y2, z0, gx, gy, cx, cy, bulge };
      for (let gxi = Math.floor(x1); gxi <= Math.floor(x2); gxi++) for (let gyi = Math.floor(y1); gyi <= Math.floor(y2); gyi++) (dgrid.get(dkey(gxi, gyi)) ?? dgrid.set(dkey(gxi, gyi), []).get(dkey(gxi, gyi))).push(e);
    }
    return { F, cx, cy, a, zAt, bulge, inset, x1, x2, y1, y2 };
  }
  const meshOf = T => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(T.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(T.c, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(T.u, 2));
    g.computeVertexNormals();
    return k.mesh(g, rockMat);
  };
  const inCorridor = (x, y) => Math.abs(x) < halfW(y) - 0.2;

  // the upward-facing edges of a piece are holds; big faces get a few chips
  function holdsOf(pc, o = {}) {
    const out = [];
    for (let i = 0; i < pc.F.length; i++) {
      const p = pc.F[i], q = pc.F[(i + 1) % pc.F.length];
      const ex = q[0] - p[0], ey = q[1] - p[1], el = Math.hypot(ex, ey), ny = -ex / (el || 1);
      if (el < 0.14 || ny < 0.42) continue;
      const s = Math.min(0.05, el * 0.15) / el, ax = p[0] + ex * s, ay = p[1] + ey * s, bx = q[0] - ex * s, by = q[1] - ey * s;
      if (!inCorridor((ax + bx) / 2, (ay + by) / 2)) continue;
      const n = Math.ceil(Math.hypot(ax - bx, ay - by) / 0.8);
      for (let j = 0; j < n; j++) {
        const t1 = j / n, t2 = (j + 1) / n, z1 = lerp(q[2], p[2], t1), z2 = lerp(q[2], p[2], t2);
        const h = k.hold(lerp(bx, ax, t1), lerp(by, ay, t1), lerp(bx, ax, t2), lerp(by, ay, t2), Math.max(z1, z2) - 0.02, o.mat ?? 'stone', o);
        h.base = o.base ?? 0;
        out.push(h);
      }
      if (rand() < 0.2) B.add('sph', (ax + bx) / 2, (ay + by) / 2 - 0.01, Math.max(p[2], q[2]) + 0.01, Math.min(0.26, el * 0.4), 0.025, 0.03, '#E6E2D6', [0, 0, Math.atan2(ey, ex)]);
    }
    if (o.chips !== false && pc.a > (o.chipArea ?? 0.8) && inCorridor(pc.cx, pc.cy)) {
      const inside = (x, y) => pc.inset.every((p, i) => { const q = pc.inset[(i + 1) % pc.inset.length]; return (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]) > 0.12; });
      for (let x = pc.x1 + 0.2; x < pc.x2 - 0.15; x += 0.55) for (let y = pc.y1 + 0.3; y < pc.y2 - 0.2; y += 0.5) {
        const px = x + (rand() - 0.5) * 0.2, py = y + (rand() - 0.5) * 0.15;
        if (rand() < 0.65 && inside(px, py)) out.push(chip(px, py, pc.zAt(px, py) + pc.bulge * 0.5, o.base));
      }
    }
    return out;
  }
  const chip = (x, y, z, base = 0) => {
    const w = 0.16 + rand() * 0.14;
    B.add('dodo', x, y - 0.04, z - 0.06, w + 0.08, 0.12, 0.2, rockColor(x, y, tmpC).offsetHSL(0, -0.03, 0.08).getStyle(), [0.3, rand(), (rand() - 0.5) * 0.4]);
    const h = k.hold(x - w / 2, y, x + w / 2, y, z + 0.03, 'stone');
    h.base = base;
    return h;
  };
  const cut = (x, y) => y > peakY(x) - 0.25 || Math.abs(x) > blockEdge(x, y);
  const XE = 7.5;

  // ---- gear left on the mountain ----
  let front = (x, y) => face(x, y);
  const bolt = (x, y, usable = true, color = P.metal) => {
    const z = front(x, y) - 0.01;
    B.add('box', x, y, z + 0.015, 0.07, 0.13, 0.025, color);
    B.add('cyl', x, y + 0.035, z + 0.04, 0.035, 0.04, 0.035, '#8A9099', [Math.PI / 2, 0, 0]);
    if (usable) k.hold(x - 0.06, y - 0.045, x + 0.06, y - 0.045, z + 0.06, 'metal').base = 0;
  };
  const piton = (x, y, z) => {
    B.add('box', x, y, z - 0.03, 0.12, 0.025, 0.14, P.rusty);
    B.add('tor', x, y - 0.05, z + 0.03, 0.11, 0.11, 0.25, '#6B6F75', [0, Math.PI / 2, 0]);
    k.hold(x - 0.07, y + 0.015, x + 0.07, y + 0.015, z, 'metal').base = 0;
  };
  function quickdraw(x, y, color, ph) {
    const z = front(x, y) + 0.04;
    bolt(x, y, false);
    const mv = k.mover(x, y, t => 0.16 * Math.sin(t * 1.8 + ph));
    const b = mv.batch;
    b.add('tor', x, y - 0.07, z + 0.03, 0.12, 0.17, 0.25, '#C9CED6', [0, Math.PI / 2, 0]);
    b.add('box', x, y - 0.21, z + 0.03, 0.035, 0.18, 0.014, color);
    b.add('tor', x, y - 0.35, z + 0.03, 0.12, 0.17, 0.25, '#C9CED6', [0, Math.PI / 2, 0]);
    k.hold(x - 0.06, y - 0.4, x + 0.06, y - 0.4, z + 0.06, 'metal', { mover: mv }).base = 0;
  }
  const mossTop = () => rand() < 0.35 ? (rand() < 0.5 ? P.moss : '#6FA048') : undefined;
  const snowTop = (x, y) => y > 35.5 && rand() < sm(35.5, 38, y) + 0.3 ? P.snow : undefined;

  // ---- the sections: how each kind of rock breaks ----
  const SEC = {
    base: { min: 0.3, max: 5, mix: 0.25, aspect: 1, bed: 0.15, dz: 0.4, dg: 0.4, zmin: -0.05, zmax: 0.45, top: mossTop, color: (x, y) => rockColor(x, y, tmpC).lerp(_c.set(P.dirt), 0.3) },
    slab: { min: 0.5, max: 6, stop: 0.28, aspect: 0.7, bed: 0.28, bedJit: 0.35, jointJit: 0.5, dz: 0.18, dg: 0.2, gy: -0.15, zmin: -0.05, zmax: 0.3 },
    crack: { min: 0.3, max: 3.5, aspect: 2.6, bedJit: 0.5, jointJit: 0.1, dz: 0.25, dg: 0.25, zmin: -0.05, zmax: 0.35, top: (x, y) => y > 11 && y < 14 ? (rand() < 0.6 ? P.moss : '#4C7A31') : mossTop() },
    rotten: { min: 0.18, max: 2.2, pow: 1.2, aspect: 0.4, mix: 0.25, bed: 0.08, bedJit: 0.12, jointJit: 0.6, dz: 0.3, dg: 0.2, zmin: -0.02, zmax: 0.4, irr: 0.4 },
    roof: { min: 0.25, max: 3.2, mix: 0.25, aspect: 1, bedJit: 0.4, jointJit: 0.5, dz: 0.22, dg: 0.25, gy: 0.18, zmin: -0.05, zmax: 0.3 },
    cap: { min: 0.3, max: 1.3, stop: 0.1, aspect: 99, jointJit: 0.6, dz: 0.12, dg: 0.15, gy: 0.2, z: 0.28, zmin: 0, zmax: 0.2, top: mossTop },
    band: { min: 0.3, max: 1.2, stop: 0.2, aspect: 99, jointJit: 0.4, dz: 0.18, dg: 0.2, zmin: -0.05, zmax: 0.25 },
    upper: { min: 0.25, max: 4.5, aspect: 1.1, bed: -0.2, bedJit: 0.7, jointJit: 0.6, dz: 0.5, dg: 0.45, mix: 0.25, zmin: -0.05, zmax: 0.55 },
    pillar: { min: 0.35, max: 4, pow: 1.3, aspect: 2, mix: 0.2, bedJit: 0.6, jointJit: 0.22, dz: 0.2, dg: 0.15, zmin: -0.05, zmax: 0.25, irr: 0.5, top: () => rand() < 0.3 ? '#A3B07A' : undefined },
    slot: { min: 0.15, max: 0.6, stop: 0.2, aspect: 1, bedJit: 0.4, jointJit: 0.4, dz: 0.12, dg: 0.2, zmin: -0.05, zmax: 0.2 },
    arete: { min: 0.2, max: 3, mix: 0.25, aspect: 1, bed: 0.3, bedJit: 0.7, jointJit: 0.6, dz: 0.35, dg: 0.4, zmin: -0.05, zmax: 0.45, top: snowTop },
  };
  {
    const wob = (x, y, amp) => y + amp * (fbm(x * 0.22 + 7, y * 0.13) - 0.5) * 2.4;
    const low = { gx: 0, gy: 0, min: 0, max: 0, zone: (x, y) => wob(x, y, 1.1) < 2.6 ? SEC.base : SEC.slab };
    const mid = { gx: 0, gy: 0, min: 0, max: 0, zone: (x, y) => wob(x, y, 0.8) < 9.8 ? SEC.slab : SEC.crack };
    const rr = { gx: 0, gy: 0, min: 0, max: 0, zone: (x, y) => wob(x, y, 0.7) < ROOF0 ? SEC.rotten : SEC.roof };
    const [lowR, midR0] = cutPoly(rect(-XE, XE, 0, LY - 0.35), 0, 8.6, 0.2);
    const [crackL, crackRt] = cutPoly(midR0, CX, 12.5, Math.PI / 2 + 0.03, 0.13);
    shatter(lowR, low);
    shatter(crackL, mid);
    shatter(crackRt, mid);
    shatter(rect(-XE, XE, LY - 0.35, RY - 0.55), rr);
    shatter(rect(-XE, XE, RY - 0.55, RY), SEC.cap);
    shatter(rect(-XE, XE, RY, RY + 1.0), SEC.band);
    const top = rect(-XE, XE, RY + 1.0, 39.9);
    const [upperR, chimAr] = cutPoly(top, 0, 28.4, 0.12);
    const [chimR, areteR] = cutPoly(chimAr, 0, 34.2, -0.1);
    const [leftP, midR] = cutPoly(chimR, -0.76, 31, Math.PI / 2, 0.015);
    const [slotR, rightP] = cutPoly(midR, 0.76, 31, Math.PI / 2, 0.015);
    shatter(upperR, SEC.upper);
    shatter(leftP, SEC.pillar);
    shatter(rightP, SEC.pillar);
    shatter(slotR, SEC.slot);
    shatter(areteR, SEC.arete);
  }

  // ---- turn the pieces into rock, holds and events ----
  const flakes = [];
  const nearFlake = (x, y) => y > 3.9 && y < 8.3 && x < flakeX(y) + 0.3 && x > flakeX(y) - 0.6;
  for (const L of leaves) {
    const [cx, cy] = centroid(L.poly), S = L.S;
    if (cut(cx, cy)) continue;
    const corr = inCorridor(cx, cy), a = Math.abs(areaOf(L.poly));
    if (S === SEC.rotten) {
      const q = corr && cy > LY + 0.6 ? rand() : 1;
      if (q < 0.24 && a < 1.1 && a > 0.08) {
        const T = { p: [], c: [], u: [], ox: cx, oy: cy };
        const pc = piece(L, { target: T, color: '#D9A070', solid: false, dz: 0.04 });
        const m = meshOf(T); m.position.set(cx, cy, 0);
        const top = pc.F.reduce((b, p, i) => { const q2 = pc.F[(i + 1) % pc.F.length], ny = -(q2[0] - p[0]); return ny > b.ny ? { ny, p, q: q2 } : b; }, { ny: -1 });
        if (top.ny > 0.1) {
          const h = k.hold(top.q[0], top.q[1], top.p[0], top.p[1], Math.max(top.p[2], top.q[2]) - 0.02, 'stone', { kind: 'loose' });
          h.base = 0;
          k.looseMesh(h, m);
          flakes.push(h);
        }
        continue;
      }
      const crumbly = q < 0.5;
      const band = Math.floor((cy - LY - 1.0) / 0.6 + 100) % 4;
      const pc = piece(L, { color: crumbly ? '#C98450' : P.rust[band], top: crumbly ? '#E0B080' : undefined });
      for (const h of holdsOf(pc, { base: crumbly ? 0.12 : 0, chipArea: 0.6 })) h.crumbly = crumbly;
      if (crumbly && corr) for (let i = 0; i < 3; i++) { const px = lerp(pc.x1, pc.x2, rand()); B.add('dodo', px, pc.y1 + 0.03, pc.zAt(px, pc.y1) - 0.04, 0.07, 0.06, 0.06, '#9A5F3A', [rand() * 3, rand() * 3, 0]); }
      continue;
    }
    const pc = piece(L, { color: S.color?.(cx, cy) });
    if (S === SEC.slab && nearFlake(cx, cy)) continue;
    const hs = holdsOf(pc, { cp: S === SEC.cap ? 2 : -1, base: S === SEC.arete && cy > 36.5 ? 0.06 : 0 });
    if (S === SEC.arete) for (const h of hs) if (h.ay > 36) { h.snowy = true; if (rand() < 0.3) B.add('cone8', (h.ax + h.bx) / 2, Math.min(h.ay, h.by) - 0.12, h.z - 0.08, 0.05, 0.2, 0.05, P.ice, [Math.PI, 0, 0]); }
    // vertical edges along the crack and the chimney slot are holds too
    const lineX = S === SEC.crack ? [CX] : S === SEC.pillar ? [-0.76, 0.76] : null;
    if (lineX && corr) for (let i = 0; i < pc.F.length; i++) {
      const p = pc.F[i], q = pc.F[(i + 1) % pc.F.length];
      if (Math.abs(q[1] - p[1]) < 0.3 || !lineX.some(lx => Math.abs((p[0] + q[0]) / 2 - lx) < 0.2)) continue;
      const mossy = S === SEC.crack && (p[1] + q[1]) / 2 > 11.2 && (p[1] + q[1]) / 2 < 13.8;
      const zE = S === SEC.pillar ? (Math.max(p[2], q[2]) + face(0, (p[1] + q[1]) / 2) + 0.15) / 2 : Math.max(p[2], q[2]) - 0.03;
      const [lo, hi] = p[1] < q[1] ? [p, q] : [q, p];
      for (let y = lo[1] + 0.05; y < hi[1] - 0.1; y += 0.5) {
        const t1 = (y - lo[1]) / (hi[1] - lo[1]), y2 = Math.min(hi[1] - 0.05, y + 0.46), t2 = (y2 - lo[1]) / (hi[1] - lo[1]);
        k.hold(lerp(lo[0], hi[0], t1), y, lerp(lo[0], hi[0], t2), y2, zE, 'stone').base = mossy ? 0.12 : 0;
      }
      if (mossy) for (let m = 0; m < 3; m++) { const t = rand(), mx = lerp(lo[0], hi[0], t), my = lerp(lo[1], hi[1], t); B.add('dodo', mx, my, zE - 0.06, 0.12, 0.14 + rand() * 0.1, 0.12, ['#5E8F3C', '#4C7A31', '#7FA84A'][m], [0, rand() * 3, rand() * 3]); }
    }
  }

  // =========================================================
  // SUMMIT block
  // =========================================================
  const sz = face(0, 40.2) + 0.1;
  const spc = piece({ poly: [[-0.85, 39.94], [0.85, 39.94], [0.7, TOPY + 0.02], [-0.7, TOPY + 0.02]], z: 0, gx: 0, gy: 0, S: { zmin: 0, zmax: 0 } }, { top: P.snow, dz: 0.1 });
  const finish = k.ledge(-0.55, 0.55, TOPY - 0.02, spc.zAt(0, TOPY) - 0.02, 'stone', { kind: 'finish' });

  meshOf(MAIN);
  const gridDepth = k.depthAt;
  k.depthAt = (x, y, rq = 0.2) => {
    let z = Math.max(gridDepth(x, y, rq), pieceDepth(x, y, rq));
    for (const dx of [-rq, 0, rq]) for (const dy of [-rq, 0, rq]) z = Math.max(z, face(x + dx, y + dy) - 0.34);
    return z;
  };
  front = (x, y) => k.depthAt(x, y, 0.03);
  for (const [x, y] of [[-0.35, LY + 1.0], [0.35, LY + 1.0], [-0.35, RY + 1.0], [0.35, RY + 1.0]]) if (!k.nearest(x, y, 0.25)) chip(x, y, front(x, y));
  k.ledge(-16, 16, 0, Math.max(0.3, front(0, 0.15)), 'stone', { cp: 0 });

  // ---- features placed on the finished rock ----
  for (const y of [3.4, 5.6, 7.8]) bolt(1.55, y);
  {
    const a = Math.atan2(7.9 - 4.3, flakeX(7.9) - flakeX(4.3));
    const fz = Math.max(front(flakeX(4.3) - 0.3, 4.3), front(flakeX(6.1) - 0.3, 6.1), front(flakeX(7.9) - 0.3, 7.9));
    B.add('dodo', (flakeX(4.3) + flakeX(7.9)) / 2 - 0.3, 6.1, fz, 4.0, 0.8, 0.5, '#C2C6C4', [0.3, 0, a]);
    for (let y = 4.3; y < 7.85; y += 0.6) k.hold(flakeX(y) + 0.02, y, flakeX(y + 0.55) + 0.02, y + 0.55, fz + 0.24, 'stone');
    k.solidCap(flakeX(4.3) - 0.3, 4.3, flakeX(7.9) - 0.3, 7.9, 0.32, fz - 0.08);
  }
  for (const y of [10.4, 11.6, 12.8, 14.0]) piton(CX, y, Math.min(front(CX - 0.3, y), front(CX + 0.3, y)) - 0.1);

  // ledge: a grassy shelf, a horn with an old sling
  const lz = Math.max(...[-2.4, -1.2, 0, 1.2, 2].map(x => front(x, LY - 0.5))) + 0.3;
  for (let x = -2.3; x < 2.1; x += 0.55) for (let j = 0; j < 6; j++) rand();
  k.solidBox(-2.6, 2.2, LY - 0.38, LY, lz);
  k.ledge(-2.4, 2.0, LY, lz + 0.02, 'stone', { cp: 1 });
  for (let i = 0; i < 16; i++) {
    const x = -2.3 + rand() * 4.2, z = lz - 0.32 + rand() * 0.3;
    rand(); rand(); void x; void z;
  }
  for (const [x, z] of [[-1.1, lz - 0.14], [0.7, lz - 0.22], [1.6, lz - 0.1]]) for (let j = 0; j < 5; j++) B.add('sph', x + Math.cos(j * 1.26) * 0.05, LY + 0.09, z + Math.sin(j * 1.26) * 0.05, 0.05, 0.02, 0.05, '#FFFFFF');
  {
    const hz = front(1.6, LY + 0.5);
    B.add('cone8', 1.6, LY + 0.45, hz + 0.1, 0.34, 0.6, 0.28, '#A9B0B6');
    k.hold(1.47, LY + 0.74, 1.73, LY + 0.74, hz + 0.18, 'stone').base = 0;
    B.add('tor', 1.6, LY + 0.36, hz + 0.12, 0.38, 0.38, 0.55, '#FF4D6D', [Math.PI / 2, 0, 0.1]);
    B.add('box', 1.66, LY + 0.18, hz + 0.24, 0.035, 0.3, 0.014, '#FF4D6D', [0, 0, 0.15]);
  }

  // a rusty old bolt that pops, a sound one beside it
  {
    const g = new THREE.Group();
    const hb = k.mesh(GEO.box, toon(P.rusty), g); hb.scale.set(0.07, 0.13, 0.025);
    const bh = k.mesh(GEO.cyl, toon('#6E4A32'), g); bh.scale.set(0.035, 0.04, 0.035); bh.rotation.x = Math.PI / 2; bh.position.set(0, 0.035, 0.03);
    const bx = -1.2, by = 19.95, bz = front(bx, by);
    g.position.set(bx, by, bz);
    const h = k.hold(bx - 0.06, by - 0.045, bx + 0.06, by - 0.045, bz + 0.05, 'metal', { kind: 'loose' });
    h.gear = true; h.base = 0;
    k.looseMesh(h, g);
    bolt(1.4, 21.15, true, P.rusty);
  }
  quickdraw(-0.9, 25.0, '#3D5AFE', 0);
  quickdraw(1.1, 24.0, '#FFE14D', 2);
  quickdraw(0.1, 22.9, '#00C48C', 4);
  for (const y of [30.2, 32.4]) {
    const zc = front(0, y) + 0.05;
    B.add('dodo', 0, y, zc, 1.5, 0.5, 0.5, '#7E8B97', [0.3, 0.2, 0.05]);
    k.hold(-0.45, y + 0.22, 0.45, y + 0.22, zc + 0.18, 'stone').base = 0;
  }
  {
    const rx = y => -1.1 + 0.12 * Math.sin(y * 2.2), pts = [];
    for (let y = 39.3; y >= 33.4; y -= 0.25) pts.push(V(rx(y), y, front(rx(y), y) + 0.05));
    k.mesh(tubeGeo(pts, [0.028, 0.028], { seg: 6 }), toon('#FF7A1A'));
    for (let i = 0; i + 2 < pts.length; i += 2) { const a = pts[i], b = pts[i + 2]; k.hold(b.x, b.y, a.x, a.y, Math.max(a.z, b.z) + 0.01, 'plastic').base = 0; }
    bolt(-1.25, 39.45, false); bolt(-0.95, 39.5, false);
    for (let j = 0; j < 4; j++) B.add('tor', -1.1, 39.38 - j * 0.07, front(-1.1, 39.4) + 0.06, 0.08, 0.1, 0.2, '#9AA1AA', [0, j % 2 ? Math.PI / 2 : 0, 0]);
  }
  for (let i = 0; i < 6; i++) B.add('dodo', 0.5 + (rand() - 0.5) * 0.06, TOPY + 0.08 + i * 0.14, sz - 0.35, 0.36 - i * 0.04, 0.16, 0.3 - i * 0.035, ['#8E969D', '#A9B0B6', '#7E868D'][i % 3], [0, rand() * 3, 0]);
  const flagZ = sz - 0.3;
  B.add('cyl', -0.5, TOPY + 0.65, flagZ, 0.04, 1.3, 0.04, '#5A5F68');
  const flag = new THREE.Group(); flag.position.set(-0.5, TOPY + 1.15, flagZ); root.add(flag);
  { const f = k.mesh(GEO.box, toon('#FFE14D'), flag); f.scale.set(0.55, 0.32, 0.015); f.position.x = 0.29; }

  // =========================================================
  // SURROUNDINGS: meadow, talus, pines, distant peaks
  // =========================================================
  const ss = THREE.MathUtils.smoothstep;
  const groundH = (x, z) => {
    const talus = Math.max(0, 1 - z / 3.2) ** 1.5 * 0.55 * ss(Math.abs(x), 1.8, 4.5);
    const lump = (Math.sin(x * 0.7) * Math.cos(z * 0.9) + Math.sin(x * 1.9 + z * 1.3) * 0.45 + Math.sin(x * 4.1 - z * 3.3) * 0.15) * 0.09;
    return talus + lump * ss(Math.hypot(x, z - 1), 2.2, 6);
  };
  {
    const geo = new THREE.PlaneGeometry(220, 90, 440, 180), pos = geo.attributes.position, col = [];
    const cG = new THREE.Color('#A9A296'), cD = new THREE.Color('#8F887E'), cM = new THREE.Color('#9CCB6B'), cM2 = new THREE.Color('#86B85A'), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = 5 - pos.getY(i);
      pos.setZ(i, groundH(x, z) - 0.01);
      const n = Math.sin(x * 3.1 + z * 1.7) * Math.sin(x * 1.3 - z * 2.9);
      c.copy(cM).lerp(cM2, n * 0.5 + 0.5);
      c.lerp(cG.clone().lerp(cD, n * 0.5 + 0.5), 1 - ss(z + n * 0.6, 2.2, 5.2));
      col.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeVertexNormals();
    const ground = new THREE.Mesh(geo, toon('#fff', { vertexColors: true }));
    ground.rotation.x = -Math.PI / 2; ground.position.set(0, 0, 5); ground.receiveShadow = true; root.add(ground);
  }
  const tr = rng(77);
  {
    const outMat = toon('#A39C92', { map: rockTex });
    for (let i = 0; i < 14; i++) {
      const sgn = i % 2 ? 1 : -1, x = sgn * (2.6 + tr() * 8), z = 0.7 + tr() * 1.6, w = 1.0 + tr() * 1.8;
      const m = k.mesh(GEO.dodo, outMat);
      m.scale.set(w, 0.45 + tr() * 0.5, w * (0.6 + tr() * 0.4));
      m.position.set(x, groundH(x, z) - 0.12 - tr() * 0.1, z);
      m.rotation.set((tr() - 0.5) * 0.4, tr() * 6, (tr() - 0.5) * 0.4);
      m.material = outMat;
    }
  }
  const stones = ['#A39C92', '#8E877D', '#B3ACA2', '#7D776E', '#C2BBB0'];
  for (let i = 0; i < 26; i++) {
    const x = (tr() - 0.5) * 18, z = 0.6 + tr() * 3.5, s = 0.25 + tr() * 0.7;
    if (Math.abs(x) < 1.6 && z < 1.8) continue;
    B.add('dodo', x, groundH(x, z) + s * 0.16, z, s, s * 0.7, s, stones[i % 3], [tr() * 3, tr() * 3, 0]);
  }
  for (let i = 0; i < 420; i++) {
    const x = (tr() - 0.5) * 20, z = 0.15 + tr() ** 1.8 * 5.5, s = 0.03 + tr() ** 2 * 0.16;
    if (Math.abs(x) < 1.1 && z < 1.0) continue;
    B.add('dodo', x, groundH(x, z) + s * 0.2, z, s, s * (0.45 + tr() * 0.3), s * (0.8 + tr() * 0.4), stones[Math.floor(tr() * 5)], [tr() * 3, tr() * 3, tr() * 3]);
  }
  for (let i = 0; i < 30; i++) {
    const x = (tr() - 0.5) * 16, z = 0.8 + tr() * 4.5, l = 0.25 + tr() * 0.5;
    if (Math.abs(x) < 1.4 && z < 1.6) continue;
    B.add('box', x, groundH(x, z) + 0.02, z, l, 0.035, 0.035, ['#7A5236', '#8E6442', '#5E3F2A'][i % 3], [0, tr() * 6, (tr() - 0.5) * 0.3]);
  }
  for (let i = 0; i < 220; i++) {
    const x = (tr() - 0.5) * 26, z = 2.4 + tr() * 7, h = 0.1 + tr() * 0.16;
    if (tr() > ss(z, 2.4, 4.5)) continue;
    for (let j = 0; j < 3; j++) B.add('cone8', x + (tr() - 0.5) * 0.12, groundH(x, z) + h * 0.45, z + (tr() - 0.5) * 0.12, 0.05, h, 0.05, j % 2 ? '#6FAE4C' : '#5C9A3E', [(tr() - 0.5) * 0.7, 0, (tr() - 0.5) * 0.7]);
  }
  for (let i = 0; i < 46; i++) {
    const x = (tr() < 0.5 ? -1 : 1) * (6 + tr() * 40), z = -4 + tr() * 22, h = 2.5 + tr() * 3;
    if (Math.abs(x) < 9 && z < 3) continue;
    B.add('cyl', x, h * 0.12, z, 0.25, h * 0.25, 0.25, '#6E4426');
    for (let j = 0; j < 3; j++) B.add('cone8', x, h * (0.35 + j * 0.22), z, h * (0.55 - j * 0.13), h * 0.4, h * (0.55 - j * 0.13), P.pine[i % 2]);
  }
  for (let i = 0; i < 11; i++) {
    const x = -95 + i * 19 + tr() * 8, h = 22 + tr() * 30, w = 26 + tr() * 22, z = -70 - tr() * 40;
    if (Math.abs(x) < 14) continue;
    const rot = [0, tr() * 3, 0];
    B.add('cone8', x, h / 2, z, w, h, w, ['#8A9BC4', '#9AA9CF', '#7C8DB8'][i % 3], rot);
    B.add('cone8', x, h * 0.84, z, w * 0.33, h * 0.33, w * 0.33, P.snow, rot);
  }
  for (const m of k.movers) m.batch.build();
  B.build();
  const sunDisc = new THREE.Mesh(new THREE.CircleGeometry(7, 40), new THREE.MeshBasicMaterial({ color: '#FFF6D8' }));
  sunDisc.position.set(34, 58, -95); root.add(sunDisc);
  const clouds = [];
  for (let i = 0; i < 9; i++) {
    const g = new THREE.Group();
    for (let j = 0; j < 4; j++) { const s = new THREE.Mesh(GEO.sph, toon('#FFFFFF')); const r = 1.4 + tr() * 1.6; s.scale.set(r * 1.5, r, r); s.position.set(j * 1.8 - 3, tr() * 0.6, 0); g.add(s); }
    g.position.set(-55 + tr() * 110, 10 + tr() * 38, -36 - tr() * 14);
    clouds.push(g); root.add(g);
  }
  k.anim(dt => { for (const c of clouds) { c.position.x += dt * 0.6; if (c.position.x > 60) c.position.x = -60; } });

  // =========================================================
  // LIFE & EVENTS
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
    if (h.crumbly) { trickle(e.x, e.y, e.z, 5, 'dust'); play('crumble', { vol: 0.22, rate: 1.9 }); }
    else if (h.snowy) trickle(e.x, e.y + 0.03, e.z, 4, 'snow');
  };
  for (const type of ['slip', 'fail']) k.onEvent[type] = e => {
    const l = climber?.limbs[e.i];
    if (l) trickle(l.end.x, l.end.y, l.endZ ?? climber.z, 8, 'dust');
  };

  // alpine choughs on the ledges
  const perches = k.holds.filter(h => h.kind === 'normal' && !h.mover && h.mat === 'stone' && Math.abs(h.ay - h.by) < 0.06 && Math.abs(h.bx - h.ax) > 0.3 && h.ay > 2).sort((a, b) => a.ay - b.ay);
  const spots = [];
  const rc = new THREE.Raycaster(), solid = [];
  root.updateMatrixWorld(true);
  root.traverse(o => { if (o.isMesh) solid.push(o); });
  for (const h of perches) {
    if (spots.length && h.ay - spots.at(-1)[1] < 3.2) continue;
    const x = (h.ax + h.bx) / 2, y = Math.max(h.ay, h.by);
    rc.set(new THREE.Vector3(x, y + 1.2, h.z - 0.04), new THREE.Vector3(0, -1, 0));
    const hit = rc.intersectObjects(solid, false)[0];
    if (hit && Math.abs(hit.point.y - y) < 0.12) spots.push([x, hit.point.y, h.z - 0.04]);
  }
  flock(k, spots, { color: '#26262C', wing: '#1A1A20', size: 0.85 });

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
  k.anim((dt, t) => { const g = gustAt(t); flag.rotation.y = Math.sin(t * (4 + g * 10)) * (0.25 + g * 0.3) - g * 0.4; flag.rotation.z = -0.05 - Math.sin(t * 7) * 0.05 * (1 + g * 3); });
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
  dropper(k, {
    every: 18,
    spots: () => [[-1.6, 19.6], [1.2, 21.2], [0.3, 22.6], [-0.5, 29.5], [0.4, 31.8], [-0.2, 35.2], [0.3, 37.6]].map(([x, y]) => [x, y, front(x, y) + 0.3]),
    make: () => { const g = new THREE.Group(); const s = k.mesh(GEO.dodo, toon('#8E877D'), g); s.scale.set(0.24, 0.18, 0.2); return g; },
    sound: ['crumble', 1.2],
  });
  const drop = k.onEvent.drop;
  k.onEvent.drop = e => { drop(e); e.say = 'ROCK!'; trickle(e.x, e.y, e.z - 0.2, 6, 'dust'); };

  return Object.assign(k, {
    name: 'MOUNTAIN',
    checkpoints: [
      { name: 'BASE', y: 0, grips: [null, null, [0.22, 0], [-0.22, 0]] },
      { name: 'LEDGE', y: LY, grips: [[-0.35, LY + 1.0], [0.35, LY + 1.0], [0.3, LY], [-0.3, LY]] },
      { name: 'ROOF', y: RY, grips: [[-0.35, RY + 1.0], [0.35, RY + 1.0], [0.3, RY], [-0.3, RY]] },
    ],
    sections: [
      { name: 'BOULDERS', y: 0 }, { name: 'SLAB', y: 2.6 }, { name: 'CRACK', y: 9.6 }, { name: 'LEDGE', y: 15.2 },
      { name: 'ROTTEN BAND', y: 16.8 }, { name: 'ROOF', y: ROOF0 }, { name: 'CHIMNEY', y: 28.4 }, { name: 'ARETE', y: 34.2 }, { name: 'SUMMIT', y: 39.2 },
    ],
    finish, top: TOPY + 1, bounds: [-4, 4],
  });
}
