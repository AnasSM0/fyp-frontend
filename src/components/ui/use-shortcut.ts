"use client";

import { useEffect, useRef } from "react";
import { isTypingTarget } from "@/lib/ui/shortcuts";

type Options = {
  /** Ctrl on Windows and Linux, Meta on Mac. */
  mod?: boolean;
  enabled?: boolean;
};

/** Runs `handler` when `key` is pressed. Ignored while typing unless `mod` is set. */
export function useShortcut(key: string, handler: (event: KeyboardEvent) => void, options: Options = {}) {
  const { mod = false, enabled = true } = options;
  const handlerRef = useRef(handler);
  useEffect(() => {
    handlerRef.current = handler;
  });

  useEffect(() => {
    if (!enabled) return;
    const wanted = key.toLowerCase();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      if (event.key.toLowerCase() !== wanted) return;
      if (mod) {
        if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      } else {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        if (isTypingTarget(event.target)) return;
      }
      event.preventDefault();
      handlerRef.current(event);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [key, mod, enabled]);
}
