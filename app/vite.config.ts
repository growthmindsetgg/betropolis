import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: './', // relative paths so the build works under /betropolis/ on GitHub Pages
  plugins: [react()],
  define: { 'process.env': {} },
  build: {
    chunkSizeWarningLimit: 600, // three.js alone is ~540 kB minified
    rollupOptions: {
      output: {
        // stable vendor chunks download in parallel and stay cached between deploys
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'three'
          if (id.includes('node_modules/react') || id.includes('node_modules/scheduler')) return 'react'
        },
      },
    },
  },
})
