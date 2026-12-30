// Visual smoke checks of the production build. Run after `npm run build`.
import { defineConfig, devices } from '@playwright/test';

const PORT = 4175;

export default defineConfig({
  testDir: 'tests-visual',
  outputDir: 'artifacts/visual-results',
  timeout: 60_000,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never', outputFolder: 'artifacts/visual-report' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    // Reduced motion makes the entrance, 3D scene and smooth scrolling deterministic.
    reducedMotion: 'reduce',
    locale: 'ru-RU',
    timezoneId: 'Europe/Moscow',
  },
  projects: [{
    name: 'chromium',
    use: {
      ...devices['Desktop Chrome'],
      // Optional local override, e.g. an installed Chromium-based browser.
      launchOptions: process.env.PW_EXECUTABLE_PATH ? { executablePath: process.env.PW_EXECUTABLE_PATH } : {},
    },
  }],
  webServer: {
    command: `node server.mjs --root build --port ${PORT} --production`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
