import * as THREE from 'three';
import { toon, mergeGeos, tubeGeo } from './kit.js';

// Clockwise as seen on screen (we look at the climber's back): L.ARM → R.ARM → R.LEG → L.LEG
export const LIMBS = [
  { name: 'L.ARM', arm: true, side: -1, color: '#3D5AFE' },
  { name: 'R.ARM', arm: true, side: 1, color: '#FF3D7F' },
  { name: 'R.LEG', arm: false, side: 1, color: '#00C48C' },
  { name: 'L.LEG', arm: false, side: -1, color: '#9B5CFF' },
];

// Distances in metres, torso mass = 1.
const G = 18;
const INERTIA = 0.09;
// off = where the wrist/ankle sits relative to the grabbed edge (hand wraps over, foot stands on)
const ARM = { a: 0.345, b: 0.345, max: 0.68, pull: 0.24, push: 0.5, k: 95, cap: 17, lock: 28, dangle: [0.12, -0.55], off: [0, -0.015, 0.045] };
const LEG = { a: 0.45, b: 0.45, max: 0.88, pull: 0.5, push: 0.74, k: 150, cap: 16, up: 0.32, dangle: [0.1, -0.8], off: [0, 0.06, 0.07] };
const ROOT = [[-0.19, 0.24], [0.19, 0.24], [0.11, -0.27], [-0.11, -0.27]];
const SNAP = 0.24;
const BODY_GAP = 0.3;        // how far the body likes to stay off the wall
const CHEST = 0.24, HIPS = 0.27; // shoulder and hip lines, measured from the waist
const TORSO = 0.16, HEAD = 0.17; // room each needs in front of whatever is behind it

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const cross = (ax, ay, bx, by) => ax * by - ay * bx;

const _sf = new Float32Array(80); // scenery depth under each point of the body

export class Climber {
  constructor(scene) {
    this.pos = new THREE.Vector2();
    this.vel = new THREE.Vector2();
    this.ang = 0;
    this.angVel = 0;
    // the spine leans and bends to fit the scenery: depth at the shoulders, waist and hips
    this.zs = this.zm = this.zh = 0.4;
    this.push = new THREE.Vector2();
    this.turn = 0;
    this.events = {};
    this.limbs = LIMBS.map((def, i) => ({
      ...def, i, p: def.arm ? ARM : LEG, root: ROOT[i],
      end: new THREE.Vector2(), endVel: new THREE.Vector2(), endZ: 0.3,
      target: new THREE.Vector2(), dragging: false, grip: null, stamina: 1, drain: 0, punch: 0,
    }));
    this.build(scene);
  }

  on(name, fn) { this.events[name] = fn; }
  emit(name, ...a) { this.events[name]?.(...a); }

  get z() { return (this.zs + this.zh) / 2; }
  get chestPitch() { return Math.asin(THREE.MathUtils.clamp((this.zs - this.zm) / CHEST, -0.85, 0.85)); }
  get hipPitch() { return Math.asin(THREE.MathUtils.clamp((this.zm - this.zh) / HIPS, -0.85, 0.85)); }
  rootOf(l, out = new THREE.Vector2()) {
    const c = Math.cos(this.ang), s = Math.sin(this.ang), k = l.arm ? (this.zs - this.zm) / CHEST : (this.zm - this.zh) / HIPS;
    const y = l.root[1] * Math.sqrt(1 - Math.min(0.72, k * k));
    return out.set(this.pos.x + l.root[0] * c - y * s, this.pos.y + l.root[0] * s + y * c);
  }
  rootZ(l) { return l.arm ? this.zs + 0.02 : this.zh; }
  gripTarget(l) { const o = l.p.off; return [l.grip.x + o[0], l.grip.y + o[1], l.grip.z + o[2]]; }
  // 2D reach left once the depth difference is paid for
  reach2D(l, z) { const dz = z - this.rootZ(l); return Math.sqrt(Math.max((l.p.max * 0.4) ** 2, l.p.max ** 2 - dz * dz)); }

  get gripCount() { return this.limbs.reduce((n, l) => n + (l.grip ? 1 : 0), 0); }

  reset(level, cp) {
    this.vel.set(0, 0);
    this.angVel = 0;
    this.ang = 0;
    const ax = [], ay = [];
    this.limbs.forEach((l, i) => {
      l.dragging = false;
      l.grip = null;
      l.stamina = 1;
      l.drain = 0;
      const g = cp.grips[i];
      if (g) {
        const n = level.nearest(g[0], g[1], 0.6);
        if (n) { l.grip = { hold: n.hold, u: n.u, x: n.x, y: n.y, z: n.z }; ax.push(n.x - l.root[0]); ay.push(n.y - l.root[1] + (l.arm ? -0.45 : 0.68)); }
      }
    });
    this.pos.set(ax.reduce((a, b) => a + b, 0) / ax.length, ay.reduce((a, b) => a + b, 0) / ay.length);
    const gz = this.limbs.filter(l => l.grip).map(l => l.grip.z);
    this.zs = this.zm = this.zh = (gz.length ? Math.max(...gz) : 0) + BODY_GAP;
    for (let i = 0; i < 30; i++) this.fitBody(level, 0.05);
    const r = new THREE.Vector2();
    for (const l of this.limbs) {
      this.rootOf(l, r);
      if (l.grip) l.end.set(l.grip.x, l.grip.y);
      else l.end.set(r.x + l.side * l.p.dangle[0], r.y + l.p.dangle[1]);
      l.endVel.set(0, 0);
      l.target.copy(l.end);
      l.endZ = l.grip ? l.grip.z : this.z;
    }
  }

  // the scenery behind a point of the body; anything well in front of the body is foreground it passes behind
  behind(level, x, y, z) {
    const f = level.wallAt(x, y);
    return f <= z + 0.45 || level.solidAt(x, y, z) ? f : level.depthAt(x, y, 0.05);
  }
  // Bend the spine round what's behind it: hips, waist and chest each keep clear of the scenery at their own height,
  // and follow the holds of their own limbs in and out.
  fitBody(level, dt) {
    const c = Math.cos(this.ang), s = Math.sin(this.ang), { x, y } = this.pos;
    const hard = [-1e9, -1e9, -1e9, -1e9], sum = [0, 0, 0, 0], n = [0, 0, 0, 0], ref = [this.zh, this.zm, this.zs, this.zs];
    const kc = Math.cos(this.chestPitch), kh = Math.cos(this.hipPitch);
    let k = 0;
    for (let v = -0.36; v < 0.63; v += 0.075) {
      const part = v < -0.13 ? 0 : v < 0.1 ? 1 : v < 0.38 ? 2 : 3, w = part === 3 ? 0.06 : 0.08, vy = v * (v < 0 ? kh : kc);
      for (let i = -2; i <= 2; i++) {
        const f = this.behind(level, x + i * w * c - vy * s, y + i * w * s + vy * c, ref[part]);
        hard[part] = Math.max(hard[part], f + (part === 3 ? HEAD : TORSO));
        _sf[k++] = f;
        if (f > ref[part] - 0.9) { sum[part] += f; n[part]++; }
      }
    }
    // the head sits twice as far up the chest's line as the shoulders do, so leaning in swings it in twice as deep
    const chest = Math.max(hard[2], hard[3] - 0.1, (hard[3] + 1.08 * this.zm) / 2.08);
    const rest = p => n[p] ? sum[p] / n[p] + BODY_GAP : -1e9;
    const free = [Math.max(0.32, hard[0], rest(0)), Math.max(0.32, chest, rest(2))];
    const want = [0, 1].map(arm => {
      // b: as far out as is comfortable for the holding limbs; far: as far as they can go when something solid is in the way
      let lo = free[arm], a = -1e9, b = 1e9, far = 1e9, m = 0, k = 0;
      for (const l of this.limbs) if (l.arm === !!arm && l.grip) {
        const gz = l.grip.z + l.p.off[2], d = 0.72 * l.p.max;
        k++; m += gz; a = Math.max(a, gz - d); b = Math.min(b, gz + d); far = Math.min(far, gz + 0.86 * l.p.max);
      }
      for (const l of this.limbs) if (l.arm === !!arm && l.dragging) {
        // lean out toward a hold the hand is going for; looked up once per move of the cursor, not every physics step
        if (l.ahead === undefined) l.ahead = level.gripsNear(l.target.x, l.target.y, SNAP).reduce((q, g) => (g.z <= this.z + 0.7 && (!q || g.d < q.d) ? g : q), null)?.z ?? null;
        if (l.ahead !== null) lo = Math.max(lo, l.ahead + l.p.off[2] - 0.5 * l.p.max);
      }
      if (!k) return { z: lo, max: 1e9, held: false };
      const need = arm ? chest : hard[0];
      return { z: Math.max(a > b ? (a + b) / 2 : Math.min(b, Math.max(lo, a, m / k)), Math.min(far, need)), max: Math.max(far, (a + b) / 2), held: true };
    });
    let [zh, zs] = [want[0].z, want[1].z];
    // hips hang under the chest until a foot is on
    if (!want[0].held && want[1].held) zh = Math.max(zh, zs - 0.12);
    const B = 0.36;
    if (zs > zh + B) zh = Math.min(want[0].max, zs - B);
    if (zh > zs + B) zs = Math.min(want[1].max, zh - B);
    zs = Math.min(zs, zh + B); zh = Math.min(zh, zs + B);
    const mid = (zs + zh) / 2, zm = THREE.MathUtils.clamp(Math.max(mid, hard[1]), mid, mid + 0.15);
    // Where the holds won't let the body lean out far enough, it slides off sideways instead, or down from under an overhang.
    let px = 0, py = 0, turn = 0;
    k = 0;
    for (let v = -0.36; v < 0.63; v += 0.075, k += 5) {
      const part = v < -0.13 ? 0 : v < 0.1 ? 1 : v < 0.38 ? 2 : 3, to = part === 0 ? zh : part === 1 ? zm : zs;
      const d = Math.min(1, (Math.max(_sf[k], _sf[k + 1], _sf[k + 2], _sf[k + 3], _sf[k + 4]) + 0.03 - to) / 0.15);
      if (d <= 0) continue;
      const slope = _sf[k + 4] + _sf[k + 3] - _sf[k + 1] - _sf[k], side = Math.abs(slope) < 0.04 ? 0 : -Math.sign(slope); // toward where it's shallower
      px += side * d; turn -= side * d * v;
      if (part === 3) py -= d;
    }
    px = THREE.MathUtils.clamp(px / 3, -1, 1); py = Math.max(-1, py / 2);
    this.push.set(px * c - py * s, px * s + py * c);
    this.turn = THREE.MathUtils.clamp(turn, -1, 1);
    const ease = (z, to, need) => z + (to - z) * (1 - Math.exp(-dt * (to > z && z < need ? 18 : 8)));
    this.zh = ease(this.zh, zh, hard[0]);
    this.zs = ease(this.zs, zs, chest);
    this.zm = ease(this.zm, zm, hard[1]);
  }

  // --- control API (one limb = one player) ---
  pick(i) {
    const l = this.limbs[i];
    l.prev = l.grip;
    l.grip = null;
    l.dragging = true;
    l.ahead = undefined;
  }
  aim(i, x, y) { const l = this.limbs[i]; if (l.target.x !== x || l.target.y !== y) { l.target.set(x, y); l.ahead = undefined; } }
  // a drop on nothing puts the limb back on the hold it came from, if that's still there and in reach
  drop(i, level) {
    const l = this.limbs[i], p = l.prev;
    l.dragging = false;
    const c = this.candidate(i, level);
    l.prev = null;
    if (c) this.grab(l, c, level);
    else if (p && p.hold.alive) {
      const P = {}, r = this.rootOf(l);
      level.holdPoint(p.hold, p.u, P);
      if (Math.hypot(P.x - r.x, P.y - r.y) <= this.reach2D(l, P.z + l.p.off[2]) + 0.1) {
        l.grip = { hold: p.hold, u: p.u, x: P.x, y: P.y, z: P.z };
        l.end.set(P.x, P.y);
        l.endVel.set(0, 0);
      } else this.emit('release', l);
    } else if (p) this.emit('release', l);
    return c;
  }
  release(i) {
    const l = this.limbs[i];
    if (l.grip) { l.grip = null; this.emit('release', l); }
  }
  legOk(l, x, y) {
    if (l.arm) return true;
    const r = this.rootOf(l), c = Math.cos(this.ang), s = Math.sin(this.ang);
    return -(x - r.x) * s + (y - r.y) * c <= l.p.up + 0.06;
  }
  // what the limb would hold if it let go now: the closest thing to where the hand or foot is seen, then to the cursor
  candidate(i, level) {
    const l = this.limbs[i], r = this.rootOf(l);
    for (const p of [l.end, l.target]) {
      const sz = level.surfaceAt(p.x, p.y);
      let best = null, bd = 1e9;
      for (const n of level.gripsNear(p.x, p.y, SNAP)) {
        if (Math.hypot(n.x - r.x, n.y - r.y) > this.reach2D(l, n.z + l.p.off[2]) + 0.1 || !this.legOk(l, n.x, n.y)) continue;
        const d = Math.hypot(n.d, (n.z - sz) * 0.6) - (n.hold ? 0.04 : 0); // a placed hold wins a tie: it may be a checkpoint or the finish
        if (d < bd) { bd = d; best = n; }
      }
      if (best) return level.resolve(best);
    }
    return null;
  }
  grab(l, c, level) {
    l.grip = { hold: c.hold, u: c.u, x: c.x, y: c.y, z: c.z };
    const speed = l.endVel.length();
    l.end.set(c.x, c.y);
    l.endVel.set(0, 0);
    l.punch = 1;
    level.touch(c.hold);
    this.emit('grab', l, c, speed);
  }
  fail(l, why) { l.grip = null; this.emit(why, l); }

  // --- physics ---
  step(dt, level) {
    const F = new THREE.Vector2(0, -G);
    let torque = 0;
    const r = new THREE.Vector2(), off = new THREE.Vector2(), vr = new THREE.Vector2(), d = new THREE.Vector2(), f = new THREE.Vector2();
    const P = {};

    for (const l of this.limbs) {
      if (!l.grip) continue;
      if (!l.grip.hold.alive) { this.fail(l, 'slip'); continue; }
      level.holdPoint(l.grip.hold, l.grip.u, P);
      l.grip.x = P.x; l.grip.y = P.y; l.grip.z = P.z;
    }
    const grips = this.gripCount;
    let armGrips = 0;
    for (const l of this.limbs) if (l.arm && l.grip) armGrips++;
    const footGrips = grips - armGrips;
    // lock-off: reaching up with one hand makes the gripping hands pull you higher
    const reaching = this.limbs.find(l => l.arm && l.dragging && l.target.y > this.rootOf(l).y + 0.05);
    const lock = reaching && armGrips > 0 ? 1 : 0;

    for (const l of this.limbs) {
      this.rootOf(l, r);
      off.subVectors(r, this.pos);
      vr.set(this.vel.x - this.angVel * off.y, this.vel.y + this.angVel * off.x);
      if (l.grip) {
        const [gx, gy] = this.gripTarget(l);
        // each grip wants the root straight below it (hang) or above it (stand / press)
        const wPush = l.arm ? smooth(-0.2, 0.2, r.y - gy) : 1;
        const pull = l.arm ? THREE.MathUtils.lerp(l.p.pull, 0.06, lock) : l.p.pull;
        const ty = gy + (wPush * l.p.push - (1 - wPush) * pull);
        f.set((gx - r.x) * l.p.k * 0.45, Math.max(0, ty - r.y) * l.p.k); // muscles lift, never drag down
        const cap = l.arm ? THREE.MathUtils.lerp(l.p.cap, l.p.lock, lock) : l.p.cap;
        if (f.length() > cap) f.setLength(cap);
        f.addScaledVector(vr, -2.2);
        F.add(f);
        torque += cross(off.x, off.y, f.x, f.y);
      } else if (l.dragging && grips > 0) {
        d.set(l.target.x - r.x, l.target.y - r.y);
        const over = d.length() - l.p.max;
        if (over > 0) {
          d.setLength(Math.min(over * 12, 5 + 3 * lock));
          F.add(d);
          torque += cross(off.x, off.y, d.x, d.y);
        }
      }
    }
    torque += -22 * this.ang - 3 * this.angVel;
    F.addScaledVector(this.vel, grips ? -0.6 : -0.08);

    this.vel.addScaledVector(F, dt);
    this.angVel += (torque / INERTIA) * dt;
    this.angVel *= grips ? 0.97 : 0.995;
    this.pos.addScaledVector(this.vel, dt);
    this.ang = THREE.MathUtils.clamp(this.ang + this.angVel * dt, -0.9, 0.9);
    this.fitBody(level, dt);
    if (this.push.x || this.push.y) {
      this.pos.addScaledVector(this.push, dt * 0.8);
      this.ang = THREE.MathUtils.clamp(this.ang + this.turn * dt * 1.5, -0.9, 0.9);
      const n = this.push.clone().normalize(), into = this.vel.dot(n);
      if (into < 0) this.vel.addScaledVector(n, -into);
    }

    // hard limb-length constraints in 3D (rigid-body projection)
    for (let it = 0; it < 6; it++) {
      for (const l of this.limbs) {
        if (!l.grip) continue;
        const [gx, gy, gz] = this.gripTarget(l);
        const L = this.reach2D(l, gz);
        this.rootOf(l, r);
        d.set(r.x - gx, r.y - gy);
        const dist = d.length();
        let err = 0;
        if (dist > L) err = dist - L;
        else if (l.arm && dist < 0.12) err = dist - 0.12;
        if (!err) continue;
        d.divideScalar(dist || 1);
        off.subVectors(r, this.pos);
        const rn = cross(off.x, off.y, d.x, d.y);
        const w = 1 + rn * rn / INERTIA;
        const lam = err / w;
        this.pos.addScaledVector(d, -lam);
        this.ang -= rn * lam / INERTIA;
        vr.set(this.vel.x - this.angVel * off.y, this.vel.y + this.angVel * off.x);
        const vn = vr.dot(d);
        if (Math.sign(vn) === Math.sign(err)) {
          const j = vn / w;
          this.vel.addScaledVector(d, -j);
          this.angVel -= rn * j / INERTIA;
        }
      }
    }

    // stamina: only clearly bad positions drain; at zero the limb hangs on by its fingertips a moment longer
    const LA = this.limbs[0], RA = this.limbs[1], RL = this.limbs[2], LL = this.limbs[3];
    const crossed = (a, b) => a.grip && b.grip ? smooth(0.12, 0.45, a.grip.x - b.grip.x) : 0;
    const armX = crossed(LA, RA), legX = crossed(LL, RL);
    for (const l of this.limbs) {
      if (!l.grip) { l.drain = 0; l.slip = 0; l.stamina = Math.min(1, l.stamina + dt * 0.6); continue; }
      const [gx, gy, gz] = this.gripTarget(l);
      this.rootOf(l, r);
      const dist = Math.hypot(r.x - gx, r.y - gy, this.rootZ(l) - gz);
      let drain = grips === 1 ? 0.1 : 0;                               // whole body on one limb
      if (l.arm && armGrips === 1 && !footGrips) drain += 0.03;       // one-arm dead hang
      const along = l.arm ? (gy - r.y) / (dist || 1) : (r.y - gy) / (dist || 1);
      drain += 0.16 * smooth(0.97, 1.05, dist / l.p.max) * (1 - smooth(0.2, 0.7, along)); // fully stretched sideways/down
      drain += Math.max(0, dist - l.p.max - 0.03) * 3;                // torn between conflicting grips
      if (!l.arm) drain += 0.14 * smooth(0.25, 0.5, gy - r.y);         // foot jammed far above the hip
      if (l.arm) drain += 0.08 * smooth(0.75, 1.05, r.y - gy);        // pressing far below the shoulder
      drain += 0.3 * (l.arm ? armX : legX);                           // crossed over the other limb
      drain += 0.7 * (l.grip.hold.strain || 0);                       // level events (gusts, bells, bonks)
      l.drain = drain;
      if (drain < 0.05) { l.stamina = Math.min(1, l.stamina + dt * 0.22); l.slip = Math.max(0, (l.slip || 0) - dt); }
      else l.stamina = Math.max(0, l.stamina - drain * dt * 0.7);
      if (l.stamina <= 0) { l.slip = (l.slip || 0) + dt; if (l.slip > 1.6) { l.slip = 0; this.fail(l, 'fail'); continue; } }
      // a foot only supports from below: with no hand on, sinking past it means it slides off
      if (!l.arm && r.y < gy - 0.05 && !armGrips) this.fail(l, 'slip');
    }

    // ground
    if (this.pos.y < 0.98) {
      const impact = -this.vel.y;
      this.pos.y = 0.98;
      if (this.vel.y < 0) this.vel.y = 0;
      this.vel.x *= 0.85;
      this.ang *= 0.9;
      if (impact > 2) this.emit('land', impact);
    }

    // free limbs: critically-damped springs toward cursor / dangle pose
    const c = Math.cos(this.ang), s = Math.sin(this.ang);
    for (const l of this.limbs) {
      if (l.grip) { l.end.set(l.grip.x, l.grip.y); continue; }
      this.rootOf(l, r);
      let tx = l.dragging ? l.target.x : r.x + l.side * l.p.dangle[0];
      let ty = l.dragging ? l.target.y : r.y + l.p.dangle[1];
      if (!l.arm) { // knees don't go to the chin
        const lx = (tx - r.x) * c + (ty - r.y) * s, ly = -(tx - r.x) * s + (ty - r.y) * c;
        const cy = Math.min(ly, l.p.up);
        tx = r.x + lx * c - cy * s; ty = r.y + lx * s + cy * c;
      }
      const w = l.dragging ? 30 : 14, z = l.dragging ? 0.9 : 0.45;
      l.endVel.x += (w * w * (tx - l.end.x) - 2 * z * w * l.endVel.x) * dt;
      l.endVel.y += (w * w * (ty - l.end.y) - 2 * z * w * l.endVel.y) * dt - (l.dragging ? 0 : G * 0.2 * dt);
      l.end.addScaledVector(l.endVel, dt);
      d.subVectors(l.end, r);
      const lim = l.p.max * 0.98;
      if (d.length() > lim) {
        d.setLength(lim);
        l.end.addVectors(r, d);
        const n = d.normalize(), vn = l.endVel.dot(n);
        if (vn > 0) l.endVel.addScaledVector(n, -vn);
      }
      if (l.end.y < 0.02) { l.end.y = 0.02; l.endVel.y = Math.max(0, l.endVel.y); }
    }
  }

  // --- network snapshot: 5 + 9 per limb numbers ---
  snapshot() {
    const q = v => Math.round(v * 1000) / 1000;
    const out = [q(this.pos.x), q(this.pos.y), q(this.ang), q(this.zs), q(this.zh)];
    for (const l of this.limbs) out.push(q(l.end.x), q(l.end.y), l.grip ? l.grip.hold.id : -1, l.grip ? q(l.grip.u) : 0,
      q(l.stamina), l.dragging ? 1 : 0, q(l.target.x), q(l.target.y), q(l.drain));
    return out;
  }
  applySnapshot(a, b, k, level) {
    const L = i => a[i] + (b[i] - a[i]) * k;
    this.pos.set(L(0), L(1)); this.ang = L(2); this.zs = L(3); this.zh = L(4); this.zm = (this.zs + this.zh) / 2;
    const P = {};
    this.limbs.forEach((l, i) => {
      const o = 5 + i * 9, id = b[o + 2];
      l.stamina = L(o + 4); l.drain = b[o + 8];
      if (l.local && l.dragging) { l.grip = null; return; }
      if (!l.local) { l.dragging = !!b[o + 5]; l.target.set(L(o + 6), L(o + 7)); }
      if (id !== -1) {
        const h = level.holdById(id);
        level.holdPoint(h, b[o + 3], P);
        if (!l.grip || l.grip.hold !== h) l.punch = 1;
        l.grip = { hold: h, u: b[o + 3], x: P.x, y: P.y, z: P.z };
        l.end.set(P.x, P.y);
      } else {
        l.grip = null;
        if (!l.local) a[o + 2] !== -1 ? l.end.set(b[o], b[o + 1]) : l.end.set(L(o), L(o + 1));
      }
    });
  }

  // --- visuals ---
  // Every part is baked into a few vertex-coloured meshes: torso, head with its hat, the hat's two ear flaps, and per limb two segments plus a hand or shoe.
  build(scene) {
    const g = this.group = new THREE.Group();
    scene.add(g);
    const mat = toon('#ffffff', { vertexColors: true });
    const mesh = (list, parent) => { const m = new THREE.Mesh(bake(list), mat); m.castShadow = true; parent.add(m); return m; };
    // the trunk bends at the waist: `torso` carries the chest, the pack and the head, `pelvis` the hips
    const torso = this.torso = new THREE.Bone(), pelvis = this.pelvis = new THREE.Bone();
    g.add(torso, pelvis);
    const parts = this.buildBody(), body = new THREE.SkinnedMesh(skin(bake(parts), parts), mat);
    body.castShadow = true;
    body.geometry.computeBoundingBox();
    this.packZ = body.geometry.boundingBox.max.z;
    body.frustumCulled = false;
    g.add(body);
    body.bind(new THREE.Skeleton([torso, pelvis], [new THREE.Matrix4(), new THREE.Matrix4()]), new THREE.Matrix4());
    const head = this.head = new THREE.Group();
    head.position.y = 0.5;
    torso.add(head);
    mesh([...buildHead(), ...buildHat()], head);
    this.flaps = [-1, 1].map(s => {
      const pivot = new THREE.Group();
      pivot.position.set(s * 0.13, 0.008, 0);
      head.add(pivot);
      const skin = mesh(buildFlap(s).map(geo => geo.translate(pivot.position.x, pivot.position.y, 0)), head);
      skin.frustumCulled = false;
      const P = skin.geometry.attributes.position, N = skin.geometry.attributes.normal;
      return { s, pivot, skin, rest: P.array.slice(), restN: N.array.slice(), pitch: 0, roll: 0, vp: 0, vr: 0, prev: null, v: new THREE.Vector3(), a: new THREE.Vector3() };
    });

    for (const l of this.limbs) {
      const { a, b } = l.p, dark = shade(l.color, 0.8);
      const up = [], lo = [];
      if (l.arm) {
        part(up, taper(a, 0.06, 0.05), l.color);
        part(lo, taper(b, 0.05, 0.04), dark);
      } else {
        part(up, taper(a, 0.08, 0.062), l.color);
        part(up, new THREE.CylinderGeometry(0.084, 0.087, 0.08, 18), SUIT, [0, 0.04, 0]);
        part(up, new THREE.TorusGeometry(0.08, 0.011, 6, 18), INK, [0, 0.096, 0], [Math.PI / 2, 0, 0]);
        part(lo, taper(b, 0.062, 0.046), dark);
        part(lo, ankle(0.052), dark, [0, b, 0]);
      }
      l.upper = mesh(up, g);
      l.lower = mesh(lo, g);
      l.hand = new THREE.Group();
      g.add(l.hand);
      if (l.arm) {
        mesh(buildGlove(l), l.hand);
        const f = [];
        for (const x of [-0.033, -0.011, 0.011, 0.033]) part(f, taper(0.04 - Math.abs(x) * 0.3, 0.0165, 0.015, 7, 3), GLOVE, [x, 0, 0]);
        l.fingers = mesh(f, l.hand);
      } else {
        const shoe = mesh(buildShoe(l), l.hand);
        shoe.rotation.y = -l.side * 0.25;
      }
    }
  }

  buildBody() {
    const t = [];
    part(t, new THREE.LatheGeometry(PROFILE, 24), SUIT, [0, 0, 0], [0, 0, 0], [SX, 1, SZ]);
    part(t, new THREE.CylinderGeometry(0.046, 0.05, 0.14, 14), SKIN, [0, 0.4, 0]);
    part(t, new THREE.TorusGeometry(0.056, 0.014, 6, 18), SEAM, [0, 0.352, 0], [Math.PI / 2, 0, 0]);
    for (const l of this.limbs) {
      if (l.arm) part(t, new THREE.SphereGeometry(0.074, 16, 10), l.color, [l.root[0], l.root[1], 0.02]);
      else part(t, new THREE.SphereGeometry(0.088, 16, 10), SUIT, [l.root[0], l.root[1], 0]);
    }
    // harness: waist belt hugging the torso, front buckle, a carabiner racked on each side
    part(t, band(-0.155, -0.085, 0.012), INK);
    part(t, blob(0.03, 0.024, 0.008, 3), METAL, [0, -0.12, -backZ(0, -0.12, 0.012) - 0.004]);
    for (const s of [-1, 1]) {
      const x = s * 0.12, z = backZ(x, -0.17);
      part(t, new THREE.TorusGeometry(0.024, 0.006, 6, 16), METAL, [x, -0.183, z + 0.01], [0, s * 0.6, 0], [0.7, 1, 1]);
    }
    const n = t.length;
    this.buildPack(t);
    t.slice(n).forEach(geo => { geo.userData.rigid = true; });
    return t;
  }

  // a big rounded climbing pack: built at unit size, scaled by K, then every piece is bent to the curve of the back
  buildPack(t) {
    const pk = [], K = 1.4, A = 0.112, B = 0.125, C = 0.062, P = 3, Y = 0.08, Z = backZ(0, Y) + K * C - 0.02;
    const across = x => (1 - Math.abs(x / A) ** P) ** (1 / P);
    part(pk, blob(A, B, C, P), PACK);
    part(pk, blob(0.1, 0.155, 0.025, 4), '#3A3A3A', [0, -0.04, 0.022 - C]);
    part(pk, blob(0.12, 0.042, 0.072, 2.6), PACK_DEEP, [0, B - 0.012, 0.006]);
    part(pk, new THREE.TorusGeometry(0.022, 0.006, 6, 12, Math.PI), INK, [0, B + 0.022, -0.02]);
    part(pk, new THREE.CylinderGeometry(0.019, 0.019, 0.01, 3), GLOVE, [0, B - 0.014, 0.078], [Math.PI / 2, 0, 0]);
    // front pocket with its zip
    part(pk, blob(0.07, 0.06, 0.02, 3), PACK_DEEP, [0, -0.035, 0.0695]);
    part(pk, blob(0.058, 0.0035, 0.005, 2), INK, [0, 0.007, 0.0865]);
    part(pk, blob(0.006, 0.012, 0.004, 2), METAL, [0.04, -0.005, 0.089]);
    // compression straps wrap the whole body under the lid, buckled on the front
    for (const s of [-1, 1]) {
      const x = s * 0.086, f = across(x);
      part(pk, blob(0.011, B * f + 0.004, C * f + 0.004, P), INK, [x, 0, 0]);
      part(pk, blob(0.016, 0.012, 0.006, 3), METAL, [x, -0.03, C * (f ** P - (0.03 / B) ** P) ** (1 / P) + 0.008]);
    }
    // bottom compartment with a strap round its middle
    part(pk, blob(0.104, 0.05, 0.057, P), PACK_DEEP, [0, -B - 0.03, 0]);
    part(pk, blob(0.107, 0.004, 0.06, P), INK, [0, -B - 0.03, 0]);
    for (const geo of pk) { geo.scale(K, K, K); bend(geo, 1.2); geo.translate(0, Y, Z); t.push(geo); }
    // shoulder straps: out from under the lid, over each shoulder, down the chest, back under the arm into the pack
    for (const s of [-1, 1]) {
      const pts = [];
      for (let phi = 1.55; phi >= -2.45; phi -= 0.5) pts.push(onTorso(s * 0.095, 0.18, phi, 0.01));
      for (const th of [2.55, 1.85, 1.15, 0.5]) {
        const r = R(0.03) + 0.01;
        pts.push(new THREE.Vector3(s * SX * r * Math.sin(th), 0.03, SZ * r * Math.cos(th)));
      }
      part(t, tubeGeo(pts, [0.016, 0.016], { seg: 6 }), INK);
    }
    const sternum = [-0.095, -0.05, 0, 0.05, 0.095].map(x => new THREE.Vector3(x, 0.17, -backZ(x, 0.17, 0.014)));
    part(t, tubeGeo(sternum, [0.009, 0.009], { seg: 6 }), INK);
    part(t, blob(0.016, 0.014, 0.006, 3), METAL, [0, 0.17, -backZ(0, 0.17, 0.014) - 0.008]);
  }

  render(dt, level, selected, t) {
    for (const [b, pitch] of [[this.torso, this.chestPitch], [this.pelvis, this.hipPitch]]) {
      b.position.set(this.pos.x, this.pos.y, this.zm);
      b.rotation.set(pitch, 0, this.ang, 'ZYX');
      b.updateMatrixWorld(true);
    }
    const sel = this.limbs[selected];
    const look = Math.atan2(sel.end.x - this.pos.x, 0.8) * 0.6;
    this.head.rotation.y += (THREE.MathUtils.clamp(-look, -0.7, 0.7) - this.head.rotation.y) * Math.min(1, dt * 8);
    this.head.rotation.x = THREE.MathUtils.clamp((sel.end.y - this.pos.y) * 0.3, -0.4, 0.4) - this.chestPitch * 0.6;

    const A = new THREE.Vector3(), C = new THREE.Vector3(), Bv = new THREE.Vector3(), J = new THREE.Vector3(), dir = new THREE.Vector3(), out = new THREE.Vector3(), pv = new THREE.Vector3();
    for (const l of this.limbs) {
      A.set(l.root[0], l.root[1], l.arm ? 0.02 : 0);
      (l.arm ? this.torso : this.pelvis).localToWorld(A);
      if (l.grip) {
        const [gx, gy, gz] = this.gripTarget(l);
        C.set(gx, gy, gz);
        l.endZ = gz;
        // a failing grip trembles
        const tr = l.drain >= 0.05 ? 0.022 * Math.max(0, 1 - l.stamina / 0.35) ** 1.5 + (l.stamina <= 0 ? 0.01 : 0) : 0;
        if (tr) C.x += (Math.random() - 0.5) * tr, C.y += (Math.random() - 0.5) * tr;
      } else {
        let ez = Math.max(this.z - (l.arm ? 0.1 : 0.12), level.depthAt(l.end.x, l.end.y, 0.06) + 0.08);
        const rz = this.rootZ(l), reach = l.p.max * 0.75;
        const sz = level.surfaceAt(l.end.x, l.end.y) + 0.06;
        if (sz < rz + 0.45) ez = Math.max(sz, rz - reach);
        const n = l.dragging && this.candidate(l.i, level), near = n && Math.hypot(n.x - l.end.x, n.y - l.end.y);
        if (n && near < SNAP) ez += (n.z + l.p.off[2] - ez) * (1 - near / SNAP) ** 2;
        l.endZ += (ez - l.endZ) * Math.min(1, dt * 9);
        C.set(l.end.x, l.end.y, l.endZ);
      }
      // a fresh grip slides the last few centimetres instead of teleporting
      l.seen ??= C.clone(); l.slide ??= new THREE.Vector3();
      if (l.grip && l.grip.hold !== l.held && l.seen.distanceTo(C) < 0.6) l.slide.subVectors(l.seen, C);
      l.held = l.grip?.hold ?? null;
      l.slide.multiplyScalar(l.grip ? Math.exp(-dt * 26) : 0);
      C.add(l.slide);
      l.seen.copy(C);
      // a hand that holds stays on its hold: the limb stretches a little before it lets the two come apart
      dir.subVectors(C, A);
      const span = l.p.a + l.p.b, k = THREE.MathUtils.clamp(dir.length() / span * 1.002, 1, l.grip ? 1.3 : 1), a = l.p.a * k, b = l.p.b * k;
      if (dir.length() > span * k) C.copy(A).addScaledVector(dir.normalize(), span * k);
      // pick the bend direction that keeps elbow/knee out of the scenery
      // knees bend out to the side (frog), never back toward the camera
      // a crossing foot turns the knee forward instead, so the thigh doesn't swing out and back across
      const crossing = !l.arm && ((C.x - A.x) * Math.cos(this.ang) + (C.y - A.y) * Math.sin(this.ang)) * l.side < -0.05;
      const poles = l.arm ? [[l.side * 0.7, -0.5, 0.45], [l.side * 0.3, -0.3, 1], [l.side, 0.15, 0.5], [l.side * 0.4, 0.6, 0.8], [l.side * 0.1, 0, 1]]
        : crossing ? [[l.side * 0.25, 0.2, -0.6], [l.side * 0.45, 0.35, 0], [l.side * 0.6, -0.4, 0.04], [l.side * 0.6, 0.2, 0.5]]
        : [[l.side * 0.8, 0.2, -0.1], [l.side * 0.8, 0.3, 0.06], [l.side * 0.6, -0.4, 0.04], [l.side * 0.8, 0.2, 0.45], [l.side * 0.35, 0.2, 0.9]];
      const r0 = l.arm ? 0.055 : 0.07;
      const inside = (p, q, t) => {
        const x = p.x + (q.x - p.x) * t, y = p.y + (q.y - p.y) * t, z = p.z + (q.z - p.z) * t, f = level.wallAt(x, y);
        return f > z - r0 && (f < z + 0.35 || level.solidAt(x, y, z)) ? Math.min(0.5, f + r0 - z) : 0;
      };
      let bestPen = 1e9, best = poles[0];
      poles.forEach((p, i) => {
        solveIK(A, C, a, b, pv.set(...p), J);
        const pen = inside(A, J, 0.5) + inside(A, J, 0.8) + 1.5 * inside(A, J, 1) + inside(J, C, 0.3) + inside(J, C, 0.6) + i * 0.02 - (l.bend === i ? 0.03 : 0);
        if (pen < bestPen) { bestPen = pen; best = p; l.pick = i; }
      });
      l.bend = l.pick;
      // ease between bend directions so a switch swings the joint round instead of popping it
      l.pole ??= new THREE.Vector3(...best);
      l.pole.lerp(pv.set(...best), Math.min(1, dt * 14));
      solveIK(A, C, a, b, l.pole, Bv, out);
      orient(l.upper, A, Bv, out);
      orient(l.lower, Bv, C, out);
      l.upper.scale.y = l.lower.scale.y = k;
      l.hand.position.copy(C);
      if (l.arm) {
        dir.subVectors(C, Bv).normalize();
        if (l.grip) dir.set(dir.x * 0.3, 1, dir.z * 0.3 - 0.4).normalize();
        // palm to the wall, back of the hand to the camera, whichever way the forearm points
        out.set(0, 0, 1);
        if (Math.abs(dir.z) > 0.95) out.set(0, 1, 0);
        out.addScaledVector(dir, -out.dot(dir)).normalize();
        l.hand.quaternion.setFromRotationMatrix(_m.makeBasis(J.crossVectors(dir, out), dir, out));
        l.fingers.position.set(0, 0.098, l.grip ? -0.012 : -0.004);
        l.fingers.rotation.x = l.grip ? -1.25 : -0.3;
      } else {
        // the foot rolls part way toward the shin, within an ankle's range, so the leg never comes out through the shoe
        dir.subVectors(Bv, C).normalize();
        const ang = Math.acos(THREE.MathUtils.clamp(dir.y, -1, 1)), tilt = Math.min(ang * 0.6, l.grip ? 0.8 : 1.4);
        l.hand.quaternion.identity().slerp(_fq.setFromUnitVectors(_up, dir), ang > 1e-4 ? tilt / ang : 0);
      }
      l.punch = Math.max(0, l.punch - dt * 6);
      l.hand.scale.setScalar(1 + Math.sin(l.punch * Math.PI) * 0.35 + (l === sel && !l.grip ? Math.sin(t * 10) * 0.05 : 0));
    }
    this.swingFlaps(dt);
  }

  // ear flaps: damped pendulums hanging from the hat, pulled by gravity and thrown about by their hinge's own acceleration
  swingFlaps(dt) {
    if (!(dt > 0)) return;
    this.head.updateMatrixWorld(true);
    const inv = this.head.getWorldQuaternion(_hq).invert(), k = Math.min(dt, 1 / 30), clamp = THREE.MathUtils.clamp;
    for (const f of this.flaps) {
      f.pivot.getWorldPosition(_fp);
      if (!f.prev) { f.prev = _fp.clone(); continue; }
      _fv.subVectors(_fp, f.prev).divideScalar(dt);
      f.prev.copy(_fp);
      if (_fv.lengthSq() > 400) _fv.copy(f.v);
      f.a.lerp(_fa.subVectors(_fv, f.v).divideScalar(dt), 0.35);
      f.v.copy(_fv);
      _fg.set(0, -G, 0).sub(f.a).applyQuaternion(inv).normalize();
      const tp = clamp(Math.atan2(-_fg.z, -_fg.y), -0.75, 0.75);
      const tr = f.s * clamp(f.s * Math.atan2(_fg.x, Math.hypot(_fg.y, _fg.z)), 0, 0.8);
      f.vp += (90 * (tp - f.pitch) - 6 * f.vp) * k;
      f.vr += (90 * (tr - f.roll) - 6 * f.vr) * k;
      f.pitch = clamp(f.pitch + f.vp * k, -0.75, 0.75);
      f.roll += f.vr * k;
      if (f.s * f.roll < -0.02) { f.roll = -0.02 * f.s; f.vr *= -0.3; }
      f.pivot.rotation.set(f.pitch, 0, f.roll);
      bendFlap(f);
    }
  }
}
const _up = new THREE.Vector3(0, 1, 0), _fq = new THREE.Quaternion();
// the flap is one surface with the hat: its top rows stay on the rim, lower rows turn with the hinge
const _bq = new THREE.Quaternion(), _bv = new THREE.Vector3(), _br = new THREE.Vector3(), _bn = new THREE.Vector3();
function bendFlap(f) {
  const P = f.skin.geometry.attributes.position, N = f.skin.geometry.attributes.normal, o = f.pivot.position;
  _bq.setFromEuler(f.pivot.rotation);
  for (let i = 0, j = 0; i < P.count; i++, j += 3) {
    _bv.set(f.rest[j] - o.x, f.rest[j + 1] - o.y, f.rest[j + 2] - o.z);
    const w = THREE.MathUtils.smoothstep(-_bv.y, -0.005, 0.07);
    _br.copy(_bv).applyQuaternion(_bq);
    _bv.lerp(_br, w);
    P.setXYZ(i, _bv.x + o.x, _bv.y + o.y, _bv.z + o.z);
    _bn.set(f.restN[j], f.restN[j + 1], f.restN[j + 2]);
    _br.copy(_bn).applyQuaternion(_bq);
    _bn.lerp(_br, w).normalize();
    N.setXYZ(i, _bn.x, _bn.y, _bn.z);
  }
  P.needsUpdate = N.needsUpdate = true;
}
const _hq = new THREE.Quaternion(), _fp = new THREE.Vector3(), _fv = new THREE.Vector3(), _fa = new THREE.Vector3(), _fg = new THREE.Vector3();

const _d = new THREE.Vector3(), _b = new THREE.Vector3();
// joint position for a two-bone limb; `bend` gets the unit direction the joint sticks out toward
function solveIK(A, C, a, b, pole, out, bend = _b) {
  _d.subVectors(C, A);
  const len = THREE.MathUtils.clamp(_d.length(), 0.05, a + b - 0.001);
  _d.normalize();
  const cosA = (a * a + len * len - b * b) / (2 * a * len);
  bend.copy(pole).addScaledVector(_d, -pole.dot(_d));
  if (bend.lengthSq() < 1e-8) bend.set(0, 0, 1).addScaledVector(_d, -_d.z);
  bend.normalize();
  return out.copy(A).addScaledVector(_d, a * cosA).addScaledVector(bend, a * Math.sqrt(Math.max(0, 1 - cosA * cosA)));
}

// segment frame: origin at the joint it hangs from, +y down the bone, +z toward the outside of the bend
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _m = new THREE.Matrix4();
function orient(m, a, b, out) {
  _y.subVectors(b, a).normalize();
  _x.crossVectors(_y, out).normalize();
  _z.crossVectors(_x, _y);
  m.position.copy(a);
  m.quaternion.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}

// --- character geometry ---
const SKIN = '#E9B48F', SUIT = '#F4F0E6', SEAM = '#DCD3C0', INK = '#1C1C1C', RUBBER = '#2A2A2A', GLOVE = '#FFFFFF';
const PACK = '#F5B83D', PACK_DEEP = '#D98E1F', METAL = '#C7CCD4', HAIR = '#5A3A24';
const shade = (c, k) => '#' + new THREE.Color(c).multiplyScalar(k).getHexString();

// torso: one lathe, elliptical in section (SX wide, SZ deep); straps and bands are laid on its surface
const SX = 1.15, SZ = 0.75;
const PROFILE = new THREE.SplineCurve([[0, -0.37], [0.075, -0.362], [0.125, -0.33], [0.148, -0.27], [0.145, -0.19], [0.13, -0.1], [0.137, 0],
  [0.152, 0.1], [0.156, 0.19], [0.146, 0.26], [0.118, 0.31], [0.078, 0.345], [0.05, 0.362], [0, 0.368]].map(([r, y]) => new THREE.Vector2(r, y))).getPoints(32);
function R(y) {
  for (let i = 1; i < PROFILE.length; i++) {
    const a = PROFILE[i - 1], b = PROFILE[i];
    if (b.y >= y) return y < a.y ? 0 : a.x + (b.x - a.x) * (y - a.y) / (b.y - a.y);
  }
  return 0;
}
const backZ = (x, y, off = 0) => { const r = R(y) + off, k = 1 - (x / (SX * r)) ** 2; return k > 0 ? SZ * r * Math.sqrt(k) : 0; };
// point on the torso at height-plane x, along a ray from (x, yc, 0) at angle phi from +y toward +z, lifted off by `off`
function onTorso(x, yc, phi, off) {
  let lo = 0, hi = 0.5;
  for (let i = 0; i < 24; i++) {
    const m = (lo + hi) / 2, y = yc + m * Math.cos(phi), r = R(y);
    r > 0 && (x / (SX * r)) ** 2 + (m * Math.sin(phi) / (SZ * r)) ** 2 < 1 ? lo = m : hi = m;
  }
  return new THREE.Vector3(x, yc + (lo + off) * Math.cos(phi), (lo + off) * Math.sin(phi));
}
// a band of the torso between two heights, standing `off` proud of it
function band(y0, y1, off) {
  const pts = [new THREE.Vector2(R(y0), y0 - 0.004)];
  for (let i = 0; i <= 6; i++) { const y = y0 + (y1 - y0) * i / 6; pts.push(new THREE.Vector2(R(y) + off, y)); }
  pts.push(new THREE.Vector2(R(y1), y1 + 0.004));
  return new THREE.LatheGeometry(pts, 24).scale(SX, 1, SZ);
}

// tapered capsule from y = 0 (radius r0) to y = len (radius r1), its straight flank tangent to both end spheres,
// so two segments sharing a joint sphere stay sealed at any bend
function taper(len, r0, r1, seg = 28, n = 6) {
  const s = Math.asin((r0 - r1) / len), pts = [];
  for (let i = 0; i <= n; i++) { const a = -Math.PI / 2 + (Math.PI / 2 + s) * i / n; pts.push(new THREE.Vector2(r0 * Math.cos(a), r0 * Math.sin(a))); }
  for (let i = 0; i <= n; i++) { const a = s + (Math.PI / 2 - s) * i / n; pts.push(new THREE.Vector2(r1 * Math.cos(a), len + r1 * Math.sin(a))); }
  return new THREE.LatheGeometry(pts, seg);
}

// a sleeve end turned from [radius, y] points, capped both ends; one end tucks inside the limb so no flat rim shows
function cuff(pts, seg = 28) {
  const P = pts.map(([r, y]) => new THREE.Vector2(r, y));
  return new THREE.LatheGeometry([new THREE.Vector2(0, pts[0][1]), ...P, new THREE.Vector2(0, pts.at(-1)[1])], seg);
}

// trouser hem on the shin's end: flares out of the shin and closes in a ball round the ankle point,
// so the shoe sees the same round shape whichever way the leg swings
function ankle(r, n = 8) {
  const pts = [new THREE.Vector2(0, -0.08), new THREE.Vector2(0.043, -0.08), new THREE.Vector2(r, -0.035)];
  for (let i = 0; i <= n; i++) { const a = Math.PI / 2 * i / n; pts.push(new THREE.Vector2(r * Math.cos(a), r * Math.sin(a))); }
  return new THREE.LatheGeometry(pts, 28);
}

// superellipsoid: p = 2 is an ellipsoid, higher p is boxier; analytic normals keep the UV seam out of the outline pass
function blob(a, b, c, p = 3, size = Math.max(a, b, c), w = size < 0.03 ? 10 : size < 0.08 ? 12 : 16, h = size < 0.03 ? 6 : size < 0.08 ? 8 : 10) {
  const geo = new THREE.SphereGeometry(1, w, h), P = geo.attributes.position, N = geo.attributes.normal, n = new THREE.Vector3();
  const f = v => Math.sign(v) * Math.abs(v) ** (2 / p), d = v => Math.sign(v) * Math.abs(v) ** (p - 1);
  for (let i = 0; i < P.count; i++) {
    const X = f(P.getX(i)), Y = f(P.getY(i)), Z = f(P.getZ(i));
    P.setXYZ(i, a * X, b * Y, c * Z);
    n.set(d(X) / a, d(Y) / b, d(Z) / c).normalize();
    N.setXYZ(i, n.x, n.y, n.z);
  }
  return geo;
}

// curve a part round the back: z -= k x²
function bend(geo, k) {
  const P = geo.attributes.position, N = geo.attributes.normal, n = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i);
    P.setZ(i, P.getZ(i) - k * x * x);
    n.set(N.getX(i) + 2 * k * x * N.getZ(i), N.getY(i), N.getZ(i)).normalize();
    N.setXYZ(i, n.x, n.y, n.z);
  }
}

const _M = new THREE.Matrix4(), _Q = new THREE.Quaternion(), _E = new THREE.Euler(), _P = new THREE.Vector3(), _S = new THREE.Vector3();
// place a geometry, paint it one colour and add it to a list to bake
function part(list, geo, color, p = [0, 0, 0], r = [0, 0, 0], s = 1) {
  geo.applyMatrix4(_M.compose(_P.set(...p), r.isQuaternion ? r : _Q.setFromEuler(_E.set(...r)), typeof s === 'number' ? _S.setScalar(s) : _S.set(...s)));
  const c = new THREE.Color(color), a = new Float32Array(geo.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) c.toArray(a, i);
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  list.push(geo);
  return geo;
}
function bake(list) {
  const g = mergeGeos(list), col = new Float32Array(g.attributes.position.count * 3);
  let o = 0;
  for (const p of list) { col.set(p.attributes.color.array, o); o += p.attributes.color.array.length; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

// everything above the waist follows the chest, everything below it the hips; the pack stays stiff
function skin(g, list) {
  const P = g.attributes.position, idx = new Uint16Array(P.count * 4), w = new Float32Array(P.count * 4);
  let i = 0;
  for (const p of list) for (const end = i + p.attributes.position.count; i < end; i++) {
    const k = p.userData.rigid ? 1 : smooth(-0.13, 0.11, P.getY(i));
    idx[i * 4 + 1] = 1;
    w[i * 4] = k; w[i * 4 + 1] = 1 - k;
  }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(idx, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(w, 4));
  return g;
}

// head-local, facing -z (the wall); features are stuck on the skull along a direction
function buildHead() {
  const h = [], fwd = new THREE.Vector3(0, 0, -1), q = new THREE.Quaternion(), v = new THREE.Vector3();
  const stick = (geo, color, x, y, r = 0.117) => { v.set(x, y, -1).normalize(); part(h, geo, color, v.clone().multiplyScalar(r).toArray(), q.setFromUnitVectors(fwd, v)); };
  part(h, new THREE.SphereGeometry(0.12, 24, 16), SKIN, [0, 0, 0], [0, 0, 0], [0.97, 1.04, 1]);
  for (const s of [-1, 1]) {
    part(h, blob(0.014, 0.032, 0.016, 2), SKIN, [s * 0.112, -0.016, 0.01], [0, s * 0.25, 0]);
    stick(blob(0.011, 0.018, 0.008, 2), INK, s * 0.36, -0.13);
    stick(blob(0.019, 0.012, 0.006, 2), '#F0907E', s * 0.64, -0.42, 0.116);
  }
  stick(blob(0.019, 0.02, 0.024, 2), SKIN, 0, -0.33, 0.108);
  stick(new THREE.TorusGeometry(0.019, 0.0045, 6, 12, Math.PI).rotateZ(Math.PI), INK, 0, -0.62, 0.12);
  part(h, new THREE.SphereGeometry(0.124, 24, 6, Math.PI / 2 - 1.55, 3.1, 1.36, 1.08), HAIR, [0, 0, 0], [0, 0, 0], [0.97, 1.04, 1]);
  return h;
}

// trapper hat: fabric crown with panel seams, fur cuff folded up over the forehead; the ear flaps hang from pivots of their own
const HAT = '#7A5C47', HAT_SEAM = '#5E4535', FUR = '#A0704A';
// shaggy fur: push vertices in and out along the normal, the same for coincident seam vertices
function fuzz(geo, amt) {
  const P = geo.attributes.position, N = geo.attributes.normal;
  for (let i = 0; i < P.count; i++) {
    const d = amt * Math.sin(P.getX(i) * 431 + P.getY(i) * 317 + P.getZ(i) * 529);
    P.setXYZ(i, P.getX(i) + N.getX(i) * d, P.getY(i) + N.getY(i) * d, P.getZ(i) + N.getZ(i) * d);
  }
  return geo;
}
function warp(geo, fn) {
  const P = geo.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) { fn(v.fromBufferAttribute(P, i)); P.setXYZ(i, v.x, v.y, v.z); }
  geo.computeVertexNormals();
  return geo;
}
// crown cross-section (radius, height), a closed loop: inner lining from the top down, round the rolled lip, outer dome back up
const CROWN = [[0, 0.138], [0.05, 0.13], [0.1, 0.1], [0.12, 0.05], [0.124, 0.005], [0.129, -0.018], [0.14, -0.024], [0.15, -0.012],
  [0.154, 0.02], [0.15, 0.06], [0.136, 0.106], [0.106, 0.145], [0.062, 0.168], [0, 0.176]];
function buildHat() {
  const h = [], S = [0.98, 1, 1.02], tilt = [0.22, 0, 0];
  const prof = new THREE.SplineCurve(CROWN.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(48);
  part(h, new THREE.LatheGeometry(prof, 32), HAT, [0, 0, 0], tilt, S);
  const dome = CROWN.slice(8).map(([r, y]) => [r + 0.003, y]);
  for (const ry of [0, Math.PI / 2]) {
    const pts = [...dome.map(([r, y]) => new THREE.Vector3(-r, y, 0)), ...dome.reverse().slice(1).map(([r, y]) => new THREE.Vector3(r, y, 0))];
    dome.reverse();
    part(h, tubeGeo(pts, [0.0035, 0.0035], { seg: 5 }).rotateY(ry), HAT_SEAM, [0, 0, 0], tilt, S);
  }
  part(h, blob(0.016, 0.01, 0.016, 2), HAT_SEAM, [0, 0.178 * Math.cos(tilt[0]), 0.178 * Math.sin(tilt[0])], tilt, S);
  const brim = blob(0.13, 0.05, 0.032, 3, 0, 22, 12);
  bend(brim, -4);
  part(h, fuzz(brim, 0.003), FUR, [0, 0.058, -0.146], [-0.2, 0, 0]);
  return h;
}
// one ear flap, pivot-local (hinge at the top): a long tongue that narrows toward the jaw and curls round the cheek,
// fur lining peeking round the fabric shell, and a chin strap with a snap
function buildFlap(s) {
  const f = [], shape = (geo, cx, cy) => warp(geo.translate(s * cx, cy, 0), v => {
    const t = THREE.MathUtils.clamp(-v.y / 0.21, 0, 1), top = THREE.MathUtils.smoothstep(v.y, -0.08, 0.02);
    v.z = v.z * (1 - 0.3 * t) - 0.012 * t;
    v.x -= s * 2.6 * v.z * v.z;
    v.x -= s * (0.022 + 0.6 * v.y) * top;
  });
  part(f, fuzz(shape(blob(0.024, 0.13, 0.088, 3.2, 0, 18, 14), 0.008, -0.075), 0.0025), FUR);
  part(f, shape(blob(0.015, 0.126, 0.084, 3.2, 0, 18, 14), 0.022, -0.07), HAT);
  part(f, blob(0.006, 0.045, 0.01, 3), HAT, [s * 0.02, -0.225, -0.035]);
  part(f, blob(0.009, 0.009, 0.009, 2), METAL, [s * 0.022, -0.265, -0.035]);
  return f;
}

// glove, hand-local: +y along the hand, palm toward -z, thumb on the inside (-side)
function buildGlove(l) {
  const h = [];
  part(h, cuff([[0.037, -0.036], [0.05, -0.012], [0.05, 0.025]]), l.color);
  part(h, blob(0.052, 0.058, 0.034, 2.5), GLOVE, [0, 0.062, 0]);
  part(h, taper(0.042, 0.021, 0.018, 8, 3), GLOVE, [-l.side * 0.04, 0.045, -0.012], [-0.3, 0, l.side * 0.75]);
  return h;
}

// climbing shoe, toes toward the wall (-z): white upper, black rubber rand, sole and heel cup, strap in the limb's colour
function buildShoe(l) {
  const s = [];
  part(s, blob(0.054, 0.042, 0.13, 2.5), GLOVE, [0, -0.036, -0.07]);
  part(s, blob(0.03, 0.032, 0.012, 2.5), GLOVE, [0, -0.002, -0.05], [0.45, 0, 0]);
  part(s, blob(0.057, 0.036, 0.056, 2.5), RUBBER, [0, -0.054, -0.165]);
  part(s, blob(0.052, 0.038, 0.04, 2.5), RUBBER, [0, -0.046, 0.03]);
  part(s, blob(0.063, 0.013, 0.15, 3), RUBBER, [0, -0.078, -0.075]);
  part(s, blob(0.061, 0.05, 0.018, 2.5), l.color, [0, -0.036, -0.075]);
  return s;
}
