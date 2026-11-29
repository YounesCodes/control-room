export interface ContextMenuAnchor {
  left: number;
  right: number;
  top: number;
  bottom: number;
  align: "start" | "end";
  keyboard: boolean;
}

interface Size {
  width: number;
  height: number;
}

type ContextMenuEvent = Pick<MouseEvent, "button" | "ctrlKey" | "clientX" | "clientY">;

const MENU_GUTTER = 8;
const ANCHOR_GAP = 4;
const NON_TEXT_INPUTS = new Set(["button", "checkbox", "color", "radio", "range", "submit"]);

export function pointAnchor(event: ContextMenuEvent): ContextMenuAnchor {
  return {
    left: event.clientX,
    right: event.clientX,
    top: event.clientY,
    bottom: event.clientY,
    align: "start",
    keyboard: false,
  };
}

export function elementAnchor(
  element: Element,
  align: ContextMenuAnchor["align"],
  keyboard: boolean,
): ContextMenuAnchor {
  const { left, right, top, bottom } = element.getBoundingClientRect();
  return { left, right, top, bottom, align, keyboard };
}

export function isContextClick({ button, ctrlKey }: Pick<MouseEvent, "button" | "ctrlKey">) {
  return button === 2 || (button === 0 && ctrlKey && navigator.platform.startsWith("Mac"));
}

export function openedWithKeyboard(event: ContextMenuEvent): boolean {
  return event.button !== 2 && !event.ctrlKey;
}

export function contextMenuAnchor(event: ContextMenuEvent, element: Element): ContextMenuAnchor {
  return openedWithKeyboard(event) ? elementAnchor(element, "start", true) : pointAnchor(event);
}

export function placeContextMenu(anchor: ContextMenuAnchor, menu: Size, viewport: Size) {
  const gap = anchor.bottom > anchor.top ? ANCHOR_GAP : 0;
  const height = Math.min(menu.height, viewport.height - 2 * MENU_GUTTER);
  const clamp = (value: number, size: number, limit: number) =>
    Math.max(MENU_GUTTER, Math.min(value, limit - size - MENU_GUTTER));
  const fitsBelow = anchor.bottom + gap + height + MENU_GUTTER <= viewport.height;
  const fitsRight = anchor.left + menu.width + MENU_GUTTER <= viewport.width;
  const startAtLeft = anchor.align === "start" && fitsRight;
  return {
    left: clamp(startAtLeft ? anchor.left : anchor.right - menu.width, menu.width, viewport.width),
    top: clamp(
      fitsBelow ? anchor.bottom + gap : anchor.top - gap - height,
      height,
      viewport.height,
    ),
    maxHeight: viewport.height - 2 * MENU_GUTTER,
  };
}

export function keepsNativeContextMenu(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  const field = target.closest("input, textarea, [contenteditable]:not([contenteditable=false])");
  return field !== null && !(field instanceof HTMLInputElement && NON_TEXT_INPUTS.has(field.type));
}
