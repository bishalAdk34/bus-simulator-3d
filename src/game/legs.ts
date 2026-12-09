/**
 * Every stretch of road between two stops ("leg") has its own character:
 * ukalo (climb) with ghumtis (hairpins), oralo (descent), forest, ridge,
 * river flats, gorge… and every village has its own look.
 * The road generator, terrain, vegetation and villages all read these.
 */
export type LegKind = 'climb' | 'descent' | 'forest' | 'ridge' | 'riverside' | 'gorge' | 'terraces' | 'plains';

export interface LegStyle {
  kind: LegKind;
  title: string; // shown when the leg starts
  titleNe: string;
  grade: [number, number]; // signed grade range (+ = uphill)
  hairpin: number; // chance a bend is a ghumti (near-hairpin)
  maxHeadingDeg: number; // how far bends swing from the valley direction
  curveR: [number, number];
  straight: [number, number];
  narrow: number; // share of the leg with narrow road
  forest: number;
  terraces: number;
  slides: number; // landslide patches
  guard: number; // walls/posts along the edge
  hillScale: number; // 1 = mountainside above the road, ~0.15 = ridge (drops both sides)
  depth: number; // river below the road (m)
  floor: number; // 1 = wide flat valley floor (river flats)
  cut: number; // vertical rock cut on the hill side
  plain: number; // 1 = flat country on both sides (Terai)
  tea: number; // 1 = slopes covered in tea-garden rows
}

type LegPreset = Omit<LegStyle, 'kind' | 'title' | 'titleNe'>;

export const LEG_PRESETS: Record<LegKind, LegPreset> = {
  climb: { grade: [0.06, 0.1], hairpin: 0.55, maxHeadingDeg: 82, curveR: [28, 80], straight: [8, 35], narrow: 0.2, forest: 0.65, terraces: 0.45, slides: 0.25, guard: 1, hillScale: 1, depth: 140, floor: 0, cut: 0.15, plain: 0, tea: 0 },
  descent: { grade: [-0.1, -0.06], hairpin: 0.5, maxHeadingDeg: 82, curveR: [28, 85], straight: [8, 35], narrow: 0.2, forest: 0.55, terraces: 0.7, slides: 0.3, guard: 1, hillScale: 1, depth: 130, floor: 0, cut: 0.15, plain: 0, tea: 0 },
  forest: { grade: [-0.045, 0.05], hairpin: 0.12, maxHeadingDeg: 60, curveR: [40, 120], straight: [12, 50], narrow: 0.5, forest: 1.25, terraces: 0.0, slides: 0.05, guard: 0.6, hillScale: 1, depth: 160, floor: 0, cut: 0, plain: 0, tea: 0 },
  ridge: { grade: [-0.02, 0.025], hairpin: 0.0, maxHeadingDeg: 26, curveR: [130, 320], straight: [40, 140], narrow: 0.05, forest: 0.35, terraces: 0.5, slides: 0, guard: 0.25, hillScale: 0.15, depth: 210, floor: 0, cut: 0, plain: 0, tea: 0 },
  riverside: { grade: [-0.012, 0.02], hairpin: 0.0, maxHeadingDeg: 34, curveR: [90, 300], straight: [30, 120], narrow: 0.08, forest: 0.45, terraces: 0.85, slides: 0, guard: 0.35, hillScale: 0.85, depth: 9, floor: 1, cut: 0, plain: 0, tea: 0 },
  gorge: { grade: [-0.03, 0.045], hairpin: 0.1, maxHeadingDeg: 55, curveR: [32, 100], straight: [8, 35], narrow: 0.65, forest: 0.3, terraces: 0, slides: 0.6, guard: 0.8, hillScale: 1.2, depth: 70, floor: 0, cut: 1, plain: 0, tea: 0 },
  plains: { grade: [-0.008, 0.01], hairpin: 0, maxHeadingDeg: 14, curveR: [400, 1200], straight: [120, 420], narrow: 0.02, forest: 0.45, terraces: 0, slides: 0, guard: 0.15, hillScale: 1, depth: 1.6, floor: 1, cut: 0, plain: 1, tea: 0 },
  terraces: { grade: [-0.03, 0.05], hairpin: 0.2, maxHeadingDeg: 60, curveR: [45, 140], straight: [15, 60], narrow: 0.15, forest: 0.4, terraces: 1.2, slides: 0.05, guard: 0.7, hillScale: 1, depth: 150, floor: 0, cut: 0, plain: 0, tea: 0 },
};

export interface LegPlan extends Partial<LegPreset> {
  kind: LegKind;
  title: string;
  titleNe: string;
}

export function resolveLeg(p: LegPlan): LegStyle {
  return { ...LEG_PRESETS[p.kind], ...p };
}

export type VillageKind = 'bazaar' | 'pass' | 'forest' | 'riverside' | 'hamlet' | 'orchard' | 'town';

export interface VillageStyle {
  kind: VillageKind;
  density: number; // 0.3 sparse hamlet … 1.6 packed bazaar
  shops: number; // share of shop-front houses
  thatch: number; // share of thatched roofs (hill houses)
  floors3: number; // share of 3-storey houses
  flagStrings: number; // prayer flag strings across the road
  extras: ('pond' | 'dhara' | 'school' | 'stalls' | 'bridge' | 'signs' | 'gate')[];
  // terrain overrides around the stop
  hillScale?: number; // e.g. 0.2 for a saddle village on a pass
  depth?: number; // e.g. 10 for river flats
  floor?: number;
  keepForest?: boolean;
  tea?: number;
}

export const VILLAGE_PRESETS: Record<VillageKind, VillageStyle> = {
  bazaar: { kind: 'bazaar', density: 1.5, shops: 0.75, thatch: 0, floors3: 0.55, flagStrings: 3, extras: ['stalls', 'signs'] },
  town: { kind: 'town', density: 1.3, shops: 0.5, thatch: 0, floors3: 0.45, flagStrings: 3, extras: ['signs', 'school'] },
  pass: { kind: 'pass', density: 0.7, shops: 0.35, thatch: 0.1, floors3: 0.1, flagStrings: 6, extras: ['gate'], hillScale: 0.2 },
  forest: { kind: 'forest', density: 0.6, shops: 0.1, thatch: 0.25, floors3: 0.1, flagStrings: 1, extras: ['dhara'], keepForest: true },
  riverside: { kind: 'riverside', density: 0.9, shops: 0.3, thatch: 0.15, floors3: 0.2, flagStrings: 2, extras: ['bridge', 'dhara'], depth: 10, floor: 1 },
  hamlet: { kind: 'hamlet', density: 0.4, shops: 0.05, thatch: 0.7, floors3: 0, flagStrings: 1, extras: ['dhara'] },
  orchard: { kind: 'orchard', density: 1.0, shops: 0.25, thatch: 0, floors3: 0.15, flagStrings: 2, extras: ['gate'], keepForest: true },
};

export function village(kind: VillageKind, over: Partial<VillageStyle> = {}): VillageStyle {
  return { ...VILLAGE_PRESETS[kind], ...over };
}
