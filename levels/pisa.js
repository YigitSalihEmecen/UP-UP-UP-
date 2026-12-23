import * as THREE from 'three';
import { makeKit, toon, canvasTex, rng, GEO, FONT, tubeGeo, flock, drift, dropper } from '../kit.js';
import { block as cut, rock, rough, crease, turned, plate, foliage, tuft, ivy, paint, weather, join, place, scatter, paintMat, noise, fbm } from '../shape.js';
import { audioOut, bell as bellTone, tweet, chitter } from '../audio.js';
import { makeWind } from '../wind.js';

const C = {
  marble: '#FBF7EE', cream: '#F1E8D6', honey: '#E8D4AE', dirt: '#C0AC88', green: '#7E978A', greenDark: '#586F64', rose: '#DB9C86', roseDark: '#B9705E',
  bronze: '#A8743C', bronzeDark: '#75502C', verdigris: '#6FA793', iron: '#4B5058', galv: '#A9B2BA', wood: '#B8884F', woodDark: '#80583A', dark: '#33292A', gold: '#EDC257', red: '#C8102E',
  lawn: '#86C255', lawnDark: '#74B148', paving: '#EBDDC2', kerb: '#D2BF9C', bark: '#7A5440',
  tile: '#C9683F', lead: '#9DAAB0', brick: '#C08A5E', sky: '#A9D3E8', haze: '#D9E4DE', tarp: '#3F8F5A',
};

// After the real campanile (56 m, 15.5 m across, about 4° out of true): a stepped plinth, the ground storey of
// blind arches, six open loggias of thirty columns, and the narrower belfry. Everything is built upright in the
// tower's own frame and tipped as one; holds and solids are carried over into the world by P.
const LEAN = 0.07, cL = Math.cos(LEAN), sL = Math.sin(LEAN);
const R0 = 7.3, RC = 6.95, RI = 6.0, RB = 5.95, RBI = 5.5, BDEG = 24;
const Y1 = 0.9, YG = 11.2, HG = 6.0, YT = YG + 6 * HG, YB0 = YT + 1.05, YB1 = 54.0, YB2 = 54.4, TOP = YB2 + 0.97;
const gb = i => YG + i * HG;
const D = Math.PI / 180;
const FRONT = 112 * D; // the player only ever sees the south side: nothing is built behind this
const TILE = 2.4, STOREY = 6;
const P = (x, y) => [x * cL + y * sL, -x * sL + y * cL];
const GUST_EVERY = 12, GUST_AT = 4, GUST_LEN = 3.6;
export const gustAt = t => { const p = ((t % GUST_EVERY) + GUST_EVERY) % GUST_EVERY - GUST_AT; return p > 0 && p < GUST_LEN ? Math.sin(Math.PI * p / GUST_LEN) ** 2 : 0; };
const RING_EVERY = 24, RING_LEN = 8;
const ringEnv = t => { const p = ((t % RING_EVERY) + RING_EVERY) % RING_EVERY; return p < RING_LEN ? Math.sin(Math.PI * p / RING_LEN) : 0; };
const bellAng = t => 0.55 * ringEnv(t) * Math.sin(t * 2 * Math.PI / 2.4);
const { smoothstep: sstep, clamp, lerp } = THREE.MathUtils, sm = (a, b, v) => sstep(v, a, b);
const V = (x, y, z) => new THREE.Vector3(x, y, z), V2 = (x, y) => new THREE.Vector2(x, y);

// ---------- textures ----------
const wrapped = t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
const veins = (g, r, W, H, n, { vertical = false, alpha = 0.3 } = {}) => {
  for (let i = 0; i < n; i++) {
    let x = r() * W, y = r() * H, a = vertical ? Math.PI / 2 + (r() - 0.5) * 0.6 : r() * 7;
    const pts = [[x, y]], len = 14 + r() * 26;
    for (let j = 0; j < len; j++) { a += (r() - 0.5) * 0.7; x += Math.cos(a) * W / 60; y += Math.sin(a) * W / 60; pts.push([x, y]); }
    g.strokeStyle = r() < 0.6 ? `rgba(120,132,132,${alpha})` : `rgba(190,130,100,${alpha})`; g.lineWidth = W / 512 * (1 + r() * 2.4);
    for (const dx of [-W, 0, W]) for (const dy of [-H, 0, H]) { g.beginPath(); pts.forEach(([px, py], k) => k ? g.lineTo(px + dx, py + dy) : g.moveTo(px + dx, py + dy)); g.stroke(); }
  }
};
// One storey of wall, 6 × 6 m: white marble courses laid between bands of grey-green or rose, with odd stones, patches,
// iron cramps, and rain stains that run true to the world and so slant across a leaning wall.
function storeyTex(seed, bands, band = C.green) {
  return wrapped(canvasTex(1024, 1024, (g, W) => {
    const r = rng(seed), m = W / STOREY, Y = y => W - y * m, tone = (hex, k) => '#' + new THREE.Color(hex).multiplyScalar(k).getHexString();
    g.fillStyle = C.marble; g.fillRect(0, 0, W, W);
    const rows = []; let y0 = 0;
    for (const [y, h] of [...bands, [STOREY, 0]]) { const n = Math.max(1, Math.round((y - y0) / 0.56)); for (let i = 0; i < n; i++) rows.push([y0 + (y - y0) * i / n, (y - y0) / n]); if (h) rows.push([y, h, true]); y0 = y + h; }
    for (const [y, h, isBand] of rows) {
      const cuts = []; let x = r() * 0.8; while (x < STOREY - 0.35) { cuts.push(x); x += isBand ? 0.9 + r() * 1.1 : 0.6 + r() * 1.1; }
      cuts.forEach((c, i) => {
        const e = cuts[i + 1] ?? cuts[0] + STOREY, q = r();
        g.fillStyle = isBand ? tone(band, 0.94 + r() * 0.14) : q < 0.72 ? tone(C.marble, 0.97 + r() * 0.05) : q < 0.9 ? '#F3E9D6' : q < 0.95 ? '#F3DCCB' : '#E0E5DC';
        for (const o of [0, -STOREY]) g.fillRect((c + o) * m, Y(y + h), (e - c) * m, h * m);
      });
      for (const c of cuts) { g.fillStyle = 'rgba(140,118,88,0.6)'; g.fillRect(c * m - 1.5, Y(y + h), 3, h * m); }
      g.fillStyle = 'rgba(140,118,88,0.7)'; g.fillRect(0, Y(y) - 2, W, 3); g.fillStyle = 'rgba(255,255,255,0.7)'; g.fillRect(0, Y(y) + 1, W, 2.5);
    }
    veins(g, r, W, W, 10);
    for (let i = 0; i < 5; i++) { // let-in patches of newer stone
      const x = 40 + r() * (W - 160), y = 60 + r() * (W - 200), w = 34 + r() * 46, h = 26 + r() * 34;
      g.fillStyle = r() < 0.5 ? '#FFFBF0' : C.honey; g.fillRect(x, y, w, h); g.strokeStyle = 'rgba(120,98,72,0.75)'; g.lineWidth = 2.5; g.strokeRect(x, y, w, h);
    }
    for (let i = 0; i < 3; i++) { // cracks, each held by a cramp
      let x = 80 + r() * (W - 160), y = 100 + r() * (W - 420);
      g.strokeStyle = 'rgba(92,72,58,0.8)'; g.lineWidth = 3.4; g.lineJoin = 'round'; g.beginPath(); g.moveTo(x, y);
      for (let j = 0; j < 7; j++) { x += (r() - 0.5) * 46; y += 20 + r() * 22; g.lineTo(x, y); if (j === 3) { g.stroke(); g.fillStyle = '#5A4A44'; g.fillRect(x - 24, y - 5, 48, 9); g.fillRect(x - 26, y - 8, 9, 15); g.fillRect(x + 17, y - 8, 9, 15); g.fillStyle = 'rgba(180,104,60,0.35)'; g.fillRect(x - 24, y + 5, 7, 60); g.fillRect(x + 18, y + 5, 6, 44); g.beginPath(); g.moveTo(x, y); } }
      g.stroke();
    }
    for (let i = 0; i < 15; i++) { // rain stains
      const x = r() * W, top = r() < 0.5 ? Y(5.5) : r() * W * 0.6, w = 8 + r() * 26, L = 120 + r() * 330, sl = Math.tan(LEAN) * L, gr = g.createLinearGradient(0, top, 0, top + L), dark = r() < 0.7;
      gr.addColorStop(0, dark ? 'rgba(134,120,98,0.42)' : 'rgba(205,150,90,0.4)'); gr.addColorStop(1, 'rgba(160,140,110,0)'); g.fillStyle = gr;
      for (const o of [0, -W]) { g.beginPath(); g.moveTo(x + o, top); g.lineTo(x + w + o, top); g.lineTo(x + w * 0.6 + sl + o, top + L); g.lineTo(x + w * 0.3 + sl + o, top + L); g.fill(); }
    }
    const gr = g.createLinearGradient(0, W - 70, 0, W); gr.addColorStop(0, 'rgba(150,130,92,0)'); gr.addColorStop(1, 'rgba(150,130,92,0.6)'); g.fillStyle = gr; g.fillRect(0, W - 70, W, 70);
  }));
}
const veinTex = (seed, o) => wrapped(canvasTex(512, 512, (g, W, H) => {
  const r = rng(seed); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 16; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '214,190,150' : '196,200,196'},0.22)`; const x = r() * W, y = r() * H, a = 30 + r() * 80, b = o.vertical ? a * 2.2 : a * 0.6; for (const dx of [-W, 0, W]) for (const dy of [-H, 0, H]) { g.beginPath(); g.ellipse(x + dx, y + dy, a * 0.6, b, 0.3, 0, 7); g.fill(); } }
  veins(g, r, W, H, o.n ?? 14, o);
}));
// Eight inlay patterns in white, grey-green and rose marble, for roundels and lozenges alike.
const intarsiaTex = () => canvasTex(1024, 512, g => {
  const w = C.marble, a = C.greenDark, b = C.rose, S = 256;
  const poly = (n, r1, r2, col, rot = 0) => { g.fillStyle = col; g.beginPath(); for (let i = 0; i < n * 2; i++) { const t = rot + i * Math.PI / n, r = i % 2 ? r2 : r1; g.lineTo(Math.cos(t) * r, Math.sin(t) * r); } g.fill(); };
  const disc = (r, col, x = 0, y = 0) => { g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
  const draw = [
    () => { poly(8, 122, 58, w); poly(8, 74, 40, b, Math.PI / 8); disc(30, w); disc(15, a); },
    () => { for (let i = 0; i < 8; i++) { g.save(); g.rotate(i * Math.PI / 4); g.fillStyle = i % 2 ? b : w; g.beginPath(); g.ellipse(66, 0, 50, 21, 0, 0, 7); g.fill(); g.restore(); } disc(22, w); disc(11, a); },
    () => { for (let y = -4; y < 4; y++) for (let x = -4; x < 4; x++) { g.fillStyle = (x + y) & 1 ? w : (x & 3) === 1 ? b : a; g.beginPath(); g.moveTo(x * 34, y * 34); g.lineTo(x * 34 + 34, y * 34); g.lineTo(x * 34, y * 34 + 34); g.fill(); g.fillStyle = (x + y) & 1 ? a : w; g.beginPath(); g.moveTo(x * 34 + 34, y * 34 + 34); g.lineTo(x * 34 + 34, y * 34); g.lineTo(x * 34, y * 34 + 34); g.fill(); } },
    () => { g.lineWidth = 15; for (let i = 0; i < 6; i++) { g.strokeStyle = i % 2 ? w : b; g.beginPath(); g.arc(Math.cos(i * Math.PI / 3) * 48, Math.sin(i * Math.PI / 3) * 48, 48, 0, 7); g.stroke(); } disc(18, w); },
    () => { for (const [r, c] of [[170, w], [136, a], [108, b], [78, w], [48, a], [22, w]]) { g.fillStyle = c; g.beginPath(); g.moveTo(r, 0); g.lineTo(0, r); g.lineTo(-r, 0); g.lineTo(0, -r); g.fill(); } },
    () => { for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? w : i % 4 ? a : b; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 190, i * Math.PI / 8, (i + 1) * Math.PI / 8); g.fill(); } disc(44, w); poly(6, 40, 20, a); },
    () => { poly(4, 130, 40, w, Math.PI / 4); poly(4, 118, 34, b); disc(34, a); disc(22, w); for (let i = 0; i < 4; i++) disc(13, w, Math.cos(i * Math.PI / 2) * 100, Math.sin(i * Math.PI / 2) * 100); },
    () => { for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) { g.save(); g.translate(x * 52 + (y & 1) * 26, y * 45); poly(3, 28, 14, (x + y) % 3 ? w : b, Math.PI / 6); g.restore(); } },
  ];
  draw.forEach((f, i) => { g.save(); g.beginPath(); g.rect(i % 4 * S, (i >> 2) * S, S, S); g.clip(); g.translate(i % 4 * S + S / 2, (i >> 2) * S + S / 2); g.fillStyle = a; g.fillRect(-S / 2, -S / 2, S, S); f(); g.restore(); });
  for (let i = 0; i < 6; i++) { if (i === 4) continue; g.save(); g.translate(i % 4 * S + S / 2, (i >> 2) * S + S / 2); for (const [r, w2, c] of [[111, 26, C.marble], [97, 5, '#4A3F38'], [124, 6, '#4A3F38']]) { g.strokeStyle = c; g.lineWidth = w2; g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke(); } g.restore(); }
});
const friezeTex = () => wrapped(canvasTex(512, 128, (g, W, H) => { // a running band of lozenges and triangles, 1.2 m to the tile
  g.fillStyle = C.greenDark; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 4; i++) { const x = i * 128 + 64; for (const [w, h, c] of [[60, 52, C.marble], [38, 33, i % 2 ? C.rose : C.green], [16, 14, C.marble]]) { g.fillStyle = c; g.beginPath(); g.moveTo(x - w, 64); g.lineTo(x, 64 - h); g.lineTo(x + w, 64); g.lineTo(x, 64 + h); g.fill(); } }
  g.fillStyle = C.marble; g.fillRect(0, 0, W, 9); g.fillRect(0, H - 9, W, 9);
}));
const woodTex = () => wrapped(canvasTex(256, 512, (g, W, H) => {
  const r = rng(77); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 26; i++) { g.strokeStyle = `rgba(92,54,28,${0.18 + r() * 0.35})`; g.lineWidth = 2 + r() * 6; let x = r() * W; g.beginPath(); g.moveTo(x, 0); for (let y = 0; y <= H; y += 64) { g.lineTo(x + Math.sin(y / H * 6.283 + i) * 7, y); } g.stroke(); }
  for (let i = 0; i < 3; i++) { const x = 30 + r() * 190, y = 60 + r() * 390; g.fillStyle = 'rgba(92,54,28,0.75)'; g.beginPath(); g.ellipse(x, y, 9, 15, 0, 0, 7); g.fill(); g.strokeStyle = 'rgba(92,54,28,0.5)'; g.lineWidth = 3; g.beginPath(); g.ellipse(x, y, 18, 30, 0, 0, 7); g.stroke(); }
}));
const textTex = (w, h, bg, fg, lines, size, font = FONT) => canvasTex(w, h, (g, W, H) => {
  g.fillStyle = bg; g.fillRect(0, 0, W, H); g.strokeStyle = fg; g.lineWidth = H * 0.03; g.strokeRect(H * 0.05, H * 0.05, W - H * 0.1, H * 0.9);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  lines.forEach((t, i) => { g.font = `${i ? size * 0.62 : size}px ${font}`; g.fillText(t, W / 2, H * (0.1 + 0.8 * (i + 0.5) / lines.length), W * 0.88); });
});
const BELLS = ["L'ASSUNTA", 'IL CROCIFISSO', 'SAN RANIERI', 'LA TERZA', 'LA PASQUERECCIA', 'IL VESPRUCCIO', 'DAL POZZO'];
const bellTex = () => canvasTex(1024, 448, (g, W, H) => {
  g.fillStyle = C.bronze; g.fillRect(0, 0, W, H); g.fillStyle = '#F3CF7C'; g.font = `36px ${FONT}`; g.textBaseline = 'middle'; g.textAlign = 'center';
  BELLS.forEach((n, i) => { for (const x of [W / 4, W * 3 / 4]) { g.fillText(n, x, i * 64 + 34, W * 0.28); } for (const x of [0, W / 2, W]) g.fillText('✚', x, i * 64 + 34); });
});
const tarpTex = () => canvasTex(512, 512, (g, W, H) => {
  g.fillStyle = C.tarp; g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(255,255,255,0.13)'; for (let x = 0; x < W; x += 16) g.fillRect(x, 0, 3, H); for (let y = 0; y < H; y += 16) g.fillRect(0, y, W, 3);
  g.fillStyle = '#5BAA74'; g.fillRect(300, 40, 90, 76); g.fillRect(60, 360, 70, 90); g.strokeStyle = '#2B6A41'; g.lineWidth = 4; g.setLineDash([10, 8]); g.strokeRect(300, 40, 90, 76); g.strokeRect(60, 360, 70, 90);
  g.fillStyle = '#F4F1E6'; g.fillRect(0, H * 0.36, W, H * 0.2); g.fillStyle = C.red; g.fillRect(0, H * 0.36, W, 7); g.fillRect(0, H * 0.56 - 7, W, 7);
  g.fillStyle = '#2B2B2B'; g.font = `58px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('LAVORI IN CORSO', W / 2, H * 0.46, W * 0.9);
});
// The three closed storeys are flat from the gallery floor up into the arches, only the capitals stand out; one bay is 256 px.
const PANEL = 4.85, LOW = 608, BAY = 256, PH = Math.round(PANEL / (7.06 * 12 * Math.PI / 180) * BAY);
const panelTex = (bays, draw) => wrapped(canvasTex(bays * BAY, PH, (g, W, H) => draw(g, W, H, rng(bays * 7))));
// II: while the shafts are being cleaned, a cloth hangs in front of them with their portrait on it
const printTex = () => panelTex(8, (g, W, H, r) => {
  const ink = a => `rgba(58,104,122,${a})`, L = (x1, y1, x2, y2, w = 3, a = 0.75) => { g.strokeStyle = ink(a); g.lineWidth = w; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); };
  g.fillStyle = '#F3EBD9'; g.fillRect(0, 0, W, H);
  for (let b = 0; b < 8; b++) {
    const x = b * BAY, cx = x + BAY / 2; // a column stands at cx, the bays open either side of it
    g.fillStyle = ink(0.2); g.fillRect(x, 0, BAY, H - 34); g.fillStyle = ink(0.12); g.fillRect(x + 40, 0, BAY - 80, H - 34);
    for (let y = 26; y < H - 40; y += 30) L(x, y, x + BAY, y, 1.5, 0.22);
    g.fillStyle = '#F8F3E6'; g.fillRect(cx - 30, 0, 60, H - 62); g.fillRect(cx - 44, H - 62, 88, 28);
    g.fillStyle = ink(0.18); g.fillRect(cx + 10, 0, 20, H - 62);
    for (let i = 0; i < 6; i++) L(cx + 12 + i * 3, 0, cx + 12 + i * 3, H - 62, 1, 0.3);
    if (b % 3 === 1) for (let y = -60; y < H - 90; y += 44) L(cx - 30, y + 60, cx + 30, y + 18, 2.5, 0.6); else if (b % 3 === 2) for (const q of [-16, 0, 16]) L(cx + q, 0, cx + q, H - 62, 2, 0.45);
    L(cx - 30, 0, cx - 30, H - 62); L(cx + 30, 0, cx + 30, H - 62); for (const y of [62, 48, 34]) L(cx - 44, H - y, cx + 44, H - y, y === 48 ? 2 : 3); L(cx - 44, H - 62, cx - 44, H - 34); L(cx + 44, H - 62, cx + 44, H - 34);
  }
  g.fillStyle = '#F8F3E6'; g.fillRect(0, H - 34, W, 34); L(0, H - 34, W, H - 34);
  const tag = (x, y, t, size, col = '#B3282D') => { g.fillStyle = '#F8F3E6'; g.font = `${size}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; const w = g.measureText(t).width; g.fillRect(x - w / 2 - 14, y - size * 0.7, w + 28, size * 1.4); g.strokeStyle = col; g.lineWidth = 4; g.strokeRect(x - w / 2 - 14, y - size * 0.7, w + 28, size * 1.4); g.fillStyle = col; g.fillText(t, x, y + 2); };
  tag(BAY * 1.62, H - 360, 'TORNO SUBITO', 52); tag(BAY * 6.5, H - 400, 'QUI SOTTO: DRITTA', 44, '#3A687A');
  // seams, folds and the brass eyelets it is laced by
  for (let b = 0; b <= 8; b += 2) { g.fillStyle = 'rgba(150,120,80,0.35)'; g.fillRect(b * BAY - 3, 0, 6, H); }
  for (let i = 0; i < 26; i++) { const x = r() * W, l = 60 + r() * 240, up = r() < 0.5; g.fillStyle = `rgba(120,95,60,${0.06 + r() * 0.09})`; g.beginPath(); g.moveTo(x - 9, up ? 0 : H); g.lineTo(x + 9, up ? 0 : H); g.lineTo(x + (r() - 0.5) * 60, up ? l : H - l); g.fill(); }
  for (let x = 32; x < W; x += 64) for (const y of [H - 13]) { g.fillStyle = '#C79A3E'; g.beginPath(); g.arc(x, y, 7, 0, 7); g.fill(); g.fillStyle = '#5A4630'; g.beginPath(); g.arc(x, y, 3.2, 0, 7); g.fill(); }
});
// IV: after the crack of 1838 the arcade was bricked up flush, the shafts still showing in the wall
const brickTex = () => panelTex(4, (g, W, H, r) => {
  g.fillStyle = '#D9B08C'; g.fillRect(0, 0, W, H);
  const bh = 15, bw = 46, tones = ['#D08C6C', '#C98164', '#D79A78', '#C57A62', '#DDA684'];
  for (let j = 0; j * bh < H; j++) for (let i = -1; i * bw < W; i++) { g.fillStyle = tones[Math.floor(r() * 5)]; const x = i * bw + (j % 2) * 23; for (const o of [0, W]) g.fillRect(x + o + 1.2, j * bh + 1.2, bw - 2.4, bh - 2.4); }
  for (let i = 0; i < 9; i++) { const x = r() * W, y = r() * H; g.fillStyle = `rgba(243,232,212,${0.45 + r() * 0.4})`; for (const o of [-W, 0, W]) { g.beginPath(); for (let a = 0; a < 6.3; a += 0.45) { const q = 24 + r() * 46; g.lineTo(x + o + Math.cos(a) * q * 1.3, y + Math.sin(a) * q); } g.fill(); } }
  for (let b = 0; b < 4; b++) { const cx = (b + 0.5) * BAY; g.fillStyle = '#F6EEDD'; g.fillRect(cx - 30, 0, 60, H); g.fillStyle = 'rgba(126,151,138,0.28)'; g.fillRect(cx + 12, 0, 18, H); for (const y of [H * (0.28 + r() * 0.1), H * (0.62 + r() * 0.14)]) { g.fillStyle = 'rgba(140,118,88,0.6)'; g.fillRect(cx - 30, y, 60, 3); } g.fillStyle = 'rgba(110,70,50,0.75)'; g.fillRect(cx - 32, 0, 3, H); g.fillRect(cx + 29, 0, 3, H); }
  const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, 'rgba(90,60,50,0.22)'); gr.addColorStop(0.16, 'rgba(90,60,50,0)'); gr.addColorStop(0.85, 'rgba(120,130,80,0)'); gr.addColorStop(1, 'rgba(120,130,80,0.3)'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
});
// VI: the ringers' loggia was closed in and painted: the night procession of the boats under a sky of gilt stars
const frescoTex = () => panelTex(8, (g, W, top, r) => {
  const H = LOW, T = LOW - top; g.translate(0, -T);
  const sky = g.createLinearGradient(0, T, 0, H); sky.addColorStop(0, '#2F5C96'); sky.addColorStop(0.72, '#6D9CC0'); sky.addColorStop(0.78, '#E9C9A0'); g.fillStyle = sky; g.fillRect(0, T, W, top);
  const star = (x, y, q) => { g.fillStyle = C.gold; g.beginPath(); for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8, k = i % 2 ? q * 0.38 : q; g.lineTo(x + Math.sin(a) * k, y - Math.cos(a) * k); } g.fill(); };
  for (let j = -4; j < 5; j++) for (let i = 0; i < 24; i++) star((i + (j & 1) * 0.5 + 0.25) * W / 24, 34 + j * 66, 9);
  const hill = (y0, amp, col, f) => { g.fillStyle = col; g.beginPath(); g.moveTo(0, H); for (let x = 0; x <= W; x += 8) g.lineTo(x, y0 - amp * (0.5 + 0.5 * Math.sin(x / W * Math.PI * 2 * f + f))); g.lineTo(W, H); g.fill(); };
  hill(H * 0.72, 60, '#8FAE8C', 3); hill(H * 0.76, 40, '#6F9470', 5);
  for (let i = 0; i < 22; i++) { const x = r() * W, y = H * 0.7 - r() * 20, h = 26 + r() * 34; g.fillStyle = '#4C7558'; g.beginPath(); g.ellipse(x, y - h / 2, 6, h / 2, 0, 0, 7); g.fill(); }
  for (const x of [0.16, 0.43, 0.68, 0.93]) { const X = x * W, Y = H * 0.71; for (const [dx, w, h, c] of [[-44, 26, 40, '#F1DDC0'], [-18, 20, 74, '#E3A98B'], [2, 30, 50, '#F6EBD6'], [32, 18, 92, '#E8C79B']]) { g.fillStyle = c; g.fillRect(X + dx, Y - h, w, h + 14); g.fillStyle = C.roseDark; g.beginPath(); g.moveTo(X + dx - 3, Y - h); g.lineTo(X + dx + w / 2, Y - h - 12); g.lineTo(X + dx + w + 3, Y - h); g.fill(); g.fillStyle = '#7A5A4C'; g.fillRect(X + dx + w / 2 - 3, Y - h + 12, 6, 10); } }
  g.fillStyle = '#3F7C95'; g.fillRect(0, H * 0.78, W, H); g.strokeStyle = 'rgba(240,235,215,0.6)'; g.lineWidth = 3;
  for (let j = 0; j < 6; j++) for (let x = (j % 2) * 26; x < W; x += 52) { g.beginPath(); g.arc(x, H * 0.82 + j * 19, 17, 0.4, 2.7); g.stroke(); }
  const robes = ['#C8553D', '#F1E3C6', '#6A8F5B', '#D9A441', '#8C5B8A', '#E59A7B'];
  for (let b = 0; b < 4; b++) {
    const X = (b + 0.5) * W / 4 + (r() - 0.5) * 40, Y = H * 0.87;
    for (let i = 0; i < 5; i++) { const x = X - 92 + i * 46, h = 80 + (i % 2) * 10; g.fillStyle = robes[(b * 5 + i) % 6]; g.beginPath(); g.moveTo(x - 17, Y); g.quadraticCurveTo(x - 15, Y - h, x, Y - h); g.quadraticCurveTo(x + 15, Y - h, x + 17, Y); g.fill(); g.strokeStyle = 'rgba(60,40,40,0.55)'; g.lineWidth = 2.5; g.stroke(); g.fillStyle = C.gold; g.beginPath(); g.arc(x, Y - h - 10, 18, 0, 7); g.fill(); g.fillStyle = '#EFC7A3'; g.beginPath(); g.ellipse(x, Y - h - 8, 10, 12.5, 0, 0, 7); g.fill(); g.fillStyle = '#4A342C'; g.fillRect(x - 5, Y - h - 10, 3, 3); g.fillRect(x + 3, Y - h - 10, 3, 3); g.fillRect(x - 3, Y - h - 2, 6, 2); g.strokeStyle = '#8A5E3C'; g.lineWidth = 4; g.beginPath(); g.moveTo(x + 14, Y - 10); g.lineTo(x + 20, Y - h - 34); g.stroke(); g.fillStyle = '#FFF1B8'; g.beginPath(); g.ellipse(x + 20, Y - h - 42, 5, 10, 0, 0, 7); g.fill(); }
    g.fillStyle = '#9A5F3E'; g.beginPath(); g.moveTo(X - 160, Y - 40); g.quadraticCurveTo(X - 128, Y + 34, X - 70, Y + 34); g.lineTo(X + 80, Y + 34); g.quadraticCurveTo(X + 138, Y + 30, X + 168, Y - 52); g.quadraticCurveTo(X + 126, Y - 6, X + 90, Y - 6); g.lineTo(X - 90, Y - 6); g.quadraticCurveTo(X - 130, Y - 8, X - 160, Y - 40); g.fill(); g.strokeStyle = '#5E3828'; g.lineWidth = 4; g.stroke(); g.strokeStyle = C.gold; g.lineWidth = 5; g.beginPath(); g.moveTo(X - 100, Y + 8); g.lineTo(X + 104, Y + 8); g.stroke();
  }
  for (const y of [H - 5]) { g.fillStyle = '#B9705E'; g.fillRect(0, y - 8, W, 16); g.fillStyle = C.gold; g.fillRect(0, y + (y < 9 ? 8 : -12), W, 4); }
  veins(g, r, W, H, 9, { alpha: 0.3 }); // hair cracks, and plaster where the paint has gone
  for (let i = 0; i < 7; i++) { const x = r() * W, y = H * (0.1 + r() * 0.85), q = 10 + r() * 24; g.fillStyle = '#EADCC2'; g.beginPath(); for (let a = 0; a < 6.3; a += 0.5) g.lineTo(x + Math.cos(a) * q * (0.7 + r() * 0.7) * 1.5, y + Math.sin(a) * q * (0.6 + r() * 0.6)); g.fill(); }
});
const flagTex = () => canvasTex(384, 256, (g, W, H) => { // the Pisan cross
  g.fillStyle = C.red; g.fillRect(0, 0, W, H); g.fillStyle = '#fff'; g.translate(W / 2, H / 2);
  for (let i = 0; i < 4; i++) { g.rotate(Math.PI / 2); g.beginPath(); g.moveTo(-9, 0); g.lineTo(-24, 74); g.lineTo(24, 74); g.lineTo(9, 0); g.fill(); for (const [x, y] of [[-27, 74], [27, 74], [0, 88]]) { g.beginPath(); g.arc(x, y, 11, 0, 7); g.fill(); } }
});

// ---------- geometry ----------
const made = new Map(); // equal stones are cut once
const block = (...a) => { const id = JSON.stringify(a); return (made.get(id) ?? made.set(id, cut(...a)).get(id)).clone(); };
// wrap a piece drawn flat (x along the wall, y up, z outward) onto the cylinder of radius R, centred at angle phi
function bend(g, R, phi) {
  const p = g.attributes.position, n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const th = phi + p.getX(i) / R, r = R + p.getZ(i), s = Math.sin(th), c = Math.cos(th), nx = n.getX(i), nz = n.getZ(i);
    p.setXYZ(i, r * s, p.getY(i), r * c); n.setXYZ(i, nx * c + nz * s, n.getY(i), -nx * s + nz * c);
  }
  return g;
}
const line = (out, a, b, step = 0.12) => { const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step)); for (let i = 0; i < n; i++) out.push(V2(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n)); };
const loop = (corners, step) => { const out = []; corners.forEach((c, i) => line(out, c, corners[(i + 1) % corners.length], step)); return out; };
const arc = (out, cx, cy, r, a0, a1, n = 22) => { for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; out.push(V2(cx + r * Math.cos(a), cy + r * Math.sin(a))); } };
const mapUV = (g, fn) => { const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, ...fn(u.getX(i), u.getY(i))); return g; };
function bentShape(shape, R, depth, phi, y0, uv = (x, y) => [x / TILE, y / TILE]) {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 22 }), p = g.attributes.position; let i = 0;
  return bend(mapUV(g, () => { const q = i++; return uv(p.getX(q) + p.getZ(q), p.getY(q)); }).translate(0, y0, 0), R, phi);
}
const diamond = (cx, cy, hw, hh, step = 0.1) => loop([[cx, cy - hh], [cx + hw, cy], [cx, cy + hh], [cx - hw, cy]], step);
const archPath = (ro, y0, ys) => { const pts = []; line(pts, [ro, y0], [ro, ys]); arc(pts, 0, ys, ro, 0, Math.PI); line(pts, [-ro, ys], [-ro, y0]); line(pts, [-ro, y0], [ro, y0]); return pts; };
const tint = (g, col) => paint(g, (c => () => c)(new THREE.Color(col)));
const smooth = (pts, n = 5) => new THREE.SplineCurve([...pts, pts[0]].map(p => V2(...p))).getPoints(pts.length * n).slice(0, -1).map(p => [p.x, p.y]);

// a profile's segments with a normal at each end: soft where it curves, crisp where it turns
function segsOf(prof) {
  const S = prof.slice(1).map((b, i) => { const a = prof[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return { a, b, L, n: [(b[1] - a[1]) / L, (a[0] - b[0]) / L] }; });
  const soft = (p, q, own) => { if (!p || !q || p.n[0] * q.n[0] + p.n[1] * q.n[1] < 0.72) return own; const x = p.n[0] + q.n[0], y = p.n[1] + q.n[1], l = Math.hypot(x, y); return [x / l, y / l]; };
  return S.map((s, i) => ({ ...s, na: soft(S[i - 1], s, s.n), nb: soft(s, S[i + 1], s.n) }));
}
const gridGeo = (pos, nor, uv, col, idx) => {
  const g = new THREE.BufferGeometry();
  for (const [k, a, n] of [['position', pos, 3], ['normal', nor, 3], ['uv', uv, 2], ['color', col, 3]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, n));
  g.setIndex(idx); return g;
};
// how marble ages on this tower: lichen and dust on what faces up, cool shade below, blotches and drips between
const _c = new THREE.Color(), DIRT = new THREE.Color(C.dirt), LICHEN = new THREE.Color('#C9B56F');
function aged(base, s, y, ny, seed) {
  const f = fbm(s * 0.55 + seed * 7, y * 0.7, seed);
  _c.copy(base).multiplyScalar(1 + Math.round(f * 3) / 3 * 0.16);
  if (ny > 0.6) f > 0.12 ? _c.lerp(LICHEN, 0.55) : _c.multiplyScalar(1.03); else if (ny < -0.5) _c.multiplyScalar(0.8); else if (noise(s * 1.9 + y * 0.07, seed * 3) > 0.42) _c.lerp(DIRT, 0.4);
  return _c;
}
// a moulding [[radius, y], ...] carried round the tower from angle a0 to a1, its outer lip chipped here and there
function ringGeo(prof, { a0 = -FRONT, a1 = FRONT, step = 0.14, base = C.marble, seed = 1, chip = 0.05, uv, plain = false } = {}) {
  const rm = Math.max(...prof.map(p => p[0])), n = Math.max(8, Math.ceil((a1 - a0) * rm / step)), pos = [], nor = [], tex = [], col = [], idx = [], b = new THREE.Color(base);
  const bite = Array.from({ length: n + 1 }, (_, i) => { const s = (a0 + (a1 - a0) * i / n) * rm; return chip * Math.max(0, noise(s * 1.7, seed * 11.3) - 0.45) / 0.55 + 0.006 * noise(s * 0.9, seed); });
  let len = 0;
  for (const S of segsOf(prof)) {
    const o = pos.length / 3;
    for (let i = 0; i <= n; i++) {
      const a = a0 + (a1 - a0) * i / n, s = Math.sin(a), c = Math.cos(a);
      for (const [p, m, v] of [[S.a, S.na, len], [S.b, S.nb, len + S.L]]) {
        const r = p[0] - (p[0] > rm - 0.03 ? bite[i] : 0);
        pos.push(r * s, p[1], r * c); nor.push(m[0] * s, m[1], m[0] * c); tex.push(...(uv ? uv(a * p[0], p[1]) : [a * rm / TILE, v / TILE]));
        plain ? col.push(b.r, b.g, b.b) : aged(b, a * rm, p[1], m[1], seed).toArray(col, col.length);
      }
    }
    for (let i = 0; i < n; i++) { const q = o + i * 2; idx.push(q, q + 2, q + 3, q, q + 3, q + 1); }
    len += S.L;
  }
  return gridGeo(pos, nor, tex, col, idx);
}
// an arch moulding: profile [[radius, z], ...] from the inner edge outwards, in n voussoirs of alternating marble
function archGeo(prof, { n = 13, colors = [C.marble, C.green], key, sub = 2 } = {}) {
  const S = segsOf(prof), pos = [], nor = [], tex = [], col = [], idx = [], cs = colors.map(c => new THREE.Color(c)), kc = key && new THREE.Color(key);
  for (let j = 0; j < n; j++) {
    const c = kc && j === n >> 1 ? kc : cs[Math.abs(j - (n >> 1)) % cs.length];
    for (const s of S) {
      const o = pos.length / 3;
      for (let i = 0; i <= sub; i++) { const a = Math.PI * (j + i / sub) / n, x = Math.cos(a), y = Math.sin(a); for (const [p, m] of [[s.a, s.na], [s.b, s.nb]]) { pos.push(p[0] * x, p[0] * y, p[1]); nor.push(-m[0] * x, -m[0] * y, -m[1]); tex.push(p[0] * x / TILE + j * 0.37, p[0] * y / TILE); col.push(c.r, c.g, c.b); } }
      for (let i = 0; i < sub; i++) { const q = o + i * 2; idx.push(q, q + 1, q + 3, q, q + 3, q + 2); }
    }
  }
  return gridGeo(pos, nor, tex, col, idx);
}
// a carved leaf standing on its root, tip curling towards +z
function leaf(w, h, { curl = 0.45, thick = 0.16, lobes = 0.12, seg = [8, 6] } = {}) {
  const g = new THREE.SphereGeometry(0.5, ...seg), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getY(i) + 0.5, a = Math.atan2(p.getZ(i), p.getX(i)), k = Math.sin(Math.PI * Math.min(1, 0.12 + u * 0.88)) ** 0.7 * (1 + lobes * Math.cos(u * 20)), x = Math.cos(a) * w / 2 * k;
    p.setXYZ(i, x, h * (u - curl * 0.55 * Math.max(0, u - 0.68) ** 2 * 6), Math.sin(a) * w * thick * k + curl * h * u ** 3 - Math.abs(x) * 0.25);
  }
  g.computeVertexNormals(); return g;
}
// heads carved from a ball by bumps [x, y, width, amount]
function head(bumps, seg = [18, 14]) {
  const g = new THREE.SphereGeometry(0.5, ...seg).rotateY(-Math.PI / 2), p = g.attributes.position, d = V();
  for (let i = 0; i < p.count; i++) {
    d.fromBufferAttribute(p, i).multiplyScalar(2); let k = 1;
    if (d.z > -0.2) for (const [x, y, w, a, wy = w] of bumps) k += a * Math.exp(-(((d.x - x) / w) ** 2) - ((d.y - y) / wy) ** 2);
    p.setXYZ(i, d.x * k / 2, d.y * k / 2, d.z * k / 2);
  }
  g.computeVertexNormals(); return g;
}
const HUMAN = [[0, 0.02, 0.13, 0.34, 0.2], [-0.32, 0.18, 0.16, -0.13, 0.1], [0.32, 0.18, 0.16, -0.13, 0.1], [0, 0.36, 0.6, 0.07, 0.1], [0, -0.32, 0.26, -0.07, 0.05], [0, -0.46, 0.2, 0.1, 0.08], [0, -0.75, 0.3, 0.18]];
const EYES = (g, col, y = 0.1, x = 0.3, s = 0.09) => [tint(g, C.marble), ...[-1, 1].map(q => tint(new THREE.SphereGeometry(s, 7, 5).translate(q * x * 0.82, y, 0.4), col))];
const LION = [[0, -0.22, 0.34, 0.42], [0, -0.02, 0.14, 0.24], [-0.36, 0.24, 0.15, -0.15, 0.1], [0.36, 0.24, 0.15, -0.15, 0.1], [-0.62, 0.68, 0.16, 0.42], [0.62, 0.68, 0.16, 0.42], [0, -0.4, 0.3, -0.16, 0.06]];
const mane = () => { const g = new THREE.SphereGeometry(0.5, 18, 6), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), a = Math.atan2(y, x), k = 1.3 * (1 + 0.13 * Math.cos(9 * a)); p.setXYZ(i, x * k, y * k, p.getZ(i) * 0.7 - 0.14); } g.computeVertexNormals(); return g; };
const lionHead = (s = 1) => place(join([...EYES(head(LION, [14, 10]), '#6B5648', 0.13, 0.24, 0.07), tint(place(new THREE.SphereGeometry(0.5, 8, 6), 0, -0.02, 0.62, { sx: 0.2, sy: 0.12, sz: 0.14 }), '#8A705C'), tint(mane(), C.honey)]), 0, 0, 0, { s });
const manHead = (s = 1, hair = 0) => place(join([...EYES(place(head(HUMAN, [14, 10]), 0, 0, 0, { sx: 0.82 }), '#6B5648', 0.09, 0.2, 0.06), tint(place(new THREE.SphereGeometry(0.5, 8, 5), 0, -0.2, 0.43, { sx: 0.24, sy: 0.05, sz: 0.1 }), '#8A705C'), tint(place(new THREE.SphereGeometry(0.5, 12, 6, 0, 6.3, 0, 1.5 + hair * 0.3), 0, 0.04, -0.09, { sx: 0.98, sy: 1.12, sz: 1.04 }), C.honey)]), 0, 0, 0, { s });

// Columns: a lathe whose radius may also turn with the angle, so shafts can be round, fluted, twisted or eight-sided.
const SEG = { plain: [16, 4], fluted: [36, 3], spiral: [24, 26], octagon: [8, 3], rope: [25, 26] };
function shaft(kind, r, h) {
  if (kind === 'knot') { // the "colonna annodata": two slim shafts tied together half way up
    const tie = s => tubeGeo(Array.from({ length: 25 }, (_, i) => { const t = i / 24, k = clamp((t - 0.38) / 0.24, 0, 1), a = k * Math.PI * 2, b = 1 + Math.sin(k * Math.PI) * 0.9; return V(s * r * 0.52 * Math.cos(a) * b, t * h, s * r * 0.8 * Math.sin(a)); }), [r * 0.5, r * 0.45], { seg: 10, rings: 36 });
    return join([tie(1), tie(-1), ...[0.03, 0.97].map(t => turned([[0, -0.05], [r * 1.05, -0.05], [r * 1.1, 0], [r * 1.05, 0.05], [0, 0.05]], 16).translate(0, t * h, 0))]);
  }
  const [n, m] = SEG[kind], pos = [], tex = [], idx = [], f = {
    plain: () => 1, octagon: () => 1.05, fluted: (a, t) => t < 0.03 || t > 0.97 ? 1 : 1 - 0.11 * Math.max(0, Math.cos(a * 6)) ** 0.6,
    spiral: (a, t) => 0.93 + 0.17 * Math.cos(a * 4 - t * h * 5.2), rope: (a, t) => 0.9 + 0.13 * Math.abs(Math.cos(a * 2.5 + t * h * 4)),
  }[kind];
  for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) {
    const t = j / m, a = Math.PI + i / n * Math.PI * 2, q = r * (1 + 0.05 * Math.sin(t * Math.PI) - 0.1 * t) * f(a, t);
    pos.push(Math.sin(a) * q, t * h, Math.cos(a) * q); tex.push(i / n * 2, t * h / 1.6);
  }
  for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, b = a + n + 1; idx.push(a, a + 1, b + 1, a, b + 1, b); }
  let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(tex, 2)); g.setIndex(idx);
  if (kind === 'octagon') g = crease(g, 0.4); else g.computeVertexNormals();
  return g;
}
// Capitals for a shaft of radius 0.17: a bell of stone under a hollow-sided abacus, 0.5 m in all, each kind with its own carving.
const CAPH = 0.5;
function capital(kind) {
  const X = [], G = [turned([[0.13, 0], [0.18, 0.005], [0.195, 0.03], [0.175, 0.055], [0.155, 0.07], [0.165, 0.2], [0.195, 0.32], [0.25, 0.42]], 14)];
  const round = (g, a, r, y, o = {}, to = G) => to.push(place(g, Math.sin(a) * r, y, Math.cos(a) * r, { ry: a, ...o }));
  const ab = []; for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2, rot = (x, y) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]; ab.push(rot(0.25, -0.2), rot(0.215, 0), rot(0.25, 0.2), rot(0.2, 0.25)); }
  G.push(plate(ab, 0.08, { bevel: 0.016, angle: 0.5 }).rotateX(-Math.PI / 2).translate(0, 0.46, 0));
  const low = leaf(0.15, 0.21, { curl: 0.5 }), tall = leaf(0.17, 0.35, { curl: 0.42 }), curlBall = new THREE.SphereGeometry(0.048, 8, 6);
  const tier = (g, n, r, y, off = 0) => { for (let i = 0; i < n; i++) round(g, (i - (n - 1) / 2) * 0.785 + off, r, y); };
  const corners = f => { for (const a of [-0.785, 0.785]) f(a); };
  if (kind === 'acanthus') { tier(low, 5, 0.16, 0.06); corners(a => { round(tall, a, 0.16, 0.07); round(curlBall, a, 0.3, 0.375); }); for (const a of [-1.571, 0, 1.571]) round(place(low, 0, 0, 0, { s: 0.8 }), a, 0.19, 0.24); round(turned([[0.05, 0.01], [0.03, 0.03], [0, 0.035]], 8).rotateX(Math.PI / 2), 0, 0.245, 0.45); }
  if (kind === 'heads') { tier(low, 5, 0.16, 0.06); corners(a => round(tall, a, 0.16, 0.07)); round(manHead(0.24), 0, 0.23, 0.3, {}, X); for (const s of [-1, 1]) round(manHead(0.19, 1), s * 1.571, 0.22, 0.31, {}, X); }
  if (kind === 'lions') { tier(low, 3, 0.16, 0.04, 0); for (const s of [-1, 1]) round(lionHead(0.2), s * 0.72, 0.235, 0.29, {}, X); round(place(leaf(0.13, 0.3, { curl: 0.3 }), 0, 0, 0), 0, 0.17, 0.12); for (const s of [-1, 1]) round(tall, s * 2.1, 0.16, 0.07); }
  if (kind === 'eagle') {
    tier(low, 5, 0.16, 0.04);
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) round(leaf(0.075, 0.27 - i * 0.02, { curl: 0.12, lobes: 0 }), s * 0.12, 0.205 + i * 0.006, 0.2, { rz: -s * (0.55 + i * 0.34), sx: 1 });
    round(place(new THREE.SphereGeometry(0.5, 12, 9), 0, 0, 0, { sx: 0.14, sy: 0.25, sz: 0.13 }), 0, 0.225, 0.24); round(place(new THREE.SphereGeometry(0.052, 10, 8), 0, 0, 0), 0, 0.27, 0.385); round(new THREE.ConeGeometry(0.022, 0.06, 6).rotateX(2), 0, 0.325, 0.375);
    corners(a => round(curlBall, a, 0.27, 0.39));
  }
  if (kind === 'crockets') { tier(leaf(0.2, 0.36, { curl: 0.36, lobes: 0 }), 5, 0.155, 0.06); for (let i = -2; i <= 2; i++) round(place(curlBall, 0, 0, 0, { s: 1.15 }), i * 0.785, 0.27, 0.365); tier(leaf(0.1, 0.16, { curl: 0.2, lobes: 0 }), 4, 0.17, 0.06); }
  return join([weather(join(G), '#FFFFFF', { blotch: 0.05, under: 0.8, size: 0.3 }), ...X]);
}
// an Attic base on its plinth
function colBase() {
  const G = [block(0.52, 0.09, 0.52, { bevel: 0.02 }).translate(0, 0.045, 0), turned([[0.24, 0.085], [0.262, 0.115], [0.24, 0.15], [0.205, 0.158], [0.193, 0.185], [0.205, 0.21], [0.222, 0.228], [0.205, 0.25], [0.175, 0.255]], 12, 0.8)];
  return weather(join(G), '#FFFFFF', { blotch: 0.06, growth: C.honey, amount: 0.35 });
}

// ---------- things that hang, flap, sleep and pose ----------
function bellGeo() {
  const body = turned([[0.5, 0], [0.505, 0.045], [0.47, 0.11], [0.41, 0.2], [0.355, 0.34], [0.325, 0.52], [0.315, 0.7], [0.3, 0.8], [0.25, 0.87], [0.14, 0.915], [0, 0.93]], 30, 0.9), rim = (r, y, t) => new THREE.TorusGeometry(r, t, 6, 30).rotateX(Math.PI / 2).translate(0, y, 0);
  const B0 = new THREE.Color(C.bronze), G0 = new THREE.Color(C.verdigris), c = new THREE.Color();
  const metal = paint(join([body, rim(0.49, 0.07, 0.016), rim(0.4, 0.23, 0.012), rim(0.335, 0.5, 0.012), rim(0.325, 0.74, 0.012)]), (x, y, z) => c.copy(B0).lerp(G0, noise(Math.atan2(z, x) * 2.2, y * 1.2, 4) > 0.3 ? 0.55 : 0).multiplyScalar(y < 0.05 ? 1.2 : 1));
  const inside = tint(turned([[0, 0.3], [0.3, 0.22], [0.485, 0.002]], 20), C.dark), clap = tint(join([tubeGeo([V(0, 0.4, 0), V(0, 0.2, 0), V(0, 0.02, 0)], [0.025, 0.035], { seg: 8 }), place(new THREE.SphereGeometry(0.5, 10, 8), 0, -0.02, 0, { sx: 0.15, sy: 0.17, sz: 0.15 })]), C.bronzeDark);
  const crown = tint(join([0, 1.05, 2.1].map(a => new THREE.TorusGeometry(0.085, 0.024, 6, 12).rotateY(a).translate(0, 0.96, 0))), C.bronzeDark);
  return join([metal, inside, clap, crown]);
}
// cloth held along its left edge, moved on the CPU so its outline stays with it
function cloth(w, h, { nx = 14, ny = 4, waves = 1.3, droop = 0.25, torn = 0 } = {}) {
  const g = new THREE.PlaneGeometry(w, h, nx, ny).translate(w / 2, 0, 0), p = g.attributes.position, n = g.attributes.normal, X = Float32Array.from(p.array);
  for (let i = 0; i < p.count; i++) if (X[i * 3] > w * 0.85) X[i * 3] -= torn * (0.5 + 0.5 * noise(X[i * 3 + 1] * 9, 3));
  return { g, wave(t, wind) {
    const amp = 0.05 + 0.1 * wind, sp = 3 + wind * 9;
    for (let i = 0; i < p.count; i++) {
      const x = X[i * 3], y = X[i * 3 + 1], u = x / w, q = u * waves * 6.283 - t * sp + y * 1.5, z = amp * w * Math.sin(q) * u, dz = amp * (Math.cos(q) * waves * 6.283 * u + Math.sin(q)), l = Math.hypot(dz, 1);
      p.setXYZ(i, x * (1 - 0.12 * (1 - wind) * u), y - droop * u * u * w * (1 - wind * 0.8) + 0.02 * Math.sin(q * 0.5), z); n.setXYZ(i, -dz / l, 0, 1 / l);
    }
    p.needsUpdate = n.needsUpdate = true;
  } };
}
function catGeo() { // stretched along x, chin on its paws at the left, tail over the edge
  const O = new THREE.Color('#EE9C4C'), K = new THREE.Color('#BE6630'), W = new THREE.Color('#FDF1DD'), c = new THREE.Color();
  const body = paint(tubeGeo([V(-0.22, 0.075, 0), V(-0.1, 0.085, 0), V(0.06, 0.095, -0.01), V(0.2, 0.1, 0), V(0.29, 0.07, 0.03)], t => 0.03 + 0.085 * Math.sin(Math.PI * clamp(0.1 + t * 0.8, 0, 1)) ** 0.7 + 0.02 * t, { seg: 16, rings: 26 }), (x, y, z) => c.copy(y < 0.035 ? W : Math.sin(x * 48 + Math.abs(z) * 14) > 0.35 && y > 0.09 ? K : O));
  const paws = paint(join([[-0.33, 0.07], [-0.3, 0.12]].map(([x, z]) => place(new THREE.SphereGeometry(0.5, 10, 7), x, 0.028, z, { sx: 0.17, sy: 0.055, sz: 0.06, ry: 0.35 }))), x => (x < -0.33 ? W : O));
  const tail = paint(tubeGeo([V(0.28, 0.06, 0.05), V(0.33, 0.045, 0.14), V(0.3, 0.02, 0.22), V(0.29, -0.12, 0.25), V(0.33, -0.24, 0.25)], [0.036, 0.024], { seg: 9 }).translate(-0.28, -0.05, -0.05), (x, y) => (y < -0.24 ? W : Math.sin(y * 62) > 0.2 ? K : O));
  const h = paint(head([[0, -0.22, 0.28, 0.2], [0, 0, 0.1, 0.06]], [20, 14]), (x, y, z) => c.copy(z > 0.3 && y < -0.03 ? W : Math.abs(x) < 0.05 && y > 0.18 || Math.abs(Math.abs(x) - 0.17) < 0.035 && y > 0.22 ? K : O));
  const ears = [-1, 1].flatMap(s => [tint(place(new THREE.ConeGeometry(0.17, 0.36, 10), s * 0.29, 0.47, 0.02, { rz: -s * 0.35, sz: 0.55 }), '#EE9C4C'), tint(place(new THREE.ConeGeometry(0.1, 0.24, 8), s * 0.29, 0.45, 0.07, { rz: -s * 0.35, sz: 0.5 }), '#F2B7A4')]);
  const lids = tint(join([-1, 1].map(s => place(new THREE.TorusGeometry(0.075, 0.018, 5, 9, Math.PI), s * 0.19, 0.06, 0.45, { rz: Math.PI }))), '#4A2A1C'), nose = tint(place(new THREE.SphereGeometry(0.5, 7, 5), 0, -0.06, 0.6, { sx: 0.1, sy: 0.07, sz: 0.06 }), '#D9707A');
  return { body: join([body, paws]), tail, head: place(join([h, ...ears, lids, nose]), 0, 0, 0, { sx: 0.2, sy: 0.17, sz: 0.17 }) };
}
// a visitor about 1.7 m tall. hands and feet are [x, y, z]; lean tips the whole body
function person({ hands, feet = [[-0.13, 0, 0], [0.13, 0, 0]], hip = [0, 0.88, 0], lean = [0, 0], shirt, legs, skin = '#E9B48E', hair = '#5B3A2A', hat, bag, shorts = true, sitY = 0 }) {
  const G = [], sh = [hip[0] + lean[0], hip[1] + 0.52, hip[2] + lean[1]], tube = (a, b, r, col, seg = 8) => G.push(tint(tubeGeo([V(...a), V((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + (r[2] ?? 0), (a[2] + b[2]) / 2 + (r[3] ?? 0)), V(...b)], r, { seg }), col));
  feet.forEach((f, i) => {
    const s = i ? 1 : -1, top = [hip[0] + s * 0.09, hip[1], hip[2]], foot = [f[0], f[1] + 0.07, f[2]], knee = top.map((v, j) => (v + foot[j]) / 2);
    tube(top, foot, [0.095, 0.06, sitY], shorts ? skin : legs); if (shorts) tube(top, knee.map((v, j) => j === 1 ? v + sitY * 0.7 : v), [0.115, 0.115, sitY * 0.3], legs);
    G.push(tint(place(new THREE.SphereGeometry(0.5, 10, 7), f[0], f[1] + 0.05, f[2] + 0.05, { sx: 0.12, sy: 0.11, sz: 0.27 }), i % 2 ? '#F4F1EA' : '#F4F1EA'));
  });
  const torso = turned([[0, -0.04], [0.15, -0.03], [0.165, 0.08], [0.15, 0.24], [0.185, 0.42], [0.16, 0.52], [0.06, 0.58], [0.055, 0.66], [0, 0.66]], 16, 1.2).scale(1, 1, 0.68), p = torso.attributes.position;
  for (let i = 0; i < p.count; i++) { const k = p.getY(i) / 0.52; p.setXYZ(i, p.getX(i) + hip[0] + lean[0] * k, p.getY(i) + hip[1], p.getZ(i) + hip[2] + lean[1] * k); }
  G.push(paint(torso, (x, y) => (y > hip[1] + 0.55 ? skin : shirt)));
  hands.forEach((h, i) => { const s = i ? 1 : -1, a = [sh[0] + s * 0.16, sh[1] - 0.05, sh[2]], m = [(a[0] + h[0]) / 2 + s * 0.03, (a[1] + h[1]) / 2 - 0.05, (a[2] + h[2]) / 2], e = a.map((v, j) => lerp(v, m[j], 0.8)); tube(a, e, [0.066, 0.07], shirt); G.push(tint(tubeGeo([V(...e), V(...m), V(...h)], [0.045, 0.036], { seg: 7 }), skin), tint(new THREE.SphereGeometry(0.058, 8, 6).translate(...h), skin)); });
  const hx = sh[0] + lean[0] * 0.4, hy = sh[1] + 0.27, hz = sh[2] + 0.02;
  G.push(tint(place(head(HUMAN, [14, 10]), hx, hy, hz, { sx: 0.21, sy: 0.27, sz: 0.24 }), skin), tint(place(new THREE.SphereGeometry(0.5, 14, 8, 0, 6.3, 0, 1.75), hx, hy + 0.015, hz - 0.022, { sx: 0.245, sy: 0.29, sz: 0.27 }), hair));
  for (const s of [-1, 1]) G.push(tint(new THREE.SphereGeometry(0.016, 6, 5).translate(hx + s * 0.042, hy + 0.02, hz + 0.108), '#2A2024')); G.push(tint(place(new THREE.SphereGeometry(0.5, 7, 5), hx, hy - 0.055, hz + 0.108, { sx: 0.07, sy: 0.016, sz: 0.02 }), '#A8483F'));
  if (hat) G.push(tint(turned([[0.22, 0], [0.23, 0.015], [0.13, 0.03], [0.125, 0.11], [0.09, 0.14], [0, 0.145]], 16).translate(hx, hy + 0.06, hz), hat));
  if (bag) G.push(tint(block(0.27, 0.36, 0.16, { bevel: 0.05 }).translate(hip[0] + lean[0] * 0.6, hip[1] + 0.3, hip[2] + lean[1] * 0.6 - 0.18), bag));
  return join(G);
}
function swiftGeo() {
  const wing = s => { const pts = smooth([[0, 0.05], [0.1, 0.09], [0.24, 0.05], [0.4, -0.09], [0.24, 0], [0.1, 0.01], [0, -0.05]], 3); return plate(pts.map(([x, y]) => [x * s, y]).sort(() => 0), 0.012, { bevel: 0 }).rotateX(-Math.PI / 2); };
  const body = turned([[0, -0.13], [0.012, -0.1], [0.034, -0.02], [0.036, 0.06], [0.02, 0.1], [0, 0.115]], 8, 1.2).rotateX(-Math.PI / 2), tail = s => plate([[0, 0.02], [s * 0.05, -0.1], [s * 0.012, -0.06]], 0.01, { bevel: 0 }).rotateX(-Math.PI / 2).translate(0, 0, 0.11);
  return tint(join([wing(1), wing(-1), body, tail(1), tail(-1)]), '#3D3644');
}

export function build(scene) {
  const k = makeKit(scene, { sky: C.sky });
  const { root } = k;
  const rand = rng(1173);
  const tilt = new THREE.Group();
  tilt.rotation.z = -LEAN;
  root.add(tilt);

  const walls = [storeyTex(11, [[1.36, 0.17], [2.78, 0.17], [5.3, 0.1]]), storeyTex(29, [[0.72, 0.15], [2.12, 0.15], [3.52, 0.15]], C.rose), storeyTex(47, [[0.55, 0.3], [1.75, 0.3], [2.95, 0.3], [4.15, 0.3], [5.35, 0.3]])].map(t => toon('#fff', { map: t, vertexColors: true }));
  const mTrim = toon('#fff', { map: veinTex(23, { alpha: 0.32 }), vertexColors: true }), mCol = toon('#fff', { map: veinTex(37, { vertical: true, alpha: 0.42, n: 18 }), vertexColors: true });
  const inlayMap = intarsiaTex(), mInlay = toon('#fff', { map: inlayMap, vertexColors: true }), mFrieze = toon('#fff', { map: friezeTex(), vertexColors: true });
  const mWood = toon('#fff', { map: woodTex(), vertexColors: true }), mPaint = paintMat();

  // static pieces are merged storey by storey, so what is off screen is culled
  const zones = new Map();
  let zone = 'ground';
  const put = (mat, g) => { const z = zones.get(zone) ?? zones.set(zone, new Map()).get(zone); (z.get(mat) ?? z.set(mat, []).get(mat)).push(g); return g; };
  const onR = (phi, R) => [R * Math.sin(phi), R * Math.cos(phi)];
  const at = (g, phi, R, y, o) => { const [x, z] = onR(phi, R); return place(g, x, y, z, { ry: phi, ...o }); };
  const marbleC = (g, col = C.marble, o) => weather(g, col, { blotch: 0.06, under: 0.8, ...o });
  const rod = (a, b, r, col, seg = 10) => { const d = V().subVectors(b, a), L = d.length(), g = new THREE.CylinderGeometry(r, r, L, seg, 1).translate(0, L / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize())).translate(a.x, a.y, a.z); return tint(g, col); };
  const beam = (a, b, w, d, col = C.wood, seed = 1) => { const n = V().subVectors(b, a), L = n.length(); return tint(block(w, L, d, { bevel: Math.min(w, d) * 0.16, wear: 0.012, cell: 0.35, seed }), col).translate(0, L / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), n.normalize())).translate(a.x, a.y, a.z); };
  const items = {}, many = (name, it) => (items[name] ??= []).push(it);
  const onRing = (name, R, y, pitch, o = {}, a1 = FRONT) => { const n = Math.floor(a1 * R / pitch); for (let i = -n; i <= n; i++) { const phi = (i + 0.5) * pitch / R, [x, z] = onR(phi, R); many(name, { x, y, z, ry: phi, ...o }); } };
  const inlay = (cell, w, h, R, phi, y, diamondCut = false) => {
    const g = new THREE.ShapeGeometry(new THREE.Shape(diamondCut ? diamond(0, 0, w, h, 0.15) : (() => { const p = []; arc(p, 0, 0, w, 0, Math.PI * 2, 26); return p; })()));
    mapUV(g, (x, yy) => [(cell % 4 + 0.5 + x / w * 0.47) / 4, 1 - ((cell >> 2) + 0.5 - yy / h * 0.47) / 2]); put(mInlay, bend(g.translate(0, y, 0), R, phi));
  };
  const roundel = (cell, r, R, phi, y) => inlay(cell, r, r, R + 0.012, phi, y);

  const STONES = ['#F9F2E4', '#F1E5CD', '#D3D3CC', '#E9C3AE', '#C6D2C2', '#F4EBDA', '#EAD3A9'];
  function column(phi, R, y0, y1, r, kind, stone, cap) {
    const [x, z] = onR(phi, R), s = r / 0.17, h = y1 - y0 - (0.255 + CAPH) * s;
    many('base', { x, y: y0, z, ry: phi, s, color: STONES[(stone + 1) % 2] });
    many('shaft:' + kind, { x, y: y0 + 0.25 * s, z, ry: phi, sx: s, sz: s, sy: h / 3.415, color: STONES[stone] });
    many('cap:' + cap, { x, y: y1 - CAPH * s, z, ry: phi, s, color: '#F9F2E4' });
  }

  // ---------- holds and solids, from the tower's frame into the world ----------
  function H(ax, ay, bx, by, z1, z2 = z1, mat = 'stone', o = {}) {
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / 0.45)), out = [];
    for (let i = 0; i < n; i++) {
      const u0 = i / n, u1 = (i + 1) / n;
      const [X1, Y1] = P(ax + (bx - ax) * u0, ay + (by - ay) * u0), [X2, Y2] = P(ax + (bx - ax) * u1, ay + (by - ay) * u1);
      out.push(k.hold(X1, Y1, X2, Y2, z1 + (z2 - z1) * (u0 + u1) / 2, mat, o));
    }
    return out;
  }
  // along a line drawn on the cylinder of radius R: s is the distance round the wall from the front
  const HS = (pts, R, mat, o) => { for (let i = 0; i + 1 < pts.length; i++) { const [s1, y1] = pts[i], [s2, y2] = pts[i + 1]; H(R * Math.sin(s1 / R), y1, R * Math.sin(s2 / R), y2, R * Math.cos(s1 / R), R * Math.cos(s2 / R), mat, o); } };
  const ledgeS = (s1, s2, y, R, mat = 'stone', o) => { const n = Math.max(1, Math.ceil((s2 - s1) / 0.4)); HS(Array.from({ length: n + 1 }, (_, i) => [s1 + (s2 - s1) * i / n, y]), R, mat, o); };
  const arcS = (sc, yc, r, R, mat = 'stone', o, a0 = 0, a1 = Math.PI) => HS(Array.from({ length: 13 }, (_, i) => { const a = a0 + (a1 - a0) * i / 12; return [sc + r * Math.cos(a), yc + r * Math.sin(a)]; }), R, mat, o);
  const vertical = (phi, R, y1, y2, mat = 'stone', o) => { const [x, z] = onR(phi, R); return H(x, y1, x, y2, z, z, mat, o); };
  function SOL(s1, s2, y1, y2, R) {
    for (let s = s1; s < s2 - 1e-6; s += 0.5) for (let y = y1; y < y2 - 1e-6; y += 1.5) {
      const sb = Math.min(s2, s + 0.5), yb = Math.min(y2, y + 1.5), xa = R * Math.sin(s / R), xb = R * Math.sin(sb / R);
      const z = s <= 0 && sb >= 0 ? R : R * Math.cos(Math.min(Math.abs(s), Math.abs(sb)) / R);
      const cs = [P(xa, y), P(xb, y), P(xa, yb), P(xb, yb)];
      k.solidBox(Math.min(...cs.map(c => c[0])), Math.max(...cs.map(c => c[0])), Math.min(...cs.map(c => c[1])), Math.max(...cs.map(c => c[1])), z);
    }
  }
  const W3 = (x, y, z) => [...P(x, y), z];
  const spin = [];   // small moving things: fn(t, dt, rig, gust)
  const weeds = [];  // [phi, R, y, size, kind]

  // =========================================================
  // PLINTH AND GROUND STOREY
  // =========================================================
  const step = (r, y0, y1, col, seed) => put(mTrim, ringGeo([[r, y0], [r, y1 - 0.05], [r - 0.015, y1 - 0.015], [r - 0.05, y1], [r - 0.6, y1]], { base: col, seed, chip: 0.07, step: 0.11 }));
  step(8.45, -1.6, 0.3, C.cream, 2); step(8.05, 0.28, 0.6, C.marble, 3); step(7.68, 0.58, Y1, C.cream, 4);
  put(mTrim, ringGeo([[7.52, Y1], [7.52, Y1 + 0.1], [7.5, Y1 + 0.12], [7.44, Y1 + 0.17], [7.42, Y1 + 0.24], [7.44, Y1 + 0.3], [R0 + 0.07, Y1 + 0.33], [R0 + 0.05, Y1 + 0.4], [R0, Y1 + 0.42]], { seed: 5 }));
  put(walls[2], ringGeo([[R0, Y1 + 0.4], [R0, 4], [R0, 7], [R0, YG - 0.4]], { uv: (s, y) => [s / STOREY + 0.13, (y - 0.1) / STOREY], plain: true, base: '#fff', chip: 0 }));
  put(mTrim, ringGeo([[R0, YG - 0.66], [R0 + 0.05, YG - 0.62], [R0 + 0.05, YG - 0.45], [R0 + 0.16, YG - 0.42], [7.5, YG - 0.4], [7.52, YG - 0.34], [7.56, YG - 0.28], [7.62, YG - 0.22], [7.64, YG - 0.14], [7.64, YG - 0.02], [7.6, YG], [RI, YG]], { seed: 6, step: 0.1 }));
  onRing('dentil', R0 + 0.1, YG - 0.53, 0.27, { s: 1.35 });
  const GC = 7.38, GR = 0.3, GSP = 8.45;
  const gKinds = ['plain', 'octagon', 'plain', 'spiral', 'spiral', 'plain', 'fluted', 'plain'], gCaps = ['acanthus', 'lions', 'heads', 'eagle', 'lions', 'acanthus', 'heads', 'eagle'];
  for (let j = -4; j < 4; j++) column((12 + 24 * j) * D, GC, Y1 + 0.4, GSP, GR, gKinds[j + 4], [2, 0, 3, 0, 0, 4, 0, 2][j + 4], gCaps[j + 4]);
  // blind arcade: striped archivolts, an inlaid lozenge in each lunette, a roundel in each spandrel
  const arcOuter = archGeo([[1.33, 0], [1.33, 0.1], [1.36, 0.13], [1.49, 0.13], [1.53, 0.1], [1.53, 0]], { n: 17, colors: [C.marble, C.green], key: C.rose, sub: 2 });
  for (let b = -4; b <= 4; b++) {
    const phi = 24 * b * D;
    put(mTrim, bend(arcOuter.clone().translate(0, GSP, 0), R0, phi));
    for (const [w, h, wi, hi, d, col] of [[0.56, 0.43, 0.46, 0.34, 0.1, C.marble]]) { const fr = new THREE.Shape(diamond(0, 0.5, w, h)); fr.holes.push(new THREE.Path(diamond(0, 0.5, wi, hi))); put(mTrim, tint(bentShape(fr, R0, d, phi, GSP), col)); }
    inlay([4, 6, 7, 6, 4, 7, 6, 4, 7][b + 4], 0.47, 0.35, R0 + 0.02, phi, GSP + 0.5, true);
    roundel([0, 1, 5, 3, 2, 0, 1, 5, 3][b + 4], 0.36, R0, (12 + 24 * b) * D, 9.98);
    put(mTrim, bend(marbleC(turned([[0.09, 0], [0.08, 0.05], [0.045, 0.085], [0, 0.095]], 14)).rotateX(Math.PI / 2).translate(0, 9.98, 0), R0, (12 + 24 * b) * D));
  }
  // the door: carved jambs, a frieze over the lintel, bronze leaves, the Virgin in the lunette
  {
    const y = Y1 + 0.4, f = new THREE.Shape(loop([[-0.92, 0], [-0.92, 3.65], [0.92, 3.65], [0.92, 0], [0.72, 0], [0.72, 3.42], [-0.72, 3.42], [-0.72, 0]], 0.12));
    put(mTrim, marbleC(bentShape(f, R0, 0.13, 0, y)));
    for (const s of [-1, 1]) { const g = new THREE.PlaneGeometry(0.13, 3.3, 1, 1); mapUV(g, (u, v) => [v * 3.3 / 0.52, u]); put(mFrieze, bend(g.translate(s * 0.82, y + 1.72, 0.142), R0, 0)); }
    put(mFrieze, bend(mapUV(new THREE.PlaneGeometry(1.7, 0.15, 14, 1), (u, v) => [u * 1.7 / 0.6, v]).translate(0, y + 3.535, 0.142), R0, 0));
    put(mTrim, bend(marbleC(rough(new THREE.BoxGeometry(1.9, 0.1, 0.2, 14, 1, 1), { amount: 0.008 })).translate(0, y + 3.7, 0.1), R0, 0));
    const bronze = (g, dark) => { const a = new THREE.Color(dark ? C.bronzeDark : C.bronze), v = new THREE.Color(C.verdigris), c = new THREE.Color(); return paint(g, (x, yy, z) => c.copy(a).lerp(v, fbm(x * 2.2, yy * 1.3, 5) > 0.22 ? 0.5 : 0)); };
    put(mPaint, bronze(bentShape(new THREE.Shape(loop([[-0.72, 0], [0.72, 0], [0.72, 3.42], [-0.72, 3.42]], 0.12)), R0, 0.03, 0, y), true));
    const star = n => Array.from({ length: n * 2 }, (_, i) => { const a = i * Math.PI / n, r = i % 2 ? 0.05 : 0.12; return [Math.sin(a) * r, Math.cos(a) * r]; });
    const motif = [
      () => plate(star(8), 0.08, { bevel: 0 }), () => place(plate([[-0.045, -0.15], [0.045, -0.15], [0.045, 0.13], [0.06, 0.13], [0.04, 0.17], [-0.04, 0.17], [-0.06, 0.13], [-0.045, 0.13]], 0.08, { bevel: 0 }), 0, 0, 0, { rz: -0.13 }),
      () => plate(smooth([[-0.17, 0.05], [-0.1, 0.0], [0.02, 0.08], [0.14, 0.03], [0.16, -0.02], [0.02, -0.08], [-0.1, -0.03], [-0.17, -0.07]], 4), 0.08, { bevel: 0 }), () => plate(smooth([[-0.15, 0], [-0.1, -0.08], [0.1, -0.08], [0.15, 0.02], [0.03, -0.01], [0.02, 0.15], [-0.08, 0.02]], 4), 0.08, { bevel: 0 }),
      () => plate(star(5), 0.08, { bevel: 0 }), () => plate(smooth([[0, 0.14], [0.12, 0.02], [0.06, -0.12], [0, -0.06], [-0.06, -0.12], [-0.12, 0.02]], 4), 0.08, { bevel: 0 }), () => plate(star(12), 0.08, { bevel: 0 }), () => plate([[-0.03, -0.14], [0.03, -0.14], [0.03, 0.02], [0.1, 0.02], [0.1, 0.07], [0.03, 0.07], [0.03, 0.14], [-0.03, 0.14], [-0.03, 0.07], [-0.1, 0.07], [-0.1, 0.02], [-0.03, 0.02]], 0.08, { bevel: 0 }),
    ];
    for (const s of [-1, 1]) for (let j = 0; j < 5; j++) {
      const cx = s * 0.36, cy = y + 0.4 + j * 0.65, fr = plate([[-0.27, -0.27], [0.27, -0.27], [0.27, 0.27], [-0.27, 0.27]], 0.09, { bevel: 0, holes: [[[-0.2, -0.2], [-0.2, 0.2], [0.2, 0.2], [0.2, -0.2]]] });
      put(mPaint, bend(bronze(fr).translate(cx, cy, 0.05), R0, 0));
      if (!j) { // a pull held in a lion's mouth
        put(mPaint, bend(bronze(lionHead(0.3)).translate(cx, cy - 0.03, 0.08), R0, 0));
        put(mPaint, bend(tint(turned([[0, -0.22], [0.028, -0.2], [0.042, -0.18], [0.028, -0.16], [0.032, 0], [0.028, 0.16], [0.042, 0.18], [0.028, 0.2], [0, 0.22]], 10).rotateZ(Math.PI / 2), C.gold).translate(cx, cy - 0.19, 0.29), R0, 0));
        ledgeS(cx - 0.18, cx + 0.18, cy - 0.16, R0 + 0.3, 'metal');
      } else if (j === 2) { put(mPaint, bend(bronze(place(lionHead(0.24), 0, 0, 0)).translate(cx, cy, 0.08), R0, 0)); put(mPaint, bend(tint(new THREE.TorusGeometry(0.085, 0.016, 7, 18), C.gold).translate(cx, cy - 0.09, 0.2), R0, 0)); } else put(mPaint, bend(bronze(motif[(j * 2 + (s > 0 ? 1 : 0)) % 8]()).translate(cx, cy, 0.05), R0, 0));
    }
    put(mPaint, bend(bronze(turned([[0.03, 0], [0.035, 3.4], [0, 3.41]], 8)).translate(0, y, 0.05), R0, 0));
    put(mTrim, bend(archGeo([[0.7, 0], [0.7, 0.08], [0.75, 0.13], [0.84, 0.13], [0.9, 0.08], [0.92, 0]], { n: 11, colors: [C.marble, C.rose] }).translate(0, Y1 + 4.05, 0), R0, 0));
    const ty = new THREE.Shape(); { const pts = []; arc(pts, 0, 0, 0.71, 0, Math.PI); ty.setFromPoints(pts); }
    put(mPaint, tint(bentShape(ty, R0, 0.02, 0, Y1 + 4.05), '#3F6C8C'));
    const robe = (h, col) => tint(turned([[0.2, 0], [0.17, 0.12], [0.13, 0.3], [0.12, 0.36], [0.05, 0.42], [0, 0.42]].map(([r, q]) => [r * h, q * h]), 14).scale(1, 1, 0.5), col), fig = (x, h, col, veil) => join([robe(h, col), tint(new THREE.TorusGeometry(0.115 * h, 0.02 * h, 6, 20).translate(0, 0.53 * h, -0.02), C.gold), tint(place(head(HUMAN, [14, 10]), 0, 0.52 * h, 0.03, { sx: 0.14 * h, sy: 0.18 * h, sz: 0.15 * h }), C.marble), tint(place(new THREE.SphereGeometry(0.5, 12, 7, 0, 6.3, 0, 1.8), 0, 0.53 * h, 0.015, { sx: 0.175 * h, sy: 0.21 * h, sz: 0.17 * h }), veil)]).translate(x, Y1 + 4.07, 0.05);
    put(mPaint, bend(fig(0, 1.02, '#4E6FA8', '#F7F0E2'), R0, 0)); put(mPaint, bend(fig(0.1, 0.52, C.rose, '#8A5A3A').translate(0, 0.14, 0.07), R0, 0));
    for (const s of [-1, 1]) { put(mPaint, bend(fig(s * 0.42, 0.68, C.marble, C.honey), R0, 0)); put(mPaint, bend(tint(place(leaf(0.13, 0.34, { curl: 0 }), s * 0.53, Y1 + 4.15, 0.04, { rz: -s * 0.35 }), C.cream), R0, 0)); }
  }
  // guard stones either side of the portal, worn round by cart wheels
  for (const s of [-1, 1]) {
    put(mTrim, at(marbleC(rough(turned([[0.25, 0], [0.25, 0.14], [0.21, 0.19], [0.18, 0.3], [0.165, 0.78], [0.2, 0.82], [0.205, 0.9], [0.17, 0.98], [0.09, 1.0], [0, 1.0]], 18), { amount: 0.012, seed: 60 + s }), C.cream), s * 0.8 / 8.1, 8.1, 0.29));
    ledgeS(s * 0.8 - 0.17, s * 0.8 + 0.17, 1.27, 8.1);
  }
  // the mason's beasts on either side: a dragon after a goat, a galley making for the harbour light, a bear and a bull
  {
    const slab = (s, y, w, h, shapes, back = C.green) => { put(mTrim, bend(marbleC(plate([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]], 0.14, { holes: [[[-w / 2 + 0.06, -h / 2 + 0.06], [-w / 2 + 0.06, h / 2 - 0.06], [w / 2 - 0.06, h / 2 - 0.06], [w / 2 - 0.06, -h / 2 + 0.06]]], bevel: 0 })).translate(s, y, 0.03), R0, 0)); put(mPaint, bend(tint(rough(new THREE.PlaneGeometry(w - 0.1, h - 0.1, 8, 3), { amount: 0.004 }), back).translate(s, y, 0.015), R0, 0)); for (const [pts, x, yy, sc, col = C.marble, fl = 1, t = 0.1] of shapes) put(mTrim, bend(tint(plate(smooth(pts.map(([a, b]) => [a * sc * fl, b * sc]).reverse(), 4), t, { bevel: 0, angle: 1 }), col).translate(s + x, y + yy, 0.035), R0, 0)); };
    const quad = (hd, tail) => [[-0.5, 0.12], ...tail, [-0.46, -0.02], [-0.5, -0.3], [-0.4, -0.31], [-0.33, -0.08], [-0.26, -0.28], [-0.17, -0.3], [-0.2, -0.05], [0.08, -0.06], [0.12, -0.3], [0.22, -0.31], [0.21, -0.06], [0.33, -0.27], [0.42, -0.25], [0.33, 0.0], ...hd, [0.1, 0.2], [-0.2, 0.16]];
    const bull = quad([[0.45, -0.02], [0.6, -0.06], [0.63, 0.04], [0.52, 0.16], [0.6, 0.3], [0.48, 0.22], [0.38, 0.26]], [[-0.62, 0.0], [-0.66, -0.2], [-0.58, -0.12]]);
    const bear = quad([[0.44, 0.0], [0.62, 0.02], [0.6, 0.1], [0.5, 0.2], [0.48, 0.27], [0.4, 0.24], [0.28, 0.27]], [[-0.55, 0.05]]);
    const dragon = [[0.62, 0.16], [0.74, 0.1], [0.7, 0.04], [0.55, 0.05], [0.46, -0.02], [0.34, -0.12], [0.36, -0.28], [0.24, -0.28], [0.2, -0.14], [0, -0.16], [-0.2, -0.1], [-0.32, -0.24], [-0.5, -0.22], [-0.56, -0.05], [-0.46, 0.05], [-0.42, -0.04], [-0.48, -0.1], [-0.4, -0.13], [-0.28, 0.0], [-0.1, 0.06], [0.2, 0.06], [0.36, 0.12], [0.46, 0.26], [0.56, 0.27]];
    const wing = [[0, 0], [-0.1, 0.18], [-0.32, 0.32], [-0.28, 0.2], [-0.36, 0.16], [-0.26, 0.08], [-0.3, 0.02], [-0.14, 0.02]];
    const hull = [[-0.5, 0.1], [-0.42, -0.08], [-0.25, -0.16], [0.25, -0.16], [0.42, -0.08], [0.52, 0.14], [0.36, 0.02], [-0.36, 0.0]], sail = [[-0.2, 0.06], [0.22, 0.04], [0.16, 0.28], [0.0, 0.36], [-0.16, 0.24]], light = [[-0.09, -0.24], [0.09, -0.24], [0.06, 0.16], [0.09, 0.18], [0.0, 0.3], [-0.09, 0.18], [-0.06, 0.16]];
    slab(-3.06, 4.3, 1.9, 0.72, [[dragon, -0.18, 0.02, 0.95], [wing, -0.12, 0.04, 0.95, C.cream, 1, 0.16], [bull, 0.67, -0.12, 0.42, C.cream, -1]]);
    slab(3.06, 4.3, 1.9, 0.72, [[bear, -0.42, 0, 0.72], [bull, 0.42, 0, 0.72, C.cream, -1]], C.roseDark);
    slab(-3.06, 7.2, 1.6, 0.66, [[hull, -0.2, -0.02, 0.95], [sail, -0.2, 0.0, 0.8, C.rose], [light, 0.55, 0.0, 0.95, C.cream]]);
    slab(3.06, 7.2, 1.6, 0.66, [[hull, 0.2, -0.02, 0.95, C.marble, -1], [sail, 0.2, 0.0, 0.8, C.cream], [light, -0.55, 0.0, 0.95, C.cream]]);
  }
  // steel hoops from the stabilisation works, held off the wall on brackets
  for (const y of [2.9, 6.2]) {
    put(mPaint, ringGeo([[R0 + 0.42, y], [R0 + 0.48, y + 0.005], [R0 + 0.48, y + 0.115], [R0 + 0.42, y + 0.12]], { base: C.iron, chip: 0, plain: true }));
    for (let j = -4; j < 4; j++) {
      const phi = (12 + 24 * j) * D; put(mPaint, at(tint(join([block(0.26, 0.24, 0.07, { bevel: 0.02 }), ...[-0.08, 0.08].map(x => turned([[0.03, 0], [0.03, 0.03], [0, 0.035]], 6).rotateX(Math.PI / 2).translate(x, 0, 0.03))]), '#5D646D'), phi, R0 + 0.46, y + 0.06));
      const b = 24 * j * D, [x, z] = onR(b, R0), [x2, z2] = onR(b, R0 + 0.44); put(mPaint, rod(V(x, y - 0.12, z), V(x2, y + 0.05, z2), 0.03, C.iron)); put(mPaint, rod(V(x, y + 0.06, z), V(x2, y + 0.06, z2), 0.03, C.iron)); put(mPaint, at(tint(block(0.2, 0.36, 0.04, { bevel: 0.01 }), '#5D646D'), b, R0 + 0.02, y));
    }
    for (const s of [-1.45, 1.75]) put(mPaint, at(tint(join([turned([[0.05, -0.16], [0.07, -0.13], [0.07, 0.13], [0.05, 0.16]], 6), ...[-1, 1].map(q => turned([[0.028, 0], [0.028, 0.16], [0, 0.17]], 8).rotateX(q < 0 ? Math.PI : 0).translate(0, q * 0.14, 0))]).rotateZ(Math.PI / 2), '#D9A13B'), s / 7.78, R0 + 0.5, y + 0.06));
  }
  weeds.push([-0.5, 8.1, 0.3, 0.8, 't'], [-0.33, 8.1, 0.31, 0.6, 't'], [0.42, 8.1, 0.3, 0.9, 't'], [0.63, 7.72, 0.6, 0.7, 't'], [-0.72, 7.74, 0.6, 0.9, 't'], [0.29, 7.72, 0.6, 0.5, 't'], [-0.95, 8.3, 0.3, 1, 'c'], [0.86, 8.25, 0.3, 0.9, 'c'], [-0.5, 7.55, YG, 0.8, 'c'], [0.68, 7.55, YG, 0.6, 't']);
  // ground-storey holds, the front half
  k.ledge(-16, 16, 0, 8.6, 'stone', { cp: 0 });
  ledgeS(-6, 6, 0.3, 8.45); ledgeS(-6, 6, 0.6, 8.05); ledgeS(-6, 6, Y1, 7.68); ledgeS(-6, 6, Y1 + 0.12, 7.52); ledgeS(-6, 6, Y1 + 0.3, 7.44);
  for (const sx of [-1, 1]) { const x = sx * 0.85; H(x, Y1 + 0.4, x, Y1 + 4.05, R0 + 0.15); }
  ledgeS(-0.92, 0.92, Y1 + 4.05, R0 + 0.15);
  arcS(0, Y1 + 4.05, 0.81, R0 + 0.13);
  for (const j of [-3, -2, -1, 0, 1, 2]) {
    const phi = (12 + 24 * j) * D;
    vertical(phi, GC + GR, Y1 + 0.85, GSP - 0.44);
    const [x, z] = onR(phi, GC + GR + 0.1);
    H(x - 0.42, GSP, x + 0.42, GSP, z);
    HS([[GC * phi - 0.15, 9.95], [GC * phi + 0.15, 9.95]], R0 + 0.09);
  }
  for (const y of [3.02, 6.32]) ledgeS(-6, 6, y, R0 + 0.48, 'metal');
  for (const b of [-2, -1, 0, 1, 2]) {
    const sc = R0 * 24 * b * D;
    arcS(sc, GSP, 1.45, R0 + 0.13);
    HS([[sc, GSP + 0.07], [sc + 0.56, GSP + 0.5], [sc, GSP + 0.93], [sc - 0.56, GSP + 0.5], [sc, GSP + 0.07]], R0 + 0.07);
  }
  ledgeS(-6, 6, YG - 0.42, R0 + 0.16); ledgeS(-6, 6, YG - 0.16, 7.64);
  SOL(-7, 7, -1, 0.3, 8.45); SOL(-7, 7, 0.3, 0.6, 8.05); SOL(-7, 7, 0.6, Y1 + 0.4, 7.6); SOL(-7, 7, Y1 + 0.4, YG - 0.6, R0 + 0.15);
  for (const j of [-3, -2, -1, 0, 1, 2]) { const s = GC * (12 + 24 * j) * D; SOL(s - 0.3, s + 0.3, Y1 + 0.4, GSP + 0.1, GC + GR); }
  SOL(-7, 7, YG - 0.6, YG, 7.64);

  // =========================================================
  // THE SIX LOGGIAS
  // =========================================================
  const RS = 6.75, RO = 7.2, ROPEN = 0.534;
  const colPhi = c => (6 + 12 * c) * D;
  const front = [-4, -3, -2, -1, 0, 1, 2, 3];
  const skipCol = new Set(['0:1', '0:2']), noHold = new Set(['0:-2', '0:-3', '0:-4', '4:0', '4:-1']);
  // storeys II, IV and VI are closed in: a printed sheet, a walled-up arcade, a fresco
  const RP = 7.06, shut = i => i % 2 === 1;
  // no two neighbours alike: shaft kind, stone and capital for columns -5..4 of each storey
  const KINDS = ['plain plain spiral plain plain fluted plain knot plain plain', 'plain fluted plain plain plain plain plain plain octagon plain', 'fluted plain plain knot plain plain spiral plain plain plain', 'plain octagon plain plain plain plain plain fluted plain spiral', 'plain plain fluted plain rope plain plain plain knot plain', 'spiral plain plain octagon plain plain fluted plain plain plain'].map(s => s.split(' '));
  const CAPS = ['acanthus', 'heads', 'crockets', 'lions', 'acanthus', 'eagle', 'crockets'];
  const spandrel = (() => { const w = RS * 12 * D / 2, ra = ROPEN * RS / RO, pts = []; line(pts, [w, 0], [w, 1.15], 0.4); line(pts, [w, 1.15], [-w, 1.15]); line(pts, [-w, 1.15], [-w, 0], 0.4); line(pts, [-w, 0], [-ra, 0]); arc(pts, 0, 0, ra, Math.PI, 0); line(pts, [ra, 0], [w, 0]); return new THREE.Shape(pts); })();
  const voussoir = [[C.marble, C.green, null], [C.marble, C.rose, null], [C.marble, C.cream, C.rose]].map(([a, b, key]) => archGeo([[ROPEN, 0], [ROPEN, 0.055], [ROPEN + 0.03, 0.08], [ROPEN + 0.11, 0.08], [ROPEN + 0.14, 0.055], [ROPEN + 0.14, 0]], { n: 11, colors: [a, b], key }));
  const doorway = (() => { const pts = []; line(pts, [-0.66, 0], [-0.45, 0]); line(pts, [-0.45, 0], [-0.45, 1.9]); const A = []; arc(A, 0, 1.9, 0.45, Math.PI, 0, 16); pts.push(...A); line(pts, [0.45, 1.9], [0.45, 0]); line(pts, [0.45, 0], [0.66, 0]); line(pts, [0.66, 0], [0.66, 5.5], 0.5); line(pts, [0.66, 5.5], [-0.66, 5.5]); line(pts, [-0.66, 5.5], [-0.66, 0], 0.5); return new THREE.Shape(pts); })();
  const jambArch = archGeo([[0.45, 0], [0.45, 0.05], [0.48, 0.07], [0.58, 0.07], [0.61, 0.05], [0.61, 0]], { n: 9, colors: [C.cream, C.marble], key: C.rose });
  const START = { 1: [0, 1.53], 3: [0, 1.53], 5: [0.1, 1.53] };
  const closeIn = (i, yb) => {
    put(toon('#fff', { map: [printTex, brickTex, frescoTex][i >> 1](), vertexColors: true }), ringGeo([[RP, yb + 0.15], [RP, yb + 0.15 + PANEL]], { plain: true, chip: 0, base: '#fff', uv: (q, y) => [q / RP / (12 * D) / (i === 3 ? 4 : 8) + 0.5, (y - yb - 0.15) / PANEL] }));
  };
  for (let i = 0; i < 6; i++) {
    zone = 'loggia' + i;
    const yb = gb(i), ys = yb + 4.35, yc = yb + 5.5, mWall = walls[i % 2], uo = i * 0.37;
    put(mTrim, ringGeo([[7.16, yb], [7.24, yb + 0.03], [7.24, yb + 0.15], [7.2, yb + 0.18], [6.4, yb + 0.18], [4.5, yb + 0.18]], { seed: 10 + i, step: 0.12, base: C.cream }));
    for (let c = -8; c <= 7; c++) {
      if (skipCol.has(`${i}:${c}`)) continue;
      if (shut(i)) { const [x, z] = onR(colPhi(c), RC); many('cap:' + CAPS[(c + 9 + i * 3) % 7], { x, y: ys - CAPH, z, ry: colPhi(c), s: 1, color: '#F9F2E4' }); continue; }
      const q = c + 5, kind = q >= 0 && q < 10 ? KINDS[i][q] : 'plain';
      column(colPhi(c), RC, yb + 0.18, ys, 0.17, kind, kind === 'knot' || kind === 'spiral' ? (c & 1 ? 3 : 0) : Math.floor(rand() * 7), CAPS[(c + 9 + i * 3) % 7]);
      if (kind === 'plain' && rand() < 0.4) { // a let-in patch, or an iron collar where a shaft once split
        const y = yb + 1 + rand() * 2.2, a = (rand() - 0.5) * 1.4;
        put(mPaint, rand() < 0.6 ? at(tint(new THREE.CylinderGeometry(0.172, 0.174, 0.2 + rand() * 0.25, 6, 1, true, a - 0.4, 0.75), rand() < 0.5 ? C.honey : '#FFFDF6'), colPhi(c), RC, y) : at(tint(join([turned([[0.17, -0.04], [0.192, -0.035], [0.192, 0.035], [0.17, 0.04]], 18), block(0.07, 0.1, 0.07, { bevel: 0.015 }).translate(0.06, 0, 0.18)]), C.iron), colPhi(c), RC, y));
      }
    }
    const V0 = 4.35 / STOREY;
    for (let b = -8; b <= 8; b++) {
      const phi = 12 * b * D;
      put(mWall, bentShape(spandrel, RS, RO - RS, phi, ys, (x, y) => [(x + phi * RS) / STOREY + uo, y / STOREY + V0]));
      put(mTrim, bend(voussoir[i % 3].clone().translate(0, ys, 0), RO, phi));
      if (Math.abs(b) <= 6) roundel([0, 1, 5, 3, 2][(b + 20 + i * 2) % 5], 0.23, RO, colPhi(b), ys + 0.7);
    }
    if (i % 2 === 0) put(mFrieze, ringGeo([[RO + 0.012, yc - 0.17], [RO + 0.012, yc]], { plain: true, base: '#fff', chip: 0, uv: (s, y) => [s / 0.68, (y - yc + 0.17) / 0.17] }));
    put(mTrim, ringGeo([[RO, yc - 0.03], [7.27, yc], [7.27, yc + 0.055], [7.24, yc + 0.07], [7.25, yc + 0.2], [7.44, yc + 0.22], [7.45, yc + 0.28], [7.47, yc + 0.33], [7.51, yc + 0.39], [7.52, yc + 0.47], [7.5, yc + 0.5], [RI, yc + 0.5]], { seed: 20 + i, step: 0.16, base: i % 2 ? C.marble : C.cream }));
    onRing(['dentil', 'egg', 'tongue'][i % 3], [7.31, 7.31, 7.29][i % 3], yc + 0.14, [0.21, 0.24, 0.2][i % 3]);
    // the wall inside, its doorway to the stair, and two slit windows
    if (shut(i)) closeIn(i, yb); else {
    for (const s of [-1, 1]) put(mWall, ringGeo([[RI, yb], [RI, yb + 2.8], [RI, yc]], { a0: s < 0 ? -FRONT : 0.104, a1: s < 0 ? -0.104 : FRONT, step: 0.2, chip: 0, plain: true, base: '#fff', uv: (q, y) => [q / STOREY + uo, (y - yb) / STOREY] }));
    put(mWall, bend(mapUV(new THREE.ExtrudeGeometry(doorway, { depth: 0.5, bevelEnabled: false }), (x, y) => [x / STOREY + uo, y / STOREY]).translate(0, yb, -0.506), RI, 0));
    put(mTrim, bend(jambArch.clone().translate(0, yb + 1.9, 0), RI, 0));
    for (const s of [-1, 1]) for (let j = 0; j < 3; j++) put(mTrim, bend(marbleC(block(0.16, 0.57, 0.2, { bevel: 0.012 }), j % 2 ? C.marble : C.cream).translate(s * 0.53, yb + 0.47 + j * 0.57, 0.0), RI, 0));
    const inside = [];
    if (i === 1 || i === 3) { // shut: oak boards on strap hinges
      for (let j = 0; j < 4; j++) put(mWood, tint(new THREE.BoxGeometry(0.22, 2.4, 0.06), j % 2 ? C.wood : '#96673A').translate(-0.33 + j * 0.22, yb + 1.2, RI - 0.2));
      for (const y of [0.6, 1.6]) put(mPaint, tint(plate([[-0.44, -0.03], [0.2, -0.03], [0.3, -0.09], [0.38, 0], [0.3, 0.09], [0.2, 0.03], [-0.44, 0.03]], 0.03), C.iron).translate(0, yb + y, RI - 0.15));
      put(mPaint, tint(new THREE.TorusGeometry(0.07, 0.016, 7, 16), C.iron).translate(0.28, yb + 1.1, RI - 0.13));
    } else {
      const up = i === 4 ? -1 : 1;
      for (let j = 0; j < 6; j++) inside.push(marbleC(block(0.4, 0.22 + j * 0.2, 0.9, { bevel: 0.035, wear: 0.02, seed: j + i }), j % 2 ? C.cream : C.honey).translate(up * (-0.5 + j * 0.26), yb + 0.05 + (0.22 + j * 0.2) / 2, RI - 1.0));
      inside.push(paint(crease(new THREE.CylinderGeometry(1.4, 1.4, 3, 16, 12, true, Math.PI * 0.5, Math.PI).scale(-1, 1, 1), 1), (x, y, z) => (Math.floor(y * 4) + (x > 0.1 * (Math.floor(y * 4) % 2)) & 1 ? '#C2AC93' : '#A48F7C')).translate(0, yb + 1.5, RI - 1.35));
    }
    for (const a of [-36, 36]) {
      put(mPaint, tint(bentShape(new THREE.Shape(archPath(0.2, 0, 0.7)), RI, 0.012, a * D, yb + 2.3), C.dark));
      put(mTrim, bend(archGeo([[0.2, 0], [0.2, 0.05], [0.24, 0.07], [0.31, 0.05], [0.31, 0]], { n: 7, colors: [C.marble, C.green] }).translate(0, yb + 3.0, 0), RI, a * D));
      for (const s of [-1, 1]) put(mTrim, bend(marbleC(block(0.11, 0.7, 0.12, { bevel: 0.02 })).translate(s * 0.255, yb + 2.65, 0), RI, a * D));
      put(mTrim, bend(marbleC(block(0.78, 0.1, 0.24, { bevel: 0.03, wear: 0.01 }), C.cream).translate(0, yb + 2.25, 0.04), RI, a * D));
      for (const s of [-0.07, 0.07]) put(mPaint, bend(tint(new THREE.CylinderGeometry(0.013, 0.013, 0.86, 6), C.iron).translate(s, yb + 2.72, 0.05), RI, a * D));
    }
    // iron ties hold every third column to the wall behind
    for (let c = -7; c <= 6; c += 3) { const [x, z] = onR(colPhi(c), RI), [x2, z2] = onR(colPhi(c), RC); put(mPaint, rod(V(x, ys - 0.08, z), V(x2, ys - 0.08, z2), 0.026, '#6E6A6C', 8)); }
    if (inside.length) { const m = k.mesh(join(inside), mPaint, tilt); m.userData.prop = true; }
    }
    // holds across the front
    ledgeS(-6.2, 6.2, yb + 0.18, 7.24, 'stone', { cp: [1, 2, , 3, , 4][i] });
    for (const cc of front) {
      if (skipCol.has(`${i}:${cc}`)) continue;
      const phi = colPhi(cc);
      if (!shut(i) && !noHold.has(`${i}:${cc}`)) vertical(phi, RC + 0.17, yb + 0.42, ys - 0.4);
      const [x, z] = onR(phi, RC + 0.23);
      H(x - 0.23, ys, x + 0.23, ys, z);
    }
    for (const b of [-4, -3, -2, -1, 0, 1, 2, 3, 4]) arcS(RO * 12 * b * D, ys, ROPEN + 0.05, RO + 0.05);
    ledgeS(-6.2, 6.2, yc + 0.06, 7.22);
    if (i !== 1) ledgeS(-6.4, 6.4, yc + 0.5, 7.52); else { ledgeS(-6.4, -2.4, yc + 0.5, 7.52); ledgeS(2.4, 6.4, yc + 0.5, 7.52); }
    SOL(-7, 7, yb, ys, RC + 0.17); SOL(-7, 7, ys, yc, RO + 0.05); SOL(-7, 7, yc, yb + HG, 7.52);
  }
  for (const [i, a, s, t] of [[0, -44, 1, 'c'], [0, 38, 0.7, 't'], [1, 47, 0.8, 'c'], [2, -36, 0.7, 'c'], [2, 29, 0.6, 't'], [3, 42, 1.1, 'c'], [3, -48, 0.8, 't'], [4, -33, 0.9, 'c'], [4, 50, 0.7, 'c'], [5, 40, 0.8, 't'], [5, -46, 1, 'c']]) weeds.push([a * D, 7.46, gb(i) + HG, s, t]);

  // ---------- the only holds on the closed storeys. Gilt or gold tape marks the one the way turns on ----------
  const stick = (i, [x, y], w, out, mat, pieces, o) => { // pieces are modelled with the wall at z = 0 and the grip at y = 0
    const phi = Math.asin(x / RP), z = RP * Math.cos(phi) + out;
    zone = 'loggia' + i; for (const [m, g] of pieces) put(m, at(g, phi, RP, gb(i) + y));
    return H(x - w / 2, gb(i) + y, x + w / 2, gb(i) + y, z, z, mat, o);
  };
  const tube = (w, r = 0.055, col = C.galv) => tint(new THREE.CylinderGeometry(r, r, w, 14).rotateZ(Math.PI / 2), col);
  const eyelet = r => tint(new THREE.TorusGeometry(r, 0.018, 7, 20).translate(0, 0, 0.01), '#C79A3E');
  const clampG = tint(join([turned([[0.055, -0.05], [0.08, -0.04], [0.08, 0.04], [0.055, 0.05]], 12).rotateZ(Math.PI / 2), block(0.07, 0.05, 0.16, { bevel: 0.01 }).translate(0.0, 0.0, 0.05)]), '#D9A13B');
  const poleEnd = (w, cap) => [[mPaint, join([tube(w).translate(0, -0.055, 0.22), ...(w > 0.4 ? [-0.27, 0.27] : [0]).flatMap(x => [tint(new THREE.CylinderGeometry(0.05, 0.05, 0.26, 12).rotateX(Math.PI / 2).translate(x * w, -0.055, 0.09), C.galv), eyelet(0.085).translate(x * w, -0.055, 0), clampG.clone().translate(x * w, -0.055, 0.22)]), ...[-1, 1].map(q => tint(new THREE.CylinderGeometry(0.066, 0.066, 0.07, 14).rotateZ(Math.PI / 2), cap).translate(q * (w / 2 - 0.02), -0.055, 0.22))])]];
  const putlog = (w, tape) => [[mWood, tint(block(w, 0.17, 0.36, { bevel: 0.022, wear: 0.018, cell: 0.12 }), '#C58F54').translate(0, -0.085, 0.13)], [mPaint, join([tint(block(w + 0.014, 0.184, 0.09, { bevel: 0.006 }), tape).translate(0, -0.085, 0.225), tint(block(0.1, 0.18, 0.02, { bevel: 0 }), tape).translate(0, -0.085, 0.305), ...[-1, 1].map(q => tint(block(0.02, 0.24, 0.02, { bevel: 0 }), '#C79A3E').translate(q * (w / 2 + 0.03), -0.085, 0.01)), ...[-1, 1].map(q => tint(block(w + 0.08, 0.02, 0.02, { bevel: 0 }), '#C79A3E').translate(0, -0.085 + q * 0.12, 0.01))])]];
  const corbel = (w, heads, gilt) => [[mTrim, join([marbleC(block(w, 0.09, 0.27, { bevel: 0.018, wear: 0.02, cell: 0.1 }), C.marble).translate(0, -0.045, 0.125), marbleC(block(w * 0.86, 0.06, 0.2, { bevel: 0.015 }), gilt ? C.gold : C.green).translate(0, -0.12, 0.09), ...heads.map(([x, g]) => place(g, x, -0.3, 0.1))])]];
  const starG = q => plate(Array.from({ length: 16 }, (_, i) => { const a = i * Math.PI / 8, k = i % 2 ? q * 0.55 : q; return [-Math.sin(a) * k, Math.cos(a) * k]; }), 0.2, { bevel: 0.02 });
  const boss = (w, gilt) => [[mPaint, join([tint(starG(w * 0.62), gilt ? C.gold : '#C9A66B').translate(0, -w * 0.4, 0.09), tint(block(w * 0.8, 0.07, 0.3, { bevel: 0 }), gilt ? '#F6D985' : '#DDBE86').translate(0, -0.035, 0.15)])]];
  const red = '#E8372B', man = [[0, manHead(0.28)]], lady = [[0, manHead(0.28, 1)]], lion = [[0, lionHead(0.3)]];
  const CRUX = {
    1: [[[0, 1.53], 0.5, poleEnd(0.5, red)], [[0.85, 0.95], 0.34, putlog(0.34, '#FFD23F')], [[-0.5, 2.3], 0.34, poleEnd(0.36, red)], [[0.55, 1.95], 0.34, poleEnd(0.36, red)], [[-1.78, 3.36], 0.34, putlog(0.34, '#C58F54')]],
    3: [[[0, 1.53], 0.5, corbel(0.5, [[-0.14, manHead(0.26)], [0.14, manHead(0.26, 1)]])], [[0.72, 0.95], 0.34, corbel(0.34, [[0, tint(lionHead(0.3), C.gold)]], true)], [[0.35, 2.27], 0.34, corbel(0.34, lion)], [[-0.98, 1.66], 0.34, corbel(0.34, lady)], [[1.33, 1.97], 0.34, corbel(0.34, man)], [[1.55, 3.45], 0.34, corbel(0.34, lady)]],
    5: [[[0.1, 1.53], 0.5, boss(0.5)], [[2.0, 3.05], 0.56, boss(0.56, true)]],
  };
  for (const i in CRUX) for (const [p, w, g] of CRUX[i]) stick(+i, p, w, 0.26, i === '3' ? 'stone' : i === '1' ? 'metal' : 'stone', g);
  // ---------- loggia I: restoration — scaffold and netting on the left, two columns out on the right ----------
  const loose = [];
  {
    zone = 'loggia0';
    const yb = gb(0), RSC = 7.95, ph = [-44, -31, -18].map(a => a * D);
    const tg = new THREE.PlaneGeometry(7.38 * 34 * D, 4.25, 60, 14).translate(0, yb + 2.33, 0), tp = tg.attributes.position;
    for (let i = 0; i < tp.count; i++) { const x = tp.getX(i), y = tp.getY(i), v = (y - yb - 0.2) / 4.25; tp.setZ(i, 0.035 * Math.sin(x * 7 + v * 2) * (1 - 0.5 * v) + 0.05 * Math.sin(v * Math.PI) - 0.02); if (v < 0.02 || v > 0.98) tp.setY(i, y + 0.035 * Math.cos(x * 7)); }
    tg.computeVertexNormals(); put(toon('#fff', { map: tarpTex(), vertexColors: true }), bend(tg, 7.36, -30 * D));
    const pt = (phi, y) => { const [x, z] = onR(phi, RSC); return V(x, y, z); };
    const clamp3 = (p, a) => put(mPaint, place(tint(join([turned([[0.05, -0.05], [0.075, -0.04], [0.075, 0.04], [0.05, 0.05]], 10), block(0.05, 0.07, 0.15, { bevel: 0.01 }).translate(0.03, 0, 0.05)]), '#D9A13B'), p.x, p.y, p.z, { ry: a }));
    for (const p of ph) {
      put(mPaint, rod(pt(p, yb + 0.02), pt(p, yb + 6.3), 0.05, C.galv)); put(mPaint, at(tint(turned([[0.06, 0], [0.06, 0.08], [0.045, 0.1], [0, 0.1]], 10), '#D9A13B'), p, RSC, yb + 6.27));
      const [x0, z0] = onR(p, 7.3); put(mPaint, rod(V(x0, yb + 0.06, z0), pt(p, yb + 0.06), 0.045, C.galv));
      vertical(p, RSC + 0.05, yb + 0.1, yb + 6.25, 'metal');
      for (const y of [0.9, 2.6, 4.3, 5.95]) clamp3(pt(p, yb + y), p);
    }
    for (let j = 0; j + 1 < ph.length; j++) {
      const a = ph[j], b = ph[j + 1], m = (a + b) / 2, chord = 2 * RSC * Math.sin((b - a) / 2);
      for (const y of [0.9, 2.6, 4.3, 5.95]) { const A = pt(a, yb + y), Bv = pt(b, yb + y); put(mPaint, rod(A, Bv, 0.04, C.galv)); H(A.x, A.y, Bv.x, Bv.y, A.z + 0.04, Bv.z + 0.04, 'metal'); }
      { const A = pt(a, yb + 0.9), Bv = pt(b, yb + 4.3); put(mPaint, rod(A, Bv, 0.035, C.galv)); H(A.x, A.y, Bv.x, Bv.y, A.z + 0.04, Bv.z + 0.04, 'metal'); }
      for (const y of [2.64, 5.99]) {
        const [x, z] = onR(m, RSC - 0.05), boards = c => join([-0.13, 0.13].map((dz, q) => tint(block(chord + 0.1, 0.06, 0.245, { bevel: 0.012, wear: 0.012, cell: 0.4, seed: q + j }), q ? c : '#A2723F').translate((q - 0.5) * 0.08, 0, dz)));
        const [ex, ez] = onR(m, RSC + 0.2), ends = [ex - chord * 0.4 * Math.cos(m), yb + y + 0.06, ex + chord * 0.4 * Math.cos(m), yb + y + 0.06];
        if (j === 1 && y < 3) {
          const plank = k.mesh(boards('#C98F4E'), mWood, tilt);
          plank.position.set(x, yb + y + 0.03, z); plank.rotation.y = m;
          const h = k.hold(...P(ends[0], ends[1]), ...P(ends[2], ends[3]), ez, 'wood', { kind: 'loose' });
          k.looseMesh(h, plank); loose.push(h);
        } else { put(mWood, place(boards(C.wood), x, yb + y + 0.03, z, { ry: m })); H(...ends, ez, ez, 'wood'); }
      }
    }
    // mortar buckets and a mason's helmet on the boards
    const bucket = c => join([tint(turned([[0.09, 0], [0.12, 0.2], [0.13, 0.21], [0.12, 0.22], [0.11, 0.19], [0, 0.17]], 14), c), tint(new THREE.TorusGeometry(0.115, 0.008, 5, 16, Math.PI).translate(0, 0.21, 0), C.iron)]);
    put(mPaint, at(bucket('#3E6FB5'), -40 * D, RSC - 0.05, yb + 6.05)); put(mPaint, at(bucket('#D9D4C8'), -36 * D, RSC - 0.1, yb + 6.05));
    put(mPaint, at(tint(join([turned([[0.17, 0], [0.175, 0.012], [0.135, 0.025], [0.13, 0.08], [0.09, 0.14], [0, 0.16]], 18), place(new THREE.TorusGeometry(0.13, 0.016, 6, 14, Math.PI), 0, 0.02, 0, { ry: Math.PI / 2 })]), '#F2C230'), -26 * D, RSC, yb + 6.05));
    // the gap on the right: stumps, and timber props set back under the arches
    for (const cc of [1, 2]) {
      const phi = colPhi(cc), [x, z] = onR(phi, RC), stump = rough(turned([[0.175, 0], [0.17, 0.3], [0.15, 0.36], [0.08, 0.31], [0, 0.35]], 18, 0.5), { amount: 0.05, size: 0.16, seed: cc, mask: (a, y) => y > 0.2 ? 1 : 0.1 });
      many('base', { x, y: yb + 0.18, z, ry: phi, s: 1, color: STONES[0] }); put(mTrim, at(marbleC(stump), phi, RC, yb + 0.42));
      put(mTrim, place(marbleC(rock(cc + 3)), x + 0.42, yb + 0.26, z + 0.1, { sx: 0.26, sy: 0.18, sz: 0.24 })); put(mTrim, place(marbleC(rock(cc + 8)), x - 0.36, yb + 0.23, z + 0.16, { s: 0.14 }));
      const [px, pz] = onR(phi, RC - 0.35); put(mWood, beam(V(px, yb + 0.26, pz), V(px, yb + 4.2, pz), 0.2, 0.2, C.wood, cc)); put(mWood, at(beam(V(-0.36, 0, 0), V(0.36, 0, 0), 0.17, 0.26, C.woodDark, cc + 2), phi, RC - 0.3, yb + 4.27));
      put(mWood, at(beam(V(-0.24, 0, 0), V(0.24, 0, 0), 0.1, 0.34, C.woodDark, cc + 4), phi, RC - 0.35, yb + 0.23));
    }
    // the shaft that came out, asleep on its side
    put(mCol, at(place(paint(shaft('fluted', 0.17, 1.5), () => '#E9C3AE'), 0, 0, 0, { rz: Math.PI / 2 }), 30 * D, 6.42, yb + 0.35).translate(1.0, 0, -0.35));
  }
  // ---------- loggia III: the cornice is coming apart — loose blocks at its foot, chips falling ----------
  const plaque = (phi, R, y, w, h, tex, tiltZ = 0) => { const [x, z] = onR(phi, R), g = new THREE.Group(); g.position.set(x, y, z); g.rotation.set(0, phi, tiltZ, 'YXZ'); tilt.add(g); const m = k.mesh(new THREE.PlaneGeometry(w, h).translate(0, 0, 0.021), toon('#fff', { map: tex }), g); m.castShadow = false; k.mesh(tint(block(w + 0.03, h + 0.03, 0.04, { bevel: 0.012 }), '#8C7A5E'), mPaint, g); return g; };
  {
    zone = 'loggia2';
    const yb = gb(2), yt = yb, crackMat = toon('#fff', { vertexColors: true, map: wrapped(canvasTex(256, 256, (g, W) => { const r = rng(5); g.fillStyle = '#fff'; g.fillRect(0, 0, W, W); g.strokeStyle = 'rgba(82,58,46,0.9)'; g.lineJoin = 'round'; for (let i = 0; i < 7; i++) { let x = r() * W, y = i * 40; g.lineWidth = 2 + r() * 2; g.beginPath(); g.moveTo(x, y); for (let j = 0; j < 9; j++) { x += (r() - 0.5) * 16; y += 5 + r() * 9; g.lineTo(x, y); } g.stroke(); } })) });
    [-1.8, -0.6, 0.6, 1.8].forEach((s, i) => {
      const phi = s / 7.3, [x, z] = onR(phi, 7.28);
      const blk = k.mesh(marbleC(block(1.13, 0.26, 0.42, { bevel: 0.035, wear: 0.035, seed: i + 2, cell: 0.13 }), i % 2 ? '#F0CDB2' : '#F6E3C6', { blotch: 0.12 }), crackMat, tilt);
      blk.position.set(x, yt + 0.13, z + (rand() - 0.5) * 0.06); blk.rotation.y = phi + (rand() - 0.5) * 0.07;
      const [fx, fz] = onR(phi, 7.5);
      const h = k.hold(...P(fx - 0.45, yt + 0.26), ...P(fx + 0.45, yt + 0.26), fz, 'stone', { kind: 'loose' });
      k.looseMesh(h, blk); loose.push(h);
    });
    plaque(colPhi(-1), RC + 0.2, yb + 2.1, 0.62, 0.34, textTex(512, 280, '#F7D23E', '#1C1C1C', ['ATTENZIONE', 'CADUTA CALCINACCI'], 66), 0.05);
    for (const [a, R, s] of [[-29, 7.0, 0.26], [-27, 7.05, 0.15], [15, 6.6, 0.2], [27, 6.95, 0.18], [31, 6.7, 0.28]]) put(mTrim, at(marbleC(rock(Math.round(s * 100))), a * D, R, yb + 0.2 + s * 0.3, { s, sy: s * 0.75 }));
  }
  // ---------- loggia V: two cracked columns wrapped and propped with a timber frame ----------
  {
    zone = 'loggia4';
    const yb = gb(4), z = 7.55;
    for (const cc of [0, -1]) for (let y = yb + 0.8; y < yb + 3.7; y += 0.7) put(mPaint, at(tint(join([turned([[0.17, -0.04], [0.195, -0.035], [0.195, 0.035], [0.17, 0.04]], 18), block(0.08, 0.11, 0.08, { bevel: 0.015 }).translate(cc ? -0.17 : 0.17, 0, 0.09)]), C.iron), colPhi(cc), RC, y));
    const wood = (x1, y1, x2, y2, t = 0.14, col = C.wood, dz = 0) => { put(mWood, beam(V(x1, y1, z + dz), V(x2, y2, z + dz), t, t, col, Math.round(y1 * 7 + x1 * 3))); H(x1, y1, x2, y2, z + dz + t / 2, z + dz + t / 2, 'wood'); };
    for (const x of [-0.62, 0.62]) wood(x, yb + 0.2, x, yb + 5.2, 0.17, '#C08E52');
    for (const y of [1.4, 2.9, 4.4]) wood(-0.78, yb + y, 0.78, yb + y, 0.14, C.wood, 0.02);
    wood(-0.62, yb + 1.4, 0.62, yb + 2.9, 0.1, C.woodDark, -0.02); wood(0.62, yb + 2.9, -0.62, yb + 4.4, 0.1, C.woodDark, -0.02);
    put(mWood, beam(V(-0.85, yb + 5.27, z - 0.05), V(0.85, yb + 5.27, z - 0.05), 0.17, 0.26, C.woodDark, 9));
    for (const x of [-0.62, 0.62]) { put(mWood, beam(V(x - 0.24, yb + 0.23, z - 0.1), V(x + 0.24, yb + 0.23, z - 0.1), 0.1, 0.36, C.woodDark, 5)); for (const y of [1.4, 2.9, 4.4]) put(mPaint, tint(join([block(0.24, 0.05, 0.02, { bevel: 0.006 }), turned([[0.03, 0], [0.03, 0.025], [0, 0.03]], 6).rotateX(Math.PI / 2)]), C.iron).translate(x, yb + y, z + 0.1)); }
    plaque(colPhi(2), RC + 0.2, yb + 1.9, 0.52, 0.4, textTex(420, 320, '#FBF6EA', '#B3282D', ['VIETATO', 'SPINGERE'], 78), -0.04);
  }
  // ---------- loggia V: a torn banner flaps in the gusts ----------
  const flaps = [];
  const stripe = (a, b, n = 6) => canvasTex(192, 64, (g, W, H) => { for (let i = 0; i < n; i++) { g.fillStyle = i % 2 ? b : a; g.fillRect(i * W / n, 0, W / n + 1, H); } g.fillStyle = 'rgba(80,50,30,0.25)'; g.fillRect(0, 0, W, 5); g.fillRect(0, H - 5, W, 5); });
  const hang = (phi, R, y, w, h, map, o) => { const c = cloth(w, h, o), [x, z] = onR(phi, R), m = k.mesh(c.g, toon('#fff', { map, side: THREE.DoubleSide }), tilt); m.position.set(x, y, z); m.rotation.y = phi - 0.45; m.castShadow = false; m.userData.prop = true; m.frustumCulled = false; flaps.push({ c, y, ph: phi * 9 }); return m; };
  {
    zone = 'loggia4';
    const yb = gb(4); hang(colPhi(1), RC + 0.2, yb + 3.3, 1.25, 0.55, stripe(C.red, '#FFFFFF'), { torn: 0.35 });
    hang(colPhi(-3), RC + 0.2, yb + 3.45, 0.8, 0.5, stripe('#2F5FA8', '#F4D35E', 4), { torn: 0.15 });
    for (const [c, y] of [[1, 3.55], [1, 3.05], [-3, 3.67], [-3, 3.23]]) put(mPaint, at(tint(new THREE.TorusGeometry(0.175, 0.016, 6, 18).rotateX(Math.PI / 2), '#D9CFA8'), colPhi(c), RC, yb + y));
  }

  // =========================================================
  // TERRACE, BELFRY, SUMMIT
  // =========================================================
  zone = 'belfry';
  const ALL = { a0: -Math.PI, a1: Math.PI };
  onRing('baluster', 7.15, YT, 0.5, {}, Math.PI);
  for (let i = -5; i <= 5; i++) { const [x, z] = onR(i * 18 * D, 7.15); many('finial', { x, y: YT + 1.0, z }); }
  for (const y of [YT + 0.5, YT + 0.95]) put(mPaint, ringGeo([[7.11, y], [7.19, y], [7.19, y + 0.045], [7.15, y + 0.06], [7.11, y + 0.045], [7.11, y]], { base: C.iron, chip: 0, plain: true, ...ALL }));
  const tread = (r, y0, y1, col, seed) => put(mTrim, ringGeo([[r, y0], [r, y1 - 0.05], [r - 0.015, y1 - 0.015], [r - 0.05, y1], [r - 0.75, y1]], { base: col, seed, chip: 0.06, ...ALL }));
  put(mTrim, ringGeo([[7.4, YT + 0.004], [6.2, YT + 0.004]], { base: C.honey, seed: 41, chip: 0, step: 0.3, ...ALL }));
  tread(6.75, YT - 0.2, YT + 0.35, C.cream, 42); tread(6.5, YT + 0.33, YT + 0.7, C.marble, 43); tread(6.25, YT + 0.68, YB0, C.cream, 44);
  put(mTrim, ringGeo([[RBI + 0.1, YB0 + 0.01], [0.01, YB0 + 0.01]], { base: C.honey, seed: 45, chip: 0, step: 0.4, ...ALL }));
  const BW = RBI * BDEG * D, BRO = 0.99 * RBI / RB, BH = YB1 - YB0, BSILL = 0.9, BSPR = 4.15;
  const bayShape = new THREE.Shape(loop([[-BW / 2, 0], [BW / 2, 0], [BW / 2, BH], [-BW / 2, BH]], 0.15)); bayShape.holes.push(new THREE.Path(archPath(BRO, BSILL, BSPR)));
  const bArch = archGeo([[0.98, 0], [0.98, 0.07], [1.01, 0.09], [1.13, 0.09], [1.17, 0.06], [1.17, 0]], { n: 15, colors: [C.marble, C.green], key: C.rose });
  for (let b = 0; b < 15; b++) {
    const phi = BDEG * b * D, near = b < 6 || b > 9;
    put(walls[2], bentShape(bayShape, RBI, RB - RBI, phi, YB0, (x, y) => [x / STOREY + b * 0.41, (y - 0.05) / STOREY]));
    if (!near) continue;
    put(mTrim, bend(bArch.clone().translate(0, YB0 + BSPR, 0), RB, phi));
    put(mTrim, bend(marbleC(rough(new THREE.BoxGeometry(2.14, 0.1, 0.2, 16, 1, 1), { amount: 0.012, seed: b }), C.cream).translate(0, YB0 + BSILL - 0.05, 0), RB, phi));
    column(phi + BDEG / 2 * D, RB, YB0, YB1 - 0.02, 0.17, ['spiral', 'plain', 'fluted', 'plain'][b % 4], [0, 3, 1, 4][b % 4], ['lions', 'heads', 'eagle', 'acanthus'][b % 4]);
    for (const s of [-1, 1]) put(mTrim, bend(marbleC(block(0.2, 0.14, 0.18, { bevel: 0.03 })).translate(s * 1.03, YB0 + BSPR - 0.07, 0.01), RB, phi));
    roundel(b % 2 ? 0 : 1, 0.2, RB, phi + 6.24 * D, YB0 + BSPR + 1.1); roundel(b % 2 ? 3 : 5, 0.2, RB, phi - 6.24 * D, YB0 + BSPR + 1.1);
  }
  for (const a of [0, Math.PI / 2]) { const e = a ? [V(-RBI, YB0 + 4.5, 0), V(RBI, YB0 + 4.5, 0)] : [V(0, YB0 + 4.42, -RBI), V(0, YB0 + 4.42, 3.2)]; put(mWood, beam(e[0], e[1], 0.32, 0.32, C.woodDark, 3)); }
  put(mTrim, ringGeo([[RB, YB1 - 0.04], [RB + 0.07, YB1], [RB + 0.1, YB1 + 0.08], [RB + 0.12, YB1 + 0.14], [RB + 0.18, YB1 + 0.2], [RB + 0.24, YB1 + 0.23], [RB + 0.27, YB1 + 0.3], [RB + 0.27, YB2 - 0.02], [RB + 0.25, YB2], [0.01, YB2]], { seed: 46, step: 0.1, ...ALL }));
  put(mWood, ringGeo([[0.01, YB1 - 0.06], [RBI + 0.02, YB1 - 0.06]], { base: C.wood, chip: 0, plain: true, step: 0.4, ...ALL, uv: (s, y) => [s / 1.4, y] }));
  onRing('egg', RB + 0.11, YB1 + 0.13, 0.24);
  for (let i = -5; i <= 5; i++) { const q = i * 6 + 3, a = q * D; if (Math.abs(q) % BDEG > 17.6 || Math.abs(q) % BDEG < 6.4) put(mTrim, at(marbleC(i % 2 ? lionHead(0.24) : manHead(0.24)), a, RB + 0.06, YB1 - 0.15)); }
  onRing('baluster', RB, YB2, 0.5, { sy: 0.97 }, Math.PI);
  for (let i = -4; i <= 4; i++) { const [x, z] = onR(i * 22.5 * D, RB); many('finial', { x, y: YB2 + 0.97, z }); }
  for (const y of [YB2 + 0.5, YB2 + 0.92]) put(mPaint, ringGeo([[RB - 0.04, y], [RB + 0.04, y], [RB + 0.04, y + 0.035], [RB, y + 0.05], [RB - 0.04, y + 0.035], [RB - 0.04, y]], { base: C.iron, chip: 0, plain: true, ...ALL }));
  put(mPaint, tint(turned([[0.2, 0], [0.22, 0.1], [0.12, 0.2], [0.075, 0.3], [0.05, 4.4], [0, 4.4]], 14), '#EFE8DA').translate(0, YB2, 0));
  put(mPaint, tint(turned([[0.03, 0], [0.09, 0.03], [0.13, 0.12], [0.09, 0.22], [0.03, 0.25], [0.02, 0.4], [0, 0.55]], 14, 0.9), C.gold).translate(0, YB2 + 4.36, 0));
  { const c = cloth(1.9, 1.25, { nx: 18, waves: 1.1, droop: 0.2 }), m = k.mesh(c.g, toon('#fff', { map: flagTex(), side: THREE.DoubleSide }), tilt); m.position.set(0.06, YB2 + 3.65, 0); m.userData.prop = true; m.frustumCulled = false; flaps.push({ c, y: YB2, ph: 0 }); }
  weeds.push([-0.75, 6.7, YT + 0.35, 0.8, 't'], [0.6, 6.45, YT + 0.7, 0.7, 't'], [0.85, 7.4, YT, 0.9, 'c'], [-0.42, RB + 0.2, YB2, 0.55, 'c']);
  // belfry and terrace holds
  ledgeS(-6, 6, YT + 0.52, 7.19, 'metal'); ledgeS(-6, 6, YT + 0.97, 7.19, 'metal', { cp: 5 });
  ledgeS(-5, 5, YT + 0.35, 6.75); ledgeS(-4.8, 4.8, YT + 0.7, 6.5); ledgeS(-4.6, 4.6, YB0, 6.25);
  for (const b of [-1, 0, 1]) {
    const sc = RB * BDEG * b * D;
    ledgeS(sc - 1.05, sc + 1.05, YB0 + BSILL, RB + 0.1);
    for (const sx of [-1, 1]) { const ph2 = (sc + sx * 1.0) / RB; vertical(ph2, RB + 0.02, YB0 + BSILL + 0.05, YB0 + BSPR); }
    arcS(sc, YB0 + BSPR, 1.05, RB + 0.06);
  }
  for (const a of [-36, -12, 12, 36]) vertical(a * D, RB + 0.17, YB0 + 0.05, YB1 - 0.05);
  ledgeS(-4, 4, YB1 + 0.1, RB + 0.1); ledgeS(-4, 4, YB2, RB + 0.27); ledgeS(-4, 4, YB2 + 0.52, RB + 0.04, 'metal');
  const [fa, fb] = [P(-0.9, TOP), P(0.9, TOP)];
  const finish = k.hold(fa[0], fa[1], fb[0], fb[1], RB + 0.04, 'metal', { kind: 'finish' });
  SOL(-6, 6, YT, YT + 0.35, 6.75); SOL(-5.5, 5.5, YT + 0.35, YT + 0.7, 6.5); SOL(-5, 5, YT + 0.7, YB0, 6.25);
  SOL(-4.5, 4.5, YB0, YB1, RB + 0.17); SOL(-4.5, 4.5, YB1, YB2, RB + 0.27); SOL(-4.5, 4.5, YB2, YB2 + 1, RB + 0.05);

  // ---------- the seven bells: L'Assunta swings in the front opening on its own clock, the others hang plumb and answer the climber ----------
  const bells = [];
  const bGeo = bellGeo(), bMap = bellTex(), mBand = toon('#fff', { map: bMap });
  const yoke = w => join([tint(block(w * 1.05, 0.2, 0.24, { bevel: 0.05, wear: 0.012 }), C.woodDark), ...[-0.18, 0.18].map(x => tint(block(0.06, 0.25, 0.29, { bevel: 0.012 }), C.iron).translate(x * w, 0, 0)), ...[-1, 1].map(s => tint(turned([[0.05, 0], [0.04, 0.12], [0, 0.13]], 8).rotateZ(-s * Math.PI / 2), C.iron).translate(s * w * 0.52, 0, 0))]);
  const wheel = r => tint(join([new THREE.TorusGeometry(r, 0.03, 6, 24), ...[0, 1, 2].map(i => block(r * 2, 0.045, 0.04, { bevel: 0.008 }).rotateZ(i * Math.PI / 3))]), C.wood);
  const hangBell = (parent, i, w, h) => {
    const m = k.mesh(join([place(bGeo, 0, -h - 0.05, 0, { sx: w, sy: h, sz: w }), yoke(w)]), mPaint, parent);
    const band = k.mesh(mapUV(new THREE.CylinderGeometry(0.327 * w, 0.334 * w, 0.14 * h, 28, 1, true), (u, v) => [u, 1 - (i + 1 - v) / 7]), mBand, parent); band.position.y = -h - 0.05 + 0.6 * h; band.rotation.y = -Math.PI / 2;
    return m;
  };
  const [bpx, bpy] = P(0, YB0 + 4.15);
  const bellMv = k.mover(bpx, bpy, bellAng);
  { const g = new THREE.Group(); g.position.z = 4.2; bellMv.group.add(g); hangBell(g, 0, 1.45, 1.42); k.mesh(wheel(0.62), mPaint, g).position.set(0, 0, -0.32); }
  [[-24, 0.95, 1.0], [24, 1.05, 1.08], [-48, 0.85, 0.9], [48, 1.0, 1.02], [150, 1.1, 1.1], [-150, 0.9, 0.95]].forEach(([a, w, h], i) => {
    const g = new THREE.Group(), [x, z] = onR(a * D, 4.6);
    g.position.set(x, YB0 + 4.25, z); g.rotation.set(0, 0, LEAN); tilt.add(g); g.userData.prop = true; hangBell(g, i + 1, w, h);
    bells.push({ g, x: P(x, YB0 + 3)[0], a: 0, v: 0, note: [50, 52, 55, 57, 59, 62][i] });
  });
  // ---------- a painters' cradle hangs off the terrace ----------
  {
    const dx0 = 1.7, dz0 = 6.86, col = '#6B7480';
    put(mPaint, tint(tubeGeo([V(dx0, YT + 0.05, dz0), V(dx0, YT + 1.2, dz0 - 0.02), V(dx0, YT + 1.72, dz0 + 0.2), V(dx0, YT + 1.84, 7.8), V(dx0, YT + 1.8, 8.25)], [0.075, 0.055], { seg: 12, rings: 26 }), col));
    put(mPaint, tint(turned([[0.2, 0], [0.2, 0.05], [0.12, 0.08], [0.1, 0.2], [0, 0.2]], 14), C.iron).translate(dx0, YT, dz0));
    put(mPaint, tint(join([turned([[0.13, -0.035], [0.15, -0.03], [0.12, 0], [0.15, 0.03], [0.13, 0.035]], 18).rotateZ(Math.PI / 2), block(0.1, 0.3, 0.07, { bevel: 0.015 }).translate(0, 0.07, 0)]), '#D9A13B').translate(dx0, YT + 1.7, 8.25));
    const [px, py] = P(dx0, YT + 1.72);
    const cr = k.mover(px, py, t => 0.13 * Math.sin(t * 0.8));
    const cy = -6.65, z = 7.8, w = 1.7, G = [], add = (g, c, x, y, zz) => G.push(tint(g, c).translate(x, y, zz));
    for (const q of [-0.2, 0, 0.2]) add(block(w, 0.06, 0.19, { bevel: 0.012, wear: 0.01 }), q ? C.wood : '#A2723F', 0, cy, z + q);
    for (const [y, r] of [[0.98, 0.034], [0.5, 0.028]]) add(turned([[0, -w / 2], [r, -w / 2], [r, w / 2], [0, w / 2]], 10).rotateZ(Math.PI / 2), C.galv, 0, cy + y, z + 0.28);
    for (const s of [-1, 1]) {
      for (const q of [-0.28, 0.28]) add(new THREE.CylinderGeometry(0.03, 0.03, 1.02, 10), C.galv, s * w / 2, cy + 0.5, z + q);
      add(block(0.05, 0.05, 0.6, { bevel: 0.01 }), C.galv, s * w / 2, cy + 0.98, z);
      G.push(rod(V(s * (w / 2 - 0.02), cy + 1.0, z), V(s * 0.03, -0.1, 8.25), 0.018, '#E3D7AC', 7));
    }
    const pot = (x, c) => { add(turned([[0.075, 0], [0.085, 0.16], [0.09, 0.17], [0.08, 0.175], [0.075, 0.15], [0, 0.15]], 14), '#C9CDD0', x, cy + 0.03, z + 0.12); add(turned([[0.088, 0.1], [0.09, 0.16], [0.084, 0.177], [0, 0.156]], 14), c, x, cy + 0.03, z + 0.12); };
    pot(-0.55, C.rose); pot(-0.3, C.marble); pot(0.6, C.green); add(turned([[0.012, 0], [0.018, 0.2], [0.035, 0.22], [0.03, 0.32], [0, 0.33]], 8).rotateZ(-0.4), C.wood, 0.55, cy + 0.12, z + 0.12);
    k.mesh(join(G), mPaint, cr.group);
    const pan = k.mesh(new THREE.PlaneGeometry(w - 0.24, 0.36), toon('#fff', { map: textTex(640, 160, '#E8372B', '#FFF6E4', ['VERNICE FRESCA'], 62), side: THREE.DoubleSide }), cr.group); pan.position.set(0, cy + 0.27, z + 0.3); pan.castShadow = false;
    k.hold(px - w / 2 + 0.05, py + cy + 0.03, px + w / 2 - 0.05, py + cy + 0.03, z + 0.29, 'wood', { mover: cr });
    k.hold(px - w / 2 + 0.1, py + cy + 1.0, px + w / 2 - 0.1, py + cy + 1.0, z + 0.32, 'metal', { mover: cr });
    k.hold(px - w / 2 + 0.1, py + cy + 0.52, px + w / 2 - 0.1, py + cy + 0.52, z + 0.31, 'metal', { mover: cr });
  }
  // ---------- a plumb line dropped down two storeys, the one honest vertical on the tower ----------
  const plumb = new THREE.Group();
  {
    const [x, z] = onR(33 * D, 7.62); plumb.position.set(x, gb(4) + 0.3, z); plumb.rotation.z = LEAN; tilt.add(plumb); plumb.userData.prop = true; zone = 'loggia4';
    put(mPaint, at(tint(join([block(0.09, 0.09, 0.5, { bevel: 0.015 }), new THREE.TorusGeometry(0.06, 0.014, 6, 14).translate(0, -0.08, 0.2)]), C.iron), 33 * D, 7.42, gb(4) + 0.38));
    k.mesh(join([tint(new THREE.CylinderGeometry(0.012, 0.012, 8.2, 5), '#C23B32').translate(0, -4.1, 0), tint(turned([[0, -0.42], [0.09, -0.2], [0.1, -0.08], [0.05, 0], [0.05, 0.05], [0, 0.06]], 14), C.gold).translate(0, -8.2, 0)]), mPaint, plumb);
  }

  // ---------- build the tower ----------
  for (const z of zones.values()) for (const [mat, list] of z) k.mesh(join(list), mat, tilt);
  {
    const eggG = place(new THREE.SphereGeometry(0.5, 9, 6), 0, 0.005, 0.03, { sx: 0.17, sy: 0.16, sz: 0.13 });
    const GEOS = { dentil: [new THREE.BoxGeometry(0.115, 0.13, 0.13)], egg: [eggG], tongue: [leaf(0.18, 0.17, { curl: 0.35, lobes: 0 }).translate(0, -0.085, 0)], base: [colBase(), mTrim], baluster: [tint(turned([[0.03, 0], [0.03, 0.04], [0.018, 0.08], [0.018, 0.96]], 6), C.iron), mPaint], finial: [tint(turned([[0.03, 0], [0.055, 0.04], [0.05, 0.09], [0.02, 0.12], [0, 0.17]], 10, 1), C.gold), mPaint] };
    for (const [name, list] of Object.entries(items)) {
      const [type, kind] = name.split(':'), [g, m] = type === 'shaft' ? [join([shaft(kind, 0.17, 3.415)]), mCol] : type === 'cap' ? [capital(kind), mTrim] : GEOS[name];
      scatter(k, name === 'egg' || name === 'tongue' || name === 'dentil' ? marbleC(join([g]), C.marble) : g, list, { mat: m ?? mPaint, parent: tilt, shadow: name !== 'egg' && name !== 'tongue' });
    }
  }

  // =========================================================
  // PIAZZA DEI MIRACOLI
  // =========================================================
  const far = [], farPut = g => far.push(g), farWall = [];
  const slab = (x1, x2, y1, y2, z1, z2, col) => farPut(tint(new THREE.BoxGeometry(x2 - x1, y2 - y1, z2 - z1).translate((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2), col));
  {
    const sky = new THREE.Mesh(new THREE.SphereGeometry(620, 32, 20), new THREE.MeshBasicMaterial({ side: THREE.BackSide, fog: false, depthWrite: false, map: canvasTex(1024, 512, (g, W, H) => {
      const gr = g.createLinearGradient(0, 0, 0, H); for (const [t, c] of [[0, '#5FA9D6'], [0.28, '#8FC6E2'], [0.4, '#CFE4E2'], [0.45, '#F6E6C6'], [0.485, '#F3E2C4'], [0.5, C.haze], [1, C.haze]]) gr.addColorStop(t, c); g.fillStyle = gr; g.fillRect(0, 0, W, H);
      const r = rng(8); for (let i = 0; i < 46; i++) { const x = r() * W, y = H * (0.3 + r() * 0.16), w = 30 + r() * 90; g.fillStyle = r() < 0.5 ? 'rgba(255,246,226,0.55)' : 'rgba(248,196,160,0.4)'; for (const o of [0, -W, W]) { g.beginPath(); g.ellipse(x + o, y, w, 1.5 + r() * 3, 0, 0, 7); g.fill(); } }
    }) }));
    sky.renderOrder = -1; sky.userData.prop = true; root.add(sky);
    const lawn = k.mesh(new THREE.PlaneGeometry(720, 560).rotateX(-Math.PI / 2).translate(0, 0, -190), toon('#fff', { map: canvasTex(256, 256, (g, W) => { // mown both ways
      const r = rng(4); g.fillStyle = C.lawn; g.fillRect(0, 0, W, W); g.fillStyle = C.lawnDark; g.fillRect(0, 0, W / 2, W); g.fillStyle = 'rgba(255,240,150,0.10)'; g.fillRect(0, 0, W, W / 2);
      for (let i = 0; i < 90; i++) { g.fillStyle = r() < 0.6 ? 'rgba(60,110,50,0.35)' : r() < 0.6 ? '#F6F1D8' : '#F2D45C'; const s = 2 + r() * 2.5; g.fillRect(r() * W, r() * W, s, s * (r() < 0.6 ? 2.4 : 1)); }
    }, [90, 70]) })); lawn.castShadow = false;
    const flags = wrapped(canvasTex(512, 512, (g, W) => { const r = rng(61); g.fillStyle = '#A9946F'; g.fillRect(0, 0, W, W); for (let j = 0; j < 4; j++) for (let x = (j % 2) * 40, i = 0; x < W - 8; i++) { const w = Math.min(W - x + (j % 2) * 40, 90 + r() * 70), t = r(); g.fillStyle = t < 0.5 ? '#F2E6CC' : t < 0.8 ? '#E9DABB' : t < 0.92 ? '#F0D3BB' : '#D9DCCB'; for (const o of [0, -W]) { g.beginPath(); g.roundRect(x + o + 2, j * 128 + 2, w - 4, 124, 7); g.fill(); } x += w; } veins(g, r, W, W, 5, { alpha: 0.35 }); }));
    const walk = k.mesh(ringGeo([[12.4, 0.03], [7.8, 0.03]], { plain: true, base: '#fff', chip: 0, step: 0.3, uv: (s, y) => [s / 4.2, 0] }), toon('#fff', { map: flags })); walk.castShadow = false;
    { const p = walk.geometry.attributes.position, u = walk.geometry.attributes.uv; for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getX(i), p.getZ(i)); u.setXY(i, a * 10 / 4.2, Math.hypot(p.getX(i), p.getZ(i)) / 4.2); } }
    farPut(tint(turned([[12.4, 0], [12.4, 0.14], [12.68, 0.14], [12.68, 0]], 96), C.kerb));
    slab(-70, -12.6, -0.1, 0.03, -8, -4, C.paving); slab(12.6, 90, -0.1, 0.03, -17, -13.5, C.paving); slab(-150, 120, -0.1, 0.03, -31, -27, C.paving);
  }
  // one bay of a distant arcade, 2 m wide and 4 high: a striped arch on slim columns
  const bayG = join([archGeo([[0.78, 0], [0.78, 0.14], [1, 0.14], [1, 0]], { n: 9, colors: [C.marble, C.green], sub: 1 }).translate(0, 2.85, 0), tint(turned([[0.19, 0], [0.12, 0.2], [0.11, 2.5], [0.22, 2.85]], 6), C.marble).translate(-1, 0, 0.06), tint(new THREE.CircleGeometry(0.2, 10).translate(0, 3.35, 0.05), C.rose)]);
  const bays = [];
  const row = (x1, z1, x2, z2, y, n, s = 1) => { const L = Math.hypot(x2 - x1, z2 - z1), ry = Math.atan2(-(z2 - z1), x2 - x1); for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; bays.push({ x: lerp(x1, x2, t), y, z: lerp(z1, z2, t), ry, sx: L / n / 2, sy: s, sz: s }); } };
  const ringRow = (cx, cz, R, y, n, s = 1) => { for (let i = 0; i < n; i++) { const a = (i / n - 0.5) * Math.PI * 1.5; bays.push({ x: cx + Math.sin(a) * R, y, z: cz + Math.cos(a) * R, ry: a, sx: Math.PI * 1.5 * R / n / 2, sy: s, sz: s }); } };
  const farBox = (x1, x2, y1, y2, z1, z2) => farWall.push(mapUV(block(x2 - x1, y2 - y1, z2 - z1, { bevel: 0.12 }), (u, v) => [u / 14, v / 14]).translate((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2));
  const drum = (cx, cz, r, y1, y2) => farWall.push(mapUV(new THREE.CylinderGeometry(r, r, y2 - y1, 40, 1, true), (u, v) => [u * r * 6.28 / 14, v * (y2 - y1) / 14]).translate(cx, (y1 + y2) / 2, cz));
  const course = (g, col = C.marble) => farPut(weather(g, col, { size: 6, blotch: 0.05 }));
  const cornice = (x1, x2, y, z1, z2) => course(block(x2 - x1 + 0.9, 0.55, z2 - z1 + 0.9, { bevel: 0.14 }).translate((x1 + x2) / 2, y, (z1 + z2) / 2));
  const pitched = (w, h, len, x, y, z, ry, col) => { const g = plate([[-w / 2 - 0.5, -0.1], [w / 2 + 0.5, -0.1], [w / 2 + 0.5, 0.25], [0, h + 0.3], [-w / 2 - 0.5, 0.25]], len, { bevel: 0.1 }); farPut(paint(place(g, x, y, z, { ry }), (() => { const c = new THREE.Color(); return (a, b, d) => c.set(col).multiplyScalar(0.94 + 0.12 * (Math.abs(ry ? a : d) % 2.4 > 1.2)); })())); };
  // a melon dome: ribs, a lantern and a gilded ball
  const dome = (cx, y, cz, r, h, sx, col, col2 = col) => {
    const g = new THREE.SphereGeometry(1, 72, 14, 0, Math.PI * 2, 0, Math.PI / 2), p = g.attributes.position, a = new THREE.Color(col), b = new THREE.Color(col2), c = new THREE.Color();
    for (let i = 0; i < p.count; i++) { const t = Math.atan2(p.getZ(i), p.getX(i)), q = 1 + 0.022 * Math.abs(Math.cos(t * 9)); p.setXYZ(i, p.getX(i) * r * q, p.getY(i) * h + 0.08 * h * p.getY(i) ** 6, p.getZ(i) * r * q); }
    g.computeVertexNormals(); farPut(paint(g, (x, yy, z) => c.copy(Math.atan2(z, x) > 1.2 ? b : a).multiplyScalar(0.94 + 0.12 * (yy / h * 7 % 1 > 0.5))).scale(sx, 1, 1).translate(cx, y, cz));
    course(turned([[0.9, 0], [0.9, 0.3], [0.6, 0.4], [0.6, 1.7], [0.85, 1.9], [0.5, 2.5], [0.1, 3], [0, 3]], 10).translate(cx, y + h, cz)); farPut(tint(new THREE.SphereGeometry(0.42, 10, 8).translate(cx, y + h + 3.3, cz), C.gold));
  };
  const gablets = (cx, cz, r, y, n, s, sx = 1) => { const g = weather(join([plate([[-0.8, 0], [0.8, 0], [0.8, 0.9], [0, 2.4], [-0.8, 0.9]], 0.3, { bevel: 0.05, holes: [archPath(0.36, 0.25, 0.8).map(q => [q.x, q.y]).reverse()] }), turned([[0.14, 0], [0.12, 1.7], [0.2, 1.8], [0.03, 2.9], [0, 2.9]], 6).translate(0.95, 0, 0)]), C.marble); for (let i = 0; i < n; i++) { const a = (i / n - 0.5) * 5.2; farPut(place(g, cx + Math.sin(a) * r * sx, y, cz + Math.cos(a) * r, { ry: a, s })); } };
  { // the cathedral: apse towards the tower, transept, nave, and the oval dome in its crown of gables
    const cz = -44;
    farBox(-92, -30, 0, 11, cz - 13, cz + 13); farBox(-92, -30, 11, 21, cz - 6, cz + 6); farBox(-48, -36, 0, 18.5, cz - 26, cz + 24);
    cornice(-92, -30, 11.2, cz - 13, cz + 13); cornice(-92, -30, 21, cz - 6, cz + 6); cornice(-48, -36, 18.6, cz - 26, cz + 24);
    row(-34, cz + 13.05, -30.2, cz + 13.05, 0, 2, 1.9); row(-29.95, cz + 12.8, -29.95, cz + 6.8, 0, 3, 1.9); row(-47.8, cz + 24.05, -36.2, cz + 24.05, 0, 5, 1.7); row(-47.8, cz + 24.05, -36.2, cz + 24.05, 7.4, 6, 1.25); row(-47.8, cz + 24.05, -36.2, cz + 24.05, 12.8, 6, 1.25);
    row(-35.95, cz + 23.8, -35.95, cz + 13.2, 0, 4, 1.9); row(-35.95, cz + 23.8, -35.95, cz + 13.2, 8.6, 5, 1.9); row(-92, cz + 13.05, -48.2, cz + 13.05, 0, 13, 1.9); row(-92, cz + 6.05, -48.2, cz + 6.05, 12, 18, 1.7);
    for (const [y, h] of [[7.2, 0.4], [12.5, 0.35]]) course(block(12.6, h, 0.6, { bevel: 0.1 }).translate(-42, y, cz + 24.1));
    pitched(26, 5.5, 62.6, -61, 11.4, cz, Math.PI / 2, C.lead); pitched(12, 3.2, 63, -61, 21.2, cz, Math.PI / 2, C.lead); pitched(12, 3.4, 51, -42, 18.8, cz - 1, 0, C.lead);
    drum(-30, cz, 6.4, 0, 13); ringRow(-30, cz, 6.45, 0, 9, 1.35); ringRow(-30, cz, 6.45, 5.6, 14, 0.85); ringRow(-30, cz, 6.45, 9.3, 14, 0.85);
    for (const y of [5.35, 9.05, 13]) course(turned([[6.3, -0.25], [6.85, -0.1], [6.95, 0.2], [6.3, 0.25]], 40).translate(-30, y, cz)); farPut(tint(turned([[7, 0], [4.4, 2.4], [0, 3.6]], 30).translate(-30, 13.2, cz), C.lead));
    drum(-42, cz, 6, 20, 25.5); gablets(-42, cz, 6.3, 23.4, 17, 0.95, 1.12); dome(-42, 25.3, cz, 5.9, 6.6, 1.15, C.lead);
  }
  { // the baptistery: a ring of arches, a loggia, a crown of gables, and a dome half tile and half lead
    const x = 44, z = -60; drum(x, z, 9.6, 0, 18); ringRow(x, z, 9.65, 0, 11, 1.75); ringRow(x, z, 9.75, 7.9, 24, 0.95); gablets(x, z, 9.9, 11.9, 13, 1.45);
    for (const [y, r] of [[7.5, 9.7], [11.9, 9.8], [18, 9.7]]) course(turned([[r - 0.4, -0.3], [r + 0.35, -0.1], [r + 0.45, 0.25], [r - 0.4, 0.3]], 48).translate(x, y, z));
    dome(x, 18, z, 9.3, 9.5, 1, C.tile, C.lead); course(turned([[3.6, 0], [3.7, 0.5], [2.6, 3.2], [0.9, 6], [0, 6.2]], 24).translate(x, 25.6, z), C.lead);
  }
  { // the Camposanto's long blind arcade and the city wall behind it
    farBox(-100, 26, 0, 8.5, -84, -76); row(-60, -75.95, 26, -75.95, 0, 26, 1.7); pitched(8, 2.4, 126, -37, 8.6, -80, Math.PI / 2, C.tile);
    const merlon = plate([[-0.6, 0], [0.6, 0], [0.6, 1.5], [0.3, 1.2], [0, 1.0], [-0.3, 1.2], [-0.6, 1.5]], 0.7, { bevel: 0.05 }), brick = g => farPut(weather(g, C.brick, { size: 5, blotch: 0.14 }));
    brick(new THREE.BoxGeometry(300, 10, 3, 60, 3, 1).translate(0, 5, -98)); const M = []; for (let x = -120; x <= 120; x += 2.5) M.push({ x, y: 10, z: -96.8 }); scatter(k, weather(merlon, C.brick), M, { mat: mPaint, shadow: false }).userData.prop = true;
    for (const x of [-66, -22, 18, 60, 98]) { brick(rough(new THREE.BoxGeometry(7, 16, 7, 4, 6, 2), { amount: 0.15, size: 3 }).translate(x, 8, -97)); brick(new THREE.BoxGeometry(8, 1.2, 8).translate(x, 15.6, -97)); for (let i = -1; i <= 1; i++) brick(merlon.clone().translate(x + i * 2.7, 16.2, -93.4)); }
  }
  // Pisa beyond the walls: ochre and rose houses under tiled roofs, a few towers, then the Monti Pisani
  {
    const pr = rng(53), pick = a => a[Math.floor(pr() * a.length)], body = [], hip = [], gab = [];
    for (let z = -110; z >= -270; z -= 14) for (let x = -190; x <= 190; x += 11.5) {
      if (pr() < 0.12 || Math.abs(x) > 60 - z * 0.75) continue;
      const w = 8 + pr() * 4, d = 8 + pr() * 4, tower = pr() < 0.05, h = tower ? 21 + pr() * 7 : 7 + pr() * 9, ww = tower ? 4.4 : w, dd = tower ? 4.4 : d, bx = x + (pr() - 0.5) * 3, bz = z + (pr() - 0.5) * 5;
      body.push({ x: bx, y: 0, z: bz, sx: ww, sy: h, sz: dd, color: tower ? '#C99A72' : pick(['#EFC98E', '#E9AC7C', '#F5DDB0', '#DE9574', '#F7E8CC', '#EDBF96']) });
      (pr() < 0.6 ? gab : hip).push({ x: bx, y: h, z: bz, sx: ww, sy: 2 + pr() * 1.2, sz: dd, color: pick(['#FFFFFF', '#F2DCCB', '#E3C4B4']) });
    }
    const wins = canvasTex(256, 256, (g, W) => { g.fillStyle = '#fff'; g.fillRect(0, 0, W, W); g.fillStyle = 'rgba(120,70,40,0.13)'; g.fillRect(0, 214, W, 42); g.fillRect(150, 0, 60, 60); for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) { const x = 24 + i * 78, y = 22 + j * 76; g.fillStyle = '#4A4046'; g.fillRect(x + 11, y, 26, 40); if ((i + j) % 4 !== 1) { g.fillStyle = (i + j) % 3 ? '#4E8063' : '#9A6242'; g.fillRect(x, y - 2, 12, 44); g.fillRect(x + 36, y - 2, 12, 44); } g.fillStyle = '#FFF4DC'; g.fillRect(x - 2, y + 43, 52, 5); } });
    const T = new THREE.Color(C.tile), t = new THREE.Color(), tiles = g => paint(g, (x, y, z) => t.copy(T).multiplyScalar(y < 0.02 ? 0.72 : 0.92 + 0.16 * noise(x * 9, y * 6, z * 9)));
    const chimney = tint(new THREE.BoxGeometry(0.09, 0.5, 0.09).translate(0.22, 0.75, 0.1), '#E9C9A6');
    const gable = join([tiles(crease(new THREE.ExtrudeGeometry(new THREE.Shape([V2(-0.58, 0), V2(0.58, 0), V2(0.56, 0.12), V2(0, 1), V2(-0.56, 0.12)]), { depth: 1.12, bevelEnabled: false, steps: 5 }).translate(0, 0, -0.56), 0.4)), chimney]), hipG = join([tiles(crease(new THREE.CylinderGeometry(0.12, 0.8, 0.9, 4, 4).rotateY(Math.PI / 4).translate(0, 0.55, 0), 0.4)), tiles(new THREE.BoxGeometry(1.15, 0.12, 1.15).translate(0, 0.06, 0)), chimney]);
    for (const [g, list, mat] of [[join([new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)]), body, toon('#fff', { map: wins })], [gable, gab, mPaint], [hipG, hip, mPaint]]) { const m = scatter(k, g, list, { mat, shadow: false, prop: true }); m.receiveShadow = false; }
    for (const [z, h, col, sd] of [[-300, 34, '#8DB07A', 1], [-370, 62, '#7FA693', 2], [-440, 96, '#8AA9BE', 3]]) {
      const n = 130, g = new THREE.PlaneGeometry(900, 1, n, 5), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { const u = p.getY(i) + 0.5, x = p.getX(i), H1 = h * (0.62 + 0.5 * noise(x / 95 + sd * 7, sd) + 0.16 * noise(x / 31, sd * 3)); p.setXYZ(i, x, H1 * Math.sin(u * 1.57), z - 26 * u + 5 * noise(x / 24, u * 4, sd)); }
      g.computeVertexNormals(); farPut(weather(join([g]), col, { size: 42, blotch: 0.12, top: 1 }));
    }
  }
  const farM = k.mesh(join(far), mPaint), farW = k.mesh(join(farWall), walls[2]), farB = scatter(k, bayG, bays, { mat: mPaint, shadow: false });
  for (const m of [farM, farW, farB]) { m.userData.prop = true; m.castShadow = false; }

  // trees: flame-shaped cypresses and umbrella pines with forked trunks
  {
    const flame = sd => {
      const g = new THREE.CylinderGeometry(0.5, 0.5, 1, 22, 20).translate(0, 0.5, 0), p = g.attributes.position, c = new THREE.Color(), cols = ['#2A5340', '#3A6B47', '#5A8A4F'].map(q => new THREE.Color(q));
      for (let i = 0; i < p.count; i++) { const y = p.getY(i), a = Math.atan2(p.getZ(i), p.getX(i)), q = Math.sin(Math.PI * (0.06 + 0.94 * y) ** 0.62) ** 0.8 * (0.42 + 0.1 * Math.cos(a * 5 + y * 5 + sd) + 0.05 * Math.cos(a * 9 - y * 11)); const cap = Math.hypot(p.getX(i), p.getZ(i)) < 0.1 ? 0 : 1; p.setXYZ(i, Math.cos(a) * q * cap, y, Math.sin(a) * q * cap); }
      g.computeVertexNormals(); return join([paint(g, (x, y, z) => { const a = Math.atan2(z, x), q = Math.cos(a * 5 + y * 5 + sd) + noise(a * 3, y * 9, sd) * 0.9; return c.copy(cols[q > 0.75 ? 2 : q > -0.35 ? 1 : 0]); }), tint(new THREE.CylinderGeometry(0.09, 0.13, 0.1, 8), C.bark)]);
    };
    const pine = sd => {
      const r = rng(sd), G = [], col = ['#3F7440', '#5B9148', '#8AB357'], trunk = [V(0, 0, 0), V(0.25, 2.4, 0.1), V(0.1, 4.8, 0), V(0.3, 6.2, 0)]; G.push(paint(tubeGeo(trunk, [0.34, 0.2], { seg: 11, noise: 0.25, rand: r }), (x, y, z) => (Math.sin(y * 6 + Math.atan2(z, x) * 3) > 0.35 ? '#8F6146' : C.bark)));
      for (const [x, y, z, s] of [[-2.5, 7.4, 0.4, 3.9], [2.6, 7.2, 0.5, 3.8], [0.2, 8.2, -0.4, 4.8], [0.6, 7.3, 2.0, 3.4], [-0.4, 7.1, -2.2, 3.4]]) { G.push(tint(tubeGeo([V(0.2, 5.2, 0), V(x * 0.5, 6.0, z * 0.5), V(x * 0.9, y - 0.2, z * 0.9)], [0.16, 0.07], { seg: 7 }), C.bark), place(foliage(sd * 7 + Math.round(x * 10), { leaves: 60, size: 0.17, colors: col, squash: 1, lobes: 8 }), x, y, z, { sx: s, sy: 1.9, sz: s })); }
      return join(G);
    };
    const cy = [], cy2 = [], pr = rng(7);
    for (let x = -112; x <= 104; x += 7) (pr() < 0.5 ? cy : cy2).push({ x: x + pr() * 3, y: 0, z: -90 - pr() * 2, sx: 3 + pr(), sz: 3 + pr(), sy: 11 + pr() * 5 });
    for (const [x, z, h] of [[-24, -24, 9.5], [-20.5, -25.5, 11.5], [-17.5, -24, 8.5], [27, -36, 11], [30, -37, 13], [33, -35, 10], [21, -58, 12], [24, -60, 10]]) (pr() < 0.5 ? cy : cy2).push({ x, y: 0, z, sx: h * 0.26, sz: h * 0.26, sy: h });
    for (const [g, l] of [[flame(1), cy], [flame(4), cy2]]) scatter(k, g, l, { prop: true });
    scatter(k, pine(2), [[20, -20, 1], [27, -26, 1.25], [-19, -13, 0.95], [-30, -9, 1.2], [38, -30, 1.1]].map(([x, z, s], i) => ({ x, y: 0, z, s, ry: i * 1.9 })), { prop: true });
  }
  // clouds: one soft lobed form each, flat underneath
  const clouds = [];
  {
    const sr = rng(19), c = new THREE.Color(), a = new THREE.Color('#FFFDF6'), b = new THREE.Color('#F6CDB2');
    const puff = sd => { const g = new THREE.IcosahedronGeometry(1, 7), p = g.attributes.position, L = Array.from({ length: 9 }, (_, i) => [V(-0.85 + i * 0.21, 0.1 + 0.55 * noise(i * 1.7, sd) , 0.2 * noise(i, sd * 3)), 0.34 + 0.2 * Math.sin(Math.PI * (i + 0.5) / 9) + 0.08 * noise(i * 3.1, sd)]), d = V(); for (let i = 0; i < p.count; i++) { d.fromBufferAttribute(p, i).normalize(); let m = 0.12; for (const [o, r] of L) { const t = d.dot(o), q = r * r - o.lengthSq() + t * t; if (q > 0) m = Math.max(m, t + Math.sqrt(q)); } const y = d.y * m; p.setXYZ(i, d.x * m, y < -0.16 ? -0.16 + (y + 0.16) * 0.15 : y, d.z * m); } return paint(crease(g, 1.1), (x, y, z, nx, ny) => c.copy(y < 0.02 || ny < -0.1 ? b : a)); };
    const G = [puff(1), puff(5), puff(9)], M = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
    for (let i = 0; i < 11; i++) { const m = new THREE.Mesh(G[i % 3], M), s = 7 + sr() * 7; m.scale.set(s * 1.5, s * 0.8, s); m.position.set(-130 + i * 26 + sr() * 12, 34 + sr() * 62, -150 - sr() * 70); m.userData.prop = true; clouds.push(m); root.add(m); }
  }

  // =========================================================
  // LIFE
  // =========================================================
  { // capers and grass in the joints
    const flower = (x, y, z) => join([...[0, 1, 2, 3].map(i => tint(place(new THREE.SphereGeometry(0.5, 7, 5), x + Math.cos(i * 1.57) * 0.032, y + Math.sin(i * 1.57) * 0.032, z, { sx: 0.06, sy: 0.05, sz: 0.018 }), '#FFF6F2')), tint(new THREE.ConeGeometry(0.012, 0.07, 6).rotateX(Math.PI / 2).translate(x, y, z + 0.03), '#C76BA6')]);
    const greens = ['#4C8A55', '#6FA75E', '#A3C873'];
    const caper = sd => join([place(foliage(sd, { leaves: 60, size: 0.24, colors: greens, lobes: 7 }), 0, 0.08, -0.02, { sx: 0.62, sy: 0.36, sz: 0.36 }), ivy([[-0.16, 0.05, 0.16], [-0.24, -0.16, 0.2], [-0.2, -0.42, 0.15], [-0.27, -0.7, 0.1]], { seed: sd, per: 20, size: 0.12, spread: 0.07, colors: greens }), ivy([[0.12, 0.05, 0.16], [0.18, -0.14, 0.21], [0.24, -0.36, 0.16]], { seed: sd + 4, per: 20, size: 0.11, spread: 0.07, colors: greens }), flower(-0.12, 0.17, 0.17), flower(0.14, 0.12, 0.19), flower(-0.22, -0.2, 0.25), flower(0.03, 0.02, 0.23)]);
    const list = (f, t) => weeds.filter((w, i) => w[4] === t && i % 2 === f).map(([a, R, y, s]) => { const [x, z] = onR(a, R); return { x, y, z, ry: a, s }; });
    for (const f of [0, 1]) for (const [t, g] of [['c', caper(3 + f)], ['t', tuft(5 + f, { blades: 9, height: 0.36, spread: 0.2, width: 0.03, colors: ['#5E8E45', '#86B352', '#C9C062'] })]]) { const l = list(f, t); if (l.length) scatter(k, g, l, { parent: tilt, prop: true, sway: (tm, it, i) => Math.sin(tm * 1.6 + i * 2.1) * 0.03 * (1 + 3 * gustAt(tm)) }); }
    const r = rng(31), G = []; for (let i = 0; i < 34; i++) { const q = r() < 0.5 ? -1 : 1, a = q * (0.55 + r() * 1.4), R = 12.9 + r() * 3.4; G.push({ x: Math.sin(a) * R, y: 0, z: Math.cos(a) * R, ry: r() * 6, s: 0.6 + r() * 0.7 }); } scatter(k, tuft(9, { blades: 7, height: 0.26, spread: 0.2, width: 0.04 }), G, { prop: true, shadow: false });
  }
  { // visitors holding the tower up, and the friends who take the picture
    const crowd = [], W = '#F6F1E6', add = (x, z, ry, o) => crowd.push(place(person(o), x, 0, z, { ry }));
    const push = (o, d = 1) => ({ hands: d > 0 ? [[0.5, 1.42, 0.16], [0.58, 1.3, -0.12]] : [[-0.58, 1.3, -0.12], [-0.5, 1.42, 0.16]], lean: [d * 0.16, 0], feet: [[-0.34 * d - 0.1, 0, 0.08], [0.1 * d + 0.1, 0, -0.06]], ...o });
    const snap = o => ({ hands: [[-0.09, 1.52, 0.34], [0.09, 1.52, 0.34]], hip: [0, 0.8, -0.06], lean: [0, 0.1], feet: [[-0.22, 0, 0.12], [0.22, 0, -0.16]], ...o });
    add(-13.2, -6.5, 0.2, push({ shirt: '#E4573D', legs: '#3D5A80', hat: '#F4E2B0', bag: '#2F7F6D' })); add(-15.4, -7.6, 0, push({ shirt: '#F2C14E', legs: '#5A4B7A', hair: '#2A1E1A', skin: '#A8704C' }));
    add(-11.6, -5.2, 3.6, snap({ shirt: '#4DA1A9', legs: '#7A5C46', bag: '#D9534F' })); add(-17.6, -9.4, 0.4, push({ shirt: '#7BAE7F', legs: W, skin: '#F2C9A8', hair: '#C98A3B' }));
    add(13.6, -7.2, 0, push({ shirt: '#3F88C5', legs: '#E8DCC0', hat: '#D9534F' }, -1)); add(15.8, -8.4, -0.2, push({ shirt: '#D96BA0', legs: '#3B3F58', hair: '#1F1A1A', skin: '#8A5A3C', bag: '#F2C14E' }, -1)); add(17.9, -6.6, -0.5, snap({ shirt: W, legs: '#4F6D4F', hat: '#3D5A80' }));
    add(18.6, -11.5, 0.2, push({ shirt: '#F28F3B', legs: '#2F4858' }, -1)); add(12.6, -5.4, 2.8, snap({ shirt: '#7F6BB3', legs: '#C7B28A', hair: '#D8B36A' }));
    // one lies in the grass to get it all in, one sits and has had enough
    crowd.push(place(person(snap({ shirt: '#58A4B0', legs: '#4A4E69' })), -14.6, 0.16, -3.6, { rx: -1.35, ry: 0.7 })); add(16.4, -4.6, -0.5, { hands: [[-0.2, 0.42, 0.42], [0.2, 0.42, 0.42]], hip: [0, 0.16, 0], feet: [[-0.2, 0, 0.75], [0.22, 0, 0.7]], sitY: 0.2, shirt: '#E4573D', legs: '#2F4858', hat: '#F4E2B0' });
    // the souvenir stall: striped awning, a counter of little leaning towers
    const st = [], S = (g, col) => st.push(col ? tint(g, col) : g), mini = weather(turned([[0.085, 0], [0.085, 0.03], [0.07, 0.03], [0.07, 0.09], [0.08, 0.1], [0.07, 0.11], [0.07, 0.17], [0.08, 0.18], [0.07, 0.19], [0.07, 0.25], [0.08, 0.26], [0.07, 0.27], [0.07, 0.33], [0.055, 0.34], [0.055, 0.4], [0.06, 0.42], [0, 0.42]], 10, 0.4), C.marble);
    S(block(3.4, 0.95, 1.1, { bevel: 0.03 }).translate(0, 0.48, 0), '#E9CF9E'); for (let i = 0; i < 6; i++) S(block(0.08, 0.7, 0.03, { bevel: 0.01 }).translate(-1.4 + i * 0.56, 0.48, 0.56), C.wood); S(block(3.7, 0.08, 1.35, { bevel: 0.03 }).translate(0, 0.98, 0.05), C.wood);
    for (let i = 0; i < 13; i++) st.push(place(mini, -1.6 + (i % 7) * 0.5 + (i > 6 ? 0.24 : 0), 1.02, i > 6 ? -0.2 : 0.35, { s: i % 5 === 2 ? 1.7 : 1.15, rz: -0.12 })); for (const x of [-1.75, 1.75]) for (const z of [-0.6, 0.75]) S(new THREE.CylinderGeometry(0.035, 0.035, 2.7 - (z > 0 ? 0.35 : 0), 8).translate(x, 1.35 - (z > 0 ? 0.17 : 0), z), W);
    for (let i = 0; i < 9; i++) { const s = plate([[-0.215, -1.05], [0.215, -1.05], [0.215, 1.05], [-0.215, 1.05]], 0.05).rotateX(-Math.PI / 2 + 0.25), v = plate([[-0.215, 0.16], [0.215, 0.16], [0.215, -0.04], [0, -0.14], [-0.215, -0.04]], 0.04); S(s.translate(-1.72 + i * 0.43, 2.55, 0.15), i % 2 ? W : C.red); S(v.translate(-1.72 + i * 0.43, 2.17, 1.17), i % 2 ? W : C.red); }
    crowd.push(place(join(st), 21.5, 0, -7.5, { ry: -0.45 }), place(person({ shirt: W, legs: '#3B3F58', shorts: false, hair: '#8C8C8C', hands: [[-0.3, 1.02, 0.4], [0.3, 1.02, 0.4]] }), 21.7, 0, -8.6, { ry: -0.45 }));
    const m = k.mesh(join(crowd), mPaint); m.userData.prop = true;
    // one of them waves from the terrace when you get there
    const pal = k.mesh(person({ shirt: '#F2C14E', legs: '#3D5A80', hat: '#F6F1E6', hair: '#3A2A20', hands: [[-0.5, 1.98, 0.1], [0.24, 1.08, 0.36]] }), mPaint, tilt), [px, pz] = onR(-46 * D, 6.96); pal.position.set(px, YT, pz); pal.rotation.y = -0.35; pal.userData.prop = true;
    const star = plate(Array.from({ length: 16 }, (_, i) => { const a = i * Math.PI / 8, r = i % 2 ? 0.16 : i % 4 ? 0.3 : 0.62; return [Math.sin(a) * r, Math.cos(a) * r]; }), 0.02, { bevel: 0 }), flash = new THREE.Mesh(star, new THREE.MeshBasicMaterial({ color: '#FFFFFF', fog: false })); flash.userData.prop = true; flash.visible = false; root.add(flash);
    const cams = [[-11.75, 1.6, -4.7], [17.7, 1.6, -6.1], [12.75, 1.6, -5]]; let shot = 0, on = 0;
    spin.push((t, dt, rig) => {
      pal.rotation.z = Math.sin(t * 5) * 0.05 * (rig && rig.pos.y > 44 ? 1 : 0.2);
      if ((on -= dt) < 0) { flash.visible = false; if (rig && Math.floor(rig.pos.y / 3) > shot) { shot = Math.floor(rig.pos.y / 3); const c = cams[shot % 3]; flash.position.set(c[0], c[1], c[2]); flash.visible = true; on = 0.14; } }
      if (rig && rig.pos.y < 2) shot = 0;
    });
  }
  { // a cat asleep in loggia IV; it looks up when you climb past
    const c = catGeo(), g = new THREE.Group(), [x, z] = onR(-23.5 * D, 7.03), y = gb(3) + 0.18; g.position.set(x, y, z); g.rotation.y = -23.5 * D; g.scale.setScalar(1.5); g.userData.prop = true; tilt.add(g);
    const body = k.mesh(c.body, mPaint, g), tail = k.mesh(c.tail, mPaint, g), hd = new THREE.Group(); tail.position.set(0.28, 0.05, 0.05); hd.position.set(-0.29, 0.105, 0.06); g.add(hd); k.mesh(c.head, mPaint, hd);
    const eyes = k.mesh(join([-1, 1].flatMap(s => [tint(place(new THREE.SphereGeometry(0.5, 9, 7), s * 0.038, 0.012, 0.074, { sx: 0.04, sy: 0.04, sz: 0.02 }), '#CFE36B'), tint(place(new THREE.SphereGeometry(0.5, 7, 6), s * 0.038, 0.012, 0.083, { sx: 0.012, sy: 0.034, sz: 0.012 }), '#1C1C1C')])), mPaint, hd);
    let up = 0;
    spin.push((t, dt, rig) => {
      const near = rig && Math.abs(rig.pos.y - y * cL) < 3.2 && Math.abs(rig.pos.x) < 6; up += ((near ? 1 : 0) - up) * Math.min(1, dt * 2.5);
      body.scale.y = 1 + 0.035 * Math.sin(t * 1.7); hd.position.set(-0.29 + up * 0.06, 0.105 + up * 0.065, 0.06); hd.rotation.set(0.12 * (1 - up), up * clamp(rig ? (rig.pos.x - x) * 0.25 : 0, -0.7, 0.7), 0.14 * (1 - up)); eyes.visible = up > 0.5 && Math.sin(t * 0.9) > -0.97; tail.rotation.z = Math.sin(t * 1.4) * 0.1 + up * 0.14 * Math.sin(t * 5);
    });
  }
  { // the bell-ringer's washing, strung between two columns of loggia III
    const a = onR(colPhi(-3), RC + 0.19), b = onR(colPhi(-1), RC + 0.19), y = gb(2) + 3.35, dy = u => y - 0.5 * u * (1 - u), pt = u => V(lerp(a[0], b[0], u), dy(u), lerp(a[1], b[1], u)), ry = Math.atan2(a[1] - b[1], b[0] - a[0]);
    const line = k.mesh(tint(tubeGeo([0, 0.25, 0.5, 0.75, 1].map(pt), [0.014, 0.014], { seg: 5 }), '#E9DDB8'), mPaint, tilt); line.userData.prop = true;
    const shirt = [[-0.13, 0], [-0.32, -0.12], [-0.25, -0.26], [-0.18, -0.21], [-0.2, -0.62], [0.2, -0.62], [0.18, -0.21], [0.25, -0.26], [0.32, -0.12], [0.13, 0], [0, -0.05]], sock = [[-0.05, 0], [-0.05, -0.24], [0.1, -0.3], [0.13, -0.24], [0.05, -0.18], [0.05, 0]], shorts = [[-0.2, 0], [-0.25, -0.42], [-0.03, -0.44], [0, -0.2], [0.03, -0.44], [0.25, -0.42], [0.2, 0]];
    [[0.18, shirt, '#F6F1E6'], [0.33, sock, C.red], [0.4, sock, C.red], [0.64, shorts, '#4E7FB0'], [0.84, shirt, '#F2C14E']].forEach(([u, o, col], i) => {
      const g = k.mesh(tint(plate([...o].reverse(), 0.03, { bevel: 0 }), col), mPaint, tilt), p = pt(u); g.position.copy(p); g.rotation.order = 'YXZ'; g.userData.prop = true;
      spin.push((t, dt, rig, gust) => { g.rotation.set(-0.35 * gust - 0.07 - (0.05 + 0.3 * gust) * Math.sin(t * (1.7 + gust * 2) + i * 1.3), ry, 0.03 * Math.sin(t * 1.1 + i)); });
    });
  }
  { // mud nests under the cornices; the chicks shout for food when somebody passes
    const nest = weather(rough(join([turned([[0, -0.16], [0.07, -0.145], [0.13, -0.08], [0.16, 0.0], [0.145, 0.02], [0.12, -0.03], [0, -0.05]], 16)]), { amount: 0.035, size: 0.05, angle: 1 }), '#A98258', { blotch: 0.2, size: 0.06 });
    const chick = x => join([tint(place(new THREE.SphereGeometry(0.5, 10, 8), x, 0, 0.02, { s: 0.085 }), '#4A3F4E'), tint(place(new THREE.SphereGeometry(0.5, 8, 6), x, -0.025, 0.045, { s: 0.06 }), '#F3D9C0'), tint(new THREE.ConeGeometry(0.022, 0.05, 6).rotateX(1.2).translate(x, 0.0, 0.075), '#F2C230')]), chicks = join([chick(-0.07), chick(0), chick(0.07)]);
    const at0 = [[0, -30], [1, 30], [2, -24], [3, 24], [4, -30], [5, 30]], list = at0.map(([i, a]) => { const [x, z] = onR(a * D, 7.3); return { x, y: gb(i) + 5.4, z, ry: a * D, s: 1.25 }; }); scatter(k, nest, list, { parent: tilt, prop: true });
    const ms = list.map(it => { const m = k.mesh(chicks, mPaint, tilt); m.position.set(it.x, it.y, it.z); m.rotation.y = it.ry; m.scale.setScalar(1.25); m.userData.prop = true; m.castShadow = false; return m; }); let cry = 0;
    spin.push((t, dt, rig) => { cry -= dt; ms.forEach((m, i) => { const near = rig && Math.hypot(rig.pos.x - m.position.x, rig.pos.y - m.position.y) < 6; m.position.y += (list[i].y + (near ? 0.045 + 0.03 * Math.abs(Math.sin(t * 11 + i)) : -0.05) - m.position.y) * Math.min(1, dt * 12); if (near && cry < 0) { cry = 2.6; chitter(0.012); } }); });
  }
  { // swifts wheel round the tower at the climber's height
    const N = 13, m = new THREE.InstancedMesh(swiftGeo(), mPaint, N), M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ'), p = V(), s = V(2.2, 2.2, 2.2); m.userData.prop = true; m.frustumCulled = false; root.add(m); let hy = 14;
    spin.push((t, dt, rig) => {
      if (rig) hy += (Math.max(9, rig.pos.y + 2) - hy) * Math.min(1, dt * 0.5);
      for (let i = 0; i < N; i++) { const w = 0.42 + (i % 4) * 0.05, a = t * w + i * 1.31, rx = 15 + (i * 7 % 5) * 2.2, rz = 7 + (i % 3) * 2, b = 0.5 * Math.sin(t * 1.3 + i * 2); p.set(Math.cos(a) * rx, hy + (i * 5 % 7) - 3 + Math.sin(t * 0.7 + i) * 1.4, -11 + Math.sin(a) * rz); q.setFromEuler(e.set(b * 0.2, Math.atan2(-Math.sin(a) * rx, Math.cos(a) * rz) + Math.PI, 0.55 + b)); m.setMatrixAt(i, M.compose(p, q, s)); }
      m.instanceMatrix.needsUpdate = true;
    });
  }
  const perch = [];
  for (const [i, cc] of [[0, -3], [1, 0], [3, 2], [5, -3]]) { const [x, z] = onR(colPhi(cc), RC + 0.12); perch.push(W3(x, gb(i) + 4.36, z)); }
  { const [x, z] = onR(2.6 / 7.6, 7.55); perch.push(W3(x, YG + 0.01, z)); } { const [x, z] = onR(1.9 / RB, RB + 0.05); perch.push(W3(x, YB0 + BSILL + 0.01, z)); }
  perch.push([-6, 0, 10.6], [5.4, 0, 11.6]);
  flock(k, perch);
  drift(k, { count: 30, colors: ['#9CBF5A', '#E3B75A', '#FBF1DC'], area: [-14, 14, 0.5, 16], size: 0.1, fall: 0.35, wind: t => 0.1 + gustAt(t) * 0.6 });
  const chips = [1, 2, 3].map(i => marbleC(rock(i, { detail: 1 }), C.cream));
  dropper(k, {
    every: 11,
    spots: () => [-1.6, -0.6, 0.6, 1.6].map(s => { const [x, z] = onR(s / 7.4, 7.5); return W3(x, gb(2) + 5.9, z); }),
    make: () => {
      const g = new THREE.Group();
      for (const c of chips) { const m = k.mesh(c, mPaint, g); m.scale.setScalar(0.13 + Math.random() * 0.12); m.position.set((Math.random() - 0.5) * 0.25, Math.random() * 0.2, 0); }
      return g;
    },
    sound: ['crumble', 1.3],
  });

  let lastGust = 0, lastRing = 0;
  const yBelfry = P(0, YT)[1];
  k.tickers.push((dt, host, rig) => {
    const g = gustAt(k.time), r = ringEnv(k.time);
    if (host && rig && rig.pos.y > 33 && g > 0.05 && lastGust <= 0.05) k.emit({ type: 'gust', say: 'RAFFICA!' });
    if (host && rig && rig.pos.y > 38 && r > 0.02 && lastRing <= 0.02) k.emit({ type: 'bells', say: 'DONG!' });
    lastGust = g; lastRing = r;
    for (const h of k.holds) h.strain = (h.ay > 33 ? 0.4 * g * sm(33, 56, h.ay) : 0) + (h.ay > yBelfry ? 0.3 * r : 0);
  });
  k.onEvent.gust = () => {};
  k.onEvent.bells = () => {};

  let wind = null, tweetAt = 2, prevAng = 0, prevVel = 0;
  const held = [null, null, null, null];
  k.anim((dt, t, rig) => {
    for (const c of clouds) { c.position.x += dt * 0.7; if (c.position.x > 160) c.position.x = -160; }
    const g = gustAt(t), a = audioOut();
    for (const f of flaps) if (!rig || Math.abs(rig.pos.y - f.y) < 16) f.c.wave(t + f.ph, 0.25 + g * 0.75);
    for (const f of spin) f(t, dt, rig, g);
    plumb.rotation.z = LEAN + Math.sin(t * 1.1) * 0.008 + g * 0.03 * Math.sin(t * 2.3);
    // every grip taken up in the belfry sets the nearest bell humming
    if (rig) rig.limbs.forEach((l, i) => {
      const id = l.grip?.hold?.id ?? null;
      if (id !== held[i] && id !== null && rig.pos.y > yBelfry) { const b = bells.reduce((m, q) => (Math.abs(q.x - l.grip.x) < Math.abs(m.x - l.grip.x) ? q : m)); b.v += 1.5; bellTone(b.note, 0.07); }
      held[i] = id;
    });
    for (const b of bells) { b.v += (-b.a * 9 - b.v * 0.5 + ringEnv(t) * 1.6 * Math.sin(t * 3 + b.note)) * Math.min(dt, 0.03); b.a = clamp(b.a + b.v * Math.min(dt, 0.03), -0.6, 0.6); b.g.rotation.x = b.a; }
    const ang = bellAng(t), vel = ang - prevAng;
    if (a && ringEnv(t) > 0.15 && vel * prevVel < 0) {
      const y = rig ? rig.pos.y : 30, near = clamp(1 - Math.abs(y - 51) / 40, 0.15, 1);
      bellTone(ang > 0 ? 43 : 47, 0.32 * near * ringEnv(t));
    }
    prevVel = vel; prevAng = ang;
    if (!a) return;
    wind ??= makeWind(a.ctx, a.master, 0.28);
    const y = rig ? rig.pos.y : 30;
    wind.update(dt, g * sm(30, 44, y), clamp((y - 4) / 50, 0, 1), 0);
    if (rig && y < 16 && (tweetAt -= dt) < 0) { tweetAt = 3 + Math.random() * 6; tweet(0.04 * (1 - y / 16)); }
  });
  const dispose = k.dispose;
  k.dispose = () => { wind?.stop(); dispose(); };

  const W2 = (x, y) => P(x, y);
  const cpS = i => { const [x, y] = START[i], yb = gb(i); return [W2(x - 0.08, yb + y), W2(x + 0.08, yb + y), W2(x + 0.2, yb + 0.18), W2(x - 0.2, yb + 0.18)]; };
  const cpAt = yb => [W2(-colPhi(0) * RC, yb + 1.4), W2(colPhi(0) * RC, yb + 1.4), W2(0.3, yb + 0.18), W2(-0.3, yb + 0.18)];
  const sec = (name, y) => ({ name, y: y * cL });
  return Object.assign(k, {
    name: 'PISA',
    depthRange: [-1, 10.5],
    camFar: 760,
    fog: new THREE.Fog(C.haze, 60, 720),
    lights: { ambient: ['#CBD6F2', 1.3], sun: ['#FFE7B8', 2.4] },
    sunOffset: [-10, 9, 12],
    ink: '#241A1E',
    checkpoints: [
      { name: 'PIAZZA', y: 0, grips: [null, null, [0.35, 0], [-0.35, 0]] },
      { name: 'LOGGIA I', y: gb(0) * cL, grips: cpAt(gb(0)) },
      { name: 'LOGGIA II', y: gb(1) * cL, grips: cpS(1) },
      { name: 'LOGGIA IV', y: gb(3) * cL, grips: cpS(3) },
      { name: 'LOGGIA VI', y: gb(5) * cL, grips: cpS(5) },
      { name: 'TERRACE', y: YT * cL, grips: [W2(-0.35, YT + 0.97), W2(0.35, YT + 0.97), W2(0.3, YT), W2(-0.3, YT)] },
    ],
    title: { grips: [W2(-colPhi(0) * RC, gb(0) + 2.6), W2(colPhi(0) * RC, gb(0) + 3.0), W2(colPhi(0) * RC, gb(0) + 1.0), null] },
    sections: [
      sec('PIAZZA', 0), sec('THE DOOR', 2.6), sec('BLIND ARCADE', 7.6), sec('RESTAURO', gb(0)), sec('LA GRANDE STAMPA', gb(1)), sec('CALCINACCI', gb(2)),
      sec('ARCHI MURATI', gb(3)), sec('PUNTELLI', gb(4)), sec('LA GONDOLA', gb(5)), sec('BELFRY', YT), sec('LE CAMPANE', YB0 + 3),
    ],
    finish, top: TOP * cL + 1, bounds: [-9, 13],
  });
}
