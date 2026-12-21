import { chmodSync } from 'node:fs';
import { join } from 'node:path';
import { runtimePreferencesRequest } from '@orbit/contracts';
import { runtimeWorkspaceRequest } from '@orbit/contracts/ade';
import { runtimeCommand } from '@orbit/contracts/terminal';
import { localPath } from '@orbit/git';
import { openLocalStore } from '@orbit/local-storage';
import { z } from 'zod';
import { terminalManager, type UtilityPort } from './terminals';
import { createWorkspace } from './workspace';

interface UtilityParent {
  on(
    event: 'message',
    listener: (event: { data: unknown; ports: UtilityPort[] }) => void,
  ): void;
  postMessage(message: unknown): void;
}

const parent = (process as NodeJS.Process & { parentPort?: UtilityParent })
  .parentPort;
if (!parent) throw new Error('Orbit runtime requires a utility process');
run(parent);

function run(parent: UtilityParent) {
  process.umask(0o077);
  let database: ReturnType<typeof openLocalStore> | undefined;
  let terminal: ReturnType<typeof terminalManager> | undefined;
  let workspace: ReturnType<typeof createWorkspace> | undefined;
  let stopping = false;

  async function shutdown() {
    if (stopping) return;
    stopping = true;
    try {
      await Promise.allSettled([workspace?.close(), terminal?.shutdown()]);
      database?.close();
    } finally {
      parent.postMessage('stopped');
    }
  }

  async function handle(data: unknown, ports: UtilityPort[]) {
    const command = runtimeCommand.safeParse(data);
    if (command.success) {
      if (command.data.type === 'shutdown' && !ports.length) {
        await shutdown();
        return;
      }
      const [port] = ports;
      if (
        command.data.type === 'attach' &&
        ports.length === 1 &&
        port &&
        terminal &&
        !stopping
      ) {
        terminal.attach(command.data.id, port);
        return;
      }
    }
    if (ports.length) {
      for (const port of ports) port.close();
      return;
    }

    const preferences = runtimePreferencesRequest.safeParse(data);
    if (preferences.success) {
      const { id, request } = preferences.data;
      try {
        if (stopping || !database) throw new Error('Local storage unavailable');
        const value =
          request.operation === 'preferences.read'
            ? database.readPreferences()
            : database.updatePreferences.immediate(request.change);
        parent.postMessage({
          type: 'preferences',
          id,
          reply: { ok: true, value },
        });
      } catch (error) {
        console.error('Orbit preferences request failed:', error);
        parent.postMessage({
          type: 'preferences',
          id,
          reply: { ok: false, message: 'Could not access local preferences.' },
        });
      }
      return;
    }
    const space = runtimeWorkspaceRequest.safeParse(data);
    if (space.success) {
      const { id, request } = space.data;
      try {
        if (stopping || !workspace)
          throw new Error('Orbit runtime unavailable.');
        const value =
          request.operation === 'project.register'
            ? await workspace.register(request.input.path)
            : await workspace.invoke(request.operation, request.input);
        parent.postMessage({
          type: 'workspace',
          id,
          reply: { ok: true, value },
        });
      } catch (error) {
        const message =
          error instanceof Error &&
          error.message.length > 0 &&
          error.message.length <= 160
            ? error.message
            : 'Could not complete the workspace action.';
        parent.postMessage({
          type: 'workspace',
          id,
          reply: { ok: false, message },
        });
      }
    }
  }

  parent.on('message', ({ data, ports }) => {
    void handle(data, ports).catch((error: unknown) =>
      console.error('Orbit runtime transport failed:', error),
    );
  });
  try {
    const path = join(process.cwd(), 'spike.sqlite3');
    database = openLocalStore(path);
    chmodSync(path, 0o600);
    const boot = z
      .object({
        launches: z.number().int().positive(),
        sqlite: z.string().max(30),
      })
      .parse(database.recordLaunch());
    const env = {
      HOME: process.env.HOME,
      PATH: localPath,
      LANG: 'en_US.UTF-8',
    };
    terminal = terminalManager(process.cwd(), env, boot, database.workspace);
    workspace = createWorkspace(database.workspace, terminal, env);
    parent.postMessage('ready');
  } catch (error) {
    console.error('Orbit runtime initialization failed:', error);
    parent.postMessage('failed');
    void shutdown().catch((reason: unknown) =>
      console.error('Orbit runtime cleanup failed:', reason),
    );
  }
}
