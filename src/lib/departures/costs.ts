import type { Departure, ExpenseCategory, Prisma } from "@prisma/client";
import { ApiError } from "@/lib/api-error";
import type { AuthorizedApiContext } from "@/lib/auth/session";
import { assertDepartureOpsScope } from "@/lib/auth/scope-guard";
import { generateCode } from "@/lib/code-generator";
import { lockDeparture } from "@/lib/operations/budget";
import { round2 } from "@/lib/validation";

type Tx = Prisma.TransactionClient;

/** Locks a departure the user may change. Refuses one whose books are closed. */
export async function lockOpenDeparture(
  tx: Tx,
  auth: AuthorizedApiContext,
  id: string
): Promise<Departure> {
  const departure = await lockDeparture(tx, id);
  if (!departure || departure.deletedAt) throw new ApiError(404, "Không tìm thấy chuyến khởi hành.");
  if (assertDepartureOpsScope(auth, departure.opsStaffId)) {
    throw new ApiError(403, "Từ chối truy cập (403): Chuyến này không thuộc phạm vi bạn phụ trách.");
  }
  if (departure.isLocked) throw new ApiError(409, "Chuyến tour đã khóa sổ quyết toán.");
  return departure;
}

export interface ActualCost {
  category: ExpenseCategory;
  supplierId: string | null;
  currencyCode: string;
  originalAmount: number;
  exchangeRate: number;
  incurredDate: Date;
  paidByGuide: boolean;
  notes: string | null;
  serviceOrderId?: string | null;
  assignmentId?: string | null;
  plannedExpenseId?: string | null;
  /** Guide the cost is about, such as their own fee. */
  guideId?: string | null;
}

/**
 * Writes a real cost. Paid by the guide it is settled with the guide's advance; paid by the
 * company it becomes a debt to the supplier. The caller must hold the departure lock.
 */
export async function recordActualCost(tx: Tx, departure: Departure, cost: ActualCost) {
  const vndAmount = round2(cost.originalAmount * cost.exchangeRate);
  let guideId = cost.guideId ?? null;
  if (cost.paidByGuide && !guideId) {
    const assignment = await tx.guideAssignment.findFirst({
      where: { departureId: departure.id, status: { notIn: ["CANCELLED", "REPLACED"] } },
      orderBy: [{ role: "asc" }, { createdAt: "asc" }],
    });
    if (!assignment) throw new ApiError(409, "Chuyến chưa phân công HDV, không thể ghi HDV thanh toán.");
    guideId = assignment.guideId;
  }
  const expense = await tx.expense.create({
    data: {
      ...cost,
      guideId,
      voucherNo: generateCode("PC"),
      departureId: departure.id,
      expenseStage: "ACTUAL",
      vndAmount,
      paymentStatus: cost.paidByGuide ? "PAID" : "UNPAID",
    },
  });
  if (cost.supplierId && !cost.paidByGuide && cost.originalAmount > 0) {
    await tx.supplierPayable.create({
      data: {
        expenseId: expense.id,
        supplierId: cost.supplierId,
        departureId: departure.id,
        currencyCode: cost.currencyCode,
        totalPayableOriginal: cost.originalAmount,
        paidOriginal: 0,
        outstandingOriginal: cost.originalAmount,
        outstandingVnd: vndAmount,
        dueDate: departure.returnDate,
        status: "OPEN",
      },
    });
  }
  return expense;
}
