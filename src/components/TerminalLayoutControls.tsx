import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  ArrowLeftRight,
  Columns2,
  PanelBottom,
  PanelLeft,
  PanelRight,
  PanelTop,
  Rows2,
  SquareArrowOutUpRight,
} from "lucide-react";
import { createPortal } from "react-dom";
import {
  getTerminalPanePixels,
  getTerminalLayoutIds,
  getTerminalLayoutSurface,
  orientTerminalLayout,
  terminalParentSplitPath,
  terminalSplitDirection,
  type TerminalLayout,
  type TerminalLayoutViewport,
  type TerminalDropZone,
  type TerminalPaneRect,
} from "../lib/terminal-layout";
import { proposePaneDrop, type PaneDropProposal } from "../lib/pane-moves";

interface Props {
  layout: TerminalLayout;
  viewport: TerminalLayoutViewport;
  available: TerminalLayoutViewport;
  panes: Record<string, TerminalPaneRect>;
  container: RefObject<HTMLDivElement | null>;
  labels: Record<string, string>;
  marks?: Record<string, ReactNode>;
  onChange: (layout: TerminalLayout) => void;
  onActivate: (id: string) => void;
  dragging: string | null;
  onGrab: (event: ReactPointerEvent<HTMLElement>, id: string, tap: () => void) => void;
  onDetach: (id: string) => void;
}

const zones: TerminalDropZone[] = ["center", "left", "right", "top", "bottom"];

export const dropCaption: Record<TerminalDropZone, (target: string) => string> = {
  center: (target) => `Swap with ${target}`,
  left: (target) => `Dock left of ${target}`,
  right: (target) => `Dock right of ${target}`,
  top: (target) => `Dock above ${target}`,
  bottom: (target) => `Dock below ${target}`,
};

const dropIcon = {
  center: ArrowLeftRight,
  left: PanelLeft,
  right: PanelRight,
  top: PanelTop,
  bottom: PanelBottom,
};

/** Says where a dragged tab or pane will land, with the side it takes. */
export function TerminalDropCaption({
  zone,
  children,
}: {
  zone: TerminalDropZone;
  children: ReactNode;
}) {
  const Icon = dropIcon[zone];
  return (
    <span>
      <Icon size={15} aria-hidden="true" />
      <span>{children}</span>
    </span>
  );
}

const ARRANGE_WIDTH = 288;
const ARRANGE_MAP_WIDTH = 264;
const POPOVER_GAP = 6;
const POPOVER_GUTTER = 8;

function tileStyle(rect: TerminalPaneRect): CSSProperties {
  return {
    left: `calc(${rect.left}% + 2px)`,
    top: `calc(${rect.top}% + 2px)`,
    width: `calc(${rect.width}% - 4px)`,
    height: `calc(${rect.height}% - 4px)`,
  };
}

function arrangeMapHeight(viewport: TerminalLayoutViewport) {
  const ratio =
    viewport.width > 0 && Number.isFinite(viewport.height / viewport.width)
      ? viewport.height / viewport.width
      : 0.6;
  return Math.round(Math.min(176, Math.max(104, ARRANGE_MAP_WIDTH * ratio)));
}

export function TerminalLayoutControls({
  layout,
  viewport,
  available,
  panes,
  container,
  labels,
  marks = {},
  onChange,
  onActivate,
  dragging,
  onGrab,
  onDetach,
}: Props) {
  const [menu, setMenu] = useState<{ id: string; style: CSSProperties } | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const grips = useRef(new Map<string, HTMLButtonElement>());
  const ids = getTerminalLayoutIds(layout);
  useEffect(() => {
    const resize = () => setMenu(null);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  useEffect(() => {
    if (dragging) setMenu(null);
  }, [dragging]);
  useEffect(() => {
    const surface = container.current;
    if (!surface) return;
    const move = (event: PointerEvent) => {
      const bounds = surface.getBoundingClientRect();
      if (bounds.width <= 0 || bounds.height <= 0) return;
      const x = ((event.clientX - bounds.left) / bounds.width) * 100;
      const y = ((event.clientY - bounds.top) / bounds.height) * 100;
      const id =
        Object.entries(panes).find(
          ([, rect]) =>
            x >= rect.left &&
            x < rect.left + rect.width &&
            y >= rect.top &&
            y < rect.top + rect.height,
        )?.[0] ?? null;
      setHovered((current) => (current === id ? current : id));
    };
    const leave = () => setHovered(null);
    surface.addEventListener("pointermove", move);
    surface.addEventListener("pointerleave", leave);
    return () => {
      surface.removeEventListener("pointermove", move);
      surface.removeEventListener("pointerleave", leave);
    };
  }, [container, panes]);

  function openArrange(id: string) {
    if (menu?.id === id) {
      setMenu(null);
      return;
    }
    const rect = grips.current.get(id)?.getBoundingClientRect();
    if (!rect) return;
    const height = arrangeMapHeight(viewport) + 112;
    const left = Math.max(
      POPOVER_GUTTER,
      Math.min(
        rect.left + rect.width / 2 - ARRANGE_WIDTH / 2,
        window.innerWidth - ARRANGE_WIDTH - POPOVER_GUTTER,
      ),
    );
    const below = window.innerHeight - rect.bottom - POPOVER_GAP - POPOVER_GUTTER;
    setMenu({
      id,
      style:
        below >= height || rect.top < height
          ? { left, top: rect.bottom + POPOVER_GAP }
          : { left, bottom: window.innerHeight - rect.top + POPOVER_GAP },
    });
  }
  function closeArrange(returnFocus: boolean) {
    const id = menu?.id;
    setMenu(null);
    if (returnFocus && id) grips.current.get(id)?.focus();
  }

  const proposal = (source: string, target: string, zone: TerminalDropZone) =>
    proposePaneDrop(layout, source, target, zone, available);
  return (
    <>
      {ids.map((id) => {
        const rect = getTerminalPanePixels(panes[id], viewport);
        const engaged = dragging === id || menu?.id === id;
        const revealed = dragging ? dragging === id : hovered === id || engaged;
        return (
          <div
            className={[
              "terminal-pane-heading",
              revealed ? "revealed" : "",
              engaged ? "engaged" : "",
            ]
              .filter(Boolean)
              .join(" ")}
            data-terminal-motion-id={`${id}-heading`}
            key={id}
            style={rect ? { left: rect.left, top: rect.top, width: rect.width } : undefined}
          >
            <button
              ref={(element) => {
                if (element) grips.current.set(id, element);
                else grips.current.delete(id);
              }}
              type="button"
              className="terminal-pane-grip"
              aria-label={`Arrange ${labels[id]}`}
              aria-haspopup="dialog"
              aria-expanded={menu?.id === id}
              title="Drag to move, click to arrange"
              onClick={(event) => {
                // Keyboard activation has event.detail 0; pointer clicks open Arrange on pointerup.
                if (event.detail === 0) openArrange(id);
              }}
              onPointerDown={(event) => {
                if (event.button !== 0 || !event.isPrimary) return;
                event.preventDefault();
                event.currentTarget.focus();
                onGrab(event, id, () => openArrange(id));
              }}
            >
              <span className="terminal-pane-grip-dots" aria-hidden="true">
                {Array.from({ length: 6 }, (_, index) => (
                  <i key={index} />
                ))}
              </span>
            </button>
          </div>
        );
      })}
      {menu &&
        createPortal(
          <ArrangePopover
            source={menu.id}
            style={menu.style}
            layout={layout}
            viewport={viewport}
            available={available}
            panes={panes}
            labels={labels}
            marks={marks}
            grip={grips.current.get(menu.id) ?? null}
            proposal={proposal}
            onApply={(next) => {
              onChange(next);
              setMenu(null);
              onActivate(menu.id);
            }}
            onDetach={() => {
              setMenu(null);
              onDetach(menu.id);
            }}
            onClose={closeArrange}
          />,
          document.body,
        )}
    </>
  );
}

interface ArrangeProps {
  source: string;
  style: CSSProperties;
  layout: TerminalLayout;
  viewport: TerminalLayoutViewport;
  available: TerminalLayoutViewport;
  panes: Record<string, TerminalPaneRect>;
  labels: Record<string, string>;
  marks: Record<string, ReactNode>;
  grip: HTMLButtonElement | null;
  proposal: (source: string, target: string, zone: TerminalDropZone) => PaneDropProposal;
  onApply: (layout: TerminalLayout) => void;
  onDetach: () => void;
  onClose: (returnFocus: boolean) => void;
}

function ArrangePopover({
  source,
  style,
  layout,
  viewport,
  available,
  panes,
  labels,
  marks,
  grip,
  proposal,
  onApply,
  onDetach,
  onClose,
}: ArrangeProps) {
  const root = useRef<HTMLDivElement>(null);
  const [pick, setPick] = useState<PaneDropProposal | null>(null);
  const split = terminalParentSplitPath(layout, source);
  const direction = split === null ? null : terminalSplitDirection(layout, split);
  const result = pick?.valid
    ? getTerminalLayoutSurface(pick.layout, available).panes[source]
    : null;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    root.current?.focus();
    const outside = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target || root.current?.contains(target) || grip?.contains(target)) return;
      onCloseRef.current(false);
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [grip]);

  return (
    <div
      ref={root}
      className="terminal-arrange-menu"
      role="dialog"
      aria-label={`Arrange ${labels[source]}`}
      tabIndex={-1}
      style={style}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        onClose(true);
      }}
    >
      <div
        className="terminal-arrange-map"
        style={{ height: arrangeMapHeight(viewport) }}
        onPointerLeave={() => setPick(null)}
      >
        {Object.entries(panes).map(([id, rect]) => (
          <div
            key={id}
            className={id === source ? "terminal-arrange-tile source" : "terminal-arrange-tile"}
            style={tileStyle(rect)}
          >
            <span className="terminal-arrange-tile-name" aria-hidden="true">
              {marks[id]}
              <span>{labels[id]}</span>
            </span>
            {id !== source &&
              zones.map((zone) => {
                const option = proposal(source, id, zone);
                const name = dropCaption[zone](labels[id]);
                return (
                  <button
                    key={zone}
                    type="button"
                    className="terminal-arrange-zone"
                    data-zone={zone}
                    data-state={
                      option.valid ? "valid" : option.reason === "Already here" ? "same" : "invalid"
                    }
                    aria-label={option.valid ? name : `${name}: ${option.reason.toLowerCase()}`}
                    aria-disabled={!option.valid || undefined}
                    onPointerEnter={() => setPick(option)}
                    onFocus={() => setPick(option)}
                    onBlur={() => setPick(null)}
                    onClick={() => {
                      if (option.valid) onApply(option.layout);
                    }}
                  />
                );
              })}
          </div>
        ))}
        {result && (
          <div className="terminal-arrange-result" style={tileStyle(result)} aria-hidden="true" />
        )}
      </div>
      <p
        className={
          pick && !pick.valid ? "terminal-arrange-caption unavailable" : "terminal-arrange-caption"
        }
        aria-hidden="true"
      >
        {pick
          ? pick.valid
            ? dropCaption[pick.zone](labels[pick.target])
            : pick.reason
          : "Center swaps, edges dock"}
      </p>
      {split !== null && (
        <div className="terminal-arrange-orientation" role="group" aria-label="Split orientation">
          {(["vertical", "horizontal"] as const).map((option) => (
            <button
              type="button"
              key={option}
              aria-pressed={direction === option}
              onClick={() => {
                if (direction !== option) onApply(orientTerminalLayout(layout, split, option));
                else onClose(true);
              }}
            >
              {option === "vertical" ? <Columns2 size={14} /> : <Rows2 size={14} />}
              {option === "vertical" ? "Side by side" : "Stacked"}
            </button>
          ))}
        </div>
      )}
      <button type="button" className="terminal-arrange-detach" onClick={onDetach}>
        <SquareArrowOutUpRight size={14} />
        Move to its own tab
      </button>
    </div>
  );
}
