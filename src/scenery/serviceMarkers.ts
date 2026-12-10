import * as THREE from 'three';
import type { RoadPath } from '../road/RoadPath';
import { CONFIG } from '../game/config';
import { foodLabel, SERVICE_SPOTS, serviceStops } from '../game/services';
import { nearHeight } from './terrain';

/**
 * Floating yellow map pins over the roadside services (chai / khaja / khana
 * hotels, petrol pumps with a mechanic), so the driver can see them coming.
 * Pins draw over the terrain (no depth test) and keep a readable size far away.
 * Each pin is a sprite drawn on a canvas; its distance line is redrawn only
 * when the rounded distance changes.
 */
interface Pin {
  s: number; // arc length of the building it marks
  sprite: THREE.Sprite;
  canvas: HTMLCanvasElement;
  tex: THREE.CanvasTexture;
  icon: string;
  ne: string;
  en: string;
  baseY: number;
  phase: number;
  shown: string; // distance text currently drawn
}

const W = 256;
const H = 232;
const YELLOW = '#ffd21f';

export class ServiceMarkers {
  readonly group = new THREE.Group();
  private pins: Pin[] = [];
  private t = 0;
  enabled = true;

  constructor(path: RoadPath, scene: THREE.Scene) {
    this.group.name = 'service-markers';
    const M = CONFIG.markers;
    const out = { x: 0, z: 0 };
    const at = (s: number, side: 1 | -1, e: number) => {
      const i = path.idx(s);
      const d = side * (path.width[i] * 0.5 + e);
      const y = nearHeight(path, i, d, out);
      return new THREE.Vector3(out.x, y + M.height, out.z);
    };
    for (const sv of serviceStops(path)) {
      const f = foodLabel(sv.food);
      const foodS = sv.stop.s + (sv.stop.break ? SERVICE_SPOTS.hotelRow : SERVICE_SPOTS.teaShop);
      this.add(foodS, at(foodS, 1, 6), f.icon, f.ne, f.en);
      if (sv.fuel) {
        const ps = sv.stop.s + SERVICE_SPOTS.pump;
        this.add(ps, at(ps, -1, 8), sv.mechanic ? '⛽🔧' : '⛽', 'पेट्रोल पम्प', sv.mechanic ? 'Petrol + Mechanic' : 'Petrol');
      }
    }
    scene.add(this.group);
  }

  private add(s: number, pos: THREE.Vector3, icon: string, ne: string, en: string) {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    // drawn over the terrain like a waypoint, so a hotel or pump round the next spur still shows
    const mat = new THREE.SpriteMaterial({ map: tex, fog: false, transparent: true, depthWrite: false, depthTest: false, toneMapped: false });
    const sprite = new THREE.Sprite(mat);
    sprite.center.set(0.5, 0); // anchor at the pin's tip
    sprite.position.copy(pos);
    sprite.renderOrder = 50;
    sprite.visible = false;
    this.group.add(sprite);
    const pin: Pin = { s, sprite, canvas, tex, icon, ne, en, baseY: pos.y, phase: s * 0.013, shown: '' };
    this.draw(pin, '');
    this.pins.push(pin);
  }

  private draw(p: Pin, dist: string) {
    const g = p.canvas.getContext('2d')!;
    g.clearRect(0, 0, W, H);
    const bw = 240;
    const bh = 182;
    const x0 = (W - bw) / 2;
    // board + tail pointing down at the building
    g.beginPath();
    g.roundRect(x0, 4, bw, bh, 22);
    g.moveTo(W / 2 - 18, bh + 2);
    g.lineTo(W / 2, H - 4);
    g.lineTo(W / 2 + 18, bh + 2);
    g.closePath();
    g.fillStyle = YELLOW;
    g.strokeStyle = '#1a1408';
    g.lineWidth = 6;
    g.fill();
    g.stroke();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const font = '"Nirmala UI","Noto Sans Devanagari","Mangal",system-ui,sans-serif';
    g.font = `50px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",${font}`;
    g.fillStyle = '#1a1408';
    g.fillText(p.icon, W / 2, 38, bw - 20);
    g.font = `bold 30px ${font}`;
    g.fillText(p.ne, W / 2, 84, bw - 16);
    g.font = `bold 26px system-ui,sans-serif`;
    g.fillText(p.en, W / 2, 118, bw - 16);
    if (dist) {
      g.font = `bold 30px system-ui,sans-serif`;
      g.fillStyle = '#7a1d14';
      g.fillText(dist, W / 2, 156, bw - 16);
    }
    p.tex.needsUpdate = true;
    p.shown = dist;
  }

  update(dt: number, busS: number, camera: THREE.Camera, active: boolean) {
    this.t += dt;
    const M = CONFIG.markers;
    const on = active && this.enabled;
    for (const p of this.pins) {
      const ahead = p.s - busS;
      const vis = on && ahead < M.range && ahead > -M.behind;
      p.sprite.visible = vis;
      if (!vis) continue;
      const dist = Math.max(0, ahead);
      const txt = dist >= 1000 ? `${(dist / 1000).toFixed(1)} km` : dist > 25 ? `${Math.round(dist / 10) * 10} m` : '';
      if (txt !== p.shown) this.draw(p, txt);
      p.sprite.position.y = p.baseY + Math.sin(this.t * 2 + p.phase) * 0.35;
      // world size grows with distance so far pins keep a readable size on screen
      const camD = camera.position.distanceTo(p.sprite.position);
      const k = Math.max(1, camD / M.fullSizeAt);
      const w = M.size * Math.min(k, M.maxGrow);
      p.sprite.scale.set(w, (w * H) / W, 1);
      // fade out right beside the building, and just after passing it
      const near = Math.abs(ahead);
      const mat = p.sprite.material as THREE.SpriteMaterial;
      mat.opacity = Math.min(1, Math.max(0.15, (near - 8) / 30)) * (ahead < 0 ? Math.max(0, 1 + ahead / M.behind) : 1);
    }
  }

  dispose() {
    for (const p of this.pins) {
      p.tex.dispose();
      (p.sprite.material as THREE.SpriteMaterial).dispose();
    }
    this.group.removeFromParent();
    this.pins = [];
  }
}
