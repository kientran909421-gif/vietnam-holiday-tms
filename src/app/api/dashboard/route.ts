import { NextResponse } from "next/server";
import { BusinessLine, Prisma } from "@prisma/client";
import { prisma, isDatabaseConfigured } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { canViewCostAndProfit } from "@/lib/auth/rbac";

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

    const dateFilter: Prisma.DateTimeFilter = {};
    if (fromParam) dateFilter.gte = new Date(fromParam);
    if (toParam) dateFilter.lte = new Date(toParam);

    const bookingWhere: Prisma.BookingWhereInput = {
      deletedAt: null,
      status: { notIn: ["CANCELLED", "REFUNDED"] },
      ...(businessLineFilter ? { businessLine: businessLineFilter } : {}),
      ...(fromParam || toParam ? { departureDate: dateFilter } : {}),
      ...(auth.scope === "OWN" && auth.session.employeeId
        ? { salesStaffId: auth.session.employeeId }
        : auth.scope === "DEPARTMENT" && auth.departmentEmployeeIds.length > 0
        ? { salesStaffId: { in: auth.departmentEmployeeIds } }
        : auth.scope === "ASSIGNED" && auth.session.employeeId
        ? { departure: { opsStaffId: auth.session.employeeId } }
        : {}),
    };

    const departureWhere: Prisma.DepartureWhereInput = {
      deletedAt: null,
      ...(businessLineFilter ? { businessLine: businessLineFilter } : {}),
      ...(auth.scope === "ASSIGNED" && auth.session.employeeId
        ? { opsStaffId: auth.session.employeeId }
        : {}),
    };

    const now = new Date();
    const in14Days = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
    const in3Days = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);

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
    ] = await Promise.all([
      prisma.booking.aggregate({
        where: bookingWhere,
        _sum: { totalAmountVnd: true, totalPax: true },
        _count: { id: true },
      }),
      prisma.booking.aggregate({
        where: { ...bookingWhere, businessLine: "DOMESTIC" },
        _sum: { totalAmountVnd: true },
      }),
      prisma.booking.aggregate({
        where: { ...bookingWhere, businessLine: "INBOUND" },
        _sum: { totalAmountVnd: true },
      }),
      prisma.expense.aggregate({
        where: {
          expenseStage: "PLANNED",
          ...(businessLineFilter ? { departure: { businessLine: businessLineFilter } } : {}),
        },
        _sum: { vndAmount: true },
      }),
      prisma.expense.aggregate({
        where: {
          expenseStage: "ACTUAL",
          ...(businessLineFilter ? { departure: { businessLine: businessLineFilter } } : {}),
        },
        _sum: { vndAmount: true },
      }),
      prisma.departure.count({
        where: { ...departureWhere, status: "OPERATING" },
      }),
      prisma.departure.count({
        where: {
          ...departureWhere,
          status: { in: ["PLANNED", "CONFIRMED"] },
          departureDate: { gte: now, lte: in14Days },
        },
      }),
      prisma.customerReceivable.aggregate({
        where: { status: { in: ["OPEN", "PARTIAL", "OVERDUE"] } },
        _sum: { outstandingVnd: true },
      }),
      prisma.supplierPayable.aggregate({
        where: { status: { in: ["OPEN", "PARTIAL", "OVERDUE"] } },
        _sum: { outstandingVnd: true },
      }),
      prisma.departure.count({
        where: {
          ...departureWhere,
          status: { in: ["PLANNED", "CONFIRMED"] },
          departureDate: { gte: now, lte: in14Days },
          guideAssignments: { none: { status: { notIn: ["CANCELLED", "REPLACED"] } } },
        },
      }),
      prisma.departure.count({
        where: {
          ...departureWhere,
          status: { in: ["PLANNED", "CONFIRMED"] },
          departureDate: { gte: now, lte: in14Days },
          vehicleAssignments: { none: { status: { notIn: ["CANCELLED", "REPLACED"] } } },
        },
      }),
      prisma.serviceOrder.count({
        where: {
          status: { in: ["DRAFT", "REQUESTED"] },
          ...(businessLineFilter ? { departure: { businessLine: businessLineFilter } } : {}),
        },
      }),
      prisma.booking.count({
        where: {
          ...bookingWhere,
          status: { in: ["CONFIRMED", "PARTIALLY_PAID"] },
          balanceDueOriginal: { gt: 0 },
        },
      }),
      prisma.quotation.count({
        where: {
          deletedAt: null,
          status: { in: ["SENT", "APPROVED"] },
          validUntil: { gte: now, lte: in3Days },
          ...(businessLineFilter ? { businessLine: businessLineFilter } : {}),
        },
      }),
      prisma.customerReceivable.count({
        where: { status: "OVERDUE" },
      }),
      prisma.operationTask.count({
        where: {
          status: { in: ["TODO", "IN_PROGRESS", "BLOCKED"] },
          dueDate: { lt: now },
        },
      }),
    ]);

    const showProfit = canViewCostAndProfit(auth.session.role);
    const totalRevenue = Number(bookingAgg._sum.totalAmountVnd ?? 0);
    const domesticRevenue = Number(domesticRevAgg._sum.totalAmountVnd ?? 0);
    const inboundRevenue = Number(inboundRevAgg._sum.totalAmountVnd ?? 0);
    const plannedCost = Number(plannedExpenseAgg._sum.vndAmount ?? 0);
    const actualCost = Number(actualExpenseAgg._sum.vndAmount ?? 0);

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
        totalCost: showProfit ? actualCost || plannedCost : null,
        estimatedProfit: showProfit ? totalRevenue - plannedCost : null,
        actualProfit: showProfit ? totalRevenue - actualCost : null,
        totalBookings: bookingAgg._count.id,
        totalPax: bookingAgg._sum.totalPax ?? 0,
        operatingTours,
        upcomingTours,
        customerReceivables: Number(arAgg._sum.outstandingVnd ?? 0),
        supplierPayables: Number(apAgg._sum.outstandingVnd ?? 0),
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
          "Không thể truy vấn dữ liệu từ PostgreSQL. Hãy đảm bảo database đang chạy và đã thực hiện prisma db push.",
      },
      { status: 500 }
    );
  }
}
