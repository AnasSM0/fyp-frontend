"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { 
  fadeUp, staggerContainer, staggerItem, 
  cardHover, slowPulse, fadeIn 
} from "@/lib/motion";
import { 
  Eye, EyeOff, ArrowRight, ShieldCheck, 
  Loader2 
} from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { useRouter } from "next/navigation";
import { useMarketplaceStore, UserRole } from "@/store/useMarketplaceStore";
import { BrandLogo } from "@/components/brand-logo";
import {
  authErrorMessage,
  canUseAuthDemoFallback,
  demoLogin as apiDemoLogin,
  login as apiLogin,
} from "@/lib/api/auth-service";
import { AuthSession } from "@/lib/api/types";

function dashboardForRole(role: UserRole): string {
  return role === "recruiter" ? "/dashboard/company" : "/dashboard/student";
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
    setRole(session.user.role);
    // Only return to an internal page inside the signed-in user's own portal.
    const next = new URLSearchParams(window.location.search).get("next");
    const home = dashboardForRole(session.user.role);
    const safeNext = next && (next === home || next.startsWith(`${home}/`)) ? next : null;
    router.push(safeNext ?? home);
  };

  const runLocalFallback = async (fallbackRole: UserRole) => {
    setRole(fallbackRole);
    setAuthNotice("Backend unavailable. Continuing in local demo mode.");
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
        setAuthError(authErrorMessage(error));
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
        setAuthError(authErrorMessage(error));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="bg-[var(--color-bg-primary)] min-h-screen w-full flex flex-col md:flex-row font-sans text-[15px] text-[var(--color-text-primary)] antialiased">
      
      {/* Left Column: Branding / Proof */}
      <motion.div 
        initial="hidden" animate="visible" variants={fadeIn}
        className="hidden md:flex md:w-1/2 lg:w-5/12 bg-[var(--color-bg-subtle)] flex-col justify-between p-[48px] lg:p-[96px] relative overflow-hidden border-r border-[var(--color-border)]"
      >
        <motion.div 
          variants={slowPulse}
          className="absolute top-0 left-0 w-full h-full pointer-events-none" 
          style={{ backgroundImage: "radial-gradient(circle at 20% 30%, var(--color-accent-border) 0%, transparent 40%)" }}
        />

        <div className="relative z-10 max-w-lg mx-auto w-full">
          <motion.div variants={fadeUp}>
            <h2 className="text-[48px] font-bold leading-[1.1] tracking-tight text-[var(--color-text-primary)] mb-[24px]">
              Welcome back to elite hiring.
            </h2>
            <p className="text-[22px] font-semibold leading-[1.3] text-[var(--color-text-secondary)] mb-[64px]">
              Sign in to manage your talent profile or source top-tier candidates.
            </p>
          </motion.div>

          <motion.div variants={staggerContainer} className="space-y-6">
            <motion.div variants={staggerItem} className="p-6 bg-white rounded-2xl border border-[var(--color-border)] shadow-sm">
              <p className="text-[14px] text-[var(--color-text-secondary)] italic">
                "HirdUp changed how we find developers. The skill verification is world-class."
              </p>
              <div className="mt-4 flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-violet-100 flex items-center justify-center text-violet-600 font-bold">JD</div>
                <div>
                  <div className="text-sm font-bold">James Dalton</div>
                  <div className="text-xs text-[var(--color-text-muted)]">CTO, CloudScale</div>
                </div>
              </div>
            </motion.div>
          </motion.div>
        </div>

        <motion.div variants={fadeUp} className="relative z-10 mt-[64px] flex items-center gap-[12px]">
          <ShieldCheck className="text-[var(--color-accent)] w-[24px] h-[24px]" strokeWidth={1.5} />
          <span className="text-[13px] font-medium text-[var(--color-text-secondary)]">Your data is secured with enterprise-grade encryption.</span>
        </motion.div>
      </motion.div>

      {/* Right Column: Login Form */}
      <div className="w-full md:w-1/2 lg:w-7/12 bg-white min-h-screen flex items-center justify-center p-[24px] md:p-[96px] relative">
        <div className="absolute top-[-20%] right-[-10%] w-[500px] h-[500px] bg-[var(--color-accent-light)] rounded-full blur-[100px] pointer-events-none opacity-50" />

        <motion.div 
          initial="hidden" animate="visible" variants={fadeUp}
          className="w-full max-w-md mx-auto flex flex-col gap-[48px] relative z-10"
        >
          {/* Header */}
          <div className="flex flex-col gap-[12px]">
            <Link href="/" className="mb-[20px] w-fit transition-opacity hover:opacity-80">
              <BrandLogo imageClassName="h-10" variant="default" />
            </Link>
            <h1 className="text-[36px] font-bold leading-[1.15] text-[var(--color-text-primary)]">
              Sign in
            </h1>
            <p className="text-[15px] leading-[1.6] text-[var(--color-text-secondary)]">
              Enter your credentials to access your dashboard.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-[24px]">
            <div className="grid grid-cols-2 gap-3">
              {[
                { id: "candidate" as UserRole, label: "Candidate" },
                { id: "recruiter" as UserRole, label: "Recruiter" },
              ].map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => {
                    setSelectedRole(option.id);
                    setAuthError(null);
                    setAuthNotice(null);
                  }}
                  className={cn(
                    "rounded-[8px] border px-4 py-3 text-[13px] font-bold transition-all",
                    role === option.id
                      ? "border-[var(--color-accent)] bg-[var(--color-accent-light)] text-[var(--color-accent)]"
                      : "border-[var(--color-border)] bg-white text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)]"
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <div className="flex flex-col gap-[20px]">
              <div className="flex flex-col gap-[8px] group">
                <label htmlFor="email" className="text-[13px] font-medium text-[var(--color-text-primary)] group-focus-within:text-[var(--color-accent)] transition-colors">
                  Email Address
                </label>
                <input 
                  id="email" 
                  type="email" 
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="name@company.com"
                  className="w-full h-[48px] px-[16px] rounded-[8px] border border-[var(--color-border)] bg-white text-[var(--color-text-primary)] text-[15px] placeholder:text-[var(--color-text-muted)] focus:border-[var(--color-accent)] focus:ring-[3px] focus:ring-[var(--color-accent-light)] outline-none transition-all duration-200"
                />
              </div>

              <div className="flex flex-col gap-[8px] group">
                <div className="flex justify-between items-center">
                  <label htmlFor="password" className="text-[13px] font-medium text-[var(--color-text-primary)] group-focus-within:text-[var(--color-accent)] transition-colors">
                    Password
                  </label>
                  <Link href="/forgot-password" className="text-[12px] font-medium text-[var(--color-accent)] hover:underline">
                    Forgot password?
                  </Link>
                </div>
                <div className="relative">
                  <input 
                    id="password" 
                    type={showPassword ? "text" : "password"} 
                    required
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="Enter your password"
                    className="w-full h-[48px] pl-[16px] pr-[48px] rounded-[8px] border border-[var(--color-border)] bg-white text-[var(--color-text-primary)] text-[15px] placeholder:text-[var(--color-text-muted)] focus:border-[var(--color-accent)] focus:ring-[3px] focus:ring-[var(--color-accent-light)] outline-none transition-all duration-200"
                  />
                  <button 
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-[12px] top-1/2 -translate-y-1/2 p-[4px] text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] transition-colors"
                  >
                    {showPassword ? <EyeOff className="w-[20px] h-[20px]" strokeWidth={1.5} /> : <Eye className="w-[20px] h-[20px]" strokeWidth={1.5} />}
                  </button>
                </div>
              </div>
            </div>

            {authError ? (
              <div className="rounded-[8px] border border-red-200 bg-red-50 px-4 py-3 text-[13px] font-medium text-red-700" role="alert">
                {authError}
              </div>
            ) : null}

            {authNotice ? (
              <div className="rounded-[8px] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-4 py-3 text-[13px] font-medium text-[var(--color-text-secondary)]" aria-live="polite">
                {authNotice}
              </div>
            ) : null}

            <motion.button 
              whileHover={cardHover.whileHover}
              whileTap={cardHover.whileTap}
              type="submit"
              disabled={isSubmitting}
              className="w-full h-[48px] bg-[var(--color-accent)] text-white text-[13px] font-semibold rounded-[8px] hover:bg-[var(--color-accent-hover)] transition-colors duration-200 flex items-center justify-center gap-[8px] mt-[8px] shadow-[0_0_20px_rgba(79,70,229,0.2)] disabled:opacity-70"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-[20px] h-[20px] animate-spin" strokeWidth={2} />
                  Signing in...
                </>
              ) : (
                <>
                  Sign in
                  <ArrowRight className="w-[20px] h-[20px]" strokeWidth={1.5} />
                </>
              )}
            </motion.button>

            <div className="grid grid-cols-2 gap-3">
              {[
                { id: "candidate" as UserRole, label: "Candidate demo" },
                { id: "recruiter" as UserRole, label: "Recruiter demo" },
              ].map((option) => (
                <button
                  key={option.id}
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => handleDemoLogin(option.id)}
                  className="h-[42px] rounded-[8px] border border-[var(--color-border)] bg-white px-3 text-[12px] font-semibold text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-bg-subtle)] disabled:opacity-60"
                >
                  {option.label}
                </button>
              ))}
            </div>
          </form>

          <p className="text-[13px] font-medium text-[var(--color-text-secondary)] text-center mt-[24px]">
            Don't have an account?{" "}
            <Link href="/signup" className="text-[var(--color-accent)] font-semibold hover:underline decoration-[var(--color-accent)]/30 underline-offset-4 transition-all">
              Sign up
            </Link>
          </p>
        </motion.div>
      </div>
    </main>
  );
}
