const EDITOR_SELECTOR = ".monaco-editor, .cm-editor, [data-code-editor]";

type MaybeElement = {
  tagName?: string;
  isContentEditable?: boolean;
  closest?: (selector: string) => unknown;
};

/** True when a key press is going into something the user is typing in. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!target) return false;
  const el = target as MaybeElement;
  const tag = typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (el.isContentEditable) return true;
  if (typeof el.closest === "function") {
    if (el.closest("[contenteditable]:not([contenteditable='false'])")) return true;
    if (el.closest(EDITOR_SELECTOR)) return true;
  }
  return false;
}
