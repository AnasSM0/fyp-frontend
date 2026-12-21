"use client";

import { AdminPage, AdminState, AdminTable, Column, Pill } from "@/components/admin/admin-ui";
import { useAdminList } from "@/components/admin/use-admin-list";
import { AdminSearchRow, formatDateTime, listAdminSearches } from "@/lib/api/admin-service";

const columns: Column<AdminSearchRow>[] = [
  { header: "When", cell: (row) => formatDateTime(row.created_at) },
  { header: "Recruiter", cell: (row) => row.recruiter_email ?? "-" },
  { header: "Query", cell: (row) => <span className="line-clamp-2 max-w-[360px]">{row.query || "(filters only)"}</span> },
  { header: "Results", cell: (row) => row.result_count },
  { header: "Mode", cell: (row) => <Pill tone={row.fallback_mode_used ? "neutral" : "good"}>{row.fallback_mode_used ? "keyword fallback" : "semantic"}</Pill> },
  { header: "Embedding model", cell: (row) => <span className="text-[12px]">{row.model}</span> },
];

export default function AdminSearchesPage() {
  const { rows, error, loading } = useAdminList(listAdminSearches);
  return (
    <AdminPage title="Matching records" description="Recruiter semantic searches with the number of matched candidates and the embedding model used.">
      <AdminState error={error} loading={loading} empty={rows?.length === 0} />
      {rows && rows.length > 0 && <AdminTable rows={rows} columns={columns} rowKey={(row) => row.id} />}
    </AdminPage>
  );
}
