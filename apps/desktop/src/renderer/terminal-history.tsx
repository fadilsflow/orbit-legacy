import type {
  TerminalHistory,
  TerminalHistoryEntry,
} from '@orbit/contracts/ade';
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
import { Field, FieldLabel } from '@orbit/ui/components/ui/field';
import {
  NativeSelect,
  NativeSelectOption,
} from '@orbit/ui/components/ui/native-select';
import { History } from 'lucide-react';
import { useEffect, useState } from 'react';

export function TerminalHistoryDialog() {
  const [open, setOpen] = useState(false);
  const [logs, setLogs] = useState<TerminalHistoryEntry[]>();
  const [selected, setSelected] = useState('');
  const [transcript, setTranscript] = useState<TerminalHistory>();
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    let current = true;
    const reset = () => {
      setError('');
      setSelected('');
      setLogs(undefined);
    };
    reset();
    void window.orbitWorkspace.invoke('terminal.history', {}).then(
      (entries) => {
        if (!current) return;
        setLogs(entries);
        setSelected(entries[0]?.id ?? '');
      },
      () => {
        if (current) setError('Could not read terminal history.');
      },
    );
    return () => {
      current = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open || !selected) return;
    let current = true;
    setTranscript(undefined);
    setError('');
    void window.orbitWorkspace
      .invoke('terminal.history.read', { id: selected })
      .then(
        (entry) => {
          if (current) setTranscript(entry);
        },
        () => {
          if (current) setError('Could not read this terminal log.');
        },
      );
    return () => {
      current = false;
    };
  }, [open, selected]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="Terminal history">
          <History aria-hidden="true" />
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Terminal history</DialogTitle>
          <DialogDescription>
            Recent terminal output stored on this device.
          </DialogDescription>
        </DialogHeader>
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {!logs && !error && (
          <p role="status" className="text-sm text-muted-foreground">
            Loading terminal history…
          </p>
        )}
        {logs && (
          <Field>
            <FieldLabel htmlFor="terminal-history-entry">
              Terminal log
            </FieldLabel>
            <NativeSelect
              id="terminal-history-entry"
              value={selected}
              onChange={(event) => setSelected(event.target.value)}
            >
              {logs.map(({ id, name, startedAt }) => (
                <NativeSelectOption key={id} value={id}>
                  {name} · {new Date(startedAt).toLocaleString()}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
        )}
        {logs?.length === 0 && (
          <p className="text-sm text-muted-foreground">No terminal logs yet.</p>
        )}
        {transcript && (
          <section
            aria-label="Terminal transcript"
            className="max-h-60 overflow-auto rounded-md border bg-muted p-3"
          >
            {transcript.truncated && (
              <p className="mb-2 text-xs text-muted-foreground">
                Showing the most recent output.
              </p>
            )}
            <pre className="font-mono text-xs">
              {transcript.text || 'No output recorded.'}
            </pre>
          </section>
        )}
      </DialogContent>
    </Dialog>
  );
}
