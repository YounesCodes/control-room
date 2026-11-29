import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { placeContextMenu, type ContextMenuAnchor } from "../lib/context-menu";

export interface ContextMenuItem {
  label: string;
  icon?: ReactNode;
  hint?: string;
  disabled?: boolean;
  danger?: boolean;
  onSelect: () => void;
}

export interface ContextMenuContent {
  label: string;
  sections: ContextMenuItem[][];
}

interface ContextMenuProps {
  content: ContextMenuContent;
  anchor: ContextMenuAnchor;
  trigger?: Element | null;
  closing: boolean;
  onClose: () => void;
}

export function ContextMenu({ content, anchor, trigger, closing, onClose }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<Element | null>(null);
  const shownRef = useRef(content);
  if (!closing) shownRef.current = content;
  const { label, sections } = shownRef.current;
  const [keyboardNav, setKeyboardNav] = useState(anchor.keyboard);
  const [position, setPosition] = useState<ReturnType<typeof placeContextMenu> | null>(null);

  const enabledItems = () => [
    ...(menuRef.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]:not(:disabled)") ??
      []),
  ];

  function close() {
    const previous = returnFocusRef.current;
    if (previous instanceof HTMLElement && previous.isConnected)
      previous.focus({ preventScroll: true });
    onClose();
  }
  const closeRef = useRef(close);
  closeRef.current = close;

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    setPosition(
      placeContextMenu(
        anchor,
        { width: menu.offsetWidth, height: menu.offsetHeight },
        { width: window.innerWidth, height: window.innerHeight },
      ),
    );
    returnFocusRef.current = document.activeElement;
    setKeyboardNav(anchor.keyboard);
    const first = anchor.keyboard ? enabledItems()[0] : undefined;
    (first ?? menu).focus({ preventScroll: true });
  }, [anchor]);

  useEffect(() => {
    if (closing) return;
    const dismiss = () => closeRef.current();
    const pointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (
        target instanceof Node &&
        (menuRef.current?.contains(target) || trigger?.contains(target))
      )
        return;
      dismiss();
    };
    document.addEventListener("pointerdown", pointerDown, true);
    window.addEventListener("resize", dismiss);
    window.addEventListener("blur", dismiss);
    return () => {
      document.removeEventListener("pointerdown", pointerDown, true);
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("blur", dismiss);
    };
  }, [closing, trigger]);

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    event.stopPropagation();
    if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      close();
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const targets = enabledItems();
    if (!targets.length) return;
    const current = targets.findIndex((target) => target === document.activeElement);
    const last = targets.length - 1;
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? last
          : event.key === "ArrowDown"
            ? (current + 1) % targets.length
            : current <= 0
              ? last
              : current - 1;
    setKeyboardNav(true);
    targets[next].focus();
  }

  return createPortal(
    <div
      ref={menuRef}
      className="context-menu"
      role="menu"
      aria-label={closing ? undefined : label}
      aria-hidden={closing || undefined}
      inert={closing || undefined}
      data-closing={closing || undefined}
      data-app-popover=""
      data-keyboard-nav={keyboardNav || undefined}
      tabIndex={-1}
      style={position ?? { left: 0, top: 0 }}
      onKeyDown={onKeyDown}
      onMouseDown={(event) => event.preventDefault()}
      onContextMenu={(event) => event.preventDefault()}
    >
      {sections
        .filter((section) => section.length > 0)
        .map((section, index) => (
          <Fragment key={section[0].label}>
            {index > 0 && <div className="context-menu-separator" role="separator" />}
            {section.map((item) => (
              <button
                key={item.label}
                className={item.danger ? "danger-text" : undefined}
                type="button"
                role="menuitem"
                tabIndex={-1}
                disabled={item.disabled}
                onMouseEnter={(event) => {
                  setKeyboardNav(false);
                  event.currentTarget.focus({ preventScroll: true });
                }}
                onMouseLeave={() => menuRef.current?.focus({ preventScroll: true })}
                onClick={() => {
                  close();
                  item.onSelect();
                }}
              >
                <span className="context-menu-icon" aria-hidden="true">
                  {item.icon}
                </span>
                <span className="context-menu-label">{item.label}</span>
                {item.hint && (
                  <span className="context-menu-hint" aria-hidden="true">
                    {item.hint}
                  </span>
                )}
              </button>
            ))}
          </Fragment>
        ))}
    </div>,
    document.body,
  );
}
