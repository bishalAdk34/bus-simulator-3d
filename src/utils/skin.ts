import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Turn a hierarchy of pivot groups + rigid part meshes (a person, an animal)
 * into ONE skinned mesh per detail level: every group becomes a bone, every
 * part is welded to its parent bone (weight 1). Animation code keeps rotating
 * the same joints, now bones, and the whole figure is a single draw call
 * (plus one in the shadow pass) instead of one per limb.
 *
 * `levels` are structurally identical builds at falling detail; they share one
 * skeleton and are switched by distance with THREE.LOD. Past `hideDist` the
 * figure isn't drawn at all.
 */
export interface Skinned {
  object: THREE.Group;
  boneOf: Map<THREE.Object3D, THREE.Bone>;
}

export function rigidSkin(levels: THREE.Object3D[], material: THREE.Material, dists: number[], hideDist: number | null, shadowLevels = 1): Skinned {
  const collect = (root: THREE.Object3D) => {
    root.updateMatrixWorld(true);
    const groups: THREE.Object3D[] = [];
    const meshes: THREE.Mesh[] = [];
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
      else groups.push(o);
    });
    return { groups, meshes };
  };
  const first = collect(levels[0]);
  const bones = first.groups.map((g) => {
    const b = new THREE.Bone();
    b.position.copy(g.position);
    b.quaternion.copy(g.quaternion);
    b.scale.copy(g.scale);
    return b;
  });
  first.groups.forEach((g, i) => {
    if (i > 0) bones[first.groups.indexOf(g.parent!)].add(bones[i]);
  });
  const boneOf = new Map<THREE.Object3D, THREE.Bone>();
  first.groups.forEach((g, i) => boneOf.set(g, bones[i]));

  const holder = new THREE.Group();
  holder.add(bones[0]);
  holder.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  const lod = new THREE.LOD();
  holder.add(lod);
  levels.forEach((root, li) => {
    const { groups, meshes } = li === 0 ? first : collect(root);
    const parts: THREE.BufferGeometry[] = [];
    for (const m of meshes) {
      const bi = groups.indexOf(m.parent!);
      const g = m.geometry.clone();
      for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') g.deleteAttribute(k);
      if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
      g.applyMatrix4(m.matrixWorld);
      const n = g.attributes.position.count;
      const si = new Uint16Array(n * 4);
      const sw = new Float32Array(n * 4);
      for (let v = 0; v < n; v++) {
        si[v * 4] = Math.max(0, bi);
        sw[v * 4] = 1;
      }
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
      g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
      parts.push(g);
      m.geometry.dispose();
    }
    const geo = mergeGeometries(parts, false)!;
    parts.forEach((p) => p.dispose());
    geo.computeBoundingSphere();
    // limbs swing a bit outside the rest pose: pad the bounds so they never pop out of view
    geo.boundingSphere!.radius *= 1.25;
    const sm = new THREE.SkinnedMesh(geo, material);
    sm.castShadow = li < shadowLevels;
    sm.receiveShadow = li === 0;
    lod.addLevel(sm, dists[li] ?? 0);
    lod.updateMatrixWorld(true);
    sm.bind(skeleton, sm.matrixWorld);
    sm.boundingSphere = geo.boundingSphere!.clone(); // rest pose + padding (skip per-frame skinned bounds)
  });
  if (hideDist !== null) lod.addLevel(new THREE.Object3D(), hideDist);
  return { object: holder, boneOf };
}
