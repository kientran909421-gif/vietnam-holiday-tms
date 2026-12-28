"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { Bell } from "lucide-react";
import { getJson, sendJson } from "@/lib/client-api";
import { cn } from "@/lib/utils";

interface Notification {
  id: string;
  title: string;
  message: string;
  severity: string;
  isRead: boolean;
  createdAt: string;
}

/** Notifications of the signed-in user. The list is refreshed on every page change. */
export function NotificationBell() {
  const pathname = usePathname();
  const [items, setItems] = React.useState<Notification[]>([]);
  const [open, setOpen] = React.useState(false);
  const unread = items.filter((n) => !n.isRead).length;

  const load = React.useCallback(async () => {
    try {
      setItems((await getJson<{ notifications: Notification[] }>("/api/notifications")).notifications);
    } catch {
      // The bell is not worth an error message; the next page change tries again.
    }
  }, []);

  React.useEffect(() => {
    load();
  }, [load, pathname]);

  async function markRead(id?: string) {
    try {
      await sendJson("PATCH", "/api/notifications", { id });
    } finally {
      load();
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        aria-label={`Thông báo${unread > 0 ? `, ${unread} chưa đọc` : ""}`}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-md border border-input bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <Bell className="h-4 w-4" />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 rounded-full bg-destructive px-1.5 text-[10px] font-semibold text-white">
            {unread}
          </span>
        )}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-11 z-50 max-h-96 w-80 overflow-y-auto rounded-md border bg-card shadow-lg">
            <div className="flex items-center justify-between border-b px-3 py-2 text-xs">
              <span className="font-semibold">Thông báo</span>
              {unread > 0 && (
                <button
                  type="button"
                  className="text-accent hover:underline"
                  onClick={() => markRead()}
                >
                  Đánh dấu đã đọc hết
                </button>
              )}
            </div>
            {items.length === 0 ? (
              <p className="p-4 text-center text-xs text-muted-foreground">Chưa có thông báo.</p>
            ) : (
              items.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => !n.isRead && markRead(n.id)}
                  className={cn(
                    "block w-full border-b px-3 py-2 text-left text-xs last:border-0 hover:bg-muted",
                    !n.isRead && "bg-accent/5"
                  )}
                >
                  <p
                    className={cn(
                      n.isRead ? "font-medium" : "font-semibold",
                      n.severity === "CRITICAL" && "text-destructive"
                    )}
                  >
                    {n.title}
                  </p>
                  <p className="text-muted-foreground">{n.message}</p>
                  <p className="text-[10px] text-muted-foreground">
                    {new Date(n.createdAt).toLocaleString("vi-VN")}
                  </p>
                </button>
              ))
            )}
          </div>
        </>
      )}
    </div>
  );
}
