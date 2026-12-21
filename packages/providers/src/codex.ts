import { execFile, spawn } from 'node:child_process';
import { z } from 'zod';

export const rpcId = z.union([z.number(), z.string().max(256)]);
export const rpcEvent = z.object({
  id: rpcId.optional(),
  method: z.string().max(160).optional(),
  result: z.unknown().optional(),
  params: z.unknown().optional(),
  error: z.object({ message: z.string() }).optional(),
});
export type RpcEvent = z.infer<typeof rpcEvent>;
const diagnostic = (message: string) => {
  if (/authenticat|unauthorized|login|oauth|\b401\b/i.test(message))
    return 'Codex authentication failed.';
  if (/rate limit|quota|usage limit|\b429\b/i.test(message))
    return 'Codex reached its usage limit.';
  if (/model|unsupported/i.test(message))
    return 'Codex rejected the model or requested configuration.';
  return 'Codex could not complete the request.';
};
export const codexFailure = diagnostic;

export function detectCodex(env: NodeJS.ProcessEnv, signal: AbortSignal) {
  return new Promise<string | null>((resolve, reject) => {
    execFile(
      'codex',
      ['--version'],
      { env, signal, timeout: 4_000, maxBuffer: 8_192 },
      (error, stdout) => {
        if (error?.code === 'ENOENT') return resolve(null);
        if (error)
          return reject(
            new Error('Could not read the installed Codex version.'),
          );
        const version = z.string().min(1).max(160).safeParse(stdout.trim());
        if (version.success) resolve(version.data);
        else reject(new Error('Codex did not report a valid CLI version.'));
      },
    );
  });
}

export function connectCodex(
  cwd: string,
  env: NodeJS.ProcessEnv,
  onEvent: (message: RpcEvent) => void,
  onFailure: (message: string) => void,
) {
  const child = spawn(
    'codex',
    [
      'app-server',
      '--listen',
      'stdio://',
      '-c',
      'mcp_servers={}',
      '-c',
      'plugins={}',
      '-c',
      'features.apps=false',
      '-c',
      'features.shell_snapshot=false',
      '-c',
      'features.hooks=false',
      '-c',
      'web_search="disabled"',
      '-c',
      'sandbox_workspace_write.writable_roots=[]',
      '-c',
      'sandbox_workspace_write.network_access=false',
      '-c',
      'sandbox_workspace_write.exclude_tmpdir_env_var=true',
      '-c',
      'sandbox_workspace_write.exclude_slash_tmp=true',
    ],
    { cwd, env, stdio: ['pipe', 'pipe', 'ignore'] },
  );

  const pending = new Map<
    number,
    {
      timer: NodeJS.Timeout;
      finish: (reply: unknown, error?: Error) => void;
    }
  >();
  let sequence = 0;
  let frame = '';
  let closing = false;
  let stopTimer: NodeJS.Timeout | undefined;
  const closed = Promise.withResolvers<void>();

  function write(payload: object) {
    if (closing || !child.stdin.writable)
      throw new Error('Codex is disconnected.');
    child.stdin.write(`${JSON.stringify(payload)}\n`);
  }
  function close(message = 'Codex stopped.') {
    if (closing) return closed.promise;
    closing = true;
    for (const call of pending.values())
      call.finish(undefined, new Error(message));
    child.stdin.end();
    child.kill('SIGTERM');
    stopTimer = setTimeout(() => child.kill('SIGKILL'), 1_500);
    return closed.promise;
  }
  function fail(message: string) {
    if (closing) return;
    void close(message);
    onFailure(message);
  }

  child.once('close', () => {
    clearTimeout(stopTimer);
    closed.resolve();
    if (!closing) fail('The Codex process disconnected.');
    clearTimeout(stopTimer);
  });
  child.on('error', () => fail('The Codex CLI could not start.'));
  child.stdin.on('error', () => fail('The Codex transport closed.'));
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
    if (closing) return;
    frame += chunk;
    if (frame.length > 1_048_576) {
      fail('A Codex protocol frame exceeded the local size limit.');
      return;
    }
    const lines = frame.split('\n');
    frame = lines.pop() ?? '';
    try {
      for (const line of lines) {
        if (!line.trim()) continue;
        const event = rpcEvent.parse(JSON.parse(line));
        if (typeof event.id === 'number' && !event.method) {
          pending
            .get(event.id)
            ?.finish(
              event.result,
              event.error
                ? new Error(diagnostic(event.error.message))
                : undefined,
            );
        } else if (event.method) {
          onEvent(event);
        }
      }
    } catch {
      fail('Codex sent an invalid protocol message.');
    }
  });

  return {
    request(method: string, params: object) {
      if (pending.size >= 16)
        return Promise.reject(
          new Error('Codex has too many pending requests.'),
        );
      const id = ++sequence;
      return new Promise<unknown>((resolve, reject) => {
        function finish(result: unknown, error?: Error) {
          const call = pending.get(id);
          if (!call) return;
          clearTimeout(call.timer);
          pending.delete(id);
          if (error) reject(error);
          else resolve(result);
        }
        pending.set(id, {
          finish,
          timer: setTimeout(() => fail('A Codex request timed out.'), 20_000),
        });
        try {
          write({ id, method, params });
        } catch {
          finish(undefined, new Error('Codex is disconnected.'));
        }
      });
    },
    notify(method: string) {
      write({ method });
    },
    respond(id: z.infer<typeof rpcId>, decision: 'accept' | 'decline') {
      write({ id, result: { decision } });
    },
    refuse(id: z.infer<typeof rpcId>) {
      write({
        id,
        error: { code: -32601, message: 'Operation unavailable in Orbit' },
      });
    },
    close,
  };
}

export type CodexConnection = ReturnType<typeof connectCodex>;
