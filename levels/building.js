import * as THREE from 'three';
import { makeKit, toon, canvasTex, rng, GEO, FONT, flock, dropper } from '../kit.js';

const PAL = {
  brick: '#E06A4C', brickOld: '#B8584A', cream: '#F6EFE0', frame: '#FBF7EE',
  stone: '#E9DFCB', glass: ['#253A8E', '#2E47A3', '#1F3178'], curtain: ['#FF8FB1', '#7FD1FF', '#B8F28C', '#FFFFFF', '#C7B8FF'],
  ac: '#DADAD3', acDark: '#8A8C93', metal: '#4A4F5C', pipe: '#2FA58F', shop: '#1C1C1C',
  loose: '#FF7A1A', wood: '#C99A62', plant: '#3BB273', sidewalk: '#D3CEC3', asphalt: '#3A3A42',
};

const FLOOR0 = 4.2, FH = 3.2;
const F = n => (n === 0 ? 0 : FLOOR0 + FH * (n - 1));
const BX1 = -8, BX2 = 8, ROOF = F(9);

const brickTex = (base, mortar, repeat) => canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = mortar; g.fillRect(0, 0, w, h);
  const bh = 32, bw = 128, m = 4;
  for (let r = 0; r < h / bh; r++) for (let c = -1; c < w / bw + 1; c++) {
    const off = r % 2 ? bw / 2 : 0;
    const k = Math.sin(r * 12.9 + c * 78.2) * 0.5 + 0.5;
    g.fillStyle = base; g.globalAlpha = 1; g.fillRect(c * bw + off + m / 2, r * bh + m / 2, bw - m, bh - m);
    g.fillStyle = k > 0.5 ? '#000' : '#fff'; g.globalAlpha = Math.abs(k - 0.5) * 0.12;
    g.fillRect(c * bw + off + m / 2, r * bh + m / 2, bw - m, bh - m);
  }
}, repeat);

export function build(scene) {
  const k = makeKit(scene, { sky: '#8ED1FC' });
  const { B, root } = k;
  const rand = rng(7);
  const box = (x1, x2, y1, y2, z1, z2, color, rot, solid) => k.box(x1, x2, y1, y2, z1, z2, color, { rot, solid });
  const thin = (x1, x2, y1, y2, z1, z2, color, rot) => box(x1, x2, y1, y2, z1, z2, color, rot, false);
  const hold = (x1, x2, y, z, mat, kind, cp) => k.ledge(x1, x2, y, z, mat, { kind, cp });
  const potSpots = [];
  const stains = []; // [x, y, w, len] soot streaks under things that drip

  // ---- walls ----
  const facade = k.mesh(GEO.box, toon('#fff', { map: brickTex(PAL.brick, '#C9573D', [16 / 2.4, (ROOF - FLOOR0) / 1.6]) }));
  facade.scale.set(BX2 - BX1, ROOF - FLOOR0, 14);
  facade.position.set(0, (ROOF + FLOOR0) / 2, -7);
  facade.castShadow = false;
  box(BX1, BX2, 0, FLOOR0, -14, -0.02, PAL.shop);
  // corner quoins
  for (let y = FLOOR0, i = 0; y < ROOF - 0.6; y += 0.5, i++)
    for (const s of [-1, 1]) {
      const w = i % 2 ? 0.55 : 0.85, x = s < 0 ? BX1 : BX2 - w;
      box(x, x + w, y + 0.03, y + 0.47, 0, 0.05, PAL.stone);
    }

  function band(y, x1 = BX1, x2 = BX2, grab = true) {
    box(x1 - 0.1, x2 + 0.1, y - 0.22, y, 0, 0.2, PAL.stone);
    box(x1 - 0.1, x2 + 0.1, y - 0.3, y - 0.22, 0, 0.12, PAL.stone);
    if (grab) hold(x1 + 0.05, x2 - 0.05, y, 0.2, 'stone');
  }

  // ---- windows ----
  function windowAt(bx, y0, o = {}) {
    const W = o.small ? 0.7 : 1.2;
    const oy1 = y0 + (o.small ? 1.35 : 0.97), oy2 = y0 + (o.small ? 2.1 : 2.42);
    if (o.bricked) {
      box(bx - W / 2, bx + W / 2, oy1, oy2, -0.01, 0.015, PAL.brickOld);
      box(bx - W / 2 - 0.12, bx + W / 2 + 0.12, oy2, oy2 + 0.16, 0, 0.05, PAL.stone);
      return;
    }
    const glass = PAL.glass[Math.floor(rand() * 3)];
    box(bx - W / 2, bx + W / 2, oy1, oy2, -0.02, 0.02, glass);
    if (!o.boarded) {
      if (rand() < 0.55) {
        const cc = PAL.curtain[Math.floor(rand() * PAL.curtain.length)];
        const left = rand() < 0.5;
        box(left ? bx - W / 2 : bx + W / 2 - W * 0.38, left ? bx - W / 2 + W * 0.38 : bx + W / 2, oy1 + 0.05, oy2, 0.02, 0.03, cc);
      }
      B.add('box', bx - W * 0.15, (oy1 + oy2) / 2 + 0.15, 0.035, 0.05, 0.6, 0.01, '#FFFFFF', [0, 0, -0.6]);
      B.add('box', bx - W * 0.02, (oy1 + oy2) / 2 + 0.2, 0.035, 0.025, 0.4, 0.01, '#FFFFFF', [0, 0, -0.6]);
    }
    const f = 0.07;
    box(bx - W / 2 - f, bx - W / 2, oy1, oy2, 0, 0.09, PAL.frame);
    box(bx + W / 2, bx + W / 2 + f, oy1, oy2, 0, 0.09, PAL.frame);
    box(bx - W / 2 - f, bx + W / 2 + f, oy2, oy2 + f, 0, 0.09, PAL.frame);
    if (!o.small && !o.boarded) {
      box(bx - W / 2, bx + W / 2, y0 + 1.62, y0 + 1.7, 0, 0.1, PAL.frame);
      hold(bx - W / 2 + 0.06, bx + W / 2 - 0.06, y0 + 1.7, 0.1, 'wood');
    }
    box(bx - W / 2 - 0.18, bx + W / 2 + 0.18, oy2 + f, oy2 + f + 0.18, 0, 0.15, PAL.stone);
    if (!o.boarded) hold(bx - W / 2 - 0.12, bx + W / 2 + 0.12, oy2 + f + 0.18, 0.15, 'stone');
    const sy = oy1;
    if (o.boarded) {
      box(bx - W / 2 - 0.05, bx + W / 2 + 0.05, oy1 - 0.02, oy2 + 0.02, 0.02, 0.07, PAL.wood);
      B.add('box', bx, (oy1 + oy2) / 2, 0.08, 0.1, 1.75, 0.03, '#A97C48', [0, 0, 0.7]);
      B.add('box', bx, (oy1 + oy2) / 2, 0.085, 0.1, 1.75, 0.03, '#A97C48', [0, 0, -0.7]);
      return;
    }
    if (o.loose) looseLedge(bx - W / 2 - 0.2, bx + W / 2 + 0.2, sy, 0.22);
    else {
      box(bx - W / 2 - 0.2, bx + W / 2 + 0.2, sy - 0.11, sy, 0, 0.22, PAL.stone);
      if (!o.flower) hold(bx - W / 2 - 0.14, bx + W / 2 + 0.14, sy, 0.22, 'stone');
      stains.push([bx - W / 2 + 0.1, sy - 0.11, W - 0.2, 0.5 + rand() * 0.6]);
    }
    if (o.flower) {
      box(bx - W / 2 + 0.02, bx + W / 2 - 0.02, sy, sy + 0.22, 0.02, 0.26, PAL.wood);
      hold(bx - W / 2 + 0.06, bx + W / 2 - 0.06, sy + 0.22, 0.26, 'wood');
      for (let i = 0; i < 5; i++) {
        const px = bx - W / 2 + 0.15 + i * (W - 0.3) / 4;
        B.add('sph', px, sy + 0.32 + rand() * 0.06, 0.14, 0.22, 0.24, 0.2, PAL.plant);
        if (rand() < 0.6) B.add('sph', px + 0.04, sy + 0.42, 0.2, 0.08, 0.08, 0.08, rand() < 0.5 ? '#FF5C8A' : '#FFFFFF');
      }
      potSpots.push([bx + 0.3, sy + 0.3]);
    }
    if (o.shutters) for (const s of [-1, 1]) {
      const x = bx + s * (W / 2 + 0.1 + W * 0.25);
      box(x - W * 0.24, x + W * 0.24, oy1, oy2, 0, 0.04, o.shutters);
      for (let y = oy1 + 0.1; y < oy2 - 0.05; y += 0.12) B.add('box', x, y, 0.045, W * 0.42, 0.03, 0.015, '#' + new THREE.Color(o.shutters).multiplyScalar(0.7).getHexString(), [0.4, 0, 0]);
    }
    if (o.grille) {
      for (let x = bx - W / 2 + 0.1; x < bx + W / 2; x += 0.2) B.add('cyl', x, (oy1 + oy2) / 2, 0.16, 0.025, oy2 - oy1, 0.025, PAL.metal);
      for (const y of [oy1 + 0.5, oy1 + 1.1]) { box(bx - W / 2 - 0.04, bx + W / 2 + 0.04, y - 0.03, y + 0.03, 0.12, 0.2, PAL.metal); hold(bx - W / 2, bx + W / 2, y + 0.03, 0.2, 'metal'); }
    }
    if (o.juliet) {
      box(bx - W / 2 - 0.12, bx + W / 2 + 0.12, sy + 0.95, sy + 1.0, 0.3, 0.36, PAL.metal);
      for (let x = bx - W / 2 - 0.1; x <= bx + W / 2 + 0.11; x += 0.14) box(x - 0.012, x + 0.012, sy, sy + 0.95, 0.31, 0.335, PAL.metal);
      for (const s of [-1, 1]) box(bx + s * (W / 2 + 0.1) - 0.02, bx + s * (W / 2 + 0.1) + 0.02, sy + 0.95, sy + 1.0, 0, 0.32, PAL.metal);
      hold(bx - W / 2 - 0.08, bx + W / 2 + 0.08, sy + 1.0, 0.36, 'metal');
      k.solidBox(bx - W / 2 - 0.12, bx + W / 2 + 0.12, sy, sy + 1, 0.36);
    }
    if (o.awning) awningAt(bx, oy2 + 0.08, W + 0.3, o.awning);
    if (o.ac) acUnit(bx + (o.acOff ?? 0), sy);
    if (o.small) vent(bx, y0 + 0.75, 0.45, 0.3);
    if (o.plantPot) {
      B.add('cyl', bx + 0.35, sy + 0.1, 0.12, 0.16, 0.2, 0.16, '#D9764A');
      B.add('sph', bx + 0.35, sy + 0.28, 0.12, 0.24, 0.26, 0.2, PAL.plant);
      potSpots.push([bx + 0.35, sy + 0.1]);
    }
    if (o.cat) {
      B.add('sph', bx - 0.25, sy + 0.2, 0.06, 0.26, 0.3, 0.12, '#1C1C1C');
      B.add('sph', bx - 0.25, sy + 0.44, 0.06, 0.18, 0.17, 0.12, '#1C1C1C');
      B.add('box', bx - 0.3, sy + 0.54, 0.06, 0.05, 0.08, 0.04, '#1C1C1C', [0, 0, 0.3]);
      B.add('box', bx - 0.2, sy + 0.54, 0.06, 0.05, 0.08, 0.04, '#1C1C1C', [0, 0, -0.3]);
    }
  }

  const stripes = (a, b) => { const t = canvasTex(128, 32, (g, w, h) => { for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? b : a; g.fillRect(i * w / 8, 0, w / 8, h); } }); t.wrapS = THREE.RepeatWrapping; return t; };
  function awningAt(cx, y, w, colors) {
    const tex = stripes(...colors); tex.repeat.set(w / 1.2, 1);
    const m = k.mesh(GEO.box, toon('#fff', { map: tex }));
    m.scale.set(w, 0.04, 0.62); m.position.set(cx, y + 0.18, 0.28); m.rotation.x = 0.62;
    for (const s of [-1, 1]) B.add('box', cx + s * w / 2, y + 0.1, 0.27, 0.025, 0.025, 0.62, PAL.metal, [-0.95, 0, 0]);
    box(cx - w / 2, cx + w / 2, y - 0.08, y - 0.02, 0.5, 0.56, colors[0]);
    hold(cx - w / 2 + 0.05, cx + w / 2 - 0.05, y - 0.02, 0.56, 'plastic');
    k.solidBox(cx - w / 2, cx + w / 2, y - 0.1, y + 0.45, 0.56);
  }

  function acUnit(x, sy) {
    const w = 0.72, h = 0.46, d = 0.58;
    box(x - w / 2, x + w / 2, sy + 0.01, sy + h, 0, d, PAL.ac);
    for (let i = 0; i < 5; i++) box(x - w / 2 + 0.08, x + w / 2 - 0.08, sy + 0.08 + i * 0.07, sy + 0.1 + i * 0.07, d, d + 0.01, PAL.acDark);
    // L-brackets: an arm under the unit and a diagonal strut back to the wall
    const L = Math.hypot(0.42, 0.48), th = Math.atan2(0.48, 0.42);
    for (const bx of [x - 0.28, x + 0.28]) {
      box(bx - 0.02, bx + 0.02, sy - 0.03, sy + 0.01, 0, 0.52, PAL.metal);
      box(bx - 0.02, bx + 0.02, sy - 0.21 - L / 2, sy - 0.21 + L / 2, 0.24 - 0.02, 0.24 + 0.02, PAL.metal, [th, 0, 0]);
      box(bx - 0.05, bx + 0.05, sy - 0.5, sy - 0.36, 0, 0.02, PAL.metal);
    }
    B.add('cyl', x + 0.2, sy - 0.25, 0.05, 0.02, 0.4, 0.02, '#FFFFFF');
    hold(x - w / 2 + 0.05, x + w / 2 - 0.05, sy + h, d, 'metal');
    stains.push([x + 0.17, sy - 0.4, 0.07, 1.6 + rand()]);
  }

  function smallLedge(x, y, z, w, mat, color) {
    box(x - w / 2 - 0.05, x + w / 2 + 0.05, y - 0.3, y + 0.04, 0, 0.03, '#8A8C93');
    box(x - w / 2, x + w / 2, y - 0.08, y, 0, z, color);
    return hold(x - w / 2 + 0.02, x + w / 2 - 0.02, y, z, mat);
  }

  const looseTex = canvasTex(128, 32, (g, w, hh) => {
    g.fillStyle = PAL.stone; g.fillRect(0, 0, w, hh);
    g.strokeStyle = '#1C1C1C'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(10, 0); g.lineTo(30, 14); g.lineTo(22, 32); g.moveTo(80, 0); g.lineTo(70, 18); g.lineTo(96, 32); g.stroke();
  });
  function looseLedge(x1, x2, y, z) {
    const h = hold(x1 + 0.06, x2 - 0.06, y, z, 'stone', 'loose');
    const mesh = k.mesh(GEO.box, [toon(PAL.stone), toon(PAL.stone), toon('#D9CDB4'), toon(PAL.stone), toon('#fff', { map: looseTex }), toon(PAL.stone)]);
    mesh.scale.set(x2 - x1, 0.12, z);
    mesh.position.set((x1 + x2) / 2, y - 0.06, z / 2);
    mesh.rotation.z = 0.025;
    k.looseMesh(h, mesh);
    // hairline cracks zigzagging down from the loose stone
    for (const [cx, dir] of [[(x1 + x2) / 2 + 0.12, 1], [(x1 + x2) / 2 - 0.1, -1]]) {
      let px = cx, py = y - 0.12;
      for (let i = 0; i < 4; i++) {
        const nx = px + dir * (i % 2 ? -0.05 : 0.08), ny = py - 0.1 - 0.03 * i;
        B.add('box', (px + nx) / 2, (py + ny) / 2, 0.006, 0.018, Math.hypot(nx - px, ny - py) + 0.012, 0.004, '#1C1C1C', [0, 0, Math.atan2(px - nx, py - ny)]);
        px = nx; py = ny;
      }
    }
    return h;
  }

  function pipe(x, y1, y2, clamps, color = PAL.pipe) {
    B.add('cyl', x, (y1 + y2) / 2, 0.13, 0.14, y2 - y1, 0.14, color);
    k.solidCap(x, y1, x, y2, 0.07, 0.13);
    for (const y of clamps) {
      B.add('cyl', x, y, 0.13, 0.19, 0.1, 0.19, PAL.metal);
      hold(x - 0.1, x + 0.1, y + 0.05, 0.23, 'metal');
    }
  }

  function anchor(x, y) {
    B.add('box', x, y, 0.03, 0.34, 0.07, 0.06, PAL.metal, [0, 0, Math.PI / 4]);
    B.add('box', x, y, 0.03, 0.34, 0.07, 0.06, PAL.metal, [0, 0, -Math.PI / 4]);
    B.add('cyl', x, y, 0.08, 0.1, 0.12, 0.1, PAL.metal, [Math.PI / 2, 0, 0]);
    hold(x - 0.08, x + 0.08, y + 0.06, 0.14, 'metal');
  }

  function vent(x, y, w = 0.6, h = 0.4) {
    box(x - w / 2, x + w / 2, y - h, y, 0, 0.06, '#BFC3C9');
    for (let i = 1; i < 5; i++) box(x - w / 2 + 0.05, x + w / 2 - 0.05, y - h + i * h / 5 - 0.015, y - h + i * h / 5 + 0.015, 0.06, 0.08, PAL.metal);
    box(x - w / 2 - 0.03, x + w / 2 + 0.03, y, y + 0.06, 0, 0.14, '#BFC3C9');
    hold(x - w / 2 + 0.02, x + w / 2 - 0.02, y + 0.06, 0.14, 'metal');
  }

  function railing(x1, x2, y, z, cp) {
    thin(x1, x2, y + 0.98, y + 1.05, z - 0.05, z + 0.03, PAL.metal);
    for (let x = x1; x <= x2 + 0.01; x += 0.28) thin(x - 0.015, x + 0.015, y, y + 0.98, z - 0.03, z, PAL.metal);
    for (const sx of [x1, x2]) {
      thin(sx - 0.02, sx + 0.02, y + 0.98, y + 1.05, 0, z, PAL.metal);
      for (let zz = 0.3; zz < z; zz += 0.3) thin(sx - 0.015, sx + 0.015, y, y + 1, zz - 0.015, zz + 0.015, PAL.metal);
    }
    return hold(x1 + 0.05, x2 - 0.05, y + 1.05, z + 0.03, 'metal', 'normal', cp);
  }

  // sagging cable between two points: two straight holds meeting at the low point
  function cable(x1, y1, x2, y2, sag, z = 0.12) {
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2 - sag;
    for (const [ax, ay, bx, by] of [[x1, y1, mx, my], [mx, my, x2, y2]]) {
      const len = Math.hypot(bx - ax, by - ay), a = Math.atan2(by - ay, bx - ax);
      B.add('cyl', (ax + bx) / 2, (ay + by) / 2, z, 0.035, len, 0.035, '#1C1C1C', [0, 0, a - Math.PI / 2]);
      k.hold(ax, ay + 0.02, bx, by + 0.02, z, 'plastic');
    }
    for (const [x, y] of [[x1, y1], [x2, y2]]) B.add('box', x, y, 0.06, 0.08, 0.08, 0.12, PAL.metal);
  }

  const textMesh = (w, h, pw, ph, draw, mat = 'toon') => {
    const tex = canvasTex(pw, ph, draw);
    return new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat === 'basic' ? new THREE.MeshBasicMaterial({ map: tex, transparent: true }) : toon('#fff', { map: tex, transparent: true }));
  };

  // =========================================================
  // GROUND FLOOR — "STREET"
  // =========================================================
  hold(-14, 14, 0, 0.3, 'stone', 'normal', 0);
  box(-40, 40, -0.25, 0, 0, 3.6, PAL.sidewalk);
  box(-40, 40, -0.25, -0.05, 3.6, 3.85, '#BDB7AA');
  box(-40, 40, -0.4, -0.25, 3.85, 30, PAL.asphalt);
  for (let x = -38; x < 40; x += 4) box(x, x + 2, -0.25, -0.24, 9, 9.2, '#F6EFE0');
  for (let x = -38; x < 40; x += 1.5) box(x, x + 0.02, -0.0, 0.005, 0, 3.6, '#BDB7AA');

  // shopfront (bays 1-3)
  box(-4.6, 4.6, 0, 0.62, 0, 0.16, PAL.shop);
  hold(-4.5, 4.5, 0.62, 0.16, 'stone');
  for (const [a, b] of [[-4.5, -0.75], [0.75, 4.5]]) {
    box(a, b, 0.62, 2.8, -0.01, 0.04, PAL.glass[1]);
    for (let x = a; x <= b + 0.01; x += (b - a) / 3) box(x - 0.04, x + 0.04, 0.62, 2.8, 0, 0.1, PAL.shop);
  }
  box(-4.55, 4.55, 2.1, 2.18, 0, 0.12, PAL.shop);
  hold(-4.45, 4.45, 2.18, 0.12, 'metal');
  // shop interior: shelves of stuff
  for (const [a, b] of [[-4.3, -1], [1, 4.3]]) for (const y of [0.95, 1.45]) {
    box(a, b, y - 0.03, y, -0.3, -0.02, '#EDE6D6');
    for (let x = a + 0.1; x < b - 0.1; x += 0.16) box(x, x + 0.11, y, y + 0.18 + rand() * 0.12, -0.25, -0.12, ['#FF4D6D', '#FFE14D', '#7FD1FF', '#B8F28C', '#FFFFFF'][Math.floor(rand() * 5)]);
  }
  const open = textMesh(0.7, 0.3, 256, 110, (g, w, h) => {
    g.fillStyle = '#1C1C1C'; g.roundRect(4, 4, w - 8, h - 8, 20); g.fill();
    g.strokeStyle = '#FF4D6D'; g.lineWidth = 8; g.roundRect(14, 14, w - 28, h - 28, 14); g.stroke();
    g.fillStyle = '#FF4D6D'; g.font = `70px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('OPEN', w / 2, h / 2 + 4);
  }, 'basic');
  open.position.set(2.6, 1.85, 0.05); root.add(open);
  // door + push bar
  box(-0.7, 0.7, 0, 2.1, -0.01, 0.03, PAL.glass[0]);
  box(-0.7, 0.7, 2.18, 2.8, -0.01, 0.03, PAL.glass[2]);
  box(-0.04, 0.04, 0, 2.1, 0, 0.06, PAL.shop);
  box(-0.55, 0.55, 1.0, 1.06, 0.06, 0.14, '#C9CCD2');
  for (const x of [-0.5, 0.5]) box(x - 0.02, x + 0.02, 0.97, 1.09, 0, 0.1, '#C9CCD2');
  hold(-0.5, 0.5, 1.06, 0.14, 'metal');
  // awning
  const awn = stripes('#FF4D6D', '#FFFFFF'); awn.repeat.set(4, 1);
  const awning = k.mesh(GEO.box, toon('#fff', { map: awn }));
  awning.scale.set(9.2, 0.06, 0.74);
  awning.position.set(0, 3.2, 0.29);
  awning.rotation.x = 0.62;
  box(-4.6, 4.6, 2.9, 2.98, 0.54, 0.62, PAL.shop);
  for (let x = -4.55; x < 4.6; x += 0.575) box(x, x + 0.3, 2.82, 2.9, 0.58, 0.6, (Math.round((x + 4.55) / 0.575) % 2) ? '#FFFFFF' : '#FF4D6D');
  for (const s of [-4.58, 4.58]) B.add('box', s, 3.16, 0.31, 0.03, 0.03, 0.7, PAL.shop, [0.62, 0, 0]);
  hold(-4.5, 4.5, 2.98, 0.62, 'metal');
  [[2.82, 2.98, 0.62], [2.98, 3.15, 0.44], [3.15, 3.3, 0.26], [3.3, 3.45, 0.1]].forEach(([a, b, z]) => k.solidBox(-4.6, 4.6, a, b, z));
  // sign
  const sign = canvasTex(1024, 128, (g, w, h) => {
    g.fillStyle = '#1C1C1C'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#FFFFFF'; g.font = `88px ${FONT}`; g.textBaseline = 'middle';
    g.fillText('CORNER DELI', 40, h / 2 + 4);
    g.fillStyle = '#FF4D6D'; g.fillRect(w - 300, 16, 260, h - 32);
    g.fillStyle = '#FFFFFF'; g.fillText('24H', w - 260, h / 2 + 4);
  });
  const signM = k.mesh(GEO.box, [toon('#1C1C1C'), toon('#1C1C1C'), toon('#1C1C1C'), toon('#1C1C1C'), toon('#fff', { map: sign }), toon('#1C1C1C')]);
  signM.scale.set(7.2, 0.62, 0.18);
  signM.position.set(0, 3.72, 0.09);
  hold(-3.55, 3.55, 4.03, 0.18, 'wood');

  // bay 0: apartment entrance
  box(-6.6, -5.4, 0, 2.5, -0.01, 0.03, '#2FA58F');
  box(-6.7, -5.3, 2.5, 2.58, 0, 0.08, PAL.frame);
  box(-6.8, -5.2, 2.7, 2.82, 0, 0.75, PAL.shop);
  hold(-6.74, -5.26, 2.82, 0.75, 'metal');
  for (const s of [-1, 1]) B.add('cyl', -6 + s * 0.55, 2.75, 0.68, 0.025, 0.12, 0.025, PAL.metal);
  box(-6.05, -5.95, 0.95, 1.4, 0.03, 0.06, '#C9CCD2');
  const num = textMesh(0.42, 0.2, 128, 64, (g, w, h) => {
    g.fillStyle = '#2B5CE6'; g.fillRect(0, 0, w, h); g.strokeStyle = '#FFF'; g.lineWidth = 5; g.strokeRect(5, 5, w - 10, h - 10);
    g.fillStyle = '#FFF'; g.font = `40px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('117', w / 2, h / 2 + 2);
  });
  num.position.set(-6, 3.25, 0.01); root.add(num);
  box(-4.95, -4.75, 1.25, 1.55, 0, 0.08, PAL.ac);
  hold(-4.95, -4.75, 1.55, 0.08, 'plastic');
  // mailboxes
  for (let i = 0; i < 6; i++) { const x = -7.45 + (i % 3) * 0.2, y = 1.05 + Math.floor(i / 3) * 0.24; box(x, x + 0.18, y, y + 0.22, 0, 0.1, '#8A8C93'); box(x + 0.03, x + 0.15, y + 0.15, y + 0.17, 0.1, 0.105, '#1C1C1C'); }
  hold(-7.45, -6.87, 1.53, 0.1, 'metal');
  // CCTV
  box(-6.98, -6.92, 3.05, 3.4, 0, 0.12, PAL.metal);
  B.add('box', -6.95, 3.0, 0.22, 0.12, 0.12, 0.3, '#FFFFFF', [0.3, 0, 0]);
  B.add('cyl', -6.95, 2.96, 0.38, 0.07, 0.04, 0.07, '#1C1C1C', [Math.PI / 2 + 0.3, 0, 0]);
  // lamp bracket
  box(-7.3, -7.24, 3.2, 3.6, 0, 0.5, PAL.metal);
  B.add('sph', -7.27, 3.12, 0.5, 0.2, 0.2, 0.2, '#FFFFFF');
  hold(-7.34, -7.2, 3.6, 0.5, 'metal');
  // posters on the pier
  const posters = [['LOST CAT', '#FFE14D', '#1C1C1C'], ['GIG FRI', '#FF4D6D', '#FFFFFF'], ['ROOM 4 RENT', '#FFFFFF', '#2B5CE6']];
  posters.forEach(([t, bg, fg], i) => {
    const p = textMesh(0.42, 0.56, 128, 170, (g, w, h) => {
      g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = fg; g.font = `24px ${FONT}`; g.textAlign = 'center';
      t.split(' ').forEach((s, j) => g.fillText(s, w / 2, 40 + j * 30));
      for (let j = 0; j < 4; j++) g.fillRect(16, 110 + j * 12, w - 32 - (j % 2) * 30, 5);
    });
    p.position.set(4.95 + i * 0.12, 0.35 + i * 0.5, 0.012 + i * 0.002); p.rotation.z = (i - 1) * 0.08;
    p.scale.setScalar(0.85);
    root.add(p);
  });

  // bay 4: service side — dumpster, meter box
  box(4.9, 7.4, 0.1, 1.25, 0.15, 1.45, '#2F9E6E');
  box(4.85, 7.45, 1.25, 1.31, 0.12, 1.5, '#23774F');
  hold(4.95, 7.35, 1.31, 1.5, 'metal');
  for (const x of [5.2, 7.1]) B.add('cyl', x, 0.07, 1.3, 0.12, 0.14, 0.12, '#1C1C1C', [0, 0, Math.PI / 2]);
  for (const [x, z, s] of [[7.9, 0.9, 0.5], [8.35, 1.25, 0.42], [7.7, 1.55, 0.36]]) B.add('ico', x, s * 0.4, z, s, s * 0.85, s, '#1C1C1C');
  box(5.6, 6.5, 1.7, 2.35, 0, 0.26, '#BFC3C9');
  box(5.65, 6.45, 1.78, 2.27, 0.26, 0.27, '#8A8C93');
  hold(5.64, 6.46, 2.35, 0.26, 'metal');
  vent(7.3, 3.45, 0.5, 0.35);
  const graf = textMesh(2.4, 1.2, 512, 256, (g, w, h) => {
    g.font = `italic 120px ${FONT}`; g.textBaseline = 'middle';
    g.lineWidth = 18; g.strokeStyle = '#1C1C1C'; g.strokeText('GRIP!', 30, h / 2);
    g.fillStyle = '#FF4D6D'; g.fillText('GRIP!', 30, h / 2);
    g.fillStyle = '#7FD1FF'; g.fillRect(40, h / 2 + 70, 380, 16);
  }, 'basic');
  graf.position.set(6.1, 3.05, 0.01); graf.scale.setScalar(0.8); graf.rotation.z = 0.06;
  root.add(graf);

  // street furniture
  const lampX = -10.5;
  B.add('cyl', lampX, 2.8, 3.1, 0.12, 5.6, 0.12, '#2B2F38');
  B.add('cyl', lampX, 0.2, 3.1, 0.24, 0.4, 0.24, '#2B2F38');
  B.add('box', lampX + 0.5, 5.55, 3.1, 1.0, 0.08, 0.08, '#2B2F38');
  B.add('cone8', lampX + 0.95, 5.4, 3.1, 0.45, 0.3, 0.45, '#2B2F38');
  B.add('sph', lampX + 0.95, 5.27, 3.1, 0.22, 0.1, 0.22, '#FFF3B0');
  // bike against the lamp post
  for (const dx of [-0.5, 0.5]) B.add('tor', lampX + 0.1 + dx, 0.34, 2.75, 0.68, 0.68, 0.68, '#1C1C1C');
  B.add('box', lampX + 0.1, 0.55, 2.75, 1.0, 0.04, 0.04, '#00C48C', [0, 0, 0.3]);
  B.add('box', lampX + 0.1, 0.55, 2.75, 1.0, 0.04, 0.04, '#00C48C', [0, 0, -0.3]);
  B.add('box', lampX - 0.2, 0.85, 2.75, 0.22, 0.05, 0.1, '#1C1C1C');
  B.add('box', lampX + 0.55, 0.92, 2.75, 0.04, 0.04, 0.4, '#1C1C1C');
  // hydrant + cone
  B.add('cyl', 9.6, 0.35, 2.6, 0.26, 0.7, 0.26, '#E8372B');
  B.add('sph', 9.6, 0.72, 2.6, 0.27, 0.22, 0.27, '#E8372B');
  B.add('cyl', 9.6, 0.45, 2.6, 0.12, 0.12, 0.5, '#C02A20', [Math.PI / 2, 0, 0]);
  B.add('cone', -9.2, 0.35, 1.8, 0.4, 0.7, 0.4, '#FF7A1A');
  B.add('cyl', -9.2, 0.42, 1.8, 0.27, 0.1, 0.27, '#FFFFFF');
  B.add('box', -9.2, 0.03, 1.8, 0.5, 0.06, 0.5, '#FF7A1A');

  band(FLOOR0 + 0.1);

  // =========================================================
  // FLOORS 1–2 — EASY: regular bays, lots of features
  // =========================================================
  windowAt(-6, F(1), { plantPot: true, shutters: '#3BB273' });
  windowAt(-3, F(1), { ac: true });
  windowAt(0, F(1), { flower: true });
  windowAt(3, F(1), { ac: true, acOff: 0.2 });
  windowAt(6, F(1), { cat: true, grille: true });
  windowAt(-6, F(2), { ac: true });
  windowAt(-3, F(2), { flower: true });
  windowAt(0, F(2), { ac: true, acOff: -0.2 });
  windowAt(3, F(2), { awning: ['#2B5CE6', '#FFFFFF'] });
  windowAt(6, F(2), { ac: true });
  band(F(2) + 0.35);
  const clampsEasy = [];
  for (let y = 1.2; y < F(3) + 2.6; y += 0.9) clampsEasy.push(+y.toFixed(2));
  pipe(-7.4, 0.15, F(3) + 2.9, clampsEasy);
  B.add('cyl', -7.4, 0.12, 0.25, 0.22, 0.12, 0.3, PAL.pipe);
  // second downpipe on the right: rusted through above the 2nd floor
  pipe(7.75, 0.15, F(2) + 1.6, [1.6, 3.1, 4.6, 6.1, 7.6], '#8A8C93');
  B.add('cyl', 7.75, F(2) + 1.65, 0.13, 0.16, 0.08, 0.16, '#6E7079', [0.4, 0, -0.3]);
  for (const y of [F(3) + 0.5, F(4) + 0.4]) box(7.68, 7.82, y, y + 0.05, 0, 0.2, PAL.metal);
  smallLedge(1.5, F(1) + 2.0, 0.3, 0.3, 'metal', PAL.metal);
  smallLedge(4.5, F(2) + 1.2, 0.3, 0.3, 'metal', PAL.metal);

  // HOTEL neon (unlit look, flickering)
  {
    const x1 = -4.8, x2 = -4.2, y1 = F(1) + 0.45, y2 = F(2) - 0.25;
    box(x1, x2, y1, y2, 0.12, 0.3, '#1C1C1C');
    for (const y of [y1 + 0.3, y2 - 0.3]) box(-4.55, -4.45, y - 0.04, y + 0.04, 0, 0.13, PAL.metal);
    hold(x1 + 0.04, x2 - 0.04, y2, 0.3, 'metal');
    const neon = textMesh(0.5, y2 - y1 - 0.12, 96, 512, (g, w, h) => {
      g.font = `82px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.shadowColor = '#FF4D6D'; g.shadowBlur = 18; g.fillStyle = '#FFD1DC';
      'HOTEL'.split('').forEach((c, i) => g.fillText(c, w / 2, 56 + i * 100));
    }, 'basic');
    neon.position.set((x1 + x2) / 2, (y1 + y2) / 2, 0.305);
    root.add(neon);
    k.anim((dt, t) => {
      const f = Math.sin(t * 23) + Math.sin(t * 7.1) + Math.sin(t * 1.3) * 1.5;
      neon.material.opacity = f > 2.2 ? 0.25 : 1;
    });
  }

  // =========================================================
  // FLOOR 3 — BALCONY (checkpoint)
  // =========================================================
  const by = F(3);
  box(-4.6, 4.6, by - 0.2, by, 0, 0.72, PAL.stone);
  box(-4.6, 4.6, by - 0.3, by - 0.2, 0.05, 0.66, PAL.stone);
  for (let x = -4.2; x < 4.3; x += 1.4) {
    box(x - 0.1, x + 0.1, by - 0.75, by - 0.3, 0, 0.3, PAL.stone);
    box(x - 0.12, x + 0.12, by - 0.85, by - 0.75, 0, 0.18, PAL.stone);
    k.hold(x, by - 0.72, x, by - 0.36, 0.3, 'stone');
  }
  hold(-4.5, 4.5, by, 0.72, 'stone', 'normal', 1);
  railing(-4.55, 4.55, by, 0.68, 1);
  for (const bx of [-3, 0, 3]) {
    box(bx - 0.55, bx + 0.55, by, by + 2.5, -0.02, 0.02, PAL.glass[0]);
    box(bx - 0.6, bx - 0.55, by, by + 2.5, 0, 0.08, PAL.frame);
    box(bx + 0.55, bx + 0.6, by, by + 2.5, 0, 0.08, PAL.frame);
    box(bx - 0.02, bx + 0.02, by, by + 2.5, 0, 0.06, PAL.frame);
    box(bx - 0.55, bx + 0.55, by + 1.68, by + 1.75, 0, 0.1, PAL.frame);
    hold(bx - 0.5, bx + 0.5, by + 1.75, 0.1, 'wood');
    box(bx - 0.75, bx + 0.75, by + 2.5, by + 2.72, 0, 0.15, PAL.stone);
    hold(bx - 0.7, bx + 0.7, by + 2.72, 0.15, 'stone');
  }
  for (const x of [-4.1, -3.7, 2.4]) { B.add('cyl', x, by + 0.15, 0.35, 0.2, 0.3, 0.24, '#D9764A'); B.add('sph', x, by + 0.4, 0.35, 0.3, 0.36, 0.28, PAL.plant); }
  box(-1.9, -1.86, by, by + 0.5, 0.36, 0.4, PAL.metal);
  box(-2.3, -1.5, by + 0.45, by + 0.5, 0.15, 0.6, '#FF8FB1');
  ['#FFFFFF', '#7FD1FF', '#FF4D6D', '#B8F28C'].forEach((c, i) => box(0.8 + i * 0.45, 1.1 + i * 0.45, by + 0.45, by + 0.95, 0.65, 0.68, c));
  // satellite dish on the balcony rail post
  B.add('sph', 4.35, by + 1.55, 0.5, 0.55, 0.55, 0.14, '#EDEDED', [0.3, -0.4, 0]);
  B.add('box', 4.42, by + 1.25, 0.5, 0.04, 0.5, 0.04, PAL.metal);
  windowAt(-6, F(3), { plantPot: true });
  windowAt(6, F(3), { ac: true });
  band(F(3) - 0.3, BX1, -4.6, false);
  band(F(3) - 0.3, 4.6, BX2, false);

  // =========================================================
  // FLOORS 4–5 — MEDIUM: sparser rhythm, crumbling sills, a broken pipe
  // =========================================================
  windowAt(-6, F(4), { juliet: true });
  windowAt(-3, F(4), { small: true });
  windowAt(0, F(4), { loose: true });
  windowAt(3, F(4), { small: true });
  windowAt(6, F(4), { ac: true, shutters: '#2B5CE6' });
  windowAt(-6, F(5), { loose: true });
  windowAt(-3, F(5), { small: true });
  windowAt(0, F(5), { ac: true });
  windowAt(3, F(5), { small: true });
  windowAt(6, F(5), { boarded: true });
  pipe(-7.4, F(4) + 0.2, F(4) + 2.3, [F(4) + 0.5, F(4) + 1.8]);
  B.add('cyl', -7.4, F(4) + 2.35, 0.13, 0.16, 0.1, 0.16, '#1C7A69', [0.3, 0, 0.2]);
  pipe(-7.4, F(5) + 0.9, F(9) - 0.2, [F(5) + 1.2, F(5) + 2.5]);
  for (const [a, b] of [[-8, -5.4], [-3.9, -1.3], [0.9, 3.6], [5.2, 8]]) band(F(4) + 0.25, a, b);
  for (const [a, b] of [[-7.2, -4.4], [-2.4, 0.6], [2.2, 4.9]]) band(F(5) + 0.25, a, b);
  anchor(-0.4, F(4) + 0.2); anchor(6.3, F(5) + 0.2);
  looseLedge(1.4, 1.8, F(5) + 1.0, 0.16);
  smallLedge(4.6, F(4) + 2.1, 0.25, 0.25, 'metal', PAL.metal);
  cable(-7.3, F(5) + 2.75, -4.5, F(5) + 2.65, 0.32);
  // junction box + conduit feeding the fire escape lamp
  box(5.2, 5.6, F(5) + 0.7, F(5) + 0.98, 0, 0.18, '#BFC3C9');
  box(5.25, 5.55, F(5) + 0.75, F(5) + 0.93, 0.18, 0.19, '#8A8C93');
  hold(5.24, 5.56, F(5) + 0.98, 0.18, 'metal');
  B.add('box', 5.95, F(5) + 0.84, 0.04, 0.7, 0.05, 0.05, '#8A8C93');
  B.add('box', 6.3, F(5) + 1.9, 0.04, 0.05, 2.1, 0.05, '#8A8C93');
  for (const y of [F(5) + 1.45, F(5) + 2.25]) { box(6.2, 6.4, y - 0.06, y, 0, 0.13, PAL.metal); hold(6.21, 6.39, y, 0.13, 'metal'); }
  // satellite dish on a wall bracket
  box(7.2, 7.3, F(5) + 1.5, F(5) + 1.6, 0, 0.42, PAL.metal);
  hold(7.18, 7.32, F(5) + 1.6, 0.42, 'metal');
  B.add('sph', 7.25, F(5) + 1.95, 0.45, 0.62, 0.62, 0.16, '#EDEDED', [0.35, 0.3, 0]);
  B.add('cyl', 7.25, F(5) + 1.95, 0.62, 0.04, 0.3, 0.04, PAL.metal, [Math.PI / 2, 0, 0]);

  // =========================================================
  // FLOOR 6 — FIRE ESCAPE
  // =========================================================
  band(F(6) + 0.1);
  windowAt(-6, F(6), { awning: ['#FFE14D', '#1C1C1C'] });
  windowAt(-3, F(6), { ac: true });
  windowAt(0, F(6), { flower: true });
  windowAt(3, F(6), {});
  windowAt(6, F(6), {});
  const FE1 = 2.0, FE2 = 7.7;
  function platform(y, cp) {
    box(FE1, FE2, y - 0.08, y, 0, 1.15, '#2B2F38');
    for (let x = FE1 + 0.1; x < FE2; x += 0.2) box(x, x + 0.02, y - 0.1, y - 0.08, 0.05, 1.1, '#1C1C1C');
    hold(FE1 + 0.1, FE2 - 0.1, y, 1.15, 'metal', 'normal', cp);
    railing(FE1, FE2, y, 1.12, cp);
    for (const x of [FE1 + 0.3, FE2 - 0.3]) box(x - 0.03, x + 0.03, y - 0.6, y - 0.08, 0, 0.1, '#2B2F38', [0.9, 0, 0]);
  }
  platform(F(6), -1);
  platform(F(7), 2);
  {
    const y1 = F(6), y2 = F(7), x1 = FE1 + 0.5, x2 = FE2 - 1.0, n = 11;
    const len = Math.hypot(x2 - x1, y2 - y1), ang = Math.atan2(y2 - y1, x2 - x1);
    for (const z of [0.15, 0.85]) B.add('box', (x1 + x2) / 2, (y1 + y2) / 2, z, len, 0.08, 0.04, '#2B2F38', [0, 0, ang]);
    for (let i = 1; i < n; i++) {
      const t = i / n, x = x1 + (x2 - x1) * t, y = y1 + (y2 - y1) * t;
      thin(x - 0.14, x + 0.14, y - 0.03, y, 0.15, 0.85, '#2B2F38');
      if (i % 2 === 0) hold(x - 0.12, x + 0.12, y, 0.85, 'metal');
    }
  }
  {
    const lx = 6.8;
    for (const dx of [-0.22, 0.22]) thin(lx + dx - 0.02, lx + dx + 0.02, F(6) - 1.4, F(6), 1.0, 1.06, '#2B2F38');
    for (let y = F(6) - 1.3; y < F(6) - 0.1; y += 0.3) { thin(lx - 0.22, lx + 0.22, y - 0.03, y, 1.0, 1.06, '#2B2F38'); hold(lx - 0.18, lx + 0.18, y, 1.06, 'metal'); }
  }
  // potted herbs on the top landing
  for (const x of [2.5, 2.9]) { B.add('cyl', x, F(7) + 0.13, 0.7, 0.2, 0.26, 0.2, '#D9764A'); B.add('sph', x, F(7) + 0.36, 0.7, 0.28, 0.3, 0.26, PAL.plant); }

  // =========================================================
  // FLOORS 7–8 — HARD: blank ghost-sign wall, sparse hardware
  // =========================================================
  const MX1 = -4.6, MX2 = BX2, MY1 = F(7) + 0.1, MY2 = ROOF - 0.35;
  const mr = rng(5);
  const mural = canvasTex(1024, 512, (g, w, h) => {
    g.fillStyle = '#D35F45'; g.fillRect(0, 0, w, h);
    g.globalAlpha = 0.85;
    g.fillStyle = '#3D5AFE'; g.fillRect(0, 70, w, 20); g.fillRect(0, h - 90, w, 20);
    g.fillStyle = '#F6EFE0';
    g.font = `210px ${FONT}`; g.textBaseline = 'middle'; g.textAlign = 'center';
    g.fillText('BOLT COLA', w / 2, h / 2 - 20);
    g.font = `56px ${FONT}`;
    g.fillText('ICE COLD  ·  5¢  ·  ICE COLD', w / 2, h / 2 + 120);
    g.globalAlpha = 0.25; g.fillStyle = '#E06A4C';
    for (let i = 0; i < 160; i++) g.fillRect(mr() * w, mr() * h, 40 + mr() * 120, 6 + mr() * 10);
  });
  const muralM = new THREE.Mesh(new THREE.PlaneGeometry(MX2 - MX1, MY2 - MY1), toon('#fff', { map: mural }));
  muralM.position.set((MX1 + MX2) / 2, (MY1 + MY2) / 2, 0.004);
  muralM.receiveShadow = true;
  root.add(muralM);
  windowAt(-6, F(7), { bricked: true });
  windowAt(-6, F(8), { bricked: true });
  box(5.45, 6.55, F(7), F(7) + 2.3, -0.01, 0.04, '#9A2E2E');
  box(5.4, 6.6, F(7) + 2.3, F(7) + 2.4, 0, 0.08, PAL.frame);
  box(6.3, 6.4, F(7) + 1.0, F(7) + 1.1, 0.04, 0.1, '#DADAD3');
  B.add('box', 3.6, (F(7) + 1.2 + ROOF - 0.5) / 2, 0.05, 0.08, ROOF - F(7) - 1.7, 0.08, '#8A8C93');
  for (const y of [25.05, 26.25, 28.65]) smallLedge(3.6, y, 0.16, 0.2, 'metal', PAL.metal);
  looseLedge(3.25, 3.65, 27.45, 0.16);
  vent(4.8, 25.65, 0.5, 0.35);
  vent(4.85, 28.05, 0.45, 0.35);
  anchor(4.8, 29.25);
  for (const x of [-4.5, -1.5, 1.6, 7.2]) anchor(x, F(8) - 0.05);
  for (const y of [26.85, 27.75]) {
    const x = y < 27 ? 4.85 : 6.55;
    box(x - 0.05, x + 0.05, y - 0.5, y, 0, 0.08, PAL.metal);
    box(x - 0.05, x + 0.05, y - 0.08, y, 0, 0.7, PAL.metal);
    box(x - 0.05, x + 0.05, y - 0.4, y - 0.08, 0.66, 0.7, PAL.metal);
    hold(x - 0.13, x + 0.13, y, 0.7, 'metal');
  }
  smallLedge(-1.2, 24.4, 0.2, 0.25, 'metal', PAL.metal);
  smallLedge(-3.4, 25.3, 0.2, 0.25, 'metal', PAL.metal);
  smallLedge(0.6, 26.0, 0.2, 0.25, 'metal', PAL.metal);
  smallLedge(-0.4, 28.4, 0.2, 0.25, 'metal', PAL.metal);
  looseLedge(-3.0, -2.6, 27.5, 0.16);
  cable(-4.6, ROOF - 0.9, 1.2, ROOF - 0.75, 0.55, 0.1);

  // =========================================================
  // ROOF — cornice + parapet (finish)
  // =========================================================
  box(BX1 - 0.3, BX2 + 0.3, ROOF - 0.3, ROOF + 0.1, 0, 0.55, PAL.stone);
  box(BX1 - 0.2, BX2 + 0.2, ROOF - 0.45, ROOF - 0.3, 0, 0.38, PAL.stone);
  for (let x = BX1; x <= BX2; x += 0.4) box(x - 0.08, x + 0.08, ROOF - 0.6, ROOF - 0.45, 0, 0.22, PAL.stone);
  hold(BX1 - 0.2, BX2 + 0.2, ROOF + 0.1, 0.55, 'stone');
  box(BX1 - 0.1, BX2 + 0.1, ROOF + 0.1, ROOF + 0.85, -0.5, 0.3, PAL.brick);
  const checker = canvasTex(64, 16, (g) => { for (let i = 0; i < 8; i++) for (let j = 0; j < 2; j++) { g.fillStyle = (i + j) % 2 ? '#1C1C1C' : '#FFFFFF'; g.fillRect(i * 8, j * 8, 8, 8); } });
  checker.magFilter = THREE.NearestFilter;
  checker.wrapS = THREE.RepeatWrapping; checker.repeat.set(16, 1);
  const finishM = k.mesh(GEO.box, toon('#fff', { map: checker }));
  finishM.scale.set(BX2 - BX1 + 0.4, 0.14, 0.9);
  finishM.position.set(0, ROOF + 0.92, -0.12);
  const finish = hold(BX1, BX2, ROOF + 0.99, 0.33, 'stone', 'finish');
  // rooftop: water tower, antenna, chimneys, stair hut, string lights
  const wtX = -2.5, wtZ = -4;
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(wtX + dx * 0.9 - 0.06, wtX + dx * 0.9 + 0.06, ROOF, ROOF + 2.2, wtZ + dz * 0.9 - 0.06, wtZ + dz * 0.9 + 0.06, PAL.metal);
  B.add('cyl', wtX, ROOF + 3.4, wtZ, 2.6, 2.4, 2.6, PAL.wood);
  for (const y of [2.5, 3.4, 4.3]) B.add('cyl', wtX, ROOF + y, wtZ, 2.64, 0.06, 2.64, PAL.metal);
  B.add('cone', wtX, ROOF + 5.0, wtZ, 2.8, 0.9, 2.8, '#8C6239');
  B.add('sph', wtX, ROOF + 5.5, wtZ, 0.2, 0.2, 0.2, '#8C6239');
  box(4.0, 4.06, ROOF, ROOF + 4.5, -2, -1.94, PAL.metal);
  for (let i = 0; i < 3; i++) box(3.6 - i * 0.1, 4.46 + i * 0.1, ROOF + 3.2 + i * 0.4, ROOF + 3.24 + i * 0.4, -2, -1.94, PAL.metal);
  const flag = k.mesh(GEO.box, toon('#FF4D6D'));
  flag.scale.set(0.9, 0.55, 0.02);
  flag.position.set(4.5, ROOF + 4.15, -1.97);
  for (const [x, z] of [[-6.4, -1.6], [6.6, -3.2]]) {
    box(x - 0.4, x + 0.4, ROOF, ROOF + 1.9, z - 0.4, z + 0.4, '#C4553B');
    box(x - 0.48, x + 0.48, ROOF + 1.9, ROOF + 2.05, z - 0.48, z + 0.48, PAL.stone);
    for (const dx of [-0.18, 0.18]) B.add('cyl', x + dx, ROOF + 2.25, z, 0.16, 0.4, 0.16, '#D9764A');
  }
  box(0.6, 2.8, ROOF, ROOF + 2.4, -3.8, -1.6, '#D6CDBA');
  box(0.45, 2.95, ROOF + 2.4, ROOF + 2.55, -3.9, -1.5, '#4A4F5C');
  box(1.3, 2.1, ROOF + 0.05, ROOF + 2.0, -1.6, -1.56, '#2B5CE6');
  {
    const n = 14, x1 = 4.03, y1 = ROOF + 4.3, x2 = wtX + 1.2, y2 = ROOF + 3.6;
    const cols = ['#FFE14D', '#FF4D6D', '#7FD1FF', '#B8F28C', '#FFFFFF'];
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = x1 + (x2 - x1) * t, y = y1 + (y2 - y1) * t - Math.sin(t * Math.PI) * 0.7, z = -2 + (wtZ + 1.2 + 2) * t;
      B.add('sph', x, y - 0.06, z, 0.1, 0.13, 0.1, cols[i % cols.length]);
      if (i < n) {
        const t2 = (i + 1) / n, xb = x1 + (x2 - x1) * t2, yb = y1 + (y2 - y1) * t2 - Math.sin(t2 * Math.PI) * 0.7, zb = -2 + (wtZ + 1.2 + 2) * t2;
        const m = new THREE.Vector3(xb - x, yb - y, zb - z), len = m.length();
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), m.normalize()), e = new THREE.Euler().setFromQuaternion(q);
        B.add('cyl', (x + xb) / 2, (y + yb) / 2, (z + zb) / 2, 0.015, len, 0.015, '#1C1C1C', [e.x, e.y, e.z]);
      }
    }
  }

  // ---- grime: soot under sills and AC drips, darker plinth ----
  {
    const W = 512, H = 1024, sx = W / (BX2 - BX1), sy = H / (ROOF - FLOOR0);
    const gr = rng(17);
    const tex = canvasTex(W, H, (g) => {
      const grad = g.createLinearGradient(0, H, 0, H - 140);
      grad.addColorStop(0, 'rgba(40,20,20,0.35)'); grad.addColorStop(1, 'rgba(40,20,20,0)');
      g.fillStyle = grad; g.fillRect(0, 0, W, H);
      for (const [x, y, w, len] of stains) {
        const px = (x - BX1) * sx, py = (ROOF - y) * sy;
        const lg = g.createLinearGradient(0, py, 0, py + len * sy);
        lg.addColorStop(0, 'rgba(30,16,16,0.32)'); lg.addColorStop(1, 'rgba(30,16,16,0)');
        g.fillStyle = lg;
        for (let i = 0; i < 4; i++) { const ww = (w * sx) * (0.3 + gr() * 0.5); g.fillRect(px + gr() * (w * sx - ww), py, ww, len * sy * (0.5 + gr() * 0.5)); }
      }
      for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(255,240,220,${0.05 + gr() * 0.08})`; g.fillRect(gr() * W, gr() * H, 10 + gr() * 40, 6 + gr() * 18); }
    });
    const gm = new THREE.Mesh(new THREE.PlaneGeometry(BX2 - BX1, ROOF - FLOOR0), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    gm.position.set(0, (ROOF + FLOOR0) / 2, 0.002);
    root.add(gm);
  }

  // =========================================================
  // SURROUNDINGS — neighbours, skyline, clouds
  // =========================================================
  function neighbour(x1, x2, h, color, winColor, seed) {
    const r = rng(seed);
    box(x1, x2, 0, h, -16, -1.4, color);
    box(x1 - 0.1, x2 + 0.1, h, h + 0.35, -16, -1.2, PAL.cream);
    for (let y = 1.5; y < h - 1.5; y += 3.0) for (let x = x1 + 1.2; x < x2 - 1; x += 2.4) {
      box(x - 0.55, x + 0.55, y, y + 1.4, -1.42, -1.36, r() < 0.2 ? '#FFE9C9' : winColor);
      box(x - 0.65, x + 0.65, y - 0.1, y, -1.42, -1.3, PAL.cream);
    }
  }
  neighbour(-30, -10, 14.5, '#4FB7A5', '#1E5C66', 3);
  neighbour(10, 28, 21, '#9C8CF5', '#3B2F8F', 9);
  neighbour(28, 44, 9, '#F7A072', '#7A3B22', 11);
  neighbour(-46, -30, 25, '#F2C1D1', '#7D3A5A', 13);
  B.build();

  const skyCols = ['#B9E3FB', '#A9DAF8', '#C7EAFC'];
  const sr = rng(21);
  for (let i = 0; i < 46; i++) {
    const w = 4 + sr() * 9, h = 10 + sr() * 38, x = -110 + i * 5 + sr() * 3, z = -45 - sr() * 30;
    const m = new THREE.Mesh(GEO.box, new THREE.MeshBasicMaterial({ color: skyCols[i % 3] }));
    m.scale.set(w, h, 4); m.position.set(x, h / 2 - 2, z);
    root.add(m);
  }
  const clouds = [];
  for (let i = 0; i < 9; i++) {
    const g = new THREE.Group();
    const n = 3 + Math.floor(sr() * 3);
    for (let j = 0; j < n; j++) {
      const s = new THREE.Mesh(GEO.sph, toon('#FFFFFF'));
      const r = 1.6 + sr() * 1.6;
      s.scale.set(r * 1.4, r, r);
      s.position.set(j * 1.9 - n, sr() * 0.6, 0);
      g.add(s);
    }
    g.position.set(-50 + sr() * 100, 8 + sr() * 40, -26 - sr() * 8);
    clouds.push(g);
    root.add(g);
  }
  k.anim((dt, t) => {
    for (const c of clouds) { c.position.x += dt * 0.6; if (c.position.x > 60) c.position.x = -60; }
    flag.rotation.y = Math.sin(t * 3) * 0.15;
  });

  flock(k, [[3.3, F(2) + 0.97, 0.14], [3.6, F(2) + 0.97, 0.16], [-2.7, F(4) + 1.35, 0.16], [5.6, ROOF + 0.1, 0.5], [6.1, ROOF + 0.1, 0.6], [-5.2, F(3) - 0.3, 0.12], [-5.5, F(6) + 0.1, 0.12]]);

  // event: someone's flower pot gets knocked off a sill above you
  dropper(k, { spots: () => potSpots, make: () => {
    const g = new THREE.Group();
    const p = k.mesh(GEO.cyl, toon('#D9764A'), g); p.scale.set(0.2, 0.22, 0.2);
    const l = k.mesh(GEO.sph, toon(PAL.plant), g); l.scale.set(0.3, 0.3, 0.26); l.position.y = 0.2;
    return g;
  } });

  return Object.assign(k, {
    name: 'BUILDING',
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
