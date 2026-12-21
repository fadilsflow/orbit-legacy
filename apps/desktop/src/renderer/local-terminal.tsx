import type { TerminalEvent } from '@orbit/contracts/terminal';
import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { useEffect, useRef, useState } from 'react';

export function LocalTerminal({
  id,
  visible,
  autoFocus = true,
}: {
  id: string;
  visible: boolean;
  autoFocus?: boolean;
}) {
  const mount = useRef<HTMLElement>(null);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const [status, setStatus] = useState('Connecting to runtime…');
  const [runtime, setRuntime] =
    useState<Extract<TerminalEvent, { type: 'ready' }>>();

  useEffect(() => {
    const element = mount.current;
    if (!element) return;
    const terminal = new Terminal({
      fontFamily: 'Menlo, monospace',
      fontSize: 13,
      scrollback: 1_000,
      screenReaderMode: true,
    });
    const syncColors = () => {
      const colors = getComputedStyle(document.documentElement);
      const token = (name: string) =>
        colors.getPropertyValue(`--terminal-${name}`).trim();
      terminal.options.theme = {
        background: colors.getPropertyValue('--terminal').trim(),
        foreground: token('foreground'),
        cursor: token('cursor'),
        selectionBackground: token('selection'),
        black: token('black'),
        brightBlack: token('white'),
        red: token('red'),
        brightRed: token('red'),
        green: token('green'),
        brightGreen: token('green'),
        yellow: token('yellow'),
        brightYellow: token('yellow'),
        blue: token('blue'),
        brightBlue: token('blue'),
        magenta: token('magenta'),
        brightMagenta: token('magenta'),
        cyan: token('cyan'),
        brightCyan: token('cyan'),
        white: token('white'),
        brightWhite: token('foreground'),
      };
    };
    syncColors();
    const themeObserver = new MutationObserver(syncColors);
    themeObserver.observe(document.documentElement, {
      attributeFilter: ['class'],
    });
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.open(element);
    terminal.textarea?.setAttribute('aria-label', 'Terminal input');

    const bridge = window.orbitTerminal;
    const input = terminal.onData((data) => {
      // Keep a pasted Unicode character together at a command boundary.
      if (data.length > 64 * 1024) {
        setStatus('Paste exceeds the 64 KiB terminal input limit.');
        return;
      }
      for (const chunk of data.match(/[\s\S]{1,4096}/gu) ?? []) {
        bridge.send(id, { type: 'input', data: chunk });
      }
    });
    const resize = terminal.onResize(({ cols, rows }) =>
      bridge.send(id, { type: 'resize', cols, rows }),
    );
    const observer = new ResizeObserver(() => fit.fit());
    observer.observe(element);
    let active = true;
    bridge.connect(id, (event) => {
      if (!active) return;
      switch (event.type) {
        case 'ready':
          setRuntime(event);
          setStatus('Connected');
          fit.fit();
          bridge.send(id, {
            type: 'resize',
            cols: terminal.cols,
            rows: terminal.rows,
          });
          if (visibleRef.current && autoFocus) terminal.focus();
          break;
        case 'data':
          terminal.write(event.data, () =>
            bridge.send(id, { type: 'ack', id: event.id }),
          );
          break;
        case 'status':
          setStatus(event.text);
          break;
      }
    });

    return () => {
      active = false;
      observer.disconnect();
      themeObserver.disconnect();
      resize.dispose();
      input.dispose();
      bridge.disconnect(id);
      terminal.dispose();
    };
  }, [id, autoFocus]);

  return (
    <section
      aria-label="Local terminal"
      className="flex min-h-0 min-w-0 flex-1 flex-col"
    >
      <div className="flex shrink-0 items-center gap-2 border-b bg-muted px-4 py-2">
        <span className="text-xs font-medium">zsh</span>
        <span
          role="status"
          className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground"
        >
          {status === 'Connected' && (
            <span
              className="size-1.5 rounded-full bg-success"
              aria-hidden="true"
            />
          )}
          {status}
        </span>
      </div>
      <section
        ref={mount}
        aria-label="Terminal output"
        className="min-h-0 min-w-0 flex-1 bg-terminal px-4 py-3 focus-within:outline focus-within:-outline-offset-1 focus-within:outline-ring"
      />
      <footer className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1 border-t bg-card px-4 py-1.5 text-[0.6875rem] text-muted-foreground">
        {runtime && (
          <>
            <span>
              Runtime PID <b className="font-medium">{runtime.runtimePid}</b>
            </span>
            <span>
              Shell PID <b className="font-medium">{runtime.shellPid}</b>
            </span>
            <span>SQLite {runtime.sqlite}</span>
            <span>
              Stored launches <b className="font-medium">{runtime.launches}</b>
            </span>
            <span className="ml-auto">Node ABI {runtime.abi}</span>
          </>
        )}
      </footer>
    </section>
  );
}
