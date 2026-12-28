import { redirect } from "next/navigation";
import { getLiveSession, toSessionUser } from "@/lib/auth/session";
import { AppShell } from "@/components/layout/app-shell";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const live = await getLiveSession();
  if (!live) {
    redirect("/login");
  }

  return (
    <AppShell
      user={toSessionUser(live)}
      permissionMap={live.permissionMap}
    >
      {children}
    </AppShell>
  );
}
