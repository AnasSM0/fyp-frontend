import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Facts } from "@/components/landing/facts";
import { Hero } from "@/components/landing/hero";
import { HowScored } from "@/components/landing/how-scored";
import { LandingFooter } from "@/components/landing/landing-footer";
import { LandingNav } from "@/components/landing/landing-nav";
import { Rankings } from "@/components/landing/rankings";

export default function LandingPage() {
  return (
    <div className="flex w-full flex-col bg-[var(--color-bg-primary)] text-[var(--color-text-primary)]">
      <LandingNav />
      <main>
        <Hero />
        <Facts />
        <HowScored />
        <Rankings />

        <section id="get-started" className="border-t border-[var(--color-border-subtle)] px-5 py-16 md:px-8 md:py-24">
          <div className="mx-auto max-w-[1080px]">
            <h2 className="text-[28px] font-semibold leading-[1.15] tracking-[-0.025em] md:text-headline">
              Start with one interview.
            </h2>
            <div className="mt-6 flex flex-wrap gap-2.5">
              <Button href="/signup?role=candidate" size="lg">
                Start as Student
              </Button>
              <Button href="/signup?role=recruiter" variant="secondary" size="lg">
                Hiring? Start as a recruiter
              </Button>
            </div>
            <p className="mt-6 text-[14px] text-[var(--color-text-secondary)]">
              Want to look around first? Open the{" "}
              <Link href="/dashboard/student" className="text-[var(--color-accent-ink)] underline-offset-4 hover:underline">
                candidate demo
              </Link>{" "}
              or the{" "}
              <Link href="/dashboard/company" className="text-[var(--color-accent-ink)] underline-offset-4 hover:underline">
                recruiter demo
              </Link>
              .
            </p>
          </div>
        </section>
      </main>
      <LandingFooter />
    </div>
  );
}
