"use client";

import { useEffect, useState } from "react";
import { AdminPage, AdminStat, AdminState } from "@/components/admin/admin-ui";
import { adminErrorMessage, AdminOverview, getAdminOverview } from "@/lib/api/admin-service";

function sum(values: Record<string, number>) {
  return Object.values(values).reduce((total, value) => total + value, 0);
}

function breakdown(values: Record<string, number>) {
  const parts = Object.entries(values).map(([key, value]) => `${value} ${key.replaceAll("_", " ")}`);
  return parts.length ? parts.join(" · ") : "none yet";
}

export default function AdminOverviewPage() {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getAdminOverview()
      .then(setData)
      .catch((requestError) => setError(adminErrorMessage(requestError)));
  }, []);

  return (
    <AdminPage title="Platform overview" description="Live counts of users, assessments, reports, searches and bids across HirdUp.">
      <AdminState error={error} loading={!data && !error} empty={false} />
      {data && (
        <>
          <section className="grid gap-4 md:grid-cols-4">
            <AdminStat label="Candidates" value={String(data.users.candidate ?? 0)} />
            <AdminStat label="Recruiters" value={String(data.users.recruiter ?? 0)} />
            <AdminStat label="Active accounts" value={String(data.active_users)} detail={`${data.disabled_users} disabled`} />
            <AdminStat label="Administrators" value={String(data.users.admin ?? 0)} />
          </section>
          <section className="grid gap-4 md:grid-cols-4">
            <AdminStat label="Assessments" value={String(sum(data.assessments))} detail={breakdown(data.assessments)} />
            <AdminStat label="Reports" value={String(data.reports_total)} detail={`${data.reports_published} published`} />
            <AdminStat
              label="Average verified score"
              value={data.average_verified_score == null ? "-" : String(Math.round(data.average_verified_score))}
            />
            <AdminStat label="Recruiter searches" value={String(data.searches_total)} />
          </section>
          <section className="grid gap-4 md:grid-cols-2">
            <AdminStat label="Bids / interview requests" value={String(sum(data.invites))} detail={breakdown(data.invites)} />
            <AdminStat
              label="Metered AI calls"
              value={String(data.ai_calls_total)}
              detail={`${data.ai_calls_failed} failed (recorded in booth mode)`}
            />
          </section>
        </>
      )}
    </AdminPage>
  );
}
