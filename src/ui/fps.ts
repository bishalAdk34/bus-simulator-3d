import * as THREE from 'three';

/**
 * FPS / draw-call counter (dev mode or Settings → FPS counter).
 * F3 cycles: off → compact → detailed. Detailed mode adds frame-time spikes,
 * GPU memory and a breakdown of what is in the scene — use it as the baseline
 * before/after adding detail.
 */
type Mode = 'off' | 'compact' | 'detailed';

export class FpsMeter {
  private el: HTMLDivElement;
  private frames = 0;
  private t = 0;
  private last = performance.now();
  private worstMs = 0;
  private mode: Mode = 'off';
  fps = 60;

  constructor() {
    this.el = document.createElement('div');
    this.el.id = 'fps';
    document.body.appendChild(this.el);
    window.addEventListener('keydown', (e) => {
      if (e.code !== 'F3') return;
      e.preventDefault();
      this.setMode(this.mode === 'off' ? 'compact' : this.mode === 'compact' ? 'detailed' : 'off');
    });
  }

  setVisible(v: boolean) {
    // the setting only switches between off and compact; keep detailed if the user picked it
    if (!v) this.setMode('off');
    else if (this.mode === 'off') this.setMode('compact');
  }

  /** Nothing is being drawn (the title video covers the screen): hide the stale reading, restart the count. */
  idle(on: boolean) {
    this.el.style.visibility = on ? 'hidden' : '';
    if (on) {
      this.frames = 0;
      this.t = 0;
      this.worstMs = 0;
      this.last = performance.now();
    }
  }

  private setMode(m: Mode) {
    this.mode = m;
    this.el.classList.toggle('hidden', m === 'off');
  }

  update(_dt: number, renderer: THREE.WebGLRenderer, scene?: THREE.Scene) {
    const now = performance.now();
    const frameMs = now - this.last;
    this.frames++;
    this.t += frameMs / 1000; // real time, not the clamped game dt
    this.last = now;
    if (frameMs > this.worstMs) this.worstMs = frameMs;
    if (this.t < 0.5) return;

    this.fps = this.frames / this.t;
    const avgMs = (this.t * 1000) / this.frames;
    const worst = this.worstMs;
    this.frames = 0;
    this.t = 0;
    this.worstMs = 0;
    if (this.mode === 'off') return;

    const i = renderer.info.render;
    let text = `${this.fps.toFixed(0)} fps · ${i.calls} calls · ${(i.triangles / 1000).toFixed(0)}k tris · pr ${renderer.getPixelRatio().toFixed(2)}`;
    if (this.mode === 'detailed') {
      const mem = renderer.info.memory;
      const progs = renderer.info.programs?.length ?? 0;
      text += `\nframe ${avgMs.toFixed(1)} ms avg · ${worst.toFixed(1)} ms worst`;
      text += `\ngpu: ${mem.geometries} geos · ${mem.textures} tex · ${progs} shaders`;
      text += `\nshadows ${renderer.shadowMap.enabled ? 'on' : 'off'} (calls above include shadow pass)`;
      if (scene) text += '\n' + sceneStats(scene);
    }
    this.el.textContent = text;
  }
}

/** Counts visible meshes in the scene (not frustum-culled — what *could* be drawn). */
function sceneStats(scene: THREE.Scene): string {
  let meshes = 0;
  let inst = 0;
  let instances = 0;
  let casters = 0;
  let lights = 0;
  scene.traverseVisible((o) => {
    if ((o as THREE.InstancedMesh).isInstancedMesh) {
      inst++;
      instances += (o as THREE.InstancedMesh).count;
      if (o.castShadow) casters++;
    } else if ((o as THREE.Mesh).isMesh) {
      meshes++;
      if (o.castShadow) casters++;
    } else if ((o as THREE.Light).isLight) {
      lights++;
    }
  });
  return `scene: ${meshes} meshes · ${inst} instanced (${instances} inst) · ${casters} shadow casters · ${lights} lights`;
}
