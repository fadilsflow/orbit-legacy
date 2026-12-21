import {
  type FoundationBridge,
  type FoundationRequest,
  foundationChannel,
  preferenceChange,
  preferencesReply,
  projectId,
  projectReply,
  revealReply,
} from '@orbit/contracts';
import {
  terminalId,
  type WorkspaceBridge,
  type WorkspaceOperation,
  type WorkspaceOutput,
  workspaceChannel,
  workspaceDefinitions,
  workspaceReply,
} from '@orbit/contracts/ade';
import {
  type TerminalBridge,
  type TerminalEvent,
  terminalAttach,
  terminalCommand,
  terminalConnect,
  terminalEvent,
  terminalNotice,
  terminalPort,
} from '@orbit/contracts/terminal';
import { contextBridge, ipcRenderer } from 'electron';

type Receiver = {
  token: number;
  port?: MessagePort;
  receive: (event: TerminalEvent) => void;
};
const terminals = new Map<string, Receiver>();
let sequence = 0;

ipcRenderer.on(terminalNotice, (_event, input: unknown) => {
  const event = terminalEvent.safeParse(input);
  if (event.success && event.data.type === 'status') {
    for (const entry of terminals.values()) entry.receive(event.data);
  }
});
ipcRenderer.on(terminalPort, (event, data: unknown) => {
  const request = terminalAttach.safeParse(data);
  const [incoming] = event.ports;
  const entry = request.success ? terminals.get(request.data.id) : undefined;
  if (
    !request.success ||
    entry?.token !== request.data.token ||
    !incoming ||
    event.ports.length !== 1
  ) {
    for (const port of event.ports) port.close();
    return;
  }
  entry.port?.close();
  entry.port = incoming;
  incoming.onmessage = ({ data }) => {
    const event = terminalEvent.safeParse(data);
    if (event.success) entry.receive(event.data);
  };
});

window.addEventListener(
  'pagehide',
  () => {
    for (const entry of terminals.values()) entry.port?.close();
    terminals.clear();
  },
  { once: true },
);

const terminal: TerminalBridge = {
  connect(id, receive) {
    if (
      !terminalId.safeParse(id).success ||
      typeof receive !== 'function' ||
      terminals.has(id) ||
      terminals.size >= 5
    )
      return;
    const token = ++sequence;
    terminals.set(id, { token, receive });
    ipcRenderer.send(terminalConnect, { id, token });
  },
  disconnect(id) {
    terminals.get(id)?.port?.close();
    terminals.delete(id);
  },
  send(id, data) {
    const command = terminalCommand.safeParse(data);
    if (command.success) terminals.get(id)?.port?.postMessage(command.data);
  },
};
contextBridge.exposeInMainWorld('orbitTerminal', terminal);

const workspace: WorkspaceBridge = {
  async invoke<K extends WorkspaceOperation>(
    operation: K,
    input: unknown,
  ): Promise<WorkspaceOutput<K>> {
    if (!Object.hasOwn(workspaceDefinitions, operation))
      throw new Error('Unknown workspace operation.');
    const [schema, output] = workspaceDefinitions[operation];
    const value = schema.parse(input);
    const reply = workspaceReply.parse(
      await ipcRenderer.invoke(workspaceChannel, { operation, input: value }),
    );
    if (!reply.ok) throw new Error(reply.message);
    return output.parse(reply.value) as WorkspaceOutput<K>;
  },
};
contextBridge.exposeInMainWorld('orbitWorkspace', workspace);

function invoke(request: FoundationRequest): Promise<unknown> {
  return ipcRenderer.invoke(foundationChannel, request);
}

const foundation: FoundationBridge = {
  async readPreferences() {
    const result = preferencesReply.parse(
      await invoke({ operation: 'preferences.read' }),
    );
    if (!result.ok) throw new Error(result.message);
    return result.value;
  },
  async updatePreferences(change) {
    const result = preferencesReply.parse(
      await invoke({
        operation: 'preferences.update',
        change: preferenceChange.parse(change),
      }),
    );
    if (!result.ok) throw new Error(result.message);
    return result.value;
  },
  async chooseProject() {
    const result = projectReply.parse(
      await invoke({ operation: 'project.choose' }),
    );
    if (!result.ok) throw new Error(result.message);
    return result.value;
  },
  async revealProject(id) {
    const result = revealReply.parse(
      await invoke({
        operation: 'project.reveal',
        projectId: projectId.parse(id),
      }),
    );
    if (!result.ok) throw new Error(result.message);
  },
};

contextBridge.exposeInMainWorld('orbitFoundation', foundation);
