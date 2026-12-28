import type { ExpenseCategory, Prisma } from "@prisma/client";
import { generateCode } from "@/lib/code-generator";
import { round2 } from "@/lib/validation";

type Tx = Prisma.TransactionClient;

/** Notes prefix of the cost lines copied from a quotation. */
export const BUDGET_PREFIX = "[Dự toán từ";

export async function lockDeparture(tx: Tx, departureId: string) {
  await tx.$executeRaw`SELECT id FROM departures WHERE id = ${departureId}::uuid FOR UPDATE`;
  return tx.departure.findUnique({ where: { id: departureId } });
}

/**
 * Uses up quotation budget of one category, up to the cost of the new order, and
 * returns how much was used. Other budget lines of the category stay in place.
 * The caller must hold the departure lock.
 */
export async function consumeBudget(
  tx: Tx,
  departureId: string,
  category: ExpenseCategory,
  costVnd: number
): Promise<number> {
  const lines = await tx.expense.findMany({
    where: {
      departureId,
      category,
      expenseStage: "PLANNED",
      paymentStatus: "UNPAID",
      serviceOrderId: null,
      assignmentId: null,
      notes: { startsWith: BUDGET_PREFIX },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });

  let remaining = costVnd;
  for (const line of lines) {
    if (remaining <= 0) break;
    const amount = Number(line.vndAmount);
    const used = Math.min(amount, remaining);
    remaining = round2(remaining - used);
    const left = round2(amount - used);
    if (left <= 0) {
      await tx.expense.delete({ where: { id: line.id } });
    } else {
      await tx.expense.update({
        where: { id: line.id },
        data: { vndAmount: left, originalAmount: round2(left / Number(line.exchangeRate)) },
      });
    }
  }
  return round2(costVnd - Math.max(0, remaining));
}

/** Removes the unpaid planned costs matched by `where` and gives their budget back. */
export async function dropPlannedCosts(
  tx: Tx,
  departureId: string,
  where: Prisma.ExpenseWhereInput,
  restore: boolean
): Promise<void> {
  const costs = await tx.expense.findMany({
    where: { AND: [where, { departureId, expenseStage: "PLANNED", paymentStatus: "UNPAID" }] },
  });
  for (const cost of costs) {
    await tx.expense.delete({ where: { id: cost.id } });
    const amount = Number(cost.budgetReplacedVnd);
    if (restore && amount > 0) {
      await tx.expense.create({
        data: {
          voucherNo: generateCode("DT"),
          departureId,
          category: cost.category,
          expenseStage: "PLANNED",
          currencyCode: "VND",
          originalAmount: amount,
          exchangeRate: 1,
          vndAmount: amount,
          incurredDate: cost.incurredDate,
          notes: `${BUDGET_PREFIX} báo giá] Hoàn lại dự toán của ${cost.voucherNo}`,
        },
      });
    }
  }
}
