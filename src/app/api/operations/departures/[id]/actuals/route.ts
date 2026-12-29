import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { lockOpenDeparture, recordActualCost } from "@/lib/departures/costs";
import { BUDGET_PREFIX } from "@/lib/operations/budget";
import { parseBody } from "@/lib/validation";
import { recordAuditLog } from "@/lib/audit";

const schema = z.object({
  lines: z
    .array(
      z.object({
        plannedExpenseId: z.string().uuid(),
        /** In the currency of the planned cost. */
        originalAmount: z.coerce.number().min(0),
        paidByGuide: z.boolean(),
      })
    )
    .min(1, "Chưa chọn khoản chi nào")
    .max(200),
});

/** Turns planned costs into real ones, with the amount and the payer confirmed by the user. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiPermission("finance", "create");
  if (auth.error) return auth.error;

  try {
    const { id } = await context.params;
    const { lines } = parseBody(schema, await request.json());
    const created = await prisma.$transaction(
      async (tx) => {
        const departure = await lockOpenDeparture(tx, auth, id);
        const ids = [];
        for (const line of lines) {
          const planned = await tx.expense.findFirst({
            where: { id: line.plannedExpenseId, departureId: id, expenseStage: "PLANNED" },
          });
          if (!planned) throw new ApiError(404, "Không tìm thấy khoản dự toán cần xác nhận.");
          if (planned.notes?.startsWith(BUDGET_PREFIX)) {
            throw new ApiError(
              409,
              "Dự toán còn lại từ báo giá không phải là một dịch vụ đã đặt. Hãy đặt dịch vụ hoặc nhập chi phí riêng."
            );
          }
          const done = await tx.expense.count({
            where: {
              departureId: id,
              expenseStage: "ACTUAL",
              OR: [
                { plannedExpenseId: planned.id },
                ...(planned.serviceOrderId ? [{ serviceOrderId: planned.serviceOrderId }] : []),
                ...(planned.assignmentId ? [{ assignmentId: planned.assignmentId }] : []),
              ],
            },
          });
          if (done > 0) throw new ApiError(409, "Có khoản đã nhập thực chi trước đó. Hãy tải lại trang.");
          const expense = await recordActualCost(tx, departure, {
            category: planned.category,
            supplierId: planned.supplierId,
            currencyCode: planned.currencyCode,
            originalAmount: line.originalAmount,
            exchangeRate: Number(planned.exchangeRate),
            incurredDate: planned.incurredDate,
            paidByGuide: line.paidByGuide,
            notes: null,
            serviceOrderId: planned.serviceOrderId,
            assignmentId: planned.assignmentId,
            plannedExpenseId: planned.id,
            guideId: planned.guideId,
          });
          ids.push(expense.id);
        }
        return ids;
      },
      { timeout: 30_000 }
    );
    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Departure",
      entityId: id,
      action: "CONFIRM_ACTUAL_COSTS",
      newValues: { expenseIds: created },
    });
    return NextResponse.json({ created: created.length }, { status: 201 });
  } catch (error) {
    return toErrorResponse("[POST departures/:id/actuals]", error, "Không thể ghi nhận thực chi.");
  }
}
