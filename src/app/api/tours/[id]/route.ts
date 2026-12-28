import { NextResponse } from "next/server";
import { z } from "zod";
import { createTourSchema } from "@/lib/record-schemas";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { parseBody } from "@/lib/validation";
import { emptyToNull, patchSchemaOf } from "@/lib/record-schemas";
import { recordAuditLog } from "@/lib/audit";

/** The business line and tour type stay fixed: bookings and departures already depend on them. */
const patchSchema = patchSchemaOf(createTourSchema
  .omit({ businessLine: true, tourTypeId: true }))
  .extend({ changeSummary: z.string().trim().optional() });

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiPermission("tours", "edit");
  if (auth.error) return auth.error;

  try {
    const { id } = await context.params;
    const d = emptyToNull(parseBody(patchSchema, await request.json()));
    const { itineraryDays, changeSummary, ...fields } = d;
    const tour = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM tours WHERE id = ${id}::uuid FOR UPDATE`;
      const existing = await tx.tour.findUnique({
        where: { id },
        include: { versions: { orderBy: { versionNumber: "desc" }, take: 1 } },
      });
      if (!existing || existing.deletedAt) throw new ApiError(404, "Không tìm thấy tour.");
      if ((d.minPax ?? existing.minPax) > (d.maxPax ?? existing.maxPax)) {
        throw new ApiError(400, "Số khách tối thiểu không được lớn hơn số khách tối đa.");
      }
      // A changed itinerary becomes a new version; the old one stays for earlier departures.
      if (itineraryDays) {
        await tx.tourVersion.updateMany({ where: { tourId: id }, data: { isActive: false } });
        await tx.tourVersion.create({
          data: {
            tourId: id,
            versionNumber: (existing.versions[0]?.versionNumber ?? 0) + 1,
            changeSummary: changeSummary || "Cập nhật lịch trình",
            isActive: true,
            itineraryDays: {
              create: itineraryDays.map((day) => ({
                dayNumber: day.dayNumber,
                title: day.title,
                description: day.description || null,
                meals: day.meals || null,
                hotelStandard: day.hotelStandard || null,
                overnightCity: day.overnightCity || null,
              })),
            },
          },
        });
      }
      return tx.tour.update({ where: { id }, data: fields });
    });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Tour",
      entityId: id,
      action: "UPDATE",
      newValues: d,
    });
    return NextResponse.json({ tour });
  } catch (error) {
    return toErrorResponse("[PATCH /api/tours/:id]", error, "Không thể cập nhật tour.");
  }
}
