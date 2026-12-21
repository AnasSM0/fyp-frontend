"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, ExternalLink, FolderOpen, ShieldCheck } from "lucide-react";
import { Breadcrumbs } from "@/components/dashboard/breadcrumbs";
import { getCandidateProfile } from "@/lib/api/profile-service";
import { getLatestEvaluationReport } from "@/lib/api/evaluation-service";
import type { CandidateProfile, EvaluationReportDetail } from "@/lib/api/types";

/** Portfolio links from the profile plus the project evidence the AI evaluator recorded. */
export default function StudentProjectsPage() {
  const [profile, setProfile] = useState<CandidateProfile | null>(null);
  const [report, setReport] = useState<EvaluationReportDetail | null>(null);

  useEffect(() => {
    getCandidateProfile().then(setProfile).catch(() => setProfile(null));
    getLatestEvaluationReport().then(setReport).catch(() => setReport(null));
  }, []);

  const links = profile
    ? [
        { label: "Portfolio", href: profile.portfolio_url },
        { label: "LinkedIn", href: profile.linkedin_url },
        { label: "Resume", href: profile.resume_url },
      ].filter((link): link is { label: string; href: string } => Boolean(link.href))
    : [];
  const projectQuality = (report?.report_json.project_quality ?? null) as { summary?: string; limitations?: string[] } | null;

  return (
    <div className="mx-auto w-full max-w-[1000px] px-4 py-8 md:px-8">
      <Breadcrumbs backHref="/dashboard/student" items={[{ label: "Student Dashboard", href: "/dashboard/student" }, { label: "Projects / Portfolio" }]} />
      <h1 className="text-[30px] font-bold text-[var(--color-text-primary)]">Projects &amp; Portfolio</h1>
      <p className="mt-2 max-w-2xl text-[15px] text-[var(--color-text-secondary)]">
        What recruiters can open from your profile, and how the AI evaluator read your project evidence.
      </p>

      <section className="mt-6 rounded-[18px] border border-[var(--color-border)] bg-[var(--color-card)] p-6">
        <h2 className="mb-3 flex items-center gap-2 text-[16px] font-bold text-[var(--color-text-primary)]"><FolderOpen className="h-5 w-5 text-[var(--color-accent)]" /> Links</h2>
        {links.length === 0 ? (
          <p className="text-[13px] text-[var(--color-text-secondary)]">No portfolio links yet.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {links.map((link) => (
              <a key={link.label} href={link.href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-[10px] border border-[var(--color-border)] px-3 py-2 text-[13px] font-bold text-[var(--color-accent)]">
                {link.label} <ExternalLink className="h-3.5 w-3.5" />
              </a>
            ))}
          </div>
        )}
        <Link href="/onboarding" className="mt-4 inline-flex items-center gap-2 text-[13px] font-bold text-[var(--color-accent)]">
          Update links <ArrowRight className="h-4 w-4" />
        </Link>
      </section>

      <section className="mt-6 rounded-[18px] border border-[var(--color-border)] bg-[var(--color-card)] p-6">
        <h2 className="mb-3 flex items-center gap-2 text-[16px] font-bold text-[var(--color-text-primary)]"><ShieldCheck className="h-5 w-5 text-[var(--color-accent)]" /> Project evidence in your report</h2>
        {projectQuality?.summary ? (
          <>
            <p className="text-[14px] leading-7 text-[var(--color-text-secondary)]">{projectQuality.summary}</p>
            {!!projectQuality.limitations?.length && (
              <ul className="mt-3 list-disc pl-5 text-[13px] text-[var(--color-text-secondary)]">
                {projectQuality.limitations.map((item) => <li key={item}>{item}</li>)}
              </ul>
            )}
          </>
        ) : (
          <p className="text-[13px] text-[var(--color-text-secondary)]">Complete an assessment to see how your project evidence was evaluated.</p>
        )}
      </section>
    </div>
  );
}
