import { redirect } from "next/navigation";
import { getLiveSession } from "@/lib/auth/session";
import { checkLivePermission } from "@/lib/auth/permissions-db";
import { SecurityControlCenter } from "@/components/settings/security-control-center";

export default async function SettingsPage() {
  const live = await getLiveSession();
  if (!live) redirect("/login");
  if (!checkLivePermission(live, "settings", "view")) {
    redirect("/");
  }

  const canEdit = Boolean(checkLivePermission(live, "settings", "edit"));
  const canDelete = Boolean(checkLivePermission(live, "settings", "delete"));

  return (
    <SecurityControlCenter
      canEdit={canEdit}
      canDelete={canDelete}
      isSuperAdmin={live.role === "SUPER_ADMIN"}
      currentUserId={live.userId}
    />
  );
}
