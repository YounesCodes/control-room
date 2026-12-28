import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { ChevronDown } from "lucide-react";
import { CONNECTION_ICON_GROUPS, ConnectionIcon, connectionIconLabel } from "./ConnectionIcon";

const POPOVER_WIDTH = 328;
const POPOVER_HEIGHT = 372;
const GAP = 6;
const GUTTER = 12;

/** Picks a connection's icon. `null` follows the operating system the host reports. */
export function ConnectionIconPicker({
  value,
  osId,
  osName,
  onChange,
}: {
  value: string | null;
  osId?: string | null;
  osName?: string | null;
  onChange: (icon: string | null) => void;
}) {
  const popoverId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const [placement, setPlacement] = useState<CSSProperties | null>(null);
  const open = placement !== null;
  const current = connectionIconLabel(value) ?? "Automatic";

  function show() {
    const rect = trigger.current?.getBoundingClientRect();
    if (!rect) return;
    const below = window.innerHeight - rect.bottom - GAP - GUTTER;
    const above = rect.top - GAP - GUTTER;
    const flip = below < POPOVER_HEIGHT && above > below;
    const width = Math.min(POPOVER_WIDTH, window.innerWidth - 2 * GUTTER);
    setPlacement({
      left: Math.max(GUTTER, Math.min(rect.left, window.innerWidth - width - GUTTER)),
      width,
      maxHeight: Math.min(POPOVER_HEIGHT, flip ? above : below),
      ...(flip ? { bottom: window.innerHeight - rect.top + GAP } : { top: rect.bottom + GAP }),
    });
  }

  function close(refocus: boolean) {
    setPlacement(null);
    if (refocus) trigger.current?.focus();
  }

  useLayoutEffect(() => {
    if (!open) return;
    const selected = popover.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    selected?.focus({ preventScroll: true });
    selected?.scrollIntoView?.({ block: "nearest" });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      if (!(event.target instanceof Node)) return;
      if (popover.current?.contains(event.target) || trigger.current?.contains(event.target))
        return;
      close(false);
    };
    const dismiss = () => close(false);
    document.addEventListener("mousedown", outside, true);
    window.addEventListener("scroll", outside, true);
    window.addEventListener("resize", dismiss);
    return () => {
      document.removeEventListener("mousedown", outside, true);
      window.removeEventListener("scroll", outside, true);
      window.removeEventListener("resize", dismiss);
    };
  }, [open]);

  function choose(icon: string | null) {
    onChange(icon);
    close(true);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape" || event.key === "Tab") {
      // The dialog around the picker also listens for these keys.
      event.preventDefault();
      event.nativeEvent.stopPropagation();
      close(true);
      return;
    }
    const buttons = [...(popover.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (index < 0) return;
    const box = buttons[index].getBoundingClientRect();
    const center = box.left + box.width / 2;
    const vertical = (direction: 1 | -1) => {
      const rows = buttons
        .map((button) => ({ button, rect: button.getBoundingClientRect() }))
        .filter(({ rect }) => (rect.top - box.top) * direction > 1)
        .sort(
          (a, b) =>
            (a.rect.top - b.rect.top) * direction ||
            Math.abs(a.rect.left + a.rect.width / 2 - center) -
              Math.abs(b.rect.left + b.rect.width / 2 - center),
        );
      return rows[0]?.button;
    };
    const next =
      event.key === "ArrowRight"
        ? buttons[index + 1]
        : event.key === "ArrowLeft"
          ? buttons[index - 1]
          : event.key === "ArrowDown"
            ? vertical(1)
            : event.key === "ArrowUp"
              ? vertical(-1)
              : event.key === "Home"
                ? buttons[0]
                : event.key === "End"
                  ? buttons.at(-1)
                  : null;
    if (next === null) return;
    event.preventDefault();
    next?.focus();
  }

  return (
    <div className="connection-icon-field">
      <span aria-hidden="true">Icon</span>
      <button
        ref={trigger}
        className="connection-icon-button"
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        aria-label={`Icon: ${current}`}
        title={open ? undefined : `Icon: ${current}`}
        onClick={() => (open ? close(false) : show())}
      >
        <ConnectionIcon icon={value} osId={osId} osName={osName} />
        <ChevronDown size={12} aria-hidden="true" />
      </button>
      {open && (
        <div
          ref={popover}
          id={popoverId}
          className="connection-icon-picker scroll-popover"
          role="dialog"
          aria-label="Choose an icon"
          style={placement}
          onKeyDown={onKeyDown}
        >
          <button
            className="connection-icon-automatic"
            type="button"
            aria-pressed={!connectionIconLabel(value)}
            onClick={() => choose(null)}
          >
            <ConnectionIcon icon={null} osId={osId} osName={osName} />
            <span>
              <strong>Automatic</strong>
              <small>Follows the detected operating system</small>
            </span>
          </button>
          {CONNECTION_ICON_GROUPS.map((group) => (
            <div
              className="connection-icon-group"
              role="group"
              aria-label={group.label}
              key={group.label}
            >
              <strong aria-hidden="true">{group.label}</strong>
              <div className="connection-icon-grid">
                {group.icons.map(({ id, label }) => (
                  <button
                    className="connection-icon-option"
                    type="button"
                    aria-pressed={value === id}
                    aria-label={label}
                    title={label}
                    key={id}
                    onClick={() => choose(id)}
                  >
                    <ConnectionIcon icon={id} />
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
