import { NextResponse } from "next/server";
import { z } from "zod";
import { BookingStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { canViewCostAndProfit } from "@/lib/auth/rbac";
import { recordAuditLog } from "@/lib/audit";

const patchBookingSchema = z.object({
  status: z.nativeEnum(BookingStatus),
  reason: z.string().min(2, "Vui lòng nhập lý do cập nhật trạng thái"),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiPermission("bookings", "view");
  if (auth.error) return auth.error;

  try {
    const { id } = await context.params;
    const booking = await prisma.booking.findUnique({
      where: { id },
      include: {
        tour: {
          include: {
            tourType: true,
            versions: {
              where: { isActive: true },
              include: { itineraryDays: { orderBy: { dayNumber: "asc" } } },
              take: 1,
            },
          },
        },
        quotation: {
          select: {
            id: true,
            code: true,
            title: true,
            status: true,
            currencyCode: true,
            exchangeRate: true,
          },
        },
        customer: true,
        travelAgent: { include: { contacts: { where: { isPrimary: true }, take: 1 } } },
        salesStaff: { select: { id: true, fullName: true, phone: true } },
        passengers: { include: { passenger: true } },
        roomAllocations: true,
        statusHistory: {
          include: { changedBy: { select: { email: true } } },
          orderBy: { createdAt: "desc" },
        },
        payments: { orderBy: { paymentDate: "desc" } },
        refunds: { orderBy: { createdAt: "desc" } },
        receivable: true,
        departure: {
          include: {
            operationSheet: true,
            guideAssignments: {
              where: { status: { notIn: ["CANCELLED", "REPLACED"] } },
              include: { guide: { include: { languages: true } } },
            },
            vehicleAssignments: {
              where: { status: { notIn: ["CANCELLED", "REPLACED"] } },
              include: { vehicle: true },
            },
            serviceOrders: {
              include: { supplier: { select: { name: true, supplierType: true } } },
            },
            expenses: { orderBy: { incurredDate: "desc" } },
            operationTasks: { orderBy: { dueDate: "asc" } },
          },
        },
      },
    });

    if (!booking || booking.deletedAt) {
      return NextResponse.json({ error: "Không tìm thấy Booking." }, { status: 404 });
    }

    // Enforce Row-Level Data Scope
    if (
      auth.scope === "OWN" &&
      auth.session.employeeId &&
      booking.salesStaffId !== auth.session.employeeId
    ) {
      return NextResponse.json(
        { error: "Bạn không có quyền xem Booking của nhân viên khác." },
        { status: 403 }
      );
    }

    const showProfit = canViewCostAndProfit(auth.session.role);
    const expenses = booking.departure?.expenses ?? [];
    const plannedCostVnd = showProfit
      ? expenses
          .filter((e) => e.expenseStage === "PLANNED")
          .reduce((s, e) => s + Number(e.vndAmount), 0)
      : null;
    const actualCostVnd = showProfit
      ? expenses
          .filter((e) => e.expenseStage === "ACTUAL")
          .reduce((s, e) => s + Number(e.vndAmount), 0)
      : null;

    return NextResponse.json({
      booking: {
        ...booking,
        departure: booking.departure
          ? {
              ...booking.departure,
              expenses: showProfit ? booking.departure.expenses : [],
            }
          : null,
      },
      financialSummary: {
        canViewProfit: showProfit,
        revenueVnd: Number(booking.totalAmountVnd),
        plannedCostVnd,
        actualCostVnd,
        estimatedProfitVnd:
          plannedCostVnd !== null ? Number(booking.totalAmountVnd) - plannedCostVnd : null,
        actualProfitVnd:
          actualCostVnd !== null ? Number(booking.totalAmountVnd) - actualCostVnd : null,
      },
      permissions: auth.permissionMap,
    });
  } catch (error) {
    console.error("[GET /api/bookings/:id]", error);
    return NextResponse.json({ error: "Không thể tải chi tiết Booking." }, { status: 500 });
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiPermission("bookings", "edit");
  if (auth.error) return auth.error;

  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = patchBookingSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dữ liệu không hợp lệ" },
        { status: 400 }
      );
    }

    const existing = await prisma.booking.findUnique({ where: { id } });
    if (!existing || existing.deletedAt) {
      return NextResponse.json({ error: "Không tìm thấy Booking." }, { status: 404 });
    }

    // Rule #13: Cancelling a paid booking requires refund handling
    if (
      parsed.data.status === "CANCELLED" &&
      Number(existing.paidAmountOriginal) > 0
    ) {
      await prisma.$transaction(async (tx) => {
        await tx.booking.update({
          where: { id },
          data: { status: "CANCELLED" },
        });
        await tx.bookingStatusHistory.create({
          data: {
            bookingId: id,
            fromStatus: existing.status,
            toStatus: "CANCELLED",
            changedById: auth.session.userId,
            reason: parsed.data.reason,
          },
        });
        await tx.refund.create({
          data: {
            refundNo: `RF-${existing.code}`,
            bookingId: id,
            currencyCode: existing.currencyCode,
            originalAmount: existing.paidAmountOriginal,
            exchangeRate: existing.exchangeRate,
            vndAmount:
              Number(existing.paidAmountOriginal) * Number(existing.exchangeRate),
            reason: `Tự động khởi tạo yêu cầu hoàn tiền khi hủy booking: ${parsed.data.reason}`,
            status: "PENDING",
          },
        });
      });
    } else {
      await prisma.$transaction(async (tx) => {
        await tx.booking.update({
          where: { id },
          data: { status: parsed.data.status },
        });
        await tx.bookingStatusHistory.create({
          data: {
            bookingId: id,
            fromStatus: existing.status,
            toStatus: parsed.data.status,
            changedById: auth.session.userId,
            reason: parsed.data.reason,
          },
        });
      });
    }

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Booking",
      entityId: id,
      action: "UPDATE_STATUS",
      oldValues: { status: existing.status },
      newValues: { status: parsed.data.status, reason: parsed.data.reason },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[PATCH /api/bookings/:id]", error);
    return NextResponse.json({ error: "Không thể cập nhật Booking." }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiPermission("bookings", "delete");
  if (auth.error) return auth.error;

  try {
    const { id } = await context.params;
    const existing = await prisma.booking.findUnique({
      where: { id },
      include: { _count: { select: { payments: true } } },
    });

    if (!existing) {
      return NextResponse.json({ error: "Không tìm thấy Booking." }, { status: 404 });
    }

    // Rule #12: Paid bookings CANNOT be deleted
    if (Number(existing.paidAmountOriginal) > 0 || existing._count.payments > 0) {
      return NextResponse.json(
        {
          error:
            "Quy tắc bắt buộc (#12): Không được xóa Booking đã phát sinh thanh toán. Vui lòng thực hiện quy trình Hủy & Hoàn tiền.",
        },
        { status: 409 }
      );
    }

    await prisma.booking.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Booking",
      entityId: id,
      action: "SOFT_DELETE",
      oldValues: { code: existing.code, status: existing.status },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[DELETE /api/bookings/:id]", error);
    return NextResponse.json({ error: "Không thể xóa Booking." }, { status: 500 });
  }
}
