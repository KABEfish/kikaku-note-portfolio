import { defineConfig } from 'vite'
export default defineConfig({
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    lib: { entry: 'src/main.tsx', name: 'KikakuUI', formats: ['iife'], fileName: () => 'ui.js' },
    minify: 'esbuild',
  },
})
