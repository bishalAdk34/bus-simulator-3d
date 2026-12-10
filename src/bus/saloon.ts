import * as THREE from 'three';
import { GeoBuilder } from '../utils/geo';
import { textTexture } from '../scenery/textures';
import { Person, randomLook, type PersonLook } from '../game/people';
import type { PaxType } from '../game/stops';
import { Rng } from '../utils/rng';

/**
 * The passenger saloon: floor, walls, window pillars, ceiling, luggage racks,
 * grab rails and exactly `seats` seats (rear bench + 2+2 rows + a reserved
 * single seat or two behind the driver). Riders aboard are shown in the seats;
 * when the conductor packs in extra riders they stand in the aisle.
 *
 * Bus-local frame (same as busModel): +X forward, +Y up, +Z right, door on -Z.
 */

export interface Slot {
  x: number;
  y: number; // cushion top (seated) or floor (standing)
  z: number;
  yaw: number; // 0 = facing forward (+X)
}

export interface SaloonSpec {
  L: number;
  W: number;
  base: number;
  lowerTop: number;
  roofY: number;
  frontX: number;
  doorX: number;
  bodyCx: number;
  bodyL: number;
  windowCount: number;
  coach: boolean;
  hood: boolean;
  seats: number;
  driverSeat: THREE.Vector3; // cushion top of the driver's seat
  vinyl: string; // seat colour
  cover: string; // headrest cover
  wall: string;
  ceiling: string;
  pillar: string;
}

export interface Saloon {
  group: THREE.Group;
  crowd: Crowd;
  driver: THREE.Object3D; // hidden in the driver's-eye view
  khalasi: Khalasi; // the conductor: rides in the doorway, steps down at stops
  eye: THREE.Object3D; // passenger-cabin camera (front, looking back down the aisle)
  eyeTarget: THREE.Object3D;
}

const CHROME = '#c9ced3';

/** Vertex-colour material with a little self light: sunlight bouncing round the cabin, so it never goes pitch black. */
let _mat: THREE.MeshLambertMaterial | null = null;
function cabinMaterial(): THREE.MeshLambertMaterial {
  if (!_mat) _mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, emissive: '#2a241c' });
  return _mat;
}
const FLOOR_Y = 0.975;
const SEAT_H = 0.44; // cushion top above the floor

export function buildSaloon(sp: SaloonSpec): Saloon {
  const { L, W, lowerTop, roofY, frontX, coach } = sp;
  const group = new THREE.Group();
  const g = new GeoBuilder();
  const Wi = W - 0.16; // inside width
  const rearX = -L / 2 + 0.07;
  const endX = frontX - 3.3; // the driver cockpit (busModel interior) takes over from here
  const len = endX - rearX;
  const midX = (rearX + endX) / 2;
  const fy = FLOOR_Y;
  const upperH = roofY - lowerTop;

  // ---------- shell ----------
  g.box(len, 0.05, Wi, midX, fy - 0.025, 0, '#34322e'); // floor
  g.box(len, 0.008, 0.52, midX, fy + 0.004, 0, '#4a3b2c'); // ribbed aisle mat
  for (let x = rearX + 0.3; x < endX; x += 0.3) g.box(0.03, 0.01, 0.5, x, fy + 0.009, 0, '#3a2e22');
  g.box(len, 0.04, Wi, midX, roofY - 0.06, 0, sp.ceiling); // ceiling (the cockpit has its own)
  for (let x = rearX + 0.6; x < endX; x += 0.9) g.box(0.04, 0.012, Wi, x, roofY - 0.085, 0, new THREE.Color(sp.ceiling).multiplyScalar(0.7)); // panel seams
  for (const s of [-1, 1]) {
    const z = s * (W / 2 - 0.08);
    g.box(len, lowerTop - fy, 0.04, midX, (lowerTop + fy) / 2, z, sp.wall); // lower wall
    g.box(len, 0.05, 0.12, midX, lowerTop, z - s * 0.04, coach ? '#2a2a2a' : '#a8875a'); // window sill
    g.box(len, 0.2, 0.04, midX, roofY - 0.17, z, sp.wall); // header above the windows
    g.box(len, 0.035, 0.03, midX, lowerTop + upperH * 0.46, z + s * 0.02, coach ? '#222' : '#bfc4c8'); // sliding-window rail
    g.box(len, 0.08, 0.03, midX, fy + 0.04, z - s * 0.02, '#222'); // kick strip
  }
  // window pillars (match the outside ones)
  const n = sp.windowCount;
  for (let k = 1; k < n; k++) {
    const x = sp.bodyCx - sp.bodyL / 2 + (sp.bodyL * k) / n;
    if (x > endX - 0.05) continue;
    for (const s of [-1, 1]) g.box(0.09, upperH, 0.05, x, lowerTop + upperH / 2, s * (W / 2 - 0.07), sp.pillar);
  }
  // rear wall with the back window opening
  g.box(0.05, lowerTop - fy + 0.05, Wi, rearX, (lowerTop + fy) / 2, 0, sp.wall);
  g.box(0.05, 0.25, Wi, rearX, roofY - 0.17, 0, sp.wall);
  for (const s of [-1, 1]) g.box(0.05, upperH, 0.14, rearX, lowerTop + upperH / 2, s * (Wi / 2 - 0.07), sp.pillar);
  // speaker boxes in the rear corners: the bus is never quiet
  for (const s of [-1, 1]) {
    g.box(0.22, 0.2, 0.3, rearX + 0.14, roofY - 0.2, s * (Wi / 2 - 0.2), '#1b1b1b');
    g.cyl(0.07, 0.07, 0.01, 10, rearX + 0.255, roofY - 0.2, s * (Wi / 2 - 0.2), '#444', 0, 0, Math.PI / 2);
  }

  // ---------- overhead: luggage racks, grab rails, fringe ----------
  const rackY = roofY - 0.32;
  const rng = new Rng(Math.round(L * 100));
  for (const s of [-1, 1]) {
    const zo = s * (W / 2 - 0.12);
    const zi = s * (W / 2 - 0.42);
    g.box(len, 0.025, 0.03, midX, rackY, zi, CHROME);
    g.box(len, 0.025, 0.03, midX, rackY, (zo + zi) / 2, CHROME);
    for (let x = rearX + 0.5; x < endX; x += 1.1) g.box(0.03, 0.025, 0.32, x, rackY, (zo + zi) / 2, CHROME);
    // bags, sacks and a doko up on the racks
    for (let x = rearX + 0.6; x < endX - 0.4; x += rng.range(0.55, 1.2)) {
      if (rng.chance(0.35)) continue;
      const h = rng.range(0.12, 0.22);
      const w = rng.range(0.3, 0.55);
      g.box(w, h, 0.26, x, rackY + h / 2 + 0.015, (zo + zi) / 2, rng.pick(['#2f6fd6', '#c0392b', '#e0a526', '#1f8f4e', '#7f6a4f', '#d8c9a3', '#3a3a3a']));
    }
    // ceiling grab rail above the aisle, with hanging straps
    const zr = s * 0.32;
    g.cyl(0.018, 0.018, len, 6, midX, roofY - 0.2, zr, CHROME, 0, 0, Math.PI / 2);
    for (let x = rearX + 0.9; x < endX; x += 0.55) {
      g.box(0.02, 0.15, 0.03, x, roofY - 0.28, zr, '#2a2a2a');
      g.box(0.1, 0.02, 0.03, x, roofY - 0.36, zr, '#e8e2d0');
    }
    if (!coach) {
      // festive fringe along the window header, like the cockpit
      const fc = ['#ff2d55', '#ffd60a', '#30d158', '#0a84ff', '#ff9f0a'];
      let k = 0;
      for (let x = rearX + 0.1; x < endX; x += 0.09, k++) g.cone(0.025, 0.08, 4, x, roofY - 0.31, s * (W / 2 - 0.11), fc[k % 5]);
    }
  }

  // ---------- seats ----------
  const seats: Slot[] = [];
  const benchX = rearX + 0.48;
  const rowsTotal = sp.seats - 5;
  const extras = rowsTotal % 4;
  const rows = (rowsTotal - extras) / 4;
  // short buses get cramped rows (as in real life); the front row must clear the driver's seat
  const room = frontX - 2.65 - benchX;
  const pitch = Math.min(coach ? 0.86 : 0.8, room / (rows + (extras > 0 ? 1 : 0)));
  const sw = Math.min(0.44, (Wi / 2 - 0.22) / 2); // seat width
  const zOut = Wi / 2 - 0.03 - sw / 2;
  const zIn = zOut - sw;
  const backH = coach ? 0.78 : 0.6;
  const seatBlock = (x: number, zc: number, count: number) => {
    const w = sw * count - 0.02;
    const cy = fy + SEAT_H;
    g.box(0.46, 0.1, w, x, cy - 0.05, zc, sp.vinyl); // cushion
    g.box(0.44, 0.04, w - 0.04, x + 0.01, cy - 0.12, zc, '#2a2a2a'); // pan
    g.box(0.08, backH, w, x - 0.24, cy + backH / 2 - 0.02, zc, sp.vinyl, 0, 0, 0.1); // back, leaning
    g.box(0.06, backH * 0.75, w - 0.04, x - 0.29, cy + backH * 0.38, zc, '#3a3a3a', 0, 0, 0.1); // back shell
    for (let k = 0; k < count; k++) {
      const z = zc - w / 2 + sw * (k + 0.5);
      if (coach) {
        g.box(0.1, 0.22, sw - 0.1, x - 0.3, cy + backH + 0.08, z, sp.vinyl); // headrest
        g.box(0.105, 0.16, sw - 0.14, x - 0.3, cy + backH + 0.08, z, sp.cover); // cloth cover
      } else g.box(0.1, 0.24, sw - 0.06, x - 0.27, cy + backH - 0.1, z, sp.cover); // towel cover over the top
      if (k < count - 1) g.box(0.4, 0.02, 0.012, x + 0.02, cy + 0.006, z + sw / 2, '#1a1a1a'); // seam
    }
    // tube legs + grab bar on the back
    for (const zz of [zc - w / 2 + 0.06, zc + w / 2 - 0.06]) g.cyl(0.018, 0.018, SEAT_H - 0.1, 6, x + 0.05, fy + (SEAT_H - 0.1) / 2, zz, CHROME);
    if (!coach) g.cyl(0.016, 0.016, w - 0.08, 6, x - 0.33, cy + backH - 0.02, zc, CHROME, Math.PI / 2);
    for (let k = 0; k < count; k++) seats.push({ x: x + 0.04, y: cy, z: zc - w / 2 + sw * (k + 0.5), yaw: 0 });
  };
  // rear bench, full width (5 across, as on every local bus)
  {
    const w = Wi - 0.04;
    const cy = fy + SEAT_H;
    g.box(0.46, 0.1, w, benchX, cy - 0.05, 0, sp.vinyl);
    g.box(0.44, SEAT_H - 0.1, w, benchX, fy + (SEAT_H - 0.1) / 2, 0, '#2a2a2a');
    g.box(0.08, backH, w, benchX - 0.26, cy + backH / 2, 0, sp.vinyl, 0, 0, 0.08);
    for (let k = 0; k < 5; k++) {
      const z = -w / 2 + (w * (k + 0.5)) / 5;
      g.box(0.1, 0.22, w / 5 - 0.08, benchX - 0.29, cy + backH - 0.08, z, sp.cover);
      seats.push({ x: benchX + 0.04, y: cy, z, yaw: 0 });
    }
  }
  let lastRowX = benchX;
  for (let r = 0; r < rows; r++) {
    const x = benchX + pitch * (r + 1);
    lastRowX = x;
    for (const s of [-1, 1]) seatBlock(x, s * (zOut + zIn) / 2, 2);
  }
  // reserved seat(s) at the front, driver side first (महिला = ladies)
  if (extras > 0) {
    const x = lastRowX + pitch;
    const right = Math.min(extras, 2);
    seatBlock(x, right === 2 ? (zOut + zIn) / 2 : zOut, right);
    if (extras > 2) seatBlock(x, -zOut, extras - 2);
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(0.42, 0.14),
      new THREE.MeshBasicMaterial({ map: textTexture([{ text: 'महिला सिट', size: 34, color: '#ffffff' }], '#c0392b', 256, 84) }),
    );
    sign.position.set(x - 0.02, roofY - 0.17, W / 2 - 0.105);
    sign.rotation.y = Math.PI;
    group.add(sign);
  }

  // standing room: front by the door first, then down the aisle. Facing fore / aft
  // so the raised hand lands on a ceiling rail (yaw 0 → hand at +z, yaw π → hand at -z).
  const standing: Slot[] = [];
  // aisle first, back to front ("pachhadi jaanus!" says the khalasi), then by the door
  const aisle: Slot[] = [];
  for (let x = lastRowX + pitch * 0.5, k = 0; x > benchX + pitch * 0.4; x -= pitch * 0.5, k++) {
    aisle.push(k % 2 ? { x, y: fy, z: -0.07, yaw: Math.PI } : { x, y: fy, z: 0.07, yaw: 0 });
  }
  standing.push(...aisle.reverse());
  const frontStart = lastRowX + pitch * (extras > 0 ? 1.7 : 0.75);
  const frontEnd = sp.doorX - 0.3;
  const driverZone = frontX - 2.2; // keep clear of the driver's seat (right side)
  for (let x = frontStart; x < frontEnd; x += 0.55) {
    standing.push({ x, y: fy, z: -0.08, yaw: Math.PI });
    standing.push({ x: x + 0.2, y: fy, z: -0.62, yaw: Math.PI / 2 });
    if (x < driverZone) standing.push({ x: x + 0.1, y: fy, z: 0.08, yaw: 0 });
  }

  // ---------- lights (glow at night) ----------
  const lg = new GeoBuilder();
  for (const s of [-1, 1]) lg.box(len * 0.9, 0.02, 0.05, midX, roofY - 0.075, s * 0.62, '#fff3cf');
  const lights = new THREE.Mesh(lg.build(), new THREE.MeshBasicMaterial({ vertexColors: true }));
  group.add(lights);

  const shell = new THREE.Mesh(g.build(), cabinMaterial());
  group.add(shell);

  // the khalasi (conductor): rides in the doorway, hops down to the road at stops
  const khalasi = new Khalasi(group, sp.doorX, W, fy);

  // the driver, hands on the wheel
  const driverLook: PersonLook = { woman: false, skin: '#8d5a3b', top: '#e8e8e8', bottom: '#2c2c34', s: 1, hat: 'topi', hatColor: '#7b1f1f', bag: null };
  const driver = new THREE.Mesh(seatedFigure(driverLook, true), cabinMaterial());
  driver.position.copy(sp.driverSeat);
  group.add(driver);

  const eye = new THREE.Object3D();
  // up in the front corner above the driver, looking back over the heads
  eye.position.set(frontX - 0.3, roofY - 0.3, W / 2 - 0.45);
  const eyeTarget = new THREE.Object3D();
  eyeTarget.position.set(rearX, fy - 0.1, -0.35);
  group.add(eye, eyeTarget);

  // the way in: up the door steps, into the front, round to the aisle
  const entry = [
    new THREE.Vector3(sp.doorX, 0.42, -W / 2 + 0.17), // lower step
    new THREE.Vector3(sp.doorX, 0.72, -W / 2 + 0.47), // upper step
    new THREE.Vector3(sp.doorX - 0.05, fy, -W / 2 + 0.75),
    new THREE.Vector3(Math.min(sp.doorX - 0.55, lastRowX + pitch * 1.6), fy, -0.05),
  ];
  const crowd = new Crowd(group, seats, standing, roofY - 0.2 - fy, entry);
  return { group, crowd, driver, khalasi, eye, eyeTarget };
}

// ------------------------------------------------------------------ figures

/** A seated passenger as one merged mesh. Origin at the cushion top, facing +X. */
function seatedFigure(lk: PersonLook, driving = false): THREE.BufferGeometry {
  const g = new GeoBuilder();
  const s = lk.s;
  const arm = lk.woman ? lk.skin : lk.top;
  const shoe = '#2a1d14';
  if (lk.woman) {
    g.box(0.46, 0.17, 0.4, 0.14, 0.08, 0, lk.top); // sari over the lap
    g.box(0.17, SEAT_H - 0.06, 0.38, 0.32, -SEAT_H / 2 + 0.06, 0, lk.top); // and the shins
  } else
    for (const z of [-0.1, 0.1]) {
      g.box(0.42, 0.14, 0.15, 0.13, 0.07, z, lk.bottom); // thigh
      g.box(0.13, SEAT_H - 0.04, 0.14, 0.32, -SEAT_H / 2 + 0.07, z, lk.bottom); // shin
    }
  for (const z of [-0.1, 0.1]) g.box(0.2, 0.06, 0.12, 0.36, -SEAT_H + 0.03, z, shoe);
  const torsoH = 0.58 * s;
  g.box(0.24, torsoH, 0.4, -0.08, 0.12 + torsoH / 2, 0, lk.top, 0, 0, 0.08); // torso, leaning back a touch
  if (lk.woman) g.box(0.26, 0.3, 0.06, -0.08, 0.12 + torsoH * 0.62, 0.17, lk.top, 0.5, 0, 0.08); // sari pallu over the shoulder
  for (const z of [-0.25, 0.25]) {
    g.box(0.11, 0.3, 0.1, -0.08, 0.12 + torsoH - 0.18, z, arm, 0, 0, 0.1); // upper arm
    if (driving) {
      g.box(0.42, 0.09, 0.1, 0.12, 0.42, z * 0.8, arm, 0, 0, 0.55); // forearm up to the wheel
      g.ico(0.05, 0, 0.31, 0.55, z * 0.7, lk.skin);
    } else {
      g.box(0.3, 0.09, 0.1, 0.07, 0.2, z * 0.9, arm); // forearm on the lap
      g.ico(0.05, 0, 0.23, 0.2, z * 0.8, lk.skin);
    }
  }
  const hy = 0.12 + torsoH + 0.15;
  g.box(0.08, 0.08, 0.08, -0.1, hy - 0.13, 0, lk.skin); // neck
  g.ico(0.125, 1, -0.1, hy, 0, lk.skin, 0.95, 1.08, 0.9);
  hair(g, lk, -0.1, hy);
  if (lk.bag) g.box(0.24, 0.26, 0.3, 0.2, 0.28, 0, lk.bag); // bag / basket on the lap
  return g.build();
}

/** A standing passenger holding the ceiling rail. Origin on the floor, facing +X. */
function standingFigure(lk: PersonLook, railH: number): THREE.BufferGeometry {
  const g = new GeoBuilder();
  const s = lk.s;
  const legH = 0.82 * s;
  const arm = lk.woman ? lk.skin : lk.top;
  if (lk.woman) g.box(0.32, legH, 0.4, 0, legH / 2, 0, lk.top);
  else for (const z of [-0.1, 0.1]) g.box(0.15, legH, 0.14, 0, legH / 2, z, lk.bottom);
  for (const z of [-0.1, 0.1]) g.box(0.22, 0.06, 0.12, 0.04, 0.03, z, '#2a1d14');
  const torsoH = 0.6 * s;
  g.box(0.24, torsoH, 0.4, 0, legH + torsoH / 2, 0, lk.top);
  const sh = legH + torsoH - 0.05;
  // right hand up on the rail, left arm down
  const reach = Math.max(0.3, railH - sh);
  g.box(0.1, reach, 0.1, 0, sh + reach / 2, 0.24, arm, 0.12);
  g.ico(0.05, 0, 0, sh + reach + 0.02, 0.27, lk.skin);
  g.box(0.1, 0.56 * s, 0.11, 0, sh - 0.28 * s, -0.26, arm);
  const hy = legH + torsoH + 0.17;
  g.ico(0.125, 1, 0, hy, 0, lk.skin, 0.95, 1.08, 0.9);
  hair(g, lk, 0, hy);
  if (lk.bag) g.box(0.2, 0.4, 0.32, -0.2, legH + torsoH * 0.55, 0, lk.bag); // on the back
  return g.build();
}

function hair(g: GeoBuilder, lk: PersonLook, x: number, hy: number) {
  if (lk.hat === 'long') {
    g.box(0.24, 0.1, 0.25, x - 0.01, hy + 0.1, 0, lk.hatColor);
    g.box(0.1, 0.3, 0.2, x - 0.11, hy - 0.04, 0, lk.hatColor);
  } else if (lk.hat === 'topi') {
    g.box(0.22, 0.13, 0.24, x - 0.01, hy + 0.16, 0, lk.hatColor, 0, 0, 0.12);
  } else g.box(0.25, 0.07, 0.25, x - 0.01, hy + 0.12, 0, lk.hatColor);
}

// ------------------------------------------------------------------ khalasi

/**
 * The khalasi stands in the doorway while the bus runs. When it stops and the
 * door opens he climbs down the steps and stands on the road beside the door
 * (clear of the people getting on), waving them in; when the door closes or the
 * bus pulls away he jumps back up. Works in bus-local space, so he rides along.
 */
export class Khalasi {
  readonly person: Person;
  private state: 'in' | 'out' | 'goingOut' | 'goingIn' = 'in';
  private down: THREE.Vector3[]; // doorway → road
  private home: THREE.Vector3;
  /** set each frame by the game: someone is still getting on / off here */
  calling = false;
  private quiet = 0; // seconds nobody has been coming

  constructor(group: THREE.Group, doorX: number, W: number, fy: number) {
    const look: PersonLook = { woman: false, skin: '#8d5a3b', top: '#3a4a5a', bottom: '#2c2c34', s: 1, hat: 'hair', hatColor: '#16110d', bag: null };
    this.person = new Person(new Rng(9), look);
    this.home = new THREE.Vector3(doorX + 0.15, fy, -W / 2 + 0.8); // just inside, by the door
    this.down = [
      new THREE.Vector3(doorX + 0.1, 0.72, -W / 2 + 0.47), // upper step
      new THREE.Vector3(doorX + 0.1, 0.42, -W / 2 + 0.17), // lower step
      new THREE.Vector3(doorX + 0.15, 0.02, -W / 2 - 0.45), // road
      new THREE.Vector3(doorX + 0.75, 0.02, -W / 2 - 0.7), // aside, by the front of the door
    ];
    this.person.speed = 1.8;
    this.person.group.position.copy(this.home);
    this.faceOut();
    group.add(this.person.group);
  }

  get outside(): boolean {
    return this.state === 'out' || this.state === 'goingOut';
  }

  update(dt: number, doorT: number, speed: number, doorsOpen: boolean) {
    const p = this.person;
    const stopped = Math.abs(speed) < 0.3;
    this.quiet = this.calling ? 0 : this.quiet + dt;
    const needed = this.calling || this.quiet < 1.2; // a moment after the last one's in, he hops back up
    if (this.state === 'in' && doorT > 0.75 && stopped && this.calling) {
      this.state = 'goingOut';
      this.walk(this.down, () => {
        this.state = 'out';
        p.face(new THREE.Vector3(this.down[2].x - 1, 0, this.down[2].z - 0.6)); // toward the people coming to the door
      });
    } else if (this.outside && (!doorsOpen || !stopped || !needed)) {
      if (Math.abs(speed) > 1.5) {
        // the bus is really going: he's already swung himself up
        p.target = null;
        p.onArrive = null;
        p.group.position.copy(this.home);
        this.state = 'in';
        this.faceOut();
      } else {
        this.state = 'goingIn';
        this.walk([this.down[2], this.down[1], this.down[0], this.home], () => {
          this.state = 'in';
          this.faceOut();
        });
      }
    }
    p.wave = this.state === 'out' && this.calling; // waving passengers in ("aaunus aaunus!") only while they're coming
    p.update(dt);
  }

  private faceOut() {
    const h = this.home;
    this.person.face(new THREE.Vector3(h.x - 0.3, h.y, h.z - 1)); // looking out of the door, half toward the road behind
  }

  private walk(pts: THREE.Vector3[], done: () => void, k = 0) {
    if (k >= pts.length) return done();
    this.person.walkTo(pts[k], () => this.walk(pts, done, k + 1));
  }
}

// ------------------------------------------------------------------ crowd

export interface CrowdRider {
  type: PaxType;
  look?: PersonLook;
}

interface Fig {
  mesh: THREE.Mesh;
  slot: Slot;
  standing: boolean;
  stamp: number;
  phase: number;
}

/** A seat (or standing spot) kept for someone still walking down the aisle. */
interface Booking {
  idx: number;
  standing: boolean;
  walking: boolean; // their figure stays hidden until they get there
}

/**
 * Keeps one figure per rider aboard: each new rider takes a free seat, or
 * stands in the aisle once the seats are full. When someone gets off, a
 * standing rider sits down in the empty seat.
 */
export class Crowd {
  private figs = new Map<CrowdRider, Fig>();
  private seatFree: boolean[];
  private standFree: boolean[];
  private frame = 0;
  private fresh: CrowdRider[] = [];
  private lookRng = new Rng(77);
  private t = 0;
  private booked = new Map<PersonLook, Booking>();
  private v = new THREE.Vector3();

  constructor(
    private group: THREE.Group,
    readonly seats: Slot[],
    readonly standing: Slot[],
    private railH: number,
    private entry: THREE.Vector3[],
  ) {
    this.seatFree = seats.map(() => true);
    this.standFree = standing.map(() => true);
  }

  get seatCount(): number {
    return this.seats.length;
  }

  /** Match the figures to the riders aboard; `away` riders are off the bus (tea break). */
  sync(riders: readonly CrowdRider[], away = 0) {
    const f = ++this.frame;
    const here = Math.max(0, riders.length - away);
    this.fresh.length = 0;
    for (let k = 0; k < here; k++) {
      const r = riders[k];
      const fig = this.figs.get(r);
      if (fig) fig.stamp = f;
      else this.fresh.push(r);
    }
    for (const [r, fig] of this.figs) if (fig.stamp !== f) this.remove(r, fig);
    // someone got off: a standing rider takes the seat
    for (const [r, fig] of this.figs) {
      if (!fig.standing || !fig.mesh.parent!.visible) continue;
      const seat = this.pick(this.seatFree);
      if (seat < 0) break;
      this.remove(r, fig);
      this.place(r, seat, false, f);
    }
    for (const r of this.fresh) {
      const b = r.look && this.booked.get(r.look);
      if (b) {
        this.place(r, b.idx, b.standing, f, true);
        this.figs.get(r)!.mesh.parent!.visible = !b.walking;
        if (!b.walking) this.booked.delete(r.look!);
        continue;
      }
      const seat = this.pick(this.seatFree);
      if (seat >= 0) this.place(r, seat, false, f);
      else {
        const st = this.firstFree(this.standFree);
        if (st >= 0) this.place(r, st, true, f);
        // no room left inside: they ride on the roof (not drawn)
      }
    }
  }

  /** Riders sway with the bus: they lean further than the body rolls in bends and pitch on the brakes. */
  update(dt: number, roll: number, dive: number) {
    this.t += dt;
    const lx = THREE.MathUtils.clamp(roll * 1.6, -0.2, 0.2);
    const lz = THREE.MathUtils.clamp(dive * 1.8, -0.16, 0.16);
    for (const fig of this.figs.values()) {
      const c = Math.cos(-fig.slot.yaw);
      const sn = Math.sin(-fig.slot.yaw);
      const k = fig.standing ? 1.4 : 1;
      const wob = Math.sin(this.t * 1.7 + fig.phase) * 0.015;
      fig.mesh.rotation.x = (lx * c + lz * sn) * k + wob;
      fig.mesh.rotation.z = (-lx * sn + lz * c) * k;
    }
  }

  dispose() {
    for (const [r, fig] of this.figs) this.remove(r, fig);
  }

  // ---------------- walking in and out ----------------

  /**
   * Someone at the door: book them a seat (or a standing spot) and return the
   * world-space walk from the door steps down the aisle to it. null = no room inside.
   */
  boardPath(look: PersonLook): THREE.Vector3[] | null {
    let idx = this.pick(this.seatFree);
    let standing = false;
    if (idx < 0) {
      idx = this.firstFree(this.standFree);
      standing = true;
    }
    if (idx < 0) return null;
    (standing ? this.standFree : this.seatFree)[idx] = false;
    this.booked.set(look, { idx, standing, walking: true });
    const slot = standing ? this.standing[idx] : this.seats[idx];
    return this.toWorld([...this.entry, ...this.aisleTo(slot)]);
  }

  /** They reached their seat: show them sitting there. */
  arrive(look: PersonLook) {
    const b = this.booked.get(look);
    if (!b) return;
    b.walking = false;
    for (const [r, fig] of this.figs) {
      if (r.look !== look) continue;
      fig.mesh.parent!.visible = true;
      this.booked.delete(look);
    }
  }

  /** They never got on (doors shut in their face): free the seat. */
  release(look: PersonLook) {
    const b = this.booked.get(look);
    if (!b) return;
    this.booked.delete(look);
    for (const fig of this.figs.values()) if (fig.slot === (b.standing ? this.standing : this.seats)[b.idx]) return; // already seated
    (b.standing ? this.standFree : this.seatFree)[b.idx] = true;
  }

  /** The walk from a rider's seat up the aisle and out of the door (world space), or null if not shown. */
  alightPath(r: CrowdRider): THREE.Vector3[] | null {
    const fig = this.figs.get(r);
    if (!fig || !fig.mesh.parent!.visible) return null;
    const pts = this.aisleTo(fig.slot).reverse();
    pts.push(...[...this.entry].reverse());
    return this.toWorld(pts);
  }

  /** Aisle points from the front of the cabin to a slot, ending in it. */
  private aisleTo(slot: Slot): THREE.Vector3[] {
    const fy = this.entry[1].y;
    const out = [new THREE.Vector3(slot.x + 0.5, fy, slot.z > 0 ? 0.05 : -0.05)];
    out.push(new THREE.Vector3(slot.x + (slot.y > fy + 0.1 ? 0.12 : 0), fy, slot.z));
    return out;
  }

  private toWorld(pts: THREE.Vector3[]): THREE.Vector3[] {
    this.group.updateWorldMatrix(true, false);
    return pts.map((p) => this.group.localToWorld(this.v.copy(p)).clone());
  }

  private place(r: CrowdRider, idx: number, standing: boolean, stamp: number, booked = false) {
    r.look ??= randomLook(this.lookRng, r.type);
    const slot = standing ? this.standing[idx] : this.seats[idx];
    if (!booked) (standing ? this.standFree : this.seatFree)[idx] = false;
    const geo = standing ? standingFigure(r.look, this.railH) : seatedFigure(r.look);
    const mesh = new THREE.Mesh(geo, cabinMaterial());
    const holder = new THREE.Group();
    holder.position.set(slot.x, slot.y, slot.z);
    holder.rotation.y = slot.yaw;
    holder.add(mesh);
    this.group.add(holder);
    this.figs.set(r, { mesh, slot, standing, stamp, phase: Math.random() * 6 });
  }

  private remove(r: CrowdRider, fig: Fig) {
    const list = fig.standing ? this.standing : this.seats;
    const free = fig.standing ? this.standFree : this.seatFree;
    free[list.indexOf(fig.slot)] = true;
    const holder = fig.mesh.parent!;
    this.group.remove(holder);
    fig.mesh.geometry.dispose();
    this.figs.delete(r);
  }

  /** A random free index (people spread out rather than filling front to back). */
  private pick(free: boolean[]): number {
    let n = 0;
    for (const v of free) if (v) n++;
    if (n === 0) return -1;
    let k = Math.floor(Math.random() * n);
    for (let i = 0; i < free.length; i++) if (free[i] && k-- === 0) return i;
    return -1;
  }

  private firstFree(free: boolean[]): number {
    return free.indexOf(true);
  }
}
