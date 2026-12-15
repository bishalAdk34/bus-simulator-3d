import type { DriveInput } from '../bus/Bus';

export type Action = 'horn' | 'camera' | 'doors' | 'pause' | 'radio' | 'skipBreak' | 'gearUp' | 'gearDown' | 'gearMode' | 'gearR' | 'gearN' | 'gear1' | 'gear2' | 'gear3' | 'gear4' | 'gear5' | 'look' | 'autopilot' | 'overload' | 'ignition' | 'controls' | 'markers' | 'tea' | 'refuel' | 'repair';

/**
 * Unified input: keyboard + on-screen touch controls write into the same state.
 * Touch UI (src/ui/touch.ts) sets `touch.*` directly and calls `fire()`.
 */
export class Input {
  private keys = new Set<string>();
  private steerAxis = 0;
  private throttleAxis = 0;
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
        case 'KeyG':
          this.fire('radio');
          break;
        case 'KeyF':
          this.fire('skipBreak');
          break;
        case 'KeyX':
          this.fire('gearUp');
          break;
        case 'KeyZ':
          this.fire('gearDown');
          break;
        case 'KeyV':
          this.fire('look');
          break;
        case 'KeyO':
          this.fire('overload');
          break;
        case 'KeyI':
          this.fire('autopilot');
          break;
        case 'KeyM':
          this.fire('gearMode');
          break;
        case 'KeyR':
          this.fire('gearR');
          break;
        case 'KeyL':
          this.fire('markers');
          break;
        case 'KeyT':
          this.fire('tea');
          break;
        case 'KeyY':
          this.fire('refuel');
          break;
        case 'KeyU':
          this.fire('repair');
          break;
        case 'KeyK':
          this.fire('ignition');
          break;
        case 'KeyN':
          this.fire('gearN');
          break;
        case 'Slash': // ? : full controls list
        case 'F1':
          this.fire('controls');
          e.preventDefault();
          break;
        case 'Digit1':
        case 'Digit2':
        case 'Digit3':
        case 'Digit4':
        case 'Digit5':
          this.fire(('gear' + e.code.slice(5)) as Action);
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
    // keyboard gas builds up over ~0.4 s (taps = gentle); hold Shift to cap it at half throttle
    const gentle = k.has('ShiftLeft') || k.has('ShiftRight');
    const tTarget = up ? (gentle ? 0.5 : 1) : 0;
    const tRate = tTarget > this.throttleAxis ? 2.5 : 6;
    const td = tTarget - this.throttleAxis;
    this.throttleAxis += Math.sign(td) * Math.min(Math.abs(td), tRate * dt);
    if (!this.enabled) return { throttle: 0, brake: 0, steer: 0, handbrake: false };
    return {
      throttle: Math.max(this.throttleAxis, this.touch.throttle),
      brake: Math.max(down ? 1 : 0, this.touch.brake),
      steer,
      handbrake: k.has('Space') || this.touch.handbrake,
    };
  }
}
