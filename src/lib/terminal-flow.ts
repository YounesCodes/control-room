/** Asks visible terminals to take their new size now instead of after resizing settles. */
export const FIT_TERMINALS_EVENT = "control-room:fit-terminals";

export const MAX_PENDING_TERMINAL_INPUT_BYTES = 64 * 1024;

type TerminalRightClickAction = "copy" | "paste" | "terminal" | "menu";

type TerminalRightClick = {
  button: number;
  shiftKey: boolean;
  hasSelection: boolean;
  mouseTrackingMode: string;
  isCodex: boolean;
};

export function terminalRightClickAction(click: TerminalRightClick): TerminalRightClickAction {
  if (click.button !== 2 || click.shiftKey) return "menu";
  if (click.hasSelection) return "copy";
  if (click.isCodex || click.mouseTrackingMode === "none") return "paste";
  return "terminal";
}

export class BoundedByteQueue {
  private readonly chunks: Uint8Array[] = [];
  private retainedBytes = 0;

  constructor(private readonly maxBytes = MAX_PENDING_TERMINAL_INPUT_BYTES) {}

  get byteCount(): number {
    return this.retainedBytes;
  }

  enqueue(bytes: Uint8Array): boolean {
    if (bytes.byteLength > this.maxBytes - this.retainedBytes) return false;
    this.chunks.push(bytes);
    this.retainedBytes += bytes.byteLength;
    return true;
  }

  drain(): Uint8Array[] {
    const pending = this.chunks.splice(0);
    this.retainedBytes = 0;
    return pending;
  }

  clear(): void {
    this.chunks.length = 0;
    this.retainedBytes = 0;
  }
}

const PASTE_KEEPS_CONTROLS = new Set(["\t", "\n", "\r"]);

function isUnsafePasteControl(character: string): boolean {
  const code = character.charCodeAt(0);
  const control = code < 0x20 || (code >= 0x7f && code <= 0x9f);
  return control && !PASTE_KEEPS_CONTROLS.has(character);
}

export function sanitizePastedText(text: string): string {
  let sanitized = "";
  for (const character of text) {
    if (!isUnsafePasteControl(character)) sanitized += character;
  }
  return sanitized;
}

export function trimTrailingLineBreaks(text: string): string {
  return text.replace(/[\r\n]+$/, "");
}

export function pasteRunsLines(text: string, bracketedPaste: boolean): boolean {
  return !bracketedPaste && /[\r\n]/.test(text);
}
