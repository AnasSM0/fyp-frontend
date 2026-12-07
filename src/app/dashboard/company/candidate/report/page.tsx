"use client";

import { useEffect, useState } from "react";
import { Printer } from "lucide-react";
import { IntegrityEvidenceList, VerifiedSkillChips } from "@/components/dashboard/assessment-evidence";
import { IntegrityFlagList } from "@/components/dashboard/integrity-flags";
import { CommunicationSummary } from "@/components/dashboard/transcript-view";
import {
  getCandidateTranscript,
  getRecruiterCandidate,
  recruiterMarketplaceErrorMessage,
} from "@/lib/api/recruiter-marketplace-service";
import type { CandidateTranscript, RecruiterCandidateProfile } from "@/lib/api/types";
import { providerStatusText } from "@/lib/candidate-view-adapters";
import { codingSplit, hiddenTestsLabel } from "@/lib/coding-split";

function CodingSplitLine({ item }: { item: CandidateTranscript["items"][number] }) {
  const coding = codingSplit(item);
  if (!coding) return null;
  return (
    <p className="text-[12px] text-slate-600">
      {hiddenTestsLabel(coding)}
      {coding.aiPart !== null && <> · AI part {coding.aiPart}/100</>}
    </p>
  );
}

/** One-page technical report (proposal §5), printable to PDF from the browser. */
export default function CandidateTechnicalReportPage() {
  const [candidate, setCandidate] = useState<RecruiterCandidateProfile | null>(null);
  const [transcript, setTranscript] = useState<CandidateTranscript | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("candidateId");
    if (!id) {
      setError("No candidate selected.");
      return;
    }
    Promise.all([getRecruiterCandidate(id), getCandidateTranscript(id)])
      .then(([profile, fullTranscript]) => {
        setCandidate(profile);
        setTranscript(fullTranscript);
      })
      .catch((requestError) => setError(recruiterMarketplaceErrorMessage(requestError)));
  }, []);

  if (error) return <p className="p-8 text-[14px] text-red-600">{error}</p>;
  if (!candidate || !transcript) return <p className="p-8 text-[14px] text-[var(--color-text-muted)]">Preparing report…</p>;

  const report = candidate.latest_report;
  const providerLine = providerStatusText(
    report?.provider_metadata ? { provider: "", model: "", ...report.provider_metadata } : undefined
  );
  const codeItems = transcript.items.filter((item) => item.code_text).slice(0, 2);

  return (
    <main className="mx-auto max-w-[820px] bg-white px-8 py-8 text-[13px] leading-6 text-slate-800 print:max-w-none print:px-0 print:py-0">
      <div className="mb-6 flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <div className="text-[11px] font-bold text-slate-500">HirdUp verified technical report</div>
          <h1 className="text-[26px] font-bold text-slate-900">{candidate.full_name ?? "Candidate"}</h1>
          {providerLine && (
            <p data-testid="provider-line" className="text-[12px] text-slate-500">
              {providerLine}
            </p>
          )}
          <p className="text-slate-600">
            {candidate.target_role} · {candidate.degree ?? ""} {candidate.university ? `· ${candidate.university}` : ""}
          </p>
        </div>
        <div className="text-right">
          <div className="text-[40px] font-bold leading-none text-slate-900">{Math.round(candidate.verified_score ?? 0)}</div>
          <div className="text-[11px] text-slate-500">Verified Score · 70% AI + 30% GPA</div>
          <button
            type="button"
            onClick={() => window.print()}
            className="mt-3 inline-flex items-center gap-2 rounded-[8px] bg-slate-900 px-3 py-2 text-[12px] font-bold text-white print:hidden"
          >
            <Printer className="h-4 w-4" /> Download PDF
          </button>
        </div>
      </div>

      <section className="mb-5">
        <h2 className="mb-1 text-[15px] font-bold text-slate-900">Summary</h2>
        <p>{report?.summary}</p>
      </section>

      <section className="mb-5 grid gap-4 sm:grid-cols-2">
        <div>
          <h2 className="mb-1 text-[15px] font-bold text-slate-900">Strengths</h2>
          <ul className="list-disc pl-5">{(report?.strengths ?? []).slice(0, 4).map((item) => <li key={item}>{item}</li>)}</ul>
        </div>
        <div>
          <h2 className="mb-1 text-[15px] font-bold text-slate-900">Areas for improvement</h2>
          <ul className="list-disc pl-5">{(report?.growth_areas ?? []).slice(0, 4).map((item) => <li key={item}>{item}</li>)}</ul>
        </div>
      </section>

      <section className="mb-5">
        <h2 className="mb-2 text-[15px] font-bold text-slate-900">Skills verified in the assessment</h2>
        <VerifiedSkillChips skills={report?.verified_skills} />
      </section>

      <section className="mb-5">
        <CommunicationSummary summary={transcript.communication_summary} />
      </section>

      {codeItems.length > 0 && (
        <section className="mb-5">
          <h2 className="mb-2 text-[15px] font-bold text-slate-900">Code written during the assessment</h2>
          {codeItems.map((item) => (
            <div key={item.question_id} className="mb-3">
              <p className="font-semibold">{item.question_text}</p>
              <pre className="mt-1 overflow-hidden whitespace-pre-wrap rounded-[8px] bg-slate-100 p-3 text-[11px] leading-4 text-slate-800">{item.code_text}</pre>
              {item.verified_run_result && (
                <p className="text-[12px] text-slate-600">
                  Server-verified tests: {item.verified_run_result.passed_count}/{item.verified_run_result.total_count} passed
                </p>
              )}
              <CodingSplitLine item={item} />
              {item.feedback && <p className="text-[12px] text-slate-600">AI review: {item.feedback}</p>}
            </div>
          ))}
        </section>
      )}

      <section>
        <h2 className="mb-2 text-[15px] font-bold text-slate-900">Integrity review</h2>
        <IntegrityFlagList eventsByType={report?.integrity_flags} className="mb-3" />
        <IntegrityEvidenceList evidence={report?.integrity_evidence} />
      </section>
    </main>
  );
}
