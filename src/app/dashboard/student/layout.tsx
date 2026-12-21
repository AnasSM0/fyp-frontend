"use client";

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
  Settings,
} from "lucide-react";
import { DashboardNavItem } from "@/components/dashboard/mobile-dashboard-nav";
import { AppShell } from "@/components/shell/app-shell";
import { useMarketplaceStore } from "@/store/useMarketplaceStore";
import { canUseProfileDemoFallback, getCandidateProfile } from "@/lib/api/profile-service";
import { canUseCandidateInvitesDemoFallback, getCandidateInvites } from "@/lib/api/invite-service";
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

  const signOut = () => {
    logout();
    router.replace(signOutPath());
  };

  return (
    <>
      <AppShell
        portalLabel="Student portal"
        homeHref="/dashboard/student"
        nav={NAV}
        counts={{ "Recruiter Requests": pendingCount }}
        isActive={isActive}
        account={{ name: profileName, href: "/dashboard/student/settings", caption: "Profile settings" }}
        search={{
          placeholder: "Search activity or requests",
          ariaLabel: "Search activity and requests",
          onSubmit: (q) => router.push(`/dashboard/student/activity${q ? `?query=${encodeURIComponent(q)}` : ""}`),
        }}
        onSignOut={signOut}
        footerExtra={<NextVisitorButton />}
        settingsHref="/dashboard/student/settings"
      >
        {children}
      </AppShell>
      <IdleGuard />
    </>
  );
}
