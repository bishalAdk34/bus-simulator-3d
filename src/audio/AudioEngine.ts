import { CONFIG } from '../game/config';

/**
 * All sounds synthesised with the Web Audio API — no files.
 * Must be started from a user gesture (first tap / click).
 */
export interface AudioFrame {
  speed: number; // m/s
  throttle: number;
  rpm: number; // engine revs, 0..~1.3 of redline
  brake: number;
  horn: boolean;
  waterProximity: number; // 0..1
  forest: number; // 0..1
  scraping: boolean;
  dt: number;
}

export class AudioEngine {
  ctx: AudioContext | null = null;
  master!: GainNode; // shared with the bus radio
  noise!: AudioBuffer;
  private rainGain: GainNode | null = null;
  private engGain!: GainNode;
  private engOsc1!: OscillatorNode;
  private engOsc2!: OscillatorNode;
  private engFilter!: BiquadFilterNode;
  private rumbleGain!: GainNode;
  private hornGain!: GainNode;
  private hornOscs: OscillatorNode[] = [];
  private riverGain!: GainNode;
  private windGain!: GainNode;
  private squealGain!: GainNode;
  private scrapeGain!: GainNode;
  private birdT = 2;
  private lastSpeed = 0;
  private braked = false;
  private volume = 0.8;

  get started() {
    return !!this.ctx;
  }

  start() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = CONFIG.audio.master * this.volume;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);

    // white noise buffer
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    // ---- engine: detuned saw + square through a low-pass, plus rumble noise ----
    this.engFilter = ctx.createBiquadFilter();
    this.engFilter.type = 'lowpass';
    this.engFilter.frequency.value = 500;
    this.engFilter.Q.value = 2;
    this.engGain = ctx.createGain();
    this.engGain.gain.value = 0;
    this.engOsc1 = ctx.createOscillator();
    this.engOsc1.type = 'sawtooth';
    this.engOsc2 = ctx.createOscillator();
    this.engOsc2.type = 'square';
    const o2g = ctx.createGain();
    o2g.gain.value = 0.5;
    this.engOsc1.connect(this.engFilter);
    this.engOsc2.connect(o2g).connect(this.engFilter);
    this.engFilter.connect(this.engGain).connect(this.master);
    this.engOsc1.start();
    this.engOsc2.start();
    const rumble = this.loopNoise();
    const rf = ctx.createBiquadFilter();
    rf.type = 'lowpass';
    rf.frequency.value = 160;
    this.rumbleGain = ctx.createGain();
    this.rumbleGain.gain.value = 0;
    rumble.connect(rf).connect(this.rumbleGain).connect(this.master);

    // ---- horn: two-tone ----
    this.hornGain = ctx.createGain();
    this.hornGain.gain.value = 0;
    const hf = ctx.createBiquadFilter();
    hf.type = 'lowpass';
    hf.frequency.value = 2600;
    hf.connect(this.hornGain).connect(this.master);
    for (const f of [370, 466, 554]) {
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = f === 554 ? 0.12 : 0.22;
      o.connect(g).connect(hf);
      o.start();
      this.hornOscs.push(o);
    }

    // ---- ambience: river / waterfall roar, wind ----
    const river = this.loopNoise();
    const rlp = ctx.createBiquadFilter();
    rlp.type = 'lowpass';
    rlp.frequency.value = 900;
    const rbp = ctx.createBiquadFilter();
    rbp.type = 'peaking';
    rbp.frequency.value = 300;
    rbp.gain.value = 6;
    this.riverGain = ctx.createGain();
    this.riverGain.gain.value = 0;
    river.connect(rlp).connect(rbp).connect(this.riverGain).connect(this.master);
    const wind = this.loopNoise();
    const wbp = ctx.createBiquadFilter();
    wbp.type = 'bandpass';
    wbp.frequency.value = 500;
    wbp.Q.value = 0.6;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    wind.connect(wbp).connect(this.windGain).connect(this.master);

    // ---- rain on the roof ----
    const rain = this.loopNoise();
    const rhp = ctx.createBiquadFilter();
    rhp.type = 'highpass';
    rhp.frequency.value = 1400;
    const rlp2 = ctx.createBiquadFilter();
    rlp2.type = 'lowpass';
    rlp2.frequency.value = 7000;
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0;
    rain.connect(rhp).connect(rlp2).connect(this.rainGain).connect(this.master);

    // ---- brake squeal & scrape ----
    const sq = this.loopNoise();
    const sqf = ctx.createBiquadFilter();
    sqf.type = 'bandpass';
    sqf.frequency.value = 3200;
    sqf.Q.value = 18;
    this.squealGain = ctx.createGain();
    this.squealGain.gain.value = 0;
    sq.connect(sqf).connect(this.squealGain).connect(this.master);
    const sc = this.loopNoise();
    const scf = ctx.createBiquadFilter();
    scf.type = 'bandpass';
    scf.frequency.value = 900;
    scf.Q.value = 1.5;
    this.scrapeGain = ctx.createGain();
    this.scrapeGain.gain.value = 0;
    sc.connect(scf).connect(this.scrapeGain).connect(this.master);
  }

  /** Rain on the roof and the road (0..1). */
  setRain(amount: number) {
    const ctx = this.ctx;
    if (!ctx || !this.rainGain) return;
    this.rainGain.gain.setTargetAtTime(CONFIG.audio.ambient * 0.22 * amount, ctx.currentTime, 0.8);
  }

  private loopNoise(): AudioBufferSourceNode {
    const src = this.ctx!.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.loopStart = Math.random();
    src.start(0, Math.random() * 1.5);
    return src;
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.ctx) this.master.gain.setTargetAtTime(CONFIG.audio.master * v, this.ctx.currentTime, 0.05);
  }

  suspend() {
    void this.ctx?.suspend();
  }

  resume() {
    void this.ctx?.resume();
  }

  /** Mute the continuous sounds (menus). */
  idle() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const g of [this.engGain, this.rumbleGain, this.hornGain, this.squealGain, this.scrapeGain]) g.gain.setTargetAtTime(0, t, 0.1);
  }

  update(f: AudioFrame) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const v = Math.abs(f.speed);
    // revs come from the bus gearbox
    const rpm = Math.min(1.3, f.rpm) + f.throttle * 0.08;
    const freq = 32 + rpm * 62;
    this.engOsc1.frequency.setTargetAtTime(freq, t, 0.06);
    this.engOsc2.frequency.setTargetAtTime(freq * 0.5 + 0.7, t, 0.06);
    this.engFilter.frequency.setTargetAtTime(260 + rpm * 700 + f.throttle * 600, t, 0.08);
    const eg = CONFIG.audio.engine * (0.16 + 0.22 * f.throttle + rpm * 0.12);
    this.engGain.gain.setTargetAtTime(eg, t, 0.08);
    this.rumbleGain.gain.setTargetAtTime(0.05 + Math.min(v / 18, 1) * 0.16, t, 0.2);
    // horn with a tiny vibrato
    this.hornGain.gain.setTargetAtTime(f.horn ? 0.32 : 0, t, f.horn ? 0.01 : 0.04);
    // brakes
    const sq = f.brake > 0.5 && v > 3 ? Math.min(0.06, (v - 3) * 0.006) : 0;
    this.squealGain.gain.setTargetAtTime(sq, t, 0.05);
    if (f.brake > 0.3 && v > 2) this.braked = true;
    if (this.braked && this.lastSpeed > 0.25 && v <= 0.25) {
      this.airHiss(0.5, 0.25);
      this.braked = false;
    }
    this.lastSpeed = v;
    this.scrapeGain.gain.setTargetAtTime(f.scraping ? 0.2 : 0, t, 0.05);
    // ambience
    const amb = CONFIG.audio.ambient;
    this.riverGain.gain.setTargetAtTime(amb * (0.03 + f.waterProximity * 0.5), t, 0.4);
    this.windGain.gain.setTargetAtTime(amb * (0.02 + Math.min(v / 20, 1) * 0.05), t, 0.4);
    // birds in the forest
    this.birdT -= f.dt;
    if (this.birdT <= 0) {
      this.birdT = 1.2 + Math.random() * 4;
      if (Math.random() < f.forest * 0.9) this.bird();
    }
  }

  private envGain(peak: number, attack: number, decay: number, at = 0): GainNode {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    const t = ctx.currentTime + at;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    g.connect(this.master);
    return g;
  }

  private noiseBurst(type: BiquadFilterType, freq: number, q: number, peak: number, attack: number, decay: number, at = 0) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    src.connect(f).connect(this.envGain(peak, attack, decay, at));
    src.start(ctx.currentTime + at, Math.random());
    src.stop(ctx.currentTime + at + attack + decay + 0.05);
  }

  private tone(type: OscillatorType, f0: number, f1: number, peak: number, attack: number, decay: number, at = 0) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    const t = ctx.currentTime + at;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + attack + decay);
    o.connect(this.envGain(peak, attack, decay, at));
    o.start(t);
    o.stop(t + attack + decay + 0.05);
  }

  airHiss(peak = 0.4, dur = 0.5) {
    if (!this.ctx) return;
    this.noiseBurst('highpass', 2500, 0.5, peak, 0.01, dur);
  }

  /** Gearbox refusing a shift. */
  grind() {
    if (!this.ctx) return;
    this.noiseBurst('bandpass', 900, 2.5, 0.22, 0.01, 0.28);
  }

  /** Conductor slapping the side of the bus: "dhyap dhyap!" (= go). */
  slap(times = 2) {
    if (!this.ctx) return;
    for (let k = 0; k < times; k++) {
      this.noiseBurst('lowpass', 520, 1.2, 0.55, 0.004, 0.16, k * 0.22);
      this.tone('sine', 140, 60, 0.35, 0.004, 0.12, k * 0.22);
    }
  }

  door(open: boolean) {
    if (!this.ctx) return;
    this.noiseBurst('bandpass', 1800, 0.8, 0.35, 0.02, 0.55);
    this.tone('sine', open ? 120 : 90, 50, 0.4, 0.005, 0.18, open ? 0.45 : 0.4);
  }

  crash(strength = 1) {
    if (!this.ctx) return;
    this.noiseBurst('lowpass', 700, 0.7, 0.8 * strength, 0.005, 0.7);
    this.tone('sine', 90, 35, 0.7 * strength, 0.005, 0.35);
    this.noiseBurst('bandpass', 3500, 2, 0.25 * strength, 0.01, 0.4, 0.05);
  }

  coin() {
    if (!this.ctx) return;
    this.tone('triangle', 1320, 1320, 0.18, 0.005, 0.12);
    this.tone('triangle', 1760, 1760, 0.18, 0.005, 0.3, 0.08);
  }

  chime() {
    if (!this.ctx) return;
    this.tone('sine', 880, 880, 0.2, 0.01, 0.5);
    this.tone('sine', 1108, 1108, 0.16, 0.01, 0.6, 0.12);
  }

  otherHorn(dist: number) {
    if (!this.ctx) return;
    const vol = Math.max(0.04, 0.35 - dist * 0.004);
    const f = 300 + Math.random() * 200;
    this.tone('square', f, f, vol, 0.01, 0.25);
    this.tone('square', f * 1.26, f * 1.26, vol * 0.8, 0.01, 0.35, 0.28);
  }

  bird() {
    if (!this.ctx) return;
    const base = 2200 + Math.random() * 1800;
    const n = 2 + Math.floor(Math.random() * 4);
    for (let k = 0; k < n; k++) this.tone('sine', base, base * (1.2 + Math.random() * 0.4), 0.05, 0.01, 0.09, k * 0.13);
  }
}
