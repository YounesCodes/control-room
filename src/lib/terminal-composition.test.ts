// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import { startMissingCompositions } from "./terminal-composition";

function composedInput(textarea: HTMLTextAreaElement, data: string) {
  textarea.dispatchEvent(
    new InputEvent("beforeinput", { data, inputType: "insertFromComposition", isComposing: true }),
  );
  textarea.value += data;
  textarea.dispatchEvent(new CompositionEvent("compositionend", { data }));
}

function recordStarts(textarea: HTMLTextAreaElement) {
  const starts: string[] = [];
  textarea.addEventListener("compositionstart", () => starts.push(textarea.value));
  return starts;
}

describe("startMissingCompositions", () => {
  it("starts a composition at the current text before an unannounced dead key commits", () => {
    const textarea = document.createElement("textarea");
    const starts = recordStarts(textarea);
    startMissingCompositions(textarea);
    textarea.value = "è";

    composedInput(textarea, "é");
    composedInput(textarea, "ê");

    expect(starts).toEqual(["è", "èé"]);
  });

  it("leaves compositions the input method announced alone", () => {
    const textarea = document.createElement("textarea");
    const starts = recordStarts(textarea);
    startMissingCompositions(textarea);

    textarea.dispatchEvent(new CompositionEvent("compositionstart", { data: "" }));
    composedInput(textarea, "é");

    expect(starts).toEqual([""]);
  });

  it("ignores ordinary typed text", () => {
    const textarea = document.createElement("textarea");
    const starts = recordStarts(textarea);
    startMissingCompositions(textarea);

    textarea.dispatchEvent(new InputEvent("beforeinput", { data: "è", inputType: "insertText" }));

    expect(starts).toEqual([]);
  });

  it("stops repairing once disposed", () => {
    const textarea = document.createElement("textarea");
    const starts = recordStarts(textarea);
    startMissingCompositions(textarea)();

    composedInput(textarea, "é");

    expect(starts).toEqual([]);
  });
});
