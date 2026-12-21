import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  type ElectronApplication,
  expect,
  type Page,
  test,
} from '@playwright/test';

import { launchDesktop } from '../support/electron';

async function shellCommand(page: Page, command: string) {
  await page.locator('.xterm-helper-textarea').focus();
  await page.keyboard.type(command);
  await page.keyboard.press('Enter');
}

async function geometry(page: Page) {
  await shellCommand(page, "printf 'PTY_%s\\n' \"$(stty size | tr ' ' ':')\"");
  const tree = page.locator('.xterm-accessibility-tree');
  await expect(tree).toContainText(/PTY_\d+:\d+/);
  const match = (await tree.textContent())?.match(/PTY_(\d+):(\d+)/g)?.at(-1);
  if (!match) throw new Error('PTY did not report its geometry');
  return match;
}

async function pids(page: Page) {
  const runtime = Number(
    await page.getByText('Runtime PID').locator('b').textContent(),
  );
  const shell = Number(
    await page.getByText('Shell PID').locator('b').textContent(),
  );
  expect(runtime).toBeGreaterThan(0);
  expect(shell).toBeGreaterThan(0);
  return { runtime, shell };
}

function alive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ESRCH')
      return false;
    throw error;
  }
}

test('native desktop terminal, persistence and utility-process lifecycle', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'orbit-desktop-'));
  let app: ElectronApplication | undefined;
  try {
    app = await launchDesktop(profile);
    const page = await app.firstWindow();
    const rendererErrors: string[] = [];
    page.on('pageerror', (error) => rendererErrors.push(error.message));

    await expect(page.getByRole('heading', { name: 'Terminal' })).toBeVisible();
    await expect(page.getByRole('status')).toHaveText('Connected');
    await expect(page.getByText('Stored launches').locator('b')).toHaveText(
      '1',
    );
    await expect(page.locator('.xterm-helper-textarea')).toBeFocused();
    expect(
      await page.evaluate(() => typeof Reflect.get(window, 'require')),
    ).toBe('undefined');
    const processes = await pids(page);
    const electronInfo = await app.evaluate(({ BrowserWindow }) => {
      const [window] = BrowserWindow.getAllWindows();
      if (!window) throw new Error('Electron window missing');
      return {
        main: process.pid,
        renderer: window.webContents.getOSProcessId(),
        electron: process.versions.electron,
        node: process.versions.node,
        abi: process.versions.modules,
      };
    });
    expect(
      new Set([
        electronInfo.main,
        electronInfo.renderer,
        processes.runtime,
        processes.shell,
      ]).size,
    ).toBe(4);
    expect(alive(processes.runtime)).toBe(true);
    expect(alive(processes.shell)).toBe(true);

    await shellCommand(
      page,
      'orbit_spike_value=connected; printf \'ORBIT_%s\\n\' "$orbit_spike_value"',
    );
    const tree = page.locator('.xterm-accessibility-tree');
    await expect(tree).toContainText('ORBIT_connected');

    const before = await geometry(page);
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.setContentSize(590, 340);
    });
    // Wait for xterm to fit before asking the PTY for its own dimensions.
    await expect
      .poll(async () => {
        const width = await page.locator('.xterm').boundingBox();
        return width?.width ?? 0;
      })
      .toBeLessThan(590);
    await shellCommand(
      page,
      "printf 'AFTER_%s\\n' \"$(stty size | tr ' ' ':')\"",
    );
    await expect(tree).toContainText(/AFTER_\d+:\d+/);
    const after = (await tree.textContent())?.match(/AFTER_(\d+):(\d+)/)?.[0];
    if (!after) throw new Error('PTY did not report resized geometry');
    const oldDimensions = before.slice('PTY_'.length);
    const newDimensions = after.slice('AFTER_'.length);
    const [oldRows, oldCols] = oldDimensions.split(':').map(Number);
    const [newRows, newCols] = newDimensions.split(':').map(Number);
    expect(newRows).toBeLessThan(oldRows ?? 0);
    expect(newCols).toBeLessThan(oldCols ?? 0);

    await page.reload();
    await expect(page.getByRole('status')).toHaveText('Connected');
    expect(await pids(page)).toEqual(processes);
    await expect(page.getByText('Stored launches').locator('b')).toHaveText(
      '1',
    );
    await shellCommand(page, 'printf \'RELOAD_%s\\n\' "$orbit_spike_value"');
    await expect(tree).toContainText('RELOAD_connected');
    expect(rendererErrors).toEqual([]);

    await app.close();
    app = undefined;
    await expect
      .poll(() => [alive(processes.runtime), alive(processes.shell)])
      .toEqual([false, false]);
    expect((await stat(join(profile, 'spike.sqlite3'))).size).toBeGreaterThan(
      0,
    );

    app = await launchDesktop(profile);
    const restarted = await app.firstWindow();
    await expect(restarted.getByRole('status')).toHaveText('Connected');
    await expect(
      restarted.getByText('Stored launches').locator('b'),
    ).toHaveText('2');
    const sqlite = await restarted.getByText(/^SQLite /).textContent();
    const restartedProcesses = await pids(restarted);
    await app.close();
    app = undefined;
    await expect
      .poll(() => [
        alive(restartedProcesses.runtime),
        alive(restartedProcesses.shell),
      ])
      .toEqual([false, false]);
    console.log(
      `Electron ${electronInfo.electron}, Node ${electronInfo.node}, ABI ${electronInfo.abi}, ${sqlite}; ` +
        `PTY rows:cols ${oldDimensions} -> ${newDimensions}; separate main, renderer, runtime and shell PIDs; ` +
        'shell state survived reload; SQLite launches 1 -> 2; runtime and shell exited on both quits.',
    );
  } finally {
    await app?.close();
    await rm(profile, { recursive: true, force: true });
  }
});
