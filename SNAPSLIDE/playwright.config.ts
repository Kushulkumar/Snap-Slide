import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  workers: 1,
  use: { baseURL: 'http://localhost:4199', viewport: { width: 1280, height: 800 }, permissions: ['microphone'], launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-file-for-fake-audio-capture=tests/fixtures/clicks.wav'] } },
  webServer: { command: 'npm run build && node server/server.mjs', url: 'http://localhost:4199/api/health', env: { PORT: '4199' }, timeout: 120_000 },
})
