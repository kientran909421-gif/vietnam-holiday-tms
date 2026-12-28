import { NextResponse } from "next/server";
import { z } from "zod";
import { PassengerType, RoomType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { assertSalesRecordScope } from "@/lib/auth/scope-guard";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { lockBooking } from "@/lib/booking/service";
import { recordAuditLog } from "@/lib/audit";

const addPassengerSchema = z.object({
  fullName: z.string().min(2, "Vui lòng nhập họ tên hành khách"),
  passportName: z.string().optional().nullable(),
  passengerType: z.nativeEnum(PassengerType).default("ADULT"),
  nationality: z.string().optional().nullable(),
  idCardOrPassport: z.string().optional().nullable(),
  visaStatus: z.string().optional().nullable(),
  dietaryNotes: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
  pickupPoint: z.string().optional().nullable(),
  roomType: z.nativeEnum(RoomType).optional().nullable(),
  isLeadPassenger: z.boolean().default(false),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiPermission("bookings", "edit");
  if (auth.error) return auth.error;

  try {
    const { id: bookingId } = await context.params;
    const body = await request.json();
    const parsed = addPassengerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dữ liệu hành khách không hợp lệ" },
        { status: 400 }
      );
    }

    const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
    if (!booking || booking.deletedAt) {
      return NextResponse.json({ error: "Không tìm thấy Booking." }, { status: 404 });
    }

    const scopeError = assertSalesRecordScope(auth, booking.salesStaffId, "Booking");
    if (scopeError) return scopeError;

    if (["CANCELLED", "REFUNDED", "COMPLETED"].includes(booking.status)) {
      return NextResponse.json(
        { error: `Không thể thêm hành khách khi Booking đang ở trạng thái ${booking.status}.` },
        { status: 409 }
      );
    }

    const d = parsed.data;
    const created = await prisma.$transaction(async (tx) => {
      await lockBooking(tx, bookingId);
      const listed = await tx.bookingPassenger.count({ where: { bookingId } });
      if (listed >= booking.totalPax) {
        throw new ApiError(
          409,
          `Booking đã đủ ${booking.totalPax} hành khách. Hãy tăng số khách của Booking trước khi thêm.`
        );
      }
      const passenger = await tx.passenger.create({
        data: {
          customerId: booking.customerId,
          fullName: d.fullName.trim(),
          passportName: d.passportName || null,
          passengerType: d.passengerType,
          nationality:
            d.nationality || (booking.businessLine === "DOMESTIC" ? "Việt Nam" : null),
          idCardOrPassport: d.idCardOrPassport || null,
          visaStatus: d.visaStatus || null,
          dietaryNotes: d.dietaryNotes || null,
          phone: d.phone || null,
        },
      });

      const link = await tx.bookingPassenger.create({
        data: {
          bookingId,
          passengerId: passenger.id,
          isLeadPassenger: d.isLeadPassenger,
          pickupPoint: d.pickupPoint || null,
          roomPreference: d.roomType || null,
        },
        include: { passenger: true },
      });

      if (d.roomType) {
        await tx.roomAllocation.create({
          data: {
            bookingId,
            departureId: booking.departureId,
            roomType: d.roomType,
            passengerIds: [passenger.id],
            notes: `Phòng cho ${passenger.fullName}`,
          },
        });
      }

      return link;
    });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "BookingPassenger",
      entityId: created.id,
      action: "ADD_PASSENGER",
      newValues: { bookingCode: booking.code, passengerName: d.fullName },
    });

    return NextResponse.json({ bookingPassenger: created }, { status: 201 });
  } catch (error) {
    return toErrorResponse(
      "[POST /api/bookings/:id/passengers]",
      error,
      "Không thể thêm hành khách."
    );
  }
}
