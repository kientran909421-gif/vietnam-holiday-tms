import { redirect } from "next/navigation";
import { getLiveSession } from "@/lib/auth/session";
import { checkLivePermission } from "@/lib/auth/permissions-db";
import { CompanyCard } from "@/components/settings/company-card";
import { SecurityControlCenter } from "@/components/settings/security-control-center";

export default async function SettingsPage() {
  const live = await getLiveSession();
  if (!live) redirect("/login");
  if (!checkLivePermission(live, "settings", "view")) {
    redirect("/");
  }

  // The API only lets Super Admin change accounts and permissions.
  const canEdit =
    live.role === "SUPER_ADMIN" && Boolean(checkLivePermission(live, "settings", "edit"));
  const canDelete = Boolean(checkLivePermission(live, "settings", "delete"));

  return (
    <div className="space-y-6">
      <CompanyCard />
      <SecurityControlCenter
        canEdit={canEdit}
        canDelete={canDelete}
        currentUserId={live.userId}
      />
    </div>
  );
}
