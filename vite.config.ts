import { defineConfig } from 'vite';

// base './' keeps asset paths relative so the build works inside Capacitor (file:// / capacitor://).
export default defineConfig({
  base: './',
  // out/ holds rendered video frames: never let them trigger a reload mid-recording
  server: { host: false, port: 5173, watch: { ignored: ['**/out/**'] } },
  build: { target: 'es2020', chunkSizeWarningLimit: 1500 },
});
