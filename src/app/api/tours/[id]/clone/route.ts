import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { generateCode } from "@/lib/code-generator";
import { recordAuditLog } from "@/lib/audit";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiPermission("tours", "create");
  if (auth.error) return auth.error;

  try {
    const { id } = await context.params;
    const source = await prisma.tour.findUnique({
      where: { id },
      include: {
        versions: {
          where: { isActive: true },
          include: { itineraryDays: true },
          take: 1,
        },
        seasonalPrices: true,
      },
    });

    if (!source) {
      return NextResponse.json({ error: "Không tìm thấy sản phẩm tour gốc." }, { status: 404 });
    }

    const latestVersion = source.versions[0];
    const cloned = await prisma.tour.create({
      data: {
        code: generateCode(source.businessLine === "DOMESTIC" ? "DOM" : "INB"),
        name: `${source.name} (Bản sao)`,
        businessLine: source.businessLine,
        tourTypeId: source.tourTypeId,
        departureCity: source.departureCity,
        destinations: source.destinations,
        durationDays: source.durationDays,
        durationNights: source.durationNights,
        minPax: source.minPax,
        maxPax: source.maxPax,
        basePrice: source.basePrice,
        currencyCode: source.currencyCode,
        inclusions: source.inclusions,
        exclusions: source.exclusions,
        cancellationPolicy: source.cancellationPolicy,
        status: "DRAFT",
        versions: {
          create: {
            versionNumber: 1,
            changeSummary: `Nhân bản từ ${source.code}`,
            isActive: true,
            itineraryDays: {
              create: (latestVersion?.itineraryDays ?? []).map((d) => ({
                dayNumber: d.dayNumber,
                title: d.title,
                description: d.description,
                meals: d.meals,
                hotelStandard: d.hotelStandard,
                overnightCity: d.overnightCity,
              })),
            },
          },
        },
      },
    });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Tour",
      entityId: cloned.id,
      action: "CLONE",
      newValues: { sourceTourId: source.id, code: cloned.code },
    });

    return NextResponse.json({ tour: cloned }, { status: 201 });
  } catch (error) {
    console.error("[POST /api/tours/:id/clone]", error);
    return NextResponse.json({ error: "Không thể nhân bản tour." }, { status: 500 });
  }
}
