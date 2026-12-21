import type { Project } from '@orbit/contracts';
import type { TerminalSummary } from '@orbit/contracts/ade';
import { Alert, AlertDescription } from '@orbit/ui/components/ui/alert';
import { Button } from '@orbit/ui/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@orbit/ui/components/ui/dialog';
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
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from '@orbit/ui/components/ui/resizable';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@orbit/ui/components/ui/tabs';
import { Textarea } from '@orbit/ui/components/ui/textarea';
import { Columns2, Plus, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { LocalTerminal } from './local-terminal';
import { TerminalHistoryDialog } from './terminal-history';

const workspace = window.orbitWorkspace;

export function TerminalTabs({
  visible,
  project,
  projects,
}: {
  visible: boolean;
  project: Project | undefined;
  projects: Project[];
}) {
  const [terminals, setTerminals] = useState<TerminalSummary[]>([]);
  const [active, setActive] = useState('default');
  const [split, setSplit] = useState('');
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState('');
  const [executable, setExecutable] = useState('');
  const [args, setArgs] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void workspace.invoke('terminal.list', {}).then(
      (items) => {
        if (active) setTerminals(items);
      },
      () => {
        if (active) setError('Could not list local terminals.');
      },
    );
    return () => {
      active = false;
    };
  }, []);

  function select(id: string) {
    if (id === split) setSplit(active);
    setActive(id);
  }

  async function create() {
    setBusy(true);
    setError('');
    try {
      const result = await workspace.invoke('terminal.create', {
        projectId: scope || null,
        executable: executable.trim(),
        args: args ? args.split('\n') : [],
      });
      setTerminals((items) => [...items, result]);
      setActive(result.id);
      setOpen(false);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message.replace(/^Error: /, '')
          : 'Could not start the terminal.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function close() {
    setBusy(true);
    setError('');
    try {
      await workspace.invoke('terminal.close', { id: active });
      setTerminals((items) => items.filter(({ id }) => id !== active));
      setActive(split || 'default');
      setSplit('');
    } catch {
      setError('Could not close the terminal.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Tabs
      className="min-h-0 min-w-0 flex-1 gap-0"
      value={active}
      onValueChange={select}
    >
      <div className="flex flex-wrap items-center gap-1 border-b bg-card px-3 py-1">
        <TabsList
          aria-label="Terminal tabs"
          variant="line"
          className="h-auto flex-wrap justify-start"
        >
          {terminals.map((terminal) => (
            <TabsTrigger
              key={terminal.id}
              value={terminal.id}
              className="max-w-44"
            >
              <span className="truncate">
                {terminal.id === 'default'
                  ? 'Local shell'
                  : `${terminal.name} · ${projects.find(({ id }) => id === terminal.projectId)?.name ?? 'Local'}`}
              </span>
            </TabsTrigger>
          ))}
        </TabsList>
        <div className="ml-auto flex items-center gap-1">
          {split && (
            <NativeSelect
              aria-label="Second terminal"
              size="sm"
              value={split}
              onChange={(event) => setSplit(event.target.value)}
            >
              {terminals
                .filter(({ id }) => id !== active)
                .map((terminal) => (
                  <NativeSelectOption key={terminal.id} value={terminal.id}>
                    {terminal.id === 'default' ? 'Local shell' : terminal.name}
                  </NativeSelectOption>
                ))}
            </NativeSelect>
          )}
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={split ? 'Close split' : 'Split terminals'}
            disabled={terminals.length < 2}
            onClick={() =>
              setSplit(
                split
                  ? ''
                  : (terminals.find(({ id }) => id !== active)?.id ?? ''),
              )
            }
          >
            <Columns2 aria-hidden="true" />
          </Button>
          {active !== 'default' && (
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="Close terminal"
              disabled={busy}
              onClick={() => void close()}
            >
              <X aria-hidden="true" />
            </Button>
          )}
          <TerminalHistoryDialog />
          <Dialog
            open={open}
            onOpenChange={(value) => {
              setOpen(value);
              if (value) {
                setScope(project?.id ?? '');
                setExecutable('');
                setArgs('');
                setError('');
              }
            }}
          >
            <DialogTrigger asChild>
              <Button variant="outline" size="sm">
                <Plus data-icon="inline-start" />
                New terminal
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>New terminal</DialogTitle>
                <DialogDescription>
                  Local commands run with your OS account permissions.
                </DialogDescription>
              </DialogHeader>
              {error && (
                <Alert variant="destructive">
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void create();
                }}
              >
                <FieldGroup className="gap-3">
                  <Field>
                    <FieldLabel htmlFor="terminal-project">
                      Working folder
                    </FieldLabel>
                    <NativeSelect
                      id="terminal-project"
                      value={scope}
                      onChange={(event) => setScope(event.target.value)}
                    >
                      <NativeSelectOption value="">
                        Local workspace
                      </NativeSelectOption>
                      {projects.map((item) => (
                        <NativeSelectOption value={item.id} key={item.id}>
                          {item.name}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="terminal-program">
                      Executable
                    </FieldLabel>
                    <Input
                      id="terminal-program"
                      value={executable}
                      maxLength={4_096}
                      placeholder="Default shell"
                      onChange={(event) => setExecutable(event.target.value)}
                    />
                    <FieldDescription>
                      Optional executable name or absolute path.
                    </FieldDescription>
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="terminal-args">Arguments</FieldLabel>
                    <Textarea
                      id="terminal-args"
                      value={args}
                      maxLength={32_768}
                      onChange={(event) => setArgs(event.target.value)}
                    />
                    <FieldDescription>
                      Enter one argument per line.
                    </FieldDescription>
                  </Field>
                </FieldGroup>
                <Button
                  type="submit"
                  size="sm"
                  className="mt-4"
                  disabled={busy}
                >
                  Start terminal
                </Button>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </div>
      {error && !open && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <TabsContent value={active} className="flex min-h-0 flex-1">
        {split ? (
          <ResizablePanelGroup orientation="horizontal">
            <ResizablePanel defaultSize="50%" minSize="25%" className="flex">
              <LocalTerminal key={active} id={active} visible={visible} />
            </ResizablePanel>
            <ResizableHandle aria-label="Resize terminal split" withHandle />
            <ResizablePanel defaultSize="50%" minSize="25%" className="flex">
              <LocalTerminal
                key={split}
                id={split}
                visible={visible}
                autoFocus={false}
              />
            </ResizablePanel>
          </ResizablePanelGroup>
        ) : (
          <LocalTerminal key={active} id={active} visible={visible} />
        )}
      </TabsContent>
    </Tabs>
  );
}
