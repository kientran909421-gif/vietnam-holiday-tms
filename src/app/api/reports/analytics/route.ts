import { NextResponse } from "next/server";
import { BusinessLine } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";

export async function GET(request: Request) {
  const auth = await requireApiPermission("reports", "view");
  if (auth.error) return auth.error;

  try {
    const { searchParams } = new URL(request.url);
    const bl = searchParams.get("businessLine");
    const format = searchParams.get("format");
    const blFilter =
      bl === "DOMESTIC" || bl === "INBOUND" ? (bl as BusinessLine) : undefined;

    const [bookings, expenses, quotations] = await Promise.all([
      prisma.booking.findMany({
        where: { deletedAt: null, ...(blFilter ? { businessLine: blFilter } : {}) },
        include: {
          tour: { select: { code: true, name: true } },
          salesStaff: { select: { fullName: true } },
          travelAgent: { select: { market: true, companyName: true } },
        },
        orderBy: { departureDate: "asc" },
      }),
      prisma.expense.findMany({
        where: {
          expenseStage: "ACTUAL",
          ...(blFilter ? { departure: { businessLine: blFilter } } : {}),
        },
      }),
      prisma.quotation.findMany({
        where: { deletedAt: null, ...(blFilter ? { businessLine: blFilter } : {}) },
        select: { status: true },
      }),
    ]);

    const activeBookings = bookings.filter(
      (b) => b.status !== "CANCELLED" && b.status !== "REFUNDED"
    );
    const cancelledCount = bookings.length - activeBookings.length;

    // 1. Monthly Revenue
    const monthlyMap = new Map<string, number>();
    for (const b of activeBookings) {
      const month = b.departureDate.toISOString().slice(0, 7);
      monthlyMap.set(month, (monthlyMap.get(month) ?? 0) + Number(b.totalAmountVnd));
    }
    const revenueByMonth = Array.from(monthlyMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, revenue]) => ({ month, revenue }));

    // 2. Booking by Source
    const sourceMap = new Map<string, number>();
    for (const b of activeBookings) {
      sourceMap.set(b.bookingSource, (sourceMap.get(b.bookingSource) ?? 0) + 1);
    }
    const bookingsBySource = Array.from(sourceMap.entries()).map(([source, count]) => ({
      source,
      count,
    }));

    // 3. Top Tours
    const tourMap = new Map<string, { name: string; bookings: number; revenue: number }>();
    for (const b of activeBookings) {
      const prev = tourMap.get(b.tour.code) ?? { name: b.tour.name, bookings: 0, revenue: 0 };
      prev.bookings += 1;
      prev.revenue += Number(b.totalAmountVnd);
      tourMap.set(b.tour.code, prev);
    }
    const topTours = Array.from(tourMap.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 10);

    // 4. Cost Structure
    const costMap = new Map<string, number>();
    for (const e of expenses) {
      costMap.set(e.category, (costMap.get(e.category) ?? 0) + Number(e.vndAmount));
    }
    const costStructure = Array.from(costMap.entries()).map(([category, amount]) => ({
      category,
      amount,
    }));

    // 5. Inbound Markets
    const marketMap = new Map<string, number>();
    for (const b of activeBookings) {
      if (b.travelAgent?.market) {
        marketMap.set(
          b.travelAgent.market,
          (marketMap.get(b.travelAgent.market) ?? 0) + Number(b.totalAmountVnd)
        );
      }
    }
    const inboundMarkets = Array.from(marketMap.entries()).map(([market, revenue]) => ({
      market,
      revenue,
    }));

    // 6. Conversion & Cancellation Rates
    const confirmedQuotes = quotations.filter((q) => q.status === "CONFIRMED").length;
    const quotationConversionRate =
      quotations.length > 0 ? Number(((confirmedQuotes / quotations.length) * 100).toFixed(1)) : 0;
    const cancellationRate =
      bookings.length > 0 ? Number(((cancelledCount / bookings.length) * 100).toFixed(1)) : 0;

    if (format === "csv") {
      const header = "MaBooking,Mang,Tour,NgayKhoiHanh,SoKhach,DoanhThuVND,TrangThai\n";
      const rows = bookings
        .map((b) =>
          [
            b.code,
            b.businessLine,
            `"${b.tour.name.replace(/"/g, '""')}"`,
            b.departureDate.toISOString().slice(0, 10),
            b.totalPax,
            b.totalAmountVnd,
            b.status,
          ].join(",")
        )
        .join("\n");

      return new NextResponse("\uFEFF" + header + rows, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="vietnam-holiday-report.csv"',
        },
      });
    }

    return NextResponse.json({
      metrics: {
        totalBookings: bookings.length,
        activeBookings: activeBookings.length,
        quotationConversionRate,
        cancellationRate,
      },
      revenueByMonth,
      bookingsBySource,
      topTours,
      costStructure,
      inboundMarkets,
    });
  } catch (error) {
    console.error("[GET /api/reports/analytics]", error);
    return NextResponse.json({ error: "Không thể tổng hợp báo cáo." }, { status: 500 });
  }
}
