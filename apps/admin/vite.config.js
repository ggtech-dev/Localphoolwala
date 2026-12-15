import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// The dev server forwards /api and /uploads to the API, so the app never needs CORS in development.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const api = env.API_URL || 'http://localhost:6060';
  return {
    plugins: [react()],
    server: {
      port: Number(env.PORT || 6104),
      strictPort: true,
      proxy: { '/api': api, '/uploads': api },
    },
    preview: { port: Number(env.PORT || 6104), proxy: { '/api': api, '/uploads': api } },
  };
});