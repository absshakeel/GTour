import { test, expect, SEEDED } from './fixtures';

test.describe('destination discovery', () => {
  test('browsing the destination index lists published destinations', async ({ page }) => {
    await page.goto('/destinations');

    await expect(page.getByRole('heading', { name: /destinations worth planning around/i })).toBeVisible();
    await expect(page.getByRole('link', { name: new RegExp(SEEDED.destinationWithStays, 'i') }).first()).toBeVisible();
  });

  test('searching narrows the destination results', async ({ page }) => {
    await page.goto('/destinations');

    const counter = page.getByRole('status');
    const total = await counter.textContent();

    await page.getByLabel('Where to?').fill('Bandarban');
    await page.getByRole('button', { name: 'Show destinations' }).click();

    await expect(page).toHaveURL(/[?&]search=Bandarban/);
    await expect(page.getByRole('link', { name: /Bandarban/i }).first()).toBeVisible();
    expect(await counter.textContent()).not.toEqual(total);
  });

  test('searching for an unmatched term shows an empty state, not an error', async ({ page }) => {
    await page.goto('/destinations?search=zzz-no-such-destination-zzz');

    await expect(page.getByText(/no destinations match those filters/i)).toBeVisible();
  });

  test('a destination detail page links stays, photographers and vehicles', async ({ page }) => {
    await page.goto('/destinations');
    await page.getByRole('link', { name: new RegExp(SEEDED.destinationWithStays, 'i') }).first().click();

    await expect(page).toHaveURL(/\/destinations\/[a-f0-9]{24}/);

    const destinationName = await page.getByRole('heading', { level: 1 }).first().innerText();

    await expect(page.getByRole('heading', { name: /where to stay/i })).toBeVisible();
    await expect(
      page.getByRole('heading', { name: new RegExp(`photographers in ${destinationName}`, 'i') }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: new RegExp(`vehicles around ${destinationName}`, 'i') }),
    ).toBeVisible();
  });

  test('the signed-out call to action invites visitors to create an account', async ({ page }) => {
    await page.goto('/destinations');
    await page.getByRole('link', { name: new RegExp(SEEDED.destinationWithStays, 'i') }).first().click();

    await expect(page.getByText(/plan this trip with us/i)).toBeVisible();
    // The footer links to /register too, so scope the assertion to the main region.
    await expect(
      page.locator('#main-content').getByRole('link', { name: /create an account/i }),
    ).toBeVisible();
  });
});
