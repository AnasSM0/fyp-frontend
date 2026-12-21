"use client";

import { useEffect, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMarketplaceStore, UserRole } from "@/store/useMarketplaceStore";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { friendlyError } from "@/lib/ui/friendly-error";
import { SegmentedControl } from "@/components/ui/segmented-control";
import {
  authErrorMessage,
  canUseAuthDemoFallback,
  demoLogin as apiDemoLogin,
  login as apiLogin,
} from "@/lib/api/auth-service";
import { AuthSession, BackendUserRole } from "@/lib/api/types";

function dashboardForRole(role: BackendUserRole): string {
  if (role === "admin") return "/dashboard/admin";
  return role === "recruiter" ? "/dashboard/company" : "/dashboard/student";
}

const NETWORK_MESSAGE = friendlyError(new Error("Failed to fetch"));

function signInErrorMessage(error: unknown): string {
  const friendly = friendlyError(error);
  return friendly === NETWORK_MESSAGE ? friendly : authErrorMessage(error);
}

export default function LoginPage() {
  const router = useRouter();
  const { currentRole, setRole } = useMarketplaceStore();
  const [role, setSelectedRole] = useState<UserRole>(currentRole);
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requestedRole = params.get("role");
    if (requestedRole === "candidate" || requestedRole === "recruiter") {
      setSelectedRole(requestedRole);
      setRole(requestedRole);
    }
    if (params.get("expired") === "1") {
      setAuthNotice("Your session expired. Sign in again to continue.");
    }
  }, [setRole]);

  const finishAuth = (session: AuthSession) => {
    // Admins have no marketplace persona; only candidates and recruiters set the store role.
    if (session.user.role !== "admin") setRole(session.user.role);
    // Only return to an internal page inside the signed-in user's own portal.
    const next = new URLSearchParams(window.location.search).get("next");
    const home = dashboardForRole(session.user.role);
    const safeNext = next && (next === home || next.startsWith(`${home}/`)) ? next : null;
    router.push(safeNext ?? home);
  };

  const runLocalFallback = async (fallbackRole: UserRole) => {
    setRole(fallbackRole);
    await new Promise((resolve) => setTimeout(resolve, 900));
    router.push(dashboardForRole(fallbackRole));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setAuthError(null);
    setAuthNotice(null);
    try {
      const session = await apiLogin({ email, password });
      finishAuth(session);
    } catch (error) {
      if (canUseAuthDemoFallback(error)) {
        await runLocalFallback(role);
      } else {
        setAuthError(signInErrorMessage(error));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDemoLogin = async (demoRole: UserRole) => {
    setIsSubmitting(true);
    setAuthError(null);
    setAuthNotice(null);
    try {
      const session = await apiDemoLogin(demoRole);
      finishAuth(session);
    } catch (error) {
      if (canUseAuthDemoFallback(error)) {
        await runLocalFallback(demoRole);
      } else {
        setAuthError(signInErrorMessage(error));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="flex min-h-screen w-full flex-col items-center bg-[var(--color-bg-primary)] px-5 pb-16 pt-14 text-[var(--color-text-primary)] md:justify-center md:pt-16">
      <div className="w-full max-w-[380px]">
        <Link href="/" className="mb-8 block w-fit" aria-label="HirdUp home">
          <BrandLogo imageClassName="h-7" />
        </Link>
        <h1 className="text-[20px] font-semibold leading-[1.3]">Sign in to HirdUp</h1>
        <p className="mt-1 text-[14px] text-[var(--color-text-secondary)]">Pick your portal, then sign in with your email.</p>

        <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-4">
          <SegmentedControl<UserRole>
            ariaLabel="Account type"
            className="grid w-full grid-cols-2"
            value={role}
            onChange={(next) => {
              setSelectedRole(next);
              setAuthError(null);
              setAuthNotice(null);
            }}
            options={[
              { value: "candidate", label: "Candidate" },
              { value: "recruiter", label: "Recruiter" },
            ]}
          />

          <Field label="Email address" id="email" size="lg">
            <input
              type="email"
              name="email"
              required
              autoComplete="email"
              spellCheck={false}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="name@company.com"
            />
          </Field>

          <div className="relative">
            <Field label="Password" id="password" size="lg">
              <input
                type={showPassword ? "text" : "password"}
                required
                name="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Enter your password"
                className="pr-10"
              />
            </Field>
            <PasswordToggle shown={showPassword} onToggle={() => setShowPassword(!showPassword)} />
          </div>

          {authError ? (
            <div className="rounded-[6px] bg-[var(--color-bg-subtle)] px-3 py-2 text-[13px] text-[var(--color-text-primary)]" role="alert">
              {authError}
            </div>
          ) : null}

          {authNotice ? (
            <div className="rounded-[6px] bg-[var(--color-bg-subtle)] px-3 py-2 text-[13px] text-[var(--color-text-secondary)]" aria-live="polite">
              {authNotice}
            </div>
          ) : null}

          <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
            {isSubmitting ? "Signing in…" : "Sign in"}
          </Button>

          <div className="flex items-center gap-3 text-[13px] text-[var(--color-text-secondary)]">
            <span className="h-px flex-1 bg-[var(--color-border-subtle)]" />
            or try a demo account
            <span className="h-px flex-1 bg-[var(--color-border-subtle)]" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            {[
              { id: "candidate" as UserRole, label: "Candidate demo" },
              { id: "recruiter" as UserRole, label: "Recruiter demo" },
            ].map((option) => (
              <Button key={option.id} variant="secondary" size="lg" disabled={isSubmitting} onClick={() => handleDemoLogin(option.id)}>
                {option.label}
              </Button>
            ))}
          </div>
        </form>

        <p className="mt-8 text-[13px] text-[var(--color-text-secondary)]">
          New to HirdUp?{" "}
          <Link href="/signup" className="text-[var(--color-accent-ink)] hover:underline">
            Create an account
          </Link>
        </p>
      </div>
    </main>
  );
}

function PasswordToggle({ shown, onToggle }: { shown: boolean; onToggle: () => void }) {
  const Icon = shown ? EyeOff : Eye;
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={shown ? "Hide password" : "Show password"}
      className="absolute bottom-[5px] right-[5px] flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--color-text-secondary)] transition-colors duration-150 hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
    >
      <Icon className="h-4 w-4" strokeWidth={1.5} aria-hidden />
    </button>
  );
}
