// Dev-only solvability probe. Load the game with ?bot, press Play, then in the console:
//   bot.plan(cpIndex, { gx })   or   bot.plan(0, { start: [[x,y] per limb: L.ARM, R.ARM, R.LEG, L.LEG] })
// Greedy planner: tries every reachable hold point for every limb with the real physics and keeps the best.
const { rig, S, respawn } = window.game;
const lv = () => window.game.level;
const STEP = 1 / 240;

const sim = s => { const level = lv(); for (let i = 0; i < s * 240; i++) { rig.step(STEP, level); level.tick(STEP, true, rig); } };
const snap = () => ({
  pos: rig.pos.clone(), vel: rig.vel.clone(), ang: rig.ang, av: rig.angVel, z: [rig.zs, rig.zm, rig.zh], lt: lv().time,
  limbs: rig.limbs.map(l => ({ end: l.end.clone(), ev: l.endVel.clone(), grip: l.grip && { ...l.grip }, drag: l.dragging, t: l.target.clone(), s: l.stamina, sl: l.slip || 0 })),
  holds: lv().holds.map(h => [h.alive, h.timer]),
});
const restore = s => {
  rig.pos.copy(s.pos); rig.vel.copy(s.vel); rig.ang = s.ang; rig.angVel = s.av; [rig.zs, rig.zm, rig.zh] = s.z;
  lv().applyTime(s.lt);
  s.limbs.forEach((q, i) => { const l = rig.limbs[i]; l.end.copy(q.end); l.endVel.copy(q.ev); l.grip = q.grip && { ...q.grip }; l.dragging = q.drag; l.target.copy(q.t); l.stamina = q.s; l.slip = q.sl; });
  lv().holds.forEach((h, i) => { [h.alive, h.timer] = s.holds[i]; });
};
const move = (i, x, y) => { rig.pick(i); rig.aim(i, x, y); sim(0.3); const c = rig.drop(i, lv()); sim(0.45); return c; };

function plan(cp, opts = {}) {
  const events = rig.events, emit = lv().emit;
  rig.events = {};
  lv().emit = e => (e.type === 'touch' || e.type === 'crumble') && lv().handle(e);
  try { return run(cp, opts); } finally { rig.events = events; lv().emit = emit; }
}

function run(cp, { moves = 160, gx = null, verbose = false, start = null, each = null }) {
  const level = lv();
  if (start) { level.reset(); rig.reset(level, { grips: start }); } else { S.cp = cp; respawn(true); }
  sim(0.5);
  const trail = [];
  let best = rig.pos.y, stuck = 0, last = -1;
  const P = {};
  for (let k = 0; k < moves; k++) {
    const s0 = snap();
    let bm = null, bs = -1e9;
    for (const l of rig.limbs) {
      if (l.i === last) continue;
      const r = rig.rootOf(l), pts = [];
      for (const h of level.holds) {
        if (!h.alive || (h.kind === 'loose' && h.timer >= 0)) continue;
        const len = Math.hypot(h.bx - h.ax, h.by - h.ay);
        for (let u = 0; u <= 1 + 1e-6; u += Math.max(0.004, Math.min(1, 0.15 / Math.max(len, 0.01)))) {
          level.holdPoint(h, u, P);
          if (Math.hypot(P.x - r.x, P.y - r.y) < l.p.max + 0.15) pts.push([P.x, P.y]);
          if (len < 0.01) break;
        }
      }
      pts.sort((a, b) => b[1] - a[1]);
      for (const [x, y] of pts.slice(0, 30)) {
        if (l.grip && Math.hypot(l.grip.x - x, l.grip.y - y) < 0.2) continue;
        const c = move(l.i, x, y);
        const gs = rig.limbs.filter(q => q.grip), g = gs.length;
        let sc = rig.pos.y + 0.35 * gs.reduce((a, q) => a + q.grip.y, 0) / Math.max(1, g) + 0.1 * g;
        sc += 0.6 * Math.min(...gs.map(q => q.stamina), 1);
        if (g < 2) sc -= 3;
        if (!c) sc -= 5;
        if (gx !== null) sc -= 0.12 * Math.abs(rig.pos.x - gx);
        if (gs.some(q => q.grip.hold.kind === 'finish')) sc += 100;
        if (sc > bs) { bs = sc; bm = [l.i, x, y]; }
        restore(s0);
      }
    }
    if (!bm) break;
    move(...bm);
    each?.();
    last = bm[0];
    trail.push(`${rig.limbs[bm[0]].name} → (${bm[1].toFixed(2)}, ${bm[2].toFixed(2)})  torso (${rig.pos.x.toFixed(1)}, ${rig.pos.y.toFixed(2)}, z ${rig.z.toFixed(2)}) grips ${rig.gripCount} st ${rig.limbs.map(q => q.stamina.toFixed(2)).join('/')}`);
    if (rig.limbs.some(q => q.grip?.hold.kind === 'finish')) { trail.push('FINISH'); break; }
    if (rig.gripCount === 0) { trail.push('FELL'); break; }
    if (rig.pos.y > best + 0.05) { best = rig.pos.y; stuck = 0; } else if (++stuck > 14) { trail.push('STUCK'); break; }
  }
  return `cp${cp} gx=${gx}: best torso y ${best.toFixed(2)} after ${trail.length} moves\n` + (verbose ? trail : trail.slice(-6)).join('\n');
}

// Beam search with a novelty penalty so it explores sideways out of dead ends.
function beam(cp, opts = {}) {
  const events = rig.events, emit = lv().emit;
  rig.events = {};
  lv().emit = e => (e.type === 'touch' || e.type === 'crumble') && lv().handle(e);
  try { return runBeam(cp, opts); } finally { rig.events = events; lv().emit = emit; }
}
function runBeam(cp, { width = 6, depth = 200, per = 10, start = null, until = Infinity, gx = null }) {
  const level = lv();
  if (start) { level.reset(); rig.reset(level, { grips: start }); } else { S.cp = cp; respawn(true); }
  sim(0.5);
  const cell = () => `${Math.round(rig.pos.x / 0.5)},${Math.round(rig.pos.y / 0.4)}`;
  const visits = new Map();
  let frontier = [{ s: snap(), score: rig.pos.y, trail: [], last: -1, y: rig.pos.y }], best = frontier[0];
  const P = {};
  for (let d = 0; d < depth; d++) {
    const next = new Map();
    for (const node of frontier) {
      visits.set(node.key, (visits.get(node.key) ?? 0) + 1);
      restore(node.s);
      for (const l of rig.limbs) {
        if (l.i === node.last) continue;
        restore(node.s);
        const r = rig.rootOf(l), pts = [], seen = new Set();
        for (const h of level.holds) {
          if (!h.alive || (h.kind === 'loose' && h.timer >= 0)) continue;
          const len = Math.hypot(h.bx - h.ax, h.by - h.ay);
          for (let u = 0; u <= 1 + 1e-6; u += Math.max(0.004, Math.min(1, 0.2 / Math.max(len, 0.01)))) {
            level.holdPoint(h, u, P);
            const k = `${Math.round(P.x / 0.25)},${Math.round(P.y / 0.25)}`;
            if (!seen.has(k) && Math.hypot(P.x - r.x, P.y - r.y) < l.p.max + 0.15) { seen.add(k); pts.push([P.x, P.y]); }
            if (len < 0.01) break;
          }
        }
        for (const e of level.gripsNear(r.x, r.y, l.p.max + 0.1)) { // visible edges count too
          const k = `${Math.round(e.x / 0.25)},${Math.round(e.y / 0.25)}`;
          if (!seen.has(k)) { seen.add(k); pts.push([e.x, e.y]); }
        }
        pts.sort((a, b) => b[1] - a[1]);
        const tries = pts.slice(0, per);
        if (l.grip && !l.arm) tries.push([r.x + l.side * 0.2, r.y - 0.9, true]); // let the foot hang
        for (const [x, y, letGo] of tries) {
          if (!letGo && l.grip && Math.hypot(l.grip.x - x, l.grip.y - y) < 0.2) continue;
          restore(node.s);
          const c = move(l.i, x, y);
          const gs = rig.limbs.filter(q => q.grip);
          if ((!c && !letGo) || gs.length < 2) continue;
          const key = cell();
          const st = Math.min(...gs.map(q => q.stamina));
          const score = rig.pos.y + 0.4 * st - 0.6 * (visits.get(key) ?? 0) + 0.05 * gs.length - (gx === null ? 0 : 0.3 * Math.abs(rig.pos.x - gx));
          const desc = `${l.name} → (${x.toFixed(2)}, ${y.toFixed(2)}) torso (${rig.pos.x.toFixed(1)}, ${rig.pos.y.toFixed(2)}, z ${rig.z.toFixed(2)}) st ${st.toFixed(2)}`;
          const fin = gs.some(q => q.grip.hold.kind === 'finish');
          if (fin || rig.pos.y >= until) return `cp${cp}: FINISH after ${node.trail.length + 1} moves\n` + [...node.trail, desc].slice(-8).join('\n');
          if (!next.has(key) || next.get(key).score < score) next.set(key, { s: snap(), score, trail: [...node.trail, desc], last: l.i, key, y: rig.pos.y });
        }
      }
    }
    frontier = [...next.values()].sort((a, b) => b.score - a.score).slice(0, width);
    if (!frontier.length) break;
    for (const n of frontier) if (n.y > best.y) best = n;
  }
  restore(best.s);
  return `cp${cp}: best torso y ${best.y.toFixed(2)} after ${best.trail.length} moves\n` + best.trail.slice(-8).join('\n');
}

window.bot = { plan, beam, sim, snap, restore, move };
console.log('bot ready: bot.plan(cp, { gx })');
