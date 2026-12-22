import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { SECURITY_HEADERS } from './server/headers.mjs'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { proxy: { '/api': 'http://127.0.0.1:4173' } },
  preview: { headers: SECURITY_HEADERS },
  build: { sourcemap: false, target: 'es2023' },
  test: { include: ['tests/unit/**/*.test.ts'] },
})
