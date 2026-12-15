import * as THREE from 'three';
import { CONFIG } from '../game/config';
import { noUpgrades, upgradeMuls, type Upgrades } from '../game/career';
import { busFrontTexture, busRearTexture, busSideTexture, busWindowsTexture, windshieldTexture } from '../scenery/textures';

/**
 * Selectable buses. Each has its own look (shape + procedural livery) and its
 * own driving numbers, applied on top of CONFIG.bus when selected.
 */
export type BusId = 'pahadi' | 'tata' | 'tourist' | 'hill';

export interface BusLook {
  shape: 'flat' | 'hood' | 'coach';
  lowerH: number;
  upperH: number;
  roof: string; // roof colour
  trim: string;
  frontOverhang: number; // windshield/front to front axle
  rack: boolean;
  mirrors: 'arm' | 'bug';
  mirrorColor: string;
  side: () => THREE.Texture;
  front: () => THREE.Texture; // lower front (grille / bonnet)
  rear: () => THREE.Texture;
  windows: () => THREE.Texture;
  windshield: () => THREE.Texture;
  rearWindow: string;
  paint: string; // main body colour (corners, door, trims)
  pillar: string; // window pillar colour
  windowCount: number; // must match the window texture
}

export interface BusType {
  id: BusId;
  name: string;
  nameNe: string;
  blurb: string;
  stats: { speed: number; power: number; handling: number; comfort: number }; // 1..5 for the UI
  capacity: number;
  comfortMul: number; // multiplies comfort loss
  tipMul: number;
  physics: Partial<typeof CONFIG.bus>;
  look: BusLook;
}

// ---------------------------------------------------------------- liveries
const cache = new Map<string, THREE.Texture>();
const FONT_NE = '"Nirmala UI","Noto Sans Devanagari","Mangal",system-ui,sans-serif';

function tex(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void): THREE.Texture {
  const hit = cache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  cache.set(key, t);
  return t;
}

function glass(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, alpha = 1) {
  if (alpha < 1) g.clearRect(x, y, w, h); // see-through side windows
  const grd = g.createLinearGradient(x, y, x + w, y + h);
  grd.addColorStop(0, '#24394a');
  grd.addColorStop(0.42, '#4a6c82');
  grd.addColorStop(0.5, '#93b4c6');
  grd.addColorStop(0.58, '#3a5a6c');
  grd.addColorStop(1, '#16232c');
  g.globalAlpha = alpha;
  g.fillStyle = grd;
  g.fillRect(x, y, w, h);
  g.globalAlpha = 1;
}

function fringe(g: CanvasRenderingContext2D, x0: number, x1: number, y: number, size: number) {
  const cols = ['#ff2d55', '#ffd60a', '#30d158', '#0a84ff', '#ff9f0a'];
  for (let x = x0, k = 0; x < x1; x += size, k++) {
    g.fillStyle = cols[k % cols.length];
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + size, y);
    g.lineTo(x + size / 2, y + size * 1.6);
    g.fill();
  }
}

function centerText(g: CanvasRenderingContext2D, text: string, x: number, y: number, font: string, fill: string, stroke?: string, maxW?: number) {
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if (stroke) {
    g.lineWidth = 6;
    g.strokeStyle = stroke;
    g.strokeText(text, x, y, maxW);
  }
  g.fillStyle = fill;
  g.fillText(text, x, y, maxW);
}

// ---- Tata "Road King" (old local bus with a bonnet) ----
const tataSide = () =>
  tex('tata-side', 1024, 256, (g, W, H) => {
    g.fillStyle = '#f1ece0';
    g.fillRect(0, 0, W, H);
    // blue lower body with flowing waves
    g.fillStyle = '#2f7fd0';
    g.beginPath();
    g.moveTo(0, H);
    for (let x = 0; x <= W; x += 8) g.lineTo(x, 120 + Math.sin(x / 140) * 26);
    g.lineTo(W, H);
    g.fill();
    const waves: [string, number][] = [
      ['#ffffff', 0],
      ['#e8508a', 14],
      ['#d63a3a', 26],
      ['#2a7a4a', 40],
    ];
    for (const [c, off] of waves) {
      g.strokeStyle = c;
      g.lineWidth = 8;
      g.beginPath();
      for (let x = 0; x <= W; x += 8) g.lineTo(x, 110 + off + Math.sin(x / 140 + off * 0.02) * 26);
      g.stroke();
    }
    centerText(g, 'रोयल यात्रा', W * 0.42, 70, `bold 48px ${FONT_NE}`, '#d63a3a', '#ffffff');
    g.fillStyle = '#d63a3a';
    g.fillRect(0, H - 14, W, 14);
  });
const tataWindows = () =>
  tex('tata-win', 1024, 128, (g, W, H) => {
    g.fillStyle = '#f1ece0';
    g.fillRect(0, 0, W, H);
    const n = 9;
    for (let k = 0; k < n; k++) {
      const x = (k * W) / n + 10;
      const w = W / n - 20;
      glass(g, x, 12, w, H - 28, 0.16);
      // orange window decals like the photos
      g.fillStyle = '#ff8a1c';
      g.font = 'bold italic 22px system-ui';
      g.fillText('Deluxe', x + 8, H - 26);
    }
    g.fillStyle = '#2f7fd0';
    g.fillRect(0, 0, W, 8);
  });
const tataFront = () =>
  tex('tata-front', 256, 256, (g, W, H) => {
    g.fillStyle = '#f4f0e6';
    g.fillRect(0, 0, W, H);
    // painted grille bars
    const bars = ['#1f5fd1', '#e8508a', '#ffffff', '#e8508a'];
    bars.forEach((c, k) => {
      g.fillStyle = c;
      g.fillRect(40, 70 + k * 26, 176, 18);
    });
    g.fillStyle = '#333';
    for (let x = 44; x < 216; x += 10) g.fillRect(x, 70, 3, 100);
    // pink headlight panels with round lamps
    for (const x of [22, 234]) {
      g.fillStyle = '#e8508a';
      g.fillRect(x - 20, 92, 40, 46);
      g.fillStyle = '#fffbe0';
      g.beginPath();
      g.arc(x, 115, 15, 0, Math.PI * 2);
      g.fill();
    }
    centerText(g, 'TATA', W / 2, 40, 'bold 34px system-ui', '#1a1a1a');
    centerText(g, 'शुभ', 46, 40, `bold 20px ${FONT_NE}`, '#d63a3a');
    centerText(g, 'लाभ', 210, 40, `bold 20px ${FONT_NE}`, '#d63a3a');
    // hazard stripes + teal bumper with "Road King"
    for (let x = 0; x < W; x += 16) {
      g.fillStyle = (x / 16) % 2 ? '#ffd21f' : '#d62828';
      g.fillRect(x, 182, 16, 10);
    }
    g.fillStyle = '#1fb5a5';
    g.fillRect(0, 196, W, 60);
    centerText(g, 'Road King', W / 2, 226, 'bold italic 34px Georgia, serif', '#ffd21f', '#7a4a00');
  });
const tataRear = () =>
  tex('tata-rear', 256, 256, (g, W, H) => {
    g.fillStyle = '#f1ece0';
    g.fillRect(0, 0, W, H);
    glass(g, 24, 18, 208, 78);
    g.fillStyle = '#2f7fd0';
    g.fillRect(0, 108, W, 90);
    centerText(g, 'HORN OK PLEASE', W / 2, 136, 'bold 26px system-ui', '#ffffff');
    centerText(g, 'फेरि भेटौँला', W / 2, 172, `bold 24px ${FONT_NE}`, '#ffd21f');
    g.fillStyle = '#ff3030';
    g.fillRect(12, 206, 30, 22);
    g.fillRect(214, 206, 30, 22);
    g.fillStyle = '#222';
    g.fillRect(0, 232, W, 24);
  });
const tataWindshield = () =>
  tex('tata-wind', 256, 128, (g, W, H) => {
    g.fillStyle = '#e9e4d6';
    g.fillRect(0, 0, W, H);
    glass(g, 6, 6, 120, 116);
    glass(g, 130, 6, 120, 116);
    // green destination banner with yellow Devanagari, like the photo
    g.fillStyle = '#1e7a3e';
    g.fillRect(6, 6, 244, 34);
    centerText(g, 'पहाडी      यातायात', W / 2, 24, `bold 22px ${FONT_NE}`, '#ffe14d', undefined, 236);
    g.fillStyle = '#f4f0e6';
    g.fillRect(124, 6, 8, 116);
    fringe(g, 6, 250, 40, 8);
    g.fillStyle = '#d63a3a';
    g.fillRect(0, 0, W, 5);
  });

// ---- Tourist coach (white / orange, modern) ----
const coachSide = () =>
  tex('coach-side', 1024, 256, (g, W, H) => {
    g.fillStyle = '#f7f7f5';
    g.fillRect(0, 0, W, H);
    // orange sweep rising toward the back
    g.fillStyle = '#f07d1a';
    g.beginPath();
    g.moveTo(0, H);
    g.lineTo(0, 200);
    g.bezierCurveTo(W * 0.4, 205, W * 0.7, 120, W, 60);
    g.lineTo(W, H);
    g.fill();
    g.strokeStyle = '#1f4fa0';
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(0, 186);
    g.bezierCurveTo(W * 0.4, 191, W * 0.7, 106, W, 46);
    g.stroke();
    g.fillStyle = '#1f4fa0';
    g.font = 'bold 30px system-ui';
    g.textAlign = 'left';
    g.fillText('HIMALAYAN TOURIST', 40, 90);
    g.fillStyle = '#2b2b2b';
    g.fillRect(0, H - 10, W, 10);
  });
const coachWindows = () =>
  tex('coach-win', 1024, 128, (g, W, H) => {
    g.fillStyle = '#121a20';
    g.fillRect(0, 0, W, H);
    for (let k = 0; k < 8; k++) {
      const x = (k * W) / 8 + 4;
      glass(g, x, 6, W / 8 - 8, H - 12, 0.14);
      g.fillStyle = 'rgba(10,15,20,0.12)'; // tinted coach glass
      g.fillRect(x, 6, W / 8 - 8, H - 12);
    }
    g.fillStyle = '#f07d1a';
    g.fillRect(0, 0, W, 5);
  });
const coachFront = () =>
  tex('coach-front', 256, 256, (g, W, H) => {
    g.fillStyle = '#f7f7f5';
    g.fillRect(0, 0, W, H);
    glass(g, 8, 0, 240, 70); // lower part of the big windshield
    g.fillStyle = '#1b1b1b';
    g.fillRect(60, 110, 136, 50);
    g.fillStyle = '#444';
    for (let y = 116; y < 156; y += 8) g.fillRect(66, y, 124, 3);
    for (const x of [30, 226]) {
      g.fillStyle = '#1b1b1b';
      g.fillRect(x - 24, 112, 48, 34);
      g.fillStyle = '#e8f4ff';
      g.beginPath();
      g.arc(x - 9, 129, 8, 0, Math.PI * 2);
      g.arc(x + 9, 129, 8, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = '#f07d1a';
    g.fillRect(0, 196, W, 60);
    g.fillStyle = '#1f4fa0';
    g.fillRect(0, 190, W, 6);
    g.fillStyle = '#eee';
    g.fillRect(88, 214, 80, 22);
  });
const coachRear = () =>
  tex('coach-rear', 256, 256, (g, W, H) => {
    g.fillStyle = '#f7f7f5';
    g.fillRect(0, 0, W, H);
    glass(g, 18, 14, 220, 96);
    g.fillStyle = '#f07d1a';
    g.fillRect(0, 150, W, 106);
    centerText(g, 'TOURIST', W / 2, 132, 'bold 28px system-ui', '#1f4fa0');
    g.fillStyle = '#ff2a2a';
    g.fillRect(10, 160, 22, 50);
    g.fillRect(224, 160, 22, 50);
  });
const coachWindshield = (accent: string) => () =>
  tex('coach-wind-' + accent, 256, 128, (g, W, H) => {
    glass(g, 0, 0, W, H);
    g.fillStyle = 'rgba(8,12,16,0.82)';
    g.fillRect(0, 0, W, 34);
    centerText(g, 'TOURIST', W / 2, 18, 'bold 30px Arial Black, system-ui', '#ffffff');
    g.fillStyle = accent;
    g.fillRect(0, 0, W, 4);
  });

// ---- Hill tourist (blue / green midi with mountains) ----
const hillSide = () =>
  tex('hill-side', 1024, 256, (g, W, H) => {
    g.fillStyle = '#1f8fbf';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#3a9e3c';
    g.fillRect(0, 160, W, 96);
    // mountain silhouettes on the green
    g.fillStyle = '#25702a';
    for (let x = 120; x < W; x += 90) {
      g.beginPath();
      g.moveTo(x - 60, 200);
      g.lineTo(x, 120 + (x % 3) * 12);
      g.lineTo(x + 60, 200);
      g.fill();
    }
    g.fillStyle = '#f2a51d';
    g.beginPath();
    g.arc(W * 0.78, 128, 16, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#f2c31d';
    g.fillRect(0, 196, W, 10);
    // birds
    g.strokeStyle = '#ffffff';
    g.lineWidth = 4;
    for (const [x, y] of [
      [W * 0.86, 70],
      [W * 0.9, 58],
    ]) {
      g.beginPath();
      g.moveTo(x - 14, y);
      g.quadraticCurveTo(x - 7, y - 10, x, y);
      g.quadraticCurveTo(x + 7, y - 10, x + 14, y);
      g.stroke();
    }
    g.fillStyle = '#2a2a2a';
    g.fillRect(0, H - 10, W, 10);
  });
const hillFront = () =>
  tex('hill-front', 256, 256, (g, W, H) => {
    g.fillStyle = '#1f8fbf';
    g.fillRect(0, 0, W, H);
    glass(g, 8, 0, 240, 52);
    g.fillStyle = '#c8ccd0';
    g.fillRect(48, 82, 160, 10);
    g.fillStyle = '#9aa3aa';
    for (let y = 98; y < 150; y += 11) g.fillRect(60, y, 136, 6);
    centerText(g, '◎', W / 2, 122, 'bold 26px system-ui', '#e0e4e8');
    for (const x of [26, 230]) {
      g.fillStyle = '#e9f3ff';
      g.beginPath();
      g.arc(x - 8, 118, 7, 0, Math.PI * 2);
      g.arc(x + 8, 118, 7, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = '#3a9e3c';
    g.fillRect(0, 168, W, 88);
    g.fillStyle = '#eee';
    g.fillRect(88, 206, 80, 22);
  });
const hillRear = () =>
  tex('hill-rear', 256, 256, (g, W, H) => {
    g.fillStyle = '#1f8fbf';
    g.fillRect(0, 0, W, H);
    glass(g, 18, 14, 220, 90);
    g.fillStyle = '#3a9e3c';
    g.fillRect(0, 160, W, 96);
    centerText(g, 'HORN PLEASE', W / 2, 132, 'bold 26px system-ui', '#ffffff');
    g.fillStyle = '#ff2a2a';
    g.fillRect(10, 170, 24, 30);
    g.fillRect(222, 170, 24, 30);
  });

// ---------------------------------------------------------------- types
export const BUS_TYPES: Record<BusId, BusType> = {
  pahadi: {
    id: 'pahadi',
    name: 'Pahadi Yatayat',
    nameNe: 'पहाडी यातायात',
    blurb: 'The classic red hill bus. Roof piled with luggage, a balanced all-rounder.',
    stats: { speed: 3, power: 3, handling: 3, comfort: 3 },
    capacity: 30, // every bus seats exactly 30 (see bus/saloon.ts)
    comfortMul: 1,
    tipMul: 1,
    physics: { length: 10.5, width: 2.5, wheelBase: 5.6, maxSpeed: 19, engineAccel: 1.75, brakeDecel: 5.2, maxSteerDeg: 36, maxLateralAccel: 4.2 },
    look: {
      shape: 'flat',
      lowerH: 1.3,
      upperH: 1.08,
      roof: '#f2c40f',
      trim: '#c92a20',
      frontOverhang: 2.25,
      rack: true,
      mirrors: 'arm',
      mirrorColor: '#111111',
      side: busSideTexture,
      front: busFrontTexture,
      rear: busRearTexture,
      windows: busWindowsTexture,
      windshield: windshieldTexture,
      rearWindow: '#2c3e48',
      paint: '#c92a20',
      pillar: '#f4ead2',
      windowCount: 9,
    },
  },
  tata: {
    id: 'tata',
    name: 'Tata Road King',
    nameNe: 'रोड किङ',
    blurb: 'Old bonnet-nosed Tata local. Tough and slow; passengers feel every bump.',
    stats: { speed: 2, power: 3, handling: 4, comfort: 2 },
    capacity: 30, // every bus seats exactly 30 (see bus/saloon.ts)
    comfortMul: 1.3,
    tipMul: 0.9,
    physics: { length: 9.8, width: 2.45, wheelBase: 5.0, maxSpeed: 16.5, engineAccel: 1.55, brakeDecel: 4.8, maxSteerDeg: 38, maxLateralAccel: 4.0, bodyRollFactor: 0.028 },
    look: {
      shape: 'hood',
      lowerH: 1.25,
      upperH: 1.02,
      roof: '#f1ece0',
      trim: '#2f7fd0',
      frontOverhang: 1.9,
      rack: true,
      mirrors: 'arm',
      mirrorColor: '#1a1a1a',
      side: tataSide,
      front: tataFront,
      rear: tataRear,
      windows: tataWindows,
      windshield: tataWindshield,
      rearWindow: '#2c3e48',
      paint: '#f1ece0',
      pillar: '#f1ece0',
      windowCount: 9,
    },
  },
  tourist: {
    id: 'tourist',
    name: 'Tourist Coach',
    nameNe: 'टुरिस्ट कोच',
    blurb: 'Modern white and orange coach. Fast, smooth and comfortable; tourists tip well.',
    stats: { speed: 5, power: 4, handling: 2, comfort: 5 },
    capacity: 30, // every bus seats exactly 30 (see bus/saloon.ts)
    comfortMul: 0.65,
    tipMul: 1.4,
    physics: { length: 10.9, width: 2.5, wheelBase: 5.8, maxSpeed: 22, engineAccel: 2.0, brakeDecel: 5.8, maxSteerDeg: 34, maxLateralAccel: 4.4, bodyRollFactor: 0.016 },
    look: {
      shape: 'coach',
      lowerH: 1.15,
      upperH: 1.3,
      roof: '#f07d1a',
      trim: '#f7f7f5',
      frontOverhang: 2.2,
      rack: false,
      mirrors: 'bug',
      mirrorColor: '#1b1b1b',
      side: coachSide,
      front: coachFront,
      rear: coachRear,
      windows: coachWindows,
      windshield: coachWindshield('#f07d1a'),
      rearWindow: '#16232c',
      paint: '#f7f7f5',
      pillar: '#121a20',
      windowCount: 8,
    },
  },
  hill: {
    id: 'hill',
    name: 'Hill Tourist',
    nameNe: 'हिल टुरिस्ट',
    blurb: 'Blue and green midi bus with mountain decals. Short and nimble on the hairpins.',
    stats: { speed: 4, power: 5, handling: 5, comfort: 4 },
    capacity: 30, // every bus seats exactly 30 (see bus/saloon.ts)
    comfortMul: 0.85,
    tipMul: 1.15,
    physics: { length: 8.6, width: 2.35, wheelBase: 4.5, maxSpeed: 20, engineAccel: 2.15, brakeDecel: 5.6, maxSteerDeg: 38, maxLateralAccel: 4.5, bodyRollFactor: 0.02 },
    look: {
      shape: 'coach',
      lowerH: 1.15,
      upperH: 1.2,
      roof: '#f07d1a',
      trim: '#1f8fbf',
      frontOverhang: 1.75,
      rack: false,
      mirrors: 'bug',
      mirrorColor: '#1f8fbf',
      side: hillSide,
      front: hillFront,
      rear: hillRear,
      windows: coachWindows,
      windshield: coachWindshield('#f07d1a'),
      rearWindow: '#16232c',
      paint: '#1f8fbf',
      pillar: '#121a20',
      windowCount: 8,
    },
  },
};

export const BUS_ORDER: BusId[] = ['pahadi', 'tata', 'tourist', 'hill'];

const BASE_BUS = { ...CONFIG.bus };
const BASE_TIP = CONFIG.gameplay.maxTipFraction;

/** Apply a bus type's numbers to the live CONFIG (physics, stops, traffic read it). */
export function applyBusType(id: BusId, up: Upgrades = noUpgrades()): BusType {
  const t = BUS_TYPES[id] ?? BUS_TYPES.pahadi;
  Object.assign(CONFIG.bus, BASE_BUS, t.physics);
  const m = upgradeMuls(up);
  CONFIG.bus.maxSpeed *= BASE_BUS.speedScale;
  CONFIG.bus.brakeDecel *= m.brakeDecel;
  CONFIG.bus.engineAccel *= m.engineAccel * BASE_BUS.accelScale;
  CONFIG.bus.brakeHeat *= m.brakeFade;
  CONFIG.bus.height = t.look.lowerH + t.look.upperH + 0.62;
  CONFIG.gameplay.capacity = t.capacity;
  CONFIG.gameplay.maxTipFraction = BASE_TIP * t.tipMul;
  return t;
}

