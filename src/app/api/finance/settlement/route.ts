import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { recordAuditLog } from "@/lib/audit";

const settleSchema = z.object({
  departureId: z.string().uuid(),
});

export async function POST(request: Request) {
  const auth = await requireApiPermission("finance", "approve");
  if (auth.error) return auth.error;

  try {
    const body = await request.json();
    const parsed = settleSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Thiếu departureId." }, { status: 400 });
    }

    const dep = await prisma.departure.update({
      where: { id: parsed.data.departureId },
      data: {
        status: "SETTLED",
        isLocked: true,
        lockedAt: new Date(),
      },
    });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Departure",
      entityId: dep.id,
      action: "SETTLE_AND_LOCK",
      newValues: { code: dep.code, status: "SETTLED", isLocked: true },
    });

    return NextResponse.json({ departure: dep });
  } catch (error) {
    console.error("[POST /api/finance/settlement]", error);
    return NextResponse.json({ error: "Không thể chốt sổ quyết toán tour." }, { status: 500 });
  }
}
