"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createBoothGuest } from "@/lib/api/booth-service";
import { suggestedQuery } from "@/lib/booth/suggested-query";
import { useBoothVisit } from "@/lib/booth/use-booth-visit";
import { activateBoothRole, getBoothVisit, saveBoothSession } from "@/lib/booth/visit";

type Props = {
  /** The visitor's latest report, or null while it loads. The switch opens only once it is published. */
  report: { published: boolean } | null;
  /** Free-text target role from the profile, used when the visit did not store one (full path). */
  targetRole?: string | null;
  /** Publishes the report. Returns true when it is published. Enables the guided button on the full path. */
  publish?: () => Promise<boolean>;
  /** The quick path's automatic publish did not show up in time: offer the same guided publish. */
  publishStalled?: boolean;
};

/** Booth only: turns the visitor into a guest recruiter on this laptop and opens Discover. */
export function RecruiterSwitch({ report, targetRole, publish, publishStalled = false }: Props) {
  const visit = useBoothVisit();
  const router = useRouter();
  // A ref, not only state: a fast double click lands before React re-renders.
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!visit) return null;

  const published = Boolean(report?.published);
  const guided =
    (visit.path === "full" || publishStalled) && report !== null && !published && publish !== undefined;
  const ready = published || guided;

  async function go() {
    if (inFlight.current || !ready) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      if (!published) {
        if (!publish || !(await publish())) throw new Error("Your profile could not be published. Try again.");
      }
      const current = getBoothVisit();
      if (!current) throw new Error("This visit has ended. Start again from the booth screen.");
      if (!current.recruiter) {
        const response = await createBoothGuest({ visit_id: current.visit_id, role: "recruiter", path: current.path });
        saveBoothSession("recruiter", response);
      }
      activateBoothRole("recruiter");
      const query = suggestedQuery(current.target_role ?? targetRole);
      router.push(`/dashboard/company/search?q=${encodeURIComponent(query)}`);
    } catch (caught) {
      setError(caught instanceof Error && caught.message ? caught.message : "Could not open the recruiter view. Try again.");
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="rounded-card bg-[var(--color-accent-light)] p-6 md:p-8">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <p className="max-w-xl text-[20px] leading-[1.4] text-[var(--color-text-primary)]">
          {guided
            ? "Your profile stays anonymous until a recruiter sends you a bid."
            : "Recruiters search in plain English. See what they see, and find yourself."}
        </p>
        <button
          type="button"
          onClick={go}
          disabled={!ready || busy}
          className="h-16 shrink-0 rounded-full bg-[var(--color-accent)] px-8 text-[22px] font-medium text-white transition-[transform,background-color] duration-150 hover:bg-[var(--color-accent-hover)] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {ready ? (guided ? "Publish anonymously and see it as a recruiter" : "Now see it as a recruiter") : "Preparing your profile…"}
        </button>
      </div>
      {error ? (
        <p role="alert" className="mt-4 text-[17px] text-rose-700 dark:text-rose-300">
          {error}
        </p>
      ) : null}
    </section>
  );
}
