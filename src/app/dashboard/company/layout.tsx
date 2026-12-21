"use client";

import { ReactNode, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart2,
  Bookmark,
  Briefcase,
  LayoutDashboard,
  Search,
  Settings,
  Trophy,
} from "lucide-react";
import { DashboardNavItem } from "@/components/dashboard/mobile-dashboard-nav";
import { AppShell } from "@/components/shell/app-shell";
import { getCompanyProfile, getRecruiterDashboardSummary } from "@/lib/api/recruiter-marketplace-service";
import { AuthGuard } from "@/components/auth/auth-guard";
import { logout } from "@/lib/api/auth-service";
import { IdleGuard } from "@/components/booth/idle-guard";
import { NextVisitorButton } from "@/components/booth/next-visitor-button";
import { useBoothVisit } from "@/lib/booth/use-booth-visit";
import { activateBoothRole, signOutPath } from "@/lib/booth/visit";

const NAV: DashboardNavItem[] = [
  { href: "/dashboard/company", icon: LayoutDashboard, label: "Dashboard" },
  { href: "/dashboard/company/search", icon: Search, label: "Discover" },
  { href: "/dashboard/company/leaderboard", icon: Trophy, label: "Leaderboard" },
  { href: "/dashboard/company/saved", icon: Bookmark, label: "Shortlist" },
  { href: "/dashboard/company/offers", icon: Briefcase, label: "Requests / Invites" },
  { href: "/dashboard/company/analytics", icon: BarChart2, label: "Analytics" },
  { href: "/dashboard/company/settings", icon: Settings, label: "Settings" },
];

function isActive(pathname: string, href: string) {
  if (href === "/dashboard/company") return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function CompanyLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGuard role="recruiter">
      <CompanyShell>{children}</CompanyShell>
    </AuthGuard>
  );
}

function CompanyShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [pendingInvites, setPendingInvites] = useState(0);
  const [companyName, setCompanyName] = useState<string | null>(null);
  const boothVisit = useBoothVisit();

  useEffect(() => {
    let cancelled = false;
    getCompanyProfile()
      .then((profile) => {
        if (!cancelled) setCompanyName(profile.company_name?.trim() || null);
      })
      .catch(() => {
        if (!cancelled) setCompanyName(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadPendingCount() {
      try {
        const summary = await getRecruiterDashboardSummary();
        if (!cancelled) setPendingInvites(summary.pending_requests_count);
      } catch {
        if (!cancelled) setPendingInvites(0);
      }
    }
    void loadPendingCount();
    return () => {
      cancelled = true;
    };
  }, [pathname]);

  const signOut = () => {
    logout();
    router.replace(signOutPath());
  };

  return (
    <>
      <AppShell
        portalLabel="Company portal"
        homeHref="/dashboard/company"
        nav={NAV}
        counts={{ "Requests / Invites": pendingInvites }}
        isActive={isActive}
        account={{ name: companyName ?? "Your company", href: "/dashboard/company/settings", caption: "Company settings" }}
        search={{
          placeholder: "Search",
          ariaLabel: "Search candidates",
          onSubmit: (q) =>
            router.push(q ? "/dashboard/company/search?query=" + encodeURIComponent(q) : "/dashboard/company/search"),
        }}
        onSignOut={signOut}
        footerExtra={
          <>
            {boothVisit?.candidate && (
              <button
                type="button"
                onClick={() => {
                  if (activateBoothRole("candidate")) router.push("/dashboard/student/requests");
                }}
                className="flex h-[38px] w-full items-center justify-center rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 text-[13px] font-medium text-[var(--color-text-primary)] transition-[transform,background-color] duration-150 ease-[var(--ease-out)] hover:bg-[var(--color-bg-subtle)] active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100"
              >
                Back to my candidate view
              </button>
            )}
            <NextVisitorButton />
          </>
        }
        settingsHref="/dashboard/company/settings"
      >
        {children}
      </AppShell>
      <IdleGuard />
    </>
  );
}
