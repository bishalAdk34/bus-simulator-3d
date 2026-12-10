import * as THREE from 'three';
import { blob, loft, mergeParts, setDetail, tube, type Colorer, type Section } from '../utils/loft';
import { rigidSkin } from '../utils/skin';
import { fbm2 } from '../utils/noise';

/**
 * Animals on the road: Nepali hill zebu cattle (hump, dewlap, short horns),
 * Khari goats and lean street dogs. Bodies are smooth lofted anatomy (barrel,
 * chest, haunches, neck, skull, muzzle) with coat colours painted per vertex
 * (pale bellies, dark muzzles, patches), two-jointed legs (shoulder/hip and
 * knee/hock) driven by a four-beat walk, grazing, ear flicks, tail swish and
 * lying down with folded legs. Local frame: +X forward, ground at y = 0.
 */
export type AnimalKind = 'cow' | 'goat' | 'dog';

interface Leg {
  upper: THREE.Object3D;
  lower: THREE.Object3D;
  front: boolean;
  phase: number; // fraction of the gait cycle
}

interface Anim {
  legs: Leg[];
  neck: THREE.Object3D;
  head: THREE.Object3D;
  ears: THREE.Object3D[];
  tail: THREE.Object3D;
  body: THREE.Object3D;
  t: number;
  graze: number;
  idleT: number;
  earT: number;
  lying: boolean;
  lie: number; // 0 standing .. 1 lying
  legLen: number;
  stride: number;
  standY: number;
  kind: AnimalKind;
}

let animalMat: THREE.MeshLambertMaterial | null = null;
function mat(): THREE.MeshLambertMaterial {
  if (!animalMat) animalMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  return animalMat;
}
const meshOf = (g: THREE.BufferGeometry) => {
  const m = new THREE.Mesh(g, mat());
  m.castShadow = true;
  return m;
};

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);

interface Coat {
  base: string;
  belly: string;
  dark: string; // muzzle / points
  patch?: string; // patches colour
  patchAmt?: number; // 0..1 share of patches
  stripe?: string; // dorsal stripe
  hoof: string;
}

const COW_COATS: Coat[] = [
  { base: '#e6e0d3', belly: '#f1ede4', dark: '#9b958b', hoof: '#2a2420' }, // white zebu, grey hump/neck
  { base: '#7b4a2b', belly: '#a27b58', dark: '#2e1f16', hoof: '#1e1712' }, // red-brown hill cow
  { base: '#2b2725', belly: '#3a3532', dark: '#151312', patch: '#e9e3d6', patchAmt: 0.32, hoof: '#141110' }, // black with white patches
  { base: '#b98d5c', belly: '#d8bd97', dark: '#5a432f', hoof: '#2a2018' }, // fawn
];
const GOAT_COATS: Coat[] = [
  { base: '#211c19', belly: '#2b2521', dark: '#141110', hoof: '#0f0d0c' }, // black Khari
  { base: '#7a5236', belly: '#a5825f', dark: '#2a1d14', stripe: '#24190f', hoof: '#1a1410' }, // brown with dorsal stripe
  { base: '#ebe6dc', belly: '#f4f1ea', dark: '#c9bfae', hoof: '#3a3028' }, // white
  { base: '#e8e2d6', belly: '#f0ece4', dark: '#3a2c22', patch: '#3a2c22', patchAmt: 0.45, hoof: '#1a1410' }, // piebald
];
const DOG_COATS: Coat[] = [
  { base: '#b8834f', belly: '#e3cfae', dark: '#3a2a1e', hoof: '#2a2018' }, // classic tan street dog
  { base: '#262220', belly: '#b07a45', dark: '#161312', hoof: '#161312' }, // black and tan
  { base: '#d8c9ad', belly: '#efe6d4', dark: '#6a5444', hoof: '#4a3a2e' }, // cream
  { base: '#8a6a4a', belly: '#c8a983', dark: '#2e241b', patch: '#2a221a', patchAmt: 0.25, hoof: '#2a2018' }, // brindled brown
];

interface Spec {
  L: number; // body length (rump to chest)
  H: number; // height at the withers
  W: number; // half width of the barrel
  D: number; // half depth of the barrel
  legR: number; // leg thickness at the forearm
  hoofs: boolean;
  neckLen: number;
  neckR: number;
  neckRise: number;
  headLen: number;
  headR: number;
  muzzleR: number;
  droop: number; // how much the face points down
  ear: { len: number; w: number; tilt: number; up: number };
  horns: 'zebu' | 'goat' | null;
  hump: number;
  dewlap: number;
  beard: boolean;
  tail: { len: number; r: number; tuft: number; curl: boolean };
}

const SPECS: Record<AnimalKind, Spec> = {
  cow: { L: 1.55, H: 1.18, W: 0.3, D: 0.34, legR: 0.055, hoofs: true, neckLen: 0.42, neckR: 0.16, neckRise: 0.06, headLen: 0.46, headR: 0.1, muzzleR: 0.068, droop: 0.32, ear: { len: 0.17, w: 0.06, tilt: 0.15, up: 0 }, horns: 'zebu', hump: 0.13, dewlap: 0.16, beard: false, tail: { len: 0.75, r: 0.022, tuft: 0.07, curl: false } },
  goat: { L: 0.74, H: 0.62, W: 0.15, D: 0.17, legR: 0.024, hoofs: true, neckLen: 0.24, neckR: 0.07, neckRise: 0.16, headLen: 0.22, headR: 0.055, muzzleR: 0.035, droop: 0.5, ear: { len: 0.12, w: 0.035, tilt: 0.95, up: 0 }, horns: 'goat', hump: 0, dewlap: 0, beard: true, tail: { len: 0.11, r: 0.016, tuft: 0, curl: false } },
  dog: { L: 0.66, H: 0.52, W: 0.12, D: 0.14, legR: 0.024, hoofs: false, neckLen: 0.2, neckR: 0.065, neckRise: 0.13, headLen: 0.24, headR: 0.06, muzzleR: 0.034, droop: 0.12, ear: { len: 0.09, w: 0.035, tilt: -0.15, up: 1 }, horns: null, hump: 0, dewlap: 0, beard: false, tail: { len: 0.3, r: 0.018, tuft: 0, curl: true } },
};

/** Coat painter: belly lighter, back slightly darker, patches / stripe, noise mottling. */
function coat(c: Coat, seed: number, opts: { dark?: (p: THREE.Vector3) => number; bellyY?: number } = {}): Colorer {
  const base = new THREE.Color(c.base);
  const belly = new THREE.Color(c.belly);
  const dark = new THREE.Color(c.dark);
  const patch = c.patch ? new THREE.Color(c.patch) : null;
  const stripe = c.stripe ? new THREE.Color(c.stripe) : null;
  return (p, n, _u, _v, out) => {
    out.copy(base);
    // underside lighter (counter-shading), top a touch darker
    const down = Math.max(0, -n.y);
    out.lerp(belly, Math.min(1, down * 1.3));
    if (n.y > 0.5) out.multiplyScalar(0.94 + 0.06 * (1 - n.y));
    if (patch && c.patchAmt) {
      const f = fbm2(p.x * 4.1 + seed * 7.3 + p.y * 1.7, p.z * 4.6 + p.y * 3.3 + seed, 3);
      if (f > 0.5 - c.patchAmt) out.lerp(patch, Math.min(1, (f - (0.5 - c.patchAmt)) * 9));
    }
    if (stripe && n.y > 0.75 && Math.abs(p.z) < 0.035) out.lerp(stripe, 0.85);
    if (opts.dark) out.lerp(dark, Math.min(1, Math.max(0, opts.dark(p))));
    // fine mottling so it doesn't look like plastic
    const m = fbm2(p.x * 22 + seed, p.y * 19 + p.z * 23, 2);
    out.multiplyScalar(0.93 + 0.12 * m);
  };
}

/**
 * One skinned mesh per detail level (near / far), sharing a skeleton: the whole
 * animal is a single draw call. Low detail past 45 m.
 */
export function buildAnimal(kind: AnimalKind, variant: number): THREE.Object3D {
  setDetail(0.72);
  const hi = buildAnimalRig(kind, variant);
  setDetail(0.34);
  const lo = buildAnimalRig(kind, variant);
  setDetail(1);
  const { object, boneOf } = rigidSkin([hi, lo], mat(), [0, 45], 700, 1);
  const a = hi.userData.anim as Anim;
  const b = (o: THREE.Object3D) => boneOf.get(o)!;
  const anim: Anim = {
    ...a,
    legs: a.legs.map((l) => ({ ...l, upper: b(l.upper), lower: b(l.lower) })),
    neck: b(a.neck),
    head: b(a.head),
    ears: a.ears.map(b),
    tail: b(a.tail),
    body: b(a.body),
  };
  object.userData.anim = anim;
  return object;
}

function buildAnimalRig(kind: AnimalKind, variant: number): THREE.Object3D {
  const S = SPECS[kind];
  const coats = kind === 'cow' ? COW_COATS : kind === 'goat' ? GOAT_COATS : DOG_COATS;
  const C = coats[variant % coats.length];
  const seed = variant * 3.7 + (kind === 'cow' ? 1 : kind === 'goat' ? 2 : 3);
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const legLen = S.H - S.D * 1.05; // ground to the leg pivot inside the barrel
  const backY = S.H; // withers height
  const cy = backY - S.D; // barrel centre height
  body.position.y = 0;

  // ---- barrel: rump → loin → belly → chest ----
  const L = S.L;
  const secs: Section[] = [
    { p: [-L * 0.52, cy + S.D * 0.55, 0], a: S.W * 0.08, b: S.D * 0.08 },
    { p: [-L * 0.5, cy + S.D * 0.4, 0], a: S.W * 0.55, b: S.D * 0.55 },
    { p: [-L * 0.42, cy + S.D * 0.18, 0], a: S.W * 0.86, b: S.D * 0.86 }, // haunches
    { p: [-L * 0.26, cy + S.D * 0.02, 0], a: S.W * 0.9, b: S.D * 0.9 },
    { p: [-L * 0.05, cy - S.D * 0.04, 0], a: S.W, b: S.D * (kind === 'dog' ? 0.82 : 1) }, // belly (a dog is tucked up)
    { p: [L * 0.16, cy - S.D * 0.02, 0], a: S.W * 0.97, b: S.D * 0.98 },
    { p: [L * 0.34, cy + S.D * 0.02, 0], a: S.W * 0.88, b: S.D * 1.02 }, // deep chest
    { p: [L * 0.46, cy + S.D * 0.12, 0], a: S.W * 0.68, b: S.D * 0.85 },
    { p: [L * 0.52, cy + S.D * 0.22, 0], a: S.W * 0.3, b: S.D * 0.45 },
    { p: [L * 0.54, cy + S.D * 0.25, 0], a: S.W * 0.05, b: S.D * 0.08 },
  ];
  const paint = coat(C, seed, kind === 'cow' && variant % 4 === 0 ? { dark: (p) => (p.x > L * 0.2 && p.y > cy ? (p.x - L * 0.2) * 1.2 : 0) * 0.7 } : {});
  const parts: THREE.BufferGeometry[] = [loft(secs, 18, Y, paint)];
  // zebu hump: rises out of the withers (mostly buried in the back so it blends)
  if (S.hump) parts.push(blob(L * 0.33, backY - S.hump * 0.55, 0, S.hump * 1.7, S.hump * 1.25, S.W * 0.5, coat(C, seed, { dark: () => (variant % 4 === 0 ? 0.55 : 0.1) }), new THREE.Euler(0, 0, -0.25), 16));
  // hip bones just showing through the skin (cattle and goats are bony)
  if (kind !== 'dog') for (const z of [-1, 1]) parts.push(blob(-L * 0.38, cy + S.D * 0.6, z * S.W * 0.55, S.W * 0.22, S.D * 0.16, S.W * 0.2, paint, undefined, 10));
  if (kind === 'cow') parts.push(blob(-L * 0.12, cy - S.D * 0.9, 0, 0.09, 0.07, 0.1, '#d9aa98')); // udder
  body.add(meshOf(mergeParts(parts)));

  // ---- neck + head on a pivot at the base of the neck (grazing lowers both) ----
  const neck = new THREE.Group();
  neck.position.set(L * 0.42, cy + S.D * 0.35, 0);
  body.add(neck);
  const nl = S.neckLen;
  const npaint = coat(C, seed + 1, kind === 'cow' && variant % 4 === 0 ? { dark: () => 0.45 } : {});
  const nParts: THREE.BufferGeometry[] = [
    loft(
      [
        { p: [-0.05, -0.02, 0], a: S.neckR * 1.15, b: S.neckR * 1.5 },
        { p: [nl * 0.35, S.neckRise * 0.5, 0], a: S.neckR * 0.95, b: S.neckR * 1.2 },
        { p: [nl * 0.75, S.neckRise, 0], a: S.neckR * 0.8, b: S.neckR * 0.95 },
        { p: [nl, S.neckRise * 1.05, 0], a: S.neckR * 0.7, b: S.neckR * 0.8 },
      ],
      14,
      Y,
      npaint,
    ),
  ];
  if (S.dewlap) nParts.push(blob(nl * 0.35, -S.neckR * 1.3, 0, nl * 0.45, S.dewlap, 0.025, npaint));
  neck.add(meshOf(mergeParts(nParts)));
  const head = new THREE.Group();
  head.position.set(nl, S.neckRise, 0);
  neck.add(head);
  const hl = S.headLen;
  const dr = S.droop;
  const hp = coat(C, seed + 2, { dark: (p) => (p.x > hl * 0.72 ? (p.x - hl * 0.72) * 14 : 0) });
  const hParts: THREE.BufferGeometry[] = [
    loft(
      [
        { p: [-0.02, 0.02, 0], a: S.headR * 0.8, b: S.headR * 0.9 },
        { p: [hl * 0.18, 0.01, 0], a: S.headR * 1.05, b: S.headR * 1.05 }, // poll / cranium
        { p: [hl * 0.42, -dr * hl * 0.25, 0], a: S.headR * 0.92, b: S.headR * 0.95 }, // eyes
        { p: [hl * 0.7, -dr * hl * 0.55, 0], a: S.muzzleR * 1.05, b: S.headR * 0.78 },
        { p: [hl * 0.92, -dr * hl * 0.8, 0], a: S.muzzleR, b: S.muzzleR * 0.95 }, // muzzle
        { p: [hl, -dr * hl * 0.88, 0], a: S.muzzleR * 0.55, b: S.muzzleR * 0.6 },
      ],
      14,
      Y,
      hp,
    ),
  ];
  // eyes, glossy dark
  const eyeY = -dr * hl * 0.22 + S.headR * 0.35;
  for (const z of [-1, 1]) hParts.push(blob(hl * 0.42, eyeY, z * S.headR * 0.86, S.headR * 0.16, S.headR * 0.14, S.headR * 0.1, '#0d0b0a', undefined, 8));
  // nostrils
  for (const z of [-1, 1]) hParts.push(blob(hl * 0.99, -dr * hl * 0.84, z * S.muzzleR * 0.35, S.muzzleR * 0.12, S.muzzleR * 0.14, S.muzzleR * 0.12, '#141110', undefined, 6));
  if (S.horns === 'zebu') {
    for (const z of [-1, 1]) hParts.push(tube([[hl * 0.12, S.headR * 0.7, z * S.headR * 0.55], [hl * 0.14, S.headR * 1.35, z * S.headR * 0.95], [hl * 0.2, S.headR * 1.75, z * S.headR * 1.05]], 0.028, 0.008, '#cbbd9f'));
  } else if (S.horns === 'goat') {
    for (const z of [-1, 1]) hParts.push(tube([[hl * 0.2, S.headR * 0.8, z * S.headR * 0.35], [hl * 0.05, S.headR * 1.9, z * S.headR * 0.55], [-hl * 0.25, S.headR * 2.4, z * S.headR * 0.75], [-hl * 0.45, S.headR * 2.1, z * S.headR * 0.85]], 0.016, 0.004, '#7c6c58'));
  }
  if (S.beard) hParts.push(tube([[hl * 0.78, -dr * hl * 0.9, 0], [hl * 0.74, -dr * hl * 0.9 - 0.06, 0], [hl * 0.7, -dr * hl * 0.9 - 0.1, 0]], 0.014, 0.003, C.dark));
  head.add(meshOf(mergeParts(hParts)));
  // ears on their own pivots so they flick
  const ears: THREE.Object3D[] = [];
  for (const z of [-1, 1]) {
    const ep = new THREE.Group();
    ep.position.set(hl * 0.22, S.headR * 0.55, z * S.headR * 0.8);
    const e = S.ear;
    // ear: a flattened lofted leaf; dogs prick them up, goats let them hang
    const leaf = loft(
      [
        { p: [0, 0, 0], a: e.w * 0.35, b: e.w * 0.12 },
        { p: [0, 0, z * e.len * 0.45], a: e.w, b: e.w * 0.16 },
        { p: [0, 0, z * e.len], a: e.w * 0.15, b: e.w * 0.05 },
      ],
      8,
      X,
      coat(C, seed + 3, { dark: () => 0.15 }),
      2,
    );
    const em = meshOf(leaf);
    // tilt: + droops, up=1 stands it up
    em.rotation.x = z * (e.up ? -1.25 : e.tilt);
    ep.add(em);
    head.add(ep);
    ears.push(ep);
  }

  // ---- tail ----
  const tail = new THREE.Group();
  tail.position.set(-L * 0.5, cy + S.D * 0.45, 0);
  body.add(tail);
  const T = S.tail;
  const tParts: THREE.BufferGeometry[] = [];
  if (T.curl) tParts.push(tube([[0, 0, 0], [-T.len * 0.25, T.len * 0.4, 0], [-T.len * 0.05, T.len * 0.8, 0.03], [T.len * 0.25, T.len * 0.85, 0.05]], T.r * 1.3, T.r * 0.6, coat(C, seed + 4)));
  else if (kind === 'goat') tParts.push(tube([[0, 0, 0], [-T.len * 0.3, T.len * 0.6, 0], [-T.len * 0.35, T.len, 0]], T.r * 1.2, T.r * 0.5, coat(C, seed + 4)));
  else tParts.push(tube([[0, 0, 0], [-0.04, -T.len * 0.3, 0], [-0.05, -T.len * 0.7, 0], [-0.045, -T.len, 0]], T.r * 1.6, T.r * 0.7, coat(C, seed + 4)));
  if (T.tuft) tParts.push(blob(-0.045, -T.len - T.tuft * 0.6, 0, T.tuft * 0.45, T.tuft * 1.2, T.tuft * 0.45, kind === 'cow' && variant % 4 === 0 ? '#2a2622' : C.dark));
  tail.add(meshOf(mergeParts(tParts)));

  // ---- legs: shoulder/hip pivot, knee/hock pivot ----
  const legs: Leg[] = [];
  const upLen = legLen * 0.52;
  const loLen = legLen - upLen;
  const r = S.legR;
  const lpaint = (front: boolean) =>
    coat(C, seed + (front ? 5 : 6), { dark: (p) => (S.hoofs ? (p.y < -loLen * 0.92 ? 1 : 0) : p.y < -loLen * 0.85 ? 0.4 : 0) });
  const defs: [number, number, boolean, number][] = [
    [L * 0.32, S.W * 0.5, true, 0.25], // front left
    [L * 0.32, -S.W * 0.5, true, 0.75], // front right
    [-L * 0.34, S.W * 0.52, false, 0.0], // hind left
    [-L * 0.34, -S.W * 0.52, false, 0.5], // hind right
  ];
  for (const [lx, lz, front, phase] of defs) {
    const upper = new THREE.Group();
    upper.position.set(lx, legLen, lz);
    body.add(upper);
    // upper leg: shoulder / thigh muscle tapering to the knee (front) or hock (hind, set back)
    const ux = front ? 0 : -upLen * 0.18;
    const upperSecs: Section[] = front
      ? [
          { p: [0.0, S.D * 0.8, 0], a: r * 0.8, b: r * 1.5 },
          { p: [0.0, S.D * 0.3, 0], a: r * 1.7, b: r * 3.2 }, // shoulder muscle, inside the body wall
          { p: [0.015, -upLen * 0.3, 0], a: r * 1.4, b: r * 2.0 },
          { p: [0.005, -upLen * 0.72, 0], a: r * 1.0, b: r * 1.2 },
          { p: [0, -upLen - r * 0.4, 0], a: r * 0.75, b: r * 0.85 },
        ]
      : [
          { p: [0.02, S.D * 0.85, 0], a: r * 0.9, b: r * 1.8 },
          { p: [0.03, S.D * 0.3, 0], a: r * 2.0, b: r * 4.0 }, // haunch
          { p: [0.05, -upLen * 0.28, 0], a: r * 1.7, b: r * 2.6 },
          { p: [-upLen * 0.06, -upLen * 0.7, 0], a: r * 1.0, b: r * 1.35 },
          { p: [ux, -upLen - r * 0.4, 0], a: r * 0.75, b: r * 0.9 },
        ];
    upper.add(meshOf(loft(upperSecs, 10, X, coat(C, seed + (front ? 5 : 6)))));
    const lower = new THREE.Group();
    lower.position.set(ux, -upLen, 0);
    upper.add(lower);
    const foot: Section[] = S.hoofs
      ? [
          { p: [0, -loLen * 0.86, 0], a: r * 0.85, b: r * 0.85 }, // fetlock
          { p: [r * 0.3, -loLen * 0.95, 0], a: r * 1.0, b: r * 1.05 },
          { p: [r * 0.45, -loLen, 0], a: r * 0.95, b: r * 1.1 }, // hoof
        ]
      : [
          { p: [r * 0.2, -loLen * 0.9, 0], a: r * 0.9, b: r * 0.95 },
          { p: [r * 0.9, -loLen * 0.97, 0], a: r * 1.1, b: r * 1.3 }, // paw
          { p: [r * 1.4, -loLen, 0], a: r * 0.6, b: r * 0.8 },
        ];
    const lowerSecs: Section[] = [{ p: [0, r * 0.9, 0], a: r * 0.6, b: r * 0.7 }, { p: [0, -loLen * 0.1, 0], a: r * 0.82, b: r * 0.9 }, { p: [0, -loLen * 0.6, 0], a: r * 0.6, b: r * 0.68 }, ...foot];
    lower.add(meshOf(loft(lowerSecs, 9, X, lpaint(front))));
    legs.push({ upper, lower, front, phase });
  }

  const anim: Anim = {
    legs,
    neck,
    head,
    ears,
    tail,
    body,
    t: Math.random(),
    graze: 0,
    idleT: 1 + Math.random() * 4,
    earT: Math.random() * 3,
    lying: false,
    lie: 0,
    legLen,
    stride: legLen * 1.6,
    standY: 0,
    kind,
  };
  root.userData.anim = anim;
  return root;
}

/** Lie down / stand up (cows doze in the middle of the road). */
export function setLying(obj: THREE.Object3D, lying: boolean) {
  const a = obj.userData.anim as Anim | undefined;
  if (a) a.lying = lying;
}

const ease = (x: number, to: number, k: number, dt: number) => x + (to - x) * Math.min(1, dt * k);

/**
 * Four-beat walk (hind-left, fore-left, hind-right, fore-right), grazing, ear
 * flicks, tail swish, lying down. `speed` is ground speed in m/s.
 */
export function animateAnimal(obj: THREE.Object3D, dt: number, speed: number, time: number) {
  const a = obj.userData.anim as Anim | undefined;
  if (!a) return;
  a.lie = ease(a.lie, a.lying ? 1 : 0, a.lying ? 1.2 : 2, dt);
  const lie = a.lie;
  // gait: cycles per second from the stride length; trot / run blends in for dogs and goats
  const gait = Math.min(1, speed / 0.25);
  a.t += (dt * speed) / a.stride;
  const run = a.kind === 'cow' ? 0 : Math.min(1, Math.max(0, (speed - 1.2) / 1.5));
  const amp = (0.32 + 0.18 * run) * gait;
  for (const l of a.legs) {
    // trot: diagonal pairs; walk: four-beat
    const ph = run > 0.5 ? (l.front ? (l.phase < 0.5 ? 0 : 0.5) : l.phase < 0.25 ? 0.5 : 0) : l.phase;
    const phi = (a.t + ph) * Math.PI * 2;
    const swing = Math.sin(phi) * amp;
    const lift = Math.max(0, Math.cos(phi)) * gait * (0.55 + 0.4 * run);
    let up = swing;
    let lo = l.front ? -lift * 0.9 : lift * 0.75;
    // lying: legs folded under the body
    if (lie > 0.01) {
      up = up * (1 - lie) + (l.front ? -1.35 : 1.3) * lie;
      lo = lo * (1 - lie) + (l.front ? 2.55 : -2.5) * lie;
    }
    l.upper.rotation.z = ease(l.upper.rotation.z, up, 14, dt);
    l.lower.rotation.z = ease(l.lower.rotation.z, lo, 14, dt);
  }
  // body: sinks when lying, bobs and sways a little when walking
  const walkBob = Math.abs(Math.sin(a.t * Math.PI * 4)) * 0.012 * gait * a.legLen;
  a.body.position.y = -a.legLen * 0.72 * lie + walkBob * (1 - lie);
  a.body.rotation.x = Math.sin(a.t * Math.PI * 2) * 0.025 * gait;
  a.body.rotation.z = lie * 0.04;
  // breathing
  a.body.scale.y = 1 + Math.sin(time * 1.6 + a.t) * 0.008;
  // grazing: now and then the head goes down to the verge
  if (speed < 0.12 && !a.lying) {
    a.idleT -= dt;
    if (a.idleT <= 0) {
      a.graze = a.graze > 0 ? 0 : 2 + Math.random() * 5;
      a.idleT = a.graze > 0 ? a.graze : 2 + Math.random() * 5;
    }
  } else a.graze = 0;
  const neckT = a.graze > 0 ? -1.0 : lie > 0.5 ? 0.15 : Math.sin(a.t * Math.PI * 4) * 0.04 * gait - 0.05;
  a.neck.rotation.z = ease(a.neck.rotation.z, neckT, 2.5, dt);
  // the head chews while grazing / lying, looks around when idle
  a.head.rotation.z = a.graze > 0 || lie > 0.5 ? Math.sin(time * 5.5) * 0.04 : 0;
  a.head.rotation.y = speed < 0.12 ? Math.sin(time * 0.4 + a.t * 3) * 0.35 : 0;
  // ear flicks (flies)
  a.earT -= dt;
  const flick = a.earT < 0.25 ? Math.sin((a.earT / 0.25) * Math.PI) * 0.5 : 0;
  if (a.earT < 0) a.earT = 1.5 + Math.random() * 4;
  a.ears.forEach((e, k) => (e.rotation.y = k === (Math.floor(time) & 1) ? flick : 0));
  // tail swish (cows), wag (dogs), flick (goats)
  const tw = a.kind === 'dog' ? Math.sin(time * 9) * 0.35 : a.kind === 'goat' ? Math.sin(time * 6) * 0.15 : Math.sin(time * 2.1 + a.t) * 0.3 + Math.sin(time * 5.3) * 0.08;
  a.tail.rotation.x = tw;
  a.tail.rotation.z = a.kind === 'cow' ? -0.12 + Math.sin(time * 1.3) * 0.06 : 0;
}
