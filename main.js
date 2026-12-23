import * as THREE from 'three';
import { Climber, LIMBS } from './rig.js';
import { createPost, FX_LAYER } from './post.js';
import { initAudio, play, chime, prefetchAudio, audioFiles, getVolume, setVolume, playTheme, playClimb, music } from './audio.js';
import * as net from './net.js';
import { bakeSurface } from './surface.js';

const LEVELS = {
  tree: { name: 'TREE', color: '#3BB273', load: () => import('./levels/tree.js') },
  building: { name: 'ROOFTOP', color: '#E06A4C', load: () => import('./levels/building.js') },
  church: { name: 'CHURCH', color: '#9B5CFF', load: () => import('./levels/church.js') },
  mountain: { name: 'MOUNTAIN', color: '#3DA5D9', load: () => import('./levels/mountain.js') },
  empire: { name: 'EMPIRE STATE', color: '#F2B33D', season: 1, load: () => import('./levels/empire.js') },
  eiffel: { name: 'EIFFEL', color: '#B5774E', season: 1, load: () => import('./levels/eiffel.js') },
  pisa: { name: 'PISA', color: '#E9CF8E', season: 1, load: () => import('./levels/pisa.js') },
  stephansdom: { name: 'STEPHANSDOM', color: '#5FA36A', season: 1, load: () => import('./levels/stephansdom.js') },
  lighthouse: { name: 'LIGHTHOUSE', color: '#3E5A78', load: () => import('./levels/lighthouse.js') },
};
const savedPick = (() => { try { return localStorage.getItem('level'); } catch { return null; } })();

const $ = s => document.querySelector(s);
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.prepend(renderer.domElement);
const post = createPost(renderer);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(34, 1, 0.5, 200);
const ambient = new THREE.AmbientLight('#ffffff', 1.25);
scene.add(ambient);
const sun = new THREE.DirectionalLight('#ffffff', 2.6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 60 });
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.02;
scene.add(sun, sun.target);

const rig = new Climber(scene);
let level = null;

// ---------- FX (unlined layer) ----------
const fxMats = { ink: new THREE.MeshBasicMaterial({ color: '#121212' }), white: new THREE.MeshBasicMaterial({ color: '#ffffff' }) };
const fxGeo = { box: new THREE.BoxGeometry(1, 1, 1), ring: new THREE.RingGeometry(0.82, 1, 40), sph: new THREE.SphereGeometry(0.5, 10, 8) };
const fx = [];
function fxMesh(geo, mat) {
  const m = new THREE.Mesh(geo, mat);
  m.layers.set(FX_LAYER);
  scene.add(m);
  return m;
}
function burst(x, y, z, color, power) {
  const ring = fxMesh(fxGeo.ring, new THREE.MeshBasicMaterial({ color, transparent: true }));
  ring.position.set(x, y, z + 0.05);
  fx.push({ m: ring, t: 0, life: 0.32, kind: 'ring', s: 0.35 + power * 0.25 });
  const n = 7;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + Math.random() * 0.4;
    const line = fxMesh(fxGeo.box, fxMats.ink);
    line.position.set(x, y, z + 0.06);
    line.rotation.z = a;
    fx.push({ m: line, t: 0, life: 0.2, kind: 'line', a, x, y, r0: 0.14, r1: 0.42 + power * 0.25 });
  }
  for (let i = 0; i < 6; i++) {
    const p = fxMesh(fxGeo.sph, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true }));
    p.position.set(x, y + 0.02, z + 0.1);
    fx.push({ m: p, t: 0, life: 0.5 + Math.random() * 0.3, kind: 'chalk', v: new THREE.Vector3((Math.random() - 0.5) * 1.2, Math.random() * 0.9, Math.random() * 0.8) });
  }
}
function shards(x, y, z, color, n = 10) {
  for (let i = 0; i < n; i++) {
    const p = fxMesh(fxGeo.box, new THREE.MeshBasicMaterial({ color: i % 3 ? color : '#121212', transparent: true }));
    p.position.set(x + (Math.random() - 0.5) * 0.3, y, z);
    fx.push({ m: p, t: 0, life: 0.7 + Math.random() * 0.4, kind: 'shard', s: 0.035 + Math.random() * 0.03,
      v: new THREE.Vector3((Math.random() - 0.5) * 3, 1 + Math.random() * 2, Math.random()), w: (Math.random() - 0.5) * 30 });
  }
}
function effort(x, y, z) {
  for (let i = 0; i < 2; i++) {
    const a = Math.PI * (0.15 + Math.random() * 0.7) + (Math.random() < 0.5 ? 0 : Math.PI);
    const line = fxMesh(fxGeo.box, fxMats.ink);
    line.position.set(x, y, z); line.rotation.z = a; line.scale.setScalar(0.001);
    fx.push({ m: line, t: 0, life: 0.16, kind: 'line', a, x, y, r0: 0.12, r1: 0.24 });
  }
}
function pop(x, y, z, color) {
  const ring = fxMesh(fxGeo.ring, new THREE.MeshBasicMaterial({ color, transparent: true }));
  ring.position.set(x, y, z); ring.scale.setScalar(0.05);
  fx.push({ m: ring, t: 0, life: 0.35, kind: 'ring', s: 0.4 });
}
function sweat(x, y, z) {
  const p = fxMesh(fxGeo.sph, new THREE.MeshBasicMaterial({ color: '#BFE9FF', transparent: true }));
  p.position.set(x, y, z);
  fx.push({ m: p, t: 0, life: 0.6, kind: 'drop', v: new THREE.Vector3((Math.random() - 0.5) * 1.6, 0.6 + Math.random() * 0.8, 0.3) });
}
function updateFx(dt) {
  for (let i = fx.length - 1; i >= 0; i--) {
    const f = fx[i];
    f.t += dt;
    const k = f.t / f.life;
    if (k >= 1) { scene.remove(f.m); f.m.material !== fxMats.ink && f.m.material.dispose(); fx.splice(i, 1); continue; }
    const e = 1 - (1 - k) ** 3;
    if (f.kind === 'ring') { f.m.scale.setScalar(f.s * e + 0.05); f.m.material.opacity = 1 - k; }
    if (f.kind === 'line') {
      const r = f.r0 + (f.r1 - f.r0) * e, len = 0.16 * (1 - k);
      f.m.position.set(f.x + Math.cos(f.a) * r, f.y + Math.sin(f.a) * r, f.m.position.z);
      f.m.scale.set(len + 0.01, 0.035, 0.01);
    }
    if (f.kind === 'chalk') {
      f.v.multiplyScalar(0.92); f.v.y -= dt * 0.6;
      f.m.position.addScaledVector(f.v, dt);
      f.m.scale.setScalar(0.06 + 0.12 * e);
      f.m.material.opacity = 0.9 * (1 - k);
    }
    if (f.kind === 'shard' || f.kind === 'drop') {
      f.v.y -= dt * (f.kind === 'drop' ? 6 : 9);
      f.m.position.addScaledVector(f.v, dt);
      f.m.material.opacity = Math.min(1, 3 * (1 - k));
    }
    if (f.kind === 'shard') { f.m.rotation.z += f.w * dt; f.m.scale.setScalar(f.s * (1 - k * 0.5)); }
    if (f.kind === 'drop') f.m.scale.set(0.05, 0.075, 0.05).multiplyScalar(1 - k * 0.6);
  }
}

// selection widgets
const reach = fxMesh(new THREE.RingGeometry(0.97, 1, 64), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55 }));
const reticle = fxMesh(fxGeo.ring, new THREE.MeshBasicMaterial({ color: '#121212' }));
const snapOuter = fxMesh(new THREE.RingGeometry(0.75, 1, 4, 1), fxMats.ink);
const snapInner = fxMesh(new THREE.RingGeometry(0.5, 0.75, 4, 1), fxMats.white);
reticle.scale.setScalar(0.07);

// stamina bars floating by each working hand/foot
const barGeo = new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0);
const BAR = 0.46;
const _amber = new THREE.Color('#FFB020'), _pink = new THREE.Color('#FF4D6D');
const smooth01 = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const bars = rig.limbs.map(l => {
  const g = new THREE.Group();
  const glow = new THREE.Mesh(barGeo, new THREE.MeshBasicMaterial({ color: '#FF4D6D', transparent: true, opacity: 0 })); glow.scale.set(0.6, 0.2, 1); glow.position.set(-0.3, 0, -0.001);
  const bg = new THREE.Mesh(barGeo, fxMats.ink); bg.scale.set(0.52, 0.12, 1); bg.position.set(-0.26, 0, 0);
  const ghost = new THREE.Mesh(barGeo, fxMats.white); ghost.scale.set(BAR, 0.07, 1); ghost.position.set(-BAR / 2, 0, 0.0005);
  const fill = new THREE.Mesh(barGeo, new THREE.MeshBasicMaterial({ color: l.color })); fill.scale.set(BAR, 0.07, 1); fill.position.set(-BAR / 2, 0, 0.001);
  g.add(glow, bg, ghost, fill);
  for (const u of [0.25, 0.5, 0.75]) { const t = new THREE.Mesh(barGeo, fxMats.ink); t.scale.set(0.012, 0.07, 1); t.position.set(-BAR / 2 + BAR * u - 0.006, 0, 0.002); g.add(t); }
  g.traverse(o => o.layers.set(FX_LAYER));
  scene.add(g);
  return { g, fill, ghost, glow, show: 0, lag: 1, drip: 0, mark: 0, low: false, base: new THREE.Color(l.color) };
});

// ---------- state ----------
const S = {
  mode: 'title', levelKey: null, pick: LEVELS[savedPick] ? savedPick : 'tree', paused: false, sel: 0, dragging: false, cp: 0, time: 0, falls: 0, grabs: 0, auto: true, zoom: 9.5,
  hitstop: 0, shake: 0, fallFrom: null, falling: false, respawnAt: 0, section: -1, lastCand: null, won: false,
  role: 'solo', me: 'host', players: [], owner: [null, null, null, null], turn: 0, names: {},
};
const cursor = new THREE.Vector2(0, 1.5);
const focus = new THREE.Vector3(0, 1.5, 0);
const auth = () => S.role !== 'client';
const canControl = i => S.role === 'solo' || (i === S.turn && S.owner[i] === S.me);
const sectionAt = y => level.sections.reduce((k, s, i) => (y - 1 >= s.y - 0.01 ? i : k), 0);

const pending = {};
function loadLevel(key) {
  if (level && S.levelKey === key) return Promise.resolve();
  return (pending[key] ??= (async () => {
    const mod = await LEVELS[key].load();
    level?.dispose();
    S.levelKey = key;
    level = mod.build(scene);
    bakeSurface(renderer, scene, level);
    camera.far = level.camFar ?? 200;
    camera.updateProjectionMatrix();
    Object.defineProperty(level, 'isHost', { get: auth });
    level.emit = dispatch;
    scene.background = new THREE.Color(level.sky);
    scene.fog = level.fog ?? null;
    post.uniforms.ink.value.set(level.ink ?? '#121212');
    const L = level.lights ?? {};
    ambient.color.set(L.ambient?.[0] ?? '#ffffff'); ambient.intensity = L.ambient?.[1] ?? 1.25;
    sun.color.set(L.sun?.[0] ?? '#ffffff'); sun.intensity = L.sun?.[1] ?? 2.6;
    buildMeter();
    S.cp = 0; // the last level may have had more checkpoints
    respawn(true);
  })().finally(() => delete pending[key]));
}

function respawn(quiet) {
  level.reset();
  rig.reset(level, level.checkpoints[S.cp]);
  S.fallFrom = null; S.falling = false; S.dragging = false; S.respawnAt = 0;
  focus.set(rig.pos.x, rig.pos.y + 0.3, 0);
  S.section = sectionAt(rig.pos.y);
  if (S.role === 'host' && !quiet) dispatch({ type: 'respawn' });
}

// ---------- events: host/solo decide, every peer reacts ----------
function dispatch(e) {
  if (S.role === 'host') link?.broadcast({ t: 'ev', e });
  react(e);
}
function react(e) {
  level.handle(e);
  if (e.say) { sticker(e.say, '#7FD1FF'); S.shake = Math.max(S.shake, 0.06); }
  const l = rig.limbs[e.i];
  switch (e.type) {
    case 'grab': {
      const h = level.holdById(e.id), power = Math.min(1, 0.35 + e.speed * 0.08);
      play(h.mat, { vol: 0.55 + power * 0.45, rate: l.arm ? 1.05 : 0.85 });
      play('slap', { vol: 0.35 + power * 0.3, rate: l.arm ? 1.1 : 0.8, delay: 0.005 });
      burst(e.x, e.y + (l.arm ? 0.03 : 0.05), e.z, l.color, power);
      S.hitstop = 0.045;
      S.shake = Math.max(S.shake, 0.05 + power * 0.06);
      if (h.kind === 'loose') sticker('CRUMBLING!', '#FF7A1A');
      break;
    }
    case 'release': play('whoosh', { vol: 0.25, rate: 1.3 }); break;
    case 'slip': play('plastic', { vol: 0.6, rate: 0.7 }); sticker('SLIP!', '#FF4D6D'); S.shake = Math.max(S.shake, 0.08); break;
    case 'fail': play('plastic', { vol: 0.7, rate: 0.55 }); play('whoosh', { vol: 0.3, rate: 0.8 }); sticker(`${l.name} GAVE OUT!`, '#FF4D6D'); shards(bars[l.i].g.position.x, bars[l.i].g.position.y, bars[l.i].g.position.z, l.color); S.shake = Math.max(S.shake, 0.12); break;
    case 'land': play('thud', { vol: Math.min(1, e.impact / 10) }); S.shake = Math.max(S.shake, Math.min(0.35, e.impact * 0.02)); break;
    case 'splat': sticker('SPLAT!', '#FF4D6D', true); play('crumble', { vol: 0.5 }); break;
    case 'cp': S.cp = e.cp; sticker('CHECKPOINT · ' + level.checkpoints[e.cp].name, '#7FD1FF', true); chime([72, 76, 79, 84]); break;
    case 'turn':
      S.turn = S.sel = e.turn;
      if (S.owner[e.turn] === S.me) { sticker('YOUR TURN · ' + LIMBS[e.turn].name, LIMBS[e.turn].color); play('click', { vol: 0.5, rate: 1.8 }); }
      break;
    case 'bonk':
      sticker('BONK!', '#FFE14D', true); play('thud', { vol: 0.8, rate: 1.6 }); S.shake = 0.3;
      if (auth()) for (const q of rig.limbs) if (q.grip) q.stamina = Math.max(0.02, q.stamina - 0.4);
      break;
    case 'respawn': if (!auth()) { level.reset(); S.dragging = false; } break;
    case 'win': win(); break;
  }
}
rig.on('grab', (l, c, speed) => {
  dispatch({ type: 'grab', i: l.i, id: c.hold.id, x: c.x, y: c.y, z: c.z, speed });
  S.grabs++;
  if (c.hold.cp > S.cp) dispatch({ type: 'cp', cp: c.hold.cp });
  if (c.hold.kind === 'finish' && !S.won) dispatch({ type: 'win' });
});
for (const name of ['release', 'slip', 'fail']) rig.on(name, l => dispatch({ type: name, i: l.i }));
rig.on('land', impact => {
  dispatch({ type: 'land', impact });
  const h = (S.fallFrom ?? rig.pos.y) - rig.pos.y;
  if (S.falling && h > 3 && !S.won) {
    S.falls++;
    dispatch({ type: 'splat' });
    S.respawnAt = performance.now() + 1100;
  }
  S.falling = false;
  S.fallFrom = null;
});

// ---------- HUD ----------
const pad = $('#pad');
LIMBS.forEach((l, i) => {
  const b = document.createElement('button');
  b.className = 'limb';
  b.style.setProperty('--c', l.color);
  b.innerHTML = `<span class="k">${i + 1}</span><span class="n">${l.name}</span><span class="o"></span><span class="g"></span>`;
  b.onpointerdown = e => { e.stopPropagation(); if (S.role === 'solo') select(i); };
  pad.append(b);
});
function buildMeter() {
  const meter = $('#meter');
  meter.querySelectorAll('.tick').forEach(t => t.remove());
  for (const s of level.sections) {
    const t = document.createElement('div');
    t.className = 'tick';
    t.style.bottom = (s.y / level.top) * 100 + '%';
    t.textContent = s.name;
    meter.append(t);
  }
}
function sticker(text, color = '#FFE14D', big = false) {
  const el = document.createElement('div');
  el.className = 'sticker' + (big ? ' big' : '');
  el.textContent = text;
  el.style.setProperty('--bg', color);
  el.style.setProperty('--rot', (Math.random() * 8 - 4).toFixed(1) + 'deg');
  $('#stickers').append(el);
  setTimeout(() => el.remove(), big ? 2200 : 1300);
}
const cleanName = n => String(n ?? '').replace(/[^\p{L}\p{N} ._!?'-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 12).toUpperCase();
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const playerName = id => S.names[id] || 'P' + (S.players.indexOf(id) + 1);
const nick = $('#nick');
nick.value = cleanName(localStorage.getItem('nick'));
const myName = () => cleanName(nick.value);
nick.oninput = () => {
  localStorage.setItem('nick', myName());
  if (S.role === 'host') { S.names[S.me] = myName(); lobbyUpdate(); }
  else if (S.role === 'client' && link) link.send({ t: 'name', name: myName() });
};
nick.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') { nick.blur(); if (S.role === 'client' && !link && !S.joining) $('#join').click(); } };

// each limb carries its player's name just outside the hand or foot
const tags = LIMBS.map(l => { const el = document.createElement('div'); el.className = 'tag'; el.style.setProperty('--c', l.color); $('#tags').append(el); return el; });
const tv = new THREE.Vector3();
function updateTags() {
  if (S.role === 'solo') return;
  rig.limbs.forEach((l, i) => {
    const el = tags[i], name = playerName(S.owner[i]);
    if (el.textContent !== name) el.textContent = name;
    el.classList.toggle('turn', i === S.turn);
    tv.copy(l.hand.position).project(camera);
    const x = (tv.x + 1) / 2 * innerWidth, y = (1 - tv.y) / 2 * innerHeight;
    const side = l.side;
    el.style.transform = `translate(${x + side * 22}px, ${y + (l.arm ? -6 : 6)}px) translate(${side > 0 ? 0 : -100}%, -50%)`;
  });
}
function updateHud() {
  pad.querySelectorAll('.limb').forEach((b, i) => {
    const l = rig.limbs[i];
    b.classList.toggle('sel', i === S.sel);
    b.classList.toggle('gripping', !!l.grip);
    b.classList.toggle('strain', !!l.grip && l.drain >= 0.05 && l.stamina < 0.6);
    b.classList.toggle('empty', !!l.grip && l.stamina <= 0);
    b.classList.toggle('turn', S.role !== 'solo' && i === S.turn);
    b.style.setProperty('--s', l.stamina.toFixed(3));
    b.querySelector('.o').textContent = S.role === 'solo' ? '' : playerName(S.owner[i]);
  });
  const mine = S.mode === 'play' && canControl(S.sel) && !S.dragging;
  $('#releaseBtn').disabled = !mine || !rig.limbs[S.sel].grip;
  $('#passBtn').disabled = !mine;
  $('#marker').style.bottom = Math.min(100, (rig.pos.y / level.top) * 100) + '%';
  $('#height').textContent = Math.max(0, rig.pos.y - 1).toFixed(1) + 'm';
  const t = S.time;
  $('#time').textContent = `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
  $('#falls').textContent = S.falls;
  $('#auto').textContent = S.auto ? 'ON' : 'OFF';
  $('#turn').textContent = `${playerName(S.owner[S.turn])} · ${LIMBS[S.turn].name}`;
}

// ---------- input ----------
function select(i) {
  if (S.dragging) release();
  S.sel = (i + 4) % 4;
  play('click', { vol: 0.35, rate: 1.4 });
}
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
// where the pointer touches the level: march its ray onto the surface, within the climber's reach in depth
function toWorld(cx, cy) {
  ndc.set((cx / innerWidth) * 2 - 1, -(cy / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const o = ray.ray.origin, d = ray.ray.direction, at = z => (z - o.z) / d.z, back = rig.z - 0.35;
  let z = rig.z + 0.45, clear = false;
  for (; z > back; z -= 0.02) {
    const t = at(z), f = level.wallAt(o.x + d.x * t, o.y + d.y * t);
    if (f < z) clear = true;
    else if (clear) break; // in front of it a moment ago, behind it now; starting out behind means it's foreground
  }
  const t = at(Math.max(z, back));
  return cursor.set(o.x + d.x * t, o.y + d.y * t);
}
let lastClient = [innerWidth / 2, innerHeight / 2], lastAim = 0;
addEventListener('pointermove', e => { lastClient = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener('pointerdown', e => {
  if (S.mode !== 'play' || S.paused || e.button !== 0 || stickId !== null) return;
  toWorld(e.clientX, e.clientY);
  if (S.role === 'solo') {
    let best = -1, bd = 0.28;
    rig.limbs.forEach((l, i) => { const d = ray.ray.distanceToPoint(l.hand.position); if (d < bd) { bd = d; best = i; } });
    if (best >= 0) S.sel = best;
  }
  grab();
});
function grab() {
  if (!canControl(S.sel)) { sticker(`WAIT · ${playerName(S.owner[S.turn])} · ${LIMBS[S.turn].name}`, '#FFFFFF'); return false; }
  S.dragging = true;
  play('whoosh', { vol: 0.35, rate: rig.limbs[S.sel].arm ? 1.15 : 0.9 });
  const m = { t: 'pick', i: S.sel, x: cursor.x, y: cursor.y };
  if (S.role === 'client') {
    const l = rig.limbs[S.sel];
    l.local = true; l.dragging = true; l.prev = l.grip; l.grip = null; l.target.copy(cursor);
    link.send(m);
  } else input(S.me, m);
  return true;
}
function release() {
  S.dragging = false;
  const m = { t: 'drop', i: S.sel, x: cursor.x, y: cursor.y };
  if (S.role === 'client') {
    const l = rig.limbs[S.sel];
    l.dragging = false; l.prev = null; l.localUntil = performance.now() + 400;
    link.send(m);
  } else input(S.me, m);
}
addEventListener('pointerup', e => { if (S.dragging && e.button === 0 && stickId === null) release(); });

// ---------- joystick: the limb's reach circle under your thumb; push to move the selected limb, let go to grab ----------
const stick = $('#stick'), knob = $('#knob');
const stickV = new THREE.Vector2(), stickFrom = new THREE.Vector2(), stickAt = new THREE.Vector2(), stickRoot = new THREE.Vector2();
let stickId = null;
function stickRead(e) {
  const R = stick.offsetWidth / 2;
  stickV.set((e.clientX - stickAt.x) / R, -(e.clientY - stickAt.y) / R).add(stickFrom);
  if (stickV.length() > 1) stickV.setLength(1);
}
function stickCursor() {
  const l = rig.limbs[S.sel], r = rig.rootOf(l, stickRoot);
  cursor.set(r.x + stickV.x * l.p.max, r.y + stickV.y * l.p.max);
}
// at rest the knob shows where the selected limb already is, so taking hold of it never makes the limb jump
function stickShow() {
  const l = rig.limbs[S.sel];
  if (stickId === null) {
    stickV.subVectors(l.end, rig.rootOf(l, stickRoot)).divideScalar(l.p.max);
    if (stickV.length() > 1) stickV.setLength(1);
  }
  const R = stick.offsetWidth / 2 - knob.offsetWidth / 4;
  knob.style.transform = `translate(${(stickV.x * R).toFixed(1)}px, ${(-stickV.y * R).toFixed(1)}px)`;
  stick.style.setProperty('--c', l.color);
  stick.classList.toggle('off', !canControl(S.sel));
}
stick.addEventListener('pointerdown', e => {
  e.preventDefault();
  e.stopPropagation();
  if (S.mode !== 'play' || S.paused || stickId !== null || S.dragging) return;
  stickFrom.copy(stickV);
  stickAt.set(e.clientX, e.clientY);
  stickRead(e);
  stickCursor();
  if (!grab()) return;
  stickId = e.pointerId;
  stick.setPointerCapture(e.pointerId);
  stick.classList.add('held');
});
stick.addEventListener('pointermove', e => { if (e.pointerId === stickId) stickRead(e); });
const stickEnd = e => {
  if (e.pointerId !== stickId) return;
  stickId = null;
  stick.classList.remove('held');
  if (S.dragging) release();
};
stick.addEventListener('pointerup', stickEnd);
stick.addEventListener('pointercancel', stickEnd);
renderer.domElement.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('wheel', e => { S.zoom = THREE.MathUtils.clamp(S.zoom + e.deltaY * 0.01, 6, 22); }, { passive: true });
addEventListener('keydown', e => {
  if (S.mode !== 'play' || e.target.tagName === 'INPUT') return;
  if (e.code === 'Escape' || e.code === 'KeyP') return setPause(!S.paused);
  if (S.paused) return;
  if (S.role === 'solo') {
    if (e.key >= '1' && e.key <= '4') select(+e.key - 1);
    else if (e.code === 'Space' || e.code === 'Tab') { e.preventDefault(); select(S.sel + (e.shiftKey ? -1 : 1)); }
    else if (e.code === 'KeyQ') S.auto = !S.auto;
    else if (e.code === 'KeyN') { S.cp = (S.cp + 1) % level.checkpoints.length; respawn(); }
  }
  if (e.code === 'KeyR') S.role === 'client' ? link.send({ t: 'respawn' }) : respawn();
});

// authoritative input: the solo player, the host player, or a client's message on the host
function input(from, m) {
  if (S.mode !== 'play') return;
  if (m.t === 'respawn') return respawn();
  const i = m.i;
  if (S.role === 'host' && (i !== S.turn || S.owner[i] !== from)) return;
  if (m.t === 'pick') { rig.pick(i); rig.aim(i, m.x, m.y); }
  else if (m.t === 'aim' && rig.limbs[i].dragging) rig.aim(i, m.x, m.y);
  else if (m.t === 'drop' && rig.limbs[i].dragging) {
    rig.aim(i, m.x, m.y);
    const c = rig.drop(i, level);
    if (!c) play('whoosh', { vol: 0.15, rate: 1.6 });
    else if (S.role === 'host') passTurn();
    else if (S.auto) S.sel = (S.sel + 1) % 4;
  }
  else if (m.t === 'release' && !rig.limbs[i].dragging) { rig.release(i); if (S.role === 'host') passTurn(); }
  else if (m.t === 'pass' && S.role === 'host' && !rig.limbs[i].dragging) passTurn();
}
const passTurn = () => dispatch({ type: 'turn', turn: (S.turn + 1) % 4 });
function act(t) {
  if (S.mode !== 'play' || S.paused || S.dragging || !canControl(S.sel)) return;
  const m = { t, i: S.sel };
  S.role === 'client' ? link.send(m) : input(S.me, m);
}
$('#releaseBtn').onclick = e => { e.currentTarget.blur(); act('release'); };
$('#passBtn').onclick = e => { e.currentTarget.blur(); act('pass'); };

function win() {
  S.won = true;
  chime([60, 64, 67, 72, 76, 79, 84, 88], { step: 0.09, len: 0.3 });
  sticker('TOP OUT!', '#FFE14D', true);
  setTimeout(() => {
    if (!S.won || S.mode !== 'play') return;
    $('#winTime').textContent = $('#time').textContent;
    $('#winFalls').textContent = S.falls;
    $('#winGrabs').textContent = S.grabs;
    $('#again').style.display = S.role === 'client' ? 'none' : '';
    setMode('win');
  }, 1400);
}

function setMode(m) {
  S.mode = m === 'lobby' ? 'title' : m;
  document.body.dataset.mode = m;
  if (m !== 'play') setPause(false);
  if (m === 'title' || m === 'lobby') playTheme();
}

// ---------- screen changes: a wipe covers the swap, the level builds and its shaders compile underneath ----------
const wipe = $('#wipe');
const wait = ms => new Promise(r => setTimeout(r, ms));
const frames = n => Promise.race([wait(150), new Promise(r => { const f = () => (--n <= 0 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); })]);
let busy = Promise.resolve();
function transition(work) {
  const run = async () => {
    wipe.className = 'in';
    await wait(420);
    wipe.className = 'hold';
    try { await work(); } catch (err) { console.error(err); }
    renderer.compile(scene, camera);
    await frames(2);
    wipe.className = 'out';
    await wait(470);
    wipe.className = '';
  };
  return (busy = busy.then(run));
}

function start() {
  initAudio().catch(() => {});
  playClimb();
  play('click', { vol: 0.6 });
  return transition(async () => {
    await loadLevel(S.pick);
    Object.assign(S, { cp: 0, time: 0, falls: 0, grabs: 0, won: false, sel: 0, turn: 0 });
    respawn(true);
    setMode('play');
    if (S.role === 'host') { lobbyUpdate(); link.broadcast({ t: 'start', level: S.levelKey }); }
  });
}

// ---------- pause ----------
function setPause(on) {
  if (on && S.mode !== 'play') return;
  if (on === S.paused) return;
  S.paused = on;
  document.body.toggleAttribute('data-paused', on);
  if (on && S.dragging) release();
  play('click', { vol: 0.35, rate: on ? 0.9 : 1.2 });
}
const sliders = [...document.querySelectorAll('[data-vol]')];
const showVolumes = () => sliders.forEach(s => {
  s.value = s.nextElementSibling.textContent = Math.round(getVolume(s.dataset.vol) * 100);
  s.style.setProperty('--p', s.value + '%');
});
showVolumes();
sliders.forEach(s => {
  s.oninput = () => { setVolume(s.dataset.vol, s.value / 100); showVolumes(); };
  s.onchange = () => { s.blur(); play('click', { vol: 0.5 }); };
});
$('#pauseBtn').onclick = e => { e.currentTarget.blur(); setPause(true); };
$('#resume').onclick = () => setPause(false);
$('#restart').onclick = () => { setPause(false); start(); };
$('#home').onclick = () => { setPause(false); leave(); };
document.addEventListener('visibilitychange', () => { if (document.hidden && S.role === 'solo') setPause(true); });

// ---------- now playing: song name, dancing bars (played part in colour), pause and skip ----------
const waveEl = $('#wave'), pen = waveEl.getContext('2d'), songEl = $('#song'), BARS = 28;
$('#songToggle').onclick = e => { e.currentTarget.blur(); music.toggle(); };
$('#songSkip').onclick = e => { e.currentTarget.blur(); music.skip(); };
let songShown = null, songOn = null;
function drawPlayer() {
  if (songShown !== music.title) {
    songShown = music.title;
    songEl.classList.remove('long');
    songEl.innerHTML = `<span>${esc(songShown)}</span>`;
    if (songEl.firstChild.offsetWidth > songEl.clientWidth && songEl.clientWidth) {
      songEl.classList.add('long');
      songEl.innerHTML = `<span><span>${esc(songShown)}</span><span>${esc(songShown)}</span></span>`;
    }
  }
  if (songOn !== music.playing) {
    songOn = music.playing;
    $('#songToggle').title = songOn ? 'Pause music' : 'Play music';
    $('#songToggle').setAttribute('aria-label', $('#songToggle').title);
    $('#player').classList.toggle('off', !songOn);
  }
  const r = Math.min(devicePixelRatio, 2), w = Math.round(waveEl.clientWidth * r), h = Math.round(waveEl.clientHeight * r);
  if (!w) return;
  if (waveEl.width !== w || waveEl.height !== h) { waveEl.width = w; waveEl.height = h; }
  pen.clearRect(0, 0, w, h);
  const step = w / BARS, done = music.progress * BARS;
  music.bands(BARS).forEach((v, i) => {
    const bh = Math.max(3 * r, v ** 1.5 * h);
    pen.fillStyle = i < done ? '#FF4D6D' : '#121212';
    pen.fillRect(Math.round(i * step), Math.round((h - bh) / 2), Math.ceil(step * 0.6), Math.round(bh));
  });
}

// ---------- title / level select ----------
const levelsEl = $('#levels');
for (const season of [0, 1]) {
  const title = `SEASON ${season}`, group = document.createElement('div'), row = document.createElement('div');
  group.className = 'group';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', title);
  group.innerHTML = `<h2>${title}</h2>`;
  row.className = 'levels';
  for (const [key, L] of Object.entries(LEVELS)) {
    if ((L.season ?? 0) !== season) continue;
    const b = document.createElement('button');
    b.className = 'lvl';
    b.dataset.key = key;
    b.textContent = L.name;
    b.style.setProperty('--c', L.color);
    b.onclick = () => { play('click', { vol: 0.4 }); pickLevel(key); };
    row.append(b);
  }
  group.append(row);
  levelsEl.append(group);
}
function pickLevel(key, show = true) {
  const changed = S.pick !== key;
  S.pick = key;
  try { localStorage.setItem('level', key); } catch {}
  levelsEl.querySelectorAll('.lvl').forEach(b => b.classList.toggle('on', b.dataset.key === key));
  LEVELS[key].load();
  if (changed && show && S.mode === 'title') refreshTitle();
}
// one queued title swap is enough: it shows whatever is picked when it runs
let titleQueued = false;
function refreshTitle() {
  if (titleQueued) return;
  titleQueued = true;
  transition(() => { titleQueued = false; return showTitle(); });
}

// the title plays on the picked level: a lock-off near the top, one hand reaching high, one leg flagged out
const titleOn = () => S.mode === 'title' && S.levelKey === S.pick;
async function showTitle() {
  await loadLevel(S.pick);
  if (S.mode !== 'title') return;
  level.reset();
  const cp = level.title ?? level.checkpoints.at(-1);
  rig.reset(level, { ...cp, grips: cp.grips.map((g, i) => (i === 3 ? null : g)) });
  rig.pick(1);
  rig.pick(3);
  S.sel = 1;
  focus.set(rig.pos.x, rig.pos.y, rig.z - 0.4);
}
function titleTick(dt, t) {
  const sh = rig.rootOf(rig.limbs[1], tmpV);
  rig.aim(1, sh.x + 0.4 + Math.sin(t * 0.8) * 0.08, sh.y + 0.8 + Math.sin(t * 1.3) * 0.06);
  const hip = rig.rootOf(rig.limbs[3], tmpV);
  rig.aim(3, hip.x - 0.8, hip.y - 0.35 + Math.sin(t * 0.8 + 1) * 0.08);
  acc += dt;
  while (acc >= STEP) { rig.step(STEP, level); acc -= STEP; }
  for (const q of rig.limbs) q.stamina = 1;
}
$('#play').onclick = () => { S.role = 'solo'; start(); };
$('#again').onclick = () => start();
$('#menu').onclick = () => leave();

// ---------- multiplayer ----------
let link = null, attempt = 0; // a newer attempt, or leaving, makes a room still on its way unwanted
const snaps = [];
let clockOff = null, lastSnapAt = 0, lastSent = 0;

function lobbyUpdate() {
  S.owner = LIMBS.map((_, i) => S.players[i % S.players.length]);
  link?.broadcast({ t: 'lobby', players: S.players, owner: S.owner, names: S.names, level: S.pick, on: S.mode !== 'title' });
  renderLobby();
}
function renderLobby() {
  $('#players').innerHTML = S.players.map((p, n) => `<li><span>${esc(playerName(p))}<em>${[n === 0 && 'HOST', p === S.me && 'YOU'].filter(Boolean).join(' · ')}</em></span><small>${
    LIMBS.map((l, i) => S.owner[i] === p ? `<i style="--c:${l.color}" title="${l.name}"></i>` : '').join('')}</small></li>`).join('');
  $('#start').style.display = S.role === 'host' ? '' : 'none';
  $('#join').style.display = S.role === 'client' && !link && !S.joining ? '' : 'none';
  for (const id of ['#linkRow', '#codeRow']) $(id).style.display = S.role === 'host' ? '' : 'none';
  $('#lobbyTitle').textContent = `PLAY WITH FRIENDS · ${LEVELS[S.pick]?.name ?? ''}`;
}

$('#friends').onclick = () => {
  if (!net.available()) return sticker('ONLINE PLAY IS ON PATCH.GG', '#FFFFFF', true);
  initAudio().catch(() => {});
  openRoom();
};
async function openRoom(code) {
  setMode('lobby');
  $('#lobbyMsg').textContent = 'OPENING ROOM…';
  S.role = 'host'; S.me = 'host'; S.players = ['host']; S.names = { host: myName() };
  document.body.dataset.net = '1';
  lobbyUpdate();
  const go = ++attempt;
  try {
    const l = await net.host({
      code,
      name: myName() || undefined,
      onJoin: id => {
        S.players.push(id);
        play('click', { vol: 0.5, rate: 1.2 });
        lobbyUpdate();
      },
      onLeave: id => {
        sticker(`${playerName(id)} LEFT`, '#FF4D6D');
        S.players = S.players.filter(p => p !== id);
        delete S.names[id];
        lobbyUpdate();
        for (const l of rig.limbs) if (l.dragging) rig.drop(l.i, level);
      },
      onMsg: (id, m) => {
        if (m.t !== 'name') return input(id, m);
        const first = !(id in S.names);
        S.names[id] = cleanName(m.name);
        if (first) sticker(`${playerName(id)} JOINED`, '#B8F28C');
        lobbyUpdate();
        if (S.mode !== 'title' && 'at' in m && m.at !== S.levelKey) link.send(id, { t: 'start', level: S.levelKey });
      },
      onClose: why => leave(why === 'joined_again' ? 'YOUR ROOM IS OPEN IN ANOTHER TAB' : 'THE ROOM HAS CLOSED'),
    });
    if (go !== attempt) return l.close();
    link = l;
    S.players = [S.me = link.id];
    if (!myName()) nick.value = cleanName(link.name);
    S.names = { [link.id]: myName() };
    $('#code').textContent = link.code;
    sessionStorage.setItem('hosted', link.code);
    $('#lobbyMsg').textContent = 'INVITE UP TO 3 FRIENDS · START WHEN EVERYONE IS IN';
    link.begin();
    lobbyUpdate();
  } catch (err) {
    if (go !== attempt) return;
    if (code) { sessionStorage.removeItem('hosted'); return leave(); }
    $('#lobbyMsg').textContent = 'COULD NOT OPEN ROOM: ' + err.message;
  }
}
$('#invite').onclick = async e => {
  e.currentTarget.blur();
  const r = await link?.invite().catch(() => null);
  $('#lobbyMsg').textContent = r?.copied ? 'INVITE LINK COPIED · SEND IT TO YOUR FRIENDS' : r?.link ? `SEND THIS LINK: ${r.link}` : `FRIENDS CAN JOIN WITH ROOM CODE ${link?.code ?? ''}`;
};
$('#start').onclick = () => { if (link) start(); };
$('#leave').onclick = () => leave();

function leave(msg) {
  const l = link;
  link = null;
  attempt++;
  l?.close();
  awaySince = 0;
  synced = false;
  S.role = 'solo'; S.players = []; S.names = {}; S.won = false; S.dragging = false;
  for (const q of rig.limbs) q.local = false;
  delete document.body.dataset.net;
  delete document.body.dataset.role;
  history.replaceState(null, '', location.pathname);
  const back = S.mode !== 'title';
  setMode('title');
  if (msg) sticker(msg, '#FF4D6D', true);
  if (back) transition(showTitle);
}

function joinRoom(room) {
  setMode('lobby');
  S.role = 'client';
  document.body.dataset.net = '1';
  document.body.dataset.role = 'client';
  S.joining = false;
  renderLobby();
  $('#lobbyMsg').textContent = 'YOUR FRIENDS ARE WAITING · TYPE YOUR NAME AND JOIN';
  $('#join').onclick = () => connect(room);
  nick.focus();
  nick.select();
}
const JOIN_ERRORS = {
  room_full: 'THE ROOM IS FULL',
  room_not_found: 'NO OPEN ROOM HERE · CHECK THE CODE OR ASK FOR A NEW LINK',
  bad_code: 'THERE IS NO ROOM WITH THIS CODE',
  room_needs_update: 'THE GAME WAS UPDATED · RELOAD THE PAGE, AND ASK YOUR FRIEND TO RELOAD TOO',
  same_player: 'THIS IS YOUR OWN ROOM · TO PLAY AS TWO, USE ANOTHER ACCOUNT OR A PRIVATE WINDOW',
};
$('#codeRow').onsubmit = e => {
  e.preventDefault();
  const code = $('#codeIn').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== 6) return void ($('#lobbyMsg').textContent = 'A ROOM CODE HAS 6 LETTERS AND NUMBERS');
  if (code === link?.code) return void ($('#lobbyMsg').textContent = JOIN_ERRORS.same_player);
  const l = link;
  link = null;
  l?.close();
  sessionStorage.removeItem('hosted');
  joinRoom(code);
  connect(code);
};
async function connect(room) {
  initAudio().catch(() => {});
  S.joining = true;
  renderLobby();
  $('#lobbyMsg').textContent = 'JOINING YOUR FRIENDS…';
  S.players = [];
  const go = ++attempt;
  try {
    const l = await net.join(room, {
      name: myName() || undefined,
      hello: () => { snaps.length = 0; return { t: 'name', name: myName(), at: synced ? S.levelKey : null }; },
      onMsg: m => {
        if (m.t === 's') return onSnap(m);
        if (m.t === 'ev') return synced && react(m.e);
        if (m.t === 'bye') return leave('HOST LEFT');
        if (m.t === 'lobby') {
          Object.assign(S, { players: m.players, owner: m.owner, names: m.names ?? {} });
          if (S.mode !== 'title' && !m.on) { synced = false; snaps.length = 0; setMode('lobby'); transition(showTitle); } // the host is back in the lobby
          if (S.mode === 'title') pickLevel(m.level);
          renderLobby();
          $('#lobbyMsg').textContent = `WAITING FOR ${playerName(S.players[0])} TO START`;
        }
        if (m.t === 'start') clientStart(m.level);
      },
      onClose: why => leave(why === 'joined_again' ? 'YOU JOINED IN ANOTHER TAB' : 'THE ROOM HAS CLOSED'),
    });
    if (go !== attempt) return l.close();
    link = l;
    S.me = link.id;
    if (!myName()) { nick.value = cleanName(link.name); link.send({ t: 'name', name: myName() }); }
    renderLobby();
    setTimeout(() => { if (go === attempt && !S.players.length) $('#lobbyMsg').textContent = "THE HOST IS AWAY · YOU'LL GET IN AS SOON AS THEY'RE BACK"; }, 3000);
  } catch (err) {
    if (go !== attempt) return;
    S.joining = false;
    renderLobby();
    $('#lobbyMsg').textContent = JOIN_ERRORS[err.code] ?? 'COULD NOT JOIN: ' + err.message;
  }
}
let awaySince = 0;
let synced = false; // a client in the host's level; until it has loaded, the host's news is about holds it doesn't have
function clientStart(key) {
  synced = false;
  initAudio().catch(() => {});
  playClimb();
  pickLevel(key, false);
  return transition(async () => {
    await loadLevel(key);
    level.reset();
    snaps.length = 0;
    S.won = false;
    setMode('play');
    lastSnapAt = performance.now();
    synced = true;
  });
}

// host → clients: compact state at 20 Hz; clients render ~100 ms in the past, interpolating between two snapshots
function sendSnap(now) {
  if (now - lastSent < 50 || !link?.size) return;
  lastSent = now;
  link.broadcast({ t: 's', at: now, lt: +level.time.toFixed(3), r: rig.snapshot(), g: [S.turn, S.cp, S.falls, S.grabs, +S.time.toFixed(2), S.won ? 1 : 0], x: level.holds.filter(h => !h.alive).map(h => h.id) });
}
function onSnap(m) {
  if (!synced) return;
  if (!snaps.length) for (const id of m.x) { const h = level.holds[id]; h.alive = false; h.timer = -1; if (h.mesh) h.mesh.visible = false; } // broken before we came
  const now = performance.now();
  const off = m.at - now;
  clockOff = clockOff === null || off > clockOff ? off : clockOff + (off - clockOff) * 0.02;
  snaps.push(m);
  if (snaps.length > 30) snaps.shift();
  lastSnapAt = now;
  const [turn, cp, falls, grabs, time] = m.g;
  if (turn !== S.turn && !S.dragging) S.sel = turn;
  Object.assign(S, { turn, cp, falls, grabs, time });
}
const pv = new THREE.Vector2();
function clientFrame(dt, now) {
  if (S.dragging) {
    rig.limbs[S.sel].target.copy(cursor);
    if (now - lastAim > 33) { lastAim = now; link.send({ t: 'aim', i: S.sel, x: cursor.x, y: cursor.y }); }
  }
  if (snaps.length >= 2) {
    const t = now + clockOff - 100;
    let i = snaps.length - 2;
    while (i > 0 && snaps[i].at > t) i--;
    const a = snaps[i], b = snaps[i + 1], span = Math.max(1, b.at - a.at);
    const k = THREE.MathUtils.clamp((t - a.at) / span, 0, 1.5);
    level.applyTime(a.lt + (b.lt - a.lt) * k);
    rig.applySnapshot(a.r, b.r, k, level);
    rig.vel.set((b.r[0] - a.r[0]) * 1000 / span, (b.r[1] - a.r[1]) * 1000 / span);
  }
  // prediction: our own dragged limb follows the cursor right away; the host's result takes over after the drop
  for (const q of rig.limbs) {
    if (!q.local) continue;
    if (!q.dragging && now > q.localUntil) { q.local = false; continue; }
    if (q.grip) continue;
    const r = rig.rootOf(q);
    pv.subVectors(q.target, r);
    if (pv.length() > q.p.max * 0.98) pv.setLength(q.p.max * 0.98);
    q.end.lerp(pv.add(r), Math.min(1, dt * 22));
  }
  const quiet = now - lastSnapAt > 3000;
  if (quiet && !awaySince) { awaySince = now; sticker('WAITING FOR THE HOST…', '#FFE14D', true); }
  if (!quiet) awaySince = 0;
  if (awaySince && now - awaySince > 60000) leave('HOST LEFT');
}

// ---------- loop ----------
function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  post.setSize(innerWidth, innerHeight);
}
addEventListener('resize', resize);
resize();

let last = performance.now(), elapsed = 0, acc = 0;
const STEP = 1 / 240;
const tmpV = new THREE.Vector2();
function frame() { requestAnimationFrame(frame); tick(); }
function tick() {
  const now = performance.now();
  const dt = Math.min((now - last) / 1000, 1 / 20);
  last = now;
  const playing = S.mode === 'play' || S.mode === 'win';
  const frozen = S.paused && S.role === 'solo';
  const da = frozen ? 0 : dt;
  const t = (elapsed += da);

  if (playing) stickId !== null ? stickCursor() : toWorld(...lastClient);
  if (playing && S.role === 'client') { clientFrame(dt, now); S.hitstop = 0; }
  else if (playing && !frozen) {
    if (S.dragging) input(S.me, { t: 'aim', i: S.sel, x: cursor.x, y: cursor.y });
    if (S.hitstop > 0) S.hitstop -= dt;
    else {
      acc += dt;
      while (acc >= STEP) { rig.step(STEP, level); level.tick(STEP, true, rig); acc -= STEP; }
    }
    if (!S.won) S.time += dt;
    if (rig.gripCount === 0 && rig.pos.y > 1.05) {
      S.fallFrom = Math.max(S.fallFrom ?? rig.pos.y, rig.pos.y);
      if (!S.falling && rig.vel.y < -7) { S.falling = true; play('fall', { vol: 0.7 }); }
    } else if (rig.gripCount > 0) { S.fallFrom = null; S.falling = false; }
    if (S.respawnAt && now > S.respawnAt) respawn();
    if (S.role === 'host') sendSnap(now);
  } else if (!playing) {
    if (titleOn()) titleTick(dt, t);
    level.tick(dt, true, null);
  }

  if (S.mode === 'play') {
    const sec = sectionAt(rig.pos.y);
    if (sec > S.section) {
      if (S.section >= 0) sticker(`${String(sec + 1).padStart(2, '0')} — ${level.sections[sec].name}`, '#FFFFFF', true);
      S.section = sec;
    }
  }
  level.animate(da, playing ? rig : null);
  rig.group.visible = playing || titleOn();
  rig.render(da, level, S.sel, t);
  updateFx(da);

  // selection widgets
  const l = rig.limbs[S.sel];
  const root = rig.rootOf(l, tmpV);
  reach.visible = reticle.visible = playing && !S.paused && canControl(S.sel);
  reach.material.color.set(l.color);
  reach.position.set(root.x, root.y, rig.z - 0.05);
  reach.scale.setScalar(l.p.max);
  if (stickId === null) ray.ray.at((rig.z + 0.13 - ray.ray.origin.z) / ray.ray.direction.z, reticle.position); // right under the pointer
  else reticle.position.set(l.target.x, l.target.y, rig.z + 0.13);
  const cand = S.dragging ? rig.candidate(S.sel, level) : null;
  snapOuter.visible = snapInner.visible = !!cand && playing;
  if (cand) {
    const s = 0.11 + Math.sin(t * 18) * 0.015;
    snapOuter.position.set(cand.x, cand.y + 0.03, cand.z + 0.12);
    snapInner.position.copy(snapOuter.position).z += 0.001;
    snapOuter.scale.setScalar(s); snapInner.scale.setScalar(s);
    if (S.lastCand !== cand.hold.id) play('click', { vol: 0.12, rate: 2.2, jitter: 0.02 });
  }
  S.lastCand = cand ? cand.hold.id : null;

  // camera
  if (!playing) {
    const wide = camera.aspect > 1;
    const k = Math.min(1, dt * 2);
    focus.x += (rig.pos.x - (wide ? 1.5 : 0) - focus.x) * k;
    focus.y += (rig.pos.y + (wide ? 0.2 : -0.3) - focus.y) * k;
    focus.z += (rig.z - 0.4 - focus.z) * k;
    camera.position.set(focus.x + 2 + Math.sin(t * 0.13) * 1.2, focus.y - 1.4 + Math.sin(t * 0.09) * 0.4, (wide ? 7 : 11) + focus.z);
  } else {
    const fx2 = rig.pos.x + (S.dragging ? (l.target.x - rig.pos.x) * 0.25 : 0);
    const fy = rig.pos.y + 0.3 + (S.dragging ? (l.target.y - rig.pos.y) * 0.25 : 0);
    const [bx1, bx2] = level.bounds;
    focus.x += (THREE.MathUtils.clamp(fx2, bx1 + 0.5, bx2 - 0.5) - focus.x) * Math.min(1, dt * 3.5);
    focus.y += (fy - focus.y) * Math.min(1, dt * (rig.gripCount ? 3.5 : 7));
    focus.z += (rig.z - 0.4 - focus.z) * Math.min(1, dt * 3);
    camera.position.set(focus.x + 1.4, focus.y + 0.7, S.zoom + 0.5 + focus.z);
  }
  S.shake *= Math.exp(-dt * 14);
  camera.position.x += (Math.random() - 0.5) * S.shake;
  camera.position.y += (Math.random() - 0.5) * S.shake;
  camera.lookAt(focus.x, focus.y, 0.4 + focus.z);
  if (window.camOverride) { const c = window.camOverride; camera.position.set(...c.p); camera.lookAt(...c.t); }
  const so = level.sunOffset ?? [-6, 10, 12];
  sun.position.set(focus.x + so[0], focus.y + so[1], so[2]);
  sun.target.position.set(focus.x, focus.y, 0);

  reticle.lookAt(camera.position); reach.lookAt(camera.position);
  snapOuter.quaternion.copy(camera.quaternion); snapInner.quaternion.copy(camera.quaternion);
  snapOuter.rotateZ(Math.PI / 4); snapInner.rotateZ(Math.PI / 4);

  // stamina bars: only while a limb is working
  rig.limbs.forEach((q, i) => {
    const b = bars[i], st = q.stamina, hurt = q.grip && q.drain >= 0.05;
    const want = playing && q.grip && (st < 0.97 || hurt) ? 1 : 0;
    b.show += (want - b.show) * Math.min(1, dt * 10);
    b.lag = st > b.lag ? st : b.lag + (st - b.lag) * Math.min(1, dt * 1.5);
    b.g.visible = b.show > 0.02;
    if (!b.g.visible) return;
    const jit = hurt ? 0.004 + 0.02 * (1 - st) ** 2 : 0;
    b.g.position.set(q.end.x + (Math.random() - 0.5) * jit, q.end.y + (q.arm ? 0.24 : -0.2) + (Math.random() - 0.5) * jit, (q.grip?.z ?? rig.z) + 0.25);
    b.g.quaternion.copy(camera.quaternion);
    b.g.scale.setScalar(b.show * (1 + (st < 0.25 && hurt ? Math.sin(t * 30) * 0.1 : 0) + (st <= 0 ? 0.15 : 0)));
    b.fill.scale.x = BAR * Math.max(0.001, st);
    b.ghost.scale.x = BAR * Math.max(0.001, b.lag);
    b.glow.material.opacity = hurt && st < 0.35 ? 0.35 + 0.35 * Math.sin(t * (st <= 0 ? 40 : 14)) : 0;
    const c = b.fill.material.color.copy(b.base);
    if (st < 0.6) c.lerp(_amber, smooth01((0.6 - st) / 0.3));
    if (st < 0.3) c.lerp(_pink, smooth01((0.3 - st) / 0.2));
    if (st <= 0 && Math.sin(t * 40) > 0) c.set('#FFFFFF');
    // sweat flies off a struggling hand or foot
    const ez = (q.grip?.z ?? rig.z) + 0.12;
    if (hurt && st < 0.65 && (b.drip -= dt * (3 + 12 * q.drain) * (1.3 - st)) < 0) { b.drip = 1; sweat(q.end.x, q.end.y + (q.arm ? 0.05 : 0.02), ez); }
    // effort marks flicker round a hand or foot that is about to give
    if (hurt && st < 0.4 && (b.mark -= dt) < 0) { b.mark = st <= 0 ? 0.07 : 0.14; effort(q.end.x, q.end.y, ez); }
    if (st < 0.6) b.low = true;
    if (b.low && st >= 0.999) { b.low = false; pop(b.g.position.x, b.g.position.y, b.g.position.z, q.color); }
  });

  if (playing) { updateHud(); updateTags(); stickShow(); }
  if (!document.hidden) { drawPlayer(); post.render(scene, camera); }
}

// ---------- boot: everything loads behind the loading card, then it lifts away ----------
const TIPS = ['DRAG A HAND OR FOOT ONTO A HOLD TO GRAB IT', 'EVERY LIMB HAS STAMINA · REST ON GOOD HOLDS', 'TWO HANDS AND A FOOT BEAT ONE TIRED HAND', 'PRESS R TO GO BACK TO THE LAST CHECKPOINT', 'ESC PAUSES THE CLIMB'];
$('#bootTip').textContent = 'TIP · ' + TIPS[Math.floor(Math.random() * TIPS.length)];
let bootShown = 0, bootTarget = 0;
const bootStep = (p, msg) => { bootTarget = Math.max(bootTarget, p); if (msg) $('#bootMsg').textContent = msg; };
(function bootAnim() {
  if (!$('#bootBar')) return;
  bootShown += (bootTarget - bootShown) * 0.14;
  $('#bootBar').style.width = (bootShown * 100).toFixed(1) + '%';
  $('#bootPct').textContent = Math.round(bootShown * 100) + '%';
  if (!document.body.classList.contains('ready')) requestAnimationFrame(bootAnim);
})();
let soundsIn = 0;
const sounds = prefetchAudio(() => bootStep(0.1 + 0.3 * (++soundsIn / audioFiles)));
bootStep(0.08, 'LACING UP');
await document.fonts.load('40px "Archivo Black"').catch(() => {});
pickLevel(S.pick, false);
bootStep(0.45, `BUILDING THE ${LEVELS[S.pick].name}`);
await loadLevel(S.pick);
setMode('title');
await showTitle();
bootStep(0.8, 'CHALKING UP');
frame();
renderer.compile(scene, camera);
await frames(3);
await Promise.race([sounds, wait(4000)]);
bootStep(1, 'READY');
await wait(350);
document.body.classList.add('ready');
$('#boot').classList.add('done');
setTimeout(() => $('#boot').remove(), 900);
setTimeout(() => Object.values(LEVELS).forEach(L => L.load()), 1500);
const room = await net.launchRoom().catch(() => null);
if (room) room === sessionStorage.getItem('hosted') ? openRoom(room) : joinRoom(room);
// hidden tabs get no rAF, but the host simulates for everyone: a worker clock keeps it going
const bg = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 50)'])));
bg.onmessage = () => { if (document.hidden && S.role === 'host' && S.mode === 'play') tick(); };

window.game = { rig, camera, scene, get level() { return level; }, S, respawn, loadLevel };
if (location.search.includes('bot')) import('./bot.js');
if (location.search.includes('inspect')) import('./inspect.js');
