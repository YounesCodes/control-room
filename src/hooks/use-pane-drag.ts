import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { isContextClick } from "../lib/context-menu";

const DRAG_START_PX = 5;
export const TAB_DWELL_MS = 500;

export interface PaneDragHandlers<Drop> {
  start: (source: string) => void;
  dropAt: (source: string, x: number, y: number) => Drop | null;
  heldTab: (drop: Drop | null) => string | null;
  openTab: (tabId: string) => void;
  drop: (source: string, drop: Drop | null) => void;
  cancel: (source: string) => void;
}

export interface PaneDrag<Drop> {
  source: string;
  drop: Drop | null;
}

interface Press {
  pointerId: number;
  source: string;
  x: number;
  y: number;
  moved: boolean;
  tap?: () => void;
}

export function usePaneDrag<Drop>(handlers: PaneDragHandlers<Drop>, arrangementKey: string) {
  const [drag, setDrag] = useState<PaneDrag<Drop> | null>(null);
  const latest = useRef(handlers);
  latest.current = handlers;
  const press = useRef<Press | null>(null);
  const stopListening = useRef<(() => void) | null>(null);
  const held = useRef<{ tabId: string; timer: number } | null>(null);

  const holdTab = useCallback((tabId: string | null) => {
    if (held.current?.tabId === tabId) return;
    if (held.current) window.clearTimeout(held.current.timer);
    held.current = tabId
      ? { tabId, timer: window.setTimeout(() => latest.current.openTab(tabId), TAB_DWELL_MS) }
      : null;
  }, []);

  const end = useCallback(() => {
    const ended = press.current;
    press.current = null;
    stopListening.current?.();
    stopListening.current = null;
    holdTab(null);
    setDrag(null);
    delete document.documentElement.dataset.paneDrag;
    return ended;
  }, [holdTab]);

  const cancel = useCallback(() => {
    const ended = end();
    if (ended?.moved) latest.current.cancel(ended.source);
  }, [end]);

  useEffect(() => cancel, [arrangementKey, cancel]);
  useEffect(() => () => void end(), [end]);

  const grab = useCallback(
    (event: ReactPointerEvent<HTMLElement>, source: string, tap?: () => void) => {
      if (event.button !== 0 || !event.isPrimary || isContextClick(event) || press.current) return;
      press.current = {
        pointerId: event.pointerId,
        source,
        x: event.clientX,
        y: event.clientY,
        moved: false,
        tap,
      };
      const move = (next: PointerEvent) => {
        const current = press.current;
        if (!current || current.pointerId !== next.pointerId) return;
        if (!current.moved) {
          if (Math.hypot(next.clientX - current.x, next.clientY - current.y) < DRAG_START_PX)
            return;
          current.moved = true;
          document.documentElement.dataset.paneDrag = "";
          latest.current.start(source);
        }
        next.preventDefault();
        const drop = latest.current.dropAt(source, next.clientX, next.clientY);
        holdTab(latest.current.heldTab(drop));
        setDrag({ source, drop });
      };
      const release = (next: PointerEvent) => {
        const current = press.current;
        if (!current || current.pointerId !== next.pointerId) return;
        const drop = current.moved
          ? latest.current.dropAt(source, next.clientX, next.clientY)
          : null;
        end();
        if (current.moved) latest.current.drop(source, drop);
        else current.tap?.();
      };
      const abandon = (next: PointerEvent) => {
        if (press.current?.pointerId === next.pointerId) cancel();
      };
      const escape = (next: KeyboardEvent) => {
        if (next.key !== "Escape" || !press.current?.moved) return;
        next.preventDefault();
        next.stopPropagation();
        cancel();
      };
      window.addEventListener("pointermove", move, true);
      window.addEventListener("pointerup", release, true);
      window.addEventListener("pointercancel", abandon, true);
      window.addEventListener("keydown", escape, true);
      window.addEventListener("blur", cancel);
      window.addEventListener("resize", cancel);
      stopListening.current = () => {
        window.removeEventListener("pointermove", move, true);
        window.removeEventListener("pointerup", release, true);
        window.removeEventListener("pointercancel", abandon, true);
        window.removeEventListener("keydown", escape, true);
        window.removeEventListener("blur", cancel);
        window.removeEventListener("resize", cancel);
      };
    },
    [cancel, end, holdTab],
  );

  return { drag, grab };
}
