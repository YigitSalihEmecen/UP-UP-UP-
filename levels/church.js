import * as THREE from 'three';
import { makeKit, toon, canvasTex, rng, GEO, FONT, flock, dropper, tubeGeo, mergeGeos } from '../kit.js';
import { play, bell } from '../audio.js';

const C = {
  stone: '#E6DCCB', stoneDark: '#C9BBA6', stoneShade: '#B3A48F', slate: '#5B5F8A', slateDark: '#454870', lead: '#7C8BA1',
  wood: '#8C5A33', iron: '#2B2F38', gold: '#F2C14E', ivy: ['#3BB273', '#2E9E5E'], glass: ['#3D5AFE', '#FF4D6D', '#FFE14D', '#00C48C', '#9B5CFF', '#7FD1FF'],
  plaza: '#CFC6B6', grass: '#8CCB6A',
};
const W = 7.5;            // half width of the west front
const EAVE = 13, APEX = 20, TOWER = 2.6, TBASE = 17, TTOP = 31, SPIRE = 41;
const BELL_EVERY = 22;
export const bellAt = t => ((t % BELL_EVERY) + BELL_EVERY) % BELL_EVERY;

export function build(scene) {
  const k = makeKit(scene, { sky: '#B9A7F5' });
  const { B, root } = k;
  const rand = rng(23);
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const box = (x1, x2, y1, y2, z1, z2, color, o) => k.box(x1, x2, y1, y2, z1, z2, color, o);
  const ledge = (x1, x2, y, z, mat = 'stone', o) => k.ledge(x1, x2, y, z, mat, o);

  const ashlar = (base, line, rep) => canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = line; g.fillRect(0, 0, w, h);
    const r = rng(9);
    for (let row = 0; row < 8; row++) for (let c = -1; c < 4; c++) {
      const bw = 96, off = row % 2 ? 48 : 0;
      g.fillStyle = base; g.fillRect(c * bw + off + 2, row * 32 + 2, bw - 4, 28);
      g.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '90,70,110'},${0.04 + r() * 0.07})`; g.fillRect(c * bw + off + 2, row * 32 + 2, bw - 4, 28);
    }
  }, rep);
  const stoneMat = toon('#fff', { map: ashlar(C.stone, '#C8BBA8', [5, 5]) });
  const mouldings = [];   // tube geos merged into one stone mesh
  const mould = (pts, r, o = {}) => mouldings.push(tubeGeo(pts.map(p => V(...p)), [r, r], { seg: 8, ...o }));

  // pointed (equilateral) arch outline: springing at y0, span w
  const pointed = (cx, y0, w, n = 8) => {
    const pts = [];
    for (let i = 0; i <= n; i++) { const a = Math.PI - (Math.PI / 3) * (i / n); pts.push([cx + w / 2 + w * Math.cos(a), y0 + w * Math.sin(a)]); }
    for (let i = n - 1; i >= 0; i--) { const a = Math.PI - (Math.PI / 3) * (i / n); pts.push([cx - (w / 2 + w * Math.cos(a)), y0 + w * Math.sin(a)]); }
    return pts;
  };
  const archHolds = (pts, z, step = 2) => { for (let i = 0; i + step < pts.length; i += step) k.hold(pts[i][0], pts[i][1], pts[i + step][0], pts[i + step][1], z, 'stone'); };

  const glassTex = (seed, w = 128, h = 384) => canvasTex(w, h, (g) => {
    const r = rng(seed);
    for (let y = 0; y < h; y += 24) for (let x = 0; x < w; x += 24) { g.fillStyle = C.glass[Math.floor(r() * C.glass.length)]; g.fillRect(x, y, 24, 24); }
    g.strokeStyle = '#1C1C1C'; g.lineWidth = 3;
    for (let y = 0; y <= h; y += 24) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    for (let x = 0; x <= w; x += 24) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    g.fillStyle = '#FFE14D'; g.beginPath(); g.arc(w / 2, h * 0.3, w * 0.22, 0, 7); g.fill(); g.stroke();
  });
  // a lancet: glass in a pointed shape + moulded frame + sill
  function lancet(cx, y0, w, h, seed, { sill = true, hood = true } = {}) {
    const sh = new THREE.Shape();
    const top = pointed(cx, y0 + h, w, 6);
    sh.moveTo(cx - w / 2, y0);
    for (const [x, y] of top) sh.lineTo(x, y);
    sh.lineTo(cx + w / 2, y0);
    sh.lineTo(cx - w / 2, y0);
    const geo = new THREE.ShapeGeometry(sh);
    const uv = geo.attributes.uv, pos = geo.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getX(i) - cx + w / 2) / w, (pos.getY(i) - y0) / (h + w * 0.87));
    const tex = glassTex(seed);
    const glass = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex }));
    glass.position.z = 0.01;
    root.add(glass);
    const outline = [[cx - w / 2, y0], ...top, [cx + w / 2, y0]];
    mould(outline.map(([x, y]) => [x, y, 0.06]), 0.07);
    if (hood) { const ht = pointed(cx, y0 + h, w + 0.34, 6); mould(ht.map(([x, y]) => [x, y + 0.04, 0.1]), 0.08); archHolds(ht.map(([x, y]) => [x, y + 0.12]), 0.17); }
    if (sill) { box(cx - w / 2 - 0.18, cx + w / 2 + 0.18, y0 - 0.14, y0, 0, 0.24, C.stoneDark); ledge(cx - w / 2 - 0.12, cx + w / 2 + 0.12, y0, 0.24); }
    // stone mullion + transom
    B.add('box', cx, y0 + h / 2, 0.05, 0.06, h, 0.1, C.stoneDark);
    const nT = h > 3 ? 2 : 1;
    for (let j = 1; j <= nT; j++) {
      const ty = y0 + h * j / (nT + 1);
      box(cx - w / 2, cx + w / 2, ty - 0.04, ty + 0.04, 0, 0.13, C.stoneDark);
      ledge(cx - w / 2 + 0.04, cx + w / 2 - 0.04, ty + 0.04, 0.13);
    }
  }
  // crocket: leafy knob that gives a small grip
  const crocket = (x, y, z, s = 1, color = C.stoneDark) => {
    B.add('ico', x, y, z, 0.22 * s, 0.16 * s, 0.18 * s, color, [0.3, 0.2, 0]);
    B.add('sph', x + 0.06 * s, y + 0.07 * s, z + 0.03, 0.1 * s, 0.1 * s, 0.1 * s, color);
    k.ledge(x - 0.1 * s, x + 0.1 * s, y + 0.1 * s, z + 0.06, 'stone');
  };
  // pinnacle: square shaft + spirelet + finial, crockets up the edges
  function pinnacle(x, y, z, h = 2.2, s = 0.36) {
    B.add('box', x, y + h * 0.3, z, s, h * 0.6, s, C.stone);
    B.add('cone8', x, y + h * 0.78, z, s * 1.35, h * 0.45, s * 1.35, C.stone, [0, Math.PI / 8, 0]);
    B.add('sph', x, y + h + 0.06, z, 0.16, 0.16, 0.16, C.stoneDark);
    for (let i = 1; i <= 2; i++) crocket(x + (i % 2 ? -1 : 1) * s * 0.55, y + h * 0.6 + i * 0.25, z + 0.12, 0.6);
    k.ledge(x - s / 2, x + s / 2, y + h * 0.6, z + s / 2, 'stone');
  }
  // stepped buttress with sloped set-offs (the slopes are holds)
  function buttress(x, w, stages) {
    let y = 0;
    for (const [top, depth, next] of stages) {
      box(x - w / 2, x + w / 2, y, top, 0, depth, C.stone);
      if (next !== undefined) {
        const len = Math.hypot(0.55, depth - next), a = Math.atan2(0.55, depth - next);
        B.add('box', x, top + 0.27, (depth + next) / 2, w + 0.02, 0.1, len, C.stoneDark, [a - Math.PI / 2, 0, 0]);
        k.hold(x - w / 2 + 0.05, top + 0.05, x + w / 2 - 0.05, top + 0.05, depth, 'stone');
        k.solidBox(x - w / 2, x + w / 2, top, top + 0.55, (depth + next) / 2);
      }
      y = top + (next !== undefined ? 0.55 : 0);
    }
    return y;
  }

  // =========================================================
  // WALLS: west front, gable, tower, side aisles
  // =========================================================
  const front = k.mesh(GEO.box, stoneMat);
  front.scale.set(2 * W, EAVE, 10); front.position.set(0, EAVE / 2, -5);
  const GX = W * (1 - (TBASE - EAVE) / (APEX - EAVE)), GTOP = EAVE + (APEX - EAVE) * (1 - TOWER / W);
  const gShape = new THREE.Shape(); gShape.moveTo(-W, 0); gShape.lineTo(W, 0); gShape.lineTo(TOWER, GTOP - EAVE); gShape.lineTo(TOWER, TBASE - EAVE); gShape.lineTo(-TOWER, TBASE - EAVE); gShape.lineTo(-TOWER, GTOP - EAVE); gShape.lineTo(-W, 0);
  const gable = k.mesh(new THREE.ExtrudeGeometry(gShape, { depth: 10, bevelEnabled: false }), toon('#fff', { map: ashlar(C.stone, '#C8BBA8', [0.35, 0.35]) }));
  gable.geometry.attributes.uv.array.forEach((v, i, a) => { a[i] = v * 0.4; });
  gable.position.set(0, EAVE, -10);
  const tower = k.mesh(GEO.box, toon('#fff', { map: ashlar(C.stone, '#C8BBA8', [2, 5]) }));
  tower.scale.set(2 * TOWER, TTOP - TBASE, 5.2); tower.position.set(0, (TTOP + TBASE) / 2, -2.6);
  // nave roof behind the gable + side aisles with lean-to roofs
  const slate = canvasTex(128, 128, (g, w, h) => { g.fillStyle = C.slate; g.fillRect(0, 0, w, h); g.fillStyle = C.slateDark; for (let y = 0; y < h; y += 16) for (let x = (y / 16) % 2 ? 0 : 16; x < w; x += 32) g.fillRect(x, y, 30, 14); }, [6, 6]);
  for (const s of [-1, 1]) {
    const r = k.mesh(GEO.box, toon('#fff', { map: slate })); r.scale.set(0.3, 10.6, 29.6); r.position.set(s * W * 0.5, (EAVE + APEX) / 2 - 0.1, -15.2); r.rotation.z = s * Math.atan2(W, APEX - EAVE);
    box(s > 0 ? W : -W - 4, s > 0 ? W + 4 : -W, 0, 8.5, -12, -0.4, C.stoneDark, { solid: false });
    const ar = k.mesh(GEO.box, toon('#fff', { map: slate })); ar.scale.set(4.6, 0.25, 12); ar.position.set(s * (W + 2), 9.4, -6.4); ar.rotation.z = -s * 0.42;
    for (const x of [W + 1.0, W + 2.9]) lancet(s * x, 3, 0.8, 3.4, 40 + x * 3 + s, { hood: false, sill: false });
  }

  // =========================================================
  // STEPS & PORTAL (0–7)
  // =========================================================
  ledge(-16, 16, 0, 0.3, 'stone', { cp: 0 });
  for (let i = 0; i < 3; i++) box(-4.2 + i * 0.3, 4.2 - i * 0.3, i * 0.18, (i + 1) * 0.18, 0, 1.4 - i * 0.35, C.stoneDark, { solid: false });
  ledge(-3.6, 3.6, 0.54, 0.75);
  // doors + iron hinge straps (grabbable)
  const doorTex = canvasTex(128, 256, (g, w, h) => { g.fillStyle = C.wood; g.fillRect(0, 0, w, h); g.fillStyle = '#6E4426'; for (let x = 0; x < w; x += 16) g.fillRect(x, 0, 3, h); });
  const dShape = new THREE.Shape(); const dp = pointed(0, 3.4, 2.6, 8); dShape.moveTo(-1.3, 0.54); for (const [x, y] of dp) dShape.lineTo(x, y); dShape.lineTo(1.3, 0.54);
  const door = new THREE.Mesh(new THREE.ShapeGeometry(dShape), toon('#fff', { map: doorTex })); door.position.z = 0.012; root.add(door);
  const duv = door.geometry.attributes.uv, dpos = door.geometry.attributes.position;
  for (let i = 0; i < duv.count; i++) duv.setXY(i, (dpos.getX(i) + 1.3) / 2.6, dpos.getY(i) / 5.6);
  B.add('box', 0, 2.6, 0.03, 0.06, 4.1, 0.04, '#5A371E');
  for (const y of [1.3, 2.4, 3.3]) for (const s of [-1, 1]) { box(s * 0.65 - 0.5, s * 0.65 + 0.5, y - 0.05, y + 0.05, 0.012, 0.06, C.iron, { solid: false }); B.add('sph', s * 0.2, y, 0.06, 0.08, 0.08, 0.04, C.iron); }
  B.add('tor', 0.25, 1.6, 0.06, 0.2, 0.2, 0.3, C.iron);
  // stepped archivolts around the doorway
  for (let i = 0; i < 3; i++) {
    const w = 2.8 + i * 0.5, z = 0.12 + i * 0.12, ap = pointed(0, 3.4, w, 9);
    mould(ap.map(([x, y]) => [x, y, z]), 0.12);
    for (const s of [-1, 1]) {
      const x = s * w / 2;
      B.add('cyl', x, 1.97, z, 0.18, 2.86, 0.18, C.stone);
      for (const y of [1.5, 2.4]) { B.add('cyl', x, y, z, 0.27, 0.09, 0.27, C.stoneDark); k.ledge(x - 0.12, x + 0.12, y + 0.045, z + 0.13, 'stone'); }
      box(x - 0.19, x + 0.19, 3.28, 3.42, z - 0.19, z + 0.19, C.stoneDark, { solid: false }); k.ledge(x - 0.17, x + 0.17, 3.42, z + 0.19, 'stone');
    }
    if (i === 2) archHolds(ap.map(([x, y]) => [x, y + 0.14]), z + 0.12);
  }
  // jamb statues on corbels under little canopies
  for (const s of [-1, 1]) for (let i = 0; i < 2; i++) {
    const x = s * (2.35 + i * 0.75);
    box(x - 0.28, x + 0.28, 1.0, 1.2, 0, 0.45, C.stoneDark); ledge(x - 0.22, x + 0.22, 1.2, 0.45);
    B.add('cyl', x, 1.85, 0.25, 0.32, 1.3, 0.26, ['#D8CDBB', '#CFC2AE'][i]);
    B.add('sph', x, 2.62, 0.27, 0.22, 0.26, 0.22, '#E3D8C6');
    B.add('cone', x, 2.08, 0.28, 0.42, 0.9, 0.3, ['#D8CDBB', '#CFC2AE'][i]);
    box(x - 0.3, x + 0.3, 3.0, 3.18, 0, 0.5, C.stoneDark); ledge(x - 0.26, x + 0.26, 3.18, 0.5);
    B.add('cone8', x, 3.45, 0.25, 0.5, 0.55, 0.4, C.stone);
  }
  // wimperg: gable over the portal with crockets
  {
    const L = [-3.3, 5.1], A = [0, 7.6], Rr = [3.3, 5.1];
    for (const [a, b] of [[L, A], [A, Rr]]) {
      mould([[a[0], a[1], 0.35], [b[0], b[1], 0.35]], 0.14);
      k.hold(a[0], a[1] + 0.14, b[0], b[1] + 0.14, 0.45, 'stone');
      for (let t = 0.2; t < 0.95; t += 0.25) crocket(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + 0.2, 0.42, 0.8);
    }
    B.add('cone8', 0, 7.95, 0.35, 0.4, 0.7, 0.4, C.stone);
    B.add('sph', 0, 8.4, 0.35, 0.22, 0.22, 0.22, C.stoneDark);
    k.ledge(-0.12, 0.12, 8.5, 0.46, 'stone');
    // a pair of carved corbels flanking the finial, a step up toward the string course
    for (const s of [-1, 1]) {
      const x = s * 0.75;
      box(x - 0.13, x + 0.13, 9.04, 9.2, 0, 0.3, C.stoneDark);
      B.add('sph', x, 9.04, 0.15, 0.12, 0.09, 0.14, C.stoneShade);
      ledge(x - 0.11, x + 0.11, 9.2, 0.3);
    }
    k.solidBox(-3.3, 3.3, 5.0, 7.7, 0.35);
    // tympanum relief: a carved sun
    const tym = canvasTex(256, 128, (g, w, h) => { g.fillStyle = '#DCCFBB'; g.fillRect(0, 0, w, h); g.strokeStyle = '#B3A48F'; g.lineWidth = 6; g.beginPath(); g.arc(w / 2, h, 70, Math.PI, 0); g.stroke(); for (let i = 0; i < 9; i++) { const a = Math.PI + i * Math.PI / 8; g.beginPath(); g.moveTo(w / 2 + Math.cos(a) * 80, h + Math.sin(a) * 80); g.lineTo(w / 2 + Math.cos(a) * 118, h + Math.sin(a) * 118); g.stroke(); } });
    const tShape = new THREE.Shape(); const tp = pointed(0, 3.45, 2.5, 8); tShape.moveTo(-1.25, 3.45); for (const [x, y] of tp) tShape.lineTo(x, y);
    const tm = new THREE.Mesh(new THREE.ShapeGeometry(tShape), toon('#fff', { map: tym })); tm.position.z = 0.014; root.add(tm);
    const tuv = tm.geometry.attributes.uv, tpos = tm.geometry.attributes.position;
    for (let i = 0; i < tuv.count; i++) tuv.setXY(i, (tpos.getX(i) + 1.25) / 2.5, (tpos.getY(i) - 3.45) / 2.2);
  }

  // =========================================================
  // NAVE FRONT (2–10): buttresses, lancets, gargoyles
  // =========================================================
  for (const s of [-1, 1]) {
    for (const x of [4.3, 7.15]) {
      const top = buttress(s * x, x > 7 ? 0.8 : 0.9, [[4.6, 0.85, 0.6], [8.4, 0.6, 0.38], [EAVE - 0.4, 0.38]]);
      pinnacle(s * x, top, 0.2, 2.4);
      // gargoyle sticking out from the buttress
      const gy = 8.2;
      B.add('box', s * x, gy, 0.95, 0.24, 0.24, 0.7, C.stoneShade);
      B.add('sph', s * x, gy + 0.08, 1.3, 0.3, 0.26, 0.32, C.stoneShade);
      for (const e of [-1, 1]) B.add('cone8', s * x + e * 0.1, gy + 0.24, 1.25, 0.06, 0.14, 0.06, C.stoneShade);
      B.add('box', s * x, gy - 0.02, 1.48, 0.12, 0.06, 0.12, '#1C1C1C');
      k.ledge(s * x - 0.1, s * x + 0.1, gy + 0.12, 0.95, 'stone');
    }
    lancet(s * 5.75, 3.0, 1.05, 4.2, 7 + s);
    lancet(s * 2.95, 8.2, 0.7, 1.6, 9 + s, { hood: false });
  }
  // plinth course + dado course in the outer bays
  for (const s of [-1, 1]) {
    box(s > 0 ? 3.9 : -W, s > 0 ? W : -3.9, 0.72, 0.95, 0, 0.2, C.stoneDark); ledge(s > 0 ? 3.95 : -W + 0.05, s > 0 ? W - 0.05 : -3.95, 0.95, 0.2);
    box(s > 0 ? 4.75 : -6.75, s > 0 ? 6.75 : -4.75, 1.85, 1.98, 0, 0.15, C.stoneDark, { solid: false }); ledge(s > 0 ? 4.8 : -6.7, s > 0 ? 6.7 : -4.8, 1.98, 0.15);
  }
  // string course under the gallery
  box(-W, W, 9.75, 9.95, 0, 0.22, C.stoneDark); ledge(-W + 0.1, W - 0.1, 9.95, 0.22);
  box(-W, W, 9.6, 9.75, 0, 0.12, C.stoneDark);

  // =========================================================
  // GALLERY (checkpoint) + ROSE WINDOW (10.5–17)
  // =========================================================
  const GY = 10.6;
  box(-3.9, 3.9, GY - 0.2, GY, 0, 0.6, C.stoneDark);
  box(-3.9, 3.9, GY - 0.3, GY - 0.2, 0.05, 0.54, C.stone);
  for (let x = -3.25; x < 3.3; x += 1.3) {
    box(x - 0.11, x + 0.11, GY - 0.62, GY - 0.3, 0, 0.32, C.stone);
    B.add('sph', x, GY - 0.62, 0.2, 0.2, 0.14, 0.22, C.stoneShade);
    k.hold(x, GY - 0.6, x, GY - 0.33, 0.32, 'stone');
  }
  ledge(-3.85, 3.85, GY, 0.6, 'stone', { cp: 1 });
  for (let x = -3.8; x <= 3.81; x += 0.38) { B.add('cyl', x, GY + 0.42, 0.5, 0.09, 0.84, 0.09, C.stone); B.add('sph', x, GY + 0.86, 0.5, 0.13, 0.08, 0.13, C.stoneDark); }
  box(-3.9, 3.9, GY + 0.9, GY + 1.0, 0.4, 0.6, C.stone, { solid: false });
  ledge(-3.85, 3.85, GY + 1.0, 0.58, 'stone', { cp: 1 });
  // rose window
  const RX = 0, RY = 14.35, RR = 2.35;
  {
    const tex = canvasTex(512, 512, (g, w, h) => {
      g.translate(w / 2, h / 2);
      for (let ring = 3; ring >= 0; ring--) {
        const n = [6, 12, 12, 24][ring];
        for (let i = 0; i < n; i++) {
          g.fillStyle = C.glass[(i + ring * 2) % C.glass.length];
          g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, (ring + 1) * 64, (i / n) * Math.PI * 2, ((i + 1) / n) * Math.PI * 2); g.fill();
          g.strokeStyle = '#1C1C1C'; g.lineWidth = 5; g.stroke();
        }
      }
      g.fillStyle = '#FFE14D'; g.beginPath(); g.arc(0, 0, 40, 0, 7); g.fill(); g.stroke();
    });
    const glass = new THREE.Mesh(new THREE.CircleGeometry(RR, 48), new THREE.MeshBasicMaterial({ map: tex }));
    glass.position.set(RX, RY, 0.01); root.add(glass);
    const ringGeo = (r, t) => new THREE.TorusGeometry(r, t, 10, 64);
    for (const [r, t, z] of [[RR + 0.15, 0.17, 0.12], [RR - 0.05, 0.08, 0.1], [0.75, 0.08, 0.1]]) { const m = k.mesh(ringGeo(r, t), toon(C.stoneDark)); m.position.set(RX, RY, z); }
    // tracery spokes = holds radiating out
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
      const x1 = RX + c * 0.8, y1 = RY + sn * 0.8, x2 = RX + c * (RR - 0.1), y2 = RY + sn * (RR - 0.1);
      B.add('box', (x1 + x2) / 2, (y1 + y2) / 2, 0.08, RR - 0.9, 0.08, 0.14, C.stoneDark, [0, 0, a]);
      k.hold(x1, y1, x2, y2, 0.16, 'stone');
    }
    // outer ring as 20 short holds
    for (let i = 0; i < 20; i++) {
      const a0 = (i / 20) * Math.PI * 2, a1 = ((i + 1) / 20) * Math.PI * 2, r = RR + 0.3;
      k.hold(RX + Math.cos(a0) * r, RY + Math.sin(a0) * r, RX + Math.cos(a1) * r, RY + Math.sin(a1) * r, 0.28, 'stone');
    }
    k.solidCap(RX - 0.01, RY, RX + 0.01, RY, RR + 0.35, -0.05);
  }
  // blind arcading either side of the rose, with little colonnettes
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
    const cx = s * (4.4 + i * 1.0);
    const ap = pointed(cx, 12.3, 0.8, 5);
    mould([[cx - 0.4, 11.2, 0.06], ...ap.map(([x, y]) => [x, y, 0.06]), [cx + 0.4, 11.2, 0.06]], 0.06);
    box(cx - 0.45, cx + 0.45, 11.05, 11.2, 0, 0.2, C.stoneDark); ledge(cx - 0.4, cx + 0.4, 11.2, 0.2);
  }

  // =========================================================
  // GABLE (13–20): coping slopes with crockets
  // =========================================================
  for (const sg of [-1, 1]) box(sg > 0 ? TOWER + 0.3 : -W - 0.2, sg > 0 ? W + 0.2 : -TOWER - 0.3, EAVE - 0.2, EAVE, 0, 0.3, C.stoneDark);
  ledge(-W, -TOWER - 0.3, EAVE, 0.3); ledge(TOWER + 0.3, W, EAVE, 0.3);
  for (const s of [-1, 1]) {
    const a = [s * (W + 0.1), EAVE], b = [s * TOWER, GTOP];
    mould([[a[0], a[1] + 0.1, 0.18], [b[0], b[1] + 0.1, 0.18]], 0.2);
    k.hold(a[0], a[1] + 0.3, b[0], b[1] + 0.3, 0.3, 'stone');
    for (let t = 0.12; t < 0.95; t += 0.14) crocket(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + 0.38, 0.28, 0.85);
    k.solidCap(a[0], a[1], b[0], b[1], 0.25, 0.1);
    // a quatrefoil vent in each gable half
    const qx = s * 5.3, qy = 14.3;
    for (let i = 0; i < 4; i++) B.add('tor', qx + Math.cos(i * Math.PI / 2) * 0.22, qy + Math.sin(i * Math.PI / 2) * 0.22, 0.03, 0.38, 0.38, 0.6, C.stoneDark);
    B.add('sph', qx, qy, 0, 0.6, 0.6, 0.05, '#2A2440');
  }

  // =========================================================
  // TOWER (17–31): clock with moving hands, belfry, bell
  // =========================================================
  for (const s of [-1, 1]) {
    const x = s * (TOWER + 0.05);
    for (let y = EAVE + 4.5, i = 0; y < TTOP - 0.5; y += 1.25, i++) {
      box(x - 0.25, x + 0.25, y, y + 1.0, 0, 0.32 - i * 0.012, C.stone);
      box(x - 0.27, x + 0.27, y + 1.0, y + 1.25, 0, 0.18, C.stoneDark);
      ledge(x - 0.22, x + 0.22, y + 1.0, 0.31 - i * 0.012);
    }
  }
  box(-GX + 0.1, GX - 0.1, TBASE - 0.05, TBASE + 0.22, 0, 0.36, C.stoneDark); ledge(-GX, GX, TBASE + 0.22, 0.36);
  // clock
  const CX = 0, CY = 20.6, CRAD = 1.35;
  {
    const face = canvasTex(512, 512, (g, w, h) => {
      g.fillStyle = '#F6EFE0'; g.beginPath(); g.arc(w / 2, h / 2, w / 2 - 4, 0, 7); g.fill();
      g.lineWidth = 14; g.strokeStyle = '#1C1C1C'; g.stroke();
      g.fillStyle = '#1C1C1C'; g.font = `56px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'].forEach((n, i) => { const a = i / 12 * Math.PI * 2 - Math.PI / 2; g.save(); g.translate(w / 2 + Math.cos(a) * 190, h / 2 + Math.sin(a) * 190); g.rotate(a + Math.PI / 2); g.font = `${n.length > 2 ? 34 : 44}px ${FONT}`; g.fillText(n, 0, 0); g.restore(); });
    });
    const fm = new THREE.Mesh(new THREE.CircleGeometry(CRAD, 48), toon('#fff', { map: face })); fm.position.set(CX, CY, 0.12); root.add(fm);
    const rim = k.mesh(new THREE.TorusGeometry(CRAD + 0.06, 0.1, 8, 48), toon(C.gold)); rim.position.set(CX, CY, 0.12);
    k.solidCap(CX, CY - 0.01, CX, CY + 0.01, CRAD + 0.15, -0.05);
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * Math.PI * 2, r = CRAD + 0.28;
      if (i >= 4 && i <= 8) continue;
      const a1 = (i + 1) / 12 * Math.PI * 2;
      k.hold(CX + Math.sin(a) * r, CY + Math.cos(a) * r, CX + Math.sin(a1) * r, CY + Math.cos(a1) * r, 0.2, 'metal');
    }
    // the hands are rideable: one lap every 40 s for the minute hand
    const hand = (len, wid, period, z, color) => {
      const mv = k.mover(CX, CY, t => -t * Math.PI * 2 / period);
      mv.batch.add('box', CX, CY + len / 2 - 0.12, z, wid, len, 0.05, color);
      mv.batch.add('cone8', CX, CY + len, z, wid * 2.2, 0.28, 0.05, color);
      k.hold(CX, CY + 0.15, CX, CY + len, z + 0.06, 'metal', { mover: mv });
      return mv;
    };
    hand(1.15, 0.09, 40, 0.2, '#1C1C1C');
    hand(0.72, 0.14, 480, 0.17, '#1C1C1C');
    B.add('sph', CX, CY, 0.24, 0.16, 0.16, 0.08, C.gold);
  }
  // belfry: two louvred openings, bell swinging inside
  const BY = 23.6;
  box(-TOWER + 0.1, TOWER - 0.1, BY - 0.22, BY, 0, 0.4, C.stoneDark);
  ledge(-TOWER + 0.15, TOWER - 0.15, BY, 0.4, 'stone', { cp: 2 });
  for (const s of [-1, 1]) {
    const cx = s * 1.15, w = 1.35;
    const ap = pointed(cx, BY + 3.6, w, 6);
    const sh = new THREE.Shape(); sh.moveTo(cx - w / 2, BY); for (const [x, y] of ap) sh.lineTo(x, y); sh.lineTo(cx + w / 2, BY);
    const dark = new THREE.Mesh(new THREE.ShapeGeometry(sh), new THREE.MeshBasicMaterial({ color: '#2A2440' })); dark.position.z = 0.005; root.add(dark);
    mould([[cx - w / 2, BY, 0.08], ...ap.map(([x, y]) => [x, y, 0.08]), [cx + w / 2, BY, 0.08]], 0.09);
    archHolds(ap.map(([x, y]) => [x, y + 0.1]), 0.18);
    for (let y = BY + 0.45; y < BY + 3.6; y += 0.42) {
      B.add('box', cx, y, 0.06, w - 0.05, 0.05, 0.3, C.wood, [-0.6, 0, 0]);
      k.ledge(cx - w / 2 + 0.08, cx + w / 2 - 0.08, y + 0.08, 0.16, 'wood');
    }
  }
  B.add('box', 0, BY + 2.4, 0.05, 0.22, 4.8, 0.14, C.stone);
  // tower top: corbel table, cornice, corner pinnacles
  for (let x = -TOWER + 0.25; x < TOWER; x += 0.52) { B.add('box', x, TTOP - 0.55, 0.12, 0.16, 0.25, 0.24, C.stoneDark); const ap = pointed(x + 0.26, TTOP - 0.62, 0.36, 3); mould(ap.map(([a, b]) => [a, b, 0.05]), 0.04); }
  box(-TOWER - 0.3, TOWER + 0.3, TTOP - 0.3, TTOP, 0, 0.45, C.stoneDark);
  ledge(-TOWER - 0.25, TOWER + 0.25, TTOP, 0.45);
  for (const s of [-1, 1]) pinnacle(s * (TOWER + 0.05), TTOP, 0.15, 2.8, 0.5);

  // =========================================================
  // SPIRE (31–41): octagonal, sheared so its front face stays climbable
  // =========================================================
  const SR = 2.25, SH = SPIRE - TTOP;
  const spireGeo = new THREE.ConeGeometry(SR, SH, 8, 10).rotateY(Math.PI / 8);
  spireGeo.translate(0, SH / 2, 0);
  spireGeo.applyMatrix4(new THREE.Matrix4().makeShear(0, 0, 0, SR * 0.92 / SH, 0, 0));
  const spire = k.mesh(spireGeo, toon('#fff', { map: slate }));
  spire.position.set(0, TTOP, -SR * 0.92);
  const edgeX = y => Math.sin(Math.PI / 8) * SR * (1 - (y - TTOP) / SH);
  for (const s of [-1, 1]) for (let y = TTOP + 0.6 + (s > 0 ? 0.36 : 0); y < SPIRE - 0.7; y += 0.72) crocket(s * (edgeX(y) + 0.05), y, 0.08, 0.9, C.lead);
  for (const s of [-1, 1]) mould([[s * edgeX(TTOP), TTOP, 0.02], [0, SPIRE, 0.02]].map((p, j) => j ? p : p), 0.06);
  // lucarnes (little dormers) on the spire
  for (const [ly, lw] of [[33.1, 0.9], [36.3, 0.6]]) {
    box(-lw / 2 - 0.1, lw / 2 + 0.1, ly, ly + lw * 1.3, -0.2, 0.25, C.stone);
    const dk = new THREE.Mesh(new THREE.PlaneGeometry(lw * 0.6, lw * 0.9), new THREE.MeshBasicMaterial({ color: '#2A2440' })); dk.position.set(0, ly + lw * 0.55, 0.255); root.add(dk);
    for (const s of [-1, 1]) B.add('box', s * lw * 0.32, ly + lw * 1.3 + lw * 0.2, 0.05, lw * 0.75, 0.07, 0.5, C.slateDark, [0, 0, -s * 0.7]);
    ledge(-lw / 2 - 0.05, lw / 2 + 0.05, ly, 0.27);
    ledge(-lw / 2 - 0.05, lw / 2 + 0.05, ly + lw * 1.3, 0.27);
  }
  // ball, cross and a weathervane rooster on top
  B.add('sph', 0, SPIRE + 0.15, 0.02, 0.42, 0.42, 0.42, C.gold);
  B.add('box', 0, SPIRE + 1.1, 0.02, 0.1, 1.6, 0.1, C.gold);
  B.add('box', 0, SPIRE + 1.4, 0.02, 0.9, 0.1, 0.1, C.gold);
  const finish = ledge(-0.45, 0.45, SPIRE + 1.45, 0.08, 'metal', { kind: 'finish' });
  ledge(-0.06, 0.06, SPIRE + 0.4, 0.3, 'metal');
  k.hold(0, SPIRE + 0.55, 0, SPIRE + 1.3, 0.1, 'metal');
  const vane = new THREE.Group(); vane.position.set(0, SPIRE + 1.95, 0.02); root.add(vane);
  { const b = k.mesh(GEO.sph, toon(C.gold), vane); b.scale.set(0.5, 0.32, 0.06); const tl = k.mesh(GEO.cone, toon(C.gold), vane); tl.scale.set(0.3, 0.4, 0.05); tl.position.set(-0.3, 0.12, 0); tl.rotation.z = 0.8; const hd = k.mesh(GEO.sph, toon(C.gold), vane); hd.scale.setScalar(0.18); hd.position.set(0.25, 0.18, 0); }
  k.anim((dt, t) => { vane.rotation.y = Math.sin(t * 0.3) * 1.2; });

  // ivy creeping up the left side of the front
  {
    const ir = rng(4);
    let x = -6.0, y = 0.2;
    const pts = [[x, y]];
    while (y < 9.5) { y += 0.7 + ir() * 0.5; x += (ir() - 0.5) * 0.9; x = THREE.MathUtils.clamp(x, -6.8, -5.0); pts.push([x, y]); }
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
      mouldings.push(tubeGeo([V(x1, y1, 0.05), V((x1 + x2) / 2 + 0.06, (y1 + y2) / 2, 0.08), V(x2, y2, 0.05)], [0.045, 0.04], { seg: 6 }));
      k.hold(x1, y1, x2, y2, 0.12, 'plastic');
      for (let j = 0; j < 5; j++) { const t = ir(); B.add('sph', x1 + (x2 - x1) * t + (ir() - 0.5) * 0.4, y1 + (y2 - y1) * t, 0.08, 0.22, 0.16, 0.06, C.ivy[j % 2], [0, 0, ir() * 3]); }
    }
  }
  // a crumbling cornice block and a loose crocket
  {
    const mk = (x1, x2, y, z) => {
      const h = k.ledge(x1, x2, y, z, 'stone', { kind: 'loose' });
      const m = k.mesh(GEO.box, toon('#D9CDB4')); m.scale.set(x2 - x1 + 0.1, 0.18, z); m.position.set((x1 + x2) / 2, y - 0.09, z / 2); m.rotation.z = 0.03;
      k.looseMesh(h, m);
    };
    mk(-2.05, -1.55, 16.9, 0.25);
    mk(1.55, 2.05, 27.95, 0.25);
  }

  // stone mouldings as one mesh
  { const m = new THREE.Mesh(mergeGeos(mouldings), toon(C.stoneDark)); m.castShadow = m.receiveShadow = true; root.add(m); }

  // =========================================================
  // SURROUNDINGS: plaza, lamp posts, trees, distant town
  // =========================================================
  const cobble = canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#B8AE9C'; g.fillRect(0, 0, w, h); const r = rng(2); for (let y = 0; y < h; y += 32) for (let x = (y / 32) % 2 ? 0 : 16; x < w; x += 32) { g.fillStyle = r() < 0.5 ? C.plaza : '#D9D0C0'; g.beginPath(); g.roundRect(x + 2, y + 2, 28, 28, 8); g.fill(); } }, [30, 12]);
  const plaza = new THREE.Mesh(new THREE.PlaneGeometry(120, 50), toon('#fff', { map: cobble })); plaza.rotation.x = -Math.PI / 2; plaza.position.set(0, 0, 10); plaza.receiveShadow = true; root.add(plaza);
  for (const x of [-9.5, 9.5]) {
    B.add('cyl', x, 2.0, 2.6, 0.12, 4, 0.12, C.iron);
    B.add('box', x, 4.15, 2.6, 0.45, 0.5, 0.45, C.iron);
    B.add('box', x, 4.15, 2.6, 0.36, 0.4, 0.36, '#FFE9A8');
    B.add('cone8', x, 4.55, 2.6, 0.6, 0.3, 0.6, C.iron);
  }
  for (const x of [-14, 14, -20, 19]) { B.add('cyl', x, 1.4, -2, 0.35, 2.8, 0.35, '#6E4426'); B.add('ico', x, 4.0, -2, 3.2, 3.6, 3.2, x < 0 ? '#3BB273' : '#2E9E5E', [0.3, x, 0]); }
  const tr = rng(77);
  for (let i = 0; i < 30; i++) {
    const x = -70 + i * 4.8 + tr() * 2, h = 5 + tr() * 9, z = -30 - tr() * 15;
    if (Math.abs(x) < 12) continue;
    B.add('box', x, h / 2, z, 3.5 + tr() * 2, h, 3, ['#E8B4BC', '#F2D0A4', '#C7B8FF', '#B8E0D2'][i % 4]);
    B.add('cone8', x, h + 1.0, z, 3.2, 2, 3.2, ['#C4553B', '#5B5F8A'][i % 2], [0, Math.PI / 8, 0]);
  }
  for (const m of k.movers) m.batch.build();
  B.build();
  const clouds = [];
  for (let i = 0; i < 8; i++) {
    const g = new THREE.Group();
    for (let j = 0; j < 4; j++) { const s = new THREE.Mesh(GEO.sph, toon('#F4EEFF')); const r = 1.4 + tr() * 1.6; s.scale.set(r * 1.5, r, r); s.position.set(j * 1.8 - 3, tr() * 0.6, 0); g.add(s); }
    g.position.set(-50 + tr() * 100, 12 + tr() * 36, -40 - tr() * 10);
    clouds.push(g); root.add(g);
  }
  k.anim(dt => { for (const c of clouds) { c.position.x += dt * 0.45; if (c.position.x > 60) c.position.x = -60; } });

  // ---- life & events ----
  const pigeons = flock(k, [[-2.5, GY, 0.5], [-1.9, GY, 0.55], [2.4, GY, 0.5], [-4.3, 9.95, 0.15], [4.6, 9.95, 0.15], [-1.0, TTOP, 0.4], [1.6, TTOP, 0.4], [-5.0, EAVE, 0.25], [0.7, BY, 0.35]]);
  let rung = -1;
  k.tickers.push((dt, host) => {
    const p = bellAt(k.time);
    const shake = p < 1.6 ? 0.55 * (1 - p / 1.6) : 0;
    for (const h of k.holds) h.strain = shake;
    const n = Math.floor(k.time / BELL_EVERY);
    if (host && p < 0.1 && n !== rung && k.time > 1) { rung = n; k.emit({ type: 'bell', say: 'BONG!' }); }
  });
  k.onEvent.bell = () => {
    bell(43, 0.5);
    setTimeout(() => bell(43, 0.25), 1300);
    for (const b of pigeons) if (b.fly < 0) { b.fly = 0; b.v.set((Math.random() - 0.5) * 6, 3 + Math.random() * 2, 1 + Math.random() * 2); b.g.rotation.y = Math.atan2(b.v.x, b.v.z); }
  };
  k.resetHooks = [() => { rung = Math.floor(k.time / BELL_EVERY); }];
  dropper(k, {
    every: 19,
    spots: () => [[-4.3, 14.0], [4.3, 14.0], [-6, EAVE + 0.5], [6, EAVE + 0.5], [-1.5, 22.5], [1.5, 22.5], [0.8, 26.5], [-0.6, 29.5], [0.4, 33], [-0.3, 35.5], [0, 38]],
    make: () => { const g = new THREE.Group(); const s = k.mesh(GEO.box, toon(C.slate), g); s.scale.set(0.3, 0.04, 0.22); s.rotation.x = 0.4; return g; },
    sound: ['whoosh', 1.4],
  });

  return Object.assign(k, {
    name: 'CHURCH',
    checkpoints: [
      { name: 'STEPS', y: 0, grips: [null, null, [0.22, 0], [-0.22, 0]] },
      { name: 'GALLERY', y: GY, grips: [[-0.35, GY + 1.0], [0.35, GY + 1.0], [0.3, GY], [-0.3, GY]] },
      { name: 'BELFRY', y: BY, grips: [[-1.3, BY + 0.95], [1.3, BY + 0.95], [0.35, BY], [-0.35, BY]] },
    ],
    sections: [
      { name: 'STEPS', y: 0 }, { name: 'PORTAL', y: 1.2 }, { name: 'NAVE', y: 5.5 }, { name: 'GALLERY', y: GY },
      { name: 'ROSE', y: 12.2 }, { name: 'TOWER', y: 18 }, { name: 'BELFRY', y: BY }, { name: 'SPIRE', y: TTOP },
    ],
    finish, top: SPIRE + 2, bounds: [-W, W],
  });
}
