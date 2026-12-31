// Visual smoke checks of the production build. Run after `npm run build`.
import { defineConfig, devices } from '@playwright/test';
import { E2E_PORT, E2E_ADMIN, e2eDatabase } from './tests-visual/e2e/accounts.js';

const PORT = 4175;
const browser = process.env.PW_EXECUTABLE_PATH ? { executablePath: process.env.PW_EXECUTABLE_PATH } : {};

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
    testIgnore: /e2e\//,
    use: {
      ...devices['Desktop Chrome'],
      // Optional local override, e.g. an installed Chromium-based browser.
      launchOptions: browser,
    },
  }, {
    // Sign-up, sign-in and teacher approval against the real server and database.
    name: 'e2e',
    testMatch: /e2e\/.*\.spec\.js/,
    use: { ...devices['Desktop Chrome'], baseURL: `http://127.0.0.1:${E2E_PORT}`, launchOptions: browser },
  }],
  webServer: [{
    command: `node server.mjs --root build --port ${PORT} --production`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  }, {
    command: 'node scripts/start-local.mjs',
    url: `http://127.0.0.1:${E2E_PORT}`,
    // A fresh empty database each run; never reuse a server with other accounts.
    reuseExistingServer: false,
    timeout: 120_000,
    env: { PORT: String(E2E_PORT), DATABASE_PATH: e2eDatabase(), ADMIN_USERNAME: E2E_ADMIN.username, ADMIN_PASSWORD: E2E_ADMIN.password, AI_API_KEY: '', OPENAI_API_KEY: '' },
  }],
});
