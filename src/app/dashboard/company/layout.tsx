"use client";

import Link from "next/link";
import { ReactNode, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart2,
  Bookmark,
  Briefcase,
  LayoutDashboard,
  LogOut,
  Search,
  Settings,
  Trophy,
} from "lucide-react";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { DashboardNavItem, MobileDashboardNav } from "@/components/dashboard/mobile-dashboard-nav";
import { cn } from "@/lib/utils";
import { BrandLogo } from "@/components/brand-logo";
import { GlassBar } from "@/components/ui/glass-bar";
import { NotificationBell } from "@/components/dashboard/notification-bell";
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

function initialsOf(name: string) {
  const parts = name.trim().split(/\s+/).filter((part) => /^[\p{L}\p{N}]/u.test(part));
  if (parts.length === 0) return "?";
  return parts.slice(0, 2).map((part) => part[0]).join("").toUpperCase();
}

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
  const pageTitle = NAV.find(({ href }) => isActive(pathname, href))?.label ?? "Company portal";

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

  return (
    <>
      <a
        href="#app-main"
        className="sr-only z-[200] rounded-full bg-[var(--color-accent)] px-4 py-2 text-[14px] font-medium text-white focus:not-sr-only focus:fixed focus:left-4 focus:top-3"
      >
        Skip to content
      </a>
      <aside className="fixed left-0 top-0 z-50 hidden h-screen w-[248px] border-r border-[var(--color-border-subtle)] bg-[var(--color-bg-secondary)] md:block">
        <div className="flex h-full flex-col p-4">
          <Link href="/dashboard/company" className="mb-6 flex flex-col gap-1 rounded-[8px] px-3 py-2">
            <BrandLogo imageClassName="h-7" />
            <span className="text-[12px] text-[var(--color-text-muted)]">Company portal</span>
          </Link>

          <nav className="flex flex-1 flex-col gap-0.5">
            {NAV.map(({ href, icon: Icon, label }) => {
              const active = isActive(pathname, href);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "group flex h-9 items-center gap-2.5 rounded-[8px] px-3 text-[14px] transition-colors duration-150",
                    active
                      ? "bg-[var(--color-bg-primary)] font-medium text-[var(--color-text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.06)] dark:bg-[#2C2C2E]"
                      : "text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)]"
                  )}
                >
                  <Icon
                    className={cn("h-4 w-4 shrink-0", active ? "text-[var(--color-accent-ink)]" : "text-[var(--color-text-secondary)]")}
                    strokeWidth={1.5}
                  />
                  <span className="truncate">{label}</span>
                  {label === "Requests / Invites" && pendingInvites > 0 && (
                    <span className="ml-auto font-mono text-[12px] text-[var(--color-text-secondary)]" aria-label={`${pendingInvites} pending`}>
                      {pendingInvites}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>

          <div className="border-t border-[var(--color-border)] pt-4">
          <Link
            href="/dashboard/company/settings"
            className="mb-1 flex items-center gap-2.5 rounded-[8px] px-3 py-2 transition-colors duration-150 hover:bg-[var(--color-bg-subtle)]"
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] bg-[var(--color-bg-subtle)] text-[11px] font-medium text-[var(--color-text-secondary)] shadow-[inset_0_0_0_1px_var(--color-border)]">
              {companyName ? initialsOf(companyName) : "Co"}
            </span>
            <div className="min-w-0">
              <span className="block truncate text-[13px] font-medium text-[var(--color-text-primary)]">{companyName ?? "Your company"}</span>
              <span className="text-[12px] text-[var(--color-text-muted)]">Company settings</span>
            </div>
          </Link>
          {boothVisit?.candidate && (
            <button
              type="button"
              onClick={() => {
                if (activateBoothRole("candidate")) router.push("/dashboard/student/requests");
              }}
              className="mb-2 flex h-11 w-full items-center justify-center rounded-full bg-[var(--color-bg-primary)] px-4 text-[17px] font-medium text-[var(--color-text-primary)] shadow-[inset_0_0_0_1px_var(--color-border)] transition-[transform,background-color] duration-150 hover:bg-[var(--color-bg-subtle)] active:scale-[0.97]"
            >
              Back to my candidate view
            </button>
          )}
          <NextVisitorButton className="mb-2" />
          <button
            type="button"
            onClick={() => {
              logout();
              router.replace(signOutPath());
            }}
            className="flex h-9 w-full items-center gap-2.5 rounded-[8px] px-3 text-left text-[14px] text-[var(--color-text-secondary)] transition-colors duration-150 hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
          >
            <LogOut className="h-4 w-4 text-[var(--color-text-muted)]" strokeWidth={1.5} />
            Sign Out
          </button>
          </div>
        </div>
      </aside>

      <div className="min-h-screen md:ml-[248px]">
        <GlassBar as="header" className="fixed left-0 right-0 top-0 z-40 flex h-16 items-center justify-between px-4 md:left-[248px] md:px-8">
          <div className="flex items-center gap-3">
            <MobileDashboardNav
              nav={NAV}
              title="HirdUp"
              subtitle="Company portal"
              homeHref="/dashboard/company"
              onSignOut={() => {
                logout();
                router.replace(signOutPath());
              }}
            />
            <span className="text-[15px] font-medium text-[var(--color-text-primary)]">{pageTitle}</span>
          </div>
          <div className="flex items-center gap-3">
            <ThemeToggle />
            <NotificationBell />
            <Link
              href="/dashboard/company/settings"
              aria-label="Open settings"
              className="hidden h-9 w-9 items-center justify-center rounded-[8px] text-[var(--color-text-secondary)] transition-colors duration-150 hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)] sm:flex"
            >
              <Settings className="h-[18px] w-[18px]" strokeWidth={1.5} />
            </Link>
          </div>
        </GlassBar>

        <div id="app-main" tabIndex={-1} className="pt-16 outline-none">{children}</div>
      </div>
      <IdleGuard />
    </>
  );
}
