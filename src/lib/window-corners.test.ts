// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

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

import { CORNERS_CHANGED, useRoundedWindowCorners } from "./window-corners";

const corners = () => document.documentElement.dataset.windowCorners;
const notify = (payload: boolean) => tauri.listeners.get(CORNERS_CHANGED)?.({ payload });

beforeEach(() => {
  tauri.invoke.mockReset();
  tauri.listeners.clear();
});
afterEach(() => delete document.documentElement.dataset.windowCorners);

it("follows the native frame state on Linux and clears on unmount", async () => {
  tauri.invoke.mockResolvedValue(true);
  const { unmount } = renderHook(() => useRoundedWindowCorners());
  await waitFor(() => expect(corners()).toBe("rounded"));
  expect(tauri.invoke).toHaveBeenCalledWith("window_corners_rounded");

  notify(false);
  expect(corners()).toBeUndefined();
  notify(true);
  expect(corners()).toBe("rounded");

  unmount();
  expect(corners()).toBeUndefined();
  expect(tauri.listeners.size).toBe(0);
});

it("starts square when the native frame cannot be rounded", async () => {
  tauri.invoke.mockResolvedValue(false);
  renderHook(() => useRoundedWindowCorners());
  await waitFor(() => expect(tauri.invoke).toHaveBeenCalled());
  expect(corners()).toBeUndefined();
});

it("keeps a change that arrives before the initial state", async () => {
  let resolve: (rounded: boolean) => void = () => {};
  tauri.invoke.mockReturnValue(new Promise((done) => (resolve = done)));
  renderHook(() => useRoundedWindowCorners());
  await waitFor(() => expect(tauri.invoke).toHaveBeenCalled());
  notify(false);
  resolve(true);
  await Promise.resolve();
  await Promise.resolve();
  expect(corners()).toBeUndefined();
});

it("keeps the native frame where the corners command does not exist", async () => {
  tauri.invoke.mockRejectedValue(new Error("Command window_corners_rounded not found"));
  renderHook(() => useRoundedWindowCorners());
  await waitFor(() => expect(tauri.invoke).toHaveBeenCalled());
  await Promise.resolve();
  expect(corners()).toBeUndefined();
});
