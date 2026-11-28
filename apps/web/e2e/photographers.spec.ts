import { test, expect } from './fixtures';

test.describe('photographer discovery', () => {
  test('the photographer index lists published photographers', async ({ page }) => {
    await page.goto('/photographers');

    await expect(
      page.getByRole('heading', { name: /photographers who travel with you/i }),
    ).toBeVisible();
    await expect(page.locator('a[href^="/photographers/"]').first()).toBeVisible();
  });

  test('a photographer detail page opens from the index', async ({ page }) => {
    await page.goto('/photographers');
    const card = page.locator('a[href^="/photographers/"]').first();
    const name = (await card.getByRole('heading').first().innerText()).trim();
    await card.click();

    await expect(page).toHaveURL(/\/photographers\/[a-f0-9]{24}/);
    await expect(page.getByRole('heading', { name })).toBeVisible();
  });
});
