import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { assertDepartureOpsScope } from "@/lib/auth/scope-guard";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { lockDeparture } from "@/lib/operations/budget";
import { recordAuditLog } from "@/lib/audit";

/** Removes a cost entered by mistake, as long as nothing was paid and the books are open. */
export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiPermission("finance", "edit");
  if (auth.error) return auth.error;

  try {
    const { id } = await context.params;
    const result = await prisma.$transaction(async (tx) => {
      const found = await tx.expense.findUnique({ where: { id }, select: { departureId: true } });
      if (!found) throw new ApiError(404, "Không tìm thấy phiếu chi phí.");
      const departure = await lockDeparture(tx, found.departureId);
      const scopeError = assertDepartureOpsScope(auth, departure?.opsStaffId);
      if (scopeError) return { response: scopeError };
      if (departure?.isLocked) {
        throw new ApiError(409, "Chuyến tour đã khóa sổ quyết toán, không thể xóa chi phí.");
      }
      const expense = await tx.expense.findUnique({ where: { id } });
      if (!expense) throw new ApiError(404, "Không tìm thấy phiếu chi phí.");
      const fromAssignment = expense.serviceOrderId || expense.assignmentId;
      if (expense.expenseStage === "PLANNED" && fromAssignment) {
        throw new ApiError(
          409,
          "Chi phí này sinh ra từ đơn dịch vụ hoặc phân công. Hãy hủy đơn hoặc phân công tương ứng."
        );
      }
      // Payments lock the payable first, so a payment in progress finishes before this check.
      await tx.$executeRaw`SELECT id FROM supplier_payables WHERE expense_id = ${id}::uuid FOR UPDATE`;
      const paid = await tx.supplierPayment.count({ where: { payable: { expenseId: id } } });
      if (paid > 0 || (expense.paymentStatus !== "UNPAID" && !expense.paidByGuide)) {
        throw new ApiError(409, "Chi phí này đã có thanh toán cho nhà cung cấp, không thể xóa.");
      }
      if (expense.paidByGuide) {
        const settled = await tx.tourAdvance.count({
          where: {
            departureId: expense.departureId,
            status: "SETTLED",
            ...(expense.guideId ? { guideId: expense.guideId } : {}),
          },
        });
        if (settled > 0) {
          throw new ApiError(409, "HDV đã hoàn ứng theo chi phí này, không thể xóa.");
        }
      }
      await tx.supplierPayable.deleteMany({ where: { expenseId: id } });
      await tx.expense.delete({ where: { id } });
      return { expense };
    });
    if (result.response) return result.response;

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Expense",
      entityId: id,
      action: "DELETE",
      oldValues: {
        voucherNo: result.expense.voucherNo,
        stage: result.expense.expenseStage,
        vndAmount: Number(result.expense.vndAmount),
      },
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    return toErrorResponse("[DELETE /api/finance/expenses/:id]", error, "Không thể xóa chi phí.");
  }
}
