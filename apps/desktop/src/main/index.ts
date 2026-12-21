import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  runtimeEvent,
  terminalAttach,
  terminalConnect,
  terminalNotice,
  terminalPort,
} from '@orbit/contracts/terminal';
import {
  app,
  BrowserWindow,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  ipcMain,
  MessageChannelMain,
  session,
  utilityProcess,
} from 'electron';

import { registerFoundation } from './foundation';
import { registerWorkspace } from './workspace';

async function start() {
  await app.whenReady();
  session.defaultSession.setPermissionRequestHandler(
    (_contents, _permission, callback) => callback(false),
  );
  session.defaultSession.setPermissionCheckHandler(() => false);

  const rendererFile = join(__dirname, '../renderer/index.html');
  const devUrl = !app.isPackaged && process.env.ELECTRON_RENDERER_URL;
  const rendererUrl = devUrl ? new URL(devUrl) : pathToFileURL(rendererFile);
  if (
    devUrl &&
    (rendererUrl.origin !== `http://127.0.0.1:${rendererUrl.port}` ||
      rendererUrl.username ||
      rendererUrl.password)
  ) {
    throw new Error('Orbit requires a loopback dev server');
  }

  const window = new BrowserWindow({
    title: 'Orbit',
    width: 1_080,
    height: 680,
    minWidth: 360,
    minHeight: 240,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  const contents = window.webContents;
  contents.on('will-frame-navigate', (event) => event.preventDefault());
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));

  const dataDirectory = app.getPath('userData');
  mkdirSync(dataDirectory, { recursive: true, mode: 0o700 });
  const runtime = utilityProcess.fork(join(__dirname, 'runtime.js'), [], {
    cwd: dataDirectory,
    env: { HOME: homedir() },
    serviceName: 'Orbit Runtime',
  });
  let navigation = 0;
  const awaiting = new Map<string, number>();
  let failure: string | undefined;
  let quitting = false;
  let exited = false;
  let shutdownDeadline: NodeJS.Timeout | undefined;

  function notify(text: string) {
    if (!contents.isDestroyed())
      contents.send(terminalNotice, { type: 'status', text });
  }

  contents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
    if (isMainFrame && !isSameDocument) {
      navigation++;
      awaiting.clear();
    }
  });

  function isAllowed(event: IpcMainEvent | IpcMainInvokeEvent) {
    const frame = event.senderFrame;
    return (
      !quitting &&
      event.sender === contents &&
      frame !== null &&
      frame === contents.mainFrame &&
      frame.url.split('#', 1)[0] === rendererUrl.href
    );
  }

  const initialized = Promise.withResolvers<boolean>();
  const workspace = registerWorkspace(runtime, isAllowed, initialized.promise);
  const disposeFoundation = registerFoundation(
    window,
    runtime,
    isAllowed,
    initialized.promise,
    workspace,
  );
  window.once('closed', () => {
    disposeFoundation();
    workspace.dispose();
  });

  ipcMain.on(
    terminalConnect,
    async (event, input: unknown, ...args: unknown[]) => {
      const request = terminalAttach.safeParse(input);
      if (
        !isAllowed(event) ||
        args.length ||
        !request.success ||
        awaiting.size >= 8
      )
        return;
      const generation = navigation;
      const { id, token } = request.data;
      awaiting.set(id, token);
      if (!(await initialized.promise) || failure) {
        if (awaiting.get(id) === token) awaiting.delete(id);
        if (generation === navigation)
          notify(failure ?? 'Orbit runtime unavailable.');
        return;
      }
      if (
        generation !== navigation ||
        awaiting.get(id) !== token ||
        !isAllowed(event)
      )
        return;
      awaiting.delete(id);
      const { port1, port2 } = new MessageChannelMain();
      runtime.postMessage({ type: 'attach', id }, [port1]);
      contents.postMessage(terminalPort, request.data, [port2]);
    },
  );

  runtime.on('message', (message: unknown) => {
    const event = runtimeEvent.safeParse(message);
    if (!event.success) return;
    if (event.data === 'ready') {
      initialized.resolve(true);
    }
    if (event.data === 'failed') {
      initialized.resolve(false);
      failure = 'Runtime could not start. See the local application log.';
      notify(failure);
    }
    if (event.data === 'stopped' && quitting) runtime.kill();
  });

  runtime.on('exit', (code) => {
    exited = true;
    initialized.resolve(false);
    disposeFoundation();
    workspace.dispose();
    clearTimeout(shutdownDeadline);
    if (quitting) {
      app.quit();
    } else {
      failure ??= `Runtime exited (code ${code}). Restart Orbit to reconnect.`;
      notify(failure);
    }
  });

  app.on('before-quit', (event) => {
    if (exited) return;
    event.preventDefault();
    if (quitting) return;
    quitting = true;
    runtime.postMessage({ type: 'shutdown' });
    shutdownDeadline = setTimeout(() => {
      console.error('Orbit runtime did not stop before the deadline');
      runtime.kill();
    }, 4_000);
  });
  app.on('window-all-closed', () => app.quit());

  await window.loadURL(rendererUrl.href);
}

void start().catch((error: unknown) => {
  console.error('Orbit could not start:', error);
  app.quit();
});
