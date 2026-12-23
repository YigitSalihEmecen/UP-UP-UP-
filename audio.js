const BANKS = { metal: 6, stone: 6, wood: 3, plastic: 3, slap: 4, whoosh: 6, crumble: 3, thud: 2, fall: 1, click: 1 };

let ctx, master, sfx, amb, mus;
const buffers = {};
const files = Object.entries(BANKS).flatMap(([name, n]) => Array.from({ length: n }, (_, i) => [name, i]));
const raw = {};
const fetchOne = (name, i) => (raw[name + i] ??= fetch(`./sfx/${name}${i}.mp3`).then(r => r.arrayBuffer()));

// fetch the samples while the game boots; decoding waits for the first click
export const prefetchAudio = onEach => Promise.all(files.map(([name, i]) => fetchOne(name, i).then(() => onEach?.(), () => onEach?.())));
export const audioFiles = files.length;

// the player's mix: master, effects (foley samples), ambience (wind, birds, bells, traffic), music
const BASE = { master: 0.9, sfx: 0.7, amb: 1, music: 0.5 };
const vol = { master: 1, sfx: 1, amb: 1, music: 1 };
const silent = /inspect|mute/.test(location.search);
try { Object.assign(vol, JSON.parse(localStorage.getItem('vol')) ?? {}); } catch {}
const gains = () => [['master', master], ['sfx', sfx], ['amb', amb], ['music', mus]];
export const getVolume = k => vol[k];
export function setVolume(k, v) {
  vol[k] = v;
  try { localStorage.setItem('vol', JSON.stringify(vol)); } catch {}
  if (ctx) for (const [n, g] of gains()) g.gain.setTargetAtTime(BASE[n] * vol[n], ctx.currentTime, 0.02);
}

export async function initAudio() {
  if (ctx) return ctx.resume();
  ctx = new AudioContext();
  ctx.resume().catch(() => {});
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -10;
  comp.ratio.value = 6;
  master = ctx.createGain();
  sfx = ctx.createGain();
  amb = ctx.createGain();
  mus = ctx.createGain();
  for (const [n, g] of gains()) g.gain.value = BASE[n] * vol[n];
  if (silent) master.gain.value = 0;
  sfx.connect(master);
  amb.connect(master);
  mus.connect(master);
  // tapped ahead of the volume sliders, so the bars dance even when the music is turned down
  const src = ctx.createMediaElementSource(song);
  eq = ctx.createAnalyser();
  eq.fftSize = 1024; eq.smoothingTimeConstant = 0.78;
  wave = new Uint8Array(eq.frequencyBinCount);
  src.connect(eq);
  src.connect(mus);
  master.connect(comp).connect(ctx.destination);
  await Promise.all(files.map(async ([name, i]) => {
    (buffers[name] ??= [])[i] = await ctx.decodeAudioData(await fetchOne(name, i));
  }));
}

// music: a shuffled bag of songs, dealt afresh every time the game opens; streamed, never prefetched
const SONGS = {
  noir: 'Noir', orchestra: 'Orchestra', rush: 'Rush', cute: 'Cute', moonwalk: 'Moonwalk', tram: 'Tram', woc: 'Woc',
  freerun: 'Freerun', journey: 'Journey Starts', sweet: 'Just Something Sweet', mellow: 'Mellow', mayistim: 'Mayıştım',
  river: 'Take a Sip From the River That Flows Between Dead and Alive',
};
const song = new Audio();
song.preload = 'none';
song.muted = silent;
let bag = [], track = null, scene = null, held = false, eq = null, wave = null;
try { track = localStorage.getItem('song'); } catch {}
function next() {
  if (!bag.length) {
    bag = Object.keys(SONGS);
    for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
    if (bag.at(-1) === track) bag.unshift(bag.pop());
  }
  track = bag.pop();
  try { localStorage.setItem('song', track); } catch {}
  song.src = `./music/${track}.mp3`;
  wake();
}
song.onended = next;
// browsers only let sound start from a click, tap or key: try right away, and again on every one until it plays
function wake() {
  if (!scene || document.hidden) return;
  initAudio().catch(() => {});
  if (song.paused && !held) song.play().catch(() => {});
}
function enter(s) {
  if (scene === s) return wake();
  scene = s;
  next();
}
export const playTheme = () => enter('title');
export const playClimb = () => enter('climb');
document.addEventListener('visibilitychange', () => document.hidden ? song.pause() : wake());
for (const e of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) addEventListener(e, ev => {
  if (ev.target.closest?.('#player')) return; // its own buttons start and stop the song themselves
  if ((song.paused && !held) || ctx?.state !== 'running') wake();
}, true);

// what the now-playing box shows and does
export const music = {
  get title() { return SONGS[track] ?? ''; },
  get playing() { return !song.paused; },
  get progress() { return song.duration ? song.currentTime / song.duration : 0; },
  toggle() { held = !song.paused; held ? song.pause() : wake(); },
  skip() { held = false; next(); },
  // loudness of n bands, low to high, 0..1
  bands(n) {
    if (!eq) return new Array(n).fill(0);
    eq.getByteFrequencyData(wave);
    return Array.from({ length: n }, (_, i) => {
      const a = Math.floor(2 * 90 ** (i / n)), b = Math.max(a + 1, Math.floor(2 * 90 ** ((i + 1) / n)));
      let m = 0;
      for (let k = a; k < b; k++) m = Math.max(m, wave[k]);
      return m / 255;
    });
  },
};

export const audioOut = () => ctx ? { ctx, master: amb } : null;

const last = {};
export function play(bank, { vol = 1, rate = 1, jitter = 0.08, pan = 0, delay = 0 } = {}) {
  const list = buffers[bank];
  if (!ctx || !list?.length) return;
  let i = Math.floor(Math.random() * list.length);
  if (list.length > 1 && i === last[bank]) i = (i + 1) % list.length;
  last[bank] = i;
  const src = ctx.createBufferSource();
  src.buffer = list[i];
  src.playbackRate.value = rate * (1 + (Math.random() * 2 - 1) * jitter);
  const g = ctx.createGain();
  g.gain.value = vol;
  const p = ctx.createStereoPanner();
  p.pan.value = Math.max(-1, Math.min(1, pan));
  src.connect(g).connect(p).connect(sfx);
  src.start(ctx.currentTime + delay);
}

export function chime(notes, { type = 'square', step = 0.07, len = 0.18, vol = 0.12 } = {}) {
  if (!ctx) return;
  notes.forEach((midi, i) => {
    const t = ctx.currentTime + i * step;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = 440 * 2 ** ((midi - 69) / 12);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + len + 0.02);
  });
}

const hz = m => 440 * 2 ** ((m - 69) / 12);
function tone(f, type, vol, a, d, t0 = 0, slide = 0) {
  const t = ctx.currentTime + t0, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(f * slide, t + d);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + a); g.gain.exponentialRampToValueAtTime(0.0005, t + a + d);
  o.connect(g).connect(amb); o.start(t); o.stop(t + a + d + 0.05);
}

export function honk(vol = 0.06) {
  if (!ctx) return;
  const f = 360 + Math.random() * 140, beeps = Math.random() < 0.5 ? [[0, 0.32]] : [[0, 0.1], [0.16, 0.14]];
  for (const [t0, d] of beeps) { tone(f, 'sawtooth', vol, 0.01, d, t0); tone(f * 1.26, 'square', vol * 0.5, 0.01, d, t0); }
}

// church bell: inharmonic partials (hum, prime, tierce, quint, nominal...)
export function bell(midi = 48, vol = 0.3) {
  if (!ctx) return;
  for (const [r, a, d] of [[0.5, 0.7, 6], [1, 1, 4.5], [1.19, 0.55, 3.5], [1.5, 0.35, 3], [2, 0.5, 2.4], [2.52, 0.2, 1.6], [3, 0.18, 1.2], [4.07, 0.1, 0.8]])
    tone(hz(midi) * r, 'sine', vol * a * 0.5, 0.004, d);
}

export function tweet(vol = 0.06) {
  if (!ctx) return;
  const n = 2 + Math.floor(Math.random() * 3), f = 2400 + Math.random() * 1600;
  for (let i = 0; i < n; i++) tone(f * (1 + Math.random() * 0.2), 'sine', vol, 0.005, 0.07, i * 0.11, 1.5);
}

export function chitter(vol = 0.05) {
  if (!ctx) return;
  const n = 5 + Math.floor(Math.random() * 4), f = 1900 + Math.random() * 500;
  for (let i = 0; i < n; i++) tone(f * (1 + (i % 2) * 0.25), 'square', vol, 0.003, 0.035, i * 0.055, 0.8);
}

export function hoot(vol = 0.12) {
  if (!ctx) return;
  tone(380, 'sine', vol, 0.04, 0.25, 0, 0.9);
  tone(360, 'sine', vol * 0.8, 0.05, 0.45, 0.45, 0.88);
}
