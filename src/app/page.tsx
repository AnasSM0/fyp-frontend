import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Reveal } from "@/components/ui/reveal";
import { Section } from "@/components/ui/section";
import { EvidenceStory } from "@/components/landing/evidence-story";
import { FeatureTiles } from "@/components/landing/feature-tiles";
import { Hero } from "@/components/landing/hero";
import { LandingFooter } from "@/components/landing/landing-footer";
import { LandingNav } from "@/components/landing/landing-nav";
import { Rankings } from "@/components/landing/rankings";
import { ScoreMoment } from "@/components/landing/score-moment";

const headline = "text-balance text-[36px] font-semibold leading-[1.1] tracking-[-0.025em] md:text-headline";
const intro = "mt-4 text-[19px] leading-[1.4] tracking-[-0.01em] text-[var(--color-text-secondary)] md:text-intro";

export default function LandingPage() {
  return (
    <div className="flex w-full flex-col bg-[var(--color-bg-primary)] text-[var(--color-text-primary)]">
      <LandingNav />
      <main>
        <Hero />

        <Section tone="paper" className="pt-0 md:pt-0">
          <Reveal>
            <p className={`${headline} mx-auto max-w-[22ch] text-center`}>
              A resume says what you have done. HirdUp shows how you think.
            </p>
          </Reveal>
        </Section>

        <Section tone="mist" id="how-it-works">
          <Reveal>
            <h2 className={headline}>How a score is earned</h2>
            <p className={`${intro} max-w-[36rem]`}>Four steps, from your first answer to a recruiter&apos;s request.</p>
          </Reveal>
          <div className="mt-12 md:mt-4">
            <EvidenceStory />
          </div>
        </Section>

        <Section tone="black">
          <ScoreMoment />
        </Section>

        <Section tone="paper" id="features">
          <Reveal>
            <h2 className={`${headline} max-w-[18ch]`}>Built for evidence, not keywords</h2>
          </Reveal>
          <div className="mt-12">
            <FeatureTiles />
          </div>
        </Section>

        <Section tone="mist" id="rankings">
          <Reveal>
            <h2 className={headline}>Ranked by verified score</h2>
            <p className={`${intro} max-w-[36rem]`}>
              A global leaderboard and one per domain, built from published assessment reports.
            </p>
          </Reveal>
          <div className="mt-12">
            <Rankings />
          </div>
        </Section>

        <Section tone="paper" id="get-started" className="text-center">
          <Reveal>
            <h2 className={`${headline} mx-auto max-w-[16ch]`}>Prove it once. Let recruiters come to you.</h2>
            <div className="mt-9 flex flex-col items-center justify-center gap-4 sm:flex-row sm:gap-7">
              <Button href="/signup?role=candidate" size="lg">
                Start as Student
              </Button>
              <Button href="/signup?role=recruiter" variant="plain" className="text-[17px]">
                Hiring? Start as a recruiter
              </Button>
            </div>
            <p className="mt-8 text-[14px] text-[var(--color-text-secondary)]">
              Want to look around first? Open the{" "}
              <Link href="/dashboard/student" className="text-[var(--color-accent-ink)] hover:underline">
                candidate demo
              </Link>{" "}
              or the{" "}
              <Link href="/dashboard/company" className="text-[var(--color-accent-ink)] hover:underline">
                recruiter demo
              </Link>
              .
            </p>
          </Reveal>
        </Section>
      </main>
      <LandingFooter />
    </div>
  );
}
