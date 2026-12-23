import * as THREE from 'three';
import { makeKit, toon, canvasTex, rng, GEO, FONT, flock, drift, dropper, tubeGeo } from '../kit.js';
import { block, turned, moulding, plate, crease, foliage, paint, paintMat, place, join, scatter } from '../shape.js';
import { audioOut, honk } from '../audio.js';
import { FX_LAYER } from '../post.js';
import { makeWind } from '../wind.js';

const C = {
  lime: '#E3D8C0', limeLight: '#EFE6D2', limeDark: '#C9BA9B', granite: '#3A3540', alu: '#A9BEDA', aluLight: '#DCE8F6', aluDark: '#66789A', chrome: '#C9DBF0',
  bronze: '#A86F2C', bronzeLight: '#D9A24B', bronzeDark: '#57371C', gold: '#EDBE5E', steel: '#4A4F5C', ink: '#1C1C1C',
  sidewalk: '#CFC7B8', curb: '#B3AA9A', asphalt: '#4A4852', cream: '#F2E8D2', wood: '#C99A62',
  cab: '#FFC22E', red: '#E8372B', pink: '#FF4D6D', yellow: '#FFE14D', blue: '#3D5AFE', sky: '#7CC8F2', haze: '#F6E2BE',
};

// faces: podium, shaft, crown/mast. Each tier steps back from the street.
const PZ = 1.6, SZ = 0.8, GZ = 0.68;
const PX = 9.5, SX = 6.25;
const TY = 10.4, FH = 3, DY = 31.4, PAR = 32.4, FENCE = PAR + 2.3, CTOP = 38.6;
const OBS = 43.2, CAP = 44.55, TOPY = 50.45;
const MR = 1.6, MZ = -MR;
const GUST_EVERY = 15, GUST_AT = 7, GUST_LEN = 3.6;
export const gustAt = t => { const p = ((t % GUST_EVERY) + GUST_EVERY) % GUST_EVERY - GUST_AT; return p > 0 && p < GUST_LEN ? Math.sin(Math.PI * p / GUST_LEN) ** 2 : 0; };
const sm = (a, b, v) => THREE.MathUtils.smoothstep(v, a, b), { lerp, clamp } = THREE.MathUtils, { PI, sin, cos, abs, hypot } = Math;
const V = (x, y, z = 0) => new THREE.Vector3(x, y, z);
const flip = g => { const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) [ix[i], ix[i + 1]] = [ix[i + 1], ix[i]]; return g; };
// place(), but a mirrored piece stays right side out
const at = (g, x, y, z, o = {}) => { const q = place(g, x, y, z, o); return (o.sx ?? 1) * (o.sy ?? 1) * (o.sz ?? 1) < 0 ? flip(q) : q; };
const paintGores = (g, n, cols, alongX) => { const p = g.attributes.position, c = g.attributes.color, k = new THREE.Color(), base = new THREE.Color(); for (let i = 0; i < p.count; i++) { const a = alongX ? Math.atan2(p.getZ(i), p.getY(i)) : Math.atan2(p.getX(i), p.getZ(i)), q = cols[((Math.round(a / (2 * PI) * n) % n) + n) % n % 2]; base.fromBufferAttribute(c, i); const l = base.r + base.g + base.b, l0 = q.r + q.g + q.b; k.copy(q).multiplyScalar(clamp(l / l0, 0.6, 1.1)).toArray(c.array, i * 3); } return g; };

// ---------- carving: low relief whose light is painted in, so it reads without a net of ink lines ----------
const KEY = [-0.42, 0.66, 0.62], WARM = new THREE.Color('#FFF1CC');
function carve(geo, base, { amp = 1, soft = false } = {}) {
  const g = soft || !geo.index ? geo : geo.toNonIndexed(), p = g.attributes.position, n = p.count, col = new Float32Array(n * 3);
  const b = new THREE.Color(base), c = new THREE.Color(), u = V(), v = V(), o = V(), N = g.attributes.normal;
  const tone = (x, y, z) => {
    const s = (x * amp * KEY[0] + y * amp * KEY[1] + z * KEY[2]) / hypot(x * amp, y * amp, z);
    c.copy(b);
    if (s > 0.7) c.multiplyScalar(1.12).lerp(WARM, 0.22); else if (s < 0.42) { const k = s > 0.05 ? 0.76 : 0.55; c.setRGB(c.r * k * 0.97, c.g * k * 0.97, c.b * k * 1.08); }
  };
  for (let i = 0; i < n; i++) {
    if (soft) tone(N.getX(i), N.getY(i), N.getZ(i));
    else if (i % 3 === 0) { o.fromBufferAttribute(p, i); u.fromBufferAttribute(p, i + 1).sub(o); v.fromBufferAttribute(p, i + 2).sub(o); u.cross(v).normalize(); tone(u.x, u.y, u.z || 1e-6); }
    c.toArray(col, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (!g.index) g.setIndex([...Array(n).keys()]);
  return g;
}
// A rib with a sharp spine along a path [[x, y], ...]; width runs from w to w2. The unit of all the cast ornament.
function ridge(path, w, h, color, { w2 = w, z = 0, amp = 2.6, shadow = null } = {}) {
  const pos = [], n = path.length, P = path.map(([x, y], i) => {
    const a = path[Math.max(0, i - 1)], b = path[Math.min(n - 1, i + 1)], d0 = i ? Math.atan2(y - a[1], x - a[0]) : null, d1 = i < n - 1 ? Math.atan2(b[1] - y, b[0] - x) : null;
    const A = d0 ?? d1, B = d1 ?? d0, half = Math.atan2(sin(B - A), cos(B - A)) / 2, m = A + half + PI / 2, t = n > 1 ? i / (n - 1) : 0, k = lerp(w, w2, t) / 2 / Math.max(0.35, cos(half));
    return { l: [x + cos(m) * k, y + sin(m) * k, z], r: [x - cos(m) * k, y - sin(m) * k, z], s: [x, y, z + h * lerp(1, w2 / w, t)] };
  });
  for (let i = 0; i + 1 < n; i++) { const a = P[i], b = P[i + 1]; pos.push(...a.l, ...a.s, ...b.s, ...a.l, ...b.s, ...b.l, ...a.r, ...b.s, ...a.s, ...a.r, ...b.r, ...b.s); }
  const a = P[0], b = P[n - 1]; pos.push(...a.l, ...a.r, ...a.s);
  if (w2) pos.push(...b.r, ...b.l, ...b.s);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const out = carve(crease(g, 0.2), color, { amp });
  return shadow ? join([flat(path.map(([x, y]) => [x + w * 0.16, y - w * 0.2]), w * 1.25, shadow, { w2: w2 * 1.25, z: z + 0.001 }), out]) : out;
}
function flat(path, w, color, { w2 = w, z = 0 } = {}) {
  const g = ridge(path, w, 0.0005, color, { w2, z });
  return paint(g, () => color);
}
const tint = (geo, color) => { const c = new THREE.Color(color); return paint(geo, () => c); };
const arc = (cx, cy, r, a0, a1, n = 8) => Array.from({ length: n + 1 }, (_, i) => { const a = lerp(a0, a1, i / n); return [cx + cos(a) * r, cy + sin(a) * r]; });
// bevels under 2 cm only flicker at play distance, so small parts stay crisp
const blockAt = (x1, x2, y1, y2, z1, z2, color, bevel = 0.015) => at(carve(bevel < 0.02 ? new THREE.BoxGeometry(x2 - x1, y2 - y1, z2 - z1) : block(x2 - x1, y2 - y1, z2 - z1, { bevel }), color), (x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2);
const tube = (pts, r, color, o = {}) => carve(tubeGeo(pts.map(p => V(...p)), [].concat(r, r).slice(0, 2), { seg: 8, rand: () => 0.5, ...o }), color, { soft: true });
const lathe = (prof, color, seg = 16, o) => carve(turned(prof, seg), color, { soft: true, ...o });
const ball = (r, color, sx = 1, sy = 1, sz = 1, seg = 14) => carve(new THREE.SphereGeometry(r, seg, Math.ceil(seg * 0.7)).scale(sx, sy, sz), color, { soft: true });
// flutes running up a face: shallow hollows, painted dark on the side away from the sun
function fluted(w, h, d, n, color, { hollow = 0.022, arris = 0.025 } = {}) {
  const X = [[-w / 2, 0]], fw = (w - arris * (n + 1)) / n;
  for (let i = 0; i < n; i++) { const x0 = -w / 2 + arris + i * (fw + arris); for (let j = 0; j <= 4; j++) X.push([x0 + fw * j / 4, -hollow * sin(PI * j / 4)]); }
  X.push([w / 2, 0]);
  const s = new THREE.Shape([[w / 2, -d], [-w / 2, -d], ...X].map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false }); g.rotateX(-PI / 2);
  return carve(crease(g, 0.75), color, { amp: 1.7 });
}

// ---------- deco ornament ----------
// Cast panels for between the windows, centred, z 0 = the wall. Relief stays under 5 cm: the frame and the sill are the holds, the picture isn't.
function spandrelGeo(kind, w, h) {
  const hw = w / 2, hh = h / 2, f = 0.055, S = '#443E5C', G = [], iw = hw - f, ih = hh - f;
  const R = (path, wd, o = {}) => G.push(ridge(path, wd, wd * 0.24, o.c ?? C.aluLight, { z: 0.012, shadow: S, ...o }));
  G.push(blockAt(-hw, hw, -hh, hh, -0.06, 0.012, '#5F5D76', 0.004));
  for (const s of [-1, 1]) G.push(at(carve(moulding([[0.012, -f / 2], [0.045, -f / 2], [0.045, 0], [0.02, f / 2]], w), C.alu), 0, s * (hh - f / 2), 0, { sy: s }), at(blockAt(-f / 2, f / 2, -hh, hh, 0, 0.04, C.alu, 0.01), s * (hw - f / 2), 0, 0));
  if (kind === 0) { // the sun coming up
    const cy = -ih, reach = a => Math.min(iw / Math.max(1e-3, abs(cos(a))), 2 * ih / Math.max(1e-3, sin(a)));
    for (let i = 0; i <= 8; i++) { const a = PI * (0.045 + 0.91 * i / 8), L = reach(a) * (i % 2 ? 0.76 : 0.93); R([[cos(a) * 0.23, cy + sin(a) * 0.23], [cos(a) * L, cy + sin(a) * L]], 0.05, { w2: i % 2 ? 0.1 : 0.17, c: i % 2 ? C.alu : C.aluLight }); }
    G.push(at(carve(plate([...arc(0, 0, 0.18, 0, PI, 12)], 0.05, { bevel: 0 }), C.gold), 0, cy, 0.02), at(ridge(arc(0, 0, 0.1, 0.1, PI - 0.1, 8), 0.07, 0.01, C.bronzeLight), 0, cy, 0.046));
  } else if (kind === 1) { // chevrons climbing a stem
    for (let i = 0; i < 3; i++) { const y = ih - 0.09 - i * ih * 0.6, k = 1 - i * 0.14; R([[-iw * 0.84 * k, y - iw * 0.5 * k], [0, y], [iw * 0.84 * k, y - iw * 0.5 * k]], 0.15, { c: i % 2 ? C.alu : C.aluLight }); }
    G.push(ridge([[0, -ih], [0, ih * 0.7]], 0.12, 0.02, C.gold, { z: 0.022, w2: 0.05 }));
  } else if (kind === 2) { // twin bolts of lightning
    for (const s of [-1, 1]) {
      R([[s * iw * 0.8, ih * 0.94], [s * iw * 0.42, ih * 0.1], [s * iw * 0.72, ih * 0.04], [s * iw * 0.3, -ih * 0.95]], 0.2, { w2: 0.02 });
    }
    for (let i = -1; i <= 1; i++) R([[i * 0.05, -ih], [i * iw * 0.17, ih * (i ? 0.55 : 0.92)]], 0.05, { w2: 0.12, c: i ? C.alu : C.gold });
  } else { // a lotus: leaves bending out from one stem
    for (const s of [-1, 1]) for (const [i, [ex, ey, w]] of [[0.93, -0.5, 0.15], [0.86, 0.36, 0.17], [0.46, 0.9, 0.17]].entries()) { const P = []; for (let j = 0; j <= 7; j++) { const u = j / 7; P.push([s * iw * (0.05 + ex * u ** 1.5), -ih + ih * (1 + ey) * (1 - (1 - u) ** 1.7)]); } R(P, w, { w2: 0.015, c: i === 1 ? C.alu : C.aluLight }); }
    R([[0, -ih], [0, ih * 0.93]], 0.13, { w2: 0.01, c: C.gold });
  }
  return join(G);
}
// one feather: two flat vanes meeting at the quill, light on one side and dark on the other, with a thin edge
function feather(L, W, color) {
  const o = [[W / 2, 0], [W / 2, L * 0.76], [W * 0.37, L * 0.9], [0, L], [-W * 0.37, L * 0.9], [-W / 2, L * 0.76], [-W / 2, 0]], h = W * 0.13, e = -0.01, pos = [];
  for (let i = 0; i < 6; i++) { const a = o[i], b = o[i + 1]; pos.push(0, 0, h, ...a, 0, ...b, 0, ...a, 0, ...a, e, ...b, e, ...a, 0, ...b, e, ...b, 0); }
  pos.push(0, 0, h, 0, L, 0, 0, L, 0);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); g.computeVertexNormals();
  return carve(g, color, { amp: 2.6 });
}
// A stylised eagle about 1.25 m tall, facing us with its head turned; raise 0 = wings folded like a cloak, 1 = thrown up.
function eagleGeo(base, light, dark, { raise = 0, look = 1 } = {}) {
  const G = [];
  const chest = [[0, 0], [0.16, 0.02], [0.22, 0.2], [0.27, 0.45], [0.26, 0.66], [0.19, 0.84], [0.13, 0.94], [0, 0.98]], girth = y => { const i = chest.findIndex(q => q[1] > y), a = chest[i - 1], b = chest[i]; return lerp(a[0], b[0], (y - a[1]) / (b[1] - a[1])); };
  G.push(carve(turned(chest, 20).scale(1, 1, 0.8), base, { soft: true }));
  for (let r = 0; r < 4; r++) for (let i = r % 2 ? -1.5 : -2; i <= 2; i++) { // breast feathers: rows of little shields
    const a = i * 0.36, y = 0.7 - r * 0.13, R = girth(y);
    G.push(at(flat([[-0.065, 0.035], [0, -0.035], [0.065, 0.035]], 0.028, dark), sin(a) * R, y, cos(a) * R * 0.8 + 0.01, { ry: a * 1.15, rx: Math.atan2(girth(y - 0.04) - girth(y + 0.04), 0.08) * -0.9 }));
  }
  G.push(at(ball(0.15, light, 0.95, 0.92, 0.95, 16), look * 0.03, 1.02, 0.05));
  const beak = plate([[0, 0.055], [0.1, 0.06], [0.2, 0.02], [0.225, -0.06], [0.2, -0.115], [0.165, -0.045], [0.06, -0.055], [0, -0.05]], 0.09, { bevel: 0.025 });
  G.push(at(carve(beak, C.gold), look * 0.13, 1.03, 0.1, { sx: look, ry: -look * 0.35 }));
  G.push(at(blockAt(-0.1, 0.1, -0.02, 0.025, -0.05, 0.05, dark, 0.012), look * 0.09, 1.085, 0.14, { rz: -look * 0.28, ry: -look * 0.35 }), at(ball(0.026, '#1C1C1C', 1, 1, 0.6), look * 0.1, 1.045, 0.182));
  for (const s of [-1, 1]) {
    for (let i = 0; i < (raise ? 6 : 4); i++) { const L = raise ? 1.25 - i * 0.13 : 0.84 - i * 0.09, a = raise ? 0.22 + i * 0.25 : PI - 0.02 - i * 0.1; G.push(at(feather(L, 0.17, i % 2 ? base : light), s * (0.22 + (raise ? -0.02 : i * 0.06)), 0.74 - (raise ? i * 0.045 : 0.02), (raise ? -0.04 : 0.06) - i * 0.022, { rz: -s * a })); }
    for (let i = 0; i < 4; i++) { const L = raise ? 0.56 - i * 0.07 : 0.4 - i * 0.03, a = raise ? 0.35 + i * 0.32 : PI - 0.02 - i * 0.12; G.push(at(feather(L, 0.15, i % 2 ? light : base), s * (0.21 + (raise ? -0.02 : i * 0.055)), 0.76, (raise ? 0.03 : 0.12) - i * 0.015, { rz: -s * a })); }
    G.push(at(ball(0.12, light, 0.9, 0.75, 0.8), s * 0.22, 0.76, raise ? 0.0 : 0.07));
    for (const d of [-0.05, 0, 0.05]) G.push(tube([[s * 0.1 + d * 0.6, 0.1, 0.14], [s * 0.11 + d, 0.05, 0.22], [s * 0.115 + d * 1.2, -0.03, 0.24]], [0.03, 0.012], C.gold, { seg: 6 }));
  }
  return join(G);
}
// ---------- textures ----------
// ashlar 4.8 m square: broad quiet blocks, a few stains, chips and hairline cracks; one map for all the stone, laid out in world metres
const STONE = 4.8;
const stoneTex = () => canvasTex(1024, 1024, (g, W, H) => {
  const r = rng(12), rows = 8, rh = H / rows;
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  for (let row = 0; row < rows; row++) for (let c = -1; c < 4; c++) {
    const x = c * 256 + (row % 2 ? 128 : 0), y = row * rh, v = r();
    g.fillStyle = v < 0.22 ? 'rgba(226,196,150,0.34)' : v < 0.42 ? 'rgba(176,164,170,0.24)' : v < 0.55 ? 'rgba(255,243,214,0.6)' : 'rgba(0,0,0,0)';
    if (c < 3 || row % 2 === 0) { g.fillRect(x, y, 256, rh); if (x < 0) g.fillRect(x + W, y, 256, rh); }
    g.fillStyle = 'rgba(255,250,228,0.75)'; g.fillRect(x + 5, y + 5, 246, 4);
    if (r() < 0.22) { g.fillStyle = 'rgba(150,118,74,0.45)'; g.beginPath(); const q = 12 + r() * 16; g.moveTo(x + 4, y + rh); g.lineTo(x + 4 + q, y + rh); g.lineTo(x + 4 + q * 0.4, y + rh - q * 0.5); g.lineTo(x + 4, y + rh - q); g.fill(); }
    if (r() < 0.14) { g.strokeStyle = 'rgba(110,84,56,0.6)'; g.lineWidth = 2.5; g.beginPath(); let px = x + 60 + r() * 130, py = y + 4; g.moveTo(px, py); for (let i = 0; i < 4; i++) g.lineTo(px += (r() - 0.4) * 26, py += 10 + r() * 16); g.stroke(); }
  }
  g.fillStyle = 'rgba(148,120,80,0.62)';
  for (let row = 0; row < rows; row++) { g.fillRect(0, row * rh, W, 4); for (let c = 0; c < 4; c++) g.fillRect(c * 256 + (row % 2 ? 128 : 0), row * rh, 4, rh); }
}, [1, 1]);
const onStone = (g, plain) => { const p = g.attributes.position, u = g.attributes.uv; for (let i = 0; i < p.count; i++) plain ? u.setXY(i, 0.19, 0.045) : u.setXY(i, p.getX(i) / STONE, p.getY(i) / STONE); return g; };

const glassMat = map => {
  const m = toon('#fff', { map });
  m.onBeforeCompile = sh => {
    sh.vertexShader = 'varying vec3 vWPos;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = 'varying vec3 vWPos;\n' + sh.fragmentShader.replace('#include <opaque_fragment>', `
      vec3 gV = normalize(vViewPosition), gN = normalize(normal), gR = reflect(-gV, gN);
      vec2 q = vec2(vWPos.x * 0.42, vWPos.y * 0.55) + gR.xy * 1.6;
      float puff = sin(q.x * 1.9 + sin(q.y * 1.7) * 0.8) * 0.5 + sin(q.x * 0.8 - q.y * 1.9 + 2.0) * 0.5 + 0.16 * sin(q.x * 6.1) * sin(q.y * 5.3);
      float fres = pow(1.0 - max(dot(gN, gV), 0.0), 3.0);
      outgoingLight = mix(outgoingLight, vec3(0.42, 0.66, 0.95), 0.27 + 0.5 * fres);
      outgoingLight = mix(outgoingLight, vec3(1.0, 0.93, 0.8), smoothstep(0.5, 0.54, puff) * 0.24 + smoothstep(0.72, 0.75, puff) * 0.1);
      float band = vWPos.x * 0.9 + vWPos.y * 0.62 + gR.x * 6.0 - gR.y * 4.0;
      outgoingLight += smoothstep(0.93, 0.95, sin(band)) * 0.13;
      #include <opaque_fragment>`);
  };
  return m;
};

// ---------- a sheet of painted offices: who works behind the windows ----------
const COLS = 8, ROWS = 4, CW = 256, CH = 460;
const OFFICES = [ // w warm light, blind height 0-1, c curtains, then what stands in the room
  'w.3 lamp', '.18 plant', '.55', 'w.0 typist', '.25 books', '.0 boss', '.42', '.0c',
  '.12 cat', 'w.2 chart lamp', '.7', '.0 fan', '.3', 'w.0c plant', '.1 cabinet', '.5 lamp',
  '.0 plane', '.35 hats', 'w.55', '.05c globe', '.0', 'w.15 hats', '.62', '.2 clock',
  'wet', 'wet .2', 'wet plant', 'glass', 'deck2', 'deck1', 'deck0', 'hall',
];
const officeTex = () => canvasTex(COLS * CW, ROWS * CH, g => {
  const r = rng(77), INK = '#17203A';
  OFFICES.forEach((code, n) => {
    const X = (n % COLS) * CW, Y = Math.floor(n / COLS) * CH, warm = code.startsWith('w') && !code.startsWith('wet') || /lamp/.test(code) && r() < 0.6, W = CW, H = CH;
    g.save(); g.beginPath(); g.rect(X, Y, W, H); g.clip(); g.translate(X, Y);
    const pal = warm ? ['#F7C873', '#DE9A4C', '#8C5030', '#5B3226'] : ['#3F72B4', '#2C5592', '#213F75', '#182C58'];
    g.fillStyle = pal[0]; g.fillRect(0, 0, W, H);
    g.fillStyle = pal[1]; g.fillRect(0, 0, W, 70); g.beginPath(); g.moveTo(0, 70); g.lineTo(W * 0.5, 70); g.lineTo(0, H * 0.75); g.fill();
    g.fillStyle = pal[2]; g.fillRect(0, H - 70, W, 70);
    g.lineJoin = g.lineCap = 'round'; g.strokeStyle = INK; g.lineWidth = 5;
    const shape = (fill, pts) => { g.fillStyle = fill; g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.fill(); g.stroke(); };
    const oval = (fill, x, y, a, b = a, rot = 0) => { g.fillStyle = fill; g.beginPath(); g.ellipse(x, y, a, b, rot, 0, 7); g.fill(); g.stroke(); };
    const box = (fill, x, y, w, h) => { g.fillStyle = fill; g.fillRect(x, y, w, h); g.strokeRect(x, y, w, h); };
    const line = (...p) => { g.beginPath(); p.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.stroke(); };
    const k = (a, b) => warm ? a : b, has = s => code.includes(s);
    if (code === 'glass') { const q = g.createLinearGradient(0, 0, 0, H); q.addColorStop(0, '#3F72B4'); q.addColorStop(1, '#6FA3D8'); g.fillStyle = q; g.fillRect(0, 0, W, H); g.restore(); return; }
    if (code === 'hall') { // the lift lobby
      g.fillStyle = '#EBAE5C'; g.fillRect(0, 0, W, H); g.fillStyle = '#C98042'; g.fillRect(0, H * 0.3, W, H); g.lineWidth = 4; g.strokeStyle = '#6E3B26';
      shape('#A8622F', [[46, H], [46, 170], [70, 146], [186, 146], [210, 170], [210, H]]); line([128, 160], [128, H]); for (const s of [-1, 1]) for (let i = 0; i < 4; i++) line([128 + s * 10, H - 40 - i * 60], [128 + s * 70, H - 100 - i * 60]);
      g.fillStyle = '#FFE7A8'; g.beginPath(); g.arc(128, 138, 40, PI, 0); g.fill(); g.stroke(); line([128, 138], [150, 112]); g.restore(); return;
    }
    if (code.startsWith('deck')) {
      g.fillStyle = '#3A69A8'; g.fillRect(0, 0, W, H); g.fillStyle = '#2C5592'; g.fillRect(0, H * 0.72, W, H);
      for (const x of [70, 186]) { g.fillStyle = '#FFE7A8'; g.beginPath(); g.arc(x, 78, 17, 0, 7); g.fill(); }
      for (let i = 0; i < +code[4]; i++) { const x = (code === 'deck2' ? 70 + i * 104 : 150), h = 232 - i * 46, c = [['#8F5A7C', '#B08A5C'], ['#4F7F8C']][code === 'deck2' ? 0 : 1][i]; shape(c, [[x - 42, H], [x - 34, H - h + 82], [x, H - h + 56], [x + 34, H - h + 82], [x + 42, H]]); oval('#C99476', x, H - h + 26, 25, 30); shape('#33304A', [[x - 27, H - h + 24], [x - 22, H - h - 8], [x + 20, H - h - 10], [x + 28, H - h + 22], [x, H - h + 8]]); }
      g.restore(); return;
    }
    if (has('picture')) { box('#F3E3C0', 150, 110, 70, 90); shape('#5D8FD0', [[156, 194], [180, 140], [196, 168], [206, 152], [214, 194]]); }
    if (has('clock')) { oval('#FFF6DF', 60, 130, 32); line([60, 130], [60, 110]); line([60, 130], [76, 138]); }
    if (has('chart')) { box('#FFF6DF', 40, 110, 170, 130); g.strokeStyle = '#D9483C'; g.lineWidth = 8; line([58, 218], [92, 184], [124, 200], [190, 128]); g.strokeStyle = INK; g.lineWidth = 5; }
    if (has('plane')) { line([140, 0], [140, 96]); shape('#D9483C', [[60, 112], [140, 96], [214, 74], [206, 112], [140, 130], [90, 130]]); shape('#FFE14D', [[110, 116], [180, 100], [150, 156], [120, 160]]); }
    if (has('hats')) { line([190, H], [190, 150]); line([160, 176], [190, 196], [220, 176]); shape(k('#5B3226', '#7A3E50'), [[164, 190], [214, 190], [232, 380], [150, 380]]); oval('#2A2433', 190, 156, 44, 11); shape('#2A2433', [[166, 152], [170, 116], [210, 116], [214, 152]]); }
    if (has('cabinet')) { box(k('#B9683A', '#5C86A8'), 18, 236, 106, 230); for (let i = 0; i < 3; i++) { line([18, 306 + i * 70], [124, 306 + i * 70]); box('#EBCB8A', 56, 262 + i * 70, 30, 12); } box('#FFF6DF', 30, 212, 70, 12); box('#F3E3C0', 36, 198, 66, 13); }
    if (has('lamp')) { g.fillStyle = 'rgba(255,240,170,0.55)'; g.beginPath(); g.moveTo(150, 290); g.lineTo(240, 290); g.lineTo(256, 420); g.lineTo(104, 420); g.fill(); line([206, 410], [230, 340], [196, 276]); shape('#2F9C6E', [[150, 294], [176, 256], [214, 256], [240, 294]]); box('#8C5030', 176, 408, 60, 12); }
    if (has('typist') || has('lamp') || has('books') || has('fan') || has('globe')) box(k('#8C5030', '#6C4A48'), -10, 420, W + 20, 50);
    if (has('typist')) { shape('#D9606F', [[34, 424], [42, 330], [78, 300], [118, 322], [128, 424]]); shape('#E9B08B', [[104, 330], [122, 348], [178, 386], [172, 402], [96, 372]]); oval('#E9B08B', 82, 262, 34, 40); shape(k('#5B2A20', '#3A2430'), [[46, 268], [44, 226], [84, 208], [122, 236], [100, 240], [70, 250], [66, 290]]); oval(k('#5B2A20', '#3A2430'), 46, 232, 20); box('#2E3950', 150, 384, 82, 40); box('#FFF6DF', 166, 330, 50, 54); }
    if (has('boss')) { shape('#39415F', [[52, H], [60, 250], [106, 220], [150, 220], [196, 250], [204, H]]); shape('#FFF6DF', [[108, 222], [128, 300], [148, 222]]); shape('#D9483C', [[122, 236], [134, 236], [140, 300], [128, 318], [116, 300]]); oval('#E9B08B', 128, 172, 36, 44); shape('#5A4640', [[92, 168], [92, 128], [128, 112], [164, 128], [164, 168], [152, 142], [104, 142]]); shape('#5A4640', [[106, 194], [128, 182], [150, 194], [128, 200]]); g.fillStyle = INK; for (const x of [115, 141]) { g.beginPath(); g.arc(x, 168, 5, 0, 7); g.fill(); } }
    if (has('plant')) { for (let i = 0; i < 7; i++) { const a = -2.6 + i * 0.35, L = 110 + (i % 3) * 26; oval(i % 2 ? '#3F9A5F' : '#5FBE6B', 64 + cos(a) * L * 0.5, 380 + sin(a) * L * 0.6, L * 0.5, 15, a); } shape('#D0603C', [[30, 382], [98, 382], [88, H], [40, H]]); }
    if (has('books')) { let x = 24; for (let i = 0; i < 6; i++) { const w = 16 + r() * 12, h = 66 + r() * 30; box(['#D9483C', '#EBCB8A', '#3F9A5F', '#5D8FD0', '#F3E3C0'][i % 5], x, 420 - h, w, h); x += w; } }
    if (has('fan')) { oval('#C9D4E2', 190, 336, 46); for (let i = 0; i < 4; i++) oval('#7F92B0', 190 + cos(i * 1.57 + 0.5) * 20, 336 + sin(i * 1.57 + 0.5) * 20, 20, 9, i * 1.57 + 0.5); line([190, 384], [190, 418]); }
    if (has('globe')) { oval('#5D8FD0', 176, 352, 46); shape('#5FBE6B', [[150, 330], [184, 316], [196, 344], [170, 366]]); line([176, 398], [176, 418]); }
    if (has('cat')) { oval('#2A2433', 168, 400, 42, 56); oval('#2A2433', 160, 326, 31, 28); for (const s of [-1, 1]) { shape('#2A2433', [[160 + s * 28, 318], [160 + s * 24, 284], [160 + s * 6, 302]]); g.fillStyle = '#FFE14D'; g.beginPath(); g.ellipse(160 + s * 12, 326, 6, 8, 0, 0, 7); g.fill(); } g.lineWidth = 14; g.strokeStyle = '#2A2433'; line([206, 440], [236, 420], [232, 380]); g.lineWidth = 5; g.strokeStyle = INK; }
    if (/^w?\.\dc/.test(code) || /\dc/.test(code)) for (const s of [0, 1]) { g.save(); if (s) { g.translate(W, 0); g.scale(-1, 1); } shape('#E8DCC4', [[0, 0], [100, 0], [84, 150], [40, 270], [30, H], [0, H]]); g.strokeStyle = '#B9A88C'; line([34, 0], [28, 200]); line([66, 0], [50, 180]); g.restore(); }
    const bh = +(code.match(/\.\d+/)?.[0] ?? 0) * H;
    if (bh) { g.fillStyle = warm ? '#FFEFC8' : '#DDE3EA'; g.fillRect(0, 0, W, bh); g.fillStyle = warm ? '#D9B478' : '#A9B4C6'; for (let y = 16; y < bh; y += 17) g.fillRect(0, y, W, 4); g.fillStyle = '#7F8AA0'; g.fillRect(0, bh - 6, W, 11); g.fillStyle = '#F3E3C0'; g.fillRect(W - 34, 0, 4, bh + 46); g.beginPath(); g.arc(W - 32, bh + 48, 7, 0, 7); g.fill(); }
    if (code.startsWith('wet')) { g.fillStyle = 'rgba(244,250,255,0.92)'; let px = 0; for (let i = 0; i < 16; i++) { g.beginPath(); g.arc(px, 110 + sin(i * 1.3 + n) * 46, 22 + r() * 26, 0, 7); g.fill(); px += 18; } g.fillRect(0, 40, W, 60); g.fillStyle = 'rgba(214,236,255,0.75)'; for (let i = 0; i < 7; i++) { const x = 14 + i * 35 + r() * 12, L = 90 + r() * 170; g.fillRect(x, 120, 7, L); g.beginPath(); g.arc(x + 3.5, 120 + L, 7, 0, 7); g.fill(); } }
    g.fillStyle = 'rgba(16,26,58,0.35)'; g.fillRect(0, 0, W, 16); g.fillRect(0, 0, 9, H);
    g.restore();
  });
});
const textTex = (w, h, bg, fg, text, size, o = {}) => canvasTex(w, h, (g, W, H) => {
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  if (o.border) { g.strokeStyle = o.border; g.lineWidth = 8; g.strokeRect(10, 10, W - 20, H - 20); }
  if (o.rays) { g.fillStyle = o.rays; for (let i = 0; i < 12; i++) { const a = i * PI / 6; g.beginPath(); g.moveTo(W / 2, H / 2); g.lineTo(W / 2 + cos(a) * W, H / 2 + sin(a) * W); g.lineTo(W / 2 + cos(a + 0.26) * W, H / 2 + sin(a + 0.26) * W); g.fill(); } }
  g.fillStyle = fg; g.font = `${size}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  if (o.spacing) g.letterSpacing = o.spacing + 'px';
  [].concat(text).forEach((s, i, a) => g.fillText(s, W / 2, H / 2 + 4 + (i - (a.length - 1) / 2) * size * 1.15));
});
// 12 m of facade for the neighbours: strips of windows between piers (0) or single windows with sills (1); the corner texel is plain wall
const facadeTex = kind => canvasTex(512, 512, (g, W) => {
  const r = rng(40 + kind), n = kind ? 5 : 6, cw = W / n, rows = 4, rh = W / rows;
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, W);
  for (let c = 0; c < n; c++) {
    const x = c * cw + cw * (kind ? 0.26 : 0.24), w = cw * (kind ? 0.5 : 0.56);
    if (!kind) { g.fillStyle = '#A9A2A8'; g.fillRect(x, 0, w, W); g.fillStyle = '#8C8894'; g.fillRect(x + w, 0, 5, W); }
    for (let q = 0; q < rows; q++) {
      const y = q * rh + rh * 0.22, h = rh * (kind ? 0.5 : 0.62), v = r();
      g.fillStyle = v < 0.16 ? '#FFD27A' : v < 0.5 ? '#6F8AC0' : '#5A75AC'; g.fillRect(x, y, w, h);
      if (r() < 0.45) { g.fillStyle = '#D8D8DC'; g.fillRect(x, y, w, h * (0.15 + r() * 0.45)); }
      g.fillStyle = kind ? '#fff' : '#C9C4C4'; g.fillRect(x, y + h * 0.5, w, 4);
      if (kind) { g.fillStyle = '#C4B6A4'; g.fillRect(x - 6, y + h, w + 12, 9); g.fillStyle = 'rgba(80,60,70,0.4)'; g.fillRect(x, y, w, 7); }
    }
  }
}, [1, 1]);
const checkerTex = () => { const t = canvasTex(96, 64, g => { for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) { g.fillStyle = (i + j) % 2 ? C.ink : '#fff'; g.fillRect(i * 16, j * 16, 16, 16); } }); t.magFilter = THREE.NearestFilter; return t; };

// ---------- people, about life size, seen from the chest up: { g, head, armL, armR } ----------
function person(k, parent, x, y, z, { skin = '#E0A47E', hair = '#4A2C24', shirt = '#D9606F', collar = '#FFF6DF', hat = null, bun = false, tie = null, reach = [[0.08, -0.26, 0.1], [-0.02, -0.34, 0.26]], reachR = reach, s = 1 } = {}) {
  const g = new THREE.Group(), m = k.paintMat; g.position.set(x, y, z); g.scale.setScalar(s); g.userData.prop = true; parent.add(g);
  const part = (geos, at) => { const q = k.mesh(join(geos), m, g); q.position.set(...at); return q; };
  const body = [carve(turned([[0, 0], [0.17, 0], [0.155, 0.16], [0.195, 0.36], [0.18, 0.44], [0.07, 0.5], [0, 0.5]], 18).scale(1, 1, 0.62), shirt, { soft: true }), at(lathe([[0.05, 0], [0.045, 0.1]], skin, 10), 0, 0.47, 0), at(lathe([[0.085, 0], [0.06, 0.05]], collar, 12), 0, 0.475, 0)];
  if (tie) body.push(at(carve(plate([[-0.02, 0], [0.02, 0], [0.032, -0.2], [0, -0.25], [-0.032, -0.2]], 0.02, { bevel: 0.004 }), tie), 0, 0.47, 0.115, { rx: -0.08 }));
  part(body, [0, 0, 0]);
  const h = [ball(0.105, skin, 0.92, 1.12, 0.98, 18), at(ball(0.022, skin, 0.9, 1.2, 1, 8), 0, -0.005, 0.105)];
  for (const q of [-1, 1]) h.push(at(ball(0.013, '#1C1C1C', 0.8, 1.2, 0.5, 8), q * 0.038, 0.022, 0.095), at(ball(0.024, skin, 0.5, 1, 0.8, 8), q * 0.098, 0, 0), at(blockAt(-0.018, 0.018, -0.004, 0.004, -0.004, 0.004, hair, 0.002), q * 0.038, 0.052, 0.098));
  h.push(at(ridge(arc(0, 0, 0.03, PI + 0.5, 2 * PI - 0.5, 4), 0.01, 0.003, '#8C3A32'), 0, -0.03, 0.101));
  h.push(at(carve(new THREE.SphereGeometry(0.118, 18, 10, 0, 7, 0, 1.75), hair, { soft: true }), 0, 0.018, -0.014, { rx: -0.42 }));
  if (bun) h.push(at(ball(0.055, hair), 0, 0.1, -0.09)); 
  if (hat) h.push(at(lathe([[0, 0.0], [0.19, 0.0], [0.185, 0.015], [0.115, 0.02], [0.112, 0.045], [0.105, 0.11], [0.06, 0.125], [0, 0.112]], hat, 20), 0, 0.075, 0), at(lathe([[0.117, 0], [0.114, 0.03]], C.ink, 20), 0, 0.093, 0));
  const head = part(h, [0, 0.62, 0.01]);
  const arm = q => { const [e, w] = q > 0 ? reachR : reach; return part([tube([[0, 0, 0], [q * e[0], e[1], e[2]], [q * w[0], w[1], w[2]]], [0.055, 0.036], shirt), at(ball(0.042, skin, 0.9, 1.1, 0.9, 10), q * w[0], w[1], w[2])], [q * 0.18, 0.4, 0]); };
  return { g, head, armL: arm(-1), armR: arm(1), x, y };
}

export function build(scene) {
  const k = makeKit(scene, { sky: C.sky });
  const { B, root } = k;
  const rand = rng(350);
  const ledge = (x1, x2, y, z, mat, o) => k.ledge(x1, x2, y, z, mat, o);
  const M = { glow: new THREE.MeshBasicMaterial({ vertexColors: true }), stone: paintMat({ map: stoneTex() }), metal: paintMat(), glass: glassMat(officeTex()), shop: toon('#CFE9F7', { transparent: true, opacity: 0.16, depthWrite: false }) };
  k.paintMat = M.metal;
  // everything that stands still is collected per material and merged once per section
  let bags = {};
  const put = (geo, kind = 'metal') => { (bags[kind] ??= []).push(geo); return geo; };
  const flush = () => {
    for (const [kind, list] of Object.entries(bags)) {
      const m = k.mesh(join(list), kind === 'prop' ? M.metal : M[kind]);
      m.userData.prop = kind === 'prop' || kind === 'glow'; m.castShadow = kind !== 'glass' && kind !== 'glow';
    }
    bags = {};
  };
  const show = (geos, parent, x = 0, y = 0, z = 0, prop = false) => { const m = k.mesh(join([].concat(geos)), M.metal, parent); m.position.set(x, y, z); m.userData.prop = prop; return m; };
  const metal = (x1, x2, y1, y2, z1, z2, color = C.alu, bevel = 0.012) => put(blockAt(x1, x2, y1, y2, z1, z2, color, bevel));
  const stone = (x1, x2, y1, y2, z1, z2, color = C.lime, bevel = 0.02) => { put(onStone(blockAt(x1, x2, y1, y2, z1, z2, color, bevel)), 'stone'); k.solidBox(x1, x2, y1, y2, z2); };
  const run = (profile, x1, x2, y, z, color = C.limeLight, kind = 'stone', depth = 0.1) => put(onStone(at(carve(moulding(profile, x2 - x1, { depth }), color), (x1 + x2) / 2, y, z)), kind);
  const signMat = (map, side) => { const s = toon(side); return [s, s, s, s, toon('#fff', { map }), s]; };
  const sign = (x1, x2, y1, y2, z1, z2, map, side, parent = root, o = [0, 0]) => { const m = k.mesh(GEO.box, signMat(map, side), parent); m.scale.set(x2 - x1, y2 - y1, z2 - z1); m.position.set((x1 + x2) / 2 - o[0], (y1 + y2) / 2 - o[1], (z1 + z2) / 2); return m; };
  const pane = (x1, x2, y1, y2, z, cell) => {
    const g = new THREE.PlaneGeometry(x2 - x1, y2 - y1), u = g.attributes.uv, a = (x2 - x1) / (y2 - y1) / (CW / CH), w = Math.min(1, a) * 0.98, h = Math.min(1, 1 / a) * 0.985, c = cell % COLS, r = Math.floor(cell / COLS);
    for (let i = 0; i < 4; i++) u.setXY(i, (c + 0.5 + (u.getX(i) - 0.5) * w) / COLS, 1 - (r + 1 - 0.008 - u.getY(i) * h) / ROWS);
    put(at(g, (x1 + x2) / 2, (y1 + y2) / 2, z), 'glass');
  };
  let deck = [];
  const office = () => { if (!deck.length) deck = Array.from({ length: 24 }, (_, i) => i); return deck.splice(Math.floor(rand() * deck.length), 1)[0]; };
  const glow = (geo, color) => put(tint(geo, color), 'glow');
  const foliageGeo = [1, 2].map(s => foliage(s, { leaves: 46, size: 0.34, lobes: 6, colors: ['#2B7D48', '#43A35A', '#74C468'] }));
  const flower = color => join([...Array.from({ length: 5 }, (_, i) => at(ball(0.03, color, 1, 1, 0.45, 8), cos(i * 1.257) * 0.034, sin(i * 1.257) * 0.034, 0)), at(ball(0.018, C.gold, 1, 1, 0.8, 6), 0, 0, 0.012)]);
  const FLOWERS = [C.pink, '#FFD15C', '#FFF6EA', '#FF8A3D'].map(flower);
  const pigeons = [];

  // ---------- recurring props ----------
  const acGeo = (() => {
    const G = [blockAt(-0.35, 0.35, 0, 0.44, 0, 0.52, '#E6DCC4', 0.035), blockAt(-0.3, 0.14, 0.07, 0.38, 0.51, 0.53, '#57647A', 0.008), blockAt(0.18, 0.31, 0.07, 0.38, 0.51, 0.53, '#C9BC9C', 0.008)];
    for (let i = 0; i < 5; i++) G.push(at(blockAt(-0.3, 0.14, -0.012, 0.012, 0, 0.03, '#F5EDD8', 0.005), 0, 0.105 + i * 0.06, 0.525, { rx: 0.5 }));
    for (const y of [0.3, 0.2]) G.push(at(lathe([[0, 0], [0.032, 0], [0.028, 0.025], [0, 0.025]], C.red, 10), 0.245, y, 0.525, { rx: PI / 2 }));
    G.push(blockAt(0.2, 0.29, 0.1, 0.13, 0.525, 0.54, C.gold, 0.004));
    for (const s of [-0.25, 0.25]) G.push(tube([[s, -0.02, 0.02], [s, -0.02, 0.48]], 0.02, C.steel), tube([[s, -0.42, 0.02], [s, -0.3, 0.16], [s, -0.03, 0.42]], 0.02, C.steel), blockAt(s - 0.05, s + 0.05, -0.47, -0.36, -0.01, 0.03, C.steel, 0.01));
    return join(G);
  })();
  const acs = [], acUnit = (x, sy, fz) => { acs.push({ x, y: sy, z: fz, ry: (rand() - 0.5) * 0.06, color: ['#fff', '#F1E3CF', '#DCE6E6'][acs.length % 3] }); k.solidBox(x - 0.35, x + 0.35, sy, sy + 0.44, fz + 0.52); ledge(x - 0.3, x + 0.3, sy + 0.44, fz + 0.48, 'metal'); };
  function looseSill(x1, x2, y, z0) {
    const h = ledge(x1 + 0.05, x2 - 0.05, y, z0 + 0.12, 'stone', { kind: 'loose' }), w = x2 - x1, r = rng(Math.round(x1 * 90 + y * 7));
    const cut = (r() - 0.5) * 0.3, half = (a, b, tilt) => at(carve(block(b - a, 0.11, 0.17, { bevel: 0.02, wear: 0.022, seed: a * 9 + y, cell: 0.12 }), C.limeDark), (a + b) / 2, tilt * 0.4, 0, { rz: tilt });
    const m = show([half(-w / 2, cut - 0.012, 0.035), half(cut + 0.012, w / 2, -0.03), ridge([[cut - 0.01, 0.06], [cut + 0.03, 0.02], [cut - 0.02, -0.02], [cut + 0.02, -0.06]], 0.03, 0.002, C.ink, { z: 0.083 })], root, (x1 + x2) / 2, y - 0.055, z0 + 0.075);
    k.looseMesh(h, m);
    for (const s of [-1, 1]) { let p = [(x1 + x2) / 2 + s * 0.22, y - 0.12]; const path = [p]; for (let i = 0; i < 4; i++) path.push(p = [p[0] + s * (0.02 + r() * 0.07) * (i % 2 ? -0.6 : 1), p[1] - 0.07 - r() * 0.06]); put(ridge(path, 0.03, 0.002, '#2B3040', { w2: 0.006, z: z0 + 0.046 })); }
  }
  // cloth is moved on the CPU, vertex by vertex, so the ink outline moves with it. The top edge lies along (dx, dy).
  function cloth(parent, w, h, map, { dx = 1, dy = 0, nx = 8, amp = 0.09, speed = 5 } = {}) {
    const g = new THREE.BoxGeometry(w, h, 0.012, nx, 3, 1), p = g.attributes.position, n = g.attributes.normal, home = p.array.slice(), nz = n.array.slice(), D = Math.sign(dx);
    const m = k.mesh(g, toon('#fff', { map }), parent); m.userData.prop = true; m.frustumCulled = false;
    const seed = rand() * 9;
    k.anim((dt, t, rig) => {
      if (rig && abs(rig.pos.y - m.getWorldPosition(_w).y) > 14) return;
      const G = 1 + gustAt(t) * 1.6;
      for (let i = 0; i < p.count; i++) {
        const X = 0.5 + D * home[i * 3] / w, Y = 0.5 - home[i * 3 + 1] / h, a = X * 6.5 - t * speed * (0.6 + 0.4 * G) + Y * 1.4 + seed, k1 = amp * G * (dy ? Y : X), z = sin(a) * k1, s = Math.sign(nz[i * 3 + 2]);
        p.setXYZ(i, dx * X * w + (dy ? sin(a * 0.5) * 0.03 * Y : 0), dy * X * w - Y * h + sin(a * 0.7) * 0.02 * X, z + home[i * 3 + 2]);
        if (s) { const q = -D * cos(a) * k1 * 6.5 / w, l = hypot(q, 1); n.setXYZ(i, s * q / l, 0, s / l); }
      }
      p.needsUpdate = n.needsUpdate = true;
    });
    return m;
  }
  const _w = V(0, 0, 0);

  // =========================================================
  // FIFTH AVENUE
  // =========================================================
  ledge(-14, 14, 0, PZ + 0.3, 'stone', { cp: 0 });
  {
    const r = rng(5);
    for (let x = -30; x < 30; x += 1.6) for (let i = 0; i < 3; i++) put(at(blockAt(-0.785, 0.785, -0.125, 0.125, -0.622, 0.622, ['#CFC7B8', '#C6BDAE', '#D8D0BF'][Math.floor(r() * 3)]), x + 0.8, -0.125, PZ + 0.62 + i * 1.27));
    for (let x = -30; x < 30; x += 2.4) put(at(carve(block(2.38, 0.22, 0.28, { bevel: 0.05 }), C.curb), x + 1.2, -0.14, PZ + 3.95));
    put(tint(at(block(120, 0.17, 60, { bevel: 0.01 }), 0, -0.335, PZ + 34), C.asphalt));
    for (let x = -30; x < 30; x += 5) metal(x, x + 2.4, -0.26, -0.244, PZ + 8.4, PZ + 8.6, C.cream);
    put(at(lathe([[0, 0], [0.42, 0], [0.42, 0.02], [0.34, 0.02], [0.32, 0.012], [0, 0.012]], '#6E6A74', 24), 3.4, -0.25, PZ + 5.4));
    for (const [x, z] of [[-6.3, 2.9], [8.4, 1.4]]) put(at(tint(new THREE.CircleGeometry(0.05, 7).rotateX(-PI / 2), '#E88FA5'), x, 0.004, PZ + z));
  }

  // ---- podium walls, opened up for two shopfronts and the entrance ----
  const SL = [-8.4, -3.3], SR = [3.3, 8.4], DOOR = 2.2;
  for (const [a, b] of [[-PX, SL[0]], [SL[1], -DOOR], [DOOR, SR[0]], [SR[1], PX]]) stone(a, b, 0, 3.65, -14, PZ);
  for (const [a, b] of [SL, SR]) stone(a, b, 2.95, 3.65, -14, PZ);
  stone(-PX, PX, 3.65, TY, -14, PZ);
  k.solidBox(-PX, PX, 0, 3.65, PZ);
  for (const [a, b] of [[-PX - 0.05, -DOOR], [DOOR, PX + 0.05]]) {
    put(at(carve(moulding([[0.13, 0], [0.13, 0.16], [0.1, 0.2], [0.1, 0.7], [0.14, 0.73], [0.14, 0.8], [0.02, 0.8]], b - a), C.granite), (a + b) / 2, 0, PZ));
    k.solidBox(a, b, 0, 0.8, PZ + 0.12);
    ledge(a + 0.05, b - 0.05, 0.8, PZ + 0.12, 'stone');
    for (let x = a + 0.7; x < b - 0.5; x += 1.7) { metal(x, x + 0.6, 0.32, 0.56, PZ + 0.095, PZ + 0.115, C.bronzeDark, 0.01); for (let i = 0; i < 5; i++) put(ridge([[x + 0.08 + i * 0.11, 0.35], [x + 0.08 + i * 0.11, 0.53]], 0.05, 0.012, C.bronze, { z: PZ + 0.115 })); }
  }

  function shopfront([a, b], name, bg, fg, goods) {
    const mid = (a + b) / 2;
    glow(blockAt(a, b, 0.8, 2.95, PZ - 0.74, PZ - 0.7, C.cream), '#F3D59C');
    metal(a, b, 0.8, 0.88, PZ - 0.7, PZ - 0.02, C.wood);
    metal(a, b, 2.8, 2.95, PZ - 0.7, PZ - 0.02, C.bronzeDark);
    const glass = k.mesh(new THREE.PlaneGeometry(b - a, 2), M.shop); glass.position.set(mid, 1.86, PZ - 0.03); glass.castShadow = false; glass.layers.set(FX_LAYER);
    for (let i = 0; i <= 3; i++) { const x = a + (b - a) * i / 3; put(at(fluted(0.13, 2.08, 0.1, 2, C.bronze, { hollow: 0.012, arris: 0.02 }), x, 0.87, PZ + 0.045)); put(at(ball(0.05, C.gold, 1, 1, 0.5), x, 2.09, PZ + 0.05)); }
    put(at(carve(moulding([[0.0, -0.05], [0.03, -0.04], [0.05, 0], [0.05, 0.035], [0.01, 0.035]], b - a), C.bronzeLight), mid, 2.085, PZ));
    ledge(a + 0.05, b - 0.05, 2.12, PZ + 0.04, 'metal');
    for (let x = a + 0.12; x < b - 0.1; x += 0.27) put(at(ridge([[-0.12, 0], [0, -0.12], [0.12, 0]], 0.05, 0.012, C.gold, { z: 0 }), x + 0.13, 2.9, PZ - 0.015)); // a zigzag valance under the sign
    for (const y of [1.45, 2.2]) metal(a + 0.12, b - 0.12, y, y + 0.035, PZ - 0.68, PZ - 0.36, '#FFF6E2');
    goods(a, b);
    sign(a, b, 3.03, 3.47, PZ, PZ + 0.11, textTex(1024, 96, bg, fg, name, 60, { spacing: 8 }), bg);
    put(at(carve(moulding([[0.0, -0.04], [0.13, -0.03], [0.13, 0.01], [0.1, 0.03], [0.02, 0.03]], b - a + 0.2), C.bronzeLight), mid, 3.47, PZ));
    put(at(carve(moulding([[0.02, -0.03], [0.13, -0.02], [0.13, 0.03]], b - a + 0.2), C.bronze), mid, 3.01, PZ));
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) put(at(feather(0.52 - i * 0.09, 0.09, i % 2 ? C.bronze : C.bronzeLight), mid + s * ((b - a) / 2 + 0.03 + i * 0.075), 2.99, PZ + 0.09 - i * 0.02));
    ledge(a, b, 3.5, PZ + 0.1, 'wood');
  }
  const cup = join([lathe([[0.034, 0], [0.05, 0.15], [0.054, 0.155]], '#FFFDF6', 12), lathe([[0.0415, 0.04], [0.049, 0.11]], '#8C5A3C', 12), lathe([[0.056, 0.15], [0.056, 0.165], [0.045, 0.18], [0, 0.18]], C.ink, 12)]);
  const teddy = (x, y, z, c) => { for (const [dx, dy, dz, r, sx = 1, sy = 1] of [[0, 0.13, 0, 0.1, 0.95, 1.1], [0, 0.3, 0.02, 0.085], [-0.065, 0.37, 0, 0.032], [0.065, 0.37, 0, 0.032], [-0.1, 0.17, 0.05, 0.035, 0.8, 1.7], [0.1, 0.17, 0.05, 0.035, 0.8, 1.7], [-0.06, 0.03, 0.08, 0.045, 1, 0.8], [0.06, 0.03, 0.08, 0.045, 1, 0.8]]) put(at(ball(r, c, sx, sy, 1, 10), x + dx, y + dy, z + dz), 'prop'); put(at(ball(0.042, '#FFF0D8', 1, 0.8, 0.8, 8), x, y + 0.28, z + 0.085), 'prop'); for (const s of [-1, 1]) put(at(ball(0.012, C.ink, 1, 1, 1, 6), x + s * 0.032, y + 0.325, z + 0.095), 'prop'); };
  shopfront(SL, 'SKYLINE SOUVENIRS', '#2B4FC4', '#FFF3D0', (a, b) => {
    const tower = (x, y, z, s, c) => { for (const [w, y1, y2] of [[0.2, 0, 0.06], [0.14, 0.06, 0.14], [0.095, 0.14, 0.42], [0.06, 0.42, 0.48]]) put(at(blockAt(-w / 2, w / 2, y1, y2, -w / 2, w / 2, c, 0.008), x, y, z, { s }), 'prop'); put(at(lathe([[0.024, 0.48], [0.022, 0.55], [0.006, 0.58], [0.004, 0.66], [0, 0.66]], C.gold, 10), x, y, z, { s }), 'prop'); };
    const globe = (x, y, z) => { put(at(lathe([[0, 0], [0.085, 0], [0.075, 0.05], [0.06, 0.06], [0, 0.06]], '#7A3E2A', 14), x, y, z), 'prop'); put(at(ball(0.085, '#BFE6FF'), x, y + 0.13, z), 'prop'); tower(x, y + 0.07, z + 0.05, 0.16, C.aluLight); };
    const mug = (x, y, z, c) => put(at(join([lathe([[0, 0], [0.055, 0], [0.058, 0.12], [0.048, 0.12], [0.045, 0.03]], c, 14), at(carve(new THREE.TorusGeometry(0.036, 0.011, 6, 12), c, { soft: true }), 0.065, 0.06, 0)]), x, y, z), 'prop');
    const row = (y, z) => { for (let x = a + 0.4, i = 0; x < b - 0.3; x += 0.36, i++) { const q = Math.floor(rand() * 5); q === 0 ? tower(x, y, z, 0.62 + rand() * 0.2, [C.aluLight, C.bronzeLight][i % 2]) : q === 1 ? globe(x, y, z) : q === 2 ? mug(x, y, z, [C.pink, '#FFD15C', '#5DB7E8'][i % 3]) : q === 3 ? teddy(x, y, z, ['#F0AE6A', '#FFD9A0', '#FF9FA8', '#D98A50'][Math.floor(rand() * 4)]) : put(at(blockAt(-0.13, 0.13, 0, 0.19, -0.01, 0.01, ['#F2A65A', '#7FC8E8', '#F48FA0'][i % 3], 0.006), x, y, z, { rx: -0.2, ry: 0.15 }), 'prop'); } };
    row(0.88, PZ - 0.42); row(1.485, PZ - 0.5); row(2.235, PZ - 0.5);
    tower((a + b) / 2, 0.88, PZ - 0.26, 1.05, C.bronzeLight);
  });
  shopfront(SR, 'SKY HIGH COFFEE', '#2A1E2B', '#FFD45C', (a, b) => {
    metal(a + 0.2, b - 0.2, 0.88, 1.28, PZ - 0.68, PZ - 0.24, '#8C4F34', 0.02);
    for (let x = a + 0.45; x < b - 0.3; x += 0.42) put(ridge([[x, 0.93], [x, 1.22]], 0.22, 0.02, '#A8623E', { z: PZ - 0.24 }), 'prop');
    metal(a + 0.16, b - 0.16, 1.27, 1.33, PZ - 0.68, PZ - 0.2, '#FFF1D8', 0.02);
    // espresso machine: chrome body, eagle on the dome, two spouts
    const ex = a + 0.85, ez = PZ - 0.44;
    for (const g of [at(blockAt(-0.3, 0.3, 0, 0.1, -0.14, 0.18, C.bronzeDark, 0.02), 0, 0, 0), at(blockAt(-0.27, 0.27, 0.22, 0.42, -0.14, 0.12, C.red, 0.05), 0, 0, 0), at(lathe([[0, 0.42], [0.2, 0.42], [0.18, 0.5], [0.1, 0.58], [0.02, 0.61], [0.02, 0.65], [0, 0.66]], C.gold, 18), 0, 0, 0, { sz: 0.7 }), at(blockAt(-0.24, 0.24, 0.1, 0.24, -0.14, 0.0, C.chrome, 0.02), 0, 0, 0), ...[-0.13, 0.13].map(x => at(lathe([[0.02, 0.14], [0.05, 0.18], [0.05, 0.23]], C.chrome, 10), x, 0, 0.08)), ...[-0.13, 0.13].map(x => tube([[x, 0.2, 0.1], [x, 0.18, 0.24]], 0.016, C.ink)), at(lathe([[0, 0], [0.05, 0], [0.05, 0.012], [0, 0.012]], '#FFF6DF', 14), 0, 0.33, 0.125, { rx: PI / 2 })]) put(at(g, ex, 1.33, ez), 'prop');
    const cups = []; for (let x = a + 1.4; x < b - 0.3; x += 0.2) for (const y of [1.485, 2.235]) cups.push({ x: x + (rand() - 0.5) * 0.05, y, z: PZ - 0.5 + rand() * 0.06, s: rand() < 0.4 ? 0.8 : 1 });
    scatter(k, cup, cups, { mat: M.metal, prop: true, shadow: false });
    for (let i = 0; i < 5; i++) { const x = a + 1.75 + i * 0.36; put(at(lathe([[0, 0], [0.04, 0], [0.04, 0.05], [0.13, 0.06], [0.13, 0.072], [0, 0.072]], '#FFF6E2', 16), x, 1.33, PZ - 0.36), 'prop'); put(i % 2 ? at(carve(new THREE.TorusGeometry(0.055, 0.032, 8, 16), ['#F48FA0', '#7A4630'][i >> 1 & 1], { soft: true }), x, 1.435, PZ - 0.36, { rx: PI / 2 }) : at(ball(0.07, '#D98F45', 1.15, 0.7, 0.8), x, 1.44, PZ - 0.36), 'prop'); }
    sign(b - 1.5, b - 0.45, 1.5, 2.12, PZ - 0.68, PZ - 0.66, textTex(256, 150, '#2B2A35', '#FFF1D8', ['LATTE', 'DRIP · DROP', 'TOP FLOOR'], 32, { border: '#A8623E' }), '#A8623E').userData.prop = true;
  });

  // ---- the entrance: black marble, bronze doors, and the tower itself with the sun behind it ----
  metal(-DOOR, DOOR, 0, 3.65, PZ - 0.42, PZ - 0.36, '#2B2230');
  metal(-DOOR, DOOR, 0, 0.03, PZ - 0.36, PZ + 0.2, C.granite);
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { const x = DOOR + 0.28 - i * 0.16; metal(Math.min(s * x, s * (x + 0.16)), Math.max(s * x, s * (x + 0.16)), 0, 3.66, PZ - 0.36, PZ + 0.06 - i * 0.1, i % 2 ? '#4C4252' : '#342C3C', 0.012); put(ridge([[s * x, 0.05], [s * x, 3.6]], 0.03, 0.014, C.gold, { z: PZ + 0.062 - i * 0.1 })); }
  for (const x of [-1.38, 0, 1.38]) {
    const z = PZ - 0.3;
    for (const s of [-1, 1]) metal(x + s * 0.6 - 0.075, x + s * 0.6 + 0.075, 0.03, 2.52, z - 0.05, z + 0.05, C.bronze, 0.02);
    metal(x - 0.6, x + 0.6, 2.36, 2.52, z - 0.05, z + 0.045, C.bronze, 0.02);
    metal(x - 0.6, x + 0.6, 0.03, 0.98, z - 0.05, z + 0.02, C.bronze, 0.02);
    // lower panel: rays over waves
    for (let i = 0; i <= 6; i++) { const a = PI * (0.1 + 0.8 * i / 6); put(ridge([[x + cos(a) * 0.12, 0.2 + sin(a) * 0.12], [x + cos(a) * (0.44 - abs(i - 3) * 0.02), 0.2 + sin(a) * 0.62]], 0.04, 0.008, i % 2 ? C.gold : C.bronzeLight, { w2: 0.1, z: z + 0.022, amp: 1.8, shadow: '#7A4A1E' })); }
    put(at(carve(plate(arc(0, 0, 0.12, 0, PI, 10), 0.04), C.gold), x, 0.2, z + 0.035)); put(ridge([[x - 0.46, 0.14], [x + 0.46, 0.14]], 0.05, 0.015, C.gold, { z: z + 0.022 }));
    // glass above, lit from the lobby, with a bronze grille
    glow(blockAt(x - 0.53, x + 0.53, 0.98, 2.38, z - 0.05, z - 0.03, C.gold), '#F2B24F'); glow(blockAt(x - 0.53, x + 0.53, 0.98, 1.42, z - 0.03, z - 0.026, C.gold), '#D98E3C');
    for (let i = 0; i < 4; i++) put(ridge([[x - 0.52, 2.34 - i * 0.03 - i * 0.09], [x, 2.02 - i * 0.05], [x + 0.52, 2.34 - i * 0.03 - i * 0.09]].map(([a, b]) => [a, Math.max(1.9, b)]), 0.035, 0.012, C.bronzeDark, { z: z - 0.02 }));
    for (const s of [-1, 0, 1]) put(ridge([[x + s * 0.26, 1.0], [x + s * 0.26, 1.82]], 0.03, 0.012, C.bronzeDark, { z: z - 0.02 }));
    put(tube([[x - 0.44, 1.06 - 0.022, PZ - 0.17], [x + 0.44, 1.06 - 0.022, PZ - 0.17]], 0.03, C.gold));
    for (const s of [-0.38, 0.38]) put(tube([[x + s, 1.035, z], [x + s, 1.035, PZ - 0.17]], 0.026, C.gold));
    ledge(x - 0.38, x + 0.38, 1.06, PZ - 0.16, 'metal');
    put(at(carve(moulding([[0, -0.04], [0.07, -0.03], [0.09, 0], [0.09, 0.03], [0, 0.03]], 1.06), C.bronzeLight), x, 1.83, z));
    ledge(x - 0.46, x + 0.46, 1.86, PZ - 0.21, 'metal');
  }
  put(at(carve(moulding([[0, -0.08], [0.06, -0.06], [0.1, 0], [0.1, 0.03], [0, 0.03]], 2 * DOOR - 0.3), C.bronzeLight), 0, 2.59, PZ - 0.32));
  ledge(-DOOR + 0.05, DOOR - 0.05, 2.62, PZ - 0.22, 'metal');
  {
    const z = PZ - 0.355, y0 = 2.64;
    for (let i = 0; i <= 18; i++) { const a = PI * i / 18, L = Math.min(2.02 / Math.max(1e-3, abs(cos(a))), 0.95 / Math.max(1e-3, sin(a))); if (i && i < 18) put(ridge([[cos(a) * 0.2, y0 + sin(a) * 0.1], [cos(a) * L, y0 + sin(a) * L]], 0.02, 0.012, i % 2 ? C.gold : C.bronze, { w2: i % 2 ? 0.1 : 0.05, z })); }
    for (const [w, y1, y2, d] of [[0.62, 0, 0.14, 0.05], [0.44, 0.14, 0.27, 0.06], [0.3, 0.27, 0.68, 0.07], [0.2, 0.68, 0.76, 0.06], [0.1, 0.76, 0.85, 0.05]]) metal(-w / 2, w / 2, y0 + y1, y0 + y2, z, z + d, C.bronzeLight, 0.014);
    for (const x of [-0.09, 0, 0.09]) put(ridge([[x, y0 + 0.29], [x, y0 + 0.66]], 0.035, 0.012, C.bronzeDark, { z: z + 0.07 }));
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { const x = s * (0.55 + i * 0.4), h = [0.3, 0.42, 0.24, 0.34][i]; metal(x - 0.13, x + 0.13, y0, y0 + h, z, z + 0.04, C.bronzeDark, 0.012); metal(x - 0.07, x + 0.07, y0 + h, y0 + h + 0.09, z, z + 0.035, C.bronzeDark, 0.01); }
  }
  // marquee over the doors
  {
    const z = PZ + 0.86, W = 2.78;
    put(at(carve(plate([[-W, PZ], [-W, z - 0.3], [-W + 0.1, z - 0.3], [-W + 0.1, z - 0.12], [-W + 0.24, z - 0.12], [-W + 0.24, z], [W - 0.24, z], [W - 0.24, z - 0.12], [W - 0.1, z - 0.12], [W - 0.1, z - 0.3], [W, z - 0.3], [W, PZ]].map(([x, q]) => [x, -q]), 0.36, { bevel: 0.02 }), C.bronzeDark), 0, 3.84, 0, { rx: -PI / 2 }));
    k.solidBox(-W, W, 3.66, 4.08, z);
    sign(-2.35, 2.35, 3.7, 4.0, z - 0.02, z + 0.03, textTex(1024, 68, '#3A2430', C.gold, 'EMPIRE STATE', 58, { spacing: 20 }), C.bronzeDark);
    for (const y of [4.05, 3.65]) put(at(carve(plate([[-W - 0.03, PZ], [-W - 0.03, z - 0.27], [-W + 0.07, z - 0.27], [-W + 0.07, z - 0.09], [-W + 0.21, z - 0.09], [-W + 0.21, z + 0.05], [W - 0.21, z + 0.05], [W - 0.21, z - 0.09], [W - 0.07, z - 0.09], [W - 0.07, z - 0.27], [W + 0.03, z - 0.27], [W + 0.03, PZ]].map(([x, q]) => [x, -q]), 0.07, { bevel: 0.016 }), C.bronzeLight), 0, y, 0, { rx: -PI / 2 }));
    ledge(-2.5, 2.5, 4.08, PZ + 0.88, 'metal');
    const bulbs = []; for (let x = -2.4; x <= 2.41; x += 0.4) for (const q of [PZ + 0.25, PZ + 0.62]) bulbs.push({ x, y: 3.6, z: q });
    scatter(k, tint(ball(0.055, C.gold, 1, 1.1, 1, 10), '#FFF0B0'), bulbs, { mat: M.glow, prop: true, shadow: false });
    for (const s of [-1, 1]) { put(tube([[s * 2.45, 4.95, PZ + 0.02], [s * 2.45, 4.06, PZ + 0.72]], 0.022, C.bronzeDark)); put(at(carve(plate(arc(0, 0, 0.13, 0, 2 * PI, 8).slice(0, 8), 0.05), C.bronze), s * 2.45, 4.95, PZ + 0.02)); put(at(ball(0.05, C.gold), s * 2.45, 4.95, PZ + 0.05)); }
  }
  // lanterns either side of the doors
  for (const s of [-1, 1]) {
    const x = s * 2.92, z = PZ + 0.3;
    put(at(feather(0.62, 0.2, C.bronze), x, 2.55, PZ + 0.02));
    put(tube([[x, 2.98, PZ + 0.02], [x, 3.12, PZ + 0.18], [x, 3.06, z]], 0.022, C.bronzeDark));
    put(at(lathe([[0, -0.3], [0.02, -0.29], [0.05, -0.22], [0.1, -0.19], [0.1, -0.16], [0, -0.16]], C.bronzeDark, 8), x, 2.76, z));
    glow(at(lathe([[0.075, -0.16], [0.1, 0.13]], C.gold, 8), x, 2.76, z), '#FFE39A');
    for (let i = 0; i < 4; i++) { const a = PI / 4 + i * PI / 2; put(tube([[x + cos(a) * 0.082, 2.6, z + sin(a) * 0.082], [x + cos(a) * 0.106, 2.89, z + sin(a) * 0.106]], 0.012, C.bronzeDark, { seg: 5 })); }
    put(at(lathe([[0.13, 0.13], [0.14, 0.16], [0.08, 0.22], [0.075, 0.25], [0.04, 0.3], [0, 0.31]], C.bronzeDark, 8), x, 2.76, z));
    ledge(x - 0.1, x + 0.1, 3.06, PZ + 0.3, 'metal');
  }
  sign(2.62, 3.16, 1.4, 1.68, PZ, PZ + 0.03, textTex(192, 96, C.bronzeLight, '#3A2430', '350', 54, { border: '#57371C' }), C.bronze);
  // standpipe on the granite
  put(at(lathe([[0, 0], [0.17, 0], [0.16, 0.03], [0.08, 0.05], [0.075, 0.16], [0, 0.16]], C.gold, 16), -9.0, 1.08, PZ, { rx: PI / 2 }));
  for (const s of [-1, 1]) put(at(lathe([[0.05, 0], [0.05, 0.13], [0.066, 0.13], [0.066, 0.19], [0.02, 0.2], [0.02, 0.23], [0, 0.23]], C.gold, 12), -9.0 + s * 0.05, 1.08, PZ + 0.12, { rx: PI / 2, rz: s * -0.5 }));
  flush();

  // ---- podium floors: bays between fluted pilasters ----
  run([[0.02, -0.12], [0.1, -0.08], [0.12, 0], [0.2, 0.03], [0.2, 0.12], [0.02, 0.12]], -PX - 0.12, PX + 0.12, 4.34, PZ, C.limeLight);
  k.solidBox(-PX, PX, 4.22, 4.46, PZ + 0.2);
  ledge(-PX, PX, 4.46, PZ + 0.17, 'stone');
  const podPier = onStone(fluted(0.36, TY - 1.1 - 4.86, 0.12, 3, C.limeLight), true);
  const PIL = [-9.2, -6.425, -3.875, -1.3, 1.3, 3.875, 6.425, 9.2];
  scatter(k, podPier, PIL.map(x => ({ x, y: 4.86, z: PZ + 0.12 })), { mat: M.stone });
  for (const x of PIL) {
    stone(x - 0.24, x + 0.24, 4.46, 4.88, PZ - 0.05, PZ + 0.17, C.limeLight, 0.025);
    stone(x - 0.22, x + 0.22, TY - 1.12, TY - 0.98, PZ - 0.05, PZ + 0.15, C.limeLight, 0.02);
    stone(x - 0.27, x + 0.27, TY - 0.98, TY - 0.52, PZ - 0.05, PZ + 0.18, C.limeLight, 0.025);
    k.solidBox(x - 0.18, x + 0.18, 4.46, TY - 0.48, PZ + 0.12);
    for (let i = -2; i <= 2; i++) put(at(ridge([[0, 0], [sin(i * 0.42) * 0.36, cos(i * 0.42) * 0.36 - 0.02]], 0.03, 0.006, i % 2 ? C.bronzeLight : C.gold, { w2: 0.1, amp: 1.6 }), x, TY - 0.94, PZ + 0.182));
  }
  const PB = [-7.7, -5.15, -2.6, 0, 2.6, 5.15, 7.7];
  const podPlan = [
    // bays 0..6 per floor; s sill, t transom bar, h lintel, L loose sill, p pigeon
    ['st', 'sh', 'sth', '', 'sth', 'shp', 'st'],
    ['s', 'Lt', 'st', '', 'st', 'stp', 's'],
  ];
  const panels = {}, panel = (kind, big, x, y, z) => (panels[kind + (big ? 'b' : '')] ??= []).push({ x, y, z });
  podPlan.forEach((row, f) => {
    const y0 = 4.46 + f * 2.97;
    row.forEach((code, j) => {
      const bx = PB[j], y1 = y0 + 0.96, y2 = y0 + (f ? 2.15 : 2.62); // the upper row tucks in under the cornice
      panel((f + Math.min(j, 6 - j)) % 2 ? 3 : 0, true, bx, y0 + 0.46, PZ + 0.03);
      for (const s of [-1, 1]) pane(bx + (s < 0 ? -0.75 : 0), bx + (s < 0 ? 0 : 0.75), y1, y2, PZ + 0.004, office());
      for (const s of [-1, 1]) { stone(bx + s * 0.8 - 0.07, bx + s * 0.8 + 0.07, y1, y2, PZ - 0.02, PZ + 0.085, C.limeLight, 0.02); put(flat([[bx + s * 0.7, y1], [bx + s * 0.7, y2]], 0.06, C.aluDark, { z: PZ + 0.01 })); }
      put(ridge([[bx, y1], [bx, y2]], 0.09, 0.05, C.chrome, { z: PZ + 0.01, amp: 1 }));
      metal(bx - 0.73, bx + 0.73, y0 + 1.76, y0 + 1.82, PZ, PZ + (code.includes('t') ? 0.075 : 0.03), C.alu);
      put(flat([[bx - 0.73, y2 - 0.03], [bx + 0.73, y2 - 0.03]], 0.06, C.aluDark, { z: PZ + 0.011 }));
      run([[0.09, -0.09], [0.09, 0.0], [0.11, 0.03], [0.11, 0.09], [0.02, 0.09]], bx - 0.9, bx + 0.9, y2 + 0.09, PZ);
      for (const [w, h, d] of [[0.17, 0.16, 0.135], [0.09, 0.22, 0.155]]) stone(bx - w, bx + w, y2 - 0.02, y2 + (f ? h * 0.8 : h), PZ, PZ + d, C.lime, 0.015); // stepped keystone
      if (code.includes('L')) looseSill(bx - 0.85, bx + 0.85, y1, PZ);
      else run([[0.06, -0.1], [0.1, -0.06], [0.15, -0.05], [0.15, 0], [0.02, 0]], bx - 0.88, bx + 0.88, y1, PZ);
      if (code.includes('s')) ledge(bx - 0.8, bx + 0.8, y1, PZ + 0.13, 'stone');
      if (code.includes('t')) ledge(bx - 0.7, bx + 0.7, y0 + 1.82, PZ + 0.07, 'metal');
      if (code.includes('h')) ledge(bx - 0.78, bx + 0.78, y0 + 2.8, PZ + 0.1, 'stone');
    });
  });
  // two stone eagles keep the door
  const stoneEagle = onStone(eagleGeo(C.lime, C.limeLight, C.limeDark), true), eagleR = onStone(eagleGeo(C.lime, C.limeLight, C.limeDark, { look: -1 }), true);
  for (const s of [-1, 1]) {
    const x = s * 1.3, z = PZ + 0.34;
    stone(x - 0.42, x + 0.42, 4.08, 4.36, PZ, PZ + 0.66, C.limeLight, 0.03);
    stone(x - 0.34, x + 0.34, 4.36, 4.54, PZ, PZ + 0.6, C.lime, 0.03);
    for (let i = -1; i <= 1; i++) put(ridge([[x + i * 0.22 - 0.09, 4.14], [x + i * 0.22, 4.29], [x + i * 0.22 + 0.09, 4.14]], 0.05, 0.015, C.gold, { z: PZ + 0.66 }));
    put(at(s < 0 ? eagleR : stoneEagle, x, 4.54, z, { s: 0.98 }), 'stone');
    k.solidBox(x - 0.32, x + 0.32, 4.5, 5.6, PZ + 0.5);
    ledge(x - 0.25, x + 0.25, 4.54, PZ + 0.56, 'stone');
    ledge(x - 0.24, x + 0.24, 5.3, PZ + 0.42, 'stone');
  }
  // the centre bay carries two flagpoles that lean out across the windows
  for (const [bx, by, ang, color] of [[-0.62, 5.12, 0.7, C.pink], [0.95, 8.05, PI - 0.7, C.blue]]) {
    const L = 2.3, tx = bx + cos(ang) * L, ty = by + sin(ang) * L, z = PZ + 0.32;
    put(at(carve(plate([[-0.1, -0.2], [0.1, -0.2], [0.13, 0], [0.1, 0.2], [0, 0.26], [-0.1, 0.2], [-0.13, 0]], 0.05), C.bronze), bx, by, PZ + 0.04));
    put(at(lathe([[0.075, -0.05], [0.085, 0], [0.06, 0.12], [0.045, 0.26]], C.bronzeDark, 12), bx, by, z, { rz: ang - PI / 2 })); put(tube([[bx, by, PZ], [bx, by, z]], 0.06, C.bronzeDark));
    put(tube([[bx, by, z], [(bx + tx) / 2, (by + ty) / 2, z], [tx, ty, z]], [0.04, 0.028], C.bronzeLight));
    put(at(lathe([[0.03, 0], [0.05, 0.02], [0.03, 0.05], [0.055, 0.1], [0.03, 0.17], [0, 0.23]], C.gold, 12), tx, ty, z, { rz: ang - PI / 2 }), 'prop');
    k.hold(bx + cos(ang) * 0.2, by + sin(ang) * 0.2 + 0.03, tx, ty + 0.03, z, 'metal');
    const g = new THREE.Group(); g.position.set(bx + cos(ang) * 1.05, by + sin(ang) * 1.05 - 0.02, z); root.add(g);
    cloth(g, 1.1, 0.78, textTex(256, 180, color, '#FFFFFF', 'UP!', 96, { border: C.gold, rays: 'rgba(255,255,255,0.18)' }), { dx: cos(ang), dy: sin(ang), amp: 0.13, speed: 3.4 });
  }

  // ---- cornice + setback terrace ----
  run([[0.02, -0.62], [0.05, -0.6], [0.05, -0.5]], -PX - 0.04, PX + 0.04, TY, PZ, C.limeDark);
  run([[0.1, -0.36], [0.13, -0.34], [0.17, -0.28], [0.25, -0.22], [0.26, -0.16], [0.32, -0.14], [0.32, 0], [-0.4, 0]], -PX - 0.25, PX + 0.25, TY, PZ, C.limeLight, 'stone', 1.6);
  k.solidBox(-PX - 0.25, PX + 0.25, TY - 0.34, TY, PZ + 0.32);
  {
    const dentil = onStone(blockAt(-0.12, 0.12, -0.15, 0, -0.02, 0.13, C.limeLight), true), items = [];
    for (let x = -PX + 0.2; x <= PX - 0.1; x += 0.455) items.push({ x, y: TY - 0.33, z: PZ });
    scatter(k, dentil, items, { mat: M.stone });
  }
  ledge(-PX, PX, TY, PZ + 0.3, 'stone', { cp: 1 });
  for (const s of [-1, 1]) { // stepped blocks close the terrace ends
    stone(s < 0 ? -PX - 0.2 : PX - 0.35, s < 0 ? -PX + 0.35 : PX + 0.2, TY, TY + 0.62, -0.6, 1.5, C.lime, 0.03);
    stone(s < 0 ? -PX - 0.1 : PX - 0.25, s < 0 ? -PX + 0.25 : PX + 0.1, TY + 0.62, TY + 1.0, -0.5, 1.35, C.limeLight, 0.03);
  }
  {
    const pot = carve(turned([[0, 0], [0.2, 0], [0.2, 0.05], [0.17, 0.08], [0.26, 0.4], [0.31, 0.43], [0.31, 0.5], [0.25, 0.5], [0.24, 0.45], [0, 0.45]], 8), C.bronze, { soft: false }), bush = [];
    for (const [x, kind] of [[-5.35, 0], [7.35, 1], [8.45, 0]]) {
      put(at(pot, x, TY, 1.16, { ry: PI / 8 }));
      for (let i = 0; i < 8; i += 2) put(at(ridge([[-0.06, 0.12], [0, 0.34], [0.06, 0.12]], 0.035, 0.014, C.gold), x + sin(i * PI / 4) * 0.215, TY, 1.16 + cos(i * PI / 4) * 0.215, { ry: i * PI / 4, rx: 0.2 }));
      if (kind) for (let i = 0; i < 3; i++) bush.push({ x, y: TY + 0.72 + i * 0.34, z: 1.16, s: 0.72 - i * 0.18, ry: i * 2 });
      else bush.push({ x, y: TY + 0.76, z: 1.16, sx: 0.76, sy: 0.72, sz: 0.7, ry: 1 });
      ledge(x - 0.28, x + 0.28, TY + 0.5, 1.42, 'wood');
      k.solidBox(x - 0.3, x + 0.3, TY, TY + 0.5, 1.42);
    }
    scatter(k, foliageGeo[0], bush, { mat: M.metal, prop: true, sway: (t, it, i) => sin(t * 1.4 + i) * 0.025 });
    // roof ventilator with a turning cowl
    stone(-9.0, -7.5, TY, TY + 0.5, 0.0, 1.3, C.limeDark, 0.03);
    metal(-8.9, -7.6, TY + 0.5, TY + 0.56, 0.05, 1.25, C.aluDark, 0.02);
    for (let i = 0; i < 4; i++) put(at(blockAt(-0.6, 0.6, -0.035, 0.035, -0.02, 0.02, C.alu, 0.01), -8.25, TY + 0.12 + i * 0.09, 1.31, { rx: -0.5 }));
    put(at(lathe([[0.32, 0], [0.32, 0.05], [0.24, 0.1], [0.24, 0.34]], C.alu, 20), -8.25, TY + 0.56, 0.65));
    const fins = [lathe([[0.1, -0.14], [0.1, 0.18], [0.06, 0.24], [0, 0.26]], C.aluDark, 14)];
    for (let i = 0; i < 14; i++) { const a = i / 14 * 2 * PI; fins.push(at(carve(plate([[0, -0.15], [0.09, -0.1], [0.13, 0.02], [0.09, 0.14], [0, 0.2]], 0.014, { bevel: 0.003 }), i % 2 ? C.aluLight : C.alu), cos(a) * 0.17, 0, -sin(a) * 0.17, { ry: a + 0.7 })); }
    const cowl = show(fins, root, -8.25, TY + 1.06, 0.65, true);
    k.anim((dt, t) => { cowl.rotation.y += dt * (1.4 + gustAt(t) * 7); });
  }
  flush();

  // =========================================================
  // THE SHAFT: fluted limestone piers, chrome mullions, cast aluminium panels, strips of windows
  // =========================================================
  const PF = SZ + 0.16, TOP = DY - 0.35;
  put(onStone(blockAt(-SX, SX, TY, DY, -10, 0.3, C.limeDark)), 'stone');
  k.solidBox(-SX, SX, TY, DY, SZ);
  {
    const H = TOP - TY, piers = [];
    const pier = fluted(0.42, H, 0.66, 3, C.limeLight), u = pier.attributes.uv, p = pier.attributes.position;
    for (let i = 0; i < p.count; i++) u.setXY(i, 0.0625 + p.getX(i) * 0.2, p.getY(i) / STONE);
    for (let i = 0; i <= 8; i += 2) piers.push({ x: i === 0 ? -SX + 0.22 : i === 8 ? SX - 0.22 : -6 + 1.5 * i, y: TY, z: PF, sx: i % 8 ? 1 : 1.05 });
    scatter(k, pier, piers, { mat: M.stone });
    // chrome: one bold fin between two flat bands, with the sky streaked down it
    const mull = [blockAt(-0.21, 0.21, 0, H, -0.5, -0.03, C.aluDark), ridge([[0, 0], [0, H]], 0.24, 0.1, C.chrome, { z: -0.029, amp: 1 })];
    for (const s of [-1, 1]) mull.push(flat([[s * 0.175, 0], [s * 0.175, H]], 0.045, C.alu, { z: -0.028 }));
    for (let f = 0; f < 7; f++) mull.push(ridge([[0, f * FH + 1.5], [0, f * FH + 2.6]], 0.246, 0.1025, '#F4FAFF', { z: -0.029, amp: 1 }));
    for (let f = 1; f < 7; f++) if (f !== 4) mull.push(blockAt(-0.15, 0.15, f * FH - 0.17, f * FH + 0.13, -0.05, 0.085, C.aluLight), ridge([[-0.09, f * FH - 0.1], [0, f * FH + 0.03], [0.09, f * FH - 0.1]], 0.07, 0.008, C.gold, { z: 0.086 }));
    scatter(k, join(mull), [1, 3, 5, 7].map(i => ({ x: -6 + 1.5 * i, y: TY, z: SZ + 0.03 })), { mat: M.metal });
    for (let i = 0; i <= 8; i++) {
      const x = piers[i / 2]?.x ?? -6 + 1.5 * i;
      if (i % 2) { stone(x - 0.24, x + 0.24, TY, TY + 0.16, SZ - 0.1, SZ + 0.18, C.limeLight, 0.03); continue; }
      stone(x - 0.27, x + 0.27, TY, TY + 0.3, SZ - 0.1, PF + 0.08, C.lime, 0.03);
      stone(x - 0.24, x + 0.24, TY + 0.3, TY + 0.44, SZ - 0.1, PF + 0.045, C.limeLight, 0.03);
      k.solidBox(x - 0.21, x + 0.21, TY, TOP, PF);
      // winged capital under the cornice
      for (const [w, y1, y2, d] of [[0.25, 0.96, 0.84, 0.045], [0.29, 0.84, 0, 0.07]]) stone(x - w, x + w, TOP - y1, TOP - y2, SZ - 0.1, PF + d, C.limeLight, 0.03);
      for (let q = -2; q <= 2; q++) put(at(feather(0.66 - abs(q) * 0.1, 0.12, q % 2 ? C.aluLight : C.alu), x + q * 0.055, TOP - 0.78, PF + 0.085 - abs(q) * 0.008, { rz: -q * 0.24 }));
      put(at(ball(0.07, C.gold, 1, 1, 0.5), x, TOP - 0.76, PF + 0.11));
    }
    // the shaft steps in twice on its way up
    for (const s of [-1, 1]) for (const [w, h, z] of [[1.9, 17.4, 0.28], [1.0, 25.6, 0.12]]) {
      const [a, b] = s < 0 ? [-SX - w, -SX + 0.02] : [SX - 0.02, SX + w];
      stone(a, b, TY, h, -9, z, C.lime, 0.03);
      stone(a - 0.05, b + 0.05, h, h + 0.22, -9.1, z + 0.08, C.limeLight, 0.03);
      for (let i = 0; i < 2; i++) { const x = s * (SX + w - 0.26 - i * 0.44); if (abs(x) < SX + 0.2) continue; stone(x - 0.13, x + 0.13, TY, h - 0.9 + i * 0.2, z - 0.1, z + 0.08, C.limeLight, 0.025); put(at(feather(0.55, 0.2, C.aluLight), x, h - 0.98 + i * 0.2, z + 0.1)); }
    }
  }
  const BAYS = [-5.25, -3.75, -2.25, -0.75, 0.75, 2.25, 3.75, 5.25];
  // per floor, per bay: s sill, t meeting rail, h head, a air conditioner, L loose sill, w freshly soaped glass, p pigeon
  const shaftPlan = [
    ['sth', 'st', 'ah', 'st', 'sth', 's', 's', 's'],
    ['stp', 'sth', 'a', 's', 'st', '', '', ''],
    ['sh', 'sth', 'sth', 'sth', 'sthp', 'sh', 'sh', 'sh'],
    ['w', 'wa', 'w', 'w', 'w', 'w', 'w', 'w'],
    ['wt', 'wt', 'wt', 'wt', 'wt', 'st', 'sth', 'stp'],
    ['', '', 'p', 't', 'L', 'at', 'Lh', 'st'],
    ['', '', 'stp', 'L', 'st', 's', 'Lt', ''],
  ];
  const CUPS = [[-0.47, 22.0, 1], [0.72, 21.15]];
  const ROOMS = { '0,1': 'typist', '2,3': 'caller', '4,6': 'reader', '5,2': 'cat' }, rooms = {};
  const WET = 3; // the floor the washers have just finished: no rail, no lintel, no clip sticks out of it
  const flush4 = [], frames = { t: [], n: [] }, sills = [], heads = [], boxes = [], blooms = [], stems = [];
  shaftPlan.forEach((row, f) => {
    const y0 = TY + f * FH;
    row.forEach((code, j) => {
      const b = BAYS[j], y1 = y0 + 0.98, room = ROOMS[f + ',' + j], cell = code.includes('w') ? 24 + (j + f) % 3 : office();
      panel((f * 2 + Math.min(j, 7 - j) + (f > 3 ? 1 : 0)) % 4, false, b, y0 + 0.48, SZ);
      if (room) { rooms[room] = { x: b, y: y1 }; put(tint(at(new THREE.PlaneGeometry(1.08, 1.94), b, y0 + 1.95, 0.31), { typist: '#E9A95C', caller: '#5F8FC4', reader: '#D98F5C', cat: '#7FA6C9' }[room]), 'prop'); }
      else pane(b - 0.54, b + 0.54, y1, y0 + 2.92, GZ, cell);
      (code.includes('t') ? frames.t : frames.n).push({ x: b, y: y1, z: GZ });
      if (f < 6) (f === WET ? flush4 : heads).push({ x: b, y: y0 + 2.95, z: SZ });
      if (code.includes('L')) looseSill(b - 0.55, b + 0.55, y1, SZ - 0.02);
      else sills.push({ x: b, y: y1, z: SZ });
      if (code.includes('a')) acUnit(b, y1, SZ - 0.06);
      else if (code.includes('s')) ledge(b - 0.5, b + 0.5, y1, SZ + 0.075, 'metal');
      if (code.includes('t')) ledge(b - 0.5, b + 0.5, y0 + 1.98, SZ + 0.045, 'metal');
      if (code.includes('h') && f < 6) ledge(b - 0.5, b + 0.5, y0 + 2.98, SZ + 0.06, 'metal', f === WET - 1 ? { cp: 2 } : {});
      if (j === 4 && f === WET || (j === 3 || j === 4) && f === WET + 1) { // brass guard rails, below the wet floor and above it
        const bars = f === WET ? [y1 + 0.34] : [y1 + 0.34, y1 + 0.68], top = bars.at(-1);
        for (const y of bars) { put(tube([[b - 0.52, y - 0.025, SZ + 0.1], [b + 0.52, y - 0.025, SZ + 0.1]], 0.026, C.cab)); ledge(b - 0.48, b + 0.48, y, SZ + 0.1, 'metal'); }
        for (const s of [-1, 1]) put(tube([[b + s * 0.5, y1, SZ + 0.05], [b + s * 0.5, top - 0.06, SZ + 0.06], [b + s * 0.49, top - 0.025, SZ + 0.1]], 0.02, C.bronze));
      }
      if (code.includes('p')) pigeons.push([b + 0.25, y1, SZ + 0.02]);
      if (!/[sLap]/.test(code) && !room && f < 6 && rand() < 0.5 && !((j === 3 || j === 4) && (f === WET || f === WET + 1))) {
        boxes.push({ x: b, y: y1, z: SZ + 0.05, color: ['#fff', '#D8E8F0'][boxes.length % 2] });
        const v = Math.floor(rand() * 4);
        for (let i = 0; i < 4; i++) stems.push({ x: b - 0.31 + i * 0.205 + (rand() - 0.5) * 0.05, y: y1 + 0.2, z: SZ + 0.05, sx: 0.32, sy: 0.24 + rand() * 0.1, sz: 0.26, ry: rand() * 6 });
        for (let i = 0; i < 9; i++) blooms.push({ v: rand() < 0.75 ? v : (v + 1) % 4, x: b - 0.38 + i * 0.095, y: y1 + 0.2 + rand() * 0.17, z: SZ + 0.16 + rand() * 0.04, s: 0.85 + rand() * 0.5, rz: rand() * 6, rx: -0.2 });
      }
    });
  });
  {
    const frame = t => { const G = [flat([[-0.54, 1.9], [0.54, 1.9]], 0.08, C.aluDark, { z: 0.006 })]; for (const s of [-1, 1]) G.push(flat([[s * 0.52, 0], [s * 0.52, 1.9]], 0.045, C.aluDark, { z: 0.006 })); G.push(t ? at(carve(moulding([[0, -0.035], [0.13, -0.03], [0.165, 0.0], [0.165, 0.025], [0, 0.025]], 1.08), C.chrome), 0, 0.975, 0) : flat([[-0.54, 0.97], [0.54, 0.97]], 0.05, C.alu, { z: 0.006 })); return join(G); };
    for (const q of ['t', 'n']) scatter(k, frame(q === 't'), frames[q], { mat: M.metal });
    scatter(k, carve(moulding([[0, -0.07], [0.045, -0.05], [0.075, -0.035], [0.075, 0], [-0.13, 0]], 1.09, { depth: 0.16 }), C.aluLight), sills, { mat: M.metal });
    scatter(k, blockAt(-0.545, 0.545, -0.05, 0.1, -0.14, 0.012, C.alu, 0.004), flush4, { mat: M.metal });
    scatter(k, carve(moulding([[0.0, -0.05], [0.03, -0.04], [0.06, 0], [0.06, 0.03], [-0.1, 0.03]], 1.09), C.alu), heads, { mat: M.metal });
    for (const [key, items] of Object.entries(panels)) scatter(k, key.endsWith('b') ? spandrelGeo(+key[0], 1.5, 0.8) : spandrelGeo(+key[0], 1.08, 0.88), items, { mat: M.metal });
    const G = [blockAt(-0.43, 0.43, 0, 0.13, -0.08, 0.09, '#A8623E', 0.02), blockAt(-0.45, 0.45, 0.12, 0.155, -0.09, 0.105, '#C57F52', 0.014)];
    for (let i = 0; i < 6; i++) G.push(ridge([[-0.42 + i * 0.14, 0.02], [-0.35 + i * 0.14, 0.1], [-0.28 + i * 0.14, 0.02]], 0.03, 0.008, '#EBC489', { z: 0.09 }));
    scatter(k, join(G), boxes, { mat: M.metal });
    scatter(k, foliageGeo[1], stems, { mat: M.metal, prop: true, shadow: false });
    FLOWERS.forEach((g, v) => scatter(k, g, blooms.filter(q => q.v === v), { mat: M.metal, prop: true, shadow: false, sway: (t, it) => sin(t * 1.8 + it.x * 5) * 0.25 }));
    scatter(k, acGeo, acs, { mat: M.metal });
  }
  flush();

  // ---- four windows with somebody in them ----
  {
    const lamp = (x, y, z) => [at(lathe([[0, 0], [0.08, 0], [0.07, 0.02], [0.012, 0.03], [0.012, 0.3]], C.bronze, 12), x, y, z), at(lathe([[0.13, 0], [0.06, 0.11], [0.02, 0.13], [0, 0.13]], '#2F9C6E', 14), x, y + 0.27, z), at(ball(0.05, '#FFF3B0', 1.6, 0.4, 1.6), x, y + 0.28, z)];
    const curtain = (s, c) => { const pts = []; for (let i = 0; i <= 8; i++) pts.push([s * (0.52 - i * 0.032), i % 2 ? 0.0 : 0.012]); const g = new THREE.BufferGeometry(), P = []; for (let i = 0; i < 8; i++) for (let q = 0; q < 4; q++) { const pt = (a, v) => [lerp(pts[a][0], s * 0.52, v * v * 0.55), 1.86 * (1 - v), pts[a][1]], A = pt(i, q / 4), B2 = pt(i + 1, q / 4), D = pt(i + 1, (q + 1) / 4), E = pt(i, (q + 1) / 4); P.push(...(s > 0 ? [...A, ...B2, ...D, ...A, ...D, ...E] : [...A, ...D, ...B2, ...A, ...E, ...D])); } g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); return carve(crease(g, 1.4), c, { amp: 0.8 }); };
    for (const { x, y } of [rooms.typist, rooms.caller, rooms.reader]) { const g = k.mesh(new THREE.PlaneGeometry(1.03, 1.9), M.shop); g.position.set(x, y + 0.95, GZ + 0.02); g.castShadow = false; g.layers.set(FX_LAYER); }
    const near = (r, rig, R) => rig && abs(rig.pos.x - r.x) < R && abs(rig.pos.y - r.y - 0.4) < R;
    const turn = (o, key, to, dt, sp = 6) => { o.rotation[key] += (to - o.rotation[key]) * Math.min(1, dt * sp); };
    // the typist never stops, except to look up
    const T = rooms.typist, ty = person(k, root, T.x - 0.12, T.y - 0.06, 0.47, { shirt: '#3E8FA8', hair: '#7A2F22', bun: true });
    put(at(join([blockAt(-0.5, 0.5, -0.02, 0.06, 0.33, 0.62, '#7A4630', 0.01), at(blockAt(-0.16, 0.16, 0.06, 0.15, -0.09, 0.07, '#2E3950', 0.03), 0.02, 0, 0.55), blockAt(-0.13, 0.17, 0.15, 0.18, 0.44, 0.47, C.chrome, 0.01), blockAt(-0.08, 0.12, 0.17, 0.31, 0.45, 0.456, '#FFF6DF', 0.002), ...lamp(0.36, 0.05, 0.47)]), T.x, T.y, 0), 'prop');
    put(at(join([blockAt(-0.13, 0.13, -0.1, 0.1, 0, 0.012, '#F3E3C0', 0.004), ridge([[-0.09, -0.05], [-0.02, 0.05], [0.03, 0], [0.09, 0.06]], 0.025, 0.004, '#4C86C0', { z: 0.013 })]), T.x - 0.3, T.y + 1.35, 0.32), 'prop');
    // a man on the telephone, who waves you past
    const Q = rooms.caller, ca = person(k, root, Q.x - 0.05, Q.y - 0.04, 0.5, { shirt: '#F4EAD2', hair: '#33252B', tie: '#D9483C', reach: [[0.15, -0.18, 0.08], [-0.05, 0.16, 0.12]], reachR: [[0.12, -0.2, 0.04], [0.26, 0.0, 0.1]] });
    { const q = show([tube([[-0.04, 0.06, 0], [-0.055, 0, 0.01], [-0.04, -0.07, 0.02]], 0.016, C.ink), at(ball(0.03, C.ink), -0.04, 0.07, 0), at(ball(0.03, C.ink), -0.035, -0.08, 0.03)], ca.head, -0.09, 0, 0.04, true); q.userData.prop = true; }
    put(at(join([curtain(-1, '#D9A24B'), curtain(1, '#D9A24B')]), Q.x, Q.y, 0.58), 'prop');
    // the newspaper comes down when you pass
    const N = rooms.reader, re = person(k, root, N.x, N.y - 0.05, 0.44, { shirt: '#6A5A8C', hair: '#5A4640', hat: '#8A7250', tie: C.gold, reach: [[0.1, -0.16, 0.08], [0.02, 0.0, 0.2]] });
    const paper = new THREE.Group(); paper.position.set(N.x, N.y + 0.42, 0.635); paper.userData.prop = true; root.add(paper);
    for (const s of [-1, 1]) { const m = k.mesh(new THREE.BoxGeometry(0.26, 0.4, 0.006), signMat(textTex(130, 200, '#F6ECD2', '#2A2433', s < 0 ? ['UP!', 'UP!'] : ['MAN', 'CLIMBS', 'TOWER'], s < 0 ? 48 : 26), '#E6D9B8'), paper); m.position.x = s * 0.128; m.rotation.y = s * -0.16; }
    put(tint(at(blockAt(-0.5, 0.5, -0.04, 0.05, 0.32, 0.6, '#7A4630', 0.01), N.x, N.y, 0), '#7A4630'), 'prop');
    // a cat on an open sill, and the breeze in the curtain
    const K = rooms.cat, cat = new THREE.Group(); cat.position.set(K.x - 0.2, K.y, 0.72); cat.userData.prop = true; root.add(cat);
    const fur = '#E08A3C', cream = '#FFE9C8';
    show([carve(turned([[0, 0], [0.1, 0.0], [0.115, 0.06], [0.1, 0.16], [0.065, 0.25], [0.04, 0.3], [0, 0.3]], 16).scale(1, 1, 1.05), fur, { soft: true }), at(ball(0.07, cream, 0.75, 1.3, 0.6), 0, 0.15, 0.065), at(ball(0.03, cream, 1, 0.7, 1.4, 8), -0.035, 0.02, 0.11), at(ball(0.03, cream, 1, 0.7, 1.4, 8), 0.035, 0.02, 0.11)], cat);
    const catHead = show([ball(0.075, fur, 1.08, 0.94, 0.95), ...[-1, 1].flatMap(s => [at(carve(new THREE.ConeGeometry(0.03, 0.06, 4), fur), s * 0.045, 0.075, 0, { rz: -s * 0.25 }), at(ball(0.014, '#2E7D4F', 0.9, 1.3, 0.5, 8), s * 0.03, 0.012, 0.066), at(ball(0.022, cream, 1, 0.8, 0.8, 8), s * 0.016, -0.022, 0.062)]), at(ball(0.008, C.pink, 1, 1, 1, 6), 0, -0.008, 0.08)], cat, 0, 0.33, 0.03);
    const tail = show(tube([[0, 0, 0], [0.06, -0.06, 0.04], [0.05, -0.2, 0.06], [0.11, -0.28, 0.06]], [0.026, 0.016], fur), cat, 0.07, 0.03, 0.06);
    const drape = [-1, 1].map(s => { const m = show(at(curtain(s, '#F6E6D0'), -s * 0.52, 0, 0), root, K.x + s * 0.52, K.y + 0.03, 0.56, true); return m; });
    put(at(foliageGeo[0], K.x + 0.33, K.y + 0.27, 0.55, { s: 0.3 }), 'prop'); put(at(lathe([[0, 0], [0.07, 0], [0.1, 0.13], [0.11, 0.15], [0.08, 0.15], [0, 0.13]], C.blue, 12), K.x + 0.33, K.y, 0.55), 'prop');
    k.anim((dt, t, rig) => {
      if (rig && (rig.pos.y < TY - 6 || rig.pos.y > DY + 5)) return;
      const n1 = near(T, rig, 1.5);
      ty.armL.rotation.x = n1 ? 0 : Math.max(0, sin(t * 17)) * -0.16; ty.armR.rotation.x = n1 ? 0 : Math.max(0, sin(t * 13 + 1)) * -0.16;
      turn(ty.head, 'x', n1 ? -0.12 : 0.3 + sin(t * 0.7) * 0.05, dt); turn(ty.head, 'y', n1 ? clamp((rig.pos.x - T.x) * 0.5, -0.7, 0.7) : sin(t * 0.5) * 0.12, dt);
      const n2 = near(Q, rig, 2.2);
      turn(ca.armR, 'z', n2 ? 0.95 + sin(t * 9) * 0.35 : -0.55, dt, 9); turn(ca.head, 'z', n2 ? 0.12 : -0.14 + sin(t * 1.1) * 0.05, dt); turn(ca.head, 'y', n2 ? clamp((rig.pos.x - Q.x) * 0.5, -0.8, 0.8) : sin(t * 0.4) * 0.5, dt); ca.armL.rotation.z = -0.12;
      const n3 = near(N, rig, 2.0); paper.position.y += ((n3 ? N.y + 0.2 : N.y + 0.5) - paper.position.y) * Math.min(1, dt * 5); paper.rotation.x = -0.1 + sin(t * 0.8) * 0.03; re.head.position.y = 0.62 + (n3 ? 0.03 : 0); re.armL.position.y = re.armR.position.y = paper.position.y - N.y - 0.1;
      const n4 = near(K, rig, 2.0); turn(catHead, 'y', n4 ? clamp((rig.pos.x - K.x) * 0.7, -1, 1) : sin(t * 0.35) * 0.6, dt, 4); tail.rotation.z = sin(t * 1.7) * 0.22;
      drape.forEach((m, i) => { m.rotation.y = (i ? -1 : 1) * (0.12 + sin(t * 1.2 + i) * 0.1); });
    });
  }
  flush();

  // ---- scaffold on the setback, up the right of the shaft ----
  {
    const X = [1.7, 3.8, 5.9], ZB = SZ + 0.24, ZF = SZ + 0.66, STOP = 17.75, clamps = [], POLE = '#8793A6';
    const pole = (a, b, r = 0.03, c = POLE) => put(tube([a, b], r, c));
    for (const x of X) for (const z of [ZB, ZF]) {
      pole([x, TY + 0.06, z], [x, STOP, z]);
      put(at(lathe([[0, 0], [0.09, 0], [0.09, 0.015], [0.035, 0.03], [0.022, 0.05], [0.022, 0.18], [0.05, 0.19], [0.05, 0.23], [0, 0.23]], C.cab, 12), x, TY, z));
      put(at(lathe([[0.036, 0], [0.036, 0.05], [0, 0.055]], C.red, 10), x, STOP - 0.01, z));
    }
    for (const y of [TY + 1, TY + 2, TY + 4, TY + 5, STOP - 0.05]) {
      for (const z of [ZB, ZF]) pole([X[0] - 0.12, y, z + 0.03], [X[2] + 0.12, y, z + 0.03], 0.026);
      for (const x of X) { pole([x + 0.05, y - 0.05, ZB - 0.08], [x + 0.05, y - 0.05, ZF + 0.08], 0.022); clamps.push({ x, y, z: ZF + 0.02 }, { x, y: y - 0.01, z: ZB + 0.02 }); }
      ledge(X[0], X[2], y + 0.03, ZF + 0.05, 'metal');
    }
    scatter(k, join([blockAt(-0.05, 0.05, -0.035, 0.035, -0.045, 0.05, '#5B677C', 0.018), blockAt(-0.032, 0.04, -0.06, 0.06, 0.0, 0.055, '#75839A', 0.016), at(lathe([[0.022, 0], [0.022, 0.018], [0.01, 0.018], [0.01, 0.04], [0, 0.04]], C.gold, 6), 0, 0, 0.05, { rx: PI / 2 })]), clamps, { mat: M.metal });
    const wood = ['#C9965A', '#B9824A', '#D8AB6E'];
    for (const y of [TY + 3, TY + 6.25]) {
      for (let i = 0; i < 3; i++) for (let s = 0; s < 2; s++) { // planks lap over the middle pole, none quite in line
        const a = s ? X[1] - 0.2 : X[0] - 0.16 - rand() * 0.1, b = s ? X[2] + 0.12 + rand() * 0.14 : X[1] + 0.12, z = SZ + 0.24 + i * 0.165;
        put(at(carve(block(b - a, 0.045, 0.155, { bevel: 0.012, wear: 0.008, seed: i + s * 4 + y, cell: 0.3 }), wood[(i + s) % 3]), (a + b) / 2, y - 0.025 + (s ? 0.012 : 0), z, { ry: (rand() - 0.5) * 0.012 }));
        for (const e of [a + 0.05, b - 0.05]) metal(e - 0.022, e + 0.022, y - 0.05, y + (s ? 0.012 : 0) + 0.002, z - 0.08, z + 0.081, C.aluDark, 0.004);
      }
      ledge(X[0], X[2], y, SZ + 0.6, 'wood');
      put(at(carve(block(X[2] - X[0] + 0.1, 0.13, 0.025, { bevel: 0.01, wear: 0.006, seed: y }), wood[2]), 3.8, y + 0.075, ZB - 0.09));
    }
    pole([X[0] + 0.05, TY + 0.25, ZF + 0.075], [X[1] - 0.05, TY + 2.85, ZF + 0.075], 0.022); pole([X[1] + 0.05, TY + 3.2, ZF + 0.075], [X[2] - 0.05, TY + 6.0, ZF + 0.075], 0.022);
    sign(2.2, 3.4, TY + 1.16, TY + 1.76, ZF + 0.1, ZF + 0.125, textTex(512, 256, C.cab, C.ink, ['HARD HAT', 'AREA'], 74, { border: C.ink }), C.cab);
    for (const x of [2.32, 3.28]) put(tube([[x, TY + 1.72, ZF + 0.1], [x + 0.02, TY + 1.9, ZF + 0.07], [x, TY + 2.03, ZF + 0.05]], 0.01, '#E8D9B0', { seg: 5 }));
    // eleven men went for lunch and left their things in a row
    const y = TY + 3.0, hat = c => join([lathe([[0, 0.01], [0.13, 0.0], [0.15, 0.004], [0.12, 0.025], [0.115, 0.06], [0.08, 0.115], [0.03, 0.135], [0, 0.137]], c, 18), at(carve(plate(arc(0, 0, 0.1, 0, PI, 8), 0.03, { bevel: 0.01 }), c), 0, 0.045, 0, { ry: PI / 2 }), at(ball(0.07, c, 1.1, 0.16, 1), 0, 0.01, 0.12)]);
    const pail = c => join([carve(at(plate([[-0.14, 0], [0.14, 0], [0.14, 0.11], ...arc(0, 0.11, 0.14, 0.2, PI - 0.2, 8).map(([a, b]) => [a, 0.11 + (b - 0.11) * 0.7]), [-0.14, 0.11]], 0.15, { bevel: 0.015 }), 0, 0, 0), c), blockAt(-0.145, 0.145, 0.1, 0.118, -0.08, 0.08, C.chrome, 0.004), tube([[-0.05, 0.2, 0], [-0.04, 0.245, 0], [0.04, 0.245, 0], [0.05, 0.2, 0]], 0.01, C.ink, { seg: 6 }), ...[-0.07, 0.07].map(x => blockAt(x - 0.015, x + 0.015, 0.08, 0.13, 0.075, 0.09, C.gold, 0.004))]);
    [[2.05, 0, C.red], [2.45, 1, C.cab], [2.86, 0, '#3E8FA8'], [3.2, 2], [4.35, 1, '#FFF6EA'], [4.75, 0, '#4F8A5B'], [5.12, 1, C.pink]].forEach(([x, kind, c], i) => put(at(kind === 2 ? join([lathe([[0, 0], [0.05, 0], [0.05, 0.2], [0.03, 0.23], [0, 0.23]], '#B5453A', 12), lathe([[0.053, 0.05], [0.053, 0.08]], C.cream, 12), lathe([[0.038, 0.22], [0.034, 0.29], [0, 0.29]], C.chrome, 12)]) : kind ? hat(c) : pail(c), x, y + 0.004, SZ + 0.47 + (i % 2) * 0.05, { ry: (rand() - 0.5) * 0.7 }), 'prop'));
    // half a sandwich on its paper, a coil of rope
    put(at(join([tint(blockAt(-0.11, 0.11, 0, 0.006, -0.08, 0.08, C.cream, 0.002), '#FFF6DF'), at(carve(plate([[-0.07, -0.05], [0.07, -0.05], [0, 0.06]], 0.05, { bevel: 0.012 }), '#D9A05C'), 0, 0.035, 0, { rx: -PI / 2 }), blockAt(-0.06, 0.06, 0.028, 0.04, -0.03, 0.052, '#6CC66A', 0.004)]), 3.52, y, SZ + 0.52, { ry: 0.5 }), 'prop');
    for (let i = 0; i < 4; i++) put(at(carve(new THREE.TorusGeometry(0.13 - (i % 2) * 0.012, 0.022, 6, 18), '#E2C489', { soft: true }), 2.35, TY + 6.28 + i * 0.036, SZ + 0.45, { rx: PI / 2 }), 'prop');
    // pulley and bucket on the outer pole
    put(tube([[X[2], STOP - 0.12, ZF + 0.03], [X[2] + 0.62, STOP - 0.05, ZF + 0.03]], 0.026, POLE));
    put(at(carve(new THREE.TorusGeometry(0.075, 0.026, 8, 18), C.red, { soft: true }), X[2] + 0.52, STOP - 0.2, ZF + 0.03, { ry: PI / 2 }));
    const bucket = new THREE.Group(); bucket.position.set(X[2] + 0.52, STOP - 0.2, ZF + 0.03); bucket.userData.prop = true; root.add(bucket);
    show([tube([[0, 0, 0.07], [0, -2.5, 0]], 0.012, '#E2C489', { seg: 5 }), at(lathe([[0, 0], [0.1, 0], [0.14, 0.24], [0.15, 0.25], [0.13, 0.25], [0.1, 0.05], [0, 0.05]], C.aluDark, 16), 0, -2.95, 0), at(carve(new THREE.TorusGeometry(0.138, 0.009, 5, 14, PI), C.steel, { soft: true }), 0, -2.71, 0, { sy: 1.5 }), at(ball(0.115, '#CFC3A6', 1, 0.35, 1), 0, -2.74, 0), at(tube([[0, 0, 0], [0.06, 0.24, 0]], [0.012, 0.012], C.wood), 0.03, -2.72, 0)], bucket);
    k.anim((dt, t) => { bucket.rotation.z = sin(t * 1.15) * 0.05 + gustAt(t) * 0.07; });
  }

  // ---- the wet floor: nothing left on the glass but the washers' suction handles, one of them brass ----
  {
    const cup = c => { const G = [], bar = c === C.gold; for (const s of [-1, 1]) G.push(at(lathe([[0.105, 0], [0.115, 0.012], [0.1, 0.03], [0.05, 0.055], [0.045, 0.1], [0, 0.1]], bar ? '#8E2F2A' : '#39415A', 18), s * 0.115, -0.1, 0, { rx: PI / 2 }), at(blockAt(-0.03, 0.03, -0.11, -0.02, 0.06, 0.15, c, 0.012), s * 0.115, 0, 0)); G.push(blockAt(-0.17, 0.17, -0.05, 0, 0.07, 0.155, c, 0.012)); return G; };
    for (const [x, y, key] of CUPS) { put(at(join(cup(key ? C.gold : C.steel)), x, y, GZ)); ledge(x - 0.15, x + 0.15, y, GZ + 0.14, 'metal'); }
  }
  flush();

  // ---- the window washers' gondola: swings across the soaped glass ----
  {
    const GX = 0, GY = 27.9, ZC = SZ + 0.47;
    // roof iron: a riveted bracket with a sheave
    put(at(carve(plate([[-0.2, -0.75], [0.2, -0.75], [0.24, -0.2], [0.16, 0.5], [0, 0.62], [-0.16, 0.5], [-0.24, -0.2]], 0.06), '#66789A'), 0, 28.5, PF + 0.02));
    for (const [x, y] of [[-0.14, 27.86], [0.14, 27.86], [-0.13, 28.2], [0.13, 28.2], [0, 28.98]]) put(at(ball(0.028, C.aluLight, 1, 1, 0.6, 8), x, y, PF + 0.055));
    put(at(carve(plate([[PF, -0.12], [ZC + 0.1, -0.03], [ZC + 0.1, 0.05], [PF, 0.1]].map(([z, y]) => [-z, y]), 0.14), C.steel), 0, 28.1, 0, { ry: PI / 2 }));
    put(tube([[0, 28.9, PF + 0.04], [0, 28.14, ZC]], 0.028, C.steel));
    put(at(carve(new THREE.TorusGeometry(0.1, 0.035, 8, 22), C.cab, { soft: true }), GX, GY, ZC)); put(at(lathe([[0, -0.05], [0.05, -0.05], [0.05, 0.05], [0, 0.05]], C.steel, 12), GX, GY, ZC, { rx: PI / 2 }));
    metal(-0.5, 0.5, 28.15, 28.22, ZC - 0.05, ZC + 0.05, C.cab, 0.02);
    for (const s of [-1, 1]) put(at(ball(0.05, C.steel), s * 0.5, 28.185, ZC));
    ledge(-0.46, 0.46, 28.22, ZC + 0.03, 'metal');
    const mv = k.mover(GX, GY, t => 0.26 * sin(t * 1.3)), g = mv.group, Z1 = SZ + 0.24, Z2 = SZ + 0.78, G = [];
    const add = q => G.push(at(q, -GX, -GY, 0)), bar = (a, b, r = 0.024, c = C.chrome) => add(tube([a, b], r, c));
    for (let i = 0; i < 4; i++) add(at(carve(block(1.94, 0.04, (Z2 - Z1) / 4 - 0.012, { bevel: 0.01 }), i % 2 ? '#B9824A' : '#C9965A'), 0, 24.7, Z1 + (Z2 - Z1) * (i + 0.5) / 4));
    for (const z of [Z1 + 0.03, Z2 - 0.05]) add(blockAt(-0.97, 0.97, 24.61, 24.68, z - 0.025, z + 0.025, C.steel, 0.012));
    add(blockAt(-0.97, 0.97, 24.64, 25., Z1, Z1 + 0.03, C.cab, 0.014));
    for (const s of [-1, 1]) add(at(carve(plate([[-Z2, 24.62], [-Z1, 24.62], [-Z1, 25.], [-Z1 - 0.08, 25.06], [-Z2 + 0.08, 25.06], [-Z2, 25.]], 0.035), C.cab), s * 0.985, 0, 0, { ry: PI / 2 }));
    for (const x of [-0.95, -0.32, 0.32, 0.95]) for (const z of [Z1 + 0.05, Z2 - 0.05]) bar([x, 24.72, z], [x, 25.72, z], 0.02);
    for (const z of [Z1 + 0.05, Z2 - 0.05]) for (const y of [25.36, 25.72]) bar([-0.98, y, z], [0.98, y, z], 0.026);
    for (const s of [-1, 1]) {
      bar([s * 0.95, 25.72, Z1 + 0.05], [s * 0.95, 25.72, Z2 - 0.05], 0.024);
      add(at(lathe([[0, 0], [0.13, 0], [0.13, 0.03], [0.09, 0.05], [0.09, 0.19], [0.13, 0.21], [0.13, 0.24], [0, 0.24]], C.red, 16), s * 0.78 - 0.12, 24.98, ZC, { rz: -PI / 2 })); // hoist drum
      add(at(lathe([[0.1, 0.05], [0.105, 0.12], [0.1, 0.19]], '#E2C489', 14), s * 0.78 - 0.12, 24.98, ZC, { rz: -PI / 2 })); add(blockAt(s * 0.78 - 0.15, s * 0.78 + 0.15, 24.72, 24.88, ZC - 0.1, ZC + 0.1, C.steel, 0.02));
      add(tube([[s * 0.95, 25.7, ZC], [s * 0.505, 26.7, ZC], [s * 0.07, 27.72, ZC]], 0.02, '#E2C489'));
      add(at(lathe([[0.03, -0.06], [0.045, -0.03], [0.045, 0.03], [0.03, 0.06]], C.gold, 10), s * 0.945, 25.78, ZC));
      k.hold(s * 0.95, 25.85, s * 0.12, 27.5, ZC + 0.02, 'plastic', { mover: mv });
    }
    const pail = (x, z, c) => { add(at(lathe([[0, 0], [0.1, 0], [0.135, 0.25], [0.145, 0.26], [0.125, 0.26], [0.12, 0.2], [0, 0.2]], c, 16), x, 24.72, z)); for (let i = 0; i < 5; i++) add(at(ball(0.045, '#F4FBFF', 1, 0.9, 1, 10), x + cos(i * 1.3) * 0.06, 24.96 + (i % 2) * 0.03, z + sin(i * 1.3) * 0.06)); add(at(carve(new THREE.TorusGeometry(0.135, 0.009, 5, 14, PI), C.steel, { soft: true }), x, 24.97, z, { rx: 0.9 })); };
    pail(-0.42, ZC, '#3E8FA8'); pail(-0.12, ZC - 0.06, C.cab);
    add(at(join([tube([[0, 0, 0], [0, 0.66, 0]], 0.016, C.wood), blockAt(-0.17, 0.17, 0.64, 0.69, -0.025, 0.025, C.chrome, 0.01), blockAt(-0.18, 0.18, 0.68, 0.72, -0.008, 0.012, C.ink, 0.003)]), 0.36, 24.74, Z1 + 0.12, { rz: -0.42 }));
    add(at(join([ball(0.07, '#FFD15C', 1.3, 0.7, 0.9), blockAt(-0.09, 0.09, -0.2, 0.02, -0.012, 0.012, '#FFF6EA', 0.006)]), 0.2, 25.74, Z2 - 0.05, { rz: 0.1 })); // sponge and rag on the rail
    show(G, g);
    sign(-0.97, 0.97, 24.62, 25.02, Z2 - 0.03, Z2 + 0.004, textTex(512, 104, C.cab, C.ink, 'SKY WASH CO.', 50, { spacing: 6, border: C.ink }), C.cab, g, [GX, GY]);
    k.hold(-0.95, 25.75, 0.95, 25.75, Z2 - 0.03, 'metal', { mover: mv });
    k.hold(-0.98, 25.02, 0.98, 25.02, Z2, 'metal', { mover: mv });
  }
  flush();

  // ---- top of the shaft: cornice, the 86th floor parapet and its curved safety fence ----
  run([[0.04, -0.36], [0.1, -0.33], [0.12, -0.24], [0.18, -0.2], [0.2, -0.12], [0.24, -0.1], [0.24, 0], [-0.2, 0]], -SX - 0.2, SX + 0.2, DY, SZ, C.limeLight, 'stone', 0.9);
  k.solidBox(-SX - 0.2, SX + 0.2, DY - 0.35, DY, SZ + 0.22);
  ledge(-SX, SX, DY, SZ + 0.22, 'stone');
  metal(-SX, SX, DY - 0.03, DY, 0, 0.42, '#A89E90');
  stone(-SX, SX, DY, PAR - 0.05, 0.42, SZ + 0.02, C.lime);
  // parapet: panels between buttons, and over the middle a winged sun
  for (let i = 0; i < 9; i++) {
    const x = -5.6 + i * 1.4;
    if (i === 4) continue;
    stone(x - 0.12, x + 0.12, DY, PAR - 0.06, SZ - 0.05, SZ + 0.055, C.limeLight, 0.02);
    for (let q = 0; q < 3; q++) put(at(ridge([[-0.09, 0], [0, 0.11], [0.09, 0]], 0.055, 0.014, C.gold, { z: SZ + 0.056 }), x, DY + 0.24 + q * 0.17, 0));
  }
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { const x = s * (2.1 + i * 1.4); for (let q = -2; q <= 2; q++) put(ridge([[x + q * 0.06, DY + 0.2], [x + q * 0.2, DY + 0.78 - abs(q) * 0.06]], 0.05, 0.008, q % 2 ? C.alu : C.aluLight, { w2: 0.16, z: SZ + 0.022, amp: 1.8, shadow: '#A89671' })); put(at(carve(plate(arc(0, 0, 0.1, 0, PI, 8), 0.04), C.gold), x, DY + 0.18, SZ + 0.03)); }
  put(at(lathe([[0, 0], [0.24, 0], [0.24, 0.02], [0.19, 0.035], [0.17, 0.02], [0.1, 0.04], [0, 0.045]], C.gold, 28), 0, DY + 0.48, SZ + 0.17, { rx: PI / 2 }));
  for (const s of [-1, 1]) for (let i = 0; i < 5; i++) { // long feathers, the top one longest, over a short silver row
    const a = 1.16 + i * 0.15;
    put(at(feather(1.06 - i * 0.13, 0.17, i % 2 ? C.alu : C.aluLight), s * 0.14, DY + 0.5 - i * 0.03, SZ + 0.08 - i * 0.012, { rz: -s * a }));
    put(at(feather(0.52 - i * 0.05, 0.13, i % 2 ? C.aluLight : C.alu), s * 0.14, DY + 0.52 - i * 0.045, SZ + 0.15 - i * 0.012, { rz: -s * (a - 0.04) }));
  }
  run([[0.02, -0.12], [0.08, -0.09], [0.1, -0.06], [0.1, 0.04], [-0.42, 0.04]], -SX - 0.08, SX + 0.08, PAR, SZ, C.limeLight, 'stone', 0.44);
  k.solidBox(-SX, SX, DY, PAR + 0.04, SZ + 0.08);
  ledge(-SX, SX, PAR + 0.04, SZ + 0.08, 'stone', { cp: 3 });
  {
    const FZ = 0.78, IRON = '#3E475C', y1 = PAR + 1.78, bar = [], post = [];
    for (let i = 0; i <= 45; i++) { const x = -6.12 + i * 0.272; (i % 4 ? bar : post).push({ x, y: PAR + 0.04, z: FZ }); }
    const bend = top => [[0, 0, 0], [0, 0.9, 0], [0, 1.68, 0], [0, 1.94, -0.05], [0, 2.14, -0.18], [0, top, -0.36]];
    scatter(k, join([tube(bend(2.26), 0.014, IRON, { seg: 6 }), at(lathe([[0.012, 0], [0.028, 0.03], [0.02, 0.06], [0, 0.13]], C.gold, 8), 0, 2.25, -0.35, { rx: -0.9 }), at(ball(0.026, C.gold, 1, 0.8, 1, 8), 0, 1.3, 0)]), bar, { mat: M.metal });
    scatter(k, join([tube(bend(2.26), 0.032, IRON), blockAt(-0.05, 0.05, 0, 0.08, -0.05, 0.05, IRON, 0.015), at(feather(0.42, 0.1, C.aluLight), 0, 0.94, 0.04), at(lathe([[0.03, 0], [0.05, 0.04], [0.035, 0.09], [0, 0.2]], C.gold, 10), 0, 2.24, -0.34, { rx: -0.9 })]), post, { mat: M.metal });
    for (const [y, z] of [[PAR + 0.9, FZ + 0.02], [y1, FZ + 0.02], [FENCE, 0.44]]) { put(tube([[-6.18, y, z], [6.18, y, z]], 0.03, IRON)); for (const s of [-1, 1]) put(at(ball(0.05, C.gold), s * 6.18, y, z)); ledge(-6.1, 6.1, y + 0.02, z + 0.02, 'metal'); }
    k.solidBox(-SX, SX, PAR, PAR + 1.8, FZ);
    k.solidBox(-SX, SX, PAR + 1.8, FENCE, 0.45);
    // coin-op viewers: a big pair of eyes on a stalk
    const head = [carve(plate([[-0.2, -0.12], [0.02, -0.17], [0.17, -0.12], [0.2, 0.02], [0.15, 0.13], [-0.02, 0.17], [-0.17, 0.12], [-0.22, 0]], 0.3, { bevel: 0.05 }), C.aluLight, { soft: true })].map(q => at(q, 0, 0, 0, { ry: -PI / 2 }));
    for (const s of [-1, 1]) head.push(at(lathe([[0.05, 0], [0.075, 0.03], [0.075, 0.08], [0.06, 0.09], [0.055, 0.06], [0, 0.05]], '#33405C', 14), s * 0.085, 0.02, 0.19, { rx: PI / 2 }), at(ball(0.05, '#BFE6FF', 1, 1, 0.3), s * 0.085, 0.02, 0.255), at(lathe([[0.04, 0], [0.05, 0.05], [0, 0.05]], C.ink, 12), s * 0.06, 0.04, -0.17, { rx: -PI / 2 }));
    head.push(blockAt(-0.06, 0.06, -0.21, -0.1, 0.1, 0.17, C.gold, 0.012), blockAt(-0.02, 0.02, -0.17, -0.13, 0.17, 0.178, C.ink, 0.002), ...[-1, 1].map(s => at(carve(new THREE.TorusGeometry(0.06, 0.016, 6, 12), C.red, { soft: true }), s * 0.2, -0.02, 0, { ry: PI / 2 })));
    const vg = join(head), viewers = [-4.6, -1.5, 2.9].map(x => { put(at(lathe([[0, 0], [0.17, 0], [0.17, 0.04], [0.08, 0.08], [0.05, 0.3], [0.045, 0.85], [0.08, 0.95], [0.08, 1.02], [0, 1.02]], '#4F74B0', 16), x, DY, 0.2), 'prop'); const m = k.mesh(vg, M.metal); m.position.set(x, DY + 1.22, 0.2); m.userData.prop = true; return m; });
    // sightseers on the walkway
    const folk = [person(k, root, -3.55, DY + 0.72, 0.18, { shirt: '#D9606F', hair: '#7A2F22', hat: '#F2E8D2', reach: [[0.14, -0.12, 0.1], [0.02, 0.0, 0.2]] }), person(k, root, 0.75, DY + 0.8, 0.18, { shirt: '#4C86C0', hair: '#33252B', skin: '#8C5A40', tie: C.gold, reach: [[0.12, -0.2, 0.06], [0.1, -0.02, 0.18]] }), person(k, root, 1.35, DY + 0.5, 0.2, { shirt: C.cab, hair: '#C9803A', s: 0.8, bun: true }), person(k, root, 4.55, DY + 0.76, 0.18, { shirt: '#4F8A5B', hair: '#5A4640', hat: '#57371C', skin: '#C98F6B' })];
    show([blockAt(-0.07, 0.07, -0.045, 0.045, -0.03, 0.03, C.ink, 0.012), at(lathe([[0.035, 0], [0.035, 0.04], [0, 0.03]], C.chrome, 12), 0, 0, 0.03, { rx: PI / 2 })], folk[0].g, 0, 0.42, 0.24, true);
    // somebody's balloon, tied to the fence
    const balloon = new THREE.Group(); balloon.position.set(2.3, PAR + 1.8, FZ + 0.06); balloon.userData.prop = true; root.add(balloon);
    show([at(lathe([[0, 0], [0.03, 0.01], [0.09, 0.09], [0.19, 0.25], [0.215, 0.38], [0.18, 0.5], [0.09, 0.58], [0, 0.6]], C.pink, 20), 0, 0.6, 0), at(lathe([[0.04, -0.03], [0.012, 0], [0.03, 0.03]], C.pink, 10), 0, 0.6, 0), at(ball(0.035, '#FFE3EA', 0.7, 1.5, 0.4, 8), -0.09, 1.04, 0.15, { rz: -0.3 }), tube([[0, 0, 0], [0.03, 0.2, 0], [-0.02, 0.4, 0], [0, 0.6, 0]], 0.007, C.ink, { seg: 4 })], balloon);
    // pennants strung along the fence
    const flagsL = [], cols = [C.pink, C.gold, '#FFF6EA', '#4C86C0'];
    for (const [a, b] of [[-6.1, -3.95], [3.6, 6.1]]) { const pts = [], n = 9; for (let i = 0; i <= n; i++) { const u = i / n, x = lerp(a, b, u), y = y1 - 0.06 - sin(PI * u) * 0.24; pts.push([x, y, FZ + 0.07]); if (i && i < n) flagsL.push({ x, y, z: FZ + 0.075, color: cols[i % 4] }); } put(tube(pts, 0.008, C.ink, { seg: 4 }), 'prop'); }
    scatter(k, carve(plate([[-0.085, 0], [0, -0.24], [0.085, 0]], 0.012, { bevel: 0.003 }), '#fff'), flagsL, { mat: M.metal, prop: true, sway: (t, it) => sin(t * 4 + it.x * 3) * (0.14 + gustAt(t) * 0.4) + gustAt(t) * 0.5 });
    k.anim((dt, t, rig) => {
      if (rig && abs(rig.pos.y - PAR) > 9) return;
      const w = gustAt(t);
      balloon.rotation.z = sin(t * 1.3) * 0.12 - w * 0.5; balloon.rotation.x = sin(t * 0.9) * 0.08;
      viewers.forEach((m, i) => { m.rotation.y = sin(t * 0.3 + i * 2) * 0.6; m.rotation.x = 0.12 + sin(t * 0.23 + i) * 0.1; });
      folk.forEach((p, i) => {
        const dx = rig ? rig.pos.x - p.x : 9, close = abs(dx) < 1.6;
        p.head.rotation.y += ((close ? clamp(dx * 0.6, -0.9, 0.9) : sin(t * 0.4 + i * 2.2) * 0.7) - p.head.rotation.y) * Math.min(1, dt * 5);
        p.head.rotation.x = close ? 0.1 : -0.06; p.head.position.y = 0.62 + (close ? abs(sin(t * 7 + i)) * 0.018 : 0);
        if (i) p.armR.rotation.z += ((close ? 1.5 + sin(t * 10 + i) * 0.4 : w * 1.2) - p.armR.rotation.z) * Math.min(1, dt * 7);
      });
    });
  }
  flush();

  // =========================================================
  // THE CROWN: three stepped tiers with aluminium fins, eagles and floodlights
  // =========================================================
  const tiers = [
    { w: 4.4, y1: DY, y2: 35.8, ribs: [-4.15, -3.0, -1.8, -0.6, 0.6, 1.8, 3.0, 4.15] },
    { w: 3.3, y1: 35.92, y2: 37.4, ribs: [-3.05, -1.85, -0.6, 0.6, 1.85, 3.05] },
    { w: 2.3, y1: 37.52, y2: CTOP, ribs: [-2.05, -0.65, 0.65, 2.05] },
  ];
  tiers.forEach((t, i) => {
    stone(-t.w, t.w, t.y1 - (i ? 0.12 : 0), t.y2, -8 + i, 0, C.lime);
    const lip = i ? 0.14 : 0.3;
    run([[0.0, -0.1], [lip * 0.4, -0.08], [lip * 0.55, -0.02], [lip, 0.0], [lip, 0.12], [-0.6, 0.12]], -t.w - 0.1, t.w + 0.1, t.y2, 0, C.limeLight, 'stone', 1);
    stone(-t.w - 0.1, t.w + 0.1, t.y2, t.y2 + 0.115, -8.1 + i, -0.5, C.limeLight);
    ledge(-t.w, t.w, t.y2 + 0.12, lip - 0.02, 'stone', i === 2 ? { cp: 4 } : {});
    if (!i) { put(at(carve(moulding([[0, -0.06], [0.2, -0.04], [0.26, 0], [0.26, 0.04], [0, 0.04]], 2 * t.w), C.alu), 0, 35.16, 0)); ledge(-t.w + 0.05, t.w - 0.05, 35.2, 0.24, 'metal'); }
    for (const x of t.ribs) { // a fin like a drawn sword: stepped shoulders, chrome spine, feathered tip
      const h = t.y2 - t.y1;
      k.solidBox(x - 0.1, x + 0.1, t.y1, t.y2 + 0.32, 0.16);
      metal(x - 0.11, x + 0.11, t.y1, t.y2 + 0.2, -0.1, 0.08, C.alu);
      put(ridge([[x, t.y1], [x, t.y2 + 0.2]], 0.13, 0.08, C.chrome, { z: 0.08, amp: 1 }));
      for (const [dx, L] of [[-0.085, 0.42], [0.085, 0.42], [0, 0.66]]) put(at(feather(L, 0.12, dx ? C.alu : C.aluLight), x + dx, t.y2 + 0.1, dx ? 0.06 : 0.1));
      if (h > 1.6 && !i) put(at(ball(0.06, C.gold, 1, 1, 0.6), x, t.y2 - 0.3, 0.17));
    }
    const edges = [-t.w, ...t.ribs, t.w];
    for (let j = 0; j + 1 < edges.length; j++) {
      const a = edges[j] + 0.13, b = edges[j + 1] - 0.13;
      if (b - a < 0.3) continue;
      const g1 = Math.max(t.y1 + 0.12, i === 0 ? FENCE + 0.15 : 0), g2 = t.y2 - 0.12, w = b - a, cx = (a + b) / 2;
      pane(a, b, g1, g2, 0.004, 28 + (j + i) % 3);
      for (const p of [[[a + 0.02, g1], [a + 0.02, g2]], [[b - 0.02, g1], [b - 0.02, g2]], [[a, g1], [b, g1]], [[a, g2], [b, g2]]]) put(flat(p, 0.05, C.aluDark, { z: 0.012 }));
      if (i === 0) { // behind the fence: the lift lobby
        pane(a, b, 32.0, 34.5, 0.004, [31, 20, 31][abs(j - 4) % 3] );
        metal(a, b, 34.5, 34.58, 0, 0.06, C.bronze); put(ridge([[a + 0.03, 34.62], [cx, 34.78], [b - 0.03, 34.62]], 0.07, 0.014, C.gold, { z: 0.004 }));
      } else put(ridge([[a, g1 + 0.02], [cx, g1 + 0.2], [b, g1 + 0.02]], 0.05, 0.012, C.gold, { z: 0.012 }));
      if (i === 2) { put(at(carve(moulding([[0, -0.04], [0.06, -0.02], [0.08, 0.0], [0.08, 0.03], [0, 0.03]], w), C.chrome), cx, 38.03, 0)); ledge(a + 0.04, b - 0.04, 38.06, 0.07, 'metal'); }
    }
  });
  { // floodlights in yokes
    const lens = [C.pink, '#FFF3C8', '#6FA8FF', '#FFF3C8', C.pink];
    [-2.45, -1.225, 0, 1.225, 2.45].forEach((x, i) => {
      const y = 36.62, z = 0.2;
      put(at(lathe([[0, -0.2], [0.09, -0.19], [0.15, -0.12], [0.185, 0.02], [0.2, 0.1], [0.215, 0.11], [0.215, 0.15], [0.18, 0.15], [0, 0.1]], '#39415A', 20), x, y + 0.02, z, { rx: 0.35 }));
      put(at(ball(0.18, lens[i], 1, 0.32, 1), x, y + 0.15, z + 0.045, { rx: 0.35 }));
      for (let q = 0; q < 3; q++) put(at(carve(new THREE.TorusGeometry(0.155 - q * 0.03, 0.012, 5, 16), '#57647F', { soft: true }), x, y - 0.03 - q * 0.05, z - 0.01 - q * 0.02, { rx: PI / 2 + 0.35 }));
      put(tube([[x - 0.23, y + 0.03, z], [x - 0.22, y - 0.18, z - 0.04], [x, y - 0.26, z - 0.09], [x + 0.22, y - 0.18, z - 0.04], [x + 0.23, y + 0.03, z]], 0.022, C.bronzeLight, { seg: 6 }));
      metal(x - 0.07, x + 0.07, y - 0.36, y - 0.16, 0, 0.14, '#39415A', 0.015);
      k.solidBox(x - 0.2, x + 0.2, y - 0.08, y + 0.14, 0.4);
      ledge(x - 0.17, x + 0.17, y + 0.16, z + 0.16, 'metal');
    });
  }
  // aluminium eagles with raised wings on the shoulders of the crown
  {
    const e = look => eagleGeo(C.alu, C.aluLight, C.aluDark, { raise: 1, look });
    for (const s of [-1, 1]) {
      const x = s * 3.86, g = e(s);
      metal(x - 0.36, x + 0.36, 35.9, 36.04, -0.62, 0.2, C.limeLight, 0.025);
      put(at(g, x, 36.04, -0.16, { s: 0.9 }));
      if (s < 0) put(at(e(-1), -2.8, 37.64, -0.22, { s: 0.62 })); else put(at(e(1), 2.8, 37.64, -0.22, { s: 0.62 }));
      metal(s * 2.8 - 0.24, s * 2.8 + 0.24, 37.5, 37.66, -0.5, 0.1, C.limeLight, 0.02);
    }
  }
  flush();

  const HEADS = [[0.35, 42.0, 1], [-0.7, 41.85]];
  // =========================================================
  // THE MAST: winged drum, the 102nd floor ring and its dirigible dock, dome, antenna
  // =========================================================
  k.solidBox(-1.1, 1.1, CTOP, OBS, 0);
  {
    const H = OBS - 0.1 - CTOP;
    const drum = new THREE.CylinderGeometry(MR - 0.03, MR + 0.03, H, 48, 1, true, -1.3, 2.6), u = drum.attributes.uv;
    for (let i = 0; i < u.count; i++) u.setXY(i, 0.38 + u.getX(i) * 0.115, 0.01 + u.getY(i) * 0.23);
    put(at(drum, 0, CTOP + H / 2, MZ), 'glass');
    metal(-1.3, 1.3, CTOP, OBS - 0.1, MZ - 1.2, MZ - 0.2, C.aluDark);
    for (let i = -7; i <= 7; i++) { const th = i * 0.18, big = i % 3 === 0; put(at(ridge([[0, 0], [0, H - 0.08]], big ? 0.15 : 0.06, big ? 0.13 : 0.05, big ? C.chrome : C.alu, { amp: 1 }), MR * sin(th), CTOP, MZ + MR * cos(th), { ry: th })); }
    for (const [y, out] of [[40.02, 0.12], [41.2, 0.012], [42.1, 0.012]]) { // only the lowest ring stands proud: above it the drum is polished smooth
      const o = out > 0.1;
      put(at(lathe([[MR - 0.02, -0.16], [MR + out * 0.4, -0.12], [MR + out * 0.6, -0.04], [MR + out, -0.02], [MR + out, 0.05], [MR - 0.02, 0.05]], C.aluLight, 48), 0, y, MZ));
      if (o) ledge(-0.55, 0.55, y + 0.05, 0.1, 'metal');
      const r = MR + (o ? 0.05 : 0.01);
      for (let q = -2; q <= 2; q++) put(at(ridge([[0, -0.03], [0, -0.42 + abs(q) * 0.1]], 0.2, o ? 0.05 : 0.012, q % 2 ? C.gold : C.aluLight, { w2: 0 }), r * sin(q * 0.18), y - 0.12, MZ + r * cos(q * 0.18), { ry: q * 0.18 })); // a pendant under each ring
    }
  }
  for (const s of [-1, 1]) {
    const prof = [[0.95, CTOP], [2.5, CTOP], [2.5, 38.9], [2.2, 39.9], [2.0, 40.9], [1.68, 43.15], [0.95, 43.15]].map(([x, y]) => [s * x, y]);
    put(onStone(at(carve(plate(s > 0 ? prof : prof.reverse(), 3.2), C.lime), 0, 0, -3.2)), 'stone');
    // a cast wing spread wide at the foot of the buttress ...
    const W = [[CTOP, 40.3, 2.5]][0], H = W[1] - W[0], w = W[2] - 0.95, y1 = CTOP, rx = 1.02;
    for (let q = 0; q < 8; q++) { const a = 0.06 + q * 0.158, L = Math.min((H - 0.2) / cos(a), (w + 0.75) / sin(a)); put(at(feather(L, 0.3, q % 2 ? C.alu : C.aluLight), s * rx, y1 + 0.05, 0.11 - q * 0.012, { rz: -s * a })); }
    for (let q = 0; q < 6; q++) { const a = 0.08 + q * 0.21; put(at(feather(H * 0.48, 0.24, q % 2 ? C.bronzeLight : C.gold), s * rx, y1 + 0.05, 0.19 - q * 0.012, { rz: -s * a })); }
    put(at(ball(0.17, C.aluLight, 1, 1, 0.5), s * rx, y1 + 0.1, 0.19));
    // ... and one folded upright above it, its long quills carrying the gallery
    for (let q = 0; q < 7; q++) { const a = 0.03 + q * 0.054, L = (2.55 + q * 0.07) / cos(a); put(at(feather(L, 0.27, q % 2 ? C.alu : C.aluLight), s * 1.08, 40.38, 0.1 - q * 0.012, { rz: -s * a })); }
    for (let q = 0; q < 5; q++) { const a = 0.04 + q * 0.085; put(at(feather(1.05 - q * 0.03, 0.2, q % 2 ? C.bronzeLight : C.gold), s * 1.08, 40.38, 0.15 - q * 0.012, { rz: -s * a })); }
    put(at(ball(0.15, C.aluLight, 1, 1, 0.5), s * 1.08, 40.28, 0.16));
  }
  flush();
  // two eagle heads, all there is to hold on the polished drum
  for (const [x, y, key] of HEADS) {
    const th = Math.asin(x / MR), z = MZ + MR * cos(th), G = [], [c, l, crest] = key ? [C.gold, C.bronzeLight, C.cream] : [C.alu, C.aluDark, C.aluLight];
    for (let q = -3; q <= 3; q++) G.push(at(feather(0.42 - abs(q) * 0.035, 0.13, q % 2 ? c : l), q * 0.035, -0.2, 0.06 - abs(q) * 0.012, { rz: PI - q * 0.33 }));
    G.push(at(ball(0.155, crest, 1, 0.95, 0.85, 16), 0, -0.17, 0.09));
    for (let q = -1; q <= 1; q++) G.push(blockAt(q * 0.11 - 0.055, q * 0.11 + 0.055, -0.07, abs(q) * -0.012, -0.03, 0.2, crest, 0.015)); // a flat crest, made for fingers
    G.push(at(carve(plate([[0, 0.06], [0.1, 0.06], [0.17, 0.0], [0.175, -0.12], [0.135, -0.05], [0, -0.06]], 0.085, { bevel: 0.02 }), C.cab), 0, -0.17, 0.18, { ry: -PI / 2 }));
    for (const s of [-1, 1]) G.push(at(ball(0.03, C.ink, 1, 1, 0.6, 8), s * 0.075, -0.135, 0.195), at(blockAt(-0.06, 0.06, -0.013, 0.013, -0.02, 0.03, c, 0.006), s * 0.075, -0.098, 0.2, { rz: s * 0.35 }));
    put(at(join(G), x, y, z, { ry: th * 0.8 })); ledge(x - 0.15, x + 0.15, y, z + 0.16, 'metal');
  }
  // 102nd floor: balcony ring, windows, cap
  put(at(lathe([[1.5, -0.42], [1.62, -0.38], [1.7, -0.24], [1.9, -0.18], [2.0, -0.1], [2.06, -0.08], [2.06, 0], [1.3, 0]], C.limeLight, 48), 0, OBS, MZ));
  ledge(-0.6, 0.6, OBS, 0.44, 'stone');
  {
    const rail = [], bal = join([lathe([[0.018, 0], [0.04, 0.05], [0.018, 0.12], [0.022, 0.4], [0.05, 0.46], [0.022, 0.52], [0.016, 0.84]], '#4A5670', 8), at(ball(0.026, C.gold, 1, 1, 1, 8), 0, 0.46, 0.03)]);
    for (let i = -8; i <= 8; i++) { const a = i * 0.185; rail.push({ x: 1.98 * sin(a), y: OBS, z: MZ + 1.98 * cos(a), ry: a }); }
    scatter(k, bal, rail, { mat: M.metal });
    put(at(carve(new THREE.TorusGeometry(1.98, 0.045, 8, 64), C.chrome, { soft: true }), 0, OBS + 0.86, MZ, { rx: PI / 2 })); put(at(carve(new THREE.TorusGeometry(1.98, 0.022, 6, 64), '#4A5670', { soft: true }), 0, OBS + 0.14, MZ, { rx: PI / 2 }));
    ledge(-0.6, 0.6, OBS + 0.88, 0.4, 'metal');
    const ring = new THREE.CylinderGeometry(1.42, 1.42, 1.06, 40, 1, true, -1.4, 2.8), u = ring.attributes.uv;
    for (let i = 0; i < u.count; i++) u.setXY(i, 0.38 + u.getX(i) * 0.115, 0.01 + u.getY(i) * 0.23);
    put(at(ring, 0, OBS + 0.52, MZ), 'glass');
    for (let i = -6; i <= 6; i++) { const a = i * 0.22; put(at(ridge([[0, 0], [0, 0.98]], 0.09, 0.06, C.alu, { amp: 1 }), 1.42 * sin(a), OBS, MZ + 1.42 * cos(a), { ry: a })); }
    put(at(lathe([[1.42, -0.34], [1.5, -0.3], [1.52, -0.18], [1.62, -0.14], [1.62, 0], [1.3, 0]], C.aluLight, 48), 0, CAP, MZ));
    ledge(-0.45, 0.45, CAP, 0.02, 'metal');
    // the dock nobody ever used: boom, winch, mooring ring, a sign with more hope than sense
    const z = MZ + 0.5;
    put(tube([[-1.5, CAP - 0.25, z], [-2.5, CAP + 0.35, z], [-3.5, CAP + 0.62, z]], [0.06, 0.035], C.red), 'prop'); put(tube([[-1.4, CAP + 0.3, z], [-2.5, CAP + 0.72, z], [-3.5, CAP + 0.66, z]], 0.02, C.red, { seg: 6 }), 'prop');
    for (let i = 0; i < 4; i++) { const u = i / 4; put(tube([[lerp(-1.7, -3.2, u), lerp(CAP - 0.12, CAP + 0.56, u ** 0.8), z], [lerp(-1.95, -3.3, u), lerp(CAP + 0.5, CAP + 0.68, u ** 0.6), z]], 0.016, C.red, { seg: 5 }), 'prop'); }
    put(at(lathe([[0.05, -0.1], [0.1, -0.09], [0.1, 0.09], [0.05, 0.1]], C.gold, 14), -3.5, CAP + 0.62, z, { rx: PI / 2 }), 'prop');
    const hook = new THREE.Group(); hook.position.set(-3.5, CAP + 0.55, z); hook.userData.prop = true; root.add(hook);
    show([tube([[0, 0, 0], [0.01, -0.5, 0], [0, -1.05, 0]], 0.014, '#E2C489', { seg: 5 }), at(carve(new THREE.TorusGeometry(0.15, 0.032, 8, 20), C.gold, { soft: true }), 0, -1.22, 0)], hook);
    const board = sign(-3.38, -2.02, CAP - 0.98, CAP - 0.42, z + 0.1, z + 0.13, textTex(512, 210, '#2B4FC4', '#FFF3D0', ['AIRSHIPS', 'DOCK HERE'], 66, { border: C.gold }), C.gold); board.userData.prop = true;
    for (const x of [-3.2, -2.2]) put(tube([[x, CAP - 0.44, z + 0.11], [x, CAP + (x < -3 ? 0.55 : 0.1), z]], 0.012, C.ink, { seg: 5 }), 'prop');
    const vane = new THREE.Group(); vane.position.set(2.0, CAP + 0.1, z); vane.userData.prop = true; root.add(vane); // windsock-side: cups that spin with the gusts
    put(tube([[1.45, CAP - 0.2, z], [2.0, CAP - 0.15, z], [2.0, CAP + 0.1, z]], 0.026, C.steel, { seg: 6 }), 'prop');
    show([0, 1, 2].flatMap(i => [tube([[0, 0, 0], [cos(i * 2.094) * 0.3, 0, sin(i * 2.094) * 0.3]], 0.012, C.steel, { seg: 5 }), at(carve(new THREE.SphereGeometry(0.085, 12, 8, 0, PI), C.red, { soft: true }), cos(i * 2.094) * 0.3, 0, sin(i * 2.094) * 0.3, { ry: -i * 2.094 + PI / 2 }), at(ball(0.07, '#8E1F1A'), cos(i * 2.094) * 0.3, 0, sin(i * 2.094) * 0.3)]), vane);
    k.anim((dt, t) => { const w = gustAt(t); vane.rotation.y += dt * (2 + w * 16); hook.rotation.z = sin(t * 1.4) * 0.09 + w * 0.35; });
  }
  // the dome: sixteen polished gores with a riveted hem
  {
    const prof = [[1.5, 0], [1.47, 0.12], [1.4, 0.32], [1.22, 0.54], [0.95, 0.72], [0.62, 0.86], [0.44, 0.92]], g = new THREE.LatheGeometry(prof.map(([x, y]) => new THREE.Vector2(x, y)), 64), c = [C.aluLight, C.alu].map(q => new THREE.Color(q));
    carve(g, C.alu, { soft: true });
    put(at(paintGores(g, 16, c), 0, CAP, MZ));
    for (let i = -4; i <= 4; i++) { const a = i * PI / 8; put(tube(prof.map(([r, y]) => [(r + 0.01) * sin(a), CAP + y + 0.01, MZ + (r + 0.01) * cos(a)]), [0.032, 0.02], C.chrome, { seg: 6 })); }
    for (let i = -16; i <= 16; i++) { const a = i * PI / 34; put(at(ball(0.026, C.gold, 1, 1, 0.7, 6), 1.5 * sin(a), CAP + 0.07, MZ + 1.5 * cos(a), { ry: a })); }
  }
  const ANT = CAP + 2.7, radius = y => y < ANT ? 0.42 - (y - CAP - 0.9) / 1.8 * 0.12 : 0.15 - (y - ANT) / (51 - ANT) * 0.07;
  put(at(lathe([[0.46, 0.86], [0.52, 0.9], [0.52, 0.98], [0.42, 1.02], [0.36, 1.8], [0.34, 1.84], [0.34, 1.9], [0.3, 2.62], [0.36, 2.66], [0.36, 2.74], [0.16, 2.78], [0, 2.78]], '#7F8DA6', 24), 0, CAP, MZ));
  put(at(lathe([[0.15, ANT], [0.08, 51]].map(([r, y]) => [r, y - ANT]), '#C9483E', 14), 0, ANT, MZ));
  for (const [y1, y2] of [[47.9, 48.7], [49.5, 50.3]]) put(at(lathe([[radius(y1) + 0.004, 0], [radius(y2) + 0.004, y2 - y1]], '#FFF6EA', 14), 0, y1, MZ));
  for (const y of [45.6, 46.9, 48.1, 49.4]) { // bolted flanges
    const r = radius(y);
    put(at(lathe([[r, -0.06], [r + 0.05, -0.05], [r + 0.05, 0.05], [r, 0.06]], C.aluLight, 20), 0, y, MZ));
    const n = r > 0.2 ? 5 : 3; for (let i = 0; i < n; i++) { const a = (i - (n - 1) / 2) * 0.62; put(at(lathe([[0.02, -0.08], [0.024, -0.05], [0.024, 0.07], [0.012, 0.09], [0, 0.09]], C.gold, 6), (r + 0.035) * sin(a), y, MZ + (r + 0.035) * cos(a))); }
  }
  for (let q = 0; q < 6; q++) for (let i = -3; i <= 3; i++) { const y = CAP + 1.14 + q * 0.13 + (q > 4 ? 0.12 : 0), r = radius(y) - 0.03, a = i * 0.42 + (q % 2) * 0.21; if (abs(a) < 1.4) put(at(ball(0.017, C.aluLight, 1, 1, 0.6, 6), r * sin(a), y, MZ + r * cos(a), { ry: a })); }
  for (const y of [47.55, 49.0]) for (const s of [-1, 1]) { // bat-wing aerials on ceramic insulators
    put(at(lathe([[0.03, 0], [0.06, 0.02], [0.03, 0.05], [0.06, 0.08], [0.03, 0.11], [0.06, 0.14], [0.03, 0.17], [0, 0.18]], '#F6EADB', 12), s * 0.12, y, MZ, { rz: -s * PI / 2 }), 'prop');
    put(tube([[s * 0.28, y - 0.5, MZ], [s * 0.78, y - 0.42, MZ], [s * 0.5, y, MZ], [s * 0.78, y + 0.42, MZ], [s * 0.28, y + 0.5, MZ]], 0.026, C.chrome, { seg: 6 }), 'prop');
    put(tube([[s * 0.29, y - 0.52, MZ], [s * 0.29, y + 0.52, MZ]], 0.03, C.chrome, { seg: 6 }), 'prop');
    for (const d of [-0.28, 0, 0.28]) put(tube([[s * 0.29, y + d, MZ], [s * (0.52 + abs(d) * 0.55), y + d, MZ]], 0.016, C.chrome, { seg: 5 }), 'prop');
  }
  // beacon in its cage
  put(at(lathe([[0.08, -0.12], [0.16, -0.08], [0.16, -0.03], [0.1, 0], [0, 0]], C.bronze, 14), 0, 51.0, MZ), 'prop');
  for (let i = 0; i < 6; i++) { const a = i * PI / 3; put(tube([[cos(a) * 0.14, 51, MZ + sin(a) * 0.14], [cos(a) * 0.17, 51.18, MZ + sin(a) * 0.17], [0, 51.42, MZ]], 0.012, C.bronzeDark, { seg: 5 }), 'prop'); }
  put(at(lathe([[0.012, 0], [0.008, 0.8], [0, 0.85]], C.gold, 6), 0, 51.4, MZ), 'prop');
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12).scale(1, 1.25, 1), new THREE.MeshBasicMaterial({ color: '#FF2A2A', fog: false }));
  beacon.position.set(0, 51.15, MZ); beacon.userData.prop = true; root.add(beacon);

  // maintenance ladder standing off the antenna: the last pitch, two rungs snapped off
  const LX = 0.26, LZ = 0.02, IRON = '#4A5670';
  for (const s of [-1, 1]) {
    put(tube([[s * (LX + 0.03), CAP - 0.02, LZ - 0.12], [s * LX, CAP + 0.25, LZ], [s * LX, 47, LZ], [s * LX, TOPY + 0.2, LZ], [s * LX * 0.8, TOPY + 0.42, LZ], [0, TOPY + 0.56, LZ]], 0.03, IRON, { rings: 40 }));
    for (const y of [45.6, 46.9, 48.1, 49.4]) { const r = radius(y); put(tube([[s * LX, y, LZ - 0.02], [s * r * 0.6, y, MZ + r * 0.8]], 0.02, IRON, { seg: 6 })); metal(s * LX - 0.045, s * LX + 0.045, y - 0.05, y + 0.05, LZ - 0.05, LZ + 0.042, C.aluDark, 0.014); put(at(ball(0.017, C.gold, 1, 1, 0.6, 6), s * LX, y, LZ + 0.045)); }
  }
  const rungs = [];
  for (let i = 0; i < 13; i++) {
    const y = 45.0 + 0.42 * i;
    if (i === 7 || i === 8) { for (const s of [-1, 1]) { put(tube([[s * LX, y, LZ], [s * (LX - 0.07), y - 0.01, LZ + 0.01], [s * (LX - 0.12), y - 0.07 - (i % 2) * 0.03, LZ + 0.03]], [0.023, 0.014], '#B5633C', { seg: 7 })); } continue; }
    put(tube([[-LX, y, LZ], [LX, y, LZ]], 0.023, i % 4 === 3 ? '#B5633C' : IRON));
    ledge(-LX + 0.04, LX - 0.04, y + 0.02, LZ + 0.01, 'metal');
    rungs.push(y);
  }
  put(tube([[-LX, TOPY, LZ], [LX, TOPY, LZ]], 0.036, C.yellow));
  for (const s of [-0.12, 0, 0.12]) put(at(lathe([[0.038, -0.02], [0.038, 0.02]], C.ink, 10), s, TOPY, LZ, { rz: PI / 2 }));
  const finish = ledge(-LX + 0.04, LX - 0.04, TOPY + 0.03, LZ + 0.02, 'metal', { kind: 'finish' });
  put(tube([[LX, TOPY + 0.2, LZ], [LX + 0.03, TOPY + 0.6, LZ], [LX + 0.03, TOPY + 1.62, LZ]], 0.024, C.gold));
  put(at(ball(0.05, C.gold), LX + 0.03, TOPY + 1.65, LZ), 'prop');
  {
    const g = new THREE.Group(), chk = checkerTex(); g.position.set(LX + 0.04, TOPY + 1.56, LZ); root.add(g);
    cloth(g, 0.86, 0.56, chk, { amp: 0.11, speed: 6 });
    k.anim((dt, t) => { g.rotation.y = -gustAt(t) * 0.45 + sin(t * 0.7) * 0.15; });
  }
  flush();

  // =========================================================
  // SURROUNDINGS: sky, neighbours, the city, street life, an airship, a falcon
  // =========================================================
  const fog = new THREE.Fog(C.haze, 26, 250);
  {
    const g = new THREE.SphereGeometry(300, 32, 24), top = new THREE.Color('#3F97DE'), mid = new THREE.Color('#8FD0F2'), low = new THREE.Color('#FFE9C4'), c = new THREE.Color();
    paint(g, (x, y) => { const h = y / 300; return h < 0.16 ? c.copy(low).lerp(mid, sm(-0.02, 0.16, h)) : c.copy(mid).lerp(top, sm(0.16, 0.6, h)); });
    const sky = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
    sky.renderOrder = -1; sky.layers.set(FX_LAYER); sky.position.y = 20; root.add(sky);
    k.anim((dt, t, rig) => { sky.position.y = rig ? rig.pos.y : 30; });
  }
  // one builder for every tower in town. Side faces carry the facade in world metres; everything else sits on a blank texel.
  const city = [[], []], cityMat = [0, 1].map(q => paintMat({ map: facadeTex(q) }));
  const blank = g => { const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, 0.004, 0.004); return g; };
  const slab = (x1, x2, y1, y2, z1, z2, color, win) => {
    const pos = [], uv = [], col = [], base = new THREE.Color(color), q = (P, k, U) => { for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(...P[i]); uv.push(...(win && U ? U[i] : [0.004, 0.004])); col.push(base.r * k, base.g * k, base.b * k * (k < 1 ? 1.08 : 1)); } };
    const U = (a, b) => [[a / 12, y1 / 12], [b / 12, y1 / 12], [b / 12, y2 / 12], [a / 12, y2 / 12]];
    q([[x1, y1, z2], [x2, y1, z2], [x2, y2, z2], [x1, y2, z2]], 1, U(0, x2 - x1));
    q([[x1, y1, z1], [x1, y1, z2], [x1, y2, z2], [x1, y2, z1]], 1.06, U(0, z2 - z1));
    q([[x2, y1, z2], [x2, y1, z1], [x2, y2, z1], [x2, y2, z2]], 0.72, U(0, z2 - z1));
    q([[x1, y2, z2], [x2, y2, z2], [x2, y2, z1], [x1, y2, z1]], 1.12);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals(); g.setIndex([...Array(pos.length / 3).keys()]);
    return g;
  };
  const tank = (() => { const G = [lathe([[0, 0.9], [0.62, 0.9], [0.66, 1.4], [0.62, 2.1], [0.7, 2.12], [0.36, 2.55], [0, 2.8]], '#A8693F', 12)]; for (let i = 0; i < 4; i++) { const a = PI / 4 + i * PI / 2; G.push(blockAt(cos(a) * 0.5 - 0.05, cos(a) * 0.5 + 0.05, 0, 0.95, sin(a) * 0.5 - 0.05, sin(a) * 0.5 + 0.05, '#5B4A4A', 0.01)); } for (const y of [1.15, 1.7]) G.push(at(lathe([[0.67, 0], [0.68, 0.05]], '#5B4A4A', 12), 0, y, 0)); return blank(join(G)); })();
  function tower(x, z, w, d, h, color, { style = 0, crown = 'flat', steps = 3, seed = 1 } = {}) {
    const r = rng(seed * 31 + 7), out = city[style], trim = new THREE.Color(color).lerp(new THREE.Color('#FFF3D8'), 0.45).getStyle(), dark = new THREE.Color(color).multiplyScalar(0.7).getStyle();
    let y = 0, a = w, b = d;
    for (let i = 0; i < steps; i++) {
      const y2 = i === steps - 1 ? h : h * (0.5 + 0.5 * (i + r() * 0.5) / (steps - 1 || 1)) * (steps > 1 ? 0.92 : 1), x1 = x - a / 2, x2 = x + a / 2, z2 = z, z1 = z - b;
      out.push(slab(x1, x2, y, y2, z1, z2, color, true), slab(x1 - 0.12, x2 + 0.12, y2 - 0.1, y2 + 0.45, z1 - 0.12, z2 + 0.12, trim));
      if (w > 4) for (const s of [0, 0.33, 0.67, 1]) out.push(slab(lerp(x1, x2, s) - 0.16, lerp(x1, x2, s) + 0.16, y, y2 + 0.9, z2 - 0.1, z2 + 0.16, trim));
      if (i === 0 && r() < 0.7) out.push(at(tank, x + (r() < 0.5 ? -1 : 1) * a * 0.32, y2 + 0.4, z - 1.2, { s: 1 + r() * 0.4 }));
      if (i < steps - 1) { a *= 0.66 + r() * 0.12; b *= 0.7; z -= 0.0 + (d * 0.02); }
      y = y2;
    }
    if (crown === 'pyramid') { for (let i = 0; i < 4; i++) out.push(slab(x - a * (0.42 - i * 0.1), x + a * (0.42 - i * 0.1), y + i * a * 0.16, y + (i + 1) * a * 0.16, z - b * 0.5 - a * (0.42 - i * 0.1), z - b * 0.5 + a * (0.42 - i * 0.1), i % 2 ? '#5FAE9A' : '#79C4AC')); out.push(blank(at(lathe([[a * 0.08, 0], [a * 0.05, a * 0.2], [0, a * 0.6]], C.gold, 8), x, y + a * 0.64, z - b * 0.5))); }
    else if (crown === 'spire') { // terraced sunburst arches, then the needle
      const zc = z - b * 0.5;
      for (let i = 0; i < 4; i++) {
        const R = a * (0.5 - i * 0.1), y0 = y + i * a * 0.34, dome = arc(0, 0, R, 0, PI, 12).map(([p, q]) => [p, q * 1.5]);
        for (const ry of [0, PI / 2]) out.push(blank(at(carve(plate(dome, R * 1.8, { bevel: 0 }), i % 2 ? C.aluLight : C.chrome), x, y0, zc, { ry })));
        for (let q = -2; q <= 2; q++) out.push(blank(at(tint(plate([[-R * 0.13, 0], [R * 0.13, 0], [0, R * 0.36]], 0.06, { bevel: 0 }), '#33507F'), x + sin(q * 0.58) * R * 0.66, y0 + cos(q * 0.58) * R * 0.98, zc + R * 0.9, { rz: -q * 0.5 })));
      }
      out.push(blank(at(lathe([[a * 0.13, 0], [a * 0.06, a * 0.3], [a * 0.02, a * 0.9], [0, a * 1.4]], C.chrome, 10), x, y + a * 1.25, zc)));
    } else if (crown === 'lantern') { out.push(slab(x - a * 0.3, x + a * 0.3, y, y + a * 0.35, z - b * 0.5 - a * 0.3, z - b * 0.5 + a * 0.3, trim), blank(at(lathe([[a * 0.24, 0], [a * 0.24, a * 0.36], [a * 0.28, a * 0.38], [a * 0.2, a * 0.55], [a * 0.05, a * 0.68], [a * 0.03, a * 0.9], [0, a * 1.2]], '#5FAE9A', 14), x, y + a * 0.35, z - b * 0.5))); }
    else { out.push(slab(x - a * 0.28, x + a * 0.2, y, y + 1.6, z - b * 0.7, z - b * 0.3, dark), at(tank, x + a * 0.3, y + 0.4, z - b * 0.4, { s: 1.15 })); }
  }
  // next door on the avenue
  tower(-15.2, -0.4, 10.2, 14, 17, '#C98762', { style: 1, steps: 2, seed: 3 });
  tower(-27.5, -0.8, 13, 14, 23, '#D9B98C', { style: 0, steps: 3, seed: 5, crown: 'lantern' });
  tower(-42, -1.2, 14, 16, 12, '#E0B66C', { style: 1, steps: 1, seed: 6 });
  tower(15.6, -0.4, 11, 14, 24, '#B9A9A4', { style: 0, steps: 3, seed: 8 });
  tower(28.5, -0.8, 13, 14, 16, '#C9785C', { style: 1, steps: 2, seed: 9 });
  tower(42, -1.2, 14, 16, 26, '#CDBB9E', { style: 0, steps: 3, seed: 10, crown: 'pyramid' });
  // midtown, with two avenues left open
  {
    const r = rng(61), cols = ['#D9BE9A', '#C99A7C', '#B7B0B8', '#E2C891', '#C7A6A0', '#AEB9C4'], kinds = ['flat', 'lantern', 'flat', 'pyramid', 'flat', 'flat'];
    const lots = [];
    for (let row = 0; row < 4; row++) for (let i = -7; i <= 7; i++) lots.push([i * 11.5 + (row % 2) * 5 + (r() - 0.5) * 3, -30 - row * 24 - r() * 8, row]);
    lots.forEach(([x, z, row], i) => {
      const w = 6.5 + r() * 4, h = 13 + r() * 22 + (row === 2 ? 6 : 0);
      if (abs(x + 21) < w / 2 + 2 || abs(x - 23) < w / 2 + 2 || abs(x) < 6 && row < 1) return;
      tower(x, z, w, w, abs(x) < 14 ? Math.min(h, 27) : h, cols[Math.floor(r() * 6)], { style: r() < 0.6 ? 0 : 1, steps: 1 + Math.floor(r() * 3), seed: i + 20, crown: kinds[Math.floor(r() * 6)] });
    });
    tower(14.5, -62, 9, 9, 38, '#D3D6DC', { style: 0, steps: 3, seed: 91, crown: 'spire' });
    tower(-13.5, -78, 9.5, 9, 40, '#E2CFA6', { style: 0, steps: 3, seed: 92, crown: 'lantern' });
    for (let i = 0; i < 44; i++) { const x = -190 + i * 8.8 + r() * 4; if (abs(x + 21) < 5 || abs(x - 23) < 5) continue; tower(x, -150 - r() * 50, 7 + r() * 6, 7, 18 + r() * 34, ['#C9BBAA', '#BFB3B4', '#D9C6A4'][i % 3], { style: 0, steps: 2 + Math.floor(r() * 2), seed: i + 200, crown: kinds[i % 6] }); }
  }
  city.forEach((list, i) => { const m = k.mesh(join(list), cityMat[i]); m.castShadow = false; m.userData.prop = true; });
  {
    const mk = (g, c) => { const m = k.mesh(tint(g, c), M.metal); m.castShadow = false; m.userData.prop = true; return m; };
    mk(new THREE.PlaneGeometry(700, 320).rotateX(-PI / 2).translate(0, -0.6, -160), '#B9A892');
    for (const x of [-21, 23]) { mk(new THREE.PlaneGeometry(6, 280).rotateX(-PI / 2).translate(x, -0.4, -146), '#6A6470'); mk(new THREE.PlaneGeometry(0.25, 280).rotateX(-PI / 2).translate(x, -0.36, -146), '#F2E8D2'); }
  }
  // cabs: rounded thirties bodies, one shape for the kerb and the far avenues
  const cab = (() => {
    const side = [[-1.5, 0.32], [1.42, 0.32], [1.5, 0.5], [1.42, 0.78], [0.72, 0.9], [0.42, 1.36], [0.22, 1.45], [-0.72, 1.45], [-0.98, 1.34], [-1.2, 0.92], [-1.48, 0.78]];
    const G = [carve(plate(side, 1.24, { bevel: 0.12, angle: 0.9 }), C.cab)];
    for (const s of [-1, 1]) { for (const p of [[[0.62, 0.92], [0.36, 1.32], [-0.18, 1.36], [-0.18, 0.92]], [[-0.26, 0.92], [-0.26, 1.36], [-0.78, 1.34], [-1.06, 0.94]]]) G.push(tint(at(plate(p, 0.03, { bevel: 0.006 }), 0, 0, s * 0.62), '#33507F'));
      for (const x of [-0.92, 0.92]) G.push(at(lathe([[0, -0.1], [0.27, -0.1], [0.29, -0.05], [0.29, 0.05], [0.27, 0.1], [0.17, 0.1], [0.15, 0.07], [0, 0.09]], '#2A2433', 18), x, 0.28, s * 0.56, { rx: s * PI / 2 }), at(lathe([[0, 0], [0.13, 0], [0.08, 0.04], [0, 0.05]], C.chrome, 14), x, 0.28, s * 0.63, { rx: s * PI / 2 }), at(carve(plate([...arc(0, 0, 0.42, 0, PI, 10), ...arc(0, 0, 0.33, PI, 0, 10)], 0.2, { bevel: 0.03 }), C.cab), x, 0.3, s * 0.6));
      for (let i = 0; i < 14; i++) if (i % 2) G.push(tint(at(blockAt(-0.05, 0.05, -0.03, 0.03, 0, 0.012, C.ink, 0.002), -0.7 + i * 0.1, 0.76, s * 0.625), C.ink));
      G.push(at(ball(0.09, '#FFF3B0', 0.7, 1, 1, 10), 1.44, 0.62, s * 0.42)); }
    G.push(blockAt(1.44, 1.58, 0.3, 0.4, -0.66, 0.66, C.chrome, 0.03), blockAt(-1.62, -1.48, 0.3, 0.4, -0.66, 0.66, C.chrome, 0.03), blockAt(-0.42, 0.1, 1.44, 1.62, -0.14, 0.14, '#FFF3B0', 0.05));
    for (let i = 0; i < 5; i++) G.push(blockAt(1.46, 1.52, 0.42 + i * 0.07, 0.45 + i * 0.07, -0.26, 0.26, C.chrome, 0.008));
    return join(G);
  })();
  scatter(k, cab, [[-13.2, PZ + 4.9, 0], [13.6, PZ + 4.9, PI], [18, PZ + 4.9, PI]].map(([x, z, ry]) => ({ x, y: -0.25, z, ry })), { mat: M.metal });
  {
    const cars = [], cc = [C.cab, C.cab, C.cab, '#D9483C', '#4C86C0', '#FFF6EA', '#4F8A5B'], r = rng(8);
    for (const x of [-21, 23]) for (let i = 0; i < 26; i++) cars.push({ x: x + (i % 2 ? 1.5 : -1.5), y: -0.4, z: -20 - r() * 230, dir: i % 2 ? 1 : -1, v: 5 + r() * 3, ry: i % 2 ? PI / 2 * -1 : PI / 2, color: cc[Math.floor(r() * 7)], s: 1.25 });
    const far = scatter(k, join([carve(plate([[-1.5, 0.2], [1.5, 0.2], [1.45, 0.75], [0.7, 0.9], [0.3, 1.4], [-0.9, 1.4], [-1.45, 0.8]], 1.3, { bevel: 0.08 }), '#fff'), blockAt(-0.8, 0.45, 0.95, 1.28, -0.67, 0.67, '#33507F', 0.01)]), cars, { mat: M.metal, prop: true, shadow: false });
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = V(0, 0, 0), s = V(1.25, 1.25, 1.25);
    far.frustumCulled = false;
    k.anim((dt, t, rig) => { if (rig && rig.pos.y < 22) return; cars.forEach((c, i) => { c.z += c.dir * c.v * dt; if (c.z > -18) c.z = -250; if (c.z < -250) c.z = -18; far.setMatrixAt(i, m.compose(p.set(c.x, c.y, c.z), q.setFromEuler(e.set(0, c.ry, 0)), s)); }); far.instanceMatrix.needsUpdate = true; });
  }
  // clouds: heaped, flat underneath, gold on top and lilac below
  {
    const shapes = [1, 2, 3].map(seed => {
      const r = rng(seed * 9), g = new THREE.SphereGeometry(1, 72, 36), p = g.attributes.position, d = V(0, 0, 0);
      const L = Array.from({ length: 13 }, (_, i) => { const a = PI * (i + 0.2 + r() * 0.6) / 13, z = i % 2 ? 0.55 + r() * 0.3 : r() * 0.2, q = Math.sqrt(1 - z * z); return [V(cos(a) * q, sin(a) * q, z), 0.12 + r() * 0.16]; });
      for (let i = 0; i < p.count; i++) { d.fromBufferAttribute(p, i).normalize(); let q = 0; for (const [v, s] of L) { const c = clamp((d.dot(v) - 1 + s * 0.6) / (s * 0.6), 0, 1); q = Math.max(q, Math.sqrt(c) * (0.16 + s * 1.7)); } const R = 1 + q; p.setXYZ(i, d.x * R * (2.5 + seed * 0.4), Math.max(d.y, d.y * 0.22) * R * 1.35, d.z * R); }
      const out = crease(g, 1.1), hi = new THREE.Color('#FFFFFF'), md = new THREE.Color('#FFF0D8'), lo = new THREE.Color('#D3CBE4');
      return paint(out, (x, y, z, nx, ny) => { const v = ny * 0.9 - nx * 0.4 + y * 0.1; return v > 0.42 ? hi : v > -0.25 ? md : lo; });
    });
    const r = rng(23), mat = paintMat({ fog: false });
    const clouds = Array.from({ length: 13 }, (_, i) => { const m = k.mesh(shapes[i % 3], mat); m.castShadow = m.receiveShadow = false; m.userData.prop = true; const far = i % 3; m.position.set(-75 + i * 12 + r() * 6, 26 + r() * 40 - (i % 4 === 0 ? 8 : 0), -46 - far * 34 - r() * 10); m.scale.setScalar(1.0 + far * 0.9 + r() * 0.6); return m; });
    k.anim(dt => { for (const c of clouds) { c.position.x += dt * (0.5 + c.scale.x * 0.12); if (c.position.x > 85) c.position.x = -85; } });
  }
  // the airship: gored hull, tail feathers, a lit gondola, propellers, a line hanging down for the dock
  const blimp = new THREE.Group();
  {
    const prof = [[0, -5.6], [0.5, -5.2], [0.95, -4.3], [1.35, -3.0], [1.62, -1.4], [1.72, 0.2], [1.66, 1.8], [1.42, 3.3], [1.0, 4.5], [0.5, 5.2], [0, 5.45]], hull = new THREE.SplineCurve(prof.map(([x, y]) => new THREE.Vector2(x, y))).getPoints(30), g = new THREE.LatheGeometry(hull, 36);
    carve(g, '#DDE3EC', { soft: true }); g.rotateZ(-PI / 2);
    paintGores(g, 12, [new THREE.Color('#E9EDF3'), new THREE.Color('#D2DAE6')], true);
    const G = [g];
    for (let i = 0; i < 4; i++) { const f = carve(plate([[-4.0, 0.9], [-5.6, 0.55], [-6.3, 1.0], [-6.35, 2.2], [-5.9, 2.35], [-5.0, 2.1]], 0.12, { bevel: 0.03 }), C.pink); G.push(at(f, 0, 0, 0, { rx: i * PI / 2 })); G.push(at(ridge([[-4.4, 1.1], [-5.95, 1.9]], 0.16, 0.03, C.gold, { z: 0.06 }), 0, 0, 0, { rx: i * PI / 2 })); }
    G.push(at(carve(plate([[-1.1, 0], [-0.9, -0.42], [0.9, -0.5], [1.35, -0.3], [1.5, 0]], 0.8, { bevel: 0.1 }), C.bronzeDark), 0.6, -1.62, 0));
    for (let i = 0; i < 5; i++) G.push(tint(blockAt(-0.15 + i * 0.36, 0.1 + i * 0.36, -1.95, -1.76, 0.39, 0.415, '#FFE39A', 0.01), '#FFE39A'));
    for (const s of [-1, 1]) G.push(at(lathe([[0, -0.4], [0.16, -0.3], [0.2, 0.05], [0.12, 0.35], [0, 0.4]], C.red, 14), -1.0, -1.5, s * 1.25, { rz: -PI / 2 }), tube([[-1.0, -1.5, s * 1.2], [-0.9, -1.3, s * 0.9]], 0.05, C.steel, { seg: 6 }));
    G.push(tube([[4.6, -0.5, 0], [4.9, -2.4, 0.2], [4.5, -4.2, 0]], 0.03, '#C9AE78', { seg: 5 }), at(lathe([[0.2, 0], [0.12, 0.2], [0, 0.35]], C.gold, 12), 5.4, 0, 0, { rz: -PI / 2 }));
    show(G, blimp);
    const bandTex = canvasTex(256, 512, (g, W, H) => {
      g.fillStyle = C.pink; g.fillRect(0, 0, W, H); g.fillStyle = C.gold; g.fillRect(0, 0, W, 14); g.fillRect(0, H - 14, W, 14);
      g.fillStyle = '#FFFFFF'; g.font = `64px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      for (const u of [W / 4, W * 3 / 4]) { g.save(); g.translate(u, H / 2); g.rotate(u < W / 2 ? PI / 2 : -PI / 2); g.fillText('UP!UP!UP!', 0, 4); g.restore(); }
    });
    const bp = hull.filter(q => abs(q.y) < 2.2).map(q => new THREE.Vector2(q.x + 0.025, -q.y)).reverse();
    const band = k.mesh(new THREE.LatheGeometry(bp, 32), toon('#fff', { map: bandTex }), blimp); band.rotation.z = PI / 2; band.rotation.x = PI;
    const prop = join([0, 1, 2].map(i => at(carve(plate([[-0.05, 0], [0.05, 0], [0.09, 0.4], [0, 0.55], [-0.07, 0.4]], 0.03, { bevel: 0.006 }), C.wood), 0, 0, 0, { rz: i * 2.094 })));
    const props = [-1, 1].map(s => { const p = new THREE.Group(); p.position.set(-1.46, -1.5, s * 1.25); p.rotation.y = PI / 2; blimp.add(p); return show(prop, p); });
    blimp.position.set(-30, 47, -34); blimp.userData.prop = true; root.add(blimp);
    k.anim((dt, t) => { blimp.position.x += dt * 1.1; if (blimp.position.x > 75) blimp.position.x = -75; blimp.position.y = 47 + sin(t * 0.4) * 0.6; blimp.rotation.z = sin(t * 0.3) * 0.03; for (const p of props) p.rotation.z += dt * 14; });
  }
  // the falcon of the 80th floor: long glides round the crown, a few beats, a scream-close pass when you reach the mast
  {
    const f = new THREE.Group(); f.userData.prop = true; f.rotation.order = 'YXZ'; root.add(f);
    show([at(lathe([[0, -0.3], [0.05, -0.24], [0.1, -0.02], [0.09, 0.12], [0.06, 0.2], [0.055, 0.26], [0, 0.31]], '#5A6478', 14), 0, 0, 0, { rx: PI / 2 }), at(ball(0.075, '#F2E4C8', 1, 0.7, 1.7), 0, -0.035, 0.03), at(carve(plate([[0, 0.02], [0.06, 0.0], [0.05, -0.04], [0, -0.02]], 0.03, { bevel: 0.008 }), C.gold), 0, 0.0, 0.3, { ry: -PI / 2 }), ...[-1, 0, 1].map(i => at(carve(plate([[-0.04, 0], [0.04, 0], [0.05, -0.3], [0, -0.34], [-0.05, -0.3]], 0.012, { bevel: 0.003 }), i ? '#6B7690' : '#4E5870'), 0, 0.01, -0.22, { rx: PI / 2, ry: i * 0.2 }))], f);
    const wing = carve(plate([[0, 0.12], [0.3, 0.17], [0.62, 0.08], [0.95, -0.14], [0.8, -0.11], [0.78, -0.18], [0.64, -0.12], [0.6, -0.2], [0.44, -0.15], [0.38, -0.22], [0.2, -0.16], [0, -0.16]], 0.02, { bevel: 0.006 }), '#5A6478').rotateX(PI / 2);
    const tip = at(carve(plate([[0.62, 0.06], [0.95, -0.14], [0.8, -0.1], [0.7, -0.12]], 0.024, { bevel: 0.004 }), '#2E3548').rotateX(PI / 2), 0, 0.002, 0), W = [1, -1].map(s => { const p = new THREE.Group(); p.position.set(s * 0.05, 0.03, 0.06); f.add(p); const g = at(join([wing, tip]), 0, 0, 0, { sx: s }); show(g, p); return p; });
    let a = 0;
    k.anim((dt, t, rig) => {
      if (rig && rig.pos.y < 24) { f.visible = false; return; }
      f.visible = true;
      const near = rig && rig.pos.y > CTOP; a += dt * (near ? 0.5 : 0.36);
      f.position.set(cos(a) * 7.5, (near ? rig.pos.y + 1.2 : 39.5) + sin(a * 2.3) * 1.1, -9.5 + sin(a) * (near ? 7 : 5));
      f.rotation.set(-0.05, -a + (0), 0); f.rotation.z = 0.5;
      const beat = sin(t * 0.8) > 0.55 ? sin(t * 13) * 0.55 : 0.12 + sin(t * 1.3) * 0.05;
      W[0].rotation.z = beat; W[1].rotation.z = -beat;
    });
  }
  // street furniture: a deco lamp, a hydrant, a bin, the hot dog man's cart
  {
    const lx = -11.2, lz = PZ + 3.3, G = '#2F4A48';
    put(at(lathe([[0.26, 0], [0.26, 0.12], [0.19, 0.2], [0.16, 0.6], [0.1, 0.72], [0.075, 1.0], [0.06, 3.6], [0.1, 3.68], [0.06, 3.8], [0.05, 4.7], [0.09, 4.76], [0, 4.9]], G, 12), lx, 0, lz), 'prop');
    for (const s of [-1, 1]) { put(tube([[lx, 4.3, lz], [lx + s * 0.35, 4.62, lz], [lx + s * 0.72, 4.56, lz]], 0.035, G), 'prop'); put(at(lathe([[0, -0.36], [0.05, -0.34], [0.12, -0.2], [0.15, 0]], '#FFF0BC', 14), lx + s * 0.74, 4.45, lz), 'prop'); put(at(lathe([[0.17, 0], [0.16, 0.05], [0.07, 0.13], [0.03, 0.2], [0, 0.22]], G, 14), lx + s * 0.74, 4.45, lz), 'prop'); }
    put(at(lathe([[0.2, 0], [0.2, 0.06], [0.13, 0.08], [0.13, 0.5], [0.17, 0.53], [0.17, 0.58], [0.13, 0.66], [0.06, 0.74], [0.05, 0.8], [0, 0.81]], C.red, 14), 11, 0, PZ + 3), 'prop');
    for (const ry of [0, PI / 2, PI]) put(at(lathe([[0.06, 0], [0.06, 0.12], [0.08, 0.12], [0.08, 0.17], [0, 0.19]], C.gold, 8), 11 + (ry === 0 ? 0.1 : ry > 2 ? -0.1 : 0), 0.4, PZ + 3 + (ry > 1 && ry < 2 ? 0.1 : 0), { rz: ry === 0 ? -PI / 2 : ry > 2 ? PI / 2 : 0, rx: ry > 1 && ry < 2 ? PI / 2 : 0 }), 'prop');
    put(at(lathe([[0.2, 0], [0.27, 0.78], [0.3, 0.8], [0.3, 0.86], [0.24, 0.86], [0.22, 0.7], [0, 0.7]], '#3E7A56', 16), -4.6, 0, PZ + 3.3), 'prop');
    for (let i = 0; i < 10; i++) { const a = i * PI / 5; put(tube([[-4.6 + cos(a) * 0.21, 0.06, PZ + 3.3 + sin(a) * 0.21], [-4.6 + cos(a) * 0.275, 0.76, PZ + 3.3 + sin(a) * 0.275]], 0.016, '#2C5A40', { seg: 5 }), 'prop'); }
    const cx = 6.4, cz = PZ + 2.5;
    put(at(carve(block(1.55, 0.62, 0.78, { bevel: 0.07 }), C.aluLight), cx, 0.72, cz), 'prop'); put(at(carve(block(1.62, 0.06, 0.86, { bevel: 0.02 }), C.red), cx, 1.05, cz), 'prop');
    for (const s of [-1, 1]) { put(at(carve(new THREE.TorusGeometry(0.25, 0.035, 8, 22), C.ink, { soft: true }), cx + s * 0.45, 0.27, cz + 0.43), 'prop'); for (let i = 0; i < 4; i++) put(at(blockAt(-0.24, 0.24, -0.012, 0.012, -0.012, 0.012, C.red, 0.004), cx + s * 0.45, 0.27, cz + 0.43, { rz: i * PI / 4 }), 'prop'); }
    for (const [dx, c] of [[-0.5, C.red], [-0.34, C.cab]]) put(at(lathe([[0, 0], [0.055, 0], [0.055, 0.16], [0.02, 0.2], [0.008, 0.27], [0, 0.27]], c, 12), cx + dx, 1.08, cz - 0.1), 'prop');
    for (let i = 0; i < 3; i++) { put(at(ball(0.05, '#E2A860', 2.4, 0.8, 1), cx + 0.35, 1.11, cz - 0.2 + i * 0.17), 'prop'); put(at(ball(0.035, '#B5453A', 3.8, 1, 1), cx + 0.35, 1.145, cz - 0.2 + i * 0.17), 'prop'); }
    put(tube([[cx, 1, cz], [cx + 0.03, 2, cz], [cx, 2.85, cz]], 0.028, C.wood), 'prop'); put(at(ball(0.05, C.gold), cx, 2.9, cz), 'prop');
    const u = [], n = 12, cc = [C.cab, '#FFF6EA']; // canvas panels, sagging between the ribs, with a scalloped hem
    for (let i = 0; i < n; i++) { const a0 = i * 2 * PI / n, a1 = (i + 1) * 2 * PI / n, am = (a0 + a1) / 2, P = (a, r, y) => [cos(a) * r, y, -sin(a) * r], T0 = [0, 0.55, 0], A = P(a0, 1.15, 0), Bq = P(a1, 1.15, 0), Mq = P(am, 1.06, 0.02), h0 = P(a0, 1.17, -0.12), h1 = P(a1, 1.17, -0.12), hm = P(am, 1.07, -0.22), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([...T0, ...A, ...Mq, ...T0, ...Mq, ...Bq, ...A, ...h0, ...hm, ...A, ...hm, ...Mq, ...Mq, ...hm, ...h1, ...Mq, ...h1, ...Bq], 3)); u.push(carve(crease(g, 0.5), cc[i % 2])); }
    const umb = k.mesh(join(u), paintMat({ side: THREE.DoubleSide })); umb.position.set(cx, 2.32, cz); umb.userData.prop = true;
    sign(cx - 0.55, cx + 0.55, 0.58, 0.88, cz + 0.39, cz + 0.405, textTex(256, 70, C.red, '#FFF6EA', 'HOT DOGS', 38), C.red).userData.prop = true;
    k.anim((dt, t) => { umb.rotation.z = sin(t * 0.9) * 0.02; });
  }
  // steam from the stack in the road and from the crown's vents, in billows that roll over themselves
  {
    const sx = -10.2, sz = PZ + 5.6;
    put(at(lathe([[0.36, 0], [0.32, 0.06], [0.28, 0.1], [0.26, 0.42]], '#FF7A1A', 18), sx, -0.2, sz), 'prop'); put(at(lathe([[0.26, 0], [0.245, 0.3]], '#FFF6EA', 18), sx, 0.22, sz), 'prop'); put(at(lathe([[0.245, 0], [0.23, 0.3]], '#FF7A1A', 18), sx, 0.52, sz), 'prop'); put(at(lathe([[0.23, 0], [0.215, 0.3]], '#FFF6EA', 18), sx, 0.82, sz), 'prop'); put(at(lathe([[0.215, 0], [0.2, 0.18], [0.24, 0.2], [0.24, 0.26], [0.17, 0.26]], '#FF7A1A', 18), sx, 1.12, sz), 'prop');
    const puffG = (() => { const G = [[0, 0, 0, 0.5], [0.34, 0.1, 0.05, 0.34], [-0.32, 0.12, 0, 0.36], [0.05, 0.36, 0.05, 0.36], [0.12, -0.05, 0.3, 0.3]].map(([x, y, z, r]) => at(new THREE.IcosahedronGeometry(r, 3), x, y, z)); const hi = new THREE.Color('#FFFFFF'), lo = new THREE.Color('#E3DAE6'); return paint(join(G.map(g => crease(g, 1.2))), (x, y) => (y > -0.05 ? hi : lo)); })();
    const at0 = [[sx, 1.3, sz, 1], [-8.25, TY + 1.4, 0.65, 0.45], [3.7, 36.1, -2.5, 0.8]], N = 6;
    const puffs = new THREE.InstancedMesh(puffG, M.metal, at0.length * N), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = V(0, 0, 0), s = V(0, 0, 0);
    puffs.userData.prop = true; puffs.frustumCulled = false; root.add(puffs);
    k.anim((dt, t) => { const w = gustAt(t); at0.forEach(([x, y, z, S], j) => { for (let i = 0; i < N; i++) { const u = (t * 0.22 + i / N + j * 0.3) % 1, z0 = S * (0.25 + u * 0.95) * Math.min(1, u * 8) * (1 - sm(0.62, 1, u)); puffs.setMatrixAt(j * N + i, m.compose(p.set(x + sin(t * 0.8 + i * 2) * 0.15 * u + u * S * (0.7 + w * 3), y + u * 3.0 * S, z), q.setFromEuler(e.set(0, 0, i * 1.3 + u * 1.5)), s.setScalar(Math.max(0.001, z0)))); } }); puffs.instanceMatrix.needsUpdate = true; });
  }

  flush();
  B.build();
  for (const m of k.movers) m.batch.build();

  flock(k, [...pigeons, [-7.4, 5.42, PZ + 0.1], [5.4, 8.39, PZ + 0.1], [-7.1, TY, 1.4], [-5.95, TY, 1.4], [3.95, 35.92, 0.14], [-2.55, 37.52, 0.04], [1.9, 40.4, 0.04], [-0.3, OBS, 0.36]]);
  drift(k, { count: 40, colors: ['#FFFFFF', '#F6EFE0', '#FFE14D'], area: [-9, 9, 30, 56], size: 0.09, fall: 0.35, wind: t => 0.15 + gustAt(t) * 1.6 });

  // gusts above the 86th floor: every hold up top tugs while it blows
  let lastGust = 0;
  k.tickers.push((dt, host, rig) => {
    const g = gustAt(k.time);
    if (host && rig && rig.pos.y > PAR && g > 0.05 && lastGust <= 0.05) k.emit({ type: 'gust', say: 'GUST!' });
    lastGust = g;
    for (const h of k.holds) h.strain = h.ay > PAR - 0.5 ? 0.42 * g * sm(PAR - 0.5, 48, h.ay) : 0;
  });
  k.onEvent.gust = () => {};
  // tourists up on the deck drop their coffee
  const spill = at(cup, 0, -0.12, 0, { s: 1.45 });
  dropper(k, {
    every: 14,
    spots: () => [[-5.1, PAR + 0.2, 0.95], [-2.4, PAR + 0.2, 0.95], [0.4, PAR + 0.2, 0.95], [3.4, PAR + 0.2, 0.95], [5.4, PAR + 0.2, 0.95]],
    make: () => { const g = new THREE.Group(); show(spill, g); return g; },
    sound: ['whoosh', 1.5],
  });
  const drop = k.onEvent.drop;
  k.onEvent.drop = e => { drop(e); e.say = 'COFFEE!'; };

  let wind = null, honkAt = 4;
  k.anim((dt, t, rig) => {
    beacon.visible = (t % 1.6) < 0.8;
    const a = audioOut();
    if (!a) return;
    wind ??= makeWind(a.ctx, a.master, 0.32);
    const y = rig ? rig.pos.y : 30;
    wind.update(dt, gustAt(t) * sm(28, 40, y), clamp((y - 6) / 40, 0, 1), 0);
    if (rig && y < 14 && (honkAt -= dt) < 0) { honkAt = 5 + Math.random() * 9; honk(0.05 * (1 - y / 14)); }
  });
  const dispose = k.dispose;
  k.dispose = () => { wind?.stop(); dispose(); };

  const rungAt = i => rungs[i] + 0.02;
  return Object.assign(k, {
    name: 'EMPIRE STATE',
    checkpoints: [
      { name: 'FIFTH AVE', y: 0, grips: [null, null, [0.22, 0], [-0.22, 0]] },
      { name: 'SETBACK', y: TY, grips: [[0.5, TY + 0.98], [1.0, TY + 0.98], [0.9, TY], [0.6, TY]] },
      { name: 'WET GLASS', y: TY + 8.98, grips: [[0.6, TY + 10.32], [0.9, TY + 10.32], [0.9, TY + 8.98], [0.6, TY + 8.98]] },
      { name: '86TH FLOOR', y: PAR + 0.04, grips: [[-0.35, PAR + 0.92], [0.35, PAR + 0.92], [0.3, PAR + 0.04], [-0.3, PAR + 0.04]] },
      { name: 'MAST', y: CTOP + 0.12, grips: [[-0.2, CTOP + 1.47], [0.2, CTOP + 1.47], [0.15, CTOP + 0.12], [-0.15, CTOP + 0.12]] },
    ],
    title: { grips: [[-0.1, rungAt(9)], [0.1, rungAt(10)], [0.1, rungAt(6)], null] },
    sections: [
      { name: 'FIFTH AVE', y: 0 }, { name: 'PODIUM', y: 4.4 }, { name: 'SETBACK', y: TY }, { name: 'WINDOW STRIPS', y: TY + 2 * FH },
      { name: 'WET GLASS', y: TY + 3 * FH }, { name: 'GONDOLA', y: TY + 13 }, { name: 'CRUMBLE', y: TY + 5 * FH }, { name: '86TH FLOOR', y: PAR }, { name: 'CROWN', y: FENCE },
      { name: 'MAST', y: CTOP }, { name: 'ANTENNA', y: CAP },
    ],
    finish, top: TOPY + 1, bounds: [-6.5, 6.5],
    fog, camFar: 420, sunOffset: [-7, 9, 11], lights: { ambient: ['#DDE6FF', 1.35], sun: ['#FFE9C4', 2.3] },
  });
}
