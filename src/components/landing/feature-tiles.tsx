import { EyeOff, Search } from "lucide-react";
import { Reveal } from "@/components/ui/reveal";

const tile = "flex flex-col overflow-hidden rounded-tile bg-[var(--color-bg-secondary)] p-7 md:p-9";
const tileTitle = "text-[24px] font-semibold leading-[1.15] tracking-[-0.02em] md:text-[28px]";
const tileBody = "mt-3 max-w-[28rem] text-[17px] leading-[1.47] text-[var(--color-text-secondary)]";

/** Feature tiles in varied sizes, each showing the thing it describes. */
export function FeatureTiles() {
  return (
    <div className="grid gap-4 md:grid-cols-3 md:grid-rows-[auto_auto]">
      <Reveal className="md:col-span-2">
        <div className={`${tile} h-full`}>
          <h3 className={tileTitle}>Recruiters search by meaning</h3>
          <p className={tileBody}>
            They describe the person they need in plain words. HirdUp ranks published profiles by how well the evidence fits.
          </p>
          <div className="mt-8 rounded-[18px] bg-[var(--color-card)] p-4 shadow-[inset_0_0_0_1px_var(--color-border-subtle)]">
            <div className="flex items-center gap-2 text-[15px]">
              <Search className="h-4 w-4 shrink-0 text-[var(--color-text-secondary)]" strokeWidth={1.75} aria-hidden />
              <span className="truncate">Backend intern who knows FastAPI and Postgres</span>
            </div>
            <ul className="mt-3 divide-y divide-[var(--color-border-subtle)] border-t border-[var(--color-border-subtle)]">
              {[
                { name: "Usman Tariq", detail: "Backend, FAST NUCES", match: 91 },
                { name: "Candidate #A41C07", detail: "Backend, NUST", match: 86 },
              ].map((row) => (
                <li key={row.name} className="flex items-center justify-between gap-3 py-3 text-[14px]">
                  <div className="min-w-0">
                    <div className="truncate font-medium">{row.name}</div>
                    <div className="text-[13px] text-[var(--color-text-secondary)]">{row.detail}</div>
                  </div>
                  <span className="shrink-0 font-medium tabular-nums">{row.match}% match</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Reveal>

      <Reveal className="md:row-span-2" delay={60}>
        <div className={`${tile} h-full`}>
          <h3 className={tileTitle}>Anonymous until they ask</h3>
          <p className={tileBody}>Hide your name from search. Recruiters see your evidence first and your name once they send a request.</p>
          <div className="mt-auto pt-10">
            <div className="flex flex-col items-center rounded-[18px] bg-[var(--color-card)] px-5 py-8 text-center shadow-[inset_0_0_0_1px_var(--color-border-subtle)]">
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--color-bg-secondary)]">
                <EyeOff className="h-6 w-6 text-[var(--color-text-secondary)]" strokeWidth={1.5} aria-hidden />
              </span>
              <div className="mt-4 text-[17px] font-semibold tabular-nums">Candidate #E8FB69</div>
              <div className="text-[14px] text-[var(--color-text-secondary)]">Name shown after a request</div>
              <div className="mt-5 text-[40px] font-semibold leading-none tracking-[-0.02em] tabular-nums">88</div>
              <div className="text-[13px] text-[var(--color-text-secondary)]">Verified score</div>
            </div>
          </div>
        </div>
      </Reveal>

      <Reveal className="md:col-span-2" delay={120}>
        <div className={`${tile} h-full md:flex-row md:items-center md:justify-between md:gap-10`}>
          <div>
            <h3 className={tileTitle}>Requests, not applications</h3>
            <p className={tileBody}>Every request names the role, the salary range and the interview window before you say yes.</p>
          </div>
          <div className="mt-8 shrink-0 text-left md:mt-0 md:text-right">
            <div className="text-[34px] font-semibold leading-none tracking-[-0.02em] tabular-nums md:text-[40px]">PKR 150,000</div>
            <div className="mt-2 text-[14px] text-[var(--color-text-secondary)]">up to 200,000 / month, remote Fridays</div>
          </div>
        </div>
      </Reveal>
    </div>
  );
}
