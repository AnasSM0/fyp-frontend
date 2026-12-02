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
    window.addEventListener("mousedown", onClick);
    return () => window.removeEventListener("mousedown", onClick);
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
        onClick={() => setOpen((value) => !value)}
        className="relative flex h-10 w-10 items-center justify-center rounded-full text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-accent)]"
      >
        <Bell className="h-5 w-5" />
        {unread > 0 && (
          <span className="absolute right-1 top-1 min-w-[18px] rounded-full bg-[var(--color-warning)] px-1 text-center text-[10px] font-bold leading-[18px] text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 top-12 z-[80] w-[340px] rounded-[14px] border border-[var(--color-border)] bg-[var(--color-card)] shadow-xl">
          <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-3">
            <span className="text-[14px] font-bold text-[var(--color-text-primary)]">Notifications</span>
            {unread > 0 && (
              <button type="button" onClick={() => void readAll()} className="text-[12px] font-bold text-[var(--color-accent)]">
                Mark all read
              </button>
            )}
          </div>
          <div className="max-h-[360px] overflow-y-auto">
            {items.length === 0 && <p className="px-4 py-6 text-center text-[13px] text-[var(--color-text-muted)]">No notifications yet.</p>}
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => void openItem(item)}
                className={cn(
                  "block w-full border-b border-[var(--color-border)] px-4 py-3 text-left last:border-0 hover:bg-[var(--color-bg-secondary)]",
                  !item.read_at && "bg-[var(--color-accent-light)]"
                )}
              >
                <div className="text-[13px] font-bold text-[var(--color-text-primary)]">{item.title}</div>
                {item.body && <div className="mt-0.5 text-[12px] leading-5 text-[var(--color-text-secondary)]">{item.body}</div>}
                <div className="mt-1 text-[11px] text-[var(--color-text-muted)]">{timeAgo(item.created_at)}</div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
