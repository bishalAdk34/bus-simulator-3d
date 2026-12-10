/**
 * Records the Pokhara Lakeside flythrough frame by frame (frozen clock, so the
 * video is perfectly smooth however slow a frame is), then encodes it with ffmpeg.
 *
 *   npx vite --config lakeside/vite.config.mjs   (terminal 1, from the project root)
 *   node lakeside/record.mjs                   → out/lakeside/pokhara-lakeside.mp4
 *   node lakeside/record.mjs --shots 0,10,20   → out/lakeside/shots/t-10.0.jpg …
 *
 * Needs the playwright package (npm i -D playwright) or PW=<path to playwright/index.mjs>.
 * Uses the system Chrome with the real GPU. An interrupted run resumes.
 */
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const pw = process.env.PW ? await import(pathToFileURL(process.env.PW).href) : await import('playwright');
const chromium = pw.chromium ?? pw.default.chromium;

const BASE = process.env.BASE ?? 'http://localhost:5310/lakeside/';
const OUT = process.env.OUT ?? join(process.cwd(), 'out/lakeside');
const args = process.argv.slice(2);
const shotsArg = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null;
const FPS = 30, DURATION = 40;
const W = shotsArg ? 1280 : 1920, H = shotsArg ? 720 : 1080;

const browser = await chromium.launch({
  channel: 'chrome',
  headless: !process.env.HEADED,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-sandbox', '--enable-features=Vulkan'],
});
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('console:', m.text()); });
await page.goto(`${BASE}?record&w=${W}&h=${H}`);
await page.waitForFunction(() => window.lake && window.lake.ready, null, { timeout: 180000 });
console.log('info', JSON.stringify(await page.evaluate(() => window.lake.info())));

async function frame(t, file) {
  const url = await page.evaluate((tt) => window.lake.frame(tt, 0.95), t);
  writeFileSync(file, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
}

if (shotsArg) {
  const dir = join(OUT, 'shots');
  mkdirSync(dir, { recursive: true });
  for (const t of shotsArg.split(',').map(Number)) {
    const t0 = Date.now();
    await frame(t, join(dir, `t-${t.toFixed(1)}.jpg`));
    console.log(`t=${t} ${Date.now() - t0} ms`);
  }
} else {
  const dir = join(OUT, 'frames');
  mkdirSync(dir, { recursive: true });
  const N = FPS * DURATION;
  const t0 = Date.now();
  // warm up (shader compile, reflection targets)
  await page.evaluate(() => window.lake.render(0));
  for (let i = 0; i < N; i++) {
    const f = join(dir, `f-${String(i).padStart(4, '0')}.jpg`);
    if (existsSync(f)) continue;
    await frame(i / FPS, f);
    if (i % 30 === 0) console.log(`frame ${i}/${N}  ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
  const mp4 = join(OUT, 'pokhara-lakeside.mp4');
  const r = spawnSync('ffmpeg', ['-y', '-framerate', String(FPS), '-i', join(dir, 'f-%04d.jpg'), '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4], { stdio: 'inherit' });
  console.log(r.status === 0 ? `wrote ${mp4}` : 'ffmpeg failed');
}
await browser.close();
