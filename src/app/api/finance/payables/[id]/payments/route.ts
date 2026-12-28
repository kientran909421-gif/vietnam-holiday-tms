import { NextResponse } from "next/server";
import { z } from "zod";
import { PaymentMethod, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { requireCashier } from "@/lib/finance/access";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { generateCode } from "@/lib/code-generator";
import {
  assertCurrencyRate,
  dateOnlySchema,
  parseBody,
  round2,
  toDate,
  todayInVietnam,
} from "@/lib/validation";
import { recordAuditLog } from "@/lib/audit";

const paySchema = z.object({
  idempotencyKey: z.string().min(8, "Thiếu mã chống gửi trùng").max(128),
  originalAmount: z.coerce.number().positive("Số tiền chi phải lớn hơn 0"),
  exchangeRate: z.coerce.number().positive().default(1),
  paymentMethod: z.nativeEnum(PaymentMethod).default("BANK_TRANSFER"),
  paymentDate: dateOnlySchema,
  referenceNo: z.string().optional().nullable(),
});

/** Records a payment to a supplier against one payable. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiPermission("finance", "create");
  if (auth.error) return auth.error;

  try {
    requireCashier(auth);
    const { id } = await context.params;
    const d = parseBody(paySchema, await request.json());
    if (toDate(d.paymentDate) > todayInVietnam()) {
      throw new ApiError(400, "Ngày chi tiền không được ở tương lai.");
    }

    const replay = async () => {
      const existing = await prisma.supplierPayment.findUnique({
        where: { idempotencyKey: d.idempotencyKey },
      });
      if (!existing) return null;
      if (existing.payableId !== id || Number(existing.originalAmount) !== d.originalAmount) {
        throw new ApiError(409, "Mã chống gửi trùng đã được dùng cho một phiếu chi khác.");
      }
      return NextResponse.json({ payment: existing, idempotentReplay: true });
    };

    const previous = await replay();
    if (previous) return previous;

    let payment;
    try {
      payment = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT id FROM supplier_payables WHERE id = ${id}::uuid FOR UPDATE`;
        const payable = await tx.supplierPayable.findUnique({
          where: { id },
          include: { expense: true, departure: { select: { isLocked: true } } },
        });
        if (!payable) throw new ApiError(404, "Không tìm thấy khoản phải trả.");
        assertCurrencyRate(payable.currencyCode, d.exchangeRate);
        const outstanding = Number(payable.outstandingOriginal);
        if (d.originalAmount > outstanding + 0.001) {
          throw new ApiError(
            409,
            `Số tiền chi vượt quá khoản còn phải trả (${outstanding} ${payable.currencyCode}).`
          );
        }

        const created = await tx.supplierPayment.create({
          data: {
            voucherNo: generateCode("UNC"),
            payableId: id,
            currencyCode: payable.currencyCode,
            originalAmount: d.originalAmount,
            exchangeRate: d.exchangeRate,
            vndAmount: round2(d.originalAmount * d.exchangeRate),
            paymentMethod: d.paymentMethod,
            paymentDate: toDate(d.paymentDate),
            referenceNo: d.referenceNo || null,
            idempotencyKey: d.idempotencyKey,
            createdById: auth.session.userId,
          },
        });
        const left = Math.max(0, round2(outstanding - d.originalAmount));
        await tx.supplierPayable.update({
          where: { id },
          data: {
            paidOriginal: round2(Number(payable.paidOriginal) + d.originalAmount),
            outstandingOriginal: left,
            outstandingVnd: round2(left * Number(payable.expense.exchangeRate)),
            status: left <= 0 ? "PAID" : "PARTIAL",
          },
        });
        // The database refuses any change to costs of settled departures; the payable is the record then.
        if (!payable.departure.isLocked) {
          await tx.expense.update({
            where: { id: payable.expenseId },
            data: { paymentStatus: left <= 0 ? "PAID" : "PARTIALLY_PAID" },
          });
        }
        return created;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const raced = await replay();
        if (raced) return raced;
      }
      throw error;
    }

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "SupplierPayment",
      entityId: payment.id,
      action: "CREATE",
      newValues: { voucherNo: payment.voucherNo, vndAmount: Number(payment.vndAmount) },
    });
    return NextResponse.json({ payment }, { status: 201 });
  } catch (error) {
    return toErrorResponse(
      "[POST /api/finance/payables/:id/payments]",
      error,
      "Không thể ghi nhận phiếu chi nhà cung cấp."
    );
  }
}
