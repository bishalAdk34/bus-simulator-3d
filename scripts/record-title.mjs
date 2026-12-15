/**
 * Records the title-screen video: a 10-second aerial shot of the bus on the road,
 * cut to loop seamlessly (the last second cross-fades into the first).
 *
 *   npm run dev                         (in another terminal)
 *   node scripts/record-title.mjs            → src/assets/video/title-aerial.{mp4,webm,jpg}
 *   node scripts/record-title.mjs --encode   → re-encode the frames from the last recording (out/title-frames)
 *
 * The page runs with ?title=record: the game's clock is frozen on the title screen and
 * only moves when this script calls window.titleRec.step(), so every frame is exactly
 * 1/30 s of game time however slowly it draws. Needs ffmpeg on the PATH.
 *
 * Env: BASE (default http://localhost:5173/), W / H (1920 / 1080), ROUTE (route id,
 *      default: the saved one), ROAD (road number, default 4242), WARM (seconds driven
 *      before filming, default 4), HEADED=1 to watch it draw.
 */
import { chromium } from 'playwright';
import { mkdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const BASE = process.env.BASE ?? 'http://localhost:5173/';
const W = +(process.env.W ?? 1920);
const H = +(process.env.H ?? 1080);
const ROAD = process.env.ROAD ?? '4242';
const WARM = +(process.env.WARM ?? 4);
const FPS = 30;
const LOOP = 10; // seconds in the finished loop
const FADE = 1; // seconds of cross-fade at the seam
const FRAMES = (LOOP + FADE) * FPS;
const OUT_W = +(process.env.OUT_W ?? 1600); // encoded width: a menu backdrop needs no more, and the file stays small
const KBPS = +(process.env.KBPS ?? 3000); // ~3.7 MB for the 10 s loop
const TMP = join(process.cwd(), 'out', 'title-frames');
const DEST = join(process.cwd(), 'src', 'assets', 'video');

const ENCODE_ONLY = process.argv.includes('--encode'); // reuse out/title-frames from the last recording
if (!ENCODE_ONLY) {
  rmSync(TMP, { recursive: true, force: true });
  mkdirSync(TMP, { recursive: true });

  const browser = await chromium.launch({
    channel: 'chrome', // the system Chrome: no browser download needed
    headless: !process.env.HEADED,
    args: ['--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--use-angle=default'],
  });
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  page.on('pageerror', (e) => console.log('page error:', e.message));
  if (process.env.ROUTE) {
    await page.addInitScript((route) => {
      try {
        const k = 'pahadi-bus.settings.v1';
        const s = JSON.parse(localStorage.getItem(k) ?? '{}');
        localStorage.setItem(k, JSON.stringify({ ...s, route }));
      } catch {
        /* ignore */
      }
    }, process.env.ROUTE);
}
await page.goto(`${BASE}?title=record&quality=high&weather=clear&road=${ROAD}`);
await page.waitForFunction(() => window.titleRec?.ready, null, { timeout: 180000 });
// film the 3D canvas only: hide the menus, HUD and overlays
await page.addStyleTag({ content: 'body * { visibility: hidden !important; } canvas { visibility: visible !important; }' });

// let the bus get going and the world around it finish building
for (let k = 0; k < WARM * FPS; k += 10) await page.evaluate(() => window.titleRec.step(10));
await page.evaluate(() => window.titleRec.aim());
await page.evaluate(() => window.titleRec.step(1));
console.log('start', await page.evaluate(() => window.titleRec.info()));

const shot = (k) => page.locator('canvas').first().screenshot({ path: join(TMP, `f${String(k).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 95 });
const t0 = Date.now();
for (let k = 0; k < FRAMES; k++) {
  await page.evaluate(() => window.titleRec.step(1));
  await shot(k);
  if (k % 30 === 0) console.log(`frame ${k}/${FRAMES}`, await page.evaluate(() => window.titleRec.info()), `${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
await browser.close();
}

// loop: play seconds FADE..LOOP+FADE, and over the last FADE seconds dissolve into seconds 0..FADE,
// which is exactly where the loop starts again
const ff = (args) => {
  const r = spawnSync('ffmpeg', ['-loglevel', 'error', '-y', ...args], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('ffmpeg failed');
};
const loopGraph =
  `[0:v]split[a][b];` +
  `[a]trim=start=${FADE}:end=${LOOP + FADE},setpts=PTS-STARTPTS[main];` +
  `[b]trim=start=0:end=${FADE},setpts=PTS-STARTPTS[head];` +
  `[main][head]xfade=transition=fade:duration=${FADE}:offset=${LOOP - FADE},scale=${OUT_W}:-2:flags=lanczos,format=yuv420p[v]`;
const input = ['-framerate', String(FPS), '-i', join(TMP, 'f%04d.jpg')];
mkdirSync(DEST, { recursive: true });
ff([...input, '-filter_complex', loopGraph, '-map', '[v]', '-c:v', 'libx264', '-profile:v', 'high', '-level', '4.0', '-b:v', `${KBPS}k`, '-maxrate', `${KBPS * 1.5}k`, '-bufsize', `${KBPS * 2}k`, '-preset', 'slow', '-movflags', '+faststart', '-an', join(DEST, 'title-aerial.mp4')]);
ff([...input, '-filter_complex', loopGraph, '-map', '[v]', '-c:v', 'libvpx-vp9', '-b:v', `${KBPS}k`, '-row-mt', '1', '-an', join(DEST, 'title-aerial.webm')]);
ff(['-i', join(DEST, 'title-aerial.mp4'), '-frames:v', '1', '-q:v', '4', join(DEST, 'title-aerial.jpg')]);
for (const f of ['title-aerial.mp4', 'title-aerial.webm', 'title-aerial.jpg']) console.log(f, (statSync(join(DEST, f)).size / 1e6).toFixed(2), 'MB');
