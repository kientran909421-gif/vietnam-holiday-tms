import { NextResponse } from "next/server";
import { z } from "zod";
import { PassengerType, type Booking, type Prisma, RoomType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission, type AuthorizedApiContext } from "@/lib/auth/session";
import { assertSalesRecordScope } from "@/lib/auth/scope-guard";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { lockBooking } from "@/lib/booking/service";
import { groupRooms, ROOM_CAPACITY, roomTypeOf } from "@/lib/departures/rooms";
import { dateOnlySchema, parseBody, toDate } from "@/lib/validation";
import { recordAuditLog } from "@/lib/audit";

type Tx = Prisma.TransactionClient;
type Context = { params: Promise<{ id: string }> };

const text = z.string().trim().max(300).optional().nullable();
const date = dateOnlySchema.or(z.literal("")).optional().nullable();

const passengerSchema = z.object({
  fullName: z.string().trim().min(2, "Vui lòng nhập họ tên hành khách"),
  passportName: text,
  gender: z.enum(["M", "F", ""]).optional().nullable(),
  dateOfBirth: date,
  passengerType: z.nativeEnum(PassengerType).default("ADULT"),
  nationality: text,
  idCardOrPassport: text,
  passportExpiry: date,
  visaStatus: text,
  dietaryNotes: text,
  phone: text,
  pickupPoint: text,
  roomType: z.nativeEnum(RoomType).optional().nullable().or(z.literal("")),
  roomLabel: text,
  isLeadPassenger: z.boolean().default(false),
});
type PassengerInput = z.output<typeof passengerSchema>;

const importSchema = z.object({
  passengers: z.array(passengerSchema).min(1, "Danh sách trống").max(300),
  /** Removes the current list first, for when the agent sends a new one. */
  replace: z.boolean().default(false),
});

const editSchema = passengerSchema.extend({ id: z.string().uuid() });

const personData = (d: PassengerInput) => ({
  fullName: d.fullName,
  passportName: d.passportName || null,
  gender: d.gender || null,
  dateOfBirth: d.dateOfBirth ? toDate(d.dateOfBirth) : null,
  passengerType: d.passengerType,
  nationality: d.nationality || null,
  idCardOrPassport: d.idCardOrPassport?.toUpperCase() || null,
  passportExpiry: d.passportExpiry ? toDate(d.passportExpiry) : null,
  visaStatus: d.visaStatus || null,
  dietaryNotes: d.dietaryNotes || null,
  phone: d.phone || null,
});

const linkData = (d: PassengerInput) => {
  const roomLabel = d.roomLabel?.toUpperCase().replace(/\s+/g, " ") || null;
  return {
    isLeadPassenger: d.isLeadPassenger,
    pickupPoint: d.pickupPoint || null,
    roomLabel,
    roomPreference: roomTypeOf(roomLabel) ?? (d.roomType || null),
  };
};

/** Locks a booking whose passenger list the user may still change. */
async function lockEditable(tx: Tx, auth: AuthorizedApiContext, id: string): Promise<Booking> {
  const booking = await lockBooking(tx, id);
  if (assertSalesRecordScope(auth, booking.salesStaffId, "Booking")) {
    throw new ApiError(403, "Từ chối truy cập (403): Bạn chỉ được thao tác trên Booking do mình phụ trách.");
  }
  if (["CANCELLED", "REFUNDED", "COMPLETED"].includes(booking.status)) {
    throw new ApiError(409, `Không thể sửa hành khách khi Booking đang ở trạng thái ${booking.status}.`);
  }
  return booking;
}

/** Checks the whole list after a change, then rebuilds the rooms from it. */
async function finishList(tx: Tx, booking: Booking): Promise<void> {
  const list = await tx.bookingPassenger.findMany({
    where: { bookingId: booking.id },
    include: { passenger: { select: { fullName: true, idCardOrPassport: true } } },
    orderBy: { passenger: { createdAt: "asc" } },
  });
  if (list.length > booking.totalPax) {
    throw new ApiError(
      409,
      `Booking chỉ có ${booking.totalPax} khách, danh sách đang là ${list.length}. Hãy tăng số khách của Booking trước.`
    );
  }
  const seen = new Map<string, string>();
  for (const { passenger: p } of list) {
    if (!p.idCardOrPassport) continue;
    const other = seen.get(p.idCardOrPassport);
    if (other) {
      throw new ApiError(409, `${other} và ${p.fullName} có cùng số giấy tờ ${p.idCardOrPassport}.`);
    }
    seen.set(p.idCardOrPassport, p.fullName);
  }

  await tx.roomAllocation.deleteMany({ where: { bookingId: booking.id } });
  await tx.roomAllocation.createMany({
    data: groupRooms(list).map((room) => ({
      bookingId: booking.id,
      departureId: booking.departureId,
      roomType: room.roomType,
      extraBedCount: Math.max(0, room.passengerIds.length - ROOM_CAPACITY[room.roomType]),
      passengerIds: room.passengerIds,
      notes: room.label || null,
    })),
  });
}

/** The list is shown in the order of `createdAt`, so an imported list gets one step per row. */
async function addPassenger(tx: Tx, booking: Booking, d: PassengerInput, createdAt: Date) {
  const passenger = await tx.passenger.create({
    data: {
      ...personData(d),
      createdAt,
      customerId: booking.customerId,
      nationality: d.nationality || (booking.businessLine === "DOMESTIC" ? "Việt Nam" : null),
    },
  });
  return tx.bookingPassenger.create({
    data: { ...linkData(d), bookingId: booking.id, passengerId: passenger.id },
    include: { passenger: true },
  });
}

async function removePassengers(tx: Tx, links: Array<{ id: string; passengerId: string }>) {
  await tx.bookingPassenger.deleteMany({ where: { id: { in: links.map((l) => l.id) } } });
  // Each booking has its own passenger records, but older data can share one.
  await tx.passenger.deleteMany({
    where: { id: { in: links.map((l) => l.passengerId) }, bookings: { none: {} } },
  });
}

/** Body with `passengers` adds a whole list, any other body adds one passenger. */
export async function POST(request: Request, context: Context) {
  const auth = await requireApiPermission("bookings", "edit");
  if (auth.error) return auth.error;

  try {
    const { id } = await context.params;
    const body = await request.json();
    const isImport = Boolean(body && typeof body === "object" && "passengers" in body);
    const { passengers, replace } = isImport
      ? parseBody(importSchema, body)
      : { passengers: [parseBody(passengerSchema, body)], replace: false };

    const { booking, created } = await prisma.$transaction(
      async (tx) => {
        const booking = await lockEditable(tx, auth, id);
        if (replace) {
          await removePassengers(tx, await tx.bookingPassenger.findMany({ where: { bookingId: id } }));
        }
        const created = [];
        const now = Date.now();
        for (const [i, p] of passengers.entries()) {
          created.push(await addPassenger(tx, booking, p, new Date(now + i)));
        }
        await finishList(tx, booking);
        return { booking, created };
      },
      { timeout: 30_000 }
    );

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Booking",
      entityId: id,
      action: isImport ? "IMPORT_PASSENGERS" : "ADD_PASSENGER",
      newValues: { bookingCode: booking.code, count: created.length, replace },
    });
    return NextResponse.json(
      isImport ? { created: created.length } : { bookingPassenger: created[0] },
      { status: 201 }
    );
  } catch (error) {
    return toErrorResponse("[POST /api/bookings/:id/passengers]", error, "Không thể thêm hành khách.");
  }
}

export async function PATCH(request: Request, context: Context) {
  const auth = await requireApiPermission("bookings", "edit");
  if (auth.error) return auth.error;

  try {
    const { id } = await context.params;
    const d = parseBody(editSchema, await request.json());
    await prisma.$transaction(async (tx) => {
      const booking = await lockEditable(tx, auth, id);
      const link = await tx.bookingPassenger.findFirst({ where: { id: d.id, bookingId: id } });
      if (!link) throw new ApiError(404, "Không tìm thấy hành khách trong Booking này.");
      await tx.passenger.update({ where: { id: link.passengerId }, data: personData(d) });
      await tx.bookingPassenger.update({ where: { id: link.id }, data: linkData(d) });
      await finishList(tx, booking);
    });
    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "BookingPassenger",
      entityId: d.id,
      action: "UPDATE",
      newValues: { bookingId: id },
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    return toErrorResponse("[PATCH /api/bookings/:id/passengers]", error, "Không thể sửa hành khách.");
  }
}

export async function DELETE(request: Request, context: Context) {
  const auth = await requireApiPermission("bookings", "edit");
  if (auth.error) return auth.error;

  try {
    const { id } = await context.params;
    const linkId = parseBody(z.string().uuid(), new URL(request.url).searchParams.get("passengerId"));
    await prisma.$transaction(async (tx) => {
      const booking = await lockEditable(tx, auth, id);
      const link = await tx.bookingPassenger.findFirst({ where: { id: linkId, bookingId: id } });
      if (!link) throw new ApiError(404, "Không tìm thấy hành khách trong Booking này.");
      await removePassengers(tx, [link]);
      await finishList(tx, booking);
    });
    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "BookingPassenger",
      entityId: linkId,
      action: "DELETE",
      oldValues: { bookingId: id },
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    return toErrorResponse("[DELETE /api/bookings/:id/passengers]", error, "Không thể xóa hành khách.");
  }
}
