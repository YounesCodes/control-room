/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  capabilities,
  connection,
  container,
  containerDetails,
  service,
  settings,
  socket,
} from "../../src/test/app-fixtures";
import { systemdInspection } from "../../src/test/systemd-fixtures";
import type {
  DockerContainer,
  HostCapabilities,
  ListeningSocket,
  SavedConnection,
  SystemdUnit,
} from "../../src/types";
import { createShell, type Shell } from "./shells";

const params = new URLSearchParams(location.search);
const option = (name: string) => params.has(name);

const groups = [
  { id: "production", name: "Production", position: 0, collapsed: false },
  { id: "staging", name: "Staging", position: 1, collapsed: false },
  { id: "build", name: "Build machines", position: 2, collapsed: false },
];
const tags = [
  { id: "tag-data", name: "data", color: "#7c3aed" },
  { id: "tag-web", name: "web", color: "#2563eb" },
  { id: "tag-ci", name: "ci", color: "#c2410c" },
];

function host(
  id: string,
  username: string,
  destination: string,
  groupId: string,
  tag?: string,
): SavedConnection {
  return {
    ...connection(id),
    displayName: id,
    destination,
    username,
    groupId,
    historyEnabled: true,
    tags: tags.filter(({ name }) => name === tag),
  };
}

const connections: SavedConnection[] = [
  host("db-01", "deploy", "db-01.example.com", "production", "data"),
  host("web-01", "deploy", "web-01.example.com", "production", "web"),
  ...(option("without-worker")
    ? []
    : [host("worker-01", "deploy", "worker-01.example.com", "production")]),
  host("staging-web", "deploy", "staging.example.com", "staging", "web"),
  host("mac-build", "ci", "mac-build.example.com", "build", "ci"),
  host("win-build", "ci", "win-build.example.com", "build", "ci"),
];

function hostCapabilities(id: string): HostCapabilities {
  const base = { ...capabilities(id), hostname: id, passwordlessSudo: false };
  if (id === "mac-build")
    return {
      ...base,
      osId: "macos",
      osName: "macOS",
      osVersion: "26.7",
      osFamily: "darwin",
      architecture: "arm64",
      defaultShell: "/bin/zsh",
      systemdAvailable: false,
      journaldAvailable: false,
      launchdAvailable: true,
      unifiedLogAvailable: true,
    };
  if (id === "win-build")
    return {
      ...base,
      osId: "windows",
      osName: "Windows 11 Pro",
      osVersion: "11",
      osFamily: "windows",
      systemdAvailable: false,
      journaldAvailable: false,
    };
  return { ...base, osId: "debian", osName: "Debian GNU/Linux", osVersion: "12" };
}

const units: SystemdUnit[] = (
  [
    ["certbot.service", "Certbot", "failed"],
    ["containerd.service", "containerd container runtime", "running"],
    ["cron.service", "Regular background program processing daemon", "running"],
    ["docker.service", "Docker Application Container Engine", "running"],
    ["fail2ban.service", "Fail2Ban Service", "running"],
    ["nginx.service", "A high performance web server and a reverse proxy server", "running"],
    ["postgresql.service", "PostgreSQL RDBMS", "exited"],
    ["postgresql@15-main.service", "PostgreSQL Cluster 15-main", "running"],
    ["prometheus-node-exporter.service", "Prometheus exporter for machine metrics", "running"],
    ["redis-server.service", "Advanced key-value store", "running"],
    ["ssh.service", "OpenBSD Secure Shell server", "running"],
    ["certbot.timer", "Run certbot twice daily", "waiting"],
    ["docker.socket", "Docker Socket for the API", "running"],
    ["network-online.target", "Network is Online", "active"],
    ["network.target", "Network", "active"],
    ["sysinit.target", "System Initialization", "active"],
    ["system.slice", "System Slice", "active"],
    ["multi-user.target", "Multi-User System", "active"],
  ] as const
).map(([id, description, subState]) => ({
  ...service,
  id,
  description,
  unitType: id.slice(id.lastIndexOf(".") + 1),
  activeState: subState === "failed" ? "failed" : "active",
  subState,
}));

const unitProperties: Record<string, Record<string, string>> = {
  "certbot.service": {
    ActiveState: "failed",
    SubState: "failed",
    Result: "exit-code",
    ExecMainStatus: "1",
    ExecMainCode: "1",
    MainPID: "0",
    MemoryCurrent: "[not set]",
    TasksCurrent: "[not set]",
    ExecStart: "/usr/bin/certbot -q renew",
    TriggeredBy: "certbot.timer",
    Requires: "sysinit.target system.slice",
    After: "sysinit.target system.slice",
  },
  "docker.service": {
    MainPID: "530",
    MemoryCurrent: "79691776",
    TasksCurrent: "38",
    ExecStart: "/usr/sbin/dockerd -H fd:// --containerd=/run/containerd/containerd.sock",
    Requires: "docker.socket sysinit.target system.slice",
    Wants: "containerd.service network-online.target",
    WantedBy: "multi-user.target",
    TriggeredBy: "docker.socket",
    After: "containerd.service docker.socket network-online.target",
    Before: "multi-user.target",
  },
};

const compose = (
  composeProject: string,
  name: string,
  image: string,
  ports = "",
  index = 0,
): DockerContainer => ({
  ...container,
  id: `${"446eb9d19168c7a3f05e"[index]}46eb9d19168`.padEnd(64, "0123456789abcdef"[index]),
  name,
  image,
  ports,
  status: "Up 3 hours",
  composeProject,
  composeService: name,
});
const containers = [
  compose("app", "api", "node:22-alpine", "0.0.0.0:3000->3000/tcp, [::]:3000->3000/tcp", 0),
  compose("app", "cache", "redis:7-alpine", "", 1),
  compose("app", "db", "postgres:16-alpine", "", 3),
  compose("app", "web", "nginx:alpine", "0.0.0.0:8080->80/tcp, [::]:8080->80/tcp", 4),
  compose("app", "worker", "python:3.12-alpine", "", 5),
  compose(
    "monitoring",
    "grafana",
    "grafana/grafana",
    "0.0.0.0:3001->3000/tcp, [::]:3001->3000/tcp",
    6,
  ),
  compose(
    "monitoring",
    "prometheus",
    "prom/prometheus",
    "0.0.0.0:9090->9090/tcp, [::]:9090->9090/tcp",
    7,
  ),
  compose(
    "monitoring",
    "uptime-kuma",
    "louislam/uptime-kuma",
    "0.0.0.0:3002->3001/tcp, [::]:3002->3001/tcp",
    8,
  ),
];

function listener(
  port: number,
  processName: string,
  processId: number,
  systemdUnit: string | null,
  localAddress = "0.0.0.0",
): ListeningSocket[] {
  const base = { ...socket, port, processName, processId, systemdUnit };
  const v4 = { ...base, id: `tcp:${localAddress}:${port}`, localAddress };
  if (localAddress !== "0.0.0.0") return [v4];
  return [
    v4,
    { ...base, id: `tcp:[::]:${port}`, addressFamily: "ipv6" as const, localAddress: "::" },
  ];
}
const ports = [
  ...listener(22, "sshd", 812, "ssh.service"),
  ...listener(80, "nginx", 76, "nginx.service"),
  ...listener(3000, "docker-proxy", 2210, "docker.service"),
  ...listener(3001, "docker-proxy", 2244, "docker.service"),
  ...listener(3002, "docker-proxy", 2261, "docker.service"),
  ...listener(5432, "postgres", 95, "postgresql@15-main.service", "127.0.0.1"),
  ...listener(6379, "redis-server", 59, "redis-server.service", "127.0.0.1"),
  ...listener(8080, "docker-proxy", 2190, "docker.service"),
  ...listener(9090, "docker-proxy", 2277, "docker.service"),
  ...listener(9100, "node_exporter", 58, "prometheus-node-exporter.service"),
];
const collectedAt = "2026-11-30T21:20:00Z";
const connectionsSnapshot = {
  groups: [
    {
      key: "tcp:3000:docker-proxy",
      protocol: "tcp" as const,
      localPort: 3000,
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
  ],
  totalEstablished: 12,
  truncated: false,
  collectedAt,
};
const firewall = {
  backend: "ufw",
  available: true,
  active: true,
  defaultIncoming: "deny",
  rules: [22, 80, 3000].map((port) => ({
    to: `${port}/tcp`,
    port,
    protocol: "tcp",
    action: "ALLOW",
    from: "Anywhere",
    ipv6: false,
  })),
  collectedAt,
};

const history = [
  ["docker compose up -d", 0],
  ["docker ps", 0],
  ["curl -fsS http://localhost:8080/health", 7],
  ["docker logs -f web", 0],
  ["sudo systemctl reload nginx", 0],
  ["docker compose pull", 0],
  ["docker compose restart api", 0],
  ["df -h", 0],
].map(([command, exitCode], index) => ({
  id: `history-${index}`,
  connectionId: "web-01",
  sessionId: "session-0",
  command: command as string,
  cwd: "/home/deploy/app",
  startedAt: new Date(Date.parse("2026-11-30T20:16:00Z") + index * 420_000).toISOString(),
  finishedAt: new Date(Date.parse("2026-11-30T20:16:02Z") + index * 420_000).toISOString(),
  exitCode: exitCode as number,
  shell: "bash",
}));

const notes: Record<string, string> = { connection: "", global: "", local: "" };

const webMessages = [
  '172.18.0.1 - - "GET / HTTP/1.1" 200 615',
  '[error] 29#29: *{n} connect() failed (111: Connection refused) while connecting to upstream, request: "GET /api/users HTTP/1.1"',
  '172.18.0.1 - - "GET /api/products HTTP/1.1" 200 2048',
  '172.18.0.1 - - "GET /favicon.ico HTTP/1.1" 304 0',
  "[warn] 29#29: *{n} an upstream response is buffered to a temporary file",
  '172.18.0.1 - - "GET /assets/app.js HTTP/1.1" 200 88213',
  '172.18.0.1 - - "POST /api/login HTTP/1.1" 200 512',
];
const journalMessages: Record<string, string[]> = {
  "certbot.service": [
    "certbot[2719]: Attempting to renew cert (example.com) from /etc/letsencrypt/renewal/example.com.conf",
    "certbot[2719]: Failed to renew certificate example.com with error: Some challenges have failed.",
    "certbot[2719]: All renewals failed. The following certificates could not be renewed:",
    "certbot[2719]:   /etc/letsencrypt/live/example.com/fullchain.pem (failure)",
    "certbot[2719]: 1 renew failure(s), 0 parse failure(s)",
    "systemd[1]: certbot.service: Main process exited, code=exited, status=1/FAILURE",
    "systemd[1]: certbot.service: Failed with result 'exit-code'.",
    "systemd[1]: Failed to start certbot.service - Certbot.",
  ],
  "": [
    "systemd[1]: Started cron.service - Regular background program processing daemon.",
    "sshd[812]: Accepted publickey for deploy from 203.0.113.24 port 51514 ssh2",
    "nginx[76]: [warn] 76#76: 1024 worker_connections exceed open file resource limit",
    "dockerd[530]: Container api health status changed to healthy",
    "fail2ban.actions[55]: NOTICE [sshd] Ban 198.51.100.77",
    "postgres[95]: checkpoint complete: wrote 42 buffers (0.3%)",
    "certbot[2719]: Failed to renew certificate example.com with error: Some challenges have failed.",
    "CRON[3120]: (root) CMD (cd / && run-parts --report /etc/cron.hourly)",
  ],
};
const stamp = (at: number, digits: number) =>
  new Date(at).toISOString().slice(0, 19) +
  "." +
  String((at * 7919) % 10 ** digits).padStart(digits, "0");
const streamEnd = Date.parse("2026-11-30T21:19:58Z");
function dockerLog() {
  return Array.from({ length: 200 }, (_, index) => {
    const at = streamEnd - (200 - index) * 1700;
    return `${stamp(at, 9)}Z ${webMessages[index % 7].replace("{n}", String(1200 + index))}\n`;
  }).join("");
}
function journal(unit: string) {
  const messages = journalMessages[unit] ?? journalMessages[""];
  const count = unit ? messages.length : 200;
  return Array.from({ length: count }, (_, index) => {
    const at = streamEnd - (count - index) * (unit ? 300 : 2300);
    return `${stamp(at, 6)}+00:00 web-01 ${messages[index % messages.length]}\n`;
  }).join("");
}

const metricsStart = Date.parse("2026-11-30T21:20:00Z");
function metrics() {
  const now = Date.now();
  const seconds = (now - metricsStart) / 1000 + 600;
  const wave = (period: number, phase = 0) => Math.sin((seconds / period) * Math.PI * 2 + phase);
  const burst = Math.max(0, wave(95, 1.2)) ** 6;
  return {
    sampledAt: new Date(now).toISOString(),
    cpuPercent: Math.round((18 + 9 * wave(70) + 4 * wave(13, 0.7) + 26 * burst) * 10) / 10,
    memoryTotalKib: 32_190_000,
    memoryAvailableKib: Math.round(16_100_000 - 1_400_000 * (seconds / 600) - 300_000 * wave(180)),
    gpuPercent: Math.round((6 + 4 * wave(40, 2) + 38 * burst) * 10) / 10,
    diskTotalKib: null,
    diskFreeKib: null,
    diskLabel: null,
    diskReadBytesPerSecond: Math.round((0.4 + 12.6 * burst) * 1024 * 1024),
    diskWriteBytesPerSecond: Math.round((180 + 120 * Math.max(0, wave(25))) * 1024),
    uptimeSeconds: 259_200 + Math.round(seconds),
  };
}

const localShells = [
  { id: "powershell-7", kind: "powershell-7", label: "PowerShell 7", elevated: false },
  { id: "command-prompt", kind: "command-prompt", label: "Command Prompt", elevated: false },
  { id: "git-bash", kind: "git-bash", label: "Git Bash", elevated: false },
  { id: "wsl:Ubuntu-24.04", kind: "wsl", label: "WSL: Ubuntu-24.04", elevated: false },
];
const remoteShells: Record<string, { id: string; label: string }[]> = {
  "mac-build": [
    { id: "macos:zsh", label: "zsh" },
    { id: "macos:bash", label: "Bash" },
    { id: "macos:fish", label: "fish" },
  ],
  "win-build": [
    { id: "windows:powershell-7", label: "PowerShell 7" },
    { id: "windows:windows-powershell", label: "Windows PowerShell" },
    { id: "windows:cmd", label: "Command Prompt" },
    { id: "windows:git-bash", label: "Git Bash" },
    { id: "windows:wsl:Ubuntu-24.04", label: "WSL: Ubuntu-24.04" },
  ],
};

const remoteFiles: { name: string; kind: string; size: number | null }[] = [
  { name: "app", kind: "folder", size: null },
  { name: "backups", kind: "folder", size: null },
  { name: "nginx", kind: "folder", size: null },
  { name: "docker-compose.yml", kind: "file", size: 1843 },
  { name: "README.md", kind: "file", size: 612 },
];

const listeners = new Map<string, Set<(event: { payload: unknown }) => void>>();
const emit = (name: string, payload: unknown) =>
  listeners.get(name)?.forEach((callback) => callback({ payload }));
(window as unknown as { demoEmit: typeof emit }).demoEmit = emit;

export class Channel<T> {
  onmessage: ((message: T) => void) | null = null;
}
export async function listen<T>(name: string, callback: (event: { payload: T }) => void) {
  const handlers = listeners.get(name) ?? new Set();
  handlers.add(callback as (event: { payload: unknown }) => void);
  listeners.set(name, handlers);
  return () => {
    handlers.delete(callback as (event: { payload: unknown }) => void);
  };
}
export const getCurrentWindow = () => ({
  close: async () => undefined,
  minimize: async () => undefined,
  toggleMaximize: async () => undefined,
});
export const open = async () => null;
export const save = async () => null;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const sessions = new Map<string, Shell>();
let sessionCount = 0;
let streamCount = 0;
const streams = new Set<string>();

function startShell(kind: string, args: Record<string, any>) {
  const sessionId = `session-${sessionCount++}`;
  const shell = createShell(kind, args.cols, args.rows, (text) =>
    args.output.onmessage(new TextEncoder().encode(text).buffer),
  );
  sessions.set(sessionId, shell);
  setTimeout(() => {
    emit("session-state-changed", { sessionId, state: "connected", category: null, reason: null });
    shell.start();
  }, 260);
  return sessionId;
}
function startStream(args: Record<string, any>, text: string) {
  const streamId = `stream-${streamCount++}`;
  const send = (chunk: string) =>
    streams.has(streamId) && args.output.onmessage(new TextEncoder().encode(chunk).buffer);
  streams.add(streamId);
  setTimeout(() => send(text), 160);
  if (args.follow)
    for (let index = 0; index < 60; index++)
      setTimeout(
        () => {
          const request = ["/", "/api/products", "/api/login", "/assets/app.js"][index % 4];
          send(
            `${stamp(Date.now(), 6)}+00:00 web-01 nginx[76]: 203.0.113.24 "GET ${request} HTTP/1.1" 200\n`,
          );
        },
        900 + index * 520,
      );
  return { streamId };
}

const replies: Record<string, (args: Record<string, any>) => unknown> = {
  get_environment_info: () => ({
    sshPath: "C:\\Windows\\System32\\OpenSSH\\ssh.exe",
    sshConfigPath: "C:\\Users\\dev\\.ssh\\config",
    sshAgentAvailable: true,
    platformSupported: true,
  }),
  list_connections: () => connections,
  list_connection_groups: () => groups,
  list_ssh_config_hosts: () => ({ hosts: [], skippedPatterns: [] }),
  list_connection_tags: () => tags,
  test_connection: async () => {
    await wait(450);
    return { ...hostCapabilities("worker-01"), passwordlessSudo: false };
  },
  create_connection: ({ input }) => ({
    ...host(input.displayName, input.username, input.destination, input.groupId),
    groupId: input.groupId,
  }),
  get_cached_capabilities: ({ connectionId }) => hostCapabilities(connectionId),
  refresh_capabilities: ({ connectionId }) => hostCapabilities(connectionId),
  discover_remote_shells: ({ connectionId }) => ({
    platform:
      connectionId === "win-build" ? "windows" : connectionId === "mac-build" ? "macos" : "linux",
    shells: remoteShells[connectionId] ?? [],
    windowsTerminalAvailable: false,
    wslError: null,
    capabilities: hostCapabilities(connectionId),
    profileError: null,
  }),
  list_services: async () => {
    await wait(180);
    return units;
  },
  list_windows_services: () => [],
  inspect_systemd_unit: ({ unit, section }) => {
    const found = units.find(({ id }) => id === unit);
    return systemdInspection(
      unit,
      section === "properties"
        ? {
            Id: unit,
            Description: found?.description ?? unit,
            ActiveState: found?.activeState ?? "active",
            SubState: found?.subState ?? "running",
            LoadState: "loaded",
            UnitFileState: "enabled",
            FragmentPath: `/lib/systemd/system/${unit}`,
            SourcePath: "",
            DropInPaths: "",
            NeedDaemonReload: "no",
            MainPID: "812",
            MemoryCurrent: "26107904",
            TasksCurrent: "5",
            NRestarts: "0",
            ...unitProperties[unit],
          }
        : {},
      `[Unit]\nDescription=${found?.description ?? unit}\nAfter=network-online.target\n\n[Service]\nType=oneshot\nExecStart=${unitProperties[unit]?.ExecStart ?? "/usr/sbin/service"}\nPrivateTmp=true\n`,
    );
  },
  list_containers: async () => {
    await wait(180);
    return containers;
  },
  inspect_container: ({ containerId }) => {
    const found = containers.find(({ id }) => id === containerId) ?? containers[0];
    const published = /:(\d+)->(\d+\/tcp)/.exec(found.ports);
    return {
      ...containerDetails,
      id: found.id,
      name: found.name,
      imageReference: found.image,
      startedAt: "2026-11-30T18:19:00Z",
      healthStatus: found.name === "db" || found.name === "api" ? "healthy" : null,
      restartPolicy: "unless-stopped",
      publishedPorts: published
        ? [{ containerPort: published[2], hostAddress: "0.0.0.0", hostPort: Number(published[1]) }]
        : [],
      networks: [
        {
          name: `${found.composeProject}_default`,
          ipv4Address: "172.18.0.4",
          ipv4Gateway: "172.18.0.1",
          ipv6Address: null,
          ipv6Gateway: null,
        },
      ],
      mounts:
        found.name === "db"
          ? [
              {
                mountType: "volume",
                name: "app_db-data",
                destination: "/var/lib/postgresql/data",
                writable: true,
                propagation: null,
              },
            ]
          : [],
      composeProject: found.composeProject,
      composeService: found.composeService,
    };
  },
  list_ports: async () => {
    await wait(180);
    return ports;
  },
  inspect_connections: () => connectionsSnapshot,
  inspect_firewall: () => firewall,
  start_docker_log_stream: (args) => startStream(args, dockerLog()),
  start_journal_stream: (args) =>
    startStream(args, journal(units.some(({ id }) => id === args.service) ? args.service : "")),
  stop_log_stream: ({ streamId }) => void streams.delete(streamId),
  get_history_integration_status: () => "installed",
  get_history: ({ search }) =>
    history.filter(({ command }) => command.includes(search)).toReversed(),
  sample_header_metrics: metrics,
  list_local_shells: () => ({ profiles: localShells, administratorStatus: "disabled" }),
  get_settings_contract: () => ({
    current: {
      ...settings,
      terminalFontFamily: "Cascadia Mono",
      terminalFontSize: 14,
      hostMetricsEnabled: option("metrics"),
    },
    defaults: { ...settings, terminalFontFamily: "Cascadia Mono" },
    logTailOptions: [50, 100, 200, 500, 1000],
  }),
  save_settings: ({ settings: next }) => next,
  get_workspace_presets: () => [],
  get_workspace_state: () => ({
    panelSizes: {},
    workspaces: [],
    activeWorkspaceId: null,
    terminalGroups: [],
    terminalLayout: null,
  }),
  window_frame: () => "native",
  current_app_version: () => "1.0.0",
  pending_update_notice: () => null,
  check_for_update: () => null,
  start_local_session: (args) => ({
    sessionId: startShell(args.shellId, args),
    shellId: args.shellId,
  }),
  start_session: (args) => ({
    sessionId: startShell(
      args.containerId
        ? (containers.find(({ id }) => id === args.containerId)?.name ?? "container")
        : (args.remoteShellId ?? args.connectionId),
      args,
    ),
    connectionId: args.connectionId,
  }),
  write_session: ({ sessionId, data }) =>
    sessions.get(sessionId)?.input(new TextDecoder().decode(new Uint8Array(data))),
  resize_session: ({ sessionId, cols, rows }) => sessions.get(sessionId)?.resize(cols, rows),
  list_transfer_folder: ({ folder }) => ({
    path: folder ?? "/home/deploy",
    entries: [...remoteFiles],
  }),
  choose_transfer_paths: ({ direction }) =>
    direction === "upload" ? ["C:\\Users\\dev\\backup.sql.gz"] : ["C:\\Users\\dev\\Downloads"],
  transfer_file: async ({ progress, spec }) => {
    const total = 25_165_824;
    for (let step = 1; step <= 24; step++) {
      await wait(70);
      progress.onmessage({ bytes: (total * step) / 24, total, bytesPerSecond: 12_582_912 });
    }
    if (spec.direction === "upload" && !remoteFiles.some(({ name }) => name === "backup.sql.gz"))
      remoteFiles.splice(3, 0, { name: "backup.sql.gz", kind: "file", size: total });
    return { outcome: "complete", skipped: [] };
  },
  get_scratchpad_note: ({ scope, ownerId, connectionId }) => ({
    id: `note-${scope}`,
    scope,
    ownerId,
    connectionId: connectionId ?? null,
    text: notes[scope] ?? "",
    createdAt: collectedAt,
    updatedAt: collectedAt,
  }),
  save_scratchpad_note: ({ input }) => ({
    ...input,
    id: "note",
    createdAt: collectedAt,
    updatedAt: collectedAt,
  }),
};
const ignored = new Set([
  "save_workspace_state",
  "acknowledge_session_output",
  "close_session",
  "write_clipboard",
]);

export async function invoke<T>(command: string, args: Record<string, any> = {}): Promise<T> {
  const reply = replies[command];
  if (reply) return (await reply(args)) as T;
  if (ignored.has(command)) return undefined as T;
  throw new Error(`The docs demo has no reply for ${command}`);
}
