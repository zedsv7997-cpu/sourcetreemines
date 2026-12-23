import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // CSP không cho phông chữ dạng data:, nên không nhúng file nhỏ vào CSS.
  build: { assetsInlineLimit: 0 },
  test: { environment: 'jsdom', setupFiles: './src/testsetup.ts' },
})
