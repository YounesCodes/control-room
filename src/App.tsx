import type { PublishedPortSelection } from "./lib/port-inspector";
import { Search } from "./components/MagnifierIcon";
import { DockerIcon } from "./components/DockerIcon";
import {
  ConnectionSection,
  ResizeDivider,
  SidebarSections,
  usePanelWidth,
} from "./components/ResizablePanels";
import { restorePanelSizes, type PanelSizes } from "./lib/panel-layout";
import {
  type ComponentType,
  Fragment,
  useCallback,
  lazy,
  memo,
  Suspense,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import {
  RotateCw,
  Save,
  SquareSplitHorizontal,
  SquareSplitVertical,
  TextSelect,
  ChevronDown,
  Clipboard,
  SquarePlus,
  ListX,
  SquareArrowOutUpRight,
  Ungroup,
  LayoutPanelLeft,
  LayoutTemplate,
  Copy,
  FileClock,
  FolderOpen,
  History,
  Maximize2,
  MoreHorizontal,
  Minimize2,
  Network,
  Pencil,
  Plus,
  Server,
  Settings,
  ShieldAlert,
  ShieldCheck,
  SquareTerminal,
  NotebookPen,
  Trash2,
  X,
} from "lucide-react";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { FilesPane } from "./pages/FilesPane";
import { uploadFiles } from "./lib/file-transfers";
import { useFileDrop } from "./hooks/use-file-drop";
import { HostMetrics } from "./components/HostMetrics";
import { displayedHeaderMetrics } from "./lib/header-metrics";
import { UpdateIndicator } from "./components/UpdateIndicator";
import { TerminalTargetMenu } from "./components/TerminalTargetMenu";
import {
  ContextMenu,
  type ContextMenuContent,
  type ContextMenuItem,
} from "./components/ContextMenu";
import type { TerminalPaneHandle } from "./components/TerminalPane";
import type { TerminalTargetGroup } from "./components/TerminalTargetMenu";
import { WhatsNewDialog } from "./components/WhatsNewDialog";
import { useAppUpdater } from "./hooks/use-app-updater";
import { useProvisionalTerminals } from "./hooks/use-provisional-terminals";
import { updateInfo } from "./lib/app-update";
import { ConnectionDialog } from "./components/ConnectionDialog";
import { RemoteShellDialog } from "./components/RemoteShellDialog";
import { KeySignInDialog, KeySignInState } from "./components/KeySignIn";
import { SshSecurityDialog } from "./components/SshSecurityDialog";
import { ErrorState, LoadingState } from "./components/PanelState";
import { PromptDialog } from "./components/PromptDialog";
import { ConnectionIcon } from "./components/ConnectionIcon";
import { ContainerTerminalMark } from "./components/ContainerImageIcon";
import { LocalShellIcon } from "./components/LocalShellIcon";
import { WindowControls, WindowResizeHandles } from "./components/WindowControls";
import { TerminalScratchpad } from "./components/TerminalScratchpad";
import {
  TabLabel,
  WorkspaceTabScroller,
  type TabDragOut,
  type WorkspaceTabOption,
} from "./components/WorkspaceTabScroller";
import {
  dropCaption,
  TerminalDropCaption,
  TerminalLayoutControls,
} from "./components/TerminalLayoutControls";
import {
  addPresetToSession,
  preparePreset,
  presetNamed,
  presetState,
  presetSummary,
} from "./lib/workspace-presets";
import { usePaneDrag, type PaneDrag } from "./hooks/use-pane-drag";
import {
  focusModeTabBlocks,
  movedPaneLayout,
  movePane,
  NOT_ENOUGH_ROOM,
  proposePaneDrop,
  type PaneDestination,
  type PaneDropProposal,
} from "./lib/pane-moves";
import { useTerminalLayoutMotion } from "./hooks/use-terminal-layout-motion";
import { useWorkspacePersistence } from "./hooks/use-workspace-persistence";
import { useWorkspaceSession } from "./hooks/use-workspace-session";
import {
  closeWorkspaceInSession,
  emptyWorkspaceSession,
  removeConnectionFromSession,
} from "./lib/workspace-session";
import { useLatestHandlers } from "./hooks/use-latest-handlers";
import { usePopoverExit } from "./hooks/use-popover-exit";
import { api, errorMessage } from "./lib/api";
import { hostProcessing } from "./lib/host-processing";
import { keySignInRequired } from "./lib/key-sign-in";
import { workspaceActivityLabel } from "./lib/terminal-title";
import { organizeConnections, searchConnections } from "./lib/connection-organization";
import { tagBadgeStyle } from "./lib/connection-tag-color";
import { connectionTarget } from "./lib/format";
import { detectHostCapabilities } from "./lib/host-capabilities";
import {
  contextMenuAnchor,
  elementAnchor,
  isContextClick,
  keepsNativeContextMenu,
  type ContextMenuAnchor,
} from "./lib/context-menu";
import { connectionTargetKey } from "./lib/connection-validation";
import { pasteRunsLines, sanitizePastedText, trimTrailingLineBreaks } from "./lib/terminal-flow";
import { clearScratchpadDraft, quiesceScratchpad, resumeScratchpad } from "./lib/scratchpad-draft";
import {
  createTerminalLayout,
  getTerminalLayoutIds,
  getTerminalPanePixels,
  insertTerminalBeside,
  terminalDropZone,
  terminalLayoutFits,
  getTerminalDividerHandles,
  getTerminalLayoutSurface,
  resizeTerminalHandle,
  splitTerminalLayout,
  terminalPaneOuterEdges,
} from "./lib/terminal-layout";
import type {
  TerminalDropZone,
  TerminalLayout,
  TerminalPaneRect,
  TerminalSplitDirection,
} from "./lib/terminal-layout";
import {
  deleteTerminalGroup,
  nextTerminalGroupName,
  renameTerminalGroup,
  terminalGroupForWorkspace,
  type TerminalGroup,
} from "./lib/terminal-groups";
import {
  defaultLocalShell,
  needsAdministratorSetup,
  offeredLocalShells,
} from "./lib/offered-local-shells";
import { restoreWorkspaceState } from "./lib/workspace-persistence";
import { useWindowFrame } from "./lib/window-frame";
import {
  removeConnectionWorkspaces,
  updateWorkspaceConnectionSnapshots,
  workspaceDisplayLabel,
} from "./lib/workspace-lifecycle";
import {
  createContainerWorkspace,
  createLocalWorkspace,
  createRemoteWorkspace,
  isContainerWorkspace,
  isLocalWorkspace,
  isRemoteWorkspace,
  terminalStateLabel,
  awaitsAdministratorStart,
  workspaceHostContext,
  workspaceTargetName,
  type ContainerWorkspace,
} from "./lib/workspace-target";
import { DockerPane } from "./pages/DockerPane";
import { HistoryPane } from "./pages/HistoryPane";
import { LogsPane } from "./pages/LogsPane";
import { PortsPane } from "./pages/PortsPane";
import { LaunchdServicesPane } from "./pages/LaunchdServicesPane";
import { ServicesPane } from "./pages/ServicesPane";
import { navigateSystemdExplorer } from "./lib/systemd-units";
import { SettingsPane } from "./pages/SettingsPane";
import type {
  AppSettings,
  CachedList,
  ConnectionGroup,
  ConnectionState,
  ConnectionTag,
  DockerContainer,
  DockerContainerDetails,
  EnvironmentInfo,
  HostCapabilities,
  KeySignInSetup,
  ListeningSocket,
  AdministratorTerminalStatus,
  LocalShellProfile,
  LogSourceSelection,
  RemoteWorkspace,
  RemoteShellCatalog,
  RemoteShellProfile,
  SavedConnection,
  SettingsContract,
  SystemdUnit,
  CachedValue,
  Workspace,
  WorkspacePreset,
  WorkspacePatch,
  WorkspaceView,
} from "./types";

const provisionalPlatform: EnvironmentInfo["platform"] =
  typeof navigator === "undefined"
    ? "windows"
    : navigator.platform.startsWith("Mac")
      ? "macos"
      : navigator.platform.startsWith("Linux")
        ? "linux"
        : "windows";

const emptyEnvironment: EnvironmentInfo = {
  platform: provisionalPlatform,
  sshPath: null,
  sshConfigPath: "~/.ssh/config",
  sshAgentAvailable: false,
  platformSupported: true,
  desktopOs: "",
  inAppUpdates: true,
};

function administratorTerminalNote(status: AdministratorTerminalStatus): string {
  switch (status) {
    case "disabled":
      return "One-time setup: in Windows Settings, open System > Advanced, turn on Enable sudo, and choose Inline. Then reopen this menu.";
    case "unsupportedMode":
      return "In Windows Settings, open System > Advanced and change the sudo option to Inline. Then reopen this menu.";
    case "unsupportedWindows":
      return "Requires Windows 11 version 24H2 or later.";
    case "available":
      return "No supported administrator shell is installed.";
    case "unsupportedPlatform":
      return "";
  }
}

const navigation: {
  id: WorkspaceView;
  label: string;
  icon: ComponentType<{ size?: number; strokeWidth?: number }>;
}[] = [
  { id: "terminal", label: "Terminal", icon: SquareTerminal },
  { id: "files", label: "Files", icon: FolderOpen },
  { id: "docker", label: "Docker", icon: DockerIcon },
  { id: "services", label: "Systemd", icon: Server },
  { id: "logs", label: "Logs", icon: FileClock },
  { id: "ports", label: "Ports", icon: Network },
  { id: "history", label: "History", icon: History },
];

const TerminalPane = lazy(() =>
  import("./components/TerminalPane").then((module) => ({ default: module.TerminalPane })),
);
const WindowsServicesPane = lazy(() =>
  import("./pages/WindowsServicesPane").then((module) => ({ default: module.WindowsServicesPane })),
);

type TerminalHandlers = {
  handle: (id: string, handle: TerminalPaneHandle | null) => void;
  activate: (workspace: Workspace) => void;
  session: (workspace: Workspace, sessionId: string | null) => void;
  state: (workspace: Workspace, state: ConnectionState, reason: string | null) => void;
  selection: (workspace: Workspace, hasSelection: boolean) => void;
  activity: (workspace: Workspace, kind: "output" | "bell") => void;
  title: (workspace: Workspace, title: string | null) => void;
  processing: (workspace: Workspace, busy: boolean) => void;
  searchOpen: (workspace: Workspace, open: boolean) => void;
  reconnect: (workspace: Workspace) => void;
  menu: (workspace: Workspace, anchor: ContextMenuAnchor) => void;
  keySignIn: (workspace: Workspace) => void;
};

const WorkspaceTerminal = memo(function WorkspaceTerminal({
  workspace,
  platform,
  settings,
  visible,
  active,
  nativeClipboard,
  findRequest,
  concealed,
  keySignInMissing,
  handlers,
}: {
  workspace: Workspace;
  platform: EnvironmentInfo["platform"];
  settings: AppSettings;
  visible: boolean;
  active: boolean;
  nativeClipboard: boolean;
  findRequest: number;
  concealed: boolean;
  keySignInMissing: boolean;
  handlers: TerminalHandlers;
}) {
  const id = workspace.id;
  const ref = useCallback(
    (handle: TerminalPaneHandle | null) => {
      handlers.handle(id, handle);
    },
    [handlers, id],
  );
  return (
    <TerminalPane
      ref={ref}
      workspace={workspace}
      platform={platform}
      settings={settings}
      visible={visible}
      active={active}
      nativeClipboard={nativeClipboard}
      onActivate={() => handlers.activate(workspace)}
      onSession={(sessionId) => handlers.session(workspace, sessionId)}
      onState={(state, reason) => handlers.state(workspace, state, reason)}
      onSelectionChange={(hasSelection) => handlers.selection(workspace, hasSelection)}
      onActivity={(kind) => handlers.activity(workspace, kind)}
      onTitle={(title) => handlers.title(workspace, title)}
      onProcessing={(busy) => handlers.processing(workspace, busy)}
      findRequest={findRequest}
      concealed={concealed}
      onSearchOpenChange={(open) => handlers.searchOpen(workspace, open)}
      onReconnect={() => handlers.reconnect(workspace)}
      onMenu={(anchor) => handlers.menu(workspace, anchor)}
      onSetUpKeySignIn={keySignInMissing ? () => handlers.keySignIn(workspace) : undefined}
    />
  );
});

type InspectionHandlers = {
  servicesCache: (id: string, cache: CachedList<SystemdUnit>) => void;
  containersCache: (id: string, cache: CachedList<DockerContainer>) => void;
  portsCache: (id: string, cache: CachedList<ListeningSocket>) => void;
  containerDetailsCache: (
    id: string,
    containerId: string,
    details: CachedValue<DockerContainerDetails>,
  ) => void;
  patch: (id: string, patch: Partial<Omit<RemoteWorkspace, "kind">>) => void;
  viewLogs: (id: string, source: LogSourceSelection) => void;
  openSystemd: (id: string, unit: string) => void;
  openSystemdPorts: (workspace: RemoteWorkspace, unit: string) => void;
  openPort: (id: string, endpoint: PublishedPortSelection) => void;
  openContainerTerminal: (workspace: RemoteWorkspace, container: DockerContainer) => void;
  connectionChanged: (workspace: RemoteWorkspace, saved: SavedConnection) => void;
  paste: (command: string) => void;
  restartTerminal: (workspace: RemoteWorkspace) => void;
  setUpKeySignIn: (workspace: RemoteWorkspace) => void;
};

const WorkspaceInspection = memo(function WorkspaceInspection({
  workspace,
  windowsHost,
  macosHost,
  capabilities,
  keySignInMissing,
  settings,
  logTailOptions,
  focusUnit,
  focusEndpoint,
  handlers,
}: {
  workspace: RemoteWorkspace;
  windowsHost: boolean;
  macosHost: boolean;
  capabilities: HostCapabilities | null;
  keySignInMissing: boolean;
  settings: AppSettings;
  logTailOptions: number[];
  focusUnit: string | undefined;
  focusEndpoint: (PublishedPortSelection & { workspaceId: string }) | undefined;
  handlers: InspectionHandlers;
}) {
  const id = workspace.id;
  const connection = workspace.connectionSnapshot;
  if (keySignInMissing && workspace.view !== "terminal") {
    return (
      <KeySignInState
        onSetUp={() => handlers.setUpKeySignIn(workspace)}
        onRetry={() => keySignInRequired.clear(workspace.connectionId)}
      />
    );
  }
  return (
    <>
      {workspace.view === "files" && (
        <FilesPane key={id} workspaceId={id} connection={connection} />
      )}
      {workspace.view === "services" &&
        (windowsHost ? (
          <Suspense fallback={<LoadingState label="Loading Windows services..." />}>
            <WindowsServicesPane key={id} connection={connection} />
          </Suspense>
        ) : macosHost ? (
          <LaunchdServicesPane
            key={id}
            connection={connection}
            cache={workspace.servicesCache}
            onCacheChange={(cache) => handlers.servicesCache(id, cache)}
            onViewLogs={(source) => handlers.viewLogs(id, source)}
            focusId={workspace.systemdSelectionId}
          />
        ) : (
          <ServicesPane
            key={id}
            connection={connection}
            cache={workspace.servicesCache}
            portsCache={workspace.portsCache}
            onPortsCacheChange={(cache) => handlers.portsCache(id, cache)}
            onCacheChange={(cache) => handlers.servicesCache(id, cache)}
            onViewLogs={(source) => handlers.viewLogs(id, source)}
            focusId={workspace.systemdSelectionId}
            initialState={workspace.systemdExplorer}
            onStateChange={(systemdExplorer) => handlers.patch(id, { systemdExplorer })}
            onSelectionChange={(systemdSelectionId) => handlers.patch(id, { systemdSelectionId })}
            onOpenPorts={(unit) => handlers.openSystemdPorts(workspace, unit)}
          />
        ))}
      {workspace.view === "ports" && (
        <PortsPane
          focusUnit={focusUnit}
          focusEndpoint={focusEndpoint}
          key={id}
          connection={connection}
          capabilities={capabilities}
          globalSudoEnabled={settings.globalSudoEnabled}
          cache={workspace.portsCache}
          containersCache={workspace.containersCache}
          onCacheChange={(cache) => handlers.portsCache(id, cache)}
          onContainersCacheChange={(cache) => handlers.containersCache(id, cache)}
          onOpenSystemd={(unit) => handlers.openSystemd(id, unit)}
          onOpenContainer={(containerSelectionId) =>
            handlers.patch(id, { view: "docker", containerSelectionId })
          }
          onViewLogs={(source) => handlers.viewLogs(id, source)}
        />
      )}
      {workspace.view === "docker" && (
        <DockerPane
          onOpenPort={(endpoint) => handlers.openPort(id, endpoint)}
          macosHost={macosHost}
          key={id}
          connection={connection}
          windowsHost={windowsHost}
          cache={workspace.containersCache}
          capabilities={capabilities}
          detailsCache={workspace.containerDetailsCache}
          onCacheChange={(cache) => handlers.containersCache(id, cache)}
          onDetailsCacheChange={(containerId, details) =>
            handlers.containerDetailsCache(id, containerId, details)
          }
          onViewLogs={(source) => handlers.viewLogs(id, source)}
          onOpenTerminal={(container) => handlers.openContainerTerminal(workspace, container)}
          focusId={workspace.containerSelectionId}
        />
      )}
      {workspace.view === "logs" && (
        <LogsPane
          macosHost={macosHost}
          key={id}
          connection={connection}
          windowsHost={windowsHost}
          settings={settings}
          logTailOptions={logTailOptions}
          servicesCache={workspace.servicesCache}
          containersCache={workspace.containersCache}
          selectedSource={workspace.logSource}
          onServicesCacheChange={(cache) => handlers.servicesCache(id, cache)}
          onContainersCacheChange={(cache) => handlers.containersCache(id, cache)}
          onSourceChange={(logSource) => handlers.patch(id, { logSource })}
        />
      )}
      {workspace.view === "history" && (
        <HistoryPane
          zshHistory={macosHost || !!capabilities?.zshAvailable}
          key={id}
          connection={connection}
          paused={workspace.historyPaused}
          globalEnabled={settings.globalHistoryEnabled}
          onPausedChange={(historyPaused) => handlers.patch(id, { historyPaused })}
          onConnectionChanged={(saved) => handlers.connectionChanged(workspace, saved)}
          onPaste={handlers.paste}
          onRestartTerminal={() => handlers.restartTerminal(workspace)}
          canPaste={Boolean(workspace.sessionId)}
        />
      )}
    </>
  );
});

interface AnchoredPopover {
  top?: number;
  bottom?: number;
  right: number;
  maxHeight: number;
}

const POPOVER_GAP = 6;

type ContextMenuTarget =
  | { kind: "terminal" | "tab" | "pane"; workspaceId: string }
  | { kind: "group"; groupId: string }
  | { kind: "connection"; connectionId: string }
  | { kind: "preset"; presetId: string }
  | { kind: "selection"; range: Range };

interface OpenContextMenu {
  target: ContextMenuTarget;
  anchor: ContextMenuAnchor;
  trigger: Element | null;
}

interface TabSplit {
  id: string;
  target: string;
  zone: TerminalDropZone;
  layout: TerminalLayout;
  valid: boolean;
  reason: string;
}

type PaneDrop =
  | (PaneDropProposal & { kind: "pane" })
  | {
      kind: "tab";
      tabId: string;
      name: string;
      valid: boolean;
      reason: string;
      x: number;
      y: number;
    }
  | { kind: "own-tab"; valid: true; x: number; y: number };

const MOVE_TOWARD_EDGE = "Move toward an edge to split";
const SPLIT_PREVIEW_ID = "split-preview";

const tabSplitCaption: Record<TerminalDropZone, (target: string) => string> = {
  center: (target) => target,
  left: (target) => `Split left of ${target}`,
  right: (target) => `Split right of ${target}`,
  top: (target) => `Split above ${target}`,
  bottom: (target) => `Split below ${target}`,
};
const NEW_TERMINAL_MENU_WIDTH = 320;
const NEW_TERMINAL_MENU_HEIGHT = 520;
const POPOVER_GUTTER = 12;

function anchoredPopoverAt(
  rect: DOMRect,
  width: number,
  preferredHeight: number,
  zoom = 1,
): AnchoredPopover {
  const scale = zoom > 0 ? zoom : 1;
  const below = window.innerHeight - rect.bottom - POPOVER_GAP - POPOVER_GUTTER;
  const above = rect.top - POPOVER_GAP - POPOVER_GUTTER;
  const useAbove = below < preferredHeight * scale && above > below;
  const right = Math.max(
    POPOVER_GUTTER,
    Math.min(window.innerWidth - rect.right, window.innerWidth - width * scale - POPOVER_GUTTER),
  );
  return {
    right: right / scale,
    ...(useAbove
      ? { bottom: (window.innerHeight - rect.top + POPOVER_GAP) / scale }
      : { top: (rect.bottom + POPOVER_GAP) / scale }),
    maxHeight: Math.max(0, Math.min(preferredHeight, (useAbove ? above : below) / scale)),
  };
}

function unscaledRect(element: Element): DOMRect {
  const rect = element.getBoundingClientRect();
  const transform = getComputedStyle(element).transform;
  if (!transform || transform === "none" || typeof DOMMatrixReadOnly === "undefined") return rect;
  const { a: scaleX, d: scaleY } = new DOMMatrixReadOnly(transform);
  if (!scaleX || !scaleY) return rect;
  const width = rect.width / scaleX;
  const height = rect.height / scaleY;
  return new DOMRect(
    rect.left + (rect.width - width) / 2,
    rect.top + (rect.height - height) / 2,
    width,
    height,
  );
}

function cssZoomOf(element: Element | null): number {
  return (element as (Element & { currentCSSZoom?: number }) | null)?.currentCSSZoom ?? 1;
}

export function App() {
  const [remoteShellRequest, setRemoteShellRequest] = useState<{
    connection: SavedConnection;
    split: boolean;
    provisionalId?: string;
    discovery?: Promise<RemoteShellCatalog>;
  } | null>(null);
  const [connections, setConnections] = useState<SavedConnection[]>([]);
  const connectionsRef = useRef(connections);
  connectionsRef.current = connections;
  const [localShells, setLocalShells] = useState<LocalShellProfile[]>([]);
  const [administratorTerminalStatus, setAdministratorTerminalStatus] =
    useState<AdministratorTerminalStatus>("unsupportedWindows");
  const [connectionGroups, setConnectionGroups] = useState<ConnectionGroup[]>([]);
  const [knownTags, setKnownTags] = useState<ConnectionTag[]>([]);
  const [newTerminalMenuOpen, setNewTerminalMenuOpen] = useState(false);
  const [{ workspaces, activeWorkspaceId, terminalGroups, terminalFocusMode }, workspaceSession] =
    useWorkspaceSession(() => setNewTerminalMenuOpen(false));
  const { setWorkspaces, setActiveWorkspaceId, setTerminalGroups } = workspaceSession;
  const [systemdPortFocus, setSystemdPortFocus] = useState<{
    workspaceId: string;
    unit: string;
    target: string;
  } | null>(null);
  useEffect(() => {
    const workspace = workspaces.find((item) => item.id === systemdPortFocus?.workspaceId);
    if (
      systemdPortFocus &&
      (!workspace ||
        !isRemoteWorkspace(workspace) ||
        workspace.view !== "ports" ||
        connectionTargetKey(workspace.connectionSnapshot) !== systemdPortFocus.target)
    )
      setSystemdPortFocus(null);
  }, [workspaces, systemdPortFocus]);
  const [portFocus, setPortFocus] = useState<
    (PublishedPortSelection & { workspaceId: string }) | null
  >(null);
  useEffect(() => {
    if (
      portFocus &&
      workspaces.find((workspace) => workspace.id === portFocus.workspaceId)?.view !== "ports"
    )
      setPortFocus(null);
  }, [workspaces, portFocus]);
  const [settingsContract, setSettingsContract] = useState<SettingsContract | null>(null);
  const [environment, setEnvironment] = useState<EnvironmentInfo | null>(null);
  const clientPlatform = environment?.platform ?? provisionalPlatform;
  useWindowFrame();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsDirty, setSettingsDirty] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [hostSearch, setHostSearch] = useState("");
  const [ungroupedCollapsed, setUngroupedCollapsed] = useState(false);
  const [hostCapabilities, setHostCapabilities] = useState<Record<string, HostCapabilities>>({});
  const [contextMenu, setContextMenu] = useState<OpenContextMenu | null>(null);
  const [contextMenuOpen, setContextMenuOpen] = useState(false);
  const { present: contextMenuPresent, closing: contextMenuClosing } =
    usePopoverExit(contextMenuOpen);
  const openContextMenu = useCallback(
    (target: ContextMenuTarget, anchor: ContextMenuAnchor, trigger: Element | null = null) => {
      setContextMenu({ target, anchor, trigger });
      setContextMenuOpen(true);
    },
    [],
  );
  const contextMenuTrigger = (target: ContextMenuTarget) => ({
    onMouseDown: (event: React.MouseEvent) => {
      if (isContextClick(event)) event.preventDefault();
    },
    onClickCapture: (event: React.MouseEvent) => {
      if (isContextClick(event)) event.stopPropagation();
    },
    onContextMenu: (event: React.MouseEvent) => {
      event.preventDefault();
      openContextMenu(target, contextMenuAnchor(event.nativeEvent, event.currentTarget));
    },
  });
  const [pendingSplit, setPendingSplit] = useState(false);
  const [dialogConnection, setDialogConnection] = useState<SavedConnection | "new" | null>(null);
  const [panelSizes, setPanelSizes] = useState<PanelSizes>({});
  const shellSize = usePanelWidth();
  const compactShell = shellSize.width > 0 && shellSize.width < 860;
  const [navigationOpen, setNavigationOpen] = useState(false);
  const navigationButtonRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const setPanelSize = useCallback((key: string, size: number | null) => {
    setPanelSizes((current) => {
      const next = { ...current };
      if (size === null) delete next[key];
      else next[key] = size;
      return next;
    });
  }, []);
  const panelLayout = useMemo(
    () => ({ sizes: panelSizes, setSize: setPanelSize }),
    [panelSizes, setPanelSize],
  );
  const [splitDirection, setSplitDirection] = useState<TerminalSplitDirection>("vertical");
  const [newTerminalMode, setNewTerminalMode] = useState<"tab" | "split">("tab");
  const [tabSplit, setTabSplit] = useState<TabSplit | null>(null);
  const [pointedSplit, setPointedSplit] = useState<TerminalSplitDirection | null>(null);
  const [scratchpadOpen, setScratchpadOpen] = useState(false);
  const newTerminalButtonRef = useRef<HTMLButtonElement>(null);
  const scratchpadButtonRef = useRef<HTMLButtonElement>(null);
  const { present: newTerminalMenuPresent, closing: newTerminalMenuClosing } =
    usePopoverExit(newTerminalMenuOpen);
  const { present: scratchpadPresent, closing: scratchpadClosing } = usePopoverExit(scratchpadOpen);
  const terminalGroupActiveWorkspaceRef = useRef(new Map<string, string>());
  const closingWorkspaceIdsRef = useRef(new Set<string>());
  const terminalLayoutViewportRef = useRef<HTMLDivElement>(null);
  const terminalLayoutSurfaceRef = useRef<HTMLDivElement>(null);
  const [terminalLayoutViewport, setTerminalLayoutViewport] = useState(() => {
    const unmeasured = { width: Infinity, height: Infinity };
    return { visible: unmeasured, available: unmeasured };
  });
  const [newTerminalMenuAt, setNewTerminalMenuAt] = useState<AnchoredPopover | null>(null);
  const [scratchpadAt, setScratchpadAt] = useState<AnchoredPopover | null>(null);
  const [terminalActivity, setTerminalActivity] = useState<Record<string, "output" | "bell">>({});
  const [terminalProcessing, setTerminalProcessing] = useState<Record<string, boolean>>({});
  const [terminalTitles, setTerminalTitles] = useState<Record<string, string>>({});
  const hostOperations = useSyncExternalStore(hostProcessing.subscribe, hostProcessing.getSnapshot);
  const keySignInConnections = useSyncExternalStore(
    keySignInRequired.subscribe,
    keySignInRequired.getSnapshot,
  );
  const [keySignInTarget, setKeySignInTarget] = useState<SavedConnection | null>(null);
  const [securityTarget, setSecurityTarget] = useState<SavedConnection | null>(null);
  const [terminalFindRequests, setTerminalFindRequests] = useState<Record<string, number>>({});
  const [terminalSearchOpen, setTerminalSearchOpen] = useState<Record<string, boolean>>({});
  const [terminalHasSelection, setTerminalHasSelection] = useState<Record<string, boolean>>({});
  const terminalHandlesRef = useRef(new Map<string, TerminalPaneHandle>());
  const [renameTarget, setRenameTarget] = useState<Workspace | null>(null);
  const [presets, setPresets] = useState<WorkspacePreset[] | null>(null);
  const [presetPrompt, setPresetPrompt] = useState<WorkspacePreset | "new" | null>(null);
  useEffect(() => {
    let current = true;
    api.workspacePresets().then(
      (saved) => current && setPresets(saved),
      (error) => current && setActionError(`Could not load presets: ${errorMessage(error)}`),
    );
    return () => {
      current = false;
    };
  }, []);
  const [renameGroupTarget, setRenameGroupTarget] = useState<TerminalGroup | null>(null);
  const updater = useAppUpdater(
    environment !== null &&
      environment.inAppUpdates !== false &&
      (settingsContract?.current.automaticUpdateChecks ?? true),
  );
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => void;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [workspacePersistenceReady, setWorkspacePersistenceReady] = useState(false);
  const capabilityDetectionsRef = useRef(new Set<string>());

  useEffect(() => {
    let current = true;
    void api.environment().then(
      (value) => current && setEnvironment(value),
      () => current && setEnvironment(emptyEnvironment),
    );
    void Promise.allSettled([
      api.listConnections(),
      api.settingsContract(),
      api.workspaceState(),
      api.listConnectionGroups(),
      api.listConnectionTags(),
      api.listLocalShells(),
    ])
      .then(
        ([
          connectionsResult,
          settingsResult,
          workspaceStateResult,
          groupsResult,
          tagsResult,
          localShellsResult,
        ]) => {
          if (!current) return;
          const localShellCatalog =
            localShellsResult.status === "fulfilled"
              ? localShellsResult.value
              : { profiles: [], administratorStatus: "unsupportedWindows" as const };
          const detectedShells = localShellCatalog.profiles;
          setLocalShells(detectedShells);
          setAdministratorTerminalStatus(localShellCatalog.administratorStatus);
          const startupSettings =
            settingsResult.status === "fulfilled" ? settingsResult.value.current : null;
          let terminalFocusMode = false;
          const restored = restoreWorkspaceState(
            connectionsResult.status === "fulfilled" ? connectionsResult.value : [],
            startupSettings?.restoreTerminalsOnStartup &&
              workspaceStateResult.status === "fulfilled"
              ? workspaceStateResult.value
              : { workspaces: [], activeWorkspaceId: null, terminalLayout: null },
            detectedShells,
          );
          if (startupSettings?.localTerminalMode) {
            const shell = defaultLocalShell(
              offeredLocalShells(detectedShells, startupSettings.hiddenLocalShells ?? []),
              startupSettings.defaultLocalShellId ?? null,
            );
            if (shell) {
              const existing = restored.workspaces.find(
                (workspace) => isLocalWorkspace(workspace) && workspace.shell.id === shell.id,
              );
              const workspace = existing ?? createLocalWorkspace(shell);
              if (!existing) restored.workspaces.push(workspace);
              restored.activeWorkspaceId = workspace.id;
              terminalFocusMode = true;
            }
          }
          if (workspaceStateResult.status === "fulfilled")
            setPanelSizes(restorePanelSizes(workspaceStateResult.value.panelSizes));
          workspaceSession.restore({ ...restored, terminalFocusMode });
          setWorkspacePersistenceReady(
            startupSettings !== null &&
              connectionsResult.status === "fulfilled" &&
              workspaceStateResult.status === "fulfilled",
          );
          if (workspaceStateResult.status === "rejected") {
            setActionError(
              `Could not restore Workspaces: ${errorMessage(workspaceStateResult.reason)}`,
            );
          }
          if (connectionsResult.status === "fulfilled") {
            connectionsRef.current = connectionsResult.value;
            setConnections(connectionsResult.value);
            for (const connection of connectionsResult.value) {
              void api
                .cachedCapabilities(connection.id)
                .then((capabilities) => {
                  if (
                    current &&
                    capabilities &&
                    connectionsRef.current.some(
                      (saved) =>
                        saved.id === connection.id &&
                        connectionTargetKey(saved) === connectionTargetKey(connection),
                    )
                  )
                    rememberCapabilities(capabilities);
                })
                .catch(() => undefined);
            }
          } else {
            setBootError(errorMessage(connectionsResult.reason));
          }
          if (settingsResult.status === "fulfilled") {
            setSettingsContract(settingsResult.value);
          } else {
            setBootError(`Could not load Settings: ${errorMessage(settingsResult.reason)}`);
          }
          if (groupsResult.status === "fulfilled") setConnectionGroups(groupsResult.value);
          else
            setActionError(
              `Could not load connection groups: ${errorMessage(groupsResult.reason)}`,
            );
          if (tagsResult.status === "fulfilled") setKnownTags(tagsResult.value);
          else setActionError(`Could not load connection tags: ${errorMessage(tagsResult.reason)}`);
        },
      )
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, []);

  const activeWorkspace =
    workspaces.find((workspace) => workspace.id === activeWorkspaceId) ?? null;
  const hasActiveWorkspace = activeWorkspace !== null;
  const tabArrangementKey = [
    terminalFocusMode ? "focus" : "normal",
    ...workspaces.map((workspace) => workspace.id),
    ...terminalGroups.map((group) => `${group.id}:${getTerminalLayoutIds(group.layout).join(",")}`),
  ].join("|");
  const activeTerminalEnded =
    activeWorkspace?.state === "disconnected" || activeWorkspace?.state === "error";
  const activeRemoteWorkspace =
    activeWorkspace && isRemoteWorkspace(activeWorkspace) ? activeWorkspace : null;
  const activeConnection = activeRemoteWorkspace?.connectionSnapshot ?? null;
  const windowsWorkspace =
    !!activeRemoteWorkspace &&
    ((!!activeRemoteWorkspace.remoteShell &&
      !activeRemoteWorkspace.remoteShell.id.startsWith("macos:")) ||
      hostCapabilities[activeRemoteWorkspace.connectionId]?.osId === "windows");
  const macosWorkspace =
    !!activeRemoteWorkspace &&
    (activeRemoteWorkspace.remoteShell?.id.startsWith("macos:") ||
      hostCapabilities[activeRemoteWorkspace.connectionId]?.osId === "macos");
  const offeredNavigation =
    activeWorkspace && (isLocalWorkspace(activeWorkspace) || isContainerWorkspace(activeWorkspace))
      ? navigation.filter((item) => item.id === "terminal")
      : windowsWorkspace
        ? navigation
            .filter((item) =>
              ["terminal", "files", "services", "ports", "docker", "logs"].includes(item.id),
            )
            .map((item) => (item.id === "services" ? { ...item, label: "Services" } : item))
        : macosWorkspace
          ? navigation.map((item) =>
              item.id === "services" ? { ...item, label: "Services" } : item,
            )
          : navigation;
  const activeSavedConnection = activeRemoteWorkspace
    ? (connections.find((connection) => connection.id === activeRemoteWorkspace.connectionId) ??
      null)
    : null;
  useFileDrop(
    workspaces.some(isRemoteWorkspace),
    (id, folder, paths) => {
      const workspace = workspaces.find((item) => item.id === id);
      if (!workspace || !isRemoteWorkspace(workspace) || workspace.container || settingsOpen)
        return;
      uploadFiles(workspace.connectionSnapshot, folder, paths);
      if (workspace.view !== "files") {
        exitTerminalFocus();
        setActiveWorkspaceId(id);
        updateRemoteWorkspace(id, { view: "files" });
      }
    },
    setActionError,
  );
  const offeredShells = offeredLocalShells(
    localShells,
    settingsContract?.current.hiddenLocalShells ?? [],
  );
  const canOpenNewTerminal =
    connections.length > 0 || offeredShells.length > 0 || !!presets?.length;
  const standardLocalShells = offeredShells.filter((shell) => !shell.elevated);
  const administratorLocalShells = offeredShells.filter((shell) => shell.elevated);
  const administratorGroupOffered =
    administratorLocalShells.length > 0 ||
    needsAdministratorSetup(
      localShells,
      settingsContract?.current.hiddenLocalShells ?? [],
      administratorTerminalStatus,
    );
  const activeTerminalGroup = terminalFocusMode
    ? terminalGroupForWorkspace(terminalGroups, activeWorkspaceId)
    : null;
  const activeTerminalIds = activeTerminalGroup
    ? getTerminalLayoutIds(activeTerminalGroup.layout)
    : [];
  const terminalSplitMode = activeTerminalGroup !== null && activeTerminalIds.length > 1;
  const visibleTerminalIds =
    terminalFocusMode && activeTerminalGroup
      ? activeTerminalIds
      : activeWorkspace
        ? [activeWorkspace.id]
        : [];
  const groupedWorkspaceIds = new Set(
    terminalGroups.flatMap((group) => getTerminalLayoutIds(group.layout)),
  );
  const ungroupedWorkspaces = workspaces.filter(
    (workspace) => !groupedWorkspaceIds.has(workspace.id),
  );
  const { visible: visibleTerminalSpace, available: availableTerminalSpace } =
    terminalLayoutViewport;
  const terminalGeometry =
    terminalSplitMode && activeTerminalGroup
      ? getTerminalLayoutSurface(
          activeTerminalGroup.layout,
          visibleTerminalSpace,
          availableTerminalSpace,
        )
      : { panes: {}, dividers: [], viewport: visibleTerminalSpace };
  const terminalPaneRects = terminalGeometry.panes;
  const terminalSurfaceScrolls =
    terminalGeometry.viewport.width > visibleTerminalSpace.width ||
    terminalGeometry.viewport.height > visibleTerminalSpace.height;
  useTerminalLayoutMotion(
    terminalLayoutSurfaceRef,
    JSON.stringify(activeTerminalGroup?.layout ?? activeWorkspaceId, (key, value) =>
      key === "ratio" ? undefined : value,
    ),
    `${visibleTerminalSpace.width}:${visibleTerminalSpace.height}:${availableTerminalSpace.width}:${availableTerminalSpace.height}:${terminalFocusMode}`,
    JSON.stringify(activeTerminalGroup?.layout ?? activeWorkspaceId),
  );
  useEffect(() => {
    if (!navigationOpen || !compactShell) return;
    const sidebar = sidebarRef.current;
    const items = () =>
      [
        ...(sidebar?.querySelectorAll<HTMLElement>(
          "button:not(:disabled), input, [tabindex='0']",
        ) ?? []),
      ].filter((node) => node.getClientRects().length > 0);
    items()[0]?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.target instanceof Element && event.target.closest("[data-app-popover]")) return;
      if (event.key === "Escape") {
        event.preventDefault();
        setNavigationOpen(false);
        navigationButtonRef.current?.focus();
      }
      if (event.key !== "Tab") return;
      const elements = items();
      const first = elements[0];
      const last = elements.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", keydown);
    return () => document.removeEventListener("keydown", keydown);
  }, [compactShell, navigationOpen]);
  useEffect(() => {
    setNavigationOpen(false);
  }, [activeWorkspaceId, activeWorkspace?.view, settingsOpen, terminalFocusMode]);
  const existingSplitCandidates = terminalFocusMode
    ? ungroupedWorkspaces.filter((workspace) => workspace.id !== activeWorkspaceId)
    : [];
  const persistedSession = settingsContract?.current.restoreTerminalsOnStartup
    ? { workspaces, activeWorkspaceId, terminalGroups }
    : emptyWorkspaceSession;
  useWorkspacePersistence({
    ...persistedSession,
    ready: workspacePersistenceReady,
    panelSizes,
    onError: setActionError,
  });

  useEffect(() => {
    if (!activeWorkspaceId || activeWorkspace?.view !== "terminal") return;
    setTerminalActivity((current) => {
      if (!current[activeWorkspaceId]) return current;
      const next = { ...current };
      delete next[activeWorkspaceId];
      return next;
    });
  }, [activeWorkspaceId, activeWorkspace?.view]);

  useEffect(() => {
    const group = terminalGroupForWorkspace(terminalGroups, activeWorkspaceId);
    if (group && activeWorkspaceId) {
      terminalGroupActiveWorkspaceRef.current.set(group.id, activeWorkspaceId);
    }
  }, [activeWorkspaceId, terminalGroups]);

  const rememberTerminalSpace = useCallback((...sizes: [number, number, number, number]) => {
    // Display scaling yields fractional boxes; rounding up overflows the clipped edge.
    const [width, height, outerWidth, outerHeight] = sizes.map(Math.floor);
    setTerminalLayoutViewport((current) =>
      current.visible.width === width &&
      current.visible.height === height &&
      current.available.width === outerWidth &&
      current.available.height === outerHeight
        ? current
        : { visible: { width, height }, available: { width: outerWidth, height: outerHeight } },
    );
  }, []);
  // Focus Mode changes the space at once. Split panes must take their new size in the same
  // update, before the transition starts, or their lines wrap again partway through it.
  useLayoutEffect(() => {
    const element = terminalLayoutViewportRef.current;
    if (!element) return;
    rememberTerminalSpace(
      element.clientWidth,
      element.clientHeight,
      element.offsetWidth,
      element.offsetHeight,
    );
  }, [loading, hasActiveWorkspace, terminalFocusMode, rememberTerminalSpace]);
  useEffect(() => {
    const element = terminalLayoutViewportRef.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const outer = entry.borderBoxSize?.[0];
      rememberTerminalSpace(
        entry.contentRect.width,
        entry.contentRect.height,
        outer?.inlineSize ?? element.offsetWidth,
        outer?.blockSize ?? element.offsetHeight,
      );
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [loading, hasActiveWorkspace, rememberTerminalSpace]);

  useEffect(() => {
    function replaceNativeMenu(event: MouseEvent) {
      if (event.defaultPrevented || keepsNativeContextMenu(event.target)) return;
      event.preventDefault();
      const selection = document.getSelection();
      if (
        selection &&
        !selection.isCollapsed &&
        event.target instanceof Element &&
        selection.containsNode(event.target, true)
      )
        openContextMenu(
          { kind: "selection", range: selection.getRangeAt(0).cloneRange() },
          contextMenuAnchor(event, event.target),
        );
    }
    document.addEventListener("contextmenu", replaceNativeMenu);
    return () => document.removeEventListener("contextmenu", replaceNativeMenu);
  }, [openContextMenu]);

  useEffect(() => {
    if (!newTerminalMenuOpen) return;
    function pointerDown(event: MouseEvent) {
      const target = event.target;
      if (target instanceof Element && target.closest("[data-new-terminal-menu], .context-menu"))
        return;
      setNewTerminalMenuOpen(false);
    }
    function dismissOnResize() {
      setNewTerminalMenuOpen(false);
      newTerminalButtonRef.current?.focus();
    }
    document.addEventListener("mousedown", pointerDown);
    window.addEventListener("resize", dismissOnResize);
    return () => {
      document.removeEventListener("mousedown", pointerDown);
      window.removeEventListener("resize", dismissOnResize);
    };
  }, [newTerminalMenuOpen]);

  useEffect(() => {
    if (settingsOpen || activeWorkspace?.view !== "terminal") setScratchpadOpen(false);
  }, [settingsOpen, activeWorkspace?.view]);

  useLayoutEffect(() => {
    if (!scratchpadOpen || settingsOpen || activeWorkspace?.view !== "terminal") return;
    const position = () => {
      const button = scratchpadButtonRef.current;
      const rect = button ? unscaledRect(button) : null;
      if (rect)
        setScratchpadAt(anchoredPopoverAt(rect, Math.min(360, window.innerWidth - 40), 460));
    };
    position();
    window.addEventListener("resize", position);
    return () => window.removeEventListener("resize", position);
  }, [
    scratchpadOpen,
    settingsOpen,
    activeWorkspace?.view,
    activeWorkspace?.id,
    terminalFocusMode,
    shellSize.width,
  ]);

  useLayoutEffect(() => {
    if (!newTerminalMenuOpen) return;
    const button = newTerminalButtonRef.current;
    const rect = button ? unscaledRect(button) : null;
    if (rect)
      setNewTerminalMenuAt(
        anchoredPopoverAt(
          rect,
          NEW_TERMINAL_MENU_WIDTH,
          NEW_TERMINAL_MENU_HEIGHT,
          cssZoomOf(newTerminalButtonRef.current),
        ),
      );
  }, [newTerminalMenuOpen, terminalFocusMode]);

  const connectionSections = useMemo(
    () =>
      hostSearch.trim()
        ? []
        : organizeConnections(connections, connectionGroups, ungroupedCollapsed),
    [connections, connectionGroups, hostSearch, ungroupedCollapsed],
  );
  const matchingConnections = useMemo(
    () => (hostSearch.trim() ? searchConnections(connections, connectionGroups, hostSearch) : null),
    [connections, connectionGroups, hostSearch],
  );

  const connectionSessionStates = useMemo(() => {
    const priority: ConnectionState[] = ["connected", "connecting", "error", "disconnected"];
    const map: Record<string, ConnectionState> = {};
    for (const workspace of workspaces) {
      if (!isRemoteWorkspace(workspace) || workspace.container) continue;
      const current = map[workspace.connectionId];
      if (!current || priority.indexOf(workspace.state) < priority.indexOf(current)) {
        map[workspace.connectionId] = workspace.state;
      }
    }
    return map;
  }, [workspaces]);

  const processingConnections = new Set(hostOperations);
  for (const workspace of workspaces) {
    if (
      isRemoteWorkspace(workspace) &&
      !workspace.container &&
      (terminalProcessing[workspace.id] || workspace.state === "connecting")
    ) {
      processingConnections.add(workspace.connectionId);
    }
  }

  function workspaceProcessing(workspace: Workspace) {
    return (
      workspace.state === "connecting" ||
      !!terminalProcessing[workspace.id] ||
      (isRemoteWorkspace(workspace) &&
        !workspace.container &&
        hostOperations.has(workspace.connectionId))
    );
  }

  function workspaceStatus(workspace: Workspace) {
    return `${terminalStateLabel(workspace)}${workspaceProcessing(workspace) && workspace.state !== "connecting" ? ", processing" : ""}`;
  }

  function connectionStatus(connectionId: string) {
    const state = connectionSessionStates[connectionId];
    return `${state ? `Terminal ${state}` : "No open terminal"}${processingConnections.has(connectionId) ? ", processing" : ""}`;
  }

  function updateWorkspace(id: string, patch: WorkspacePatch) {
    setWorkspaces((current) =>
      current.map((workspace) => (workspace.id === id ? { ...workspace, ...patch } : workspace)),
    );
  }

  function moveTabTo(id: string, targetSlot: number) {
    setWorkspaces((current) => {
      if (!terminalFocusMode) {
        const from = current.findIndex((workspace) => workspace.id === id);
        if (from < 0) return current;
        const to = Math.max(0, Math.min(targetSlot, current.length - 1));
        if (to === from) return current;
        const next = current.filter((workspace) => workspace.id !== id);
        next.splice(to, 0, current[from]);
        return next;
      }
      const blocks = focusModeTabBlocks(current, terminalGroups);
      const from = blocks.findIndex((block) => block.id === id);
      if (from < 0) return current;
      const to = Math.max(0, Math.min(targetSlot, blocks.length - 1));
      if (to === from) return current;
      const [moved] = blocks.splice(from, 1);
      blocks.splice(to, 0, moved);
      const next = blocks.flatMap((block) => block.members);
      return next.length === current.length ? next : current;
    });
  }

  function updateRemoteWorkspace(id: string, patch: Partial<Omit<RemoteWorkspace, "kind">>) {
    setWorkspaces((current) =>
      current.map((workspace) =>
        workspace.id === id && isRemoteWorkspace(workspace)
          ? { ...workspace, ...patch }
          : workspace,
      ),
    );
  }

  function closeSettings(after: () => void = () => {}): boolean {
    if (settingsOpen && settingsDirty) {
      setConfirmState({
        title: "Discard changes?",
        message: "Discard unsaved Settings changes?",
        confirmLabel: "Discard",
        danger: true,
        onConfirm: () => {
          setSettingsDirty(false);
          setSettingsOpen(false);
          after();
        },
      });
      return false;
    }
    setSettingsDirty(false);
    setSettingsOpen(false);
    after();
    return true;
  }

  function enterTerminalFocus() {
    if (!activeWorkspace || settingsOpen || activeWorkspace.view !== "terminal") return;
    workspaceSession.setTerminalFocusMode(true);
  }

  function exitTerminalFocus() {
    workspaceSession.setTerminalFocusMode(false);
  }

  function selectTerminalGroup(group: TerminalGroup) {
    const ids = getTerminalLayoutIds(group.layout);
    const remembered = terminalGroupActiveWorkspaceRef.current.get(group.id);
    const nextId = remembered && ids.includes(remembered) ? remembered : ids[0];
    if (!nextId) return;
    terminalGroupActiveWorkspaceRef.current.set(group.id, nextId);
    setActiveWorkspaceId(nextId);
    setNewTerminalMenuOpen(false);
  }

  function selectWorkspaceTab(workspace: Workspace) {
    closeSettings(() => {
      setActiveWorkspaceId(workspace.id);
      if (terminalFocusMode) {
        const group = terminalGroupForWorkspace(terminalGroups, workspace.id);
        if (group) terminalGroupActiveWorkspaceRef.current.set(group.id, workspace.id);
      }
    });
  }

  function splitWithExistingTerminal(workspace: Workspace, direction = splitDirection) {
    if (!activeWorkspace || !terminalFocusMode) return;
    const groupId = activeTerminalGroup?.id ?? crypto.randomUUID();
    setTerminalGroups((current) =>
      activeTerminalGroup
        ? current.map((item) =>
            item.id === activeTerminalGroup.id
              ? {
                  ...item,
                  layout: splitTerminalLayout(
                    item.layout,
                    activeWorkspace.id,
                    workspace.id,
                    direction,
                  ),
                }
              : item,
          )
        : [
            ...current,
            {
              id: groupId,
              name: nextTerminalGroupName(current),
              layout: splitTerminalLayout(
                createTerminalLayout(activeWorkspace.id),
                activeWorkspace.id,
                workspace.id,
                direction,
              ),
            },
          ],
    );
    terminalGroupActiveWorkspaceRef.current.set(groupId, workspace.id);
    setActiveWorkspaceId(workspace.id);
    setNewTerminalMenuOpen(false);
  }

  function updateServicesCache(id: string, servicesCache: CachedList<SystemdUnit>) {
    updateRemoteWorkspace(id, { servicesCache });
  }

  function updateContainersCache(id: string, containersCache: CachedList<DockerContainer>) {
    updateRemoteWorkspace(id, { containersCache });
  }

  function updatePortsCache(id: string, portsCache: CachedList<ListeningSocket>) {
    updateRemoteWorkspace(id, { portsCache });
  }

  function updateContainerDetailsCache(
    id: string,
    containerId: string,
    details: CachedValue<DockerContainerDetails>,
  ) {
    setWorkspaces((current) =>
      current.map((workspace) =>
        workspace.id === id && isRemoteWorkspace(workspace)
          ? {
              ...workspace,
              containerDetailsCache: { ...workspace.containerDetailsCache, [containerId]: details },
            }
          : workspace,
      ),
    );
  }

  function rememberCapabilities(capabilities: HostCapabilities) {
    setHostCapabilities((current) => ({
      ...current,
      [capabilities.connectionId]: capabilities,
    }));
  }

  function openKeySignIn(connectionId: string) {
    const connection = connectionsRef.current.find((item) => item.id === connectionId);
    if (connection) setKeySignInTarget(connection);
  }

  function keySignInSucceeded(setup: KeySignInSetup) {
    const id = setup.connection.id;
    keySignInRequired.clear(id);
    const previous = connectionsRef.current.find((connection) => connection.id === id);
    saveConnection(setup.connection);
    if (!previous || connectionTargetKey(previous) === connectionTargetKey(setup.connection)) {
      void api
        .refreshCapabilities(id)
        .then(rememberCapabilities)
        .catch(() => undefined);
    }
  }

  function detectConnectionCapabilities(connectionId: string) {
    if (capabilityDetectionsRef.current.has(connectionId)) return;
    capabilityDetectionsRef.current.add(connectionId);
    const target = connectionsRef.current.find((connection) => connection.id === connectionId);
    void detectHostCapabilities(api, connectionId)
      .then((capabilities) => {
        const current = connectionsRef.current.find((connection) => connection.id === connectionId);
        if (target && current && connectionTargetKey(target) === connectionTargetKey(current))
          rememberCapabilities(capabilities);
      })
      .catch(() => undefined)
      .finally(() => {
        capabilityDetectionsRef.current.delete(connectionId);
        const current = connectionsRef.current.find((connection) => connection.id === connectionId);
        if (target && current && connectionTargetKey(target) !== connectionTargetKey(current)) {
          detectConnectionCapabilities(connectionId);
        }
      });
  }

  function openLogs(id: string, logSource: LogSourceSelection) {
    updateRemoteWorkspace(id, { view: "logs", logSource });
  }

  function openSystemd(id: string, unit: string) {
    const workspace = workspaces.find((item) => item.id === id);
    if (!workspace || !isRemoteWorkspace(workspace)) return;
    updateRemoteWorkspace(id, {
      view: "services",
      systemdSelectionId: unit,
      systemdExplorer: navigateSystemdExplorer(
        workspace.systemdExplorer,
        workspace.systemdSelectionId,
        unit,
      ),
    });
  }

  function splitWithNewWorkspace(workspace: Workspace) {
    if (!activeWorkspace || !terminalFocusMode) return;
    setWorkspaces((current) => [...current, workspace]);
    const groupId = activeTerminalGroup?.id ?? crypto.randomUUID();
    setTerminalGroups((current) =>
      activeTerminalGroup
        ? current.map((item) =>
            item.id === activeTerminalGroup.id
              ? {
                  ...item,
                  layout: splitTerminalLayout(
                    item.layout,
                    activeWorkspace.id,
                    workspace.id,
                    splitDirection,
                  ),
                }
              : item,
          )
        : [
            ...current,
            {
              id: groupId,
              name: nextTerminalGroupName(current),
              layout: splitTerminalLayout(
                createTerminalLayout(activeWorkspace.id),
                activeWorkspace.id,
                workspace.id,
                splitDirection,
              ),
            },
          ],
    );
    terminalGroupActiveWorkspaceRef.current.set(groupId, workspace.id);
    setActiveWorkspaceId(workspace.id);
    setNewTerminalMenuOpen(false);
  }

  function removeTerminalGroup(groupId: string) {
    if (!terminalGroups.some((group) => group.id === groupId)) return;
    terminalGroupActiveWorkspaceRef.current.delete(groupId);
    setTerminalGroups((current) => deleteTerminalGroup(current, groupId));
  }

  function confirmUngroup(group: TerminalGroup) {
    setConfirmState({
      title: "Ungroup terminals",
      message: `Ungroup “${group.name}”? Its terminals will stay open as separate tabs.`,
      confirmLabel: "Ungroup",
      onConfirm: () => removeTerminalGroup(group.id),
    });
  }

  function openConnection(connection: SavedConnection, forceNew = false, split = false) {
    closeSettings(() => {
      if (!forceNew && !split) {
        const existing = [...workspaces]
          .reverse()
          .find(
            (workspace) =>
              isRemoteWorkspace(workspace) &&
              workspace.connectionId === connection.id &&
              !workspace.container,
          );
        if (existing) {
          setActiveWorkspaceId(existing.id);
          return;
        }
      }
      const osId = hostCapabilities[connection.id]?.osId;
      if (osId !== "windows" && osId !== "macos") {
        const workspace = createRemoteWorkspace(connection);
        if (!osId) provisionalTerminals.start(workspace.id, connection.id);
        if (split) splitWithNewWorkspace(workspace);
        else openWorkspace(workspace);
      } else {
        setNewTerminalMenuOpen(false);
        setRemoteShellRequest({ connection, split });
      }
    });
  }

  const provisionalTerminals = useProvisionalTerminals({
    capabilities: rememberCapabilities,
    choose(workspaceId, discovery) {
      const workspace = workspaceSession
        .current()
        .workspaces.find((item) => item.id === workspaceId);
      if (!workspace || !isRemoteWorkspace(workspace)) return;
      const connection =
        connectionsRef.current.find((item) => item.id === workspace.connectionId) ??
        workspace.connectionSnapshot;
      setNewTerminalMenuOpen(false);
      setRemoteShellRequest({ connection, split: false, provisionalId: workspaceId, discovery });
    },
    close(workspaceId) {
      void performCloseWorkspaces([workspaceId]);
    },
  });

  function closeRemoteShellRequest() {
    const provisionalId = remoteShellRequest?.provisionalId;
    setRemoteShellRequest(null);
    if (provisionalId) provisionalTerminals.choice(provisionalId, "cancel");
  }

  function selectRemoteShell(shell: RemoteShellProfile | null) {
    if (!remoteShellRequest) return;
    const provisionalId = remoteShellRequest.provisionalId;
    if (provisionalId) {
      setRemoteShellRequest(null);
      const step = provisionalTerminals.choice(provisionalId, shell ? "shell" : "default");
      const workspace = workspaceSession
        .current()
        .workspaces.find((item) => item.id === provisionalId);
      if (step?.kind === "keep" && workspace && isRemoteWorkspace(workspace)) {
        updateRemoteWorkspace(provisionalId, {
          remoteShell: shell ?? undefined,
          connectRequested: true,
          restored: false,
          reconnectToken: workspace.reconnectToken + 1,
        });
      }
      return;
    }
    const workspace = createRemoteWorkspace(remoteShellRequest.connection, shell);
    if (remoteShellRequest.split) splitWithNewWorkspace(workspace);
    else openWorkspace(workspace);
    setRemoteShellRequest(null);
  }

  function openContainerTerminal(host: RemoteWorkspace, container: DockerContainer) {
    updateRemoteWorkspace(host.id, { containerSelectionId: container.id });
    const existing = workspaces.find(
      (workspace) =>
        isContainerWorkspace(workspace) &&
        workspace.connectionId === host.connectionId &&
        workspace.container.id === container.id,
    );
    if (existing) {
      selectWorkspaceTab(existing);
      return;
    }
    const workspace = createContainerWorkspace(host.connectionSnapshot, container);
    setWorkspaces((current) => {
      let after = current.length - 1;
      for (let index = current.length - 1; index >= 0; index -= 1) {
        const item = current[index];
        if (isRemoteWorkspace(item) && item.connectionId === host.connectionId) {
          after = index;
          break;
        }
      }
      return [...current.slice(0, after + 1), workspace, ...current.slice(after + 1)];
    });
    setActiveWorkspaceId(workspace.id);
  }

  function openLocalShell(shell: LocalShellProfile) {
    closeSettings(() => openWorkspace(createLocalWorkspace(shell)));
  }

  function openWorkspace(workspace: Workspace) {
    setWorkspaces((current) => [...current, workspace]);
    setActiveWorkspaceId(workspace.id);
  }

  function openNewTerminalMenu(mode: "tab" | "split" = "tab") {
    if (newTerminalMenuOpen) {
      setNewTerminalMenuOpen(false);
      return;
    }
    setNewTerminalMode(mode);
    setPointedSplit(null);
    const button = newTerminalButtonRef.current;
    const rect = button ? unscaledRect(button) : null;
    if (rect) {
      setNewTerminalMenuAt(
        anchoredPopoverAt(
          rect,
          NEW_TERMINAL_MENU_WIDTH,
          NEW_TERMINAL_MENU_HEIGHT,
          cssZoomOf(newTerminalButtonRef.current),
        ),
      );
    }
    setNewTerminalMenuOpen(true);
    void api
      .listLocalShells()
      .then((catalog) => {
        setLocalShells(catalog.profiles);
        setAdministratorTerminalStatus(catalog.administratorStatus);
        if (
          !connections.length &&
          !presets?.length &&
          !workspaces.length &&
          !offeredLocalShells(catalog.profiles, settingsContract?.current.hiddenLocalShells ?? [])
            .length
        ) {
          setActionError(
            "No enabled local terminals are available. Check installed shells and Settings.",
          );
          setNewTerminalMenuOpen(false);
        }
      })
      .catch((error) => setActionError(`Could not refresh local shells: ${errorMessage(error)}`));
  }

  const splitTargetGroups: TerminalTargetGroup[] = [
    {
      label: "Existing terminals",
      options: existingSplitCandidates.map((workspace) => ({
        id: workspace.id,
        label: activityLabel(workspace),
        icon: workspaceMark(workspace),
        onSelect: () => splitWithExistingTerminal(workspace),
      })),
    },
    {
      label: "New local terminal",
      options: standardLocalShells.map((shell) => ({
        id: shell.id,
        label: shell.label,
        icon: <LocalShellIcon kind={shell.kind} profileId={shell.id} elevated={shell.elevated} />,
        onSelect: () => splitWithNewWorkspace(createLocalWorkspace(shell)),
      })),
    },
    {
      label: "Run as administrator",
      options: administratorLocalShells.map((shell) => ({
        id: shell.id,
        label: shell.label,
        icon: <LocalShellIcon kind={shell.kind} profileId={shell.id} elevated={shell.elevated} />,
        onSelect: () => splitWithNewWorkspace(createLocalWorkspace(shell)),
      })),
    },
    {
      label: "New from Saved Connections",
      options: connections.map((connection) => ({
        id: connection.id,
        label: connection.displayName,
        detail: connectionTarget(connection),
        icon: (
          <ConnectionIcon
            icon={connection.icon}
            osId={hostCapabilities[connection.id]?.osId}
            osName={hostCapabilities[connection.id]?.osName}
          />
        ),
        onSelect: () => openConnection(connection, true, true),
      })),
    },
  ];
  const canSplitTerminal = splitTargetGroups.some((group) => group.options.length > 0);
  const splitAvailable = terminalFocusMode && activeWorkspace?.view === "terminal";
  const splitting = splitAvailable && newTerminalMode === "split";
  const openPendingSplit = useEffectEvent(() => {
    setPendingSplit(false);
    openNewTerminalMenu("split");
  });
  useEffect(() => {
    if (pendingSplit && splitAvailable) openPendingSplit();
  }, [pendingSplit, splitAvailable]);

  const visibleLayout =
    activeTerminalGroup?.layout ??
    (activeWorkspace ? createTerminalLayout(activeWorkspace.id) : null);

  function paneZoneAt(x: number, y: number, skip?: string) {
    if (!splitAvailable || !activeWorkspace) return null;
    const bounds = terminalLayoutSurfaceRef.current?.getBoundingClientRect();
    if (!bounds || bounds.width <= 0 || bounds.height <= 0) return null;
    const left = ((x - bounds.left) / bounds.width) * 100;
    const top = ((y - bounds.top) / bounds.height) * 100;
    const panes: Record<string, TerminalPaneRect> = activeTerminalGroup
      ? terminalPaneRects
      : { [activeWorkspace.id]: { left: 0, top: 0, width: 100, height: 100 } };
    for (const [target, rect] of Object.entries(panes)) {
      if (target === skip) continue;
      const zone = terminalDropZone(
        (left - rect.left) / rect.width,
        (top - rect.top) / rect.height,
      );
      if (zone) return { target, zone };
    }
    return null;
  }

  function tabSplitAt(id: string, x: number, y: number): TabSplit | null {
    const over = paneZoneAt(x, y);
    if (!over || !visibleLayout) return null;
    const { target, zone } = over;
    if (zone === "center")
      return { id, target, zone, layout: visibleLayout, valid: false, reason: MOVE_TOWARD_EDGE };
    const next = insertTerminalBeside(visibleLayout, id, target, zone);
    return {
      id,
      target,
      zone,
      layout: next,
      valid: next !== visibleLayout && terminalLayoutFits(next, availableTerminalSpace),
      reason: NOT_ENOUGH_ROOM,
    };
  }

  function menuSplitPreview(): TabSplit | null {
    const direction = pointedSplit ?? (splitting ? splitDirection : null);
    if (!newTerminalMenuOpen || !splitAvailable || !activeWorkspace || !visibleLayout || !direction)
      return null;
    const target = activeWorkspace.id;
    const layout = splitTerminalLayout(visibleLayout, target, SPLIT_PREVIEW_ID, direction);
    const { panes } = getTerminalLayoutSurface(
      layout,
      visibleTerminalSpace,
      availableTerminalSpace,
    );
    const beside = panes[SPLIT_PREVIEW_ID].left > panes[target].left + 0.01;
    return {
      id: SPLIT_PREVIEW_ID,
      target,
      zone: beside ? "right" : "bottom",
      layout,
      valid: true,
      reason: "",
    };
  }

  function paneDropAt(source: string, x: number, y: number): PaneDrop | null {
    const session = workspaceSession.current();
    const home = terminalGroupForWorkspace(session.terminalGroups, source);
    if (!home || !splitAvailable) return null;
    const over = document.elementFromPoint(x, y);
    const strip = over?.closest(".session-tabs");
    if (strip) {
      const tab = over?.closest<HTMLElement>("[data-tab-id]");
      const y = strip.getBoundingClientRect().bottom;
      if (!tab) return { kind: "own-tab", valid: true, x, y };
      const tabId = tab.dataset.tabId!;
      const bounds = tab.getBoundingClientRect();
      const layout = movedPaneLayout(session, source, { kind: "tab", tabId });
      const member = workspaces.find((item) => item.id === tabId);
      const name = member
        ? workspaceDisplayLabel(member, workspaces)
        : (terminalGroups.find((group) => group.id === tabId)?.name ?? "");
      return {
        kind: "tab",
        tabId,
        name,
        valid: !!layout && terminalLayoutFits(layout, availableTerminalSpace),
        reason: tabId === home.id ? `Already in ${name}` : NOT_ENOUGH_ROOM,
        x: bounds.left + bounds.width / 2,
        y,
      };
    }
    const pane = paneZoneAt(x, y, source);
    if (!pane || !visibleLayout) return null;
    const { target, zone } = pane;
    if (home.id === activeTerminalGroup?.id)
      return {
        kind: "pane",
        ...proposePaneDrop(home.layout, source, target, zone, availableTerminalSpace),
      };
    if (zone === "center")
      return {
        kind: "pane",
        target,
        zone,
        layout: visibleLayout,
        valid: false,
        reason: MOVE_TOWARD_EDGE,
      };
    const layout = movedPaneLayout(session, source, { kind: "beside", target, edge: zone });
    return {
      kind: "pane",
      target,
      zone,
      layout: layout ?? visibleLayout,
      valid: !!layout && terminalLayoutFits(layout, availableTerminalSpace),
      reason: NOT_ENOUGH_ROOM,
    };
  }

  function focusPane(id: string) {
    setActiveWorkspaceId(id);
    requestAnimationFrame(() => terminalHandlesRef.current.get(id)?.focus());
  }

  function relocatePane(source: string, destination: PaneDestination) {
    const newGroupId = crypto.randomUUID();
    workspaceSession.commit((session) => movePane(session, source, destination, newGroupId));
    focusPane(source);
  }

  const paneDragOrigin = useRef<string | null>(null);
  const { drag: paneDrag, grab: grabPane } = usePaneDrag<PaneDrop>(
    {
      start() {
        paneDragOrigin.current = workspaceSession.current().activeWorkspaceId;
        setNewTerminalMenuOpen(false);
      },
      dropAt: paneDropAt,
      heldTab: (drop) => (drop?.kind === "tab" && !tabIsOpen(drop.tabId) ? drop.tabId : null),
      openTab(tabId) {
        const group = terminalGroups.find((item) => item.id === tabId);
        if (group) selectTerminalGroup(group);
        else setActiveWorkspaceId(tabId);
      },
      drop(source, drop) {
        if (!drop?.valid) focusPane(source);
        else if (drop.kind === "tab") relocatePane(source, { kind: "tab", tabId: drop.tabId });
        else if (drop.kind === "own-tab") relocatePane(source, { kind: "own-tab" });
        else if (getTerminalLayoutIds(visibleLayout!).includes(source)) {
          setTerminalGroups((groups) =>
            groups.map((group) =>
              group.id === activeTerminalGroup?.id ? { ...group, layout: drop.layout } : group,
            ),
          );
          focusPane(source);
        } else if (drop.zone !== "center")
          relocatePane(source, { kind: "beside", target: drop.target, edge: drop.zone });
      },
      cancel() {
        const origin = paneDragOrigin.current;
        if (workspaceSession.current().workspaces.some((workspace) => workspace.id === origin))
          setActiveWorkspaceId(origin);
      },
    },
    tabArrangementKey,
  );

  function tabIsOpen(tabId: string) {
    return tabId === (activeTerminalGroup?.id ?? activeWorkspaceId);
  }

  function splitWithDraggedTab(id: string, x: number, y: number) {
    const split = tabSplitAt(id, x, y);
    setTabSplit(null);
    if (!split?.valid) return;
    const groupId = activeTerminalGroup?.id ?? crypto.randomUUID();
    setTerminalGroups((current) =>
      activeTerminalGroup
        ? current.map((item) =>
            item.id === activeTerminalGroup.id ? { ...item, layout: split.layout } : item,
          )
        : [...current, { id: groupId, name: nextTerminalGroupName(current), layout: split.layout }],
    );
    terminalGroupActiveWorkspaceRef.current.set(groupId, id);
    setActiveWorkspaceId(id);
  }

  const tabDragOut: TabDragOut = {
    accepts: (id) => existingSplitCandidates.some((workspace) => workspace.id === id),
    move: (id, x, y) => setTabSplit(tabSplitAt(id, x, y)),
    drop: splitWithDraggedTab,
    cancel: () => setTabSplit(null),
  };

  const sidebarHidden = terminalFocusMode || compactShell;
  const connectionsInMenu = sidebarHidden || !offeredShells.length ? connections : [];
  const newTerminalGroups: TerminalTargetGroup[] = [
    {
      label: "Local terminals",
      options: standardLocalShells.map((shell) => ({
        id: shell.id,
        label: shell.label,
        icon: <LocalShellIcon kind={shell.kind} profileId={shell.id} elevated={shell.elevated} />,
        onSelect: () => {
          setNewTerminalMenuOpen(false);
          openLocalShell(shell);
        },
      })),
    },
    {
      label: "Run as administrator",
      options: administratorLocalShells.map((shell) => ({
        id: shell.id,
        label: shell.label,
        icon: <LocalShellIcon kind={shell.kind} profileId={shell.id} elevated={shell.elevated} />,
        onSelect: () => {
          setNewTerminalMenuOpen(false);
          openLocalShell(shell);
        },
      })),
    },
    {
      label: "Presets",
      options: [
        ...(presets ?? []).map((preset) => ({
          id: preset.id,
          label: preset.name,
          detail: presetSummary(preset),
          icon: <LayoutTemplate size={16} strokeWidth={1.8} />,
          onSelect: () => openPreset(preset),
          menu: {
            label: `Actions for preset ${preset.name}`,
            open(event: React.MouseEvent<HTMLElement>) {
              event.preventDefault();
              openContextMenu(
                { kind: "preset", presetId: preset.id },
                contextMenuAnchor(event.nativeEvent, event.currentTarget),
                event.currentTarget,
              );
            },
          },
        })),
        ...(presets && workspaces.length
          ? [
              {
                id: "save-preset",
                label: "Save as preset…",
                icon: <Save size={16} strokeWidth={1.8} />,
                onSelect: () => {
                  setNewTerminalMenuOpen(false);
                  setPresetPrompt("new");
                },
              },
            ]
          : []),
      ],
    },
    {
      label: "Saved Connections",
      options: connectionsInMenu.map((connection) => ({
        id: connection.id,
        label: connection.displayName,
        detail: connectionTarget(connection),
        icon: (
          <ConnectionIcon
            icon={connection.icon}
            osId={hostCapabilities[connection.id]?.osId}
            osName={hostCapabilities[connection.id]?.osName}
          />
        ),
        onSelect: () => {
          setNewTerminalMenuOpen(false);
          openConnection(connection, true);
        },
      })),
    },
  ];

  function openPreset(preset: WorkspacePreset) {
    setNewTerminalMenuOpen(false);
    closeSettings(() => {
      const opened = preparePreset(preset, connections, localShells);
      workspaceSession.commit((session) => addPresetToSession(session, opened));
      const { unavailable } = opened;
      if (unavailable)
        setActionError(
          `${unavailable} of ${preset.state.workspaces.length} terminals in “${preset.name}” did not open. ${unavailable === 1 ? "Its connection or shell is" : "Their connections or shells are"} no longer available.`,
        );
    });
  }

  async function savePresets(next: WorkspacePreset[]) {
    try {
      await api.saveWorkspacePresets(next);
      setPresets(next);
    } catch (error) {
      setActionError(`Could not save presets: ${errorMessage(error)}`);
    }
  }

  function replacePreset(preset: WorkspacePreset) {
    setConfirmState({
      title: "Update preset",
      message: `Replace what “${preset.name}” opens with your current tabs and groups?`,
      confirmLabel: "Update",
      onConfirm: () => {
        const state = presetState(workspaceSession.current());
        void savePresets(
          (presets ?? []).map((item) => (item.id === preset.id ? { ...item, state } : item)),
        );
      },
    });
  }

  function submitPresetName(value: string) {
    const name = value.trim();
    if (!name || !presetPrompt) return;
    setPresetPrompt(null);
    const saved = presets ?? [];
    if (presetPrompt !== "new") {
      void savePresets(
        saved.map((item) => (item.id === presetPrompt.id ? { ...item, name } : item)),
      );
      return;
    }
    const existing = presetNamed(saved, name);
    if (existing) {
      replacePreset(existing);
      return;
    }
    const state = presetState(workspaceSession.current());
    void savePresets([...saved, { id: crypto.randomUUID(), name, state }]);
  }

  function presetMenu(preset: WorkspacePreset): ContextMenuContent {
    const leaveMenu = (action: () => void) => () => {
      setNewTerminalMenuOpen(false);
      action();
    };
    return {
      label: `Actions for preset ${preset.name}`,
      sections: [
        [
          {
            label: "Open",
            icon: <LayoutTemplate size={14} />,
            onSelect: () => openPreset(preset),
          },
          {
            label: "Update to current tabs",
            icon: <Save size={14} />,
            disabled: !workspaces.length,
            onSelect: leaveMenu(() => replacePreset(preset)),
          },
          {
            label: "Rename",
            icon: <Pencil size={14} />,
            onSelect: leaveMenu(() => setPresetPrompt(preset)),
          },
        ],
        [
          {
            label: "Delete preset",
            icon: <Trash2 size={14} />,
            danger: true,
            onSelect: leaveMenu(() =>
              setConfirmState({
                title: "Delete preset",
                message: `Delete “${preset.name}”? Open terminals stay open.`,
                confirmLabel: "Delete preset",
                danger: true,
                onConfirm: () =>
                  void savePresets((presets ?? []).filter((item) => item.id !== preset.id)),
              }),
            ),
          },
        ],
      ],
    };
  }

  function closeWorkspace(id: string) {
    const workspace = workspaces.find((item) => item.id === id);
    if (!workspace) return;
    if (workspace.sessionId) {
      const local = isLocalWorkspace(workspace);
      setConfirmState({
        title: "Close workspace",
        message: local
          ? `Stop the local shell and close “${duplicateLabel(workspace)}”?`
          : isContainerWorkspace(workspace)
            ? `End the shell in container “${duplicateLabel(workspace)}” on ${workspace.connectionSnapshot.displayName} and close it? The container keeps running.`
            : `Disconnect the SSH session and close “${duplicateLabel(workspace)}”?`,
        confirmLabel: local ? "Stop & close" : "Disconnect & close",
        danger: true,
        onConfirm: () => void performCloseWorkspaces([id]),
      });
      return;
    }
    void performCloseWorkspaces([id]);
  }

  function reloadWorkspace(workspace: Workspace) {
    if (!workspace.sessionId) {
      terminalHandlers.reconnect(workspace);
      return;
    }
    const name = duplicateLabel(workspace);
    setConfirmState({
      title: "Reload terminal",
      message: isLocalWorkspace(workspace)
        ? `Stop the local shell in “${name}” and start a new one?`
        : isContainerWorkspace(workspace)
          ? `End the shell in container “${name}” and start a new one? The container keeps running.`
          : `Disconnect “${name}” and start a new SSH session?`,
      confirmLabel: "Reload",
      danger: true,
      onConfirm: () => terminalHandlers.reconnect(workspace),
    });
  }

  function closeOtherTerminals(id: string) {
    const others = workspaces.filter((workspace) => workspace.id !== id);
    const close = () => void performCloseWorkspaces(others.map((workspace) => workspace.id));
    if (!others.some((workspace) => workspace.sessionId)) {
      close();
      return;
    }
    const named = others.length === 1 ? "the other terminal" : `${others.length} other terminals`;
    setConfirmState({
      title: "Close other terminals",
      message: `Close ${named}, stop local shells, and disconnect SSH sessions?`,
      confirmLabel: "Close other terminals",
      danger: true,
      onConfirm: close,
    });
  }

  function duplicateWorkspace(workspace: Workspace) {
    if (isLocalWorkspace(workspace)) {
      openLocalShell(workspace.shell);
      return;
    }
    const connection =
      connections.find((item) => item.id === workspace.connectionId) ??
      workspace.connectionSnapshot;
    const shell = workspace.remoteShell;
    if (shell) closeSettings(() => openWorkspace(createRemoteWorkspace(connection, shell)));
    else openConnection(connection, true);
  }

  function closeAllTerminals() {
    setConfirmState({
      title: "Close all terminals",
      message: "Close every terminal, stop local shells, and disconnect SSH sessions?",
      confirmLabel: "Close all terminals",
      danger: true,
      onConfirm: () => void performCloseWorkspaces(workspaces.map((workspace) => workspace.id)),
    });
  }

  async function performCloseWorkspaces(ids: string[]) {
    const workspaceIds = new Set(ids);
    const closing = workspaceSession
      .current()
      .workspaces.filter(
        ({ id }) => workspaceIds.has(id) && !closingWorkspaceIdsRef.current.has(id),
      );
    if (closing.length === 0) return;
    for (const { id } of closing) {
      closingWorkspaceIdsRef.current.add(id);
      provisionalTerminals.forget(id);
    }
    setActionError(null);
    const sessions = closing.flatMap(({ sessionId }) =>
      sessionId ? [api.closeSession(sessionId).catch(() => undefined)] : [],
    );
    if (sessions.length) await Promise.all(sessions);
    workspaceSession.commit((current) =>
      closing.reduce((next, { id }) => closeWorkspaceInSession(next, id), current),
    );
    for (const { id } of closing) closingWorkspaceIdsRef.current.delete(id);
  }

  function deleteConnection(connection: SavedConnection) {
    setConfirmState({
      title: "Delete connection",
      message: `Delete “${connection.displayName}” and its saved command history? This cannot be undone.`,
      confirmLabel: "Delete connection",
      danger: true,
      onConfirm: () => void performDeleteConnection(connection),
    });
  }

  async function performDeleteConnection(connection: SavedConnection) {
    setActionError(null);
    try {
      await quiesceScratchpad("connection", connection.id);
      await api.deleteConnection(connection.id);
    } catch (caught) {
      resumeScratchpad("connection", connection.id);
      setActionError(`Could not delete Saved Connection: ${errorMessage(caught)}`);
      return;
    }
    clearScratchpadDraft("connection", connection.id);
    connectionsRef.current = connectionsRef.current.filter((item) => item.id !== connection.id);
    setConnections((current) => current.filter((item) => item.id !== connection.id));
    setHostCapabilities((current) => {
      const next = { ...current };
      delete next[connection.id];
      return next;
    });

    const beforeTeardown = workspaceSession.current();
    const owned = removeConnectionWorkspaces(
      beforeTeardown.workspaces,
      connection.id,
      beforeTeardown.activeWorkspaceId,
      beforeTeardown.terminalGroups,
    ).removed;
    for (const workspace of owned) {
      if (workspace.sessionId) await api.closeSession(workspace.sessionId).catch(() => undefined);
    }

    workspaceSession.commit((current) => removeConnectionFromSession(current, connection.id));
  }

  function saveConnection(saved: SavedConnection) {
    rememberSavedConnection(saved);
    setDialogConnection(null);
  }

  function rememberSavedConnection(saved: SavedConnection) {
    const previous = connectionsRef.current.find((connection) => connection.id === saved.id);
    const targetChanged = previous && connectionTargetKey(previous) !== connectionTargetKey(saved);
    if (targetChanged) {
      connectionsRef.current = connectionsRef.current.map((connection) =>
        connection.id === saved.id ? saved : connection,
      );
      setHostCapabilities((current) => {
        const next = { ...current };
        delete next[saved.id];
        return next;
      });
    }
    setConnections((current) => {
      const exists = current.some((connection) => connection.id === saved.id);
      const next = exists
        ? current.map((connection) => (connection.id === saved.id ? saved : connection))
        : [...current, saved];
      return next;
    });
    setKnownTags((current) => {
      const byId = new Map(current.map((tag) => [tag.id, tag]));
      for (const tag of saved.tags) byId.set(tag.id, tag);
      return [...byId.values()].sort((left, right) => left.name.localeCompare(right.name));
    });
    setWorkspaces((current) => updateWorkspaceConnectionSnapshots(current, saved));
    if (targetChanged) detectConnectionCapabilities(saved.id);
  }

  function handleTagUpdated(updatedTag: ConnectionTag) {
    const updateTags = (tags: ConnectionTag[]) =>
      tags.map((tag) => (tag.id === updatedTag.id ? updatedTag : tag));
    setKnownTags((current) =>
      updateTags(current).sort((left, right) => left.name.localeCompare(right.name)),
    );
    setConnections((current) =>
      current.map((connection) => ({ ...connection, tags: updateTags(connection.tags) })),
    );
    setWorkspaces((current) =>
      current.map((workspace) =>
        isRemoteWorkspace(workspace)
          ? {
              ...workspace,
              connectionSnapshot: {
                ...workspace.connectionSnapshot,
                tags: updateTags(workspace.connectionSnapshot.tags),
              },
            }
          : workspace,
      ),
    );
  }

  function handleTagDeleted(tagId: string) {
    const removeTag = (tags: ConnectionTag[]) => tags.filter((tag) => tag.id !== tagId);
    setKnownTags((current) => removeTag(current));
    setConnections((current) =>
      current.map((connection) => ({ ...connection, tags: removeTag(connection.tags) })),
    );
    setWorkspaces((current) =>
      current.map((workspace) =>
        isRemoteWorkspace(workspace)
          ? {
              ...workspace,
              connectionSnapshot: {
                ...workspace.connectionSnapshot,
                tags: removeTag(workspace.connectionSnapshot.tags),
              },
            }
          : workspace,
      ),
    );
  }

  function handleGroupDeleted(groupId: string) {
    setConnections((current) =>
      current.map((connection) =>
        connection.groupId === groupId ? { ...connection, groupId: null } : connection,
      ),
    );
    setWorkspaces((current) =>
      current.map((workspace) =>
        isRemoteWorkspace(workspace) && workspace.connectionSnapshot.groupId === groupId
          ? {
              ...workspace,
              connectionSnapshot: { ...workspace.connectionSnapshot, groupId: null },
            }
          : workspace,
      ),
    );
  }

  function toggleConnectionGroup(groupId: string | null, collapsed: boolean) {
    if (!groupId) {
      setUngroupedCollapsed(collapsed);
      return;
    }
    setConnectionGroups((current) =>
      current.map((group) => (group.id === groupId ? { ...group, collapsed } : group)),
    );
    void api.setConnectionGroupCollapsed(groupId, collapsed).catch((caught) => {
      setConnectionGroups((current) =>
        current.map((group) =>
          group.id === groupId ? { ...group, collapsed: !collapsed } : group,
        ),
      );
      setActionError(`Could not update group: ${errorMessage(caught)}`);
    });
  }

  function duplicateLabel(workspace: Workspace) {
    return workspaceDisplayLabel(workspace, workspaces);
  }

  function activityLabel(workspace: Workspace) {
    return workspaceActivityLabel(
      workspace,
      workspaces,
      terminalTitles[workspace.id],
      settingsContract?.current.automaticTerminalTitles ?? true,
    );
  }

  function workspaceNeedsAttention(workspace: Workspace) {
    if (awaitsAdministratorStart(workspace)) return false;
    return (
      workspace.state === "error" ||
      workspace.state === "disconnected" ||
      terminalActivity[workspace.id] === "bell"
    );
  }

  function workspaceMenuOption(workspace: Workspace): WorkspaceTabOption {
    const status =
      workspace.state !== "connected"
        ? terminalStateLabel(workspace)
        : terminalActivity[workspace.id] === "bell"
          ? "bell"
          : workspaceProcessing(workspace)
            ? "running a command"
            : undefined;
    return {
      id: workspace.id,
      label: activityLabel(workspace),
      icon: workspaceMark(workspace),
      detail: workspaceHostContext(workspace) ?? undefined,
      status,
      attention: workspaceNeedsAttention(workspace),
      kind: isLocalWorkspace(workspace) ? "local" : "remote",
      active: workspace.id === activeWorkspaceId,
      onSelect: () => selectWorkspaceTab(workspace),
      onClose: () => void closeWorkspace(workspace.id),
    };
  }

  function toggleTerminalSearch(id: string) {
    const terminal = terminalHandlesRef.current.get(id);
    if (terminal) terminal.toggleSearch();
    else setTerminalFindRequests((current) => ({ ...current, [id]: (current[id] ?? 0) + 1 }));
  }

  function copyText(text: string) {
    const write =
      clientPlatform === "windows" ? navigator.clipboard.writeText(text) : api.writeClipboard(text);
    void write.catch((error) => setActionError(`Could not copy: ${errorMessage(error)}`));
  }

  function copyRange(range: Range) {
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    if (!document.execCommand("copy")) setActionError("Could not copy the selected text.");
  }

  function splitFromMenu(direction: TerminalSplitDirection) {
    setSplitDirection(direction);
    setPendingSplit(true);
    if (!terminalFocusMode) enterTerminalFocus();
  }

  const copyHint = clientPlatform === "macos" ? "⌘C" : "Ctrl+C";

  function reconnectItems(workspace: Workspace): ContextMenuItem[] {
    if (workspace.state !== "disconnected" && workspace.state !== "error") return [];
    return [
      {
        label: awaitsAdministratorStart(workspace)
          ? "Start"
          : isLocalWorkspace(workspace)
            ? "Restart"
            : "Reconnect",
        icon: <RotateCw size={14} />,
        onSelect: () => terminalHandlers.reconnect(workspace),
      },
    ];
  }

  function terminalMenu(workspace: Workspace): ContextMenuContent {
    const terminal = () => terminalHandlesRef.current.get(workspace.id);
    return {
      label: "Terminal menu",
      sections: [
        [
          {
            label: "Copy",
            icon: <Copy size={14} />,
            hint: copyHint,
            disabled: !terminalHasSelection[workspace.id],
            onSelect: () => terminal()?.copySelection(),
          },
          {
            label: "Paste",
            icon: <Clipboard size={14} />,
            hint: clientPlatform === "macos" ? "⌘V" : "Ctrl+Shift+V",
            disabled: workspace.state === "disconnected" || workspace.state === "error",
            onSelect: () => terminal()?.pasteClipboard(),
          },
          {
            label: "Select all",
            icon: <TextSelect size={14} />,
            onSelect: () => terminal()?.selectAll(),
          },
        ],
        [
          {
            label: terminalSearchOpen[workspace.id] ? "Close find" : "Find",
            icon: <Search size={14} />,
            onSelect: () => toggleTerminalSearch(workspace.id),
          },
          {
            label: "Scratchpad",
            icon: <NotebookPen size={14} />,
            onSelect: () => setScratchpadOpen(true),
          },
        ],
        [
          {
            label: "Split right",
            icon: <SquareSplitHorizontal size={14} />,
            disabled: !canSplitTerminal,
            onSelect: () => splitFromMenu("vertical"),
          },
          {
            label: "Split down",
            icon: <SquareSplitVertical size={14} />,
            disabled: !canSplitTerminal,
            onSelect: () => splitFromMenu("horizontal"),
          },
          {
            label: terminalFocusMode ? "Exit terminal focus" : "Focus terminal",
            icon: terminalFocusMode ? <Minimize2 size={14} /> : <Maximize2 size={14} />,
            onSelect: terminalFocusMode ? exitTerminalFocus : enterTerminalFocus,
          },
        ],
        reconnectItems(workspace),
      ],
    };
  }

  function paneMoves(workspace: Workspace): ContextMenuItem[] {
    const home = terminalFocusMode && terminalGroupForWorkspace(terminalGroups, workspace.id);
    if (!home) return [];
    return [
      {
        label: "Move to its own tab",
        icon: <SquareArrowOutUpRight size={14} />,
        onSelect: () => relocatePane(workspace.id, { kind: "own-tab" }),
      },
      ...terminalGroups
        .filter((group) => group.id !== home.id)
        .map((group) => ({
          label: `Move to ${group.name}`,
          icon: <LayoutPanelLeft size={14} />,
          onSelect: () => relocatePane(workspace.id, { kind: "tab", tabId: group.id }),
        })),
    ];
  }

  function tabMenu(workspace: Workspace, kind: "tab" | "pane"): ContextMenuContent {
    const splittable =
      splitAvailable && existingSplitCandidates.some((item) => item.id === workspace.id);
    const duplicate: ContextMenuItem = {
      label: "Duplicate",
      icon: <SquarePlus size={14} />,
      onSelect: () => duplicateWorkspace(workspace),
    };
    const splits: ContextMenuItem[] = [
      {
        label: "Split right",
        icon: <SquareSplitHorizontal size={14} />,
        onSelect: () => splitWithExistingTerminal(workspace, "vertical"),
      },
      {
        label: "Split down",
        icon: <SquareSplitVertical size={14} />,
        onSelect: () => splitWithExistingTerminal(workspace, "horizontal"),
      },
    ];
    const closeOthers: ContextMenuItem = {
      label: "Close others",
      icon: <ListX size={14} />,
      disabled: workspaces.length < 2,
      onSelect: () => closeOtherTerminals(workspace.id),
    };
    return {
      label: `Actions for ${duplicateLabel(workspace)}`,
      sections: [
        [
          {
            label: "Rename",
            icon: <Pencil size={14} />,
            onSelect: () => renameWorkspace(workspace),
          },
          ...(isContainerWorkspace(workspace) ? [] : [duplicate]),
          awaitsAdministratorStart(workspace)
            ? reconnectItems(workspace)[0]
            : {
                label: "Reload",
                icon: <RotateCw size={14} />,
                onSelect: () => reloadWorkspace(workspace),
              },
        ],
        splittable ? splits : [],
        paneMoves(workspace),
        [
          { label: "Close", icon: <X size={14} />, onSelect: () => closeWorkspace(workspace.id) },
          ...(kind === "tab" ? [closeOthers] : []),
        ],
      ],
    };
  }

  function groupMenu(group: TerminalGroup): ContextMenuContent {
    return {
      label: `Actions for ${group.name}`,
      sections: [
        [
          {
            label: "Rename group",
            icon: <Pencil size={14} />,
            onSelect: () => setRenameGroupTarget(group),
          },
          {
            label: "Ungroup",
            icon: <Ungroup size={14} />,
            onSelect: () => confirmUngroup(group),
          },
        ],
      ],
    };
  }

  function connectionMenu(connection: SavedConnection): ContextMenuContent {
    return {
      label: `Actions for ${connection.displayName}`,
      sections: [
        [
          {
            label: "Open",
            icon: <SquareTerminal size={14} />,
            onSelect: () => {
              openConnection(connection);
              setNavigationOpen(false);
            },
          },
          {
            label: "New terminal",
            icon: <Plus size={14} />,
            onSelect: () => {
              openConnection(connection, true);
              setNavigationOpen(false);
            },
          },
        ],
        [
          {
            label: "Copy SSH destination",
            icon: <Copy size={14} />,
            onSelect: () => copyText(connectionTarget(connection)),
          },
          ...(["windows", "macos"].includes(hostCapabilities[connection.id]?.osId ?? "")
            ? []
            : [
                {
                  label: "Check SSH security",
                  icon: <ShieldCheck size={14} />,
                  onSelect: () => {
                    setSecurityTarget(connection);
                    setNavigationOpen(false);
                  },
                },
              ]),
        ],
        [
          {
            label: "Edit connection",
            icon: <Pencil size={14} />,
            onSelect: () => setDialogConnection(connection),
          },
          {
            label: "Delete connection",
            icon: <Trash2 size={14} />,
            danger: true,
            onSelect: () => deleteConnection(connection),
          },
        ],
      ],
    };
  }

  function contextMenuContent(target: ContextMenuTarget): ContextMenuContent | null {
    switch (target.kind) {
      case "terminal":
      case "tab":
      case "pane": {
        const workspace = workspaces.find((item) => item.id === target.workspaceId);
        if (!workspace) return null;
        return target.kind === "terminal"
          ? terminalMenu(workspace)
          : tabMenu(workspace, target.kind);
      }
      case "group": {
        const group = terminalGroups.find((item) => item.id === target.groupId);
        return group ? groupMenu(group) : null;
      }
      case "connection": {
        const connection = connections.find((item) => item.id === target.connectionId);
        return connection ? connectionMenu(connection) : null;
      }
      case "preset": {
        const preset = presets?.find((item) => item.id === target.presetId);
        return preset ? presetMenu(preset) : null;
      }
      case "selection":
        return {
          label: "Selected text",
          sections: [
            [
              {
                label: "Copy",
                icon: <Copy size={14} />,
                hint: copyHint,
                onSelect: () => copyRange(target.range),
              },
            ],
          ],
        };
    }
  }

  function renameWorkspace(workspace: Workspace) {
    setRenameTarget(workspace);
  }

  function pasteIntoWorkspaceTerminal(workspace: Workspace, text: string, afterPaste?: () => void) {
    const terminal = terminalHandlesRef.current.get(workspace.id);
    if (!terminal) {
      setActionError("Reconnect the terminal before pasting.");
      return;
    }
    const pasted = trimTrailingLineBreaks(sanitizePastedText(text));
    if (!pasted) return;
    const paste = () => {
      terminal.pasteText(pasted);
      afterPaste?.();
    };
    if (!pasteRunsLines(pasted, terminal.bracketedPasteActive())) {
      paste();
      return;
    }
    setConfirmState({
      title: "Run pasted lines?",
      message:
        "This shell runs each line as soon as it is pasted. Only the last line will wait for Enter.",
      confirmLabel: "Paste and run",
      danger: true,
      onConfirm: paste,
    });
  }

  function pasteIntoTerminal(command: string) {
    if (!activeRemoteWorkspace?.sessionId) {
      setActionError("Reconnect the Terminal Session before pasting a command.");
      return;
    }
    setActionError(null);
    const workspace = activeRemoteWorkspace;
    pasteIntoWorkspaceTerminal(workspace, command, () =>
      updateWorkspace(workspace.id, { view: "terminal" }),
    );
  }

  function pasteNoteIntoTerminal(text: string) {
    if (!activeWorkspace?.sessionId) {
      setActionError("Reconnect the terminal before pasting a note.");
      return;
    }
    setActionError(null);
    pasteIntoWorkspaceTerminal(activeWorkspace, text);
  }

  function workspaceMark(workspace: Workspace) {
    if (isContainerWorkspace(workspace))
      return <ContainerTerminalMark image={workspace.container.image} />;
    return isLocalWorkspace(workspace) ? (
      <LocalShellIcon
        kind={workspace.shell.kind}
        profileId={workspace.shell.id}
        elevated={workspace.shell.elevated}
      />
    ) : (
      <ConnectionIcon
        icon={connections.find((item) => item.id === workspace.connectionId)?.icon}
        osId={hostCapabilities[workspace.connectionId]?.osId}
        osName={hostCapabilities[workspace.connectionId]?.osName}
      />
    );
  }

  function renderContainerTerminalLeaf(workspace: ContainerWorkspace) {
    const active = workspace.id === activeWorkspaceId;
    const label = duplicateLabel(workspace);
    return (
      <li
        className={["host-child-row", active ? "active" : ""].filter(Boolean).join(" ")}
        data-session-state={workspace.state}
        {...contextMenuTrigger({ kind: "tab", workspaceId: workspace.id })}
        key={workspace.id}
      >
        <button
          className="host-child-main"
          type="button"
          title={`${activityLabel(workspace)} on ${workspace.connectionSnapshot.displayName}`}
          aria-current={active ? "page" : undefined}
          aria-describedby={`container-session-${workspace.id}`}
          onClick={() => {
            selectWorkspaceTab(workspace);
            setNavigationOpen(false);
          }}
        >
          <span className="target-mark">{workspaceMark(workspace)}</span>
          <span className="host-child-label">
            <strong>{label}</strong>
          </span>
          <span className="host-session-status">
            <span
              className={`presence presence-${workspace.state}${workspaceProcessing(workspace) ? " presence-busy" : ""}`}
              aria-hidden="true"
            />
          </span>
        </button>
        <span className="sr-only" id={`container-session-${workspace.id}`}>
          Container terminal {workspaceStatus(workspace)}
        </span>
        <button
          className="host-child-close"
          type="button"
          onClick={() => void closeWorkspace(workspace.id)}
          aria-label={`Close ${label} container terminal`}
        >
          <X size={13} />
        </button>
      </li>
    );
  }

  function renderConnectionRow(connection: SavedConnection) {
    const containerTerminals = workspaces.filter(
      (workspace): workspace is ContainerWorkspace =>
        isContainerWorkspace(workspace) && workspace.connectionId === connection.id,
    );
    return (
      <Fragment key={connection.id}>
        {renderHostRow(connection)}
        {!!containerTerminals.length && (
          <ul
            className="host-children"
            aria-label={`Container terminals on ${connection.displayName}`}
          >
            {containerTerminals.map(renderContainerTerminalLeaf)}
          </ul>
        )}
      </Fragment>
    );
  }

  function renderHostRow(connection: SavedConnection) {
    const menuOpen =
      contextMenuOpen &&
      contextMenu?.target.kind === "connection" &&
      contextMenu.target.connectionId === connection.id;
    const matchedGroup =
      matchingConnections &&
      connectionGroups.find((group) => group.id === connection.groupId)?.name;
    return (
      <div
        className={[
          "host-row",
          activeRemoteWorkspace?.connectionId === connection.id && !activeRemoteWorkspace.container
            ? "active"
            : "",
          menuOpen ? "menu-open" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        {...contextMenuTrigger({ kind: "connection", connectionId: connection.id })}
      >
        <button
          className="host-main"
          type="button"
          onClick={() => {
            openConnection(connection);
            setNavigationOpen(false);
          }}
          aria-describedby={`connection-session-${connection.id}`}
        >
          <span className="target-mark">
            <ConnectionIcon
              icon={connection.icon}
              osId={hostCapabilities[connection.id]?.osId}
              osName={hostCapabilities[connection.id]?.osName}
            />
          </span>
          <span className="host-row-details">
            <strong>{connection.displayName}</strong>
            <small>
              {connectionTarget(connection)}
              {matchedGroup && ` · ${matchedGroup}`}
            </small>
          </span>
          <span className="host-session-status" title={connectionStatus(connection.id)}>
            {connectionSessionStates[connection.id] && (
              <span
                className={`presence presence-${connectionSessionStates[connection.id]}${processingConnections.has(connection.id) ? " presence-busy" : ""}`}
                aria-hidden="true"
              />
            )}
          </span>
          {!!connection.tags.length && (
            <span className="host-tag-summary">
              {connection.tags.map((tag) => (
                <span
                  className="connection-tag-badge"
                  style={tagBadgeStyle(tag.color)}
                  title={tag.name}
                  key={tag.id}
                >
                  {tag.name}
                </span>
              ))}
            </span>
          )}
        </button>
        <span className="sr-only" id={`connection-session-${connection.id}`}>
          {connectionStatus(connection.id)}
        </span>
        <button
          className="host-action host-new-terminal"
          type="button"
          onClick={() => {
            openConnection(connection, true);
            setNavigationOpen(false);
          }}
          aria-label={`New terminal on ${connection.displayName}`}
          title="New terminal"
        >
          <Plus size={16} />
        </button>
        <button
          className="host-action host-menu"
          type="button"
          onClick={(event) => {
            if (menuOpen) {
              setContextMenuOpen(false);
              return;
            }
            openContextMenu(
              { kind: "connection", connectionId: connection.id },
              elementAnchor(event.currentTarget, "end", event.detail === 0),
              event.currentTarget,
            );
          }}
          aria-label={`Open actions for ${connection.displayName}`}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
        >
          <MoreHorizontal size={16} />
        </button>
      </div>
    );
  }

  function requestUpdateInstall() {
    const version = updateInfo(updater.state)?.version ?? "the new version";
    const live = workspaces.some((workspace) => workspace.sessionId);
    setConfirmState({
      title: "Install update?",
      message: live
        ? `Control Room will close and reopen to install v${version}. Active terminal sessions and log streams will end.`
        : `Control Room will close and reopen to install v${version}.`,
      confirmLabel: "Restart and update",
      onConfirm: () => void updater.install(),
    });
  }

  function terminalName(id: string) {
    const workspace = workspaces.find((item) => item.id === id);
    return workspace ? workspaceDisplayLabel(workspace, workspaces) : "";
  }

  function paneDragCaption(drop: PaneDrop) {
    if (drop.kind === "own-tab") return "Move to its own tab";
    if (!drop.valid) return drop.reason;
    if (drop.kind === "pane") return dropCaption[drop.zone](terminalName(drop.target));
    return `Add to ${drop.name}`;
  }

  function renderPaneDrag({ source, drop }: PaneDrag<PaneDrop>) {
    const sourceRect = terminalPaneRects[source];
    return (
      <>
        {sourceRect && (
          <div className="terminal-drop-layer" aria-hidden="true">
            <div
              className="terminal-drop-source"
              style={getTerminalPanePixels(sourceRect, terminalGeometry.viewport) ?? undefined}
            />
          </div>
        )}
        {drop?.kind === "pane" &&
          renderTabSplitPreview({ ...drop, id: source }, dropCaption[drop.zone])}
        {drop &&
          drop.kind !== "pane" &&
          createPortal(
            <div
              className="terminal-drag-caption"
              data-invalid={!drop.valid || undefined}
              style={{ left: drop.x, top: drop.y }}
              aria-hidden="true"
            >
              <span>{paneDragCaption(drop)}</span>
              {drop.kind === "tab" && !tabIsOpen(drop.tabId) && <small>Hold to open</small>}
            </div>,
            document.body,
          )}
        <span className="sr-only" role="status">
          {drop
            ? `${terminalName(source)}: ${paneDragCaption(drop)}`
            : "Drop on a pane, a tab, or the tab bar. Escape cancels."}
        </span>
      </>
    );
  }

  function renderTabSplitPreview(split: TabSplit, caption = tabSplitCaption[split.zone]) {
    const targetRect = activeTerminalGroup
      ? terminalPaneRects[split.target]
      : { left: 0, top: 0, width: 100, height: 100 };
    const landing = split.valid
      ? getTerminalLayoutSurface(split.layout, visibleTerminalSpace, availableTerminalSpace).panes[
          split.id
        ]
      : null;
    const pixels = (rect: TerminalPaneRect | undefined | null) =>
      (rect && getTerminalPanePixels(rect, terminalGeometry.viewport)) ?? undefined;
    return (
      <div
        className={
          split.id === SPLIT_PREVIEW_ID ? "terminal-drop-layer under-menus" : "terminal-drop-layer"
        }
        aria-hidden="true"
      >
        {landing ? (
          <div className="terminal-drop-preview" style={pixels(landing)}>
            <TerminalDropCaption zone={split.zone}>
              {caption(terminalName(split.target))}
            </TerminalDropCaption>
          </div>
        ) : (
          <div
            className={`terminal-drop-target ${split.reason === MOVE_TOWARD_EDGE ? "hint" : "invalid"}`}
            style={pixels(targetRect)}
          >
            <span>{split.reason}</span>
          </div>
        )}
      </div>
    );
  }

  function renderWorkspaceTab(workspace: Workspace, grouped = false) {
    const hostContext = workspaceHostContext(workspace);
    return (
      <div
        className={["session-tab-wrap", workspace.id === activeWorkspaceId ? "active" : ""]
          .filter(Boolean)
          .join(" ")}
        data-session-state={workspace.state}
        data-tab-id={grouped ? undefined : workspace.id}
        data-drop-target={
          (!grouped && paneDrag?.drop?.kind === "tab" && paneDrag.drop.tabId === workspace.id) ||
          undefined
        }
        onPointerDown={
          grouped
            ? (event) => {
                if ((event.target as Element).closest(".session-tab-main"))
                  grabPane(event, workspace.id);
              }
            : undefined
        }
        {...contextMenuTrigger({ kind: grouped ? "pane" : "tab", workspaceId: workspace.id })}
        key={workspace.id}
      >
        <button
          className={["session-tab-main", hostContext ? "has-context" : ""]
            .filter(Boolean)
            .join(" ")}
          type="button"
          title={
            hostContext
              ? `${activityLabel(workspace)} on ${hostContext}`
              : `${activityLabel(workspace)} · ${isLocalWorkspace(workspace) ? "Local terminal" : "SSH"}`
          }
          aria-current={workspace.id === activeWorkspaceId ? "page" : undefined}
          aria-describedby={`workspace-session-${workspace.id}`}
          onClick={() => selectWorkspaceTab(workspace)}
        >
          <span className="target-mark">{workspaceMark(workspace)}</span>
          <TabLabel label={activityLabel(workspace)} />
          {hostContext && <span className="session-tab-context">{hostContext}</span>}
          {(workspace.state !== "connected" ||
            terminalFocusMode ||
            workspaceProcessing(workspace)) && (
            <span
              className={`presence presence-${workspace.state}${workspaceProcessing(workspace) ? " presence-busy" : ""}`}
              aria-hidden="true"
              title={`Terminal ${workspaceStatus(workspace)}`}
            />
          )}
          {terminalActivity[workspace.id] === "bell" && (
            <span
              className="terminal-activity terminal-activity-bell"
              aria-label="Terminal bell"
              title="Terminal bell"
            />
          )}
        </button>
        <span className="sr-only" id={`workspace-session-${workspace.id}`}>
          {hostContext ? `Container terminal on ${hostContext}, ` : ""}Terminal{" "}
          {workspaceStatus(workspace)}
        </span>
        <button
          className="session-tab-rename"
          type="button"
          onClick={() => renameWorkspace(workspace)}
          aria-label={`Rename ${duplicateLabel(workspace)} Workspace`}
          title={grouped ? `Rename terminal: ${duplicateLabel(workspace)}` : "Rename workspace"}
        >
          <Pencil size={12} />
        </button>
        <button
          className="session-tab-close"
          type="button"
          onClick={() => void closeWorkspace(workspace.id)}
          aria-label={`Close ${duplicateLabel(workspace)} Workspace`}
        >
          <X size={14} />
        </button>
      </div>
    );
  }

  const terminalHandlers = useLatestHandlers<TerminalHandlers>({
    handle(id, handle) {
      if (handle) terminalHandlesRef.current.set(id, handle);
      else terminalHandlesRef.current.delete(id);
    },
    activate(workspace) {
      const group = terminalGroupForWorkspace(terminalGroups, workspace.id);
      if (group) terminalGroupActiveWorkspaceRef.current.set(group.id, workspace.id);
      setActiveWorkspaceId(workspace.id);
    },
    session(workspace, sessionId) {
      updateWorkspace(workspace.id, { sessionId });
    },
    state(workspace, state, reason) {
      updateWorkspace(workspace.id, {
        state,
        reason,
        restored: false,
        connectRequested:
          state === "disconnected" || state === "error" ? false : workspace.connectRequested,
      });
      if (state === "connected" && isRemoteWorkspace(workspace)) {
        detectConnectionCapabilities(workspace.connectionId);
      }
      provisionalTerminals.sessionState(workspace.id, state);
    },
    selection(workspace, hasSelection) {
      setTerminalHasSelection((current) =>
        current[workspace.id] === hasSelection
          ? current
          : { ...current, [workspace.id]: hasSelection },
      );
    },
    activity(workspace, kind) {
      setTerminalActivity((current) => {
        const next =
          kind === "bell" || current[workspace.id] !== "bell" ? kind : current[workspace.id];
        return current[workspace.id] === next ? current : { ...current, [workspace.id]: next };
      });
    },
    title(workspace, title) {
      setTerminalTitles((current) => {
        if ((current[workspace.id] ?? null) === title) return current;
        const next = { ...current };
        if (title) next[workspace.id] = title;
        else delete next[workspace.id];
        return next;
      });
    },
    processing(workspace, busy) {
      setTerminalProcessing((current) => {
        if (!!current[workspace.id] === busy) return current;
        const next = { ...current };
        if (busy) next[workspace.id] = true;
        else delete next[workspace.id];
        return next;
      });
    },
    searchOpen(workspace, open) {
      setTerminalSearchOpen((current) => {
        if (!!current[workspace.id] === open) return current;
        const next = { ...current };
        if (open) next[workspace.id] = true;
        else delete next[workspace.id];
        return next;
      });
    },
    reconnect(workspace) {
      updateWorkspace(workspace.id, {
        connectRequested: true,
        restored: false,
        reconnectToken: workspace.reconnectToken + 1,
      });
    },
    menu(workspace, anchor) {
      openContextMenu({ kind: "terminal", workspaceId: workspace.id }, anchor);
    },
    keySignIn(workspace) {
      if (isRemoteWorkspace(workspace)) openKeySignIn(workspace.connectionId);
    },
  });
  const openMenuContent = contextMenu && contextMenuContent(contextMenu.target);
  const inspectionHandlers = useLatestHandlers<InspectionHandlers>({
    servicesCache: updateServicesCache,
    containersCache: updateContainersCache,
    portsCache: updatePortsCache,
    containerDetailsCache: updateContainerDetailsCache,
    patch: updateRemoteWorkspace,
    viewLogs: openLogs,
    openSystemd,
    openSystemdPorts(workspace, unit) {
      setSystemdPortFocus({
        workspaceId: workspace.id,
        unit,
        target: connectionTargetKey(workspace.connectionSnapshot),
      });
      updateRemoteWorkspace(workspace.id, { view: "ports" });
    },
    openPort(id, endpoint) {
      setPortFocus({ ...endpoint, workspaceId: id });
      updateRemoteWorkspace(id, { view: "ports" });
    },
    openContainerTerminal,
    connectionChanged(workspace, saved) {
      saveConnection(saved);
      updateRemoteWorkspace(workspace.id, {
        connectionSnapshot: {
          ...workspace.connectionSnapshot,
          historyEnabled: saved.historyEnabled,
          updatedAt: saved.updatedAt,
        },
      });
    },
    paste: pasteIntoTerminal,
    restartTerminal(workspace) {
      updateWorkspace(workspace.id, {
        connectRequested: true,
        restored: false,
        reconnectToken: workspace.reconnectToken + 1,
        view: "terminal",
      });
    },
    setUpKeySignIn(workspace) {
      openKeySignIn(workspace.connectionId);
    },
  });

  if (loading) return <LoadingState label="Starting Control Room…" />;
  if (!settingsContract) return <ErrorState message={bootError ?? "Could not load Settings."} />;
  const settings = settingsContract.current;
  const splitPreview = tabSplit ?? menuSplitPreview();
  const listedGroups = new Set<string>();
  const workspaceTabOptions = workspaces.flatMap((workspace) => {
    const group = terminalFocusMode
      ? terminalGroupForWorkspace(terminalGroups, workspace.id)
      : null;
    if (group) {
      if (listedGroups.has(group.id)) return [];
      listedGroups.add(group.id);
      return [
        {
          id: group.id,
          label: group.name,
          icon: <LayoutPanelLeft size={17} strokeWidth={1.8} />,
          detail: `${getTerminalLayoutIds(group.layout).length} terminals`,
          kind: "group" as const,
          attention: getTerminalLayoutIds(group.layout).some((id) => {
            const member = workspaces.find((item) => item.id === id);
            return !!member && workspaceNeedsAttention(member);
          }),
          active: activeTerminalGroup?.id === group.id,
          onSelect: () => selectTerminalGroup(group),
        },
      ];
    }
    return [workspaceMenuOption(workspace)];
  });

  const headerMetrics = displayedHeaderMetrics(settingsContract?.current.hostMetrics);
  const focusToggleAvailable = activeWorkspace?.view === "terminal";
  // macOS draws its native window controls over this toolbar row.
  const macToolbarHeading = clientPlatform === "macos" && !compactShell;
  // The app stays on screen behind Settings, out of reach of the keyboard and screen readers.
  const behindSettings = settingsOpen ? { inert: true, "aria-hidden": true } : {};
  const connectionsHeading = (
    <div className="sidebar-heading sidebar-top-heading" data-tauri-drag-region>
      <span data-tauri-drag-region>Connections</span>
      <span data-tauri-drag-region>{connections.length}</span>
    </div>
  );

  return (
    <div
      ref={shellSize.ref}
      data-platform={clientPlatform}
      data-focus-toggle={focusToggleAvailable ? "visible" : "hidden"}
      data-compact={compactShell || undefined}
      data-settings-open={settingsOpen || undefined}
      onClickCapture={(event) => {
        // WebKit does not focus buttons on mouse clicks.
        if (event.button === 0 && !isContextClick(event) && event.target instanceof Element) {
          event.target.closest("button")?.focus({ preventScroll: true });
        }
      }}
      className={terminalFocusMode ? "app-shell terminal-focus-mode" : "app-shell"}
    >
      {environment?.desktopOs === "linux" && <WindowResizeHandles />}
      <header className="app-bar" data-tauri-drag-region {...behindSettings}>
        {macToolbarHeading && connectionsHeading}
        {!terminalFocusMode && (
          <button
            ref={navigationButtonRef}
            type="button"
            className="app-bar-button compact-navigation-toggle"
            aria-label="Open navigation"
            aria-expanded={navigationOpen}
            aria-controls="connection-navigation"
            onClick={() => setNavigationOpen((open) => !open)}
            title="Connections and views"
          >
            <Server size={18} />
          </button>
        )}
        {!terminalFocusMode &&
          settingsContract?.current.hostMetricsEnabled &&
          activeWorkspace &&
          headerMetrics.length > 0 && (
            <HostMetrics
              key={
                isLocalWorkspace(activeWorkspace)
                  ? "local"
                  : `${activeWorkspace.connectionId}:${activeWorkspace.connectionSnapshot.updatedAt}`
              }
              target={isLocalWorkspace(activeWorkspace) ? "local" : activeWorkspace.connectionId}
              name={
                isLocalWorkspace(activeWorkspace)
                  ? "Local machine"
                  : activeWorkspace.connectionSnapshot.displayName
              }
              metrics={headerMetrics}
              seconds={settingsContract.current.hostMetricsIntervalSeconds ?? 5}
              paused={settingsOpen}
              onSettings={() => setSettingsOpen(true)}
            />
          )}
        <div className="app-bar-actions">
          <UpdateIndicator
            state={updater.state}
            onDownload={() => void updater.download()}
            onRestart={requestUpdateInstall}
          />
          <button
            className="app-bar-button"
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="Open Settings"
            title="Settings"
          >
            <Settings size={18} />
          </button>
        </div>
      </header>

      <div className="app-window-actions" role="group" aria-label="Window actions">
        <button
          className="app-bar-button app-focus-toggle"
          type="button"
          inert={settingsOpen || !focusToggleAvailable}
          aria-hidden={settingsOpen || !focusToggleAvailable}
          disabled={settingsOpen || !focusToggleAvailable}
          onClick={terminalFocusMode ? exitTerminalFocus : enterTerminalFocus}
          aria-label={terminalFocusMode ? "Exit terminal focus" : "Focus terminal"}
          aria-pressed={terminalFocusMode}
          title={terminalFocusMode ? "Exit terminal focus" : "Focus terminal"}
        >
          {terminalFocusMode ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
        </button>
        <WindowControls platform={clientPlatform} />
      </div>

      {compactShell && navigationOpen && !terminalFocusMode && (
        <button
          type="button"
          className="navigation-backdrop"
          aria-label="Close navigation"
          onClick={() => {
            setNavigationOpen(false);
            navigationButtonRef.current?.focus();
          }}
        />
      )}
      <aside
        ref={sidebarRef}
        id="connection-navigation"
        {...behindSettings}
        inert={settingsOpen || (compactShell && !navigationOpen)}
        className={`${activeRemoteWorkspace ? "sidebar workspace-open" : "sidebar"}${navigationOpen ? " navigation-open" : ""}`}
      >
        {!macToolbarHeading && connectionsHeading}
        <div className="sidebar-search-row">
          <label className="search-field sidebar-search">
            <Search size={14} />
            <input
              value={hostSearch}
              onChange={(event) => setHostSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Escape" || !hostSearch) return;
                event.preventDefault();
                event.stopPropagation();
                setHostSearch("");
              }}
              placeholder="Search"
              aria-label="Filter connections by name, group, or tag"
            />
          </label>
          <button
            className="icon-button sidebar-add"
            type="button"
            title="Add connection"
            aria-label="Add connection"
            onClick={() => setDialogConnection("new")}
          >
            <Plus size={16} />
          </button>
        </div>
        <SidebarSections
          hosts={
            <nav className="host-list" aria-label="Saved connections">
              {matchingConnections?.map((connection) => renderConnectionRow(connection))}
              {connectionSections.map((section) => {
                const { collapsed } = section;
                return (
                  <section className="connection-group-section" key={section.id ?? "ungrouped"}>
                    <button
                      className="connection-group-heading"
                      type="button"
                      onClick={() => toggleConnectionGroup(section.id, !section.collapsed)}
                      aria-expanded={!collapsed}
                    >
                      <ChevronDown size={13} />
                      <span>{section.name}</span>
                      <small>{section.connections.length}</small>
                    </button>
                    {!collapsed && section.connections.map(renderConnectionRow)}
                  </section>
                );
              })}
              {(matchingConnections ? !matchingConnections.length : !connections.length) && (
                <p className="sidebar-empty">
                  {matchingConnections ? "No matches" : "No connections yet"}
                </p>
              )}
            </nav>
          }
          capabilities={
            activeRemoteWorkspace &&
            !activeRemoteWorkspace.container && (
              <div className="workspace-navigation">
                <nav className="feature-nav" aria-label="Workspace features">
                  {offeredNavigation.map(({ id, label, icon: Icon }) => (
                    <button
                      className={activeRemoteWorkspace.view === id ? "active" : ""}
                      type="button"
                      key={id}
                      aria-current={activeRemoteWorkspace.view === id ? "page" : undefined}
                      onClick={() => {
                        closeSettings(() =>
                          updateWorkspace(activeRemoteWorkspace.id, { view: id }),
                        );
                        setNavigationOpen(false);
                        if (compactShell) navigationButtonRef.current?.focus();
                      }}
                    >
                      <Icon size={17} strokeWidth={1.8} /> {label}
                    </button>
                  ))}
                </nav>
              </div>
            )
          }
        />
      </aside>

      <main className="workspace-shell" {...behindSettings}>
        {(workspaces.length > 0 || canOpenNewTerminal) && (
          <nav className="session-tabs" aria-label="Open Workspaces">
            <WorkspaceTabScroller
              activeTabId={activeWorkspaceId}
              arrangementKey={tabArrangementKey}
              items={workspaceTabOptions}
              onCloseAll={closeAllTerminals}
              onReorder={moveTabTo}
              onDragOut={splitAvailable ? tabDragOut : undefined}
              menuAlwaysShown
              trailing={
                <span className="session-new-terminal-anchor" data-new-terminal-menu>
                  <button
                    ref={newTerminalButtonRef}
                    className={
                      workspaces.length
                        ? "session-new-terminal"
                        : "session-new-terminal session-new-terminal-empty"
                    }
                    type="button"
                    onClick={() => openNewTerminalMenu()}
                    disabled={!canOpenNewTerminal && !splitAvailable}
                    aria-haspopup="dialog"
                    aria-label="New terminal"
                    aria-expanded={newTerminalMenuOpen}
                    title={splitAvailable ? "New terminal or split" : "New terminal"}
                  >
                    <Plus size={16} />
                    {!workspaces.length && <span>New terminal</span>}
                  </button>
                  {newTerminalMenuPresent && (
                    <TerminalTargetMenu
                      label="New terminal"
                      className="new-terminal-menu"
                      groups={splitting ? splitTargetGroups : newTerminalGroups}
                      style={newTerminalMenuAt ?? undefined}
                      closing={newTerminalMenuClosing}
                      footer={
                        !splitting &&
                        administratorGroupOffered &&
                        !administratorLocalShells.length && (
                          <details className="terminal-administrator-setup">
                            <summary>
                              <ShieldAlert size={14} />
                              Run as administrator
                              <ChevronDown size={12} />
                            </summary>
                            <p>{administratorTerminalNote(administratorTerminalStatus)}</p>
                          </details>
                        )
                      }
                      onClose={() => {
                        setNewTerminalMenuOpen(false);
                        newTerminalButtonRef.current?.focus();
                      }}
                    >
                      {splitAvailable && (
                        <div className="terminal-open-modes" role="group" aria-label="Open as">
                          {(
                            [
                              ["tab", null, "New tab", "New tab"],
                              ["vertical", "vertical", "Split right", "Split right, side by side"],
                              [
                                "horizontal",
                                "horizontal",
                                "Split down",
                                "Split down, top and bottom",
                              ],
                            ] as const
                          ).map(([preview, direction, label, name]) => {
                            const active = direction
                              ? splitting && splitDirection === direction
                              : !splitting;
                            return (
                              <button
                                key={preview}
                                className={active ? "active" : ""}
                                type="button"
                                disabled={direction !== null && !canSplitTerminal}
                                onPointerEnter={() => setPointedSplit(direction)}
                                onPointerLeave={() => setPointedSplit(null)}
                                onFocus={() => setPointedSplit(direction)}
                                onBlur={() => setPointedSplit(null)}
                                onClick={() => {
                                  setNewTerminalMode(direction ? "split" : "tab");
                                  if (direction) setSplitDirection(direction);
                                }}
                                aria-pressed={active}
                                aria-label={name}
                              >
                                <span
                                  className={`terminal-open-preview ${preview}`}
                                  aria-hidden="true"
                                >
                                  <i />
                                  <i />
                                  {preview === "tab" && <i />}
                                </span>
                                <span>{label}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </TerminalTargetMenu>
                  )}
                </span>
              }
            >
              {terminalFocusMode
                ? (() => {
                    const renderedGroups = new Set<string>();
                    return workspaces.flatMap((workspace) => {
                      const group = terminalGroupForWorkspace(terminalGroups, workspace.id);
                      if (!group) return [renderWorkspaceTab(workspace)];
                      if (renderedGroups.has(group.id)) return [];
                      renderedGroups.add(group.id);
                      const members = getTerminalLayoutIds(group.layout).flatMap((workspaceId) => {
                        const workspace = workspaces.find((item) => item.id === workspaceId);
                        return workspace ? [workspace] : [];
                      });
                      const active = activeTerminalGroup?.id === group.id;
                      const state = members.some((member) => member.state === "error")
                        ? "error"
                        : members.some((member) => member.state === "connecting")
                          ? "connecting"
                          : members.some((member) => member.state === "disconnected")
                            ? "disconnected"
                            : "connected";
                      const activity = members.some(
                        (member) => terminalActivity[member.id] === "bell",
                      )
                        ? "bell"
                        : members.some((member) => terminalActivity[member.id])
                          ? "output"
                          : null;
                      return (
                        <div
                          className={active ? "session-tab-group active" : "session-tab-group"}
                          role="group"
                          aria-label={group.name}
                          data-tab-id={group.id}
                          data-drop-target={
                            (paneDrag?.drop?.kind === "tab" && paneDrag.drop.tabId === group.id) ||
                            undefined
                          }
                          {...contextMenuTrigger({ kind: "group", groupId: group.id })}
                          key={group.id}
                        >
                          <span className="session-tab-group-label">
                            <button
                              className="session-tab-group-main"
                              type="button"
                              onClick={() => selectTerminalGroup(group)}
                              aria-current={active ? "page" : undefined}
                              aria-label={`Open ${group.name} ${members.length} ${members.length === 1 ? "terminal" : "terminals"}`}
                              aria-describedby={`terminal-group-status-${group.id}`}
                            >
                              <LayoutPanelLeft size={13} strokeWidth={1.8} aria-hidden="true" />
                              <span>{group.name}</span> <small>{members.length}</small>
                              <span
                                className={`presence presence-${state}${members.some(workspaceProcessing) ? " presence-busy" : ""}`}
                                aria-hidden="true"
                              />
                              {activity === "bell" && (
                                <span
                                  className="terminal-activity terminal-activity-bell"
                                  aria-label="Terminal bell"
                                />
                              )}
                            </button>
                          </span>
                          <span className="sr-only" id={`terminal-group-status-${group.id}`}>
                            {members
                              .map(
                                (member) =>
                                  `${activityLabel(member)}: ${workspaceStatus(member)}${terminalActivity[member.id] === "bell" ? ", terminal bell" : terminalActivity[member.id] ? ", new output" : ""}`,
                              )
                              .join("; ")}
                          </span>
                          <button
                            className="session-tab-rename"
                            type="button"
                            onClick={() => setRenameGroupTarget(group)}
                            aria-label={`Rename group ${group.name}`}
                            title="Rename terminal group"
                          >
                            <Pencil size={12} />
                          </button>
                          <button
                            className="session-tab-close"
                            type="button"
                            onClick={() => confirmUngroup(group)}
                            aria-label={`Ungroup ${group.name}; terminals stay open`}
                            title="Ungroup terminals; keep every terminal open"
                          >
                            <Ungroup size={14} />
                          </button>
                        </div>
                      );
                    });
                  })()
                : workspaces.map((workspace) => renderWorkspaceTab(workspace))}
            </WorkspaceTabScroller>
            {terminalFocusMode && (
              <div
                className="session-window-drag-region"
                data-tauri-drag-region
                aria-hidden="true"
              />
            )}
            {activeWorkspace?.view === "terminal" && (
              <div className="session-tab-actions">
                <div
                  className="session-terminal-actions"
                  role="group"
                  aria-label="Terminal actions"
                >
                  <button
                    className="session-strip-button"
                    type="button"
                    onClick={() => toggleTerminalSearch(activeWorkspace.id)}
                    aria-expanded={!!terminalSearchOpen[activeWorkspace.id]}
                    aria-label="Find in terminal"
                    title="Find in terminal"
                  >
                    <Search size={15} />
                  </button>
                  <button
                    ref={scratchpadButtonRef}
                    className="session-strip-button"
                    type="button"
                    data-scratchpad-trigger
                    onClick={() => setScratchpadOpen((open) => !open)}
                    aria-label="Scratchpad"
                    title="Scratchpad"
                    aria-haspopup="dialog"
                    aria-expanded={scratchpadOpen}
                  >
                    <NotebookPen size={15} />
                  </button>
                  <button
                    className="session-strip-button"
                    type="button"
                    onClick={() =>
                      terminalHandlesRef.current.get(activeWorkspace.id)?.copySelection()
                    }
                    disabled={!terminalHasSelection[activeWorkspace.id]}
                    aria-label="Copy terminal selection"
                    title="Copy selection"
                  >
                    <Copy size={15} />
                  </button>
                  <button
                    className="session-strip-button"
                    type="button"
                    onClick={() =>
                      terminalHandlesRef.current.get(activeWorkspace.id)?.pasteClipboard()
                    }
                    disabled={activeTerminalEnded}
                    aria-label="Paste into terminal"
                    title="Paste"
                  >
                    <Clipboard size={15} />
                  </button>
                </div>
                {scratchpadPresent && activeWorkspace?.view === "terminal" && (
                  <TerminalScratchpad
                    style={scratchpadAt ?? undefined}
                    terminalScope={isLocalWorkspace(activeWorkspace) ? "local" : "connection"}
                    ownerId={
                      isLocalWorkspace(activeWorkspace)
                        ? activeWorkspace.id
                        : activeWorkspace.connectionId
                    }
                    ownerLabel={
                      isLocalWorkspace(activeWorkspace)
                        ? (activeWorkspace.label ?? activeWorkspace.shell.label)
                        : activeWorkspace.connectionSnapshot.displayName
                    }
                    canPaste={Boolean(activeWorkspace.sessionId) && !activeTerminalEnded}
                    onPaste={pasteNoteIntoTerminal}
                    closing={scratchpadClosing}
                    onClose={() => {
                      setScratchpadOpen(false);
                      scratchpadButtonRef.current?.focus();
                    }}
                  />
                )}
              </div>
            )}
          </nav>
        )}
        {terminalFocusMode && activeTerminalGroup && (
          <nav
            className="session-pane-tabs"
            aria-label={`Terminals in ${activeTerminalGroup.name}`}
          >
            <span className="session-pane-heading">Panes</span>
            <WorkspaceTabScroller
              activeTabId={activeWorkspaceId}
              arrangementKey={tabArrangementKey}
              menuLabel="All panes"
              items={getTerminalLayoutIds(activeTerminalGroup.layout).flatMap((id) => {
                const workspace = workspaces.find((item) => item.id === id);
                return workspace
                  ? [{ ...workspaceMenuOption(workspace), active: id === activeWorkspaceId }]
                  : [];
              })}
            >
              {getTerminalLayoutIds(activeTerminalGroup.layout).flatMap((id) => {
                const workspace = workspaces.find((item) => item.id === id);
                return workspace ? [renderWorkspaceTab(workspace, true)] : [];
              })}
            </WorkspaceTabScroller>
          </nav>
        )}

        {actionError && (
          <div className="inline-error app-action-error" role="alert">
            <span>{actionError}</span>
            <button type="button" onClick={() => setActionError(null)} aria-label="Dismiss error">
              <X size={14} />
            </button>
          </div>
        )}

        {activeWorkspace && (
          <section className="workspace-view">
            <div
              ref={terminalLayoutViewportRef}
              className={
                terminalSplitMode ? "workspace-content terminal-pane-layout" : "workspace-content"
              }
            >
              <div
                ref={terminalLayoutSurfaceRef}
                className="terminal-layout-surface"
                style={
                  terminalSplitMode && Number.isFinite(terminalGeometry.viewport.width)
                    ? terminalSurfaceScrolls
                      ? {
                          width: terminalGeometry.viewport.width,
                          height: terminalGeometry.viewport.height,
                        }
                      : { width: "100%", height: "100%" }
                    : undefined
                }
              >
                <Suspense fallback={<LoadingState label="Opening terminal…" />}>
                  {workspaces.map((workspace) => {
                    const terminalVisible =
                      activeWorkspace.view === "terminal" &&
                      visibleTerminalIds.includes(workspace.id);
                    const paneRect = terminalPaneRects[workspace.id];
                    const panePixels =
                      paneRect && getTerminalPanePixels(paneRect, terminalGeometry.viewport);
                    return (
                      <div
                        className={[
                          "terminal-workspace-pane",
                          terminalVisible ? "terminal-workspace-pane-visible" : "",
                          workspace.id === activeWorkspace.id ? "active" : "",
                          ...(terminalSplitMode && terminalVisible && paneRect
                            ? terminalPaneOuterEdges(paneRect).map((side) => `edge-${side}`)
                            : []),
                        ]
                          .filter(Boolean)
                          .join(" ")}
                        key={workspace.id}
                        data-workspace-id={workspace.id}
                        data-file-workspace={
                          terminalVisible && isRemoteWorkspace(workspace) && !workspace.container
                            ? workspace.id
                            : undefined
                        }
                        data-drop-label={
                          isRemoteWorkspace(workspace)
                            ? `Upload to ${workspace.connectionSnapshot.displayName} · Home folder`
                            : undefined
                        }
                        aria-hidden={!terminalVisible || undefined}
                        style={
                          terminalSplitMode && terminalVisible && paneRect
                            ? (panePixels ?? {
                                left: `${paneRect.left}%`,
                                top: `${paneRect.top}%`,
                                width: `${paneRect.width}%`,
                                height: `${paneRect.height}%`,
                              })
                            : undefined
                        }
                      >
                        <WorkspaceTerminal
                          workspace={workspace}
                          platform={clientPlatform}
                          settings={settings}
                          visible={terminalVisible}
                          active={terminalVisible && workspace.id === activeWorkspace.id}
                          findRequest={terminalFindRequests[workspace.id] ?? 0}
                          concealed={provisionalTerminals.concealed(workspace.id)}
                          keySignInMissing={
                            isRemoteWorkspace(workspace) &&
                            !workspace.container &&
                            keySignInConnections.has(workspace.connectionId)
                          }
                          handlers={terminalHandlers}
                          nativeClipboard={clientPlatform === "linux" || clientPlatform === "macos"}
                        />
                      </div>
                    );
                  })}
                </Suspense>
                {splitPreview && renderTabSplitPreview(splitPreview)}
                {paneDrag && renderPaneDrag(paneDrag)}
                {activeTerminalGroup && (
                  <TerminalLayoutControls
                    key={activeTerminalGroup.id}
                    layout={activeTerminalGroup.layout}
                    viewport={terminalGeometry.viewport}
                    available={availableTerminalSpace}
                    panes={terminalPaneRects}
                    container={terminalLayoutSurfaceRef}
                    labels={Object.fromEntries(
                      workspaces.map((workspace) => [
                        workspace.id,
                        workspaceDisplayLabel(workspace, workspaces),
                      ]),
                    )}
                    marks={Object.fromEntries(
                      getTerminalLayoutIds(activeTerminalGroup.layout).flatMap((id) => {
                        const workspace = workspaces.find((item) => item.id === id);
                        return workspace ? [[id, workspaceMark(workspace)]] : [];
                      }),
                    )}
                    onChange={(layout) =>
                      setTerminalGroups((groups) =>
                        groups.map((group) =>
                          group.id === activeTerminalGroup.id ? { ...group, layout } : group,
                        ),
                      )
                    }
                    onActivate={focusPane}
                    dragging={paneDrag?.source ?? null}
                    onGrab={grabPane}
                    onDetach={(id) => relocatePane(id, { kind: "own-tab" })}
                  />
                )}
                {activeTerminalGroup &&
                  getTerminalDividerHandles(
                    activeTerminalGroup.layout,
                    terminalGeometry.dividers,
                    visibleTerminalSpace,
                    availableTerminalSpace,
                  ).map((divider, index) => {
                    const vertical = divider.direction === "vertical";
                    const { rectangle } = divider;
                    const changeRatio = (ratio: number) =>
                      setTerminalGroups((groups) =>
                        groups.map((group) =>
                          group.id === activeTerminalGroup.id
                            ? {
                                ...group,
                                layout: resizeTerminalHandle(group.layout, divider, ratio),
                              }
                            : group,
                        ),
                      );
                    return (
                      <ResizeDivider
                        key={`${activeTerminalGroup.id}:${divider.path}:${divider.direction}`}
                        label={`Resize terminal split ${index + 1}`}
                        orientation={vertical ? "vertical" : "horizontal"}
                        value={divider.position}
                        min={divider.min}
                        max={divider.max}
                        className="terminal-layout-divider"
                        style={
                          vertical
                            ? {
                                left: `${rectangle.left + (rectangle.width * divider.position) / divider.size}%`,
                                top: `${rectangle.top}%`,
                                height: `${rectangle.height}%`,
                              }
                            : {
                                top: `${rectangle.top + (rectangle.height * divider.position) / divider.size}%`,
                                left: `${rectangle.left}%`,
                                width: `${rectangle.width}%`,
                              }
                        }
                        onChange={(size) => changeRatio(size / divider.size)}
                        onReset={() => changeRatio(0.5)}
                      />
                    );
                  })}
              </div>
              {activeRemoteWorkspace && activeConnection && activeSavedConnection && (
                <ConnectionSection
                  key={connectionTargetKey(activeConnection)}
                  section={activeRemoteWorkspace.view}
                  layout={panelLayout}
                >
                  <WorkspaceInspection
                    workspace={activeRemoteWorkspace}
                    windowsHost={windowsWorkspace}
                    macosHost={!!macosWorkspace}
                    capabilities={hostCapabilities[activeConnection.id] ?? null}
                    keySignInMissing={keySignInConnections.has(activeConnection.id)}
                    settings={settings}
                    logTailOptions={settingsContract.logTailOptions}
                    focusUnit={
                      systemdPortFocus?.workspaceId === activeRemoteWorkspace.id &&
                      systemdPortFocus.target === connectionTargetKey(activeConnection)
                        ? systemdPortFocus.unit
                        : undefined
                    }
                    focusEndpoint={
                      portFocus?.workspaceId === activeRemoteWorkspace.id ? portFocus : undefined
                    }
                    handlers={inspectionHandlers}
                  />
                </ConnectionSection>
              )}
            </div>
          </section>
        )}

        {activeWorkspace ? null : bootError ? (
          <ErrorState message={bootError} />
        ) : (
          <section className="empty-workspace">
            <h1>{connections.length ? "Select a connection" : "No connections yet"}</h1>
            {compactShell ? (
              <button
                type="button"
                className="secondary-button"
                onClick={() => setNavigationOpen(true)}
              >
                Connections
              </button>
            ) : (
              <p>
                {connections.length
                  ? offeredShells.length
                    ? "Choose a saved connection from the sidebar, or open a local terminal from New terminal in the header."
                    : "Choose a saved connection from the sidebar to open it."
                  : offeredShells.length
                    ? "Use Add connection (+) in the sidebar to save an SSH destination, or open a local terminal from New terminal in the header."
                    : "Use Add connection (+) in the sidebar to save an SSH destination."}
              </p>
            )}
            {!connections.length && (
              <p className="empty-workspace-note">
                The connection editor can test read-only inspection access before you save.
              </p>
            )}
            {environment && !environment.sshPath && (
              <p className="inline-warning">
                {clientPlatform === "windows"
                  ? "Windows OpenSSH was not detected. Install the OpenSSH Client optional feature first."
                  : clientPlatform === "macos"
                    ? "The macOS OpenSSH client was not found at /usr/bin/ssh or on PATH."
                    : clientPlatform === "linux"
                      ? "OpenSSH was not detected. Install the openssh-client package."
                      : "Control Room supports Windows, Linux, and macOS clients."}
              </p>
            )}
          </section>
        )}
      </main>

      {settingsOpen && (
        <SettingsPane
          settings={settings}
          defaults={settingsContract.defaults}
          logTailOptions={settingsContract.logTailOptions}
          localShells={localShells}
          environment={environment}
          appVersion={updater.currentVersion}
          onCheckForUpdates={updater.checkNow}
          updateState={updater.state}
          onDownloadUpdate={() => void updater.download()}
          onRestartToUpdate={requestUpdateInstall}
          onSaved={(saved) => {
            setSettingsContract({ ...settingsContract, current: saved });
            setSettingsDirty(false);
          }}
          organization={{
            groups: connectionGroups,
            tags: knownTags,
            onGroupsChange: setConnectionGroups,
            onTagsChange: setKnownTags,
            onGroupDeleted: handleGroupDeleted,
            onTagUpdated: handleTagUpdated,
            onTagDeleted: handleTagDeleted,
          }}
          panelsResized={Object.keys(panelSizes).length > 0}
          onResetPanelSizes={() => setPanelSizes({})}
          onClose={closeSettings}
          onDirtyChange={setSettingsDirty}
        />
      )}

      {dialogConnection && (
        <ConnectionDialog
          connection={dialogConnection === "new" ? undefined : dialogConnection}
          capabilities={
            dialogConnection === "new" ? undefined : hostCapabilities[dialogConnection.id]
          }
          groups={connectionGroups}
          knownTags={knownTags}
          globalSudoEnabled={settings.globalSudoEnabled}
          savedDestinations={connections.map((connection) => connection.destination)}
          onClose={() => setDialogConnection(null)}
          onSaved={saveConnection}
          onImported={(imported) => imported.forEach(rememberSavedConnection)}
        />
      )}
      {remoteShellRequest && (
        <RemoteShellDialog
          connection={remoteShellRequest.connection}
          onCapabilities={rememberCapabilities}
          onKeySignIn={keySignInSucceeded}
          discovery={remoteShellRequest.discovery}
          onClose={closeRemoteShellRequest}
          onSelect={selectRemoteShell}
        />
      )}

      {securityTarget && (
        <SshSecurityDialog
          connection={securityTarget}
          onClose={() => setSecurityTarget(null)}
          onSetUpKeySignIn={() => {
            setSecurityTarget(null);
            setKeySignInTarget(securityTarget);
          }}
        />
      )}

      {keySignInTarget && (
        <KeySignInDialog
          connection={keySignInTarget}
          onClose={() => setKeySignInTarget(null)}
          onSuccess={keySignInSucceeded}
        />
      )}

      {renameTarget && (
        <PromptDialog
          title="Rename workspace"
          label="Workspace label"
          description={
            isLocalWorkspace(renameTarget)
              ? "Leave it empty to use the shell name."
              : "Leave it empty to use the connection name."
          }
          defaultValue={renameTarget.label ?? duplicateLabel(renameTarget)}
          placeholder={workspaceTargetName(renameTarget)}
          submitLabel="Rename"
          onSubmit={(value) => {
            updateWorkspace(renameTarget.id, { label: value.trim() || null });
            setRenameTarget(null);
          }}
          onClose={() => setRenameTarget(null)}
        />
      )}

      {renameGroupTarget && (
        <PromptDialog
          title="Rename terminal group"
          label="Group name"
          description="This name appears in the Workspace tab strip."
          defaultValue={renameGroupTarget.name}
          placeholder="Terminal group"
          submitLabel="Rename"
          onSubmit={(value) => {
            setTerminalGroups((current) =>
              renameTerminalGroup(current, renameGroupTarget.id, value),
            );
            setRenameGroupTarget(null);
          }}
          onClose={() => setRenameGroupTarget(null)}
        />
      )}

      {presetPrompt && (
        <PromptDialog
          title={presetPrompt === "new" ? "Save as preset" : "Rename preset"}
          label="Preset name"
          description={
            presetPrompt === "new"
              ? "Saves your open tabs and groups. Running programs are not saved."
              : undefined
          }
          defaultValue={presetPrompt === "new" ? "" : presetPrompt.name}
          placeholder="Preset name"
          submitLabel={presetPrompt === "new" ? "Save" : "Rename"}
          onSubmit={submitPresetName}
          onClose={() => setPresetPrompt(null)}
        />
      )}

      {updater.notice && (
        <WhatsNewDialog notice={updater.notice} onDismiss={updater.dismissNotice} />
      )}

      {contextMenuPresent && contextMenu && openMenuContent && (
        <ContextMenu
          content={openMenuContent}
          anchor={contextMenu.anchor}
          trigger={contextMenu.trigger}
          closing={contextMenuClosing}
          onClose={() => setContextMenuOpen(false)}
        />
      )}

      {confirmState && (
        <ConfirmDialog
          title={confirmState.title}
          message={confirmState.message}
          confirmLabel={confirmState.confirmLabel}
          danger={confirmState.danger}
          onConfirm={() => {
            const run = confirmState.onConfirm;
            setConfirmState(null);
            run();
          }}
          onClose={() => setConfirmState(null)}
        />
      )}
    </div>
  );
}
