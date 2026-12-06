// Procedural wind, synthesised from nothing but random numbers and filters.
//   body     pink noise through a moving low-pass: the broad "whoosh"
//   rumble   brown noise, very low: pressure on the ears in a strong gust
//   howl     two narrow resonant band-passes on white noise, gliding with the gust: air whistling past branches
//   rustle   granular leaf clatter, one stream per ear, brighter and denser as the wind picks up
// update() is called every frame with the level's gust (0..1) and how exposed the climber is (0..1).

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// crossfade the tail into the head so the buffer loops without a click
function seamless(d, fade) {
  const n = d.length - fade;
  for (let i = 0; i < fade; i++) { const k = i / fade; d[i] = d[i] * k + d[n + i] * (1 - k); }
  return d.subarray(0, n);
}

function buffer(ctx, sec, fill) {
  const sr = ctx.sampleRate, fade = Math.floor(sr * 0.25), raw = new Float32Array(Math.floor(sr * sec) + fade);
  fill(raw, sr);
  const data = seamless(raw, fade);
  let peak = 0;
  for (const v of data) peak = Math.max(peak, Math.abs(v));
  const b = ctx.createBuffer(1, data.length, sr);
  b.getChannelData(0).set(data.map(v => v / (peak || 1) * 0.9));
  return b;
}

const white = d => { for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; };

// Paul Kellet's refined pink filter
function pink(d) {
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
    d[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362; b6 = w * 0.115926;
  }
}

function brown(d) {
  let last = 0;
  for (let i = 0; i < d.length; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last; }
  let mean = 0; for (const v of d) mean += v; mean /= d.length;
  for (let i = 0; i < d.length; i++) d[i] -= mean;
}

// leaves: thousands of tiny high-passed noise grains, bunched into flurries
function rustle(d, sr) {
  let flurry = 0, target = 0;
  for (let i = 0; i < d.length; i++) {
    if (i % 2048 === 0) target = Math.random() ** 2;
    flurry += (target - flurry) * 0.0004;
    if (Math.random() < flurry * 0.004) {
      const len = Math.floor(sr * (0.002 + Math.random() * 0.02)), amp = Math.random() ** 1.5, tau = len * 0.3;
      for (let j = 0; j < len && i + j < d.length; j++) d[i + j] += (Math.random() * 2 - 1) * amp * Math.exp(-j / tau);
    }
  }
  let prev = 0, hp = 0;
  for (let i = 0; i < d.length; i++) { hp = 0.92 * (hp + d[i] - prev); prev = d[i]; d[i] = hp; }
}

// Ornstein-Uhlenbeck: a random value that wanders but always drifts back toward its mean
const wander = tau => { let v = 0; return dt => (v += -v * dt / tau + Math.sqrt(2 * dt / tau) * (Math.random() * 2 - 1) * 0.9, v); };

export function makeWind(ctx, dest, volume = 0.5) {
  const out = ctx.createGain();
  out.gain.value = 0;
  out.connect(dest);
  const sources = [];
  const loop = (buf, rate = 1) => {
    const s = ctx.createBufferSource();
    s.buffer = buf; s.loop = true; s.playbackRate.value = rate;
    s.start(ctx.currentTime, Math.random() * buf.duration);
    sources.push(s);
    return s;
  };
  const chain = (...nodes) => { nodes.reduce((a, b) => a.connect(b)); return nodes[nodes.length - 1]; };
  const filter = (type, f, Q = 0.7) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = Q; return n; };
  const gain = v => { const g = ctx.createGain(); g.gain.value = v; return g; };
  const pan = p => { const n = ctx.createStereoPanner(); n.pan.value = p; return n; };

  const whiteBuf = buffer(ctx, 5, white), pinkBuf = buffer(ctx, 7, pink), brownBuf = buffer(ctx, 6, brown);
  const leafBufs = [buffer(ctx, 9, rustle), buffer(ctx, 11, rustle)];

  const bodyLp = filter('lowpass', 400, 0.5), bodyG = gain(0), bodyPan = pan(0);
  chain(loop(pinkBuf), bodyLp, bodyG, bodyPan, out);

  const rumbleG = gain(0);
  chain(loop(brownBuf), filter('lowpass', 160), rumbleG, out);

  const howls = [[520, 28, -0.45], [810, 36, 0.4]].map(([f, Q, p]) => {
    const bp = filter('bandpass', f, Q), g = gain(0);
    chain(loop(whiteBuf, 0.9 + Math.random() * 0.2), bp, g, pan(p), out);
    const lfo = ctx.createOscillator(), depth = gain(f * 0.03);
    lfo.frequency.value = 0.15 + Math.random() * 0.25;
    lfo.connect(depth).connect(bp.frequency); lfo.start();
    sources.push(lfo);
    return { bp, g, f };
  });

  const leaves = leafBufs.map((b, i) => {
    const s = loop(b), g = gain(0);
    chain(s, filter('highpass', 1500), filter('peaking', 4200, 1.2), g, pan(i ? 0.65 : -0.65), out);
    return { s, g };
  });

  const breath = wander(2.2), flutter = wander(0.35), drift = wander(6);
  const set = (p, v, tc = 0.15) => p.setTargetAtTime(v, ctx.currentTime, tc);
  set(out.gain, volume, 1.5);

  return {
    // gust 0..1 from the level, exposure 0..1 (higher = more wind), leafy 0..1 (how much foliage is around)
    update(dt, gust, exposure, leafy = 1) {
      dt = Math.min(dt, 0.1);
      const b = breath(dt), f = flutter(dt);
      const s = clamp(0.12 + 0.28 * exposure + 0.12 * b + 0.05 * f + 0.75 * gust, 0, 1.25);
      set(bodyLp.frequency, 220 + 1000 * s + 150 * f);
      set(bodyG.gain, 0.05 + 0.3 * s ** 1.6);
      set(bodyPan.pan, clamp(0.35 * drift(dt), -0.5, 0.5), 0.5);
      set(rumbleG.gain, 0.12 * smooth(0.35, 1.1, s));
      for (const h of howls) {
        set(h.bp.frequency, h.f * (0.85 + 0.45 * s + 0.04 * f), 0.25);
        set(h.g.gain, 0.5 * smooth(0.45, 1.1, s) * (0.7 + 0.3 * f));
      }
      for (const l of leaves) {
        set(l.g.gain, leafy * (0.04 + 0.5 * smooth(0.15, 1, s)));
        set(l.s.playbackRate, 0.85 + 0.35 * s, 0.4);
      }
    },
    stop() {
      set(out.gain, 0, 0.25);
      setTimeout(() => { for (const s of sources) s.stop(); out.disconnect(); }, 1200);
    },
  };
}
