import * as THREE from 'three';
import type { RoadPath } from '../road/RoadPath';
import type { VillageKind } from '../game/legs';
import { GeoBuilder, mat } from '../utils/geo';
import { activeMap } from '../game/maps';
import { Rng } from '../utils/rng';

/**
 * Every village on a route gets its own LOOK so no two stops look alike:
 * house colours and roofs, how the houses are laid out along the road, one
 * civic building that only this village has, the bus-shelter colour, and
 * whether there are haystacks and fields.
 *
 * Colours / roofs only apply to the generic hill houses; Mustang, Tharu and
 * Newar villages keep their own house styles but still vary in layout, civic
 * building and shelter.
 */
export type Layout = 'strip' | 'oneSide' | 'cluster' | 'scattered';
export type Civic = 'healthPost' | 'waterTank' | 'mobileTower' | 'football' | 'gumba' | 'cowShed' | 'temple' | 'none';

export interface VillageLook {
  name: string;
  walls?: string[];
  bands?: string[];
  roof?: 'tin' | 'slate' | 'thatch';
  roofCols?: string[];
  balcony?: number;
  floors3?: number;
  modern?: number; // share of concrete RCC buildings
  layout: Layout;
  shelter: string; // bus-shelter roof colour
  hay: boolean;
}

const LOOKS: Record<string, VillageLook> = {
  brickBazaar: { name: 'Brick bazaar, blue tin roofs', walls: ['#9a3f2c', '#8c4a32', '#93432f'], bands: ['#f1ece0'], roof: 'tin', roofCols: ['#3f6fa8', '#2f5f98'], balcony: 0.8, floors3: 0.65, modern: 0.15, layout: 'strip', shelter: '#3f6fa8', hay: false },
  concrete: { name: 'Concrete highway town', modern: 0.85, floors3: 0.5, walls: ['#9a3f2c'], bands: ['#f1ece0'], roof: 'tin', roofCols: ['#a8392f'], layout: 'strip', shelter: '#a8392f', hay: false },
  painted: { name: 'Painted houses, red roofs', walls: ['#7fb3d5', '#a9d18e', '#f2d388', '#e8a0b4', '#c9b7d6'], bands: ['#f4f1ea'], roof: 'tin', roofCols: ['#a8392f', '#b8452f'], balcony: 0.6, floors3: 0.3, layout: 'strip', shelter: '#2e7d4f', hay: false },
  whitewash: { name: 'Whitewashed, red-ochre base', walls: ['#f1ece0', '#ebe5d6'], bands: ['#a84c2c', '#b5562f'], roof: 'tin', roofCols: ['#8f9ca6', '#9aa3a8'], balcony: 0.5, floors3: 0.2, layout: 'cluster', shelter: '#8f9ca6', hay: false },
  stone: { name: 'Gurung stone and slate', walls: ['#8d8780', '#9a948a', '#7f7a72'], bands: ['#e9dfc6', '#d8d0bf'], roof: 'slate', roofCols: ['#5d5d63', '#6f6a64'], balcony: 0.35, floors3: 0.05, layout: 'cluster', shelter: '#6f6a64', hay: true },
  ochre: { name: 'Magar red-ochre and thatch', walls: ['#b5562f', '#c2703c', '#a84c2c'], bands: ['#f1ece0'], roof: 'thatch', roofCols: [], balcony: 0.15, floors3: 0, layout: 'scattered', shelter: '#7b5a36', hay: true },
  farm: { name: 'Yellow farmhouses, green tin', walls: ['#d9a441', '#c98b3c', '#e0b25a'], bands: ['#7d5a3a'], roof: 'tin', roofCols: ['#4f8a4a', '#3f7a3a'], balcony: 0.3, floors3: 0.05, layout: 'oneSide', shelter: '#4f8a4a', hay: true },
};

/** Looks for the other house styles (walls / bands / roof colours read by their generators). */
const CULTURE: Record<'tharu' | 'newar' | 'mustang', VillageLook[]> = {
  tharu: [
    { name: 'Tharu mud and golden thatch', walls: ['#c99d6b', '#d2a877'], bands: ['#f1ece0'], roof: 'thatch', roofCols: ['#c29c4a', '#b8923f'], layout: 'scattered', shelter: '#7b5a36', hay: true },
    { name: 'Concrete Terai bazaar', modern: 0.85, layout: 'strip', shelter: '#a8392f', hay: false },
    { name: 'Whitewashed mud, red band, dark thatch', walls: ['#efe8d8', '#e6dfcc'], bands: ['#a84c2c'], roof: 'thatch', roofCols: ['#8f7a3c', '#7f6c34'], layout: 'oneSide', shelter: '#2e7d4f', hay: true },
    { name: 'Blue-washed houses, tin roofs', walls: ['#8fb3c9', '#a9c4d4'], bands: ['#f4f1ea'], roof: 'tin', roofCols: ['#8f9ca6', '#3f6fa8'], layout: 'strip', shelter: '#3f6fa8', hay: false },
    { name: 'Red-earth walls, thatch', walls: ['#a85a3a', '#b4623c'], bands: ['#f1ece0'], roof: 'thatch', roofCols: ['#b8923f'], layout: 'cluster', shelter: '#d4a017', hay: true },
    { name: 'Green-washed, red tin', walls: ['#a9c79a', '#b8d1a6'], bands: ['#8a5a3a'], roof: 'tin', roofCols: ['#a8392f'], layout: 'scattered', shelter: '#a8392f', hay: true },
  ],
  newar: [
    { name: 'Dark brick, tile roofs', walls: ['#8f3822', '#9c3d26'], layout: 'strip', shelter: '#7a2e22', hay: false },
    { name: 'Light brick bazaar', walls: ['#b4583a', '#c0603e'], layout: 'strip', shelter: '#3f6fa8', hay: false, modern: 0.3 },
    { name: 'Plastered white townhouses', walls: ['#ece6d8', '#e2dccc'], layout: 'cluster', shelter: '#8f9ca6', hay: true },
    { name: 'Ochre farmhouses', walls: ['#c98b3c', '#d9a441'], layout: 'oneSide', shelter: '#2e7d4f', hay: true },
    { name: 'Concrete edge of town', modern: 0.8, layout: 'strip', shelter: '#a8392f', hay: false },
  ],
  mustang: [
    { name: 'Whitewashed Thakali', walls: ['#f2eee5', '#f4f1ea'], layout: 'strip', shelter: '#7a2e22', hay: false },
    { name: 'Grey stone', walls: ['#b9ab98', '#a89a86'], layout: 'cluster', shelter: '#6f6a64', hay: true },
    { name: 'Ochre-washed', walls: ['#d8c3a0', '#cdb48c'], layout: 'scattered', shelter: '#9a3a24', hay: true },
    { name: 'Red-plastered gompa village', walls: ['#b0584a', '#f2eee5'], layout: 'oneSide', shelter: '#7a2e22', hay: false },
  ],
};

/** Which looks suit each kind of village, best first. */
const PREFS: Record<VillageKind, string[]> = {
  bazaar: ['brickBazaar', 'concrete', 'painted', 'whitewash'],
  town: ['concrete', 'brickBazaar', 'painted', 'whitewash'],
  pass: ['stone', 'whitewash', 'farm', 'brickBazaar'],
  forest: ['ochre', 'stone', 'farm', 'whitewash'],
  riverside: ['farm', 'painted', 'whitewash', 'concrete'],
  hamlet: ['ochre', 'farm', 'stone', 'whitewash'],
  orchard: ['whitewash', 'farm', 'painted', 'stone'],
};

const LAYOUTS: Layout[] = ['strip', 'oneSide', 'cluster', 'scattered'];
const SHELTERS = ['#3f6fa8', '#a8392f', '#2e7d4f', '#d4a017', '#8f9ca6', '#7b5a36'];

const cache = new WeakMap<RoadPath, VillageLook[]>();
const civicCache = new WeakMap<RoadPath, Civic[]>();

/** Looks for every stop of this road (deterministic, no repeats while there are fresh ones). */
export function villageLooks(path: RoadPath): VillageLook[] {
  let looks = cache.get(path);
  if (looks) return looks;
  const hill = activeMap().houses === 'hill';
  const rng = new Rng(activeMap().seed * 31 + path.stops.length * 7);
  const used = new Set<string>();
  looks = path.stops.map((_, k) => {
    const vs = path.villageStyles[k];
    const kind = vs?.kind ?? 'hamlet';
    if (hill) {
      const prefs = PREFS[kind];
      const all = Object.keys(LOOKS);
      const pool = prefs.filter((x) => !used.has(x));
      // usually the best fit, sometimes the second, so two maps don't get the same villages in the same order
      const pick = pool.length ? pool[pool.length > 1 && rng.chance(0.5) ? 1 : 0] : all.find((x) => !used.has(x)) ?? prefs[k % prefs.length];
      used.add(pick);
      if (used.size >= all.length) used.clear();
      return LOOKS[pick];
    }
    const list = CULTURE[activeMap().houses as 'tharu' | 'newar' | 'mustang'];
    if (list) return list[(k + rng.int(0, 1) * 0) % list.length];
    const layout = kind === 'town' || kind === 'bazaar' ? 'strip' : LAYOUTS[(k + 1) % LAYOUTS.length];
    return { name: layout, layout, shelter: SHELTERS[k % SHELTERS.length], hay: kind === 'hamlet' || kind === 'forest' } as VillageLook;
  });
  cache.set(path, looks);
  return looks;
}

/** One civic building per village, never the same twice in a row on a route. */
export function villageCivics(path: RoadPath): Civic[] {
  let c = civicCache.get(path);
  if (c) return c;
  const houses = activeMap().houses;
  const options: Civic[] =
    houses === 'mustang'
      ? ['gumba', 'waterTank', 'healthPost', 'mobileTower', 'cowShed', 'football']
      : houses === 'tharu'
        ? ['healthPost', 'football', 'waterTank', 'cowShed', 'temple', 'mobileTower']
        : houses === 'newar'
          ? ['temple', 'healthPost', 'mobileTower', 'waterTank', 'football', 'cowShed']
          : ['healthPost', 'mobileTower', 'gumba', 'football', 'waterTank', 'cowShed', 'temple'];
  c = path.stops.map((st, k) => (k === 0 || k === path.stops.length - 1 ? options[(k + 2) % options.length] : options[(k - 1) % options.length]));
  civicCache.set(path, c);
  return c;
}

// ---------------- civic buildings (local frame: +z toward the road) ----------------

export function civicGeometry(kind: Civic, rng: Rng): { geo: THREE.BufferGeometry; e: number; side: 1 | -1; sign?: [string, string, string] } | null {
  const g = new GeoBuilder();
  switch (kind) {
    case 'healthPost': {
      g.box(10, 0.4, 6, 0, 0.2, 0, '#9a948a');
      g.box(9.6, 3.0, 5.6, 0, 1.9, 0, '#f4f4f0');
      g.box(9.7, 0.6, 5.7, 0, 0.7, 0, '#2e8b57');
      for (let x = -3.5; x <= 3.5; x += 2.3) g.box(1.1, 1.0, 0.08, x, 2.0, 2.82, '#2c3e48');
      g.box(1.1, 2.1, 0.08, 0.9, 1.45, 2.82, '#6b4426');
      g.box(10.4, 0.12, 6.8, 0, 3.5, 0, '#a8392f', 0.1);
      // red cross on the wall
      g.box(1.2, 0.35, 0.06, -2.6, 2.9, 2.85, '#d62828').box(0.35, 1.2, 0.06, -2.6, 2.9, 2.85, '#d62828');
      return { geo: g.build(), e: 6.5, side: 1, sign: ['स्वास्थ्य चौकी', 'HEALTH POST', '#2e8b57'] };
    }
    case 'waterTank': {
      for (const x of [-1.6, 1.6]) for (const z of [-1.6, 1.6]) g.box(0.4, 8, 0.4, x, 4, z, '#a59d90');
      for (const y of [3, 6]) g.box(3.6, 0.25, 3.6, 0, y, 0, '#a59d90');
      g.cyl(2.6, 2.4, 3.2, 14, 0, 9.6, 0, '#c8c2b4');
      g.cyl(2.7, 2.7, 0.3, 14, 0, 11.3, 0, '#8a857c');
      g.box(0.15, 9, 0.15, 2.0, 4.5, 2.0, '#555'); // ladder rail
      return { geo: g.build(), e: 7, side: 1, sign: ['खानेपानी', 'DRINKING WATER TANK', '#1f4fa0'] };
    }
    case 'mobileTower': {
      const H = 26;
      for (const [x, z] of [[-1.5, -1.5], [1.5, -1.5], [-1.5, 1.5], [1.5, 1.5]]) {
        const leg = new THREE.CylinderGeometry(0.06, 0.1, H, 4);
        g.add(leg, '#9aa3a8', mat(x * 0.6, H / 2, z * 0.6, Math.atan2(z * 0.4, H) * -1, 0, Math.atan2(x * 0.4, H)));
      }
      for (let y = 2; y < H; y += 3) {
        const w = 3 * (1 - (y / H) * 0.6);
        g.box(w, 0.08, 0.08, 0, y, w / 2, y % 6 < 3 ? '#d62828' : '#f4f4f4').box(w, 0.08, 0.08, 0, y, -w / 2, '#9aa3a8');
        g.box(0.08, 0.08, w, w / 2, y, 0, '#9aa3a8').box(0.08, 0.08, w, -w / 2, y, 0, '#9aa3a8');
      }
      for (let k = 0; k < 3; k++) g.box(0.3, 1.4, 0.15, Math.cos(k * 2.1) * 0.7, H - 1.5, Math.sin(k * 2.1) * 0.7, '#e8e8e8');
      g.cyl(0.5, 0.5, 0.15, 10, 0.9, H - 3.5, 0, '#e8e8e8', Math.PI / 2);
      g.box(2.6, 2.3, 2.2, 3.4, 1.15, 0, '#d8d4cc'); // equipment hut
      g.box(2.8, 0.12, 2.4, 3.4, 2.35, 0, '#8f9ca6');
      return { geo: g.build(), e: 6, side: 1, sign: ['मोबाइल टावर', 'NTC / NCELL TOWER', '#c0392b'] };
    }
    case 'football': {
      g.box(22, 0.12, 12, 0, 0.06, 0, '#9a8565'); // dusty ground
      g.box(0.12, 0.02, 12, 0, 0.13, 0, '#f4f4f0');
      for (const x of [-11, 11]) {
        g.box(0.12, 2.2, 0.12, x, 1.1, -2.2, '#f4f4f0').box(0.12, 2.2, 0.12, x, 1.1, 2.2, '#f4f4f0');
        g.box(0.12, 0.12, 4.5, x, 2.2, 0, '#f4f4f0');
      }
      g.ico(0.18, 0, 3, 0.25, 1, '#f4f4f0');
      return { geo: g.build(), e: 4.5, side: -1 };
    }
    case 'gumba': {
      g.box(9, 0.6, 8, 0, 0.3, 0, '#a59d90');
      g.box(8, 5, 7, 0, 3.1, 0, '#f3efe6');
      g.box(8.1, 0.8, 7.1, 0, 5.2, 0, '#8e2a1e'); // red band under the roof
      g.add(new THREE.ConeGeometry(1, 1, 4), '#d4a017', mat(0, 6.6, 0, 0, Math.PI / 4, 0).multiply(new THREE.Matrix4().makeScale(6.6, 1.8, 6.0)));
      g.cyl(0.2, 0.35, 1.0, 8, 0, 8.0, 0, '#e3b52a');
      g.box(1.6, 2.6, 0.12, 0, 1.9, 3.52, '#8e2a1e');
      for (let k = 0; k < 8; k++) g.cyl(0.2, 0.2, 0.5, 8, -3.2 + k * 0.9, 1.0, 3.9, '#d4a017'); // prayer wheels
      for (const x of [-3, 3]) g.box(0.9, 1.1, 0.1, x, 3.4, 3.52, '#2c3e48');
      return { geo: g.build(), e: 7.5, side: 1, sign: ['गुम्बा', 'MONASTERY', '#8e2a1e'] };
    }
    case 'cowShed': {
      for (const x of [-3, 3]) for (const z of [-1.8, 1.8]) g.box(0.18, 2.2, 0.18, x, 1.1, z, '#5a3b25');
      g.add(new THREE.ConeGeometry(1, 1, 4), '#b8923f', mat(0, 2.9, 0, 0, Math.PI / 4, 0).multiply(new THREE.Matrix4().makeScale(5.2, 1.6, 3.4)));
      for (let k = 0; k < 2; k++) {
        const x = -1.4 + k * 2.8;
        const col = k ? '#2a2420' : '#3b2f28';
        g.box(1.8, 0.9, 0.8, x, 1.0, 0, col); // buffalo body
        g.box(0.5, 0.5, 0.5, x + 1.1, 1.15, 0, col);
        g.box(0.6, 0.08, 0.1, x + 1.2, 1.45, 0, '#bbb'); // horns
        for (const lx of [-0.65, 0.65]) for (const lz of [-0.28, 0.28]) g.box(0.16, 0.6, 0.16, x + lx, 0.3, lz, col);
      }
      g.cone(1.3, 2.6, 8, 5.2, 1.3, 0.5, '#c9a24a'); // haystack
      return { geo: g.build(), e: 5, side: rng.chance(0.5) ? 1 : -1 };
    }
    case 'temple': {
      g.box(6, 0.8, 6, 0, 0.4, 0, '#8d8780');
      g.box(3.4, 3.2, 3.4, 0, 2.4, 0, '#f2e6c8');
      g.box(1.0, 1.9, 0.1, 0, 1.75, 1.72, '#8e2a1e');
      g.add(new THREE.ConeGeometry(1, 1, 4), '#e8dcc0', mat(0, 5.6, 0, 0, Math.PI / 4, 0).multiply(new THREE.Matrix4().makeScale(2.6, 3.4, 2.6))); // shikhara
      g.cyl(0.12, 0.25, 0.8, 6, 0, 7.6, 0, '#d4a017');
      g.box(0.05, 1.2, 0.05, 0, 8.4, 0, '#777');
      g.box(0.7, 0.5, 0.02, 0.35, 8.7, 0, '#ff8c1a'); // flag
      for (const x of [-2.2, 2.2]) g.box(0.08, 1.6, 0.08, x, 1.6, 2.4, '#5a3b25').box(0.12, 0.3, 0.12, x, 1.1, 2.4, '#b08a2c'); // bells
      return { geo: g.build(), e: 5.5, side: -1, sign: ['मन्दिर', 'TEMPLE', '#c0392b'] };
    }
    default:
      return null;
  }
}
