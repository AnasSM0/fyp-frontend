import Link from "next/link";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/ui/theme-toggle";

const LINKS = [
  { label: "How it works", href: "#how-it-works" },
  { label: "For recruiters", href: "/signup?role=recruiter" },
  { label: "Rankings", href: "#rankings" },
];

const TEXT_LINK =
  "text-[13.5px] text-[var(--color-text-secondary)] transition-colors duration-150 hover:text-[var(--color-text-primary)] motion-reduce:transition-none";

/** Landing nav: solid, with a hairline underneath. */
export function LandingNav() {
  return (
    <nav aria-label="Main" className="sticky top-0 z-50 border-b border-[var(--color-border-subtle)] bg-[var(--color-bg-primary)] px-5 md:px-8">
      <div className="mx-auto flex h-14 max-w-[1080px] items-center gap-8">
        <Link href="/" aria-label="HirdUp home" className="flex shrink-0 items-center">
          <BrandLogo imageClassName="h-6" priority />
        </Link>
        <div className="hidden items-center gap-6 md:flex">
          {LINKS.map((link) => (
            <Link key={link.label} href={link.href} className={TEXT_LINK}>
              {link.label}
            </Link>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2 sm:gap-3">
          <ThemeToggle />
          <Link href="/login" className={TEXT_LINK}>
            Log in
          </Link>
          <Button href="/signup?role=candidate">Sign up</Button>
        </div>
      </div>
    </nav>
  );
}
