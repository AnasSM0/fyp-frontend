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
  onSignOut,
}: {
  nav: DashboardNavItem[];
  title: string;
  subtitle: string;
  homeHref: string;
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
        className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--color-text-primary)] transition-colors duration-150 hover:bg-[var(--color-bg-subtle)]"
      >
        <Menu className="h-5 w-5" strokeWidth={1.75} aria-hidden />
      </button>
      {/* Portal: the glass header's backdrop-filter makes it the containing block for position: fixed. */}
      {open && createPortal(
        <div className="fixed inset-0 z-[100] overscroll-contain bg-black/30" onClick={() => setOpen(false)}>
          <div
            ref={panelRef}
            id="mobile-navigation"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation"
            className="flex h-full w-[86vw] max-w-[320px] flex-col overflow-y-auto bg-[var(--color-bg-secondary)] p-4 shadow-float"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-6 flex items-center justify-between">
              <Link href={homeHref} onClick={() => setOpen(false)} className="flex items-center gap-3">
                <div>
                  <BrandLogo imageClassName="h-7" />
                  <span className="sr-only">{title}</span>
                  <div className="text-[12px] text-[var(--color-text-secondary)]">{subtitle}</div>
                </div>
              </Link>
              <button
                ref={closeRef}
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close navigation"
                className="rounded-full p-2 text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)]"
              >
                <X className="h-5 w-5" aria-hidden />
              </button>
            </div>
            <nav className="flex-1 space-y-1" aria-label="Main">
              {nav.map(({ href, icon: Icon, label }) => {
                const active = isActiveHref(pathname, href, homeHref);
                return (
                  <Link
                    key={href}
                    href={href}
                    onClick={() => setOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex h-11 items-center gap-3 rounded-[8px] px-3 text-[15px]",
                      active
                        ? "bg-[var(--color-bg-primary)] font-medium text-[var(--color-text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.06)] dark:bg-[#2C2C2E]"
                        : "text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)]"
                    )}
                  >
                    <Icon className="h-[18px] w-[18px] text-[var(--color-text-secondary)]" strokeWidth={1.5} aria-hidden />
                    {label}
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
                className="mt-4 flex h-11 w-full items-center gap-3 rounded-[8px] border-t border-[var(--color-border-subtle)] px-3 text-left text-[15px] text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)]"
              >
                <LogOut className="h-[18px] w-[18px] text-[var(--color-text-secondary)]" strokeWidth={1.5} aria-hidden />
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
