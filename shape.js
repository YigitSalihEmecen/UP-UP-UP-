// Organic modelling: worn stone, rocks, mouldings, foliage. Everything returns plain indexed geometry with position, normal, uv and colour.
import * as THREE from 'three';
import { rng, toon, mergeGeos } from './kit.js';

const V3 = THREE.Vector3, { lerp, clamp, smoothstep } = THREE.MathUtils;
const frac = v => v - Math.floor(v);
const hash = (x, y, z) => frac(Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453);
export function noise(x, y, z = 0) {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), f = t => t * t * (3 - 2 * t), u = f(x - X), v = f(y - Y), w = f(z - Z);
  const q = k => lerp(lerp(hash(X, Y, Z + k), hash(X + 1, Y, Z + k), u), lerp(hash(X, Y + 1, Z + k), hash(X + 1, Y + 1, Z + k), u), v);
  return lerp(q(0), q(1), w) * 2 - 1;
}
export const fbm = (x, y, z = 0) => noise(x, y, z) * 0.55 + noise(x * 2.1 + 7, y * 2.1, z * 2.1) * 0.3 + noise(x * 4.3, y * 4.3 + 9, z * 4.3) * 0.15;

const finish = g => {
  const n = g.attributes.position.count;
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  if (!g.attributes.color) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
  if (!g.index) g.setIndex([...Array(n).keys()]);
  return g;
};
// Normals that stay smooth across seams but break where faces meet at more than `crease` radians: calm forms, crisp edges.
export function crease(geo, angle = 0.7) {
  const g = geo.index ? geo.toNonIndexed() : geo, p = g.attributes.position, n = p.count, F = [], at = new Map();
  const a = new V3(), b = new V3(), c = new V3(), q = (v, o) => Math.round(v * 2e3) - Math.round(o * 2e3);
  g.computeBoundingBox();
  const { min: lo, max: hi } = g.boundingBox, fits = hi.x - lo.x < 65 && hi.y - lo.y < 65 && hi.z - lo.z < 65; // three 17-bit numbers fit in one exactly
  const key = i => { const x = q(p.getX(i), lo.x), y = q(p.getY(i), lo.y), z = q(p.getZ(i), lo.z); return fits ? (x * 131072 + y) * 131072 + z : `${x},${y},${z}`; };
  for (let i = 0; i < n; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a);
    const f = b.clone().cross(c); F.push(f, f.clone().normalize());
    for (let j = i; j < i + 3; j++) { const k = key(j); (at.get(k) ?? at.set(k, []).get(k)).push(i / 3); }
  }
  const out = new Float32Array(n * 3), cos = Math.cos(angle);
  for (let i = 0; i < n; i++) {
    const me = F[Math.floor(i / 3) * 2 + 1]; a.set(0, 0, 0);
    for (const f of at.get(key(i))) if (F[f * 2 + 1].dot(me) >= cos) a.add(F[f * 2]);
    if (a.lengthSq() < 1e-14) a.copy(me);
    a.normalize().toArray(out, i * 3);
  }
  g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
  return finish(g);
}
// Push every vertex along (or by) noise. `amount` in metres, `size` = how big the lumps are.
export function rough(geo, { amount = 0.03, size = 0.5, seed = 1, angle = 0.7, mask } = {}) {
  const p = geo.attributes.position, s = seed * 13.7, v = new V3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = amount * (mask ? mask(v.x, v.y, v.z) : 1), x = v.x / size + s, y = v.y / size, z = v.z / size;
    p.setXYZ(i, v.x + k * fbm(x, y, z), v.y + k * fbm(x + 31, y, z), v.z + k * fbm(x, y + 57, z));
  }
  return crease(geo, angle);
}

// A block with rounded, worn edges of constant width whatever its size; centred. wear chips and softens it.
export function block(w, h, d, { bevel = 0.03, wear = 0, seed = 1, cell = 0.25 } = {}) {
  const b = Math.min(bevel, w / 2.2, h / 2.2, d / 2.2), S = [w, h, d];
  const cuts = S.map(L => { const n = wear ? Math.max(1, Math.min(14, Math.round((L - 2 * b) / cell))) : 1; return [-L / 2, ...Array.from({ length: n + 1 }, (_, i) => -L / 2 + b + (L - 2 * b) * i / n), L / 2]; });
  const pos = [], uv = [];
  for (let ax = 0; ax < 3; ax++) for (const sg of [-1, 1]) {
    const u = (ax + 1) % 3, v = (ax + 2) % 3, P = (i, j) => { const q = [0, 0, 0]; q[ax] = sg * S[ax] / 2; q[u] = cuts[u][i]; q[v] = cuts[v][j]; return q; };
    for (let i = 0; i < cuts[u].length - 1; i++) for (let j = 0; j < cuts[v].length - 1; j++) {
      const A = P(i, j), B = P(i + 1, j), C = P(i + 1, j + 1), D = P(i, j + 1);
      for (const q of sg > 0 ? [A, B, C, A, C, D] : [A, C, B, A, D, C]) { pos.push(...q); uv.push(ax === 0 ? q[2] : q[0], ax === 1 ? q[2] : q[1]); }
    }
  }
  const o = new V3(), c = new V3();
  for (let i = 0; i < pos.length; i += 3) { // pull the outer shell onto a rounded box
    o.set(pos[i], pos[i + 1], pos[i + 2]); c.set(clamp(o.x, b - w / 2, w / 2 - b), clamp(o.y, b - h / 2, h / 2 - b), clamp(o.z, b - d / 2, d / 2 - b));
    const e = o.clone().sub(c), k = (e.x ? 1 : 0) + (e.y ? 1 : 0) + (e.z ? 1 : 0);
    if (k > 1) o.copy(c).add(e.setLength(b));
    pos[i] = o.x; pos[i + 1] = o.y; pos[i + 2] = o.z;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return wear ? rough(g, { amount: wear, size: Math.max(0.12, Math.min(w, h, d) * 1.2), seed, angle: 0.9 }) : crease(g, 0.9);
}
// A boulder or cobble about 1 m across: squash it with scale. flat > 0 shears planes off it, like broken rock.
export function rock(seed = 1, { detail = 3, lump = 0.35, flat = 5, angle = 0.45 } = {}) {
  const g = new THREE.IcosahedronGeometry(0.5, detail), p = g.attributes.position, r = rng(seed * 977 + 5), v = new V3();
  const cutsN = Array.from({ length: flat }, () => [new V3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), 0.3 + r() * 0.16]);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); v.multiplyScalar(1 + lump * fbm(v.x * 2.4 + seed * 9, v.y * 2.4, v.z * 2.4));
    for (const [n, d] of cutsN) { const o = v.dot(n) - d; if (o > 0) v.addScaledVector(n, -o); }
    p.setXYZ(i, v.x, v.y, v.z);
  }
  return crease(g, angle);
}
// Turned forms (balusters, urns, capitals, finials, bells): [[radius, y], ...] from the bottom up; hard corners stay hard.
export const turned = (profile, seg = 20, angle = 0.6) => crease(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y)), seg), angle);
// A moulding: the profile [[out, y], ...] (out = towards the viewer) run along x, centred, closed at the back.
export function moulding(profile, length, { depth = 0.1, wear = 0, seed = 1, angle = 0.6 } = {}) {
  const s = new THREE.Shape([[-depth, profile[0][1]], ...profile, [-depth, profile.at(-1)[1]]].map(([o, y]) => new THREE.Vector2(-o, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: length, bevelEnabled: false, steps: wear ? Math.max(1, Math.round(length / 0.3)) : 1, curveSegments: 6 });
  g.translate(0, 0, -length / 2).rotateY(Math.PI / 2);
  return wear ? rough(g, { amount: wear, size: 0.35, seed, angle }) : crease(g, angle);
}
// A flat outline [[x, y], ...] given thickness with a soft edge; holes = more outlines. Brackets, tracery, signs, leaves of iron.
export function plate(outline, thick, { bevel = 0.012, holes = [], angle = 0.6 } = {}) {
  const pt = a => a.map(([x, y]) => new THREE.Vector2(x, y)), s = new THREE.Shape(pt(outline));
  s.holes = holes.map(h => new THREE.Path(pt(h)));
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, thick - 2 * bevel), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2 });
  g.translate(0, 0, bevel - thick / 2);
  return crease(g, angle);
}

// ---------- plants: real little leaves, because the ink pass outlines whole cards ----------
function leafInto(pos, col, o, dir, up, len, wid, c, fold = 0.35) {
  const side = dir.clone().cross(up).normalize(), n = side.clone().cross(dir).normalize(), at = (t, s, h) => o.clone().addScaledVector(dir, t * len).addScaledVector(side, s * wid).addScaledVector(n, h * len);
  const A = at(0, 0, 0), M = at(0.5, 0, 0), T = at(1, 0, -0.14), e = fold * 0.2, L = [at(0.24, -0.42, e), at(0.62, -0.46, e)], R = [at(0.24, 0.42, e), at(0.62, 0.46, e)];
  for (const [t, k] of [[[A, M, L[0]], 0.9], [[L[0], M, L[1]], 0.94], [[L[1], M, T], 1], [[A, R[0], M], 1.03], [[R[0], R[1], M], 1.07], [[R[1], T, M], 1.12]]) for (const q of t) { pos.push(q.x, q.y, q.z); col.push(c.r * k, c.g * k, c.b * k); }
}
const leafy = (pos, col) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return finish(g);
};
// A crown of foliage about 1 m across: soft lobes with leaves lying over them like scales, so the outline is leafy and the middle calm. 6 triangles a leaf.
export function foliage(seed = 1, { leaves = 150, size = 0.17, colors = ['#2F8F4E', '#46AE5C', '#6CC66A'], squash = 0.8, lobes = 9, core = true } = {}) {
  const r = rng(seed * 331 + 3), pos = [], col = [], C = colors.map(c => new THREE.Color(c)), d = new V3(), c = new THREE.Color();
  const L = Array.from({ length: lobes }, (_, i) => { const y = 1 - 2 * (i + 0.5) / lobes, a = i * 2.39996 + seed + r() * 0.6, q = Math.sqrt(1 - y * y); return [new V3(Math.cos(a) * q, y, Math.sin(a) * q), 0.75 + r() * 0.5]; });
  const R = d => 0.33 + 0.15 * L.reduce((m, [v, k]) => Math.max(m, k * smoothstep(d.dot(v), 0.35, 1)), 0);
  const tone = (d, j) => C[clamp(Math.floor((d.y * 0.45 + (R(d) - 0.4) * 2.2 + 0.5 + j) * C.length), 0, C.length - 1)];
  for (let i = 0; i < leaves; i++) {
    const y = 1 - 2 * (i + 0.5) / leaves, a = i * 2.39996 + r() * 0.5, q = Math.sqrt(1 - y * y);
    d.set(Math.cos(a) * q, y, Math.sin(a) * q);
    const o = d.clone().multiplyScalar(R(d) * 1.01); o.y *= squash;
    const dir = new V3((r() - 0.5) * 1.1 + d.x * 0.5, -1 + d.y * 0.4, (r() - 0.5) * 1.1 + d.z * 0.5).addScaledVector(d, 0.35).normalize();
    leafInto(pos, col, o, dir, d, size * (0.75 + r() * 0.5), size * 0.8, tone(d, (r() - 0.5) * 0.3));
  }
  const out = leafy(pos, col);
  if (!core) return out;
  const k = new THREE.IcosahedronGeometry(1, 5), p = k.attributes.position;
  for (let i = 0; i < p.count; i++) { d.fromBufferAttribute(p, i).normalize(); const q = R(d); p.setXYZ(i, d.x * q, d.y * q * squash, d.z * q); }
  return join([paint(crease(k, 1.2), (x, y, z) => c.copy(tone(d.set(x, y / squash, z).normalize(), -0.12)).multiplyScalar(0.9)), out]);
}
// Blades from one root: grass, reeds, moss fringe. About `height` tall.
export function tuft(seed = 1, { blades = 12, height = 0.3, spread = 0.12, width = 0.022, colors = ['#3E8F45', '#62B84F', '#8FD062'] } = {}) {
  const r = rng(seed * 71 + 9), pos = [], col = [], C = colors.map(c => new THREE.Color(c));
  for (let i = 0; i < blades; i++) {
    const a = r() * 6.283, k = r(), h = height * (0.55 + r() * 0.45), ox = Math.cos(a) * spread * 0.4 * k, oz = Math.sin(a) * spread * 0.4 * k, lx = Math.cos(a) * spread * (0.4 + k), lz = Math.sin(a) * spread * (0.4 + k), wx = -Math.sin(a) * width, wz = Math.cos(a) * width;
    const p = (t, s) => [ox + lx * t * t + wx * s, h * t * (1 - 0.18 * t), oz + lz * t * t + wz * s], q = [p(0, -1), p(0, 1), p(0.55, 0.75), p(0.55, -0.75), p(1, 0)], c0 = C[0], c1 = C[1 + Math.floor(r() * (C.length - 1))] ?? c0;
    for (const j of [0, 1, 2, 0, 2, 3, 3, 2, 4]) { pos.push(...q[j]); const c = j < 2 ? c0 : c1; col.push(c.r, c.g, c.b); }
  }
  return leafy(pos, col);
}
// Ivy, vines, garlands: leaves hanging along a path of [x, y, z] points, lying against a wall that faces +z. Add a thin tubeGeo for the stem.
export function ivy(points, { seed = 1, per = 14, size = 0.13, spread = 0.12, colors = ['#2C7A46', '#3F9C55', '#74BF63'] } = {}) {
  const r = rng(seed * 17 + 1), pos = [], col = [], C = colors.map(c => new THREE.Color(c)), k = new THREE.CatmullRomCurve3(points.map(p => new V3(...p))), n = Math.ceil(k.getLength() * per);
  for (let i = 0; i < n; i++) {
    const o = k.getPointAt((i + r()) / n); o.x += (r() - 0.5) * 2 * spread; o.y += (r() - 0.5) * spread; o.z += 0.02 + r() * 0.04;
    leafInto(pos, col, o, new V3((r() - 0.5) * 1.5, -0.9, 0.25 + r() * 0.3).normalize(), new V3(0, 0.3, 1), size * (0.6 + r() * 0.7), size * 0.85, C[Math.floor(r() * C.length)], 0.5);
  }
  return leafy(pos, col);
}

// ---------- colour ----------
// Vertex colours from a function (x, y, z, nx, ny, nz) → THREE.Color or css colour.
export function paint(geo, fn) {
  const p = geo.attributes.position, n = geo.attributes.normal, a = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) { const q = fn(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i)); (q.isColor ? q : c.set(q)).toArray(a, i * 3); }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}
// The house weathering: lighter worn tops, darker undersides, blotches, and an optional growth (moss, snow, soot) on ledges.
export function weather(geo, base, { blotch = 0.1, size = 0.7, under = 0.72, top = 1.08, growth, amount = 0.5, seed = 1 } = {}) {
  const b = new THREE.Color(base), g = growth && new THREE.Color(growth), c = new THREE.Color();
  return paint(geo, (x, y, z, nx, ny) => {
    const f = fbm(x / size + seed * 3, y / size, z / size);
    c.copy(b).multiplyScalar((1 + Math.round(f * 3) / 3 * blotch * 2) * (ny > 0.5 ? top : ny < -0.4 ? under : 1));
    if (g && ny > 0.35 && fbm(x / size * 2 + 40, z / size * 2, y / size) > 0.5 - amount) c.lerp(g, 0.9);
    return c;
  });
}

// ---------- putting it in the level ----------
export const join = geos => {
  const list = geos.map(finish), out = mergeGeos(list), col = new Float32Array(out.attributes.position.count * 3);
  let o = 0; for (const g of list) { col.set(g.attributes.color.array, o); o += g.attributes.color.array.length; }
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
};
export const place = (geo, x, y, z, { s = 1, sx = s, sy = s, sz = s, rx = 0, ry = 0, rz = 0 } = {}) =>
  geo.clone().applyMatrix4(new THREE.Matrix4().compose(new V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new V3(sx, sy, sz)));
export const paintMat = (o = {}) => toon('#fff', { vertexColors: true, ...o });
// Many copies of one geometry in one draw. items: { x, y, z, s | sx, sy, sz, rx, ry, rz, color (tint) }.
// sway: fn(t, item, i) → extra rotation z, for leaves, grass and cloth that must move without a vertex shader. prop: not climbable.
export function scatter(kit, geo, items, { mat = paintMat(), prop = false, shadow = true, sway, parent = kit.root } = {}) {
  const mesh = new THREE.InstancedMesh(geo, mat, items.length), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new V3(), s = new V3(), c = new THREE.Color();
  const put = (it, i, dz) => { const k = it.s ?? 1; mesh.setMatrixAt(i, m.compose(p.set(it.x, it.y, it.z), q.setFromEuler(e.set(it.rx ?? 0, it.ry ?? 0, (it.rz ?? 0) + dz)), s.set(it.sx ?? k, it.sy ?? k, it.sz ?? k))); };
  items.forEach((it, i) => { put(it, i, 0); mesh.setColorAt(i, c.set(it.color ?? '#fff')); });
  mesh.castShadow = shadow; mesh.receiveShadow = true; mesh.userData.prop = prop;
  parent.add(mesh);
  if (sway) kit.anim((dt, t, rig) => { if (rig && Math.abs((items[0]?.y ?? 0) - rig.pos.y) > 40) return; items.forEach((it, i) => put(it, i, sway(t, it, i))); mesh.instanceMatrix.needsUpdate = true; });
  return mesh;
}
