import { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function AdminPage({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto flex w-full max-w-[1120px] flex-col gap-6 px-4 py-8 md:px-8">
      <div>
        <h1 className="text-[28px] font-semibold text-[var(--color-text-primary)]">{title}</h1>
        <p className="mt-2 text-[15px] text-[var(--color-text-secondary)]">{description}</p>
      </div>
      {children}
    </main>
  );
}

export function AdminStat({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="rounded-[14px] border border-[var(--color-border)] bg-[var(--color-card)] p-5">
      <p className="text-[13px] font-medium text-[var(--color-text-muted)]">{label}</p>
      <p className="mt-2 text-[28px] font-semibold text-[var(--color-text-primary)]">{value}</p>
      {detail && <p className="mt-1 text-[12px] text-[var(--color-text-secondary)]">{detail}</p>}
    </div>
  );
}

export function AdminState({ error, loading, empty }: { error: string | null; loading: boolean; empty: boolean }) {
  if (error) return <p className="text-[14px] text-red-600" role="alert">{error}</p>;
  if (loading) return <p className="text-[14px] text-[var(--color-text-muted)]">Loading…</p>;
  if (empty) return <p className="text-[14px] text-[var(--color-text-muted)]">No records yet.</p>;
  return null;
}

export interface Column<T> {
  header: string;
  cell: (row: T) => ReactNode;
  className?: string;
}

export function AdminTable<T>({ rows, columns, rowKey }: { rows: T[]; columns: Column<T>[]; rowKey: (row: T) => string }) {
  return (
    <div className="overflow-x-auto rounded-[14px] border border-[var(--color-border)] bg-[var(--color-card)]">
      <table className="w-full min-w-[720px] text-left text-[13px]">
        <thead>
          <tr className="border-b border-[var(--color-border)] text-[12px] font-medium text-[var(--color-text-muted)]">
            {columns.map((column) => (
              <th key={column.header} scope="col" className={cn("px-4 py-3 font-semibold", column.className)}>
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)} className="border-b border-[var(--color-border-subtle)] last:border-0">
              {columns.map((column) => (
                <td key={column.header} className={cn("px-4 py-3 align-top text-[var(--color-text-primary)]", column.className)}>
                  {column.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pill({ tone, children }: { tone: "good" | "bad" | "neutral"; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2 py-0.5 text-[12px] font-medium",
        tone === "good" && "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
        tone === "bad" && "bg-red-500/15 text-red-700 dark:text-red-300",
        tone === "neutral" && "bg-[var(--color-bg-subtle)] text-[var(--color-text-secondary)]"
      )}
    >
      {children}
    </span>
  );
}
