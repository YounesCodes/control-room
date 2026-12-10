// WebKitGTK with the ibus GTK input module commits dead keys as composed input without a
// compositionstart event, which makes xterm.js send the composed text twice.
export function startMissingCompositions(textarea: HTMLTextAreaElement) {
  let composing = false;
  const started = () => {
    composing = true;
  };
  const ended = () => {
    composing = false;
  };
  const beforeInput = (event: Event) => {
    if (composing || (event as InputEvent).inputType !== "insertFromComposition") return;
    textarea.dispatchEvent(new CompositionEvent("compositionstart", { data: "" }));
  };
  textarea.addEventListener("compositionstart", started);
  textarea.addEventListener("compositionend", ended);
  textarea.addEventListener("beforeinput", beforeInput);
  return () => {
    textarea.removeEventListener("compositionstart", started);
    textarea.removeEventListener("compositionend", ended);
    textarea.removeEventListener("beforeinput", beforeInput);
  };
}
