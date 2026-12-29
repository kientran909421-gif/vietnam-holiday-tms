import { NextResponse } from "next/server";
import { z } from "zod";
import { BookingStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { GUIDE_PRIVATE } from "@/lib/record-schemas";
import { canViewCostAndProfit } from "@/lib/auth/rbac";
import { assertSalesRecordScope } from "@/lib/auth/scope-guard";
import { bookingScope, canSeeSupplierCosts, withoutCosts } from "@/lib/auth/scope-where";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import {
  canTransitionBookingStatus,
  manualBookingTargets,
  MANUAL_BOOKING_STATUSES,
} from "@/lib/booking/state-machine";
import {
  applyBookingMoney,
  assertAgentCredit,
  lockBooking,
  openRefundRequest,
  releaseBooking,
} from "@/lib/booking/service";
import { lockDeparture } from "@/lib/operations/budget";
import { dateOnlySchema, parseBody, toDate } from "@/lib/validation";
import { notify } from "@/lib/notify";
import { recordAuditLog } from "@/lib/audit";

const statusSchema = z.object({
  status: z.nativeEnum(BookingStatus),
  reason: z.string().trim().min(2, "Vui lòng nhập lý do cập nhật trạng thái"),
});

const detailsSchema = z.object({
  reason: z.string().trim().min(2, "Vui lòng nhập lý do thay đổi"),
  adultCount: z.coerce.number().int().min(1).optional(),
  childCount: z.coerce.number().int().min(0).optional(),
  infantCount: z.coerce.number().int().min(0).optional(),
  focCount: z.coerce.number().int().min(0).optional(),
  totalAmountOriginal: z.coerce.number().min(0).optional(),
  depositRequiredOriginal: z.coerce.number().min(0).optional(),
  departureDate: dateOnlySchema.optional(),
  returnDate: dateOnlySchema.optional(),
  specialRequests: z.string().optional().nullable(),
});

type RouteContext = { params: Promise<{ id: string }> };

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
        passengers: { include: { passenger: true }, orderBy: { passenger: { createdAt: "asc" } } },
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
              include: { guide: { omit: GUIDE_PRIVATE, include: { languages: true } } },
            },
            vehicleAssignments: {
              where: { status: { notIn: ["CANCELLED", "REPLACED"] } },
              include: { vehicle: true },
            },
            serviceOrders: {
              include: { supplier: { select: { name: true, supplierType: true } } },
            },
            expenses: { orderBy: { incurredDate: "desc" } },
            incomes: { select: { vndAmount: true } },
            operationTasks: { orderBy: { dueDate: "asc" } },
          },
        },
      },
    });

    if (!booking || booking.deletedAt) {
      return NextResponse.json({ error: "Không tìm thấy Booking." }, { status: 404 });
    }

    // Same filter as the list, so a record hidden there cannot be opened by id.
    const visible = await prisma.booking.count({ where: { AND: [{ id }, bookingScope(auth)] } });
    if (visible === 0) {
      return NextResponse.json(
        { error: "Bạn không có quyền xem Booking này." },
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

    const incomeVnd = (booking.departure?.incomes ?? []).reduce((s, i) => s + Number(i.vndAmount), 0);
    const earnedVnd = Number(booking.totalAmountVnd) + incomeVnd;

    const departure = booking.departure && {
      ...booking.departure,
      expenses: showProfit ? booking.departure.expenses : [],
      incomes: undefined,
    };

    return NextResponse.json({
      booking: {
        ...booking,
        departure: canSeeSupplierCosts(auth) ? departure : withoutCosts(departure),
      },
      manualStatuses: manualBookingTargets(booking.status),
      financialSummary: {
        canViewProfit: showProfit,
        revenueVnd: Number(booking.totalAmountVnd),
        plannedCostVnd,
        actualCostVnd,
        estimatedProfitVnd:
          plannedCostVnd !== null ? earnedVnd - plannedCostVnd : null,
        actualProfitVnd:
          actualCostVnd !== null ? earnedVnd - actualCostVnd : null,
      },
      permissions: auth.permissionMap,
      role: auth.session.role,
    });
  } catch (error) {
    return toErrorResponse("[GET /api/bookings/:id]", error, "Không thể tải chi tiết Booking.");
  }
}

/** Body with `status` changes the status; any other body edits pax, price, dates and requests. */
export async function PATCH(request: Request, context: RouteContext) {
  const auth = await requireApiPermission("bookings", "edit");
  if (auth.error) return auth.error;

  try {
    const { id } = await context.params;
    const body = await request.json();
    const isStatusChange = Boolean(body && typeof body === "object" && "status" in body);
    return isStatusChange
      ? await changeStatus(auth, id, parseBody(statusSchema, body))
      : await editDetails(auth, id, parseBody(detailsSchema, body));
  } catch (error) {
    return toErrorResponse("[PATCH /api/bookings/:id]", error, "Không thể cập nhật Booking.");
  }
}

type Auth = Exclude<Awaited<ReturnType<typeof requireApiPermission>>, { error: NextResponse }>;

async function changeStatus(auth: Auth, id: string, input: z.output<typeof statusSchema>) {
  const { status, reason } = input;
  if (!MANUAL_BOOKING_STATUSES.includes(status)) {
    throw new ApiError(
      409,
      `Trạng thái ${status} được hệ thống tự cập nhật theo phiếu thu, hoàn tiền hoặc tình trạng chuyến đi, không thể đặt bằng tay.`
    );
  }

  const result = await prisma.$transaction(async (tx) => {
    const existing = await lockBooking(tx, id);
    const scopeError = assertSalesRecordScope(auth, existing.salesStaffId, "Booking");
    if (scopeError) return { response: scopeError };

    if (existing.status === status) return { existing, unchanged: true };
    if (!canTransitionBookingStatus(existing.status, status)) {
      throw new ApiError(
        409,
        `Chuyển trạng thái không hợp lệ: không thể chuyển Booking từ '${existing.status}' sang '${status}'.`
      );
    }

    await tx.booking.update({
      where: { id },
      data: { status, ...(status === "CANCELLED" ? { balanceDueOriginal: 0 } : {}) },
    });
    await tx.bookingStatusHistory.create({
      data: {
        bookingId: id,
        fromStatus: existing.status,
        toStatus: status,
        changedById: auth.session.userId,
        reason,
      },
    });

    if (status !== "CANCELLED") return { existing };
    const ordersToCancel = await releaseBooking(tx, existing);
    const refundRequested = await openRefundRequest(tx, existing, reason);
    return { existing, ordersToCancel, refundRequested };
  });

  if (result.response) return result.response;
  if (result.unchanged) {
    return NextResponse.json({ success: true, alreadyCancelled: status === "CANCELLED" });
  }

  await recordAuditLog({
    actorUserId: auth.session.userId,
    entityType: "Booking",
    entityId: id,
    action: "UPDATE_STATUS",
    oldValues: { status: result.existing.status },
    newValues: { status, reason },
  });
  if (result.refundRequested) {
    await notify({
      roles: ["ACCOUNTANT"],
      type: "REFUND_REQUESTED",
      title: `Yêu cầu hoàn tiền: ${result.existing.code}`,
      message: `Booking đã hủy và có tiền đã thu. Lý do: ${reason}`,
      severity: "WARNING",
      entityType: "Booking",
      entityId: id,
    });
  }

  return NextResponse.json({
    success: true,
    ordersToCancel: result.ordersToCancel ?? [],
    refundRequested: result.refundRequested ?? false,
  });
}

async function editDetails(auth: Auth, id: string, d: z.output<typeof detailsSchema>) {
  const result = await prisma.$transaction(async (tx) => {
    const existing = await lockBooking(tx, id);
    const scopeError = assertSalesRecordScope(auth, existing.salesStaffId, "Booking");
    if (scopeError) return { response: scopeError };
    if (["OPERATING", "COMPLETED", "CANCELLED", "REFUNDED"].includes(existing.status)) {
      throw new ApiError(409, `Không thể sửa Booking đang ở trạng thái ${existing.status}.`);
    }

    const counts = {
      adultCount: d.adultCount ?? existing.adultCount,
      childCount: d.childCount ?? existing.childCount,
      infantCount: d.infantCount ?? existing.infantCount,
      focCount: d.focCount ?? existing.focCount,
    };
    const totalPax = counts.adultCount + counts.childCount + counts.infantCount + counts.focCount;
    const total = d.totalAmountOriginal ?? Number(existing.totalAmountOriginal);
    const paid = Number(existing.paidAmountOriginal);
    const deposit = d.depositRequiredOriginal ?? Number(existing.depositRequiredOriginal);
    const departureDate = d.departureDate ? toDate(d.departureDate) : existing.departureDate;
    const returnDate = d.returnDate ? toDate(d.returnDate) : existing.returnDate;

    if (total < paid) {
      throw new ApiError(
        409,
        `Tổng giá trị mới thấp hơn số tiền đã thu (${paid} ${existing.currencyCode}). Hãy hủy phiếu thu ghi sai hoặc hoàn tiền trước.`
      );
    }
    if (deposit > total) {
      throw new ApiError(400, "Tiền cọc không được lớn hơn tổng giá trị Booking.");
    }
    if (returnDate < departureDate) {
      throw new ApiError(400, "Ngày kết thúc không được nhỏ hơn ngày khởi hành.");
    }
    const passengers = await tx.bookingPassenger.count({ where: { bookingId: id } });
    if (totalPax < passengers) {
      throw new ApiError(409, `Danh sách đã có ${passengers} hành khách, không thể giảm xuống ${totalPax}.`);
    }

    const datesChanged =
      departureDate.getTime() !== existing.departureDate.getTime() ||
      returnDate.getTime() !== existing.returnDate.getTime();
    if (existing.departureId && (datesChanged || totalPax !== existing.totalPax)) {
      const dep = await lockDeparture(tx, existing.departureId);
      if (!dep || dep.isLocked || !["PLANNED", "CONFIRMED"].includes(dep.status)) {
        throw new ApiError(409, "Chuyến đi đã vận hành hoặc đã chốt sổ, không thể đổi số khách hay ngày đi.");
      }
      if (datesChanged) {
        const [others, guides, vehicles, orders] = await Promise.all([
          tx.booking.count({
            where: {
              departureId: dep.id,
              id: { not: id },
              deletedAt: null,
              status: { notIn: ["CANCELLED", "REFUNDED"] },
            },
          }),
          tx.guideAssignment.count({
            where: { departureId: dep.id, status: { notIn: ["CANCELLED", "REPLACED"] } },
          }),
          tx.vehicleAssignment.count({
            where: { departureId: dep.id, status: { notIn: ["CANCELLED", "REPLACED"] } },
          }),
          tx.serviceOrder.count({
            where: { departureId: dep.id, status: { notIn: ["CANCELLED"] } },
          }),
        ]);
        if (others > 0) {
          throw new ApiError(409, "Chuyến đi còn Booking khác, không thể đổi ngày từ một Booking.");
        }
        if (guides + vehicles + orders > 0) {
          throw new ApiError(
            409,
            "Chuyến đi đã phân công HDV, xe hoặc đặt dịch vụ. Hãy hủy các phần đó trước khi đổi ngày."
          );
        }
      }
      const booked = dep.bookedPax - existing.totalPax + totalPax;
      if (booked + dep.heldPax > dep.maxCapacity) {
        throw new ApiError(409, `Vượt quá sức chứa chuyến ${dep.code} (tối đa ${dep.maxCapacity} khách).`);
      }
      await tx.departure.update({
        where: { id: dep.id },
        data: { bookedPax: Math.max(0, booked), departureDate, returnDate },
      });
    }

    const addedVnd =
      (total - Number(existing.totalAmountOriginal)) * Number(existing.exchangeRate);
    if (addedVnd > 0) {
      await assertAgentCredit(
        tx,
        existing.travelAgentId,
        addedVnd,
        Boolean(auth.permissionMap["bookings:approve"])
      );
    }

    await tx.booking.update({
      where: { id },
      data: {
        ...counts,
        totalPax,
        depositRequiredOriginal: deposit,
        departureDate,
        returnDate,
        ...(d.specialRequests !== undefined ? { specialRequests: d.specialRequests || null } : {}),
      },
    });
    if (datesChanged) {
      await tx.customerReceivable.updateMany({
        where: { bookingId: id },
        data: { dueDate: departureDate },
      });
    }
    await applyBookingMoney(tx, existing, {
      total,
      userId: auth.session.userId,
      reason: `Sửa thông tin Booking: ${d.reason}`,
    });
    return { existing, totalPax, total };
  });

  if (result.response) return result.response;
  await recordAuditLog({
    actorUserId: auth.session.userId,
    entityType: "Booking",
    entityId: id,
    action: "UPDATE",
    oldValues: {
      totalPax: result.existing.totalPax,
      totalAmountOriginal: Number(result.existing.totalAmountOriginal),
      departureDate: result.existing.departureDate.toISOString().slice(0, 10),
    },
    newValues: { ...d, totalPax: result.totalPax, totalAmountOriginal: result.total },
  });
  return NextResponse.json({ success: true });
}

export async function DELETE(_request: Request, context: RouteContext) {
  const auth = await requireApiPermission("bookings", "delete");
  if (auth.error) return auth.error;

  try {
    const { id } = await context.params;
    const result = await prisma.$transaction(async (tx) => {
      const existing = await lockBooking(tx, id);
      const scopeError = assertSalesRecordScope(auth, existing.salesStaffId, "Booking");
      if (scopeError) return { response: scopeError };

      const payments = await tx.payment.count({ where: { bookingId: id } });
      if (Number(existing.paidAmountOriginal) > 0 || payments > 0) {
        throw new ApiError(
          409,
          "Quy tắc bắt buộc (#12): Không được xóa Booking đã phát sinh thanh toán. Vui lòng thực hiện quy trình Hủy & Hoàn tiền."
        );
      }
      if (["OPERATING", "COMPLETED"].includes(existing.status)) {
        throw new ApiError(409, `Không thể xóa Booking đang ở trạng thái ${existing.status}.`);
      }

      // A cancelled booking already gave its seats back.
      if (existing.status !== "CANCELLED" && existing.status !== "REFUNDED") {
        await releaseBooking(tx, existing);
      }
      await tx.booking.update({ where: { id }, data: { deletedAt: new Date() } });
      return { existing };
    });
    if (result.response) return result.response;

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Booking",
      entityId: id,
      action: "SOFT_DELETE",
      oldValues: { code: result.existing.code, status: result.existing.status },
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    return toErrorResponse("[DELETE /api/bookings/:id]", error, "Không thể xóa Booking.");
  }
}
