import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import registry from "./scenarios.json";
import map from "./features.json";
import type {
  ClientPlatform,
  EntryPoint,
  Feature,
  FixtureAction,
  FixtureReference,
} from "./features";
import "@xterm/xterm/css/xterm.css";
import "@fontsource-variable/inter/opsz.css";
import "../../styles.css";

type Native = typeof import("./native");
const fixture = vi.hoisted(() => ({ native: null as Native | null }));
const native = () => fixture.native!;
vi.mock("@tauri-apps/api/core", () => ({
  Channel: class {
    onmessage = null;
  },
  invoke: (command: string, args?: Record<string, unknown>) => native().invoke(command, args),
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: (name: string, callback: (event: { payload: unknown }) => void) =>
    native().listen(name, callback),
}));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => native().getCurrentWindow() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({
  open: () => native().open(),
  save: () => native().save(),
}));
import { App } from "../../App";
import { keySignInRequired } from "../../lib/key-sign-in";

let mounted: { root: Root; element: HTMLElement } | null = null;
let mounts = 0;
const platform: ClientPlatform = navigator.platform.startsWith("Mac")
  ? "macos"
  : navigator.platform.startsWith("Linux")
    ? "linux"
    : "windows";

afterEach(() => {
  mounted?.root.unmount();
  mounted?.element.remove();
  mounted = null;
  for (const id of keySignInRequired.getSnapshot()) keySignInRequired.clear(id);
});

async function mount({ scenario, state }: FixtureReference) {
  const location = window.location.href;
  const query = new URLSearchParams({ scenario, state });
  history.replaceState(history.state, "", `?${query}`);
  try {
    fixture.native = await import(/* @vite-ignore */ `./native.ts?${query}&mount=${++mounts}`);
    const element = document.createElement("div");
    document.body.append(element);
    const root = createRoot(element);
    root.render(createElement(App));
    mounted = { root, element };
  } finally {
    history.replaceState(history.state, "", location);
  }
  const { ready } = registry.scenarios[scenario as keyof typeof registry.scenarios];
  await expect.poll(() => document.querySelector(ready)).toBeTruthy();
}

function locate(role: string, name: string, within?: { role: string; name: string }) {
  const scope = within
    ? page.getByRole(within.role as never, { name: within.name, exact: true })
    : page;
  return scope.getByRole(role as never, { name, exact: true });
}

async function perform({ role, name, key }: FixtureAction) {
  const target = locate(role, name);
  if (!key) return target.click();
  await expect.element(target).toBeInTheDocument();
  (target.element() as HTMLElement).focus();
  await userEvent.keyboard(`{${key}}`);
}

async function resolve(entry: Exclude<EntryPoint, { kind: "shortcut" }>) {
  const viewport = registry.viewports[entry.viewport ?? "normal"];
  await page.viewport(viewport.width, viewport.height);
  await mount(entry.fixture ?? map.fixture);
  for (const action of entry.open ?? []) await perform(action);
  await expect.element(locate(entry.role, entry.name, entry.within)).toBeVisible();
}

const cases = (map.features as Feature[]).flatMap((feature) =>
  feature.entryPoints.flatMap((entry) =>
    entry.kind === "shortcut"
      ? []
      : [[feature.name, `${entry.kind} ${entry.role} "${entry.name}"`, entry] as const],
  ),
);

describe("feature map entry points", () => {
  it.for(cases)("%s: %s", async ([, , entry], { skip }) => {
    if (entry.platforms && !entry.platforms.includes(platform)) skip();
    await resolve(entry);
  });
});

it("keeps Files scrolling inside the list with many files and transfers", async () => {
  const { width, height } = registry.viewports.narrow;
  await page.viewport(width, height);
  await mount({ scenario: "files", state: "overflow" });
  await page.getByRole("button", { name: "Upload files", exact: true }).click();
  await expect
    .element(page.getByRole("progressbar", { name: "Transfer progress for archive-1.zip" }))
    .toBeVisible();
  const panel = document.querySelector<HTMLElement>(".files-page")!;
  const activity = panel.querySelector<HTMLElement>(".file-activity ul")!;
  const nav = panel.querySelector<HTMLElement>(".file-location")!;
  const footer = panel.querySelector<HTMLElement>(".file-drop-hint")!;
  const list = page.getByRole("region", { name: "Files and transfers" }).element() as HTMLElement;
  expect(activity.children).toHaveLength(1);
  await page.getByRole("button", { name: "Show all transfers" }).click();
  expect(activity.children).toHaveLength(8);
  expect(panel.scrollHeight).toBeLessThanOrEqual(panel.clientHeight + 1);
  expect(activity.scrollHeight).toBeLessThanOrEqual(activity.clientHeight + 1);
  expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);
  const initialPositions = [nav, footer].map((element) => element.getBoundingClientRect().top);
  await page.getByRole("button", { name: "Show more files" }).click();
  expect(list.scrollTop).toBeGreaterThan(0);
  expect(panel.scrollTop).toBe(0);
  expect([nav, footer].map((element) => element.getBoundingClientRect().top)).toEqual(
    initialPositions,
  );
  expect(page.getByRole("button", { name: "Open folder project-120" }).element()).toBeTruthy();
});
