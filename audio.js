const BANKS = { metal: 6, stone: 6, wood: 3, plastic: 3, slap: 4, whoosh: 6, crumble: 3, thud: 2, fall: 1, click: 1 };

let ctx, master;
const buffers = {};

export async function initAudio() {
  if (ctx) return ctx.resume();
  ctx = new AudioContext();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -10;
  comp.ratio.value = 6;
  master = ctx.createGain();
  master.gain.value = 0.9;
  master.connect(comp).connect(ctx.destination);
  await Promise.all(Object.entries(BANKS).flatMap(([name, n]) =>
    Array.from({ length: n }, async (_, i) => {
      const res = await fetch(`./sfx/${name}${i}.mp3`);
      (buffers[name] ??= [])[i] = await ctx.decodeAudioData(await res.arrayBuffer());
    })));
}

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
  src.connect(g).connect(p).connect(master);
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
  o.connect(g).connect(master); o.start(t); o.stop(t + a + d + 0.05);
}

// church bell: inharmonic partials (hum, prime, tierce, quint, nominal...)
export function bell(midi = 48, vol = 0.3) {
  if (!ctx) return;
  for (const [r, a, d] of [[0.5, 0.7, 6], [1, 1, 4.5], [1.19, 0.55, 3.5], [1.5, 0.35, 3], [2, 0.5, 2.4], [2.52, 0.2, 1.6], [3, 0.18, 1.2], [4.07, 0.1, 0.8]])
    tone(hz(midi) * r, 'sine', vol * a * 0.5, 0.004, d);
}

// wind gust: band-passed noise swelling in and out
let noiseBuf;
export function gust(len = 2.5, vol = 0.25) {
  if (!ctx) return;
  noiseBuf ??= (() => { const b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return b; })();
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), t = ctx.currentTime;
  s.buffer = noiseBuf; s.loop = true;
  f.type = 'bandpass'; f.Q.value = 0.8;
  f.frequency.setValueAtTime(300, t); f.frequency.linearRampToValueAtTime(900, t + len * 0.5); f.frequency.linearRampToValueAtTime(350, t + len);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + len * 0.4); g.gain.linearRampToValueAtTime(0, t + len);
  s.connect(f).connect(g).connect(master); s.start(t); s.stop(t + len + 0.05);
}

export function tweet(vol = 0.06) {
  if (!ctx) return;
  const n = 2 + Math.floor(Math.random() * 3), f = 2400 + Math.random() * 1600;
  for (let i = 0; i < n; i++) tone(f * (1 + Math.random() * 0.2), 'sine', vol, 0.005, 0.07, i * 0.11, 1.5);
}

export function hoot(vol = 0.12) {
  if (!ctx) return;
  tone(380, 'sine', vol, 0.04, 0.25, 0, 0.9);
  tone(360, 'sine', vol * 0.8, 0.05, 0.45, 0.45, 0.88);
}
