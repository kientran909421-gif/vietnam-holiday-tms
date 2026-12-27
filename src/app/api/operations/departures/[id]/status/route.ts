import { NextResponse } from "next/server";
import { z } from "zod";
import { DepartureStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { assertDepartureOpsScope } from "@/lib/auth/scope-guard";
import { recordAuditLog } from "@/lib/audit";

const statusSchema = z.object({
  status: z.nativeEnum(DepartureStatus),
});

/**
 * Operations status progression:
 * When a Departure transitions to OPERATING, linked confirmed/paid Bookings
 * automatically move to OPERATING as well (zero double-entry).
 */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiPermission("operations", "edit");
  if (auth.error) return auth.error;

  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = statusSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Trạng thái không hợp lệ." }, { status: 400 });
    }

    const existing = await prisma.departure.findUnique({ where: { id } });
    if (!existing || existing.deletedAt) {
      return NextResponse.json({ error: "Không tìm thấy chuyến khởi hành." }, { status: 404 });
    }

    const scopeError = assertDepartureOpsScope(auth, existing.opsStaffId);
    if (scopeError) return scopeError;
    if (existing.isLocked) {
      return NextResponse.json(
        { error: "Chuyến tour đã chốt sổ quyết toán, không thể đổi trạng thái." },
        { status: 409 }
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const dep = await tx.departure.update({
        where: { id },
        data: { status: parsed.data.status },
      });

      if (parsed.data.status === "OPERATING") {
        await tx.booking.updateMany({
          where: {
            departureId: id,
            deletedAt: null,
            status: { in: ["CONFIRMED", "PARTIALLY_PAID", "FULLY_PAID"] },
          },
          data: { status: "OPERATING" },
        });
      }

      return dep;
    });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Departure",
      entityId: id,
      action: "UPDATE_DEPARTURE_STATUS",
      oldValues: { status: existing.status },
      newValues: { status: parsed.data.status },
    });

    return NextResponse.json({ departure: updated });
  } catch (error) {
    console.error("[PATCH /api/operations/departures/:id/status]", error);
    return NextResponse.json({ error: "Không thể cập nhật trạng thái chuyến tour." }, { status: 500 });
  }
}
