import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth/session";
import { checkLivePermission, getLiveUserAuth } from "@/lib/auth/permissions-db";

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
    const canBookings = checkLivePermission(live, "bookings", "view");
    const canTours = checkLivePermission(live, "tours", "view");
    const canCrm = checkLivePermission(live, "crm", "view");
    const canOps = checkLivePermission(live, "operations", "view");

    const [bookings, tours, customers, departures] = await Promise.all([
      canBookings
        ? prisma.booking.findMany({
            where: {
              deletedAt: null,
              ...(canBookings === "OWN" && live.employeeId
                ? { salesStaffId: live.employeeId }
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
      canTours
        ? prisma.tour.findMany({
            where: {
              deletedAt: null,
              OR: [
                { code: { contains: q, mode: "insensitive" } },
                { name: { contains: q, mode: "insensitive" } },
              ],
            },
            select: { id: true, code: true, name: true, businessLine: true },
            take: 4,
          })
        : Promise.resolve([]),
      canCrm
        ? prisma.customer.findMany({
            where: {
              deletedAt: null,
              ...(canCrm === "OWN" && live.employeeId
                ? { assignedSalesId: live.employeeId }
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
      canOps
        ? prisma.departure.findMany({
            where: {
              deletedAt: null,
              ...(live.role === "GUIDE"
                ? {
                    guideAssignments: {
                      some: { guideId: live.guideId ?? "00000000-0000-0000-0000-000000000000" },
                    },
                  }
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
    ]);

    const results = [
      ...bookings.map((b) => ({
        type: "Booking",
        title: `${b.code} — ${b.tour.name}`,
        subtitle: b.status,
        href: `/bookings/${b.id}`,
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
    ];

    return NextResponse.json({ results });
  } catch (error) {
    console.error("[GET /api/search]", error);
    return NextResponse.json({ results: [] });
  }
}
