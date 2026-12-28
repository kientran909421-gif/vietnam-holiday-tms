import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { requireCashier, requireFinanceApprover } from "@/lib/finance/access";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { lockBooking } from "@/lib/booking/service";
import { dateOnlySchema, parseBody, round2, toDate, todayInVietnam } from "@/lib/validation";
import { notify } from "@/lib/notify";
import { recordAuditLog } from "@/lib/audit";

const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("APPROVE"),
    cancellationFeeOriginal: z.coerce.number().min(0).default(0),
  }),
  z.object({
    action: z.literal("REJECT"),
    reason: z.string().trim().min(3, "Vui lòng nhập lý do từ chối"),
  }),
  z.object({
    action: z.literal("PAY"),
    refundedAt: dateOnlySchema,
    referenceNo: z.string().trim().optional(),
  }),
]);

/** Refund workflow: PENDING, then APPROVED or REJECTED, then PAID. */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const d = parseBody(actionSchema, await request.json());
    const auth = await requireApiPermission("finance", d.action === "PAY" ? "create" : "approve");
    if (auth.error) return auth.error;
    if (d.action === "PAY") requireCashier(auth);
    else requireFinanceApprover(auth);

    const { id } = await context.params;
    const { refund, booking } = await prisma.$transaction(async (tx) => {
      const found = await tx.refund.findUnique({ where: { id }, select: { bookingId: true } });
      if (!found) throw new ApiError(404, "Không tìm thấy yêu cầu hoàn tiền.");
      const booking = await lockBooking(tx, found.bookingId);
      const current = await tx.refund.findUniqueOrThrow({ where: { id } });

      const expected = d.action === "PAY" ? "APPROVED" : "PENDING";
      if (current.status !== expected) {
        throw new ApiError(409, `Phiếu hoàn ${current.refundNo} đang ở trạng thái ${current.status}.`);
      }

      if (d.action === "REJECT") {
        const refund = await tx.refund.update({
          where: { id },
          data: { status: "REJECTED", reason: `${current.reason} | Từ chối: ${d.reason}` },
        });
        return { refund, booking };
      }

      if (d.action === "APPROVE") {
        const paid = Number(booking.paidAmountOriginal);
        const fee = round2(d.cancellationFeeOriginal);
        if (fee > paid) {
          throw new ApiError(400, `Phí hủy không được lớn hơn số tiền đã thu (${paid} ${current.currencyCode}).`);
        }
        const net = round2(paid - fee);
        const refund = await tx.refund.update({
          where: { id },
          data: {
            status: "APPROVED",
            cancellationFeeOriginal: fee,
            originalAmount: net,
            vndAmount: round2(net * Number(current.exchangeRate)),
          },
        });
        return { refund, booking };
      }

      const refundedAt = toDate(d.refundedAt);
      if (refundedAt > todayInVietnam()) {
        throw new ApiError(400, "Ngày hoàn tiền không được ở tương lai.");
      }
      const refund = await tx.refund.update({
        where: { id },
        data: {
          status: "PAID",
          refundedAt,
          ...(d.referenceNo ? { reason: `${current.reason} | Mã giao dịch: ${d.referenceNo}` } : {}),
        },
      });
      if (booking.status === "CANCELLED") {
        await tx.booking.update({ where: { id: booking.id }, data: { status: "REFUNDED" } });
        await tx.bookingStatusHistory.create({
          data: {
            bookingId: booking.id,
            fromStatus: "CANCELLED",
            toStatus: "REFUNDED",
            changedById: auth.session.userId,
            reason: `Đã chi hoàn tiền theo phiếu ${refund.refundNo}`,
          },
        });
      }
      return { refund, booking };
    });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Refund",
      entityId: id,
      action: `REFUND_${d.action}`,
      newValues: { refundNo: refund.refundNo, ...d, vndAmount: Number(refund.vndAmount) },
    });
    await notify({
      employeeIds: [booking.salesStaffId],
      roles: d.action === "APPROVE" ? ["ACCOUNTANT"] : [],
      type: "REFUND_UPDATED",
      title: `Phiếu hoàn ${refund.refundNo}: ${refund.status}`,
      message: `Booking ${booking.code}, số tiền ${Number(refund.originalAmount)} ${refund.currencyCode}.`,
      entityType: "Booking",
      entityId: booking.id,
    });
    return NextResponse.json({ refund });
  } catch (error) {
    return toErrorResponse("[PATCH /api/finance/refunds/:id]", error, "Không thể xử lý hoàn tiền.");
  }
}
