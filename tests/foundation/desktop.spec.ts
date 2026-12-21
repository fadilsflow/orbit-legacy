import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type ElectronApplication, expect, test } from '@playwright/test';
import { launchDesktop } from '../support/electron';

test('desktop project navigation, preferences and restricted IPC', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'orbit-foundation-'));
  let app: ElectronApplication | undefined;
  try {
    await mkdir(join(profile, 'Atlas'));
    await mkdir(join(profile, 'Beacon'));
    const directories = await Promise.all(
      ['Atlas', 'Beacon'].map((name) => realpath(join(profile, name))),
    );
    app = await launchDesktop(profile);
    // Automate the OS picker result; main, preload, filesystem and renderer are real.
    await app.evaluate(({ dialog }, folders) => {
      dialog.showOpenDialog = async () => {
        const folder = folders.shift();
        return { canceled: !folder, filePaths: folder ? [folder] : [] };
      };
    }, directories);
    const page = await app.firstWindow();
    await page.emulateMedia({ colorScheme: 'light' });
    const html = page.locator('html');
    await expect(page.getByRole('status')).toHaveText('Connected');
    const output = page.getByRole('region', { name: 'Terminal output' });
    await expect(output).toHaveCSS('background-color', 'rgb(253, 253, 254)');
    const terminal = page.getByRole('textbox', { name: 'Terminal input' });
    await terminal.pressSequentially('orbit_foundation=preserved');
    await terminal.press('Enter');

    await page.getByRole('link', { name: 'Skip to content' }).press('Enter');
    await expect(page.getByRole('main')).toBeFocused();
    await page.getByRole('button', { name: 'Projects', exact: true }).click();
    await expect(page.getByText('Open a project folder')).toBeVisible();
    await page.getByRole('button', { name: 'Open folder' }).click();
    const details = page.getByRole('region', { name: 'Project details' });
    await expect(details.getByText(directories[0] ?? '')).toBeVisible();
    await page.getByRole('button', { name: 'Open folder' }).click();
    await expect(details.getByText(directories[1] ?? '')).toBeVisible();

    await page.getByRole('button', { name: 'Open Atlas', exact: true }).click();
    await expect(details.getByRole('heading', { name: 'Atlas' })).toBeVisible();
    const row = page
      .getByRole('region', { name: 'Open folders' })
      .getByRole('button', { name: 'Beacon' });
    await row.click({ button: 'right' });
    await expect(page.getByRole('menu')).toBeVisible();
    await page.getByRole('menuitem', { name: 'View project' }).click();
    await expect(
      details.getByRole('heading', { name: 'Beacon' }),
    ).toBeVisible();

    const separator = page.getByRole('separator', {
      name: 'Resize project panels',
    });
    const prior = Number(await separator.getAttribute('aria-valuenow'));
    await separator.focus();
    await separator.press('ArrowRight');
    await expect
      .poll(async () => Number(await separator.getAttribute('aria-valuenow')))
      .toBeGreaterThan(prior);

    const denied = await page.evaluate(() =>
      window.orbitFoundation
        .revealProject('12345678-1234-4234-8234-123456789abc')
        .then(
          () => false,
          () => true,
        ),
    );
    expect(denied).toBe(true);
    const rejected = await page.evaluate(() =>
      window.orbitFoundation
        .updatePreferences({ key: 'theme', value: 'invalid' as 'dark' })
        .then(
          () => false,
          () => true,
        ),
    );
    expect(rejected).toBe(true);

    const settings = page.getByRole('button', {
      name: 'Settings',
      exact: true,
    });
    await settings.focus();
    await settings.press('Enter');
    await expect(
      page.getByRole('heading', { name: 'Appearance' }),
    ).toBeFocused();
    await expect(
      page.getByRole('navigation', { name: 'Workspace' }),
    ).toHaveCount(0);
    const theme = page.getByLabel('Theme', { exact: true });
    await theme.selectOption('dark');
    await expect(html).toHaveClass(/dark/);
    const motion = page.getByRole('switch', { name: 'Reduce motion' });
    await motion.press('Space');
    await expect(html).toHaveAttribute('data-reduce-motion', 'true');

    await page.keyboard.press('Escape');
    await expect(settings).toBeFocused();
    await expect(
      details.getByRole('heading', { name: 'Beacon' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Terminal', exact: true }).click();
    await expect(output).toHaveCSS('background-color', 'rgb(17, 18, 21)');
    await terminal.pressSequentially(
      'printf \'APP_%s\\n\' "$orbit_foundation"',
    );
    await terminal.press('Enter');
    await expect(page.locator('.xterm-accessibility-tree')).toContainText(
      'APP_preserved',
    );

    await app.close();
    app = undefined;
    app = await launchDesktop(profile);
    const second = await app.firstWindow();
    await second.getByRole('button', { name: 'Settings', exact: true }).click();
    await expect(second.getByLabel('Theme', { exact: true })).toHaveValue(
      'dark',
    );
    await expect(
      second.getByRole('switch', { name: 'Reduce motion' }),
    ).toBeChecked();
  } finally {
    await app?.close();
    await rm(profile, { recursive: true, force: true });
  }
});
