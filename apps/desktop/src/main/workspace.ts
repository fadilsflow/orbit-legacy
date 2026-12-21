import {
  runtimeWorkspaceReply,
  type WorkspaceOperation,
  type WorkspaceReply,
  workspaceChannel,
  workspaceDefinitions,
  workspaceRequest,
} from '@orbit/contracts/ade';
import {
  type IpcMainInvokeEvent,
  ipcMain,
  type UtilityProcess,
} from 'electron';

export function registerWorkspace(
  runtime: UtilityProcess,
  isAllowed: (event: IpcMainInvokeEvent) => boolean,
  ready: Promise<boolean>,
) {
  let disposed = false;
  let sequence = 0;
  const pending = new Map<
    number,
    { timer: NodeJS.Timeout; resolve: (result: WorkspaceReply) => void }
  >();
  const unavailable = {
    ok: false,
    message: 'Orbit runtime unavailable.',
  } as const;
  function finish(id: number, reply: WorkspaceReply) {
    const item = pending.get(id);
    if (!item) return;
    clearTimeout(item.timer);
    pending.delete(id);
    item.resolve(reply);
  }

  function receive(message: unknown) {
    const event = runtimeWorkspaceReply.safeParse(message);
    if (event.success) finish(event.data.id, event.data.reply);
  }
  runtime.on('message', receive);

  async function invoke(request: {
    operation: WorkspaceOperation | 'project.register';
    input: unknown;
  }): Promise<WorkspaceReply> {
    if (disposed || !(await ready) || disposed || pending.size >= 16)
      return unavailable;
    return new Promise((resolve) => {
      const id = ++sequence;
      const timer = setTimeout(
        () =>
          finish(id, { ok: false, message: 'The workspace action timed out.' }),
        25_000,
      );
      pending.set(id, { timer, resolve });
      try {
        runtime.postMessage({ type: 'workspace', id, request });
      } catch (error) {
        console.error('Orbit workspace transport failed:', error);
        finish(id, unavailable);
      }
    });
  }

  ipcMain.handle(
    workspaceChannel,
    (event, request: unknown, ...extra: unknown[]) => {
      if (disposed || !isAllowed(event))
        return {
          ok: false,
          message: 'This window cannot perform that action.',
        };
      const parsed = workspaceRequest.safeParse(request);
      if (
        extra.length ||
        !parsed.success ||
        !workspaceDefinitions[parsed.data.operation][0].safeParse(
          parsed.data.input,
        ).success
      ) {
        return { ok: false, message: 'Invalid workspace request.' };
      }
      return invoke(parsed.data);
    },
  );

  return {
    invoke,
    dispose() {
      if (disposed) return;
      disposed = true;
      ipcMain.removeHandler(workspaceChannel);
      runtime.off('message', receive);
      for (const id of pending.keys()) finish(id, unavailable);
    },
  };
}
