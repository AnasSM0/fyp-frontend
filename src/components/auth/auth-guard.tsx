"use client";

import { ReactNode, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { getApiToken, getStoredApiUser } from "@/lib/api/auth";
import { BackendUserRole } from "@/lib/api/types";
import { appConfig } from "@/lib/config";

const DASHBOARD_FOR_ROLE: Record<BackendUserRole, string> = {
  candidate: "/dashboard/student",
  recruiter: "/dashboard/company",
  admin: "/dashboard/admin",
};

type GuardState = "checking" | "allowed";

/**
 * Client-side gate for a portal. The token lives in localStorage, so this
 * cannot run in Next.js middleware; the backend still enforces every role
 * check, this only keeps signed-out users and the wrong role out of the UI.
 */
export function AuthGuard({ role, children }: { role: BackendUserRole; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useState<GuardState>("checking");

  useEffect(() => {
    const token = getApiToken();
    const user = getStoredApiUser();

    if (!token || !user) {
      // An explicit offline rehearsal (NEXT_PUBLIC_DEMO_FALLBACK=true) may browse without a session.
      if (appConfig.demoFallbackEnabled) {
        setState("allowed");
        return;
      }
      router.replace(`/login?next=${encodeURIComponent(pathname)}`);
      return;
    }

    if (user.role !== role) {
      router.replace(DASHBOARD_FOR_ROLE[user.role]);
      return;
    }

    setState("allowed");
  }, [pathname, role, router]);

  if (state !== "allowed") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--color-bg-primary)]">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-[var(--color-border)] border-t-[var(--color-accent)]" />
      </div>
    );
  }

  return <>{children}</>;
}
