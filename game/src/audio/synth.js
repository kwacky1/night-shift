// Every sound in the game, built from oscillators, noise and envelopes at play time. No samples, no
// files. Each recipe gets a voice: { ac, out, t } plus helpers that register their sources so the
// engine can cut the voice short. Recipes return their length in seconds.
//
// House rules: short (<= ~1.5 s), soft attacks (no clicks), nothing shrill (fundamentals stay
// low or get low-passed), modest gains (the master compressor catches any stacking).

const noiseBuffers = new WeakMap();
const noiseBuffer = (ac) => {
  let buf = noiseBuffers.get(ac);
  if (!buf) {
    buf = ac.createBuffer(1, Math.max(1, Math.floor(ac.sampleRate ?? 44100)), ac.sampleRate ?? 44100);
    const data = buf.getChannelData(0);
    let seed = 0x0117;
    for (let i = 0; i < data.length; i++) {
      // Deterministic LCG noise: same hiss every night.
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      data[i] = (seed / 0x3fffffff) - 1;
    }
    noiseBuffers.set(ac, buf);
  }
  return buf;
};

const env = (param, t, { peak, attack = 0.005, dur, floor = 0.0001 }) => {
  param.setValueAtTime(floor, t);
  param.linearRampToValueAtTime(peak, t + attack);
  param.exponentialRampToValueAtTime(floor, t + Math.max(attack + 0.01, dur));
};

const filterNode = (ac, type, freq, q = 0.7) => {
  const f = ac.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  return f;
};

// A pitched blip: oscillator -> optional filter -> envelope gain -> voice out.
const tone = (v, { type = 'sine', freq, to = null, at = 0, dur = 0.1, gain = 0.2, attack = 0.005, lowpass = null, detune = 0 }) => {
  const { ac, out } = v;
  const t = v.t + at;
  const osc = ac.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
  if (detune) osc.detune.value = detune;
  const g = ac.createGain();
  env(g.gain, t, { peak: gain, attack, dur });
  let node = osc;
  if (lowpass) node = node.connect(filterNode(ac, 'lowpass', lowpass));
  node.connect(g).connect(out);
  osc.start(t);
  osc.stop(t + dur + 0.05);
  v.add(osc);
  return at + dur;
};

// A burst of filtered noise.
const hiss = (v, { at = 0, dur = 0.05, gain = 0.15, type = 'bandpass', freq = 1200, q = 0.8, sweepTo = null, attack = 0.003 }) => {
  const { ac, out } = v;
  const t = v.t + at;
  const src = ac.createBufferSource();
  src.buffer = noiseBuffer(ac);
  const f = filterNode(ac, type, freq, q);
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
  const g = ac.createGain();
  env(g.gain, t, { peak: gain, attack, dur });
  src.connect(f).connect(g).connect(out);
  src.start(t, (at * 0.37) % 0.5);
  src.stop(t + dur + 0.05);
  v.add(src);
  return at + dur;
};

const semis = (base, n) => base * 2 ** (n / 12);

// A little melody on one voice: notes are semitones from base (null is a rest).
const motif = (v, notes, { base = 262, step = 0.16, dur = 0.14, type = 'triangle', gain = 0.16, lowpass = 2400 } = {}) => {
  let end = 0;
  notes.forEach((n, i) => {
    if (n === null) return;
    end = tone(v, { type, freq: semis(base, n), at: i * step, dur, gain, lowpass, attack: 0.01 });
  });
  return end;
};

const beeps = (v, count) => {
  let end = 0;
  for (let i = 0; i < count; i++) end = tone(v, { type: 'square', freq: 880, at: i * 0.16, dur: 0.09, gain: 0.07, lowpass: 1500 });
  return end;
};

const opTick = (dir, scale) => (v) => {
  if (dir === 'xor') {
    hiss(v, { dur: 0.04, gain: 0.08, freq: 1400 * scale, q: 2 });
    return tone(v, { type: 'square', freq: 440 * scale, dur: 0.05, gain: 0.05, lowpass: 1800 });
  }
  const [a, b] = dir === 'shl' ? [320, 560] : [560, 320];
  return tone(v, { type: 'square', freq: a * scale, to: b * scale, dur: 0.07, gain: 0.06, lowpass: 2000 });
};

export const RECIPES = {
  click: (v) => tone(v, { freq: 1100, to: 700, dur: 0.018, gain: 0.05, attack: 0.001 }),
  windowOpen: (v) => tone(v, { type: 'triangle', freq: 420, to: 840, dur: 0.08, gain: 0.08 }),
  windowClose: (v) => tone(v, { type: 'triangle', freq: 840, to: 420, dur: 0.08, gain: 0.07 }),
  error: (v) => {
    tone(v, { freq: 880, dur: 0.22, gain: 0.12 });
    return tone(v, { freq: 660, at: 0.12, dur: 0.3, gain: 0.12 });
  },
  rename: (v) => {
    tone(v, { type: 'triangle', freq: 600, dur: 0.05, gain: 0.07 });
    return tone(v, { type: 'triangle', freq: 900, at: 0.06, dur: 0.06, gain: 0.07 });
  },

  'op:shl': opTick('shl', 1),
  'op:shr': opTick('shr', 1),
  'op:xor': opTick('xor', 1),
  'op:shl:remote': opTick('shl', 0.75),
  'op:shr:remote': opTick('shr', 0.75),
  'op:xor:remote': opTick('xor', 0.75),
  noChange: (v) => {
    hiss(v, { type: 'lowpass', freq: 300, dur: 0.08, gain: 0.12 });
    return tone(v, { freq: 150, to: 55, dur: 0.14, gain: 0.25 });
  },
  sectorRecovered: (v) => motif(v, [0, 4, 7, 12], { base: 523, step: 0.08, dur: 0.22, gain: 0.1 }),
  sectorFailed: (v) => tone(v, { type: 'sawtooth', freq: 110, to: 70, dur: 0.45, gain: 0.12, lowpass: 600 }),
  keyUnlock: (v) => {
    hiss(v, { dur: 0.03, gain: 0.1, freq: 2500, q: 3 });
    hiss(v, { at: 0.07, dur: 0.03, gain: 0.1, freq: 1800, q: 3 });
    tone(v, { type: 'triangle', freq: 700, at: 0.12, dur: 0.08, gain: 0.08 });
    return tone(v, { type: 'triangle', freq: 1050, at: 0.2, dur: 0.16, gain: 0.08 });
  },

  msgIn: (v) => tone(v, { freq: 990, to: 1320, dur: 0.06, gain: 0.07 }),
  msgOut: (v) => tone(v, { freq: 1320, to: 990, dur: 0.05, gain: 0.05 }),
  // #0117: two detuned saws hopping between pitches like a bad line, with crackle.
  ghost: (v) => {
    const hops = [220, 196, 247, 185, 208];
    hops.forEach((f, i) => {
      tone(v, { type: 'sawtooth', freq: f, at: i * 0.07, dur: 0.08, gain: 0.05, lowpass: 900, detune: 30 });
      tone(v, { type: 'sawtooth', freq: f * 1.06, at: i * 0.07, dur: 0.08, gain: 0.04, lowpass: 900, detune: -30 });
    });
    hiss(v, { at: 0.05, dur: 0.3, gain: 0.05, freq: 900, q: 0.5 });
    return 0.45;
  },
  dialTone: (v) => {
    tone(v, { freq: 350, dur: 0.6, gain: 0.06, attack: 0.02 });
    return tone(v, { freq: 440, dur: 0.6, gain: 0.06, attack: 0.02 });
  },
  connect: (v) => {
    tone(v, { type: 'triangle', freq: 1200, dur: 0.08, gain: 0.05, lowpass: 2500 });
    tone(v, { type: 'triangle', freq: 2100, at: 0.09, dur: 0.06, gain: 0.04, lowpass: 2500 });
    hiss(v, { at: 0.16, dur: 0.12, gain: 0.04, freq: 1800, q: 1 });
    return tone(v, { type: 'triangle', freq: 1500, at: 0.3, dur: 0.12, gain: 0.05, lowpass: 2500 });
  },
  lineBlocked: (v) => {
    let end = 0;
    for (let i = 0; i < 3; i++) {
      tone(v, { freq: 480, at: i * 0.3, dur: 0.15, gain: 0.06, attack: 0.01 });
      end = tone(v, { freq: 620, at: i * 0.3, dur: 0.15, gain: 0.06, attack: 0.01 });
    }
    return end;
  },

  lowPower1: (v) => beeps(v, 1),
  lowPower2: (v) => beeps(v, 2),
  lowPower3: (v) => beeps(v, 3),
  brownoutBuzz: (v) => {
    tone(v, { type: 'sawtooth', freq: 100, dur: 0.4, gain: 0.08, lowpass: 700, attack: 0.02 });
    hiss(v, { dur: 0.12, gain: 0.06, freq: 2000, q: 0.6 });
    return hiss(v, { at: 0.22, dur: 0.1, gain: 0.05, freq: 1500, q: 0.6 });
  },
  stall: (v) => {
    hiss(v, { type: 'lowpass', freq: 500, dur: 0.12, gain: 0.18 });
    hiss(v, { type: 'lowpass', freq: 400, at: 0.17, dur: 0.1, gain: 0.13 });
    hiss(v, { type: 'lowpass', freq: 300, at: 0.32, dur: 0.14, gain: 0.08 });
    return tone(v, { freq: 70, to: 40, dur: 0.45, gain: 0.12 });
  },
  blackout: (v) => {
    hiss(v, { type: 'lowpass', freq: 220, dur: 0.3, gain: 0.2 });
    return tone(v, { freq: 120, to: 30, dur: 0.6, gain: 0.3 });
  },

  headOffice: (v) => motif(v, [7, 3, -5], { base: 392, step: 0.15, dur: 0.16, type: 'square', gain: 0.06, lowpass: 1400 }),
  auditOpen: (v) => {
    for (const f of [196, 294, 392]) tone(v, { freq: f, dur: 1.2, gain: 0.07, attack: 0.01 });
    return 1.2;
  },
  'end:clock': (v) => {
    for (const at of [0, 0.5]) {
      tone(v, { freq: 784, at, dur: 0.6, gain: 0.08, attack: 0.002 });
      tone(v, { freq: 784 * 2.76, at, dur: 0.25, gain: 0.015, attack: 0.002 });
    }
    return 1.1;
  },
  'end:blackout': (v) => tone(v, { type: 'sawtooth', freq: 400, to: 40, at: 0.15, dur: 1.2, gain: 0.08, lowpass: 900 }),
  'end:audit:typing': (v) => {
    for (let i = 0; i < 5; i++) hiss(v, { at: i * 0.07, dur: 0.02, gain: 0.07, freq: 3000, q: 2 });
    return motif(v, [null, null, null, null, null, 0, 4, 7, 12], { step: 0.08, dur: 0.12 });
  },
  'end:audit:both': (v) => motif(v, [7, 0, 7, 0, 3], { step: 0.18 }),
  'end:audit:yourname': (v) => motif(v, [0, 3, 6, 9], { base: 196, step: 0.22, dur: 0.2, type: 'sawtooth', gain: 0.07, lowpass: 900 }),
  'end:audit:again': (v) => motif(v, [0, -5, 0, -5, 0], { step: 0.2, dur: 0.16 }),
  'end:audit:management': (v) => motif(v, [0, 4, 7, null, -12], { step: 0.16 }),
  'end:audit:equipment': (v) => {
    motif(v, [0, -1, -2, -3], { step: 0.2, dur: 0.18 });
    return tone(v, { type: 'sawtooth', freq: 90, at: 0.8, dur: 0.4, gain: 0.06, lowpass: 500 });
  },
};
