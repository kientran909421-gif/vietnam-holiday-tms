import { NextResponse } from "next/server";
import { z } from "zod";
import { FlightDirection } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { lockOpenDeparture } from "@/lib/departures/costs";
import { dateOnlySchema, parseBody } from "@/lib/validation";
import { recordAuditLog } from "@/lib/audit";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Giờ bay phải có dạng HH:MM");
const airport = z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "Mã sân bay gồm 3 chữ cái, ví dụ HAN");

const schema = z.object({
  direction: z.nativeEnum(FlightDirection),
  airline: z.string().trim().max(100).default(""),
  flightNumber: z.string().trim().toUpperCase().min(3, "Vui lòng nhập số hiệu chuyến bay").max(10),
  airportCode: airport,
  arrivalAirport: airport,
  flightDate: dateOnlySchema,
  departureTime: time,
  arrivalTime: time,
});

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: Context) {
  const auth = await requireApiPermission("operations", "edit");
  if (auth.error) return auth.error;

  try {
    const { id } = await context.params;
    const { flightDate, departureTime, ...d } = parseBody(schema, await request.json());
    const flight = await prisma.$transaction(async (tx) => {
      const departure = await lockOpenDeparture(tx, auth, id);
      return tx.flightDetail.create({
        data: {
          ...d,
          departureId: id,
          flightDatetime: new Date(`${flightDate}T${departureTime}:00.000Z`),
          passengerCount: departure.bookedPax,
        },
      });
    });
    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "FlightDetail",
      entityId: flight.id,
      action: "CREATE",
      newValues: { departureId: id, flightNumber: flight.flightNumber },
    });
    return NextResponse.json({ flight }, { status: 201 });
  } catch (error) {
    return toErrorResponse("[POST departures/:id/flights]", error, "Không thể lưu chuyến bay.");
  }
}

export async function DELETE(request: Request, context: Context) {
  const auth = await requireApiPermission("operations", "edit");
  if (auth.error) return auth.error;

  try {
    const { id } = await context.params;
    const flightId = parseBody(z.string().uuid(), new URL(request.url).searchParams.get("flightId"));
    await prisma.$transaction(async (tx) => {
      await lockOpenDeparture(tx, auth, id);
      const { count } = await tx.flightDetail.deleteMany({ where: { id: flightId, departureId: id } });
      if (count === 0) throw new ApiError(404, "Không tìm thấy chuyến bay.");
    });
    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "FlightDetail",
      entityId: flightId,
      action: "DELETE",
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    return toErrorResponse("[DELETE departures/:id/flights]", error, "Không thể xóa chuyến bay.");
  }
}
