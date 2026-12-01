export interface Shell {
  start(): void;
  input(data: string): void;
  resize(cols: number, rows: number): void;
}

const ESC = "\x1b[";
const color = (code: string, text: string) => `${ESC}${code}m${text}${ESC}0m`;
const lines = (...rows: string[]) => rows.join("\r\n") + "\r\n";
const linuxPrompt = (user: string, host: string) =>
  `${color("1;32", `${user}@${host}`)}:${color("1;34", "~")}$ `;

const diskUsage = lines(
  "Filesystem      Size  Used Avail Use% Mounted on",
  "/dev/vda1        78G   31G   44G  42% /",
  "tmpfs           2.9G     0  2.9G   0% /dev/shm",
);
const commands: Record<string, string> = {
  "df -h": diskUsage,
  uptime: lines(" 21:20:04 up 3 days,  2:14,  1 user,  load average: 0.02, 0.16, 0.18"),
  "docker ps": lines(
    "CONTAINER ID   IMAGE                STATUS       PORTS                    NAMES",
    "846eb9d19168   nginx:alpine         Up 3 hours   0.0.0.0:8080->80/tcp     web",
    "446eb9d19168   node:22-alpine       Up 3 hours   0.0.0.0:3000->3000/tcp   api",
    "e46eb9d19168   postgres:16-alpine   Up 3 hours   5432/tcp                 db",
    "646eb9d19168   redis:7-alpine       Up 3 hours   6379/tcp                 cache",
  ),
  "tail -n 4 /var/log/nginx/access.log": lines(
    '203.0.113.24 - - "GET / HTTP/1.1" 200 615',
    '203.0.113.24 - - "GET /api/products HTTP/1.1" 200 2048',
    '198.51.100.9 - - "POST /api/login HTTP/1.1" 200 512',
    '192.0.2.31 - - "GET /assets/app.js HTTP/1.1" 200 88213',
  ),
  "git status -sb": lines("## main...origin/main", ` ${color("31", "M")} docker-compose.yml`),
  "git log --oneline -3": lines(
    `${color("33", "961cc74")} Cache product pages`,
    `${color("33", "b3584ad")} Retry failed uploads`,
    `${color("33", "fef2f61")} Update nginx config`,
  ),
  sw_vers: lines("ProductName:\t\tmacOS", "ProductVersion:\t\t26.7.1", "BuildVersion:\t\t25G241"),
  "Get-Service sshd": lines(
    "",
    color("1;32", "Status   Name               DisplayName"),
    color("1;32", "------   ----               -----------"),
    "Running  sshd               OpenSSH SSH Server",
    "",
  ),
  ls: lines("app  backups  docker-compose.yml  nginx  README.md"),
};

const psqlCommands: Record<string, string> = {
  "SELECT count(*) FROM orders;": lines(" count ", "-------", "  4812", "(1 row)", ""),
};

const processes = [
  ["530", "root", "1497M", "77864", "0.7", "1.3", "/usr/sbin/dockerd -H fd://"],
  [
    "2210",
    "root",
    "1070M",
    "14192",
    "0.7",
    "0.2",
    "/usr/bin/docker-proxy -proto tcp -host-port 3000",
  ],
  ["5344", "deploy", "5032", "3972", "0.7", "0.1", "htop"],
  ["1", "root", "99M", "12240", "0.0", "0.2", "/sbin/init"],
  ["32", "root", "49752", "16700", "0.0", "0.3", "/lib/systemd/systemd-journald"],
  ["52", "root", "4028", "2624", "0.0", "0.0", "/usr/sbin/cron -f"],
  [
    "55",
    "root",
    "399M",
    "25504",
    "0.0",
    "0.4",
    "/usr/bin/python3 /usr/bin/fail2ban-server -xf start",
  ],
  ["58", "prometheus", "1070M", "14192", "0.0", "0.2", "/usr/bin/prometheus-node-exporter"],
  ["59", "redis", "63384", "12272", "0.0", "0.2", "/usr/bin/redis-server 127.0.0.1:6379"],
  ["76", "root", "10392", "1620", "0.0", "0.0", "nginx: master process /usr/sbin/nginx"],
  ["77", "www-data", "10728", "2712", "0.0", "0.0", "nginx: worker process"],
  ["78", "www-data", "10728", "2712", "0.0", "0.0", "nginx: worker process"],
  [
    "95",
    "postgres",
    "212M",
    "30564",
    "0.0",
    "0.5",
    "/usr/lib/postgresql/15/bin/postgres -D /var/lib/postgresql/15/main",
  ],
  ["812", "root", "15432", "9240", "0.0", "0.2", "sshd: /usr/sbin/sshd -D [listener]"],
  [
    "2190",
    "root",
    "1070M",
    "14180",
    "0.0",
    "0.2",
    "/usr/bin/docker-proxy -proto tcp -host-port 8080",
  ],
  [
    "2244",
    "root",
    "1070M",
    "14160",
    "0.0",
    "0.2",
    "/usr/bin/docker-proxy -proto tcp -host-port 3001",
  ],
  [
    "2261",
    "root",
    "1070M",
    "14160",
    "0.0",
    "0.2",
    "/usr/bin/docker-proxy -proto tcp -host-port 3002",
  ],
  [
    "2277",
    "root",
    "1070M",
    "14160",
    "0.0",
    "0.2",
    "/usr/bin/docker-proxy -proto tcp -host-port 9090",
  ],
  ["2310", "999", "37952", "9080", "0.0", "0.2", "postgres: checkpointer"],
  ["2311", "999", "37952", "8120", "0.0", "0.1", "postgres: background writer"],
  ["2312", "999", "37952", "8260", "0.0", "0.1", "postgres: walwriter"],
  ["2318", "999", "41210", "12044", "0.0", "0.2", "redis-server *:6379"],
  ["2340", "root", "721M", "61240", "0.0", "1.0", "node server.js"],
  ["2355", "root", "58120", "31008", "0.0", "0.5", "python worker.py"],
  ["2371", "472", "812M", "94410", "0.0", "1.6", "grafana server"],
  [
    "2388",
    "nobody",
    "690M",
    "71844",
    "0.0",
    "1.2",
    "/bin/prometheus --config.file=/etc/prometheus/prometheus.yml",
  ],
  ["2402", "root", "640M", "83120", "0.0", "1.4", "node server/server.js"],
  ["5301", "root", "18340", "10920", "0.0", "0.2", "sshd: deploy [priv]"],
  ["5338", "deploy", "18340", "6880", "0.0", "0.1", "sshd: deploy@pts/0"],
  ["5339", "deploy", "7944", "4600", "0.0", "0.1", "-bash"],
];
function htop(cols: number, rows: number) {
  const bar = Math.max(10, Math.floor(cols / 2) - 14);
  const meter = (label: string, filled: string, length: number, text: string) =>
    `${color("36", label.padStart(5))}[${filled}${" ".repeat(Math.max(0, bar - length - text.length))}${color("90", text)}]`;
  const right = [
    `Tasks: ${color("1;36", "66")}, ${color("1;32", "182")} thr; ${color("1;32", "1")} running`,
    `Load average: ${color("1", "0.02")} 0.16 0.18`,
    `Uptime: ${color("1;36", "3 days, 02:14:35")}`,
    "",
  ];
  const used = Math.floor(bar / 4);
  const left = [
    meter("0", color("32", "||"), 2, "1.3%"),
    meter("1", color("32", "|"), 1, "0.7%"),
    meter("Mem", color("32", "|".repeat(used)) + color("33", "||||"), used + 4, "1.19G/5.79G"),
    meter("Swp", "", 0, "0K/0K"),
  ];
  const full = (text: string) => text.slice(0, cols).padEnd(cols);
  const row = ([pid, user, virt, res, cpu, mem, command]: string[]) =>
    `${pid.padStart(7)} ${user.padEnd(10)} 20   0 ${virt.padStart(6)} ${res.padStart(6)} S ${cpu.padStart(5)} ${mem.padStart(5)}  0:00.36 ${command}`;
  const body = processes
    .slice(0, Math.max(0, rows - 8))
    .map((entry, index) =>
      index === 0 ? `${ESC}30;46m${full(row(entry))}${ESC}0m` : full(row(entry)),
    );
  const keys = [
    "Help",
    "Setup",
    "Search",
    "Filter",
    "Tree",
    "SortBy",
    "Nice -",
    "Nice +",
    "Kill",
    "Quit",
  ]
    .map((name, index) => `F${index + 1}${ESC}30;46m${name.padEnd(6)}${ESC}0m`)
    .join("");
  return (
    `${ESC}?1049h${ESC}2J${ESC}H${ESC}?25l` +
    left.map((text, index) => `${text}   ${right[index]}`).join("\r\n") +
    `\r\n\r\n${ESC}30;42m${full("    PID USER       PRI  NI   VIRT    RES S  CPU%  MEM%   TIME+  Command")}${ESC}0m\r\n` +
    body.join("\r\n") +
    `${ESC}${rows};1H${keys}`
  );
}

interface Profile {
  prompt: string;
  banner?: string;
  directory?: string;
}
const profiles: Record<string, Profile> = {
  "windows:powershell-7": { prompt: "PS C:\\Users\\ci> " },
  "windows:windows-powershell": { prompt: "PS C:\\Users\\ci> " },
  "windows:cmd": { prompt: "C:\\Users\\ci>" },
  "macos:zsh": { prompt: "ci@mac-build ~ % " },
  "macos:bash": { prompt: "mac-build:~ ci$ " },
  "powershell-7": { prompt: "PS C:\\Users\\dev\\app> " },
  "command-prompt": { prompt: "C:\\Users\\dev>" },
  "git-bash": { prompt: `${color("32", "dev@laptop")} ${color("33", "~/app")} $ ` },
  "wsl:Ubuntu-24.04": { prompt: linuxPrompt("dev", "laptop") },
  db: { prompt: "db:/# " },
};

export function createShell(
  kind: string,
  cols: number,
  rows: number,
  write: (text: string) => void,
): Shell {
  const prompt = profiles[kind]?.prompt ?? linuxPrompt("deploy", kind);
  let psql = false;
  let fullScreen = false;
  let line = "";
  const begin = (command: string) => `\x1b]633;E;${command}\x07\x1b]133;C\x07`;
  const done = "\x1b]133;D;0\x07\x1b]133;A\x07";
  function run(command: string) {
    if (psql) {
      write(`${psqlCommands[command] ?? ""}postgres=# `);
      return;
    }
    if (!command) write(prompt);
    else if (command === "htop") {
      fullScreen = true;
      write(begin(command) + htop(cols, rows));
    } else if (command.startsWith("psql")) {
      psql = true;
      write(begin(command) + lines("psql (16.16)", 'Type "help" for help.', "") + "postgres=# ");
    } else write(begin(command) + (commands[command] ?? "") + done + prompt);
  }
  return {
    start: () => write(done + prompt),
    resize(nextCols, nextRows) {
      cols = nextCols;
      rows = nextRows;
      if (fullScreen) write(htop(cols, rows));
    },
    input(data) {
      for (const character of data) {
        if (character === "\r") {
          const command = line;
          line = "";
          write("\r\n");
          setTimeout(() => run(command), 90);
        } else if (character >= " ") {
          line += character;
          write(character);
        }
      }
    },
  };
}
