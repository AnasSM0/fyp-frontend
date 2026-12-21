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
import { friendlyError } from "@/lib/ui/friendly-error";
import {
  authErrorMessage,
  canUseAuthDemoFallback,
  signup as apiSignup,
} from "@/lib/api/auth-service";
import { AuthSession, MarketplaceRole } from "@/lib/api/types";

function destinationAfterSignup(role: MarketplaceRole): string {
  return role === "recruiter" ? "/dashboard/company" : "/onboarding";
}

const NETWORK_MESSAGE = friendlyError(new Error("Failed to fetch"));

function signUpErrorMessage(error: unknown): string {
  const friendly = friendlyError(error);
  return friendly === NETWORK_MESSAGE ? friendly : authErrorMessage(error);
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

  const runLocalRedirect = async (fallbackRole: MarketplaceRole, delayMs = 900) => {
    setMarketplaceRole(fallbackRole);
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    router.push(destinationAfterSignup(fallbackRole));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setAuthError(null);
    try {
      const session = await apiSignup({ email, password, role });
      finishAuth(session);
    } catch (error) {
      if (canUseAuthDemoFallback(error)) {
        await runLocalRedirect(role);
      } else {
        setAuthError(signUpErrorMessage(error));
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
      <div className="w-full max-w-[380px]">
        <Link href="/" className="mb-8 block w-fit" aria-label="HirdUp home">
          <BrandLogo imageClassName="h-7" />
        </Link>
        <h1 className="text-[20px] font-semibold leading-[1.3]">Create your HirdUp account</h1>
        <p className="mt-1 text-[14px] text-[var(--color-text-secondary)]">Choose how you&apos;ll use HirdUp, then add your email.</p>

        <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-4">
          <fieldset>
            <legend className="mb-1.5 text-[13px] font-medium">I am a</legend>
            <div className="grid grid-cols-2 gap-2">
              {roles.map((option) => (
                <label
                  key={option.value}
                  className={cn(
                    "flex cursor-pointer flex-col gap-0.5 rounded-[8px] px-3 py-2.5 transition-[background-color,box-shadow] duration-150 has-[:focus-visible]:shadow-[var(--shadow-focus)]",
                    role === option.value
                      ? "bg-[var(--color-surface)] shadow-[inset_0_0_0_1.5px_var(--color-accent)]"
                      : "bg-[var(--color-bg-subtle)] hover:bg-[var(--color-bg-secondary)]"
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
                    }}
                  />
                  <span className="text-[14px] font-medium">{option.label}</span>
                  <span className="text-[12.5px] leading-snug text-[var(--color-text-secondary)]">{option.detail}</span>
                </label>
              ))}
            </div>
          </fieldset>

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
                minLength={8}
                name="password"
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Min. 8 characters"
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

          <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
            {isSubmitting ? "Creating Account…" : "Create Account"}
          </Button>
        </form>

        <p className="mt-8 text-[13px] text-[var(--color-text-secondary)]">
          Already have an account?{" "}
          <Link href="/login" className="text-[var(--color-accent-ink)] hover:underline">
            Sign in
          </Link>
        </p>
        <p className="mt-4 text-[12px] leading-[1.5] text-[var(--color-text-secondary)]">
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
