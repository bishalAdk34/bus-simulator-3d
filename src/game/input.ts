import type { DriveInput } from '../bus/Bus';

export type Action = 'horn' | 'camera' | 'doors' | 'pause';

/**
 * Unified input: keyboard + on-screen touch controls write into the same state.
 * Touch UI (src/ui/touch.ts) sets `touch.*` directly and calls `fire()`.
 */
export class Input {
  private keys = new Set<string>();
  private steerAxis = 0;
  private actions: Action[] = [];
  touch = { steer: 0, throttle: 0, brake: 0, handbrake: false, horn: false, active: false };
  enabled = true;

  constructor() {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) {
        if (this.isGameKey(e.code)) e.preventDefault();
        return;
      }
      this.keys.add(e.code);
      switch (e.code) {
        case 'KeyH':
          this.fire('horn');
          break;
        case 'KeyC':
          this.fire('camera');
          break;
        case 'KeyE':
          this.fire('doors');
          break;
        case 'KeyP':
        case 'Escape':
          this.fire('pause');
          break;
      }
      if (this.isGameKey(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  private isGameKey(code: string) {
    return ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code);
  }

  fire(a: Action) {
    this.actions.push(a);
  }

  consume(): Action[] {
    const a = this.actions;
    this.actions = [];
    return a;
  }

  get hornHeld(): boolean {
    return this.keys.has('KeyH') || this.touch.horn;
  }

  drive(dt: number): DriveInput {
    const k = this.keys;
    const up = k.has('KeyW') || k.has('ArrowUp');
    const down = k.has('KeyS') || k.has('ArrowDown');
    const left = k.has('KeyA') || k.has('ArrowLeft');
    const right = k.has('KeyD') || k.has('ArrowRight');
    const target = (right ? 1 : 0) - (left ? 1 : 0);
    // smooth keyboard steering so taps are gentle and holds build up
    const rate = target === 0 ? 4 : Math.sign(target) !== Math.sign(this.steerAxis) ? 5 : 2.2;
    const diff = target - this.steerAxis;
    this.steerAxis += Math.sign(diff) * Math.min(Math.abs(diff), rate * dt);
    const steer = Math.abs(this.touch.steer) > 0.001 ? this.touch.steer : this.steerAxis;
    if (!this.enabled) return { throttle: 0, brake: 0, steer: 0, handbrake: false };
    return {
      throttle: Math.max(up ? 1 : 0, this.touch.throttle),
      brake: Math.max(down ? 1 : 0, this.touch.brake),
      steer,
      handbrake: k.has('Space') || this.touch.handbrake,
    };
  }
}
