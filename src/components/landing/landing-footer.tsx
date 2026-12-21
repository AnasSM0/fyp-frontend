import Link from "next/link";
import { BrandLogo } from "@/components/brand-logo";

const LINKS = [
  { label: "How it works", href: "#how-it-works" },
  { label: "Rankings", href: "#rankings" },
  { label: "Log in", href: "/login" },
  { label: "Terms", href: "/terms" },
  { label: "Privacy", href: "/privacy" },
];

export function LandingFooter() {
  return (
    <footer className="border-t border-[var(--color-border-subtle)] px-5 py-8 md:px-8">
      <div className="mx-auto flex max-w-[1080px] flex-col gap-5 text-[12.5px] text-[var(--color-text-muted)] md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-4">
          <BrandLogo imageClassName="h-5" />
          <span className="tabular-nums">© 2026 HirdUp</span>
        </div>
        <nav className="flex flex-wrap gap-x-6 gap-y-2" aria-label="Footer">
          {LINKS.map((link) => (
            <Link
              key={link.label}
              href={link.href}
              className="transition-colors duration-150 hover:text-[var(--color-text-primary)] motion-reduce:transition-none"
            >
              {link.label}
            </Link>
          ))}
        </nav>
      </div>
    </footer>
  );
}
