import { NextResponse } from "next/server";
import { BusinessLine, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { GUIDE_PRIVATE } from "@/lib/record-schemas";
import { canViewCostAndProfit } from "@/lib/auth/rbac";
import {
  bookingScope,
  canSeeSupplierCosts,
  departureScope,
  withoutCosts,
} from "@/lib/auth/scope-where";

export async function GET(request: Request) {
  const auth = await requireApiPermission("operations", "view");
  if (auth.error) return auth.error;

  try {
    const { searchParams } = new URL(request.url);
    const bl = searchParams.get("businessLine");
    const canSeeFinance = canViewCostAndProfit(auth.session.role);

    const canDispatch = Boolean(auth.permissionMap["operations:edit"]);
    const where: Prisma.DepartureWhereInput = {
      AND: [
        { deletedAt: null },
        bl === "DOMESTIC" || bl === "INBOUND" ? { businessLine: bl as BusinessLine } : {},
        departureScope(auth),
      ],
    };

    const [departures, guides, vehicles, suppliers, opsStaff] = await Promise.all([
      prisma.departure.findMany({
        where,
        include: {
          tour: { select: { id: true, code: true, name: true, departureCity: true, destinations: true } },
          opsStaff: { select: { id: true, fullName: true } },
          operationSheet: true,
          guideAssignments: {
            where: { status: { notIn: ["CANCELLED", "REPLACED"] } },
            include: { guide: { omit: GUIDE_PRIVATE, include: { languages: true } } },
          },
          vehicleAssignments: {
            where: { status: { notIn: ["CANCELLED", "REPLACED"] } },
            include: { vehicle: true, driver: true },
          },
          serviceOrders: {
            include: { supplier: { select: { id: true, name: true, supplierType: true } } },
          },
          bookings: {
            where: { AND: [{ deletedAt: null }, bookingScope(auth)] },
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
      !canDispatch
        ? Promise.resolve([])
        : prisma.guide.findMany({
            where: { deletedAt: null, status: "ACTIVE" },
            omit: GUIDE_PRIVATE,
            include: { languages: true },
            orderBy: { fullName: "asc" },
          }),
      !canDispatch
        ? Promise.resolve([])
        : prisma.vehicle.findMany({
            where: { deletedAt: null, status: "AVAILABLE" },
            orderBy: { seatCapacity: "asc" },
          }),
      !canDispatch
        ? Promise.resolve([])
        : prisma.supplier.findMany({
            where: { deletedAt: null, isActive: true },
            select: { id: true, code: true, name: true, supplierType: true },
            orderBy: { name: "asc" },
          }),
      auth.permissionMap["operations:approve"]
        ? prisma.employee.findMany({
            where: {
              deletedAt: null,
              status: "ACTIVE",
              user: { isActive: true, role: { code: { in: ["OPS_STAFF", "OPS_MGR"] } } },
            },
            select: { id: true, fullName: true },
            orderBy: { fullName: "asc" },
          })
        : Promise.resolve([]),
    ]);

    return NextResponse.json({
      departures: canSeeSupplierCosts(auth) ? departures : withoutCosts(departures),
      guides,
      vehicles,
      suppliers,
      opsStaff,
      permissions: auth.permissionMap,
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
