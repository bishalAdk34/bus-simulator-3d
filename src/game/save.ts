import type { HornId } from '../audio/AudioEngine';
import type { Quality } from './config';
import type { BusId } from '../bus/busTypes';
import type { MapId } from './maps';
import { DEFAULT_ROUTE } from './routes';
import type { Medal, Upgrades } from './career';

/** Persistent settings + progress, stored in localStorage (always wrapped in try/catch). */
export type Departure = 'morning' | 'afternoon' | 'night';

export interface Settings {
  quality: Quality;
  steering: 'buttons' | 'wheel';
  transmission: 'auto' | 'manual';
  timeOfDay: Departure; // when the bus leaves; the sky follows the clock from there
  volume: number;
  showFps: boolean;
  bus: BusId;
  map: MapId; // legacy (landscape picker); the route decides the landscape now
  route: string; // real route id (routes.ts) or a practice landscape id
  musicVolume: number;
  voice: boolean; // conductor speaks (text-to-speech / recorded clips)
  horn: HornId; // recorded horn (src/assets/horns) or the synth one
}

export interface Progress {
  bestScore: number;
  totalMoney: number;
  routesCompleted: number;
  bestByRoute: Record<string, number>;
  // career
  wallet: number; // money you can spend in the garage
  ownedBuses: BusId[];
  upgrades: Partial<Record<BusId, Upgrades>>;
  busWear: Partial<Record<BusId, number>>; // bus health carried between runs (0..100)
  reputation: number; // 0..5 stars
  medals: Record<string, Medal>;
}

const SETTINGS_KEY = 'pahadi-bus.settings.v1';
const PROGRESS_KEY = 'pahadi-bus.progress.v1';

export function isMobile(): boolean {
  try {
    const q = new URLSearchParams(location.search);
    if (q.has('touch')) return q.get('touch') !== '0'; // ?touch=1 forces touch UI, ?touch=0 forces desktop
    const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    const touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    const ua = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
    return (coarse && touch) || ua;
  } catch {
    return false;
  }
}

function read<T>(key: string): Partial<T> | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Partial<T>) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable (private mode etc.) — ignore */
  }
}

export function loadSettings(): Settings {
  const mobile = isMobile();
  const def: Settings = {
    quality: mobile ? 'low' : 'high',
    steering: 'buttons',
    transmission: 'auto',
    timeOfDay: 'morning',
    volume: 0.8,
    showFps: import.meta.env.DEV,
    bus: 'pahadi',
    map: 'hills',
    route: DEFAULT_ROUTE,
    musicVolume: 0.7,
    voice: true,
    horn: 'air',
  };
  const s = read<Settings>(SETTINGS_KEY);
  const out = { ...def, ...(s ?? {}) };
  // older saves had a fixed look instead of a departure time
  const old = out.timeOfDay as string;
  if (old === 'day') out.timeOfDay = 'morning';
  else if (old === 'evening') out.timeOfDay = 'afternoon';
  else if (!['morning', 'afternoon', 'night'].includes(old)) out.timeOfDay = 'morning';
  return out;
}

export function saveSettings(s: Settings) {
  write(SETTINGS_KEY, s);
}

export function loadProgress(): Progress {
  const def: Progress = {
    bestScore: 0,
    totalMoney: 0,
    routesCompleted: 0,
    bestByRoute: {},
    wallet: 0,
    ownedBuses: ['pahadi'],
    upgrades: {},
    busWear: {},
    reputation: 2.5,
    medals: {},
  };
  const saved = read<Progress>(PROGRESS_KEY) ?? {};
  const p = { ...def, ...saved };
  // saves from before the career: everything earned so far goes in the wallet
  if (saved.wallet === undefined) p.wallet = saved.totalMoney ?? 0;
  if (!p.ownedBuses.includes('pahadi')) p.ownedBuses = ['pahadi', ...p.ownedBuses];
  return p;
}

export function saveProgress(p: Progress) {
  write(PROGRESS_KEY, p);
}
