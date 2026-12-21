import { randomUUID } from 'node:crypto';
import type { AgentSnapshot, Approval } from '@orbit/contracts/ade';
import { maxReply } from '@orbit/contracts/ade';
import type { WorkspaceStore } from '@orbit/local-storage';
import {
  type CodexConnection,
  codexFailure,
  connectCodex,
  type RpcEvent,
} from '@orbit/providers';
import { z } from 'zod';

const ids = z.object({
  threadId: z.string().min(1),
  turnId: z.string().min(1),
});
const begin = z.object({ turn: z.object({ id: z.string().min(1) }) });
const completed = z.object({
  threadId: z.string(),
  turn: z.object({
    id: z.string(),
    status: z.enum(['completed', 'failed', 'interrupted']),
    error: z.object({ message: z.string() }).nullish(),
  }),
});
const thread = z.object({
  thread: z.object({ id: z.string().min(1).max(256) }),
  cwd: z.string(),
  approvalPolicy: z.literal('on-request'),
  approvalsReviewer: z.literal('user'),
  sandbox: z.object({
    type: z.enum(['readOnly', 'workspaceWrite']),
    networkAccess: z.literal(false),
    writableRoots: z.array(z.string()).optional(),
  }),
});

type Live = {
  connection: CodexConnection;
  snapshot: AgentSnapshot;
  threadId?: string;
  turnId?: string;
  approval?: { public: Approval; provider: string | number };
  receivedText: boolean;
  timer?: NodeJS.Timeout;
};

const blank = (): AgentSnapshot => ({
  state: 'idle',
  partial: '',
  approval: null,
  message: null,
});

export function sessionManager(
  store: WorkspaceStore,
  env: NodeJS.ProcessEnv,
  authorizedDirectory: (id: string) => Promise<string>,
) {
  const live = new Map<string, Live>();
  const states = new Map<string, AgentSnapshot>();
  const starting = new Set<string>();
  let stopping = false;

  function record(id: string, value: AgentSnapshot) {
    states.set(id, value);
    if (states.size > 128) {
      for (const key of states.keys()) {
        if (live.has(key)) continue;
        states.delete(key);
        if (states.size <= 128) break;
      }
    }
  }
  function change(entry: Live, changes: Partial<AgentSnapshot>) {
    entry.snapshot = { ...entry.snapshot, ...changes };
  }
  function clearRun(entry: Live) {
    clearTimeout(entry.timer);
    entry.approval = undefined;
    entry.turnId = undefined;
  }
  function fail(id: string, entry: Live, message: string) {
    if (live.get(id) !== entry) return;
    clearRun(entry);
    change(entry, { state: 'failed', message, approval: null });
    record(id, entry.snapshot);
    live.delete(id);
    void entry.connection.close();
  }

  function serverRequest(entry: Live, event: RpcEvent) {
    if (event.id === undefined) return;
    const context = ids.safeParse(event.params);
    if (event.method !== 'item/commandExecution/requestApproval') {
      if (event.method === 'item/fileChange/requestApproval')
        entry.connection.respond(event.id, 'decline');
      else entry.connection.refuse(event.id);
      return;
    }
    const command = z
      .object({
        command: z.string().min(1).max(3_000),
        cwd: z.string().min(1).max(1_000),
        reason: z.string().max(500).nullish(),
        kind: z.enum(['command']).optional(),
      })
      .safeParse(event.params);
    if (
      !context.success ||
      !command.success ||
      context.data.threadId !== entry.threadId ||
      !entry.turnId ||
      context.data.turnId !== entry.turnId ||
      entry.approval
    ) {
      entry.connection.respond(event.id, 'decline');
      return;
    }
    const value = command.data;
    const approval: Approval = {
      id: randomUUID(),
      kind: 'command',
      text: [value.command, value.cwd, value.reason]
        .filter(Boolean)
        .join('\n')
        .slice(0, 4_000),
    };
    entry.approval = { public: approval, provider: event.id };
    change(entry, { state: 'awaiting approval', approval });
  }

  function eventReceived(id: string, entry: Live, event: RpcEvent) {
    if (event.id !== undefined) {
      serverRequest(entry, event);
      return;
    }
    if (event.method === 'turn/started') {
      const parsed = z
        .object({
          threadId: z.string(),
          turn: z.object({ id: z.string().min(1) }),
        })
        .safeParse(event.params);
      if (
        !parsed.success ||
        parsed.data.threadId !== entry.threadId ||
        entry.snapshot.state !== 'starting'
      )
        return;
      entry.turnId = parsed.data.turn.id;
      change(entry, { state: 'working' });
      return;
    }
    if (
      event.method === 'item/agentMessage/delta' ||
      event.method === 'item/completed'
    ) {
      const context = ids.safeParse(event.params);
      if (
        !context.success ||
        context.data.threadId !== entry.threadId ||
        context.data.turnId !== entry.turnId
      )
        return;
      if (event.method === 'item/agentMessage/delta') {
        const delta = z.object({ delta: z.string() }).safeParse(event.params);
        if (delta.success) {
          change(entry, {
            partial: (entry.snapshot.partial + delta.data.delta).slice(
              0,
              maxReply,
            ),
          });
        }
      } else {
        const item = z
          .object({
            item: z.object({
              type: z.literal('agentMessage'),
              text: z.string(),
            }),
          })
          .safeParse(event.params);
        if (item.success && item.data.item.text) {
          const text = item.data.item.text;
          store.append.immediate(
            id,
            'assistant',
            text.length > maxReply
              ? `${text.slice(0, maxReply - 22)}\n[response truncated]`
              : text,
          );
          entry.receivedText = true;
          change(entry, { partial: '' });
        }
      }
      return;
    }
    if (event.method !== 'turn/completed') return;
    const done = completed.safeParse(event.params);
    if (
      !done.success ||
      done.data.threadId !== entry.threadId ||
      done.data.turn.id !== entry.turnId
    )
      return;
    const { status, error } = done.data.turn;
    if (!entry.receivedText && entry.snapshot.partial) {
      store.append.immediate(id, 'assistant', entry.snapshot.partial);
    }
    clearRun(entry);
    change(entry, {
      state: status,
      approval: null,
      partial: '',
      message: status === 'failed' ? codexFailure(error?.message ?? '') : null,
    });
  }

  async function start(id: string, cwd: string) {
    const { session, threadId } = store.getSession(id);
    const entry: Live = {
      connection: connectCodex(
        cwd,
        env,
        (event) => eventReceived(id, entry, event),
        (message) => fail(id, entry, message),
      ),
      snapshot: { ...blank(), state: 'starting' },
      receivedText: false,
    };
    live.set(id, entry);
    await entry.connection.request('initialize', {
      clientInfo: { name: 'orbit_desktop', title: 'Orbit', version: '0.0.0' },
    });
    entry.connection.notify('initialized');
    const mode = session.settings.mode;
    const params = {
      cwd,
      sandbox: mode,
      approvalPolicy: 'on-request',
      approvalsReviewer: 'user',
      modelProvider: 'openai',
      ...(session.settings.model ? { model: session.settings.model } : {}),
    };
    const result = thread.safeParse(
      await entry.connection.request(
        threadId ? 'thread/resume' : 'thread/start',
        threadId
          ? { ...params, threadId, excludeTurns: true }
          : { ...params, ephemeral: false },
      ),
    );
    if (
      !result.success ||
      result.data.cwd !== cwd ||
      result.data.sandbox.type !==
        (mode === 'read-only' ? 'readOnly' : 'workspaceWrite') ||
      result.data.sandbox.writableRoots?.some((root) => root !== cwd)
    ) {
      throw new Error('Codex did not confirm the requested sandbox.');
    }
    if (threadId && threadId !== result.data.thread.id)
      throw new Error('Codex resumed a different thread.');
    entry.threadId = result.data.thread.id;
    store.saveThread(id, entry.threadId);
    return entry;
  }

  async function run(id: string, prompt: string) {
    const { session } = store.getSession(id);
    const cwd = await authorizedDirectory(session.projectId);
    if (stopping) return;
    const entry = live.get(id) ?? (await start(id, cwd));
    if (live.get(id) !== entry || !entry.threadId) return;
    let phaseEnded = false;
    change(entry, { ...blank(), state: 'starting' });
    entry.receivedText = false;
    entry.timer = setTimeout(() => {
      phaseEnded = true;
      fail(id, entry, 'The Codex turn exceeded its time limit.');
    }, 180_000);
    store.append.immediate(id, 'user', prompt);
    const result = begin.parse(
      await entry.connection.request('turn/start', {
        threadId: entry.threadId,
        input: [{ type: 'text', text: prompt, text_elements: [] }],
      }),
    );
    if (!phaseEnded && entry.snapshot.state === 'starting') {
      entry.turnId = result.turn.id;
      change(entry, { state: 'working' });
    }
  }

  async function stop(id: string) {
    store.getSession(id);
    if (starting.has(id) && !live.has(id))
      throw new Error('The session is still opening.');
    const entry = live.get(id);
    if (entry) {
      clearRun(entry);
      live.delete(id);
      await entry.connection.close();
    }
    record(id, { ...blank(), state: 'stopped' });
    return null;
  }

  return {
    snapshot(id: string) {
      store.getSession(id);
      return live.get(id)?.snapshot ?? states.get(id) ?? blank();
    },
    send(id: string, prompt: string) {
      if (stopping) throw new Error('Orbit is closing.');
      const { session } = store.getSession(id);
      if (session.archived)
        throw new Error(
          'Restore the archived session before sending a message.',
        );
      const entry = live.get(id);
      if (
        starting.has(id) ||
        (entry &&
          ['starting', 'working', 'awaiting approval'].includes(
            entry.snapshot.state,
          ))
      ) {
        throw new Error('This session already has an active turn.');
      }
      if (!entry && new Set([...live.keys(), ...starting]).size >= 4)
        throw new Error('Close a Codex session before opening another.');
      starting.add(id);
      record(id, { ...blank(), state: 'starting' });
      void run(id, prompt)
        .catch((error: unknown) => {
          const current = live.get(id);
          const message =
            error instanceof Error && error.message.length <= 160
              ? error.message
              : 'The Codex turn failed.';
          if (current) fail(id, current, message);
          else if (states.get(id)?.state === 'starting')
            record(id, { ...blank(), state: 'failed', message });
        })
        .finally(() => starting.delete(id));
      return null;
    },
    async interrupt(id: string) {
      const entry = live.get(id);
      if (!entry?.turnId || !entry.threadId)
        throw new Error('There is no active Codex turn.');
      if (entry.approval) {
        entry.connection.respond(entry.approval.provider, 'decline');
        entry.approval = undefined;
        change(entry, { state: 'working', approval: null });
      }
      await entry.connection.request('turn/interrupt', {
        threadId: entry.threadId,
        turnId: entry.turnId,
      });
      return null;
    },
    async archive(id: string, archived: boolean) {
      if (archived) await stop(id);
      return store.archiveSession(id, archived);
    },
    approve(id: string, approvalId: string, decision: 'accept' | 'decline') {
      const entry = live.get(id);
      if (!entry?.approval || entry.approval.public.id !== approvalId)
        throw new Error('This approval request is no longer active.');
      entry.connection.respond(entry.approval.provider, decision);
      entry.approval = undefined;
      change(entry, { state: 'working', approval: null });
      return null;
    },
    stop,
    async close() {
      stopping = true;
      const entries = [...live.values()];
      live.clear();
      await Promise.all(
        entries.map((entry) => {
          clearRun(entry);
          return entry.connection.close();
        }),
      );
    },
  };
}
