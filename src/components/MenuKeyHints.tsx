/** The keys a menu answers to, shown at its bottom edge. */
export function MenuKeyHints({ remove }: { remove?: boolean }) {
  return (
    <p className="menu-key-hints" aria-hidden="true">
      <span>
        <kbd>↑</kbd>
        <kbd>↓</kbd> Move
      </span>
      <span>
        <kbd>↵</kbd> Open
      </span>
      {remove && (
        <span>
          <kbd>Del</kbd> Remove
        </span>
      )}
      <span>
        <kbd>Esc</kbd> Close
      </span>
    </p>
  );
}
