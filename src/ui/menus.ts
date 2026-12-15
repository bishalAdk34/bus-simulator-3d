import type { Progress, Settings } from '../game/save';
import { addSongs, listSongs, removeSong, type StoredSong } from '../audio/songStore';
import { rupees } from './hud';
import { BUS_ORDER, BUS_TYPES, type BusId } from '../bus/busTypes';
import { MAP_ORDER, MAPS, routeById } from '../game/maps';
import { BREAK_INFO, OPEN_ROUTES, ROUTE_ORDER } from '../game/routes';
import {
  BUS_PRICE,
  BUS_REP,
  MAX_UPGRADE,
  MEDAL_ICON,
  UPGRADE_INFO,
  UPGRADE_KINDS,
  buyBlock,
  owns,
  repairCost,
  routeLock,
  stars,
  upgradeCost,
  upgradesOf,
  wearOf,
  type Medal,
  type UpgradeKind,
} from '../game/career';

/** Card pictures: in-game screenshots, one per route / landscape (re-shoot with scripts/capture-cards.mjs). */
const CARD_IMG: Record<string, string> = {};
for (const [path, url] of Object.entries(import.meta.glob('../assets/cards/*.jpg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>)) {
  CARD_IMG[path.split('/').pop()!.replace(/\.jpg$/, '')] = url;
}

export interface RunSummary {
  fares: number;
  tips: number;
  hornBonus: number;
  penalties: number;
  fuelCost?: number;
  repairCost?: number;
  passengersCarried: number;
  avgComfort: number;
  timeSec: number;
  earnings: number;
  score: number;
  newBest: boolean;
  arrival?: string; // clock time at the destination
  route?: string;
  leftBehind?: number;
  rating?: number; // 0..5 stars for this run
  medal?: Medal | null;
  newMedal?: boolean;
  reputation?: number; // after this run
  wallet?: number; // after this run
  wear?: number; // bus health after this run
  daily?: string | null;
}

type Handler = () => void;

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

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
  onRouteSelect: (id: string) => void = () => {};
  onBuyBus: (id: BusId) => void = () => {};
  onUpgrade: (id: BusId, k: UpgradeKind) => void = () => {};
  onRepair: (id: BusId) => void = () => {};
  onDaily: () => void = () => {};
  /** The in-game song list changed (added / removed). */
  onSongsChange: (songs: StoredSong[]) => void = () => {};
  /** ▶ pressed next to a song: returns the radio label to show. */
  onPlaySong: (id: string) => string | null = () => null;
  private progress: Progress | null = null;

  constructor(private settings: Settings, private mobile: boolean) {
    this.make('loading', 'dim', `
      <div class="card" style="text-align:center">
        <div class="title"><h1>Bus Simulator 3D</h1><div class="ne">पहाडी बाटोको यात्रा</div><div class="flags"></div></div>
        <div id="load-msg" style="color:var(--ink-dim)">Building the hills…</div>
        <div class="bar"><i id="load-bar"></i></div>
      </div>`);
    this.make('title', 'title-bg', `
      <div class="card">
        <div class="title"><h1>Bus Simulator 3D</h1><div class="ne">पहाडी बाटोको यात्रा</div>
          <p>A love letter to Nepal's hill roads</p><div class="flags"></div></div>
        <div class="route-chip" id="route-chip"></div>
        <div class="menu-btns">
          <button class="btn primary" data-act="start">▶  Start Route</button>
          <div class="row2">
            <button class="btn" data-act="garage">🚌  Bus: <b id="t-busname"></b></button>
            <button class="btn" data-act="maps">🗺  Route: <b id="t-mapname"></b></button>
          </div>
          <button class="btn" data-act="daily">📅  Daily challenge <span id="t-daily" class="dim-note"></span></button>
          <div class="row2">
            <button class="btn" data-act="settings">⚙  Settings</button>
            <button class="btn" data-act="help">❔  How to drive</button>
          </div>
        </div>
        <div class="statsline">
          <div class="stat-tile" title="Money for buying buses, upgrades and repairs in the 🚌 garage. You earn it from fares on every route you finish."><small>Wallet</small><b id="t-wallet">रु 0</b></div>
          <div class="stat-tile rep" title="Reputation: how passengers rate you as a driver, from 0 to 5 stars (you start at 2.5). Every finished route pulls it towards that drive's rating: a smooth ride, arriving on time, leaving nobody behind and avoiding fines all earn stars. A crash costs 0.3 stars. Better reputation lets dealers sell you better buses and opens longer routes.">
            <small>Reputation</small><span class="rep-line"><span id="t-rep" class="rep-stars">★★★★★</span><b id="t-rep-num">0.0</b></span><small id="t-rep-next" class="rep-next"></small>
          </div>
          <div class="stat-tile" title="Your highest score on any route"><small>Best score</small><b id="t-best">0</b></div>
        </div>
      </div>
      <div class="live-tag"><i></i>LIVE · <span id="t-live"></span></div>`);
    const bars = (n: number) => `<span class="pips">${[1, 2, 3, 4, 5].map((k) => `<i class="${k <= n ? 'on' : ''}"></i>`).join('')}</span>`;
    this.make('garage', 'title-bg', `
      <div class="card garage">
        <h2>Choose your bus <span class="ne" style="opacity:.7;font-size:18px">बस छान्नुहोस्</span></h2>
        <div class="bus-cards">
          ${BUS_ORDER.map((id) => {
            const t = BUS_TYPES[id];
            return `<button class="bus-card" data-bus="${id}">
              <div class="bc-tag" data-tag="${id}"></div>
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
        <div class="g-panel" id="g-panel"></div>
        <div class="row2" style="margin-top:12px">
          <button class="btn primary" data-act="start" id="g-start">▶  Drive this bus</button>
          <button class="btn" data-act="back">Back</button>
        </div>
      </div>`);
    const routeCard = (id: string) => {
      const r = routeById(id);
      const st = r.stops;
      const short = (n: string) => n.replace(/\s*\(.*?\)/, '');
      const totalKm = st[st.length - 1].km - st[0].km;
      const mids = st.slice(1, -1);
      const breakStops = mids.filter((x) => x.break);
      const pills = breakStops.map((x) => `<span class="pill">${BREAK_INFO[x.break!].icon} ${short(x.name)}</span>`).join('');
      // a few towns on the way (the break stops already have their own pills)
      const others = mids.filter((x) => !x.break);
      const pick = others.length <= 4 ? others : [0, 1, 2, 3].map((q) => others[Math.round((q * (others.length - 1)) / 3)]);
      const via = pick.map((x) => short(x.name)).join(' · ');
      const hh = Math.floor(r.departHour);
      const depart = `${((hh + 11) % 12) + 1}:00 ${hh < 12 ? 'AM' : 'PM'}`;
      const surface = MAPS[r.baseMap]?.surface === 'gravel' ? 'Dirt road' : 'Asphalt';
      const chips = r.real
        ? `<span>${totalKm} km</span><span>${mids.length} stops</span><span>🕖 ${depart}</span>`
        : `<span>Practice · 5 km · ${surface}</span>`;
      // mini route diagram over the thumbnail: stops by real distance, breaks as icons
      const x = (km: number) => 8 + ((km - st[0].km) / Math.max(1, totalKm)) * 184;
      const diagram = r.real
        ? `<svg class="rc-line" viewBox="0 0 200 40" preserveAspectRatio="none">
            <line x1="8" y1="17" x2="192" y2="17" stroke="#fff" stroke-width="2.5" stroke-linecap="round" opacity=".9"/>
            ${st.map((p, k) => `<circle cx="${x(p.km).toFixed(1)}" cy="17" r="${k === 0 || k === st.length - 1 ? 4.2 : 2.6}" fill="${k === 0 || k === st.length - 1 ? '#ffc93c' : '#fff'}" stroke="#2a2438" stroke-width="1.2"/>`).join('')}
          </svg>
          ${breakStops.map((p) => `<span class="rc-icon" style="left:${((x(p.km) / 200) * 100).toFixed(1)}%">${BREAK_INFO[p.break!].icon}</span>`).join('')}
          <span class="rc-end l">${short(st[0].name)}</span><span class="rc-end r">${short(st[st.length - 1].name)}</span>`
        : '';
      return `<button class="bus-card map-card route-card map-${r.baseMap}" data-map="${id}" title="${r.blurb}">
        <div class="rc-lock" data-lock="${id}"></div>
        <div class="map-thumb"${CARD_IMG[id] ? ` style="background:url(${CARD_IMG[id]}) center 62% / cover no-repeat"` : ''}>${diagram}</div>
        <div class="rc-head"><div class="bc-name">${r.name}</div><div class="bc-ne ne">${r.nameNe}</div></div>
        <div class="rc-chips">${chips}</div>
        <div class="bc-blurb">${r.blurb}</div>
        <div class="rc-foot">
          ${r.real ? (via ? `<div class="rc-via"><b>via</b> ${via}</div>` : '') : `<div class="rc-via">${short(st[0].name)} → ${short(st[st.length - 1].name)}</div>`}
          ${pills ? `<div class="rc-pills">${pills}</div>` : ''}
        </div>
      </button>`;
    };
    this.make('maps', 'title-bg', `
      <div class="card garage">
        <h2>Choose a route <span class="ne" style="opacity:.7;font-size:18px">रुट छान्नुहोस्</span></h2>
        <h3 class="route-group">🚌 Real routes <span class="ne">लामो यात्रा</span></h3>
        <div class="bus-cards maps">${ROUTE_ORDER.map(routeCard).join('')}</div>
        <h3 class="route-group">🗺 Practice landscapes <span class="ne">छोटो बाटो</span></h3>
        <div class="bus-cards maps">${MAP_ORDER.map(routeCard).join('')}</div>
        <p id="map-note" style="color:var(--ink-dim);font-size:13px;margin:10px 0 0">Switching route rebuilds the world (takes a few seconds). Real routes are about 25 km of road and take 25–35 minutes.</p>
        <div class="menu-btns" style="margin-top:12px"><button class="btn" data-act="back">Back</button></div>
      </div>`);
    this.make('settings', 'dim', `
      <div class="card">
        <h2>Settings</h2>
        <div class="setting"><label>Graphics</label><div class="seg" data-key="quality">
          <button data-v="low">Low</button><button data-v="medium">Medium</button><button data-v="high">High</button></div></div>
        <div class="setting"><label>Steering (touch)</label><div class="seg" data-key="steering">
          <button data-v="buttons">Buttons</button><button data-v="wheel">Wheel</button></div></div>
        <div class="setting"><label>Gears</label><div class="seg" data-key="transmission">
          <button data-v="auto">Automatic</button><button data-v="manual">Manual</button></div></div>
        <div class="setting"><label>Departure</label><div class="seg" data-key="timeOfDay">
          <button data-v="morning">🌅 Morning</button><button data-v="afternoon">🌇 Afternoon</button><button data-v="night">🌙 Night bus</button></div></div>
        <div class="setting"><label>Volume</label><input type="range" min="0" max="1" step="0.05" id="s-vol"/></div>
        <div class="setting"><label>Bus music 📻</label><input type="range" min="0" max="1" step="0.05" id="s-music"/></div>
        <div class="songs">
          <div class="setting"><label>My songs 🎵</label>
            <button class="btn small" id="s-add-song">➕ Add songs</button>
            <input type="file" id="s-song-file" accept="audio/*,.mp3,.ogg,.m4a,.aac,.wav,.flac,.opus" multiple hidden/></div>
          <ul id="s-song-list"></ul>
          <p class="songs-note" id="s-song-note">Pick MP3s (or other audio) from your device. They are saved in this browser and play on the bus radio (📻 / G). You can also drop audio files onto the game window.</p>
        </div>
        <div class="setting"><label>Horn 📯</label><div class="seg" data-key="horn">
          <button data-v="air">Air horn</button><button data-v="tamil">Musical</button><button data-v="lorry">Lorry</button><button data-v="synth">Classic</button></div></div>
        <div class="setting"><label>Conductor voice</label><div class="seg" data-key="voice">
          <button data-v="true">On</button><button data-v="false">Subtitles only</button></div></div>
        <div class="setting"><label>FPS counter</label><div class="seg" data-key="showFps">
          <button data-v="false">Off</button><button data-v="true">On</button></div></div>
        <div class="menu-btns" style="margin-top:14px"><button class="btn primary" data-act="back">Done</button></div>
      </div>`);
    this.make('help', 'dim', `
      <div class="card">
        <h2>How to drive</h2>
        <div class="help">
          <p>Drive a real bus route, like <b>Pokhara → Kathmandu</b>, and stop at every town on the way. Pick the route with 🗺 <b>Route</b> on the title screen.</p>
          <p>🚏 <b>Bus stops:</b> pull up inside the yellow box on your lane, come to a full stop, then <b>open the doors</b> (E / 🚪). Passengers get on and off and pay fares. Close the doors before you drive away.</p>
          <p>☕ <b>Tea and khana breaks:</b> at HOTEL stops (Dumre, Muglin, Malekhu…) everyone gets off to eat. Keep the doors open and wait. When the conductor shouts <i>"hidnus hidnus!"</i> they come back, and the horn hurries them up. Drive off early and you leave people behind. Skip a meal stop and hungry passengers get grumpy (🍛 hunger bar).</p>
          <p>🧢 <b>Conductor:</b> he calls out every place as it comes (<i>"Muglin, Muglin! jharne?"</i>) and bangs on the bus to say go (<i>"jaam jaam!"</i>). Turn his voice off in Settings to keep only the subtitles.</p>
          <p>📻 <b>Radio:</b> ${this.mobile ? 'tap 📻' : 'press G or click 📻'} to cycle Off → Bus FM (madal and bansuri) → your own songs. Add your own songs in ⚙ <b>Settings → My songs</b>${this.mobile ? '' : ' or drop MP3s onto the game window'}. Passengers like music.</p>
          <p>📯 <b>Horn</b> before blind corners (yellow HORN signs): you earn a small bonus, the way real drivers do on hill roads.</p>
          <p>😊 <b>Comfort:</b> hard braking, fast corners and bumps upset passengers. Happy passengers tip more.</p>
          <p>⚙ <b>Gears:</b> automatic by default. Switch to manual in Settings, ${this.mobile ? 'by tapping the gear display, then shift with ▲ ▼' : 'with M or by pressing X / Z (up / down), 1–5, R reverse, N neutral'}. Low gears pull hard up steep ukalo and hold the bus back on descents (engine braking). Higher gears go faster but lug at low speed. Watch the rev bar: red means the redline.</p>
          <p>🛑 <b>Brakes get hot:</b> ride them all the way down a long oralo and they fade (🛑 bar turns red, smoke, longer stops). Use a low gear and let the engine hold the bus. 🌡 Lugging a high gear up a climb overheats the engine. ⛽ Petrol pumps stand just past the hotel stops and a town midway: park in the PETROL box and call the attendant to fill up, or the mechanic to patch the bus. ☕ You can stop at any chiya pasal and give everyone a tea break. A flat tyre pulls the bus sideways: stop and the conductor changes it.</p>
          <p>🚜 <b>On the road:</b> slow tractors and laden trucks go your way: honk close behind and they pull over, then overtake when nothing is coming. On one-lane stretches an oncoming truck stops nose to nose: wait or honk and it backs up to a wider spot. A rival 🚐 micro races you to stops and takes your passengers. Honk at cows, goats and dogs to shoo them off; hitting a cow costs a lot (and your reputation).</p>
          <p>🙋 <b>Passengers:</b> students pay half, 👵 elderly riders hate bumps, 📷 tourists tip well, 🌾 farmers pay extra for sacks on the roof. People wave the bus down between stops: stop beside them and open the doors. Press <b>O</b> (or tap 👥) to let the conductor pack in standing riders: more fares, but grumpier passengers and a police fine at check posts.</p>
          <p>🌧 <b>Weather and night:</b> the sky follows the bus clock. Pick a 🌙 night bus in Settings (better fares, fewer vehicles, dark roads). Monsoon rain makes the road slippery (brake earlier, corners slower); hill fog shortens what you can see, so honk early on every bend.</p>
          <p>🏦 <b>Career:</b> what you earn goes in your wallet. In the 🚌 garage buy new buses, upgrade brakes, engine and suspension, and pay for repairs (damage carries over between runs). Good runs raise your ★ reputation, which unlocks routes and buses. 📅 The daily challenge is the same road for everyone today.</p>
          <p>⚠️ Keep left (Nepal drives on the left). Oncoming trucks, jeeps and bikes use the right lane. Brake <b>before</b> the hairpins. The bus is heavy, slow uphill and fast downhill.</p>
          <p>${this.mobile ? '📱 Tap 🔑 to start the engine. Left side: steer. Right side: gas and brake. Use both thumbs together.' : '⌨️ K starts the engine (the bus starts switched off). W/S or ↑/↓ drive and brake (hold S to reverse; hold Shift for gentle gas), A/D or ←/→ steer, Space handbrake, H horn, E doors, C camera, P pause.'}</p>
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
    rh.innerHTML = `<div><div style="font-size:64px">📱↻</div><h2>Turn your phone sideways</h2><p style="color:var(--ink-dim)">Bus Simulator 3D plays in landscape.</p></div>`;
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
    on('title', 'garage', () => {
      this.refreshCareer();
      this.show('garage');
    });
    on('title', 'daily', () => this.onDaily());
    on('title', 'maps', () => this.show('maps'));
    on('maps', 'back', () => this.show('title'));
    this.screens['maps'].querySelectorAll<HTMLElement>('.map-card').forEach((b) =>
      b.addEventListener('click', () => {
        const id = b.dataset.map!;
        const lock = this.progress ? routeLock(this.progress, id) : null;
        if (lock) {
          (this.screens['maps'].querySelector('#map-note') as HTMLElement).textContent = `🔒 ${routeById(id).name}: ${lock}.`;
          return;
        }
        if (id === this.settings.route) return this.show('title');
        (this.screens['maps'].querySelector('#map-note') as HTMLElement).textContent = 'Building the new route…';
        this.settings.route = id;
        this.syncBusUi();
        setTimeout(() => this.onRouteSelect(id), 50);
      }),
    );
    on('garage', 'start', () => {
      if (this.progress && !owns(this.progress, this.settings.bus)) return;
      this.onStart();
    });
    on('garage', 'back', () => {
      // leaving the dealer without buying: go back to a bus you own
      if (this.progress && !owns(this.progress, this.settings.bus)) {
        const own = this.progress.ownedBuses.includes(this.lastOwned) ? this.lastOwned : this.progress.ownedBuses[0];
        this.settings.bus = own;
        this.syncBusUi();
        this.onBusSelect(own);
      }
      this.show('title');
    });
    this.screens['garage'].querySelector('#g-panel')!.addEventListener('click', (ev) => {
      const b = (ev.target as HTMLElement).closest<HTMLElement>('[data-g]');
      if (!b || (b as HTMLButtonElement).disabled) return;
      const id = this.settings.bus;
      const act = b.dataset.g!;
      if (act === 'buy') this.onBuyBus(id);
      else if (act === 'repair') this.onRepair(id);
      else this.onUpgrade(id, act as UpgradeKind);
    });
    this.screens['garage'].querySelectorAll<HTMLElement>('.bus-card').forEach((b) =>
      b.addEventListener('click', () => {
        const id = b.dataset.bus as BusId;
        if (this.progress && owns(this.progress, id)) this.lastOwned = id;
        this.settings.bus = id;
        this.syncBusUi();
        this.onBusSelect(id);
        this.refreshCareer();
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
    const mus = scr.querySelector('#s-music') as HTMLInputElement;
    mus.addEventListener('input', () => {
      this.settings.musicVolume = parseFloat(mus.value);
      this.onSettingsChange(this.settings);
    });
    const file = scr.querySelector('#s-song-file') as HTMLInputElement;
    scr.querySelector('#s-add-song')!.addEventListener('click', () => file.click());
    file.addEventListener('change', () => {
      const files = [...(file.files ?? [])];
      file.value = '';
      if (files.length) void this.addSongFiles(files);
    });
    scr.querySelector('#s-song-list')!.addEventListener('click', (ev) => {
      const b = (ev.target as HTMLElement).closest<HTMLButtonElement>('button[data-song]');
      if (!b) return;
      const id = b.dataset.song!;
      if (b.dataset.op === 'play') {
        const label = this.onPlaySong(id);
        if (label) this.songNote(`📻 Radio set to “${label}”. It plays while you drive.`);
      } else {
        void removeSong(id)
          .then(() => this.refreshSongs())
          .catch((e) => this.songNote(`Could not remove: ${(e as Error).message}`, true));
      }
    });
  }

  private lastOwned: BusId = 'pahadi';

  /** Give the menus the save so they can show prices, locks and medals. */
  setProgress(p: Progress) {
    this.progress = p;
    if (owns(p, this.settings.bus)) this.lastOwned = this.settings.bus;
    this.refreshCareer();
  }

  /** Redraw everything that depends on the wallet / reputation / garage. */
  refreshCareer() {
    const p = this.progress;
    if (!p) return;
    const t = this.screens['title'];
    (t.querySelector('#t-wallet') as HTMLElement).textContent = rupees(p.wallet);
    const rep = t.querySelector('#t-rep') as HTMLElement;
    rep.style.setProperty('--fill', `${Math.max(0, Math.min(5, p.reputation)) * 20}%`);
    rep.setAttribute('aria-label', `${p.reputation.toFixed(1)} out of 5 stars`);
    (t.querySelector('#t-rep-num') as HTMLElement).textContent = `${p.reputation.toFixed(1)} / 5`;
    (t.querySelector('#t-rep-next') as HTMLElement).textContent = repHint(p);
    // bus cards: owned / price / locked
    const g = this.screens['garage'];
    for (const id of BUS_ORDER) {
      const tag = g.querySelector(`[data-tag="${id}"]`) as HTMLElement;
      const own = owns(p, id);
      tag.className = `bc-tag ${own ? 'own' : p.reputation < BUS_REP[id] ? 'lock' : 'buy'}`;
      tag.textContent = own ? `✔ Yours · ${wearOf(p, id)}% health` : p.reputation < BUS_REP[id] ? `🔒 ${BUS_REP[id]}★ · ${rupees(BUS_PRICE[id])}` : rupees(BUS_PRICE[id]);
    }
    const id = this.settings.bus;
    const own = owns(p, id);
    (g.querySelector('#g-start') as HTMLButtonElement).disabled = !own;
    const panel = g.querySelector('#g-panel') as HTMLElement;
    const head = `<div class="g-wallet">Wallet <b>${rupees(p.wallet)}</b> · Reputation <b class="stars">${stars(p.reputation)}</b></div>`;
    if (!own) {
      const why = buyBlock(p, id);
      panel.innerHTML = `${head}<div class="g-row"><span>Buy the <b>${BUS_TYPES[id].name}</b> for <b>${rupees(BUS_PRICE[id])}</b></span>
        <button class="btn primary g-btn" data-g="buy" ${why ? 'disabled' : ''}>${why ?? 'Buy bus'}</button></div>`;
      return;
    }
    const wear = wearOf(p, id);
    const rc = repairCost(p, id);
    const up = upgradesOf(p, id);
    const rows = UPGRADE_KINDS.map((k) => {
      const info = UPGRADE_INFO[k];
      const cost = upgradeCost(p, id, k);
      const pips = `<span class="pips">${Array.from({ length: MAX_UPGRADE }, (_, n) => `<i class="${n < up[k] ? 'on' : ''}"></i>`).join('')}</span>`;
      const btn = cost == null ? '<button class="btn g-btn" disabled>Max</button>' : `<button class="btn g-btn" data-g="${k}" ${p.wallet < cost ? 'disabled' : ''}>Upgrade ${rupees(cost)}</button>`;
      return `<div class="g-row"><span>${info.icon} <b>${info.name}</b> ${pips} <small>${info.what}</small></span>${btn}</div>`;
    }).join('');
    const health = `<div class="g-row"><span>🔧 <b>Health</b> <span class="g-bar"><i style="width:${wear}%;background:${wear > 60 ? 'var(--leaf)' : wear > 30 ? 'var(--marigold)' : '#e5484d'}"></i></span> ${wear}%</span>
      ${wear >= 100 ? '<button class="btn g-btn" disabled>Like new</button>' : `<button class="btn g-btn" data-g="repair" ${p.wallet < 35 ? 'disabled' : ''}>Repair ${rupees(Math.min(rc, Math.floor(p.wallet / 35) * 35) || rc)}</button>`}</div>`;
    panel.innerHTML = head + health + rows;
    // route cards: locks and medals
    this.screens['maps'].querySelectorAll<HTMLElement>('[data-lock]').forEach((el) => {
      const rid = el.dataset.lock!;
      const lock = routeLock(p, rid);
      const medal = p.medals[rid];
      el.textContent = lock ? `🔒 ${lock}` : medal ? MEDAL_ICON[medal] : '';
      el.className = `rc-lock${lock ? ' locked' : medal ? ' medal' : ''}`;
      el.parentElement!.classList.toggle('locked', !!lock);
    });
  }

  setDaily(text: string) {
    (this.screens['title'].querySelector('#t-daily') as HTMLElement).textContent = text;
  }

  private syncBusUi() {
    const id = this.settings.bus;
    this.screens['garage'].querySelectorAll<HTMLElement>('.bus-card').forEach((b) => b.classList.toggle('on', b.dataset.bus === id));
    (this.screens['title'].querySelector('#t-busname') as HTMLElement).textContent = BUS_TYPES[id]?.name ?? '';
    (this.screens['title'].querySelector('#t-mapname') as HTMLElement).textContent = routeById(this.settings.route).name;
    this.screens['maps'].querySelectorAll<HTMLElement>('.map-card').forEach((b) => b.classList.toggle('on', b.dataset.map === this.settings.route));
  }

  /** Save audio files as radio songs (from the picker or a drop). Returns how many were added. */
  async addSongFiles(files: File[]): Promise<number> {
    try {
      const n = await addSongs(files);
      await this.refreshSongs();
      const skipped = files.length - n;
      this.songNote(
        n ? `Added ${n} song${n > 1 ? 's' : ''}${skipped ? ` (${skipped} non-audio file${skipped > 1 ? 's' : ''} skipped)` : ''}. Press 📻 / G to listen.` : 'Those were not audio files.',
        !n,
      );
      return n;
    } catch (e) {
      this.songNote(`Could not save songs: ${(e as Error).message}`, true);
      return 0;
    }
  }

  /** Reload the saved songs, redraw the list and tell the game. */
  async refreshSongs(): Promise<StoredSong[]> {
    let songs: StoredSong[] = [];
    try {
      songs = await listSongs();
    } catch {
      /* no IndexedDB (private mode): the folder songs still work */
    }
    const ul = this.screens['settings'].querySelector('#s-song-list') as HTMLUListElement;
    ul.innerHTML = songs.length
      ? songs
          .map(
            (sg) =>
              `<li><span class="song-name" title="${esc(sg.name)}">${esc(sg.name)}</span>` +
              `<button class="btn small" data-op="play" data-song="${sg.id}" title="Play on the bus radio">▶</button>` +
              `<button class="btn small" data-op="del" data-song="${sg.id}" title="Remove">✕</button></li>`,
          )
          .join('')
      : '<li class="empty">No songs added yet</li>';
    this.onSongsChange(songs);
    return songs;
  }

  private songNote(msg: string, bad = false) {
    const n = this.screens['settings'].querySelector('#s-song-note') as HTMLElement;
    n.textContent = msg;
    n.classList.toggle('bad', bad);
  }

  private openSettings(from: 'title' | 'pause') {
    this.settingsBack = () => this.show(from);
    this.syncSettingsUi();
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
    (scr.querySelector('#s-music') as HTMLInputElement).value = String(this.settings.musicVolume);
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

  setTitleInfo(p: Progress, routeText: string, routeTip = '') {
    const s = this.screens['title'];
    (s.querySelector('#t-best') as HTMLElement).textContent = Math.round(p.bestScore).toLocaleString('en-IN');
    const chip = s.querySelector('#route-chip') as HTMLElement;
    chip.textContent = routeText;
    chip.title = routeTip;
    this.setProgress(p);
  }

  /** Caption over the title-screen drive: where the bus is right now. */
  setLive(text: string) {
    const el = this.screens['title'].querySelector('#t-live') as HTMLElement;
    if (el.textContent !== text) el.textContent = text;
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
      ${r.fuelCost ? `<div class="neg"><span>Diesel</span><span>− ${rupees(r.fuelCost)}</span></div>` : ''}
      ${r.repairCost ? `<div class="neg"><span>Roadside repairs</span><span>− ${rupees(r.repairCost)}</span></div>` : ''}
      <div class="tot"><span>Earnings</span><span>${rupees(r.earnings)}</span></div>
      <div><span>Average comfort</span><span>${Math.round(r.avgComfort)}%</span></div>
      ${r.leftBehind ? `<div class="neg"><span>Passengers left behind at breaks</span><span>${r.leftBehind}</span></div>` : ''}
      ${r.arrival ? `<div><span>Arrived${r.route ? ` (${r.route})` : ''}</span><span>${r.arrival}</span></div>` : ''}
      <div><span>Driving time</span><span>${mm}:${ss}</span></div>
      ${r.rating != null ? `<div><span>Run rating</span><span class="stars">${stars(r.rating)}${r.medal ? ` ${MEDAL_ICON[r.medal]}${r.newMedal ? ' new!' : ''}` : ''}</span></div>` : ''}
      ${r.reputation != null ? `<div><span>Reputation</span><span class="stars">${stars(r.reputation)} ${r.reputation.toFixed(1)}</span></div>` : ''}
      ${r.wear != null ? `<div><span>Bus health</span><span>${Math.round(r.wear)}%${r.wear < 60 ? ' · repair in the garage' : ''}</span></div>` : ''}
      ${r.wallet != null ? `<div class="tot"><span>Wallet</span><span>${rupees(r.wallet)}</span></div>` : ''}
      ${r.daily ? `<div><span>📅 Daily challenge</span><span>${r.daily}</span></div>` : ''}`;
    this.show('complete');
  }
}

/** One line under the reputation stars: what the next star level unlocks. */
function repHint(p: Progress): string {
  const unlocks: { at: number; what: string; runs?: number }[] = [
    ...BUS_ORDER.filter((id) => BUS_REP[id] > 0).map((id) => ({ at: BUS_REP[id], what: BUS_TYPES[id].name })),
    // routes after the fourth also need 3★ (see routeLock)
    ...ROUTE_ORDER.slice(OPEN_ROUTES + 1).map((id) => ({ at: 3, what: routeById(id).name, runs: 4 })),
  ];
  const next = unlocks.filter((u) => u.at > p.reputation).sort((a, b) => a.at - b.at)[0];
  if (!next) return 'Top driver: everything unlocked';
  const runs = next.runs && p.routesCompleted < next.runs ? ` + ${next.runs} routes` : '';
  return `${next.at}★${runs} opens ${next.what}`;
}
