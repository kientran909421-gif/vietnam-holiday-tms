import { NextResponse } from "next/server";
import { z } from "zod";
import { ExpenseCategory, ExpenseStage } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { assertDepartureOpsScope } from "@/lib/auth/scope-guard";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { recordActualCost } from "@/lib/departures/costs";
import { lockDeparture } from "@/lib/operations/budget";
import { generateCode, withUniqueCodeRetry } from "@/lib/code-generator";
import {
  assertCurrencyRate,
  currencyCodeSchema,
  dateOnlySchema,
  parseBody,
  round2,
  toDate,
} from "@/lib/validation";
import { recordAuditLog } from "@/lib/audit";

const createExpenseSchema = z.object({
  departureId: z.string().uuid("Vui lòng chọn chuyến khởi hành"),
  supplierId: z.string().uuid().optional().nullable(),
  category: z.nativeEnum(ExpenseCategory),
  expenseStage: z.nativeEnum(ExpenseStage).default("ACTUAL"),
  currencyCode: currencyCodeSchema.default("VND"),
  originalAmount: z.coerce.number().positive("Số tiền phải lớn hơn 0"),
  exchangeRate: z.coerce.number().positive().default(1),
  incurredDate: dateOnlySchema,
  paidByGuide: z.boolean().default(false),
  notes: z.string().optional().nullable(),
});

export async function POST(request: Request) {
  const auth = await requireApiPermission("finance", "create");
  if (auth.error) return auth.error;

  try {
    const d = parseBody(createExpenseSchema, await request.json(), "Dữ liệu chi phí không hợp lệ");
    assertCurrencyRate(d.currencyCode, d.exchangeRate);
    const vndAmount = round2(d.originalAmount * d.exchangeRate);

    const result = await withUniqueCodeRetry(
      () =>
        prisma.$transaction(async (tx) => {
          const departure = await lockDeparture(tx, d.departureId);
          if (!departure || departure.deletedAt) {
            throw new ApiError(404, "Không tìm thấy chuyến khởi hành.");
          }
          const scopeError = assertDepartureOpsScope(auth, departure.opsStaffId);
          if (scopeError) return { response: scopeError };
          if (departure.isLocked) {
            throw new ApiError(409, "Chuyến tour đã khóa sổ quyết toán. Không thể nhập thêm chi phí.");
          }

          const cost = {
            supplierId: d.supplierId || null,
            category: d.category,
            currencyCode: d.currencyCode,
            originalAmount: d.originalAmount,
            exchangeRate: d.exchangeRate,
            incurredDate: toDate(d.incurredDate),
            paidByGuide: d.paidByGuide,
            notes: d.notes || null,
          };
          const expense =
            d.expenseStage === "ACTUAL"
              ? await recordActualCost(tx, departure, cost)
              : await tx.expense.create({
                  data: { ...cost, voucherNo: generateCode("PC"), departureId: departure.id, vndAmount },
                });
          return { expense };
        }),
      { targetField: "voucher_no" }
    );
    if (result.response) return result.response;
    const { expense } = result;

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Expense",
      entityId: expense.id,
      action: "CREATE",
      newValues: { voucherNo: expense.voucherNo, stage: d.expenseStage, vndAmount },
    });
    return NextResponse.json({ expense }, { status: 201 });
  } catch (error) {
    return toErrorResponse("[POST /api/finance/expenses]", error, "Không thể ghi nhận chi phí.");
  }
}
