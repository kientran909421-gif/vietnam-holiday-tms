"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Globe2,
  KeyRound,
  LogOut,
  Menu,
  Moon,
  Search,
  Sun,
  X,
} from "lucide-react";
import { SIDEBAR_NAV_ITEMS } from "@/config/navigation";
import { useBusinessLine, type BusinessLineFilter } from "@/components/providers/app-providers";
import { hasPermission, ROLE_LABELS } from "@/lib/auth/rbac";
import type { SessionUser } from "@/lib/auth/session";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { FormDialog } from "@/components/ui/form-dialog";
import { NotificationBell } from "@/components/layout/notification-bell";
import { PASSWORD_RULE } from "@/lib/auth/password-rule";
import { sendJson } from "@/lib/client-api";

interface AppShellProps {
  user: SessionUser;
  permissionMap?: Record<string, string>;
  children: React.ReactNode;
}

const BUSINESS_LINES: Array<{ value: BusinessLineFilter; label: string }> = [
  { value: "ALL", label: "Tất cả" },
  { value: "DOMESTIC", label: "Nội địa" },
  { value: "INBOUND", label: "Inbound" },
];

export function AppShell({ user, permissionMap, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const { businessLine, setBusinessLine } = useBusinessLine();
  const [collapsed, setCollapsed] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [searchResults, setSearchResults] = React.useState<
    Array<{ type: string; title: string; subtitle: string; href: string }>
  >([]);
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [loggingOut, setLoggingOut] = React.useState(false);
  const [passwordOpen, setPasswordOpen] = React.useState(false);

  React.useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
        if (res.ok) {
          const json = await res.json();
          setSearchResults(json.results ?? []);
          setSearchOpen(true);
        }
      } catch {
        setSearchResults([]);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const visibleNavItems = React.useMemo(
    () =>
      SIDEBAR_NAV_ITEMS.filter((item) =>
        permissionMap
          ? Boolean(permissionMap[`${item.module}:view`])
          : hasPermission(user.role, item.module, "view")
      ),
    [user.role, permissionMap]
  );

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      router.push("/login");
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  }

  function renderNavLinks(isCompact: boolean) {
    return (
      <nav className="flex-1 space-y-1 overflow-y-auto px-2 py-3">
        {visibleNavItems.map((item) => {
          const Icon = item.icon;
          const isActive =
            item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);

          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              title={isCompact ? item.label : undefined}
              className={cn(
                "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                isActive
                  ? "bg-accent text-accent-foreground shadow-sm"
                  : "text-slate-300 hover:bg-white/10 hover:text-white"
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {!isCompact && <span className="truncate">{item.label}</span>}
            </Link>
          );
        })}
      </nav>
    );
  }

  return (
    <div className="flex min-h-screen bg-background">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          "hidden shrink-0 flex-col border-r border-navy-700/60 bg-navy-800 text-white transition-all duration-200 print:hidden lg:flex",
          collapsed ? "w-16" : "w-64"
        )}
      >
        <div className="flex h-14 items-center justify-between border-b border-white/10 px-3">
          {!collapsed && (
            <Link href="/" className="flex items-center gap-2.5 overflow-hidden">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-accent font-bold text-white">
                VH
              </div>
              <div className="truncate">
                <p className="truncate text-sm font-semibold tracking-tight text-white">
                  VietNam Holiday
                </p>
                <p className="truncate text-[10px] uppercase tracking-wider text-slate-400">
                  Enterprise TMS
                </p>
              </div>
            </Link>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            className="rounded-md p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
            aria-label={collapsed ? "Mở rộng menu" : "Thu gọn menu"}
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        {renderNavLinks(collapsed)}

        <div className="border-t border-white/10 p-3">
          {!collapsed ? (
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-white">{user.fullName}</p>
                <p className="truncate text-[11px] text-slate-400">
                  {ROLE_LABELS[user.role]}
                </p>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                disabled={loggingOut}
                title="Đăng xuất"
                className="rounded-md p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              title="Đăng xuất"
              className="mx-auto flex rounded-md p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
            >
              <LogOut className="h-4 w-4" />
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 flex w-64 flex-col bg-navy-800 text-white shadow-xl">
            <div className="flex h-14 items-center justify-between border-b border-white/10 px-4">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-md bg-accent font-bold text-white">
                  VH
                </div>
                <span className="text-sm font-semibold">VietNam Holiday</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="rounded-md p-1.5 text-slate-300 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {renderNavLinks(false)}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Header */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b bg-card/95 px-4 backdrop-blur print:hidden lg:px-6">
          <div className="flex flex-1 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-md p-2 text-muted-foreground hover:bg-muted lg:hidden"
              aria-label="Mở menu điều hướng"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="relative hidden w-full max-w-sm md:block">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <input
                type="search"
                value={searchQuery}
                onFocus={() => searchResults.length > 0 && setSearchOpen(true)}
                onBlur={() => setTimeout(() => setSearchOpen(false), 180)}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm nhanh mã booking, tour, khách hàng..."
                className="h-9 w-full rounded-md border border-input bg-background pl-8 pr-3 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
              {searchOpen && searchResults.length > 0 && (
                <div className="absolute left-0 right-0 top-10 z-50 max-h-80 overflow-y-auto rounded-md border bg-card p-1 shadow-lg">
                  {searchResults.map((item, idx) => (
                    <Link
                      key={idx}
                      href={item.href}
                      onClick={() => {
                        setSearchOpen(false);
                        setSearchQuery("");
                      }}
                      className="flex items-center justify-between gap-2 rounded px-2.5 py-2 text-xs hover:bg-muted"
                    >
                      <span className="truncate font-medium text-foreground">{item.title}</span>
                      <Badge variant="secondary" className="shrink-0 text-[10px]">
                        {item.type}
                      </Badge>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Header Controls */}
          <div className="flex items-center gap-2">
            {/* Domestic / Inbound Switcher */}
            <div
              className="inline-flex items-center rounded-md border bg-muted/60 p-0.5"
              role="group"
              aria-label="Bộ lọc mảng kinh doanh"
            >
              <Globe2 className="mx-1.5 hidden h-3.5 w-3.5 text-muted-foreground sm:block" />
              {BUSINESS_LINES.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setBusinessLine(option.value)}
                  className={cn(
                    "rounded px-2.5 py-1 text-xs font-medium transition-colors",
                    businessLine === option.value
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>

            <Link
              href="/operations"
              title="Lịch điều hành"
              className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-input bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <Calendar className="h-4 w-4" />
            </Link>

            <NotificationBell />

            <Button
              variant="outline"
              size="icon"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              aria-label="Đổi giao diện sáng/tối"
            >
              <Sun className="h-4 w-4 rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
              <Moon className="absolute h-4 w-4 rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
            </Button>

            <div className="hidden items-center gap-2 border-l pl-3 sm:flex">
              <Badge variant="accent">{ROLE_LABELS[user.role]}</Badge>
            </div>

            <Button
              variant="outline"
              size="icon"
              onClick={() => setPasswordOpen(true)}
              title="Đổi mật khẩu"
              aria-label="Đổi mật khẩu"
            >
              <KeyRound className="h-4 w-4" />
            </Button>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6">{children}</main>
      </div>

      {passwordOpen && (
        <FormDialog
          title="Đổi mật khẩu"
          description="Các thiết bị khác đang đăng nhập bằng tài khoản này sẽ bị đăng xuất."
          fields={[
            {
              name: "currentPassword",
              label: "Mật khẩu hiện tại",
              type: "password",
              required: true,
              wide: true,
            },
            {
              name: "newPassword",
              label: "Mật khẩu mới",
              type: "password",
              required: true,
              hint: PASSWORD_RULE,
            },
            {
              name: "confirmPassword",
              label: "Nhập lại mật khẩu mới",
              type: "password",
              required: true,
            },
          ]}
          submitLabel="Đổi mật khẩu"
          onSubmit={async ({ confirmPassword, ...values }) => {
            if (confirmPassword !== values.newPassword) {
              throw new Error("Hai lần nhập mật khẩu mới không giống nhau.");
            }
            await sendJson("POST", "/api/auth/change-password", values);
            alert("Đã đổi mật khẩu.");
          }}
          onClose={() => setPasswordOpen(false)}
        />
      )}
    </div>
  );
}
