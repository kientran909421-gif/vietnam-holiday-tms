import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { getLiveUserAuth } from "@/lib/auth/permissions-db";
import { AppShell } from "@/components/layout/app-shell";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  const live = await getLiveUserAuth(session.userId);
  if (!live || !live.isActive) {
    redirect("/login");
  }

  return (
    <AppShell
      user={{
        userId: live.userId,
        email: live.email,
        fullName: live.fullName,
        role: live.role,
        employeeId: live.employeeId,
        departmentId: live.departmentId,
        guideId: live.guideId,
      }}
      permissionMap={live.permissionMap}
    >
      {children}
    </AppShell>
  );
}
