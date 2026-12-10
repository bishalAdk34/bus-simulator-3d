/**
 * Records the Pokhara Lakeside flythrough (the title-screen scene) to an MP4, and the
 * still frames for the making-of page.
 *
 *   npm run dev                                      (in another terminal)
 *   node scripts/record-lakeside.mjs                 → out/pokhara-lakeside.mp4 (1920×1080, 30 fps, one loop)
 *   node scripts/record-lakeside.mjs --title         → also replace the title-menu video (src/assets/video/lakeside-title.*)
 *                                                      with this recording (off by default: that video is a hand-picked file)
 *   (don't edit project files while it records: a dev-server reload would end the run)
 *   node scripts/record-lakeside.mjs --resume        → carry on from the last saved frame after an interruption
 *   node scripts/record-lakeside.mjs --stages        → out/making-of/stage-N.png (one still per build stage; skips ones already saved)
 *   node scripts/record-lakeside.mjs --shots 0,10,20 → out/shots/t-<s>.png (quick look at chosen times)
 *
 * How it works: the page runs with ?lakeside=record, so the scene's clock is frozen and only
 * moves when this script calls window.lakeside.step(). Every frame is exactly 1/30 s of
 * scene time no matter how long it takes to draw, so the video is smooth even on a slow
 * machine. Each frame is saved as a JPEG (quality 95), then ffmpeg encodes them to H.264.
 *
 * Env: BASE (default http://localhost:5173/), W / H (default 1920 / 1080), QUALITY (high),
 *      HEADED=1 to watch the browser draw (uses the real GPU; faster on some machines).
 */
import { chromium } from 'playwright';
import { mkdirSync, rmSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const BASE = process.env.BASE ?? 'http://localhost:5173/';
const W = +(process.env.W ?? 1920);
const H = +(process.env.H ?? 1080);
const QUALITY = process.env.QUALITY ?? 'high';
const OUT = join(process.cwd(), 'out');
const args = process.argv.slice(2);
const mode = args.includes('--stages') ? 'stages' : args.includes('--shots') ? 'shots' : 'video';

const browser = await chromium.launch({
  channel: 'chrome', // the system Chrome: no browser download needed
  headless: !process.env.HEADED,
  args: ['--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--use-angle=default'],
});
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', (e) => console.log('page error:', e.message));
page.on('console', (m) => m.type() === 'error' && console.log('console:', m.text()));

async function open(extra = '') {
  await page.goto(`${BASE}?lakeside=record&quality=${QUALITY}${extra}`);
  await page.waitForFunction(() => window.lakeside?.ready, null, { timeout: 120000 });
  const gpu = await page.evaluate(() => {
    const gl = document.querySelector('canvas').getContext('webgl2');
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown';
  });
  console.log('renderer:', gpu);
}

const canvasShot = (path) => page.locator('canvas').screenshot({ path, type: 'png' });
// video frames: JPEG at 95 encodes ~3× faster than PNG and is invisible after the H.264 pass
const frameShot = (path) => page.screenshot({ path, type: 'jpeg', quality: 95 });

if (mode === 'shots') {
  const times = (args[args.indexOf('--shots') + 1] ?? '0,10,20,30').split(',').map(Number);
  const dir = join(OUT, 'shots');
  mkdirSync(dir, { recursive: true });
  await open();
  for (const t of times) {
    await page.evaluate((t) => window.lakeside.setTime(t), t);
    await canvasShot(join(dir, `t-${t}.png`));
    console.log('shot', t, await page.evaluate(() => window.lakeside.info()));
  }
} else if (mode === 'stages') {
  const dir = join(OUT, 'making-of');
  mkdirSync(dir, { recursive: true });
  const HERO_T = +(process.env.HERO_T ?? 20);
  for (let s = 1; s <= 8; s++) {
    if (existsSync(join(dir, `stage-${s}.png`))) continue;
    await open(`&stage=${s}&t=${HERO_T}`);
    await page.waitForTimeout(300);
    await canvasShot(join(dir, `stage-${s}.png`));
    console.log('stage', s, await page.evaluate(() => window.lakeside.info()));
  }
  // an aerial of the whole layout, for the "plan" section
  for (const s of [1, 8]) {
    if (existsSync(join(dir, `aerial-${s}.png`))) continue;
    await open(`&stage=${s}&shot=aerial`);
    await canvasShot(join(dir, `aerial-${s}.png`));
  }
} else {
  const frames = join(OUT, 'frames');
  const resume = args.includes('--resume') && existsSync(frames);
  if (existsSync(frames) && !resume) rmSync(frames, { recursive: true });
  mkdirSync(frames, { recursive: true });
  await open();
  const loop = await page.evaluate(() => window.lakeside.loop);
  const n = Math.round(loop * 30);
  // every motion is a function of time, so jumping the clock to frame k0 continues exactly
  const k0 = resume ? readdirSync(frames).filter((f) => f.endsWith('.jpg')).length : 0;
  if (k0) {
    await page.evaluate((t) => window.lakeside.setTime(t), k0 / 30);
    console.log('resuming at frame', k0);
  }
  const t0 = Date.now();
  for (let k = k0; k < n; k++) {
    await page.evaluate(() => window.lakeside.step());
    await frameShot(join(frames, `f${String(k).padStart(5, '0')}.jpg`));
    if (k % 60 === 0) console.log(`frame ${k}/${n}  ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
  await browser.close();
  const mp4 = join(OUT, 'pokhara-lakeside.mp4');
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', join(frames, 'f%05d.jpg'), '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4], { stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
  console.log('wrote', mp4);
  if (!args.includes('--title')) process.exit(0);
  // the light copy that plays behind the title menu, plus its poster (first frame)
  const web = join(process.cwd(), 'src', 'assets', 'video');
  mkdirSync(web, { recursive: true });
  const w = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', mp4, '-vf', 'scale=1280:-2', '-c:v', 'libx264', '-preset', 'slow', '-crf', '30', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-an', '-movflags', '+faststart', join(web, 'lakeside-title.mp4')], { stdio: 'inherit' });
  if (w.status !== 0) process.exit(w.status ?? 1);
  // VP9 copy for Chromium builds that cannot play H.264
  const m = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', mp4, '-vf', 'scale=1280:-2', '-c:v', 'libvpx-vp9', '-crf', '46', '-b:v', '0', '-row-mt', '1', '-deadline', 'good', '-cpu-used', '3', '-an', join(web, 'lakeside-title.webm')], { stdio: 'inherit' });
  if (m.status !== 0) process.exit(m.status ?? 1);
  const p = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', join(frames, 'f00000.jpg'), '-vf', 'scale=1280:-2', '-q:v', '5', join(web, 'lakeside-title.jpg')], { stdio: 'inherit' });
  if (p.status !== 0) process.exit(p.status ?? 1);
  console.log('wrote', join(web, 'lakeside-title.{mp4,webm}'), 'and its poster');
  process.exit(0);
}
await browser.close();
