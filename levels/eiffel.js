import * as THREE from 'three';
import { makeKit, toon, canvasTex, rng, GEO, FONT, tubeGeo, flock, drift, dropper } from '../kit.js';
import { block, turned, moulding, plate, foliage, tuft, join, paint, crease, scatter, paintMat, fbm, place } from '../shape.js';
import { audioOut, tweet } from '../audio.js';
import { makeWind } from '../wind.js';
import { FX_LAYER } from '../post.js';

const C = {
  ironLo: '#7A4430', ironHi: '#AC7E5C', rust: '#C2572A', wet: '#E08A2C', deck: '#B39A7C', mist: '#A3B4CE',
  stoneDark: '#AE9D7C', gold: '#E9B43C', cream: '#EADFC6', ink: '#1C1C1C',
  gravel: '#DCC596', bark: '#75543F',
  zinc: '#7C8BA3', slate: '#5F6E88', water: '#4F9FD0', red: '#DE3527', blue: '#2B4FD8', white: '#FFFFFF',
  sky: '#9FD8F6', haze: '#CBE8F5', lamp: '#2F4A3A', yellow: '#FFD23F',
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
const sm = (a, b, v) => THREE.MathUtils.smoothstep(v, a, b), clamp = THREE.MathUtils.clamp;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// the savants engraved under the first-floor balcony, on the side facing the climber
const NAMES = ['SEGUIN', 'LALANDE', 'TRESCA', 'PONCELET', 'BRESSE', 'LAGRANGE', 'BELANGER', 'CUVIER', 'LAPLACE', 'DULONG', 'CHASLES', 'LAVOISIER', 'AMPERE', 'CHEVREUL', 'FLACHAT', 'NAVIER', 'LEGENDRE', 'CHAPTAL'];

// ---------- painted textures ----------
// Strips of painted iron, 2 m long: rivets, lacing and wear are paint, so the ink stays on the silhouettes.
const STRIP = { plate: [0, 160], lace: [180, 276], strut: [296, 400], web: [416, 448], plain: [470, 512] };
const ironTex = () => canvasTex(1024, 512, (g, Wd, H) => {
  const r = rng(330), grey = v => { const c = Math.round(v * 255); return `rgb(${c},${c},${c})`; };
  const rivet = (x, y, s) => { g.fillStyle = 'rgba(30,8,0,0.5)'; g.beginPath(); g.arc(x + 1.5, y + 3, s, 0, 7); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, s * 0.86, 0, 7); g.fill(); };
  const blot = (y, h, n) => { for (let i = 0; i < n; i++) { const x = r() * Wd, w = 40 + r() * 130, q = h * (0.2 + r() * 0.35), cy = y + r() * h; g.fillStyle = r() < 0.6 ? 'rgba(70,20,0,0.13)' : 'rgba(255,255,255,0.2)'; g.beginPath(); for (let k = 0; k < 9; k++) { const a = k / 9 * 6.283, m = 0.7 + r() * 0.5; g.lineTo(x + Math.cos(a) * w / 2 * m, cy + Math.sin(a) * q / 2 * m); } g.fill(); } };
  const base = (y, h, v) => { g.fillStyle = grey(v); g.fillRect(0, y - 8, Wd, h + 16); };
  g.fillStyle = '#fff'; g.fillRect(0, 0, Wd, H);
  const clip = (y, h, fn) => { g.save(); g.beginPath(); g.rect(0, y - 8, Wd, h + 16); g.clip(); fn(); g.restore(); };
  clip(0, 160, () => {
    base(0, 160, 0.86); blot(0, 160, 16);
    g.fillStyle = 'rgba(255,255,255,0.32)'; g.fillRect(0, 0, Wd, 34); g.fillRect(0, 126, Wd, 34);
    g.fillStyle = 'rgba(40,10,0,0.28)'; g.fillRect(0, 34, Wd, 5); g.fillRect(0, 121, Wd, 5);
    for (let x = 32; x < Wd; x += 64) for (const y of [18, 142]) rivet(x, y, 9);
    for (const x of [512]) { g.fillStyle = 'rgba(40,10,0,0.5)'; g.fillRect(x - 2, 0, 4, 160); for (const d of [-22, 22]) for (const y of [56, 80, 104]) rivet(x + d, y, 7); }
  });
  clip(180, 96, () => {
    base(180, 96, 0.6);
    for (const [c, w, o] of [['rgba(40,10,0,0.4)', 15, 5], ['#D9D9D9', 13, 0]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); for (let i = -1; i < 9; i++) { g.moveTo(i * 128 - 6, 188 + o); g.lineTo(i * 128 + 134, 268 + o); g.moveTo(i * 128 - 6, 268 + o); g.lineTo(i * 128 + 134, 188 + o); } g.stroke(); }
    g.fillStyle = grey(0.92); g.fillRect(0, 172, Wd, 27); g.fillRect(0, 257, Wd, 27);
    g.fillStyle = 'rgba(40,10,0,0.35)'; g.fillRect(0, 199, Wd, 4);
    for (let x = 0; x <= Wd; x += 128) for (const y of [190, 267]) rivet(x, y, 7);
    for (let x = 64; x < Wd; x += 128) rivet(x, 228, 7);
  });
  clip(296, 104, () => {
    base(296, 104, 0.88); blot(296, 104, 12);
    for (let x = 32; x < Wd; x += 64) for (const y of [318, 378]) rivet(x, y, 8);
  });
  clip(416, 32, () => { base(416, 32, 0.88); blot(416, 32, 14); });
}, [1, 1]);
const nameTex = names => canvasTex(4096, 296, (g, Wd, H) => {
  const cell = Wd / names.length, fs = 128, gold = g.createLinearGradient(0, H / 2 - fs / 2, 0, H / 2 + fs / 2);
  gold.addColorStop(0, '#FBE6A0'); gold.addColorStop(0.5, '#DDA93C'); gold.addColorStop(1, '#94661D');
  g.fillStyle = '#8A5138'; g.fillRect(0, 0, Wd, H);
  g.font = `600 ${fs}px "Bodoni 72", Didot, "Playfair Display", Baskerville, "Times New Roman", serif`;
  g.letterSpacing = '12px'; g.textAlign = 'center'; g.textBaseline = 'middle';
  names.forEach((nm, i) => {
    const x = i * cell;
    g.fillStyle = '#4A2618'; g.fillRect(x + 34, 34, cell - 68, H - 68);
    g.fillStyle = '#5E3322'; g.fillRect(x + 42, 50, cell - 76, H - 84);
    g.strokeStyle = '#B9805A'; g.lineWidth = 5; g.strokeRect(x + 34, 34, cell - 68, H - 68);
    g.fillStyle = '#24110A'; g.fillText(nm, x + cell / 2 + 5, H / 2 + 13, cell - 110);
    g.fillStyle = gold; g.fillText(nm, x + cell / 2, H / 2 + 7, cell - 110);
  });
});
const textTex = (w, h, bg, fg, text, size, o = {}) => canvasTex(w, h, (g, Wd, H) => {
  g.fillStyle = bg; g.fillRect(0, 0, Wd, H);
  if (o.border) { g.strokeStyle = o.border; g.lineWidth = 8; g.strokeRect(10, 10, Wd - 20, H - 20); }
  g.fillStyle = fg; g.font = o.font ?? `${size}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  text.split('\n').forEach((s, i, a) => g.fillText(s, Wd / 2, H / 2 + 3 + (i - (a.length - 1) / 2) * size * 1.12, Wd - 40));
});
const dangerTex = () => canvasTex(128, 128, (g, Wd, H) => {
  g.fillStyle = C.yellow; g.fillRect(0, 0, Wd, H);
  g.fillStyle = C.ink;
  for (let i = -6; i < 8; i++) { g.beginPath(); g.moveTo(i * 32, 0); g.lineTo(i * 32 + 16, 0); g.lineTo(i * 32 + 16 + H, H); g.lineTo(i * 32 + H, H); g.fill(); }
  g.fillStyle = C.yellow; g.fillRect(8, 36, Wd - 16, 56);
  g.fillStyle = C.ink; g.font = `24px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('DANGER', Wd / 2, 65, 100);
});
// a café window seen from outside: warm room, lamps, people at tables, sky sliding over the glass
const cafeTex = (panes, seed) => canvasTex(1024, 288, (g, Wd, H) => {
  const r = rng(seed), lg = g.createLinearGradient(0, 0, 0, H);
  lg.addColorStop(0, '#5C89A8'); lg.addColorStop(0.55, '#86AFC0'); lg.addColorStop(1, '#C9A56C');
  g.fillStyle = lg; g.fillRect(0, 0, Wd, H);
  for (let i = 0; i < panes; i++) {
    const x = (i + 0.5) * Wd / panes;
    g.fillStyle = '#FFE7A3'; g.beginPath(); g.arc(x, 62, 15, 0, 7); g.fill();
    g.fillStyle = '#35526A'; g.fillRect(x - 2, 0, 4, 48);
    if (r() < 0.75) { const hx = x + (r() - 0.5) * 40, hy = 158 + r() * 14; g.fillStyle = '#3F5468'; g.beginPath(); g.arc(hx, hy, 19, 0, 7); g.fill(); g.beginPath(); g.ellipse(hx, hy + 78, 40, 62, 0, 0, 7); g.fill(); if (r() < 0.5) { g.beginPath(); g.ellipse(hx, hy - 15, 26, 9, -0.15, 0, 7); g.fill(); } }
    g.fillStyle = '#F4E7CC'; g.fillRect(x - 40, 236, 80, 8);
  }
  g.fillStyle = 'rgba(255,255,255,0.2)';
  for (const x of [0.05, 0.3, 0.62, 0.88]) { const a = x * Wd; g.beginPath(); g.moveTo(a + 100, 0); g.lineTo(a + 170, 0); g.lineTo(a + 40, H); g.lineTo(a - 30, H); g.fill(); }
});
// Eiffel's study at the top: the engineer with his beard on the left, Edison calling on the right
const studyTex = who => canvasTex(256, 448, (g, Wd, H) => {
  const el = (c, x, y, a, b, r = 0) => { g.fillStyle = c; g.beginPath(); g.ellipse(x, y, a, b, r, 0, 7); g.fill(); };
  g.fillStyle = '#F6C770'; g.fillRect(0, 0, Wd, H); el('#FFE9A6', 128, 60, 120, 110); el('#FFF9DC', 128, 40, 30, 24);
  g.fillStyle = '#C98B4E'; for (let i = 0; i < 4; i++) g.fillRect(i * 74, 130, 6, H);
  el(who ? '#4B4A5E' : '#3C3431', 128, 440, 104, 150); el('#F3ECDC', 128, 318, 26, 34); el('#E3A57A', 128, 236, 46, 60);
  el(who ? '#D9D5CC' : '#8D8378', 128, 192, 52, 28); if (!who) el('#9A9086', 128, 284, 34, 36); g.fillStyle = '#2A211E'; g.fillRect(104, 230, 12, 8); g.fillRect(140, 230, 12, 8); if (who) { g.fillStyle = '#B23A30'; g.fillRect(104, 306, 48, 14); }
  g.fillStyle = '#EADFC6'; g.fillRect(122, 0, 12, H); g.fillRect(0, 150, Wd, 10);
});
const gravelTex = () => canvasTex(512, 512, (g, Wd, H) => {
  const r = rng(5);
  g.fillStyle = '#fff'; g.fillRect(0, 0, Wd, H);
  for (let i = 0; i < 26; i++) { const x = r() * Wd, y = r() * H; g.fillStyle = i % 2 ? 'rgba(150,110,50,0.13)' : 'rgba(255,255,255,0.3)'; for (const ox of [0, -Wd]) for (const oy of [0, -H]) { g.beginPath(); g.ellipse(x + ox + 30, y + oy + 30, 30 + (i * 37) % 50, 14 + (i * 17) % 20, 0, 0, 7); g.fill(); } }
  for (let i = 0; i < 240; i++) { g.fillStyle = r() < 0.5 ? 'rgba(120,85,40,0.35)' : '#fff'; g.beginPath(); g.ellipse(r() * Wd, r() * H, 3 + r() * 4, 2 + r() * 2, 0, 0, 7); g.fill(); }
});
const waterTex = () => canvasTex(512, 256, (g, Wd, H) => {
  const r = rng(44);
  g.fillStyle = '#E4F2FA'; g.fillRect(0, 0, Wd, H);
  for (let i = 0; i < 46; i++) { const x = r() * Wd, y = r() * H, w = 24 + r() * 80; g.fillStyle = i % 3 ? 'rgba(20,90,150,0.24)' : '#FFFFFF'; for (const o of [0, -Wd]) { g.beginPath(); g.ellipse(x + o + w / 2, y, w / 2, 2 + r() * 2.5, 0, 0, 7); g.fill(); } }
});
// four bays by four storeys of a Haussmann front
const facadeTex = () => canvasTex(512, 512, (g, Wd, H) => {
  g.fillStyle = '#fff'; g.fillRect(0, 0, Wd, H);
  for (let f = 0; f < 4; f++) {
    const y = f * 128;
    for (let b = 0; b < 4; b++) {
      const x = b * 128 + 40;
      g.fillStyle = '#6F7F96'; g.fillRect(x, y + 26, 48, 78);
      g.fillStyle = '#9FB2C6'; g.fillRect(x, y + 26, 48, 22);
      g.fillStyle = '#fff'; g.fillRect(x + 22, y + 26, 4, 78);
      g.fillStyle = '#D8CDB8'; g.fillRect(x - 6, y + 18, 60, 8);
      if (f !== 1) { g.fillStyle = '#5A6070'; g.fillRect(x - 8, y + 88, 64, 6); }
    }
    g.fillStyle = f === 1 ? '#5A6070' : '#D3C7AF'; g.fillRect(0, y + 108, Wd, f === 1 ? 14 : 7);
  }
}, [1, 1]);

// ---------- shapes of this level ----------
const circle = (r, n = 18, cx = 0, cy = 0) => Array.from({ length: n }, (_, i) => [cx + Math.cos(i / n * 6.2832) * r, cy + Math.sin(i / n * 6.2832) * r]);
const flat = (outline, thick, holes = []) => plate(outline, thick, { bevel: 0, holes });
// a face with its back but no edges: joint plates lie on the iron and must not draw a second line round themselves
const sheet = (outline, thick) => { const s = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y))); return join([new THREE.ShapeGeometry(s).translate(0, 0, thick / 2), new THREE.ShapeGeometry(s).scale(1, 1, -1).translate(0, 0, -thick / 2)].map((g, i) => { if (i) g.index.array.reverse(); return g; })); };
const tint = (g, c) => paint(g, () => c);
// one flat colour per triangle, so stripes keep a hard edge
const stripes = (g, fn) => {
  const o = g.index ? g.toNonIndexed() : g, p = o.attributes.position, a = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i += 3) { c.set(fn((p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3, (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3, (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3)); for (let j = 0; j < 3; j++) c.toArray(a, (i + j) * 3); }
  return o.setAttribute('color', new THREE.BufferAttribute(a, 3));
};
const slice = (n, off = 0) => (x, z) => Math.floor((Math.atan2(z, x) / 6.28319 + 1) * n + off) % 2;
const tone = v => new THREE.Color(v, v, v);
// rivet heads: a light disc over a dark one, too thin to be inked
const rivets = (pts, z, r = 0.02) => {
  const one = (x, y, zz, s, v) => tint(new THREE.CircleGeometry(s, 7).translate(x, y, zz), tone(v));
  return join(pts.flatMap(([x, y]) => [one(x + 0.004, y - 0.008, z + 0.002, r, 0.45), one(x, y, z + 0.005, r * 0.86, 1.4)]));
};
// joint plate: x runs along the strut, y along the column
const nodePlate = (() => {
  const q = [];
  for (const s of [-1, 1]) { const c = [[-0.17, 0.5], [0.12, 0.5], [0.17, 0.44], [0.2, 0.3], [0.28, 0.2], [0.42, 0.145], [0.52, 0.125], [0.55, 0.09]].map(([x, y]) => [x, y * s]); q.push(...(s < 0 ? c : c.reverse())); }
  return join([sheet(q, 0.03), rivets([[-0.1, -0.42], [0.08, -0.42], [-0.1, 0.42], [0.08, 0.42], [-0.1, -0.22], [-0.1, 0.22], [0.12, -0.24], [0.12, 0.24], [0.3, 0.07], [0.3, -0.07], [0.45, 0.06], [0.45, -0.06], [-0.1, 0], [0.08, 0]], 0.015)]);
})();
const tornEnd = flat([[-0.02, -0.095], [0.08, -0.095], [0.05, -0.05], [0.11, -0.03], [0.07, 0.01], [0.14, 0.05], [0.09, 0.095], [-0.02, 0.095]], 0.07);
// where two braces cross: x along one, y along the other
const crossPlate = (() => {
  const q = [[0.3, -0.09], [0.3, 0.09], [0.17, 0.12], [0.12, 0.17], [0.09, 0.3]], turn = ([x, y], k) => k ? turn([-y, x], k - 1) : [x, y];
  return join([sheet([0, 1, 2, 3].flatMap(k => q.map(p => turn(p, k))), 0.028), rivets([0, 1, 2, 3].flatMap(k => [[0.23, 0.045], [0.23, -0.045], [0.1, 0.1]].map(p => turn(p, k))), 0.014)]);
})();
// the wrought lace of the arches: a ring holding a four-leaf rosette
const laceCell = (() => {
  const leaf = Array.from({ length: 32 }, (_, i) => { const a = i / 32 * 6.2832, r = 0.115 + 0.055 * Math.cos(a * 4); return [Math.cos(a) * r, Math.sin(a) * r]; });
  return join([flat(circle(0.27, 22), 0.07, [circle(0.215, 22)]), flat(leaf, 0.05, [circle(0.052, 10)]), ...[0, 1, 2, 3].map(k => place(flat([[0.15, -0.018], [0.23, -0.022], [0.23, 0.022], [0.15, 0.018]], 0.05), 0, 0, 0, { rz: k * 1.5708 }))]);
})();
// spandrel medallion, radius 0.5
const medallion = (() => {
  const petal = [[0.13, -0.03], [0.22, -0.075], [0.32, -0.06], [0.42, -0.018], [0.42, 0.018], [0.32, 0.06], [0.22, 0.075], [0.13, 0.03]];
  return join([plate(circle(0.5, 30), 0.12, { bevel: 0.015, holes: [circle(0.4, 30)] }), turned([[0, 0], [0.15, 0], [0.15, 0.05], [0.1, 0.09], [0, 0.11]], 14).rotateX(Math.PI / 2), ...Array.from({ length: 8 }, (_, k) => place(flat(petal, 0.07), 0, 0, 0, { rz: k * Math.PI / 4 }))]);
})();
// one bay of the gallery under a floor: an arch on slim pillars, 1 wide and 1 high, thickness 1
const archBay = (() => {
  const h = [[0.86, 0.04], [0.86, 0.52]]; for (let i = 1; i < 9; i++) { const a = i / 9 * Math.PI; h.push([0.5 + Math.cos(a) * 0.36, 0.52 + Math.sin(a) * 0.36]); } h.push([0.14, 0.52], [0.14, 0.04]);
  return flat([[0, 0], [1, 0], [1, 1], [0, 1]], 1, [h]).translate(-0.5, 0, 0);
})();
// scrolled bracket seen from the side: grows from the wall (z = 0) to 1 out at the top, 1 high, 1 wide
const consoleGeo = flat([[0, 0], [0.12, 0.02], [0.3, 0.12], [0.34, 0.3], [0.42, 0.48], [0.62, 0.6], [0.88, 0.68], [1, 0.8], [1, 1], [0, 1]], 1).rotateY(-Math.PI / 2);
// what is bolted to a closed web, top edge at y = 0: a cast lug for hands, a sawn-off beam end for feet
const lugGeo = join([
  tint(sheet([[-0.15, -0.36], [0.15, -0.36], [0.2, -0.28], [0.2, 0.03], [0.15, 0.1], [-0.15, 0.1], [-0.2, 0.03], [-0.2, -0.28]], 0.03), '#D9C4B4'),
  tint(block(0.34, 0.075, 0.17, { bevel: 0.022 }).translate(0, -0.037, 0.085), '#FFE2B0'),
  ...[-0.1, 0.1].map(x => place(flat([[0, 0], [0.15, 0], [0.13, -0.05], [0.03, -0.22], [0, -0.25]], 0.035).rotateY(-Math.PI / 2), x, -0.06, 0.01)),
  rivets([[-0.15, -0.27], [0.15, -0.27], [0, -0.3], [-0.15, 0.05], [0.15, 0.05]], 0.017, 0.022),
]);
const stubGeo = join([
  tint(sheet([[-0.2, -0.29], [0.2, -0.29], [0.2, 0.06], [-0.2, 0.06]], 0.03), '#D9C4B4'), rivets([[-0.16, -0.25], [0.16, -0.25], [-0.16, 0.02], [0.16, 0.02]], 0.017, 0.02),
  tint(flat([[-0.14, 0], [-0.14, -0.05], [-0.025, -0.06], [-0.025, -0.17], [-0.14, -0.18], [-0.14, -0.23], [0.14, -0.23], [0.14, -0.18], [0.025, -0.17], [0.025, -0.06], [0.14, -0.05], [0.14, 0]].reverse(), 0.22).translate(0, 0, 0.11), '#FFE2B0'),
]);
const lampGeo = join([
  tint(turned([[0.13, 0], [0.13, 0.05], [0.08, 0.09], [0.07, 0.2], [0.09, 0.23], [0.045, 0.3], [0.035, 1.55], [0.06, 1.6], [0.035, 1.65], [0.09, 1.74], [0.1, 1.77]], 12), C.lamp),
  tint(turned([[0.08, 1.77], [0.15, 1.86], [0.17, 1.98], [0.13, 2.09], [0.06, 2.13]], 14), '#FFE9A8'),
  tint(turned([[0.16, 2.1], [0.1, 2.17], [0.03, 2.2], [0.03, 2.26], [0, 2.3]], 12), C.lamp)]);
// people: about 1.55 tall, facing +z
const person = ({ coat = C.blue, legs = '#2D3142', skin = '#E9B48C', hair = '#4A2E22', hat = null, long = false, armUp = 0 } = {}) => {
  const limb = (pts, r0, r1, c) => tint(tubeGeo(pts.map(p => V(...p)), [r0, r1], { seg: 8 }), c), out = [];
  for (const s of [-1, 1]) {
    out.push(limb([[s * 0.08, 0.72, 0], [s * 0.09, 0.4, 0.02], [s * 0.1, 0.06, 0]], 0.085, 0.055, legs), tint(place(GEO.sph, s * 0.1, 0.045, 0.05, { sx: 0.12, sy: 0.1, sz: 0.24 }), '#33241E'));
    const up = s > 0 ? armUp : 0;
    out.push(limb([[s * 0.17, 1.12, 0], [s * 0.27, 0.92 + up * 0.25, 0.05 + up * 0.08], [s * 0.25, 0.72 + up * 0.62, 0.14 + up * 0.16]], 0.065, 0.045, coat), tint(place(GEO.sph, s * 0.25, 0.68 + up * 0.7, 0.16 + up * 0.18, { s: 0.095 }), skin));
  }
  out.push(tint(turned([[0, long ? 0.42 : 0.6], [long ? 0.24 : 0.17, long ? 0.42 : 0.6], [0.15, 0.82], [0.18, 1.05], [0.15, 1.16], [0.06, 1.2], [0.05, 1.26], [0, 1.26]], 14).scale(1, 1, 0.72), coat));
  out.push(tint(place(GEO.sph, 0, 1.38, 0.01, { sx: 0.24, sy: 0.28, sz: 0.25 }), skin), tint(place(GEO.sph, 0, 1.42, -0.035, { sx: 0.27, sy: 0.27, sz: 0.25 }), hair), tint(place(GEO.sph, 0, 1.37, 0.135, { s: 0.045 }), skin));
  if (hat === 'beret') out.push(tint(turned([[0.1, 1.49], [0.17, 1.52], [0.16, 1.57], [0.05, 1.59], [0.015, 1.59], [0.01, 1.63], [0, 1.63]], 14).rotateZ(0.12).translate(0.17, 0, 0), '#C2322B'));
  if (hat === 'straw') out.push(tint(turned([[0.22, 1.49], [0.22, 1.505], [0.125, 1.51], [0.12, 1.6], [0, 1.61]], 16), '#F0D48A'), tint(turned([[0.127, 1.515], [0.126, 1.545]], 16), C.red));
  if (hat === 'cap') out.push(tint(turned([[0.15, 1.47], [0.15, 1.52], [0.1, 1.57], [0, 1.58]], 14), '#F3EFE3'), tint(place(GEO.sph, 0, 1.485, 0.12, { sx: 0.2, sy: 0.03, sz: 0.18 }), '#F3EFE3'));
  return join(out);
};
// a zinc-roofed Paris block with dormers and rows of chimney pots
const house = (seed, w, d, h) => {
  const r = rng(seed * 97 + 3), P = [], U = [], K = [], c = new THREE.Color();
  const quad = (a, b, e, f, col, uv = [[0, 0.99], [0, 0.99], [0, 0.99], [0, 0.99]]) => { c.set(col); const q = [a, b, e, f]; for (const i of [0, 1, 2, 0, 2, 3]) { P.push(...q[i]); U.push(...uv[i]); K.push(c.r, c.g, c.b); } };
  const ring = (w1, d1, y1, w2, d2, y2, col, win, x = 0, z = 0) => {
    const o = (a, b, y) => [[-a, y, b], [a, y, b], [a, y, -b], [-a, y, -b]].map(p => [p[0] + x, p[1], p[2] + z]), A = o(w1 / 2, d1 / 2, y1), B = o(w2 / 2, d2 / 2, y2);
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4, L = Math.round((i % 2 ? d1 : w1) / 1.1) / 4; quad(A[i], A[j], B[j], B[i], col, win ? [[0, y1 / 5.6], [L, y1 / 5.6], [L, y2 / 5.6], [0, y2 / 5.6]] : undefined); }
    return B;
  };
  const box = (x, z, w1, d1, y1, y2, col) => quad(...ring(w1, d1, y1, w1, d1, y2, col, false, x, z), col);
  ring(w, d, 0, w, d, h, '#fff', true);
  box(0, 0, w + 0.45, d + 0.45, h - 0.12, h + 0.16, '#E9DDC5');
  ring(w + 0.1, d + 0.1, h + 0.16, w - 1.3, d - 1.3, h + 1.75, C.slate);
  quad(...ring(w - 1.1, d - 1.1, h + 1.75, w - 4, d - 4, h + 2.25, C.zinc), C.zinc);
  for (const s of [-1, 1]) for (let i = 0, n = Math.round(w / 2.2); i < n; i++) { const x = (i + 0.5) / n * w - w / 2; box(x, s * (d / 2 - 0.5), 0.85, 0.8, h + 0.3, h + 1.35, '#E9DDC5'); quad([x - 0.27, h + 0.42, s * (d / 2 - 0.08)], [x + 0.27, h + 0.42, s * (d / 2 - 0.08)], [x + 0.27, h + 1.2, s * (d / 2 - 0.08)], [x - 0.27, h + 1.2, s * (d / 2 - 0.08)], '#5F6F86'); }
  for (let i = 0; i < 3; i++) { const x = (i - 1) * w * 0.36 + (r() - 0.5), z = (r() - 0.5) * d * 0.4; box(x, z, 0.55, 2.2, h + 1.4, h + 3, '#D9C09A'); for (const k of [-0.7, 0, 0.7]) box(x, z + k, 0.24, 0.24, h + 3, h + 3.45, '#C9683F'); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(K, 3));
  g.computeVertexNormals();
  return g;
};
const farTree = (seed, cols) => {
  const g = new THREE.IcosahedronGeometry(0.5, 2), p = g.attributes.position, v = V(), C2 = cols.map(c => new THREE.Color(c));
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); v.multiplyScalar(1 + 0.55 * fbm(v.x * 3 + seed * 7, v.y * 3, v.z * 3)); p.setXYZ(i, v.x, v.y * 0.9 + 0.75, v.z); }
  return join([paint(crease(g, 1.3), (x, y) => C2[y > 0.86 ? 2 : y > 0.62 ? 1 : 0]), tint(new THREE.CylinderGeometry(0.05, 0.07, 0.5, 6).translate(0, 0.2, 0), C.bark)]);
};
const nearTree = (seed, cols) => {
  const r = rng(seed), H = 2.5 + r() * 0.5, crown = foliage(seed, { leaves: 70, size: 0.2, colors: cols, lobes: 7 }), out = [paint(tubeGeo([V(0, 0, 0), V(0.05, H * 0.5, 0), V(-0.04, H, 0.03)], [0.2, 0.12], { seg: 9, noise: 0.15, rand: r }), (x, y, z) => fbm(x * 5, y * 3, z * 5) > 0.05 ? '#A98F6D' : C.bark)];
  for (let i = 0; i < 4; i++) {
    const a = i * 1.571 + r() * 0.6, q = V(Math.cos(a) * (0.75 + r() * 0.3), H + 0.75 + r() * 0.6, Math.sin(a) * 0.8);
    out.push(tint(tubeGeo([V(-0.02, H - 0.35, 0), V(q.x * 0.45, H + 0.25, q.z * 0.45), q], [0.1, 0.05], { seg: 6 }), C.bark), place(crown, q.x, q.y + 0.35, q.z, { s: 1.75 + r() * 0.35, ry: r() * 6 }));
  }
  out.push(place(crown, 0, H + 1.9, 0, { s: 1.9, ry: 1 }));
  return join(out);
};
// a merry-go-round horse at full gallop, about 1.2 long, facing +x
const HORSE = plate([[-0.62, 0.1], [-0.72, 0.02], [-0.66, -0.02], [-0.5, 0.12], [-0.42, 0.34], [-0.2, 0.4], [0.18, 0.38], [0.34, 0.3], [0.52, 0.12], [0.7, 0.14], [0.72, 0.2], [0.58, 0.22], [0.46, 0.44], [0.46, 0.66], [0.52, 0.9], [0.62, 0.86], [0.74, 0.8], [0.8, 0.86], [0.7, 1.02], [0.58, 1.14], [0.55, 1.24], [0.49, 1.13], [0.36, 1.1], [0.22, 0.86], [0.1, 0.8], [-0.24, 0.78], [-0.44, 0.8], [-0.62, 0.7], [-0.82, 0.36], [-0.74, 0.36], [-0.58, 0.52], [-0.56, 0.36]], 0.26, { bevel: 0.07, angle: 0.9 });
const GREENS = ['#3C8443', '#5BAA4B', '#8CCB57'], PINKS = ['#D9708F', '#F39DB4', '#FFD0DA'];

// ---------- the workshop: painted pieces collected into one mesh per height band ----------
const _d = V(), _x = V(), _y = V(), _z = V(), _p = V(), _m = new THREE.Matrix4(), _n3 = new THREE.Matrix3(), _c = new THREE.Color(), _e = new THREE.Euler();
const basis = (d, n) => { // columns: along the piece, across it, out of the face
  _z.copy(n).addScaledVector(d, -n.dot(d)).normalize();
  _y.crossVectors(_z, d);
};
class Shop {
  constructor(mat, band = 13) { this.mat = mat; this.band = band; this.parts = new Map(); this.r = rng(9); }
  at(y) { const k = Math.floor(y / this.band); return this.parts.get(k) ?? this.parts.set(k, { p: [], n: [], u: [], c: [], i: [] }).get(k); }
  quad(o, ax, ay, az, nx, ny, nz, wx, wy, wz, hx, hy, hz, u0, u1, v0, v1) { // corner, normal, two edges
    const b = o.p.length / 3;
    o.p.push(ax, ay, az, ax + wx, ay + wy, az + wz, ax + wx + hx, ay + wy + hy, az + wz + hz, ax + hx, ay + hy, az + hz);
    o.u.push(u0, v0, u1, v0, u1, v1, u0, v1);
    for (let k = 0; k < 4; k++) { o.n.push(nx, ny, nz); o.c.push(_c.r, _c.g, _c.b); }
    o.i.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  // a closed bar from a to b: w across the face, t out of it (n), its front painted with a strip
  bar(a, b, w, t, n, color, { strip = 'web', ext = 0, back = true } = {}) {
    _d.subVectors(b, a); const L = _d.length(); if (L < 1e-4) return;
    _d.divideScalar(L); basis(_d, n);
    const o = this.at((a.y + b.y) / 2), l = L + ext, s = STRIP[strip], v1 = 1 - s[0] / 512, v0 = 1 - s[1] / 512, vm = 1 - 491 / 512, u = this.r(), D = _d, Y = _y, Z = _z;
    _c.set(color); if (strip !== 'plain') _c.multiplyScalar(1.13 + this.r() * 0.08);
    const P = (i, j, k) => _p.addVectors(a, b).multiplyScalar(0.5).addScaledVector(D, i * l / 2).addScaledVector(Y, j * w / 2).addScaledVector(Z, k * t / 2);
    const f = (i, j, k, N, s1, A, la, s2, B, lb, uv) => { P(i, j, k); this.quad(o, _p.x, _p.y, _p.z, N.x * s1, N.y * s1, N.z * s1, A.x * la, A.y * la, A.z * la, B.x * lb * s2, B.y * lb * s2, B.z * lb * s2, ...(uv ? [u, u + l / 2, v0, v1] : [u, u + 0.01, vm, vm])); };
    f(-1, -1, 1, Z, 1, D, l, 1, Y, w, true);
    f(-1, 1, 1, Y, 1, D, l, -1, Z, t); f(-1, -1, -1, Y, -1, D, l, 1, Z, t);
    f(1, -1, 1, D, 1, Z, -t, 1, Y, w); f(-1, -1, -1, D, -1, Z, t, 1, Y, w);
    if (back) f(1, -1, -1, Z, -1, D, -l, 1, Y, w);
  }
  box(x1, x2, y1, y2, z1, z2, color, o) { this.bar(V(x1, (y1 + y2) / 2, (z1 + z2) / 2), V(x2, (y1 + y2) / 2, (z1 + z2) / 2), y2 - y1, z2 - z1, V(0, 0, 1), color, { strip: 'plain', back: true, ...o }); }
  geo(g, m, color = '#fff', keepUv = false) {
    const p = g.attributes.position, n = g.attributes.normal, k = g.attributes.color, uv = g.attributes.uv, o = this.at(m.elements[13]), b = o.p.length / 3, flip = m.determinant() < 0;
    _n3.getNormalMatrix(m); _c.set(color);
    for (let i = 0; i < p.count; i++) {
      _p.fromBufferAttribute(p, i).applyMatrix4(m); o.p.push(_p.x, _p.y, _p.z);
      _p.fromBufferAttribute(n, i).applyMatrix3(_n3).normalize(); o.n.push(_p.x, _p.y, _p.z);
      o.c.push(_c.r * (k ? k.getX(i) : 1), _c.g * (k ? k.getY(i) : 1), _c.b * (k ? k.getZ(i) : 1));
      keepUv ? o.u.push(uv.getX(i), uv.getY(i)) : o.u.push(0.5, 1 - 491 / 512);
    }
    const ix = g.index?.array, N = ix ? ix.length : p.count;
    for (let i = 0; i < N; i += 3) { const q = j => b + (ix ? ix[i + j] : i + j); o.i.push(q(0), q(flip ? 2 : 1), q(flip ? 1 : 2)); }
  }
  put(g, x, y, z, color, { s = 1, sx = s, sy = s, sz = s, rx = 0, ry = 0, rz = 0 } = {}) {
    this.geo(g, _m.compose(_x.set(x, y, z), new THREE.Quaternion().setFromEuler(_e.set(rx, ry, rz)), _y.set(sx, sy, sz)), color);
  }
  build(parent, { shadow = true, prop = false, receive = true } = {}) {
    const out = [];
    for (const o of this.parts.values()) {
      const g = new THREE.BufferGeometry();
      for (const [k, a, s] of [['position', o.p, 3], ['normal', o.n, 3], ['uv', o.u, 2], ['color', o.c, 3]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, s));
      g.setIndex(o.i);
      const m = new THREE.Mesh(g, this.mat);
      m.castShadow = shadow; m.receiveShadow = receive; m.userData.prop = prop;
      parent.add(m); out.push(m);
    }
    this.parts.clear();
    return out;
  }
}

export function build(scene) {
  const k = makeKit(scene, { sky: C.sky });
  const { B, root } = k;
  const rand = rng(1889);
  const ironMat = paintMat({ map: ironTex() });
  const F = new Shop(ironMat);                       // the face being climbed, and everything near it
  const K = new Shop(ironMat, 20);                   // the iron behind it: plain members, paler with every plane
  const cLo = new THREE.Color(C.ironLo), cHi = new THREE.Color(C.ironHi), mist = new THREE.Color(C.mist), _i = new THREE.Color();
  const iron = (y, l = 0) => _i.lerpColors(cLo, cHi, clamp(y / 58, 0, 1)).offsetHSL(0, 0, l).getHex();
  const HAZE = [0, 0.3, 0.52];
  const dim = (y, tier, l = 0) => _i.setHex(iron(y, l)).lerp(mist, HAZE[tier]).getHex();
  const WET = new THREE.Color(C.wet).getHex();
  const fm = (map, side) => { const s = toon(side); return [s, s, s, s, toon('#fff', { map }), s]; };
  const slab = (x1, x2, y1, y2, z1, z2, mat, parent = root) => {
    const m = k.mesh(GEO.box, mat, parent);
    m.scale.set(x2 - x1, y2 - y1, z2 - z1);
    m.position.set((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2);
    return m;
  };
  const isProp = o => { o.userData.prop = true; return o; };

  // a closed convex plate on a face: front, back and edges, wound outward from its own centre
  const plate3 = (pts, n, z0, z1, y) => {
    const o = F.at(y), c = new THREE.Color(iron(y, -0.02)), fr = pts.map(p => p.clone().addScaledVector(n, z1)), bk = pts.map(p => p.clone().addScaledVector(n, z0));
    const ctr = fr.reduce((a, p) => a.add(p), V()).divideScalar(fr.length).addScaledVector(n, (z0 - z1) / 2);
    const tri = (p, q, s) => {
      const N = V().subVectors(q, p).cross(V().subVectors(s, p)), m = V().add(p).add(q).add(s).divideScalar(3).sub(ctr);
      if (N.dot(m) < 0) { [q, s] = [s, q]; N.negate(); }
      N.normalize();
      for (const v of [p, q, s]) { o.i.push(o.p.length / 3); o.p.push(v.x, v.y, v.z); o.n.push(N.x, N.y, N.z); o.c.push(c.r, c.g, c.b); o.u.push(0.5, 1 - 491 / 512); }
    };
    for (let i = 1; i + 1 < fr.length; i++) { tri(fr[0], fr[i], fr[i + 1]); tri(bk[0], bk[i], bk[i + 1]); }
    for (let i = 0; i < fr.length; i++) { const j = (i + 1) % fr.length; tri(bk[i], bk[j], fr[j]); tri(bk[i], fr[j], fr[i]); }
  };
  // lay a flat piece on a face: its x and y follow two directions, its z comes out along n
  const lay = (g, c, ex, ey, n, lift, color, s = 1, shop = F) => shop.geo(g, new THREE.Matrix4().makeBasis(ex.clone().multiplyScalar(s), ey.clone().multiplyScalar(s), n.clone().multiplyScalar(s)).setPosition(c.clone().addScaledVector(n, lift)), color);
  const jit = c => new THREE.Color(c).multiplyScalar(0.95 + rand() * 0.12);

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
  const upOn = (a, b, n) => { const u = V().subVectors(b, a).normalize().cross(n); return u.y < 0 ? u.negate() : u; };
  const off = (p, u, a, n, b) => p.clone().addScaledVector(u, a).addScaledVector(n, b);

  // ---------- members of the climbing face ----------
  // strut: a riveted web between two flanges; the upper one is the ledge you hang from
  const sparkSpots = [];
  function strut(a, b, n, color, { shop = F, h = 0.22, base = 0 } = {}) {
    const u = upOn(a, b, n);
    shop.bar(off(a, u, 0, n, base + 0.05), off(b, u, 0, n, base + 0.05), h, 0.07, n, color, { strip: 'strut' });
    shop.bar(off(a, u, h / 2, n, base + 0.08), off(b, u, h / 2, n, base + 0.08), 0.045, 0.16, n, new THREE.Color(color).multiplyScalar(1.12), { strip: 'plain' });
    shop.bar(off(a, u, -h / 2, n, base + 0.065), off(b, u, -h / 2, n, base + 0.065), 0.04, 0.12, n, new THREE.Color(color).multiplyScalar(0.9), { strip: 'plain' });
    if (shop === F && rand() < 0.8) sparkSpots.push(off(a.clone().lerp(b, 0.15 + rand() * 0.7), u, 0, n, 0.2));
  }
  // brace: lighter, laced between two angle irons
  function brace(a, b, n, color, { shop = F, w = 0.19, base = 0 } = {}) {
    const u = upOn(a, b, n);
    shop.bar(off(a, u, 0, n, base + 0.04), off(b, u, 0, n, base + 0.04), w, 0.05, n, color, { strip: 'lace' });
    for (const s of [-1, 1]) shop.bar(off(a, u, s * w * 0.46, n, base + 0.045), off(b, u, s * w * 0.46, n, base + 0.045), 0.026, 0.08, n, new THREE.Color(color).multiplyScalar(s > 0 ? 1.1 : 0.95), { strip: 'plain' });
    if (shop === F && rand() < 0.6) sparkSpots.push(off(a.clone().lerp(b, 0.2 + rand() * 0.6), u, 0, n, 0.15));
  }
  // corner column: a box girder with riveted cover plates
  function column(P, ys, nz, nx) {
    for (let i = 0; i + 1 < ys.length; i++) {
      const a = P(ys[i]), b = P(ys[i + 1]), y = (ys[i] + ys[i + 1]) / 2, col = iron(y, 0.015), d = V().subVectors(b, a).normalize();
      const zf = nz.clone().addScaledVector(d, -nz.dot(d)).normalize(), xf = V().crossVectors(zf, d);
      F.bar(a, b, 0.25, 0.25, zf, iron(y, -0.05), { ext: 0.02 });
      F.bar(off(a, xf, 0, zf, 0.145), off(b, xf, 0, zf, 0.145), 0.34, 0.045, zf, col, { strip: 'plate', ext: 0.015 });
      for (const s of nx) F.bar(off(a, xf, s * 0.145, zf, 0), off(b, xf, s * 0.145, zf, 0), 0.3, 0.045, xf.clone().multiplyScalar(s), iron(y, -0.02), { strip: 'plate', ext: 0.015 });
    }
  }
  const plainColumn = (P, ys, n, tier, w = 0.3) => { for (let i = 0; i + 1 < ys.length; i++) { const y = (ys[i] + ys[i + 1]) / 2; K.bar(P(ys[i]), P(ys[i + 1]), w, w, n, dim(y, tier, 0.02), { ext: 0.03, back: true }); } };

  // what's left of a brace that's gone: a stub at each end, torn and rusty, one of them bent
  function snapped(p, q, n, j) {
    const d = V().subVectors(q, p).normalize(), col = iron(p.y);
    const f = Math.min(1, p.distanceTo(q) / 3), a = p.clone().addScaledVector(d, 0.62 * f), b = q.clone().addScaledVector(d, -0.5 * f), bend = d.clone().applyAxisAngle(n, j ? 0.55 : -0.6), c = b.clone().addScaledVector(bend, -0.34 * f);
    brace(p, a, n, col); brace(q, b, n, col); brace(b, c, n, new THREE.Color(col).multiplyScalar(0.9));
    for (const [e, dir] of [[a, d], [c, bend.clone().negate()]]) lay(tornEnd, e, dir, V().crossVectors(n, dir), n, 0.045, '#A24C2C');
  }
  const rustMat = paintMat({ map: ironMat.map });
  function looseStrut(a, b, n) {
    const mid = a.clone().lerp(b, 0.5), tmp = new Shop(rustMat, 1000), P = a.clone().sub(mid), Q = b.clone().sub(mid);
    tmp.bar(off(P, n, 0.05, n, 0), off(Q, n, 0.05, n, 0), 0.2, 0.07, n, C.rust, { strip: 'strut', back: true });
    const u = upOn(a, b, n);
    tmp.bar(off(P, u, 0.1, n, 0.08), off(Q, u, 0.1, n, 0.08), 0.045, 0.15, n, '#D9713A', { strip: 'plain', back: true });
    for (const [t, l] of [[0.16, 0.2], [0.47, 0.32], [0.8, 0.16]]) { const c = P.clone().lerp(Q, t); tmp.bar(off(c, u, 0.02, n, 0.088), off(c.clone().addScaledVector(V().subVectors(Q, P).normalize(), l), u, 0.02, n, 0.088), 0.13, 0.012, n, '#7E3A22', { strip: 'plain' }); }
    const g = tmp.build(root)[0];
    g.position.copy(mid);
    const p = off(a, u, 0.12, n, 0.1), q = off(b, u, 0.12, n, 0.1), dx = (q.x - p.x) * 0.06;
    k.looseMesh(k.hold(p.x + dx, p.y, q.x - dx, q.y, p.z, 'metal', { kind: 'loose' }), g);
  }
  const dropGeo = turned([[0, 0], [0.5, 0.18], [0.42, 0.45], [0.18, 0.75], [0, 1]], 8);
  function drips(a, b, n) {
    for (let i = 0; i < 6; i++) { const p = off(a.clone().lerp(b, 0.08 + rand() * 0.84), n, 0.12, n, 0), l = 0.07 + rand() * 0.16; F.put(dropGeo, p.x, p.y - 0.13 - l, p.z, WET, { sx: 0.045, sy: l, sz: 0.03 }); }
  }

  // three bays closed with one flat riveted web: nothing on it to hold but what is bolted on
  const PX = 230;
  function web(A, Bc, ys, out, art) {
    const P = [], U = [], ix = [], y0 = ys[0], h = ys.at(-1) - y0, edge = y => [A(y).x, Bc(y).x].sort((a, b) => a - b), w = edge(y0)[1] - edge(y0)[0];
    ys.forEach((y, i) => {
      const n = faceN(A, Bc, y, out), a = A(y), b = Bc(y);
      (a.x < b.x ? [a, b] : [b, a]).forEach((p, u) => { p.addScaledVector(n, 0.05); P.push(p.x, p.y, p.z); U.push(u, (y - y0) / h); });
      if (i) { const b = i * 2; ix.push(b - 2, b - 1, b + 1, b - 2, b + 1, b); }
    });
    const map = canvasTex(Math.round(w * PX), Math.round(h * PX), (g, Wd, H) => {
      const r = rng(Math.round(y0 * 7 + P[0] * 13)), at = (x, y) => { const [l, m] = edge(y); return [(x - l) / (m - l) * Wd, H - (y - y0) / h * H]; }; // level metres to pixels
      g.fillStyle = '#' + new THREE.Color(iron(y0 + h / 2, 0.02)).getHexString(); g.fillRect(0, 0, Wd, H);
      const seams = [1 / 3, 2 / 3].map(v => v * H), lines = [[0, 26], [0, H - 26], ...seams.flatMap(v => [[0, v - 14], [0, v + 14]])];
      for (const v of seams) for (let i = 0; i < 9; i++) { const x = r() * Wd, l = 40 + r() * 170, q = g.createLinearGradient(0, v, 0, v + l); q.addColorStop(0, 'rgba(110,40,12,0.32)'); q.addColorStop(1, 'rgba(110,40,12,0)'); g.fillStyle = q; g.fillRect(x, v, 5 + r() * 14, l); }
      art(g, at, Wd, H);
      for (let i = 0; i < 26; i++) { g.fillStyle = r() < 0.5 ? 'rgba(80,28,8,0.12)' : 'rgba(255,235,205,0.13)'; g.beginPath(); const x = r() * Wd, y = r() * H, q = 12 + r() * 46; for (let k = 0; k < 9; k++) { const a = k / 9 * 6.283, m = 0.5 + r() * 0.7; g.lineTo(x + Math.cos(a) * q * 1.4 * m, y + Math.sin(a) * q * m); } g.fill(); }
      g.fillStyle = 'rgba(50,16,4,0.4)'; for (const v of seams) g.fillRect(0, v - 1.5, Wd, 3);
      const rivet = (x, y) => { g.fillStyle = 'rgba(40,10,0,0.45)'; g.beginPath(); g.arc(x + 1, y + 2.4, 4.6, 0, 7); g.fill(); g.fillStyle = 'rgba(255,238,215,0.75)'; g.beginPath(); g.arc(x, y, 3.8, 0, 7); g.fill(); };
      for (const [, v] of lines) for (let x = 14; x < Wd; x += 28) rivet(x, v);
      for (const x of [12, Wd - 12]) for (let v = 40; v < H - 30; v += 28) rivet(x, v);
    });
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(P, 3)).setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)).setIndex(ix);
    g.computeVertexNormals();
    k.mesh(g, toon('#fff', { map }));
  }
  // brushed by the painters round every lug that carries the way: pale primer
  const primer = (g, at, x, y) => {
    const [cx, cy] = at(x, y - 0.13), r = rng(Math.round(x * 100 + y * 10));
    g.fillStyle = '#EBDDB8'; for (let i = 0; i < 9; i++) { const a = (i - 4) * 14; g.fillRect(cx - 74 - r() * 22, cy + a - 9, 148 + r() * 44, 17); }
  };
  const bolted = (geo, x, y, l = 0.12, w = 1) => { const z = W(y) + (Math.abs(x) < 0.17 ? 0.175 : 0.06); F.put(geo, x, y, z, iron(y, l + 0.1), { sx: w, rx: -Math.atan(SLOPE(y)) }); k.ledge(x - 0.13 * w, x + 0.13 * w, y, z + 0.11, 'metal'); };
  const lug = (x, y, w) => bolted(lugGeo, x, y, 0.12, w), stub = (x, y) => bolted(stubGeo, x, y, 0.07);

  // one face of the lattice between two columns. tier 0 is climbed: struts, laced braces and joint plates in full.
  // Behind it, tiers 1 and 2 keep only the lines of force.
  function face(A, Bc, ys, out, o = {}) {
    const { tier = 1, broken = '', loose = [], wetRows = [], wetBays = [], hideRows = [], hideBays = [], webs = [], cross = true } = o;
    const plated = new Set(webs.flatMap(([i]) => [i, i + 1, i + 2]));
    for (const [i, map] of webs) web(A, Bc, ys.slice(i, i + 4), out, map);
    const gone = new Set(broken.split(' ').filter(Boolean));
    if (tier) {
      ys.forEach((y, i) => { const n = faceN(A, Bc, y, out); K.bar(A(y), Bc(y), 0.17, 0.12, n, dim(y, tier), { back: true }); if (i + 1 < ys.length) { const z = ys[i + 1], c = dim((y + z) / 2, tier, -0.02); if (cross || i % 2) K.bar(A(y), Bc(z), 0.1, 0.05, n, c, { back: true }); if (cross || !(i % 2)) K.bar(Bc(y), A(z), 0.1, 0.05, n, c, { back: true }); } });
      return;
    }
    ys.forEach((y, i) => {
      if (plated.has(i - 1) && plated.has(i)) return;
      const a = A(y), b = Bc(y), n = faceN(A, Bc, y, out), h = V().subVectors(b, a).normalize();
      if (!hideRows.includes(i)) for (const [p, C0, s] of [[a, A, 1], [b, Bc, -1]]) lay(nodePlate, p, h.clone().multiplyScalar(s), V().subVectors(C0(y + 0.1), C0(y - 0.1)).normalize(), n, 0.17, jit(iron(y, 0.03)), y > YM ? 0.58 : 0.85);
      if (gone.has('s' + i)) { strut(a, a.clone().addScaledVector(h, 0.6), n, iron(y)); strut(b, b.clone().addScaledVector(h, -0.5), n, iron(y)); return; }
      if (loose.includes(i)) { looseStrut(a, b, n); return; }
      const wet = wetRows.includes(i);
      strut(a, b, n, wet ? WET : iron(y, 0.025));
      if (!hideRows.includes(i)) { const u = upOn(a, b, n); holdAlong(off(a, u, 0.125, n, 0), off(b, u, 0.125, n, 0), n, { wet }); }
      if (wet) drips(a, b, n);
    });
    for (let i = 0; i + 1 < ys.length; i++) {
      if (plated.has(i)) continue;
      const y1 = ys[i], y2 = ys[i + 1], ym = (y1 + y2) / 2, n = faceN(A, Bc, ym, out), wet = wetBays.includes(i);
      const pairs = [[A(y1), Bc(y2)], [Bc(y1), A(y2)]], lost = ['a', 'b'].map(j => gone.has('d' + i) || gone.has('d' + i + j));
      pairs.forEach(([p, q], j) => {
        if (lost[j]) { snapped(p, q, n, j); return; }
        const half = wet && i === wetBays.at(-1), m = p.clone().lerp(q, 0.42 + j * 0.13); // the painters got this far
        if (half) { brace(p, m, n, WET); brace(m, q, n, iron(ym, -0.01)); } else brace(p, q, n, wet ? WET : iron(ym, -0.012));
        if (!hideBays.includes(i)) holdAlong(p, q, n, { wet });
      });
      if (!lost[0] && !lost[1]) { // braces cross where their lines meet, not at the middle of the bay
        const [[p, q], [r, s]] = pairs, d1 = V().subVectors(q, p), d2 = V().subVectors(s, r), t = p.distanceTo(r) / (p.distanceTo(r) + q.distanceTo(s));
        lay(crossPlate, p.clone().addScaledVector(d1, t), d1.normalize(), d2.normalize(), n, 0.1, wet ? WET : jit(iron(ym, 0.02)), y1 > YM ? 0.66 : 0.88);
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

  // the date it was built, in old sign-writer's gold: 18 on the left pier, 89 on the right
  const date = (text, x, y) => (g, at, Wd) => {
    const [cx, cy] = at(x, y);
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 400px "Bodoni 72", Didot, "Playfair Display", Baskerville, "Times New Roman", serif';
    g.fillStyle = 'rgba(70,24,8,0.4)'; g.fillText(text, cx + 7, cy + 9, Wd - 70);
    g.fillStyle = 'rgba(236,190,96,0.62)'; g.fillText(text, cx, cy, Wd - 70);
    primer(g, at, -1.51, 23.78);
  };
  // a rising sun over the catwalk, two tones of the same brown
  const sun = (g, at) => {
    const [cx, cy] = at(0, SR[1] - 0.6);
    g.fillStyle = 'rgba(255,214,140,0.2)';
    for (let i = 0; i < 26; i += 2) { const a = Math.PI * (i + 0.5) / 26, b = Math.PI * (i + 1.5) / 26; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * 2000, cy - Math.sin(a) * 2000); g.lineTo(cx + Math.cos(b) * 2000, cy - Math.sin(b) * 2000); g.fill(); }
    g.fillStyle = 'rgba(255,214,140,0.34)'; g.beginPath(); g.arc(cx, cy, 270, 0, 7); g.fill();
    primer(g, at, 1, 35.93);
  };
  // the new coat of paint, as far as the painters have got
  const coat = (g, at, Wd, H) => {
    const r = rng(Math.round(Wd + at(0, SR[8])[0]));
    g.fillStyle = 'rgba(214,164,92,0.75)';
    for (let x = -10; x < Wd; x += 30) { const t = H * (0.16 + 0.1 * Math.sin(x * 0.011) + r() * 0.09); g.fillRect(x, t, 33, H); }
    primer(g, at, 0.67, 47.53);
  };

  // =========================================================
  // THE FOUR PIERS
  // =========================================================
  const LEGS = [[-1, 1], [1, 1], [-1, -1], [1, -1]];
  const LRin = LR.filter(y => IN(y) >= 0.3), ALL = [...LR, ...SR.slice(1)];
  const FRONT = {
    '-1': { broken: 'd3 d4 s4 d20 s20', loose: [9, 11, 13], webs: [[16, date('18', -2.1, 24.5)]] },
    '1': { broken: 'd1b d21 d22 s22', wetRows: [10, 11], wetBays: [9, 10, 11], webs: [[16, date('89', 2.1, 24.5)]] },
  };
  for (const [sx, sz] of LEGS) {
    const O = y => V(sx * W(y), y, sz * W(y)), X = y => V(sx * IN(y), y, sz * W(y));
    const Z = y => V(sx * W(y), y, sz * IN(y)), I = y => V(sx * IN(y), y, sz * IN(y));
    if (sz > 0) {
      face(O, X, LR, V(0, 0, 1), { tier: 0, hideRows: [7, 15, 24], hideBays: [6, 14], ...FRONT[sx] });
      face(X, I, LRin, V(-sx, 0, 0), { tier: 1 });
      face(O, Z, LR, V(sx, 0, 0), { tier: 1, cross: false });
      face(Z, I, LRin, V(0, 0, -1), { tier: 1, cross: false });
      column(O, ALL, V(0, 0, 1), [-1, 1]);
      column(X, LR, V(0, 0, 1), [-1, 1]);
      plainColumn(Z, LR, V(0, 0, 1), 1); plainColumn(I, LRin, V(0, 0, 1), 1);
      faceSolid(y => Math.min(sx * W(y), sx * IN(y)), y => Math.max(sx * W(y), sx * IN(y)), 1.25, YM);
    } else { // seen from here, a far pier is its inner front and its two flanks
      face(Z, I, LRin, V(0, 0, 1), { tier: 2 });
      face(X, I, LRin, V(-sx, 0, 0), { tier: 2, cross: false });
      face(O, X, LR, V(0, 0, -1), { tier: 2, cross: false });
      for (const P of [O, X, Z]) plainColumn(P, P === O ? ALL : LR, V(0, 0, 1), 2);
      plainColumn(I, LRin, V(0, 0, 1), 2);
    }
  }

  // masonry feet: coursed blocks under a worn cap, the columns bolted down in cast shoes
  {
    const blocks = [1, 2, 3, 4].map(s => block(1, 1, 1, { bevel: 0.05, wear: 0.03, seed: s, cell: 0.34 }));
    const stones = blocks.map(() => []), capProfile = [[0, -0.05], [0.05, -0.05], [0.09, -0.01], [0.09, 0.035], [0.06, 0.06]];
    const S = new Shop(paintMat(), 50), cast = join([turned([[0.62, 0], [0.62, 0.14], [0.5, 0.2], [0.42, 0.42], [0.4, 0.62], [0, 0.62]], 4).rotateY(Math.PI / 4).scale(1.3, 1, 1.3), ...[-1, 1].flatMap(a => [-1, 1].map(b => place(turned([[0.07, 0], [0.07, 0.06], [0.04, 0.09], [0, 0.09]], 6), a * 0.47, 0.14, b * 0.47)))]);
    const course = (cx, z, w, y1, y2, r, back) => { let x = cx - w / 2; const n = Math.round(w / 0.95), o = r(); for (let i = 0; i < n; i++) { const L = w / n * (1 + (i < n - 1 ? 0.16 : -0.16 * (n - 1)) * (o > 0.5 ? 1 : -1)); stones[Math.floor(r() * 4)].push({ x: x + L / 2, y: (y1 + y2) / 2, z: z - 0.3, sx: L - 0.012, sy: y2 - y1 - 0.01, sz: 0.6, color: new THREE.Color(back ? '#C9C3B4' : ['#D2C09A', '#C6B28C', '#BDAA85', '#D8C7A4'][Math.floor(r() * 4)]) }); x += L; } };
    for (const [sx, sz] of LEGS) {
      const lo = IN(1.0), hi = W(1.0), c = (lo + hi) / 2, w = hi - lo, front = sz > 0, r = rng(7 + sx + sz * 3), zc = sz * c;
      const tiers = [[0.62, 0, 0.5], [0.34, 0.56, 0.94]];
      for (const [e, y1, y2] of tiers) {
        const ww = w + 2 * e, zf = zc + ww / 2;
        S.box(sx * c - ww / 2 + 0.05, sx * c + ww / 2 - 0.05, y1, y2 + 0.03, zc - ww / 2, zf - 0.05, front ? '#8E7F63' : '#B9B4A8');
        if (front) course(sx * c, zf, ww, y1, y2, r); else S.box(sx * c - ww / 2, sx * c + ww / 2, y1, y2, zf - 0.1, zf, '#C2BBAA');
        S.put(moulding(capProfile, ww + 0.16, { depth: 0.5, wear: front ? 0.012 : 0, seed: sx + 5 }), sx * c, y2 + 0.01, zf, front ? '#DACBA9' : '#C9C3B4');
        S.box(sx * c - ww / 2 - 0.05, sx * c + ww / 2 + 0.05, y2 - 0.04, y2 + 0.06, zc - ww / 2, zf - 0.3, front ? C.stoneDark : '#BDB7A9');
        if (front) { k.solidBox(sx * c - ww / 2, sx * c + ww / 2, y1, y2 + 0.06, zf); k.ledge(sx * c - ww / 2 + 0.05, sx * c + ww / 2 - 0.05, y2 + 0.06, zf + 0.05, 'stone'); }
      }
      const sx1 = sx * c - w / 2 - 0.15, sx2 = sx * c + w / 2 + 0.15, zs = zc + w / 2 + 0.15;
      (front ? F : K).box(sx1, sx2, 1.0, 1.2, zc - w / 2 - 0.15, zs, front ? iron(0, -0.05) : dim(0, 2), { strip: front ? 'plate' : 'plain' });
      for (const [px, pz] of [[hi, hi], [lo, hi], [hi, lo], [lo, lo]]) (front ? F : K).put(cast, sx * px, 1.12, sz * pz, front ? iron(0, 0.01) : dim(0, 2), { s: 0.55 });
      if (front) { k.solidBox(sx1, sx2, 1.0, 1.2, zs); k.ledge(sx1 + 0.05, sx2 - 0.05, 1.2, zs - 0.04, 'metal'); }
    }
    for (const m of S.build(root)) m.castShadow = false;
    stones.forEach((list, i) => scatter(k, blocks[i], list, { shadow: false }));
    // the painters' ladder: the easy way off the ground
    const lx = -9.5, z0 = W(1.0) + 0.42, foot = V(lx, 0.98, z0), head = V(lx, 2.62, W(2.6) + 0.2);
    for (const s of [-0.21, 0.21]) F.bar(foot.clone().add(V(s, 0, 0)), head.clone().add(V(s, 0, 0)), 0.05, 0.06, V(0, 0, 1), '#D9A441', { strip: 'plain', back: true });
    for (let i = 0; i < 4; i++) { const p = foot.clone().lerp(head, 0.16 + i * 0.235); F.bar(p.clone().add(V(-0.23, 0, 0.02)), p.clone().add(V(0.23, 0, 0.02)), 0.05, 0.075, V(0, 0, 1), '#F0C46A', { strip: 'plain', back: true }); k.ledge(lx - 0.2, lx + 0.2, p.y + 0.025, p.z + 0.05, 'metal'); }
  }

  // =========================================================
  // THE SHAFT: the piers merge into one square tower with a middle column on each face
  // =========================================================
  {
    const corner = (sx, sz) => y => V(sx * W(y), y, sz * W(y));
    const midZ = sz => y => V(0, y, sz * W(y)), midX = sx => y => V(sx * W(y), y, 0);
    face(corner(-1, 1), midZ(1), SR, V(0, 0, 1), { tier: 0, broken: 'd6 s6', webs: [[1, sun], [8, coat]], hideRows: [0, 12, 13], hideBays: [12] });
    face(midZ(1), corner(1, 1), SR, V(0, 0, 1), { tier: 0, loose: [6], webs: [[1, sun], [8, coat]], hideRows: [0, 12, 13], hideBays: [12] });
    column(midZ(1), SR, V(0, 0, 1), [-1, 1]);
    face(corner(-1, -1), midZ(-1), SR, V(0, 0, -1), { tier: 2 });
    face(midZ(-1), corner(1, -1), SR, V(0, 0, -1), { tier: 2 });
    plainColumn(midZ(-1), SR, V(0, 0, 1), 2, 0.22);
    for (const sx of [1, -1]) face(corner(sx, -1), corner(sx, 1), SR, V(sx, 0, 0), { tier: 1, cross: false });
    faceSolid(y => -W(y), y => W(y), YM, 49.6);
  }

  // the ways up the three closed webs
  lug(-2.85, 23.73); stub(-1.51, 23.78); lug(-1.28, 25.03);
  lug(0, 35.79); lug(-0.41, 36.28); lug(-1.16, 36.68); stub(1, 35.93); lug(1.29, 37.21); lug(1.18, 38.13);
  lug(-1.1, 45.55); lug(0.67, 47.53, 1.25); lug(1.12, 47.85);

  // ties across the gap where the piers lean together above the second floor
  const tie = (y, h) => {
    const n = V(0, SLOPE(y), 1).normalize(), a = V(-IN(y) - 0.1, y, W(y)), b = V(IN(y) + 0.1, y, W(y)), u = upOn(a, b, n), at = (p, d) => off(p, u, d, n, 0);
    F.bar(off(a, n, 0.04, n, 0), off(b, n, 0.04, n, 0), h, 0.05, n, iron(y, -0.01), { strip: 'lace' });
    for (const d of [-h / 2, h / 2]) { F.bar(off(at(a, d), n, 0.08, n, 0), off(at(b, d), n, 0.08, n, 0), 0.06, 0.16, n, iron(y, 0.04), { strip: 'plain' }); holdAlong(at(a, d + 0.03), at(b, d + 0.03), n); }
    K.bar(V(-IN(y), y, -W(y)), V(IN(y), y, -W(y)), h * 0.7, 0.1, V(0, 0, 1), dim(y, 2), { back: true });
    for (const sx of [1, -1]) K.bar(V(sx * W(y), y, -IN(y)), V(sx * W(y), y, IN(y)), h * 0.7, 0.1, V(sx, 0, 0), dim(y, 1), { back: true });
  };
  for (const y of [LR[19], LR[21]]) { tie(y, 0.36); faceSolid(() => -IN(y), () => IN(y), y - 0.25, y + 0.25); }
  tie(19.75, 0.4); // under the second floor

  // =========================================================
  // THE ARCHES: they grow out of each pier's inner column and meet under the first floor
  // =========================================================
  const ARCH_R = 0.35, COL_R = 0.17;
  const archMid = (() => {
    const ys = 2.2, dx = -SLOPE(ys) + 0.35 / 33, L = Math.hypot(dx, 1), o = ARCH_R + COL_R;
    const P = [[IN(ys) - o / L, ys + o * dx / L], [IN(ys) + (3.0 * dx - o) / L, ys + (3.0 + o * dx) / L], [3.6, 8.65], [0, 8.65]];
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
  const extradosY = u => {
    for (let i = archMid.length - 1; i > 0; i--) {
      const [x1, y1] = outerArch[i - 1], [x2, y2] = outerArch[i];
      if (y1 > 6 && (x1 - u) * (x2 - u) <= 0 && x1 !== x2) return y1 + (y2 - y1) * (u - x1) / (x2 - x1);
    }
    return 9;
  };
  // the three far arches are two clean bands with a few stays
  for (const [map, n, tier] of [[(u, y) => V(-u, y, -W(y)), V(0, 0, 1), 2], [(u, y) => V(W(y), y, -u), V(-1, 0, 0), 1], [(u, y) => V(-W(y), y, u), V(1, 0, 0), 1]]) {
    for (let i = 0; i + 1 < archMid.length; i++) {
      const y = archMid[i][1];
      for (const f of [outerArch, innerArch]) K.bar(map(...f[i]), map(...f[i + 1]), 0.12, 0.2, n, dim(y, tier, 0.02), { ext: 0.05, back: true });
      if (i % 2) K.bar(map(...innerArch[i]), map(...outerArch[i]), 0.08, 0.1, n, dim(y, tier), { back: true });
    }
    for (const u of [-4, -3.1, -2.2, 2.2, 3.1, 4]) { const y0 = extradosY(Math.abs(u)); if (9 - y0 > 0.2) K.bar(map(u, y0), map(u, 9.05), 0.12, 0.1, n, dim(8.5, tier), { back: true }); }
  }
  {
    const nA = y => V(0, SLOPE(y), 1).normalize(), P = ([u, y], lift = 0.05) => off(V(u, y, W(y)), nA(y), lift, nA(y), 0), last = archMid.length - 1;
    for (let i = 0; i < last; i++) {
      const y = (archMid[i][1] + archMid[i + 1][1]) / 2, n = nA(y);
      for (const f of [outerArch, innerArch]) {
        F.bar(P(f[i]), P(f[i + 1]), 0.12, 0.2, n, iron(y, 0.03), { ext: 0.06, strip: 'plain', back: true });
        F.bar(P(f[i], 0.16), P(f[i + 1], 0.16), 0.05, 0.03, n, iron(y, 0.09), { ext: 0.03, strip: 'plain' });
        holdAlong(P(f[i], 0), P(f[i + 1], 0), n, { lift: 0.15 });
      }
      const c = P([(archMid[i][0] + archMid[i + 1][0]) / 2, y], 0.05), t = V().subVectors(P(archMid[i + 1]), P(archMid[i])).normalize();
      lay(laceCell, c, t, V().crossVectors(n, t), n, 0, iron(y, 0.02), 1.02);
      F.bar(P(innerArch[i]), P(outerArch[i]), 0.045, 0.1, n, iron(y, -0.02), { strip: 'plain', back: true });
      const [x1, y1] = archMid[i], [x2, y2] = archMid[i + 1], yb = Math.min(y1, y2) - 0.4, yt = Math.max(y1, y2) + 0.4;
      k.solidBox(Math.min(x1, x2) - 0.3, Math.max(x1, x2) + 0.3, yb, yt, W(yt + 0.42) + 0.1 - 0.25 * SLOPE(yb) / 0.65);
    }
    // where the arch leaves its leg: a web in the narrow of the wedge, then stays; a bracket seats its foot on the column
    for (const [s, i0, di] of [[-1, 0, 1], [1, last, -1]]) {
      const col = c => [s * (IN(c) - COL_R), c];
      for (let i = i0; Math.abs(i - i0) < 12; i += di) {
        const a = outerArch[i], b = outerArch[i + di], gap = Math.abs(col(b[1])[0] - b[0]), y = (a[1] + b[1]) / 2;
        if (gap > 1.3) break;
        if (gap < 0.3) plate3([P(a, 0), P(b, 0), P(col(b[1]), 0), P(col(a[1]), 0)], nA(y), -0.02, 0.12, y);
        else {
          F.bar(P(b), P(col(b[1])), 0.08, 0.1, nA(y), iron(y), { strip: 'plain', back: true });
          const r = Math.min(gap / 2, 0.3) - 0.03, c = [(b[0] + col(b[1])[0]) / 2, b[1] - 0.03 - r];
          if (r > 0.12) lay(medallion, P(c, 0.03), V(1, 0, 0), V(0, 1, 0), nA(y), 0, iron(y, 0.02), r * 1.5);
        }
      }
      const f = innerArch[i0], o = outerArch[i0], y0 = Math.min(f[1], o[1]);
      plate3([P(f, 0), P(o, 0), P(col(o[1]), 0), P(col(y0 - 0.55), 0), P([f[0], y0 - 0.06], 0)], nA(y0), -0.06, 0.16, y0 - 0.3);
      lay(medallion, P([(f[0] + o[0] + 2 * col(o[1])[0]) / 4 - s * 0.03, y0 - 0.04], 0.2), V(1, 0, 0), nA(y0).cross(V(1, 0, 0)), nA(y0), 0, iron(y0, 0.05), 0.46);
    }
    // spandrels: hangers up to the first floor with medallions between them
    const us = [1.3, 2.2, 3.1, 4.0];
    for (const s of [-1, 1]) us.forEach((u, j) => {
      const y0 = extradosY(u), n = nA((y0 + 9) / 2);
      if (9 - y0 > 0.16) {
        const a = V(s * u, y0 - 0.1, W(y0 - 0.1)), b = V(s * u, 9.02, W(9.02));
        brace(a, b, n, iron(8.5, 0.02), { w: 0.16 });
        if (9 - y0 > 0.4) holdAlong(a, b, n);
      }
      if (j + 1 < us.length) {
        const um = (u + us[j + 1]) / 2, ym = extradosY(um), r = Math.min(0.42, (9 - ym) / 2 - 0.05);
        if (r > 0.12) lay(medallion, V(s * um, (ym + 9) / 2, W((ym + 9) / 2)), V(1, 0, 0), V(0, 1, 0), nA(8.6), 0.05, iron(8.6, 0.035), r * 2);
      }
    });
  }

  // =========================================================
  // PLATFORMS: mouldings, a gallery of arches, deck, railings
  // =========================================================
  const sideP = (s, u, y, R) => s === 0 ? V(u, y, R) : s === 1 ? V(-u, y, -R) : s === 2 ? V(R, y, -u) : V(-R, y, u);
  const sideN = [V(0, 0, 1), V(0, 0, 1), V(-1, 0, 0), V(1, 0, 0)], sideTier = [0, 2, 1, 1];
  const ringBox = (y1, y2, Ro, Ri, col, shop = F, from = 0) => {
    if (!from) shop.box(-Ro, Ro, y1, y2, Ri, Ro, col);
    shop.box(-Ro, Ro, y1, y2, -Ro, -Ri, col); shop.box(Ri, Ro, y1, y2, -Ri, Ri, col); shop.box(-Ro, -Ri, y1, y2, -Ri, Ri, col);
  };
  const CORNICE = [[0, -0.2], [0.04, -0.2], [0.06, -0.14], [0.12, -0.11], [0.15, -0.06], [0.2, -0.05], [0.2, 0]];
  const STRING = [[0, -0.07], [0.04, -0.07], [0.09, -0.02], [0.09, 0.03], [0.03, 0.055]];
  const FOOT = [[0, -0.07], [0.05, -0.07], [0.1, -0.02], [0.1, 0.04], [0.05, 0.06], [0.03, 0.12]];
  const ringGeo = flat(circle(0.5, 16), 0.16, [circle(0.38, 16)]);
  const finial = turned([[0.05, 0], [0.05, 0.02], [0.03, 0.04], [0.055, 0.08], [0.05, 0.12], [0, 0.14]], 10);
  // a railing in panels: posts with finials, crossed bars below, rings above
  function railing(y, R, h, panel) {
    const m = Math.round(2 * R / panel), w = 2 * R / m, n = sideN[0], col = iron(y, 0.045), dark = iron(y, 0);
    for (let i = 0; i <= m; i++) { const u = -R + i * w; F.bar(V(u, y, R), V(u, y + h, R), 0.06, 0.07, n, col, { strip: 'plain', back: true }); F.put(finial, u, y + h + 0.02, R, iron(y, 0.08)); }
    F.bar(V(-R, y + h, R), V(R, y + h, R), 0.06, 0.09, n, iron(y, 0.08), { strip: 'plain', back: true });
    F.bar(V(-R, y + h / 2, R), V(R, y + h / 2, R), 0.045, 0.07, n, col, { strip: 'plain', back: true });
    F.bar(V(-R, y + 0.05, R), V(R, y + 0.05, R), 0.04, 0.05, n, dark, { strip: 'plain', back: true });
    for (let i = 0; i < 2 * m; i++) {
      const u = -R + i * w / 2, v = u + w / 2, q = h / 2 - 0.03;
      F.bar(V(i % 2 ? v : u, y + 0.06, R - i % 2 * 0.004), V(i % 2 ? u - w / 2 : v + w / 2, y + q, R - i % 2 * 0.004), 0.034, 0.02, n, dark, { strip: 'plain', back: true });
      F.put(ringGeo, (u + v) / 2, y + h * 0.75, R, dark, { s: h * 0.4 });
    }
    for (let s = 1; s < 4; s++) {
      const c = dim(y, sideTier[s]), nn = sideN[s];
      for (const yy of [y + h / 2, y + h]) K.bar(sideP(s, -R, yy, R), sideP(s, R, yy, R), 0.06, 0.06, nn, c, { back: true });
      for (let i = 0; i <= 2 * m; i++) { const u = -R + i * w / 2; K.bar(sideP(s, u, y, R), sideP(s, u, y + h, R), i % 2 ? 0.025 : 0.05, 0.03, nn, c, { back: true }); }
    }
  }
  const railLedges = (y, R, h, cp) => { k.ledge(-R + 0.05, R - 0.05, y + h / 2 + 0.023, R + 0.03, 'metal'); k.ledge(-R + 0.05, R - 0.05, y + h + 0.03, R + 0.04, 'metal', { cp }); };
  // the gallery front: arches between y1 and y2, every other pier carrying a scrolled bracket up to the cornice
  function gallery(y1, y2, S, cells) {
    const w = 2 * S / cells, h = y2 - y1, col = iron(y2, 0.02);
    F.box(-S + 0.02, S - 0.02, y1, y2, S - 0.3, S - 0.12, '#7A4C3C');
    for (let i = 0; i < cells; i++) F.put(archBay, -S + (i + 0.5) * w, y1, S - 0.03, jit(col), { sx: w, sy: h, sz: 0.1 });
    for (let i = 0; i <= cells; i += 2) F.put(consoleGeo, -S + i * w + (i ? i === cells ? -0.04 : 0 : 0.04), y1 + h * 0.12, S + 0.02, iron(y2, 0.05), { sx: 0.075, sy: h * 0.88, sz: 0.15 });
  }
  const fascia = (yb, yt, S) => { for (let s = 1; s < 4; s++) { const c = dim(yt, sideTier[s], -0.03); K.bar(sideP(s, -S, (yb + yt) / 2, S - 0.15), sideP(s, S, (yb + yt) / 2, S - 0.15), yt - yb, 0.3, sideN[s], c, { back: true }); for (const [y, t, o] of [[yt - 0.06, 0.12, 0.05], [yb, 0.12, 0.02]]) K.bar(sideP(s, -S - o, y, S - 0.1), sideP(s, S + o, y, S - 0.1), t, 0.4 + 2 * o, sideN[s], dim(yt, sideTier[s], 0.03), { back: true }); } };
  const deck = (yt, S, inner, joist) => {
    ringBox(yt - 0.14, yt - 0.01, S - 0.05, inner, C.deck);
    for (let u = -S + joist; u < S - 0.2; u += joist) { K.box(u - 0.05, u + 0.05, yt - 0.42, yt - 0.14, inner, S - 0.3, iron(yt, -0.07)); K.box(u - 0.05, u + 0.05, yt - 0.42, yt - 0.14, -S + 0.3, -inner, dim(yt, 2, -0.05)); }
    for (const z of [inner + 0.06, (inner + S) / 2]) K.box(-S + 0.3, S - 0.3, yt - 0.5, yt - 0.14, z - 0.06, z + 0.06, iron(yt, -0.03), { strip: 'strut' });
  };

  // ---- first floor ----
  {
    const y = P1, S = S1, yb = 9.0;
    F.put(moulding(FOOT, 2 * S + 0.2, { depth: 0.3 }), 0, yb + 0.02, S, iron(y, 0.03));
    [0, 9].forEach(o => { const m = k.mesh(new THREE.PlaneGeometry(S, 0.5), toon('#fff', { map: nameTex(NAMES.slice(o, o + 9)) })); m.position.set(o ? S / 2 : -S / 2, yb + 0.37, S + 0.005); });
    F.box(-S, S, yb, yb + 0.7, S - 0.3, S, iron(y, -0.05));
    for (let i = 0; i <= 18; i++) { const u = clamp(-S + i * 2 * S / 18, -S + 0.05, S - 0.05); F.box(u - 0.045, u + 0.045, yb + 0.12, yb + 0.64, S, S + 0.045, iron(y, 0.04)); F.put(GEO.sph, u, yb + 0.37, S + 0.045, iron(y, 0.12), { sx: 0.07, sy: 0.07, sz: 0.04 }); }
    F.put(moulding(STRING, 2 * S + 0.1, { depth: 0.3 }), 0, yb + 0.72, S, iron(y, 0.05));
    gallery(yb + 0.77, y - 0.18, S, 36);
    F.put(moulding(CORNICE, 2 * S + 0.4, { depth: 0.4 }), 0, y, S, iron(y, 0.04));
    fascia(yb, y, S); deck(y, S, 3.4, 1.21); railing(y, S - 0.12, 0.92, 0.95);
    k.solidBox(-S, S, yb, y, S); k.solidBox(-S - 0.2, S + 0.2, y - 0.12, y, S + 0.2);
    k.ledge(-S + 0.1, S - 0.1, yb + 0.06, S + 0.08, 'metal'); k.ledge(-S + 0.1, S - 0.1, yb + 0.75, S + 0.07, 'metal');
    k.ledge(-S, S, y, S + 0.17, 'metal', { cp: 1 });
    railLedges(y, S - 0.12, 0.92, 1);
  }
  // ---- second floor ----
  {
    const y = P2, S = S2, yb = 20.2;
    F.put(moulding(FOOT, 2 * S + 0.2, { depth: 0.3 }), 0, yb + 0.02, S, iron(y, 0.03));
    F.box(-S, S, yb, yb + 0.2, S - 0.3, S, iron(y, -0.03));
    gallery(yb + 0.12, y - 0.18, S, 22);
    F.put(moulding(CORNICE, 2 * S + 0.4, { depth: 0.4 }), 0, y, S, iron(y, 0.04));
    fascia(yb, y, S); deck(y, S, 0.9, 1.06); railing(y, S - 0.12, 0.92, 0.82);
    k.solidBox(-S, S, yb, y, S); k.solidBox(-S - 0.2, S + 0.2, y - 0.12, y, S + 0.2);
    k.ledge(-S + 0.1, S - 0.1, yb + 0.06, S + 0.08, 'metal');
    k.ledge(-S, S, y, S + 0.17, 'metal', { cp: 2 });
    railLedges(y, S - 0.12, 0.92, 2);
  }

  // first floor: the winter-garden café between the front piers, benches, lamps, box trees, visitors
  const glow = o => new THREE.MeshBasicMaterial(o);
  {
    const y = P1, z1 = 4.1, z2 = 6.35, x = 2.6, wood = '#E9DAB6', pale = '#5E9C7C';
    const pane = k.mesh(new THREE.PlaneGeometry(2 * x, 1.3), toon('#fff', { map: cafeTex(6, 4) })); pane.position.set(0, y + 0.95, z2 - 0.04);
    F.box(-x, x, y, y + 1.6, z1, z2 - 0.06, wood);
    F.box(-x, x, y, y + 0.34, z2 - 0.06, z2 + 0.01, wood);
    for (let i = 0; i < 6; i++) { const u = -x + (i + 0.5) * 2 * x / 6; F.box(u - 0.33, u + 0.33, y + 0.08, y + 0.28, z2 + 0.01, z2 + 0.03, pale); F.put(archBay, u, y + 0.34, z2, wood, { sx: 2 * x / 6, sy: 1.22, sz: 0.06 }); }
    F.box(-x, x, y + 0.82, y + 0.87, z2 - 0.02, z2 + 0.07, pale);
    F.put(moulding([[0, -0.1], [0.05, -0.1], [0.08, -0.03], [0.14, 0.02], [0.14, 0.07], [0.05, 0.1]], 2 * x + 0.3, { depth: 0.4 }), 0, y + 1.6, z2, C.cream);
    // zinc barrel roof with ribs and a crest
    const arc = Array.from({ length: 9 }, (_, i) => { const a = i / 8 * Math.PI / 2; return [Math.cos(a) * 1.15, Math.sin(a) * 0.72]; });
    F.put(moulding(arc, 2 * x + 0.1, { depth: 1.0, angle: 0.9 }), 0, y + 1.7, z2 - 1.2, '#8296B0');
    const rib = moulding(arc.map(([a, b]) => [a * 1.012, b * 1.02]), 0.06, { depth: 1.0, angle: 0.9 });
    for (let i = 0; i <= 6; i++) F.put(rib, -x + i * 2 * x / 6, y + 1.7, z2 - 1.2, '#B4C3D3');
    F.put(flat(Array.from({ length: 57 }, (_, i) => [-x + 0.1 + i * (2 * x - 0.2) / 56, i % 4 === 2 ? 0.17 : i % 2 ? 0.1 : 0.06]).concat([[x - 0.1, 0], [-x + 0.1, 0]]).reverse(), 0.04), 0, y + 2.4, z2 - 1.15, '#4E9A7A');
    // striped awning over the middle, its sign above
    const aw = [], awn = 11, awW = 2.3;
    for (let i = 0; i < awn; i++) { const u = -awW / 2 + (i + 0.5) * awW / awn, w = awW / awn, c = i % 2 ? '#FFFFFF' : C.red; aw.push(tint(place(new THREE.BoxGeometry(w, 0.025, 0.56), u, 1.36, 0.3, { rx: 0.42 }), c), tint(place(flat([[-w / 2, 0.02], [-w / 2, -0.08], [-w * 0.3, -0.13], [0, -0.15], [w * 0.3, -0.13], [w / 2, -0.08], [w / 2, 0.02]], 0.02), u, 1.24, 0.555), c)); }
    F.put(join(aw), 0, y, z2);
    slab(-0.95, 0.95, y + 1.76, y + 2.08, z2 + 0.1, z2 + 0.14, fm(textTex(768, 128, '#2F5F4B', '#F6DC8E', 'CAFÉ DE LA TOUR', 74, { border: '#F6DC8E' }), '#2F5F4B'));
    k.ledge(-x + 0.05, x - 0.05, y + 0.87, z2 + 0.06, 'wood'); k.ledge(-x, x, y + 1.7, z2 + 0.14, 'metal');
    k.solidBox(-x, x, y, y + 1.68, z2 + 0.05); k.solidBox(-x, x, y + 1.68, y + 2.1, z2 - 0.1);
    // bench: slats on curled iron legs
    const leg = flat([[-0.16, 0], [-0.1, 0], [-0.06, 0.16], [0.04, 0.3], [0.2, 0.32], [0.2, 0.36], [-0.12, 0.38], [-0.2, 0.82], [-0.25, 0.82], [-0.18, 0.34]], 0.045).rotateY(-Math.PI / 2);
    const bench = join([...[-0.5, 0.5].map(u => tint(place(leg, u, 0, 0, { ry: Math.PI }), '#2B2B2B')), tint(block(1.24, 0.045, 0.34, { bevel: 0.02 }).translate(0, 0.395, -0.05), '#4E9A6E'), ...[0.56, 0.75].map((yy, i) => tint(block(1.24, 0.15, 0.035, { bevel: 0.015 }).translate(0, yy, 0.17 + i * 0.03), '#4E9A6E'))]);
    const box = join([tint(block(0.42, 0.36, 0.42, { bevel: 0.03 }).translate(0, 0.2, 0), '#4C8C6A'), ...[-1, 1].flatMap(a => [-1, 1].map(b => tint(place(GEO.sph, a * 0.19, 0.42, b * 0.19, { s: 0.07 }), C.gold))), tint(new THREE.CylinderGeometry(0.03, 0.04, 0.5, 7).translate(0, 0.55, 0), C.bark), place(foliage(4, { leaves: 60, size: 0.17, colors: GREENS, lobes: 5 }), 0, 0.98, 0, { s: 0.66 })]);
    for (const bx of [-2.2, 2.2]) { F.put(bench, bx, y, 6.74, '#fff', { ry: Math.PI }); k.ledge(bx - 0.55, bx + 0.55, y + 0.42, 6.9, 'wood'); }
    for (const bx of [-1.25, 1.25, -3.25, 3.25]) F.put(box, bx, y, 6.66);
    for (const s of [-1, 1]) { F.put(lampGeo, s * (S1 - 0.35), y, S1 - 0.4); K.put(lampGeo, s * (S1 - 0.35), y, -S1 + 0.4, '#D5DCE6'); }
    F.put(person({ coat: '#E05A47', hair: '#5A3522', hat: 'beret', long: true, legs: '#E9B48C', armUp: 1 }), 6.75, y, 6.62, '#fff', { ry: -0.4 });
    F.put(person({ coat: '#3B6EA8', legs: '#C9B48A', hat: 'straw' }), -6.75, y, 6.55, '#fff', { ry: 0.4 });
    // the stair to the second floor winds up behind it all
    const cx = 1.1, cz = -3.95, steps = 46, rise = (20.1 - y) / steps, tread = plate([[0, -0.06], [0.72, -0.26], [0.77, 0], [0.72, 0.26], [0, 0.06]], 0.07, { bevel: 0 }).rotateX(-Math.PI / 2);
    K.bar(V(cx, y, cz), V(cx, 20.2, cz), 0.14, 0.14, V(0, 0, 1), dim(14, 2), { back: true });
    const hand = [];
    for (let i = 0; i < steps; i++) { const a = -i * 0.62; K.put(tread, cx, y + (i + 1) * rise, cz, dim(14, 2, 0.05), { ry: -a }); hand.push(V(cx + Math.cos(a) * 0.74, y + (i + 1) * rise + 0.03, cz + Math.sin(a) * 0.74)); }
    K.geo(tubeGeo(hand, [0.06, 0.06], { seg: 5 }), new THREE.Matrix4(), dim(14, 2, 0.03));
    // more tables on the far terrace, under parasols
    for (const [px, pz, c, a] of [[-2.7, -5, C.red, 0], [3.1, -5.2, '#3D6BC0', 1], [-0.6, -6, '#F0B13A', 2]]) {
      const cut = slice(8);
      K.put(join([stripes(turned([[1.05, 0], [1.02, 0.08], [0.6, 0.3], [0.04, 0.42], [0, 0.5]], 32, 0.9).translate(0, 1.75, 0), (u, v, w) => cut(u, w) ? '#FFFFFF' : c), tint(place(GEO.cyl, 0, 0.9, 0, { sx: 0.05, sy: 1.8, sz: 0.05 }), '#8E5F32'), tint(turned([[0.42, 0.62], [0.42, 0.66], [0, 0.66]], 18), '#FFFFFF'), place(person({ coat: ['#7A5BA6', '#2F8F6B', '#E05A47'][a], hat: a ? null : 'straw' }), -0.75, -0.25, 0, { ry: 1.2, s: 0.95 }), place(person({ coat: ['#4B7CC4', '#E3A73A', '#3F4A5C'][a], long: true, legs: '#E9B48C' }), 0.75, -0.25, 0.1, { ry: -1.4, s: 0.95 })]), px, y, pz, '#E6EAF0');
    }
  }

  // second floor: lovers' padlocks clipped on the front rail, telescopes, the great wheels of the lift
  const wheels = [];
  {
    const y = P2, R = S2 - 0.12;
    const lock = join([block(0.085, 0.08, 0.035, { bevel: 0.015 }), tint(place(new THREE.TorusGeometry(0.027, 0.009, 6, 12, Math.PI), 0, 0.04, 0), '#DDE3EA'), tint(place(GEO.sph, 0, -0.005, 0.018, { sx: 0.018, sy: 0.026, sz: 0.008 }), '#333')]), locks = [];
    for (const [c, n, sp] of [[-3.3, 7, 0.4], [-1.9, 5, 0.25], [-0.4, 14, 0.7], [1.3, 6, 0.35], [2.9, 9, 0.5]]) for (let i = 0; i < n; i++) locks.push({ x: c + (rand() - 0.5) * 2 * sp, y: y + 0.36 + (rand() < 0.35 ? 0.46 : 0) - rand() * 0.02, z: R + 0.045 + rand() * 0.02, rz: (rand() - 0.5) * 0.5, color: ['#E8372B', '#FFCE3A', '#F2799A', '#C7CDD5', '#3D6BE0', '#F2A65A'][Math.floor(rand() * 6)] });
    scatter(k, lock, locks, { prop: true, shadow: false });
    const scope = join([turned([[0.15, 0], [0.15, 0.04], [0.06, 0.1], [0.045, 0.8], [0.09, 0.9], [0.06, 0.98]], 14), place(turned([[0.1, -0.26], [0.13, -0.24], [0.14, 0], [0.11, 0.2], [0.13, 0.22], [0.13, 0.27], [0.1, 0.27]], 16), 0, 1.12, 0, { rx: Math.PI / 2 - 0.25 }), ...[-0.05, 0.05].map(s => tint(place(GEO.cyl, s, 1.19, 0.28, { sx: 0.07, sy: 0.04, sz: 0.07, rx: Math.PI / 2 - 0.25 }), '#22303F'))]);
    for (const [x, r] of [[-2.7, 0.35], [2.6, -0.3]]) F.put(scope, x, y, R - 0.5, '#4B7CC4', { ry: r });
    const spoke = flat([[0.1, -0.05], [0.3, -0.025], [0.82, -0.045], [0.82, 0.045], [0.3, 0.025], [0.1, 0.05]], 0.05);
    const wheel = join([plate(circle(0.92, 36), 0.13, { bevel: 0.02, holes: [circle(0.8, 36)] }), turned([[0, -0.1], [0.14, -0.1], [0.14, 0.1], [0.07, 0.14], [0, 0.14]], 14).rotateX(Math.PI / 2), ...Array.from({ length: 8 }, (_, i) => place(spoke, 0, 0, 0, { rz: i * Math.PI / 4 }))]);
    for (const [x, s] of [[-0.62, 1], [0.62, -1]]) {
      const w = k.mesh(tint(wheel.clone(), '#D8A23A'), paintMat()); w.position.set(x, y + 1.0, 1.2); w.scale.setScalar(0.62); wheels.push([w, s]);
      for (const d of [-0.42, 0.42]) K.bar(V(x + d, y, 1.12), V(x, y + 1.05, 1.12), 0.09, 0.1, V(0, 0, 1), dim(y, 1, -0.04), { back: true });
    }
    F.put(lampGeo, -S2 + 0.35, y, S2 - 0.4); F.put(lampGeo, S2 - 0.35, y, S2 - 0.4);
  }

  // the catwalk where the piers meet
  {
    const y = PM, R = SC;
    F.put(moulding([[-0.02, -0.25], [0.02, -0.25], [0.04, -0.19], [0, -0.17], [0, -0.09], [0.05, -0.07], [0.05, 0]], 2 * R + 0.1, { depth: 0.3 }), 0, y, R - 0.03, iron(y, 0.03));
    for (let u = -R + 0.2; u < R; u += 0.4) F.put(GEO.sph, u, y - 0.13, R - 0.025, iron(y, 0.14), { sx: 0.045, sy: 0.045, sz: 0.02 });
    ringBox(y - 0.25, y - 0.02, R - 0.02, W(y) - 0.1, iron(y, -0.05), F, 1); F.box(-R, R, y - 0.25, y - 0.02, W(y) - 0.1, R - 0.05, iron(y, -0.05));
    ringBox(y - 0.02, y + 0.005, R - 0.04, W(y) - 0.08, '#A8A39A');
    railing(y, R - 0.06, 0.92, 0.69);
    // curved brackets carry it off the columns
    const knee = flat([[0, 0], [0.1, 0.02], [0.17, 0.3], [0.38, 0.62], [0.72, 0.84], [1, 0.9], [1, 1], [0, 1]], 1, [[[0.1, 0.4], [0.3, 0.7], [0.62, 0.9], [0.1, 0.9]]]).rotateY(-Math.PI / 2);
    for (const x of [-1.35, -0.45, 0.45, 1.35]) {
      const ya = 32.35, a = V(x, ya, W(ya) + 0.05), b = V(x, y - 0.25, R - 0.08), m = Math.round(a.distanceTo(b) / 0.3);
      F.put(knee, x, ya, W(ya), iron(y, 0.02), { sx: 0.12, sy: y - 0.25 - ya, sz: R - 0.08 - W(ya) });
      for (let i = 0; i < m; i++) { const p = a.clone().lerp(b, i / m), q = a.clone().lerp(b, (i + 1) / m); k.hold(x, p.y, x, q.y, (p.z + q.z) / 2 + 0.06, 'metal'); }
    }
    k.solidBox(-R, R, y - 0.25, y, R);
    k.ledge(-R, R, y, R + 0.01, 'metal', { cp: 3 });
    railLedges(y, R - 0.06, 0.92, 3);
  }

  // =========================================================
  // THE TOP: third-floor cabin on brackets, Eiffel's lantern, the antenna
  // =========================================================
  const lens = new THREE.Group(), dish = new THREE.Group();
  {
    const yb = 49.6, yt = P3;
    F.put(moulding(FOOT, 2 * S4 + 0.16, { depth: 0.3 }), 0, yb, S4 - 0.02, iron(yt, 0.02));
    gallery(yb + 0.07, yt - 0.14, S4, 12);
    F.put(moulding(STRING, 2 * S4 + 0.06, { depth: 0.2 }), 0, (yb + yt) / 2, S4 - 0.03, iron(yt, 0.05));
    F.put(moulding(CORNICE.map(([a, b]) => [a * 0.8, b * 0.75]), 2 * S4 + 0.32, { depth: 0.3 }), 0, yt, S4, iron(yt, 0.05));
    fascia(yb, yt, S4);
    ringBox(yt - 0.14, yt - 0.01, S4 - 0.1, 0.8, C.deck);
    k.solidBox(-S4, S4, yb, yt, S4);
    k.ledge(-S4 + 0.1, S4 - 0.1, yb + 0.05, S4 + 0.06, 'metal'); k.ledge(-S4 + 0.1, S4 - 0.1, (yb + yt) / 2 + 0.035, S4 + 0.05, 'metal');
    k.ledge(-S4, S4, yt, S4 + 0.13, 'metal');
    const knee = flat([[0, 0], [0.12, 0], [0.24, 0.32], [0.5, 0.64], [0.82, 0.84], [1, 0.9], [1, 1], [0, 1]], 1).rotateY(-Math.PI / 2);
    for (const u of [-1.15, -0.4, 0.4, 1.15]) {
      const a = V(u, 48.2, W(48.2) + 0.05), b = V(u, yb - 0.02, S4 - 0.1), m = Math.round(a.distanceTo(b) / 0.3);
      F.put(knee, u, 48.2, W(48.2) + 0.02, iron(49, 0.02), { sx: 0.13, sy: yb - 48.24, sz: S4 - 0.1 - W(48.2) });
      for (let i = 0; i < m; i++) { const p = a.clone().lerp(b, i / m), q = a.clone().lerp(b, (i + 1) / m); k.hold(u, p.y, u, q.y, (p.z + q.z) / 2 + 0.06, 'metal'); }
      for (const s of [2, 3]) K.bar(sideP(s, u, 48.2, W(48.2)), sideP(s, u, yb, S4 - 0.1), 0.12, 0.16, V(0, 0, 1), dim(49, 1), { back: true });
    }
    // the glazed gallery: arched windows, visitors behind the glass
    const cab = S4 - 0.25, c1 = yt, c2 = 51.65, bays = 6, cw = 2 * cab / bays;
    const pane = k.mesh(new THREE.PlaneGeometry(2 * cab, c2 - c1), toon('#fff', { map: cafeTex(6, 11) })); pane.position.set(0, (c1 + c2) / 2, cab);
    F.box(-cab, cab, c1, c2, -cab, cab - 0.02, '#8FB2C6');
    for (let i = 0; i < bays; i++) { const u = -cab + (i + 0.5) * cw; F.put(archBay, u, c1 + 0.12, cab + 0.03, C.cream, { sx: cw, sy: c2 - c1 - 0.12, sz: 0.06 }); }
    F.box(-cab - 0.03, cab + 0.03, c1, c1 + 0.14, cab, cab + 0.08, '#C9563E');
    F.box(-cab - 0.03, cab + 0.03, c1 + 0.77, c1 + 0.83, cab, cab + 0.1, C.cream);
    k.ledge(-cab + 0.05, cab - 0.05, c1 + 0.14, cab + 0.07, 'metal'); k.ledge(-cab + 0.05, cab - 0.05, c1 + 0.83, cab + 0.09, 'metal');
    F.put(moulding([[0, 0], [0.04, 0], [0.09, 0.05], [0.09, 0.14]], 2 * S4 + 0.1, { depth: 0.4 }), 0, c2, S4 - 0.04, iron(c2, 0.03));
    F.box(-S4 - 0.05, S4 + 0.05, c2, c2 + 0.13, -S4 - 0.05, S4 - 0.2, iron(c2, -0.03));
    k.solidBox(-cab, cab, c1, c2, cab + 0.05); k.solidBox(-S4, S4, c2, c2 + 0.14, S4 + 0.05);
    k.ledge(-S4, S4, c2 + 0.14, S4 + 0.03, 'metal');
    // upper deck: a tall fence, viewing tables
    const fy = c2 + 0.14, FR = S4 - 0.1, fh = 1.15;
    for (let s = 0; s < 4; s++) {
      const n = sideN[s], shop = s ? K : F, c = s ? dim(53, sideTier[s]) : iron(53, 0.05);
      for (let i = 0; i <= 12; i++) { const u = -FR + i * FR / 6, big = i % 3 === 0; shop.bar(sideP(s, u, fy, FR), sideP(s, u, fy + fh, FR), big ? 0.06 : 0.022, big ? 0.06 : 0.022, n, c, { strip: 'plain', back: true }); if (big && !s) F.put(finial, u, fy + fh + 0.02, FR, C.gold); }
      for (const yy of [fy + fh / 2, fy + fh]) shop.bar(sideP(s, -FR, yy, FR), sideP(s, FR, yy, FR), 0.05, 0.07, n, c, { strip: 'plain', back: true });
    }
    railLedges(fy, FR, fh, -1);
    F.box(-FR + 0.3, FR - 0.3, fy, fy + 0.07, 1.86, 1.94, iron(52, -0.05));
    k.ledge(-FR + 0.35, FR - 0.35, fy + 0.07, 1.92, 'metal');
    const table = join([tint(turned([[0.13, 0], [0.13, 0.03], [0.05, 0.1], [0.045, 0.52], [0.12, 0.62]], 14), iron(52, -0.05)), tint(block(0.64, 0.06, 0.32, { bevel: 0.02 }).translate(0, 0.67, 0), '#D9C9A6'), tint(place(GEO.box, 0, 0.705, 0, { sx: 0.5, sy: 0.006, sz: 0.2 }), '#6E93A8')]);
    for (const x of [-1.2, 0, 1.2]) { F.put(table, x, fy, 1.5); k.ledge(x - 0.3, x + 0.3, fy + 0.7, 1.62, 'metal'); }
    // Eiffel's lodging under the lantern: panelled walls, two shuttered windows with the lamp on, a zinc eave
    const cy2 = 53.7, CR = 1.0;
    F.box(-CR, CR, fy, cy2, -CR, CR - 0.02, '#D8BE92');
    F.box(-CR, CR, fy, fy + 0.34, CR - 0.02, CR + 0.02, '#A9573C');
    for (const u of [-0.94, 0, 0.94]) F.box(u - 0.06, u + 0.06, fy + 0.34, 53.0, CR - 0.02, CR + 0.03, C.cream);
    for (const u of [-0.5, 0.5]) {
      F.box(u - 0.21, u + 0.21, 52.3, 52.93, CR - 0.02, CR + 0.015, C.cream); const w = k.mesh(new THREE.PlaneGeometry(0.32, 0.56), toon('#fff', { map: studyTex(u > 0) })); w.position.set(u, 52.61, CR + 0.022);
      for (const s of [-1, 1]) F.box(u + s * 0.28 - 0.06, u + s * 0.28 + 0.06, 52.32, 52.92, CR, CR + 0.04, '#4F86A6');
      F.box(u - 0.25, u + 0.25, 52.25, 52.31, CR, CR + 0.1, C.cream);
    }
    slab(-0.56, 0.56, 53.16, 53.42, CR, CR + 0.025, fm(textTex(768, 176, '#2F5F4B', '#F6DC8E', 'G. EIFFEL', 92, { border: '#F6DC8E' }), '#2F5F4B'));
    for (const u of [-0.8, 0.8]) F.put(medallion, u, 53.29, CR, C.cream, { s: 0.26 });
    k.solidBox(-CR, CR, fy, cy2, CR);
    k.ledge(-0.72, -0.28, 52.31, CR + 0.07, 'stone'); k.ledge(0.28, 0.72, 52.31, CR + 0.07, 'stone');
    F.put(moulding([[0, -0.05], [0.04, -0.03], [0.06, 0.02], [0.02, 0.04]], 2 * CR + 0.1, { depth: 0.2 }), 0, 53.02, CR, C.cream); k.ledge(-CR, CR, 53.05, CR + 0.04, 'stone');
    F.put(moulding([[0, -0.14], [0.05, -0.12], [0.08, -0.04], [0.14, -0.02], [0.14, 0.02]], 2 * CR + 0.28, { depth: 0.6 }), 0, cy2, CR, C.zinc); F.box(-CR - 0.13, CR + 0.13, cy2 - 0.1, cy2 + 0.015, -CR, CR - 0.3, C.zinc);
    k.ledge(-CR, CR, cy2 + 0.015, CR + 0.12, 'metal');
    // the lantern: ribs round a turning lens, a ribbed dome
    const L1 = cy2, L2 = 54.5, dome = [[0.72, 0], [0.74, 0.05], [0.66, 0.12], [0.54, 0.28], [0.34, 0.4], [0.16, 0.45], [0.14, 0.5], [0, 0.5]];
    const lan = k.mesh(new THREE.CylinderGeometry(0.58, 0.58, L2 - L1, 24), glow({ color: '#FFF1B8' })); lan.position.set(0, (L1 + L2) / 2, 0); lan.castShadow = false;
    lens.position.set(0, (L1 + L2) / 2, 0); root.add(isProp(lens));
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2, m = k.mesh(GEO.sph, glow({ color: '#FFFFFF' }), lens); m.scale.set(0.3, 0.42, 0.12); m.position.set(Math.sin(a) * 0.56, 0, Math.cos(a) * 0.56); m.rotation.y = a; m.castShadow = false; }
    for (let i = 0; i < 12; i++) { const a = (i + 0.5) / 12 * Math.PI * 2; F.bar(V(Math.sin(a) * 0.63, L1, Math.cos(a) * 0.63), V(Math.sin(a) * 0.63, L2, Math.cos(a) * 0.63), 0.05, 0.05, V(Math.sin(a), 0, Math.cos(a)), iron(54, 0.03), { strip: 'plain', back: true }); for (let j = 1; j < 5; j++) F.bar(V(Math.sin(a) * dome[j][0], L2 + dome[j][1], Math.cos(a) * dome[j][0]), V(Math.sin(a) * dome[j + 1][0], L2 + dome[j + 1][1], Math.cos(a) * dome[j + 1][0]), 0.035, 0.04, V(Math.sin(a), 0.8, Math.cos(a)), C.gold, { strip: 'plain' }); }
    F.put(turned([[0, 0], ...dome], 28), 0, L2, 0, '#8698AE');
    for (const y of [54.0, 54.35]) { F.put(new THREE.TorusGeometry(0.66, 0.035, 8, 36), 0, y, 0, iron(54, 0.05), { rx: Math.PI / 2 }); k.ledge(-0.45, 0.45, y + 0.02, 0.66, 'metal'); }
    k.solidBox(-0.62, 0.62, L1, L2, 0.62);
    // antenna: flanged tube sections, panels, dishes, and the ladder
    const M1 = L2 + 0.45, mast = [];
    for (let i = 0, n = 5, H = (TOP + 0.4 - M1) / n; i < n; i++) { const a = M1 + i * H, r = 0.16 - i * 0.012; mast.push([r, a], [r - 0.006, a + H - 0.08], [r + 0.045, a + H - 0.08], [r + 0.045, a + H]); }
    F.put(stripes(turned([...mast.filter(m => m[1] < 59), ...rows(59.1, 60.8, 4).map(q => [0.125, q]), [0.12, TOP + 0.4], [0, TOP + 0.45]], 14), (x, y) => y > 59.1 && y < 60.8 && Math.floor((y - 59.1) / 0.425) % 2 === 0 ? C.red : '#D9D4C9'), 0, 0, -0.04);
    for (let j = 0; j < 2; j++) for (let a = 0; a < 4; a++) { const q = a * Math.PI / 2 + 0.78; F.put(block(0.17, 0.95, 0.07, { bevel: 0.025 }), Math.sin(q) * 0.27, 56.1 + j * 1.1, -0.04 + Math.cos(q) * 0.27, j ? '#D6DCE2' : '#E6E1D6', { ry: q }); }
    const drum = turned([[0, -0.1], [0.12, -0.08], [0.24, 0.02], [0.25, 0.06], [0.22, 0.05], [0.1, -0.02], [0, -0.04]], 20).rotateX(Math.PI / 2);
    F.put(drum, -0.42, 58.2, 0.02, '#E9E4D8', { rx: 0.1, ry: -0.5 }); F.bar(V(-0.42, 58.2, -0.06), V(0, 58.2, -0.06), 0.05, 0.05, V(0, 0, 1), iron(56), { strip: 'plain', back: true });
    k.mesh(tint(drum.clone(), '#C9D3DC'), paintMat(), dish).position.set(0, 0, 0.12); k.mesh(tint(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 8).translate(0, -0.15, 0), '#8E98A3'), paintMat(), dish);
    dish.position.set(1.45, fy + 1.55, -0.9); dish.scale.setScalar(1.7); root.add(isProp(dish)); K.bar(V(1.45, fy, -0.9), V(1.45, fy + 1.1, -0.9), 0.07, 0.07, V(0, 0, 1), dim(52, 1), { back: true });
    for (const s of [-1, 1]) F.geo(tubeGeo([V(s * 0.12, 57.6, -0.1), V(s * 0.75, 54.6, -0.5), V(s * 1.9, 52.95, -1.7)], [0.016, 0.016], { seg: 5 }), new THREE.Matrix4(), '#5B5B60');
    const LX = 0.24, LZ = 0.2;
    for (const s of [-1, 1]) {
      F.bar(V(s * LX, L2 - 0.05, LZ), V(s * LX, TOP + 0.15, LZ), 0.05, 0.05, V(0, 0, 1), iron(56, 0.03), { strip: 'plain', back: true });
      for (let y = 55.4; y < TOP; y += 1.4) F.bar(V(s * LX, y, 0), V(s * LX, y, LZ), 0.04, 0.04, V(0, 1, 0), iron(56, -0.03), { strip: 'plain', back: true });
    }
    for (let i = 0; RUNG0 + i * 0.42 < TOP - 0.1; i++) {
      const y = RUNG0 + i * 0.42;
      F.bar(V(-LX, y, LZ), V(LX, y, LZ), 0.038, 0.05, V(0, 0, 1), iron(56, 0.09), { strip: 'plain', back: true });
      k.ledge(-LX + 0.04, LX - 0.04, y + 0.02, LZ + 0.01, 'metal');
    }
  }
  F.put(block(0.72, 0.07, 0.18, { bevel: 0.02 }), 0, TOP - 0.005, 0.2, C.yellow);
  const finish = k.ledge(-0.3, 0.3, TOP + 0.03, 0.22, 'metal', { kind: 'finish' });
  F.bar(V(0.3, TOP, 0.2), V(0.3, TOP + 1.65, 0.2), 0.045, 0.045, V(0, 0, 1), '#EFEBE0', { strip: 'plain', back: true });
  F.put(GEO.sph, 0.3, TOP + 1.68, 0.2, C.gold, { s: 0.11 });
  const beacon = new THREE.Mesh(GEO.sph, glow({ color: '#FF3A2A' }));
  beacon.scale.setScalar(0.2); beacon.position.set(0, TOP + 0.55, -0.04);
  root.add(beacon);

  // ---------- cloth: strips of short panels, each hinged on the one before ----------
  const cloths = [];
  function cloth(x, y, z, cols, { len = 0.16, w = 0.12, taper = 0, axis = 'y', calm = 0.12, gust = 0.55, tube = false, knot = false } = {}) {
    let g = isProp(new THREE.Group()); g.position.set(x, y, z); root.add(g);
    const segs = [];
    if (knot) k.mesh(join([place(GEO.sph, 0, 0.02, 0, { sx: 0.11, sy: 0.09, sz: 0.08 }), place(flat([[0, 0], [0.13, 0.05], [0.15, -0.03]], 0.02), 0, 0.02, 0.01), place(flat([[0, 0], [-0.12, 0.07], [-0.15, 0]], 0.02), 0, 0.02, 0.01)]), toon(cols[0]), g).castShadow = false;
    cols.forEach((c, i) => {
      const w1 = w * (1 - taper * i / cols.length), w2 = w * (1 - taper * (i + 1) / cols.length), L = len * 1.04;
      const geo = tube ? new THREE.CylinderGeometry(w2 / 2, w1 / 2, L, 12, 1, true).rotateZ(-Math.PI / 2).translate(L / 2, 0, 0) : flat(axis === 'x' ? [[0, -w1 / 2], [L, -w2 / 2], [L, w2 / 2], [0, w1 / 2]] : [[-w1 / 2, 0], [-w2 / 2, -L], ...(i + 1 === cols.length ? [[0, -L * 0.55]] : []), [w2 / 2, -L], [w1 / 2, 0]], 0.012);
      const m = k.mesh(geo, toon(new THREE.Color(c).multiplyScalar(i % 2 && !tube ? 0.86 : 1), tube ? { side: THREE.DoubleSide } : {}), g); m.receiveShadow = false;
      segs.push(g);
      if (i + 1 < cols.length) { const n = new THREE.Group(); axis === 'x' ? n.position.x = len : n.position.y = -len; g.add(n); g = n; }
    });
    cloths.push({ segs, y, axis, calm, gust, tube, ph: x * 3 + y });
  }
  cloth(0.33, TOP + 1.32, 0.2, [C.blue, C.blue, C.white, C.white, C.red, C.red], { len: 0.15, w: 0.52, axis: 'x', calm: 0.16, gust: 0.3 });

  // =========================================================
  // STORIES ON THE IRON
  // =========================================================
  const signs = [];
  const bolt = () => toon('#5B5147');
  const sign = (x, y, z, w, h, map, rot = 0) => { // an enamel plate hung on its two top bolts
    const g = isProp(new THREE.Group()); g.position.set(x, y + h / 2 - 0.04, z); g.rotation.z = rot; root.add(g);
    const m = k.mesh(new THREE.PlaneGeometry(w - 0.02, h - 0.02), toon('#fff', { map }), g); m.position.set(0, -h / 2 + 0.04, 0.021); m.castShadow = false;
    k.mesh(tint(block(w, h, 0.04, { bevel: 0.018 }).translate(0, -h / 2 + 0.04, 0), '#F1ECDD'), paintMat(), g);
    const b = k.mesh(join([-1, 1].map(s => place(GEO.sph, s * (w / 2 - 0.05), 0, 0.025, { sx: 0.045, sy: 0.045, sz: 0.03 }))), bolt(), g); b.castShadow = false;
    signs.push(g); return g;
  };
  // broken bays: a sagging ribbon with loose ends and a warning plate
  for (const [x, y1, y2] of [[-1, 5.12, 7.71], [-1, 27.72, 29.07], [1, 29.07, 31.76]]) {
    const ym = (y1 + y2) / 2, xm = x * (W(ym) + IN(ym)) / 2, z = W(ym) + 0.24;
    sign(xm + 0.72 * x, ym + 0.42, z, 0.44, 0.44, dangerTex(), 0.07 * x);
    for (const [dy, t] of [[-0.42, -0.1], [0.68, 0.12]]) {
      const N = 14, at = i => { const u = i / N * 2 - 1; return V(xm + u * 1.05, ym + dy + t * u - 0.13 * (1 - u * u), z - 0.01); };
      const strip = join(Array.from({ length: N }, (_, i) => { const a = at(i), b = at(i + 1), d = b.clone().sub(a); return tint(place(GEO.box, (a.x + b.x) / 2, (a.y + b.y) / 2, a.z, { sx: d.length() * 1.03, sy: 0.085, sz: 0.012, rz: Math.atan2(d.y, d.x) }), i % 2 ? '#FFFFFF' : C.red); }));
      isProp(k.mesh(strip, paintMat())).castShadow = false;
      const e = at(x > 0 ? N : 0); cloth(e.x, e.y, e.z + 0.02, [C.red, '#FFFFFF', C.red], { len: 0.13, w: 0.08, calm: 0.2, gust: 0.8 });
    }
  }
  for (const [x1, x2, y] of [[-1.4, -0.2, SR[6]]]) sign((x1 + x2) / 2, y, W(y) + 0.22, 0.4, 0.4, dangerTex(), 0.05);
  sign(-10.2, 1.78, W(1.9) + 0.34, 0.62, 0.42, textTex(384, 256, '#2B57A8', '#FFFFFF', 'DÉFENSE\nDE GRIMPER', 60, { border: '#FFFFFF' }), -0.03);

  // fresh paint: pots hang on ropes over the right pier, the painter works from a cradle beside it
  const potGeo = join([tint(turned([[0, -0.15], [0.115, -0.15], [0.13, -0.1], [0.135, 0.12], [0.145, 0.14], [0.13, 0.15], [0.12, 0.11], [0, 0.11]], 18), '#B9C0C8'), tint(new THREE.CircleGeometry(0.122, 18).rotateX(-Math.PI / 2).translate(0, 0.125, 0), C.wet), ...[[0.1, 0.18], [0.6, 0.1], [1.4, 0.15]].map(([a, l]) => tint(place(dropGeo, Math.sin(a) * 0.137, 0.14 - l, Math.cos(a) * 0.137, { sx: 0.05, sy: l, sz: 0.03 }), C.wet)), tint(new THREE.TorusGeometry(0.13, 0.008, 5, 16, Math.PI).translate(0, 0.12, 0), '#6A7079')]);
  const ropeGeo = (pts, r = 0.013) => tint(tubeGeo(pts.map(p => V(...p)), [r, r], { seg: 6 }), '#E3D6B2');
  const painters = [[2.75, 17.1], [3.95, 16.25]].map(([x, y], i) => {
    const z = W(y) + 0.55, g = isProp(new THREE.Group()), top = LR[13] + 0.12;
    g.position.set(x, y, z); root.add(g);
    k.mesh(potGeo, paintMat(), g);
    k.mesh(tint(place(GEO.cyl, 0.05, 0.22, 0.02, { sx: 0.022, sy: 0.34, sz: 0.022, rz: -0.3 }), '#A9713F'), paintMat(), g);
    isProp(k.mesh(ropeGeo([[x, top + 0.02, W(top) + 0.1], [x, top + 0.03, W(top) + 0.3], [x, y + 1.2, z], [x, y + 0.24, z]]), paintMat())).castShadow = false;
    return { g, y, ph: i * 2.1 };
  });
  const painter = isProp(new THREE.Group()), arm = new THREE.Group(), head = new THREE.Group();
  {
    painter.position.set(5.75, 17.2, W(17.2) - 0.1); root.add(painter);
    const m = (g, p) => k.mesh(g, paintMat(), p);
    const sit = [tint(turned([[0, 0.02], [0.17, 0.03], [0.17, 0.2], [0.19, 0.42], [0.15, 0.54], [0.06, 0.58], [0, 0.6]], 14).scale(1, 1, 0.75), '#F3EFE3')];
    for (const s of [-1, 1]) sit.push(tint(tubeGeo([V(s * 0.09, 0.08, 0), V(s * 0.11, 0.1, 0.36), V(s * 0.11, -0.28, 0.42)], [0.08, 0.055], { seg: 8 }), '#3D6FB0'), tint(place(GEO.sph, s * 0.11, -0.33, 0.47, { sx: 0.12, sy: 0.1, sz: 0.24 }), '#7A4A2E'), tint(place(GEO.box, s * 0.08, 0.36, 0.145, { sx: 0.045, sy: 0.38, sz: 0.012, rx: -0.03 }), '#3D6FB0'));
    sit.push(tint(tubeGeo([V(0.18, 0.47, 0), V(0.32, 0.32, 0.08), V(0.4, 0.5, 0.1)], [0.06, 0.045], { seg: 8 }), '#F3EFE3'), tint(place(GEO.sph, 0.4, 0.54, 0.1, { s: 0.09 }), '#E9B48C'));
    // the plank, its toe board, ropes, pots and a rag
    sit.push(tint(block(1.7, 0.06, 0.42, { bevel: 0.015 }).translate(0, -0.03, 0.02), '#C99A5C'), tint(block(1.7, 0.1, 0.03, { bevel: 0.01 }).translate(0, 0.05, -0.2), '#B5833F'));
    for (const s of [-1, 1]) sit.push(ropeGeo([[s * 0.72, -0.08, 0.24], [s * 0.72, 0.5, 0.06], [s * 0.72, 1.1, 0.02], [s * 0.72, 3.45, 0]], 0.016), tint(place(GEO.box, s * 0.72, -0.08, 0.02, { sx: 0.09, sy: 0.06, sz: 0.5 }), '#8E5F32'));
    for (const x of [-0.5, 0.52]) sit.push(place(potGeo, x, 0.14, 0.05, { s: 0.9, ry: x }));
    m(join(sit), painter);
    m(join([tint(place(GEO.sph, 0, 0.13, 0, { sx: 0.23, sy: 0.27, sz: 0.24 }), '#E9B48C'), tint(place(GEO.sph, 0, 0.12, 0.125, { s: 0.05 }), '#E3A47C'), ...[-1, 1].map(s => tint(place(GEO.sph, s * 0.05, 0.16, 0.112, { s: 0.028 }), C.ink)), tint(place(GEO.box, 0, 0.085, 0.115, { sx: 0.12, sy: 0.025, sz: 0.03 }), '#5A3522'), tint(turned([[0.122, 0.2], [0.128, 0.24], [0.1, 0.3], [0, 0.31]], 14), '#F3EFE3'), tint(place(GEO.box, 0, 0.215, 0.13, { sx: 0.17, sy: 0.014, sz: 0.12 }), '#F3EFE3')]), head);
    head.position.set(0, 0.59, 0.01); painter.add(head);
    m(join([tint(tubeGeo([V(0, 0, 0), V(-0.17, -0.06, 0.1), V(-0.38, 0.1, 0.06)], [0.06, 0.045], { seg: 8 }), '#F3EFE3'), tint(place(GEO.sph, -0.41, 0.12, 0.06, { s: 0.095 }), '#E9B48C'), tint(place(GEO.cyl, -0.5, 0.17, 0.06, { sx: 0.025, sy: 0.3, sz: 0.025, rz: 1.1 }), '#A9713F'), tint(block(0.05, 0.16, 0.1, { bevel: 0.015 }).translate(-0.65, 0.25, 0.06), C.wet)]), arm);
    arm.position.set(-0.17, 0.46, 0.02); painter.add(arm);
    // the outrigger it hangs from
    for (const x of [5.03, 6.47]) F.bar(V(x, P2 - 0.33, W(17.2) - 0.1), V(x, P2 - 0.33, 1.6), 0.1, 0.1, V(0, 1, 0), iron(P2, 0.04), { strip: 'plain', back: true });
    F.bar(V(3.9, P2 - 0.24, W(17.2) - 0.2), V(6.62, P2 - 0.24, W(17.2) - 0.2), 0.12, 0.1, V(0, 0, 1), iron(P2, 0.02), { strip: 'plain', back: true });
  }
  sign(3.35, 13.75, W(13.75) + 0.22, 1.3, 0.38, textTex(768, 212, '#FFFFFF', C.red, 'PEINTURE FRAÎCHE', 82, { border: C.red }));
  for (const [x, s] of [[2.9, 1], [3.35, 0.7], [4.1, 1.2], [4.45, 0.5]]) F.put(turned([[0, 0], [1, 0], [0.94, 0.5], [0.6, 1], [0, 1.1]], 14), x, P1 + 0.002, S1 + 0.1, WET, { sx: 0.12 * s, sy: 0.012, sz: 0.06 * s });
  // painters' rags knotted on the braces
  for (const [x, y, c] of [[4.55, 14.4, ['#F6EFE0', '#F6EFE0', '#F6EFE0', C.wet]], [-3.55, 14.7, ['#4B7CC4', '#4B7CC4', '#4B7CC4', '#F6EFE0']], [-0.18, 39.4, [C.red, C.red, C.red, C.red]], [1.5, 42.4, ['#F6EFE0', '#F6EFE0', '#F6EFE0', '#E8B07A']], [-1.5, 42.9, [C.yellow, C.yellow, C.yellow, C.yellow]]]) cloth(x, y, W(y) + 0.23, c, { len: 0.12, w: 0.11, taper: -0.7, calm: 0.17, gust: 1.1, knot: true });
  // a windsock on the catwalk rail: it fills just as the gust arrives
  F.bar(V(SC - 0.06, PM + 0.9, SC - 0.06), V(SC - 0.06, PM + 2.5, SC - 0.06), 0.05, 0.05, V(0, 0, 1), '#EFEBE0', { strip: 'plain', back: true });
  cloth(SC - 0.02, PM + 2.4, SC - 0.06, ['#F0702E', '#FFFFFF', '#F0702E', '#FFFFFF', '#F0702E'], { len: 0.24, w: 0.34, taper: 0.6, axis: 'x', tube: true });

  // a snapped brace hangs from one rivet on the left pier, swinging
  {
    const px = -1.45, py = LR[21] - 0.12, pz = W(LR[21]) + 0.3, L = 2.45, tmp = new Shop(ironMat, 1000);
    const mv = k.mover(px, py, t => 0.5 * Math.sin(t * 1.25));
    brace(V(0, 0.08, pz), V(0, -L, pz), V(0, 0, 1), iron(27, 0.02), { shop: tmp, w: 0.21, base: -0.04 });
    for (const [x, l] of [[-0.07, 0.12], [0, 0.05], [0.06, 0.17]]) tmp.bar(V(x, -L, pz), V(x + 0.02, -L - l, pz), 0.05, 0.05, V(0, 0, 1), C.rust, { strip: 'plain', back: true });
    tmp.put(turned([[0, 0], [0.09, 0], [0.09, 0.02], [0.06, 0.05], [0, 0.06]], 12).rotateX(Math.PI / 2), 0, 0, pz + 0.05, iron(29, 0.08));
    tmp.build(mv.group);
    k.hold(px, py - 0.28, px, py - L + 0.05, pz + 0.08, 'metal', { mover: mv });
    F.put(GEO.cyl, px, py, pz - 0.14, iron(29, -0.08), { sx: 0.07, sy: 0.34, sz: 0.07, rx: Math.PI / 2 });
  }

  // the painters' planks on the shaft, and the bar on their hoist swinging over the wall they are painting
  {
    const y = SR[8] + 0.2, z = W(y), px = 0.15, py = SR[11] - 0.1, L = 2.12, pz = W(46) + 0.34;
    for (const [i, c] of ['#C99A5C', '#B98848', '#D0A469'].entries()) F.put(block(3.0 + i * 0.08, 0.055, 0.13, { bevel: 0.012 }), 0.03 * i, y - 0.03, z + 0.09 + i * 0.135, c);
    for (const x of [-1.2, 0, 1.2]) F.put(consoleGeo, x, y - 0.4, z + 0.05, iron(y, 0.05), { sx: 0.07, sy: 0.34, sz: 0.4 });
    k.ledge(-1.45, 1.45, y, z + 0.4, 'wood', { cp: 4 });
    k.solidBox(-1.5, 1.5, y - 0.06, y, z + 0.42);
    const pots = [[0.95, 0.12], [1.24, 0.2]].map(([x, d], i) => place(potGeo, x, y + 0.13, z + d, { s: 0.85, ry: i * 2 }));
    isProp(k.mesh(join(pots), paintMat()));
    F.bar(V(px, py + 0.1, W(py) - 0.1), V(px, py + 0.1, pz + 0.14), 0.1, 0.09, V(0, 1, 0), iron(py, 0.08), { strip: 'plain', back: true });
    const mv = k.mover(px, py, t => 0.3 * Math.sin(t * 1.75));
    const parts = [ropeGeo([[0, 0, pz], [0, -L * 0.4, pz], [0, -L + 0.62, pz]], 0.018), tint(place(turned([[0, -0.09], [0.07, -0.08], [0.09, 0], [0.07, 0.08], [0, 0.09]], 14), 0, -L + 0.56, pz), C.red), ...[-1, 1].map(s => ropeGeo([[0, -L + 0.52, pz], [s * 0.12, -L + 0.28, pz], [s * 0.25, -L - 0.03, pz]], 0.014)), tint(block(0.66, 0.075, 0.075, { bevel: 0.02 }).translate(0, -L - 0.035, pz), '#F1DFB4'), ...[-0.27, 0.27].map(x => tint(block(0.05, 0.095, 0.095, { bevel: 0.01 }).translate(x, -L - 0.035, pz), C.red))];
    k.mesh(join(parts), paintMat(), mv.group);
    k.hold(px - 0.24, py - L, px + 0.24, py - L, pz + 0.04, 'wood', { mover: mv });
  }

  // lift cabins (kept out of the surface bake): one climbs inside the left pier, one runs between the piers above
  const cabin = (body, trim) => {
    const g = new THREE.Group(), p = [tint(block(1.0, 0.92, 1.0, { bevel: 0.06 }).translate(0, 0.46, 0), body), tint(block(1.07, 0.09, 1.07, { bevel: 0.03 }).translate(0, 0.05, 0), trim), tint(turned([[0.78, 0], [0.8, 0.05], [0.6, 0.14], [0.2, 0.2], [0.12, 0.28], [0, 0.29]], 4).rotateY(Math.PI / 4).translate(0, 0.92, 0), trim), tint(new THREE.TorusGeometry(0.1, 0.03, 6, 14).translate(0, 1.27, 0), '#3A3A40')];
    for (const x of [-0.24, 0.24]) p.push(tint(place(archBay, x, 0.34, 0.505, { sx: 0.46, sy: 0.5, sz: 0.04 }), trim), tint(place(GEO.box, x, 0.6, 0.505, { sx: 0.34, sy: 0.42, sz: 0.01 }), '#FFE7A6'));
    for (const [x, y, c] of [[-0.29, 0.52, '#4A5A78'], [-0.15, 0.46, '#A24E43'], [0.23, 0.53, '#5B4637']]) p.push(tint(place(GEO.sph, x, y + 0.1, 0.512, { sx: 0.12, sy: 0.14, sz: 0.012 }), '#8C5F45'), tint(place(GEO.sph, x, y - 0.08, 0.512, { sx: 0.18, sy: 0.24, sz: 0.012 }), c));
    k.mesh(join(p), paintMat(), g); scene.add(g); (k.extra ??= []).push(g);
    return g;
  };
  const elevator = cabin('#E8B53A', '#A5382C'), lift = cabin('#D6573F', '#F0DDB0');
  const liftPath = y => V(-(W(y) + IN(y)) / 2, y, (W(y) + IN(y)) / 2);
  for (const s of [-0.42, 0.42]) for (let y = 1.3; y < 9; y += 1.28) K.bar(liftPath(y).add(V(s, 0, -0.55)), liftPath(y + 1.28).add(V(s, 0, -0.55)), 0.08, 0.08, V(0, 0, 1), '#8B93A3', { ext: 0.02 });
  lift.scale.setScalar(0.95);
  for (const s of [-0.62, 0.62]) K.bar(V(s, P2, -0.62), V(s, 33, -0.62), 0.07, 0.08, V(0, 0, 1), dim(26, 2), { back: true });
  const cable = k.mesh(new THREE.CylinderGeometry(0.018, 0.018, 1, 6).translate(0, -0.5, 0), toon('#55555E')); cable.position.set(0, 33.2, 0);

  // a red balloon caught on the first-floor rail: come close and it slips away over the roofs
  const balloon = isProp(new THREE.Group()), balloonHome = V(-3.05, P1 + 1.0, S1 - 0.02);
  k.mesh(join([tint(turned([[0, 0], [0.035, 0.0], [0.02, 0.03], [0.1, 0.14], [0.19, 0.3], [0.2, 0.42], [0.14, 0.54], [0, 0.59]], 20).translate(0, 0.75, 0), '#E3202B'), tint(place(GEO.sph, -0.07, 1.22, 0.14, { sx: 0.05, sy: 0.1, sz: 0.03, rz: -0.4 }), '#FFB9B0'), ropeGeo([[0, 0, 0], [0.04, 0.25, 0], [-0.03, 0.5, 0], [0, 0.76, 0]], 0.007)]), paintMat(), balloon);
  balloon.position.copy(balloonHome); root.add(balloon);

  // a pigeon's nest in the crook of a joint
  {
    const y = LR[19] + 0.13, x = -W(y) + 0.42, g = [], r = rng(3);
    for (let i = 0; i < 26; i++) { const a = r() * 6.28; g.push(tint(place(GEO.box, Math.cos(a) * 0.13, 0.03 + r() * 0.06, Math.sin(a) * 0.1, { sx: 0.24, sy: 0.014, sz: 0.014, ry: -a + 1.57 + (r() - 0.5), rz: (r() - 0.5) * 0.5 }), ['#8A6238', '#B58A4E', '#6E4A2B'][i % 3])); }
    for (const [a, b] of [[-0.05, 0.03], [0.05, 0]]) g.push(tint(place(GEO.sph, a, 0.075, b, { sx: 0.075, sy: 0.09, sz: 0.075, rz: 0.4 }), '#F4EDDC'));
    isProp(k.mesh(join(g), paintMat())).position.set(x, y, W(y) + 0.16);
  }

  // the tower sparkles for a few seconds every half minute
  const spark = new THREE.InstancedMesh(GEO.sph, new THREE.MeshBasicMaterial({ color: '#FFF8D8' }), sparkSpots.length);
  spark.visible = false; spark.frustumCulled = false; isProp(spark);
  root.add(spark);

  // =========================================================
  // SURROUNDINGS: the quay, the Seine, Trocadéro, Paris. Painted paler with distance; fog only calms the ink.
  // =========================================================
  const airy = o => paintMat({ fog: false, ...o }), haze = new THREE.Color(C.haze), _t = new THREE.Color();
  const far = (c, z, l = 0) => _t.set(c).lerp(haze, clamp((-z - 30) / 330 + l, 0, 0.74)).getHex();
  const G = new Shop(airy(), 1000), cr = rng(208), pick = a => a[Math.floor(cr() * a.length)];
  k.ledge(-14, 14, 0, W(1) + 0.62 + 0.42, 'stone', { cp: 0 });
  const ground = (w, d, x, z, y, map, color, rep, o = {}) => { map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(w / rep, d / rep); const m = k.mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), toon(color, { map, fog: false, ...o })); m.position.set(x, y, z); m.castShadow = false; return m; };
  ground(130, 58, 0, 6, 0, gravelTex(), C.gravel, 7);
  G.box(-300, 300, -0.3, -0.01, -420, -46, '#D6CDB9');
  const water = ground(320, 21, 0, -34, -0.55, waterTex(), C.water, 14).material.map; water.repeat.set(20, 3);
  G.box(-160, 160, -1.4, -0.75, -45, -23, C.water);
  // quay walls, bouquinistes' green boxes, parapet
  for (const z of [-23.2, -44.6]) { G.put(moulding([[0, -1.2], [0.12, -1.1], [0.05, 0.3], [0.14, 0.34], [0.14, 0.5], [-0.2, 0.52]], 300, { depth: 0.5 }), 0, 0, z, z < -30 ? '#CFC6B0' : '#D5C8A8'); }
  for (let i = 0; i < 13; i++) { const x = -30 + i * 4.6 + cr() * 1.2; if (Math.abs(x) < 7.5) continue; G.put(block(2.2, 0.5, 0.7, { bevel: 0.05 }), x, 0.78, -23.1, pick(['#3C7A57', '#336B4C'])); G.put(block(2.3, 0.08, 0.8, { bevel: 0.03 }), x, 1.32, -23.35, '#4B8E68', { rx: -0.7 }); for (let j = 0; j < 6; j++) G.box(x - 0.9 + j * 0.32, x - 0.66 + j * 0.32, 1.0, 1.25 + cr() * 0.15, -23.05, -22.9, pick(['#D9573F', '#F0D48A', '#4B7CC4', '#EADFC6'])); }
  // bridges: three shallow arches, cornice, parapet, lamps, statues on the piers
  const bridge = (x, w) => {
    const L = 21.4, hole = c => { const q = [[c + 2.9, -2]]; for (let i = 0; i <= 10; i++) { const a = i / 10 * Math.PI; q.push([c + Math.cos(a) * 2.9, -0.75 + Math.sin(a) * 1.05]); } q.push([c - 2.9, -2]); return q; };
    const o = [[-L / 2, -2]]; for (const c of [-6.9, 0, 6.9]) o.push(...hole(c).reverse()); o.push([L / 2, -2], [L / 2, 0.55], [-L / 2, 0.55]);
    const s = flat(o, 0.6).rotateY(Math.PI / 2);
    for (const d of [-1, 1]) { G.put(s, x + d * (w / 2 - 0.3), 0, -34, '#D9CBAA'); G.box(x + d * w / 2 - 0.22, x + d * w / 2 + 0.22, 0.55, 0.7, -45, -23, '#E8DCC0'); G.box(x + d * w / 2 - 0.12, x + d * w / 2 + 0.12, 0.7, 1.15, -45, -23, '#D3C4A0'); G.box(x + d * w / 2 - 0.2, x + d * w / 2 + 0.2, 1.15, 1.25, -45, -23, '#E8DCC0'); for (const z of [-26, -31, -37, -42]) G.put(lampGeo, x + d * w / 2, 1.2, z, '#fff', { s: 0.9 }); }
    G.box(x - w / 2, x + w / 2, 0.45, 0.58, -45.4, -22.6, '#CDBE9C');
    for (const d of [-1, 1]) for (const z of [-22.7, -45.2]) { G.put(turned([[0.9, 0], [0.9, 0.3], [0.7, 0.45], [0.7, 1.7], [0.9, 1.85], [0.9, 2.1], [0, 2.1]], 4).rotateY(Math.PI / 4), x + d * (w / 2 + 0.5), 0, z, '#DDD0B0'); G.put(HORSE, x + d * (w / 2 + 0.5), 2.1, z, '#9DB3A6', { s: 1.5, ry: d > 0 ? 0 : Math.PI }); }
  };
  bridge(0, 10); bridge(-56, 8); bridge(54, 8);

  // Trocadéro: lawns, the long basin with its jets, the old palace with its rotunda, twin towers and curved wings
  const jets = [];
  {
    G.box(-34, 34, -0.02, 0.05, -80, -47, far('#86C060', -50)); G.box(-7, 7, 0.02, 0.09, -78, -46.5, far('#E9DCBC', -55));
    G.box(-5.6, 5.6, 0.05, 0.3, -76, -50, far('#E4D8BE', -55)); G.box(-5.1, 5.1, 0.1, 0.33, -75.5, -50.5, far(C.water, -50));
    const jet = turned([[0.05, 0], [0.12, 0.5], [0.1, 0.8], [0.2, 0.95], [0.12, 1.02], [0, 1.04]], 9);
    for (const x of [-3.6, 3.6]) for (let i = 0; i < 6; i++) jets.push({ x, y: 0.3, z: -52 - i * 4.4, s: 2.6, i });
    const mesh = scatter(k, jet, jets.map(j => ({ ...j, s: 2.6 })), { mat: airy({ color: '#F2FBFF' }), prop: true, shadow: false }); jets.mesh = mesh;
    const pz = -88, wall = '#E8D6B0', trim = '#F3E7CB', roof = '#7F90AC', f = c => far(c, -80);
    G.put(turned([[9, 0], [9, 5.6], [9.4, 5.8], [9.4, 6.2], [8.2, 6.3], [8.2, 9.2], [8.7, 9.4], [8.7, 9.9], [7.9, 10], [6.2, 11.7], [3.4, 13.1], [1.2, 13.6], [1.2, 14.4], [0.5, 15], [0, 16]], 32), 0, 0, pz, f(wall));
    G.put(turned([[8, 9.98], [6.3, 11.78], [3.5, 13.2], [1.25, 13.7]], 32), 0, 0, pz, f(roof));
    const arch = archBay;
    for (let i = -7; i <= 7; i++) { const a = i * 0.2; G.put(arch, Math.sin(a) * 9.02, 0.5, pz + Math.cos(a) * 9.02, f(trim), { sx: 1.78, sy: 4.9, sz: 0.3, ry: a }); G.put(arch, Math.sin(a) * 8.22, 6.4, pz + Math.cos(a) * 8.22, f(trim), { sx: 1.62, sy: 2.8, sz: 0.3, ry: a }); G.put(GEO.box, Math.sin(a) * 8.98, 2.7, pz + Math.cos(a) * 8.98, f('#8C93A8'), { sx: 1.3, sy: 4.2, sz: 0.06, ry: a }); G.put(GEO.box, Math.sin(a) * 8.18, 7.6, pz + Math.cos(a) * 8.18, f('#8C93A8'), { sx: 1.2, sy: 2.2, sz: 0.06, ry: a }); }
    for (const s of [-1, 1]) {
      const tw = turned([[1.7, 0], [1.7, 14], [2.05, 14.3], [2.05, 14.8], [1.5, 15], [1.5, 18.4], [1.95, 18.7], [1.95, 19.2], [1.3, 19.6], [0.95, 21.2], [0.4, 22.6], [0.12, 23], [0.1, 24.6], [0, 24.7]], 8, 0.5);
      G.put(tw, s * 11.2, 0, pz + 1.5, f(wall), { ry: Math.PI / 8 }); G.put(turned([[2.02, 19.15], [1.36, 19.62], [1.0, 21.25], [0.45, 22.65], [0, 23.1]], 8), s * 11.2, 0, pz + 1.5, f(roof), { ry: Math.PI / 8 });
      for (const [y, h] of [[3, 2.4], [7, 2.4], [11, 2.2], [15.3, 2.6]]) G.put(arch, s * 11.2, y, pz + 1.5 + (y > 15 ? 1.42 : 1.62), f(trim), { sx: 1.1, sy: h, sz: 0.2 }), G.put(GEO.box, s * 11.2, y + h * 0.45, pz + 1.5 + (y > 15 ? 1.42 : 1.6), f('#76809A'), { sx: 0.8, sy: h * 0.8, sz: 0.1 });
      for (let i = 0; i < 12; i++) { // wings, bending towards the river
        const a = 0.12 + i * 0.075, cx = s * (13 + Math.sin(a) * 34), cz = pz + 1 + (1 - Math.cos(a)) * 26, ry = -s * a * 0.8;
        G.put(GEO.box, cx, 2.3, cz, f(wall), { sx: 2.85, sy: 4.6, sz: 3, ry }); G.put(arch, cx + Math.sin(ry) * 1.55, 0.4, cz + Math.cos(ry) * 1.55, f(trim), { sx: 2.6, sy: 3.7, sz: 0.25, ry }); G.put(GEO.box, cx + Math.sin(ry) * 1.5, 2, cz + Math.cos(ry) * 1.5, f('#8C93A8'), { sx: 1.9, sy: 3.2, sz: 0.08, ry });
        G.put(GEO.box, cx, 4.7, cz, f(trim), { sx: 3.0, sy: 0.35, sz: 3.4, ry }); G.put(turned([[2.0, 0], [0.7, 1], [0, 1.02]], 4).rotateY(Math.PI / 4), cx, 4.85, cz, f(roof), { sx: 1.05, ry });
      }
      const ex = s * (13 + Math.sin(1.02) * 34), ez = pz + 1 + (1 - Math.cos(1.02)) * 26;
      G.put(block(6, 7, 6, { bevel: 0.1 }), ex, 3.5, ez, f(wall)); G.put(block(6.6, 0.5, 6.6, { bevel: 0.15 }), ex, 7.1, ez, f(trim)); G.put(turned([[4.3, 0], [3, 1.7], [1.2, 2.3], [0.2, 3.2], [0, 3.3]], 4).rotateY(Math.PI / 4), ex, 7.3, ez, f(roof));
      for (const u of [-1.5, 1.5]) { G.put(arch, ex + u, 0.6, ez + 3.02, f(trim), { sx: 2.2, sy: 5, sz: 0.2 }); G.put(GEO.box, ex + u, 2.8, ez + 3.02, f('#8C93A8'), { sx: 1.5, sy: 4.3, sz: 0.06 }); }
    }
  }
  // landmarks: the gilded dome, the arch at the Étoile, the white basilica on its hill with the last windmill
  {
    const p = (g, x, y, z, c, o) => G.put(g, x, y, z, far(c, z, -0.08), o);
    const dx = 46, dz = -118;
    p(block(17, 9, 14, { bevel: 0.15 }), dx, 4.5, dz, '#E6D6B4'); p(block(18, 0.7, 15, { bevel: 0.2 }), dx, 9.1, dz, '#F1E6CC');
    p(turned([[5.4, 9.3], [5.4, 14], [5.9, 14.3], [5.9, 14.9], [4.9, 15], [4.9, 16.6], [5.2, 16.8]], 28), dx, 0, dz, '#E9DBBB');
    for (let i = 0; i < 14; i++) { const a = i / 14 * 6.283; p(GEO.cyl, dx + Math.cos(a) * 5.6, 11.8, dz + Math.sin(a) * 5.6, '#F6ECD5', { sx: 0.6, sy: 4.4, sz: 0.6 }); }
    p(stripes(turned([[5.1, 16.7], [5.15, 18], [4.6, 20.2], [3.4, 22], [1.7, 23.2], [1.1, 23.5], [1.1, 25.4], [1.4, 25.6], [0.7, 26.2], [0.16, 28.4], [0.1, 30.6], [0, 30.7]], 28), (x, y, z) => Math.floor((Math.atan2(z, x) / 6.28319 + 1) * 14) % 2 ? '#E8B02E' : '#F9D36A'), dx, 0, dz, '#fff');
    const ax = 20, az = -168;
    p(flat([[-6, 0], [-2.3, 0], [-2.3, 5.4], [-1.9, 6.6], [-1, 7.5], [0, 7.8], [1, 7.5], [1.9, 6.6], [2.3, 5.4], [2.3, 0], [6, 0], [6, 12.6], [-6, 12.6]], 5.5), ax, 0, az, '#E8D9B8');
    for (const [y, h, e] of [[8.9, 0.5, 0.5], [12.5, 0.6, 0.8], [10.7, 0.25, 0.25]]) p(block(12 + e, h, 5.5 + e, { bevel: 0.1 }), ax, y, az, '#F4E9CF');
    for (const u of [-4.1, 4.1]) { p(block(2.3, 3.6, 0.6, { bevel: 0.3 }), ax + u, 3.6, az + 2.9, '#F4E9CF'); p(block(2.2, 1.6, 0.4, { bevel: 0.1 }), ax + u, 7.4, az + 2.8, '#DCCBA6'); }
    const hx = -66, hz = -215, hill = new THREE.SphereGeometry(1, 28, 14, 0, 6.2832, 0, Math.PI / 2), hp = hill.attributes.position;
    for (let i = 0; i < hp.count; i++) { const s = 1 + 0.12 * fbm(hp.getX(i) * 3, hp.getY(i) * 3, hp.getZ(i) * 3); hp.setXYZ(i, hp.getX(i) * s, hp.getY(i) * s, hp.getZ(i) * s); }
    p(crease(hill, 1), hx, -1, hz, '#7FB463', { sx: 52, sy: 15, sz: 34 });
    const w = '#FFFFFF', sh = '#E9E4DC', ovoid = turned([[1, 0], [1.06, 0.4], [1.0, 1.0], [0.78, 1.7], [0.42, 2.25], [0.2, 2.45], [0.2, 2.75], [0.1, 3], [0, 3.3]], 20), drum = turned([[1.08, 0], [1.08, 0.12], [0.98, 0.16], [0.98, 1], [1.12, 1.06], [1.12, 1.2], [0, 1.2]], 16);
    p(block(15, 7, 14, { bevel: 0.1 }), hx, 16.4, hz, sh); p(block(17, 1, 16, { bevel: 0.1 }), hx, 13.2, hz, w); p(block(9, 5, 2, { bevel: 0.1 }), hx, 15.4, hz + 7.8, w); p(flat([[-4.9, 0], [4.9, 0], [0, 2.4]], 2.4), hx, 17.9, hz + 7.8, w);
    for (const u of [-2.6, 0, 2.6]) p(flat([[-0.9, 0], [0.9, 0], [0.9, 2.2], [0.5, 2.9], [0, 3.1], [-0.5, 2.9], [-0.9, 2.2]], 0.2), hx + u, 13.4, hz + 8.85, '#9AA6BC');
    p(drum, hx, 19.8, hz, w, { sx: 3.4, sy: 3.4, sz: 3.4 }); p(ovoid, hx, 23.8, hz, w, { sx: 3.5, sy: 3.3, sz: 3.5 });
    for (const [a, b] of [[-5.4, 4.8], [5.4, 4.8], [-5.4, -4.8], [5.4, -4.8]]) { p(drum, hx + a, 19.8, hz + b, w, { s: 1.7 }); p(ovoid, hx + a, 21.8, hz + b, w, { s: 1.6 }); }
    p(block(2.6, 17, 2.6, { bevel: 0.1 }), hx + 3, 21, hz - 9, w); p(turned([[1.9, 0], [1.2, 2.2], [0.3, 4], [0, 5]], 4), hx + 3, 29.4, hz - 9, sh);
    p(turned([[2.6, 0], [2, 5], [2.1, 5.2], [1.2, 6.8], [0, 7.4]], 14), hx + 31, 9.5, hz + 14, '#B4694A');
  }
  const mill = isProp(new THREE.Group());
  { const z = -198; k.mesh(tint(join([0, 1, 2, 3].map(i => place(flat([[-0.12, 0], [0.12, 0], [0.12, 1], [0.8, 1], [0.8, 5.4], [-0.12, 5.4]], 0.15), 0, 0, 0, { rz: i * Math.PI / 2 }))), far('#FBF1DC', z)), airy(), mill).castShadow = false; mill.position.set(-35, 15.2, z); root.add(mill); }

  // the city: Haussmann blocks along the boulevards, parks, hills, glass towers on the horizon
  {
    const mat = airy({ map: facadeTex() }), variants = [[1, 11, 9, 5.6], [2, 9, 9, 7], [3, 13, 9, 4.2], [4, 8, 8, 8.4]], sets = variants.map(() => []), trees = [[], [], [], []];
    const parks = [[-86, -138, 30, 22], [88, -150, 34, 26], [30, -238, 56, 24], [-14, -128, 20, 12]];
    const clear = (x, z, m) => parks.every(([px, pz, w, d]) => Math.abs(x - px) > w / 2 + m || Math.abs(z - pz) > d / 2 + m) && Math.hypot((x + 66) / 50, (z + 212) / 32) > 1 && Math.hypot(x - 46, z + 118) > 15 && Math.hypot(x - 20, (z + 166) * 0.9) > 14;
    const tree = (x, z, s) => trees[cr() < 0.12 ? 3 : Math.floor(cr() * 3)].push({ x, y: 0, z, s, ry: cr() * 6, color: far('#FFFFFF', z) });
    for (const [px, pz, w, d] of parks) { G.box(px - w / 2, px + w / 2, 0, 0.06, pz - d / 2, pz + d / 2, far('#86C060', pz)); for (let i = 0; i < w * d / 42; i++) tree(px + (cr() - 0.5) * w, pz + (cr() - 0.5) * d, 2.6 + cr() * 1.8); }
    [-57, -70, -98, -111, -127, -141, -156, -172, -187, -203, -220, -238, -258, -280, -304].forEach((z, r) => {
      const half = 40 + -z * 0.6;
      for (let x = -half + cr() * 6; x < half;) {
        const v = Math.floor(cr() * 4), w = variants[v][1], c = x + w / 2; x += w + (cr() < 0.16 ? 4 : 0.35);
        if (z > -100 && Math.abs(c) < 52) continue;
        if (!clear(c, z, 4) || cr() < 0.04) continue;
        sets[v].push({ x: c, y: 0, z: z + (cr() - 0.5) * 1.6, sy: 0.9 + cr() * 0.25, sx: 1, sz: 1, ry: cr() < 0.5 ? 0 : Math.PI, color: far(pick(['#EBDCBB', '#E2CEA6', '#F2E6CB', '#D9C39B', '#EACFA8', '#E6C2A0']), z) });
      }
      if (r % 3 === 1) for (let x = -half; x < half; x += 5.5) if ((z < -100 || Math.abs(x) > 50) && clear(x, z - 7, 1)) tree(x + cr(), z + 7.2, 2.6 + cr() * 0.8);
    });
    for (const s of [-1, 1]) for (let z = -78; z <= -49; z += 4.8) { tree(s * 12.5, z, 3.2 + cr() * 0.6); tree(s * 20 + cr(), z + 2, 3.6 + cr()); if (z < -55) tree(s * 28, z, 4); }
    for (let x = -62; x < 62; x += 5.2) if (Math.abs(x) > 8 && Math.abs(Math.abs(x) - 55) > 6) tree(x + cr(), -47.6, 3.4 + cr() * 0.7);
    sets.forEach((l, i) => scatter(k, house(...variants[i]), l, { mat, prop: true, shadow: false }));
    trees.forEach((l, i) => scatter(k, farTree(i + 1, i === 3 ? PINKS : i === 1 ? ['#3A7F4B', '#4F9C50', '#79BE5B'] : GREENS), l, { mat: airy(), prop: true, shadow: false }));
    for (let i = 0; i < 8; i++) { const x = 62 + i * 11 + cr() * 5, z = -345 - cr() * 20, h = 24 + cr() * 34, w = 6 + cr() * 4, c = far(pick(['#6E9CC4', '#86AFCF', '#5E86AD']), z); G.put(block(w, h, w * 0.8, { bevel: i % 3 ? 0.2 : 1.6 }), x, h / 2, z, c); if (i % 2) G.put(block(w * 0.6, 5, w * 0.5, { bevel: 0.2 }), x, h + 2.4, z, c); }
    for (let i = 0; i < 11; i++) { const g = new THREE.SphereGeometry(1, 20, 8, 0, 6.2832, 0, Math.PI / 2); G.put(g, -250 + i * 52 + cr() * 20, -3, -375 - (i % 2) * 14, far(i % 2 ? '#8FB7B4' : '#7FAE9B', -375), { sx: 44 + cr() * 26, sy: 13 + cr() * 13, sz: 16 }); }
  }
  // near the feet: plane trees and blossom on the quay, a Morris column, the ticket kiosk, crêpes, lamps, tulips
  {
    const N = new Shop(airy(), 1000), kinds = [nearTree(3, GREENS), nearTree(8, PINKS), nearTree(14, ['#4C9148', '#73B84E', '#A8D75E'])], spots = [[], [], []];
    [[-15.5, -6, 0], [-20, -12, 2], [-12.5, -17, 1], [-24, -18, 0], [-18, -20, 2], [13.5, -16, 1], [17, -8, 2], [21, -14, 0], [25, -19, 2], [9.4, -20, 0], [-8.4, -20.4, 2], [30, -20, 0], [-31, -20, 1]].forEach(([x, z, i], j) => spots[i].push({ x, y: 0, z, s: 1.05 + (j * 7 % 5) * 0.06, ry: j * 1.3 }));
    spots.forEach((l, i) => scatter(k, kinds[i], l, { mat: airy(), prop: true }));
    const cx = -5.4, cz = -7.5;
    N.put(turned([[0.75, 0], [0.75, 0.25], [0.62, 0.35], [0.6, 2.5], [0.72, 2.6], [0.86, 2.7], [0.86, 2.85], [0.6, 2.95], [0.5, 3.2], [0.28, 3.5], [0.1, 3.65], [0.06, 3.95], [0, 4]], 24), cx, 0, cz, '#2F6B4F');
    const posters = canvasTex(1024, 256, (g, Wd, H) => { [['#E9443A', '#FFE9A8', 'CANCAN'], ['#F3C63B', '#23406E', 'VÉLO'], ['#2E6FB0', '#FFFFFF', 'OPÉRA'], ['#F4E7CF', '#C93A2E', 'CIRQUE']].forEach(([a, b, t], i) => { const x = i * 256; g.fillStyle = a; g.fillRect(x, 0, 256, H); g.fillStyle = b; g.beginPath(); g.arc(x + 128, 105, 62, 0, 7); g.fill(); g.fillStyle = a; g.beginPath(); g.ellipse(x + 140, 118, 26, 48, 0.5, 0, 7); g.fill(); g.fillStyle = b; g.font = `46px ${FONT}`; g.textAlign = 'center'; g.fillText(t, x + 128, 226, 230); }); });
    const col = k.mesh(new THREE.CylinderGeometry(0.64, 0.64, 1.9, 28, 1, true), toon('#fff', { map: posters, fog: false })); col.position.set(cx, 1.45, cz); isProp(col);
    // the kiosk: panelled box, counter, scalloped awning, zinc hat
    const kx = -13.2, kz = 0.4;
    N.put(block(2.1, 2.3, 1.7, { bevel: 0.04 }), kx, 1.15, kz, '#3F7F63'); N.box(kx - 0.75, kx + 0.75, 1.0, 1.75, kz + 0.84, kz + 0.87, '#FFE1A0'); N.put(block(1.8, 0.08, 0.4, { bevel: 0.02 }), kx, 0.95, kz + 0.95, '#E8DCC0'); N.put(person({ coat: '#3B4F7A', hat: 'cap' }), kx + 0.25, 0.35, kz + 0.66, '#fff', { s: 0.86 });
    for (let i = 0; i < 8; i++) { const c = i % 2 ? '#FFFFFF' : '#3D6BC0'; N.put(GEO.box, kx - 1.02 + (i + 0.5) * 0.255, 1.95, kz + 1.12, c, { sx: 0.255, sy: 0.03, sz: 0.6, rx: 0.5 }); }
    N.put(turned([[1.75, 0], [1.75, 0.1], [1.45, 0.25], [0.9, 0.8], [0.35, 1.05], [0.12, 1.4], [0, 1.45]], 4).rotateY(Math.PI / 4), kx, 2.3, kz, C.zinc, { sz: 0.85 });
    // crêpe cart on spoked wheels under a parasol
    const px = 12.4, pz = -3.5;
    N.put(block(2, 0.8, 1, { bevel: 0.08 }), px, 1.0, pz, '#C9463A'); N.put(block(2.15, 0.08, 1.15, { bevel: 0.03 }), px, 1.44, pz, '#F0E2C2'); for (const s of [-0.6, 0.6]) N.put(join([flat(circle(0.42, 20), 0.07, [circle(0.35, 20)]), ...[0, 1, 2, 3].map(i => place(GEO.box, 0, 0, 0, { sx: 0.76, sy: 0.04, sz: 0.04, rz: i * 0.785 }))]), px + s, 0.42, pz + 0.55, '#5B3B28');
    N.put(stripes(turned([[1.55, 0], [1.5, 0.12], [0.9, 0.45], [0.05, 0.62], [0, 0.72]], 32, 0.9), (x, y, z) => Math.floor((Math.atan2(z, x) / 6.2832 + 1) * 8) % 2 ? '#FFFFFF' : '#F0B13A'), px, 2.6, pz); N.put(GEO.cyl, px, 2.0, pz, '#8E5F32', { sx: 0.06, sy: 1.4, sz: 0.06 }); N.put(person({ coat: '#F6EFE0', hat: 'cap', armUp: 0.5 }), px - 0.2, 0, pz - 0.75);
    for (const [x, z] of [[-10.5, -11], [8.2, -11], [15.5, -11], [-3.2, -21.4], [3.2, -21.4]]) N.put(lampGeo, x, 0, z, '#fff', { s: 1.7 });
    [[{ coat: '#E05A47', long: true, hat: 'straw', legs: '#E9B48C' }, -1.8, -4.2, 0.6], [{ coat: '#4B7CC4', hat: 'beret', armUp: 1 }, -2.5, -4.6, 0.2], [{ coat: '#7A5BA6', long: true, legs: '#E9B48C', hair: '#C98B3C' }, 5.2, -13, -0.5], [{ coat: '#3F4A5C', hair: '#C7C2B8' }, -11.9, 2.6, 2.7], [{ coat: '#E3A73A' }, -3.9, -9, -1.8], [{ coat: '#2F8F6B', hat: 'straw' }, 10.6, -3, 1.2]].forEach(([o, x, z, ry]) => N.put(person(o), x, 0, z, '#fff', { ry }));
    // tulip beds edged with box
    const bloom = join([tuft(2, { blades: 4, height: 0.3, spread: 0.12, width: 0.04 }), tint(turned([[0, 0], [0.05, 0.02], [0.062, 0.07], [0.05, 0.12], [0.02, 0.1], [0, 0.1]], 7).translate(0.01, 0.3, 0), '#FFFFFF')]), beds = [];
    for (const [x, z, w] of [[-4.2, 3.2, 3.6], [1.6, 3.2, 3.6], [-14.4, 6.6, 2]]) { N.put(block(w + 0.3, 0.24, 1.3, { bevel: 0.1, wear: 0.03 }), x, 0.08, z, '#4E9A4A'); N.put(block(w, 0.1, 1.0, { bevel: 0.04 }), x, 0.17, z, '#7A5538'); for (let i = 0; i < w * 15; i++) beds.push({ x: x + (cr() - 0.5) * w * 0.94, y: 0.2, z: z + (cr() - 0.5) * 0.85, s: 0.9 + cr() * 0.4, ry: cr() * 6, color: ['#FF8A9E', '#FFD84D', '#FF6B55', '#FFFFFF'][Math.floor((x + 20 + i / (w * 15) * w) * 1.1) % 4] }); }
    scatter(k, bloom, beds, { mat: airy(), prop: true, shadow: false, sway: (t, it) => Math.sin(t * 1.6 + it.x * 1.5) * 0.09 });
    N.build(root, { prop: true });
  }
  G.build(root, { shadow: false, prop: true });

  // the merry-go-round between the feet
  const carousel = isProp(new THREE.Group()), horses = [];
  {
    carousel.position.set(3.4, 0, -8.5); root.add(carousel);
    const n = 12, seg = (x, z) => Math.floor((Math.atan2(z, x) / 6.28319 + 1) * n);
    const parts = [tint(turned([[2.9, 0], [2.9, 0.12], [2.75, 0.16], [2.75, 0.34], [2.85, 0.4], [2.85, 0.46], [0, 0.46]], 36), '#C6473A'), paint(turned([[0.55, 0.46], [0.55, 0.7], [0.45, 0.8], [0.45, 2.7], [0.75, 3.0]], 12), (x, y, z) => seg(x, z) % 2 ? '#F2D487' : '#F7ECD2'),
      stripes(turned([[3.15, 3.0], [3.15, 3.05], [2.4, 3.6], [1.2, 4.15], [0.35, 4.6], [0.3, 4.75], [0, 4.75]], n * 4, 1.2), (x, y, z) => seg(x, z) % 2 ? '#FFFFFF' : '#E2493C'), tint(turned([[0.12, 4.7], [0.22, 4.85], [0.12, 5.0], [0.03, 5.1], [0.02, 5.5], [0, 5.5]], 12), C.gold)];
    for (let i = 0; i < n; i++) { const a = (i + 0.5) / n * 6.2832; parts.push(tint(place(flat([[-0.8, 0], [0.8, 0], [0.8, -0.22], [0.5, -0.42], [0, -0.52], [-0.5, -0.42], [-0.8, -0.22]], 0.06), Math.sin(a) * 3.08, 3.06, Math.cos(a) * 3.08, { ry: a }), i % 2 ? '#F2C24A' : '#3D7CB8'), tint(place(GEO.sph, Math.sin(a) * 3.14, 2.82, Math.cos(a) * 3.14, { sx: 0.18, sy: 0.18, sz: 0.1 }), '#FFF6D0')); }
    k.mesh(join(parts), airy(), carousel);
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * 6.2832, coat = ['#FFFFFF', '#E9C08C', '#C9E4F2', '#8A6A55', '#F6D5DE', '#F2E3B8'][i];
      const h = k.mesh(join([tint(HORSE.clone(), coat), tint(place(GEO.cyl, 0, 0.9, 0, { sx: 0.05, sy: 2.6, sz: 0.05 }), C.gold), tint(place(GEO.box, 0.0, 0.86, 0, { sx: 0.34, sy: 0.07, sz: 0.33 }), ['#D9483B', '#3D7CB8'][i % 2]), ...(i % 2 ? [] : [place(person({ coat: ['#E3A73A', '', '#4B7CC4', '', '#D9483B'][i], legs: '#2D3142' }), -0.02, 0.42, 0, { s: 0.72, ry: Math.PI / 2 })])]), airy(), carousel);
      h.position.set(Math.sin(a) * 2.1, 0.75, Math.cos(a) * 2.1); h.rotation.y = a; horses.push(h);
    }
  }
  // a pleasure boat under its glass roof, wake behind
  const boat = isProp(new THREE.Group());
  {
    const hull = flat([[-5, 0.62], [-4.7, -0.1], [4.0, -0.1], [5.2, 0.5], [5.5, 0.85], [4.4, 0.62]], 2.2), p = [tint(hull, '#FFFFFF'), tint(flat([[-4.96, 0.42], [-4.9, 0.28], [4.75, 0.28], [5.0, 0.42]], 2.24), '#2E62B8'), tint(place(moulding(Array.from({ length: 7 }, (_, i) => { const a = i / 6 * Math.PI; return [Math.cos(a) * 0.95, Math.sin(a) * 0.62]; }), 7.4, { depth: -0.9, angle: 1 }), -0.5, 0.95, 0), '#A9D8EC'), tint(place(GEO.box, -0.5, 0.8, 0, { sx: 7.5, sy: 0.36, sz: 1.96 }), '#7FB6D2')];
    for (let i = 0; i <= 8; i++) p.push(tint(place(GEO.box, -4.2 + i * 0.925, 0.82, 0, { sx: 0.09, sy: 0.44, sz: 2.02 }), '#FFFFFF'));
    for (const [x, c] of [[3.6, '#D9483B'], [3.95, '#F0B13A'], [4.3, '#3D6BC0']]) p.push(tint(place(turned([[0, 0], [0.16, 0.02], [0.17, 0.4], [0.06, 0.5], [0.13, 0.62], [0, 0.78]], 10), x, 0.6, 0.35), c));
    for (const s of [-1, 1]) p.push(tint(place(flat([[0, 0], [-5.5, 0.6], [-5.8, 0.35], [-1, -0.14]], 0.02), -4.4, -0.08, s * 0.9, { rx: s > 0 ? Math.PI / 2 : -Math.PI / 2 }), '#EAF6FC'));
    k.mesh(join(p), airy(), boat).castShadow = false;
    boat.position.set(-40, -0.42, -31); root.add(boat);
  }
  // hot-air balloons, a skein of birds, the clouds
  const montgolfiers = [[19, 34, -60, ['#E2493C', '#FFF1CF'], 1], [-22, 44, -75, ['#3D6BC0', '#F7D25C'], 1.15], [27, 58, -95, ['#F2A03D', '#FFFFFF'], 1.1]].map(([x, y, z, cols, s], i) => {
    const g = isProp(new THREE.Group()), sk = turned([[0.7, 0], [1.3, 0.9], [2.3, 2.4], [2.72, 3.55], [2.68, 4.5], [2.4, 5.4], [1.6, 6.3], [0, 6.8]], 40, 1.2);
    const skin = stripes(sk, (a, b, c) => b > 3.6 && b < 4.5 ? cols[1] : Math.floor((Math.atan2(c, a) / 6.2832 + 1) * 10) % 2 ? cols[0] : cols[1]);
    const p = [skin, tint(place(turned([[0.42, 0], [0.5, 0.1], [0.46, 0.65], [0.54, 0.7], [0.4, 0.7]], 12), 0, -1.6, 0), '#B67F42'), tint(place(GEO.sph, 0.1, -0.75, 0, { s: 0.35 }), '#E9B48C')];
    for (let j = 0; j < 6; j++) { const a = j * 1.047; p.push(tint(tubeGeo([V(Math.cos(a) * 0.48, -0.9, Math.sin(a) * 0.48), V(Math.cos(a) * 0.6, -0.4, Math.sin(a) * 0.6), V(Math.cos(a) * 0.72, 0.05, Math.sin(a) * 0.72)], [0.025, 0.025], { seg: 4 }), '#8A6A4A')); }
    k.mesh(join(p), airy({ color: far('#FFFFFF', z + 20) }), g).castShadow = false;
    g.position.set(x, y, z); g.scale.setScalar(s); root.add(g);
    return { g, x, y, ph: i * 2 };
  });
  const gulls = isProp(new THREE.InstancedMesh(crease(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.12, 0, 0, -0.14, 0.75, 0, -0.1], 3)), 1), airy({ color: '#F7FAFF', side: THREE.DoubleSide }), 14));
  gulls.frustumCulled = false; root.add(gulls);
  const clouds = [];
  {
    const sr = rng(12), shapes = [1, 2, 3].map(s => {
      const g = [], n = 5 + s;
      for (let j = 0; j < n; j++) { const u = j / (n - 1) * 2 - 1, r = (1.5 + sr() * 0.9) * (1.15 - 0.6 * u * u), e = new THREE.IcosahedronGeometry(r, 3), p = e.attributes.position; for (let i = 0; i < p.count; i++) { const f = 1 + 0.16 * fbm(p.getX(i) + j * 5, p.getY(i), p.getZ(i) + s); p.setXYZ(i, p.getX(i) * f * 1.25 + u * 4.4, Math.max(-0.35, p.getY(i) * f + r * 0.35), p.getZ(i) * f); } g.push(crease(e, 1.2)); }
      return paint(join(g), (x, y) => y < -0.1 ? '#C9DFF0' : y < 0.7 ? '#E6F2FA' : '#FFFFFF');
    });
    for (let i = 0; i < 12; i++) {
      const m = isProp(new THREE.Mesh(shapes[i % 3], airy())), z = -290 - sr() * 60;
      m.scale.setScalar(3 + sr() * 2.6); m.position.set(-190 + i * 32 + sr() * 14, 64 + (i * 5 % 12) * 9 + sr() * 5, z);
      clouds.push(m); root.add(m);
    }
  }
  // the sky pales towards the horizon
  {
    const map = canvasTex(4, 256, (g, Wd, H) => { const l = g.createLinearGradient(0, 0, 0, H); l.addColorStop(0, '#5FB4EC'); l.addColorStop(0.36, '#8ED0F5'); l.addColorStop(0.5, '#D3ECF6'); l.addColorStop(1, '#D3ECF6'); g.fillStyle = l; g.fillRect(0, 0, Wd, H); });
    const dome = isProp(new THREE.Mesh(new THREE.SphereGeometry(560, 24, 24), glow({ map, side: THREE.BackSide, fog: false, depthWrite: false }))); dome.layers.set(FX_LAYER); dome.renderOrder = -1; dome.position.y = 10; root.add(dome);
  }

  F.build(root); K.build(root);
  B.build();
  for (const m of k.movers) m.batch.build();

  // =========================================================
  // LIFE
  // =========================================================
  const perch = [];
  for (const i of [5, 11]) { const y = SR[i]; perch.push([0.62, y + 0.14, W(y) + 0.1]); }
  for (const [i, s] of [[5, -1], [16, 1]]) { const y = LR[i]; perch.push([s * ((W(y) + IN(y)) / 2 + 0.3), y + 0.14, W(y) + 0.1]); }
  flock(k, [...perch, [-2.4, P1 + 0.97, S1 - 0.12], [5.6, P1 + 0.97, S1 - 0.12], [1.6, P2 + 0.97, S2 - 0.12], [-1.2, PM + 0.97, SC - 0.06], [-0.8, 51.81, S4]]);
  drift(k, { count: 40, colors: ['#FFC2D0', '#F7A3B8', '#A9D66A'], area: [-14, 14, 0.5, 14], size: 0.09, fall: 0.35, wind: t => 0.1 + gustAt(t) * 0.5 });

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
    make: () => { const g = new THREE.Group(); k.mesh(potGeo, paintMat(), g).scale.setScalar(0.72); return g; },
    sound: ['whoosh', 1.3],
  });
  const drop = k.onEvent.drop;
  k.onEvent.drop = e => { drop(e); e.say = 'ATTENTION!'; };

  let wind = null, tweetAt = 3, fled = -1;
  (k.resetHooks ??= []).push(() => { fled = -1; });
  const _q = new THREE.Quaternion(), _s = V(), _w = V(), _r = new THREE.Euler();
  k.anim((dt, t, rig) => {
    const y = rig ? rig.pos.y : 30, g = gustAt(t);
    for (const c of clouds) { c.position.x += dt * 0.7; if (c.position.x > 210) c.position.x = -210; }
    boat.position.x += dt * 1.5; if (boat.position.x > 60) boat.position.x = -60;
    boat.rotation.z = Math.sin(t * 0.9) * 0.012;
    water.offset.x = t * 0.012;
    mill.rotation.z = -t * 0.35;
    for (const m of montgolfiers) { m.g.position.x = m.x + Math.sin(t * 0.045 + m.ph) * 7; m.g.position.y = m.y + Math.sin(t * 0.22 + m.ph) * 0.9; m.g.rotation.y = t * 0.05 + m.ph; }
    if (y < 22) {
      carousel.rotation.y = t * 0.4;
      horses.forEach((h, i) => { h.position.y = 0.75 + Math.sin(t * 1.7 + i * 2.1) * 0.17; });
      jets.forEach((j, i) => jets.mesh.setMatrixAt(i, _m.compose(_w.set(j.x, j.y, j.z), _q.identity(), _s.set(2.4, 2.6 + Math.sin(t * 1.1 - j.i * 0.8) * 1.1, 2.4))));
      jets.mesh.instanceMatrix.needsUpdate = true;
    }
    // gulls wheel over the river: two wings each
    for (let i = 0; i < 7; i++) {
      const a = t * 0.16 + i * 0.13, R = 17 + i * 1.4, f = Math.sin(t * 6 + i * 1.7) * 0.5 + 0.1;
      _w.set(Math.cos(a) * R + 3, 13 + i * 0.6 + Math.sin(t * 0.5 + i) * 0.8 + (y > 24 ? 22 : 0), Math.sin(a) * R * 0.45 - 34);
      for (const s of [0, 1]) gulls.setMatrixAt(i * 2 + s, _m.compose(_w, _q.setFromEuler(_r.set(0, -a, s ? -f : f, 'YXZ')), _s.set(s ? -1 : 1, 1, 1)));
    }
    gulls.instanceMatrix.needsUpdate = true;
    beacon.visible = (t % 1.4) < 0.7;
    lens.rotation.y = t * 0.8; dish.rotation.y = Math.sin(t * 0.25) * 1.1;
    for (const c of cloths) {
      if (Math.abs(c.y - y) > 16) continue;
      const w = c.calm + (c.tube ? 0 : g * 0.25), f = 2.2 + g * 7;
      c.segs.forEach((s, i) => {
        const b = Math.sin(t * f - i * 0.95 + c.ph) * w * (i ? 1 : 0.5);
        if (c.tube) { s.rotation.z = i ? -0.06 * (1 - g) + b * 0.25 : -1.15 + g * 1.12 + b * 0.4; s.rotation.y = b * 0.5; }
        else if (c.axis === 'x') s.rotation.y = b + (i ? 0 : -g * c.gust);
        else { s.rotation.z = b * 0.7 + (i ? 0 : g * c.gust + 0.08); s.rotation.x = b * 0.8; }
      });
    }
    for (const p of painters) { p.g.position.y = p.y + Math.sin(t * 0.7 + p.ph) * 0.03; p.g.rotation.z = Math.sin(t * 0.9 + p.ph) * 0.1; }
    if (Math.abs(y - 17) < 14) {
      painter.rotation.z = Math.sin(t * 0.8) * 0.012; arm.rotation.z = Math.sin(t * 2.4) * 0.26; arm.rotation.y = Math.sin(t * 1.2) * 0.12;
      const look = rig && Math.hypot(rig.pos.x - 5.7, y - 17.2) < 4.5; // he watches whoever climbs past
      head.rotation.y += ((look ? Math.atan2(rig.pos.x - 5.7, 1.2) * 0.8 : -0.75) - head.rotation.y) * Math.min(1, dt * 3);
      head.rotation.x += ((look ? clamp((17.8 - y) * 0.2, -0.5, 0.6) : 0) - head.rotation.x) * Math.min(1, dt * 3);
    }
    if (fled < 0) { balloon.position.copy(balloonHome); balloon.rotation.z = Math.sin(t * 0.9) * 0.1 - g * 0.5; if (rig && Math.hypot(rig.pos.x - balloonHome.x, y + 0.4 - balloonHome.y - 0.5) < 1.5) fled = 0; }
    else { fled += dt; balloon.position.set(balloonHome.x + Math.sin(fled * 0.7) * 0.7 - fled * 0.12, balloonHome.y + fled * (0.7 + Math.min(1, fled * 0.2)), balloonHome.z + 0.25 + Math.min(1.2, fled * 0.3)); balloon.rotation.z = Math.sin(fled * 1.4) * 0.15; balloon.visible = fled < 40; if (fled > 60 && Math.abs(y - balloonHome.y) > 9) { fled = -1; balloon.visible = true; } }
    for (const s of signs) s.rotation.x = Math.max(0, Math.sin(t * 1.3 + s.position.x)) * 0.03 * (1 + g * 4);
    // the lifts: up, pause, back down; the big wheels turn with the upper one
    const cyc = t % 26, u = cyc < 3 ? 0 : cyc < 12 ? sm(3, 12, cyc) : cyc < 16 ? 1 : cyc < 25 ? 1 - sm(16, 25, cyc) : 0;
    elevator.position.copy(liftPath(1.45 + u * 6));
    const c2 = (t + 9) % 34, v = c2 < 13 ? sm(0, 13, c2) : c2 < 17 ? 1 : c2 < 30 ? 1 - sm(17, 30, c2) : 0;
    lift.position.set(0, 21.3 + v * 9.6, 0); cable.scale.y = 33.2 - lift.position.y - 1.25;
    for (const [w, s] of wheels) w.rotation.z = s * v * 16;
    // sparkle: half a minute dark, five seconds of glitter
    spark.visible = t % 30 > 25;
    if (spark.visible) {
      const f = Math.floor(t * 14);
      sparkSpots.forEach((p, i) => { _s.setScalar(Math.abs(Math.sin(i * 12.9898 + f * 78.233) * 43758.5453 % 1) > 0.6 ? 0.13 : 0.0001); spark.setMatrixAt(i, _m.compose(p, _q.identity(), _s)); });
      spark.instanceMatrix.needsUpdate = true;
    }
    const a = audioOut();
    if (!a) return;
    wind ??= makeWind(a.ctx, a.master, 0.3);
    wind.update(dt, g * sm(30, 44, y), clamp((y - 4) / 50, 0, 1), 0);
    if (rig && y < 14 && (tweetAt -= dt) < 0) { tweetAt = 4 + Math.random() * 7; tweet(0.04 * (1 - y / 14)); }
  });
  const dispose = k.dispose;
  k.dispose = () => { wind?.stop(); dispose(); };

  const rungAt = i => RUNG0 + i * 0.42 + 0.02;
  return Object.assign(k, {
    name: 'EIFFEL',
    depthRange: [-3, 12.6],
    camFar: 650,
    fog: new THREE.Fog(C.haze, 13, 62),
    checkpoints: [
      { name: 'CHAMP DE MARS', y: 0, grips: [null, null, [-9.35, 0], [-9.8, 0]] },
      { name: '1ST FLOOR', y: P1, grips: [[-0.35, P1 + 0.95], [0.35, P1 + 0.95], [0.3, P1], [-0.3, P1]] },
      { name: '2ND FLOOR', y: P2, grips: [[-2.35, P2 + 0.95], [-1.65, P2 + 0.95], [-1.7, P2], [-2.3, P2]] },
      { name: 'CATWALK', y: PM, grips: [[-0.35, PM + 0.95], [0.35, PM + 0.95], [0.3, PM], [-0.3, PM]] },
      { name: 'NACELLE', y: SR[8] + 0.2, grips: [[-1.1, 45.55], [-1.1, 45.55], [-0.95, SR[8] + 0.2], [-1.25, SR[8] + 0.2]] },
    ],
    title: { grips: [[-0.1, rungAt(10)], [0.1, rungAt(11)], [0.1, rungAt(7)], null] },
    sections: [
      { name: 'CHAMP DE MARS', y: 0 }, { name: 'THE ARCH', y: 4.4 }, { name: '1ST FLOOR', y: 9.0 },
      { name: 'PAINTERS', y: 13.2 }, { name: '2ND FLOOR', y: 20.2 }, { name: 'BROKEN BRACES', y: 25.0 }, { name: 'CATWALK', y: 33.2 },
      { name: 'RAFALES', y: 38.6 }, { name: 'NACELLE', y: 44 }, { name: '3RD FLOOR', y: 49.6 }, { name: 'ANTENNA', y: 54.6 },
    ],
    finish, top: TOP + 1, bounds: [-11, 11],
  });
}
