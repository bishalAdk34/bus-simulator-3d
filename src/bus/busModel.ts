import * as THREE from 'three';
import { CONFIG } from '../game/config';
import { GeoBuilder, mat, vertexColorMaterial } from '../utils/geo';
import { BUS_TYPES, type BusId } from './busTypes';
import { textTexture } from '../scenery/textures';
import { activeMap } from '../game/maps';
import { buildCabinDecor } from './cabinDecor';
import { buildSaloon, type Saloon } from './saloon';

/**
 * Nepali buses, built from boxes. Shape + livery come from busTypes.ts.
 * Local frame: +X forward, +Y up, +Z right. Origin at ground level, mid-body.
 * Right-hand drive (Nepal drives on the left); passenger door on the LEFT (-Z).
 * Dimensions are read from CONFIG.bus, so call applyBusType() first.
 *
 * To swap in a real .glb later: load it, put it under `body`, hide `exterior`.
 */
export interface BusModel {
  root: THREE.Group; // positioned/rotated by physics (yaw)
  pitch: THREE.Group; // road slope pitch
  body: THREE.Group; // body roll / dive (visual)
  exterior: THREE.Group;
  interior: THREE.Group; // driver cockpit
  saloon: Saloon; // passenger cabin: seats and the riders in them
  wheels: THREE.Object3D[]; // spin around local Z
  frontPivots: THREE.Object3D[]; // steer around Y
  door: THREE.Object3D;
  doorX: number; // closed door position (local x)
  doorZ: number;
  steeringWheel: THREE.Object3D;
  driverEye: THREE.Object3D;
  headlights: THREE.Object3D[];
  charm: THREE.Object3D; // hanging cabin charm (swings)
  flames: THREE.Object3D[]; // diyo flame (flickers)
  wipers: THREE.Object3D[]; // sweep around local X (rotation.x from 0 to about -1.5)
  headlamp: THREE.SpotLight; // real light for night driving (intensity set by the game)
  /** body panels that dent in a crash (finely subdivided) */
  dentables: THREE.Mesh[];
  dims: { L: number; W: number; frontX: number; bodyL: number; lowerTop: number; upperH: number; roofY: number };
}

export function buildBus(id: BusId = 'pahadi'): BusModel {
  const type = BUS_TYPES[id] ?? BUS_TYPES.pahadi;
  const look = type.look;
  const L = CONFIG.bus.length;
  const W = CONFIG.bus.width;
  const root = new THREE.Group();
  const pitch = new THREE.Group();
  const body = new THREE.Group();
  const exterior = new THREE.Group();
  const interior = new THREE.Group();
  root.add(pitch);
  pitch.add(body);
  body.add(exterior, interior);

  const lam = (o: THREE.MeshLambertMaterialParameters) => new THREE.MeshLambertMaterial(o);
  // glossy paint and glass so the sun glints off the body
  const paint = (o: THREE.MeshPhongMaterialParameters) => new THREE.MeshPhongMaterial({ shininess: 38, specular: 0x3a3a3a, ...o });
  const glassMat = (o: THREE.MeshPhongMaterialParameters) => new THREE.MeshPhongMaterial({ shininess: 110, specular: 0x8a8a8a, ...o });
  const trim = lam({ color: look.trim });
  const dark = lam({ color: '#202326' });
  const roofMat = lam({ color: look.roof });

  const base = 0.62;
  const lowerH = look.lowerH;
  const upperH = look.upperH;
  const lowerTop = base + lowerH;
  const roofY = lowerTop + upperH;
  const hood = look.shape === 'hood';
  const coach = look.shape === 'coach';
  const hoodLen = hood ? 1.25 : 0;
  const bodyL = L - hoodLen; // passenger box length
  const bodyCx = -hoodLen / 2;
  const frontX = L / 2 - hoodLen; // windshield plane
  const frontAxle = L / 2 - look.frontOverhang;
  const rearAxle = frontAxle - CONFIG.bus.wheelBase;
  const doorXPre = () => (hood ? frontAxle - 1.25 : frontX - (look.frontOverhang > 2 ? 0.95 : 0.8));
  // the doorway: a real hole in the left side, so you see the steps and the cabin when the door slides open
  const gapA = doorXPre() - 0.48;
  const gapB = doorXPre() + 0.48;
  const doorTop = base + lowerH + upperH * 0.85;
  const inGap = (x: number, pad = 0) => x > gapA - pad && x < gapB + pad;
  /** Pieces of [x0, x1] that don't cross the doorway. */
  const aroundDoor = (x0: number, x1: number): [number, number][] =>
    x1 <= gapA || x0 >= gapB ? [[x0, x1]] : ([[x0, gapA], [gapB, x1]] as [number, number][]).filter(([a, b]) => b - a > 0.02);
  /** A long box along the left side, split around the doorway. */
  const leftRun = (g: GeoBuilder, x0: number, x1: number, h: number, d: number, y: number, z: number, c: THREE.ColorRepresentation) => {
    for (const [a, b] of aroundDoor(x0, x1)) g.box(b - a, h, d, (a + b) / 2, y, z, c);
  };
  /**
   * The left (-Z) face of a body box, rebuilt as panels around the doorway with
   * the same texture mapping the box face had (u runs front → rear, v bottom → top).
   */
  const leftFace = (m: THREE.Material, x0: number, x1: number, y0: number, y1: number, z: number, holeTop: number) => {
    const pos: number[] = [];
    const uv: number[] = [];
    const quad = (a: number, b: number, c: number, d: number) => {
      // a..b along x, c..d along y; faces -Z (counter-clockwise seen from the left)
      const U = (x: number) => (x1 - x) / (x1 - x0);
      const V = (y: number) => (y - y0) / (y1 - y0);
      const P = [
        [b, c],
        [a, c],
        [a, d],
        [b, c],
        [a, d],
        [b, d],
      ];
      for (const [x, y] of P) {
        pos.push(x, y, z);
        uv.push(U(x), V(y));
      }
    };
    for (const [a, b] of aroundDoor(x0, x1)) quad(a, b, y0, y1);
    if (holeTop < y1 && gapB > x0 && gapA < x1) quad(Math.max(gapA, x0), Math.min(gapB, x1), Math.max(holeTop, y0), y1);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, m);
  };
  const noFace = new THREE.MeshBasicMaterial({ visible: false });

  // lower body with livery
  const sideMat = paint({ map: look.side() });
  const lower = new THREE.Mesh(new THREE.BoxGeometry(bodyL, lowerH, W, 12, 2, 4), [
    hood ? trim : paint({ map: look.front() }),
    paint({ map: look.rear() }),
    noFace, // open top: the cabin shows through the windows
    dark,
    sideMat,
    noFace, // left side: rebuilt below with the doorway cut out
  ]);
  lower.position.set(bodyCx, base + lowerH / 2, 0);
  exterior.add(lower);
  exterior.add(leftFace(sideMat, bodyCx - bodyL / 2, bodyCx + bodyL / 2, base, lowerTop, -W / 2, lowerTop));

  // window band: the side glass is see-through, so you can spot the riders inside
  const winMat = glassMat({ map: look.windows(), transparent: true, depthWrite: false });
  const upper = new THREE.Mesh(new THREE.BoxGeometry(bodyL - 0.06, upperH, W - 0.04, 12, 2, 4), [
    glassMat({ map: look.windshield() }),
    glassMat({ color: look.rearWindow }),
    roofMat,
    dark,
    winMat,
    noFace,
  ]);
  upper.position.set(bodyCx, lowerTop + upperH / 2, 0);
  exterior.add(upper);
  exterior.add(leftFace(winMat, bodyCx - (bodyL - 0.06) / 2, bodyCx + (bodyL - 0.06) / 2, lowerTop, roofY, -(W - 0.04) / 2, doorTop));
  const dentables: THREE.Mesh[] = [lower, upper];

  // bonnet (Tata)
  if (hood) {
    const hoodH = 0.95;
    const hoodMesh = new THREE.Mesh(new THREE.BoxGeometry(hoodLen + 0.02, hoodH, W - 0.25, 4, 3, 5), [
      paint({ map: look.front() }),
      trim,
      paint({ color: '#f1ece0' }),
      dark,
      trim,
      trim,
    ]);
    hoodMesh.position.set(L / 2 - hoodLen / 2, base + hoodH / 2, 0);
    exterior.add(hoodMesh);
    dentables.push(hoodMesh);
  }

  const gb = new GeoBuilder();
  // roof
  if (coach) {
    gb.box(bodyL - 0.1, 0.14, W - 0.38, bodyCx, roofY + 0.07, 0, look.roof);
    for (const s of [-1, 1]) gb.cyl(0.19, 0.19, bodyL - 0.12, 8, bodyCx, roofY - 0.04, s * (W / 2 - 0.19), look.roof, 0, 0, Math.PI / 2);
    gb.box(0.7, 0.2, W - 0.1, frontX - 0.33, roofY + 0.08, 0, look.roof); // front cap (above the TOURIST band)
    if (type.id === 'tourist') gb.box(2.4, 0.28, 1.4, -0.6, roofY + 0.28, 0, '#d9dcdf'); // AC unit
    gb.box(0.25, 0.08, 0.5, frontX - 0.2, roofY + 0.17, 0, '#ffbf3a'); // marker light
  } else {
    gb.box(bodyL + 0.05, 0.16, W + 0.05, bodyCx, roofY + 0.08, 0, look.roof);
    gb.box(bodyL - 0.4, 0.1, W - 0.5, bodyCx, roofY + 0.2, 0, '#e8e2d0');
    for (let z = -0.8; z <= 0.81; z += 0.4) gb.box(0.08, 0.08, 0.14, frontX + 0.01, roofY - 0.05, z, '#ffbf3a');
  }
  if (look.rack) {
    const rackY = roofY + 0.45;
    const x0 = -L / 2 + 0.8;
    const x1 = frontX - 1.4;
    for (const z of [-W / 2 + 0.12, W / 2 - 0.12]) {
      gb.box(x1 - x0 + 0.2, 0.07, 0.07, (x0 + x1) / 2, rackY, z, '#3a3a3a');
      for (let x = x0; x <= x1; x += 1.2) gb.box(0.06, 0.4, 0.06, x, roofY + 0.25, z, '#3a3a3a');
    }
    for (let x = x0; x <= x1; x += 1.2) gb.box(0.06, 0.06, W - 0.24, x, rackY, 0, '#3a3a3a');
    const span = x1 - x0;
    const luggage: [number, number, number, number, number, string][] = [
      [0.05, 0.55, 0.9, 1.6, -0.2, '#2f6fd6'],
      [0.2, 0.45, 0.8, 0.9, 0.5, '#c0392b'],
      [0.25, 0.35, 0.6, 0.6, -0.55, '#e0a526'],
      [0.42, 0.6, 1.1, 1.8, 0.05, '#1f8f4e'],
      [0.6, 0.4, 0.7, 0.8, -0.5, '#8e44ad'],
      [0.62, 0.5, 0.9, 0.8, 0.5, '#d35400'],
      [0.8, 0.35, 0.8, 1.2, 0.0, '#7f6a4f'],
    ];
    for (const [f, h, w, d, z, c] of luggage) gb.box(w, h, Math.min(d, W - 0.5), x0 + f * span, roofY + 0.25 + h / 2, z, c);
    gb.cyl(0.28, 0.3, 0.9, 7, x0 + 0.1, roofY + 0.55, 0.55, '#d8c9a3', Math.PI / 2, 0, 0);
    gb.cyl(0.48, 0.48, 0.28, 10, x1 + 0.6, roofY + 0.4, 0, '#1b1b1b'); // spare tyre
    // ladder at rear
    for (const z of [-0.35, 0.35]) gb.box(0.05, roofY - 0.4, 0.05, -L / 2 - 0.05, (roofY + 0.4) / 2 + 0.2, z, '#444');
    for (let y = 0.8; y < roofY; y += 0.35) gb.box(0.05, 0.05, 0.7, -L / 2 - 0.05, y, 0, '#444');
    // chrome horn trumpets
    gb.cyl(0.04, 0.12, 0.5, 6, frontX - 0.4, roofY + 0.32, -0.25, '#d0d0d0', 0, 0, -Math.PI / 2);
    gb.cyl(0.04, 0.12, 0.42, 6, frontX - 0.4, roofY + 0.32, 0.25, '#d0d0d0', 0, 0, -Math.PI / 2);
  }
  // bumpers, chassis, mudflaps, arches
  gb.box(0.25, 0.32, W + 0.1, L / 2 + 0.08, 0.55, 0, coach ? '#2b2b2b' : '#d9d9d9');
  gb.box(0.2, 0.3, W + 0.05, -L / 2 - 0.05, 0.55, 0, '#2a2a2a');
  gb.box(L - 0.6, 0.35, W - 0.4, 0, 0.5, 0, '#151515');
  for (const z of [-W / 2 + 0.25, W / 2 - 0.25]) {
    gb.box(0.04, 0.45, 0.42, rearAxle - 0.75, 0.45, z, '#111');
    gb.box(0.04, 0.45, 0.42, frontAxle - 0.75, 0.45, z, '#111');
  }
  // wheel arches: dark well behind the wheel + raised arch lip
  const wr0 = CONFIG.bus.wheelRadius;
  for (const x of [frontAxle, rearAxle]) {
    for (const sgn of [-1, 1]) {
      const rot = sgn > 0 ? 0 : Math.PI;
      gb.add(new THREE.CircleGeometry(wr0 + 0.06, 16, 0, Math.PI), '#0b0b0b', mat(x, wr0, sgn * (W / 2 + 0.006), 0, rot, 0));
      gb.add(new THREE.RingGeometry(wr0 + 0.06, wr0 + 0.17, 16, 1, 0, Math.PI), coach ? '#2a2a2a' : '#1a1a1a', mat(x, wr0, sgn * (W / 2 + 0.075), 0, rot, 0));
    }
  }
  // mirrors
  for (const s of [-1, 1]) {
    if (look.mirrors === 'arm') {
      gb.box(0.6, 0.05, 0.05, frontX + 0.25, lowerTop + 0.63, s * (W / 2 + 0.05), '#222', 0, s * 0.5, 0);
      gb.box(0.05, 0.05, 0.5, frontX + 0.5, lowerTop + 0.63, s * (W / 2 + 0.22), '#222');
      gb.box(0.08, 0.55, 0.32, frontX + 0.52, lowerTop + 0.38, s * (W / 2 + 0.45), look.mirrorColor);
      gb.box(0.02, 0.48, 0.26, frontX + 0.565, lowerTop + 0.38, s * (W / 2 + 0.45), '#9fb8c8');
    } else {
      // "bug-eye" mirrors hanging forward of the windshield on curved arms
      gb.box(0.6, 0.06, 0.06, frontX + 0.24, roofY - 0.16, s * (W / 2 + 0.02), look.mirrorColor, 0, s * 0.15, -0.25);
      gb.box(0.06, 0.38, 0.06, frontX + 0.52, roofY - 0.38, s * (W / 2 + 0.06), look.mirrorColor);
      gb.box(0.12, 0.6, 0.3, frontX + 0.55, roofY - 0.8, s * (W / 2 + 0.04), look.mirrorColor);
      gb.box(0.02, 0.52, 0.24, frontX + 0.615, roofY - 0.8, s * (W / 2 + 0.04), '#9fb8c8');
    }
  }

  // ================= detail pass =================
  const P = look.paint;
  const chrome = '#d6d9dc';
  const black = '#141414';
  // rounded vertical corners (hide the hard box edges)
  for (const x of [bodyCx - bodyL / 2, bodyCx + bodyL / 2]) {
    for (const z of [-W / 2, W / 2]) {
      gb.cyl(0.09, 0.09, lowerH, 8, x, base + lowerH / 2, z, hood && x > 0 ? look.trim : P);
      gb.cyl(0.08, 0.08, upperH, 8, x, lowerTop + upperH / 2, z, look.pillar);
    }
  }
  // window pillars, chrome sill, rain gutter
  const n = look.windowCount;
  for (let k = 1; k < n; k++) {
    const x = bodyCx - bodyL / 2 + (bodyL * k) / n;
    for (const z of [-W / 2 - 0.012, W / 2 + 0.012]) if (z > 0 || !inGap(x, 0.04)) gb.box(0.07, upperH - 0.12, 0.03, x, lowerTop + upperH / 2, z, look.pillar);
  }
  for (const z of [-W / 2 - 0.02, W / 2 + 0.02]) {
    if (z < 0) leftRun(gb, bodyCx - bodyL / 2 + 0.05, bodyCx + bodyL / 2 - 0.05, 0.05, 0.04, lowerTop + 0.01, z, chrome);
    else gb.box(bodyL - 0.1, 0.05, 0.04, bodyCx, lowerTop + 0.01, z, chrome); // sill
    gb.box(bodyL - 0.1, 0.05, 0.06, bodyCx, roofY - 0.03, z * 1.01, coach ? black : '#9a9a9a'); // gutter
    if (!coach) leftRun(gb, bodyCx - bodyL / 2 + 0.15, bodyCx + bodyL / 2 - 0.15, 0.05, 0.03, base + 0.42, z, chrome); // side moulding
    else {
      leftRun(gb, bodyCx - bodyL / 2 + 0.1, bodyCx + bodyL / 2 - 0.1, 0.2, 0.03, base + 0.1, z, '#2a2a2a'); // skirt
      // luggage bay doors between the axles
      for (let x = rearAxle + 0.9; x < frontAxle - 1.0; x += 1.55) gb.box(0.03, lowerH * 0.55, 0.035, x, base + lowerH * 0.32, z, '#888');
    }
    // amber side marker lights + rear red reflector
    for (let x = -L / 2 + 1.2; x < frontX - 1.2; x += 1.9) if (z > 0 || !inGap(x, 0.1)) gb.box(0.12, 0.06, 0.03, x, base + 0.12, z * 1.005, '#ffa21a');
    gb.box(0.16, 0.1, 0.03, -L / 2 + 0.35, base + 0.25, z * 1.005, '#d01818');
  }
  // fuel tank + battery box (right side) and door steps (left)
  gb.box(1.2, 0.45, 0.5, (frontAxle + rearAxle) / 2 + 0.6, 0.62, W / 2 - 0.32, '#2a2a2a');
  gb.cyl(0.07, 0.07, 0.06, 8, (frontAxle + rearAxle) / 2 + 0.2, 0.86, W / 2 - 0.12, chrome);
  gb.box(1.0, 0.4, 0.45, (frontAxle + rearAxle) / 2 - 1.0, 0.6, -W / 2 + 0.3, '#2f2f2f');
  // grab handle beside the doorway (front side, clear of the sliding door)
  gb.box(0.03, 0.7, 0.03, gapB + 0.06, base + lowerH * 0.75, -W / 2 - 0.05, chrome);
  // windshield wipers: separate pivots so they can sweep in the rain (seen from outside and from the cabin)
  const wipers: THREE.Object3D[] = [];
  const wiperMat = new THREE.MeshLambertMaterial({ color: '#111111' });
  for (const pz of [-0.92, 0.02]) {
    const pivot = new THREE.Group();
    pivot.position.set(frontX + 0.05, lowerTop + 0.1, pz);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.035, 0.85), wiperMat);
    blade.position.z = 0.43;
    pivot.add(blade);
    pivot.rotation.x = -0.12;
    body.add(pivot);
    wipers.push(pivot);
  }
  // sun visor (old buses) / chrome trim around the windshield (coaches)
  if (!coach) gb.box(0.3, 0.06, W + 0.06, frontX + 0.15, roofY - 0.06, 0, look.trim);
  else for (const y of [lowerTop + 0.02, roofY - 0.02]) gb.box(0.03, 0.05, W - 0.1, frontX + 0.02, y, 0, black);
  // 3D grille bars + bumper details
  if (look.shape === 'flat') for (let k = 0; k < 4; k++) gb.box(0.04, 0.035, 1.05, L / 2 + 0.025, 0.95 + k * 0.1, 0, chrome);
  gb.box(0.08, 0.1, W * 0.8, L / 2 + 0.2, 0.68, 0, coach ? '#555' : '#f2c40f');
  // tow hooks
  for (const z of [-0.6, 0.6]) gb.box(0.12, 0.08, 0.06, L / 2 + 0.24, 0.48, z, black);
  // rear: tail light clusters, bumper step, exhaust
  for (const z of [-1, 1]) {
    gb.box(0.05, 0.38, 0.22, -L / 2 - 0.02, base + 0.45, z * (W / 2 - 0.2), '#8a0e0e');
    gb.box(0.05, 0.14, 0.22, -L / 2 - 0.02, base + 0.18, z * (W / 2 - 0.2), '#ff9f0a');
  }
  gb.cyl(0.06, 0.06, 0.5, 8, -L / 2 + 0.1, 0.35, -W / 2 + 0.45, '#3a3a3a', 0, 0, Math.PI / 2);
  // roof hatch + antenna
  gb.box(0.7, 0.08, 0.7, bodyCx - 1.5, roofY + (coach ? 0.18 : 0.26), 0, '#cfcfcf');
  gb.cyl(0.01, 0.01, 0.6, 4, frontX - 1.0, roofY + 0.5, W / 2 - 0.3, black, 0.2, 0, 0);
  // (the driver sits in the cabin: see saloon.ts)
  // indicators
  for (const z of [-1.05, 1.05]) gb.box(0.05, 0.14, 0.2, L / 2 + 0.02, hood ? 1.2 : 0.95, z * (W / 2.5), '#ff9f0a');
  const deco = new THREE.Mesh(gb.build(), vertexColorMaterial());
  exterior.add(deco);

  // headlight emitters (glow in the evening)
  const headlights: THREE.Object3D[] = [];
  const hlY = hood ? base + 0.95 * 0.55 : coach ? lowerTop - lowerH * 0.5 : 1.2;
  const hlZ = hood ? (W - 0.25) / 2 - 0.2 : W / 2 - 0.27;
  for (const z of [-hlZ, hlZ]) {
    const hl = new THREE.Mesh(new THREE.CircleGeometry(coach ? 0.11 : 0.15, 10), new THREE.MeshBasicMaterial({ color: '#fffbe0' }));
    hl.position.set(L / 2 + 0.012, hlY, z);
    hl.rotation.y = Math.PI / 2;
    exterior.add(hl);
    headlights.push(hl);
  }

  // one real spotlight for both lamps (cheap); dark by day
  const headlamp = new THREE.SpotLight('#fff4d6', 0, 95, 0.55, 0.5, 1.2);
  headlamp.position.set(L / 2 + 0.3, hlY, 0);
  headlamp.target.position.set(L / 2 + 30, 0, 0);
  headlamp.castShadow = false;
  root.add(headlamp, headlamp.target);

  // chrome headlight bezels
  for (const hl of headlights) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(coach ? 0.13 : 0.17, 0.025, 6, 16), paint({ color: '#e2e5e8', shininess: 90 }));
    ring.position.copy(hl.position).add(new THREE.Vector3(0.005, 0, 0));
    ring.rotation.y = Math.PI / 2;
    exterior.add(ring);
  }
  // tail lights that glow (unlit material)
  for (const z of [-1, 1]) {
    const tl = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.3), new THREE.MeshBasicMaterial({ color: '#ff2a1a' }));
    tl.position.set(-L / 2 - 0.05, base + 0.45, z * (W / 2 - 0.2));
    tl.rotation.y = -Math.PI / 2;
    exterior.add(tl);
  }
  // number plates: public vehicles in Nepal use black plates with white Devanagari
  const plateTex = textTexture([{ text: 'बा २ ख ४३२१', size: 38, color: '#ffffff' }], '#111111', 256, 64, '#ffffff');
  const plateMat = lam({ map: plateTex });
  const plateF = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.16), plateMat);
  plateF.position.set(L / 2 + 0.215, 0.56, 0);
  plateF.rotation.y = Math.PI / 2;
  const plateR = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.16), plateMat);
  plateR.position.set(-L / 2 - 0.16, 0.56, 0);
  plateR.rotation.y = -Math.PI / 2;
  exterior.add(plateF, plateR);
  // lit destination board above the windshield on old-style buses
  if (!coach) {
    const dest = activeMap().destShort;
    const dTex = textTexture([{ text: `${dest[0]}  ·  ${dest[1]}`, size: 30, color: '#ffb02e' }], '#0d0d0d', 512, 64);
    const board = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.22), new THREE.MeshBasicMaterial({ map: dTex }));
    board.position.set(frontX + 0.035, roofY - 0.17, 0);
    board.rotation.y = Math.PI / 2;
    exterior.add(board);
  }

  // passenger door (front-left), slides back when open
  const doorH = lowerH + upperH * 0.85;
  const bodyCol = look.paint;
  const doorG = new GeoBuilder();
  doorG.box(0.95, lowerH, 0.05, 0, lowerH / 2, 0, hood ? '#2f7fd0' : bodyCol);
  doorG.box(0.85, doorH - lowerH - 0.1, 0.055, 0, lowerH + (doorH - lowerH) / 2, 0, '#2c3e48');
  doorG.box(0.95, 0.12, 0.06, 0, lowerH, 0, coach ? look.roof : '#f2c40f');
  doorG.box(0.04, 0.6, 0.07, 0.38, lowerH - 0.1, 0, '#ddd');
  const door = new THREE.Mesh(doorG.build(), vertexColorMaterial());
  const doorPivot = new THREE.Group();
  const doorX = doorXPre();
  const doorZ = -W / 2 - 0.03;
  doorPivot.position.set(doorX, base, doorZ);
  doorPivot.add(door);
  exterior.add(doorPivot);

  exterior.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = true;
  });

  // ---------- wheels ----------
  const wr = CONFIG.bus.wheelRadius;
  const wheelGeo = (() => {
    const g = new GeoBuilder();
    // tyre: tread + rounded sidewalls
    g.cyl(wr, wr, 0.3, 16, 0, 0, 0, '#171717', Math.PI / 2);
    g.cyl(wr * 0.94, wr * 0.94, 0.36, 16, 0, 0, 0, '#202020', Math.PI / 2);
    // steel rim dish + hub
    g.cyl(wr * 0.62, wr * 0.62, 0.37, 12, 0, 0, 0, coach ? '#d8dadc' : '#9fa4a8', Math.PI / 2);
    g.cyl(wr * 0.48, wr * 0.52, 0.39, 12, 0, 0, 0, coach ? '#c2c6ca' : '#7f868c', Math.PI / 2);
    g.cyl(wr * 0.2, wr * 0.2, 0.43, 8, 0, 0, 0, coach ? '#e5e7ea' : '#c0392b', Math.PI / 2);
    // 8 wheel nuts on both faces
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      for (const zz of [-0.2, 0.2]) g.cyl(0.025, 0.025, 0.03, 6, Math.cos(a) * wr * 0.33, Math.sin(a) * wr * 0.33, zz, '#e0e0e0', Math.PI / 2);
    }
    // tread blocks (so the spin reads)
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2;
      g.box(0.07, 0.04, 0.31, Math.cos(a) * wr * 1.0, Math.sin(a) * wr * 1.0, 0, '#0c0c0c', 0, 0, a);
    }
    return g.build();
  })();
  const wheels: THREE.Object3D[] = [];
  const frontPivots: THREE.Object3D[] = [];
  for (const [x, front] of [
    [frontAxle, true],
    [rearAxle, false],
  ] as [number, boolean][]) {
    for (const s of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(x, wr, s * (W / 2 - 0.12)); // tyre face just proud of the body
      const w = new THREE.Mesh(wheelGeo, vertexColorMaterial());
      w.castShadow = true;
      pivot.add(w);
      wheels.push(w);
      if (!front && !coach) {
        const w2 = new THREE.Mesh(wheelGeo, vertexColorMaterial());
        w2.position.z = -s * 0.38;
        pivot.add(w2);
        wheels.push(w2);
      } else if (front) frontPivots.push(pivot);
      pitch.add(pivot);
    }
  }

  // ---------- interior (cabin view) ----------
  const dy = lowerTop - 1.92; // interior was laid out for a 1.92 m window sill
  const ry = roofY - 3.0;
  const ig = new GeoBuilder();
  const dashX = frontX - 0.55;
  ig.box(0.6, 0.55, W - 0.2, dashX, 1.55 + dy, 0, '#3b2a22');
  ig.box(0.5, 0.06, W - 0.2, dashX - 0.05, 1.84 + dy, 0, coach ? '#2a2a2a' : '#6b1f1f');
  if (!coach) {
    for (let k = 0; k < 14; k++) ig.ico(0.03, 0, dashX + 0.2, 1.88 + dy, -1.0 + k * 0.15, k % 2 ? '#ff9f0a' : '#ffd21f');
  }
  // Ganesh murti, diyo, stickers, charm etc.
  const decor = buildCabinDecor({ frontX, dashX, dashTop: 1.87 + dy, roofY, W, fancy: !coach });
  interior.add(decor.group);
  const pillar = coach ? '#2b2b2b' : '#f4ead2';
  for (const z of [-W / 2 + 0.06, W / 2 - 0.06]) ig.box(0.12, upperH, 0.12, frontX - 0.08, lowerTop + upperH / 2, z, pillar);
  ig.box(0.1, 0.12, W, frontX - 0.08, roofY, 0, pillar);
  ig.box(0.1, 0.08, W, frontX - 0.08, lowerTop, 0, pillar);
  if (!coach) ig.box(0.06, upperH, 0.05, frontX - 0.08, lowerTop + upperH / 2, 0, pillar); // centre divider
  ig.box(3.2, 0.04, W - 0.1, frontX - 1.7, 3.0 + ry, 0, coach ? '#d9d4c8' : '#7a1f5c');
  if (!coach) {
    const fc = ['#ff2d55', '#ffd60a', '#30d158', '#0a84ff', '#ff9f0a'];
    const n = Math.floor((W - 0.24) / 0.077);
    for (let k = 0; k < n; k++) ig.cone(0.03, 0.09, 4, frontX - 0.12, 2.92 + ry, -W / 2 + 0.12 + k * 0.077, fc[k % 5]);
  }
  const cabWall = coach ? '#3a3f45' : '#8b1e18';
  for (const z of [-W / 2 + 0.05, W / 2 - 0.05]) {
    if (z > 0) {
      ig.box(3.0, 0.1, 0.06, frontX - 1.6, lowerTop, z, pillar);
      ig.box(3.0, lowerH - 0.1, 0.05, frontX - 1.6, base + lowerH / 2 + 0.05, z, cabWall);
    } else {
      leftRun(ig, frontX - 3.1, frontX - 0.1, 0.1, 0.06, lowerTop, z, pillar);
      leftRun(ig, frontX - 3.1, frontX - 0.1, lowerH - 0.1, 0.05, base + lowerH / 2 + 0.05, z, cabWall);
    }
    if (z > 0 || !inGap(frontX - 1.3, 0.06)) ig.box(0.1, upperH, 0.06, frontX - 1.3, lowerTop + upperH / 2, z, pillar);
  }
  // floor, with the stepwell cut out by the door
  ig.box(3.2, 0.05, W - 0.65, frontX - 1.7, 0.95, 0.275, '#2a2a2a');
  leftRun(ig, frontX - 3.3, frontX - 0.1, 0.05, 0.55, 0.95, -W / 2 + 0.325, '#2a2a2a');
  // stepwell: two chequer-plate steps with yellow nosing, side walls, a grab pole
  {
    const dxm = doorXPre();
    const w = gapB - gapA - 0.04;
    ig.box(w, 0.36, 0.3, dxm, 0.24, -W / 2 + 0.17, '#6f6f6f'); // lower step (top 0.42)
    ig.box(w, 0.03, 0.04, dxm, 0.425, -W / 2 + 0.04, '#f2c40f');
    ig.box(w, 0.66, 0.3, dxm, 0.39, -W / 2 + 0.47, '#7a7a7a'); // upper step (top 0.72)
    ig.box(w, 0.03, 0.04, dxm, 0.725, -W / 2 + 0.34, '#f2c40f');
    ig.box(w, 0.25, 0.04, dxm, 0.85, -W / 2 + 0.62, '#555'); // riser up to the floor
    for (const x of [gapA + 0.02, gapB - 0.02]) ig.box(0.04, lowerTop - 0.1, 0.62, x, 0.1 + (lowerTop - 0.1) / 2, -W / 2 + 0.33, cabWall);
    ig.cyl(0.02, 0.02, lowerTop + 0.5 - 0.45, 6, gapB - 0.08, (lowerTop + 0.5 + 0.45) / 2, -W / 2 + 0.1, chrome);
  }
  ig.box(0.5, 0.12, 0.5, frontX - 1.55, 1.45 + dy * 0.5, 0.6, coach ? '#222' : '#5a3a2a');
  ig.box(0.12, 0.7, 0.5, frontX - 1.85, 1.8 + dy * 0.5, 0.6, coach ? '#222' : '#5a3a2a');
  ig.cyl(0.02, 0.02, 0.5, 5, frontX - 1.0, 1.25, 0.1, '#333', 0, 0, 0.3);
  ig.ico(0.05, 0, frontX - 0.92, 1.5, 0.1, coach ? '#111' : '#e8b923'); // gear knob (brass on local buses)
  interior.add(new THREE.Mesh(ig.build(), vertexColorMaterial()));
  // steering wheel (driver on the right, +Z)
  const sw = new THREE.Group();
  sw.add(new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.03, 6, 20), lam({ color: '#1a1a1a' })));
  for (let k = 0; k < 3; k++) {
    const sp = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.03, 0.02), lam({ color: '#2a2a2a' }));
    sp.rotation.z = (k / 3) * Math.PI * 2 + Math.PI / 2;
    sp.position.set(Math.cos(sp.rotation.z) * 0.14, Math.sin(sp.rotation.z) * 0.14, 0);
    sw.add(sp);
  }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.04, 8), lam({ color: '#c0392b' }));
  hub.rotation.x = Math.PI / 2;
  sw.add(hub);
  const swMount = new THREE.Group();
  swMount.position.set(frontX - 1.05, 2.0 + dy, 0.62);
  swMount.rotation.set(0, Math.PI / 2, 0);
  const swTilt = new THREE.Group();
  swTilt.rotation.x = -0.55;
  swMount.add(swTilt);
  swTilt.add(sw);
  interior.add(swMount);

  // passenger saloon (always shown: visible through the windows, and from the cabin camera)
  const SEATS: Record<string, [string, string, string, string]> = {
    // vinyl, headrest cover, wall panel, ceiling
    pahadi: ['#7a1c1c', '#f1efe6', '#8b1e18', '#7a1f5c'],
    tata: ['#2d5f3a', '#e9e2cf', '#2f6fb0', '#e8e2d0'],
    tourist: ['#2c3e66', '#f4f4f0', '#3a3f45', '#d9d4c8'],
    hill: ['#3b5f7a', '#f0f0ea', '#3a3f45', '#d9d4c8'],
  };
  const [vinyl, cover, wall, ceiling] = SEATS[type.id] ?? SEATS.pahadi;
  const saloon = buildSaloon({
    L,
    W,
    base,
    lowerTop,
    roofY,
    frontX,
    doorX,
    bodyCx,
    bodyL,
    windowCount: look.windowCount,
    coach,
    hood,
    seats: CONFIG.gameplay.capacity,
    driverSeat: new THREE.Vector3(frontX - 1.6, 1.51 + dy * 0.5, 0.6),
    vinyl,
    cover,
    wall,
    ceiling,
    pillar: coach ? '#2b2b2b' : look.pillar,
  });
  body.add(saloon.group);

  const driverEye = new THREE.Object3D();
  driverEye.position.set(frontX - 1.8, 2.5 + dy, 0.62);
  body.add(driverEye);

  return { root, pitch, body, exterior, interior, saloon, wheels, frontPivots, door: doorPivot, doorX, doorZ, steeringWheel: sw, driverEye, headlights, charm: decor.charm, flames: decor.flames, wipers, headlamp, dentables, dims: { L, W, frontX, bodyL, lowerTop, upperH, roofY } };
}
