import { randomUUID } from "crypto";
import { expect } from "vitest";
import type { Prisma, RoleCode } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { SESSION_COOKIE_NAME, signSessionToken } from "@/lib/auth/jwt";
import { todayInVietnam } from "@/lib/validation";
import * as bookings from "@/app/api/bookings/route";
import * as payments from "@/app/api/finance/payments/route";

const cookieJar = (globalThis as unknown as { testCookies: Map<string, string> }).testCookies;

export const uid = () => randomUUID().slice(0, 8).toUpperCase();

/** YYYY-MM-DD, counted from today in Vietnam. */
export function day(offset: number): string {
  return new Date(todayInVietnam().getTime() + offset * 86_400_000).toISOString().slice(0, 10);
}

export interface TestUser {
  userId: string;
  employeeId: string;
  guideId?: string;
  role: RoleCode;
  email: string;
}

export async function makeUser(role: RoleCode, deptCode = "SALES_DOM"): Promise<TestUser> {
  const key = uid();
  const user = await prisma.user.create({
    data: {
      email: `${role.toLowerCase()}.${key.toLowerCase()}@example.test`,
      passwordHash: "x",
      role: { connect: { code: role } },
      employee: {
        create: {
          employeeCode: `T-${key}`,
          fullName: `${role} ${key}`,
          department: { connect: { code: deptCode } },
        },
      },
    },
    include: { employee: true },
  });
  return { userId: user.id, employeeId: user.employee!.id, role, email: user.email };
}

export async function login(user: TestUser): Promise<void> {
  const row = await prisma.user.findUniqueOrThrow({ where: { id: user.userId } });
  cookieJar.set(
    SESSION_COOKIE_NAME,
    await signSessionToken({
      userId: user.userId,
      email: user.email,
      fullName: "Test",
      role: user.role,
      employeeId: user.employeeId,
      sessionVersion: row.sessionVersion,
    })
  );
}

export function logout(): void {
  cookieJar.clear();
}

// Route handlers have different context types, so the helper only relies on the response.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handler = (request: Request, context: any) => Promise<Response>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Reply = { status: number; body: any };

export async function call(
  handler: Handler,
  opts: { as?: TestUser; id?: string; body?: unknown; query?: string; method?: string } = {}
): Promise<Reply> {
  if (opts.as) await login(opts.as);
  const request = new Request(`http://localhost:3000/api/test${opts.query ?? ""}`, {
    method: opts.method ?? (opts.body === undefined ? "GET" : "POST"),
    headers: { "content-type": "application/json" },
    ...(opts.body === undefined ? {} : { body: JSON.stringify(opts.body) }),
  });
  const response = await handler(request, { params: Promise.resolve({ id: opts.id ?? "" }) });
  return { status: response.status, body: await response.json() };
}

export function ok(reply: Reply): Reply["body"] {
  expect(reply.status, JSON.stringify(reply.body)).toBeLessThan(300);
  return reply.body;
}

export function refused(reply: Reply, status: number): string {
  expect(reply.status, JSON.stringify(reply.body)).toBe(status);
  return reply.body.error;
}

export function makeTour(data: Partial<Prisma.TourUncheckedCreateInput> = {}) {
  return prisma.tourType.findUniqueOrThrow({ where: { code: "DOM_GROUP" } }).then((type) =>
    prisma.tour.create({
      data: {
        code: `T-${uid()}`,
        name: "Hà Nội - Hạ Long",
        businessLine: "DOMESTIC",
        tourTypeId: type.id,
        departureCity: "Hà Nội",
        durationDays: 3,
        durationNights: 2,
        maxPax: 40,
        basePrice: 5_000_000,
        status: "ACTIVE",
        ...data,
      },
    })
  );
}

export function makeCustomer(sales: TestUser) {
  return prisma.customer.create({
    data: {
      code: `C-${uid()}`,
      customerType: "DOMESTIC",
      fullName: "Khách thử nghiệm",
      assignedSalesId: sales.employeeId,
    },
  });
}

export function makeSupplier() {
  return prisma.supplier.create({
    data: { code: `S-${uid()}`, name: "Khách sạn thử nghiệm", supplierType: "HOTEL" },
  });
}

export function makeGuide(userId?: string) {
  return prisma.guide.create({
    data: {
      code: `G-${uid()}`,
      fullName: "HDV thử nghiệm",
      phone: "0900000000",
      defaultDailyRateVnd: 1_000_000,
      userId,
    },
  });
}

export function makeVehicle(seatCapacity: number) {
  return prisma.vehicle.create({
    data: {
      plateNumber: `29B-${uid()}`,
      vehicleType: "SEAT_29",
      seatCapacity,
      defaultDailyCostVnd: 2_000_000,
    },
  });
}

export async function makeBooking(sales: TestUser, over: Record<string, unknown> = {}) {
  const tourId = (over.tourId as string) ?? (await makeTour()).id;
  const customerId = (over.customerId as string) ?? (await makeCustomer(sales)).id;
  const body = ok(
    await call(bookings.POST, {
      as: sales,
      body: {
        businessLine: "DOMESTIC",
        tourId,
        customerId,
        departureDate: day(10),
        returnDate: day(12),
        adultCount: 10,
        totalAmountOriginal: 50_000_000,
        ...over,
      },
    })
  );
  return prisma.booking.findUniqueOrThrow({ where: { id: body.booking.id } });
}

export function paymentBody(bookingId: string, originalAmount: number, over = {}) {
  return {
    bookingId,
    idempotencyKey: randomUUID(),
    paymentType: "DEPOSIT",
    paymentMethod: "BANK_TRANSFER",
    currencyCode: "VND",
    exchangeRate: 1,
    originalAmount,
    paymentDate: day(0),
    ...over,
  };
}

export async function pay(accountant: TestUser, bookingId: string, amount: number) {
  return ok(await call(payments.POST, { as: accountant, body: paymentBody(bookingId, amount) }))
    .payment;
}

/** Puts a departure in the past, which the API itself never allows. */
export function shiftDeparture(departureId: string, from: number, to: number) {
  return prisma.departure.update({
    where: { id: departureId },
    data: {
      departureDate: new Date(`${day(from)}T00:00:00Z`),
      returnDate: new Date(`${day(to)}T00:00:00Z`),
    },
  });
}

export const plannedTotal = async (departureId: string) =>
  Number(
    (
      await prisma.expense.aggregate({
        where: { departureId, expenseStage: "PLANNED" },
        _sum: { vndAmount: true },
      })
    )._sum.vndAmount ?? 0
  );
