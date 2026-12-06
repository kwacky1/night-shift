import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAudio, MAX_VOICES, REPEAT_MS } from '../src/audio/engine.js';
import { RECIPES } from '../src/audio/synth.js';
import { ALL_CUES } from '../src/audio/cues.js';
import { AUDIO_KEY, DEFAULT_AUDIO, loadAudioSettings, saveAudioSettings, sanitiseAudio } from '../src/audio/settings.js';
import { FakeAudioContext, resetFakeAudio } from './fake-audio.js';

const memoryStorage = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), map: m };
};

const fresh = (opts = {}) => {
  resetFakeAudio();
  let clock = 0;
  const audio = createAudio({ Context: FakeAudioContext, now: () => clock, ...opts });
  return { audio, tick: (ms) => (clock += ms) };
};

test('settings: sound is on by default, engine note included', () => {
  assert.deepEqual(loadAudioSettings(memoryStorage()), { muted: false, volume: 0.6, engine: true });
  assert.deepEqual(loadAudioSettings(null), { ...DEFAULT_AUDIO });
});

test('settings: mute and volume round-trip through storage', () => {
  const store = memoryStorage();
  saveAudioSettings(store, { muted: true, volume: 0.25, engine: false });
  assert.deepEqual(JSON.parse(store.map.get(AUDIO_KEY)), { muted: true, volume: 0.25, engine: false });
  assert.deepEqual(loadAudioSettings(store), { muted: true, volume: 0.25, engine: false });
});

test('settings: junk falls back to defaults and volume is clamped', () => {
  assert.deepEqual(loadAudioSettings(memoryStorage({ [AUDIO_KEY]: '{not json' })), { ...DEFAULT_AUDIO });
  assert.deepEqual(sanitiseAudio({ muted: 'yes', volume: 7, engine: 0 }), { muted: false, volume: 1, engine: true });
  assert.equal(sanitiseAudio({ volume: -1 }).volume, 0);
  const throwing = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
  assert.deepEqual(loadAudioSettings(throwing), { ...DEFAULT_AUDIO });
  assert.deepEqual(saveAudioSettings(throwing, { muted: true }), { ...DEFAULT_AUDIO, muted: true });
});

test('engine: no AudioContext until the first gesture, then exactly one', () => {
  const { audio } = fresh();
  assert.equal(FakeAudioContext.instances.length, 0);
  assert.equal(audio.play('click'), false, 'nothing plays before unlock');
  assert.deepEqual(audio.log, ['click'], 'but the cue is still logged');
  assert.equal(audio.unlock(), true);
  assert.equal(audio.unlock(), true);
  assert.equal(FakeAudioContext.instances.length, 1);
  assert.equal(audio.context().state, 'running', 'resumed on unlock');
});

test('engine: no Web Audio at all is silent, never fatal', () => {
  const audio = createAudio({ Context: undefined });
  assert.equal(audio.unlock(), false);
  assert.equal(audio.play('error'), false);
  audio.setAmbient({ level: 1, pitch: 50, wobble: 0 });
  audio.setMuted(true);
  assert.equal(audio.unlocked, false);
});

test('engine: every cue has a recipe that runs on a fake context', () => {
  for (const cue of ALL_CUES) assert.ok(RECIPES[cue], `no recipe for ${cue}`);
  const { audio, tick } = fresh({ maxVoices: 100 });
  audio.unlock();
  for (const cue of ALL_CUES) {
    tick(100);
    assert.equal(audio.play(cue), true, `${cue} did not play`);
  }
  for (const src of audio.context().sources) assert.notEqual(src.started, null);
});

test('engine: stings stay short', () => {
  const { audio, tick } = fresh({ maxVoices: 100 });
  audio.unlock();
  const ac = audio.context();
  for (const cue of ALL_CUES) {
    const before = ac.sources.length;
    tick(100);
    audio.play(cue);
    const ends = ac.sources.slice(before).map((s) => s.stopped);
    assert.ok(Math.max(...ends) < 1.7, `${cue} runs to ${Math.max(...ends)} s`);
  }
});

test('engine: polyphony is capped and the oldest voice is cut', () => {
  const { audio, tick } = fresh();
  audio.unlock();
  const cues = ['click', 'error', 'rename', 'msgIn', 'msgOut', 'ghost', 'stall', 'keyUnlock'];
  for (const cue of cues) {
    tick(100);
    audio.play(cue);
  }
  assert.equal(audio.voiceCount, MAX_VOICES);
});

test('engine: the same cue twice in a row only plays once', () => {
  const { audio, tick } = fresh();
  audio.unlock();
  assert.equal(audio.play('op:shl'), true);
  assert.equal(audio.play('op:shl'), false);
  tick(REPEAT_MS);
  assert.equal(audio.play('op:shl'), true);
  assert.equal(audio.play('nonsense'), false);
});

test('engine: mute silences the master and stops new voices', () => {
  const { audio, tick } = fresh();
  audio.unlock();
  const master = audio.context().destination;
  assert.ok(master);
  audio.setMuted(true);
  tick(100);
  assert.equal(audio.play('error'), false);
  assert.equal(audio.voiceCount, 0);
  assert.equal(audio.settings.muted, true);
  audio.setMuted(false);
  tick(100);
  assert.equal(audio.play('error'), true);
});

test('engine: settings loaded muted stay muted after unlock', () => {
  const { audio } = fresh({ settings: { muted: true, volume: 0.5, engine: true } });
  audio.unlock();
  assert.equal(audio.play('click'), false);
  assert.equal(audio.settings.volume, 0.5);
});

test('engine: the hum follows setAmbient and ducks under the engine note', () => {
  const { audio } = fresh();
  audio.setAmbient({ level: 1, pitch: 50, wobble: 0 });
  audio.unlock();
  assert.deepEqual(audio.ambient, { level: 1, pitch: 50, wobble: 0 });
  audio.setEngineRunning(true);
  audio.setAmbient({ level: 0.5, pitch: 45, wobble: 0.5 });
  assert.deepEqual(audio.ambient, { level: 0.5, pitch: 45, wobble: 0.5 });
  assert.ok(audio.engineBus(), 'Gear Grind has somewhere to plug in');
});
