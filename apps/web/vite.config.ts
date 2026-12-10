import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const daemonTarget = process.env.FORGEDESK_DAEMON_URL || 'http://127.0.0.1:4310';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/api': {
        target: daemonTarget,
        changeOrigin: true,
      },
      '/ws': {
        target: daemonTarget,
        ws: true,
        changeOrigin: true,
      },
    },
  },
});
