import { MenuKeyHints } from "./MenuKeyHints";
import { MoreHorizontal } from "lucide-react";
import { useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";

export interface TerminalTargetOption {
  id: string;
  label: string;
  detail?: string;
  icon: ReactNode;
  onSelect: () => void;
  menu?: { label: string; open: (event: MouseEvent<HTMLElement>) => void };
}

export interface TerminalTargetGroup {
  label: string;
  options: TerminalTargetOption[];
}

interface TerminalTargetMenuProps {
  label: string;
  groups: TerminalTargetGroup[];
  children?: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
  className?: string;
  style?: React.CSSProperties;
  closing?: boolean;
}

export function TerminalTargetMenu({
  label,
  groups,
  children,
  footer,
  onClose,
  className,
  style,
  closing,
}: TerminalTargetMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const populated = groups.filter((group) => group.options.length > 0);
  let rowCounter = -1;
  const sections = populated.map((group) => ({
    label: group.label,
    options: group.options.map((option) => ({ option, index: ++rowCounter })),
  }));
  const [activeIndex, setActiveIndex] = useState(0);
  const [keyboardNav, setKeyboardNav] = useState(false);

  useLayoutEffect(() => {
    if (closing) return;
    setActiveIndex(0);
    setKeyboardNav(false);
    menuRef.current?.querySelector<HTMLButtonElement>("[data-terminal-target]")?.focus();
  }, [closing]);

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      onCloseRef.current();
      return;
    }
    if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;

    const targets = [
      ...(menuRef.current?.querySelectorAll<HTMLButtonElement>("[data-terminal-target]") ?? []),
    ];
    if (!targets.length) return;
    event.preventDefault();
    const step = event.key === "ArrowDown" ? 1 : -1;
    const next = (activeIndex + step + targets.length) % targets.length;
    targets[next].focus();
    setActiveIndex(next);
    setKeyboardNav(true);
  }

  return (
    <div
      ref={menuRef}
      className={`terminal-target-menu ${className ?? ""}`.trim()}
      style={style}
      role="dialog"
      aria-label={closing ? undefined : label}
      aria-hidden={closing || undefined}
      inert={closing || undefined}
      data-closing={closing || undefined}
      data-app-popover=""
      data-keyboard-nav={keyboardNav || undefined}
      onKeyDown={onKeyDown}
    >
      <div className="menu-scroll scroll-popover">
        {children}
        {sections.map((section) => (
          <div className="terminal-target-group" key={section.label}>
            <strong>{section.label}</strong>
            {section.options.map(({ option, index }) => {
              const target = (
                <button
                  type="button"
                  key={option.id}
                  data-terminal-target
                  data-active={index === activeIndex ? "true" : undefined}
                  onFocus={() => setActiveIndex(index)}
                  onMouseEnter={(event) => {
                    setActiveIndex(index);
                    setKeyboardNav(false);
                    event.currentTarget.focus({ preventScroll: true });
                  }}
                  onClick={option.onSelect}
                  aria-label={`${section.label}: ${option.label}`}
                >
                  <span className="terminal-target-icon">{option.icon}</span>
                  <span className="terminal-target-text">
                    <span>{option.label}</span>
                    {option.detail && <small>{option.detail}</small>}
                  </span>
                </button>
              );
              return option.menu ? (
                <div
                  className="terminal-target-row"
                  key={option.id}
                  onContextMenu={option.menu.open}
                >
                  {target}
                  <button
                    type="button"
                    className="icon-button terminal-target-more"
                    aria-label={option.menu.label}
                    aria-haspopup="menu"
                    title="More actions"
                    onClick={option.menu.open}
                  >
                    <MoreHorizontal size={16} />
                  </button>
                </div>
              ) : (
                target
              );
            })}
          </div>
        ))}
        {footer}
      </div>
      {populated.length > 0 && (
        <div className="menu-footer">
          <MenuKeyHints />
        </div>
      )}
    </div>
  );
}
