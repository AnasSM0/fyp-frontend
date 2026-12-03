import Link from "next/link";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { GlassBar } from "@/components/ui/glass-bar";
import { ThemeToggle } from "@/components/ui/theme-toggle";

const LINKS = [
  { label: "How it works", href: "#how-it-works" },
  { label: "Features", href: "#features" },
  { label: "Rankings", href: "#rankings" },
];

/** apple.com-style global nav: thin, translucent, quiet. */
export function LandingNav() {
  return (
    <GlassBar as="nav" className="fixed inset-x-0 top-0 z-50">
      <div className="mx-auto flex h-12 max-w-[1080px] items-center justify-between px-5 md:px-10">
        <Link href="/" aria-label="HirdUp home" className="flex items-center">
          <BrandLogo imageClassName="h-6" priority />
        </Link>
        <div className="hidden items-center gap-8 md:flex">
          {LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="text-[13px] text-[var(--color-text-secondary)] transition-colors duration-150 hover:text-[var(--color-text-primary)]"
            >
              {link.label}
            </a>
          ))}
        </div>
        <div className="flex items-center gap-3">
          <ThemeToggle />
          <Link
            href="/login"
            className="text-[13px] text-[var(--color-text-secondary)] transition-colors duration-150 hover:text-[var(--color-text-primary)]"
          >
            Log in
          </Link>
          <Button href="/signup?role=candidate" size="sm">
            Sign up
          </Button>
        </div>
      </div>
    </GlassBar>
  );
}
