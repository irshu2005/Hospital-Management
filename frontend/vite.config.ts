import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // Same-origin in dev too: the browser talks only to Vite, which forwards /api to the ASP.NET backend.
    proxy: { '/api': { target: process.env.VITE_API_TARGET ?? 'http://localhost:5080', changeOrigin: false } },
  },
  build: { sourcemap: false },
})
