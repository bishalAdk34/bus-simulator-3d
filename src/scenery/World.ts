import * as THREE from 'three';
import { CONFIG } from '../game/config';
import type { RoadPath } from '../road/RoadPath';
import { buildRoadGeometry, roadMaterial } from '../road/roadMesh';
import { buildFarTerrain, buildNearTerrain, buildRiver } from './terrain';
import { waterTexture } from './textures';
import { activeMap } from '../game/maps';

export interface Chunk {
  index: number;
  i0: number;
  i1: number;
  center: THREE.Vector3;
  radius: number;
  near: THREE.Group; // road, near terrain, scenery
  far: THREE.Group; // far terrain, river
  built: boolean;
}

/** Something that adds scenery objects to a chunk (trees, villages, props...). */
export type ChunkDecorator = (path: RoadPath, chunk: Chunk) => void;

/**
 * Chunked world. Every chunk covers CONFIG.road.chunkLength metres of road and
 * is built lazily (a couple per frame) once it comes within draw distance.
 * Chunks outside the draw distance are hidden (not destroyed) so nothing
 * rebuilds when driving back and forth.
 */
export class World {
  chunks: Chunk[] = [];
  group = new THREE.Group();
  decorators: ChunkDecorator[] = [];
  terrainMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  farMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  riverMat: THREE.MeshLambertMaterial;
  drawDistance = 650;
  treeDensity = 1;
  shadows = true;
  private waterTex: THREE.Texture;

  constructor(private path: RoadPath, scene: THREE.Scene) {
    scene.add(this.group);
    this.waterTex = waterTexture().clone();
    this.waterTex.needsUpdate = true;
    this.waterTex.repeat.set(1, 1);
    this.riverMat = new THREE.MeshLambertMaterial({ map: this.waterTex, color: activeMap().valley.water });
    const L = CONFIG.road.chunkLength / path.step;
    for (let i0 = 0, k = 0; i0 < path.n - 1; i0 += L, k++) {
      const i1 = Math.min(i0 + L, path.n - 1);
      const mid = Math.floor((i0 + i1) / 2);
      const near = new THREE.Group();
      const far = new THREE.Group();
      near.visible = far.visible = false;
      this.group.add(near, far);
      this.chunks.push({
        index: k,
        i0,
        i1,
        center: new THREE.Vector3(path.px[mid], path.py[mid], path.pz[mid]),
        radius: CONFIG.road.chunkLength * 0.7,
        near,
        far,
        built: false,
      });
    }
  }

  /** Build steps for a chunk, run one at a time so no single frame stalls. */
  private steps(c: Chunk): (() => void)[] {
    const p = this.path;
    const list: (() => void)[] = [
      () => {
        const road = new THREE.Mesh(buildRoadGeometry(p, c.i0, c.i1), roadMaterial());
        road.receiveShadow = true;
        road.name = 'road';
        const near = new THREE.Mesh(buildNearTerrain(p, c.i0, c.i1), this.terrainMat);
        near.receiveShadow = true;
        near.name = 'nearTerrain';
        c.near.add(road, near);
      },
      () => {
        const far = new THREE.Mesh(buildFarTerrain(p, c.i0, c.i1), this.farMat);
        far.name = 'farTerrain';
        const river = new THREE.Mesh(buildRiver(p, c.i0, c.i1), this.riverMat);
        c.far.add(far, river);
      },
    ];
    for (const d of this.decorators) list.push(() => d(p, c));
    list.push(() => {
      this.applyQualityToChunk(c);
      c.built = true;
    });
    return list;
  }

  private build(c: Chunk) {
    for (const st of this.steps(c)) st();
  }

  private queue: { chunk: Chunk; steps: (() => void)[] } | null = null;

  /** Build every chunk within `dist` immediately (used at load). */
  prebuild(focus: THREE.Vector3, dist: number, onProgress?: (f: number) => void) {
    const list = this.chunks.filter((c) => !c.built && c.center.distanceTo(focus) < dist);
    list.forEach((c, k) => {
      this.build(c);
      onProgress?.((k + 1) / list.length);
    });
  }

  /** Async-friendly prebuild that yields to the browser between chunks. */
  async prebuildAsync(focus: THREE.Vector3, dist: number, onProgress?: (f: number) => void) {
    const list = this.chunks
      .filter((c) => !c.built && c.center.distanceTo(focus) < dist && this.queue?.chunk !== c)
      .sort((a, b) => a.center.distanceTo(focus) - b.center.distanceTo(focus));
    for (let k = 0; k < list.length; k++) {
      this.build(list[k]);
      onProgress?.((k + 1) / list.length);
      if (k % 2 === 1) await new Promise((r) => setTimeout(r, 0));
    }
  }

  update(dt: number, camPos: THREE.Vector3, busS: number) {
    this.waterTex.offset.y -= dt * 0.05; // river ~1.5 m/s (texture repeats every 30 m)
    let best: Chunk | null = null;
    let bestScore = Infinity;
    for (const c of this.chunks) {
      const d = c.center.distanceTo(camPos) - c.radius;
      if (c.built) {
        c.near.visible = d < this.drawDistance;
        c.far.visible = d < this.drawDistance * 1.7;
      } else if (!this.queue || this.queue.chunk !== c) {
        // build everything eventually, nearest (and ahead of the bus) first
        const sCenter = this.path.sOf((c.i0 + c.i1) / 2);
        const score = d + (sCenter < busS - 150 ? 2000 : 0);
        if (score < bestScore) {
          bestScore = score;
          best = c;
        }
      }
    }
    // time-sliced building: ~5 ms per frame
    const t0 = performance.now();
    while (performance.now() - t0 < 5) {
      if (!this.queue) {
        if (!best) break;
        this.queue = { chunk: best, steps: this.steps(best) };
        best = null;
      }
      const step = this.queue.steps.shift();
      if (step) step();
      if (!this.queue.steps.length) this.queue = null;
    }
  }

  setQuality(drawDistance: number, treeDensity: number, shadows: boolean) {
    this.drawDistance = drawDistance;
    this.treeDensity = treeDensity;
    this.shadows = shadows;
    for (const c of this.chunks) if (c.built) this.applyQualityToChunk(c);
  }

  private applyQualityToChunk(c: Chunk) {
    c.near.traverse((o) => {
      const im = o as THREE.InstancedMesh;
      if (im.isInstancedMesh && o.userData.fullCount !== undefined) {
        const dens = o.userData.densityScaled ? this.treeDensity : 1;
        im.count = Math.floor(o.userData.fullCount * dens);
      }
      if ((o as THREE.Mesh).isMesh && o.userData.castShadow) o.castShadow = this.shadows;
    });
    c.far.traverse((o) => {
      const im = o as THREE.InstancedMesh;
      if (im.isInstancedMesh && o.userData.fullCount !== undefined) {
        im.count = Math.floor(o.userData.fullCount * this.treeDensity);
      }
    });
  }
}
