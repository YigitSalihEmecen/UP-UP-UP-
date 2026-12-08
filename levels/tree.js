import * as THREE from 'three';
import { makeKit, toon, canvasTex, rng, GEO, FONT, flock, drift, dropper, tubeGeo, mergeGeos } from '../kit.js';
import { play, tweet, hoot, chitter, audioOut } from '../audio.js';
import { makeWind } from '../wind.js';

const C = {
  bark: '#8B5E3C', barkDark: '#5E3B22', moss: '#9BC53D', leaf: ['#3BB273', '#2E9E5E', '#7FD36B', '#56C271'],
  wood: '#C99A62', woodDark: '#9C6B3A', roof: '#E8453C', rope: '#E4C98F', grass: '#7FCB5A', hill: ['#9AD27A', '#B6A8E8', '#F2B07A'],
};

// deterministic wind: a gentle sway plus a gust every 18 s
const GUST_EVERY = 18, GUST_AT = 12, GUST_LEN = 4.5;
export const gustAt = t => { const p = ((t % GUST_EVERY) + GUST_EVERY) % GUST_EVERY - GUST_AT; return p > 0 && p < GUST_LEN ? Math.sin(Math.PI * p / GUST_LEN) ** 2 : 0; };

export function build(scene) {
  const k = makeKit(scene, { sky: '#FFD9A8' });
  const { B, root } = k;
  const rand = rng(11);
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  const barkTex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#9A6A44'; g.fillRect(0, 0, w, h);
    const r = rng(3);
    for (let i = 0; i < 46; i++) {
      const x = r() * w, len = 40 + r() * 140, y = r() * h;
      g.strokeStyle = r() < 0.7 ? '#6B4428' : '#B98457'; g.lineWidth = 3 + r() * 6;
      g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + 8, y + len * 0.3, x - 8, y + len * 0.6, x + 3, y + len); g.stroke();
      if (y + len > h) { g.beginPath(); g.moveTo(x, y - h); g.lineTo(x + 3, y + len - h); g.stroke(); }
    }
  }, [1, 1]);
  const barkMat = toon('#fff', { map: barkTex });
  const parts = new Map(); // parent group -> geometries to merge
  let stemGeo = null;
  const addGeo = (geo, parent = root) => (parts.get(parent) ?? parts.set(parent, []).get(parent)).push(geo);

  // ---- one continuous stem: the trunk flows into the left leader; axis pushed back so the front sits at z≈0.1 ----
  const lerp = THREE.MathUtils.lerp, sm = (a, b, y) => THREE.MathUtils.smoothstep(y, a, b);
  const R0 = y => y < 2 ? 2.8 - 0.3 * y : y < 10 ? 2.2 - 0.0375 * (y - 2) : 1.9 - 0.03 * (y - 10);
  const LR = y => lerp(1.15, 0.32, (y - 20.5) / 17);
  const LX = y => y < 29 ? lerp(-0.3, -2.4, (y - 20.5) / 8.5) : lerp(-2.4, -1.6, (y - 29) / 8.5);
  const R = y => lerp(R0(y), LR(y), sm(16.5, 22, y));
  const AX = y => lerp(0.45 * Math.sin(y * 0.16), LX(y), sm(18, 22.5, y));
  const AZ = y => -R(y) + 0.1;
  const trunkFront = (x, y) => AZ(y) + Math.sqrt(Math.max(0, R(y) ** 2 - (x - AX(y)) ** 2));
  const leaderFront = trunkFront, LZ = AZ;
  {
    const ys = [-0.3, 1, 2, 4, 6, 8, 10, 12, 14, 16, 18, 19.5, 21, 22.5, 24.5, 27, 29, 31, 33, 35, 37, 37.6];
    addGeo(stemGeo = tubeGeo([...ys, 38.1].map(y => V(AX(y), y, AZ(y))), (t, c) => R(c.y) * (c.y > 37 ? lerp(1, 0.3, (c.y - 37) / 1.1) : 1), { seg: 32, noise: 0.05, rand, rings: 110 }));
    for (let i = 0; i < ys.length - 1; i++)
      k.solidCap(AX(ys[i]), ys[i], AX(ys[i + 1]), ys[i + 1], (R(ys[i]) + R(ys[i + 1])) / 2, (AZ(ys[i]) + AZ(ys[i + 1])) / 2);
  }
  // branches lie along the front of their stem; their tubes start deep inside it
  const stems = []; // extra stems besides the main one: { p, r } samples
  const stemFront = (x, y) => {
    const dx = x - AX(y);
    let f = Math.abs(dx) < R(y) ? AZ(y) + Math.sqrt(R(y) ** 2 - dx * dx) : null;
    for (const s of stems) if (Math.abs(s.p.y - y) < 0.35 && Math.abs(x - s.p.x) < s.r) f = Math.max(f ?? -9, s.p.z + Math.sqrt(s.r ** 2 - (x - s.p.x) ** 2));
    return f;
  };
  const sink = (P, r) => { const f = stemFront(P.x, P.y); if (f !== null) P.z = Math.min(P.z, f - r); return P; };
  // the stem a point grows out of: the main stem's axis or the nearest sample of another stem
  const axisNear = P => {
    let best = { p: V(AX(P.y), P.y, AZ(P.y)), r: R(P.y) }, bd = P.distanceTo(best.p) / best.r;
    for (const s of stems) { const d = P.distanceTo(s.p) / s.r; if (d < bd) { bd = d; best = s; } }
    return best;
  };
  const knots = [];
  // creatures register here to be startled by a grab, slip or fall near them: f(x, y, radius)
  const startle = [], scare = (x, y, r) => startle.forEach(f => f(x, y, r));
  // a bark-textured lump, merged into the tree's own mesh so it reads as grown wood
  const barkLump = (x, y, z, sx, sy, sz) => {
    const g = new THREE.SphereGeometry(0.5, 14, 10), P = g.attributes.position;
    for (let i = 0; i < P.count; i++) {
      const px = P.getX(i), py = P.getY(i), pz = P.getZ(i), f = 1 + 0.1 * Math.sin(px * 17 + py * 11) * Math.cos(pz * 13 + px * 5);
      P.setXYZ(i, px * sx * f, py * sy * f, pz * sz * f);
    }
    g.computeVertexNormals();
    addGeo(g.translate(x, y, z));
  };
  // bark scars (holes, cracks) are skins laid onto the stem's real, noisy surface: found by casting onto its mesh,
  // textured with the stem's own uvs at their edge and faded out there, so they melt into the bark
  const scars = [];
  const hash = (x, y) => rng(Math.floor(x * 1000 + y * 7919));
  // scar colours multiply the bark texture: dark cavity, a mid inner wall, pale exposed sapwood
  const DARK = [0.05, 0.035, 0.02], WALL = [0.7, 0.6, 0.5], SAP = [1.42, 1.69, 2.0];
  const mix = (a, b, t) => a.map((v, m) => lerp(v, b[m], t)), grey = g => [g, g, g];
  // an irregular hole: a lumpy callus lip, a ring of pale sapwood where the bark ends, an inner wall lit from
  // above (bright low, shadowed under the top lip) going dark deep inside, and hairline splits running off it
  const pocket = (cx, cy, rx, ry, lip) => {
    const r = hash(cx, cy), ph = Array.from({ length: 5 }, () => r() * 6.3), segs = 48;
    const qs = [0, 0.25, 0.5, 0.68, 0.8, 0.88, 0.92, 0.95, 0.98, 1, 1.03, 1.07, 1.11, 1.16, 1.22, 1.3, 1.4, 1.52, 1.65];
    const edge = th => 1 + 0.17 * Math.sin(2 * th + ph[0]) + 0.11 * Math.sin(3 * th + ph[1]) + 0.06 * Math.sin(5 * th + ph[2]);
    scars.push({ x: cx, y: cy, ext: Math.max(rx, ry) * 2.2 + 0.45, rows: qs.length, cols: segs + 1, sample: (i, j) => {
      const q = qs[i], th = j / segs * Math.PI * 2, n = edge(th), low = (1 - Math.sin(th)) / 2;
      const bump = 1 + 0.3 * Math.sin(6 * th + ph[3]) + 0.15 * Math.sin(11 * th + ph[4]), G = Math.exp(-(((q - 1.12) / 0.11) ** 2));
      const wall = mix(DARK, WALL.map(v => v * (0.85 + 0.15 * Math.sin(th * 9 + ph[3]))), sm(0.25, 0.92, q) * lerp(0.25, 1, low));
      let c = q < 1 ? wall : grey(1 + 0.14 * Math.exp(-(((q - 1.1) / 0.06) ** 2)) * (0.4 + low));
      c = mix(c, SAP.map(v => v * lerp(0.4, 1, low)), Math.exp(-(((q - 0.955) / 0.035) ** 2)));
      return [cx + Math.cos(th) * rx * n * q, cy + Math.sin(th) * ry * n * q, lip * G * bump, c, q < 1.1 ? 1 : Math.min(1, 1.5 * G),
        th / Math.PI * 0.6, q * ry * n * 2, 1 - sm(0.85, 1, q) + sm(1.2, 1.7, q)];
    } });
    for (const th of [Math.PI / 2 + (r() - 0.5) * 0.8, -Math.PI / 2 + (r() - 0.5) * 0.8]) {
      const R0 = 1.3 * (Math.abs(Math.cos(th)) * rx + Math.abs(Math.sin(th)) * ry) * edge(th), len = 0.9 * ry;
      crack(cx + Math.cos(th) * (R0 + len / 2), cy + Math.sin(th) * (R0 + len / 2), th, len, ry * 0.9, false);
    }
  };
  // a lens-shaped split that wanders a little: lips curled up out of the bark, pale sapwood walls (the one facing
  // the light brighter) closing to a dark seam; main cracks branch into a couple of finer splits
  function crack(cx, cy, a, len, s, branch = true) {
    const r = hash(cx, cy), p1 = r() * 6.3, p2 = r() * 6.3, d = V(Math.cos(a), Math.sin(a), 0), nr = V(-d.y, d.x, 0);
    const us = Array.from({ length: 44 }, (_, j) => lerp(-len / 2 - 0.15 * s, len / 2 + 0.15 * s, j / 43));
    const vs = Array.from({ length: 27 }, (_, k) => Math.sign(k - 13) * 0.18 * s * (Math.abs(k - 13) / 13) ** 1.7);
    const lipH = 0.04 * s, litSide = nr.y + nr.x * 0.3 > 0 ? 1 : -1;
    scars.push({ x: cx, y: cy, ext: len / 2 + 0.2 * s + 0.45, rows: us.length, cols: vs.length, sample: (i, j) => {
      const u = us[i], v = vs[j], f = Math.max(0, 1 - (2 * u / len) ** 2), c = 0.022 * s * Math.sin(u / len * 9.4 + p1) + 0.012 * s * Math.sin(u / len * 21 + p2);
      const w = 0.07 * s * f ** 0.65, e = Math.abs(u) <= len / 2 ? Math.abs(v) - w : Math.hypot(Math.abs(u) - len / 2, v);
      const x = cx + d.x * u + nr.x * (v + c * f), y = cy + d.y * u + nr.y * (v + c * f);
      const lift = lipH * Math.exp(-(((e - 0.026 * s) / (0.024 * s)) ** 2)) * f ** 0.5;
      const col = e < 0 ? mix(SAP.map(m => m * (Math.sign(v) === litSide ? 1 : 0.45)), DARK, sm(0.15, 0.7, -e / Math.max(w, 1e-4))) : grey(1 + 0.1 * lift / lipH);
      return [x, y, lift, col, e < 0 ? 1 : Math.min(1, 1.6 * lift / lipH), 0, 0, 1];
    } });
    if (branch) for (const [k, turn] of [[-0.22, 0.6 + r() * 0.3], [0.28, -0.6 - r() * 0.3]]) {
      const b = a + turn * (r() < 0.5 ? 1 : -1), bl = len * (0.3 + r() * 0.12), px = cx + d.x * k * len, py = cy + d.y * k * len;
      crack(px + Math.cos(b) * (bl / 2 - 0.02), py + Math.sin(b) * (bl / 2 - 0.02), b, bl, s * 0.45, false);
    }
  }
  function buildScars() {
    const P = stemGeo.attributes.position, UV = stemGeo.attributes.uv, I = stemGeo.index.array;
    const ray = new THREE.Ray(V(), V(0, 0, -1)), hit = V(), bc = V(), pos = [], col = [], uv = [], idx = [];
    for (const sc of scars) {
      const near = [];
      for (let i = 0; i < I.length; i += 3) {
        const v = [I[i], I[i + 1], I[i + 2]];
        if (!v.some(w => Math.abs(P.getX(w) - sc.x) < sc.ext && Math.abs(P.getY(w) - sc.y) < sc.ext && P.getZ(w) > AZ(P.getY(w)))) continue;
        near.push([...v.map(w => V(P.getX(w), P.getY(w), P.getZ(w))), ...v.map(w => new THREE.Vector2(UV.getX(w), UV.getY(w)))]);
      }
      const base = pos.length / 3;
      for (let i = 0; i < sc.rows; i++) for (let j = 0; j < sc.cols; j++) {
        const [x, y, lift, tint, alpha, su, sv, w] = sc.sample(i, j);
        ray.origin.set(x, y, 50);
        let z = -1e9, tu = 0, tv = 0;
        for (const [a, b, c, ua, ub, uc] of near) if (ray.intersectTriangle(a, b, c, false, hit) && hit.z > z) {
          z = hit.z; THREE.Triangle.getBarycoord(hit, a, b, c, bc);
          tu = ua.x * bc.x + ub.x * bc.y + uc.x * bc.z; tv = ua.y * bc.x + ub.y * bc.y + uc.y * bc.z;
        }
        if (z === -1e9) z = trunkFront(x, y);
        pos.push(x, y, z + 0.004 + lift);
        col.push(...tint, alpha);
        uv.push(lerp(su, tu, w), lerp(sv, tv, w));
      }
      for (let i = 0; i < sc.rows - 1; i++) for (let j = 0; j < sc.cols - 1; j++) {
        const a = base + i * sc.cols + j, b = a + sc.cols;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, toon('#fff', { map: barkTex, vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
    m.receiveShadow = true;
    root.add(m);
  }
  // hand holds in the bark. Every kind grips at the same spot a plain knot would (centre x, y + 0.04s),
  // so the route stays the same whatever a hold looks like:
  //   knot   a dark knot-eye          pocket  a woodpecker hole, grabbed by its lower lip
  //   crack  a split in the bark, gripped along its length     plank  an old board nailed on, gripped along its top
  //   burl   a big swollen bulge of bark, gripped on its top   stub   a snapped-off twig
  const knot = (x, y, s = 1, onLeader = null, kind = 'knot') => {
    const z = (onLeader ? onLeader(x, y) : trunkFront(x, y)) + 0.02, yh = y + 0.04 * s, hz = z + 0.08;
    if (kind === 'pocket') {
      pocket(x, yh + 0.15 * s, 0.15 * s, 0.18 * s, 0.045 * s);
    } else if (kind === 'crack') {
      const a = (Math.round(x * 10 + y * 3) % 2 ? 1 : -1) * 0.3 + Math.PI / 2, dx = Math.cos(a), dy = Math.sin(a);
      crack(x, yh, a, s, s);
      return knots.push(k.hold(x - dx * 0.2 * s, yh - dy * 0.2 * s, x + dx * 0.2 * s, yh + dy * 0.2 * s, hz, 'wood'));
    } else if (kind === 'plank') {
      const tilt = Math.round(y * 7) % 2 ? 0.06 : -0.05;
      B.add('box', x, yh - 0.07 * s, z + 0.03, 0.64 * s, 0.13 * s, 0.06, C.wood, [0, 0, tilt]);
      B.add('box', x, yh - 0.125 * s, z + 0.035, 0.62 * s, 0.02 * s, 0.055, C.woodDark, [0, 0, tilt]);
      for (const e of [-1, 1]) B.add('cyl', x + e * 0.25 * s, yh - 0.07 * s + e * 0.25 * s * tilt, z + 0.065, 0.035, 0.02, 0.035, '#8E9AA6', [Math.PI / 2, 0, 0]);
      return knots.push(k.hold(x - 0.3 * s, yh - 0.3 * s * tilt, x + 0.3 * s, yh + 0.3 * s * tilt, hz, 'wood'));
    } else if (kind === 'burl') {
      barkLump(x, yh - 0.17 * s, z - 0.1 * s, 0.78 * s, 0.5 * s, 0.46 * s);
      B.add('sph', x + 0.1 * s, yh - 0.2 * s, z + 0.1 * s, 0.09 * s, 0.07 * s, 0.05, '#3E2716');
    } else if (kind === 'stub') {
      const yb = yh - 0.15 * s, tip = V(x + 0.04, yb + 0.04 * s, z + 0.3 * s);
      addGeo(tubeGeo([V(x, yb - 0.08, z - 0.3), V(x, yb, z), tip], [0.2 * s, 0.13 * s], { seg: 10 }));
      B.add('cyl', tip.x, tip.y, tip.z + 0.005, 0.24 * s, 0.02, 0.24 * s, '#D9B48A', [Math.PI / 2, 0, 0]);
      B.add('cyl', tip.x, tip.y, tip.z + 0.012, 0.1 * s, 0.02, 0.1 * s, '#B98457', [Math.PI / 2, 0, 0]);
    } else {
      B.add('sph', x, y - 0.05, z, 0.34 * s, 0.24 * s, 0.22 * s, C.barkDark);
      B.add('sph', x, y - 0.08, z + 0.05, 0.16 * s, 0.1 * s, 0.1 * s, '#3E2716');
    }
    knots.push(k.ledge(x - 0.13 * s, x + 0.13 * s, yh, hz, 'wood'));
  };
  const fungus = (x, y, w = 0.5, color = '#F4E3C1', on = trunkFront) => {
    const z = on(x, y);
    B.add('cyl', x, y - 0.03, z + 0.05, w, 0.07, 0.46, color);
    B.add('cyl', x, y - 0.09, z + 0.05, w * 0.85, 0.05, 0.4, '#D9A46A');
    k.ledge(x - w * 0.4, x + w * 0.4, y + 0.01, z + 0.22, 'plastic');
  };

  // generic branch: curve a→c→b, holds along its top, optional sway (mover)
  const branches = [];
  function branch(a, c, b, r0, r1, o = {}) {
    const mv = o.sway ? k.mover(a[0], a[1], t => o.sway * (0.35 * Math.sin(1.3 * t + a[0]) + 0.22 * Math.sin(2.9 * t + a[1]) + 1.6 * gustAt(t) * (1 + 0.3 * Math.sin(7 * t)))) : null;
    const off = mv ? [mv.px, mv.py] : [0, 0];
    const curve = new THREE.CatmullRomCurve3([sink(V(...a), r0 * (o.sink ?? 0.6)), V(...c), V(...b)]);
    // the tube runs on into the parent stem along its own direction, and near the bark it widens into a collar
    // while sinking deeper, so it grows out of the stem instead of sitting on it
    const A = curve.getPoint(0), L = curve.getLength(), par = axisNear(A), flare = o.flare ?? 0.4;
    const collar = s => 1 - sm(0, 2.6 * r0, s), inward = par.p.clone().sub(A).setY(0);
    if (inward.lengthSq() < 1e-6) inward.set(0, 0, -1); else inward.normalize();
    const Q = A.clone().addScaledVector(curve.getTangent(0), -1.4 * r0).addScaledVector(inward, 1.1 * r0);
    if (Q.distanceTo(par.p) > par.r - r0 * 0.6) Q.lerp(par.p, 0.6);
    const tA = Q.distanceTo(A) / (Q.distanceTo(A) + L);
    const rad = u => {
      const v = THREE.MathUtils.clamp(u, 0, 1), r = lerp(r0, r1, v) * (v > 0.88 ? lerp(1, 0.6, (v - 0.88) / 0.12) : 1);
      return r * (1 + flare * collar(u * L)) * (u < 0 ? 1 + 0.5 * u * (1 - tA) / tA : 1);
    };
    const pts = [Q, ...Array.from({ length: 17 }, (_, i) => curve.getPoint(i / 16).addScaledVector(inward, 0.5 * r0 * collar(i / 16 * L)))]
      .map(p => p.sub(V(off[0], off[1], 0)));
    addGeo(tubeGeo(pts, t => rad((t - tA) / (1 - tA)), { seg: o.seg ?? 12, noise: 0.1, rand, rings: o.rings ?? 40 }), mv ? mv.group : root);
    const n = Math.max(1, Math.round(curve.getLength() / 0.9));
    for (let i = 0; i < n && !(o.noHold && o.noCap); i++) {
      const t0 = i / n, t1 = (i + 1) / n;
      const p0 = curve.getPoint(t0), p1 = curve.getPoint(t1);
      const r = lerp(r0, r1, (t0 + t1) / 2);
      const steep = Math.abs(p1.y - p0.y) > Math.abs(p1.x - p0.x) * 1.6;
      const lift = steep ? 0 : r * 0.85;
      const hz = (p0.z + p1.z) / 2 + r * (steep ? 1 : 0.55), hf = stemFront((p0.x + p1.x) / 2, (p0.y + p1.y) / 2 + lift);
      if (!o.noHold && (hf === null || hz > hf - 0.05)) k.hold(p0.x, p0.y + lift, p1.x, p1.y + lift, (p0.z + p1.z) / 2 + r * (steep ? 1 : 0.55), o.mat ?? 'wood', { mover: mv, kind: o.kind });
      if (!mv && !o.noCap) k.solidCap(p0.x, p0.y, p1.x, p1.y, r, (p0.z + p1.z) / 2);
    }
    const br = { curve, mv, r0, r1, rad };
    branches.push(br);
    return br;
  }
  // leaf clusters grow from the branch itself: each puff sits behind and just above a point on the branch, close
  // enough that the branch runs through it, so every puff touches bark and sways with its branch
  const leafSpots = [];
  const leafCol = () => C.leaf[Math.floor(rand() * C.leaf.length)];
  function foliage(br, n = 3, s = 0.8, from = 0.55) {
    const b = br.mv ? br.mv.batch : B;
    for (let i = 0; i < n; i++) {
      const u = from + (1 - from) * i / Math.max(1, n - 1), k = s * (0.8 + rand() * 0.45);
      const T = br.curve.getTangent(u), S = T.clone().cross(V(0, 1, 0)).normalize();
      if (Math.abs(S.z) > 0.5) S.multiplyScalar(-Math.sign(S.z)); else if (i % 2) S.negate();
      const c = br.curve.getPoint(u).addScaledVector(S, (0.2 + rand() * 0.14) * k).add(V(0, (rand() * 0.3 - 0.05) * k, 0))
        .addScaledVector(T, i === n - 1 ? 0.12 * k : 0);
      b.add('ico', c.x, c.y, c.z, k * 1.2, k, k, leafCol(), [rand(), rand(), rand()]);
      b.add('ico', c.x + T.x * 0.45 * k, c.y + T.y * 0.45 * k - 0.08 * k, c.z + T.z * 0.45 * k + 0.06 * k, k * 0.8, k * 0.7, k * 0.7, leafCol(), [rand(), rand(), 0]);
      leafSpots.push({ x: c.x, y: c.y, k });
    }
  }
  // the crown's mass: leafy twigs off the back and sides of a stem, behind the climbing plane
  function twig(P, Rp, phi, len, rise, s) {
    const d = V(Math.sin(phi), 0, Math.cos(phi)), r0 = Math.min(0.3, Rp * 0.38);
    const A = P.clone().addScaledVector(d, Rp - 0.6 * r0);
    const at = f => A.clone().addScaledVector(d, len * f).add(V(0, rise * len * f * (1.15 - 0.3 * f), 0)).toArray();
    foliage(branch(A.toArray(), at(0.5), at(1), r0, 0.06, { noHold: true, noCap: true, seg: 8, rings: 20 }), 5, s, 0.3);
  }

  // =========================================================
  // ROOTS (0–3)
  // =========================================================
  k.ledge(-16, 16, 0, 0.3, 'wood', { cp: 0 });
  for (const [x2, y1, s] of [[-4.2, 0.9, -1], [-2.6, 1.6, -1], [2.8, 1.4, 1], [4.6, 0.8, 1], [1.4, 1.9, 1]]) {
    const x1 = s * 0.9;
    branch([x1, y1 * 0.2 + 0.3, -0.2], [(x1 + x2) / 2, y1 * 0.1 + 0.02, 0.35], [x2 + s * 1.4, -0.3, 0.45], 0.34, 0.12, { mat: 'wood', sink: 0.5, flare: 0.45, noCap: true });
  }
  // the rest of the root flare, all the way round: buttresses that leave the trunk low, hug the ground and dive in
  {
    const O = V(AX(0), 0, AZ(0)), Rb = R(0);
    for (const [deg, len] of [[88, 4.6], [-92, 4.2], [124, 3.8], [-128, 4.4], [156, 4.0], [-160, 3.6], [180, 4.2]]) {
      const th = deg * Math.PI / 180, d = V(Math.sin(th), 0, Math.cos(th)), side = V(d.z, 0, -d.x).multiplyScalar((rand() - 0.5) * 0.9);
      const at = (k, y) => O.clone().addScaledVector(d, k).add(V(0, y, 0));
      const pts = [at(Rb * 0.5, 1.7), at(Rb * 0.9, 0.5), at(Rb + 0.8, 0.05).add(side), at(Rb + len * 0.6, -0.05).addScaledVector(side, -0.6), at(Rb + len, -0.35)];
      addGeo(tubeGeo(pts, t => lerp(0.1, 0.6, (1 - t) ** 1.7) * Math.min(1, 0.55 + t * 2.5), { seg: 12, noise: 0.12, rand, rings: 32 }));
    }
  }
  fungus(-0.55, 1.95, 0.55); fungus(0.7, 2.85, 0.45); fungus(-0.2, 3.7, 0.4, '#FFB3A1');
  knot(0.45, 1.25, 1, null, 'plank'); knot(-0.7, 0.85, 0.9, null, 'pocket'); knot(0.05, 2.4, 1, null, 'knot');
  // moss + mushrooms on the ground
  for (let i = 0; i < 14; i++) { const x = -6 + rand() * 12; B.add('sph', x, 0.02, 0.6 + rand() * 1.5, 0.6 + rand(), 0.12, 0.4, C.moss); }
  for (const [x, z] of [[-3.1, 1.1], [2.3, 0.9], [3.6, 1.5]]) { B.add('cyl', x, 0.08, z, 0.06, 0.16, 0.06, '#FFFFFF'); B.add('sph', x, 0.18, z, 0.22, 0.12, 0.22, '#E8453C'); }

  // =========================================================
  // TRUNK (3–10): knots, ivy, nailed slats, an owl's hollow
  // =========================================================
  // an old ladder of boards nailed up toward the treehouse; around the owl's hollow the wood is cracked and pecked
  [[-0.35, 4.6, 'plank'], [0.5, 5.3, 'plank'], [-0.55, 6.05, 'crack'], [0.25, 6.8, 'plank'], [-0.2, 7.6, 'crack'], [0.6, 9.2, 'pocket'], [-0.45, 9.85, 'pocket'], [0.1, 10.5, 'plank']]
    .forEach(([x, y, kind]) => knot(x, y, 1, null, kind));
  // ivy: sloped vine with leaves, grabbable
  {
    const pts = [[-1.05, 2.2], [-0.7, 3.5], [-0.95, 4.9], [-0.55, 6.4], [-0.8, 7.8], [-0.4, 9.0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
      const z1 = trunkFront(x1, y1) + 0.05, z2 = trunkFront(x2, y2) + 0.05;
      addGeo(tubeGeo([V(x1, y1, z1), V((x1 + x2) / 2 + 0.08, (y1 + y2) / 2, (z1 + z2) / 2 + 0.03), V(x2, y2, z2)], [0.05, 0.045], { seg: 6 }));
      k.hold(x1, y1, x2, y2, (z1 + z2) / 2 + 0.05, 'plastic');
      for (let j = 0; j < 4; j++) {
        const t = rand(), x = x1 + (x2 - x1) * t + (rand() - 0.5) * 0.35, y = y1 + (y2 - y1) * t;
        B.add('sph', x, y, trunkFront(x, y) + 0.07, 0.2, 0.15, 0.06, j % 2 ? '#2E9E5E' : '#3BB273', [0, 0, rand() * 3]);
      }
    }
  }
  // owl hollow: the owl dozes until you come close, then follows you with its head
  {
    const x = 0.55, y = 8.25, z = trunkFront(x, y);
    pocket(x, y, 0.3, 0.39, 0.08);
    k.ledge(x - 0.24, x + 0.24, y - 0.36, z + 0.1, 'wood');
    const owl = new THREE.Group(), head = new THREE.Group(), dark = '#8A6A48';
    const m = (c, p = owl, geo = GEO.sph) => k.mesh(geo, toon(c), p);
    m('#B08B62').scale.set(0.34, 0.38, 0.26);
    const belly = m('#EAD5B0'); belly.scale.set(0.22, 0.26, 0.1); belly.position.set(0, -0.05, 0.09);
    for (const s of [-1, 1]) {
      const w = m(dark); w.scale.set(0.1, 0.28, 0.2); w.position.set(s * 0.15, -0.02, 0); w.rotation.z = s * 0.12;
      const f = m('#E8A33A'); f.scale.set(0.07, 0.035, 0.07); f.position.set(s * 0.07, -0.19, 0.08);
    }
    head.position.set(0, 0.22, 0.02); owl.add(head);
    m('#B08B62', head).scale.set(0.32, 0.26, 0.26);
    const eyes = [], lids = [];
    for (const s of [-1, 1]) {
      const disc = m('#F4E3C1', head); disc.scale.set(0.14, 0.14, 0.05); disc.position.set(s * 0.065, 0, 0.115);
      const eye = m('#FFE14D', head); eye.scale.setScalar(0.085); eye.position.set(s * 0.065, 0.005, 0.13);
      const pup = m('#121212', eye); pup.scale.setScalar(0.55); pup.position.z = 0.3;
      const lid = m(dark, head); lid.position.set(s * 0.065, 0.005, 0.132);
      const ear = m(dark, head, GEO.cone8); ear.scale.set(0.06, 0.12, 0.05); ear.position.set(s * 0.1, 0.14, 0); ear.rotation.z = -s * 0.35;
      eyes.push(eye); lids.push(lid);
    }
    const beak = m('#E8A33A', head, GEO.cone8); beak.scale.set(0.035, 0.07, 0.035); beak.position.set(0, -0.045, 0.14); beak.rotation.x = Math.PI + 0.3;
    const home = V(x, y - 0.1, z - 0.02);
    owl.position.copy(home);
    root.add(owl);
    let lastHoot = -99, doze = 1, hide = 0, duck = 0, wide = 0;
    startle.push((sx, sy, r) => {
      if (Math.hypot(sx - x, sy - y) > r) return;
      if (hide <= 0 && k.time - lastHoot > 1.5) { lastHoot = k.time; hoot(0.16); }
      hide = 2.5; wide = 4.5; doze = 0;
    });
    k.anim((dt, t, rig) => {
      const near = rig ? Math.hypot(rig.pos.x - x, rig.pos.y - y) : 99;
      hide -= dt; wide -= dt;
      duck += ((hide > 0 ? 1 : 0) - duck) * Math.min(1, dt * (hide > 0 ? 14 : 2.5));
      owl.position.set(home.x, home.y - 0.08 * duck, home.z - 0.42 * duck);
      for (const e of eyes) e.scale.setScalar(0.085 * (wide > 0 ? 1.3 : 1));
      doze += ((near < 5 || wide > 0 ? 0 : 1) - doze) * Math.min(1, dt * 1.5);
      const lid = wide > 0 ? 0 : Math.max((t % 4.3) < 0.14 ? 1 : 0, doze * 0.55);
      for (const l of lids) { l.scale.set(0.095, 0.095 * Math.max(0.01, lid), 0.095); l.position.y = 0.005 + 0.0475 * (1 - lid); }
      let turn = rig && near < 9 ? THREE.MathUtils.clamp((rig.pos.x - x) * 0.5, -1.1, 1.1) : 0;
      if (near >= 5 && t % 11 > 9) turn = (Math.floor(t / 11) % 2 ? 1 : -1) * 1.9;
      head.rotation.y += (turn - head.rotation.y) * Math.min(1, dt * 5);
      head.rotation.x = rig && near < 9 ? THREE.MathUtils.clamp((y - rig.pos.y) * 0.12, -0.35, 0.35) : 0;
      head.rotation.z = Math.sin(t * 0.8) * 0.08 + (near < 3 ? Math.sin(t * 2.1) * 0.12 : 0);
      owl.scale.y = 1 + Math.sin(t * 1.6) * 0.015;
      if (near < 2.4 && t - lastHoot > 12) { lastHoot = t; hoot(); }
    });
  }

  // =========================================================
  // TREEHOUSE (checkpoint) on the right, rope ladder down
  // =========================================================
  const TY = 11;
  const plank = canvasTex(256, 128, (g, w, h) => {
    g.fillStyle = C.wood; g.fillRect(0, 0, w, h);
    g.fillStyle = '#A97C48';
    for (let y = 0; y < h; y += 32) { g.fillRect(0, y, w, 4); for (let i = 0; i < 3; i++) g.fillRect((y * 7 + i * 97) % w, y + 12, 30, 2); }
    g.fillStyle = '#5E3B22'; for (let y = 16; y < h; y += 32) for (const x of [8, w - 12]) g.fillRect(x, y, 4, 4);
  }, [2, 1.3]);
  {
    const x1 = 0.7, x2 = 5.1;
    k.box(x1, x2, TY - 0.22, TY, -2.15, 0.55, C.woodDark);
    for (let x = x1 + 0.1; x < x2; x += 0.3) k.box(x, x + 0.26, TY - 0.01, TY + 0.005, -2.05, 0.5, C.wood, { solid: false });
    k.ledge(x1 + 0.05, x2 - 0.05, TY, 0.55, 'wood', { cp: 1 });
    // knee braces from the deck's outer edge down into the trunk, with joists under the deck
    const beam = (p, q, w, color) => {
      const d = q.clone().sub(p), e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.clone().normalize()));
      B.add('box', (p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2, w, d.length(), w, color, [e.x, e.y, e.z]);
    };
    const sideX = (y, z) => AX(y) + Math.sqrt(Math.max(0, R(y) ** 2 - (z - AZ(y)) ** 2));
    for (const [x, z] of [[4.75, -1.95], [4.75, -0.95], [3.7, 0.0]]) {
      const yb = TY - 1.9, zb = Math.min(z, -0.25);
      beam(V(x, TY - 0.2, z), V(sideX(yb, zb) - 0.2, yb, zb), 0.13, C.woodDark);
      B.add('box', (x1 + x) / 2, TY - 0.28, z, x - x1, 0.12, 0.12, C.woodDark);
    }
    // railing (not solid: you can stand on the deck behind it)
    k.box(x1, x2, TY + 0.92, TY + 1.0, 0.42, 0.52, C.wood, { solid: false });
    for (let x = x1 + 0.05; x <= x2; x += 0.55) k.box(x - 0.04, x + 0.04, TY, TY + 0.92, 0.44, 0.5, C.woodDark, { solid: false });
    k.ledge(x1 + 0.05, x2 - 0.05, TY + 1.0, 0.5, 'wood', { cp: 1 });
    // the hut
    const wall = k.mesh(GEO.box, toon('#fff', { map: plank }));
    wall.scale.set(3.0, 2.5, 2.0); wall.position.set(3.0, TY + 1.25, -1.0);
    k.solidBox(1.5, 4.5, TY, TY + 2.5, 0.02);
    k.box(2.45, 3.25, TY + 1.15, TY + 1.95, 0, 0.03, '#2E47A3', { solid: false });
    k.box(2.35, 3.35, TY + 1.95, TY + 2.05, 0, 0.1, C.woodDark, { solid: false });
    k.box(2.3, 3.4, TY + 1.06, TY + 1.15, 0, 0.18, C.woodDark, { solid: false });
    k.ledge(2.35, 3.35, TY + 1.15, 0.18, 'wood');
    B.add('box', 2.85, TY + 1.55, 0.04, 0.03, 0.8, 0.01, '#FFFFFF', [0, 0, 0]);
    k.box(1.7, 2.25, TY, TY + 1.8, 0, 0.03, '#E8453C', { solid: false });
    B.add('sph', 2.15, TY + 0.9, 0.06, 0.05, 0.05, 0.05, '#FFE14D');
    // roof: two slopes + eave you can grab
    const roofM = toon(C.roof);
    const pitch = Math.atan2(0.92, 1), RL = Math.hypot(1, 0.92) + 0.15, ridge = TY + 3.46;
    for (const s of [-1, 1]) {
      const m = k.mesh(GEO.box, roofM); m.scale.set(3.6, 0.08, RL);
      m.position.set(3.0, ridge - RL / 2 * Math.sin(pitch), -1.0 + s * RL / 2 * Math.cos(pitch)); m.rotation.x = s * pitch;
    }
    B.add('box', 3.0, ridge + 0.03, -1.0, 3.7, 0.1, 0.16, '#B8322B');
    const tri = new THREE.Shape(); tri.moveTo(-1.0, 0); tri.lineTo(1.0, 0); tri.lineTo(0, 0.92);
    const gable = k.mesh(new THREE.ExtrudeGeometry(tri, { depth: 2.9, bevelEnabled: false }).rotateY(Math.PI / 2), toon('#fff', { map: plank }));
    gable.position.set(1.55, TY + 2.5, -1.0);
    k.box(1.15, 4.85, TY + 2.38, TY + 2.52, 0.1, 0.3, '#B8322B');
    k.ledge(1.2, 4.8, TY + 2.52, 0.3, 'wood');
    k.solidBox(1.15, 4.85, TY + 2.38, TY + 3.4, 0.3);
    // flag + lantern
    B.add('box', 4.6, TY + 3.7, -1.0, 0.04, 1.2, 0.04, C.woodDark);
    const flag = k.mesh(GEO.box, toon('#3D5AFE')); flag.scale.set(0.55, 0.32, 0.02); flag.position.set(4.9, TY + 4.1, -1.0);
    k.anim((dt, t) => { flag.rotation.y = Math.sin(t * 4) * 0.25 + gustAt(t) * 0.6; });
    // rope ladder hanging off the deck
    const lx = 4.3;
    for (const dx of [-0.2, 0.2]) B.add('cyl', lx + dx, TY - 1.35, 0.5, 0.03, 2.7, 0.03, C.rope);
    for (let y = TY - 2.6; y < TY - 0.2; y += 0.38) { B.add('cyl', lx, y, 0.5, 0.05, 0.44, 0.05, C.woodDark, [0, 0, Math.PI / 2]); k.ledge(lx - 0.18, lx + 0.18, y + 0.03, 0.52, 'wood'); }
  }

  // =========================================================
  // LOWER BOUGHS (13.5–20)
  // =========================================================
  // above the treehouse the trunk is old and gnarled: burls and knots, and it splits as it nears the fork
  [[0.2, 12.2, 'knot'], [-0.4, 12.9, 'burl'], [0.35, 13.7, 'knot'], [0.55, 14.45, 'knot'], [-0.3, 15.2, 'burl'], [0.45, 16.0, 'pocket'], [-0.5, 17.4, 'burl'], [0.2, 18.3, 'knot'], [-0.25, 19.3, 'crack'], [0.3, 20.05, 'crack']]
    .forEach(([x, y, kind]) => knot(x, y, 1, null, kind));
  const leftBough = branch([-0.4, 14.6, 0], [-3.6, 15.9, 0.15], [-7.6, 17.4, 0.1], 0.55, 0.18);
  const rightBough = branch([0.5, 16.7, 0], [3.6, 17.9, 0.15], [7.2, 18.8, 0.1], 0.5, 0.16);
  branch([0.3, 15.0, 0], [1.6, 15.5, 0.1], [2.8, 16.0, 0.05], 0.24, 0.1);
  branch([-0.2, 18.6, 0], [-1.6, 19.4, 0.1], [-2.6, 20.4, 0.05], 0.22, 0.09);
  foliage(leftBough, 4, 0.95); foliage(rightBough, 4, 0.95);
  // rope swing hanging off the left bough
  {
    const sx = -4.2, sy = 16.05;
    const mv = k.mover(sx, sy, t => 0.14 * Math.sin(t * 1.4) + 0.12 * gustAt(t));
    mv.batch.add('cyl', sx - 0.25, sy - 1.6, 0.4, 0.03, 3.2, 0.03, C.rope);
    mv.batch.add('cyl', sx + 0.25, sy - 1.6, 0.4, 0.03, 3.2, 0.03, C.rope);
    mv.batch.add('box', sx, sy - 3.2, 0.4, 0.75, 0.06, 0.25, C.woodDark);
    k.hold(sx - 0.25, sy - 3.0, sx - 0.25, sy - 0.3, 0.42, 'plastic', { mover: mv });
    k.hold(sx + 0.25, sy - 3.0, sx + 0.25, sy - 0.3, 0.42, 'plastic', { mover: mv });
    k.hold(sx - 0.3, sy - 3.17, sx + 0.3, sy - 3.17, 0.45, 'wood', { mover: mv });
  }
  // bird nest woven onto the right bough
  const perch = (br, u, up = 0) => { const p = br.curve.getPoint(u); return [p.x, p.y + br.rad(u) + up, p.z]; };
  {
    const [x, y, z] = perch(rightBough, 0.64, 0.04);
    B.add('cyl', x, y, z, 0.6, 0.2, 0.5, '#B3874F');
    B.add('tor', x, y + 0.09, z, 0.62, 0.5, 1.6, '#9C6B3A', [Math.PI / 2, 0, 0]);
    for (let i = 0; i < 6; i++) B.add('box', x + (rand() - 0.5) * 0.3, y + 0.06, z + (rand() - 0.5) * 0.2, 0.5, 0.022, 0.022, '#8C6239', [0, rand() * 3, (rand() - 0.5) * 0.5]);
    for (const dx of [-0.1, 0.05, 0.17]) B.add('sph', x - 0.04 + dx, y + 0.12, z, 0.1, 0.12, 0.1, '#BFE3F2');
  }

  // =========================================================
  // FORK (checkpoint) + MIDDLE (21–28)
  // =========================================================
  const rightLeader = branch([0.5, 20.3, -0.3], [2.9, 25.5, -0.2], [4.3, 31.0, -0.3], 0.85, 0.3, { noHold: true });
  rightLeader.curve.getPoints(40).forEach((p, i) => stems.push({ p, r: lerp(0.85, 0.3, i / 40) }));
  foliage(rightLeader, 5, 1.1, 0.5);
  // crotch where it splits: a long burl to stand on
  B.add('sph', 0.1, 20.62, 0.0, 0.8, 0.2, 0.28, C.barkDark);
  B.add('sph', 0.1, 20.6, 0.05, 0.5, 0.1, 0.14, '#3E2716');
  k.ledge(-0.55, 0.75, 20.75, 0.22, 'wood', { cp: 2 });
  // the left leader: a burl at the fork, woodpecker holes below the birdhouse, a board left from nailing it up
  ['burl', 'knot', 'crack', 'pocket', 'knot', 'pocket', 'knot', 'plank', 'crack']
    .forEach((kind, i) => { const y = [21.6, 22.4, 23.2, 24.0, 24.8, 25.6, 26.4, 27.3, 28.1][i]; knot(LX(y) + (i % 2 ? -0.28 : 0.3), y, 0.95, leaderFront, kind); });
  [0.2, 0.32, 0.44, 0.56, 0.68].forEach((t, i) => {
    const p = rightLeader.curve.getPoint(t), z = p.z + THREE.MathUtils.lerp(0.85, 0.3, t);
    const x = p.x + (i % 2 ? -0.15 : 0.15);
    if (i % 2) B.add('cyl', x, p.y - 0.06, z + 0.02, 0.34, 0.1, 0.26, '#D9B48A', [Math.PI / 2, 0, 0]);
    else barkLump(x, p.y - 0.14, z - 0.06, 0.5, 0.34, 0.32);
    k.ledge(x - 0.12, x + 0.12, p.y, z + 0.06, 'wood');
  });
  fungus(-0.95, 25.15, 0.4, '#F4E3C1', leaderFront);
  const midL = branch([-1.2, 23.4, 0], [-3.2, 24.0, 0.1], [-5.6, 25.3, 0.0], 0.3, 0.12);
  const midR = branch([2.3, 24.4, 0], [3.9, 24.6, 0.1], [5.8, 25.6, 0.0], 0.26, 0.1);
  foliage(midL, 3, 0.85); foliage(midR, 3, 0.85);
  // birdhouse nailed to the leader; a blue tit pops out to look around
  {
    const x = -1.25, y = 26.9, z = leaderFront(x, y);
    k.box(x - 0.25, x + 0.25, y - 0.35, y + 0.15, z - 0.1, z + 0.28, '#7FD1FF');
    for (const s of [-1, 1]) B.add('box', x + s * 0.17, y + 0.27, z + 0.09, 0.42, 0.05, 0.48, C.roof, [0, 0, -s * 0.75]);
    B.add('cyl', x, y - 0.1, z + 0.285, 0.12, 0.01, 0.12, '#1C1C1C', [Math.PI / 2, 0, 0]);
    B.add('cyl', x, y - 0.27, z + 0.33, 0.02, 0.1, 0.02, C.woodDark, [Math.PI / 2, 0, 0]);
    k.ledge(x - 0.2, x + 0.2, y + 0.44, z + 0.15, 'wood');
    const tit = new THREE.Group(), m = (c, geo = GEO.sph) => k.mesh(geo, toon(c), tit);
    m('#FFD23F').scale.set(0.1, 0.09, 0.09);
    const cap = m('#2E6FD8'); cap.scale.set(0.1, 0.05, 0.09); cap.position.y = 0.03;
    for (const s of [-1, 1]) { const e = m('#121212'); e.scale.setScalar(0.02); e.position.set(s * 0.028, 0.008, 0.04); }
    const beak = m('#F2A65A', GEO.cone8); beak.scale.set(0.02, 0.04, 0.02); beak.rotation.x = Math.PI / 2; beak.position.set(0, -0.006, 0.055);
    tit.position.set(x, y - 0.1, z + 0.2); root.add(tit);
    let out = 0, wasOut = false, hide = 0;
    startle.push((sx, sy, r) => {
      if (Math.hypot(sx - x, sy - y) > r + 0.5) return;
      if (out > 0.3) tweet(0.07);
      hide = 4 + Math.random() * 2;
    });
    k.anim((dt, t) => {
      const want = (hide -= dt) > 0 ? 0 : (t + 2) % 7 < 3.4 ? 1 : 0;
      out += (want - out) * Math.min(1, dt * (want ? 4 : 10));
      tit.position.z = z + 0.2 + 0.12 * out;
      tit.rotation.y = Math.sin(t * 2.6) * 0.7 * out;
      tit.rotation.x = Math.sin(t * 5.3) * 0.15 * out;
      if (out > 0.9 && !wasOut) tweet(0.03);
      wasOut = out > 0.9;
    });
  }
  // squirrel: scurries along the right bough between the trunk and the nest, stops to sit up and nibble
  {
    const sq = new THREE.Group(), body = new THREE.Group(), head = new THREE.Group(), tail = new THREE.Group(), fur = '#C8743A';
    const m = (c, p = body, geo = GEO.sph) => k.mesh(geo, toon(c), p);
    sq.add(body); root.add(sq);
    m(fur).scale.set(0.26, 0.17, 0.15);
    const belly = m('#F0C89A'); belly.scale.set(0.17, 0.09, 0.11); belly.position.set(0.04, -0.05, 0);
    head.position.set(0.14, 0.08, 0); body.add(head);
    m(fur, head).scale.set(0.15, 0.13, 0.12);
    const snout = m(fur, head); snout.scale.set(0.07, 0.055, 0.06); snout.position.set(0.07, -0.015, 0);
    const nose = m('#3A2418', head); nose.scale.setScalar(0.025); nose.position.set(0.105, -0.005, 0);
    for (const s of [-1, 1]) {
      const eye = m('#121212', head); eye.scale.setScalar(0.03); eye.position.set(0.04, 0.025, s * 0.05);
      const ear = m(fur, head, GEO.cone8); ear.scale.set(0.035, 0.07, 0.03); ear.position.set(-0.01, 0.08, s * 0.035);
    }
    const legs = [[0.08, 1], [0.08, -1], [-0.08, 1], [-0.08, -1]].map(([lx, s]) => { const l = m('#A85E2C'); l.scale.set(0.06, 0.09, 0.05); l.position.set(lx, -0.11, s * 0.06); return l; });
    tail.position.set(-0.13, 0.04, 0); body.add(tail);
    for (const [tx, ty, sx, sy] of [[-0.04, 0.06, 0.11, 0.15], [-0.07, 0.19, 0.12, 0.15], [-0.02, 0.3, 0.1, 0.11]]) { const p = m('#E0904F', tail); p.scale.set(sx, sy, 0.1); p.position.set(tx, ty, 0); }
    const br = rightBough, U0 = 0.12, U1 = 0.54, T = V();
    const sqd = { u: 0.3, goal: 0.5, dir: 1, mode: 'run', timer: 0, speed: 0.12, sit: 0, alert: 0, from: 0 };
    startle.push((sx, sy, r) => {
      const q = sqd, p = br.curve.getPoint(q.u);
      if (Math.hypot(sx - p.x, sy - p.y) > r + 0.4) return;
      const end = [U0, U1].map(u => br.curve.getPoint(u)), far = Math.hypot(sx - end[0].x, sy - end[0].y) > Math.hypot(sx - end[1].x, sy - end[1].y) ? U0 : U1;
      if (q.alert <= 0) chitter();
      q.alert = 3.5; q.from = sx;
      if (Math.abs(far - q.u) > 0.03) { q.goal = far; q.mode = 'run'; q.speed = 0.4; } else { q.mode = 'sit'; q.timer = 3.5; }
    });
    k.anim((dt, t) => {
      const q = sqd;
      q.alert -= dt;
      if (q.mode === 'sit') {
        if ((q.timer -= dt) <= 0) {
          q.goal = U0 + Math.random() * (U1 - U0);
          if (Math.abs(q.goal - q.u) < 0.08) q.goal = q.u > (U0 + U1) / 2 ? U0 : U1;
          q.mode = 'run'; q.speed = 0.1 + Math.random() * 0.05;
        }
      } else {
        const step = Math.sign(q.goal - q.u) * q.speed * dt;
        q.dir = Math.sign(q.goal - q.u) || q.dir;
        if (Math.abs(q.goal - q.u) <= Math.abs(step)) { q.u = q.goal; q.mode = 'sit'; q.timer = q.alert > 0 ? 3.5 : 1.2 + Math.random() * 2.5; } else q.u += step;
      }
      q.sit += ((q.mode === 'sit' ? 1 : 0) - q.sit) * Math.min(1, dt * 6);
      const p = br.curve.getPoint(q.u), r = br.rad(q.u), run = 1 - q.sit, nibble = t % 4 < 2 && q.alert <= 0;
      if (q.alert > 0 && q.mode === 'sit') q.dir = q.from > p.x ? 1 : -1;
      br.curve.getTangent(q.u, T);
      sq.position.set(p.x, p.y + r + 0.16 + Math.abs(Math.sin(t * 18)) * 0.05 * run + q.sit * 0.05, p.z + r * 0.35);
      sq.rotation.z = Math.atan2(T.y, T.x);
      body.scale.x = q.dir;
      body.rotation.z = q.sit * 0.9 * q.dir;
      legs.forEach((l, i) => { l.rotation.z = Math.sin(t * 18 + i * 1.6) * 0.7 * run; });
      head.rotation.z = q.sit * (nibble ? -0.5 + Math.sin(t * 16) * 0.08 : 0.1);
      head.rotation.y = q.sit * (nibble ? 0 : Math.sin(t * 1.7) * 0.6);
      tail.rotation.z = 0.3 + Math.sin(t * 9) * 0.2 * run + q.sit * Math.sin(t * (q.alert > 0 ? 11 : 3)) ** 8 * 0.4;
    });
  }

  // =========================================================
  // CANOPY (28–34): thinner branches sway in the wind; a dead one snaps
  // =========================================================
  // young wood up top: small knots and the stubs of twigs that snapped off
  ['knot', 'stub', 'crack', 'knot', 'stub', 'pocket', 'knot', 'stub', 'stub', 'knot']
    .forEach((kind, i) => { const y = [29.2, 30.0, 30.9, 31.8, 32.7, 33.6, 34.5, 35.4, 36.3, 37.05][i]; knot(LX(y) + (i % 2 ? -0.22 : 0.24), y, 0.8, leaderFront, kind); });
  const sway = [
    branch([-2.2, 28.6, 0], [-4.2, 29.5, 0.1], [-6.6, 30.6, 0.0], 0.24, 0.08, { sway: 0.05 }),
    branch([-1.8, 30.4, 0], [-0.2, 31.0, 0.1], [1.9, 32.0, 0.0], 0.22, 0.08, { sway: 0.045 }),
    branch([3.6, 28.8, 0], [5.0, 29.8, 0.1], [6.8, 30.6, 0.0], 0.2, 0.07, { sway: 0.06 }),
    branch([-1.9, 33.0, 0], [-3.4, 33.9, 0.1], [-5.0, 35.0, 0.0], 0.18, 0.07, { sway: 0.05 }),
    branch([-1.6, 34.8, 0], [-0.4, 35.6, 0.1], [0.8, 36.6, 0.0], 0.16, 0.06, { sway: 0.05 }),
  ];
  sway.forEach(b => foliage(b, 4, 0.8, 0.45));
  // dead branch: grey, cracked, crumbles once touched
  {
    const x1 = -2.05, y1 = 31.4, x2 = -3.6, y2 = 31.75;
    const A = sink(V(x1, y1, 0.05), 0.15), stub = A.clone().lerp(axisNear(A).p, 0.5);
    const g = new THREE.Mesh(tubeGeo([stub, A, V((x1 + x2) / 2, y1 + 0.15, 0.1), V(x2, y2, 0.1)], t => lerp(0.14, 0.05, t), { seg: 8 }), toon('#9A9187'));
    g.castShadow = true;
    const h = k.hold(x1, y1 + 0.12, x2, y2 + 0.06, 0.18, 'wood', { kind: 'loose' });
    const grp = new THREE.Group(); grp.add(g); root.add(grp);
    k.looseMesh(h, grp);
  }
  // the crown: leafy twigs off the back of both leaders (never toward the route)
  const cr = rng(31);
  [17.5, 19, 20.5, 22, 23.5, 25, 26.5, 28, 29.5, 31, 32.5, 34, 35.5].forEach((y, i) => {
    const s = i % 2 ? 1 : -1, low = THREE.MathUtils.clamp((30 - y) / 12, 0, 1);
    twig(V(AX(y), y, AZ(y)), R(y), Math.PI + s * (0.35 + cr() * 0.9), 3 + cr() * 1.8 + low, 0.35 + cr() * 0.45, 1.35 + cr() * 0.5 + low * 0.3);
  });
  [0.3, 0.45, 0.6, 0.75, 0.9].forEach((u, i) => {
    const s = i % 2 ? 1 : -1;
    twig(rightLeader.curve.getPoint(u), lerp(0.85, 0.3, u), Math.PI - s * (0.3 + cr() * 0.8), 2.4 + cr() * 1.6, 0.4 + cr() * 0.4, 1.3 + cr() * 0.5);
  });

  // =========================================================
  // CROWN (34–38): the summit flag
  // =========================================================
  const topY = 37.6;
  B.add('cyl', LX(topY), topY + 0.55, LZ(topY) + 0.3, 0.05, 1.1, 0.05, C.woodDark);
  const pennant = k.mesh(GEO.box, toon('#FFE14D'));
  pennant.scale.set(0.6, 0.36, 0.02); pennant.position.set(LX(topY) + 0.32, topY + 0.92, LZ(topY) + 0.3);
  k.anim((dt, t) => { pennant.rotation.y = Math.sin(t * 5) * 0.3 + gustAt(t) * 0.5; });
  B.add('box', LX(topY), topY + 0.12, LZ(topY) + 0.32, 0.9, 0.08, 0.08, C.woodDark);
  const finish = k.ledge(LX(topY) - 0.42, LX(topY) + 0.42, topY + 0.16, LZ(topY) + 0.38, 'wood', { kind: 'finish' });
  for (const [y, phi] of [[36.6, 2.4], [37.2, -2.3]]) twig(V(AX(y), y, AZ(y)), R(y), phi, 1.5, 0.9, 0.95);
  foliage({ curve: new THREE.CatmullRomCurve3([35.6, 36.9, 38.1].map(y => V(AX(y), y, AZ(y)))), mv: null }, 3, 0.9, 0.4);

  // ---- merge the bark tubes per parent: one draw call each ----
  for (const m of k.movers) m.batch.build();
  for (const [parent, geos] of parts) {
    const m = new THREE.Mesh(mergeGeos(geos), barkMat);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
  }
  buildScars();

  // =========================================================
  // SURROUNDINGS: meadow, hills, far trees, sun, clouds
  // =========================================================
  k.box(-80, 80, -0.6, 0, -40, 30, C.grass, { solid: false });
  for (let i = 0; i < 70; i++) { const x = -20 + rand() * 40, z = 0.5 + rand() * 6; B.add('cone8', x, 0.15, z, 0.08, 0.3 + rand() * 0.2, 0.08, '#5FB548', [0, 0, (rand() - 0.5) * 0.5]); }
  for (let i = 0; i < 24; i++) { const x = -18 + rand() * 36, z = 0.8 + rand() * 5; B.add('sph', x, 0.12, z, 0.14, 0.14, 0.14, ['#FFFFFF', '#FFE14D', '#FF8FB1', '#C7B8FF'][i % 4]); }
  const hr = rng(5);
  for (let i = 0; i < 9; i++) { const s = 18 + hr() * 22; B.add('sph', -90 + i * 22 + hr() * 8, -s * 0.55, -55 - hr() * 20, s * 1.6, s, s, C.hill[i % 3]); }
  for (let i = 0; i < 26; i++) {
    const x = (i % 2 ? 1 : -1) * (14 + hr() * 40), z = -14 - hr() * 26, h = 4 + hr() * 6;
    B.add('cyl', x, h * 0.3, z, 0.35, h * 0.6, 0.35, C.barkDark);
    B.add('ico', x, h * 0.75, z, h * 0.55, h * 0.6, h * 0.55, C.leaf[i % 4], [hr(), hr(), 0]);
  }
  B.build();
  const sun = new THREE.Mesh(new THREE.CircleGeometry(7, 40), new THREE.MeshBasicMaterial({ color: '#FFF1C9' }));
  sun.position.set(-30, 46, -90); root.add(sun);
  const clouds = [];
  for (let i = 0; i < 8; i++) {
    const g = new THREE.Group();
    for (let j = 0; j < 4; j++) { const s = new THREE.Mesh(GEO.sph, toon('#FFF6EA')); const r = 1.4 + hr() * 1.4; s.scale.set(r * 1.5, r, r); s.position.set(j * 1.8 - 3, hr() * 0.6, 0); g.add(s); }
    g.position.set(-50 + hr() * 100, 12 + hr() * 34, -34 - hr() * 10);
    clouds.push(g); root.add(g);
  }
  k.anim(dt => { for (const c of clouds) { c.position.x += dt * 0.5; if (c.position.x > 60) c.position.x = -60; } });

  // ---- life & events ----
  const birds = flock(k, [perch(leftBough, 0.74), perch(leftBough, 0.85), perch(rightBough, 0.73), perch(midL, 0.7), perch(midR, 0.69), [3.9, TY + 3.54, -1.0]], { color: '#FF8A5B', wing: '#C2563A', size: 0.7 });
  // butterflies wander over the flowers and among the leaves
  {
    const cols = ['#FFB0D0', '#FFE14D', '#7FD1FF', '#FF8A5B', '#C7B8FF'];
    const flies = [[-3, 0.8, 1.6], [2.5, 0.7, 1.3], [-1.2, 1.1, 2.4], [-5.2, 18.3, 0.8], [5.6, 26.0, 0.7]].map(([x, y, z], i) => {
      const g = new THREE.Group(), wings = [];
      const b = k.mesh(GEO.cyl, toon('#3A2418'), g); b.scale.set(0.02, 0.12, 0.02); b.rotation.x = Math.PI / 2;
      for (const s of [-1, 1]) {
        const w = new THREE.Group(), m = k.mesh(GEO.box, toon(cols[i % cols.length]), w);
        m.scale.set(0.14, 0.008, 0.12); m.position.x = s * 0.075; g.add(w); wings.push(w);
      }
      root.add(g);
      return { g, wings, home: V(x, y, z), ph: i * 1.7, off: V(), vel: V(), flee: 0 };
    });
    startle.push((sx, sy, r) => {
      for (const f of flies) {
        const p = f.g.position, d = Math.hypot(p.x - sx, p.y - sy);
        if (d > r + 0.8) continue;
        f.vel.set((p.x - sx) / (d + 0.1) * 2.5, 1.5 + Math.random(), 0.6 + Math.random() * 0.6); f.flee = 1.4;
      }
    });
    k.anim((dt, t) => {
      for (const f of flies) {
        const a = t * 0.6 + f.ph;
        if ((f.flee -= dt) > 0) { f.off.addScaledVector(f.vel, dt); f.vel.multiplyScalar(1 - dt); } else f.off.multiplyScalar(1 - Math.min(1, dt * 0.4));
        f.g.position.set(f.home.x + Math.sin(a) * 0.9, f.home.y + Math.sin(a * 2.3) * 0.3 + Math.sin(t * 9 + f.ph) * 0.04, f.home.z + Math.sin(a * 1.3) * 0.4).add(f.off);
        f.g.rotation.y = Math.atan2(Math.cos(a) * 0.9, Math.cos(a * 1.3) * 0.52);
        const flap = Math.sin(t * (f.flee > 0 ? 40 : 22) + f.ph) * 1.1;
        f.wings[0].rotation.z = flap; f.wings[1].rotation.z = -flap;
      }
    });
  }
  startle.push((x, y, r) => { if (birds.scare(x, y, r)) tweet(0.08); });
  // a grab among the leaves shakes a few loose
  const shed = (() => {
    const N = 32, mesh = new THREE.InstancedMesh(GEO.box, toon(), N), ps = [], M = new THREE.Matrix4(), Qt = new THREE.Quaternion(), E = new THREE.Euler(), S = V(), col = new THREE.Color();
    for (let i = 0; i < N; i++) { ps.push({ p: V(), v: V(), life: 0, r: 0 }); mesh.setColorAt(i, col.set(C.leaf[i % 4])); mesh.setMatrixAt(i, M.makeScale(0, 0, 0)); }
    root.add(mesh);
    let next = 0;
    k.anim((dt, t) => {
      ps.forEach((o, i) => {
        if (o.life <= 0) return;
        o.life -= dt; o.r += dt * 5;
        o.v.y = Math.max(o.v.y - 4 * dt, -0.7); o.v.x *= 1 - dt;
        o.p.addScaledVector(o.v, dt); o.p.x += Math.sin(t * 3 + i) * 0.3 * dt;
        const s = o.life > 0 ? 0.13 : 0;
        mesh.setMatrixAt(i, M.compose(o.p, Qt.setFromEuler(E.set(o.r, o.r * 0.7, 0)), S.set(s, s * 0.6, 0.01)));
      });
      mesh.instanceMatrix.needsUpdate = true;
    });
    return (x, y, z, n) => {
      for (let j = 0; j < n; j++) {
        const o = ps[next++ % N];
        o.p.set(x + (Math.random() - 0.5) * 0.6, y + Math.random() * 0.4, z);
        o.v.set((Math.random() - 0.5) * 1.5, 0.5 + Math.random(), 0.3 + Math.random() * 0.5);
        o.life = 2.5 + Math.random(); o.r = Math.random() * 6;
      }
    };
  })();
  k.onEvent.grab = e => {
    scare(e.x, e.y, 1.6);
    if (leafSpots.some(l => Math.hypot(l.x - e.x, l.y - e.y) < l.k * 0.6 + 0.5)) shed(e.x, e.y, e.z + 0.2, 5);
  };
  // slipping or falling ("getting loose") startles everything nearby; a long fall startles more
  let jolt = 0, loose = false;
  k.onEvent.slip = k.onEvent.fail = () => { jolt = Math.max(jolt, 3); };
  k.onEvent.splat = () => { jolt = 6; };
  k.anim((dt, t, rig) => {
    if (!rig) return;
    const free = rig.gripCount === 0 && rig.vel.y < -4 && rig.pos.y > 1.5;
    if (free && !loose) jolt = Math.max(jolt, 6);
    loose = free || (loose && rig.gripCount === 0);
    if (jolt) { scare(rig.pos.x, rig.pos.y, jolt); jolt = 0; }
  });
  drift(k, { count: 60, colors: ['#7FD36B', '#F2B84B', '#E8763A', '#3BB273'], area: [-9, 9, 0, 38], size: 0.14, fall: 0.5, wind: gustAt });
  let nextTweet = 3;
  k.anim((dt, t, rig) => { if (rig && t > nextTweet) { nextTweet = t + 2 + Math.random() * 5; if (rig.pos.y > 12) tweet(0.04); } });
  let lastGust = 0;
  k.tickers.push((dt, host) => {
    const g = gustAt(k.time);
    if (host && g > 0.05 && lastGust <= 0.05) k.emit({ type: 'gust', say: 'GUST!' });
    lastGust = g;
    for (const h of k.holds) if (h.mover) h.strain = 0.35 * g;
  });
  // wind is louder the higher you are and once you're out among the leaves
  let wind = null;
  k.anim((dt, t, rig) => {
    const a = audioOut();
    if (!a) return;
    wind ??= makeWind(a.ctx, a.master, 0.38);
    const y = rig ? rig.pos.y : 6;
    wind.update(dt, gustAt(t), THREE.MathUtils.clamp(y / 36, 0, 1), THREE.MathUtils.smoothstep(y, 10, 20));
  });
  const dispose = k.dispose;
  k.dispose = () => { wind?.stop(); dispose(); };
  dropper(k, {
    every: 20,
    spots: () => [[-3.6, 16.2], [3.5, 18.3], [-3.0, 24.2], [3.8, 24.8], [-4.4, 29.7], [0.4, 31.3], [-3.2, 34.1], [-0.6, 36.0], [-1.9, 20.6]],
    make: () => { const g = new THREE.Group(); const c = k.mesh(GEO.ico, toon('#8B5A2B'), g); c.scale.set(0.16, 0.24, 0.16); const cap = k.mesh(GEO.sph, toon('#5E3B22'), g); cap.scale.set(0.14, 0.08, 0.14); cap.position.y = 0.11; return g; },
    sound: ['whoosh', 1.8],
  });

  return Object.assign(k, {
    name: 'TREE', branches,
    checkpoints: [
      { name: 'ROOTS', y: 0, grips: [null, null, [0.22, 0], [-0.22, 0]] },
      { name: 'TREEHOUSE', y: TY, grips: [[2.0, TY + 1.0], [2.6, TY + 1.0], [2.5, TY], [2.1, TY]] },
      { name: 'THE FORK', y: 20.75, grips: [[-0.3, 21.6], [0.35, 21.3], [0.4, 20.75], [-0.2, 20.75]] },
    ],
    sections: [
      { name: 'ROOTS', y: 0 }, { name: 'TRUNK', y: 3.5 }, { name: 'TREEHOUSE', y: TY }, { name: 'BOUGHS', y: 13.8 },
      { name: 'THE FORK', y: 20.5 }, { name: 'CANOPY', y: 28 }, { name: 'CROWN', y: 34.5 },
    ],
    finish, top: topY + 1, bounds: [-8, 8],
  });
}
