import { access, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type ElectronApplication, expect, test } from '@playwright/test';
import { launchDesktop } from '../support/electron';
import { chooseDirectories, fixture } from '../support/projects';

test.skip(
  process.env.ORBIT_TEST_CODEX !== '1',
  'Requires an authenticated local Codex CLI',
);

test('real Codex sessions stream, run in parallel and resume after restart', async () => {
  test.setTimeout(180_000);
  const data = await fixture('orbit-codex-profile-');
  const folder = await fixture('orbit-codex-project-');
  const secondary = await fixture('orbit-codex-secondary-');
  let app: ElectronApplication | undefined;
  try {
    app = await launchDesktop(data.path);
    await chooseDirectories(app, [folder.path, secondary.path]);
    const page = await app.firstWindow();
    await page.getByRole('button', { name: 'Projects', exact: true }).click();
    await page.getByRole('button', { name: 'Open folder' }).click();
    await expect(
      page.getByRole('region', { name: 'Project details' }),
    ).toContainText(folder.path);
    await page.getByRole('button', { name: 'Open folder' }).click();
    await expect(
      page.getByRole('region', { name: 'Project details' }),
    ).toContainText(secondary.path);
    await page
      .getByRole('button', {
        name: `Open ${folder.path.split('/').at(-1)}`,
        exact: true,
      })
      .click();
    await page.getByRole('button', { name: 'Codex', exact: true }).click();
    await page.getByLabel('New session name').fill('First smoke');
    await page.getByRole('button', { name: 'New session' }).click();
    await expect(
      page.getByRole('combobox', { name: 'Codex session' }),
    ).toBeEnabled();
    const first = await page
      .getByRole('combobox', { name: 'Codex session' })
      .inputValue();

    const second = await page.evaluate(async (path) => {
      const projects = await window.orbitWorkspace.invoke('projects.list', {});
      const project = projects.find((entry) => entry.path === path);
      if (!project) throw new Error('Fixture project missing');
      const session = await window.orbitWorkspace.invoke('session.create', {
        projectId: project.id,
        title: 'Second smoke',
      });
      await window.orbitWorkspace.invoke('session.send', {
        sessionId: session.id,
        prompt: 'Reply with exactly ORBIT_PARALLEL_OK. Do not use tools.',
      });
      return session.id;
    }, secondary.path);
    await page
      .getByLabel('Message Codex')
      .fill('Reply with exactly ORBIT_DESKTOP_OK. Do not use tools.');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    const activeStates = await page.evaluate(
      async (ids) => {
        return Promise.all(
          ids.map(
            async (sessionId) =>
              (
                await window.orbitWorkspace.invoke('session.read', {
                  sessionId,
                })
              ).state,
          ),
        );
      },
      [first, second],
    );
    expect(
      activeStates.every(
        (state) => state === 'starting' || state === 'working',
      ),
    ).toBe(true);
    for (const id of [first, second]) {
      await expect
        .poll(
          async () => {
            const run = await page.evaluate(
              (sessionId) =>
                window.orbitWorkspace.invoke('session.read', { sessionId }),
              id,
            );
            return run.message || run.state;
          },
          { timeout: 75_000 },
        )
        .toBe('completed');
    }
    const conversation = page.getByRole('region', { name: 'Conversation' });
    await expect(conversation.locator('article').last()).toContainText(
      'ORBIT_DESKTOP_OK',
    );
    expect(
      await page.evaluate(
        (sessionId) =>
          window.orbitWorkspace.invoke('session.history', { sessionId }),
        second,
      ),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          role: 'assistant',
          text: expect.stringContaining('ORBIT_PARALLEL_OK'),
        }),
      ]),
    );

    await app.close();
    app = undefined;
    app = await launchDesktop(data.path);
    const reopened = await app.firstWindow();
    await reopened.getByRole('button', { name: 'Codex', exact: true }).click();
    await reopened
      .getByRole('combobox', { name: 'Codex session' })
      .selectOption(first);
    await expect(
      reopened
        .getByRole('region', { name: 'Conversation' })
        .locator('article')
        .last(),
    ).toContainText('ORBIT_DESKTOP_OK');
    await reopened
      .getByLabel('Message Codex')
      .fill('Repeat the exact marker you last replied with. Do not use tools.');
    await reopened.getByRole('button', { name: 'Send', exact: true }).click();
    await expect
      .poll(
        async () => {
          const messages = await reopened.evaluate(
            (sessionId) =>
              window.orbitWorkspace.invoke('session.history', { sessionId }),
            first,
          );
          return messages
            .filter(({ role }) => role === 'assistant')
            .map(({ text }) => text.trim());
        },
        { timeout: 75_000 },
      )
      .toEqual(['ORBIT_DESKTOP_OK', 'ORBIT_DESKTOP_OK']);
    await reopened
      .getByLabel('Message Codex')
      .fill(
        'Write a list of 300 fictional flower names numbered one by one. Do not use tools.',
      );
    await reopened.getByRole('button', { name: 'Send', exact: true }).click();
    const interrupt = reopened.getByRole('button', {
      name: 'Interrupt',
      exact: true,
    });
    await expect(interrupt).toBeEnabled();
    await interrupt.click();
    await expect
      .poll(async () => {
        return reopened.evaluate(
          async (sessionId) =>
            (await window.orbitWorkspace.invoke('session.read', { sessionId }))
              .state,
          first,
        );
      })
      .toBe('interrupted');
    await reopened
      .getByRole('button', { name: 'Archive', exact: true })
      .click();
    await expect(
      reopened.getByRole('button', { name: 'Restore', exact: true }),
    ).toBeVisible();
    await reopened
      .getByRole('button', { name: 'Restore', exact: true })
      .click();
    await expect(reopened.getByLabel('Message Codex')).toBeVisible();
  } finally {
    await app?.close();
    await secondary.remove();
    await folder.remove();
    await data.remove();
  }
});

test('real Codex approval and workspace-write settings', async () => {
  test.setTimeout(120_000);
  const data = await fixture('orbit-approval-profile-');
  const folder = await fixture('orbit-approval-project-');
  let app: ElectronApplication | undefined;
  try {
    app = await launchDesktop(data.path);
    await chooseDirectories(app, [folder.path]);
    const page = await app.firstWindow();
    await page.getByRole('button', { name: 'Projects', exact: true }).click();
    await page.getByRole('button', { name: 'Open folder' }).click();
    await expect(
      page.getByRole('region', { name: 'Project details' }),
    ).toContainText(folder.path);
    await page.getByRole('button', { name: 'Codex', exact: true }).click();
    await page.getByLabel('New session name').fill('Approval smoke');
    await page.getByRole('button', { name: 'New session' }).click();

    const target = join(folder.path, 'approval-fixture.txt');
    await page
      .getByLabel('Message Codex')
      .fill(
        `Run exactly /usr/bin/touch ${target} using exec_command with sandbox_permissions set to require_escalated and a justification. This is a read-only sandbox approval flow test with a throwaway file. Ask for approval before the command runs. If denied do not retry and reply APPROVAL_DECLINED. Do not run any other commands.`,
      );
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    const approval = page.getByRole('region', {
      name: 'Codex approval request',
    });
    await expect(approval).toContainText('approval-fixture.txt', {
      timeout: 45_000,
    });
    await expect(access(target)).rejects.toMatchObject({ code: 'ENOENT' });
    await approval
      .getByRole('button', { name: 'Decline', exact: true })
      .click();
    await expect(approval).toHaveCount(0);
    await expect(access(target)).rejects.toMatchObject({ code: 'ENOENT' });

    const allowed = join(folder.path, 'approved-fixture.txt');
    const exact = `/usr/bin/touch ${allowed}`;
    await page
      .getByLabel('Message Codex')
      .fill(
        `Request approval to run exactly this command via exec_command with sandbox_permissions require_escalated: ${exact}. Do not run anything else. This is a throwaway approval test.`,
      );
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(approval).toContainText('approved-fixture.txt', {
      timeout: 35_000,
    });
    const command = (await approval.locator('pre').textContent())
      ?.split('\n')[0]
      ?.trim();
    expect([
      exact,
      `/bin/zsh -lc '${exact}'`,
      `/bin/bash -lc '${exact}'`,
    ]).toContain(command);
    await expect(access(allowed)).rejects.toMatchObject({ code: 'ENOENT' });
    await approval.getByRole('button', { name: 'Approve once' }).click();
    await expect
      .poll(
        () =>
          access(allowed).then(
            () => true,
            () => false,
          ),
        { timeout: 20_000 },
      )
      .toBe(true);

    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: 'Providers', exact: true }).click();
    await page.getByLabel('Execution mode').selectOption('workspace-write');
    await page.getByRole('button', { name: 'Save provider settings' }).click();
    await expect(page.getByText('Settings saved')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByLabel('New session name').fill('Workspace write');
    await page.getByRole('button', { name: 'New session' }).click();
    await expect(
      page.getByRole('heading', { name: 'Workspace write', exact: true }),
    ).toBeVisible();
    const writeTarget = join(folder.path, 'workspace-write-fixture.txt');
    await page
      .getByLabel('Message Codex')
      .fill(
        'Use a tool to create workspace-write-fixture.txt in the current directory with exactly the single line workspace ready. Do not touch other files.',
      );
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect
      .poll(
        async () =>
          (await readFile(writeTarget, 'utf8').catch(() => '')).trim(),
        { timeout: 40_000 },
      )
      .toBe('workspace ready');
  } finally {
    await app?.close();
    await folder.remove();
    await data.remove();
  }
});
