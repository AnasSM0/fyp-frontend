"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LucideIcon, Menu, X } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { BrandLogo } from "@/components/brand-logo";

export interface DashboardNavItem {
  href: string;
  icon: LucideIcon;
  label: string;
}

export function MobileDashboardNav({
  nav,
  title,
  subtitle,
  homeHref,
}: {
  nav: DashboardNavItem[];
  title: string;
  subtitle: string;
  homeHref: string;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  return (
    <div className="md:hidden">
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open navigation"
        className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--color-text-primary)] transition-colors duration-150 hover:bg-[var(--color-bg-subtle)]"
      >
        <Menu className="h-5 w-5" strokeWidth={1.75} />
      </button>
      {open && (
        <div className="fixed inset-0 z-[100] bg-black/30" onClick={() => setOpen(false)}>
          <div className="h-full w-[86vw] max-w-[320px] bg-[var(--color-bg-secondary)] p-4 shadow-float" onClick={(event) => event.stopPropagation()}>
            <div className="mb-6 flex items-center justify-between">
              <Link href={homeHref} onClick={() => setOpen(false)} className="flex items-center gap-3">
                <div>
                  <BrandLogo imageClassName="h-7" />
                  <span className="sr-only">{title}</span>
                  <div className="text-[12px] text-[var(--color-text-secondary)]">{subtitle}</div>
                </div>
              </Link>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close navigation"
                className="rounded-full p-2 text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="space-y-1">
              {nav.map(({ href, icon: Icon, label }) => {
                const active = pathname === href;
                return (
                  <Link
                    key={href}
                    href={href}
                    onClick={() => setOpen(false)}
                    className={cn(
                      "flex h-11 items-center gap-3 rounded-[8px] px-3 text-[15px]",
                      active
                        ? "bg-[var(--color-bg-primary)] font-medium text-[var(--color-text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.06)] dark:bg-[#2C2C2E]"
                        : "text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)]"
                    )}
                  >
                    <Icon className="h-[18px] w-[18px] text-[var(--color-text-secondary)]" strokeWidth={1.5} />
                    {label}
                  </Link>
                );
              })}
            </nav>
          </div>
        </div>
      )}
    </div>
  );
}
