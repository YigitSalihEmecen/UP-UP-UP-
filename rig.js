import * as THREE from 'three';
import { toon } from './kit.js';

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
const SNAP = 0.3;
const BODY_GAP = 0.3;

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const cross = (ax, ay, bx, by) => ax * by - ay * bx;

export class Climber {
  constructor(scene) {
    this.pos = new THREE.Vector2();
    this.vel = new THREE.Vector2();
    this.ang = 0;
    this.angVel = 0;
    this.z = 0.4;
    this.lean = 0;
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

  rootOf(l, out = new THREE.Vector2()) {
    const c = Math.cos(this.ang), s = Math.sin(this.ang);
    return out.set(this.pos.x + l.root[0] * c - l.root[1] * s, this.pos.y + l.root[0] * s + l.root[1] * c);
  }
  rootZ(l) { return this.z + (l.arm ? 0.02 : 0); }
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
    this.z = this.surfaceZ(level);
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

  // torso depth: clear of what's behind it, but never so far out that a grip can't be reached
  surfaceZ(level) {
    const { x, y } = this.pos;
    const wall = Math.max(level.depthAt(x, y + 0.2, 0.2), level.depthAt(x, y - 0.22, 0.2)) + BODY_GAP;
    let lo = Math.max(wall, 0.32), hi = 1e9, n = 0, s = 0;
    for (const l of this.limbs) if (l.grip) {
      const gz = l.grip.z + l.p.off[2], m = 0.7 * l.p.max;
      n++; s += gz;
      lo = Math.max(lo, gz - m); hi = Math.min(hi, gz + m);
    }
    // lean out under a lip, or toward a hold the dragged limb is reaching for, if the grips allow it
    for (const want of [level.depthAt(x, y + 0.56, 0.05) + 0.06, this.lean]) if (want > lo && want <= hi) lo = want;
    if (!n) return lo;
    return lo <= hi ? Math.min(hi, Math.max(lo, s / n)) : (lo + hi) / 2;
  }

  // --- control API (one limb = one player) ---
  pick(i) {
    const l = this.limbs[i];
    l.prev = l.grip;
    l.grip = null;
    l.dragging = true;
  }
  aim(i, x, y) { this.limbs[i].target.set(x, y); }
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
  candidate(i, level) {
    const l = this.limbs[i];
    const r = this.rootOf(l);
    for (const p of l.prev ? [l.target] : [l.target, l.end]) {
      const near = level.nearest(p.x, p.y, SNAP);
      if (near && Math.hypot(near.x - r.x, near.y - r.y) <= this.reach2D(l, near.z + l.p.off[2]) + 0.1 && this.legOk(l, near.x, near.y)) return near;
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
    this.lean = 0;
    for (const l of this.limbs) if (l.dragging) {
      const n = level.nearest(l.target.x, l.target.y, SNAP);
      if (n) this.lean = Math.max(this.lean, n.z + l.p.off[2] - 0.5 * l.p.max);
    }
    this.z += (this.surfaceZ(level) - this.z) * Math.min(1, dt * 8);
    // overhangs stop the head instead of shoving the body out
    if (level.depthAt(this.pos.x, this.pos.y + 0.56, 0.05) > this.z) { this.pos.y -= dt * 0.8; if (this.vel.y > 0) this.vel.y = 0; }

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
        else if (dist < 0.12) err = dist - 0.12;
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

  // --- network snapshot: 4 + 9 per limb numbers ---
  snapshot() {
    const q = v => Math.round(v * 1000) / 1000;
    const out = [q(this.pos.x), q(this.pos.y), q(this.z), q(this.ang)];
    for (const l of this.limbs) out.push(q(l.end.x), q(l.end.y), l.grip ? l.grip.hold.id : -1, l.grip ? q(l.grip.u) : 0,
      q(l.stamina), l.dragging ? 1 : 0, q(l.target.x), q(l.target.y), q(l.drain));
    return out;
  }
  applySnapshot(a, b, k, level) {
    const L = i => a[i] + (b[i] - a[i]) * k;
    this.pos.set(L(0), L(1)); this.z = L(2); this.ang = L(3);
    const P = {};
    this.limbs.forEach((l, i) => {
      const o = 4 + i * 9, id = b[o + 2];
      l.stamina = L(o + 4); l.drain = b[o + 8];
      if (l.local && l.dragging) { l.grip = null; return; }
      if (!l.local) { l.dragging = !!b[o + 5]; l.target.set(L(o + 6), L(o + 7)); }
      if (id >= 0) {
        const h = level.holds[id];
        level.holdPoint(h, b[o + 3], P);
        if (!l.grip || l.grip.hold !== h) l.punch = 1;
        l.grip = { hold: h, u: b[o + 3], x: P.x, y: P.y, z: P.z };
        l.end.set(P.x, P.y);
      } else {
        l.grip = null;
        if (!l.local) a[o + 2] >= 0 ? l.end.set(b[o], b[o + 1]) : l.end.set(L(o), L(o + 1));
      }
    });
  }

  // --- visuals ---
  build(scene) {
    const g = this.group = new THREE.Group();
    scene.add(g);
    const suit = '#F4F0E6', ink = '#1C1C1C', skin = '#E9B48F';
    const torso = this.torso = new THREE.Group();
    g.add(torso);
    const mesh = (geo, color, parent = torso) => { const m = new THREE.Mesh(geo, toon(color)); m.castShadow = true; parent.add(m); return m; };
    const chest = mesh(new THREE.CapsuleGeometry(0.16, 0.16, 6, 16), suit);
    chest.scale.set(1.3, 1, 0.8); chest.position.y = 0.12;
    const pelvis = mesh(new THREE.CapsuleGeometry(0.13, 0.06, 6, 14), suit);
    pelvis.scale.set(1.25, 1, 0.85); pelvis.position.y = -0.2;
    const belt = mesh(new THREE.CylinderGeometry(0.175, 0.175, 0.05, 20), ink);
    belt.scale.set(1.18, 1, 0.82); belt.position.y = -0.12;
    const bag = mesh(new THREE.CylinderGeometry(0.07, 0.06, 0.13, 14), '#18A999');
    bag.position.set(0.05, -0.2, 0.15);
    const bagRim = mesh(new THREE.TorusGeometry(0.07, 0.015, 6, 16), '#FFFFFF');
    bagRim.rotation.x = Math.PI / 2; bagRim.position.set(0.05, -0.135, 0.15);
    this.buildPack(torso, mesh, ink);
    mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.1, 10), skin).position.y = 0.36;
    const head = this.head = new THREE.Group();
    head.position.y = 0.5;
    torso.add(head);
    mesh(new THREE.SphereGeometry(0.12, 20, 16), skin, head);
    const beanie = mesh(new THREE.SphereGeometry(0.128, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), ink, head);
    beanie.position.y = 0.012;
    mesh(new THREE.CylinderGeometry(0.133, 0.133, 0.055, 20), '#FFFFFF', head).position.y = 0.03;
    const pom = this.pom = mesh(new THREE.SphereGeometry(0.045, 12, 10), '#FFFFFF', head);
    pom.position.y = 0.15;
    for (const s of [-1, 1]) mesh(new THREE.SphereGeometry(0.03, 8, 8), skin, head).position.set(s * 0.118, -0.01, 0);
    for (const l of this.limbs) {
      const j = mesh(new THREE.SphereGeometry(l.arm ? 0.07 : 0.085, 12, 10), l.arm ? l.color : suit);
      j.position.set(l.root[0], l.root[1], 0.02);
    }

    for (const l of this.limbs) {
      const { a, b } = l.p, r = l.arm ? 0.055 : 0.07;
      const darker = new THREE.Color(l.color).multiplyScalar(0.8);
      l.upper = mesh(new THREE.CapsuleGeometry(r, a - r, 4, 12), l.color, g);
      l.lower = mesh(new THREE.CapsuleGeometry(r * 0.88, b - r, 4, 12), '#' + darker.getHexString(), g);
      l.jointM = mesh(new THREE.SphereGeometry(r * 1.02, 12, 10), l.color, g);
      l.hand = new THREE.Group(); g.add(l.hand);
      if (l.arm) {
        const palm = mesh(new THREE.SphereGeometry(0.06, 14, 12), '#FFFFFF', l.hand);
        palm.scale.set(1, 1.1, 0.72); palm.position.y = 0.05;
        l.fingers = mesh(new THREE.CapsuleGeometry(0.034, 0.07, 4, 8), '#FFFFFF', l.hand);
        l.fingers.rotation.z = Math.PI / 2; l.fingers.position.set(0, 0.1, -0.01);
        const thumb = mesh(new THREE.CapsuleGeometry(0.022, 0.04, 4, 8), '#FFFFFF', l.hand);
        thumb.position.set(-l.side * 0.055, 0.04, 0.02); thumb.rotation.z = l.side * 0.7;
        mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.035, 12), l.color, l.hand).position.y = -0.005;
      } else this.buildShoe(l, mesh, darker);
    }
  }

  // a small rounded climbing pack, worn high between the shoulder blades
  buildPack(torso, mesh, ink) {
    const main = '#F5B83D', deep = '#D98E1F', pack = new THREE.Group();
    pack.position.set(0, 0.1, 0.2);
    torso.add(pack);
    const body = mesh(new THREE.CapsuleGeometry(0.12, 0.12, 8, 20), main, pack);
    body.scale.set(1.05, 1, 0.62);
    const lid = mesh(new THREE.SphereGeometry(0.128, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), deep, pack);
    lid.scale.set(1.12, 0.55, 0.68); lid.position.y = 0.125;
    const pocket = mesh(new THREE.CapsuleGeometry(0.07, 0.05, 6, 16), deep, pack);
    pocket.scale.set(1.2, 1, 0.42); pocket.position.set(0, -0.065, 0.07);
    for (const s of [-1, 1]) {
      const strap = mesh(new THREE.BoxGeometry(0.022, 0.12, 0.012), ink, pack);
      strap.position.set(s * 0.07, 0.1, 0.062);
      // shoulder straps: over the top of each shoulder and down the chest
      const sh = mesh(new THREE.TorusGeometry(0.135, 0.017, 6, 18, Math.PI), ink);
      sh.rotation.y = Math.PI / 2; sh.position.set(s * 0.095, 0.215, 0.0);
    }
    const loop = mesh(new THREE.TorusGeometry(0.03, 0.009, 6, 12, Math.PI), ink, pack);
    loop.position.set(0, 0.19, 0);
  }

  // climbing shoe: white upper, black rubber sole/toe/heel, velcro strap and heel tab in the limb's colour; toes point at the wall
  buildShoe(l, mesh, darker) {
    const rubber = '#2A2A2A', shoe = new THREE.Group();
    shoe.rotation.y = -l.side * 0.25;
    l.hand.add(shoe);
    const upper = mesh(new THREE.CapsuleGeometry(0.055, 0.16, 6, 14), '#FFFFFF', shoe);
    upper.rotation.x = Math.PI / 2; upper.scale.set(1, 1, 0.78); upper.position.set(0, -0.035, -0.07);
    const sole = mesh(new THREE.CapsuleGeometry(0.058, 0.17, 6, 14), rubber, shoe);
    sole.rotation.x = Math.PI / 2; sole.scale.set(1.04, 1.02, 0.36); sole.position.set(0, -0.067, -0.075);
    const toe = mesh(new THREE.SphereGeometry(0.06, 14, 10), rubber, shoe);
    toe.scale.set(1, 0.62, 0.9); toe.position.set(0, -0.052, -0.165);
    const heel = mesh(new THREE.SphereGeometry(0.058, 14, 10), rubber, shoe);
    heel.scale.set(0.98, 0.78, 0.72); heel.position.set(0, -0.042, 0.028);
    const strap = mesh(new THREE.TorusGeometry(0.057, 0.015, 6, 16, Math.PI), l.color, shoe);
    strap.position.set(0, -0.035, -0.055);
    const tab = mesh(new THREE.BoxGeometry(0.03, 0.05, 0.014), l.color, shoe);
    tab.position.set(0, 0.0, 0.07);
    mesh(new THREE.CylinderGeometry(0.052, 0.056, 0.045, 14), '#' + darker.getHexString(), shoe).position.set(0, 0.0, 0.005);
  }

  render(dt, level, selected, t) {
    this.torso.position.set(this.pos.x, this.pos.y, this.z);
    this.torso.rotation.set(0, 0, this.ang);
    this.torso.updateMatrixWorld(true);
    const sel = this.limbs[selected];
    const look = Math.atan2(sel.end.x - this.pos.x, 0.8) * 0.6;
    this.head.rotation.y += (THREE.MathUtils.clamp(-look, -0.7, 0.7) - this.head.rotation.y) * Math.min(1, dt * 8);
    this.head.rotation.x = THREE.MathUtils.clamp((sel.end.y - this.pos.y) * 0.3, -0.4, 0.4);
    this.pom.position.x = -this.vel.x * 0.01;

    const A = new THREE.Vector3(), C = new THREE.Vector3(), Bv = new THREE.Vector3(), J = new THREE.Vector3(), dir = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    for (const l of this.limbs) {
      A.set(l.root[0], l.root[1], 0.02);
      this.torso.localToWorld(A);
      A.z = this.rootZ(l);
      if (l.grip) {
        const [gx, gy, gz] = this.gripTarget(l);
        C.set(gx, gy, gz);
        l.endZ = gz;
        // a failing grip trembles
        const tr = l.drain >= 0.05 ? 0.022 * Math.max(0, 1 - l.stamina / 0.35) ** 1.5 + (l.stamina <= 0 ? 0.01 : 0) : 0;
        if (tr) C.x += (Math.random() - 0.5) * tr, C.y += (Math.random() - 0.5) * tr;
      } else {
        const ez = Math.max(this.z - (l.arm ? 0.1 : 0.12), level.depthAt(l.end.x, l.end.y, 0.06) + 0.08);
        l.endZ += (ez - l.endZ) * Math.min(1, dt * 12);
        C.set(l.end.x, l.end.y, l.endZ);
      }
      dir.subVectors(C, A);
      if (dir.length() > l.p.a + l.p.b) C.copy(A).addScaledVector(dir.normalize(), l.p.a + l.p.b);
      // pick the bend direction that keeps elbow/knee out of the scenery
      // knees bend out to the side (frog), never back toward the camera
      // a crossing foot turns the knee forward instead, so the thigh doesn't swing out and back across
      const crossing = !l.arm && ((C.x - A.x) * Math.cos(this.ang) + (C.y - A.y) * Math.sin(this.ang)) * l.side < -0.05;
      const poles = l.arm ? [[l.side * 0.7, -0.5, 0.45], [l.side * 0.3, -0.3, 1]]
        : crossing ? [[l.side * 0.25, 0.2, -0.6], [l.side * 0.45, 0.35, 0], [l.side * 0.6, -0.4, 0.04]]
        : [[l.side * 0.8, 0.2, -0.1], [l.side * 0.8, 0.3, 0.06], [l.side * 0.6, -0.4, 0.04]];
      let bestPen = 1e9;
      for (const pv of poles) {
        solveIK(A, C, l.p.a, l.p.b, pv, J);
        const pen = Math.max(0, level.depthAt(J.x, J.y, 0.05) + 0.07 - J.z);
        if (pen < bestPen - 0.01) { bestPen = pen; Bv.copy(J); }
      }
      place(l.upper, A, Bv);
      place(l.lower, Bv, C);
      l.jointM.position.copy(Bv);
      l.hand.position.copy(C);
      if (l.arm) {
        dir.subVectors(C, Bv).normalize();
        l.hand.quaternion.setFromUnitVectors(up, l.grip ? dir.set(dir.x * 0.3, 1, dir.z * 0.3 - 0.4).normalize() : dir);
        l.fingers.position.set(0, l.grip ? 0.085 : 0.1, l.grip ? -0.045 : -0.01);
      }
      l.punch = Math.max(0, l.punch - dt * 6);
      l.hand.scale.setScalar(1 + Math.sin(l.punch * Math.PI) * 0.35 + (l === sel && !l.grip ? Math.sin(t * 10) * 0.05 : 0));
    }
  }
}

const _d = new THREE.Vector3(), _b = new THREE.Vector3();
function solveIK(A, C, a, b, pv, out) {
  _d.subVectors(C, A);
  const len = THREE.MathUtils.clamp(_d.length(), 0.05, a + b - 0.001);
  _d.normalize();
  const cosA = (a * a + len * len - b * b) / (2 * a * len);
  _b.set(...pv);
  _b.addScaledVector(_d, -_b.dot(_d)).normalize();
  return out.copy(A).addScaledVector(_d, a * cosA).addScaledVector(_b, a * Math.sqrt(Math.max(0, 1 - cosA * cosA)));
}

const _u = new THREE.Vector3(0, 1, 0), _v = new THREE.Vector3();
function place(m, a, b) {
  m.position.addVectors(a, b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(_u, _v.subVectors(b, a).normalize());
}
