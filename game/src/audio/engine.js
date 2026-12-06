// The one AudioContext. Created lazily on the first user gesture (browsers won't start audio
// before one; itch's click-to-play counts). Before that, and in browsers with no Web Audio,
// everything here is a silent no-op: sound must never break the game.
//
//   voices ─┐
//           ├─ sfx bus ─┐
//  engine ──┘           ├─ master gain ─ compressor ─ destination
//  hum/whine ─ ambient ─┘
import { RECIPES } from './synth.js';
import { DEFAULT_AUDIO, sanitiseAudio } from './settings.js';

export const MAX_VOICES = 6;
export const REPEAT_MS = 40;
// The recipes are mixed quiet and lifted here; the compressor catches stacked voices.
const SFX_GAIN = 2.5;
const AMBIENT_GAIN = 0.08;
const WHINE_GAIN = 0.0025;
const WHINE_HZ = 15700;
const LOG_LIMIT = 100;

export const createAudio = ({
  Context = globalThis.AudioContext ?? globalThis.webkitAudioContext,
  settings = DEFAULT_AUDIO,
  maxVoices = MAX_VOICES,
  now = () => (globalThis.performance ?? Date).now(),
  onChange = () => {},
} = {}) => {
  let s = sanitiseAudio(settings);
  let ac = null;
  let nodes = null;
  let ambient = { level: 0, pitch: 50, wobble: 0 };
  let engineRunning = false;
  const voices = [];
  const lastPlayed = new Map();
  const unlockListeners = [];
  const log = [];

  const masterLevel = () => (s.muted ? 0 : s.volume);

  const build = () => {
    const master = ac.createGain();
    master.gain.value = masterLevel();
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 6;
    master.connect(comp).connect(ac.destination);
    const sfx = ac.createGain();
    sfx.gain.value = SFX_GAIN;
    sfx.connect(master);
    const amb = ac.createGain();
    amb.gain.value = 0;
    amb.connect(master);
    // The hum: a mains fundamental with a couple of harmonics, low-passed so it's felt more than heard.
    const humFilter = ac.createBiquadFilter();
    humFilter.type = 'lowpass';
    humFilter.frequency.value = 400;
    humFilter.connect(amb);
    const hum = [1, 2, 3].map((h, i) => {
      const o = ac.createOscillator();
      o.type = i === 0 ? 'sine' : 'triangle';
      o.frequency.value = 50 * h;
      const g = ac.createGain();
      g.gain.value = [1, 0.35, 0.12][i];
      o.connect(g).connect(humFilter);
      o.start();
      return o;
    });
    // Brownout wobble: a slow LFO on the hum's level.
    const lfo = ac.createOscillator();
    lfo.frequency.value = 5.5;
    const lfoDepth = ac.createGain();
    lfoDepth.gain.value = 0;
    lfo.connect(lfoDepth).connect(amb.gain);
    lfo.start();
    // CRT line whine: a faint high sine. Most adults can barely hear it; it's meant to be barely there.
    const whine = ac.createOscillator();
    whine.frequency.value = WHINE_HZ;
    const whineGain = ac.createGain();
    whineGain.gain.value = 0;
    whine.connect(whineGain).connect(master);
    whine.start();
    nodes = { master, comp, sfx, amb, hum, lfoDepth, whineGain };
  };

  const applyAmbient = () => {
    if (!nodes) return;
    const t = ac.currentTime;
    const duck = engineRunning ? 0.5 : 1;
    const level = ambient.level * AMBIENT_GAIN * duck;
    nodes.amb.gain.setTargetAtTime(level, t, 0.4);
    nodes.lfoDepth.gain.setTargetAtTime(level * 0.6 * ambient.wobble, t, 0.4);
    nodes.hum.forEach((o, i) => o.frequency.setTargetAtTime(ambient.pitch * (i + 1), t, 0.6));
    nodes.whineGain.gain.setTargetAtTime(ambient.level > 0 ? WHINE_GAIN : 0, t, 0.4);
  };

  const prune = () => {
    const t = ac.currentTime;
    for (let i = voices.length - 1; i >= 0; i--) if (voices[i].end <= t) voices.splice(i, 1);
  };

  const cut = (voice) => {
    const t = ac.currentTime;
    try {
      voice.gain.gain.cancelScheduledValues(t);
      voice.gain.gain.setTargetAtTime(0, t, 0.01);
      for (const src of voice.sources) src.stop(t + 0.05);
    } catch {
      // Already stopped.
    }
  };

  const api = {
    get unlocked() {
      return Boolean(ac);
    },
    get settings() {
      return { ...s };
    },
    get voiceCount() {
      if (ac) prune();
      return voices.length;
    },
    get log() {
      return [...log];
    },
    get ambient() {
      return { ...ambient };
    },
    context: () => ac,
    // Where the Gear Grind engine note plugs in: the sfx bus, under the master volume and mute.
    engineBus: () => nodes?.sfx ?? null,

    unlock() {
      if (!ac) {
        if (!Context) return false;
        try {
          ac = new Context();
          build();
          applyAmbient();
        } catch {
          ac = null;
          nodes = null;
          return false;
        }
        unlockListeners.splice(0).forEach((fn) => fn(api));
        onChange(api);
      }
      if (ac.state === 'suspended') ac.resume?.().catch?.(() => {});
      return true;
    },
    onUnlock(fn) {
      if (ac) fn(api);
      else unlockListeners.push(fn);
    },

    play(cue) {
      const recipe = RECIPES[cue];
      if (!recipe) return false;
      const at = now();
      if (at - (lastPlayed.get(cue) ?? -Infinity) < REPEAT_MS) return false;
      lastPlayed.set(cue, at);
      log.push(cue);
      if (log.length > LOG_LIMIT) log.shift();
      if (!ac || s.muted || s.volume === 0) return false;
      prune();
      while (voices.length >= maxVoices) cut(voices.shift());
      const gain = ac.createGain();
      gain.connect(nodes.sfx);
      const voice = { cue, gain, sources: [], end: 0 };
      try {
        const len = recipe({ ac, out: gain, t: ac.currentTime + 0.005, add: (src) => voice.sources.push(src) });
        voice.end = ac.currentTime + (len ?? 0.2) + 0.1;
        voices.push(voice);
        return true;
      } catch {
        cut(voice);
        return false;
      }
    },

    setAmbient(next) {
      if (!next || (next.level === ambient.level && next.pitch === ambient.pitch && next.wobble === ambient.wobble)) return;
      ambient = { ...ambient, ...next };
      applyAmbient();
    },
    setEngineRunning(running) {
      if (engineRunning === Boolean(running)) return;
      engineRunning = Boolean(running);
      applyAmbient();
    },

    update(patch) {
      s = sanitiseAudio({ ...s, ...patch });
      if (nodes) nodes.master.gain.setTargetAtTime(masterLevel(), ac.currentTime, 0.02);
      if (s.muted && ac) voices.splice(0).forEach(cut);
      onChange(api);
      return api.settings;
    },
    setMuted: (muted) => api.update({ muted }),
    setVolume: (volume) => api.update({ volume }),
  };
  return api;
};
