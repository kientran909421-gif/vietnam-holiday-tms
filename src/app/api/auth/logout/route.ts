import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { clearSessionCookie, getLiveSession } from "@/lib/auth/session";
import { recordAuditLog } from "@/lib/audit";

/** Signs out on every device: a copied token stops working as well. */
export async function POST() {
  try {
    const live = await getLiveSession();
    if (live) {
      await prisma.user.update({
        where: { id: live.userId },
        data: { sessionVersion: { increment: 1 } },
      });
      await recordAuditLog({
        actorUserId: live.userId,
        entityType: "User",
        entityId: live.userId,
        action: "LOGOUT",
      });
    }
  } catch (error) {
    console.error("[POST /api/auth/logout]", error);
  }
  await clearSessionCookie();
  return NextResponse.json({ success: true });
}
