import { NextResponse } from "next/server";
import { BusinessLine, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { departureScope } from "@/lib/auth/scope-where";
import { generateCode } from "@/lib/code-generator";
import { createTourSchema } from "@/lib/record-schemas";
import { recordAuditLog } from "@/lib/audit";

export async function GET(request: Request) {
  const auth = await requireApiPermission("tours", "view");
  if (auth.error) return auth.error;

  try {
    const { searchParams } = new URL(request.url);
    const bl = searchParams.get("businessLine");

    const where: Prisma.TourWhereInput = {
      deletedAt: null,
      ...(bl === "DOMESTIC" || bl === "INBOUND"
        ? { businessLine: bl as BusinessLine }
        : {}),
      ...(auth.scope === "ALL" ? {} : { departures: { some: departureScope(auth) } }),
    };

    const [tours, tourTypes] = await Promise.all([
      prisma.tour.findMany({
        where,
        include: {
          tourType: true,
          versions: {
            where: { isActive: true },
            include: { itineraryDays: { orderBy: { dayNumber: "asc" } } },
            take: 1,
          },
          _count: { select: { departures: true, bookings: true, versions: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 200,
      }),
      prisma.tourType.findMany({ orderBy: { businessLine: "asc" } }),
    ]);

    return NextResponse.json({ tours, tourTypes, permissions: auth.permissionMap });
  } catch (error) {
    console.error("[GET /api/tours]", error);
    return NextResponse.json(
      { error: "Không thể tải danh sách sản phẩm tour." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const auth = await requireApiPermission("tours", "create");
  if (auth.error) return auth.error;

  try {
    const body = await request.json();
    const parsed = createTourSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dữ liệu tour không hợp lệ" },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const tour = await prisma.tour.create({
      data: {
        code: generateCode(d.businessLine === "DOMESTIC" ? "DOM" : "INB"),
        name: d.name.trim(),
        businessLine: d.businessLine,
        tourTypeId: d.tourTypeId,
        departureCity: d.departureCity.trim(),
        destinations: d.destinations,
        durationDays: d.durationDays,
        durationNights: d.durationNights,
        minPax: d.minPax,
        maxPax: d.maxPax,
        basePrice: d.basePrice,
        currencyCode: d.currencyCode,
        inclusions: d.inclusions || null,
        exclusions: d.exclusions || null,
        cancellationPolicy: d.cancellationPolicy || null,
        status: d.status,
        versions: {
          create: {
            versionNumber: 1,
            changeSummary: "Phiên bản khởi tạo",
            isActive: true,
            itineraryDays: {
              create: d.itineraryDays.map((day) => ({
                dayNumber: day.dayNumber,
                title: day.title,
                description: day.description || null,
                meals: day.meals || null,
                hotelStandard: day.hotelStandard || null,
                overnightCity: day.overnightCity || null,
              })),
            },
          },
        },
      },
      include: { tourType: true, versions: { include: { itineraryDays: true } } },
    });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Tour",
      entityId: tour.id,
      action: "CREATE",
      newValues: { code: tour.code, name: tour.name, businessLine: tour.businessLine },
    });

    return NextResponse.json({ tour }, { status: 201 });
  } catch (error) {
    console.error("[POST /api/tours]", error);
    return NextResponse.json({ error: "Không thể tạo sản phẩm tour." }, { status: 500 });
  }
}
