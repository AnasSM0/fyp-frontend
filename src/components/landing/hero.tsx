import { Button } from "@/components/ui/button";
import { ProductPicture } from "./product-picture";

/** Left-aligned hero: headline with a muted continuation, one paragraph, two actions, then the product picture. */
export function Hero() {
  return (
    <section className="px-5 pt-12 md:px-8 md:pt-16">
      <div data-reveal className="mx-auto max-w-[1080px]">
        <h1 className="hero-step max-w-[860px] text-balance text-[36px] font-semibold leading-[1.1] tracking-[-0.03em] text-[var(--color-text-primary)] md:text-hero">
          Technical interviews, marked and searchable.{" "}
          <span className="text-[var(--color-text-muted)]">
            Students prove skill once. Recruiters find them by what they can do.
          </span>
        </h1>
        <p className="hero-step hero-step-2 mt-5 max-w-[60ch] text-[17px] leading-[1.5] text-[var(--color-text-secondary)]">
          Take one structured interview for your target role. Every answer gets a mark and the reason for it. Recruiters
          search the marked results and send interview requests with the role and salary range.
        </p>
        <div className="hero-step hero-step-3 mt-7 flex flex-wrap gap-2.5">
          <Button href="/signup?role=candidate" size="lg">
            Start as Student
          </Button>
          <Button href="/signup?role=recruiter" variant="secondary" size="lg">
            Hiring? Start as a recruiter
          </Button>
        </div>
        <div className="hero-step hero-step-4 mt-10 md:mt-14">
          <ProductPicture />
        </div>
      </div>
    </section>
  );
}
