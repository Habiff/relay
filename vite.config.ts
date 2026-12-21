import { cloudflare } from '@cloudflare/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// The site runs at the root on a preview URL and under /rume on habiff.si.
// Set VITE_BASE=/rume/ for a subpath build; the default stays the root.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '')
  return {
    base: env.VITE_BASE || '/',
    plugins: [react(), tailwindcss(), cloudflare()],
    server: { port: 5173, strictPort: false },
  }
})
