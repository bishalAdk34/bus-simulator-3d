import * as THREE from 'three';
import { LakesideScene, FINAL_STAGE, type Shot } from './LakesideScene';
import { setActiveRoute } from '../../game/maps';
import { applyBusType, type BusId } from '../../bus/busTypes';
import { flagTime } from '../props';
import type { Quality } from '../../game/config';

/**
 * The Lakeside scene on its own page, without the game:
 *   ?lakeside=view     watch the flythrough in real time (drag-free, just the camera path)
 *   ?lakeside=record   frozen clock, driven from outside by scripts/record-lakeside.mjs:
 *                      window.lakeside.step(), .setTime(t), .setStage(n), .setShot(name)
 * Extra params: &stage=1..8, &quality=low|medium|high, &bus=<id>, &t=<seconds>, &shot=aerial
 */
export function runStandalone(mode: string, app: HTMLElement) {
  const q = new URLSearchParams(location.search);
  const record = mode === 'record';
  const quality = (q.get('quality') as Quality) || 'high';
  const bus = (q.get('bus') as BusId) || 'pahadi';
  setActiveRoute('pokhara-kathmandu', 1);
  applyBusType(bus);

  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: record, powerPreference: 'high-performance' });
  renderer.setPixelRatio(record ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = quality !== 'low';
  renderer.shadowMap.type = THREE.PCFShadowMap;
  app.appendChild(renderer.domElement);
  document.body.classList.add('lakeside-only');

  const make = (stage: number) =>
    new LakesideScene({ quality, mobile: false, bus, width: window.innerWidth, height: window.innerHeight, shadows: renderer.shadowMap.enabled, stage });
  let scene = make(+(q.get('stage') ?? FINAL_STAGE) || FINAL_STAGE);
  scene.shot = (q.get('shot') as Shot) || 'path';
  scene.setTime(+(q.get('t') ?? 0) || 0);

  const FPS = 30;
  const frame = (dt: number) => {
    flagTime.value += dt;
    scene.update(dt);
    scene.render(renderer);
  };

  const api = {
    ready: true,
    loop: LakesideScene.LOOP,
    /** Advance n frames of 1/30 s and draw. */
    step(n = 1) {
      for (let k = 0; k < n; k++) frame(1 / FPS);
    },
    setTime(t: number) {
      flagTime.value = t;
      scene.setTime(t);
      scene.render(renderer);
    },
    setStage(n: number) {
      const { time, shot } = scene;
      scene.dispose();
      scene = make(n);
      scene.shot = shot;
      scene.setTime(time);
      scene.render(renderer);
    },
    setShot(s: Shot) {
      scene.shot = s;
      scene.setTime(scene.time);
      scene.render(renderer);
    },
    info() {
      return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
    },
  };
  (window as unknown as { lakeside: typeof api }).lakeside = api;

  window.addEventListener('resize', () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    scene.resize(window.innerWidth, window.innerHeight);
  });

  if (record) {
    scene.render(renderer);
    return;
  }
  const clock = new THREE.Timer();
  renderer.setAnimationLoop(() => {
    clock.update();
    frame(Math.min(clock.getDelta(), 0.1));
  });
}
