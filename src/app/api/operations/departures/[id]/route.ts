import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { lockDeparture } from "@/lib/operations/budget";
import { parseBody } from "@/lib/validation";
import { notify } from "@/lib/notify";
import { recordAuditLog } from "@/lib/audit";

const schema = z
  .object({
    opsStaffId: z.string().uuid().nullable().optional(),
    maxCapacity: z.coerce.number().int().min(1).max(1000).optional(),
  })
  .refine((d) => d.opsStaffId !== undefined || d.maxCapacity !== undefined, "Không có thay đổi nào.");

/** The operations manager hands a departure to a staff member or changes its capacity. */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiPermission("operations", "approve");
  if (auth.error) return auth.error;

  try {
    if (auth.scope !== "ALL") {
      throw new ApiError(403, "Chỉ Trưởng phòng Điều hành hoặc Super Admin được phân công điều hành.");
    }
    const { id } = await context.params;
    const d = parseBody(schema, await request.json());

    const { before, after } = await prisma.$transaction(async (tx) => {
      const before = await lockDeparture(tx, id);
      if (!before || before.deletedAt) throw new ApiError(404, "Không tìm thấy chuyến khởi hành.");
      if (before.isLocked) throw new ApiError(409, "Chuyến tour đã chốt sổ quyết toán.");
      if (d.opsStaffId) {
        const staff = await tx.employee.findFirst({
          where: {
            id: d.opsStaffId,
            deletedAt: null,
            status: "ACTIVE",
            user: { isActive: true, role: { code: { in: ["OPS_STAFF", "OPS_MGR"] } } },
          },
        });
        if (!staff) throw new ApiError(400, "Người được chọn không phải nhân viên điều hành đang làm việc.");
      }
      if (d.maxCapacity !== undefined && d.maxCapacity < before.bookedPax + before.heldPax) {
        throw new ApiError(409, `Chuyến đã có ${before.bookedPax + before.heldPax} khách, sức chứa không thể thấp hơn.`);
      }
      const after = await tx.departure.update({ where: { id }, data: d });
      // Open tasks nobody owns go to the person now in charge.
      if (d.opsStaffId) {
        await tx.operationTask.updateMany({
          where: {
            departureId: id,
            status: { not: "DONE" },
            OR: [
              { assignedToId: null },
              ...(before.opsStaffId ? [{ assignedToId: before.opsStaffId }] : []),
            ],
          },
          data: { assignedToId: d.opsStaffId },
        });
      }
      return { before, after };
    });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Departure",
      entityId: id,
      action: "UPDATE",
      oldValues: { opsStaffId: before.opsStaffId, maxCapacity: before.maxCapacity },
      newValues: d,
    });
    if (d.opsStaffId && d.opsStaffId !== before.opsStaffId) {
      await notify({
        employeeIds: [d.opsStaffId],
        type: "DEPARTURE_ASSIGNED",
        title: `Bạn được giao điều hành chuyến ${after.code}`,
        message: `Khởi hành ngày ${after.departureDate.toISOString().slice(0, 10)}.`,
        entityType: "Departure",
        entityId: id,
      });
    }
    return NextResponse.json({ departure: after });
  } catch (error) {
    return toErrorResponse(
      "[PATCH /api/operations/departures/:id]",
      error,
      "Không thể cập nhật chuyến khởi hành."
    );
  }
}
