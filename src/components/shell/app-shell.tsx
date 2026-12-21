"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { LogOut, Search, Settings } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { DashboardNavItem, MobileDashboardNav } from "@/components/dashboard/mobile-dashboard-nav";
import { NotificationBell } from "@/components/dashboard/notification-bell";
import { Kbd } from "@/components/ui/kbd";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { useShortcut } from "@/components/ui/use-shortcut";
import { cn } from "@/lib/utils";

export type AppShellProps = {
  portalLabel: string;
  homeHref: string;
  nav: DashboardNavItem[];
  sections?: { title: string; items: DashboardNavItem[] }[];
  /** Keyed by nav label. */
  counts?: Partial<Record<string, number>>;
  isActive: (pathname: string, href: string) => boolean;
  account: { name: string; href: string; caption: string };
  /** Omitted for admin: no search field and no Ctrl K. */
  search?: { placeholder: string; ariaLabel: string; onSubmit: (query: string) => void };
  onSignOut: () => void;
  /** Booth controls such as the Next visitor button. */
  footerExtra?: ReactNode;
  /** Header gear link. Omit to hide it. */
  settingsHref?: string;
  /** Header notification bell. On by default. */
  notifications?: boolean;
  children: ReactNode;
};

const EASE = "transition-colors duration-150 ease-[var(--ease-out)] motion-reduce:transition-none";
const ICON_BUTTON = cn(
  "flex h-8 w-8 items-center justify-center rounded-[6px] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]",
  EASE
);

function initialOf(name: string) {
  const first = name.trim().match(/[\p{L}\p{N}]/u)?.[0];
  return first ? first.toUpperCase() : "?";
}

const noSubscribe = () => () => {};
/** `⌘K` on a Mac, `Ctrl K` elsewhere. The server and first render always say `Ctrl K`. */
function useModHint() {
  const mac = useSyncExternalStore(
    noSubscribe,
    () => navigator.platform.startsWith("Mac"),
    () => false
  );
  return mac ? "⌘K" : "Ctrl K";
}

/** One Linear-style shell for the student, recruiter and admin portals. */
export function AppShell({
  portalLabel,
  homeHref,
  nav,
  sections = [],
  counts = {},
  isActive,
  account,
  search,
  onSignOut,
  footerExtra,
  settingsHref,
  notifications = true,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const current = [...nav, ...sections.flatMap((section) => section.items)].find(({ href }) => isActive(pathname, href));

  return (
    <>
      <a
        href="#app-main"
        className="sr-only z-[200] rounded-[6px] bg-[var(--color-accent)] px-3 py-1.5 text-[13px] font-medium text-white focus:not-sr-only focus:fixed focus:left-4 focus:top-2"
      >
        Skip to content
      </a>

      <aside className="fixed left-0 top-0 z-50 hidden h-dvh w-[208px] flex-col overflow-hidden border-r border-[var(--color-border-subtle)] bg-[var(--color-bg-secondary)] md:flex">
        <div className="flex h-full min-h-0 flex-col px-2.5 pb-3 pt-3">
          <div className="mb-3 flex items-center justify-between gap-2 px-2">
            <Link href={homeHref} className="flex min-w-0 flex-col gap-0.5 rounded-[6px]">
              <BrandLogo imageClassName="h-5" />
              <span className="truncate text-[12px] text-[var(--color-text-muted)]">{portalLabel}</span>
            </Link>
            <span
              aria-hidden
              className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-[6px] border border-[var(--color-border)] bg-[var(--color-bg-subtle)] text-[11px] font-medium text-[var(--color-text-secondary)]"
            >
              {initialOf(account.name)}
            </span>
          </div>

          {search ? <SidebarSearch search={search} /> : null}

          <nav aria-label="Main" className="flex min-h-0 flex-1 flex-col gap-px overflow-y-auto">
            {nav.map((item) => (
              <NavLink key={item.href} item={item} active={isActive(pathname, item.href)} count={counts[item.label]} />
            ))}
            {sections.map((section) => (
              <div key={section.title} className="flex flex-col gap-px">
                <span className="px-2 pb-1 pt-3 text-[11.5px] font-medium text-[var(--color-text-muted)]">{section.title}</span>
                {section.items.map((item) => (
                  <NavLink key={item.href} item={item} active={isActive(pathname, item.href)} count={counts[item.label]} />
                ))}
              </div>
            ))}
          </nav>

          <div className="mt-2 flex flex-col gap-1 border-t border-[var(--color-border-subtle)] pt-2">
            <Link
              href={account.href}
              className={cn("flex min-w-0 flex-col rounded-[6px] px-2 py-1.5 hover:bg-[var(--color-bg-subtle)]", EASE)}
            >
              <span className="truncate text-[13px] font-medium text-[var(--color-text-primary)]">{account.name}</span>
              <span className="truncate text-[12px] text-[var(--color-text-muted)]">{account.caption}</span>
            </Link>
            {footerExtra}
            <button
              type="button"
              onClick={onSignOut}
              className={cn(
                "flex h-[30px] w-full items-center gap-2 rounded-[6px] px-2 text-left text-[13px] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]",
                EASE
              )}
            >
              <LogOut className="h-4 w-4 text-[var(--color-text-muted)]" strokeWidth={1.5} aria-hidden />
              Sign Out
            </button>
          </div>
        </div>
      </aside>

      <div className="app-content bg-[var(--color-bg-primary)] md:ml-[208px]">
        <header className="fixed left-0 right-0 top-0 z-40 flex h-12 items-center justify-between gap-3 border-b border-[var(--color-border-subtle)] bg-[var(--color-bg-primary)] px-3 md:left-[208px] md:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <MobileDashboardNav
              nav={[...nav, ...sections.flatMap((section) => section.items)]}
              title="HirdUp"
              subtitle={portalLabel}
              homeHref={homeHref}
              isActive={isActive}
              counts={counts}
              onSignOut={onSignOut}
            />
            <span className="truncate text-[13px] font-medium text-[var(--color-text-primary)]">
              {current?.label ?? portalLabel}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <ThemeToggle />
            {notifications ? <NotificationBell /> : null}
            {settingsHref ? (
              <Link href={settingsHref} aria-label="Open settings" className={ICON_BUTTON}>
                <Settings className="h-4 w-4" strokeWidth={1.5} aria-hidden />
              </Link>
            ) : null}
          </div>
        </header>

        <main id="app-main" tabIndex={-1} className="h-dvh min-h-0 scroll-pt-12 overflow-y-auto pt-12 outline-none">
          {children}
        </main>
      </div>
    </>
  );
}

function NavLink({ item, active, count }: { item: DashboardNavItem; active: boolean; count?: number }) {
  const { href, icon: Icon, label } = item;
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-[30px] shrink-0 items-center gap-2 rounded-[6px] px-2 text-[13px]",
        EASE,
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
}

function SidebarSearch({ search }: { search: NonNullable<AppShellProps["search"]> }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const hint = useModHint();

  useShortcut("k", () => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, { mod: true });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    search.onSubmit(query.trim());
  };

  return (
    <form
      role="search"
      onSubmit={submit}
      className={cn(
        "mx-0.5 mb-3 flex h-[30px] shrink-0 items-center gap-2 rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface)] px-2 focus-within:border-[var(--color-accent)] focus-within:shadow-[var(--shadow-focus)]",
        "transition-[border-color,box-shadow] duration-150 ease-[var(--ease-out)] motion-reduce:transition-none"
      )}
    >
      <Search className="h-3.5 w-3.5 shrink-0 text-[var(--color-text-muted)]" strokeWidth={1.5} aria-hidden />
      <input
        ref={inputRef}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        type="search"
        name="q"
        aria-label={search.ariaLabel}
        placeholder={search.placeholder}
        className="min-w-0 flex-1 text-ellipsis border-none bg-transparent text-[13px] text-[var(--color-text-primary)] outline-none placeholder:text-ellipsis placeholder:text-[var(--color-text-muted)] [&::-webkit-search-cancel-button]:hidden"
      />
      <span aria-hidden className="shrink-0">
        <Kbd>{hint}</Kbd>
      </span>
    </form>
  );
}
