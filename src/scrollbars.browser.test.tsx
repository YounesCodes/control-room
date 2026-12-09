import { afterEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import "./styles.css";

let fixture: HTMLDivElement;
let terminal: Terminal | undefined;
let motionOverride: HTMLStyleElement | undefined;

afterEach(() => {
  terminal?.dispose();
  terminal = undefined;
  fixture.remove();
  motionOverride?.remove();
  motionOverride = undefined;
});

const pixel = (section: HTMLElement) => {
  const context = document.createElement("canvas").getContext("2d")!;
  context.fillStyle = getComputedStyle(section, "::-webkit-scrollbar-thumb").backgroundColor;
  context.fillRect(0, 0, 1, 1);
  return context.getImageData(0, 0, 1, 1).data;
};
const hidden = (section: HTMLElement) => expect.poll(() => pixel(section)[3]).toBe(0);

const stretchTransitions = () => {
  motionOverride = document.createElement("style");
  motionOverride.textContent = "*, *::before, *::after { transition-duration: 10s !important; }";
  document.head.append(motionOverride);
};

const stopTransitions = () => {
  for (const animation of document.getAnimations()) animation.cancel();
  motionOverride?.remove();
  motionOverride = undefined;
};

it("reveals only the hovered scroll section without changing its layout or scroll position", async () => {
  fixture = document.createElement("div");
  fixture.style.cssText = "position:fixed;inset:20px;display:flex;gap:20px;align-items:start";
  document.body.append(fixture);
  const sections = Array.from({ length: 2 }, () => {
    const section = document.createElement("div");
    section.style.cssText = "width:160px;height:100px;overflow:auto;flex:none";
    const content = document.createElement("div");
    content.style.cssText = "width:400px;height:400px";
    section.append(content);
    fixture.append(section);
    section.scrollTop = 30;
    return section;
  });
  const widths = sections.map((section) => section.clientWidth);

  await userEvent.unhover(sections[0]);
  for (const section of sections) {
    await hidden(section);
  }
  for (const section of sections) {
    await userEvent.hover(section);
    await expect.poll(() => pixel(section)[3]).toBe(255);
    expect([74, 106]).toContain(pixel(section)[0]);
    for (const other of sections) {
      if (other !== section) await hidden(other);
    }
    expect(sections.map((item) => item.clientWidth)).toEqual(widths);
    expect(section.scrollTop).toBe(30);
  }
  await userEvent.unhover(sections[1]);
  for (const section of sections) {
    await hidden(section);
  }
});
