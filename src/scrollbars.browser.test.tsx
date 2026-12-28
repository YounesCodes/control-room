import { afterEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import "./styles.css";

let fixture: HTMLDivElement;

afterEach(() => {
  fixture.remove();
});

const pixel = (section: HTMLElement) => {
  const context = document.createElement("canvas").getContext("2d")!;
  context.fillStyle = getComputedStyle(section, "::-webkit-scrollbar-thumb").backgroundColor;
  context.fillRect(0, 0, 1, 1);
  return context.getImageData(0, 0, 1, 1).data;
};
const hidden = (section: HTMLElement) => expect.poll(() => pixel(section)[3]).toBe(0);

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
    expect([67, 102]).toContain(pixel(section)[0]);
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

it("keeps popover padding equal and the scrollbar clear of rounded corners", () => {
  fixture = document.createElement("div");
  document.body.append(fixture);
  for (const height of [40, 400]) {
    const popover = document.createElement("div");
    popover.className = "scroll-popover";
    popover.style.cssText =
      "position:fixed;box-sizing:border-box;width:200px;max-height:120px;overflow-y:auto;border-radius:var(--radius-lg)";
    const content = document.createElement("div");
    content.style.height = `${height}px`;
    popover.append(content);
    fixture.append(popover);
    const outer = popover.getBoundingClientRect();
    const inner = content.getBoundingClientRect();
    expect(outer.right - inner.right).toBe(inner.left - outer.left);
    expect(getComputedStyle(popover, "::-webkit-scrollbar-track").marginTop).toBe(
      getComputedStyle(popover).borderTopRightRadius,
    );
  }
});
