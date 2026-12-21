import { mkdir, realpath, stat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import {
  type WorkspaceOperation,
  workspaceDefinitions,
} from '@orbit/contracts/ade';
import { createWorktree, diffFile, inspectRepository } from '@orbit/git';
import type { WorkspaceStore } from '@orbit/local-storage';
import { detectCodex } from '@orbit/providers';
import type { z } from 'zod';
import { sessionManager } from './sessions';
import type { TerminalManager } from './terminals';

type Handler<K extends WorkspaceOperation> = (
  value: z.output<(typeof workspaceDefinitions)[K][0]>,
) =>
  | z.input<(typeof workspaceDefinitions)[K][1]>
  | Promise<z.input<(typeof workspaceDefinitions)[K][1]>>;

export function createWorkspace(
  store: WorkspaceStore,
  terminals: TerminalManager,
  env: NodeJS.ProcessEnv,
) {
  const abort = new AbortController();
  let creating = false;

  async function authorizedDirectory(id: string) {
    const { path } = store.getProject(id);
    if (path !== (await realpath(path)) || !(await stat(path)).isDirectory()) {
      throw new Error('The project directory changed or is unavailable.');
    }
    return path;
  }

  async function register(path: string) {
    if (!isAbsolute(path) || path.includes('\0'))
      throw new Error('Choose an absolute directory.');
    const canonical = await realpath(path);
    if (!(await stat(canonical)).isDirectory())
      throw new Error('Choose a project directory.');
    return store.registerProject.immediate(canonical);
  }

  const sessions = sessionManager(store, env, authorizedDirectory);

  const handlers = {
    'projects.list': store.listProjects,
    'project.get': ({ projectId }) => store.getProject(projectId),
    'project.repository': async ({ projectId }) =>
      inspectRepository(await authorizedDirectory(projectId), abort.signal),
    'project.diff': async ({ projectId, path, staged }) =>
      diffFile(
        await authorizedDirectory(projectId),
        path,
        staged,
        abort.signal,
      ),
    'project.worktree': async ({ projectId, name }) => {
      if (creating) throw new Error('Another worktree is being created.');
      if (store.listProjects().length >= 32)
        throw new Error('The local project limit has been reached.');
      creating = true;
      try {
        const path = await authorizedDirectory(projectId);
        const base = join(process.cwd(), 'worktrees', projectId);
        await mkdir(base, { recursive: true, mode: 0o700 });
        if ((await realpath(base)) !== base)
          throw new Error('The worktree directory changed.');
        const destination = join(base, name);
        await createWorktree(path, destination, name, abort.signal);
        try {
          return await register(destination);
        } catch (error) {
          console.error('Could not register the new worktree:', error);
          throw new Error(
            'The worktree exists. Open its folder to register it.',
          );
        }
      } finally {
        creating = false;
      }
    },
    'project.notes.read': ({ projectId }) => store.readNotes(projectId),
    'project.notes.write': ({ projectId, value }) =>
      store.writeNotes(projectId, value),
    'terminal.list': terminals.list,
    'terminal.create': async ({ projectId, executable, args }) => {
      if (!executable && args.length)
        throw new Error('Specify an executable before adding arguments.');
      if (executable && !/^(?:\/|[\w.-]+$)/.test(executable)) {
        throw new Error(
          'Use an executable name or an absolute path. Enter arguments separately.',
        );
      }
      return terminals.create(
        projectId ? await authorizedDirectory(projectId) : process.cwd(),
        projectId,
        executable,
        args,
      );
    },
    'terminal.close': ({ id }) => terminals.close(id),
    'terminal.history': store.terminalHistory,
    'terminal.history.read': ({ id }) => store.terminalTranscript(id),
    'provider.list': async () => {
      const version = await detectCodex(env, abort.signal);
      return [
        {
          id: 'codex',
          available: Boolean(version),
          version,
          capabilities: {
            structuredChat: true,
            resume: true,
            commandApproval: true,
            modelSelection: true,
            terminal: false,
          },
        },
        {
          id: 'generic-cli',
          available: true,
          version: null,
          capabilities: {
            structuredChat: false,
            resume: false,
            commandApproval: false,
            modelSelection: false,
            terminal: true,
          },
        },
      ];
    },
    'provider.settings.read': store.readSettings,
    'provider.settings.write': store.writeSettings,
    'sessions.list': ({ projectId }) => store.listSessions(projectId),
    'session.create': ({ projectId, title }) =>
      store.createSession.immediate(projectId, title),
    'session.history': ({ sessionId }) => store.history(sessionId),
    'session.read': ({ sessionId }) => sessions.snapshot(sessionId),
    'session.send': ({ sessionId, prompt }) => sessions.send(sessionId, prompt),
    'session.interrupt': ({ sessionId }) => sessions.interrupt(sessionId),
    'session.stop': ({ sessionId }) => sessions.stop(sessionId),
    'session.archive': ({ sessionId, archived }) =>
      sessions.archive(sessionId, archived),
    'session.approve': ({ sessionId, approvalId, decision }) =>
      sessions.approve(sessionId, approvalId, decision),
  } satisfies { [K in WorkspaceOperation]: Handler<K> };

  return {
    register,
    async invoke(operation: WorkspaceOperation, input: unknown) {
      const [validate, output] = workspaceDefinitions[operation];
      const handle = handlers[operation] as (input: unknown) => unknown;
      return output.parse(await handle(validate.parse(input)));
    },
    async close() {
      abort.abort();
      await sessions.close();
    },
  };
}
