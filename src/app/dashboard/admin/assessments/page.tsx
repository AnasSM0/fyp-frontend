"use client";

import { AdminPage, AdminState, AdminTable, Column, Pill } from "@/components/admin/admin-ui";
import { useAdminList } from "@/components/admin/use-admin-list";
import { AdminAssessmentRow, formatDateTime, listAdminAssessments } from "@/lib/api/admin-service";

const columns: Column<AdminAssessmentRow>[] = [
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
  { header: "Status", cell: (row) => <Pill tone={row.status === "completed" || row.status === "submitted" ? "good" : "neutral"}>{row.status.replaceAll("_", " ")}</Pill> },
  { header: "Questions", cell: (row) => row.total_questions },
  { header: "Started", cell: (row) => formatDateTime(row.started_at) },
  { header: "Finished", cell: (row) => formatDateTime(row.finished_at) },
  { header: "Verified score", cell: (row) => (row.verified_score == null ? "-" : Math.round(row.verified_score)) },
  { header: "Report", cell: (row) => (row.verified_score == null ? "-" : <Pill tone={row.published ? "good" : "neutral"}>{row.published ? "Published" : "Private"}</Pill>) },
];

export default function AdminAssessmentsPage() {
  const { rows, error, loading } = useAdminList(listAdminAssessments);
  return (
    <AdminPage title="Assessments and reports" description="Every AI skill assessment session, its status, and the verified score of the generated report.">
      <AdminState error={error} loading={loading} empty={rows?.length === 0} />
      {rows && rows.length > 0 && <AdminTable rows={rows} columns={columns} rowKey={(row) => row.id} />}
    </AdminPage>
  );
}
