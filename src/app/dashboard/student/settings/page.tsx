"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, GraduationCap, UserRound } from "lucide-react";
import { Breadcrumbs } from "@/components/dashboard/breadcrumbs";
import { AnonymityToggle } from "@/components/dashboard/anonymity-toggle";
import { getCandidateProfile, profileErrorMessage, updateCandidateProfile } from "@/lib/api/profile-service";
import type { CandidateAvailabilityStatus, CandidateProfile } from "@/lib/api/types";
import { cn } from "@/lib/utils";

const AVAILABILITY: { value: CandidateAvailabilityStatus; label: string }[] = [
  { value: "open", label: "Open to bids" },
  { value: "interviewing", label: "Interviewing" },
  { value: "paused", label: "Paused" },
];

export default function StudentSettingsPage() {
  const [profile, setProfile] = useState<CandidateProfile | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    getCandidateProfile()
      .then(setProfile)
      .catch((error) => setMessage(profileErrorMessage(error)));
  }, []);

  const setAvailability = async (value: CandidateAvailabilityStatus) => {
    setMessage(null);
    try {
      setProfile(await updateCandidateProfile({ availability_status: value }));
    } catch (error) {
      setMessage(profileErrorMessage(error));
    }
  };

  return (
    <div className="mx-auto w-full max-w-[900px] px-4 py-8 md:px-8">
      <Breadcrumbs backHref="/dashboard/student" items={[{ label: "Student Dashboard", href: "/dashboard/student" }, { label: "Settings" }]} />
      <h1 className="text-[30px] font-bold text-[var(--color-text-primary)]">Settings</h1>
      {message && <p className="mt-2 text-[13px] text-red-600">{message}</p>}

      {profile && (
        <>
          <section className="mt-6 rounded-[18px] border border-[var(--color-border)] bg-[var(--color-card)] p-6">
            <h2 className="mb-1 flex items-center gap-2 text-[16px] font-bold text-[var(--color-text-primary)]">
              <UserRound className="h-5 w-5 text-[var(--color-accent)]" /> Availability
            </h2>
            <p className="mb-4 text-[13px] text-[var(--color-text-secondary)]">Recruiters see this on your profile and in their filters.</p>
            <div className="flex flex-wrap gap-2">
              {AVAILABILITY.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => void setAvailability(option.value)}
                  className={cn(
                    "rounded-full border px-4 py-2 text-[13px] font-bold",
                    profile.availability_status === option.value
                      ? "border-[var(--color-accent)] bg-[var(--color-accent)] text-white"
                      : "border-[var(--color-border)] text-[var(--color-text-secondary)]"
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </section>

          <AnonymityToggle />

          <section className="mt-6 flex flex-col gap-3 rounded-[18px] border border-[var(--color-border)] bg-[var(--color-card)] p-6 md:flex-row md:items-center md:justify-between">
            <div className="flex gap-3">
              <GraduationCap className="mt-0.5 h-5 w-5 text-[var(--color-accent)]" />
              <div>
                <h2 className="text-[16px] font-bold text-[var(--color-text-primary)]">Profile and GPA</h2>
                <p className="text-[13px] text-[var(--color-text-secondary)]">
                  {profile.target_role ?? "No target role"} · GPA {profile.gpa ?? "-"}
                  {profile.gpa_scale ? ` / ${profile.gpa_scale}` : ""}. Changing your GPA re-scores your reports.
                </p>
              </div>
            </div>
            <Link href="/onboarding" className="inline-flex items-center gap-2 rounded-[10px] border border-[var(--color-border)] px-4 py-2.5 text-[13px] font-bold text-[var(--color-text-primary)]">
              Edit profile <ArrowRight className="h-4 w-4" />
            </Link>
          </section>
        </>
      )}
    </div>
  );
}
