const NAVIGATION_KEYS = new Set([
  "Tab",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageUp",
  "PageDown",
]);

/**
 * Shows focus rings only while the user moves around with the keyboard. Browsers also ring a
 * button that an opening dialog focuses, because the last input was typing in a terminal.
 */
export function trackInputModality(root: HTMLElement = document.documentElement): () => void {
  const pointer = () => {
    root.dataset.input = "pointer";
  };
  const keyboard = (event: KeyboardEvent) => {
    if (!NAVIGATION_KEYS.has(event.key) || event.ctrlKey || event.metaKey || event.altKey) return;
    // These keys belong to the shell or to the text being edited, not to moving around the app.
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest(".xterm")) return;
    if (event.key !== "Tab" && target?.matches("textarea, input:not([type=radio], [type=range])"))
      return;
    delete root.dataset.input;
  };
  pointer();
  window.addEventListener("pointerdown", pointer, true);
  window.addEventListener("keydown", keyboard, true);
  return () => {
    window.removeEventListener("pointerdown", pointer, true);
    window.removeEventListener("keydown", keyboard, true);
    delete root.dataset.input;
  };
}
