"use client";

import { useEffect, useRef, useState } from "react";
import { Send, X } from "lucide-react";
import { createRecruiterInvite, recruiterMarketplaceErrorMessage } from "@/lib/api/recruiter-marketplace-service";
import { RecruiterCandidateSearchItem } from "@/lib/api/types";

export function InviteComposer({
  candidate,
  open,
  onClose,
  onSent,
}: {
  candidate: RecruiterCandidateSearchItem;
  open: boolean;
  onClose: () => void;
  onSent?: (inviteId: string) => void;
}) {
  const [role, setRole] = useState(candidate.target_role ?? "Interview Request");
  const [interviewMode, setInterviewMode] = useState<"online" | "onsite">("online");
  const [message, setMessage] = useState(
    `Your verified ${candidate.skills.slice(0, 2).join(" and ") || "technical"} signals match our team. We would like to request an interview.`
  );
  const [salaryMin, setSalaryMin] = useState("");
  const [salaryMax, setSalaryMax] = useState("");
  const [currency, setCurrency] = useState("PKR");
  const [perks, setPerks] = useState("");
  const [interviewWindow, setInterviewWindow] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  // Dialog behaviour: Esc closes, focus moves inside and returns afterwards, the page behind stops scrolling.
  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    dialogRef.current?.querySelector<HTMLElement>("input, select, textarea, button")?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  const handleSend = async () => {
    setSending(true);
    setError(null);
    try {
      const invite = await createRecruiterInvite({
        candidate_id: candidate.candidate_id,
        proposed_role: role,
        interview_mode: interviewMode,
        message,
        salary_min: salaryMin ? Number(salaryMin) : null,
        salary_max: salaryMax ? Number(salaryMax) : null,
        currency,
        perks: perks.split(",").map((perk) => perk.trim()).filter(Boolean),
        interview_window: interviewWindow.trim() || null,
      });
      onSent?.(invite.id);
      onClose();
    } catch (requestError) {
      setError(recruiterMarketplaceErrorMessage(requestError));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center overscroll-contain bg-black/40 p-4" onClick={onClose}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="invite-composer-title" onClick={(event) => event.stopPropagation()} className="max-h-[calc(100dvh-2rem)] w-full max-w-2xl overflow-y-auto rounded-[22px] bg-[var(--color-card)] p-6 shadow-float ring-1 ring-[var(--color-border-subtle)] md:p-8">
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <h2 id="invite-composer-title" className="text-title text-[var(--color-text-primary)]">
              Invite {candidate.full_name || "candidate"}
            </h2>
            <p className="mt-1 text-[14px] text-[var(--color-text-secondary)]">
              This request appears in the candidate's recruiter requests inbox and updates your Requests tracker.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close invite composer"
            className="rounded-full p-2 text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-bg-secondary)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mb-4 grid gap-4 rounded-[14px] bg-[var(--color-bg-secondary)] p-4 md:grid-cols-4">
          <div className="md:col-span-4 text-[13px] text-[var(--color-text-secondary)]">
            Bid terms (shown to the candidate)
          </div>
          <label className="space-y-1 text-[12px] font-medium text-[var(--color-text-primary)]">
            Salary from
            <input value={salaryMin} onChange={(event) => setSalaryMin(event.target.value.replace(/[^0-9]/g, ""))} inputMode="numeric" placeholder="120000" className="w-full rounded-control border border-[var(--color-border)] bg-[var(--color-bg-primary)] px-3 py-2 text-[14px] font-medium outline-none focus:border-[var(--color-accent)]" />
          </label>
          <label className="space-y-1 text-[12px] font-medium text-[var(--color-text-primary)]">
            Salary to
            <input value={salaryMax} onChange={(event) => setSalaryMax(event.target.value.replace(/[^0-9]/g, ""))} inputMode="numeric" placeholder="180000" className="w-full rounded-control border border-[var(--color-border)] bg-[var(--color-bg-primary)] px-3 py-2 text-[14px] font-medium outline-none focus:border-[var(--color-accent)]" />
          </label>
          <label className="space-y-1 text-[12px] font-medium text-[var(--color-text-primary)]">
            Currency / month
            <select value={currency} onChange={(event) => setCurrency(event.target.value)} className="w-full rounded-control border border-[var(--color-border)] bg-[var(--color-bg-primary)] px-3 py-2 text-[14px] font-medium">
              <option value="PKR">PKR</option>
              <option value="USD">USD</option>
              <option value="EUR">EUR</option>
              <option value="GBP">GBP</option>
              <option value="AED">AED</option>
            </select>
          </label>
          <label className="space-y-1 text-[12px] font-medium text-[var(--color-text-primary)]">
            Interview window
            <input value={interviewWindow} onChange={(event) => setInterviewWindow(event.target.value)} placeholder="Next week" className="w-full rounded-control border border-[var(--color-border)] bg-[var(--color-bg-primary)] px-3 py-2 text-[14px] font-medium outline-none focus:border-[var(--color-accent)]" />
          </label>
          <label className="md:col-span-4 space-y-1 text-[12px] font-medium text-[var(--color-text-primary)]">
            Perks (comma separated)
            <input value={perks} onChange={(event) => setPerks(event.target.value)} placeholder="Remote Fridays, Laptop, Mentorship" className="w-full rounded-control border border-[var(--color-border)] bg-[var(--color-bg-primary)] px-3 py-2 text-[14px] font-medium outline-none focus:border-[var(--color-accent)]" />
          </label>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <label className="space-y-2 text-[13px] font-medium text-[var(--color-text-primary)]">
            Role / title
            <input
              value={role}
              onChange={(event) => setRole(event.target.value)}
              className="w-full rounded-control border border-[var(--color-border)] bg-[var(--color-bg-primary)] px-3 py-2.5 text-[15px] text-[var(--color-text-primary)] outline-none transition-[border-color,box-shadow] focus:border-[var(--color-accent)] focus:shadow-[var(--shadow-focus)]"
            />
          </label>
          <label className="space-y-2 text-[13px] font-medium text-[var(--color-text-primary)]">
            Interview mode
            <select
              value={interviewMode}
              onChange={(event) => setInterviewMode(event.target.value as "online" | "onsite")}
              className="w-full rounded-control border border-[var(--color-border)] bg-[var(--color-bg-primary)] px-3 py-2.5 text-[15px] text-[var(--color-text-primary)] outline-none transition-[border-color,box-shadow] focus:border-[var(--color-accent)] focus:shadow-[var(--shadow-focus)]"
            >
              <option value="online">Online</option>
              <option value="onsite">Onsite</option>
            </select>
          </label>
        </div>

        <label className="mt-4 block space-y-2 text-[13px] font-medium text-[var(--color-text-primary)]">
          Message to candidate
          <textarea
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            rows={4}
            className="w-full resize-none rounded-control border border-[var(--color-border)] bg-[var(--color-bg-primary)] px-3 py-2.5 text-[15px] leading-6 text-[var(--color-text-primary)] outline-none transition-[border-color,box-shadow] focus:border-[var(--color-accent)] focus:shadow-[var(--shadow-focus)]"
          />
        </label>

        {error && (
          <div role="alert" className="mt-4 rounded-control border border-rose-200 bg-rose-50 px-4 py-3 text-[14px] text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
            {error}
          </div>
        )}

        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full border border-[var(--color-border)] px-4 py-2.5 text-[13px] font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-secondary)] transition-[transform,background-color] active:scale-[0.97]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={sending}
            onClick={() => void handleSend()}
            className="inline-flex items-center justify-center gap-2 rounded-full bg-[var(--color-accent)] px-4 py-2.5 text-[13px] font-medium text-white hover:bg-[var(--color-accent-hover)] disabled:cursor-not-allowed disabled:opacity-60 transition-[transform,background-color] active:scale-[0.97]"
          >
            <Send className="h-4 w-4" />
            {sending ? "Sending..." : "Send Interview Request"}
          </button>
        </div>
      </div>
    </div>
  );
}
