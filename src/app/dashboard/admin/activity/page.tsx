"use client";

import { useState } from "react";
import { AdminPage, AdminState, AdminTable, Column, Pill } from "@/components/admin/admin-ui";
import { useAdminList } from "@/components/admin/use-admin-list";
import { AdminActivityRow, formatDateTime, listAdminActivity } from "@/lib/api/admin-service";

const columns: Column<AdminActivityRow>[] = [
  { header: "When", cell: (row) => formatDateTime(row.created_at) },
  { header: "Event", cell: (row) => <Pill tone={row.event_type.startsWith("admin.") ? "bad" : "neutral"}>{row.event_type}</Pill> },
  {
    header: "Details",
    cell: (row) => (
      <div className="max-w-[380px]">
        <p className="font-medium">{row.title}</p>
        <p className="text-[12px] text-[var(--color-text-secondary)]">{row.description}</p>
      </div>
    ),
  },
  { header: "Account", cell: (row) => row.user_email ?? "-" },
  { header: "Actor", cell: (row) => row.actor_email ?? "system" },
];

export default function AdminActivityPage() {
  const [adminOnly, setAdminOnly] = useState(false);
  const { rows, error, loading } = useAdminList(() => listAdminActivity(adminOnly), [adminOnly]);
  return (
    <AdminPage title="Activity log" description="Platform events (assessments, reports, publishing, bids) and every administrator action.">
      <label className="flex w-fit items-center gap-2 text-[14px] text-[var(--color-text-secondary)]">
        <input type="checkbox" checked={adminOnly} onChange={(event) => setAdminOnly(event.target.checked)} />
        Administrator actions only
      </label>
      <AdminState error={error} loading={loading} empty={rows?.length === 0} />
      {rows && rows.length > 0 && <AdminTable rows={rows} columns={columns} rowKey={(row) => row.id} />}
    </AdminPage>
  );
}
