import { test, expect, SEEDED } from './fixtures';

test.describe('hotel discovery and room selection', () => {
  test('the hotel index lists published hotels', async ({ page }) => {
    await page.goto('/hotels');

    await expect(
      page.getByRole('heading', { name: /stays we have published for you/i }),
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: SEEDED.hotelName, exact: true })).toBeVisible();
  });

  test('searching by name narrows the results and updates the count', async ({ page }) => {
    await page.goto('/hotels');

    await page.getByLabel('Hotel or area').fill('Nilgiri');
    await page.getByRole('button', { name: 'Show hotels' }).click();

    await expect(page).toHaveURL(/[?&]search=Nilgiri/);
    await expect(page.getByRole('status')).toContainText(/\d+\s+hotel/i);
    await expect(page.getByRole('heading', { name: SEEDED.hotelName, exact: true })).toBeVisible();
  });

  test('a hotel detail page exposes its bookable rooms', async ({ page }) => {
    await page.goto('/hotels');
    await page.getByRole('heading', { name: SEEDED.hotelName, exact: true }).click();

    await expect(page).toHaveURL(/\/hotels\/[a-f0-9]{24}/);
    // The hotel name is the page title; "Rooms at <hotel>" is a separate h2.
    await expect(page.getByRole('heading', { level: 1, name: SEEDED.hotelName })).toBeVisible();

    const roomSelect = page.getByLabel('Room type');
    await expect(roomSelect).toBeVisible();

    // Rooms are rendered from the API; at least one seeded room type must be offered.
    const optionCount = await roomSelect.locator('option').count();
    expect(optionCount).toBeGreaterThan(1);
  });

  test('filtering by an impossible price range shows the empty state', async ({ page }) => {
    await page.goto('/hotels?min_price=900000&max_price=999999');

    await expect(page.getByText(/no stays match those filters/i)).toBeVisible();
  });
});
