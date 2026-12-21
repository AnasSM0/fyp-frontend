import { PUBLISH_MIN_VERIFIED_SCORE } from "@/lib/config";
import { ReportPreview } from "./report-preview";

const STEPS = [
  {
    title: "Answer real questions",
    body: "Written, code and chat-style questions picked for your target role and level. Every answer is kept as evidence.",
  },
  {
    title: "Get a score you can explain",
    body: "Each answer is marked against a rubric, so the score out of 100 comes with the reasons behind it.",
  },
  {
    title: "Publish when you are ready",
    body: `Score ${PUBLISH_MIN_VERIFIED_SCORE} or more to publish your profile. Hide your name until a recruiter asks, if you prefer.`,
  },
  {
    title: "Let recruiters come to you",
    body: "Recruiters search by meaning and send interview requests with the role and salary range. You accept or decline.",
  },
];

/** How a score is earned: a plain four-step list next to a compact results panel. */
export function HowScored() {
  return (
    <section id="how-it-works" className="scroll-mt-16 border-t border-[var(--color-border-subtle)] px-5 py-16 md:px-8 md:py-24">
      <div className="mx-auto grid max-w-[1080px] gap-10 md:grid-cols-[minmax(0,1fr)_minmax(0,460px)] md:gap-16">
        <div>
          <h2 className="text-[28px] font-semibold leading-[1.15] tracking-[-0.025em] md:text-headline">How a score is earned</h2>
          <p className="mt-3 max-w-[44ch] text-[17px] leading-[1.5] text-[var(--color-text-secondary)]">
            Four steps, from your first answer to a recruiter&apos;s request.
          </p>
          <ol className="mt-8 border-t border-[var(--color-border-subtle)]">
            {STEPS.map((step, i) => (
              <li key={step.title} className="flex gap-4 border-b border-[var(--color-border-subtle)] py-4">
                <span className="w-4 shrink-0 text-[15px] leading-[1.4] tabular-nums text-[var(--color-text-muted)]">{i + 1}</span>
                <div className="min-w-0">
                  <h3 className="text-[15px] font-semibold leading-[1.4] tracking-[-0.01em]">{step.title}</h3>
                  <p className="mt-1 max-w-[52ch] text-[14px] leading-[1.5] text-[var(--color-text-secondary)]">{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
        <div className="md:pt-2">
          <ReportPreview />
        </div>
      </div>
    </section>
  );
}
