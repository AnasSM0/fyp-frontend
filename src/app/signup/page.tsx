"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { 
  fadeUp, staggerContainer, staggerItem, 
  cardHover, subtleFloat, slowPulse, 
  expandWidth, fadeIn 
} from "@/lib/motion";
import { 
  Eye, EyeOff, ArrowRight, ShieldCheck, 
  Building2, UserSearch, Loader2 
} from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { useRouter } from "next/navigation";
import { useMarketplaceStore } from "@/store/useMarketplaceStore";
import { BrandLogo } from "@/components/brand-logo";
import {
  authErrorMessage,
  canUseAuthDemoFallback,
  signup as apiSignup,
} from "@/lib/api/auth-service";
import { AuthSession, BackendUserRole } from "@/lib/api/types";

function destinationAfterSignup(role: BackendUserRole): string {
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
    setMarketplaceRole(session.user.role);
    router.push(destinationAfterSignup(session.user.role));
  };

  const runLocalRedirect = async (
    fallbackRole: BackendUserRole,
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


  return (
    <main className="bg-[var(--color-bg-primary)] min-h-screen w-full flex flex-col md:flex-row font-sans text-[15px] text-[var(--color-text-primary)] antialiased">
      
      {/* Left Column: Social Proof (Hidden on small screens) */}
      <motion.div 
        initial="hidden" animate="visible" variants={fadeIn}
        className="hidden md:flex md:w-1/2 lg:w-5/12 bg-[var(--color-bg-subtle)] flex-col justify-between p-[48px] lg:p-[96px] relative overflow-hidden border-r border-[var(--color-border)]"
      >
        {/* Animated Background Decoration (Subtle Radial Pulse) */}
        <motion.div 
          variants={slowPulse}
          className="absolute top-0 left-0 w-full h-full pointer-events-none" 
          style={{ backgroundImage: "radial-gradient(circle at 20% 30%, var(--color-accent-border) 0%, transparent 40%)" }}
        />

        <div className="relative z-10 max-w-lg mx-auto w-full">
          <motion.div variants={fadeUp}>
            <h2 className="text-[48px] font-bold leading-[1.1] tracking-tight text-[var(--color-text-primary)] mb-[24px]">
              Join thousands of accelerated hires.
            </h2>
            <p className="text-[22px] font-semibold leading-[1.3] text-[var(--color-text-secondary)] mb-[64px]">
              The premier talent marketplace where elite candidates meet forward-thinking companies.
            </p>
          </motion.div>

          {/* Bento Grid of Social Proof */}
          <motion.div variants={staggerContainer} className="grid grid-cols-2 gap-[24px] relative">
            
            {/* Card 1 */}
            <motion.div 
              variants={staggerItem}
              whileHover={cardHover.whileHover}
              className="bg-white rounded-[12px] p-[24px] border border-[var(--color-border-subtle)] shadow-[var(--shadow-card)] flex flex-col gap-[12px]"
            >
              <div className="flex items-center gap-[8px]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img alt="Sarah J." src="https://lh3.googleusercontent.com/aida-public/AB6AXuA3t5gZy9o5TaES26I4SeE-qIC2ixlDbSNf-gliIWio1hF6OEvZfaWlNO1zT_T833xBVXReQlWf6KawTpoUoH8j7FiAKA3fgL_q0dr9i0pxq1vvmY8IKeLXc9iQu9OGBysjzWZbfG0L2ljxN4qNornnw2ejywjS39Eibhuxp25WcVagorkcSTWNpZIZ6Y469zcFMm0OmEwKBjurRCDbgF2khe4j6Yi7xyrSvAshKoFT22BtFLNQzqAixPqrmgdNVfJuDYrgl8dc_NeE" className="w-[40px] h-[40px] rounded-full object-cover border border-[var(--color-border-subtle)]" />
                <div>
                  <p className="text-[13px] font-medium text-[var(--color-text-primary)]">Sarah J.</p>
                  <p className="text-[13px] text-[var(--color-text-muted)]">Hired at TechNova</p>
                </div>
              </div>
              <p className="text-[13px] leading-[1.4] text-[var(--color-text-secondary)] italic">
                "The process was incredibly seamless. I found a role that perfectly matched my skill set within two weeks."
              </p>
            </motion.div>

            {/* Card 2 (Slightly offset) */}
            <motion.div 
              variants={staggerItem}
              whileHover={cardHover.whileHover}
              className="bg-white rounded-[12px] p-[24px] border border-[var(--color-border-subtle)] shadow-[var(--shadow-card)] flex flex-col gap-[12px] translate-y-[32px]"
            >
              <div className="flex items-center gap-[8px]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img alt="Marcus T." src="https://lh3.googleusercontent.com/aida-public/AB6AXuCL5yQPtBHUkHhNXdI8R6D3QpeTk9Db4vjniwL6fxgfBIULJJ0A00XVmsWf9-o5Pa4y7QoG0T9HrThYWMFHAP6ldRIYTIrYPGdtdKshlfMXOtzRhy0rYdiJSKdUCe2gjyaB7mMJ6nzH31nL-KHww1DeUZe_d1RTS6HbVL-jiPqipKaPL9B10A7n-2bnU2z3CDrC2p5i_-izCaeQhwVZKbQNIapXgaz6yYfoS9IuZaDyIinUn8uLfsvoHjccjIm4P2iCQq3h3L4b2SPj" className="w-[40px] h-[40px] rounded-full object-cover border border-[var(--color-border-subtle)]" />
                <div>
                  <p className="text-[13px] font-medium text-[var(--color-text-primary)]">Marcus T.</p>
                  <p className="text-[13px] text-[var(--color-text-muted)]">Recruiter, Nexus</p>
                </div>
              </div>
              <p className="text-[13px] leading-[1.4] text-[var(--color-text-secondary)] italic">
                "The quality of talent here is unmatched. It's cut our sourcing time in half."
              </p>
            </motion.div>

            {/* Card 3 */}
            <motion.div 
              variants={staggerItem}
              whileHover={cardHover.whileHover}
              className="bg-white rounded-[12px] p-[24px] border border-[var(--color-border-subtle)] shadow-[var(--shadow-card)] flex flex-col gap-[12px] col-span-2 mt-[16px]"
            >
              <div className="flex items-center gap-[8px]">
                <div className="flex -space-x-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img alt="Avatar 1" src="https://lh3.googleusercontent.com/aida-public/AB6AXuCR204AaQi8irHsCqtYFseebdzZA0D3-mX0ON53hTOG1B5tAtiXdQPD44JJDcLXojjJGNQcHY1c3mkigU9iEx5dv-ESjSwkDU-sDW0hrt8AVEoejSiBXHSUW-Fx6FeJVZ2C5ekXQPSw3XuEgQnqXbt8R6axfqJM9bATKIsE0zyjD-6P8kT8CIsw9sWCUpJOnRY9TIPJoxUZYTQ0-GRD2IzCv9uVQ3jlDPYhQ2SUe1MwoFSr8KyPZxmB3ee3PX1DRRIm7dOmwfPhEpMj" className="w-[32px] h-[32px] rounded-full border-2 border-white object-cover" />
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img alt="Avatar 2" src="https://lh3.googleusercontent.com/aida-public/AB6AXuDjlLr5xdMeiddxLOqXJM4PmfddmTPq-mhf6nfqH_4fOHJ14aTwH5R232v-3O7XJoWH_dbgkK3S8OLmNRgFbTZiMnX02h5cVxliHFmSMWdvDVKVj0D2V3aqrYq_NFpKb5Bdf_tQlGws3aROtqwoO7A99LlHp2tierC6PVTmwmSOPZF3bQqm6Qgh8V7YbeB-JEJIwVf8IWV0VjQqNYnx10HGJgi5kw4NdFLmQJGpCj4tIenGY5_A4__6MXupNiQnVNijYPgP-a2y-m8m" className="w-[32px] h-[32px] rounded-full border-2 border-white object-cover" />
                  <div className="w-[32px] h-[32px] rounded-full border-2 border-white bg-[var(--color-bg-subtle)] flex items-center justify-center text-[11px] font-medium text-[var(--color-text-secondary)]">
                    +1k
                  </div>
                </div>
                <p className="text-[13px] font-medium text-[var(--color-text-primary)] ml-[8px]">Verified Placements</p>
              </div>
              <div className="w-full bg-[var(--color-border-subtle)] h-[6px] rounded-full mt-[8px] overflow-hidden relative">
                <motion.div 
                  custom="85%"
                  variants={expandWidth}
                  className="absolute top-0 left-0 bg-[var(--color-verified)] h-full rounded-full" 
                />
              </div>
              <p className="text-[13px] text-[var(--color-text-muted)]">85% faster time-to-hire than industry average.</p>
            </motion.div>
          </motion.div>
        </div>

        <motion.div variants={fadeUp} className="relative z-10 mt-[64px] flex items-center gap-[12px]">
          <ShieldCheck className="text-[var(--color-accent)] w-[24px] h-[24px]" strokeWidth={1.5} />
          <span className="text-[13px] font-medium text-[var(--color-text-secondary)]">Enterprise-grade security & verified profiles.</span>
        </motion.div>
      </motion.div>

      {/* Right Column: Form Container */}
      <div className="w-full md:w-1/2 lg:w-7/12 bg-white min-h-screen flex items-center justify-center p-[24px] md:p-[96px] relative">
        {/* Subtle Ambient Top Glow for Right Column */}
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
              Create your account
            </h1>
            <p className="text-[15px] leading-[1.6] text-[var(--color-text-secondary)]">
              Start free, no credit card required.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-[24px]">
            
            {/* Custom Premium Role Selector */}
            <div className="flex flex-col gap-[12px]">
              <label className="text-[13px] font-medium text-[var(--color-text-primary)]">I am a...</label>
              <div className="grid grid-cols-2 gap-[20px]">
                {/* Candidate Option */}
                <label className="relative cursor-pointer group">
                  <input 
                    type="radio" 
                    name="role" 
                    value="candidate" 
                    className="peer sr-only"
                    checked={role === "candidate"}
                    onChange={() => {
                      setRole("candidate");
                      setAuthError(null);
                      setAuthNotice(null);
                    }}
                  />
                  <div className={cn(
                    "h-full rounded-[12px] p-[24px] flex flex-col items-center justify-center gap-[12px] transition-all duration-300 border-[2px]",
                    role === "candidate" 
                      ? "border-[var(--color-verified)] bg-[var(--color-verified-light)] text-[var(--color-verified)]" 
                      : "border-[var(--color-border)] bg-white text-[var(--color-text-secondary)] hover:border-[var(--color-border-subtle)] hover:bg-[var(--color-bg-subtle)]"
                  )}>
                    <UserSearch className="w-[32px] h-[32px]" strokeWidth={1.5} />
                    <span className="text-[13px] font-semibold text-center">Job Seeker</span>
                  </div>
                </label>

                {/* Recruiter Option */}
                <label className="relative cursor-pointer group">
                  <input 
                    type="radio" 
                    name="role" 
                    value="recruiter" 
                    className="peer sr-only"
                    checked={role === "recruiter"}
                    onChange={() => {
                      setRole("recruiter");
                      setAuthError(null);
                      setAuthNotice(null);
                    }}
                  />
                  <div className={cn(
                    "h-full rounded-[12px] p-[24px] flex flex-col items-center justify-center gap-[12px] transition-all duration-300 border-[2px]",
                    role === "recruiter" 
                      ? "border-[var(--color-verified)] bg-[var(--color-verified-light)] text-[var(--color-verified)]" 
                      : "border-[var(--color-border)] bg-white text-[var(--color-text-secondary)] hover:border-[var(--color-border-subtle)] hover:bg-[var(--color-bg-subtle)]"
                  )}>
                    <Building2 className="w-[32px] h-[32px]" strokeWidth={1.5} />
                    <span className="text-[13px] font-semibold text-center">Hiring Manager</span>
                  </div>
                </label>
              </div>
            </div>

            {/* Inputs */}
            <div className="flex flex-col gap-[20px]">
              <div className="flex flex-col gap-[8px] group">
                <label htmlFor="email" className="text-[13px] font-medium text-[var(--color-text-primary)] group-focus-within:text-[var(--color-accent)] transition-colors">
                  Work Email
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
                <label htmlFor="password" className="text-[13px] font-medium text-[var(--color-text-primary)] group-focus-within:text-[var(--color-accent)] transition-colors">
                  Password
                </label>
                <div className="relative">
                  <input 
                    id="password" 
                    type={showPassword ? "text" : "password"} 
                    required
                    minLength={8}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="Min. 8 characters"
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

            {/* Submit Action */}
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
                  Creating Account...
                </>
              ) : (
                <>
                  Create Account
                  <ArrowRight className="w-[20px] h-[20px]" strokeWidth={1.5} />
                </>
              )}
            </motion.button>

          </form>

          {/* Footer Link */}
          <p className="text-[13px] font-medium text-[var(--color-text-secondary)] text-center mt-[24px]">
            Already have an account?{" "}
            <Link href="/login" className="text-[var(--color-accent)] font-semibold hover:underline decoration-[var(--color-accent)]/30 underline-offset-4 transition-all">
              Sign in
            </Link>
          </p>

          {/* Terms */}
          <p className="text-[11px] font-medium leading-[1.4] text-[var(--color-text-muted)] text-center mt-auto pt-[48px]">
            By clicking "Create Account", you agree to our{" "}
            <Link href="/terms" className="hover:text-[var(--color-text-primary)] underline decoration-[var(--color-border)] transition-colors">
              Terms of Service
            </Link>
            {" "}and{" "}
            <Link href="/privacy" className="hover:text-[var(--color-text-primary)] underline decoration-[var(--color-border)] transition-colors">
              Privacy Policy
            </Link>.
          </p>
        </motion.div>
      </div>
    </main>
  );
}
