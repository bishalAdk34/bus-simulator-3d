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
  paxMix: string; // tooltip: who's aboard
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
  private acc = 0;
  onCamera?: () => void;
  onPause?: () => void;
  onGearMode?: () => void;
  onRadio?: () => void;
  onSkipBreak?: () => void;
  onAutopilot?: () => void;
  onOverload?: () => void;
  private apText = '';

  constructor() {
    const r = document.createElement('div');
    r.id = 'hud';
    r.innerHTML = `
      <div id="hud-left" class="hud-panel">
        <div class="stat"><span class="ico">💰</span><span id="h-money">रु 0</span></div>
        <div class="stat clickable" id="h-paxrow" title="Passengers. Click (or O) to let the conductor pack in standing riders"><span class="ico">👥</span><span id="h-pax">0</span><small id="h-cap">/40</small><small id="h-over"></small></div>
        <div class="stat"><span class="ico">🔧</span><div class="bar"><i id="h-health"></i></div></div>
        <div class="stat"><span class="ico">🕖</span><span id="h-clock">7:00 AM</span></div>
        <div class="stat" title="Hunger: stop at a hotel for tea / khana"><span class="ico">🍛</span><div class="bar"><i id="h-hunger"></i></div></div>
        <div class="stat" title="Fuel: fill up at a ⛽ stop"><span class="ico">⛽</span><div class="bar"><i id="h-fuel"></i></div></div>
        <div class="stat" id="h-brakes-row" title="Brake temperature: use low gears downhill so they don't fade"><span class="ico">🛑</span><div class="bar"><i id="h-brakes"></i></div></div>
        <div class="stat" title="Engine temperature: don't lug a high gear uphill"><span class="ico">🌡</span><div class="bar"><i id="h-engine"></i></div></div>
      </div>
      <div id="hud-top" class="hud-panel">
        <div id="next-stop">Next: <span id="h-stop">—</span><span class="dist" id="h-dist"></span></div>
        <div id="route"><div class="fill" id="h-fill"></div><span class="busmark" id="h-busmark">🚌</span></div>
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
      <div id="gearbox" class="hud-panel" title="Gearbox: click or M to switch auto / manual">
        <div class="gb-rpm"><i id="h-rpm"></i></div>
        <div class="gb-main"><span id="h-gear">1</span><small id="h-gmode">AUTO</small></div>
      </div>
      <div id="keys-hint" class="hud-panel">
        <b>W</b><b>S</b> drive/brake (<b>⇧</b> gentle) · <b>A</b><b>D</b> steer · <b>␣</b> handbrake<br/>
        <b>X</b><b>Z</b> gear up/down · <b>1</b>-<b>5</b> <b>R</b> <b>N</b> · <b>M</b> auto/manual<br/>
        <b>H</b> horn · <b>E</b> doors · <b>O</b> pack riders · <b>G</b> radio · <b>C</b> camera · <b>V</b> look around · <b>I</b> autopilot · <b>P</b> pause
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
      <div id="prompt" class="hidden"></div>
    `;
    document.body.appendChild(r);
    this.root = r;
    for (const id of ['h-money', 'h-pax', 'h-cap', 'h-health', 'h-stop', 'h-dist', 'h-fill', 'h-busmark', 'h-face', 'h-comfort', 'toasts', 'prompt', 'route', 'h-arc', 'h-rpm', 'h-gear', 'h-gmode', 'gearbox', 'h-clock', 'h-hunger', 'h-radio', 'radio-chip', 'h-ai', 'ai-chip', 'say', 'say-who', 'say-ne', 'say-roman', 'break', 'br-icon', 'br-title', 'br-place', 'br-bar', 'br-status', 'br-skip', 'h-fuel', 'h-brakes', 'h-engine', 'h-brakes-row', 'h-paxrow', 'h-over']) {
      this.el[id] = r.querySelector('#' + id) as HTMLElement;
    }
    this.needle = r.querySelector('#h-needle') as SVGLineElement;
    this.speedTxt = r.querySelector('#h-kmh') as SVGTextElement;
    (r.querySelector('#h-cam') as HTMLElement).addEventListener('click', () => this.onCamera?.());
    (r.querySelector('#h-pause') as HTMLElement).addEventListener('click', () => this.onPause?.());
    this.el['gearbox'].addEventListener('click', () => this.onGearMode?.());
    this.el['h-radio'].addEventListener('click', () => this.onRadio?.());
    this.el['br-skip'].addEventListener('click', () => this.onSkipBreak?.());
    this.el['h-ai'].addEventListener('click', () => this.onAutopilot?.());
    this.el['h-paxrow'].addEventListener('click', () => this.onOverload?.());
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

  setStops(fractions: number[]) {
    this.routeDots.forEach((d) => d.remove());
    this.routeDots = fractions.map((f) => {
      const d = document.createElement('span');
      d.className = 'dot';
      d.style.left = `${f * 100}%`;
      this.el['route'].appendChild(d);
      return d;
    });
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
    const h = this.el['h-health'];
    h.style.width = `${Math.max(0, d.health)}%`;
    h.style.background = d.health > 60 ? 'var(--leaf)' : d.health > 30 ? 'var(--marigold)' : 'var(--crimson)';
    const c = this.el['h-comfort'];
    c.style.width = `${Math.max(0, d.comfort)}%`;
    c.style.background = d.comfort > 65 ? 'var(--leaf)' : d.comfort > 35 ? 'var(--marigold)' : 'var(--crimson)';
    this.el['h-face'].textContent = d.comfort > 75 ? '😊' : d.comfort > 50 ? '🙂' : d.comfort > 30 ? '😐' : '😣';
    this.el['h-stop'].innerHTML = `${d.nextStopName} <span class="ne" style="opacity:.75">${d.nextStopNe}</span>`;
    this.el['h-dist'].textContent = d.distToStop >= 1000 ? `${(d.distToStop / 1000).toFixed(1)} km` : `${Math.max(0, Math.round(d.distToStop))} m`;
    this.el['h-fill'].style.width = `${d.progress * 100}%`;
    this.el['h-busmark'].style.left = `${d.progress * 100}%`;
    this.routeDots.forEach((dot, k) => dot.classList.toggle('done', k < d.stopsDone));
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
