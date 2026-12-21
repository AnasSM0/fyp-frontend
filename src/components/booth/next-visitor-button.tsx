"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { clearAllClientState } from "@/lib/client-reset";
import { useBoothVisit } from "@/lib/booth/use-booth-visit";
import { cn } from "@/lib/utils";

/** Wipes everything the browser holds about this visitor and returns to the start screen. */
export function useNextVisitorReset(): () => void {
  const router = useRouter();
  return useCallback(() => {
    clearAllClientState();
    router.replace("/booth");
  }, [router]);
}

export function NextVisitorButton({ className }: { className?: string }) {
  const visit = useBoothVisit();
  const reset = useNextVisitorReset();
  if (!visit) return null;
  return (
    <button
      type="button"
      onClick={reset}
      className={cn(
        "flex h-11 w-full items-center justify-center rounded-full bg-[var(--color-accent)] px-4 text-[17px] font-medium text-white transition-[transform,background-color] duration-150 hover:bg-[var(--color-accent-hover)] active:scale-[0.97]",
        className
      )}
    >
      Next visitor
    </button>
  );
}
