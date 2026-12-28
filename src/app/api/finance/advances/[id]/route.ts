import { NextResponse } from "next/server";
import { z } from "zod";
import { ExpenseCategory } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { requireCashier } from "@/lib/finance/access";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { lockDeparture } from "@/lib/operations/budget";
import { generateCode } from "@/lib/code-generator";
import { dateOnlySchema, parseBody, round2, toDate } from "@/lib/validation";
import { recordAuditLog } from "@/lib/audit";

const schema = z.object({
  spentAmountVnd: z.coerce.number().min(0),
  category: z.nativeEnum(ExpenseCategory).default("OPERATION"),
  incurredDate: dateOnlySchema,
  /** False when the receipts were already entered as separate costs. */
  createExpense: z.boolean().default(true),
  notes: z.string().optional().nullable(),
});

/**
 * Settles an advance. Returned = issued - spent; a negative value is what the company
 * still pays back to the guide.
 */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiPermission("finance", "edit");
  if (auth.error) return auth.error;

  try {
    requireCashier(auth);
    const { id } = await context.params;
    const d = parseBody(schema, await request.json());
    const advance = await prisma.$transaction(async (tx) => {
      const found = await tx.tourAdvance.findUnique({ where: { id }, select: { departureId: true } });
      if (!found) throw new ApiError(404, "Không tìm thấy phiếu tạm ứng.");
      const departure = await lockDeparture(tx, found.departureId);
      if (departure?.isLocked) throw new ApiError(409, "Chuyến tour đã khóa sổ quyết toán.");
      const current = await tx.tourAdvance.findUniqueOrThrow({ where: { id } });
      if (current.status === "SETTLED") throw new ApiError(409, "Phiếu tạm ứng này đã được hoàn ứng.");

      if (d.createExpense && d.spentAmountVnd > 0) {
        await tx.expense.create({
          data: {
            voucherNo: generateCode("PC"),
            departureId: current.departureId,
            guideId: current.guideId,
            category: d.category,
            expenseStage: "ACTUAL",
            currencyCode: "VND",
            originalAmount: d.spentAmountVnd,
            exchangeRate: 1,
            vndAmount: d.spentAmountVnd,
            incurredDate: toDate(d.incurredDate),
            paymentStatus: "PAID",
            notes: `Chi từ tạm ứng ${current.code}${d.notes ? `: ${d.notes}` : ""}`,
          },
        });
      }
      return tx.tourAdvance.update({
        where: { id },
        data: {
          status: "SETTLED",
          spentAmountVnd: d.spentAmountVnd,
          returnedAmountVnd: round2(Number(current.issuedAmountVnd) - d.spentAmountVnd),
          settledAt: new Date(),
          notes: [current.notes, d.notes].filter(Boolean).join(" | ") || null,
        },
      });
    });
    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "TourAdvance",
      entityId: id,
      action: "SETTLE",
      newValues: {
        code: advance.code,
        spentAmountVnd: d.spentAmountVnd,
        returnedAmountVnd: Number(advance.returnedAmountVnd),
      },
    });
    return NextResponse.json({ advance });
  } catch (error) {
    return toErrorResponse("[PATCH /api/finance/advances/:id]", error, "Không thể hoàn ứng.");
  }
}
