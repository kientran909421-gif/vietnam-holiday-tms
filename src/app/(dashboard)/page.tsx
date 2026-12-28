import { redirect } from "next/navigation";
import { getLiveSession } from "@/lib/auth/session";
import { SIDEBAR_NAV_ITEMS } from "@/config/navigation";
import { ExecutiveDashboard } from "@/components/dashboard/executive-dashboard";

export default async function DashboardPage() {
  const live = await getLiveSession();
  // Guides have no dashboard, so they start on the first page they may open.
  if (live && !live.permissionMap["dashboard:view"]) {
    const first = SIDEBAR_NAV_ITEMS.find((item) => live.permissionMap[`${item.module}:view`]);
    if (first) redirect(first.href);
  }
  return <ExecutiveDashboard />;
}
