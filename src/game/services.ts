import type { RoadPath, StopInfo } from '../road/RoadPath';
import { BREAK_INFO } from './routes';

/** What a driver can find at a stop along the route. */
export interface StopServices {
  /** index into path.stops */
  index: number;
  stop: StopInfo;
  /** every village stop has a tea shop; hotel stops also have a row of khaja / khana eateries */
  food: 'tea-shop' | NonNullable<StopInfo['break']>;
  fuel: boolean;
  mechanic: boolean;
}

/** Arc-length offsets (m past the stop) of the roadside buildings, shared by scenery and markers. */
export const SERVICE_SPOTS = {
  teaShop: 16, // hill side
  hotelRow: 32, // hill side, centre of the two eateries at +27 and +37
  pump: 24, // valley side: centre of the pump forecourt (clear of the stop sign at +9 and a bridge at +40)
  pumpHalf: 11, // half the length the pump + mechanic shed take up along the road
  bayHalf: 9, // the bus counts as parked at the pump this close to its centre (the PETROL box)
  reach: 36, // from the stop box to here the bus is beside the stop's shops
};

const cache = new WeakMap<StopInfo[], StopServices[]>();

/**
 * Services at each stop between the start and the end. Petrol pumps (with a
 * roadside mechanic) stand at the hotel stops and at the town nearest the
 * middle of the route.
 */
export function serviceStops(path: RoadPath): StopServices[] {
  const st = path.stops;
  const hit = cache.get(st);
  if (hit) return hit;
  const pumps = new Set<number>();
  st.forEach((x, k) => k > 0 && k < st.length - 1 && x.break && pumps.add(k));
  let mid = -1;
  let best = 1e9;
  st.forEach((x, k) => {
    if (k === 0 || k === st.length - 1) return;
    const d = Math.abs(x.s - path.length / 2);
    if (d < best) {
      best = d;
      mid = k;
    }
  });
  if (mid > 0) pumps.add(mid);
  const out: StopServices[] = [];
  for (let k = 1; k < st.length - 1; k++) {
    out.push({ index: k, stop: st[k], food: st[k].break ?? 'tea-shop', fuel: pumps.has(k), mechanic: pumps.has(k) });
  }
  cache.set(st, out);
  return out;
}

/** Stop indices with a petrol pump. */
export function pumpStopSet(path: RoadPath): Set<number> {
  return new Set(serviceStops(path).filter((x) => x.fuel).map((x) => x.index));
}

/** Icon and short labels for a stop's food. */
export function foodLabel(food: StopServices['food']): { icon: string; ne: string; en: string } {
  if (food === 'tea-shop') return { icon: '☕', ne: 'चिया पसल', en: 'Chai' };
  const b = BREAK_INFO[food];
  return { icon: b.icon, ne: food === 'tea' ? 'चिया पसल' : food === 'snack' ? 'खाजा घर' : 'खाना घर', en: food === 'tea' ? 'Chai' : food === 'snack' ? 'Khaja' : 'Khana' };
}
