import type * as THREE from 'three';

/** Tiny FPS / draw-call counter (dev mode or Settings → FPS counter). */
export class FpsMeter {
  private el: HTMLDivElement;
  private frames = 0;
  private t = 0;
  private last = performance.now();
  fps = 60;

  constructor() {
    this.el = document.createElement('div');
    this.el.id = 'fps';
    document.body.appendChild(this.el);
  }

  setVisible(v: boolean) {
    this.el.classList.toggle('hidden', !v);
  }

  update(_dt: number, renderer: THREE.WebGLRenderer) {
    const now = performance.now();
    this.frames++;
    this.t += (now - this.last) / 1000; // real time, not the clamped game dt
    this.last = now;
    if (this.t >= 0.5) {
      this.fps = this.frames / this.t;
      const i = renderer.info.render;
      this.el.textContent = `${this.fps.toFixed(0)} fps · ${i.calls} calls · ${(i.triangles / 1000).toFixed(0)}k tris · pr ${renderer.getPixelRatio().toFixed(2)}`;
      this.frames = 0;
      this.t = 0;
    }
  }
}
