import { listen } from "@tauri-apps/api/event";
import { useEffect } from "react";
import type { WindowFrame } from "../generated/ipc";
import { api } from "./api";

export const FRAME_CHANGED = "window-frame-changed";

export function useWindowFrame() {
  useEffect(() => {
    const root = document.documentElement;
    let disposed = false;
    let notified = false;
    let unlisten: (() => void) | undefined;
    const apply = (frame: WindowFrame) => {
      if (!disposed) root.dataset.windowFrame = frame;
    };
    const start = async () => {
      const stop = await listen<WindowFrame>(FRAME_CHANGED, ({ payload }) => {
        notified = true;
        apply(payload);
      });
      if (disposed) return stop();
      unlisten = stop;
      const frame = await api.windowFrame();
      if (!notified && frame) apply(frame);
    };
    void start().catch(() => {});
    return () => {
      disposed = true;
      delete root.dataset.windowFrame;
      unlisten?.();
    };
  }, []);
}
