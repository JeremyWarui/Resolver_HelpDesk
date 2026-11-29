import { defineConfig, devices } from '@playwright/test';
import { PORTS } from './e2e/ports.mjs';

const PREVIEW = `http://localhost:${PORTS.preview}`;

// E2E tests on their own servers and their own database. `e2e/backend.mjs`
// serves a seeded SQLite file of its own on PORTS.api. The functional specs run
// on the production bundle, built once and served by `vite preview` on
// PORTS.preview, which forwards /api to that Django. The visual specs open dev
// pages that are never built, so they run on `vite dev` on PORTS.dev. None of
// these is ever reused, so a developer's servers on 8000 and 5173, and the
// database behind them, are never touched.
// `npm run test:e2e` runs several such stacks side by side (scripts/e2e.mjs).
export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    // Without the service worker each fresh page loads only what it uses; installable.spec allows it.
    { name: 'chromium', testIgnore: 'visual/**', use: { ...devices['Desktop Chrome'], baseURL: PREVIEW, serviceWorkers: 'block' } },
    // Each screen against its PNG in docs/design/baselines, with the API served from fixtures.
    {
      name: 'visual',
      testMatch: 'visual/*.spec.ts',
      snapshotPathTemplate: '../docs/design/baselines/{arg}{ext}',
      use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${PORTS.dev}`, viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, timezoneId: 'Africa/Nairobi' },
    },
  ],
  webServer: [
    {
      command: 'node e2e/backend.mjs',
      // An unauthenticated GET here answers 401, which Playwright takes as up.
      url: `http://localhost:${PORTS.api}/api/v1/tickets/`,
      reuseExistingServer: false,
      timeout: 300_000,
    },
    {
      command: `npm run dev -- --port ${PORTS.dev} --strictPort`,
      url: `http://localhost:${PORTS.dev}`,
      env: { VITE_API_URL_DEV: `http://localhost:${PORTS.api}/api/v1` },
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: `npx vite build && npx vite preview --port ${PORTS.preview} --strictPort`,
      url: PREVIEW,
      env: { PREVIEW_API: `http://localhost:${PORTS.api}`, PREVIEW_ORIGIN: PREVIEW },
      reuseExistingServer: false,
      timeout: 300_000,
    },
  ],
});
