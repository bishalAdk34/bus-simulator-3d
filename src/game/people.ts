import * as THREE from 'three';
import { Rng } from '../utils/rng';
import type { PaxType } from './stops';
import { blob, loft, mergeParts, setDetail, tube, type Colorer, type Section } from '../utils/loft';
import { rigidSkin } from '../utils/skin';

/**
 * Villagers and passengers: smooth figures with hips/knees and shoulders/elbows,
 * dressed the way people on a Nepali hill bus are: daura-suruwal and dhaka
 * topi, kurta-salwar with a shawl, saris, school uniforms, trekking gear, a
 * doko basket on a namlo strap. They speed up and slow down, turn smoothly,
 * walk at their own pace (grandparents slowly, students briskly), climb the
 * roof ladder, and wave the bus down.
 */
const SHIRTS = ['#d64545', '#3a6fd8', '#e0a526', '#2e9e6a', '#8e44ad', '#f2f2f2', '#c2185b', '#00897b', '#5d6d7e', '#a04000'];
const PANTS = ['#2c2c34', '#4a4a55', '#3b3020', '#1e3a5f', '#5a5a4a'];
const SAREES = ['#d81b60', '#e53935', '#ff8f00', '#43a047', '#8e24aa', '#f4511e', '#c2185b', '#00838f'];
const KURTAS = ['#f06292', '#ffb300', '#7cb342', '#26a69a', '#ab47bc', '#ef5350', '#5c6bc0'];
const SKIN = ['#8d5a3b', '#a56d47', '#7a4b31', '#b07a52', '#93603f'];

export type Outfit = 'shirt' | 'daura' | 'sari' | 'kurta' | 'uniform' | 'trek';

export interface PersonLook {
  woman: boolean;
  skin: string;
  top: string;
  bottom: string;
  s: number; // height scale
  hat: 'topi' | 'hair' | 'long';
  hatColor: string;
  bag: string | null; // bag / doko colour
  outfit?: Outfit;
  shawl?: string | null;
  /** walking pace (m/s) */
  pace?: number;
  /** forward stoop (elderly) */
  stoop?: number;
  doko?: boolean;
  backpack?: boolean;
}

export function randomLook(rng: Rng, pax: PaxType = 'regular'): PersonLook {
  const woman = rng.chance(0.45);
  const outfit: Outfit = woman ? (rng.chance(0.55) ? 'sari' : 'kurta') : rng.chance(0.25) ? 'daura' : 'shirt';
  const top = outfit === 'sari' ? rng.pick(SAREES) : outfit === 'kurta' ? rng.pick(KURTAS) : outfit === 'daura' ? rng.pick(['#e8e2d0', '#d8d2c0', '#ece6d6']) : rng.pick(SHIRTS);
  const hat: PersonLook['hat'] = woman ? 'long' : outfit === 'daura' || rng.chance(0.4) ? 'topi' : 'hair';
  const look: PersonLook = {
    woman,
    skin: rng.pick(SKIN),
    top,
    bottom: outfit === 'sari' ? top : outfit === 'kurta' ? rng.pick(['#f2efe6', '#2c2c34', '#c9b79c']) : outfit === 'daura' ? top : rng.pick(PANTS),
    s: rng.range(0.92, 1.05) * (woman ? 0.95 : 1),
    hat,
    hatColor: hat === 'topi' ? rng.pick(['#7b1f1f', '#2f4f8f', '#5a3a1a', '#c0392b', '#2e5a3a']) : '#16110d',
    bag: rng.chance(0.3) ? rng.pick(['#a0773f', '#c0392b', '#2f4f8f', '#3a3a3a']) : null,
    outfit,
    shawl: outfit === 'kurta' ? rng.pick(['#f8bbd0', '#fff59d', '#b2ebf2', '#f5f5f5', '#ffccbc']) : outfit === 'daura' && rng.chance(0.4) ? '#5a4a3a' : null,
    pace: rng.range(1.15, 1.4),
    stoop: 0,
  };
  if (pax === 'student') {
    // school uniform: light blue shirt, navy / grey trousers or skirt, backpack
    look.outfit = 'uniform';
    look.top = '#cfe0f2';
    look.bottom = woman ? '#2f3f66' : '#4a505a';
    look.s = rng.range(0.84, 0.92);
    look.hat = woman ? 'long' : 'hair';
    look.hatColor = '#16110d';
    look.bag = rng.pick(['#1f4fa0', '#c0392b', '#2e9e6a']);
    look.backpack = true;
    look.shawl = null;
    look.pace = rng.range(1.45, 1.7);
  } else if (pax === 'elderly') {
    look.s = rng.range(0.86, 0.94);
    if (look.hat !== 'topi') look.hatColor = '#cfcac0'; // grey hair
    if (woman) {
      look.outfit = 'sari';
      look.top = look.bottom = rng.pick(['#7b1f3a', '#5a2a6a', '#8a3a1a', '#3a5a3a']);
      look.shawl = '#d8d2c0';
    } else {
      look.outfit = 'daura';
      look.top = look.bottom = rng.pick(['#e8e2d0', '#d8d2c0']);
      look.hat = 'topi';
      look.hatColor = rng.pick(['#7b1f1f', '#5a3a1a']);
      look.shawl = '#4a3a2e'; // waistcoat
    }
    look.pace = rng.range(0.6, 0.85);
    look.stoop = rng.range(0.18, 0.32);
  } else if (pax === 'tourist') {
    look.skin = rng.pick(['#e8c3a0', '#f0cfb0', '#d9a77f']);
    look.outfit = 'trek';
    look.top = rng.pick(['#2aa0c8', '#e0532c', '#3a7a3a', '#f2c40f']); // fleece
    look.bottom = rng.pick(['#6b6b5a', '#3a3f45']);
    look.hat = 'hair';
    look.hatColor = rng.pick(['#b8893a', '#6a4a2a', '#2a2018', '#d8b878']);
    look.bag = rng.pick(['#e0532c', '#1f4fa0', '#2a2a2a']); // big rucksack
    look.backpack = true;
    look.shawl = null;
    look.s = rng.range(1.0, 1.1);
    look.pace = rng.range(1.1, 1.3);
  } else if (pax === 'farmer') {
    look.bag = '#a0773f';
    look.doko = true;
    if (!woman) {
      look.outfit = rng.chance(0.5) ? 'daura' : 'shirt';
      look.top = rng.pick(['#e8e2d0', '#6a5a3a', '#3a6fd8']);
    }
    look.pace = rng.range(0.95, 1.15);
    look.stoop = 0.1; // the load on their back
  }
  return look;
}

// ---------------------------------------------------------------- geometry
const mats = new Map<string, THREE.MeshLambertMaterial>();
const vc = () => {
  let x = mats.get('vc');
  if (!x) mats.set('vc', (x = new THREE.MeshLambertMaterial({ vertexColors: true })));
  return x;
};
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

/** Cloth shading: a subtle weave and folds so it doesn't read as plastic. */
function cloth(c: string, opts: { pattern?: 'dhaka' | 'border' | 'check'; accent?: string; dark?: number } = {}): Colorer {
  const base = new THREE.Color(c);
  const acc = new THREE.Color(opts.accent ?? '#f2c40f');
  return (p, n, _u, v, out) => {
    out.copy(base);
    // fold shadows down the cloth
    out.multiplyScalar(0.9 + 0.1 * Math.sin(v * Math.PI * 12 + p.y * 9));
    if (opts.pattern === 'dhaka') {
      const k = (Math.floor(p.y * 90) + Math.floor((Math.atan2(p.x, p.z) + 3.2) * 8)) % 4;
      if (k === 0) out.lerp(acc, 0.7);
      else if (k === 2) out.lerp(new THREE.Color('#1a1a1a'), 0.35);
    } else if (opts.pattern === 'border' && p.y < 0.14) out.lerp(acc, 0.8);
    else if (opts.pattern === 'check' && (Math.floor(p.y * 30) + Math.floor(Math.atan2(p.x, p.z) * 6)) % 2 === 0) out.multiplyScalar(0.85);
    if (opts.dark) out.multiplyScalar(1 - opts.dark);
    if (n.y < -0.4) out.multiplyScalar(0.85);
  };
}
function skinC(c: string): Colorer {
  const base = new THREE.Color(c);
  const lip = new THREE.Color(c).multiplyScalar(0.72);
  return (p, _n, _u, _v, out) => {
    out.copy(base);
    // a touch of colour on the cheeks / lips
    if (p.z > 0.07 && p.y < 1.5 && p.y > 1.47 && Math.abs(p.x) < 0.03) out.copy(lip);
  };
}

interface Rig {
  root: THREE.Group;
  upper: THREE.Group; // pivot at the hips: torso, arms, head lean with it
  hipL: THREE.Group;
  hipR: THREE.Group;
  kneeL: THREE.Group;
  kneeR: THREE.Group;
  shL: THREE.Group;
  shR: THREE.Group;
  elL: THREE.Group;
  elR: THREE.Group;
  head: THREE.Group;
  skirt: THREE.Object3D | null;
}

const HIP = 0.86;
const THIGH = 0.42;
const SHIN = 0.44;
const SHOULDER = 1.36;
const UARM = 0.28;
const FARM = 0.26;

function limb(len: number, r0: number, r1: number, c: Colorer, front = 0): THREE.BufferGeometry {
  const secs: Section[] = [
    { p: [0, 0.02, 0], a: r0 * 0.85, b: r0 * 0.85 },
    { p: [0, -len * 0.15, front * 0.3], a: r0, b: r0 * 1.05 },
    { p: [0, -len * 0.55, front], a: (r0 + r1) * 0.5, b: (r0 + r1) * 0.52 },
    { p: [0, -len, 0], a: r1, b: r1 },
    { p: [0, -len - r1 * 0.6, 0], a: r1 * 0.7, b: r1 * 0.7 },
  ];
  return loft(secs, 10, Z, c, 2);
}

function buildRig(lk: PersonLook): Rig {
  const root = new THREE.Group();
  const w = lk.woman;
  const outfit = lk.outfit ?? (w ? 'sari' : 'shirt');
  const skin = skinC(lk.skin);
  const topC = cloth(lk.top, outfit === 'sari' ? { pattern: 'border', accent: '#f2c40f' } : outfit === 'shirt' && lk.top !== '#f2f2f2' ? { pattern: 'check' } : {});
  const botC = cloth(lk.bottom, outfit === 'sari' ? { pattern: 'border', accent: '#f2c40f' } : {});
  const longTop = outfit === 'daura' || outfit === 'kurta';
  const longSkirt = outfit === 'sari' || (outfit === 'uniform' && w);

  // ---- legs (trousers / salwar / bare shins under a skirt) ----
  const legR = outfit === 'kurta' ? 0.075 : outfit === 'daura' ? 0.062 : 0.068;
  const mkLeg = (x: number) => {
    const hip = new THREE.Group();
    hip.position.set(x, HIP, 0);
    root.add(hip);
    hip.add(new THREE.Mesh(limb(THIGH, legR, legR * 0.78, longSkirt ? skin : botC, 0.01), vc()));
    const knee = new THREE.Group();
    knee.position.y = -THIGH;
    hip.add(knee);
    const shinC = longSkirt && outfit !== 'sari' ? skin : botC;
    const parts = [limb(SHIN - 0.06, legR * 0.78, legR * (outfit === 'kurta' ? 0.75 : 0.55), shinC, -0.012)];
    // shoe / chappal
    const shoe = outfit === 'trek' || outfit === 'uniform' ? '#2a2a2a' : lk.skin;
    parts.push(blob(0, -SHIN + 0.035, 0.045, 0.045, 0.035, 0.11, shoe, undefined, 10));
    if (shoe === lk.skin) parts.push(blob(0, -SHIN + 0.008, 0.045, 0.05, 0.01, 0.12, '#3a2a1e', undefined, 8)); // chappal sole
    knee.add(new THREE.Mesh(mergeParts(parts), vc()));
    return { hip, knee };
  };
  const L = mkLeg(0.095);
  const R = mkLeg(-0.095);
  for (const m of [...L.hip.children, ...L.knee.children, ...R.hip.children, ...R.knee.children]) (m as THREE.Mesh).castShadow = true;

  // ---- upper body on a hip pivot ----
  const upper = new THREE.Group();
  upper.position.y = HIP;
  root.add(upper);
  const y0 = -HIP; // geometry below is in root coordinates, shifted into the pivot
  const tsecs: Section[] = (w
    ? [
        [0.84, 0.175, 0.12],
        [0.96, 0.17, 0.115],
        [1.08, 0.14, 0.1],
        [1.22, 0.165, 0.125],
        [1.33, 0.17, 0.105],
        [1.39, 0.12, 0.08],
        [1.44, 0.05, 0.05],
      ]
    : [
        [0.84, 0.165, 0.11],
        [0.96, 0.16, 0.105],
        [1.1, 0.155, 0.1],
        [1.25, 0.185, 0.115],
        [1.35, 0.2, 0.1],
        [1.41, 0.11, 0.075],
        [1.46, 0.052, 0.052],
      ]
  ).map(([yy, a, b]) => ({ p: [0, yy + y0, 0] as [number, number, number], a, b }));
  const uParts: THREE.BufferGeometry[] = [loft(tsecs, 16, Z, topC)];
  // long tunic (daura / kurta) flaring to the knee
  if (longTop) {
    uParts.push(
      loft(
        [
          { p: [0, 1.0 + y0, 0], a: 0.165, b: 0.11 },
          { p: [0, 0.8 + y0, 0], a: 0.19, b: 0.14 },
          { p: [0, 0.6 + y0, 0.01], a: 0.21, b: 0.16 },
          { p: [0, 0.48 + y0, 0.01], a: 0.215, b: 0.165 },
        ],
        16,
        Z,
        cloth(lk.top, { dark: 0.04 }),
        2,
      ),
    );
  }
  // shawl / waistcoat
  if (lk.shawl) {
    if (outfit === 'daura') uParts.push(loft(tsecs.slice(1, 5).map((s) => ({ p: s.p, a: s.a + 0.012, b: s.b + 0.012 })), 16, Z, cloth(lk.shawl)));
    else uParts.push(tube([[0.17, 1.36 + y0, -0.02], [0.05, 1.24 + y0, 0.13], [-0.1, 1.05 + y0, 0.12], [-0.17, 0.92 + y0, 0.02]], 0.05, 0.045, cloth(lk.shawl)));
  }
  // sari pallu over the shoulder
  if (outfit === 'sari') uParts.push(tube([[0.15, 1.38 + y0, 0.04], [0.02, 1.25 + y0, 0.135], [-0.13, 1.06 + y0, 0.12], [-0.18, 0.95 + y0, 0.05]], 0.055, 0.06, cloth(lk.top, { pattern: 'border', accent: '#f2c40f' })));
  // belt for trousers
  if (outfit === 'shirt' || outfit === 'trek' || (outfit === 'uniform' && !w)) uParts.push(loft([{ p: [0, 0.9 + y0, 0], a: 0.167, b: 0.112 }, { p: [0, 0.935 + y0, 0], a: 0.167, b: 0.112 }], 16, Z, cloth('#2a2018'), 1));
  // loads on the back
  if (lk.doko) {
    const basket = cloth(lk.bag ?? '#a0773f', { pattern: 'check' });
    uParts.push(loft([{ p: [0, 0.95 + y0, -0.24], a: 0.1, b: 0.08 }, { p: [0, 1.25 + y0, -0.3], a: 0.2, b: 0.17 }, { p: [0, 1.5 + y0, -0.36], a: 0.25, b: 0.21 }], 12, Z, basket, 3));
    uParts.push(tube([[-0.18, 1.45 + y0, -0.3], [-0.1, 1.62 + y0, -0.05], [0, 1.64 + y0, 0.06], [0.1, 1.62 + y0, -0.05], [0.18, 1.45 + y0, -0.3]], 0.012, 0.012, '#6a4a2a')); // namlo strap
  } else if (lk.backpack) {
    uParts.push(blob(0, 1.18 + y0, -0.17, 0.15, outfit === 'trek' ? 0.27 : 0.18, 0.1, cloth(lk.bag ?? '#2a2a2a', { dark: 0.05 })));
    if (outfit === 'trek') uParts.push(blob(0, 1.44 + y0, -0.18, 0.13, 0.05, 0.08, cloth('#3a3a3a'))); // bedroll
  } else if (lk.bag) uParts.push(blob(0.17, 0.95 + y0, 0.03, 0.05, 0.12, 0.13, cloth(lk.bag, { dark: 0.05 }))); // jhola on a strap
  const torso = new THREE.Mesh(mergeParts(uParts), vc());
  torso.castShadow = true;
  upper.add(torso);

  // ---- arms ----
  const sleeve = outfit === 'sari' || outfit === 'kurta' ? skin : topC;
  const mkArm = (x: number) => {
    const sh = new THREE.Group();
    sh.position.set(x, SHOULDER + y0 - 0.02, 0);
    upper.add(sh);
    sh.add(new THREE.Mesh(limb(UARM, 0.05, 0.042, outfit === 'sari' ? skin : topC), vc()));
    const el = new THREE.Group();
    el.position.y = -UARM;
    sh.add(el);
    const fparts = [limb(FARM - 0.04, 0.042, 0.033, outfit === 'trek' || outfit === 'daura' ? topC : sleeve === topC && outfit === 'uniform' ? skin : skin)];
    fparts.push(blob(0, -FARM + 0.01, 0.005, 0.03, 0.055, 0.042, skin, undefined, 10)); // hand
    el.add(new THREE.Mesh(mergeParts(fparts), vc()));
    for (const m of [...sh.children, ...el.children]) (m as THREE.Mesh).castShadow = true;
    return { sh, el };
  };
  const AL = mkArm(w ? 0.185 : 0.205);
  const AR = mkArm(w ? -0.185 : -0.205);

  // ---- head ----
  const head = new THREE.Group();
  head.position.y = 1.47 + y0;
  upper.add(head);
  const hy = 0.08; // head centre above the neck pivot
  const hp: THREE.BufferGeometry[] = [];
  hp.push(blob(0, hy, 0.005, 0.092, 0.112, 0.1, skin, undefined, 18));
  hp.push(blob(0, hy - 0.06, 0.03, 0.062, 0.05, 0.06, skin, undefined, 12)); // jaw / chin
  hp.push(blob(0, hy - 0.005, 0.098, 0.016, 0.03, 0.02, skin, undefined, 8)); // nose
  for (const sx of [-1, 1]) {
    hp.push(blob(sx * 0.034, hy + 0.018, 0.088, 0.013, 0.009, 0.006, '#141010', undefined, 8)); // eyes
    hp.push(blob(sx * 0.034, hy + 0.038, 0.09, 0.018, 0.005, 0.006, lk.hatColor === '#cfcac0' ? '#cfcac0' : '#1a1410', undefined, 6)); // brows
    hp.push(blob(sx * 0.092, hy, 0.0, 0.014, 0.026, 0.014, skin, undefined, 8)); // ears
  }
  hp.push(blob(0, hy - 0.045, 0.087, 0.022, 0.006, 0.008, new THREE.Color(lk.skin).multiplyScalar(0.65).getStyle(), undefined, 6)); // mouth
  // hair / topi
  const hairC = lk.hatColor;
  if (lk.hat === 'topi') {
    hp.push(blob(0, hy + 0.035, -0.01, 0.094, 0.07, 0.1, '#16110d', undefined, 12)); // hair under it
    hp.push(
      loft(
        [
          { p: [0, hy + 0.055, 0], a: 0.1, b: 0.112 },
          { p: [0, hy + 0.1, -0.005], a: 0.098, b: 0.108 },
          { p: [0, hy + 0.15, -0.015], a: 0.085, b: 0.09 },
          { p: [0, hy + 0.165, -0.02], a: 0.02, b: 0.03 },
        ],
        14,
        Z,
        cloth(hairC, { pattern: 'dhaka', accent: '#f2f2f2' }),
        2,
      ),
    );
  } else if (lk.hat === 'long') {
    hp.push(blob(0, hy + 0.03, -0.012, 0.098, 0.1, 0.104, hairC, undefined, 14));
    hp.push(tube([[0, hy + 0.0, -0.09], [0, hy - 0.12, -0.11], [0, hy - 0.32, -0.12]], 0.035, 0.02, hairC)); // plait
    hp.push(blob(0, hy + 0.105, 0.035, 0.006, 0.004, 0.06, '#c62828', undefined, 6)); // sindoor parting
  } else {
    hp.push(blob(0, hy + 0.035, -0.01, 0.097, 0.088, 0.103, hairC, undefined, 14));
  }
  // neck
  hp.push(loft([{ p: [0, -0.04, 0], a: 0.045, b: 0.045 }, { p: [0, 0.02, 0.005], a: 0.042, b: 0.042 }], 10, Z, skin, 1));
  const hm = new THREE.Mesh(mergeParts(hp), vc());
  hm.castShadow = true;
  head.add(hm);

  // ---- skirt (sari, kurta-salwar girls' uniform skirt) on the root: swings a little ----
  let skirt: THREE.Object3D | null = null;
  if (longSkirt) {
    const sc = outfit === 'sari' ? cloth(lk.bottom, { pattern: 'border', accent: '#f2c40f' }) : cloth(lk.bottom);
    const bottomY = outfit === 'sari' ? 0.05 : 0.42;
    const g = loft(
      [
        { p: [0, 0.98, 0], a: 0.165, b: 0.12 },
        { p: [0, 0.82, 0], a: 0.2, b: 0.15 },
        { p: [0, 0.5, 0.01], a: 0.2, b: 0.16 },
        { p: [0, bottomY + 0.08, 0.015], a: 0.205, b: 0.17 },
        { p: [0, bottomY, 0.015], a: 0.2, b: 0.165 },
      ],
      18,
      Z,
      sc,
      2,
    );
    const sm = new THREE.Mesh(g, vc());
    skirt = new THREE.Group(); // pivot (a bone once skinned) so it can sway
    skirt.add(sm);
    root.add(skirt);
  }
  root.scale.setScalar(lk.s);
  return { root, upper, hipL: L.hip, hipR: R.hip, kneeL: L.knee, kneeR: R.knee, shL: AL.sh, shR: AR.sh, elL: AL.el, elR: AR.el, head, skirt };
}

/**
 * The whole figure as one skinned mesh per detail level (single draw call):
 * full detail up close, a light version past 30 m, not drawn past 160 m.
 */
function skinnedRig(lk: PersonLook): { rig: Rig; object: THREE.Object3D } {
  setDetail(0.62);
  const hi = buildRig(lk);
  setDetail(0.3);
  const lo = buildRig(lk);
  setDetail(1);
  const { object, boneOf } = rigidSkin([hi.root, lo.root], vc(), [0, 30], 160, 1);
  const b = (o: THREE.Object3D) => boneOf.get(o)! as unknown as THREE.Group;
  const rig: Rig = {
    root: b(hi.root),
    upper: b(hi.upper),
    hipL: b(hi.hipL),
    hipR: b(hi.hipR),
    kneeL: b(hi.kneeL),
    kneeR: b(hi.kneeR),
    shL: b(hi.shL),
    shR: b(hi.shR),
    elL: b(hi.elL),
    elR: b(hi.elR),
    head: b(hi.head),
    skirt: hi.skirt ? b(hi.skirt) : null,
  };
  return { rig, object };
}

const damp = (x: number, to: number, k: number, dt: number) => x + (to - x) * Math.min(1, dt * k);

export class Person {
  group = new THREE.Group();
  private rig: Rig;
  private rigHolder!: THREE.Object3D;
  private phase = Math.random() * 6;
  private cur = 0; // current ground speed
  private idleT = Math.random() * 5;
  private lookYaw = 0;
  target: THREE.Vector3 | null = null;
  speed = 1.3;
  onArrive: (() => void) | null = null;
  dest = 0; // destination stop index (for waiting passengers)
  userData: Record<string, unknown> = {};
  /** waving the bus down */
  wave = false;
  /** bent to a job with both hands (filling the tank, fixing the bus) */
  working = false;
  private delay = 0;
  private afterDelay: (() => void) | null = null;
  private climbing = 0;

  /** what they look like; a rider keeps it, so the same person sits in the bus and walks off later */
  look: PersonLook;

  constructor(rng: Rng, look: PersonLook = randomLook(rng)) {
    this.look = look;
    const sk = skinnedRig(look);
    this.rig = sk.rig;
    this.rigHolder = sk.object;
    this.group.add(this.rigHolder);
    this.speed = look.pace ?? 1.3;
    this.rig.upper.rotation.x = look.stoop ?? 0;
  }

  /** Static pose for decorations (traffic police): right arm out, palm up the road. */
  signal() {
    this.rig.shR.rotation.set(-1.45, 0, -0.2);
    this.rig.elR.rotation.x = -0.25;
  }

  /** Run `cb` after `sec` seconds of game time (pauses with the game). */
  after(sec: number, cb: () => void) {
    this.delay = sec;
    this.afterDelay = cb;
  }

  /** Turn to look at a point. */
  face(p: THREE.Vector3) {
    this.group.rotation.y = Math.atan2(p.x - this.group.position.x, p.z - this.group.position.z);
  }

  walkTo(p: THREE.Vector3, onArrive: () => void) {
    this.target = p.clone();
    this.onArrive = onArrive;
  }

  update(dt: number) {
    if (this.afterDelay) {
      this.delay -= dt;
      if (this.delay <= 0) {
        const cb = this.afterDelay;
        this.afterDelay = null;
        cb();
      }
    }
    const R = this.rig;
    const stoop = this.look.stoop ?? 0;
    if (!this.target) {
      this.cur = 0;
      this.climbing = 0;
      this.pose(dt, 0, false);
      // idle: shift weight, glance around, wave if flagging the bus down
      this.idleT -= dt;
      if (this.idleT < 0) {
        this.idleT = 2 + Math.random() * 5;
        this.lookYaw = (Math.random() - 0.5) * 1.2;
      }
      R.head.rotation.y = damp(R.head.rotation.y, this.lookYaw, 2, dt);
      R.upper.rotation.z = Math.sin(this.phase * 0.5) * 0.02;
      this.phase += dt;
      if (this.wave) {
        R.shR.rotation.x = damp(R.shR.rotation.x, -2.7, 6, dt);
        R.shR.rotation.z = -0.25 + Math.sin(this.phase * 7) * 0.35;
        R.elR.rotation.x = -0.4;
        R.head.rotation.y = 0;
      } else R.shR.rotation.z = damp(R.shR.rotation.z, 0, 4, dt);
      if (this.working) {
        R.shL.rotation.x = damp(R.shL.rotation.x, -1.1, 6, dt);
        R.shR.rotation.x = -1.15 + Math.sin(this.phase * 5) * 0.14;
        R.elL.rotation.x = R.elR.rotation.x = -0.45;
        R.head.rotation.y = 0;
      }
      R.upper.rotation.x = damp(R.upper.rotation.x, this.working ? 0.3 : stoop, 3, dt);
      return;
    }
    const pos = this.group.position;
    const dx = this.target.x - pos.x;
    const dz = this.target.z - pos.z;
    const dy = this.target.y - pos.y;
    const dist = Math.hypot(dx, dz);
    // a ladder / steep step: climb straight up or down
    if (dist < 0.45 && Math.abs(dy) > 0.35) {
      this.climbing = 1;
      const step = Math.min(Math.abs(dy), 0.75 * dt);
      pos.y += Math.sign(dy) * step;
      pos.x += dx * Math.min(1, dt * 3);
      pos.z += dz * Math.min(1, dt * 3);
      this.phase += dt * 6;
      this.pose(dt, 0, true);
      return;
    }
    this.climbing = 0;
    if (dist < 0.12) {
      pos.set(this.target.x, this.target.y, this.target.z);
      this.target = null;
      const cb = this.onArrive;
      this.onArrive = null;
      cb?.();
      return;
    }
    // ease in / out: start walking, slow down for the last step
    const want = Math.min(this.speed, 0.6 + dist * 1.6);
    this.cur = damp(this.cur, want, 3.5, dt);
    const step = Math.min(dist, this.cur * dt);
    pos.x += (dx / dist) * step;
    pos.z += (dz / dist) * step;
    pos.y += dy * Math.min(1, dt * 5);
    // turn smoothly toward where they're going
    let dh = Math.atan2(dx, dz) - this.group.rotation.y;
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;
    this.group.rotation.y += dh * Math.min(1, dt * 7);
    // stride ~0.7 m per step at normal pace
    this.phase += (dt * this.cur * Math.PI) / (0.62 * this.look.s);
    R.head.rotation.y = damp(R.head.rotation.y, 0, 3, dt);
    R.upper.rotation.x = damp(R.upper.rotation.x, stoop + this.cur * 0.04, 3, dt);
    this.pose(dt, Math.min(1, this.cur / 1.2), false);
  }

  /** Walk / climb / stand pose. g = gait amount 0..1. */
  private pose(dt: number, g: number, climb: boolean) {
    const R = this.rig;
    const s = Math.sin(this.phase);
    const c = Math.cos(this.phase);
    if (climb) {
      // hands over hands up the ladder
      R.shL.rotation.x = -2.4 + s * 0.4;
      R.shR.rotation.x = -2.4 - s * 0.4;
      R.elL.rotation.x = R.elR.rotation.x = -0.6;
      R.hipL.rotation.x = -0.6 - Math.max(0, s) * 0.6;
      R.hipR.rotation.x = -0.6 - Math.max(0, -s) * 0.6;
      R.kneeL.rotation.x = 0.9 + Math.max(0, s) * 0.5;
      R.kneeR.rotation.x = 0.9 + Math.max(0, -s) * 0.5;
      return;
    }
    const amp = 0.48 * g;
    // legs: thigh swings, knee bends as the foot comes through
    R.hipL.rotation.x = damp(R.hipL.rotation.x, -s * amp, 14, dt);
    R.hipR.rotation.x = damp(R.hipR.rotation.x, s * amp, 14, dt);
    R.kneeL.rotation.x = damp(R.kneeL.rotation.x, Math.max(0, c) * 0.9 * g + 0.03, 14, dt);
    R.kneeR.rotation.x = damp(R.kneeR.rotation.x, Math.max(0, -c) * 0.9 * g + 0.03, 14, dt);
    // arms swing opposite, elbows a little bent
    if ((!this.wave && !this.working) || g > 0) {
      R.shL.rotation.x = damp(R.shL.rotation.x, s * amp * 0.75, 10, dt);
      R.shR.rotation.x = damp(R.shR.rotation.x, -s * amp * 0.75, 10, dt);
      R.elL.rotation.x = damp(R.elL.rotation.x, -0.15 - Math.max(0, s) * 0.35 * g, 10, dt);
      R.elR.rotation.x = damp(R.elR.rotation.x, -0.15 - Math.max(0, -s) * 0.35 * g, 10, dt);
    }
    R.shL.rotation.z = 0.06;
    if (!this.wave) R.shR.rotation.z = -0.06;
    // body bob and a little hip sway
    R.root.position.y = Math.abs(c) * 0.025 * g;
    R.upper.rotation.y = s * 0.08 * g;
    if (R.skirt) R.skirt.rotation.x = s * 0.04 * g;
  }
}
