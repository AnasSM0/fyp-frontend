import { AlertTriangle, BadgeCheck } from "lucide-react";
import type { IntegrityEvidence, VerifiedSkill } from "@/lib/api/types";
import { cn } from "@/lib/utils";

const LEVEL_STYLE: Record<VerifiedSkill["level"], string> = {
  advanced: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  proficient: "border-[var(--color-accent-border)] bg-[var(--color-accent-light)] text-[var(--color-accent)]",
  developing: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
};

/** Skills the AI evaluator saw demonstrated, each linked to the questions that evidence it. */
export function VerifiedSkillChips({ skills }: { skills: VerifiedSkill[] | undefined }) {
  if (!skills?.length) {
    return <p className="text-[13px] text-[var(--color-text-muted)]">No assessment-verified skills yet.</p>;
  }
  return (
    <div className="flex flex-wrap gap-2">
      {skills.map((skill) => (
        <span
          key={skill.skill}
          title={`Score ${Math.round(skill.score)} across ${skill.evidence_question_ids.length} answer(s)`}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-bold",
            LEVEL_STYLE[skill.level] ?? LEVEL_STYLE.developing
          )}
        >
          <BadgeCheck className="h-3.5 w-3.5" />
          {skill.skill}
          <span className="font-semibold opacity-70">· {skill.level}</span>
        </span>
      ))}
    </div>
  );
}

const TYPE_LABEL: Record<IntegrityEvidence["type"], string> = {
  FAST_RESPONSE_ANOMALY: "Answer speed",
  PASTE_HEAVY: "Pasted content",
  CODE_SIMILARITY: "Similar to another candidate",
  AI_TEXT_PATTERN: "AI-style writing",
};

/** Server-side integrity signals: evidence for a human reviewer, not a verdict. */
export function IntegrityEvidenceList({ evidence }: { evidence: IntegrityEvidence[] | undefined }) {
  if (!evidence?.length) {
    return <p className="text-[13px] text-[var(--color-text-muted)]">No integrity signals were raised by server-side analysis.</p>;
  }
  return (
    <div className="space-y-2">
      {evidence.map((item, index) => (
        <div
          key={`${item.type}-${item.question_id ?? index}`}
          className="flex gap-3 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-3"
        >
          <AlertTriangle
            className={cn(
              "mt-0.5 h-4 w-4 shrink-0",
              item.severity === "high" ? "text-red-500" : item.severity === "medium" ? "text-amber-500" : "text-[var(--color-text-muted)]"
            )}
          />
          <div>
            <div className="text-[12px] font-bold uppercase tracking-widest text-[var(--color-text-muted)]">
              {TYPE_LABEL[item.type] ?? item.type} · {item.severity}
            </div>
            <p className="mt-1 text-[13px] leading-5 text-[var(--color-text-secondary)]">{item.explanation}</p>
          </div>
        </div>
      ))}
      <p className="text-[11px] text-[var(--color-text-muted)]">Signals are for review and are not proof of misconduct.</p>
    </div>
  );
}
