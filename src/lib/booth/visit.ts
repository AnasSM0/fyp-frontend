import { setApiSession } from "@/lib/api/auth";
import type { BoothTargetRole } from "@/lib/api/booth-service";
import { AuthTokenResponse, BackendUser, MarketplaceRole } from "@/lib/api/types";
import { appConfig } from "@/lib/config";
import { useMarketplaceStore } from "@/store/useMarketplaceStore";

export const BOOTH_VISIT_KEY = "hirdup_booth_visit";

/** Where Sign Out lands: the booth start screen in booth mode, the login page otherwise. */
export function signOutPath(): string {
  return appConfig.boothMode ? "/booth" : "/login";
}

export type BoothPath = "quick" | "full";
export type StoredSession = { token: string; user: BackendUser };
export type BoothVisit = {
  visit_id: string;
  path: BoothPath;
  /** Start screen role key (quick path only). Feeds the recruiter's suggested query. */
  target_role?: BoothTargetRole;
  candidate?: StoredSession;
  recruiter?: StoredSession;
};

function newVisitId(): string {
  // Backend pattern: letters, digits and hyphens, 8 to 64 characters.
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined") crypto.getRandomValues(bytes);
  else bytes.forEach((_, i) => (bytes[i] = Math.floor(Math.random() * 256)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function write(visit: BoothVisit): void {
  window.localStorage.setItem(BOOTH_VISIT_KEY, JSON.stringify(visit));
}

/** Begins a fresh visit with a new visit_id. The start screen clears the old one first. */
export function startBoothVisit(path: BoothPath, targetRole?: BoothTargetRole): BoothVisit {
  const visit: BoothVisit = { visit_id: newVisitId(), path, ...(targetRole ? { target_role: targetRole } : {}) };
  write(visit);
  return visit;
}

export function getBoothVisit(): BoothVisit | null {
  if (typeof window === "undefined") return null;
  try {
    const parsed = JSON.parse(window.localStorage.getItem(BOOTH_VISIT_KEY) ?? "null") as Partial<BoothVisit> | null;
    if (!parsed || typeof parsed.visit_id !== "string") return null;
    return { ...parsed, visit_id: parsed.visit_id, path: parsed.path === "full" ? "full" : "quick" };
  } catch {
    return null;
  }
}

/** Keeps a role's token and user in the visit, so the visitor can swap sessions on this laptop. */
export function saveBoothSession(role: MarketplaceRole, response: AuthTokenResponse): BoothVisit {
  const visit = getBoothVisit();
  if (!visit) throw new Error("No booth visit in progress.");
  const next: BoothVisit = { ...visit, [role]: { token: response.access_token, user: response.user } };
  write(next);
  return next;
}

/** Makes the stored session of a role the active one. False when that role has no session yet. */
export function activateBoothRole(role: MarketplaceRole): boolean {
  const stored = getBoothVisit()?.[role];
  if (!stored) return false;
  setApiSession({ accessToken: stored.token, user: stored.user });
  useMarketplaceStore.getState().setRole(role);
  return true;
}
