import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth/session";
import {
  checkLivePermission,
  getDepartmentEmployeeIds,
  getLiveUserAuth,
} from "@/lib/auth/permissions-db";

/**
 * GET /api/search — Resolves BUG-09:
 * - Enforces ALL, DEPARTMENT, OWN, ASSIGNED DataScope directly inside DB queries
 * - Covers Bookings, Quotations, Tours, Customers, Departures, and Suppliers
 * - Returns only minimal non-sensitive fields
 */
export async function GET(request: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const live = await getLiveUserAuth(session.userId);
  if (!live || !live.isActive) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q")?.trim();
  if (!q || q.length < 2) {
    return NextResponse.json({ results: [] });
  }

  try {
    const bookingScope = checkLivePermission(live, "bookings", "view");
    const quoteScope = checkLivePermission(live, "quotations", "view");
    const tourScope = checkLivePermission(live, "tours", "view");
    const crmScope = checkLivePermission(live, "crm", "view");
    const opsScope = checkLivePermission(live, "operations", "view");
    const supplierScope = checkLivePermission(live, "suppliers", "view");

    const needsDept = [bookingScope, quoteScope, crmScope, opsScope].includes("DEPARTMENT");
    const deptIds = needsDept ? await getDepartmentEmployeeIds(live.departmentId) : [];
    const safeEmpId = live.employeeId ?? "00000000-0000-0000-0000-000000000000";
    const safeDeptIds = deptIds.length > 0 ? deptIds : ["00000000-0000-0000-0000-000000000000"];

    const [bookings, quotations, tours, customers, departures, suppliers] = await Promise.all([
      bookingScope
        ? prisma.booking.findMany({
            where: {
              deletedAt: null,
              ...(bookingScope === "OWN"
                ? { salesStaffId: safeEmpId }
                : bookingScope === "DEPARTMENT"
                ? { salesStaffId: { in: safeDeptIds } }
                : bookingScope === "ASSIGNED"
                ? { departure: { opsStaffId: safeEmpId } }
                : {}),
              OR: [
                { code: { contains: q, mode: "insensitive" } },
                { tour: { name: { contains: q, mode: "insensitive" } } },
              ],
            },
            select: { id: true, code: true, status: true, tour: { select: { name: true } } },
            take: 5,
          })
        : Promise.resolve([]),
      quoteScope
        ? prisma.quotation.findMany({
            where: {
              deletedAt: null,
              ...(quoteScope === "OWN"
                ? { salesStaffId: safeEmpId }
                : quoteScope === "DEPARTMENT"
                ? { salesStaffId: { in: safeDeptIds } }
                : quoteScope === "ASSIGNED"
                ? { salesStaffId: safeEmpId }
                : {}),
              OR: [
                { code: { contains: q, mode: "insensitive" } },
                { title: { contains: q, mode: "insensitive" } },
              ],
            },
            select: { id: true, code: true, title: true, status: true },
            take: 4,
          })
        : Promise.resolve([]),
      tourScope
        ? prisma.tour.findMany({
            where: {
              deletedAt: null,
              ...(live.role === "GUIDE"
                ? {
                    departures: {
                      some: {
                        guideAssignments: {
                          some: {
                            guideId: live.guideId ?? "00000000-0000-0000-0000-000000000000",
                          },
                        },
                      },
                    },
                  }
                : {}),
              OR: [
                { code: { contains: q, mode: "insensitive" } },
                { name: { contains: q, mode: "insensitive" } },
              ],
            },
            select: { id: true, code: true, name: true, businessLine: true },
            take: 4,
          })
        : Promise.resolve([]),
      crmScope
        ? prisma.customer.findMany({
            where: {
              deletedAt: null,
              ...(crmScope === "OWN"
                ? { assignedSalesId: safeEmpId }
                : crmScope === "DEPARTMENT"
                ? { assignedSalesId: { in: safeDeptIds } }
                : crmScope === "ASSIGNED"
                ? { bookings: { some: { departure: { opsStaffId: safeEmpId } } } }
                : {}),
              OR: [
                { fullName: { contains: q, mode: "insensitive" } },
                { code: { contains: q, mode: "insensitive" } },
                { phone: { contains: q, mode: "insensitive" } },
              ],
            },
            select: { id: true, code: true, fullName: true, customerType: true },
            take: 4,
          })
        : Promise.resolve([]),
      opsScope
        ? prisma.departure.findMany({
            where: {
              deletedAt: null,
              ...(live.role === "GUIDE"
                ? {
                    guideAssignments: {
                      some: { guideId: live.guideId ?? "00000000-0000-0000-0000-000000000000" },
                    },
                  }
                : opsScope === "ASSIGNED"
                ? { opsStaffId: safeEmpId }
                : opsScope === "DEPARTMENT"
                ? { bookings: { some: { salesStaffId: { in: safeDeptIds } } } }
                : opsScope === "OWN"
                ? { bookings: { some: { salesStaffId: safeEmpId } } }
                : {}),
              OR: [
                { code: { contains: q, mode: "insensitive" } },
                { tour: { name: { contains: q, mode: "insensitive" } } },
              ],
            },
            select: { id: true, code: true, status: true, tour: { select: { name: true } } },
            take: 4,
          })
        : Promise.resolve([]),
      supplierScope
        ? prisma.supplier.findMany({
            where: {
              deletedAt: null,
              OR: [
                { name: { contains: q, mode: "insensitive" } },
                { code: { contains: q, mode: "insensitive" } },
                { city: { contains: q, mode: "insensitive" } },
              ],
            },
            select: { id: true, code: true, name: true, supplierType: true },
            take: 4,
          })
        : Promise.resolve([]),
    ]);

    const results = [
      ...bookings.map((b) => ({
        type: "Booking",
        title: `${b.code} — ${b.tour.name}`,
        subtitle: b.status,
        href: `/bookings/${b.id}`,
      })),
      ...quotations.map((qt) => ({
        type: "Báo giá",
        title: `${qt.code} — ${qt.title}`,
        subtitle: qt.status,
        href: "/quotations",
      })),
      ...departures.map((d) => ({
        type: "Điều hành",
        title: `${d.code} — ${d.tour.name}`,
        subtitle: d.status,
        href: "/operations",
      })),
      ...tours.map((t) => ({
        type: "Tour",
        title: `${t.code} — ${t.name}`,
        subtitle: t.businessLine,
        href: "/tours",
      })),
      ...customers.map((c) => ({
        type: "Khách hàng",
        title: `${c.fullName} (${c.code})`,
        subtitle: c.customerType,
        href: "/crm",
      })),
      ...suppliers.map((s) => ({
        type: "Nhà cung cấp",
        title: `${s.name} (${s.code})`,
        subtitle: s.supplierType,
        href: "/suppliers",
      })),
    ];

    return NextResponse.json({ results });
  } catch (error) {
    console.error("[GET /api/search]", error);
    return NextResponse.json({ results: [] }, { status: 500 });
  }
}
