import { WorkspaceShell } from '@orbit/app';
import type { FoundationBridge } from '@orbit/contracts';
import type { WorkspaceBridge } from '@orbit/contracts/ade';
import type { TerminalBridge } from '@orbit/contracts/terminal';
import '@orbit/ui/globals.css';
import { createRoot } from 'react-dom/client';
import { TerminalTabs } from './terminal-tabs';

declare global {
  interface Window {
    orbitTerminal: TerminalBridge;
    orbitFoundation: FoundationBridge;
    orbitWorkspace: WorkspaceBridge;
  }
}

const root = document.getElementById('root');
if (!root) throw new Error('Missing Orbit renderer mount');
createRoot(root).render(
  <WorkspaceShell
    platform="desktop"
    preferences={window.orbitFoundation}
    projects={window.orbitFoundation}
    workspace={window.orbitWorkspace}
    terminal={(visible, project, projects) => (
      <TerminalTabs visible={visible} project={project} projects={projects} />
    )}
  />,
);
