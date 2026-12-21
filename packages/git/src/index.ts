import { execFile } from 'node:child_process';
import { isAbsolute } from 'node:path';
import type { Repository } from '@orbit/contracts/ade';

export const localPath =
  '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin';

function command(
  cwd: string,
  args: readonly string[],
  signal: AbortSignal,
  maxBuffer = 256_000,
) {
  return new Promise<{ text: string; code: number | string; stderr: string }>(
    (resolve, reject) => {
      execFile(
        'git',
        [
          '--no-pager',
          '--literal-pathspecs',
          '-c',
          'core.hooksPath=/dev/null',
          '-c',
          'core.fsmonitor=false',
          ...args,
        ],
        {
          cwd,
          signal,
          maxBuffer,
          timeout: 12_000,
          env: {
            PATH: localPath,
            HOME: process.env.HOME,
            LANG: 'C',
            GIT_OPTIONAL_LOCKS: '0',
            GIT_TERMINAL_PROMPT: '0',
            GIT_CONFIG_NOSYSTEM: '1',
            GIT_CONFIG_GLOBAL: '/dev/null',
          },
        },
        (error, text, stderr) => {
          if (error?.killed || error?.name === 'AbortError') {
            reject(new Error('Git operation timed out or was cancelled.'));
            return;
          }
          resolve({ text, code: error?.code ?? 0, stderr });
        },
      );
    },
  );
}

export async function repositoryRoot(cwd: string, signal: AbortSignal) {
  const result = await command(cwd, ['rev-parse', '--show-toplevel'], signal);
  if (result.code === 128 && result.stderr.includes('not a git repository'))
    return null;
  if (result.code !== 0) throw new Error('Git could not inspect this folder.');
  const root = result.text.replace(/\n$/, '');
  return isAbsolute(root) ? root : null;
}

export async function inspectRepository(
  cwd: string,
  signal: AbortSignal,
): Promise<Repository | null> {
  const root = await repositoryRoot(cwd, signal);
  if (!root) return null;
  if (root !== cwd)
    return { root, branch: null, files: [], truncated: false, worktrees: [] };
  const [status, head, trees] = await Promise.all([
    command(
      root,
      ['status', '--porcelain=v1', '-z', '--untracked-files=all'],
      signal,
    ),
    command(root, ['symbolic-ref', '--quiet', '--short', 'HEAD'], signal),
    command(root, ['worktree', 'list', '--porcelain', '-z'], signal),
  ]);
  if (
    status.code !== 0 ||
    (head.code !== 0 && head.code !== 1) ||
    trees.code !== 0
  ) {
    throw new Error('Git status or worktree inspection failed.');
  }
  const files: Repository['files'] = [];
  const entries = status.text.split('\0');
  for (let index = 0; index < entries.length && files.length <= 200; index++) {
    const entry = entries[index];
    if (!entry || entry.length < 4) continue;
    const code = entry.slice(0, 2);
    files.push({ path: entry.slice(3), status: code });
    if (/[RC]/.test(code)) index++;
  }
  const worktrees: Repository['worktrees'] = [];
  let tree: Repository['worktrees'][number] | undefined;
  for (const field of trees.text.split('\0')) {
    if (field.startsWith('worktree ')) {
      if (worktrees.length === 100) break;
      tree = { path: field.slice(9), branch: null };
      worktrees.push(tree);
    } else if (tree && field.startsWith('branch refs/heads/')) {
      tree.branch = field.slice(18);
    }
  }
  return {
    root,
    branch: head.code === 0 ? head.text.trimEnd() : null,
    files: files.slice(0, 200),
    truncated: files.length > 200,
    worktrees,
  };
}

export async function diffFile(
  cwd: string,
  path: string,
  staged: boolean,
  signal: AbortSignal,
) {
  if (
    isAbsolute(path) ||
    path.includes('\0') ||
    path.split('/').some((part) => part === '..')
  ) {
    throw new Error('Select a relative path from Git status.');
  }
  const repo = await inspectRepository(cwd, signal);
  const entry = repo?.files.find((file) => file.path === path);
  if (!entry)
    throw new Error(
      'This file is no longer in Git status. Refresh and select it again.',
    );
  const untracked = entry.status === '??';
  const flags = ['--no-ext-diff', '--no-textconv', '--no-color'];
  const args = untracked
    ? ['diff', ...flags, '--no-index', '--', '/dev/null', path]
    : ['diff', ...flags, ...(staged ? ['--cached'] : []), '--', path];
  const result = await command(cwd, args, signal, 128_000);
  if (
    result.code !== 0 &&
    !(untracked && result.code === 1) &&
    result.code !== 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
  ) {
    throw new Error('Git could not read the selected diff.');
  }
  return {
    text: result.text.slice(0, 128_000),
    truncated:
      result.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' ||
      result.text.length > 128_000,
  };
}

export async function createWorktree(
  cwd: string,
  destination: string,
  name: string,
  signal: AbortSignal,
) {
  if ((await repositoryRoot(cwd, signal)) !== cwd)
    throw new Error('Open the Git repository root to create a worktree.');
  const result = await command(
    cwd,
    ['worktree', 'add', '-b', `orbit/${name}`, destination, 'HEAD'],
    signal,
  );
  if (result.code !== 0) {
    if (/already exists|already checked out/.test(result.stderr))
      throw new Error('The worktree or branch name is already in use.');
    if (/invalid reference|not a valid object|bad revision/.test(result.stderr))
      throw new Error('Create an initial commit before adding a worktree.');
    throw new Error('Git could not create the worktree.');
  }
}
