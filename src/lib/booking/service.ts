import type { AssignmentStatus, Booking, BookingStatus, Departure, Prisma } from "@prisma/client";
import { ApiError } from "@/lib/api-error";
import { generateCode } from "@/lib/code-generator";
import { round2 } from "@/lib/validation";
import { dropPlannedCosts, lockDeparture } from "@/lib/operations/budget";

type Tx = Prisma.TransactionClient;

export async function lockBooking(tx: Tx, bookingId: string): Promise<Booking> {
  await tx.$executeRaw`SELECT id FROM bookings WHERE id = ${bookingId}::uuid FOR UPDATE`;
  const booking = await tx.booking.findUnique({ where: { id: bookingId } });
  if (!booking || booking.deletedAt) throw new ApiError(404, "Không tìm thấy Booking.");
  return booking;
}

/** Same lock order as booking changes (bookings, then departure), so they cannot deadlock. */
export async function lockDepartureAndBookings(tx: Tx, departureId: string) {
  await tx.$executeRaw`SELECT id FROM bookings WHERE departure_id = ${departureId}::uuid ORDER BY id FOR UPDATE`;
  const departure = await lockDeparture(tx, departureId);
  if (!departure || departure.deletedAt) throw new ApiError(404, "Không tìm thấy chuyến khởi hành.");
  return departure;
}

/** Moves bookings of a departure to one status, with a history row for each. */
export async function moveDepartureBookings(
  tx: Tx,
  departureId: string,
  from: BookingStatus[],
  to: BookingStatus,
  userId: string,
  reason: string
): Promise<number> {
  const bookings = await tx.booking.findMany({
    where: { departureId, deletedAt: null, status: { in: from } },
    select: { id: true, status: true },
  });
  if (bookings.length === 0) return 0;
  await tx.booking.updateMany({
    where: { id: { in: bookings.map((b) => b.id) } },
    data: { status: to },
  });
  await tx.bookingStatusHistory.createMany({
    data: bookings.map((b) => ({
      bookingId: b.id,
      fromStatus: b.status,
      toStatus: to,
      changedById: userId,
      reason,
    })),
  });
  return bookings.length;
}

/** Payment statuses always follow the money that was really received. */
export function statusForMoney(current: BookingStatus, paid: number, total: number): BookingStatus {
  if (["OPERATING", "COMPLETED", "CANCELLED", "REFUNDED"].includes(current)) return current;
  if (paid > 0) return total - paid <= 0.01 ? "FULLY_PAID" : "PARTIALLY_PAID";
  return current === "PARTIALLY_PAID" || current === "FULLY_PAID" ? "CONFIRMED" : current;
}

/** Writes total/paid to the booking, its receivable and its status history together. */
export async function applyBookingMoney(
  tx: Tx,
  booking: Booking,
  change: { paid?: number; total?: number; userId: string; reason: string }
): Promise<BookingStatus> {
  const paid = round2(change.paid ?? Number(booking.paidAmountOriginal));
  const total = round2(change.total ?? Number(booking.totalAmountOriginal));
  const rate = Number(booking.exchangeRate);
  const closed = booking.status === "CANCELLED" || booking.status === "REFUNDED";
  const balance = closed ? 0 : Math.max(0, round2(total - paid));
  const status = statusForMoney(booking.status, paid, total);

  await tx.booking.update({
    where: { id: booking.id },
    data: {
      totalAmountOriginal: total,
      totalAmountVnd: round2(total * rate),
      paidAmountOriginal: paid,
      balanceDueOriginal: balance,
      status,
    },
  });
  await tx.bookingStatusHistory.create({
    data: {
      bookingId: booking.id,
      fromStatus: booking.status,
      toStatus: status,
      changedById: change.userId,
      reason: change.reason,
    },
  });

  const receivable = {
    totalDueOriginal: total,
    paidOriginal: paid,
    outstandingOriginal: balance,
    outstandingVnd: round2(balance * rate),
    status:
      balance <= 0.01 ? ("PAID" as const) : paid > 0 ? ("PARTIAL" as const) : ("OPEN" as const),
  };
  await tx.customerReceivable.upsert({
    where: { bookingId: booking.id },
    update: receivable,
    create: {
      bookingId: booking.id,
      customerId: booking.customerId,
      travelAgentId: booking.travelAgentId,
      currencyCode: booking.currencyCode,
      dueDate: booking.departureDate,
      ...receivable,
    },
  });
  return status;
}

/**
 * Frees everything a cancelled or deleted booking was holding: seats, debt, its own
 * unconfirmed service orders and, when nobody else travels, the whole departure.
 * Returns the codes of confirmed orders that staff still have to cancel by hand.
 */
export async function releaseBooking(tx: Tx, booking: Booking): Promise<string[]> {
  await tx.customerReceivable.updateMany({
    where: { bookingId: booking.id },
    data: { outstandingOriginal: 0, outstandingVnd: 0, status: "PAID" },
  });
  await tx.operationTask.updateMany({
    where: { bookingId: booking.id, status: { in: ["TODO", "IN_PROGRESS", "BLOCKED"] } },
    data: { status: "DONE", completedAt: new Date() },
  });
  if (!booking.departureId) return [];

  const departure = await lockDeparture(tx, booking.departureId);
  if (!departure) return [];
  if (departure.isLocked) {
    throw new ApiError(409, "Chuyến tour đã chốt sổ quyết toán, không thể hủy hoặc xóa Booking.");
  }

  await tx.departure.update({
    where: { id: departure.id },
    data: { bookedPax: Math.max(0, departure.bookedPax - booking.totalPax) },
  });

  const othersTravelling = await tx.booking.count({
    where: {
      departureId: departure.id,
      id: { not: booking.id },
      deletedAt: null,
      status: { notIn: ["CANCELLED", "REFUNDED"] },
    },
  });
  const wholeDeparture = othersTravelling === 0;
  const orders = await cancelServices(
    tx,
    departure,
    wholeDeparture ? {} : { bookingId: booking.id },
    `Booking ${booking.code} đã hủy.`,
    !wholeDeparture
  );
  if (wholeDeparture) await cancelDeparture(tx, departure);
  return orders;
}

/**
 * Cancels unconfirmed orders with their planned cost. Orders the supplier already confirmed keep
 * their cost and get a follow-up task, because staff must cancel them with the supplier first.
 */
async function cancelServices(
  tx: Tx,
  departure: Departure,
  where: Prisma.ServiceOrderWhereInput,
  description: string,
  restoreBudget: boolean
): Promise<string[]> {
  const scope = { ...where, departureId: departure.id };
  const open = await tx.serviceOrder.findMany({
    where: { ...scope, status: { in: ["DRAFT", "REQUESTED"] } },
    select: { id: true },
  });
  const openIds = open.map((o) => o.id);
  await tx.serviceOrder.updateMany({
    where: { id: { in: openIds } },
    data: { status: "CANCELLED" },
  });
  await dropPlannedCosts(tx, departure.id, { serviceOrderId: { in: openIds } }, restoreBudget);

  const confirmed = await tx.serviceOrder.findMany({
    where: { ...scope, status: "CONFIRMED" },
    select: { code: true },
  });
  const codes = confirmed.map((o) => o.code);
  if (codes.length > 0) {
    await tx.operationTask.create({
      data: {
        departureId: departure.id,
        title: `Hủy dịch vụ đã xác nhận với nhà cung cấp: ${codes.join(", ")}`,
        description,
        phase: "GENERAL",
        priority: "URGENT",
        assignedToId: departure.opsStaffId,
        dueDate: new Date(),
      },
    });
  }
  return codes;
}

/** Frees guides and vehicles, drops the remaining unpaid plan and marks the departure cancelled. */
async function cancelDeparture(tx: Tx, departure: Departure): Promise<void> {
  const active: AssignmentStatus[] = ["ASSIGNED", "CONFIRMED"];
  const where = { departureId: departure.id, status: { in: active } };
  await tx.guideAssignment.updateMany({ where, data: { status: "CANCELLED" } });
  await tx.vehicleAssignment.updateMany({ where, data: { status: "CANCELLED" } });
  await dropPlannedCosts(tx, departure.id, { serviceOrderId: null }, false);
  await tx.operationTask.updateMany({
    where: {
      departureId: departure.id,
      phase: { not: "GENERAL" },
      status: { in: ["TODO", "IN_PROGRESS", "BLOCKED"] },
    },
    data: { status: "DONE", completedAt: new Date() },
  });
  await tx.departure.update({ where: { id: departure.id }, data: { status: "CANCELLED" } });
}

/** Cancels a departure nobody is booked on, with everything arranged for it. */
export async function cancelEmptyDeparture(tx: Tx, departure: Departure): Promise<string[]> {
  const orders = await cancelServices(tx, departure, {}, `Chuyến ${departure.code} đã hủy.`, false);
  await cancelDeparture(tx, departure);
  return orders;
}

/** Money received on a cancelled booking always has one open refund request. */
export async function openRefundRequest(tx: Tx, booking: Booking, reason: string): Promise<boolean> {
  const paid = Number(booking.paidAmountOriginal);
  if (paid <= 0) return false;
  const existing = await tx.refund.findFirst({
    where: { bookingId: booking.id, status: { in: ["PENDING", "APPROVED", "PAID"] } },
  });
  if (existing) return false;
  await tx.refund.create({
    data: {
      refundNo: generateCode("RF"),
      bookingId: booking.id,
      currencyCode: booking.currencyCode,
      originalAmount: paid,
      exchangeRate: booking.exchangeRate,
      vndAmount: round2(paid * Number(booking.exchangeRate)),
      reason: `Yêu cầu hoàn tiền khi hủy booking ${booking.code}: ${reason}`,
      status: "PENDING",
    },
  });
  return true;
}

/** Stops an agent from booking on credit beyond the agreed limit (0 = no limit). */
export async function assertAgentCredit(
  tx: Tx,
  travelAgentId: string | null | undefined,
  addedVnd: number,
  canOverride: boolean
): Promise<void> {
  if (!travelAgentId) return;
  await tx.$executeRaw`SELECT id FROM travel_agents WHERE id = ${travelAgentId}::uuid FOR UPDATE`;
  const agent = await tx.travelAgent.findUnique({ where: { id: travelAgentId } });
  if (!agent || agent.deletedAt) throw new ApiError(400, "Không tìm thấy đại lý đã chọn.");
  const limit = Number(agent.creditLimitVnd);
  if (limit <= 0 || canOverride) return;
  const debt = await tx.customerReceivable.aggregate({
    where: { travelAgentId, status: { not: "PAID" } },
    _sum: { outstandingVnd: true },
  });
  const after = Number(debt._sum.outstandingVnd ?? 0) + addedVnd;
  if (after > limit) {
    throw new ApiError(
      409,
      `Đại lý ${agent.companyName} vượt hạn mức công nợ: ${Math.round(after).toLocaleString("vi-VN")} / ${limit.toLocaleString("vi-VN")} ₫. Cần người có quyền duyệt Booking tạo hoặc nâng hạn mức.`
    );
  }
}
