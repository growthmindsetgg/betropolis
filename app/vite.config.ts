import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: './', // relative paths so the build works under /betropolis/ on GitHub Pages
  plugins: [react()],
  define: { 'process.env': {} },
})
