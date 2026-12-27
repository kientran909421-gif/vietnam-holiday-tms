import { NextResponse } from "next/server";
import { BusinessLine, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";

export async function GET(request: Request) {
  const auth = await requireApiPermission("operations", "view");
  if (auth.error) return auth.error;

  try {
    const { searchParams } = new URL(request.url);
    const bl = searchParams.get("businessLine");

    const where: Prisma.DepartureWhereInput = {
      deletedAt: null,
      ...(bl === "DOMESTIC" || bl === "INBOUND"
        ? { businessLine: bl as BusinessLine }
        : {}),
    };

    const [departures, guides, vehicles, suppliers] = await Promise.all([
      prisma.departure.findMany({
        where,
        include: {
          tour: { select: { id: true, code: true, name: true, departureCity: true, destinations: true } },
          opsStaff: { select: { id: true, fullName: true } },
          operationSheet: true,
          guideAssignments: {
            where: { status: { notIn: ["CANCELLED", "REPLACED"] } },
            include: { guide: { include: { languages: true } } },
          },
          vehicleAssignments: {
            where: { status: { notIn: ["CANCELLED", "REPLACED"] } },
            include: { vehicle: true, driver: true },
          },
          serviceOrders: {
            include: { supplier: { select: { id: true, name: true, supplierType: true } } },
          },
          bookings: {
            where: { deletedAt: null },
            select: {
              id: true,
              code: true,
              totalPax: true,
              status: true,
              balanceDueOriginal: true,
              currencyCode: true,
              customer: { select: { fullName: true } },
              travelAgent: { select: { companyName: true } },
            },
          },
          operationTasks: true,
        },
        orderBy: { departureDate: "asc" },
        take: 150,
      }),
      prisma.guide.findMany({
        where: { deletedAt: null, status: "ACTIVE" },
        include: { languages: true },
        orderBy: { fullName: "asc" },
      }),
      prisma.vehicle.findMany({
        where: { deletedAt: null, status: "AVAILABLE" },
        orderBy: { seatCapacity: "asc" },
      }),
      prisma.supplier.findMany({
        where: { deletedAt: null, isActive: true },
        select: { id: true, code: true, name: true, supplierType: true },
        orderBy: { name: "asc" },
      }),
    ]);

    return NextResponse.json({ departures, guides, vehicles, suppliers });
  } catch (error) {
    console.error("[GET /api/operations/departures]", error);
    return NextResponse.json(
      { error: "Không thể tải dữ liệu Tour Control Center." },
      { status: 500 }
    );
  }
}
