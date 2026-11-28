import { test, expect } from './fixtures';

test.describe('vehicle discovery', () => {
  test('the vehicle index lists published vehicles', async ({ page }) => {
    await page.goto('/vehicles');

    await expect(
      page.getByRole('heading', { name: /vehicles for the road between stops/i }),
    ).toBeVisible();
    await expect(page.locator('a[href^="/vehicles/"]').first()).toBeVisible();
  });

  test('a vehicle detail page opens from the index', async ({ page }) => {
    await page.goto('/vehicles');
    const card = page.locator('a[href^="/vehicles/"]').first();
    const name = (await card.getByRole('heading').first().innerText()).trim();
    await card.click();

    await expect(page).toHaveURL(/\/vehicles\/[a-f0-9]{24}/);
    await expect(page.getByRole('heading', { name })).toBeVisible();
  });
});
