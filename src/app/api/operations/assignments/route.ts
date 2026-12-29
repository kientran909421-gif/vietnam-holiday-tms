import { NextResponse } from "next/server";
import { z } from "zod";
import type { Departure, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { assertDepartureOpsScope } from "@/lib/auth/scope-guard";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { consumeBudget, dropPlannedCosts, lockDeparture } from "@/lib/operations/budget";
import { generateCode } from "@/lib/code-generator";
import { parseBody } from "@/lib/validation";
import { recordAuditLog } from "@/lib/audit";

const assignSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("GUIDE"),
    departureId: z.string().uuid(),
    guideId: z.string().uuid("Vui lòng chọn hướng dẫn viên"),
    dailyRateVnd: z.coerce.number().min(0).optional(),
  }),
  z.object({
    type: z.literal("VEHICLE"),
    departureId: z.string().uuid(),
    vehicleId: z.string().uuid("Vui lòng chọn xe"),
    plannedCostVnd: z.coerce.number().min(0).optional(),
  }),
]);

const removeSchema = z.object({
  type: z.enum(["GUIDE", "VEHICLE"]),
  id: z.string().uuid(),
});

type Tx = Prisma.TransactionClient;
type AssignmentWhere = {
  status: { notIn: ("CANCELLED" | "REPLACED")[] };
};
const ACTIVE: AssignmentWhere = { status: { notIn: ["CANCELLED", "REPLACED"] } };

function assertOpen(departure: Departure | null): asserts departure is Departure {
  if (!departure || departure.deletedAt) throw new ApiError(404, "Không tìm thấy chuyến khởi hành.");
  if (departure.isLocked) {
    throw new ApiError(409, "Chuyến tour đã chốt sổ quyết toán, không thể thay đổi điều phối.");
  }
  if (!["PLANNED", "CONFIRMED", "OPERATING"].includes(departure.status)) {
    throw new ApiError(409, `Chuyến ${departure.code} đang ở trạng thái ${departure.status}, không thể điều phối.`);
  }
}

/** The database also refuses overlaps, which catches two requests sent at the same moment. */
function isOverlapViolation(error: unknown): boolean {
  return error instanceof Error && /23P01|no_overlapping_/.test(error.message);
}

export async function POST(request: Request) {
  const auth = await requireApiPermission("operations", "edit");
  if (auth.error) return auth.error;

  try {
    const data = parseBody(assignSchema, await request.json(), "Dữ liệu phân công không hợp lệ");

    const result = await prisma.$transaction(async (tx) => {
      const departure = await lockDeparture(tx, data.departureId);
      const scopeError = departure && assertDepartureOpsScope(auth, departure.opsStaffId);
      if (scopeError) return { response: scopeError };
      assertOpen(departure);

      return data.type === "GUIDE"
        ? assignGuide(tx, departure, data.guideId, data.dailyRateVnd)
        : assignVehicle(tx, departure, data.vehicleId, data.plannedCostVnd);
    });
    if ("response" in result) return result.response;

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: data.type === "GUIDE" ? "GuideAssignment" : "VehicleAssignment",
      entityId: result.assignment.id,
      action: "ASSIGN",
      newValues: result.audit,
    });
    return NextResponse.json(
      { assignment: result.assignment, warning: result.warning },
      { status: 201 }
    );
  } catch (error) {
    if (isOverlapViolation(error)) {
      return NextResponse.json(
        { error: "HDV hoặc xe vừa được phân công cho một chuyến khác trong cùng thời gian." },
        { status: 409 }
      );
    }
    return toErrorResponse(
      "[POST /api/operations/assignments]",
      error,
      "Không thể thực hiện phân công điều hành."
    );
  }
}

function overlap(departure: Departure) {
  return {
    ...ACTIVE,
    startDate: { lte: departure.returnDate },
    endDate: { gte: departure.departureDate },
  };
}

function tourDays(departure: Departure): number {
  const ms = departure.returnDate.getTime() - departure.departureDate.getTime();
  return Math.max(1, Math.round(ms / 86_400_000) + 1);
}

async function assignGuide(tx: Tx, departure: Departure, guideId: string, rate?: number) {
  const guide = await tx.guide.findUnique({ where: { id: guideId } });
  if (!guide || guide.deletedAt) throw new ApiError(404, "Không tìm thấy HDV.");
  if (guide.status !== "ACTIVE") throw new ApiError(409, `HDV ${guide.fullName} không còn hoạt động.`);

  const conflict = await tx.guideAssignment.findFirst({
    where: { guideId, ...overlap(departure) },
    include: { departure: { select: { code: true } } },
  });
  if (conflict) {
    throw new ApiError(
      409,
      `Xung đột lịch HDV (Quy tắc #7): HDV đã được phân công cho chuyến ${conflict.departure.code} trong khoảng thời gian này.`
    );
  }

  const days = tourDays(departure);
  const dailyRateVnd = rate ?? Number(guide.defaultDailyRateVnd);
  const totalFeeVnd = dailyRateVnd * days;
  const assignment = await tx.guideAssignment.create({
    data: {
      departureId: departure.id,
      guideId,
      startDate: departure.departureDate,
      endDate: departure.returnDate,
      dailyRateVnd,
      totalFeeVnd,
      status: "ASSIGNED",
    },
  });
  await tx.expense.create({
    data: {
      voucherNo: generateCode("EXP"),
      departureId: departure.id,
      guideId,
      assignmentId: assignment.id,
      budgetReplacedVnd: await consumeBudget(tx, departure.id, "GUIDE", totalFeeVnd),
      category: "GUIDE",
      expenseStage: "PLANNED",
      currencyCode: "VND",
      originalAmount: totalFeeVnd,
      exchangeRate: 1,
      vndAmount: totalFeeVnd,
      incurredDate: departure.departureDate,
      notes: `Chi phí dự kiến HDV ${guide.fullName} (${days} ngày)`,
    },
  });
  return {
    assignment,
    warning: null,
    audit: { departureCode: departure.code, guideId, totalFeeVnd },
  };
}

async function assignVehicle(tx: Tx, departure: Departure, vehicleId: string, cost?: number) {
  const vehicle = await tx.vehicle.findUnique({ where: { id: vehicleId } });
  if (!vehicle || vehicle.deletedAt) throw new ApiError(404, "Không tìm thấy phương tiện.");
  if (vehicle.status !== "AVAILABLE") {
    throw new ApiError(409, `Xe ${vehicle.plateNumber} đang bảo dưỡng hoặc ngừng hoạt động.`);
  }

  const conflict = await tx.vehicleAssignment.findFirst({
    where: { vehicleId, ...overlap(departure) },
    include: { departure: { select: { code: true } } },
  });
  if (conflict) {
    throw new ApiError(
      409,
      `Xung đột lịch xe (Quy tắc #8): Xe ${vehicle.plateNumber} đã được điều phối cho chuyến ${conflict.departure.code} trong khoảng thời gian này.`
    );
  }

  const days = tourDays(departure);
  const plannedCostVnd = cost ?? Number(vehicle.defaultDailyCostVnd) * days;
  const assignment = await tx.vehicleAssignment.create({
    data: {
      departureId: departure.id,
      vehicleId,
      supplierId: vehicle.supplierId,
      startDate: departure.departureDate,
      endDate: departure.returnDate,
      plannedCostVnd,
      status: "ASSIGNED",
    },
  });
  await tx.expense.create({
    data: {
      voucherNo: generateCode("EXP"),
      departureId: departure.id,
      supplierId: vehicle.supplierId,
      assignmentId: assignment.id,
      budgetReplacedVnd: await consumeBudget(tx, departure.id, "TRANSPORT", plannedCostVnd),
      category: "TRANSPORT",
      expenseStage: "PLANNED",
      currencyCode: "VND",
      originalAmount: plannedCostVnd,
      exchangeRate: 1,
      vndAmount: plannedCostVnd,
      incurredDate: departure.departureDate,
      notes: `Chi phí dự kiến xe ${vehicle.plateNumber} (${days} ngày)`,
    },
  });

  // Rule #9 looks at all vehicles together: a large group travels in several of them.
  const all = await tx.vehicleAssignment.findMany({
    where: { departureId: departure.id, ...ACTIVE },
    select: { vehicle: { select: { seatCapacity: true } } },
  });
  const seats = all.reduce((sum, a) => sum + a.vehicle.seatCapacity, 0);
  return {
    assignment,
    warning:
      seats < departure.bookedPax
        ? `Các xe đã phân công có ${seats} chỗ, đoàn có ${departure.bookedPax} khách. Cần thêm xe trước khi khởi hành.`
        : null,
    audit: { departureCode: departure.code, plateNumber: vehicle.plateNumber, plannedCostVnd },
  };
}

/** Removes a guide or vehicle from a departure and takes its planned cost out. */
export async function DELETE(request: Request) {
  const auth = await requireApiPermission("operations", "edit");
  if (auth.error) return auth.error;

  try {
    const params = new URL(request.url).searchParams;
    const { type, id } = parseBody(removeSchema, { type: params.get("type"), id: params.get("id") });

    const result = await prisma.$transaction(async (tx) => {
      const found =
        type === "GUIDE"
          ? await tx.guideAssignment.findUnique({ where: { id } })
          : await tx.vehicleAssignment.findUnique({ where: { id } });
      if (!found) throw new ApiError(404, "Không tìm thấy phân công.");
      const departure = await lockDeparture(tx, found.departureId);
      const scopeError = departure && assertDepartureOpsScope(auth, departure.opsStaffId);
      if (scopeError) return { response: scopeError };
      assertOpen(departure);

      const actual = await tx.expense.count({ where: { assignmentId: id, expenseStage: "ACTUAL" } });
      if (actual > 0) {
        throw new ApiError(409, "Phân công này đã có chi phí thực tế. Hãy xóa chi phí đó trước.");
      }

      let label: string;
      /** Costs created before assignments were linked can only be recognised by guide or plate. */
      let legacy: Prisma.ExpenseWhereInput;
      if (type === "GUIDE") {
        const assignment = await tx.guideAssignment.findUniqueOrThrow({
          where: { id },
          include: { guide: true },
        });
        if (ACTIVE.status.notIn.some((s) => s === assignment.status)) {
          throw new ApiError(409, "Phân công này đã được hủy trước đó.");
        }
        const advances = await tx.tourAdvance.count({
          where: {
            departureId: departure.id,
            guideId: assignment.guideId,
            status: { not: "SETTLED" },
          },
        });
        if (advances > 0) throw new ApiError(409, "HDV còn tạm ứng chưa hoàn, hãy hoàn ứng trước.");
        await tx.guideAssignment.update({ where: { id }, data: { status: "CANCELLED" } });
        label = assignment.guide.fullName;
        legacy = { guideId: assignment.guideId, category: "GUIDE" };
      } else {
        const assignment = await tx.vehicleAssignment.findUniqueOrThrow({
          where: { id },
          include: { vehicle: true },
        });
        if (ACTIVE.status.notIn.some((s) => s === assignment.status)) {
          throw new ApiError(409, "Phân công này đã được hủy trước đó.");
        }
        await tx.vehicleAssignment.update({ where: { id }, data: { status: "CANCELLED" } });
        label = assignment.vehicle.plateNumber;
        legacy = { category: "TRANSPORT", notes: { startsWith: `Chi phí dự kiến xe ${label} ` } };
      }

      await dropPlannedCosts(
        tx,
        departure.id,
        {
          OR: [
            { assignmentId: id },
            { AND: [legacy, { assignmentId: null, serviceOrderId: null }] },
          ],
        },
        true
      );
      return { departure, label };
    });
    if (result.response) return result.response;

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: type === "GUIDE" ? "GuideAssignment" : "VehicleAssignment",
      entityId: id,
      action: "UNASSIGN",
      oldValues: { departureCode: result.departure.code, assigned: result.label },
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    return toErrorResponse("[DELETE /api/operations/assignments]", error, "Không thể hủy phân công.");
  }
}
