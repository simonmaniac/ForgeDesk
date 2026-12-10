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
        configure: (proxy) => {
          proxy.on('error', (err) => {
            const code = (err as NodeJS.ErrnoException).code;
            // Ignore benign Windows browser-reload / startup-race socket aborts
            if (code === 'ECONNABORTED' || code === 'ECONNRESET' || code === 'ECONNREFUSED') {
              return;
            }
            console.error('[vite ws proxy]', err.message);
          });
        },
      },
    },
  },
});
