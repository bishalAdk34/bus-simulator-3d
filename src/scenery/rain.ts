import * as THREE from 'three';

/**
 * Rain streaks: a box of short line segments that follows the camera and
 * falls (with a little wind). One draw call; positions are updated on the CPU.
 */
const N = 1400;
const BOX = { x: 70, y: 34, z: 70 };

export class RainFx {
  lines: THREE.LineSegments;
  private pos: Float32Array;
  private drops: Float32Array; // local x, y, z per drop
  private mat: THREE.LineBasicMaterial;

  constructor(scene: THREE.Scene) {
    this.pos = new Float32Array(N * 6);
    this.drops = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      this.drops[i * 3] = (Math.random() - 0.5) * BOX.x;
      this.drops[i * 3 + 1] = Math.random() * BOX.y;
      this.drops[i * 3 + 2] = (Math.random() - 0.5) * BOX.z;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.LineBasicMaterial({ color: '#b8c6d4', transparent: true, opacity: 0.45, depthWrite: false });
    this.lines = new THREE.LineSegments(geo, this.mat);
    this.lines.frustumCulled = false;
    this.lines.visible = false;
    this.lines.renderOrder = 5;
    scene.add(this.lines);
  }

  /** amount 0..1 (0 hides it). */
  update(dt: number, cam: THREE.Vector3, amount: number, night: number) {
    this.lines.visible = amount > 0.02;
    if (!this.lines.visible) return;
    const live = Math.floor(N * amount);
    const fall = 24 * dt;
    const wind = 3 * dt;
    const d = this.drops;
    const p = this.pos;
    for (let i = 0; i < N; i++) {
      let y = d[i * 3 + 1] - fall;
      let x = d[i * 3] + wind;
      if (y < 0) y += BOX.y;
      if (x > BOX.x / 2) x -= BOX.x;
      d[i * 3] = x;
      d[i * 3 + 1] = y;
      const j = i * 6;
      if (i >= live) {
        p[j] = p[j + 3] = cam.x;
        p[j + 1] = p[j + 4] = -1e4;
        p[j + 2] = p[j + 5] = cam.z;
        continue;
      }
      const wx = cam.x + x;
      const wy = cam.y - BOX.y * 0.35 + y;
      const wz = cam.z + d[i * 3 + 2];
      p[j] = wx;
      p[j + 1] = wy;
      p[j + 2] = wz;
      p[j + 3] = wx - 0.12;
      p[j + 4] = wy + 0.9;
      p[j + 5] = wz;
    }
    (this.lines.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    this.mat.opacity = 0.45 - 0.25 * night;
  }
}
