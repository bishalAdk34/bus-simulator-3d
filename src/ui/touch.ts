import type { Input } from '../game/input';

/**
 * On-screen touch controls with true multi-touch (steer + gas at the same time).
 * Every control tracks its own pointer ids via pointer capture.
 */
export class TouchControls {
  root: HTMLDivElement;
  private wheelAngle = 0;
  private wheelSvg!: SVGGElement;
  private mode: 'buttons' | 'wheel' = 'buttons';
  private leftDown = false;
  private rightDown = false;

  constructor(private input: Input) {
    const r = document.createElement('div');
    r.id = 'touch';
    r.innerHTML = `
      <div class="tc steer" id="t-left">◀</div>
      <div class="tc steer" id="t-right">▶</div>
      <div class="tc" id="t-wheel">
        <svg viewBox="0 0 200 200"><g id="t-wheel-g">
          <circle cx="100" cy="100" r="86" fill="rgba(20,18,30,0.35)" stroke="rgba(255,255,255,0.75)" stroke-width="16"/>
          <circle cx="100" cy="100" r="86" fill="none" stroke="rgba(30,30,30,0.6)" stroke-width="6"/>
          <rect x="22" y="94" width="156" height="12" rx="6" fill="rgba(255,255,255,0.75)"/>
          <rect x="94" y="100" width="12" height="78" rx="6" fill="rgba(255,255,255,0.75)"/>
          <circle cx="100" cy="100" r="20" fill="#d62839" stroke="#fff" stroke-width="3"/>
          <rect x="94" y="8" width="12" height="18" rx="3" fill="#ffc93c"/>
        </g></svg>
      </div>
      <div class="tc" id="t-brake">BRAKE</div>
      <div class="tc" id="t-gas">GAS</div>
      <div class="tc" id="t-hb">HANDBRAKE</div>
      <div class="tc small" id="t-horn">📯</div>
      <div class="tc small" id="t-doors">🚪</div>
      <div class="tc small" id="t-key">🔑</div>
      <div class="tc gear" id="t-gup">▲</div>
      <div class="tc gear" id="t-gdn">▼</div>
    `;
    document.body.appendChild(r);
    this.root = r;
    this.wheelSvg = r.querySelector('#t-wheel-g') as SVGGElement;
    // block page gestures
    for (const ev of ['touchstart', 'touchmove', 'gesturestart'] as const) {
      r.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
    }
    this.hold('t-left', (on) => {
      this.leftDown = on;
      this.syncButtons();
    });
    this.hold('t-right', (on) => {
      this.rightDown = on;
      this.syncButtons();
    });
    this.hold('t-gas', (on) => (input.touch.throttle = on ? 1 : 0));
    this.hold('t-brake', (on) => (input.touch.brake = on ? 1 : 0));
    this.hold('t-hb', (on) => (input.touch.handbrake = on));
    this.hold('t-horn', (on) => {
      input.touch.horn = on;
      if (on) input.fire('horn');
    });
    this.hold('t-doors', (on) => on && input.fire('doors'));
    this.hold('t-key', (on) => on && input.fire('ignition'));
    this.hold('t-gup', (on) => on && input.fire('gearUp'));
    this.hold('t-gdn', (on) => on && input.fire('gearDown'));
    this.setupWheel();
    this.setMode('buttons');
  }

  private syncButtons() {
    if (this.mode !== 'buttons') return;
    this.input.touch.steer = (this.rightDown ? 1 : 0) - (this.leftDown ? 1 : 0);
  }

  private hold(id: string, cb: (on: boolean) => void) {
    const el = this.root.querySelector('#' + id) as HTMLElement;
    const ids = new Set<number>();
    const set = () => {
      el.classList.toggle('on', ids.size > 0);
      cb(ids.size > 0);
    };
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      ids.add(e.pointerId);
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      set();
    });
    const up = (e: PointerEvent) => {
      if (!ids.delete(e.pointerId)) return;
      set();
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
  }

  private setupWheel() {
    const el = this.root.querySelector('#t-wheel') as HTMLElement;
    let active = -1;
    let startAng = 0;
    let startWheel = 0;
    const angOf = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2));
    };
    el.addEventListener('pointerdown', (e) => {
      if (active !== -1) return;
      e.preventDefault();
      active = e.pointerId;
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      startAng = angOf(e);
      startWheel = this.wheelAngle;
    });
    el.addEventListener('pointermove', (e) => {
      if (e.pointerId !== active) return;
      let d = angOf(e) - startAng;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      this.wheelAngle = Math.max(-2.1, Math.min(2.1, startWheel + d));
      startWheel = this.wheelAngle;
      startAng = angOf(e);
      this.applyWheel();
    });
    const up = (e: PointerEvent) => {
      if (e.pointerId !== active) return;
      active = -1;
      // spring back to centre
      const back = () => {
        if (active !== -1) return;
        this.wheelAngle *= 0.75;
        if (Math.abs(this.wheelAngle) < 0.02) this.wheelAngle = 0;
        this.applyWheel();
        if (this.wheelAngle !== 0) requestAnimationFrame(back);
      };
      back();
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
  }

  private applyWheel() {
    this.wheelSvg.setAttribute('transform', `rotate(${((this.wheelAngle * 180) / Math.PI).toFixed(1)} 100 100)`);
    if (this.mode === 'wheel') {
      const s = this.wheelAngle / 2.1;
      this.input.touch.steer = Math.sign(s) * Math.pow(Math.abs(s), 1.2);
    }
  }

  setMode(m: 'buttons' | 'wheel') {
    this.mode = m;
    const q = (id: string) => this.root.querySelector('#' + id) as HTMLElement;
    q('t-left').classList.toggle('hidden', m !== 'buttons');
    q('t-right').classList.toggle('hidden', m !== 'buttons');
    q('t-wheel').classList.toggle('hidden', m !== 'wheel');
    this.input.touch.steer = 0;
    this.wheelAngle = 0;
    this.applyWheel();
  }

  /** Gear buttons only show with the manual box (the HUD gearbox toggles the mode). */
  setManual(m: boolean) {
    for (const id of ['t-gup', 't-gdn']) (this.root.querySelector('#' + id) as HTMLElement).classList.toggle('hidden', !m);
  }

  setVisible(v: boolean) {
    this.root.classList.toggle('hidden', !v);
    if (!v) {
      Object.assign(this.input.touch, { steer: 0, throttle: 0, brake: 0, handbrake: false, horn: false });
      this.root.querySelectorAll('.on').forEach((e) => e.classList.remove('on'));
    }
  }
}
