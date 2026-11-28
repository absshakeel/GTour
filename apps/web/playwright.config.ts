import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end journeys for the tourist and provider experience.
 *
 * Prerequisites (documented in docs/TESTING_STRATEGY.md):
 *   - `pnpm dev` (or the API + both Next apps) already running
 *   - the API reachable at localhost:5051 against a seeded database
 *     (`pnpm --filter gtour-api seed` reloads the Bangladesh demo data)
 *
 * The web and admin servers are started automatically when they are not up.
 */
const WEB_URL = process.env.E2E_WEB_ORIGIN ?? 'http://localhost:3000';
const ADMIN_URL = process.env.E2E_ADMIN_ORIGIN ?? 'http://localhost:3001';

export default defineConfig({
  testDir: './e2e',
  // Streaming server components pay for their own route's data fetches, and all
  // three apps share one dev machine. Under full parallelism the dev server
  // serialises those renders on a single Node thread, so a detail page that
  // answers in ~200ms on an idle server takes 8-10s and outruns the assertion
  // window. Journeys therefore run serially against `next dev`; a production
  // server renders concurrently and does not need the restriction.
  timeout: 45_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: WEB_URL,
    trace: 'on-first-retry',
    video: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'pnpm --filter gtour-web dev',
      url: WEB_URL,
      reuseExistingServer: true,
      timeout: 180_000,
    },
    {
      command: 'pnpm --filter gtour-admin dev',
      url: ADMIN_URL,
      reuseExistingServer: true,
      timeout: 180_000,
    },
  ],
});
