import { village, type LegPlan, type VillageStyle } from './legs';
import type { MapId } from './maps';

/**
 * Real bus routes. Each one is compressed to ~20–25 km of road but keeps the
 * real towns in their real order, real distances (for milestones, fares and the
 * clock) and the usual tea / khana stops.
 *
 * Everything else (terrain palette, trees, houses, sky, peaks) comes from the
 * base landscape in maps.ts.
 */
export type BreakKind = 'tea' | 'khana' | 'snack';

export interface RouteStop {
  name: string;
  nameNe: string;
  km: number; // real km from the start of the route
  village: VillageStyle;
  break?: BreakKind;
  /** what the roadside hotel at a break stop is called / sells */
  hotel?: [string, string];
}

export interface RouteDef {
  id: string;
  name: string;
  nameNe: string;
  blurb: string;
  baseMap: MapId;
  seed: number;
  lengthM: number; // game road length
  departHour: number; // e.g. 7 = 7:00 AM
  driveHours: number; // real driving time without breaks
  stops: RouteStop[];
  legs: LegPlan[]; // stops.length - 1
  destShort: [string, string]; // milestones: [Nepali, ROMAN]
  real: boolean; // false for the short practice landscapes
  /** take the Himalaya on the horizon from another landscape (e.g. the Langtang–Everest line) */
  peaksFrom?: MapId;
}

export const BREAK_INFO: Record<BreakKind, { minutes: number; ne: string; en: string; icon: string; hunger: number }> = {
  tea: { minutes: 15, ne: 'चिया विश्राम', en: 'Tea break', icon: '☕', hunger: 30 },
  snack: { minutes: 20, ne: 'खाजा विश्राम', en: 'Snack break', icon: '🐟', hunger: 50 },
  khana: { minutes: 30, ne: 'खाना विश्राम', en: 'Khana (dal bhat) break', icon: '🍛', hunger: 100 },
};

export const ROUTES: Record<string, RouteDef> = {
  'pokhara-kathmandu': {
    id: 'pokhara-kathmandu',
    name: 'Pokhara → Kathmandu',
    nameNe: 'पोखरा → काठमाडौं',
    blurb: 'Prithvi Highway: down the Seti valley, along the Marsyangdi and Trishuli rivers, then the steep climb over Nagdhunga into the valley.',
    baseMap: 'hills',
    seed: 7101,
    lengthM: 25000,
    departHour: 7,
    driveHours: 5.5,
    real: true,
    destShort: ['काठमाडौं', 'KATHMANDU'],
    stops: [
      { name: 'Pokhara (Prithvi Chowk)', nameNe: 'पोखरा (पृथ्वीचोक)', km: 0, village: village('town', { density: 1.7, extras: ['signs', 'stalls', 'gate'] }) },
      { name: 'Khairenitar', nameNe: 'खैरेनीटार', km: 30, village: village('bazaar') },
      { name: 'Damauli', nameNe: 'दमौली', km: 54, village: village('town', { extras: ['signs', 'school', 'bridge'] }) },
      { name: 'Dumre', nameNe: 'डुम्रे', km: 66, village: village('bazaar', { extras: ['signs', 'stalls'] }), break: 'tea', hotel: ['डुम्रे चिया पसल', 'DUMRE TEA HOUSE'] },
      { name: 'Abu Khaireni', nameNe: 'आँबुखैरेनी', km: 76, village: village('riverside') },
      { name: 'Muglin', nameNe: 'मुग्लिन', km: 95, village: village('bazaar', { landmark: 'muglin', crossing: -175, depth: 12, floor: 1, modern: 0.9, density: 1.6, extras: ['signs', 'stalls', 'bridge'] }), break: 'khana', hotel: ['मुग्लिन खाना घर', 'MUGLIN KHANA GHAR'] },
      { name: 'Kurintar', nameNe: 'कुरिन्टार', km: 104, village: village('riverside', { landmark: 'kurintar' }) },
      { name: 'Malekhu', nameNe: 'मलेखु', km: 140, village: village('bazaar', { landmark: 'malekhu', extras: ['stalls', 'signs'] }), break: 'snack', hotel: ['मलेखु माछा पसल', 'MALEKHU FRIED FISH'] },
      { name: 'Galchhi', nameNe: 'गल्छी', km: 155, village: village('hamlet', { density: 0.7 }) },
      { name: 'Naubise', nameNe: 'नौबिसे', km: 177, village: village('bazaar') },
      { name: 'Nagdhunga', nameNe: 'नागढुङ्गा', km: 193, village: village('pass', { landmark: 'nagdhunga', extras: ['gate', 'signs'] }) },
      { name: 'Kalanki', nameNe: 'कलंकी', km: 202, village: village('town', { landmark: 'kalanki', density: 1.8, extras: ['signs', 'stalls', 'gate'] }) },
    ],
    legs: [
      { kind: 'terraces', title: 'Out of Pokhara through the Seti valley terraces', titleNe: 'सेती किनारको फाँट', grade: [-0.04, 0.02] },
      { kind: 'descent', title: 'Gentle oralo toward Damauli', titleNe: 'दमौली तिर ओरालो', grade: [-0.05, -0.01] },
      { kind: 'riverside', title: 'Along the Madi and Seti confluence to Dumre', titleNe: 'नदी किनार' },
      { kind: 'riverside', title: 'Marsyangdi river road', titleNe: 'मर्स्याङ्दी किनार' },
      { kind: 'gorge', title: 'Marsyangdi gorge down to Muglin. Narrow, watch for trucks!', titleNe: 'मुग्लिनको भीर', grade: [-0.04, 0.01] },
      { kind: 'gorge', title: 'Trishuli gorge: rafts on the river, cliffs above', titleNe: 'त्रिशूली खोंच', slides: 0.7 },
      { kind: 'riverside', title: 'Trishuli river road past Fishling and Benighat', titleNe: 'त्रिशूली किनार' },
      { kind: 'riverside', title: 'Toward Galchhi, river beside you', titleNe: 'गल्छी तिर', grade: [0.0, 0.03] },
      { kind: 'forest', title: 'Climbing away from the river to Naubise', titleNe: 'नौबिसे उकालो', grade: [0.02, 0.06] },
      { kind: 'climb', title: 'Steep Nagdhunga ghumtis, trucks crawling uphill. Low gear!', titleNe: 'नागढुङ्गाको घुम्ती', hairpin: 0.7, curveR: [24, 60] },
      { kind: 'descent', title: 'Down into the Kathmandu valley', titleNe: 'उपत्यका झर्ने', grade: [-0.07, -0.03] },
    ],
  },

  'kathmandu-chitwan': {
    id: 'kathmandu-chitwan',
    name: 'Kathmandu → Chitwan',
    nameNe: 'काठमाडौं → चितवन',
    blurb: 'Out over Nagdhunga, down the Trishuli to Muglin, then south along the Narayani to Narayanghat.',
    baseMap: 'hills',
    seed: 7202,
    lengthM: 23000,
    departHour: 7,
    driveHours: 4.5,
    real: true,
    destShort: ['नारायणगढ', 'NARAYANGHAT'],
    stops: [
      { name: 'Kalanki', nameNe: 'कलंकी', km: 0, village: village('town', { landmark: 'kalanki', density: 1.8, extras: ['signs', 'stalls', 'gate'] }) },
      { name: 'Nagdhunga', nameNe: 'नागढुङ्गा', km: 9, village: village('pass', { landmark: 'nagdhunga', extras: ['gate', 'signs'] }) },
      { name: 'Naubise', nameNe: 'नौबिसे', km: 28, village: village('bazaar') },
      { name: 'Galchhi', nameNe: 'गल्छी', km: 50, village: village('hamlet', { density: 0.7 }) },
      { name: 'Malekhu', nameNe: 'मलेखु', km: 65, village: village('bazaar', { landmark: 'malekhu', extras: ['stalls', 'signs'] }), break: 'tea', hotel: ['मलेखु चिया र माछा', 'MALEKHU TEA & FISH'] },
      { name: 'Kurintar', nameNe: 'कुरिन्टार', km: 98, village: village('riverside', { landmark: 'kurintar' }) },
      { name: 'Muglin', nameNe: 'मुग्लिन', km: 110, village: village('bazaar', { landmark: 'muglin', depth: 12, floor: 1, modern: 0.9, density: 1.6, extras: ['signs', 'stalls', 'bridge'] }), break: 'khana', hotel: ['मुग्लिन खाना घर', 'MUGLIN KHANA GHAR'] },
      { name: 'Jugedi', nameNe: 'जुगेडी', km: 128, village: village('hamlet') },
      { name: 'Narayanghat', nameNe: 'नारायणगढ', km: 146, village: village('town', { density: 1.7, extras: ['signs', 'stalls', 'gate'], depth: 10, floor: 1 }) },
    ],
    legs: [
      { kind: 'climb', title: 'Up to the Nagdhunga pass', titleNe: 'नागढुङ्गा उकालो', hairpin: 0.5 },
      { kind: 'descent', title: 'Long ghumti oralo down to Naubise', titleNe: 'नौबिसे ओरालो', hairpin: 0.6, curveR: [24, 60] },
      { kind: 'forest', title: 'Down through the forest toward the Trishuli', titleNe: 'जङ्गलको बाटो', grade: [-0.05, -0.01] },
      { kind: 'riverside', title: 'Trishuli river road to Malekhu', titleNe: 'त्रिशूली किनार' },
      { kind: 'riverside', title: 'Past Benighat and Fishling, rafts on the river', titleNe: 'त्रिशूली किनार' },
      { kind: 'gorge', title: 'Trishuli gorge to Muglin. Landslide zone', titleNe: 'त्रिशूली खोंच, पहिरो', slides: 0.8 },
      { kind: 'gorge', title: 'Narayangadh–Muglin road: narrow and twisting', titleNe: 'साँघुरो बाटो', narrow: 0.5 },
      { kind: 'riverside', title: 'The Narayani opens out toward the Terai', titleNe: 'नारायणी किनार', hillScale: 0.6 },
    ],
  },

  'pokhara-beni': {
    id: 'pokhara-beni',
    name: 'Pokhara → Beni',
    nameNe: 'पोखरा → बेनी',
    blurb: 'Up to Naudanda and Lumle in the clouds, down to the Modi at Nayapul, then along the Kali Gandaki through Kusma and Baglung.',
    baseMap: 'hills',
    seed: 7303,
    lengthM: 20000,
    departHour: 8,
    driveHours: 3.2,
    real: true,
    destShort: ['बेनी', 'BENI'],
    stops: [
      { name: 'Pokhara (Baglung Buspark)', nameNe: 'पोखरा (बाग्लुङ बसपार्क)', km: 0, village: village('town', { density: 1.6, extras: ['signs', 'stalls', 'gate'] }) },
      { name: 'Hemja', nameNe: 'हेम्जा', km: 9, village: village('bazaar') },
      { name: 'Naudanda', nameNe: 'नौडाँडा', km: 20, village: village('pass', { extras: ['gate', 'stalls'] }), break: 'tea', hotel: ['नौडाँडा चिया पसल', 'NAUDANDA TEA SHOP'] },
      { name: 'Lumle', nameNe: 'लुम्ले', km: 26, village: village('forest') },
      { name: 'Nayapul', nameNe: 'नयाँपुल', km: 42, village: village('riverside', { extras: ['bridge', 'dhara', 'signs'] }), break: 'khana', hotel: ['नयाँपुल भोजनालय', 'NAYAPUL BHOJANALAYA'] },
      { name: 'Kusma', nameNe: 'कुश्मा', km: 56, village: village('town', { extras: ['signs', 'school'] }) },
      { name: 'Baglung', nameNe: 'बाग्लुङ', km: 72, village: village('town', { density: 1.6, extras: ['signs', 'stalls'] }) },
      { name: 'Beni', nameNe: 'बेनी', km: 84, village: village('bazaar', { extras: ['signs', 'stalls', 'bridge'], depth: 12, floor: 1 }) },
    ],
    legs: [
      { kind: 'terraces', title: 'Out of Pokhara past Hemja fields', titleNe: 'हेम्जाको फाँट', grade: [0.0, 0.04] },
      { kind: 'climb', title: 'Ukalo with ghumtis to Naudanda. The Annapurnas appear!', titleNe: 'नौडाँडा उकालो', hairpin: 0.65 },
      { kind: 'ridge', title: 'Ridge road to Lumle, often in the clouds', titleNe: 'डाँडाको बाटो' },
      { kind: 'descent', title: 'Long oralo down to the Modi khola at Nayapul', titleNe: 'मोदी खोला ओरालो', hairpin: 0.6 },
      { kind: 'riverside', title: 'Along the Modi to the Kali Gandaki', titleNe: 'मोदी किनार' },
      { kind: 'terraces', title: 'Kusma to Baglung, the longest suspension bridges above', titleNe: 'कुश्मा–बाग्लुङ' },
      { kind: 'gorge', title: 'Kali Gandaki gorge to Beni. Narrow rock cut!', titleNe: 'कालीगण्डकी खोंच', cut: 0.8 },
    ],
  },

  'kathmandu-butwal': {
    id: 'kathmandu-butwal',
    name: 'Kathmandu → Butwal',
    nameNe: 'काठमाडौं → बुटवल',
    blurb: 'The long day: Nagdhunga, the Trishuli river road, Muglin, Narayanghat, then out across the flat Terai on the Mahendra Highway.',
    baseMap: 'hills',
    seed: 7404,
    lengthM: 26000,
    departHour: 6,
    driveHours: 7.5,
    real: true,
    destShort: ['बुटवल', 'BUTWAL'],
    stops: [
      { name: 'Kalanki', nameNe: 'कलंकी', km: 0, village: village('town', { landmark: 'kalanki', density: 1.8, extras: ['signs', 'stalls', 'gate'] }) },
      { name: 'Naubise', nameNe: 'नौबिसे', km: 28, village: village('bazaar') },
      { name: 'Malekhu', nameNe: 'मलेखु', km: 65, village: village('bazaar', { landmark: 'malekhu', extras: ['stalls', 'signs'] }), break: 'tea', hotel: ['मलेखु चिया पसल', 'MALEKHU TEA HOUSE'] },
      { name: 'Muglin', nameNe: 'मुग्लिन', km: 110, village: village('bazaar', { landmark: 'muglin', depth: 12, floor: 1, modern: 0.9, density: 1.6, extras: ['signs', 'stalls', 'bridge'] }), break: 'khana', hotel: ['मुग्लिन खाना घर', 'MUGLIN KHANA GHAR'] },
      { name: 'Narayanghat', nameNe: 'नारायणगढ', km: 146, village: village('town', { density: 1.7, extras: ['signs', 'stalls'], depth: 8, floor: 1 }) },
      { name: 'Kawasoti', nameNe: 'कावासोती', km: 186, village: village('town', { depth: 3, floor: 1 }), break: 'snack', hotel: ['कावासोती खाजा घर', 'KAWASOTI KHAJA GHAR'] },
      { name: 'Bardaghat', nameNe: 'बर्दघाट', km: 226, village: village('bazaar', { depth: 3, floor: 1 }) },
      { name: 'Butwal', nameNe: 'बुटवल', km: 260, village: village('town', { density: 1.8, extras: ['gate', 'signs', 'stalls'], depth: 3, floor: 1 }) },
    ],
    legs: [
      { kind: 'climb', title: 'Over the Nagdhunga pass and down to Naubise', titleNe: 'नागढुङ्गा पार', hairpin: 0.5 },
      { kind: 'riverside', title: 'Trishuli river road', titleNe: 'त्रिशूली किनार' },
      { kind: 'gorge', title: 'Trishuli gorge to Muglin', titleNe: 'त्रिशूली खोंच', slides: 0.7 },
      { kind: 'gorge', title: 'Muglin–Narayanghat road: narrow and busy', titleNe: 'मुग्लिन–नारायणगढ', narrow: 0.5 },
      { kind: 'plains', title: 'Mahendra Highway: Terai straights through the sal forest', titleNe: 'महेन्द्र राजमार्ग', forest: 1.8 },
      { kind: 'plains', title: 'Paddy fields and Tharu villages', titleNe: 'खेत र थारु गाउँ', forest: 0.4 },
      { kind: 'plains', title: 'Last stretch to Butwal, Churia hills ahead', titleNe: 'बुटवल तिर', forest: 0.6 },
    ],
  },
  'naubise-hetauda': {
    id: 'naubise-hetauda',
    name: 'Naubise → Hetauda (Rajpath)',
    nameNe: 'नौबिसे → हेटौंडा (राजपथ)',
    blurb: 'Tribhuvan Rajpath: Nepal’s oldest highway and its most famous ghumti road. Switchback after switchback over the Mahabharat range, through Tamang villages and cabbage fields, past the Daman view tower, then the long twisting oralo down to the Rapti.',
    baseMap: 'hills',
    peaksFrom: 'nagarkot',
    seed: 8803,
    lengthM: 24000,
    departHour: 7,
    driveHours: 5,
    real: true,
    destShort: ['हेटौंडा', 'HETAUDA'],
    // approximate km along the Rajpath from the Naubise junction
    stops: [
      { name: 'Naubise', nameNe: 'नौबिसे', km: 0, village: village('bazaar', { extras: ['signs', 'stalls', 'gate'] }) },
      { name: 'Tistung', nameNe: 'टिस्टुङ', km: 15, village: village('hamlet', { density: 0.8, thatch: 0.3, extras: ['dhara'] }) },
      { name: 'Palung', nameNe: 'पालुङ', km: 35, village: village('bazaar', { density: 1.1, extras: ['stalls', 'signs', 'school'] }), break: 'khana', hotel: ['पालुङ भान्छा घर', 'PALUNG BHANCHHA GHAR'] },
      { name: 'Daman', nameNe: 'दामन', km: 50, village: village('pass', { landmark: 'daman', density: 0.8, extras: ['gate', 'signs'] }), break: 'tea', hotel: ['दामन चिया पसल', 'DAMAN TEA HOUSE'] },
      { name: 'Simbhanjyang', nameNe: 'सिमभञ्ज्याङ', km: 58, village: village('pass', { density: 0.6, flagStrings: 8, extras: ['gate'] }) },
      { name: 'Bhainse', nameNe: 'भैंसे', km: 88, village: village('hamlet', { density: 0.7, extras: ['dhara', 'bridge'] }) },
      { name: 'Hetauda', nameNe: 'हेटौंडा', km: 104, village: village('town', { density: 1.7, extras: ['signs', 'stalls', 'gate'], depth: 6, floor: 1 }) },
    ],
    legs: [
      { kind: 'climb', title: 'Naubise ghumtis: switchback after switchback up to Tistung. Low gear!', titleNe: 'नौबिसेको घुम्ती उकालो', hairpin: 0.85, curveR: [24, 55], narrow: 0.5, feature: 'ladder' },
      { kind: 'terraces', title: 'Palung valley: cabbage and potato fields on every bend', titleNe: 'पालुङको फाँट', hairpin: 0.45, narrow: 0.45, grade: [0.0, 0.05] },
      { kind: 'climb', title: 'Ukalo to Daman. The Himalaya opens up on the right', titleNe: 'दामन उकालो', hairpin: 0.75, curveR: [26, 60], narrow: 0.35 },
      { kind: 'ridge', title: 'Over Simbhanjyang, rhododendron forest in the clouds', titleNe: 'सिमभञ्ज्याङ डाँडा', forest: 0.95, hairpin: 0.3, narrow: 0.3 },
      { kind: 'descent', title: 'The long ghumti oralo to Bhainse. Use the engine brake!', titleNe: 'भैंसे ओरालो, घुम्ती नै घुम्ती', hairpin: 0.9, curveR: [24, 50], grade: [-0.11, -0.07], narrow: 0.55, feature: 'ladder' },
      { kind: 'forest', title: 'Along the Rapti through sal forest into Hetauda', titleNe: 'राप्ती किनार, हेटौंडा', hillScale: 0.7, grade: [-0.04, 0.0] },
    ],
  },
};

export const ROUTE_ORDER = ['pokhara-kathmandu', 'kathmandu-chitwan', 'naubise-hetauda', 'pokhara-beni', 'kathmandu-butwal'];
/** The first routes in ROUTE_ORDER are open from the start (see career.ts routeLock). */
export const OPEN_ROUTES = 3;
export const DEFAULT_ROUTE = 'pokhara-kathmandu';

/** Lowercase ASCII slug for clip filenames: "Abu Khaireni" → "abu-khaireni". */
export function slug(s: string): string {
  return s
    .toLowerCase()
    .replace(/\(.*?\)/g, '')
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}
