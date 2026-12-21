import { Search } from "lucide-react";
import { Chip } from "@/components/ui/chip";
import { ListGroup, ListRow } from "@/components/ui/list";
import { MarkTicks } from "@/components/ui/mark-ticks";
import { StatusGlyph } from "@/components/ui/status-glyph";
import { cn } from "@/lib/utils";

/** Sample rows only. Anonymous IDs, no names or photos. */
const ROWS = [
  { id: "HU-0482", role: "Backend Developer", level: "mid", skills: ["REST", "PostgreSQL", "Python"], score: 82 },
  { id: "HU-0391", role: "Full Stack Developer", level: "mid", skills: ["React", "Node.js"], score: 79 },
  { id: "HU-0517", role: "Backend Developer", level: "junior", skills: ["FastAPI", "SQL"], score: 76 },
  { id: "HU-0266", role: "Backend Developer", level: "junior", skills: ["Go", "PostgreSQL"], score: 76 },
  { id: "HU-0158", role: "Backend Developer", level: "mid", skills: ["Django", "Redis"], score: 75 },
];

const FILTER = "inline-flex h-[26px] items-center rounded-[6px] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-2.5 text-[12.5px] text-[var(--color-text-primary)]";

/**
 * The recruiter's search list, drawn in code with sample data, fading into the page.
 * Nothing in it is interactive. Phones get three rows of glyph, ID, role and score.
 */
export function ProductPicture() {
  return (
    <figure
      aria-label="Sample recruiter search results"
      className="relative overflow-hidden rounded-t-[12px] border border-b-0 border-[var(--color-border)] bg-[var(--color-surface)] md:max-h-[330px]"
    >
      <div className="flex items-center gap-2 border-b border-[var(--color-border-subtle)] px-3 py-2.5 md:px-4">
        <div className="flex h-[30px] min-w-0 max-w-[420px] flex-1 items-center gap-2 rounded-[6px] border border-[var(--color-border)] bg-[var(--color-bg-primary)] px-2.5 text-[13px] text-[var(--color-text-primary)]">
          <Search className="h-3.5 w-3.5 shrink-0 text-[var(--color-text-muted)]" strokeWidth={1.75} aria-hidden />
          <span className="truncate">backend postgres REST APIs</span>
        </div>
        <span className={cn(FILTER, "hidden sm:inline-flex")}>Score 75+</span>
        <span className={cn(FILTER, "hidden sm:inline-flex")}>Backend</span>
        <Chip className="ml-auto">Sample</Chip>
      </div>

      <ListGroup status="published" label="Published" count={ROWS.length}>
        {ROWS.map((row, i) => (
          <ListRow
            key={row.id}
            selected={i === 0}
            className={cn("h-11 md:px-1", i >= 3 && "hidden md:flex")}
            actions={
              <span
                aria-hidden
                className="hidden h-[26px] items-center rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 text-[12.5px] font-medium text-[var(--color-text-primary)] lg:inline-flex"
              >
                Invite to Interview
              </span>
            }
          >
            <StatusGlyph status="published" decorative />
            <span className="w-[60px] shrink-0 font-mono text-[12px] text-[var(--color-text-secondary)]">{row.id}</span>
            <span className="min-w-0 flex-1 truncate font-medium text-[var(--color-text-primary)]">
              {row.role} <span className="font-normal text-[var(--color-text-muted)]">{row.level}</span>
            </span>
            <span className="hidden w-[210px] shrink-0 gap-1 overflow-hidden md:flex">
              {row.skills.map((skill) => (
                <Chip key={skill}>{skill}</Chip>
              ))}
            </span>
            <MarkTicks score={row.score} className="hidden sm:inline-flex" />
            <span className="w-6 shrink-0 text-right font-medium tabular-nums text-[var(--color-text-primary)]">{row.score}</span>
          </ListRow>
        ))}
      </ListGroup>

      <div
        data-allow-gradient
        aria-hidden
        className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-linear-to-b from-transparent to-[var(--color-bg-primary)] md:h-24"
      />
    </figure>
  );
}
