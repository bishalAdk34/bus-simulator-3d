import * as THREE from 'three';
import { CONFIG } from '../game/config';
import type { RoadPath } from '../road/RoadPath';
import { buildRoadGeometry, roadMaterial } from '../road/roadMesh';
import { buildFarTerrain, buildNearTerrain, buildRiver } from './terrain';
import { waterTexture } from './textures';
import { activeMap } from '../game/maps';
import { addGroundDetail } from './groundDetail';
import { obstacles } from '../game/obstacles';

export interface Chunk {
  index: number;
  i0: number;
  i1: number;
  center: THREE.Vector3;
  radius: number;
  near: THREE.Group; // road, near terrain, scenery
  far: THREE.Group; // far terrain, river
  built: boolean;
  /** GPU resources this chunk holds a reference to (for disposal) */
  res?: Set<Disposable>;
}

type Disposable = THREE.BufferGeometry | THREE.Material | THREE.Texture;

/** Something that adds scenery objects to a chunk (trees, villages, props...). */
export type ChunkDecorator = (path: RoadPath, chunk: Chunk) => void;

/**
 * Chunked world. Every chunk covers CONFIG.road.chunkLength metres of road and
 * is built lazily (a couple per frame) once it comes within draw distance.
 * Chunks just outside the draw distance are hidden; chunks far away are
 * destroyed (geometry, materials and textures freed, reference counted so
 * shared resources survive) so long routes don't run out of memory.
 */
export class World {
  chunks: Chunk[] = [];
  group = new THREE.Group();
  decorators: ChunkDecorator[] = [];
  terrainMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  // The far layer runs under the near ribbon where they overlap; on flat maps the
  // two are under a metre apart and z-fight at distance. Push the far layer back in depth.
  farMat = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 8 });
  riverMat: THREE.MeshLambertMaterial;
  drawDistance = 650;
  treeDensity = 1;
  shadows = true;
  private waterTex: THREE.Texture;
  private refs = new Map<Disposable, number>();

  constructor(private path: RoadPath, scene: THREE.Scene) {
    scene.add(this.group);
    obstacles.clearAll();
    addGroundDetail(this.terrainMat, 1);
    addGroundDetail(this.farMat, 0.8, true);
    this.waterTex = waterTexture().clone();
    this.waterTex.needsUpdate = true;
    this.waterTex.repeat.set(1, 1);
    this.riverMat = new THREE.MeshLambertMaterial({ map: this.waterTex, color: activeMap().valley.water });
    this.riverMat.userData.rough = 0.22; // realistic look: wet, reflects the sky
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
        obstacles.clearChunk(c.index);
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
    for (const d of this.decorators)
      list.push(() => {
        obstacles.current = c.index; // houses / trees register as solid while placed
        try {
          d(p, c);
        } finally {
          obstacles.current = -1;
        }
      });
    list.push(() => {
      this.applyQualityToChunk(c);
      this.retain(c);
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

  /** Collect and reference-count every geometry / material / texture in a chunk. */
  private retain(c: Chunk) {
    const res = new Set<Disposable>();
    const visit = (o: THREE.Object3D) => {
      const m = o as THREE.Mesh;
      if (m.geometry) res.add(m.geometry);
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (mat) {
        for (const x of Array.isArray(mat) ? mat : [mat]) {
          res.add(x);
          for (const v of Object.values(x)) if (v && (v as THREE.Texture).isTexture) res.add(v as THREE.Texture);
        }
      }
    };
    c.near.traverse(visit);
    c.far.traverse(visit);
    for (const r of res) this.refs.set(r, (this.refs.get(r) ?? 0) + 1);
    c.res = res;
  }

  /** Destroy a built chunk; it is rebuilt from scratch if the bus comes back. */
  private release(c: Chunk) {
    for (const g of [c.near, c.far]) {
      for (const ch of [...g.children]) g.remove(ch);
      g.visible = false;
    }
    for (const r of c.res ?? []) {
      const n = (this.refs.get(r) ?? 1) - 1;
      if (n <= 0) {
        this.refs.delete(r);
        // never free the world's own shared materials / river texture
        if (r !== this.terrainMat && r !== this.farMat && r !== this.riverMat && r !== this.waterTex) r.dispose();
      } else this.refs.set(r, n);
    }
    c.res = undefined;
    c.built = false;
    obstacles.clearChunk(c.index);
  }

  update(dt: number, camPos: THREE.Vector3, busS: number) {
    this.waterTex.offset.y -= dt * 0.05; // river ~1.5 m/s (texture repeats every 30 m)
    let best: Chunk | null = null;
    let bestScore = Infinity;
    const keep = this.drawDistance * 2.3;
    const want = this.drawDistance * 1.8;
    for (const c of this.chunks) {
      const d = c.center.distanceTo(camPos) - c.radius;
      if (c.built) {
        if (d > keep) {
          this.release(c);
          continue;
        }
        c.near.visible = d < this.drawDistance;
        c.far.visible = d < this.drawDistance * 1.7;
      } else if ((!this.queue || this.queue.chunk !== c) && d < want) {
        // build what is in range, nearest (and ahead of the bus) first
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
    obstacles.density = treeDensity;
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
