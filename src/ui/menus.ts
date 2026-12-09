import type { Progress, Settings } from '../game/save';
import { rupees } from './hud';
import { BUS_ORDER, BUS_TYPES, type BusId } from '../bus/busTypes';
import { MAP_ORDER, MAPS, type MapId } from '../game/maps';

export interface RunSummary {
  fares: number;
  tips: number;
  hornBonus: number;
  penalties: number;
  passengersCarried: number;
  avgComfort: number;
  timeSec: number;
  earnings: number;
  score: number;
  newBest: boolean;
}

type Handler = () => void;

/** All full-screen menus (start, settings, help, pause, crash, route complete, loading). */
export class Menus {
  private screens: Record<string, HTMLDivElement> = {};
  private settingsBack: Handler = () => {};
  onStart: Handler = () => {};
  onResume: Handler = () => {};
  onRestart: Handler = () => {};
  onMenu: Handler = () => {};
  onContinueFromStop: Handler = () => {};
  onSettingsChange: (s: Settings) => void = () => {};
  onBusSelect: (id: BusId) => void = () => {};
  onMapSelect: (id: MapId) => void = () => {};

  constructor(private settings: Settings, private mobile: boolean) {
    this.make('loading', 'dim', `
      <div class="card" style="text-align:center">
        <div class="title"><h1>Pahadi Bus</h1><div class="ne">पहाडी बस</div><div class="flags"></div></div>
        <div id="load-msg" style="color:var(--ink-dim)">Building the hills…</div>
        <div class="bar"><i id="load-bar"></i></div>
      </div>`);
    this.make('title', 'title-bg', `
      <div class="card">
        <div class="title"><h1>Pahadi Bus</h1><div class="ne">पहाडी बस</div>
          <p>A love letter to Nepal's hill roads</p><div class="flags"></div></div>
        <div class="route-chip" id="route-chip"></div>
        <div class="menu-btns">
          <button class="btn primary" data-act="start">▶  Start Route</button>
          <div class="row2">
            <button class="btn" data-act="garage">🚌  Bus: <b id="t-busname"></b></button>
            <button class="btn" data-act="maps">🗺  Map: <b id="t-mapname"></b></button>
          </div>
          <div class="row2">
            <button class="btn" data-act="settings">⚙  Settings</button>
            <button class="btn" data-act="help">❔  How to drive</button>
          </div>
        </div>
        <div class="statsline"><span>Best score: <b id="t-best">0</b></span><span>Total earned: <b id="t-total">रु 0</b></span></div>
      </div>`);
    const bars = (n: number) => `<span class="pips">${[1, 2, 3, 4, 5].map((k) => `<i class="${k <= n ? 'on' : ''}"></i>`).join('')}</span>`;
    this.make('garage', 'title-bg', `
      <div class="card garage">
        <h2>Choose your bus <span class="ne" style="opacity:.7;font-size:18px">बस छान्नुहोस्</span></h2>
        <div class="bus-cards">
          ${BUS_ORDER.map((id) => {
            const t = BUS_TYPES[id];
            return `<button class="bus-card" data-bus="${id}">
              <div class="bc-name">${t.name}</div><div class="bc-ne ne">${t.nameNe}</div>
              <div class="bc-blurb">${t.blurb}</div>
              <div class="bc-stats">
                <div><span>Speed</span>${bars(t.stats.speed)}</div>
                <div><span>Power</span>${bars(t.stats.power)}</div>
                <div><span>Handling</span>${bars(t.stats.handling)}</div>
                <div><span>Comfort</span>${bars(t.stats.comfort)}</div>
                <div><span>Seats</span><b>${t.capacity}</b></div>
              </div></button>`;
          }).join('')}
        </div>
        <div class="row2" style="margin-top:12px">
          <button class="btn primary" data-act="start">▶  Drive this bus</button>
          <button class="btn" data-act="back">Back</button>
        </div>
      </div>`);
    this.make('maps', 'title-bg', `
      <div class="card garage">
        <h2>Choose a landscape <span class="ne" style="opacity:.7;font-size:18px">ठाउँ छान्नुहोस्</span></h2>
        <div class="bus-cards maps">
          ${MAP_ORDER.map((id) => {
            const m = MAPS[id];
            const route = `${m.stops[0][0]} → ${m.stops[m.stops.length - 1][0]}`;
            return `<button class="bus-card map-card map-${id}" data-map="${id}">
              <div class="map-thumb"></div>
              <div class="bc-name">${m.name}</div><div class="bc-ne ne">${m.nameNe}</div>
              <div class="bc-blurb">${m.blurb}</div>
              <div class="bc-stats"><div><span>Route</span><b>${route}</b></div>
              <div><span>Road</span><b>${m.surface === 'gravel' ? 'Dirt and gravel' : 'Asphalt'}</b></div></div>
            </button>`;
          }).join('')}
        </div>
        <p id="map-note" style="color:var(--ink-dim);font-size:13px;margin:10px 0 0">Switching landscape rebuilds the world (takes a few seconds).</p>
        <div class="menu-btns" style="margin-top:12px"><button class="btn" data-act="back">Back</button></div>
      </div>`);
    this.make('settings', 'dim', `
      <div class="card">
        <h2>Settings</h2>
        <div class="setting"><label>Graphics</label><div class="seg" data-key="quality">
          <button data-v="low">Low</button><button data-v="medium">Medium</button><button data-v="high">High</button></div></div>
        <div class="setting"><label>Steering (touch)</label><div class="seg" data-key="steering">
          <button data-v="buttons">Buttons</button><button data-v="wheel">Wheel</button></div></div>
        <div class="setting"><label>Time of day</label><div class="seg" data-key="timeOfDay">
          <button data-v="day">Day</button><button data-v="evening">Evening</button></div></div>
        <div class="setting"><label>Volume</label><input type="range" min="0" max="1" step="0.05" id="s-vol"/></div>
        <div class="setting"><label>FPS counter</label><div class="seg" data-key="showFps">
          <button data-v="false">Off</button><button data-v="true">On</button></div></div>
        <div class="menu-btns" style="margin-top:14px"><button class="btn primary" data-act="back">Done</button></div>
      </div>`);
    this.make('help', 'dim', `
      <div class="card">
        <h2>How to drive</h2>
        <div class="help">
          <p>Drive the bus from <b>Bhanjyang Bazaar</b> to <b>Pokhari Bazaar</b>. Stop at every village on the way.</p>
          <p>🚏 <b>Bus stops:</b> pull up inside the yellow box on your lane, come to a full stop, then <b>open the doors</b> (E / 🚪). Passengers get on and off and pay fares. Close the doors before you drive away.</p>
          <p>📯 <b>Horn</b> before blind corners (yellow HORN signs): you earn a small bonus, the way real drivers do on hill roads.</p>
          <p>😊 <b>Comfort:</b> hard braking, fast corners and bumps upset passengers. Happy passengers tip more.</p>
          <p>⚠️ Keep left (Nepal drives on the left). Oncoming trucks, jeeps and bikes use the right lane. Brake <b>before</b> the hairpins. The bus is heavy, slow uphill and fast downhill.</p>
          <p>${this.mobile ? '📱 Left side: steer. Right side: gas and brake. Use both thumbs together.' : '⌨️ W/S or ↑/↓ drive and brake (hold S to reverse), A/D or ←/→ steer, Space handbrake, H horn, E doors, C camera, P pause.'}</p>
        </div>
        <div class="menu-btns"><button class="btn primary" data-act="back">Got it</button></div>
      </div>`);
    this.make('pause', 'dim', `
      <div class="card">
        <h2>Paused</h2>
        <div class="menu-btns">
          <button class="btn primary" data-act="resume">▶  Resume</button>
          <button class="btn" data-act="settings">⚙  Settings</button>
          <button class="btn" data-act="restart">↺  Restart route</button>
          <button class="btn" data-act="menu">⌂  Main menu</button>
        </div>
      </div>`);
    this.make('crash', 'dim', `
      <div class="card" style="text-align:center">
        <h2 style="font-size:32px">💥 Bus crashed!</h2>
        <p id="crash-msg" style="color:var(--ink-dim)"></p>
        <div class="menu-btns">
          <button class="btn primary" data-act="continue">↺  Continue from last stop</button>
          <button class="btn" data-act="restart">Restart route</button>
          <button class="btn" data-act="menu">Main menu</button>
        </div>
      </div>`);
    this.make('complete', 'dim', `
      <div class="card">
        <h2 style="text-align:center">🏁 Route complete! <span class="ne">शाबास!</span></h2>
        <div class="big-num" id="c-score">0</div>
        <div style="text-align:center;color:var(--ink-dim);margin-top:-8px">score <span id="c-best"></span></div>
        <div class="ledger" id="c-ledger"></div>
        <div class="row2">
          <button class="btn primary" data-act="restart">Drive again</button>
          <button class="btn" data-act="menu">Main menu</button>
        </div>
      </div>`);
    const rh = document.createElement('div');
    rh.id = 'rotate-hint';
    rh.innerHTML = `<div><div style="font-size:64px">📱↻</div><h2>Turn your phone sideways</h2><p style="color:var(--ink-dim)">Pahadi Bus plays in landscape.</p></div>`;
    document.body.appendChild(rh);
    rh.classList.add('show');

    this.wire();
    this.syncSettingsUi();
    this.syncBusUi();
  }

  private make(id: string, cls: string, html: string) {
    const d = document.createElement('div');
    d.className = `screen ${cls} hidden`;
    d.id = 'scr-' + id;
    d.innerHTML = html;
    document.body.appendChild(d);
    this.screens[id] = d;
  }

  private wire() {
    const on = (scr: string, act: string, fn: Handler) => {
      this.screens[scr].querySelectorAll(`[data-act="${act}"]`).forEach((b) => b.addEventListener('click', fn));
    };
    on('title', 'start', () => this.onStart());
    on('title', 'settings', () => this.openSettings('title'));
    on('title', 'help', () => this.show('help'));
    on('title', 'garage', () => this.show('garage'));
    on('title', 'maps', () => this.show('maps'));
    on('maps', 'back', () => this.show('title'));
    this.screens['maps'].querySelectorAll<HTMLElement>('.map-card').forEach((b) =>
      b.addEventListener('click', () => {
        const id = b.dataset.map as MapId;
        if (id === this.settings.map) return this.show('title');
        (this.screens['maps'].querySelector('#map-note') as HTMLElement).textContent = 'Building the new landscape…';
        this.settings.map = id;
        this.syncBusUi();
        setTimeout(() => this.onMapSelect(id), 50);
      }),
    );
    on('garage', 'start', () => this.onStart());
    on('garage', 'back', () => this.show('title'));
    this.screens['garage'].querySelectorAll<HTMLElement>('.bus-card').forEach((b) =>
      b.addEventListener('click', () => {
        const id = b.dataset.bus as BusId;
        this.settings.bus = id;
        this.syncBusUi();
        this.onBusSelect(id);
      }),
    );
    on('help', 'back', () => this.show('title'));
    on('settings', 'back', () => this.settingsBack());
    on('pause', 'resume', () => this.onResume());
    on('pause', 'settings', () => this.openSettings('pause'));
    on('pause', 'restart', () => this.onRestart());
    on('pause', 'menu', () => this.onMenu());
    on('crash', 'continue', () => this.onContinueFromStop());
    on('crash', 'restart', () => this.onRestart());
    on('crash', 'menu', () => this.onMenu());
    on('complete', 'restart', () => this.onRestart());
    on('complete', 'menu', () => this.onMenu());

    const scr = this.screens['settings'];
    scr.querySelectorAll<HTMLElement>('.seg').forEach((seg) => {
      const key = seg.dataset.key as keyof Settings;
      seg.querySelectorAll<HTMLButtonElement>('button').forEach((b) =>
        b.addEventListener('click', () => {
          const v = b.dataset.v!;
          const val = v === 'true' ? true : v === 'false' ? false : v;
          (this.settings as unknown as Record<string, unknown>)[key] = val;
          this.syncSettingsUi();
          this.onSettingsChange(this.settings);
        }),
      );
    });
    const vol = scr.querySelector('#s-vol') as HTMLInputElement;
    vol.addEventListener('input', () => {
      this.settings.volume = parseFloat(vol.value);
      this.onSettingsChange(this.settings);
    });
  }

  private syncBusUi() {
    const id = this.settings.bus;
    this.screens['garage'].querySelectorAll<HTMLElement>('.bus-card').forEach((b) => b.classList.toggle('on', b.dataset.bus === id));
    (this.screens['title'].querySelector('#t-busname') as HTMLElement).textContent = BUS_TYPES[id]?.name ?? '';
    (this.screens['title'].querySelector('#t-mapname') as HTMLElement).textContent = MAPS[this.settings.map]?.name ?? '';
    this.screens['maps'].querySelectorAll<HTMLElement>('.map-card').forEach((b) => b.classList.toggle('on', b.dataset.map === this.settings.map));
  }

  private openSettings(from: 'title' | 'pause') {
    this.settingsBack = () => this.show(from);
    this.show('settings');
  }

  private syncSettingsUi() {
    const scr = this.screens['settings'];
    scr.querySelectorAll<HTMLElement>('.seg').forEach((seg) => {
      const key = seg.dataset.key as keyof Settings;
      const cur = String(this.settings[key]);
      seg.querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.classList.toggle('on', b.dataset.v === cur));
    });
    (scr.querySelector('#s-vol') as HTMLInputElement).value = String(this.settings.volume);
  }

  show(id: string | null) {
    for (const [k, s] of Object.entries(this.screens)) s.classList.toggle('hidden', k !== id);
  }

  get current(): string | null {
    for (const [k, s] of Object.entries(this.screens)) if (!s.classList.contains('hidden')) return k;
    return null;
  }

  setLoading(f: number, msg?: string) {
    (this.screens['loading'].querySelector('#load-bar') as HTMLElement).style.width = `${Math.round(f * 100)}%`;
    if (msg) (this.screens['loading'].querySelector('#load-msg') as HTMLElement).textContent = msg;
  }

  setTitleInfo(p: Progress, routeText: string) {
    const s = this.screens['title'];
    (s.querySelector('#t-best') as HTMLElement).textContent = Math.round(p.bestScore).toLocaleString('en-IN');
    (s.querySelector('#t-total') as HTMLElement).textContent = rupees(p.totalMoney);
    (s.querySelector('#route-chip') as HTMLElement).textContent = routeText;
  }

  showCrash(msg: string, canContinue: boolean) {
    (this.screens['crash'].querySelector('#crash-msg') as HTMLElement).textContent = msg;
    (this.screens['crash'].querySelector('[data-act="continue"]') as HTMLElement).classList.toggle('hidden', !canContinue);
    this.show('crash');
  }

  showComplete(r: RunSummary) {
    const s = this.screens['complete'];
    (s.querySelector('#c-score') as HTMLElement).textContent = Math.round(r.score).toLocaleString('en-IN');
    (s.querySelector('#c-best') as HTMLElement).innerHTML = r.newBest ? '<span class="badge">NEW BEST</span>' : '';
    const mm = Math.floor(r.timeSec / 60);
    const ss = Math.floor(r.timeSec % 60).toString().padStart(2, '0');
    (s.querySelector('#c-ledger') as HTMLElement).innerHTML = `
      <div><span>Fares (${r.passengersCarried} passengers)</span><span>${rupees(r.fares)}</span></div>
      <div><span>Tips</span><span>${rupees(r.tips)}</span></div>
      <div><span>Horn bonus</span><span>${rupees(r.hornBonus)}</span></div>
      <div class="neg"><span>Damage &amp; penalties</span><span>− ${rupees(r.penalties)}</span></div>
      <div class="tot"><span>Earnings</span><span>${rupees(r.earnings)}</span></div>
      <div><span>Average comfort</span><span>${Math.round(r.avgComfort)}%</span></div>
      <div><span>Time</span><span>${mm}:${ss}</span></div>`;
    this.show('complete');
  }
}
