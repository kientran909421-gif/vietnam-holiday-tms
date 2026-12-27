import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { checkLivePermission, getLiveUserAuth } from "@/lib/auth/permissions-db";
import { SecurityControlCenter } from "@/components/settings/security-control-center";

export default async function SettingsPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const live = await getLiveUserAuth(session.userId);
  if (!live || !live.isActive || !checkLivePermission(live, "settings", "view")) {
    redirect("/");
  }

  const canEdit = Boolean(checkLivePermission(live, "settings", "edit"));
  const canDelete = Boolean(checkLivePermission(live, "settings", "delete"));

  return (
    <SecurityControlCenter
      canEdit={canEdit}
      canDelete={canDelete}
      currentUserId={live.userId}
    />
  );
}
