import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// Customer shop: port 5180 (strict — fails clearly if the port is taken instead of silently switching)
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const api = env.API_URL || 'http://localhost:5050';
  return {
    plugins: [react()],
    server: {
      port: Number(env.PORT || 5180),
      strictPort: true,
      proxy: { '/api': api, '/uploads': api, '/media': api },
    },
    preview: { port: Number(env.PORT || 5180), strictPort: true, proxy: { '/api': api, '/uploads': api, '/media': api } },
  };
});
