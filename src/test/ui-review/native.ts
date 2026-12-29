import {
  capabilities,
  connection,
  container,
  containerDetails,
  failedService,
  service,
  settings,
  socket,
} from "../app-fixtures";
import { sshSecurityReport } from "../security-fixtures";
import { systemdInspection } from "../systemd-fixtures";
import { KEY_PASSPHRASE_WRONG, KEY_SIGN_IN_REQUIRED, NEW_KEY_ID } from "../../generated/ipc";
import type {
  EstablishedConnections,
  FirewallStatus,
  ListeningSocket,
  PersistedWorkspaceState,
  WorkspacePreset,
} from "../../types";
import registry from "./scenarios.json";

const moduleParams = new URL(import.meta.url).searchParams;
const params = moduleParams.has("scenario") ? moduleParams : new URLSearchParams(location.search);
const scenario = params.get("scenario") ?? "settings";
const state = params.get("state") ?? "populated";
const linux = scenario === "settings" && state.startsWith("linux-");
const loading = scenario === "loading" ? state : null;
const pending = <T>() => new Promise<T>(() => {});
let securityChecks = 0;
const keySignInPicker = scenario === "dialogs" && state.startsWith("key-sign-in-");
const firstMacConnection = scenario === "dialogs" && state === "mac-shell-picker";
const windowsHost =
  loading === "windows-services" ||
  loading === "shell-picker" ||
  keySignInPicker ||
  (scenario === "services" && state === "windows");
const macHost = scenario === "services" && state === "macos";
const keySignInMissing =
  (scenario === "pages" && state === "key-sign-in") ||
  (scenario === "terminal" && state === "key-sign-in-notice");
const newHostTerminal = loading === "new-host-terminal";
const portsPopulated = scenario === "ports" && state === "populated";
const portsCollectedAt = "2026-11-01T09:59:58Z";
const populatedPorts: ListeningSocket[] = [
  {
    ...socket,
    id: "tcp:0.0.0.0:22",
    port: 22,
    processName: "sshd",
    processId: 812,
    systemdUnit: "ssh.service",
  },
  {
    ...socket,
    id: "tcp:[::]:22",
    addressFamily: "ipv6",
    localAddress: "::",
    port: 22,
    processName: "sshd",
    processId: 812,
    systemdUnit: "ssh.service",
  },
  {
    ...socket,
    id: "tcp:0.0.0.0:443",
    port: 443,
    processName: "docker-proxy",
    processId: 2210,
    systemdUnit: "docker.service",
  },
  {
    ...socket,
    id: "tcp:127.0.0.1:5432",
    localAddress: "127.0.0.1",
    port: 5432,
    processName: "postgres",
    processId: 1045,
    systemdUnit: "postgresql.service",
  },
  {
    ...socket,
    id: "udp:127.0.0.53:53",
    protocol: "udp",
    localAddress: "127.0.0.53",
    port: 53,
    processName: "systemd-resolve",
    processId: 601,
    systemdUnit: "systemd-resolved.service",
  },
];
const populatedConnections: EstablishedConnections = {
  groups: [
    {
      key: "tcp:443:docker-proxy",
      protocol: "tcp",
      localPort: 443,
      processName: "docker-proxy",
      processId: 2210,
      systemdUnit: "docker.service",
      established: 12,
      remoteAddressCount: 3,
      remotes: [
        { address: "203.0.113.24", count: 7 },
        { address: "198.51.100.9", count: 4 },
        { address: "192.0.2.31", count: 1 },
      ],
    },
    {
      key: "tcp:22:sshd",
      protocol: "tcp",
      localPort: 22,
      processName: "sshd",
      processId: 812,
      systemdUnit: "ssh.service",
      established: 1,
      remoteAddressCount: 1,
      remotes: [{ address: "192.0.2.15", count: 1 }],
    },
  ],
  totalEstablished: 13,
  truncated: false,
  collectedAt: portsCollectedAt,
};
const populatedFirewall: FirewallStatus = {
  backend: "ufw",
  available: true,
  active: true,
  defaultIncoming: "deny",
  rules: [22, 443].map((port) => ({
    to: `${port}/tcp`,
    port,
    protocol: "tcp",
    action: "ALLOW",
    from: "Anywhere",
    ipv6: false,
  })),
  collectedAt: portsCollectedAt,
};
const lockedKeyState =
  state === "key-sign-in-passphrase" ||
  state === "key-sign-in-agent-off" ||
  state === "key-sign-in-wrong-passphrase";
const fixtureKeys = [
  {
    id: "C:\\Users\\fixture\\.ssh\\id_ed25519",
    fileName: "id_ed25519",
    path: "C:\\Users\\fixture\\.ssh\\id_ed25519",
    keyType: "ED25519",
    fingerprint: "SHA256:Xb3qL9mPz7Tk2RwAaExampleFingerprint",
    hasPassphrase: false,
    inAgent: false,
  },
  {
    id: "C:\\Users\\fixture\\.ssh\\work_rsa",
    fileName: "work_rsa",
    path: "C:\\Users\\fixture\\.ssh\\work_rsa",
    keyType: "RSA",
    fingerprint: "SHA256:Qe8vN2kd0Example",
    hasPassphrase: true,
    inAgent: false,
  },
  {
    id: "C:\\Users\\fixture\\.ssh\\example-deployment-production-long-name_ed25519",
    fileName: "example-deployment-production-long-name_ed25519",
    path: "C:\\Users\\fixture\\.ssh\\example-deployment-production-long-name_ed25519",
    keyType: "ED25519",
    fingerprint: "SHA256:Lg7nmExample",
    hasPassphrase: false,
    inAgent: true,
  },
];
if (
  !Object.hasOwn(registry.scenarios, scenario) ||
  !registry.scenarios[scenario as keyof typeof registry.scenarios].states.includes(state)
)
  throw new Error("Unknown UI review scenario/state");

const host = {
  ...connection(),
  displayName: "Example host",
  groupId: scenario === "sidebar" ? "example-group-lab" : null,
  historyEnabled: (scenario === "pages" && state === "history") || loading === "history",
};
const units = [
  { ...service, id: "worker.service", description: "Example queue worker" },
  { ...failedService, id: "backup.service", description: "Example backup" },
  ...Array.from({ length: state === "overflow" ? 80 : 6 }, (_, index) => ({
    ...service,
    id: `example-${String(index + 1).padStart(2, "0")}.service`,
    description: "Synthetic service",
  })),
];
if (state === "overflow") {
  units[0].id = `example-${"long-unit-name-".repeat(12)}worker.service`;
  units[0].description = "Synthetic long description. ".repeat(15);
}
const workspaceView = {
  files: "files",
  systemd: "services",
  sidebar: "services",
  services: "services",
  scratchpad: "terminal",
  splits: "terminal",
  tabs: "terminal",
  dialogs: firstMacConnection || keySignInPicker ? undefined : "terminal",
  metrics: "terminal",
  terminal: "terminal",
  ports: "ports",
  logs: "logs",
  pages:
    {
      "container-terminal": "docker",
      "history-restart": "history",
      "key-sign-in": "services",
    }[state] ?? state,
  loading: {
    "systemd-inspector": "services",
    "windows-services": "services",
    history: "history",
    logs: "logs",
    docker: "docker",
    "docker-inspector": "docker",
    ports: "ports",
    "ports-discovering": "ports",
  }[state],
}[scenario] as
  "files" | "services" | "terminal" | "ports" | "docker" | "logs" | "history" | undefined;
const windowsServices = [
  ["Spooler", "Print Spooler", "running", "Auto", 2104],
  ["sshd", "OpenSSH SSH Server", "running", "Auto", 3312],
  ["W32Time", "Windows Time", "running", "Manual", 1188],
  ["WinRM", "Windows Remote Management (WS-Management)", "paused", "Manual", 1420],
  ["wuauserv", "Windows Update", "stopped", "Manual", null],
  ["ExampleWorker", "Example queue worker", "stopped", "Auto", null],
].map(([id, displayName, state, startMode, processId]) => ({
  id,
  displayName,
  description: `Example description for ${displayName}.`,
  state,
  startMode,
  processId,
}));
const launchdServices = [
  ["system/com.example.worker", "Example queue worker", "daemon", "failed", "exited 78"],
  ["system/com.openssh.sshd", "Secure shell server", "daemon", "active", "running"],
  ["system/com.apple.mDNSResponder", "Multicast DNS", "daemon", "active", "running"],
  ["gui/501/com.example.sync", "Example sync agent", "agent", "active", "running"],
  ["gui/501/com.apple.Finder", "Finder", "agent", "inactive", "waiting"],
].map(([id, description, unitType, activeState, subState]) => ({
  ...units[0],
  id,
  description,
  unitType,
  activeState,
  subState,
}));
const containers = [
  {
    ...container,
    name: "example-web",
    image: "nginx:1.27",
    composeProject: "example",
    composeService: "web",
  },
  {
    ...container,
    id: "b".repeat(64),
    name: "example-worker",
    image: "example/worker:2.4",
    ports: "",
    composeProject: "example",
    composeService: "worker",
  },
  {
    ...container,
    id: "c".repeat(64),
    name: "example-cache",
    image: "redis:7",
    state: "exited",
    status: "Exited (0) 2 hours ago",
    ports: "",
  },
];
const historyEntries = [
  ["systemctl status worker.service", 0, "/srv/example"],
  ["journalctl -u worker.service -n 200", 0, "/srv/example"],
  ["docker compose up -d", 0, "/srv/example"],
  ["curl -fsS http://localhost:8080/health", 7, "/srv/example"],
  ["ls -la /var/log", 0, "/home/fixture"],
].map(([command, exitCode, cwd], index) => ({
  id: `history-${index}`,
  connectionId: "host-a",
  sessionId: "example-session",
  command: command as string,
  cwd: cwd as string,
  startedAt: `2026-11-01T09:${String(40 + index * 4).padStart(2, "0")}:00Z`,
  finishedAt: `2026-11-01T09:${String(40 + index * 4).padStart(2, "0")}:02Z`,
  exitCode: exitCode as number,
  shell: "bash",
}));
const portsTimeout =
  "Connection timed out: ssh: connect to host 192.0.2.10 port 22: Connection timed out";
const portsQueueBusy = "Remote operation queue was busy for 4 seconds";
const groups =
  scenario === "dialogs" || scenario === "sidebar"
    ? [
        { id: "example-group-lab", name: "Homelab", position: 0, collapsed: false },
        { id: "example-group-cloud", name: "Cloud", position: 1, collapsed: false },
      ]
    : [];
const tags =
  scenario === "dialogs" && state !== "groups-no-tags"
    ? [
        { id: "example-tag-critical", name: "critical", color: "#c2410c" },
        { id: "example-tag-docker", name: "docker", color: "#2563eb" },
      ]
    : [];
const sidebarHosts = Array.from(
  { length: scenario !== "sidebar" ? 0 : state === "short" ? 2 : 22 },
  (_, index) => ({
    ...connection(`example-host-${index + 1}`),
    displayName: `example-${String(index + 1).padStart(2, "0")}`,
    destination: `10.0.${index < 8 ? 1 : 2}.${index + 10}`,
    groupId: index < 8 ? "example-group-lab" : "example-group-cloud",
  }),
);
const metricsSettings =
  (scenario === "dialogs" && state === "metrics") ||
  scenario === "metrics" ||
  (scenario === "settings" && state === "monitoring")
    ? { ...settings, hostMetricsEnabled: true }
    : settings;
const metricsStart = Date.parse("2026-11-01T10:00:00Z");

const EXAMPLE_RELEASE_NOTES = [
  "## Download",
  "",
  "- **Windows:** [Installer](https://example.invalid/Control.Room_0.0.1_x64-setup.exe)",
  "- **Linux:** [Debian package](https://example.invalid/Control.Room_0.0.1_amd64.deb)",
  "",
  "Checksums: [SHA256SUMS.txt](https://example.invalid/SHA256SUMS.txt)",
  "",
  "## What’s new",
  "",
  "- **Import hosts.** Add connections from the hosts in your SSH config.",
  "- **Right-click menus** for tabs, split groups and saved connections.",
  "- **Launch at sign-in.** A new option in **Settings → General & Monitoring**.",
  "",
  "## Fixes",
  "",
  "- Pasted text can no longer break out of paste mode.",
].join("\n");

function trendSample() {
  const now = Date.now();
  const seconds = (now - metricsStart) / 1000;
  const age = 600 - seconds;
  if (scenario === "metrics" && state === "reading") return pending<never>();
  if (scenario === "metrics" && (state === "unavailable" || (state === "stale" && age < 30)))
    throw new Error("Connection timed out: ssh: connect to host 192.0.2.10 port 22");
  const wave = (period: number, phase = 0) => Math.sin((seconds / period) * Math.PI * 2 + phase);
  const burst = Math.max(0, wave(95, 1.2)) ** 6;
  return Promise.resolve({
    sampledAt: new Date(now).toISOString(),
    cpuPercent: Math.round((18 + 9 * wave(70) + 4 * wave(13, 0.7) + 26 * burst) * 10) / 10,
    memoryTotalKib: 32_190_000,
    memoryAvailableKib: Math.round(16_100_000 - 1_400_000 * (seconds / 600) - 300_000 * wave(180)),
    gpuPercent:
      state !== "short-history" && age > 70 && age < 95
        ? null
        : Math.round((6 + 4 * wave(40, 2) + 38 * burst) * 10) / 10,
    diskTotalKib: null,
    diskFreeKib: null,
    diskLabel: null,
    diskReadBytesPerSecond: Math.round((0.4 + 12.6 * burst) * 1024 * 1024),
    diskWriteBytesPerSecond: Math.round(
      (180 + 120 * Math.max(0, wave(25))) * 1024 + 2.1 * burst * 1024 * 1024,
    ),
    uptimeSeconds: 259_200 + Math.round(seconds),
  });
}
const journalMessages = [
  "Started example-worker.service - Example queue worker.",
  "worker: connected to queue example at 10.0.0.12:5672",
  "worker: processing batch 4812 (128 jobs)",
  "worker: batch 4812 finished in 1.84s",
  "worker: warning: queue depth 1200 exceeds soft limit 1000",
  "worker: processing batch 4813 (128 jobs)",
  "worker: error: job 99172 failed: upstream returned 503 Service Unavailable",
  "worker: retrying job 99172 in 5s (attempt 2 of 5)",
  'worker: request payload={"id":99172,"tenant":"example","items":[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20],"trace":"0f4c2a9e7b1d4c6a8e3f5b2d9c7a1e4f"} status=retry',
  "worker: batch 4813 finished in 2.07s",
  'time="{time}" level=debug msg="worker: heartbeat ok"',
];
const journalOutput = Array.from({ length: 48 }, (_, index) => {
  const second = String(index % 60).padStart(2, "0");
  const micros = String(104233 + index * 7919).slice(0, 6);
  const message = journalMessages[index % journalMessages.length].replace(
    "{time}",
    `2026-11-01T09:58:${second}.${micros}Z`,
  );
  return `2026-11-01T09:58:${second}.${micros}+00:00 example-host worker[1234]: ${message}
`;
}).join("");
const containerTerminals =
  scenario === "pages" && state === "container-terminal"
    ? containers.slice(0, 2).map(({ id, name, image }) => ({
        id: `example-container-${name}`,
        connectionId: host.id,
        localShellId: null,
        container: { id, name, image },
        label: null,
        view: "terminal" as const,
        historyPaused: false,
      }))
    : [];
const splitPanes =
  scenario === "splits" && state !== "focus" && state !== "split-preview"
    ? ["worker", "logs", "db"].slice(0, state === "three-pane" || state === "before-focus" ? 3 : 2)
    : [];
const splitTerminals = splitPanes.slice(1).map((label) => ({
  id: `example-${label}`,
  connectionId: host.id,
  localShellId: null,
  label,
  view: "terminal" as const,
  historyPaused: false,
}));
const secondGroupPanes = scenario === "splits" && state.startsWith("pane-to-");
const secondGroupTerminals = (secondGroupPanes ? ["api", "cache", "notes"] : []).map((label) => ({
  id: `example-${label}`,
  connectionId: host.id,
  localShellId: null,
  label,
  view: "terminal" as const,
  historyPaused: false,
}));
const leaf = (workspaceId: string) => ({ kind: "leaf" as const, workspaceId });
const workspace: PersistedWorkspaceState = {
  panelSizes: {},
  workspaces: workspaceView
    ? [
        {
          id: "example-workspace",
          connectionId: host.id,
          localShellId: null,
          label: splitPanes[0] ?? null,
          view: workspaceView,
          historyPaused: false,
        },
        ...containerTerminals,
        ...splitTerminals,
        ...secondGroupTerminals,
      ]
    : [],
  activeWorkspaceId: containerTerminals[0]?.id ?? (workspaceView ? "example-workspace" : null),
  terminalGroups: splitPanes.length
    ? [
        {
          id: "example-group",
          name: "Group 1",
          layout: {
            kind: "split",
            direction: "vertical",
            first: leaf("example-workspace"),
            second:
              splitPanes.length > 2
                ? {
                    kind: "split",
                    direction: "horizontal",
                    first: leaf("example-logs"),
                    second: leaf("example-db"),
                  }
                : leaf("example-logs"),
          },
        },
        ...(secondGroupPanes
          ? [
              {
                id: "example-group-2",
                name: "Deploy",
                layout: {
                  kind: "split" as const,
                  direction: "vertical" as const,
                  first: leaf("example-api"),
                  second: leaf("example-cache"),
                },
              },
            ]
          : []),
      ]
    : [],
  terminalLayout: null,
};
const workspacePresets: WorkspacePreset[] =
  scenario === "tabs" && state.startsWith("preset")
    ? ["Morning checks", "Deploy"].map((name, index) => ({
        id: `example-preset-${index}`,
        name,
        state: {
          ...workspace,
          workspaces: ["worker", "logs", "db"].slice(index).map((label) => ({
            id: `example-${label}`,
            connectionId: host.id,
            localShellId: null,
            label,
            view: "terminal" as const,
            historyPaused: false,
          })),
          activeWorkspaceId: "example-logs",
          terminalGroups: index
            ? []
            : [
                {
                  id: "example-group",
                  name: "Watch",
                  layout: {
                    kind: "split" as const,
                    direction: "vertical" as const,
                    first: leaf("example-worker"),
                    second: leaf("example-logs"),
                  },
                },
              ],
        },
      }))
    : [];
const splitOutputs = [
  [
    "example$ journalctl -u worker.service -f",
    "Nov 01 09:59:41 example worker[1234]: warning: retrying job 41",
    "Nov 01 10:00:00 example worker[1234]: Idle, waiting for jobs",
    "^C",
    "example$ ",
  ],
  [
    "example$ tail -n 2 /var/log/nginx/access.log",
    '10.0.0.7 - - "GET /health HTTP/1.1" 200 2',
    "example$ ",
  ],
  ["example$ psql -c 'select count(*) from jobs'", " count", "-------", "  4812", "example$ "],
];
const sshConfigHost = (
  alias: string,
  hostName: string | null,
  user: string | null,
  extra: { port?: number; proxyJump?: string } = {},
) => ({ alias, hostName, user, port: extra.port ?? null, proxyJump: extra.proxyJump ?? null });
const sshConfigHosts = {
  hosts: [
    sshConfigHost("bastion", "bastion.example.com", "admin"),
    sshConfigHost("prod-db", "10.0.4.12", "deploy", { proxyJump: "bastion" }),
    sshConfigHost("prod-web-1", "10.0.4.21", "deploy", { proxyJump: "bastion" }),
    sshConfigHost("staging", "staging.example.com", "deploy", { port: 2222 }),
    sshConfigHost("nas", "192.168.1.20", null),
    sshConfigHost("github.com", null, "git"),
    ...Array.from({ length: state === "import-hosts-many" ? 18 : 0 }, (_, index) =>
      sshConfigHost(
        `lab-node-${String(index + 1).padStart(2, "0")}`,
        `10.20.0.${index + 10}`,
        "ops",
      ),
    ),
  ],
  skippedPatterns: ["*", "*.internal"],
};
const stagingHost = { ...connection("host-b"), displayName: "Staging host" };
const tabShells = [
  { id: "git-bash", kind: "git-bash" as const, label: "Git Bash", elevated: false },
  {
    id: "windows-powershell",
    kind: "windows-powershell" as const,
    label: "Windows PowerShell",
    elevated: false,
  },
  {
    id: "command-prompt",
    kind: "command-prompt" as const,
    label: "Command Prompt",
    elevated: false,
  },
  { id: "wsl:Ubuntu-24.04", kind: "wsl" as const, label: "WSL: Ubuntu-24.04", elevated: false },
  { id: "wsl:Debian", kind: "wsl" as const, label: "WSL: Debian", elevated: false },
];
const administratorTabShells = [
  {
    id: "windows-powershell-administrator",
    kind: "windows-powershell" as const,
    label: "Windows PowerShell",
    elevated: true,
  },
  {
    id: "command-prompt-administrator",
    kind: "command-prompt" as const,
    label: "Command Prompt",
    elevated: true,
  },
];
const colorPresetStates = new Set<string | null>([
  "terminal-colors",
  "color-preset",
  "color-preset-add",
  "color-preset-delete",
]);
const productionColors = {
  id: "7d3f7a52-3e0b-4d0e-9f5a-2f6d1c0b8a11",
  name: "Production",
  terminalForeground: "#f5e0dc",
  terminalRed: "#ff6b6b",
  terminalGreen: "#ffb454",
  terminalYellow: "#ffd866",
  terminalBlue: "#f38ba8",
  terminalMagenta: "#ff9e64",
  terminalCyan: "#f5c2e7",
  terminalColorPrompt: true,
};
const calmColors = {
  id: "b2f0c6d4-51a7-4c1e-8a3d-6e9b7f2c4d22",
  name: "Calm",
  terminalForeground: "#cdd6f4",
  terminalRed: "#e78284",
  terminalGreen: "#a6d189",
  terminalYellow: "#e5c890",
  terminalBlue: "#8caaee",
  terminalMagenta: "#ca9ee6",
  terminalCyan: "#81c8be",
  terminalColorPrompt: false,
};
const colorPresetSettings = {
  terminalColorPresets: [productionColors, calmColors],
  terminalColorAssignments: {
    [host.id]: productionColors.id,
    "git-bash": calmColors.id,
  },
};
if (scenario === "tabs") {
  const terminal = (id: string, target: { connectionId?: string; localShellId?: string }) => ({
    id,
    connectionId: target.connectionId ?? null,
    localShellId: target.localShellId ?? null,
    label: null,
    view: "terminal" as const,
    historyPaused: false,
  });
  workspace.workspaces = [
    terminal("tab-git-bash", { localShellId: "git-bash" }),
    terminal("tab-host-a", { connectionId: host.id }),
    terminal("tab-powershell", { localShellId: "windows-powershell" }),
    terminal("tab-git-bash-2", { localShellId: "git-bash" }),
    terminal("tab-command-prompt", { localShellId: "command-prompt" }),
    terminal("tab-host-b", { connectionId: stagingHost.id }),
    terminal("tab-powershell-2", { localShellId: "windows-powershell" }),
    terminal("tab-host-a-2", { connectionId: host.id }),
    terminal("tab-command-prompt-2", { localShellId: "command-prompt" }),
    terminal("tab-wsl", { localShellId: "wsl:Ubuntu-24.04" }),
    terminal("tab-host-a-3", { connectionId: host.id }),
  ];
  workspace.activeWorkspaceId = "tab-host-a-3";
  if (state === "admin-not-started") {
    workspace.workspaces = [
      terminal("tab-git-bash", { localShellId: "git-bash" }),
      terminal("tab-admin-powershell", { localShellId: "windows-powershell-administrator" }),
      terminal("tab-host-a", { connectionId: host.id }),
      terminal("tab-admin-command-prompt", { localShellId: "command-prompt-administrator" }),
    ];
    workspace.activeWorkspaceId = "tab-admin-powershell";
  }
}
let sessionStarts = 0;
const localShellStarts = new Map<string, number>();
const listeners = new Map<string, Set<(event: { payload: any }) => void>>();
let serviceReads = 0;

export class Channel<T> {
  onmessage: ((message: T) => void) | null = null;
}

export async function listen<T>(name: string, callback: (event: { payload: T }) => void) {
  const handlers = listeners.get(name) ?? new Set();
  handlers.add(callback);
  listeners.set(name, handlers);
  return () => {
    handlers.delete(callback);
  };
}

export const getCurrentWindow = () => ({
  close: async () => undefined,
  minimize: async () => undefined,
  toggleMaximize: async () => undefined,
});
export const open = async () => null;
export const save = async () => null;

export async function invoke<T>(command: string, args: Record<string, any> = {}): Promise<T> {
  let result: unknown;
  switch (command) {
    case "choose_transfer_paths":
      result =
        state === "overflow" && args.direction === "upload"
          ? Array.from({ length: 8 }, (_, index) => `/example/archive-${index + 1}.zip`)
          : args.direction === "upload" && args.folder
            ? ["/example/web-app"]
            : args.direction === "upload"
              ? ["/example/release.tar.gz"]
              : ["/example/downloads"];
      break;
    case "estimate_transfer":
      if (state === "large-confirm") {
        result = {
          kind: "folder",
          name: "web-app",
          sourcePath: "/example/web-app",
          destinationPath: args.remotePath,
          totalBytes: 245_366_784,
          fileCount: 342,
          folderCount: 28,
          incomplete: false,
          entries: [{ localPath: "/example/web-app", name: "web-app", folder: true }],
        };
      } else if (args.direction === "upload") {
        result = {
          kind: args.folder ? "folder" : args.localPaths.length > 1 ? "batch" : "file",
          name: args.folder ? "web-app" : "release.tar.gz",
          sourcePath: args.localPaths[0],
          destinationPath: args.remotePath,
          totalBytes: 12_582_912,
          fileCount: args.folder ? 14 : args.localPaths.length,
          folderCount: args.folder ? 3 : null,
          incomplete: false,
          entries: args.localPaths.map((localPath: string) => ({
            localPath,
            name: localPath.split(/[\\/]/).pop()!,
            folder: Boolean(args.folder),
          })),
        };
      } else {
        result = {
          kind: args.folder ? "folder" : "file",
          name: args.remotePath.split("/").pop()!,
          sourcePath: args.remotePath,
          destinationPath: args.localPaths[0],
          totalBytes: 8_388_608,
          fileCount: 12,
          folderCount: args.folder ? 2 : null,
          incomplete: false,
          entries: [],
        };
      }
      break;
    case "list_transfer_folder":
      if (state === "loading") return pending();
      if (state === "error" && args.folder)
        throw { message: "Permission denied on the host", permissionDenied: true };
      result = {
        path: args.folder ?? "/home/fixture",
        entries:
          state === "empty"
            ? []
            : state === "overflow"
              ? Array.from({ length: 120 }, (_, index) => ({
                  name: `project-${String(index + 1).padStart(3, "0")}`,
                  kind: "folder",
                  size: null,
                }))
              : [
                  { name: "backups", kind: "folder", size: null },
                  { name: "projects", kind: "folder", size: null },
                  { name: "reports", kind: "folder", size: null },
                  { name: "deploy.log", kind: "file", size: 162408 },
                  { name: "release.tar.gz", kind: "file", size: 78643200 },
                  { name: ".profile", kind: "file", size: 768 },
                ],
      };
      break;
    case "transfer_file":
      if (state === "transfer-error") throw "Permission denied on the host";
      if (state === "folder-download") {
        args.progress.onmessage({ bytes: 28311552, total: null, bytesPerSecond: 5242880 });
        return pending();
      }
      if (state === "folder-upload") {
        args.progress.onmessage({
          bytes: 7340032,
          total: 12582912,
          bytesPerSecond: 4194304,
          currentFile: "src/components/App.tsx",
          filesCompleted: 8,
          filesTotal: 14,
        });
        return pending();
      }
      if (state === "in-progress" || state === "overflow") {
        args.progress.onmessage({ bytes: 28311552, total: 78643200, bytesPerSecond: 5242880 });
        return pending();
      }
      result = {
        outcome: state === "overwrite-prompt" && !args.spec.replace ? "exists" : "complete",
        skipped:
          state === "skipped-names"
            ? ["aux.c", "notes:v2.txt", "logs/report.", "logs/CON .txt", "Case.txt"]
            : [],
      };
      break;
    case "get_environment_info":
      if (loading === "ssh-diagnostics") return pending();
      result = {
        sshPath: linux ? "/usr/bin/ssh" : "C:\\Windows\\System32\\OpenSSH\\ssh.exe",
        sshConfigPath: linux ? "/home/example/.ssh/config" : "C:\\Users\\example\\.ssh\\config",
        sshAgentAvailable: false,
        platformSupported: true,
        ...(linux && { desktopOs: "linux", inAppUpdates: false }),
      };
      break;
    case "list_connections":
      result =
        scenario === "tabs"
          ? [host, stagingHost]
          : [
              { ...host, tags, icon: state === "connection-icon" ? "raspberry-pi" : host.icon },
              ...sidebarHosts,
            ];
      break;
    case "list_connection_groups":
      result = groups;
      break;
    case "list_ssh_config_hosts":
      result = sshConfigHosts;
      break;
    case "test_connection":
      if (state === "connection-test-error")
        throw new Error("Permission denied (publickey,password)");
      result = { ...capabilities(host.id), dockerAvailable: false, passwordlessSudo: false };
      break;
    case "list_connection_tags":
      result = tags;
      break;
    case "list_containers":
      if (loading === "docker" || loading?.startsWith("ports")) return pending();
      if (scenario === "pages" || loading || portsPopulated) {
        result = containers;
        break;
      }
      throw new Error(portsTimeout);
    case "inspect_container":
      if (loading === "docker-inspector") return pending();
      {
        const inspected = containers.find((item) => item.id === args.containerId);
        result = {
          ...containerDetails,
          id: args.containerId ?? containerDetails.id,
          name: inspected?.name ?? containerDetails.name,
          imageReference: inspected?.image ?? containerDetails.imageReference,
          state: inspected?.state ?? containerDetails.state,
          running: (inspected?.state ?? containerDetails.state) === "running",
        };
      }
      break;
    case "start_docker_log_stream":
      result = { streamId: "example-stream" };
      setTimeout(() => {
        const lines = [
          "2026-11-01T09:58:02.104233871Z 2026-11-01 09:58:02,101 INFO Starting worker",
          "2026-11-01T09:58:03.220114502Z Connected to queue example",
          "2026-11-01T09:59:41.004512300Z 2026-11-01 09:59:40,998 WARNING retrying job 41",
          "2026-11-01T09:59:44.551200019Z job 41 finished",
          "2026-11-01T10:00:00.000713332Z Idle, waiting for jobs",
        ];
        args.output.onmessage(new TextEncoder().encode(lines.join("\n") + "\n").buffer);
      }, 0);
      break;
    case "stop_log_stream":
      break;
    case "get_history_integration_status":
      result = state === "history-restart" ? "not-installed" : "installed";
      break;
    case "install_history_integration":
      result = { ...host, tags, historyEnabled: args.enableCapture };
      break;
    case "get_history":
      if (loading === "history") return pending();
      result = historyEntries;
      break;
    case "list_key_sign_in_keys":
      result =
        state === "key-sign-in-no-keys"
          ? {
              keys: [],
              defaultKeyId: NEW_KEY_ID,
              newKeyPath: "C:\\Users\\fixture\\.ssh\\id_ed25519",
              agent: "windowsServiceOff",
            }
          : {
              keys: fixtureKeys,
              defaultKeyId: fixtureKeys[lockedKeyState ? 1 : 0].id,
              newKeyPath: "C:\\Users\\fixture\\.ssh\\control_room_ed25519",
              agent: state === "key-sign-in-agent-off" ? "windowsServiceOff" : "available",
            };
      break;
    case "set_up_key_sign_in":
      if (state === "key-sign-in-wrong-passphrase") throw KEY_PASSPHRASE_WRONG;
      return pending();
    case "inspect_ssh_security":
      securityChecks += 1;
      if (state === "security-loading") return pending();
      if (state === "security-key-sign-in") throw KEY_SIGN_IN_REQUIRED;
      if (state === "security-no-keys") {
        const base = sshSecurityReport("sshd");
        result = {
          ...base,
          findings: base.findings.map((finding) =>
            finding.id === "account-keys"
              ? {
                  ...finding,
                  status: "warning",
                  title: "No keys are listed for this account",
                  detail:
                    "No authorized keys were found for fixture. This check signed in some other way, such as an SSH certificate.",
                }
              : finding,
          ),
        };
        break;
      }
      if (state === "security-error" || (state === "security-stale" && securityChecks > 1)) {
        throw new Error("Connection timed out: ssh: connect to host 192.0.2.10 port 22");
      }
      if (state === "security-fallback") {
        result = {
          ...sshSecurityReport("files"),
          elevated: true,
          sshdError: "sshd: no hostkeys available -- exiting.",
          unreadableFiles: [],
        };
        break;
      }
      result = sshSecurityReport(
        (state === "security-files" || state === "security-sudo") && !args.sudoPassword
          ? "files"
          : "sshd",
      );
      break;
    case "list_ports":
      if (loading === "ports") return pending();
      if (portsPopulated) {
        result = populatedPorts;
        break;
      }
      if (loading === "ports-discovering") {
        result = [
          socket,
          { ...socket, id: "tcp:0.0.0.0:22:0", port: 22, processName: "sshd", processId: 812 },
        ];
        break;
      }
      throw new Error(portsTimeout);
    case "inspect_connections":
    case "inspect_firewall":
      if (loading) return pending();
      if (portsPopulated) {
        result = command === "inspect_connections" ? populatedConnections : populatedFirewall;
        break;
      }
      throw new Error(portsQueueBusy);
    case "sample_header_metrics":
      if (scenario === "metrics") return (await trendSample()) as T;
      result = {
        sampledAt: "2026-11-01T10:00:00Z",
        cpuPercent: 12,
        memoryTotalKib: 8074035,
        memoryAvailableKib: 5872025,
        gpuPercent: null,
        diskTotalKib: null,
        diskFreeKib: null,
        diskLabel: null,
        diskReadBytesPerSecond: 13 * 1024 * 1024,
        diskWriteBytesPerSecond: 2.3 * 1024 * 1024,
        uptimeSeconds: 324000,
      };
      break;
    case "list_local_shells":
      if (colorPresetStates.has(state)) {
        result = {
          profiles: [...tabShells, ...administratorTabShells],
          administratorStatus: "available",
        };
        break;
      }
      if (scenario === "tabs") {
        result =
          state === "admin-not-started"
            ? {
                profiles: [...tabShells, ...administratorTabShells],
                administratorStatus: "available",
              }
            : { profiles: tabShells, administratorStatus: "disabled" };
        break;
      }
      result = {
        profiles: linux
          ? [{ id: "bash", kind: "bash", label: "Bash", elevated: false }]
          : [{ id: "powershell-7", kind: "powershell-7", label: "PowerShell 7", elevated: false }],
        administratorStatus: linux ? "unsupportedPlatform" : "disabled",
      };
      break;
    case "get_settings_contract": {
      const desktop = (value: typeof settings) =>
        linux ? { ...value, terminalFontFamily: "monospace" } : value;
      result = {
        current: desktop({
          ...metricsSettings,
          restoreTerminalsOnStartup: scenario !== "settings",
          ...(colorPresetStates.has(state) ? colorPresetSettings : {}),
        }),
        defaults: desktop(settings),
        logTailOptions: [50, 100, 200, 500, 1000],
      };
      break;
    }
    case "save_workspace_presets":
      result = null;
      break;
    case "get_workspace_presets":
      result = workspacePresets;
      break;
    case "get_workspace_state":
      result = workspace;
      break;
    case "window_frame":
      result = "floating";
      break;
    case "current_app_version":
      result = "0.0.0-example";
      break;
    case "launch_at_sign_in":
      result = false;
      break;
    case "set_launch_at_sign_in":
      if (state === "startup-failed")
        throw new Error(
          "Windows did not allow changing the startup registration. Check account policy and retry. Windows error 5.",
        );
      result = args.enabled;
      break;
    case "pending_update_notice":
      result =
        state === "whats-new" ? { version: "0.0.1-example", notes: EXAMPLE_RELEASE_NOTES } : null;
      break;
    case "check_for_update":
      if (state === "update-failed")
        throw new Error("Could not reach the update server: connection timed out");
      result =
        state === "update-available" || state === "update-notes"
          ? {
              currentVersion: "0.0.0-example",
              version: "0.0.1-example",
              notes: state === "update-notes" ? EXAMPLE_RELEASE_NOTES : null,
              publishedAt: null,
            }
          : null;
      break;
    case "get_cached_capabilities":
    case "refresh_capabilities":
      if (keySignInMissing) {
        if (command === "refresh_capabilities") throw KEY_SIGN_IN_REQUIRED;
        if (scenario === "terminal") {
          result = null;
          break;
        }
      }
      if (firstMacConnection || newHostTerminal) {
        if (command === "refresh_capabilities") return pending();
        result = null;
        break;
      }
      result = windowsHost
        ? { ...capabilities(host.id), osId: "windows", osName: "Windows Server 2022" }
        : macHost
          ? { ...capabilities(host.id), osId: "macos", osName: "macOS 15" }
          : capabilities(scenario === "tabs" ? args.connectionId : host.id);
      break;
    case "discover_remote_shells":
      if (keySignInPicker || keySignInMissing) throw KEY_SIGN_IN_REQUIRED;
      if (!firstMacConnection) {
        if (loading) return pending();
        throw new Error(`Missing UI review native fixture for ${command}`);
      }
      result = {
        platform: "macos",
        shells: [
          { id: "macos:zsh", label: "zsh" },
          { id: "macos:bash", label: "Bash" },
        ],
        windowsTerminalAvailable: false,
        wslError: null,
        capabilities: null,
        profileError: null,
      };
      break;
    case "list_windows_services":
      if (loading) return pending();
      result = windowsServices;
      break;
    case "list_catalog_fonts":
      if (loading) return pending();
      throw new Error(`Missing UI review native fixture for ${command}`);
    case "start_local_session": {
      const sessionId = `example-local-${sessionStarts++}`;
      const shellStarts = (localShellStarts.get(args.shellId) ?? 0) + 1;
      localShellStarts.set(args.shellId, shellStarts);
      result = { sessionId, shellId: args.shellId };
      setTimeout(() => {
        const output =
          args.shellId === "git-bash" && shellStarts > 1
            ? "example$ npm run build\r\n\x1b]633;E;npm run build\x07\x1b]133;C\x07> vite build"
            : args.shellId === "command-prompt" && shellStarts === 1
              ? "C:\\example> ping -t 192.0.2.10\r\nRequest timed out.\x07"
              : "example$ ";
        args.output.onmessage(new TextEncoder().encode(output).buffer);
      }, 0);
      break;
    }
    case "start_session": {
      const start = sessionStarts++;
      const sessionId = args.containerId
        ? `example-container-${args.containerId.slice(0, 12)}`
        : start
          ? `example-session-${start + 1}`
          : "example-session";
      result = { sessionId, connectionId: host.id };
      if (newHostTerminal) break;
      setTimeout(() => {
        listeners.get("session-state-changed")?.forEach((callback) =>
          callback({
            payload:
              state === "notice-ended" || args.connectionId === stagingHost.id
                ? {
                    sessionId,
                    state: "disconnected",
                    reason: "SSH session ended.",
                  }
                : { sessionId, state: "connected", reason: null },
          }),
        );
        const output =
          state === "running-command"
            ? [
                "\x1b]0;C:\\Windows\\System32\\OpenSSH\\ssh.exe\x07example$ htop -d 5",
                "\x1b]633;E;htop -d 5\x07\x1b]133;C\x07  PID USER      PRI  NI  VIRT   RES S CPU% MEM%",
                " 1234 example    20   0  412M 38.2M S  2.1  0.9 worker",
              ].join("\r\n")
            : scenario === "splits"
              ? splitOutputs[start % splitOutputs.length].join("\r\n")
              : scenario === "terminal"
                ? [
                    "example$ journalctl -u worker.service -n 6 --no-pager",
                    "Nov 01 09:58:02 example worker[1234]: Starting worker.service",
                    "Nov 01 09:58:03 example worker[1234]: Connected to queue example",
                    "Nov 01 09:59:41 example worker[1234]: warning: retrying job 41",
                    "Nov 01 09:59:44 example worker[1234]: job 41 finished",
                    "Nov 01 10:00:00 example worker[1234]: Idle, waiting for jobs",
                    "example$ ",
                  ].join("\r\n")
                : args.containerId
                  ? `root@${args.containerId.slice(0, 12)}:/# `
                  : "example$ ";
        args.output.onmessage(new TextEncoder().encode(output).buffer);
      }, 0);
      break;
    }
    case "save_settings":
      if (state === "save-failed") throw new Error("Settings file is read-only");
      break;
    case "save_scratchpad_note":
      if (state === "save-error") throw new Error("Note storage is unavailable");
      result = { ...args.input, id: "example-note", createdAt: "", updatedAt: "" };
      break;
    case "save_workspace_state":
    case "resize_session":
    case "acknowledge_session_output":
    case "close_session":
    case "write_session":
      break;
    case "get_scratchpad_note":
      result = {
        id: `example-${args.scope}-note`,
        scope: args.scope,
        ownerId: args.ownerId,
        connectionId: args.connectionId ?? null,
        text:
          args.scope === "global"
            ? "Shared reminder for every terminal"
            : "sudo journalctl -u worker.service -n 200\nsystemctl status backup.service",
        createdAt: "2026-11-01T10:00:00Z",
        updatedAt: "2026-11-01T10:00:00Z",
      };
      break;
    case "list_services":
      serviceReads++;
      if (keySignInMissing) throw KEY_SIGN_IN_REQUIRED;
      if (state === "loading" || loading === "logs") return pending();
      if (state === "error" || (state === "stale" && serviceReads > 1))
        throw new Error("Synthetic read failure. Try again.");
      result = state === "empty" ? [] : macHost ? launchdServices : units;
      break;
    case "start_journal_stream":
      result = { streamId: "example-stream" };
      setTimeout(() => {
        if (state === "restricted")
          listeners
            .get("stream-notice")
            ?.forEach((callback) =>
              callback({ payload: { streamId: "example-stream", notice: "journal-restricted" } }),
            );
        else if (state !== "time-range-empty")
          args.output.onmessage(new TextEncoder().encode(journalOutput).buffer);
        if (args.timeRange)
          listeners
            .get("stream-state-changed")
            ?.forEach((callback) =>
              callback({ payload: { streamId: "example-stream", state: "stopped", reason: null } }),
            );
      }, 20);
      break;
    case "inspect_systemd_unit": {
      if (loading === "systemd-inspector") return pending();
      const unit = units.find((unit) => unit.id === args.unit);
      result = systemdInspection(
        args.unit,
        args.section === "properties"
          ? {
              Id: args.unit,
              Description: unit?.description ?? "Synthetic service",
              ActiveState: unit?.activeState ?? "active",
              SubState: unit?.subState ?? "running",
              LoadState: "loaded",
              UnitFileState: "enabled",
              MainPID: "1234",
              MemoryCurrent: "104857600",
              TasksCurrent: "8",
              NRestarts: "0",
              Restart: "on-failure",
              ExecStart: "/usr/bin/example-worker --queue example",
            }
          : {},
        "[Service]\nExecStart=/usr/bin/example-worker\nRestart=on-failure\n",
      );
      break;
    }
    case "open_bug_report":
    case "write_clipboard":
      result = undefined;
      break;
    default: {
      const error = new Error(`Missing UI review native fixture for ${command}`);
      queueMicrotask(() => {
        throw error;
      });
      throw error;
    }
  }
  return result as T;
}
