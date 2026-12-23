import * as THREE from 'three';

// The level as the player sees it, sampled once from the front: a height field the hands, feet and body all read,
// plus every edge in it a hand could hook over.
const R = 0.025;          // cell size
const LIP = 0.05;         // how far an edge must stick out to be held
const CLEAR = 3;          // cells of room the fingers need above it

const material = (zmin, zmax) => new THREE.ShaderMaterial({
  side: THREE.DoubleSide,
  vertexShader: `varying float vZ; varying float vUp;
    #include <common>
    void main() {
      #include <begin_vertex>
      #include <project_vertex>
      vec4 wp = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        wp = instanceMatrix * wp;
      #endif
      vZ = (modelMatrix * wp).z;
      // the scan camera isn't rotated, so view space is upright like the world
      #include <beginnormal_vertex>
      #include <defaultnormal_vertex>
      vUp = normalize(transformedNormal).y;
    }`,
  fragmentShader: `varying float vZ; varying float vUp;
    void main() {
      if (vUp > 0.9) discard;
      float q = floor(clamp((vZ - ${zmin.toFixed(1)}) / ${(zmax - zmin).toFixed(1)}, 0.0, 1.0) * 65535.0 + 0.5);
      gl_FragColor = vec4(floor(q / 256.0) / 255.0, mod(q, 256.0) / 255.0, 0.0, 1.0);
    }`,
});

export function bakeSurface(renderer, scene, lv) {
  const [ZMIN, ZMAX] = lv.depthRange ?? [-4, 6];
  const X0 = Math.min(-12, lv.bounds[0] - 1.5), X1 = Math.max(12, lv.bounds[1] + 1.5), Y0 = -1.5;
  const Y1 = Math.max(...lv.sections.map(s => s.y)) + 16;
  const W = Math.round((X1 - X0) / R), H = Math.min(renderer.capabilities.maxTextureSize, Math.round((Y1 - Y0) / R));
  const cam = new THREE.OrthographicCamera(X0, X1, Y0 + H * R, Y0, 0.5, ZMAX - ZMIN + 1);
  cam.position.set(0, 0, ZMAX + 0.5);
  cam.updateMatrixWorld();
  const mat = material(ZMIN, ZMAX), rt = new THREE.WebGLRenderTarget(W, H), px = new Uint8Array(W * H * 4);

  const shoot = hide => {
    hide = hide.filter(o => o.visible);
    hide.forEach(o => { o.visible = false; });
    const bg = scene.background, clear = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
    scene.background = null; scene.overrideMaterial = mat;
    renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(scene, cam);
    renderer.readRenderTargetPixels(rt, 0, 0, W, H, px);
    renderer.setRenderTarget(null); renderer.setClearColor(clear, alpha);
    scene.background = bg; scene.overrideMaterial = null;
    hide.forEach(o => { o.visible = true; });
    const f = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) f[i] = px[i * 4 + 3] ? ZMIN + (px[i * 4] * 256 + px[i * 4 + 1]) / 65535 * (ZMAX - ZMIN) : ZMIN;
    return f;
  };
  const others = scene.children.filter(o => o !== lv.root), props = [];
  lv.root.traverse(o => { if (o.userData.prop) props.push(o); });
  // whatever swings or crumbles is left out: the scan would keep its ghost where it was at the start
  const hide = [...others, ...props, ...lv.movers.map(m => m.group), ...lv.holds.filter(h => h.mesh).map(h => h.mesh)];
  const fixed = shoot(hide);
  // where whatever is in front ends: tells a block jutting out of the wall from a post or cable standing clear of it
  mat.side = THREE.BackSide;
  const back = shoot(hide);
  rt.dispose(); mat.dispose();

  const lip = new Uint8Array(W * H);
  for (let iy = 1; iy < H - CLEAR - 1; iy++) for (let ix = 2; ix < W - 2; ix++) {
    const i = iy * W + ix, z = fixed[i];
    if (z < ZMIN + 0.1 || z - fixed[i + 2 * W] < LIP) continue;
    let ok = true;
    for (let k = 2; k <= CLEAR && ok; k++) ok = z - fixed[i + k * W] >= LIP * 0.8;
    if (ok) lip[i] = 1;
  }
  // an edge has to run a hand's width at one depth: a stray spike or a steep silhouette isn't a hold
  const raw = lip.slice();
  for (let iy = 3; iy < H - 3; iy++) for (let ix = 3; ix < W - 3; ix++) {
    const i = iy * W + ix;
    if (!raw[i]) continue;
    let run = 1;
    for (const s of [-1, 1]) for (let k = 1, y = i; k <= 3; k++) {
      const j = [0, W, -W, 2 * W, -2 * W].map(o => y + s + o).find(j => raw[j] && Math.abs(fixed[j] - fixed[i]) < 0.08);
      if (j === undefined) break;
      run++; y = j;
    }
    if (run < 4) lip[i] = 0;
  }

  const at = (x, y) => {
    const fx = THREE.MathUtils.clamp((x - X0) / R - 0.5, 0, W - 1.001), fy = THREE.MathUtils.clamp((y - Y0) / R - 0.5, 0, H - 1.001);
    const ix = fx | 0, iy = fy | 0, tx = fx - ix, ty = fy - iy, i = iy * W + ix;
    return (fixed[i] * (1 - tx) + fixed[i + 1] * tx) * (1 - ty) + (fixed[i + W] * (1 - tx) + fixed[i + W + 1] * tx) * ty;
  };
  lv.surfaceAt = (x, y, r = 0.05) => Math.max(at(x, y), at(x + r, y), at(x - r, y), at(x, y + r), at(x, y - r));
  const cell = (x, y) => {
    const ix = Math.floor((x - X0) / R), iy = Math.floor((y - Y0) / R);
    return ix < 0 || iy < 0 || ix >= W || iy >= H ? -1 : iy * W + ix;
  };
  lv.wallAt = (x, y) => { const i = cell(x, y); return i < 0 ? ZMIN : fixed[i]; };
  // is depth z inside whatever is in front there, rather than behind it?
  lv.solidAt = (x, y, z) => { const i = cell(x, y); return i >= 0 && z < fixed[i] && back[i] < z; };
  const X = i => X0 + (i % W + 0.5) * R, Y = i => Y0 + (Math.floor(i / W) + 1) * R;
  const eachLip = (x, y, r, fn) => {
    const x1 = Math.max(0, Math.floor((x - r - X0) / R)), x2 = Math.min(W - 1, Math.floor((x + r - X0) / R));
    const y1 = Math.max(0, Math.floor((y - r - Y0) / R) - 1), y2 = Math.min(H - 1, Math.floor((y + r - Y0) / R));
    for (let iy = y1; iy <= y2; iy++) for (let ix = x1; ix <= x2; ix++) {
      const i = iy * W + ix;
      if (!lip[i]) continue;
      const d = Math.hypot(X(i) - x, Y(i) - y);
      if (d < r) fn(i, d);
    }
  };

  // hand-placed holds follow the level's shape only roughly: move each onto the edge, or at least the surface, it stands for
  const P = {};
  for (const h of lv.holds) {
    h.fit = null;
    if (h.mover || h.mesh) continue; // not in the scan, and placed on their own shape anyway
    const len = Math.hypot(h.bx - h.ax, h.by - h.ay), n = Math.max(2, Math.ceil(len / 0.1) + 1), fit = new Float32Array(n * 2);
    const upright = Math.abs(h.by - h.ay) > Math.abs(h.bx - h.ax) * 1.5;
    for (let k = 0; k < n; k++) {
      lv.holdPoint(h, k / (n - 1), P);
      let bi = -1, bd = 0.13;
      if (!upright) eachLip(P.x, P.y, 0.12, (i, d) => { d = Math.hypot(d, (fixed[i] - h.z) * 0.4); if (d < bd) { bd = d; bi = i; } });
      if (bi >= 0) { fit[k * 2] = Y(bi) - P.y; fit[k * 2 + 1] = fixed[bi] - h.z; continue; }
      const z = Math.max(at(P.x, P.y - 0.03), at(P.x, P.y));
      if (z - h.z > -0.3 && z - h.z < 0.6) fit[k * 2 + 1] = z - h.z;
    }
    h.fit = fit;
  }

  // edges nobody placed a hold on work just the same; each borrows material and weather from the closest real hold
  const edges = new Map();
  const edgeHold = i => {
    let h = edges.get(i);
    if (h) return h;
    const x = X(i), y = Y(i);
    let base = lv.holds[0], bd = 1e9;
    for (const q of lv.holds) { const d = Math.hypot((q.ax + q.bx) / 2 - x, (q.ay + q.by) / 2 - y); if (d < bd) { bd = d; base = q; } }
    h = { id: -2 - i, ax: x, ay: y, bx: x, by: y, z: fixed[i], mat: base.mat, kind: 'normal', cp: -1, mover: null, alive: true, timer: -1, small: true, get strain() { return bd < 2 ? base.strain : 0; } };
    edges.set(i, h);
    return h;
  };
  lv.holdById = id => id >= 0 ? lv.holds[id] : edgeHold(-2 - id);
  // everything holdable within r of a point: placed holds and visible edges alike
  lv.gripsNear = (x, y, r) => {
    const out = lv.nearAll(x, y, r);
    eachLip(x, y, r, (i, d) => out.push({ cell: i, x: X(i), y: Y(i), z: fixed[i], d, u: 0 }));
    return out;
  };
  lv.resolve = g => { if (g && !g.hold) g.hold = edgeHold(g.cell); return g; };
  lv.surface = { R, W, H, X0, Y0, ZMIN, fixed, lip };
}
