import { type ElectronApplication, expect, test } from '@playwright/test';
import { launchDesktop } from '../support/electron';
import { chooseDirectories, fixture, repository } from '../support/projects';

test('persistent real Git projects, worktrees, notes and terminal split', async () => {
  const data = await fixture('orbit-core-profile-');
  const checkout = await fixture('orbit-core-checkout-');
  let app: ElectronApplication | undefined;
  try {
    await repository(checkout.path);
    app = await launchDesktop(data.path);
    await chooseDirectories(app, [checkout.path]);
    const page = await app.firstWindow();
    await expect(page.getByRole('status')).toHaveText('Connected');
    await page.getByRole('button', { name: 'Projects', exact: true }).click();
    await page.getByRole('button', { name: 'Open folder' }).click();
    await expect(
      page.getByText('1 changed file', { exact: true }),
    ).toBeVisible();
    await expect(page.getByText('main', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Diff example.txt' }).click();
    await expect(page.getByRole('region', { name: 'Git diff' })).toContainText(
      '+changed project line',
    );
    await expect(page.getByRole('region', { name: 'Git diff' })).toContainText(
      '-original project line',
    );

    await page.getByLabel('Notes', { exact: true }).fill('Keep edits local');
    await page
      .getByLabel('Next action', { exact: true })
      .fill('Review the patch');
    await page.getByRole('button', { name: 'Save notes' }).click();
    await expect(page.getByText('Notes saved')).toBeVisible();

    await page.getByRole('button', { name: 'Worktrees (1)' }).click();
    await page.getByLabel('Worktree name').fill('independent');
    await page.getByRole('button', { name: 'Create worktree' }).click();
    await expect(
      page
        .getByRole('region', { name: 'Project details' })
        .getByRole('heading', { name: 'independent' }),
    ).toBeVisible();
    await expect(
      page.getByText('orbit/independent', { exact: true }),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Terminal', exact: true }).click();
    await page.getByRole('button', { name: 'New terminal' }).click();
    await expect(page.getByLabel('Working folder')).not.toHaveValue('');
    await page.getByLabel('Executable', { exact: true }).fill('/bin/pwd');
    await page.getByRole('button', { name: 'Start terminal' }).click();
    await expect(
      page.getByRole('tab', { name: 'pwd · independent' }),
    ).toHaveAttribute('data-state', 'active');
    await expect(page.locator('.xterm-accessibility-tree')).toContainText(
      /worktrees.*independent/s,
    );
    await page.getByRole('button', { name: 'Split terminals' }).click();
    await expect(
      page.getByRole('separator', { name: 'Resize terminal split' }),
    ).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Terminal output' }),
    ).toHaveCount(2);
    await page
      .getByRole('button', { name: 'Close terminal', exact: true })
      .click();
    await expect(
      page.getByRole('tab', { name: 'pwd · independent' }),
    ).toHaveCount(0);

    await app.close();
    app = undefined;
    app = await launchDesktop(data.path);
    const reopened = await app.firstWindow();
    await reopened.getByRole('button', { name: 'Terminal history' }).click();
    const logs = reopened.getByLabel('Terminal log');
    const pwdLog = logs.getByRole('option', { name: /^pwd/ });
    await expect(pwdLog).toHaveCount(1);
    const logValue = await pwdLog.getAttribute('value');
    if (!logValue)
      throw new Error('The retained terminal log has no identity.');
    await logs.selectOption(logValue);
    await expect(
      reopened.getByRole('region', { name: 'Terminal transcript' }),
    ).toContainText(/worktrees.*independent/);
    await reopened.keyboard.press('Escape');

    await reopened
      .getByRole('button', { name: 'Projects', exact: true })
      .click();
    const name = checkout.path.split('/').at(-1);
    await reopened
      .getByRole('button', { name: `Open ${name}`, exact: true })
      .click();
    await expect(
      reopened.getByLabel('Next action', { exact: true }),
    ).toHaveValue('Review the patch');
    await expect(
      reopened.getByRole('button', { name: 'Worktrees (2)' }),
    ).toBeVisible();
  } finally {
    await app?.close();
    await data.remove();
    await checkout.remove();
  }
});
