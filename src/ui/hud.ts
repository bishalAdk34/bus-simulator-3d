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

  constructor() {
    const r = document.createElement('div');
    r.id = 'hud';
    r.innerHTML = `
      <div id="hud-left" class="hud-panel">
        <div class="stat"><span class="ico">💰</span><span id="h-money">रु 0</span></div>
        <div class="stat"><span class="ico">👥</span><span id="h-pax">0</span><small id="h-cap">/40</small></div>
        <div class="stat"><span class="ico">🔧</span><div class="bar"><i id="h-health"></i></div></div>
      </div>
      <div id="hud-top" class="hud-panel">
        <div id="next-stop">Next: <span id="h-stop">—</span><span class="dist" id="h-dist"></span></div>
        <div id="route"><div class="fill" id="h-fill"></div><span class="busmark" id="h-busmark">🚌</span></div>
      </div>
      <div id="hud-right">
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
      <div id="keys-hint" class="hud-panel">
        <b>W</b><b>S</b> drive/brake · <b>A</b><b>D</b> steer · <b>␣</b> handbrake<br/>
        <b>H</b> horn · <b>E</b> doors · <b>C</b> camera · <b>P</b> pause
      </div>
      <div id="toasts"></div>
      <div id="prompt" class="hidden"></div>
    `;
    document.body.appendChild(r);
    this.root = r;
    for (const id of ['h-money', 'h-pax', 'h-cap', 'h-health', 'h-stop', 'h-dist', 'h-fill', 'h-busmark', 'h-face', 'h-comfort', 'toasts', 'prompt', 'route', 'h-arc']) {
      this.el[id] = r.querySelector('#' + id) as HTMLElement;
    }
    this.needle = r.querySelector('#h-needle') as SVGLineElement;
    this.speedTxt = r.querySelector('#h-kmh') as SVGTextElement;
    (r.querySelector('#h-cam') as HTMLElement).addEventListener('click', () => this.onCamera?.());
    (r.querySelector('#h-pause') as HTMLElement).addEventListener('click', () => this.onPause?.());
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
    this.acc += dt;
    if (this.acc < 0.08) return;
    this.acc = 0;
    this.speedTxt.textContent = String(Math.round(d.kmh));
    this.el['h-money'].textContent = rupees(d.money);
    this.el['h-pax'].textContent = String(d.passengers);
    this.el['h-cap'].textContent = '/' + d.capacity;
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
