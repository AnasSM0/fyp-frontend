import { ClipboardList, ListChecks, Send, type LucideIcon } from "lucide-react";

const FACTS: { icon: LucideIcon; title: string; body: string }[] = [
  {
    icon: ClipboardList,
    title: "One interview",
    body: "Written, code and chat questions set for the role and level you choose.",
  },
  {
    icon: ListChecks,
    title: "Every answer marked",
    body: "Every answer gets a mark and the reason for it.",
  },
  {
    icon: Send,
    title: "Requests, not applications",
    body: "Recruiters find you by your marked answers and ask you to interview. You accept or decline.",
  },
];

/** Three plain facts in hairline-divided columns. No cards. */
export function Facts() {
  return (
    <section id="features" className="scroll-mt-16 border-t border-[var(--color-border-subtle)] px-5 md:px-8">
      <h2 className="sr-only">What HirdUp does</h2>
      <ul className="mx-auto grid max-w-[1080px] divide-y divide-[var(--color-border-subtle)] md:grid-cols-3 md:divide-x md:divide-y-0">
        {FACTS.map(({ icon: Icon, title, body }) => (
          <li key={title} className="py-6 md:px-8 md:py-7 md:first:pl-0 md:last:pr-0">
            <h3 className="flex items-center gap-2 text-[15px] font-semibold leading-[1.4] tracking-[-0.01em] text-[var(--color-text-primary)]">
              <Icon className="h-4 w-4 shrink-0 text-[var(--color-text-muted)]" strokeWidth={1.75} aria-hidden />
              {title}
            </h3>
            <p className="mt-1.5 max-w-[36ch] text-[14px] leading-[1.5] text-[var(--color-text-secondary)]">{body}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
