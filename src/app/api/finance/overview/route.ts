import { NextResponse } from "next/server";
import { BusinessLine, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { canViewCostAndProfit } from "@/lib/auth/rbac";
import { bookingScope, departureScope, NO_ID } from "@/lib/auth/scope-where";
import { todayInVietnam } from "@/lib/validation";

function parseDateParam(raw: string | null): Date | null | "INVALID" {
  if (!raw) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return "INVALID";
  const d = new Date(`${raw}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? "INVALID" : d;
}

/**
 * GET /api/finance/overview — Resolves BUG-05 & BUG-20:
 * - Supports validated from/to date filters
 * - Excludes CANCELLED & REFUNDED bookings from settlements
 * - Applies businessLine & DataScope to SupplierPayable
 * - Computes Gross Cash-in, Bank Fees, Paid Refunds, and Net Cash-in via SQL aggregate
 */
export async function GET(request: Request) {
  const auth = await requireApiPermission("finance", "view");
  if (auth.error) return auth.error;

  try {
    const { searchParams } = new URL(request.url);
    const bl = searchParams.get("businessLine");
    const blFilter =
      bl === "DOMESTIC" || bl === "INBOUND" ? (bl as BusinessLine) : undefined;

    const fromDate = parseDateParam(searchParams.get("from"));
    const toDate = parseDateParam(searchParams.get("to"));
    if (fromDate === "INVALID" || toDate === "INVALID") {
      return NextResponse.json(
        { error: "Định dạng ngày không hợp lệ (yêu cầu YYYY-MM-DD)." },
        { status: 400 }
      );
    }

    const dateRange: Prisma.DateTimeFilter | undefined =
      fromDate || toDate
        ? {
            ...(fromDate ? { gte: fromDate } : {}),
            ...(toDate ? { lte: new Date(toDate.getTime() + 86399999) } : {}),
          }
        : undefined;

    const showProfit = canViewCostAndProfit(auth.session.role);
    const isGuide = auth.session.role === "GUIDE";
    const isCashier = ["SUPER_ADMIN", "ACCOUNTANT"].includes(auth.session.role);
    const line = blFilter ? { businessLine: blFilter } : {};

    const bookingScopeWhere: Prisma.BookingWhereInput = {
      AND: [
        { deletedAt: null, status: { notIn: ["CANCELLED", "REFUNDED"] }, ...line },
        dateRange ? { departureDate: dateRange } : {},
        bookingScope(auth),
      ],
    };
    const departureScopeWhere: Prisma.DepartureWhereInput = {
      AND: [
        { deletedAt: null, ...line },
        dateRange ? { departureDate: dateRange } : {},
        departureScope(auth),
      ],
    };
    // Money already received on a booking counts even after the booking is cancelled.
    const moneyBookingWhere: Prisma.BookingWhereInput = {
      AND: [{ deletedAt: null, ...line }, bookingScope(auth)],
    };
    const paymentWhere: Prisma.PaymentWhereInput = {
      status: { not: "VOIDED" },
      ...(dateRange ? { paymentDate: dateRange } : {}),
      booking: moneyBookingWhere,
    };
    const paidRefundWhere: Prisma.RefundWhereInput = {
      status: "PAID",
      ...(dateRange ? { refundedAt: dateRange } : {}),
      booking: moneyBookingWhere,
    };
    const payableWhere: Prisma.SupplierPayableWhereInput = {
      status: { in: ["OPEN", "PARTIAL", "OVERDUE"] },
      departure: departureScopeWhere,
    };
    const today = todayInVietnam();

    const [
      bookings,
      payments,
      expenses,
      receivables,
      payables,
      departures,
      suppliers,
      refunds,
      advances,
      exchangeRates,
      guideAssignments,
      expenseDepartures,
    ] = await Promise.all([
      isGuide
        ? Promise.resolve([])
        : prisma.booking.findMany({
            where: bookingScopeWhere,
            select: {
              id: true,
              code: true,
              currencyCode: true,
              exchangeRate: true,
              totalAmountOriginal: true,
              totalAmountVnd: true,
              paidAmountOriginal: true,
              balanceDueOriginal: true,
              status: true,
              tour: { select: { name: true } },
            },
            orderBy: { createdAt: "desc" },
            take: 150,
          }),
      isGuide
        ? Promise.resolve([])
        : prisma.payment.findMany({
            // Voided receipts stay visible in the list, but not in the totals.
            where: { ...paymentWhere, status: undefined },
            include: {
              booking: { select: { code: true } },
              customer: { select: { fullName: true } },
              travelAgent: { select: { companyName: true } },
            },
            orderBy: { paymentDate: "desc" },
            take: 150,
          }),
      !showProfit && auth.session.role !== "OPS_STAFF" && !isGuide
        ? Promise.resolve([])
        : prisma.expense.findMany({
            where: {
              departure: departureScopeWhere,
              ...(isGuide
                ? { guideId: auth.session.guideId ?? NO_ID }
                : {}),
            },
            include: {
              departure: { select: { code: true, isLocked: true } },
              supplier: { select: { name: true } },
              guide: { select: { fullName: true } },
            },
            orderBy: { incurredDate: "desc" },
            take: 150,
          }),
      isGuide
        ? Promise.resolve([])
        : prisma.customerReceivable.findMany({
            where: { booking: bookingScopeWhere },
            include: {
              booking: { select: { code: true } },
              customer: { select: { fullName: true } },
              travelAgent: { select: { companyName: true } },
            },
            orderBy: { dueDate: "asc" },
            take: 100,
          }),
      !showProfit
        ? Promise.resolve([])
        : prisma.supplierPayable.findMany({
            where: payableWhere,
            include: {
              supplier: { select: { name: true } },
              departure: { select: { code: true } },
            },
            orderBy: { dueDate: "asc" },
            take: 100,
          }),
      !showProfit
        ? Promise.resolve([])
        : prisma.departure.findMany({
            where: departureScopeWhere,
            include: {
              tour: { select: { name: true } },
              // BUG-05A: Exclude CANCELLED and REFUNDED bookings from settlement revenue
              bookings: {
                where: {
                  deletedAt: null,
                  status: { notIn: ["CANCELLED", "REFUNDED"] },
                },
                select: { totalAmountVnd: true },
              },
              expenses: { select: { expenseStage: true, vndAmount: true } },
              incomes: { select: { vndAmount: true } },
            },
            orderBy: { departureDate: "desc" },
            take: 100,
          }),
      prisma.supplier.findMany({
        where: { deletedAt: null },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }),
      isGuide
        ? Promise.resolve([])
        : prisma.refund.findMany({
            where: { booking: moneyBookingWhere },
            include: {
              booking: {
                select: { id: true, code: true, paidAmountOriginal: true, status: true },
              },
            },
            orderBy: { createdAt: "desc" },
            take: 100,
          }),
      showProfit || isGuide
        ? prisma.tourAdvance.findMany({
            where: {
              departure: departureScopeWhere,
              ...(isGuide ? { guideId: auth.session.guideId ?? NO_ID } : {}),
            },
            include: {
              guide: { select: { fullName: true } },
              departure: { select: { code: true, isLocked: true } },
            },
            orderBy: { issuedAt: "desc" },
            take: 100,
          })
        : Promise.resolve([]),
      prisma.exchangeRate.findMany({
        distinct: ["fromCurrency"],
        orderBy: [{ fromCurrency: "asc" }, { effectiveFrom: "desc" }],
      }),
      isCashier
        ? prisma.guideAssignment.findMany({
            where: {
              status: { notIn: ["CANCELLED", "REPLACED"] },
              departure: { AND: [departureScopeWhere, { isLocked: false }] },
            },
            select: {
              departureId: true,
              guide: { select: { id: true, fullName: true } },
              departure: { select: { code: true } },
            },
          })
        : Promise.resolve([]),
      auth.permissionMap["finance:create"]
        ? prisma.departure.findMany({
            where: {
              AND: [departureScopeWhere, { isLocked: false, status: { not: "CANCELLED" } }],
            },
            select: { id: true, code: true, tour: { select: { name: true } } },
            orderBy: { departureDate: "desc" },
            take: 200,
          })
        : Promise.resolve([]),
    ]);

    // Accurate SQL aggregates across ALL scoped records
    const [revAgg, payAgg, refundAgg, plannedAgg, actualAgg, arAgg, apAgg, incomeAgg] =
      await Promise.all([
        isGuide
          ? Promise.resolve({ _sum: { totalAmountVnd: null } })
          : prisma.booking.aggregate({
              where: bookingScopeWhere,
              _sum: { totalAmountVnd: true },
            }),
        isGuide
          ? Promise.resolve({ _sum: { vndAmount: null, bankFeeVnd: null } })
          : prisma.payment.aggregate({
              where: paymentWhere,
              _sum: { vndAmount: true, bankFeeVnd: true },
            }),
        isGuide
          ? Promise.resolve({ _sum: { vndAmount: null } })
          : prisma.refund.aggregate({
              where: paidRefundWhere,
              _sum: { vndAmount: true },
            }),
        !showProfit
          ? Promise.resolve({ _sum: { vndAmount: null } })
          : prisma.expense.aggregate({
              where: { expenseStage: "PLANNED", departure: departureScopeWhere },
              _sum: { vndAmount: true },
            }),
        !showProfit
          ? Promise.resolve({ _sum: { vndAmount: null } })
          : prisma.expense.aggregate({
              where: { expenseStage: "ACTUAL", departure: departureScopeWhere },
              _sum: { vndAmount: true },
            }),
        isGuide
          ? Promise.resolve({ _sum: { outstandingVnd: null } })
          : prisma.customerReceivable.aggregate({
              where: {
                booking: bookingScopeWhere,
                status: { in: ["OPEN", "PARTIAL", "OVERDUE"] },
              },
              _sum: { outstandingVnd: true },
            }),
        !showProfit
          ? Promise.resolve({ _sum: { outstandingVnd: null } })
          : prisma.supplierPayable.aggregate({
              where: payableWhere,
              _sum: { outstandingVnd: true },
            }),
        !showProfit
          ? Promise.resolve({ _sum: { vndAmount: null } })
          : prisma.groupIncome.aggregate({
              where: { departure: departureScopeWhere },
              _sum: { vndAmount: true },
            }),
      ]);

    // Without permission to see costs the figures are left out, not shown as zero.
    const totalRevenueVnd = Number(revAgg._sum.totalAmountVnd ?? 0);
    const totalCollectedVnd = Number(payAgg._sum.vndAmount ?? 0);
    const totalBankFeeVnd = Number(payAgg._sum.bankFeeVnd ?? 0);
    const totalRefundedVnd = Number(refundAgg._sum.vndAmount ?? 0);
    // BUG-05D & BUG-20: Net Cash-in = Gross Collected - Bank Fees - Paid Refunds
    const netCashInVnd = Number(
      (totalCollectedVnd - totalBankFeeVnd - totalRefundedVnd).toFixed(2)
    );
    const plannedCostVnd = Number(plannedAgg._sum.vndAmount ?? 0);
    const actualCostVnd = Number(actualAgg._sum.vndAmount ?? 0);
    // Tips, head fees and the like: they belong to the group, not to one booking.
    const otherIncomeVnd = Number(incomeAgg._sum.vndAmount ?? 0);
    const totalArVnd = Number(arAgg._sum.outstandingVnd ?? 0);
    const totalApVnd = Number(apAgg._sum.outstandingVnd ?? 0);

    const isOverdue = (r: { dueDate: Date | null; status: string }) =>
      r.status !== "PAID" && r.dueDate !== null && r.dueDate < today;

    const settlements = departures.map((d) => {
      const rev =
        d.bookings.reduce((s, b) => s + Number(b.totalAmountVnd), 0) +
        d.incomes.reduce((s, i) => s + Number(i.vndAmount), 0);
      const planned = d.expenses
        .filter((e) => e.expenseStage === "PLANNED")
        .reduce((s, e) => s + Number(e.vndAmount), 0);
      const actual = d.expenses
        .filter((e) => e.expenseStage === "ACTUAL")
        .reduce((s, e) => s + Number(e.vndAmount), 0);
      return {
        id: d.id,
        code: d.code,
        tourName: d.tour.name,
        departureDate: d.departureDate,
        status: d.status,
        isLocked: d.isLocked,
        revenueVnd: rev,
        plannedCostVnd: planned,
        actualCostVnd: actual,
        varianceVnd: actual - planned,
        actualProfitVnd: rev - actual,
      };
    });

    return NextResponse.json({
      appliedScope: auth.scope,
      canViewProfit: showProfit,
      summary: {
        totalRevenueVnd,
        otherIncomeVnd: showProfit ? otherIncomeVnd : null,
        totalCollectedVnd,
        totalBankFeeVnd,
        totalRefundedVnd,
        netCashInVnd,
        plannedCostVnd: showProfit ? plannedCostVnd : null,
        actualCostVnd: showProfit ? actualCostVnd : null,
        estimatedProfitVnd: showProfit ? totalRevenueVnd + otherIncomeVnd - plannedCostVnd : null,
        actualProfitVnd: showProfit ? totalRevenueVnd + otherIncomeVnd - actualCostVnd : null,
        totalArVnd,
        totalApVnd: showProfit ? totalApVnd : null,
      },
      bookings,
      payments,
      expenses,
      receivables: receivables.map((r) => ({ ...r, isOverdue: isOverdue(r) })),
      payables: payables.map((r) => ({ ...r, isOverdue: isOverdue(r) })),
      settlements,
      suppliers,
      refunds,
      advances,
      exchangeRates,
      guideAssignments,
      expenseDepartures,
      actions: {
        isCashier: isCashier && Boolean(auth.permissionMap["finance:create"]),
        canEdit: Boolean(auth.permissionMap["finance:edit"]),
        canCreateExpense: Boolean(auth.permissionMap["finance:create"]),
        canSettle:
          Boolean(auth.permissionMap["finance:approve"]) &&
          ["SUPER_ADMIN", "DIRECTOR", "ACCOUNTANT"].includes(auth.session.role),
        canUnlock:
          Boolean(auth.permissionMap["finance:approve"]) &&
          ["SUPER_ADMIN", "DIRECTOR"].includes(auth.session.role),
      },
    });
  } catch (error) {
    console.error("[GET /api/finance/overview]", error);
    return NextResponse.json(
      { error: "Không thể tải dữ liệu tài chính." },
      { status: 500 }
    );
  }
}
