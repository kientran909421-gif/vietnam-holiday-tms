import { NextResponse } from "next/server";
import { BusinessLine, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { canViewCostAndProfit } from "@/lib/auth/rbac";

export async function GET(request: Request) {
  const auth = await requireApiPermission("operations", "view");
  if (auth.error) return auth.error;

  try {
    const { searchParams } = new URL(request.url);
    const bl = searchParams.get("businessLine");
    const isGuide = auth.session.role === "GUIDE";
    const canSeeFinance = canViewCostAndProfit(auth.session.role);

    const where: Prisma.DepartureWhereInput = {
      deletedAt: null,
      ...(bl === "DOMESTIC" || bl === "INBOUND"
        ? { businessLine: bl as BusinessLine }
        : {}),
      // Strict Row-Level Data Scope Enforcement
      ...(isGuide
        ? {
            guideAssignments: {
              some: {
                guideId: auth.session.guideId ?? "00000000-0000-0000-0000-000000000000",
                status: { notIn: ["CANCELLED", "REPLACED"] },
              },
            },
          }
        : auth.scope === "ASSIGNED" && auth.session.employeeId
        ? { opsStaffId: auth.session.employeeId }
        : auth.scope === "OWN" && auth.session.employeeId
        ? { bookings: { some: { salesStaffId: auth.session.employeeId } } }
        : auth.scope === "DEPARTMENT" && auth.departmentEmployeeIds.length > 0
        ? { bookings: { some: { salesStaffId: { in: auth.departmentEmployeeIds } } } }
        : {}),
    };

    const [departuresRaw, guides, vehicles, suppliers] = await Promise.all([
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
              balanceDueOriginal: canSeeFinance,
              currencyCode: canSeeFinance,
              customer: { select: { fullName: true } },
              travelAgent: { select: { companyName: true } },
            },
          },
          operationTasks: true,
        },
        orderBy: { departureDate: "asc" },
        take: 150,
      }),
      isGuide
        ? Promise.resolve([])
        : prisma.guide.findMany({
            where: { deletedAt: null, status: "ACTIVE" },
            include: { languages: true },
            orderBy: { fullName: "asc" },
          }),
      isGuide
        ? Promise.resolve([])
        : prisma.vehicle.findMany({
            where: { deletedAt: null, status: "AVAILABLE" },
            orderBy: { seatCapacity: "asc" },
          }),
      isGuide
        ? Promise.resolve([])
        : prisma.supplier.findMany({
            where: { deletedAt: null, isActive: true },
            select: { id: true, code: true, name: true, supplierType: true },
            orderBy: { name: "asc" },
          }),
    ]);

    // DTO field sanitization: strip sensitive pricing for GUIDE role
    const departures = isGuide
      ? departuresRaw.map((d) => ({
          ...d,
          serviceOrders: d.serviceOrders.map((so) => ({
            id: so.id,
            code: so.code,
            serviceCategory: so.serviceCategory,
            status: so.status,
            supplier: so.supplier,
          })),
        }))
      : departuresRaw;

    return NextResponse.json({
      departures,
      guides,
      vehicles,
      suppliers,
      appliedScope: auth.scope,
    });
  } catch (error) {
    console.error("[GET /api/operations/departures]", error);
    return NextResponse.json(
      { error: "Không thể tải dữ liệu Tour Control Center." },
      { status: 500 }
    );
  }
}
