import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('browser shell, keyboard focus, themes, reduced motion and offline feedback', async ({
  page,
  context,
}) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible();
  await expect(page.getByText('No workspace connected')).toBeVisible();
  await expect(page.locator('html')).toHaveClass(/dark/);
  expect(
    await page.evaluate(() => Reflect.has(window, 'orbitFoundation')),
  ).toBe(false);
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze())
      .violations,
  ).toEqual([]);

  const about = page.getByRole('button', { name: 'About Orbit' });
  await about.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'About Orbit' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveCSS('opacity', '1');
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze())
      .violations,
  ).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(about).toBeFocused();

  const settings = page.getByRole('button', { name: 'Settings', exact: true });
  await settings.press('Enter');
  await expect(page.getByRole('heading', { name: 'Appearance' })).toBeFocused();
  await page
    .getByRole('button', { name: 'Shortcuts', exact: true })
    .press('Enter');
  await expect(page.getByRole('heading', { name: 'Shortcuts' })).toBeFocused();
  await page
    .getByRole('button', { name: 'Appearance', exact: true })
    .press('Enter');
  const theme = page.getByLabel('Theme', { exact: true });
  await theme.selectOption('light');
  await expect(page.locator('html')).not.toHaveClass(/dark/);
  await theme.selectOption('dark');
  await expect(page.locator('html')).toHaveClass(/dark/);
  const switchControl = page.getByRole('switch', { name: 'Reduce motion' });
  await switchControl.press('Space');
  await expect(switchControl).toBeChecked();
  await expect
    .poll(() =>
      switchControl.evaluate((node) =>
        Number.parseFloat(getComputedStyle(node).transitionDuration),
      ),
    )
    .toBeLessThan(0.001);
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze())
      .violations,
  ).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(settings).toBeFocused();

  await page.reload();
  await settings.click();
  await expect(theme).toHaveValue('dark');
  await expect(switchControl).toBeChecked();
  await theme.selectOption('system');
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await expect(page.locator('html')).not.toHaveClass(/dark/);
  await switchControl.press('Space');
  await expect(switchControl).not.toBeChecked();
  await expect
    .poll(() =>
      switchControl.evaluate((node) =>
        Number.parseFloat(getComputedStyle(node).transitionDuration),
      ),
    )
    .toBeLessThan(0.001);

  await context.setOffline(true);
  await expect(
    page.getByRole('alert').getByText('You’re offline'),
  ).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText('You’re offline')).toHaveCount(0);
});

test('narrow browser viewport and corrupted local preferences', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await page.addInitScript(() =>
    localStorage.setItem('orbit.preferences', '{broken'),
  );
  await page.goto('/');
  const sidebar = page.getByRole('button', { name: 'Toggle Sidebar' });
  await sidebar.click();
  await expect(page.getByRole('dialog', { name: 'Sidebar' })).toBeVisible();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Appearance' })).toBeVisible();
  await expect(
    page.getByRole('alert').getByText('Could not load preferences.'),
  ).toBeVisible();
  await page.evaluate(() => localStorage.removeItem('orbit.preferences'));
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByLabel('Theme', { exact: true })).toHaveValue('system');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  await page.keyboard.press('Escape');
  await expect(sidebar).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible();
});
