import { test, expect, TOURIST, DEMO_PASSWORD, WEB_ORIGIN } from './fixtures';

test.describe('authentication journeys', () => {
  test('a new tourist can register and lands signed in', async ({ page }) => {
    const email = `e2e.tourist.${Date.now()}@example.com`;

    await page.goto('/register');

    await page.getByRole('button', { name: 'Tourist' }).click();
    await page.getByLabel('Full name').fill('E2E Traveller');
    await page.getByLabel('Email address').fill(email);
    await page.getByRole('button', { name: 'Continue' }).click();

    await page.getByLabel('Password', { exact: true }).fill(DEMO_PASSWORD);
    await page.getByLabel('Confirm password').fill(DEMO_PASSWORD);
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Create account' }).click();

    await expect(page.getByRole('status')).toContainText(/account created successfully/i);
    await page.waitForURL('**/destinations', { timeout: 20_000 });

    // The session must survive a reload, which proves it was persisted, not just held in memory.
    // The navbar only renders the account menu once it has read the stored session.
    await page.reload();
    await expect(page.getByLabel(/^Account menu for /)).toBeVisible();
  });

  test('an existing tourist can sign in and lands on the dashboard', async ({ page, signIn }) => {
    await signIn(TOURIST);

    await expect(page).toHaveURL(`${WEB_ORIGIN}/dashboard`);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  });

  test('sign in rejects a bad password without creating a session', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email address').fill(TOURIST.email);
    await page.getByLabel('Password', { exact: true }).fill('definitely-not-the-password');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();

    // `#__next-route-announcer__` also carries role="alert"; the form-level alert is the one inside the form.
    await expect(page.locator('form [role="alert"]').first()).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);

    const session = await page.evaluate(() => ({
      token: window.localStorage.getItem('gtour.token'),
      user: window.localStorage.getItem('gtour.user'),
    }));
    expect(session.token).toBeNull();
    expect(session.user).toBeNull();
  });

  test('signing out clears the session', async ({ page, signIn }) => {
    await signIn(TOURIST);
    await page.goto('/profile');

    await page.getByLabel(/^Account menu for /).click();
    await page.getByRole('menuitem', { name: /sign out/i }).click();
    await page.waitForURL((url) => url.pathname === '/' || url.pathname.startsWith('/login'), {
      timeout: 20_000,
    });

    const token = await page.evaluate(() => window.localStorage.getItem('gtour.token'));
    expect(token).toBeNull();
  });
});
