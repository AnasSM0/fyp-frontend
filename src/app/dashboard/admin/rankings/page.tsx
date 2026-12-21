"use client";

import { AdminPage, AdminState, AdminTable, Column, Pill } from "@/components/admin/admin-ui";
import { useAdminList } from "@/components/admin/use-admin-list";
import { AdminRankingRow, listAdminRankings } from "@/lib/api/admin-service";

const score = (value: number) => Math.round(value);

const columns: Column<AdminRankingRow>[] = [
  { header: "#", cell: (row) => <span className="font-mono">{row.rank}</span> },
  {
    header: "Candidate",
    cell: (row) => (
      <div>
        <p className="font-medium">{row.candidate_name ?? "-"}</p>
        <p className="text-[12px] text-[var(--color-text-muted)]">{row.candidate_email ?? ""}</p>
      </div>
    ),
  },
  { header: "Target role", cell: (row) => row.target_role ?? "-" },
  { header: "AI test", cell: (row) => score(row.ai_test_score) },
  { header: "GPA (0-100)", cell: (row) => score(row.academic_score) },
  { header: "Integrity", cell: (row) => score(row.integrity_score) },
  { header: "Verified", cell: (row) => <span className="font-semibold">{score(row.verified_score)}</span> },
  { header: "Visible", cell: (row) => <Pill tone={row.published ? "good" : "neutral"}>{row.published ? "Published" : "Private"}</Pill> },
];

export default function AdminRankingsPage() {
  const { rows, error, loading } = useAdminList(listAdminRankings);
  return (
    <AdminPage
      title="Ranking records"
      description="All evaluation reports ordered by Verified Score = 0.70 × AI test + 0.30 × GPA − integrity penalty. Only published reports reach recruiters."
    >
      <AdminState error={error} loading={loading} empty={rows?.length === 0} />
      {rows && rows.length > 0 && <AdminTable rows={rows} columns={columns} rowKey={(row) => row.report_id} />}
    </AdminPage>
  );
}
