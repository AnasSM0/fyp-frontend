"use client";

import { useEffect, useState } from "react";
import { OfflineGradingMarker } from "@/components/dashboard/offline-grading-marker";
import { BoothBoardResponse, getBoothBoard } from "@/lib/api/booth-service";

const REFRESH_MS = 10_000;

const RISK_LABEL: Record<string, string> = {
  clean: "Integrity clear",
  low: "Low integrity risk",
  moderate: "Moderate integrity risk",
  high: "High integrity risk",
};

export function BoothBoard() {
  const [board, setBoard] = useState<BoothBoardResponse | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const next = await getBoothBoard();
        if (active) setBoard(next);
      } catch {
        // Keep showing the last data: a failed poll must not blank the TV.
      }
    };
    void load();
    const timer = setInterval(() => void load(), REFRESH_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  return (
    <main className="min-h-screen bg-[var(--color-bg-primary)] px-12 py-10 text-[var(--color-text-primary)]">
      <header className="flex items-end justify-between gap-8 border-b border-[var(--color-border)] pb-6">
        <h1 className="text-[56px] font-semibold leading-none tracking-tight">Today&apos;s top candidates</h1>
        <p className="text-[36px] font-medium leading-none text-[var(--color-accent-ink)]" data-testid="board-visitors">
          {board ? `${board.visitors_today} visitors today` : "Loading"}
        </p>
      </header>

      {board && board.entries.length === 0 ? (
        <p className="mt-16 text-[40px] text-[var(--color-text-secondary)]">
          No scores yet. Be the first to finish an interview.
        </p>
      ) : (
        <ol className="mt-6 divide-y divide-[var(--color-border-subtle)]" aria-label="Ranked visitors">
          {(board?.entries ?? []).map((entry) => (
            <li key={entry.rank} className="grid grid-cols-[96px_1fr_auto] items-center gap-6 py-4">
              <span className="text-[48px] font-semibold tabular-nums text-[var(--color-text-secondary)]">
                {entry.rank}
              </span>
              <div className="min-w-0">
                <p className="truncate text-[40px] font-semibold leading-tight">{entry.display_name}</p>
                <p className="mt-1 flex flex-wrap items-center gap-3 text-[24px] text-[var(--color-text-secondary)]">
                  <span>{entry.role_label}</span>
                  <span aria-hidden="true">·</span>
                  <span>{RISK_LABEL[entry.integrity_risk] ?? `${entry.integrity_risk} integrity risk`}</span>
                  {entry.graded_offline && <OfflineGradingMarker className="!px-4 !py-1 !text-[22px]" />}
                </p>
              </div>
              <span className="text-[64px] font-semibold tabular-nums text-[var(--color-verified)]">
                {Math.round(entry.verified_score)}
              </span>
            </li>
          ))}
        </ol>
      )}
    </main>
  );
}
