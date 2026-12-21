import type { Project } from '@orbit/contracts';
import type { WorkspaceBridge } from '@orbit/contracts/ade';
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from '@orbit/ui/components/ui/alert';
import { Button } from '@orbit/ui/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@orbit/ui/components/ui/dialog';
import { ScrollArea } from '@orbit/ui/components/ui/scroll-area';
import { Separator } from '@orbit/ui/components/ui/separator';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from '@orbit/ui/components/ui/sidebar';
import { TooltipProvider } from '@orbit/ui/components/ui/tooltip';
import { cn } from '@orbit/ui/lib/utils';
import {
  ArrowLeft,
  Bot,
  ChevronRight,
  Folder,
  Info,
  Keyboard,
  Layers,
  Orbit,
  Palette,
  Plug,
  Settings2,
  TerminalSquare,
  WifiOff,
} from 'lucide-react';
import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { CodexWorkspace, ProvidersSettings } from './codex';
import {
  Appearance,
  type PreferencesAdapter,
  Shortcuts,
  usePreferences,
} from './preferences';
import { type ProjectAdapter, Projects, useProjects } from './projects';

type WorkspacePage = 'projects' | 'terminal' | 'codex';
type SettingsPage = 'appearance' | 'shortcuts' | 'providers';
const settings = [
  { key: 'appearance', label: 'Appearance', icon: Palette },
  { key: 'shortcuts', label: 'Shortcuts', icon: Keyboard },
  { key: 'providers', label: 'Providers', icon: Plug },
] as const;
interface WorkspaceProps {
  preferences: PreferencesAdapter;
  platform: 'desktop' | 'web';
  projects?: ProjectAdapter;
  workspace?: WorkspaceBridge;
  terminal?: (
    visible: boolean,
    project: Project | undefined,
    projects: Project[],
  ) => ReactNode;
}

export function WorkspaceShell(props: WorkspaceProps) {
  return (
    <TooltipProvider delayDuration={250}>
      <SidebarProvider
        style={{ '--sidebar-width': '14.25rem' } as React.CSSProperties}
        className="h-dvh min-h-0 overflow-hidden"
      >
        <Workspace {...props} />
      </SidebarProvider>
    </TooltipProvider>
  );
}

function Workspace(props: WorkspaceProps) {
  const desktop = props.platform === 'desktop';
  const [page, setPage] = useState<WorkspacePage>(
    desktop ? 'terminal' : 'projects',
  );
  const [setting, setSetting] = useState<SettingsPage>();
  const [online, setOnline] = useState(() => navigator.onLine);
  const heading = useRef<HTMLHeadingElement>(null);
  const settingsButton = useRef<HTMLButtonElement>(null);
  const sidebarTrigger = useRef<HTMLButtonElement>(null);
  const wantedFocus = useRef<'heading' | 'settings' | undefined>(undefined);
  const { isMobile, setOpenMobile } = useSidebar();
  const state = usePreferences(props.preferences);
  const projectState = useProjects(props.projects, props.workspace);
  const terminalVisible = !setting && page === 'terminal';
  const title = setting
    ? settings.find(({ key }) => key === setting)?.label
    : page === 'terminal'
      ? 'Terminal'
      : page === 'codex'
        ? 'Codex'
        : 'Projects';

  function navigate(next: WorkspacePage) {
    wantedFocus.current = 'heading';
    setPage(next);
    setSetting(undefined);
    setOpenMobile(false);
    if (next === page && !setting) heading.current?.focus();
  }

  function openSettings(next: SettingsPage) {
    wantedFocus.current = 'heading';
    setSetting(next);
    setOpenMobile(false);
    if (setting === next) heading.current?.focus();
  }

  function returnFromSettings() {
    wantedFocus.current = 'settings';
    setSetting(undefined);
    setOpenMobile(false);
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: Focus moves after the new view commits.
  useLayoutEffect(() => {
    if (wantedFocus.current === 'heading') heading.current?.focus();
    if (wantedFocus.current === 'settings') {
      (isMobile ? sidebarTrigger.current : settingsButton.current)?.focus();
    }
    wantedFocus.current = undefined;
  }, [page, setting, isMobile]);

  useEffect(() => {
    function networkChange() {
      setOnline(navigator.onLine);
    }
    window.addEventListener('offline', networkChange);
    window.addEventListener('online', networkChange);
    return () => {
      window.removeEventListener('offline', networkChange);
      window.removeEventListener('online', networkChange);
    };
  }, []);

  useEffect(() => {
    if (!setting) return;
    function onEscape(event: KeyboardEvent) {
      if (
        event.key !== 'Escape' ||
        event.defaultPrevented ||
        document.querySelector('[role="dialog"][data-state="open"]')
      )
        return;
      wantedFocus.current = 'settings';
      setOpenMobile(false);
      setSetting(undefined);
    }
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [setting, setOpenMobile]);

  return (
    <>
      <a
        href="#orbit-main"
        className="sr-only z-30 rounded-md bg-background px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Skip to content
      </a>
      <Sidebar collapsible="icon">
        <SidebarHeader className="gap-0 p-2">
          <div className="flex h-11 items-center gap-2.5 overflow-hidden px-1 group-data-[collapsible=icon]:px-0">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
              <Orbit size={19} aria-hidden="true" />
            </span>
            <span className="flex min-w-0 flex-col leading-tight group-data-[collapsible=icon]:hidden">
              <span className="text-sm font-semibold tracking-tight">
                Orbit
              </span>
              <span className="text-xs text-muted-foreground">
                {desktop ? 'Local workspace' : 'Workspace'}
              </span>
            </span>
          </div>
        </SidebarHeader>
        <Separator />
        <SidebarContent>
          {setting ? (
            <SidebarGroup>
              <SidebarGroupLabel>Settings</SidebarGroupLabel>
              <nav aria-label="Settings">
                <SidebarMenu>
                  {settings
                    .filter(({ key }) => key !== 'providers' || props.workspace)
                    .map(({ key, label, icon: Icon }) => (
                      <SidebarMenuItem key={key}>
                        <SidebarMenuButton
                          isActive={setting === key}
                          aria-current={setting === key ? 'page' : undefined}
                          aria-label={label}
                          tooltip={label}
                          onClick={() => openSettings(key)}
                        >
                          <Icon aria-hidden="true" />
                          <span>{label}</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    ))}
                </SidebarMenu>
              </nav>
            </SidebarGroup>
          ) : (
            <>
              <SidebarGroup>
                <SidebarGroupLabel>Workspace</SidebarGroupLabel>
                <nav aria-label="Workspace">
                  <SidebarMenu>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        isActive={page === 'projects'}
                        aria-current={page === 'projects' ? 'page' : undefined}
                        aria-label="Projects"
                        tooltip="Projects"
                        onClick={() => navigate('projects')}
                      >
                        <Layers aria-hidden="true" />
                        <span>Projects</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                    {props.terminal && (
                      <SidebarMenuItem>
                        <SidebarMenuButton
                          isActive={page === 'terminal'}
                          aria-current={
                            page === 'terminal' ? 'page' : undefined
                          }
                          aria-label="Terminal"
                          tooltip="Terminal"
                          onClick={() => navigate('terminal')}
                        >
                          <TerminalSquare aria-hidden="true" />
                          <span>Terminal</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    )}
                    {props.workspace && (
                      <SidebarMenuItem>
                        <SidebarMenuButton
                          isActive={page === 'codex'}
                          aria-current={page === 'codex' ? 'page' : undefined}
                          aria-label="Codex"
                          tooltip="Codex"
                          onClick={() => navigate('codex')}
                        >
                          <Bot aria-hidden="true" />
                          <span>Codex</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    )}
                  </SidebarMenu>
                </nav>
              </SidebarGroup>
              {!!projectState.projects.length && (
                <SidebarGroup className="pt-0">
                  <SidebarGroupLabel>Open folders</SidebarGroupLabel>
                  <SidebarMenu>
                    {projectState.projects.map((project) => (
                      <SidebarMenuItem key={project.id}>
                        <SidebarMenuButton
                          tooltip={project.name}
                          aria-label={`Open ${project.name}`}
                          isActive={
                            page === 'projects' &&
                            projectState.selected?.id === project.id
                          }
                          onClick={() => {
                            projectState.select(project);
                            navigate('projects');
                          }}
                        >
                          <Folder aria-hidden="true" />
                          <span>{project.name}</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    ))}
                  </SidebarMenu>
                </SidebarGroup>
              )}
            </>
          )}
        </SidebarContent>
        <Separator />
        <SidebarFooter>
          <SidebarMenu>
            <SidebarMenuItem>
              {setting ? (
                <SidebarMenuButton
                  aria-label="Back to workspace"
                  tooltip="Back to workspace"
                  onClick={returnFromSettings}
                >
                  <ArrowLeft aria-hidden="true" />
                  <span>Back to workspace</span>
                </SidebarMenuButton>
              ) : (
                <SidebarMenuButton
                  ref={settingsButton}
                  aria-label="Settings"
                  tooltip="Settings"
                  onClick={() => openSettings('appearance')}
                >
                  <Settings2 aria-hidden="true" />
                  <span>Settings</span>
                </SidebarMenuButton>
              )}
            </SidebarMenuItem>
            {!setting && <About desktop={desktop} />}
          </SidebarMenu>
        </SidebarFooter>
      </Sidebar>
      <SidebarInset
        id="orbit-main"
        tabIndex={-1}
        className="h-full min-w-0 overflow-hidden"
      >
        <header className="flex h-13 shrink-0 items-center gap-2.5 border-b bg-card px-3 md:px-4">
          <SidebarTrigger ref={sidebarTrigger} />
          <Separator
            orientation="vertical"
            className="self-center data-[orientation=vertical]:h-4"
          />
          {setting && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <span>Settings</span>
              <ChevronRight className="size-3" aria-hidden="true" />
            </div>
          )}
          <h1
            ref={heading}
            tabIndex={-1}
            className="truncate text-sm font-semibold focus:outline-none"
          >
            {title}
          </h1>
        </header>
        {!desktop && !online && (
          <div className="px-4 pt-4">
            <Alert>
              <WifiOff aria-hidden="true" />
              <AlertTitle>You’re offline</AlertTitle>
              <AlertDescription>
                Appearance preferences are still available on this device.
              </AlertDescription>
            </Alert>
          </div>
        )}
        {props.terminal && (
          <div
            className={cn(
              'min-h-0 min-w-0 flex-1',
              terminalVisible ? 'flex' : 'hidden',
            )}
          >
            {props.terminal(
              terminalVisible,
              projectState.selected,
              projectState.projects,
            )}
          </div>
        )}
        {!setting && page === 'codex' && props.workspace && (
          <CodexWorkspace
            project={projectState.selected}
            workspace={props.workspace}
            openProjects={() => navigate('projects')}
          />
        )}
        {!terminalVisible && (setting || page !== 'codex') && (
          <ScrollArea className="min-h-0 flex-1 [&_[data-slot=scroll-area-viewport]>div]:min-h-full">
            {setting === 'appearance' ? (
              <Appearance state={state} platform={props.platform} />
            ) : setting === 'providers' && props.workspace ? (
              <ProvidersSettings workspace={props.workspace} />
            ) : setting === 'shortcuts' ? (
              <Shortcuts />
            ) : (
              <Projects
                state={projectState}
                desktop={desktop}
                compact={isMobile}
                workspace={props.workspace}
              />
            )}
          </ScrollArea>
        )}
      </SidebarInset>
    </>
  );
}

function About({ desktop }: { desktop: boolean }) {
  return (
    <SidebarMenuItem>
      <Dialog>
        <DialogTrigger asChild>
          <SidebarMenuButton aria-label="About Orbit" tooltip="About Orbit">
            <Info aria-hidden="true" />
            <span>About Orbit</span>
          </SidebarMenuButton>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>About Orbit</DialogTitle>
            <DialogDescription>
              {desktop
                ? 'Orbit Desktop is a local workspace for project folders and your terminal.'
                : 'Orbit Web provides a workspace interface with browser-local appearance preferences.'}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">Close</Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SidebarMenuItem>
  );
}
