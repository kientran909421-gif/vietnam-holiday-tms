import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { departureScope } from "@/lib/auth/scope-where";
import { loadDossier } from "@/lib/departures/dossier";
import { lockDeparture } from "@/lib/operations/budget";
import { parseBody } from "@/lib/validation";
import { notify } from "@/lib/notify";
import { recordAuditLog } from "@/lib/audit";

const schema = z
  .object({
    opsStaffId: z.string().uuid().nullable().optional(),
    maxCapacity: z.coerce.number().int().min(1).max(1000).optional(),
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9_-]{4,40}$/, "Mã đoàn gồm 4 đến 40 ký tự: chữ không dấu, số, gạch ngang, gạch dưới.")
      .optional(),
    partnerSharePercent: z.coerce.number().min(0).max(100).optional(),
  })
  .refine((d) => Object.values(d).some((v) => v !== undefined), "Không có thay đổi nào.");

/** Everything about one group on one page. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiPermission("operations", "view");
  if (auth.error) return auth.error;

  try {
    const { id } = await context.params;
    const visible = await prisma.departure.count({
      where: { AND: [{ id, deletedAt: null }, departureScope(auth)] },
    });
    if (visible === 0) throw new ApiError(404, "Không tìm thấy chuyến, hoặc bạn không có quyền xem.");
    return NextResponse.json(await loadDossier(auth, id));
  } catch (error) {
    return toErrorResponse("[GET /api/operations/departures/:id]", error, "Không thể tải hồ sơ đoàn.");
  }
}

/** The operations manager changes who runs a departure, its code, capacity or profit share. */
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
      oldValues: {
        code: before.code,
        opsStaffId: before.opsStaffId,
        maxCapacity: before.maxCapacity,
        partnerSharePercent: Number(before.partnerSharePercent),
      },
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
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "Mã đoàn này đã dùng cho chuyến khác." }, { status: 409 });
    }
    return toErrorResponse(
      "[PATCH /api/operations/departures/:id]",
      error,
      "Không thể cập nhật chuyến khởi hành."
    );
  }
}
