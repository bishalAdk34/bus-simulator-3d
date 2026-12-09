import { defineConfig } from 'vite';

// base './' keeps asset paths relative so the build works inside Capacitor (file:// / capacitor://).
export default defineConfig({
  base: './',
  server: { host: false, port: 5173 },
  build: { target: 'es2020', chunkSizeWarningLimit: 1500 },
});
