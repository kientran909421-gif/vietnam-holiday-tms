import { NextResponse } from "next/server";
import { z } from "zod";
import { BusinessLine, CustomerSource, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { getDataScope } from "@/lib/auth/rbac";
import { generateCode } from "@/lib/code-generator";
import { recordAuditLog } from "@/lib/audit";

const createBookingSchema = z.object({
  businessLine: z.nativeEnum(BusinessLine),
  tourId: z.string().uuid("Vui lòng chọn tour"),
  departureId: z.string().uuid().optional().nullable(),
  customerId: z.string().uuid().optional().nullable(),
  travelAgentId: z.string().uuid().optional().nullable(),
  bookingSource: z.nativeEnum(CustomerSource).default("OTHER"),
  departureDate: z.string().min(8),
  returnDate: z.string().min(8),
  adultCount: z.coerce.number().int().min(1),
  childCount: z.coerce.number().int().min(0).default(0),
  infantCount: z.coerce.number().int().min(0).default(0),
  focCount: z.coerce.number().int().min(0).default(0),
  currencyCode: z.string().length(3).default("VND"),
  exchangeRate: z.coerce.number().positive().default(1),
  totalAmountOriginal: z.coerce.number().min(0),
  depositRequiredOriginal: z.coerce.number().min(0).default(0),
  specialRequests: z.string().optional().nullable(),
});

export async function GET(request: Request) {
  const auth = await requireApiPermission("bookings", "view");
  if (auth.error) return auth.error;

  try {
    const { searchParams } = new URL(request.url);
    const bl = searchParams.get("businessLine");
    const where: Prisma.BookingWhereInput = {
      deletedAt: null,
      ...(bl === "DOMESTIC" || bl === "INBOUND"
        ? { businessLine: bl as BusinessLine }
        : {}),
      ...(auth.scope === "OWN" && auth.session.employeeId
        ? { salesStaffId: auth.session.employeeId }
        : auth.scope === "DEPARTMENT" && auth.departmentEmployeeIds.length > 0
        ? { salesStaffId: { in: auth.departmentEmployeeIds } }
        : auth.scope === "ASSIGNED" && auth.session.employeeId
        ? { departure: { opsStaffId: auth.session.employeeId } }
        : {}),
    };

    const [bookings, tours, customers, agents, departures] = await Promise.all([
      prisma.booking.findMany({
        where,
        include: {
          tour: { select: { id: true, code: true, name: true } },
          departure: { select: { id: true, code: true, status: true } },
          customer: { select: { id: true, code: true, fullName: true } },
          travelAgent: { select: { id: true, code: true, companyName: true } },
          salesStaff: { select: { id: true, fullName: true } },
          _count: { select: { passengers: true, payments: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 200,
      }),
      prisma.tour.findMany({
        where: { deletedAt: null },
        select: { id: true, code: true, name: true, businessLine: true },
      }),
      prisma.customer.findMany({
        where: { deletedAt: null },
        select: { id: true, code: true, fullName: true },
      }),
      prisma.travelAgent.findMany({
        where: { deletedAt: null },
        select: { id: true, code: true, companyName: true },
      }),
      prisma.departure.findMany({
        where: { deletedAt: null, status: { in: ["PLANNED", "CONFIRMED"] } },
        select: { id: true, code: true, tourId: true, departureDate: true, maxCapacity: true, bookedPax: true },
      }),
    ]);

    return NextResponse.json({ bookings, tours, customers, agents, departures });
  } catch (error) {
    console.error("[GET /api/bookings]", error);
    return NextResponse.json({ error: "Không thể tải danh sách Booking." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await requireApiPermission("bookings", "create");
  if (auth.error) return auth.error;

  try {
    const body = await request.json();
    const parsed = createBookingSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dữ liệu booking không hợp lệ" },
        { status: 400 }
      );
    }

    if (!auth.session.employeeId) {
      return NextResponse.json(
        { error: "Tài khoản chưa liên kết nhân viên Sales." },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const totalPax = d.adultCount + d.childCount + d.infantCount + d.focCount;
    const totalVnd = Number((d.totalAmountOriginal * d.exchangeRate).toFixed(2));
    const depDate = new Date(d.departureDate);
    const retDate = new Date(d.returnDate);

    const booking = await prisma.$transaction(async (tx) => {
      let depId = d.departureId || null;

      if (depId) {
        const dep = await tx.departure.findUnique({ where: { id: depId } });
        if (!dep) throw new Error("Không tìm thấy chuyến khởi hành đã chọn.");
        if (dep.bookedPax + totalPax > dep.maxCapacity) {
          throw new Error(
            `Vượt quá sức chứa chuyến ${dep.code} (còn ${dep.maxCapacity - dep.bookedPax} chỗ).`
          );
        }
        await tx.departure.update({
          where: { id: depId },
          data: { bookedPax: { increment: totalPax } },
        });
      } else {
        const createdDep = await tx.departure.create({
          data: {
            code: generateCode("DEP"),
            tourId: d.tourId,
            businessLine: d.businessLine,
            departureDate: depDate,
            returnDate: retDate,
            maxCapacity: Math.max(totalPax, 40),
            bookedPax: totalPax,
            status: "PLANNED",
            operationSheet: { create: {} },
          },
        });
        depId = createdDep.id;
      }

      const created = await tx.booking.create({
        data: {
          code: generateCode("BK"),
          businessLine: d.businessLine,
          tourId: d.tourId,
          departureId: depId,
          customerId: d.customerId || null,
          travelAgentId: d.travelAgentId || null,
          bookingSource: d.bookingSource,
          departureDate: depDate,
          returnDate: retDate,
          adultCount: d.adultCount,
          childCount: d.childCount,
          infantCount: d.infantCount,
          focCount: d.focCount,
          totalPax,
          currencyCode: d.currencyCode,
          exchangeRate: d.exchangeRate,
          exchangeRateAt: new Date(),
          totalAmountOriginal: d.totalAmountOriginal,
          totalAmountVnd: totalVnd,
          depositRequiredOriginal: d.depositRequiredOriginal,
          paidAmountOriginal: 0,
          balanceDueOriginal: d.totalAmountOriginal,
          salesStaffId: auth.session.employeeId!,
          status: "CONFIRMED",
          specialRequests: d.specialRequests || null,
          statusHistory: {
            create: {
              toStatus: "CONFIRMED",
              changedById: auth.session.userId,
              reason: "Khởi tạo Booking mới",
            },
          },
        },
      });

      await tx.customerReceivable.create({
        data: {
          bookingId: created.id,
          customerId: created.customerId,
          travelAgentId: created.travelAgentId,
          currencyCode: created.currencyCode,
          totalDueOriginal: created.totalAmountOriginal,
          paidOriginal: 0,
          outstandingOriginal: created.totalAmountOriginal,
          outstandingVnd: totalVnd,
          dueDate: depDate,
          status: "OPEN",
        },
      });

      return created;
    });

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Booking",
      entityId: booking.id,
      action: "CREATE",
      newValues: { code: booking.code, totalPax, totalAmountVnd: totalVnd },
    });

    return NextResponse.json({ booking }, { status: 201 });
  } catch (error) {
    console.error("[POST /api/bookings]", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Không thể tạo Booking." },
      { status: 400 }
    );
  }
}
