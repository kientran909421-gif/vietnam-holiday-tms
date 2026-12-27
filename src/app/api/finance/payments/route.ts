import { NextResponse } from "next/server";
import { z } from "zod";
import { PaymentMethod, PaymentType, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { generateCode, withUniqueCodeRetry } from "@/lib/code-generator";
import { computePaymentPayloadHash } from "@/lib/finance/idempotency";
import { recordAuditLog } from "@/lib/audit";

const createPaymentSchema = z.object({
  bookingId: z.string().uuid(),
  idempotencyKey: z.string().min(8).max(128).optional().nullable(),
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
 * ACID Transaction for Payment recording (Resolves BUG-04, BUG-20, P1-5, P1-7):
 * - Database-backed idempotencyKey + payloadHash replay/conflict detection
 * - Row-level FOR UPDATE lock inside transaction prevents Lost Update
 * - Enforces currency match, blocks Cancelled/Refunded, prevents overpayment
 * - Tracks bankFeeVnd separately for Net Cash-in without altering AR applied amount
 */
export async function POST(request: Request) {
  const auth = await requireApiPermission("finance", "create");
  if (auth.error) return auth.error;
  if (!["SUPER_ADMIN", "ACCOUNTANT"].includes(auth.session.role)) {
    return NextResponse.json(
      { error: "Từ chối truy cập (403): Chỉ Kế toán hoặc Super Admin mới được ghi nhận phiếu thu khách hàng." },
      { status: 403 }
    );
  }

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
    const headerKey = request.headers.get("idempotency-key")?.trim();
    const idempotencyKey = (d.idempotencyKey?.trim() || headerKey || null) as string | null;
    const payloadHash = computePaymentPayloadHash({
      bookingId: d.bookingId,
      paymentType: d.paymentType,
      paymentMethod: d.paymentMethod,
      currencyCode: d.currencyCode,
      originalAmount: d.originalAmount,
      exchangeRate: d.exchangeRate,
      bankFeeOriginal: d.bankFeeOriginal,
      paymentDate: d.paymentDate,
    });

    const executeTx = async () =>
      prisma.$transaction(async (tx) => {
        if (idempotencyKey) {
          const existingByKey = await tx.payment.findUnique({
            where: { idempotencyKey },
          });
          if (existingByKey) {
            if (existingByKey.payloadHash && existingByKey.payloadHash !== payloadHash) {
              throw new Error("IDEMPOTENCY_CONFLICT:Idempotency-Key đã được sử dụng cho một giao dịch thanh toán khác.");
            }
            return {
              payment: existingByKey,
              vndAmount: Number(existingByKey.vndAmount),
              fxGainLossVnd: Number(existingByKey.fxGainLossVnd),
              replayed: true,
            };
          }
        }

        // Lock booking row inside transaction to prevent concurrent Lost Update
        await tx.$executeRaw`SELECT id FROM bookings WHERE id = ${d.bookingId}::uuid FOR UPDATE`;

        const booking = await tx.booking.findUnique({ where: { id: d.bookingId } });
        if (!booking || booking.deletedAt) {
          throw new Error("NOT_FOUND:Không tìm thấy Booking.");
        }
        if (booking.status === "CANCELLED" || booking.status === "REFUNDED") {
          throw new Error(
            "BAD_REQUEST:Không thể ghi nhận thu tiền trên Booking đã hủy hoặc đã hoàn tiền."
          );
        }
        if (d.currencyCode.toUpperCase() !== booking.currencyCode.toUpperCase()) {
          throw new Error(
            `BAD_REQUEST:Đồng tiền phiếu thu (${d.currencyCode}) phải khớp với đồng tiền của Booking (${booking.currencyCode}).`
          );
        }

        const currentPaid = Number(booking.paidAmountOriginal);
        const totalAmount = Number(booking.totalAmountOriginal);
        const newPaid = Number((currentPaid + d.originalAmount).toFixed(2));

        if (newPaid > totalAmount + 0.01) {
          throw new Error(
            `BAD_REQUEST:Số tiền thu vượt quá công nợ còn lại (${(totalAmount - currentPaid).toFixed(2)} ${booking.currencyCode}).`
          );
        }

        const computedVnd = Number((d.originalAmount * d.exchangeRate).toFixed(2));
        const computedBankFeeVnd = Number((d.bankFeeOriginal * d.exchangeRate).toFixed(2));
        const bookingRateVnd = Number(
          (d.originalAmount * Number(booking.exchangeRate)).toFixed(2)
        );
        const computedFx = Number((computedVnd - bookingRateVnd).toFixed(2));

        const created = await tx.payment.create({
          data: {
            receiptNo: generateCode("PT"),
            bookingId: booking.id,
            customerId: booking.customerId,
            travelAgentId: booking.travelAgentId,
            paymentType: d.paymentType,
            paymentMethod: d.paymentMethod,
            currencyCode: d.currencyCode.toUpperCase(),
            originalAmount: d.originalAmount,
            exchangeRate: d.exchangeRate,
            vndAmount: computedVnd,
            bankFeeOriginal: d.bankFeeOriginal,
            bankFeeVnd: computedBankFeeVnd,
            fxGainLossVnd: computedFx,
            idempotencyKey,
            payloadHash,
            paymentDate: new Date(d.paymentDate),
            referenceNo: d.referenceNo || null,
            notes: d.notes || null,
            status: "CONFIRMED",
          },
        });

        const newBalance = Math.max(0, Number((totalAmount - newPaid).toFixed(2)));
        const nextStatus =
          booking.status === "OPERATING" || booking.status === "COMPLETED"
            ? booking.status
            : newBalance <= 0.01
            ? "FULLY_PAID"
            : "PARTIALLY_PAID";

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

        return {
          payment: created,
          vndAmount: computedVnd,
          fxGainLossVnd: computedFx,
          replayed: false,
        };
      });

    let result;
    try {
      result = await withUniqueCodeRetry(executeTx, { targetField: "receipt_no" });
    } catch (err) {
      // Handle concurrent duplicate idempotencyKey race (P2002 on idempotency_key)
      if (
        idempotencyKey &&
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002"
      ) {
        const existingByKey = await prisma.payment.findUnique({ where: { idempotencyKey } });
        if (existingByKey) {
          if (existingByKey.payloadHash && existingByKey.payloadHash !== payloadHash) {
            return NextResponse.json(
              { error: "Idempotency-Key đã được sử dụng cho một giao dịch thanh toán khác." },
              { status: 409 }
            );
          }
          return NextResponse.json({ payment: existingByKey, idempotentReplay: true });
        }
      }
      throw err;
    }

    if (result.replayed) {
      return NextResponse.json({ payment: result.payment, idempotentReplay: true });
    }

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Payment",
      entityId: result.payment.id,
      action: "CREATE",
      newValues: {
        receiptNo: result.payment.receiptNo,
        vndAmount: result.vndAmount,
        fxGainLossVnd: result.fxGainLossVnd,
      },
    });

    return NextResponse.json({ payment: result.payment }, { status: 201 });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message.startsWith("NOT_FOUND:")) {
        return NextResponse.json({ error: error.message.slice(10) }, { status: 404 });
      }
      if (error.message.startsWith("BAD_REQUEST:")) {
        return NextResponse.json({ error: error.message.slice(12) }, { status: 400 });
      }
      if (error.message.startsWith("IDEMPOTENCY_CONFLICT:")) {
        return NextResponse.json({ error: error.message.slice(21) }, { status: 409 });
      }
    }
    console.error("[POST /api/finance/payments]", error);
    return NextResponse.json({ error: "Không thể ghi nhận thanh toán." }, { status: 500 });
  }
}
