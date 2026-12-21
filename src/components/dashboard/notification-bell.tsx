"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell } from "lucide-react";
import {
  getNotifications,
  getUnreadNotificationCount,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/lib/api/notification-service";
import type { AppNotification } from "@/lib/api/types";
import { cn } from "@/lib/utils";

const POLL_MS = 30_000;

function timeAgo(iso: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`;
}

/** In-app alerts with read state; polls the unread count every 30 seconds. */
export function NotificationBell() {
  const router = useRouter();
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AppNotification[]>([]);
  const panelRef = useRef<HTMLDivElement>(null);

  const refreshCount = useCallback(() => {
    getUnreadNotificationCount()
      .then((response) => setUnread(response.unread_count))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    refreshCount();
    const timer = window.setInterval(refreshCount, POLL_MS);
    return () => window.clearInterval(timer);
  }, [refreshCount]);

  useEffect(() => {
    if (!open) return;
    getNotifications()
      .then((response) => {
        setItems(response.items);
        setUnread(response.unread_count);
      })
      .catch(() => undefined);
    const onClick = (event: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onFocusIn = (event: FocusEvent) => {
      if (panelRef.current && !panelRef.current.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", onClick);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("focusin", onFocusIn);
    return () => {
      window.removeEventListener("mousedown", onClick);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("focusin", onFocusIn);
    };
  }, [open]);

  const openItem = async (item: AppNotification) => {
    if (!item.read_at) {
      await markNotificationRead(item.id).catch(() => undefined);
      setUnread((value) => Math.max(0, value - 1));
    }
    setOpen(false);
    if (item.link) router.push(item.link);
  };

  const readAll = async () => {
    await markAllNotificationsRead().catch(() => undefined);
    setUnread(0);
    setItems((current) => current.map((item) => ({ ...item, read_at: item.read_at ?? new Date().toISOString() })));
  };

  return (
    <div className="relative" ref={panelRef}>
      <button
        type="button"
        aria-label={unread ? `${unread} unread notifications` : "Notifications"}
        aria-expanded={open}
        aria-controls="notification-panel"
        onClick={() => setOpen((value) => !value)}
        className="relative flex h-8 w-8 items-center justify-center rounded-[6px] text-[var(--color-text-secondary)] transition-colors duration-150 ease-[var(--ease-out)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)] motion-reduce:transition-none"
      >
        <Bell className="h-4 w-4" strokeWidth={1.5} aria-hidden />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 min-w-[16px] rounded-full bg-[var(--color-text-primary)] px-1 text-center text-[10px] font-semibold leading-[16px] text-[var(--color-bg-primary)] tabular-nums">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div id="notification-panel" role="region" aria-label="Notifications" className="absolute right-0 top-10 z-[80] w-[min(340px,calc(100vw-2rem))] overflow-hidden rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface)] shadow-float max-sm:fixed max-sm:inset-x-3 max-sm:top-14 max-sm:w-auto">
          <div className="flex items-center justify-between border-b border-[var(--color-border-subtle)] px-3 py-2.5">
            <span className="text-[13px] font-semibold text-[var(--color-text-primary)]">Notifications</span>
            {unread > 0 && (
              <button type="button" onClick={() => void readAll()} className="text-[12.5px] font-medium text-[var(--color-accent-ink)] hover:underline underline-offset-4">
                Mark all read
              </button>
            )}
          </div>
          <div className="max-h-[360px] overflow-y-auto">
            {items.length === 0 && <p className="px-3 py-6 text-center text-[13px] text-[var(--color-text-muted)]">No notifications yet.</p>}
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => void openItem(item)}
                className={cn(
                  "flex w-full gap-2.5 border-b border-[var(--color-border-subtle)] px-3 py-2.5 text-left last:border-0 hover:bg-[var(--color-bg-subtle)]",
                  "transition-colors duration-150 ease-[var(--ease-out)] motion-reduce:transition-none"
                )}
              >
                <span
                  aria-hidden
                  className={cn("mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full", item.read_at ? "bg-transparent" : "bg-[var(--color-text-primary)]")}
                />
                <span className="min-w-0 flex-1">
                  <span className={cn("block text-[13px]", item.read_at ? "text-[var(--color-text-secondary)]" : "font-medium text-[var(--color-text-primary)]")}>
                    {item.title}
                    {!item.read_at && <span className="sr-only"> (unread)</span>}
                  </span>
                  {item.body && <span className="mt-0.5 block text-[12px] leading-5 text-[var(--color-text-secondary)]">{item.body}</span>}
                  <span className="mt-1 block text-[11px] tabular-nums text-[var(--color-text-muted)]">{timeAgo(item.created_at)}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
