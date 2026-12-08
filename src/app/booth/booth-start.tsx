"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { createBoothGuest, BoothTargetRole } from "@/lib/api/booth-service";
import { authErrorMessage } from "@/lib/api/auth-service";
import { clearAllClientState } from "@/lib/client-reset";
import { activateBoothRole, saveBoothSession, startBoothVisit } from "@/lib/booth/visit";
import { cn } from "@/lib/utils";

const ROLES: { value: BoothTargetRole; label: string }[] = [
  { value: "frontend", label: "Frontend" },
  { value: "backend", label: "Backend" },
  { value: "full_stack", label: "Full Stack" },
  { value: "ai_ml", label: "AI/ML" },
  { value: "database", label: "Database" },
];
const SCALES = [4, 5, 10] as const;

const choiceClass = (active: boolean) =>
  cn(
    "h-14 rounded-full px-6 text-[20px] font-medium transition-[background-color,color,box-shadow] duration-150 active:scale-[0.97]",
    active
      ? "bg-[var(--color-accent)] text-white"
      : "bg-[var(--color-bg-secondary)] text-[var(--color-text-primary)] shadow-[inset_0_0_0_1px_var(--color-border)] hover:bg-[var(--color-bg-subtle)]"
  );

export function BoothStart() {
  const router = useRouter();
  const [targetRole, setTargetRole] = useState<BoothTargetRole | null>(null);
  const [gpa, setGpa] = useState("");
  const [scale, setScale] = useState<number>(4);
  const [firstName, setFirstName] = useState("");
  const [busy, setBusy] = useState<"quick" | "full" | null>(null);
  const [error, setError] = useState<string | null>(null);

  // A new visitor starts clean: nothing the previous person did may show.
  useEffect(() => {
    clearAllClientState();
  }, []);

  const gpaNumber = gpa.trim() === "" ? NaN : Number(gpa);
  const gpaValid = Number.isFinite(gpaNumber) && gpaNumber >= 0 && gpaNumber <= scale;
  const quickReady = targetRole !== null && gpaValid;

  async function begin(path: "quick" | "full") {
    if (busy) return;
    if (path === "quick" && !quickReady) return;
    setBusy(path);
    setError(null);
    try {
      const visit = startBoothVisit(path, path === "quick" ? (targetRole ?? undefined) : undefined);
      const name = firstName.trim();
      const response = await createBoothGuest({
        visit_id: visit.visit_id,
        role: "candidate",
        path,
        ...(path === "quick" ? { target_role: targetRole!, gpa: gpaNumber, gpa_scale: scale } : {}),
        ...(name ? { first_name: name } : {}),
      });
      saveBoothSession("candidate", response);
      activateBoothRole("candidate");
      router.push(path === "quick" ? "/dashboard/student/interview/prep" : "/onboarding");
    } catch (caught) {
      setError(authErrorMessage(caught));
      setBusy(null);
    }
  }

  return (
    <main className="flex min-h-screen flex-col bg-[var(--color-bg-primary)] px-8 py-10 text-[var(--color-text-primary)] md:px-16">
      <BrandLogo imageClassName="h-10" />
      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center gap-10 py-8">
        <h1 className="text-balance text-center text-[44px] font-semibold leading-[1.05] tracking-[-0.025em] md:text-[72px]">
          Get interviewed by AI. Then hire yourself.
        </h1>

        <div className="grid gap-6 md:grid-cols-2">
          <Button
            size="lg"
            className="h-24 text-[26px]"
            disabled={!quickReady}
            loading={busy === "quick"}
            onClick={() => begin("quick")}
          >
            Quick tour, about 7 min
          </Button>
          <Button
            size="lg"
            variant="secondary"
            className="h-24 text-[26px]"
            disabled={busy !== null}
            loading={busy === "full"}
            onClick={() => begin("full")}
          >
            Full experience, 25 to 35 min
          </Button>
        </div>

        <section aria-labelledby="booth-role" className="flex flex-col gap-3">
          <h2 id="booth-role" className="text-[24px] font-medium">
            Pick a role
          </h2>
          <div className="flex flex-wrap gap-3">
            {ROLES.map((role) => (
              <button
                key={role.value}
                type="button"
                aria-pressed={targetRole === role.value}
                className={choiceClass(targetRole === role.value)}
                onClick={() => setTargetRole(role.value)}
              >
                {role.label}
              </button>
            ))}
          </div>
        </section>

        <div className="flex flex-wrap items-end gap-x-12 gap-y-6">
          <div className="flex flex-wrap items-center gap-4">
            <label htmlFor="booth-gpa" className="text-[24px] font-medium">
              GPA
            </label>
            <input
              id="booth-gpa"
              inputMode="decimal"
              autoComplete="off"
              value={gpa}
              onChange={(event) => setGpa(event.target.value)}
              placeholder="3.2"
              aria-invalid={gpa.trim() !== "" && !gpaValid}
              className="h-14 w-32 rounded-control border border-[var(--color-border)] bg-[var(--color-bg-primary)] px-4 text-[24px] outline-none focus:border-[var(--color-accent)] focus:shadow-[var(--shadow-focus)] aria-[invalid=true]:border-rose-500"
            />
            <span className="text-[20px] text-[var(--color-text-secondary)]">out of</span>
            <div role="group" aria-label="GPA scale" className="flex gap-2">
              {SCALES.map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={scale === value}
                  className={cn(choiceClass(scale === value), "w-16 px-0")}
                  onClick={() => setScale(value)}
                >
                  {value}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <label htmlFor="booth-first-name" className="text-[24px] font-medium">
              First name (optional)
            </label>
            <input
              id="booth-first-name"
              autoComplete="off"
              maxLength={40}
              value={firstName}
              onChange={(event) => setFirstName(event.target.value)}
              className="h-14 w-64 rounded-control border border-[var(--color-border)] bg-[var(--color-bg-primary)] px-4 text-[24px] outline-none focus:border-[var(--color-accent)] focus:shadow-[var(--shadow-focus)]"
            />
          </div>
        </div>

        {error ? (
          <p role="alert" className="rounded-control bg-rose-500/10 px-5 py-4 text-[20px] text-rose-700 dark:text-rose-300">
            {error}
          </p>
        ) : null}

        <p className="text-[20px] leading-[1.4] text-[var(--color-text-secondary)]">
          The camera checks only that one face is present, an AI grades your answers, and we keep your answers and score for
          today.{" "}
          <Link href="/privacy" className="text-[var(--color-accent-ink)] underline underline-offset-4">
            What we store
          </Link>
        </p>
      </div>
      <p className="text-center text-[16px] text-[var(--color-text-secondary)]">
        <Link href="/signup" className="hover:underline">
          See the normal signup page
        </Link>
      </p>
    </main>
  );
}
