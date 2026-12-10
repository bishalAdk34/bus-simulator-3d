import * as THREE from 'three';
import { GeoBuilder } from '../utils/geo';

/**
 * Animals on the road: a zebu cow (hump, dewlap, short horns), goats, and lean
 * street dogs. Rounded, smooth-shaded bodies with separate pivots for the legs,
 * head and tail so they can walk, graze and swish. Local frame: +X forward,
 * ground at y = 0.
 */
export type AnimalKind = 'cow' | 'goat' | 'dog';

interface Anim {
  legs: THREE.Object3D[]; // front-left, front-right, back-left, back-right
  head: THREE.Object3D;
  tail: THREE.Object3D;
  body: THREE.Object3D;
  t: number;
  graze: number; // seconds left with the head down
  idleT: number;
  lying: boolean;
  legLen: number;
  standY: number;
}

let animalMat: THREE.MeshLambertMaterial | null = null;
function mat(): THREE.MeshLambertMaterial {
  if (!animalMat) animalMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  return animalMat;
}

const mesh = (g: GeoBuilder) => {
  const m = new THREE.Mesh(g.build(), mat());
  m.castShadow = true;
  return m;
};

/** One leg: thigh, shin and hoof, hanging down from its pivot. */
function leg(len: number, top: number, bottom: number, col: string, hoof: string, knee = 0.1): THREE.Object3D {
  const g = new GeoBuilder();
  const a = len * 0.5;
  g.cyl(bottom * 1.25, top, a, 6, 0, -a / 2, 0, col, 0, 0, knee);
  g.cyl(bottom, bottom * 1.1, len - a, 6, knee * a, -a - (len - a) / 2, 0, col);
  g.cyl(bottom * 1.15, bottom * 1.3, len * 0.08, 6, knee * a, -len + len * 0.04, 0, hoof);
  const p = new THREE.Group();
  p.add(mesh(g));
  return p;
}

const COW_COATS = [
  ['#ece6da', '#d8cfbf', '#9a948a'], // white zebu with grey shading
  ['#8a5a3a', '#6e452c', '#3a2a20'], // brown
  ['#2e2a28', '#1e1b1a', '#111'], // black
  ['#c9a06a', '#a8804e', '#5a4632'], // tan
];

export function buildAnimal(kind: AnimalKind, variant: number): THREE.Object3D {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  let anim: Anim;
  if (kind === 'cow') {
    const [c0, c1, c2] = COW_COATS[variant % COW_COATS.length];
    const legLen = 0.82;
    const g = new GeoBuilder();
    g.ico(0.5, 1, -0.05, 0, 0, c0, 2.2, 0.7, 0.54); // long, lean barrel
    g.ico(0.34, 1, 0.62, 0.02, 0, c0, 1.1, 1.05, 0.8); // deep chest
    g.ico(0.3, 1, -0.8, 0.1, 0, c1, 1.0, 1.0, 0.85); // rump
    g.ico(0.07, 0, -0.75, 0.32, 0.17, c1).ico(0.07, 0, -0.75, 0.32, -0.17, c1); // hip bones
    g.ico(0.2, 1, 0.56, 0.36, 0, c1, 1.0, 1.1, 0.85); // zebu hump
    g.ico(0.2, 1, 0.66, -0.3, 0, c1, 0.9, 1.2, 0.5); // dewlap
    g.ico(0.12, 1, -0.2, -0.38, 0, '#e3b6a4', 1.2, 0.6, 1); // udder
    body.add(mesh(g));
    body.position.y = legLen + 0.32;
    // head on a neck pivot
    const head = new THREE.Group();
    head.position.set(0.88, 0.18, 0);
    const hg = new GeoBuilder();
    hg.ico(0.17, 1, 0.12, 0.05, 0, c0, 1.4, 1.2, 1.1); // neck
    hg.ico(0.17, 1, 0.38, -0.1, 0, c0, 1.8, 1.05, 0.95); // long skull
    hg.ico(0.12, 1, 0.64, -0.2, 0, c2 === '#111' ? '#3a3330' : '#d9b9a8', 1.1, 0.9, 1.0); // muzzle
    hg.box(0.2, 0.05, 0.08, 0.34, 0.03, 0.17, c1, 0, 0, 0.3).box(0.2, 0.05, 0.08, 0.34, 0.03, -0.17, c1, 0, 0, 0.3); // ears
    hg.cyl(0.015, 0.035, 0.18, 5, 0.3, 0.17, 0.09, '#cfc2a8', 0.5, 0, -0.3).cyl(0.015, 0.035, 0.18, 5, 0.3, 0.17, -0.09, '#cfc2a8', -0.5, 0, -0.3); // horns
    hg.ico(0.025, 0, 0.47, 0.02, 0.1, '#111').ico(0.025, 0, 0.47, 0.02, -0.1, '#111'); // eyes
    head.add(mesh(hg));
    body.add(head);
    const tail = new THREE.Group();
    tail.position.set(-0.9, 0.18, 0);
    const tg = new GeoBuilder();
    tg.cyl(0.02, 0.03, 0.7, 5, -0.05, -0.35, 0, c1, 0, 0, -0.1);
    tg.ico(0.06, 0, -0.08, -0.72, 0, c2, 0.7, 1.4, 0.7);
    tail.add(mesh(tg));
    body.add(tail);
    const legs = [
      [0.6, 0.17],
      [0.6, -0.17],
      [-0.72, 0.17],
      [-0.72, -0.17],
    ].map(([x, z]) => {
      const l = leg(legLen + 0.2, 0.12, 0.055, c0, '#2a2420', x > 0 ? 0.06 : -0.15);
      l.position.set(x, -0.12, z);
      body.add(l);
      return l;
    });
    anim = { legs, head, tail, body, t: Math.random() * 6, graze: 0, idleT: 2 + Math.random() * 4, lying: false, legLen, standY: body.position.y };
  } else if (kind === 'goat') {
    const coats = [
      ['#2a2420', '#1d1915'],
      ['#efe9e0', '#d6cec2'],
      ['#8a6a4a', '#6b5038'],
      ['#4a3a30', '#efe9e0'],
    ];
    const [c0, c1] = coats[variant % coats.length];
    const legLen = 0.42;
    const g = new GeoBuilder();
    g.ico(0.24, 1, 0, 0, 0, c0, 1.6, 0.85, 0.75);
    g.ico(0.18, 1, 0.22, 0.04, 0, c1, 1.0, 1.05, 0.95);
    g.ico(0.07, 0, -0.38, 0.12, 0, c0, 0.8, 1.6, 0.8); // stubby tail base
    body.add(mesh(g));
    body.position.y = legLen + 0.17;
    const head = new THREE.Group();
    head.position.set(0.36, 0.14, 0);
    const hg = new GeoBuilder();
    hg.ico(0.08, 1, 0.04, 0.06, 0, c0, 1.3, 1.6, 1);
    hg.ico(0.09, 1, 0.16, 0.12, 0, c0, 1.6, 1.0, 0.95);
    hg.box(0.12, 0.03, 0.04, 0.12, 0.07, 0.1, c1, 0.8, 0, -0.6).box(0.12, 0.03, 0.04, 0.12, 0.07, -0.1, c1, -0.8, 0, -0.6); // floppy ears
    hg.cyl(0.008, 0.02, 0.16, 4, 0.08, 0.26, 0.04, '#8a7a62', 0, 0, 0.7).cyl(0.008, 0.02, 0.16, 4, 0.08, 0.26, -0.04, '#8a7a62', 0, 0, 0.7); // horns sweep back
    hg.cyl(0.01, 0.025, 0.09, 4, 0.27, 0.02, 0, c1); // beard
    head.add(mesh(hg));
    body.add(head);
    const tail = new THREE.Group();
    tail.position.set(-0.4, 0.14, 0);
    const tg = new GeoBuilder();
    tg.cyl(0.012, 0.025, 0.12, 4, -0.02, 0.05, 0, c0, 0, 0, 0.6);
    tail.add(mesh(tg));
    body.add(tail);
    const legs = [
      [0.22, 0.09],
      [0.22, -0.09],
      [-0.24, 0.09],
      [-0.24, -0.09],
    ].map(([x, z]) => {
      const l = leg(legLen + 0.08, 0.04, 0.022, c0, '#1a1612', x > 0 ? 0.05 : -0.12);
      l.position.set(x, -0.08, z);
      body.add(l);
      return l;
    });
    anim = { legs, head, tail, body, t: Math.random() * 6, graze: 0, idleT: 1 + Math.random() * 3, lying: false, legLen, standY: body.position.y };
  } else {
    const coats = ['#b8865a', '#3a3632', '#d9cbb4', '#8a6a4a'];
    const c0 = coats[variant % coats.length];
    const c1 = variant % 2 ? '#e8dcc8' : c0;
    const legLen = 0.36;
    const g = new GeoBuilder();
    g.ico(0.2, 1, 0, 0, 0, c0, 1.55, 0.8, 0.72);
    g.ico(0.15, 1, 0.2, 0.02, 0, c0, 1.0, 1.1, 0.9);
    g.ico(0.1, 1, 0.18, -0.08, 0, c1, 1.3, 0.8, 0.8); // pale chest
    body.add(mesh(g));
    body.position.y = legLen + 0.14;
    const head = new THREE.Group();
    head.position.set(0.32, 0.12, 0);
    const hg = new GeoBuilder();
    hg.ico(0.07, 1, 0.02, 0.04, 0, c0, 1.2, 1.5, 1);
    hg.ico(0.085, 1, 0.12, 0.1, 0, c0, 1.2, 1.0, 1.0);
    hg.ico(0.05, 1, 0.24, 0.07, 0, c1, 1.5, 0.8, 0.8); // snout
    hg.ico(0.018, 0, 0.32, 0.08, 0, '#111'); // nose
    hg.cyl(0.005, 0.04, 0.1, 4, 0.09, 0.21, 0.05, c0).cyl(0.005, 0.04, 0.1, 4, 0.09, 0.21, -0.05, c0); // pricked ears
    head.add(mesh(hg));
    body.add(head);
    const tail = new THREE.Group();
    tail.position.set(-0.3, 0.08, 0);
    const tg = new GeoBuilder();
    tg.cyl(0.015, 0.03, 0.26, 4, -0.05, 0.1, 0, c0, 0, 0, 0.9); // curled up over the back
    tg.cyl(0.012, 0.015, 0.12, 4, 0.03, 0.22, 0, c0, 0, 0, -0.6);
    tail.add(mesh(tg));
    body.add(tail);
    const legs = [
      [0.2, 0.08],
      [0.2, -0.08],
      [-0.2, 0.08],
      [-0.2, -0.08],
    ].map(([x, z]) => {
      const l = leg(legLen + 0.06, 0.035, 0.02, c0, c0, x > 0 ? 0.04 : -0.1);
      l.position.set(x, -0.06, z);
      body.add(l);
      return l;
    });
    anim = { legs, head, tail, body, t: Math.random() * 6, graze: 0, idleT: 1 + Math.random() * 3, lying: false, legLen, standY: body.position.y };
  }
  root.userData.anim = anim;
  return root;
}

/** Lie down / stand up (cows doze in the middle of the road). */
export function setLying(obj: THREE.Object3D, lying: boolean) {
  const a = obj.userData.anim as Anim | undefined;
  if (a) a.lying = lying;
}

/**
 * Walk cycle, grazing and tail swish. `speed` is ground speed in m/s.
 */
export function animateAnimal(obj: THREE.Object3D, dt: number, speed: number, time: number) {
  const a = obj.userData.anim as Anim | undefined;
  if (!a) return;
  const baseY = a.standY;
  if (a.lying) {
    // body on the ground, legs folded under, head up chewing
    a.body.position.y += (a.legLen * 0.35 + 0.15 - a.body.position.y) * Math.min(1, dt * 2);
    for (const [k, l] of a.legs.entries()) l.rotation.z += ((k < 2 ? 1.4 : -1.4) - l.rotation.z) * Math.min(1, dt * 3);
    a.head.rotation.z = Math.sin(time * 4) * 0.03;
    a.tail.rotation.x = Math.sin(time * 1.3) * 0.2;
    return;
  }
  // stand up
  a.body.position.y += (baseY - a.body.position.y) * Math.min(1, dt * 3);
  const gait = Math.min(1, speed / 1.2);
  a.t += dt * (2 + speed * 5);
  const amp = 0.45 * gait;
  // diagonal pairs move together (walk / trot)
  const s0 = Math.sin(a.t);
  const s1 = Math.sin(a.t + Math.PI);
  const target = [s0, s1, s1, s0].map((s) => s * amp);
  for (const [k, l] of a.legs.entries()) l.rotation.z += (target[k] - l.rotation.z) * Math.min(1, dt * 12);
  a.body.rotation.z = Math.sin(a.t * 2) * 0.02 * gait;
  // grazing: now and then the head goes down to the verge
  if (speed < 0.15) {
    a.idleT -= dt;
    if (a.idleT <= 0) {
      a.graze = a.graze > 0 ? 0 : 2 + Math.random() * 4;
      a.idleT = a.graze > 0 ? a.graze : 2 + Math.random() * 5;
    }
  } else a.graze = 0;
  const headT = a.graze > 0 ? -0.75 : Math.sin(a.t * 2) * 0.05 * gait;
  a.head.rotation.z += (headT - a.head.rotation.z) * Math.min(1, dt * 3);
  a.tail.rotation.x = Math.sin(time * 2.3 + a.t * 0.1) * 0.35;
}
