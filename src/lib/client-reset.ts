import { resetAssessmentCache } from "@/lib/api/assessment-service";
import { useMarketplaceStore } from "@/store/useMarketplaceStore";

// Everything the app writes to localStorage starts with one of these:
//   xlr8_*          session token and user, assessment session ids, marketplace state,
//                   demo performance, debug flag, API-unavailable flag
//   hirdup_*        booth visit
//   hirdup:*        interview code drafts (hirdup:draft:<session>:<question>:<language>
//                   and hirdup:draft-language:<session>:<question>), in interview/page.tsx
//   dev_ai_provider* dev AI provider switcher
const PREFIXES = ["xlr8_", "hirdup_", "hirdup:", "dev_ai_provider"];

/** Wipes everything this browser holds about the current visitor. Used by Sign Out and Next visitor. */
export function clearAllClientState(): void {
  if (typeof window !== "undefined") {
    try {
      const storage = window.localStorage;
      const doomed: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (key && PREFIXES.some((prefix) => key.startsWith(prefix))) doomed.push(key);
      }
      for (const key of doomed) storage.removeItem(key);
    } catch {
      // Storage blocked: nothing to clear.
    }
    try {
      window.sessionStorage.clear();
    } catch {
      // Storage blocked: nothing to clear.
    }
  }
  useMarketplaceStore.getState().resetAll();
  resetAssessmentCache();
}
