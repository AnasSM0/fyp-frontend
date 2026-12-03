"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { BrandLogo } from "@/components/brand-logo";
import { PUBLISH_MIN_VERIFIED_SCORE } from "@/lib/config";

const EASE = [0.22, 1, 0.36, 1] as const;

const NAV_LINKS = [
  { label: "How it works", href: "#how-it-works" },
  { label: "Features", href: "#features" },
  { label: "Rankings", href: "#rankings" },
];

// --- NAVBAR ---
function Navbar() {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 8);
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  return (
    <nav
      className={cn(
        "fixed top-0 z-[200] h-16 w-full border-b px-5 transition-colors duration-150 md:px-12",
        scrolled
          ? "border-[var(--color-border)] bg-[var(--color-bg-primary)]/95 backdrop-blur-sm"
          : "border-transparent bg-[var(--color-bg-primary)]"
      )}
    >
      <div className="mx-auto flex h-full max-w-[1200px] items-center justify-between">
        <Link href="/" className="flex items-center" aria-label="HirdUp home">
          <BrandLogo imageClassName="h-8" priority />
        </Link>

        <div className="hidden items-center gap-8 md:flex">
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="text-[14px] text-[var(--color-text-secondary)] transition-colors duration-150 hover:text-[var(--color-text-primary)]"
            >
              {link.label}
            </a>
          ))}
        </div>

        <div className="flex items-center gap-2 sm:gap-4">
          <ThemeToggle />
          <Link
            href="/login"
            className="text-[14px] text-[var(--color-text-secondary)] transition-colors duration-150 hover:text-[var(--color-text-primary)]"
          >
            Log in
          </Link>
          <Link
            href="/signup?role=candidate"
            className="flex h-9 items-center rounded-[8px] bg-[var(--color-accent)] px-4 text-[14px] font-medium text-white transition-colors duration-150 hover:bg-[var(--color-accent-hover)]"
          >
            Sign up
          </Link>
        </div>
      </div>
    </nav>
  );
}

// --- HERO ---
function Hero() {
  return (
    <section className="px-5 pb-20 pt-28 md:px-12 md:pb-28 md:pt-40">
      <div className="mx-auto grid max-w-[1200px] items-center gap-12 lg:grid-cols-[1fr_1fr] lg:gap-16">
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: EASE }}
        >
          <h1 className="text-[40px] font-medium leading-[1.04] tracking-[-0.03em] text-[var(--color-text-primary)] sm:text-[56px] lg:text-[64px]">
            Stop applying.
            <br />
            Get discovered.
          </h1>
          <p className="mt-6 max-w-[34rem] text-[18px] leading-[1.6] text-[var(--color-text-secondary)]">
            HirdUp gives students and fresh graduates a technical interview, scores every answer against a rubric and
            publishes the result as a verified profile. Recruiters search those profiles and request interviews with you.
          </p>
          <div className="mt-10 flex flex-col gap-3 sm:flex-row">
            <Link
              href="/signup?role=candidate"
              className="inline-flex h-12 items-center justify-center gap-2 rounded-[10px] bg-[var(--color-accent)] px-5 text-[15px] font-medium text-white transition-colors duration-150 hover:bg-[var(--color-accent-hover)]"
            >
              Start as Student
              <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
            </Link>
            <Link
              href="/signup?role=recruiter"
              className="inline-flex h-12 items-center justify-center rounded-[10px] border border-[var(--color-border)] bg-[var(--color-card)] px-5 text-[15px] font-medium text-[var(--color-text-primary)] transition-colors duration-150 hover:bg-[var(--color-bg-subtle)]"
            >
              Start as Recruiter
            </Link>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.06, ease: EASE }}
        >
          <ReportPreview />
        </motion.div>
      </div>
    </section>
  );
}

const EVIDENCE = [
  { ref: "Q1", topic: "Paginating a REST endpoint", kind: "Written", score: 8 },
  { ref: "Q2", topic: "Choosing an index for a slow query", kind: "Written", score: 7 },
  { ref: "Q3", topic: "Debounce function", kind: "Code", score: 9 },
  { ref: "Q4", topic: "Trade-offs in your final-year project", kind: "Chat", score: 8 },
];

/** The one rich moment on the page: a marked assessment report, built from what the product produces. */
function ReportPreview() {
  return (
    <div className="rounded-[16px] border border-[var(--color-border)] bg-[var(--color-card)] shadow-[var(--shadow-hover)]">
      <div className="flex items-center justify-between border-b border-[var(--color-border)] px-6 py-4">
        <div>
          <div className="text-[14px] font-medium text-[var(--color-text-primary)]">Assessment report</div>
          <div className="text-[13px] text-[var(--color-text-muted)]">Backend Developer · Mid level</div>
        </div>
        <span className="font-mono text-[12px] text-[var(--color-text-muted)]">Sample</span>
      </div>

      <div className="flex items-end justify-between gap-6 px-6 pb-6 pt-6">
        <div>
          <div className="text-[13px] text-[var(--color-text-secondary)]">Verified score</div>
          <div className="mt-1 flex items-baseline gap-1">
            <span className="font-mono text-[56px] font-medium leading-none tracking-[-0.02em] text-[var(--color-text-primary)]">82</span>
            <span className="font-mono text-[16px] text-[var(--color-text-muted)]">/100</span>
          </div>
        </div>
        <div className="text-right">
          <div className="flex items-center justify-end gap-2 text-[13px] text-[var(--color-text-primary)]">
            <span className="h-2 w-2 rounded-full bg-[var(--color-verified)]" />
            Published
          </div>
          <div className="mt-1 text-[13px] text-[var(--color-text-muted)]">Integrity checks: no flags</div>
        </div>
      </div>

      <div className="border-t border-[var(--color-border)] px-6 py-4">
        <div className="mb-2 text-[13px] text-[var(--color-text-secondary)]">Evidence behind the score</div>
        <ul>
          {EVIDENCE.map((row, i) => (
            <li
              key={row.ref}
              className={cn(
                "grid h-10 grid-cols-[32px_1fr_auto_48px] items-center gap-3 text-[14px]",
                i === 3 && "hidden sm:grid"
              )}
            >
              <span className="font-mono text-[12px] text-[var(--color-text-muted)]">{row.ref}</span>
              <span className="truncate text-[var(--color-text-primary)]">{row.topic}</span>
              <span className="text-[12px] text-[var(--color-text-muted)]">{row.kind}</span>
              <span className="text-right font-mono text-[13px] text-[var(--color-text-primary)]">{row.score}/10</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="flex flex-col gap-3 rounded-b-[16px] border-t border-[var(--color-border)] bg-[var(--color-bg-secondary)] px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="text-[14px] font-medium text-[var(--color-text-primary)]">Interview request · Backend Engineer Intern</div>
          <div className="font-mono text-[12px] text-[var(--color-text-muted)]">PKR 120,000 - 150,000 / month · Hybrid</div>
        </div>
        <div className="flex gap-2">
          <span className="inline-flex h-8 items-center rounded-[8px] bg-[var(--color-text-primary)] px-3 text-[13px] font-medium text-[var(--color-bg-primary)]">
            Accept
          </span>
          <span className="inline-flex h-8 items-center rounded-[8px] border border-[var(--color-border)] bg-[var(--color-card)] px-3 text-[13px] text-[var(--color-text-secondary)]">
            Decline
          </span>
        </div>
      </div>
    </div>
  );
}

// --- HOW IT WORKS ---
function HowItWorks() {
  const steps = [
    {
      n: "01",
      title: "Build your profile",
      body: "Upload your resume to fill in the form, or enter your details yourself. Your target role sets the interview.",
    },
    {
      n: "02",
      title: "Take the interview",
      body: "Written, code and chat-style questions for your role and level. Each answer is scored and kept as evidence.",
    },
    {
      n: "03",
      title: "Publish and get requests",
      body: `Score ${PUBLISH_MIN_VERIFIED_SCORE} or more to publish. Recruiters find your profile and send interview requests you can accept or decline.`,
    },
  ];

  return (
    <section id="how-it-works" className="border-t border-[var(--color-border)] px-5 py-20 md:px-12 md:py-28">
      <div className="mx-auto max-w-[1200px]">
        <h2 className="max-w-[40rem] text-[32px] font-medium leading-[1.1] tracking-[-0.02em] text-[var(--color-text-primary)] md:text-[40px]">
          How it works
        </h2>
        <ol className="mt-12 grid gap-10 md:grid-cols-3 md:gap-8">
          {steps.map((step) => (
            <li key={step.n} className="border-t border-[var(--color-text-primary)]/15 pt-5">
              <span className="font-mono text-[13px] text-[var(--color-text-muted)]">{step.n}</span>
              <h3 className="mt-3 text-[20px] font-medium text-[var(--color-text-primary)]">{step.title}</h3>
              <p className="mt-2 text-[15px] leading-[1.6] text-[var(--color-text-secondary)]">{step.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

// --- FEATURES ---
function Features() {
  const features = [
    {
      title: "An interview, not a quiz",
      body: "Questions are picked for your target role and difficulty, and you can answer in prose, code or conversation.",
    },
    {
      title: "A score recruiters can check",
      body: "Your verified score comes with the answers and feedback behind it, so a recruiter sees why you scored 82, not only that you did.",
    },
    {
      title: "Recruiters search by meaning",
      body: "A recruiter describes the person they need in plain words. HirdUp ranks published profiles by how well their evidence fits.",
    },
    {
      title: "Anonymous until they ask",
      body: "Hide your name from search if you prefer. Recruiters see your evidence first and your name once they send a request.",
    },
  ];

  return (
    <section id="features" className="border-t border-[var(--color-border)] bg-[var(--color-bg-secondary)] px-5 py-20 md:px-12 md:py-28">
      <div className="mx-auto grid max-w-[1200px] gap-12 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16">
        <div>
          <h2 className="text-[32px] font-medium leading-[1.1] tracking-[-0.02em] text-[var(--color-text-primary)] md:text-[40px]">
            Evidence first, then the interview
          </h2>
          <p className="mt-4 max-w-[28rem] text-[16px] leading-[1.6] text-[var(--color-text-secondary)]">
            A resume says what you have done. HirdUp shows recruiters how you think through a problem.
          </p>
        </div>
        <dl className="grid gap-x-8 gap-y-10 sm:grid-cols-2">
          {features.map((feature) => (
            <div key={feature.title}>
              <dt className="text-[17px] font-medium text-[var(--color-text-primary)]">{feature.title}</dt>
              <dd className="mt-2 text-[15px] leading-[1.6] text-[var(--color-text-secondary)]">{feature.body}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

// --- RANKINGS ---
function Rankings() {
  const rows = [
    { rank: 1, name: "Ayesha Siddiqui", uni: "LUMS", domain: "Full stack", score: 91, status: "Open to requests" },
    { rank: 2, name: "Usman Tariq", uni: "FAST NUCES", domain: "Backend", score: 88, status: "Interviewing" },
    { rank: 3, name: "Mehwish Raza", uni: "NUST", domain: "AI / ML", score: 86, status: "Open to requests" },
    { rank: 4, name: "Daniyal Ahmed", uni: "COMSATS", domain: "Frontend", score: 84, status: "Open to requests" },
    { rank: 5, name: "Sana Malik", uni: "GIKI", domain: "Database", score: 83, status: "Interviewing" },
  ];

  return (
    <section id="rankings" className="border-t border-[var(--color-border)] px-5 py-20 md:px-12 md:py-28">
      <div className="mx-auto max-w-[1200px]">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <h2 className="text-[32px] font-medium leading-[1.1] tracking-[-0.02em] text-[var(--color-text-primary)] md:text-[40px]">
              Ranked by verified score
            </h2>
            <p className="mt-4 max-w-[34rem] text-[16px] leading-[1.6] text-[var(--color-text-secondary)]">
              A global leaderboard and one per domain, built from published assessment reports.
            </p>
          </div>
          <Link
            href="/dashboard/company/leaderboard"
            className="inline-flex items-center gap-1 text-[14px] font-medium text-[var(--color-accent-ink)] hover:underline"
          >
            Open the leaderboard
            <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
          </Link>
        </div>

        <div className="mt-10 overflow-hidden rounded-[14px] border border-[var(--color-border)] bg-[var(--color-card)]">
          <div className="hidden h-10 grid-cols-[56px_1fr_160px_80px_160px] items-center gap-4 border-b border-[var(--color-border)] bg-[var(--color-bg-secondary)] px-6 text-[13px] text-[var(--color-text-muted)] md:grid">
            <span>Rank</span>
            <span>Student</span>
            <span>Domain</span>
            <span className="text-right">Score</span>
            <span>Status</span>
          </div>
          {rows.map((row) => (
            <div
              key={row.rank}
              className="grid grid-cols-[40px_1fr_auto] items-center gap-4 border-b border-[var(--color-border)] px-5 py-3 last:border-b-0 md:h-14 md:grid-cols-[56px_1fr_160px_80px_160px] md:px-6 md:py-0"
            >
              <span className="font-mono text-[13px] text-[var(--color-text-muted)]">#{row.rank}</span>
              <div className="min-w-0">
                <div className="truncate text-[14px] font-medium text-[var(--color-text-primary)]">{row.name}</div>
                <div className="text-[13px] text-[var(--color-text-muted)]">
                  {row.uni}
                  <span className="md:hidden"> · {row.domain}</span>
                </div>
              </div>
              <span className="hidden text-[14px] text-[var(--color-text-secondary)] md:block">{row.domain}</span>
              <span className="text-right font-mono text-[14px] text-[var(--color-text-primary)]">{row.score}</span>
              <span className="hidden items-center gap-2 text-[13px] text-[var(--color-text-secondary)] md:flex">
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    row.status === "Interviewing" ? "bg-[var(--color-warning)]" : "bg-[var(--color-verified)]"
                  )}
                />
                {row.status}
              </span>
            </div>
          ))}
        </div>
        <p className="mt-3 text-[12px] text-[var(--color-text-muted)]">Example data. The live leaderboard is in the recruiter portal.</p>
      </div>
    </section>
  );
}

// --- CLOSING CTA ---
function ClosingCTA() {
  return (
    <section id="get-started" className="border-t border-[var(--color-border)] bg-[var(--color-bg-dark)] px-5 py-20 md:px-12 md:py-24">
      <div className="mx-auto flex max-w-[1200px] flex-col gap-10 md:flex-row md:items-end md:justify-between">
        <div>
          <h2 className="max-w-[36rem] text-[32px] font-medium leading-[1.1] tracking-[-0.02em] text-[#EDEDED] md:text-[40px]">
            Prove it once. Let recruiters come to you.
          </h2>
          <p className="mt-4 text-[14px] text-[#A1A1A6]">
            Want to look around first? Open the{" "}
            <Link href="/dashboard/student" className="text-[#EDEDED] underline underline-offset-4 hover:text-white">
              candidate demo
            </Link>{" "}
            or the{" "}
            <Link href="/dashboard/company" className="text-[#EDEDED] underline underline-offset-4 hover:text-white">
              recruiter demo
            </Link>
            .
          </p>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Link
            href="/signup?role=candidate"
            className="inline-flex h-12 items-center justify-center rounded-[10px] bg-[#EDEDED] px-5 text-[15px] font-medium text-[#141415] shadow-[inset_0_1px_0_rgba(255,255,255,0.4)] transition-colors duration-150 hover:bg-white"
          >
            Start as Student
          </Link>
          <Link
            href="/signup?role=recruiter"
            className="inline-flex h-12 items-center justify-center rounded-[10px] border border-white/10 bg-white/5 px-5 text-[15px] font-medium text-[#EDEDED] transition-colors duration-150 hover:bg-white/10"
          >
            Start as Recruiter
          </Link>
        </div>
      </div>
    </section>
  );
}

// --- FOOTER ---
function Footer() {
  const links = [
    { label: "How it works", href: "#how-it-works" },
    { label: "Rankings", href: "#rankings" },
    { label: "Log in", href: "/login" },
    { label: "Terms", href: "/terms" },
    { label: "Privacy", href: "/privacy" },
  ];

  return (
    <footer className="border-t border-white/5 bg-[var(--color-bg-dark)] px-5 py-10 md:px-12">
      <div className="mx-auto flex max-w-[1200px] flex-col gap-6 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-4">
          <BrandLogo imageClassName="h-7" variant="white" />
          <span className="text-[13px] text-[#85858B]">© 2026 HirdUp</span>
        </div>
        <nav className="flex flex-wrap gap-x-6 gap-y-2">
          {links.map((link) => (
            <Link key={link.label} href={link.href} className="text-[13px] text-[#A1A1A6] transition-colors duration-150 hover:text-[#EDEDED]">
              {link.label}
            </Link>
          ))}
        </nav>
      </div>
    </footer>
  );
}

// --- MAIN PAGE EXPORT ---
export default function LandingPage() {
  return (
    <main className="flex w-full flex-col bg-[var(--color-bg-primary)]">
      <Navbar />
      <Hero />
      <HowItWorks />
      <Features />
      <Rankings />
      <ClosingCTA />
      <Footer />
    </main>
  );
}
