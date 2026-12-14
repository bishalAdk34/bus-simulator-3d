/**
 * Every stretch of road between two stops ("leg") has its own character:
 * ukalo (climb) with ghumtis (hairpins), oralo (descent), forest, ridge,
 * river flats, gorge… and every village has its own look.
 * The road generator, terrain, vegetation and villages all read these.
 */
export type LegKind = 'climb' | 'descent' | 'forest' | 'ridge' | 'riverside' | 'gorge' | 'terraces' | 'plains';

/**
 * The one memorable thing on a stretch ("set piece"). Every leg of a route gets
 * a different one (auto-picked to suit the leg unless the leg names one), so no
 * two stretches drive the same. Built by src/scenery/setpieces.ts, gameplay in
 * src/game/hazards.ts.
 */
export type LegFeature =
  | 'roadworks' // one lane of gravel, cones, excavator, flagman
  | 'landslide' // fresh pahiro: boulders, mud, narrow and rough
  | 'checkpost' // police check post: slow down / stop or pay a fine
  | 'overhang' // road blasted under an overhanging cliff
  | 'treeTunnel' // trees arching over the road
  | 'ladder' // stacked, numbered ghumtis (switchbacks) with chevron boards
  | 'school' // school zone: zebra crossing and speed breakers
  | 'bridge' // concrete bridge over a side khola
  | 'haat' // weekly market spilling onto the road: stalls, people, goats
  | 'none';

/** Which set pieces suit each kind of stretch, best first. */
export const FEATURE_PREFS: Record<LegKind, LegFeature[]> = {
  climb: ['ladder', 'landslide', 'checkpost', 'roadworks', 'school'],
  descent: ['ladder', 'landslide', 'roadworks', 'bridge', 'checkpost'],
  forest: ['treeTunnel', 'bridge', 'landslide', 'school'],
  ridge: ['checkpost', 'school', 'roadworks', 'treeTunnel'],
  riverside: ['bridge', 'roadworks', 'haat', 'school', 'checkpost', 'landslide'],
  gorge: ['overhang', 'landslide', 'roadworks', 'bridge'],
  terraces: ['school', 'haat', 'bridge', 'roadworks', 'checkpost', 'landslide'],
  plains: ['school', 'checkpost', 'haat', 'roadworks', 'treeTunnel'],
};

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
  sbend: number; // chance a bend runs straight into the next one (S-bend / chicane)
  meander: number; // chance the next bend turns the same way again (road follows a river)
  undulate: number; // rolling crests: grade swing (± fraction) on top of the climb
  feature?: LegFeature; // set piece on this stretch (auto-picked when omitted)
}

type LegPreset = Omit<LegStyle, 'kind' | 'title' | 'titleNe' | 'feature'>;

export const LEG_PRESETS: Record<LegKind, LegPreset> = {
  climb: { grade: [0.06, 0.1], hairpin: 0.68, maxHeadingDeg: 82, curveR: [28, 80], straight: [8, 35], narrow: 0.2, forest: 0.65, terraces: 0.45, slides: 0.25, guard: 1, hillScale: 1, depth: 140, floor: 0, cut: 0.15, plain: 0, tea: 0, sbend: 0.08, meander: 0, undulate: 0 },
  descent: { grade: [-0.1, -0.06], hairpin: 0.62, maxHeadingDeg: 82, curveR: [28, 85], straight: [8, 35], narrow: 0.2, forest: 0.55, terraces: 0.7, slides: 0.3, guard: 1, hillScale: 1, depth: 130, floor: 0, cut: 0.15, plain: 0, tea: 0, sbend: 0.08, meander: 0, undulate: 0 },
  forest: { grade: [-0.045, 0.05], hairpin: 0.25, maxHeadingDeg: 66, curveR: [40, 120], straight: [12, 50], narrow: 0.5, forest: 1.25, terraces: 0.0, slides: 0.05, guard: 0.6, hillScale: 1, depth: 160, floor: 0, cut: 0, plain: 0, tea: 0, sbend: 0.45, meander: 0.2, undulate: 0.012 },
  ridge: { grade: [-0.02, 0.025], hairpin: 0.08, maxHeadingDeg: 40, curveR: [70, 220], straight: [25, 90], narrow: 0.05, forest: 0.35, terraces: 0.5, slides: 0, guard: 0.25, hillScale: 0.15, depth: 210, floor: 0, cut: 0, plain: 0, tea: 0, sbend: 0, meander: 0.3, undulate: 0.05 },
  riverside: { grade: [-0.012, 0.02], hairpin: 0.05, maxHeadingDeg: 48, curveR: [55, 200], straight: [20, 80], narrow: 0.08, forest: 0.45, terraces: 0.85, slides: 0, guard: 0.35, hillScale: 0.85, depth: 9, floor: 1, cut: 0, plain: 0, tea: 0, sbend: 0.15, meander: 0.5, undulate: 0.008 },
  gorge: { grade: [-0.03, 0.045], hairpin: 0.2, maxHeadingDeg: 55, curveR: [32, 100], straight: [8, 35], narrow: 0.65, forest: 0.3, terraces: 0, slides: 0.6, guard: 0.8, hillScale: 1.2, depth: 70, floor: 0, cut: 1, plain: 0, tea: 0, sbend: 0.5, meander: 0.1, undulate: 0 },
  plains: { grade: [-0.02, 0.025], hairpin: 0, maxHeadingDeg: 26, curveR: [160, 500], straight: [60, 220], narrow: 0.02, forest: 0.45, terraces: 0, slides: 0, guard: 0.15, hillScale: 1, depth: 1.6, floor: 1, cut: 0, plain: 1, tea: 0, sbend: 0, meander: 0.45, undulate: 0.02 },
  terraces: { grade: [-0.03, 0.05], hairpin: 0.32, maxHeadingDeg: 60, curveR: [45, 140], straight: [15, 60], narrow: 0.15, forest: 0.4, terraces: 1.2, slides: 0.05, guard: 0.7, hillScale: 1, depth: 150, floor: 0, cut: 0, plain: 0, tea: 0, sbend: 0.55, meander: 0.15, undulate: 0.01 },
};

export interface LegPlan extends Partial<LegPreset> {
  kind: LegKind;
  title: string;
  titleNe: string;
  feature?: LegFeature;
}

export function resolveLeg(p: LegPlan): LegStyle {
  return { ...LEG_PRESETS[p.kind], ...p };
}

/** Hand-built set pieces for real places (src/scenery/landmarks.ts). */
export type LandmarkId = 'muglin' | 'kurintar' | 'malekhu' | 'nagdhunga' | 'kalanki' | 'daman';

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
  landmark?: LandmarkId; // real-place set piece built at this stop
  modern?: number; // share of 3–4 storey concrete flat-roof buildings (highway bazaars like Muglin)
  crossing?: number; // m from the stop where the road crosses a side river on a concrete bridge (- = before)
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
