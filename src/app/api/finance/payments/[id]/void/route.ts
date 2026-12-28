import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { requireCashier } from "@/lib/finance/access";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { applyBookingMoney, lockBooking } from "@/lib/booking/service";
import { parseBody, round2 } from "@/lib/validation";
import { recordAuditLog } from "@/lib/audit";

const voidSchema = z.object({ reason: z.string().trim().min(3, "Vui lòng nhập lý do hủy phiếu thu") });

/** Voids a receipt entered by mistake. The row stays for the records; the booking is recalculated. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiPermission("finance", "edit");
  if (auth.error) return auth.error;

  try {
    requireCashier(auth);
    const { id } = await context.params;
    const { reason } = parseBody(voidSchema, await request.json());

    const receiptNo = await prisma.$transaction(async (tx) => {
      const found = await tx.payment.findUnique({ where: { id }, select: { bookingId: true } });
      if (!found) throw new ApiError(404, "Không tìm thấy phiếu thu.");
      const booking = await lockBooking(tx, found.bookingId);
      const payment = await tx.payment.findUniqueOrThrow({ where: { id } });
      if (payment.status === "VOIDED") throw new ApiError(409, "Phiếu thu này đã bị hủy trước đó.");

      const refund = await tx.refund.findFirst({
        where: { bookingId: booking.id, status: { in: ["PENDING", "APPROVED", "PAID"] } },
      });
      if (refund && refund.status !== "PENDING") {
        throw new ApiError(
          409,
          `Phiếu hoàn ${refund.refundNo} đã được duyệt hoặc đã chi, không thể hủy phiếu thu của Booking này.`
        );
      }

      const paid = Math.max(
        0,
        round2(Number(booking.paidAmountOriginal) - Number(payment.originalAmount))
      );
      await tx.payment.update({
        where: { id },
        data: {
          status: "VOIDED",
          notes: [payment.notes, `Hủy: ${reason}`].filter(Boolean).join(" | "),
        },
      });
      await applyBookingMoney(tx, booking, {
        paid,
        userId: auth.session.userId,
        reason: `Hủy phiếu thu ${payment.receiptNo}: ${reason}`,
      });
      if (refund) {
        await tx.refund.update({
          where: { id: refund.id },
          data:
            paid > 0
              ? { originalAmount: paid, vndAmount: round2(paid * Number(refund.exchangeRate)) }
              : { status: "REJECTED" },
        });
      }
      return payment.receiptNo;
    });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Payment",
      entityId: id,
      action: "VOID",
      newValues: { receiptNo, reason },
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    return toErrorResponse("[POST /api/finance/payments/:id/void]", error, "Không thể hủy phiếu thu.");
  }
}
