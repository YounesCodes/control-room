import { flushSync } from "react-dom";

/** Asks visible terminals to take their new size now instead of after resizing settles. */
export const FIT_TERMINALS_EVENT = "control-room:fit-terminals";

let generation = 0;
let animations: Animation[] = [];
let overlays: HTMLElement[] = [];
let restoreWorkspace: (() => void) | null = null;

function setStyles(node: HTMLElement, styles: Record<string, string>): () => void {
  const inline = node.style as unknown as Record<string, string>;
  const previous = Object.fromEntries(Object.keys(styles).map((name) => [name, inline[name]]));
  Object.assign(inline, styles);
  return () => Object.assign(inline, previous);
}

/**
 * Moves the workspace between its normal and full-window box. The content inside takes its
 * final size before the first frame and keeps it, so terminal lines wrap once, at the click,
 * and the moving box only uncovers or covers them.
 */
export function transitionFocusMode(direction: "enter" | "exit", update: () => void) {
  const token = ++generation;
  const root = document.documentElement;
  const workspace = document.querySelector<HTMLElement>(".workspace-shell");
  const before = workspace?.getBoundingClientRect();
  const radiusBefore = workspace ? getComputedStyle(workspace).borderRadius : "";
  animations.forEach((animation) => animation.cancel());
  restoreWorkspace?.();
  restoreWorkspace = null;
  overlays.forEach((overlay) => overlay.remove());
  animations = [];
  overlays = [];
  const supported = typeof HTMLElement.prototype.animate === "function";
  const sidebar =
    direction === "enter" && supported ? document.querySelector<HTMLElement>(".sidebar") : null;
  const bounds = sidebar?.getBoundingClientRect();
  const departing = sidebar?.cloneNode(true) as HTMLElement | undefined;

  flushSync(update);
  delete root.dataset.focusTransition;
  if (!supported || !workspace || !before) return;
  root.dataset.focusTransition = direction;
  const styles = getComputedStyle(root);
  // Computed styles may serialize 180ms as .18s; WAAPI takes milliseconds.
  const duration = /^(\d*\.?\d+)(ms|s)$/.exec(styles.getPropertyValue("--motion-focus").trim());
  const options = {
    duration: duration ? Number(duration[1]) * (duration[2] === "s" ? 1000 : 1) : 180,
    easing: styles.getPropertyValue("--ease").trim() || "ease-out",
    fill: "both" as const,
  };
  const animate = (node: HTMLElement, frames: Keyframe[]) =>
    animations.push(node.animate(frames, options));
  const after = workspace.getBoundingClientRect();
  const radiusAfter = getComputedStyle(workspace).borderRadius;
  window.dispatchEvent(new Event(FIT_TERMINALS_EVENT));
  const restores: (() => void)[] = [];
  const content = workspace.querySelector<HTMLElement>(".workspace-content");
  if (content) {
    const { width, height } = content.getBoundingClientRect();
    restores.push(setStyles(content, { flex: "none", width: `${width}px`, height: `${height}px` }));
    const terminal = content.querySelector(".terminal-workspace-pane-visible .terminal-pane");
    if (terminal) {
      // The box is larger than the content while it shrinks; continue the terminal beneath it.
      const color = getComputedStyle(terminal).backgroundColor;
      restores.push(
        setStyles(content, {
          boxShadow: `0 0 0 100vmax ${color}`,
          clipPath: "inset(0 -100vmax -100vmax 0)",
        }),
      );
    }
  }
  restores.push(setStyles(workspace, { position: "fixed", zIndex: "7", margin: "0" }));
  restoreWorkspace = () => restores.forEach((restore) => restore());
  const frame = (box: DOMRect, borderRadius: string): Keyframe => ({
    borderRadius,
    left: `${box.left}px`,
    top: `${box.top}px`,
    width: `${box.width}px`,
    height: `${box.height}px`,
  });
  animate(workspace, [frame(before, radiusBefore), frame(after, radiusAfter)]);
  if (departing && bounds) {
    departing.inert = true;
    departing.setAttribute("aria-hidden", "true");
    departing.removeAttribute("id");
    departing.querySelectorAll("[id]").forEach((node) => node.removeAttribute("id"));
    Object.assign(departing.style, {
      position: "fixed",
      display: "flex",
      top: bounds.top + "px",
      left: bounds.left + "px",
      width: bounds.width + "px",
      height: bounds.height + "px",
      pointerEvents: "none",
      zIndex: "6",
    });
    departing.classList.add("focus-departing-sidebar");
    document.querySelector(".app-shell")?.append(departing);
    overlays.push(departing);
    animate(departing, [
      { opacity: 1, transform: "translateX(0)" },
      { opacity: 0, transform: "translateX(-12px)" },
    ]);
  } else if (direction === "exit") {
    const arriving = document.querySelector<HTMLElement>(".sidebar");
    if (arriving)
      animate(arriving, [
        { opacity: 0, transform: "translateX(-12px)" },
        { opacity: 1, transform: "translateX(0)" },
      ]);
  }
  const panes = document.querySelector<HTMLElement>(".session-pane-tabs");
  if (panes) animate(panes, [{ opacity: 0 }, { opacity: 1 }]);
  void Promise.allSettled(animations.map((animation) => animation.finished)).then(() => {
    if (generation !== token) return;
    restoreWorkspace?.();
    restoreWorkspace = null;
    animations.forEach((animation) => animation.cancel());
    overlays.forEach((overlay) => overlay.remove());
    overlays = [];
    animations = [];
    delete root.dataset.focusTransition;
  });
}
