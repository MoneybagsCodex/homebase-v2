import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Dev: `npm run dev` runs the API on :3460 and Vite on :5173 with /api proxied.
const API = `http://127.0.0.1:${process.env.PORT || 3460}`;
export default defineConfig({
  plugins: [react()],
  server: { host: '127.0.0.1', proxy: { '/api': API } },
});
