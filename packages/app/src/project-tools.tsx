import type { Project } from '@orbit/contracts';
import {
  type Notes,
  type Repository,
  type WorkspaceBridge,
  worktreeName,
} from '@orbit/contracts/ade';
import { Alert, AlertDescription } from '@orbit/ui/components/ui/alert';
import { Badge } from '@orbit/ui/components/ui/badge';
import { Button } from '@orbit/ui/components/ui/button';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@orbit/ui/components/ui/collapsible';
import { Field, FieldGroup, FieldLabel } from '@orbit/ui/components/ui/field';
import { Input } from '@orbit/ui/components/ui/input';
import { Separator } from '@orbit/ui/components/ui/separator';
import { Textarea } from '@orbit/ui/components/ui/textarea';
import { ChevronDown, GitBranch, GitFork, RefreshCw } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';

export function WorkspaceError({ children }: { children: string }) {
  return (
    <Alert variant="destructive">
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );
}

export function actionMessage(error: unknown) {
  if (!(error instanceof Error)) return 'Orbit could not complete the action.';
  // Electron wraps errors from the preload invocation.
  return error.message.replace(/^Error: /, '').slice(0, 180);
}

export function ProjectTools({
  project,
  workspace,
  onAdded,
}: {
  project: Project;
  workspace: WorkspaceBridge;
  onAdded: (project: Project) => void;
}) {
  const id = project.id;
  const [repo, setRepo] = useState<Repository | null>();
  const [notes, setNotes] = useState<Notes>();
  const [diff, setDiff] = useState<{
    path: string;
    text: string;
    truncated: boolean;
  }>();
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');

  useEffect(() => {
    let active = true;
    void Promise.allSettled([
      workspace.invoke('project.repository', { projectId: id }),
      workspace.invoke('project.notes.read', { projectId: id }),
    ]).then(([repository, context]) => {
      if (!active) return;
      if (repository.status === 'fulfilled') setRepo(repository.value);
      else {
        setRepo(null);
        setError(actionMessage(repository.reason));
      }
      if (context.status === 'fulfilled') setNotes(context.value);
      else setError(actionMessage(context.reason));
    });
    return () => {
      active = false;
    };
  }, [id, workspace]);

  async function action(work: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (error) {
      setError(actionMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 flex w-full min-w-0 flex-col gap-4">
      {error && <WorkspaceError>{error}</WorkspaceError>}
      <Separator />
      <Collapsible defaultOpen className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CollapsibleTrigger asChild>
            <Button variant="ghost" size="sm">
              <GitBranch data-icon="inline-start" />
              Source control
              <ChevronDown data-icon="inline-end" />
            </Button>
          </CollapsibleTrigger>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() =>
              void action(async () => {
                setDiff(undefined);
                setRepo(
                  await workspace.invoke('project.repository', {
                    projectId: id,
                  }),
                );
              })
            }
          >
            <RefreshCw data-icon="inline-start" />
            Refresh Git
          </Button>
        </div>
        <CollapsibleContent className="flex min-w-0 flex-col gap-3">
          {repo === undefined ? (
            <p role="status" className="text-sm text-muted-foreground">
              Reading Git status…
            </p>
          ) : !repo ? (
            <p className="text-sm text-muted-foreground">
              No Git repository in this folder.
            </p>
          ) : repo.root !== project.path ? (
            <p className="text-sm text-muted-foreground">
              Open the repository root to inspect changes.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Badge variant="secondary">
                  {repo.branch ?? 'Detached HEAD'}
                </Badge>
                <span className="text-muted-foreground">
                  {repo.files.length}
                  {repo.truncated ? '+' : ''} changed{' '}
                  {repo.files.length === 1 ? 'file' : 'files'}
                </span>
              </div>
              <ul
                aria-label="Changed files"
                className="max-h-48 divide-y overflow-auto rounded-md border"
              >
                {repo.files.map(({ path, status }) => (
                  <li key={path} className="flex items-center gap-1 px-2 py-1">
                    <Badge
                      variant="outline"
                      className="font-mono whitespace-pre"
                    >
                      {status}
                    </Badge>
                    <span
                      className="min-w-0 flex-1 truncate font-mono text-xs"
                      title={path}
                    >
                      {path}
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      aria-label={`Diff ${path}`}
                      onClick={() =>
                        void action(async () => {
                          const staged = status !== '??' && status[1] === ' ';
                          setDiff({
                            path,
                            ...(await workspace.invoke('project.diff', {
                              projectId: id,
                              path,
                              staged,
                            })),
                          });
                        })
                      }
                    >
                      Diff
                    </Button>
                    {status !== '??' &&
                      status[0] !== ' ' &&
                      status[1] !== ' ' && (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busy}
                          onClick={() =>
                            void action(async () => {
                              setDiff({
                                path,
                                ...(await workspace.invoke('project.diff', {
                                  projectId: id,
                                  path,
                                  staged: true,
                                })),
                              });
                            })
                          }
                        >
                          Staged
                        </Button>
                      )}
                  </li>
                ))}
              </ul>
              {diff && (
                <div className="min-w-0 rounded-md border bg-card">
                  <p className="truncate border-b px-3 py-2 text-xs font-medium">
                    {diff.path}
                  </p>
                  <section
                    aria-label="Git diff"
                    className="max-h-64 overflow-auto"
                  >
                    <pre className="p-3 font-mono text-xs">
                      {diff.text || 'No patch for this selection.'}
                    </pre>
                  </section>
                  {diff.truncated && (
                    <p className="px-3 pb-2 text-xs text-muted-foreground">
                      Diff truncated at the local size limit.
                    </p>
                  )}
                </div>
              )}
              <Collapsible className="rounded-md border bg-card p-2">
                <CollapsibleTrigger asChild>
                  <Button variant="ghost" size="sm">
                    <GitFork data-icon="inline-start" />
                    Worktrees ({repo.worktrees.length})
                    <ChevronDown data-icon="inline-end" />
                  </Button>
                </CollapsibleTrigger>
                <CollapsibleContent className="flex flex-col gap-3 px-2 pb-2">
                  <ul className="max-h-32 divide-y overflow-auto">
                    {repo.worktrees.map((tree) => (
                      <li key={tree.path} className="py-1 text-xs">
                        <span className="block font-medium">
                          {tree.branch ?? 'Detached HEAD'}
                        </span>
                        <span className="font-mono break-all text-muted-foreground">
                          {tree.path}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <form
                    className="flex flex-wrap items-end gap-2"
                    onSubmit={(event: FormEvent) => {
                      event.preventDefault();
                      const value = worktreeName.safeParse(name);
                      if (!value.success) {
                        setError(
                          'Use letters, numbers, hyphens or underscores in a worktree name.',
                        );
                        return;
                      }
                      void action(async () => {
                        const created = await workspace.invoke(
                          'project.worktree',
                          { projectId: id, name: value.data },
                        );
                        onAdded(created);
                      });
                    }}
                  >
                    <Field className="min-w-32 flex-1">
                      <FieldLabel htmlFor="worktree-name">
                        Worktree name
                      </FieldLabel>
                      <Input
                        id="worktree-name"
                        value={name}
                        maxLength={48}
                        required
                        onChange={(event) => setName(event.target.value)}
                      />
                    </Field>
                    <Button size="sm" type="submit" disabled={busy}>
                      Create worktree
                    </Button>
                  </form>
                </CollapsibleContent>
              </Collapsible>
            </>
          )}
        </CollapsibleContent>
      </Collapsible>
      <Separator />
      <Collapsible defaultOpen className="flex flex-col gap-2">
        <CollapsibleTrigger asChild>
          <Button variant="ghost" size="sm">
            Project notes
            <ChevronDown data-icon="inline-end" />
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          {notes && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void action(async () => {
                  setNotes(
                    await workspace.invoke('project.notes.write', {
                      projectId: id,
                      value: notes,
                    }),
                  );
                  setSaved(true);
                });
              }}
            >
              <FieldGroup className="gap-3">
                <Field>
                  <FieldLabel htmlFor="project-notes">Notes</FieldLabel>
                  <Textarea
                    id="project-notes"
                    maxLength={4_000}
                    value={notes.notes}
                    onChange={(event) => {
                      setNotes({ ...notes, notes: event.target.value });
                      setSaved(false);
                    }}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="project-next">Next action</FieldLabel>
                  <Input
                    id="project-next"
                    maxLength={500}
                    value={notes.next}
                    onChange={(event) => {
                      setNotes({ ...notes, next: event.target.value });
                      setSaved(false);
                    }}
                  />
                </Field>
              </FieldGroup>
              <div className="mt-3 flex items-center gap-3">
                <Button size="sm" type="submit" disabled={busy}>
                  Save notes
                </Button>
                {saved && (
                  <span role="status" className="text-xs text-success">
                    Notes saved
                  </span>
                )}
              </div>
            </form>
          )}
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}
