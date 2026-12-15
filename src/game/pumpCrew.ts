import * as THREE from 'three';
import type { Bus } from '../bus/Bus';
import type { RoadPath } from '../road/RoadPath';
import { nearHeight } from '../scenery/terrain';
import { Rng } from '../utils/rng';
import { Person, randomLook, type PersonLook } from './people';
import { SERVICE_SPOTS } from './services';

/** One worker at the pump: stands at their post, walks to the bus when called, walks back when done. */
interface Worker {
  p: Person;
  home: THREE.Vector3;
  road: THREE.Vector3; // a point on the road, to face while idle
  state: 'home' | 'going' | 'working' | 'returning';
}

const FORECOURT = 0.2; // m the concrete stands above the ground

/**
 * The people at a petrol pump: an attendant who brings the nozzle to the tank
 * (with the hose drawn from the dispenser) and a mechanic who works at the
 * bus's nose. Only the pump nearest the bus is staffed.
 */
export class PumpCrew {
  private group = new THREE.Group();
  private rng = new Rng(771);
  private at = -1; // stop index of the staffed pump
  private attendant: Worker | null = null;
  private mechanic: Worker | null = null;
  private hose: THREE.Mesh | null = null;
  private hoseMat = new THREE.MeshLambertMaterial({ color: '#16161a' });

  constructor(private path: RoadPath, scene: THREE.Scene) {
    this.group.name = 'pump-crew';
    scene.add(this.group);
  }

  /** The nozzle is in the tank. */
  get fuelling(): boolean {
    return this.attendant?.state === 'working';
  }

  /** The mechanic is at the bus. */
  get repairing(): boolean {
    return this.mechanic?.state === 'working';
  }

  clear() {
    this.dropHose();
    for (const w of [this.attendant, this.mechanic]) if (w) this.group.remove(w.p.group);
    this.attendant = this.mechanic = null;
    this.at = -1;
  }

  /** @param pumps stop indices with a pump. `fuel` / `fix`: that job is wanted on the parked bus. */
  update(dt: number, bus: Bus, pumps: Iterable<number>, fuel: boolean, fix: boolean) {
    let near = -1;
    for (const k of pumps) if (Math.abs(this.path.stops[k].s + SERVICE_SPOTS.pump - bus.s) < 220) near = k;
    if (near !== this.at) {
      this.clear();
      if (near >= 0) this.staff(near);
    }
    if (!this.attendant || !this.mechanic) return;
    const D = bus.model.dims;
    this.step(dt, this.attendant, fuel, bus, -D.L * 0.26, -D.W / 2 - 0.55);
    this.step(dt, this.mechanic, fix, bus, D.L / 2 + 0.75, 0);
    if (this.fuelling && !this.hose) this.drawHose();
    else if (!this.fuelling && this.hose) this.dropHose();
  }

  /** A point on the valley side, `e` metres out from the road edge. */
  private spot(s: number, e: number, lift = FORECOURT): THREE.Vector3 {
    const i = this.path.idx(s);
    const out = { x: 0, z: 0 };
    const y = nearHeight(this.path, i, -(this.path.width[i] * 0.5 + e), out);
    return new THREE.Vector3(out.x, y + lift, out.z);
  }

  private staff(k: number) {
    this.at = k;
    const s = this.path.stops[k].s + SERVICE_SPOTS.pump;
    const hire = (look: Partial<PersonLook>, home: THREE.Vector3, at: number): Worker => {
      const base = randomLook(this.rng);
      const p = new Person(this.rng, { ...base, woman: false, outfit: 'shirt', shawl: null, bag: null, doko: false, backpack: false, stoop: 0, hat: 'hair', hatColor: '#16110d', ...look });
      const w: Worker = { p, home, road: this.spot(at, -2, 0), state: 'home' };
      p.group.position.copy(home);
      p.face(w.road);
      this.group.add(p.group);
      return w;
    };
    // pump staff in company green, the mechanic in oily blue overalls
    this.attendant = hire({ top: '#1d8a4e', bottom: '#2c2c34' }, this.spot(s - 4, 4), s - 4);
    this.mechanic = hire({ top: '#2b4a7a', bottom: '#2b4a7a' }, this.spot(s + 5, 4.4), s + 5);
  }

  private step(dt: number, w: Worker, wanted: boolean, bus: Bus, lx: number, lz: number) {
    if (wanted && (w.state === 'home' || w.state === 'returning')) {
      w.state = 'going';
      w.p.speed = 2;
      bus.model.root.updateMatrixWorld();
      const to = new THREE.Vector3(lx, 0, lz).applyMatrix4(bus.model.root.matrixWorld);
      to.y = this.path.heightAt(bus.s) + 0.05;
      w.p.walkTo(to, () => {
        w.state = 'working';
        w.p.working = true;
        w.p.face(new THREE.Vector3(lz === 0 ? 0 : lx, 0, 0).applyMatrix4(bus.model.root.matrixWorld));
      });
    } else if (!wanted && (w.state === 'working' || w.state === 'going')) {
      w.state = 'returning';
      w.p.working = false;
      w.p.speed = 1.4;
      w.p.walkTo(w.home, () => {
        w.state = 'home';
        w.p.face(w.road);
      });
    }
    w.p.update(dt);
  }

  private drawHose() {
    const s = this.path.stops[this.at].s + SERVICE_SPOTS.pump;
    const from = this.spot(s - 1.5, 5.6, FORECOURT + 1.4);
    const man = this.attendant!.p.group;
    // the nozzle is held out in front of the attendant
    const to = man.position.clone().add(new THREE.Vector3(Math.sin(man.rotation.y) * 0.45, 1.05, Math.cos(man.rotation.y) * 0.45));
    const a = from.clone().lerp(to, 0.3);
    const b = from.clone().lerp(to, 0.7);
    a.y = this.spot(s - 1.5, 4).y + 0.12;
    b.y = man.position.y + 0.4;
    const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([from, a, b, to]), 28, 0.035, 6);
    this.hose = new THREE.Mesh(geo, this.hoseMat);
    this.hose.castShadow = true;
    this.group.add(this.hose);
  }

  private dropHose() {
    if (!this.hose) return;
    this.group.remove(this.hose);
    this.hose.geometry.dispose();
    this.hose = null;
  }
}
