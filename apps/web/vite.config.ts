import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd() + '/../..', '');
  const apiTarget = env.VITE_PROXY_TARGET || `http://localhost:${env.PORT || '8080'}`;
  const wsTarget = apiTarget.replace(/^http/, 'ws');

  return {
    plugins: [react()],
    server: {
      port: 5173,
      host: true,
      proxy: {
        '/api': apiTarget,
        '/ws': {
          target: wsTarget,
          ws: true,
        },
      },
    },
  };
});
