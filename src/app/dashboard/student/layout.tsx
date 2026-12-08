"use client";

import Link from "next/link";
import { ReactNode, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  BarChart2,
  ClipboardList,
  Eye,
  FolderOpen,
  Inbox,
  LayoutDashboard,
  LogOut,
  Search,
  Settings,
} from "lucide-react";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { DashboardNavItem, MobileDashboardNav } from "@/components/dashboard/mobile-dashboard-nav";
import { cn } from "@/lib/utils";
import { useMarketplaceStore } from "@/store/useMarketplaceStore";
import { canUseProfileDemoFallback, getCandidateProfile } from "@/lib/api/profile-service";
import { canUseCandidateInvitesDemoFallback, getCandidateInvites } from "@/lib/api/invite-service";
import { BrandLogo } from "@/components/brand-logo";
import { GlassBar } from "@/components/ui/glass-bar";
import { NotificationBell } from "@/components/dashboard/notification-bell";
import { AuthGuard } from "@/components/auth/auth-guard";
import { logout } from "@/lib/api/auth-service";
import { IdleGuard } from "@/components/booth/idle-guard";
import { NextVisitorButton } from "@/components/booth/next-visitor-button";
import { useBoothVisit } from "@/lib/booth/use-booth-visit";
import { signOutPath } from "@/lib/booth/visit";

const NAV: DashboardNavItem[] = [
  { href: "/dashboard/student", icon: LayoutDashboard, label: "Dashboard" },
  { href: "/dashboard/student/interview/prep", icon: ClipboardList, label: "Assessment" },
  { href: "/dashboard/student/results", icon: BarChart2, label: "Results" },
  { href: "/dashboard/student/visibility", icon: Eye, label: "Profile Visibility" },
  { href: "/dashboard/student/requests", icon: Inbox, label: "Recruiter Requests" },
  { href: "/dashboard/student/activity", icon: Activity, label: "Activity" },
  { href: "/dashboard/student/projects", icon: FolderOpen, label: "Projects / Portfolio" },
  { href: "/dashboard/student/settings", icon: Settings, label: "Settings" },
];

function initialsOf(name: string) {
  const parts = name.trim().split(/\s+/).filter((part) => /^[\p{L}\p{N}]/u.test(part));
  if (parts.length === 0) return "?";
  return parts.slice(0, 2).map((part) => part[0]).join("").toUpperCase();
}

function isActive(pathname: string, href: string) {
  if (href === "/dashboard/student/interview/prep") {
    return pathname.startsWith("/dashboard/student/interview");
  }
  if (href === "/dashboard/student") return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function StudentLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGuard role="candidate">
      <StudentShell>{children}</StudentShell>
    </AuthGuard>
  );
}

function StudentShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const isFocusedAssessment = pathname === "/dashboard/student/interview";
  const boothVisit = useBoothVisit();
  const [query, setQuery] = useState("");
  const { invites } = useMarketplaceStore();
  const [profileName, setProfileName] = useState("Candidate");
  const [backendPendingCount, setBackendPendingCount] = useState<number | null>(null);
  const [usingDemoFallback, setUsingDemoFallback] = useState(false);
  const pendingCount =
    backendPendingCount ??
    (usingDemoFallback ? invites.filter((invite) => invite.status === "pending").length : 0);

  useEffect(() => {
    let cancelled = false;

    async function loadShellData() {
      if (isFocusedAssessment) return;
      const [profileResult, invitesResult] = await Promise.allSettled([
        getCandidateProfile(),
        getCandidateInvites(),
      ]);
      if (cancelled) return;

      if (profileResult.status === "fulfilled") {
        setProfileName(profileResult.value.full_name || "Candidate");
      } else if (canUseProfileDemoFallback(profileResult.reason)) {
        setUsingDemoFallback(true);
      }

      if (invitesResult.status === "fulfilled") {
        setBackendPendingCount(
          invitesResult.value.items.filter((invite) => invite.status === "pending").length
        );
      } else if (canUseCandidateInvitesDemoFallback(invitesResult.reason)) {
        setUsingDemoFallback(true);
      } else {
        setBackendPendingCount(0);
      }
    }

    loadShellData();

    return () => {
      cancelled = true;
    };
  }, [isFocusedAssessment]);

  const handleSearch = (event: React.FormEvent) => {
    event.preventDefault();
    const suffix = query.trim() ? `?query=${encodeURIComponent(query.trim())}` : "";
    router.push(`/dashboard/student/activity${suffix}`);
  };

  if (isFocusedAssessment) {
    return (
      <div className="h-dvh overflow-hidden bg-[var(--color-bg-primary)] text-[var(--color-text-primary)]">
        {children}
        {boothVisit && (
          <div className="fixed bottom-4 left-4 z-[60] w-44">
            <NextVisitorButton />
          </div>
        )}
        <IdleGuard />
      </div>
    );
  }

  return (
    <>
      <a
        href="#app-main"
        className="sr-only z-[200] rounded-full bg-[var(--color-accent)] px-4 py-2 text-[14px] font-medium text-white focus:not-sr-only focus:fixed focus:left-4 focus:top-3"
      >
        Skip to content
      </a>
      <aside className="fixed left-0 top-0 z-50 hidden h-dvh w-[248px] flex-col overflow-hidden border-r border-[var(--color-border-subtle)] bg-[var(--color-bg-secondary)] md:flex">
        <div className="flex h-full flex-col p-4">
          <Link href="/dashboard/student" className="mb-6 flex flex-col gap-1 rounded-[8px] px-3 py-2">
            <BrandLogo imageClassName="h-7" />
            <span className="text-[12px] text-[var(--color-text-muted)]">Student portal</span>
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
                  {label === "Recruiter Requests" && pendingCount > 0 && (
                    <span className="ml-auto font-mono text-[12px] text-[var(--color-text-secondary)]" aria-label={`${pendingCount} pending`}>
                      {pendingCount}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>

          <div className="border-t border-[var(--color-border)] pt-4">
            <Link href="/dashboard/student/settings" className="mb-1 flex items-center gap-2.5 rounded-[8px] px-3 py-2 transition-colors duration-150 hover:bg-[var(--color-bg-subtle)]">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--color-bg-subtle)] text-[11px] font-medium text-[var(--color-text-secondary)] shadow-[inset_0_0_0_1px_var(--color-border)]">
                {initialsOf(profileName)}
              </span>
              <div className="min-w-0">
                <div className="truncate text-[13px] font-medium text-[var(--color-text-primary)]">{profileName}</div>
                <div className="text-[12px] text-[var(--color-text-muted)]">Profile settings</div>
              </div>
            </Link>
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

      <div className="h-dvh overflow-hidden bg-[var(--color-bg-primary)] md:ml-[248px]">
        <GlassBar as="header" scrollTarget="app-main" className="fixed left-0 right-0 top-0 z-40 flex h-16 items-center justify-between px-4 md:left-[248px] md:px-8">
          <div className="flex items-center gap-3">
            <MobileDashboardNav
              nav={NAV}
              title="HirdUp"
              subtitle="Student portal"
              homeHref="/dashboard/student"
              onSignOut={() => {
                logout();
                router.replace(signOutPath());
              }}
            />
            <form onSubmit={handleSearch} role="search" className="hidden h-9 w-72 items-center gap-2 rounded-full bg-[var(--color-bg-secondary)] px-3.5 focus-within:shadow-[var(--shadow-focus)] md:flex">
              <Search className="h-4 w-4 text-[var(--color-text-muted)]" strokeWidth={1.5} />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                type="search"
                name="q"
                aria-label="Search activity and requests"
                className="w-full border-none bg-transparent text-[14px] outline-none placeholder:text-[var(--color-text-muted)]"
                placeholder="Search activity or requests"
              />
            </form>
          </div>
          <div className="flex items-center gap-2 md:gap-3">
            <ThemeToggle />
            <NotificationBell />
            <Link
              href="/dashboard/student/settings"
              aria-label="Open settings"
              className="flex h-9 w-9 items-center justify-center rounded-[8px] text-[var(--color-text-secondary)] transition-colors duration-150 hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
            >
              <Settings className="h-[18px] w-[18px]" strokeWidth={1.5} />
            </Link>
          </div>
        </GlassBar>

        <main id="app-main" tabIndex={-1} className="h-dvh min-h-0 scroll-pt-16 overflow-y-auto pt-16 outline-none">{children}</main>
      </div>
      <IdleGuard />
    </>
  );
}
