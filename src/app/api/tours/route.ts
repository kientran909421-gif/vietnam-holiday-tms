import { NextResponse } from "next/server";
import { z } from "zod";
import { BusinessLine, Prisma, TourStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { generateCode } from "@/lib/code-generator";
import { recordAuditLog } from "@/lib/audit";

const itineraryDaySchema = z.object({
  dayNumber: z.coerce.number().int().min(1),
  title: z.string().min(2),
  description: z.string().optional().nullable(),
  meals: z.string().optional().nullable(),
  hotelStandard: z.string().optional().nullable(),
  overnightCity: z.string().optional().nullable(),
});

const createTourSchema = z.object({
  name: z.string().min(3, "Tên tour tối thiểu 3 ký tự"),
  businessLine: z.nativeEnum(BusinessLine),
  tourTypeId: z.string().uuid("Vui lòng chọn loại tour"),
  departureCity: z.string().min(2, "Vui lòng nhập điểm khởi hành"),
  destinations: z.array(z.string()).min(1, "Vui lòng nhập ít nhất 1 điểm đến"),
  durationDays: z.coerce.number().int().min(1),
  durationNights: z.coerce.number().int().min(0),
  minPax: z.coerce.number().int().min(1).default(1),
  maxPax: z.coerce.number().int().min(1).default(40),
  basePrice: z.coerce.number().min(0),
  currencyCode: z.string().length(3).default("VND"),
  inclusions: z.string().optional().nullable(),
  exclusions: z.string().optional().nullable(),
  cancellationPolicy: z.string().optional().nullable(),
  status: z.nativeEnum(TourStatus).default("ACTIVE"),
  itineraryDays: z.array(itineraryDaySchema).optional().default([]),
});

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

    return NextResponse.json({ tours, tourTypes });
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
