import * as THREE from 'three';
import { Rng } from '../utils/rng';
import { noise2 } from '../utils/noise';

/** Procedural canvas textures (no external files). Cached by key. */
const cache = new Map<string, THREE.Texture>();

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function finish(c: HTMLCanvasElement, repeat = true, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/**
 * Worn hill-road asphalt, 512 x 1024 px = 7 m across x 16 m along the road.
 * Painted in layers: aggregate, tyre-polished lanes, oil streaks, patch repairs,
 * tar-sealed and open cracks, crumbling edges, worn paint. A matching grey
 * bump map (roadBumpTexture) gives the cracks and stones some relief.
 */
function buildRoad() {
  const W = 512;
  const H = 1024;
  const [c, g] = canvas(W, H);
  const [bc, bg] = canvas(W, H);
  const r = new Rng(7);
  // ---- base: grey asphalt with large soft blotches (per-pixel, tileable along v) ----
  const img = g.createImageData(W, H);
  const bimg = bg.createImageData(W, H);
  // seamless along v: cross-fade the noise with itself one tile length away
  const tile = (fn: (x: number, y: number) => number, x: number, y: number) => fn(x, y) * (1 - y / H) + fn(x, y - H) * (y / H);
  const bigN = (x: number, y: number) => noise2(x * 0.012, y * 0.012);
  const midN = (x: number, y: number) => noise2(x * 0.06 + 5, y * 0.06);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const big = tile(bigN, x, y) - 0.5;
      const mid = tile(midN, x, y) - 0.5;
      const grain = r.next() - 0.5;
      let v = 104 + big * 24 + mid * 10 + grain * 20;
      // exposed aggregate: occasional light / dark stones
      const st = r.next();
      if (st < 0.035) v += 40 + r.next() * 30;
      else if (st < 0.06) v -= 22;
      img.data[i] = v + 2;
      img.data[i + 1] = v;
      img.data[i + 2] = v - 3 + big * 6;
      img.data[i + 3] = 255;
      const b = 128 + grain * 70 + (st < 0.035 ? 50 : 0);
      bimg.data[i] = bimg.data[i + 1] = bimg.data[i + 2] = b;
      bimg.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  bg.putImageData(bimg, 0, 0);
  const lane = (x: number) => (x / 7) * W; // metres across -> px
  // ---- tyre-polished wheel tracks (darker, smoother) and an oil streak between them ----
  for (const cx of [1.0, 2.7, 4.3, 6.0]) {
    const grd = g.createLinearGradient(lane(cx - 0.45), 0, lane(cx + 0.45), 0);
    grd.addColorStop(0, 'rgba(20,20,24,0)');
    grd.addColorStop(0.5, 'rgba(20,20,24,0.22)');
    grd.addColorStop(1, 'rgba(20,20,24,0)');
    g.fillStyle = grd;
    g.fillRect(lane(cx - 0.45), 0, lane(0.9), H);
  }
  for (const cx of [1.85, 5.15]) {
    for (let k = 0; k < 26; k++) {
      g.fillStyle = `rgba(14,12,10,${r.range(0.05, 0.16)})`;
      g.beginPath();
      g.ellipse(lane(cx + r.range(-0.25, 0.25)), r.range(0, H), r.range(6, 18), r.range(20, 70), 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  // ---- patch repairs: newer, darker asphalt with crisp edges ----
  for (let k = 0; k < 3; k++) {
    const pw = r.range(40, 140);
    const ph = r.range(60, 200);
    const px = r.range(20, W - 20 - pw);
    const py = r.range(0, H - ph);
    g.fillStyle = r.chance(0.6) ? 'rgba(40,40,44,0.28)' : 'rgba(150,140,125,0.18)';
    g.fillRect(px, py, pw, ph);
    g.strokeStyle = 'rgba(20,20,22,0.4)';
    g.lineWidth = 1.5;
    g.strokeRect(px, py, pw, ph);
    bg.strokeStyle = 'rgba(40,40,40,1)';
    bg.lineWidth = 2;
    bg.strokeRect(px, py, pw, ph);
  }
  // ---- cracks: tar-sealed (wide, glossy black) and open (thin, deep) ----
  const crack = (x: number, y: number, len: number, w: number, col: string, deep: boolean) => {
    g.strokeStyle = col;
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(x, y);
    bg.strokeStyle = deep ? 'rgba(0,0,0,0.9)' : 'rgba(90,90,90,0.8)';
    bg.lineWidth = w;
    bg.beginPath();
    bg.moveTo(x, y);
    let a = r.range(0, Math.PI * 2);
    for (let k = 0; k < len; k++) {
      a += r.range(-0.6, 0.6);
      x += Math.cos(a) * 6;
      y += Math.sin(a) * 6;
      g.lineTo(x, y);
      bg.lineTo(x, y);
    }
    g.stroke();
    bg.stroke();
  };
  for (let k = 0; k < 5; k++) crack(r.range(30, W - 30), r.range(0, H), r.int(8, 26), r.range(2, 3.5), 'rgba(16,16,18,0.42)', false);
  for (let k = 0; k < 14; k++) crack(r.range(10, W - 10), r.range(0, H), r.int(4, 12), r.range(0.7, 1.3), 'rgba(24,22,20,0.55)', true);
  // alligator cracking near the edges (where the hill road breaks up)
  for (let k = 0; k < 18; k++) {
    const side = r.chance(0.5) ? r.range(6, 60) : r.range(W - 60, W - 6);
    crack(side, r.range(0, H), r.int(3, 7), 1, 'rgba(20,18,15,0.7)', true);
  }
  // ---- worn paint: white edge lines, yellow centre dashes ----
  const paint = (x: number, y: number, w: number, h: number, rgb: string) => {
    for (let yy = y; yy < y + h; yy += 3) {
      const wear = noise2(x * 0.05, yy * 0.04);
      if (wear < 0.16) continue; // worn through
      g.fillStyle = `rgba(${rgb},${(0.5 + wear * 0.45).toFixed(2)})`;
      g.fillRect(x + r.range(-0.6, 0.6), yy, w, 3);
    }
    bg.fillStyle = 'rgba(160,160,160,0.6)';
    bg.fillRect(x, y, w, h);
  };
  paint(lane(0.2), 0, 7, H, '236,234,222');
  paint(W - lane(0.2) - 7, 0, 7, H, '236,234,222');
  for (let y = 0; y < H; y += 256) paint(W / 2 - 5, y + 20, 10, 140, '238,200,70');
  // ---- crumbling, dusty edges ----
  for (const left of [true, false]) {
    const grd = g.createLinearGradient(left ? 0 : W, 0, left ? 60 : W - 60, 0);
    grd.addColorStop(0, 'rgba(132,112,84,0.85)');
    grd.addColorStop(1, 'rgba(132,112,84,0)');
    g.fillStyle = grd;
    g.fillRect(left ? 0 : W - 60, 0, 60, H);
    for (let k = 0; k < 90; k++) {
      const y = r.range(0, H);
      const d = r.range(0, 22);
      g.fillStyle = `rgba(${r.int(110, 150)},${r.int(95, 125)},${r.int(70, 95)},${r.range(0.5, 0.9)})`;
      g.beginPath();
      g.ellipse(left ? d : W - d, y, r.range(3, 14), r.range(5, 22), r.next() * 3, 0, Math.PI * 2);
      g.fill();
    }
  }
  const t = finish(c);
  t.anisotropy = 8;
  const b = finish(bc, true, false);
  cache.set('road', t);
  cache.set('roadBump', b);
}

export function roadTexture(): THREE.Texture {
  if (!cache.has('road')) buildRoad();
  return cache.get('road')!;
}

export function roadBumpTexture(): THREE.Texture {
  if (!cache.has('roadBump')) buildRoad();
  return cache.get('roadBump')!;
}

export function waterTexture(): THREE.Texture {
  if (cache.has('water')) return cache.get('water')!;
  const [c, g] = canvas(128, 256);
  const r = new Rng(11);
  g.fillStyle = '#4f8f93';
  g.fillRect(0, 0, 128, 256);
  for (let k = 0; k < 160; k++) {
    g.fillStyle = `rgba(230,250,255,${r.range(0.15, 0.55)})`;
    g.fillRect(r.int(0, 127), r.int(0, 255), r.int(2, 10), r.int(1, 3));
  }
  for (let k = 0; k < 60; k++) {
    g.fillStyle = `rgba(30,70,80,${r.range(0.1, 0.3)})`;
    g.fillRect(r.int(0, 127), r.int(0, 255), r.int(4, 20), r.int(2, 5));
  }
  const t = finish(c);
  cache.set('water', t);
  return t;
}

export function waterfallTexture(): THREE.Texture {
  if (cache.has('fall')) return cache.get('fall')!;
  const [c, g] = canvas(64, 256);
  const r = new Rng(5);
  g.clearRect(0, 0, 64, 256);
  g.fillStyle = 'rgba(200,230,240,0.55)';
  g.fillRect(0, 0, 64, 256);
  for (let k = 0; k < 220; k++) {
    const x = r.int(0, 63);
    const y = r.int(0, 255);
    const len = r.int(10, 50);
    g.fillStyle = `rgba(255,255,255,${r.range(0.35, 0.95)})`;
    g.fillRect(x, y, r.int(1, 3), len);
    if (y + len > 256) g.fillRect(x, y - 256, 2, len);
  }
  // soft side edges
  const grd = g.createLinearGradient(0, 0, 64, 0);
  grd.addColorStop(0, 'rgba(0,0,0,1)');
  grd.addColorStop(0.2, 'rgba(0,0,0,0)');
  grd.addColorStop(0.8, 'rgba(0,0,0,0)');
  grd.addColorStop(1, 'rgba(0,0,0,1)');
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 256);
  g.globalCompositeOperation = 'source-over';
  const t = finish(c);
  cache.set('fall', t);
  return t;
}

export function softDotTexture(): THREE.Texture {
  if (cache.has('dot')) return cache.get('dot')!;
  const [c, g] = canvas(64, 64);
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.4, 'rgba(255,255,255,0.5)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const t = finish(c, false);
  cache.set('dot', t);
  return t;
}

/** Text sign texture (milestones, stop boards, shop boards). */
export function textTexture(lines: { text: string; color?: string; size?: number; font?: string }[], bg: string, w = 256, h = 128, border?: string): THREE.Texture {
  const key = 'txt:' + JSON.stringify(lines) + bg + w + h + border;
  if (cache.has(key)) return cache.get(key)!;
  const [c, g] = canvas(w, h);
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  if (border) {
    g.strokeStyle = border;
    g.lineWidth = Math.max(4, w / 40);
    g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, w - g.lineWidth, h - g.lineWidth);
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const total = lines.reduce((a, l) => a + (l.size ?? 32) * 1.15, 0);
  let y = h / 2 - total / 2;
  for (const l of lines) {
    const sz = l.size ?? 32;
    g.font = `bold ${sz}px ${l.font ?? '"Nirmala UI","Noto Sans Devanagari","Mangal",system-ui,sans-serif'}`;
    g.fillStyle = l.color ?? '#111';
    g.fillText(l.text, w / 2, y + sz * 0.58, w * 0.94);
    y += sz * 1.15;
  }
  const t = finish(c, false);
  cache.set(key, t);
  return t;
}

/** Bright Nepali bus livery for the side panels. */
export function busSideTexture(): THREE.Texture {
  if (cache.has('busside')) return cache.get('busside')!;
  const W = 1024;
  const H = 256;
  const [c, g] = canvas(W, H);
  const r = new Rng(21);
  // base
  const base = g.createLinearGradient(0, 0, 0, H);
  base.addColorStop(0, '#e23a2c');
  base.addColorStop(0.55, '#d1261f');
  base.addColorStop(1, '#a81a16');
  g.fillStyle = base;
  g.fillRect(0, 0, W, H);
  // stripes
  const stripes = ['#ffd21f', '#1aa34a', '#1f5fd1', '#ffffff', '#ff8a00'];
  let y = 150;
  for (const s of stripes) {
    g.fillStyle = s;
    g.fillRect(0, y, W, 11);
    y += 14;
  }
  // wavy swoosh
  g.strokeStyle = '#ffd21f';
  g.lineWidth = 9;
  g.beginPath();
  for (let x = 0; x <= W; x += 8) g.lineTo(x, 70 + Math.sin(x / 60) * 18);
  g.stroke();
  g.strokeStyle = '#1aa34a';
  g.lineWidth = 5;
  g.beginPath();
  for (let x = 0; x <= W; x += 8) g.lineTo(x, 88 + Math.sin(x / 60 + 1) * 14);
  g.stroke();
  // flowers
  for (let k = 0; k < 26; k++) {
    const fx = r.int(10, W - 10);
    const fy = r.int(15, 135);
    const col = r.pick(['#ffe14d', '#ffffff', '#ff6fb5', '#5fd4ff']);
    for (let p = 0; p < 6; p++) {
      const a = (p / 6) * Math.PI * 2;
      g.fillStyle = col;
      g.beginPath();
      g.arc(fx + Math.cos(a) * 6, fy + Math.sin(a) * 6, 4.2, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = '#ff9a00';
    g.beginPath();
    g.arc(fx, fy, 3.5, 0, Math.PI * 2);
    g.fill();
  }
  // name plate
  g.font = 'bold 52px "Nirmala UI","Noto Sans Devanagari","Mangal",system-ui,sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 8;
  g.strokeStyle = '#4a0d0a';
  g.strokeText('शुभ यात्रा', W * 0.5, 112);
  g.fillStyle = '#fff6cf';
  g.fillText('शुभ यात्रा', W * 0.5, 112);
  g.font = 'bold 26px system-ui,sans-serif';
  g.fillStyle = '#ffffff';
  g.fillText('PAHADI YATAYAT  •  BA 2 KHA 4321', W * 0.5, 236);
  const t = finish(c, false);
  cache.set('busside', t);
  return t;
}

export function busFrontTexture(): THREE.Texture {
  if (cache.has('busfront')) return cache.get('busfront')!;
  const [c, g] = canvas(256, 256);
  g.fillStyle = '#d1261f';
  g.fillRect(0, 0, 256, 256);
  // grille
  g.fillStyle = '#c9c9c9';
  g.fillRect(58, 120, 140, 70);
  g.fillStyle = '#555';
  for (let y = 126; y < 186; y += 9) g.fillRect(64, y, 128, 4);
  // headlights
  for (const x of [30, 226]) {
    g.fillStyle = '#fffbe0';
    g.beginPath();
    g.arc(x, 150, 20, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#999';
    g.lineWidth = 4;
    g.stroke();
  }
  // decorative eyes/swirls
  g.fillStyle = '#ffd21f';
  g.fillRect(0, 96, 256, 10);
  g.fillStyle = '#1aa34a';
  g.fillRect(0, 106, 256, 6);
  g.font = 'bold 30px "Nirmala UI","Noto Sans Devanagari",system-ui,sans-serif';
  g.textAlign = 'center';
  g.fillStyle = '#fff';
  g.fillText('जय गणेश', 128, 60);
  // bumper
  g.fillStyle = '#222';
  g.fillRect(0, 220, 256, 36);
  g.fillStyle = '#ffd21f';
  g.font = 'bold 18px system-ui';
  g.fillText('BA 2 KHA 4321', 128, 244);
  const t = finish(c, false);
  cache.set('busfront', t);
  return t;
}

export function busRearTexture(): THREE.Texture {
  if (cache.has('busrear')) return cache.get('busrear')!;
  const [c, g] = canvas(256, 256);
  g.fillStyle = '#d1261f';
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = '#1b2a33';
  g.fillRect(20, 20, 216, 80);
  g.fillStyle = '#ffd21f';
  g.fillRect(0, 108, 256, 10);
  g.font = 'bold 30px system-ui';
  g.textAlign = 'center';
  g.fillStyle = '#fff';
  g.fillText('HORN PLEASE', 128, 150);
  g.font = 'bold 24px "Nirmala UI","Noto Sans Devanagari",system-ui';
  g.fillStyle = '#ffe14d';
  g.fillText('फेरि भेटौँला', 128, 188);
  g.fillStyle = '#ff3030';
  g.fillRect(14, 200, 34, 22);
  g.fillRect(208, 200, 34, 22);
  g.fillStyle = '#222';
  g.fillRect(0, 226, 256, 30);
  const t = finish(c, false);
  cache.set('busrear', t);
  return t;
}

export function truckBackTexture(): THREE.Texture {
  if (cache.has('truckback')) return cache.get('truckback')!;
  const [c, g] = canvas(256, 256);
  g.fillStyle = '#f2b51d';
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = '#1a7bd4';
  g.fillRect(0, 0, 256, 40);
  g.fillStyle = '#e0332b';
  g.fillRect(0, 216, 256, 40);
  g.font = 'bold 38px system-ui';
  g.textAlign = 'center';
  g.fillStyle = '#c4161c';
  g.fillText('HORN', 128, 110);
  g.fillText('PLEASE', 128, 152);
  g.font = 'bold 22px system-ui';
  g.fillStyle = '#1a3d8f';
  g.fillText('OK TATA • USE DIPPER', 128, 196);
  const t = finish(c, false);
  cache.set('truckback', t);
  return t;
}

/** Buddha-eyes for the stupa harmika. */
export function stupaEyesTexture(): THREE.Texture {
  if (cache.has('eyes')) return cache.get('eyes')!;
  const [c, g] = canvas(256, 128);
  g.fillStyle = '#f3efe2';
  g.fillRect(0, 0, 256, 128);
  g.strokeStyle = '#1b1b1b';
  g.fillStyle = '#1b1b1b';
  g.lineWidth = 7;
  for (const x of [80, 176]) {
    g.beginPath();
    g.moveTo(x - 40, 52);
    g.quadraticCurveTo(x, 20, x + 40, 52);
    g.stroke();
    g.beginPath();
    g.moveTo(x - 36, 58);
    g.quadraticCurveTo(x, 82, x + 36, 58);
    g.quadraticCurveTo(x, 44, x - 36, 58);
    g.fill();
    g.fillStyle = '#2b5fae';
    g.beginPath();
    g.arc(x, 62, 9, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#1b1b1b';
  }
  // nose (question-mark-like curl)
  g.lineWidth = 6;
  g.beginPath();
  g.arc(128, 82, 10, Math.PI * 1.1, Math.PI * 2.2);
  g.lineTo(124, 110);
  g.stroke();
  const t = finish(c, false);
  cache.set('eyes', t);
  return t;
}

export function busWindowsTexture(): THREE.Texture {
  if (cache.has('buswin')) return cache.get('buswin')!;
  const W = 1024;
  const H = 128;
  const [c, g] = canvas(W, H);
  g.fillStyle = '#f4ead2';
  g.fillRect(0, 0, W, H);
  const curtains = ['#d6339a', '#7a3cc7', '#e0532c', '#2a9d8f', '#e7b416'];
  const n = 9;
  const pw = W / n;
  for (let k = 0; k < n; k++) {
    const x = k * pw + 8;
    const w = pw - 16;
    const grd = g.createLinearGradient(x, 12, x + w, H - 12);
    grd.addColorStop(0, '#2f4756');
    grd.addColorStop(0.45, '#4f7186');
    grd.addColorStop(0.5, '#8fb0c2');
    grd.addColorStop(0.56, '#3d5b6c');
    grd.addColorStop(1, '#1d2c35');
    // see-through glass: the riders inside show through
    g.clearRect(x, 12, w, H - 26);
    g.globalAlpha = 0.16;
    g.fillStyle = grd;
    g.fillRect(x, 12, w, H - 26);
    g.globalAlpha = 1;
    // curtain tied at the top
    g.fillStyle = curtains[k % curtains.length];
    g.beginPath();
    g.moveTo(x, 12);
    g.lineTo(x + w, 12);
    g.lineTo(x + w, 28);
    for (let q = 0; q <= 8; q++) g.lineTo(x + w - (q * w) / 8, 28 + (q % 2) * 7);
    g.closePath();
    g.fill();
  }
  g.fillStyle = '#ffd21f';
  g.fillRect(0, H - 10, W, 10);
  const t = finish(c, false);
  cache.set('buswin', t);
  return t;
}

export function windshieldTexture(): THREE.Texture {
  if (cache.has('wind')) return cache.get('wind')!;
  const [c, g] = canvas(256, 128);
  g.fillStyle = '#f4ead2';
  g.fillRect(0, 0, 256, 128);
  const grd = g.createLinearGradient(0, 0, 256, 128);
  grd.addColorStop(0, '#36576a');
  grd.addColorStop(0.4, '#6f93a8');
  grd.addColorStop(0.5, '#a9c6d6');
  grd.addColorStop(0.6, '#4d6f82');
  grd.addColorStop(1, '#22343f');
  g.fillStyle = grd;
  g.fillRect(8, 8, 116, 110);
  g.fillRect(132, 8, 116, 110);
  // fringe
  const cols = ['#ff2d55', '#ffd60a', '#30d158', '#0a84ff', '#ff9f0a'];
  for (let x = 8; x < 248; x += 8) {
    g.fillStyle = cols[(x / 8) % cols.length];
    g.beginPath();
    g.moveTo(x, 8);
    g.lineTo(x + 8, 8);
    g.lineTo(x + 4, 22);
    g.fill();
  }
  g.font = 'bold 14px "Nirmala UI","Noto Sans Devanagari",system-ui';
  g.fillStyle = '#ffe14d';
  g.textAlign = 'center';
  g.fillText('ॐ', 128, 120);
  const t = finish(c, false);
  cache.set('wind', t);
  return t;
}

/** Unpaved mountain road: packed dirt, gravel, wheel ruts, no markings. */
export function gravelRoadTexture(): THREE.Texture {
  if (cache.has('gravel')) return cache.get('gravel')!;
  const [c, g] = canvas(256, 512);
  const r = new Rng(17);
  g.fillStyle = '#9c8768';
  g.fillRect(0, 0, 256, 512);
  for (let k = 0; k < 14000; k++) {
    const v = r.int(-30, 30);
    g.fillStyle = `rgb(${150 + v},${132 + v},${104 + v})`;
    g.fillRect(r.int(0, 255), r.int(0, 511), r.int(1, 3), r.int(1, 3));
  }
  // pebbles
  for (let k = 0; k < 500; k++) {
    const v = r.int(150, 215);
    g.fillStyle = `rgb(${v},${v - 6},${v - 14})`;
    g.beginPath();
    g.arc(r.int(0, 255), r.int(0, 511), r.range(1.2, 3.2), 0, Math.PI * 2);
    g.fill();
  }
  // wheel ruts (darker, compacted) for both lanes
  for (const x of [50, 96, 160, 206]) {
    const grd = g.createLinearGradient(x - 14, 0, x + 14, 0);
    grd.addColorStop(0, 'rgba(70,58,42,0)');
    grd.addColorStop(0.5, 'rgba(70,58,42,0.32)');
    grd.addColorStop(1, 'rgba(70,58,42,0)');
    g.fillStyle = grd;
    g.fillRect(x - 14, 0, 28, 512);
  }
  // puddle stains / potholes
  for (let k = 0; k < 6; k++) {
    g.fillStyle = 'rgba(60,50,38,0.35)';
    g.beginPath();
    g.ellipse(r.int(30, 226), r.int(0, 511), r.int(6, 18), r.int(5, 12), r.next() * 3, 0, Math.PI * 2);
    g.fill();
  }
  // loose edges
  const grd = g.createLinearGradient(0, 0, 256, 0);
  grd.addColorStop(0, 'rgba(185,165,130,0.7)');
  grd.addColorStop(0.08, 'rgba(185,165,130,0)');
  grd.addColorStop(0.92, 'rgba(185,165,130,0)');
  grd.addColorStop(1, 'rgba(185,165,130,0.7)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 512);
  const t = finish(c);
  cache.set('gravel', t);
  return t;
}
