import { realpath, stat } from 'node:fs/promises';
import {
  type Failure,
  foundationChannel,
  foundationRequest,
  type PreferencesReply,
  project,
  type RuntimePreferencesRequest,
  runtimePreferencesResponse,
} from '@orbit/contracts';
import {
  type BrowserWindow,
  dialog,
  type IpcMainInvokeEvent,
  ipcMain,
  shell,
  type UtilityProcess,
} from 'electron';

import type { registerWorkspace } from './workspace';

export function registerFoundation(
  window: BrowserWindow,
  runtime: UtilityProcess,
  isAllowed: (event: IpcMainInvokeEvent) => boolean,
  ready: Promise<boolean>,
  workspace: ReturnType<typeof registerWorkspace>,
) {
  const pending = new Map<
    number,
    { finish: (reply: PreferencesReply) => void; timer: NodeJS.Timeout }
  >();
  const unavailable: Failure = {
    ok: false,
    message: 'Local preferences are unavailable.',
  };
  let disposed = false;
  let choosing = false;
  let sequence = 0;

  function onReply(message: unknown) {
    const event = runtimePreferencesResponse.safeParse(message);
    if (!event.success) return;
    pending.get(event.data.id)?.finish(event.data.reply);
  }
  runtime.on('message', onReply);

  async function requestPreferences(
    request: RuntimePreferencesRequest['request'],
  ): Promise<PreferencesReply> {
    if (disposed || !(await ready) || disposed || pending.size >= 16)
      return unavailable;
    const id = ++sequence;
    return new Promise((resolve) => {
      function finish(reply: PreferencesReply) {
        const task = pending.get(id);
        if (!task) return;
        clearTimeout(task.timer);
        pending.delete(id);
        resolve(reply);
      }
      pending.set(id, {
        finish,
        timer: setTimeout(() => finish(unavailable), 5_000),
      });
      try {
        runtime.postMessage({ type: 'preferences', id, request });
      } catch (error) {
        console.error('Orbit runtime preferences transport failed:', error);
        finish(unavailable);
      }
    });
  }

  async function chooseProject() {
    if (choosing)
      return {
        ok: false,
        message: 'A folder picker is already open.',
      } as const;
    choosing = true;
    try {
      const result = await dialog.showOpenDialog(window, {
        title: 'Open project folder',
        properties: ['openDirectory'],
      });
      const [selected] = result.filePaths;
      if (result.canceled) return { ok: true, value: null } as const;
      if (disposed || !selected || result.filePaths.length !== 1) {
        return {
          ok: false,
          message: 'The project folder could not be opened.',
        } as const;
      }
      const reply = await workspace.invoke({
        operation: 'project.register',
        input: { path: selected },
      });
      return reply.ok
        ? ({ ok: true, value: project.parse(reply.value) } as const)
        : reply;
    } finally {
      choosing = false;
    }
  }

  ipcMain.handle(
    foundationChannel,
    async (event, input: unknown, ...extra: unknown[]) => {
      if (disposed || !isAllowed(event)) {
        return {
          ok: false,
          message: 'This window cannot perform that action.',
        } as const;
      }
      const parsed = foundationRequest.safeParse(input);
      if (!parsed.success || extra.length)
        return { ok: false, message: 'Invalid request.' } as const;

      try {
        switch (parsed.data.operation) {
          case 'preferences.read':
          case 'preferences.update':
            return await requestPreferences(parsed.data);
          case 'project.choose':
            return await chooseProject();
          case 'project.reveal': {
            const result = await workspace.invoke({
              operation: 'project.get',
              input: { projectId: parsed.data.projectId },
            });
            if (!result.ok) return result;
            const entry = project.parse(result.value);
            if (
              (await realpath(entry.path)) !== entry.path ||
              !(await stat(entry.path)).isDirectory()
            ) {
              return {
                ok: false,
                message: 'The folder changed. Open it again.',
              } as const;
            }
            shell.showItemInFolder(entry.path);
            return { ok: true } as const;
          }
        }
      } catch (error) {
        console.error('Orbit foundation request failed:', error);
        return {
          ok: false,
          message: 'The requested folder is unavailable.',
        } as const;
      }
    },
  );

  return () => {
    if (disposed) return;
    disposed = true;
    ipcMain.removeHandler(foundationChannel);
    runtime.off('message', onReply);
    for (const task of pending.values()) task.finish(unavailable);
  };
}
