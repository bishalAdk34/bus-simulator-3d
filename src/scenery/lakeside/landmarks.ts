import * as THREE from 'three';
import { GeoBuilder } from '../../utils/geo';
import { Rng } from '../../utils/rng';
import { addFlagString } from '../props';
import { ISLAND, PAGODA, heightAt, lakeDist } from './layout';

/**
 * Real places, from the reference photos:
 *  - Tal Barahi: a small island that is mostly a clump of big trees, a low white wall
 *    at the waterline, a two-tier pagoda with grey roofs and a gold finial, a little jetty.
 *  - The World Peace Pagoda: a white stupa on top of the Rani Ban ridge.
 *  - The small red shikhara on the far shore (left of the classic Machhapuchhre photo).
 */
function lambert() {
  return new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
}

/** A four-sided pagoda roof: a square pyramid with a slight flare. */
function roofTier(g: GeoBuilder, size: number, h: number, y: number, col: string, eave: string) {
  g.add(new THREE.ConeGeometry(size * 0.72, h, 4, 1), col, new THREE.Matrix4().makeRotationY(Math.PI / 4).setPosition(0, y + h / 2, 0));
  // thin eave board under the roof edge
  g.box(size * 1.0, 0.18, size * 1.0, 0, y + 0.05, 0, eave);
}

export function buildTaalBarahi(rng: Rng): THREE.Group {
  const grp = new THREE.Group();
  grp.position.set(ISLAND.x, 0, ISLAND.z);
  const g = new GeoBuilder();
  const R = ISLAND.r;
  const WHITE = '#ebe7dc';
  // island plinth rising from the water, paved top, low white wall around the edge
  g.cyl(R, R + 0.6, 1.6, 28, 0, 0.2, 0, WHITE);
  g.cyl(R - 0.3, R - 0.3, 0.12, 28, 0, 1.04, 0, '#a9a594');
  for (let k = 0; k < 28; k++) {
    const a = (k / 28) * Math.PI * 2;
    const chord = 2 * (R - 0.15) * Math.sin(Math.PI / 28) + 0.06;
    // gap in the wall facing the Lakeside shore (east) for the jetty steps
    if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.14) continue;
    g.box(0.35, 0.75, chord, Math.cos(a) * (R - 0.15), 1.4, Math.sin(a) * (R - 0.15), WHITE, 0, -a, 0);
  }
  // the temple, set a little west of centre so the trees frame it
  const tx = -2;
  const tz = 1;
  const t = new GeoBuilder();
  t.box(9.5, 0.55, 9.5, 0, 0.27, 0, '#9e9a8c'); // stone base
  t.box(8, 0.55, 8, 0, 0.82, 0, '#8f4a33'); // brick plinth
  t.box(5.2, 3.0, 5.2, 0, 2.6, 0, '#efe9dc'); // whitewashed walls
  for (const s of [-1, 1]) {
    t.box(5.4, 0.25, 0.3, 0, 1.25, s * 2.62, '#5e3420'); // carved wooden bands
    t.box(0.3, 0.25, 5.4, s * 2.62, 1.25, 0, '#5e3420');
    t.box(5.4, 0.25, 0.3, 0, 3.95, s * 2.62, '#5e3420');
    t.box(0.3, 0.25, 5.4, s * 2.62, 3.95, 0, '#5e3420');
  }
  t.box(0.16, 1.9, 1.5, 2.62, 1.95, 0, '#7a2a1c'); // red door facing the shore
  // struts under the eaves
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
    t.box(0.18, 1.4, 0.18, Math.cos(a) * 2.9, 3.7, Math.sin(a) * 2.9, '#6b3a22', Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
  }
  roofTier(t, 7.6, 2.0, 4.1, '#7c8087', '#5e3420');
  t.box(3.4, 1.9, 3.4, 0, 6.9, 0, '#efe9dc'); // upper tier
  t.box(3.6, 0.22, 0.25, 0, 6.2, 1.72, '#5e3420');
  t.box(3.6, 0.22, 0.25, 0, 6.2, -1.72, '#5e3420');
  roofTier(t, 5.4, 2.1, 7.85, '#7c8087', '#5e3420');
  // gajur: the gold pinnacle
  t.cyl(0.32, 0.45, 0.5, 8, 0, 10.15, 0, '#d6a52a');
  t.cone(0.3, 1.2, 8, 0, 11.0, 0, '#e0b23a');
  t.ico(0.22, 0, 0, 11.7, 0, '#f0c64a');
  // its own mesh: GeoBuilder.add() would repaint a merged model in one colour
  const temple = new THREE.Mesh(t.build(), lambert());
  temple.position.set(tx, 1.1, tz);
  temple.scale.setScalar(1.25);
  temple.castShadow = temple.receiveShadow = true;
  grp.add(temple);

  // the big trees that hide most of the island (left and behind the temple, a few in front)
  const greens = ['#2c5a2a', '#3a6b31', '#467a37', '#33622c'];
  for (let k = 0; k < 16; k++) {
    const a = rng.range(0, Math.PI * 2);
    if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.9) continue; // keep the front (facing Lakeside) open
    const r = rng.range(8, R - 3);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (Math.hypot(x - tx, z - tz) < 6) continue;
    const h = rng.range(3, 4.5);
    g.cyl(0.35, 0.55, h, 6, x, 1.1 + h / 2, z, '#5b4330');
    const cr = rng.range(3.6, 5.4);
    g.ico(cr, 1, x, 1.1 + h + cr * 0.55, z, rng.pick(greens), 1.15, 0.8, 1.15);
    g.ico(cr * 0.7, 0, x + rng.range(-2, 2), 1.1 + h + cr * 1.05, z + rng.range(-2, 2), rng.pick(greens));
  }
  // jetty toward the Lakeside shore with a small tin-roofed shed (right of the photo)
  g.box(11, 0.25, 2.6, R + 5, 0.55, 0, '#7a5a3a');
  for (let k = 0; k < 4; k++) for (const s of [-1, 1]) g.cyl(0.12, 0.12, 1.4, 5, R + 1 + k * 3.2, 0, s * 1.2, '#4f3a28');
  g.box(4, 2.2, 3, R - 1, 2.2, 7, '#e2ddd0');
  g.box(4.6, 0.2, 3.6, R - 1, 3.4, 7, '#8a2f24', 0, 0, 0.12);
  const mesh = new THREE.Mesh(g.build(), lambert());
  mesh.castShadow = mesh.receiveShadow = true;
  grp.add(mesh);
  // prayer flags from the pinnacle down to the trees
  const top = new THREE.Vector3(tx, 12.2, tz);
  for (const [x, z] of [
    [12, 6],
    [-9, -11],
    [-11, 9],
  ])
    addFlagString(grp, top, new THREE.Vector3(x, 7.5, z), 1.2, 0.6);
  return grp;
}

/** Highest ground along the ridge near the Pagoda's spot. */
function ridgeTop(x: number, z0: number, z1: number): { z: number; y: number } {
  let best = { z: z0, y: -1e9 };
  for (let z = z0; z <= z1; z += 5) {
    const y = heightAt(x, z);
    if (y > best.y) best = { z, y };
  }
  return best;
}

export function buildPeacePagoda(): THREE.Group {
  const top = ridgeTop(PAGODA.x, PAGODA.z - 120, PAGODA.z + 120);
  const grp = new THREE.Group();
  grp.position.set(PAGODA.x, top.y - 1, top.z);
  grp.scale.setScalar(1.6); // a touch larger than life so it reads from across the lake
  const g = new GeoBuilder();
  const W = '#f7f6f1';
  g.cyl(16, 17, 3, 24, 0, 1.5, 0, '#d9d4c7'); // terrace
  g.cyl(12.5, 13, 3.2, 24, 0, 4.6, 0, W);
  g.cyl(10, 10.5, 2.4, 24, 0, 7.4, 0, W);
  g.add(new THREE.SphereGeometry(8.4, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), W, new THREE.Matrix4().makeTranslation(0, 8.6, 0));
  g.box(3.2, 1.6, 3.2, 0, 17.6, 0, W); // harmika
  g.cone(1.4, 6.5, 10, 0, 21.6, 0, '#d9b04a'); // gold spire
  g.ico(0.6, 0, 0, 25.2, 0, '#f0c64a');
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2;
    g.box(2.6, 3.2, 1.2, Math.cos(a) * 9.6, 11, Math.sin(a) * 9.6, '#d6a52a', 0, -a + Math.PI / 2, 0); // golden Buddha niches
  }
  const mesh = new THREE.Mesh(g.build(), lambert());
  mesh.castShadow = true;
  grp.add(mesh);
  return grp;
}

export function buildShikhara(): THREE.Group {
  // stand it just back from the north shore, as in the classic photo
  const x = -60;
  let z = -470;
  while (lakeDist(x, z) < 12 && z > -900) z -= 4;
  const grp = new THREE.Group();
  grp.position.set(x, heightAt(x, z) - 0.2, z);
  const g = new GeoBuilder();
  g.box(6, 0.8, 6, 0, 0.4, 0, '#d8d2c2');
  g.box(4, 2.6, 4, 0, 2.1, 0, '#c4552f');
  g.add(new THREE.ConeGeometry(2.7, 8, 4, 3), '#c9502c', new THREE.Matrix4().makeRotationY(Math.PI / 4).setPosition(0, 7.4, 0));
  g.cyl(0.25, 0.4, 0.6, 6, 0, 11.6, 0, '#d6a52a');
  g.cone(0.2, 0.9, 6, 0, 12.3, 0, '#e0b23a');
  const mesh = new THREE.Mesh(g.build(), lambert());
  mesh.castShadow = true;
  grp.add(mesh);
  return grp;
}
