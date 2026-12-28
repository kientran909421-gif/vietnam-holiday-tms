import { NextResponse } from "next/server";
import { z } from "zod";
import { CustomerSource, Prisma, type BusinessLine } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiPermission } from "@/lib/auth/session";
import { bookingScope, customerScope, scopeFor } from "@/lib/auth/scope-where";
import { ApiError, toErrorResponse } from "@/lib/api-error";
import { assertAgentCredit } from "@/lib/booking/service";
import { lockDeparture } from "@/lib/operations/budget";
import { generateCode, withUniqueCodeRetry } from "@/lib/code-generator";
import {
  assertCurrencyRate,
  currencyCodeSchema,
  dateOnlySchema,
  parseBody,
  round2,
  toDate,
} from "@/lib/validation";
import { recordAuditLog } from "@/lib/audit";

const createBookingSchema = z.object({
  businessLine: z.enum(["DOMESTIC", "INBOUND"]),
  tourId: z.string().uuid("Vui lòng chọn tour"),
  departureId: z.string().uuid().optional().nullable(),
  customerId: z.string().uuid().optional().nullable(),
  travelAgentId: z.string().uuid().optional().nullable(),
  bookingSource: z.nativeEnum(CustomerSource).default("OTHER"),
  departureDate: dateOnlySchema,
  returnDate: dateOnlySchema,
  adultCount: z.coerce.number().int().min(1),
  childCount: z.coerce.number().int().min(0).default(0),
  infantCount: z.coerce.number().int().min(0).default(0),
  focCount: z.coerce.number().int().min(0).default(0),
  currencyCode: currencyCodeSchema.default("VND"),
  exchangeRate: z.coerce.number().positive().default(1),
  totalAmountOriginal: z.coerce.number().min(0),
  depositRequiredOriginal: z.coerce.number().min(0).default(0),
  specialRequests: z.string().optional().nullable(),
});

export async function GET(request: Request) {
  const auth = await requireApiPermission("bookings", "view");
  if (auth.error) return auth.error;

  try {
    const bl = new URL(request.url).searchParams.get("businessLine");
    const crm = await scopeFor(auth, "crm");
    const where: Prisma.BookingWhereInput = {
      AND: [
        { deletedAt: null },
        bl === "DOMESTIC" || bl === "INBOUND" ? { businessLine: bl as BusinessLine } : {},
        bookingScope(auth),
      ],
    };

    const [bookings, tours, customers, agents, departures, exchangeRates] = await Promise.all([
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
      crm
        ? prisma.customer.findMany({
            where: { AND: [{ deletedAt: null }, customerScope(crm)] },
            select: { id: true, code: true, fullName: true },
          })
        : [],
      auth.permissionMap["agents:view"]
        ? prisma.travelAgent.findMany({
            where: { deletedAt: null },
            select: { id: true, code: true, companyName: true },
          })
        : [],
      prisma.departure.findMany({
        where: { deletedAt: null, isLocked: false, status: { in: ["PLANNED", "CONFIRMED"] } },
        select: {
          id: true,
          code: true,
          tourId: true,
          businessLine: true,
          departureDate: true,
          returnDate: true,
          maxCapacity: true,
          bookedPax: true,
          heldPax: true,
        },
        orderBy: { departureDate: "asc" },
      }),
      prisma.exchangeRate.findMany({
        distinct: ["fromCurrency"],
        orderBy: [{ fromCurrency: "asc" }, { effectiveFrom: "desc" }],
      }),
    ]);

    return NextResponse.json({
      bookings,
      tours,
      customers,
      agents,
      departures,
      exchangeRates,
      permissions: auth.permissionMap,
    });
  } catch (error) {
    return toErrorResponse("[GET /api/bookings]", error, "Không thể tải danh sách Booking.");
  }
}

export async function POST(request: Request) {
  const auth = await requireApiPermission("bookings", "create");
  if (auth.error) return auth.error;

  try {
    const d = parseBody(createBookingSchema, await request.json(), "Dữ liệu booking không hợp lệ");
    const employeeId = auth.session.employeeId;
    if (!employeeId) throw new ApiError(400, "Tài khoản chưa liên kết nhân viên Sales.");
    assertCurrencyRate(d.currencyCode, d.exchangeRate);
    if (!d.customerId && !d.travelAgentId) {
      throw new ApiError(400, "Vui lòng chọn khách hàng hoặc đại lý cho Booking.");
    }
    if (d.depositRequiredOriginal > d.totalAmountOriginal) {
      throw new ApiError(400, "Tiền cọc không được lớn hơn tổng giá trị Booking.");
    }
    const depDate = toDate(d.departureDate);
    const retDate = toDate(d.returnDate);
    if (retDate < depDate) {
      throw new ApiError(400, "Ngày kết thúc không được nhỏ hơn ngày khởi hành.");
    }

    const totalPax = d.adultCount + d.childCount + d.infantCount + d.focCount;
    const totalVnd = round2(d.totalAmountOriginal * d.exchangeRate);

    const tour = await prisma.tour.findUnique({ where: { id: d.tourId } });
    if (!tour || tour.deletedAt) throw new ApiError(400, "Không tìm thấy tour đã chọn.");
    if (tour.businessLine !== d.businessLine) {
      throw new ApiError(400, "Tour đã chọn không thuộc mảng kinh doanh của Booking.");
    }
    if (d.customerId) {
      const crm = await scopeFor(auth, "crm");
      const customer =
        crm &&
        (await prisma.customer.findFirst({
          where: { AND: [{ id: d.customerId, deletedAt: null }, customerScope(crm)] },
          select: { id: true },
        }));
      if (!customer) {
        throw new ApiError(400, "Không tìm thấy khách hàng, hoặc khách do nhân viên khác phụ trách.");
      }
    }

    const booking = await withUniqueCodeRetry(
      () =>
        prisma.$transaction(async (tx) => {
          let depId = d.departureId || null;

          if (depId) {
            const dep = await lockDeparture(tx, depId);
            if (!dep || dep.deletedAt) {
              throw new ApiError(404, "Không tìm thấy chuyến khởi hành đã chọn.");
            }
            if (dep.isLocked || !["PLANNED", "CONFIRMED"].includes(dep.status)) {
              throw new ApiError(
                409,
                `Chuyến ${dep.code} đang ở trạng thái ${dep.status}, không thể nhận thêm Booking.`
              );
            }
            if (
              dep.tourId !== d.tourId ||
              dep.businessLine !== d.businessLine ||
              dep.departureDate.getTime() !== depDate.getTime() ||
              dep.returnDate.getTime() !== retDate.getTime()
            ) {
              throw new ApiError(400, `Tour, mảng kinh doanh hoặc ngày đi không khớp với chuyến ${dep.code}.`);
            }
            const free = dep.maxCapacity - dep.bookedPax - dep.heldPax;
            if (totalPax > free) {
              throw new ApiError(409, `Vượt quá sức chứa chuyến ${dep.code} (còn ${free} chỗ).`);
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
                maxCapacity: Math.max(totalPax, tour.maxPax),
                bookedPax: totalPax,
                status: "PLANNED",
                operationSheet: { create: {} },
              },
            });
            depId = createdDep.id;
          }

          await assertAgentCredit(
            tx,
            d.travelAgentId,
            totalVnd,
            Boolean(auth.permissionMap["bookings:approve"])
          );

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
              salesStaffId: employeeId,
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
              status: totalVnd > 0 ? "OPEN" : "PAID",
            },
          });

          return created;
        }),
      { targetField: "code" }
    );

    await recordAuditLog({
      actorUserId: auth.session.userId,
      entityType: "Booking",
      entityId: booking.id,
      action: "CREATE",
      newValues: { code: booking.code, totalPax, totalAmountVnd: totalVnd },
    });

    return NextResponse.json({ booking }, { status: 201 });
  } catch (error) {
    return toErrorResponse("[POST /api/bookings]", error, "Không thể tạo Booking.");
  }
}
