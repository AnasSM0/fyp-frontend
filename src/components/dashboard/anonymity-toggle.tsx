"use client";

import { useEffect, useState } from "react";
import { EyeOff } from "lucide-react";
import { getCandidateProfile, profileErrorMessage, updateCandidateProfile } from "@/lib/api/profile-service";
import { cn } from "@/lib/utils";

/** Pre-bid anonymity: hide name and identifying links until a company sends a bid. */
export function AnonymityToggle() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    getCandidateProfile()
      .then((profile) => setEnabled(Boolean(profile.anonymous_until_bid)))
      .catch(() => setEnabled(null))
      .finally(() => setLoaded(true));
  }, []);

  // Without the profile API there is nothing to toggle; while it loads, hold the row's space so nothing jumps.
  if (loaded && enabled === null) return null;
  const pending = !loaded;

  const toggle = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const updated = await updateCandidateProfile({ anonymous_until_bid: !enabled });
      setEnabled(Boolean(updated.anonymous_until_bid));
    } catch (error) {
      setMessage(profileErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="flex items-center justify-between gap-4 rounded-card bg-[var(--color-card)] p-5 shadow-[inset_0_0_0_1px_var(--color-border-subtle)]">
      <div className="flex min-w-0 gap-3">
        <EyeOff className="mt-0.5 h-5 w-5 shrink-0 text-[var(--color-text-secondary)]" strokeWidth={1.75} aria-hidden />
        <div className="min-w-0">
          <h2 className="text-[15px] font-medium text-[var(--color-text-primary)]">Anonymous until a company bids</h2>
          <p className="mt-1 max-w-xl text-[13px] leading-5 text-[var(--color-text-secondary)]">
            Recruiters see your verified score, skills and assessment evidence, but not your name or profile links,
            until they send you an interview bid. This reduces bias in who gets shortlisted.
          </p>
          {message && <p role="alert" className="mt-1 text-[13px] text-rose-600 dark:text-rose-400">{message}</p>}
        </div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={Boolean(enabled)}
        aria-busy={pending || undefined}
        disabled={saving || pending}
        onClick={() => void toggle()}
        className={cn(
          "relative h-[31px] w-[51px] shrink-0 rounded-full transition-colors duration-200 disabled:opacity-60",
          enabled ? "bg-[var(--color-verified)]" : "bg-[var(--color-border)]"
        )}
      >
        <span className={cn("absolute left-0.5 top-0.5 h-[27px] w-[27px] rounded-full bg-white shadow-[0_2px_4px_rgba(0,0,0,0.2)] transition-transform duration-200 ease-out", enabled ? "translate-x-5" : "translate-x-0")} />
        <span className="sr-only">Toggle anonymous profile</span>
      </button>
    </section>
  );
}
