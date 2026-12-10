import * as THREE from 'three';
import { GeoBuilder, vertexColorMaterial } from '../utils/geo';
import { truckBackTexture } from '../scenery/textures';

/**
 * Oncoming traffic models (local frame: +X forward, +Z right, origin on ground).
 * Each is a single merged vertex-coloured geometry (+ optional textured plate).
 */
export type VehicleKind = 'truck' | 'jeep' | 'bike';

export interface VehicleSpec {
  kind: VehicleKind;
  length: number;
  width: number;
}

export const SPECS: Record<VehicleKind, VehicleSpec> = {
  truck: { kind: 'truck', length: 7.4, width: 2.4 },
  jeep: { kind: 'jeep', length: 4.3, width: 1.8 },
  bike: { kind: 'bike', length: 1.9, width: 0.7 },
};

const cache = new Map<string, THREE.BufferGeometry>();

function wheel(g: GeoBuilder, x: number, z: number, r: number, w: number) {
  g.cyl(r, r, w, 10, x, r, z, '#151515', Math.PI / 2);
  g.cyl(r * 0.5, r * 0.5, w + 0.02, 6, x, r, z, '#aaaaaa', Math.PI / 2);
}

function truckGeo(variant: number): THREE.BufferGeometry {
  const key = 'truck' + variant;
  if (cache.has(key)) return cache.get(key)!;
  const body = ['#e8b21c', '#1f7ad6', '#d63a2a', '#2e9e57'][variant % 4];
  const g = new GeoBuilder();
  // cab (front at +X)
  g.box(1.9, 1.5, 2.3, 2.6, 1.55, 0, '#f2f2f2');
  g.box(1.95, 0.9, 2.32, 2.6, 2.75, 0, body);
  g.box(0.06, 0.75, 2.0, 3.56, 2.4, 0, '#2c3e48'); // windshield
  g.box(0.06, 0.3, 2.3, 3.58, 3.08, 0, '#ffd21f'); // visor with decoration
  for (let k = 0; k < 10; k++) g.box(0.05, 0.12, 0.12, 3.6, 2.96, -1.0 + k * 0.22, ['#ff2d55', '#30d158', '#0a84ff', '#ff9f0a'][k % 4]);
  g.box(0.3, 0.45, 2.4, 3.65, 0.75, 0, '#c9c9c9'); // bumper
  g.box(0.05, 0.25, 0.35, 3.62, 1.2, -0.85, '#fffbe0').box(0.05, 0.25, 0.35, 3.62, 1.2, 0.85, '#fffbe0');
  // cargo body with painted panels
  g.box(4.9, 1.7, 2.4, -0.9, 1.85, 0, body);
  g.box(4.95, 0.25, 2.45, -0.9, 1.05, 0, '#7a2a1a');
  g.box(4.95, 0.12, 2.45, -0.9, 2.72, 0, '#ffffff');
  for (let k = 0; k < 5; k++) g.box(0.1, 1.4, 2.46, -3.0 + k * 1.05, 1.85, 0, ['#d62828', '#ffd21f', '#1f5fd1', '#2a9d3a', '#ffffff'][k]);
  // tarpaulin load bump
  g.box(4.6, 0.6, 2.2, -0.9, 3.0, 0, variant % 2 ? '#2f6fd6' : '#2a8a4a');
  g.box(7.2, 0.3, 1.6, -0.2, 0.75, 0, '#1a1a1a'); // chassis
  for (const x of [2.5, -2.4]) for (const z of [-1.05, 1.05]) wheel(g, x, z, 0.52, 0.34);
  const geo = g.build();
  cache.set(key, geo);
  return geo;
}

function jeepGeo(variant: number): THREE.BufferGeometry {
  const key = 'jeep' + variant;
  if (cache.has(key)) return cache.get(key)!;
  const body = ['#f2f2f2', '#2b2b2b', '#a8202a', '#3a5a3a', '#c9c0a8'][variant % 5];
  const g = new GeoBuilder();
  g.box(4.2, 0.9, 1.8, 0, 0.95, 0, body);
  g.box(2.9, 0.85, 1.74, -0.55, 1.82, 0, body);
  g.box(0.06, 0.7, 1.6, 0.92, 1.82, 0, '#2c3e48', 0, 0, -0.25);
  g.box(2.6, 0.55, 1.76, -0.6, 1.85, 0, '#2c3e48');
  g.box(2.4, 0.08, 1.4, -0.6, 2.32, 0, '#333'); // roof rack
  g.box(0.9, 0.3, 1.2, -0.8, 2.5, 0, '#c0392b');
  g.box(0.15, 0.3, 1.9, 2.12, 0.65, 0, '#aaa');
  g.box(0.05, 0.2, 0.3, 2.11, 1.05, -0.6, '#fffbe0').box(0.05, 0.2, 0.3, 2.11, 1.05, 0.6, '#fffbe0');
  g.box(0.06, 0.35, 0.6, 2.1, 1.0, 0, '#222');
  g.cyl(0.38, 0.38, 0.22, 8, -2.18, 1.1, 0, '#151515', 0, 0, Math.PI / 2); // spare
  for (const x of [1.35, -1.35]) for (const z of [-0.82, 0.82]) wheel(g, x, z, 0.38, 0.26);
  const geo = g.build();
  cache.set(key, geo);
  return geo;
}

function bikeGeo(variant: number): THREE.BufferGeometry {
  const key = 'bike' + variant;
  if (cache.has(key)) return cache.get(key)!;
  const body = ['#c0392b', '#1f5fd1', '#111111', '#2e9e57'][variant % 4];
  const shirt = ['#e0a526', '#3a6fd8', '#d64545', '#f2f2f2'][variant % 4];
  const g = new GeoBuilder();
  wheel(g, 0.65, 0, 0.32, 0.12);
  wheel(g, -0.65, 0, 0.32, 0.14);
  g.box(1.1, 0.35, 0.28, 0, 0.6, 0, body);
  g.box(0.6, 0.15, 0.3, -0.25, 0.85, 0, '#1a1a1a'); // seat
  g.box(0.1, 0.5, 0.1, 0.6, 0.85, 0, '#888', 0, 0, -0.35);
  g.box(0.06, 0.06, 0.7, 0.68, 1.1, 0, '#222'); // handlebar
  g.box(0.12, 0.16, 0.18, 0.78, 0.9, 0, '#fffbe0');
  // rider
  g.box(0.3, 0.5, 0.34, -0.2, 1.25, 0, shirt, 0, 0, -0.2);
  g.box(0.5, 0.14, 0.14, 0.15, 1.3, -0.17, shirt, 0, 0, -0.5).box(0.5, 0.14, 0.14, 0.15, 1.3, 0.17, shirt, 0, 0, -0.5);
  g.box(0.45, 0.16, 0.16, 0.0, 0.85, -0.17, '#2c2c34').box(0.45, 0.16, 0.16, 0.0, 0.85, 0.17, '#2c2c34');
  g.ico(0.17, 0, -0.12, 1.65, 0, variant % 2 ? '#d62828' : '#f2f2f2'); // helmet
  const geo = g.build();
  cache.set(key, geo);
  return geo;
}

let backMat: THREE.MeshLambertMaterial | null = null;
/** Shared headlamp material for all traffic: dim by day, bright at night. */
const lampMat = new THREE.MeshBasicMaterial({ color: '#d8d2b8' });
const lampGeo = new THREE.CircleGeometry(0.13, 10);
const LAMPS: Record<VehicleKind, { x: number; y: number; z: number[] }> = {
  truck: { x: 3.72, y: 0.95, z: [-0.85, 0.85] },
  jeep: { x: 2.17, y: 0.78, z: [-0.62, 0.62] },
  bike: { x: 0.98, y: 0.95, z: [0] },
};

export function setVehicleLights(night: number) {
  lampMat.color.set(night > 0.3 ? '#fffbe0' : '#d8d2b8');
}

export function buildVehicle(kind: VehicleKind, variant: number): THREE.Object3D {
  const geo = kind === 'truck' ? truckGeo(variant) : kind === 'jeep' ? jeepGeo(variant) : bikeGeo(variant);
  const mesh = new THREE.Mesh(geo, vertexColorMaterial());
  mesh.castShadow = true;
  const root = new THREE.Group();
  root.add(mesh);
  const L = LAMPS[kind];
  if (L) {
    for (const z of L.z) {
      const lamp = new THREE.Mesh(lampGeo, lampMat);
      lamp.position.set(L.x, L.y, z);
      lamp.rotation.y = Math.PI / 2;
      root.add(lamp);
    }
  }
  if (kind === 'truck') {
    if (!backMat) backMat = new THREE.MeshLambertMaterial({ map: truckBackTexture() });
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 1.5), backMat);
    plate.position.set(-3.37, 1.85, 0);
    plate.rotation.y = -Math.PI / 2;
    root.add(plate);
  }
  return root;
}
