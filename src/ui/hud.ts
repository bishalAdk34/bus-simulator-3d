import { foodLabel, type StopServices } from '../game/services';

/** DOM heads-up display. Updated at ~15 Hz from the game loop (cheap). */
export interface HudData {
  kmh: number;
  money: number;
  passengers: number;
  capacity: number;
  health: number;
  comfort: number;
  nextStopName: string;
  nextStopNe: string;
  distToStop: number;
  busS: number; // bus arc length (m), for distances to the services ahead
  progress: number; // 0..1 along route
  stopFractions: number[];
  stopsDone: number;
  doorsOpen: boolean;
  gear: string; // R, N, 1..5
  autoGear: boolean;
  rpm: number; // 0..~1.3 of redline
  clock: string; // "9:40 AM"
  hunger: number; // 0..100
  fuel: number; // 0..1
  brakeTemp: number; // 0..1
  engineTemp: number; // 0.3..1
  overload: boolean; // standing riders allowed
  engine: 'off' | 'cranking' | 'on';
  paxMix: string; // tooltip: who's aboard
}

/** A button for something the driver can do where the bus is parked. */
export interface ServiceItem {
  id: 'tea' | 'refuel' | 'repair';
  key: string;
  icon: string;
  title: string;
  sub: string;
  frac?: number; // progress 0..1 while the job runs
  off?: boolean; // nothing to do
}

export interface BreakHud {
  icon: string;
  title: string; // "चिया विश्राम · Tea break"
  place: string;
  status: string; // "12 min left" / "Getting back on 6/14"
  frac: number; // 0..1 progress
  canSkip: boolean;
}

export const rupees = (n: number) => 'रु ' + Math.round(n).toLocaleString('en-IN');

export class Hud {
  root: HTMLDivElement;
  private el: Record<string, HTMLElement> = {};
  private needle!: SVGLineElement;
  private speedTxt!: SVGTextElement;
  private routeDots: HTMLElement[] = [];
  /** service stops along the route, in order, for the 'next services' chip */
  private services: StopServices[] = [];
  private svcText = '';
  private fillRect!: SVGRectElement;
  private profile: number[] = []; // 0..1 heights (0 = top of strip), evenly spaced along the route
  private acc = 0;
  onCamera?: () => void;
  onPause?: () => void;
  onGearMode?: () => void;
  onRadio?: () => void;
  onSkipBreak?: () => void;
  onAutopilot?: () => void;
  onOverload?: () => void;
  onIgnition?: () => void;
  private ctxKey = '';
  private engineState = '';
  private apText = '';
  /** health shown last frame (-1: none yet), to spot a hit */
  private lastHealth = -1;
  /** warning levels (%) already announced on this run */
  private hpWarned = new Set<number>();
  private hitTimer = 0;

  constructor() {
    const r = document.createElement('div');
    r.id = 'hud';
    r.innerHTML = `
      <div id="hud-left" class="hud-panel">
        <div class="stat health-row" id="h-healthrow" data-tier="good" title="Bus health: crashes, scrapes and driving on a flat tyre damage the bus. At 0% it breaks down and the run ends. A mechanic at the ⛽🔧 stops can patch it up to 70% during a drive; damage carries over between runs until you repair it fully in the garage.">
          <span class="ico">🚌</span>
          <div class="hp">
            <div class="hp-top"><span class="hp-label">Bus</span><span id="h-hstate" class="hp-state">Good</span><span id="h-hpct" class="hp-pct">100%</span></div>
            <div class="bar hp-bar"><i id="h-health"></i></div>
          </div>
          <span id="h-hhit" class="hp-hit"></span>
        </div>
        <div class="stat" title="Money earned on this run from fares"><span class="ico">💰</span><span id="h-money">रु 0</span></div>
        <div class="stat clickable" id="h-paxrow" title="Passengers. Click (or O) to let the conductor pack in standing riders"><span class="ico">👥</span><span id="h-pax">0</span><small id="h-cap">/40</small><small id="h-over"></small></div>
        <div class="stat" title="Time of day on the road"><span class="ico">🕖</span><span id="h-clock">7:00 AM</span></div>
        <div class="stat" title="Hunger: stop at a hotel for tea / khana"><span class="ico">🍛</span><div class="bar"><i id="h-hunger"></i></div></div>
        <div class="stat" title="Fuel: park in the PETROL box at a ⛽ pump and fill up"><span class="ico">⛽</span><div class="bar"><i id="h-fuel"></i></div></div>
        <div class="stat" id="h-brakes-row" title="Brake temperature: use low gears downhill so they don't fade"><span class="ico">🛑</span><div class="bar"><i id="h-brakes"></i></div></div>
        <div class="stat" title="Engine temperature: don't lug a high gear uphill"><span class="ico">🌡</span><div class="bar"><i id="h-engine"></i></div></div>
      </div>
      <div id="hud-top" class="hud-panel">
        <div id="next-stop">Next: <span id="h-stop">—</span><span class="dist" id="h-dist"></span></div>
        <div id="route" title="Elevation profile of the road ahead">
          <svg id="h-prof" viewBox="0 0 100 30" preserveAspectRatio="none">
            <defs>
              <linearGradient id="prof-g" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#ffc93c" stop-opacity="0.95"/><stop offset="1" stop-color="#ff8c2b" stop-opacity="0.35"/></linearGradient>
              <clipPath id="prof-clip"><rect id="h-fill" x="0" y="0" width="0" height="30"/></clipPath>
            </defs>
            <path id="h-prof-bg" d="" fill="rgba(255,255,255,0.13)"/>
            <path id="h-prof-line" d="" fill="none" stroke="rgba(255,255,255,0.45)" stroke-width="1.2" vector-effect="non-scaling-stroke"/>
            <path id="h-prof-done" d="" fill="url(#prof-g)" clip-path="url(#prof-clip)"/>
          </svg>
          <span class="busmark" id="h-busmark">🚌</span>
        </div>
        <div id="h-svc" title="Next chai / khaja stop and next petrol pump with a mechanic (yellow pins on the road: L to hide)"></div>
      </div>
      <div id="hud-right">
        <button class="icon-btn" id="h-ai" title="Autopilot: let the AI drive (I)">🤖</button>
        <button class="icon-btn" id="h-radio" title="Radio (G)">📻</button>
        <button class="icon-btn" id="h-cam" title="Camera (C)">🎥</button>
        <button class="icon-btn" id="h-pause" title="Pause (P)">⏸</button>
      </div>
      <div id="comfort" class="hud-panel">
        <div class="row"><span class="face" id="h-face">😊</span><span>Comfort</span></div>
        <div class="bar" style="margin-top:6px"><i id="h-comfort"></i></div>
      </div>
      <div id="speedo" class="hud-panel">
        <svg viewBox="0 0 150 104">
          <path d="M 18 92 A 60 60 0 1 1 132 92" fill="none" stroke="rgba(255,255,255,0.15)" stroke-width="9" stroke-linecap="round"/>
          <path id="h-arc" d="M 18 92 A 60 60 0 1 1 132 92" fill="none" stroke="url(#sg)" stroke-width="9" stroke-linecap="round" pathLength="100" stroke-dasharray="0 100"/>
          <defs><linearGradient id="sg" x1="0" x2="1"><stop offset="0" stop-color="#3fb56b"/><stop offset="0.6" stop-color="#ffc93c"/><stop offset="1" stop-color="#d62839"/></linearGradient></defs>
          <line id="h-needle" x1="75" y1="70" x2="75" y2="22" stroke="#fff" stroke-width="3" stroke-linecap="round"/>
          <circle cx="75" cy="70" r="5" fill="#fff"/>
          <text id="h-kmh" x="75" y="96" text-anchor="middle" fill="#fff" font-size="20" font-weight="800">0</text>
          <text x="118" y="100" text-anchor="middle" fill="rgba(255,255,255,0.6)" font-size="9">km/h</text>
        </svg>
      </div>
      <button id="h-key" class="off" title="Engine start / stop (K)"><svg class="k-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 3v8"/><path d="M6.6 6.8a7.5 7.5 0 1 0 10.8 0"/></svg><span id="h-key-txt">START</span></button>
      <div id="gearbox" class="hud-panel" title="Gearbox: click or M to switch auto / manual">
        <div class="gb-rpm"><i id="h-rpm"></i></div>
        <div class="gb-main"><span id="h-gear">1</span><small id="h-gmode">AUTO</small></div>
      </div>
      <div id="ctx-keys"></div>
      <button id="h-help" class="hud-panel" title="All controls (?)"><b>?</b> Controls</button>
      <div id="controls" class="hud-panel hidden">
        <div class="c-head"><span>Controls</span><button id="c-close" title="Close (?)">✕</button></div>
        <div class="c-grid">
          <div class="c-col"><h4>Drive</h4>
            <p><kbd>W</kbd><kbd>S</kbd> Gas / brake <small>(hold <kbd>⇧</kbd> gentle)</small></p>
            <p><kbd>A</kbd><kbd>D</kbd> Steer</p>
            <p><kbd>Space</kbd> Handbrake</p>
            <p><kbd>K</kbd> Engine on / off</p>
            <p><kbd>H</kbd> Horn</p>
          </div>
          <div class="c-col"><h4>Gears</h4>
            <p><kbd>X</kbd><kbd>Z</kbd> Shift up / down</p>
            <p><kbd>1</kbd>–<kbd>5</kbd> <kbd>R</kbd> <kbd>N</kbd> Pick a gear</p>
            <p><kbd>M</kbd> Auto / manual</p>
          </div>
          <div class="c-col"><h4>Passengers</h4>
            <p><kbd>E</kbd> Doors</p>
            <p><kbd>O</kbd> Pack riders (standing)</p>
            <p><kbd>F</kbd> Call back from break</p>
          </div>
          <div class="c-col"><h4>Parked at shops</h4>
            <p><kbd>T</kbd> Chiya / khana break</p>
            <p><kbd>Y</kbd> Fill the tank</p>
            <p><kbd>U</kbd> Mechanic</p>
          </div>
          <div class="c-col"><h4>View &amp; game</h4>
            <p><kbd>C</kbd> Camera</p>
            <p><kbd>V</kbd> Look around</p>
            <p><kbd>G</kbd> Radio</p>
            <p><kbd>I</kbd> Autopilot</p>
            <p><kbd>L</kbd> Service markers</p>
            <p><kbd>P</kbd> Pause</p>
          </div>
        </div>
        <div class="c-foot">Mouse: drag to orbit, wheel to zoom, double-click to reset · <kbd>?</kbd> close</div>
      </div>
      <div id="radio-chip" class="hud-panel hidden"></div>
      <div id="ai-chip" class="hud-panel hidden"></div>
      <div id="say" class="hidden"><div class="who" id="say-who"></div><div class="ne" id="say-ne"></div><div class="roman" id="say-roman"></div></div>
      <div id="break" class="hud-panel hidden">
        <div class="br-head"><span class="br-icon" id="br-icon">☕</span><div><div class="br-title" id="br-title"></div><div class="br-place" id="br-place"></div></div></div>
        <div class="bar"><i id="br-bar"></i></div>
        <div class="br-foot"><span id="br-status"></span><button class="btn br-skip" id="br-skip">⏩ Call them back (F)</button></div>
      </div>
      <div id="toasts"></div>
      <div id="services" class="hidden"></div>
      <div id="prompt" class="hidden"></div>
    `;
    document.body.appendChild(r);
    this.root = r;
    for (const id of ['h-money', 'h-pax', 'h-cap', 'h-health', 'h-stop', 'h-dist', 'h-busmark', 'h-face', 'h-comfort', 'toasts', 'prompt', 'route', 'h-arc', 'h-rpm', 'h-gear', 'h-gmode', 'gearbox', 'h-clock', 'h-hunger', 'h-radio', 'radio-chip', 'h-ai', 'ai-chip', 'say', 'say-who', 'say-ne', 'say-roman', 'break', 'br-icon', 'br-title', 'br-place', 'br-bar', 'br-status', 'br-skip', 'h-fuel', 'h-brakes', 'h-engine', 'h-brakes-row', 'h-paxrow', 'h-over', 'h-healthrow', 'h-hpct', 'h-hstate', 'h-hhit', 'h-key', 'h-key-txt', 'ctx-keys', 'h-help', 'controls', 'h-svc', 'services']) {
      this.el[id] = r.querySelector('#' + id) as HTMLElement;
    }
    this.needle = r.querySelector('#h-needle') as SVGLineElement;
    this.speedTxt = r.querySelector('#h-kmh') as SVGTextElement;
    this.fillRect = r.querySelector('#h-fill') as SVGRectElement;
    (r.querySelector('#h-cam') as HTMLElement).addEventListener('click', () => this.onCamera?.());
    (r.querySelector('#h-pause') as HTMLElement).addEventListener('click', () => this.onPause?.());
    this.el['gearbox'].addEventListener('click', () => this.onGearMode?.());
    this.el['h-radio'].addEventListener('click', () => this.onRadio?.());
    this.el['br-skip'].addEventListener('click', () => this.onSkipBreak?.());
    this.el['h-ai'].addEventListener('click', () => this.onAutopilot?.());
    this.el['h-paxrow'].addEventListener('click', () => this.onOverload?.());
    this.el['h-help'].addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement).blur();
      this.toggleControls();
    });
    (r.querySelector('#c-close') as HTMLElement).addEventListener('click', () => this.toggleControls(false));
    this.el['h-key'].addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement).blur(); // keep keyboard focus off the button (Space = handbrake)
      this.onIgnition?.();
    });
  }

  onService: ((id: ServiceItem['id']) => void) | null = null;
  private svcShape = '';

  /** Full controls sheet (? key / Controls button). */
  toggleControls(show?: boolean) {
    const c = this.el['controls'];
    const on = show ?? c.classList.contains('hidden');
    c.classList.toggle('hidden', !on);
    this.el['h-help'].classList.toggle('on', on);
  }

  /** The 2-3 controls that matter right now, as key chips. */
  setContextKeys(list: { keys: string[]; label: string }[]) {
    const key = list.map((c) => c.keys.join('+') + c.label).join('|');
    if (key === this.ctxKey) return;
    this.ctxKey = key;
    const el = this.el['ctx-keys'];
    el.innerHTML = '';
    for (const c of list) {
      const chip = document.createElement('div');
      chip.className = 'ck hud-panel';
      for (const k of c.keys) {
        const kb = document.createElement('kbd');
        kb.textContent = k;
        chip.appendChild(kb);
      }
      const t = document.createElement('span');
      t.textContent = c.label;
      chip.appendChild(t);
      el.appendChild(chip);
    }
  }

  /** Now-playing chip (null = radio off). */
  setRadio(label: string | null) {
    const c = this.el['radio-chip'];
    c.classList.toggle('hidden', !label);
    this.el['h-radio'].classList.toggle('on', !!label);
    if (label) c.textContent = `🎵 ${label}`;
  }

  /** Autopilot badge: null = off, otherwise a short status ("42 km/h", "at stop"). */
  setAutopilot(status: string | null) {
    const c = this.el['ai-chip'];
    c.classList.toggle('hidden', status === null);
    this.el['h-ai'].classList.toggle('on', status !== null);
    const t = status ? `🤖 AUTOPILOT · ${status}` : '🤖 AUTOPILOT';
    if (status !== null && t !== this.apText) {
      this.apText = t;
      c.textContent = t;
    }
  }

  /** Conductor / passenger subtitle. */
  say(who: 'conductor' | 'passenger', ne: string, roman: string) {
    const b = this.el['say'];
    b.classList.remove('hidden');
    b.classList.toggle('passenger', who === 'passenger');
    this.el['say-who'].textContent = who === 'conductor' ? '🧢 खलासी · Conductor' : '🧑 यात्रु · Passenger';
    this.el['say-ne'].textContent = ne;
    this.el['say-roman'].textContent = roman;
    // restart the pop-in animation
    b.style.animation = 'none';
    void b.offsetWidth;
    b.style.animation = '';
  }

  hideSay() {
    this.el['say'].classList.add('hidden');
  }

  /** Service buttons for the place the bus is parked at (empty hides them). */
  setServices(items: ServiceItem[]) {
    const box = this.el['services'];
    const shape = items.map((x) => x.id).join();
    if (shape !== this.svcShape) {
      this.svcShape = shape;
      box.classList.toggle('hidden', !items.length);
      box.innerHTML = '';
      for (const x of items) {
        const b = document.createElement('button');
        b.className = 'svc-btn hud-panel';
        b.innerHTML = '<i class="svc-fill"></i><span class="svc-ico"></span><span class="svc-txt"><b></b><small></small></span><kbd></kbd>';
        b.querySelector('kbd')!.textContent = x.key;
        b.addEventListener('click', () => {
          b.blur(); // keep keyboard focus off the button (Space = handbrake)
          this.onService?.(x.id);
        });
        box.appendChild(b);
      }
    }
    items.forEach((x, k) => {
      const b = box.children[k] as HTMLElement;
      const set = (q: string, t: string) => {
        const e = b.querySelector(q)!;
        if (e.textContent !== t) e.textContent = t;
      };
      set('.svc-ico', x.icon);
      set('b', x.title);
      set('small', x.sub);
      b.classList.toggle('busy', x.frac !== undefined);
      b.classList.toggle('off', !!x.off);
      (b.querySelector('.svc-fill') as HTMLElement).style.width = `${Math.round((x.frac ?? 0) * 100)}%`;
    });
  }

  /** Tea / khana break panel (null hides it). */
  setBreak(b: BreakHud | null, skipLabel?: string) {
    const p = this.el['break'];
    p.classList.toggle('hidden', !b);
    if (!b) return;
    this.el['br-icon'].textContent = b.icon;
    if (this.el['br-title'].textContent !== b.title) this.el['br-title'].textContent = b.title;
    if (this.el['br-place'].textContent !== b.place) this.el['br-place'].textContent = b.place;
    this.el['br-status'].textContent = b.status;
    this.el['br-bar'].style.width = `${Math.round(b.frac * 100)}%`;
    this.el['br-skip'].classList.toggle('hidden', !b.canSkip);
    if (skipLabel && this.el['br-skip'].textContent !== skipLabel) this.el['br-skip'].textContent = skipLabel;
  }

  setVisible(v: boolean) {
    this.root.classList.toggle('hidden', !v);
  }

  /**
   * Route strip as an elevation profile.
   * heights: road height (m) sampled evenly along the route, start to end.
   * stops: each stop after the start, as a route fraction plus its name.
   */
  setRoute(heights: number[], stops: { f: number; name: string; services?: StopServices }[]) {
    const lo = Math.min(...heights);
    const hi = Math.max(...heights);
    const range = Math.max(hi - lo, 120); // flat routes stay flat instead of exaggerating 10 m bumps
    const mid = (lo + hi) / 2;
    // keep 4 units of headroom for the bus icon and 3 at the bottom so the line never touches the edge
    this.profile = heights.map((h) => 0.5 - ((h - mid) / range) * 0.85);
    const n = this.profile.length;
    const pts = this.profile.map((y, i) => `${((i / (n - 1)) * 100).toFixed(2)},${(4 + y * 23).toFixed(2)}`);
    const line = 'M' + pts.join(' L');
    const area = `${line} L100,30 L0,30 Z`;
    this.root.querySelector('#h-prof-line')!.setAttribute('d', line);
    this.root.querySelector('#h-prof-bg')!.setAttribute('d', area);
    this.root.querySelector('#h-prof-done')!.setAttribute('d', area);
    this.routeDots.forEach((d) => d.remove());
    this.services = stops.flatMap((x) => (x.services ? [x.services] : []));
    this.routeDots = stops.map(({ f, name, services }) => {
      const d = document.createElement('span');
      d.className = 'dot';
      d.title = name;
      if (services) {
        const food = foodLabel(services.food);
        const icons = services.stop.break ? food.icon : '';
        const tag = icons + (services.fuel ? '⛽' : '') + (services.mechanic ? '🔧' : '');
        d.title = `${name}\n${food.icon} ${food.en}${services.fuel ? '\n⛽ Petrol pump' : ''}${services.mechanic ? '\n🔧 Mechanic' : ''}`;
        if (tag) {
          d.classList.add('svc');
          const t = document.createElement('i');
          t.className = 'svc-tag';
          t.textContent = tag;
          d.appendChild(t);
        }
      }
      d.style.left = `${f * 100}%`;
      d.style.top = `${this.profileTop(f)}%`;
      this.el['route'].appendChild(d);
      return d;
    });
  }

  /** Vertical position (% of strip height) of the profile line at route fraction f. */
  private profileTop(f: number): number {
    const p = this.profile;
    if (p.length < 2) return 50;
    const x = Math.min(Math.max(f, 0), 1) * (p.length - 1);
    const i = Math.min(Math.floor(x), p.length - 2);
    const y = p[i] + (p[i + 1] - p[i]) * (x - i);
    return ((4 + y * 23) / 30) * 100;
  }

  update(dt: number, d: HudData) {
    // speedometer every frame (smooth needle)
    const maxK = 80;
    const f = Math.min(d.kmh / maxK, 1);
    const ang = -125 + f * 250;
    this.needle.setAttribute('transform', `rotate(${ang.toFixed(1)} 75 70)`);
    this.el['h-arc'].setAttribute('stroke-dasharray', `${(f * 100).toFixed(1)} 100`);
    const rpm = this.el['h-rpm'];
    rpm.style.height = `${Math.min(100, (d.rpm / 1.1) * 100).toFixed(0)}%`;
    rpm.classList.toggle('red', d.rpm > 0.95);
    if (this.el['h-gear'].textContent !== d.gear) this.el['h-gear'].textContent = d.gear;
    const mode = d.autoGear ? 'AUTO' : 'MANUAL';
    if (this.el['h-gmode'].textContent !== mode) this.el['h-gmode'].textContent = mode;
    if (d.engine !== this.engineState) {
      this.engineState = d.engine;
      const k = this.el['h-key'];
      k.classList.remove('off', 'cranking', 'on');
      k.classList.add(d.engine);
      this.el['h-key-txt'].textContent = d.engine === 'off' ? 'START' : d.engine === 'cranking' ? '···' : 'STOP';
    }
    this.el['gearbox'].classList.toggle('manual', !d.autoGear);
    this.acc += dt;
    if (this.acc < 0.08) return;
    this.acc = 0;
    this.speedTxt.textContent = String(Math.round(d.kmh));
    this.el['h-money'].textContent = rupees(d.money);
    if (this.el['h-clock'].textContent !== d.clock) this.el['h-clock'].textContent = d.clock;
    const hu = this.el['h-hunger'];
    hu.style.width = `${Math.max(3, Math.min(100, d.hunger))}%`;
    hu.style.background = d.hunger < 50 ? 'var(--leaf)' : d.hunger < 75 ? 'var(--marigold)' : 'var(--crimson)';
    const gauge = (id: string, f: number, warn: number, bad: number, invert = false) => {
      const e = this.el[id];
      e.style.width = `${Math.max(3, Math.min(100, f * 100))}%`;
      const v = invert ? 1 - f : f;
      e.style.background = v < warn ? 'var(--leaf)' : v < bad ? 'var(--marigold)' : 'var(--crimson)';
    };
    gauge('h-fuel', d.fuel, 0.75, 0.88, true);
    gauge('h-brakes', d.brakeTemp, 0.45, 0.6);
    gauge('h-engine', (d.engineTemp - 0.3) / 0.7, 0.6, 0.85);
    this.el['h-brakes-row'].classList.toggle('alarm', d.brakeTemp > 0.6);
    this.el['h-pax'].textContent = String(d.passengers);
    this.el['h-cap'].textContent = '/' + d.capacity;
    this.el['h-over'].textContent = d.overload ? ' +🧍' : '';
    this.el['h-paxrow'].classList.toggle('over', d.passengers > d.capacity);
    if (this.el['h-paxrow'].title !== d.paxMix) this.el['h-paxrow'].title = d.paxMix;
    this.showHealth(d.health);
    const c = this.el['h-comfort'];
    c.style.width = `${Math.max(0, d.comfort)}%`;
    c.style.background = d.comfort > 65 ? 'var(--leaf)' : d.comfort > 35 ? 'var(--marigold)' : 'var(--crimson)';
    this.el['h-face'].textContent = d.comfort > 75 ? '😊' : d.comfort > 50 ? '🙂' : d.comfort > 30 ? '😐' : '😣';
    this.el['h-stop'].innerHTML = `${d.nextStopName} <span class="ne" style="opacity:.75">${d.nextStopNe}</span>`;
    this.el['h-dist'].textContent = d.distToStop >= 1000 ? `${(d.distToStop / 1000).toFixed(1)} km` : `${Math.max(0, Math.round(d.distToStop))} m`;
    this.fillRect.setAttribute('width', (d.progress * 100).toFixed(2));
    const bm = this.el['h-busmark'];
    bm.style.left = `${d.progress * 100}%`;
    bm.style.top = `${this.profileTop(d.progress)}%`;
    this.routeDots.forEach((dot, k) => dot.classList.toggle('done', k < d.stopsDone));
    this.showServices(d.busS);
  }

  /** "Next services" chip: nearest chai / khaja hotel and nearest petrol pump ahead. */
  private showServices(busS: number) {
    const ahead = this.services.filter((x) => x.stop.s + 20 > busS);
    const km = (s: number) => {
      const m = Math.max(0, s - busS);
      return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 10) * 10} m`;
    };
    const food = ahead.find((x) => x.stop.break) ?? ahead[0];
    const fuel = ahead.find((x) => x.fuel);
    const parts: string[] = [];
    if (food) {
      const f = foodLabel(food.food);
      parts.push(`<span>${f.icon} ${f.en} <b>${food.stop.name}</b> ${km(food.stop.s)}</span>`);
    }
    if (fuel) parts.push(`<span>${fuel.mechanic ? '⛽🔧' : '⛽'} <b>${fuel.stop.name}</b> ${km(fuel.stop.s)}</span>`);
    const html = parts.join('');
    if (html !== this.svcText) {
      this.svcText = html;
      this.el['h-svc'].innerHTML = html;
      this.el['h-svc'].classList.toggle('hidden', !html);
    }
  }

  /** Call when a run starts (or the bus is repaired): the next health reading is the new baseline. */
  resetHealth() {
    this.lastHealth = -1;
    this.hpWarned.clear();
  }

  /** Bus health: a labelled bar with a word and a percentage, a flash and "−N" on each hit, warnings at 50% and 25%. */
  private showHealth(health: number) {
    const hp = Math.max(0, Math.min(100, health));
    const r = Math.round(hp);
    const tier = hp > 75 ? 'good' : hp > 50 ? 'worn' : hp > 25 ? 'damaged' : 'critical';
    const h = this.el['h-health'];
    h.style.width = `${hp}%`;
    h.style.background = tier === 'good' ? 'var(--leaf)' : tier === 'worn' ? '#b5d334' : tier === 'damaged' ? 'var(--marigold)' : 'var(--crimson)';
    const pct = `${r}%`;
    if (this.el['h-hpct'].textContent !== pct) this.el['h-hpct'].textContent = pct;
    const word = tier === 'good' ? 'Good' : tier === 'worn' ? 'Worn' : tier === 'damaged' ? 'Damaged' : 'Critical!';
    if (this.el['h-hstate'].textContent !== word) {
      this.el['h-hstate'].textContent = word;
      this.el['h-healthrow'].dataset.tier = tier;
    }
    this.el['h-healthrow'].classList.toggle('alarm', hp <= 25);

    if (this.lastHealth < 0 || hp > this.lastHealth + 0.5) {
      // first reading of a run, or repaired: levels already below are not news
      for (const lvl of [50, 25]) if (hp <= lvl) this.hpWarned.add(lvl);
      for (const lvl of [...this.hpWarned]) if (hp > lvl + 10) this.hpWarned.delete(lvl);
      this.lastHealth = hp;
      return;
    }
    const lost = this.lastHealth - hp;
    if (lost >= 1) {
      // a knock: flash the row and float the damage taken
      const hit = this.el['h-hhit'];
      hit.textContent = `−${Math.round(lost)}`;
      hit.classList.remove('show');
      void hit.offsetWidth; // restart the animation
      hit.classList.add('show');
      this.el['h-healthrow'].classList.add('hit');
      clearTimeout(this.hitTimer);
      this.hitTimer = window.setTimeout(() => this.el['h-healthrow'].classList.remove('hit'), 450);
      this.lastHealth = hp;
    } else if (lost < 0) this.lastHealth = hp;
    else if (lost > 0.2) this.lastHealth = hp; // slow wear (flat tyre): follow it without flashing
    if (hp <= 50 && !this.hpWarned.has(50)) {
      this.hpWarned.add(50);
      this.toast(`🔧 Bus damaged (${r}%): drive gently, a mechanic at the next ⛽🔧 stop can patch it up`, 'bad', 3500);
    }
    if (hp <= 25 && hp > 0 && !this.hpWarned.has(25)) {
      this.hpWarned.add(25);
      this.toast(`⚠️ Bus critical (${r}%): one more crash and it breaks down. Stop at the next ⛽🔧 stop`, 'bad', 4000);
    }
  }

  toast(text: string, kind: 'good' | 'bad' | 'info' = 'info', ms = 2300) {
    const t = document.createElement('div');
    t.className = 'toast ' + kind;
    t.textContent = text;
    t.style.animationDuration = `${ms - 100}ms`;
    const box = this.el['toasts'];
    box.appendChild(t);
    while (box.children.length > 3) box.firstElementChild?.remove();
    setTimeout(() => t.remove(), ms);
  }

  prompt(text: string | null, ok = false) {
    const p = this.el['prompt'];
    if (!text) {
      p.classList.add('hidden');
      return;
    }
    p.classList.remove('hidden');
    p.classList.toggle('ok', ok);
    if (p.textContent !== text) p.textContent = text;
  }
}
