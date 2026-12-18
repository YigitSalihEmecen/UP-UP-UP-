import * as THREE from 'three';
import { makeKit, toon, canvasTex, rng, GEO, FONT, flock, drift, dropper } from '../kit.js';
import { audioOut, tweet } from '../audio.js';
import { makeWind } from '../wind.js';
import { FX_LAYER } from '../post.js';

const C = {
  ironLo: '#6B4534', ironHi: '#A3826A', rust: '#B5602E', wet: '#D08446', deck: '#B9A58E',
  stone: '#DDD0B4', stoneDark: '#BBAE92', gold: '#F0C24E', cream: '#F6EFE0', ink: '#1C1C1C',
  gravel: '#E6D5AE', lawn: '#8CC86A', lawnDark: '#74B456', leaf: '#4E9A4A', leafDark: '#3C8040', bark: '#6B4A35',
  zinc: '#7F8EA3', water: '#5DA8D4', glass: '#A9D3EE', red: '#E8372B', blue: '#2B4FD8', white: '#FFFFFF',
  sky: '#9FD8F6', lamp: '#2F4A3A', yellow: '#FFD84D', pink: '#FF6B8B',
};

// After the real tower (330 m → ~62 units): four curved piers on masonry feet, joined by decorative
// arches under the first floor, merging into one shaft above the second, capped by the third-floor
// cabin, Eiffel's lantern and the antenna. W is the half-width of the outer corners at height y.
const P1 = 10.4, P2 = 21, YM = 33.1, PM = 33.5, P3 = 50.2, S1 = 7.25, S2 = 4.25, SC = 2.8, S4 = 2.12;
const W = y => 0.9 + 10.5 * Math.exp(-0.062 * y);
const SLOPE = y => 0.651 * Math.exp(-0.062 * y);
const LEGW = y => 2.6 - 0.35 * Math.min(1, y / 33);
const IN = y => Math.max(0, W(y) - LEGW(y));
const rows = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);
// pier panel rows: masonry → 1st floor → 2nd floor → where the piers meet
const LR = [...rows(1.25, 9, 6), P1, ...rows(P1, 20.2, 7).slice(1), P2, ...rows(P2, YM, 9).slice(1)];
const SR = [...rows(YM, 49.6, 12), P3];
const RUNG0 = 54.75, TOP = 61.0;
const GUST_EVERY = 13, GUST_AT = 5, GUST_LEN = 3.4;
export const gustAt = t => { const p = ((t % GUST_EVERY) + GUST_EVERY) % GUST_EVERY - GUST_AT; return p > 0 && p < GUST_LEN ? Math.sin(Math.PI * p / GUST_LEN) ** 2 : 0; };
const sm = (a, b, v) => THREE.MathUtils.smoothstep(v, a, b);

// the 72 savants engraved under the first-floor balcony, 18 a side
const NAMES = ['SEGUIN', 'LALANDE', 'TRESCA', 'PONCELET', 'BRESSE', 'LAGRANGE', 'BELANGER', 'CUVIER', 'LAPLACE', 'DULONG', 'CHASLES', 'LAVOISIER', 'AMPERE', 'CHEVREUL', 'FLACHAT', 'NAVIER', 'LEGENDRE', 'CHAPTAL',
  'JAMIN', 'GAY-LUSSAC', 'FIZEAU', 'SCHNEIDER', 'LE CHATELIER', 'BERTHIER', 'BARRAL', 'DE DION', 'GOUIN', 'JOUSSELIN', 'BROCA', 'BECQUEREL', 'CORIOLIS', 'CAIL', 'TRIGER', 'GIFFARD', 'PERRIER', 'STURM',
  'CAUCHY', 'BELGRAND', 'REGNAULT', 'FRESNEL', 'DE PRONY', 'VICAT', 'EBELMEN', 'COULOMB', 'POINSOT', 'FOUCAULT', 'DELAUNAY', 'MORIN', 'HAUY', 'COMBES', 'THENARD', 'ARAGO', 'POISSON', 'MONGE',
  'PETIET', 'DAGUERRE', 'WURTZ', 'LE VERRIER', 'PERDONNET', 'DELAMBRE', 'MALUS', 'BREGUET', 'POLONCEAU', 'DUMAS', 'CLAPEYRON', 'BORDA', 'FOURIER', 'BICHAT', 'SAUVAGE', 'PELOUZE', 'CARNOT', 'LAME'];

// ---------- textures ----------
const friezeTex = (names, aspect) => canvasTex(names ? 4096 : 2048, Math.round((names ? 4096 : 2048) / aspect), (g, Wd, H) => {
  g.fillStyle = '#5E3D2E'; g.fillRect(0, 0, Wd, H);
  const top = names ? H * 0.52 : H, n = Math.round(aspect * 2.4), w = Wd / n;
  for (let i = 0; i < n; i++) {
    const x = i * w;
    g.fillStyle = '#3A251C';
    g.beginPath(); g.moveTo(x + w * 0.16, top * 0.9); g.lineTo(x + w * 0.16, top * 0.48); g.arc(x + w / 2, top * 0.48, w * 0.34, Math.PI, 0); g.lineTo(x + w * 0.84, top * 0.9); g.closePath(); g.fill();
    g.strokeStyle = '#B08B6E'; g.lineWidth = Math.max(2, w * 0.05); g.stroke();
    g.fillStyle = '#B08B6E'; g.beginPath(); g.arc(x + w / 2, top * 0.2, w * 0.07, 0, 7); g.fill();
  }
  g.fillStyle = '#B08B6E'; g.fillRect(0, 0, Wd, Math.max(3, H * 0.02)); g.fillRect(0, top * 0.95, Wd, Math.max(3, H * 0.02));
  if (!names) return;
  const fy = top + (H - top) * 0.54, fs = Math.round(H * 0.22), gold = g.createLinearGradient(0, fy - fs / 2, 0, fy + fs / 2);
  gold.addColorStop(0, '#F7E3A1'); gold.addColorStop(0.5, '#D4A647'); gold.addColorStop(1, '#8F6A24');
  g.font = `500 ${fs}px "Bodoni 72", Didot, "Playfair Display", Baskerville, "Times New Roman", serif`;
  g.letterSpacing = `${Math.round(fs * 0.12)}px`; g.textAlign = 'center'; g.textBaseline = 'middle';
  const cell = Wd / names.length;
  names.forEach((nm, i) => {
    const x = (i + 0.5) * cell;
    g.fillStyle = '#24160F'; g.fillText(nm, x + fs * 0.03, fy + fs * 0.05, cell * 0.84);
    g.fillStyle = gold; g.fillText(nm, x, fy, cell * 0.84);
  });
});
function stoneTex(w, h, seed) {
  return canvasTex(256, 256, (g, Wd, H) => {
    const r = rng(seed);
    g.fillStyle = C.stone; g.fillRect(0, 0, Wd, H);
    for (let row = 0; row < 4; row++) for (let c = -1; c < 3; c++) {
      g.fillStyle = r() < 0.5 ? `rgba(120,95,60,${0.04 + r() * 0.07})` : `rgba(255,255,255,${0.05 + r() * 0.08})`;
      g.fillRect(c * 128 + (row % 2 ? 64 : 0), row * 64, 128, 64);
    }
    for (let i = 0; i < 1200; i++) { g.fillStyle = r() < 0.6 ? 'rgba(90,70,50,0.1)' : 'rgba(255,255,255,0.14)'; g.fillRect(r() * Wd, r() * H, 1 + r() * 2.5, 1 + r() * 2.5); }
    g.fillStyle = 'rgba(110,90,60,0.4)';
    for (let row = 0; row < 4; row++) { g.fillRect(0, row * 64, Wd, 3); for (let c = -1; c < 3; c++) g.fillRect(c * 128 + (row % 2 ? 64 : 0), row * 64, 3, 64); }
  }, [w / 2, h / 2]);
}
const textTex = (w, h, bg, fg, text, size, o = {}) => canvasTex(w, h, (g, Wd, H) => {
  g.fillStyle = bg; g.fillRect(0, 0, Wd, H);
  if (o.border) { g.strokeStyle = o.border; g.lineWidth = 8; g.strokeRect(8, 8, Wd - 16, H - 16); }
  g.fillStyle = fg; g.font = `${size}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, Wd / 2, H / 2 + 3, Wd - 24);
});
const dangerTex = () => canvasTex(128, 128, (g, Wd, H) => {
  g.fillStyle = C.yellow; g.fillRect(0, 0, Wd, H);
  g.fillStyle = C.ink;
  for (let i = -4; i < 8; i++) { g.beginPath(); g.moveTo(i * 24, 0); g.lineTo(i * 24 + 12, 0); g.lineTo(i * 24 + 12 + H, H); g.lineTo(i * 24 + H, H); g.fill(); }
  g.fillStyle = C.yellow; g.fillRect(14, 34, Wd - 28, 60);
  g.fillStyle = C.ink; g.font = `30px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('DANGER', Wd / 2, 65);
});
const stripeTex = (a, b, n = 8) => canvasTex(128, 32, (g, Wd, H) => { for (let i = 0; i < n; i++) { g.fillStyle = i % 2 ? b : a; g.fillRect(i * Wd / n, 0, Wd / n + 1, H); } });
const flagTex = () => canvasTex(96, 64, (g, Wd, H) => { [C.blue, C.white, C.red].forEach((c, i) => { g.fillStyle = c; g.fillRect(i * Wd / 3, 0, Wd / 3 + 1, H); }); });
const windowsTex = () => canvasTex(64, 64, (g, Wd, H) => {
  g.fillStyle = '#fff'; g.fillRect(0, 0, Wd, H);
  g.fillStyle = 'rgba(40,50,80,0.55)';
  for (let y = 6; y < H; y += 20) for (let x = 5; x < Wd; x += 16) g.fillRect(x, y, 7, 12);
  g.fillStyle = 'rgba(60,60,70,0.35)'; for (let y = 19; y < H; y += 20) g.fillRect(0, y, Wd, 2);
});

export function build(scene) {
  const k = makeKit(scene, { sky: C.sky });
  const { B, root } = k;
  const rand = rng(1889);
  GEO.roof4 ??= new THREE.ConeGeometry(0.5, 1, 4).rotateY(Math.PI / 4).scale(Math.SQRT2, 1, Math.SQRT2);
  const cLo = new THREE.Color(C.ironLo), cHi = new THREE.Color(C.ironHi), _c = new THREE.Color();
  const iron = (y, l = 0) => _c.lerpColors(cLo, cHi, THREE.MathUtils.clamp(y / 58, 0, 1)).offsetHSL(0, 0, l).getHex();
  const WET = new THREE.Color(C.wet).getHex();
  const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
  const bb = (x1, x2, y1, y2, z1, z2, c, batch = B) => batch.add('box', (x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2, x2 - x1, y2 - y1, z2 - z1, c);
  const fm = (map, side) => { const s = toon(side); return [s, s, s, s, toon('#fff', { map }), s]; };
  const slab = (x1, x2, y1, y2, z1, z2, mat, parent = root) => {
    const m = k.mesh(GEO.box, mat, parent);
    m.scale.set(x2 - x1, y2 - y1, z2 - z1);
    m.position.set((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2);
    return m;
  };

  // ---------- members: every piece is a closed box laid along a line, flat to the face it belongs to ----------
  const _bx = V(), _by = V(), _bz = V(), _bm = new THREE.Matrix4(), _be = new THREE.Euler();
  const basis = (d, n) => {
    _bz.copy(n).addScaledVector(d, -n.dot(d)).normalize();
    _by.crossVectors(_bz, d);
    return _be.setFromRotationMatrix(_bm.makeBasis(d, _by, _bz));
  };
  function beam(a, b, w, t, n, color, ext = 0, batch = B) {
    _bx.subVectors(b, a);
    const len = _bx.length();
    if (len < 1e-4) return;
    _bx.divideScalar(len);
    const e = basis(_bx, n);
    batch.add('box', (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2, len + ext, w, t, color, [e.x, e.y, e.z]);
  }
  function beamMesh(a, b, w, t, n, mat) {
    _bx.subVectors(b, a);
    const len = _bx.length();
    _bx.divideScalar(len);
    const m = k.mesh(GEO.box, mat);
    m.scale.set(len, w, t);
    m.position.addVectors(a, b).multiplyScalar(0.5);
    m.rotation.copy(basis(_bx, n));
    return m;
  }
  const orient = (d, n) => { const e = basis(d.clone().normalize(), n); return [e.x, e.y, e.z]; };
  // a gusset plate is cut to the members it joins: it reaches a short way along each one, and its outline is the hull of those ends
  const hull2 = ps => {
    ps.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const half = list => { const h = []; for (const p of list) { while (h.length > 1 && cr(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
    return half(ps).concat(half([...ps].reverse()));
  };
  const gPos = [], gCol = [], _gc = new THREE.Color();
  // a closed convex plate on a face: front, back and edges, wound outward from its own centre
  const plate3 = (pts, n, z0, z1, y) => {
    _gc.setHex(iron(y));
    const F = pts.map(p => p.clone().addScaledVector(n, z1)), K = pts.map(p => p.clone().addScaledVector(n, z0));
    const ctr = F.reduce((a, p) => a.add(p), V()).divideScalar(F.length).addScaledVector(n, (z0 - z1) / 2);
    const tri = (a, b, c) => {
      const m = V().add(a).add(b).add(c).divideScalar(3).sub(ctr);
      if (V().subVectors(b, a).cross(V().subVectors(c, a)).dot(m) < 0) [b, c] = [c, b];
      for (const p of [a, b, c]) { gPos.push(p.x, p.y, p.z); gCol.push(_gc.r, _gc.g, _gc.b); }
    };
    for (let i = 1; i + 1 < F.length; i++) { tri(F[0], F[i], F[i + 1]); tri(K[0], K[i], K[i + 1]); }
    for (let i = 0; i < F.length; i++) { const j = (i + 1) % F.length; tri(K[i], K[j], F[j]); tri(K[i], F[j], F[i]); }
  };
  const gusset = (c, n, arms, y) => {
    const u = arms[0][0].clone().projectOnPlane(n).normalize(), v = V().crossVectors(n, u), pts = [];
    for (const [d, w, L] of arms) {
      const e = d.clone().projectOnPlane(n).normalize(), x = e.dot(u), z = e.dot(v);
      for (const s of [-w / 2, w / 2]) pts.push([x * L - z * s, z * L + x * s], [-z * s, x * s]);
    }
    plate3(hull2(pts).map(([a, b]) => c.clone().addScaledVector(u, a).addScaledVector(v, b)), n, 0.02, 0.08, y);
  };
  const toward = (p, q) => V().subVectors(q, p);

  // a lattice girder: two flanges with a zig-zag web between them, the way the whole tower is made
  const sparkSpots = [];
  function girder(a, b, n, { w = 0.2, t = 0.09, col, detail = true, lift = 0.05, batch = B } = {}) {
    const d = V().subVectors(b, a), len = d.length();
    d.divideScalar(len);
    const p = V().crossVectors(n, d).normalize();
    const A0 = a.clone().addScaledVector(n, lift), B0 = b.clone().addScaledVector(n, lift);
    if (!detail) { beam(A0, B0, w * 0.55, t, n, col, 0, batch); return; }
    const f = 0.05, off = w / 2 - f / 2;
    for (const s of [-1, 1]) beam(A0.clone().addScaledVector(p, s * off), B0.clone().addScaledVector(p, s * off), f, t, n, col, 0, batch);
    const cnt = Math.max(2, Math.round(len / (w * 1.2)));
    for (let i = 0; i < cnt; i++) {
      const s = i % 2 ? 1 : -1;
      beam(A0.clone().lerp(B0, i / cnt).addScaledVector(p, s * off), A0.clone().lerp(B0, (i + 1) / cnt).addScaledVector(p, -s * off), 0.028, t * 0.6, n, col, 0.02, batch);
    }
    if (batch === B && rand() < 0.3) sparkSpots.push(A0.clone().lerp(B0, rand()).addScaledVector(n, t / 2 + 0.04));
  }
  // holds along a member's front, cut short enough that each piece keeps one depth on a leaning face
  function holdAlong(a, b, n, o = {}) {
    const lift = o.lift ?? 0.1, m = Math.max(1, Math.round(a.distanceTo(b) / 0.45)), out = [];
    for (let i = 0; i < m; i++) {
      const p = a.clone().lerp(b, i / m).addScaledVector(n, lift), q = a.clone().lerp(b, (i + 1) / m).addScaledVector(n, lift);
      const h = k.hold(p.x, p.y, q.x, q.y, (p.z + q.z) / 2, o.mat ?? 'metal', o);
      if (o.wet) h.wet = true;
      out.push(h);
    }
    return out;
  }
  const faceN = (A, Bc, y, out) => {
    const a = A(y), n = V().subVectors(Bc(y), a).cross(A(y + 0.05).sub(A(y - 0.05))).normalize();
    return n.dot(out) < 0 ? n.negate() : n;
  };

  // a corner column: square box section, an angle bar on each edge, lacing on the two outer faces
  function chord(F, y1, y2, nz, nx, step = 0.62) {
    const m = Math.max(1, Math.ceil((y2 - y1) / step));
    for (let i = 0; i < m; i++) {
      const ya = y1 + (y2 - y1) * i / m, yb = y1 + (y2 - y1) * (i + 1) / m, a = F(ya), b = F(yb);
      const col = iron((ya + yb) / 2), dark = iron((ya + yb) / 2, -0.07);
      const d = V().subVectors(b, a).normalize();
      const zf = V().copy(nz).addScaledVector(d, -nz.dot(d)).normalize(), xf = V().crossVectors(zf, d);
      if (xf.dot(nx) < 0) xf.negate();
      beam(a, b, 0.24, 0.24, zf, dark, 0.04);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const o = V().addScaledVector(xf, sx * 0.125).addScaledVector(zf, sz * 0.125);
        beam(a.clone().add(o), b.clone().add(o), 0.075, 0.075, zf, col, 0.04);
      }
      const s = i % 2 ? 1 : -1;
      beam(a.clone().addScaledVector(zf, 0.14).addScaledVector(xf, s * 0.1), b.clone().addScaledVector(zf, 0.14).addScaledVector(xf, -s * 0.1), 0.035, 0.02, zf, col, 0.03);
      beam(a.clone().addScaledVector(xf, 0.14).addScaledVector(zf, s * 0.1), b.clone().addScaledVector(xf, 0.14).addScaledVector(zf, -s * 0.1), 0.035, 0.02, xf, col, 0.03);
    }
  }

  // what's left of a member that's gone: a stub at each end, one of them bent
  function snapped(p, q, n, j) {
    const d = V().subVectors(q, p).normalize(), col = iron(p.y, -0.05);
    girder(p, p.clone().addScaledVector(d, 0.38), n, { w: 0.18, col });
    const bend = d.clone().applyAxisAngle(n, j ? 0.5 : -0.6);
    girder(q, q.clone().addScaledVector(d, -0.3), n, { w: 0.18, col });
    girder(q.clone().addScaledVector(d, -0.3), q.clone().addScaledVector(d, -0.3).addScaledVector(bend, -0.32), n, { w: 0.16, col });
  }
  const rustMat = toon(C.rust);
  function looseStrut(a, b, n) {
    const m = beamMesh(a.clone().addScaledVector(n, 0.05), b.clone().addScaledVector(n, 0.05), 0.17, 0.09, n, rustMat);
    const p = a.clone().addScaledVector(n, 0.1), q = b.clone().addScaledVector(n, 0.1), dx = (q.x - p.x) * 0.06;
    k.looseMesh(k.hold(p.x + dx, p.y, q.x - dx, q.y, p.z, 'metal', { kind: 'loose' }), m);
  }
  function drips(a, b, n) {
    for (let i = 0; i < 5; i++) {
      const p = a.clone().lerp(b, 0.1 + rand() * 0.8).addScaledVector(n, 0.08), l = 0.05 + rand() * 0.12;
      B.add('sph', p.x, p.y - 0.1 - l / 2, p.z, 0.035, l, 0.035, WET);
    }
  }

  // one lattice face between chords A and Bc: a strut on every row, a St Andrew's cross in every bay
  function face(A, Bc, ys, out, o = {}) {
    const { holds = false, detail = true, broken = '', loose = [], wetRows = [], wetBays = [], plates = detail, hideRows = [], hideBays = [] } = o;
    const gone = new Set(broken.split(' ').filter(Boolean));
    for (let i = 0; i < ys.length; i++) {
      const y = ys[i], a = A(y), b = Bc(y), n = faceN(A, Bc, y, out), h = V().subVectors(b, a).normalize();
      if (plates) for (const [p, C0, C1] of [[a, A, Bc], [b, Bc, A]]) {
        const arms = [[toward(p, C1(y)), 0.22, 0.34]];
        for (const j of [i - 1, i + 1]) if (j >= 0 && j < ys.length) arms.push([toward(p, C0(ys[j])), 0.2, 0.26], [toward(p, C1(ys[j])), 0.18, 0.34]);
        gusset(p, n, arms, y);
      }
      if (gone.has('s' + i)) {
        if (detail) { girder(a, a.clone().addScaledVector(h, 0.4), n, { w: 0.22, col: iron(y, -0.05) }); girder(b, b.clone().addScaledVector(h, -0.34), n, { w: 0.22, col: iron(y, -0.05) }); }
        continue;
      }
      if (loose.includes(i)) { looseStrut(a, b, n); continue; }
      const wet = wetRows.includes(i);
      girder(a, b, n, { w: 0.22, col: wet ? WET : iron(y), detail });
      if (holds && !hideRows.includes(i)) holdAlong(a, b, n, { wet });
      if (wet) drips(a, b, n);
    }
    for (let i = 0; i + 1 < ys.length; i++) {
      const y1 = ys[i], y2 = ys[i + 1], n = faceN(A, Bc, (y1 + y2) / 2, out), wet = wetBays.includes(i);
      const pairs = [[A(y1), Bc(y2)], [Bc(y1), A(y2)]];
      pairs.forEach(([p, q], j) => {
        if (gone.has('d' + i) || gone.has('d' + i + 'ab'[j])) { if (detail) snapped(p, q, n, j); return; }
        girder(p, q, n, { w: 0.18, col: wet ? WET : iron((y1 + y2) / 2), detail });
        if (holds && !hideBays.includes(i)) holdAlong(p, q, n, { wet });
      });
      if (detail && !gone.has('d' + i)) {
        const c = pairs[0][0].clone().add(pairs[0][1]).add(pairs[1][0]).add(pairs[1][1]).multiplyScalar(0.25);
        gusset(c, n, [pairs[0][0], pairs[0][1], pairs[1][0], pairs[1][1]].map(q => [toward(c, q), 0.18, 0.26]), (y1 + y2) / 2);
      }
    }
  }

  // the torso keeps clear of a leaning face, but close enough that hands still reach up the slope
  const faceSolid = (x1f, x2f, y1, y2) => {
    for (let y = y1; y < y2 - 1e-6; y += 0.25) {
      const yb = Math.min(y2, y + 0.25), z = W(yb + 0.42) + 0.1 - 0.25 * SLOPE(y) / 0.65;
      k.solidBox(Math.min(x1f(y), x1f(yb)), Math.max(x2f(y), x2f(yb)), y, yb, z);
    }
  };

  // =========================================================
  // THE FOUR PIERS
  // =========================================================
  const LEGS = [[-1, 1], [1, 1], [-1, -1], [1, -1]];
  const LRin = LR.filter(y => IN(y) >= 0.3);
  const FRONT = {
    '-1': { broken: 'd3 d4 s4 d18 d19 d20 s19 s20', loose: [9, 11, 13] },
    '1': { broken: 'd1b d21 d22 s22', wetRows: [10, 11], wetBays: [9, 10, 11] },
  };
  for (const [sx, sz] of LEGS) {
    const O = y => V(sx * W(y), y, sz * W(y)), X = y => V(sx * IN(y), y, sz * W(y));
    const Z = y => V(sx * W(y), y, sz * IN(y)), I = y => V(sx * IN(y), y, sz * IN(y));
    const front = sz > 0;
    face(O, X, LR, V(0, 0, sz), front ? { holds: true, hideRows: [7, 15], hideBays: [6, 14], ...FRONT[sx] } : {});
    face(O, Z, LR, V(sx, 0, 0));
    face(X, I, LRin, V(-sx, 0, 0), { detail: false });
    face(Z, I, LRin, V(0, 0, -sz), { detail: false });
    chord(O, 1.25, P3, V(0, 0, sz), V(sx, 0, 0));
    chord(X, 1.25, YM, V(0, 0, sz), V(-sx, 0, 0));
    chord(Z, 1.25, YM, V(0, 0, -sz), V(sx, 0, 0));
    chord(I, 1.25, LRin.at(-1), V(0, 0, -sz), V(-sx, 0, 0));
    if (front) faceSolid(y => Math.min(sx * W(y), sx * IN(y)), y => Math.max(sx * W(y), sx * IN(y)), 1.25, YM);
  }
  // the piers stand on masonry, each corner column in a cast-iron shoe
  const stoneMat = toon('#fff', { map: stoneTex(4, 1, 7) });
  for (const [sx, sz] of LEGS) {
    const lo = IN(1.0), hi = W(1.0), span = (a, b) => [Math.min(sx * a, sx * b), Math.max(sx * a, sx * b)], spanZ = (a, b) => [Math.min(sz * a, sz * b), Math.max(sz * a, sz * b)];
    const [bx1, bx2] = span(lo - 0.7, hi + 0.7), [bz1, bz2] = spanZ(lo - 0.7, hi + 0.7);
    slab(bx1, bx2, 0, 0.55, bz1, bz2, stoneMat).castShadow = false;
    const [tx1, tx2] = span(lo - 0.35, hi + 0.35), [tz1, tz2] = spanZ(lo - 0.35, hi + 0.35);
    slab(tx1, tx2, 0.55, 0.96, tz1, tz2, stoneMat).castShadow = false;
    bb(tx1 - 0.08, tx2 + 0.08, 0.92, 1.0, tz1 - 0.08, tz2 + 0.08, C.stoneDark);
    bb(bx1 - 0.05, bx2 + 0.05, 0.5, 0.56, bz1 - 0.05, bz2 + 0.05, C.stoneDark);
    const [sx1, sx2] = span(lo - 0.12, hi + 0.15), [sz1, sz2] = spanZ(lo - 0.12, hi + 0.15);
    bb(sx1, sx2, 1.0, 1.25, sz1, sz2, iron(0, -0.12));
    for (const [cx, cz] of [[hi, hi], [lo, hi], [hi, lo], [lo, lo]]) B.add('box', sx * cx, 1.32, sz * cz, 0.5, 0.18, 0.5, iron(0, -0.05));
    if (sz > 0) {
      k.solidBox(bx1, bx2, 0, 0.55, bz2);
      k.solidBox(tx1, tx2, 0.55, 1.0, tz2);
      k.solidBox(sx1, sx2, 1.0, 1.25, sz2);
      k.ledge(bx1 + 0.05, bx2 - 0.05, 0.56, bz2 - 0.06, 'stone');
      k.ledge(tx1 + 0.05, tx2 - 0.05, 1.0, tz2 - 0.02, 'stone');
      k.ledge(sx1 + 0.05, sx2 - 0.05, 1.25, sz2 - 0.04, 'metal');
    }
  }

  // =========================================================
  // THE SHAFT: the piers merge into one square tower with a middle column on each face
  // =========================================================
  {
    const corner = (sx, sz) => y => V(sx * W(y), y, sz * W(y));
    const midZ = sz => y => V(0, y, sz * W(y)), midX = sx => y => V(sx * W(y), y, 0);
    for (const sz of [1, -1]) {
      const front = sz > 0;
      face(corner(-1, sz), midZ(sz), SR, V(0, 0, sz), front ? { holds: true, broken: 'd3 d4 s4', loose: [10], hideRows: [13], hideBays: [12] } : {});
      face(midZ(sz), corner(1, sz), SR, V(0, 0, sz), front ? { holds: true, broken: 'd7 d8 s8', loose: [5], hideRows: [13], hideBays: [12] } : {});
      chord(midZ(sz), YM, P3, V(0, 0, sz), V(1, 0, 0));
    }
    for (const sx of [1, -1]) {
      face(corner(sx, -1), midX(sx), SR, V(sx, 0, 0));
      face(midX(sx), corner(sx, 1), SR, V(sx, 0, 0));
      chord(midX(sx), YM, P3, V(0, 0, 1), V(sx, 0, 0));
    }
    faceSolid(y => -W(y), y => W(y), YM, 49.6);
  }

  // ties across the gap where the piers lean together above the second floor
  for (const y of [LR[18], LR[21]]) {
    for (const sz of [1, -1]) {
      const a = V(-IN(y), y, sz * W(y)), b = V(IN(y), y, sz * W(y)), n = V(0, SLOPE(y), sz).normalize();
      girder(a, b, n, { w: 0.42, col: iron(y) });
      if (sz > 0) { for (const dy of [-0.18, 0.18]) holdAlong(a.clone().setY(y + dy), b.clone().setY(y + dy), n); faceSolid(() => -IN(y), () => IN(y), y - 0.25, y + 0.25); }
    }
    for (const sx of [1, -1]) girder(V(sx * W(y), y, -IN(y)), V(sx * W(y), y, IN(y)), V(sx, SLOPE(y), 0).normalize(), { w: 0.42, col: iron(y) });
  }

  // =========================================================
  // THE ARCHES: they grow out of each pier's inner column and meet under the first floor
  // =========================================================
  const ARCH_R = 0.35, COL_R = 0.17;
  const archMid = (() => {
    const ys = 2.2, dx = -SLOPE(ys) + 0.35 / 33, L = Math.hypot(dx, 1), off = ARCH_R + COL_R;
    const P = [[IN(ys) - off / L, ys + off * dx / L], [IN(ys) + (3.0 * dx - off) / L, ys + (3.0 + off * dx) / L], [3.6, 8.65], [0, 8.65]];
    const half = Array.from({ length: 23 }, (_, i) => {
      const t = i / 22, u = 1 - t, c = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
      return [c.reduce((s, w, j) => s + w * P[j][0], 0), c.reduce((s, w, j) => s + w * P[j][1], 0)];
    });
    return [...half.map(([x, y]) => [-x, y]), ...half.slice(0, -1).reverse()];
  })();
  const archOff = archMid.map((p, i) => {
    const a = archMid[Math.max(0, i - 1)], b = archMid[Math.min(archMid.length - 1, i + 1)], tx = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tx, ty);
    return [-ty / l, tx / l];
  });
  const outerArch = archMid.map((p, i) => [p[0] + archOff[i][0] * ARCH_R, p[1] + archOff[i][1] * ARCH_R]);
  const innerArch = archMid.map((p, i) => [p[0] - archOff[i][0] * ARCH_R, p[1] - archOff[i][1] * ARCH_R]);
  const SIDES = [
    { map: (u, y) => V(u, y, W(y)), n: y => V(0, SLOPE(y), 1).normalize(), front: true },
    { map: (u, y) => V(-u, y, -W(y)), n: y => V(0, SLOPE(y), -1).normalize() },
    { map: (u, y) => V(W(y), y, -u), n: y => V(1, SLOPE(y), 0).normalize() },
    { map: (u, y) => V(-W(y), y, u), n: y => V(-1, SLOPE(y), 0).normalize() },
  ];
  const extradosY = u => {
    for (let i = archMid.length - 1; i > 0; i--) {
      const [x1, y1] = outerArch[i - 1], [x2, y2] = outerArch[i];
      if (y1 > 6 && (x1 - u) * (x2 - u) <= 0 && x1 !== x2) return y1 + (y2 - y1) * (u - x1) / (x2 - x1);
    }
    return 9;
  };
  for (const side of SIDES) {
    const P = ([u, y], lift = 0.05) => side.map(u, y).addScaledVector(side.n(y), lift);
    for (let i = 0; i + 1 < archMid.length; i++) {
      const y = (archMid[i][1] + archMid[i + 1][1]) / 2, n = side.n(y), col = iron(y);
      for (const f of [outerArch, innerArch]) {
        beam(P(f[i]), P(f[i + 1]), 0.11, 0.2, n, col, 0.06);
        if (side.front) holdAlong(P(f[i], 0), P(f[i + 1], 0), n, { lift: 0.15 });
      }
      const [a, b] = i % 2 ? [outerArch[i], innerArch[i + 1]] : [innerArch[i], outerArch[i + 1]];
      beam(P(a), P(b), 0.05, 0.12, n, col, 0.04);
      if (i % 3 === 0) {
        beam(P(innerArch[i]), P(outerArch[i]), 0.07, 0.16, n, iron(y, -0.06), 0.04);
      }
      if (side.front) {
        const [x1, y1] = archMid[i], [x2, y2] = archMid[i + 1];
        const yb = Math.min(y1, y2) - 0.4, yt = Math.max(y1, y2) + 0.4;
        k.solidBox(Math.min(x1, x2) - 0.3, Math.max(x1, x2) + 0.3, yb, yt, W(yt + 0.42) + 0.1 - 0.25 * SLOPE(yb) / 0.65);
      }
    }
    // where the arch leaves its leg: a tapered web fills the wedge, and a bracket seats the arch foot on the column
    const last = archMid.length - 1;
    for (const [s, i0, di] of [[-1, 0, 1], [1, last, -1]]) {
      const col = c => [s * (IN(c) - COL_R), c];
      for (let i = i0; Math.abs(i - i0) < 12; i += di) {
        const a = outerArch[i], b = outerArch[i + di];
        if (Math.abs(col(b[1])[0] - b[0]) > 0.8) break;
        const y = (a[1] + b[1]) / 2;
        plate3([P(a, 0), P(b, 0), P(col(b[1]), 0), P(col(a[1]), 0)], side.n(y), -0.02, 0.12, y);
      }
      const f = innerArch[i0], o = outerArch[i0], y0 = Math.min(f[1], o[1]);
      plate3([P(f, 0), P(o, 0), P(col(o[1]), 0), P(col(y0 - 0.55), 0), P([f[0], y0 - 0.06], 0)], side.n(y0), -0.06, 0.16, y0 - 0.3);
    }
    // spandrels: hangers up to the first floor, iron rings between them
    const us = [1.3, 2.2, 3.1, 4.0];
    for (const s of [-1, 1]) {
      us.forEach((u, j) => {
        const y0 = extradosY(u);
        if (9 - y0 > 0.16) {
          const a = side.map(s * u, y0 - 0.1), b = side.map(s * u, 9.02), n = side.n((y0 + 9) / 2);
          girder(a, b, n, { w: 0.14, col: iron(8.5) });
          if (side.front && 9 - y0 > 0.4) holdAlong(a, b, n);
        }
        if (j + 1 < us.length) {
          const um = (u + us[j + 1]) / 2, ym = extradosY(um), r = Math.min(0.42, (9 - ym) / 2 - 0.06);
          if (r > 0.12) {
            const c = side.map(s * um, (ym + 9) / 2).addScaledVector(side.n(8.6), 0.05), h = side.map(1, 8.6).sub(side.map(0, 8.6));
            B.add('tor', c.x, c.y, c.z, r * 2, r * 2, r * 2, iron(8.6, 0.04), orient(h, side.n(8.6)));
            B.add('sph', c.x, c.y, c.z, r * 0.5, r * 0.5, r * 0.3, iron(8.6, -0.06), orient(h, side.n(8.6)));
          }
        }
      });
    }
  }

  // =========================================================
  // PLATFORMS: girder band with mouldings, deck, railings
  // =========================================================
  const ringBox = (y1, y2, Ro, Ri, col) => {
    bb(-Ro, Ro, y1, y2, Ri, Ro, col); bb(-Ro, Ro, y1, y2, -Ro, -Ri, col);
    bb(Ri, Ro, y1, y2, -Ri, Ri, col); bb(-Ro, -Ri, y1, y2, -Ri, Ri, col);
  };
  const sideP = (s, u, y, R) => s === 0 ? V(u, y, R) : s === 1 ? V(-u, y, -R) : s === 2 ? V(R, y, -u) : V(-R, y, u);
  const sideN = [V(0, 0, 1), V(0, 0, -1), V(1, 0, 0), V(-1, 0, 0)];
  function railing(y, R, h = 0.92, step = 0.5) {
    const col = iron(y, 0.03);
    for (let s = 0; s < 4; s++) {
      const n = sideN[s], m = Math.round(2 * R / step);
      for (let i = 0; i <= m; i++) { const u = -R + 2 * R * i / m; beam(sideP(s, u, y, R), sideP(s, u, y + h, R), 0.05, 0.05, n, col); }
      for (const yy of [y + h / 2, y + h]) beam(sideP(s, -R, yy, R), sideP(s, R, yy, R), 0.055, 0.055, n, col, 0.05);
      for (let i = 0; i < m; i++) {
        const u1 = -R + 2 * R * i / m, u2 = u1 + 2 * R / m;
        for (const [ya, yb] of [[y + 0.04, y + h / 2], [y + h / 2, y + h]]) {
          beam(sideP(s, u1, ya, R), sideP(s, u2, yb, R), 0.016, 0.016, n, col);
          beam(sideP(s, u2, ya, R), sideP(s, u1, yb, R), 0.016, 0.016, n, col);
        }
      }
    }
  }
  function platform(yb, yt, S, inner, { names = null, cp = -1, rail = 0.92 } = {}) {
    const D = 0.3, col = iron(yt), dark = iron(yt, -0.09), plain = toon(col);
    for (let s = 0; s < 4; s++) {
      const mats = Array(6).fill(plain);
      const bt = yt - 0.12;
      mats[[4, 5, 0, 1][s]] = toon('#fff', { map: friezeTex(names?.slice(s * 18, s * 18 + 18), 2 * S / (bt - yb)) });
      const m = k.mesh(GEO.box, mats);
      if (s < 2) { m.scale.set(2 * S, bt - yb, D); m.position.set(0, (yb + bt) / 2, (s ? -1 : 1) * (S - D / 2)); }
      else { m.scale.set(D, bt - yb, 2 * S - 2 * D); m.position.set((s === 2 ? 1 : -1) * (S - D / 2), (yb + bt) / 2, 0); }
    }
    ringBox(yb - 0.06, yb + 0.06, S + 0.08, S - D + 0.02, dark);
    ringBox(yt - 0.12, yt, S + 0.2, S - D, dark);
    if (yt - yb > 1) ringBox((yb + yt) / 2 - 0.03, (yb + yt) / 2 + 0.03, S + 0.05, S - D + 0.02, dark);
    for (let s = 0; s < 4; s++) for (let u = -S + 0.1; u <= S - 0.1; u += 0.24) {
      const p = sideP(s, u, yt - 0.16, S + 0.06);
      B.add('box', p.x, p.y, p.z, s < 2 ? 0.08 : 0.12, 0.08, s < 2 ? 0.12 : 0.08, dark);
    }
    ringBox(yt - 0.16, yt - 0.01, S - D, inner, C.deck);
    ringBox(yt, yt + 0.08, S - 0.36, S - 0.44, dark);
    railing(yt, S - 0.12, rail);
    k.solidBox(-S, S, yb, yt, S);
    k.solidBox(-S - 0.2, S + 0.2, yt - 0.12, yt, S + 0.2);
    k.ledge(-S + 0.1, S - 0.1, yb + 0.06, S + 0.05, 'metal');
    if (yt - yb > 1) k.ledge(-S + 0.1, S - 0.1, (yb + yt) / 2 + 0.03, S + 0.03, 'metal');
    k.ledge(-S, S, yt, S + 0.16, 'metal', { cp });
    k.ledge(-S + 0.15, S - 0.15, yt + rail / 2 + 0.03, S - 0.08, 'metal');
    k.ledge(-S + 0.15, S - 0.15, yt + rail + 0.03, S - 0.08, 'metal', { cp });
    k.ledge(-S + 0.45, S - 0.45, yt + 0.08, S - 0.38, 'metal');
  }
  platform(9.0, P1, S1, 3.4, { names: NAMES, cp: 1 });
  platform(20.2, P2, S2, 0.9, { cp: 2 });
  // under the second floor, a girder spans the gap between the piers
  {
    const y = 19.75, a = V(-IN(y) - 0.2, y, W(y)), b = V(IN(y) + 0.2, y, W(y)), n = V(0, SLOPE(y), 1).normalize();
    for (const sz of [1, -1]) girder(a.clone().setZ(sz * W(y)), b.clone().setZ(sz * W(y)), V(0, SLOPE(y), sz).normalize(), { w: 0.5, col: iron(y) });
    for (const sx of [1, -1]) girder(V(sx * W(y), y, -IN(y) - 0.2), V(sx * W(y), y, IN(y) + 0.2), V(sx, SLOPE(y), 0).normalize(), { w: 0.5, col: iron(y) });
    for (const dy of [-0.2, 0.2]) holdAlong(a.clone().setY(y + dy), b.clone().setY(y + dy), n);
  }

  // first floor: the glass pavilion between the front piers, benches, lamps, visitors
  {
    const y = P1, z1 = 4.1, z2 = 6.35, x = 3.0;
    const glass = toon(C.glass, { transparent: true, opacity: 0.55 });
    slab(-x, x, y, y + 1.55, z1, z2, glass).castShadow = false;
    bb(-x - 0.08, x + 0.08, y + 1.55, y + 1.68, z1 - 0.08, z2 + 0.1, C.cream);
    for (let u = -x; u <= x + 0.01; u += 0.6) bb(u - 0.035, u + 0.035, y, y + 1.55, z2 - 0.02, z2 + 0.04, C.cream);
    bb(-x, x, y + 0.82, y + 0.87, z2 - 0.02, z2 + 0.05, C.cream);
    k.ledge(-x + 0.05, x - 0.05, y + 0.87, z2 + 0.04, 'metal');
    k.ledge(-x, x, y + 1.68, z2 + 0.08, 'metal');
    k.solidBox(-x, x, y, y + 1.68, z2 + 0.05);
    for (let i = 0; i < 6; i++) {
      const tx = -2.4 + i * 0.95;
      B.add('cyl', tx, y + 0.38, z1 + 1.0, 0.36, 0.04, 0.36, C.white);
      B.add('cyl', tx, y + 0.19, z1 + 1.0, 0.05, 0.38, 0.05, C.ink);
    }
    for (const bx of [-2.2, 0, 2.2]) {
      bb(bx - 0.6, bx + 0.6, y + 0.36, y + 0.42, 6.62, 6.86, '#2F6B4F');
      bb(bx - 0.6, bx + 0.6, y + 0.42, y + 0.8, 6.86, 6.9, '#2F6B4F');
      for (const s of [-0.5, 0.5]) bb(bx + s - 0.03, bx + s + 0.03, y, y + 0.36, 6.66, 6.84, C.ink);
      k.ledge(bx - 0.55, bx + 0.55, y + 0.42, 6.84, 'wood');
    }
    for (const [cx, cz] of [[S1 - 0.4, S1 - 0.4], [-S1 + 0.4, S1 - 0.4], [S1 - 0.4, -S1 + 0.4], [-S1 + 0.4, -S1 + 0.4]]) {
      B.add('cyl', cx, y + 1.0, cz, 0.08, 2.0, 0.08, C.lamp);
      B.add('sph', cx, y + 2.1, cz, 0.28, 0.32, 0.28, '#FFF3C4');
      B.add('cone8', cx, y + 2.32, cz, 0.3, 0.16, 0.3, C.lamp);
    }
  }

  // second floor: lovers' padlocks clipped all along the front rail, coin telescopes
  {
    const y = P2, R = S2 - 0.12;
    for (let x = -R + 0.2; x < R - 0.2; x += 0.13 + rand() * 0.12) {
      const yy = y + 0.2 + rand() * 0.6, c = ['#E8372B', '#FFD84D', '#FF6B8B', '#C7CDD5', '#3D5AFE', '#F2A65A'][Math.floor(rand() * 6)];
      B.add('box', x, yy, R + 0.04, 0.07, 0.08, 0.03, c);
      B.add('tor', x, yy + 0.055, R + 0.04, 0.06, 0.06, 0.06, '#9AA3AF');
    }
    for (const x of [-2.6, 2.6]) {
      B.add('cyl', x, y + 0.5, R - 0.45, 0.1, 1.0, 0.1, '#3D5AFE');
      B.add('box', x, y + 1.08, R - 0.45, 0.32, 0.22, 0.3, '#3D5AFE', [-0.3, 0, 0]);
      for (const s of [-0.07, 0.07]) B.add('cyl', x + s, y + 1.12, R - 0.27, 0.08, 0.1, 0.08, C.ink, [Math.PI / 2 - 0.3, 0, 0]);
    }
  }

  // the catwalk where the piers meet
  {
    const y = PM, R = SC;
    ringBox(y - 0.25, y, R, W(y) - 0.1, iron(y, -0.06));
    ringBox(y - 0.02, y + 0.012, R - 0.04, W(y) - 0.08, '#8A8F99');
    for (let s = 0; s < 4; s++) for (let u = -R + 0.15; u < R; u += 0.15) { const p = sideP(s, u, y + 0.014, R - 0.3); B.add('box', p.x, p.y, p.z, s < 2 ? 0.02 : 0.5, 0.004, s < 2 ? 0.5 : 0.02, '#6E737C'); }
    railing(y, R - 0.06, 0.92, 0.42);
    for (const x of [-1.35, -0.45, 0.45, 1.35]) {
      const a = V(x, 32.35, W(32.35) + 0.05), b = V(x, y - 0.25, R - 0.08);
      girder(a, b, V(1, 0, 0), { w: 0.16, col: iron(y), lift: 0 });
      const m = Math.round(a.distanceTo(b) / 0.3);
      for (let i = 0; i < m; i++) {
        const p = a.clone().lerp(b, i / m), q = a.clone().lerp(b, (i + 1) / m);
        k.hold(x, p.y, x, q.y, (p.z + q.z) / 2 + 0.06, 'metal');
      }
    }
    k.solidBox(-R, R, y - 0.25, y, R);
    k.ledge(-R, R, y, R + 0.03, 'metal', { cp: 3 });
    k.ledge(-R + 0.1, R - 0.1, y + 0.49, R - 0.03, 'metal');
    k.ledge(-R + 0.1, R - 0.1, y + 0.95, R - 0.03, 'metal', { cp: 3 });
  }

  // =========================================================
  // THE TOP: third-floor cabin on brackets, Eiffel's lantern, the antenna
  // =========================================================
  {
    const yb = 49.6, yt = P3;
    for (let s = 0; s < 4; s++) {
      const mats = Array(6).fill(toon(iron(yt)));
      const bt = yt - 0.1;
      mats[[4, 5, 0, 1][s]] = toon('#fff', { map: friezeTex(null, 2 * S4 / (bt - yb)) });
      const m = k.mesh(GEO.box, mats);
      if (s < 2) { m.scale.set(2 * S4, bt - yb, 0.3); m.position.set(0, (yb + bt) / 2, (s ? -1 : 1) * (S4 - 0.15)); }
      else { m.scale.set(0.3, bt - yb, 2 * S4 - 0.6); m.position.set((s === 2 ? 1 : -1) * (S4 - 0.15), (yb + bt) / 2, 0); }
    }
    ringBox(yb - 0.05, yb + 0.05, S4 + 0.07, S4 - 0.28, iron(yt, -0.09));
    ringBox(yt - 0.1, yt, S4 + 0.16, S4 - 0.3, iron(yt, -0.09));
    ringBox(yt - 0.14, yt - 0.01, S4 - 0.3, 0.8, C.deck);
    k.solidBox(-S4, S4, yb, yt, S4);
    ringBox((yb + yt) / 2 - 0.025, (yb + yt) / 2 + 0.025, S4 + 0.045, S4 - 0.28, iron(yt, -0.09));
    k.ledge(-S4 + 0.1, S4 - 0.1, yb + 0.05, S4 + 0.04, 'metal');
    k.ledge(-S4 + 0.1, S4 - 0.1, (yb + yt) / 2 + 0.025, S4 + 0.03, 'metal');
    k.ledge(-S4, S4, yt, S4 + 0.13, 'metal');
    // brackets carrying the cabin out over the shaft
    for (let s = 0; s < 4; s++) for (const u of [-1.15, -0.4, 0.4, 1.15]) {
      const a = sideP(s, u, 48.2, W(48.2) + 0.05), b = sideP(s, u, yb - 0.02, S4 - 0.1);
      girder(a, b, s < 2 ? V(1, 0, 0) : V(0, 0, 1), { w: 0.18, col: iron(49), lift: 0 });
      if (s === 0) {
        const m = Math.round(a.distanceTo(b) / 0.3);
        for (let i = 0; i < m; i++) { const p = a.clone().lerp(b, i / m), q = a.clone().lerp(b, (i + 1) / m); k.hold(u, p.y, u, q.y, (p.z + q.z) / 2 + 0.06, 'metal'); }
      }
    }
    // the glazed gallery
    const cab = S4 - 0.25, c1 = yt, c2 = 51.65;
    const glass = toon(C.glass, { transparent: true, opacity: 0.6 });
    for (let s = 0; s < 4; s++) {
      const n = sideN[s];
      const g = k.mesh(GEO.box, glass);
      g.castShadow = false;
      g.scale.set(s < 2 ? 2 * cab : 0.03, c2 - c1, s < 2 ? 0.03 : 2 * cab);
      g.position.copy(sideP(s, 0, (c1 + c2) / 2, cab));
      for (let u = -cab; u <= cab + 0.01; u += 0.41) beam(sideP(s, u, c1, cab + 0.02), sideP(s, u, c2, cab + 0.02), 0.06, 0.06, n, C.cream);
      for (const yy of [c1 + 0.12, c1 + 0.8]) beam(sideP(s, -cab, yy, cab + 0.03), sideP(s, cab, yy, cab + 0.03), 0.05, 0.07, n, C.cream);
    }
    k.ledge(-cab + 0.05, cab - 0.05, c1 + 0.15, cab + 0.07, 'metal');
    k.ledge(-cab + 0.05, cab - 0.05, c1 + 0.83, cab + 0.07, 'metal');
    ringBox(c2, c2 + 0.14, S4 + 0.05, 0.6, iron(c2, -0.05));
    k.solidBox(-cab, cab, c1, c2, cab + 0.05);
    k.solidBox(-S4, S4, c2, c2 + 0.14, S4 + 0.05);
    k.ledge(-S4, S4, c2 + 0.14, S4 + 0.02, 'metal');
    // upper deck: tall fence, a row of viewing tables
    const fy = c2 + 0.14, FR = S4 - 0.1, fh = 1.15;
    for (let s = 0; s < 4; s++) {
      const n = sideN[s];
      for (let u = -FR; u <= FR + 0.01; u += 0.46) beam(sideP(s, u, fy, FR), sideP(s, u, fy + fh, FR), 0.05, 0.05, n, iron(53));
      for (let yy = fy + 0.1; yy < fy + fh; yy += 0.14) beam(sideP(s, -FR, yy, FR), sideP(s, FR, yy, FR), 0.012, 0.012, n, '#8E8F99');
      for (const yy of [fy + fh / 2, fy + fh]) beam(sideP(s, -FR, yy, FR), sideP(s, FR, yy, FR), 0.05, 0.05, n, iron(53), 0.05);
    }
    k.ledge(-FR + 0.05, FR - 0.05, fy + fh / 2 + 0.03, FR + 0.03, 'metal');
    k.ledge(-FR + 0.05, FR - 0.05, fy + fh + 0.03, FR + 0.03, 'metal');
    bb(-FR + 0.3, FR - 0.3, fy, fy + 0.07, 1.86, 1.94, iron(52, -0.1));
    k.ledge(-FR + 0.35, FR - 0.35, fy + 0.07, 1.92, 'metal');
    for (const x of [-1.2, 0, 1.2]) {
      B.add('cyl', x, fy + 0.32, 1.5, 0.12, 0.64, 0.12, iron(52, -0.1));
      bb(x - 0.32, x + 0.32, fy + 0.64, fy + 0.7, 1.34, 1.66, '#D7CDBA');
      k.ledge(x - 0.3, x + 0.3, fy + 0.7, 1.62, 'metal');
    }
    // Eiffel's lodging under the lantern
    const cy1 = fy, cy2 = 53.7, CR = 1.0;
    slab(-CR, CR, cy1, cy2, -CR, CR, toon('#D9CBB1'));
    k.solidBox(-CR, CR, cy1, cy2, CR);
    for (let s = 0; s < 4; s++) for (const u of [-0.5, 0.5]) {
      const p = sideP(s, u, 52.6, CR + 0.01);
      B.add('box', p.x, p.y, p.z, s < 2 ? 0.36 : 0.04, 0.6, s < 2 ? 0.04 : 0.36, '#3C5D82');
      const q = sideP(s, u, 52.28, CR + 0.04);
      B.add('box', q.x, q.y, q.z, s < 2 ? 0.46 : 0.1, 0.05, s < 2 ? 0.1 : 0.46, C.cream);
    }
    k.ledge(-0.72, -0.28, 52.31, CR + 0.07, 'stone'); k.ledge(0.28, 0.72, 52.31, CR + 0.07, 'stone');
    ringBox(52.98, 53.04, CR + 0.04, CR - 0.1, C.cream);
    k.ledge(-CR, CR, 53.04, CR + 0.03, 'stone');
    ringBox(cy2 - 0.1, cy2 + 0.012, CR + 0.12, CR - 0.1, iron(53.7, -0.05));
    k.ledge(-CR, CR, cy2, CR + 0.1, 'metal');
    // the lantern and its beacon
    const L1 = cy2, L2 = 54.5;
    const lan = k.mesh(new THREE.CylinderGeometry(0.62, 0.62, L2 - L1, 24), toon('#FFF3B0', { transparent: true, opacity: 0.75 }));
    lan.position.set(0, (L1 + L2) / 2, 0);
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; B.add('box', Math.sin(a) * 0.63, (L1 + L2) / 2, Math.cos(a) * 0.63, 0.05, L2 - L1, 0.05, iron(54), [0, a, 0]); }
    for (const y of [54.0, 54.35]) {
      const r = k.mesh(new THREE.TorusGeometry(0.66, 0.03, 8, 40), toon(iron(54)));
      r.rotation.x = Math.PI / 2; r.position.y = y;
      k.ledge(-0.45, 0.45, y + 0.02, 0.66, 'metal');
    }
    k.solidBox(-0.62, 0.62, L1, L2, 0.62);
    const dome = k.mesh(new THREE.LatheGeometry([[0, 0], [0.7, 0], [0.66, 0.12], [0.52, 0.28], [0.32, 0.4], [0.14, 0.45], [0, 0.46]].map(([x, y]) => new THREE.Vector2(x, y)), 28), toon(iron(55)));
    dome.position.y = L2;
    // antenna mast with its maintenance ladder
    const M1 = L2 + 0.4;
    k.mesh(new THREE.CylinderGeometry(0.11, 0.16, TOP + 0.4 - M1, 12), toon('#E8E4DC')).position.set(0, (M1 + TOP + 0.4) / 2, -0.04);
    for (let i = 0; i < 4; i++) B.add('cyl', 0, 59.2 + i * 0.45, -0.04, 0.26, 0.2, 0.26, i % 2 ? C.white : C.red);
    for (let a = 0; a < 4; a++) B.add('box', Math.sin(a * Math.PI / 2 + 0.78) * 0.24, 56.6, -0.04 + Math.cos(a * Math.PI / 2 + 0.78) * 0.24, 0.16, 1.1, 0.05, C.white, [0, a * Math.PI / 2 + 0.78, 0]);
    B.add('cyl', -0.32, 58.1, -0.1, 0.4, 0.06, 0.4, C.white, [Math.PI / 2, 0, 0.5]);
    const LX = 0.24, LZ = 0.2;
    for (const s of [-1, 1]) {
      bb(s * LX - 0.025, s * LX + 0.025, L2 - 0.05, TOP + 0.15, LZ - 0.025, LZ + 0.025, iron(56));
      for (let y = 55.4; y < TOP; y += 1.4) bb(s * LX - 0.02, s * LX + 0.02, y - 0.02, y + 0.02, 0, LZ, iron(56, -0.05));
    }
    for (let i = 0; RUNG0 + i * 0.42 < TOP - 0.1; i++) {
      const y = RUNG0 + i * 0.42;
      bb(-LX, LX, y - 0.018, y + 0.018, LZ - 0.018, LZ + 0.018, iron(56));
      k.ledge(-LX + 0.04, LX - 0.04, y + 0.02, LZ + 0.01, 'metal');
    }
  }
  bb(-0.34, 0.34, TOP - 0.03, TOP + 0.03, 0.12, 0.28, C.yellow);
  const finish = k.ledge(-0.3, 0.3, TOP + 0.03, 0.22, 'metal', { kind: 'finish' });
  B.add('cyl', 0.3, TOP + 0.75, 0.2, 0.04, 1.5, 0.04, iron(56));
  const flagG = new THREE.Group();
  flagG.position.set(0.32, TOP + 1.3, 0.2);
  root.add(flagG);
  const flag = k.mesh(GEO.box, toon('#fff', { map: flagTex() }), flagG);
  flag.scale.set(0.75, 0.48, 0.02); flag.position.x = 0.38;
  const beacon = new THREE.Mesh(GEO.sph, new THREE.MeshBasicMaterial({ color: '#FF2A2A' }));
  beacon.scale.setScalar(0.18); beacon.position.set(0, TOP + 0.5, -0.04);
  root.add(beacon);

  // =========================================================
  // STORIES ON THE IRON
  // =========================================================
  const signs = [];
  const sign = (x, y, z, w, h, mat, rot = 0) => { const m = slab(x - w / 2, x + w / 2, y - h / 2, y + h / 2, z, z + 0.03, mat); m.rotation.z = rot; signs.push(m); return m; };
  const danger = fm(dangerTex(), C.yellow);
  // broken bays: tape and a warning plate
  const tape = toon('#fff', { map: stripeTex(C.red, C.white, 10) });
  for (const [x, y1, y2] of [[-1, 5.12, 7.71], [-1, 25.03, 29.07], [1, 29.07, 31.76]]) {
    const ym = (y1 + y2) / 2, xm = x * (W(ym) + IN(ym)) / 2, z = W(ym) + 0.22;
    sign(xm + 0.75 * x, ym + 0.4, z, 0.44, 0.44, danger, 0.06 * x);
    for (const dy of [-0.35, 0.65]) { const t = slab(xm - 1.0, xm + 1.0, ym + dy - 0.04, ym + dy + 0.04, z - 0.02, z, tape); t.rotation.z = dy > 0 ? 0.12 : -0.1; t.castShadow = false; }
  }
  for (const [x1, x2, y] of [[-1.4, -0.2, (SR[3] + SR[5]) / 2], [0.2, 1.4, (SR[7] + SR[9]) / 2]]) sign((x1 + x2) / 2, y, W(y) + 0.2, 0.4, 0.4, danger);

  // the painters' buckets hang on ropes over the right pier, fresh paint below them
  const painters = [[2.75, 17.1], [3.95, 16.25]].map(([x, y], i) => {
    const z = W(y) + 0.55, g = new THREE.Group();
    g.position.set(x, y, z);
    root.add(g);
    const part = (geo, col, sx, sy, sz, px, py, pz) => { const m = k.mesh(geo, toon(col), g); m.scale.set(sx, sy, sz); m.position.set(px, py, pz); return m; };
    part(GEO.cyl, '#8C6A52', 0.26, 0.3, 0.26, 0, 0, 0);
    part(GEO.cyl, C.wet, 0.27, 0.07, 0.27, 0, 0.12, 0);
    part(GEO.tor, '#5E6066', 0.3, 0.3, 0.3, 0, 0.2, 0).rotation.x = Math.PI / 2;
    const top = LR[13] + 0.1;
    B.add('cyl', x, (top + y + 0.35) / 2, z, 0.025, top - y - 0.35, 0.025, '#E8E0C8');
    B.add('box', x, top, W(top) + 0.2, 0.12, 0.08, 0.5, C.ink);
    return { g, y, ph: i * 2.1 };
  });
  sign(3.35, 13.75, W(13.75) + 0.2, 1.3, 0.36, fm(textTex(512, 144, C.white, C.red, 'PEINTURE FRAÎCHE', 64, { border: C.red }), C.white));
  for (const [x, z] of [[2.9, S1 + 0.21], [3.4, S1 + 0.21], [4.1, S1 + 0.21]]) B.add('cyl', x, P1 + 0.005, z - 0.1, 0.22, 0.01, 0.18, WET);

  // a snapped brace hangs from one rivet on the left pier, swinging
  {
    const px = -1.45, py = LR[21] - 0.12, pz = W(LR[21]) + 0.3, L = 2.45;
    const mv = k.mover(px, py, t => 0.5 * Math.sin(t * 1.25));
    girder(V(px, py + 0.05, pz), V(px, py - L, pz), V(0, 0, 1), { w: 0.18, col: iron(27, -0.03), batch: mv.batch, lift: 0 });
    mv.batch.add('cyl', px, py, pz + 0.02, 0.13, 0.12, 0.13, iron(29, -0.12), [Math.PI / 2, 0, 0]);
    mv.batch.add('box', px + 0.06, py - L - 0.05, pz, 0.12, 0.1, 0.06, iron(27, -0.1), [0, 0, 0.5]);
    k.hold(px, py - 0.28, px, py - L + 0.05, pz + 0.08, 'metal', { mover: mv });
    B.add('cyl', px, py, pz - 0.14, 0.07, 0.34, 0.07, iron(29, -0.12), [Math.PI / 2, 0, 0]);
  }

  // the old inclined lift runs up inside the left pier (kept out of the surface bake)
  const elevator = new THREE.Group();
  {
    const part = (geo, col, sx, sy, sz, px, py, pz) => { const m = new THREE.Mesh(geo, toon(col)); m.castShadow = true; m.scale.set(sx, sy, sz); m.position.set(px, py, pz); elevator.add(m); return m; };
    part(GEO.box, '#F2E6C9', 1.0, 0.9, 1.0, 0, 0.45, 0);
    part(GEO.box, '#8C2F28', 1.04, 0.16, 1.04, 0, 0.08, 0);
    part(GEO.box, '#8C2F28', 1.06, 0.08, 1.06, 0, 0.94, 0);
    for (const [sx, sz, w, d] of [[0, 0.51, 0.8, 0.02], [0, -0.51, 0.8, 0.02], [0.51, 0, 0.02, 0.8], [-0.51, 0, 0.02, 0.8]]) part(GEO.box, '#3C5D82', w, 0.4, d, sx, 0.58, sz);
    part(GEO.cyl, C.ink, 0.06, 1.2, 0.06, 0, 1.5, 0);
    scene.add(elevator);
    (k.extra ??= []).push(elevator);
    const c = y => V(-(W(y) + IN(y)) / 2, y, (W(y) + IN(y)) / 2);
    for (const s of [-0.42, 0.42]) for (let y = 1.3; y < 9.6; y += 0.62) { const a = c(y).add(V(s, 0, -0.55)), b = c(Math.min(9.6, y + 0.62)).add(V(s, 0, -0.55)); beam(a, b, 0.06, 0.06, V(0, 0, 1), '#5E6066', 0.02); }
    elevator.userData.at = c;
  }

  // the tower sparkles for a few seconds every half minute
  const spark = new THREE.InstancedMesh(GEO.sph, new THREE.MeshBasicMaterial({ color: '#FFF8D8' }), sparkSpots.length);
  spark.visible = false;
  root.add(spark);

  // =========================================================
  // SURROUNDINGS: Champ de Mars, the Seine, Paris
  // =========================================================
  k.ledge(-14, 14, 0, W(0) + 0.95, 'stone', { cp: 0 });
  bb(-200, 200, -0.3, 0, -24, 160, C.gravel);
  bb(-300, 300, -0.3, 0, -400, -45, '#D3CAB4');
  for (const s of [-1, 1]) {
    bb(s * 3.2, s * 24, -0.29, 0.02, 15, 80, C.lawn);
    for (let z = 15; z < 80; z += 6) bb(s * 3.2, s * 24, 0.02, 0.03, z, z + 3, C.lawnDark);
    bb(s * 2.9, s * 3.2, -0.29, 0.28, 15, 80, '#5C8F45');
    bb(s * 24, s * 24.3, -0.29, 0.28, 15, 80, '#5C8F45');
    for (let z = 10; z < 90; z += 4.2) for (const x of [26.5, 30, 33.5]) {
      const tx = s * (x + rand() * 0.6), h = 2.8 + rand() * 0.6;
      B.add('cyl', tx, h / 2, z, 0.28, h, 0.28, C.bark);
      B.add('box', tx, h + 1.2, z, 2.6, 2.2, 2.6, rand() < 0.5 ? C.leaf : C.leafDark);
    }
    for (let z = -14; z < 10; z += 4.4) {
      const tx = s * (16 + rand() * 6), h = 2.6 + rand() * 0.8;
      B.add('cyl', tx, h / 2, z, 0.26, h, 0.26, C.bark);
      B.add('sph', tx, h + 1.1, z, 2.8, 2.6, 2.8, rand() < 0.5 ? C.leaf : C.leafDark);
    }
    for (const z of [13.5, 19, 24.5, 30]) {
      const x = s * 13.2;
      B.add('cyl', x, 1.7, z, 0.12, 3.4, 0.12, C.lamp);
      B.add('cyl', x, 0.15, z, 0.3, 0.3, 0.3, C.lamp);
      for (const d of [-1, 1]) {
        B.add('box', x + d * 0.3, 3.3, z, 0.6, 0.05, 0.05, C.lamp);
        B.add('box', x + d * 0.6, 3.15, z, 0.22, 0.3, 0.22, '#FFF3C4');
        B.add('cone8', x + d * 0.6, 3.37, z, 0.3, 0.14, 0.3, C.lamp);
      }
      bb(x - s * 0.6 - 0.6, x - s * 0.6 + 0.6, 0.38, 0.44, z + 1.6, z + 2.0, '#2F6B4F');
      bb(x - s * 0.6 - 0.6, x - s * 0.6 + 0.6, 0.44, 0.82, z + 1.95, z + 2.0, '#2F6B4F');
    }
  }
  // the old carousel at the foot of the tower
  const carousel = new THREE.Group();
  {
    carousel.position.set(-17, 0, 9);
    root.add(carousel);
    const m = (geo, mat, sx, sy, sz, x, y, z, r) => { const o = k.mesh(geo, mat, carousel); o.scale.set(sx, sy, sz); o.position.set(x, y, z); if (r) o.rotation.set(...r); return o; };
    m(GEO.cyl, toon('#C0392B'), 5.2, 0.4, 5.2, 0, 0.2, 0);
    m(GEO.cyl, toon('#F6E7C1'), 5.0, 0.08, 5.0, 0, 0.44, 0);
    m(GEO.cyl, toon(C.gold), 0.5, 3.2, 0.5, 0, 2.0, 0);
    const canopy = m(GEO.cone, toon('#fff', { map: stripeTex('#E8372B', '#FFF3C4', 16) }), 6.0, 1.4, 6.0, 0, 4.1, 0);
    canopy.castShadow = true;
    m(GEO.cyl, toon('#FFF3C4'), 5.8, 0.36, 5.8, 0, 3.4, 0);
    m(GEO.sph, toon(C.gold), 0.4, 0.4, 0.4, 0, 4.95, 0);
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * Math.PI * 2, x = Math.sin(a) * 2.0, z = Math.cos(a) * 2.0;
      m(GEO.cyl, toon(C.gold), 0.06, 3.0, 0.06, x, 1.9, z);
      const horse = ['#FFFFFF', '#F2D7B3', '#BFE9FF', '#FFC2D1'][i % 4];
      m(GEO.box, toon(horse), 0.24, 0.34, 0.7, x, 1.35 + (i % 2) * 0.2, z, [0, a + Math.PI / 2, 0]);
      m(GEO.box, toon(horse), 0.16, 0.36, 0.2, x + Math.sin(a + Math.PI / 2) * 0.3, 1.62 + (i % 2) * 0.2, z + Math.cos(a + Math.PI / 2) * 0.3, [0, a + Math.PI / 2, 0]);
    }
  }
  // a crêpe stand and the ticket kiosk
  {
    const cx = 16, cz = 11;
    B.add('box', cx, 0.6, cz, 2.0, 1.2, 1.1, '#2F6B4F');
    B.add('box', cx, 1.24, cz, 2.1, 0.08, 1.2, '#D7CDBA');
    for (const s of [-0.95, 0.95]) B.add('cyl', cx + s, 1.9, cz + 0.45, 0.06, 1.3, 0.06, C.ink);
    slab(cx - 1.2, cx + 1.2, 2.5, 2.7, cz - 0.7, cz + 0.85, toon('#fff', { map: stripeTex('#3D5AFE', '#FFFFFF', 12) }));
    slab(cx - 0.9, cx + 0.9, 0.5, 0.95, cz + 0.55, cz + 0.58, fm(textTex(384, 96, '#2F6B4F', C.cream, 'CRÊPES', 64), '#2F6B4F'));
    B.add('cyl', cx - 0.5, 1.32, cz, 0.5, 0.06, 0.5, C.ink);
    const kx = -14.5, kz = 6;
    B.add('box', kx, 1.2, kz, 2.2, 2.4, 1.6, '#3E5A4A');
    B.add('roof4', kx, 2.75, kz, 2.6, 0.7, 2.0, C.zinc);
    slab(kx - 0.9, kx + 0.9, 1.6, 2.0, kz + 0.8, kz + 0.83, fm(textTex(384, 96, '#3E5A4A', C.gold, 'BILLETS', 60), '#3E5A4A'));
  }
  // the Seine behind, with a pleasure boat
  bb(-260, 260, -0.9, -0.35, -44, -24, C.water);
  for (const z of [-24, -44]) bb(-260, 260, -0.9, 0.05, z - 1.2, z + 0.0, C.stoneDark);
  for (const s of [-1, 1]) bb(s * 3.2 - 1.8, s * 3.2 + 1.8, -0.2, 0.25, -45, -23, '#CFC3A8');
  bb(-5.4, 5.4, 0.25, 0.55, -45, -23, '#D9CDB3');
  const boat = new THREE.Group();
  {
    const m = (col, sx, sy, sz, x, y, z) => { const o = k.mesh(GEO.box, toon(col), boat); o.scale.set(sx, sy, sz); o.position.set(x, y, z); };
    m(C.white, 9, 0.7, 2.2, 0, 0.2, 0);
    m('#2B4FD8', 9.1, 0.18, 2.24, 0, 0.0, 0);
    m(C.glass, 7, 0.7, 1.9, -0.3, 0.9, 0);
    m(C.white, 7.2, 0.08, 2.0, -0.3, 1.28, 0);
    boat.position.set(-60, -0.3, -33);
    root.add(boat);
  }
  // Paris: Haussmann blocks with zinc roofs, Trocadéro across the river, the gilded dome, the white basilica
  const winTex = windowsTex();
  const block = (x, z, w, d, h) => {
    const t = winTex.clone(); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(w / 2.4, h / 3); t.needsUpdate = true;
    const m = slab(x - w / 2, x + w / 2, 0, h, z - d / 2, z + d / 2, toon('#EDE3CF', { map: t }));
    m.castShadow = false;
    B.add('roof4', x, h + 1.1, z, w, 2.2, d, C.zinc);
    for (let i = 0; i < Math.floor(w / 3); i++) B.add('box', x - w / 2 + 1.5 + i * 3, h + 2.2, z, 0.4, 1.2, 0.6, '#C9B9A0');
  };
  const pr = rng(75);
  const camFar = 650;
  for (const s of [-1, 1]) for (let i = 0; i < 9; i++) block(s * (40 + pr() * 4), -10 + i * 13 + pr() * 3, 7 + pr() * 4, 10, 9 + pr() * 4);
  for (let i = 0; i < 26; i++) { const x = -150 + i * 12 + pr() * 4; if (Math.abs(x) < 40) continue; block(x, -60 - pr() * 30, 8 + pr() * 5, 10, 8 + pr() * 6); }
  for (let i = -6; i <= 6; i++) {
    if (Math.abs(i) < 2) continue;
    const a = i * 0.12, x = Math.sin(a) * 60, z = -110 + Math.cos(a) * 30;
    B.add('box', x, 4, z, 10.5, 8, 5, '#EADFC8', [0, -a, 0]);
  }
  for (const s of [-1, 1]) { B.add('box', s * 14, 12, -82, 3.2, 24, 3.2, '#EADFC8'); B.add('roof4', s * 14, 25, -82, 3.6, 2.4, 3.6, C.zinc); }
  B.add('box', 0, 7, -84, 22, 14, 6, '#EADFC8');
  B.add('cyl', 70, 8, -40, 12, 16, 12, '#EADFC8');
  B.add('cyl', 70, 17, -40, 9, 4, 9, '#EADFC8');
  B.add('sph', 70, 20, -40, 9.4, 11, 9.4, C.gold);
  B.add('cyl', 70, 26.5, -40, 0.9, 3, 0.9, C.gold);
  B.add('sph', -130, -14, -200, 120, 50, 90, '#9BC27F');
  B.add('box', -130, 14, -200, 14, 10, 12, C.white);
  B.add('sph', -130, 21, -200, 8, 10, 8, C.white);
  for (const s of [-1, 1]) B.add('sph', -130 + s * 6, 19, -200, 4, 5.5, 4, C.white);
  // the city beyond: districts, parks and boulevards out to the hills, paling into the sky with distance
  {
    const sky = new THREE.Color('#BFDDF2'), tc = new THREE.Color(), cr = rng(208);
    const far = (hex, z) => tc.set(hex).lerp(sky, THREE.MathUtils.clamp((-z - 80) / 300, 0, 0.6)).getHex();
    const pick = a => a[Math.floor(cr() * a.length)];
    const FAC = ['#EDE3CF', '#E6D7BC', '#F2EBDD', '#D9C7A8', '#E9DCC6', '#CDBFA8', '#F4E9D2'];
    const ROOF = [C.zinc, C.zinc, C.zinc, '#7D8A99', '#B5653F', '#5E6B7A'];
    const tree = (x, z, r = 1.6) => {
      B.add('cyl', x, r * 0.6, z, 0.3, r * 1.2, 0.3, far('#5A4636', z));
      B.add('sph', x, r * 1.55, z, r * 1.9, r * 1.7, r * 1.9, far(pick(['#4E8F45', '#3F7A3C', '#6AA352', '#58964A']), z));
    };
    const parks = [[-92, -138, 44, 30], [96, -120, 34, 42], [28, -215, 56, 30], [-42, -282, 60, 26], [170, -200, 40, 36]];
    const inPark = (x, z, m = 4) => parks.some(([px, pz, w, d]) => Math.abs(x - px) < w / 2 + m && Math.abs(z - pz) < d / 2 + m);
    for (const [px, pz, w, d] of parks) {
      bb(px - w / 2, px + w / 2, 0, 0.06, pz - d / 2, pz + d / 2, far('#7DB36A', pz));
      bb(px - w / 2 + 3, px + w / 2 - 3, 0.06, 0.08, pz - 1, pz + 1, far('#E4D9C2', pz));
      for (let i = 0; i < w * d / 60; i++) { const x = px + (cr() - 0.5) * (w - 4), z = pz + (cr() - 0.5) * (d - 4); if (Math.abs(z - pz) > 2) tree(x, z, 1.3 + cr() * 1.2); }
    }
    // the Trocadéro gardens and their long fountain basin
    bb(-32, 32, 0.0, 0.06, -80, -46, far('#7DB36A', -60));
    bb(-6, 6, 0.06, 0.14, -76, -50, C.water);
    bb(-6.6, 6.6, 0.06, 0.1, -76.6, -49.4, far('#E4D9C2', -60));
    for (const sx of [-1, 1]) for (let z = -78; z <= -48; z += 4) { tree(sx * 12, z, 1.4); tree(sx * 24, z, 1.6); }
    // boulevards with plane trees
    for (const z of [-128, -186, -248]) {
      bb(-280, 280, 0, 0.04, z - 2.5, z + 2.5, far('#BDB4A3', z));
      for (let x = -270; x <= 270; x += 9) if (!inPark(x, z, 0)) { tree(x, z - 3.6, 1.2); tree(x + 4.5, z + 3.6, 1.2); }
    }
    // blocks of every height between them, their windows on one shared facade texture
    const facades = [];
    for (let z = -100; z >= -310; z -= 15) for (let x = -270; x <= 270; x += 14) {
      const bx = x + (cr() - 0.5) * 3, bz = z + (cr() - 0.5) * 3;
      if (z > -126 && Math.abs(bx) < 42) continue;
      if (inPark(bx, bz) || Math.hypot(bx + 130, bz + 200) < 34 || [-128, -186, -248].some(r => Math.abs(bz - r) < 8) || cr() < 0.12) continue;
      const w = 7 + cr() * 5, d = 8 + cr() * 4, tall = cr() < 0.15, h = (tall ? 14 : 7) + cr() * (tall ? 10 : 7);
      facades.push([bx, h, bz, w, d, far(pick(FAC), bz)]);
      B.add('box', bx, h * 0.72, bz, w + 0.5, 0.22, d + 0.5, far('#4E5560', bz));
      B.add('box', bx, h + 0.1, bz, w + 0.5, 0.2, d + 0.5, far('#BCA98A', bz));
      B.add('roof4', bx, h + 1.2, bz, w, 2.2, d, far(pick(ROOF), bz));
      if (cr() < 0.5) B.add('box', bx + (cr() - 0.5) * w * 0.6, h + 2.3, bz, 0.5, 1.4, 0.7, far('#B8A58A', bz));
    }
    {
      const t = winTex.clone(); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(4, 4); t.needsUpdate = true;
      const fm2 = new THREE.InstancedMesh(GEO.box, toon('#fff', { map: t }), facades.length), m4 = new THREE.Matrix4();
      facades.forEach(([x, h, z, w, d, c], i) => { fm2.setMatrixAt(i, m4.makeScale(w, h, d).setPosition(x, h / 2, z)); fm2.setColorAt(i, tc.setHex(c)); });
      root.add(fm2);
    }
    // Montparnasse, dark and alone, and the glass towers of the business district far off
    B.add('box', 118, 30, -236, 12, 60, 8, far('#3B3F47', -236));
    B.add('box', 118, 60.3, -236, 12.3, 0.6, 8.3, far('#2A2D33', -236));
    for (let i = 0; i < 9; i++) {
      const x = -230 + i * 9 + (cr() - 0.5) * 4, z = -330 - cr() * 30, h = 30 + cr() * 45, w = 6 + cr() * 5;
      B.add('box', x, h / 2, z, w, h, w * (0.7 + cr() * 0.6), far(pick(['#8FB3CF', '#6F8FAA', '#B7CFE0', '#5D7488']), z));
    }
    for (let i = 0; i < 10; i++) { const x = -300 + i * 65 + cr() * 20; B.add('sph', x, -6, -390, 90 + cr() * 50, 22 + cr() * 14, 40, far(pick(['#9DB7A0', '#A9C1A8', '#93AE98']), -390)); }
  }
  const haze = new THREE.InstancedMesh(GEO.box, new THREE.MeshBasicMaterial({ color: '#fff' }), 60);
  {
    const sr = rng(31), m = new THREE.Matrix4(), c = new THREE.Color();
    for (let i = 0; i < 60; i++) {
      const w = 10 + sr() * 14, h = 8 + sr() * 16, x = -260 + i * 9 + sr() * 4, z = -345 - sr() * 30;
      haze.setMatrixAt(i, m.makeScale(w, h, 8).setPosition(x, h / 2, z));
      haze.setColorAt(i, c.set(['#C3E6FA', '#B4DEF8', '#CDEBFB'][i % 3]));
    }
    root.add(haze);
  }
  const clouds = [];
  {
    const sr = rng(12);
    for (let i = 0; i < 12; i++) {
      const g = new THREE.Group(), n = 3 + Math.floor(sr() * 3);
      for (let j = 0; j < n; j++) {
        const s = new THREE.Mesh(GEO.sph, toon('#FFFFFF')), r = 1.6 + sr() * 1.8;
        s.scale.set(r * 1.4, r, r); s.position.set(j * 1.9 - n, sr() * 0.6, 0);
        g.add(s);
      }
      g.position.set(-70 + sr() * 140, 14 + sr() * 50, -40 - sr() * 15);
      clouds.push(g);
      root.add(g);
    }
  }
  // the beacon's sweep (kept out of the surface bake)
  const sweep = new THREE.Group();
  {
    const mat = new THREE.MeshBasicMaterial({ color: '#FFF3B0', transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    for (const s of [-1, 1]) {
      const c = new THREE.Mesh(new THREE.ConeGeometry(1.2, 16, 16, 1, true), mat);
      c.rotation.z = s * Math.PI / 2; c.position.x = -s * 8.2; c.layers.set(FX_LAYER);
      sweep.add(c);
    }
    sweep.position.set(0, 54.1, 0);
    scene.add(sweep);
    k.extra.push(sweep);
  }

  {
    const gg = new THREE.BufferGeometry();
    gg.setAttribute('position', new THREE.Float32BufferAttribute(gPos, 3));
    gg.setAttribute('color', new THREE.Float32BufferAttribute(gCol, 3));
    gg.computeVertexNormals();
    k.mesh(gg, toon('#fff', { vertexColors: true }), root);
  }
  B.build();
  for (const m of k.movers) m.batch.build();

  // =========================================================
  // LIFE
  // =========================================================
  const perch = [];
  for (const i of [2, 9]) { const y = SR[i]; perch.push([0.6 + i * 0.05, y + 0.11, W(y) + 0.12], [-W(y) * 0.55, y + 0.11, W(y) + 0.12]); }
  for (const i of [5, 16]) { const y = LR[i]; perch.push([-(W(y) + IN(y)) / 2 + 0.3, y + 0.11, W(y) + 0.12], [(W(y) + IN(y)) / 2, y + 0.11, W(y) + 0.12]); }
  flock(k, [...perch, [-2.4, P1 + 0.95, S1 - 0.1], [5.6, P1 + 0.95, S1 - 0.1], [-6.2, P1, S1 + 0.1], [1.6, P2 + 0.95, S2 - 0.1], [-3.2, P2, S2 + 0.1],
    [-1.2, PM + 0.95, SC - 0.06], [0.9, P3, S4 + 0.1], [-0.8, 51.79, S4], [9.6, 1.0, W(1) + 0.25]]);
  drift(k, { count: 40, colors: ['#7FB44B', '#C9A43A', '#9BCB5A'], area: [-14, 14, 0.5, 14], size: 0.1, fall: 0.4, wind: t => 0.1 + gustAt(t) * 0.5 });

  // gusts above the catwalk tug every hold up top; fresh paint drains whoever grips it
  let lastGust = 0;
  k.tickers.push((dt, host, rig) => {
    const g = gustAt(k.time);
    if (host && rig && rig.pos.y > 36 && g > 0.05 && lastGust <= 0.05) k.emit({ type: 'gust', say: 'RAFALE!' });
    lastGust = g;
    for (const h of k.holds) h.strain = (h.wet ? 0.3 : 0) + (h.ay > 36 ? 0.4 * g * sm(36, 60, h.ay) : 0);
  });
  k.onEvent.gust = () => {};
  dropper(k, {
    every: 12,
    spots: () => painters.map(p => [p.g.position.x, p.g.position.y - 0.25, p.g.position.z + 0.05]),
    make: () => {
      const g = new THREE.Group();
      const can = k.mesh(GEO.cyl, toon('#C7CDD5'), g); can.scale.set(0.16, 0.2, 0.16);
      const paint = k.mesh(GEO.cyl, toon(C.wet), g); paint.scale.set(0.168, 0.08, 0.168); paint.position.y = 0.04;
      return g;
    },
    sound: ['whoosh', 1.3],
  });
  const drop = k.onEvent.drop;
  k.onEvent.drop = e => { drop(e); e.say = 'ATTENTION!'; };

  let wind = null, tweetAt = 3;
  const _m = new THREE.Matrix4(), _s = new THREE.Vector3(), _q0 = new THREE.Quaternion();
  k.anim((dt, t, rig) => {
    for (const c of clouds) { c.position.x += dt * 0.5; if (c.position.x > 75) c.position.x = -75; }
    boat.position.x += dt * 1.6; if (boat.position.x > 80) boat.position.x = -80;
    carousel.rotation.y += dt * 0.5;
    sweep.rotation.y = t * 0.9;
    beacon.visible = (t % 1.4) < 0.7;
    flagG.rotation.y = Math.sin(t * (3 + gustAt(t) * 9)) * 0.3 - gustAt(t) * 0.4;
    flag.rotation.x = Math.sin(t * 5) * 0.1;
    for (const p of painters) { p.g.position.y = p.y + Math.sin(t * 0.7 + p.ph) * 0.06; p.g.rotation.z = Math.sin(t * 0.9 + p.ph) * 0.12; }
    for (const s of signs) s.rotation.y = Math.sin(t * 1.3 + s.position.x) * 0.05 * (1 + gustAt(t) * 3);
    // the lift: up the pier, pause, back down
    const cyc = t % 26, u = cyc < 3 ? 0 : cyc < 12 ? sm(3, 12, cyc) : cyc < 16 ? 1 : cyc < 25 ? 1 - sm(16, 25, cyc) : 0;
    elevator.position.copy(elevator.userData.at(1.45 + u * 7.4));
    // sparkle: half a minute dark, five seconds of glitter
    const sp = t % 30;
    spark.visible = sp > 25;
    if (spark.visible) {
      const f = Math.floor(t * 14);
      sparkSpots.forEach((p, i) => {
        const on = Math.sin(i * 12.9898 + f * 78.233) * 43758.5453 % 1;
        _s.setScalar(Math.abs(on) > 0.55 ? 0.09 : 0.0001);
        spark.setMatrixAt(i, _m.compose(p, _q0, _s));
      });
      spark.instanceMatrix.needsUpdate = true;
    }
    const a = audioOut();
    if (!a) return;
    wind ??= makeWind(a.ctx, a.master, 0.3);
    const y = rig ? rig.pos.y : 30;
    wind.update(dt, gustAt(t) * sm(30, 44, y), THREE.MathUtils.clamp((y - 4) / 50, 0, 1), 0);
    if (rig && y < 14 && (tweetAt -= dt) < 0) { tweetAt = 4 + Math.random() * 7; tweet(0.04 * (1 - y / 14)); }
  });
  const dispose = k.dispose;
  k.dispose = () => { wind?.stop(); dispose(); };

  const rungAt = i => RUNG0 + i * 0.42 + 0.02;
  return Object.assign(k, {
    name: 'EIFFEL',
    depthRange: [-3, 12.6],
    camFar,
    checkpoints: [
      { name: 'CHAMP DE MARS', y: 0, grips: [null, null, [-9.35, 0], [-9.8, 0]] },
      { name: '1ST FLOOR', y: P1, grips: [[-0.35, P1 + 0.95], [0.35, P1 + 0.95], [0.3, P1], [-0.3, P1]] },
      { name: '2ND FLOOR', y: P2, grips: [[-0.35, P2 + 0.95], [0.35, P2 + 0.95], [0.3, P2], [-0.3, P2]] },
      { name: 'CATWALK', y: PM, grips: [[-0.35, PM + 0.95], [0.35, PM + 0.95], [0.3, PM], [-0.3, PM]] },
    ],
    title: { grips: [[-0.1, rungAt(10)], [0.1, rungAt(11)], [0.1, rungAt(7)], null] },
    sections: [
      { name: 'CHAMP DE MARS', y: 0 }, { name: 'THE ARCH', y: 4.4 }, { name: '1ST FLOOR', y: 9.0 },
      { name: 'PAINTERS', y: 13.2 }, { name: '2ND FLOOR', y: 20.2 }, { name: 'BROKEN BRACES', y: 25.0 }, { name: 'CATWALK', y: 33.2 },
      { name: 'RAFALES', y: 38.6 }, { name: '3RD FLOOR', y: 49.6 }, { name: 'ANTENNA', y: 54.6 },
    ],
    finish, top: TOP + 1, bounds: [-11, 11],
  });
}
