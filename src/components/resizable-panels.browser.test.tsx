import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createRoot, type Root } from "react-dom/client";
import { useState } from "react";
import { runAxe } from "../test/axe";
import { Plus } from "lucide-react";
import {
  ConnectionSection,
  PanelLayoutContext,
  ResizableSplit,
  SidebarSections,
} from "./ResizablePanels";
function TestContent() {
  return (
    <section
      className="feature-page test-content"
      tabIndex={0}
      style={{ overflow: "auto", padding: 20 }}
    >
      <h2>Example</h2>
      <dl className="definition-grid" style={{ gridTemplateColumns: "minmax(0,1fr)" }}>
        {Array.from({ length: 30 }, (_, i) => (
          <div key={i}>
            <dt>Fact {i}</dt>
            <dd style={{ overflowWrap: "anywhere" }}>{capabilities().hostname}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
import { DockerPane } from "../pages/DockerPane";
import { PortsPane } from "../pages/PortsPane";
import type { PanelSizes } from "../lib/panel-layout";
import type {
  CachedList,
  DockerContainer,
  DockerContainerDetails,
  HostCapabilities,
  ListeningSocket,
  SavedConnection,
} from "../types";
import "../styles.css";

vi.mock("../lib/api", () => ({
  api: {
    cachedCapabilities: vi.fn(() => Promise.resolve(capabilities())),
    sampleHostResources: vi.fn(() =>
      Promise.resolve({
        cpuPercent: 10,
        memoryTotalKib: 1024,
        memoryAvailableKib: 500,
        sampledAt: new Date().toISOString(),
      }),
    ),
    inspectContainer: vi.fn(() => Promise.resolve(details)),
    inspectFirewall: vi.fn(() => Promise.resolve(null)),
    inspectConnections: vi.fn(() =>
      Promise.resolve({ groups: [], totalEstablished: 0, truncated: false, collectedAt: "" }),
    ),
  },
  errorMessage: String,
}));
const id = "a".repeat(64);
const connection: SavedConnection = {
  id: "connection-id",
  displayName: "Host",
  destination: "host",
  username: "user",
  port: null,
  identityFile: null,
  historyEnabled: false,
  sudoEnabled: false,
  icon: null,
  groupId: null,
  tags: [],
  createdAt: "",
  updatedAt: "",
  lastConnectedAt: null,
};
const container: DockerContainer = {
  id,
  name: "gateway-1",
  image: "gateway:latest",
  state: "running",
  status: "Up",
  ports: "",
  createdAt: "today",
  composeProject: null,
  composeService: null,
  composeContainerNumber: null,
  composeOneoff: null,
};
const details: DockerContainerDetails = {
  id,
  name: "gateway-1",
  imageReference: "gateway:latest",
  imageContentId: "sha256:abc",
  state: "running",
  running: true,
  paused: false,
  restarting: false,
  oomKilled: false,
  dead: false,
  exitCode: 0,
  startedAt: null,
  finishedAt: null,
  healthStatus: null,
  failingStreak: null,
  restartPolicy: "no",
  restartMaximumRetryCount: 0,
  publishedPorts: [],
  networks: [],
  mounts: [],
  composeProject: null,
  composeService: null,
  composeContainerNumber: null,
  composeOneoff: null,
};

function capabilities(overrides: Partial<HostCapabilities> = {}): HostCapabilities {
  return {
    connectionId: "connection-a",
    hostname: "production-server-with-a-long-hostname.example.invalid",
    osId: "debian",
    osName: "Debian GNU/Linux",
    osVersion: "12",
    kernel: "6.1.0-51-amd64-" + "long".repeat(20),
    architecture: "x86_64",
    uptime: "up 1 week, 2 days, 2 hours, 55 minutes",
    defaultShell: "/bin/bash",
    zshAvailable: false,
    systemdAvailable: true,
    journaldAvailable: true,
    dockerAvailable: true,
    dockerAccessible: true,
    dockerAccessibleWithSudo: false,
    passwordlessSudo: false,
    osFamily: null,
    launchdAvailable: false,
    unifiedLogAvailable: false,
    dockerContext: null,
    dockerEndpoint: null,
    dockerRemote: false,
    dockerVersion: "29.6.2",
    runningServiceCount: 20,
    runningContainerCount: 0,
    totalContainerCount: 0,
    detectedAt: new Date().toISOString(),
    ...overrides,
  };
}

const sockets: CachedList<ListeningSocket> = {
  items: [
    {
      id: "tcp:0.0.0.0:443:0",
      protocol: "tcp",
      addressFamily: "ipv4",
      localAddress: "0.0.0.0",
      port: 443,
      processName: "nginx",
      processId: 742,
      systemdUnit: "nginx.service",
      ownership: "known",
    },
  ],
  fetchedAt: Date.now(),
  loading: false,
  error: null,
};

let root: Root | null = null;
let mountNode: HTMLDivElement | null = null;
afterEach(() => {
  root?.unmount();
  mountNode?.remove();
  vi.unstubAllGlobals();
  root = null;
  mountNode = null;
});

function Fixture() {
  const [sizes, setSizes] = useState<PanelSizes>({});
  const [section, setSection] = useState("example");
  const [remote, setRemote] = useState(true);
  const setSize = (key: string, size: number | null) =>
    setSizes((current) => {
      const next = { ...current };
      if (size === null) delete next[key];
      else next[key] = size;
      return next;
    });
  return (
    <PanelLayoutContext.Provider value={{ sizes, setSize }}>
      <div className="app-shell" style={{ height: "100vh" }}>
        <aside className="sidebar workspace-open">
          <button onClick={() => setSizes({})}>Reset layout</button>
          <button onClick={() => setRemote(!remote)}>Toggle remote workspace</button>
          <div className="sidebar-heading sidebar-top-heading">
            <span>Connections</span>
            <span>26</span>
          </div>
          <div className="sidebar-search-row">
            <label className="search-field sidebar-search">
              <input aria-label="Filter connections" placeholder="Search" />
            </label>
            <button className="icon-button sidebar-add" aria-label="Add connection">
              <Plus size={16} />
            </button>
          </div>
          <SidebarSections
            hosts={
              <nav className="host-list" aria-label="Saved connections">
                {Array.from({ length: 20 }, (_, index) => (
                  <div className="host-row" key={index}>
                    <button className="host-main">Sample host {index + 1}</button>
                  </div>
                ))}
              </nav>
            }
            capabilities={
              remote && (
                <div className="workspace-navigation">
                  <nav className="feature-nav" aria-label="Workspace features">
                    {[
                      "example",
                      "docker",
                      "split",
                      "ports",
                      "systemd",
                      "logs",
                      "overview",
                      "history",
                      "scratchpad",
                    ].map((name) => (
                      <button key={name} onClick={() => setSection(name)}>
                        Open {name}
                      </button>
                    ))}
                  </nav>
                </div>
              )
            }
          />
        </aside>
        <header className="app-bar" />
        <main className="workspace-shell">
          <div className="workspace-content">
            <ConnectionSection section={section}>
              {section === "example" && <TestContent />}
              {section === "split" && (
                <ResizableSplit name="Example" className="feature-page split-page">
                  <div className="list-panel">Example list</div>
                  <aside className="detail-panel">Example details</aside>
                </ResizableSplit>
              )}
              {section === "docker" && (
                <DockerPane
                  connection={connection}
                  cache={{ items: [container], fetchedAt: Date.now(), loading: false, error: null }}
                  detailsCache={{
                    [id]: { value: details, fetchedAt: Date.now(), loading: false, error: null },
                  }}
                  onCacheChange={() => undefined}
                  onDetailsCacheChange={() => undefined}
                  onViewLogs={() => undefined}
                />
              )}
              {section === "ports" && (
                <PortsPane
                  connection={connection}
                  capabilities={capabilities()}
                  globalSudoEnabled={false}
                  cache={sockets}
                  containersCache={{
                    items: [],
                    fetchedAt: Date.now(),
                    loading: false,
                    error: null,
                  }}
                  onCacheChange={() => undefined}
                  onContainersCacheChange={() => undefined}
                  onOpenSystemd={() => undefined}
                  onOpenContainer={() => undefined}
                  onViewLogs={() => undefined}
                />
              )}
            </ConnectionSection>
          </div>
        </main>
      </div>
    </PanelLayoutContext.Provider>
  );
}
function mount() {
  mountNode = document.createElement("div");
  document.body.append(mountNode);
  root = createRoot(mountNode);
  root.render(<Fixture />);
}
function assertNoHorizontalOverflow(selector: string) {
  for (const element of document.querySelectorAll<HTMLElement>(selector)) {
    expect(element.scrollWidth, element.className).toBeLessThanOrEqual(element.clientWidth + 1);
  }
}

describe("resizable connection panels in Chromium", () => {
  it("keeps the content scrollbar clear of the content resize handle", async () => {
    await page.viewport(960, 640);
    mount();
    await expect.element(page.getByRole("heading", { name: "Example", exact: true })).toBeVisible();
    const section = document.querySelector<HTMLElement>(".test-content")!;
    await vi.waitFor(() => expect(section.scrollHeight).toBeGreaterThan(section.clientHeight));
    const bounds = section.getBoundingClientRect();
    expect(document.elementFromPoint(bounds.right - 5, bounds.top + 50)).toBe(section);
    await userEvent.dragAndDrop(section, section, {
      sourcePosition: { x: bounds.width - 5, y: 20 },
      targetPosition: { x: bounds.width - 5, y: bounds.height - 25 },
    });
    await vi.waitFor(() => expect(section.scrollTop).toBeGreaterThan(0));
  });

  it("keeps both split-pane scrollbars clear of resize handles", async () => {
    await page.viewport(1280, 900);
    mount();
    await page.getByRole("button", { name: "Open split" }).click();
    await expect
      .element(page.getByRole("separator", { name: "Resize Example panes" }))
      .toBeVisible();
    for (const selector of [".list-panel", ".detail-panel"]) {
      const section = document.querySelector<HTMLElement>(selector)!;
      const filler = document.createElement("div");
      filler.style.cssText = "min-height:1600px;flex:none";
      section.append(filler);
      const bounds = section.getBoundingClientRect();
      expect(section.scrollHeight).toBeGreaterThan(section.clientHeight);
      expect(document.elementFromPoint(bounds.right - 6, bounds.top + 50)).toBe(section);
      await userEvent.dragAndDrop(section, section, {
        sourcePosition: { x: bounds.width - 6, y: 20 },
        targetPosition: { x: bounds.width - 6, y: bounds.height - 25 },
      });
      await vi.waitFor(() => expect(section.scrollTop).toBeGreaterThan(0));
    }
  });

  it.each([".host-list", ".workspace-navigation"])(
    "keeps the %s scrollbar clickable and draggable beside resize handles",
    async (selector) => {
      await page.viewport(960, 640);
      mount();
      await expect.element(page.getByRole("button", { name: "Open example" })).toBeVisible();
      if (selector === ".workspace-navigation") await page.viewport(960, 420);
      const section = document.querySelector<HTMLElement>(selector)!;
      await vi.waitFor(() => expect(section.scrollHeight).toBeGreaterThan(section.clientHeight));
      const bounds = section.getBoundingClientRect();
      for (const y of [bounds.top + 5, bounds.top + bounds.height / 2, bounds.bottom - 5]) {
        expect(document.elementFromPoint(bounds.right - 5, y)).toBe(section);
      }
      const sidebarWidth = document.querySelector(".sidebar")!.getBoundingClientRect().width;
      const sectionHeight = section.clientHeight;
      await userEvent.hover(section);
      await userEvent.dragAndDrop(section, section, {
        sourcePosition: { x: bounds.width - 5, y: 20 },
        targetPosition: { x: bounds.width - 5, y: bounds.height - 25 },
      });
      await vi.waitFor(() => expect(section.scrollTop).toBeGreaterThan(0));
      expect(document.querySelector(".sidebar")!.getBoundingClientRect().width).toBe(sidebarWidth);
      expect(section.clientHeight).toBe(sectionHeight);
    },
  );

  it.each([
    { scrollbars: "overlay", width: 0 },
    { scrollbars: "classic", width: 8 },
  ])("insets sidebar rows equally with $scrollbars scrollbars", async ({ width }) => {
    const style = document.createElement("style");
    style.textContent = `.sidebar-sections *::-webkit-scrollbar { width: ${width}px; }`;
    document.head.append(style);
    try {
      await page.viewport(960, 640);
      mount();
      await expect.element(page.getByRole("button", { name: "Open example" })).toBeVisible();
      for (const [list, row] of [
        [".host-list", ".host-row"],
        [".workspace-navigation", ".feature-nav button"],
      ]) {
        const scroller = document.querySelector<HTMLElement>(list)!;
        const outer = scroller.getBoundingClientRect();
        const inner = scroller.querySelector(row)!.getBoundingClientRect();
        expect(inner.left - outer.left).toBeCloseTo(11, 1);
        expect(outer.right - inner.right).toBeCloseTo(11, 1);
      }
    } finally {
      style.remove();
    }
  });

  it("keeps the sidebar at one width and lines up the count, add button and search", async () => {
    mount();
    for (const width of [900, 1100, 1440]) {
      await page.viewport(width, 640);
      const rail = document.querySelector(".sidebar")!.getBoundingClientRect();
      expect(rail.width).toBe(240);
      const search = document.querySelector(".sidebar-search")!.getBoundingClientRect();
      const icon = document.querySelector(".sidebar-add svg")!.getBoundingClientRect();
      expect(icon.left - search.right).toBeCloseTo(rail.right - icon.right, 1);
      const count = document.createRange();
      count.selectNodeContents(document.querySelector(".sidebar-top-heading > span:last-child")!);
      const { left, width: textWidth } = count.getBoundingClientRect();
      expect(Math.abs(left + textWidth / 2 - (icon.left + icon.width / 2))).toBeLessThan(0.6);
    }
    expect(document.querySelector(".sidebar [role=separator]")).toBeNull();
    const result = await runAxe(mountNode!, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
    });
    expect(result.violations.map(({ id }) => id)).toEqual([]);
  });

  it("fits the page list to its items and leaves hosts the rest", async () => {
    await page.viewport(960, 900);
    mount();
    await expect.element(page.getByRole("button", { name: "Open example" })).toBeVisible();
    const hosts = document.querySelector<HTMLElement>(".host-list")!;
    const features = document.querySelector<HTMLElement>(".workspace-navigation")!;
    const sections = document.querySelector<HTMLElement>(".sidebar-sections")!;
    expect(features.scrollHeight).toBe(features.clientHeight);
    expect(hosts.clientHeight + features.clientHeight + 6).toBe(sections.clientHeight);
    const fitted = features.clientHeight;
    await page.viewport(960, 1000);
    expect(features.clientHeight).toBe(fitted);
    await page.viewport(960, 420);
    await vi.waitFor(() => expect(hosts.clientHeight).toBe(96));
    expect(features.scrollHeight).toBeGreaterThan(features.clientHeight);
    expect(features.getBoundingClientRect().bottom).toBeLessThanOrEqual(420);
    await page.getByRole("button", { name: "Toggle remote workspace" }).click();
    await vi.waitFor(() => expect(hosts.clientHeight).toBe(sections.clientHeight));
  });

  it("resizes Example content and reflows long host facts without horizontal overflow", async () => {
    await page.viewport(1280, 900);
    mount();
    const divider = page.getByRole("separator", { name: "Resize Example content" });
    await expect.element(page.getByRole("heading", { name: "Example", exact: true })).toBeVisible();
    await userEvent.dragAndDrop(divider, page.getByRole("main"), {
      targetPosition: { x: 500, y: 100 },
    });
    await vi.waitFor(() =>
      expect(Number(divider.element().getAttribute("aria-valuenow"))).toBeLessThan(600),
    );
    await divider.click();
    await userEvent.keyboard("{Home}");
    await expect.element(divider).toHaveAttribute("aria-valuenow", "360");
    assertNoHorizontalOverflow(".test-content, .definition-grid");
    const rows = document.querySelectorAll(".definition-grid > div");
    expect(rows[1].getBoundingClientRect().top).toBeGreaterThan(
      rows[0].getBoundingClientRect().bottom - 1,
    );
    await page.getByRole("button", { name: "Reset layout", exact: true }).click();
    await vi.waitFor(() =>
      expect(Number(divider.element().getAttribute("aria-valuenow"))).toBeGreaterThan(1000),
    );
  });

  it("drags split panes, preserves per-section sizes, and stacks them in a narrow section", async () => {
    await page.viewport(1280, 900);
    mount();
    await page.getByRole("button", { name: "Open split" }).click();
    const split = page.getByRole("separator", { name: "Resize Example panes" });
    await expect.element(split).toBeVisible();
    await vi.waitFor(() => {
      const handle = split.element().getBoundingClientRect();
      const edge = document.querySelector(".list-panel")!.getBoundingClientRect().right;
      expect(Math.abs(handle.left - edge)).toBeLessThanOrEqual(1);
    });
    const initial = Number(split.element().getAttribute("aria-valuenow"));
    const handle = split.element().getBoundingClientRect();
    const listEdge = document.querySelector(".list-panel")!.getBoundingClientRect().right;
    expect(Math.abs(handle.left - listEdge)).toBeLessThanOrEqual(1);
    expect(handle.width).toBe(12);
    expect(document.elementFromPoint((handle.left + handle.right) / 2, handle.top + 60)).toBe(
      split.element(),
    );
    await userEvent.dragAndDrop(split, page.getByRole("main"), {
      targetPosition: { x: 300, y: 150 },
    });
    await vi.waitFor(() =>
      expect(Number(split.element().getAttribute("aria-valuenow"))).toBeLessThan(initial - 100),
    );
    const chosen = split.element().getAttribute("aria-valuenow");
    const detail = document.querySelector(".detail-panel")!.getBoundingClientRect();
    const list = document.querySelector(".list-panel")!.getBoundingClientRect();
    expect(detail.left).toBeGreaterThanOrEqual(list.right - 1);
    const content = page.getByRole("separator", { name: "Resize Split content" });
    await content.click();
    await userEvent.keyboard("{Home}");
    await expect.element(split).not.toBeInTheDocument();
    await vi.waitFor(() =>
      expect(
        document.querySelector(".detail-panel")!.getBoundingClientRect().top,
      ).toBeGreaterThanOrEqual(
        document.querySelector(".list-panel")!.getBoundingClientRect().bottom - 1,
      ),
    );
    assertNoHorizontalOverflow(".list-panel, .detail-panel");
    await userEvent.dblClick(content);
    await expect.element(split).toHaveAttribute("aria-valuenow", chosen!);
    await page.getByRole("button", { name: "Open example" }).click();
    await page.getByRole("button", { name: "Open split" }).click();
    await expect.element(split).toHaveAttribute("aria-valuenow", chosen!);
  });

  it("moves focus to the pane group when a focused split stacks", async () => {
    await page.viewport(1280, 900);
    mount();
    await page.getByRole("button", { name: "Open split" }).click();
    const split = page.getByRole("separator", { name: "Resize Example panes" });
    await split.click();
    await expect.element(split).toHaveFocus();
    const section = document.querySelector<HTMLElement>(".connection-section-content")!;
    section.style.width = "400px";
    await expect.element(split).not.toBeInTheDocument();
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(document.querySelector(".resizable-split")),
    );
  });

  it("refits the Ports graph on window resize", async () => {
    await page.viewport(1280, 900);
    mount();
    await page.getByRole("button", { name: "Open ports" }).click();
    await vi.waitFor(() =>
      expect(document.querySelector<HTMLElement>(".arch-content")?.style.transform).toContain(
        "scale",
      ),
    );
    const before = document.querySelector<HTMLElement>(".arch-content")!.style.transform;
    await page.viewport(960, 640);
    await vi.waitFor(() =>
      expect(document.querySelector<HTMLElement>(".arch-content")!.style.transform).not.toBe(
        before,
      ),
    );
    await vi.waitFor(() => {
      const canvas = document.querySelector(".arch-viewport")!.getBoundingClientRect();
      const graph = document.querySelector(".arch-content")!.getBoundingClientRect();
      expect(graph.right).toBeLessThanOrEqual(canvas.right + 1);
    });
  });

  it("fills the Ports screen and opens a keyboard-accessible inspector at the minimum window", async () => {
    await page.viewport(960, 640);
    mount();
    await page.getByRole("button", { name: "Open ports" }).click();
    await expect
      .element(page.getByRole("separator", { name: "Resize Ports content" }))
      .not.toBeInTheDocument();
    expect(document.querySelector(".resizable-split")).toBeNull();
    const workspace = document.querySelector(".ports-page")!.getBoundingClientRect();
    const canvas = document.querySelector(".arch-viewport")!.getBoundingClientRect();
    expect(canvas.width).toBe(workspace.width);
    expect(canvas.height).toBe(workspace.height);
    await page.getByRole("button", { name: "Filter ports", exact: true }).click();
    await expect.element(page.getByRole("combobox", { name: "Sort ports" })).toBeVisible();
    await page.getByRole("button", { name: "Close port tools" }).click();
    assertNoHorizontalOverflow(".ports-page, .port-list-controls");
    await page.getByRole("button", { name: /443.*Listening/ }).click();
    await expect.element(page.getByRole("complementary", { name: "Port details" })).toBeVisible();
    await vi.waitFor(() => {
      const inspector = document.querySelector(".arch-detail")!.getBoundingClientRect();
      expect(inspector.right).toBeLessThanOrEqual(workspace.right);
      expect(inspector.bottom).toBeLessThanOrEqual(workspace.bottom);
    });
    assertNoHorizontalOverflow(".arch-detail");
    expect((await runAxe(document.querySelector(".ports-page")!)).violations).toEqual([]);
    await page.screenshot({ path: "../../test-results/ports-minimum-window.png" });
    await userEvent.keyboard("{Escape}");
    await expect
      .element(page.getByRole("complementary", { name: "Port details" }))
      .not.toBeInTheDocument();
    expect(document.activeElement?.getAttribute("aria-pressed")).toBe("false");
  });
});
