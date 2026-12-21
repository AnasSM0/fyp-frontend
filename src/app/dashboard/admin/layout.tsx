"use client";

import { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Activity, ClipboardList, LayoutDashboard, Search, Trophy, Users } from "lucide-react";
import { DashboardNavItem } from "@/components/dashboard/mobile-dashboard-nav";
import { AppShell } from "@/components/shell/app-shell";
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
  const router = useRouter();
  const email = getStoredApiUser()?.email ?? "Administrator";
  const signOut = () => {
    logout();
    router.replace("/login");
  };

  return (
    <AppShell
      portalLabel="Admin portal"
      homeHref="/dashboard/admin"
      nav={NAV}
      isActive={isActive}
      account={{ name: email, href: "/dashboard/admin", caption: "Administrator" }}
      onSignOut={signOut}
      notifications={false}
    >
      {children}
    </AppShell>
  );
}
