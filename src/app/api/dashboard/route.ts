import { NextResponse } from "next/server";
import { BusinessLine, Prisma } from "@prisma/client";
import { prisma, isDatabaseConfigured } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { canViewCostAndProfit } from "@/lib/auth/rbac";
import { bookingScope, departureScope, NO_ID, quotationScope } from "@/lib/auth/scope-where";
import { dateOnlySchema, toDate, todayInVietnam } from "@/lib/validation";

export async function GET(request: Request) {
  const auth = await requireApiPermission("dashboard", "view");
  if (auth.error) return auth.error;

  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { error: "Chưa cấu hình DATABASE_URL cho PostgreSQL." },
      { status: 503 }
    );
  }

  try {
    const { searchParams } = new URL(request.url);
    const blParam = searchParams.get("businessLine") || "ALL";
    const fromParam = searchParams.get("from");
    const toParam = searchParams.get("to");

    const businessLineFilter =
      blParam === "DOMESTIC" || blParam === "INBOUND"
        ? (blParam as BusinessLine)
        : undefined;

    for (const value of [fromParam, toParam]) {
      if (value && !dateOnlySchema.safeParse(value).success) {
        return NextResponse.json({ error: "Ngày lọc không hợp lệ." }, { status: 400 });
      }
    }
    const dateRange =
      fromParam || toParam
        ? {
            departureDate: {
              ...(fromParam ? { gte: toDate(fromParam.slice(0, 10)) } : {}),
              ...(toParam ? { lte: toDate(toParam.slice(0, 10)) } : {}),
            },
          }
        : {};
    const line = businessLineFilter ? { businessLine: businessLineFilter } : {};

    const bookingWhere: Prisma.BookingWhereInput = {
      AND: [
        { deletedAt: null, status: { notIn: ["CANCELLED", "REFUNDED"] }, ...line, ...dateRange },
        bookingScope(auth),
      ],
    };
    /** Alerts look at the coming days, so they ignore the chosen period. */
    const departureWhere: Prisma.DepartureWhereInput = {
      AND: [{ deletedAt: null, ...line }, departureScope(auth)],
    };
    const costWhere: Prisma.DepartureWhereInput = { AND: [departureWhere, dateRange] };
    const quotationWhere: Prisma.QuotationWhereInput = {
      AND: [{ deletedAt: null, ...line }, quotationScope(auth)],
    };

    const showProfit = canViewCostAndProfit(auth.session.role);
    const now = new Date();
    const today = todayInVietnam(now);
    const in14Days = new Date(today.getTime() + 14 * 86_400_000);
    const in3Days = new Date(today.getTime() + 3 * 86_400_000);
    const upcoming: Prisma.DepartureWhereInput = {
      status: { in: ["PLANNED", "CONFIRMED"] },
      departureDate: { gte: today, lte: in14Days },
    };
    const openDebt: Prisma.EnumReceivableStatusFilter = { in: ["OPEN", "PARTIAL", "OVERDUE"] };

    const [
      bookingAgg,
      domesticRevAgg,
      inboundRevAgg,
      plannedExpenseAgg,
      actualExpenseAgg,
      operatingTours,
      upcomingTours,
      arAgg,
      apAgg,
      upcomingDeparturesWithoutGuide,
      upcomingDeparturesWithoutVehicle,
      unconfirmedServiceOrders,
      unpaidBookings,
      expiringQuotations,
      overdueReceivables,
      overdueTasks,
      incomeAgg,
    ] = await Promise.all([
      prisma.booking.aggregate({
        where: bookingWhere,
        _sum: { totalAmountVnd: true, totalPax: true },
        _count: { id: true },
      }),
      prisma.booking.aggregate({
        where: { AND: [bookingWhere, { businessLine: "DOMESTIC" }] },
        _sum: { totalAmountVnd: true },
      }),
      prisma.booking.aggregate({
        where: { AND: [bookingWhere, { businessLine: "INBOUND" }] },
        _sum: { totalAmountVnd: true },
      }),
      prisma.expense.aggregate({
        where: {
          expenseStage: "PLANNED",
          departure: costWhere,
        },
        _sum: { vndAmount: true },
      }),
      prisma.expense.aggregate({
        where: {
          expenseStage: "ACTUAL",
          departure: costWhere,
        },
        _sum: { vndAmount: true },
      }),
      prisma.departure.count({
        where: { AND: [departureWhere, { status: "OPERATING" }] },
      }),
      prisma.departure.count({
        where: { AND: [departureWhere, upcoming] },
      }),
      prisma.customerReceivable.aggregate({
        where: { status: openDebt, booking: bookingWhere },
        _sum: { outstandingVnd: true },
      }),
      prisma.supplierPayable.aggregate({
        where: { status: openDebt, departure: costWhere },
        _sum: { outstandingVnd: true },
      }),
      prisma.departure.count({
        where: {
          AND: [departureWhere, upcoming],
          guideAssignments: { none: { status: { notIn: ["CANCELLED", "REPLACED"] } } },
        },
      }),
      prisma.departure.count({
        where: {
          AND: [departureWhere, upcoming],
          vehicleAssignments: { none: { status: { notIn: ["CANCELLED", "REPLACED"] } } },
          // A vehicle hired from a supplier is a service order, not a vehicle of the fleet.
          serviceOrders: {
            none: { serviceCategory: "TRANSPORT", status: { not: "CANCELLED" } },
          },
        },
      }),
      prisma.serviceOrder.count({
        where: {
          status: { in: ["DRAFT", "REQUESTED"] },
          departure: departureWhere,
        },
      }),
      prisma.booking.count({
        where: {
          AND: [bookingWhere],
          status: { in: ["CONFIRMED", "PARTIALLY_PAID"] },
          balanceDueOriginal: { gt: 0 },
        },
      }),
      prisma.quotation.count({
        where: {
          AND: [quotationWhere],
          status: { in: ["SENT", "APPROVED"] },
          validUntil: { gte: today, lte: in3Days },
        },
      }),
      prisma.customerReceivable.count({
        where: { status: openDebt, dueDate: { lt: today }, booking: bookingWhere },
      }),
      prisma.operationTask.count({
        where: {
          status: { in: ["TODO", "IN_PROGRESS", "BLOCKED"] },
          dueDate: { lt: today },
          ...(auth.scope === "ALL"
            ? {}
            : {
                OR: [
                  { departure: departureWhere },
                  {
                    assignedToId: {
                      in:
                        auth.scope === "DEPARTMENT"
                          ? auth.departmentEmployeeIds
                          : [auth.session.employeeId ?? NO_ID],
                    },
                  },
                ],
              }),
        },
      }),
      prisma.groupIncome.aggregate({
        where: { departure: costWhere },
        _sum: { vndAmount: true },
      }),
    ]);

    const totalRevenue = Number(bookingAgg._sum.totalAmountVnd ?? 0);
    const domesticRevenue = Number(domesticRevAgg._sum.totalAmountVnd ?? 0);
    const inboundRevenue = Number(inboundRevAgg._sum.totalAmountVnd ?? 0);
    const plannedCost = Number(plannedExpenseAgg._sum.vndAmount ?? 0);
    const actualCost = Number(actualExpenseAgg._sum.vndAmount ?? 0);

    /** Tips, head fees and other money of the groups besides the tour price. */
    const otherIncome = Number(incomeAgg._sum.vndAmount ?? 0);

    const alerts = [
      {
        id: "missing-guide",
        label: "Tour sắp khởi hành (14 ngày tới) chưa có hướng dẫn viên",
        count: upcomingDeparturesWithoutGuide,
        severity: upcomingDeparturesWithoutGuide > 0 ? "CRITICAL" : "OK",
        href: "/operations",
      },
      {
        id: "missing-vehicle",
        label: "Tour sắp khởi hành (14 ngày tới) chưa có phương tiện",
        count: upcomingDeparturesWithoutVehicle,
        severity: upcomingDeparturesWithoutVehicle > 0 ? "CRITICAL" : "OK",
        href: "/operations",
      },
      {
        id: "unconfirmed-services",
        label: "Đơn đặt dịch vụ nhà cung cấp chưa được xác nhận",
        count: unconfirmedServiceOrders,
        severity: unconfirmedServiceOrders > 0 ? "WARNING" : "OK",
        href: "/suppliers",
      },
      {
        id: "unpaid-bookings",
        label: "Booking đã xác nhận nhưng chưa thanh toán đủ",
        count: unpaidBookings,
        severity: unpaidBookings > 0 ? "WARNING" : "OK",
        href: "/bookings",
      },
      {
        id: "expiring-quotations",
        label: "Báo giá sắp hết hạn trong 3 ngày tới",
        count: expiringQuotations,
        severity: expiringQuotations > 0 ? "WARNING" : "OK",
        href: "/quotations",
      },
      {
        id: "overdue-receivables",
        label: "Công nợ khách hàng / đại lý quá hạn thanh toán",
        count: overdueReceivables,
        severity: overdueReceivables > 0 ? "CRITICAL" : "OK",
        href: "/finance",
      },
      {
        id: "overdue-tasks",
        label: "Công việc điều hành quá hạn hoàn thành",
        count: overdueTasks,
        severity: overdueTasks > 0 ? "WARNING" : "OK",
        href: "/hr",
      },
    ];

    return NextResponse.json({
      kpis: {
        totalRevenue,
        domesticRevenue,
        inboundRevenue,
        plannedCost: showProfit ? plannedCost : null,
        actualCost: showProfit ? actualCost : null,
        estimatedProfit: showProfit ? totalRevenue + otherIncome - plannedCost : null,
        actualProfit: showProfit ? totalRevenue + otherIncome - actualCost : null,
        totalBookings: bookingAgg._count.id,
        totalPax: bookingAgg._sum.totalPax ?? 0,
        operatingTours,
        upcomingTours,
        customerReceivables: Number(arAgg._sum.outstandingVnd ?? 0),
        supplierPayables: showProfit ? Number(apAgg._sum.outstandingVnd ?? 0) : null,
      },
      revenueByBusinessLine: [
        { name: "Nội địa (Domestic)", revenue: domesticRevenue },
        { name: "Quốc tế (Inbound)", revenue: inboundRevenue },
      ],
      alerts,
      generatedAt: now.toISOString(),
    });
  } catch (error) {
    console.error("[GET /api/dashboard]", error);
    return NextResponse.json(
      {
        error:
          "Không thể tải số liệu tổng quan. Vui lòng thử lại.",
      },
      { status: 500 }
    );
  }
}
