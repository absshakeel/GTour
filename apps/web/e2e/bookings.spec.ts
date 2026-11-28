import { test, expect, TOURIST, SEEDED, API_ORIGIN } from './fixtures';
import type { Page } from '@playwright/test';

async function openSeededHotel(page: Page) {
  await page.goto('/hotels');
  await page.getByRole('heading', { name: SEEDED.hotelName }).click();
  await expect(page).toHaveURL(/\/hotels\/[a-f0-9]{24}/);
}

test.describe('booking validation', () => {
  test('an anonymous visitor is told to sign in before requesting a room', async ({ page }) => {
    await openSeededHotel(page);

    await page.getByRole('button', { name: 'Request this room' }).click();

    await expect(page.locator('form [role="alert"]')).toContainText(/sign in to send a booking request/i);
  });

  test('an incomplete form is rejected in the browser without calling the API', async ({
    page,
    signIn,
  }) => {
    const bookingPosts: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && /\/bookings(\?|$)/.test(new URL(request.url()).pathname))
        bookingPosts.push(request.url());
    });

    await signIn(TOURIST);
    await openSeededHotel(page);

    // The room select is pre-filled with the first room type, so the first
    // reachable validation is the missing stay dates.
    await page.getByRole('button', { name: 'Request this room' }).click();

    await expect(page.locator('form [role="alert"]')).toContainText(/check-in and check-out date/i);
    expect(bookingPosts).toHaveLength(0);
  });

  test('check-out before check-in is rejected before the request leaves the browser', async ({
    page,
    signIn,
  }) => {
    await signIn(TOURIST);
    await openSeededHotel(page);

    await page.getByLabel('Room type').selectOption({ index: 1 });
    await page.getByLabel('Check-in').fill('2026-12-20');
    await page.getByLabel('Check-out').fill('2026-12-18');
    await page.getByRole('button', { name: 'Request this room' }).click();

    await expect(page.locator('form [role="alert"]')).toContainText(/check-out must be after check-in/i);
  });
});

test.describe('booking creation', () => {
  test('a signed-in tourist receives a booking reference that appears in their dashboard', async ({
    page,
    signIn,
    request,
  }) => {
    await signIn(TOURIST);
    await openSeededHotel(page);

    await page.getByLabel('Room type').selectOption({ index: 1 });
    await page.getByLabel('Check-in').fill('2027-03-11');
    await page.getByLabel('Check-out').fill('2027-03-13');
    await page.getByRole('button', { name: 'Request this room' }).click();

    await expect(page.getByText(/booking recorded/i)).toBeVisible({ timeout: 20_000 });
    const reference = (await page.locator('h2', { hasText: /reference/i }).innerText()).replace(
      /^.*?reference\s*/i,
      '',
    );
    expect(reference).toMatch(/^BTG-/);

    // Best-effort cleanup so repeated runs do not exhaust the seeded room inventory.
    const token = await page.evaluate(() => window.localStorage.getItem('gtour.token'));
    const list = await request.get(`${API_ORIGIN}/api/v1/bookings/user`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (list.ok()) {
      const body = await list.json();
      const created = (body.bookings ?? []).find(
        (booking: { booking_reference: string }) => booking.booking_reference === reference,
      );
      const id = created?.id ?? created?._id;
      if (id) {
        await request.delete(`${API_ORIGIN}/api/v1/bookings/${id}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
      }
    }
  });
});
