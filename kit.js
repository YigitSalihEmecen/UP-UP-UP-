import * as THREE from 'three';
import { play } from './audio.js';

// ---------- shading ----------
const gradientMap = (() => {
  const t = new THREE.DataTexture(new Uint8Array([70, 70, 70, 255, 160, 160, 160, 255, 255, 255, 255, 255]), 3, 1);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
})();
export const toon = (color = '#fff', o = {}) => new THREE.MeshToonMaterial({ color, gradientMap, ...o });

export function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}

export function rng(seed) {
  return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

export const FONT = '"Archivo Black", "Arial Black", sans-serif';

export const GEO = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 16),
  cyl6: new THREE.CylinderGeometry(0.5, 0.5, 1, 6),
  cone: new THREE.ConeGeometry(0.5, 1, 16),
  cone8: new THREE.ConeGeometry(0.5, 1, 8),
  sph: new THREE.SphereGeometry(0.5, 14, 10),
  ico: new THREE.IcosahedronGeometry(0.5, 1),
  dodo: new THREE.DodecahedronGeometry(0.5, 0),
  tor: new THREE.TorusGeometry(0.5, 0.08, 8, 28),
};

// Instanced static props: everything of one geometry kind is one draw call.
export class Batch {
  constructor(parent, ox = 0, oy = 0) { this.parent = parent; this.ox = ox; this.oy = oy; this.items = {}; }
  add(kind, x, y, z, sx, sy, sz, color, rot) { (this.items[kind] ??= []).push({ x: x + this.ox, y: y + this.oy, z, sx, sy, sz, color, rot }); }
  build({ shadow = true } = {}) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
    for (const [kind, list] of Object.entries(this.items)) {
      const mesh = new THREE.InstancedMesh(GEO[kind], toon(), list.length);
      list.forEach((it, i) => {
        q.setFromEuler(e.set(...(it.rot ?? [0, 0, 0])));
        mesh.setMatrixAt(i, m.compose(p.set(it.x, it.y, it.z), q, s.set(it.sx, it.sy, it.sz)));
        mesh.setColorAt(i, c.set(it.color));
      });
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      this.parent.add(mesh);
    }
    this.items = {};
  }
}

// Concatenate geometries (same attribute layout) so a whole tree is one mesh.
export function mergeGeos(geos) {
  const out = new THREE.BufferGeometry();
  const attrs = ['position', 'normal', 'uv'];
  const total = geos.reduce((n, g) => n + g.attributes.position.count, 0);
  for (const a of attrs) {
    const size = geos[0].attributes[a].itemSize;
    const arr = new Float32Array(total * size);
    let o = 0;
    for (const g of geos) { arr.set(g.attributes[a].array, o); o += g.attributes[a].array.length; }
    out.setAttribute(a, new THREE.BufferAttribute(arr, size));
  }
  const idx = [];
  let base = 0;
  for (const g of geos) {
    const ix = g.index ? g.index.array : [...Array(g.attributes.position.count).keys()];
    for (const i of ix) idx.push(i + base);
    base += g.attributes.position.count;
  }
  out.setIndex(idx);
  return out;
}

// Closed, tapered, wobbly tube along a polyline — trunks, branches, roots, vines.
export function tubeGeo(points, radii, { seg = 14, noise = 0, rand = Math.random, capEnd = true, twist = 0, rings: rings0 } = {}) {
  const curve = new THREE.CatmullRomCurve3(points);
  const rings = Math.max(4, points.length * 4, rings0 ?? 0);
  const frames = curve.computeFrenetFrames(rings, false);
  const pos = [], nor = [], uv = [], idx = [];
  const bumps = Array.from({ length: seg }, () => 1 + (rand() - 0.5) * noise);
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const c = curve.getPointAt(t);
    const fi = Math.min(rings, i);
    const N = frames.normals[fi], Bn = frames.binormals[fi];
    const r = (typeof radii === 'function' ? radii(t, c) : THREE.MathUtils.lerp(radii[0], radii[1], t)) * (1 + Math.sin(t * 9 + i) * noise * 0.3);
    for (let j = 0; j <= seg; j++) {
      const a = (j / seg) * Math.PI * 2 + t * twist;
      const k = bumps[j % seg];
      const nx = Math.cos(a) * N.x + Math.sin(a) * Bn.x, ny = Math.cos(a) * N.y + Math.sin(a) * Bn.y, nz = Math.cos(a) * N.z + Math.sin(a) * Bn.z;
      pos.push(c.x + nx * r * k, c.y + ny * r * k, c.z + nz * r * k);
      nor.push(nx, ny, nz);
      uv.push(j / seg * 2, t * curve.getLength() / 2);
    }
  }
  for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) {
    const a = i * (seg + 1) + j, b = a + seg + 1;
    idx.push(a, a + 1, b, b, a + 1, b + 1);
  }
  // caps: fan to centre point so the mesh is closed
  for (const [ring, sign] of capEnd ? [[0, -1], [rings, 1]] : [[0, -1]]) {
    const t = ring / rings, c = curve.getPointAt(t), T = curve.getTangentAt(t);
    const ci = pos.length / 3;
    pos.push(c.x, c.y, c.z); nor.push(T.x * sign, T.y * sign, T.z * sign); uv.push(0.5, 0.5);
    const start = pos.length / 3;
    for (let j = 0; j <= seg; j++) {
      const v = ring * (seg + 1) + j;
      pos.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); nor.push(T.x * sign, T.y * sign, T.z * sign); uv.push(0, 0);
    }
    for (let j = 0; j < seg; j++) sign < 0 ? idx.push(ci, start + j + 1, start + j) : idx.push(ci, start + j, start + j + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

const segDist = (px, py, ax, ay, bx, by) => {
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
  const u = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0;
  return [Math.hypot(px - ax - dx * u, py - ay - dy * u), u];
};

// ---------- the level kit: holds, moving parts, a depth field, crumbling, events ----------
export function makeKit(scene, { sky }) {
  const root = new THREE.Group();
  scene.add(root);
  const B = new Batch(root);
  const holds = [], loose = [], movers = [], debris = [], anims = [];
  const grid = new Map();
  const kit = {
    root, B, holds, movers, time: 0, emit: () => {}, sky,
    onEvent: {}, // type -> fn(e)
  };

  // depth field: what sticks out of the climbing surface, so the body can go around it
  function addSolid(s) {
    for (let cx = Math.floor(s.x1); cx <= Math.floor(s.x2); cx++)
      for (let cy = Math.floor(s.y1); cy <= Math.floor(s.y2); cy++) {
        const k = cx * 100003 + cy;
        (grid.get(k) ?? grid.set(k, []).get(k)).push(s);
      }
  }
  kit.solidBox = (x1, x2, y1, y2, z) => addSolid({ x1, x2, y1, y2, z });
  kit.solidCap = (ax, ay, bx, by, r, zc) => addSolid({ cap: true, ax, ay, bx, by, r, zc, x1: Math.min(ax, bx) - r, x2: Math.max(ax, bx) + r, y1: Math.min(ay, by) - r, y2: Math.max(ay, by) + r });
  kit.depthAt = (x, y, rq = 0.2) => {
    let z = 0;
    const seen = new Set();
    for (let cx = Math.floor(x - rq); cx <= Math.floor(x + rq); cx++)
      for (let cy = Math.floor(y - rq); cy <= Math.floor(y + rq); cy++) {
        const list = grid.get(cx * 100003 + cy);
        if (!list) continue;
        for (const s of list) {
          if (seen.has(s)) continue;
          seen.add(s);
          if (s.cap) {
            const d = Math.max(0, segDist(x, y, s.ax, s.ay, s.bx, s.by)[0] - rq);
            if (d < s.r) z = Math.max(z, s.zc + Math.sqrt(s.r * s.r - d * d));
          } else if (x + rq > s.x1 && x - rq < s.x2 && y + rq > s.y1 && y - rq < s.y2) z = Math.max(z, s.z);
        }
      }
    return z;
  };

  // geometry helpers
  kit.box = (x1, x2, y1, y2, z1, z2, color, o = {}) => {
    (o.batch ?? B).add('box', (x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2, x2 - x1, y2 - y1, z2 - z1, color, o.rot);
    if (o.solid ?? (z2 > 0.12 && !o.rot && y2 > 0.05)) kit.solidBox(x1, x2, y1, y2, z2);
  };
  kit.add = (...a) => B.add(...a);
  kit.mesh = (geo, mat, parent = root) => { const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; parent.add(m); return m; };

  // holds: any straight segment a→b at depth z. Movers carry holds + meshes around a pivot.
  kit.hold = (ax, ay, bx, by, z, mat, o = {}) => {
    const h = { id: holds.length, ax, ay, bx, by, z, mat, kind: o.kind ?? 'normal', cp: o.cp ?? -1, mover: o.mover ?? null, back: o.back ?? 0, alive: true, timer: -1, small: Math.hypot(bx - ax, by - ay) < 0.3 };
    holds.push(h);
    return h;
  };
  kit.ledge = (x1, x2, y, z, mat, o) => kit.hold(x1, y, x2, y, z, mat, o);
  kit.mover = (px, py, fn) => {
    const group = new THREE.Group();
    group.position.set(px, py, 0);
    root.add(group);
    const mv = { px, py, fn, ang: 0, group, batch: new Batch(group, -px, -py) };
    movers.push(mv);
    return mv;
  };
  const tmp = new THREE.Vector2();
  kit.holdPoint = (h, u, out = { x: 0, y: 0, z: 0 }) => {
    let x = h.ax + (h.bx - h.ax) * u, y = h.ay + (h.by - h.ay) * u;
    if (h.mover) {
      const m = h.mover, c = Math.cos(m.ang), s = Math.sin(m.ang), dx = x - m.px, dy = y - m.py;
      x = m.px + dx * c - dy * s; y = m.py + dx * s + dy * c;
    }
    out.x = x; out.y = y; out.z = h.z;
    if (h.fit) { // see bakeSurface: [dy, dz] along the hold
      const n = h.fit.length / 2 - 1, f = Math.min(Math.max(u, 0), 1) * n, i = Math.min(f | 0, n - 1) * 2, t = f - i / 2;
      out.y += h.fit[i] * (1 - t) + h.fit[i + 2] * t;
      out.z += h.fit[i + 1] * (1 - t) + h.fit[i + 3] * t;
    }
    return out;
  };
  const A = {}, Bp = {}, Q = {};
  kit.nearAll = (x, y, r) => {
    const out = [];
    for (const h of holds) {
      if (!h.alive) continue;
      kit.holdPoint(h, 0, A); kit.holdPoint(h, 1, Bp);
      const [d0, u] = segDist(x, y, A.x, A.y, Bp.x, Bp.y);
      if (d0 > r + 0.25) continue;
      kit.holdPoint(h, u, Q);
      const d = Math.hypot(Q.x - x, Q.y - y);
      if (d < r) out.push({ hold: h, u, x: Q.x, y: Q.y, z: Q.z, d });
    }
    return out;
  };
  kit.nearest = (x, y, r) => kit.nearAll(x, y, r).reduce((b, n) => (!b || n.d < b.d ? n : b), null);

  // crumbling holds: touch → shake → crumble (host decides, everyone animates)
  kit.looseMesh = (h, mesh) => { h.mesh = mesh; h.home = mesh.position.clone(); h.homeRot = mesh.rotation.clone(); loose.push(h); };
  kit.touch = h => { if (h.kind === 'loose' && h.timer < 0 && h.alive) kit.emit({ type: 'touch', id: h.id }); };
  kit.onEvent.touch = e => { holds[e.id].timer = 1.4; };
  kit.onEvent.crumble = e => {
    const h = holds[e.id];
    h.alive = false; h.timer = -1; h.gone = kit.time;
    if (h.mesh) debris.push({ mesh: h.mesh, vy: 0.5, vr: (Math.random() - 0.5) * 6 });
    play('crumble', { vol: 0.9 });
  };
  // a rotten hold given `back` seconds is there again after that long, so losing it never leaves the climber stuck
  kit.onEvent.regrow = e => {
    const h = holds[e.id], i = debris.findIndex(d => d.mesh === h.mesh);
    if (i >= 0) debris.splice(i, 1);
    h.alive = true; h.mesh.visible = true;
    h.mesh.position.copy(h.home); h.mesh.rotation.copy(h.homeRot);
  };
  kit.anim = fn => anims.push(fn);

  kit.applyTime = t => {
    kit.time = t;
    for (const m of movers) { m.ang = m.fn(t); m.group.rotation.z = m.ang; }
  };
  // authoritative tick (host / solo)
  kit.tickers = [];
  kit.tick = (dt, host, rig) => {
    kit.applyTime(kit.time + dt);
    for (const f of kit.tickers) f(dt, host, rig);
    for (const h of loose) if (h.timer > 0 && h.alive) { h.timer -= dt; if (h.timer <= 0 && host) kit.emit({ type: 'crumble', id: h.id }); }
    if (host) for (const h of loose) if (!h.alive && h.back && kit.time > h.gone + h.back) kit.emit({ type: 'regrow', id: h.id });
  };
  // visuals, every peer, every frame
  kit.animate = (dt, rig) => {
    for (const h of loose) {
      if (h.timer > 0 && h.alive) {
        const k = 1 - Math.max(0, h.timer) / 1.4;
        h.mesh.position.set(h.home.x + (Math.random() - 0.5) * 0.05 * k, h.home.y + (Math.random() - 0.5) * 0.04 * k, h.home.z);
      }
    }
    for (const d of debris) {
      if (!d.mesh.visible) continue;
      d.vy -= 9.8 * dt;
      d.mesh.position.y += d.vy * dt;
      d.mesh.position.z += dt * 0.8;
      d.mesh.rotation.z += d.vr * dt;
      d.mesh.rotation.x += d.vr * 0.5 * dt;
      if (d.mesh.position.y < -5) d.mesh.visible = false;
    }
    for (const f of anims) f(dt, kit.time, rig);
  };
  kit.reset = () => {
    debris.length = 0;
    for (const h of loose) {
      h.alive = true; h.timer = -1;
      h.mesh.visible = true;
      h.mesh.position.copy(h.home);
      h.mesh.rotation.copy(h.homeRot);
    }
    kit.resetHooks?.forEach(f => f());
  };
  kit.handle = e => kit.onEvent[e.type]?.(e);
  kit.dispose = () => {
    scene.remove(root);
    root.traverse(o => { o.geometry?.dispose?.(); [].concat(o.material ?? []).forEach(m => { m.map?.dispose(); m.dispose(); }); });
    kit.extra?.forEach(o => scene.remove(o));
  };
  return kit;
}

// ---------- shared props ----------

// Pigeons / songbirds that sit until you come close, then flap away.
const fold = b => { b.wl.visible = b.wr.visible = false; };
let wingGeo;
const wingShape = () => {
  if (wingGeo) return wingGeo;
  const pts = [[0, 0.05], [0.07, 0.065], [0.15, 0.05], [0.23, 0.0], [0.2, -0.025], [0.17, -0.02], [0.18, -0.055], [0.14, -0.05], [0.13, -0.085], [0.09, -0.075], [0.07, -0.11], [0.03, -0.09], [0, -0.1]];
  wingGeo = new THREE.ShapeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))));
  wingGeo.rotateX(Math.PI / 2);
  return wingGeo;
};
export function flock(kit, spots, { color = '#9AA0AE', wing = '#6E7483', neck, size = 1 } = {}) {
  neck ??= color === '#9AA0AE' ? '#7FA39B' : color;
  const mBody = toon(color), mWing = toon(wing, { side: THREE.DoubleSide }), mNeck = toon(neck), mEye = toon('#1B1B22'), mBeak = toon('#F2A65A');
  const part = (geo, mat, g, sx, sy, sz, x, y, z) => { const m = kit.mesh(geo, mat, g); m.scale.set(sx * size, sy * size, sz * size); m.position.set(x * size, y * size, z * size); return m; };
  const bodyGeo = (() => {
    const prof = [[0, -0.135], [0.022, -0.125], [0.042, -0.095], [0.058, -0.045], [0.066, 0.0], [0.063, 0.035], [0.052, 0.065], [0.04, 0.085], [0.032, 0.1], [0.026, 0.115], [0, 0.12]];
    const geo = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 24);
    const cb = new THREE.Color(color), cn = new THREE.Color(neck), cw = new THREE.Color(wing), c = new THREE.Color(), pos = geo.attributes.position, col = [];
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      c.copy(cb).lerp(cn, THREE.MathUtils.smoothstep(y, 0.04, 0.08)).lerp(cw, THREE.MathUtils.smoothstep(-y, 0.08, 0.12));
      col.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.scale(0.9, 1, 1);
    geo.rotateX(Math.PI / 3);
    return geo;
  })();
  const mVert = toon('#fff', { vertexColors: true }), mWhite = toon('#F4F1EA'), mFoot = toon('#E8806A');
  const birds = spots.map(([x, y, z]) => {
    const g = new THREE.Group();
    g.userData.prop = true;
    part(bodyGeo, mVert, g, 1, 1, 1, 0, 0.01, 0);
    part(GEO.sph, mBody, g, 0.09, 0.088, 0.092, 0, 0.09, 0.1);
    const beak = part(GEO.cone, mBeak, g, 0.02, 0.045, 0.017, 0, 0.083, 0.15); beak.rotation.x = Math.PI / 2 + 0.3;
    part(GEO.sph, mWhite, g, 0.022, 0.016, 0.02, 0, 0.094, 0.138);
    for (const s of [-1, 1]) {
      part(GEO.sph, mEye, g, 0.024, 0.024, 0.02, s * 0.034, 0.1, 0.124);
      part(GEO.sph, mWhite, g, 0.008, 0.008, 0.006, s * 0.04, 0.106, 0.131);
      const pad = part(GEO.sph, mWing, g, 0.026, 0.05, 0.13, s * 0.048, 0.015, -0.035); pad.rotation.x = -0.42; pad.rotation.z = s * -0.12;
      part(GEO.box, mFoot, g, 0.012, 0.03, 0.012, s * 0.025, -0.045, 0.0);
      part(GEO.box, mFoot, g, 0.012, 0.008, 0.035, s * 0.025, -0.058, 0.012);
    }
    const tail = part(GEO.sph, mWing, g, 0.05, 0.012, 0.085, 0, -0.035, -0.14); tail.rotation.x = -0.35;
    const wings = [-1, 1].map(s => {
      const pivot = new THREE.Group(); pivot.position.set(s * 0.055 * size, 0.04 * size, 0.04 * size); g.add(pivot);
      const w = kit.mesh(wingShape(), mWing, pivot); w.scale.set(s * size * 0.55, size, size * 0.55);
      return pivot;
    });
    const [wl, wr] = wings;
    g.position.set(x, y + 0.06, z);
    g.rotation.order = 'YXZ';
    g.rotation.y = Math.random() * 6;
    kit.root.add(g);
    const b = { g, wl, wr, home: g.position.clone(), homeRot: g.rotation.y, fly: -1, v: new THREE.Vector3(), seed: Math.random() * 10 };
    fold(b);
    return b;
  });
  const launch = (b, fromX) => {
    b.wl.visible = b.wr.visible = true;
    b.fly = 0;
    b.v.set((b.home.x > fromX ? 1 : -1) * (2 + Math.random() * 2), 2.5 + Math.random() * 2, 1 + Math.random() * 2);
    b.g.rotation.set(0, Math.atan2(b.v.x, b.v.z), 0);
    play('whoosh', { vol: 0.25, rate: 2.2 });
  };
  // startle every perched bird within r of (x, y); returns how many took off
  birds.scare = (x, y, r) => birds.filter(b => b.fly < 0 && Math.hypot(x - b.home.x, y - b.home.y) < r).map(b => launch(b, x)).length;
  kit.anim((dt, t, rig) => {
    for (const b of birds) {
      if (b.fly < 0) {
        b.g.position.y = b.home.y + Math.abs(Math.sin(t * 3 + b.seed)) * 0.01;
        b.g.rotation.x = Math.max(0, Math.sin(t * 2.3 + b.seed * 5)) ** 12 * 0.6;
        b.g.rotation.y += (b.homeRot + Math.sin(Math.floor(t / 2.2 + b.seed) * 12.9898) * 1.2 - b.g.rotation.y) * Math.min(1, dt * 8);
        if (rig && Math.hypot(rig.pos.x - b.home.x, rig.pos.y - b.home.y) < 1.7) launch(b, rig.pos.x);
      } else if (b.fly < 6) {
        b.fly += dt;
        b.g.position.addScaledVector(b.v, dt);
        b.v.y += dt * 0.5;
        const f = Math.sin(b.fly * 40) * 0.9;
        b.wl.rotation.z = -f; b.wr.rotation.z = f;
      } else if (rig && Math.hypot(rig.pos.x - b.home.x, rig.pos.y - b.home.y) > 6) {
        b.fly = -1; b.g.position.copy(b.home); fold(b);
      }
    }
  });
  return birds;
}

// Little drifting particles (leaves, dust, petals).
export function drift(kit, { count = 40, colors, area, size = 0.12, fall = 0.6, wind = () => 0 }) {
  const mesh = new THREE.InstancedMesh(GEO.box, toon(), count);
  const ps = Array.from({ length: count }, (_, i) => ({ p: new THREE.Vector3(area[0] + Math.random() * (area[1] - area[0]), area[2] + Math.random() * (area[3] - area[2]), 0.5 + Math.random() * 3), r: Math.random() * 6, s: 0.6 + Math.random() * 0.8 }));
  const c = new THREE.Color();
  ps.forEach((_, i) => mesh.setColorAt(i, c.set(colors[i % colors.length])));
  mesh.userData.prop = true;
  kit.root.add(mesh);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3();
  kit.anim((dt, t) => {
    const w = wind(t);
    ps.forEach((o, i) => {
      o.p.y -= fall * o.s * dt;
      o.p.x += (Math.sin(t * 1.3 + o.r) * 0.4 + w * 3) * dt;
      o.r += dt * (2 + w * 6);
      if (o.p.y < area[2] || o.p.x > area[1] + 3) { o.p.y = area[3]; o.p.x = area[0] + Math.random() * (area[1] - area[0]); }
      q.setFromEuler(e.set(o.r, o.r * 0.7, o.r * 0.3));
      mesh.setMatrixAt(i, m.compose(o.p, q, sc.set(size * o.s, size * o.s * 0.6, 0.01)));
    });
    mesh.instanceMatrix.needsUpdate = true;
  });
  return mesh;
}

// Something knocked loose above the climber falls; a hit costs every gripping limb stamina.
export function dropper(kit, { every = 16, spots, make, sound = ['whoosh', 0.6] }) {
  const falling = [];
  let clock = 0;
  kit.tickers.push((dt, host, rig) => {
    if (!host || !rig || rig.pos.y < 3) return;
    if ((clock += dt) < every) return;
    const s = spots().filter(([x, y]) => y > rig.pos.y + 2 && y < rig.pos.y + 7 && Math.abs(x - rig.pos.x) < 2.5)
      .sort((a, b) => Math.abs(a[0] - rig.pos.x) - Math.abs(b[0] - rig.pos.x))[0];
    if (!s) return;
    clock = 0;
    kit.emit({ type: 'drop', x: s[0], y: s[1], z: s[2] ?? 0.32 });
  });
  kit.onEvent.drop = e => {
    const g = make();
    g.position.set(e.x, e.y + 0.1, e.z);
    kit.root.add(g);
    falling.push({ g, vy: 0.6, hit: false, life: 0 });
    play(sound[0], { vol: 0.4, rate: sound[1] });
  };
  kit.anim((dt, t, rig) => {
    for (let i = falling.length - 1; i >= 0; i--) {
      const p = falling[i];
      p.vy -= 12 * dt; p.life += dt;
      p.g.position.y += p.vy * dt;
      p.g.rotation.z += dt * 4;
      if (rig && !p.hit && Math.abs(p.g.position.x - rig.pos.x) < 0.4 && Math.abs(p.g.position.y - (rig.pos.y + 0.45)) < 0.25) {
        p.hit = true; p.vy = 2; p.g.position.z += 0.3;
        if (kit.isHost) kit.emit({ type: 'bonk' });
      }
      if (p.g.position.y < 0.1 || p.life > 6) {
        if (p.g.position.y < 0.1) play('crumble', { vol: 0.4, rate: 1.4 });
        kit.root.remove(p.g); falling.splice(i, 1);
      }
    }
  });
  (kit.resetHooks ??= []).push(() => { clock = 0; for (const p of falling) kit.root.remove(p.g); falling.length = 0; });
}
