import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Skills and stack merged into one tag list: first spelling kept, repeats dropped regardless of case. */
export function uniqueTags(...lists: Array<readonly string[] | null | undefined>): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const tag of lists.flat()) {
    const label = (tag ?? "").trim();
    const key = label.toLowerCase();
    if (!label || seen.has(key)) continue;
    seen.add(key);
    tags.push(label);
  }
  return tags;
}

/** Anonymous profiles arrive as "Candidate #E8FB69"; their initials would read "C#". */
export function isAnonymousAlias(name: string | null | undefined): boolean {
  return /^Candidate #/.test((name ?? "").trim());
}

/** Up to two initials for an avatar, or "" when there is no real name to show. */
export function candidateInitials(name: string | null | undefined): string {
  if (isAnonymousAlias(name)) return "";
  return (name ?? "")
    .split(/\s+/)
    .filter((part) => /^[\p{L}\p{N}]/u.test(part))
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}
