"use client";

import { useEffect, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { useRouter } from "next/navigation";
import { useMarketplaceStore } from "@/store/useMarketplaceStore";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import {
  authErrorMessage,
  canUseAuthDemoFallback,
  signup as apiSignup,
} from "@/lib/api/auth-service";
import { AuthSession, MarketplaceRole } from "@/lib/api/types";

function destinationAfterSignup(role: MarketplaceRole): string {
  return role === "recruiter" ? "/dashboard/company" : "/onboarding";
}

export default function SignUpPage() {
  const router = useRouter();
  const { setRole: setMarketplaceRole } = useMarketplaceStore();
  const [role, setRole] = useState<"candidate" | "recruiter">("candidate");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  useEffect(() => {
    const requestedRole = new URLSearchParams(window.location.search).get("role");
    if (requestedRole === "candidate" || requestedRole === "recruiter") {
      setRole(requestedRole);
      setMarketplaceRole(requestedRole);
    }
  }, [setMarketplaceRole]);

  const finishAuth = (session: AuthSession) => {
    // Signup only ever creates candidates or recruiters.
    const signedUpRole: MarketplaceRole = session.user.role === "recruiter" ? "recruiter" : "candidate";
    setMarketplaceRole(signedUpRole);
    router.push(destinationAfterSignup(signedUpRole));
  };

  const runLocalRedirect = async (
    fallbackRole: MarketplaceRole,
    notice: string,
    delayMs = 900
  ) => {
    setMarketplaceRole(fallbackRole);
    setAuthNotice(notice);
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    router.push(destinationAfterSignup(fallbackRole));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setAuthError(null);
    setAuthNotice(null);
    try {
      const session = await apiSignup({ email, password, role });
      finishAuth(session);
    } catch (error) {
      if (canUseAuthDemoFallback(error)) {
        await runLocalRedirect(role, "Backend unavailable. Continuing in local demo mode.");
      } else {
        setAuthError(authErrorMessage(error));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const roles = [
    { value: "candidate" as const, label: "Student or graduate", detail: "Take the interview and get found" },
    { value: "recruiter" as const, label: "Recruiter", detail: "Search verified candidates" },
  ];

  return (
    <main className="flex min-h-screen w-full flex-col items-center bg-[var(--color-bg-primary)] px-5 pb-16 pt-14 text-[var(--color-text-primary)] md:justify-center md:pt-16">
      <div className="w-full max-w-[400px]">
        <Link href="/" className="mx-auto mb-10 block w-fit" aria-label="HirdUp home">
          <BrandLogo imageClassName="h-8" />
        </Link>
        <h1 className="text-center text-[28px] font-semibold leading-[1.15] tracking-[-0.02em] md:text-tile">Create your HirdUp account</h1>
        <p className="mt-3 text-center text-[17px] text-[var(--color-text-secondary)]">Choose how you&apos;ll use HirdUp, then add your email.</p>

        <form onSubmit={handleSubmit} className="mt-10 flex flex-col gap-5">
          <fieldset>
            <legend className="mb-2 text-[13px] font-medium">I am a</legend>
            <div className="grid grid-cols-2 gap-3">
              {roles.map((option) => (
                <label
                  key={option.value}
                  className={cn(
                    "flex cursor-pointer flex-col gap-0.5 rounded-control px-4 py-3 transition-[background-color,box-shadow] duration-150 has-[:focus-visible]:shadow-[var(--shadow-focus)]",
                    role === option.value
                      ? "bg-[var(--color-bg-primary)] shadow-[inset_0_0_0_2px_var(--color-accent)]"
                      : "bg-[var(--color-bg-secondary)] hover:bg-[var(--color-bg-subtle)]"
                  )}
                >
                  <input
                    type="radio"
                    name="role"
                    value={option.value}
                    className="sr-only"
                    checked={role === option.value}
                    onChange={() => {
                      setRole(option.value);
                      setAuthError(null);
                      setAuthNotice(null);
                    }}
                  />
                  <span className="text-[15px] font-medium">{option.label}</span>
                  <span className="text-[13px] leading-snug text-[var(--color-text-secondary)]">{option.detail}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <Field label="Email address" id="email">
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
            <Field label="Password" id="password">
              <input
                type={showPassword ? "text" : "password"}
                required
                minLength={8}
                name="password"
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Min. 8 characters"
                className="pr-12"
              />
            </Field>
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute bottom-1.5 right-1.5 flex h-8 w-8 items-center justify-center rounded-full text-[var(--color-text-secondary)] transition-colors duration-150 hover:bg-[var(--color-bg-secondary)] hover:text-[var(--color-text-primary)]"
            >
              {showPassword ? <EyeOff className="h-[18px] w-[18px]" strokeWidth={1.5} aria-hidden /> : <Eye className="h-[18px] w-[18px]" strokeWidth={1.5} aria-hidden />}
            </button>
          </div>

          {authError ? (
            <div className="rounded-control bg-rose-500/10 px-4 py-3 text-[14px] text-rose-700 dark:text-rose-300" role="alert">
              {authError}
            </div>
          ) : null}

          {authNotice ? (
            <div className="rounded-control bg-[var(--color-bg-secondary)] px-4 py-3 text-[14px] text-[var(--color-text-secondary)]" aria-live="polite">
              {authNotice}
            </div>
          ) : null}

          <Button type="submit" size="lg" className="mt-1 w-full" loading={isSubmitting}>
            {isSubmitting ? "Creating Account…" : "Create Account"}
          </Button>
        </form>

        <p className="mt-8 text-center text-[14px] text-[var(--color-text-secondary)]">
          Already have an account?{" "}
          <Link href="/login" className="text-[var(--color-accent-ink)] hover:underline">
            Sign in
          </Link>
        </p>
        <p className="mt-6 text-center text-[12px] leading-[1.5] text-[var(--color-text-secondary)]">
          By creating an account you agree to the{" "}
          <Link href="/terms" className="underline underline-offset-2 hover:text-[var(--color-text-primary)]">
            Terms
          </Link>{" "}
          and{" "}
          <Link href="/privacy" className="underline underline-offset-2 hover:text-[var(--color-text-primary)]">
            Privacy Policy
          </Link>
          .
        </p>
      </div>
    </main>
  );
}
