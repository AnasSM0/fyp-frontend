"use client";

import { CheckCircle2, CornerDownRight, MessageSquareQuote, XCircle } from "lucide-react";
import type { CandidateTranscript, TranscriptItem } from "@/lib/api/types";
import { codingSplit, hiddenTestsLabel } from "@/lib/coding-split";
import { cn } from "@/lib/utils";

function Meter({ label, value }: { label: string; value: number | null | undefined }) {
  return (
    <div className="rounded-[10px] bg-[var(--color-bg-secondary)] p-3">
      <div className="text-[10px] font-bold uppercase tracking-widest text-[var(--color-text-muted)]">{label}</div>
      <div className="mt-1 text-[18px] font-bold text-[var(--color-text-primary)]">{value == null ? "-" : Math.round(value)}</div>
    </div>
  );
}

/** Communication and confidence summary, labelled with how it was produced. */
export function CommunicationSummary({ summary }: { summary: CandidateTranscript["communication_summary"] }) {
  return (
    <div className="rounded-[14px] border border-[var(--color-border)] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[15px] font-bold text-[var(--color-text-primary)]">Communication &amp; confidence</h3>
        {summary.confidence_label && (
          <span className="rounded-full bg-[var(--color-accent-light)] px-3 py-1 text-[12px] font-bold capitalize text-[var(--color-accent)]">
            {summary.confidence_label}
          </span>
        )}
      </div>
      <div className="grid gap-2 sm:grid-cols-4">
        <Meter label="AI communication" value={summary.ai_communication_score} />
        <Meter label="Confidence" value={summary.confidence_score} />
        <Meter label="Clarity" value={summary.clarity_score} />
        <Meter label="Structure" value={summary.structure_score} />
      </div>
      <p className="mt-2 text-[11px] text-[var(--color-text-muted)]">
        {summary.method}. Based on {summary.answers_analysed} written answer(s).
      </p>
    </div>
  );
}

function TranscriptEntry({ item }: { item: TranscriptItem }) {
  const analysis = item.communication_analysis;
  const run = item.verified_run_result;
  const coding = codingSplit(item);
  return (
    <article className={cn("rounded-[14px] border border-[var(--color-border)] p-4", item.kind === "follow_up" && "ml-6 border-dashed")}>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-[var(--color-text-muted)]">
        {item.kind === "follow_up" ? (
          <span className="inline-flex items-center gap-1 text-[var(--color-accent)]">
            <CornerDownRight className="h-3.5 w-3.5" /> Follow-up
          </span>
        ) : (
          <span>Question {item.order}</span>
        )}
        <span>· {item.category.replaceAll("_", " ")}</span>
        {item.score != null && <span className="ml-auto text-[13px] text-[var(--color-text-primary)]">{Math.round(item.score)}/100</span>}
      </div>
      <p className="text-[14px] font-semibold leading-6 text-[var(--color-text-primary)]">{item.question_text}</p>
      {item.answer_text && (
        <blockquote className="mt-3 whitespace-pre-wrap border-l-2 border-[var(--color-accent)] pl-3 text-[13px] leading-6 text-[var(--color-text-secondary)]">
          {item.answer_text}
        </blockquote>
      )}
      {item.code_text && (
        <pre className="mt-3 max-h-72 overflow-auto rounded-[10px] bg-[#0f1117] p-3 text-[12px] leading-5 text-slate-100">
          <code>{item.code_text}</code>
        </pre>
      )}
      {run && (
        <div className={cn("mt-2 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-bold", run.passed_count === run.total_count ? "bg-emerald-500/10 text-emerald-700" : "bg-amber-500/10 text-amber-700")}>
          {run.passed_count === run.total_count ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
          Server-verified tests: {run.passed_count}/{run.total_count} passed ({run.runtime_ms} ms)
        </div>
      )}
      {coding && (
        <p data-testid="coding-split" className="mt-2 text-[12px] font-semibold text-[var(--color-text-secondary)] tabular-nums">
          {hiddenTestsLabel(coding)}
          {coding.aiPart !== null && <> · AI part {coding.aiPart}/100</>}
        </p>
      )}
      {item.feedback && <p className="mt-3 text-[13px] leading-6 text-[var(--color-text-secondary)]"><span className="font-bold">AI evaluation: </span>{item.feedback}</p>}
      {analysis.analyzed && (
        <div className="mt-3 flex flex-wrap gap-3 text-[12px] text-[var(--color-text-muted)]">
          <span>Confidence {analysis.confidence_score}</span>
          <span>Clarity {analysis.clarity_score}</span>
          <span>Structure {analysis.structure_score}</span>
          {item.duration_seconds != null && <span>{Math.round(item.duration_seconds / 60)} min</span>}
        </div>
      )}
      {!!analysis.hedging_quotes?.length && (
        <p className="mt-2 flex gap-1.5 text-[12px] italic text-[var(--color-text-muted)]">
          <MessageSquareQuote className="h-3.5 w-3.5 shrink-0" /> Hedging: &ldquo;{analysis.hedging_quotes[0]}&rdquo;
        </p>
      )}
    </article>
  );
}

export function TranscriptView({ transcript }: { transcript: CandidateTranscript }) {
  return (
    <div className="space-y-4">
      <CommunicationSummary summary={transcript.communication_summary} />
      {transcript.items.map((item) => (
        <TranscriptEntry key={item.question_id} item={item} />
      ))}
    </div>
  );
}
