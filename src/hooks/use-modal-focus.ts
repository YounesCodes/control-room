import { useEffect, useRef, useState, type RefObject } from "react";

function focusableIn(dialog: HTMLElement) {
  return [
    ...dialog.querySelectorAll<HTMLElement>("button, input, select, textarea, [tabindex]"),
  ].filter((element) => {
    if (
      element.matches(":disabled") ||
      element.tabIndex < 0 ||
      element.closest("[hidden], [inert]")
    )
      return false;
    if (element instanceof HTMLInputElement && element.type === "hidden") return false;
    for (
      let ancestor: HTMLElement | null = element;
      ancestor && ancestor !== dialog;
      ancestor = ancestor.parentElement
    ) {
      const style = getComputedStyle(ancestor);
      if (style.display === "none" || style.visibility === "hidden") return false;
    }
    if (element instanceof HTMLInputElement && element.type === "radio" && element.name) {
      const group = [...dialog.querySelectorAll<HTMLInputElement>('input[type="radio"]')].filter(
        (radio) => radio.name === element.name && !radio.matches(":disabled"),
      );
      return element === (group.find((radio) => radio.checked) ?? group[0]);
    }
    return true;
  });
}

/**
 * Keeps keyboard focus inside a modal surface and gives it back on close. Only the topmost
 * surface reacts to keys, so a confirmation above Settings does not close both.
 */
export function useModalFocus(
  dialogRef: RefObject<HTMLElement | null>,
  onEscape: (event: KeyboardEvent) => void,
) {
  const onEscapeRef = useRef(onEscape);
  onEscapeRef.current = onEscape;

  // Read while rendering, before an autofocused field inside takes focus.
  const [previousFocus] = useState(() =>
    typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null),
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    // An autofocused field already has focus here, and WebKit leaves no attribute to tell.
    if (dialog && !dialog.contains(document.activeElement)) {
      const focusable = focusableIn(dialog);
      const preferred =
        focusable.find((element) => element.hasAttribute("data-modal-initial")) ??
        focusable.find((element) => !element.hasAttribute("data-modal-close"));
      (preferred ?? dialog).focus();
    }

    function keydown(event: KeyboardEvent) {
      if (!dialog || [...document.querySelectorAll('[aria-modal="true"]')].at(-1) !== dialog)
        return;
      if (event.key === "Escape") {
        // The page draws select menus, and preventing this key would keep one open.
        if (globalThis.CSS?.supports("selector(:open)") && dialog.querySelector("select:open"))
          return;
        onEscapeRef.current(event);
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusableIn(dialog);
      if (!items.length) return;
      // WebKit can skip buttons depending on macOS keyboard-navigation preferences.
      event.preventDefault();
      const current = items.indexOf(document.activeElement as HTMLElement);
      const next =
        current < 0
          ? event.shiftKey
            ? items.length - 1
            : 0
          : (current + (event.shiftKey ? -1 : 1) + items.length) % items.length;
      items[next].focus();
    }

    document.addEventListener("keydown", keydown);
    return () => {
      document.removeEventListener("keydown", keydown);
      previousFocus?.focus();
    };
  }, [dialogRef, previousFocus]);
}
