// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAppUpdater } from "./use-app-updater";
import {
  FAILED_CHECK_RETRY_MS,
  FIRST_CHECK_DELAY_MS,
  FOREGROUND_REFRESH_AFTER_MS,
  PERIODIC_CHECK_INTERVAL_MS,
  SCHEDULER_TICK_INTERVAL_MS,
} from "../lib/app-update";
import { api } from "../lib/api";
import type { AppUpdateInfo } from "../types";

vi.mock("@tauri-apps/api/core", () => ({
  Channel: class {
    onmessage = null;
  },
}));

vi.mock("../lib/api", () => ({
  api: {
    checkForUpdate: vi.fn(async () => null),
    currentAppVersion: vi.fn(async () => "0.7.0"),
    pendingUpdateNotice: vi.fn(async () => null),
    dismissUpdateNotice: vi.fn(async () => undefined),
    downloadUpdate: vi.fn(async () => undefined),
    installUpdate: vi.fn(async () => undefined),
  },
}));

const checkForUpdate = vi.mocked(api.checkForUpdate);

// jsdom defines visibilityState as a prototype getter.
function setVisibilityState(value: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", { value, configurable: true });
}

function restoreVisibilityState() {
  delete (document as unknown as { visibilityState?: DocumentVisibilityState }).visibilityState;
}

const info: AppUpdateInfo = {
  currentVersion: "0.7.0",
  version: "0.7.1",
  notes: "- A thing",
  publishedAt: "2026-09-06T12:00:00Z",
};

beforeEach(() => {
  vi.useFakeTimers();
  checkForUpdate.mockClear();
  checkForUpdate.mockImplementation(async () => null);
});

afterEach(() => {
  restoreVisibilityState();
  cleanup();
  vi.useRealTimers();
});

describe("automatic update scheduler", () => {
  it("refuses duplicate downloads and checks while a download is in flight", async () => {
    checkForUpdate.mockResolvedValue(info);
    let finish!: () => void;
    vi.mocked(api.downloadUpdate).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const { result } = renderHook(() => useAppUpdater(false));
    await act(async () => {
      await result.current.checkNow();
    });
    let download!: Promise<void>;
    await act(async () => {
      download = result.current.download();
      await result.current.download();
      expect(await result.current.checkNow()).toMatchObject({ outcome: "failed" });
    });
    expect(api.downloadUpdate).toHaveBeenCalledTimes(1);
    expect(checkForUpdate).toHaveBeenCalledTimes(1);
    await act(async () => {
      finish();
      await download;
    });
    expect(result.current.state.status).toBe("downloaded");
  });

  it("runs its first check after the startup delay", async () => {
    renderHook(() => useAppUpdater(true));
    expect(checkForUpdate).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS);
    });
    expect(checkForUpdate).toHaveBeenCalledTimes(1);
  });

  it("rechecks about once an hour while the app stays open", async () => {
    renderHook(() => useAppUpdater(true));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS);
    });
    expect(checkForUpdate).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(PERIODIC_CHECK_INTERVAL_MS - SCHEDULER_TICK_INTERVAL_MS);
    });
    expect(checkForUpdate).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2 * SCHEDULER_TICK_INTERVAL_MS);
    });
    expect(checkForUpdate).toHaveBeenCalledTimes(2);
  });

  it("retries a failed check within minutes instead of waiting an hour", async () => {
    checkForUpdate.mockRejectedValueOnce(new Error("offline"));
    const { result } = renderHook(() => useAppUpdater(true));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS);
    });
    expect(checkForUpdate).toHaveBeenCalledTimes(1);

    checkForUpdate.mockImplementation(async () => info);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(FAILED_CHECK_RETRY_MS + SCHEDULER_TICK_INTERVAL_MS);
    });
    expect(checkForUpdate).toHaveBeenCalledTimes(2);
    expect(result.current.state.status).toBe("available");
  });

  it("does not recheck while an update is already available", async () => {
    checkForUpdate.mockImplementation(async () => info);
    renderHook(() => useAppUpdater(true));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS);
    });
    expect(checkForUpdate).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(PERIODIC_CHECK_INTERVAL_MS + SCHEDULER_TICK_INTERVAL_MS);
    });
    expect(checkForUpdate).toHaveBeenCalledTimes(1);
  });

  it("runs nothing automatically while the preference is off", async () => {
    const { result } = renderHook(() => useAppUpdater(false));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PERIODIC_CHECK_INTERVAL_MS + FIRST_CHECK_DELAY_MS);
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(checkForUpdate).not.toHaveBeenCalled();

    let outcome: Awaited<ReturnType<typeof result.current.checkNow>> | undefined;
    await act(async () => {
      outcome = await result.current.checkNow();
    });
    expect(outcome).toEqual({ outcome: "current" });
    expect(checkForUpdate).toHaveBeenCalledTimes(1);
  });

  it("wakes up promptly when the preference is turned back on", async () => {
    const { rerender } = renderHook(({ enabled }) => useAppUpdater(enabled), {
      initialProps: { enabled: false },
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS);
    });
    expect(checkForUpdate).not.toHaveBeenCalled();

    rerender({ enabled: true });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SCHEDULER_TICK_INTERVAL_MS);
    });
    expect(checkForUpdate).toHaveBeenCalledTimes(1);
  });

  it("does not refresh on focus while the last check is fresh", async () => {
    renderHook(() => useAppUpdater(true));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS);
    });
    expect(checkForUpdate).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(FOREGROUND_REFRESH_AFTER_MS - 1);
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(checkForUpdate).toHaveBeenCalledTimes(1);
  });

  it("does not refresh on the visibilitychange that hides the document", async () => {
    renderHook(() => useAppUpdater(true));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS);
    });
    expect(checkForUpdate).toHaveBeenCalledTimes(1);

    setVisibilityState("hidden");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(FOREGROUND_REFRESH_AFTER_MS);
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(checkForUpdate).toHaveBeenCalledTimes(1);
  });

  it("refreshes on the visibilitychange that makes the document visible", async () => {
    renderHook(() => useAppUpdater(true));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS);
    });
    expect(checkForUpdate).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(FOREGROUND_REFRESH_AFTER_MS);
    });
    setVisibilityState("visible");
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(checkForUpdate).toHaveBeenCalledTimes(2);
  });

  it("refreshes on focus once the last check is stale", async () => {
    renderHook(() => useAppUpdater(true));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS);
    });
    expect(checkForUpdate).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(FOREGROUND_REFRESH_AFTER_MS);
      window.dispatchEvent(new Event("focus"));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(checkForUpdate).toHaveBeenCalledTimes(2);
  });

  it("collapses focus and a scheduler tick into at most one request", async () => {
    renderHook(() => useAppUpdater(true));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS);
    });
    expect(checkForUpdate).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(PERIODIC_CHECK_INTERVAL_MS + SCHEDULER_TICK_INTERVAL_MS);
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(checkForUpdate).toHaveBeenCalledTimes(2);
  });
});
