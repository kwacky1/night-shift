// A tiny stand-in for the Web Audio API: enough nodes and params for the engine and every synth
// recipe to run under node:test. It records what was created and started.
class FakeParam {
  constructor(value = 0) {
    this.value = value;
    this.events = [];
  }
  setValueAtTime(v, t) {
    this.events.push(['set', v, t]);
    this.value = v;
    return this;
  }
  linearRampToValueAtTime(v, t) {
    this.events.push(['linear', v, t]);
    this.value = v;
    return this;
  }
  exponentialRampToValueAtTime(v, t) {
    if (!(v > 0)) throw new RangeError('exponential ramp target must be positive');
    this.events.push(['exp', v, t]);
    this.value = v;
    return this;
  }
  setTargetAtTime(v, t, k) {
    this.events.push(['target', v, t, k]);
    this.value = v;
    return this;
  }
  cancelScheduledValues() {
    return this;
  }
}

class FakeNode {
  constructor(ctx, kind) {
    this.ctx = ctx;
    this.kind = kind;
    this.outputs = [];
  }
  connect(target) {
    this.outputs.push(target);
    return target;
  }
  disconnect() {
    this.outputs = [];
  }
}

class FakeSource extends FakeNode {
  constructor(ctx, kind) {
    super(ctx, kind);
    this.started = null;
    this.stopped = null;
    ctx.sources.push(this);
  }
  start(t = 0) {
    if (this.started !== null) throw new Error('start() called twice');
    this.started = t;
  }
  stop(t = 0) {
    this.stopped = t;
  }
}

export class FakeAudioContext {
  static instances = [];
  constructor() {
    this.currentTime = 0;
    this.sampleRate = 8000;
    this.state = 'suspended';
    this.destination = new FakeNode(this, 'destination');
    this.sources = [];
    this.closed = false;
    FakeAudioContext.instances.push(this);
  }
  resume() {
    this.state = 'running';
    return Promise.resolve();
  }
  close() {
    this.closed = true;
    return Promise.resolve();
  }
  createGain() {
    const n = new FakeNode(this, 'gain');
    n.gain = new FakeParam(1);
    return n;
  }
  createOscillator() {
    const n = new FakeSource(this, 'oscillator');
    n.type = 'sine';
    n.frequency = new FakeParam(440);
    n.detune = new FakeParam(0);
    return n;
  }
  createBiquadFilter() {
    const n = new FakeNode(this, 'filter');
    n.type = 'lowpass';
    n.frequency = new FakeParam(350);
    n.Q = new FakeParam(1);
    return n;
  }
  createDynamicsCompressor() {
    const n = new FakeNode(this, 'compressor');
    n.threshold = new FakeParam(-24);
    n.ratio = new FakeParam(12);
    return n;
  }
  createBuffer(channels, length, sampleRate) {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { length, sampleRate, getChannelData: (i) => data[i] };
  }
  createBufferSource() {
    const n = new FakeSource(this, 'buffer');
    n.buffer = null;
    return n;
  }
}

export const resetFakeAudio = () => {
  FakeAudioContext.instances = [];
};
