import { defineConfig, devices } from '@playwright/test';
import { DEV, PORTS, WORKERS, slotPorts } from './e2e/ports.mjs';

const at = (port: number) => `http://localhost:${port}`;

// E2E tests on their own servers and their own databases. Each worker has a
// slot (e2e/ports.mjs): `e2e/backend.mjs` serving a seeded SQLite file of its
// own, and `vite preview` of the production bundle forwarding /api to it, which
// the functional specs run on. The bundle is built once, by the first slot.
// The visual specs open dev pages that are never built, on one `vite dev`.
// None of these is ever reused, so a developer's servers on 8000 and 5173, and
// the database behind them, are never touched. E2E_WORKERS sets the slots.
const slots = Array.from({ length: WORKERS }, (_, slot) => ({ slot, ...slotPorts(slot) }));

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: WORKERS,
  retries: 0,
  reporter: [['list']],
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    // Without the service worker each fresh page loads only what it uses; installable.spec allows it.
    { name: 'chromium', testIgnore: 'visual/**', use: { ...devices['Desktop Chrome'], baseURL: at(PORTS.preview), serviceWorkers: 'block' } },
    // Each screen against its PNG in docs/design/baselines, with the API served from fixtures.
    {
      name: 'visual',
      testMatch: 'visual/*.spec.ts',
      // The first page waits for the dev server to compile it. A screen may differ by a few stray pixels, never by a word.
      expect: { timeout: 45_000, toHaveScreenshot: { maxDiffPixels: 50 } },
      fullyParallel: true,
      snapshotPathTemplate: '../docs/design/baselines/{arg}{ext}',
      use: { ...devices['Desktop Chrome'], baseURL: at(DEV.port), viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, timezoneId: 'Africa/Nairobi' },
    },
  ],
  // Started one after another, so the first slot seeds the template and builds
  // the bundle before the rest copy and serve them.
  webServer: [
    ...slots.map(({ slot, api }) => ({
      command: 'node e2e/backend.mjs',
      // An unauthenticated GET here answers 401, which Playwright takes as up.
      url: `${at(api)}/api/v1/tickets/`,
      env: { E2E_SLOT: String(slot) },
      reuseExistingServer: false,
      timeout: 300_000,
    })),
    {
      command: `npm run dev -- --port ${DEV.port} --strictPort`,
      url: at(DEV.port),
      env: { VITE_API_URL_DEV: `${at(DEV.api)}/api/v1` },
      reuseExistingServer: false,
      timeout: 120_000,
    },
    ...slots.map(({ slot, api, preview }) => ({
      command: `${slot === 0 ? 'npx vite build && ' : ''}npx vite preview --port ${preview} --strictPort`,
      url: at(preview),
      env: { PREVIEW_API: at(api), PREVIEW_ORIGIN: at(preview) },
      reuseExistingServer: false,
      timeout: 300_000,
    })),
  ],
});
