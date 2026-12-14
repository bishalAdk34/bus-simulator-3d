import type { BusId } from '../bus/busTypes';
import type { Progress } from './save';
import { OPEN_ROUTES, ROUTE_ORDER } from './routes';

/**
 * Career economy: the wallet, buying buses, upgrades, repairs, reputation,
 * route unlocks and the daily challenge. Pure functions over Progress so the
 * menus and the game share one set of rules.
 */
export type UpgradeKind = 'brakes' | 'engine' | 'suspension';
export type Upgrades = Record<UpgradeKind, number>; // 0..MAX_UPGRADE
export type Medal = 'bronze' | 'silver' | 'gold';

export const MAX_UPGRADE = 3;
export const UPGRADE_KINDS: UpgradeKind[] = ['brakes', 'engine', 'suspension'];
export const UPGRADE_INFO: Record<UpgradeKind, { icon: string; name: string; what: string }> = {
  brakes: { icon: '🛑', name: 'Brakes', what: 'Stronger and slower to overheat' },
  engine: { icon: '⚙', name: 'Engine', what: 'More pull up the ukalo' },
  suspension: { icon: '🛞', name: 'Suspension', what: 'Passengers feel fewer bumps' },
};
/** Cost of the next level (index = current level). */
export const UPGRADE_COST = [4000, 9000, 16000];

export const BUS_PRICE: Record<BusId, number> = { pahadi: 0, tata: 20000, hill: 45000, tourist: 80000 };
/** Reputation (stars) needed before a dealer will sell you the bus. */
export const BUS_REP: Record<BusId, number> = { pahadi: 0, tata: 0, hill: 2.5, tourist: 3.5 };

export const REPAIR_PER_POINT = 35; // rupees per health point
export const TOW_WEAR = 35; // health left after being towed home from a crash

const MEDAL_RATING: [Medal, number][] = [
  ['gold', 4.3],
  ['silver', 3.4],
  ['bronze', 2.5],
];

export function noUpgrades(): Upgrades {
  return { brakes: 0, engine: 0, suspension: 0 };
}

export function upgradesOf(p: Progress, id: BusId): Upgrades {
  return { ...noUpgrades(), ...(p.upgrades[id] ?? {}) };
}

export function owns(p: Progress, id: BusId): boolean {
  return p.ownedBuses.includes(id);
}

export function wearOf(p: Progress, id: BusId): number {
  return Math.round(p.busWear[id] ?? 100);
}

export function repairCost(p: Progress, id: BusId): number {
  return Math.ceil((100 - wearOf(p, id)) * REPAIR_PER_POINT);
}

/** Why a purchase is not possible, or null if it is. */
export function buyBlock(p: Progress, id: BusId): string | null {
  if (owns(p, id)) return 'Already yours';
  if (p.reputation < BUS_REP[id]) return `Needs ${BUS_REP[id]}★ reputation`;
  if (p.wallet < BUS_PRICE[id]) return 'Not enough money';
  return null;
}

export function buyBus(p: Progress, id: BusId): boolean {
  if (buyBlock(p, id)) return false;
  p.wallet -= BUS_PRICE[id];
  p.ownedBuses = [...p.ownedBuses, id];
  p.busWear[id] = 100;
  return true;
}

export function upgradeCost(p: Progress, id: BusId, k: UpgradeKind): number | null {
  const lv = upgradesOf(p, id)[k];
  return lv >= MAX_UPGRADE ? null : UPGRADE_COST[lv];
}

export function buyUpgrade(p: Progress, id: BusId, k: UpgradeKind): boolean {
  const cost = upgradeCost(p, id, k);
  if (cost == null || !owns(p, id) || p.wallet < cost) return false;
  p.wallet -= cost;
  const u = upgradesOf(p, id);
  u[k]++;
  p.upgrades = { ...p.upgrades, [id]: u };
  return true;
}

/** Repair as much as the wallet allows. Returns rupees spent. */
export function repair(p: Progress, id: BusId): number {
  const pts = Math.min(100 - wearOf(p, id), Math.floor(p.wallet / REPAIR_PER_POINT));
  if (pts <= 0) return 0;
  const cost = pts * REPAIR_PER_POINT;
  p.wallet -= cost;
  p.busWear[id] = wearOf(p, id) + pts;
  return cost;
}

/** Physics / comfort multipliers for a set of upgrades. */
export function upgradeMuls(u: Upgrades) {
  return {
    brakeDecel: 1 + 0.07 * u.brakes,
    brakeFade: 1 - 0.18 * u.brakes, // heat build-up (Phase 2 brake temperature)
    engineAccel: 1 + 0.08 * u.engine,
    comfort: 1 - 0.09 * u.suspension, // multiplies comfort loss
  };
}

/** 0..5 stars for one run. */
export function runRating(avgComfort: number, onTime: boolean, leftBehind: number, penalties: number): number {
  let r = (avgComfort / 100) * 3;
  if (onTime) r += 1;
  if (leftBehind === 0) r += 0.6;
  if (penalties < 300) r += 0.4;
  return Math.max(0, Math.min(5, r));
}

export function medalFor(rating: number): Medal | null {
  for (const [m, min] of MEDAL_RATING) if (rating >= min) return m;
  return null;
}

const MEDAL_RANK: Record<Medal, number> = { bronze: 1, silver: 2, gold: 3 };
export const MEDAL_ICON: Record<Medal, string> = { bronze: '🥉', silver: '🥈', gold: '🥇' };

/** Keep the better medal. Returns true if it improved. */
export function awardMedal(p: Progress, routeId: string, m: Medal | null): boolean {
  if (!m) return false;
  const cur = p.medals[routeId];
  if (cur && MEDAL_RANK[cur] >= MEDAL_RANK[m]) return false;
  p.medals = { ...p.medals, [routeId]: m };
  return true;
}

/** Reputation moves 30% of the way towards each run's rating. */
export function updateReputation(p: Progress, rating: number) {
  p.reputation = Math.round((p.reputation * 0.7 + rating * 0.3) * 100) / 100;
}

export function crashReputation(p: Progress) {
  p.reputation = Math.max(0, Math.round((p.reputation - 0.3) * 100) / 100);
}

export function stars(rep: number): string {
  const full = Math.floor(rep + 0.25);
  const half = rep - full >= 0.25 && full < 5;
  return '★'.repeat(full) + (half ? '½' : '') + '☆'.repeat(Math.max(0, 5 - full - (half ? 1 : 0)));
}

/** Real routes after the first OPEN_ROUTES open up as you build a career. Practice landscapes are always open. */
export function routeLock(p: Progress, id: string): string | null {
  const i = ROUTE_ORDER.indexOf(id);
  if (i < OPEN_ROUTES) return null;
  const needRuns = i === OPEN_ROUTES ? 2 : 4;
  const needRep = i === OPEN_ROUTES ? 0 : 3;
  if (p.routesCompleted < needRuns) return `Finish ${needRuns} routes to unlock`;
  if (p.reputation < needRep) return `Needs ${needRep}★ reputation`;
  return null;
}

// ---------------------------------------------------------------- daily challenge
export function todayKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Same road for everyone on a given day + route. */
export function dailyRoad(date: string, routeId: string): number {
  let h = 2166136261;
  for (const c of `${date}|${routeId}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return ((h >>> 0) % 99999) + 1;
}

/** ?daily=YYYY-MM-DD in the URL means this page is the daily challenge. */
export function dailyFromUrl(): string | null {
  try {
    const d = new URLSearchParams(location.search).get('daily');
    return d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null;
  } catch {
    return null;
  }
}
