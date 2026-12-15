import * as THREE from 'three';
import { slug } from './routes';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CONFIG, type Quality } from './config';
import { RoadPath } from '../road/RoadPath';
import { World } from '../scenery/World';
import { Sky, PRESETS, NIGHT, blendPreset, skyAt, type TimePreset } from '../scenery/sky';
import { RainFx } from '../scenery/rain';
import { roadMaterial } from '../road/roadMesh';
import { setVehicleLights } from '../traffic/vehicles';
import { Weather, WEATHER_INFO, type WeatherKind } from './weather';
import { PAX, type PaxType } from './stops';
import { Mountains } from '../scenery/mountains';
import { decorateGrass, decorateTrees } from '../scenery/trees';
import { decorateVillages } from '../scenery/village';
import { decorateChowks } from '../scenery/chowk';
import { decorateLandmarks } from '../scenery/landmarks';
import { decorateSetPieces } from '../scenery/setpieces';
import { Hazards } from './hazards';
import { decorateProps, flagTime } from '../scenery/props';
import { WaterFx } from '../scenery/water';
import { DustFx } from '../scenery/dust';
import { decorateTea } from '../scenery/tea';
import { Bus, type BusEvent } from '../bus/Bus';
import { CrashFx } from '../bus/damage';
import { groundH } from '../scenery/ground';
import { Input } from './input';
import { CameraRig } from './cameras';
import type { HornId } from '../audio/AudioEngine';
import { StopManager } from './stops';
import { Traffic } from '../traffic/Traffic';
import { Hud, rupees, type ServiceItem } from '../ui/hud';
import { TouchControls } from '../ui/touch';
import { Menus, type RunSummary } from '../ui/menus';
import { FpsMeter } from '../ui/fps';
import { AudioEngine } from '../audio/AudioEngine';
import { isMobile, loadProgress, loadSettings, saveProgress, saveSettings, type Progress, type Settings } from './save';
import { clamp } from '../utils/noise';
import { BUS_TYPES, type BusId } from '../bus/busTypes';
import { activeMap, activeRoadNo, activeRoute, setActiveRoute } from './maps';
import { BREAK_INFO } from './routes';
import { Conductor } from './conductor';
import { Radio } from '../audio/Radio';
import type { DriveInput } from '../bus/Bus';
import { Autopilot } from './autopilot';
import {
  TOW_WEAR,
  awardMedal,
  buyBus,
  buyUpgrade,
  crashReputation,
  dailyFromUrl,
  dailyRoad,
  medalFor,
  owns,
  repair,
  runRating,
  todayKey,
  updateReputation,
  upgradeMuls,
  upgradesOf,
  wearOf,
} from './career';
import { AttractDirector } from './attract';
import { TitleVideo } from '../ui/titleVideo';
import { Look } from '../scenery/look';
import { ServiceMarkers } from '../scenery/serviceMarkers';
import { foodLabel, pumpStopSet, SERVICE_SPOTS, serviceStops } from './services';
import { PumpCrew } from './pumpCrew';

const AUTOSTART = 'pahadi-bus.autostart';

type State = 'loading' | 'menu' | 'playing' | 'paused' | 'crashed' | 'complete';

interface RunStats {
  fares: number;
  tips: number;
  hornBonus: number;
  penalties: number;
  comfort: number;
  comfortSum: number;
  time: number;
  honked: Set<number>;
  doorsWarned: boolean;
  fell: boolean;
  extraMin: number; // clock minutes from breaks and waiting at stops
  hunger: number; // 0..100
  lastClock: number; // minutes since midnight, last frame
  lastBreakIdx: number; // stop index of the last tea / khana break taken
  musicAskedAt: number; // run time a passenger asked for music
  leftBehind: number;
  cowHit: boolean;
  fuelCost: number;
  repairCost: number; // roadside mechanic at the ⛽ stops
  tyreT: number; // seconds the conductor has spent on the current flat
  emptyT: number; // seconds stood still with a dry tank
  fuelWarned: boolean;
  pumpToast: number; // stop index we last announced a pump at
  job: { fuel: boolean; fix: boolean; fuelPaid: number; fixPaid: number }; // work under way at a petrol pump, and its bill so far
}

export class Game {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  path: RoadPath;
  world: World;
  sky: Sky;
  mountains: Mountains;
  bus: Bus;
  input = new Input();
  rig: CameraRig;
  stops: StopManager;
  traffic: Traffic;
  hud: Hud;
  touch: TouchControls;
  menus: Menus;
  fpsMeter: FpsMeter;
  audio = new AudioEngine();
  waterFx = new WaterFx();
  dust!: DustFx;
  conductor = new Conductor();
  hazards!: Hazards;
  radio: Radio;
  autopilot: Autopilot;
  private prevAutoGear = true;
  private calledApproach = -1;
  private driven = false; // a run has been started on this world
  private radioHintShown = false;
  private cowWarnAt = -1e9;
  private keyHintAt = -1e9;
  private chowkWarned = new Set<object>();
  private crashMsg: string | null = null;
  private crashFx: CrashFx;
  private stuckT = 0;
  private stuckHinted = false;
  settings: Settings;
  progress: Progress;
  mobile: boolean;
  state: State = 'loading';
  run!: RunStats;
  private clock = new THREE.Timer();
  private busEvents: BusEvent[] = [];
  private attractAngle = 0;
  /** projection shift: garage = bus above the picker card, title = bus right of the menu column */
  private viewShift: '' | 'garage' | 'title' = '';
  debugCam = false;
  private lastHorn: HornId | '' = '';
  private look: OrbitControls | null = null; // V: free look-around camera (orbit / pan / zoom)
  private daily: string | null = null; // YYYY-MM-DD when this page is the daily challenge
  private pumps = new Set<number>(); // stop indices with a petrol pump
  private crew: PumpCrew; // attendant and mechanic at the pumps
  private markers: ServiceMarkers; // yellow pins over chai / khaja / petrol / mechanic
  weather = new Weather();
  private rainFx: RainFx;
  private fogBase = 950; // fog far for the quality setting and landscape
  private skyT = 0; // seconds since the sky was last recomputed
  private hazeT = 0;
  private lastHaze = '';
  night = 0; // 0 day .. 1 full night
  private wiperT = 0;
  private wasNight = false;
  private readonly baseTraffic = CONFIG.traffic.density;
  private readonly baseFare = CONFIG.gameplay.farePerRealKm;
  /** title screen: the bus drives itself behind the menu while a director cuts between shots */
  private attract!: AttractDirector;
  private titleAuto!: Autopilot;
  private attractT = 0;
  private attractStuck = 0;
  private attractFade = 0; // >0: fading to black before the respawn
  private wasGarage = false;
  /** sky hour on the title screen (null while driving) */
  private titleHour: number | null = null;
  /** looping aerial video behind the title menu (the 3D world is not drawn under it) */
  private titleVideo: TitleVideo;
  /** ?title=record: the frozen-clock aerial shot that scripts/record-title.mjs films */
  private titleRec = false;
  /** PBR materials, sky lighting, AO and grade (see scenery/look.ts) */
  gfx!: Look;

  constructor(container: HTMLElement) {
    this.settings = loadSettings();
    this.progress = loadProgress();
    this.mobile = isMobile();
    // a fresh road every run: ?road=N replays a particular one
    let road = Math.floor(Math.random() * 99999) + 1;
    try {
      const q = new URLSearchParams(location.search).get('road');
      if (q && +q > 0) road = Math.floor(+q);
    } catch {
      /* ignore */
    }
    this.daily = dailyFromUrl();
    if (!owns(this.progress, this.settings.bus)) this.settings.bus = 'pahadi';
    setActiveRoute(this.settings.route, road); // must happen before the road and world are generated
    document.body.classList.toggle('mobile', this.mobile);

    this.renderer = new THREE.WebGLRenderer({ antialias: !this.mobile, powerPreference: 'high-performance' });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // filmic response: brighter highlights roll off softly, shadows keep colour
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.3;
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(CONFIG.camera.fov, window.innerWidth / window.innerHeight, 0.15, 10000);
    this.scene.fog = new THREE.Fog('#c8dbe3', 140, 950);

    this.path = new RoadPath();
    this.sky = new Sky(this.scene);
    this.gfx = new Look(this.renderer, this.scene, this.camera, this.sky);
    this.mountains = new Mountains(CONFIG.seed, this.settings.quality === 'low' ? 0.6 : 1);
    this.scene.add(this.mountains.group);

    this.world = new World(this.path, this.scene);
    this.world.decorators.push(decorateTrees, decorateGrass, decorateTea, decorateVillages, decorateChowks, decorateLandmarks, decorateSetPieces, decorateProps, this.waterFx.decorate);
    this.bus = new Bus(this.path, this.settings.bus, upgradesOf(this.progress, this.settings.bus));
    this.scene.add(this.bus.model.root);
    this.stops = new StopManager(this.path, this.scene);
    this.markers = new ServiceMarkers(this.path, this.scene);
    this.crew = new PumpCrew(this.path, this.scene);
    this.hazards = new Hazards(this.path);
    this.traffic = new Traffic(this.path, this.scene);
    this.autopilot = new Autopilot(this.path, this.stops, this.traffic);
    this.autopilot.holdAtStop = () => this.run.job.fuel || this.run.job.fix;
    // pull up at the pump instead of the stop box when the bus needs it (passengers come over there)
    this.autopilot.parkAt = (k) => this.path.stops[k].s + (this.pumps.has(k) && (this.bus.fuel < 0.7 || this.needsFix) ? SERVICE_SPOTS.pump : 0);
    this.dust = new DustFx(this.scene);
    this.crashFx = new CrashFx(this.scene);
    this.rainFx = new RainFx(this.scene);
    this.dust.enabled = activeMap().surface === 'gravel';
    this.rig = new CameraRig(this.camera, this.path);
    this.attract = new AttractDirector(this.camera, this.path, container);
    this.titleVideo = new TitleVideo(container);
    try {
      this.titleRec = new URLSearchParams(location.search).get('title') === 'record';
    } catch {
      /* ignore */
    }
    this.attract.aerialOnly = this.titleRec;
    this.titleAuto = new Autopilot(this.path, this.stops, this.traffic);
    this.titleAuto.cruise = true;
    this.titleAuto.on = true;
    if (!this.mobile) this.rig.attachMouse(this.renderer.domElement);

    this.hud = new Hud();
    {
      const L = this.path.length;
      const N = 160;
      const heights = Array.from({ length: N }, (_, i) => this.path.heightAt((i / (N - 1)) * L));
      const svc = new Map(serviceStops(this.path).map((x) => [x.index, x]));
      this.hud.setRoute(
        heights,
        this.path.stops.slice(1).map((st, k) => ({ f: st.s / L, name: `${st.name} · ${Math.round(st.km)} km`, services: svc.get(k + 1) })),
      );
    }
    this.hud.onCamera = () => this.input.fire('camera');
    this.hud.onPause = () => this.input.fire('pause');
    this.hud.onGearMode = () => this.input.fire('gearMode');
    this.hud.onRadio = () => this.input.fire('radio');
    this.hud.onSkipBreak = () => this.input.fire('skipBreak');
    this.hud.onAutopilot = () => this.input.fire('autopilot');
    this.hud.onOverload = () => this.input.fire('overload');
    this.hud.onIgnition = () => this.input.fire('ignition');
    this.hud.onService = (id) => this.input.fire(id);
    this.radio = new Radio(this.audio);
    this.conductor.onShow = (who, ne, roman) => this.hud.say(who, ne, roman);
    this.conductor.onHide = () => this.hud.hideSay();
    this.touch = new TouchControls(this.input);
    this.fpsMeter = new FpsMeter();
    this.menus = new Menus(this.settings, this.mobile);
    this.wireMenus();

    this.applySettings();
    this.resetRun();
    this.bus.reset(this.path.stops[0].s + 10);
    this.hud.setVisible(false);
    this.touch.setVisible(false);
    this.menus.show('loading');

    window.addEventListener('resize', () => this.onResize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'playing') this.pause();
    });
    // recording the title video: once the menu is up, frames only advance when the recorder steps them
    this.renderer.setAnimationLoop(() => {
      if (!(this.titleRec && this.state === 'menu')) this.frame();
    });

    const focus = this.bus.model.root.position.clone();
    void this.world
      .prebuildAsync(focus, this.mobile ? 420 : 650, (f) => this.menus.setLoading(f))
      .then(() => {
        this.toMenu();
        if (this.titleRec) {
          (window as unknown as { titleRec: unknown }).titleRec = {
            ready: true,
            /** advance n frames of exactly 1/30 s */
            step: (n = 1) => {
              for (let k = 0; k < n; k++) this.frame(1 / 30);
            },
            /** start the aerial shot over from where the bus is now */
            aim: () => this.attract.reset(this.bus),
            info: () => ({ s: Math.round(this.bus.s), speed: +this.bus.speed.toFixed(1), state: this.bus.state }),
          };
          return;
        }
        // "Drive again" reloaded the page for a new road: go straight into the run
        let auto = false;
        try {
          auto = sessionStorage.getItem(AUTOSTART) === '1';
          sessionStorage.removeItem(AUTOSTART);
        } catch {
          /* ignore */
        }
        if (auto) {
          // audio needs a user gesture after a reload: resume on the first key / tap
          const wake = () => {
            this.audio.start();
            this.audio.resume();
            window.removeEventListener('pointerdown', wake);
            window.removeEventListener('keydown', wake);
          };
          window.addEventListener('pointerdown', wake);
          window.addEventListener('keydown', wake);
          this.startRun();
        }
      });
  }

  // ---------------- settings ----------------
  private applySettings() {
    const s = this.settings;
    this.applyQuality(s.quality);
    this.updateSky(0, true);
    this.audio.setVolume(s.volume);
    if (s.horn !== this.lastHorn) {
      this.audio.setHorn(s.horn);
      if (this.lastHorn) this.audio.previewHorn(); // picked a new one in Settings: let them hear it
      this.lastHorn = s.horn;
    }
    this.radio.setVolume(s.musicVolume);
    this.conductor.voice = s.voice;
    this.conductor.volume = Math.min(1, 0.3 + s.volume);
    this.touch.setMode(s.steering);
    this.bus.autoGear = s.transmission !== 'manual';
    this.touch.setManual(!this.bus.autoGear);
    this.fpsMeter.setVisible(s.showFps);
  }

  private applyQuality(q: Quality) {
    const G = CONFIG.graphics[q];
    const cap = this.mobile ? CONFIG.graphics.mobilePixelRatioCap : 2;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, G.pixelRatio, cap));
    const sh = G.shadows;
    if (this.renderer.shadowMap.enabled !== sh) {
      this.renderer.shadowMap.enabled = sh;
      this.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        if (m) (Array.isArray(m) ? m : [m]).forEach((x) => (x.needsUpdate = true));
      });
    }
    this.sky.sun.castShadow = sh;
    if (sh && this.sky.sun.shadow.mapSize.x !== G.shadowMapSize) {
      this.sky.sun.shadow.map?.dispose();
      (this.sky.sun.shadow as { map: THREE.WebGLRenderTarget | null }).map = null;
      this.sky.sun.shadow.mapSize.set(G.shadowMapSize, G.shadowMapSize);
    }
    this.world.setQuality(G.drawDistance, G.treeDensity, sh);
    this.fogBase = G.fogFar * activeMap().fogMul;
    const fog = this.scene.fog as THREE.Fog;
    fog.far = this.fogBase;
    fog.near = fog.far * 0.14;
    if (this.sky) this.updateSky(0, true);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.gfx?.setQuality(q);
    this.gfx?.setSize(window.innerWidth, window.innerHeight);
  }

  private wireMenus() {
    const m = this.menus;
    m.onStart = () => this.startRun();
    m.onResume = () => this.resume();
    m.onRestart = () => this.startRun();
    m.onMenu = () => this.toMenu();
    m.onContinueFromStop = () => this.continueFromStop();
    m.onSongsChange = (songs) => {
      this.radio.setUserSongs(songs);
      if (this.state === 'playing') this.hud.setRadio(this.radio.label);
    };
    m.onPlaySong = (id) => {
      this.audio.start(); // the click is a user gesture: audio may start now
      this.audio.resume();
      const label = this.radio.playUserSong(id);
      if (this.state !== 'playing') this.radio.suspend(); // plays once you're driving
      this.hud.setRadio(label);
      return label;
    };
    void m.refreshSongs();
    this.wireSongDrop();
    m.onBusSelect = (id) => this.setBus(id);
    m.onRouteSelect = (id) => this.setRoute(id);
    m.onBuyBus = (id) => {
      if (buyBus(this.progress, id)) {
        saveProgress(this.progress);
        this.audio.coin();
        this.setBus(id);
      }
      m.refreshCareer();
    };
    m.onUpgrade = (id, k) => {
      if (buyUpgrade(this.progress, id, k)) {
        saveProgress(this.progress);
        this.audio.coin();
        if (id === this.bus.typeId) this.bus.applyUpgrades(upgradesOf(this.progress, id));
      }
      m.refreshCareer();
    };
    m.onRepair = (id) => {
      if (repair(this.progress, id) > 0) {
        saveProgress(this.progress);
        this.audio.coin();
      }
      m.refreshCareer();
    };
    m.onDaily = () => this.startDaily();
    m.setProgress(this.progress);
    m.onSettingsChange = (s) => {
      this.settings = s;
      saveSettings(s);
      this.applySettings();
    };
  }

  /** Swap the bus (from the picker). Physics numbers and the model both change. */
  private setBus(id: BusId) {
    this.settings.bus = id;
    saveSettings(this.settings);
    this.scene.remove(this.bus.model.root);
    this.bus.setType(id, upgradesOf(this.progress, id));
    this.scene.add(this.bus.model.root);
    this.bus.reset(this.path.stops[0].s + 10);
    this.updateSky(0, true);
  }

  /** Changing the route regenerates everything: save and reload the page. */
  private setRoute(id: string) {
    if (id === activeRoute().id && !this.daily) return;
    this.settings.route = id;
    saveSettings(this.settings);
    // a new route is a normal run: drop ?road / ?daily so it gets a fresh road
    const q = new URLSearchParams(location.search);
    q.delete('road');
    q.delete('daily');
    const qs = q.toString();
    location.href = location.pathname + (qs ? `?${qs}` : '');
  }

  /** 📅 Daily challenge: today's road for this route, the same for everyone. */
  private startDaily() {
    if (this.daily) {
      // already on the daily road: the button leaves it for a normal run
      const q = new URLSearchParams(location.search);
      q.delete('road');
      q.delete('daily');
      const qs = q.toString();
      location.href = location.pathname + (qs ? `?${qs}` : '');
      return;
    }
    const date = todayKey();
    const road = dailyRoad(date, activeRoute().id);
    try {
      sessionStorage.setItem(AUTOSTART, '1');
    } catch {
      /* ignore */
    }
    this.menus.show('loading');
    this.menus.setLoading(0, 'Building today’s road…');
    location.href = `${location.pathname}?road=${road}&daily=${date}`;
  }

  private get dailyKey() {
    return this.daily ? `daily-${this.daily}-${activeRoute().id}` : null;
  }

  private get comfortMul() {
    return (BUS_TYPES[this.bus.typeId]?.comfortMul ?? 1) * upgradeMuls(upgradesOf(this.progress, this.bus.typeId)).comfort;
  }

  // ---------------- state changes ----------------
  private resetRun() {
    this.chowkWarned.clear();
    this.crashMsg = null;
    this.crashFx?.clear();
    this.cowWarnAt = -1e9;
    this.run = {
      fares: 0,
      tips: 0,
      hornBonus: 0,
      penalties: 0,
      comfort: 100,
      comfortSum: 0,
      time: 0,
      honked: new Set(),
      doorsWarned: false,
      fell: false,
      extraMin: 0,
      hunger: 15,
      lastClock: this.departHour * 60,
      lastBreakIdx: -1,
      musicAskedAt: -1e9,
      leftBehind: 0,
      cowHit: false,
      fuelCost: 0,
      repairCost: 0,
      tyreT: 0,
      emptyT: 0,
      fuelWarned: false,
      pumpToast: -1,
      job: { fuel: false, fix: false, fuelPaid: 0, fixPaid: 0 },
    };
    this.calledApproach = -1;
  }

  /** In-game clock (minutes since midnight): real distance at the route's pace, plus breaks. */
  private get clockMin(): number {
    const r = activeRoute();
    const st = this.path.stops;
    const totalKm = Math.max(1, st[st.length - 1].km - st[0].km);
    const perKm = (r.driveHours * 60) / totalKm;
    return this.departHour * 60 + (this.path.realKmAt(this.bus.s) - st[0].km) * perKm + this.run.extraMin;
  }

  private clockText(min = this.clockMin): string {
    const m = Math.floor(min) % (24 * 60);
    const h = Math.floor(m / 60);
    const mm = String(m % 60).padStart(2, '0');
    return `${((h + 11) % 12) + 1}:${mm} ${h < 12 ? 'AM' : 'PM'}`;
  }

  private get destStop() {
    return this.path.stops[this.path.stops.length - 1];
  }

  private get money() {
    return this.run.fares + this.run.tips + this.run.hornBonus - this.run.penalties - this.run.fuelCost - this.run.repairCost;
  }

  private toMenu() {
    this.crashMsg = null;
    this.crashFx?.clear();
    this.state = 'menu';
    this.setAutopilot(false);
    this.stops.reset();
    // golden morning, a bright day or late-afternoon light behind the title
    this.titleHour = this.titleRec ? 9.5 : [7.2, 9.5, 16.9][Math.floor(Math.random() * 3)];
    this.startAttract();
    this.rig.mode = 'chase';
    this.hud.setVisible(false);
    this.touch.setVisible(false);
    this.conductor.clear();
    this.radio.off();
    this.hud.setRadio(null);
    this.hud.setBreak(null);
    this.hud.setServices([]);
    this.crew.clear();
    this.weather.set('clear', true);
    this.audio.setRain(0);
    this.updateSky(0, true);
    const st = this.path.stops;
    const r = activeRoute();
    const breaks = st.filter((x) => x.break).length;
    const realKm = st[st.length - 1].km - st[0].km;
    this.menus.setTitleInfo(
      this.progress,
      `${this.daily ? '📅 DAILY CHALLENGE · ' : ''}${r.name} · ${r.real ? `${realKm} km real road` : 'practice'} · ${st.length - 2} stops${breaks ? ` · ${breaks} tea/khana breaks` : ''} · departs ${this.clockText(this.departHour * 60)}${this.settings.timeOfDay === 'night' ? ' 🌙 night bus' : ''}`,
      // the road number is the seed of this run's generated road: handy for replaying one, not for the menu
      `Road #${activeRoadNo()}: the bends, climbs and villages are generated fresh for each trip. Add ?road=${activeRoadNo()} to the address to drive this exact road again.`,
    );
    const dk = `daily-${todayKey()}-${r.id}`;
    const db = this.progress.bestByRoute[dk];
    this.menus.setDaily(this.daily ? '· playing now (tap to leave)' : db ? `· today's best ${Math.round(db).toLocaleString('en-IN')}` : `· ${r.name}`);
    this.menus.show('title');
    this.audio.idle();
  }

  private startRun() {
    // every run after the first gets a brand-new road: rebuild the world
    if (this.driven) {
      try {
        sessionStorage.setItem(AUTOSTART, '1');
      } catch {
        /* ignore */
      }
      this.menus.show('loading');
      this.menus.setLoading(0, 'Building a new road…');
      location.reload();
      return;
    }
    this.driven = true;
    this.titleHour = null;
    this.attract.setFade(false);
    if (!owns(this.progress, this.bus.typeId)) this.setBus(this.progress.ownedBuses[0]);
    this.setViewShift('');
    this.audio.start();
    this.audio.resume();
    if (this.mobile) {
      try {
        void document.documentElement.requestFullscreen?.().catch(() => {});
        (screen.orientation as unknown as { lock?: (o: string) => Promise<void> })?.lock?.('landscape').catch(() => {});
      } catch {
        /* optional */
      }
    }
    this.resetRun();
    this.traffic.clear();
    this.stops.reset();
    this.bus.reset(this.path.stops[0].s + 10);
    this.bus.autoGear = this.settings.transmission !== 'manual'; // the title drive used the automatic box
    this.jumpToStopFromUrl();
    this.bus.health = wearOf(this.progress, this.bus.typeId); // damage carries over until you pay for repairs
    this.hud.resetHealth();
    this.bus.fuel = 1;
    this.bus.tankRange = Math.max(CONFIG.mechanics.tankMinRange, this.path.length * CONFIG.mechanics.tankRangeFrac);
    this.pumps = this.pumpStops();
    this.stops.overload = false;
    this.startWeather();
    CONFIG.gameplay.farePerRealKm = this.baseFare * (this.settings.timeOfDay === 'night' ? 1 + CONFIG.weather.nightFareBonus : 1);
    this.hazards.reset(this.bus.s);
    this.rig.mode = 'chase';
    this.rig.snap(this.bus);
    this.state = 'playing';
    this.menus.show(null);
    this.hud.setVisible(true);
    this.touch.setVisible(this.mobile);
    this.hud.toast(`Next stop: ${this.path.stops[1].name}`, 'info');
    if (this.bus.health < 50) setTimeout(() => this.state === 'playing' && this.hud.toast(`🔧 Bus at ${Math.round(this.bus.health)}% health: a mechanic at the ⛽🔧 stops can patch it up`, 'bad', 3500), 2500);
    this.hud.setBreak(null);
    this.conductor.clear();
    this.conductor.say('depart', { dest: this.destStop }, { prio: 3 });
    this.radio.resume(); // un-stick a radio paused in the last run, or start a song picked in Settings
    this.hud.setRadio(this.radio.label);
    this.announceLeg(0);
    this.autopilot.reset();
    let watch = false;
    try {
      const q = new URLSearchParams(location.search);
      watch = q.has('autopilot') || q.has('ai');
    } catch {
      /* ignore */
    }
    if (watch) this.setAutopilot(true);
    else if (this.autopilot.on) this.setAutopilot(false);
  }

  /** I / 🤖: the bot drives (steering, pedals, doors, horn). Uses the automatic gearbox while on. */
  private setAutopilot(on: boolean) {
    if (on === this.autopilot.on) return;
    this.autopilot.on = on;
    this.autopilot.reset();
    if (on) {
      this.prevAutoGear = this.bus.autoGear;
      this.bus.autoGear = true;
      if (this.bus.gear <= 0) this.bus.shiftTo(1);
      this.bus.startEngineNow();
    } else this.bus.autoGear = this.prevAutoGear;
    this.hud.setAutopilot(on ? '' : null);
    if (this.state === 'playing') this.hud.toast(on ? '🤖 Autopilot ON: sit back and watch (I to take over)' : '🤖 Autopilot OFF: you drive', 'info', 2600);
  }

  /**
   * Dev / sightseeing: `?at=muglin` starts the route a little before that stop
   * (matched by name, e.g. ?at=kurintar, ?at=kalanki) so a place can be looked at
   * without driving there.
   */
  private jumpToStopFromUrl() {
    let at: string | null = null;
    try {
      at = new URLSearchParams(location.search).get('at');
    } catch {
      /* ignore */
    }
    if (!at) return;
    const key = slug(at);
    const idx = this.path.stops.findIndex((st, k) => k > 0 && slug(st.name).startsWith(key));
    if (idx < 1) {
      this.hud.toast(`No stop called "${at}" on this route`, 'bad');
      return;
    }
    const st = this.path.stops[idx];
    this.stops.resumeAt(idx - 1); // earlier stops don't fire "missed"
    this.calledApproach = -1;
    this.bus.reset(Math.max(this.path.stops[idx - 1].s + 14, st.s - 260));
    this.hud.toast(`⏩ Jumped to ${st.name}. Press V to look around`, 'info', 4000);
  }

  /** V: orbit camera around the bus. Drag = rotate, right-drag = pan, wheel = zoom. V again = back to driving view. */
  private toggleLook() {
    if (this.look) {
      this.look.dispose();
      this.look = null;
      this.rig.mouseOn = true;
      this.rig.snap(this.bus);
      this.hud.toast('🎥 Back to driving view', 'info');
      return;
    }
    const c = new OrbitControls(this.camera, this.renderer.domElement);
    const b = this.bus.model.root.position;
    c.target.set(b.x, b.y + 2, b.z);
    c.enableDamping = true;
    c.maxDistance = 500;
    c.maxPolarAngle = Math.PI * 0.495;
    c.screenSpacePanning = false; // pan along the ground
    this.bus.model.exterior.visible = true;
    this.bus.model.interior.visible = true;
    this.bus.model.saloon.driver.visible = true;
    for (const w of this.bus.model.wheels) w.visible = true;
    if (this.camera.fov !== CONFIG.camera.fov) {
      this.camera.fov = CONFIG.camera.fov;
      this.camera.updateProjectionMatrix();
    }
    c.update();
    this.look = c;
    this.rig.mouseOn = false;
    this.hud.toast(this.mobile ? '👁 Look around: drag, pinch to zoom, two fingers to move' : '👁 Look around: drag to turn, right-drag to move, wheel to zoom. V to go back', 'info', 5000);
  }

  private pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.menus.show('pause');
    this.touch.setVisible(false);
    this.audio.suspend();
    this.radio.suspend();
    this.conductor.pause();
  }

  private resume() {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.menus.show(null);
    this.touch.setVisible(this.mobile);
    this.audio.resume();
    this.radio.resume();
    this.conductor.resume();
    this.clock.update();
  }

  private crash(msg: string) {
    if (this.state !== 'playing') return;
    this.state = 'crashed';
    this.touch.setVisible(false);
    this.hud.prompt(null);
    this.audio.idle();
    const canContinue = this.stops.next - 1 >= 0;
    // towed home: the bus comes back battered and word gets around
    this.progress.busWear[this.bus.typeId] = Math.min(wearOf(this.progress, this.bus.typeId), TOW_WEAR);
    crashReputation(this.progress);
    saveProgress(this.progress);
    setTimeout(() => {
      if (this.state === 'crashed') this.menus.showCrash(msg, canContinue);
    }, 1600);
  }

  private continueFromStop() {
    this.chowkWarned.clear();
    this.crashMsg = null;
    this.crashFx?.clear();
    const idx = Math.max(0, this.stops.next - 1);
    const st = this.path.stops[idx];
    this.run.penalties += 500;
    this.run.fell = false;
    this.stops.resumeAt(idx);
    this.traffic.clear();
    this.bus.reset(st.s + 14);
    this.autopilot.reset();
    this.hazards.reset(this.bus.s);
    this.rig.snap(this.bus);
    this.run.comfort = Math.max(this.run.comfort, 60);
    this.conductor.clear();
    this.hud.setBreak(null);
    this.state = 'playing';
    this.menus.show(null);
    this.touch.setVisible(this.mobile);
    this.hud.toast('Repairs: −रु 500', 'bad');
  }

  private finishRoute() {
    this.state = 'complete';
    this.touch.setVisible(false);
    this.hud.prompt(null);
    this.audio.chime();
    const r = this.run;
    const avg = r.time > 0 ? r.comfortSum / r.time : r.comfort;
    const earnings = this.money;
    // time bonus: ~2.4 min of play per game km is par (5 km practice = 12 min)
    const par = (this.path.length / 1000) * 144;
    const score = Math.max(0, Math.round(earnings + avg * 12 + this.bus.health * 6 + Math.max(0, par - r.time) * 2 - r.leftBehind * 150));
    const rid = activeRoute().id;
    const bestKey = this.dailyKey ?? rid;
    const prevBest = this.progress.bestByRoute?.[bestKey] ?? 0;
    const newBest = score > prevBest;
    this.progress.bestByRoute = { ...(this.progress.bestByRoute ?? {}), [bestKey]: Math.max(prevBest, score) };
    this.progress.bestScore = Math.max(this.progress.bestScore, score);
    // career: rating, reputation, medal, wallet, wear
    const rating = Math.max(0, runRating(avg, r.time <= par, r.leftBehind, r.penalties) - (r.cowHit ? 1 : 0)); // word travels fast
    updateReputation(this.progress, rating);
    const medal = medalFor(rating);
    const newMedal = awardMedal(this.progress, rid, medal);
    this.progress.wallet = Math.max(0, this.progress.wallet + earnings);
    this.progress.busWear[this.bus.typeId] = Math.max(0, Math.round(this.bus.health));
    this.hud.setBreak(null);
    this.hud.setServices([]);
    this.conductor.say('final', { dest: this.destStop }, { prio: 5, cooldown: 60 });
    this.audio.slap(2);
    this.progress.totalMoney += Math.max(0, earnings);
    this.progress.routesCompleted++;
    saveProgress(this.progress);
    const summary: RunSummary = {
      fares: r.fares,
      tips: r.tips,
      hornBonus: r.hornBonus,
      penalties: r.penalties,
      fuelCost: r.fuelCost,
      repairCost: r.repairCost,
      passengersCarried: this.stops.carried,
      avgComfort: avg,
      timeSec: r.time,
      earnings,
      score,
      newBest,
      arrival: this.clockText(),
      route: activeRoute().name,
      leftBehind: r.leftBehind,
      rating,
      medal,
      newMedal,
      reputation: this.progress.reputation,
      wallet: this.progress.wallet,
      wear: this.bus.health,
      daily: this.daily,
    };
    setTimeout(() => this.menus.showComplete(summary), 900);
  }

  private onResize() {
    if (this.viewShift) {
      this.viewShift = ''; // re-applied next frame with the new size
      this.camera.clearViewOffset();
    }
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.gfx.setSize(window.innerWidth, window.innerHeight);
  }

  // ---------------- main loop ----------------
  private frame(fixedDt?: number) {
    this.clock.update();
    const dt = fixedDt ?? Math.min(this.clock.getDelta(), 1 / 20);
    const actions = this.input.consume();

    // title menu: the looping aerial video covers the screen, so nothing is simulated or drawn
    const onTitle = this.state === 'menu' && this.menus.current !== 'garage' && !this.titleRec;
    this.titleVideo.setVisible(onTitle);
    this.fpsMeter.idle(onTitle);
    if (onTitle) {
      this.wasGarage = false;
      return;
    }

    if (this.state === 'playing' || this.state === 'complete') this.conductor.update(dt);
    if (this.state === 'playing') this.updatePlaying(dt, actions);
    else {
      if (actions.includes('pause') && this.state === 'paused') this.resume();
      if (this.state === 'crashed') {
        const steps = Math.ceil(dt / (1 / 120));
        for (let k = 0; k < steps; k++) this.bus.update(dt / steps, { throttle: 0, brake: 0, steer: 0, handbrake: true });
      }
      if (this.state === 'complete') this.bus.update(dt, { throttle: 0, brake: 1, steer: 0, handbrake: true });
    }

    // camera
    // the bus picker shows the bus parked at the start; back on the title it drives again
    const inGarage = this.state === 'menu' && this.menus.current === 'garage';
    if (inGarage !== this.wasGarage) {
      this.wasGarage = inGarage;
      if (inGarage) {
        this.traffic.clear();
        this.bus.reset(this.path.stops[0].s + 10);
        this.attract.setFade(false);
      } else if (this.state === 'menu' && this.titleRec) this.startAttract();
    }
    if (this.state === 'menu' && !inGarage) this.updateAttract(dt);
    else if (this.state === 'menu' || this.state === 'loading') {
      // loading and the bus picker: slow front three-quarter sweep round the bus
      this.attractAngle += dt;
      const b = this.bus.model.root.position;
      const a = this.bus.heading - 0.08 + 0.3 * Math.sin(this.attractAngle * 0.18);
      const r = CONFIG.bus.length * 1.25;
      // in the bus picker, shift the projection so the bus sits above the card
      const garage = this.menus.current === 'garage';
      this.setViewShift(garage ? 'garage' : '');
      this.camera.position.set(b.x + Math.cos(a) * r, b.y + 3.6 + Math.sin(this.attractAngle * 0.13) * 1.2, b.z + Math.sin(a) * r);
      this.camera.lookAt(b.x, b.y + 2.2, b.z);
      if (this.camera.fov !== CONFIG.camera.fov) {
        this.camera.fov = CONFIG.camera.fov;
        this.camera.updateProjectionMatrix();
      }
      this.bus.model.exterior.visible = true;
      this.bus.model.interior.visible = true;
      this.bus.model.saloon.driver.visible = true;
      for (const w of this.bus.model.wheels) w.visible = true;
    } else if (this.look) this.look.update();
    else if (!this.debugCam) this.rig.update(dt, this.bus);
    // riders aboard sit in the seats (empty while they're off at a tea break)
    this.bus.model.saloon.khalasi.calling = this.state === 'playing' && this.stops.busyAtDoor;
    this.bus.model.saloon.crowd.sync(this.stops.riders, this.state === 'menu' || this.state === 'loading' ? this.stops.riders.length : this.stops.offBoard);

    this.weather.update(dt);
    this.updateSky(dt);
    this.rainFx.update(dt, this.camera.position, this.weather.rain, this.night);
    this.updateWipers(dt);
    this.world.update(dt, this.camera.position, this.bus.s);
    this.markers.update(dt, this.bus.s, this.camera, this.state === 'playing' || this.state === 'paused');
    this.waterFx.update(dt);
    this.dust.update(dt, this.bus);
    {
      const b = this.bus;
      b.model.root.localToWorld(_fxP.set(CONFIG.bus.length / 2 - 1.2, 1.4, 0));
      this.crashFx.update(dt, this.state === 'menu' || this.state === 'loading' ? 0 : clamp(1 - b.health / 100, 0, 1), _fxP, (x, z) => groundH(this.path, x, z, b.idx));
    }
    flagTime.value += dt;
    this.sky.update(this.camera, this.bus.model.root.position);
    this.mountains.update(this.camera);
    this.gfx.update(dt);
    this.gfx.render();
    this.fpsMeter.update(dt, this.renderer, this.scene);
  }

  private setViewShift(m: '' | 'garage' | 'title') {
    if (m === this.viewShift) return;
    this.viewShift = m;
    const W = window.innerWidth;
    const H = window.innerHeight;
    if (m === 'garage') this.camera.setViewOffset(W, H, 0, H * 0.26, W, H);
    else if (m === 'title') this.camera.setViewOffset(W, H, -Math.min(260, W * 0.15), 0, W, H);
    else this.camera.clearViewOffset();
  }

  /** Title screen: put the bus back at the start of the route and let it drive itself. */
  private startAttract() {
    const bus = this.bus;
    this.traffic.clear();
    // the recorded aerial opens just before a ghumti ladder when the route has one
    const ladder = this.titleRec ? this.path.setPieces.find((p) => p.kind === 'ladder') : undefined;
    bus.reset(ladder ? ladder.s0 - 60 : this.path.stops[0].s + 30);
    bus.grip = 1;
    bus.autoGear = true;
    bus.startEngineNow();
    this.titleAuto.reset();
    this.attractT = this.attractStuck = this.attractFade = 0;
    this.attract.reset(bus);
    this.attract.setFade(false);
  }

  /** One title-screen frame: autopilot drives (past the stops), traffic moves, the director films it. */
  private updateAttract(dt: number) {
    const bus = this.bus;
    // wide screens: centre the shot in the open area right of the menu column
    this.setViewShift(window.innerWidth > 900 && window.innerWidth > window.innerHeight ? 'title' : '');
    this.attractT += dt;
    if (this.attractFade > 0) {
      this.attractFade -= dt;
      if (this.attractFade <= 0) this.startAttract();
    } else {
      const end = this.path.stops[this.path.stops.length - 1].s - 120;
      this.attractStuck = Math.abs(bus.speed) < 0.5 || bus.state !== 'driving' ? this.attractStuck + dt : 0;
      if (this.attractT > 150 || bus.s > end || this.attractStuck > 6) {
        this.attractFade = 0.8;
        this.attract.setFade(true);
      }
    }
    const di = this.titleAuto.update(dt, bus);
    this.titleAuto.takeActions(); // no doors / horn on the title screen
    if (bus.state === 'driving' && !bus.engineOn && bus.crankT <= 0) bus.startEngineNow();
    const steps = Math.ceil(dt / (1 / 120));
    for (let k = 0; k < steps; k++) bus.update(dt / steps, di);
    this.traffic.update(dt, bus);
    this.attract.update(dt, bus);
  }

  private updatePlaying(dt: number, actions: string[]) {
    const run = this.run;
    const bus = this.bus;
    const G = CONFIG.gameplay;
    run.time += dt;

    // autopilot decides before the actions run, so its door / horn presses go through the same code as a player's
    const auto = this.autopilot.on ? this.autopilot.update(dt, bus) : null;
    if (auto) actions = [...actions, ...this.autopilot.takeActions()];

    for (const a of actions) {
      if (a === 'pause') return this.pause();
      if (a === 'controls') this.hud.toggleControls();
      if (a === 'autopilot') this.setAutopilot(!this.autopilot.on);
      if (a === 'look') this.toggleLook();
      if (a === 'markers') {
        this.markers.enabled = !this.markers.enabled;
        this.hud.toast(this.markers.enabled ? '📍 Service markers on: ☕ chai, 🍛 khaja, ⛽🔧 petrol & mechanic' : '📍 Service markers off', 'info');
      }
      if (a === 'camera') {
        const m = this.rig.cycle(bus);
        this.hud.toast(m === 'chase' ? '🎥 Chase camera' : m === 'cabin' ? '🎥 Driver cabin' : m === 'saloon' ? '🎥 Passenger cabin' : '🎥 Cinematic', 'info');
      }
      if (a === 'doors') {
        if (!bus.doorsOpen && Math.abs(bus.speed) > 1.5) this.hud.toast('Stop the bus first!', 'bad');
        else {
          bus.doorsOpen = !bus.doorsOpen;
          this.audio.door(bus.doorsOpen);
        }
      }
      if (a === 'horn') {
        this.checkHornBonus();
        this.stops.hurry();
        this.traffic.honk();
      }
      if (a === 'overload') {
        this.stops.overload = !this.stops.overload;
        if (this.stops.overload) this.conductor.say('overloadOn', {}, { cooldown: 20 });
        this.hud.toast(
          this.stops.overload
            ? `🧍 Conductor packs in standing riders (up to ${this.stops.maxRiders}): more fares, unhappier passengers, police fine ${rupees(CONFIG.gameplay.overloadFinePer)} each extra`
            : '🪑 Seated passengers only',
          'info',
          3500,
        );
      }
      if (a === 'radio') this.toggleRadio();
      if (a === 'skipBreak') this.stops.skipBreak();
      if (a === 'tea') this.callTea();
      if (a === 'refuel' || a === 'repair') this.pumpAction(a);
      if (a === 'ignition') {
        const r = bus.ignition();
        if (r === 'noFuel') this.hud.toast('⛽ The tank is dry: the engine will not start', 'bad', 2200);
        else if (r === 'off') this.audio.engineDie();
      }
      if (a.startsWith('gear')) this.gearAction(a);
    }

    bus.grip = this.weather.grip;
    // physics (fixed sub-steps; events copied out after every step)
    const human = this.input.drive(dt);
    // the player touches the controls: take over from the autopilot (never ignore the driver)
    if (this.autopilot.on && (human.throttle > 0.1 || human.brake > 0.1 || Math.abs(human.steer) > 0.35 || human.handbrake)) {
      this.setAutopilot(false);
    }
    const di = this.autopilot.on && auto ? auto : human;
    if (this.autopilot.on && !bus.engineOn && bus.crankT <= 0) bus.ignition();
    if (!bus.engineOn && bus.crankT <= 0 && human.throttle > 0.5 && run.time - this.keyHintAt > 5) {
      this.keyHintAt = run.time;
      this.hud.toast(`🔑 Engine is off: ${this.mobile ? 'tap 🔑' : 'click 🔑 START or press K'} to start it`, 'info', 2200);
    }
    this.checkStuck(dt, di);
    const steps = Math.ceil(dt / (1 / 120));
    const h = dt / steps;
    this.busEvents.length = 0;
    for (let k = 0; k < steps; k++) {
      bus.update(h, di);
      this.busEvents.push(...bus.events);
    }
    let scraping = false;
    for (const e of this.busEvents) {
      if (e.type === 'scrape') scraping = true;
      else if (e.type === 'wallHit') {
        this.conductor.say('bump', {}, { cooldown: 15 });
        run.comfort -= 4 + e.impact * 2.5;
        const fine = e.kind === 'building' ? 400 : e.impact > 3 ? 40 : 0;
        run.penalties += fine;
        this.audio.crash(Math.min(1, e.impact / 7));
        if (e.kind === 'building') this.hud.toast(`🏠 You drove into a house! The owner wants −${rupees(fine)}`, 'bad', 3000);
        else if (e.kind === 'tree') this.hud.toast(`🌳 Bang! Hit a tree${fine ? ` −${rupees(fine)}` : ''}`, 'bad');
        else if (fine) this.hud.toast(`Bang! −${rupees(fine)}`, 'bad');
      } else if (e.type === 'impact') {
        _fxP.set(e.x, e.y, e.z);
        _fxN.set(e.nx, 0, e.nz);
        this.crashFx.burst(_fxP, _fxN, e.speed);
        if (bus.state === 'tumbling') this.audio.crash(Math.min(1, e.speed / 8));
      } else if (e.type === 'tumble') {
        run.fell = e.cause === 'edge';
        this.audio.crash(1);
        this.conductor.say('bump', {}, { prio: 5 });
        this.hud.toast(e.cause === 'rollover' ? '⚠️ The bus is tipping over!' : e.cause === 'edge' ? '⚠️ Off the edge!' : '💥 Crash!', 'bad', 2500);
      } else if (e.type === 'landed') {
        run.fell = false;
        run.comfort -= 30;
        this.hud.toast('😮‍💨 Back on four wheels. Passengers are badly shaken', 'bad', 3000);
      } else if (e.type === 'overheat') {
        this.conductor.say('overheat', {}, { prio: 4, cooldown: 30 });
        this.hud.toast('🌡 Engine overheating! Power cut. Ease off or stop to let it cool', 'bad', 3500);
      } else if (e.type === 'fuelEmpty') {
        this.conductor.say('fuelEmpty', {}, { prio: 5 });
        this.hud.toast('⛽ Out of fuel! Stop and wait: a jeep will bring a jerrycan', 'bad', 4000);
      } else if (e.type === 'engineStart') this.audio.engineCatch();
      else if (e.type === 'crankFail') {
        this.audio.engineCough();
        this.hud.toast('🔑 Coughed but did not catch. Try again', 'info', 1800);
      } else if (e.type === 'stall') {
        this.audio.engineDie();
        if (bus.fuel > 0) this.hud.toast(`⚙ Stalled! Too high a gear for this speed. Shift to 1st or N and restart (${this.mobile ? '🔑' : 'K'})`, 'bad', 3200);
      } else if (e.type === 'crashed') {
        if (e.cause === 'fell') {
          run.penalties += G.edgeFallPenalty;
          this.crash('The bus went over the edge into the valley. Drive slower near the drop!');
        } else if (e.cause === 'rolled') this.crash(this.crashMsg ?? 'The bus rolled over. Slow down on slopes and sharp bends, and keep off steep ground!');
        else this.crash(this.crashMsg ?? 'The bus is too damaged to continue.');
        return;
      }
    }
    if (bus.state === 'tumbling') {
      this.hud.prompt(null);
      return;
    }

    // traffic
    this.traffic.update(dt, bus);
    for (const e of this.traffic.events) {
      if (e.type === 'collision' && (e.kind === 'cow' || e.kind === 'goat' || e.kind === 'dog')) {
        const fine = CONFIG.traffic.animalPenalty[e.kind] ?? 300;
        run.penalties += fine;
        run.comfort -= e.kind === 'cow' ? 25 : 10;
        // a cow is ~350 kg: it dents the front and stops the bus hard at speed; goats and dogs barely mark it
        this.collisionHit(e.s, e.d, e.impact * (e.kind === 'cow' ? 0.8 : 0.35), e.kind === 'cow' ? 0.7 : 0.2);
        bus.speed *= e.kind === 'cow' ? 0.45 : 0.85;
        this.audio.crash(e.kind === 'cow' ? 0.7 : 0.3);
        this.hud.toast(
          e.kind === 'cow' ? `🐄 You hit a cow! Villagers demand compensation: −${rupees(fine)}` : `${e.kind === 'goat' ? '🐐' : '🐕'} You hit a ${e.kind}! Its owner wants −${rupees(fine)}`,
          'bad',
          3500,
        );
        if (e.kind === 'cow') this.run.cowHit = true;
      } else if (e.type === 'collision') {
        const heavy = e.kind === 'truck' || e.kind === 'tractor' ? 1.4 : e.kind === 'bike' ? 0.4 : 1;
        this.collisionHit(e.s, e.d, e.impact, heavy);
        this.audio.crash(clamp(e.impact / 10, 0.4, 1));
        if (e.atFault) {
          run.penalties += CONFIG.traffic.collisionPenalty;
          run.comfort -= 25;
          bus.speed *= 0.25;
          this.hud.toast(`Collision with a ${e.kind}! −${rupees(CONFIG.traffic.collisionPenalty)}`, 'bad');
        } else {
          // they drove into us: their driver pays for the damage, passengers are only shaken
          const paid = Math.round(CONFIG.traffic.collisionPenalty / 2);
          run.tips += paid;
          run.comfort -= 10;
          this.hud.toast(`A ${e.kind} drove into your bus! Not your fault: their driver pays +${rupees(paid)}`, 'info', 3500);
        }
        if (bus.health <= 0) {
          this.crashMsg = e.atFault ? 'Head-on collision. Keep left and honk before blind corners!' : 'Another vehicle smashed into the bus and it is too damaged to go on.';
          return;
        }
      } else if (e.type === 'honk') this.audio.otherHorn(e.dist);
      else if (e.type === 'passBy') this.audio.passBy(e.kind, e.closing, e.side, e.lateral);
      else if (e.type === 'standoff') {
        if (e.phase === 'blocked') {
          this.conductor.say('standoff', {}, { prio: 3, cooldown: 30 });
          this.hud.toast('🚛 One-lane road! A truck is blocking: wait or honk and it will back up', 'info', 3500);
        } else this.hud.toast('🚛 The truck is reversing to a wider spot. Wait for it', 'good', 2500);
      } else if (e.type === 'yield') {
        if (e.kind === 'tractor' || e.kind === 'truck') {
          this.conductor.say('sideDinus', {}, { cooldown: 25 });
          this.hud.toast(`${e.kind === 'tractor' ? '🚜' : '🚛'} Pulling over to let you pass. Overtake when the road ahead is clear`, 'info', 2400);
        }
      } else if (e.type === 'rivalStop') {
        const st = this.path.stops[e.stop];
        const n = st && e.stop >= this.stops.next ? this.stops.rivalTake(e.stop) : 0;
        if (n > 0) {
          this.conductor.say('rival', {}, { prio: 3, cooldown: 40 });
          this.hud.toast(`🚐 A rival micro got to ${st.name} first and took ${n} of your passengers! Overtake it`, 'bad', 3500);
        }
      }
    }
    // chowk ahead: side traffic may pull out
    for (const c of this.path.chowks) {
      const ahead = c.s - bus.s;
      if (ahead < 60 || ahead > 140 || this.chowkWarned.has(c)) continue;
      this.chowkWarned.add(c);
      this.hud.toast(c.side === 0 ? '✚ Chowk ahead: crossroads, watch both sides and honk' : `⊢ Junction ahead: a lane joins from the ${c.side > 0 ? 'hill' : 'valley'} side. Slow down, vehicles pull out`, 'info', 2600);
    }
    // a cow on the road ahead (not one grazing off to the side): the conductor shouts
    for (const v of this.traffic.vehicles) {
      const ahead = v.s - bus.s;
      if (v.kind !== 'cow' || v.flee || ahead < 20 || ahead > 75) continue;
      if (Math.abs(v.d) > this.path.widthAt(v.s) * 0.5 + 1) continue;
      if (run.time - this.cowWarnAt < 45) break;
      this.cowWarnAt = run.time;
      this.conductor.say('cow', {}, { prio: 3 });
      this.hud.toast('🐄 Cow on the road ahead! Slow down and honk (H)', 'info', 2500);
      break;
    }

    // stops & passengers
    // this stretch's set piece: warnings, check post, speed breakers, market crowd
    this.hazards.update(dt, bus);
    for (const e of this.hazards.events) {
      if (e.type === 'warn') this.hud.toast(e.text, 'info', 4200);
      else if (e.type === 'ok') this.hud.toast(e.text, 'good', 2600);
      else if (e.type === 'fine') {
        run.penalties += e.amount;
        this.audio.otherHorn(4);
        this.hud.toast(e.text, 'bad', 3200);
      } else if (e.type === 'thud') {
        run.comfort -= 6 + 18 * e.severity;
        this.audio.crash(0.25 + 0.4 * e.severity);
        this.conductor.say('bump', {}, { cooldown: 10 });
        this.hud.toast('Thud! Speed breaker: passengers flew out of their seats', 'bad', 2200);
        if (e.severity > 0.5 && Math.random() < CONFIG.mechanics.punctureBreakerChance) this.onPuncture();
      } else if (e.type === 'checkpost') {
        const extra = this.stops.overloaded;
        if (extra > 0) {
          const fine = extra * CONFIG.gameplay.overloadFinePer;
          run.penalties += fine;
          this.hud.toast(`🚓 Overloaded! ${extra} riders over the seat count: fine −${rupees(fine)}`, 'bad', 3500);
        }
      } else if (e.type === 'crowd') {
        run.comfort -= 4;
        this.hud.toast('People on the road! Slow down and honk', 'bad', 2200);
      }
    }

    this.stops.update(dt, bus, run.comfort);
    for (const e of this.stops.events) {
      if (e.type === 'fare') {
        run.fares += e.fare;
        run.tips += e.tip;
        this.audio.coin();
        const icon = e.pax !== 'regular' ? `${PAX[e.pax].icon} ` : '';
        this.hud.toast(`${icon}+${rupees(e.fare)}${e.tip > 0 ? `  (+${e.tip} tip)` : ''}${e.cargo ? ` incl. ${rupees(e.cargo)} for the sacks` : ''}`, 'good');
      } else if (e.type === 'served') {
        const nxt = this.path.stops[e.index + 1];
        this.audio.chime();
        if (nxt) this.hud.toast(`Next stop: ${nxt.name}`, 'info');
        if (e.stop.break && run.lastBreakIdx !== e.index && this.stops.riders.length > 0) this.skippedMeal(e.stop.name);
        this.conductor.say('jaam', {}, { prio: 2 });
        this.audio.slap(2);
        this.announceLeg(e.index);
        this.maybeChangeWeather();
      } else if (e.type === 'missed') {
        run.comfort -= 15;
        this.hud.toast(`Missed ${e.stop.name}! Passengers are upset`, 'bad');
        if (e.stranded > 0) this.conductor.say('missed', { place: e.stop }, { prio: 3 });
        if (e.stop.break) this.skippedMeal(e.stop.name);
        this.announceLeg(e.index);
      } else if (e.type === 'arrive') {
        if (!e.stop.break && e.stop.kind !== 'end') this.conductor.say('arrive', { place: e.stop }, { prio: 3 });
      } else if (e.type === 'boarded') {
        const pax: PaxType = e.pax ?? 'regular';
        if (pax === 'tourist') this.conductor.say('tourist', {}, { cooldown: 60 });
        else if (pax === 'elderly') this.conductor.say('elderly', {}, { cooldown: 60 });
        else if (pax === 'student') this.conductor.say('student', {}, { cooldown: 60 });
        else this.conductor.say('boarding', {}, { cooldown: 40 });
        if (pax !== 'regular' && pax !== 'student') this.hud.toast(`${PAX[pax].icon} ${/^[aeiou]/.test(PAX[pax].name) ? 'An' : 'A'} ${PAX[pax].name} got on`, 'info', 2200);
      } else if (e.type === 'flagger') {
        this.conductor.say('flagger', {}, { prio: 3, cooldown: 20 });
        this.hud.toast('🙋 Someone is waving the bus down ahead: stop beside them and open the doors', 'info', 3200);
      } else if (e.type === 'flagPickup') {
        this.audio.slap(2);
        this.hud.toast(`🙋 Picked up ${e.count} from the roadside. Close the doors and go`, 'good', 2400);
      } else if (e.type === 'breakStart') {
        const info = BREAK_INFO[e.kind];
        run.lastBreakIdx = e.index;
        this.conductor.say(e.kind === 'tea' ? 'breakTea' : e.kind === 'khana' ? 'breakKhana' : 'breakSnack', { place: e.stop }, { prio: 4 });
        this.hud.toast(`${info.icon} ${info.ne} · ${info.en} at ${e.stop.name}`, 'info', 3500);
      } else if (e.type === 'breakEnd') {
        run.hunger = Math.max(0, run.hunger - BREAK_INFO[e.kind].hunger);
        run.comfort = Math.min(100, run.comfort + 15);
        this.conductor.say('breakEnd', {}, { prio: 4 });
        this.audio.slap(3);
      } else if (e.type === 'breakOver') {
        this.conductor.say('breakOver', {}, { prio: 3 });
      } else if (e.type === 'leftBehind') {
        run.leftBehind += e.count;
        run.comfort -= 20;
        this.conductor.say('leftBehind', {}, { prio: 5 });
        this.hud.toast(`You left ${e.count} passenger${e.count > 1 ? 's' : ''} behind at ${e.stop.name}! No fares from them`, 'bad', 3500);
      } else if (e.type === 'complete') {
        this.finishRoute();
        return;
      }
    }

    this.updateMechanics(dt);

    // passenger comfort
    const fwd = bus.speed > 0.5;
    const decel = fwd ? -bus.longAccel : 0;
    const cm = this.comfortMul * this.stops.comfortSensitivity;
    run.comfort -= 0.05 * this.stops.overloaded * dt; // packed in like sardines
    if (decel > G.brakeComfortThreshold) run.comfort -= (decel - G.brakeComfortThreshold) * 4 * cm * dt;
    const lat = Math.abs(bus.latAccel);
    if (lat > G.lateralComfortThreshold) run.comfort -= (lat - G.lateralComfortThreshold) * 5 * cm * dt;
    if (scraping) run.comfort -= 6 * dt;
    run.comfort -= this.hazards.roughComfort(bus) * cm * dt; // loose gravel / mud
    if (bus.doorsOpen && Math.abs(bus.speed) > 1.5) {
      run.comfort -= G.doorsOpenMovingPenalty * dt;
      if (!run.doorsWarned) {
        this.hud.toast('Close the doors while driving!', 'bad');
        run.doorsWarned = true;
      }
    } else if (!bus.doorsOpen) run.doorsWarned = false;
    if (decel > 4.3) this.conductor.say('hardBrake', {}, { cooldown: 20 });
    else if (lat > 3.7 && fwd) {
      // only blame the ghumti if the road actually bends here (radius < ~150 m)
      let k = 0;
      for (let o = -20; o <= 20; o += 10) k = Math.max(k, Math.abs(this.path.curvAt(bus.s + o)));
      this.conductor.say(k > 1 / 150 ? 'hardTurn' : 'swerve', {}, { cooldown: 25 });
    }
    if (decel < 1.5 && lat < 1.8 && !scraping) run.comfort += (G.comfortRecoverPerSec + (this.radio.on ? 0.3 : 0)) * dt;

    // clock: waiting at a stop passes time too; breaks jump it forward
    if (Math.abs(bus.speed) < 0.5) run.extraMin += dt * 0.5;
    run.extraMin += this.stops.minutesGained;
    const now = this.clockMin;
    const H = CONFIG.hunger;
    run.hunger = clamp(run.hunger + (H.perHour * Math.max(0, now - run.lastClock)) / 60, 0, 100);
    run.lastClock = now;
    if (run.hunger > H.complainAt && !this.stops.breakInfo) this.conductor.say('hungry', {}, { cooldown: 70 });
    if (run.hunger > H.comfortDrainAt) run.comfort -= ((run.hunger - H.comfortDrainAt) / (100 - H.comfortDrainAt)) * 0.8 * dt;

    // passengers like a bit of music
    if (!this.radio.on && fwd && run.time - run.musicAskedAt > 150 && Math.random() < dt / 60) {
      run.musicAskedAt = run.time;
      this.conductor.say('musicAsk');
    }
    run.comfort = clamp(run.comfort, 0, 100);
    run.comfortSum += run.comfort * dt;

    // conductor calls the next place as it comes
    const st = this.stops.current;
    if (st && this.calledApproach !== this.stops.next && st.s - bus.s < 420 && st.s - bus.s > 60) {
      this.calledApproach = this.stops.next;
      if (st.kind === 'end') this.conductor.say('final', { dest: st }, { prio: 3, cooldown: 60 });
      else this.conductor.say('approach', { place: st }, { prio: 3 });
    }
    if (st && this.pumps.has(this.stops.next) && run.pumpToast !== this.stops.next && st.s - bus.s < 260 && st.s - bus.s > 0 && (bus.fuel < 0.8 || this.needsFix)) {
      run.pumpToast = this.stops.next;
      this.hud.toast(`${this.needsFix ? '⛽🔧 Petrol pump and mechanic' : '⛽ Petrol pump'} just past the ${st.name} stop: park in the PETROL box`, 'info', 4000);
    }
    this.radio.update(dt, this.rig.mode === 'cabin', this.conductor.busy);
    this.updateBreakHud();
    this.updateServiceHud();

    // HUD
    this.hud.update(dt, {
      kmh: bus.kmh,
      money: this.money,
      passengers: this.stops.riders.length,
      capacity: G.capacity,
      overload: this.stops.overload,
      paxMix: this.paxMix(),
      health: bus.health,
      comfort: run.comfort,
      nextStopName: st ? st.name : 'Arrived',
      nextStopNe: st ? st.nameNe : '',
      distToStop: st ? st.s - bus.s : 0,
      busS: bus.s,
      progress: clamp(bus.s / this.path.length, 0, 1),
      stopFractions: [],
      stopsDone: this.stops.next - 1,
      doorsOpen: bus.doorsOpen,
      gear: bus.gearLabel,
      autoGear: bus.autoGear,
      rpm: bus.rpm,
      clock: `${this.night > 0.6 ? '🌙' : WEATHER_INFO[this.weather.kind].icon} ${this.clockText(now)}`,
      hunger: run.hunger,
      fuel: bus.fuel,
      brakeTemp: bus.brakeTemp,
      engineTemp: bus.engineTemp,
      engine: bus.engineOn ? 'on' : bus.crankT > 0 ? 'cranking' : 'off',
    });
    if (this.autopilot.on) this.hud.setAutopilot(this.autopilot.status);
    const pr = this.mechPrompt() ?? this.stops.promptText(bus, this.mobile) ?? this.servicePrompt();
    if (!this.mobile) this.hud.setContextKeys(this.contextKeys(pr?.text ?? ''));
    // on phones the break panel already says it; only keep warnings
    if (pr && this.mobile && pr.ok && this.stops.breakInfo) this.hud.prompt(null);
    else if (pr) this.hud.prompt(pr.text, pr.ok);
    else if (bus.doorsOpen && Math.abs(bus.speed) > 1) this.hud.prompt(`Doors open! Close them (${this.mobile ? '🚪' : 'E'})`);
    else this.hud.prompt(null);

    // audio
    let wp = 0;
    for (const ws of this.path.waterfalls) wp = Math.max(wp, 1 - Math.abs(ws - bus.s) / 160);
    this.audio.update({
      speed: bus.speed,
      throttle: di.throttle,
      rpm: bus.rpm,
      brake: di.brake,
      horn: this.input.hornHeld || (this.autopilot.on && this.autopilot.hornHeld),
      waterProximity: clamp(wp, 0, 1),
      forest: this.path.forestMask[bus.idx],
      scraping,
      engineOn: bus.engineOn,
      cranking: bus.crankT > 0,
      bus: bus.typeId,
      slope: bus.slope,
      dt,
    });
  }

  /** Bus hit by / into traffic at road coords (s, d): dents, damage, and a wreck if it was too much. */
  private collisionHit(s: number, d: number, impact: number, scale: number) {
    const bus = this.bus;
    const v = this.path.pointAt(s, d, { x: 0, y: 0, z: 0 });
    let nx = bus.x - v.x;
    let nz = bus.z - v.z;
    const l = Math.hypot(nx, nz) || 1;
    nx /= l;
    nz /= l;
    // contact: on the bus outline facing the other vehicle
    const px = bus.x - nx * Math.min(l, CONFIG.bus.length / 2);
    const pz = bus.z - nz * Math.min(l, CONFIG.bus.length / 2);
    bus.hit(impact, px, bus.y + 1.1, pz, nx, 0, nz, scale);
    if (bus.health <= 0 && bus.state === 'driving') bus.wreckNow('damaged', nx * impact * 0.35, nz * impact * 0.35);
  }

  /** Gearbox keys / buttons. Shifting by hand switches an automatic box to manual. */
  private gearAction(a: string) {
    const bus = this.bus;
    if (a === 'gearMode') {
      this.setTransmission(bus.autoGear ? 'manual' : 'auto');
      return;
    }
    if (bus.autoGear) this.setTransmission('manual');
    let err: string | null = null;
    if (a === 'gearUp') err = bus.shiftBy(1);
    else if (a === 'gearDown') err = bus.shiftBy(-1);
    else if (a === 'gearR') err = bus.shiftTo(-1);
    else if (a === 'gearN') err = bus.shiftTo(0);
    else err = bus.shiftTo(parseInt(a.slice(4), 10));
    if (err) {
      this.hud.toast(`⚙ ${err}`, 'bad', 1600);
      this.audio.grind();
    }
  }

  private setTransmission(t: 'auto' | 'manual') {
    this.settings.transmission = t;
    saveSettings(this.settings);
    this.bus.autoGear = t === 'auto';
    this.touch.setManual(t === 'manual');
    this.hud.toast(t === 'auto' ? '⚙ Automatic gears' : `⚙ Manual gears (${this.mobile ? '▲ ▼' : 'X up · Z down'})`, 'info', 2000);
  }

  private toggleRadio() {
    const label = this.radio.cycle();
    this.hud.setRadio(label);
    this.hud.toast(label ? `📻 ${label}` : '📻 Radio off', 'info', 1600);
    if (label && this.run.time - this.run.musicAskedAt < 25) {
      this.conductor.say('musicLike', {}, { prio: 2 });
      this.run.comfort = Math.min(100, this.run.comfort + 6);
      this.run.musicAskedAt = -1e9;
    }
    if (label && this.radio.trackCount === 0 && !this.radioHintShown) {
      this.radioHintShown = true;
      this.hud.toast('Add your own songs: Settings → My songs, or drop MP3s onto the game', 'info', 4500);
    }
  }

  /**
   * Pressing gas / brake but the bus won't move: say why, and if it is wedged
   * against a wall or a vehicle, put it back on the road.
   */
  private checkStuck(dt: number, di: DriveInput) {
    const bus = this.bus;
    // brake only counts in automatic (there it means reverse); in manual, holding the brake at a stop is just braking
    const pushing = (di.throttle > 0.3 || (bus.autoGear && di.brake > 0.3)) && bus.engineOn && bus.state === 'driving' && !this.autopilot.on;
    if (!pushing || Math.abs(bus.speed) > 0.3) {
      this.stuckT = 0;
      this.stuckHinted = false;
      return;
    }
    this.stuckT += dt;
    if (this.stuckT > 2.5 && !this.stuckHinted) {
      this.stuckHinted = true;
      let why: string | null = null;
      if (di.handbrake) why = 'Handbrake is on: let go of Space';
      else if (bus.fuel <= 0) why = '⛽ Out of fuel: stand still and a jeep brings a jerrycan';
      else if (!bus.autoGear && bus.gear === 0) why = `Gear is in N (neutral): press ${this.mobile ? '▲' : '1'} for first gear, or M for automatic`;
      else if (!bus.autoGear && bus.gear === -1 && di.throttle > 0.3) why = `Gear is in R: press ${this.mobile ? '▲' : '1'} to drive forward`;
      else if (!bus.autoGear && bus.gear >= 3) why = `Gear ${bus.gear} is too high to pull away: press ${this.mobile ? '▼' : 'Z or 1'}`;
      if (why) this.hud.toast(why, 'info', 4000);
    }
    if (this.stuckT > 6) {
      // nothing above explains it: wedged against something
      const reason = di.handbrake || bus.fuel <= 0 || (!bus.autoGear && (bus.gear === 0 || bus.gear >= 3 || (bus.gear === -1 && di.throttle > 0.3)));
      this.stuckT = 0;
      if (reason) return;
      bus.unstick();
      this.hud.toast('🧢 Passengers pushed the bus free. Back on the road!', 'info', 3000);
    }
  }

  /** Drop audio files anywhere on the game window to add them to the radio. */
  private wireSongDrop() {
    let overlay: HTMLDivElement | null = null;
    let depth = 0;
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
    const hide = () => {
      depth = 0;
      overlay?.remove();
      overlay = null;
    };
    window.addEventListener('dragenter', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth++;
      if (!overlay) {
        overlay = document.createElement('div');
        overlay.className = 'drop-songs';
        overlay.textContent = '🎵 Drop songs to add them to the bus radio';
        document.body.appendChild(overlay);
      }
    });
    window.addEventListener('dragover', (e) => {
      if (hasFiles(e)) e.preventDefault();
    });
    window.addEventListener('dragleave', (e) => {
      if (hasFiles(e) && --depth <= 0) hide();
    });
    window.addEventListener('drop', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      hide();
      const files = [...(e.dataTransfer?.files ?? [])];
      void this.menus.addSongFiles(files).then((n) => {
        this.hud.toast(n ? `🎵 Added ${n} song${n > 1 ? 's' : ''}. Press 📻 / G to play` : 'Only audio files can be added as songs', n ? 'info' : 'bad', 3000);
      });
    });
  }

  /** Drove past (or straight through) a hotel stop without a break. */
  private skippedMeal(place: string) {
    this.run.comfort -= CONFIG.hunger.skippedMealPenalty;
    this.run.hunger = Math.min(100, this.run.hunger + 10);
    this.hud.toast(`No tea break at ${place}! Passengers are hungry and grumpy`, 'bad', 3000);
    this.conductor.say('hungry', {}, { prio: 2 });
  }

  private updateBreakHud() {
    const bi = this.stops.breakInfo;
    if (!bi) {
      this.hud.setBreak(null);
      return;
    }
    const st = bi.stop;
    const info = BREAK_INFO[bi.kind];
    const minsLeft = Math.ceil((info.minutes * bi.secsLeft) / CONFIG.breaks.restSec);
    const status =
      bi.phase === 'out' ? 'Everyone getting off…' : bi.phase === 'rest' ? `${minsLeft} min left · ${this.clockText()}` : `Getting back on ${bi.back}/${bi.off}`;
    this.hud.setBreak(
      {
        icon: info.icon,
        title: `${info.ne} · ${info.en}`,
        place: st.hotel ? `${st.name} · ${st.hotel[1]}` : st.name,
        status,
        frac: bi.phase === 'rest' ? bi.frac : bi.phase === 'return' ? bi.back / Math.max(1, bi.off) : 0,
        canSkip: bi.phase !== 'return',
      },
      this.mobile ? '⏩ Call back' : '⏩ Call them back (F)',
    );
  }

  /** Tell the driver what the next stretch of road is like. */
  private announceLeg(k: number) {
    const leg = this.path.legs[k];
    if (!leg) return;
    setTimeout(() => {
      if (this.state === 'playing') this.hud.toast(`${leg.titleNe} · ${leg.title}`, 'info', 5000);
    }, 1800);
  }

  private paxMix(): string {
    const m = this.stops.mix;
    const parts = (Object.keys(m) as PaxType[]).map((k) => `${PAX[k].icon} ${m[k]}`);
    return `Aboard: ${parts.join('  ') || 'nobody'}\nClick or O: ${this.stops.overload ? 'seated only' : 'let the conductor pack in standing riders'}`;
  }

  /** Departure hour for this run (route timetable, or the afternoon / night bus). */
  private get departHour(): number {
    const t = this.settings.timeOfDay;
    return t === 'afternoon' ? 14 : t === 'night' ? 19.5 : activeRoute().departHour;
  }

  /**
   * Sky, light, fog and lamps from the clock and the weather. Cheap blend, so
   * it's recomputed about once a second (or now, with `force`).
   */
  updateSky(dt: number, force = false) {
    this.skyT += dt;
    this.hazeT += dt;
    if (!force && this.skyT < 0.5) return;
    this.skyT = 0;
    const m = activeMap();
    const day = { ...PRESETS.day, ...(m.sky.day ?? {}) };
    const eve = { ...PRESETS.evening, ...(m.sky.evening ?? {}) };
    const min = this.state === 'playing' || this.state === 'paused' || this.state === 'crashed' || this.state === 'complete' ? this.clockMin : this.titleHour !== null ? this.titleHour * 60 : this.departHour * 60;
    const { preset, night } = skyAt(min / 60, day, eve);
    this.night = night;
    const W = this.weather;
    const murk = Math.max(W.rain, W.fog);
    let p: TimePreset = preset;
    if (murk > 0.01) {
      const grey: TimePreset = W.rain >= W.fog ? RAIN_SKY : FOG_SKY;
      p = blendPreset(preset, blendPreset(grey, NIGHT, night * 0.85), 0.75 * murk);
      p.headlights = preset.headlights || murk > 0.5;
    }
    this.gfx.setOvercast(murk * (1 - night));
    this.sky.apply(p, this.scene);
    // the mountain haze recolours every vertex: only when it really changed
    if (force || (this.hazeT > 3 && p.haze !== this.lastHaze)) {
      this.hazeT = 0;
      this.lastHaze = p.haze;
      this.mountains.setHaze(p.haze);
    }
    const C = CONFIG.weather;
    const fog = this.scene.fog as THREE.Fog;
    const vis = (1 - (1 - C.nightFogMul) * night) * (1 - (1 - C.rainFogMul) * W.rain) * (1 - (1 - C.fogFogMul) * W.fog);
    fog.far = this.fogBase * vis;
    fog.near = fog.far * (0.14 - 0.1 * W.fog);
    const lamps = p.headlights || night > 0.3;
    for (const h of this.bus.model.headlights) ((h as THREE.Mesh).material as THREE.MeshBasicMaterial).color.set(lamps ? '#fffbe0' : '#d8d2b8');
    this.bus.model.headlamp.intensity = Math.max(night, murk * 0.5) * 90;
    setVehicleLights(Math.max(night, murk * 0.6));
    roadMaterial().color.setScalar(1 - 0.32 * W.rain); // wet asphalt is darker
    CONFIG.traffic.density = this.baseTraffic * (1 - 0.4 * night);
    if (this.state === 'playing' && night > 0.7 && !this.wasNight) this.conductor.say('night', {}, { prio: 2 });
    this.wasNight = night > 0.7;
  }

  private updateWipers(dt: number) {
    const on = this.weather.rain > 0.08;
    if (on) this.wiperT += dt * (1.6 + this.weather.rain * 1.4);
    else this.wiperT = 0;
    const sweep = on ? 0.5 - 0.5 * Math.cos(this.wiperT * Math.PI) : 0;
    for (const w of this.bus.model.wipers) w.rotation.x = -0.12 - 1.35 * sweep;
  }

  /** Pick this run's weather (?weather=rain|fog|clear overrides). */
  private startWeather() {
    let kind: WeatherKind = this.weather.roll(activeMap().id);
    try {
      const q = new URLSearchParams(location.search).get('weather');
      if (q === 'rain' || q === 'fog' || q === 'clear') kind = q;
    } catch {
      /* ignore */
    }
    this.weather.set(kind, true);
    this.audio.setRain(this.weather.rain);
    if (kind !== 'clear') setTimeout(() => this.state === 'playing' && this.hud.toast(`${WEATHER_INFO[kind].icon} ${WEATHER_INFO[kind].ne} · ${WEATHER_INFO[kind].en}`, 'info', 4500), 3500);
    this.updateSky(0, true);
  }

  /** Weather can turn while you're stopped at a town. */
  private maybeChangeWeather() {
    if (Math.random() > CONFIG.weather.changeChance) return;
    const W = this.weather;
    let next: WeatherKind;
    if (W.kind !== 'clear') next = 'clear';
    else {
      const o = Weather.odds(activeMap().id);
      next = Math.random() < o.rain / Math.max(0.01, o.rain + o.fog) ? 'rain' : 'fog';
    }
    W.set(next);
    this.audio.setRain(next === 'rain' ? 1 : 0);
    const info = WEATHER_INFO[next];
    this.hud.toast(`${info.icon} ${info.ne} · ${info.en}`, 'info', 4000);
    this.conductor.say(next === 'rain' ? 'rainStart' : next === 'fog' ? 'fogStart' : 'clearUp', {}, { prio: 2 });
  }

  /** Stops with a petrol pump: the hotel stops and the town nearest the middle of the route. */
  private pumpStops(): Set<number> {
    return pumpStopSet(this.path);
  }

  private onPuncture() {
    if (!this.bus.puncture()) return;
    this.run.tyreT = 0;
    this.audio.crash(0.5);
    this.conductor.say('puncture', {}, { prio: 5 });
    this.hud.toast('💥 Puncture! The bus pulls to one side. Stop so the conductor can change the tyre', 'bad', 4000);
  }

  /** Brake fade warnings, refuelling, punctures and the empty-tank rescue. */
  private updateMechanics(dt: number) {
    const bus = this.bus;
    const run = this.run;
    const M = CONFIG.mechanics;
    const stopped = Math.abs(bus.speed) < 0.5;
    if (bus.brakeTemp > M.brakeFadeStart) this.conductor.say('brakeHot', {}, { prio: 4, cooldown: 35 });
    // rough road at speed can cut a tyre
    const rough = this.path.roughAt(bus.s);
    if (rough > 0.05 && bus.kmh > 35 && Math.random() < M.punctureRoughRate * rough * dt) this.onPuncture();
    if (bus.flat) {
      if (bus.kmh > M.flatMaxKmh) {
        run.comfort -= 6 * dt;
        bus.health -= 1.5 * dt;
      }
      if (stopped) {
        run.tyreT += dt * (this.atPump ? 3 : 1); // the pump's tyre shop has a jack and a spare ready
        if (run.tyreT >= M.tyreChangeSec) {
          bus.flat = 0;
          run.tyreT = 0;
          run.extraMin += M.tyreChangeMin;
          this.conductor.say('tyreDone', {}, { prio: 4 });
          this.audio.slap(2);
          this.hud.toast(`🔧 New tyre on (+${M.tyreChangeMin} min)`, 'good', 2500);
        }
      }
    }
    // fuel: low warning, pumps, rescue
    if (bus.fuel < 0.18 && !run.fuelWarned) {
      run.fuelWarned = true;
      this.conductor.say('fuelLow', {}, { prio: 3 });
      this.hud.toast('⛽ Fuel low: fill up at the next ⛽ stop', 'bad', 3000);
    }
    if (bus.fuel > 0.3) run.fuelWarned = false;
    // work at a petrol pump: called by the driver, done once the attendant / mechanic is at the bus, paid from the fares
    const job = run.job;
    if (this.autopilot.on && stopped && this.atPump) {
      if (!job.fuel && bus.fuel < 0.95) this.pumpAction('refuel');
      if (!job.fix && this.needsFix) this.pumpAction('repair');
    }
    if ((job.fuel || job.fix) && (!stopped || !this.atPump)) {
      const paid = Math.round((job.fuel ? job.fuelPaid : 0) + (job.fix ? job.fixPaid : 0));
      this.hud.toast(`You pulled away before they finished. Paid ${rupees(paid)}`, 'bad', 2800);
      job.fuel = job.fix = false;
    }
    this.crew.update(dt, bus, this.pumps, job.fuel, job.fix);
    if (job.fuel && this.crew.fuelling) {
      const add = Math.min(1 - bus.fuel, M.refuelPerSec * dt);
      bus.fuel += add;
      run.fuelCost += add * M.fuelPrice;
      run.extraMin += add * 15; // ~15 clock minutes for a full tank
      job.fuelPaid += add * M.fuelPrice;
      if (bus.fuel >= 0.999) {
        job.fuel = false;
        this.audio.chime();
        this.hud.toast(`⛽ Tank full. Paid ${rupees(Math.round(job.fuelPaid))}`, 'good', 2800);
      }
    }
    // the mechanic patches the bus up to a cap: the rest is for the garage
    if (job.fix && this.crew.repairing && !bus.flat) {
      const pts = Math.min(M.mechanicCap - bus.health, M.mechanicPerSec * dt);
      bus.health += pts;
      run.repairCost += pts * M.mechanicPrice;
      run.extraMin += pts * M.mechanicMinPerPoint;
      job.fixPaid += pts * M.mechanicPrice;
      if (bus.health >= M.mechanicCap - 0.01) {
        job.fix = false;
        this.audio.slap(2);
        this.hud.toast(`🔧 Patched up to ${M.mechanicCap}%. Paid ${rupees(Math.round(job.fixPaid))}`, 'good', 2800);
      }
    }
    if (bus.fuel <= 0 && stopped) {
      run.emptyT += dt;
      if (run.emptyT > M.emptyRescueSec) {
        run.emptyT = 0;
        bus.fuel = M.rescueFuel;
        run.fuelCost += M.rescueCost;
        run.extraMin += 30;
        this.hud.toast(`🚙 A jeep brought a jerrycan: −${rupees(M.rescueCost)}, +30 min`, 'bad', 3500);
      }
    } else run.emptyT = 0;
  }

  /** Bus is in the PETROL box beside a pump (just past a pump stop, served or not). */
  private get atPump(): boolean {
    if (this.bus.d >= 0.3) return false;
    for (const k of this.pumps) if (Math.abs(this.path.stops[k].s + SERVICE_SPOTS.pump - this.bus.s) < SERVICE_SPOTS.bayHalf) return true;
    return false;
  }

  /** Damaged enough that a roadside mechanic can help. */
  private get needsFix(): boolean {
    return this.bus.health > 0 && this.bus.health < CONFIG.mechanics.mechanicCap - 1;
  }

  /** T: chiya (or khana) break at the shops beside the bus. */
  private callTea() {
    const bus = this.bus;
    if (this.stops.breakInfo) return;
    if (Math.abs(bus.speed) > 0.5) return this.hud.toast('Stop the bus first!', 'bad');
    const here = this.stops.shopsAt(bus);
    if (!this.stops.callTea(bus)) {
      this.hud.toast(here >= 0 ? '☕ Everyone has already had their break here' : '☕ No chiya pasal here: pull up on the left beside a ☕ pin', 'info');
      return;
    }
    if (!bus.doorsOpen) {
      bus.doorsOpen = true;
      this.audio.door(true);
    }
  }

  /** Y / U: call the pump attendant or the mechanic (again = stop there and pay for what was done). */
  private pumpAction(a: 'refuel' | 'repair') {
    const bus = this.bus;
    const job = this.run.job;
    const fuel = a === 'refuel';
    if (fuel ? job.fuel : job.fix) {
      if (fuel) job.fuel = false;
      else job.fix = false;
      this.hud.toast(`${fuel ? '⛽ That is enough' : '🔧 That will do'}. Paid ${rupees(Math.round(fuel ? job.fuelPaid : job.fixPaid))}`, 'info');
      return;
    }
    if (!this.atPump) return this.hud.toast(fuel ? '⛽ Park in the PETROL box at a pump to fill up' : '🔧 The mechanic works at the petrol pumps: park in the PETROL box', 'info');
    if (Math.abs(bus.speed) > 0.5) return this.hud.toast('Stop the bus first!', 'bad');
    if (fuel) {
      if (bus.fuel >= 0.995) return this.hud.toast('⛽ The tank is already full', 'info');
      this.conductor.say('refuel', {}, { cooldown: 30 });
      job.fuelPaid = 0;
      job.fuel = true;
    } else {
      if (!this.needsFix) return this.hud.toast('🔧 Nothing a roadside mechanic can improve: the garage does full repairs', 'info', 3000);
      job.fixPaid = 0;
      job.fix = true;
    }
  }

  /** Buttons for what the driver can do where the bus is parked. */
  private updateServiceHud() {
    const bus = this.bus;
    const items: ServiceItem[] = [];
    if (Math.abs(bus.speed) < 0.5 && bus.state === 'driving') {
      const M = CONFIG.mechanics;
      const job = this.run.job;
      const tea = this.stops.teaAt(bus);
      if (tea >= 0) {
        const kind = this.path.stops[tea].break;
        const info = BREAK_INFO[kind ?? 'tea'];
        items.push({ id: 'tea', key: 'T', icon: info.icon, title: info.en, sub: `${foodLabel(kind ?? 'tea-shop').ne} · ${info.minutes} min` });
      }
      if (this.atPump) {
        const full = bus.fuel >= 0.995;
        items.push({
          id: 'refuel',
          key: 'Y',
          icon: '⛽',
          title: job.fuel ? (this.crew.fuelling ? `Filling ${Math.round(bus.fuel * 100)}%` : 'Attendant coming…') : full ? 'Tank full' : 'Fill the tank',
          sub: job.fuel ? `${rupees(Math.round(job.fuelPaid))} · press to stop` : full ? 'पेट्रोल पम्प' : `about ${rupees(Math.round((1 - bus.fuel) * M.fuelPrice))}`,
          frac: job.fuel ? bus.fuel : undefined,
          off: full && !job.fuel,
        });
        items.push({
          id: 'repair',
          key: 'U',
          icon: '🔧',
          title: job.fix ? (this.crew.repairing ? `Fixing ${Math.round(bus.health)}%` : 'Mechanic coming…') : this.needsFix ? 'Repair the bus' : 'Bus is fine',
          sub: job.fix ? `${rupees(Math.round(job.fixPaid))} · press to stop` : this.needsFix ? `to ${M.mechanicCap}% · about ${rupees(Math.round((M.mechanicCap - bus.health) * M.mechanicPrice))}` : 'मर्मत',
          frac: job.fix ? bus.health / M.mechanicCap : undefined,
          off: !this.needsFix && !job.fix,
        });
      }
    }
    this.hud.setServices(items);
  }

  /** Rolling up to a pump or chiya pasal with nothing more pressing to say. */
  private servicePrompt(): { text: string; ok: boolean } | null {
    const bus = this.bus;
    if (this.autopilot.on || Math.abs(bus.speed) < 0.5) return null;
    if (bus.fuel < 0.8 || this.needsFix) {
      for (const k of this.pumps) {
        const ahead = this.path.stops[k].s + SERVICE_SPOTS.pump - bus.s;
        if (ahead > -SERVICE_SPOTS.bayHalf && ahead < 70) return { text: `${this.needsFix ? '⛽🔧' : '⛽'} Petrol pump on the left: stop in the PETROL box`, ok: true };
      }
    }
    if (this.run.hunger > 35 && this.stops.teaAt(bus) >= 0) return { text: '☕ Chiya pasal: stop here to give everyone a break', ok: true };
    return null;
  }

  /** HUD prompt for mechanical jobs in progress (beats the stop prompt). */
  /** The 2-3 keys that matter at this moment (desktop), most urgent first. */
  private contextKeys(prompt: string): { keys: string[]; label: string }[] {
    const bus = this.bus;
    const out: { keys: string[]; label: string }[] = [];
    const add = (keys: string[], label: string) => {
      if (out.length < 3 && !out.some((o) => o.label === label)) out.push({ keys, label });
    };
    const still = Math.abs(bus.speed) < 0.5;
    if (this.look) add(['V'], 'Back to driving');
    if (this.autopilot.on) add(['I'], 'Take the wheel');
    if (!bus.engineOn && bus.crankT <= 0) add(['K'], 'Start engine');
    // follow the stop / break prompt
    if (prompt.includes('(E)')) add(['E'], bus.doorsOpen ? 'Close doors' : 'Open doors');
    if (prompt.includes('press F')) add(['F'], 'Call them back');
    if (prompt.includes('H horn')) add(['H'], 'Hurry them');
    if (prompt.includes('Stop the bus') || prompt.includes('Pull into') || prompt.includes('Stop so')) add(['S'], 'Brake');
    if (bus.doorsOpen && !prompt && still) add(['E'], 'Close doors');
    // honk before a blind corner
    const [ha, hb0] = CONFIG.gameplay.hornWindow;
    const hb = hb0 * (1 + this.weather.fog);
    if (this.path.blindCorners.some((bc, k) => bc.s0 - bus.s > ha && bc.s0 - bus.s < hb && !this.run.honked.has(k))) add(['H'], 'Honk: blind corner');
    if (bus.engineOn && !this.autopilot.on) {
      if (bus.gearLabel === 'N' && still) add(['1'], 'First gear');
      if (!bus.autoGear && bus.rpm > 0.95) add(['X'], 'Shift up');
      if (bus.brakeTemp > 0.6) add(['Z'], 'Lower gear: save the brakes');
      if (still && !bus.doorsOpen && !prompt) add(['W'], 'Drive');
      // first minute of a run: the basics
      if (this.run.time < 45) {
        add(['W', 'S'], 'Gas / brake');
        add(['A', 'D'], 'Steer');
      }
    }
    return out;
  }

  private mechPrompt(): { text: string; ok: boolean } | null {
    const bus = this.bus;
    const M = CONFIG.mechanics;
    if (bus.flat) {
      if (Math.abs(bus.speed) < 0.5) return { text: `🔧 Conductor changing the tyre… ${Math.round((this.run.tyreT / M.tyreChangeSec) * 100)}%`, ok: true };
      return { text: '💥 Flat tyre! Stop so the conductor can change it', ok: false };
    }
    if (bus.fuel <= 0) return { text: Math.abs(bus.speed) < 0.5 ? '⛽ Waiting for a jerrycan…' : '⛽ Out of fuel: coast to a stop', ok: false };
    if (bus.crankT > 0) return { text: '🔑 Cranking…', ok: true };
    if (!bus.engineOn) return { text: `🔑 Engine off: ${this.mobile ? 'tap 🔑' : 'press K'} to start`, ok: false };
    if (bus.overheated) return { text: `🌡 Engine overheated: power cut. Ease off the gas${bus.autoGear ? '' : ' and use 1st'} to let it cool`, ok: false };
    return null;
  }

  private checkHornBonus() {
    const s = this.bus.s;
    const [a, b0] = CONFIG.gameplay.hornWindow;
    const b = b0 * (1 + this.weather.fog); // in fog you honk earlier
    this.path.blindCorners.forEach((bc, k) => {
      const ahead = bc.s0 - s;
      if (ahead > a && ahead < b && !this.run.honked.has(k)) {
        this.run.honked.add(k);
        this.run.hornBonus += CONFIG.gameplay.hornBonus;
        this.hud.toast(`📯 Good honk before the blind corner! +${rupees(CONFIG.gameplay.hornBonus)}`, 'good');
      }
    });
  }
}

/** Overcast monsoon sky and thick valley fog (blended over the clock's sky). */
const RAIN_SKY: TimePreset = {
  top: '#5d6a76',
  horizon: '#8f989e',
  bottom: '#6f7775',
  fog: '#8c959a',
  sun: '#c9ced3',
  sunIntensity: 0.7,
  sunElev: 55,
  sunAzim: -60,
  hemiSky: '#b4bec8',
  hemiGround: '#3d4436',
  hemiIntensity: 1.0,
  haze: '#8e979c',
  headlights: true,
};
const FOG_SKY: TimePreset = {
  ...RAIN_SKY,
  top: '#aab3b8',
  horizon: '#c9cfd1',
  bottom: '#b9bfbf',
  fog: '#c4cacc',
  sunIntensity: 0.9,
  hemiIntensity: 1.1,
  haze: '#c2c8ca',
};

const _fxP = new THREE.Vector3();
const _fxN = new THREE.Vector3();

