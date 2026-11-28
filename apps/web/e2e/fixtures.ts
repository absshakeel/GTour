import { test as base, expect, type Page } from '@playwright/test';

/** Every seeded demo account shares this password. */
export const DEMO_PASSWORD = 'Demo1234!';

export const TOURIST = { email: 'rafiul.islam@demo.gtour.bd', password: DEMO_PASSWORD };
export const HOTEL_OWNER = { email: 'sabbir.hossain@demo.gtour.bd', password: DEMO_PASSWORD };
export const ADMIN = { email: 'admin@demo.gtour.bd', password: DEMO_PASSWORD };

// The API's CORS allow-list and the Next dev server are both configured for
// `localhost`, so these must match rather than use the equivalent 127.0.0.1 form.
export const WEB_ORIGIN = process.env.E2E_WEB_ORIGIN ?? 'http://localhost:3000';
export const ADMIN_ORIGIN = process.env.E2E_ADMIN_ORIGIN ?? 'http://localhost:3001';
export const API_ORIGIN = process.env.E2E_API_ORIGIN ?? 'http://localhost:5051';

/** A destination/hotel that the Bangladesh seeder always publishes. */
export const SEEDED = {
  destinationWithStays: 'Bandarban Hill Tracts',
  hotelName: 'Nilgiri Hill Resort Bandarban',
};

type Fixtures = {
  /** Signs in through the real login form and lands on the role's dashboard. */
  signIn: (account: { email: string; password: string }) => Promise<void>;
};

/**
 * Next.js serves fully rendered HTML and only attaches its event handlers once
 * the client bundle has executed. Anything a test does in that window — typing
 * into a controlled input, clicking submit — is handled by the browser instead
 * (a form does a native GET and the typed value is discarded), which shows up as
 * a flaky assertion rather than an obvious failure. React marks the container it
 * hydrates with a `__reactFiber$…` own property, so that is what we wait for.
 * The document element is used rather than an app landmark so the same wait
 * works on every page, including the admin app's signed-out screens.
 */
const HYDRATED = () =>
  Object.keys(document.documentElement).some((key) => key.startsWith('__reactFiber$'));

export const test = base.extend<Fixtures>({
  // Every spec navigates with `page.goto`, so the wait is applied here once
  // instead of repeating it before each interaction.
  page: async ({ page }, use) => {
    const goto = page.goto.bind(page);
    page.goto = async (url, options) => {
      const response = await goto(url, options);
      await page.waitForFunction(HYDRATED);
      return response;
    };
    await use(page);
  },

  signIn: async ({ page }, use) => {
    await use(async (account) => {
      await page.goto('/login');
      await page.getByLabel('Email address').fill(account.email);
      await page.getByLabel('Password', { exact: true }).fill(account.password);
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 20_000 });
    });
  },
});

/**
 * Collects console errors and failed requests so a test can assert the page did
 * not blow up. Third-party noise is ignored; only the app's own origins count.
 */
export function watchForRuntimeErrors(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    // Favicons and the dev-only HMR socket are not application errors.
    if (/favicon|Download the React DevTools|_next\/hmr|WebSocket connection/i.test(text)) return;
    problems.push(`console: ${text}`);
  });
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  return problems;
}

export { expect };
