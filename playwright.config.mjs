import { defineConfig } from '@playwright/test';

// Ortamı sabitle: tarayıcı boyutu, dil, saat dilimi, ölçek. Font depodadır (public/vendor).
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  reporter: 'list',
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.005, animations: 'disabled' } },
  use: {
    channel: 'chrome',
    baseURL: 'http://localhost:5199',
    locale: 'tr-TR',
    timezoneId: 'Europe/Istanbul',
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
    colorScheme: 'light',
    reducedMotion: 'reduce',
  },
  webServer: { command: 'node scripts/dev-server.mjs', port: 5199, env: { PORT: '5199', GEMINI_API_KEY: '' } },
});
