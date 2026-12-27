import { NextResponse } from "next/server";
import { BusinessLine } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";

export async function GET(request: Request) {
  const auth = await requireApiPermission("finance", "view");
  if (auth.error) return auth.error;

  try {
    const { searchParams } = new URL(request.url);
    const bl = searchParams.get("businessLine");
    const blFilter =
      bl === "DOMESTIC" || bl === "INBOUND" ? (bl as BusinessLine) : undefined;

    const [
      bookings,
      payments,
      expenses,
      receivables,
      payables,
      departures,
      suppliers,
    ] = await Promise.all([
      prisma.booking.findMany({
        where: {
          deletedAt: null,
          status: { notIn: ["CANCELLED", "REFUNDED"] },
          ...(blFilter ? { businessLine: blFilter } : {}),
        },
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
      prisma.payment.findMany({
        where: {
          status: { not: "VOIDED" },
          ...(blFilter ? { booking: { businessLine: blFilter } } : {}),
        },
        include: {
          booking: { select: { code: true } },
          customer: { select: { fullName: true } },
          travelAgent: { select: { companyName: true } },
        },
        orderBy: { paymentDate: "desc" },
        take: 150,
      }),
      prisma.expense.findMany({
        where: blFilter ? { departure: { businessLine: blFilter } } : {},
        include: {
          departure: { select: { code: true, isLocked: true } },
          supplier: { select: { name: true } },
          guide: { select: { fullName: true } },
        },
        orderBy: { incurredDate: "desc" },
        take: 150,
      }),
      prisma.customerReceivable.findMany({
        include: {
          booking: { select: { code: true } },
          customer: { select: { fullName: true } },
          travelAgent: { select: { companyName: true } },
        },
        orderBy: { dueDate: "asc" },
        take: 100,
      }),
      prisma.supplierPayable.findMany({
        include: {
          supplier: { select: { name: true } },
          departure: { select: { code: true } },
        },
        orderBy: { dueDate: "asc" },
        take: 100,
      }),
      prisma.departure.findMany({
        where: { deletedAt: null, ...(blFilter ? { businessLine: blFilter } : {}) },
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
    const plannedCostVnd = expenses
      .filter((e) => e.expenseStage === "PLANNED")
      .reduce((s, e) => s + Number(e.vndAmount), 0);
    const actualCostVnd = expenses
      .filter((e) => e.expenseStage === "ACTUAL")
      .reduce((s, e) => s + Number(e.vndAmount), 0);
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
      summary: {
        totalRevenueVnd,
        totalCollectedVnd,
        plannedCostVnd,
        actualCostVnd,
        estimatedProfitVnd: totalRevenueVnd - plannedCostVnd,
        actualProfitVnd: totalRevenueVnd - actualCostVnd,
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
