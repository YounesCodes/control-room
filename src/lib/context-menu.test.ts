// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  contextMenuAnchor,
  isContextClick,
  keepsNativeContextMenu,
  placeContextMenu,
  pointAnchor,
} from "./context-menu";

const viewport = { width: 1000, height: 600 };
const menu = { width: 200, height: 300 };
const at = (clientX: number, clientY: number) =>
  pointAnchor({ button: 2, ctrlKey: false, clientX, clientY });

describe("placeContextMenu", () => {
  it("opens down and right from the pointer", () => {
    expect(placeContextMenu(at(100, 50), menu, viewport)).toMatchObject({ left: 100, top: 50 });
  });

  it("flips at the right and bottom edges", () => {
    expect(placeContextMenu(at(950, 550), menu, viewport)).toMatchObject({ left: 750, top: 250 });
  });

  it("stays inside a window smaller than the menu", () => {
    expect(placeContextMenu(at(140, 100), menu, { width: 180, height: 200 })).toEqual({
      left: 8,
      top: 8,
      maxHeight: 184,
    });
  });

  it("hangs below a button, aligned to its right edge, and flips above it", () => {
    const button = { left: 300, right: 326, width: 26, align: "end", keyboard: false } as const;
    expect(placeContextMenu({ ...button, top: 100, bottom: 126 }, menu, viewport)).toMatchObject({
      left: 126,
      top: 130,
    });
    expect(placeContextMenu({ ...button, top: 560, bottom: 586 }, menu, viewport)).toMatchObject({
      left: 126,
      top: 256,
    });
  });
});

describe("contextMenuAnchor", () => {
  const element = document.createElement("button");
  const event = { button: 0, ctrlKey: false, clientX: 40, clientY: 60 };

  it("uses the pointer for right-click and for Ctrl+click on macOS", () => {
    expect(contextMenuAnchor({ ...event, button: 2 }, element)).toEqual(pointAnchor(event));
    expect(contextMenuAnchor({ ...event, ctrlKey: true }, element)).toEqual(pointAnchor(event));
  });

  it("uses the focused element for the keyboard", () => {
    expect(contextMenuAnchor(event, element)).toMatchObject({ left: 0, top: 0, keyboard: true });
  });
});

describe("isContextClick", () => {
  afterEach(() => vi.restoreAllMocks());

  it("counts Ctrl+click only on macOS", () => {
    const platform = vi.spyOn(navigator, "platform", "get");
    for (const [name, ctrlClick] of [
      ["MacIntel", true],
      ["Win32", false],
      ["Linux x86_64", false],
    ] as const) {
      platform.mockReturnValue(name);
      expect(isContextClick({ button: 2, ctrlKey: false })).toBe(true);
      expect(isContextClick({ button: 0, ctrlKey: true })).toBe(ctrlClick);
      expect(isContextClick({ button: 0, ctrlKey: false })).toBe(false);
    }
  });
});

describe("keepsNativeContextMenu", () => {
  const within = (html: string, selector: string) => {
    document.body.innerHTML = html;
    return document.querySelector(selector);
  };

  it("keeps the editing menu in text fields", () => {
    for (const html of [
      "<input class='x'>",
      "<input class='x' type='search'>",
      "<textarea class='x'></textarea>",
      "<div contenteditable='true'><p class='x'></p></div>",
    ])
      expect(keepsNativeContextMenu(within(html, ".x"))).toBe(true);
  });

  it("replaces the menu everywhere else", () => {
    for (const html of [
      "<div class='x'></div>",
      "<button class='x'></button>",
      "<input class='x' type='checkbox'>",
      "<div contenteditable='false' class='x'></div>",
    ])
      expect(keepsNativeContextMenu(within(html, ".x"))).toBe(false);
    expect(keepsNativeContextMenu(null)).toBe(false);
  });
});
