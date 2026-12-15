import { CONFIG } from './config';
import type { TimePreset } from '../scenery/sky';
import type { HeroPeak } from '../scenery/mountains';
import { village, type LegPlan, type VillageStyle } from './legs';
import { DEFAULT_ROUTE, ROUTES, type RouteDef } from './routes';

/**
 * Landscapes ("maps"). Everything that differs between them lives here:
 * road shape, stop names, terrain palette and profile, vegetation, villages,
 * river, sky and the Himalaya backdrop. Selected before the world is built.
 */
export type MapId = 'hills' | 'mustang' | 'terai' | 'ilam' | 'nagarkot';
export type TreeChoice = 'pine' | 'broad' | 'rhodo' | 'juniper' | 'poplar' | 'apple' | 'sal' | 'banana' | 'bamboo' | 'mango' | 'silverOak';

export interface MapDef {
  id: MapId;
  name: string;
  nameNe: string;
  blurb: string;
  seed: number;
  road: Partial<typeof CONFIG.road>;
  climb: number; // fraction of the route that is mostly uphill
  gradeRange: [number, number]; // typical uphill grades
  curveR: [number, number]; // normal bend radius range (m)
  cliffCut: number; // 0 = sloping cut, 1 = vertical rock cut beside the road
  fords: boolean; // streams run across the road instead of under it
  crossings: number; // wide river crossings on long bridges
  wallPalette?: string[]; // house wall colours for 'hill' houses
  stops: [string, string][]; // start, villages…, destination
  legs: LegPlan[]; // one per gap between stops: character of the road after each stop
  villages: VillageStyle[]; // one per stop
  destShort: [string, string]; // for milestones
  surface: 'asphalt' | 'gravel';
  palette: {
    dirt: string;
    grassA: string;
    grassB: string;
    forest: string;
    rock: string;
    slide: string;
    fieldA: string;
    fieldB: string;
    riser: string;
    ledge: string;
    gravel: string;
    snow: string;
    wetRock: string;
    farA: string;
    farB: string;
  };
  rockiness: number; // how quickly slopes turn to bare rock (higher = rockier)
  hillSlope: number; // near hillside steepness
  valleySlope: number;
  terraces: number; // 0..1 multiplier
  forest: number; // 0..1 multiplier
  nearTrees: [TreeChoice, number][];
  farTrees: [TreeChoice, number][];
  treeLine: number; // metres above road where far trees stop
  snowRel: number; // far terrain snow starts this high above road
  waterfallGap: number; // min spacing between waterfalls
  valley: { riverE: number; depth: number; depthVar: number; bedHalf: number; riverHalf: number; water: string; floor: boolean; bankSlope: number };
  houses: 'hill' | 'mustang' | 'tharu' | 'newar';
  landmarks: ('stupa' | 'shrine' | 'chautara' | 'chorten' | 'mani' | 'pagoda' | 'tower' | 'shiva')[];
  guardChance: number; // 0..1 share of the valley edge with walls/posts
  poles: boolean;
  flagEvery: number; // metres between prayer flag strings across the road
  sky: Partial<Record<'day' | 'evening', Partial<TimePreset>>>;
  peaks: { count: number; heightMul: number; radius: number; snow: number; heroes: HeroPeak[] };
  fogMul: number;
}

export const MAPS: Record<MapId, MapDef> = {
  hills: {
    id: 'hills',
    name: 'Mid-Hills',
    nameNe: 'पहाड',
    blurb: 'Green terraced hills, waterfalls, rhododendron forest and brick villages.',
    seed: 1857,
    road: {},
    climb: 0.62,
    gradeRange: [0.04, 0.1],
    curveR: [38, 150],
    cliffCut: 0,
    fords: false,
    crossings: 0,
    stops: [
      ['Bhanjyang Bazaar', 'भञ्ज्याङ बजार'],
      ['Thulo Gaun', 'ठूलो गाउँ'],
      ['Simle', 'सिम्ले'],
      ['Deurali', 'देउराली'],
      ['Pipaltar', 'पिपलटार'],
      ['Kharibot', 'खरिबोट'],
      ['Pokhari Bazaar', 'पोखरी बजार'],
    ],
    legs: [
      { kind: 'descent', title: 'Oralo: winding down from the pass, ghumti after ghumti', titleNe: 'ओरालो बाटो' },
      { kind: 'forest', title: 'Narrow road through rhododendron and pine forest', titleNe: 'जङ्गलको बाटो' },
      { kind: 'climb', title: 'Steep ukalo with hairpin ghumtis up to the Deurali pass. Honk!', titleNe: 'उकालो र घुम्ती' },
      { kind: 'descent', title: 'Long oralo to the river. Landslide zone, watch for rocks', titleNe: 'ओरालो, पहिरो क्षेत्र', slides: 0.8, narrow: 0.35 },
      { kind: 'terraces', title: 'Climbing out of the valley past rice terraces', titleNe: 'खेतको बाटो', grade: [0.03, 0.07] },
      { kind: 'ridge', title: 'Ridge road: drops on both sides, views of the Himal', titleNe: 'डाँडाको बाटो' },
    ],
    villages: [
      village('bazaar', { hillScale: 0.35 }), // Bhanjyang = a pass
      village('town'),
      village('forest'),
      village('pass'),
      village('riverside'),
      village('hamlet'),
      village('bazaar', { extras: ['pond', 'stalls', 'signs', 'school'] }),
    ],
    destShort: ['पोखरी', 'POKHARI'],
    surface: 'asphalt',
    palette: {
      dirt: '#8b7353',
      grassA: '#5d8f38',
      grassB: '#477a2e',
      forest: '#3a6629',
      rock: '#7f776b',
      slide: '#8f7b62',
      fieldA: '#93c044',
      fieldB: '#c9b04f',
      riser: '#8d7650',
      ledge: '#9a8565',
      gravel: '#a8a090',
      snow: '#f4f6fa',
      wetRock: '#4f5a52',
      farA: '#3a6629',
      farB: '#477a2e',
    },
    rockiness: 1,
    hillSlope: 1.5,
    valleySlope: 1.12,
    terraces: 1,
    forest: 1,
    nearTrees: [
      ['pine', 0.45],
      ['broad', 0.33],
      ['rhodo', 0.22],
    ],
    farTrees: [
      ['pine', 0.6],
      ['broad', 0.4],
    ],
    treeLine: 520,
    snowRel: 780,
    waterfallGap: 380,
    valley: { riverE: 235, depth: 175, depthVar: 40, bedHalf: 15, riverHalf: 12.5, water: '#cfe8ea', floor: false, bankSlope: 0.45 },
    houses: 'hill',
    landmarks: ['stupa', 'shrine', 'chautara', 'shrine', 'chautara', 'stupa', 'stupa'],
    guardChance: 1,
    poles: true,
    flagEvery: 240,
    sky: {},
    peaks: {
      count: 26,
      heightMul: 1,
      radius: 5200,
      snow: 0.5,
      heroes: [
        { name: 'Machhapuchhre', ang: -38, dist: 5400, height: 2750, radius: 1500, fishtail: true },
        { name: 'Annapurna South', ang: -62, dist: 6000, height: 2600, radius: 2600 },
        { name: 'Annapurna I', ang: -82, dist: 6400, height: 2900, radius: 3000 },
        { name: 'Dhaulagiri', ang: -118, dist: 6600, height: 2800, radius: 2700 },
      ],
    },
    fogMul: 1,
  },
  mustang: {
    id: 'mustang',
    name: 'High Himalaya',
    nameNe: 'हिमाल',
    blurb: 'Dry, windswept Mustang-style valley. Dirt road, wide gravel river, juniper and whitewashed stone villages.',
    seed: 4471,
    // Beni–Jomsom–Kagbeni road: a dusty track on the Kali Gandaki valley floor,
    // gentle steady climb upstream, long sweeping bends, the odd rock-cut squeeze.
    road: { width: 6.6, narrowWidth: 4.8, narrowChance: 0.18, minRadius: 24, maxHeadingDeg: 30, hairpinChance: 0.04, maxGrade: 0.12 },
    climb: 0.95,
    gradeRange: [0.012, 0.05],
    curveR: [90, 320],
    cliffCut: 1,
    fords: true,
    crossings: 0,
    stops: [
      ['Tukuche', 'टुकुचे'],
      ['Marpha', 'मार्फा'],
      ['Syang', 'स्याङ'],
      ['Jomsom', 'जोमसोम'],
      ['Eklebhatti', 'एक्लेभट्टी'],
      ['Chhusang', 'छुसाङ'],
      ['Kagbeni', 'कागबेनी'],
    ],
    legs: [
      { kind: 'riverside', title: 'Along the Kali Gandaki river flats, apple orchards', titleNe: 'कालीगण्डकी किनार', depth: 7, grade: [0.005, 0.02] },
      { kind: 'gorge', title: 'Rock-cut road above the river. Narrow, keep left!', titleNe: 'भीर काटेको बाटो', depth: 35, grade: [0.0, 0.035] },
      { kind: 'riverside', title: 'Wide gravel flats, the afternoon wind is blowing', titleNe: 'हावा चल्ने फाँट', depth: 6, grade: [0.0, 0.02] },
      { kind: 'riverside', title: 'Long open valley toward Eklebhatti', titleNe: 'खुला उपत्यका', depth: 8, grade: [0.005, 0.025], hillScale: 0.7 },
      { kind: 'climb', title: 'Steep ukalo up the terrace: ghumti after ghumti in the dust. Low gear!', titleNe: 'ठाडो उकालो, घुम्तीमाथि घुम्ती', depth: 70, grade: [0.07, 0.095], maxHeadingDeg: 86, hairpin: 0.8, curveR: [24, 50], straight: [5, 18], forest: 0.05, narrow: 0.35 },
      { kind: 'descent', title: 'Oralo with sharp ghumtis down to the confluence at Kagbeni', titleNe: 'ओरालो, दोभान', depth: 35, grade: [-0.085, -0.05], maxHeadingDeg: 82, hairpin: 0.6, curveR: [26, 60], straight: [6, 22], forest: 0.1 },
    ],
    villages: [
      village('town', { extras: ['signs', 'gate'] }),
      village('orchard'),
      village('hamlet', { density: 0.55 }),
      village('bazaar', { extras: ['signs', 'stalls', 'school'] }),
      village('hamlet', { density: 0.35 }),
      village('hamlet', { density: 0.5 }),
      village('town', { extras: ['gate', 'bridge', 'signs'] }),
    ],
    destShort: ['कागबेनी', 'KAGBENI'],
    surface: 'gravel',
    palette: {
      dirt: '#a88f6c',
      grassA: '#a98a5f',
      grassB: '#957650',
      forest: '#6d6a3e',
      rock: '#8c6a50',
      slide: '#b49a78',
      fieldA: '#8fb24a',
      fieldB: '#d1b24a',
      riser: '#a07f58',
      ledge: '#b9a17d',
      gravel: '#b9b3a7',
      snow: '#f6f8fc',
      wetRock: '#5d5a52',
      farA: '#8b6d4c',
      farB: '#a38660',
    },
    rockiness: 2.2,
    hillSlope: 1.85,
    valleySlope: 0.95,
    terraces: 0.35,
    forest: 0.28,
    nearTrees: [
      ['juniper', 0.55],
      ['poplar', 0.2],
      ['apple', 0.25],
    ],
    farTrees: [['juniper', 1]],
    treeLine: 260,
    snowRel: 700,
    waterfallGap: 700,
    valley: { riverE: 95, depth: 7, depthVar: 2.5, bedHalf: 80, riverHalf: 9, water: '#a9cccb', floor: true, bankSlope: 1.05 },
    houses: 'mustang',
    landmarks: ['chorten', 'mani', 'chorten', 'mani', 'chorten', 'mani', 'chorten'],
    guardChance: 0.35,
    poles: false,
    flagEvery: 150,
    sky: {
      day: { top: '#1f5fd0', horizon: '#c9dcea', fog: '#cddbe3', haze: '#c6d6e2', sunIntensity: 2.6, hemiSky: '#dbe8ff', hemiGround: '#7a6448', sunElev: 55 },
      evening: { top: '#23306a', horizon: '#f0a070', fog: '#d8a184', hemiGround: '#4a3b2c' },
    },
    peaks: {
      count: 24,
      heightMul: 1.15,
      radius: 5400,
      snow: 0.4,
      heroes: [
        { name: 'Dhaulagiri', ang: -70, dist: 5200, height: 3300, radius: 2600 },
        { name: 'Tukuche Peak', ang: -35, dist: 5600, height: 2700, radius: 2000 },
        { name: 'Nilgiri', ang: 18, dist: 5000, height: 3000, radius: 2100 },
        { name: 'Annapurna I', ang: 55, dist: 6400, height: 3000, radius: 2800 },
      ],
    },
    fogMul: 1.35,
  },
  terai: {
    id: 'terai',
    name: 'Terai Plains',
    nameNe: 'तराई',
    blurb: 'Mahendra Highway across the flat Terai: long straights, sal forest, paddy fields, Tharu villages and long river bridges.',
    seed: 2207,
    road: { width: 7.6, narrowWidth: 6.2, narrowChance: 0.1, minRadius: 50, maxGrade: 0.05 },
    climb: 0,
    gradeRange: [0, 0.01],
    curveR: [400, 1200],
    cliffCut: 0,
    fords: false,
    crossings: 3,
    stops: [
      ['Narayanghat Bazaar', 'नारायणगढ बजार'],
      ['Daldale', 'दलदले'],
      ['Kawasoti', 'कावासोती'],
      ['Danda', 'डण्डा'],
      ['Bardaghat', 'बर्दघाट'],
      ['Sunwal', 'सुनवल'],
      ['Butwal', 'बुटवल'],
    ],
    legs: [
      { kind: 'plains', title: 'Mahendra Highway: long straights across paddy fields', titleNe: 'सिधा बाटो, खेतैखेत' },
      { kind: 'plains', title: 'Through the sal forest of Chitwan. Watch for wildlife!', titleNe: 'सालको जङ्गल', forest: 2.2, narrow: 0.15 },
      { kind: 'plains', title: 'Open fields, mustard and Tharu villages', titleNe: 'थारु गाउँ र खेत', forest: 0.25 },
      { kind: 'plains', title: 'Wide sandy rivers on long concrete bridges', titleNe: 'लामो पुल', forest: 0.35 },
      { kind: 'plains', title: 'Sal forest again: the road narrows between the trees', titleNe: 'फेरि जङ्गल', forest: 2.0, narrow: 0.25 },
      { kind: 'plains', title: 'Toward Butwal, with the Churia hills ahead', titleNe: 'चुरे पहाड तिर', forest: 0.4 },
    ],
    villages: [
      village('bazaar', { extras: ['stalls', 'signs', 'school'] }),
      village('forest', { density: 0.5 }),
      village('town'),
      village('hamlet', { density: 0.6, thatch: 1 }),
      village('bazaar'),
      village('hamlet', { density: 0.5, thatch: 1 }),
      village('town', { extras: ['gate', 'signs', 'stalls'] }),
    ],
    destShort: ['बुटवल', 'BUTWAL'],
    surface: 'asphalt',
    palette: {
      dirt: '#a08660',
      grassA: '#7aa83e',
      grassB: '#5e9233',
      forest: '#3f6e2a',
      rock: '#8a7f6e',
      slide: '#a89070',
      fieldA: '#8cc63f',
      fieldB: '#e0c040',
      riser: '#a48a5c',
      ledge: '#b09a72',
      gravel: '#d9cba6',
      snow: '#f4f6fa',
      wetRock: '#4f5a52',
      farA: '#5c8a35',
      farB: '#6f9a40',
    },
    rockiness: 0.6,
    hillSlope: 1.2,
    valleySlope: 1.0,
    terraces: 0,
    forest: 1,
    nearTrees: [
      ['sal', 0.55],
      ['mango', 0.2],
      ['bamboo', 0.15],
      ['banana', 0.1],
    ],
    farTrees: [
      ['sal', 0.8],
      ['mango', 0.2],
    ],
    treeLine: 400,
    snowRel: 5000,
    waterfallGap: 99999,
    valley: { riverE: 300, depth: 1.6, depthVar: 0.4, bedHalf: 60, riverHalf: 10, water: '#a9c2b8', floor: true, bankSlope: 0.02 },
    houses: 'tharu',
    landmarks: ['shiva', 'chautara', 'shiva', 'chautara', 'shiva', 'chautara', 'shiva'],
    guardChance: 0.4,
    poles: true,
    flagEvery: 700,
    sky: {
      day: { top: '#5f8fd0', horizon: '#e6dcc4', bottom: '#d8cdb3', fog: '#ddd3bc', haze: '#d9cfb8', sunIntensity: 2.4, hemiGround: '#6a7a3c' },
      evening: { horizon: '#f2a66e', fog: '#dba585', haze: '#d8a88c' },
    },
    peaks: {
      count: 16,
      heightMul: 0.7,
      radius: 7400,
      snow: 0.55,
      heroes: [
        { name: 'Annapurna', ang: 72, dist: 7800, height: 2100, radius: 2600 },
        { name: 'Machhapuchhre', ang: 58, dist: 7600, height: 2000, radius: 1300, fishtail: true },
      ],
    },
    fogMul: 0.85,
  },
  ilam: {
    id: 'ilam',
    name: 'Ilam Tea Hills',
    nameNe: 'इलामको चियाबारी',
    blurb: 'Mechi Highway over misty ridges covered in tea gardens, with silver oaks, pastel houses and Kanchenjunga.',
    seed: 3319,
    road: { width: 6.2, narrowWidth: 5.0, narrowChance: 0.3, minRadius: 22, maxGrade: 0.12 },
    climb: 0.5,
    gradeRange: [0.04, 0.09],
    curveR: [40, 140],
    cliffCut: 0,
    fords: false,
    crossings: 0,
    wallPalette: ['#7fb3d5', '#a9d18e', '#f2d388', '#e8a0b4', '#f4f1ea', '#b8a1d9', '#8fc9c3'],
    stops: [
      ['Ilam Bazaar', 'इलाम बजार'],
      ['Sakhejung', 'साखेजुङ'],
      ['Jasbire', 'जसबिरे'],
      ['Kanyam', 'कन्याम'],
      ['Fikkal', 'फिक्कल'],
      ['Gorkhe', 'गोर्खे'],
      ['Pashupatinagar', 'पशुपतिनगर'],
    ],
    legs: [
      { kind: 'ridge', title: 'Tea gardens on the ridge: green rows on every slope', titleNe: 'चियाबारीको डाँडा', tea: 1, hillScale: 0.45 },
      { kind: 'descent', title: 'Oralo through tea and drifting mist', titleNe: 'कुहिरोमा ओरालो', tea: 0.8, grade: [-0.08, -0.04] },
      { kind: 'climb', title: 'Ukalo with ghumtis between the tea estates', titleNe: 'चियाबारीमा उकालो', tea: 1 },
      { kind: 'ridge', title: 'Kanyam: rolling tea ridges as far as you can see', titleNe: 'कन्यामको चियाबारी', tea: 1, hillScale: 0.3 },
      { kind: 'forest', title: 'Misty forest of pine and cardamom', titleNe: 'कुहिरो र जङ्गल', tea: 0 },
      { kind: 'terraces', title: 'Down past terraces to the border town', titleNe: 'खेतको बाटो', tea: 0.4 },
    ],
    villages: [
      village('bazaar', { extras: ['signs', 'stalls'] }),
      village('hamlet', { thatch: 0.2, tea: 1 }),
      village('forest'),
      village('pass', { tea: 1, extras: ['stalls', 'gate'] }),
      village('bazaar', { extras: ['signs', 'school'] }),
      village('hamlet', { thatch: 0.1, tea: 0.8 }),
      village('town', { extras: ['gate', 'signs'] }),
    ],
    destShort: ['पशुपतिनगर', 'PASHUPATINAGAR'],
    surface: 'asphalt',
    palette: {
      dirt: '#8b7353',
      grassA: '#5a9a3a',
      grassB: '#468a30',
      forest: '#2f5e26',
      rock: '#7a7468',
      slide: '#8f7b62',
      fieldA: '#7fbf3f',
      fieldB: '#c9b04f',
      riser: '#7d6646',
      ledge: '#9a8565',
      gravel: '#a8a090',
      snow: '#f4f6fa',
      wetRock: '#4f5a52',
      farA: '#3c6e2c',
      farB: '#4f8236',
    },
    rockiness: 0.8,
    hillSlope: 1.25,
    valleySlope: 0.95,
    terraces: 0.5,
    forest: 0.8,
    nearTrees: [
      ['silverOak', 0.35],
      ['pine', 0.25],
      ['broad', 0.25],
      ['rhodo', 0.15],
    ],
    farTrees: [
      ['pine', 0.5],
      ['broad', 0.5],
    ],
    treeLine: 520,
    snowRel: 900,
    waterfallGap: 600,
    valley: { riverE: 220, depth: 150, depthVar: 30, bedHalf: 15, riverHalf: 9, water: '#c8e0e0', floor: false, bankSlope: 0.5 },
    houses: 'hill',
    landmarks: ['shrine', 'chautara', 'stupa', 'shrine', 'chautara', 'stupa', 'shrine'],
    guardChance: 0.8,
    poles: true,
    flagEvery: 320,
    sky: {
      day: { top: '#7aa6d4', horizon: '#dde6e6', bottom: '#cfdada', fog: '#d8e2e2', haze: '#d4dede', sunIntensity: 1.9, hemiIntensity: 1.2 },
      evening: { horizon: '#efb08a', fog: '#d9b3a0', haze: '#d6b2a2' },
    },
    peaks: {
      count: 22,
      heightMul: 1,
      radius: 6000,
      snow: 0.48,
      heroes: [
        { name: 'Kanchenjunga', ang: -50, dist: 6300, height: 3200, radius: 3000 },
        { name: 'Jannu', ang: -28, dist: 6000, height: 2700, radius: 1700 },
        { name: 'Kabru', ang: -70, dist: 6600, height: 2800, radius: 2400 },
      ],
    },
    fogMul: 0.55,
  },
  nagarkot: {
    id: 'nagarkot',
    name: 'Kathmandu Valley Rim',
    nameNe: 'नगरकोट',
    blurb: 'From the Newar streets of Bhaktapur up through mustard terraces and pine forest to the Nagarkot ridge.',
    seed: 5521,
    road: { width: 6.4, narrowWidth: 5.0, narrowChance: 0.25, minRadius: 20, maxGrade: 0.13 },
    climb: 0.8,
    gradeRange: [0.05, 0.1],
    curveR: [35, 120],
    cliffCut: 0,
    fords: false,
    crossings: 0,
    stops: [
      ['Bhaktapur', 'भक्तपुर'],
      ['Kamal Binayak', 'कमलविनायक'],
      ['Kharipati', 'खरिपाटी'],
      ['Ghyampe Danda', 'घ्याम्पे डाँडा'],
      ['Telkot', 'तेलकोट'],
      ['Mahankal', 'महांकाल'],
      ['Nagarkot', 'नगरकोट'],
    ],
    legs: [
      { kind: 'terraces', title: 'Out of Bhaktapur past yellow mustard terraces', titleNe: 'तोरीबारीको बाटो', grade: [0.01, 0.04], terraces: 1.3 },
      { kind: 'terraces', title: 'Brick kilns and fields at the edge of the valley', titleNe: 'इँटाभट्टा र खेत', grade: [0.0, 0.035] },
      { kind: 'climb', title: 'Ukalo with ghumtis up the valley rim', titleNe: 'उकालो र घुम्ती' },
      { kind: 'forest', title: 'Cool pine forest of Ghyampe Danda', titleNe: 'सल्लाघारी', grade: [0.02, 0.06] },
      { kind: 'climb', title: 'Steep ghumtis toward Nagarkot. Use low gear', titleNe: 'ठाडो उकालो, घुम्ती', hairpin: 0.75, curveR: [22, 55] },
      { kind: 'ridge', title: 'Nagarkot ridge: Himalayan panorama from Langtang to Everest', titleNe: 'हिमाल दर्शन', hillScale: 0.3 },
    ],
    villages: [
      village('town', { density: 1.8, shops: 0.6, floors3: 0.7, extras: ['signs', 'gate', 'stalls'] }),
      village('bazaar', { density: 1.6 }),
      village('hamlet', { density: 0.7 }),
      village('forest'),
      village('hamlet', { density: 0.6 }),
      village('pass'),
      village('town', { hillScale: 0.25, extras: ['gate', 'signs'] }),
    ],
    destShort: ['नगरकोट', 'NAGARKOT'],
    surface: 'asphalt',
    palette: {
      dirt: '#8f7356',
      grassA: '#6a9a3e',
      grassB: '#55873a',
      forest: '#36602a',
      rock: '#7f776b',
      slide: '#8f7b62',
      fieldA: '#d9c43a',
      fieldB: '#9cc24a',
      riser: '#8d6a48',
      ledge: '#a8805a',
      gravel: '#a8a090',
      snow: '#f4f6fa',
      wetRock: '#4f5a52',
      farA: '#476e35',
      farB: '#5a8240',
    },
    rockiness: 1,
    hillSlope: 1.35,
    valleySlope: 1.0,
    terraces: 1,
    forest: 0.9,
    nearTrees: [
      ['pine', 0.6],
      ['broad', 0.3],
      ['rhodo', 0.1],
    ],
    farTrees: [
      ['pine', 0.7],
      ['broad', 0.3],
    ],
    treeLine: 600,
    snowRel: 900,
    waterfallGap: 900,
    valley: { riverE: 230, depth: 120, depthVar: 30, bedHalf: 15, riverHalf: 7, water: '#c8dede', floor: false, bankSlope: 0.5 },
    houses: 'newar',
    landmarks: ['pagoda', 'pagoda', 'shrine', 'stupa', 'pagoda', 'shrine', 'tower'],
    guardChance: 0.9,
    poles: true,
    flagEvery: 260,
    sky: {},
    peaks: {
      count: 28,
      heightMul: 1,
      radius: 6400,
      snow: 0.47,
      heroes: [
        { name: 'Langtang Lirung', ang: -105, dist: 6200, height: 2800, radius: 2400 },
        { name: 'Dorje Lakpa', ang: -78, dist: 6000, height: 2600, radius: 2000 },
        { name: 'Gauri Shankar', ang: -45, dist: 6600, height: 2700, radius: 1900 },
        { name: 'Everest', ang: -22, dist: 8200, height: 2600, radius: 2400 },
      ],
    },
    fogMul: 1,
  },
};

export const MAP_ORDER: MapId[] = ['hills', 'mustang', 'terai', 'ilam', 'nagarkot'];

const BASE_ROAD = { ...CONFIG.road };
let active: MapDef = MAPS.hills;
let route: RouteDef = practiceRoute('hills');

/** The short 5 km landscapes, wrapped as routes ("Practice"). Real km = 12 × game km. */
function practiceRoute(id: MapId): RouteDef {
  const m = MAPS[id];
  const pos = [0.012, 0.16, 0.33, 0.5, 0.66, 0.82, 0.982];
  const L = BASE_ROAD.length;
  return {
    id,
    name: m.name,
    nameNe: m.nameNe,
    blurb: m.blurb,
    baseMap: id,
    seed: m.seed,
    lengthM: L,
    departHour: 9,
    driveHours: 1.5,
    real: false,
    destShort: m.destShort,
    stops: m.stops.map(([name, nameNe], k) => ({ name, nameNe, km: Math.round(pos[k] * L * 0.012), village: m.villages[k] })),
    legs: m.legs,
  };
}

/** Look up a real route or a practice landscape by id. */
export function routeById(id: string): RouteDef {
  if (ROUTES[id]) return ROUTES[id];
  if ((MAP_ORDER as string[]).includes(id)) return practiceRoute(id as MapId);
  return ROUTES[DEFAULT_ROUTE];
}

/** Select the landscape. Must run before RoadPath / World are created. */
export function setActiveMap(id: MapId): MapDef {
  return setActiveRoute(id);
}

/**
 * Select a route (real or practice). Builds the active MapDef from the route's
 * base landscape with the route's stops, legs, villages and length.
 */
let roadNo = 0;

/**
 * Select a route. `road` picks which road gets generated between the same
 * towns: a different number = different bends, climbs, villages and set pieces.
 * Omit it for the route's original road.
 */
export function setActiveRoute(id: string, road?: number): MapDef {
  route = routeById(id);
  roadNo = road ?? 0;
  const base = MAPS[route.baseMap] ?? MAPS.hills;
  active = {
    ...base,
    seed: road ? (Math.imul(route.seed, 7919) + Math.imul(road, 104729)) >>> 1 : route.seed,
    stops: route.stops.map((s) => [s.name, s.nameNe] as [string, string]),
    legs: route.legs,
    villages: route.stops.map((s) => s.village),
    destShort: route.destShort,
    ...(route.peaksFrom ? { peaks: MAPS[route.peaksFrom].peaks } : {}),
  };
  Object.assign(CONFIG.road, BASE_ROAD, active.road, { length: route.lengthM });
  CONFIG.road.width *= CONFIG.road.widthScale;
  CONFIG.road.narrowWidth *= CONFIG.road.widthScale;
  CONFIG.seed = active.seed;
  return active;
}

/** Number of the generated road (0 = the route's original). */
export function activeRoadNo(): number {
  return roadNo;
}

export function activeMap(): MapDef {
  return active;
}

export function activeRoute(): RouteDef {
  return route;
}

/** Weighted pick from a [choice, weight] list with r in [0,1). */
export function pickWeighted<T>(list: [T, number][], r: number): T {
  const total = list.reduce((a, [, w]) => a + w, 0);
  let x = r * total;
  for (const [c, w] of list) {
    x -= w;
    if (x <= 0) return c;
  }
  return list[list.length - 1][0];
}
