"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { AdminPage, AdminState, AdminTable, Column, Pill } from "@/components/admin/admin-ui";
import {
  adminErrorMessage,
  AdminUserRow,
  formatDateTime,
  listAdminUsers,
  setAdminUserStatus,
} from "@/lib/api/admin-service";
import { BackendUserRole } from "@/lib/api/types";

export default function AdminUsersPage() {
  const [rows, setRows] = useState<AdminUserRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [role, setRole] = useState<BackendUserRole | "">("");
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  // Only the newest list request may update the table, so a slow earlier load cannot overwrite a search or a status change.
  const latestRequest = useRef(0);

  const load = useCallback((nextRole: BackendUserRole | "", nextQuery: string) => {
    const requestId = ++latestRequest.current;
    setError(null);
    listAdminUsers({ role: nextRole, q: nextQuery })
      .then((result) => {
        if (requestId !== latestRequest.current) return;
        setRows(result.items);
        setTotal(result.total);
      })
      .catch((requestError) => {
        if (requestId === latestRequest.current) setError(adminErrorMessage(requestError));
      });
  }, []);

  useEffect(() => {
    load(role, "");
    // Role filter reloads at once; the email search waits for submit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role]);

  const onSearch = (event: FormEvent) => {
    event.preventDefault();
    load(role, query);
  };

  const toggle = async (user: AdminUserRow) => {
    const enabling = !user.is_active;
    const reason = enabling ? undefined : window.prompt(`Reason for disabling ${user.email}?`) ?? undefined;
    if (!enabling && reason === undefined) return;
    setBusyId(user.id);
    // A list load still in flight was started before this change; drop its response.
    latestRequest.current += 1;
    try {
      const updated = await setAdminUserStatus(user.id, enabling, reason);
      setRows((current) => current?.map((row) => (row.id === updated.id ? updated : row)) ?? null);
    } catch (requestError) {
      setError(adminErrorMessage(requestError));
    } finally {
      setBusyId(null);
    }
  };

  const columns: Column<AdminUserRow>[] = [
    { header: "Email", cell: (row) => <span className="font-medium">{row.email}</span> },
    { header: "Name / company", cell: (row) => row.display_name ?? "-" },
    { header: "Role", cell: (row) => <Pill tone="neutral">{row.is_booth_guest ? `${row.role} (booth)` : row.role}</Pill> },
    { header: "Status", cell: (row) => <Pill tone={row.is_active ? "good" : "bad"}>{row.is_active ? "Active" : "Disabled"}</Pill> },
    { header: "Joined", cell: (row) => formatDateTime(row.created_at) },
    {
      header: "Action",
      cell: (row) =>
        row.role === "admin" ? (
          <span className="text-[var(--color-text-muted)]">-</span>
        ) : (
          <button
            type="button"
            disabled={busyId === row.id}
            onClick={() => void toggle(row)}
            className="rounded-full px-3 py-1 text-[12px] font-medium shadow-[inset_0_0_0_1px_var(--color-border)] transition-colors hover:bg-[var(--color-bg-subtle)] disabled:opacity-50"
          >
            {row.is_active ? "Disable" : "Enable"}
          </button>
        ),
    },
  ];

  return (
    <AdminPage title="User management" description="Every account on the platform. Disabling an account signs the user out and blocks login; each change is written to the activity log.">
      <form onSubmit={onSearch} className="flex flex-wrap items-center gap-3">
        <label className="sr-only" htmlFor="role-filter">Role</label>
        <select
          id="role-filter"
          value={role}
          onChange={(event) => setRole(event.target.value as BackendUserRole | "")}
          className="h-10 rounded-[10px] border border-[var(--color-border)] bg-[var(--color-card)] px-3 text-[14px]"
        >
          <option value="">All roles</option>
          <option value="candidate">Candidates</option>
          <option value="recruiter">Recruiters</option>
          <option value="admin">Admins</option>
        </select>
        <label className="sr-only" htmlFor="email-search">Search email</label>
        <input
          id="email-search"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search by email"
          className="h-10 min-w-[240px] rounded-[10px] border border-[var(--color-border)] bg-[var(--color-card)] px-3 text-[14px]"
        />
        <button type="submit" className="h-10 rounded-full bg-[var(--color-accent)] px-4 text-[14px] font-medium text-white">
          Search
        </button>
        {rows && <span className="text-[13px] text-[var(--color-text-muted)]">{total} account(s)</span>}
      </form>
      <AdminState error={error} loading={!rows && !error} empty={rows?.length === 0} />
      {rows && rows.length > 0 && <AdminTable rows={rows} columns={columns} rowKey={(row) => row.id} />}
    </AdminPage>
  );
}
