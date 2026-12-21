import { z } from 'zod';
import { failure, project, projectId } from './foundation';

export const workspaceChannel = 'orbit:workspace';
export const maxPrompt = 16_384;
export const maxReply = 48_000;
export const terminalId = z.union([z.literal('default'), z.uuid()]);
const path = z.string().min(1).max(4_096);
export const worktreeName = z
  .string()
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$/);
const model = z.string().regex(/^[a-zA-Z0-9._-]{0,80}$/);
const mode = z.enum(['read-only', 'workspace-write']);
export const agentSettings = z.strictObject({ model, mode });
export type AgentSettings = z.infer<typeof agentSettings>;
export const terminalSummary = z.strictObject({
  id: terminalId,
  name: z.string().max(256),
  projectId: projectId.nullable(),
  running: z.boolean(),
});
export type TerminalSummary = z.infer<typeof terminalSummary>;

export const terminalHistoryEntry = z.strictObject({
  id: z.uuid(),
  name: z.string().max(256),
  projectId: projectId.nullable(),
  startedAt: z.number().int().nonnegative(),
  endedAt: z.number().int().nonnegative().nullable(),
});
export const terminalHistory = terminalHistoryEntry.extend({
  text: z.string().max(65_536),
  truncated: z.boolean(),
});
export type TerminalHistoryEntry = z.infer<typeof terminalHistoryEntry>;
export type TerminalHistory = z.infer<typeof terminalHistory>;

export const providerInfo = z.strictObject({
  id: z.enum(['codex', 'generic-cli']),
  version: z.string().max(160).nullable(),
  available: z.boolean(),
  capabilities: z.strictObject({
    structuredChat: z.boolean(),
    resume: z.boolean(),
    commandApproval: z.boolean(),
    modelSelection: z.boolean(),
    terminal: z.boolean(),
  }),
});
export type ProviderInfo = z.infer<typeof providerInfo>;

const changedFile = z.strictObject({ path, status: z.string().length(2) });
const worktree = z.strictObject({
  path,
  branch: z.string().max(1_024).nullable(),
});
const repository = z.strictObject({
  root: path,
  branch: z.string().max(1_024).nullable(),
  files: z.array(changedFile).max(200),
  truncated: z.boolean(),
  worktrees: z.array(worktree).max(100),
});
export type Repository = z.infer<typeof repository>;
const diff = z.strictObject({
  text: z.string().max(128_000),
  truncated: z.boolean(),
});
const notes = z.strictObject({
  notes: z.string().max(4_000),
  next: z.string().max(500),
});
export type Notes = z.infer<typeof notes>;

export const agentSession = z.strictObject({
  id: z.uuid(),
  projectId,
  title: z.string().min(1).max(80),
  settings: agentSettings,
  archived: z.boolean(),
  updatedAt: z.number().int().nonnegative(),
});
export type AgentSession = z.infer<typeof agentSession>;
export const agentMessage = z.strictObject({
  id: z.number().int().positive(),
  role: z.enum(['user', 'assistant']),
  text: z.string().max(maxReply),
});
export type AgentMessage = z.infer<typeof agentMessage>;
export const approval = z.strictObject({
  id: z.uuid(),
  kind: z.enum(['command', 'file']),
  text: z.string().max(4_000),
});
export type Approval = z.infer<typeof approval>;
const runState = z.enum([
  'idle',
  'starting',
  'working',
  'awaiting approval',
  'completed',
  'interrupted',
  'failed',
  'stopped',
]);
export const agentSnapshot = z.strictObject({
  state: runState,
  partial: z.string().max(maxReply),
  approval: approval.nullable(),
  message: z.string().max(160).nullable(),
});
export type AgentSnapshot = z.infer<typeof agentSnapshot>;

const withProject = { projectId };
const withSession = { sessionId: z.uuid() };
const noInput = z.strictObject({});
export const workspaceDefinitions = {
  'projects.list': [noInput, z.array(project).max(32)],
  'project.get': [z.strictObject(withProject), project],
  'project.repository': [z.strictObject(withProject), repository.nullable()],
  'project.diff': [
    z.strictObject({ ...withProject, path, staged: z.boolean() }),
    diff,
  ],
  'project.worktree': [
    z.strictObject({ ...withProject, name: worktreeName }),
    project,
  ],
  'project.notes.read': [z.strictObject(withProject), notes],
  'project.notes.write': [
    z.strictObject({ ...withProject, value: notes }),
    notes,
  ],
  'terminal.list': [noInput, z.array(terminalSummary).max(5)],
  'terminal.create': [
    z.strictObject({
      projectId: projectId.nullable(),
      executable: z
        .string()
        .max(4_096)
        .regex(/^[^\0\r\n]*$/),
      args: z
        .array(
          z
            .string()
            .max(1_024)
            .regex(/^[^\0\r\n]*$/),
        )
        .max(32),
    }),
    terminalSummary,
  ],
  'terminal.close': [z.strictObject({ id: z.uuid() }), z.null()],
  'terminal.history': [noInput, z.array(terminalHistoryEntry).max(50)],
  'terminal.history.read': [z.strictObject({ id: z.uuid() }), terminalHistory],
  'provider.list': [noInput, z.array(providerInfo).max(2)],
  'provider.settings.read': [noInput, agentSettings],
  'provider.settings.write': [agentSettings, agentSettings],
  'sessions.list': [
    z.strictObject(withProject),
    z.array(agentSession).max(100),
  ],
  'session.create': [
    z.strictObject({ ...withProject, title: z.string().trim().min(1).max(80) }),
    agentSession,
  ],
  'session.history': [
    z.strictObject(withSession),
    z.array(agentMessage).max(100),
  ],
  'session.read': [z.strictObject(withSession), agentSnapshot],
  'session.send': [
    z.strictObject({
      ...withSession,
      prompt: z.string().trim().min(1).max(maxPrompt),
    }),
    z.null(),
  ],
  'session.interrupt': [z.strictObject(withSession), z.null()],
  'session.stop': [z.strictObject(withSession), z.null()],
  'session.archive': [
    z.strictObject({ ...withSession, archived: z.boolean() }),
    agentSession,
  ],
  'session.approve': [
    z.strictObject({
      ...withSession,
      approvalId: z.uuid(),
      decision: z.enum(['accept', 'decline']),
    }),
    z.null(),
  ],
} as const;

export type WorkspaceOperation = keyof typeof workspaceDefinitions;
export type WorkspaceInput<K extends WorkspaceOperation> = z.input<
  (typeof workspaceDefinitions)[K][0]
>;
export type WorkspaceOutput<K extends WorkspaceOperation> = z.output<
  (typeof workspaceDefinitions)[K][1]
>;

const operation = z.enum(
  Object.keys(workspaceDefinitions) as [
    WorkspaceOperation,
    ...WorkspaceOperation[],
  ],
);
export const workspaceRequest = z.strictObject({
  operation,
  input: z.unknown(),
});
export const runtimeWorkspaceRequest = z.strictObject({
  type: z.literal('workspace'),
  id: z.number().int().positive(),
  request: z.union([
    workspaceRequest,
    z.strictObject({
      operation: z.literal('project.register'),
      input: z.strictObject({ path }),
    }),
  ]),
});

export const workspaceReply = z.discriminatedUnion('ok', [
  z.strictObject({ ok: z.literal(true), value: z.unknown() }),
  failure,
]);
export type WorkspaceReply = z.infer<typeof workspaceReply>;
export const runtimeWorkspaceReply = z.strictObject({
  type: z.literal('workspace'),
  id: z.number().int().positive(),
  reply: workspaceReply,
});

export interface WorkspaceBridge {
  invoke<K extends WorkspaceOperation>(
    operation: K,
    input: WorkspaceInput<K>,
  ): Promise<WorkspaceOutput<K>>;
}
