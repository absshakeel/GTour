import { test, expect, watchForRuntimeErrors } from './fixtures';

test('homepage loads and shows a key call to action', async ({ page }) => {
  await page.goto('/');

  await expect(
    page.getByRole('heading', { level: 1, name: /plan your next journey/i }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: /explore destinations/i }).first()).toBeVisible();
});

test('homepage renders without runtime errors', async ({ page }) => {
  const problems = watchForRuntimeErrors(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  expect(problems).toEqual([]);
});

test('every public listing page renders a page heading', async ({ page }) => {
  for (const path of ['/destinations', '/hotels', '/photographers', '/vehicles'] as const) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    expect(page.url()).toContain(path);
  }
});
