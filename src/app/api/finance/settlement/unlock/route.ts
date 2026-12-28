import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { requireDirector } from "@/lib/finance/access";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { lockDepartureAndBookings } from "@/lib/booking/service";
import { parseBody } from "@/lib/validation";
import { notify } from "@/lib/notify";
import { recordAuditLog } from "@/lib/audit";

const schema = z.object({
  departureId: z.string().uuid("Thiếu departureId."),
  reason: z.string().trim().min(5, "Vui lòng nhập lý do mở khóa sổ"),
});

/** Reopens settled books so a mistake can be corrected. */
export async function POST(request: Request) {
  const auth = await requireApiPermission("finance", "approve");
  if (auth.error) return auth.error;

  try {
    requireDirector(auth);
    const { departureId, reason } = parseBody(schema, await request.json());
    const departure = await prisma.$transaction(async (tx) => {
      const dep = await lockDepartureAndBookings(tx, departureId);
      if (!dep.isLocked) throw new ApiError(409, "Chuyến tour này chưa khóa sổ.");
      return tx.departure.update({
        where: { id: departureId },
        data: { status: "COMPLETED", isLocked: false, lockedAt: null },
      });
    });
    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Departure",
      entityId: departureId,
      action: "UNLOCK_SETTLEMENT",
      oldValues: { status: "SETTLED", isLocked: true },
      newValues: { status: "COMPLETED", isLocked: false, reason },
    });
    await notify({
      roles: ["ACCOUNTANT"],
      type: "SETTLEMENT_UNLOCKED",
      title: `Đã mở khóa sổ chuyến ${departure.code}`,
      message: `Lý do: ${reason}`,
      severity: "WARNING",
      entityType: "Departure",
      entityId: departureId,
    });
    return NextResponse.json({ departure });
  } catch (error) {
    return toErrorResponse("[POST /api/finance/settlement/unlock]", error, "Không thể mở khóa sổ.");
  }
}
