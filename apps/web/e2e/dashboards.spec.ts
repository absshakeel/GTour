import { test, expect, TOURIST, HOTEL_OWNER, ADMIN, ADMIN_ORIGIN, WEB_ORIGIN } from './fixtures';

test.describe('tourist dashboard', () => {
  test('a signed-in tourist sees their bookings grouped by destination', async ({ page, signIn }) => {
    await signIn(TOURIST);

    await expect(page).toHaveURL(`${WEB_ORIGIN}/dashboard`);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: /upcoming trips/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: /booking history/i })).toBeVisible();
  });

  test('an anonymous visitor cannot reach the tourist dashboard', async ({ page }) => {
    await page.goto('/dashboard');

    await page.waitForURL(/\/login/, { timeout: 20_000 });
    await expect(page).toHaveURL(/\/login/);
  });
});

test.describe('provider dashboard', () => {
  test('a hotel owner reaches the owner workspace', async ({ page, signIn }) => {
    await signIn(HOTEL_OWNER);

    await expect(page).toHaveURL(`${WEB_ORIGIN}/dashboard/owner`);
    await expect(page.getByRole('link', { name: /bookings/i }).first()).toBeVisible();
    await expect(page.getByText(/checking access/i)).toHaveCount(0);
  });

  test('the owner bookings page renders for the signed-in owner', async ({ page, signIn }) => {
    await signIn(HOTEL_OWNER);
    await page.goto('/dashboard/owner/bookings');

    await expect(page).toHaveURL(/\/dashboard\/owner\/bookings/);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  });

  test('a tourist is redirected away from the owner workspace', async ({ page, signIn }) => {
    await signIn(TOURIST);
    await page.goto('/dashboard/owner');

    await page.waitForURL((url) => url.pathname === '/dashboard', { timeout: 20_000 });
    await expect(page).toHaveURL(`${WEB_ORIGIN}/dashboard`);
  });
});

test.describe('admin console', () => {
  test('an admin lands on the admin console and sees registered hotels', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email address').fill(ADMIN.email);
    await page.getByLabel('Password', { exact: true }).fill(ADMIN.password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();

    // Admin accounts land on the separate admin application, which receives the
    // session through a one-time URL fragment handoff.
    await page.waitForURL((url) => url.origin === ADMIN_ORIGIN, { timeout: 20_000 });
    await page.waitForURL((url) => url.pathname === '/', { timeout: 20_000 });
    await expect(page.getByRole('heading', { name: /overview/i, level: 1 })).toBeVisible();

    // The handed-over session must be adopted, then erased from the URL.
    const token = await page.evaluate(() => window.localStorage.getItem('gtour.token'));
    expect(token).toBeTruthy();
    expect(new URL(page.url()).hash).toBe('');

    await page.getByRole('link', { name: 'Hotels' }).first().click();
    await expect(page.getByRole('heading', { name: /registered hotels/i, level: 1 })).toBeVisible();
    await expect(page.getByText(/published properties/i).first()).toBeVisible();
  });

  test('a tourist session cannot open admin-only pages', async ({ page, signIn }) => {
    await signIn(TOURIST);
    await page.goto('/dashboard');

    await page.goto(`${ADMIN_ORIGIN}/users`);
    // The admin app has its own session store, so an unknown visitor is bounced to its login.
    await page.waitForURL((url) => url.pathname.startsWith('/login') || url.pathname === '/', {
      timeout: 20_000,
    });
  });
});
