const button = (stage, name) => stage.page.getByRole("button", { name, exact: true });
const textbox = (stage, name) => stage.page.getByRole("textbox", { name });
const host = (stage, name) => stage.page.locator(".host-list").getByText(name, { exact: true });
const view = (stage, name) => stage.page.locator(".workspace-navigation").getByText(name);
const menuTarget = (stage, name) =>
  stage.page.locator(".terminal-target-menu [data-terminal-target]").filter({ hasText: name });
const unit = (stage, name) => stage.page.locator(".dense-row").filter({ hasText: name });
const node = (stage, name) => stage.page.locator(".arch-viewport").getByText(name);
const detail = (stage, name) => stage.page.locator("summary, button").filter({ hasText: name });

async function run(stage, command, settle = 0.8, delay = 0.045) {
  await stage.type(command, delay);
  await stage.press("Enter", settle);
}

const connect =
  (...commands) =>
  async (stage) => {
    await stage.click(host(stage, "web-01"), 0.8);
    for (const command of commands) await run(stage, command, 0.4, 0);
    await stage.move([700, 560]);
  };

const inView = (name) => async (stage) => {
  await stage.click(host(stage, "web-01"), 0.8);
  await stage.click(view(stage, name), 1);
  await stage.move([700, 560]);
};

async function openView(stage, icon, title, caption) {
  stage.card(icon, title, caption);
  await stage.hold(1.6);
}

export const videos = {
  tour: {
    prepare: connect("htop"),
    async run(stage) {
      stage.card("terminal", "Terminal", "Open a host and start typing.", "center");
      await stage.hold(1.6);
      await stage.click(view(stage, "Files"), 0.1);
      stage.card("files", "Files", "Copy files to and from it.", "center");
      await stage.hold(1.5);
      await stage.click(view(stage, "Docker"), 0.1);
      stage.card("docker", "Docker", "See every container.", "center");
      await stage.hold(1.5);
      await stage.click(view(stage, "Systemd"), 0.1);
      stage.card("systemd", "Systemd", "Find the service that failed.", "center");
      await stage.hold(1.5);
      await stage.click(view(stage, "Logs"), 0.1);
      stage.card("logs", "Logs", "Show only the errors.", "center");
      await stage.click(button(stage, "Start"), 0.4);
      await stage.click(stage.page.locator(".log-level-filter [data-level='error']"), 1.2);
      await stage.click(view(stage, "Ports"), 0.1);
      stage.card("ports", "Ports", "See what is listening.", "center");
      await stage.hold(1.8);
    },
  },
  "add-connection": {
    options: ["without-worker"],
    poster: 4.2,
    prepare: connect("uptime"),
    async run(stage) {
      await stage.click(button(stage, "Add connection"), 0.2);
      stage.focus(500, 375, 1.2);
      stage.card("server-plus", "Add a host", "Name, address, user.");
      await stage.click(textbox(stage, "Display name"), 0.15);
      await stage.type("worker-01");
      await stage.click(stage.page.getByRole("combobox", { name: "SSH destination" }), 0.15);
      await stage.type("worker-01.example.com", 0.035);
      await stage.click(textbox(stage, "Username"), 0.15);
      await stage.type("deploy");
      stage.card("shield", "Test access", "Check the SSH sign-in.");
      await stage.click(button(stage, "Test structured access"), 1.8);
      stage.card("server-plus", "Save it", "It joins the sidebar.");
      await stage.click(
        stage.page.locator(".connection-form").getByRole("button", { name: "Add connection" }),
        0.4,
      );
      stage.wide();
      await stage.hold(1);
      stage.card("terminal", "Connect", "Select it to open a terminal.", "center");
      await stage.click(host(stage, "worker-01"), 0.8);
      await run(stage, "uptime", 1.2);
    },
  },
  "shell-picker": {
    async prepare(stage) {
      await stage.click(host(stage, "win-build"), 0.6);
      await stage.move([700, 560]);
    },
    async run(stage) {
      stage.focus(500, 375, 1.2);
      stage.card("terminal", "Windows host", "Choose a shell to open.");
      await stage.move([620, 300]);
      await stage.hold(1.3);
      stage.card("terminal", "PowerShell", "Or cmd, Git Bash, WSL.");
      await stage.click(
        stage.page.locator("[role=dialog]").getByText("Windows PowerShell", { exact: true }),
        1.1,
      );
      await stage.click(button(stage, "Connect"), 0.3);
      stage.wide();
      stage.card("terminal", "Connected", "The shell runs on the host.", "center");
      await stage.hold(0.8);
      await run(stage, "Get-Service sshd", 1.3);
    },
  },
  "split-panes": {
    poster: 9.5,
    prepare: connect("uptime"),
    async run(stage) {
      const split = async (direction, name, command) => {
        await stage.click(button(stage, "New terminal"), 0.2);
        await stage.click(stage.page.getByRole("button", { name: direction }), 0.4);
        await stage.click(menuTarget(stage, name), 0.7);
        await run(stage, command, 0.8);
      };
      await stage.click(button(stage, "Focus terminal"), 0.1);
      stage.card("terminal", "Focus mode", "The terminal fills the window.", "center");
      await stage.hold(1.4);
      stage.card("columns-2", "Split right", "Another host beside it.", "center");
      await split("Split right, side by side", "db-01", "df -h");
      stage.card("rows-2", "Split down", "Mix in a local shell.", "center");
      await split("Split down, top and bottom", "Git Bash", "git log --oneline -3");
      await stage.hold(0.5);
    },
  },
  "local-terminals": {
    async prepare(stage) {
      await stage.click(button(stage, "New terminal"), 0.5);
      await stage.click(menuTarget(stage, "PowerShell 7"), 0.7);
      await run(stage, "git status -sb", 0.5, 0);
      await stage.move([700, 560]);
    },
    async run(stage) {
      stage.card("monitor", "Local terminals", "Shells on your own computer.", "center");
      await stage.hold(1.6);
      stage.card("terminal", "WSL", "Each distribution has an entry.", "center");
      await stage.click(button(stage, "New terminal"), 0.5);
      await stage.click(menuTarget(stage, "WSL: Ubuntu-24.04"), 0.7);
      await run(stage, "ls", 1);
    },
  },
  files: {
    prepare: inView("Files"),
    async run(stage) {
      await openView(stage, "files", "Files", "Browse the host's folders.");
      stage.focus(720, 330, 1.2);
      stage.card("upload", "Upload", "Drop files into the folder.");
      await stage.drop(stage.page.locator(".file-list"), "backup.sql.gz");
      await stage.hold(2.5);
      stage.card("download", "Download", "One file, or a whole folder.");
      await stage.click(button(stage, "Download folder nginx"), 2.4);
      stage.card("search", "Filter", "Narrow down a long folder.");
      await stage.click(stage.page.getByPlaceholder("Filter this folder"), 0.2);
      await stage.type("back", 0.08);
      await stage.hold(1.1);
    },
  },
  systemd: {
    prepare: inView("Systemd"),
    async run(stage) {
      await openView(stage, "systemd", "Systemd", "Failed units come first.");
      await stage.click(unit(stage, "certbot.service"), 0.2);
      stage.focus(840, 360, 1.2);
      stage.card("circle-x", "Failure evidence", "See how the unit ended.");
      await stage.move([1000, 330]);
      await stage.hold(1.5);
      stage.card("file-text", "Configuration", "Read its unit file.");
      await stage.click(detail(stage, "Configuration"), 0.4);
      await stage.scroll(320);
      await stage.hold(1.4);
      stage.wide();
      stage.card("search", "Search", "Find any unit by name.");
      await stage.click(button(stage, "Find units"), 0.3);
      await stage.type("docker", 0.08);
      await stage.hold(1.3);
    },
  },
  "dependency-graph": {
    prepare: async (stage) => {
      await inView("Systemd")(stage);
      await stage.click(unit(stage, "docker.service"), 0.5);
      await stage.click(stage.page.getByRole("button", { name: /^Dependency graph/ }), 0.8);
    },
    async run(stage) {
      stage.card("git-fork", "Dependencies", "What it requires or wants.", "center");
      await stage.move([900, 420]);
      await stage.hold(1.5);
      stage.card("arrow-right", "Ordering", "What starts before and after.", "center");
      await stage.click(button(stage, "Ordering"), 1.9);
      stage.card("zap", "Activation", "What starts it.", "center");
      await stage.click(button(stage, "Activation"), 1.9);
    },
  },
  ports: {
    prepare: inView("Ports"),
    async run(stage) {
      await openView(stage, "ports", "Ports", "What is listening, and who owns it.");
      await stage.click(node(stage, "3000").first(), 0.2);
      stage.focus(900, 420, 1.12);
      stage.card("ports", "Bindings", "Where the port is open.");
      await stage.move([1060, 330]);
      await stage.hold(1.4);
      stage.card("users", "Connections", "Who is connected right now.");
      await stage.click(detail(stage, "Remote endpoints"), 0.3);
      await stage.scroll(260);
      await stage.hold(1.2);
      stage.card("shield", "Host firewall", "The rules for this port.");
      await stage.click(detail(stage, "Host firewall policy"), 0.3);
      await stage.scroll(400);
      await stage.hold(1.4);
    },
  },
  docker: {
    prepare: inView("Docker"),
    async run(stage) {
      await openView(stage, "docker", "Docker", "Containers, by Compose project.");
      await stage.click(node(stage, "postgres:16-alpine"), 0.2);
      stage.focus(900, 420, 1.12);
      stage.card("heart-pulse", "State", "Health, start time, restarts.");
      await stage.move([1060, 260]);
      await stage.hold(1.4);
      stage.card("hard-drive", "Details", "Ports, networks, and mounts.");
      await stage.click(detail(stage, "Mounts"), 1.5);
      stage.card("terminal", "Open terminal", "A shell inside the container.");
      await stage.click(button(stage, "Open terminal"), 0.3);
      stage.wide();
      await stage.hold(0.7);
      await run(stage, "psql -U postgres", 0.4);
      await run(stage, "SELECT count(*) FROM orders;", 1);
    },
  },
  logs: {
    poster: 6.5,
    prepare: inView("Logs"),
    async run(stage) {
      await openView(stage, "logs", "Logs", "The whole system journal.");
      stage.card("play", "Follow", "New lines arrive live.");
      await stage.click(button(stage, "Start"), 2);
      stage.focus(740, 400, 1.15);
      stage.card("circle-x", "Errors", "Show only what failed.");
      await stage.click(stage.page.locator(".log-level-filter [data-level='error']"), 1.6);
      stage.card("search", "Search", "Find text in the lines.");
      await stage.click(stage.page.locator(".log-level-filter [data-level='all']"), 0.3);
      await stage.click(textbox(stage, "Search loaded lines"), 0.2);
      await stage.type("sshd", 0.08);
      await stage.hold(1.3);
      stage.wide();
      stage.card("calendar-clock", "Time range", "Read an older stretch.");
      await stage.click(stage.page.locator(".log-range-button"), 1.6);
      await stage.click(button(stage, "Cancel"), 0.2);
    },
  },
  history: {
    prepare: inView("History"),
    async run(stage) {
      await openView(stage, "history", "History", "Every command, with its result.");
      stage.focus(740, 330, 1.2);
      stage.card("search", "Search", "Find a command you ran.");
      await stage.click(textbox(stage, "Search commands"), 0.2);
      await stage.type("docker", 0.08);
      await stage.hold(1.1);
      const entry = stage.page.locator("article, li, .history-entry").filter({
        hasText: "docker ps",
      });
      stage.card("clipboard-paste", "Reuse", "Paste it into the terminal.");
      await stage.move(entry.last());
      await stage.hold(0.5);
      stage.wide();
      await stage.click(entry.last().getByRole("button", { name: "Paste into terminal" }), 1.5);
    },
  },
  scratchpad: {
    poster: 3,
    prepare: connect("uptime"),
    async run(stage) {
      await stage.click(button(stage, "Scratchpad"), 0.1);
      stage.focus(960, 260, 1.3);
      stage.card("notebook-pen", "Scratchpad", "A note for this host.");
      await stage.hold(0.4);
      await stage.type("sudo systemctl reload nginx");
      await stage.hold(0.6);
      stage.card("globe", "Global", "One note for every terminal.");
      await stage.click(stage.page.getByText("Global", { exact: true }), 1.4);
      await stage.click(stage.page.getByText("Connection", { exact: true }), 0.3);
      stage.card("clipboard-paste", "Paste", "It waits for you to press Enter.");
      stage.wide();
      await stage.click(button(stage, "Paste into terminal").last(), 1.5);
    },
  },
  metrics: {
    options: ["metrics"],
    async prepare(stage) {
      await connect("htop")(stage);
      await stage.page.clock.runFor(9 * 60_000);
    },
    async run(stage) {
      stage.card("activity", "Host metrics", "Live in the title bar.", "center");
      stage.focus(480, 300, 1.2);
      await stage.move([620, 20]);
      await stage.hold(1.2);
      stage.card("chart-line", "Charts", "1, 2, or 10 minutes.", "center");
      await stage.click(stage.page.locator(".host-metrics-trigger"), 1.3);
      await stage.click(
        stage.page.locator(".host-metrics-range label").filter({ hasText: "10m" }),
        1.7,
      );
    },
  },
};

export const screenshots = {
  settings: {
    async prepare(stage) {
      await stage.click(button(stage, "Open Settings"), 0.5);
      await stage.click(stage.page.locator(".settings-navigation").getByText("Terminal"), 0.4);
      await stage.move([1150, 690]);
    },
  },
};
