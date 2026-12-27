import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { assertDepartureOpsScope } from "@/lib/auth/scope-guard";
import { generateCode } from "@/lib/code-generator";
import { recordAuditLog } from "@/lib/audit";

const assignSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("GUIDE"),
    departureId: z.string().uuid(),
    guideId: z.string().uuid(),
    dailyRateVnd: z.coerce.number().min(0).optional(),
  }),
  z.object({
    type: z.literal("VEHICLE"),
    departureId: z.string().uuid(),
    vehicleId: z.string().uuid(),
    plannedCostVnd: z.coerce.number().min(0).optional(),
  }),
]);

/**
 * Enforces:
 * - Rule #7: Guide cannot be assigned to overlapping departures
 * - Rule #8: Vehicle cannot be assigned to overlapping departures
 * - Rule #9: Vehicle seat capacity must cover departure bookedPax
 */
export async function POST(request: Request) {
  const auth = await requireApiPermission("operations", "edit");
  if (auth.error) return auth.error;

  try {
    const body = await request.json();
    const parsed = assignSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dữ liệu phân công không hợp lệ" },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const departure = await prisma.departure.findUnique({
      where: { id: data.departureId },
    });
    if (!departure || departure.deletedAt) {
      return NextResponse.json({ error: "Không tìm thấy chuyến khởi hành." }, { status: 404 });
    }

    // P0-1 & P0-2: Block GUIDE and enforce OPS_STAFF ASSIGNED scope
    const scopeError = assertDepartureOpsScope(auth, departure.opsStaffId);
    if (scopeError) return scopeError;
    if (departure.isLocked) {
      return NextResponse.json(
        { error: "Chuyến tour đã chốt sổ quyết toán, không thể thay đổi điều phối." },
        { status: 409 }
      );
    }

    const days = Math.max(
      1,
      Math.round(
        (departure.returnDate.getTime() - departure.departureDate.getTime()) / 86400000
      ) + 1
    );

    if (data.type === "GUIDE") {
      // Check overlapping guide assignment (Rule #7)
      const conflict = await prisma.guideAssignment.findFirst({
        where: {
          guideId: data.guideId,
          status: { notIn: ["CANCELLED", "REPLACED"] },
          startDate: { lte: departure.returnDate },
          endDate: { gte: departure.departureDate },
        },
        include: { departure: { select: { code: true } } },
      });

      if (conflict) {
        return NextResponse.json(
          {
            error: `Xung đột lịch HDV (Quy tắc #7): HDV đã được phân công cho chuyến ${conflict.departure.code} trong khoảng thời gian này.`,
          },
          { status: 409 }
        );
      }

      const guide = await prisma.guide.findUnique({ where: { id: data.guideId } });
      if (!guide) {
        return NextResponse.json({ error: "Không tìm thấy HDV." }, { status: 404 });
      }

      const dailyRate = data.dailyRateVnd ?? Number(guide.defaultDailyRateVnd);
      const totalFee = dailyRate * days;

      const assignment = await prisma.$transaction(async (tx) => {
        const created = await tx.guideAssignment.create({
          data: {
            departureId: departure.id,
            guideId: guide.id,
            startDate: departure.departureDate,
            endDate: departure.returnDate,
            dailyRateVnd: dailyRate,
            totalFeeVnd: totalFee,
            status: "ASSIGNED",
          },
        });

        // P0-3: Supersede generic Quotation-copied PLANNED GUIDE expense to prevent double-counting
        await tx.expense.deleteMany({
          where: {
            departureId: departure.id,
            category: "GUIDE",
            expenseStage: "PLANNED",
            guideId: null,
            serviceOrderId: null,
          },
        });

        await tx.expense.create({
          data: {
            voucherNo: generateCode("EXP"),
            departureId: departure.id,
            guideId: guide.id,
            category: "GUIDE",
            expenseStage: "PLANNED",
            currencyCode: "VND",
            originalAmount: totalFee,
            exchangeRate: 1,
            vndAmount: totalFee,
            incurredDate: departure.departureDate,
            notes: `Chi phí dự kiến HDV ${guide.fullName} (${days} ngày)`,
          },
        });

        return created;
      });

      await recordAuditLog({
        actorUserId: auth.session.userId,
        entityType: "GuideAssignment",
        entityId: assignment.id,
        action: "ASSIGN",
        newValues: { departureCode: departure.code, guideId: guide.id, totalFee },
      });

      return NextResponse.json({ assignment }, { status: 201 });
    }

    // VEHICLE assignment
    const vehicle = await prisma.vehicle.findUnique({ where: { id: data.vehicleId } });
    if (!vehicle) {
      return NextResponse.json({ error: "Không tìm thấy phương tiện." }, { status: 404 });
    }

    // Rule #9: Check capacity
    if (vehicle.seatCapacity < departure.bookedPax) {
      return NextResponse.json(
        {
          error: `Không đủ sức chứa (Quy tắc #9): Xe ${vehicle.plateNumber} chỉ có ${vehicle.seatCapacity} chỗ, không đáp ứng ${departure.bookedPax} khách của đoàn.`,
        },
        { status: 400 }
      );
    }

    // Rule #8: Check overlapping vehicle assignment
    const conflict = await prisma.vehicleAssignment.findFirst({
      where: {
        vehicleId: vehicle.id,
        status: { notIn: ["CANCELLED", "REPLACED"] },
        startDate: { lte: departure.returnDate },
        endDate: { gte: departure.departureDate },
      },
      include: { departure: { select: { code: true } } },
    });

    if (conflict) {
      return NextResponse.json(
        {
          error: `Xung đột lịch xe (Quy tắc #8): Xe ${vehicle.plateNumber} đã được điều phối cho chuyến ${conflict.departure.code} trong khoảng thời gian này.`,
        },
        { status: 409 }
      );
    }

    const plannedCost = data.plannedCostVnd ?? Number(vehicle.defaultDailyCostVnd) * days;

    const assignment = await prisma.$transaction(async (tx) => {
      const created = await tx.vehicleAssignment.create({
        data: {
          departureId: departure.id,
          vehicleId: vehicle.id,
          supplierId: vehicle.supplierId,
          startDate: departure.departureDate,
          endDate: departure.returnDate,
          plannedCostVnd: plannedCost,
          status: "ASSIGNED",
        },
      });

      // P0-3: Supersede generic Quotation-copied PLANNED TRANSPORT expense to prevent double-counting
      await tx.expense.deleteMany({
        where: {
          departureId: departure.id,
          category: "TRANSPORT",
          expenseStage: "PLANNED",
          supplierId: null,
          serviceOrderId: null,
        },
      });

      await tx.expense.create({
        data: {
          voucherNo: generateCode("EXP"),
          departureId: departure.id,
          supplierId: vehicle.supplierId,
          category: "TRANSPORT",
          expenseStage: "PLANNED",
          currencyCode: "VND",
          originalAmount: plannedCost,
          exchangeRate: 1,
          vndAmount: plannedCost,
          incurredDate: departure.departureDate,
          notes: `Chi phí dự kiến xe ${vehicle.plateNumber} (${days} ngày)`,
        },
      });

      return created;
    });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "VehicleAssignment",
      entityId: assignment.id,
      action: "ASSIGN",
      newValues: { departureCode: departure.code, plateNumber: vehicle.plateNumber },
    });

    return NextResponse.json({ assignment }, { status: 201 });
  } catch (error) {
    console.error("[POST /api/operations/assignments]", error);
    return NextResponse.json(
      { error: "Không thể thực hiện phân công điều hành." },
      { status: 500 }
    );
  }
}
