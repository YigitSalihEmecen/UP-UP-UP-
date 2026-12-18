import * as THREE from 'three';
import { makeKit, toon, canvasTex, rng, GEO, FONT, flock, drift, dropper } from '../kit.js';
import { audioOut, honk } from '../audio.js';
import { makeWind } from '../wind.js';

const C = {
  lime: '#E7DDC8', limeLight: '#F2EBDC', limeDark: '#CFC3A8', granite: '#3B3634', alu: '#C7CDD5', aluLight: '#E4E8EE', aluDark: '#8E97A4',
  bronze: '#B07A35', bronzeDark: '#5E3F1E', steel: '#4A4F5C', ink: '#1C1C1C', glassDark: '#25303F',
  sidewalk: '#D3CEC3', curb: '#BDB7AA', asphalt: '#3A3A42', cream: '#F6EFE0', plant: '#3BB273', wood: '#C99A62',
  cab: '#FFC82E', red: '#E8372B', pink: '#FF4D6D', yellow: '#FFE14D', blue: '#3D5AFE', sky: '#8FD3FF',
};

// faces: podium, shaft, crown/mast. Each tier steps back from the street.
const PZ = 1.6, SZ = 0.8;
const PX = 9.5, SX = 6.25;
const TY = 10.4, FH = 3, DY = 31.4, PAR = 32.4, FENCE = PAR + 2.3, CTOP = 38.6;
const OBS = 43.2, CAP = 44.55, TOPY = 50.45;
const MR = 1.6, MZ = -MR;
const GUST_EVERY = 15, GUST_AT = 7, GUST_LEN = 3.6;
export const gustAt = t => { const p = ((t % GUST_EVERY) + GUST_EVERY) % GUST_EVERY - GUST_AT; return p > 0 && p < GUST_LEN ? Math.sin(Math.PI * p / GUST_LEN) ** 2 : 0; };
const sm = (a, b, v) => THREE.MathUtils.smoothstep(v, a, b);

// ---------- textures ----------
function stoneTex(w, h, base, seed) {
  return canvasTex(256, 256, (g, W, H) => {
    const r = rng(seed);
    g.fillStyle = base; g.fillRect(0, 0, W, H);
    for (let row = 0; row < 4; row++) for (let c = -1; c < 3; c++) {
      g.fillStyle = r() < 0.5 ? `rgba(120,95,60,${0.03 + r() * 0.06})` : `rgba(255,255,255,${0.05 + r() * 0.08})`;
      g.fillRect(c * 128 + (row % 2 ? 64 : 0), row * 64, 128, 64);
    }
    for (let i = 0; i < 1400; i++) { g.fillStyle = r() < 0.6 ? 'rgba(90,70,50,0.1)' : 'rgba(255,255,255,0.14)'; g.fillRect(r() * W, r() * H, 1 + r() * 2.5, 1 + r() * 2.5); }
    g.fillStyle = 'rgba(110,90,60,0.36)';
    for (let row = 0; row < 4; row++) { g.fillRect(0, row * 64, W, 2); for (let c = -1; c < 3; c++) g.fillRect(c * 128 + (row % 2 ? 64 : 0), row * 64, 2, 64); }
  }, [w / 2.4, h / 2.4]);
}
const glassMat = map => {
  const m = toon('#fff', { map });
  m.onBeforeCompile = sh => {
    sh.vertexShader = 'varying vec3 vWPos;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vec4 wp4 = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        wp4 = instanceMatrix * wp4;
      #endif
      vWPos = (modelMatrix * wp4).xyz;`);
    sh.fragmentShader = 'varying vec3 vWPos;\n' + sh.fragmentShader.replace('#include <opaque_fragment>', `
      vec3 gV = normalize(vViewPosition), gN = normalize(normal), gR = reflect(-gV, gN);
      vec3 gUp = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
      float gSky = dot(gR, gUp) * 0.5 + 0.5;
      float gCloud = sin(vWPos.x * 0.7 + gR.x * 4.0) * sin(vWPos.y * 0.45 - gR.y * 3.0 + 1.3);
      vec3 gRefl = mix(vec3(0.14, 0.22, 0.42), vec3(0.74, 0.85, 1.0), smoothstep(0.3, 0.9, gSky + gCloud * 0.12));
      float gFres = pow(1.0 - max(dot(gN, gV), 0.0), 3.0);
      float gBand = sin(vWPos.x * 0.8 + vWPos.y * 0.55 + gR.x * 7.0 - gR.y * 4.0);
      float gSheen = smoothstep(0.86, 0.99, gBand) * 0.22;
      outgoingLight = mix(outgoingLight, gRefl, 0.3 + 0.5 * gFres) + gSheen;
      #include <opaque_fragment>`);
  };
  return m;
};
const glassTex = wet => canvasTex(64, 128, (g, W, H) => {
  const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#5B7CC4'); gr.addColorStop(0.55, '#26407F'); gr.addColorStop(1, '#192A5E');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  if (wet) {
    const r = rng(9);
    g.fillStyle = 'rgba(255,255,255,0.85)';
    for (let i = 0; i < 26; i++) { g.beginPath(); g.arc(r() * W, H * (0.08 + r() * 0.5), 3 + r() * 6, 0, 7); g.fill(); }
    g.fillStyle = 'rgba(230,248,255,0.6)';
    for (let i = 0; i < 7; i++) g.fillRect(4 + r() * (W - 8), H * (0.3 + r() * 0.3), 2, H * (0.2 + r() * 0.3));
  }
});
const sunburstTex = () => canvasTex(256, 128, (g, W, H) => {
  g.fillStyle = '#3A2716'; g.fillRect(0, 0, W, H);
  g.strokeStyle = '#E2B867'; g.lineWidth = 5;
  for (let i = 0; i <= 14; i++) { const a = Math.PI * i / 14; g.beginPath(); g.moveTo(W / 2, H); g.lineTo(W / 2 - Math.cos(a) * W, H - Math.sin(a) * W); g.stroke(); }
  g.fillStyle = '#E2B867'; g.beginPath(); g.arc(W / 2, H, 30, Math.PI, 0); g.fill();
  g.strokeStyle = '#B07A35'; g.lineWidth = 8; g.strokeRect(4, 4, W - 8, H - 8);
});
const textTex = (w, h, bg, fg, text, size, o = {}) => canvasTex(w, h, (g, W, H) => {
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  if (o.border) { g.strokeStyle = o.border; g.lineWidth = 8; g.strokeRect(10, 10, W - 20, H - 20); }
  g.fillStyle = fg; g.font = `${size}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  if (o.spacing) g.letterSpacing = o.spacing + 'px';
  g.fillText(text, W / 2, H / 2 + 4);
});
const mastTex = () => canvasTex(128, 128, (g, W, H) => {
  g.fillStyle = '#D8DDE3'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#2C3E66'; for (let x = 0; x < W; x += 32) g.fillRect(x + 9, 6, 14, H - 36);
  g.fillStyle = '#9AA3AF'; g.fillRect(0, H - 26, W, 4);
  g.fillStyle = 'rgba(255,255,255,0.25)'; for (let x = 0; x < W; x += 32) g.fillRect(x + 11, 10, 3, H - 46);
});
const windowsTex = () => canvasTex(64, 64, (g, W, H) => {
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(30,40,70,0.55)';
  for (let y = 4; y < H; y += 16) for (let x = 4; x < W; x += 16) g.fillRect(x, y, 9, 10);
});
const checkerTex = () => { const t = canvasTex(64, 32, g => { for (let i = 0; i < 8; i++) for (let j = 0; j < 4; j++) { g.fillStyle = (i + j) % 2 ? C.ink : '#fff'; g.fillRect(i * 8, j * 8, 8, 8); } }); t.magFilter = THREE.NearestFilter; return t; };
const stripeTex = (a, b, n = 8) => canvasTex(128, 32, (g, W, H) => { for (let i = 0; i < n; i++) { g.fillStyle = i % 2 ? b : a; g.fillRect(i * W / n, 0, W / n + 1, H); } });

export function build(scene) {
  const k = makeKit(scene, { sky: C.sky });
  const { B, root } = k;
  const rand = rng(350);
  const box = (x1, x2, y1, y2, z1, z2, color, rot) => k.box(x1, x2, y1, y2, z1, z2, color, { rot });
  const deco = (x1, x2, y1, y2, z1, z2, color, rot) => k.box(x1, x2, y1, y2, z1, z2, color, { rot, solid: false });
  const ledge = (x1, x2, y, z, mat, o) => k.ledge(x1, x2, y, z, mat, o);
  const fm = (map, side) => { const s = toon(side); return [s, s, s, s, toon('#fff', { map }), s]; };
  // one closed box from corner to corner; a parent with userData.off gets local coordinates
  const slab = (x1, x2, y1, y2, z1, z2, mat, parent = root) => {
    const m = k.mesh(GEO.box, mat, parent), o = parent.userData.off ?? [0, 0];
    m.scale.set(x2 - x1, y2 - y1, z2 - z1);
    m.position.set((x1 + x2) / 2 - o[0], (y1 + y2) / 2 - o[1], (z1 + z2) / 2);
    return m;
  };
  const wall = (x1, x2, y1, y2, z1, z2, seed, base = C.lime) => {
    const m = slab(x1, x2, y1, y2, z1, z2, toon('#fff', { map: stoneTex(x2 - x1, y2 - y1, base, seed) }));
    m.castShadow = false;
    k.solidBox(x1, x2, y1, y2, z2);
    return m;
  };
  const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), UP = new THREE.Vector3(0, 1, 0);
  const rod = (batch, ax, ay, az, bx, by, bz, r, color) => {
    _v.set(bx - ax, by - ay, bz - az);
    const len = _v.length();
    _e.setFromQuaternion(_q.setFromUnitVectors(UP, _v.normalize()));
    batch.add('cyl', (ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, r * 2, len, r * 2, color, [_e.x, _e.y, _e.z]);
  };
  const bb = (x1, x2, y1, y2, z1, z2, c) => B.add('box', (x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2, x2 - x1, y2 - y1, z2 - z1, c);
  const spandrel = (x1, x2, y1, y2, z) => {
    const w = x2 - x1, h = y2 - y1, cx = (x1 + x2) / 2, f = 0.05;
    bb(x1, x2, y1, y2, z, z + 0.015, C.aluDark);
    bb(x1, x2, y2 - f, y2, z, z + 0.06, C.alu);
    bb(x1, x2, y1, y1 + f, z, z + 0.06, C.alu);
    bb(x1, x1 + f, y1, y2, z, z + 0.05, C.alu);
    bb(x2 - f, x2, y1, y2, z, z + 0.05, C.alu);
    const tiers = 4, th = (h - 2 * f) * 0.62 / tiers;
    for (let i = 0; i < tiers; i++) {
      const hw = w * (0.34 - i * 0.07), ty = y1 + f + i * th;
      bb(cx - hw, cx + hw, ty, ty + th, z, z + 0.03 + i * 0.012, i % 2 ? C.alu : C.aluLight);
    }
    bb(cx - 0.018, cx + 0.018, y1 + f, y2 - f, z, z + 0.055, C.aluLight);
    const fx = w * 0.36;
    for (const sgn of [-1, 1]) for (let i = 0; i < 3; i++) {
      const x = cx + sgn * (fx + i * 0.045);
      if (Math.abs(x - cx) > w / 2 - f - 0.02) continue;
      bb(x - 0.012, x + 0.012, y1 + f, y2 - f, z, z + 0.035, C.alu);
    }
  };
  // textured boxes instanced, one draw call per material
  const insts = new Map();
  const inst = (mat, x1, x2, y1, y2, z1, z2, color = '#fff') => (insts.get(mat) ?? insts.set(mat, []).get(mat)).push([x1, x2, y1, y2, z1, z2, color]);
  const buildInst = () => {
    const m = new THREE.Matrix4(), p = new THREE.Vector3(), s = new THREE.Vector3(), q = new THREE.Quaternion(), c = new THREE.Color();
    for (const [mat, list] of insts) {
      const mesh = new THREE.InstancedMesh(GEO.box, mat, list.length);
      list.forEach(([x1, x2, y1, y2, z1, z2, col], i) => {
        mesh.setMatrixAt(i, m.compose(p.set((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2), q, s.set(x2 - x1, y2 - y1, z2 - z1)));
        mesh.setColorAt(i, c.set(col));
      });
      mesh.receiveShadow = true;
      root.add(mesh);
    }
  };
  const M = {
    glass: glassMat(glassTex(false)),
    wet: glassMat(glassTex(true)),
    shop: toon('#CFE9F7', { transparent: true, opacity: 0.22, depthWrite: false }),
  };
  const glassTint = () => ['#FFFFFF', '#E8EEFF', '#D6E0FA'][Math.floor(rand() * 3)];
  const potSpots = [];

  // ---------- recurring props ----------
  function acUnit(x, sy, fz) {
    const w = 0.7, h = 0.44, d = 0.52;
    box(x - w / 2, x + w / 2, sy, sy + h, fz, fz + d, C.cream);
    for (let i = 0; i < 4; i++) deco(x - w / 2 + 0.08, x + w / 2 - 0.08, sy + 0.08 + i * 0.08, sy + 0.11 + i * 0.08, fz + d, fz + d + 0.012, C.aluDark);
    const L = Math.hypot(0.38, 0.42), th = Math.atan2(0.42, 0.38);
    for (const bx of [x - 0.26, x + 0.26]) {
      deco(bx - 0.02, bx + 0.02, sy - 0.04, sy, fz, fz + 0.46, C.steel);
      deco(bx - 0.02, bx + 0.02, sy - 0.21 - L / 2, sy - 0.21 + L / 2, fz + 0.2, fz + 0.24, C.steel, [th, 0, 0]);
      deco(bx - 0.05, bx + 0.05, sy - 0.46, sy - 0.34, fz, fz + 0.02, C.steel);
    }
    ledge(x - w / 2 + 0.05, x + w / 2 - 0.05, sy + h, fz + d - 0.04, 'metal');
  }
  const looseTex = canvasTex(128, 32, (g, w, hh) => {
    g.fillStyle = C.limeDark; g.fillRect(0, 0, w, hh);
    g.strokeStyle = C.ink; g.lineWidth = 3;
    g.beginPath(); g.moveTo(12, 0); g.lineTo(30, 14); g.lineTo(22, 32); g.moveTo(84, 0); g.lineTo(72, 18); g.lineTo(98, 32); g.stroke();
  });
  function looseSill(x1, x2, y, z0) {
    const h = ledge(x1 + 0.05, x2 - 0.05, y, z0 + 0.12, 'stone', { kind: 'loose' });
    const s = toon(C.limeDark);
    const mesh = k.mesh(GEO.box, [s, s, toon('#E2D8C0'), s, toon('#fff', { map: looseTex }), s]);
    mesh.scale.set(x2 - x1, 0.1, 0.14);
    mesh.position.set((x1 + x2) / 2, y - 0.05, z0 + 0.07);
    mesh.rotation.z = 0.03;
    k.looseMesh(h, mesh);
    for (const [cx, dir] of [[(x1 + x2) / 2 + 0.12, 1], [(x1 + x2) / 2 - 0.1, -1]]) {
      let px = cx, py = y - 0.1;
      for (let i = 0; i < 3; i++) {
        const nx = px + dir * (i % 2 ? -0.05 : 0.07), ny = py - 0.12;
        B.add('box', (px + nx) / 2, (py + ny) / 2, z0 + 0.006, 0.016, Math.hypot(nx - px, ny - py) + 0.01, 0.006, C.ink, [0, 0, Math.atan2(px - nx, py - ny)]);
        px = nx; py = ny;
      }
    }
  }
  function floodlight(x, y, z0, lens) {
    deco(x - 0.04, x + 0.04, y - 0.18, y, z0, z0 + 0.03, C.steel);
    deco(x - 0.03, x + 0.03, y - 0.14, y - 0.08, z0, z0 + 0.16, C.steel);
    box(x - 0.2, x + 0.2, y - 0.08, y + 0.14, z0 + 0.04, z0 + 0.3, C.ink);
    B.add('cyl', x, y + 0.17, z0 + 0.2, 0.3, 0.08, 0.3, lens, [-0.5, 0, 0]);
    ledge(x - 0.17, x + 0.17, y + 0.14, z0 + 0.26, 'metal');
  }

  // =========================================================
  // FIFTH AVENUE
  // =========================================================
  ledge(-14, 14, 0, PZ + 0.3, 'stone', { cp: 0 });
  deco(-60, 60, -0.25, 0, PZ, PZ + 3.8, C.sidewalk);
  for (let x = -58; x < 60; x += 1.6) deco(x, x + 0.03, 0, 0.004, PZ, PZ + 3.8, C.curb);
  deco(-60, 60, -0.25, -0.03, PZ + 3.8, PZ + 4.05, C.curb);
  deco(-60, 60, -0.42, -0.25, PZ + 4.05, 60, C.asphalt);
  for (let x = -58; x < 60; x += 5) deco(x, x + 2.4, -0.25, -0.245, PZ + 8.4, PZ + 8.6, C.cream);
  for (let z = PZ + 4.4; z < PZ + 12.5; z += 0.9) deco(-14, -11.4, -0.25, -0.245, z, z + 0.5, C.cream);
  deco(-260, 260, -0.6, -0.42, -260, 120, '#93A0AC');

  // ---- podium walls, opened up for two shopfronts and the entrance ----
  const SL = [-8.4, -3.3], SR = [3.3, 8.4], DOOR = 2.2;
  for (const [a, b] of [[-PX, SL[0]], [SL[1], -DOOR], [DOOR, SR[0]], [SR[1], PX]]) wall(a, b, 0, 3.65, -14, PZ, 2);
  for (const [a, b] of [SL, SR]) wall(a, b, 2.95, 3.65, -14, PZ, 3);
  wall(-PX, PX, 3.65, TY, -14, PZ, 4);
  k.solidBox(-PX, PX, 0, 3.65, PZ);
  for (const [a, b] of [[-PX - 0.05, -DOOR], [DOOR, PX + 0.05]]) {
    box(a, b, 0, 0.8, PZ - 0.01, PZ + 0.1, C.granite);
    ledge(a + 0.05, b - 0.05, 0.8, PZ + 0.08, 'stone');
  }

  function shopfront([a, b], name, bg, fg, goods) {
    deco(a, b, 0.8, 2.95, PZ - 0.72, PZ - 0.68, '#F3E9D2');
    deco(a, b, 0.8, 0.86, PZ - 0.7, PZ - 0.02, C.wood);
    deco(a, b, 2.88, 2.95, PZ - 0.7, PZ - 0.02, '#3A3330');
    slab(a, b, 0.86, 2.88, PZ - 0.05, PZ - 0.03, M.shop).castShadow = false;
    for (let i = 0; i <= 3; i++) { const x = a + (b - a) * i / 3; deco(x - 0.04, x + 0.04, 0.86, 2.95, PZ - 0.06, PZ + 0.03, C.bronze); }
    deco(a, b, 2.06, 2.12, PZ - 0.06, PZ + 0.04, C.bronze);
    ledge(a + 0.05, b - 0.05, 2.12, PZ + 0.03, 'metal');
    for (const y of [1.45, 2.2]) deco(a + 0.12, b - 0.12, y, y + 0.04, PZ - 0.68, PZ - 0.42, '#EDE6D6');
    goods(a, b);
    slab(a - 0.1, b + 0.1, 3.0, 3.5, PZ, PZ + 0.12, fm(textTex(1024, 96, bg, fg, name, 62, { border: fg, spacing: 6 }), bg));
    ledge(a, b, 3.5, PZ + 0.1, 'wood');
  }
  shopfront(SL, 'SKYLINE SOUVENIRS', '#2B5CE6', '#FFFFFF', (a, b) => {
    for (const y of [0.86, 1.49, 2.24]) for (let x = a + 0.35; x < b - 0.3; x += 0.42) {
      const kind = Math.floor(rand() * 3), z = PZ - 0.55;
      if (kind === 0) {
        const h = 0.22 + rand() * 0.12;
        B.add('box', x, y + h / 2, z, 0.09, h, 0.09, C.alu);
        B.add('box', x, y + h + 0.04, z, 0.05, 0.08, 0.05, C.alu);
        B.add('cone8', x, y + h + 0.13, z, 0.03, 0.1, 0.03, C.aluDark);
      } else if (kind === 1) {
        B.add('cyl', x, y + 0.03, z, 0.14, 0.06, 0.14, C.bronzeDark);
        B.add('sph', x, y + 0.12, z, 0.15, 0.15, 0.15, '#BFE9FF');
      } else {
        B.add('box', x, y + 0.13, z, 0.16, 0.26, 0.05, [C.pink, C.yellow, '#7FD1FF'][Math.floor(rand() * 3)]);
      }
    }
  });
  shopfront(SR, 'SKY HIGH COFFEE', '#1C1C1C', '#FFE14D', (a, b) => {
    deco(a + 0.2, b - 0.2, 0.86, 1.3, PZ - 0.68, PZ - 0.3, '#8C5A3C');
    deco(a + 0.2, b - 0.2, 1.3, 1.35, PZ - 0.68, PZ - 0.28, '#EDE6D6');
    deco(a + 0.5, a + 1.1, 1.35, 1.75, PZ - 0.66, PZ - 0.4, C.alu);
    B.add('cyl', a + 0.8, 1.84, PZ - 0.53, 0.12, 0.18, 0.12, C.ink);
    for (let x = a + 1.5; x < b - 0.4; x += 0.32) for (const y of [1.35, 1.49, 2.24]) {
      if (y === 1.35 && x > a + 2.6) continue;
      B.add('cyl', x, y + 0.08, PZ - 0.52, 0.1, 0.16, 0.1, '#FFFFFF');
      B.add('cyl', x, y + 0.07, PZ - 0.52, 0.106, 0.05, 0.106, '#8C5A3C');
      B.add('cyl', x, y + 0.17, PZ - 0.52, 0.108, 0.02, 0.108, C.ink);
    }
    slab(b - 2.0, b - 0.5, 2.3, 2.85, PZ - 0.68, PZ - 0.66, fm(textTex(256, 96, C.ink, '#FFFFFF', 'LATTE · DROP · TOP', 22), C.ink));
  });

  // ---- the entrance ----
  deco(-DOOR, DOOR, 0, 3.6, PZ - 0.34, PZ - 0.3, '#2B2119');
  deco(-DOOR, DOOR, 3.6, 3.65, PZ - 0.34, PZ, C.bronzeDark);
  deco(-DOOR, DOOR, 0, 0.03, PZ - 0.34, PZ + 0.2, C.granite);
  for (const x of [-1.42, 0, 1.42]) {
    deco(x - 0.66, x + 0.66, 0.03, 2.55, PZ - 0.3, PZ - 0.26, C.bronze);
    deco(x - 0.5, x + 0.5, 0.2, 2.38, PZ - 0.26, PZ - 0.25, C.glassDark);
    deco(x - 0.42, x + 0.42, 1.0, 1.06, PZ - 0.2, PZ - 0.14, '#E2C98F');
    for (const s of [-0.38, 0.38]) deco(x + s - 0.02, x + s + 0.02, 0.98, 1.08, PZ - 0.25, PZ - 0.16, '#E2C98F');
    ledge(x - 0.38, x + 0.38, 1.06, PZ - 0.16, 'metal');
    deco(x - 0.5, x + 0.5, 1.8, 1.86, PZ - 0.26, PZ - 0.2, C.bronze);
    ledge(x - 0.46, x + 0.46, 1.86, PZ - 0.21, 'metal');
  }
  deco(-DOOR, DOOR, 2.55, 2.62, PZ - 0.3, PZ - 0.2, C.bronze);
  ledge(-DOOR + 0.05, DOOR - 0.05, 2.62, PZ - 0.22, 'metal');
  slab(-DOOR, DOOR, 2.62, 3.6, PZ - 0.3, PZ - 0.27, fm(sunburstTex(), C.bronzeDark));
  // marquee canopy over the doors
  box(-2.75, 2.75, 3.66, 4.02, PZ, PZ + 0.85, C.bronzeDark);
  slab(-2.75, 2.75, 3.62, 4.06, PZ + 0.85, PZ + 0.9, fm(textTex(1024, 96, '#3A2716', '#F0C86E', 'EMPIRE STATE', 70, { spacing: 18 }), C.bronzeDark));
  deco(-2.8, 2.8, 4.02, 4.08, PZ, PZ + 0.92, C.bronze);
  ledge(-2.7, 2.7, 4.08, PZ + 0.8, 'metal');
  for (let x = -2.4; x <= 2.41; x += 0.6) for (const z of [PZ + 0.25, PZ + 0.6]) B.add('sph', x, 3.66, z, 0.12, 0.12, 0.12, '#FFF3B0');
  for (const x of [-2.4, 2.4]) {
    rod(B, x, 4.95, PZ + 0.02, x, 4.06, PZ + 0.8, 0.025, C.bronzeDark);
    deco(x - 0.08, x + 0.08, 4.86, 5.04, PZ, PZ + 0.03, C.bronzeDark);
  }
  // lanterns either side of the doors
  for (const x of [-2.75, 2.75]) {
    deco(x - 0.04, x + 0.04, 2.92, 2.98, PZ, PZ + 0.3, C.bronzeDark);
    deco(x - 0.12, x + 0.12, 2.75, 3.15, PZ, PZ + 0.03, C.bronzeDark);
    B.add('box', x, 2.75, PZ + 0.32, 0.2, 0.32, 0.2, '#FFE9A8');
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B.add('box', x + dx * 0.1, 2.75, PZ + 0.32 + dz * 0.1, 0.03, 0.34, 0.03, C.bronzeDark);
    B.add('cone8', x, 3.0, PZ + 0.32, 0.32, 0.16, 0.32, C.bronzeDark);
    B.add('cone8', x, 2.55, PZ + 0.32, 0.16, 0.1, 0.16, C.bronzeDark, [Math.PI, 0, 0]);
    ledge(x - 0.1, x + 0.1, 3.08, PZ + 0.3, 'metal');
  }
  slab(2.45, 3.05, 1.35, 1.65, PZ, PZ + 0.03, fm(textTex(192, 96, C.bronze, '#2B2119', '350', 54), C.bronze));
  // standpipe on the granite
  deco(-9.15, -8.85, 0.85, 1.15, PZ, PZ + 0.03, '#C9A54A');
  B.add('cyl', -9.0, 1.0, PZ + 0.12, 0.12, 0.18, 0.12, '#C9A54A', [Math.PI / 2, 0, 0]);
  for (const s of [-1, 1]) B.add('cyl', -9.0 + s * 0.08, 1.0, PZ + 0.24, 0.1, 0.16, 0.1, '#C9A54A', [Math.PI / 2, 0, s * 0.5]);

  // ---- podium floors: bays between fluted pilasters ----
  deco(-PX - 0.12, PX + 0.12, 4.22, 4.46, PZ, PZ + 0.2, C.limeDark);
  k.solidBox(-PX, PX, 4.22, 4.46, PZ + 0.2);
  ledge(-PX, PX, 4.46, PZ + 0.17, 'stone');
  const PB = [-7.7, -5.15, -2.6, 0, 2.6, 5.15, 7.7];
  for (const x of [-9.2, -6.425, -3.875, -1.3, 1.3, 3.875, 6.425, 9.2]) {
    box(x - 0.18, x + 0.18, 4.46, TY - 0.48, PZ, PZ + 0.1, C.limeLight);
    for (const dx of [-0.09, 0, 0.09]) deco(x + dx - 0.015, x + dx + 0.015, 4.6, TY - 0.6, PZ + 0.1, PZ + 0.115, C.limeDark);
  }
  const podPlan = [
    // bays 0..6 per floor; s sill, t transom bar, h lintel, L loose sill, p pigeon
    ['st', 'sh', 'sth', '', 'sth', 'shp', 'st'],
    ['s', 'Lt', 'st', '', 'st', 'stp', 's'],
  ];
  podPlan.forEach((row, f) => {
    const y0 = 4.46 + f * 2.97;
    row.forEach((code, j) => {
      const bx = PB[j];
      spandrel(bx - 0.75, bx + 0.75, y0 + 0.06, y0 + 0.86, PZ);
      inst(M.glass, bx - 0.75, bx + 0.75, y0 + 0.96, y0 + 2.62, PZ, PZ + 0.02, glassTint());
      deco(bx - 0.03, bx + 0.03, y0 + 0.96, y0 + 2.62, PZ, PZ + 0.06, C.alu);
      deco(bx - 0.75, bx + 0.75, y0 + 1.76, y0 + 1.82, PZ, PZ + 0.06, C.alu);
      deco(bx - 0.82, bx + 0.82, y0 + 2.62, y0 + 2.8, PZ, PZ + 0.09, C.limeDark);
      if (code.includes('L')) looseSill(bx - 0.85, bx + 0.85, y0 + 0.96, PZ);
      else deco(bx - 0.85, bx + 0.85, y0 + 0.86, y0 + 0.96, PZ, PZ + 0.15, C.limeDark);
      if (code.includes('s')) ledge(bx - 0.8, bx + 0.8, y0 + 0.96, PZ + 0.13, 'stone');
      if (code.includes('t')) ledge(bx - 0.7, bx + 0.7, y0 + 1.82, PZ + 0.05, 'metal');
      if (code.includes('h')) ledge(bx - 0.78, bx + 0.78, y0 + 2.8, PZ + 0.08, 'stone');
      if (code.includes('p')) potSpots.push([bx + 0.4, y0 + 0.96, PZ + 0.1]);
    });
  });
  // the centre bay carries two flagpoles that lean out across the windows
  const flags = [];
  for (const [bx, by, ang, color] of [[-0.95, 5.1, 0.7, C.pink], [0.95, 8.05, Math.PI - 0.7, C.blue]]) {
    const L = 2.3, tx = bx + Math.cos(ang) * L, ty = by + Math.sin(ang) * L, z = PZ + 0.16;
    deco(bx - 0.12, bx + 0.12, by - 0.16, by + 0.16, PZ, PZ + 0.04, C.bronzeDark);
    rod(B, bx, by, PZ + 0.04, bx, by, z, 0.05, C.bronzeDark);
    rod(B, bx, by, z, tx, ty, z, 0.035, C.bronze);
    B.add('sph', tx + Math.cos(ang) * 0.06, ty + Math.sin(ang) * 0.06, z, 0.12, 0.12, 0.12, '#E2C98F');
    k.hold(bx + Math.cos(ang) * 0.2, by + Math.sin(ang) * 0.2 + 0.03, tx, ty + 0.03, z, 'metal');
    const pivot = new THREE.Group();
    pivot.position.set(bx + Math.cos(ang) * 1.2, by + Math.sin(ang) * 1.2, z);
    pivot.rotation.z = ang;
    root.add(pivot);
    const flagMat = toon('#fff', { map: textTex(256, 160, color, '#FFFFFF', 'UP!', 92, { border: C.yellow }) });
    const flag = k.mesh(GEO.box, flagMat, pivot);
    flag.scale.set(1.0, 0.62, 0.02);
    flag.position.set(0.5, ang < Math.PI / 2 ? -0.33 : 0.33, 0);
    if (ang > Math.PI / 2) flag.rotation.z = Math.PI;
    flags.push(pivot);
  }

  // ---- cornice + setback terrace ----
  deco(-PX - 0.25, PX + 0.25, TY - 0.34, TY, 0, PZ + 0.32, C.limeDark);
  k.solidBox(-PX - 0.25, PX + 0.25, TY - 0.34, TY, PZ + 0.32);
  for (let x = -PX; x <= PX; x += 0.32) deco(x - 0.09, x + 0.09, TY - 0.48, TY - 0.34, PZ, PZ + 0.14, C.limeDark);
  ledge(-PX, PX, TY, PZ + 0.15, 'stone', { cp: 1 });
  for (const x of [-5.3, 7.4, 8.6]) {
    box(x - 0.38, x + 0.38, TY, TY + 0.48, 0.95, 1.45, '#8C6239');
    for (let i = 0; i < 3; i++) B.add('sph', x - 0.22 + i * 0.22, TY + 0.66 + rand() * 0.08, 1.2, 0.34, 0.38, 0.34, i % 2 ? '#2E8F58' : C.plant);
    ledge(x - 0.34, x + 0.34, TY + 0.48, 1.42, 'wood');
  }
  box(-9.1, -7.4, TY, TY + 0.9, 0.2, 1.4, C.alu);
  for (let i = 0; i < 5; i++) deco(-9.0, -7.5, TY + 0.12 + i * 0.15, TY + 0.17 + i * 0.15, 1.4, 1.42, C.aluDark);
  B.add('cyl', -8.25, TY + 0.98, 0.8, 0.8, 0.16, 0.8, C.aluDark);

  // =========================================================
  // THE SHAFT: limestone piers, aluminium spandrels, window strips
  // =========================================================
  wall(-SX, SX, TY, DY, -10, SZ, 5);
  for (let i = 0; i <= 8; i++) {
    const x = -6 + 1.5 * i, x1 = i === 0 ? -SX : x - 0.21, x2 = i === 8 ? SX : x + 0.21;
    box(x1, x2, TY, DY - 0.35, SZ, SZ + 0.12, C.limeLight);
  }
  const BAYS = [-5.25, -3.75, -2.25, -0.75, 0.75, 2.25, 3.75, 5.25];
  // per floor, per bay: s sill, t meeting rail, h head, a air conditioner, L loose sill, w freshly soaped glass, p pigeon
  const shaftPlan = [
    ['sth', 'st', 'ah', 'st', 'sth', 's', 's', 's'],
    ['stp', 'sth', 'a', 's', 'st', '', '', ''],
    ['sh', 'sth', 'st', 'sth', 'stp', 's', 's', 's'],
    ['sth', 'ath', 'w', 'w', 'w', 'w', 'h', 'h'],
    ['w', 'w', 'w', 'w', 'w', 'st', 'sth', 'stp'],
    ['', '', 'p', 't', 'L', 'at', 'Lh', 'st'],
    ['', '', 'stp', 'L', 'st', 's', 'Lt', ''],
  ];
  const pigeons = [];
  shaftPlan.forEach((row, f) => {
    const y0 = TY + f * FH;
    row.forEach((code, j) => {
      const b = BAYS[j];
      spandrel(b - 0.54, b + 0.54, y0 + 0.04, y0 + 0.92, SZ);
      const lit = !code.includes('w') && rand() < 0.18;
      inst(code.includes('w') ? M.wet : M.glass, b - 0.54, b + 0.54, y0 + 0.98, y0 + 2.92, SZ, SZ + 0.02, lit ? '#FFE3A3' : glassTint());
      if (!code.includes('w') && rand() < 0.3) {
        const drop = y0 + 2.9 - (0.25 + rand() * 0.6);
        bb(b - 0.5, b + 0.5, drop, y0 + 2.9, SZ + 0.02, SZ + 0.026, lit ? '#F6E7C8' : '#E9EDF2');
        for (let yy = y0 + 2.86; yy > drop + 0.04; yy -= 0.07) bb(b - 0.5, b + 0.5, yy - 0.006, yy, SZ + 0.026, SZ + 0.03, '#C9CFD8');
        bb(b - 0.52, b + 0.52, drop - 0.025, drop, SZ + 0.02, SZ + 0.035, '#AEB6C2');
      }
      if (!/[sLa]/.test(code) && f < 6 && rand() < 0.45) {
        bb(b - 0.42, b + 0.42, y0 + 0.98, y0 + 1.1, SZ + 0.02, SZ + 0.16, '#8A5A3C');
        bb(b - 0.43, b + 0.43, y0 + 1.1, y0 + 1.12, SZ + 0.015, SZ + 0.17, '#6E4630');
        for (let i = 0; i < 7; i++) {
          const fx = b - 0.36 + i * 0.12;
          B.add('sph', fx, y0 + 1.17 + rand() * 0.04, SZ + 0.09, 0.13, 0.11, 0.11, '#4F9A4A');
          B.add('sph', fx + (rand() - 0.5) * 0.04, y0 + 1.24 + rand() * 0.05, SZ + 0.1 + rand() * 0.04, 0.07, 0.07, 0.07, ['#FF6B8B', '#FFD15C', '#FFFFFF', '#FF8A3D'][Math.floor(rand() * 4)]);
        }
      }
      if (f === 2 && j === 6) {
        B.add('sph', b - 0.2, y0 + 1.1, SZ + 0.03, 0.2, 0.22, 0.04, C.ink);
        B.add('sph', b - 0.2, y0 + 1.26, SZ + 0.03, 0.13, 0.12, 0.04, C.ink);
        for (const ex of [-0.045, 0.045]) B.add('cone8', b - 0.2 + ex, y0 + 1.33, SZ + 0.03, 0.04, 0.06, 0.02, C.ink);
        for (const ex of [-0.025, 0.025]) B.add('sph', b - 0.2 + ex, y0 + 1.27, SZ + 0.052, 0.022, 0.016, 0.01, '#FFD15C');
        B.add('box', b - 0.08, y0 + 1.05, SZ + 0.03, 0.12, 0.02, 0.02, C.ink, [0, 0, 0.6]);
      }
      deco(b - 0.54, b + 0.54, y0 + 1.93, y0 + 1.98, SZ, SZ + 0.05, C.alu);
      if (f < 6) deco(b - 0.55, b + 0.55, y0 + 2.92, y0 + 2.98, SZ, SZ + 0.06, C.aluDark);
      if (code.includes('L')) looseSill(b - 0.55, b + 0.55, y0 + 0.98, SZ);
      else deco(b - 0.55, b + 0.55, y0 + 0.92, y0 + 0.98, SZ, SZ + 0.07, C.alu);
      if (code.includes('a')) acUnit(b, y0 + 0.98, SZ);
      else if (code.includes('s')) ledge(b - 0.5, b + 0.5, y0 + 0.98, SZ + 0.065, 'metal');
      if (code.includes('t')) ledge(b - 0.5, b + 0.5, y0 + 1.98, SZ + 0.045, 'metal');
      if (code.includes('h') && f < 6) ledge(b - 0.5, b + 0.5, y0 + 2.98, SZ + 0.055, 'metal');
      if (code.includes('p')) pigeons.push([b + 0.25, y0 + 0.98, SZ + 0.05]);
    });
  });

  // ---- scaffold on the setback, up the right of the shaft ----
  {
    const X = [1.7, 3.8, 5.9], ZB = SZ + 0.18, ZF = SZ + 0.6, TOP = 17.75;
    for (const x of X) for (const z of [ZB, ZF]) {
      rod(B, x, TY, z, x, TOP, z, 0.03, C.steel);
      B.add('box', x, TY + 0.02, z, 0.14, 0.04, 0.14, C.steel);
    }
    for (const y of [TY + 1, TY + 2, TY + 4, TY + 5, TOP - 0.05]) {
      for (const z of [ZB, ZF]) rod(B, X[0] - 0.08, y, z, X[2] + 0.08, y, z, 0.026, C.steel);
      for (const x of X) { rod(B, x, y, ZB - 0.05, x, y, ZF + 0.05, 0.022, C.steel); B.add('box', x, y, ZF, 0.08, 0.08, 0.08, '#2B2F38'); }
      ledge(X[0], X[2], y + 0.03, ZF + 0.02, 'metal');
    }
    for (const y of [TY + 3, TY + 6.25]) {
      for (let i = 0; i < 3; i++) deco(X[0] - 0.05, X[2] + 0.05, y - 0.05, y, SZ + 0.14 + i * 0.16, SZ + 0.28 + i * 0.16, i % 2 ? '#B98A52' : C.wood);
      deco(X[0], X[2], y, y + 0.14, ZF + 0.02, ZF + 0.05, C.wood);
      ledge(X[0], X[2], y, SZ + 0.38, 'wood');
    }
    rod(B, X[0], TY + 0.15, ZF + 0.04, X[1], TY + 2.95, ZF + 0.04, 0.022, C.steel);
    rod(B, X[1], TY + 3.2, ZF + 0.04, X[2], TY + 6.15, ZF + 0.04, 0.022, C.steel);
    slab(2.2, 3.4, TY + 1.15, TY + 1.75, ZF + 0.04, ZF + 0.07, fm(textTex(512, 256, C.yellow, C.ink, 'HARD HAT AREA', 56, { border: C.ink }), C.yellow));
    for (const [x, c] of [[4.3, C.red], [4.55, '#FFFFFF'], [5.3, C.blue]]) B.add('cyl', x, TY + 3.12, SZ + 0.4, 0.2, 0.24, 0.2, c);
    B.add('box', 2.4, TY + 3.1, SZ + 0.35, 0.5, 0.2, 0.32, '#D9C7A0');
  }

  // ---- the window washers' gondola: swings across the soaped glass ----
  {
    const GX = 0, GY = 27.9, ZC = SZ + 0.45;
    deco(-0.2, 0.2, 27.75, 29.05, SZ, SZ + 0.03, C.steel);
    deco(-0.08, 0.08, 28.0, 28.16, SZ, ZC + 0.1, C.steel);
    rod(B, 0, 28.95, SZ + 0.03, 0, 28.12, ZC, 0.03, C.steel);
    B.add('cyl', GX, GY, ZC, 0.24, 0.06, 0.24, C.steel, [Math.PI / 2, 0, 0]);
    deco(-0.5, 0.5, 28.16, 28.22, ZC - 0.04, ZC + 0.04, C.steel);
    ledge(-0.46, 0.46, 28.22, ZC + 0.03, 'metal');
    const mv = k.mover(GX, GY, t => 0.42 * Math.sin(t * 1.1));
    mv.group.userData.off = [GX, GY];
    const G = mv.batch, Z1 = SZ + 0.15, Z2 = SZ + 0.75;
    G.add('box', 0, 21.67, ZC, 1.94, 0.1, Z2 - Z1 - 0.06, C.steel);
    G.add('box', 0, 21.82, Z1 + 0.015, 1.94, 0.4, 0.03, C.cab);
    for (const s of [-1, 1]) G.add('box', s * 0.985, 21.82, ZC, 0.03, 0.4, Z2 - Z1, C.cab);
    for (const x of [-0.95, 0, 0.95]) for (const z of [Z1 + 0.05, Z2 - 0.05]) G.add('box', x, 22.22, z, 0.04, 1.0, 0.04, C.steel);
    for (const z of [Z1 + 0.05, Z2 - 0.05]) for (const y of [22.36, 22.72]) G.add('box', 0, y, z, 1.96, 0.046, 0.046, C.steel);
    for (const s of [-1, 1]) G.add('box', s * 0.95, 22.72, ZC, 0.05, 0.05, Z2 - Z1 - 0.05, C.steel);
    for (const s of [-1, 1]) {
      G.add('box', s * 0.78, 21.94, ZC, 0.24, 0.44, 0.3, C.red);
      rod(G, s * 0.95, 22.745, ZC, s * 0.06, 27.72, ZC, 0.018, C.ink);
      k.hold(s * 0.95, 22.85, s * 0.12, 27.5, ZC + 0.02, 'plastic', { mover: mv });
    }
    G.add('cyl', -0.45, 21.86, ZC - 0.05, 0.26, 0.28, 0.26, C.blue);
    G.add('cyl', -0.45, 22.003, ZC - 0.05, 0.22, 0.006, 0.22, '#BFE9FF');
    G.add('box', 0.51, 21.99, ZC - 0.1, 0.035, 0.6, 0.035, C.wood, [0, 0, -0.45]);
    G.add('box', 0.645, 22.27, ZC - 0.1, 0.32, 0.05, 0.05, C.ink, [0, 0, -0.45]);
    slab(-0.97, 0.97, 21.62, 22.02, Z2 - 0.03, Z2 + 0.004, fm(textTex(512, 96, C.cab, C.ink, 'SKY WASH CO.', 54, { spacing: 6 }), C.cab), mv.group);
    k.hold(-0.95, 22.75, 0.95, 22.75, Z2 - 0.01, 'metal', { mover: mv });
    k.hold(-0.98, 22.02, 0.98, 22.02, Z2, 'metal', { mover: mv });
  }

  // ---- top of the shaft: cornice, the 86th floor parapet and its curved safety fence ----
  deco(-SX - 0.2, SX + 0.2, DY - 0.35, DY, 0, SZ + 0.2, C.limeDark);
  k.solidBox(-SX - 0.2, SX + 0.2, DY - 0.35, DY, SZ + 0.2);
  ledge(-SX, SX, DY, SZ + 0.16, 'stone');
  deco(-SX, SX, DY - 0.02, DY, 0, 0.42, '#BDB4A0');
  box(-SX, SX, DY, PAR - 0.06, 0.42, SZ + 0.04, C.lime);
  deco(-SX - 0.08, SX + 0.08, PAR - 0.06, PAR + 0.04, 0.38, SZ + 0.1, C.limeDark);
  ledge(-SX, SX, PAR + 0.04, SZ + 0.06, 'stone', { cp: 2 });
  {
    const FZ = 0.78, bend = [[PAR + 1.78, FZ], [PAR + 2.1, 0.68], [FENCE, 0.42]];
    for (let x = -6.12; x <= 6.13; x += 0.136) {
      const post = Math.abs(((x + 6.12) / 1.088) - Math.round((x + 6.12) / 1.088)) < 0.01, r = post ? 0.03 : 0.012;
      rod(B, x, PAR + 0.04, FZ, x, bend[0][0], FZ, r, C.steel);
      for (let i = 0; i < 2; i++) rod(B, x, bend[i][0], bend[i][1], x, bend[i + 1][0], bend[i + 1][1], r, C.steel);
    }
    for (const [y, z] of [[PAR + 0.9, FZ + 0.02], [PAR + 1.78, FZ + 0.02], [FENCE, 0.44]]) {
      rod(B, -6.15, y, z, 6.15, y, z, 0.026, C.steel);
      ledge(-6.1, 6.1, y + 0.02, z + 0.02, 'metal');
    }
    k.solidBox(-SX, SX, PAR, PAR + 1.8, FZ);
    k.solidBox(-SX, SX, PAR + 1.8, FENCE, 0.45);
    // coin-op viewers on the walkway behind the fence
    for (const x of [-4.6, -1.5, 2.9]) {
      B.add('cyl', x, (DY + PAR + 0.3) / 2, 0.21, 0.14, PAR + 0.3 - DY, 0.14, '#2B5CE6');
      B.add('cyl', x, DY + 0.05, 0.21, 0.34, 0.1, 0.34, '#2B5CE6');
      B.add('box', x, PAR + 0.46, 0.21, 0.34, 0.26, 0.26, '#2B5CE6', [-0.25, 0, 0]);
      for (const s of [-0.08, 0.08]) {
        B.add('cyl', x + s, PAR + 0.5, 0.38, 0.1, 0.12, 0.1, C.ink, [Math.PI / 2 - 0.25, 0, 0]);
        B.add('cyl', x + s, PAR + 0.43, 0.04, 0.08, 0.12, 0.08, C.ink, [Math.PI / 2 - 0.25, 0, 0]);
      }
      B.add('box', x, PAR + 0.3, 0.29, 0.1, 0.12, 0.04, '#E2C98F');
    }
    // somebody's balloon, tied to the fence
    const bx = 2.3, by = PAR + 1.8;
    const balloon = new THREE.Group();
    balloon.position.set(bx, by, FZ + 0.06);
    root.add(balloon);
    const b1 = k.mesh(GEO.sph, toon(C.pink), balloon); b1.scale.set(0.42, 0.5, 0.42); b1.position.y = 0.86;
    const b2 = k.mesh(GEO.cone8, toon(C.pink), balloon); b2.scale.set(0.08, 0.07, 0.08); b2.position.y = 0.6;
    const str = k.mesh(GEO.cyl, toon(C.ink), balloon); str.scale.set(0.008, 0.6, 0.008); str.position.y = 0.3;
    k.anim((dt, t) => { const g = gustAt(t); balloon.rotation.z = Math.sin(t * 1.3) * 0.12 - g * 0.5; balloon.rotation.x = Math.sin(t * 0.9) * 0.08; });
  }

  // =========================================================
  // THE CROWN: three stepped tiers with aluminium fins and floodlights
  // =========================================================
  const tiers = [
    { w: 4.4, y1: DY, y2: 35.8, ribs: [-4.15, -3.0, -1.8, -0.6, 0.6, 1.8, 3.0, 4.15], seed: 7 },
    { w: 3.3, y1: 35.92, y2: 37.4, ribs: [-3.05, -1.85, -0.6, 0.6, 1.85, 3.05], seed: 8 },
    { w: 2.3, y1: 37.52, y2: CTOP, ribs: [-2.05, -0.65, 0.65, 2.05], seed: 9 },
  ];
  tiers.forEach((t, i) => {
    wall(-t.w, t.w, t.y1 - (i ? 0.12 : 0), t.y2, -8 + i, 0, t.seed);
    const lip = i ? 0.12 : 0.3;
    deco(-t.w - 0.1, t.w + 0.1, t.y2, t.y2 + 0.12, -8.1 + i, lip, C.limeDark);
    ledge(-t.w, t.w, t.y2 + 0.12, lip - 0.02, 'stone');
    if (!i) { deco(-t.w, t.w, 35.12, 35.2, 0, 0.26, C.alu); ledge(-t.w + 0.05, t.w - 0.05, 35.2, 0.24, 'metal'); }
    for (const x of t.ribs) {
      box(x - 0.08, x + 0.08, t.y1, t.y2 + 0.32, 0, 0.14, C.alu);
      deco(x - 0.055, x + 0.055, t.y2 + 0.32, t.y2 + 0.46, 0, 0.1, C.alu);
      deco(x - 0.03, x + 0.03, t.y2 + 0.46, t.y2 + 0.56, 0, 0.06, C.alu);
    }
    const edges = [-t.w, ...t.ribs, t.w];
    for (let j = 0; j + 1 < edges.length; j++) {
      const a = edges[j] + 0.12, b = edges[j + 1] - 0.12;
      if (b - a < 0.3) continue;
      const g1 = Math.max(t.y1 + 0.12, i === 0 ? FENCE + 0.15 : 0), g2 = t.y2 - 0.12;
      inst(M.glass, a, b, g1, g2, 0, 0.02, glassTint());
      if (i === 2) { deco(a, b, 38.0, 38.06, 0, 0.07, C.alu); ledge(a + 0.04, b - 0.04, 38.06, 0.065, 'metal'); }
    }
  });
  [-2.45, -1.225, 0, 1.225, 2.45].forEach((x, i) => floodlight(x, 36.62, 0, [C.pink, '#FFFFFF', C.blue, '#FFFFFF', C.pink][i]));

  // =========================================================
  // THE MAST: buttressed drum, the 102nd floor ring, dome, antenna
  // =========================================================
  const mastMat = toon('#fff', { map: mastTex() });
  mastMat.map.wrapS = mastMat.map.wrapT = THREE.RepeatWrapping;
  mastMat.map.repeat.set(10, 4);
  const drum = k.mesh(new THREE.CylinderGeometry(MR, MR + 0.06, OBS - 0.1 - CTOP, 48), mastMat);
  drum.position.set(0, (OBS - 0.1 + CTOP) / 2, MZ);
  k.solidBox(-1.1, 1.1, CTOP, OBS, 0);
  for (const th of [-0.9, -0.54, -0.18, 0.18, 0.54, 0.9]) B.add('box', MR * Math.sin(th), (CTOP + OBS - 0.1) / 2, MZ + MR * Math.cos(th), 0.07, OBS - 0.1 - CTOP, 0.16, C.alu, [0, th, 0]);
  for (const y of [39.5, 41.0, 42.15]) {
    B.add('cyl', 0, y, MZ, 2 * (MR + 0.1), 0.1, 2 * (MR + 0.1), C.aluDark);
    ledge(-0.55, 0.55, y + 0.05, 0.08, 'metal');
  }
  for (const s of [-1, 1]) {
    [[CTOP, 40.3, 2.5], [40.3, 41.7, 2.12], [41.7, 42.7, 1.78]].forEach(([y1, y2, out], i) => {
      const [x1, x2] = s < 0 ? [-out, -0.95] : [0.95, out];
      wall(x1, x2, y1, y2, -3.2, 0, 11 + i, C.limeLight);
      for (let x = out - 0.2; x > 1.1; x -= 0.28) deco(s * x - 0.03, s * x + 0.03, y1 + 0.1, y2 - 0.1, 0, 0.03, C.limeDark);
      const [c1, c2] = s < 0 ? [-out - 0.06, -0.95] : [0.95, out + 0.06];
      deco(c1, c2, y2, y2 + 0.1, -3.25, 0.08, C.limeDark);
      ledge(s < 0 ? -out + 0.02 : 1.15, s < 0 ? -1.15 : out - 0.02, y2 + 0.1, 0.06, 'stone');
    });
  }
  // 102nd floor: balcony ring, windows, cap
  B.add('cyl', 0, OBS - 0.05, MZ, 4.1, 0.1, 4.1, C.limeDark);
  ledge(-0.6, 0.6, OBS, 0.4, 'stone');
  for (let a = -1.25; a <= 1.26; a += 0.125) rod(B, 1.98 * Math.sin(a), OBS, MZ + 1.98 * Math.cos(a), 1.98 * Math.sin(a), OBS + 0.84, MZ + 1.98 * Math.cos(a), 0.016, C.steel);
  const rail = k.mesh(new THREE.TorusGeometry(1.98, 0.035, 8, 72), toon(C.steel));
  rail.rotation.x = Math.PI / 2;
  rail.position.set(0, OBS + 0.86, MZ);
  ledge(-0.6, 0.6, OBS + 0.88, 0.36, 'metal');
  const ringTex = canvasTex(128, 64, (g, W, H) => { g.fillStyle = '#1F2E52'; g.fillRect(0, 0, W, H); g.fillStyle = C.alu; for (let x = 0; x < W; x += 16) g.fillRect(x, 0, 4, H); g.fillStyle = 'rgba(255,255,255,0.2)'; g.fillRect(0, 10, W, 6); });
  ringTex.wrapS = THREE.RepeatWrapping; ringTex.repeat.set(10, 1);
  k.mesh(new THREE.CylinderGeometry(1.42, 1.42, 44.25 - OBS, 40), toon('#fff', { map: ringTex })).position.set(0, (OBS + 44.25) / 2, MZ);
  B.add('cyl', 0, (44.25 + CAP) / 2, MZ, 3.2, CAP - 44.25, 3.2, C.alu);
  ledge(-0.45, 0.45, CAP, 0.02, 'metal');
  const dome = k.mesh(new THREE.LatheGeometry([[0, 0], [1.5, 0], [1.45, 0.25], [1.25, 0.5], [0.95, 0.7], [0.6, 0.85], [0.42, 0.9], [0, 0.9]].map(([x, y]) => new THREE.Vector2(x, y)), 32), toon(C.alu));
  dome.position.set(0, CAP, MZ);
  k.mesh(new THREE.CylinderGeometry(0.3, 0.42, 1.8, 20), toon(C.aluDark)).position.set(0, CAP + 1.8, MZ);
  const ANT = CAP + 2.7;
  k.mesh(new THREE.CylinderGeometry(0.08, 0.15, 51.0 - ANT, 12), toon(C.steel)).position.set(0, (ANT + 51.0) / 2, MZ);
  for (const y of [47.8, 49.3]) { B.add('box', 0, y, MZ, 1.0, 0.06, 0.06, C.steel); for (const s of [-1, 1]) B.add('box', s * 0.5, y - 0.25, MZ, 0.12, 0.55, 0.06, '#FFFFFF'); }
  const beacon = new THREE.Mesh(GEO.sph, new THREE.MeshBasicMaterial({ color: '#FF2A2A' }));
  beacon.scale.setScalar(0.24);
  beacon.position.set(0, 51.08, MZ);
  root.add(beacon);
  // maintenance ladder standing off the antenna: the last pitch, two rungs snapped off
  const LX = 0.26, LZ = 0.02;
  for (const s of [-1, 1]) {
    deco(s * LX - 0.025, s * LX + 0.025, CAP, TOPY + 0.35, LZ - 0.03, LZ + 0.03, C.steel);
    rod(B, s * LX, TOPY + 0.35, LZ, 0, TOPY + 0.55, LZ, 0.022, C.steel);
    for (const y of [45.6, 46.9, 48.1, 49.4]) {
      const r = y < ANT ? 0.42 - (y - CAP - 0.9) / 1.8 * 0.12 : 0.15 - (y - ANT) / (51 - ANT) * 0.07;
      rod(B, s * LX, y, LZ - 0.02, s * r * 0.6, y, MZ + r * 0.8, 0.018, C.steel);
      B.add('box', s * LX, y, LZ - 0.035, 0.07, 0.07, 0.03, C.steel);
    }
  }
  for (const y of [45.6, 46.9, 48.1, 49.4]) {
    const r = y < ANT ? 0.42 - (y - CAP - 0.9) / 1.8 * 0.12 : 0.15 - (y - ANT) / (51 - ANT) * 0.07;
    B.add('cyl', 0, y, MZ, 2 * r + 0.04, 0.07, 2 * r + 0.04, C.aluDark);
  }
  const rungs = [];
  for (let i = 0; i < 13; i++) {
    const y = 45.0 + 0.42 * i;
    if (i === 7 || i === 8) {
      for (const s of [-1, 1]) rod(B, s * LX, y, LZ, s * (LX - 0.1), y - 0.04, LZ, 0.02, C.steel);
      continue;
    }
    rod(B, -LX, y, LZ, LX, y, LZ, 0.02, C.steel);
    ledge(-LX + 0.04, LX - 0.04, y + 0.02, LZ + 0.01, 'metal');
    rungs.push(y);
  }
  deco(-LX, LX, TOPY - 0.03, TOPY + 0.03, LZ - 0.03, LZ + 0.04, C.yellow);
  const finish = ledge(-LX + 0.04, LX - 0.04, TOPY + 0.03, LZ + 0.02, 'metal', { kind: 'finish' });
  rod(B, LX, TOPY + 0.35, LZ, LX + 0.02, TOPY + 1.5, LZ, 0.025, C.steel);
  const flagG = new THREE.Group();
  flagG.position.set(LX + 0.03, TOPY + 1.2, LZ);
  root.add(flagG);
  const chk = checkerTex(); chk.wrapS = THREE.RepeatWrapping; chk.repeat.set(1.5, 1);
  const finishFlag = k.mesh(GEO.box, toon('#fff', { map: chk }), flagG);
  finishFlag.scale.set(0.7, 0.42, 0.02);
  finishFlag.position.set(0.35, 0.05, 0);

  // =========================================================
  // SURROUNDINGS: street life, neighbours, the city, a blimp
  // =========================================================
  // neighbours on the avenue
  const winTex = windowsTex();
  const block = (x1, x2, h, z1, z2, color, cap = C.cream) => {
    const t = winTex.clone(); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set((x2 - x1) / 3, h / 3); t.needsUpdate = true;
    const m = slab(x1, x2, 0, h, z1, z2, toon(color, { map: t }));
    m.castShadow = false;
    deco(x1 - 0.15, x2 + 0.15, h, h + 0.4, z1 - 0.15, z2 + 0.15, cap);
  };
  block(-34, -9.9, 17, -16, -0.4, '#C98F6B');
  block(9.9, 30, 24, -16, -0.4, '#9FA7B5');
  block(-52, -34, 12, -18, -1.2, '#E8C27A');
  block(30, 46, 15, -18, -1.2, '#7FB0A8');
  // mid-town towers behind
  const tr = rng(61);
  for (let i = 0; i < 16; i++) {
    const x = -70 + i * 9.5 + tr() * 3, w = 5 + tr() * 5, h = 12 + tr() * 22, z = -26 - tr() * 34;
    if (Math.abs(x) < 9) continue;
    block(x - w / 2, x + w / 2, h, z - w, z, ['#B8C4D6', '#D9C8B4', '#A8B8C8', '#C7B8E0', '#E3D3C0'][i % 5], '#EDE6D6');
    if (tr() < 0.4) { B.add('box', x, h + 1.2, z - w / 2, w * 0.5, 2.4, w * 0.5, '#EDE6D6'); B.add('cone8', x, h + 3.2, z - w / 2, w * 0.35, 1.6, w * 0.35, C.aluDark); }
  }
  // far skyline in haze
  const haze = ['#B9E3FB', '#A9DAF8', '#C7EAFC'];
  const sr = rng(23);
  const far = new THREE.InstancedMesh(GEO.box, new THREE.MeshBasicMaterial({ color: '#fff' }), 70);
  {
    const m = new THREE.Matrix4(), c = new THREE.Color();
    for (let i = 0; i < 70; i++) {
      const w = 5 + sr() * 9, h = 10 + sr() * 36, x = -180 + i * 5.2 + sr() * 3, z = -95 - sr() * 60;
      far.setMatrixAt(i, m.makeScale(w, h, 6).setPosition(x, h / 2 - 0.5, z));
      far.setColorAt(i, c.set(haze[i % 3]));
    }
    root.add(far);
  }
  const clouds = [];
  for (let i = 0; i < 11; i++) {
    const g = new THREE.Group();
    const n = 3 + Math.floor(sr() * 3);
    for (let j = 0; j < n; j++) {
      const s = new THREE.Mesh(GEO.sph, toon('#FFFFFF'));
      const r = 1.6 + sr() * 1.8;
      s.scale.set(r * 1.4, r, r);
      s.position.set(j * 1.9 - n, sr() * 0.6, 0);
      g.add(s);
    }
    g.position.set(-60 + sr() * 120, 12 + sr() * 50, -34 - sr() * 12);
    clouds.push(g);
    root.add(g);
  }
  // blimp circling the mast
  const blimp = new THREE.Group();
  {
    const prof = Array.from({ length: 17 }, (_, i) => { const a = Math.PI * i / 16; return new THREE.Vector2(Math.sin(a) * 1.7, -Math.cos(a) * 5.2); });
    const hull = k.mesh(new THREE.LatheGeometry(prof, 28), toon('#E6E9EE'), blimp);
    hull.rotation.z = -Math.PI / 2;
    // the lettering runs along the hull: drawn sideways, once per flank
    const bandTex = canvasTex(256, 512, (g, W, H) => {
      g.fillStyle = C.pink; g.fillRect(0, 0, W, H);
      g.fillStyle = '#FFFFFF'; g.font = `64px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      for (const u of [W / 4, W * 3 / 4]) { g.save(); g.translate(u, H / 2); g.rotate(u < W / 2 ? Math.PI / 2 : -Math.PI / 2); g.fillText('UP!UP!UP!', 0, 4); g.restore(); }
    });
    const band = k.mesh(new THREE.CylinderGeometry(1.72, 1.72, 4.2, 28), toon('#fff', { map: bandTex }), blimp);
    band.rotation.z = Math.PI / 2;
    band.rotation.x = Math.PI;
    for (const [rx, sy, sz] of [[0, 1.6, 0.1], [Math.PI / 2, 1.6, 0.1]]) {
      const fin = k.mesh(GEO.box, toon(C.pink), blimp);
      fin.scale.set(1.2, sy * 2, sz);
      fin.position.x = -4.4;
      fin.rotation.x = rx;
    }
    const gon = k.mesh(GEO.box, toon(C.ink), blimp); gon.scale.set(1.3, 0.4, 0.6); gon.position.set(0.6, -1.85, 0);
    blimp.position.set(-30, 47, -34);
    root.add(blimp);
  }
  // yellow cabs parked at the kerb, clear of the camera
  const cabMats = { body: toon(C.cab), glass: toon(C.glassDark), tyre: toon(C.ink), light: toon('#FFFFFF'), check: toon('#fff', { map: checkerTex() }) };
  for (const [x, z, dir] of [[-13.2, PZ + 4.75, 1], [13.6, PZ + 4.75, -1], [17, PZ + 4.75, -1]]) {
    const g = new THREE.Group();
    const part = (geo, mat, sx, sy, sz, px, py, pz, rot) => { const m = k.mesh(geo, mat, g); m.scale.set(sx, sy, sz); m.position.set(px, py, pz); if (rot) m.rotation.set(...rot); return m; };
    part(GEO.box, cabMats.body, 2.2, 0.55, 1.0, 0, 0.5, 0);
    part(GEO.box, cabMats.glass, 1.2, 0.42, 0.92, -0.1, 0.98, 0);
    part(GEO.box, cabMats.body, 1.26, 0.07, 0.96, -0.1, 1.22, 0);
    part(GEO.box, cabMats.light, 0.4, 0.14, 0.18, -0.1, 1.32, 0);
    part(GEO.box, cabMats.check, 1.8, 0.1, 1.02, 0, 0.52, 0);
    for (const sx of [-0.7, 0.7]) for (const sz of [-0.42, 0.42]) part(GEO.cyl, cabMats.tyre, 0.42, 0.2, 0.42, sx, 0.22, sz, [Math.PI / 2, 0, 0]);
    part(GEO.box, cabMats.light, 0.04, 0.1, 0.2, 1.1, 0.6, 0.3); part(GEO.box, cabMats.light, 0.04, 0.1, 0.2, 1.1, 0.6, -0.3);
    g.position.set(x, -0.25, z);
    g.rotation.y = dir > 0 ? 0 : Math.PI;
    root.add(g);
  }
  // street furniture
  const lampX = -11.2, lz = PZ + 3.3;
  B.add('cyl', lampX, 2.8, lz, 0.14, 5.6, 0.14, '#2B2F38');
  B.add('cyl', lampX, 0.2, lz, 0.28, 0.4, 0.28, '#2B2F38');
  B.add('box', lampX + 0.55, 5.55, lz, 1.1, 0.08, 0.08, '#2B2F38');
  B.add('cone8', lampX + 1.05, 5.42, lz, 0.45, 0.3, 0.45, '#2B2F38');
  B.add('sph', lampX + 1.05, 5.28, lz, 0.22, 0.1, 0.22, '#FFF3B0');
  B.add('cyl', 11.0, 0.35, PZ + 3.0, 0.26, 0.7, 0.26, C.red);
  B.add('sph', 11.0, 0.72, PZ + 3.0, 0.27, 0.22, 0.27, C.red);
  B.add('cyl', 11.0, 0.45, PZ + 3.0, 0.12, 0.12, 0.5, '#C02A20', [Math.PI / 2, 0, 0]);
  B.add('cyl', -4.4, 0.45, PZ + 3.3, 0.55, 0.9, 0.55, '#2F7D4F');
  B.add('cyl', -4.4, 0.93, PZ + 3.3, 0.6, 0.06, 0.6, '#246640');
  // hot dog cart
  {
    const cx = 6.4, cz = PZ + 2.5;
    B.add('box', cx, 0.62, cz, 1.5, 0.7, 0.75, '#D7DCE2');
    for (const s of [-0.5, 0.5]) B.add('cyl', cx + s, 0.2, cz + 0.4, 0.4, 0.06, 0.4, C.ink, [Math.PI / 2, 0, 0]);
    B.add('cyl', cx + 0.85, 0.75, cz, 0.04, 0.04, 0.7, C.steel, [Math.PI / 2, 0, 0]);
    for (const [dx, c] of [[-0.4, C.red], [-0.25, C.yellow]]) B.add('cyl', dx + cx, 1.07, cz - 0.1, 0.09, 0.2, 0.09, c);
    B.add('cyl', cx, 1.6, cz, 0.05, 1.9, 0.05, C.steel);
    const umb = k.mesh(GEO.cone, toon('#fff', { map: stripeTex(C.yellow, C.blue, 12) }));
    umb.scale.set(2.2, 0.55, 2.2);
    umb.position.set(cx, 2.55, cz);
    slab(cx - 0.6, cx + 0.6, 0.5, 0.8, cz + 0.375, cz + 0.4, fm(textTex(256, 64, C.red, '#FFFFFF', 'HOT DOGS', 34), C.red));
  }
  // steam stack in the road
  const steam = [];
  {
    const sx = -10.2, sz = PZ + 5.6;
    for (let i = 0; i < 4; i++) B.add('cyl', sx, 0.15 + i * 0.3, sz, 0.56 - i * 0.04, 0.3, 0.56 - i * 0.04, i % 2 ? '#FFFFFF' : '#FF7A1A');
    B.add('cyl', sx, 1.35, sz, 0.36, 0.1, 0.36, '#FF7A1A');
    for (let i = 0; i < 9; i++) {
      const m = k.mesh(GEO.sph, toon('#FFFFFF', { transparent: true, opacity: 0.8 }));
      m.castShadow = false;
      steam.push({ m, ph: i / 9, x: sx, z: sz, s: 0.4 + rand() * 0.3 });
    }
  }

  B.build();
  for (const m of k.movers) m.batch.build();
  buildInst();

  flock(k, [...pigeons, [-7.4, 5.42, PZ + 0.13], [5.4, 8.39, PZ + 0.13], [-7.8, TY, 1.4], [-5.6, TY + 0.48, 1.3], [3.9, 35.92, 0.08], [-2.0, 37.52, 0.08], [1.9, 40.4, 0.06], [-0.3, OBS, 0.36]]);
  drift(k, { count: 50, colors: ['#FFFFFF', '#F6EFE0', '#FFE14D'], area: [-9, 9, 30, 56], size: 0.09, fall: 0.35, wind: t => 0.15 + gustAt(t) * 1.6 });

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
  dropper(k, {
    every: 14,
    spots: () => [[-5.1, PAR + 0.2, 0.95], [-2.4, PAR + 0.2, 0.95], [0.4, PAR + 0.2, 0.95], [3.4, PAR + 0.2, 0.95], [5.4, PAR + 0.2, 0.95]],
    make: () => {
      const g = new THREE.Group();
      const cup = k.mesh(GEO.cyl, toon('#FFFFFF'), g); cup.scale.set(0.16, 0.24, 0.16);
      const sleeve = k.mesh(GEO.cyl, toon('#8C5A3C'), g); sleeve.scale.set(0.168, 0.09, 0.168);
      const lid = k.mesh(GEO.cyl, toon(C.ink), g); lid.scale.set(0.172, 0.03, 0.172); lid.position.y = 0.13;
      return g;
    },
    sound: ['whoosh', 1.5],
  });
  const drop = k.onEvent.drop;
  k.onEvent.drop = e => { drop(e); e.say = 'COFFEE!'; };

  let wind = null, honkAt = 4;
  k.anim((dt, t, rig) => {
    for (const c of clouds) { c.position.x += dt * 0.5; if (c.position.x > 70) c.position.x = -70; }
    blimp.position.x += dt * 1.1; if (blimp.position.x > 75) blimp.position.x = -75;
    blimp.position.y = 47 + Math.sin(t * 0.4) * 0.6;
    blimp.rotation.z = Math.sin(t * 0.3) * 0.03;
    for (const s of steam) {
      const p = (t * 0.35 + s.ph) % 1;
      s.m.position.set(s.x + Math.sin(t + s.ph * 9) * 0.15 + p * 0.6, 1.4 + p * 3.2, s.z);
      s.m.scale.setScalar(s.s + p * 1.4);
      s.m.material.opacity = 0.75 * (1 - p);
    }
    const g = gustAt(t);
    for (const f of flags) f.children[0].rotation.x = Math.sin(t * 3 + f.position.x) * 0.35;
    flagG.rotation.y = Math.sin(t * (4 + g * 10)) * (0.3 + g * 0.3) - g * 0.5;
    beacon.visible = (t % 1.6) < 0.8;
    const a = audioOut();
    if (!a) return;
    wind ??= makeWind(a.ctx, a.master, 0.32);
    const y = rig ? rig.pos.y : 30;
    wind.update(dt, g * sm(28, 40, y), THREE.MathUtils.clamp((y - 6) / 40, 0, 1), 0);
    if (rig && y < 14 && (honkAt -= dt) < 0) { honkAt = 5 + Math.random() * 9; honk(0.05 * (1 - y / 14)); }
  });
  const dispose = k.dispose;
  k.dispose = () => { wind?.stop(); dispose(); };

  const rungAt = i => rungs[i] + 0.02;
  return Object.assign(k, {
    name: 'EMPIRE STATE',
    checkpoints: [
      { name: 'FIFTH AVE', y: 0, grips: [null, null, [0.22, 0], [-0.22, 0]] },
      { name: 'SETBACK', y: TY, grips: [[-0.6, TY + 0.98], [0.6, TY + 0.98], [0.3, TY], [-0.3, TY]] },
      { name: '86TH FLOOR', y: PAR + 0.04, grips: [[-0.35, PAR + 0.92], [0.35, PAR + 0.92], [0.3, PAR + 0.04], [-0.3, PAR + 0.04]] },
    ],
    title: { grips: [[-0.1, rungAt(9)], [0.1, rungAt(10)], [0.1, rungAt(6)], null] },
    sections: [
      { name: 'FIFTH AVE', y: 0 }, { name: 'PODIUM', y: 4.4 }, { name: 'SETBACK', y: TY }, { name: 'WINDOW STRIPS', y: TY + 2 * FH },
      { name: 'GONDOLA', y: TY + 3 * FH }, { name: 'CRUMBLE', y: TY + 5 * FH }, { name: '86TH FLOOR', y: PAR }, { name: 'CROWN', y: FENCE },
      { name: 'MAST', y: CTOP }, { name: 'ANTENNA', y: CAP },
    ],
    finish, top: TOPY + 1, bounds: [-6.5, 6.5],
  });
}
