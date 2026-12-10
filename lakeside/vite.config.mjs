// Dev server for the Lakeside scene: no live reload (a reload would break a recording),
// and the out/ folder (frames, pages) is not watched.
import { defineConfig } from 'vite';
export default defineConfig({
  root: '.',
  server: { port: 5310, strictPort: true, hmr: false, watch: { ignored: ['**/out/**', '**/node_modules/**'] } },
});
