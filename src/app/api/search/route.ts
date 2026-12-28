import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getLiveSession, toSessionUser } from "@/lib/auth/session";
import type { ModuleKey } from "@/lib/auth/rbac";
import {
  bookingScope,
  customerScope,
  departureScope,
  quotationScope,
  type ScopeContext,
} from "@/lib/auth/scope-where";
import {
  checkLivePermission,
  getDepartmentEmployeeIds,
} from "@/lib/auth/permissions-db";

/**
 * GET /api/search — Resolves BUG-09:
 * - Enforces ALL, DEPARTMENT, OWN, ASSIGNED DataScope directly inside DB queries
 * - Covers Bookings, Quotations, Tours, Customers, Departures, and Suppliers
 * - Returns only minimal non-sensitive fields
 */
export async function GET(request: Request) {
  const live = await getLiveSession();
  if (!live) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q")?.trim();
  if (!q || q.length < 2) {
    return NextResponse.json({ results: [] });
  }

  try {
    const session = toSessionUser(live);
    const departmentEmployeeIds = await getDepartmentEmployeeIds(live.departmentId);
    const context = (module: ModuleKey): ScopeContext | null => {
      const scope = checkLivePermission(live, module, "view");
      return scope && { scope, session, departmentEmployeeIds };
    };
    const bookingCtx = context("bookings");
    const quoteCtx = context("quotations");
    const tourCtx = context("tours");
    const crmCtx = context("crm");
    const opsCtx = context("operations");
    const supplierCtx = context("suppliers");

    const [bookings, quotations, tours, customers, departures, suppliers] = await Promise.all([
      bookingCtx
        ? prisma.booking.findMany({
            where: {
              deletedAt: null,
              AND: [bookingScope(bookingCtx)],
              OR: [
                { code: { contains: q, mode: "insensitive" } },
                { tour: { name: { contains: q, mode: "insensitive" } } },
              ],
            },
            select: { id: true, code: true, status: true, tour: { select: { name: true } } },
            take: 5,
          })
        : Promise.resolve([]),
      quoteCtx
        ? prisma.quotation.findMany({
            where: {
              deletedAt: null,
              AND: [quotationScope(quoteCtx)],
              OR: [
                { code: { contains: q, mode: "insensitive" } },
                { title: { contains: q, mode: "insensitive" } },
              ],
            },
            select: { id: true, code: true, title: true, status: true },
            take: 4,
          })
        : Promise.resolve([]),
      tourCtx
        ? prisma.tour.findMany({
            where: {
              deletedAt: null,
              ...(live.role === "GUIDE"
                ? {
                    departures: { some: departureScope(tourCtx) },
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
      crmCtx
        ? prisma.customer.findMany({
            where: {
              deletedAt: null,
              AND: [customerScope(crmCtx)],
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
      opsCtx
        ? prisma.departure.findMany({
            where: {
              deletedAt: null,
              AND: [departureScope(opsCtx)],
              OR: [
                { code: { contains: q, mode: "insensitive" } },
                { tour: { name: { contains: q, mode: "insensitive" } } },
              ],
            },
            select: { id: true, code: true, status: true, tour: { select: { name: true } } },
            take: 4,
          })
        : Promise.resolve([]),
      supplierCtx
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
