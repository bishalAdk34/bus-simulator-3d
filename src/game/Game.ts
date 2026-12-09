import * as THREE from 'three';
import { CONFIG, type Quality } from './config';
import { RoadPath } from '../road/RoadPath';
import { World } from '../scenery/World';
import { Sky, PRESETS } from '../scenery/sky';
import { Mountains } from '../scenery/mountains';
import { decorateTrees } from '../scenery/trees';
import { decorateVillages } from '../scenery/village';
import { decorateProps, flagTime } from '../scenery/props';
import { WaterFx } from '../scenery/water';
import { DustFx } from '../scenery/dust';
import { decorateTea } from '../scenery/tea';
import { Bus, type BusEvent } from '../bus/Bus';
import { Input } from './input';
import { CameraRig } from './cameras';
import { StopManager } from './stops';
import { Traffic } from '../traffic/Traffic';
import { Hud, rupees } from '../ui/hud';
import { TouchControls } from '../ui/touch';
import { Menus, type RunSummary } from '../ui/menus';
import { FpsMeter } from '../ui/fps';
import { AudioEngine } from '../audio/AudioEngine';
import { isMobile, loadProgress, loadSettings, saveProgress, saveSettings, type Progress, type Settings } from './save';
import { clamp } from '../utils/noise';
import { BUS_TYPES, type BusId } from '../bus/busTypes';
import { activeMap, setActiveMap, type MapId } from './maps';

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
  settings: Settings;
  progress: Progress;
  mobile: boolean;
  state: State = 'loading';
  run!: RunStats;
  private clock = new THREE.Timer();
  private busEvents: BusEvent[] = [];
  private attractAngle = 0;
  private viewShifted = false;
  debugCam = false;

  constructor(container: HTMLElement) {
    this.settings = loadSettings();
    this.progress = loadProgress();
    this.mobile = isMobile();
    setActiveMap(this.settings.map); // must happen before the road and world are generated
    document.body.classList.toggle('mobile', this.mobile);

    this.renderer = new THREE.WebGLRenderer({ antialias: !this.mobile, powerPreference: 'high-performance' });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(CONFIG.camera.fov, window.innerWidth / window.innerHeight, 0.15, 10000);
    this.scene.fog = new THREE.Fog('#c8dbe3', 140, 950);

    this.path = new RoadPath();
    this.sky = new Sky(this.scene);
    this.mountains = new Mountains(CONFIG.seed);
    this.scene.add(this.mountains.group);

    this.world = new World(this.path, this.scene);
    this.world.decorators.push(decorateTrees, decorateTea, decorateVillages, decorateProps, this.waterFx.decorate);
    this.bus = new Bus(this.path, this.settings.bus);
    this.scene.add(this.bus.model.root);
    this.stops = new StopManager(this.path, this.scene);
    this.traffic = new Traffic(this.path, this.scene);
    this.dust = new DustFx(this.scene);
    this.dust.enabled = activeMap().surface === 'gravel';
    this.rig = new CameraRig(this.camera, this.path);

    this.hud = new Hud();
    this.hud.setStops(this.path.stops.slice(1).map((s) => s.s / this.path.length));
    this.hud.onCamera = () => this.input.fire('camera');
    this.hud.onPause = () => this.input.fire('pause');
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
    this.renderer.setAnimationLoop(() => this.frame());

    const focus = this.bus.model.root.position.clone();
    void this.world
      .prebuildAsync(focus, this.mobile ? 420 : 650, (f) => this.menus.setLoading(f))
      .then(() => this.toMenu());
  }

  // ---------------- settings ----------------
  private applySettings() {
    const s = this.settings;
    this.applyQuality(s.quality);
    const p = { ...PRESETS[s.timeOfDay], ...(activeMap().sky[s.timeOfDay] ?? {}) };
    this.sky.apply(p, this.scene);
    this.mountains.setHaze(p.haze);
    for (const h of this.bus.model.headlights) ((h as THREE.Mesh).material as THREE.MeshBasicMaterial).color.set(p.headlights ? '#fffbe0' : '#d8d2b8');
    this.audio.setVolume(s.volume);
    this.touch.setMode(s.steering);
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
    const fog = this.scene.fog as THREE.Fog;
    fog.far = G.fogFar * activeMap().fogMul;
    fog.near = fog.far * 0.14;
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  private wireMenus() {
    const m = this.menus;
    m.onStart = () => this.startRun();
    m.onResume = () => this.resume();
    m.onRestart = () => this.startRun();
    m.onMenu = () => this.toMenu();
    m.onContinueFromStop = () => this.continueFromStop();
    m.onBusSelect = (id) => this.setBus(id);
    m.onMapSelect = (id) => this.setMap(id);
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
    this.bus.setType(id);
    this.scene.add(this.bus.model.root);
    this.bus.reset(this.path.stops[0].s + 10);
    const p = PRESETS[this.settings.timeOfDay];
    for (const h of this.bus.model.headlights) ((h as THREE.Mesh).material as THREE.MeshBasicMaterial).color.set(p.headlights ? '#fffbe0' : '#d8d2b8');
  }

  /** Changing the landscape regenerates everything: save and reload the page. */
  private setMap(id: MapId) {
    if (id === activeMap().id) return;
    this.settings.map = id;
    saveSettings(this.settings);
    location.reload();
  }

  private get comfortMul() {
    return BUS_TYPES[this.bus.typeId]?.comfortMul ?? 1;
  }

  // ---------------- state changes ----------------
  private resetRun() {
    this.run = { fares: 0, tips: 0, hornBonus: 0, penalties: 0, comfort: 100, comfortSum: 0, time: 0, honked: new Set(), doorsWarned: false, fell: false };
  }

  private get money() {
    return this.run.fares + this.run.tips + this.run.hornBonus - this.run.penalties;
  }

  private toMenu() {
    this.state = 'menu';
    this.traffic.clear();
    this.stops.reset();
    this.bus.reset(this.path.stops[0].s + 10);
    this.rig.mode = 'chase';
    this.hud.setVisible(false);
    this.touch.setVisible(false);
    const st = this.path.stops;
    this.menus.setTitleInfo(this.progress, `${st[0].name} → ${st[st.length - 1].name} · ${(this.path.length / 1000).toFixed(0)} km · ${st.length - 2} village stops`);
    this.menus.show('title');
    this.audio.idle();
  }

  private startRun() {
    if (this.viewShifted) {
      this.viewShifted = false;
      this.camera.clearViewOffset();
    }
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
    this.rig.mode = 'chase';
    this.rig.snap(this.bus);
    this.state = 'playing';
    this.menus.show(null);
    this.hud.setVisible(true);
    this.touch.setVisible(this.mobile);
    this.hud.toast(`Next stop: ${this.path.stops[1].name}`, 'info');
    this.announceLeg(0);
  }

  private pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.menus.show('pause');
    this.touch.setVisible(false);
    this.audio.suspend();
  }

  private resume() {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.menus.show(null);
    this.touch.setVisible(this.mobile);
    this.audio.resume();
    this.clock.update();
  }

  private crash(msg: string) {
    if (this.state !== 'playing') return;
    this.state = 'crashed';
    this.touch.setVisible(false);
    this.hud.prompt(null);
    this.audio.idle();
    const canContinue = this.stops.next - 1 >= 0;
    setTimeout(() => {
      if (this.state === 'crashed') this.menus.showCrash(msg, canContinue);
    }, 1600);
  }

  private continueFromStop() {
    const idx = Math.max(0, this.stops.next - 1);
    const st = this.path.stops[idx];
    this.run.penalties += 500;
    this.run.fell = false;
    this.stops.resumeAt(idx);
    this.traffic.clear();
    this.bus.reset(st.s + 14);
    this.rig.snap(this.bus);
    this.run.comfort = Math.max(this.run.comfort, 60);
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
    const score = Math.max(0, Math.round(earnings + avg * 12 + this.bus.health * 6 + Math.max(0, 720 - r.time) * 2));
    const newBest = score > this.progress.bestScore;
    this.progress.bestScore = Math.max(this.progress.bestScore, score);
    this.progress.totalMoney += Math.max(0, earnings);
    this.progress.routesCompleted++;
    saveProgress(this.progress);
    const summary: RunSummary = {
      fares: r.fares,
      tips: r.tips,
      hornBonus: r.hornBonus,
      penalties: r.penalties,
      passengersCarried: this.stops.carried,
      avgComfort: avg,
      timeSec: r.time,
      earnings,
      score,
      newBest,
    };
    setTimeout(() => this.menus.showComplete(summary), 900);
  }

  private onResize() {
    if (this.viewShifted) {
      this.viewShifted = false; // re-applied next frame with the new size
      this.camera.clearViewOffset();
    }
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  // ---------------- main loop ----------------
  private frame() {
    this.clock.update();
    const dt = Math.min(this.clock.getDelta(), 1 / 20);
    const actions = this.input.consume();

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
    if (this.state === 'menu' || this.state === 'loading') {
      // attract mode: slow front three-quarter sweep along the road (stays clear of houses)
      this.attractAngle += dt;
      const b = this.bus.model.root.position;
      const a = this.bus.heading - 0.08 + 0.3 * Math.sin(this.attractAngle * 0.18);
      const r = CONFIG.bus.length * 1.25;
      // in the bus picker, shift the projection so the bus sits above the card
      const garage = this.menus.current === 'garage';
      if (garage !== this.viewShifted) {
        this.viewShifted = garage;
        if (garage) this.camera.setViewOffset(window.innerWidth, window.innerHeight, 0, window.innerHeight * 0.26, window.innerWidth, window.innerHeight);
        else this.camera.clearViewOffset();
      }
      this.camera.position.set(b.x + Math.cos(a) * r, b.y + 3.6 + Math.sin(this.attractAngle * 0.13) * 1.2, b.z + Math.sin(a) * r);
      this.camera.lookAt(b.x, b.y + 2.2, b.z);
      if (this.camera.fov !== CONFIG.camera.fov) {
        this.camera.fov = CONFIG.camera.fov;
        this.camera.updateProjectionMatrix();
      }
      this.bus.model.exterior.visible = true;
      this.bus.model.interior.visible = false;
      for (const w of this.bus.model.wheels) w.visible = true;
    } else if (!this.debugCam) this.rig.update(dt, this.bus);

    this.world.update(dt, this.camera.position, this.bus.s);
    this.waterFx.update(dt);
    this.dust.update(dt, this.bus);
    flagTime.value += dt;
    this.sky.update(this.camera, this.bus.model.root.position);
    this.mountains.update(this.camera);
    this.renderer.render(this.scene, this.camera);
    this.fpsMeter.update(dt, this.renderer);
  }

  private updatePlaying(dt: number, actions: string[]) {
    const run = this.run;
    const bus = this.bus;
    const G = CONFIG.gameplay;
    run.time += dt;

    for (const a of actions) {
      if (a === 'pause') return this.pause();
      if (a === 'camera') {
        const m = this.rig.cycle(bus);
        this.hud.toast(m === 'chase' ? '🎥 Chase camera' : m === 'cabin' ? '🎥 Driver cabin' : '🎥 Cinematic', 'info');
      }
      if (a === 'doors') {
        if (!bus.doorsOpen && Math.abs(bus.speed) > 1.5) this.hud.toast('Stop the bus first!', 'bad');
        else {
          bus.doorsOpen = !bus.doorsOpen;
          this.audio.door(bus.doorsOpen);
        }
      }
      if (a === 'horn') this.checkHornBonus();
    }

    // physics (fixed sub-steps; events copied out after every step)
    const di = this.input.drive(dt);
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
        run.comfort -= 6 + e.impact * 2;
        run.penalties += 40;
        this.audio.crash(Math.min(1, e.impact / 6));
        this.hud.toast('Bang! −रु 40', 'bad');
      } else if (e.type === 'fall') {
        run.fell = true;
        this.audio.crash(1);
      } else if (e.type === 'crashed') {
        if (run.fell) {
          run.penalties += G.edgeFallPenalty;
          this.crash('The bus went over the edge into the valley. Drive slower near the drop!');
        } else this.crash('The bus is too damaged to continue.');
        return;
      }
    }
    if (bus.state === 'falling') {
      this.hud.prompt(null);
      return;
    }

    // traffic
    this.traffic.update(dt, bus);
    for (const e of this.traffic.events) {
      if (e.type === 'collision') {
        const dmg = CONFIG.bus.collisionDamage * clamp(e.impact / 8, 0.4, 2);
        bus.health -= dmg;
        run.penalties += CONFIG.traffic.collisionPenalty;
        run.comfort -= 25;
        bus.speed *= 0.25;
        this.audio.crash(clamp(e.impact / 10, 0.4, 1));
        this.hud.toast(`Collision with a ${e.kind}! −${rupees(CONFIG.traffic.collisionPenalty)}`, 'bad');
        if (bus.health <= 0) {
          bus.health = 0;
          this.crash('Head-on collision. Keep left and honk before blind corners!');
          return;
        }
      } else if (e.type === 'honk') this.audio.otherHorn(e.dist);
    }

    // stops & passengers
    this.stops.update(dt, bus, run.comfort);
    for (const e of this.stops.events) {
      if (e.type === 'fare') {
        run.fares += e.fare;
        run.tips += e.tip;
        this.audio.coin();
        this.hud.toast(`+${rupees(e.fare)}${e.tip > 0 ? `  (+${e.tip} tip)` : ''}`, 'good');
      } else if (e.type === 'served') {
        const nxt = this.path.stops[e.index + 1];
        this.audio.chime();
        if (nxt) this.hud.toast(`Next stop: ${nxt.name}`, 'info');
        this.announceLeg(e.index);
      } else if (e.type === 'missed') {
        run.comfort -= 15;
        this.hud.toast(`Missed ${e.stop.name}! Passengers are upset`, 'bad');
        this.announceLeg(e.index);
      } else if (e.type === 'complete') {
        this.finishRoute();
        return;
      }
    }

    // passenger comfort
    const fwd = bus.speed > 0.5;
    const decel = fwd ? -bus.longAccel : 0;
    const cm = this.comfortMul;
    if (decel > G.brakeComfortThreshold) run.comfort -= (decel - G.brakeComfortThreshold) * 4 * cm * dt;
    const lat = Math.abs(bus.latAccel);
    if (lat > G.lateralComfortThreshold) run.comfort -= (lat - G.lateralComfortThreshold) * 5 * cm * dt;
    if (scraping) run.comfort -= 6 * dt;
    if (bus.doorsOpen && Math.abs(bus.speed) > 1.5) {
      run.comfort -= G.doorsOpenMovingPenalty * dt;
      if (!run.doorsWarned) {
        this.hud.toast('Close the doors while driving!', 'bad');
        run.doorsWarned = true;
      }
    } else if (!bus.doorsOpen) run.doorsWarned = false;
    if (decel < 1.5 && lat < 1.8 && !scraping) run.comfort += G.comfortRecoverPerSec * dt;
    run.comfort = clamp(run.comfort, 0, 100);
    run.comfortSum += run.comfort * dt;

    // HUD
    const st = this.stops.current;
    this.hud.update(dt, {
      kmh: bus.kmh,
      money: this.money,
      passengers: this.stops.riders.length,
      capacity: G.capacity,
      health: bus.health,
      comfort: run.comfort,
      nextStopName: st ? st.name : 'Arrived',
      nextStopNe: st ? st.nameNe : '',
      distToStop: st ? st.s - bus.s : 0,
      progress: clamp(bus.s / this.path.length, 0, 1),
      stopFractions: [],
      stopsDone: this.stops.next - 1,
      doorsOpen: bus.doorsOpen,
    });
    const pr = this.stops.promptText(bus, this.mobile);
    if (pr) this.hud.prompt(pr.text, pr.ok);
    else if (bus.doorsOpen && Math.abs(bus.speed) > 1) this.hud.prompt(`Doors open! Close them (${this.mobile ? '🚪' : 'E'})`);
    else this.hud.prompt(null);

    // audio
    let wp = 0;
    for (const ws of this.path.waterfalls) wp = Math.max(wp, 1 - Math.abs(ws - bus.s) / 160);
    this.audio.update({
      speed: bus.speed,
      throttle: di.throttle,
      brake: di.brake,
      horn: this.input.hornHeld,
      waterProximity: clamp(wp, 0, 1),
      forest: this.path.forestMask[bus.idx],
      scraping,
      dt,
    });
  }

  /** Tell the driver what the next stretch of road is like. */
  private announceLeg(k: number) {
    const leg = this.path.legs[k];
    if (!leg) return;
    setTimeout(() => {
      if (this.state === 'playing') this.hud.toast(`${leg.titleNe} · ${leg.title}`, 'info', 5000);
    }, 1800);
  }

  private checkHornBonus() {
    const s = this.bus.s;
    const [a, b] = CONFIG.gameplay.hornWindow;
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
