import { NextResponse } from "next/server";
import { clearSessionCookie, getSession } from "@/lib/auth/session";
import { recordAuditLog } from "@/lib/audit";

export async function POST() {
  const session = await getSession();
  if (session) {
    await recordAuditLog({
      actorUserId: session.userId,
      entityType: "User",
      entityId: session.userId,
      action: "LOGOUT",
    });
  }
  await clearSessionCookie();
  return NextResponse.json({ success: true });
}
