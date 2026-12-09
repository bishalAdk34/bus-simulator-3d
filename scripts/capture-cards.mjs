/**
 * Re-captures the route / landscape card pictures (src/assets/cards/<id>.jpg)
 * from the running game, so they always match what you'll actually drive.
 *
 *   npm run dev -- --port 5299          (in another terminal)
 *   node scripts/capture-cards.mjs [id ...]      (needs the playwright package)
 *
 * Each shot jumps to a recognisable stop (?at=…), hides the HUD and frames
 * the bus from a three-quarter view looking up the road.
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const BASE = process.env.BASE ?? 'http://localhost:5299/';
const OUT = process.env.OUT ?? join(process.cwd(), 'src/assets/cards');
mkdirSync(OUT, { recursive: true });

// id → [stop to jump to, metres past it to stand, camera: side (+ hill / - valley), height, distance behind]
const SHOTS = {
  'pokhara-kathmandu': ['muglin', -168, -3, 7, 19],
  'kathmandu-chitwan': ['muglin', -60, -2, 5.5, 17],
  'pokhara-beni': ['naudanda', -120, -2.5, 5.5, 17],
  'kathmandu-butwal': ['kawasoti', -80, -2.5, 5.5, 18],
  hills: ['deurali', -90, -2.5, 5.5, 17],
  mustang: ['marpha', -120, -2.5, 5.5, 18],
  terai: ['daldale', -90, -2.5, 5.5, 18],
  ilam: ['sakhejung', -100, -2.5, 5.5, 17],
  nagarkot: ['kamal', -90, -2.5, 5.5, 17],
};

const ids = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SHOTS);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
for (const id of ids) {
  const [at, past, side, height, back] = SHOTS[id];
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  page.on('pageerror', (e) => console.log(id, 'ERR', e.message));
  await page.addInitScript((route) => {
    const k = 'pahadi-bus.settings.v1';
    const s = JSON.parse(localStorage.getItem(k) || '{}');
    localStorage.setItem(k, JSON.stringify({ ...s, route, quality: 'high', timeOfDay: 'day', showFps: false }));
  }, id);
  await page.goto(`${BASE}?touch=0&at=${at}`);
  const start = page.locator('[data-act="start"] >> visible=true').first();
  await start.waitFor({ timeout: 90000 });
  await page.waitForTimeout(6000);
  for (let tries = 0; tries < 5; tries++) {
    if (await page.evaluate(() => window.game.state === 'playing')) break;
    await page.evaluate(() => window.game.menus.onStart());
    await page.waitForTimeout(3000);
  }
  if (!(await page.evaluate(() => window.game.state === 'playing'))) {
    console.log(id, 'did not start, skipped');
    await page.close();
    continue;
  }
  await page.waitForTimeout(4000);
  await page.evaluate(([past, side, height, back]) => {
    const g = window.game;
    const st = g.path.stops[g.stops.next];
    g.bus.reset(st.s + past);
    g.debugCam = true;
    const h = g.path.headingAt(g.bus.s);
    const fx = Math.cos(h), fz = Math.sin(h);
    const rx = -fz, rz = fx; // right (hill side)
    const b = g.bus.model.root.position;
    g.camera.position.set(b.x - fx * back + rx * side, b.y + height, b.z - fz * back + rz * side);
    g.camera.lookAt(b.x + fx * 28, b.y + 1.5, b.z + fz * 28);
  }, [past, side, height, back]);
  // only the 3D view: hide HUD, subtitles, toasts, touch controls
  await page.addStyleTag({ content: 'body > *:not(#app) { display: none !important; }' });
  await page.waitForTimeout(12000); // let chunks stream in
  await page.locator('canvas').first().screenshot({ path: join(OUT, `${id}.jpg`), type: 'jpeg', quality: 82 });
  console.log('captured', id);
  await page.close();
}
await browser.close();
