import type { ReactNode } from "react";

/** Label and value rows for a properties panel. Labels sit in a 92px column. */
export function PropertyList({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-[92px_minmax(0,1fr)] gap-x-3 gap-y-2.5 text-[13px]">
      {items.map((item) => (
        <div key={item.label} className="contents">
          <dt className="text-[var(--color-text-muted)]">{item.label}</dt>
          <dd className="min-w-0 break-words text-[var(--color-text-primary)]">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
