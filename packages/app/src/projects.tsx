import type { Project } from '@orbit/contracts';
import type { WorkspaceBridge } from '@orbit/contracts/ade';
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from '@orbit/ui/components/ui/alert';
import { Button } from '@orbit/ui/components/ui/button';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from '@orbit/ui/components/ui/context-menu';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@orbit/ui/components/ui/empty';
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from '@orbit/ui/components/ui/resizable';
import { cn } from '@orbit/ui/lib/utils';
import {
  CircleAlert,
  ExternalLink,
  Folder,
  FolderOpen,
  FolderPlus,
  Layers,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { actionMessage, ProjectTools } from './project-tools';

export interface ProjectAdapter {
  chooseProject(): Promise<Project | null>;
  revealProject(id: string): Promise<void>;
}

export function useProjects(
  adapter: ProjectAdapter | undefined,
  workspace: WorkspaceBridge | undefined,
) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [selected, setSelected] = useState<Project>();
  const [error, setError] = useState('');
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    if (!workspace) return;
    let active = true;
    void workspace.invoke('projects.list', {}).then(
      (entries) => {
        if (!active) return;
        setProjects((current) => [
          ...entries,
          ...current.filter(
            (entry) => !entries.some(({ id }) => id === entry.id),
          ),
        ]);
        setSelected((current) => current ?? entries[0]);
      },
      (error: unknown) => {
        if (active) setError(actionMessage(error));
      },
    );
    return () => {
      active = false;
    };
  }, [workspace]);

  function add(project: Project) {
    setProjects((current) =>
      current.some(({ id }) => id === project.id)
        ? current
        : [...current, project],
    );
    select(project);
  }

  function select(project: Project) {
    setSelected(project);
    setError('');
  }
  async function choose() {
    if (!adapter || opening) return;
    setOpening(true);
    setError('');
    try {
      const folder = await adapter.chooseProject();
      if (!folder) return;
      add(folder);
    } catch {
      setError(
        'Could not open the project folder. Check that it is accessible and try again.',
      );
    } finally {
      setOpening(false);
    }
  }

  async function reveal(folder: Project) {
    setError('');
    try {
      await adapter?.revealProject(folder.id);
    } catch {
      setError(
        'This folder cannot be shown. Open it again from its current location.',
      );
    }
  }

  return { projects, selected, error, opening, select, choose, reveal, add };
}

export function Projects({
  state,
  desktop,
  compact,
  workspace,
}: {
  state: ReturnType<typeof useProjects>;
  desktop: boolean;
  compact: boolean;
  workspace?: WorkspaceBridge;
}) {
  const { selected, projects, error, opening, select, choose, reveal } = state;
  const openButton = (
    <Button onClick={() => void choose()} disabled={opening} size="sm">
      <FolderPlus data-icon="inline-start" />
      {opening ? 'Opening…' : 'Open folder'}
    </Button>
  );

  if (!selected) {
    return (
      <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col justify-center px-5 py-8 md:px-10">
        {error && <ProjectError message={error} />}
        <Empty className="rounded-xl border bg-card py-12">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              {desktop ? <FolderOpen /> : <Layers />}
            </EmptyMedia>
            <EmptyTitle>
              {desktop ? 'Open a project folder' : 'No workspace connected'}
            </EmptyTitle>
            <EmptyDescription>
              {desktop
                ? 'Choose a local folder to add it to your project list.'
                : 'Local folders and terminals are available in Orbit Desktop.'}
            </EmptyDescription>
          </EmptyHeader>
          {desktop && <EmptyContent>{openButton}</EmptyContent>}
        </Empty>
      </div>
    );
  }

  const list = (
    <section
      aria-label="Open folders"
      className="min-w-0 overflow-auto p-4 md:p-5"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Open folders</h2>
        {openButton}
      </div>
      <ul className="divide-y rounded-lg border bg-card">
        {projects.map((folder) => (
          <li key={folder.id} className="min-w-0 p-1">
            <ContextMenu>
              <ContextMenuTrigger asChild>
                <Button
                  variant="ghost"
                  aria-current={selected.id === folder.id ? 'true' : undefined}
                  className={cn(
                    'w-full min-w-0 justify-start',
                    selected.id === folder.id &&
                      'bg-accent text-accent-foreground',
                  )}
                  onClick={() => select(folder)}
                >
                  <Folder data-icon="inline-start" />
                  <span className="truncate">{folder.name}</span>
                </Button>
              </ContextMenuTrigger>
              <ContextMenuContent>
                <ContextMenuItem onSelect={() => select(folder)}>
                  View project
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => void reveal(folder)}>
                  Show in file manager
                </ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>
          </li>
        ))}
      </ul>
    </section>
  );

  const details = (
    <section
      aria-label="Project details"
      className="flex h-full min-w-0 flex-col items-start gap-2 overflow-auto p-4 md:p-5"
    >
      <FolderOpen
        className="mb-1 size-5 text-accent-foreground"
        aria-hidden="true"
      />
      <h2 className="max-w-full text-lg font-semibold break-words">
        {selected.name}
      </h2>
      <p className="max-w-full font-mono text-xs text-muted-foreground break-all">
        {selected.path}
      </p>
      <Button
        variant="outline"
        size="sm"
        className="mt-3"
        onClick={() => void reveal(selected)}
      >
        <ExternalLink data-icon="inline-start" />
        Show in file manager
      </Button>
      {workspace && (
        <ProjectTools
          key={selected.id}
          project={selected}
          workspace={workspace}
          onAdded={state.add}
        />
      )}
    </section>
  );

  return (
    <div className="flex min-h-full flex-col">
      {error && (
        <div className="px-4 pt-4">
          <ProjectError message={error} />
        </div>
      )}
      {compact ? (
        <div className="divide-y">
          {list}
          {details}
        </div>
      ) : (
        <ResizablePanelGroup
          orientation="horizontal"
          className="min-h-full flex-1"
        >
          <ResizablePanel id="project-folders" defaultSize="42%" minSize="27%">
            {list}
          </ResizablePanel>
          <ResizableHandle aria-label="Resize project panels" withHandle />
          <ResizablePanel id="project-details" defaultSize="58%" minSize="30%">
            {details}
          </ResizablePanel>
        </ResizablePanelGroup>
      )}
    </div>
  );
}

function ProjectError({ message }: { message: string }) {
  return (
    <Alert variant="destructive" className="mb-4">
      <CircleAlert aria-hidden="true" />
      <AlertTitle>Folder unavailable</AlertTitle>
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}
