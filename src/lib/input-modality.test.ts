// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { trackInputModality } from "./input-modality";

let stop = () => {};
afterEach(() => {
  stop();
  document.body.replaceChildren();
});

const press = (target: EventTarget, key: string, options: KeyboardEventInit = {}) =>
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, ...options }));
const input = () => document.documentElement.dataset.input;

it("shows focus rings after keyboard navigation and hides them on the next click", () => {
  document.body.innerHTML = "<button>Reload</button>";
  const button = document.querySelector("button")!;
  stop = trackInputModality();
  expect(input()).toBe("pointer");
  press(button, "Enter");
  press(button, "Tab", { altKey: true });
  expect(input()).toBe("pointer");
  press(button, "Tab");
  expect(input()).toBeUndefined();
  button.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  expect(input()).toBe("pointer");
  press(button, "ArrowDown");
  expect(input()).toBeUndefined();
});

it("ignores keys typed into a terminal or used to edit text", () => {
  document.body.innerHTML = '<div class="xterm"><textarea></textarea></div><input id="name" />';
  stop = trackInputModality();
  press(document.querySelector("textarea")!, "Tab");
  press(document.querySelector("textarea")!, "ArrowUp");
  press(document.querySelector("#name")!, "ArrowLeft");
  expect(input()).toBe("pointer");
  press(document.querySelector("#name")!, "Tab");
  expect(input()).toBeUndefined();
});
