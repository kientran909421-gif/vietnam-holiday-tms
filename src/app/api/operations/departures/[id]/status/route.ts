import { NextResponse } from "next/server";
import { z } from "zod";
import { DepartureStatus, type AssignmentStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { assertDepartureOpsScope } from "@/lib/auth/scope-guard";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { ALLOWED_DEPARTURE_TRANSITIONS } from "@/lib/booking/state-machine";
import {
  cancelEmptyDeparture,
  lockDepartureAndBookings,
  moveDepartureBookings,
} from "@/lib/booking/service";
import { parseBody, todayInVietnam } from "@/lib/validation";
import { recordAuditLog } from "@/lib/audit";

const statusSchema = z.object({ status: z.nativeEnum(DepartureStatus) });

/** Moves a departure forward. Its bookings follow when the tour starts and when it ends. */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiPermission("operations", "edit");
  if (auth.error) return auth.error;

  try {
    const { id } = await context.params;
    const { status } = parseBody(statusSchema, await request.json(), "Trạng thái không hợp lệ.");

    const result = await prisma.$transaction(async (tx) => {
      const existing = await lockDepartureAndBookings(tx, id);
      const scopeError = assertDepartureOpsScope(auth, existing.opsStaffId);
      if (scopeError) return { response: scopeError };
      if (existing.isLocked) {
        throw new ApiError(409, "Chuyến tour đã chốt sổ quyết toán, không thể đổi trạng thái.");
      }
      if (existing.status === status) return { existing, departure: existing, ordersToCancel: [] };
      if (!ALLOWED_DEPARTURE_TRANSITIONS[existing.status].includes(status)) {
        throw new ApiError(
          409,
          status === "SETTLED"
            ? "Trạng thái SETTLED chỉ được đặt khi kế toán chốt sổ quyết toán."
            : `Không thể chuyển chuyến tour từ '${existing.status}' sang '${status}'.`
        );
      }

      const today = todayInVietnam();
      const userId = auth.session.userId;
      let ordersToCancel: string[] = [];

      if (status === "OPERATING") {
        if (existing.departureDate > today) {
          throw new ApiError(409, "Chưa đến ngày khởi hành, không thể bắt đầu vận hành.");
        }
        const pending = await tx.booking.count({
          where: {
            departureId: id,
            deletedAt: null,
            status: { in: ["NEW", "PENDING", "QUOTATION_SENT"] },
          },
        });
        if (pending > 0) {
          throw new ApiError(409, `Còn ${pending} Booking chưa xác nhận. Hãy xác nhận hoặc hủy trước.`);
        }
        const vehicles = await tx.vehicleAssignment.findMany({
          where: { departureId: id, status: { notIn: ["CANCELLED", "REPLACED"] } },
          select: { vehicle: { select: { seatCapacity: true } } },
        });
        const seats = vehicles.reduce((sum, v) => sum + v.vehicle.seatCapacity, 0);
        if (vehicles.length > 0 && seats < existing.bookedPax) {
          throw new ApiError(
            409,
            `Không đủ sức chứa (Quy tắc #9): các xe có ${seats} chỗ, đoàn có ${existing.bookedPax} khách.`
          );
        }
        await moveDepartureBookings(
          tx,
          id,
          ["CONFIRMED", "PARTIALLY_PAID", "FULLY_PAID"],
          "OPERATING",
          userId,
          `Chuyến ${existing.code} bắt đầu vận hành`
        );
      }

      if (status === "COMPLETED") {
        if (existing.returnDate > today) {
          throw new ApiError(409, "Chưa đến ngày kết thúc, không thể hoàn thành chuyến tour.");
        }
        await moveDepartureBookings(
          tx,
          id,
          ["CONFIRMED", "PARTIALLY_PAID", "FULLY_PAID", "OPERATING"],
          "COMPLETED",
          userId,
          `Chuyến ${existing.code} đã hoàn thành`
        );
        const assigned: AssignmentStatus[] = ["ASSIGNED", "CONFIRMED"];
        const where = { departureId: id, status: { in: assigned } };
        await tx.guideAssignment.updateMany({ where, data: { status: "COMPLETED" } });
        await tx.vehicleAssignment.updateMany({ where, data: { status: "COMPLETED" } });
      }

      if (status === "CANCELLED") {
        const active = await tx.booking.count({
          where: { departureId: id, deletedAt: null, status: { notIn: ["CANCELLED", "REFUNDED"] } },
        });
        if (active > 0) {
          throw new ApiError(409, `Chuyến còn ${active} Booking đang hiệu lực. Hãy hủy các Booking trước.`);
        }
        ordersToCancel = await cancelEmptyDeparture(tx, existing);
      }

      const departure = await tx.departure.update({ where: { id }, data: { status } });
      return { existing, departure, ordersToCancel };
    });
    if (result.response) return result.response;

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Departure",
      entityId: id,
      action: "UPDATE_DEPARTURE_STATUS",
      oldValues: { status: result.existing.status },
      newValues: { status },
    });
    return NextResponse.json({
      departure: result.departure,
      ordersToCancel: result.ordersToCancel,
    });
  } catch (error) {
    return toErrorResponse(
      "[PATCH /api/operations/departures/:id/status]",
      error,
      "Không thể cập nhật trạng thái chuyến tour."
    );
  }
}
