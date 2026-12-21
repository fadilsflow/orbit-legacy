import { randomUUID } from 'node:crypto';
import { stripVTControlCharacters } from 'node:util';
import type { TerminalSummary } from '@orbit/contracts/ade';
import {
  chunkLimit,
  type TerminalEvent,
  terminalCommand,
} from '@orbit/contracts/terminal';
import type { WorkspaceStore } from '@orbit/local-storage';
import { type IPty, spawn } from 'node-pty';

export interface UtilityPort {
  close(): void;
  on(event: 'message', listener: (event: { data: unknown }) => void): void;
  on(event: 'close', listener: () => void): void;
  postMessage(data: unknown): void;
  start(): void;
}

const limit = 64 * 1_024;
const notice = '\r\n[Orbit: terminal output truncated]\r\n';

function terminalProcess(
  summary: TerminalSummary,
  cwd: string,
  program: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  boot: { launches: number; sqlite: string },
  store: WorkspaceStore,
  logId: string,
) {
  const pty: IPty = spawn(program, args, {
    name: 'xterm-256color',
    cwd,
    cols: 80,
    rows: 24,
    env: { ...env, TERM: 'xterm-256color' },
  });
  const closed = Promise.withResolvers<void>();
  let done = '';
  let port: UtilityPort | undefined;
  let history = '';
  let historyTruncated = false;
  let output = '';
  let truncated = false;
  let awaiting = 0;
  let sequence = 0;
  let killTimer: NodeJS.Timeout | undefined;
  let closing = false;
  let logTimer: NodeJS.Timeout | undefined;
  let logFailed = false;

  function saveHistory(endedAt: number | null) {
    clearTimeout(logTimer);
    logTimer = undefined;
    if (logFailed) return;
    try {
      const text = stripVTControlCharacters(history).replace(
        // biome-ignore lint/suspicious/noControlCharactersInRegex: Remove terminal control bytes from stored text.
        /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g,
        '',
      );
      store.updateTerminal(logId, text, historyTruncated, endedAt);
    } catch (error) {
      logFailed = true;
      console.error('Orbit terminal history could not be saved:', error);
      send({ type: 'status', text: 'Terminal history could not be saved.' });
    }
  }

  function send(event: TerminalEvent) {
    port?.postMessage(event);
  }

  function flush() {
    if (!port || awaiting || (!output && !truncated)) return;
    const prefix = truncated ? notice : '';
    let count = chunkLimit - prefix.length;
    if (/[\uD800-\uDBFF]/.test(output.charAt(count - 1))) count--;
    const data = prefix + output.slice(0, count);
    output = output.slice(count);
    truncated = false;
    awaiting = ++sequence;
    send({ type: 'data', data, id: awaiting });
  }

  const onOutput = pty.onData((data) => {
    if (closing) return;
    historyTruncated ||= history.length + data.length > limit;
    history = (history + data).slice(-limit).replace(/^[\uDC00-\uDFFF]/, '');
    logTimer ??= setTimeout(() => saveHistory(null), 600);
    if (!port) return;
    const free = limit - output.length;
    output +=
      data.length <= free
        ? data
        : data.slice(0, free).replace(/[\uD800-\uDBFF]$/, '');
    truncated ||= data.length > free;
    flush();
  });
  const onExit = pty.onExit(({ exitCode, signal }) => {
    done = `Shell exited (code ${exitCode}, signal ${signal ?? 0}).`;
    summary.running = false;
    clearTimeout(killTimer);
    onOutput.dispose();
    onExit.dispose();
    saveHistory(Date.now());
    closed.resolve();
    send({ type: 'status', text: done });
  });

  return {
    summary,
    attach(incoming: UtilityPort) {
      port?.close();
      port = incoming;
      awaiting = 0;
      output = history;
      truncated = historyTruncated;
      incoming.on('close', () => {
        if (port !== incoming) return;
        output = '';
        port = undefined;
      });
      incoming.on('message', ({ data }) => {
        if (port !== incoming || closing) return;
        const parsed = terminalCommand.safeParse(data);
        if (!parsed.success) {
          send({
            type: 'status',
            text: 'Invalid terminal request. Reload to reconnect.',
          });
          incoming.close();
          return;
        }
        const command = parsed.data;
        if (command.type === 'ack') {
          if (command.id === awaiting) {
            awaiting = 0;
            flush();
          }
        } else if (!done) {
          if (command.type === 'input') pty.write(command.data);
          else pty.resize(command.cols, command.rows);
        }
      });
      incoming.start();
      send(
        done
          ? { type: 'status', text: done }
          : {
              type: 'ready',
              ...boot,
              runtimePid: process.pid,
              shellPid: pty.pid,
              abi: process.versions.modules,
            },
      );
      flush();
    },
    close() {
      if (!closing) {
        closing = true;
        port?.close();
        if (!done) {
          pty.kill();
          killTimer = setTimeout(() => {
            if (!done) pty.kill('SIGKILL');
          }, 1_000);
          if (done) clearTimeout(killTimer);
        }
      }
      return closed.promise;
    },
  };
}

export function terminalManager(
  home: string,
  env: NodeJS.ProcessEnv,
  boot: { launches: number; sqlite: string },
  store: WorkspaceStore,
) {
  const terminals = new Map<string, ReturnType<typeof terminalProcess>>();
  let quitting = false;
  function create(
    cwd: string,
    projectId: string | null,
    executable: string,
    args: string[],
  ) {
    if (quitting || terminals.size >= 5)
      throw new Error('Close a terminal before opening another.');
    const id = terminals.size === 0 ? 'default' : randomUUID();
    const program = executable || '/bin/zsh';
    const summary = {
      id,
      projectId,
      name: program.split('/').pop()?.slice(0, 256) || 'Terminal',
      running: true,
    };
    const logId = randomUUID();
    const terminal = terminalProcess(
      summary,
      cwd,
      program,
      executable ? args : ['-f'],
      env,
      boot,
      store,
      logId,
    );
    try {
      store.recordTerminal.immediate({
        id: logId,
        name: summary.name,
        projectId,
        startedAt: Date.now(),
        endedAt: null,
      });
    } catch (error) {
      void terminal.close();
      throw error;
    }
    terminals.set(id, terminal);
    return { ...summary };
  }
  create(home, null, '', []);
  return {
    create,
    list: () => [...terminals.values()].map(({ summary }) => ({ ...summary })),
    attach(id: string, port: UtilityPort) {
      const terminal = terminals.get(id);
      if (terminal) terminal.attach(port);
      else {
        port.start();
        port.postMessage({ type: 'status', text: 'The terminal has closed.' });
        port.close();
      }
    },
    async close(id: string) {
      const entry = terminals.get(id);
      if (!entry || id === 'default')
        throw new Error('This terminal cannot be closed from the tab bar.');
      await entry.close();
      terminals.delete(id);
      return null;
    },
    async shutdown() {
      quitting = true;
      await Promise.all(
        [...terminals.values()].map((terminal) => terminal.close()),
      );
      terminals.clear();
    },
  };
}

export type TerminalManager = ReturnType<typeof terminalManager>;
