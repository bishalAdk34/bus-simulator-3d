/**
 * Captures the "layer by layer" stills for the making-of page: the same
 * moment of the flight with one more layer switched on each time.
 *
 *   node lakeside/stages.mjs [t=19.5]   → out/lakeside/stages/stage-1.jpg … stage-8.jpg, poster.jpg
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const pw = process.env.PW ? await import(pathToFileURL(process.env.PW).href) : await import('playwright');
const chromium = pw.chromium ?? pw.default.chromium;
const BASE = process.env.BASE ?? 'http://localhost:5310/lakeside/';
const OUT = join(process.env.OUT ?? join(process.cwd(), 'out/lakeside'), 'stages');
const T = +(process.argv[2] ?? 19.5);
const POSTER_T = 28.5;
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
await page.goto(`${BASE}?record&w=1600&h=900`);
await page.waitForFunction(() => window.lake && window.lake.ready, null, { timeout: 180000 });

// layers in build order; each stage shows layers [0, k)
const LAYERS = [
  ['terrain-near', 'terrain-mid'],
  ['phewa'],
  ['terrain-himalaya'],
  ['forest'],
  ['town', 'promenade'],
  ['tal-barahi', 'peace-pagoda'],
  ['life'],
  ['__atmosphere'],
];
for (let k = 1; k <= LAYERS.length; k++) {
  const on = LAYERS.slice(0, k).flat();
  const url = await page.evaluate(
    ({ on, t }) => {
      const d = window.dbg;
      const all = ['terrain-near', 'terrain-mid', 'terrain-himalaya', 'phewa', 'forest', 'town', 'promenade', 'tal-barahi', 'peace-pagoda', 'life'];
      for (const c of d.scene.children) if (all.includes(c.name)) c.visible = on.includes(c.name);
      const atm = on.includes('__atmosphere');
      d.scene.fog.density = atm ? 1 : 0.0001;
      d.composer.passes[d.composer.passes.length - 1].enabled = atm;
      return window.lake.frame(t, 0.9);
    },
    { on, t: T },
  );
  writeFileSync(join(OUT, `stage-${k}.jpg`), Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
  console.log('stage', k, on.join(' '));
}
const poster = await page.evaluate((t) => window.lake.frame(t, 0.9), POSTER_T);
writeFileSync(join(OUT, 'poster.jpg'), Buffer.from(poster.slice(poster.indexOf(',') + 1), 'base64'));
const info = await page.evaluate(() => window.lake.info());
writeFileSync(join(OUT, 'info.json'), JSON.stringify(info, null, 2));
console.log('done', JSON.stringify(info));
await browser.close();
