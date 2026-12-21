import type { Project } from '@orbit/contracts';
import {
  type AgentMessage,
  type AgentSession,
  type AgentSettings,
  type AgentSnapshot,
  agentSettings,
  maxPrompt,
  type WorkspaceBridge,
} from '@orbit/contracts/ade';
import { Badge } from '@orbit/ui/components/ui/badge';
import { Button } from '@orbit/ui/components/ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@orbit/ui/components/ui/empty';
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '@orbit/ui/components/ui/field';
import { Input } from '@orbit/ui/components/ui/input';
import {
  NativeSelect,
  NativeSelectOption,
} from '@orbit/ui/components/ui/native-select';
import { Textarea } from '@orbit/ui/components/ui/textarea';
import {
  Archive,
  ArrowUp,
  Bot,
  Folder,
  LoaderCircle,
  Plus,
  ShieldCheck,
  Square,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ChatMessage } from './chat/chat-message';
import { ScrollToEndButton } from './chat/TimelineOverlays';
import { actionMessage, WorkspaceError } from './project-tools';

export function CodexWorkspace({
  project,
  workspace,
  openProjects,
}: {
  project: Project | undefined;
  workspace: WorkspaceBridge;
  openProjects: () => void;
}) {
  if (!project)
    return (
      <Empty className="m-5 w-auto border bg-card">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Bot />
          </EmptyMedia>
          <EmptyTitle>Choose a project for Codex</EmptyTitle>
          <EmptyDescription>
            Sessions use a project folder for their working directory.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button size="sm" onClick={openProjects}>
            Open Projects
          </Button>
        </EmptyContent>
      </Empty>
    );
  return (
    <ProjectSessions
      key={project.id}
      project={project}
      workspace={workspace}
      openProjects={openProjects}
    />
  );
}

function ProjectSessions({
  project,
  workspace,
  openProjects,
}: {
  project: Project;
  workspace: WorkspaceBridge;
  openProjects: () => void;
}) {
  const [sessions, setSessions] = useState<AgentSession[]>([]);
  const [id, setId] = useState('');
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const [installed, setInstalled] = useState<string | null>();
  const [busy, setBusy] = useState(false);
  const selected = sessions.find((session) => session.id === id);

  useEffect(() => {
    let active = true;
    void Promise.all([
      workspace.invoke('sessions.list', { projectId: project.id }),
      workspace.invoke('provider.list', {}),
    ]).then(
      ([entries, providers]) => {
        if (!active) return;
        setSessions(entries);
        setId(entries[0]?.id ?? '');
        setInstalled(
          providers.find(({ id }) => id === 'codex')?.version ?? null,
        );
        setReady(true);
      },
      (error: unknown) => {
        if (active) setError(actionMessage(error));
      },
    );
    return () => {
      active = false;
    };
  }, [project.id, workspace]);

  function update(value: AgentSession) {
    setSessions((current) =>
      current.some(({ id }) => id === value.id)
        ? current.map((item) => (item.id === value.id ? value : item))
        : [value, ...current],
    );
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b bg-card px-4 py-2">
        <Button
          variant="outline"
          size="sm"
          className="max-w-full min-w-0"
          onClick={openProjects}
        >
          <Folder data-icon="inline-start" />
          <span className="truncate">{project.name}</span>
        </Button>
        <NativeSelect
          aria-label="Codex session"
          className="max-w-full"
          size="sm"
          value={id}
          disabled={!sessions.length}
          onChange={(event) => setId(event.target.value)}
        >
          {!sessions.length && (
            <NativeSelectOption value="">No sessions</NativeSelectOption>
          )}
          {sessions.map((session) => (
            <NativeSelectOption key={session.id} value={session.id}>
              {session.title}
              {session.archived ? ' (archived)' : ''}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <form
          className="ml-auto flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (busy) return;
            setBusy(true);
            setError('');
            void workspace
              .invoke('session.create', { projectId: project.id, title })
              .then(
                (value) => {
                  update(value);
                  setId(value.id);
                  setTitle('');
                },
                (error: unknown) => setError(actionMessage(error)),
              )
              .finally(() => setBusy(false));
          }}
        >
          <Input
            aria-label="New session name"
            className="min-w-28 flex-1"
            value={title}
            disabled={busy}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={80}
            placeholder="Session name"
            required
          />
          <Button
            size="sm"
            type="submit"
            disabled={busy || !ready || !installed || !title.trim()}
          >
            <Plus data-icon="inline-start" />
            New session
          </Button>
        </form>
      </div>
      {error && (
        <div className="p-3">
          <WorkspaceError>{error}</WorkspaceError>
        </div>
      )}
      {!ready && !error && (
        <p role="status" className="px-4 py-3 text-sm text-muted-foreground">
          Loading Codex sessions…
        </p>
      )}
      {ready && !installed && (
        <div className="p-3">
          <WorkspaceError>
            Codex CLI is unavailable. Install Codex and sign in to start a
            session.
          </WorkspaceError>
        </div>
      )}
      {selected ? (
        <Conversation
          key={selected.id}
          session={selected}
          workspace={workspace}
          update={update}
          installed={Boolean(installed)}
          switching={busy}
        />
      ) : (
        ready &&
        installed && (
          <Empty className="mx-auto my-auto w-full max-w-lg">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Bot />
              </EmptyMedia>
              <EmptyTitle>No Codex sessions</EmptyTitle>
              <EmptyDescription>
                Create a named session to start working in {project.name}.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )
      )}
    </div>
  );
}

function Conversation({
  session,
  workspace,
  update,
  installed,
  switching,
}: {
  session: AgentSession;
  workspace: WorkspaceBridge;
  update(value: AgentSession): void;
  installed: boolean;
  switching: boolean;
}) {
  const id = session.id;
  const [snapshot, setSnapshot] = useState<AgentSnapshot>();
  const [history, setHistory] = useState<AgentMessage[]>([]);
  const [prompt, setPrompt] = useState('');
  const [error, setError] = useState('');
  const [pollError, setPollError] = useState('');
  const [busy, setBusy] = useState(false);
  const stream = useRef<HTMLElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const readingBottom = useRef(true);
  const [showScrollToEnd, setShowScrollToEnd] = useState(false);
  const state = snapshot?.state;
  const active =
    state === 'starting' ||
    state === 'working' ||
    state === 'awaiting approval';

  useEffect(() => {
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    let previous: AgentSnapshot | undefined;
    async function read() {
      try {
        const next = await workspace.invoke('session.read', { sessionId: id });
        if (!current) return;
        if (
          !previous ||
          previous.state !== next.state ||
          (previous.partial && !next.partial)
        ) {
          const messages = await workspace.invoke('session.history', {
            sessionId: id,
          });
          if (!current) return;
          setHistory(messages);
        }
        if (
          !previous ||
          previous.state !== next.state ||
          previous.partial !== next.partial ||
          previous.approval?.id !== next.approval?.id ||
          previous.message !== next.message
        ) {
          setSnapshot(next);
        }
        previous = next;
        setPollError('');
      } catch (error) {
        if (current) setPollError(actionMessage(error));
      } finally {
        if (current) timer = setTimeout(() => void read(), 350);
      }
    }
    void read();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [id, workspace]);

  useEffect(() => {
    const element = stream.current;
    const content = transcript.current;
    if (!element || !content) return;
    const observer = new ResizeObserver(() => {
      if (readingBottom.current) element.scrollTop = element.scrollHeight;
      else {
        const nearEnd =
          element.scrollHeight - element.clientHeight - element.scrollTop < 48;
        readingBottom.current = nearEnd;
        setShowScrollToEnd(!nearEnd);
      }
    });
    observer.observe(element);
    observer.observe(content);
    return () => observer.disconnect();
  }, []);

  async function perform(action: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (error) {
      setError(actionMessage(error));
    } finally {
      setBusy(false);
    }
  }

  const pending = snapshot?.approval;
  const canSend = Boolean(
    !switching && !busy && !active && installed && snapshot && prompt.trim(),
  );
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2 text-sm">
        <h2 className="font-medium">{session.title}</h2>
        <Badge variant="secondary">
          {session.archived ? 'archived' : (state ?? 'loading')}
        </Badge>
        <div className="ml-auto flex flex-wrap gap-1">
          {active && (
            <Button
              variant="outline"
              size="sm"
              disabled={busy || state === 'starting'}
              onClick={() =>
                void perform(() =>
                  workspace.invoke('session.interrupt', { sessionId: id }),
                )
              }
            >
              <Square data-icon="inline-start" />
              Interrupt
            </Button>
          )}
          {!session.archived && state !== 'idle' && state !== 'stopped' && (
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() =>
                void perform(() =>
                  workspace.invoke('session.stop', { sessionId: id }),
                )
              }
            >
              Stop
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() =>
              void perform(async () => {
                update(
                  await workspace.invoke('session.archive', {
                    sessionId: id,
                    archived: !session.archived,
                  }),
                );
              })
            }
          >
            <Archive data-icon="inline-start" />
            {session.archived ? 'Restore' : 'Archive'}
          </Button>
        </div>
      </div>
      <div className="relative flex min-h-0 flex-1 flex-col">
        <section
          aria-label="Conversation"
          ref={stream}
          onScroll={(event) => {
            const element = event.currentTarget;
            const nearEnd =
              element.scrollHeight - element.clientHeight - element.scrollTop <
              48;
            readingBottom.current = nearEnd;
            setShowScrollToEnd(!nearEnd);
          }}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 sm:px-7"
        >
          <div
            ref={transcript}
            className="mx-auto flex min-h-full max-w-3xl flex-col gap-6 py-5 pb-8"
          >
            {snapshot && !history.length && !active && (
              <Empty className="my-auto w-full py-8">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <Bot />
                  </EmptyMedia>
                  <EmptyTitle>
                    {session.archived ? 'No messages' : 'Start a conversation'}
                  </EmptyTitle>
                  {!session.archived && (
                    <EmptyDescription>
                      Ask Codex about your project or describe a change.
                    </EmptyDescription>
                  )}
                </EmptyHeader>
              </Empty>
            )}
            {history.map((message) => (
              <ChatMessage
                key={message.id}
                role={message.role}
                text={message.text}
              />
            ))}
            {snapshot?.partial && (
              <ChatMessage role="assistant" text={snapshot.partial} streaming />
            )}
            {active && !snapshot?.partial && !pending && (
              <div
                role="status"
                className="flex items-center gap-2 text-xs text-muted-foreground"
              >
                <LoaderCircle className="size-3.5 motion-safe:animate-spin" />
                {state === 'starting' ? 'Starting Codex…' : 'Codex is working…'}
              </div>
            )}
          </div>
        </section>
        {showScrollToEnd && (
          <ScrollToEndButton
            onScrollToEnd={() => {
              readingBottom.current = true;
              setShowScrollToEnd(false);
              const element = stream.current;
              if (element) element.scrollTop = element.scrollHeight;
            }}
          />
        )}
      </div>
      <div className="mx-auto flex w-full max-w-[52rem] flex-col gap-2 px-4 pb-3 sm:px-8">
        {(error || pollError || snapshot?.message) && (
          <WorkspaceError>
            {error || pollError || snapshot?.message || ''}
          </WorkspaceError>
        )}
        {pending && (
          <section
            aria-label="Codex approval request"
            className="rounded-xl border bg-muted p-3"
          >
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <ShieldCheck className="size-4" />
              Review this command
            </h2>
            <pre className="my-2 max-h-36 overflow-auto font-mono text-xs wrap-anywhere whitespace-pre-wrap">
              {pending.text}
            </pre>
            <div className="flex gap-2">
              <Button
                size="sm"
                disabled={busy}
                onClick={() =>
                  void perform(() =>
                    workspace.invoke('session.approve', {
                      sessionId: id,
                      approvalId: pending.id,
                      decision: 'accept',
                    }),
                  )
                }
              >
                Approve once
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void perform(() =>
                    workspace.invoke('session.approve', {
                      sessionId: id,
                      approvalId: pending.id,
                      decision: 'decline',
                    }),
                  )
                }
              >
                Decline
              </Button>
            </div>
          </section>
        )}
        {!session.archived && (
          <form
            className="overflow-hidden rounded-xl border bg-card shadow-sm focus-within:border-ring/60"
            onSubmit={(event) => {
              event.preventDefault();
              if (!canSend) return;
              void perform(async () => {
                await workspace.invoke('session.send', {
                  sessionId: id,
                  prompt,
                });
                setPrompt((draft) => (draft === prompt ? '' : draft));
              });
            }}
          >
            <Field>
              <FieldLabel htmlFor="codex-prompt" className="sr-only">
                Message Codex
              </FieldLabel>
              <Textarea
                id="codex-prompt"
                maxLength={maxPrompt}
                disabled={switching}
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                onKeyDown={(event) => {
                  if (
                    event.key !== 'Enter' ||
                    event.shiftKey ||
                    event.altKey ||
                    event.nativeEvent.isComposing ||
                    event.keyCode === 229
                  )
                    return;
                  event.preventDefault();
                  if (canSend) event.currentTarget.form?.requestSubmit();
                }}
                placeholder="Message Codex"
                className="max-h-36 min-h-12 resize-none rounded-none border-0 px-3.5 pt-3 shadow-none focus-visible:ring-0 dark:bg-transparent"
              />
            </Field>
            <div className="flex min-w-0 items-center gap-2 px-2.5 pb-2">
              <span className="min-w-0 truncate pl-1 text-xs text-muted-foreground">
                {session.settings.model || 'Account default'} ·{' '}
                {session.settings.mode}
              </span>
              <Button
                className="ml-auto"
                size="icon-sm"
                type="submit"
                aria-label="Send"
                disabled={!canSend}
              >
                <ArrowUp />
              </Button>
            </div>
          </form>
        )}
      </div>
    </>
  );
}

export function ProvidersSettings({
  workspace,
}: {
  workspace: WorkspaceBridge;
}) {
  const [settings, setSettings] = useState<AgentSettings>();
  const [version, setVersion] = useState<string>();
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void Promise.all([
      workspace.invoke('provider.settings.read', {}),
      workspace.invoke('provider.list', {}),
    ]).then(
      ([value, providers]) => {
        if (!active) return;
        setSettings(value);
        setVersion(
          providers.find(({ id }) => id === 'codex')?.version ??
            'Codex CLI unavailable',
        );
      },
      (error: unknown) => {
        if (active) setError(actionMessage(error));
      },
    );
    return () => {
      active = false;
    };
  }, [workspace]);
  return (
    <div className="mx-auto w-full max-w-[46rem] px-5 py-8 md:px-10">
      {error && <WorkspaceError>{error}</WorkspaceError>}
      <p className="mb-3 text-sm text-muted-foreground">
        {version ?? 'Checking Codex CLI…'}
      </p>
      {settings && (
        <form
          className="rounded-xl border bg-card p-4"
          onSubmit={(event) => {
            event.preventDefault();
            setBusy(true);
            setSaved(false);
            setError('');
            void workspace
              .invoke('provider.settings.write', settings)
              .then(
                (value) => {
                  setSettings(value);
                  setSaved(true);
                },
                (error: unknown) => setError(actionMessage(error)),
              )
              .finally(() => setBusy(false));
          }}
        >
          <FieldGroup className="gap-4">
            <Field>
              <FieldLabel htmlFor="codex-model">Model ID</FieldLabel>
              <Input
                id="codex-model"
                value={settings.model}
                maxLength={80}
                pattern="[a-zA-Z0-9._-]*"
                placeholder="Account default"
                onChange={(event) =>
                  setSettings({ ...settings, model: event.target.value })
                }
              />
              <FieldDescription>
                Leave blank to use the Codex account default for new sessions.
              </FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="codex-mode">Execution mode</FieldLabel>
              <NativeSelect
                id="codex-mode"
                value={settings.mode}
                onChange={(event) =>
                  setSettings({
                    ...settings,
                    mode: agentSettings.shape.mode.parse(event.target.value),
                  })
                }
              >
                <NativeSelectOption value="read-only">
                  Read only
                </NativeSelectOption>
                <NativeSelectOption value="workspace-write">
                  Workspace write
                </NativeSelectOption>
              </NativeSelect>
              <FieldDescription>
                Applies when creating a session. Commands that require approval
                are presented individually.
              </FieldDescription>
            </Field>
          </FieldGroup>
          <div className="mt-4 flex items-center gap-3">
            <Button size="sm" type="submit" disabled={busy}>
              Save provider settings
            </Button>
            {saved && (
              <span role="status" className="text-xs text-success">
                Settings saved
              </span>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
