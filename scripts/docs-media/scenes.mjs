const button = (stage, name) => stage.page.getByRole("button", { name, exact: true });
const host = (stage, name) => stage.page.locator(".host-list").getByText(name, { exact: true });
const view = (stage, name) => stage.page.locator(".workspace-navigation").getByText(name);
const menuTarget = (stage, name) =>
  stage.page.locator(".terminal-target-menu [data-terminal-target]").filter({ hasText: name });
const row = (stage, name) => stage.page.locator(".dense-row").filter({ hasText: name });
const node = (stage, name) => stage.page.locator(".arch-viewport").getByText(name);

const connect =
  (...views) =>
  async (stage) => {
    await stage.click(host(stage, "web-01"), 0.8);
    for (const name of views) await stage.click(view(stage, name), 0.8);
    await stage.move([700, 560]);
  };

async function run(stage, command, settle = 0.8) {
  await stage.type(command);
  await stage.press("Enter", settle);
}

export const videos = {
  tour: {
    async run(stage) {
      await stage.click(host(stage, "web-01"), 0.6);
      await run(stage, "htop", 1.1);
      await stage.click(view(stage, "Ports"), 0.7);
      await stage.click(node(stage, "3000").first(), 1.5);
      await stage.click(view(stage, "Docker"), 0.7);
      await stage.hold(0.9);
      await stage.click(view(stage, "Logs"), 0.5);
      await stage.click(button(stage, "Start"), 0.6);
      stage.focus(760, 400, 1.25);
      await stage.click(stage.page.locator(".log-level-filter [data-level='error']"), 1.4);
    },
  },
  "add-connection": {
    options: ["without-worker"],
    async run(stage) {
      const field = (name) => stage.page.getByRole("textbox", { name });
      await stage.click(button(stage, "Add connection"), 0.4);
      stage.focus(600, 375, 1.2);
      await stage.click(field("Display name"), 0.15);
      await stage.type("worker-01");
      await stage.click(field("SSH destination"), 0.15);
      await stage.type("worker-01.example.com", 0.035);
      await stage.click(field("Username"), 0.15);
      await stage.type("deploy");
      await stage.click(button(stage, "Test structured access"), 1.5);
      await stage.click(
        stage.page.locator(".connection-form").getByRole("button", { name: "Add connection" }),
        0.4,
      );
      stage.wide();
      await stage.hold(0.6);
      await stage.click(host(stage, "worker-01"), 0.7);
      await run(stage, "uptime", 0.6);
    },
  },
  "shell-picker": {
    async run(stage) {
      await stage.click(host(stage, "win-build"), 0.5);
      stage.focus(600, 380, 1.35);
      await stage.click(
        stage.page.locator("[role=dialog]").getByText("Windows PowerShell", { exact: true }),
        0.4,
      );
      await stage.click(button(stage, "Connect"), 0.3);
      stage.wide();
      await stage.hold(0.8);
      stage.focus(560, 240, 1.5);
      await run(stage, "Get-Service sshd", 0.9);
    },
  },
  "split-panes": {
    prepare: connect(),
    async run(stage) {
      const split = async (direction, name, command) => {
        stage.focus(0, 0, 1.4, 0.5);
        await stage.click(button(stage, "New terminal"), 0.2);
        await stage.click(stage.page.getByRole("button", { name: direction }), 0.2);
        await stage.click(menuTarget(stage, name), 0.2);
        stage.wide(0.5);
        await stage.hold(0.5);
        await run(stage, command, 0.5);
      };
      await stage.click(button(stage, "Focus terminal"), 0.5);
      await run(stage, "uptime", 0.3);
      await split("Split right, side by side", "db-01", "df -h");
      await split("Split down, top and bottom", "Git Bash", "git log --oneline -3");
      await stage.move([900, 300]);
    },
  },
  files: {
    prepare: connect(),
    async run(stage) {
      await stage.click(view(stage, "Files"), 0.6);
      stage.focus(720, 330, 1.35);
      await stage.drop(stage.page.locator(".file-list"), "backup.sql.gz");
      await stage.hold(3.2);
    },
  },
  systemd: {
    prepare: connect(),
    async run(stage) {
      await stage.click(view(stage, "Systemd"), 0.6);
      await stage.click(row(stage, "certbot.service"), 0.25);
      stage.focus(840, 330, 1.45);
      await stage.move([980, 480]);
      await stage.hold(0.9);
      await stage.click(button(stage, "View journal"), 0.2);
      stage.wide();
      await stage.hold(0.6);
      if (await button(stage, "Start").isVisible()) await stage.click(button(stage, "Start"), 0.5);
      stage.focus(760, 420, 1.3);
      await stage.hold(1.5);
    },
  },
  ports: {
    prepare: connect(),
    async run(stage) {
      await stage.click(view(stage, "Ports"), 0.6);
      await stage.click(node(stage, "3000").first(), 0.3);
      stage.focus(900, 420, 1.15);
      await stage.hold(1.2);
      await stage.click(stage.page.getByText("Host firewall policy"), 1.2);
      await stage.click(button(stage, "Open container"), 0.3);
      stage.wide();
      await stage.hold(0.9);
    },
  },
  docker: {
    prepare: connect(),
    async run(stage) {
      await stage.click(view(stage, "Docker"), 0.7);
      stage.focus(900, 420, 1.15);
      await stage.click(node(stage, "postgres:16-alpine"), 1.2);
      await stage.click(button(stage, "Open terminal"), 0.2);
      stage.wide();
      await stage.hold(0.7);
      stage.focus(540, 240, 1.5);
      await run(stage, "psql -U postgres", 0.4);
      await run(stage, "SELECT count(*) FROM orders;", 0.8);
    },
  },
  logs: {
    prepare: connect("Docker"),
    async run(stage) {
      await stage.click(node(stage, "nginx:alpine"), 0.5);
      await stage.click(button(stage, "View logs"), 0.5);
      if (await button(stage, "Start").isVisible()) await stage.click(button(stage, "Start"), 0.6);
      stage.focus(760, 440, 1.28);
      await stage.click(stage.page.locator(".log-level-filter [data-level='error']"), 1.1);
      await stage.click(stage.page.locator(".log-level-filter [data-level='all']"), 0.4);
      await stage.click(stage.page.getByRole("textbox", { name: "Search loaded lines" }), 0.2);
      await stage.type("login");
      await stage.hold(1);
    },
  },
  history: {
    prepare: connect(),
    async run(stage) {
      await stage.click(view(stage, "History"), 0.6);
      stage.focus(740, 330, 1.28);
      await stage.click(stage.page.getByRole("textbox", { name: "Search commands" }), 0.2);
      await stage.type("docker", 0.07);
      await stage.hold(0.6);
      const entry = stage.page
        .locator("article, li, .history-entry")
        .filter({ hasText: "docker ps" });
      await stage.move(entry.last());
      await stage.hold(0.2);
      await stage.click(entry.last().getByRole("button", { name: "Paste into terminal" }), 0.3);
      stage.wide();
      await stage.hold(0.5);
      await stage.press("Enter", 0.8);
    },
  },
  scratchpad: {
    prepare: connect(),
    async run(stage) {
      await stage.click(button(stage, "Scratchpad"), 0.3);
      stage.focus(960, 200, 1.5);
      await stage.type("sudo systemctl reload nginx");
      await stage.hold(0.9);
      await stage.click(button(stage, "Paste into terminal").last(), 0.2);
      stage.wide();
      await stage.hold(0.6);
    },
  },
  metrics: {
    options: ["metrics"],
    async prepare(stage) {
      await connect()(stage);
      await stage.page.clock.runFor(9 * 60_000);
    },
    async run(stage) {
      stage.focus(400, 200, 1.4);
      await stage.click(stage.page.locator(".host-metrics-trigger"), 1.3);
      await stage.click(
        stage.page.locator(".host-metrics-range label").filter({ hasText: "10m" }),
        1.4,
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
  "new-terminal-menu": {
    prepare: async (stage) => {
      await connect()(stage);
      await stage.click(button(stage, "New terminal"), 0.5);
      await stage.move([800, 600]);
    },
  },
  "dependency-graph": {
    prepare: async (stage) => {
      await connect("Systemd")(stage);
      await stage.click(row(stage, "docker.service"), 0.6);
      await stage.click(stage.page.getByRole("button", { name: /Dependency graph/ }), 1);
      await stage.move([700, 690]);
    },
  },
};
