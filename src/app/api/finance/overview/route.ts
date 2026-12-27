import { NextResponse } from "next/server";
import { BusinessLine, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { canViewCostAndProfit } from "@/lib/auth/rbac";

export async function GET(request: Request) {
  const auth = await requireApiPermission("finance", "view");
  if (auth.error) return auth.error;

  try {
    const { searchParams } = new URL(request.url);
    const bl = searchParams.get("businessLine");
    const blFilter =
      bl === "DOMESTIC" || bl === "INBOUND" ? (bl as BusinessLine) : undefined;

    const showProfit = canViewCostAndProfit(auth.session.role);
    const isOwn = auth.scope === "OWN" && Boolean(auth.session.employeeId);
    const isDept = auth.scope === "DEPARTMENT" && auth.departmentEmployeeIds.length > 0;
    const isAssigned = auth.scope === "ASSIGNED" && Boolean(auth.session.employeeId);

    const bookingScopeWhere: Prisma.BookingWhereInput = {
      deletedAt: null,
      status: { notIn: ["CANCELLED", "REFUNDED"] },
      ...(blFilter ? { businessLine: blFilter } : {}),
      ...(isOwn ? { salesStaffId: auth.session.employeeId } : {}),
      ...(isDept ? { salesStaffId: { in: auth.departmentEmployeeIds } } : {}),
      ...(isAssigned ? { departure: { opsStaffId: auth.session.employeeId } } : {}),
    };

    const departureScopeWhere: Prisma.DepartureWhereInput = {
      deletedAt: null,
      ...(blFilter ? { businessLine: blFilter } : {}),
      ...(auth.session.role === "GUIDE"
        ? {
            guideAssignments: {
              some: {
                guideId: auth.session.guideId ?? "00000000-0000-0000-0000-000000000000",
              },
            },
          }
        : isAssigned
        ? { opsStaffId: auth.session.employeeId }
        : {}),
    };

    const [
      bookings,
      payments,
      expenses,
      receivables,
      payables,
      departures,
      suppliers,
    ] = await Promise.all([
      auth.session.role === "GUIDE"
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
      auth.session.role === "GUIDE"
        ? Promise.resolve([])
        : prisma.payment.findMany({
            where: {
              status: { not: "VOIDED" },
              booking: bookingScopeWhere,
            },
            include: {
              booking: { select: { code: true } },
              customer: { select: { fullName: true } },
              travelAgent: { select: { companyName: true } },
            },
            orderBy: { paymentDate: "desc" },
            take: 150,
          }),
      !showProfit && auth.session.role !== "OPS_STAFF" && auth.session.role !== "GUIDE"
        ? Promise.resolve([])
        : prisma.expense.findMany({
            where: {
              departure: departureScopeWhere,
              ...(auth.session.role === "GUIDE"
                ? { guideId: auth.session.guideId ?? "00000000-0000-0000-0000-000000000000" }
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
      auth.session.role === "GUIDE"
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
              bookings: { where: { deletedAt: null }, select: { totalAmountVnd: true } },
              expenses: { select: { expenseStage: true, vndAmount: true } },
            },
            orderBy: { departureDate: "desc" },
            take: 100,
          }),
      prisma.supplier.findMany({
        where: { deletedAt: null },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }),
    ]);

    const totalRevenueVnd = bookings.reduce((s, b) => s + Number(b.totalAmountVnd), 0);
    const totalCollectedVnd = payments.reduce((s, p) => s + Number(p.vndAmount), 0);
    const plannedCostVnd = showProfit
      ? expenses
          .filter((e) => e.expenseStage === "PLANNED")
          .reduce((s, e) => s + Number(e.vndAmount), 0)
      : 0;
    const actualCostVnd = showProfit
      ? expenses
          .filter((e) => e.expenseStage === "ACTUAL")
          .reduce((s, e) => s + Number(e.vndAmount), 0)
      : 0;
    const totalArVnd = receivables.reduce((s, r) => s + Number(r.outstandingVnd), 0);
    const totalApVnd = payables.reduce((s, p) => s + Number(p.outstandingVnd), 0);

    const settlements = departures.map((d) => {
      const rev = d.bookings.reduce((s, b) => s + Number(b.totalAmountVnd), 0);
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
        totalCollectedVnd,
        plannedCostVnd,
        actualCostVnd,
        estimatedProfitVnd: showProfit ? totalRevenueVnd - plannedCostVnd : 0,
        actualProfitVnd: showProfit ? totalRevenueVnd - actualCostVnd : 0,
        totalArVnd,
        totalApVnd,
      },
      bookings,
      payments,
      expenses,
      receivables,
      payables,
      settlements,
      suppliers,
    });
  } catch (error) {
    console.error("[GET /api/finance/overview]", error);
    return NextResponse.json(
      { error: "Không thể tải dữ liệu tài chính." },
      { status: 500 }
    );
  }
}
