import { listen } from "@tauri-apps/api/event";
import { useEffect } from "react";
import { api } from "./api";

export const CORNERS_CHANGED = "window-corners-changed";

export function useRoundedWindowCorners() {
  useEffect(() => {
    const root = document.documentElement;
    let disposed = false;
    let notified = false;
    let unlisten: (() => void) | undefined;
    const apply = (rounded: boolean) => {
      if (!disposed && rounded) root.dataset.windowCorners = "rounded";
      else delete root.dataset.windowCorners;
    };
    const start = async () => {
      const stop = await listen<boolean>(CORNERS_CHANGED, ({ payload }) => {
        notified = true;
        apply(payload);
      });
      if (disposed) return stop();
      unlisten = stop;
      const rounded = await api.windowCornersRounded();
      if (!notified) apply(rounded === true);
    };
    void start().catch(() => {});
    return () => {
      disposed = true;
      delete root.dataset.windowCorners;
      unlisten?.();
    };
  }, []);
}
