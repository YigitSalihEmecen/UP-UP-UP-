import * as THREE from 'three';
import { makeKit, toon, canvasTex, rng, GEO, FONT, Batch, mergeGeos, flock, drift, dropper } from '../kit.js';
import { audioOut, bell as bellTone, tweet } from '../audio.js';
import { makeWind } from '../wind.js';

const C = {
  marble: '#F3EDE1', trim: '#EFE8DA', greyGreen: '#6E7F76', inlay: '#7D8C83', dark: '#2A2420', ink: '#1C1C1C',
  bronze: '#9C6B3A', bronzeDark: '#6F4A27', steel: '#59616A', galv: '#A4ACB4', wood: '#B08354', woodDark: '#7A5534',
  lawn: '#7CC35C', lawnDark: '#69B24B', paving: '#ECE4D2', kerb: '#D9CFBA', cypress: '#2E5634', pine: '#4B7E3D', bark: '#6B4A35',
  roof: '#B85F38', lead: '#A3ABB2', brick: '#B9875A', sky: '#B3DCF1', red: '#C8102E', white: '#FFFFFF', gold: '#E9C25C',
  tarp: '#3F8F5A', concrete: '#B9B4AA', ingot: '#666C73',
};

// After the real campanile (56 m, 15.5 m across, about 4° out of true): a stepped plinth, the ground storey of
// blind arches, six open loggias of thirty columns, and the narrower belfry. Everything is built upright in the
// tower's own frame and tipped as one; holds and solids are carried over into the world by P.
const LEAN = 0.07, cL = Math.cos(LEAN), sL = Math.sin(LEAN);
const R0 = 7.3, RC = 6.95, RI = 6.0, RB = 4.75, RBI = 4.3;
const Y1 = 0.9, YG = 11.2, HG = 6.0, YT = YG + 6 * HG, YB0 = YT + 1.05, YB1 = 54.0, YB2 = 54.4, TOP = YB2 + 0.97;
const gb = i => YG + i * HG;
const D = Math.PI / 180;
const TILE = 2.4;
const P = (x, y) => [x * cL + y * sL, -x * sL + y * cL];
const GUST_EVERY = 12, GUST_AT = 4, GUST_LEN = 3.6;
export const gustAt = t => { const p = ((t % GUST_EVERY) + GUST_EVERY) % GUST_EVERY - GUST_AT; return p > 0 && p < GUST_LEN ? Math.sin(Math.PI * p / GUST_LEN) ** 2 : 0; };
const RING_EVERY = 24, RING_LEN = 8;
const ringEnv = t => { const p = ((t % RING_EVERY) + RING_EVERY) % RING_EVERY; return p < RING_LEN ? Math.sin(Math.PI * p / RING_LEN) : 0; };
const bellAng = t => 0.55 * ringEnv(t) * Math.sin(t * 2 * Math.PI / 2.4);
const sm = (a, b, v) => THREE.MathUtils.smoothstep(v, a, b);

// ---------- textures ----------
// marble that tiles: soft clouds of tone, wandering veins, and (for walls) ashlar courses whose blocks differ a little
function marbleTex(seed, { joints = true, vertical = false, base = C.marble } = {}) {
  return canvasTex(512, 512, (g, W, H) => {
    const r = rng(seed), wrap = f => { for (const dx of [-W, 0, W]) for (const dy of [-H, 0, H]) f(dx, dy); };
    g.fillStyle = base; g.fillRect(0, 0, W, H);
    const rows = 4, edges = [];
    if (joints) for (let j = 0; j < rows; j++) {
      const ws = Array.from({ length: 2 + Math.floor(r() * 2) }, () => 0.6 + r()), sum = ws.reduce((a, b) => a + b, 0), off = r() * W;
      let x = off; const row = [];
      for (const w of ws) {
        const bw = w / sum * W, l = 84 + r() * 9, sat = 6 + r() * 12;
        g.fillStyle = `hsla(${36 + r() * 10}, ${sat}%, ${l}%, 0.6)`;
        wrap((dx, dy) => g.fillRect(x + dx, j * H / rows + dy, bw, H / rows));
        row.push(x % W); x += bw;
      }
      edges.push(row);
    }
    for (let i = 0; i < 160; i++) {
      const x = r() * W, y = r() * H, rad = 12 + r() * 70, a = r() * 0.07, warm = r() < 0.5;
      wrap((dx, dy) => {
        const gr = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, rad);
        gr.addColorStop(0, warm ? `rgba(255,248,236,${a})` : `rgba(140,128,110,${a})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr; g.fillRect(x + dx - rad, y + dy - rad, rad * 2, rad * 2);
      });
    }
    for (let i = 0; i < 16; i++) {
      let x = r() * W, y = r() * H, a = vertical ? Math.PI / 2 + (r() - 0.5) * 0.6 : r() * Math.PI * 2;
      const pts = [[x, y]];
      for (let j = 0; j < 46; j++) { a += (r() - 0.5) * 0.55; x += Math.cos(a) * 8; y += Math.sin(a) * 8; pts.push([x, y]); }
      const al = 0.06 + r() * 0.16, lw = 0.5 + r() * 1.8;
      wrap((dx, dy) => {
        g.strokeStyle = `rgba(118,116,112,${al})`; g.lineWidth = lw;
        g.beginPath(); pts.forEach(([px, py], k) => k ? g.lineTo(px + dx, py + dy) : g.moveTo(px + dx, py + dy)); g.stroke();
      });
    }
    if (joints) {
      for (let j = 0; j < rows; j++) {
        const y = j * H / rows;
        g.fillStyle = 'rgba(150,136,114,0.55)'; g.fillRect(0, y, W, 2);
        g.fillStyle = 'rgba(255,255,255,0.45)'; g.fillRect(0, y + 2, W, 1.5);
        for (const x of edges[j]) wrap((dx, dy) => {
          g.fillStyle = 'rgba(150,136,114,0.55)'; g.fillRect(x + dx, y + dy, 2, H / rows);
          g.fillStyle = 'rgba(255,255,255,0.4)'; g.fillRect(x + dx + 2, y + dy, 1.5, H / rows);
        });
      }
    }
  });
}
const textTex = (w, h, bg, fg, lines, size, font = FONT) => canvasTex(w, h, (g, W, H) => {
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  lines.forEach((t, i) => { g.font = `${i ? size * 0.62 : size}px ${font}`; g.fillText(t, W / 2, H * (i + 0.5) / lines.length, W * 0.92); });
});
const tarpTex = () => canvasTex(512, 512, (g, W, H) => {
  g.fillStyle = C.tarp; g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(255,255,255,0.10)';
  for (let x = 0; x < W; x += 8) g.fillRect(x, 0, 2, H);
  for (let y = 0; y < H; y += 8) g.fillRect(0, y, W, 2);
  g.fillStyle = '#F4F1E6'; g.fillRect(0, H * 0.36, W, H * 0.2);
  g.fillStyle = '#C8102E'; g.fillRect(0, H * 0.36, W, 6); g.fillRect(0, H * 0.56 - 6, W, 6);
  g.fillStyle = '#2B2B2B'; g.font = `58px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('LAVORI IN CORSO', W / 2, H * 0.46, W * 0.9);
  g.fillStyle = 'rgba(0,0,0,0.18)'; for (let i = 0; i < 6; i++) g.fillRect(0, i * H / 6, W, 3);
});
const flagTex = () => canvasTex(192, 128, (g, W, H) => {
  g.fillStyle = C.red; g.fillRect(0, 0, W, H);
  g.fillStyle = '#fff';
  const cx = W / 2, cy = H / 2, a = 13, L = 40;
  g.fillRect(cx - a / 2, cy - L, a, 2 * L); g.fillRect(cx - L, cy - a / 2, 2 * L, a);
  for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
    const ex = cx + dx * L, ey = cy + dy * L;
    for (const s of [-1, 0, 1]) { g.beginPath(); g.arc(ex + (dy ? s * 8 : dx * 5), ey + (dx ? s * 8 : dy * 5), 5.5, 0, 7); g.fill(); }
  }
});
const duomoTex = () => canvasTex(512, 512, (g, W, H) => {
  const base = marbleTex(91, { joints: true }).image;
  g.drawImage(base, 0, 0, W, H);
  for (let y = 0; y < H; y += 64) { g.fillStyle = 'rgba(96,112,104,0.55)'; g.fillRect(0, y, W, 12); }
  g.strokeStyle = 'rgba(110,98,80,0.55)'; g.lineWidth = 7;
  for (const x of [W * 0.25, W * 0.75]) {
    g.beginPath(); g.moveTo(x - 80, H); g.lineTo(x - 80, H * 0.45); g.arc(x, H * 0.45, 80, Math.PI, 0); g.lineTo(x + 80, H); g.stroke();
    g.fillStyle = 'rgba(70,64,56,0.75)'; g.fillRect(x - 14, H * 0.5, 28, 70);
  }
});
const houseTex = () => canvasTex(256, 256, (g, W, H) => {
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  for (let j = 0; j < 3; j++) for (let i = 0; i < 2; i++) {
    const x = 40 + i * 120, y = 30 + j * 78;
    g.fillStyle = '#3C3A38'; g.fillRect(x + 12, y, 28, 44);
    g.fillStyle = '#4F7A4A'; g.fillRect(x, y, 12, 44); g.fillRect(x + 40, y, 12, 44);
    g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(x - 4, y + 46, 60, 5);
  }
  g.fillStyle = 'rgba(0,0,0,0.10)'; g.fillRect(0, 0, W, 8);
});
const stripeTex = (a, b, n = 8) => canvasTex(128, 32, (g, W, H) => { for (let i = 0; i < n; i++) { g.fillStyle = i % 2 ? b : a; g.fillRect(i * W / n, 0, W / n + 1, H); } });

// ---------- geometry ----------
const uvScale = (g, su, sv) => { const a = g.attributes.uv; for (let i = 0; i < a.count; i++) a.setXY(i, a.getX(i) * su, a.getY(i) * sv); return g; };
// wrap a piece drawn flat (x along the wall, y up, z outward) onto the cylinder of radius R, centred at angle phi
function bend(g, R, phi) {
  const p = g.attributes.position, n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const th = phi + p.getX(i) / R, r = R + p.getZ(i), s = Math.sin(th), c = Math.cos(th), nx = n.getX(i), nz = n.getZ(i);
    p.setXYZ(i, r * s, p.getY(i), r * c);
    n.setXYZ(i, nx * c + nz * s, n.getY(i), -nx * s + nz * c);
  }
  return g;
}
const V2 = (x, y) => new THREE.Vector2(x, y);
const line = (out, a, b, step = 0.12) => { const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step)); for (let i = 0; i < n; i++) out.push(V2(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n)); };
const loop = (corners, step) => { const out = []; corners.forEach((c, i) => line(out, c, corners[(i + 1) % corners.length], step)); return out; };
const arc = (out, cx, cy, r, a0, a1, n = 28) => { for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; out.push(V2(cx + r * Math.cos(a), cy + r * Math.sin(a))); } };
function bentShape(shape, R, depth, phi, y0, { uv = true } = {}) {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 28 });
  if (uv) uvScale(g, 1 / TILE, 1 / TILE);
  g.translate(0, y0, 0);
  return bend(g, R, phi);
}
const bentPlane = (w, h, R, phi, y0, segs = 24) => bend(new THREE.PlaneGeometry(w, h, segs, 1).translate(0, y0 + h / 2, 0), R, phi);
const halfAnnulus = (r0, r1, cy = 0) => { const pts = []; arc(pts, 0, cy, r1, 0, Math.PI); arc(pts, 0, cy, r0, Math.PI, 0); return new THREE.Shape(pts); };
const diamond = (cx, cy, hw, hh) => loop([[cx, cy - hh], [cx + hw, cy], [cx, cy + hh], [cx - hw, cy]], 0.1);
// an arched opening: jambs from sill to springing, a round head
const archPath = (ro, y0, ys) => { const pts = []; line(pts, [ro, y0], [ro, ys]); arc(pts, 0, ys, ro, 0, Math.PI); line(pts, [-ro, ys], [-ro, y0]); line(pts, [-ro, y0], [ro, y0]); return pts; };

export function build(scene) {
  const k = makeKit(scene, { sky: C.sky });
  const { B, root } = k;
  const rand = rng(1173);
  const tilt = new THREE.Group();
  tilt.rotation.z = -LEAN;
  root.add(tilt);
  const TB = new Batch(tilt);
  GEO.roof4 ??= new THREE.ConeGeometry(0.5, 1, 4).rotateY(Math.PI / 4).scale(Math.SQRT2, 1, Math.SQRT2);
  GEO.gable ??= new THREE.ExtrudeGeometry(new THREE.Shape([V2(-0.5, 0), V2(0.5, 0), V2(0, 1)]), { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5);
  GEO.capital ??= new THREE.LatheGeometry([[0, 0], [0.92, 0], [0.96, 0.07], [0.92, 0.12], [1.02, 0.3], [1.22, 0.6], [1.42, 0.86], [1.5, 1], [0, 1]].map(([x, y]) => V2(x, y)), 18);
  GEO.colbase ??= new THREE.LatheGeometry([[0, 0], [1.5, 0], [1.5, 0.22], [1.42, 0.3], [1.48, 0.42], [1.32, 0.56], [1.14, 0.62], [1.2, 0.74], [1.04, 0.86], [1.0, 1], [0, 1]].map(([x, y]) => V2(x, y)), 18);
  GEO.bellP ??= new THREE.LatheGeometry([[0, 1], [0.24, 1], [0.3, 0.97], [0.31, 0.86], [0.32, 0.6], [0.36, 0.36], [0.44, 0.16], [0.5, 0.04], [0.5, 0], [0.42, 0.02], [0.3, 0.2], [0, 0.22]].map(([x, y]) => V2(x, y)), 24);

  const wallTex = marbleTex(11), trimTex = marbleTex(23, { joints: false }), colTex = marbleTex(37, { joints: false, vertical: true });
  for (const t of [wallTex, trimTex, colTex]) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  colTex.repeat.set(1, 2);
  const mWall = toon('#fff', { map: wallTex }), mTrim = toon('#fff', { map: trimTex }), mInlay = toon(C.inlay), mDark = toon(C.dark);
  const mBronze = toon(C.bronze), mSteel = toon(C.steel), mWood = toon(C.wood);
  const parts = new Map();
  const put = (mat, g) => (parts.get(mat) ?? parts.set(mat, []).get(mat)).push(g.index ? g.toNonIndexed() : g);
  // one closed ring per profile segment, so every edge of a moulding stays crisp
  function ring(profile, mat, segs = 160) {
    for (let i = 0; i + 1 < profile.length; i++) {
      const [r1, y1] = profile[i], [r2, y2] = profile[i + 1];
      if (r1 < 1e-6 && r2 < 1e-6) continue;
      const g = new THREE.LatheGeometry([V2(r1, y1), V2(r2, y2)], segs);
      put(mat, uvScale(g, Math.max(1, Math.round(Math.PI * (r1 + r2) / TILE)), Math.hypot(r2 - r1, y2 - y1) / TILE));
    }
  }
  const wall = (R, y1, y2, mat = mWall) => {
    const g = new THREE.CylinderGeometry(R, R, y2 - y1, 160, 1, true).translate(0, (y1 + y2) / 2, 0);
    put(mat, uvScale(g, Math.round(2 * Math.PI * R / TILE), (y2 - y1) / TILE));
  };
  const onR = (phi, R) => [R * Math.sin(phi), R * Math.cos(phi)];
  const boxOn = (phi, R, y1, y2, tw, rd, col, batch = TB) => { const [x, z] = onR(phi, R); batch.add('box', x, (y1 + y2) / 2, z, tw, y2 - y1, rd, col, [0, phi, 0]); };
  const discOn = (phi, R, y, r, t, col) => { const [x, z] = onR(phi, R); TB.add('cyl', x, y, z, 2 * r, t, 2 * r, col, [Math.PI / 2, phi, 0, 'YXZ']); };
  const _q = new THREE.Quaternion(), _e = new THREE.Euler(), UP = new THREE.Vector3(0, 1, 0), V = (x, y, z) => new THREE.Vector3(x, y, z);
  const tube = (a, b, r, col, batch = TB) => {
    const d = V().subVectors(b, a), L = d.length();
    _e.setFromQuaternion(_q.setFromUnitVectors(UP, d.normalize()));
    batch.add('cyl', (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2, 2 * r, L, 2 * r, col, [_e.x, _e.y, _e.z]);
  };
  const cols = { shaft: [], cap: [], base: [] };
  function column(phi, R, y0, y1, r, { capH = 0.32, baseH = 0.18, abacus = 2.7, plinth = 3 } = {}) {
    const [x, z] = onR(phi, R);
    boxOn(phi, R, y0, y0 + baseH * 0.33, r * plinth, r * plinth, C.trim);
    cols.base.push([x, y0 + baseH * 0.33, z, r, baseH * 0.67]);
    cols.shaft.push([x, y0 + baseH, z, r, y1 - y0 - baseH - capH - 0.08]);
    cols.cap.push([x, y1 - capH - 0.08, z, r, capH]);
    boxOn(phi, R, y1 - 0.08, y1, r * abacus, r * abacus, C.trim);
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

  // =========================================================
  // PLINTH AND GROUND STOREY
  // =========================================================
  ring([[0, -1.6], [8.45, -1.6], [8.45, 0.3], [8.05, 0.3], [8.05, 0.6], [7.68, 0.6], [7.68, Y1], [0, Y1]], mTrim);
  ring([[RI, Y1], [7.52, Y1], [7.52, Y1 + 0.12], [7.44, Y1 + 0.2], [7.44, Y1 + 0.3], [R0 + 0.07, Y1 + 0.4], [RI, Y1 + 0.4], [RI, Y1]], mTrim);
  wall(R0, Y1 + 0.4, YG - 0.42);
  for (let i = 0; i < 90; i++) boxOn(i * 4 * D, R0 + 0.08, YG - 0.6, YG - 0.42, 0.14, 0.16, C.trim);
  ring([[RI, YG - 0.42], [7.5, YG - 0.42], [7.52, YG - 0.34], [7.62, YG - 0.24], [7.64, YG - 0.12], [7.6, YG], [RI, YG], [RI, YG - 0.42]], mTrim);
  const GC = 7.38, GR = 0.3, GSP = 8.45;
  for (let j = 0; j < 15; j++) column((12 + 24 * j) * D, GC, Y1 + 0.4, GSP, GR, { capH: 0.36, baseH: 0.42, abacus: 2.9, plinth: 2.7 });
  // blind arcade: archivolt, a marble lozenge in each lunette, a rosette in each spandrel
  for (let b = 0; b < 15; b++) {
    const phi = 24 * b * D;
    put(mTrim, bentShape(halfAnnulus(1.36, 1.53), R0, 0.13, phi, GSP));
    const fr = new THREE.Shape(diamond(0, 0.5, 0.56, 0.43)); fr.holes.push(new THREE.Path(diamond(0, 0.5, 0.44, 0.32)));
    put(mTrim, bentShape(fr, R0, 0.07, phi, GSP));
    put(mInlay, bentShape(new THREE.Shape(diamond(0, 0.5, 0.44, 0.32)), R0, 0.025, phi, GSP));
    const cphi = (12 + 24 * b) * D;
    discOn(cphi, R0 + 0.03, 9.95, 0.22, 0.06, C.greyGreen);
    discOn(cphi, R0 + 0.06, 9.95, 0.1, 0.04, C.trim);
  }
  // the door, bronze leaves under a lunette
  {
    const f = new THREE.Shape(loop([[-0.92, 0], [-0.92, 3.65], [0.92, 3.65], [0.92, 0], [0.72, 0], [0.72, 3.42], [-0.72, 3.42], [-0.72, 0]], 0.12));
    put(mTrim, bentShape(f, R0, 0.15, 0, Y1 + 0.4));
    put(mBronze, bentShape(new THREE.Shape(loop([[-0.72, 0], [0.72, 0], [0.72, 3.42], [-0.72, 3.42]], 0.12)), R0, 0.05, 0, Y1 + 0.4));
    for (let i = 0; i < 2; i++) for (let j = 0; j < 5; j++) for (const sx of [-1, 1]) {
      const s = sx * (0.18 + i * 0.3), y = Y1 + 0.75 + j * 0.62;
      boxOn(s / R0, R0 + 0.06, y, y + 0.42, 0.22, 0.06, C.bronzeDark);
    }
    for (const sx of [-1, 1]) discOn(sx * 0.12 / R0, R0 + 0.08, Y1 + 2.1, 0.06, 0.05, C.gold);
    put(mTrim, bentShape(halfAnnulus(0.72, 0.9), R0, 0.13, 0, Y1 + 4.05));
    const ty = new THREE.Shape(); { const pts = []; arc(pts, 0, 0, 0.72, 0, Math.PI); ty.setFromPoints(pts); }
    put(mInlay, bentShape(ty, R0, 0.04, 0, Y1 + 4.05));
    boxOn(0, R0 + 0.05, Y1 + 4.2, Y1 + 4.62, 0.07, 0.04, C.trim); boxOn(0, R0 + 0.05, Y1 + 4.38, Y1 + 4.45, 0.3, 0.04, C.trim);
  }
  // steel hoops from the stabilisation works, held off the wall on brackets
  for (const y of [2.9, 6.2]) {
    ring([[R0 + 0.42, y], [R0 + 0.48, y], [R0 + 0.48, y + 0.12], [R0 + 0.42, y + 0.12], [R0 + 0.42, y]], mSteel);
    for (let b = 0; b < 15; b++) boxOn(24 * b * D, R0 + 0.21, y + 0.01, y + 0.11, 0.1, 0.42, C.steel);
    for (let j = 0; j < 15; j++) boxOn((12 + 24 * j) * D, R0 + 0.45, y - 0.03, y + 0.15, 0.16, 0.06, '#4A5058');
  }
  // ground-storey holds, the front half
  k.ledge(-16, 16, 0, 8.95, 'stone', { cp: 0 });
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
  const skipCol = new Set(['1:1', '1:2']), noHold = new Set(['1:-2', '1:-3', '1:-4', '3:0', '3:-1']);
  for (let i = 0; i < 6; i++) {
    const yb = gb(i), ys = yb + 4.35, yc = yb + 5.5;
    ring([[6.62, yb], [7.24, yb], [7.24, yb + 0.18], [6.62, yb + 0.18], [6.62, yb]], mTrim);
    for (let c = 0; c < 30; c++) {
      const cc = c > 14 ? c - 30 : c;
      if (skipCol.has(`${i}:${cc}`)) continue;
      column(colPhi(cc), RC, yb + 0.18, ys, 0.17);
    }
    for (let b = 0; b < 30; b++) {
      const sh = new THREE.Shape((() => { const pts = []; const w = RS * 12 * D / 2, ra = ROPEN * RS / RO; line(pts, [w, 0], [w, 1.15]); line(pts, [w, 1.15], [-w, 1.15]); line(pts, [-w, 1.15], [-w, 0]); line(pts, [-w, 0], [-ra, 0]); arc(pts, 0, 0, ra, Math.PI, 0); line(pts, [ra, 0], [w, 0]); return pts; })());
      put(mWall, bentShape(sh, RS, RO - RS, 12 * b * D, ys));
      put(mTrim, bentShape(halfAnnulus(ROPEN, ROPEN + 0.1), RO, 0.05, 12 * b * D, ys));
      discOn(colPhi(b), RO + 0.01, ys + 0.8, 0.13, 0.05, C.greyGreen);
      discOn(colPhi(b), RO + 0.03, ys + 0.8, 0.06, 0.04, C.trim);
    }
    ring([[RI, yc], [7.27, yc], [7.27, yc + 0.08], [7.36, yc + 0.16], [7.36, yc + 0.26], [7.52, yc + 0.34], [7.52, yc + 0.5], [RI, yc + 0.5], [RI, yc]], mTrim);
    wall(RI, yb, yc);
    {
      const sh = new THREE.Shape(archPath(0.45, 0, 1.9));
      put(mDark, bentShape(sh, RI, 0.015, 0, yb, { uv: false }));
      for (const a of [-36, 36]) put(mDark, bentShape(new THREE.Shape(archPath(0.22, 0, 0.7)), RI, 0.015, a * D, yb + 2.3, { uv: false }));
    }
    // holds across the front
    ledgeS(-6.2, 6.2, yb + 0.18, 7.24, 'stone', i % 2 === 0 ? { cp: i / 2 + 1 } : undefined);
    for (const cc of front) {
      if (skipCol.has(`${i}:${cc}`)) continue;
      const phi = colPhi(cc);
      if (!noHold.has(`${i}:${cc}`)) vertical(phi, RC + 0.17, yb + 0.42, ys - 0.4);
      const [x, z] = onR(phi, RC + 0.23);
      H(x - 0.23, ys, x + 0.23, ys, z);
    }
    for (const b of [-4, -3, -2, -1, 0, 1, 2, 3, 4]) arcS(RO * 12 * b * D, ys, ROPEN + 0.05, RO + 0.05);
    ledgeS(-6.2, 6.2, yc + 0.06, 7.22);
    if (i !== 2) ledgeS(-6.4, 6.4, yc + 0.5, 7.52); else { ledgeS(-6.4, -2.4, yc + 0.5, 7.52); ledgeS(2.4, 6.4, yc + 0.5, 7.52); }
    SOL(-7, 7, yb, ys, RC + 0.17); SOL(-7, 7, ys, yc, RO + 0.05); SOL(-7, 7, yc, yb + HG, 7.52);
  }

  // ---------- loggia II: restoration — scaffold and netting on the left, two columns out on the right ----------
  const loose = [];
  {
    const yb = gb(1), RSC = 7.95, ph = [-44, -31, -18].map(a => a * D);
    const tarp = toon('#fff', { map: tarpTex() });
    const tg = bentPlane(7.38 * 34 * D, 4.25, 7.36, -30 * D, yb + 0.2);
    put(tarp, tg);
    const at = (phi, y) => { const [x, z] = onR(phi, RSC); return V(x, y, z); };
    for (const p of ph) {
      tube(at(p, yb + 0.02), at(p, yb + 6.3), 0.05, C.galv);
      const [x0, z0] = onR(p, 7.3); tube(V(x0, yb + 0.06, z0), at(p, yb + 0.06), 0.045, C.galv);
      vertical(p, RSC + 0.05, yb + 0.1, yb + 6.25, 'metal');
    }
    for (let j = 0; j + 1 < ph.length; j++) {
      const a = ph[j], b = ph[j + 1], m = (a + b) / 2, chord = 2 * RSC * Math.sin((b - a) / 2);
      for (const y of [0.9, 2.6, 4.3, 5.95]) { tube(at(a, yb + y), at(b, yb + y), 0.04, C.galv); const A = at(a, yb + y), Bv = at(b, yb + y); H(A.x, A.y, Bv.x, Bv.y, A.z + 0.04, Bv.z + 0.04, 'metal'); }
      tube(at(a, yb + 0.9), at(b, yb + 4.3), 0.035, C.galv);
      { const A = at(a, yb + 0.9), Bv = at(b, yb + 4.3); H(A.x, A.y, Bv.x, Bv.y, A.z + 0.04, Bv.z + 0.04, 'metal'); }
      for (const y of [2.64, 5.99]) {
        const [x, z] = onR(m, RSC - 0.05);
        if (j === 1 && y < 3) {
          const plank = k.mesh(GEO.box, mWood, tilt);
          plank.scale.set(chord, 0.06, 0.5); plank.position.set(x, yb + y + 0.03, z); plank.rotation.y = m;
          const [fx, fz] = onR(m, RSC + 0.2);
          const h = k.hold(...P(fx - chord * 0.4 * Math.cos(m), yb + y + 0.06), ...P(fx + chord * 0.4 * Math.cos(m), yb + y + 0.06), fz, 'wood', { kind: 'loose' });
          k.looseMesh(h, plank); loose.push(h);
        } else {
          TB.add('box', x, yb + y + 0.03, z, chord, 0.06, 0.5, C.wood, [0, m, 0]);
          const [ex, ez] = onR(m, RSC + 0.2);
          H(ex - chord * 0.4 * Math.cos(m), yb + y + 0.06, ex + chord * 0.4 * Math.cos(m), yb + y + 0.06, ez, ez, 'wood');
        }
      }
    }
    // the gap on the right: stumps, and timber props set back under the arches
    for (const cc of [1, 2]) {
      const phi = colPhi(cc), [x, z] = onR(phi, RC);
      boxOn(phi, RC, yb + 0.18, yb + 0.24, 0.51, 0.51, C.trim);
      TB.add('cyl', x, yb + 0.45, z, 0.34, 0.42, 0.34, C.trim);
      TB.add('dodo', x + 0.15, yb + 0.3, z + 0.18, 0.22, 0.16, 0.2, C.trim);
      boxOn(phi, RC - 0.35, yb + 0.18, yb + 4.35, 0.18, 0.18, C.woodDark);
      boxOn(phi, RC - 0.35, yb + 4.2, yb + 4.35, 0.6, 0.22, C.woodDark);
    }
  }
  // ---------- loggia III: the cornice is coming apart — loose blocks on top, chips falling ----------
  {
    const yb = gb(2), yt = yb + HG;
    for (const s of [-1.8, -0.6, 0.6, 1.8]) {
      const phi = s / 7.3, [x, z] = onR(phi, 7.28);
      const blk = k.mesh(GEO.box, mTrim, tilt);
      blk.scale.set(1.15, 0.26, 0.42); blk.position.set(x, yt + 0.13, z + (rand() - 0.5) * 0.06); blk.rotation.y = phi + (rand() - 0.5) * 0.07;
      const [fx, fz] = onR(phi, 7.5);
      const h = k.hold(...P(fx - 0.45, yt + 0.26), ...P(fx + 0.45, yt + 0.26), fz, 'stone', { kind: 'loose' });
      k.looseMesh(h, blk); loose.push(h);
    }
    const sign = toon('#fff', { map: textTex(512, 256, '#F7D23E', '#1C1C1C', ['ATTENZIONE', 'CADUTA CALCINACCI'], 70) });
    const [x, z] = onR(colPhi(-1), RC + 0.19);
    const m = k.mesh(new THREE.PlaneGeometry(0.62, 0.31), sign, tilt);
    m.position.set(x, yb + 2.1, z); m.rotation.y = colPhi(-1);
    for (const cc of [-3]) { const [cx, cz] = onR(colPhi(cc), RC); TB.add('dodo', cx + 0.1, yb + 0.3, cz + 0.25, 0.26, 0.18, 0.24, C.trim); }
  }
  // ---------- loggia IV: two cracked columns wrapped and propped with a timber frame ----------
  {
    const yb = gb(3), z = 7.55;
    for (const cc of [0, -1]) { const phi = colPhi(cc); for (let y = yb + 0.8; y < yb + 3.9; y += 0.7) { const [x, zz] = onR(phi, RC); TB.add('cyl', x, y, zz, 0.38, 0.08, 0.38, C.steel); } }
    const wood = (x1, y1, x2, y2, t = 0.14) => { tube(V(x1, y1, z), V(x2, y2, z), t / 2, C.wood); H(x1, y1, x2, y2, z + t / 2, z + t / 2, 'wood'); };
    for (const x of [-0.62, 0.62]) wood(x, yb + 0.2, x, yb + 5.2, 0.16);
    for (const y of [1.4, 2.9, 4.4]) wood(-0.7, yb + y, 0.7, yb + y);
    wood(-0.62, yb + 1.4, 0.62, yb + 2.9, 0.1); wood(0.62, yb + 2.9, -0.62, yb + 4.4, 0.1);
    TB.add('box', 0, yb + 5.25, z - 0.05, 1.5, 0.16, 0.24, C.woodDark);
    for (const x of [-0.62, 0.62]) TB.add('box', x, yb + 0.25, z, 0.3, 0.1, 0.3, C.woodDark);
  }
  // ---------- loggia V: a torn banner flaps in the gusts ----------
  const banner = new THREE.Group();
  {
    const yb = gb(4), [x, z] = onR(colPhi(1), RC + 0.2);
    banner.position.set(x, yb + 3.3, z); tilt.add(banner);
    const m = k.mesh(new THREE.PlaneGeometry(1.1, 0.5, 6, 1).translate(0.55, 0, 0), toon('#fff', { map: stripeTex('#C8102E', '#FFFFFF', 6), side: THREE.DoubleSide }), banner);
    m.castShadow = false;
  }

  // =========================================================
  // TERRACE, BELFRY, SUMMIT
  // =========================================================
  for (let i = 0; i < 90; i++) { const [x, z] = onR(i * 4 * D, 7.15); TB.add('cyl', x, YT + 0.5, z, 0.05, 1.0, 0.05, C.steel); }
  for (const y of [YT + 0.5, YT + 0.95]) ring([[7.11, y], [7.19, y], [7.19, y + 0.05], [7.11, y + 0.05], [7.11, y]], mSteel);
  ring([[0, YT - 0.2], [6.3, YT - 0.2], [6.3, YT + 0.35], [5.65, YT + 0.35], [5.65, YT + 0.7], [5.05, YT + 0.7], [5.05, YB0], [0, YB0]], mTrim);
  const BW = RBI * 30 * D, BRO = 0.99 * RBI / RB, BH = YB1 - YB0, BSILL = 0.9, BSPR = 4.15;
  for (let b = 0; b < 12; b++) {
    const phi = 30 * b * D;
    const sh = new THREE.Shape(loop([[-BW / 2, 0], [BW / 2, 0], [BW / 2, BH], [-BW / 2, BH]], 0.15));
    sh.holes.push(new THREE.Path(archPath(BRO, BSILL, BSPR)));
    put(mWall, bentShape(sh, RBI, RB - RBI, phi, YB0));
    put(mTrim, bentShape(halfAnnulus(0.99, 1.11), RB, 0.06, phi, YB0 + BSPR));
    put(mTrim, bentShape(new THREE.Shape(loop([[-1.05, 0], [1.05, 0], [1.05, 0.08], [-1.05, 0.08]], 0.12)), RB, 0.1, phi, YB0 + BSILL - 0.08));
    boxOn(phi + 15 * D, RB + 0.05, YB0, YB1, 0.42, 0.12, C.trim);
    for (const s of [-1, 1]) boxOn(phi + s * 1.04 / RB, RB + 0.03, YB0 + BSPR - 0.12, YB0 + BSPR, 0.2, 0.08, C.trim);
    const lz = new THREE.Shape(diamond(0, 0, 0.2, 0.15));
    put(mInlay, bentShape(lz, RB, 0.03, phi + 15 * D, YB0 + BSPR + 0.95));
  }
  for (const a of [0, 90]) { const r = a * D; TB.add('box', 0, YB0 + 4.45, 0, 8.6 * Math.abs(Math.sin(r)) + 0.3, 0.3, 8.6 * Math.abs(Math.cos(r)) + 0.3, C.woodDark); }
  ring([[0, YB1], [RB + 0.07, YB1], [RB + 0.1, YB1 + 0.1], [RB + 0.24, YB1 + 0.22], [RB + 0.27, YB2], [0, YB2]], mTrim);
  for (let i = 0; i < 48; i++) { const [x, z] = onR(i * 7.5 * D, RB); TB.add('cyl', x, YB2 + 0.48, z, 0.05, 0.96, 0.05, C.steel); }
  for (const y of [YB2 + 0.5, YB2 + 0.92]) ring([[RB - 0.04, y], [RB + 0.04, y], [RB + 0.04, y + 0.05], [RB - 0.04, y + 0.05], [RB - 0.04, y]], mSteel);
  TB.add('cyl', 0, YB2 + 2.2, 0, 0.12, 4.4, 0.12, '#E8E4DA');
  TB.add('sph', 0, YB2 + 4.45, 0, 0.22, 0.22, 0.22, C.gold);
  const flag = k.mesh(new THREE.PlaneGeometry(1.5, 1.0, 8, 1).translate(0.75, 0, 0), toon('#fff', { map: flagTex(), side: THREE.DoubleSide }), tilt);
  flag.position.set(0.06, YB2 + 3.75, 0);
  // the side bells hang plumb in their openings
  const sideBells = [];
  for (const a of [-60, 60, 180]) {
    const g = new THREE.Group(), [x, z] = onR(a * D, 3.7);
    g.position.set(x, YB0 + 4.3, z); g.rotation.z = LEAN; tilt.add(g);
    const bm = k.mesh(GEO.bellP, mBronze, g); bm.scale.set(1.15, 1.05, 1.15); bm.position.y = -1.1;
    const yk = k.mesh(GEO.box, toon(C.woodDark), g); yk.scale.set(1.2, 0.18, 0.24); yk.position.y = 0;
    sideBells.push({ g, ph: a });
  }
  // belfry and terrace holds
  ledgeS(-6, 6, YT + 0.52, 7.19, 'metal'); ledgeS(-6, 6, YT + 0.97, 7.19, 'metal', { cp: 4 });
  ledgeS(-5, 5, YT + 0.35, 6.3); ledgeS(-4.6, 4.6, YT + 0.7, 5.65); ledgeS(-4.2, 4.2, YB0, 5.05);
  for (const b of [-1, 0, 1]) {
    const sc = RB * 30 * b * D;
    ledgeS(sc - 1.05, sc + 1.05, YB0 + BSILL, RB + 0.1);
    for (const sx of [-1, 1]) { const ph2 = (sc + sx * 1.0) / RB; vertical(ph2, RB + 0.02, YB0 + BSILL + 0.05, YB0 + BSPR); }
    arcS(sc, YB0 + BSPR, 1.05, RB + 0.06);
  }
  for (const a of [-45, -15, 15, 45]) vertical(a * D, RB + 0.17, YB0 + 0.05, YB1 - 0.05);
  ledgeS(-4, 4, YB1 + 0.1, RB + 0.1); ledgeS(-4, 4, YB2, RB + 0.27); ledgeS(-4, 4, YB2 + 0.52, RB + 0.04, 'metal');
  const [fa, fb] = [P(-0.9, TOP), P(0.9, TOP)];
  const finish = k.hold(fa[0], fa[1], fb[0], fb[1], RB + 0.04, 'metal', { kind: 'finish' });
  SOL(-6, 6, YT, YT + 0.35, 6.3); SOL(-5.5, 5.5, YT + 0.35, YT + 0.7, 5.65); SOL(-5, 5, YT + 0.7, YB0, 5.05);
  SOL(-4.5, 4.5, YB0, YB1, RB + 0.17); SOL(-4.5, 4.5, YB1, YB2, RB + 0.27); SOL(-4.5, 4.5, YB2, YB2 + 1, RB + 0.05);

  // ---------- movers: L'Assunta swings in the front opening, a painters' cradle hangs off the terrace ----------
  const [bpx, bpy] = P(0, YB0 + 4.15);
  const bellMv = k.mover(bpx, bpy, bellAng);
  {
    const z = 3.0;
    bellMv.batch.add('bellP', bpx, bpy - 1.45, z, 1.45, 1.4, 1.45, C.bronze);
    bellMv.batch.add('box', bpx, bpy, z, 1.5, 0.3, 0.3, C.woodDark);
    bellMv.batch.add('cyl', bpx, bpy - 0.95, z, 0.08, 0.9, 0.08, C.bronzeDark);
    bellMv.batch.add('sph', bpx, bpy - 1.45, z, 0.26, 0.3, 0.26, C.bronzeDark);
    bellMv.batch.add('tor', bpx, bpy - 1.34, z, 1.42, 1.42, 1.42, C.bronzeDark, [Math.PI / 2, 0, 0]);
  }
  {
    const yb = gb(5);
    const [dx0, dz0] = [0, 7.15];
    const davA = V(dx0, YT + 0.05, dz0), davB = V(dx0, YT + 1.8, dz0), davC = V(dx0, YT + 1.8, 8.25);
    tube(davA, davB, 0.07, C.steel); tube(davB, davC, 0.06, C.steel);
    TB.add('tor', dx0, YT + 1.72, 8.25, 0.24, 0.24, 0.24, C.steel, [0, Math.PI / 2, 0]);
    const [px, py] = P(dx0, YT + 1.72);
    const cr = k.mover(px, py, t => 0.26 * Math.sin(t * 0.55));
    const cy = py - 4.7, z = 8.25 - 0.45, w = 1.7, mb = cr.batch;
    mb.add('box', px, cy, z, w, 0.1, 0.6, C.galv);
    mb.add('box', px, cy + 0.98, z + 0.28, w, 0.06, 0.06, C.galv);
    mb.add('box', px, cy + 0.5, z + 0.28, w, 0.05, 0.05, C.galv);
    for (const sx of [-1, 1]) {
      mb.add('box', px + sx * w / 2, cy + 0.5, z, 0.06, 1.0, 0.6, C.galv);
      const a = V(px + sx * (w / 2 - 0.05), cy + 1.0, z), b = V(px, py, 8.25);
      tube(a, b, 0.02, '#D9CFA8', mb);
    }
    mb.add('box', px, cy + 0.25, z + 0.29, w - 0.1, 0.4, 0.02, '#E8372B');
    k.hold(px - w / 2 + 0.1, cy + 1.0, px + w / 2 - 0.1, cy + 1.0, z + 0.32, 'metal', { mover: cr });
    k.hold(px - w / 2 + 0.1, cy + 0.52, px + w / 2 - 0.1, cy + 0.52, z + 0.31, 'metal', { mover: cr });
    void yb;
  }

  // ---------- build the tower ----------
  for (const [mat, list] of parts) {
    const m = k.mesh(mergeGeos(list), mat, tilt);
    m.castShadow = m.receiveShadow = true;
  }
  {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = V(), s = V();
    const inst = (geo, mat, list, f) => { const im = new THREE.InstancedMesh(geo, mat, list.length); list.forEach((it, i) => im.setMatrixAt(i, m4.compose(p.set(...f(it).p), q, s.set(...f(it).s)))); im.castShadow = im.receiveShadow = true; tilt.add(im); };
    const shaftGeo = new THREE.CylinderGeometry(0.88, 1, 1, 20);
    inst(shaftGeo, toon('#fff', { map: colTex }), cols.shaft, ([x, y, z, r, h]) => ({ p: [x, y + h / 2, z], s: [r, h, r] }));
    inst(GEO.capital, mTrim, cols.cap, ([x, y, z, r, h]) => ({ p: [x, y, z], s: [r, h, r] }));
    inst(GEO.colbase, mTrim, cols.base, ([x, y, z, r, h]) => ({ p: [x, y, z], s: [r, h, r] }));
  }

  // =========================================================
  // PIAZZA DEI MIRACOLI
  // =========================================================
  const sky = new THREE.Color(C.sky), tc = new THREE.Color();
  const far = (hex, z) => tc.set(hex).lerp(sky, THREE.MathUtils.clamp((-z - 60) / 320, 0, 0.62)).getHex();
  const bb = (x1, x2, y1, y2, z1, z2, c, rot) => B.add('box', (x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2, x2 - x1, y2 - y1, z2 - z1, c, rot);
  const texBox = (x1, x2, y1, y2, z1, z2, tex, col = '#fff', tile = 14) => {
    const t = tex.clone(); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(Math.max(1, Math.round((x2 - x1 + z2 - z1) / tile)), Math.max(1, Math.round((y2 - y1) / tile))); t.needsUpdate = true;
    const m = k.mesh(GEO.box, toon(col, { map: t }));
    m.scale.set(x2 - x1, y2 - y1, z2 - z1); m.position.set((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2);
    return m;
  };
  // lawn and marble walks
  bb(-340, 340, -0.6, 0, -440, 90, C.lawn);
  {
    const g = new THREE.LatheGeometry([V2(8.3, 0.035), V2(13.5, 0.035)], 96);
    k.mesh(g, toon(C.paving)).receiveShadow = true;
    k.mesh(new THREE.LatheGeometry([V2(13.5, 0.035), V2(13.65, 0.08), V2(13.8, 0.0)], 96), toon(C.kerb));
  }
  bb(-3.2, 3.2, -0.05, 0.035, 13.4, 90, C.paving);
  bb(-60, -13.2, -0.05, 0.035, -4, 2.5, C.paving);
  bb(-140, 80, -0.05, 0.035, -28, -24, C.paving);
  for (const z of [16, 26, 36, 46]) for (const sx of [-1, 1]) {
    bb(sx * 4.1 - 0.9, sx * 4.1 + 0.9, 0, 0.45, z - 0.25, z + 0.25, '#D9CFBA');
    bb(sx * 4.1 - 0.9, sx * 4.1 + 0.9, 0.45, 0.55, z - 0.35, z + 0.35, C.woodDark);
    B.add('cyl', sx * 4.6, 1.8, z + 5, 0.12, 3.6, 0.12, '#2E3B33');
    B.add('sph', sx * 4.6, 3.75, z + 5, 0.42, 0.5, 0.42, '#FFF1C9');
    B.add('cone', sx * 4.6, 4.08, z + 5, 0.5, 0.25, 0.5, '#2E3B33');
  }
  // the lead counterweight on the north side and the cables of the stabilisation
  for (let a = -132; a <= -48; a += 6) {
    const r = a * D, x = Math.sin(r) * 9.6, z = Math.cos(r) * 9.6;
    B.add('box', x, 0.35, z, 1.15, 0.7, 1.4, C.concrete, [0, r, 0]);
    for (let l = 0; l < 3; l++) for (let m = 0; m < 2; m++) B.add('box', x + Math.cos(r) * (m - 0.5) * 0.5, 0.78 + l * 0.17, z - Math.sin(r) * (m - 0.5) * 0.5, 0.42, 0.15, 1.1, C.ingot, [0, r, 0]);
  }
  {
    const [sx, sy] = P(-5.9, gb(3) + 5.8);
    for (const zz of [2.5, -2.5]) {
      const a = V(sx, sy, zz + Math.sign(zz) * 0.2), b = V(-34, 0.6, zz * 4);
      tube(a, b, 0.045, '#3E444B', B);
      bb(b.x - 1.2, b.x + 1.2, 0, 1.2, b.z - 1.2, b.z + 1.2, C.concrete);
    }
  }
  // the cathedral: striped marble, a long nave, the transept and the oval dome, the apse turned to the tower
  const dt = duomoTex();
  texBox(-80, -26, 0, 12, -54, -30, dt);
  texBox(-80, -26, 12, 22, -47, -37, dt);
  texBox(-44, -32, 0, 20, -70, -14, dt);
  B.add('gable', -53, 22, -42, 10.4, 3.6, 54.4, C.lead, [0, Math.PI / 2, 0]);
  B.add('gable', -38, 20, -42, 12.4, 3.4, 56.4, C.lead);
  for (const sz of [-1, 1]) B.add('box', -53, 12.9, -42 + sz * 8.6, 54.2, 0.35, 7.2, C.lead, [sz * 0.32, 0, 0]);
  B.add('cyl', -26, 7, -42, 13, 14, 13, C.marble);
  B.add('sph', -26, 14, -42, 13, 7, 13, C.lead);
  B.add('cyl', -38, 23, -42, 11, 4.5, 11, C.marble);
  B.add('sph', -38, 25.4, -42, 11.4, 10, 9, C.lead);
  B.add('cyl', -38, 30.6, -42, 1.6, 1.6, 1.6, C.marble);
  B.add('sph', -38, 31.8, -42, 0.9, 0.9, 0.9, C.gold);
  for (let x = -78; x <= -28; x += 4.5) B.add('box', x, 21.7, -36.8, 0.5, 0.5, 0.5, C.marble);
  // the baptistery
  {
    const g = new THREE.Group(); g.position.set(-112, 0, -36); root.add(g);
    const bt = dt.clone(); bt.wrapS = bt.wrapT = THREE.RepeatWrapping; bt.repeat.set(10, 2); bt.needsUpdate = true;
    k.mesh(new THREE.CylinderGeometry(10, 10, 12, 64).translate(0, 6, 0), toon('#fff', { map: bt }), g);
    k.mesh(new THREE.CylinderGeometry(9.4, 9.8, 6, 64).translate(0, 15, 0), toon(C.marble), g);
    for (let i = 0; i < 20; i++) { const a = i / 20 * Math.PI * 2; const m = k.mesh(GEO.roof4, toon(C.marble), g); m.scale.set(1.6, 1.8, 0.6); m.position.set(Math.sin(a) * 9.7, 18.9, Math.cos(a) * 9.7); m.rotation.y = a; }
    k.mesh(new THREE.LatheGeometry([[9.2, 18], [8.8, 19], [6.5, 24], [3.8, 28.5], [0, 29]].map(([x, y]) => V2(x, y)), 64), toon(C.lead), g);
    k.mesh(new THREE.SphereGeometry(3.4, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 28, 0), toon(C.roof), g);
    k.mesh(new THREE.CylinderGeometry(0.6, 0.8, 2.4, 12).translate(0, 32.4, 0), toon(C.marble), g);
    k.mesh(new THREE.SphereGeometry(0.6, 12, 8).translate(0, 34, 0), toon(C.gold), g);
  }
  // the camposanto's long wall and the city walls beyond
  texBox(-100, -6, 0, 9, -66, -58, dt);
  B.add('gable', -53, 9, -62, 8.4, 2.6, 94.4, C.lead, [0, Math.PI / 2, 0]);
  B.add('cyl', -53, 12, -62, 3, 1.4, 3, C.lead); B.add('sph', -53, 13, -62, 3, 2.2, 3, C.lead);
  bb(-220, 220, 0, 10, -92, -88, far(C.brick, -90));
  for (let x = -219; x <= 219; x += 2.6) bb(x - 0.6, x + 0.6, 10, 11.2, -91.6, -88.4, far(C.brick, -90));
  for (const x of [-150, -84, -20, 44, 112, 180]) {
    bb(x - 3.4, x + 3.4, 0, 15, -94, -86, far('#A9794F', -90));
    for (let i = -1; i <= 1; i++) bb(x + i * 2.4 - 0.6, x + i * 2.4 + 0.6, 15, 16.3, -86.4, -85.8, far('#A9794F', -90));
  }
  bb(-25, -15, 0, 7, -86.2, -85.9, '#4A3A2E');
  // Pisa beyond the walls: ochre and rose houses, terracotta roofs, bell towers, then the hills
  {
    const pr = rng(53), list = [];
    const pick = a => a[Math.floor(pr() * a.length)];
    for (let z = -102; z >= -250; z -= 12) for (let x = -240; x <= 240; x += 11) {
      if (pr() < 0.1) continue;
      const w = 7 + pr() * 4, d = 8 + pr() * 3, h = 7 + pr() * 9, bx = x + (pr() - 0.5) * 3, bz = z + (pr() - 0.5) * 3;
      list.push([bx, h, bz, w, d, far(pick(['#E8C38A', '#E2A877', '#EFD7A8', '#D9906C', '#F1E2C2', '#E6B98F', '#CFA27A']), bz)]);
      B.add('roof4', bx, h + 1.1, bz, w, 2.2, d, far(pick([C.roof, '#C46A3F', '#A9532F', '#BF7449']), bz));
      if (pr() < 0.05) { B.add('box', bx, h + 6, bz, 2.6, 12, 2.6, far('#D9C6A2', bz)); B.add('roof4', bx, h + 13, bz, 2.8, 2.4, 2.8, far(C.roof, bz)); }
    }
    const ht = houseTex(); ht.wrapS = ht.wrapT = THREE.RepeatWrapping; ht.repeat.set(2, 2);
    const im = new THREE.InstancedMesh(GEO.box, toon('#fff', { map: ht }), list.length), m4 = new THREE.Matrix4(), c = new THREE.Color();
    list.forEach(([x, h, z, w, d, col], i) => { im.setMatrixAt(i, m4.makeScale(w, h, d).setPosition(x, h / 2, z)); im.setColorAt(i, c.setHex(col)); });
    root.add(im);
    for (let i = 0; i < 12; i++) { const x = -360 + i * 70 + pr() * 30; B.add('sph', x, -8, -400 - pr() * 30, 120 + pr() * 60, 34 + pr() * 26, 50, far(pick(['#86A889', '#93B293', '#7E9F82']), -400)); }
    for (let i = 0; i < 40; i++) { const x = -300 + pr() * 600, z = -330 - pr() * 40; B.add('cone8', x, 7 + pr() * 6, z, 2.4, 10, 2.4, far(C.cypress, z)); }
  }
  // cypresses and umbrella pines round the lawn; the museum and houses to the right
  {
    const pr = rng(7);
    const cypress = (x, z, h = 9) => { B.add('cyl', x, 0.6, z, 0.3, 1.2, 0.3, C.bark); B.add('cone8', x, h / 2 + 0.9, z, 1.6, h, 1.6, far(C.cypress, z)); B.add('sph', x, 2.2, z, 1.6, 3.2, 1.6, far(C.cypress, z)); };
    const pine = (x, z, h = 7) => { B.add('cyl', x, h / 2, z, 0.45, h, 0.45, C.bark, [0, 0, (pr() - 0.5) * 0.2]); B.add('sph', x, h + 0.6, z, 8, 2.6, 7, far(C.pine, z)); B.add('sph', x + 1.5, h + 1.3, z - 0.5, 5, 1.8, 4.5, far('#5A8F48', z)); };
    for (let x = -130; x <= 70; x += 9) cypress(x + pr() * 2, -74 - pr() * 3, 8 + pr() * 4);
    for (const [x, z] of [[24, -12], [36, -26], [-18, 22], [28, 20], [44, 4], [-62, 12], [-88, 8], [58, -40]]) pine(x, z, 6 + pr() * 3);
    for (const x of [-22, -16, 16, 22]) for (let z = 52; z <= 82; z += 8) cypress(x, z, 7);
    texBox(30, 74, 0, 12, -60, -44, houseTex(), '#E2B98A', 8);
    B.add('roof4', 52, 13.2, -52, 44, 2.4, 16, C.roof);
    for (let x = 32; x <= 72; x += 4) bb(x - 0.3, x + 0.3, 0, 4.2, -43.8, -43.4, '#EFE6D2');
  }
  // souvenir stalls along the walk, each with a counter of little leaning towers; the ticket kiosk
  {
    const pr = rng(3);
    for (const [sx, cols] of [[1, ['#E8372B', '#FFFFFF']], [-1, ['#2B4FD8', '#FFFFFF']]]) for (let i = 0; i < 3; i++) {
      const x = sx * (9 + i * 4.2), z = 24 + i * 0.4;
      bb(x - 1.6, x + 1.6, 0, 1.05, z - 0.7, z + 0.7, '#EADBC0');
      for (const ex of [-1.5, 1.5]) B.add('cyl', x + ex, 1.6, z + 0.8, 0.08, 3.2, 0.08, '#E4E4E4');
      const aw = k.mesh(GEO.box, toon('#fff', { map: stripeTex(cols[0], cols[1], 10) }));
      aw.scale.set(3.6, 0.08, 2.0); aw.position.set(x, 3.05, z + 0.4); aw.rotation.x = 0.28;
      for (let j = 0; j < 14; j++) B.add('cyl', x - 1.3 + (j % 7) * 0.42, 1.25, z - 0.3 + Math.floor(j / 7) * 0.5, 0.12, 0.4, 0.12, '#F4EFE4', [0, 0, -0.07 * 4]);
      for (let j = 0; j < 5; j++) bb(x + 1.0 + (j % 2) * 0.12, x + 1.1 + (j % 2) * 0.12, 1.1 + j * 0.25, 1.3 + j * 0.25, z + 0.5, z + 0.52, ['#4DA3E0', '#F2C84B', '#E86A5A', '#6BBF6A'][Math.floor(pr() * 4)]);
    }
    bb(-15.2, -12.4, 0, 2.6, 6.2, 8.4, '#36594A');
    B.add('roof4', -13.8, 3.0, 7.3, 3.4, 0.8, 2.8, C.roof);
    const s = k.mesh(new THREE.PlaneGeometry(2.2, 0.5), toon('#fff', { map: textTex(512, 120, '#36594A', C.gold, ['BIGLIETTI'], 80) }));
    s.position.set(-13.8, 2.1, 8.42);
  }
  // clouds
  const clouds = [];
  {
    const sr = rng(19);
    for (let i = 0; i < 12; i++) {
      const g = new THREE.Group(), n = 3 + Math.floor(sr() * 3);
      for (let j = 0; j < n; j++) { const s = new THREE.Mesh(GEO.sph, toon('#FFFFFF')), r = 1.8 + sr() * 2; s.scale.set(r * 1.5, r, r); s.position.set(j * 2.1 - n, sr() * 0.7, 0); g.add(s); }
      g.position.set(-80 + sr() * 160, 22 + sr() * 50, -60 - sr() * 30);
      clouds.push(g); root.add(g);
    }
  }

  TB.build();
  B.build();
  for (const m of k.movers) m.batch.build();

  // =========================================================
  // LIFE
  // =========================================================
  const perch = [];
  for (const i of [0, 1, 3, 5]) for (const cc of [-3, 2]) { const yb = gb(i), [x, z] = onR(colPhi(cc), RC + 0.12); perch.push(W3(x, yb + 4.36, z)); }
  for (const s of [-3.4, 2.6]) { const [x, z] = onR(s / 7.6, 7.62); perch.push(W3(x, YG + 0.01, z)); }
  for (const s of [-1.6, 1.9]) { const [x, z] = onR(s / RB, RB + 0.1); perch.push(W3(x, YB0 + BSILL + 0.01, z)); }
  perch.push([-6, 0, 12], [5, 0, 15], [-9, 0, 18]);
  flock(k, perch);
  drift(k, { count: 36, colors: ['#7FB44B', '#C9A43A', '#E9E2CF'], area: [-14, 14, 0.5, 16], size: 0.1, fall: 0.35, wind: t => 0.1 + gustAt(t) * 0.6 });
  dropper(k, {
    every: 11,
    spots: () => [-1.6, -0.6, 0.6, 1.6].map(s => { const [x, z] = onR(s / 7.4, 7.5); return W3(x, gb(2) + 5.9, z); }),
    make: () => {
      const g = new THREE.Group();
      for (let i = 0; i < 3; i++) { const m = k.mesh(GEO.dodo, mTrim, g); m.scale.setScalar(0.12 + Math.random() * 0.1); m.position.set((Math.random() - 0.5) * 0.25, Math.random() * 0.2, 0); }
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
  k.anim((dt, t, rig) => {
    for (const c of clouds) { c.position.x += dt * 0.45; if (c.position.x > 90) c.position.x = -90; }
    const g = gustAt(t);
    flag.rotation.y = Math.sin(t * (2.5 + g * 8)) * 0.35 - g * 0.3;
    banner.rotation.y = 0.6 + Math.sin(t * (3 + g * 10)) * (0.25 + g * 0.6);
    banner.rotation.x = Math.sin(t * 4.3) * 0.15 * (1 + g);
    for (const b of sideBells) b.g.rotation.x = Math.sin(t * 1.3 + b.ph) * 0.06 * (0.3 + ringEnv(t));
    const a = audioOut();
    const ang = bellAng(t), vel = ang - prevAng;
    if (a && ringEnv(t) > 0.15 && vel * prevVel < 0) {
      const y = rig ? rig.pos.y : 30, near = THREE.MathUtils.clamp(1 - Math.abs(y - 51) / 40, 0.15, 1);
      bellTone(ang > 0 ? 43 : 47, 0.32 * near * ringEnv(t));
    }
    prevVel = vel; prevAng = ang;
    if (!a) return;
    wind ??= makeWind(a.ctx, a.master, 0.28);
    const y = rig ? rig.pos.y : 30;
    wind.update(dt, g * sm(30, 44, y), THREE.MathUtils.clamp((y - 4) / 50, 0, 1), 0);
    if (rig && y < 16 && (tweetAt -= dt) < 0) { tweetAt = 3 + Math.random() * 6; tweet(0.04 * (1 - y / 16)); }
  });
  const dispose = k.dispose;
  k.dispose = () => { wind?.stop(); dispose(); };

  const W2 = (x, y) => P(x, y);
  const cpAt = yb => [W2(-colPhi(0) * RC, yb + 1.4), W2(colPhi(0) * RC, yb + 1.4), W2(0.3, yb + 0.18), W2(-0.3, yb + 0.18)];
  const sec = (name, y) => ({ name, y: y * cL });
  return Object.assign(k, {
    name: 'PISA',
    depthRange: [-1, 10.5],
    camFar: 700,
    lights: { ambient: ['#FFF3E2', 1.15], sun: ['#FFE2B8', 2.9] },
    checkpoints: [
      { name: 'PIAZZA', y: 0, grips: [null, null, [0.35, 0], [-0.35, 0]] },
      { name: 'LOGGIA I', y: gb(0) * cL, grips: cpAt(gb(0)) },
      { name: 'LOGGIA III', y: gb(2) * cL, grips: cpAt(gb(2)) },
      { name: 'LOGGIA V', y: gb(4) * cL, grips: cpAt(gb(4)) },
      { name: 'TERRACE', y: YT * cL, grips: [W2(-0.35, YT + 0.97), W2(0.35, YT + 0.97), W2(0.3, YT), W2(-0.3, YT)] },
    ],
    title: { grips: [W2(-colPhi(0) * RC, gb(0) + 2.6), W2(colPhi(0) * RC, gb(0) + 3.0), W2(colPhi(0) * RC, gb(0) + 1.0), null] },
    sections: [
      sec('PIAZZA', 0), sec('THE DOOR', 2.6), sec('BLIND ARCADE', 7.6), sec('LOGGIA I', gb(0)), sec('RESTAURO', gb(1)), sec('CALCINACCI', gb(2)),
      sec('PUNTELLI', gb(3)), sec('RAFFICHE', gb(4)), sec('LA GONDOLA', gb(5)), sec('BELFRY', YT), sec('LE CAMPANE', YB0 + 3),
    ],
    finish, top: TOP * cL + 1, bounds: [-9, 13],
  });
}
