import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { requireFinanceApprover } from "@/lib/finance/access";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { loadSettlement } from "@/lib/departures/dossier";
import { buildSettlement } from "@/lib/departures/settlement";
import { lockDepartureAndBookings, moveDepartureBookings } from "@/lib/booking/service";
import { parseBody, todayInVietnam } from "@/lib/validation";
import { recordAuditLog } from "@/lib/audit";

const settleSchema = z.object({
  departureId: z.string().uuid("Thiếu departureId."),
  /** Set after the user has read the warnings returned by a first attempt. */
  acknowledgeWarnings: z.boolean().default(false),
});

/** Closes the books of a finished departure. */
export async function POST(request: Request) {
  const auth = await requireApiPermission("finance", "approve");
  if (auth.error) return auth.error;

  try {
    requireFinanceApprover(auth);
    const d = parseBody(settleSchema, await request.json());

    const { departure, warnings } = await prisma.$transaction(async (tx) => {
      const dep = await lockDepartureAndBookings(tx, d.departureId);
      if (dep.isLocked || dep.status === "SETTLED") {
        throw new ApiError(409, "Chuyến tour này đã được chốt khóa sổ quyết toán trước đó.");
      }
      if (dep.status !== "COMPLETED") {
        throw new ApiError(
          409,
          `Chỉ quyết toán chuyến đã hoàn thành. Chuyến ${dep.code} đang ở trạng thái ${dep.status}.`
        );
      }
      if (dep.returnDate > todayInVietnam()) {
        throw new ApiError(409, "Chuyến tour chưa đến ngày kết thúc, chưa thể quyết toán.");
      }
      const openAdvances = await tx.tourAdvance.count({
        where: { departureId: dep.id, status: { not: "SETTLED" } },
      });
      if (openAdvances > 0) {
        throw new ApiError(409, `Còn ${openAdvances} phiếu tạm ứng HDV chưa hoàn ứng.`);
      }

      const [debt, actual, openOrders, withoutInvoice, returned, settlementInput] = await Promise.all([
        tx.customerReceivable.aggregate({
          where: {
            booking: {
              departureId: dep.id,
              deletedAt: null,
              status: { notIn: ["CANCELLED", "REFUNDED"] },
            },
          },
          _sum: { outstandingVnd: true },
        }),
        tx.expense.count({ where: { departureId: dep.id, expenseStage: "ACTUAL" } }),
        tx.serviceOrder.count({
          where: { departureId: dep.id, status: { in: ["DRAFT", "REQUESTED"] } },
        }),
        tx.serviceOrder.count({
          where: {
            departureId: dep.id,
            status: { not: "CANCELLED" },
            payer: "COMPANY",
            expenses: { some: { expenseStage: "ACTUAL", vndAmount: { gt: 0 } } },
            invoices: { none: {} },
          },
        }),
        tx.tourAdvance.aggregate({
          where: { departureId: dep.id },
          _sum: { returnedAmountVnd: true },
        }),
        loadSettlement(tx, dep.id),
      ]);
      const settlement = buildSettlement(settlementInput);
      const warnings: string[] = [];
      const debtVnd = Number(debt._sum.outstandingVnd ?? 0);
      if (debtVnd > 0) warnings.push(`Khách còn nợ ${debtVnd.toLocaleString("vi-VN")} ₫.`);
      if (actual === 0) warnings.push("Chưa nhập chi phí thực tế nào, lợi nhuận sẽ bằng toàn bộ doanh thu.");
      if (openOrders > 0) warnings.push(`Còn ${openOrders} đơn dịch vụ chưa được xác nhận.`);
      if (actual > 0 && settlement.missingActual > 0) {
        warnings.push(`Còn ${settlement.missingActual} khoản dự toán chưa nhập thực chi.`);
      }
      if (withoutInvoice > 0) {
        warnings.push(`Còn ${withoutInvoice} dịch vụ công ty thanh toán chưa có hóa đơn đầu vào.`);
      }
      const guideOpen = settlement.guide.balanceVnd - Number(returned._sum.returnedAmountVnd ?? 0);
      if (Math.abs(guideOpen) >= 1) {
        warnings.push(
          guideOpen > 0
            ? `HDV còn phải nộp lại ${guideOpen.toLocaleString("vi-VN")} ₫.`
            : `Công ty còn phải trả HDV ${(-guideOpen).toLocaleString("vi-VN")} ₫.`
        );
      }
      if (warnings.length > 0 && !d.acknowledgeWarnings) {
        throw new ApiError(409, `Cần xác nhận trước khi khóa sổ: ${warnings.join(" ")}`, { warnings });
      }

      await moveDepartureBookings(
        tx,
        dep.id,
        ["CONFIRMED", "PARTIALLY_PAID", "FULLY_PAID", "OPERATING"],
        "COMPLETED",
        auth.session.userId,
        `Chốt sổ quyết toán chuyến ${dep.code}`
      );
      const departure = await tx.departure.update({
        where: { id: dep.id },
        data: { status: "SETTLED", isLocked: true, lockedAt: new Date() },
      });
      return { departure, warnings };
    });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Departure",
      entityId: departure.id,
      action: "SETTLE_AND_LOCK",
      newValues: {
        code: departure.code,
        status: "SETTLED",
        isLocked: true,
        acknowledgedWarnings: warnings,
      },
    });
    return NextResponse.json({ departure });
  } catch (error) {
    return toErrorResponse(
      "[POST /api/finance/settlement]",
      error,
      "Không thể chốt sổ quyết toán tour."
    );
  }
}
