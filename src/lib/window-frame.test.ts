// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { WindowFrame } from "../generated/ipc";

const tauri = vi.hoisted(() => ({
  invoke: vi.fn(),
  listeners: new Map<string, (event: { payload: unknown }) => void>(),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: tauri.invoke, Channel: class {} }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (name: string, handler: (event: { payload: unknown }) => void) => {
    tauri.listeners.set(name, handler);
    return () => tauri.listeners.delete(name);
  }),
}));

import { FRAME_CHANGED, useWindowFrame } from "./window-frame";

const frame = () => document.documentElement.dataset.windowFrame;
const notify = (payload: WindowFrame) => tauri.listeners.get(FRAME_CHANGED)?.({ payload });

beforeEach(() => {
  tauri.invoke.mockReset();
  tauri.listeners.clear();
});
afterEach(() => delete document.documentElement.dataset.windowFrame);

it("follows the native frame state and clears on unmount", async () => {
  tauri.invoke.mockResolvedValue("floating");
  const { unmount } = renderHook(() => useWindowFrame());
  await waitFor(() => expect(frame()).toBe("floating"));
  expect(tauri.invoke).toHaveBeenCalledWith("window_frame");

  for (const next of ["filled", "square", "floating"] as const) {
    notify(next);
    expect(frame()).toBe(next);
  }

  unmount();
  expect(frame()).toBeUndefined();
  expect(tauri.listeners.size).toBe(0);
});

it("keeps a change that arrives before the initial state", async () => {
  let resolve: (frame: WindowFrame) => void = () => {};
  tauri.invoke.mockReturnValue(new Promise((done) => (resolve = done)));
  renderHook(() => useWindowFrame());
  await waitFor(() => expect(tauri.invoke).toHaveBeenCalled());
  notify("filled");
  resolve("floating");
  await Promise.resolve();
  await Promise.resolve();
  expect(frame()).toBe("filled");
});

it("draws no frame when the native state is unavailable", async () => {
  tauri.invoke.mockRejectedValue(new Error("The window frame state is unavailable."));
  renderHook(() => useWindowFrame());
  await waitFor(() => expect(tauri.invoke).toHaveBeenCalled());
  await Promise.resolve();
  expect(frame()).toBeUndefined();
});
