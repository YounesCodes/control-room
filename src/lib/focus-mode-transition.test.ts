// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { transitionFocusMode } from "./focus-mode-transition";
import { FIT_TERMINALS_EVENT } from "./terminal-flow";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, "startViewTransition");
  document.body.replaceChildren();
  delete document.documentElement.dataset.focusTransition;
  document.documentElement.style.removeProperty("--motion-focus");
});

it.each([
  ["180ms", 180],
  [".18s", 180],
  ["0s", 0],
  ["invalid", 180],
])("reads CSS duration %s as %i milliseconds", async (css, expected) => {
  document.body.innerHTML = '<main class="workspace-shell"></main>';
  document.documentElement.style.setProperty("--motion-focus", String(css));
  const animate = vi.fn(() => ({ finished: Promise.resolve(), cancel: vi.fn() }));
  Object.defineProperty(HTMLElement.prototype, "animate", { configurable: true, value: animate });
  try {
    transitionFocusMode("enter", () => undefined);
    expect(animate).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ duration: expected }),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
  } finally {
    Reflect.deleteProperty(HTMLElement.prototype, "animate");
  }
});

it("fits terminals once at the final size and holds the content there while the box moves", async () => {
  document.body.innerHTML =
    '<main class="workspace-shell"><div class="workspace-content"></div></main>';
  const content = document.querySelector<HTMLElement>(".workspace-content")!;
  let entered = false;
  vi.spyOn(content, "getBoundingClientRect").mockImplementation(
    () => ({ width: entered ? 1440 : 1187, height: entered ? 855 : 800 }) as DOMRect,
  );
  const fits: string[] = [];
  const fit = () => fits.push(content.style.width);
  window.addEventListener(FIT_TERMINALS_EVENT, fit);
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => (finish = resolve));
  const animate = vi.fn(() => ({ finished, cancel: vi.fn() }));
  Object.defineProperty(HTMLElement.prototype, "animate", { configurable: true, value: animate });
  try {
    transitionFocusMode("enter", () => {
      entered = true;
    });
    expect(fits).toEqual([""]);
    expect(content.style.width).toBe("1440px");
    expect(content.style.height).toBe("855px");
    finish();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(content.style.width).toBe("");
    expect(document.querySelector<HTMLElement>(".workspace-shell")!.style.position).toBe("");
    expect(fits).toHaveLength(1);
  } finally {
    window.removeEventListener(FIT_TERMINALS_EVENT, fit);
    Reflect.deleteProperty(HTMLElement.prototype, "animate");
  }
});

it("updates controls synchronously without capturing frames", () => {
  const start = vi.fn();
  Object.defineProperty(document, "startViewTransition", { configurable: true, value: start });
  const update = vi.fn();
  transitionFocusMode("exit", update);
  expect(update).toHaveBeenCalledOnce();
  expect(start).not.toHaveBeenCalled();
});

it("cancels superseded live motion without delaying the next state or leaving overlays", async () => {
  document.body.innerHTML =
    '<div class="app-shell"><aside class="sidebar"></aside><main class="workspace-shell"></main></div>';
  const motions: { cancel: ReturnType<typeof vi.fn>; finish: () => void }[] = [];
  const animate = vi.fn(() => {
    let finish!: () => void;
    const finished = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const motion = { cancel: vi.fn(() => finish()), finish, finished };
    motions.push(motion);
    return motion;
  });
  vi.stubGlobal("HTMLElement", HTMLElement);
  Object.defineProperty(HTMLElement.prototype, "animate", { configurable: true, value: animate });
  try {
    const enter = vi.fn();
    const exit = vi.fn();
    transitionFocusMode("enter", enter);
    const old = motions.slice();
    expect(document.querySelector(".focus-departing-sidebar")).toHaveProperty("inert", true);
    transitionFocusMode("exit", exit);
    expect(enter).toHaveBeenCalledOnce();
    expect(exit).toHaveBeenCalledOnce();
    expect(old.every((motion) => motion.cancel.mock.calls.length === 1)).toBe(true);
    expect(document.querySelector(".focus-departing-sidebar")).toBeNull();
    motions.forEach((motion) => motion.finish());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.documentElement.dataset.focusTransition).toBeUndefined();
  } finally {
    Reflect.deleteProperty(HTMLElement.prototype, "animate");
  }
});
