import type { AudioEngine } from './AudioEngine';
import type { StoredSong } from './songStore';

/**
 * The bus stereo. Stations:
 *   Off → "Bus FM" (built-in synth: madal + bansuri over a drone) → your songs.
 *
 * Your songs come from two places:
 *  - added in the game (Settings → My songs, or dropped onto the window), kept in
 *    the browser (see songStore.ts) and handed over with setUserSongs();
 *  - .mp3 / .ogg / .m4a files in src/assets/music/, bundled at build time.
 *
 * Everything goes through a small "bus speaker" chain (band-limited, slightly
 * overdriven) that is clear in the cabin and muffled from the chase camera.
 */
interface Track {
  key: string; // stable identity, to keep playing the same song when the list changes
  name: string;
  url: string;
}

const BUNDLED: Track[] = Object.entries(
  import.meta.glob('../assets/music/*.{mp3,ogg,m4a,wav}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>,
)
  .map(([path, url]) => ({
    key: `b:${path}`,
    name: decodeURIComponent(path.split('/').pop()!.replace(/\.[^.]+$/, '')).replace(/[_-]+/g, ' '),
    url,
  }))
  .sort((a, b) => a.name.localeCompare(b.name));

// ---- Bus FM: an original folk-style tune ----
const BPM = 96;
const EIGHTH = 60 / BPM / 2;
// kaharwa-style madal pattern over 8 eighths: D = dhin (bass+slap), g = soft bass, n = mid, t = slap, k = soft slap
const MADAL = ['D', 'g', 'n', 't', 'n', 'k', 'D', 'n'];
// D major pentatonic (Sa Re Ga Pa Dha Sa' Re'), semitones from D4
const SCALE = [0, 2, 4, 7, 9, 12, 14];
const D4 = 293.66;
// [scale index, length in eighths]; -1 = rest. Four 2-bar phrases: A B C B
const A: [number, number][] = [[2, 2], [3, 1], [4, 1], [3, 2], [2, 2], [1, 1], [2, 1], [3, 2], [2, 4]];
const B: [number, number][] = [[4, 2], [5, 1], [4, 1], [3, 2], [4, 2], [3, 1], [2, 1], [1, 2], [0, 4]];
const C: [number, number][] = [[0, 1], [1, 1], [2, 2], [2, 1], [3, 1], [4, 2], [3, 1], [2, 1], [3, 2], [1, 4]];
const D: [number, number][] = [[5, 2], [6, 1], [5, 1], [4, 2], [-1, 2], [4, 1], [3, 1], [2, 2], [3, 4]];
const MELODY = [...A, ...B, ...C, ...B, ...A, ...D, ...C, ...B];

export class Radio {
  station = -1; // -1 off, 0 Bus FM, 1.. = tracks[station - 1]
  private tracks: Track[] = [...BUNDLED];
  private userUrls = new Map<string, string>();
  private input: GainNode | null = null;
  private out: GainNode | null = null;
  private muffle: BiquadFilterNode | null = null;
  private drone: { gain: GainNode; oscs: OscillatorNode[] } | null = null;
  private el: HTMLAudioElement | null = null;
  private elSrc: MediaElementAudioSourceNode | null = null;
  private nextT = 0; // next eighth to schedule (ctx time)
  private step = 0; // eighth counter
  private melIdx = 0;
  private melLeft = 0; // eighths left on the current melody note
  private volume = 0.7;
  private duck = 1;
  private suspended = false;
  onTrackEnd?: () => void;

  constructor(private audio: AudioEngine) {}

  get trackCount() {
    return this.tracks.length;
  }

  /** Jump straight to a song added in the game. Returns the new label. */
  playUserSong(id: string): string | null {
    const k = this.tracks.findIndex((t) => t.key === `u:${id}`);
    if (k < 0) return this.label;
    this.setStation(k + 1);
    return this.label;
  }

  /** Replace the in-game songs (from songStore). Keeps the current song playing if it is still there. */
  setUserSongs(songs: StoredSong[]) {
    const cur = this.station > 0 ? this.tracks[this.station - 1]?.key : null;
    // reuse the blob URL of songs that stay (the playing one must not lose its source)
    const keep = new Map<string, string>();
    const user: Track[] = songs.map((sg) => {
      const key = `u:${sg.id}`;
      const url = this.userUrls.get(key) ?? URL.createObjectURL(sg.blob);
      keep.set(key, url);
      return { key, name: sg.name, url };
    });
    for (const [k, u] of this.userUrls) if (!keep.has(k)) URL.revokeObjectURL(u);
    this.userUrls = keep;
    this.tracks = [...user, ...BUNDLED];
    if (cur == null) return;
    const k = this.tracks.findIndex((t) => t.key === cur);
    if (k >= 0) {
      this.station = k + 1; // same song, maybe at a new position
    } else {
      // the playing song was removed: go to the next one, or Bus FM if none are left
      this.station = this.tracks.length ? Math.min(this.station, this.tracks.length) : 0;
      if (this.input) this.apply();
    }
  }

  get on() {
    return this.station >= 0;
  }

  get label(): string | null {
    if (this.station < 0) return null;
    if (this.station === 0) return 'Bus FM · मादल र बाँसुरी';
    return this.tracks[this.station - 1]?.name ?? null;
  }

  private ensure(): boolean {
    const ctx = this.audio.ctx;
    if (!ctx) return false;
    if (this.input) return true;
    this.input = ctx.createGain();
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 160;
    const peak = ctx.createBiquadFilter();
    peak.type = 'peaking';
    peak.frequency.value = 1400;
    peak.Q.value = 0.8;
    peak.gain.value = 4;
    this.muffle = ctx.createBiquadFilter();
    this.muffle.type = 'lowpass';
    this.muffle.frequency.value = 5200;
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < curve.length; i++) {
      const x = (i / (curve.length - 1)) * 2 - 1;
      curve[i] = Math.tanh(x * 1.6) / Math.tanh(1.6);
    }
    shaper.curve = curve;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.input.connect(hp).connect(peak).connect(shaper).connect(this.muffle).connect(this.out).connect(this.audio.master);
    return true;
  }

  /** Off → Bus FM → track 1 → … → Off. Returns the new label (null = off). */
  cycle(): string | null {
    if (!this.ensure()) return null;
    const n = this.tracks.length;
    this.station = this.station + 1 > n ? -1 : this.station + 1;
    this.apply();
    return this.label;
  }

  setStation(st: number) {
    if (!this.ensure()) return;
    this.station = Math.max(-1, Math.min(this.tracks.length, st));
    this.apply();
  }

  private apply() {
    const ctx = this.audio.ctx!;
    // stop whatever was playing
    if (this.el) this.el.pause();
    this.stopDrone();
    if (this.station === 0) {
      this.nextT = ctx.currentTime + 0.15;
      this.step = 0;
      this.melIdx = 0;
      this.melLeft = 0;
      this.startDrone();
    } else if (this.station > 0) {
      const t = this.tracks[this.station - 1];
      if (!this.el) {
        this.el = new Audio();
        this.el.crossOrigin = 'anonymous';
        this.el.addEventListener('ended', () => {
          // next song (stay on your playlist; wrap around)
          if (this.station > 0) {
            this.station = (this.station % this.tracks.length) + 1;
            this.apply();
            this.onTrackEnd?.();
          }
        });
        this.elSrc = ctx.createMediaElementSource(this.el);
        this.elSrc.connect(this.input!);
      }
      this.el.src = t.url;
      if (!this.suspended) void this.el.play().catch(() => {});
    }
  }

  setVolume(v: number) {
    this.volume = v;
  }

  /** Pause with the game (menus, pause screen). */
  suspend() {
    this.suspended = true;
    this.el?.pause();
  }

  resume() {
    if (!this.suspended) return;
    this.suspended = false;
    if (this.station > 0) void this.el?.play().catch(() => {});
    const ctx = this.audio.ctx;
    if (ctx && this.station === 0) this.nextT = ctx.currentTime + 0.1;
  }

  /** Turn off (end of run / main menu). */
  off() {
    if (this.station < 0) return;
    this.station = -1;
    if (this.input) this.apply();
  }

  /**
   * Per frame. `cabin` = listening from inside (clear), else muffled;
   * `talking` ducks the music under the conductor.
   */
  update(dt: number, cabin: boolean, talking: boolean) {
    const ctx = this.audio.ctx;
    if (!ctx || !this.out || !this.muffle) return;
    const t = ctx.currentTime;
    this.duck += ((talking ? 0.3 : 1) - this.duck) * Math.min(1, dt * 6);
    const level = this.station < 0 || this.suspended ? 0 : this.volume * (cabin ? 0.55 : 0.3) * this.duck;
    this.out.gain.setTargetAtTime(level, t, 0.08);
    this.muffle.frequency.setTargetAtTime(cabin ? 5200 : 1500, t, 0.15);
    if (this.station === 0 && !this.suspended && ctx.state === 'running') this.schedule(ctx);
  }

  // ---------------- Bus FM synth ----------------
  private schedule(ctx: AudioContext) {
    if (this.nextT < ctx.currentTime - 0.2) this.nextT = ctx.currentTime + 0.05; // fell behind (tab hidden)
    while (this.nextT < ctx.currentTime + 0.35) {
      const at = this.nextT;
      const hit = MADAL[this.step % MADAL.length];
      const swing = this.step % 2 === 1 ? EIGHTH * 0.08 : 0;
      this.madal(hit, at + swing);
      if (this.melLeft <= 0) {
        const [deg, len] = MELODY[this.melIdx % MELODY.length];
        this.melIdx++;
        this.melLeft = len;
        if (deg >= 0) this.flute(D4 * Math.pow(2, SCALE[deg] / 12), at, len * EIGHTH);
      }
      this.melLeft--;
      this.step++;
      this.nextT += EIGHTH;
    }
  }

  private env(peak: number, at: number, attack: number, decay: number): GainNode {
    const ctx = this.audio.ctx!;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(peak, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
    g.connect(this.input!);
    return g;
  }

  private drum(f0: number, f1: number, peak: number, at: number, decay: number, type: OscillatorType = 'sine') {
    const ctx = this.audio.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, at);
    o.frequency.exponentialRampToValueAtTime(f1, at + decay);
    o.connect(this.env(peak, at, 0.004, decay));
    o.start(at);
    o.stop(at + decay + 0.05);
  }

  private slap(peak: number, at: number, freq = 2600) {
    const ctx = this.audio.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.audio.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = 1.4;
    src.connect(f).connect(this.env(peak, at, 0.002, 0.07));
    src.start(at, Math.random());
    src.stop(at + 0.12);
  }

  private madal(hit: string, at: number) {
    switch (hit) {
      case 'D':
        this.drum(120, 62, 0.75, at, 0.32);
        this.slap(0.25, at);
        break;
      case 'g':
        this.drum(105, 70, 0.35, at, 0.2);
        break;
      case 'n':
        this.drum(330, 290, 0.22, at, 0.11, 'triangle');
        break;
      case 't':
        this.slap(0.4, at, 3200);
        this.drum(520, 480, 0.12, at, 0.06, 'triangle');
        break;
      case 'k':
        this.slap(0.18, at, 2200);
        break;
    }
  }

  /** Bansuri-ish note: sine + a touch of triangle, breathy attack, vibrato. */
  private flute(freq: number, at: number, dur: number) {
    const ctx = this.audio.ctx!;
    const len = Math.max(0.15, dur * 0.95);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.22, at + 0.05);
    g.gain.setValueAtTime(0.2, at + len * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    g.connect(this.input!);
    const vib = ctx.createOscillator();
    vib.frequency.value = 5.3;
    const vibG = ctx.createGain();
    vibG.gain.setValueAtTime(0, at);
    vibG.gain.linearRampToValueAtTime(freq * 0.007, at + Math.min(0.35, len * 0.6)); // vibrato swells in
    vib.connect(vibG);
    for (const [type, mul, lvl] of [
      ['sine', 1, 1],
      ['triangle', 2, 0.12],
    ] as [OscillatorType, number, number][]) {
      const o = ctx.createOscillator();
      o.type = type;
      // slide up into the note (meend)
      o.frequency.setValueAtTime(freq * mul * 0.985, at);
      o.frequency.exponentialRampToValueAtTime(freq * mul, at + 0.06);
      vibG.connect(o.frequency);
      const og = ctx.createGain();
      og.gain.value = lvl;
      o.connect(og).connect(g);
      o.start(at);
      o.stop(at + len + 0.05);
    }
    vib.start(at);
    vib.stop(at + len + 0.05);
    // breath
    const src = ctx.createBufferSource();
    src.buffer = this.audio.noise;
    const bf = ctx.createBiquadFilter();
    bf.type = 'bandpass';
    bf.frequency.value = freq * 3;
    bf.Q.value = 2;
    src.connect(bf).connect(this.env(0.05, at, 0.01, 0.12));
    src.start(at, Math.random());
    src.stop(at + 0.2);
  }

  private startDrone() {
    const ctx = this.audio.ctx!;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.05, ctx.currentTime + 1.2);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 700;
    gain.connect(lp).connect(this.input!);
    const oscs = [D4 / 2, (D4 / 2) * 1.5, D4].map((f, k) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.value = (k - 1) * 4;
      const og = ctx.createGain();
      og.gain.value = k === 2 ? 0.3 : 0.6;
      o.connect(og).connect(gain);
      o.start();
      return o;
    });
    this.drone = { gain, oscs };
  }

  private stopDrone() {
    const d = this.drone;
    if (!d) return;
    const ctx = this.audio.ctx!;
    d.gain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.1);
    for (const o of d.oscs) o.stop(ctx.currentTime + 0.6);
    this.drone = null;
  }
}
