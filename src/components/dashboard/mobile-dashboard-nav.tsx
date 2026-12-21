"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut, LucideIcon, Menu, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { BrandLogo } from "@/components/brand-logo";

export interface DashboardNavItem {
  href: string;
  icon: LucideIcon;
  label: string;
}

function isActiveHref(pathname: string, href: string, homeHref: string) {
  if (href === homeHref) return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Phone navigation: a modal drawer with focus moved in, Esc to close, focus returned to the trigger. */
export function MobileDashboardNav({
  nav,
  title,
  subtitle,
  homeHref,
  isActive,
  counts = {},
  onSignOut,
}: {
  nav: DashboardNavItem[];
  title: string;
  subtitle: string;
  homeHref: string;
  /** Same rule as the sidebar; defaults to exact match for home and prefix match for the rest. */
  isActive?: (pathname: string, href: string) => boolean;
  /** Keyed by nav label. */
  counts?: Partial<Record<string, number>>;
  onSignOut?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const trigger = triggerRef.current;
    closeRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        return;
      }
      if (event.key !== "Tab" || !panelRef.current) return;
      const focusable = panelRef.current.querySelectorAll<HTMLElement>("a[href], button:not([disabled])");
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      trigger?.focus();
    };
  }, [open]);

  return (
    <div className="md:hidden">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open navigation"
        aria-expanded={open}
        aria-controls="mobile-navigation"
        className="flex h-8 w-8 items-center justify-center rounded-[6px] text-[var(--color-text-primary)] transition-colors duration-150 ease-[var(--ease-out)] hover:bg-[var(--color-bg-subtle)] motion-reduce:transition-none"
      >
        <Menu className="h-[18px] w-[18px]" strokeWidth={1.5} aria-hidden />
      </button>
      {/* Portal: keeps the drawer out of the fixed header's stacking context. */}
      {open && createPortal(
        <div className="fixed inset-0 z-[100] overscroll-contain bg-black/40" onClick={() => setOpen(false)}>
          <div
            ref={panelRef}
            id="mobile-navigation"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation"
            className="flex h-full w-[86vw] max-w-[300px] flex-col overflow-y-auto border-r border-[var(--color-border-subtle)] bg-[var(--color-bg-secondary)] px-2.5 py-3 shadow-float"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between px-2">
              <Link href={homeHref} onClick={() => setOpen(false)} className="flex flex-col gap-0.5">
                <BrandLogo imageClassName="h-5" />
                <span className="sr-only">{title}</span>
                <span className="text-[12px] text-[var(--color-text-muted)]">{subtitle}</span>
              </Link>
              <button
                ref={closeRef}
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close navigation"
                className="flex h-8 w-8 items-center justify-center rounded-[6px] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
              >
                <X className="h-[18px] w-[18px]" strokeWidth={1.5} aria-hidden />
              </button>
            </div>
            <nav className="flex flex-1 flex-col gap-px" aria-label="Main">
              {nav.map(({ href, icon: Icon, label }) => {
                const active = isActive ? isActive(pathname, href) : isActiveHref(pathname, href, homeHref);
                const count = counts[label];
                return (
                  <Link
                    key={href}
                    href={href}
                    onClick={() => setOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex h-10 shrink-0 items-center gap-2.5 rounded-[6px] px-2 text-[14px]",
                      active
                        ? "bg-[var(--color-bg-subtle)] font-medium text-[var(--color-text-primary)] shadow-[inset_0_0_0_1px_var(--color-border-subtle)]"
                        : "text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
                    )}
                  >
                    <Icon
                      className={cn("h-4 w-4 shrink-0", active ? "text-[var(--color-accent-ink)]" : "text-[var(--color-text-muted)]")}
                      strokeWidth={1.5}
                      aria-hidden
                    />
                    <span className="truncate">{label}</span>
                    {count ? (
                      <span
                        aria-label={`${count} pending`}
                        className="ml-auto min-w-[18px] shrink-0 rounded-full border border-[var(--color-border)] px-1.5 text-center text-[11px] leading-4 tabular-nums text-[var(--color-text-secondary)]"
                      >
                        {count}
                      </span>
                    ) : null}
                  </Link>
                );
              })}
            </nav>
            {onSignOut && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onSignOut();
                }}
                className="mt-3 flex h-10 w-full items-center gap-2.5 rounded-[6px] px-2 text-left text-[14px] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
              >
                <LogOut className="h-4 w-4 text-[var(--color-text-muted)]" strokeWidth={1.5} aria-hidden />
                Sign Out
              </button>
            )}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
