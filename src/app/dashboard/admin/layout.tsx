"use client";

import Link from "next/link";
import { ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Activity, ClipboardList, LayoutDashboard, LogOut, Search, Trophy, Users } from "lucide-react";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { DashboardNavItem, MobileDashboardNav } from "@/components/dashboard/mobile-dashboard-nav";
import { cn } from "@/lib/utils";
import { BrandLogo } from "@/components/brand-logo";
import { GlassBar } from "@/components/ui/glass-bar";
import { AuthGuard } from "@/components/auth/auth-guard";
import { logout } from "@/lib/api/auth-service";
import { getStoredApiUser } from "@/lib/api/auth";

const NAV: DashboardNavItem[] = [
  { href: "/dashboard/admin", icon: LayoutDashboard, label: "Overview" },
  { href: "/dashboard/admin/users", icon: Users, label: "Users" },
  { href: "/dashboard/admin/assessments", icon: ClipboardList, label: "Assessments" },
  { href: "/dashboard/admin/rankings", icon: Trophy, label: "Rankings" },
  { href: "/dashboard/admin/searches", icon: Search, label: "Searches" },
  { href: "/dashboard/admin/activity", icon: Activity, label: "Activity log" },
];

function isActive(pathname: string, href: string) {
  if (href === "/dashboard/admin") return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGuard role="admin">
      <AdminShell>{children}</AdminShell>
    </AuthGuard>
  );
}

function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const email = getStoredApiUser()?.email ?? "Administrator";
  const pageTitle = NAV.find(({ href }) => isActive(pathname, href))?.label ?? "Admin portal";
  const signOut = () => {
    logout();
    router.replace("/login");
  };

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
          <Link href="/dashboard/admin" className="mb-6 flex flex-col gap-1 rounded-[8px] px-3 py-2">
            <BrandLogo imageClassName="h-7" />
            <span className="text-[12px] text-[var(--color-text-muted)]">Admin portal</span>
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
                </Link>
              );
            })}
          </nav>
          <div className="border-t border-[var(--color-border)] pt-4">
            <p className="mb-2 truncate px-3 text-[12px] text-[var(--color-text-muted)]">{email}</p>
            <button
              type="button"
              onClick={signOut}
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
            <MobileDashboardNav nav={NAV} title="HirdUp" subtitle="Admin portal" homeHref="/dashboard/admin" onSignOut={signOut} />
            <span className="text-[15px] font-medium text-[var(--color-text-primary)]">{pageTitle}</span>
          </div>
          <ThemeToggle />
        </GlassBar>
        <div id="app-main" tabIndex={-1} className="pt-16 outline-none">{children}</div>
      </div>
    </>
  );
}
