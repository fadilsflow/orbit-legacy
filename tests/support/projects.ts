import { execFile } from 'node:child_process';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { ElectronApplication } from '@playwright/test';

const exec = promisify(execFile);

export async function fixture(prefix: string) {
  const temporary = await mkdtemp(join(tmpdir(), prefix));
  const path = await realpath(temporary);
  return {
    path,
    remove: () => rm(temporary, { recursive: true, force: true }),
  };
}

export async function repository(path: string) {
  const file = join(path, 'example.txt');
  const git = (args: string[]) =>
    exec('git', ['-c', 'core.hooksPath=/dev/null', ...args], { cwd: path });
  await git(['init', '--initial-branch=main']);
  await writeFile(file, 'original project line\n');
  await git(['add', '--', 'example.txt']);
  await git([
    '-c',
    'user.name=Orbit Test',
    '-c',
    'user.email=orbit@example.invalid',
    'commit',
    '--no-gpg-sign',
    '-m',
    'Initial fixture',
  ]);
  await writeFile(file, 'changed project line\n');
}

export async function chooseDirectories(
  app: ElectronApplication,
  paths: string[],
) {
  // Replace OS dialog selection for automation. Runtime receives and validates real folders.
  await app.evaluate(({ dialog }, folders) => {
    dialog.showOpenDialog = async () => {
      const folder = folders.shift();
      return { canceled: !folder, filePaths: folder ? [folder] : [] };
    };
  }, paths);
}
