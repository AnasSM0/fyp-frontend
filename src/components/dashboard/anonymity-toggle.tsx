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

  useEffect(() => {
    getCandidateProfile()
      .then((profile) => setEnabled(Boolean(profile.anonymous_until_bid)))
      .catch(() => setEnabled(null));
  }, []);

  if (enabled === null) return null;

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
    <section className="mt-6 flex flex-col gap-3 rounded-[16px] border border-[var(--color-border)] bg-white p-5 md:flex-row md:items-center md:justify-between">
      <div className="flex gap-3">
        <EyeOff className="mt-0.5 h-5 w-5 text-[var(--color-accent)]" />
        <div>
          <h2 className="text-[16px] font-bold text-[var(--color-text-primary)]">Anonymous until a company bids</h2>
          <p className="mt-1 max-w-xl text-[13px] leading-6 text-[var(--color-text-secondary)]">
            Recruiters see your verified score, skills and assessment evidence, but not your name or profile links,
            until they send you an interview bid. This reduces bias in who gets shortlisted.
          </p>
          {message && <p className="mt-1 text-[12px] text-red-600">{message}</p>}
        </div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        disabled={saving}
        onClick={() => void toggle()}
        className={cn(
          "relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-60",
          enabled ? "bg-[var(--color-accent)]" : "bg-[var(--color-border)]"
        )}
      >
        <span className={cn("absolute top-1 h-5 w-5 rounded-full bg-white transition-all", enabled ? "left-6" : "left-1")} />
        <span className="sr-only">Toggle anonymous profile</span>
      </button>
    </section>
  );
}
