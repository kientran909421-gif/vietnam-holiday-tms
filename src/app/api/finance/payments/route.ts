import { NextResponse } from "next/server";
import { z } from "zod";
import { PaymentMethod, PaymentType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { generateCode } from "@/lib/code-generator";
import { recordAuditLog } from "@/lib/audit";

const createPaymentSchema = z.object({
  bookingId: z.string().uuid(),
  paymentType: z.nativeEnum(PaymentType).default("DEPOSIT"),
  paymentMethod: z.nativeEnum(PaymentMethod).default("BANK_TRANSFER"),
  currencyCode: z.string().length(3).default("VND"),
  originalAmount: z.coerce.number().positive("Số tiền thu phải lớn hơn 0"),
  exchangeRate: z.coerce.number().positive().default(1),
  bankFeeOriginal: z.coerce.number().min(0).default(0),
  paymentDate: z.string().min(8),
  referenceNo: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
});

/**
 * ACID Transaction for Payment recording:
 * - Freezes exchange rate at payment time (Rule #11)
 * - Computes FX realized gain/loss against booking exchange rate
 * - Updates Booking paidAmount, balanceDue, status + CustomerReceivable
 */
export async function POST(request: Request) {
  const auth = await requireApiPermission("finance", "create");
  if (auth.error) return auth.error;

  try {
    const body = await request.json();
    const parsed = createPaymentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dữ liệu thanh toán không hợp lệ" },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const booking = await prisma.booking.findUnique({ where: { id: d.bookingId } });
    if (!booking || booking.deletedAt) {
      return NextResponse.json({ error: "Không tìm thấy Booking." }, { status: 404 });
    }

    const vndAmount = Number((d.originalAmount * d.exchangeRate).toFixed(2));
    const bookingRateVnd = Number((d.originalAmount * Number(booking.exchangeRate)).toFixed(2));
    const fxGainLossVnd = Number((vndAmount - bookingRateVnd).toFixed(2));

    const payment = await prisma.$transaction(async (tx) => {
      const created = await tx.payment.create({
        data: {
          receiptNo: generateCode("PT"),
          bookingId: booking.id,
          customerId: booking.customerId,
          travelAgentId: booking.travelAgentId,
          paymentType: d.paymentType,
          paymentMethod: d.paymentMethod,
          currencyCode: d.currencyCode,
          originalAmount: d.originalAmount,
          exchangeRate: d.exchangeRate,
          vndAmount,
          bankFeeOriginal: d.bankFeeOriginal,
          fxGainLossVnd,
          paymentDate: new Date(d.paymentDate),
          referenceNo: d.referenceNo || null,
          notes: d.notes || null,
          status: "CONFIRMED",
        },
      });

      const newPaid = Number(booking.paidAmountOriginal) + d.originalAmount;
      const newBalance = Math.max(0, Number(booking.totalAmountOriginal) - newPaid);
      const nextStatus = newBalance <= 0.01 ? "FULLY_PAID" : "PARTIALLY_PAID";

      await tx.booking.update({
        where: { id: booking.id },
        data: {
          paidAmountOriginal: newPaid,
          balanceDueOriginal: newBalance,
          status: nextStatus,
        },
      });

      await tx.bookingStatusHistory.create({
        data: {
          bookingId: booking.id,
          fromStatus: booking.status,
          toStatus: nextStatus,
          changedById: auth.session.userId,
          reason: `Ghi nhận phiếu thu ${created.receiptNo} (${d.originalAmount} ${d.currencyCode})`,
        },
      });

      await tx.customerReceivable.upsert({
        where: { bookingId: booking.id },
        update: {
          paidOriginal: newPaid,
          outstandingOriginal: newBalance,
          outstandingVnd: Number((newBalance * Number(booking.exchangeRate)).toFixed(2)),
          status: newBalance <= 0.01 ? "PAID" : "PARTIAL",
        },
        create: {
          bookingId: booking.id,
          customerId: booking.customerId,
          travelAgentId: booking.travelAgentId,
          currencyCode: booking.currencyCode,
          totalDueOriginal: booking.totalAmountOriginal,
          paidOriginal: newPaid,
          outstandingOriginal: newBalance,
          outstandingVnd: Number((newBalance * Number(booking.exchangeRate)).toFixed(2)),
          dueDate: booking.departureDate,
          status: newBalance <= 0.01 ? "PAID" : "PARTIAL",
        },
      });

      return created;
    });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Payment",
      entityId: payment.id,
      action: "CREATE",
      newValues: { receiptNo: payment.receiptNo, vndAmount, fxGainLossVnd },
    });

    return NextResponse.json({ payment }, { status: 201 });
  } catch (error) {
    console.error("[POST /api/finance/payments]", error);
    return NextResponse.json({ error: "Không thể ghi nhận thanh toán." }, { status: 500 });
  }
}
