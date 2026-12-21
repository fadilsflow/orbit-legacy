import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { query } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';

const marker = 'ORBIT_SPIKE_OK';
const prompt = `Reply with exactly ${marker}. Do not use tools.`;
const deadline = 60_000;
const env = {
  HOME: homedir(),
  PATH: process.env.PATH ?? '/usr/bin:/bin',
  LANG: 'en_US.UTF-8',
};

function diagnostic(message: string) {
  if (
    /not logged in|login|oauth|unauthorized|authentication|api key|\b401\b/i.test(
      message,
    )
  ) {
    return 'authentication failed';
  }
  if (/quota|usage limit|rate limit|\b429\b/i.test(message))
    return 'provider usage limit';
  if (/timed? out|timeout/i.test(message)) return 'provider timed out';
  if (/not supported|model not found|model.*not available/i.test(message)) {
    return 'configured model unavailable';
  }
  return 'provider returned an error';
}

async function claude(cwd: string) {
  let sessionId: string | undefined;
  let textDelta = false;
  let assistant = false;
  let completed = false;
  const session = query({
    prompt,
    options: {
      cwd,
      env: {
        ...env,
        ...(process.env.ANTHROPIC_API_KEY
          ? { ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY }
          : {}),
        ...(process.env.CLAUDE_CODE_OAUTH_TOKEN
          ? { CLAUDE_CODE_OAUTH_TOKEN: process.env.CLAUDE_CODE_OAUTH_TOKEN }
          : {}),
      },
      settingSources: [],
      strictMcpConfig: true,
      mcpServers: {},
      tools: [],
      permissionMode: 'dontAsk',
      canUseTool: async () => ({
        behavior: 'deny',
        message: 'Tool use disabled for the spike',
      }),
      persistSession: false,
      includePartialMessages: true,
      maxTurns: 1,
      abortController: new AbortController(),
    },
  });
  const timer = setTimeout(() => session.close(), deadline);
  try {
    for await (const event of session) {
      if (event.type === 'system' && event.subtype === 'init') {
        sessionId = z.string().min(1).parse(event.session_id);
        if (event.tools.length !== 0 || event.mcp_servers.length !== 0) {
          throw new Error(
            'Claude initialized with tools or MCP servers enabled',
          );
        }
        console.log('Claude: SDK system/init received');
      }
      if (
        event.type === 'stream_event' &&
        event.session_id === sessionId &&
        event.event.type === 'content_block_delta' &&
        event.event.delta.type === 'text_delta'
      ) {
        textDelta = true;
      }
      if (event.type === 'assistant' && event.session_id === sessionId) {
        const text = event.message.content
          .flatMap((block) => (block.type === 'text' ? [block.text] : []))
          .join('')
          .trim();
        if (event.error)
          throw new Error(`Claude: ${diagnostic(text || event.error)}`);
        assistant ||= text === marker;
      }
      if (event.type === 'result') {
        if (event.subtype !== 'success') {
          throw new Error(
            `Claude: ${event.subtype} (${diagnostic(event.errors.join(' '))})`,
          );
        }
        if (event.is_error)
          throw new Error(`Claude: ${diagnostic(event.result)}`);
        completed =
          event.session_id === sessionId && event.result.trim() === marker;
      }
    }
    if (!sessionId || !textDelta || !assistant || !completed) {
      throw new Error(
        'Claude did not produce a matching stream delta, assistant event and successful result',
      );
    }
    console.log(
      'Claude: text delta, assistant marker and successful result verified for the same session',
    );
  } finally {
    clearTimeout(timer);
    session.close();
  }
}

const rpcEnvelope = z.object({
  id: z.union([z.number(), z.string()]).optional(),
  method: z.string().optional(),
  params: z.unknown().optional(),
  result: z.unknown().optional(),
  error: z.object({ message: z.string() }).optional(),
});
const threadResponse = z.object({
  thread: z.object({ id: z.string().min(1), ephemeral: z.literal(true) }),
  modelProvider: z.literal('openai'),
  approvalPolicy: z.literal('never'),
  sandbox: z.object({ type: z.literal('readOnly') }),
  instructionSources: z.array(z.string()).length(0),
});
const turnResponse = z.object({ turn: z.object({ id: z.string().min(1) }) });
const notification = z.object({
  threadId: z.string(),
  turnId: z.string(),
  item: z.unknown().optional(),
});
const agentMessage = z.object({
  type: z.literal('agentMessage'),
  text: z.string(),
});
const completion = z.object({
  threadId: z.string(),
  turn: z.object({
    id: z.string(),
    status: z.string(),
    error: z.object({ message: z.string() }).nullish(),
  }),
});

async function codex(cwd: string) {
  const server = spawn(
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
      'project_doc_max_bytes=0',
      '-c',
      'features.shell_tool=false',
      '-c',
      'features.shell_snapshot=false',
      '-c',
      'features.apps=false',
      '-c',
      'web_search="disabled"',
    ],
    { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] },
  );
  let processError: string | undefined;
  let timedOut = false;
  let stderr = '';
  const closed = new Promise<void>((resolve) =>
    server.once('close', () => resolve()),
  );
  server.once('error', (error) => {
    processError = 'code' in error ? String(error.code) : error.name;
  });
  server.stdin.on('error', (error) => {
    processError = 'code' in error ? String(error.code) : error.name;
  });
  server.stderr.setEncoding('utf8').on('data', (chunk: string) => {
    stderr = (stderr + chunk).slice(-8_192);
  });
  const send = (data: Record<string, unknown>) =>
    server.stdin.write(`${JSON.stringify(data)}\n`);
  const timer = setTimeout(() => {
    timedOut = true;
    server.kill('SIGKILL');
  }, deadline);

  let threadId: string | undefined;
  let turnId: string | undefined;
  let streamed = false;
  let matched = false;
  let frame = '';
  try {
    send({
      id: 1,
      method: 'initialize',
      params: {
        clientInfo: {
          name: 'orbit_spike',
          title: 'Orbit Spike',
          version: '0.0.0',
        },
      },
    });
    server.stdout.setEncoding('utf8');
    for await (const chunk of server.stdout) {
      frame += z.string().parse(chunk);
      if (frame.length > 512 * 1024)
        throw new Error('Codex JSONL buffer exceeded 512 KiB');
      const lines = frame.split('\n');
      frame = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.trim()) continue;
        const event = rpcEnvelope.parse(JSON.parse(line));
        if (event.id !== undefined && event.method) {
          send({
            id: event.id,
            error: {
              code: -32601,
              message: 'Server requests disabled for this smoke test',
            },
          });
          throw new Error('Codex requested an unexpected client operation');
        }
        if (event.error && event.id !== undefined) {
          throw new Error(
            `Codex request ${event.id}: ${diagnostic(event.error.message)}`,
          );
        }
        if (event.id === 1) {
          z.object({ userAgent: z.string() }).parse(event.result);
          send({ method: 'initialized' });
          send({
            id: 2,
            method: 'thread/start',
            params: {
              cwd,
              ephemeral: true,
              sandbox: 'read-only',
              approvalPolicy: 'never',
              modelProvider: 'openai',
              baseInstructions: 'You are a text-only integration test.',
            },
          });
          console.log('Codex: initialize response verified');
        }
        if (event.id === 2) {
          threadId = threadResponse.parse(event.result).thread.id;
          send({
            id: 3,
            method: 'turn/start',
            params: {
              threadId,
              input: [{ type: 'text', text: prompt, text_elements: [] }],
            },
          });
          console.log('Codex: ephemeral read-only thread verified');
        }
        if (event.id === 3) turnId = turnResponse.parse(event.result).turn.id;
        if (
          event.method === 'item/agentMessage/delta' ||
          event.method === 'item/completed'
        ) {
          const item = notification.parse(event.params);
          if (item.threadId !== threadId || item.turnId !== turnId) continue;
          if (event.method === 'item/agentMessage/delta') {
            streamed ||=
              z.object({ delta: z.string() }).parse(event.params).delta.length >
              0;
          } else {
            const message = agentMessage.safeParse(item.item);
            if (message.success)
              matched ||= message.data.text.trim() === marker;
          }
        }
        if (event.method === 'turn/completed') {
          const { threadId: completedThread, turn } = completion.parse(
            event.params,
          );
          if (completedThread !== threadId || turn.id !== turnId) continue;
          if (turn.status !== 'completed') {
            throw new Error(
              `Codex turn ${turn.status}: ${diagnostic(turn.error?.message ?? '')}`,
            );
          }
          if (!streamed || !matched)
            throw new Error(
              'Codex completed without the expected streamed marker',
            );
          console.log(
            'Codex: text delta, completed agent message and completed turn verified for the same thread',
          );
          return;
        }
      }
    }
    if (timedOut) throw new Error('Codex app server exceeded 60 seconds');
    throw new Error(
      `Codex app server closed before completion: ${processError ?? diagnostic(stderr)}`,
    );
  } finally {
    clearTimeout(timer);
    server.stdin.end();
    server.kill('SIGTERM');
    const kill = setTimeout(() => server.kill('SIGKILL'), 2_000);
    try {
      await closed;
    } finally {
      clearTimeout(kill);
    }
  }
}

const selected = process.argv[2] ?? 'codex';
if (selected !== 'codex' && selected !== 'claude') {
  throw new Error('Usage: bun run spike:providers [codex|claude]');
}
const probes = { codex, claude };
const cwd = await mkdtemp(join(tmpdir(), `orbit-${selected}-`));
try {
  await probes[selected](cwd);
} catch (error) {
  const message = error instanceof Error ? error.message : 'unknown error';
  console.error(`${selected} smoke failed: ${message.slice(0, 240)}`);
  process.exitCode = 1;
} finally {
  await rm(cwd, { recursive: true, force: true });
}
