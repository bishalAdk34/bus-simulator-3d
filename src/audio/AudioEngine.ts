import { CONFIG } from '../game/config';
import airHornUrl from '../assets/horns/air.wav?url';
import tamilHornUrl from '../assets/horns/tamil.wav?url';
import lorryHornUrl from '../assets/horns/lorry.wav?url';

/** Recorded horns (src/assets/horns). Each clip = a natural start, then a seamless loop to the end of the file. */
export type HornId = 'air' | 'tamil' | 'lorry' | 'synth';
const HORN_CLIPS: Record<Exclude<HornId, 'synth'>, { url: string; loopStart: number; gain: number }> = {
  air: { url: airHornUrl, loopStart: 0.6, gain: 0.55 },
  tamil: { url: tamilHornUrl, loopStart: 0.56, gain: 0.55 },
  lorry: { url: lorryHornUrl, loopStart: 0.4, gain: 0.55 },
};

/**
 * How each bus sounds: engine note and timbre, diesel clatter, turbo whistle,
 * starter motor, door mechanism and brakes.
 */
export interface BusVoice {
  base: number; // engine note at idle (Hz)
  span: number; // + Hz at the redline
  wave1: OscillatorType;
  wave2: OscillatorType;
  filter: number; // low-pass at idle
  filterSpan: number;
  q: number;
  clatter: number; // diesel knock (0..1)
  turbo: number; // turbo whistle level
  gain: number;
  crankHz: number; // starter motor pitch
  crankRate: number; // compression strokes per second while cranking
  door: 'pneumatic' | 'folding' | 'sliding';
  airBrakes: boolean;
}

export const BUS_VOICES: Record<string, BusVoice> = {
  // classic Ashok Leyland style hill bus: gruff, lots of knock, a folding door worked by a lever
  pahadi: { base: 30, span: 60, wave1: 'sawtooth', wave2: 'square', filter: 240, filterSpan: 650, q: 2.2, clatter: 0.6, turbo: 0, gain: 1, crankHz: 22, crankRate: 7, door: 'folding', airBrakes: true },
  // old bonnet Tata: deep, tired, rattly; tired starter; sliding door; hydraulic brakes + handbrake lever
  tata: { base: 26, span: 52, wave1: 'sawtooth', wave2: 'square', filter: 200, filterSpan: 560, q: 3, clatter: 1, turbo: 0, gain: 1.05, crankHz: 18, crankRate: 5.2, door: 'sliding', airBrakes: false },
  // modern coach: smooth, quieter, turbo whistle, pneumatic doors, air brakes
  tourist: { base: 36, span: 72, wave1: 'triangle', wave2: 'sawtooth', filter: 300, filterSpan: 520, q: 1, clatter: 0.15, turbo: 0.045, gain: 0.72, crankHz: 30, crankRate: 10, door: 'pneumatic', airBrakes: true },
  // midi bus: higher, busier little engine, a hint of turbo, pneumatic door
  hill: { base: 34, span: 70, wave1: 'sawtooth', wave2: 'square', filter: 280, filterSpan: 700, q: 1.6, clatter: 0.35, turbo: 0.015, gain: 0.85, crankHz: 26, crankRate: 9, door: 'pneumatic', airBrakes: true },
};

/** Engine note of traffic passing by: base Hz, waveform, low-pass, loudness, knock. */
const PASS_VOICES: Record<string, { hz: number; wave: OscillatorType; lp: number; vol: number; knock: number }> = {
  truck: { hz: 42, wave: 'sawtooth', lp: 520, vol: 1, knock: 0.8 },
  jeep: { hz: 68, wave: 'sawtooth', lp: 900, vol: 0.7, knock: 0.3 },
  bike: { hz: 118, wave: 'square', lp: 2200, vol: 0.55, knock: 0 }, // buzzy single cylinder
  tractor: { hz: 26, wave: 'square', lp: 380, vol: 0.9, knock: 1 }, // thump thump thump
  micro: { hz: 74, wave: 'sawtooth', lp: 1100, vol: 0.7, knock: 0.2 },
};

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
  /** engine running (false = silent, only road noise) */
  engineOn: boolean;
  /** starter motor turning */
  cranking: boolean;
  /** which bus (its voice) */
  bus: string;
  /** ground slope along the bus (+ = nose uphill) */
  slope: number;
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
  private voice: BusVoice = BUS_VOICES.pahadi;
  private voiceId = 'pahadi';
  private clatGain!: GainNode;
  private clatLfo!: OscillatorNode;
  private clatDepth!: GainNode;
  private turboOsc!: OscillatorNode;
  private turboGain!: GainNode;
  private flare = 0;
  private wasOn = false;
  private creakT = 0;
  private crankGain: GainNode | null = null;
  private crankOsc: OscillatorNode | null = null;
  private birdT = 2;
  private lastSpeed = 0;
  private braked = false;
  private volume = 0.8;
  // recorded horns
  private hornId: HornId = 'air';
  private hornBufs = new Map<HornId, AudioBuffer>();
  private hornSrc: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private hornWas = false;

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
    // diesel clatter: knock noise pulsed at the firing rate
    const clat = this.loopNoise();
    const cf = ctx.createBiquadFilter();
    cf.type = 'bandpass';
    cf.frequency.value = 1700;
    cf.Q.value = 1.3;
    this.clatGain = ctx.createGain();
    this.clatGain.gain.value = 0;
    this.clatLfo = ctx.createOscillator();
    this.clatLfo.type = 'square';
    this.clatLfo.frequency.value = 15;
    this.clatDepth = ctx.createGain();
    this.clatDepth.gain.value = 0;
    this.clatLfo.connect(this.clatDepth).connect(this.clatGain.gain);
    this.clatLfo.start();
    clat.connect(cf).connect(this.clatGain).connect(this.master);
    // turbo whistle (coaches)
    this.turboOsc = ctx.createOscillator();
    this.turboOsc.type = 'sine';
    this.turboOsc.frequency.value = 1200;
    this.turboGain = ctx.createGain();
    this.turboGain.gain.value = 0;
    this.turboOsc.connect(this.turboGain).connect(this.master);
    this.turboOsc.start();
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

    void this.loadHorns(ctx);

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
    this.setVoice(this.voiceId);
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
    for (const g of [this.engGain, this.rumbleGain, this.hornGain, this.squealGain, this.scrapeGain, this.clatGain, this.turboGain]) g.gain.setTargetAtTime(0, t, 0.1);
    this.clatDepth.gain.setTargetAtTime(0, t, 0.1);
    this.wasOn = false;
    this.hornOff();
    this.hornWas = false;
    this.setCranking(false);
  }

  update(f: AudioFrame) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const v = Math.abs(f.speed);
    if (f.bus !== this.voiceId) this.setVoice(f.bus);
    const V = this.voice;
    // just caught: a rev flare that settles to idle
    if (f.engineOn && !this.wasOn) this.flare = 1;
    this.wasOn = f.engineOn;
    this.flare = Math.max(0, this.flare - f.dt * 0.9);
    // revs come from the bus gearbox
    const rpm = Math.min(1.3, f.rpm) + f.throttle * 0.08 + this.flare * 0.35;
    const freq = V.base + rpm * V.span;
    this.engOsc1.frequency.setTargetAtTime(freq, t, 0.06);
    this.engOsc2.frequency.setTargetAtTime(freq * 0.5 + 0.7, t, 0.06);
    this.engFilter.frequency.setTargetAtTime(V.filter + rpm * V.filterSpan + f.throttle * 600, t, 0.08);
    const on = f.engineOn ? 1 : 0;
    const eg = on * CONFIG.audio.engine * V.gain * (0.16 + 0.22 * f.throttle + rpm * 0.12);
    this.engGain.gain.setTargetAtTime(eg, t, f.engineOn ? 0.08 : 0.35);
    // knock: louder at idle and when lugging, pulsing at the firing rate
    const knock = on * V.clatter * CONFIG.audio.engine * (0.35 + 0.25 * f.throttle) * (1.2 - Math.min(1, rpm) * 0.5);
    this.clatGain.gain.setTargetAtTime(knock * 0.5, t, 0.1);
    this.clatDepth.gain.setTargetAtTime(knock * 0.5, t, 0.1);
    this.clatLfo.frequency.setTargetAtTime(freq * 0.5, t, 0.06);
    // turbo spools with revs and load
    this.turboOsc.frequency.setTargetAtTime(900 + rpm * 2600, t, 0.25);
    this.turboGain.gain.setTargetAtTime(on * V.turbo * Math.min(1, rpm) * (0.3 + 0.7 * f.throttle), t, 0.3);
    this.rumbleGain.gain.setTargetAtTime(on * 0.05 + Math.min(v / 18, 1) * 0.16, t, 0.2);
    this.setCranking(f.cranking);
    // horn: the recorded one if loaded, otherwise the synth two-tone
    const rec = this.hornBufs.get(this.hornId);
    if (f.horn !== this.hornWas) {
      this.hornWas = f.horn;
      if (f.horn && rec) this.hornOn(rec);
      else if (!f.horn) this.hornOff();
    }
    this.hornGain.gain.setTargetAtTime(f.horn && !rec && !this.hornSrc ? 0.32 : 0, t, f.horn ? 0.01 : 0.04);
    // brakes
    const sq = f.brake > 0.5 && v > 3 ? Math.min(0.06, (v - 3) * 0.006) : 0;
    this.squealGain.gain.setTargetAtTime(sq, t, 0.05);
    if (f.brake > 0.3 && v > 2) this.braked = true;
    if (this.lastSpeed > 0.25 && v <= 0.25 && (this.braked || Math.abs(f.slope) > 0.035)) {
      this.stopped(Math.abs(f.slope));
      this.braked = false;
    }
    // parked on a slope: the chassis creaks against the brakes now and then
    if (v < 0.2 && Math.abs(f.slope) > 0.05) {
      this.creakT -= f.dt;
      if (this.creakT <= 0) {
        this.creakT = 2.5 + Math.random() * 4;
        this.creak(0.12 + Math.min(0.15, Math.abs(f.slope)));
      }
    } else this.creakT = 1.5;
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

  /** Starter motor whirr (a looping, pulsing growl while the key is held over). */
  private setCranking(on: boolean) {
    const ctx = this.ctx!;
    if (on && !this.crankOsc) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = this.voice.crankHz;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = this.voice.crankRate; // compression strokes
      const lg = ctx.createGain();
      lg.gain.value = 9;
      lfo.connect(lg).connect(o.frequency);
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 420;
      const g = ctx.createGain();
      g.gain.value = 0;
      g.gain.setTargetAtTime(0.35 * CONFIG.audio.engine * 4, ctx.currentTime, 0.04);
      o.connect(f).connect(g).connect(this.master);
      o.start();
      lfo.start();
      this.crankOsc = o;
      this.crankGain = g;
      o.onended = () => lfo.stop();
    } else if (!on && this.crankOsc) {
      const t = ctx.currentTime;
      this.crankGain!.gain.setTargetAtTime(0, t, 0.03);
      this.crankOsc.stop(t + 0.2);
      this.crankOsc = null;
      this.crankGain = null;
    }
  }

  /** Diesel catching: a cough, a puff of exhaust, then the rev flare (engine loop). */
  engineCatch() {
    if (!this.ctx) return;
    const V = this.voice;
    this.noiseBurst('lowpass', 300, 1.2, 0.6 * V.gain, 0.01, 0.35);
    this.tone('sawtooth', V.base * 1.9, V.base * 1.2, 0.3 * V.gain, 0.02, 0.5);
    if (V.clatter > 0.5) this.noiseBurst('lowpass', 160, 1, 0.4, 0.005, 0.25, 0.12); // old ones belch
    if (V.turbo > 0) this.tone('sine', 900, 1800, 0.03, 0.2, 0.6, 0.1); // turbo spinning up
    if (V.airBrakes) this.noiseBurst('highpass', 3500, 0.6, 0.12, 0.05, 0.9, 0.6); // compressor charging the tanks
  }

  /** Engine coughs but doesn't catch. */
  engineCough() {
    if (!this.ctx) return;
    this.noiseBurst('lowpass', 260, 1, 0.45, 0.01, 0.25);
    this.noiseBurst('lowpass', 220, 1, 0.3, 0.01, 0.2, 0.25);
  }

  /** Engine shut down / stall: shudder and silence. */
  engineDie() {
    if (!this.ctx) return;
    this.tone('sawtooth', 40, 18, 0.3, 0.01, 0.6);
    this.noiseBurst('lowpass', 180, 1, 0.35, 0.01, 0.4);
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

  /** Door opening / closing, in this bus's mechanism. */
  door(open: boolean) {
    if (!this.ctx) return;
    const kind = this.voice.door;
    if (kind === 'pneumatic') {
      // PSSHT (valve), the leaves swing, a rubber thud; closing has a second shorter puff
      this.noiseBurst('highpass', open ? 2200 : 2600, 0.7, 0.42, 0.01, open ? 0.45 : 0.3);
      this.noiseBurst('bandpass', 700, 1.2, 0.18, 0.08, 0.35, 0.08);
      this.tone('sine', open ? 110 : 85, 45, 0.38, 0.005, 0.16, open ? 0.5 : 0.42);
      if (!open) this.noiseBurst('highpass', 3200, 0.8, 0.2, 0.005, 0.15, 0.6);
    } else if (kind === 'folding') {
      // lever-worked folding door: creaky hinges, glass rattling, a metal clack
      this.creak(0.18, open ? 520 : 380, 0.4);
      for (let k = 0; k < 4; k++) this.noiseBurst('bandpass', 2600 + Math.random() * 1200, 6, 0.08, 0.003, 0.05, 0.05 + k * 0.07);
      this.noiseBurst('lowpass', 900, 1, open ? 0.3 : 0.5, 0.004, 0.18, open ? 0.42 : 0.38);
      this.tone('square', open ? 150 : 110, 60, 0.18, 0.003, 0.1, open ? 0.42 : 0.38);
    } else {
      // sliding door: rollers rumble along the track, then BANG against the stop
      this.noiseBurst('bandpass', 520, 1.5, 0.26, 0.05, 0.42);
      for (let k = 0; k < 5; k++) this.noiseBurst('bandpass', 1400, 4, 0.06, 0.003, 0.04, 0.04 + k * 0.08);
      this.noiseBurst('lowpass', 600, 1, open ? 0.45 : 0.7, 0.003, 0.25, 0.48);
      this.tone('sine', open ? 95 : 70, 40, 0.5, 0.003, 0.2, 0.48);
    }
  }

  /** Coming to a stop: on the flat a little brake sigh; on a slope the parking brake goes on. */
  private stopped(slope: number) {
    const V = this.voice;
    if (slope > 0.035) {
      if (V.airBrakes) {
        // spring brake: the big PSSSSHT of air dumped from the park-brake chambers
        this.noiseBurst('highpass', 1800, 0.5, 0.55, 0.01, 1.1, 0.15);
        this.noiseBurst('bandpass', 400, 1, 0.2, 0.02, 0.5, 0.15);
      } else {
        // pull the handbrake lever: ratchet clicks
        for (let k = 0; k < 7; k++) this.noiseBurst('bandpass', 3000, 8, 0.12, 0.002, 0.03, 0.1 + k * 0.055);
        this.tone('square', 900, 700, 0.04, 0.002, 0.05, 0.5);
      }
      // the body settles back on its springs against the hill
      this.creak(0.16, 260, 0.7, 0.35);
    } else if (V.airBrakes) this.airHiss(0.45, 0.25);
    else this.tone('sine', 2400, 2100, 0.04, 0.01, 0.25); // drum brakes squeak
  }

  /** Chassis / hinge creak: a slow wobbling tone. */
  private creak(peak: number, f0 = 300, dur = 0.5, at = 0) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    const t = ctx.currentTime + at;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.linearRampToValueAtTime(f0 * 0.7, t + dur);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 18 + Math.random() * 10;
    const lg = ctx.createGain();
    lg.gain.value = f0 * 0.08;
    lfo.connect(lg).connect(o.frequency);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = f0 * 2.2;
    bp.Q.value = 3;
    o.connect(bp).connect(this.envGain(peak, dur * 0.3, dur * 0.7, at));
    o.start(t);
    lfo.start(t);
    o.stop(t + dur + 0.05);
    lfo.stop(t + dur + 0.05);
  }

  /**
   * Another vehicle going by: its own engine note with a doppler drop as it
   * passes, a whoosh of air, panned to the side it passes on.
   * `closing` = relative speed (m/s), `side` = -1 left .. 1 right, `lateral` = metres apart.
   */
  passBy(kind: string, closing: number, side: number, lateral: number) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const P = PASS_VOICES[kind];
    if (!P) return;
    const t = ctx.currentTime;
    const T = Math.min(2.4, Math.max(0.9, 26 / Math.max(3, closing))); // how long it's loud
    const mid = t + T * 0.5;
    const vol = (0.32 * P.vol * Math.min(1, closing / 12 + 0.3)) / (1 + lateral / 5);
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.max(-0.85, Math.min(0.85, side));
    pan.connect(this.master);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(vol, mid);
    env.gain.exponentialRampToValueAtTime(0.0001, t + T);
    env.connect(pan);
    // engine with doppler (exaggerated a little so it reads at game speeds)
    const dop = Math.min(0.22, (closing / 343) * 3);
    const o = ctx.createOscillator();
    o.type = P.wave;
    o.frequency.setValueAtTime(P.hz * (1 + dop), t);
    o.frequency.setValueAtTime(P.hz * (1 + dop), mid - 0.12);
    o.frequency.linearRampToValueAtTime(P.hz * (1 - dop), mid + 0.12);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = P.lp;
    lp.Q.value = 1.5;
    o.connect(lp).connect(env);
    o.start(t);
    o.stop(t + T + 0.05);
    // knock / thump pulsing at the firing rate
    if (P.knock > 0) {
      const n = ctx.createBufferSource();
      n.buffer = this.noise;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1200;
      const kg = ctx.createGain();
      kg.gain.value = 0;
      const lfo = ctx.createOscillator();
      lfo.type = 'square';
      lfo.frequency.value = P.hz * 0.5;
      const ld = ctx.createGain();
      ld.gain.value = 0.35 * P.knock;
      lfo.connect(ld).connect(kg.gain);
      n.connect(bp).connect(kg).connect(env);
      n.start(t, Math.random());
      lfo.start(t);
      n.stop(t + T + 0.05);
      lfo.stop(t + T + 0.05);
    }
    // air pushed aside + tyres on the road
    const w = ctx.createBufferSource();
    w.buffer = this.noise;
    const wf = ctx.createBiquadFilter();
    wf.type = 'bandpass';
    wf.frequency.setValueAtTime(900, t);
    wf.frequency.linearRampToValueAtTime(380, t + T);
    wf.Q.value = 0.8;
    const wg = ctx.createGain();
    wg.gain.value = Math.min(1.4, closing / 10);
    w.connect(wf).connect(wg).connect(env);
    w.start(t, Math.random());
    w.stop(t + T + 0.05);
  }

  /** Switch the bus voice (engine, starter, doors, brakes). */
  setVoice(id: string) {
    this.voiceId = id;
    this.voice = BUS_VOICES[id] ?? BUS_VOICES.pahadi;
    const ctx = this.ctx;
    if (!ctx) return;
    this.engOsc1.type = this.voice.wave1;
    this.engOsc2.type = this.voice.wave2;
    this.engFilter.Q.setTargetAtTime(this.voice.q, ctx.currentTime, 0.05);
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

  // ---------------- recorded horns ----------------

  private async loadHorns(ctx: AudioContext) {
    await Promise.all(
      (Object.keys(HORN_CLIPS) as Exclude<HornId, 'synth'>[]).map(async (id) => {
        try {
          const res = await fetch(HORN_CLIPS[id].url);
          this.hornBufs.set(id, await ctx.decodeAudioData(await res.arrayBuffer()));
        } catch {
          /* missing / undecodable: that horn falls back to the synth */
        }
      }),
    );
  }

  /** Which horn the bus has (Settings). */
  setHorn(id: HornId) {
    if (id === this.hornId) return;
    this.hornOff();
    this.hornWas = false;
    this.hornId = id;
  }

  /** A short toot so you can hear the horn you just picked. */
  previewHorn() {
    const ctx = this.ctx;
    if (!ctx) return;
    if (ctx.state === 'suspended') void ctx.resume();
    const rec = this.hornBufs.get(this.hornId);
    if (!rec) {
      this.tone('square', 370, 370, 0.2, 0.01, 0.5);
      this.tone('square', 466, 466, 0.16, 0.01, 0.5);
      return;
    }
    this.hornOn(rec);
    setTimeout(() => this.hornOff(), 700);
  }

  /** Start the recorded horn: plays its attack, then loops the sustain for as long as you hold it. */
  private hornOn(buf: AudioBuffer) {
    const ctx = this.ctx!;
    this.hornOff();
    const clip = HORN_CLIPS[this.hornId as Exclude<HornId, 'synth'>];
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.loopStart = clip.loopStart;
    src.loopEnd = buf.duration;
    const gain = ctx.createGain();
    gain.gain.value = clip.gain;
    src.connect(gain).connect(this.master);
    src.start();
    this.hornSrc = { src, gain };
  }

  /** Let go of the horn: quick natural fade instead of a click. */
  private hornOff() {
    const h = this.hornSrc;
    if (!h || !this.ctx) return;
    this.hornSrc = null;
    const t = this.ctx.currentTime;
    h.gain.gain.cancelScheduledValues(t);
    h.gain.gain.setValueAtTime(h.gain.gain.value, t);
    h.gain.gain.linearRampToValueAtTime(0, t + 0.09);
    h.src.stop(t + 0.12);
  }

  /** Another vehicle honks: a short blast from a random real horn, quieter and duller with distance. */
  otherHorn(dist: number) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const bufs = [...this.hornBufs.values()];
    if (bufs.length) {
      const buf = bufs[Math.floor(Math.random() * bufs.length)];
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = 0.86 + Math.random() * 0.28; // every truck sounds a bit different
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = Math.max(700, 6000 - dist * 45);
      const g = ctx.createGain();
      const vol = Math.max(0.03, 0.38 - dist * 0.004);
      const t = ctx.currentTime;
      const len = 0.3 + Math.random() * 0.5;
      g.gain.setValueAtTime(vol, t);
      g.gain.setValueAtTime(vol, t + len);
      g.gain.linearRampToValueAtTime(0, t + len + 0.08);
      src.connect(lp).connect(g).connect(this.master);
      src.start(t, 0.1);
      src.stop(t + len + 0.1);
      // the classic Nepali double toot, sometimes
      if (Math.random() < 0.4) {
        const s2 = ctx.createBufferSource();
        s2.buffer = buf;
        s2.playbackRate.value = src.playbackRate.value;
        const g2 = ctx.createGain();
        g2.gain.setValueAtTime(vol, t + len + 0.15);
        g2.gain.setValueAtTime(vol, t + len + 0.45);
        g2.gain.linearRampToValueAtTime(0, t + len + 0.52);
        s2.connect(g2).connect(this.master);
        s2.start(t + len + 0.15, 0.1);
        s2.stop(t + len + 0.55);
      }
      return;
    }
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
